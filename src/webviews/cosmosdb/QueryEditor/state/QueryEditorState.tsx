/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type PartitionKeyDefinition, type PriorityLevel } from '@azure/cosmos';
import { type JSONSchema } from '@azure/cosmosdb-schema-analyzer';
import {
    type CosmosDBRecordIdentifier,
    DEFAULT_PAGE_SIZE,
    type SerializedQueryResult,
} from '../../../../cosmosdb/types/queryResult';
import { isSelectStar } from '../../../../utils/queryAnalysis';
import { getDeletedRows } from './getDeletedRows';

export type TableViewMode = 'Tree' | 'JSON' | 'Table';

export type DispatchAction =
    | {
          type: 'insertText';
          queryValue: string;
      }
    | {
          type: 'connectionChangeStarted' | 'connectionChangeFinished';
      }
    | {
          type: 'databaseConnected';
          dbName: string;
          containerName: string;
          partitionKey?: PartitionKeyDefinition;
      }
    | {
          type: 'databaseDisconnected';
      }
    | {
          type: 'executionStarted';
          executionId: string;
          startExecutionTime: number;
      }
    | {
          type: 'paginationStarted';
          startExecutionTime: number;
      }
    | {
          type: 'executionStopped';
          executionId: string;
          endExecutionTime: number;
      }
    | {
          type: 'updateHistory';
          queryHistory: string[];
      }
    | {
          type: 'setPageSize';
          pageSize: number;
      }
    | {
          type: 'updateQueryResult';
          executionId: string;
          result: SerializedQueryResult;
          currentPage: number;
      }
    | {
          type: 'documentsDeleted';
          executionId: string;
          documentIds: CosmosDBRecordIdentifier[];
      }
    | {
          type: 'setTableViewMode';
          mode: TableViewMode;
      }
    | {
          type: 'setSelectedRows';
          selectedRows: number[];
      }
    | {
          type: 'setQuerySelectedValue';
          selectedValue: string;
      }
    | {
          type: 'setIsSurveyCandidate';
          isSurveyCandidate: boolean;
      }
    | {
          type: 'selectBucket';
          throughputBucket?: number;
      }
    | {
          type: 'updateThroughputBuckets';
          throughputBuckets?: boolean[];
      }
    | {
          type: 'setConnectionList';
          connectionList: Record<string, string[]> | undefined;
      }
    | {
          type: 'setSchemaBasedOnQueries';
          isSchemaBasedOnQueries: boolean;
      }
    | {
          type: 'setContainerSchema';
          containerSchema: JSONSchema | null;
      }
    | {
          type: 'setAIFeaturesEnabled';
          isAIFeaturesEnabled: boolean;
      }
    | {
          type: 'setCurrentQueryBlock';
          currentQueryBlock: string;
      }
    | {
          type: 'setPriorityLevel';
          priorityLevel: PriorityLevel;
      };

export type QueryEditorState = {
    dbName: string; // Database which is currently selected (Readonly, only server can change it) (Value exists on both client and server)
    containerName: string; // Container which is currently selected (Readonly, only server can change it) (Value exists on both client and server)
    partitionKey?: PartitionKeyDefinition; // Partition key of the container (Readonly, only server can change it)
    currentExecutionId: string; // Execution ID of the current query (Value exists on both client and server)
    queryHistory: string[];
    queryValue: string;
    querySelectedValue: string;
    currentQueryBlock: string; // The query block text under the cursor (persisted across focus loss)
    isConnected: boolean;
    isChangingConnection: boolean;
    isExecuting: boolean;
    isEditMode: boolean; // Query or selected query is start select (select * from c)
    startExecutionTime: number; // Time when the query execution started
    endExecutionTime: number; // Time when the query execution ended
    connectionList: Record<string, string[]> | undefined; // List of connections, undefined if not connected
    isSurveyCandidate: boolean; // Whether the user is a survey candidate

    // Result state
    pageNumber: number; // Current page number (Readonly, only server can change it) (Value exists on both client and server)
    pageSize: number;

    currentQueryResult: SerializedQueryResult | null;
    // Keep successful deletes for this execution so pages can be marked even if navigation races the mutation.
    deletedDocumentIds: readonly CosmosDBRecordIdentifier[];
    deletedRows: ReadonlySet<number>;
    selectedRows: number[];

    throughputBuckets?: boolean[];
    selectedThroughputBucket?: number;

    priorityLevel?: PriorityLevel;

    tableViewMode: TableViewMode;

    isSchemaBasedOnQueries: boolean;
    containerSchema: JSONSchema | null; // Schema of the container documents for autocompletion

    isAIFeaturesEnabled: boolean; // Whether AI features (AI button, etc.) are enabled (Copilot available)
};

export const defaultState: QueryEditorState = {
    dbName: '',
    containerName: '',
    partitionKey: undefined,
    currentExecutionId: '',
    queryHistory: [],
    queryValue: '',
    querySelectedValue: '',
    currentQueryBlock: '',
    isConnected: false,
    isChangingConnection: false,
    isExecuting: false,
    isEditMode: false,
    startExecutionTime: 0,
    endExecutionTime: 0,
    connectionList: undefined,
    isSurveyCandidate: false,

    // Result state
    pageNumber: 1,
    pageSize: DEFAULT_PAGE_SIZE,

    currentQueryResult: null,
    deletedDocumentIds: [],
    deletedRows: new Set(),
    selectedRows: [],

    throughputBuckets: undefined,
    selectedThroughputBucket: undefined,

    tableViewMode: 'Table',

    isSchemaBasedOnQueries: false,
    containerSchema: null,

    isAIFeaturesEnabled: false, // Default to false, will be updated from extension when Copilot is available
};

