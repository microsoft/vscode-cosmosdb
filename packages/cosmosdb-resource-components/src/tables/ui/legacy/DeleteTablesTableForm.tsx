/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { DELETE_CONTAINER_FORM_IDS } from '../../../shared/ui/forms/DeleteForm.js';
import { LegacyDeleteFormBase } from '../../../shared/ui/legacy/DeleteForm.js';
import { type LegacyDeleteFormStyles } from '../../../shared/ui/styles/types.js';
import { type DeleteTablesTableController } from '../../hooks/useDeleteTablesTable.js';

export interface LegacyDeleteTablesTableFormProps {
    controller: DeleteTablesTableController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `containerPicker` is the table picker (shown only without `tableId`). */
    styles?: LegacyDeleteFormStyles;
}

/**
 * Classic (Data Explorer parity) "Delete Table" form. With `tableId` passed to `useDeleteTablesTable` it behaves like
 * Data Explorer's panel (read-only id with Copy, type-to-confirm, feedback, OK); without it a table picker is shown
 * first. There is never a database picker: every table lives in `TablesDB`.
 */
export const LegacyDeleteTablesTableForm: React.FunctionComponent<LegacyDeleteTablesTableFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteTablesTableFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteTablesTableForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
