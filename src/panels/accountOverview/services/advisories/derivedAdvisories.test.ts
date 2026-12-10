/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    analyzeDerivedAdvisories,
    AutoscaleCandidateDetector,
    AutoscaleMaxOverProvisionedDetector,
    AutoscaleToManualCandidateDetector,
    balanceRatio,
    compareAdvisories,
    computeDerivedAdvisories,
    DEFAULT_ADVISORY_THRESHOLDS,
    ExpensiveConsistencyDetector,
    HotPartitionRiskDetector,
    IdleContainerDetector,
    IndexingCostRiskDetector,
    mean,
    MultiRegionWriteAntipatternDetector,
    OverProvisioningDetector,
    PartitionMergeCandidateDetector,
    ServerlessCandidateDetector,
    ServerlessThrottlingDetector,
    StorageGrowthRiskDetector,
    StorageSkewRiskDetector,
    UnderProvisioningDetector,
    type AccountConfigInput,
    type AutoscaleThresholds,
    type AutoscaleUtilizationInput,
    type ContainerStorageInput,
    type DerivedAdvisoryInputs,
    type IdleContainerInput,
    type ManualThroughputInput,
    type PartitionMergeInput,
    type PartitionSaturationInput,
    type ServerlessCandidateInput,
    type ServerlessThrottlingInput,
} from '.';
import { API } from '../../../../AzureDBExperiences';
import { containerKey, percentile } from '../shared';
import { HOUR } from '../units';
import { throughputHistory } from './core/throughputHistory';

// Detector classes expose the same `evaluate` signature as the old free functions (a bound field delegating to
// the module-level evaluator), so aliasing keeps every call site below unchanged.
const evaluateAutoscaleCandidate = new AutoscaleCandidateDetector().evaluate;
const evaluateAutoscaleMaxOverProvisioned = new AutoscaleMaxOverProvisionedDetector().evaluate;
const evaluateAutoscaleToManualCandidate = new AutoscaleToManualCandidateDetector().evaluate;
const evaluateExpensiveConsistency = new ExpensiveConsistencyDetector().evaluate;
const evaluateHotPartitionRisk = new HotPartitionRiskDetector().evaluate;
const evaluateIdleContainer = new IdleContainerDetector().evaluate;
const evaluateIndexingCostRisk = new IndexingCostRiskDetector().evaluateResult;
const evaluateMultiRegionWrites = new MultiRegionWriteAntipatternDetector().evaluate;
const evaluateOverProvisioning = new OverProvisioningDetector().evaluate;
const evaluatePartitionMergeCandidate = new PartitionMergeCandidateDetector().evaluate;
const evaluateServerlessCandidate = new ServerlessCandidateDetector().evaluate;
const evaluateServerlessThrottling = new ServerlessThrottlingDetector().evaluate;
const evaluateStorageSkewRisk = new StorageSkewRiskDetector().evaluate;
const evaluateUnderProvisioning = new UnderProvisioningDetector().evaluate;

/** Builds a per-container saturation input with sensible defaults for the hot-partition / under-provisioning rules. */
function partInput(overrides: Partial<PartitionSaturationInput> = {}): PartitionSaturationInput {
    return {
        databaseId: 'db',
        containerId: 'orders',
        maxP99: 95,
        minP99: 30,
        partitionCount: 4,
        throttleRatePercent: 0,
        totalRequests: 5_000,
        throughputMode: 'dedicated',
        provisionedRu: 1_000,
        ...overrides,
    };
}

function manualInput(overrides: Partial<ManualThroughputInput> = {}): ManualThroughputInput {
    return {
        databaseId: 'db',
        containerId: 'orders',
        ruPercents: [...Array<number>(24).fill(5)],
        peakPercent: 5,
        provisionedRu: 1_000,
        resourceAgeDays: 30,
        ...overrides,
    };
}

function serverlessThrottleInput(overrides: Partial<ServerlessThrottlingInput> = {}): ServerlessThrottlingInput {
    return {
        databaseId: 'db',
        containerId: 'orders',
        totalRequests: 5_000,
        throttleRatePercent: 8,
        ...overrides,
    };
}

describe('mean', () => {
    it('is zero for an empty series', () => {
        expect(mean([])).toBe(0);
    });

    it('averages the finite values', () => {
        expect(mean([10, 20, 30])).toBe(20);
    });
});

describe('evaluateHotPartitionRisk', () => {
    it('fires Medium when a partition is saturated while another has headroom (not yet throttling)', () => {
        const advisory = evaluateHotPartitionRisk(partInput(), 90, 70, 1);
        expect(advisory?.rule).toBe('HotPartitionRisk');
        expect(advisory?.severity).toBe('Medium');
        expect(advisory?.scope).toBe(containerKey('db', 'orders'));
        expect(advisory?.rationale).toContain('95%');
        expect(advisory?.rationale).toContain('orders');
        expect(advisory?.rationale.length).toBeLessThanOrEqual(500);
    });

    it('escalates to High when the container is actively throttling', () => {
        expect(evaluateHotPartitionRisk(partInput({ throttleRatePercent: 5 }), 90, 70, 1)?.severity).toBe('High');
    });

    it('does not fire under uniform saturation (no partition has headroom)', () => {
        expect(evaluateHotPartitionRisk(partInput({ minP99: 88 }), 90, 70, 1)).toBeUndefined();
    });

    it('does not fire when nothing is saturated', () => {
        expect(evaluateHotPartitionRisk(partInput({ maxP99: 60 }), 90, 70, 1)).toBeUndefined();
    });

    it('does not fire for a single-partition container', () => {
        expect(evaluateHotPartitionRisk(partInput({ partitionCount: 1 }), 90, 70, 1)).toBeUndefined();
    });

    it('does not suppress skew on known-young resources', () => {
        expect(evaluateHotPartitionRisk(partInput({ resourceAgeDays: 0.5 }), 90, 70, 1)?.severity).toBe('Medium');
    });
});