const clearedConnectionResults = {
    currentQueryResult: null,
    deletedDocumentIds: defaultState.deletedDocumentIds,
    deletedRows: defaultState.deletedRows,
    selectedRows: [],
    currentExecutionId: '',
    pageNumber: 1,
    isEditMode: false,
    isExecuting: false,
    startExecutionTime: 0,
    endExecutionTime: 0,
    containerSchema: null,
    queryHistory: [],
    throughputBuckets: undefined,
    selectedThroughputBucket: undefined,
    connectionList: undefined,
};

export function dispatch(state: QueryEditorState, action: DispatchAction): QueryEditorState {
    switch (action.type) {
        case 'insertText':
            // `isEditMode` describes the query that produced `currentQueryResult` and is
            // refreshed in `executionStarted` / `updateQueryResult`. Typing in the editor
            // doesn't change the already-executed query, so we don't re-parse here.
            return {
                ...state,
                queryValue: action.queryValue,
            };
        case 'connectionChangeStarted':
            return { ...state, isChangingConnection: true };
        case 'connectionChangeFinished':
            return { ...state, isChangingConnection: false };
        case 'databaseConnected':
            return {
                ...state,
                ...clearedConnectionResults,
                isConnected: true,
                dbName: action.dbName,
                containerName: action.containerName,
                partitionKey: action.partitionKey,
            };
        case 'databaseDisconnected':
            return {
                ...state,
                ...clearedConnectionResults,
                isConnected: false,
                dbName: '',
                containerName: '',
                partitionKey: undefined,
                connectionList: undefined,
            };
        case 'executionStarted':
            return {
                ...state,
                isExecuting: true,
                currentExecutionId: action.executionId,
                pageNumber: 1,
                currentQueryResult: null,
                deletedDocumentIds: defaultState.deletedDocumentIds,
                deletedRows: defaultState.deletedRows,
                selectedRows: [],
                startExecutionTime: action.startExecutionTime,
                isEditMode: isSelectStar(state.querySelectedValue || state.queryValue || ''),
            };
        case 'paginationStarted':
            return {
                ...state,
                isExecuting: true,
                startExecutionTime: action.startExecutionTime,
            };
        case 'executionStopped': {
            // Ignore unowned or stale stop events so an older failure cannot stop a newer execution.
            if (!action.executionId || action.executionId !== state.currentExecutionId) {
                return state;
            }
            return { ...state, isExecuting: false, endExecutionTime: action.endExecutionTime };
        }
        case 'updateHistory':
            return { ...state, queryHistory: action.queryHistory };
        case 'setPageSize':
            return { ...state, pageSize: action.pageSize };
        case 'updateQueryResult':
            // A cleared execution ID also rejects results from a previous connection.
            if (!action.executionId || action.executionId !== state.currentExecutionId) {
                return state;
            }
            // `isEditMode` describes the query that produced `currentQueryResult` and is
            // refreshed in `executionStarted` / `updateQueryResult`. Typing in the editor
            // doesn't change the already-executed query, so we don't re-parse here.
            return {
                ...state,
                currentQueryResult: action.result,
                deletedRows: getDeletedRows(action.result, state.partitionKey, state.deletedDocumentIds),
                selectedRows: [],
                pageNumber: action.currentPage,
                pageSize: action.result.metadata.countPerPage || DEFAULT_PAGE_SIZE,
            };
        case 'documentsDeleted': {
            if (!action.executionId || action.executionId !== state.currentExecutionId || !action.documentIds.length) {
                return state;
            }

            const deletedDocumentIds = [...state.deletedDocumentIds, ...action.documentIds];

            return {
                ...state,
                deletedDocumentIds,
                deletedRows: getDeletedRows(state.currentQueryResult, state.partitionKey, deletedDocumentIds),
            };
        }
        case 'setTableViewMode':
            return { ...state, tableViewMode: action.mode };
        case 'setSelectedRows':
            return { ...state, selectedRows: action.selectedRows };
        case 'setQuerySelectedValue':
            return { ...state, querySelectedValue: action.selectedValue };
        case 'setCurrentQueryBlock':
            return { ...state, currentQueryBlock: action.currentQueryBlock };
        case 'setIsSurveyCandidate':
            return { ...state, isSurveyCandidate: action.isSurveyCandidate };
        case 'selectBucket':
            return { ...state, selectedThroughputBucket: action.throughputBucket };
        case 'updateThroughputBuckets':
            return {
                ...state,
                throughputBuckets: action.throughputBuckets,
                selectedThroughputBucket:
                    state.selectedThroughputBucket !== undefined &&
                    action.throughputBuckets?.[state.selectedThroughputBucket - 1]
                        ? state.selectedThroughputBucket
                        : undefined,
            };
        case 'setConnectionList':
            return { ...state, connectionList: action.connectionList };
        case 'setSchemaBasedOnQueries':
            return { ...state, isSchemaBasedOnQueries: action.isSchemaBasedOnQueries };
        case 'setContainerSchema':
            return { ...state, containerSchema: action.containerSchema };
        case 'setAIFeaturesEnabled':
            return { ...state, isAIFeaturesEnabled: action.isAIFeaturesEnabled };
        case 'setPriorityLevel':
            return { ...state, priorityLevel: action.priorityLevel };
    }
}
