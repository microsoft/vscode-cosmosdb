/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildAccountSnapshot, type ArmDatabaseAccount } from '../../../shared/core/logic/account.js';
import { CapabilityNames } from '../../../shared/core/logic/constants.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { ResourceOperationError } from '../../../shared/core/types/errors.js';

/**
 * Same rule and order as Data Explorer's `apiType()`: Cassandra, Gremlin and Mongo capabilities win over Table, and an
 * account is Tables only with the `EnableTable` capability (no account `kind` maps to Tables).
 */
export const isTablesAccount = (account: ArmDatabaseAccount): boolean => {
    const names = (account.properties?.capabilities ?? []).map(({ name }) => name);
    return (
        !names.includes(CapabilityNames.EnableCassandra) &&
        !names.includes(CapabilityNames.EnableGremlin) &&
        !names.includes(CapabilityNames.EnableMongo) &&
        names.includes(CapabilityNames.EnableTable)
    );
};

export const toTablesAccountSnapshot = (account: ArmDatabaseAccount): AccountSnapshot => {
    if (!isTablesAccount(account)) {
        throw new ResourceOperationError(
            'NotTablesAccount',
            'The account is not an Azure Cosmos DB for Table account.',
        );
    }
    return buildAccountSnapshot(account, 'Tables');
};
