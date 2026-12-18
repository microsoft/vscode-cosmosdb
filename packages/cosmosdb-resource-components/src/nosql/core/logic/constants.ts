/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export * from '../../../shared/core/logic/constants.js';

/** Data Explorer's `BackendDefaults.maxNumMultiHashPartition`: sub-partition keys beyond the first path. */
export const MAX_SUB_PARTITION_KEYS = 2;
export const MAX_PARTITION_KEY_PATHS = MAX_SUB_PARTITION_KEYS + 1;
export { PARTITION_KEY_VERSION } from '../../../shared/core/logic/partitionKey.js';

export const Vector = {
    maxDimensions: 4096,
    maxFlatIndexDimensions: 505,
    quantizationByteSize: { min: 1, max: 512 },
    indexingSearchListSize: { min: 25, max: 500 },
    dataTypes: ['float32', 'uint8', 'int8', 'float16'],
    distanceFunctions: ['euclidean', 'cosine', 'dotproduct'],
    indexTypes: ['none', 'flat', 'diskANN', 'quantizedFlat'],
    quantizerTypes: ['spherical', 'product'],
} as const;
