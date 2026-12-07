/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    CosmosDBManagementClient,
    type DatabaseAccountGetResults,
    type SqlDatabaseGetResults,
} from '@azure/arm-cosmosdb';
import { createHttpHeaders } from '@azure/core-rest-pipeline';
import { LogsQueryResultStatus } from '@azure/monitor-query-logs';
import assert from 'node:assert/strict';
import { vi } from 'vitest';
import { API } from '../../../../../AzureDBExperiences';
import { dims, pagedItems } from '../../testFixtures';
import { DAY, HOUR } from '../../units';
import { collectDerivedAdvisories } from '../collect';
import { DEFAULT_ADVISORY_THRESHOLDS, DIAGNOSTIC_POLICY } from '../core/thresholds';
import { type DerivedAdvisoryRule } from '../core/types';
import { enrichAdvisoryCosts, recoverableCapacity } from '../costEstimates';
import { autoscaleMaxOverProvisionedDetector } from '../detectors/AutoscaleMaxOverProvisionedDetector';
import { idleContainerDetector } from '../detectors/IdleContainerDetector';
import { indexingCostRiskDetector } from '../detectors/IndexingCostRiskDetector';
import { multiRegionWriteAntipatternDetector } from '../detectors/MultiRegionWriteAntipatternDetector';
import { overProvisioningDetector } from '../detectors/OverProvisioningDetector';
import { type LogsQueryExecutor } from '../fetchers/logs';
import {
    idleMetricResponse,
    indexingMetricResponse,
    metricResponse,
    requestMetricResponse,
    withMetrics,
} from './metricsFixture';
import { near, number, observation, observed, type Binding, type World } from './shared';

const accountId = '/subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/fixture';
const costContext = {
    subscriptionId: 'sub',
    resourceManagerEndpoint: 'https://management.azure.com',
    locationNames: ['East US'],
};
const noToken = {
    getToken: async () => {
        throw new Error('Network access is forbidden in CODA conformance.');
    },
};
const denied = () => Object.assign(new Error('Fixture Monitor denied the read.'), { statusCode: 403 });
const binding =
    (type: Binding['type']) =>
    (pattern: RegExp, execute: Binding['execute']): Binding => ({
        type,
        pattern,
        execute,
    });
const given = binding('Context');
const when = binding('Action');
const then = binding('Outcome');

function armAge(age: string | undefined, now: number) {
    if (!age || age === 'unknown') {
        return {};
    }
    if (age.startsWith('modified-')) {
        return { ts: (now - number(age.slice('modified-'.length)) * DAY) / 1000 };
    }
    return { systemData: { createdAt: new Date(now - number(age) * DAY) } };
}

function queryAge(text: string): number | undefined {
    if (text === 'unknown') {
        return undefined;
    }
    return text === '23h59m' ? 23 + 59 / 60 : number(text.split(' ')[0]);
}

function logRows(records: Record<string, string | number | string[] | null>[], columns?: readonly string[]) {
    const keys = columns ?? Object.keys(records[0] ?? {});
    return {
        status: LogsQueryResultStatus.Success as const,
        tables: [
            {
                name: 'PrimaryResult',
                columnDescriptors: keys.map((name) => ({ name, type: 'string' as const })),
                rows: records.map((record) => keys.map((key) => record[key] ?? '')),
            },
        ],
    };
}

function fixtureQueryLogs(report: NonNullable<World['queryReport']>): LogsQueryExecutor {
    return {
        async queryResource(_resource, query, window) {
            if (query.endsWith('take 1 | summarize n = count()')) {
                return logRows([{ n: query.startsWith('CDBQueryRuntimeStatistics') ? 1 : 0 }]);
            }
            if (query.includes('totalQueryRu')) {
                return logRows(
                    report.patterns.map(({ count, ru }, i) => ({
                        QueryText: `SELECT p${i}`,
                        executions: count,
                        matchedExecutions: count,
                        totalQueryRu: ru ?? count,
                    })),
                );
            }
            assert.ok(query.startsWith('CDBQueryRuntimeStatistics'));
            if (report.partial) {
                return {
                    status: LogsQueryResultStatus.PartialFailure,
                    partialError: { code: 'PartialError', message: 'Fixture query is partial.' },
                    partialTables: [],
                };
            }
            return logRows(
                report.patterns.map(({ count, fanout, oneLocal, starts }, i) => {
                    const stamps = starts.map((value) => {
                        if (value.startsWith('-')) {
                            return window.endTime.getTime() + number(value) * 1000;
                        }
                        return Date.parse(`${window.endTime.toISOString().slice(0, 10)}T${value}Z`);
                    });
                    const sorted = stamps.toSorted((a, b) => a - b);
                    const iso = (value: number | undefined) =>
                        value === undefined ? '' : new Date(value).toISOString();
                    return {
                        QueryText: `SELECT p${i}`,
                        executions: count,
                        avgFanout: oneLocal ? (fanout * (count - 1) + 1) / count : fanout,
                        maxFanout: fanout,
                        invalidVisits: 0,
                        fanoutExecutions: fanout > 1 ? count - Number(Boolean(oneLocal)) : 0,
                        firstFanoutStart: iso(sorted[0]),
                        lastFanoutStart: iso(sorted.at(-1)),
                        fanoutStartHours: [...new Set(sorted.map((stamp) => iso(Math.floor(stamp / HOUR) * HOUR)))],
                    };
                }),
                [
                    'QueryText',
                    'executions',
                    'avgFanout',
                    'maxFanout',
                    'invalidVisits',
                    'fanoutExecutions',
                    'firstFanoutStart',
                    'lastFanoutStart',
                    'fanoutStartHours',
                ],
            );
        },
    };
}

function intervalLogs(world: World, now: number): LogsQueryExecutor {
    const fiveMinutes = 300_000;
    const end = Math.floor(now / fiveMinutes) * fiveMinutes;
    return {
        async queryResource(_resource, query) {
            if (query.endsWith('take 1 | summarize n = count()')) {
                const raw = world.contentionReport?.includes('open interval');
                if (raw && query.startsWith('CDBDataPlaneRequests5M ')) {
                    throw Object.assign(
                        new Error("Failed to resolve table or column expression named 'CDBDataPlaneRequests5M'"),
                        { code: 'SemanticError' },
                    );
                }
                return logRows([
                    { n: query.startsWith(raw ? 'CDBDataPlaneRequests ' : 'CDBDataPlaneRequests5M ') ? 1 : 0 },
                ]);
            }
            if (world.writeActivity && query.includes('by interval = bin(TimeGenerated, 5m), operation')) {
                assert.ok(query.includes("CollectionName == 'c0'"));
                return logRows(
                    world.writeActivity.rows.map(({ offset, ...row }) => ({
                        ...row,
                        interval: new Date(end + offset * fiveMinutes).toISOString(),
                        invalidRows: 0,
                    })),
                );
            }
            const trace = world.contentionReport;
            if (!trace || !query.includes('by interval = bin(TimeGenerated, 5m), CollectionName')) {
                return logRows([]);
            }
            const rows: Record<string, string | number>[] = [];
            const add = (offset: number, container: string, requests: number, throttled: number, ru: number) =>
                rows.push({
                    interval: new Date(end + offset * fiveMinutes).toISOString(),
                    CollectionName: container,
                    requests,
                    throttled,
                    ru,
                    invalidRows: 0,
                });
            const third = trace.includes('different throttled siblings');
            const pair = (offset: number, source = 'Import', target = 'Checkout', throttled = 50) => {
                add(offset, source, 500, 0, 900);
                add(offset, target, 500, throttled, 100);
                if (third) {
                    add(offset, target === 'Checkout' ? 'Other' : 'Checkout', 0, 0, 0);
                }
            };
            if (trace.startsWith('only 99')) {
                for (const offset of [-2, -1]) {
                    add(offset, 'Import', 500, 0, 900);
                    add(offset, 'Checkout', 99, 35, 100);
                }
            } else if (trace.startsWith('dominant usage')) {
                add(-100, 'Import', 500, 0, 900);
                add(-100, 'Checkout', 500, 0, 100);
                add(-1, 'Import', 500, 0, 400);
                add(-1, 'Checkout', 500, 100, 600);
            } else {
                pair(trace.includes('separated') ? -3 : -2);
                if (trace.includes('nonqualifying')) {
                    add(-2, 'Import', 500, 0, 900);
                    add(-2, 'Checkout', 500, 0, 100);
                }
                if (trace.includes('missing member')) {
                    add(-1, 'Checkout', 500, 50, 100);
                } else if (!trace.startsWith('one qualifying')) {
                    const opposite = trace.startsWith('opposite roles');
                    pair(
                        trace.includes('open interval') ? 0 : -1,
                        opposite ? 'Checkout' : 'Import',
                        opposite ? 'Import' : third ? 'Other' : 'Checkout',
                        third ? 100 : 50,
                    );
                }
            }
            return logRows(rows);
        },
    };
}

