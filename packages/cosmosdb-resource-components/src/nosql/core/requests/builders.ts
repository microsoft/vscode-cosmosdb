/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    applySdkThroughput,
    buildArmThroughputOptions,
    type ArmCreateUpdateOptions,
    type ArmDatabaseCreateUpdateParameters,
} from '../../../shared/core/requests/builders.js';
import { type SdkContainerRequest, type SdkDatabaseRequest } from '../types/host.js';
import { type ContainerSpec, type CreateContainerInput } from '../types/inputs.js';

export {
    buildArmCreateDatabaseBody,
    buildArmThroughputOptions,
    buildSdkCreateDatabaseBody,
} from '../../../shared/core/requests/builders.js';
export type {
    ArmCreateUpdateOptions,
    ArmDatabaseCreateUpdateParameters,
} from '../../../shared/core/requests/builders.js';

export type ArmSqlDatabaseCreateUpdateParameters = ArmDatabaseCreateUpdateParameters;

export interface ArmSqlContainerResource {
    id: string;
    analyticalStorageTtl?: number;
    indexingPolicy?: unknown;
    partitionKey?: unknown;
    uniqueKeyPolicy?: unknown;
    vectorEmbeddingPolicy?: unknown;
    fullTextPolicy?: unknown;
}

export interface ArmSqlContainerCreateUpdateParameters {
    properties: {
        resource: ArmSqlContainerResource;
        options: ArmCreateUpdateOptions;
    };
}

/** Data Explorer `createSqlContainer`: only truthy fields are copied into the resource (so a `0` TTL is omitted). */
export const buildArmCreateContainerBody = (spec: ContainerSpec): ArmSqlContainerCreateUpdateParameters => {
    const resource: ArmSqlContainerResource = { id: spec.containerId };
    if (spec.analyticalStorageTtl) {
        resource.analyticalStorageTtl = spec.analyticalStorageTtl;
    }
    if (spec.indexingPolicy) {
        resource.indexingPolicy = spec.indexingPolicy;
    }
    if (spec.partitionKey) {
        resource.partitionKey = spec.partitionKey;
    }
    if (spec.uniqueKeyPolicy) {
        resource.uniqueKeyPolicy = spec.uniqueKeyPolicy;
    }
    if (spec.vectorEmbeddingPolicy) {
        resource.vectorEmbeddingPolicy = spec.vectorEmbeddingPolicy;
    }
    if (spec.fullTextPolicy) {
        resource.fullTextPolicy = spec.fullTextPolicy;
    }
    return { properties: { resource, options: buildArmThroughputOptions(spec.throughput) } };
};

/** Data Explorer `createCollectionWithSDK`: the database is created if missing (without throughput), then the container. */
export const buildSdkCreateContainerBodies = (
    input: CreateContainerInput,
): { databaseBody: SdkDatabaseRequest; containerBody: SdkContainerRequest } => ({
    databaseBody: { id: input.database.id },
    containerBody: applySdkThroughput<SdkContainerRequest>(
        {
            id: input.containerId,
            partitionKey: input.partitionKey || undefined,
            indexingPolicy: input.indexingPolicy || undefined,
            uniqueKeyPolicy: input.uniqueKeyPolicy || undefined,
            analyticalStorageTtl: input.analyticalStorageTtl,
            vectorEmbeddingPolicy: input.vectorEmbeddingPolicy,
            fullTextPolicy: input.fullTextPolicy,
        },
        input.throughput,
    ),
});
