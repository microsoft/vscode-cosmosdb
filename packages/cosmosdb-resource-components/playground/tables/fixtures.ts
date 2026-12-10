/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AccountSnapshot, type TableFormContext, type TableFormState } from '../../src/tables/core/index.js';
import { createInitialTableFormState } from '../../src/tables/core/index.js';

export type PreviewHost = 'portal' | 'explorer';
/** Data Explorer sessions (TWF §12): Entra ID (ARM writes, SDK reads), connection string, `enableSDKoperations`. */
export type ExplorerSession = 'E' | 'E-CS' | 'E-SDK' | 'E-SDK-RBAC';
export type Workflow = 'create-table' | 'delete-table';

export const explorerSessions: readonly ExplorerSession[] = ['E', 'E-CS', 'E-SDK', 'E-SDK-RBAC'];
export const workflows: readonly Workflow[] = ['create-table', 'delete-table'];

export interface MockOfferSeed {
    throughput?: number;
    autoscale?: number;
}

export interface AccountFixture {
    id: string;
    label: string;
    snapshot: Partial<AccountSnapshot>;
    /** Absent: a brand-new account without `TablesDB`. `offer` makes `TablesDB` shared. */
    tablesDb?: { offer?: MockOfferSeed };
    tables: Array<{ id: string; offer?: MockOfferSeed }>;
}

export interface Preset {
    /** The manual case number in the plan (§14.1). */
    id: string;
    title: string;
    account: string;
    host: PreviewHost | 'both';
    session: ExplorerSession;
    workflow: Workflow;
    state?: Partial<TableFormState>;
    /** Delete Table: the table (Explorer passes it; the Portal picks it) and the typed confirmation. */
    tableId?: string;
    confirmation?: string;
    /** Portal only: wire the host's optional `tablesDb.readOffer` hook (T13). */
    readOfferHook?: boolean;
    failReads?: boolean;
    failWrites?: boolean;
    keyBasedWritesBlocked?: boolean;
    expected: string;
    /** The outcome depends on the live service; the mock's answer is an assumption. */
    serviceDependent?: boolean;
}

const base: AccountSnapshot = {
    apiKind: 'Tables',
    capabilities: ['EnableTable'],
    enableFreeTier: false,
    locationCount: 2,
    readLocationCount: 2,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'Learning',
};

export const accounts: AccountFixture[] = [
    { id: 'T1', label: 'Provisioned, new account (no TablesDB yet)', snapshot: {}, tables: [] },
    {
        id: 'T2',
        label: 'Provisioned, TablesDB not shared, two tables',
        snapshot: {},
        tablesDb: {},
        tables: [
            { id: 'orders', offer: { throughput: 400 } },
            { id: 'customers', offer: { autoscale: 1000 } },
        ],
    },
    {
        id: 'T3',
        label: 'Shared-throughput TablesDB (400 RU/s), one table',
        snapshot: {},
        tablesDb: { offer: { throughput: 400 } },
        tables: [{ id: 'shared1' }],
    },
    {
        id: 'T4',
        label: 'Serverless',
        snapshot: { capabilities: ['EnableTable', 'EnableServerless'], capacityMode: 'Serverless' },
        tablesDb: {},
        tables: [{ id: 'events' }],
    },
    {
        id: 'T5',
        label: 'Free tier, shared TablesDB (1000 RU/s)',
        snapshot: { enableFreeTier: true },
        tablesDb: { offer: { throughput: 1000 } },
        tables: [{ id: 'ft1' }],
    },
    {
        id: 'T6',
        label: 'Total throughput limit 4000 RU/s, 2 regions, one 1000 RU/s table',
        snapshot: { totalThroughputLimit: 4000 },
        tablesDb: {},
        tables: [{ id: 'big', offer: { throughput: 1000 } }],
    },
    {
        id: 'T7',
        label: 'Provisioned, TablesDB not shared, one table',
        snapshot: {},
        tablesDb: {},
        tables: [{ id: 'last1', offer: { throughput: 400 } }],
    },
];

