/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    applySdkThroughput,
    buildArmThroughputOptions,
    type ArmCreateUpdateOptions,
} from '../../../shared/core/requests/builders.js';
import { type SdkContainerRequest, type SdkDatabaseRequest } from '../../../shared/core/types/host.js';
import { type IndexingPolicy, type PartitionKey } from '../../../shared/core/types/resources.js';
import { type CreateGraphInput } from '../types/inputs.js';

/** ARM `GremlinGraphResource`, as Data Explorer fills it (no unique keys, TTLs or conflict resolution, K10). */
export interface ArmGremlinGraphResource {
    id: string;
    indexingPolicy?: IndexingPolicy;
    partitionKey?: PartitionKey;
}

export interface ArmGremlinGraphCreateUpdateParameters {
    properties: {
        resource: ArmGremlinGraphResource;
        options: ArmCreateUpdateOptions;
    };
}

/** Data Explorer `createGraph` (same keys, same order: `id`, `indexingPolicy`, `partitionKey`). */
export const buildArmCreateGraphBody = (input: CreateGraphInput): ArmGremlinGraphCreateUpdateParameters => ({
    properties: {
        resource: { id: input.graphId, indexingPolicy: input.indexingPolicy, partitionKey: input.partitionKey },
        options: buildArmThroughputOptions(input.throughput),
    },
});

/**
 * Data Explorer `createCollectionWithSDK` for a graph: the database is created if missing (without throughput), then
 * the graph. Unlike Data Explorer, the container body never carries `fullTextPolicy` (F5); unique keys, analytical
 * store and vector policies are not part of a Gremlin graph either.
 */
export const buildSdkCreateGraphBodies = (
    input: CreateGraphInput,
): { databaseBody: SdkDatabaseRequest; containerBody: SdkContainerRequest } => ({
    databaseBody: { id: input.database.id },
    containerBody: applySdkThroughput<SdkContainerRequest>(
        { id: input.graphId, partitionKey: input.partitionKey, indexingPolicy: input.indexingPolicy },
        input.throughput,
    ),
});
