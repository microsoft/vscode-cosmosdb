/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type DerivedAdvisoryRule,
    type DetectorCoverage,
    type LogsSourceStatus,
    type MetricSourceStatus,
} from './core/types';
import { type LogsOperation } from './fetchers/logsDiagnostics';
import { CONFIGURATION_ONLY_RULES } from './registry';

const REQUIRED_LOG_OPERATIONS: Partial<Record<DerivedAdvisoryRule, readonly LogsOperation[]>> = {
    CrossPartitionQuery: ['client', 'probeQueryRuntime', 'crossPartition'],
    ShardKeyMisalignment: ['client', 'probeQueryRuntime', 'crossPartition'],
    UncontrolledIngestion: ['client', 'ingestionSummary', 'ingestionBurst', 'ingestionUserAgent'],
    SharedThroughputStarvation: ['client', 'sharedThroughput'],
    StorageSkewRisk: ['logicalStorage'],
};

interface DetectorAvailability {
    metricSource: MetricSourceStatus;
    logSource: LogsSourceStatus;
    /** A verified logical-storage export could not be queried because no Logs client was acquired. */
    logicalStorageBlockedByClient?: true;
    /** Absent when inventory failed; zero is meaningful only when the target set is known. */
    targetCounts?: Partial<Record<DerivedAdvisoryRule, number>>;
    uncertainTargetRules?: readonly DerivedAdvisoryRule[];
}

/** Combines actual evaluations with unavailable dependencies without inferring counts of missing resources. Pure. */
export function completeDetectorCoverage(
    coverage: readonly DetectorCoverage[],
    {
        metricSource,
        logSource,
        logicalStorageBlockedByClient,
        targetCounts,
        uncertainTargetRules,
    }: DetectorAvailability,
): DetectorCoverage[] {
    return coverage.map((entry): DetectorCoverage => {
        const inputCount = entry.evaluatedCount + entry.notApplicableCount + entry.insufficientDataCount;
        const targetCount = targetCounts?.[entry.rule];
        const operations: readonly LogsOperation[] | undefined =
            entry.rule === 'StorageSkewRisk' && logicalStorageBlockedByClient
                ? ['logicalStorage', 'client']
                : REQUIRED_LOG_OPERATIONS[entry.rule];
        const sharedPoolRule = entry.rule === 'SharedThroughputStarvation';
        const allPoolsInapplicable =
            sharedPoolRule && entry.status === 'notApplicable' && targetCount === entry.notApplicableCount;
        const missingRequestInputs =
            (entry.rule === 'UncontrolledIngestion' || sharedPoolRule) &&
            (inputCount === 0 || (sharedPoolRule && inputCount === entry.notApplicableCount));
        const metricReasons = metricSource.failures
            .filter((failure) => failure.rule === entry.rule && !CONFIGURATION_ONLY_RULES.includes(entry.rule))
            .map((failure) => failure.reason);
        const logReasons =
            operations && !allPoolsInapplicable
                ? (logSource.failures
                      ?.filter(
                          (failure) =>
                              operations.includes(failure.operation) ||
                              (missingRequestInputs &&
                                  (failure.operation === 'probeDataPlane' || failure.operation === 'probeDataPlane5M')),
                      )
                      .map((failure) => failure.reason) ??
                  (operations.includes('client') && !logSource.available && logSource.reason ? [logSource.reason] : []))
                : [];
        const unavailableReasons = [...new Set([...entry.unavailableReasons, ...metricReasons, ...logReasons])].sort();

        if (inputCount === 0 && targetCount === 0) {
            return { ...entry, status: 'notApplicable', unavailableReasons: [] };
        }
        if (unavailableReasons.length === 0) {
            if (uncertainTargetRules?.includes(entry.rule) || (targetCount !== undefined && targetCount > inputCount)) {
                return {
                    ...entry,
                    status: entry.evaluatedCount > 0 || entry.notApplicableCount > 0 ? 'partial' : 'insufficientData',
                };
            }
            return entry;
        }

        return {
            ...entry,
            status: entry.evaluatedCount > 0 || entry.notApplicableCount > 0 ? 'partial' : 'unavailable',
            unavailableReasons,
        };
    });
}
