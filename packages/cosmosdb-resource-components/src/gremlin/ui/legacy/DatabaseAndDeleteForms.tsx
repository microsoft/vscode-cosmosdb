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
    type CreateGremlinDatabaseController,
    type DeleteGraphController,
    type DeleteGremlinDatabaseController,
} from '../../hooks/databaseAndDelete.js';

export interface LegacyCreateGremlinDatabaseFormProps extends Omit<
    LegacyCreateDatabaseFormProps,
    'controller' | 'styles'
> {
    controller: CreateGremlinDatabaseController;
    /** Class names per slot; `fields.databaseId` is passed to the database id field. */
    styles?: LegacyCreateDatabaseFormStyles;
}

/**
 * Classic (Data Explorer parity) "New Database" form for Apache Gremlin: "Database id" only (no shared throughput, as
 * in Data Explorer), error and free-tier banners, and the OK / Cancel footer. Behaviour comes from
 * `useCreateGremlinDatabase`.
 */
export const LegacyCreateGremlinDatabaseForm: React.FunctionComponent<LegacyCreateGremlinDatabaseFormProps> = (
    props: LegacyCreateGremlinDatabaseFormProps,
) => <LegacyCreateDatabaseFormBase {...props} component="legacyCreateGremlinDatabaseForm" />;

export interface LegacyDeleteGremlinDatabaseFormProps {
    controller: DeleteGremlinDatabaseController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyDeleteFormStyles;
}

export interface LegacyDeleteGraphFormProps {
    controller: DeleteGraphController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `databasePicker` / `containerPicker` are the database and graph pickers. */
    styles?: LegacyDeleteFormStyles;
}

/**
 * Classic (Data Explorer parity) "Delete Database" form for Apache Gremlin. With `databaseId` passed to
 * `useDeleteGremlinDatabase` it behaves like Data Explorer's panel (read-only id with Copy, type-to-confirm, OK);
 * without it a database picker is shown first.
 */
export const LegacyDeleteGremlinDatabaseForm: React.FunctionComponent<LegacyDeleteGremlinDatabaseFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteGremlinDatabaseFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteGremlinDatabaseForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/** Classic (Data Explorer parity) "Delete Graph" form. Pickers are shown only for the ids not passed to `useDeleteGraph`. */
export const LegacyDeleteGraphForm: React.FunctionComponent<LegacyDeleteGraphFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteGraphFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteGraphForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
