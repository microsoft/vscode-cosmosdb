/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getDefaultAutoscaleThroughput, isServerlessAccount } from '../../../shared/core/logic/account.js';
import { ManualThroughput } from '../../../shared/core/logic/constants.js';
import { isValidCosmosDbResourceId } from '../../../shared/core/logic/ids.js';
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
import { DEFAULT_TABLE_SCHEMA, isConventionalCqlIdentifier } from '../logic/constants.js';
import { getQuickstartKeyspaceId, QuickstartDefaults } from '../logic/quickstart.js';
import { parseCqlTableSchema } from '../schema/parseCqlSchema.js';
import { type CqlSchemaParseResult } from '../schema/types.js';
import { type TableTransport } from '../services/cassandraService.js';
import { type StringKey } from '../strings/index.js';
import { type CreateTableInput } from '../types/inputs.js';

export interface TableFormContext {
    account: AccountSnapshot;
    /** Existing keyspaces, with offers so shared-throughput keyspaces are detected (Δ1). */
    keyspaces: DatabaseInfo[];
    /** Sum of all provisioned throughput; only needed when the account has a throughput cap. */
    provisionedThroughput?: number;
    portalEnv?: string;
    /** `arm` parses and validates the column definitions; `proxy` sends them as typed (Data Explorer parity, C15). */
    tableTransport: TableTransport;
    /** Quick start: pre-fill a sample keyspace and table with the quick-start throughput default. */
    isQuickstart?: boolean;
}

export interface TableFormState {
    keyspaceMode: 'new' | 'existing';
    newKeyspaceId: string;
    selectedKeyspaceId: string;
    tableId: string;
    /** Column definitions, everything after `CREATE TABLE ks.t`. */
    schemaText: string;
    enableDedicatedThroughput: boolean;
    throughputMode: 'autoscale' | 'manual';
    throughputValue: number;
    isCostAcknowledged: boolean;
}

export type TableFormAction =
    | { type: 'setKeyspaceMode'; mode: 'new' | 'existing' }
    | { type: 'setNewKeyspaceId'; value: string }
    | { type: 'selectKeyspace'; keyspaceId: string }
    | { type: 'setTableId'; value: string }
    | { type: 'setSchemaText'; value: string }
    | { type: 'setEnableDedicatedThroughput'; value: boolean }
    | { type: 'setThroughputMode'; mode: 'autoscale' | 'manual'; defaultAutoscaleThroughput: number }
    | { type: 'setThroughputValue'; value: number }
    | { type: 'setCostAcknowledged'; value: boolean }
    | { type: 'reset'; state: TableFormState };

/**
 * Δ2: a keyspace passed by the host (keyspace context menu) is preselected under "Use existing". Quick start pre-fills
 * a new sample keyspace and table unless the host preselected a keyspace.
 */
export const createInitialTableFormState = (
    context: TableFormContext,
    options: { initialKeyspaceId?: string } = {},
): TableFormState => {
    const quickstartPrefill = !!context.isQuickstart && !options.initialKeyspaceId;
    return {
        keyspaceMode: options.initialKeyspaceId ? 'existing' : 'new',
        newKeyspaceId: quickstartPrefill
            ? getQuickstartKeyspaceId(context.keyspaces.map((keyspace) => keyspace.id))
            : '',
        selectedKeyspaceId: options.initialKeyspaceId ?? '',
        tableId: context.isQuickstart ? QuickstartDefaults.tableId : '',
        schemaText: DEFAULT_TABLE_SCHEMA,
        enableDedicatedThroughput: false,
        throughputMode: 'autoscale',
        throughputValue: getDefaultAutoscaleThroughput(context.account, { isQuickstart: context.isQuickstart }),
        isCostAcknowledged: false,
    };
};

