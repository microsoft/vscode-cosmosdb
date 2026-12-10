/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { containerKey } from '../../shared';
import { DAY, GIB } from '../../units';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import { type AdvisoryEvaluation, type ContainerStorageInput, type LogicalStorageEvidence } from '../core/types';
import {
    partitionCohorts,
    partitionCoverage,
    withPartitionWitness,
    type PartitionCoverageEvidence,
} from '../fetchers/partitionEvidence';

type SkewResult = AdvisoryEvaluation<'StorageSkewRisk'> & { partitionEvidence?: PartitionCoverageEvidence };

function compareStorage(sizes: readonly number[], threshold: number) {
    const largest = Math.max(...sizes);
    const smallest = Math.min(...sizes);
    const rootCause =
        sizes.length === 0 || !Number.isFinite(threshold) || threshold <= 0
            ? 'insufficient_data'
            : sizes.length === 1
              ? 'single_partition'
              : largest < DIAGNOSTIC_POLICY.storageSkew.minBusiestBytes
                ? 'too_small'
                : smallest / largest < threshold
                  ? 'storage_skew'
                  : 'uniform_storage';
    return { rootCause, largest, smallest } as const;
}

function compareCohort(histories: readonly ReadonlyMap<number, number>[], threshold: number) {
    return [...(histories[0]?.keys() ?? [])].flatMap((timestamp) => {
        const sizes = histories.map((history) => history.get(timestamp));
        if (sizes.some((size) => size === undefined)) {
            return [];
        }
        return [
            {
                ...compareStorage(
                    sizes.filter((size) => size !== undefined),
                    threshold,
                ),
                timestamp,
            },
        ];
    });
}

function selectPhysicalEvidence(input: ContainerStorageInput, threshold: number) {
    const regional = input.regionalEvidence;
    if (regional) {
        const coverage = partitionCoverage(regional);
        const comparisons = [...partitionCohorts(regional)].flatMap((cohort) =>
            compareCohort(cohort.histories, threshold).map((comparison) => ({ ...comparison, ...cohort })),
        );
        const witness = comparisons
            .filter(({ rootCause }) => rootCause === 'storage_skew')
            .sort((a, b) => b.largest - a.largest || a.smallest - b.smallest || b.timestamp - a.timestamp)[0];
        if (witness) {
            return { ...witness, partitionEvidence: withPartitionWitness(coverage, witness) };
        }
        const causes = new Set(comparisons.map(({ rootCause }) => rootCause));
        const rootCause =
            !coverage.coverageComplete || causes.size === 0
                ? 'insufficient_data'
                : causes.size === 1
                  ? comparisons[0].rootCause
                  : 'no_regional_skew';
        return { rootCause, partitionEvidence: coverage } as const;
    }

    const byTime = new Map<number, Map<string, number>>();
    for (const partition of input.partitions) {
        for (const { timestamp, bytes } of partition.samples) {
            if (Number.isFinite(timestamp) && Number.isFinite(bytes) && bytes >= 0) {
                const sizes = byTime.get(timestamp) ?? new Map<string, number>();
                sizes.set(partition.partitionId, bytes);
                byTime.set(timestamp, sizes);
            }
        }
    }
    const comparisons = [...byTime]
        .map(([timestamp, sizes]) => ({ ...compareStorage([...sizes.values()], threshold), timestamp }))
        .sort((a, b) => b.timestamp - a.timestamp);
    const witness = comparisons.find(({ rootCause }) => rootCause === 'storage_skew');
    if (witness) {
        return witness;
    }
    const latest = comparisons[0];
    if (!latest || (latest.rootCause === 'single_partition' && (input.physicalPartitionCount ?? 1) !== 1)) {
        return { rootCause: 'insufficient_data' } as const;
    }
    return latest;
}

