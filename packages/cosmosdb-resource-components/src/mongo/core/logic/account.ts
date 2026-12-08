/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildAccountSnapshot, hasCapability, type ArmDatabaseAccount } from '../../../shared/core/logic/account.js';
import { CapabilityNames } from '../../../shared/core/logic/constants.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { ResourceOperationError } from '../../../shared/core/types/errors.js';

const MONGO_KINDS: readonly string[] = ['MongoDB', 'Parse'];

/**
 * Same rule and order as Data Explorer's `apiType()`: Cassandra and Gremlin win over Mongo, `EnableMongo` wins over
 * Tables, and without those capabilities the kinds `MongoDB` and `Parse` are Mongo. `VCoreMongo` is a different
 * product and is never Mongo here.
 */
export const isMongoAccount = (account: ArmDatabaseAccount): boolean => {
    const names = (account.properties?.capabilities ?? []).map(({ name }) => name);
    if (names.includes(CapabilityNames.EnableCassandra) || names.includes(CapabilityNames.EnableGremlin)) {
        return false;
    }
    if (names.includes(CapabilityNames.EnableMongo)) {
        return true;
    }
    if (names.includes(CapabilityNames.EnableTable)) {
        return false;
    }
    return !!account.kind && MONGO_KINDS.includes(account.kind);
};

export const toMongoAccountSnapshot = (account: ArmDatabaseAccount): AccountSnapshot => {
    if (!isMongoAccount(account)) {
        throw new ResourceOperationError(
            'NotMongoAccount',
            'The account is not an Azure Cosmos DB for MongoDB account.',
        );
    }
    return buildAccountSnapshot(account, 'Mongo');
};

/**
 * Data Explorer `isFixedCollectionWithSharedThroughputSupported`: the Sharding (Unsharded / Sharded) choice is shown
 * with the `enableFixedCollectionWithSharedThroughput` flag or on accounts with `EnableMongo` (server 3.6 and later).
 */
export const isShardingChoiceSupported = (
    account: AccountSnapshot,
    featureFlags?: { enableFixedCollectionWithSharedThroughput?: boolean },
): boolean =>
    !!featureFlags?.enableFixedCollectionWithSharedThroughput || hasCapability(account, CapabilityNames.EnableMongo);

/**
 * The "Create a Wildcard Index on all fields" checkbox: shown (and checked by default) with `EnableMongo` and without
 * `EnableMongo16MBDocumentSupport`.
 */
export const isWildcardIndexSupported = (account: AccountSnapshot): boolean =>
    hasCapability(account, CapabilityNames.EnableMongo) &&
    !hasCapability(account, CapabilityNames.EnableMongo16MBDocumentSupport);
