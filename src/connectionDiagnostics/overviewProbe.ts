/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { callWithTelemetryAndErrorHandling, type IActionContext } from '@microsoft/vscode-azext-utils';
import { logWindow, probeCdbLogs } from '../panels/accountOverview/services/advisories/fetchers/logs';
import { classifyUnavailable } from '../panels/accountOverview/services/shared';
import {
    createAdvisorClient,
    createAlertsManagementClient,
    createLogsQueryClient,
    createMonitorClient,
} from '../utils/azureClients';
import { getHttpFailure } from './classify';
import { type CheckResult, type Finding, type OverviewStep, overviewSteps } from './model';
import { StepTimeoutError, withStepTimeout } from './stepTimeout';
import { type DiagnosticsAzureAccount } from './target';

type ReadProbe = (signal: AbortSignal) => Promise<Finding>;
type LogTable = NonNullable<NonNullable<Parameters<typeof probeCdbLogs>[3]>['table']>;
const overviewTimeoutMs = 6_000;
const requestCountMetric = 'TotalRequests';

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
    let logs: ReturnType<typeof createLogsQueryClient> | undefined;
    const getLogs = () => (logs ??= createLogsQueryClient(context, subscription, { createIfNone: false }));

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
                    if (response.status === 200) validWireShape = hasMetricSeriesShape(response.parsedBody);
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
        requestLogs: (signal) => readLogs(id, 'CDBDataPlaneRequests', getLogs, context, signal),
        queryLogs: (signal) => readLogs(id, 'CDBQueryRuntimeStatistics', getLogs, context, signal),
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasMetricSeriesShape(body: unknown): boolean {
    // The SDK also deserializes primitive series entries as empty objects, which are otherwise valid.
    return (
        isRecord(body) &&
        Array.isArray(body.value) &&
        body.value.every(
            (metric) =>
                isRecord(metric) &&
                Array.isArray(metric.timeseries) &&
                metric.timeseries.every(
                    (series) =>
                        isRecord(series) &&
                        (series.data === undefined || (Array.isArray(series.data) && series.data.every(isRecord))),
                ),
        )
    );
}

async function readLogs(
    resourceId: string,
    table: LogTable,
    getClient: () => ReturnType<typeof createLogsQueryClient>,
    context: IActionContext,
    abortSignal: AbortSignal,
): Promise<Finding> {
    const client = await getClient();
    abortSignal.throwIfAborted();
    let unauthorized = false;
    const result = await probeCdbLogs(
        {
            queryResource: (resource, query, timespan) => {
                context.valuesToMask.push(query);
                return client.queryResource(resource, query, timespan, { abortSignal });
            },
        },
        resourceId,
        logWindow(),
        {
            table,
            onDiagnostic: ({ statusCode }) => {
                unauthorized = statusCode === 401;
            },
        },
    );
    if (result.available) return 'overviewRead';
    if (unauthorized) return 'overviewAuthentication';
    if (result.reason === 'rbac') return 'overviewDenied';
    if (result.reason === 'logAnalyticsDisabled') return 'overviewLogsMissing';
    return 'overviewUnavailable';
}

function recentWindow(): string {
    const now = Date.now();
    return `${new Date(now - 5 * 60_000).toISOString()}/${new Date(now).toISOString()}`;
}

async function runReadCheck(step: OverviewStep, signal: AbortSignal, read: ReadProbe): Promise<CheckResult> {
    try {
        return overviewResult(step, await withStepTimeout(signal, overviewTimeoutMs, read));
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
