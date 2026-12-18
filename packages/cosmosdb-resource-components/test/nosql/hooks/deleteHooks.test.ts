/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
    type AccountSnapshot,
    type DataPlaneTransport,
    type HostContext,
    type TelemetryEvent,
} from '../../../src/nosql/core/index.js';
import { DELETE_FEEDBACK_MAX_LENGTH } from '../../../src/nosql/core/index.js';
import { getDeleteFormErrorMessage, useDeleteContainer, useDeleteDatabase } from '../../../src/nosql/hooks/index.js';

const account: AccountSnapshot = {
    apiKind: 'SQL',
    capabilities: [],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
};

/** `databases` maps each database id to its number of containers. */
const transport = (databases: Record<string, number>, overrides: Partial<DataPlaneTransport> = {}) =>
    ({
        credentialKind: 'key',
        listDatabases: vi.fn(async () => Object.keys(databases).map((id) => ({ id, selfLink: `dbs/${id}/` }))),
        listContainers: vi.fn(async (databaseId: string) =>
            Array.from({ length: databases[databaseId] ?? 0 }, (_, index) => ({ id: `c${index + 1}` })),
        ),
        listOffers: vi.fn(async () => []),
        createDatabase: vi.fn(async () => undefined),
        createContainer: vi.fn(async () => ({ databaseCreated: false })),
        deleteDatabase: vi.fn(async () => undefined),
        deleteContainer: vi.fn(async () => undefined),
        ...overrides,
    }) satisfies DataPlaneTransport;

const makeHost = (dataPlane: DataPlaneTransport) => {
    const telemetry: TelemetryEvent[] = [];
    const notifications = {
        progress: vi.fn(() => ({ complete: vi.fn(), fail: vi.fn() })),
        info: vi.fn(),
        error: vi.fn(),
    };
    const host: HostContext = {
        accountSnapshot: account,
        transport: { mode: 'dataPlane', dataPlane },
        credentials: {},
        telemetry: { track: (event) => telemetry.push(event) },
        notifications,
    };
    return { host, telemetry, notifications };
};

