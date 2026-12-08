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
    sumOfferThroughput,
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
    useIsMounted,
    useSubmitAbort,
    useTablesService,
    useTranslator,
    type LoadStatus,
} from './shared.js';

export interface UseCreateTablesTableOptions {
    /**
     * Quick start: pre-fill the sample table `SampleTable` with autoscale throughput up to 1,000 RU/s;
     * `CreateTablesTableForm` adds the step-by-step guide. Every value stays editable.
     */
    isQuickstart?: boolean;
    /** Called after a successful create; the host typically refreshes its tree and closes the panel. */
    onCreated?(event: CreatedEvent): void;
}

export interface CreateTablesTableController {
    status: LoadStatus;
    loadError?: ResourceOperationError;
    reload(): void;
    t: Translate;
    /** Available once `status === "ready"`. */
    context?: TableFormContext;
    /** Only computed for free-tier accounts (selects the free-tier banner text and tooltip). */
    isFirstResourceCreated?: boolean;
    state?: TableFormState;
    view?: TableFormView;
    errors?: TableFormErrors;
    dispatch(action: TableFormAction): void;
    /** True after the first submit attempt; UIs typically show field errors only from then on. */
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    /** Validates and creates the table; resolves `undefined` when validation fails or the create fails. */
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
 * Headless "New Table" workflow (Azure Cosmos DB for Table): reads the account, the `TablesDB` state (so a shared
 * `TablesDB` is detected) and, when the account has a throughput cap, every table's throughput; then owns form state,
 * validation and submission over ARM or the host's Cosmos DB client. The database is always `TablesDB`.
 */
export const useCreateTablesTable = (
    host: HostContext,
    options: UseCreateTablesTableOptions = {},
): CreateTablesTableController => {
    const service = useTablesService(host);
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
            const hasCap = hasThroughputCap(account);
            const { tablesDb, tables } = await service.readTables({ includeTableOffers: hasCap, signal });
            const loaded: TableFormContext = {
                account,
                tablesDb,
                tables,
                provisionedThroughput: hasCap
                    ? sumOfferThroughput([tablesDb.offer, ...tables.map((table) => table.offer)])
                    : undefined,
                portalEnv: host.environment?.portalEnv,
                isQuickstart: latest.current.options.isQuickstart,
            };
            if (signal.aborted) {
                return;
            }
            setContext(loaded);
            // Data Explorer's rule: a database with throughput or any container already exists.
            setIsFirstResourceCreated(account.enableFreeTier ? !!tablesDb.offer || tables.length > 0 : undefined);
            dispatchInternal({ type: 'init', state: createInitialTableFormState(loaded) });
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

    // A user edit clears the last submit failure.
    const dispatch = useCallback((action: TableFormAction) => {
        setSubmitError(undefined);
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
            setSubmitError(toCreateResourceError(error));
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

/** Submit failure text. */
export const getTableSubmitErrorMessage = (controller: CreateTablesTableController): string | undefined =>
    controller.submitError?.message;

/**
 * Text under the throughput input: the 10,000 RU/s table limit and the cap breach, always (Data Explorer shows them
 * as soon as the value is typed); range errors after a submit attempt.
 */
export const getTableThroughputErrorMessage = (controller: CreateTablesTableController): string | undefined => {
    const { t, errors, view } = controller;
    if (!view || !errors?.throughput) {
        return undefined;
    }
    if (view.unshardedCapExceeded) {
        return t('addCollection.unshardedMaxRuError');
    }
    if (view.throughputCap.exceeded) {
        return getThroughputCapErrorText(t, view.throughputCap);
    }
    return controller.submitAttempted ? t(errors.throughput, { min: ManualThroughput.min }) : undefined;
};

/**
 * The single message a host shows in its panel error banner: the load or submit failure, or, after a submit attempt,
 * the first validation error.
 */
export const getTableFormErrorMessage = (controller: CreateTablesTableController): string | undefined => {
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
    if (errors.tableId) {
        return t(errors.tableId, {
            label: t('addCollection.collectionIdLabel', { collectionName: t('panel.containerLabel') }),
        });
    }
    return getTableThroughputErrorMessage(controller);
};
