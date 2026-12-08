/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    createInitialTableFormState,
    type AccountSnapshot,
    type TableFormContext,
    type TableFormState,
} from '../../src/cassandra/core/index.js';
import values from './manual-values.json' assert { type: 'json' };

export type PreviewHost = 'portal' | 'explorer';
export type Workflow = 'create-keyspace' | 'create-table' | 'delete-keyspace' | 'delete-table';
/** Explorer sessions of the manual test doc (§0.2); the Portal is always ARM only. */
export type ExplorerSession = 'E' | 'E-RBAC' | 'E-CS' | 'E-SDK';

export const workflows: readonly Workflow[] = ['create-keyspace', 'create-table', 'delete-keyspace', 'delete-table'];
export const explorerSessions: readonly ExplorerSession[] = ['E', 'E-RBAC', 'E-CS', 'E-SDK'];

interface AccountFixture {
    id: string;
    label: string;
    capabilities?: string[];
    locationCount?: number;
    enableMultipleWriteLocations?: boolean;
    enableFreeTier?: boolean;
    totalThroughputLimit?: number;
    workloadType?: string;
}

export interface TableFixture {
    id: string;
    throughput?: number;
    autoscale?: number;
}

export interface KeyspaceFixture {
    id: string;
    throughput?: number;
    tables?: TableFixture[];
    /** How the resource was created; CQL-created names are folded to lower case. */
    createdBy?: string;
}

/** The values of one card run; a variant overrides any of them. */
export interface CardValues {
    workflow?: string;
    keyspaceMode?: string;
    keyspaceId?: string;
    keyspaceIdRepeat?: number;
    tableId?: string;
    tableIdRepeat?: number;
    /** Column definitions; the form's default when absent. */
    schema?: string;
    schemaByHost?: { explorer: string; portal: string };
    dedicated?: boolean;
    throughputMode?: string;
    throughputValue?: number;
    workloadType?: string;
    /** Opens Add Table as Data Explorer does from a keyspace node (the keyspace is preselected). */
    openFromKeyspace?: string;
    target?: { keyspaceId: string; tableId?: string };
    feedback?: string;
    expected?: string;
}

export interface Variant extends CardValues {
    label: string;
}

export interface Scenario extends CardValues {
    id: string;
    title: string;
    account: string;
    hosts: string;
    session?: string;
    expected: string;
    steps?: string;
    seed?: KeyspaceFixture[];
    failWrites?: boolean;
    proxyHang?: boolean;
    serviceDependent?: boolean;
    notSimulated?: string;
    variants?: Variant[];
}

export const fixtures: {
    source: string;
    notes: string;
    accounts: AccountFixture[];
    keyspaces: Record<string, KeyspaceFixture[]>;
    scenarios: Scenario[];
} = values;

export const choice = <const T extends string>(value: string, options: readonly T[]): T => {
    const selected = options.find((option) => option === value);
    if (selected === undefined) {
        throw new Error(`Invalid playground fixture value: ${value}. Expected ${options.join(', ')}.`);
    }
    return selected;
};

export const getScenario = (id: string): Scenario => {
    const scenario = fixtures.scenarios.find((candidate) => candidate.id === id);
    if (!scenario) {
        throw new Error(`Unknown playground scenario: ${id}`);
    }
    return scenario;
};

export const getAccountFixture = (id: string): AccountFixture => {
    const account = fixtures.accounts.find((candidate) => candidate.id === id);
    if (!account) {
        throw new Error(`Unknown playground account fixture: ${id}`);
    }
    return account;
};

/** The card's values with the selected variant applied (variant index -1 or no variants: the card itself). */
export const resolveCard = (scenario: Scenario, variantIndex: number): CardValues => {
    const variant = scenario.variants?.[variantIndex];
    return variant ? { ...scenario, ...variant, expected: variant.expected ?? scenario.expected } : scenario;
};

export const getWorkflow = (values: CardValues): Workflow => choice(values.workflow ?? 'create-keyspace', workflows);

export const getDefaultSession = (scenario: Scenario): ExplorerSession =>
    choice(scenario.session ?? 'E', explorerSessions);

export const createAccountSnapshot = (accountId: string, values: CardValues): AccountSnapshot => {
    const account = getAccountFixture(accountId);
    const capabilities = ['EnableCassandra', ...(account.capabilities ?? [])];
    return {
        apiKind: 'Cassandra',
        capabilities,
        capacityMode: capabilities.includes('EnableServerless') ? 'Serverless' : 'Provisioned',
        enableFreeTier: account.enableFreeTier ?? false,
        totalThroughputLimit: account.totalThroughputLimit,
        locationCount: account.locationCount ?? 1,
        readLocationCount: account.locationCount ?? 1,
        enableMultipleWriteLocations: account.enableMultipleWriteLocations ?? false,
        enableAnalyticalStorage: false,
        disableLocalAuth: false,
        workloadType: choice(values.workloadType ?? account.workloadType ?? 'None', [
            'None',
            'Production',
            'Learning',
            'Development/Testing',
        ]),
    };
};

export const getKeyspaceId = (values: CardValues): string =>
    (values.keyspaceId ?? '').repeat(values.keyspaceIdRepeat ?? 1);

export const getTableId = (values: CardValues): string => (values.tableId ?? '').repeat(values.tableIdRepeat ?? 1);

export const getSchema = (values: CardValues, previewHost: PreviewHost): string | undefined =>
    values.schemaByHost?.[previewHost] ?? values.schema;

/** The Add Table form state of a card: the form's defaults (context, account) with the card's values on top. */
export const createTableState = (
    values: CardValues,
    context: TableFormContext,
    previewHost: PreviewHost,
): TableFormState => {
    const initial = createInitialTableFormState(context, { initialKeyspaceId: values.openFromKeyspace });
    if (values.openFromKeyspace) {
        return { ...initial, tableId: getTableId(values) };
    }
    const isNew = (values.keyspaceMode ?? 'new') === 'new';
    const throughputMode = choice(values.throughputMode ?? initial.throughputMode, ['autoscale', 'manual']);
    return {
        ...initial,
        keyspaceMode: isNew ? 'new' : 'existing',
        newKeyspaceId: isNew ? getKeyspaceId(values) : '',
        selectedKeyspaceId: isNew ? '' : getKeyspaceId(values),
        tableId: getTableId(values),
        schemaText: getSchema(values, previewHost) ?? initial.schemaText,
        enableDedicatedThroughput: values.dedicated ?? false,
        throughputMode,
        throughputValue: values.throughputValue ?? initial.throughputValue,
    };
};
