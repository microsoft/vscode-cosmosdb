/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type PartitionKey } from '../types/resources.js';
import { MAX_PARTITION_KEY_PATHS, PARTITION_KEY_VERSION } from './constants.js';

export { applyPartitionKeyInput } from '../../../shared/core/logic/partitionKey.js';

export interface PartitionKeyDefaultsOptions {
    partitionKeyDefault?: boolean;
    partitionKeyDefault2?: boolean;
    isQuickstart?: boolean;
}

/** Data Explorer `getPartitionKey()` for NoSQL. */
export const getDefaultPartitionKey = (options: PartitionKeyDefaultsOptions = {}): string => {
    if (options.partitionKeyDefault) {
        return '/id';
    }
    if (options.partitionKeyDefault2) {
        return '/pk';
    }
    if (options.isQuickstart) {
        return '/categoryId';
    }
    return '';
};

export type PartitionKeyPathError =
    | 'validation.partitionKeyRequired'
    | 'validation.partitionKeyMustStartWithSlash'
    | 'validation.partitionKeyTooManyPaths';

export const getPartitionKeyPathErrors = (paths: string[]): Array<PartitionKeyPathError | undefined> =>
    paths.map((rawPath, index) => {
        const path = rawPath.trim();
        if (!path) {
            return 'validation.partitionKeyRequired';
        }
        if (!path.startsWith('/')) {
            return 'validation.partitionKeyMustStartWithSlash';
        }
        return index >= MAX_PARTITION_KEY_PATHS ? 'validation.partitionKeyTooManyPaths' : undefined;
    });

/**
 * Builds the partition key exactly as Data Explorer submits it: `MultiHash` when sub-partition keys exist,
 * `version: 2` unless the legacy (hash v1, 101-byte) scheme is selected. Hash v1 cannot be hierarchical.
 */
export const buildPartitionKey = (paths: string[], useHashV1: boolean): PartitionKey => {
    const trimmed = paths.map((path) => path.trim());
    const effective = useHashV1 ? trimmed.slice(0, 1) : trimmed;
    return {
        paths: effective,
        kind: effective.length > 1 ? 'MultiHash' : 'Hash',
        version: useHashV1 ? undefined : PARTITION_KEY_VERSION,
    };
};
