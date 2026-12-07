/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Names and settings the Quick start form pre-fills (Data Explorer's "Launch quick start" sample for MongoDB): a new
 * database, `SampleCollection` sharded on `categoryId`, and dedicated autoscale throughput up to 1,000 RU/s.
 */
export const QuickstartDefaults = {
    databaseId: 'SampleDB',
    collectionId: 'SampleCollection',
    shardKey: 'categoryId',
    autoscaleMaxThroughput: 1000,
} as const;

/**
 * The Quick start database id: `SampleDB`, or the first free `SampleDB1`, `SampleDB2`, … (Data Explorer's suffix
 * format). An id is taken when an existing database has it, compared case-insensitively because MongoDB refuses
 * database names that differ only by case. Data Explorer's "any id starting with SampleDB" rule is not reproduced.
 */
export const nextSampleDatabaseId = (existingIds: readonly string[]): string => {
    const taken = new Set(existingIds.map((id) => id.toLowerCase()));
    const base = QuickstartDefaults.databaseId;
    if (!taken.has(base.toLowerCase())) {
        return base;
    }
    let suffix = 1;
    while (taken.has(`${base}${suffix}`.toLowerCase())) {
        suffix += 1;
    }
    return `${base}${suffix}`;
};
