/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CosmosDBManagementClient } from '@azure/arm-cosmosdb';
import { type MetricsListOptionalParams } from '@azure/arm-monitor';
import { LogsQueryResultStatus } from '@azure/monitor-query-logs';
import assert from 'node:assert/strict';
import { vi } from 'vitest';
import { getThrottleRate } from '../../ruTrends';
import { pagedItems } from '../../testFixtures';
import { DAY, HOUR } from '../../units';
import { collectDerivedAdvisories } from '../collect';
import { DEFAULT_ADVISORY_THRESHOLDS, DIAGNOSTIC_POLICY } from '../core/thresholds';
import { hotPartitionRiskDetector } from '../detectors/HotPartitionRiskDetector';
import { GIB } from '../detectors/storageMath';
import { storageSkewRiskDetector } from '../detectors/StorageSkewRiskDetector';
import { underProvisioningDetector } from '../detectors/UnderProvisioningDetector';
import { getRegionalPartitionEvidence, type PartitionCoverageEvidence } from '../fetchers/partitionEvidence';
import { metricResponse, requestMetricResponse, withMetrics } from './metricsFixture';
import { number, type Binding, type World } from './shared';

interface PartitionFixture {
    regions: Map<string, { expected?: number; values?: number[] }>;
    afterGap?: number[];
    coverage?: PartitionCoverageEvidence;
    logical?: 'disabled' | { sizeKiB: number; hours: number };
    logicalQueries?: number;
}

const fixtures = new WeakMap<World, PartitionFixture>();
const scope = { databaseId: 'fixture-db', containerId: 'fixture-container' };
const now = Date.UTC(2026, 0, 8);

function fixture(world: World): PartitionFixture {
    let value = fixtures.get(world);
    if (!value) {
        value = { regions: new Map() };
        fixtures.set(world, value);
    }
    return value;
}

function binding(type: Binding['type'], pattern: RegExp, execute: Binding['execute']): Binding {
    return { type, pattern, execute };
}

const given = (pattern: RegExp, execute: Binding['execute']): Binding => binding('Context', pattern, execute);
const then = (pattern: RegExp, execute: Binding['execute']): Binding => binding('Outcome', pattern, execute);

type PressureReport = NonNullable<World['pressureReport']>;
const pressureNow = now + HOUR / 2;

function pressureMetric(data: PressureReport, options: MetricsListOptionalParams) {
    const name = options.metricnames ?? '';
    const filter = options.filter ?? '';
    if (
        name === 'TotalRequests' &&
        filter.includes("CollectionName eq 'fixture-container'") &&
        filter.includes('StatusCode')
    ) {
        return requestMetricResponse(
            'StatusCode',
            now - 7 * DAY,
            Array.from({ length: 169 }, (_, index): Record<string, number> => {
                const hour = data.hours.get(index - 168);
                return hour && hour.total > 0 ? { '200': hour.total - hour.throttled, '429': hour.throttled } : {};
            }),
        );
    }
    const region = /Region eq '(West|East)'/.exec(filter)?.[1];
    if (!region || !['NormalizedRUConsumption', 'PhysicalPartitionCount'].includes(name)) {
        return metricResponse(name, []);
    }
    const key = region === 'West' ? 'west' : 'east';
    const start = Date.parse(options.timespan?.split('/')[0] ?? '');
    const count = name === 'PhysicalPartitionCount';
    const grain = count ? HOUR / 12 : HOUR;
    const ids = count
        ? [0]
        : [...Array(Math.max(0, ...[...data.hours.values()].map((hour) => hour[key].length))).keys()];
    const response = metricResponse(
        name,
        ids.map(() => []),
    );
    response.interval = options.interval;
    response.value[0].timeseries?.forEach((row, id) => {
        row.metadatavalues = [{ name: { value: 'Region' }, value: region }];
        if (!count) {
            row.metadatavalues.push({ name: { value: 'PhysicalPartitionId' }, value: String(id) });
        }
        row.data = [];
        for (let time = Math.floor(start / grain) * grain; time < pressureNow; time += grain) {
            const readings = data.hours.get(Math.floor((time - now) / HOUR))?.[key];
            const value = count ? readings?.length : readings?.[id];
            if (value !== undefined && value > 0) {
                row.data.push({ timeStamp: new Date(time), maximum: value });
            }
        }
    });
    return response;
}