function sizingRead(
    report: NonNullable<World['sizingReport']>,
    name: string,
    timespan: string,
    now: number,
    interval?: string,
    filter?: string,
) {
    const [start, end] = timespan.split('/').map(Date.parse);
    const first = Math.floor(now / HOUR) * HOUR - 30 * DAY;
    if (start < first || end > first + 30 * DAY || end <= start) {
        return undefined;
    }
    const history = report.history;
    const comparison = report.comparison;
    const pattern = comparison?.pattern;
    const region = /Region eq '(West|East)'/.exec(filter ?? '')?.[1];
    const regionIndex = region === 'East' ? 1 : 0;
    const regionPeak = region ? comparison?.regions?.[regionIndex] : comparison?.regions?.[0];
    const labelRegion = (response: ReturnType<typeof metricResponse>) => {
        response.interval = interval;
        if (
            region &&
            !(region === 'East' && comparison?.fault === 'missing East metadata') &&
            comparison?.fault !== 'global only'
        ) {
            for (const series of response.value[0].timeseries ?? []) {
                (series.metadatavalues ??= []).push({ name: { value: 'Region' }, value: region });
            }
        } else if (!region && comparison?.fault === 'a mislabeled global read') {
            for (const series of response.value[0].timeseries ?? []) {
                (series.metadatavalues ??= []).push({ name: { value: 'Region' }, value: 'East' });
            }
        }
        return response;
    };
    const measured = history.startsWith('two days')
        ? 48
        : history === 'seven days'
          ? 168
          : history === '29 days'
            ? 696
            : 720;
    const gap =
        history.includes('day one') || (region === 'East' && comparison?.fault === 'an old East gap')
            ? 12
            : history.includes('yesterday') || (region === 'East' && comparison?.fault === 'a recent East gap')
              ? 686
              : -1;
    if (name === 'PhysicalPartitionCount' && interval === 'PT5M' && report.mode === 'autoscale') {
        const count = metricResponse(name, [Array<number>((end - start) / 300_000).fill(2)]);
        count.value[0].timeseries[0].metadatavalues = [];
        count.value[0].timeseries[0].data?.forEach((point, index) => {
            point.timeStamp = new Date(start + index * 300_000);
        });
        return labelRegion(count);
    }
    const autoscale = report.mode === 'autoscale';
    if (
        interval !== 'PT1H' ||
        (autoscale ? !['AutoscaledRU', 'ProvisionedThroughput'].includes(name) : name !== 'NormalizedRUConsumption')
    ) {
        return undefined;
    }
    const response = metricResponse(
        name,
        Array.from({ length: name === 'AutoscaledRU' ? 2 : 1 }, (_, partition) =>
            Array.from({ length: (end - start) / HOUR }, (_, offset) => {
                const index = (start - first) / HOUR + offset;
                if (
                    index < 720 - measured ||
                    (index === gap && (!history.startsWith('one partition') || partition === 1))
                ) {
                    return undefined;
                }
                if (index === 701 && history.includes('95 percent peak')) {
                    return autoscale ? 4750 : 95;
                }
                if (regionPeak !== undefined) {
                    return regionPeak * (name === 'AutoscaledRU' ? 50 : name === 'ProvisionedThroughput' ? 100 : 1);
                }
                if (pattern) {
                    if (pattern === 'steady high provisioning') {
                        return 4500;
                    }
                    if (pattern === 'variable provisioning') {
                        return index % 2 ? 5000 : 2000;
                    }
                    if (pattern === 'steady 80 percent utilization') {
                        return 80;
                    }
                    if (pattern === 'steady 50 percent utilization') {
                        return 50;
                    }
                    if (pattern === 'utilization with one isolated burst' || pattern === 'bursty utilization') {
                        return (index + 1) % (pattern === 'bursty utilization' ? 24 : 720) === 0 ? 100 : 20;
                    }
                }
                return autoscale ? 500 : 5;
            }),
        ),
    );
    response.value[0].timeseries?.forEach((series) =>
        series.data?.forEach((point, index) => {
            point.timeStamp = new Date(start + index * HOUR);
        }),
    );
    if (name !== 'AutoscaledRU') {
        for (const series of response.value[0].timeseries ?? []) {
            series.metadatavalues = [];
        }
    }
    return labelRegion(response);
}

function economicsConfiguration(report: NonNullable<World['serverlessEconomics']>): DatabaseAccountGetResults {
    const config = report.configuration;
    const west = { locationName: 'West', isZoneRedundant: false };
    return {
        kind: 'GlobalDocumentDB',
        locations: config === 'missing region data' ? undefined : [west],
        readLocations: config === 'a second read region' ? [west, { locationName: 'East' }] : undefined,
        writeLocations: config === 'missing region data' ? undefined : [west],
        enableMultipleWriteLocations: false,
        enableFreeTier: config === 'free tier',
        enablePriorityBasedExecution:
            config === 'an unknown priority flag' ? undefined : config === 'priority execution',
        enableBurstCapacity: config === 'burst capacity',
        capabilities:
            config === 'unreported capabilities'
                ? undefined
                : config === 'an unknown capability'
                  ? [{ name: 'Unknown' }]
                  : config === 'serverless enabled'
                    ? [{ name: 'EnableServerless' }]
                    : [],
    };
}

function economicsUsage(report: NonNullable<World['serverlessEconomics']>, now: number) {
    const end = Math.floor(now / DAY) * DAY;
    const start = end - 30 * DAY;
    const metric = metricResponse('TotalRequestUnits', [[]], 'total');
    const data = metric.value[0].timeseries[0];
    data.metadatavalues = [];
    data.data = Array.from({ length: 720 + 12 }, (_, slot) => ({
        timeStamp: new Date(start + slot * HOUR),
        total: 1_000_000,
    })).filter((_, i) =>
        report.consumption === 'a quiet day' ? i >= 720 : report.consumption !== 'a month missing an hour' || i !== 640,
    );
    if (report.consumption === 'a mixed-grain month') {
        data.data.push({ timeStamp: new Date(start + 640.5 * HOUR), total: 1 });
    }
    return metric;
}