export const tableFormReducer = (state: TableFormState, action: TableFormAction): TableFormState => {
    switch (action.type) {
        case 'setKeyspaceMode':
            // Data Explorer clears the selection when switching back to "Create new".
            return {
                ...state,
                keyspaceMode: action.mode,
                selectedKeyspaceId: action.mode === 'new' ? '' : state.selectedKeyspaceId,
            };
        case 'setNewKeyspaceId':
            return { ...state, newKeyspaceId: action.value };
        case 'selectKeyspace':
            return { ...state, selectedKeyspaceId: action.keyspaceId };
        case 'setTableId':
            return { ...state, tableId: action.value };
        case 'setSchemaText':
            return { ...state, schemaText: action.value };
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
    /** Trimmed keyspace id the table goes into (Δ3). */
    keyspaceId: string;
    isSelectedKeyspaceShared: boolean;
    isServerless: boolean;
    isFreeTier: boolean;
    showDedicatedThroughputOption: boolean;
    showThroughput: boolean;
    defaultAutoscaleThroughput: number;
    throughput?: ThroughputSetting;
    costEstimate?: CostEstimate;
    requiresCostAcknowledgement: boolean;
    throughputCap: ThroughputCapResult;
    /** Only on the ARM path; the proxy path never parses (C15). */
    schema?: CqlSchemaParseResult;
}

export const getTableFormView = (state: TableFormState, context: TableFormContext): TableFormView => {
    const { account } = context;
    const isNew = state.keyspaceMode === 'new';
    const isServerless = isServerlessAccount(account);
    const selectedKeyspace = context.keyspaces.find((keyspace) => keyspace.id === state.selectedKeyspaceId);
    const isSelectedKeyspaceShared = !isNew && !!selectedKeyspace?.offer;
    // Data Explorer: `!serverless && (keyspaceCreateNew || !isKeyspaceShared || dedicateTableThroughput)`.
    const showThroughput = !isServerless && (isNew || !isSelectedKeyspaceShared || state.enableDedicatedThroughput);
    const throughput: ThroughputSetting | undefined = showThroughput
        ? state.throughputMode === 'autoscale'
            ? { mode: 'autoscale', maxThroughput: state.throughputValue }
            : { mode: 'manual', throughput: state.throughputValue }
        : undefined;
    return {
        keyspaceId: (isNew ? state.newKeyspaceId : state.selectedKeyspaceId).trim(),
        isSelectedKeyspaceShared,
        isServerless,
        isFreeTier: account.enableFreeTier,
        showDedicatedThroughputOption: !isServerless && isSelectedKeyspaceShared,
        showThroughput,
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
        schema: context.tableTransport === 'arm' ? parseCqlTableSchema(state.schemaText) : undefined,
    };
};

export interface TableFormErrors {
    newKeyspaceId?: StringKey;
    tableId?: StringKey;
    /** ARM path only: the column definitions do not parse or cannot be represented in ARM. */
    schema: CqlSchemaParseResult['errors'];
    throughput?: StringKey;
    /** First blocking error in Data Explorer's submit order; shown in the error banner. */
    form?: StringKey;
    /** C16: non-blocking; the id does not look like a CQL identifier. */
    keyspaceIdWarning?: StringKey;
    tableIdWarning?: StringKey;
    isValid: boolean;
}

const getIdError = (id: string): StringKey | undefined =>
    !id ? 'validation.idRequired' : isValidCosmosDbResourceId(id) ? undefined : 'validation.idInvalid';

/** C16: the non-blocking note for a valid Cosmos DB id that is not a conventional (unquoted) CQL name. */
export const getCqlIdentifierWarning = (id: string): StringKey | undefined =>
    id && isValidCosmosDbResourceId(id) && !isConventionalCqlIdentifier(id)
        ? 'validation.cqlIdentifierWarning'
        : undefined;

export const validateTableForm = (state: TableFormState, context: TableFormContext): TableFormErrors => {
    const view = getTableFormView(state, context);
    const isNew = state.keyspaceMode === 'new';
    const tableId = state.tableId.trim();
    const errors: TableFormErrors = {
        newKeyspaceId: isNew ? getIdError(view.keyspaceId) : undefined,
        tableId: getIdError(tableId),
        schema: view.schema?.errors ?? [],
        throughput: view.throughput
            ? view.throughputCap.exceeded
                ? 'throughput.capExceededError'
                : getThroughputRangeError(view.throughput)
            : undefined,
        keyspaceIdWarning: getCqlIdentifierWarning(view.keyspaceId),
        tableIdWarning: getCqlIdentifierWarning(tableId),
        isValid: true,
    };

    if (!isNew && !state.selectedKeyspaceId) {
        errors.form = 'validation.selectExistingKeyspace';
    } else if (view.requiresCostAcknowledgement && !state.isCostAcknowledged) {
        errors.form =
            state.throughputMode === 'autoscale'
                ? 'addCollection.acknowledgeSpendErrorMonthly'
                : 'addCollection.acknowledgeSpendErrorDaily';
    } else if (errors.schema.length > 0) {
        errors.form = 'addTable.schemaInvalid';
    }

    errors.isValid = !errors.form && !errors.newKeyspaceId && !errors.tableId && !errors.throughput;
    return errors;
};

export const buildCreateTableInput = (state: TableFormState, context: TableFormContext): CreateTableInput => {
    const view = getTableFormView(state, context);
    return {
        keyspace: { id: view.keyspaceId, isNew: state.keyspaceMode === 'new' },
        tableId: state.tableId.trim(),
        schemaText: state.schemaText,
        schema: view.schema?.schema,
        throughput: view.throughput,
    };
};
