/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolveAnalyticalStorageTtl } from '../../../shared/core/logic/account.js';
import { computeCostEstimate, type CostEstimate } from '../../../shared/core/logic/pricing.js';
import {
    checkThroughputCap,
    getThroughputRangeError,
    requiresCostAcknowledgement,
    type ThroughputCapResult,
    type ThroughputSetting,
} from '../../../shared/core/logic/throughput.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import {
    getDefaultAutoscaleThroughput,
    isFullTextSearchPreviewFeaturesEnabled,
    isServerlessAccount,
    isSynapseLinkEnabled,
    isVectorSearchEnabled,
} from '../logic/account.js';
import { ManualThroughput, MAX_PARTITION_KEY_PATHS, MAX_SUB_PARTITION_KEYS } from '../logic/constants.js';
import {
    createDefaultFullTextPolicy,
    getFullTextIndexes,
    getFullTextLanguageOptions,
    isFullTextPolicyValid,
} from '../logic/fullText.js';
import {
    applyPartitionKeyInput,
    buildPartitionKey,
    getDefaultPartitionKey,
    getPartitionKeyPathErrors,
} from '../logic/partitionKey.js';
import {
    createAllPropertiesIndexedPolicy,
    createNoPropertiesIndexedPolicy,
    isValidCosmosDbResourceId,
    parseUniqueKeys,
} from '../logic/policies.js';
import { getQuickstartDatabaseId, QuickstartDefaults } from '../logic/quickstart.js';
import {
    buildVectorPolicy,
    getVectorEntryErrors,
    isVectorPolicyValid,
    type VectorEmbeddingEntry,
    type VectorEntryErrors,
} from '../logic/vector.js';
import { type StringKey } from '../strings/index.js';
import { type CreateContainerInput } from '../types/inputs.js';
import { type DatabaseInfo, type FullTextPolicy } from '../types/resources.js';

export interface ContainerFormContext {
    account: AccountSnapshot;
    /** Existing databases, with offers so shared-throughput databases can be detected. */
    databases: DatabaseInfo[];
    /** Sum of all provisioned throughput; only needed when the account has a throughput cap. */
    provisionedThroughput?: number;
    featureFlags?: { partitionKeyDefault?: boolean; partitionKeyDefault2?: boolean; ttl90Days?: boolean };
    portalEnv?: string;
    isEmulator?: boolean;
    isQuickstart?: boolean;
}

export interface ContainerFormState {
    databaseMode: 'new' | 'existing';
    newDatabaseId: string;
    selectedDatabaseId: string;
    containerId: string;
    /** First entry is the partition key; the rest are hierarchical sub-partition keys. */
    partitionKeyPaths: string[];
    useHashV1: boolean;
    uniqueKeys: string[];
    enableIndexing: boolean;
    enableDedicatedThroughput: boolean;
    enableAnalyticalStore: boolean;
    throughputMode: 'autoscale' | 'manual';
    throughputValue: number;
    isCostAcknowledged: boolean;
    vectorEntries: VectorEmbeddingEntry[];
    fullTextPolicy: FullTextPolicy;
    /** Reported by the full-text editor, which applies additional rules while editing. */
    fullTextPolicyValid: boolean;
}

export type ContainerFormAction =
    | { type: 'setDatabaseMode'; mode: 'new' | 'existing' }
    | { type: 'setNewDatabaseId'; value: string }
    | { type: 'selectDatabase'; databaseId: string }
    | { type: 'setContainerId'; value: string }
    | { type: 'setPartitionKeyPath'; index: number; value: string }
    | { type: 'setPartitionKeyPaths'; paths: string[] }
    | { type: 'addPartitionKeyPath' }
    | { type: 'removePartitionKeyPath'; index: number }
    | { type: 'setUseHashV1'; value: boolean }
    | { type: 'setUniqueKey'; index: number; value: string }
    | { type: 'addUniqueKey' }
    | { type: 'removeUniqueKey'; index: number }
    | { type: 'setEnableIndexing'; value: boolean }
    | { type: 'setEnableDedicatedThroughput'; value: boolean }
    | { type: 'setEnableAnalyticalStore'; value: boolean }
    | { type: 'setThroughputMode'; mode: 'autoscale' | 'manual'; defaultAutoscaleThroughput: number }
    | { type: 'setThroughputValue'; value: number }
    | { type: 'setCostAcknowledged'; value: boolean }
    | { type: 'setVectorEntries'; entries: VectorEmbeddingEntry[] }
    | { type: 'setFullTextPolicy'; policy: FullTextPolicy; isValid: boolean }
    | { type: 'reset'; state: ContainerFormState };

