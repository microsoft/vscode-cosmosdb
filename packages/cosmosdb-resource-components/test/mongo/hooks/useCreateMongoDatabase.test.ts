/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
    useCreateMongoDatabase,
    type AccountSnapshot,
    type HostContext,
    type UseCreateMongoDatabaseOptions,
} from '../../../src/mongo/index.js';
import { armAccount, createFakeHttpClient } from '../../shared/fakes.js';

const DB = '/mongodbDatabases/db1?';

const snapshot = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Mongo',
    capabilities: ['EnableMongo'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const createHost = (accountSnapshot = snapshot()) => {
    const fake = createFakeHttpClient({
        [`GET ${DB}`]: [{ status: 404 }],
        [`PUT ${DB}`]: [{ status: 200, body: {} }],
    });
    const host: HostContext = {
        account: armAccount,
        accountSnapshot,
        authType: 'AAD',
        transport: { mode: 'arm', httpClient: fake.client, lro: { initialDelayMs: 1 } },
        credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
    };
    const putBodies = () =>
        fake.requests.filter((request) => request.method === 'PUT').map((request) => JSON.parse(request.body!));
    return { host, putBodies };
};

const renderReady = async (host: HostContext, options?: UseCreateMongoDatabaseOptions) => {
    const rendered = renderHook(() => useCreateMongoDatabase(host, options));
    await waitFor(() => expect(rendered.result.current.status).toBe('ready'));
    return rendered;
};

describe('useCreateMongoDatabase shared throughput', () => {
    it('is database id only without the option (opt-out): no field and no throughput submitted', async () => {
        const { host, putBodies } = createHost();
        const { result } = await renderReady(host);
        expect(result.current.sharedThroughput).toBeUndefined();
        act(() => result.current.setDatabaseId('db1'));
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([{ properties: { resource: { id: 'db1' }, options: {} } }]);
    });

    it('is database id only with sharedThroughput: false', async () => {
        const { host, putBodies } = createHost();
        const { result } = await renderReady(host, { sharedThroughput: false });
        expect(result.current.sharedThroughput).toBeUndefined();
        act(() => result.current.setDatabaseId('db1'));
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([{ properties: { resource: { id: 'db1' }, options: {} } }]);
    });

    it('opted in: exposes the field with the collection wording and submits nothing while sharing is unchecked', async () => {
        const { host, putBodies } = createHost();
        const { result } = await renderReady(host, { sharedThroughput: true });
        expect(result.current.sharedThroughput).toMatchObject({
            value: undefined,
            errorMessage: undefined,
            label: 'Share throughput across collections',
        });
        act(() => result.current.setDatabaseId('db1'));
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([{ properties: { resource: { id: 'db1' }, options: {} } }]);
    });

    it.each([
        [{ mode: 'manual', throughput: 400 } as const, { throughput: 400 }],
        [{ mode: 'autoscale', maxThroughput: 4000 } as const, { autoscaleSettings: { maxThroughput: 4000 } }],
    ])('opted in: submits %o with the database id', async (setting, options) => {
        const { host, putBodies } = createHost();
        const { result } = await renderReady(host, { sharedThroughput: true });
        act(() => {
            result.current.setDatabaseId('db1');
            result.current.sharedThroughput!.onChange(setting);
        });
        expect(result.current.sharedThroughput?.value).toEqual(setting);
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([{ properties: { resource: { id: 'db1' }, options } }]);
    });

    it('hides the field on serverless accounts and submits the id only', async () => {
        const { host, putBodies } = createHost(snapshot({ capabilities: ['EnableMongo', 'EnableServerless'] }));
        const { result } = await renderReady(host, { sharedThroughput: true });
        expect(result.current.sharedThroughput).toBeUndefined();
        act(() => result.current.setDatabaseId('db1'));
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([{ properties: { resource: { id: 'db1' }, options: {} } }]);
    });

    it('blocks submit on an out-of-range value and shows the error only after a submit attempt', async () => {
        const { host, putBodies } = createHost();
        const { result } = await renderReady(host, { sharedThroughput: true });
        act(() => {
            result.current.setDatabaseId('db1');
            result.current.sharedThroughput!.onChange({ mode: 'manual', throughput: 300 });
        });
        expect(result.current.sharedThroughput?.errorMessage).toBeUndefined();
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([]);
        expect(result.current.sharedThroughput?.errorMessage).toBe('Throughput must be at least 400 RU/s');

        act(() => result.current.sharedThroughput!.onChange({ mode: 'autoscale', maxThroughput: 1500 }));
        expect(result.current.sharedThroughput?.errorMessage).toBe(
            'Autoscale max RU/s must be a multiple of 1000 and at least 1000',
        );
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([]);

        act(() => result.current.sharedThroughput!.onChange({ mode: 'autoscale', maxThroughput: 2000 }));
        expect(result.current.sharedThroughput?.errorMessage).toBeUndefined();
        await act(async () => {
            await result.current.submit();
        });
        expect(putBodies()).toEqual([
            { properties: { resource: { id: 'db1' }, options: { autoscaleSettings: { maxThroughput: 2000 } } } },
        ]);
    });
});
