/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DELETE_FEEDBACK_MAX_LENGTH } from '../core/index.js';
import {
    type ContainerInfo,
    type CoreTranslate,
    type DatabaseInfo,
    type DeletedEvent,
    type DeleteTarget,
    type HostContextBase,
    type ResourceCoreService,
    type ResourceOperationError,
} from '../core/index.js';
import { isAbort, toCreateResourceError, useIsMounted, type LoadStatus } from './shared.js';

export interface UseDeleteDatabaseOptions {
    /** The database to delete. When set, the database picker is hidden (Data Explorer's behaviour). */
    databaseId?: string;
    /** Called after a successful delete, including "already deleted" (404); also after the component unmounted. */
    onDeleted?(event: DeletedEvent): void;
}

export interface UseDeleteContainerOptions extends UseDeleteDatabaseOptions {
    /** The container to delete. Ignored unless `databaseId` is also set; when both are set no picker is shown. */
    containerId?: string;
}

/** A database or container dropdown. Only `visible` when the host did not pass the matching id. */
export interface PickerState {
    visible: boolean;
    status: LoadStatus;
    loadError?: ResourceOperationError;
    /** Ids, in the order the service returned them. */
    options: string[];
    reload(): void;
}

/** Data Explorer's texts for the delete panel, with its database/container names already filled in. */
export interface DeleteFormText {
    title: string;
    warning: string;
    /** e.g. "Database Id:" / "Container Id:". */
    copyableIdLabel: string;
    confirmPrompt: string;
    feedbackTitle: string;
    feedbackReason: string;
}

/** `T` is the entry's translator type (e.g. `/nosql`'s `Translate`). */
export interface DeleteControllerBaseOf<T extends CoreTranslate = CoreTranslate> {
    t: T;
    text: DeleteFormText;
    /** Set when this host can never delete (e.g. Entra ID data-plane credentials). Submitting does nothing. */
    unsupported?: ResourceOperationError;
    databasePicker: PickerState;
    databaseId?: string;
    selectDatabase(databaseId: string | undefined): void;
    /** The id shown in the read-only "Id" field and compared with the typed confirmation, once known. */
    targetId?: string;
    confirm: { text: string; setText(value: string): void; error?: string };
    /**
     * Optional feedback. `setText` keeps at most `maxLength` ({@link DELETE_FEEDBACK_MAX_LENGTH}) UTF-16 code units, so
     * `DeletedEvent.feedback` never exceeds it; reaching the limit never blocks submit.
     */
    feedback: { visible: boolean; text: string; setText(value: string): void; maxLength: number };
    submitAttempted: boolean;
    isExecuting: boolean;
    submitError?: ResourceOperationError;
    /** The target is known, nothing is running and deleting is supported. */
    canSubmit: boolean;
    submit(): Promise<DeletedEvent | undefined>;
}

export interface DeleteDatabaseControllerOf<T extends CoreTranslate = CoreTranslate> extends DeleteControllerBaseOf<T> {
    kind: 'database';
}

export interface DeleteContainerControllerOf<
    T extends CoreTranslate = CoreTranslate,
> extends DeleteControllerBaseOf<T> {
    kind: 'container';
    containerPicker: PickerState;
    containerId?: string;
    selectContainer(containerId: string | undefined): void;
}

interface ListState<T> {
    status: LoadStatus;
    error?: ResourceOperationError;
    items: T[];
}

const readyList = <T>(): ListState<T> => ({ status: 'ready', items: [] });
const loadingList = <T>(): ListState<T> => ({ status: 'loading', items: [] });

/** Data Explorer's trimming fix (D8): both ends of both values, so ids with leading spaces stay confirmable. */
export const confirmationMatches = (typed: string, id: string): boolean => typed.trim() === id.trim();

