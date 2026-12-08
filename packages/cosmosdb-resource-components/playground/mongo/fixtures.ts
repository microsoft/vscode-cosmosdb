/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AccountSnapshot } from '../../src/mongo/core/index.js';

export type PreviewHost = 'portal' | 'explorer';
export type Workflow = 'create-database' | 'create-collection' | 'delete-database' | 'delete-collection';
/** Data Explorer sessions (MWF §12); the Portal is always ARM only. */
export type ExplorerSession = 'E' | 'E-RBAC' | 'E-CS' | 'E-SDK';

export const workflows: readonly Workflow[] = [
    'create-database',
    'create-collection',
    'delete-database',
    'delete-collection',
];
export const explorerSessions: readonly ExplorerSession[] = ['E', 'E-RBAC', 'E-CS', 'E-SDK'];

export interface AccountPreset {
    id: string;
    label: string;
    kind?: string;
    capabilities: string[];
    enableFreeTier?: boolean;
    enableAnalyticalStorage?: boolean;
    totalThroughputLimit?: number;
}

/** Account shapes that change the New Collection form (plan §5.4). */
export const accountPresets: readonly AccountPreset[] = [
    { id: 'M1', label: 'Mongo 4.2 (EnableMongo), provisioned', capabilities: ['EnableMongo'] },
    { id: 'M2', label: 'Mongo 3.2 (kind MongoDB, no EnableMongo)', kind: 'MongoDB', capabilities: [] },
    {
        id: 'M3',
        label: 'EnableMongo16MBDocumentSupport (no wildcard checkbox)',
        capabilities: ['EnableMongo', 'EnableMongo16MBDocumentSupport'],
    },
    { id: 'M4', label: 'Serverless', capabilities: ['EnableMongo', 'EnableServerless'] },
    { id: 'M5', label: 'Free tier', capabilities: ['EnableMongo'], enableFreeTier: true },
    {
        id: 'M6',
        label: 'Synapse Link (analytical store)',
        capabilities: ['EnableMongo'],
        enableAnalyticalStorage: true,
    },
    { id: 'M7', label: 'Total throughput limit 5,000 RU/s', capabilities: ['EnableMongo'], totalThroughputLimit: 5000 },
];

export interface SeedCollection {
    id: string;
    throughput?: number;
    autoscale?: number;
}

export interface SeedDatabase {
    id: string;
    throughput?: number;
    collections: SeedCollection[];
}

/** Pre-created data in every account: one shared-throughput database and one database with a dedicated collection. */
export const seedDatabases: readonly SeedDatabase[] = [
    { id: 'shared_db', throughput: 400, collections: [{ id: 'events' }] },
    { id: 'store_db', collections: [{ id: 'orders', throughput: 400 }] },
];

export const choice = <const T extends string>(value: string, options: readonly T[]): T => {
    const selected = options.find((option) => option === value);
    if (selected === undefined) {
        throw new Error(`Invalid playground value: ${value}. Expected ${options.join(', ')}.`);
    }
    return selected;
};

export const getAccountPreset = (id: string): AccountPreset => {
    const preset = accountPresets.find((candidate) => candidate.id === id);
    if (!preset) {
        throw new Error(`Unknown playground account preset: ${id}`);
    }
    return preset;
};

export const createAccountSnapshot = (preset: AccountPreset): AccountSnapshot => ({
    apiKind: 'Mongo',
    capabilities: preset.capabilities,
    capacityMode: preset.capabilities.includes('EnableServerless') ? 'Serverless' : 'Provisioned',
    enableFreeTier: preset.enableFreeTier ?? false,
    totalThroughputLimit: preset.totalThroughputLimit,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: preset.enableAnalyticalStorage ?? false,
    disableLocalAuth: false,
    workloadType: 'None',
});
