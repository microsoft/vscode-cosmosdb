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
    type CreateMongoDatabaseController,
    type DeleteCollectionController,
    type DeleteMongoDatabaseController,
} from '../../hooks/databaseAndDelete.js';

export interface LegacyCreateMongoDatabaseFormProps extends Omit<
    LegacyCreateDatabaseFormProps,
    'controller' | 'styles'
> {
    controller: CreateMongoDatabaseController;
    /** Class names per slot; `fields.databaseId` is passed to the database id field. */
    styles?: LegacyCreateDatabaseFormStyles;
}

/**
 * Classic (Data Explorer parity) "New Database" form for MongoDB: "Database id" only (no shared throughput, as in Data
 * Explorer), error and free-tier banners, and the OK / Cancel footer. Behaviour comes from `useCreateMongoDatabase`.
 */
export const LegacyCreateMongoDatabaseForm: React.FunctionComponent<LegacyCreateMongoDatabaseFormProps> = (
    props: LegacyCreateMongoDatabaseFormProps,
) => <LegacyCreateDatabaseFormBase {...props} component="legacyCreateMongoDatabaseForm" />;

export interface LegacyDeleteMongoDatabaseFormProps {
    controller: DeleteMongoDatabaseController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyDeleteFormStyles;
}

export interface LegacyDeleteCollectionFormProps {
    controller: DeleteCollectionController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Class names per slot; `databasePicker` / `containerPicker` are the database and collection pickers. */
    styles?: LegacyDeleteFormStyles;
}

/**
 * Classic (Data Explorer parity) "Delete Database" form for MongoDB. With `databaseId` passed to
 * `useDeleteMongoDatabase` it behaves like Data Explorer's panel (read-only id with Copy, type-to-confirm, OK); without
 * it a database picker is shown first.
 */
export const LegacyDeleteMongoDatabaseForm: React.FunctionComponent<LegacyDeleteMongoDatabaseFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteMongoDatabaseFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteMongoDatabaseForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/** Classic (Data Explorer parity) "Delete Collection" form. Pickers are shown only for the ids not passed to `useDeleteCollection`. */
export const LegacyDeleteCollectionForm: React.FunctionComponent<LegacyDeleteCollectionFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteCollectionFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteCollectionForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
