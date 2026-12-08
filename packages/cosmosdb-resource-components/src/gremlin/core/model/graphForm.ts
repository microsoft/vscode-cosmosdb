/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getDefaultAutoscaleThroughput, isServerlessAccount } from '../../../shared/core/logic/account.js';
import { ManualThroughput } from '../../../shared/core/logic/constants.js';
import { isValidCosmosDbResourceId } from '../../../shared/core/logic/ids.js';
import { applyPartitionKeyInput } from '../../../shared/core/logic/partitionKey.js';
import {
    createAllPropertiesIndexedPolicy,
    createNoPropertiesIndexedPolicy,
} from '../../../shared/core/logic/policies.js';
import { computeCostEstimate, type CostEstimate } from '../../../shared/core/logic/pricing.js';
import {
    checkThroughputCap,
    getThroughputRangeError,
    requiresCostAcknowledgement,
    type ThroughputCapResult,
    type ThroughputSetting,
} from '../../../shared/core/logic/throughput.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { type DatabaseInfo } from '../../../shared/core/types/resources.js';
import { buildGraphPartitionKey, isReservedGraphPartitionKey } from '../logic/partitionKey.js';
import { QuickstartDefaults } from '../logic/quickstart.js';
import { type StringKey } from '../strings/index.js';
import { type CreateGraphInput } from '../types/inputs.js';

export interface GraphFormContext {
    account: AccountSnapshot;
    /** Existing databases, with offers so shared-throughput databases can be detected. */
    databases: DatabaseInfo[];
    /** Sum of all provisioned throughput; only needed when the account has a throughput cap. */
    provisionedThroughput?: number;
    portalEnv?: string;
    /** Quick start: pre-fill Data Explorer's sample database, graph, partition key and manual throughput. */
    isQuickstart?: boolean;
}

export interface GraphFormState {
    databaseMode: 'new' | 'existing';
    newDatabaseId: string;
    selectedDatabaseId: string;
    graphId: string;
    /** As typed, with Data Explorer's `/` auto-prefix applied (K1). Empty initially (K4), except in Quick start. */
    partitionKey: string;
    /** Free-tier Automatic / Off indexing choice; sent as the indexing policy (K6). */
    enableIndexing: boolean;
    enableDedicatedThroughput: boolean;
    throughputMode: 'autoscale' | 'manual';
    throughputValue: number;
    isCostAcknowledged: boolean;
}

export type GraphFormAction =
    | { type: 'setDatabaseMode'; mode: 'new' | 'existing' }
    | { type: 'setNewDatabaseId'; value: string }
    | { type: 'selectDatabase'; databaseId: string }
    | { type: 'setGraphId'; value: string }
    | { type: 'setPartitionKey'; value: string }
    | { type: 'setEnableIndexing'; value: boolean }
    | { type: 'setEnableDedicatedThroughput'; value: boolean }
    | { type: 'setThroughputMode'; mode: 'autoscale' | 'manual'; defaultAutoscaleThroughput: number }
    | { type: 'setThroughputValue'; value: number }
    | { type: 'setCostAcknowledged'; value: boolean }
    | { type: 'reset'; state: GraphFormState };

/**
 * A database passed by the host (database context menu) is preselected under "Use existing". Quick start pre-fills the
 * sample graph, partition key and manual throughput, and a new sample database unless the host preselected one.
 */
export const createInitialGraphFormState = (
    context: GraphFormContext,
    options: { initialDatabaseId?: string } = {},
): GraphFormState => {
    const quickstart = !!context.isQuickstart;
    return {
        databaseMode: options.initialDatabaseId ? 'existing' : 'new',
        newDatabaseId: quickstart && !options.initialDatabaseId ? QuickstartDefaults.databaseId : '',
        selectedDatabaseId: options.initialDatabaseId ?? '',
        graphId: quickstart ? QuickstartDefaults.graphId : '',
        partitionKey: quickstart ? QuickstartDefaults.partitionKey : '',
        enableIndexing: true,
        enableDedicatedThroughput: false,
        throughputMode: quickstart ? 'manual' : 'autoscale',
        throughputValue: quickstart
            ? QuickstartDefaults.manualThroughput
            : getDefaultAutoscaleThroughput(context.account),
        isCostAcknowledged: false,
    };
};

