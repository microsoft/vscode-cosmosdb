/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Names the Quick start form pre-fills (Data Explorer's "Launch quick start" sample for Cassandra). */
export const QuickstartDefaults = {
    keyspaceId: 'SampleKeyspace',
    tableId: 'SampleTable',
} as const;

/**
 * The Quick start keyspace name: `SampleKeyspace`, or the first `SampleKeyspace_<n>` (n ≥ 2) that does not collide
 * (case-insensitively) with an existing keyspace. An underscore keeps the name a valid unquoted CQL identifier.
 */
export const getQuickstartKeyspaceId = (existingIds: readonly string[]): string => {
    const taken = new Set(existingIds.map((id) => id.toLowerCase()));
    const base = QuickstartDefaults.keyspaceId;
    if (!taken.has(base.toLowerCase())) {
        return base;
    }
    let suffix = 2;
    while (taken.has(`${base}_${suffix}`.toLowerCase())) {
        suffix += 1;
    }
    return `${base}_${suffix}`;
};
