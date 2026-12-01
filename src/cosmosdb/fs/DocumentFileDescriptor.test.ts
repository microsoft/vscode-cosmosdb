/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type NoSqlQueryConnection } from '../NoSqlQueryConnection';
import { DocumentFileDescriptor } from './DocumentFileDescriptor';

const mocks = vi.hoisted(() => ({
    item: vi.fn(),
    read: vi.fn(),
    replace: vi.fn(),
    containerRead: vi.fn(),
    create: vi.fn(),
}));

vi.mock('../session/DocumentSession', () => ({
    withContainer: vi.fn(async (_connection, operation) =>
        operation({ item: mocks.item, read: mocks.containerRead, items: { create: mocks.create } }),
    ),
}));
vi.mock('../priorityLevel', () => ({ resolveEffectivePriorityLevel: () => 'Low' }));

const connection: NoSqlQueryConnection = {
    containerId: 'container',
    credentials: [],
    databaseId: 'database',
    endpoint: 'https://localhost',
    isEmulator: true,
};
const record = { id: 'item+1', pk: 'first', region: false, _rid: 'original-rid', _etag: 'original-etag' };
const edited = { id: record.id, pk: record.pk, region: record.region, note: 'updated' };
const descriptor = new DocumentFileDescriptor(connection, 'container-rid', { paths: ['/pk', '/region'] }, 'container');

describe('DocumentFileDescriptor', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.item.mockReturnValue({ read: mocks.read, replace: mocks.replace });
        mocks.read.mockResolvedValue({ resource: record });
        mocks.replace.mockResolvedValue({ resource: { ...record, ...edited, _etag: 'updated-etag' } });
        mocks.containerRead.mockResolvedValue({ resource: { _rid: 'container-rid' } });
        mocks.create.mockResolvedValue({ resource: record });
    });

    it('uses the original identity and ETag, and never forwards editable system fields', async () => {
        const snapshot = await descriptor.open(record);
        const updated = await descriptor.upload(snapshot, JSON.stringify({ ...edited, _etag: 'forged' }));

        expect(JSON.parse(snapshot.text)).toEqual({ id: edited.id, pk: edited.pk, region: edited.region });
        expect(mocks.item).toHaveBeenLastCalledWith(record.id, ['first', false]);
        expect(mocks.replace).toHaveBeenCalledWith(
            edited,
            expect.objectContaining({ accessCondition: { type: 'IfMatch', condition: 'original-etag' } }),
        );
        expect(updated.target?.etag).toBe('updated-etag');
    });

    it.each([{ id: 'other' }, { pk: 'other' }, { region: true }])('rejects identity changes: %j', async (changes) => {
        const snapshot = await descriptor.open(record);

        await expect(descriptor.upload(snapshot, JSON.stringify({ ...edited, ...changes }))).rejects.toThrow(
            'The item ID and partition key cannot be changed',
        );
        expect(mocks.replace).not.toHaveBeenCalled();
    });

    it('does not silently reload a different item at the same address', async () => {
        const snapshot = await descriptor.open(record);

        mocks.read.mockResolvedValue({ resource: { ...record, _rid: 'replacement-rid' } });
        await expect(descriptor.reload(snapshot)).rejects.toThrow('did not return the expected resource');
    });

    it('creates a draft once and subsequently updates using the returned ETag', async () => {
        const snapshot = await descriptor.upload(descriptor.newDraft(), JSON.stringify(edited));
        await descriptor.upload(snapshot, JSON.stringify(edited));

        expect(mocks.create).toHaveBeenCalledTimes(1);
        expect(mocks.replace).toHaveBeenCalledTimes(1);
        expect(mocks.replace).toHaveBeenCalledWith(
            edited,
            expect.objectContaining({ accessCondition: { type: 'IfMatch', condition: record._etag } }),
        );
    });

    it('does not create in a replacement container with the same name', async () => {
        mocks.containerRead.mockResolvedValue({ resource: { _rid: 'replacement-container-rid' } });

        await expect(descriptor.upload(descriptor.newDraft(), JSON.stringify(edited))).rejects.toThrow();
        expect(mocks.create).not.toHaveBeenCalled();
    });

    it('reports an ETag conflict without exposing the SDK error message', async () => {
        const snapshot = await descriptor.open(record);

        mocks.replace.mockRejectedValue({ code: 412, message: 'private SDK error payload' });
        await expect(descriptor.upload(snapshot, JSON.stringify(edited))).rejects.toThrow(
            'The item changed in the cloud. Reload it before uploading again.',
        );
    });
});
