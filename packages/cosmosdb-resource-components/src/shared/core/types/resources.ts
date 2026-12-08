/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Resource shapes shared by every entry. */

export interface PartitionKey {
    paths: string[];
    kind: 'Hash' | 'MultiHash';
    /** `2` for large partition keys (default); `undefined` selects the legacy hash v1 scheme. */
    version?: number;
}

export interface IndexingPolicy {
    automatic: boolean;
    indexingMode: 'consistent' | 'lazy' | 'none';
    includedPaths: IndexingPath[];
    excludedPaths: IndexingPath[];
    compositeIndexes?: unknown[];
    spatialIndexes?: unknown[];
    vectorIndexes?: VectorIndex[];
    fullTextIndexes?: FullTextIndex[];
}

export interface IndexingPath {
    path: string;
    indexes?: Array<{ kind: string; dataType: string; precision: number }>;
}

export type VectorIndexType = 'flat' | 'diskANN' | 'quantizedFlat';

export interface VectorIndex {
    path: string;
    type: VectorIndexType;
    vectorIndexShardKey?: string[];
    indexingSearchListSize?: number;
    quantizationByteSize?: number;
    quantizerType?: 'product' | 'spherical';
}

export interface FullTextIndex {
    path: string;
}

/** Normalised throughput of a database or container, whichever API (ARM or SDK) produced it. */
export interface Offer {
    id: string;
    autoscaleMaxThroughput?: number;
    manualThroughput?: number;
    minimumThroughput?: number;
    offerReplacePending: boolean;
}

/** A database (NoSQL) or keyspace (Cassandra). */
export interface DatabaseInfo {
    id: string;
    /** Present when the database has shared (database-level) throughput. */
    offer?: Offer;
}

/** A container (NoSQL) or table (Cassandra). */
export interface ContainerInfo {
    id: string;
    databaseId: string;
    /** NoSQL containers only. */
    partitionKey?: PartitionKey;
    /** Present when the container has dedicated throughput. */
    offer?: Offer;
}
