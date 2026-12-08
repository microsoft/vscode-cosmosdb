/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildAccountSnapshot, type ArmDatabaseAccount } from '../../../shared/core/logic/account.js';
import { CapabilityNames } from '../../../shared/core/logic/constants.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { ResourceOperationError } from '../../../shared/core/types/errors.js';

/**
 * Data Explorer's `apiType()` rule and order (Cassandra wins over Gremlin; Gremlin only with the `EnableGremlin`
 * capability, no account `kind` maps to Gremlin), except that an account that also has `EnableTable` is refused (F6 of
 * the Tables plan), so no two entries claim the same account.
 */
export const isGremlinAccount = (account: ArmDatabaseAccount): boolean => {
    const names = (account.properties?.capabilities ?? []).map(({ name }) => name);
    return (
        !names.includes(CapabilityNames.EnableCassandra) &&
        !names.includes(CapabilityNames.EnableTable) &&
        names.includes(CapabilityNames.EnableGremlin)
    );
};

export const toGremlinAccountSnapshot = (account: ArmDatabaseAccount): AccountSnapshot => {
    if (!isGremlinAccount(account)) {
        throw new ResourceOperationError(
            'NotGremlinAccount',
            'The account is not an Azure Cosmos DB for Apache Gremlin account.',
        );
    }
    return buildAccountSnapshot(account, 'Gremlin');
};
