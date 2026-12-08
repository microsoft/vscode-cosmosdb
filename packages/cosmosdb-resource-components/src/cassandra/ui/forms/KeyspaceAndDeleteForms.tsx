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
    type CreateKeyspaceController,
    type DeleteKeyspaceController,
    type DeleteTableController,
} from '../../hooks/keyspaceAndDelete.js';

export type { SharedDatabaseThroughputOptions };

export interface CreateKeyspaceFormProps extends Omit<CreateDatabaseFormProps, 'controller' | 'styles'> {
    /** From `useCreateKeyspace`; its `sharedThroughput` field state renders when the hook opted in. */
    controller: CreateKeyspaceController;
    /** Class names per slot; `fields.databaseId` is passed to the name field. */
    styles?: CreateDatabaseFormStyles;
    /** Host-controlled shared throughput; overrides the controller's. Prefer `useCreateKeyspace({ sharedThroughput })`. */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}

/**
 * "New Keyspace" form: "Keyspace name" (shared keyspace throughput only when opted in, C4), error and free-tier
 * banners, and the Cancel / Review + create footer ("Recommended setup" design). Behaviour comes from
 * `useCreateKeyspace`.
 */
export const CreateKeyspaceForm: React.FunctionComponent<CreateKeyspaceFormProps> = ({
    sharedThroughput,
    ...props
}: CreateKeyspaceFormProps) => {
    const throughputOptions = sharedThroughput ?? props.controller.sharedThroughput;
    return (
        <CreateDatabaseFormBase {...props} component="createKeyspaceForm">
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

export interface DeleteKeyspaceFormProps {
    controller: DeleteKeyspaceController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field (`databasePicker` is the keyspace). */
    styles?: DeleteFormStyles;
}

export interface DeleteTableFormProps {
    controller: DeleteTableController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `databasePicker` / `containerPicker` are the keyspace and table pickers. */
    styles?: DeleteFormStyles;
}

/**
 * "Delete Keyspace" form. With `keyspaceId` passed to `useDeleteKeyspace` it shows the id with Copy and the
 * type-to-confirm input ("Recommended setup" design); without it a keyspace picker is shown first. Same element ids as
 * Data Explorer's panel.
 */
export const DeleteKeyspaceForm: React.FunctionComponent<DeleteKeyspaceFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteKeyspaceFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteKeyspaceForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/** "Delete Table" form. Pickers are shown only for the ids not passed to `useDeleteTable`. */
export const DeleteTableForm: React.FunctionComponent<DeleteTableFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteTableFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteTableForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
