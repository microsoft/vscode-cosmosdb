/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import {
    createGremlinService,
    resolveTransport,
    type AccountSnapshot,
    type CreateGraphInput,
    type DataPlaneTransport,
    type HostContext,
    type TelemetryEvent,
} from '../../../src/gremlin/core/index.js';
import { armAccount, createFakeHttpClient, type Responder } from '../../shared/fakes.js';

const snapshot = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Gremlin',
    capabilities: ['EnableGremlin'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const DATABASES = '/gremlinDatabases?';
const DB = '/gremlinDatabases/db1?';
const GRAPH = '/gremlinDatabases/db1/graphs/g1?';

const dataPlane = (
    credentialKind: DataPlaneTransport['credentialKind'] = 'key',
    overrides: Partial<DataPlaneTransport> = {},
): DataPlaneTransport => ({
    credentialKind,
    listDatabases: vi.fn(async () => []),
    listContainers: vi.fn(async () => []),
    listOffers: vi.fn(async () => []),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: true })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
    ...overrides,
});

const createHost = (
    routes: Record<string, Responder[]>,
    overrides: Partial<HostContext> & { dataPlane?: DataPlaneTransport } = {},
) => {
    const fake = createFakeHttpClient(routes);
    const telemetry: TelemetryEvent[] = [];
    const { dataPlane: plane, ...rest } = overrides;
    const host: HostContext = {
        account: armAccount,
        accountSnapshot: snapshot(),
        authType: 'AAD',
        transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 }, dataPlane: plane },
        credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        telemetry: { track: (event) => telemetry.push(event) },
        notifications: {
            progress: vi.fn(() => ({ complete: vi.fn(), fail: vi.fn() })),
            info: vi.fn(),
            error: vi.fn(),
        },
        ...rest,
    };
    return { host, requests: fake.requests, telemetry };
};

const ALL = {
    indexingMode: 'consistent' as const,
    automatic: true,
    includedPaths: [{ path: '/*' }],
    excludedPaths: [],
};

const input = (overrides: Partial<CreateGraphInput> = {}): CreateGraphInput => ({
    database: { id: 'db1', isNew: true },
    graphId: 'g1',
    partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
    indexingPolicy: ALL,
    throughput: { mode: 'autoscale', maxThroughput: 1000 },
    hasSharedThroughput: false,
    ...overrides,
});

describe('routing (GR3)', () => {
    it('ARM for Entra ID sessions; the data plane for connection strings and enableSDKoperations', () => {
        expect(resolveTransport(createHost({}).host)).toBe('arm');
        expect(resolveTransport(createHost({}, { authType: 'ConnectionString' }).host)).toBe('dataPlane');
        expect(resolveTransport(createHost({}, { featureFlags: { enableSDKoperations: true } }).host)).toBe(
            'dataPlane',
        );
        expect(resolveTransport(createHost({}, { transport: { mode: 'arm' } }).host)).toBe('arm');
    });
});

