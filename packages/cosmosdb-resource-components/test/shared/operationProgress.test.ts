/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import { createOperationProgress } from '../../src/shared/core/services/operationProgress.js';
import { ResourceOperationError } from '../../src/shared/core/types/errors.js';

const sink = () => {
    const handle = { complete: vi.fn(), fail: vi.fn() };
    return { handle, notifications: { progress: vi.fn(() => handle), info: vi.fn(), error: vi.fn() } };
};

describe('createOperationProgress', () => {
    it('raises the progress once, at the first write, and fails it after a write', () => {
        const { handle, notifications } = sink();
        const progress = createOperationProgress(notifications, 'Creating g1');
        expect(notifications.progress).not.toHaveBeenCalled();
        progress.open();
        progress.open();
        const error = new ResourceOperationError('AlreadyExists', 'exists');
        progress.fail('Error while creating g1', error);
        expect(notifications.progress).toHaveBeenCalledTimes(1);
        expect(handle.fail).toHaveBeenCalledWith('Error while creating g1', error);
        expect(notifications.error).not.toHaveBeenCalled();
    });

    it('logs nothing for a blocked write, but reports any other failure before the first write', () => {
        const { notifications } = sink();
        createOperationProgress(notifications, 'Creating g1').fail(
            'failed',
            new ResourceOperationError('Validation', 'x'),
        );
        expect(notifications.error).not.toHaveBeenCalled();
        const other = new ResourceOperationError('ProxyNotConfigured', 'no proxy');
        createOperationProgress(notifications, 'Creating g1').fail('failed', other);
        expect(notifications.error).toHaveBeenCalledWith('failed', other);
        expect(notifications.progress).not.toHaveBeenCalled();
    });

    it('a blocked check after a partial write is still a failed operation', () => {
        const { notifications } = sink();
        const partial = new ResourceOperationError('AlreadyExists', 'exists').withPartial({
            databaseCreated: true,
            databaseId: 'db1',
        });
        createOperationProgress(notifications, 'Creating g1').fail('failed', partial);
        expect(notifications.error).toHaveBeenCalledWith('failed', partial);
    });
});