export const createInitialContainerFormState = (
    context: ContainerFormContext,
    options: { initialDatabaseId?: string } = {},
): ContainerFormState => {
    // Quick start pre-fills a new sample database and container unless the host preselected a database.
    const quickstartPrefill = !!context.isQuickstart && !options.initialDatabaseId;
    return {
        databaseMode: options.initialDatabaseId ? 'existing' : 'new',
        newDatabaseId: quickstartPrefill
            ? getQuickstartDatabaseId(context.databases.map((database) => database.id))
            : '',
        selectedDatabaseId: options.initialDatabaseId ?? '',
        containerId: context.isQuickstart ? QuickstartDefaults.containerId : '',
        partitionKeyPaths: [
            getDefaultPartitionKey({
                partitionKeyDefault: context.featureFlags?.partitionKeyDefault,
                partitionKeyDefault2: context.featureFlags?.partitionKeyDefault2,
                isQuickstart: context.isQuickstart,
            }),
        ],
        useHashV1: false,
        uniqueKeys: [],
        enableIndexing: true,
        enableDedicatedThroughput: false,
        enableAnalyticalStore: false,
        throughputMode: 'autoscale',
        throughputValue: getDefaultAutoscaleThroughput(context.account, { isQuickstart: context.isQuickstart }),
        isCostAcknowledged: false,
        vectorEntries: [],
        fullTextPolicy: createDefaultFullTextPolicy(),
        fullTextPolicyValid: true,
    };
};

const replaceAt = <T>(items: T[], index: number, value: T): T[] =>
    items.map((item, itemIndex) => (itemIndex === index ? value : item));

export const containerFormReducer = (state: ContainerFormState, action: ContainerFormAction): ContainerFormState => {
    switch (action.type) {
        case 'setDatabaseMode':
            return { ...state, databaseMode: action.mode };
        case 'setNewDatabaseId':
            return { ...state, newDatabaseId: action.value };
        case 'selectDatabase':
            return { ...state, selectedDatabaseId: action.databaseId };
        case 'setContainerId':
            return { ...state, containerId: action.value };
        case 'setPartitionKeyPath': {
            const previous = state.partitionKeyPaths[action.index] ?? '';
            const next = applyPartitionKeyInput(previous, action.index === 0 ? action.value : action.value.trim());
            return { ...state, partitionKeyPaths: replaceAt(state.partitionKeyPaths, action.index, next) };
        }
        case 'setPartitionKeyPaths': {
            // Same trimming as setPartitionKeyPath: the first path is kept as typed, sub-partition keys are trimmed.
            const paths = (
                state.useHashV1 ? action.paths.slice(0, 1) : action.paths.slice(0, MAX_PARTITION_KEY_PATHS)
            ).map((path, index) => (index === 0 ? path : path.trim()));
            return { ...state, partitionKeyPaths: paths.length ? paths : [''] };
        }
        case 'addPartitionKeyPath':
            return state.useHashV1 || state.partitionKeyPaths.length - 1 >= MAX_SUB_PARTITION_KEYS
                ? state
                : { ...state, partitionKeyPaths: [...state.partitionKeyPaths, ''] };
        case 'removePartitionKeyPath':
            return action.index === 0
                ? state
                : { ...state, partitionKeyPaths: state.partitionKeyPaths.filter((_, index) => index !== action.index) };
        case 'setUseHashV1':
            return {
                ...state,
                useHashV1: action.value,
                partitionKeyPaths: action.value ? state.partitionKeyPaths.slice(0, 1) : state.partitionKeyPaths,
            };
        case 'setUniqueKey':
            return { ...state, uniqueKeys: replaceAt(state.uniqueKeys, action.index, action.value) };
        case 'addUniqueKey':
            return { ...state, uniqueKeys: [...state.uniqueKeys, ''] };
        case 'removeUniqueKey':
            return { ...state, uniqueKeys: state.uniqueKeys.filter((_, index) => index !== action.index) };
        case 'setEnableIndexing':
            return { ...state, enableIndexing: action.value };
        case 'setEnableDedicatedThroughput':
            return { ...state, enableDedicatedThroughput: action.value };
        case 'setEnableAnalyticalStore':
            return { ...state, enableAnalyticalStore: action.value };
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
        case 'setVectorEntries':
            return { ...state, vectorEntries: action.entries };
        case 'setFullTextPolicy':
            return { ...state, fullTextPolicy: action.policy, fullTextPolicyValid: action.isValid };
        case 'reset':
            return action.state;
    }
};

export interface ContainerFormView {
    databaseId: string;
    isSelectedDatabaseShared: boolean;
    isServerless: boolean;
    isFreeTier: boolean;
    showDedicatedThroughputOption: boolean;
    showThroughput: boolean;
    showIndexingOptions: boolean;
    showVectorPolicy: boolean;
    showFullTextPolicy: boolean;
    showAnalyticalStore: boolean;
    canAddPartitionKeyPath: boolean;
    defaultAutoscaleThroughput: number;
    throughput?: ThroughputSetting;
    costEstimate?: CostEstimate;
    requiresCostAcknowledgement: boolean;
    throughputCap: ThroughputCapResult;
    fullTextLanguages: ReturnType<typeof getFullTextLanguageOptions>;
    multiLanguageFullText: boolean;
}

