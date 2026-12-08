/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import {
    DELETE_CONTAINER_FORM_IDS,
    DELETE_DATABASE_FORM_IDS,
    DeleteFormBase,
    type DeleteContainerFormProps,
    type DeleteDatabaseFormProps,
} from '../../../shared/ui/forms/DeleteForm.js';

export type { DeleteContainerFormProps, DeleteDatabaseFormProps };

/**
 * "Delete Database" form (Azure Cosmos DB for NoSQL). With `databaseId` passed to `useDeleteDatabase` it
 * shows the id with Copy and the type-to-confirm input ("Recommended setup" design); without it a database picker is
 * shown first.
 */
export const DeleteDatabaseForm: React.FunctionComponent<DeleteDatabaseFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteDatabaseFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteDatabaseForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/**
 * "Delete Container" form. Pickers are shown only for the ids not passed to `useDeleteContainer`.
 */
export const DeleteContainerForm: React.FunctionComponent<DeleteContainerFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteContainerFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteContainerForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
