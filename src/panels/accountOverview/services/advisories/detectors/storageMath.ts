/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import { type ContainerStorageInput, type StoragePartitionSeries } from '../core/types';

export { GIB } from '../../units';

export function hasSingleObservedStoragePartition(input: Pick<ContainerStorageInput, 'partitions'>): boolean {
    let observed = false;
    for (const partition of input.partitions) {
        if (partition.samples.some(({ bytes }) => Number.isFinite(bytes))) {
            if (observed) {
                return false;
            }
            observed = true;
        }
    }
    return observed;
}

/** A finite observation and an independent physical count are both required to establish single-partition storage. */
export function hasSingleStoragePartition(
    input: Pick<ContainerStorageInput, 'partitions' | 'physicalPartitionCount'>,
): boolean {
    return input.physicalPartitionCount === 1 && hasSingleObservedStoragePartition(input);
}

/** Latest (newest-timestamp) size in bytes of a partition's series, or undefined when it has no samples. Pure. */
export function latestBytes(series: StoragePartitionSeries): number | undefined {
    let latest: { timestamp: number; bytes: number } | undefined;
    for (const sample of series.samples) {
        if (!Number.isFinite(sample.bytes) || !Number.isFinite(sample.timestamp)) {
            continue;
        }
        if (latest === undefined || sample.timestamp >= latest.timestamp) {
            latest = sample;
        }
    }
    return latest?.bytes;
}

/**
 * Balance ratio (`min ÷ max`) of a set of physical-partition sizes: 1.0 is
 * perfectly balanced, values near 0 mean one partition dwarfs its siblings.
 * Returns `undefined` for fewer than two sizes or a non-positive max (nothing to
 * compare). Pure.
 */
export function balanceRatio(sizesBytes: readonly number[]): number | undefined {
    const clean = sizesBytes.filter((v) => Number.isFinite(v) && v >= 0);
    if (clean.length < DIAGNOSTIC_POLICY.storageSkew.minPartitions) {
        return undefined;
    }
    const max = Math.max(...clean);
    const min = Math.min(...clean);
    if (max <= 0) {
        return undefined;
    }
    return min / max;
}
