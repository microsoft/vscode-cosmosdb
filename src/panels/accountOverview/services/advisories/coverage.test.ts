/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CosmosDBManagementClient } from '@azure/arm-cosmosdb';
import { LogsQueryResultStatus, type LogsQueryResult, type LogsTable } from '@azure/monitor-query-logs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { API } from '../../../../AzureDBExperiences';
import * as inventory from '../inventory';
import { captureReadDiagnostics, withReadDiagnostics } from '../readDiagnostics';
import * as resourceAge from '../resourceAge';
import { GB, iso, mockClient, pagedItems } from '../testFixtures';
import { DAY, HOUR } from '../units';
import { collectDerivedAdvisories } from './collect';
import { DEFAULT_ADVISORY_THRESHOLDS } from './core/thresholds';
import { throughputHistory } from './core/throughputHistory';
import {
    DERIVED_ADVISORY_RULES,
    type DerivedAdvisoryInputs,
    type DerivedAdvisoryRule,
    type DetectorCoverage,
    type PartitionSaturationInput,
} from './core/types';
import { completeDetectorCoverage } from './coverage';
import { analyzeDerivedAdvisories, computeDerivedAdvisories } from './engine';
import { type LogsOperation } from './fetchers/logsDiagnostics';
import * as metrics from './fetchers/metrics';
import { DETECTORS } from './registry';

const emptyInputs: DerivedAdvisoryInputs = {
    weeklyRuPercents: [],
    hasManualThroughput: false,
    manualThroughput: [],
    partitions: [],
    storage: [],
    indexing: [],
};

function entry(rule: DerivedAdvisoryRule, overrides: Partial<DetectorCoverage> = {}): DetectorCoverage {
    return {
        rule,
        status: 'insufficientData',
        evaluatedCount: 0,
        matchedCount: 0,
        notApplicableCount: 0,
        insufficientDataCount: 0,
        unavailableReasons: [],
        ...overrides,
    };
}

function partition(overrides: Partial<PartitionSaturationInput> = {}): PartitionSaturationInput {
    return {
        databaseId: 'private-database',
        containerId: 'private-container',
        resourceAgeDays: 30,
        partitionCount: 4,
        maxP99: 95,
        minP99: 30,
        totalRequests: 5000,
        throttleRatePercent: 5,
        throughputMode: 'dedicated',
        provisionedRu: 1000,
        ...overrides,
    };
}

