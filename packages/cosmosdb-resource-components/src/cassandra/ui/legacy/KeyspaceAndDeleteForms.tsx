/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { DELETE_CONTAINER_FORM_IDS, DELETE_DATABASE_FORM_IDS } from '../../../shared/ui/forms/DeleteForm.js';
import {
    LegacyCreateDatabaseFormBase,
    type LegacyCreateDatabaseFormProps,
} from '../../../shared/ui/legacy/CreateDatabaseForm.js';
import { LegacyDeleteFormBase } from '../../../shared/ui/legacy/DeleteForm.js';
import { type LegacyCreateDatabaseFormStyles, type LegacyDeleteFormStyles } from '../../../shared/ui/styles/types.js';
import {
    type CreateKeyspaceController,
    type DeleteKeyspaceController,
    type DeleteTableController,
} from '../../hooks/keyspaceAndDelete.js';

export interface LegacyCreateKeyspaceFormProps extends Omit<LegacyCreateDatabaseFormProps, 'controller' | 'styles'> {
    controller: CreateKeyspaceController;
    /** Class names per slot; `fields.databaseId` is passed to the keyspace id field. */
    styles?: LegacyCreateDatabaseFormStyles;
}

/**
 * Classic (Data Explorer parity) "New Keyspace" form: "Keyspace id" only (no shared throughput, C4), error and
 * free-tier banners, and the OK / Cancel footer. Behaviour comes from `useCreateKeyspace`.
 */
export const LegacyCreateKeyspaceForm: React.FunctionComponent<LegacyCreateKeyspaceFormProps> = (
    props: LegacyCreateKeyspaceFormProps,
) => <LegacyCreateDatabaseFormBase {...props} component="legacyCreateKeyspaceForm" />;

export interface LegacyDeleteKeyspaceFormProps {
    controller: DeleteKeyspaceController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field (`databasePicker` is the keyspace). */
    styles?: LegacyDeleteFormStyles;
}

export interface LegacyDeleteTableFormProps {
    controller: DeleteTableController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `databasePicker` / `containerPicker` are the keyspace and table pickers. */
    styles?: LegacyDeleteFormStyles;
}

/**
 * Classic (Data Explorer parity) "Delete Keyspace" form. With `keyspaceId` passed to `useDeleteKeyspace` it behaves
 * like Data Explorer's panel (read-only id with Copy, type-to-confirm, OK); without it a keyspace picker is shown
 * first. Same element ids as Data Explorer's panel.
 */
export const LegacyDeleteKeyspaceForm: React.FunctionComponent<LegacyDeleteKeyspaceFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteKeyspaceFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteKeyspaceForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/** Classic (Data Explorer parity) "Delete Table" form. Pickers are shown only for the ids not passed to `useDeleteTable`. */
export const LegacyDeleteTableForm: React.FunctionComponent<LegacyDeleteTableFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteTableFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteTableForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
