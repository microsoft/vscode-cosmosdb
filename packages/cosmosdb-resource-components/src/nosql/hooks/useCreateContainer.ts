/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
    buildCreateContainerInput,
    containerFormReducer,
    createInitialContainerFormState,
    getContainerFormView,
    hasThroughputCap,
    validateContainerForm,
    type ContainerFormAction,
    type ContainerFormContext,
    type ContainerFormErrors,
    type ContainerFormState,
    type ContainerFormView,
    type CreatedEvent,
    type ResourceOperationError,
    type HostContext,
    type Translate,
} from '../core/index.js';
import {
    isAbort,
    toCreateResourceError,
    useIsMounted,
    useResourceService,
    useSubmitAbort,
    useTranslator,
    type LoadStatus,
} from './shared.js';

export interface UseCreateContainerOptions {
    /** Preselect an existing database (Data Explorer's database context menu). */
    initialDatabaseId?: string;
    isQuickstart?: boolean;
    /** Called after a successful create; the host typically refreshes its tree and closes the panel. */
    onCreated?(event: CreatedEvent): void;
}

export interface CreateContainerController {
    status: LoadStatus;
    loadError?: ResourceOperationError;
    reload(): void;
    t: Translate;
    /** Available once `status === "ready"`. */
    context?: ContainerFormContext;
    /** Only computed for free-tier accounts (selects the free-tier banner text and tooltip). */
    isFirstResourceCreated?: boolean;
    state?: ContainerFormState;
    view?: ContainerFormView;
    errors?: ContainerFormErrors;
    dispatch(action: ContainerFormAction): void;
    /** True after the first submit attempt; UIs typically show field errors only from then on. */
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    submit(): Promise<CreatedEvent | undefined>;
}

type Action = ContainerFormAction | { type: 'init'; state: ContainerFormState };

const reducer = (state: ContainerFormState | undefined, action: Action): ContainerFormState | undefined => {
    if (action.type === 'init') {
        return action.state;
    }
    return state ? containerFormReducer(state, action) : state;
};

/**
 * Headless "New Container" workflow: reads the account, databases (with offers) and, when the account has a
 * throughput cap, the provisioned total; then owns form state, validation and submission.
 */
export const useCreateContainer = (
    host: HostContext,
    options: UseCreateContainerOptions = {},
): CreateContainerController => {
    const service = useResourceService(host);
    const t = useTranslator(host);
    const mounted = useIsMounted();
    const submitAbort = useSubmitAbort();
    const [status, setStatus] = useState<LoadStatus>('loading');
    const [loadError, setLoadError] = useState<ResourceOperationError>();
    const [context, setContext] = useState<ContainerFormContext>();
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
            const loaded: ContainerFormContext = {
                account,
                databases,
                provisionedThroughput,
                featureFlags: host.featureFlags,
                portalEnv: host.environment?.portalEnv,
                isEmulator: host.environment?.isEmulator,
                isQuickstart: latest.current.options.isQuickstart,
            };
            if (signal.aborted) {
                return;
            }
            setContext(loaded);
            setIsFirstResourceCreated(firstResourceCreated);
            dispatchInternal({
                type: 'init',
                state: createInitialContainerFormState(loaded, {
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

    const view = useMemo(() => (state && context ? getContainerFormView(state, context) : undefined), [state, context]);
    const errors = useMemo(
        () => (state && context ? validateContainerForm(state, context) : undefined),
        [state, context],
    );

    // A user edit clears the last submit failure; switching database mode starts the validation over (the new picker
    // starts empty, so its "required" error waits for the next submit).
    const dispatch = useCallback((action: ContainerFormAction) => {
        setSubmitError(undefined);
        if (action.type === 'setDatabaseMode') {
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
        if (!validateContainerForm(currentState, currentContext).isValid) {
            return undefined;
        }
        setIsExecuting(true);
        setSubmitError(undefined);
        try {
            const event = await service.createContainer(
                buildCreateContainerInput(currentState, currentContext),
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
                // The database now exists: switch to "use existing" so a retry only creates the container.
                const databaseId = typed.partial.databaseId;
                setContext({ ...currentContext, databases: [...currentContext.databases, { id: databaseId }] });
                dispatchInternal({ type: 'setDatabaseMode', mode: 'existing' });
                dispatchInternal({ type: 'selectDatabase', databaseId });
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
