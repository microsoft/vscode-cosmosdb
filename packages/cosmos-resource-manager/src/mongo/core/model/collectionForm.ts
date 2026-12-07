/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    getDefaultAutoscaleThroughput,
    isServerlessAccount,
    isSynapseLinkEnabled,
    resolveAnalyticalStorageTtl,
} from '../../../shared/core/logic/account.js';
import { CollectionCreation, ManualThroughput } from '../../../shared/core/logic/constants.js';
import { isValidCosmosDbResourceId } from '../../../shared/core/logic/ids.js';
import { computeCostEstimate, type CostEstimate } from '../../../shared/core/logic/pricing.js';
import {
    checkThroughputCap,
    getThroughputRangeError,
    getThroughputValue,
    requiresCostAcknowledgement,
    type ThroughputCapResult,
    type ThroughputSetting,
} from '../../../shared/core/logic/throughput.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { type DatabaseInfo } from '../../../shared/core/types/resources.js';
import { isShardingChoiceSupported, isWildcardIndexSupported } from '../logic/account.js';
import { MongoShardKeyDefaults } from '../logic/constants.js';
import { nextSampleDatabaseId, QuickstartDefaults } from '../logic/quickstart.js';
import { type StringKey } from '../strings/index.js';
import { type CreateCollectionInput } from '../types/inputs.js';

export interface CollectionFormContext {
    account: AccountSnapshot;
    /** Existing databases, with offers so shared-throughput databases can be detected. */
    databases: DatabaseInfo[];
    /** Sum of all provisioned throughput; only needed when the account has a throughput cap. */
    provisionedThroughput?: number;
    featureFlags?: {
        partitionKeyDefault?: boolean;
        partitionKeyDefault2?: boolean;
        ttl90Days?: boolean;
        enableFixedCollectionWithSharedThroughput?: boolean;
    };
    portalEnv?: string;
    isEmulator?: boolean;
    /**
     * Quick start: pre-fill Data Explorer's sample collection `SampleCollection` sharded on `categoryId` with dedicated
     * autoscale throughput up to 1,000 RU/s, in a new `SampleDB` (or the first free `SampleDB<n>`) unless the host
     * preselected a database.
     */
    isQuickstart?: boolean;
}

export interface CollectionFormState {
    databaseMode: 'new' | 'existing';
    newDatabaseId: string;
    selectedDatabaseId: string;
    collectionId: string;
    /** Sharded (default) or Unsharded (20 GB). Stays `true` when the Sharding choice is hidden (3.2 accounts). */
    isSharded: boolean;
    /** As typed; kept while Unsharded is selected, as Data Explorer does. */
    shardKey: string;
    /** Free-tier Automatic / Off indexing choice. Data Explorer never sends it for Mongo (K6). */
    enableIndexing: boolean;
    enableDedicatedThroughput: boolean;
    enableAnalyticalStore: boolean;
    createWildcardIndex: boolean;
    throughputMode: 'autoscale' | 'manual';
    throughputValue: number;
    isCostAcknowledged: boolean;
}

export type CollectionFormAction =
    | { type: 'setDatabaseMode'; mode: 'new' | 'existing' }
    | { type: 'setNewDatabaseId'; value: string }
    | { type: 'selectDatabase'; databaseId: string }
    | { type: 'setCollectionId'; value: string }
    | { type: 'setSharded'; value: boolean }
    | { type: 'setShardKey'; value: string }
    | { type: 'setEnableIndexing'; value: boolean }
    | { type: 'setEnableDedicatedThroughput'; value: boolean }
    | { type: 'setEnableAnalyticalStore'; value: boolean }
    | { type: 'setCreateWildcardIndex'; value: boolean }
    | { type: 'setThroughputMode'; mode: 'autoscale' | 'manual'; defaultAutoscaleThroughput: number }
    | { type: 'setThroughputValue'; value: number }
    | { type: 'setCostAcknowledged'; value: boolean }
    | { type: 'reset'; state: CollectionFormState };

/** Data Explorer `getPartitionKey` for Mongo: `_id` or `pk` from the feature flags, else empty. */
export const getDefaultShardKey = (featureFlags?: CollectionFormContext['featureFlags']): string => {
    if (featureFlags?.partitionKeyDefault) {
        return MongoShardKeyDefaults.partitionKeyDefault;
    }
    if (featureFlags?.partitionKeyDefault2) {
        return MongoShardKeyDefaults.partitionKeyDefault2;
    }
    return '';
};

/**
 * A database passed by the host (database context menu) is preselected under "Use existing". Quick start pre-fills the
 * sample collection, the `categoryId` shard key and autoscale 1,000 RU/s, and a new sample database (the first free id
 * among the loaded databases, computed here once) unless the host preselected one. The wildcard index keeps its
 * ordinary default; serverless accounts show no throughput, so none is submitted.
 */
