/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { DELETE_CONTAINER_FORM_IDS, DeleteFormBase } from '../../../shared/ui/forms/DeleteForm.js';
import { type DeleteFormStyles } from '../../../shared/ui/styles/types.js';
import { type DeleteTablesTableController } from '../../hooks/useDeleteTablesTable.js';

export interface DeleteTablesTableFormProps {
    controller: DeleteTablesTableController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `containerPicker` is the table picker (shown only without `tableId`). */
    styles?: DeleteFormStyles;
}

/**
 * "Delete Table" form. With `tableId` passed to `useDeleteTablesTable` it shows the id with Copy, type-to-confirm and
 * feedback ("Recommended setup" design); without it a table picker is shown first. There is never a database picker:
 * every table lives in `TablesDB`.
 */
export const DeleteTablesTableForm: React.FunctionComponent<DeleteTablesTableFormProps> = ({
    controller,
    onCancel,
    styles,
}: DeleteTablesTableFormProps) => (
    <DeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="deleteTablesTableForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
