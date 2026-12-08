/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { DELETE_CONTAINER_FORM_IDS, DELETE_DATABASE_FORM_IDS } from '../../../shared/ui/forms/DeleteForm.js';
import {
    LegacyDeleteFormBase,
    type LegacyDeleteContainerFormProps,
    type LegacyDeleteDatabaseFormProps,
} from '../../../shared/ui/legacy/DeleteForm.js';

export type { LegacyDeleteContainerFormProps, LegacyDeleteDatabaseFormProps };

/**
 * Classic (Data Explorer parity) "Delete Database" form (Azure Cosmos DB for NoSQL). With `databaseId` passed to
 * `useDeleteDatabase` it behaves like Data Explorer's panel (read-only id with Copy, type-to-confirm, OK); without it a
 * database picker is shown first.
 */
export const LegacyDeleteDatabaseForm: React.FunctionComponent<LegacyDeleteDatabaseFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteDatabaseFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteDatabaseForm"
        ids={DELETE_DATABASE_FORM_IDS}
    />
);

/**
 * Classic (Data Explorer parity) "Delete Container" form. Pickers are shown only for the ids not passed to
 * `useDeleteContainer`.
 */
export const LegacyDeleteContainerForm: React.FunctionComponent<LegacyDeleteContainerFormProps> = ({
    controller,
    onCancel,
    styles,
}: LegacyDeleteContainerFormProps) => (
    <LegacyDeleteFormBase
        controller={controller}
        onCancel={onCancel}
        styles={styles}
        component="legacyDeleteContainerForm"
        ids={DELETE_CONTAINER_FORM_IDS}
    />
);