async function collectFixture(
    world: World,
    mode:
        | 'idle'
        | 'operations'
        | 'indexing'
        | 'backup'
        | 'queries'
        | 'serverless'
        | 'sizing'
        | 'economics'
        | 'contention'
        | 'ingestion',
): Promise<void> {
    const now =
        mode === 'economics'
            ? Date.UTC(2026, 0, 9, 12, 15)
            : mode === 'contention' || mode === 'ingestion'
              ? Date.UTC(2026, 0, 9, 23, 58)
              : mode === 'queries' || mode === 'sizing'
                ? Date.UTC(2026, 0, 9, 23, 55)
                : Math.floor(Date.now() / (5 * 60 * 1000)) * (5 * 60 * 1000);
    const cosmos = new CosmosDBManagementClient(noToken, 'sub');
    const count = world.backupStorage?.total ?? world.indexingBatch ?? 1;
    const ids =
        mode === 'contention'
            ? [
                  'Import',
                  'Checkout',
                  ...(world.contentionReport?.includes('different throttled siblings') ? ['Other'] : []),
              ]
            : mode === 'idle' && world.pool
              ? ['a', 'b', 'dedicated']
              : world.indexingRetry
                ? ['c', 'other']
                : world.indexingResponseOrder
                  ? ['items']
                  : Array.from({ length: count }, (_, i) => `c${i}`);
    const queryReport = mode === 'queries' ? world.queryReport : undefined;
    const sizing = mode === 'sizing' ? world.sizingReport : undefined;
    const economics = mode === 'economics' ? world.serverlessEconomics : undefined;
    const intervals = mode === 'contention' || mode === 'ingestion';
    const serverless = economics
        ? economics.configuration === 'serverless enabled'
        : mode === 'queries'
          ? queryReport?.serverless === true
          : mode !== 'idle' && mode !== 'sizing' && !intervals;
    const { ts: dbTs, systemData: dbSystemData } = armAge(world.pool?.databaseAge, now);
    const { ts: containerTs, systemData: containerSystemData } = queryReport
        ? (() => {
              const hours = queryAge(queryReport.age ?? '48 hours');
              return {
                  ts: undefined,
                  systemData: hours === undefined ? undefined : { createdAt: new Date(now - hours * HOUR) },
              };
          })()
        : armAge(sizing ? (sizing.history.includes('young') ? '2' : '60') : (world.pool?.containerAge ?? '30'), now);
    const retainedSpies: { mockRestore(): void }[] = [
        vi.spyOn(cosmos.databaseAccounts, 'get').mockResolvedValue({
            ...(economics && economicsConfiguration(economics)),
            systemData: { createdAt: new Date(now - 365 * DAY) },
        }),
        vi.spyOn(cosmos.sqlResources, 'listSqlDatabases').mockImplementation(() =>
            pagedItems<SqlDatabaseGetResults>(
                world.indexingResponseOrder
                    ? ['east', 'west'].map((id) => ({ resource: { id } }))
                    : ids.length
                      ? [
                            {
                                resource: { id: 'db', ts: dbTs },
                                systemData: world.pool?.malformedAge ? { createdAt: new Date(NaN) } : dbSystemData,
                            },
                        ]
                      : [],
            ),
        ),
        vi.spyOn(cosmos.sqlResources, 'listSqlContainers').mockImplementation(() =>
            pagedItems(
                ids.map((id) => ({
                    resource: {
                        id,
                        ts: containerTs,
                        indexingPolicy: {
                            indexingMode: mode === 'indexing' && !world.storageDenied ? 'consistent' : 'none',
                        },
                    },
                    systemData: containerSystemData,
                })),
            ),
        ),
        vi.spyOn(cosmos.sqlResources, 'getSqlDatabaseThroughput').mockImplementation(async () => {
            if (!world.pool && economics?.configuration !== 'a shared database' && mode !== 'contention') {
                throw Object.assign(new Error('No shared offer.'), { statusCode: 404 });
            }
            return { resource: { throughput: mode === 'contention' ? 4000 : 1000 } };
        }),
        vi
            .spyOn(cosmos.sqlResources, 'getSqlContainerThroughput')
            .mockImplementation(async (_rg, _name, _db, container) => {
                if (economics?.configuration === 'an incomplete inventory') {
                    throw Object.assign(new Error('Cannot read offer.'), { statusCode: 403 });
                }
                if (mode === 'contention' || (world.pool && container !== 'dedicated')) {
                    throw Object.assign(new Error('No dedicated offer.'), { statusCode: 404 });
                }
                return sizing?.mode === 'autoscale'
                    ? { resource: { autoscaleSettings: { maxThroughput: 10_000 } } }
                    : { resource: { throughput: sizing ? 10_000 : 1000 } };
            }),
    ];
    if (economics) {
        retainedSpies.push(
            vi.spyOn(cosmos.pipeline, 'sendRequest').mockImplementation(async (_http, request) => {
                assert.ok(request.url.includes('Microsoft.CostManagement/query'));
                economics.priceReads++;
                assert.equal(typeof request.body, 'string');
                const query = JSON.parse(String(request.body)) as {
                    dataset: { granularity: string };
                    timePeriod: { from: string; to: string };
                };
                const isBenchmark = String(request.body).includes('1M RUs');
                assert.equal(query.dataset.granularity, 'Daily');
                assert.ok(String(request.body).includes(isBenchmark ? 'ResourceLocation' : 'ResourceId'));
                const end = Math.floor(now / DAY) * DAY;
                const start = end - 30 * DAY;
                assert.equal(query.timePeriod.from, new Date(start).toISOString());
                assert.equal(query.timePeriod.to, new Date(end - 1).toISOString());
                const dailyEstimate =
                    economics.billing === 'tied throughput costs'
                        ? 24
                        : economics.billing === 'dearer serverless'
                          ? 48
                          : 12;
                const days =
                    economics.billing === 'no prices' && isBenchmark
                        ? 0
                        : economics.billing === 'a missing daily cost' && !isBenchmark
                          ? 29
                          : 30;
                const rows = Array.from({ length: days }, (_, day) => [
                    Number(new Date(start + day * DAY).toISOString().slice(0, 10).replace(/-/g, '')),
                    isBenchmark ? dailyEstimate : 24,
                    24,
                    'USD',
                    'Azure Cosmos DB',
                    isBenchmark ? '1M RUs' : '100 RU/s',
                ]);
                return {
                    request,
                    status: 200,
                    headers: createHttpHeaders(),
                    bodyAsText: JSON.stringify({
                        properties: {
                            columns: ['UsageDate', 'Cost', 'UsageQuantity', 'Currency', 'MeterCategory', 'Meter'].map(
                                (name, i) => ({ name, type: i < 3 ? 'Number' : 'String' }),
                            ),
                            rows,
                        },
                    }),
                };
            }),
        );
    }
    if (mode === 'backup') {
        retainedSpies.push(
            vi.spyOn(cosmos.pipeline, 'sendRequest').mockImplementation(async (_http, request) => ({
                request,
                status: 200,
                headers: createHttpHeaders(),
                bodyAsText: JSON.stringify({ value: [{ name: 'eastus', displayName: 'East US' }] }),
            })),
        );
    }
    world.operationReads = 0;
    world.storageReads = 0;
    const westResponse = Promise.withResolvers<void>();
    let westReads = 0;
    if (queryReport || sizing || economics || intervals) {
        retainedSpies.push(vi.spyOn(Date, 'now').mockReturnValue(now));
    }
    const indexingEvaluation = mode === 'indexing' ? vi.spyOn(indexingCostRiskDetector, 'evaluateResult') : undefined;
    if (indexingEvaluation) {
        retainedSpies.push(indexingEvaluation);
    }
    try {
        world.collected = await withMetrics(
            async (options) => {
                const name = options?.metricnames ?? '';
                if (economics && name === 'TotalRequestUnits' && !options?.filter) {
                    economics.usageReads++;
                    assert.equal(options?.interval, 'PT1H');
                    assert.equal(options?.aggregation, 'Total');
                    return economicsUsage(economics, now);
                }
                if (sizing) {
                    const reading = sizingRead(
                        sizing,
                        name,
                        options?.timespan ?? '',
                        now,
                        options?.interval,
                        options?.filter,
                    );
                    if (reading) {
                        return reading;
                    }
                }
                if (name === 'TotalRequestUnits' && mode === 'idle') {
                    const member = options?.filter?.includes("'b'");
                    if (!world.pool || (member && world.pool.memberRead === 'failed')) {
                        throw denied();
                    }
                    return idleMetricResponse(options, (index) => {
                        if (!member) {
                            return 0;
                        }
                        if (world.pool?.memberRead === 'empty') {
                            return undefined;
                        }
                        return world.pool?.memberRead === 'one-RU' && index === 0 ? 1 : 0;
                    });
                }
                if (name === 'TotalRequests' && mode === 'operations') {
                    const operations = options?.filter?.includes('OperationType');
                    if (operations) {
                        world.operationReads = (world.operationReads ?? 0) + 1;
                        if (world.operationDenied) {
                            throw denied();
                        }
                    }
                    const start = Date.parse(options?.timespan?.split('/')[0] ?? '');
                    const counts = (operations ? world.operations : world.statuses) ?? {};
                    return requestMetricResponse(
                        operations ? 'OperationType' : 'StatusCode',
                        start,
                        operations && world.operationsInLaterHour ? [{}, counts] : [counts],
                    );
                }
                if (
                    name === 'TotalRequests' &&
                    mode === 'serverless' &&
                    options?.filter?.includes("CollectionName eq 'c0'")
                ) {
                    const offsets = world.serverlessIncidentHours;
                    assert.ok(offsets?.length);
                    assert.equal(options.aggregation, 'Count');
                    assert.equal(options.interval, 'PT1H');
                    const first = Math.floor(now / HOUR) * HOUR - 72 * HOUR;
                    const buckets: Record<string, number>[] = Array.from({ length: 60 }, () => ({}));
                    for (const offset of offsets) {
                        buckets[offset] = { '200': 750, '429': 250 };
                    }
                    buckets[59] = { '200': 1_000_000 };
                    return requestMetricResponse('StatusCode', first, buckets);
                }
                if (name === 'DataUsageV2' && world.backupStorage) {
                    world.backupStorageTop = options?.top;
                    const storageIds = ids.slice(0, Math.min(world.backupStorage.observed ?? 0, options?.top ?? 10));
                    const response = metricResponse(
                        name,
                        storageIds.map(() => [1_000_000_000]),
                        'total',
                    );
                    response.value[0].unit = 'Bytes';
                    response.value[0].timeseries?.forEach((series, index) => {
                        series.metadatavalues = [
                            ...dims('db', storageIds[index]),
                            { name: { value: 'Region' }, value: 'East US' },
                        ];
                        series.data = [{ timeStamp: new Date(now), total: 1_000_000_000 }];
                    });
                    return response;
                }
                if (name === 'IndexUsage,DataUsage' && world.indexingRetry) {
                    return {
                        ...indexingMetricResponse('IndexUsage', options, 'db', []),
                        value: [
                            ...indexingMetricResponse('IndexUsage', options, 'db', [
                                { container: 'c', readings: [80], truncated: true },
                                { container: 'other', readings: [10] },
                            ]).value,
                            ...indexingMetricResponse(
                                'DataUsage',
                                options,
                                'db',
                                ids.map((container) => ({
                                    container,
                                    readings: Array<number>(72).fill(100),
                                })),
                            ).value,
                        ],
                    };
                }
                if (name === 'IndexUsage,DataUsage' && world.indexingBatch !== undefined) {
                    assert.ok(options?.timespan && options.interval && options.top && options.top >= ids.length);
                    const start = Date.parse(options.timespan.split('/')[0]);
                    const { windowMs, bucketMs } = DIAGNOSTIC_POLICY.indexing.observation;
                    const response = metricResponse(
                        'DataUsage',
                        ids.map(() => [100]),
                    );
                    response.timespan = options.timespan;
                    response.interval = options.interval;
                    response.value[0].unit = 'Bytes';
                    response.value[0].timeseries?.forEach((series, i) => {
                        series.metadatavalues = dims('db', ids[i]);
                        series.data = Array.from({ length: windowMs / bucketMs }, (_, bucket) => ({
                            timeStamp: new Date(start + bucket * bucketMs),
                            maximum: 100,
                        }));
                    });
                    return response;
                }
                if (
                    name === 'DataUsage' &&
                    options?.interval === DIAGNOSTIC_POLICY.storageGrowth.observation.interval &&
                    options.aggregation === 'Maximum'
                ) {
                    const [start, end] = (options.timespan ?? '').split('/').map(Date.parse);
                    assert.equal(
                        Math.floor(end / HOUR) * HOUR - start,
                        DIAGNOSTIC_POLICY.storageGrowth.observation.windowMs,
                    );
                    return metricResponse(name, []);
                }
                if (name === 'IndexUsage' || name === 'DataUsage') {
                    world.storageReads = (world.storageReads ?? 0) + 1;
                    if (world.storageDenied) {
                        throw denied();
                    }
                    if (mode === 'indexing') {
                        const container = /CollectionName eq '([^']+)'/.exec(options?.filter ?? '')?.[1];
                        assert.ok(container);
                        if (world.indexingResponseOrder) {
                            const database = /DatabaseName eq '(east|west)'/.exec(options?.filter ?? '')?.[1];
                            assert.ok(database);
                            if (database === 'east') {
                                let timer: ReturnType<typeof setTimeout> | undefined;
                                try {
                                    await Promise.race([
                                        westResponse.promise,
                                        new Promise<never>((_, reject) => {
                                            timer = setTimeout(
                                                () =>
                                                    reject(new Error('West indexing reads did not run concurrently.')),
                                                1000,
                                            );
                                        }),
                                    ]);
                                } finally {
                                    clearTimeout(timer);
                                }
                            }
                            world.indexingResponseOrder.push(`${database}/${name}`);
                            if (database === 'west' && ++westReads === 2) {
                                westResponse.resolve();
                            }
                            return indexingMetricResponse(name, options, database, [
                                { container, readings: [name === 'DataUsage' ? 100 : database === 'east' ? 60 : 5] },
                            ]);
                        }
                        if (world.indexingRetry && name === 'IndexUsage' && container === 'c') {
                            const retry = world.indexingRetry;
                            const readings = retry === 'complete' ? [...Array<number>(70).fill(5), 5, undefined] : [80];
                            return indexingMetricResponse(
                                name,
                                options,
                                'db',
                                retry === 'empty' ? [] : [{ container, readings, truncated: retry === 'prefix' }],
                            );
                        }
                        return indexingMetricResponse(name, options, 'db', [
                            { container, readings: [name === 'IndexUsage' ? 60 : 100] },
                        ]);
                    }
                }
                return metricResponse(name, []);
            },
            async (monitor) => {
                const activity = vi.spyOn(monitor.activityLogs, 'list').mockImplementation(() => pagedItems([]));
                const settings = vi.spyOn(monitor.diagnosticSettings, 'list').mockImplementation(() =>
                    pagedItems(
                        queryReport
                            ? [
                                  {
                                      workspaceId: '/fixture-workspace',
                                      logAnalyticsDestinationType: 'Dedicated',
                                      systemData:
                                          queryReport.historyHours === undefined
                                              ? undefined
                                              : { lastModifiedAt: new Date(now - queryReport.historyHours * HOUR) },
                                      logs: ['QueryRuntimeStatistics', 'DataPlaneRequests'].map((category) => ({
                                          category,
                                          enabled: true,
                                      })),
                                  },
                              ]
                            : [],
                    ),
                );
                try {
                    return await collectDerivedAdvisories({
                        cosmosClient: cosmos,
                        monitorClient: monitor,
                        accountId,
                        resourceGroup: 'rg',
                        accountName: world.account.accountName,
                        accountConfig: world.account,
                        isServerless: serverless,
                        logsClient: queryReport
                            ? fixtureQueryLogs(queryReport)
                            : intervals
                              ? intervalLogs(world, now)
                              : undefined,
                        advisoryThresholds: DEFAULT_ADVISORY_THRESHOLDS,
                        costContext: economics
                            ? { ...costContext, locationNames: ['West'], zoneRedundantRegionCount: 0 }
                            : mode === 'backup'
                              ? costContext
                              : sizing?.comparison
                                ? {
                                      ...costContext,
                                      isServerless: false,
                                      freeTier: false,
                                      multiRegionWritesEnabled: world.account.multiRegionWritesEnabled,
                                      writeRegionCount: world.account.multiRegionWritesEnabled ? 2 : 1,
                                      locationNames: sizing.comparison.regions ? ['West', 'East'] : ['East US'],
                                      zoneRedundancyByLocation: sizing.comparison.unknownZones
                                          ? undefined
                                          : sizing.comparison.regions
                                            ? [false, false]
                                            : [false],
                                      zoneRedundantRegionCount: sizing.comparison.unknownZones ? undefined : 0,
                                  }
                                : undefined,
                    });
                } finally {
                    activity.mockRestore();
                    settings.mockRestore();
                }
            },
        );
        if (indexingEvaluation) {
            world.collectedIndexing = indexingEvaluation.mock.calls.map(([input]) => input);
        }
    } finally {
        retainedSpies.forEach((spy) => spy.mockRestore());
    }
}

