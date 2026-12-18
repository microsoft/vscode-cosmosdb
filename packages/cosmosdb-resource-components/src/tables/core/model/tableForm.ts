/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getDefaultAutoscaleThroughput, isServerlessAccount } from '../../../shared/core/logic/account.js';
import { ManualThroughput } from '../../../shared/core/logic/constants.js';
import { isValidCosmosDbResourceId } from '../../../shared/core/logic/ids.js';
import {
    createAllPropertiesIndexedPolicy,
    createNoPropertiesIndexedPolicy,
} from '../../../shared/core/logic/policies.js';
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
import { type ContainerInfo, type Offer } from '../../../shared/core/types/resources.js';
import { TABLES_MAX_THROUGHPUT } from '../logic/constants.js';
import { QuickstartDefaults } from '../logic/quickstart.js';
import { type StringKey } from '../strings/index.js';
import { type CreateTableInput } from '../types/inputs.js';

/** What the form knows about the fixed `TablesDB` database. */
export interface TablesDbState {
    /** `TablesDB` was found (data plane), or a table or a shared offer exists (ARM, where `TablesDB` is not visible). */
    exists: boolean;
    /** `TablesDB` has a database-level (shared) offer. */
    isShared: boolean;
    /**
     * The shared state could be read. `false` on an ARM reader without the host's `tablesDb.readOffer` hook: the form
     * then treats `TablesDB` as not shared (T13).
     */
    isSharedKnown: boolean;
    offer?: Offer;
}

export interface TableFormContext {
    account: AccountSnapshot;
    tablesDb: TablesDbState;
    /** Existing tables, with offers when the account has a throughput cap. */
    tables: ContainerInfo[];
    /** Sum of all provisioned throughput; only needed when the account has a throughput cap. */
    provisionedThroughput?: number;
    portalEnv?: string;
    /** Quick start: pre-fill the sample table with dedicated autoscale throughput. */
    isQuickstart?: boolean;
}

export interface TableFormState {
    tableId: string;
    /** Free-tier Automatic / Off indexing choice; sent on the data plane only (K6). */
    enableIndexing: boolean;
    enableDedicatedThroughput: boolean;
    throughputMode: 'autoscale' | 'manual';
    throughputValue: number;
    isCostAcknowledged: boolean;
}

export type TableFormAction =
    | { type: 'setTableId'; value: string }
    | { type: 'setEnableIndexing'; value: boolean }
    | { type: 'setEnableDedicatedThroughput'; value: boolean }
    | { type: 'setThroughputMode'; mode: 'autoscale' | 'manual'; defaultAutoscaleThroughput: number }
    | { type: 'setThroughputValue'; value: number }
    | { type: 'setCostAcknowledged'; value: boolean }
    | { type: 'reset'; state: TableFormState };

/**
 * Quick start pre-fills `SampleTable` with autoscale throughput at the Quick start default (1,000 RU/s), opting into
 * dedicated throughput under a shared `TablesDB` so the pre-filled value applies.
 */
export const createInitialTableFormState = (context: TableFormContext): TableFormState => {
    const quickstart = !!context.isQuickstart;
    return {
        tableId: quickstart ? QuickstartDefaults.tableId : '',
        enableIndexing: true,
        enableDedicatedThroughput: quickstart && context.tablesDb.isShared,
        throughputMode: 'autoscale',
        throughputValue: getDefaultAutoscaleThroughput(context.account, { isQuickstart: quickstart }),
        isCostAcknowledged: false,
    };
};

export const tableFormReducer = (state: TableFormState, action: TableFormAction): TableFormState => {
    switch (action.type) {
        case 'setTableId':
            return { ...state, tableId: action.value };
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

export interface TableFormView {
    isTablesDbShared: boolean;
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
    /** The throughput is above the 10,000 RU/s create-time limit for tables (T3, K1). */
    unshardedCapExceeded: boolean;
}

/**
 * Data Explorer's visibility rules for a Tables account, with the database always `TablesDB`: the dedicated-throughput
 * checkbox only for a shared `TablesDB`, the throughput input unless `TablesDB` is shared and the checkbox is off, and
 * the free-tier indexing choice only for a free-tier account with a shared `TablesDB`. A table is treated as unsharded.
 */
export const getTableFormView = (state: TableFormState, context: TableFormContext): TableFormView => {
    const { account } = context;
    const isServerless = isServerlessAccount(account);
    const isTablesDbShared = context.tablesDb.isShared;
    const showThroughput = !isServerless && (!isTablesDbShared || state.enableDedicatedThroughput);
    const throughput: ThroughputSetting | undefined = showThroughput
        ? state.throughputMode === 'autoscale'
            ? { mode: 'autoscale', maxThroughput: state.throughputValue }
            : { mode: 'manual', throughput: state.throughputValue }
        : undefined;
    return {
        isTablesDbShared,
        isServerless,
        isFreeTier: account.enableFreeTier,
        showDedicatedThroughputOption: !isServerless && isTablesDbShared,
        showThroughput,
        showIndexingOptions: account.enableFreeTier && isTablesDbShared,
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
        unshardedCapExceeded: !!throughput && getThroughputValue(throughput) > TABLES_MAX_THROUGHPUT,
    };
};

export interface TableFormErrors {
    tableId?: StringKey;
    throughput?: StringKey;
    /** First blocking error in Data Explorer's submit order (cost acknowledgement, then the unsharded cap). */
    form?: StringKey;
    isValid: boolean;
}

const getIdError = (id: string): StringKey | undefined =>
    !id ? 'validation.idRequired' : isValidCosmosDbResourceId(id) ? undefined : 'validation.idInvalid';

/**
 * Data Explorer's `validateInputs` order for Tables (cost acknowledgement, then "Unsharded collections support up to
 * 10,000 RUs") plus the checks its inputs made with HTML attributes (required id, Cosmos id rule, throughput range).
 * The unsharded cap is also a throughput field error, as Data Explorer's input shows it as soon as it is typed.
 */
export const validateTableForm = (state: TableFormState, context: TableFormContext): TableFormErrors => {
    const view = getTableFormView(state, context);
    const errors: TableFormErrors = {
        tableId: getIdError(state.tableId.trim()),
        throughput: view.throughput
            ? view.unshardedCapExceeded
                ? 'addCollection.unshardedMaxRuError'
                : view.throughputCap.exceeded
                  ? 'throughput.capExceededError'
                  : getThroughputRangeError(view.throughput)
            : undefined,
        isValid: true,
    };

    if (view.requiresCostAcknowledgement && !state.isCostAcknowledged) {
        errors.form =
            state.throughputMode === 'autoscale'
                ? 'addCollection.acknowledgeSpendErrorMonthly'
                : 'addCollection.acknowledgeSpendErrorDaily';
    } else if (view.unshardedCapExceeded) {
        errors.form = 'addCollection.unshardedMaxRuError';
    }

    errors.isValid = !errors.form && !errors.tableId && !errors.throughput;
    return errors;
};

/** Data Explorer `AddCollectionPanel.submit` mapping for Tables, from form state to the create request. */
export const buildCreateTableInput = (state: TableFormState, context: TableFormContext): CreateTableInput => {
    const view = getTableFormView(state, context);
    return {
        tableId: state.tableId.trim(),
        indexingPolicy: state.enableIndexing ? createAllPropertiesIndexedPolicy() : createNoPropertiesIndexedPolicy(),
        throughput: view.throughput,
        hasSharedThroughput: view.isTablesDbShared && !state.enableDedicatedThroughput,
    };
};
