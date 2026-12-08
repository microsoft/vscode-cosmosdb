/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const HOURS_IN_A_MONTH = 730;

/**
 * Longest delete-feedback text, in UTF-16 code units (`string.length`, the unit native `maxLength` counts). The same
 * default for every host; the field stops input at the limit and the hook clamps programmatic input.
 */
export const DELETE_FEEDBACK_MAX_LENGTH = 1000;

export const CollectionCreation = {
    MaxRUPerPartition: 10000,
    DefaultCollectionRUs400: 400,
    DefaultCollectionRUs100K: 100000,
} as const;

export const FreeTierLimits = {
    RU: 1000,
    Storage: 25,
} as const;

export const AutoPilot = {
    throughput1K: 1000,
    throughput4K: 4000,
    throughput5K: 5000,
    throughput10K: 10000,
    incrementStep: 1000,
} as const;

export const ManualThroughput = {
    min: CollectionCreation.DefaultCollectionRUs400,
    step: 100,
} as const;

export const CapabilityNames = {
    EnableServerless: 'EnableServerless',
    EnableStorageAnalytics: 'EnableStorageAnalytics',
    EnableNoSQLVectorSearch: 'EnableNoSQLVectorSearch',
    EnableNoSQLFullTextSearch: 'EnableNoSQLFullTextSearch',
    EnableNoSQLFullTextSearchPreviewFeatures: 'EnableNoSQLFullTextSearchPreviewFeatures',
    EnableCassandra: 'EnableCassandra',
    EnableGremlin: 'EnableGremlin',
    EnableMongo: 'EnableMongo',
    EnableMongo16MBDocumentSupport: 'EnableMongo16MBDocumentSupport',
    EnableTable: 'EnableTable',
} as const;

/** Data Explorer `Constants.AnalyticalStorageTtl` (seconds; `-1` keeps data forever, `0` turns the store off). */
export const AnalyticalStorageTtl = {
    Days90: 7776000,
    Infinite: -1,
    Disabled: 0,
} as const;

export const WORKLOAD_TYPE_TAG = 'hidden-workload-type';

export const Links = {
    capacityCalculator: 'https://cosmos.azure.com/capacitycalculator/',
    analyticalStoreOverview: 'https://aka.ms/analytical-store-overview',
    vectorSetup: 'https://aka.ms/CosmosDBVectorSetup',
    autopilotDocumentation: 'https://aka.ms/cosmos-autoscale-info',
    freeTierInformation: 'https://aka.ms/cosmos-free-tier',
    hierarchicalPartitioning: 'https://aka.ms/cosmos-hierarchical-partitioning',
} as const;
