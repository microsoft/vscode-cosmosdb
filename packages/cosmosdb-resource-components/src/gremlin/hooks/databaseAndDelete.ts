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
import { useGremlinService, useTranslator } from './shared.js';

export interface UseCreateGremlinDatabaseOptions extends UseCreateDatabaseOptions {
    /**
     * Opt in to shared (database-level) throughput. The hook owns the value, validates it and submits it with the id;
     * the field is hidden on serverless accounts. Omitted: database id only (Data Explorer parity, K8).
     */
    sharedThroughput?: boolean;
}

export interface CreateGremlinDatabaseController extends CreateDatabaseControllerOf<Translate> {
    /** Field state for `CreateGremlinDatabaseForm`; present only when opted in and the account supports it. */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}
export type DeleteGremlinDatabaseController = DeleteDatabaseControllerOf<Translate>;
export type DeleteGraphController = DeleteContainerControllerOf<Translate>;
export type UseDeleteGremlinDatabaseOptions = UseDeleteDatabaseOptions;

export interface UseDeleteGraphOptions extends Omit<UseDeleteContainerOptions, 'containerId'> {
    /** The graph to delete. Ignored unless `databaseId` is also set; when both are set no picker is shown. */
    graphId?: string;
}

export { confirmationMatches, getDeleteFormErrorMessage };
export type { DeleteFormText, PickerState };

/**
 * Headless "New Database" workflow for Apache Gremlin: database id submitted as typed (Data Explorer's
 * `AddDatabasePanel`, K8), with opt-in hook-owned shared throughput. Created through ARM on Entra ID sessions, through
 * the host's Cosmos client otherwise.
 */
export const useCreateGremlinDatabase = (
    host: HostContext,
    options: UseCreateGremlinDatabaseOptions = {},
): CreateGremlinDatabaseController => {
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
    const controller = useCreateDatabaseWorkflow(host, useGremlinService(host), t, workflowOptions, behaviour);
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
export const getGremlinDatabaseFormErrorMessage = (controller: CreateGremlinDatabaseController): string | undefined =>
    getDatabaseFormErrorMessage(controller);

/** Headless "Delete Database" workflow (Data Explorer's `DeleteDatabaseConfirmationPanel`). */
export const useDeleteGremlinDatabase = (
    host: HostContext,
    options: UseDeleteGremlinDatabaseOptions = {},
): DeleteGremlinDatabaseController =>
    useDeleteDatabaseWorkflow(host, useGremlinService(host), useTranslator(host), {
        databaseId: options.databaseId,
        onDeleted: options.onDeleted,
    });

/** Headless "Delete Graph" workflow (Data Explorer's `DeleteCollectionConfirmationPane`). */
export const useDeleteGraph = (host: HostContext, options: UseDeleteGraphOptions = {}): DeleteGraphController =>
    useDeleteContainerWorkflow(host, useGremlinService(host), useTranslator(host), {
        databaseId: options.databaseId,
        containerId: options.graphId,
        onDeleted: options.onDeleted,
    });
