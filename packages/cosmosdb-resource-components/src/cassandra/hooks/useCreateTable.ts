/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
    buildCreateTableInput,
    createInitialTableFormState,
    getTableFormView,
    getThroughputCapErrorText,
    hasThroughputCap,
    ManualThroughput,
    tableFormReducer,
    validateTableForm,
    type CreatedEvent,
    type HostContext,
    type ResourceOperationError,
    type TableFormAction,
    type TableFormContext,
    type TableFormErrors,
    type TableFormState,
    type TableFormView,
    type Translate,
} from '../core/index.js';
import {
    isAbort,
    toCreateResourceError,
    useCassandraService,
    useIsMounted,
    useSubmitAbort,
    useTranslator,
    type LoadStatus,
} from './shared.js';

export interface UseCreateTableOptions {
    /** Preselect an existing keyspace (Data Explorer's keyspace context menu, deviation 2). */
    initialKeyspaceId?: string;
    /** Quick start: pre-fill a sample keyspace (`SampleKeyspace`, `SampleKeyspace_2`, …) and table and show the guide. */
    isQuickstart?: boolean;
    /** Called after a successful create; the host typically refreshes its tree and closes the panel. */
    onCreated?(event: CreatedEvent): void;
}

export interface CreateTableController {
    status: LoadStatus;
    loadError?: ResourceOperationError;
    reload(): void;
    t: Translate;
    /** Available once `status === "ready"`. */
    context?: TableFormContext;
    /** Only computed for free-tier accounts (free-tier note on the RU input). */
    isFirstResourceCreated?: boolean;
    state?: TableFormState;
    view?: TableFormView;
    errors?: TableFormErrors;
    dispatch(action: TableFormAction): void;
    /** True after the first submit attempt; UIs typically show field errors only from then on. */
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    submit(): Promise<CreatedEvent | undefined>;
}

type Action = TableFormAction | { type: 'init'; state: TableFormState };

const reducer = (state: TableFormState | undefined, action: Action): TableFormState | undefined => {
    if (action.type === 'init') {
        return action.state;
    }
    return state ? tableFormReducer(state, action) : state;
};

/**
 * Headless "Add Table" workflow: reads the account, the keyspaces with their throughput (so shared keyspaces are
 * detected, deviation 1) and, when the account has a throughput cap, the provisioned total; then owns form state,
 * validation and submission over the host's Cassandra proxy (Data Explorer) or ARM (Azure portal).
 */
