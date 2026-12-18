/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useRef, useState } from 'react';
import {
    getThroughputRangeError,
    isServerlessAccount,
    ManualThroughput,
    type ThroughputSetting,
} from '../../shared/core/index.js';
import {
    useCreateDatabaseWorkflow,
    type CreateDatabaseControllerOf,
    type CreateDatabaseWorkflowBehaviour,
    type UseCreateDatabaseOptions as BaseUseCreateDatabaseOptions,
} from '../../shared/hooks/useCreateDatabase.js';
import { type SharedDatabaseThroughputOptions } from '../../shared/ui/fields/sharedDatabaseThroughput.js';
import { type HostContext, type Translate } from '../core/index.js';
import { useResourceService, useTranslator } from './shared.js';

export type { BaseUseCreateDatabaseOptions, CreateDatabaseControllerOf };

export interface UseCreateDatabaseOptions extends BaseUseCreateDatabaseOptions {
    /**
     * Opt in to shared (database-level) throughput. The hook owns the value, validates it and submits it with the id;
     * the field is hidden on serverless accounts. Omitted: id only (Data Explorer parity).
     */
    sharedThroughput?: boolean;
}

export interface CreateDatabaseController extends CreateDatabaseControllerOf<Translate> {
    /** Field state for `CreateDatabaseForm`; present only when opted in and the account supports it. */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}

/** Headless "New Database" workflow: id only by default, with opt-in hook-owned shared throughput. */
export const useCreateDatabase = (
    host: HostContext,
    options: UseCreateDatabaseOptions = {},
): CreateDatabaseController => {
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
    const controller = useCreateDatabaseWorkflow(host, useResourceService(host), t, workflowOptions, behaviour);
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
