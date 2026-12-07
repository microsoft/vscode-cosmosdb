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
    type CreateGremlinDatabaseController,
    type DeleteGraphController,
    type DeleteGremlinDatabaseController,
} from '../../hooks/databaseAndDelete.js';

export type { SharedDatabaseThroughputOptions };

export interface CreateGremlinDatabaseFormProps extends Omit<CreateDatabaseFormProps, 'controller' | 'styles'> {
    /** From `useCreateGremlinDatabase`; its `sharedThroughput` field state renders when the hook opted in. */
    controller: CreateGremlinDatabaseController;
    /** Class names per slot; `fields.databaseId` is passed to the name field. */
    styles?: CreateDatabaseFormStyles;
    /**
     * Host-controlled shared throughput; overrides the controller's. Prefer
     * `useCreateGremlinDatabase({ sharedThroughput })`.
     */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}

/**
 * "New Database" form for Apache Gremlin: "Database name" (shared database throughput only when opted in, K8), error
 * and free-tier banners, and the Cancel / Review + create footer ("Recommended setup" design). Behaviour comes from
 * `useCreateGremlinDatabase`.
 */
export const CreateGremlinDatabaseForm: React.FunctionComponent<CreateGremlinDatabaseFormProps> = ({
    sharedThroughput,
    ...props
}: CreateGremlinDatabaseFormProps) => {
    const throughputOptions = sharedThroughput ?? props.controller.sharedThroughput;
    return (
        <CreateDatabaseFormBase {...props} component="createGremlinDatabaseForm">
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

export interface DeleteGremlinDatabaseFormProps {
    controller: DeleteGremlinDatabaseController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: DeleteFormStyles;
}

export interface DeleteGraphFormProps {
    controller: DeleteGraphController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `databasePicker` / `containerPicker` are the database and graph pickers. */
    styles?: DeleteFormStyles;
}

/**
 * "Delete Database" form for Apache Gremlin. With `databaseId` passed to `useDeleteGremlinDatabase` it
 * shows the id with Copy and the type-to-confirm input ("Recommended setup" design); without it a database picker is
 * shown first.
 */
export const DeleteGremlinDatabaseForm: React.FunctionComponent<DeleteGremlinDatabaseFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteGremlinDatabaseFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteGremlinDatabaseForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/** "Delete Graph" form. Pickers are shown only for the ids not passed to `useDeleteGraph`. */
export const DeleteGraphForm: React.FunctionComponent<DeleteGraphFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteGraphFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteGraphForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