const buildText = (t: CoreTranslate, kind: DeleteTarget['kind']): DeleteFormText => {
    if (kind === 'database') {
        const databaseName = t('panel.databaseLabel');
        return {
            title: t('deleteDatabase.panelTitle', { databaseName }),
            warning: t('deleteDatabase.warningMessage'),
            copyableIdLabel: t('deleteDatabase.copyableId', { databaseName }),
            confirmPrompt: t('deleteDatabase.confirmPrompt', { databaseName }),
            feedbackTitle: t('deleteDatabase.feedbackTitle'),
            feedbackReason: t('deleteDatabase.feedbackReason', { databaseName }),
        };
    }
    // Data Explorer lower-cases the name everywhere except the panel title and the "Container Id:" label.
    const containerName = t('panel.containerLabel');
    const collectionName = containerName.toLocaleLowerCase();
    return {
        title: t('deleteCollection.panelTitle', { collectionName: containerName }),
        warning: t('deleteCollection.warningMessage'),
        copyableIdLabel: t('deleteCollection.copyableId', { collectionName: containerName }),
        confirmPrompt: t('deleteCollection.confirmPrompt', { collectionName }),
        feedbackTitle: t('deleteCollection.feedbackTitle'),
        feedbackReason: t('deleteCollection.feedbackReason', { collectionName }),
    };
};

