/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Toaster, useAnnounce, useId, useToastController } from '@fluentui/react-components';
import { useRpcEvents, useTrpcClient } from '@microsoft/vscode-ext-webview/react';
import * as l10n from '@vscode/l10n';
import { type ReactNode, createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { type QueryEditorAppRouter } from '../../../../panels/trpc/appRouter';
import { type BaseContextProvider } from '../../../utils/context/BaseContextProvider';
import { ErrorBoundary } from '../../../utils/ErrorBoundary';
import { QueryEditorContextProvider } from './QueryEditorContextProvider';
import {
    type DispatchAction,
    type QueryEditorState,
    defaultState,
    dispatch as QueryEditorDispatch,
} from './QueryEditorState';

export const QueryEditorContext = createContext<QueryEditorState>(defaultState);
export const QueryEditorDispatcherContext = createContext<QueryEditorContextProvider>({} as QueryEditorContextProvider);
export const QueryEditorStateDispatchContext = createContext<React.Dispatch<DispatchAction> | undefined>(undefined);

export function useQueryEditorState() {
    return useContext(QueryEditorContext);
}

export function useQueryEditorDispatcher() {
    return useContext(QueryEditorDispatcherContext);
}

export function useQueryEditorStateDispatch(): React.Dispatch<DispatchAction> {
    const dispatch = useContext(QueryEditorStateDispatchContext);
    // This should never be undefined when used within WithQueryEditorContext
    const fallback: React.Dispatch<DispatchAction> = (action) => {
        console.error('QueryEditorStateDispatchContext not available', action);
    };
    return dispatch ?? fallback;
}

export const WithQueryEditorContext = ({ children }: { children: ReactNode }) => {
    const toasterId = useId('toaster');
    const { dispatchToast } = useToastController(toasterId);
    const [state, dispatch] = useReducer(QueryEditorDispatch, { ...defaultState });
    const { announce } = useAnnounce();
    const deletedCount = state.deletedDocumentIds.length;

    useEffect(() => {
        if (state.isChangingConnection) {
            announce(l10n.t('Changing connection. Result actions are temporarily unavailable.'), {
                polite: true,
            });
        }
    }, [announce, state.isChangingConnection]);

    useEffect(() => {
        if (deletedCount > 0) {
            announce(l10n.t('Documents deleted in this query result: {0}', deletedCount), { polite: true });
        }
    }, [announce, deletedCount]);

    // Use a ref so the central error subscriber can forward errors to the
    // provider once it's created (the provider is built below from
    // `trpcClient`, so it does not exist yet on the first render).
    const providerRef = useRef<BaseContextProvider | null>(null);

    const trpcClient = useTrpcClient<QueryEditorAppRouter>();
    const events = useRpcEvents();

    const provider = useMemo(
        () => new QueryEditorContextProvider(dispatch, dispatchToast, trpcClient),
        [dispatchToast, trpcClient],
    );

    // Keep the ref pointing at the current provider so the onError
    // subscriber below can forward errors to it.
    useEffect(() => {
        providerRef.current = provider;
        return () => {
            providerRef.current = null;
        };
    }, [provider]);

    // Subscribe to the shared event channel exactly once — `events` is
    // identity-stable across renders by `useTrpcClient`'s WeakMap cache.
    useEffect(() => {
        return events.onError((error) => {
            void providerRef.current?.showErrorMessage(error.message);
        });
    }, [events]);

    useEffect(() => {
        return () => provider.dispose();
    }, [provider]);

    return (
        <QueryEditorContext.Provider value={state}>
            <QueryEditorStateDispatchContext.Provider value={dispatch}>
                <QueryEditorDispatcherContext.Provider value={provider}>
                    <ErrorBoundary provider={provider}>
                        <Toaster toasterId={toasterId} />
                        {children}
                    </ErrorBoundary>
                </QueryEditorDispatcherContext.Provider>
            </QueryEditorStateDispatchContext.Provider>
        </QueryEditorContext.Provider>
    );
};
