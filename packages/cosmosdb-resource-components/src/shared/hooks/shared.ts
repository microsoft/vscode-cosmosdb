/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef } from 'react';
import { ResourceOperationError, getErrorMessage } from '../core/index.js';

export type LoadStatus = 'loading' | 'ready' | 'error';

/** Tracks mount state so async work never updates state after unmount (React 16 warns on that). */
export const useIsMounted = (): { current: boolean } => {
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    return mounted;
};

/** Aborts the in-flight submit when the component unmounts. The returned object is stable across renders. */
export const useSubmitAbort = (): { next: () => AbortSignal } => {
    const controller = useRef<AbortController | undefined>(undefined);
    useEffect(() => () => controller.current?.abort(), []);
    return useMemo(
        () => ({
            next: () => {
                controller.current?.abort();
                controller.current = new AbortController();
                return controller.current.signal;
            },
        }),
        [],
    );
};

export const toCreateResourceError = (error: unknown): ResourceOperationError =>
    error instanceof ResourceOperationError
        ? error
        : new ResourceOperationError('ArmRequestFailed', getErrorMessage(error), { cause: error });

export const isAbort = (error: unknown): boolean => error instanceof ResourceOperationError && error.code === 'Aborted';