function skewTrace(world: World, trace: string) {
    const data: PressureReport = { mode: 'manual', age: 'old', hours: new Map() };
    const add = (hour: number, west: number[], east: number[] = [], total = 1000, throttled = 0) =>
        data.hours.set(hour, { total, throttled, west, east });
    if (trace.startsWith('one hour') || trace.startsWith('a ten-minute')) {
        data.age = trace.startsWith('a ten-minute') ? 'minutes' : 'old';
        add(data.age === 'minutes' ? 0 : -1, [98, 20]);
    } else if (trace.startsWith('a closed hour')) {
        add(-1, [98, 20]);
        add(0, [98, 20]);
    } else if (trace.startsWith('one hot partition')) {
        add(-2, [98, 20]);
        add(-1, [20, 98]);
    } else if (trace.includes('with an hour missing')) {
        add(-3, [98, 20]);
        add(-1, [98, 20]);
    } else if (trace.includes('two different regions')) {
        add(-2, [98, 20]);
        add(-1, [], [98, 20]);
    } else if (trace.includes('different cooler sibling')) {
        add(-2, [98, 20, 80]);
        add(-1, [98, 80, 20]);
    } else {
        add(
            -2,
            [98, 20],
            [],
            trace.startsWith('999') ? 999 : trace.includes('unreadable') ? 0 : 1000,
            trace.includes('only in hour two') || trace.includes('outside') || trace.includes('unreadable')
                ? 0
                : trace.includes('9 throttles')
                  ? 9
                  : 10,
        );
        add(-1, [98, 20], [], 1000, trace.includes('outside') ? 0 : 100);
        if (trace.includes('outside')) {
            add(-3, [50, 20], [], 1000, 100);
        }
    }
    world.pressureReport = data;
}

