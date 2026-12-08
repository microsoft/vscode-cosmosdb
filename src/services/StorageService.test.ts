/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageNames, StorageService, type StorageItem } from './StorageService';

const mocks = vi.hoisted(() => ({ keys: vi.fn(), getRecord: vi.fn(), getSecret: vi.fn() }));
vi.mock('../extensionVariables', () => ({
    ext: {
        context: { extension: { id: 'test.extension' }, globalState: { keys: mocks.keys, get: mocks.getRecord } },
        secretStorage: { get: mocks.getSecret },
    },
}));

const resource = 'attached-accounts';
const prefix = `test.extension.${StorageNames.Workspace}/${resource}/`;
const connectionString = 'AccountEndpoint=https://localhost:8081/;AccountKey=test-key;';

describe('Reading workspace storage', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it('does not mutate the Memento object when resolving secrets', async () => {
        const record: StorageItem = Object.freeze({ id: 'stale-id', name: 'Saved account' });
        mocks.keys.mockReturnValue([`${prefix}saved`]);
        mocks.getRecord.mockReturnValue(record);
        mocks.getSecret.mockResolvedValue(JSON.stringify([connectionString]));

        const items = await StorageService.get(StorageNames.Workspace).getItems(resource);

        expect(items).toEqual([{ id: 'saved', name: 'Saved account', secrets: [connectionString] }]);
        expect(record).toEqual({ id: 'stale-id', name: 'Saved account' });
        expect(mocks.getSecret).toHaveBeenCalledExactlyOnceWith(`${prefix}saved/secrets`);
    });

    it('reads a legacy emulator without passing its credential-bearing ID to SecretStorage', async () => {
        const record: StorageItem = { id: connectionString, name: 'Legacy emulator', properties: { isEmulator: true } };
        mocks.keys.mockReturnValue([`${prefix}${connectionString}`]);
        mocks.getRecord.mockReturnValue(record);

        const items = await StorageService.get(StorageNames.Workspace).getItems(resource);

        expect(items).toEqual([{ ...record, secrets: [connectionString] }]);
        expect(mocks.getSecret).not.toHaveBeenCalled();
    });
});