export const createInitialCollectionFormState = (
    context: CollectionFormContext,
    options: { initialDatabaseId?: string } = {},
): CollectionFormState => {
    const quickstart = !!context.isQuickstart;
    return {
        databaseMode: options.initialDatabaseId ? 'existing' : 'new',
        newDatabaseId:
            quickstart && !options.initialDatabaseId
                ? nextSampleDatabaseId(context.databases.map((database) => database.id))
                : '',
        selectedDatabaseId: options.initialDatabaseId ?? '',
        collectionId: quickstart ? QuickstartDefaults.collectionId : '',
        isSharded: true,
        shardKey: quickstart ? QuickstartDefaults.shardKey : getDefaultShardKey(context.featureFlags),
        enableIndexing: true,
        enableDedicatedThroughput: false,
        enableAnalyticalStore: false,
        createWildcardIndex: isWildcardIndexSupported(context.account),
        throughputMode: 'autoscale',
        throughputValue: quickstart
            ? QuickstartDefaults.autoscaleMaxThroughput
            : getDefaultAutoscaleThroughput(context.account),
        isCostAcknowledged: false,
    };
};

export const collectionFormReducer = (
    state: CollectionFormState,
    action: CollectionFormAction,
): CollectionFormState => {
    switch (action.type) {
        case 'setDatabaseMode':
            return { ...state, databaseMode: action.mode };
        case 'setNewDatabaseId':
            return { ...state, newDatabaseId: action.value };
        case 'selectDatabase':
            return { ...state, selectedDatabaseId: action.databaseId };
        case 'setCollectionId':
            return { ...state, collectionId: action.value };
        case 'setSharded':
            return { ...state, isSharded: action.value };
        case 'setShardKey':
            return { ...state, shardKey: action.value };
        case 'setEnableIndexing':
            return { ...state, enableIndexing: action.value };
        case 'setEnableDedicatedThroughput':
            return { ...state, enableDedicatedThroughput: action.value };
        case 'setEnableAnalyticalStore':
            return { ...state, enableAnalyticalStore: action.value };
        case 'setCreateWildcardIndex':
            return { ...state, createWildcardIndex: action.value };
        case 'setThroughputMode':
            return {
                ...state,
                throughputMode: action.mode,
                throughputValue: action.mode === 'autoscale' ? action.defaultAutoscaleThroughput : ManualThroughput.min,
                isCostAcknowledged: false,
            };
        case 'setThroughputValue':
            return { ...state, throughputValue: action.value };
        case 'setCostAcknowledged':
            return { ...state, isCostAcknowledged: action.value };
        case 'reset':
            return action.state;
    }
};

export interface CollectionFormView {
    databaseId: string;
    isSelectedDatabaseShared: boolean;
    isServerless: boolean;
    isFreeTier: boolean;
    /** Unsharded / Sharded choice (`EnableMongo` accounts, or the `enableFixedCollectionWithSharedThroughput` flag). */
    showSharding: boolean;
    showShardKey: boolean;
    /** "For small workloads, the item ID is a suitable choice..." under the shard key (`partitionKeyDefault`). */
    showShardKeySubtext: boolean;
    showDedicatedThroughputOption: boolean;
    showThroughput: boolean;
    showIndexingOptions: boolean;
    showAnalyticalStore: boolean;
    showWildcardIndex: boolean;
    defaultAutoscaleThroughput: number;
    throughput?: ThroughputSetting;
    costEstimate?: CostEstimate;
    requiresCostAcknowledgement: boolean;
    throughputCap: ThroughputCapResult;
    /** Unsharded collections are limited to 10,000 RU/s. */
    unshardedCapExceeded: boolean;
}