export const useCreateTable = (host: HostContext, options: UseCreateTableOptions = {}): CreateTableController => {
    const service = useCassandraService(host);
    const t = useTranslator(host);
    const mounted = useIsMounted();
    const submitAbort = useSubmitAbort();
    const [status, setStatus] = useState<LoadStatus>('loading');
    const [loadError, setLoadError] = useState<ResourceOperationError>();
    const [context, setContext] = useState<TableFormContext>();
    const [isFirstResourceCreated, setIsFirstResourceCreated] = useState<boolean>();
    const [state, dispatchInternal] = useReducer(reducer, undefined);
    const [submitAttempted, setSubmitAttempted] = useState(false);
    const [isExecuting, setIsExecuting] = useState(false);
    const [submitError, setSubmitError] = useState<ResourceOperationError>();
    const [reloadToken, setReloadToken] = useState(0);

    const latest = useRef({ state, context, options });
    latest.current = { state, context, options };

    useEffect(() => {
        host.telemetry?.track({ name: 'CreateContainer', phase: 'open' });
        // Emit once per mount, like Data Explorer's panel-open trace.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setStatus('loading');
        setLoadError(undefined);
        (async () => {
            const account = await service.getAccount(signal);
            const keyspaces = await service.listDatabases({ includeOffers: true, signal });
            const provisionedThroughput = hasThroughputCap(account)
                ? await service.getProvisionedThroughput(signal)
                : undefined;
            const firstResourceCreated = account.enableFreeTier
                ? await service.isFirstResourceCreated(keyspaces, signal)
                : undefined;
            const loaded: TableFormContext = {
                account,
                keyspaces,
                provisionedThroughput,
                portalEnv: host.environment?.portalEnv,
                tableTransport: service.tableTransport,
                isQuickstart: latest.current.options.isQuickstart,
            };
            if (signal.aborted) {
                return;
            }
            setContext(loaded);
            setIsFirstResourceCreated(firstResourceCreated);
            dispatchInternal({
                type: 'init',
                state: createInitialTableFormState(loaded, {
                    initialKeyspaceId: latest.current.options.initialKeyspaceId,
                }),
            });
            setStatus('ready');
        })().catch((error: unknown) => {
            if (signal.aborted || isAbort(error)) {
                return;
            }
            setLoadError(toCreateResourceError(error));
            setStatus('error');
        });
        return () => controller.abort();
    }, [service, host, reloadToken]);

    const view = useMemo(() => (state && context ? getTableFormView(state, context) : undefined), [state, context]);
    const errors = useMemo(() => (state && context ? validateTableForm(state, context) : undefined), [state, context]);

    // A user edit clears the last submit failure; switching keyspace mode starts the validation over (the new picker
    // starts empty, so its "required" error waits for the next submit).
    const dispatch = useCallback((action: TableFormAction) => {
        setSubmitError(undefined);
        if (action.type === 'setKeyspaceMode') {
            setSubmitAttempted(false);
        }
        dispatchInternal(action);
    }, []);
    const reload = useCallback(() => setReloadToken((token) => token + 1), []);

    const submit = useCallback(async (): Promise<CreatedEvent | undefined> => {
        const { state: currentState, context: currentContext, options: currentOptions } = latest.current;
        if (!currentState || !currentContext) {
            return undefined;
        }
        setSubmitAttempted(true);
        if (!validateTableForm(currentState, currentContext).isValid) {
            return undefined;
        }
        setIsExecuting(true);
        setSubmitError(undefined);
        try {
            const event = await service.createTable(
                buildCreateTableInput(currentState, currentContext),
                submitAbort.next(),
            );
            if (mounted.current) {
                setIsExecuting(false);
            }
            currentOptions.onCreated?.(event);
            return event;
        } catch (error) {
            if (!mounted.current || isAbort(error)) {
                return undefined;
            }
            const typed = toCreateResourceError(error);
            if (typed.partial?.databaseCreated && typed.partial.databaseId) {
                // Deviation 12: the keyspace now exists, so a retry only creates the table.
                const keyspaceId = typed.partial.databaseId;
                setContext({ ...currentContext, keyspaces: [...currentContext.keyspaces, { id: keyspaceId }] });
                dispatchInternal({ type: 'setKeyspaceMode', mode: 'existing' });
                dispatchInternal({ type: 'selectKeyspace', keyspaceId });
            }
            setSubmitError(typed);
            setIsExecuting(false);
            return undefined;
        }
    }, [service, mounted, submitAbort]);

    return {
        status,
        loadError,
        reload,
        t,
        context,
        isFirstResourceCreated,
        state,
        view,
        errors,
        dispatch,
        submitAttempted,
        isExecuting,
        submitError,
        submit,
    };
};

/** Submit failure text; a failure after the keyspace was created says so (deviation 12). */
export const getTableSubmitErrorMessage = (controller: CreateTableController): string | undefined => {
    const error = controller.submitError;
    if (!error) {
        return undefined;
    }
    return error.partial?.databaseCreated
        ? controller.t('operations.partialSuccess', {
              databaseId: error.partial.databaseId,
              containerId: controller.state?.tableId.trim(),
              error: error.message,
          })
        : error.message;
};

/**
 * The single message a host shows in its panel error banner: the load or submit failure, or, after a submit attempt,
 * the first validation error.
 */
export const getTableFormErrorMessage = (controller: CreateTableController): string | undefined => {
    const { t, errors } = controller;
    if (controller.status === 'error') {
        return controller.loadError?.message;
    }
    if (controller.submitError) {
        return getTableSubmitErrorMessage(controller);
    }
    if (!controller.submitAttempted || !errors) {
        return undefined;
    }
    if (errors.form) {
        return t(errors.form);
    }
    if (errors.newKeyspaceId) {
        return t(errors.newKeyspaceId, { label: t('addDatabase.databaseIdLabel') });
    }
    if (errors.tableId) {
        return t(errors.tableId, { label: t('addTable.tableIdLabel') });
    }
    return getTableThroughputErrorMessage(controller);
};

/** Text under the throughput input: the cap breach always, range errors after a submit attempt. */
export const getTableThroughputErrorMessage = (controller: CreateTableController): string | undefined => {
    const { t, errors, view } = controller;
    if (!errors?.throughput || !view) {
        return undefined;
    }
    if (view.throughputCap.exceeded) {
        return getThroughputCapErrorText(t, view.throughputCap);
    }
    return controller.submitAttempted ? t(errors.throughput, { min: ManualThroughput.min }) : undefined;
};
