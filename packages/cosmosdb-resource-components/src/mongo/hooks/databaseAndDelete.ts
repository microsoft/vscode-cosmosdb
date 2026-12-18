/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useRef, useState } from 'react';
import {
    getDatabaseFormErrorMessage,
    useCreateDatabaseWorkflow,
    type CreateDatabaseControllerOf,
    type CreateDatabaseWorkflowBehaviour,
    type UseCreateDatabaseOptions,
} from '../../shared/hooks/useCreateDatabase.js';
import {
    confirmationMatches,
    getDeleteFormErrorMessage,
    useDeleteContainerWorkflow,
    useDeleteDatabaseWorkflow,
    type DeleteContainerControllerOf,
    type DeleteDatabaseControllerOf,
    type DeleteFormText,
    type PickerState,
    type UseDeleteContainerOptions,
    type UseDeleteDatabaseOptions,
} from '../../shared/hooks/useDeleteResource.js';
import { type SharedDatabaseThroughputOptions } from '../../shared/ui/fields/sharedDatabaseThroughput.js';
import {
    getThroughputRangeError,
    isServerlessAccount,
    ManualThroughput,
    type HostContext,
    type ThroughputSetting,
    type Translate,
} from '../core/index.js';
import { useMongoService, useTranslator } from './shared.js';

export interface UseCreateMongoDatabaseOptions extends UseCreateDatabaseOptions {
    /**
     * Opt in to shared (database-level) throughput. The hook owns the value, validates it and submits it with the id;
     * the field is hidden on serverless accounts. Omitted: database id only (Data Explorer parity, K13).
     */
    sharedThroughput?: boolean;
}

export interface CreateMongoDatabaseController extends CreateDatabaseControllerOf<Translate> {
    /** Field state for `CreateMongoDatabaseForm`; present only when opted in and the account supports it. */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}
export type DeleteMongoDatabaseController = DeleteDatabaseControllerOf<Translate>;
export type DeleteCollectionController = DeleteContainerControllerOf<Translate>;
export type UseDeleteMongoDatabaseOptions = UseDeleteDatabaseOptions;

export interface UseDeleteCollectionOptions extends Omit<UseDeleteContainerOptions, 'containerId'> {
    /** The collection to delete. Ignored unless `databaseId` is also set; when both are set no picker is shown. */
    collectionId?: string;
}

export { confirmationMatches, getDeleteFormErrorMessage };
export type { DeleteFormText, PickerState };

/**
 * Headless "New Database" workflow for MongoDB: database id submitted as typed (Data Explorer's `AddDatabasePanel`,
 * K13), with opt-in hook-owned shared throughput (`sharedThroughput: true`; Data Explorer never offers it). Created
 * through ARM on Entra ID sessions, through the host's Cosmos client otherwise.
 */
export const useCreateMongoDatabase = (
    host: HostContext,
    options: UseCreateMongoDatabaseOptions = {},
): CreateMongoDatabaseController => {
    const { sharedThroughput: sharedOptIn = false, ...workflowOptions } = options;
    const t = useTranslator(host);
    const [throughput, setThroughput] = useState<ThroughputSetting>();
    const latest = useRef<{ enabled: boolean; value?: ThroughputSetting }>({ enabled: false });

    const behaviour = useMemo<CreateDatabaseWorkflowBehaviour<Translate>>(
        () => ({
            getThroughput: () => (latest.current.enabled ? latest.current.value : undefined),
            isExtraValid: () => {
                const { enabled, value } = latest.current;
                return !enabled || !value || !getThroughputRangeError(value);
            },
        }),
        [],
    );
    const controller = useCreateDatabaseWorkflow(host, useMongoService(host), t, workflowOptions, behaviour);
    const enabled =
        sharedOptIn &&
        controller.status === 'ready' &&
        !!controller.account &&
        !isServerlessAccount(controller.account);
    latest.current = { enabled, value: throughput };

    if (!enabled) {
        return controller;
    }
    const rangeError = throughput ? getThroughputRangeError(throughput) : undefined;
    return {
        ...controller,
        sharedThroughput: {
            value: throughput,
            onChange: setThroughput,
            errorMessage:
                controller.submitAttempted && rangeError ? t(rangeError, { min: ManualThroughput.min }) : undefined,
            label: t('addDatabase.provisionSharedThroughput'),
        },
    };
};

/** Banner text of the New Database form: load / submit failure, or the id error after a submit attempt. */
export const getMongoDatabaseFormErrorMessage = (controller: CreateMongoDatabaseController): string | undefined =>
    getDatabaseFormErrorMessage(controller);

/** Headless "Delete Database" workflow (Data Explorer's `DeleteDatabaseConfirmationPanel`). */
export const useDeleteMongoDatabase = (
    host: HostContext,
    options: UseDeleteMongoDatabaseOptions = {},
): DeleteMongoDatabaseController =>
    useDeleteDatabaseWorkflow(host, useMongoService(host), useTranslator(host), {
        databaseId: options.databaseId,
        onDeleted: options.onDeleted,
    });

/** Headless "Delete Collection" workflow (Data Explorer's `DeleteCollectionConfirmationPane`). */
export const useDeleteCollection = (
    host: HostContext,
    options: UseDeleteCollectionOptions = {},
): DeleteCollectionController =>
    useDeleteContainerWorkflow(host, useMongoService(host), useTranslator(host), {
        databaseId: options.databaseId,
        containerId: options.collectionId,
        onDeleted: options.onDeleted,
    });
