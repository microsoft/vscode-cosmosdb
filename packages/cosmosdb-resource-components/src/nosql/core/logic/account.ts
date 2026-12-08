/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildAccountSnapshot, hasCapability, type ArmDatabaseAccount } from '../../../shared/core/logic/account.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { ResourceOperationError } from '../../../shared/core/types/errors.js';
import { CapabilityNames } from './constants.js';

export {
    getDefaultAutoscaleThroughput,
    hasCapability,
    hasThroughputCap,
    isServerlessAccount,
    isSynapseLinkEnabled,
} from '../../../shared/core/logic/account.js';
export type { ArmDatabaseAccount } from '../../../shared/core/logic/account.js';

const NON_SQL_CAPABILITIES: readonly string[] = [
    CapabilityNames.EnableCassandra,
    CapabilityNames.EnableGremlin,
    CapabilityNames.EnableMongo,
    CapabilityNames.EnableTable,
];
const NON_SQL_KINDS: readonly string[] = ['MongoDB', 'Parse', 'Postgres', 'VCoreMongo'];

/** Same rule as Data Explorer's `apiType()`: NoSQL unless a non-SQL capability or kind is present. */
export const isNoSqlAccount = (account: ArmDatabaseAccount): boolean => {
    const capabilities = account.properties?.capabilities ?? [];
    if (capabilities.some(({ name }) => NON_SQL_CAPABILITIES.includes(name))) {
        return false;
    }
    return !account.kind || !NON_SQL_KINDS.includes(account.kind);
};

export const toAccountSnapshot = (account: ArmDatabaseAccount): AccountSnapshot => {
    if (!isNoSqlAccount(account)) {
        throw new ResourceOperationError('NotNoSqlAccount', 'The account is not an Azure Cosmos DB for NoSQL account.');
    }
    return buildAccountSnapshot(account, 'SQL');
};

export const isVectorSearchEnabled = (account: AccountSnapshot): boolean =>
    hasCapability(account, CapabilityNames.EnableNoSQLVectorSearch);

export const isFullTextSearchPreviewFeaturesEnabled = (account: AccountSnapshot): boolean =>
    hasCapability(account, CapabilityNames.EnableNoSQLFullTextSearchPreviewFeatures);