export const getCollectionFormView = (
    state: CollectionFormState,
    context: CollectionFormContext,
): CollectionFormView => {
    const { account } = context;
    const isNew = state.databaseMode === 'new';
    const isServerless = isServerlessAccount(account);
    const selectedDatabase = context.databases.find((database) => database.id === state.selectedDatabaseId);
    const isSelectedDatabaseShared = !isNew && !!selectedDatabase?.offer;
    const showThroughput =
        !isServerless &&
        (isNew || state.enableDedicatedThroughput || (!!state.selectedDatabaseId && !isSelectedDatabaseShared));
    const throughput: ThroughputSetting | undefined = showThroughput
        ? state.throughputMode === 'autoscale'
            ? { mode: 'autoscale', maxThroughput: state.throughputValue }
            : { mode: 'manual', throughput: state.throughputValue }
        : undefined;
    return {
        databaseId: isNew ? state.newDatabaseId.trim() : state.selectedDatabaseId,
        isSelectedDatabaseShared,
        isServerless,
        isFreeTier: account.enableFreeTier,
        showSharding: isShardingChoiceSupported(account, context.featureFlags),
        showShardKey: state.isSharded,
        showShardKeySubtext: !!context.featureFlags?.partitionKeyDefault,
        showDedicatedThroughputOption: !isServerless && isSelectedDatabaseShared,
        showThroughput,
        showIndexingOptions: account.enableFreeTier && isSelectedDatabaseShared,
        showAnalyticalStore: !context.isEmulator && isSynapseLinkEnabled(account),
        showWildcardIndex: isWildcardIndexSupported(account),
        defaultAutoscaleThroughput: getDefaultAutoscaleThroughput(account),
        throughput,
        costEstimate: throughput
            ? computeCostEstimate({
                  serverId: context.portalEnv,
                  requestUnits: state.throughputValue,
                  numberOfRegions: account.readLocationCount,
                  multimasterEnabled: account.enableMultipleWriteLocations,
                  isAutoscale: state.throughputMode === 'autoscale',
              })
            : undefined,
        requiresCostAcknowledgement: !!throughput && requiresCostAcknowledgement(throughput),
        throughputCap: throughput
            ? checkThroughputCap({
                  totalThroughputLimit: account.totalThroughputLimit,
                  locationCount: account.locationCount,
                  provisionedThroughput: context.provisionedThroughput ?? 0,
                  requestedThroughput: state.throughputValue,
              })
            : { exceeded: false },
        unshardedCapExceeded:
            !state.isSharded && !!throughput && getThroughputValue(throughput) > CollectionCreation.MaxRUPerPartition,
    };
};

export interface CollectionFormErrors {
    newDatabaseId?: StringKey;
    collectionId?: StringKey;
    shardKey?: StringKey;
    throughput?: StringKey;
    /** First blocking error in Data Explorer's submit order; shown in the panel's error banner. */
    form?: StringKey;
    isValid: boolean;
}

const getIdError = (id: string): StringKey | undefined =>
    !id ? 'validation.idRequired' : isValidCosmosDbResourceId(id) ? undefined : 'validation.idInvalid';

/**
 * Data Explorer's `validateInputs` order (select an existing database, cost acknowledgement, unsharded 10,000 RU/s cap)
 * plus the checks its inputs made with HTML attributes. The shard key is required when Sharded and is checked after
 * trimming, so a whitespace-only key is refused (M16; Data Explorer created an unsharded collection, K11).
 */
export const validateCollectionForm = (
    state: CollectionFormState,
    context: CollectionFormContext,
): CollectionFormErrors => {
    const view = getCollectionFormView(state, context);
    const isNew = state.databaseMode === 'new';
    const errors: CollectionFormErrors = {
        newDatabaseId: isNew ? getIdError(state.newDatabaseId.trim()) : undefined,
        collectionId: getIdError(state.collectionId.trim()),
        shardKey: state.isSharded && !state.shardKey.trim() ? 'validation.shardKeyRequired' : undefined,
        throughput: view.throughput
            ? view.throughputCap.exceeded
                ? 'throughput.capExceededError'
                : getThroughputRangeError(view.throughput)
            : undefined,
        isValid: true,
    };

    if (!isNew && !state.selectedDatabaseId) {
        errors.form = 'validation.selectExistingDatabase';
    } else if (view.requiresCostAcknowledgement && !state.isCostAcknowledged) {
        errors.form =
            state.throughputMode === 'autoscale'
                ? 'addCollection.acknowledgeSpendErrorMonthly'
                : 'addCollection.acknowledgeSpendErrorDaily';
    } else if (view.unshardedCapExceeded) {
        errors.form = 'addCollection.unshardedMaxRuError';
    }

    errors.isValid =
        !errors.form && !errors.newDatabaseId && !errors.collectionId && !errors.shardKey && !errors.throughput;
    return errors;
};

/** Data Explorer `AddCollectionPanel.submit` mapping for Mongo, from form state to the create request. */
export const buildCreateCollectionInput = (
    state: CollectionFormState,
    context: CollectionFormContext,
): CreateCollectionInput => {
    const view = getCollectionFormView(state, context);
    const isNew = state.databaseMode === 'new';
    const shardKey = state.isSharded ? state.shardKey.trim() : '';
    return {
        database: { id: view.databaseId, isNew },
        collectionId: state.collectionId.trim(),
        shardKey: shardKey || undefined,
        throughput: view.throughput,
        hasSharedThroughput: view.isSelectedDatabaseShared && !state.enableDedicatedThroughput,
        wildcardIndex: view.showWildcardIndex && state.createWildcardIndex,
        analyticalStorageTtl: resolveAnalyticalStorageTtl({
            show: view.showAnalyticalStore,
            enabled: state.enableAnalyticalStore,
            ttl90Days: context.featureFlags?.ttl90Days,
        }),
    };
};
