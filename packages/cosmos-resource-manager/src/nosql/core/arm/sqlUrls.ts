/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { accountPath, armSegment } from '../../../shared/core/arm/urls.js';
import { type AccountCoordinates } from '../../../shared/core/types/account.js';

export const sqlDatabasesPath = (account: AccountCoordinates): string => `${accountPath(account)}/sqlDatabases`;

export const sqlDatabasePath = (account: AccountCoordinates, databaseId: string): string =>
    `${sqlDatabasesPath(account)}/${armSegment(databaseId)}`;

export const sqlContainersPath = (account: AccountCoordinates, databaseId: string): string =>
    `${sqlDatabasePath(account, databaseId)}/containers`;

export const sqlContainerPath = (account: AccountCoordinates, databaseId: string, containerId: string): string =>
    `${sqlContainersPath(account, databaseId)}/${armSegment(containerId)}`;
