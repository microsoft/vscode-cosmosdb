/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../../shared/core/logic/throughput.js';
import { type PartitionKey } from '../../../shared/core/types/resources.js';
import {
    type FullTextPolicy,
    type IndexingPolicy,
    type UniqueKeyPolicy,
    type VectorEmbeddingPolicy,
} from './resources.js';

export type {
    CreateDatabaseInput,
    DeleteContainerInput,
    DeleteDatabaseInput,
} from '../../../shared/core/types/inputs.js';

export interface ContainerSpec {
    containerId: string;
    partitionKey?: PartitionKey;
    indexingPolicy?: IndexingPolicy;
    uniqueKeyPolicy?: UniqueKeyPolicy;
    analyticalStorageTtl?: number;
    vectorEmbeddingPolicy?: VectorEmbeddingPolicy;
    fullTextPolicy?: FullTextPolicy;
    /** Dedicated container throughput. Omit to use the database's shared throughput, or for serverless accounts. */
    throughput?: ThroughputSetting;
}

export interface CreateContainerInput extends ContainerSpec {
    database: {
        id: string;
        /** Create the database first (without throughput), then the container. */
        isNew: boolean;
    };
}