function logicalReview(evidence: LogicalStorageEvidence | undefined, scope: string) {
    switch (evidence?.state) {
        case 'disabled':
            return {
                description: l10n.t(
                    'To measure logical keys, enable PartitionKeyStatistics in the account diagnostic settings and send it to Log Analytics in resource-specific mode. This only collects future samples.',
                ),
            };
        case 'unavailable':
            return {
                description: l10n.t(
                    'Logical-key size samples are unavailable. Check access to the configured Log Analytics destination.',
                ),
            };
        case 'noSamples':
            return {
                description: l10n.t(
                    'No usable logical-key samples were returned. This does not establish that all keys are below the limit.',
                ),
            };
        case 'sample':
            break;
        default:
            return {
                description: l10n.t(
                    'Logical-key size was not assessed. Check the account diagnostic settings and your access to them.',
                ),
            };
    }
    const { timestamp, sizeKiB } = evidence.sample;
    if (
        !Number.isFinite(timestamp) ||
        !Number.isFinite(sizeKiB) ||
        sizeKiB < 0 ||
        timestamp >= evidence.observationEnd
    ) {
        return { description: l10n.t('No usable logical-key size sample was available.') };
    }
    const size = sizeKiB / 1024 ** 2;
    const logicalState =
        evidence.observationEnd - timestamp > DAY ? 'stale' : size >= 18 ? 'high' : size > 14 ? 'warning' : 'observed';
    const measured = l10n.t(
        'Largest sampled logical key: approximately {size} GiB at {time}; approximately {headroom} GiB below the default 20 GiB limit.',
        {
            size: Math.round(size * 100) / 100,
            time: new Date(timestamp).toISOString(),
            headroom: Math.round(Math.max(0, 20 - size) * 100) / 100,
        },
    );
    const description =
        logicalState === 'stale'
            ? l10n.t('The logical-key sample is older than 24 hours and cannot establish current headroom.') +
              ' ' +
              measured
            : logicalState === 'warning'
              ? measured + ' ' + l10n.t('Monitor the sampled logical partition for continued growth.')
              : measured;
    const advisory: SkewResult['advisory'] =
        logicalState === 'high'
            ? {
                  id: `StorageSkewRisk:${scope}`,
                  scope,
                  rule: 'StorageSkewRisk',
                  severity: 'High',
                  title: l10n.t('Sampled logical partition is near the default storage limit'),
                  rationale: measured,
                  suggestedAction: l10n.t(
                      'Verify remaining headroom and the applicable limit before changing your key design. This sample does not predict write failures.',
                  ),
                  thresholdReference: l10n.t('Logical key sampled within the last 24 hours at 18 GiB or more'),
                  agentKitRule: 'partition-high-cardinality',
              }
            : undefined;
    return { logicalState, description, advisory } as const;
}

function evaluateStorageSkewRisk(input: ContainerStorageInput, threshold: number): SkewResult {
    const physical = selectPhysicalEvidence(input, threshold);
    const partitionEvidence = 'partitionEvidence' in physical ? physical.partitionEvidence : undefined;
    const scope = containerKey(input.databaseId, input.containerId);
    const logical = logicalReview(input.logicalStorage, scope);
    const skew = physical.rootCause === 'storage_skew' && 'timestamp' in physical;
    const details = [];
    if (skew) {
        details.push(
            l10n.t(
                'Physical storage is uneven: {small} GiB and {large} GiB in the same interval at {time}. This does not identify a logical partition key.',
                {
                    small: Math.round((physical.smallest / GIB) * 100) / 100,
                    large: Math.round((physical.largest / GIB) * 100) / 100,
                    time: new Date(physical.timestamp).toISOString(),
                },
            ),
        );
        if (partitionEvidence?.witnessRegion) {
            details.push(l10n.t('Storage skew was observed in {region}.', { region: partitionEvidence.witnessRegion }));
        }
        if (partitionEvidence && !partitionEvidence.coverageComplete) {
            details.push(l10n.t('Physical storage coverage is partial.'));
        }
    }
    if (
        skew ||
        input.logicalStorage?.state === 'sample' ||
        input.logicalStorage?.state === 'noSamples' ||
        input.logicalStorage?.state === 'unavailable'
    ) {
        details.push(logical.description);
    }
    return {
        rootCause: physical.rootCause,
        partitionEvidence,
        observations: { logicalState: logical.logicalState },
        advisory: logical.advisory,
        observation: details.length ? { rule: 'StorageSkewRisk', scope, description: details.join(' ') } : undefined,
    };
}

export class StorageSkewRiskDetector extends Detector {
    readonly rule = 'StorageSkewRisk' as const;
    protected readonly notApplicableRootCauses = ['single_partition'];
    evaluateResult = evaluateStorageSkewRisk;
    evaluate = (...args: Parameters<typeof evaluateStorageSkewRisk>) => evaluateStorageSkewRisk(...args).advisory;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return (ctx.inputs.storageSkew ?? ctx.inputs.storage).map((storage) =>
            this.evaluateResult(storage, ctx.thresholds.storageSkewBalanceRatio),
        );
    }
}

export const storageSkewRiskDetector = new StorageSkewRiskDetector();