function coverage(world: World, rule: DerivedAdvisoryRule) {
    const entry = world.collected?.detectorCoverage.find((item) => item.rule === rule);
    assert.ok(entry, 'Expected production coverage.');
    return entry;
}

function findings(world: World, rule: DerivedAdvisoryRule) {
    assert.ok(world.collected, 'Expected a collected report.');
    return world.collected.advisories.filter((finding) => finding.rule === rule);
}

async function priceFinding(world: World): Promise<void> {
    const bill = world.idleBill;
    const finding = world.result && 'advisory' in world.result ? world.result.advisory : undefined;
    assert.ok(bill?.meter && bill.cost !== undefined && finding);
    world.advisory = finding;
    world.pricedAdvisories = [finding];
    const cosmosClient = new CosmosDBManagementClient(noToken, 'sub');
    const send = vi.spyOn(cosmosClient.pipeline, 'sendRequest').mockImplementation(async (_http, request) => ({
        request,
        status: 200,
        headers: createHttpHeaders(),
        bodyAsText: JSON.stringify({
            properties: {
                columns: [
                    { name: 'Cost', type: 'Number' },
                    { name: 'UsageQuantity', type: 'Number' },
                    { name: 'MeterCategory', type: 'String' },
                    { name: 'Meter', type: 'String' },
                    { name: 'Currency', type: 'String' },
                ],
                rows: [[bill.cost, 1000, 'Azure Cosmos DB', bill.meter, 'USD']],
            },
        }),
    }));
    try {
        await withMetrics(metricResponse('TotalRequestUnits', []), (monitorClient) =>
            enrichAdvisoryCosts({
                advisories: [finding],
                accountId,
                cosmosClient,
                monitorClient,
                now: Date.now(),
                context: {
                    ...costContext,
                    locationNames: Array.from({ length: bill.regions }, (_, i) => `region-${i}`),
                    multiRegionWritesEnabled: bill.multiWrite,
                    writeRegionCount: bill.multiWrite ? bill.regions : 1,
                    zoneRedundantRegionCount: bill.zoneRegions,
                    freeTier: false,
                    isServerless: false,
                },
            }),
        );
    } finally {
        send.mockRestore();
    }
}