describe('useDeleteDatabase', () => {
    it("with a database id: no picker, Data Explorer's texts, feedback for the last non-empty database", async () => {
        const dataPlane = transport({ db1: 1 });
        const { host, telemetry, notifications } = makeHost(dataPlane);
        const onDeleted = vi.fn();
        const { result } = renderHook(() => useDeleteDatabase(host, { databaseId: 'db1', onDeleted }));

        expect(result.current.databasePicker.visible).toBe(false);
        expect(result.current.targetId).toBe('db1');
        expect(result.current.text).toEqual({
            title: 'Delete Database',
            warning:
                'Warning! The action you are about to take cannot be undone. Continuing will permanently delete this resource and all of its children resources.',
            copyableIdLabel: 'Database Id:',
            confirmPrompt: 'Confirm by typing the Database id (name)',
            feedbackTitle: 'Help us improve Azure Cosmos DB!',
            feedbackReason: 'What is the reason why you are deleting this Database?',
        });
        await waitFor(() => expect(result.current.feedback.visible).toBe(true));
        expect(telemetry.filter((event) => event.phase === 'open')).toEqual([
            { name: 'DeleteDatabase', phase: 'open' },
        ]);

        act(() => result.current.confirm.setText('DB1'));
        await act(() => result.current.submit());
        expect(result.current.confirm.error).toBe(
            'Input Database name "DB1" does not match the selected Database "db1"',
        );
        expect(getDeleteFormErrorMessage(result.current)).toBe(result.current.confirm.error);
        expect(notifications.error).not.toHaveBeenCalled();
        expect(dataPlane.deleteDatabase).not.toHaveBeenCalled();

        act(() => {
            result.current.confirm.setText('  db1 ');
            result.current.feedback.setText('done testing');
        });
        await act(() => result.current.submit());
        expect(dataPlane.deleteDatabase).toHaveBeenCalledWith('db1', undefined);
        expect(onDeleted).toHaveBeenCalledWith({
            kind: 'database',
            databaseId: 'db1',
            alreadyDeleted: false,
            feedback: 'done testing',
        });
        expect(result.current.confirm.error).toBeUndefined();
    });

    it('clamps feedback to 1,000 UTF-16 code units, and submitting at the limit still deletes', async () => {
        const dataPlane = transport({ db1: 1 });
        const { host } = makeHost(dataPlane);
        const onDeleted = vi.fn();
        const { result } = renderHook(() => useDeleteDatabase(host, { databaseId: 'db1', onDeleted }));
        await waitFor(() => expect(result.current.feedback.visible).toBe(true));
        expect(result.current.feedback.maxLength).toBe(DELETE_FEEDBACK_MAX_LENGTH);
        expect(DELETE_FEEDBACK_MAX_LENGTH).toBe(1000);

        // A surrogate pair counts as two code units, like native `maxLength`.
        act(() => result.current.feedback.setText('\u{1F600}'.repeat(600)));
        expect(result.current.feedback.text).toHaveLength(1000);
        act(() => result.current.feedback.setText('FEEDBACK_SENTINEL_'.padEnd(1500, 'x')));
        expect(result.current.feedback.text).toBe('FEEDBACK_SENTINEL_'.padEnd(1000, 'x'));

        act(() => result.current.confirm.setText('db1'));
        expect(result.current.canSubmit).toBe(true);
        await act(() => result.current.submit());
        expect(dataPlane.deleteDatabase).toHaveBeenCalled();
        expect(onDeleted.mock.calls[0]?.[0].feedback).toHaveLength(1000);
    });

    it('without a database id: shows the picker and no feedback when the account has other databases', async () => {
        const dataPlane = transport({ shared: 0, dedicated: 2 });
        const { host } = makeHost(dataPlane);
        const onDeleted = vi.fn();
        const { result } = renderHook(() => useDeleteDatabase(host, { onDeleted }));

        expect(result.current.databasePicker).toMatchObject({ visible: true, status: 'loading' });
        await waitFor(() => expect(result.current.databasePicker.status).toBe('ready'));
        expect(result.current.databasePicker.options).toEqual(['shared', 'dedicated']);
        expect(result.current.canSubmit).toBe(false);

        act(() => result.current.selectDatabase('dedicated'));
        expect(result.current.targetId).toBe('dedicated');
        expect(result.current.canSubmit).toBe(true);
        act(() => result.current.confirm.setText('dedicated'));
        await act(() => result.current.submit());
        expect(onDeleted).toHaveBeenCalledWith({ kind: 'database', databaseId: 'dedicated', alreadyDeleted: false });
        // The picker's list is reused, so the eligibility check does not list databases again.
        expect(dataPlane.listDatabases).toHaveBeenCalledTimes(1);
    });

    it('refuses Entra ID data-plane credentials without reading or deleting', async () => {
        const dataPlane = transport({ db1: 1 }, { credentialKind: 'aad' });
        const { host } = makeHost(dataPlane);
        const { result } = renderHook(() => useDeleteDatabase(host));
        expect(result.current.unsupported?.code).toBe('UnsupportedAuthForManagement');
        expect(result.current.databasePicker.status).toBe('ready');
        expect(result.current.canSubmit).toBe(false);
        expect(getDeleteFormErrorMessage(result.current)).toMatch(/^Deleting databases or containers is not supported/);
        await act(() => result.current.submit());
        expect(dataPlane.listDatabases).not.toHaveBeenCalled();
        expect(dataPlane.deleteDatabase).not.toHaveBeenCalled();
    });

    it('shows delete failures and keeps the panel usable', async () => {
        const dataPlane = transport(
            { db1: 0, db2: 0 },
            {
                deleteDatabase: vi.fn(async () => {
                    throw Object.assign(new Error('Request rate is large'), { code: 429 });
                }),
            },
        );
        const { host } = makeHost(dataPlane);
        const onDeleted = vi.fn();
        const { result } = renderHook(() => useDeleteDatabase(host, { databaseId: 'db1', onDeleted }));
        act(() => result.current.confirm.setText('db1'));
        await act(() => result.current.submit());
        expect(result.current.submitError).toMatchObject({ code: 'DataPlaneRequestFailed', status: 429 });
        expect(getDeleteFormErrorMessage(result.current)).toBe('Request rate is large');
        expect(result.current.isExecuting).toBe(false);
        expect(onDeleted).not.toHaveBeenCalled();
    });

    it('reports an already-deleted database without the feedback text, and still after unmount', async () => {
        let finish: () => void = () => undefined;
        const dataPlane = transport(
            { db1: 1 },
            {
                deleteDatabase: vi.fn(
                    () =>
                        new Promise<void>((_, reject) => {
                            finish = () => reject(Object.assign(new Error('Not Found'), { code: 404 }));
                        }),
                ),
            },
        );
        const { host } = makeHost(dataPlane);
        const onDeleted = vi.fn();
        const { result, unmount } = renderHook(() => useDeleteDatabase(host, { databaseId: 'db1', onDeleted }));
        await waitFor(() => expect(result.current.feedback.visible).toBe(true));
        act(() => {
            result.current.confirm.setText('db1');
            result.current.feedback.setText('bye');
        });
        let pending: Promise<unknown> = Promise.resolve();
        act(() => {
            pending = result.current.submit();
        });
        expect(result.current.isExecuting).toBe(true);
        unmount();
        finish();
        await pending;
        expect(onDeleted).toHaveBeenCalledWith({ kind: 'database', databaseId: 'db1', alreadyDeleted: true });
    });
});