export const graphFormReducer = (state: GraphFormState, action: GraphFormAction): GraphFormState => {
    switch (action.type) {
        case 'setDatabaseMode':
            return { ...state, databaseMode: action.mode };
        case 'setNewDatabaseId':
            return { ...state, newDatabaseId: action.value };
        case 'selectDatabase':
            return { ...state, selectedDatabaseId: action.databaseId };
        case 'setGraphId':
            return { ...state, graphId: action.value };
        case 'setPartitionKey':
            return { ...state, partitionKey: applyPartitionKeyInput(state.partitionKey, action.value) };
        case 'setEnableIndexing':
            return { ...state, enableIndexing: action.value };
        case 'setEnableDedicatedThroughput':
            return { ...state, enableDedicatedThroughput: action.value };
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

export interface GraphFormView {
    databaseId: string;
    isSelectedDatabaseShared: boolean;
    isServerless: boolean;
    isFreeTier: boolean;
    showDedicatedThroughputOption: boolean;
    showThroughput: boolean;
    showIndexingOptions: boolean;
    defaultAutoscaleThroughput: number;
    throughput?: ThroughputSetting;
    costEstimate?: CostEstimate;
    requiresCostAcknowledgement: boolean;
    throughputCap: ThroughputCapResult;
}

/**
 * Data Explorer's visibility rules for a Gremlin account. A graph is always "sharded", so there is no unsharded
 * 10,000 RU/s cap.
 */
export const getGraphFormView = (state: GraphFormState, context: GraphFormContext): GraphFormView => {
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
    };
};

export interface GraphFormErrors {
    newDatabaseId?: StringKey;
    graphId?: StringKey;
    partitionKey?: StringKey;
    throughput?: StringKey;
    /** First blocking error in Data Explorer's submit order; shown in the panel's error banner only (GR17). */
    form?: StringKey;
    isValid: boolean;
}

const getIdError = (id: string): StringKey | undefined =>
    !id ? 'validation.idRequired' : isValidCosmosDbResourceId(id) ? undefined : 'validation.idInvalid';

/**
 * Data Explorer's `validateInputs` order (select an existing database, cost acknowledgement, then the reserved `/id` and
 * `/label` keys, F1) plus the checks its inputs made with HTML attributes. The partition key is required after
 * trimming (GR16); the composite-key `pattern` is not a model rule (K2).
 */
export const validateGraphForm = (state: GraphFormState, context: GraphFormContext): GraphFormErrors => {
    const view = getGraphFormView(state, context);
    const isNew = state.databaseMode === 'new';
    const errors: GraphFormErrors = {
        newDatabaseId: isNew ? getIdError(state.newDatabaseId.trim()) : undefined,
        graphId: getIdError(state.graphId.trim()),
        partitionKey: state.partitionKey.trim() ? undefined : 'validation.partitionKeyRequired',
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
    } else if (isReservedGraphPartitionKey(state.partitionKey)) {
        errors.form = 'validation.graphPartitionKeyReserved';
    }

    errors.isValid =
        !errors.form && !errors.newDatabaseId && !errors.graphId && !errors.partitionKey && !errors.throughput;
    return errors;
};

/** Data Explorer `AddCollectionPanel.submit` mapping for Gremlin, from form state to the create request. */
export const buildCreateGraphInput = (state: GraphFormState, context: GraphFormContext): CreateGraphInput => {
    const view = getGraphFormView(state, context);
    return {
        database: { id: view.databaseId, isNew: state.databaseMode === 'new' },
        graphId: state.graphId.trim(),
        partitionKey: buildGraphPartitionKey(state.partitionKey),
        indexingPolicy: state.enableIndexing ? createAllPropertiesIndexedPolicy() : createNoPropertiesIndexedPolicy(),
        throughput: view.throughput,
        hasSharedThroughput: view.isSelectedDatabaseShared && !state.enableDedicatedThroughput,
    };
};
