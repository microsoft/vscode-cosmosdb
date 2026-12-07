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
    getCqlIdentifierWarning,
    getThroughputRangeError,
    isServerlessAccount,
    ManualThroughput,
    type HostContext,
    type ThroughputSetting,
    type Translate,
} from '../core/index.js';
import { useCassandraService, useTranslator } from './shared.js';

export interface UseCreateKeyspaceOptions extends UseCreateDatabaseOptions {
    /**
     * Opt in to shared (keyspace-level) throughput. The hook owns the value, validates it and submits it with the id;
     * the field is hidden on serverless accounts. Omitted: keyspace id only (Data Explorer parity, C4).
     */
    sharedThroughput?: boolean;
}

export interface CreateKeyspaceController extends CreateDatabaseControllerOf<Translate> {
    /** Field state for `CreateKeyspaceForm`; present only when opted in and the account supports it. */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}

export type DeleteKeyspaceController = DeleteDatabaseControllerOf<Translate>;
export type DeleteTableController = DeleteContainerControllerOf<Translate>;

export interface UseDeleteKeyspaceOptions extends Omit<UseDeleteDatabaseOptions, 'databaseId'> {
    /** The keyspace to delete. When set, the keyspace picker is hidden (Data Explorer's behaviour). */
    keyspaceId?: string;
}

export interface UseDeleteTableOptions extends Omit<UseDeleteContainerOptions, 'databaseId' | 'containerId'> {
    /** The table's keyspace. When set, the keyspace picker is hidden. */
    keyspaceId?: string;
    /** The table to delete. Ignored unless `keyspaceId` is also set; when both are set no picker is shown. */
    tableId?: string;
}

export { confirmationMatches, getDeleteFormErrorMessage };
export type { DeleteFormText, PickerState };

/**
 * F1: the keyspace id is trimmed like Add Table's (Δ3); Data Explorer sent it as typed. F2: unconventional CQL names
 * get the same non-blocking warning as in Add Table (C16).
 */
const keyspaceBehaviour: CreateDatabaseWorkflowBehaviour<Translate> = {
    trimId: true,
    getIdWarning: (id, t) => {
        const key = getCqlIdentifierWarning(id);
        return key && t(key);
    },
};

/**
 * Headless "New Keyspace" workflow: keyspace id only by default (C4), with opt-in hook-owned shared throughput.
 * Created through ARM on Entra ID sessions, through the host's Cosmos client otherwise (Data Explorer's
 * `AddDatabasePanel` routing).
 */
export const useCreateKeyspace = (
    host: HostContext,
    options: UseCreateKeyspaceOptions = {},
): CreateKeyspaceController => {
    const { sharedThroughput: sharedOptIn = false, ...workflowOptions } = options;
    const t = useTranslator(host);
    const [throughput, setThroughput] = useState<ThroughputSetting>();
    const latest = useRef<{ enabled: boolean; value?: ThroughputSetting }>({ enabled: false });

    const behaviour = useMemo<CreateDatabaseWorkflowBehaviour<Translate>>(
        () => ({
            ...keyspaceBehaviour,
            getThroughput: () => (latest.current.enabled ? latest.current.value : undefined),
            isExtraValid: () => {
                const { enabled, value } = latest.current;
                return !enabled || !value || !getThroughputRangeError(value);
            },
        }),
        [],
    );
    const controller = useCreateDatabaseWorkflow(host, useCassandraService(host), t, workflowOptions, behaviour);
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

/** Banner text of the New Keyspace form: load / submit failure, or the id error after a submit attempt. */
export const getKeyspaceFormErrorMessage = (controller: CreateKeyspaceController): string | undefined =>
    getDatabaseFormErrorMessage(controller);

/** Headless "Delete Keyspace" workflow (Data Explorer's `DeleteDatabaseConfirmationPanel`, keyspace wording). */
export const useDeleteKeyspace = (
    host: HostContext,
    options: UseDeleteKeyspaceOptions = {},
): DeleteKeyspaceController =>
    useDeleteDatabaseWorkflow(host, useCassandraService(host), useTranslator(host), {
        databaseId: options.keyspaceId,
        onDeleted: options.onDeleted,
    });

/** Headless "Delete Table" workflow (Data Explorer's `DeleteCollectionConfirmationPane`, table wording). */
export const useDeleteTable = (host: HostContext, options: UseDeleteTableOptions = {}): DeleteTableController =>
    useDeleteContainerWorkflow(host, useCassandraService(host), useTranslator(host), {
        databaseId: options.keyspaceId,
        containerId: options.tableId,
        onDeleted: options.onDeleted,
    });
