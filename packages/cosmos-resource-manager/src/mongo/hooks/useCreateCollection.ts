/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
    buildCreateCollectionInput,
    collectionFormReducer,
    createInitialCollectionFormState,
    getCollectionFormView,
    getThroughputCapErrorText,
    hasThroughputCap,
    ManualThroughput,
    validateCollectionForm,
    type CollectionFormAction,
    type CollectionFormContext,
    type CollectionFormErrors,
    type CollectionFormState,
    type CollectionFormView,
    type CreatedEvent,
    type HostContext,
    type ResourceOperationError,
    type Translate,
} from '../core/index.js';
import {
    isAbort,
    toCreateResourceError,
    useIsMounted,
    useMongoService,
    useSubmitAbort,
    useTranslator,
    type LoadStatus,
} from './shared.js';

export interface UseCreateCollectionOptions {
    /** Preselect an existing database (Data Explorer's database context menu). */
    initialDatabaseId?: string;
    /**
     * Quick start: pre-fill Data Explorer's sample collection `SampleCollection`, shard key `categoryId` and dedicated
     * autoscale 1,000 RU/s, in a new `SampleDB` (or the first free `SampleDB1`, `SampleDB2`, …) unless
     * `initialDatabaseId` is set; `CreateCollectionForm` adds the step-by-step guide. Every value stays editable, and the
     * ordinary already-exists checks run before any write.
     */
    isQuickstart?: boolean;
    /** Called after a successful create; the host typically refreshes its tree and closes the panel. */
    onCreated?(event: CreatedEvent): void;
}

export interface CreateCollectionController {
    status: LoadStatus;
    loadError?: ResourceOperationError;
    reload(): void;
    t: Translate;
    /** Available once `status === "ready"`. */
    context?: CollectionFormContext;
    /** Only computed for free-tier accounts (selects the free-tier banner text and tooltip). */
    isFirstResourceCreated?: boolean;
    state?: CollectionFormState;
    view?: CollectionFormView;
    errors?: CollectionFormErrors;
    dispatch(action: CollectionFormAction): void;
    /** True after the first submit attempt; UIs typically show field errors only from then on. */
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    submit(): Promise<CreatedEvent | undefined>;
}

type Action = CollectionFormAction | { type: 'init'; state: CollectionFormState };

const reducer = (state: CollectionFormState | undefined, action: Action): CollectionFormState | undefined => {
    if (action.type === 'init') {
        return action.state;
    }
    return state ? collectionFormReducer(state, action) : state;
};

/**
 * Headless "New Collection" workflow (Azure Cosmos DB for MongoDB): reads the account, the databases with their
 * throughput (so shared databases are detected) and, when the account has a throughput cap, the provisioned total;
 * then owns form state, validation and submission over ARM or the host's Mongo proxy.
 */
export const useCreateCollection = (
    host: HostContext,
    options: UseCreateCollectionOptions = {},
): CreateCollectionController => {
    const service = useMongoService(host);
    const t = useTranslator(host);
    const mounted = useIsMounted();
    const submitAbort = useSubmitAbort();
    const [status, setStatus] = useState<LoadStatus>('loading');
    const [loadError, setLoadError] = useState<ResourceOperationError>();
    const [context, setContext] = useState<CollectionFormContext>();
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
            const loaded: CollectionFormContext = {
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
                state: createInitialCollectionFormState(loaded, {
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

    const view = useMemo(
        () => (state && context ? getCollectionFormView(state, context) : undefined),
        [state, context],
    );
    const errors = useMemo(
        () => (state && context ? validateCollectionForm(state, context) : undefined),
        [state, context],
    );

    // A user edit clears the last submit failure; switching database mode starts the validation over (the new picker
    // starts empty, so its "required" error waits for the next submit).
    const dispatch = useCallback((action: CollectionFormAction) => {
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
        if (!validateCollectionForm(currentState, currentContext).isValid) {
            return undefined;
        }
        setIsExecuting(true);
        setSubmitError(undefined);
        try {
            const event = await service.createCollection(
                buildCreateCollectionInput(currentState, currentContext),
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
                // The database now exists (ARM path): switch to "use existing" so a retry only creates the collection (I8).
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

/** Submit failure text; a failure after the database was created says so. */
export const getCollectionSubmitErrorMessage = (controller: CreateCollectionController): string | undefined => {
    const error = controller.submitError;
    if (!error) {
        return undefined;
    }
    return error.partial?.databaseCreated
        ? controller.t('operations.partialSuccess', {
              databaseId: error.partial.databaseId,
              containerId: controller.state?.collectionId.trim(),
              error: error.message,
          })
        : error.message;
};

/**
 * Text under the throughput input, as in Data Explorer's `ThroughputInput`: the unsharded 10,000 RU/s limit, then the
 * cap breach, always; range errors after a submit attempt.
 */
export const getCollectionThroughputErrorMessage = (controller: CreateCollectionController): string | undefined => {
    const { t, errors, view } = controller;
    if (!view) {
        return undefined;
    }
    if (view.unshardedCapExceeded) {
        return t('addCollection.unshardedMaxRuError');
    }
    if (!errors?.throughput) {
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
export const getCollectionFormErrorMessage = (controller: CreateCollectionController): string | undefined => {
    const { t, errors } = controller;
    if (controller.status === 'error') {
        return controller.loadError?.message;
    }
    if (controller.submitError) {
        return getCollectionSubmitErrorMessage(controller);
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
    if (errors.collectionId) {
        return t(errors.collectionId, {
            label: t('addCollection.collectionIdLabel', { collectionName: t('panel.containerLabel') }),
        });
    }
    if (errors.shardKey) {
        return t(errors.shardKey);
    }
    return getCollectionThroughputErrorMessage(controller);
};
