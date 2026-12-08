/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { accountPath, armSegment } from '../../../shared/core/arm/urls.js';
import { type AccountCoordinates } from '../../../shared/core/types/account.js';

export const cassandraKeyspacesPath = (account: AccountCoordinates): string =>
    `${accountPath(account)}/cassandraKeyspaces`;

export const cassandraKeyspacePath = (account: AccountCoordinates, keyspaceId: string): string =>
    `${cassandraKeyspacesPath(account)}/${armSegment(keyspaceId)}`;

/** The ARM segment is `tables` (not `cassandraTables`). */
export const cassandraTablesPath = (account: AccountCoordinates, keyspaceId: string): string =>
    `${cassandraKeyspacePath(account, keyspaceId)}/tables`;

export const cassandraTablePath = (account: AccountCoordinates, keyspaceId: string, tableId: string): string =>
    `${cassandraTablesPath(account, keyspaceId)}/${armSegment(tableId)}`;
