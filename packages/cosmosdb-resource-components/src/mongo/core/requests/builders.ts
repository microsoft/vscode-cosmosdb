/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getThroughputValue } from '../../../shared/core/logic/throughput.js';
import { buildArmThroughputOptions, type ArmCreateUpdateOptions } from '../../../shared/core/requests/builders.js';
import { MONGO_WILDCARD_INDEXES } from '../logic/constants.js';
import { type MongoProxyCreateCollectionRequest } from '../types/host.js';
import { type CreateCollectionInput } from '../types/inputs.js';

export interface ArmMongoIndex {
    key: { keys: string[] };
    options?: { expireAfterSeconds?: number; unique?: boolean };
}

/** ARM `MongoDBCollectionResource`, as Data Explorer fills it. */
export interface ArmMongoCollectionResource {
    id: string;
    analyticalStorageTtl?: number;
    shardKey?: Record<string, 'Hash'>;
    indexes?: ArmMongoIndex[];
}

export interface ArmMongoCollectionCreateUpdateParameters {
    properties: {
        resource: ArmMongoCollectionResource;
        options: ArmCreateUpdateOptions;
    };
}

/** Data Explorer `createMongoCollection` (same keys, same order, same omissions). */
export const buildArmCreateCollectionBody = (
    input: CreateCollectionInput,
): ArmMongoCollectionCreateUpdateParameters => {
    const resource: ArmMongoCollectionResource = { id: input.collectionId };
    if (input.analyticalStorageTtl) {
        resource.analyticalStorageTtl = input.analyticalStorageTtl;
    }
    if (input.shardKey) {
        resource.shardKey = { [input.shardKey]: 'Hash' };
    }
    if (input.wildcardIndex) {
        resource.indexes = MONGO_WILDCARD_INDEXES.map((index) => ({ key: { keys: [...index.key.keys] } }));
    }
    return { properties: { resource, options: buildArmThroughputOptions(input.throughput) } };
};

/**
 * The semantic part of Data Explorer's `createMongoCollectionWithProxy` body. The wildcard index and the analytical
 * store are not part of it (kept for parity, K3).
 */
export const buildMongoProxyCreateCollectionRequest = (
    input: CreateCollectionInput,
): MongoProxyCreateCollectionRequest => {
    const request: MongoProxyCreateCollectionRequest = {
        databaseID: input.database.id,
        collectionID: input.collectionId,
        isAutoscale: input.throughput?.mode === 'autoscale',
        hasSharedThroughput: input.hasSharedThroughput,
        createDatabase: input.database.isNew,
        isSharded: !!input.shardKey,
    };
    if (input.shardKey) {
        request.partitionKey = input.shardKey;
    }
    if (input.throughput) {
        request.offerThroughput = getThroughputValue(input.throughput);
    }
    return request;
};