const useDeleteResource = <T extends CoreTranslate>(
    kind: DeleteTarget['kind'],
    host: HostContextBase,
    service: ResourceCoreService,
    t: T,
    options: UseDeleteContainerOptions,
): {
    base: DeleteControllerBaseOf<T>;
    container: Pick<DeleteContainerControllerOf<T>, 'containerPicker' | 'containerId' | 'selectContainer'>;
} => {
    const mounted = useIsMounted();
    const text = useMemo(() => buildText(t, kind), [t, kind]);

    // Picker visibility is decided once, from the ids the host passed when the panel opened.
    const preset = useRef({
        databaseId: options.databaseId || undefined,
        containerId: kind === 'container' && options.databaseId ? options.containerId || undefined : undefined,
        ignoredContainerId: kind === 'container' && !options.databaseId && !!options.containerId,
    }).current;
    const databasePickerVisible = !preset.databaseId;
    const containerPickerVisible = kind === 'container' && !preset.containerId;

    const support = useMemo(() => service.checkDeleteSupport(), [service]);
    const unsupported = support.supported ? undefined : support.error;

    const [databaseId, setDatabaseId] = useState(preset.databaseId);
    const [containerId, setContainerId] = useState(preset.containerId);
    const [databases, setDatabases] = useState<ListState<DatabaseInfo>>(() =>
        databasePickerVisible && !unsupported ? loadingList() : readyList(),
    );
    const [containers, setContainers] = useState<ListState<ContainerInfo>>(readyList);
    const [databasesToken, setDatabasesToken] = useState(0);
    const [containersToken, setContainersToken] = useState(0);
    const [confirmText, setConfirmText] = useState('');
    const [confirmError, setConfirmError] = useState<string>();
    const [feedbackVisible, setFeedbackVisible] = useState(false);
    const [feedbackText, setFeedbackText] = useState('');
    const [submitAttempted, setSubmitAttempted] = useState(false);
    const [isExecuting, setIsExecuting] = useState(false);
    const [submitError, setSubmitError] = useState<ResourceOperationError>();
    const executing = useRef(false);

    const target = useMemo<DeleteTarget | undefined>(() => {
        if (!databaseId) {
            return undefined;
        }
        if (kind === 'database') {
            return { kind, databaseId };
        }
        return containerId ? { kind, databaseId, containerId } : undefined;
    }, [kind, databaseId, containerId]);

    const setClampedFeedbackText = useCallback(
        (value: string) =>
            setFeedbackText(
                value.length > DELETE_FEEDBACK_MAX_LENGTH ? value.slice(0, DELETE_FEEDBACK_MAX_LENGTH) : value,
            ),
        [],
    );

    const latest = useRef({ target, confirmText, feedbackText, feedbackVisible, options });
    latest.current = { target, confirmText, feedbackText, feedbackVisible, options };

    useEffect(() => {
        host.telemetry?.track({ name: kind === 'database' ? 'DeleteDatabase' : 'DeleteContainer', phase: 'open' });
        if (preset.ignoredContainerId) {
            console.warn('useDeleteContainer: containerId is ignored unless databaseId is also set.');
        }
        // Once per mount, like Data Explorer's panel-open trace.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!databasePickerVisible || unsupported) {
            return undefined;
        }
        const controller = new AbortController();
        setDatabases(loadingList());
        service
            .listDatabases({ signal: controller.signal })
            .then((items) => {
                if (!controller.signal.aborted) {
                    setDatabases({ status: 'ready', items });
                }
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted && !isAbort(error)) {
                    setDatabases({ status: 'error', error: toCreateResourceError(error), items: [] });
                }
            });
        return () => controller.abort();
    }, [service, databasePickerVisible, unsupported, databasesToken]);

    useEffect(() => {
        if (!containerPickerVisible || unsupported || !databaseId) {
            setContainers(readyList());
            return undefined;
        }
        const controller = new AbortController();
        setContainers(loadingList());
        service
            .listContainers(databaseId, { signal: controller.signal })
            .then((items) => {
                if (!controller.signal.aborted) {
                    setContainers({ status: 'ready', items });
                }
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted && !isAbort(error)) {
                    setContainers({ status: 'error', error: toCreateResourceError(error), items: [] });
                }
            });
        return () => controller.abort();
    }, [service, containerPickerVisible, unsupported, databaseId, containersToken]);

    const knownDatabases = databasePickerVisible && databases.status === 'ready' ? databases.items : undefined;
    useEffect(() => {
        setFeedbackVisible(false);
        if (!target || unsupported) {
            return undefined;
        }
        const controller = new AbortController();
        void service
            .getDeleteFeedbackEligibility(target, { knownDatabases, signal: controller.signal })
            .then((eligible) => {
                if (!controller.signal.aborted) {
                    setFeedbackVisible(eligible);
                }
            });
        return () => controller.abort();
    }, [service, target, unsupported, knownDatabases]);

    const editConfirmText = useCallback((value: string) => {
        setConfirmText(value);
        setSubmitError(undefined);
    }, []);

    const resetConfirmation = useCallback(() => {
        setConfirmText('');
        setConfirmError(undefined);
        setFeedbackText('');
        setSubmitAttempted(false);
        setSubmitError(undefined);
    }, []);

    const selectDatabase = useCallback(
        (id: string | undefined) => {
            if (!databasePickerVisible) {
                return;
            }
            setDatabaseId(id || undefined);
            if (containerPickerVisible) {
                setContainerId(undefined);
            }
            resetConfirmation();
        },
        [databasePickerVisible, containerPickerVisible, resetConfirmation],
    );

    const selectContainer = useCallback(
        (id: string | undefined) => {
            if (!containerPickerVisible) {
                return;
            }
            setContainerId(id || undefined);
            resetConfirmation();
        },
        [containerPickerVisible, resetConfirmation],
    );

    const submit = useCallback(async (): Promise<DeletedEvent | undefined> => {
        const current = latest.current;
        const currentTarget = current.target;
        if (unsupported || executing.current || !currentTarget) {
            return undefined;
        }
        setSubmitAttempted(true);
        const id = currentTarget.kind === 'database' ? currentTarget.databaseId : currentTarget.containerId;
        if (!confirmationMatches(current.confirmText, id)) {
            const mismatch =
                currentTarget.kind === 'database'
                    ? t('deleteDatabase.inputMismatch', {
                          databaseName: t('panel.databaseLabel'),
                          input: current.confirmText,
                          selectedId: id,
                      })
                    : t('deleteCollection.inputMismatch', { input: current.confirmText, selectedId: id });
            // Shown inline only: nothing was sent, so no failed operation is logged.
            setConfirmError(mismatch);
            return undefined;
        }
        setConfirmError(undefined);
        setSubmitError(undefined);
        setIsExecuting(true);
        executing.current = true;
        // The DELETE is deliberately not aborted on unmount: like Data Explorer, a closed panel still finishes the delete
        // and the host still runs its post-delete actions.
        let event: DeletedEvent;
        try {
            const result =
                currentTarget.kind === 'database'
                    ? await service.deleteDatabase({ databaseId: currentTarget.databaseId })
                    : await service.deleteContainer({
                          databaseId: currentTarget.databaseId,
                          containerId: currentTarget.containerId,
                      });
            event =
                current.feedbackVisible && !result.alreadyDeleted
                    ? { ...result, feedback: current.feedbackText }
                    : result;
        } catch (error) {
            executing.current = false;
            if (mounted.current) {
                setSubmitError(toCreateResourceError(error));
                setIsExecuting(false);
            }
            return undefined;
        }
        executing.current = false;
        if (mounted.current) {
            setIsExecuting(false);
        }
        current.options.onDeleted?.(event);
        return event;
    }, [service, t, unsupported, mounted]);

    const picker = (visible: boolean, list: ListState<{ id: string }>, reload: () => void): PickerState => ({
        visible,
        status: list.status,
        loadError: list.error,
        options: list.items.map((item) => item.id),
        reload,
    });
    const reloadDatabases = useCallback(() => setDatabasesToken((token) => token + 1), []);
    const reloadContainers = useCallback(() => setContainersToken((token) => token + 1), []);

    return {
        container: {
            containerPicker: picker(containerPickerVisible, containers, reloadContainers),
            containerId,
            selectContainer,
        },
        base: {
            t,
            text,
            unsupported,
            databasePicker: picker(databasePickerVisible, databases, reloadDatabases),
            databaseId,
            selectDatabase,
            targetId: target ? (target.kind === 'database' ? target.databaseId : target.containerId) : undefined,
            confirm: { text: confirmText, setText: editConfirmText, error: confirmError },
            feedback: {
                visible: feedbackVisible,
                text: feedbackText,
                setText: setClampedFeedbackText,
                maxLength: DELETE_FEEDBACK_MAX_LENGTH,
            },
            submitAttempted,
            isExecuting,
            submitError,
            canSubmit: !unsupported && !isExecuting && !!target,
            submit,
        },
    };
};

