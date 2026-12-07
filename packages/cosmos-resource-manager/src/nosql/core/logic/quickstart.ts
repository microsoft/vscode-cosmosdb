/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Names the Quick start form pre-fills (Data Explorer's "Launch quick start" sample). */
export const QuickstartDefaults = {
    databaseId: 'SampleDB',
    containerId: 'SampleContainer',
} as const;

/**
 * The Quick start database name: `SampleDB`, or the first `SampleDB-<n>` (n ≥ 2) that does not collide
 * (case-insensitively) with an existing database.
 */
export const getQuickstartDatabaseId = (existingIds: readonly string[]): string => {
    const taken = new Set(existingIds.map((id) => id.toLowerCase()));
    const base = QuickstartDefaults.databaseId;
    if (!taken.has(base.toLowerCase())) {
        return base;
    }
    let suffix = 2;
    while (taken.has(`${base}-${suffix}`.toLowerCase())) {
        suffix += 1;
    }
    return `${base}-${suffix}`;
};
