/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
    confirmationMatches,
    getDeleteFormErrorMessage,
    getKeyspaceFormErrorMessage,
    useCreateKeyspace,
    useDeleteKeyspace,
    useDeleteTable,
} from './keyspaceAndDelete.js';
export type {
    CreateKeyspaceController,
    DeleteFormText,
    DeleteKeyspaceController,
    DeleteTableController,
    PickerState,
    UseCreateKeyspaceOptions,
    UseDeleteKeyspaceOptions,
    UseDeleteTableOptions,
} from './keyspaceAndDelete.js';
export {
    getTableFormErrorMessage,
    getTableSubmitErrorMessage,
    getTableThroughputErrorMessage,
    useCreateTable,
} from './useCreateTable.js';
export type { CreateTableController, UseCreateTableOptions } from './useCreateTable.js';
export type { LoadStatus } from './shared.js';
export type { CreateDatabaseControllerOf, UseCreateDatabaseOptions } from '../../shared/hooks/useCreateDatabase.js';
export type {
    DeleteContainerControllerOf,
    DeleteControllerBaseOf,
    DeleteDatabaseControllerOf,
} from '../../shared/hooks/useDeleteResource.js';
