/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { useCreateContainer } from './useCreateContainer.js';
export type { CreateContainerController, UseCreateContainerOptions } from './useCreateContainer.js';
export { useCreateDatabase } from './useCreateDatabase.js';
export type {
    BaseUseCreateDatabaseOptions,
    CreateDatabaseController,
    CreateDatabaseControllerOf,
    UseCreateDatabaseOptions,
} from './useCreateDatabase.js';
export {
    confirmationMatches,
    getDeleteFormErrorMessage,
    useDeleteContainer,
    useDeleteDatabase,
} from './useDeleteResource.js';
export type {
    DeleteContainerController,
    DeleteContainerControllerOf,
    DeleteControllerBase,
    DeleteControllerBaseOf,
    DeleteDatabaseController,
    DeleteDatabaseControllerOf,
    DeleteFormText,
    PickerState,
    UseDeleteContainerOptions,
    UseDeleteDatabaseOptions,
} from './useDeleteResource.js';
export type { LoadStatus } from './shared.js';
export { getContainerFormErrorMessage, getDatabaseFormErrorMessage, getThroughputErrorMessage } from './formError.js';
