/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
    confirmationMatches,
    getDeleteFormErrorMessage,
    getMongoDatabaseFormErrorMessage,
    useCreateMongoDatabase,
    useDeleteCollection,
    useDeleteMongoDatabase,
} from './databaseAndDelete.js';
export type {
    CreateMongoDatabaseController,
    DeleteCollectionController,
    DeleteFormText,
    DeleteMongoDatabaseController,
    PickerState,
    UseCreateMongoDatabaseOptions,
    UseDeleteCollectionOptions,
    UseDeleteMongoDatabaseOptions,
} from './databaseAndDelete.js';
export {
    getCollectionFormErrorMessage,
    getCollectionSubmitErrorMessage,
    getCollectionThroughputErrorMessage,
    useCreateCollection,
} from './useCreateCollection.js';
export type { CreateCollectionController, UseCreateCollectionOptions } from './useCreateCollection.js';
export type { LoadStatus } from './shared.js';
export type { CreateDatabaseControllerOf, UseCreateDatabaseOptions } from '../../shared/hooks/useCreateDatabase.js';
export type {
    DeleteContainerControllerOf,
    DeleteControllerBaseOf,
    DeleteDatabaseControllerOf,
} from '../../shared/hooks/useDeleteResource.js';
