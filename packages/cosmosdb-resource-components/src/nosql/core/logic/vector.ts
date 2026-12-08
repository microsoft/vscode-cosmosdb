/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type VectorEmbedding,
    type VectorEmbeddingPolicy,
    type VectorIndex,
    type VectorIndexType,
} from '../types/resources.js';
import { Vector } from './constants.js';

/** One row of the vector policy editor: the embedding plus its (optional) index settings. */
export interface VectorEmbeddingEntry extends VectorEmbedding {
    indexType: VectorIndexType | 'none';
    indexingSearchListSize?: number;
    quantizationByteSize?: number;
    quantizerType?: 'product' | 'spherical';
    vectorIndexShardKey?: string[];
}

export interface VectorEntryErrors {
    path?: 'vectorEmbeddingPolicies.pathEmptyError' | 'vectorEmbeddingPolicies.pathDuplicateError';
    dimensions?: 'vectorEmbeddingPolicies.dimensionRangeError' | 'vectorEmbeddingPolicies.dimensionFlatIndexError';
    quantizationByteSize?: 'vectorEmbeddingPolicies.quantizationByteSizeRangeError';
    indexingSearchListSize?: 'vectorEmbeddingPolicies.indexingSearchListSizeRangeError';
}

export const supportsQuantization = (indexType: VectorEmbeddingEntry['indexType'] | undefined): boolean =>
    indexType === 'quantizedFlat' || indexType === 'diskANN';

export const supportsQuantizationByteSize = (quantizerType: VectorEmbeddingEntry['quantizerType']): boolean =>
    quantizerType === 'product';

/** Defaults Data Explorer uses for "Add vector embedding". */
export const createDefaultVectorEntry = (): VectorEmbeddingEntry => ({
    path: '',
    dataType: 'float32',
    distanceFunction: 'euclidean',
    dimensions: 0,
    indexType: 'none',
});

/** Applies Data Explorer's side effects of changing the index type. */
export const setVectorEntryIndexType = (
    entry: VectorEmbeddingEntry,
    indexType: VectorEmbeddingEntry['indexType'],
): VectorEmbeddingEntry => {
    const quantizerType = supportsQuantization(indexType) ? entry.quantizerType || 'spherical' : undefined;
    return {
        ...entry,
        indexType,
        indexingSearchListSize: indexType === 'diskANN' ? 100 : undefined,
        quantizerType,
        quantizationByteSize: supportsQuantizationByteSize(quantizerType) ? entry.quantizationByteSize : undefined,
    };
};

export const setVectorEntryQuantizerType = (
    entry: VectorEmbeddingEntry,
    quantizerType: VectorEmbeddingEntry['quantizerType'],
): VectorEmbeddingEntry => ({
    ...entry,
    quantizerType,
    quantizationByteSize: supportsQuantizationByteSize(quantizerType) ? entry.quantizationByteSize : undefined,
});

export const getVectorEntryErrors = (entries: VectorEmbeddingEntry[]): VectorEntryErrors[] =>
    entries.map((entry, index) => {
        const errors: VectorEntryErrors = {};
        if (!entry.path) {
            errors.path = 'vectorEmbeddingPolicies.pathEmptyError';
        } else if (entries.some((other, otherIndex) => otherIndex !== index && other.path === entry.path)) {
            errors.path = 'vectorEmbeddingPolicies.pathDuplicateError';
        }
        if (entry.indexType === 'flat' && entry.dimensions > Vector.maxFlatIndexDimensions) {
            errors.dimensions = 'vectorEmbeddingPolicies.dimensionFlatIndexError';
        } else if (entry.dimensions <= 0 || entry.dimensions > Vector.maxDimensions) {
            errors.dimensions = 'vectorEmbeddingPolicies.dimensionRangeError';
        }
        const { quantizationByteSize, indexingSearchListSize } = entry;
        if (
            quantizationByteSize !== undefined &&
            (quantizationByteSize < Vector.quantizationByteSize.min ||
                quantizationByteSize > Vector.quantizationByteSize.max)
        ) {
            errors.quantizationByteSize = 'vectorEmbeddingPolicies.quantizationByteSizeRangeError';
        }
        if (
            indexingSearchListSize !== undefined &&
            (indexingSearchListSize < Vector.indexingSearchListSize.min ||
                indexingSearchListSize > Vector.indexingSearchListSize.max)
        ) {
            errors.indexingSearchListSize = 'vectorEmbeddingPolicies.indexingSearchListSizeRangeError';
        }
        return errors;
    });

/** Data Explorer parity: only path and dimension errors block submission. */
export const isVectorPolicyValid = (entries: VectorEmbeddingEntry[]): boolean =>
    getVectorEntryErrors(entries).every((errors) => !errors.path && !errors.dimensions);

export const buildVectorPolicy = (
    entries: VectorEmbeddingEntry[],
): { vectorEmbeddingPolicy: VectorEmbeddingPolicy; vectorIndexes: VectorIndex[] } => ({
    vectorEmbeddingPolicy: {
        vectorEmbeddings: entries.map(({ path, dataType, dimensions, distanceFunction }) => ({
            path,
            dataType,
            dimensions,
            distanceFunction,
        })),
    },
    vectorIndexes: entries
        .filter((entry): entry is VectorEmbeddingEntry & { indexType: VectorIndexType } => entry.indexType !== 'none')
        .map((entry) => ({
            path: entry.path,
            type: entry.indexType,
            indexingSearchListSize: entry.indexingSearchListSize,
            quantizationByteSize: entry.quantizationByteSize,
            vectorIndexShardKey: entry.vectorIndexShardKey,
            ...(supportsQuantization(entry.indexType) && entry.quantizerType
                ? { quantizerType: entry.quantizerType }
                : {}),
        })),
});
