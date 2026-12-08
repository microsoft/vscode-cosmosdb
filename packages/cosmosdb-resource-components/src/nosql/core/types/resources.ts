/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Resource shapes sent to and returned from Cosmos DB (ARM `properties.resource` and SDK request bodies).
 * Mirrors the subset of Data Explorer's `Contracts/DataModels` used by the NoSQL create workflows.
 */

export type {
    ContainerInfo,
    DatabaseInfo,
    FullTextIndex,
    IndexingPath,
    IndexingPolicy,
    Offer,
    PartitionKey,
    VectorIndex,
    VectorIndexType,
} from '../../../shared/core/types/resources.js';

export interface VectorEmbedding {
    dataType: 'float32' | 'uint8' | 'int8' | 'float16';
    dimensions: number;
    distanceFunction: 'euclidean' | 'cosine' | 'dotproduct';
    path: string;
}

export interface VectorEmbeddingPolicy {
    vectorEmbeddings: VectorEmbedding[];
}

export interface FullTextAnalysisSpec {
    language?: string;
    stopWordListKind?: string;
    addStopWords?: string[];
    removeStopWords?: string[];
    tokenizer?: string;
    filters?: string[];
    [key: string]: unknown;
}

export interface FullTextPath extends FullTextAnalysisSpec {
    path: string;
}

export interface FullTextPolicy {
    defaultLanguage?: string;
    package?: string;
    defaultSpec?: FullTextAnalysisSpec;
    fullTextPaths: FullTextPath[];
    [key: string]: unknown;
}

export interface UniqueKey {
    paths: string[];
}

export interface UniqueKeyPolicy {
    uniqueKeys: UniqueKey[];
}