export const reportBindings: readonly Binding[] = [
    given(/^shared members Import and Checkout have (.+)$/, (world, match) => {
        assert.ok(world.shared);
        world.contentionReport = match[1];
    }),
    when(/^CODA reports DX-003$/, (world) => collectFixture(world, 'contention')),
    then(/^the report retains (\d+) observed 429s$/, (world, match) => {
        const observation = world.collected?.observations?.find(({ rule }) => rule === 'SharedThroughputStarvation');
        assert.match(observation?.description ?? '', new RegExp(`returned ${match[1]} observed HTTP 429 responses`));
    }),
    then(
        /^it reports (possible contention|likely contention|observations only) for the shared database$/,
        (world, match) => {
            const [finding] = findings(world, 'SharedThroughputStarvation');
            assert.equal(finding?.severity, match[1] === 'likely contention' ? 'High' : undefined);
            const description =
                world.collected?.observations?.find(({ rule }) => rule === 'SharedThroughputStarvation')?.description ??
                '';
            assert.equal(description.includes('Possible contention'), match[1] === 'possible contention');
        },
    ),
    then(/^the action first investigates pacing or scheduling$/, (world) => {
        assert.match(
            findings(world, 'SharedThroughputStarvation')[0]?.suggestedAction ?? '',
            /^Investigate pacing or scheduling first/,
        );
    }),
    then(/^dedicated throughput is conditional on coexistence and isolation, not a migration instruction$/, (world) => {
        const action = findings(world, 'SharedThroughputStarvation')[0]?.suggestedAction ?? '';
        assert.match(
            action,
            /If the workloads must coexist and still require isolation, evaluate dedicated throughput/,
        );
        assert.doesNotMatch(action, /migrat/i);
    }),
    given(
        /^the first interval has (\d+) write attempts with (\d+) throttled and (\d+) Read attempts with (\d+) throttled$/,
        (world, match) => {
            world.writeActivity = {
                rows: [
                    { offset: -2, operation: 'writes', requests: number(match[1]), throttled: number(match[2]), ru: 0 },
                    { offset: -2, operation: 'Read', requests: number(match[3]), throttled: number(match[4]), ru: 0 },
                ],
            };
        },
    ),
    given(/^the first interval has 10 write attempts with 10 throttled and no Read records$/, (world) => {
        world.writeActivity = { rows: [{ offset: -2, operation: 'writes', requests: 10, throttled: 10, ru: 100 }] };
    }),
    given(/^writes only in the morning and 10 of 10 Read attempts throttled in the evening$/, (world) => {
        world.writeActivity = {
            rows: [
                { offset: -100, operation: 'writes', requests: 1000, throttled: 0, ru: 9000 },
                { offset: -2, operation: 'Read', requests: 10, throttled: 10, ru: 1 },
            ],
        };
    }),
    given(/^writes and 10 of 10 unattributed attempts throttled in the same interval$/, (world) => {
        world.writeActivity = {
            rows: [
                { offset: -2, operation: 'writes', requests: 1000, throttled: 0, ru: 9000 },
                { offset: -2, operation: '', requests: 10, throttled: 10, ru: 1 },
            ],
        };
    }),
    when(/^the customer requests the DX-010 report$/, (world) => collectFixture(world, 'ingestion')),
    then(/^the report shows (finding|observation) with severity (medium|high|none)$/, (world, match) => {
        assert.ok(world.collected?.observations?.some(({ rule }) => rule === 'UncontrolledIngestion'));
        const [finding] = findings(world, 'UncontrolledIngestion');
        assert.equal(finding?.severity.toLowerCase(), match[1] === 'finding' ? match[2] : undefined);
    }),
    then(/^it reports (\d+) of (\d+) writes and (\d+) of (\d+) Read attempts$/, (world, match) => {
        const description =
            world.collected?.observations?.find(({ rule }) => rule === 'UncontrolledIngestion')?.description ?? '';
        assert.ok(description.includes(`${match[1]} of ${match[2]} writes; ${match[3]} of ${match[4]} Read attempts`));
    }),
    then(/^the two intervals and their operation counts remain separate$/, (world) => {
        const observations = world.collected?.observations?.filter(({ rule }) => rule === 'UncontrolledIngestion');
        assert.equal(observations?.length, 2);
        assert.ok(
            observations?.some(
                ({ description }) => description.includes('0 of 1000 writes') && !description.includes('Read'),
            ),
        );
        assert.ok(
            observations?.some(
                ({ description }) => description.includes('10 of 10 Read attempts') && !description.includes('writes'),
            ),
        );
    }),
    then(/^the report identifies incomplete operation attribution$/, (world) => {
        assert.ok(
            world.collected?.observations?.some(
                ({ rule, description }) =>
                    rule === 'UncontrolledIngestion' &&
                    description.includes('Operation attribution or request evidence is incomplete'),
            ),
        );
    }),
    given(
        /^a provisioned account with (a second read region|a shared database|free tier|priority execution|burst capacity|serverless enabled|an incomplete inventory|missing region data|unreported capabilities|an unknown capability|an unknown priority flag)$/,
        (world, match) => {
            world.serverlessEconomics = { configuration: match[1], usageReads: 0, priceReads: 0 };
        },
    ),
    given(
        /^a compatible account with (a quiet day|a month missing an hour|a mixed-grain month|a steady month) and (complete daily prices|cheaper serverless|tied throughput costs|dearer serverless|no prices|a missing daily cost)$/,
        (world, match) => {
            world.serverlessEconomics = { consumption: match[1], billing: match[2], usageReads: 0, priceReads: 0 };
        },
    ),
    when(/^the customer requests the production DX-014 report$/, (world) => {
        world.account.api = API.Core;
        return collectFixture(world, 'economics');
    }),
    then(
        /^eligibility is (not applicable|eligibility unverified) and no consumption or pricing is read$/,
        (world, match) => {
            assert.ok(world.serverlessEconomics);
            assert.equal(world.serverlessEconomics.usageReads, 0);
            assert.equal(world.serverlessEconomics.priceReads, 0);
            assert.equal(
                world.collected?.observations?.find((item) => item.rule === 'ServerlessCandidate')
                    ?.serverlessEconomicsState,
                match[1].replace(' ', '_'),
            );
        },
    ),
    then(
        /^consumption is visible and the economic result is (incomplete_history|serverless_candidate|not_cheaper|pricing_unavailable)$/,
        (world, match) => {
            assert.ok(world.serverlessEconomics);
            assert.equal(world.serverlessEconomics.usageReads, 1);
            assert.equal(world.serverlessEconomics.priceReads, match[1] === 'incomplete_history' ? 0 : 2);
            assert.equal(
                world.collected?.observations?.find((item) => item.rule === 'ServerlessCandidate')
                    ?.serverlessEconomicsState,
                match[1],
            );
            assert.deepEqual(
                findings(world, 'ServerlessCandidate').map(({ severity }) => severity),
                match[1] === 'serverless_candidate' ? ['Low'] : [],
            );
        },
    ),
    then(/^no migration advice or savings is issued$/, (world) => {
        for (const finding of findings(world, 'ServerlessCandidate')) {
            assert.doesNotMatch(finding.suggestedAction, /migrat/i);
            assert.equal(finding.costEstimate, undefined);
            assert.equal(recoverableCapacity(finding), undefined);
            assert.ok(!finding.agentKitRule);
        }
    }),
    given(
        /^(?:a (manual)|an (autoscale)) offer of 10000 RU\/s with (.+) of low (?:manual utilization|scaled throughput)$/,
        (world, match) => {
            world.sizingReport = { mode: match[1] ? 'manual' : 'autoscale', history: match[3] };
        },
    ),
    when(/^the customer requests a production DX-(?:001|011) throughput report$/, (world) =>
        collectFixture(world, 'sizing'),
    ),
    given(
        /^(?:a (manual)|an (autoscale)) offer of 10000 RU\/s with (.+) of (bursty utilization|utilization with one isolated burst|steady (?:50|80) percent utilization|steady high provisioning|variable provisioning)$/,
        (world, match) => {
            world.sizingReport = {
                mode: match[1] ? 'manual' : 'autoscale',
                history: match[3],
                comparison: { pattern: match[4] },
            };
        },
    ),
    given(/^the throughput comparison has unverified zone status$/, (world) => {
        assert.ok(world.sizingReport?.comparison);
        world.sizingReport.comparison.unknownZones = true;
    }),
    given(/^the throughput comparison has two regions$/, (world) => {
        assert.ok(world.sizingReport?.comparison);
        world.sizingReport.comparison.regions = [90, 90];
        world.sizingReport.comparison.fault = 'global only';
        world.account.regionCount = 2;
        world.account.perRegionPerPartitionAutoscaleEnabled = true;
    }),
    given(
        /^a (traditional|dynamic) two-region (single-write|multi-write) account with 30 days of (manual|autoscale) peaks at (\d+) percent in West and (\d+) percent in East and (.+)$/,
        (world, match) => {
            world.account.perRegionPerPartitionAutoscaleEnabled = match[1] === 'dynamic';
            world.account.multiRegionWritesEnabled = match[2] === 'multi-write';
            world.account.regionCount = 2;
            world.sizingReport = {
                mode: match[3] === 'manual' ? 'manual' : 'autoscale',
                history: '30 full days',
                comparison: { pattern: 'regional', regions: [number(match[4]), number(match[5])], fault: match[6] },
            };
        },
    ),
    when(/^the customer requests a production DX-(?:012|013) throughput report$/, (world) => {
        assert.ok(world.sizingReport);
        world.sizingReport.comparison ??= { pattern: 'low scaled throughput' };
        if (!world.sizingReport.comparison.regions) {
            world.account.multiRegionWritesEnabled = false;
            world.account.perRegionPerPartitionAutoscaleEnabled = true;
        }
        return collectFixture(world, 'sizing');
    }),
    then(/^the throughput report provides (a switch to autoscale|a switch to manual|no switch)$/, (world, match) => {
        const rule = world.sizingReport?.mode === 'manual' ? 'AutoscaleCandidate' : 'AutoscaleToManualCandidate';
        const [finding] = findings(world, rule);
        assert.equal(Boolean(finding), match[1] !== 'no switch');
        if (finding) {
            assert.equal(finding.severity, 'Medium');
            assert.equal(finding.evidence?.equalCapacityRu, 10_000);
            assert.equal(finding.costEstimate, undefined);
            assert.equal(recoverableCapacity(finding), undefined);
        }
    }),
    then(
        /^the throughput comparison result is (lower_estimated_cost|not_cheaper|regional_prices_required|review|incomplete_week)$/,
        (world, match) => {
            const rule = world.sizingReport?.mode === 'manual' ? 'AutoscaleCandidate' : 'AutoscaleToManualCandidate';
            assert.equal(
                world.collected?.observations?.find((item) => item.rule === rule)?.throughputComparisonResult,
                match[1],
            );
        },
    ),
    then(/^the throughput comparison has no supported pricing estimate$/, (world) => {
        const rule = world.sizingReport?.mode === 'manual' ? 'AutoscaleCandidate' : 'AutoscaleToManualCandidate';
        assert.equal(findings(world, rule).length, 0);
        const result = world.collected?.observations?.find((item) => item.rule === rule)?.throughputComparisonResult;
        assert.ok(result === 'unverified_terms' || result === 'incomplete_week');
    }),
    then(
        /^the throughput report provides (observations only|review only|a lower setting|a lower ceiling|no downsize)$/,
        (world, match) => {
            if (world.sizingReport?.comparison) {
                const rule = world.sizingReport.mode === 'manual' ? 'AutoscaleCandidate' : 'AutoscaleToManualCandidate';
                const observation = world.collected?.observations?.find((item) => item.rule === rule);
                assert.ok(observation);
                assert.equal(findings(world, rule).length, 0);
                assert.equal(observation.description.includes('is representative'), match[1] === 'review only');
                return;
            }
            const rule = world.sizingReport?.mode === 'manual' ? 'OverProvisioning' : 'AutoscaleMaxOverProvisioned';
            const review = world.collected?.observations?.find((item) => item.rule === rule);
            assert.ok(review);
            const [finding] = findings(world, rule);
            assert.equal(Boolean(finding), match[1].startsWith('a lower'));
            if (match[1].startsWith('a lower')) {
                assert.equal(
                    finding?.evidence?.[rule === 'OverProvisioning' ? 'recommendedRu' : 'recommendedMaxRu'],
                    rule === 'OverProvisioning' ? 650 : 1300,
                );
            } else {
                assert.equal(review.description.includes('is typical'), match[1] === 'review only');
            }
        },
    ),
    given(/^serverless 429 incidents in UTC hour offsets ([\d,]+) plus a quiet busy hour$/, (world, match) => {
        world.serverlessIncidentHours = match[1].split(',').map(number);
    }),
    when(/^CODA reports the serverless container$/, (world) => collectFixture(world, 'serverless')),
    then(/^the incident remains High with its hourly count and rate$/, (world) => {
        const [finding] = findings(world, 'ServerlessThrottling');
        assert.equal(finding?.severity, 'High');
        assert.equal(finding.evidence?.throttledRequests, 250);
        assert.equal(finding.evidence?.totalRequests, 1000);
        assert.equal(finding.evidence?.throttleRatePercent, 25);
        assert.equal(
            world.collected?.observations?.filter(({ rule }) => rule === 'ServerlessThrottling').length,
            world.serverlessIncidentHours?.length,
        );
    }),
    then(/^the conditional account-level capacity review is (present|absent)$/, (world, match) => {
        const [finding] = findings(world, 'ServerlessThrottling');
        assert.equal(finding?.evidence?.capacityReview, match[1] === 'present');
        assert.equal(
            finding?.suggestedAction.includes('review account-level capacity options'),
            match[1] === 'present',
        );
    }),
    given(
        /^a (provisioned|serverless) container with (.+) of verified age and (.+) of query and raw-request logging history$/,
        (world, match) => {
            world.queryReport = {
                serverless: match[1] === 'serverless',
                age: match[2],
                historyHours: queryAge(match[3]),
                patterns: [],
            };
        },
    ),
    given(/^(\d+) observed queries each touch four partitions, all in the last hour$/, (world, match) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns = [{ count: number(match[1]), fanout: 4, starts: ['-1800', '-60'] }];
    }),
    given(/^the query log read returns a partial error$/, (world) => {
        assert.ok(world.queryReport);
        world.queryReport.partial = true;
    }),
    when(/^(?:the customer requests the DX-002 report|CODA reports the container)$/, (world) =>
        collectFixture(world, 'queries'),
    ),
    then(
        /^the DX-002 report shows (Low investigation|occasional fan-out|observation only) for (\d+) observed fan-out queries$/,
        (world, match) => {
            const review = world.collected?.observations?.find(({ rule }) => rule === 'CrossPartitionQuery');
            assert.match(review?.description ?? '', new RegExp(`Observed ${match[2]} fan-out queries`));
            assert.equal(
                findings(world, 'CrossPartitionQuery')[0]?.severity,
                match[1] === 'Low investigation' ? 'Low' : undefined,
            );
            if (match[1] === 'occasional fan-out') {
                assert.match(review?.description ?? '', /fan-out was occasional/i);
            } else if (match[1] === 'observation only') {
                assert.match(review?.description ?? '', /history was not verified/i);
            }
        },
    ),
    then(/^the fan-out report is incomplete without observations or query-change advice$/, (world) => {
        assert.deepEqual(findings(world, 'CrossPartitionQuery'), []);
        assert.ok(
            world.collected?.logSource.failures?.some(
                ({ operation, kind }) => operation === 'crossPartition' && kind === 'partialFailure',
            ),
        );
        assert.ok(!world.collected?.observations?.some(({ rule }) => rule === 'CrossPartitionQuery'));
    }),
    given(/^the container has a full day of verified query logging history$/, (world) => {
        world.queryReport = { age: '48 hours', historyHours: 48, patterns: [] };
    }),
    given(/^the same order lookup fans out (\d+) times throughout the day for (\d+) measured RU$/, (world, match) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns.push({
            count: number(match[1]),
            fanout: 4,
            starts: ['08:00:00', '10:00:00', '12:00:00'],
            ru: number(match[2]),
        });
    }),
    given(/^the only other queries are (\d+) single-partition executions$/, (world, match) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns.push({ count: number(match[1]), fanout: 1, starts: [] });
    }),
    given(/^(\d+) lookups run throughout the day and each touches eight physical partitions$/, (world, match) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns.push({
            count: number(match[1]),
            fanout: 8,
            starts: ['08:00:00', '10:00:00', '12:00:00'],
        });
    }),
    given(/^the complete query counts include no single-partition execution$/, (world) => {
        assert.ok(world.queryReport?.patterns.every(({ fanout, oneLocal }) => fanout > 1 && !oneLocal));
    }),
    given(/^a single nightly report is the only observed logical query execution$/, (world) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns = [{ count: 1, fanout: 1, starts: ['22:00:00'] }];
    }),
    given(/^it touches eight physical partitions$/, (world) => {
        assert.ok(world.queryReport?.patterns[0]);
        world.queryReport.patterns[0].fanout = 8;
    }),
    given(/^all executions of the (\d+) most frequent shapes fan out throughout the day$/, (world, match) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns = Array.from({ length: number(match[1]) }, () => ({
            count: 100,
            fanout: 8,
            starts: ['08:00:00', '10:00:00', '12:00:00'],
        }));
    }),
    given(/^another query shape ran once and touched only one physical partition$/, (world) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns.push({ count: 1, fanout: 1, starts: [] });
    }),
    given(/^a query shape ran throughout the day and usually touched eight physical partitions$/, (world) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns = [{ count: 100, fanout: 8, starts: ['08:00:00', '10:00:00', '12:00:00'] }];
    }),
    given(/^one execution of that shape touched only one physical partition$/, (world) => {
        assert.ok(world.queryReport?.patterns[0]);
        world.queryReport.patterns[0].oneLocal = true;
    }),
    given(/^the only logical queries start at (.+) UTC$/, (world, match) => {
        assert.ok(world.queryReport);
        const starts = match[1].split(', ');
        world.queryReport.patterns = [{ count: starts.length, fanout: 8, starts }];
    }),
    given(/^every execution is verified to have touched multiple physical partitions$/, (world) => {
        assert.ok(world.queryReport?.patterns.every(({ fanout, oneLocal }) => fanout > 1 && !oneLocal));
    }),
    given(/^single-partition queries and two fan-out executions of one lookup (\d+) seconds apart$/, (world, match) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns = [
            { count: 6, fanout: 1, starts: [] },
            { count: 2, fanout: 8, starts: ['-1', `-${number(match[1]) + 1}`] },
        ];
    }),
    given(/^single-partition queries and two different lookups each fanning out once two hours apart$/, (world) => {
        assert.ok(world.queryReport);
        world.queryReport.patterns = [
            { count: 6, fanout: 1, starts: [] },
            { count: 1, fanout: 8, starts: ['08:00:00'] },
            { count: 1, fanout: 8, starts: ['10:00:00'] },
        ];
    }),
    then(/^DX-007 shows a design-review prompt with the lookup frequency and total measured RU$/, (world) => {
        const item = world.collected?.observations?.find(({ rule }) => rule === 'ShardKeyMisalignment');
        assert.match(item?.description ?? '', /design review.+20000 times.+120000 measured RU/i);
    }),
    then(
        /^DX-007 (?:adds no separate severity, graded finding count, or re-key recommendation|reports the observation without severity or a re-key recommendation)$/,
        (world) => {
            assert.deepEqual(findings(world, 'ShardKeyMisalignment'), []);
            assert.ok(world.collected?.observations?.some(({ rule }) => rule === 'ShardKeyMisalignment'));
        },
    ),
    then(/^the actionable DX-002 query-routing finding remains visible$/, (world) => {
        assert.ok(findings(world, 'CrossPartitionQuery').some(({ supersededBy }) => !supersededBy));
    }),
    then(/^DX-007 is High and explicitly recommends re-keying the container$/, (world) => {
        const [finding] = findings(world, 'ShardKeyMisalignment');
        assert.equal(finding?.severity, 'High');
        assert.match(finding.suggestedAction, /re-key the container/i);
    }),
    then(/^the recurring all-query High and re-key rule (applies|does not apply)$/, (world, match) => {
        assert.equal(findings(world, 'ShardKeyMisalignment').length === 1, match[1] === 'applies');
    }),
    then(/^the mixed-workload design-review prompt (applies|does not apply)$/, (world, match) => {
        const item = world.collected?.observations?.find(({ rule }) => rule === 'ShardKeyMisalignment');
        assert.equal(item?.description.includes('Design review:') ?? false, match[1] === 'applies');
    }),
    given(/^the idle control is a 60-day-old offer with 30 days of five-minute readings$/, (world) => {
        world.age = 60;
    }),
    given(/^the middle five-minute reading is (missing|returned null|[\d.]+ RU)$/, (world, match) => {
        const reading = match[1];
        world.idleMiddleSample =
            reading === 'missing' || reading === 'returned null' ? reading : number(reading.split(' ')[0]);
    }),
    given(/^the optional utilization read is denied$/, (world) => {
        world.idleUtilizationDenied = true;
    }),
    then(/^utilization is reported as unavailable$/, (world) => {
        observation(world);
        assert.deepEqual(world.idleMetricReads, ['TotalRequestUnits']);
        assert.equal(world.advisory?.evidence?.utilizationPercent, undefined);
    }),
    then(/^the abstention reason is no_data$/, (world) => {
        const result = observation(world);
        assert.ok('abstentionReason' in result);
        assert.equal(result.abstentionReason, 'no_data');
    }),
    then(/^no decommissioning guidance is returned$/, (world) => {
        assert.equal(world.advisory, undefined);
    }),
    when(/^the required dedicated consumption read is denied$/, (world) => collectFixture(world, 'idle')),
    then(/^the report shows a failed check with no recovery or decommissioning guidance$/, (world) => {
        assert.deepEqual(findings(world, 'IdleContainer'), []);
        assert.equal(coverage(world, 'IdleContainer').status, 'unavailable');
        assert.deepEqual(coverage(world, 'IdleContainer').unavailableReasons, ['rbac']);
    }),
    given(/^a year-old account with a shared database and a dedicated sibling$/, (world) => {
        world.pool = {};
    }),
    given(/^the shared database creation age is (\S+) days and the dedicated age is (\S+) days$/, (world, match) => {
        assert.ok(world.pool);
        Object.assign(world.pool, { databaseAge: match[1], containerAge: match[2] });
    }),
    given(/^the creation lookup raises a parsing error$/, (world) => {
        assert.ok(world.pool);
        world.pool.malformedAge = true;
    }),
    given(
        /^shared member B returns (\S+) consumption while A and the dedicated sibling report zero$/,
        (world, match) => {
            assert.ok(world.pool);
            world.pool.memberRead = match[1];
        },
    ),
    when(/^CODA runs the production idle checks$/, (world) => collectFixture(world, 'idle')),
    then(/^the shared pool result is (\S+) with reason (\S+)$/, (world, match) => {
        const finding = findings(world, 'IdleContainer').find((item) => item.scope === 'db');
        const sampleFailure = world.collected?.metricSource.failures.find(
            (item) => item.rule === 'IdleContainer' && item.scope === 'db',
        );
        const measurement = world.collected?.observations?.some(
            (item) => item.rule === 'IdleContainer' && item.scope === 'db',
        );
        const classification = finding ? 'finding' : sampleFailure || measurement ? 'abstained' : 'not_detected';
        assert.equal(classification, match[1]);
        if (finding) {
            assert.equal(match[2], 'idle');
            assert.equal(recoverableCapacity(finding), 1000);
        } else if (classification === 'abstained') {
            const state = coverage(world, 'IdleContainer');
            assert.ok(
                state.status === 'partial' || state.status === 'unavailable' || state.status === 'insufficientData',
            );
            assert.equal(
                sampleFailure?.reason,
                match[2] === 'incomplete_shared_pool' ? 'rbac' : match[2] === 'too_new' ? undefined : 'noData',
            );
        }
    }),
    then(/^the shared pool records the age lookup error$/, (world) => {
        assert.ok(findings(world, 'IdleContainer').some((item) => item.scope === 'db/dedicated'));
        const failure = world.collected?.metricSource.failures.find(
            (item) => item.rule === 'IdleContainer' && item.scope === 'db',
        );
        assert.equal(failure?.detail, 'invalidResourceCreationTime');
    }),
    then(/^the dedicated result is (\S+)$/, (world, match) => {
        assert.equal(
            findings(world, 'IdleContainer').some((item) => item.scope === 'db/dedicated') ? 'finding' : 'abstained',
            match[1],
        );
    }),
    given(
        /^a paid (single-write|multi-write) account in (\d+) regions with (\d+|unknown) zone-redundant regions$/,
        (world, match) => {
            world.idleBill = {
                multiWrite: match[1] === 'multi-write',
                regions: number(match[2]),
                zoneRegions: match[3] === 'unknown' ? undefined : number(match[3]),
            };
        },
    ),
    given(/^the amortized bill shows (\S+) USD for 1000 units of "([^"]+)"$/, (world, match) => {
        assert.ok(world.idleBill);
        Object.assign(world.idleBill, { cost: number(match[1]), meter: match[2] });
    }),
    when(
        /^CODA prices DX-004 for (manual|autoscale) throughput of (\S+) RU\/s with TotalRequestUnits samples of (\S+)$/,
        async (world, match) => {
            world.result = idleContainerDetector.evaluateResult({
                databaseId: 'db',
                containerId: 'c0',
                resourceAgeDays: 30,
                throughputMode: match[1] === 'manual' ? 'dedicated' : 'autoscale',
                provisionedRu: number(match[2]),
                peakRuPerBucket: number(match[3]),
                completeZeroWindow: true,
            });
            await priceFinding(world);
        },
    ),
    when(
        /^CODA prices DX-001 for manual throughput of (\S+) RU\/s with NormalizedRUConsumption samples of (\S+)$/,
        async (world, match) => {
            world.result = overProvisioningDetector.evaluateResult(
                {
                    databaseId: 'db',
                    containerId: 'c0',
                    resourceAgeDays: 30,
                    provisionedRu: number(match[1]),
                    ruPercents: Array<number>(DIAGNOSTIC_POLICY.overProvisioning.minSamples).fill(number(match[2])),
                },
                DEFAULT_ADVISORY_THRESHOLDS.overProvisioningBandPercent,
            );
            await priceFinding(world);
        },
    ),
    when(
        /^CODA prices DX-011 for autoscale throughput of (\S+) RU\/s with AutoscaledRU samples of (\S+)$/,
        async (world, match) => {
            const configuredMaxRu = number(match[1]);
            const percent = (100 * number(match[2])) / configuredMaxRu;
            world.result = autoscaleMaxOverProvisionedDetector.evaluateResult(
                {
                    databaseId: 'db',
                    containerId: 'c0',
                    resourceAgeDays: 30,
                    configuredMaxRu,
                    avgPercent: percent,
                    peakPercent: percent,
                    sampleCount: DIAGNOSTIC_POLICY.autoscaleUtilization.minSamples,
                },
                DEFAULT_ADVISORY_THRESHOLDS.overProvisioningBandPercent,
            );
            await priceFinding(world);
        },
    ),
    when(/^CODA reports DX-008 with (\S+) manual RU\/s per region$/, (world, match) => {
        const bill = world.idleBill;
        assert.ok(bill?.meter && bill.cost !== undefined);
        world.inputs.accountConfig = {
            ...world.account,
            accountName: 'fixture-dev',
            multiRegionWritesEnabled: bill.multiWrite,
            regionCount: bill.regions,
            writeRegionCount: bill.regions,
            isServerless: false,
        };
        world.inputs.manualRegionalCapacityRu = number(match[1]);
        world.result = multiRegionWriteAntipatternDetector.evaluateResult(
            world.inputs.accountConfig,
            world.inputs.manualRegionalCapacityRu,
        );
        world.advisory = world.result.advisory;
    }),
    then(/^the report shows an ungraded review prompt and an (\S+) regional RU\/s footprint$/, (world, match) => {
        assert.equal(world.advisory, undefined);
        assert.equal(observed(world, 'globalRegionalFootprintRu'), number(match[1]));
    }),
    then(/^physical recoverable capacity stays (\S+) RU\/s$/, (world, match) => {
        assert.ok(world.advisory);
        near(recoverableCapacity(world.advisory), match[1]);
    }),
    then(/^the monthly estimate is (\S+) USD for (\S+) billed units per hour$/, (world, match) => {
        const estimate = world.advisory?.costEstimate;
        assert.equal(estimate?.basis, 'customerAmortizedBill');
        assert.equal(estimate.currency, 'USD');
        near(estimate.monthlyAmount, match[1]);
        near(estimate.billedUnitsPerHour, match[2]);
    }),
    then(/^the finding has no currency estimate$/, (world) => {
        assert.equal(world.advisory?.costEstimate, undefined);
    }),
    given(
        /^ARM lists (\d+) containers in one region with a backup price of USD (\S+) per GB-month$/,
        (world, match) => {
            world.backupStorage = { total: number(match[1]), price: number(match[2]) };
        },
    ),
    given(/^(\d+) containers each have 1 GB of storage at the same timestamp$/, (world, match) => {
        assert.ok(world.backupStorage);
        world.backupStorage.observed = number(match[1]);
    }),
    when(/^CODA reports DX-019 with storage pricing$/, async (world) => {
        const storage = world.backupStorage;
        assert.ok(storage);
        const existingFetch = globalThis.fetch;
        vi.stubGlobal(
            'fetch',
            vi.fn(
                async () =>
                    new Response(
                        JSON.stringify({
                            BillingCurrency: 'USD',
                            NextPageLink: null,
                            Items: [
                                {
                                    armRegionName: 'eastus',
                                    serviceName: 'Azure Cosmos DB',
                                    productName: 'Azure Cosmos DB - PITR',
                                    skuName: 'Backup',
                                    meterName: 'Cont 30D Bckp Continuous Backup',
                                    type: 'Consumption',
                                    unitOfMeasure: '1 GB',
                                    tierMinimumUnits: 0,
                                    isPrimaryMeterRegion: true,
                                    currencyCode: 'USD',
                                    retailPrice: storage.price,
                                    meterId: 'fixture',
                                    effectiveStartDate: '2020-01-01T00:00:00Z',
                                },
                            ],
                        }),
                    ),
            ),
        );
        try {
            await collectFixture(world, 'backup');
        } finally {
            vi.stubGlobal('fetch', existingFetch);
        }
    }),
    then(/^the paid backup review is visible without a graded issue$/, (world) => {
        assert.deepEqual(findings(world, 'PaidContinuousBackup'), []);
        assert.ok(world.collected?.observations?.some(({ rule }) => rule === 'PaidContinuousBackup'));
        assert.equal(coverage(world, 'PaidContinuousBackup').status, 'evaluated');
    }),
    then(/^the monthly storage estimate is (USD \S+|unavailable)$/, (world, match) => {
        assert.ok(world.backupStorage);
        assert.equal(world.backupStorageTop, world.backupStorage.total);
        const estimate = world.collected?.observations?.find(
            ({ rule }) => rule === 'PaidContinuousBackup',
        )?.backupStorageEstimate;
        if (match[1] === 'unavailable') {
            assert.equal(estimate, undefined);
            assert.deepEqual(world.collected?.costSource?.failures, [{ operation: 'backup', kind: 'noData' }]);
        } else {
            assert.equal(estimate?.currency, 'USD');
            near(estimate?.monthlyAmount, match[1].slice(4));
        }
    }),
    given(/^an account hour with (\d+) throttles among (\d+) attempts$/, (world, match) => {
        const throttles = number(match[1]);
        world.statuses = { 200: number(match[2]) - throttles, 429: throttles };
    }),
    given(/^the filtered operation breakdown is (.+)$/, (world, match) => {
        switch (match[1]) {
            case 'denied':
                world.operationDenied = true;
                break;
            default: {
                const breakdown = /^(only )?(\d+) Reads(?: and (\d+) Creates|( in another hour))?$/.exec(match[1]);
                assert.ok(breakdown, 'Unknown operation breakdown fixture.');
                world.operations = { Read: number(breakdown[2]) };
                if (breakdown[3]) {
                    world.operations.Create = number(breakdown[3]);
                }
                world.operationsInLaterHour = !!breakdown[4];
            }
        }
    }),
    when(/^CODA reports only DX-021$/, (world) => collectFixture(world, 'operations')),
    then(/^the count and rate are visible without a graded issue$/, (world) => {
        assert.deepEqual(findings(world, 'ThrottlingByOperation'), []);
        const observation = world.collected?.observations?.find(({ rule }) => rule === 'ThrottlingByOperation');
        assert.ok(observation?.throttling);
        assert.equal(observation.throttling.totalRequests, 2000);
        assert.equal(observation.throttling.totalThrottled, 5);
        assert.equal(observation.throttling.throttleRatePercent, 0.25);
        assert.equal(world.operationReads, 1);
    }),
    then(/^the same-hour operation shares are (visible|absent)$/, (world, match) => {
        const observation = world.collected?.observations?.find(({ rule }) => rule === 'ThrottlingByOperation');
        assert.ok(observation?.throttling);
        assert.deepEqual(
            observation.throttling.operationShares,
            match[1] === 'visible'
                ? [
                      { operation: 'Create', count: 3, percent: 60 },
                      { operation: 'Read', count: 2, percent: 40 },
                  ]
                : undefined,
        );
    }),
    given(/^a batch of (\d+) containers missing their index size with usable individual reads$/, (world, match) => {
        world.indexingBatch = number(match[1]);
    }),
    given(/^the grouped index history stops after an early 80-byte sample for 100 bytes of data$/, (world) => {
        world.indexingRetry = 'prefix';
    }),
    given(/^the exact index history returns (.+)$/, (world, match) => {
        const variants: Record<string, World['indexingRetry']> = {
            'only the same early 80-byte sample': 'prefix',
            'all slots ending in 5 bytes then a null': 'complete',
            'no container series': 'empty',
        };
        assert.ok(Object.hasOwn(variants, match[1]));
        world.indexingRetry = variants[match[1]];
    }),
    when(/^CODA evaluates the indexing batch$/, (world) => collectFixture(world, 'indexing')),
    then(/^(\d+) containers have usable results and (\d+) are explicitly incomplete$/, (world, match) => {
        const observations = world.collected?.observations?.filter(({ rule }) => rule === 'IndexingCostRisk') ?? [];
        const result = coverage(world, 'IndexingCostRisk');
        assert.equal(world.storageReads, number(match[1]));
        assert.deepEqual(findings(world, 'IndexingCostRisk'), []);
        assert.deepEqual(
            {
                observations: observations.length,
                evaluated: result.evaluatedCount,
                incomplete: result.insufficientDataCount,
            },
            { observations: number(match[1]), evaluated: number(match[1]), incomplete: number(match[2]) },
        );
    }),
    then(/^the report shows partial indexing coverage with (\S+) and (\S+) incomplete$/, (world, match) => {
        assert.equal(coverage(world, 'IndexingCostRisk').status, 'partial');
        const failures = world.collected?.metricSource.failures.filter(({ rule }) => rule === 'IndexingCostRisk');
        assert.deepEqual(
            failures?.map(({ scope }) => scope),
            [match[1], match[2]],
        );
    }),
    then(
        /^the indexing check is (incomplete|not detected) with (unknown|5) index bytes and no indexing advice$/,
        (world, match) => {
            const missing = world.collected?.metricSource.failures.some(
                ({ rule, scope }) => rule === 'IndexingCostRisk' && scope === 'db/c',
            );
            assert.equal(missing, match[1] === 'incomplete');
            assert.equal(coverage(world, 'IndexingCostRisk').evaluatedCount, match[1] === 'incomplete' ? 1 : 2);
            assert.deepEqual(findings(world, 'IndexingCostRisk'), []);
            const observation = world.collected?.observations?.find(
                ({ rule, scope }) => rule === 'IndexingCostRisk' && scope === 'db/c',
            );
            assert.equal(observation, undefined);
            const measured = world.collectedIndexing?.find(
                ({ databaseId, containerId }) => databaseId === 'db' && containerId === 'c',
            );
            assert.ok(measured);
            if (match[2] === 'unknown') {
                assert.equal(measured.indexUsageBytes, undefined);
            } else {
                assert.equal(measured.indexUsageBytes, 5);
                assert.equal(measured.dataUsageBytes, 100);
            }
        },
    ),
    then(
        /^the report marks db\/c incomplete rather than counting a successful empty read as a completed check$/,
        (world) => {
            assert.equal(coverage(world, 'IndexingCostRisk').evaluatedCount, 1);
            assert.equal(coverage(world, 'IndexingCostRisk').insufficientDataCount, 1);
            assert.deepEqual(
                world.collected?.metricSource.failures
                    .filter(({ rule }) => rule === 'IndexingCostRisk')
                    .map(({ scope }) => scope),
                ['db/c'],
            );
        },
    ),
    given(/^databases east and west each have an indexed container named items$/, (world) => {
        world.indexingResponseOrder = [];
    }),
    when(/^two indexing workers read both databases and west responds first$/, (world) =>
        collectFixture(world, 'indexing'),
    ),
    then(/^east\/items has a high index ratio and west\/items has a normal ratio, in that order$/, (world) => {
        assert.deepEqual(
            world.indexingResponseOrder?.map((response) => response.split('/')[0]),
            ['west', 'west', 'east', 'east'],
        );
        assert.deepEqual(
            world.collectedIndexing?.map(({ databaseId, containerId, indexUsageBytes, dataUsageBytes }) => ({
                scope: `${databaseId}/${containerId}`,
                indexUsageBytes,
                dataUsageBytes,
            })),
            [
                { scope: 'east/items', indexUsageBytes: 60, dataUsageBytes: 100 },
                { scope: 'west/items', indexUsageBytes: 5, dataUsageBytes: 100 },
            ],
        );
        const sizes = world.collected?.observations?.filter(({ rule }) => rule === 'IndexingCostRisk') ?? [];
        assert.deepEqual(
            sizes.map(({ scope }) => scope),
            ['east/items'],
        );
        assert.match(sizes[0].description, /60%.*review threshold/);
    }),
    given(/^a verified container with disabled indexing and a rejected storage projection$/, (world) => {
        world.storageDenied = true;
    }),
    when(/^CODA evaluates that projection$/, (world) => collectFixture(world, 'indexing')),
    then(/^indexing remains disabled with no risk or savings recommendation$/, (world) => {
        assert.equal(world.storageReads, 0);
        assert.deepEqual(findings(world, 'IndexingCostRisk'), []);
        assert.equal(coverage(world, 'IndexingCostRisk').status, 'notApplicable');
        assert.equal(coverage(world, 'IndexingCostRisk').notApplicableCount, 1);
    }),
];
