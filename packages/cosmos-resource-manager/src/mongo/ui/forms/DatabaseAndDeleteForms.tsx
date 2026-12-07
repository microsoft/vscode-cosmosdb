/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type SharedDatabaseThroughputOptions } from '../../../shared/ui/fields/sharedDatabaseThroughput.js';
import { SharedDatabaseThroughputField } from '../../../shared/ui/fields/SharedDatabaseThroughputField.js';
import { CreateDatabaseFormBase, type CreateDatabaseFormProps } from '../../../shared/ui/forms/CreateDatabaseForm.js';
import {
    DELETE_CONTAINER_FORM_IDS,
    DELETE_DATABASE_FORM_IDS,
    DeleteFormBase,
} from '../../../shared/ui/forms/DeleteForm.js';
import { type CreateDatabaseFormStyles, type DeleteFormStyles } from '../../../shared/ui/styles/types.js';
import { en } from '../../core/strings/index.js';
import {
    type CreateMongoDatabaseController,
    type DeleteCollectionController,
    type DeleteMongoDatabaseController,
} from '../../hooks/databaseAndDelete.js';

export type { SharedDatabaseThroughputOptions };

export interface CreateMongoDatabaseFormProps extends Omit<CreateDatabaseFormProps, 'controller' | 'styles'> {
    /** From `useCreateMongoDatabase`; its `sharedThroughput` field state renders when the hook opted in. */
    controller: CreateMongoDatabaseController;
    /** Class names per slot; `fields.databaseId` is passed to the name field. */
    styles?: CreateDatabaseFormStyles;
    /**
     * Host-controlled shared throughput; overrides the controller's. Prefer
     * `useCreateMongoDatabase({ sharedThroughput })`.
     */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}

/**
 * "New Database" form for MongoDB: "Database name" (shared database throughput only when opted in; Data Explorer never
 * offers it, K13), error and free-tier banners, and the Cancel / Review + create footer ("Recommended setup" design).
 * Behaviour comes from `useCreateMongoDatabase`.
 */
export const CreateMongoDatabaseForm: React.FunctionComponent<CreateMongoDatabaseFormProps> = ({
    sharedThroughput,
    ...props
}: CreateMongoDatabaseFormProps) => {
    const throughputOptions = sharedThroughput ?? props.controller.sharedThroughput;
    return (
        <CreateDatabaseFormBase {...props} component="createMongoDatabaseForm">
            {throughputOptions && (
                <SharedDatabaseThroughputField
                    t={props.controller.t}
                    options={throughputOptions}
                    isExecuting={props.controller.isExecuting}
                    defaultLabel={en['addDatabase.provisionSharedThroughput']}
                />
            )}
        </CreateDatabaseFormBase>
    );
};

export interface DeleteMongoDatabaseFormProps {
    controller: DeleteMongoDatabaseController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: DeleteFormStyles;
}

export interface DeleteCollectionFormProps {
    controller: DeleteCollectionController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `databasePicker` / `containerPicker` are the database and collection pickers. */
    styles?: DeleteFormStyles;
}

/**
 * "Delete Database" form for MongoDB. With `databaseId` passed to `useDeleteMongoDatabase` it shows the id with Copy
 * and the type-to-confirm input ("Recommended setup" design); without it a database picker is shown first.
 */
export const DeleteMongoDatabaseForm: React.FunctionComponent<DeleteMongoDatabaseFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteMongoDatabaseFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteMongoDatabaseForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/** "Delete Collection" form. Pickers are shown only for the ids not passed to `useDeleteCollection`. */
export const DeleteCollectionForm: React.FunctionComponent<DeleteCollectionFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteCollectionFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteCollectionForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