export const presets: Preset[] = [
    {
        id: '1',
        title: 'First table on a new account, autoscale 1000',
        account: 'T1',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1' },
        expected:
            'Created; Explorer creates TablesDB implicitly (ARM) or with createIfNotExists (SDK); no database field.',
    },
    {
        id: '3',
        title: 'Existing non-shared TablesDB, manual 400',
        account: 'T2',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1', throughputMode: 'manual', throughputValue: 400 },
        expected: 'Throughput field shown; the table gets its own 400 RU/s.',
    },
    {
        id: '4',
        title: 'Shared TablesDB: dedicated unchecked',
        account: 'T3',
        host: 'explorer',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1' },
        expected: 'Dedicated-throughput checkbox, no throughput field; the ARM body has options {}.',
    },
    {
        id: '4P',
        title: 'Shared TablesDB in the Portal, without and with the readOffer hook (T13)',
        account: 'T3',
        host: 'portal',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1' },
        expected:
            'Without the hook the Portal cannot see the shared offer: no checkbox, throughput shown (I11). Turn the hook on to see the checkbox.',
    },
    {
        id: '5',
        title: 'Throughput 10,100 RU/s (manual)',
        account: 'T2',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1', throughputMode: 'manual', throughputValue: 10100 },
        expected:
            '"Unsharded collections support up to 10,000 RUs" under the input and, after OK, in the banner (K1, T3).',
    },
    {
        id: '6S',
        title: 'Serverless account',
        account: 'T4',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1' },
        expected: 'No throughput UI and no dedicated checkbox; options {} (T17).',
    },
    {
        id: '6C',
        title: 'Total throughput limit exceeded',
        account: 'T6',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 't1', throughputMode: 'autoscale', throughputValue: 4000 },
        expected: 'Cap error under the throughput input and OK disabled.',
    },
    {
        id: '7',
        title: 'Table id with surrounding spaces',
        account: 'T2',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: '  spaced  ' },
        expected: 'The table is created as "spaced" (trimmed, K2).',
    },
    {
        id: '8',
        title: 'Free tier, shared TablesDB, indexing Off',
        account: 'T5',
        host: 'explorer',
        session: 'E-CS',
        workflow: 'create-table',
        state: { tableId: 't1', enableIndexing: false },
        expected: 'Indexing radio shown; the SDK body carries the off policy (on ARM it would have no effect, K6).',
    },
    {
        id: '11',
        title: 'Connection string: New Table over the SDK',
        account: 'T2',
        host: 'explorer',
        session: 'E-CS',
        workflow: 'create-table',
        state: { tableId: 't1' },
        expected: "createIfNotExists(TablesDB) then containers.create with /'$pk' Hash v2 and no fullTextPolicy (F4).",
    },
    {
        id: '13',
        title: 'enableSDKoperations with data-plane RBAC: Entra token attempted (T16)',
        account: 'T2',
        host: 'explorer',
        session: 'E-SDK-RBAC',
        workflow: 'create-table',
        state: { tableId: 't1' },
        expected: "No up-front refusal: the SDK call is made and the service's answer is shown.",
        serviceDependent: true,
    },
    {
        id: '14',
        title: 'Duplicate table',
        account: 'T2',
        host: 'both',
        session: 'E',
        workflow: 'create-table',
        state: { tableId: 'orders' },
        expected:
            '"Create table failed: table with id orders already exists" (Explorer: data-plane read; Portal: GET).',
    },
    {
        id: '15',
        title: 'ARM write allowed, data-plane read denied (Explorer)',
        account: 'T2',
        host: 'explorer',
        session: 'E',
        workflow: 'create-table',
        failReads: true,
        expected: "The form's load error with Reload (I9).",
    },
    {
        id: '16',
        title: 'Delete Table with spaces in the confirmation',
        account: 'T2',
        host: 'both',
        session: 'E',
        workflow: 'delete-table',
        tableId: 'orders',
        confirmation: ' orders ',
        expected: 'Deleted; no feedback box (two tables).',
    },
    {
        id: '16F',
        title: 'Delete the last table of a non-shared TablesDB',
        account: 'T7',
        host: 'both',
        session: 'E',
        workflow: 'delete-table',
        tableId: 'last1',
        confirmation: 'last1',
        expected: 'The feedback box is shown.',
    },
    {
        id: '18',
        title: 'Key-based metadata writes disabled, connection string',
        account: 'T2',
        host: 'explorer',
        session: 'E-CS',
        workflow: 'create-table',
        state: { tableId: 't1' },
        keyBasedWritesBlocked: true,
        expected: 'The mapped message: key-based metadata writes are disabled; sign in with Entra ID (T18).',
        serviceDependent: true,
    },
];

export const getAccountFixture = (id: string): AccountFixture => accounts.find((item) => item.id === id) ?? accounts[0];

export const getPreset = (id: string): Preset => presets.find((item) => item.id === id) ?? presets[0];

export const createAccountSnapshot = (id: string): AccountSnapshot => {
    const fixture = getAccountFixture(id);
    return { ...base, ...fixture.snapshot };
};

/** The preset's form state on top of Data Explorer's initial state. */
export const createTableState = (preset: Preset, context: TableFormContext): TableFormState => ({
    ...createInitialTableFormState(context),
    ...preset.state,
});

export const choice = <T extends string>(value: string, allowed: readonly T[]): T =>
    (allowed as readonly string[]).includes(value) ? (value as T) : allowed[0];