export const getContainerFormView = (state: ContainerFormState, context: ContainerFormContext): ContainerFormView => {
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
        showDedicatedThroughputOption: !isServerless && isSelectedDatabaseShared,
        showThroughput,
        showIndexingOptions: account.enableFreeTier && isSelectedDatabaseShared,
        showVectorPolicy: isVectorSearchEnabled(account) && (isServerless || showThroughput),
        showFullTextPolicy: true,
        showAnalyticalStore: !context.isEmulator && isSynapseLinkEnabled(account),
        canAddPartitionKeyPath: !state.useHashV1 && state.partitionKeyPaths.length - 1 < MAX_SUB_PARTITION_KEYS,
        defaultAutoscaleThroughput: getDefaultAutoscaleThroughput(account, { isQuickstart: context.isQuickstart }),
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
        fullTextLanguages: getFullTextLanguageOptions(account),
        multiLanguageFullText: isFullTextSearchPreviewFeaturesEnabled(account),
    };
};

export interface ContainerFormErrors {
    newDatabaseId?: StringKey;
    selectedDatabaseId?: StringKey;
    containerId?: StringKey;
    partitionKeyPaths: Array<StringKey | undefined>;
    throughput?: StringKey;
    vectorEntries: VectorEntryErrors[];
    /** First blocking error in Data Explorer's submit order; shown in the panel's error banner. */
    form?: StringKey;
    isValid: boolean;
}

const getIdError = (id: string): StringKey | undefined =>
    !id ? 'validation.idRequired' : isValidCosmosDbResourceId(id) ? undefined : 'validation.idInvalid';

export const validateContainerForm = (
    state: ContainerFormState,
    context: ContainerFormContext,
): ContainerFormErrors => {
    const view = getContainerFormView(state, context);
    const isNew = state.databaseMode === 'new';
    const errors: ContainerFormErrors = {
        newDatabaseId: isNew ? getIdError(state.newDatabaseId.trim()) : undefined,
        containerId: getIdError(state.containerId.trim()),
        partitionKeyPaths: getPartitionKeyPathErrors(state.partitionKeyPaths),
        throughput: view.throughput
            ? view.throughputCap.exceeded
                ? 'throughput.capExceededError'
                : getThroughputRangeError(view.throughput)
            : undefined,
        vectorEntries: view.showVectorPolicy ? getVectorEntryErrors(state.vectorEntries) : [],
        isValid: true,
    };

    if (!isNew && !state.selectedDatabaseId) {
        errors.form = 'validation.selectExistingDatabase';
    } else if (view.requiresCostAcknowledgement && !state.isCostAcknowledged) {
        errors.form =
            state.throughputMode === 'autoscale'
                ? 'addCollection.acknowledgeSpendErrorMonthly'
                : 'addCollection.acknowledgeSpendErrorDaily';
    } else if (view.showVectorPolicy && !isVectorPolicyValid(state.vectorEntries)) {
        errors.form = 'addCollection.vectorPolicyError';
    } else if (
        view.showFullTextPolicy &&
        (!state.fullTextPolicyValid || !isFullTextPolicyValid(state.fullTextPolicy))
    ) {
        errors.form = 'addCollection.fullTextSearchPolicyError';
    }

    errors.isValid =
        !errors.form &&
        !errors.newDatabaseId &&
        !errors.containerId &&
        errors.partitionKeyPaths.every((error) => !error) &&
        !errors.throughput;
    return errors;
};

/** Data Explorer `AddCollectionPanel.submit` mapping from form state to the create request. */
export const buildCreateContainerInput = (
    state: ContainerFormState,
    context: ContainerFormContext,
): CreateContainerInput => {
    const view = getContainerFormView(state, context);
    const indexingPolicy = state.enableIndexing
        ? createAllPropertiesIndexedPolicy()
        : createNoPropertiesIndexedPolicy();
    let vectorEmbeddingPolicy: CreateContainerInput['vectorEmbeddingPolicy'];
    if (view.showVectorPolicy) {
        const vector = buildVectorPolicy(state.vectorEntries);
        indexingPolicy.vectorIndexes = vector.vectorIndexes;
        vectorEmbeddingPolicy = vector.vectorEmbeddingPolicy;
    }
    if (view.showFullTextPolicy) {
        indexingPolicy.fullTextIndexes = getFullTextIndexes(state.fullTextPolicy);
    }

    const analyticalStorageTtl = resolveAnalyticalStorageTtl({
        show: view.showAnalyticalStore,
        enabled: state.enableAnalyticalStore,
        ttl90Days: context.featureFlags?.ttl90Days,
    });

    return {
        database: { id: view.databaseId, isNew: state.databaseMode === 'new' },
        containerId: state.containerId.trim(),
        partitionKey: buildPartitionKey(state.partitionKeyPaths, state.useHashV1),
        indexingPolicy,
        uniqueKeyPolicy: parseUniqueKeys(state.uniqueKeys),
        analyticalStorageTtl,
        vectorEmbeddingPolicy,
        fullTextPolicy: state.fullTextPolicy,
        throughput: view.throughput,
    };
};