describe('evaluateUnderProvisioning', () => {
    it('fires when throttling and every partition is uniformly saturated, grading severity by 429 rate', () => {
        const advisory = evaluateUnderProvisioning(partInput({ minP99: 80, throttleRatePercent: 25 }), 90, 70, 1);
        expect(advisory?.rule).toBe('SustainedThrottlingInRegion');
        expect(advisory?.severity).toBe('High');
        expect(advisory?.scope).toBe(containerKey('db', 'orders'));
        expect(advisory?.rationale).toContain('orders');
        expect(advisory?.rationale.length).toBeLessThanOrEqual(500);
        // 8% rate → Medium.
        expect(evaluateUnderProvisioning(partInput({ minP99: 80, throttleRatePercent: 8 }), 90, 70, 1)?.severity).toBe(
            'Medium',
        );
    });

    it('does not fire on the skew (non-uniform) case — that is the hot-partition rule', () => {
        expect(
            evaluateUnderProvisioning(partInput({ minP99: 40, throttleRatePercent: 25 }), 90, 70, 1),
        ).toBeUndefined();
    });

    it('abstains below the minimum request count', () => {
        expect(
            evaluateUnderProvisioning(
                partInput({ minP99: 80, throttleRatePercent: 25, totalRequests: 500 }),
                90,
                70,
                1,
            ),
        ).toBeUndefined();
    });

    it('does not fire when it is not throttling', () => {
        expect(evaluateUnderProvisioning(partInput({ minP99: 80, throttleRatePercent: 0 }), 90, 70, 1)).toBeUndefined();
    });

    it('abstains on known-young resources', () => {
        expect(
            evaluateUnderProvisioning(
                partInput({ minP99: 80, throttleRatePercent: 25, resourceAgeDays: 0.5 }),
                90,
                70,
                1,
            ),
        ).toBeUndefined();
    });
});

