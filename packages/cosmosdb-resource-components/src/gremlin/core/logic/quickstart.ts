/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Names and settings the Quick start form pre-fills (Data Explorer's "Launch quick start" sample for Gremlin). The
 * names are fixed, as in Data Explorer: an existing `SampleDB` or `Persons` is reported by the submit-time existence
 * check rather than renamed.
 */
export const QuickstartDefaults = {
    databaseId: 'SampleDB',
    graphId: 'Persons',
    partitionKey: '/name',
    manualThroughput: 400,
} as const;
