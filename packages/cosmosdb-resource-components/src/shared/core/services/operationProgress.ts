/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResourceOperationError } from '../types/errors.js';
import { type NotificationSink, type ProgressHandle } from '../types/host.js';

/** A check that stopped the operation before any write: an invalid id or a resource that already exists. */
export const isBlockedWrite = (error: unknown): boolean =>
    error instanceof ResourceOperationError &&
    (error.code === 'Validation' || error.code === 'AlreadyExists') &&
    !error.partial?.databaseCreated;

export interface OperationProgress {
    /** Raises the host's progress entry; call it right before the first write request. Idempotent. */
    open(): void;
    complete(): void;
    fail(message: string, error: unknown): void;
}

/**
 * A notification progress raised only when the operation sends its first write. A check that blocks the write
 * (validation, "already exists") is shown inline by the form and never logged as a failed operation; any other failure
 * before the first write is still reported, as a standalone error.
 */
export const createOperationProgress = (
    notifications: NotificationSink | undefined,
    message: string,
): OperationProgress => {
    let opened = false;
    let handle: ProgressHandle | undefined;
    const open = (): void => {
        if (!opened) {
            opened = true;
            handle = notifications?.progress(message);
        }
    };
    return {
        open,
        complete: () => {
            open();
            handle?.complete();
        },
        fail: (failure, error) => {
            if (opened) {
                handle?.fail(failure, error);
            } else if (!isBlockedWrite(error)) {
                notifications?.error(failure, error);
            }
        },
    };
};