describe('pure detector coverage', () => {
    it.each([
        { confirmed: 75, average: 1.75 },
        { confirmed: 25, average: 1.25 },
    ])('observes $confirmed confirmed fan-outs at a shape average of $average', ({ confirmed, average }) => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                crossPartition: [
                    {
                        databaseId: 'db',
                        containerId: 'items',
                        evaluationWindowSeconds: DAY / 1000,
                        verifiedHistory: true,
                        shapes: [
                            {
                                text: 'SELECT * FROM c',
                                executions: 100,
                                avgFanout: average,
                                maxFanout: 2,
                                fanoutStarts: { executions: confirmed, first: 0, last: 0, hours: [0] },
                            },
                        ],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.observations?.find(({ rule }) => rule === 'CrossPartitionQuery')).toMatchObject({
            description: expect.stringContaining(
                `Observed ${confirmed} fan-out queries out of 100 logical query executions.`,
            ),
        });
    });

    it('distinguishes the routing recommendation thresholds from the measured fan-out count', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                crossPartition: [
                    {
                        databaseId: 'db',
                        containerId: 'items',
                        evaluationWindowSeconds: DAY / 1000,
                        verifiedHistory: true,
                        shapes: [
                            {
                                text: 'SELECT * FROM c',
                                executions: 12_000,
                                avgFanout: 1.5,
                                maxFanout: 2,
                                fanoutStarts: { executions: 6000, first: 0, last: 0, hours: [0] },
                            },
                            {
                                text: 'SELECT * FROM c WHERE c.pk = @pk',
                                executions: 88_000,
                                avgFanout: 1,
                                maxFanout: 1,
                                fanoutStarts: { executions: 0, first: 0, last: 0, hours: [] },
                            },
                        ],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.advisories.find(({ rule }) => rule === 'CrossPartitionQuery')).toMatchObject({
            rationale: expect.stringContaining('`12%` of query executions matched shapes'),
            thresholdReference: expect.stringContaining(
                'shapes averaging at least `1.5 partitions` per run account for ≥ `10%` of all executions and ≥ `0.1 executions/s`',
            ),
        });
        expect(result.observations?.find(({ rule }) => rule === 'CrossPartitionQuery')).toMatchObject({
            description: 'Observed 6000 fan-out queries out of 100000 logical query executions.',
        });
    });

    it('does not infer observed fan-outs or give routing advice from an unverified shape average', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                crossPartition: [
                    {
                        databaseId: 'db',
                        containerId: 'items',
                        evaluationWindowSeconds: DAY / 1000,
                        verifiedHistory: false,
                        shapes: [{ text: 'SELECT * FROM c', executions: 24_000, avgFanout: 2, maxFanout: 2 }],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.observations?.some(({ rule }) => rule === 'CrossPartitionQuery') ?? false).toBe(false);
        expect(result.advisories.some(({ rule }) => rule === 'CrossPartitionQuery')).toBe(false);
        expect(result.detectorCoverage.find(({ rule }) => rule === 'CrossPartitionQuery')).toEqual(
            entry('CrossPartitionQuery', { insufficientDataCount: 1 }),
        );
    });

    it('orders throttle observations by known responses even without a verified attempt total', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                accountResponseHours: [
                    { hourStart: 0, counts: { 200: 95, 429: 5 } },
                    { hourStart: HOUR, counts: { 429: 1000 }, incomplete: true },
                ],
                accountThrottledOperationHours: [
                    { hourStart: 0, counts: { Read: 5 } },
                    { hourStart: HOUR, counts: { Read: 1000 } },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        const observations = result.observations?.filter(({ rule }) => rule === 'ThrottlingByOperation');

        expect(observations?.map(({ intervalStart }) => intervalStart)).toEqual([HOUR, 0]);
        expect(observations?.[0].description).toContain('observed 1000 HTTP 429 responses');
        expect(observations?.[0].throttling).toBeUndefined();
        expect(observations?.[1].throttling?.operationShares).toEqual([{ operation: 'Read', count: 5, percent: 100 }]);
    });

    const operationTraffic: { statusCounts: Record<string, number>; throttled: number }[] = [
        { statusCounts: { 200: 800, 500: 100, 429: 100 }, throttled: 100 },
        { statusCounts: { 200: 1000 }, throttled: 0 },
        { statusCounts: { 200: 999, 429: 1 }, throttled: 1 },
        { statusCounts: { 200: 899, 429: 100 }, throttled: 100 },
    ];
    const operationObservations: (Record<string, number> | undefined)[] = [
        undefined,
        {},
        { ' ': 100 },
        { Create: 0 },
        { Create: 100 },
    ];

    it.each(
        operationTraffic.flatMap((traffic) =>
            operationObservations.map((throttledOperationCounts) => ({
                ...traffic,
                throttledOperationCounts,
            })),
        ),
    )(
        'preserves CODA operation classifications without inventing a decomposition: %j',
        ({ statusCounts, throttled, throttledOperationCounts }) => {
            const insufficient = throttled > 0 && throttledOperationCounts?.Create !== throttled;
            const result = analyzeDerivedAdvisories(
                {
                    ...emptyInputs,
                    accountResponseHours: [{ hourStart: 0, counts: statusCounts }],
                    accountThrottledOperationHours: throttledOperationCounts
                        ? [{ hourStart: 0, counts: throttledOperationCounts }]
                        : [],
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );

            expect(result.detectorCoverage.find(({ rule }) => rule === 'ThrottlingByOperation')).toMatchObject({
                status: insufficient ? 'insufficientData' : 'evaluated',
                evaluatedCount: insufficient ? 0 : 1,
                matchedCount: 0,
            });
            expect(result.advisories.filter(({ rule }) => rule === 'ThrottlingByOperation')).toHaveLength(0);
        },
    );

    it.each(
        [undefined, 2, 3].flatMap((physicalPartitionCount) =>
            [
                { maxP99: 80, minP99: 80 },
                { maxP99: 80, minP99: 30 },
                { maxP99: 95, minP99: 80 },
                { maxP99: 95, minP99: 30 },
            ].map((observations) => ({ ...observations, physicalPartitionCount })),
        ),
    )('requires corroboration before treating saturated series as a complete offer: %j', (observations) => {
        const hotMatch = observations.maxP99 === 95 && observations.minP99 === 30;
        const underProvisionedMatch = observations.maxP99 === 95 && observations.minP99 === 80;
        const capacityInsufficient = underProvisionedMatch && observations.physicalPartitionCount === 3;
        const result = analyzeDerivedAdvisories(
            { ...emptyInputs, partitions: [partition({ ...observations, partitionCount: 2 })] },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        const expectations = [
            {
                rule: 'HotPartitionRisk',
                matchedCount: Number(hotMatch),
                insufficient: false,
            },
            {
                rule: 'SustainedThrottlingInRegion',
                matchedCount: Number(underProvisionedMatch && !capacityInsufficient),
                insufficient: capacityInsufficient,
            },
        ];

        for (const { rule, matchedCount, insufficient } of expectations) {
            expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                status: insufficient ? 'insufficientData' : 'evaluated',
                evaluatedCount: Number(!insufficient),
                insufficientDataCount: Number(insufficient),
                matchedCount,
            });
            expect(result.advisories.filter((advisory) => advisory.rule === rule)).toHaveLength(matchedCount);
        }
    });

    it.each([0, 5])(
        'preserves CODA empty-RU classifications without inventing observations (%s percent throttled)',
        (throttleRatePercent) => {
            const result = analyzeDerivedAdvisories(
                {
                    ...emptyInputs,
                    partitions: [
                        partition({
                            partitionCount: 0,
                            physicalPartitionCount: 3,
                            maxP99: 0,
                            minP99: 0,
                            throttleRatePercent,
                        }),
                    ],
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );

            expect(result.detectorCoverage.find(({ rule }) => rule === 'SustainedThrottlingInRegion')).toMatchObject({
                status: throttleRatePercent === 0 ? 'evaluated' : 'insufficientData',
                evaluatedCount: Number(throttleRatePercent === 0),
                matchedCount: 0,
            });
            expect(result.detectorCoverage.find(({ rule }) => rule === 'HotPartitionRisk')).toMatchObject({
                status: 'insufficientData',
                evaluatedCount: 0,
                matchedCount: 0,
            });
            expect(result.advisories).toEqual([]);
        },
    );

    it.each([undefined, 1, 2])(
        'does not assume a sampled singleton is the whole offer (%s)',
        (physicalPartitionCount) => {
            const result = analyzeDerivedAdvisories(
                {
                    ...emptyInputs,
                    partitions: [partition({ partitionCount: 1, physicalPartitionCount })],
                    storage: [
                        {
                            databaseId: 'private-db',
                            containerId: 'private-container',
                            resourceAgeDays: 30,
                            physicalPartitionCount,
                            partitions: [{ partitionId: '0', samples: [{ timestamp: 0, bytes: GB }] }],
                        },
                    ],
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );

            for (const rule of ['HotPartitionRisk', 'StorageSkewRisk']) {
                expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                    status: physicalPartitionCount === 2 ? 'insufficientData' : 'notApplicable',
                    notApplicableCount: Number(physicalPartitionCount !== 2),
                    matchedCount: 0,
                });
            }

            expect(result.advisories).toEqual([]);
        },
    );

    it.each([undefined, 0.1, 30])('classifies a verified singleton regardless of age (%s days)', (resourceAgeDays) => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                partitions: [partition({ partitionCount: 1, physicalPartitionCount: 1, resourceAgeDays })],
                storage: [
                    {
                        databaseId: 'private-db',
                        containerId: 'private-container',
                        resourceAgeDays,
                        physicalPartitionCount: 1,
                        partitions: [{ partitionId: '0', samples: [{ timestamp: 0, bytes: GB }] }],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        for (const rule of ['HotPartitionRisk', 'StorageSkewRisk']) {
            expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                status: 'notApplicable',
                notApplicableCount: 1,
                insufficientDataCount: 0,
                evaluatedCount: 0,
                unavailableReasons: [],
            });
        }
        expect(
            result.advisories.filter(({ rule }) => rule === 'HotPartitionRisk' || rule === 'StorageSkewRisk'),
        ).toEqual([]);
    });

    it('does not evaluate partition findings from missing throttling evidence', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                partitions: [partition({ throttleRatePercent: undefined, totalRequests: undefined })],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        for (const rule of ['HotPartitionRisk', 'SustainedThrottlingInRegion']) {
            expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                status: 'insufficientData',
                evaluatedCount: 0,
                matchedCount: 0,
            });
        }
        expect(result.advisories).toEqual([]);
    });

    it.each([0, 1, 2])('treats known low query fan-out as a completed negative evaluation (%s)', (fanout) => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                crossPartition: [
                    {
                        databaseId: 'private-db',
                        containerId: 'private-container',
                        evaluationWindowSeconds: 300,
                        shapes: [
                            {
                                text: 'private-query',
                                executions: 10000,
                                avgFanout: Math.min(fanout, 1),
                                maxFanout: fanout,
                            },
                        ],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        for (const rule of ['CrossPartitionQuery', 'ShardKeyMisalignment']) {
            expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                status: fanout > 0 ? 'evaluated' : 'insufficientData',
                evaluatedCount: fanout > 0 ? 1 : 0,
                notApplicableCount: 0,
                matchedCount: 0,
            });
        }
    });

    it.each([
        { consistencyLevel: 'Session', regionCount: 0, status: 'notApplicable' },
        { consistencyLevel: 'Eventual', regionCount: 0, status: 'notApplicable' },
        { consistencyLevel: undefined, regionCount: 1, status: 'insufficientData' },
        { consistencyLevel: undefined, regionCount: 0, status: 'insufficientData' },
        { consistencyLevel: 'Strong', regionCount: 1, status: 'evaluated' },
        { consistencyLevel: 'BoundedStaleness', regionCount: 1, status: 'evaluated' },
    ])(
        'reports consistency coverage from the known level and region count: %j',
        ({ consistencyLevel, regionCount, status }) => {
            const result = analyzeDerivedAdvisories(
                {
                    ...emptyInputs,
                    accountConfig: {
                        accountName: 'private-account',
                        consistencyLevel,
                        regionCount,
                        multiRegionWritesEnabled: false,
                        writeRegionCount: 1,
                        api: API.Core,
                    },
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );

            expect(result.detectorCoverage.find(({ rule }) => rule === 'ExpensiveConsistency')).toMatchObject({
                status,
            });
        },
    );

    it('covers exactly the registered rule catalog, including rules with no inputs', () => {
        const result = analyzeDerivedAdvisories(emptyInputs, DEFAULT_ADVISORY_THRESHOLDS);

        expect(result.detectorCoverage.map(({ rule }) => rule).sort()).toEqual([...DERIVED_ADVISORY_RULES].sort());
        expect(new Set(DETECTORS.map(({ rule }) => rule)).size).toBe(DERIVED_ADVISORY_RULES.length);
        expect(result.detectorCoverage.find(({ rule }) => rule === 'HotPartitionRisk')).toEqual(
            entry('HotPartitionRisk'),
        );
    });

    it('distinguishes matches, negative evaluations, inapplicability and insufficient evidence in one rule', () => {
        const inputs = {
            ...emptyInputs,
            partitions: [
                partition(),
                partition({ maxP99: 50 }),
                partition({ partitionCount: 1, physicalPartitionCount: 1 }),
                partition({ totalRequests: undefined, throttleRatePercent: undefined }),
            ],
        };
        const result = analyzeDerivedAdvisories(inputs, DEFAULT_ADVISORY_THRESHOLDS);

        expect(result.detectorCoverage.find(({ rule }) => rule === 'HotPartitionRisk')).toEqual(
            entry('HotPartitionRisk', {
                status: 'partial',
                evaluatedCount: 2,
                matchedCount: 1,
                notApplicableCount: 1,
                insufficientDataCount: 1,
            }),
        );
        expect(result.advisories.filter(({ rule }) => rule === 'HotPartitionRisk')).toHaveLength(1);
        expect(computeDerivedAdvisories(inputs, DEFAULT_ADVISORY_THRESHOLDS)).toEqual(result.advisories);
        expect(JSON.stringify(result.detectorCoverage)).not.toContain('private-');
    });

    it('retains the finding-only API without accumulating mutable state across analyses', () => {
        const ctx = { inputs: { ...emptyInputs, partitions: [partition()] }, thresholds: DEFAULT_ADVISORY_THRESHOLDS };

        for (const detector of DETECTORS) {
            const first = detector.analyze(ctx);

            expect(detector.run(ctx)).toEqual(first.advisories);
            first.coverage.evaluatedCount = 1000;
            expect(detector.analyze(ctx).coverage.evaluatedCount).not.toBe(1000);
        }
    });

    it('counts insufficient sample history instead of treating absent findings as negative results', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                manualThroughput: [
                    {
                        databaseId: 'private-db',
                        provisionedRu: 1000,
                        ruPercents: [],
                        hourlyHistory: throughputHistory(2 * HOUR, []),
                        modeComparison: { regions: [throughputHistory(2 * HOUR, [])] },
                        resourceAgeDays: 30,
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        for (const rule of ['OverProvisioning', 'AutoscaleCandidate']) {
            expect(result.detectorCoverage.find((coverage) => coverage.rule === rule)).toMatchObject({
                status: 'insufficientData',
                evaluatedCount: 0,
                matchedCount: 0,
                insufficientDataCount: 1,
            });
        }
    });

    it('preserves measured sizing observations when a single missing hour prevents a complete month', () => {
        const history = throughputHistory(
            720 * HOUR,
            Array.from({ length: 720 }, (_, i) => [i * HOUR, i === 100 ? undefined : 5] as const),
        );
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                manualThroughput: [{ databaseId: 'db', provisionedRu: 10_000, ruPercents: [], hourlyHistory: history }],
                autoscaleUtilizations: [
                    {
                        databaseId: 'db',
                        configuredMaxRu: 10_000,
                        peakPercent: 5,
                        avgPercent: 5,
                        sampleCount: 719,
                        hourlyHistory: history,
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        for (const rule of ['OverProvisioning', 'AutoscaleMaxOverProvisioned'] as const) {
            expect(result.detectorCoverage.find((item) => item.rule === rule)).toEqual(
                entry(rule, { insufficientDataCount: 1 }),
            );
            expect(result.observations?.find((item) => item.rule === rule)?.description).toContain('719');
            expect(result.advisories.some((item) => item.rule === rule)).toBe(false);
        }
    });

    it.each([
        { sampleCount: 23, age: 7, complete: false },
        { sampleCount: 24, age: 6, complete: false },
        { sampleCount: 24, age: 7, complete: true },
    ])(
        'requires manual sizing eligibility with $sampleCount samples and $age days of age',
        ({ sampleCount, age, complete }) => {
            const result = analyzeDerivedAdvisories(
                {
                    ...emptyInputs,
                    manualThroughput: [
                        {
                            databaseId: 'db',
                            provisionedRu: 10_000,
                            ruPercents: Array<number>(sampleCount).fill(5),
                            resourceAgeDays: age,
                        },
                    ],
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );
            expect(result.detectorCoverage.find(({ rule }) => rule === 'OverProvisioning')).toEqual(
                entry('OverProvisioning', {
                    status: complete ? 'evaluated' : 'insufficientData',
                    evaluatedCount: Number(complete),
                    matchedCount: Number(complete),
                    insufficientDataCount: Number(!complete),
                }),
            );
        },
    );

    it.each([
        { state: 'unverified_terms', manualFactors: undefined, complete: false },
        { state: 'regional_prices_required', manualFactors: [1, 1], complete: false },
        { state: 'not_cheaper', manualFactors: [0.1, 0.1], complete: true },
    ])('separates $state mode comparison evidence from completed checks', ({ state, manualFactors, complete }) => {
        const modeComparison = {
            regions: [5, 100].map((percent) =>
                throughputHistory(
                    720 * HOUR,
                    Array.from({ length: 720 }, (_, i) => [i * HOUR, percent] as const),
                ),
            ),
            terms: manualFactors ? { manualFactors, autoscaleFactor: 1.5, modelGlobalPeak: false } : undefined,
        };
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                manualThroughput: [{ databaseId: 'db', provisionedRu: 1000, ruPercents: [], modeComparison }],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.detectorCoverage.find(({ rule }) => rule === 'AutoscaleCandidate')).toEqual(
            entry('AutoscaleCandidate', {
                status: complete ? 'evaluated' : 'insufficientData',
                evaluatedCount: Number(complete),
                insufficientDataCount: Number(!complete),
            }),
        );
        expect(result.observations?.find(({ rule }) => rule === 'AutoscaleCandidate')?.throughputComparisonResult).toBe(
            state,
        );
        expect(result.advisories).toEqual([]);
    });

    it('does not count a measured shared autoscale offer as a completed mode comparison', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                autoscaleUtilizations: [
                    {
                        databaseId: 'db',
                        configuredMaxRu: 4000,
                        peakPercent: 100,
                        avgPercent: 95,
                        sampleCount: 1,
                        hourlyHistory: throughputHistory(HOUR, [[0, 100]]),
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.detectorCoverage.find(({ rule }) => rule === 'AutoscaleToManualCandidate')).toEqual(
            entry('AutoscaleToManualCandidate', { status: 'notApplicable', notApplicableCount: 1 }),
        );
        expect(result.advisories.some(({ rule }) => rule === 'AutoscaleToManualCandidate')).toBe(false);
    });

    it.each(['incomplete_history', 'pricing_unavailable', 'not_cheaper'] as const)(
        'preserves Serverless economics state %s without counting missing inputs as success',
        (state) => {
            const complete = state === 'not_cheaper';
            const hours = state === 'incomplete_history' ? 719 : 720;
            const result = analyzeDerivedAdvisories(
                {
                    ...emptyInputs,
                    serverlessEconomics: {
                        state,
                        measuredHours: hours,
                        comparisonHours: hours,
                        observedRu: 1200,
                        ...(complete && {
                            bill: { currency: 'USD', actual: 10, alternative: 12, start: 0, end: 30 * DAY },
                        }),
                    },
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );

            expect(result.detectorCoverage.find(({ rule }) => rule === 'ServerlessCandidate')).toEqual(
                entry('ServerlessCandidate', {
                    status: complete ? 'evaluated' : 'insufficientData',
                    evaluatedCount: Number(complete),
                    insufficientDataCount: Number(!complete),
                }),
            );
            expect(result.observations?.find(({ rule }) => rule === 'ServerlessCandidate')).toMatchObject({
                serverlessEconomicsState: state,
                description: expect.stringContaining('Observed'),
            });
            expect(result.advisories).toEqual([]);
        },
    );

    it.each([false, true])('preserves ingestion counts and reports incomplete intervals (mixed: %s)', (mixed) => {
        const reading = {
            start: 0,
            groups: [{ operation: 'writes', requests: 100, throttled: 20, ru: 500, incomplete: true }],
        };
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                ingestion: [
                    {
                        databaseId: 'db',
                        containerId: 'c',
                        writeRu: 0,
                        totalRu: 0,
                        totalRequests: 0,
                        throttledRequests: 0,
                        burstFactor: 0,
                        operationIntervals: [
                            reading,
                            ...(mixed
                                ? [
                                      {
                                          start: 300_000,
                                          groups: [
                                              {
                                                  operation: 'writes',
                                                  requests: 100,
                                                  throttled: 1,
                                                  ru: 500,
                                                  incomplete: false,
                                              },
                                          ],
                                      },
                                  ]
                                : []),
                        ],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.detectorCoverage.find(({ rule }) => rule === 'UncontrolledIngestion')).toEqual(
            entry('UncontrolledIngestion', {
                status: mixed ? 'partial' : 'insufficientData',
                evaluatedCount: Number(mixed),
                insufficientDataCount: 1,
            }),
        );
        expect(result.observations?.find(({ rule }) => rule === 'UncontrolledIngestion')?.description).toContain(
            '20 of 100 writes',
        );
        expect(result.advisories).toEqual([]);
    });

    it.each([
        'incomplete',
        'missing',
        'missingRU',
        'duplicate',
        'open',
        'mixed',
        'matched',
        'complete',
        'single',
        'singleMissingRU',
    ] as const)('reports shared throughput coverage separately from observed counts (%s intervals)', (state) => {
        const source = { containerId: 'a', requests: 500, throttledRequests: 10, ruConsumed: 250 };
        const target = { containerId: 'b', requests: 500, throttledRequests: 10, ruConsumed: 250 };
        const complete = { start: 0, complete: true, collections: [source, target] };
        const missing = { start: 300_000, complete: true, collections: [source] };
        const qualifying = {
            ...complete,
            collections: [
                { ...source, ruConsumed: 950 },
                { ...target, throttledRequests: 50, ruConsumed: 50 },
            ],
        };
        const intervals = {
            incomplete: [{ ...complete, complete: false }],
            missing: [missing],
            missingRU: [{ ...complete, collections: [source, { ...target, ruConsumed: undefined }] }],
            duplicate: [{ ...complete, collections: [source, source] }],
            open: [{ ...complete, start: 600_000 }],
            mixed: [complete, missing],
            matched: [qualifying, { ...qualifying, start: 300_000 }, { ...missing, start: 600_000 }],
            complete: [complete],
            single: [missing],
            singleMissingRU: [{ ...missing, complete: false, collections: [{ ...source, ruConsumed: undefined }] }],
        };
        const mixed = state === 'mixed' || state === 'matched';
        const single = state === 'single' || state === 'singleMissingRU';
        const observed = {
            incomplete: 20,
            missing: 10,
            missingRU: 20,
            duplicate: 10,
            open: 20,
            mixed: 30,
            matched: 130,
            complete: 20,
            single: 10,
            singleMissingRU: 10,
        };
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                sharedThroughput: [
                    {
                        databaseId: 'db',
                        sharedRu: 1000,
                        sharedContainerIds: single ? ['a'] : ['a', 'b'],
                        collections: [],
                        observationEnd: state === 'matched' ? 900_000 : 600_000,
                        trafficIntervals: intervals[state],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.detectorCoverage.find(({ rule }) => rule === 'SharedThroughputStarvation')).toEqual(
            entry('SharedThroughputStarvation', {
                status: mixed
                    ? 'partial'
                    : state === 'complete'
                      ? 'evaluated'
                      : single
                        ? 'notApplicable'
                        : 'insufficientData',
                evaluatedCount: Number(mixed || state === 'complete'),
                matchedCount: Number(state === 'matched'),
                notApplicableCount: Number(single),
                insufficientDataCount: Number(state !== 'complete' && !single),
            }),
        );
        expect(result.observations?.find(({ rule }) => rule === 'SharedThroughputStarvation')?.description).toContain(
            `${observed[state]} observed HTTP 429 responses`,
        );
        expect(result.advisories).toHaveLength(Number(state === 'matched'));
    });

    it.each([
        { rule: 'StorageSkewRisk', sizes: [[30], [30], []], status: 'evaluated', matches: 0 },
        { rule: 'StorageSkewRisk', sizes: [[0.5], [0.1], []], status: 'evaluated', matches: 0 },
        { rule: 'StorageSkewRisk', sizes: [[30], []], status: 'insufficientData', matches: 0 },
        { rule: 'StorageSkewRisk', sizes: [[30], [30]], status: 'evaluated', matches: 0 },
        { rule: 'StorageSkewRisk', sizes: [[30]], status: 'notApplicable', matches: 0 },
        { rule: 'StorageSkewRisk', sizes: [[40], [5], []], status: 'evaluated', matches: 0 },
    ] satisfies {
        rule: DerivedAdvisoryRule;
        sizes: number[][];
        status: DetectorCoverage['status'];
        matches: number;
    }[])('reports $rule coverage with partition histories $sizes as $status', ({ rule, sizes, status, matches }) => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                storage: [
                    {
                        databaseId: 'private-db',
                        containerId: 'private-container',
                        resourceAgeDays: 30,
                        physicalPartitionCount: sizes.length,
                        partitions: sizes.map((values, index) => ({
                            partitionId: String(index),
                            samples: values.map((value, day) => ({ timestamp: day * DAY, bytes: value * GB })),
                        })),
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.detectorCoverage.find((coverage) => coverage.rule === rule)).toMatchObject({
            status,
            evaluatedCount: status === 'evaluated' ? 1 : 0,
            matchedCount: matches,
            insufficientDataCount: status === 'insufficientData' ? 1 : 0,
        });
        expect(result.advisories.filter((advisory) => advisory.rule === rule)).toHaveLength(matches);
    });

    it('counts findings before supersession without changing their visibility decisions', () => {
        const result = analyzeDerivedAdvisories(
            {
                ...emptyInputs,
                scopeProvisionedRuTotal: 10000,
                manualThroughput: [
                    {
                        databaseId: 'private-db',
                        containerId: 'private-container',
                        provisionedRu: 10000,
                        ruPercents: Array<number>(24).fill(5),
                        resourceAgeDays: 30,
                    },
                ],
                idleContainers: [
                    {
                        databaseId: 'private-db',
                        containerId: 'private-container',
                        provisionedRu: 10000,
                        peakRuPerBucket: 0,
                        completeZeroWindow: true,
                        throughputMode: 'dedicated',
                        resourceAgeDays: 30,
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.advisories.find(({ rule }) => rule === 'OverProvisioning')?.supersededBy).toBe('IdleContainer');
        for (const rule of ['OverProvisioning', 'IdleContainer']) {
            expect(result.detectorCoverage.find((coverage) => coverage.rule === rule)).toMatchObject({
                evaluatedCount: 1,
                matchedCount: 1,
            });
        }
    });
});

describe('detector dependency coverage', () => {
    describe('collected required-read evidence', () => {
        afterEach(() => vi.restoreAllMocks());

        function row(overrides: Partial<inventory.InventoryContainerRow> = {}): inventory.InventoryContainerRow {
            return {
                databaseId: 'private-db',
                containerId: 'private-container',
                throughputMode: 'dedicated',
                throughputRU: 1000,
                offerLevel: 'container',
                offerThroughputMode: 'manual',
                resourceCreatedAt: '2020-01-01T00:00:00.000Z',
                partitionKeyPaths: [],
                indexingMode: 'consistent',
                excludedPathCount: 0,
                userExcludedPathCount: 0,
                compositeIndexCount: 0,
                health: 'Healthy',
                ...overrides,
            };
        }

        function setup(target: inventory.InventoryContainerRow) {
            const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
            const monitorClient = mockClient({});

            vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({ locations: [{ locationName: 'West' }] });
            vi.spyOn(inventory, 'getSqlInventoryDetails').mockResolvedValue({
                rows: [target],
                databases: [target.databaseId],
                throughputInventoryComplete: true,
                offers:
                    target.throughputMode === 'serverless'
                        ? []
                        : [
                              {
                                  databaseId: target.databaseId,
                                  containerId: target.containerId,
                                  offerLevel: 'container',
                                  throughputMode: target.throughputMode,
                                  offerThroughputMode:
                                      target.offerThroughputMode === 'autoscale' ? 'autoscale' : 'manual',
                                  throughputRU: 1000,
                                  resourceCreatedAt: target.resourceCreatedAt,
                              },
                          ],
            });
            return {
                monitorClient,
                cosmosClient,
                accountId: 'private-account',
                resourceGroup: 'private-rg',
                accountName: 'private-account',
                isServerless: target.throughputMode === 'serverless',
                advisoryThresholds: DEFAULT_ADVISORY_THRESHOLDS,
            };
        }

        it.each([
            { review: false, openTail: false },
            { review: true, openTail: false },
            { review: false, openTail: true },
        ])(
            'collects serverless storage growth (retention review: $review, open tail: $openTail)',
            async ({ review, openTail }) => {
                const target = row({
                    throughputMode: 'serverless',
                    throughputRU: undefined,
                    offerLevel: 'none',
                    offerThroughputMode: 'serverless',
                    indexingMode: 'none',
                });
                const params = setup(target);
                const midnight = Date.UTC(2026, 0, 4);
                vi.spyOn(Date, 'now').mockReturnValue(midnight + (openTail ? -HOUR / 2 : 0));
                const start = review || openTail ? midnight - 3 * DAY : midnight - 2 * HOUR;
                const sampleCount = review || openTail ? 72 : 2;
                const data = Array.from({ length: sampleCount }, (_, index) => ({
                    timeStamp: new Date(start + index * HOUR),
                    maximum: GB + (index * GB) / (sampleCount - 1),
                }));
                const read = vi
                    .spyOn(params.monitorClient.metrics, 'list')
                    .mockImplementation(async (_resource, options) => ({
                        cost: 0,
                        timespan: 'window',
                        value:
                            options?.metricnames === 'DataUsage' && options.aggregation === 'Maximum'
                                ? [
                                      {
                                          id: 'data',
                                          type: 'metric',
                                          name: { value: 'DataUsage', localizedValue: 'Data Usage' },
                                          unit: 'Bytes',
                                          timeseries: [{ data }],
                                      },
                                  ]
                                : [],
                    }));

                const result = await collectDerivedAdvisories(params);
                const storage = result.observations?.filter(({ rule }) => rule === 'StorageGrowthRisk');

                expect(storage).toEqual([
                    {
                        rule: 'StorageGrowthRisk',
                        scope: 'private-db/private-container',
                        description: expect.stringContaining('a net change of 1 GiB'),
                    },
                ]);
                expect(storage?.[0].description.includes('Review retention or archival needs')).toBe(review);
                expect(read).toHaveBeenCalledWith(
                    params.accountId,
                    expect.objectContaining({
                        metricnames: 'DataUsage',
                        filter: "CollectionName eq 'private-container' and DatabaseName eq 'private-db'",
                    }),
                );
                expect(
                    read.mock.calls.some(([, options]) => options?.metricnames === 'PhysicalPartitionSizeInfo'),
                ).toBe(false);
                expect(result.detectorCoverage.find(({ rule }) => rule === 'StorageGrowthRisk')).toMatchObject({
                    status: 'evaluated',
                    evaluatedCount: 1,
                    matchedCount: 0,
                });
                expect(result.advisories.some(({ rule }) => rule === 'StorageGrowthRisk')).toBe(false);
            },
        );

        it('reports missing serverless storage metrics without manufacturing a growth observation', async () => {
            const params = setup(row({ throughputMode: 'serverless', throughputRU: undefined, offerLevel: 'none' }));

            const result = await collectDerivedAdvisories(params);

            expect(result.detectorCoverage.find(({ rule }) => rule === 'StorageGrowthRisk')).toMatchObject({
                status: 'insufficientData',
                evaluatedCount: 0,
            });
            expect(result.metricSource.failures).toContainEqual({
                rule: 'StorageGrowthRisk',
                scope: 'private-db/private-container',
                reason: 'noData',
            });
            expect(result.observations?.some(({ rule }) => rule === 'StorageGrowthRisk')).toBe(false);
        });

        function mockRegionalReads(
            monitorClient: ReturnType<typeof mockClient>,
            {
                count,
                ru,
                sizes,
                countFailed,
                throttleFailed,
            }: {
                count?: number;
                ru: number[];
                sizes: number[];
                countFailed?: boolean;
                throttleFailed?: boolean;
            },
        ) {
            vi.spyOn(monitorClient.metrics, 'list').mockImplementation(async (_resource, options) => {
                const name = options?.metricnames;
                if (
                    (countFailed && name === 'PhysicalPartitionCount') ||
                    (throttleFailed && name === 'TotalRequests')
                ) {
                    throw Object.assign(new Error('private-metric-error'), { statusCode: 403 });
                }
                const values =
                    name === 'PhysicalPartitionCount' && count !== undefined
                        ? [count]
                        : name === 'NormalizedRUConsumption'
                          ? ru
                          : name === 'PhysicalPartitionSizeInfo'
                            ? sizes
                            : [];
                const [start, end] = (options?.timespan ?? '').split('/').map(Date.parse);
                const bucket = options?.interval === 'PT5M' ? HOUR / 12 : HOUR;
                const pressure =
                    name === 'NormalizedRUConsumption' ||
                    (name === 'PhysicalPartitionCount' && options?.interval === 'PT5M');
                const firstBucket = pressure ? Math.floor(start / bucket) * bucket : start;

                return {
                    timespan: '',
                    value:
                        values.length === 0 || !name
                            ? []
                            : [
                                  {
                                      id: name,
                                      type: 'Microsoft.Insights/metrics',
                                      name: { value: name },
                                      unit: name === 'PhysicalPartitionSizeInfo' ? 'Bytes' : 'Count',
                                      timeseries: values.map((maximum, index) => ({
                                          metadatavalues: [
                                              { name: { value: 'PhysicalPartitionId' }, value: `${index}` },
                                          ],
                                          data: Array.from(
                                              { length: Math.ceil((end - firstBucket) / bucket) },
                                              (_, i) => ({ timeStamp: new Date(firstBucket + i * bucket), maximum }),
                                          ),
                                      })),
                                  },
                              ],
                };
            });
        }

        it.each(['empty', 'malformed', 'wrongType', 'denied', 'clientDenied', 'disabled'] as const)(
            'preserves physical evidence when logical-key collection is %s',
            async (state) => {
                const params = setup(row({ indexingMode: 'none' }));
                const onLogsDiagnostic = vi.fn();
                const reasons =
                    state === 'denied' || state === 'clientDenied'
                        ? ['rbac']
                        : state === 'malformed' || state === 'wrongType'
                          ? ['noData']
                          : [];
                const queryResource = vi.fn(async (_account: string, query: string): Promise<LogsQueryResult> => {
                    const logical = query.startsWith('CDBPartitionKeyStatistics');
                    if (logical && state === 'denied') {
                        throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
                    }
                    const columnDescriptors: LogsTable['columnDescriptors'] = logical
                        ? state === 'malformed'
                            ? [{ name: 'UnexpectedColumn', type: 'string' }]
                            : [
                                  { name: 'DatabaseName', type: 'string' },
                                  { name: 'CollectionName', type: 'string' },
                                  { name: 'sizeKiB', type: 'real' },
                                  { name: 'sampleTime', type: 'datetime' },
                                  { name: 'isRecent', type: state === 'wrongType' ? 'string' : 'bool' },
                              ]
                        : [{ name: 'n', type: 'long' }];

                    return {
                        status: LogsQueryResultStatus.Success,
                        tables: [
                            {
                                name: 'PrimaryResult',
                                columnDescriptors,
                                rows: logical ? [] : [[0]],
                            },
                        ],
                    };
                });

                mockRegionalReads(params.monitorClient, { count: 2, ru: [80, 80], sizes: [GB, GB] });
                Object.assign(params.monitorClient, {
                    diagnosticSettings: {
                        list: () =>
                            pagedItems([
                                {
                                    workspaceId: 'workspace',
                                    logAnalyticsDestinationType: 'Dedicated',
                                    logs: [{ category: 'PartitionKeyStatistics', enabled: state !== 'disabled' }],
                                },
                            ]),
                    },
                });

                const result = await collectDerivedAdvisories({
                    ...params,
                    onLogsDiagnostic,
                    logsClient: state === 'clientDenied' ? undefined : { queryResource },
                    logsClientFailure: state === 'clientDenied' ? { kind: 'accessDenied', reason: 'rbac' } : undefined,
                });

                expect(
                    queryResource.mock.calls.filter(([, query]) => query.startsWith('CDBPartitionKeyStatistics')),
                ).toHaveLength(state === 'disabled' || state === 'clientDenied' ? 0 : 1);
                expect(onLogsDiagnostic.mock.calls.map(([failure]) => failure.reason)).toEqual(
                    state === 'clientDenied' ? [] : reasons,
                );
                const failures = result.logSource.failures ?? [];

                expect(failures.filter(({ operation }) => operation === 'client').map(({ reason }) => reason)).toEqual(
                    state === 'clientDenied' ? reasons : [],
                );
                expect(
                    failures.filter(({ operation }) => operation === 'logicalStorage').map(({ reason }) => reason),
                ).toEqual(state === 'clientDenied' ? [] : reasons);
                expect(result.observations?.find(({ rule }) => rule === 'StorageSkewRisk')?.description ?? '').toMatch(
                    reasons.length ? /unavailable/i : state === 'empty' ? /No usable logical-key samples/i : /^$/,
                );
                expect(result.detectorCoverage.find(({ rule }) => rule === 'StorageSkewRisk')).toMatchObject({
                    status: reasons.length ? 'partial' : 'evaluated',
                    evaluatedCount: 1,
                    unavailableReasons: reasons,
                });
            },
        );

        it.each(
            (['single', 'balanced', 'positive', 'empty', 'young'] as const).flatMap((state) =>
                [false, true].map((countFailed) => ({ state, countFailed })),
            ),
        )(
            'retains a skew witness but requires inventory proof for a negative ($state, count failure: $countFailed)',
            async ({ state, countFailed }) => {
                const target = row({
                    resourceCreatedAt: iso(Date.now() - (state === 'young' ? 0.1 : 30) * DAY),
                });
                const params = setup(target);
                const ru =
                    state === 'empty' ? [] : state === 'balanced' ? [80, 80] : state === 'positive' ? [95, 30] : [95];
                const sizes =
                    state === 'empty'
                        ? []
                        : state === 'balanced'
                          ? [GB, GB]
                          : state === 'positive'
                            ? [40 * GB, 5 * GB]
                            : [GB];
                const getCount = vi.spyOn(metrics, 'getContainerPartitionCount');
                const match = state === 'positive';
                const evaluated = match || (state === 'balanced' && !countFailed);
                mockRegionalReads(params.monitorClient, { count: Math.max(ru.length, 1), ru, sizes, countFailed });

                const captured = await captureReadDiagnostics(() => collectDerivedAdvisories(params));

                for (const rule of ['HotPartitionRisk', 'StorageSkewRisk']) {
                    const singleton = !countFailed && (state === 'single' || state === 'young');
                    expect(captured.result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                        status: countFailed
                            ? match
                                ? 'partial'
                                : 'unavailable'
                            : evaluated
                              ? 'evaluated'
                              : singleton
                                ? 'notApplicable'
                                : 'insufficientData',
                        notApplicableCount: Number(singleton),
                        evaluatedCount: Number(evaluated),
                        matchedCount: Number(match && rule === 'HotPartitionRisk'),
                        unavailableReasons: countFailed ? ['rbac'] : [],
                    });
                    expect(
                        captured.result.metricSource.failures.some(
                            (failure) => failure.rule === rule && failure.reason === 'rbac',
                        ),
                    ).toBe(countFailed);
                }

                expect(getCount).toHaveBeenCalledTimes(1);
                expect(
                    captured.diagnostics.filter(({ source, reason }) => source === 'metrics' && reason === 'rbac'),
                ).toHaveLength(countFailed ? 1 : 0);
            },
        );

        it.each(
            (['missing', 'multiple', 'empty', 'nonfinite', 'valid'] as const).flatMap((state) =>
                [false, true].map((ageFailed) => ({ state, ageFailed })),
            ),
        )(
            'preserves physical-count and required-age evidence ($state, age failure: $ageFailed)',
            async ({ state, ageFailed }) => {
                const target = row({ resourceCreatedAt: undefined });
                const params = setup(target);
                const rejected = Object.assign(new Error('private-age-error'), { statusCode: 403 });
                const getCount = vi.spyOn(metrics, 'getContainerPartitionCount');

                mockRegionalReads(params.monitorClient, {
                    count: state === 'missing' ? undefined : state === 'multiple' ? 2 : 1,
                    ru: [95],
                    sizes: state === 'empty' ? [] : [state === 'nonfinite' ? NaN : GB],
                });
                vi.mocked(params.cosmosClient.databaseAccounts.get).mockImplementation(async () => {
                    if (ageFailed) {
                        throw rejected;
                    }

                    return {
                        locations: [{ locationName: 'West' }],
                        systemData: { createdAt: new Date('2020-01-01T00:00:00Z') },
                    };
                });
                vi.spyOn(resourceAge, 'getContainerCreatedAt').mockImplementation(async () => {
                    if (ageFailed) {
                        throw rejected;
                    }

                    return undefined;
                });

                const result = await collectDerivedAdvisories(params);
                const coverage = result.detectorCoverage.find(({ rule }) => rule === 'StorageSkewRisk');
                const storageSingleton = state === 'valid' && !ageFailed;
                const hotSingleton = state !== 'missing' && state !== 'multiple' && !ageFailed;

                expect(coverage).toMatchObject({
                    status: storageSingleton ? 'notApplicable' : 'insufficientData',
                    notApplicableCount: Number(storageSingleton),
                    evaluatedCount: 0,
                    matchedCount: 0,
                    unavailableReasons: [],
                });
                expect(
                    result.metricSource.failures.some(
                        ({ rule, reason }) => rule === 'StorageSkewRisk' && reason === 'rbac',
                    ),
                ).toBe(false);
                expect(result.detectorCoverage.find(({ rule }) => rule === 'HotPartitionRisk')).toMatchObject({
                    status: ageFailed ? 'unavailable' : hotSingleton ? 'notApplicable' : 'insufficientData',
                    notApplicableCount: Number(hotSingleton),
                    evaluatedCount: 0,
                    matchedCount: 0,
                    unavailableReasons: ageFailed ? ['rbac'] : [],
                });
                expect(getCount).toHaveBeenCalledTimes(1);
                expect(result.advisories).toEqual([]);
            },
        );

        it.each([1, 2])(
            'keeps partition skew evaluation independent of a failed throttle read (%s partitions)',
            async (count) => {
                const params = setup(row());
                mockRegionalReads(params.monitorClient, {
                    count,
                    ru: count === 1 ? [95] : [95, 30],
                    sizes: count === 1 ? [GB] : [GB, GB],
                    throttleFailed: true,
                });
                const result = await collectDerivedAdvisories(params);

                for (const rule of ['HotPartitionRisk', 'StorageSkewRisk']) {
                    expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                        status: count === 1 ? 'notApplicable' : 'evaluated',
                        notApplicableCount: count === 1 ? 1 : 0,
                        evaluatedCount: count === 2 ? 1 : 0,
                        matchedCount: count === 2 && rule === 'HotPartitionRisk' ? 1 : 0,
                        unavailableReasons: [],
                    });
                }
                expect(
                    result.detectorCoverage.find(({ rule }) => rule === 'SustainedThrottlingInRegion'),
                ).toMatchObject({
                    evaluatedCount: 0,
                    matchedCount: 0,
                    unavailableReasons: ['rbac'],
                });
                expect(result.metricSource.failures).toContainEqual({
                    rule: 'HotPartitionRisk',
                    scope: 'private-db/private-container',
                    reason: 'rbac',
                });
                expect(result.advisories.map(({ rule, severity }) => ({ rule, severity }))).toEqual(
                    count === 1 ? [] : [{ rule: 'HotPartitionRisk', severity: 'Medium' }],
                );
            },
        );

        it.each([
            ['manual', 'empty'],
            ['autoscale', 'empty'],
            ['manual', 403],
            ['autoscale', 503],
            ['manual', 'optionalFailure'],
            ['autoscale', 'optionalFailure'],
        ] as const)('separates empty observations from failed reads for %s offers (%s)', async (mode, state) => {
            const params = setup(row({ offerThroughputMode: mode }));

            vi.spyOn(params.monitorClient.metrics, 'list').mockImplementation(async (_resource, options) => {
                if (
                    typeof state === 'number' ||
                    (state === 'optionalFailure' && options?.metricnames === 'TotalRequests')
                ) {
                    throw Object.assign(new Error('private-metric-error'), {
                        statusCode: typeof state === 'number' ? state : 403,
                    });
                }
                return { cost: 0, timespan: 'window', value: [] };
            });
            const result = await withReadDiagnostics('metrics', ['private-account'], vi.fn(), () =>
                collectDerivedAdvisories(params),
            );
            const rules = [
                'IndexingCostRisk',
                'StorageGrowthRisk',
                'StorageSkewRisk',
                'PartitionMergeCandidate',
                ...(mode === 'manual'
                    ? ['OverProvisioning', 'AutoscaleCandidate']
                    : ['AutoscaleMaxOverProvisioned', 'AutoscaleToManualCandidate']),
            ];

            for (const rule of rules) {
                expect(result.detectorCoverage.find((entry) => entry.rule === rule)).toMatchObject({
                    status: typeof state === 'number' ? 'unavailable' : 'insufficientData',
                    unavailableReasons: typeof state === 'number' ? [state === 403 ? 'rbac' : 'noData'] : [],
                });
            }
            expect(result.detectorCoverage.find(({ rule }) => rule === 'IdleContainer')).toMatchObject({
                status: typeof state === 'number' ? 'unavailable' : 'insufficientData',
                evaluatedCount: 0,
                matchedCount: 0,
                insufficientDataCount: typeof state === 'number' ? 0 : 1,
                unavailableReasons: typeof state === 'number' ? [state === 403 ? 'rbac' : 'noData'] : [],
            });
            expect(result.metricSource.available).toBe(false);
            expect(result.metricSource.failures).toContainEqual({
                rule: 'IndexingCostRisk',
                scope: 'private-db/private-container',
                reason: state === 403 ? 'rbac' : 'noData',
            });
            expect(result.advisories).toEqual([]);
            expect(JSON.stringify(result.detectorCoverage)).not.toContain('private-');
        });

        it.each(['DataUsage', 'IndexUsage'])(
            'preserves indexing failure coverage despite user exclusions when %s fails',
            async (metric) => {
                const params = setup(row({ userExcludedPathCount: 1 }));

                vi.spyOn(params.monitorClient.metrics, 'list').mockImplementation(async (_resource, options) => {
                    if (options?.metricnames === metric) {
                        throw Object.assign(new Error('private-primary-error'), { statusCode: 403 });
                    }
                    return { cost: 0, timespan: 'window', value: [] };
                });
                const result = await collectDerivedAdvisories(params);

                expect(result.detectorCoverage.find(({ rule }) => rule === 'IndexingCostRisk')).toMatchObject({
                    status: 'unavailable',
                    notApplicableCount: 0,
                    unavailableReasons: ['rbac'],
                });
                expect(result.metricSource.failures).toContainEqual({
                    rule: 'IndexingCostRisk',
                    scope: 'private-db/private-container',
                    reason: 'rbac',
                });
                expect(result.advisories.filter(({ rule }) => rule === 'IndexingCostRisk')).toEqual([]);
            },
        );

        it('retains disabled-indexing inapplicability without requiring index metrics', async () => {
            const params = setup(row({ indexingMode: 'none' }));
            const readIndexing = vi.spyOn(metrics, 'getContainerIndexingUsage');

            const result = await collectDerivedAdvisories(params);

            expect(result.detectorCoverage.find(({ rule }) => rule === 'IndexingCostRisk')).toMatchObject({
                status: 'notApplicable',
                unavailableReasons: [],
            });
            expect(readIndexing).not.toHaveBeenCalled();
            expect(result.metricSource.failures.filter(({ rule }) => rule === 'IndexingCostRisk')).toEqual([]);
        });

        it.each([1, 2])('retains a known partition count when merge storage fails (%s)', async (count) => {
            const params = setup(row());

            vi.spyOn(metrics, 'getContainerPartitionCount').mockResolvedValue(count);
            vi.spyOn(metrics, 'getContainerMergeStoragePeak').mockRejectedValue({ statusCode: 503 });
            const result = await collectDerivedAdvisories(params);

            expect(result.detectorCoverage.find(({ rule }) => rule === 'PartitionMergeCandidate')).toMatchObject({
                status: count === 1 ? 'notApplicable' : 'partial',
                notApplicableCount: count === 1 ? 1 : 0,
                unavailableReasons: count === 1 ? [] : ['noData'],
            });
            expect(result.metricSource.failures).toContainEqual({
                rule: 'PartitionMergeCandidate',
                scope: 'private-db/private-container',
                reason: 'noData',
            });
        });
    });

    it('preserves partial per-rule success and deduplicates reasons without forwarding scopes', () => {
        const result = completeDetectorCoverage(
            [entry('HotPartitionRisk', { status: 'evaluated', evaluatedCount: 1, matchedCount: 1 })],
            {
                metricSource: {
                    available: false,
                    failures: [
                        { rule: 'HotPartitionRisk', scope: 'private-db/first', reason: 'rbac' },
                        { rule: 'HotPartitionRisk', scope: 'private-db/second', reason: 'rbac' },
                        { rule: 'HotPartitionRisk', scope: 'private-db/third', reason: 'noData' },
                    ],
                },
                logSource: { available: true },
            },
        );

        expect(result).toEqual([
            entry('HotPartitionRisk', {
                status: 'partial',
                evaluatedCount: 1,
                matchedCount: 1,
                unavailableReasons: ['noData', 'rbac'],
            }),
        ]);
        expect(JSON.stringify(result)).not.toContain('private-');
    });

    it('distinguishes failed inventory from an authoritative empty target set without fabricating counts', () => {
        const coverage = [entry('HotPartitionRisk')];
        const sources = {
            metricSource: {
                available: false,
                failures: [{ rule: 'HotPartitionRisk', reason: 'rbac' }],
            },
            logSource: { available: true },
        } as const;
        const unavailable = completeDetectorCoverage(coverage, {
            ...sources,
            metricSource: { ...sources.metricSource, failures: [...sources.metricSource.failures] },
        });
        const noTargets = completeDetectorCoverage(coverage, {
            metricSource: { available: true, failures: [] },
            logSource: { available: true },
            targetCounts: { HotPartitionRisk: 0 },
        });

        expect(unavailable).toEqual([
            entry('HotPartitionRisk', {
                status: 'unavailable',
                unavailableReasons: ['rbac'],
            }),
        ]);
        expect(noTargets).toEqual([entry('HotPartitionRisk', { status: 'notApplicable' })]);
        expect(coverage).toEqual([entry('HotPartitionRisk')]);
    });

    it('keeps known targets with missing observations partial or insufficient, without counting nonexistent evaluations', () => {
        const result = completeDetectorCoverage(
            [entry('UncontrolledIngestion', { status: 'evaluated', evaluatedCount: 1 }), entry('CrossPartitionQuery')],
            {
                metricSource: { available: true, failures: [] },
                logSource: { available: true },
                targetCounts: { UncontrolledIngestion: 2, CrossPartitionQuery: 2 },
            },
        );

        expect(result).toEqual([
            entry('UncontrolledIngestion', { status: 'partial', evaluatedCount: 1 }),
            entry('CrossPartitionQuery'),
        ]);
    });

    it('retains a request-log denial if a shared pool still needs evaluation', () => {
        const result = completeDetectorCoverage(
            [entry('SharedThroughputStarvation', { status: 'notApplicable', notApplicableCount: 1 })],
            {
                metricSource: { available: true, failures: [] },
                logSource: {
                    available: false,
                    reason: 'rbac',
                    failures: [{ operation: 'probeDataPlane5M', reason: 'rbac', kind: 'accessDenied' }],
                },
                targetCounts: { SharedThroughputStarvation: 2 },
            },
        );

        expect(result).toEqual([
            entry('SharedThroughputStarvation', {
                status: 'partial',
                notApplicableCount: 1,
                unavailableReasons: ['rbac'],
            }),
        ]);
    });

    it.each([
        [
            'client',
            ['CrossPartitionQuery', 'ShardKeyMisalignment', 'UncontrolledIngestion', 'SharedThroughputStarvation'],
        ],
        ['probeQueryRuntime', ['CrossPartitionQuery', 'ShardKeyMisalignment']],
        ['crossPartition', ['CrossPartitionQuery', 'ShardKeyMisalignment']],
        ['ingestionSummary', ['UncontrolledIngestion']],
        ['ingestionBurst', ['UncontrolledIngestion']],
        ['ingestionUserAgent', ['UncontrolledIngestion']],
        ['sharedThroughput', ['SharedThroughputStarvation']],
        ['probeDataPlane', ['UncontrolledIngestion', 'SharedThroughputStarvation']],
        ['probeDataPlane5M', ['UncontrolledIngestion', 'SharedThroughputStarvation']],
        ['crossPartitionRu', []],
        ['consistencyReadRu', []],
        ['logicalStorage', ['StorageSkewRisk']],
    ] satisfies [LogsOperation, DerivedAdvisoryRule[]][])(
        'attributes %s failures only to dependent rules',
        (operation, rules) => {
            const result = completeDetectorCoverage(
                DERIVED_ADVISORY_RULES.map((rule) => entry(rule)),
                {
                    metricSource: { available: true, failures: [] },
                    logSource: {
                        available: false,
                        reason: 'rbac',
                        failures: [{ operation, reason: 'rbac', kind: 'accessDenied' }],
                    },
                },
            );

            expect(
                result
                    .filter(({ status }) => status === 'unavailable')
                    .map(({ rule }) => rule)
                    .sort(),
            ).toEqual([...rules].sort());
        },
    );

    it('does not infer a failed logical-key query from an unscoped log source failure', () => {
        const coverage = entry('StorageSkewRisk', { status: 'evaluated', evaluatedCount: 1 });
        const result = completeDetectorCoverage([coverage], {
            metricSource: { available: true, failures: [] },
            logSource: { available: false, reason: 'rbac' },
        });

        expect(result).toEqual([coverage]);
    });

    it('does not let unrelated log or cost availability suppress completed configuration checks', () => {
        const result = completeDetectorCoverage(
            [
                entry('ExpensiveConsistency', { status: 'evaluated', evaluatedCount: 1, matchedCount: 1 }),
                entry('CrossPartitionQuery'),
            ],
            {
                metricSource: { available: true, failures: [] },
                logSource: { available: false, reason: 'logAnalyticsDisabled' },
            },
        );

        expect(result[0]).toEqual(
            entry('ExpensiveConsistency', {
                status: 'evaluated',
                evaluatedCount: 1,
                matchedCount: 1,
            }),
        );
        expect(result[1]).toEqual(
            entry('CrossPartitionQuery', {
                status: 'unavailable',
                unavailableReasons: ['logAnalyticsDisabled'],
            }),
        );
    });

    it('keeps missing ARM fields as insufficient evidence instead of failed workload reads', () => {
        const coverage = entry('PaidContinuousBackup', { insufficientDataCount: 1 });
        const result = completeDetectorCoverage([coverage], {
            metricSource: {
                available: false,
                failures: [{ rule: 'PaidContinuousBackup', reason: 'noData' }],
            },
            logSource: { available: false, reason: 'rbac' },
        });

        expect(result).toEqual([coverage]);
    });
});
