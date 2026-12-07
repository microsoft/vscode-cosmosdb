/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    confirmationMatches,
    getDeleteFormErrorMessage,
    useDeleteContainerWorkflow,
    type DeleteContainerControllerOf,
    type DeleteFormText,
    type PickerState,
    type UseDeleteContainerOptions,
} from '../../shared/hooks/useDeleteResource.js';
import { TABLES_DATABASE_ID, type HostContext, type Translate } from '../core/index.js';
import { useTablesService, useTranslator } from './shared.js';

export type DeleteTablesTableController = DeleteContainerControllerOf<Translate>;

export interface UseDeleteTablesTableOptions extends Pick<UseDeleteContainerOptions, 'onDeleted'> {
    /** The table to delete. When set no picker is shown (Data Explorer); otherwise a table picker lists every table. */
    tableId?: string;
}

export { confirmationMatches, getDeleteFormErrorMessage };
export type { DeleteFormText, PickerState };

/**
 * Headless "Delete Table" workflow (Data Explorer's `DeleteCollectionConfirmationPane`). The database is always
 * `TablesDB`, so there is never a database picker. There is no Delete Database for Tables (T29).
 */
export const useDeleteTablesTable = (
    host: HostContext,
    options: UseDeleteTablesTableOptions = {},
): DeleteTablesTableController =>
    useDeleteContainerWorkflow(host, useTablesService(host), useTranslator(host), {
        databaseId: TABLES_DATABASE_ID,
        containerId: options.tableId,
        onDeleted: options.onDeleted,
    });
