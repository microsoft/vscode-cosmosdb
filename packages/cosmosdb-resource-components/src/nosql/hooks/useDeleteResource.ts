/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    useDeleteContainerWorkflow,
    useDeleteDatabaseWorkflow,
    type DeleteContainerControllerOf,
    type DeleteControllerBaseOf,
    type DeleteDatabaseControllerOf,
    type UseDeleteContainerOptions,
    type UseDeleteDatabaseOptions,
} from '../../shared/hooks/useDeleteResource.js';
import { type HostContext, type Translate } from '../core/index.js';
import { useResourceService, useTranslator } from './shared.js';

export { confirmationMatches, getDeleteFormErrorMessage } from '../../shared/hooks/useDeleteResource.js';
export type { DeleteFormText, PickerState } from '../../shared/hooks/useDeleteResource.js';
export type {
    DeleteContainerControllerOf,
    DeleteControllerBaseOf,
    DeleteDatabaseControllerOf,
    UseDeleteContainerOptions,
    UseDeleteDatabaseOptions,
};
export type DeleteControllerBase = DeleteControllerBaseOf<Translate>;
export type DeleteDatabaseController = DeleteDatabaseControllerOf<Translate>;
export type DeleteContainerController = DeleteContainerControllerOf<Translate>;

/** Headless "Delete Database" workflow (Data Explorer's `DeleteDatabaseConfirmationPanel`). */
export const useDeleteDatabase = (
    host: HostContext,
    options: UseDeleteDatabaseOptions = {},
): DeleteDatabaseController => useDeleteDatabaseWorkflow(host, useResourceService(host), useTranslator(host), options);

/** Headless "Delete Container" workflow (Data Explorer's `DeleteCollectionConfirmationPane`). */
export const useDeleteContainer = (
    host: HostContext,
    options: UseDeleteContainerOptions = {},
): DeleteContainerController =>
    useDeleteContainerWorkflow(host, useResourceService(host), useTranslator(host), options);
