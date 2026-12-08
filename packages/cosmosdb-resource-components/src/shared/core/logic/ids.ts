/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Data Explorer `ValidCosmosDbIdInputPattern`.
// eslint-disable-next-line no-useless-escape
export const VALID_COSMOS_DB_ID_INPUT_PATTERN = /[^\/?#\\]*[^\/?# \\]/;
const VALID_COSMOS_DB_ID_REGEX = new RegExp(`^(?:${VALID_COSMOS_DB_ID_INPUT_PATTERN.source})$`);

export const isValidCosmosDbResourceId = (id: string): boolean => !!id && VALID_COSMOS_DB_ID_REGEX.test(id);