describe('useDeleteContainer', () => {
    it('without ids: picks a database, then a container, and resets the confirmation on each change', async () => {
        const dataPlane = transport({ db1: 2, db2: 1 });
        const { host } = makeHost(dataPlane);
        const onDeleted = vi.fn();
        const { result } = renderHook(() => useDeleteContainer(host, { onDeleted }));

        expect(result.current.databasePicker.visible).toBe(true);
        expect(result.current.containerPicker).toMatchObject({ visible: true, options: [] });
        await waitFor(() => expect(result.current.databasePicker.options).toEqual(['db1', 'db2']));

        act(() => result.current.selectDatabase('db1'));
        await waitFor(() => expect(result.current.containerPicker.options).toEqual(['c1', 'c2']));
        expect(dataPlane.listContainers).toHaveBeenCalledWith('db1', expect.anything());
        act(() => result.current.selectContainer('c2'));
        expect(result.current.targetId).toBe('c2');
        act(() => result.current.confirm.setText('c2'));
        act(() => result.current.selectDatabase('db2'));
        expect(result.current.containerId).toBeUndefined();
        expect(result.current.confirm.text).toBe('');
        await waitFor(() => expect(result.current.containerPicker.options).toEqual(['c1']));

        act(() => result.current.selectContainer('c1'));
        act(() => result.current.confirm.setText('c1'));
        await act(() => result.current.submit());
        expect(dataPlane.deleteContainer).toHaveBeenCalledWith('db2', 'c1', undefined);
        expect(onDeleted).toHaveBeenCalledWith({
            kind: 'container',
            databaseId: 'db2',
            containerId: 'c1',
            alreadyDeleted: false,
        });
    });

    it('with a database id only: shows just the container picker', async () => {
        const { host } = makeHost(transport({ db1: 1 }));
        const { result } = renderHook(() => useDeleteContainer(host, { databaseId: 'db1' }));
        expect(result.current.databasePicker.visible).toBe(false);
        expect(result.current.containerPicker.visible).toBe(true);
        await waitFor(() => expect(result.current.containerPicker.options).toEqual(['c1']));
        expect(result.current.text).toMatchObject({
            title: 'Delete Container',
            copyableIdLabel: 'Container Id:',
            confirmPrompt: 'Confirm by typing the container id',
            feedbackReason: 'What is the reason why you are deleting this container?',
        });
    });

    it('with both ids: no picker; feedback only for the last container of a non-shared database', async () => {
        const dataPlane = transport({ db1: 1 });
        const { host } = makeHost(dataPlane);
        const { result } = renderHook(() => useDeleteContainer(host, { databaseId: 'db1', containerId: 'c1' }));
        expect(result.current.databasePicker.visible).toBe(false);
        expect(result.current.containerPicker.visible).toBe(false);
        expect(result.current.targetId).toBe('c1');
        await waitFor(() => expect(result.current.feedback.visible).toBe(true));
        act(() => result.current.confirm.setText('C1'));
        await act(() => result.current.submit());
        expect(result.current.confirm.error).toBe('Input id C1 does not match the selected c1');
    });

    it('ignores a container id passed without its database id', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { host } = makeHost(transport({ db1: 1 }));
        const { result } = renderHook(() => useDeleteContainer(host, { containerId: 'c1' }));
        expect(result.current.databasePicker.visible).toBe(true);
        expect(result.current.containerPicker.visible).toBe(true);
        expect(result.current.containerId).toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(result.current.databasePicker.status).toBe('ready'));
        warn.mockRestore();
    });
});
