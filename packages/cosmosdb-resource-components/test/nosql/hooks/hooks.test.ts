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
import { useCreateContainer, useCreateDatabase } from '../../../src/nosql/hooks/index.js';

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'SQL',
    capabilities: [],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const transport = (overrides: Partial<DataPlaneTransport> = {}): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => [
        { id: 'shared', selfLink: 'dbs/S/' },
        { id: 'dedicated', selfLink: 'dbs/D/' },
    ]),
    listContainers: vi.fn(async () => []),
    listOffers: vi.fn(async () => [{ id: 'o', resource: 'dbs/S/', content: { offerThroughput: 400 } }]),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: true })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
    ...overrides,
});

const makeHost = (dataPlane: DataPlaneTransport, overrides: Partial<HostContext> = {}) => {
    const telemetry: TelemetryEvent[] = [];
    const host: HostContext = {
        accountSnapshot: account(),
        transport: { mode: 'dataPlane', dataPlane },
        credentials: {},
        telemetry: { track: (event) => telemetry.push(event) },
        ...overrides,
    };
    return { host, telemetry };
};

describe('useCreateContainer', () => {
    it('loads databases with offers, initialises the form and emits one open event', async () => {
        const { host, telemetry } = makeHost(transport());
        const { result, rerender } = renderHook(() => useCreateContainer(host, { initialDatabaseId: 'shared' }));
        expect(result.current.status).toBe('loading');
        await waitFor(() => expect(result.current.status).toBe('ready'));
        rerender();
        expect(result.current.context?.databases).toEqual([
            {
                id: 'shared',
                offer: {
                    id: 'o',
                    autoscaleMaxThroughput: undefined,
                    manualThroughput: 400,
                    minimumThroughput: undefined,
                    offerReplacePending: false,
                },
            },
            { id: 'dedicated', offer: undefined },
        ]);
        expect(result.current.state).toMatchObject({ databaseMode: 'existing', selectedDatabaseId: 'shared' });
        expect(result.current.view).toMatchObject({ isSelectedDatabaseShared: true, showThroughput: false });
        expect(telemetry.filter((event) => event.phase === 'open')).toEqual([
            { name: 'CreateContainer', phase: 'open' },
        ]);
    });

    it('does not submit an invalid form', async () => {
        const dataPlane = transport();
        const { host } = makeHost(dataPlane);
        const { result } = renderHook(() => useCreateContainer(host));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        await act(async () => {
            await expect(result.current.submit()).resolves.toBeUndefined();
        });
        expect(result.current.submitAttempted).toBe(true);
        expect(result.current.errors?.isValid).toBe(false);
        expect(dataPlane.createContainer).not.toHaveBeenCalled();
    });

    it('submits a valid form and reports the created resources', async () => {
        const dataPlane = transport();
        const onCreated = vi.fn();
        const { host } = makeHost(dataPlane);
        const { result } = renderHook(() => useCreateContainer(host, { onCreated }));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        act(() => {
            result.current.dispatch({ type: 'setNewDatabaseId', value: 'db' });
            result.current.dispatch({ type: 'setContainerId', value: 'c' });
            result.current.dispatch({ type: 'setPartitionKeyPath', index: 0, value: '/pk' });
        });
        await act(async () => {
            await result.current.submit();
        });
        const expected = {
            databaseId: 'db',
            containerId: 'c',
            databaseCreated: true,
            containerCreated: true,
            partitionKeyPaths: ['/pk'],
        };
        expect(onCreated).toHaveBeenCalledWith(expected);
        expect(result.current.isExecuting).toBe(false);
        expect(dataPlane.createContainer).toHaveBeenCalledWith(
            { id: 'db' },
            expect.objectContaining({
                id: 'c',
                partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
                maxThroughput: 4000,
            }),
            expect.any(AbortSignal),
            true,
        );
    });

    it('switches to the newly created database after partial success so a retry only creates the container', async () => {
        const dataPlane = transport({
            createContainer: vi.fn(async () => {
                throw Object.assign(new Error('Container failed'), { code: 400, databaseCreated: true });
            }),
        });
        const { host } = makeHost(dataPlane);
        const { result } = renderHook(() => useCreateContainer(host));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        act(() => {
            result.current.dispatch({ type: 'setNewDatabaseId', value: 'newdb' });
            result.current.dispatch({ type: 'setContainerId', value: 'c' });
            result.current.dispatch({ type: 'setPartitionKeyPath', index: 0, value: '/pk' });
        });
        await act(async () => {
            await result.current.submit();
        });
        expect(result.current.submitError).toMatchObject({
            code: 'DataPlaneRequestFailed',
            partial: { databaseCreated: true },
        });
        expect(result.current.state).toMatchObject({ databaseMode: 'existing', selectedDatabaseId: 'newdb' });
        expect(result.current.context?.databases.map((database) => database.id)).toContain('newdb');
    });

    it('surfaces load failures and recovers on reload', async () => {
        const listDatabases = vi
            .fn()
            .mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { code: 403 }))
            .mockResolvedValue([]);
        const { host } = makeHost(transport({ listDatabases }));
        const { result } = renderHook(() => useCreateContainer(host));
        await waitFor(() => expect(result.current.status).toBe('error'));
        expect(result.current.loadError?.message).toBe('Forbidden');
        act(() => result.current.reload());
        await waitFor(() => expect(result.current.status).toBe('ready'));
    });

    it('reads the provisioned total only when the account has a throughput cap', async () => {
        const dataPlane = transport();
        const { host } = makeHost(dataPlane, { accountSnapshot: account({ totalThroughputLimit: 4000 }) });
        const { result } = renderHook(() => useCreateContainer(host));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(result.current.context?.provisionedThroughput).toBe(400);
        expect(result.current.view?.throughputCap).toMatchObject({ exceeded: true, cap: 4000 });
    });
});

