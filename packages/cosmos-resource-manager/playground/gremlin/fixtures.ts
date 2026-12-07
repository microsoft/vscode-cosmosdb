/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    createInitialGraphFormState,
    type AccountSnapshot,
    type GraphFormContext,
    type GraphFormState,
} from '../../src/gremlin/core/index.js';
import values from './manual-values.json' assert { type: 'json' };

export type PreviewHost = 'portal' | 'explorer';
export type Workflow = 'create-database' | 'create-graph' | 'delete-database' | 'delete-graph';
/** Explorer sessions of the manual test cards (§0.1); the Portal is always ARM only. E-P behaves like E. */
export type ExplorerSession = 'E' | 'E-CS' | 'E-SDK' | 'E-SDK-RBAC';

export const workflows: readonly Workflow[] = ['create-database', 'create-graph', 'delete-database', 'delete-graph'];
export const explorerSessions: readonly ExplorerSession[] = ['E', 'E-CS', 'E-SDK', 'E-SDK-RBAC'];

export interface AccountFixture {
    id: string;
    label: string;
    capabilities?: string[];
    enableFreeTier?: boolean;
    totalThroughputLimit?: number;
    workloadType?: string;
}

export interface GraphFixture {
    id: string;
    throughput?: number;
    autoscale?: number;
}

export interface DatabaseFixture {
    id: string;
    throughput?: number;
    graphs?: GraphFixture[];
}

export interface DeleteTarget {
    databaseId: string;
    graphId?: string;
}

/** The values of one card column; columns are the variants of a card. */
export interface CardValues {
    hosts: string;
    account: string;
    session: string;
    workflow: string;
    /** The card's cells for this column, as written in the doc. */
    fields?: string[][];
    databaseMode?: string;
    databaseId?: string;
    graphId?: string;
    /** Repeats `graphId`, for the 256-character id of NG-16 S3. */
    graphIdRepeat?: number;
    /** The value the field shows: Data Explorer's `/` auto-prefix (K1) is already applied. */
    partitionKey?: string;
    enableIndexing?: boolean;
    dedicated?: boolean;
    throughputMode?: string;
    throughputValue?: number;
    costAcknowledged?: boolean;
    workloadType?: string;
    /** Opens New Graph as Data Explorer's database menu does (the database is preselected). */
    openFromDatabase?: string;
    /** Explorer's delete target (the tree node). */
    target?: DeleteTarget;
    /** What to pick in the Portal pane's pickers; none: the pickers start empty. */
    portalTarget?: DeleteTarget;
    confirmation?: string;
    portalConfirmation?: string;
    feedback?: string;
    /** Start without the account's pre-created data (§0.3); `seed` still applies. */
    emptyAccount?: boolean;
    seed?: DatabaseFixture[];
    failReads?: boolean;
    failWrites?: boolean;
    steps?: string;
    serviceDependent?: boolean;
    notSimulated?: string;
    mockNote?: string;
    expected: string;
}

export interface Variant extends CardValues {
    label: string;
}

export interface Scenario {
    id: string;
    title: string;
    section: string;
    group: string;
    account: string;
    hosts: string;
    expected: string;
    variants: Variant[];
}

export const fixtures: {
    source: string;
    notes: string;
    accounts: AccountFixture[];
    databases: Record<string, DatabaseFixture[] | undefined>;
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

export const resolveCard = (scenario: Scenario, variantIndex: number): Variant => {
    const variant = scenario.variants[variantIndex];
    if (!variant) {
        throw new Error(`Unknown variant ${variantIndex} of ${scenario.id}`);
    }
    return variant;
};

export const getWorkflow = (values: CardValues): Workflow => choice(values.workflow, workflows);

export const getSession = (values: CardValues): ExplorerSession => choice(values.session, explorerSessions);

/** The host a column opens in: its only host, else the one already selected. */
export const getPreviewHost = (values: CardValues, current: PreviewHost): PreviewHost =>
    values.hosts === 'both' ? current : choice(values.hosts, ['portal', 'explorer']);

export const isServerlessFixture = (accountId: string): boolean =>
    (getAccountFixture(accountId).capabilities ?? []).includes('EnableServerless');

/**
 * The snapshot the host passes. Data Explorer's connection-string sessions build a synthetic account that only has
 * `EnableGremlin` (K11): serverless, free tier, the throughput limit and the workload type are unknown.
 */
export const createAccountSnapshot = (
    accountId: string,
    values: Pick<CardValues, 'workloadType'>,
    previewHost: PreviewHost,
    session: ExplorerSession,
): AccountSnapshot => {
    const base = {
        apiKind: 'Gremlin' as const,
        locationCount: 1,
        readLocationCount: 1,
        enableMultipleWriteLocations: false,
        enableAnalyticalStorage: false,
        disableLocalAuth: false,
    };
    if (previewHost === 'explorer' && session === 'E-CS') {
        return {
            ...base,
            capabilities: ['EnableGremlin'],
            capacityMode: 'Provisioned',
            enableFreeTier: false,
            workloadType: 'None',
        };
    }
    const account = getAccountFixture(accountId);
    const capabilities = ['EnableGremlin', ...(account.capabilities ?? [])];
    return {
        ...base,
        capabilities,
        capacityMode: capabilities.includes('EnableServerless') ? 'Serverless' : 'Provisioned',
        enableFreeTier: account.enableFreeTier ?? false,
        totalThroughputLimit: account.totalThroughputLimit,
        workloadType: choice(values.workloadType ?? account.workloadType ?? 'None', [
            'None',
            'Production',
            'Learning',
            'Development/Testing',
        ]),
    };
};

export const getGraphId = (values: CardValues): string => (values.graphId ?? '').repeat(values.graphIdRepeat ?? 1);

/** The New Graph state of a column: the form's own defaults with the column's values on top. */
export const createGraphState = (values: CardValues, context: GraphFormContext): GraphFormState => {
    const initial = createInitialGraphFormState(context, { initialDatabaseId: values.openFromDatabase });
    const isNew = !values.openFromDatabase && values.databaseMode !== 'existing';
    return {
        ...initial,
        databaseMode: isNew ? 'new' : 'existing',
        newDatabaseId: isNew ? (values.databaseId ?? '') : '',
        selectedDatabaseId: isNew ? '' : (values.openFromDatabase ?? values.databaseId ?? ''),
        graphId: getGraphId(values),
        partitionKey: values.partitionKey ?? initial.partitionKey,
        enableIndexing: values.enableIndexing ?? initial.enableIndexing,
        enableDedicatedThroughput: values.dedicated ?? initial.enableDedicatedThroughput,
        throughputMode: choice(values.throughputMode ?? initial.throughputMode, ['autoscale', 'manual']),
        throughputValue: values.throughputValue ?? initial.throughputValue,
        isCostAcknowledged: values.costAcknowledged ?? initial.isCostAcknowledged,
    };
};

export const getDeleteTarget = (values: CardValues, previewHost: PreviewHost): DeleteTarget | undefined =>
    previewHost === 'portal' ? values.portalTarget : values.target;

export const getConfirmation = (values: CardValues, previewHost: PreviewHost): string | undefined =>
    previewHost === 'portal' ? (values.portalConfirmation ?? values.confirmation) : values.confirmation;
