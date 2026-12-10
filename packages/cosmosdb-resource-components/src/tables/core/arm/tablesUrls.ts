/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { accountPath, armSegment } from '../../../shared/core/arm/urls.js';
import { type AccountCoordinates } from '../../../shared/core/types/account.js';

/** `…/databaseAccounts/{account}/tables`. The ARM Table resource has no database segment. */
export const tablesPath = (account: AccountCoordinates): string => `${accountPath(account)}/tables`;

export const tablePath = (account: AccountCoordinates, tableId: string): string =>
    `${tablesPath(account)}/${armSegment(tableId)}`;