describe('createGraph over ARM', () => {
    it('GETs then PUTs the new database (options {}), then PUTs the graph body', async () => {
        const { host, requests, telemetry } = createHost({
            [`GET ${DB}`]: [{ status: 404, body: { code: 'NotFound' } }],
            [`PUT ${DB}`]: [{ status: 200, body: {} }],
            [`PUT ${GRAPH}`]: [{ status: 200, body: {} }],
        });
        const event = await createGremlinService(host).createGraph(input());
        expect(event).toEqual({
            databaseId: 'db1',
            containerId: 'g1',
            databaseCreated: true,
            containerCreated: true,
            partitionKeyPaths: ['/pk'],
        });
        expect(requests.map((request) => request.method)).toEqual(['GET', 'PUT', 'PUT']);
        expect(JSON.parse(requests[1].body!)).toEqual({ properties: { resource: { id: 'db1' }, options: {} } });
        expect(JSON.parse(requests[2].body!)).toEqual({
            properties: {
                resource: { id: 'g1', indexingPolicy: ALL, partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 } },
                options: { autoscaleSettings: { maxThroughput: 1000 } },
            },
        });
        const success = telemetry.find((entry) => entry.name === 'CreateContainer' && entry.phase === 'success');
        expect(success?.properties).toEqual({
            transport: 'arm',
            newDatabase: true,
            throughputMode: 'autoscale',
            sharedThroughput: false,
            indexing: 'automatic',
        });
        expect(JSON.stringify(telemetry)).not.toContain('db1');
    });

    it("an existing graph is refused with Data Explorer's text and nothing is written (I2)", async () => {
        const { host, requests } = createHost({ [`GET ${GRAPH}`]: [{ status: 200, body: { name: 'g1' } }] });
        await expect(
            createGremlinService(host).createGraph(input({ database: { id: 'db1', isNew: false } })),
        ).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create graph failed: graph with id g1 already exists',
        });
        expect(requests.map((request) => request.method)).toEqual(['GET']);
    });

    it('an existing database is refused before any PUT', async () => {
        const { host } = createHost({ [`GET ${DB}`]: [{ status: 200, body: { name: 'db1' } }] });
        await expect(createGremlinService(host).createGraph(input())).rejects.toMatchObject({
            message: 'Create database failed: database with id db1 already exists',
        });
    });

    it('an existing Quick start SampleDB is refused with AlreadyExists and nothing is written', async () => {
        const { host, requests } = createHost({
            ['GET /gremlinDatabases/SampleDB?']: [{ status: 200, body: { name: 'SampleDB' } }],
        });
        await expect(
            createGremlinService(host).createGraph(
                input({
                    database: { id: 'SampleDB', isNew: true },
                    graphId: 'Persons',
                    partitionKey: { paths: ['/name'], kind: 'Hash', version: 2 },
                    throughput: { mode: 'manual', throughput: 400 },
                }),
            ),
        ).rejects.toMatchObject({ code: 'AlreadyExists' });
        expect(requests.map((request) => request.method)).toEqual(['GET']);
    });

    it('reports partial success when the graph PUT fails after the database PUT (I8)', async () => {
        const { host } = createHost({
            [`GET ${DB}`]: [{ status: 404, body: { code: 'NotFound' } }],
            [`PUT ${DB}`]: [{ status: 200, body: {} }],
            [`PUT ${GRAPH}`]: [
                { status: 400, body: { error: { code: 'BadRequest', message: 'Partition key is invalid' } } },
            ],
        });
        await expect(createGremlinService(host).createGraph(input())).rejects.toMatchObject({
            partial: { databaseCreated: true, databaseId: 'db1' },
        });
    });

    it('New Database PUTs gremlinDatabases/{db} with options {}', async () => {
        const { host, requests } = createHost({
            [`GET ${DB}`]: [{ status: 404, body: { code: 'NotFound' } }],
            [`PUT ${DB}`]: [{ status: 200, body: {} }],
        });
        await createGremlinService(host).createDatabase({ databaseId: 'db1' });
        expect(JSON.parse(requests[1].body!)).toEqual({ properties: { resource: { id: 'db1' }, options: {} } });
    });

    it('lists databases and deletes graphs and databases on the Gremlin paths', async () => {
        const { host, requests } = createHost({
            [`GET ${DATABASES}`]: [
                { status: 200, body: { value: [{ name: 'db1', properties: { resource: { id: 'db1' } } }] } },
            ],
            [`DELETE ${GRAPH}`]: [{ status: 204 }],
            [`DELETE ${DB}`]: [{ status: 404, body: { error: { code: 'NotFound' } } }],
        });
        const service = createGremlinService(host);
        expect(await service.listDatabases()).toEqual([{ id: 'db1', offer: undefined }]);
        expect(await service.deleteContainer({ databaseId: 'db1', containerId: 'g1' })).toMatchObject({
            alreadyDeleted: false,
        });
        expect(await service.deleteDatabase({ databaseId: 'db1' })).toMatchObject({ alreadyDeleted: true });
        expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
            'GET /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/gremlinDatabases',
            'DELETE /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/gremlinDatabases/db1/graphs/g1',
            'DELETE /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/gremlinDatabases/db1',
        ]);
    });
});

