/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    buildCreateDatabaseInput,
    createInitialDatabaseFormState,
    validateDatabaseForm,
    type AccountSnapshot,
    type CreatedEvent,
    type ResourceOperationError,
    type DatabaseFormErrors,
    type DatabaseFormState,
    type CoreTranslate,
    type HostContextBase,
    type ResourceCoreService,
    type DatabaseFormOptions,
    type ThroughputSetting,
} from '../core/index.js';
import { isAbort, toCreateResourceError, useIsMounted, useSubmitAbort, type LoadStatus } from './shared.js';

export interface UseCreateDatabaseOptions {
    /** Called after a successful create; the host typically refreshes its tree and closes the panel. */
    onCreated?(event: CreatedEvent): void;
}

/** What differs between the entries' New Database / New Keyspace forms (internal to the package). */
export interface CreateDatabaseWorkflowBehaviour<T extends CoreTranslate> extends DatabaseFormOptions {
    /** Non-blocking note for a valid id, already translated (e.g. "not a conventional CQL name"). */
    getIdWarning?(databaseId: string, t: T): string | undefined;
    /** Entry-owned shared throughput submitted with the id (`/nosql` and `/cassandra` opt-in); read at submit time. */
    getThroughput?(): ThroughputSetting | undefined;
    /** Entry-owned validation of extra fields; `false` blocks submit like an invalid id. */
    isExtraValid?(): boolean;
}

/** `T` is the entry's translator type (e.g. `/nosql`'s `Translate`). */
export interface CreateDatabaseControllerOf<T extends CoreTranslate = CoreTranslate> {
    status: LoadStatus;
    loadError?: ResourceOperationError;
    reload(): void;
    t: T;
    account?: AccountSnapshot;
    /** `host.environment.portalEnv`, used for pricing in the free-tier banner. */
    portalEnv?: string;
    /** Only computed for free-tier accounts (selects the free-tier banner text). */
    isFirstResourceCreated?: boolean;
    state: DatabaseFormState;
    errors: DatabaseFormErrors;
    /** Non-blocking note about the id, shown while there is no error (`/cassandra`: unconventional CQL names). */
    idWarning?: string;
    setDatabaseId(value: string): void;
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    submit(): Promise<CreatedEvent | undefined>;
}

/**
 * Headless "New Database" (`/nosql`) or "New Keyspace" (`/cassandra`) workflow: id only, no throughput (Data Explorer
 * parity). Each entry calls it with its own service, translator and behaviour.
 */
export const useCreateDatabaseWorkflow = <T extends CoreTranslate>(
    host: HostContextBase,
    service: ResourceCoreService,
    t: T,
    options: UseCreateDatabaseOptions = {},
    behaviour: CreateDatabaseWorkflowBehaviour<T> = {},
): CreateDatabaseControllerOf<T> => {
    const mounted = useIsMounted();
    const submitAbort = useSubmitAbort();
    const [status, setStatus] = useState<LoadStatus>('loading');
    const [loadError, setLoadError] = useState<ResourceOperationError>();
    const [account, setAccount] = useState<AccountSnapshot>();
    const [isFirstResourceCreated, setIsFirstResourceCreated] = useState<boolean>();
    const [state, setState] = useState<DatabaseFormState>(createInitialDatabaseFormState);
    const [submitAttempted, setSubmitAttempted] = useState(false);
    const [isExecuting, setIsExecuting] = useState(false);
    const [submitError, setSubmitError] = useState<ResourceOperationError>();
    const [reloadToken, setReloadToken] = useState(0);

    const latest = useRef({ state, options, behaviour });
    latest.current = { state, options, behaviour };

    useEffect(() => {
        host.telemetry?.track({ name: 'CreateDatabase', phase: 'open' });
        // Emit once per mount, like Data Explorer's panel-open trace.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setStatus('loading');
        setLoadError(undefined);
        (async () => {
            const loadedAccount = await service.getAccount(signal);
            const firstResourceCreated = loadedAccount.enableFreeTier
                ? await service.isFirstResourceCreated(
                      await service.listDatabases({ includeOffers: true, signal }),
                      signal,
                  )
                : undefined;
            if (signal.aborted) {
                return;
            }
            setAccount(loadedAccount);
            setIsFirstResourceCreated(firstResourceCreated);
            setStatus('ready');
        })().catch((error: unknown) => {
            if (signal.aborted || isAbort(error)) {
                return;
            }
            setLoadError(toCreateResourceError(error));
            setStatus('error');
        });
        return () => controller.abort();
    }, [service, reloadToken]);

    const { trimId, getIdWarning } = behaviour;
    const errors = useMemo(() => validateDatabaseForm(state, { trimId }), [state, trimId]);
    const idWarning = useMemo(() => {
        const id = trimId ? state.databaseId.trim() : state.databaseId;
        return errors.databaseId || !id ? undefined : getIdWarning?.(id, t);
    }, [errors.databaseId, state.databaseId, trimId, getIdWarning, t]);
    const setDatabaseId = useCallback((databaseId: string) => {
        setState({ databaseId });
        setSubmitError(undefined);
    }, []);
    const reload = useCallback(() => setReloadToken((token) => token + 1), []);

    const submit = useCallback(async (): Promise<CreatedEvent | undefined> => {
        const { state: currentState, options: currentOptions, behaviour: currentBehaviour } = latest.current;
        const formOptions = { trimId: currentBehaviour.trimId };
        setSubmitAttempted(true);
        if (!validateDatabaseForm(currentState, formOptions).isValid || currentBehaviour.isExtraValid?.() === false) {
            return undefined;
        }
        const throughput = currentBehaviour.getThroughput?.();
        setIsExecuting(true);
        setSubmitError(undefined);
        try {
            const event = await service.createDatabase(
                { ...buildCreateDatabaseInput(currentState, formOptions), ...(throughput ? { throughput } : {}) },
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
        account,
        portalEnv: host.environment?.portalEnv,
        isFirstResourceCreated,
        state,
        errors,
        idWarning,
        setDatabaseId,
        submitAttempted,
        isExecuting,
        submitError,
        submit,
    };
};

/**
 * The single message a host shows in its panel error banner (Data Explorer's `formError`): the load or last submit
 * failure, or, after a submit attempt, the id validation error.
 */
export const getDatabaseFormErrorMessage = (controller: CreateDatabaseControllerOf): string | undefined => {
    const { t } = controller;
    if (controller.status === 'error') {
        return controller.loadError?.message;
    }
    if (controller.submitError) {
        return controller.submitError.message;
    }
    const key = controller.submitAttempted ? controller.errors.databaseId : undefined;
    return key ? t(key, { label: t('addCollection.databaseFieldLabelId') }) : undefined;
};
