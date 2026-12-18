/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
    buildCreateGraphInput,
    createInitialGraphFormState,
    getGraphFormView,
    getThroughputCapErrorText,
    graphFormReducer,
    hasThroughputCap,
    ManualThroughput,
    validateGraphForm,
    type CreatedEvent,
    type GraphFormAction,
    type GraphFormContext,
    type GraphFormErrors,
    type GraphFormState,
    type GraphFormView,
    type HostContext,
    type ResourceOperationError,
    type Translate,
} from '../core/index.js';
import {
    isAbort,
    toCreateResourceError,
    useGremlinService,
    useIsMounted,
    useSubmitAbort,
    useTranslator,
    type LoadStatus,
} from './shared.js';

export interface UseCreateGraphOptions {
    /** Preselect an existing database (Data Explorer's database context menu). */
    initialDatabaseId?: string;
    /**
     * Quick start: pre-fill Data Explorer's sample database `SampleDB`, graph `Persons`, partition key `/name` and manual
     * 400 RU/s; `CreateGraphForm` adds the step-by-step guide. Every value stays editable.
     */
    isQuickstart?: boolean;
    /** Called after a successful create; the host typically refreshes its tree and closes the panel. */
    onCreated?(event: CreatedEvent): void;
}

export interface CreateGraphController {
    status: LoadStatus;
    loadError?: ResourceOperationError;
    reload(): void;
    t: Translate;
    /** Available once `status === "ready"`. */
    context?: GraphFormContext;
    /** Only computed for free-tier accounts (selects the free-tier banner text and tooltip). */
    isFirstResourceCreated?: boolean;
    state?: GraphFormState;
    view?: GraphFormView;
    errors?: GraphFormErrors;
    dispatch(action: GraphFormAction): void;
    /** True after the first submit attempt; UIs typically show field errors only from then on. */
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    /**
     * Validates and creates the graph. `isNativeValid` is the result of the form's native constraint check on the
     * partition key input (Data Explorer's `pattern`, G3); when `false` the submit stops before any validation or request.
     */
    submit(options?: { isNativeValid?: boolean }): Promise<CreatedEvent | undefined>;
}

type Action = GraphFormAction | { type: 'init'; state: GraphFormState };

const reducer = (state: GraphFormState | undefined, action: Action): GraphFormState | undefined => {
    if (action.type === 'init') {
        return action.state;
    }
    return state ? graphFormReducer(state, action) : state;
};

/**
 * Headless "New Graph" workflow (Azure Cosmos DB for Apache Gremlin): reads the account, the databases with their
 * throughput (so shared databases are detected) and, when the account has a throughput cap, the provisioned total;
 * then owns form state, validation and submission over ARM or the host's Cosmos DB client.
 */
export const useCreateGraph = (host: HostContext, options: UseCreateGraphOptions = {}): CreateGraphController => {
    const service = useGremlinService(host);
    const t = useTranslator(host);
    const mounted = useIsMounted();
    const submitAbort = useSubmitAbort();
    const [status, setStatus] = useState<LoadStatus>('loading');
    const [loadError, setLoadError] = useState<ResourceOperationError>();
    const [context, setContext] = useState<GraphFormContext>();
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
            const databases = await service.listDatabases({ includeOffers: true, signal });
            const provisionedThroughput = hasThroughputCap(account)
                ? await service.getProvisionedThroughput(signal)
                : undefined;
            const firstResourceCreated = account.enableFreeTier
                ? await service.isFirstResourceCreated(databases, signal)
                : undefined;
            const loaded: GraphFormContext = {
                account,
                databases,
                provisionedThroughput,
                portalEnv: host.environment?.portalEnv,
                isQuickstart: latest.current.options.isQuickstart,
            };
            if (signal.aborted) {
                return;
            }
            setContext(loaded);
            setIsFirstResourceCreated(firstResourceCreated);
            dispatchInternal({
                type: 'init',
                state: createInitialGraphFormState(loaded, {
                    initialDatabaseId: latest.current.options.initialDatabaseId,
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

    const view = useMemo(() => (state && context ? getGraphFormView(state, context) : undefined), [state, context]);
    const errors = useMemo(() => (state && context ? validateGraphForm(state, context) : undefined), [state, context]);

    // A user edit clears the last submit failure; switching database mode starts the validation over (the new picker
    // starts empty, so its "required" error waits for the next submit).
    const dispatch = useCallback((action: GraphFormAction) => {
        setSubmitError(undefined);
        if (action.type === 'setDatabaseMode') {
            setSubmitAttempted(false);
        }
        dispatchInternal(action);
    }, []);
    const reload = useCallback(() => setReloadToken((token) => token + 1), []);

    const submit = useCallback(
        async (submitOptions: { isNativeValid?: boolean } = {}): Promise<CreatedEvent | undefined> => {
            const { state: currentState, context: currentContext, options: currentOptions } = latest.current;
            if (!currentState || !currentContext || submitOptions.isNativeValid === false) {
                return undefined;
            }
            setSubmitAttempted(true);
            if (!validateGraphForm(currentState, currentContext).isValid) {
                return undefined;
            }
            setIsExecuting(true);
            setSubmitError(undefined);
            try {
                const event = await service.createGraph(
                    buildCreateGraphInput(currentState, currentContext),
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
                    // The database now exists: switch to "use existing" so a retry only creates the graph (I8).
                    const databaseId = typed.partial.databaseId;
                    setContext({ ...currentContext, databases: [...currentContext.databases, { id: databaseId }] });
                    dispatchInternal({ type: 'setDatabaseMode', mode: 'existing' });
                    dispatchInternal({ type: 'selectDatabase', databaseId });
                }
                setSubmitError(typed);
                setIsExecuting(false);
                return undefined;
            }
        },
        [service, mounted, submitAbort],
    );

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

/** Submit failure text; a failure after the database was created says so. */
export const getGraphSubmitErrorMessage = (controller: CreateGraphController): string | undefined => {
    const error = controller.submitError;
    if (!error) {
        return undefined;
    }
    return error.partial?.databaseCreated
        ? controller.t('operations.partialSuccess', {
              databaseId: error.partial.databaseId,
              containerId: controller.state?.graphId.trim(),
              error: error.message,
          })
        : error.message;
};

/** Text under the throughput input: the cap breach, always; range errors after a submit attempt. */
export const getGraphThroughputErrorMessage = (controller: CreateGraphController): string | undefined => {
    const { t, errors, view } = controller;
    if (!view || !errors?.throughput) {
        return undefined;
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
export const getGraphFormErrorMessage = (controller: CreateGraphController): string | undefined => {
    const { t, errors } = controller;
    if (controller.status === 'error') {
        return controller.loadError?.message;
    }
    if (controller.submitError) {
        return getGraphSubmitErrorMessage(controller);
    }
    if (!controller.submitAttempted || !errors) {
        return undefined;
    }
    if (errors.form) {
        return t(errors.form);
    }
    if (errors.newDatabaseId) {
        return t(errors.newDatabaseId, { label: t('addCollection.databaseFieldLabelId') });
    }
    if (errors.graphId) {
        return t(errors.graphId, {
            label: t('addCollection.collectionIdLabel', { collectionName: t('panel.containerLabel') }),
        });
    }
    if (errors.partitionKey) {
        return t(errors.partitionKey);
    }
    return getGraphThroughputErrorMessage(controller);
};
