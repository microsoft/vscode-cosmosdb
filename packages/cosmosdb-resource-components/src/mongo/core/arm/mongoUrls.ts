/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { accountPath, armSegment } from '../../../shared/core/arm/urls.js';
import { type AccountCoordinates } from '../../../shared/core/types/account.js';

export const mongoDatabasesPath = (account: AccountCoordinates): string => `${accountPath(account)}/mongodbDatabases`;

export const mongoDatabasePath = (account: AccountCoordinates, databaseId: string): string =>
    `${mongoDatabasesPath(account)}/${armSegment(databaseId)}`;

/** The ARM segment is `collections` (not `mongodbCollections`). */
export const mongoCollectionsPath = (account: AccountCoordinates, databaseId: string): string =>
    `${mongoDatabasePath(account, databaseId)}/collections`;

export const mongoCollectionPath = (account: AccountCoordinates, databaseId: string, collectionId: string): string =>
    `${mongoCollectionsPath(account, databaseId)}/${armSegment(collectionId)}`;