/** Reuse the common context and outcome bindings; only regional and report evidence is local. */
export async function evaluatePartition(world: World, detector: string, report = false): Promise<void> {
    assert.ok(['DX-005', 'DX-006', 'DX-015'].includes(detector));
    const data = fixture(world);
    const storage = detector === 'DX-015';
    const metric = storage ? 'PhysicalPartitionSizeInfo' : 'NormalizedRUConsumption';
    const range = storage
        ? DIAGNOSTIC_POLICY.storageSkew.observation
        : DIAGNOSTIC_POLICY.partitionSaturation.observation;
    const primary = storage
        ? (world.storage?.partitions ?? []).map((partition) => (partition.samples[0]?.bytes ?? 0) / GIB)
        : (world.partitionPeaks ?? []);
    if (data.regions.size === 0) {
        data.regions.set('West', { expected: primary.length || undefined });
    }
    const pressure = world.pressureReport;
    const regions = pressure ? ['West', 'East'] : [...data.regions.keys()];
    const buckets = range.windowMs / range.bucketMs;
    const scale = storage ? GIB : 1;
    function sdkResponse(options?: MetricsListOptionalParams) {
        assert.ok(options?.metricnames);
        if (pressure) {
            return pressureMetric(pressure, options);
        }
        const name = options.metricnames;
        if (name === 'TotalRequests') {
            assert.ok(world.requests);
            assert.equal(options.aggregation, 'Count');
            const response = metricResponse(
                name,
                [[world.requests.total - world.requests.throttled], [world.requests.throttled]],
                'count',
            );
            response.value[0].timeseries?.forEach((row, i) => {
                row.metadatavalues = [{ name: { value: 'StatusCode' }, value: i === 0 ? '200' : '429' }];
            });
            return response;
        }
        const region = options.filter?.match(/Region eq '([^']+)'/)?.[1];
        if (report && (!region || (name !== 'PhysicalPartitionCount' && name !== metric))) {
            return metricResponse(name, []);
        }
        assert.equal(options.aggregation, 'Maximum');
        assert.ok(region && data.regions.has(region));
        const start = Date.parse(options.timespan?.split('/')[0] ?? '');
        assert.ok(Number.isFinite(start));
        const configured = data.regions.get(region)!;
        const values = configured.values ?? (region === regions[0] ? primary : []);
        const count = name === 'PhysicalPartitionCount';
        assert.ok(count || name === metric);
        const targetedId = options.filter?.match(/PhysicalPartitionId eq '(\d+)'/)?.[1];
        const series = count
            ? configured.expected === undefined
                ? []
                : [Array<number>(buckets).fill(configured.expected)]
            : values.map((value, index) =>
                  data.afterGap && region === regions[0]
                      ? [value * scale, undefined, data.afterGap[index] * scale]
                      : Array<number>(buckets).fill(value * scale),
              );
        const response = metricResponse(name, series);
        const rows = response.value[0].timeseries ?? [];
        for (const [index, row] of rows.entries()) {
            row.metadatavalues = [
                { name: { value: 'Region' }, value: region },
                ...(!count ? [{ name: { value: 'PhysicalPartitionId' }, value: `${index}` }] : []),
            ];
            row.data?.forEach((point, i) => {
                point.timeStamp = new Date(start + i * range.bucketMs);
            });
        }
        if (targetedId !== undefined) {
            response.value[0].timeseries = rows.filter((_, index) => `${index}` === targetedId);
        }
        return response;
    }

    if (report) {
        const cosmosClient = new CosmosDBManagementClient(
            {
                getToken: async () => {
                    throw new Error('Network access is forbidden in CODA conformance.');
                },
            },
            'fixture',
        );
        const systemData = pressure
            ? pressure.age === 'unknown'
                ? undefined
                : {
                      createdAt: new Date(
                          pressureNow -
                              (pressure.age === 'minutes' ? HOUR / 6 : pressure.age === 'young' ? 3 * HOUR : 60 * DAY),
                      ),
                  }
            : world.age === undefined
              ? undefined
              : { createdAt: new Date(Date.now() - world.age * DAY) };
        const spies: { mockRestore(): void }[] = [
            vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({
                systemData,
                locations: regions.map((locationName) => ({ locationName })),
            }),
            vi
                .spyOn(cosmosClient.sqlResources, 'listSqlDatabases')
                .mockImplementation(() => pagedItems([{ resource: { id: scope.databaseId } }])),
            vi
                .spyOn(cosmosClient.sqlResources, 'listSqlContainers')
                .mockImplementation(() =>
                    pagedItems([
                        { resource: { id: scope.containerId, indexingPolicy: { indexingMode: 'none' } }, systemData },
                    ]),
                ),
            vi.spyOn(cosmosClient.sqlResources, 'getSqlDatabaseThroughput').mockRejectedValue({ statusCode: 404 }),
            vi.spyOn(cosmosClient.sqlResources, 'getSqlContainerThroughput').mockResolvedValue({
                resource:
                    pressure?.mode === 'autoscale'
                        ? { autoscaleSettings: { maxThroughput: 4000 } }
                        : { throughput: 4000 },
            }),
        ];
        if (pressure) {
            spies.push(vi.spyOn(Date, 'now').mockReturnValue(pressureNow));
        }
        try {
            world.collected = await withMetrics(sdkResponse, async (monitorClient) => {
                const logical = data.logical;
                data.logicalQueries = 0;
                const settings = vi.spyOn(monitorClient.diagnosticSettings, 'list').mockImplementation(() =>
                    pagedItems(
                        logical && logical !== 'disabled'
                            ? [
                                  {
                                      workspaceId: '/fixture-workspace',
                                      logAnalyticsDestinationType: 'Dedicated',
                                      logs: [{ category: 'PartitionKeyStatistics', enabled: true }],
                                  },
                              ]
                            : [],
                    ),
                );
                const activity = vi.spyOn(monitorClient.activityLogs, 'list').mockImplementation(() => pagedItems([]));
                try {
                    return await collectDerivedAdvisories({
                        monitorClient,
                        cosmosClient,
                        accountId: '/fixture',
                        resourceGroup: 'fixture-group',
                        accountName: 'fixture',
                        isServerless: false,
                        advisoryThresholds: DEFAULT_ADVISORY_THRESHOLDS,
                        accountConfig: world.account,
                        logsClient: storage
                            ? {
                                  async queryResource(_resource, query, window) {
                                      if (!query.startsWith('CDBPartitionKeyStatistics')) {
                                          return { status: LogsQueryResultStatus.Success, tables: [] };
                                      }
                                      data.logicalQueries = (data.logicalQueries ?? 0) + 1;
                                      assert.ok(logical && logical !== 'disabled');
                                      return {
                                          status: LogsQueryResultStatus.Success,
                                          tables: [
                                              {
                                                  name: 'PrimaryResult',
                                                  columnDescriptors: [
                                                      { name: 'DatabaseName', type: 'string' },
                                                      { name: 'CollectionName', type: 'string' },
                                                      { name: 'sizeKiB', type: 'real' },
                                                      { name: 'sampleTime', type: 'datetime' },
                                                      { name: 'isRecent', type: 'bool' },
                                                  ],
                                                  rows: [
                                                      [
                                                          scope.databaseId,
                                                          scope.containerId,
                                                          logical.sizeKiB,
                                                          new Date(
                                                              window.endTime.getTime() - (logical.hours / 24) * DAY,
                                                          ).toISOString(),
                                                          logical.hours <= 24,
                                                      ],
                                                  ],
                                              },
                                          ],
                                      };
                                  },
                              }
                            : undefined,
                    });
                } finally {
                    settings.mockRestore();
                    activity.mockRestore();
                }
            });
        } finally {
            for (const spy of spies) {
                spy.mockRestore();
            }
        }
        return;
    }

    const observationData = await withMetrics(sdkResponse, async (client) => {
        const regionalEvidence = await getRegionalPartitionEvidence(
            client,
            '/fixture',
            metric,
            range,
            scope,
            regions,
            now,
        );
        const throttle = storage
            ? undefined
            : await getThrottleRate(client, '/fixture', range.timeRange, scope.databaseId, scope.containerId, range);
        return { regionalEvidence, throttle };
    });
    const { regionalEvidence, throttle } = observationData;
    const { storageSkewBalanceRatio, partitionSaturationPercent, partitionHeadroomPercent, throttleRatePercent } =
        DEFAULT_ADVISORY_THRESHOLDS;
    const resourceAgeDays = world.age ?? 30;
    if (storage) {
        const input = { ...scope, partitions: [], resourceAgeDays, regionalEvidence };
        world.inputs.storageSkew = [input];
        const result = storageSkewRiskDetector.evaluateResult(input, storageSkewBalanceRatio);
        world.result = result;
        data.coverage = result.partitionEvidence;
    } else {
        assert.ok(world.requests && throttle);
        const input = {
            ...scope,
            resourceAgeDays,
            regionalEvidence,
            maxP99: 0,
            minP99: 0,
            partitionCount: 0,
            totalRequests: throttle.totalRequests,
            throttledRequests: throttle.throttledRequests,
            throttleRatePercent: throttle.ratePercent,
            throughputMode: world.requests.mode,
            provisionedRu: 4000,
        };
        world.inputs.partitions = [input];
        if (detector === 'DX-005') {
            const result = underProvisioningDetector.evaluateResult(
                input,
                partitionSaturationPercent,
                partitionHeadroomPercent,
                throttleRatePercent,
            );
            data.coverage = result.partitionEvidence;
            world.result = result;
        } else {
            const result = hotPartitionRiskDetector.evaluateResult(
                input,
                partitionSaturationPercent,
                partitionHeadroomPercent,
                throttleRatePercent,
            );
            data.coverage = result.partitionEvidence;
            world.result = result;
        }
    }
    world.advisory = world.result.advisory;
}