describe('createGraph over the data plane (connection-string sessions)', () => {
    it('createIfNotExists + containers.create without fullTextPolicy (F5) after a new-database pre-check', async () => {
        const plane = dataPlane();
        const { host, requests } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        const event = await createGremlinService(host).createGraph(
            input({ throughput: { mode: 'manual', throughput: 400 } }),
        );
        expect(event.databaseCreated).toBe(true);
        expect(event.partitionKeyPaths).toEqual(['/pk']);
        expect(requests).toEqual([]);
        expect(plane.listDatabases).toHaveBeenCalledTimes(1);
        const [databaseBody, containerBody] = vi.mocked(plane.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'db1' });
        expect(containerBody).toEqual({
            id: 'g1',
            partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
            indexingPolicy: ALL,
            throughput: 400,
        });
        expect(containerBody).not.toHaveProperty('fullTextPolicy');
    });

    it('maps a 409 to AlreadyExists with partial success when the database was new (I15)', async () => {
        const conflict = Object.assign(new Error('Conflict'), { code: 409, databaseCreated: true });
        const plane = dataPlane('key', { createContainer: vi.fn(async () => Promise.reject(conflict)) });
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        await expect(createGremlinService(host).createGraph(input())).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create graph failed: graph with id g1 already exists',
            partial: { databaseCreated: true, databaseId: 'db1' },
        });
    });

    it('refuses an existing Quick start SampleDB with AlreadyExists before any write', async () => {
        const plane = dataPlane('key', { listDatabases: vi.fn(async () => [{ id: 'SampleDB' }]) });
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        await expect(
            createGremlinService(host).createGraph(
                input({ database: { id: 'SampleDB', isNew: true }, graphId: 'Persons' }),
            ),
        ).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create database failed: database with id SampleDB already exists',
        });
        expect(plane.createContainer).not.toHaveBeenCalled();
    });

    it('does not pre-check when the graph goes into an existing database', async () => {
        const plane = dataPlane('key', { listDatabases: vi.fn(async () => [{ id: 'db1' }]) });
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        await createGremlinService(host).createGraph(input({ database: { id: 'db1', isNew: false } }));
        expect(plane.listDatabases).not.toHaveBeenCalled();
        expect(plane.createContainer).toHaveBeenCalledTimes(1);
    });

    it('refuses Entra ID data-plane writes up front (I5)', async () => {
        const plane = dataPlane('aad');
        const { host } = createHost({}, { featureFlags: { enableSDKoperations: true }, dataPlane: plane });
        const service = createGremlinService(host);
        await expect(service.createGraph(input())).rejects.toMatchObject({ code: 'UnsupportedAuthForManagement' });
        await expect(service.createDatabase({ databaseId: 'db1' })).rejects.toMatchObject({
            code: 'UnsupportedAuthForManagement',
        });
        expect(service.checkDeleteSupport()).toMatchObject({ supported: false });
        expect(plane.createContainer).not.toHaveBeenCalled();
    });

    it('New Database uses databases.create with the id as given', async () => {
        const plane = dataPlane();
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        await createGremlinService(host).createDatabase({ databaseId: ' db1' });
        expect(vi.mocked(plane.createDatabase).mock.calls[0][0]).toEqual({ id: ' db1' });
    });
});

describe('account check', () => {
    it('refuses a non-Gremlin account read over ARM', async () => {
        const { host } = createHost({
            'GET /databaseAccounts/acct?': [
                { status: 200, body: { properties: { capabilities: [{ name: 'EnableMongo' }] } } },
            ],
        });
        await expect(createGremlinService({ ...host, accountSnapshot: undefined }).getAccount()).rejects.toMatchObject({
            code: 'NotGremlinAccount',
        });
    });
});

describe('host account reader (account-key sessions)', () => {
    const readerHost = (readAccountSnapshot: () => Promise<AccountSnapshot>) =>
        createHost(
            {},
            {
                account: undefined,
                accountSnapshot: undefined,
                authType: 'ConnectionString',
                credentials: undefined,
                readAccountSnapshot,
                transport: { mode: 'dataPlane', dataPlane: dataPlane() },
            },
        );

    it('reads the account once through the host, shared by concurrent callers, without ARM', async () => {
        const read = vi.fn(async () => snapshot({ capacityMode: 'Serverless' }));
        const { host, requests, telemetry } = readerHost(read);
        const service = createGremlinService(host);
        const [first, second] = await Promise.all([service.getAccount(), service.getAccount()]);
        expect(first).toBe(second);
        expect(first.capacityMode).toBe('Serverless');
        expect(read).toHaveBeenCalledTimes(1);
        expect(requests).toEqual([]);
        expect(telemetry.find((event) => event.name === 'ReadAccount')?.properties).toMatchObject({
            transport: 'dataPlane',
        });
    });

    it('wraps a failed read as a data-plane error and retries on the next call', async () => {
        const read = vi
            .fn<() => Promise<AccountSnapshot>>()
            .mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { code: 403 }))
            .mockResolvedValueOnce(snapshot());
        const service = createGremlinService(readerHost(read).host);
        await expect(service.getAccount()).rejects.toMatchObject({ code: 'DataPlaneRequestFailed', status: 403 });
        await expect(service.getAccount()).resolves.toMatchObject({ apiKind: 'Gremlin' });
        expect(read).toHaveBeenCalledTimes(2);
    });

    it('prefers a supplied accountSnapshot over the reader', async () => {
        const read = vi.fn(async () => snapshot({ capacityMode: 'Serverless' }));
        const { host } = readerHost(read);
        const account = await createGremlinService({ ...host, accountSnapshot: snapshot() }).getAccount();
        expect(account.capacityMode).toBeUndefined();
        expect(read).not.toHaveBeenCalled();
    });
});
