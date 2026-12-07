/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LogsQueryResultStatus } from '@azure/monitor-query-logs';
import { callWithTelemetryAndErrorHandling, type IActionContext } from '@microsoft/vscode-azext-utils';
import { z } from 'zod';
import {
    logWindow,
    probeCdbLogs,
    selectDataPlaneSource,
    type LogsQueryExecutor,
} from '../panels/accountOverview/services/advisories/fetchers/logs';
import { type LogsDiagnostic } from '../panels/accountOverview/services/advisories/fetchers/logsDiagnostics';
import { classifyUnavailable } from '../panels/accountOverview/services/shared';
import {
    createAdvisorClient,
    createAlertsManagementClient,
    createLogsQueryClient,
    createMonitorClient,
} from '../utils/azureClients';
import { getHttpFailure } from './classify';
import { type CheckResult, type Finding, type OverviewLogTable, type OverviewStep, overviewSteps } from './model';
import { StepTimeoutError, withStepTimeout } from './stepTimeout';
import { type DiagnosticsAzureAccount } from './target';

type ReadProbe = (signal: AbortSignal) => Promise<Finding | { finding: 'overviewRead'; logTable: OverviewLogTable }>;
const overviewTimeoutMs = 6_000;
const logServerTimeoutSeconds = 5;
const requestCountMetric = 'TotalRequests';

// Validate the wire response before the SDK can coerce malformed series entries or timestamps.
const requestCountResponse = z.object({
    value: z.array(
        z.object({
            name: z.object({ value: z.literal(requestCountMetric) }),
            errorCode: z.literal('Success').optional(),
            timeseries: z.array(
                z.object({
                    data: z
                        .array(z.object({ timeStamp: z.iso.datetime({ offset: true }), count: z.number().nullish() }))
                        .optional(),
                }),
            ),
        }),
    ),
});

/** Probe actual read access using the Overview's Azure identity, independently of Cosmos DB credentials. */
export async function checkOverviewAccess(
    account: DiagnosticsAzureAccount,
    signal: AbortSignal,
    onCheckComplete: (step: OverviewStep) => void,
): Promise<CheckResult[]> {
    const results = await callWithTelemetryAndErrorHandling(
        'cosmosDB.diagnostics.checkOverviewAccess',
        async (context) => {
            context.errorHandling.suppressDisplay = true;
            context.errorHandling.rethrow = false;
            context.telemetry.maskEntireErrorMessage = true;
            context.telemetry.suppressIfSuccessful = true;
            context.valuesToMask.push(
                account.id,
                account.id.replace(/^\/+/, ''),
                account.name,
                account.subscription.subscriptionId,
            );
            if (account.resourceGroup) context.valuesToMask.push(account.resourceGroup);
            const probes = overviewProbes(account, context);
            return Promise.all(
                overviewSteps.map(async (step) => {
                    const result = await runReadCheck(step, signal, probes[step]);
                    onCheckComplete(step);
                    return result;
                }),
            );
        },
    );
    signal.throwIfAborted();
    return results ?? overviewSteps.map((step) => overviewResult(step, 'overviewUnavailable'));
}

function overviewProbes(account: DiagnosticsAzureAccount, context: IActionContext): Record<OverviewStep, ReadProbe> {
    const { id, subscription } = account;

    return {
        metrics: async (abortSignal) => {
            const client = await createMonitorClient(context, subscription);
            let validWireShape = true;

            abortSignal.throwIfAborted();

            const { value } = await client.metrics.list(id, {
                metricnames: requestCountMetric,
                aggregation: 'Count',
                interval: 'PT5M',
                timespan: recentWindow(),
                abortSignal,
                onResponse: (response) => {
                    if (response.status === 200)
                        validWireShape = requestCountResponse.safeParse(response.parsedBody).success;
                },
            });

            // Azure Monitor can return HTTP 200 with a failure on an individual metric.
            return validWireShape &&
                Array.isArray(value) &&
                value.every(
                    (metric) =>
                        (metric.errorCode === undefined || metric.errorCode === 'Success') &&
                        metric.name?.value === requestCountMetric &&
                        Array.isArray(metric.timeseries) &&
                        metric.timeseries.every(
                            (series) =>
                                series.data === undefined ||
                                (Array.isArray(series.data) &&
                                    series.data.every(
                                        (point) =>
                                            point.timeStamp instanceof Date &&
                                            Number.isFinite(point.timeStamp.getTime()) &&
                                            (point.count === undefined ||
                                                point.count === null ||
                                                Number.isFinite(point.count)),
                                    )),
                        ),
                )
                ? 'overviewRead'
                : 'overviewUnavailable';
        },
        alerts: async (abortSignal) => {
            const client = await createAlertsManagementClient(subscription);
            abortSignal.throwIfAborted();
            await client.alerts
                .getAll(`/subscriptions/${subscription.subscriptionId}`, {
                    targetResource: id,
                    timeRange: '1d',
                    monitorCondition: 'Fired',
                    pageCount: 1,
                    abortSignal,
                })
                .byPage()
                .next();
            return 'overviewRead';
        },
        advisor: async (abortSignal) => {
            const client = await createAdvisorClient(context, subscription);
            abortSignal.throwIfAborted();
            await client.recommendations.list({ top: 1, abortSignal }).byPage().next();
            return 'overviewRead';
        },
        requestLogs: (signal) => readLogs(account, 'requestLogs', context, signal),
        queryLogs: (signal) => readLogs(account, 'queryLogs', context, signal),
    };
}