describe('evaluateOverProvisioning', () => {
    it('fires on low p99 with manual throughput', () => {
        const advisory = evaluateOverProvisioning(12, 12, 30, true);
        expect(advisory?.rule).toBe('OverProvisioning');
        expect(advisory?.severity).toBe('Medium');
        expect(advisory?.rationale).toContain('12%');
    });

    it('grades severity by relative materiality when the provisioned total is known', () => {
        // Big fleet with tiny demand → most capacity wasted → High.
        expect(evaluateOverProvisioning(10, 10, 30, true, 100_000)?.severity).toBe('High');
        // Just above the 400 RU/s floor → ~5% wasted → Medium.
        expect(evaluateOverProvisioning(10, 10, 30, true, 420)?.severity).toBe('Medium');
        // Barely above the floor → ~0.5% wasted → Low.
        expect(evaluateOverProvisioning(10, 10, 30, true, 402)?.severity).toBe('Low');
    });

    it('does not fire without manual throughput', () => {
        expect(evaluateOverProvisioning(12, 12, 30, false)).toBeUndefined();
    });

    it('does not fire at or above the band, or with no data', () => {
        expect(evaluateOverProvisioning(30, 30, 30, true)).toBeUndefined();
        expect(evaluateOverProvisioning(undefined, undefined, 30, true)).toBeUndefined();
    });

    it('is suppressed by the peak-saturation guard (a recurring batch needs its peak)', () => {
        expect(evaluateOverProvisioning(10, 95, 30, true, 100_000)).toBeUndefined();
    });

    it('scopes manual-throughput findings per offer when manualThroughput inputs are available', () => {
        const advisories = computeDerivedAdvisories(
            {
                weeklyRuPercents: [5, 5, 5],
                hasManualThroughput: true,
                manualProvisionedRuTotal: 1_400,
                manualThroughput: [
                    manualInput({ containerId: 'cold', provisionedRu: 1_000 }),
                    manualInput({
                        containerId: 'hot',
                        ruPercents: [...Array<number>(24).fill(95)],
                        peakPercent: 95,
                        provisionedRu: 400,
                    }),
                ],
                partitions: [],
                storage: [],
                indexing: [],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        expect(advisories.filter((a) => a.rule === 'OverProvisioning').map((a) => a.scope)).toEqual(['db/cold']);
    });

    it('does not fall back to account-level weekly data when manualThroughput is present but empty', () => {
        const rules = computeDerivedAdvisories(
            {
                weeklyRuPercents: [...Array<number>(48).fill(5)],
                weeklyPeakPercent: 5,
                hasManualThroughput: true,
                manualProvisionedRuTotal: 1_000,
                manualThroughput: [],
                partitions: [],
                storage: [],
                indexing: [],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        ).map((a) => a.rule);
        expect(rules).not.toContain('OverProvisioning');
        expect(rules).not.toContain('AutoscaleCandidate');
    });

    it.each([100_000, undefined])(
        'does not substitute manual-only capacity for account capacity (%s)',
        (scopeProvisionedRuTotal) => {
            const advisories = computeDerivedAdvisories(
                {
                    weeklyRuPercents: [],
                    hasManualThroughput: true,
                    manualProvisionedRuTotal: 1000,
                    scopeProvisionedRuTotal,
                    manualThroughput: [
                        manualInput({ provisionedRu: 1000, ruPercents: Array<number>(24).fill(10), peakPercent: 10 }),
                    ],
                    partitions: [],
                    storage: [],
                    indexing: [],
                },
                DEFAULT_ADVISORY_THRESHOLDS,
            );
            expect(advisories.find((advisory) => advisory.rule === 'OverProvisioning')?.severity).toBe('Low');
        },
    );

    it('gates manual-throughput right-sizing on minimum samples and known-young age', () => {
        const sparse = computeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: true,
                manualProvisionedRuTotal: 1_000,
                manualThroughput: [manualInput({ ruPercents: [...Array<number>(23).fill(5)] })],
                partitions: [],
                storage: [],
                indexing: [],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        const young = computeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: true,
                manualProvisionedRuTotal: 1_000,
                manualThroughput: [manualInput({ resourceAgeDays: 6 })],
                partitions: [],
                storage: [],
                indexing: [],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        expect(sparse).toEqual([]);
        expect(young).toEqual([]);
    });
});

describe('evaluateAutoscaleCandidate', () => {
    const dutyCycle: AutoscaleThresholds = { maxPercent: 40, avgPercent: 30, peakToAvgRatio: 5 };

    it('fires on a tall peak over a mostly-idle baseline with manual throughput', () => {
        // peak 80, avg 10 → 8× burst: real peak, mostly idle, big ratio.
        const advisory = evaluateAutoscaleCandidate(80, 10, dutyCycle, true);
        expect(advisory?.rule).toBe('AutoscaleCandidate');
        expect(advisory?.rationale).toContain('80%');
        expect(advisory?.rationale.length).toBeLessThanOrEqual(500);
    });

    it('does not fire for steady high load (low duty cycle) even with high variance', () => {
        // Oscillating 40↔60: peak 60, avg 50 → ratio 1.2, well below 5 → autoscale would cost more.
        expect(evaluateAutoscaleCandidate(60, 50, dutyCycle, true)).toBeUndefined();
    });

    it('does not fire when the peak is too low to need capacity, or without manual throughput', () => {
        expect(evaluateAutoscaleCandidate(30, 3, dutyCycle, true)).toBeUndefined();
        expect(evaluateAutoscaleCandidate(80, 10, dutyCycle, false)).toBeUndefined();
    });

    it('includes the CODA-style recommended autoscale max when provisioned RU is known', () => {
        const advisory = evaluateAutoscaleCandidate(64, 8, dutyCycle, true, 4_000, 'db/orders', 'orders');
        expect(advisory?.suggestedAction).toContain('max ≈ 4000 RU/s');
    });
});

describe('evaluateIndexingCostRisk', () => {
    it('fires when index/data ratio is high and there are no user exclusions', () => {
        const result = evaluateIndexingCostRisk(
            {
                databaseId: 'db',
                containerId: 'events',
                indexUsageBytes: 50,
                dataUsageBytes: 100,
                userExcludedPathCount: 0,
            },
            0.3,
        );
        expect(result.advisory).toBeUndefined();
        expect(result.observation?.rule).toBe('IndexingCostRisk');
        expect(result.observation?.description).toContain('50%');
    });

    it('retains high-ratio findings when user paths are already excluded', () => {
        expect(
            evaluateIndexingCostRisk(
                {
                    databaseId: 'db',
                    containerId: 'events',
                    indexUsageBytes: 50,
                    dataUsageBytes: 100,
                    userExcludedPathCount: 2,
                },
                0.3,
            ),
        ).toMatchObject({ rootCause: 'high_index_ratio', observations: { userExcludedPathCount: 2 } });
    });

    it.each([2647, 3000, 3001])('shows an ungraded review only above 30%% (%s index bytes)', (indexUsageBytes) => {
        const result = evaluateIndexingCostRisk(
            {
                databaseId: 'db',
                containerId: 'events',
                indexUsageBytes,
                dataUsageBytes: 10000,
                userExcludedPathCount: 0,
            },
            0.3,
        );
        const shouldReview = indexUsageBytes > 3000;

        expect(result).toMatchObject({
            rootCause: shouldReview ? 'high_index_ratio' : 'normal_ratio',
            observations: { indexDataRatio: indexUsageBytes / 10000 },
        });
        expect(result.observation !== undefined).toBe(shouldReview);
        expect(result.observation?.description.includes('review threshold') ?? false).toBe(shouldReview);
        expect(result.advisory).toBeUndefined();
    });

    it('withholds sizes when data usage is missing or zero', () => {
        expect(
            evaluateIndexingCostRisk(
                {
                    databaseId: 'db',
                    containerId: 'events',
                    indexUsageBytes: 50,
                    dataUsageBytes: 0,
                    userExcludedPathCount: 0,
                },
                0.3,
            ).observation,
        ).toBeUndefined();
        expect(
            evaluateIndexingCostRisk(
                { databaseId: 'db', containerId: 'events', dataUsageBytes: 100, userExcludedPathCount: 0 },
                0.3,
            ).observation,
        ).toBeUndefined();
    });
});

const GIB = 1024 ** 3;
const DAY = 24 * 60 * 60 * 1000;

/** Builds a physical-partition storage series from per-day sizes in GiB (day 0 → oldest). */
function storageSeries(partitionId: string, gibPerDay: number[]): ContainerStorageInput['partitions'][number] {
    return {
        partitionId,
        samples: gibPerDay.map((gib, day) => ({ timestamp: day * DAY, bytes: gib * GIB })),
    };
}

describe('measured storage growth', () => {
    const detector = new StorageGrowthRiskDetector();
    const input = { databaseId: 'db', containerId: 'orders', observationEnd: 3 * DAY };
    it('does not extrapolate a single reading to the physical partition limit', () => {
        const result = detector.evaluateResult({ ...input, hourlyBytes: new Map([[0, 51 * GIB]]) });
        expect(result.rootCause).toBe('storage_observed');
        expect(result.observation?.description).toContain('51 GiB');
        expect(result.observation?.description).toContain('Change is unknown');
        expect(result.advisory).toBeUndefined();
    });
    it.each([undefined, 35])('requires all 72 completed hours for retention review (missing: %s)', (missing) => {
        const hourlyBytes = new Map(Array.from({ length: 72 }, (_, i) => [i * (DAY / 24), (i + 1) * GIB] as const));
        if (missing !== undefined) hourlyBytes.delete((missing * DAY) / 24);
        const result = detector.evaluateResult({ ...input, hourlyBytes });
        expect(result.rootCause).toBe(missing === undefined ? 'retention_review' : 'storage_observed');
        expect(result.observation?.description).toContain('a net change of 71 GiB');
        expect(result.advisory).toBeUndefined();
    });
});

describe('balanceRatio', () => {
    it('is undefined for fewer than two sizes', () => {
        expect(balanceRatio([5 * GIB])).toBeUndefined();
    });

    it('is 1 for a perfectly balanced split', () => {
        expect(balanceRatio([10 * GIB, 10 * GIB, 10 * GIB])).toBe(1);
    });

    it('is min/max for an imbalanced split', () => {
        expect(balanceRatio([2 * GIB, 10 * GIB])).toBeCloseTo(0.2, 5);
    });
});

describe('evaluateStorageSkewRisk', () => {
    const container = (partitions: ContainerStorageInput['partitions']): ContainerStorageInput => ({
        databaseId: 'db',
        containerId: 'orders',
        partitions,
    });

    it('does not fire on a balanced split regardless of size', () => {
        expect(
            evaluateStorageSkewRisk(container([storageSeries('0', [30]), storageSeries('1', [30])]), 0.7),
        ).toBeUndefined();
    });

    it('does not fire on an imbalanced but immaterial (< 1 GiB busiest) split', () => {
        // 0.1 GiB vs 0.5 GiB → ratio 0.2 but busiest is tiny.
        expect(
            evaluateStorageSkewRisk(container([storageSeries('0', [0.1]), storageSeries('1', [0.5])]), 0.7),
        ).toBeUndefined();
    });

    it.each([10, 30, 45])('shows physical imbalance with %s GiB but no severity', (size) => {
        const result = new StorageSkewRiskDetector().evaluateResult(
            container([storageSeries('0', [2]), storageSeries('1', [size])]),
            0.7,
        );
        expect(result.advisory).toBeUndefined();
        expect(result.observation).toMatchObject({
            rule: 'StorageSkewRisk',
            scope: containerKey('db', 'orders'),
            description: expect.stringContaining(`2 GiB and ${size} GiB in the same interval`),
        });
    });

    it('retains a same-hour skew witness even if both partitions end balanced', () => {
        const result = new StorageSkewRiskDetector().evaluateResult(
            container([storageSeries('0', [2, 20]), storageSeries('1', [18, 20])]),
            0.7,
        );
        expect(result.observation?.description).toContain('2 GiB and 18 GiB');
        expect(result.advisory).toBeUndefined();
    });
});

describe('compareAdvisories', () => {
    it('orders High before Medium before Low', () => {
        const high = evaluateHotPartitionRisk(partInput({ throttleRatePercent: 5 }), 90, 70, 1)!;
        const medium = evaluateOverProvisioning(10, 10, 30, true)!;
        const low = { ...medium, id: 'low-fixture', severity: 'Low' as const };
        const sorted = [low, medium, high].sort(compareAdvisories);
        expect(sorted.map((a) => a.severity)).toEqual(['High', 'Medium', 'Low']);
    });
});

describe('computeDerivedAdvisories', () => {
    const baseInputs: DerivedAdvisoryInputs = {
        weeklyRuPercents: [50, 50, 50],
        weeklyPeakPercent: 50,
        hasManualThroughput: false,
        partitions: [],
        storage: [],
        indexing: [],
    };

    it('returns no advisories when nothing crosses a threshold', () => {
        expect(computeDerivedAdvisories(baseInputs, DEFAULT_ADVISORY_THRESHOLDS)).toEqual([]);
    });

    it('returns severity-sorted findings without grading an indexing review', () => {
        const inputs: DerivedAdvisoryInputs = {
            weeklyRuPercents: [20, 20, 20, 20],
            weeklyPeakPercent: 20,
            hasManualThroughput: true,
            partitions: [partInput({ minP99: 30, throttleRatePercent: 5 })],
            storage: [],
            indexing: [
                {
                    databaseId: 'db',
                    containerId: 'events',
                    indexUsageBytes: 80,
                    dataUsageBytes: 100,
                    userExcludedPathCount: 0,
                },
            ],
        };
        const advisories = computeDerivedAdvisories(inputs, DEFAULT_ADVISORY_THRESHOLDS);
        const rules = advisories.map((a) => a.rule);
        expect(rules).toContain('HotPartitionRisk');
        expect(rules).toContain('OverProvisioning');
        expect(rules).not.toContain('IndexingCostRisk');
        // The skewed hot partition must not also raise the uniform-saturation under-provisioning advisory.
        expect(rules).not.toContain('SustainedThrottlingInRegion');
        expect(advisories[0].severity).toBe('High');
        expect(advisories.every((a) => a.rationale.length <= 500)).toBe(true);
    });

    it('fires SustainedThrottlingInRegion (not hot partition) on uniform saturation with throttling', () => {
        const inputs: DerivedAdvisoryInputs = {
            ...baseInputs,
            partitions: [partInput({ minP99: 80, throttleRatePercent: 25 })],
        };
        const rules = computeDerivedAdvisories(inputs, DEFAULT_ADVISORY_THRESHOLDS).map((a) => a.rule);
        expect(rules).toContain('SustainedThrottlingInRegion');
        expect(rules).not.toContain('HotPartitionRisk');
    });

    it('fires AutoscaleCandidate on a bursty manual profile (mutually exclusive with over-provisioning)', () => {
        const inputs: DerivedAdvisoryInputs = {
            ...baseInputs,
            // Mostly idle at 5% with a single 90% burst → avg ≈ 15.6%, peak 90%, ratio ≈ 5.8×.
            weeklyRuPercents: [5, 5, 5, 5, 5, 5, 5, 90],
            weeklyPeakPercent: 90,
            hasManualThroughput: true,
        };
        const rules = computeDerivedAdvisories(inputs, DEFAULT_ADVISORY_THRESHOLDS).map((a) => a.rule);
        expect(rules).toContain('AutoscaleCandidate');
        expect(rules).not.toContain('OverProvisioning');
    });

    it('gates over/under-provisioning rules on manual throughput', () => {
        const inputs: DerivedAdvisoryInputs = {
            ...baseInputs,
            weeklyRuPercents: [5, 95, 5, 95],
            weeklyPeakPercent: 10,
            hasManualThroughput: false,
        };
        const rules = computeDerivedAdvisories(inputs, DEFAULT_ADVISORY_THRESHOLDS).map((a) => a.rule);
        expect(rules).not.toContain('OverProvisioning');
        expect(rules).not.toContain('AutoscaleCandidate');
    });
});

describe('evaluateExpensiveConsistency', () => {
    function config(overrides: Partial<AccountConfigInput> = {}): AccountConfigInput {
        return {
            accountName: 'orders-prod',
            regionCount: 2,
            multiRegionWritesEnabled: false,
            writeRegionCount: 1,
            api: API.Core,
            ...overrides,
        };
    }

    it('fires Medium on Strong consistency across ≥ 2 regions', () => {
        const advisory = evaluateExpensiveConsistency(config({ consistencyLevel: 'Strong', regionCount: 3 }));
        expect(advisory?.rule).toBe('ExpensiveConsistency');
        expect(advisory?.severity).toBe('Medium');
    });

    it('fires Low on Bounded Staleness across ≥ 2 regions', () => {
        const advisory = evaluateExpensiveConsistency(config({ consistencyLevel: 'BoundedStaleness', regionCount: 2 }));
        expect(advisory?.severity).toBe('Low');
    });

    it.each(['Strong', 'BoundedStaleness'])('prioritizes %s local quorum reads in a known single region', (level) => {
        expect(evaluateExpensiveConsistency(config({ consistencyLevel: level, regionCount: 1 }))).toMatchObject({
            severity: 'High',
            actionEligibility: 'requiresValidation',
        });
    });

    it('does not fire on the Session default', () => {
        expect(evaluateExpensiveConsistency(config({ consistencyLevel: 'Session', regionCount: 3 }))).toBeUndefined();
    });

    it('does not fire when the level is unknown', () => {
        expect(evaluateExpensiveConsistency(config({ consistencyLevel: undefined, regionCount: 3 }))).toBeUndefined();
    });
});

describe('evaluateMultiRegionWrites', () => {
    function config(overrides: Partial<AccountConfigInput> = {}): AccountConfigInput {
        return {
            accountName: 'orders-prod',
            regionCount: 2,
            multiRegionWritesEnabled: true,
            writeRegionCount: 2,
            api: API.Core,
            ...overrides,
        };
    }

    it('does not fire when multi-region writes are disabled', () => {
        expect(evaluateMultiRegionWrites(config({ multiRegionWritesEnabled: false }))).toBeUndefined();
    });

    it.each([
        { api: API.Cassandra, label: 'Cassandra' },
        { api: API.Graph, label: 'Gremlin' },
        { api: API.Table, label: 'Table' },
        { api: 'MongoDB' as const, label: 'MongoDB' },
    ])('advises checking client failover on a $label account', ({ api, label }) => {
        const advisory = evaluateMultiRegionWrites(config({ api }));
        expect(advisory?.rule).toBe('MultiRegionWriteAntipattern');
        expect(advisory?.severity).toBe('Low');
        expect(advisory?.title).toBe(`Verify client write failover on a ${label} account`);
        expect(advisory?.evidence).toEqual({ clientWriteFailover: 'not_assessed' });
    });

    it('does not classify an unknown API as a wrong-API misconfiguration', () => {
        expect(evaluateMultiRegionWrites(config({ api: undefined }))).toBeUndefined();
    });

    it('fires Low as a single-write-region tripwire regardless of environment', () => {
        const advisory = evaluateMultiRegionWrites(config({ writeRegionCount: 1 }));
        expect(advisory?.severity).toBe('Low');
    });

    it('treats ≥ 2 write regions in production as legitimate HA (does not fire)', () => {
        expect(evaluateMultiRegionWrites(config({ accountName: 'orders-prod', writeRegionCount: 2 }))).toBeUndefined();
    });

    it('does not grade the non-production topology review', () => {
        const advisory = evaluateMultiRegionWrites(config({ accountName: 'orders-dev', writeRegionCount: 2 }));
        expect(advisory).toBeUndefined();
    });

    it.each([
        { accountName: 'orders-dev', rootCause: 'nonprod_multi_region_writes' },
        { accountName: 'orders-prod', rootCause: 'legitimate_ha' },
    ])(
        'quantifies regional footprint without assuming HA regions are removable ($accountName)',
        ({ accountName, rootCause }) => {
            const result = new MultiRegionWriteAntipatternDetector().evaluateResult(
                config({ accountName, regionCount: 3, writeRegionCount: 3, isServerless: false }),
                7000,
            );
            const observations = {
                regionalCapacityQuantified: true,
                configuredPerRegionRu: 7000,
                globalRegionalFootprintRu: 21000,
                removableExtraRegionRu: null,
            };
            expect(result.rootCause).toBe(rootCause);
            expect(result.observations).toEqual(observations);
            expect(result.advisory).toBeUndefined();
            expect(result.observation?.regionalCapacity).toEqual({
                configuredPerRegionRu: 7000,
                globalRegionalFootprintRu: 21000,
            });
        },
    );
});

describe('computeDerivedAdvisories with accountConfig', () => {
    const baseInputs: DerivedAdvisoryInputs = {
        weeklyRuPercents: [],
        hasManualThroughput: false,
        partitions: [],
        storage: [],
        indexing: [],
    };

    it('surfaces both graded config advisories when they fire', () => {
        const rules = computeDerivedAdvisories(
            {
                ...baseInputs,
                accountConfig: {
                    accountName: 'orders-dev',
                    consistencyLevel: 'Strong',
                    regionCount: 2,
                    multiRegionWritesEnabled: true,
                    writeRegionCount: 1,
                    api: API.Core,
                },
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        ).map((a) => a.rule);
        expect(rules).toContain('ExpensiveConsistency');
        expect(rules).toContain('MultiRegionWriteAntipattern');
    });

    it('surfaces nothing when accountConfig is absent', () => {
        expect(computeDerivedAdvisories(baseInputs, DEFAULT_ADVISORY_THRESHOLDS)).toHaveLength(0);
    });
});

const GIB_TEST = 1024 ** 3;

function idleInput(overrides: Partial<IdleContainerInput> = {}): IdleContainerInput {
    return {
        databaseId: 'db',
        containerId: 'orders',
        peakRuPerBucket: 0,
        completeZeroWindow: true,
        resourceAgeDays: 30,
        throughputMode: 'dedicated',
        provisionedRu: 1_000,
        ...overrides,
    };
}

describe('evaluateIdleContainer', () => {
    it('fires High for a fully idle manual container (whole reservation recoverable)', () => {
        const advisory = evaluateIdleContainer(idleInput(), 1_000);
        expect(advisory).toMatchObject({ rule: 'IdleContainer', severity: 'High', scope: 'db/orders' });
        expect(advisory?.rationale).toContain('1000 RU/s');
    });

    it('treats an all-zero series as the idle signal', () => {
        expect(evaluateIdleContainer(idleInput(), 1_000)).toBeDefined();
    });

    it('does not call measured zero idle when the resource age is unknown', () => {
        expect(evaluateIdleContainer(idleInput({ resourceAgeDays: undefined }))).toBeUndefined();
    });

    it('does not fire when the container consumed real RU in some bucket', () => {
        expect(evaluateIdleContainer(idleInput({ peakRuPerBucket: 500 }), 1_000)).toBeUndefined();
    });

    it('recovers only the autoscale idle floor (10% of max) for an idle autoscale container', () => {
        const advisory = evaluateIdleContainer(
            idleInput({ throughputMode: 'autoscale', provisionedRu: 10_000, peakRuPerBucket: 0 }),
            100_000,
        );
        // Recoverable = 10% of 10,000 = 1,000 RU/s = 1% of the 100,000 scope → Medium.
        expect(advisory).toMatchObject({ rule: 'IdleContainer', severity: 'Medium' });
        expect(advisory?.rationale).toContain('1000 RU/s');
    });

    it('skips serverless containers (no recoverable offer)', () => {
        expect(
            evaluateIdleContainer(idleInput({ throughputMode: 'serverless', provisionedRu: undefined })),
        ).toBeUndefined();
    });

    it('abstains on known-young resources', () => {
        expect(evaluateIdleContainer(idleInput({ resourceAgeDays: 6 }), 1_000)).toBeUndefined();
    });
});

function mergeInput(overrides: Partial<PartitionMergeInput> = {}): PartitionMergeInput {
    return {
        databaseId: 'db',
        containerId: 'orders',
        actualPartitions: 4,
        provisionedRu: 10_000,
        dataUsageBytes: 0,
        ...overrides,
    };
}

describe('evaluatePartitionMergeCandidate', () => {
    it('fires Medium when actual partitions are at least twice what is needed', () => {
        // needed = max(ceil(10000/10000)=1, 1, 1) = 1; actual 4 ≥ 2×1.
        const advisory = evaluatePartitionMergeCandidate(mergeInput({ actualPartitions: 4 }));
        expect(advisory).toMatchObject({ rule: 'PartitionMergeCandidate', severity: 'Medium', scope: 'db/orders' });
    });

    it('fires Low when over-partitioned but below twice the need', () => {
        // needed = ceil(15000/10000) = 2; actual 3 > 2 but < 4.
        const advisory = evaluatePartitionMergeCandidate(mergeInput({ actualPartitions: 3, provisionedRu: 15_000 }));
        expect(advisory).toMatchObject({ severity: 'Low' });
    });

    it('never flags a single partition', () => {
        expect(evaluatePartitionMergeCandidate(mergeInput({ actualPartitions: 1 }))).toBeUndefined();
    });

    it('does not fire when the partition count matches the need', () => {
        // needed = ceil(20000/10000) = 2; actual 2.
        expect(
            evaluatePartitionMergeCandidate(mergeInput({ actualPartitions: 2, provisionedRu: 20_000 })),
        ).toBeUndefined();
    });

    it('counts storage toward the need', () => {
        // needed for storage = ceil(120 GiB / 50 GiB) = 3; actual 3 → right-sized.
        expect(
            evaluatePartitionMergeCandidate(
                mergeInput({ actualPartitions: 3, provisionedRu: 1_000, dataUsageBytes: 120 * GIB_TEST }),
            ),
        ).toBeUndefined();
    });
});

function autoUtil(overrides: Partial<AutoscaleUtilizationInput> = {}): AutoscaleUtilizationInput {
    return {
        databaseId: 'db',
        containerId: 'orders',
        peakPercent: 10,
        avgPercent: 5,
        sampleCount: 100,
        configuredMaxRu: 10_000,
        ...overrides,
    };
}

describe('evaluateAutoscaleMaxOverProvisioned', () => {
    it('fires when the peak stayed well below the band (recovers the idle-floor delta)', () => {
        const advisory = evaluateAutoscaleMaxOverProvisioned(autoUtil({ peakPercent: 10 }), 30, 10_000);
        expect(advisory).toMatchObject({ rule: 'AutoscaleMaxOverProvisioned', scope: 'db/orders' });
    });

    it('does not fire when the peak reached the band', () => {
        expect(evaluateAutoscaleMaxOverProvisioned(autoUtil({ peakPercent: 50 }), 30, 10_000)).toBeUndefined();
    });

    it('does not fire when the peak saturates the max (genuinely needed)', () => {
        expect(evaluateAutoscaleMaxOverProvisioned(autoUtil({ peakPercent: 95 }), 30, 10_000)).toBeUndefined();
    });

    it('abstains without enough samples, with a young resource, or without a configured max', () => {
        expect(evaluateAutoscaleMaxOverProvisioned(autoUtil({ sampleCount: 0 }), 30)).toBeUndefined();
        expect(evaluateAutoscaleMaxOverProvisioned(autoUtil({ sampleCount: 23 }), 30)).toBeUndefined();
        expect(evaluateAutoscaleMaxOverProvisioned(autoUtil({ resourceAgeDays: 6 }), 30)).toBeUndefined();
        expect(evaluateAutoscaleMaxOverProvisioned(autoUtil({ configuredMaxRu: undefined }), 30)).toBeUndefined();
    });

    it('preserves CODA integer-ceiling sizing and unrounded idle-floor materiality', () => {
        const advisory = evaluateAutoscaleMaxOverProvisioned(
            autoUtil({ configuredMaxRu: 20_000, peakPercent: 20 }),
            30,
            29_000,
        );
        expect(advisory?.suggestedAction).toContain('5200');
        expect(advisory?.severity).toBe('High');
    });
});

describe('evaluateAutoscaleToManualCandidate', () => {
    it('fires Medium for a steady-high autoscale duty cycle', () => {
        const advisory = evaluateAutoscaleToManualCandidate(autoUtil({ avgPercent: 80, peakPercent: 90 }), 66, 1.3);
        expect(advisory).toMatchObject({ rule: 'AutoscaleToManualCandidate', severity: 'Medium', scope: 'db/orders' });
    });

    it('does not fire when the load is bursty (high peak-to-average)', () => {
        expect(
            evaluateAutoscaleToManualCandidate(autoUtil({ avgPercent: 80, peakPercent: 200 }), 66, 1.3),
        ).toBeUndefined();
    });

    it('does not fire when the average is below the floor', () => {
        expect(
            evaluateAutoscaleToManualCandidate(autoUtil({ avgPercent: 40, peakPercent: 45 }), 66, 1.3),
        ).toBeUndefined();
    });

    it('abstains without enough samples or on a known-young resource', () => {
        expect(
            evaluateAutoscaleToManualCandidate(autoUtil({ sampleCount: 23, avgPercent: 80, peakPercent: 90 }), 66, 1.3),
        ).toBeUndefined();
        expect(
            evaluateAutoscaleToManualCandidate(
                autoUtil({ resourceAgeDays: 6, avgPercent: 80, peakPercent: 90 }),
                66,
                1.3,
            ),
        ).toBeUndefined();
    });
});

function serverlessInput(overrides: Partial<ServerlessCandidateInput> = {}): ServerlessCandidateInput {
    return { avgRuPerSec: 5, peakRuPerSec: 100, sampleCount: 30, isServerless: false, ...overrides };
}

const SERVERLESS_THRESHOLDS = {
    sporadicRatio: DEFAULT_ADVISORY_THRESHOLDS.serverlessSporadicRatio,
    peakFloorRuPerSec: DEFAULT_ADVISORY_THRESHOLDS.serverlessPeakFloorRuPerSec,
    peakCeilingRuPerSec: DEFAULT_ADVISORY_THRESHOLDS.serverlessPeakCeilingRuPerSec,
};

describe('evaluateServerlessCandidate', () => {
    it('fires Low for a low, sporadic account-total shape', () => {
        const advisory = evaluateServerlessCandidate(serverlessInput(), SERVERLESS_THRESHOLDS);
        expect(advisory).toMatchObject({ rule: 'ServerlessCandidate', severity: 'Low' });
        expect(advisory?.scope).toBeUndefined();
    });

    it('never recommends serverless to an account already on serverless', () => {
        expect(
            evaluateServerlessCandidate(serverlessInput({ isServerless: true }), SERVERLESS_THRESHOLDS),
        ).toBeUndefined();
    });

    it('does not fire when the workload is steady (average-to-peak above the ratio)', () => {
        expect(
            evaluateServerlessCandidate(serverlessInput({ avgRuPerSec: 50 }), SERVERLESS_THRESHOLDS),
        ).toBeUndefined();
    });

    it('treats a near-idle account as decommission (below the floor), not serverless', () => {
        expect(
            evaluateServerlessCandidate(serverlessInput({ peakRuPerSec: 5, avgRuPerSec: 0.1 }), SERVERLESS_THRESHOLDS),
        ).toBeUndefined();
    });

    it('steers away workloads above the single-partition ceiling', () => {
        expect(
            evaluateServerlessCandidate(
                serverlessInput({ peakRuPerSec: 6_000, avgRuPerSec: 100 }),
                SERVERLESS_THRESHOLDS,
            ),
        ).toBeUndefined();
    });

    it('abstains without enough history', () => {
        expect(
            evaluateServerlessCandidate(serverlessInput({ sampleCount: 10 }), SERVERLESS_THRESHOLDS),
        ).toBeUndefined();
    });
});

describe('evaluateServerlessThrottling', () => {
    it('fires independently of partition saturation and recommends provisioned throughput', () => {
        const advisory = evaluateServerlessThrottling(serverlessThrottleInput({ throttleRatePercent: 25 }));
        expect(advisory).toMatchObject({ rule: 'ServerlessThrottling', severity: 'High', scope: 'db/orders' });
        expect(advisory?.suggestedAction).toContain('provisioned throughput');
    });

    it('abstains below the request floor and does not fire below the throttle floor', () => {
        expect(evaluateServerlessThrottling(serverlessThrottleInput({ totalRequests: 999 }))).toBeUndefined();
        expect(evaluateServerlessThrottling(serverlessThrottleInput({ throttleRatePercent: 0.5 }))).toBeUndefined();
    });
});

describe('computeDerivedAdvisories with Batch 2 metrics inputs', () => {
    it('surfaces the metrics-based Tier-1 detectors alongside the rest', () => {
        const rules = computeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: false,
                partitions: [],
                storage: [],
                indexing: [],
                idleContainers: [idleInput({ peakRuPerBucket: 0 })],
                partitionMerges: [mergeInput({ actualPartitions: 4 })],
                autoscaleUtilizations: [autoUtil({ avgPercent: 80, peakPercent: 90 })],
                serverless: serverlessInput(),
                serverlessThrottling: [serverlessThrottleInput()],
                scopeProvisionedRuTotal: 1_000,
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        ).map((a) => a.rule);
        expect(rules).toContain('IdleContainer');
        expect(rules).toContain('PartitionMergeCandidate');
        expect(rules).toContain('AutoscaleToManualCandidate');
        expect(rules).toContain('ServerlessCandidate');
        expect(rules).toContain('ServerlessThrottling');
    });

    it('surfaces nothing from the new inputs when they are absent', () => {
        expect(
            computeDerivedAdvisories(
                { weeklyRuPercents: [], hasManualThroughput: false, partitions: [], storage: [], indexing: [] },
                DEFAULT_ADVISORY_THRESHOLDS,
            ),
        ).toHaveLength(0);
    });
});

describe('percentile (re-exported signal helper)', () => {
    it('is spike-resistant at p99', () => {
        const values = [...Array<number>(99).fill(3), 100];
        expect(percentile(values, 99)).toBeLessThan(10);
    });
});

describe('computeDerivedAdvisories Tier-2 wiring', () => {
    const tier1Base: DerivedAdvisoryInputs = {
        weeklyRuPercents: [50, 50, 50],
        weeklyPeakPercent: 50,
        hasManualThroughput: false,
        partitions: [],
        storage: [],
        indexing: [],
    };

    it('keeps the query-routing finding visible alongside verified recurring all-query fan-out', () => {
        const rules = computeDerivedAdvisories(
            {
                ...tier1Base,
                crossPartition: [
                    {
                        databaseId: 'db',
                        containerId: 'orders',
                        evaluationWindowSeconds: 86400,
                        verifiedHistory: true,
                        shapes: [
                            {
                                text: 'SELECT * FROM c WHERE c.email=@e',
                                executions: 24_000,
                                avgFanout: 8,
                                maxFanout: 8,
                                fanoutStarts: {
                                    executions: 24_000,
                                    first: 0,
                                    last: 14_400_000,
                                    hours: [0, 7_200_000, 14_400_000],
                                },
                            },
                        ],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        ).filter((a) => a.scope === 'db/orders');
        expect(rules.map((a) => `${a.rule}:${a.supersededBy ?? ''}`).sort()).toEqual([
            'CrossPartitionQuery:',
            'ShardKeyMisalignment:',
        ]);
    });

    it('keeps the cross-partition advisory when the fan-out share is below the structural threshold', () => {
        // 15% cross → not structural, so DX-002 (Medium) stands and DX-007 does not fire.
        const rules = computeDerivedAdvisories(
            {
                ...tier1Base,
                crossPartition: [
                    {
                        databaseId: 'db',
                        containerId: 'orders',
                        evaluationWindowSeconds: 1000,
                        shapes: [
                            { text: 'SELECT * FROM c WHERE c.email=@e', executions: 150, avgFanout: 2, maxFanout: 2 },
                            { text: 'SELECT * FROM c WHERE c.pk=@p', executions: 850, avgFanout: 1, maxFanout: 1 },
                        ],
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        ).filter((a) => a.scope === 'db/orders');
        expect(rules).toHaveLength(1);
        expect(rules[0]).toMatchObject({ rule: 'CrossPartitionQuery', severity: 'Low' });
    });

    it('does not advise raising capacity when one of two saturated hours has incomplete request counts', () => {
        const hour = HOUR;
        const history = (value: number) =>
            new Map([
                [hour, value],
                [hour + HOUR, value],
            ]);
        const now = hour + 2 * HOUR;
        const requestHours = [
            { hourStart: hour, counts: { 200: 900, 429: 100 } },
            { hourStart: hour + HOUR, counts: { 200: 900, 429: 100 }, incomplete: true as const },
        ];
        const result = analyzeDerivedAdvisories(
            {
                ...tier1Base,
                partitions: [
                    partInput({
                        hourlyPressure: { now, requests: requestHours },
                        regionalEvidence: {
                            regions: [
                                {
                                    region: 'West US',
                                    observed: 2,
                                    bucketMs: HOUR,
                                    expectedByHour: history(2),
                                    histories: new Map([
                                        ['hot', history(99)],
                                        ['other', history(75)],
                                    ]),
                                    issues: [],
                                    splitUnambiguous: true,
                                },
                            ],
                        },
                    }),
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(result.advisories.some(({ rule }) => rule === 'SustainedThrottlingInRegion')).toBe(false);
        expect(result.capacityThrottling?.[0]).toMatchObject({ totalRequests: 1000, throttledRequests: 100 });
    });

    it('keeps independently qualifying sizing and switching visible unless the same offer qualifies for retirement', () => {
        const history = throughputHistory(
            720 * HOUR,
            Array.from({ length: 720 }, (_, i) => [i * HOUR, 10]),
        );
        const manualThroughput = [
            manualInput({
                provisionedRu: 4000,
                hourlyHistory: history,
                modeComparison: {
                    regions: [history],
                    terms: { manualFactors: [1], autoscaleFactor: 1.5, modelGlobalPeak: false },
                },
            }),
        ];
        const idleRules = computeDerivedAdvisories(
            {
                ...tier1Base,
                manualProvisionedRuTotal: 4_000,
                manualThroughput,
                idleContainers: [idleInput({ resourceAgeDays: 30 })],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        )
            .filter((a) => a.scope === 'db/orders')
            .map((a) => `${a.rule}:${a.supersededBy ?? ''}`);
        expect(idleRules).toContain('OverProvisioning:IdleContainer');
        expect(idleRules).toContain('AutoscaleCandidate:IdleContainer');

        const burstyRules = computeDerivedAdvisories(
            {
                ...tier1Base,
                manualProvisionedRuTotal: 4_000,
                manualThroughput,
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        )
            .filter((a) => a.scope === 'db/orders')
            .map((a) => `${a.rule}:${a.supersededBy ?? ''}`);
        expect(burstyRules).toEqual(expect.arrayContaining(['OverProvisioning:', 'AutoscaleCandidate:']));
    });

    it('uses storageSkew inputs when provided and preserves peak-only skew cases', () => {
        const report = analyzeDerivedAdvisories(
            {
                ...tier1Base,
                storage: [
                    {
                        databaseId: 'db',
                        containerId: 'orders',
                        partitions: [storageSeries('a', [40, 10]), storageSeries('b', [10, 10])],
                        resourceAgeDays: 30,
                    },
                ],
                storageSkew: [
                    {
                        databaseId: 'db',
                        containerId: 'orders',
                        partitions: [storageSeries('a', [40, 10]), storageSeries('b', [10, 10])],
                        resourceAgeDays: 30,
                    },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        expect(report.advisories.some((a) => a.rule === 'StorageSkewRisk')).toBe(false);
        expect(report.observations?.find((a) => a.rule === 'StorageSkewRisk')).toMatchObject({
            scope: 'db/orders',
            description: expect.stringContaining('10 GiB and 40 GiB'),
        });
    });
});
