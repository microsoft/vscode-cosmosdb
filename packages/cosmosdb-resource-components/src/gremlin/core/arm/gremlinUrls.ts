/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { accountPath, armSegment } from '../../../shared/core/arm/urls.js';
import { type AccountCoordinates } from '../../../shared/core/types/account.js';

export const gremlinDatabasesPath = (account: AccountCoordinates): string => `${accountPath(account)}/gremlinDatabases`;

export const gremlinDatabasePath = (account: AccountCoordinates, databaseId: string): string =>
    `${gremlinDatabasesPath(account)}/${armSegment(databaseId)}`;

/** The ARM segment is `graphs`. */
export const gremlinGraphsPath = (account: AccountCoordinates, databaseId: string): string =>
    `${gremlinDatabasePath(account, databaseId)}/graphs`;

export const gremlinGraphPath = (account: AccountCoordinates, databaseId: string, graphId: string): string =>
    `${gremlinGraphsPath(account, databaseId)}/${armSegment(graphId)}`;