async function readLogs(
    { id, subscription }: DiagnosticsAzureAccount,
    step: 'requestLogs' | 'queryLogs',
    context: IActionContext,
    abortSignal: AbortSignal,
): ReturnType<ReadProbe> {
    const client = await createLogsQueryClient(context, subscription, { createIfNone: false, abortSignal });
    const window = logWindow();
    const executor: LogsQueryExecutor = {
        queryResource: async (resource, query, timespan) => {
            abortSignal.throwIfAborted();
            context.valuesToMask.push(query);
            const result = await client.queryResource(resource, query, timespan, {
                serverTimeoutInSeconds: logServerTimeoutSeconds,
            });
            if (result?.status === LogsQueryResultStatus.Success) {
                const table = result.tables?.[0];
                const column = table?.columnDescriptors?.[0];
                if (
                    result.tables?.length !== 1 ||
                    table?.columnDescriptors?.length !== 1 ||
                    column?.name !== 'n' ||
                    column.type !== 'long'
                ) {
                    throw new Error('Log Analytics returned an invalid count schema.');
                }
            }
            return result;
        },
    };
    let failure: LogsDiagnostic | undefined;
    const onDiagnostic = (diagnostic: LogsDiagnostic) => {
        // The source selector reports a failed fallback before the missing aggregate.
        failure ??= diagnostic;
    };

    abortSignal.throwIfAborted();
    if (step === 'requestLogs') {
        const result = await selectDataPlaneSource(executor, id, window, onDiagnostic);
        if (result) return { finding: 'overviewRead', logTable: result.source };
    } else {
        const table = 'CDBQueryRuntimeStatistics';
        const result = await probeCdbLogs(executor, id, window, { table, onDiagnostic });
        if (result.available) return { finding: 'overviewRead', logTable: table };
    }
    if (failure?.statusCode === 401) return 'overviewAuthentication';
    if (failure?.reason === 'rbac') return 'overviewDenied';
    if (failure?.reason === 'logAnalyticsDisabled') return 'overviewLogsMissing';
    return 'overviewUnavailable';
}

function recentWindow(): string {
    const now = Date.now();
    return `${new Date(now - 5 * 60_000).toISOString()}/${new Date(now).toISOString()}`;
}

async function runReadCheck(step: OverviewStep, signal: AbortSignal, read: ReadProbe): Promise<CheckResult> {
    try {
        const result = await withStepTimeout(signal, overviewTimeoutMs, read);

        return typeof result === 'string'
            ? overviewResult(step, result)
            : { ...overviewResult(step, result.finding), logTable: result.logTable };
    } catch (error) {
        signal.throwIfAborted();
        const http = getHttpFailure(error);
        const finding =
            error instanceof StepTimeoutError
                ? 'overviewTimedOut'
                : http?.status === 401
                  ? 'overviewAuthentication'
                  : http?.status === 403 || classifyUnavailable(error) === 'rbac'
                    ? 'overviewDenied'
                    : 'overviewUnavailable';
        return { ...overviewResult(step, finding), ...(http ? { http: { status: http.status } } : {}) };
    }
}

function overviewResult(step: OverviewStep, finding: Finding): CheckResult {
    return { step, finding, status: finding === 'overviewRead' ? 'passed' : 'info' };
}