describe('useCreateDatabase', () => {
    it('computes isFirstResourceCreated only for free-tier accounts', async () => {
        const paid = makeHost(transport());
        const { result: paidResult } = renderHook(() => useCreateDatabase(paid.host));
        await waitFor(() => expect(paidResult.current.status).toBe('ready'));
        expect(paidResult.current.isFirstResourceCreated).toBeUndefined();

        const free = makeHost(transport(), { accountSnapshot: account({ enableFreeTier: true }) });
        const { result: freeResult } = renderHook(() => useCreateDatabase(free.host));
        await waitFor(() => expect(freeResult.current.status).toBe('ready'));
        expect(freeResult.current.isFirstResourceCreated).toBe(true);
    });

    it('validates, submits and surfaces AlreadyExists', async () => {
        const createDatabase = vi
            .fn()
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(Object.assign(new Error('Conflict'), { code: 409 }));
        const onCreated = vi.fn();
        const { host, telemetry } = makeHost(transport({ createDatabase }));
        const { result } = renderHook(() => useCreateDatabase(host, { onCreated }));
        await waitFor(() => expect(result.current.status).toBe('ready'));

        await act(async () => {
            await result.current.submit();
        });
        expect(result.current.errors.databaseId).toBe('validation.idRequired');
        expect(createDatabase).not.toHaveBeenCalled();

        act(() => result.current.setDatabaseId('db1'));
        await act(async () => {
            await result.current.submit();
        });
        expect(onCreated).toHaveBeenCalledWith({ databaseId: 'db1', databaseCreated: true, containerCreated: false });

        await act(async () => {
            await result.current.submit();
        });
        expect(result.current.submitError).toMatchObject({
            code: 'AlreadyExists',
            message: 'Create database failed: database with id db1 already exists',
        });
        expect(telemetry[0]).toEqual({ name: 'CreateDatabase', phase: 'open' });
    });
});