export const partitionBindings: readonly Binding[] = [
    given(
        /^a (manual|autoscale) offer with (old|young|unknown) age, two regions and two physical partitions$/,
        (world, match) => {
            world.pressureReport = {
                mode: match[1] === 'autoscale' ? 'autoscale' : 'manual',
                age: match[2] === 'young' ? 'young' : match[2] === 'unknown' ? 'unknown' : 'old',
                hours: new Map(),
            };
        },
    ),
    given(/^hour (-?\d+) has (\d+) requests, (\d+) throttles, West (\S+) and East (\S+)$/, (world, match) => {
        const peaks = (value: string) =>
            value === 'unknown' ? [] : value.split('/').map((part) => (part === '?' ? undefined : number(part)));
        assert.ok(world.pressureReport);
        world.pressureReport.hours.set(number(match[1]), {
            total: number(match[2]),
            throttled: number(match[3]),
            west: peaks(match[4]),
            east: peaks(match[5]),
        });
    }),
    given(/^the hourly partition and offer measurements are (.+)$/, (world, match) => skewTrace(world, match[1])),
    binding('Action', /^the customer requests (?:the|a) production (DX-005|DX-006) report$/, (world, match) =>
        evaluatePartition(world, match[1], true),
    ),
    then(/^capacity advice is (allowed|withheld)$/, (world, match) => {
        assert.equal(
            world.collected?.advisories.some(({ rule }) => rule === 'SustainedThrottlingInRegion'),
            match[1] === 'allowed',
        );
    }),
    then(/^the report retains measured 429 counts and rate$/, (world) => {
        const finding = world.collected?.advisories.find(({ rule }) => rule === 'SustainedThrottlingInRegion');
        const observation = world.collected?.capacityThrottling?.[0];
        assert.ok(finding || observation);
        if (finding) {
            assert.match(finding.rationale, /HTTP 429 responses were 100 of 1000 \(10%\)/);
        } else {
            const latest = [...(world.pressureReport?.hours ?? [])]
                .sort(([a], [b]) => b - a)
                .find(([, v]) => v.throttled > 0)?.[1];
            assert.equal(observation?.throttledRequests, latest?.throttled);
            assert.equal(observation?.totalRequests, latest?.total);
            assert.equal(observation?.throttleRatePercent, latest && (100 * latest.throttled) / latest.total);
        }
    }),
    then(
        /^DX-006 reports (observation only|High|Medium) without identifying a logical key or blaming a partition for 429s$/,
        (world, match) => {
            const finding = world.collected?.advisories.find(({ rule }) => rule === 'HotPartitionRisk');
            const observation = world.collected?.observations?.find(({ rule }) => rule === 'HotPartitionRisk');
            assert.ok(observation);
            assert.match(
                observation.description,
                /cannot identify a logical partition key or tell which partition returned a 429/,
            );
            assert.equal(finding?.severity, match[1] === 'observation only' ? undefined : match[1]);
        },
    ),
    given(/^configured region (\S+) has Monitor partition count (\d+|unknown)$/, (world, match) => {
        const { regions } = fixture(world);
        regions.set(match[1], {
            ...regions.get(match[1]),
            expected: match[2] === 'unknown' ? undefined : number(match[2]),
        });
    }),
    given(/^region (\S+) also reports partition values (.+)$/, (world, match) => {
        const region = fixture(world).regions.get(match[1]);
        assert.ok(region, 'A metric response cannot introduce unconfigured regions.');
        region.values = match[2].split(',').map(number);
    }),
    given(
        /^resource-specific PartitionKeyStatistics is enabled with a sampled logical key of (\d+) KiB from (\d+) hours ago$/,
        (world, match) => {
            fixture(world).logical = { sizeKiB: number(match[1]), hours: number(match[2]) };
        },
    ),
    given(/^PartitionKeyStatistics logging is off$/, (world) => {
        fixture(world).logical = 'disabled';
    }),
    given(/^the container age is (?:(\d+) (hours|days)|unknown) at diagnosis$/, (world, match) => {
        world.age = match[1] === undefined ? undefined : number(match[1]) / (match[2] === 'hours' ? 24 : 1);
    }),
    binding('Action', /^the customer requests the DX-015 report$/, async (world) => {
        await evaluatePartition(world, 'DX-015', true);
    }),
    then(
        /^the logical observation is (observed|warning|high|stale) and the report severity is (high|none)$/,
        (world, match) => {
            assert.ok(world.collected);
            assert.equal(fixture(world).logicalQueries, 1);
            const finding = world.collected.advisories.find(({ rule }) => rule === 'StorageSkewRisk');
            assert.equal(finding?.severity, match[2] === 'high' ? 'High' : undefined);
            const review = world.collected.observations?.find(({ rule }) => rule === 'StorageSkewRisk');
            assert.match(review?.description ?? '', /largest sampled logical key/i);
            assert.equal(review?.description.includes('Monitor the sampled logical partition'), match[1] === 'warning');
            assert.equal(review?.description.includes('older than 24 hours'), match[1] === 'stale');
        },
    ),
    then(
        /^the report shows physical skew and explains how to enable logical-key logging without running a log query$/,
        (world) => {
            assert.ok(world.collected);
            assert.equal(fixture(world).logicalQueries, 0);
            const review = world.collected.observations?.find(({ rule }) => rule === 'StorageSkewRisk');
            assert.match(review?.description ?? '', /physical storage is uneven.+enable PartitionKeyStatistics/i);
            assert.ok(!world.collected.advisories.some(({ rule }) => rule === 'StorageSkewRisk'));
        },
    ),
    given(
        /^the same two partitions report (\S+) and (\S+) GiB, skip an hour, then report (\S+) and (\S+) GiB$/,
        (world, match) => {
            const data = fixture(world);
            const firstRegion = data.regions.values().next().value;
            assert.ok(firstRegion);
            firstRegion.values = [number(match[1]), number(match[2])];
            data.afterGap = [number(match[3]), number(match[4])];
        },
    ),
    binding('Action', /^CODA reports DX-005$/, async (world, _match, detector) => {
        assert.equal(detector, 'DX-005');
        await evaluatePartition(world, detector, true);
    }),
    then(/^coverage is reported as partial$/, (world) => {
        assert.equal(fixture(world).coverage?.coverageComplete, false);
    }),
    then(/^the skew witness region is (\S+)$/, (world, match) => {
        const coverage = fixture(world).coverage;
        assert.equal(coverage?.witnessRegion, match[1]);
        assert.ok(coverage?.comparableBuckets);
    }),
    then(/^the guidance explains that the logical partition key is not identified$/, (world) => {
        const guidance = world.advisory?.suggestedAction;
        assert.ok(guidance);
        assert.ok(guidance.includes('cannot identify a logical partition key'));
        assert.ok(guidance.includes('or tell which partition returned a 429'));
    }),
    then(/^the report shows (\d+) throttled requests without a capacity finding$/, (world, match) => {
        assert.ok(world.collected);
        assert.equal(world.collected.capacityThrottling?.[0]?.throttledRequests, number(match[1]));
        assert.equal(
            world.collected.advisories.some(({ rule }) => rule === 'SustainedThrottlingInRegion'),
            false,
        );
    }),
    then(/^the explanation contains "([^"]+)"$/, (world, match) => {
        assert.ok(world.collected?.capacityThrottling?.[0]?.explanation?.includes(match[1]));
    }),
];
