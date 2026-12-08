/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    createInitialContainerFormState,
    type AccountSnapshot,
    type ContainerFormContext,
    type ContainerFormState,
    type FullTextPolicy,
    type VectorEmbeddingEntry,
} from '../src/nosql/core/index.js';
import values from './manual-values.json' assert { type: 'json' };

export type PreviewHost = 'portal' | 'explorer';

interface AccountFixture {
    id: string;
    label: string;
    capabilities?: string[];
    locationCount?: number;
    enableMultipleWriteLocations?: boolean;
    enableFreeTier?: boolean;
    totalThroughputLimit?: number;
    enableAnalyticalStorage?: boolean;
    workloadType?: string;
    portalEnv?: string;
}

interface VectorFixture {
    path: string;
    dimensions: number;
    indexType: string;
    dataType?: string;
    distanceFunction?: string;
    quantizerType?: string;
    quantizationByteSize?: number;
    indexingSearchListSize?: number;
    vectorIndexShardKey?: string[];
}

export interface Scenario {
    id: string;
    title: string;
    account: string;
    databaseId: string;
    containerId: string;
    partitionKeyPaths: string[];
    expected: string;
    existing?: boolean;
    databaseIdLength?: number;
    containerIdLength?: number;
    throughputMode?: string;
    throughputValue?: number;
    uniqueKeys?: string[];
    dedicated?: boolean;
    acknowledged?: boolean;
    enableIndexing?: boolean;
    useHashV1?: boolean;
    analyticalStore?: boolean;
    vectorEntries?: VectorFixture[];
    fullTextPolicy?: FullTextPolicy;
    workloadType?: string;
    credentialKind?: string;
    isEmulator?: boolean;
    serviceDependent?: boolean;
    rejectContainerOnce?: boolean;
}

interface DatabaseFixture {
    id: string;
    autoscale?: number;
    containerCount?: number;
    containers?: { id: string; partitionKey: string[]; throughput?: number }[];
}

export const fixtures: {
    source: string;
    notes: string;
    accounts: AccountFixture[];
    databases: DatabaseFixture[];
    scenarios: Scenario[];
} = values;

export const choice = <const T extends string>(value: string, options: readonly T[]): T => {
    const selected = options.find((option) => option === value);
    if (selected === undefined) {
        throw new Error(`Invalid playground fixture value: ${value}. Expected ${options.join(', ')}.`);
    }
    return selected;
};

export const getAccountFixture = (id: string): AccountFixture => {
    const account = fixtures.accounts.find((candidate) => candidate.id === id);
    if (!account) {
        throw new Error(`Unknown playground account fixture: ${id}`);
    }
    return account;
};

export const createAccountSnapshot = (accountId: string, scenario: Scenario): AccountSnapshot => {
    const account = getAccountFixture(accountId);
    const capabilities = [...(account.capabilities ?? [])];
    return {
        apiKind: 'SQL',
        capabilities,
        capacityMode: capabilities.includes('EnableServerless') ? 'Serverless' : 'Provisioned',
        enableFreeTier: account.enableFreeTier ?? false,
        totalThroughputLimit: account.totalThroughputLimit,
        locationCount: account.locationCount ?? 1,
        readLocationCount: account.locationCount ?? 1,
        enableMultipleWriteLocations: account.enableMultipleWriteLocations ?? false,
        enableAnalyticalStorage: account.enableAnalyticalStorage ?? false,
        disableLocalAuth: false,
        workloadType: choice(scenario.workloadType ?? account.workloadType ?? 'None', [
            'None',
            'Production',
            'Learning',
            'Development/Testing',
        ]),
    };
};

export const getDatabaseId = (scenario: Scenario): string => scenario.databaseId.repeat(scenario.databaseIdLength ?? 1);

const createVectorEntry = (entry: VectorFixture): VectorEmbeddingEntry => ({
    ...entry,
    dataType: choice(entry.dataType ?? 'float32', ['float32', 'float16', 'uint8', 'int8']),
    distanceFunction: choice(entry.distanceFunction ?? 'euclidean', ['euclidean', 'cosine', 'dotproduct']),
    indexType: choice(entry.indexType, ['none', 'flat', 'quantizedFlat', 'diskANN']),
    quantizerType:
        entry.quantizerType !== undefined
            ? choice(entry.quantizerType, ['product', 'spherical'])
            : entry.indexType === 'diskANN' || entry.indexType === 'quantizedFlat'
              ? 'spherical'
              : undefined,
    indexingSearchListSize: entry.indexingSearchListSize ?? (entry.indexType === 'diskANN' ? 100 : undefined),
});

export const createScenarioState = (scenario: Scenario, context: ContainerFormContext): ContainerFormState => {
    const initial = createInitialContainerFormState(context);
    return {
        ...initial,
        databaseMode: scenario.existing ? 'existing' : 'new',
        newDatabaseId: scenario.existing ? '' : getDatabaseId(scenario),
        selectedDatabaseId: scenario.existing ? getDatabaseId(scenario) : '',
        containerId: scenario.containerId.repeat(scenario.containerIdLength ?? 1),
        partitionKeyPaths: [...scenario.partitionKeyPaths],
        throughputMode: choice(scenario.throughputMode ?? initial.throughputMode, ['autoscale', 'manual']),
        throughputValue: scenario.throughputValue ?? initial.throughputValue,
        enableDedicatedThroughput: scenario.dedicated ?? false,
        isCostAcknowledged: scenario.acknowledged ?? false,
        enableIndexing: scenario.enableIndexing ?? true,
        useHashV1: scenario.useHashV1 ?? false,
        enableAnalyticalStore: scenario.analyticalStore ?? false,
        uniqueKeys: [...(scenario.uniqueKeys ?? [])],
        vectorEntries: (scenario.vectorEntries ?? []).map(createVectorEntry),
        fullTextPolicy: structuredClone(scenario.fullTextPolicy ?? initial.fullTextPolicy),
    };
};