/**
 * Headless "Delete Database" (`/nosql`) or "Delete Keyspace" (`/cassandra`) workflow (Data Explorer's
 * `DeleteDatabaseConfirmationPanel`). Each entry calls it with its own service and translator.
 */
export const useDeleteDatabaseWorkflow = <T extends CoreTranslate>(
    host: HostContextBase,
    service: ResourceCoreService,
    t: T,
    options: UseDeleteDatabaseOptions = {},
): DeleteDatabaseControllerOf<T> => ({
    kind: 'database',
    ...useDeleteResource('database', host, service, t, options).base,
});

/** Headless "Delete Container" / "Delete Table" workflow (Data Explorer's `DeleteCollectionConfirmationPane`). */
export const useDeleteContainerWorkflow = <T extends CoreTranslate>(
    host: HostContextBase,
    service: ResourceCoreService,
    t: T,
    options: UseDeleteContainerOptions = {},
): DeleteContainerControllerOf<T> => {
    const { base, container } = useDeleteResource('container', host, service, t, options);
    return { kind: 'container', ...base, ...container };
};

/**
 * The single message a host shows in its panel error banner, in this order: unsupported credentials, a picker that
 * failed to load, the last delete failure, then the confirmation mismatch.
 */
export const getDeleteFormErrorMessage = (
    controller: DeleteDatabaseControllerOf | DeleteContainerControllerOf,
): string | undefined =>
    controller.unsupported?.message ??
    controller.databasePicker.loadError?.message ??
    (controller.kind === 'container' ? controller.containerPicker.loadError?.message : undefined) ??
    controller.submitError?.message ??
    controller.confirm.error;
