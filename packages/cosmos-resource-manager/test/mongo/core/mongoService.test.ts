/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import {
    createMongoService,
    resolveCollectionTransport,
    type AccountSnapshot,
    type CreateCollectionInput,
    type DataPlaneTransport,
    type HostContext,
    type MongoProxyCreateCollectionRequest,
    type MongoProxyTransport,
    type TelemetryEvent,
} from '../../../src/mongo/core/index.js';
import { armAccount, createFakeHttpClient, type Responder } from '../../shared/fakes.js';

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

const DATABASES = '/mongodbDatabases?';
const DB = '/mongodbDatabases/db1?';
const COLLECTION = '/mongodbDatabases/db1/collections/c1?';

const recordingProxy = (result?: (request: MongoProxyCreateCollectionRequest) => Promise<void>) => {
    const requests: MongoProxyCreateCollectionRequest[] = [];
    const proxy: MongoProxyTransport = {
        createCollection: vi.fn(async (request: MongoProxyCreateCollectionRequest) => {
            requests.push(request);
            await result?.(request);
        }),
    };
    return { proxy, requests };
};

const dataPlane = (credentialKind: DataPlaneTransport['credentialKind'] = 'tokenProvider'): DataPlaneTransport => ({
    credentialKind,
    listDatabases: vi.fn(async () => []),
    listContainers: vi.fn(async () => []),
    listOffers: vi.fn(async () => []),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: false })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

const createHost = (
    routes: Record<string, Responder[]>,
    overrides: Partial<HostContext> & { proxy?: MongoProxyTransport; dataPlane?: DataPlaneTransport } = {},
) => {
    const fake = createFakeHttpClient(routes);
    const telemetry: TelemetryEvent[] = [];
    const { proxy, dataPlane: plane, ...rest } = overrides;
    const host: HostContext = {
        account: armAccount,
        accountSnapshot: snapshot(),
        authType: 'AAD',
        transport: {
            mode: 'auto',
            httpClient: fake.client,
            lro: { initialDelayMs: 1 },
            mongoProxy: proxy,
            dataPlane: plane,
        },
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

const input = (overrides: Partial<CreateCollectionInput> = {}): CreateCollectionInput => ({
    database: { id: 'db1', isNew: true },
    collectionId: 'c1',
    shardKey: 'pk',
    throughput: { mode: 'autoscale', maxThroughput: 1000 },
    hasSharedThroughput: false,
    wildcardIndex: true,
    ...overrides,
});

describe('resolveCollectionTransport (Data Explorer routing)', () => {
    it('ARM for Entra ID sessions, the proxy for connection strings and enableSDKoperations', () => {
        const { proxy } = recordingProxy();
        expect(resolveCollectionTransport(createHost({}, { proxy }).host)).toBe('arm');
        expect(resolveCollectionTransport(createHost({}, { proxy, authType: 'EncryptedToken' }).host)).toBe('proxy');
        expect(
            resolveCollectionTransport(createHost({}, { proxy, featureFlags: { enableSDKoperations: true } }).host),
        ).toBe('proxy');
        expect(resolveCollectionTransport(createHost({}, { transport: { mode: 'arm' } }).host)).toBe('arm');
    });
});

describe('createCollection over ARM', () => {
    it('GETs then PUTs the new database (options {}), then PUTs the collection; never calls the proxy', async () => {
        const { proxy } = recordingProxy();
        const { host, requests, telemetry } = createHost(
            {
                [`GET ${DB}`]: [{ status: 404, body: { code: 'NotFound' } }],
                [`PUT ${DB}`]: [{ status: 200, body: {} }],
                [`PUT ${COLLECTION}`]: [{ status: 200, body: {} }],
            },
            { proxy },
        );
        const event = await createMongoService(host).createCollection(input({ analyticalStorageTtl: -1 }));
        expect(event).toEqual({
            databaseId: 'db1',
            containerId: 'c1',
            databaseCreated: true,
            containerCreated: true,
            partitionKeyPaths: ['pk'],
        });
        expect(requests.map((request) => request.method)).toEqual(['GET', 'PUT', 'PUT']);
        expect(JSON.parse(requests[1].body!)).toEqual({ properties: { resource: { id: 'db1' }, options: {} } });
        expect(JSON.parse(requests[2].body!)).toEqual({
            properties: {
                resource: {
                    id: 'c1',
                    analyticalStorageTtl: -1,
                    shardKey: { pk: 'Hash' },
                    indexes: [{ key: { keys: ['$**'] } }, { key: { keys: ['_id'] } }],
                },
                options: { autoscaleSettings: { maxThroughput: 1000 } },
            },
        });
        expect(proxy.createCollection).not.toHaveBeenCalled();
        const success = telemetry.find((entry) => entry.name === 'CreateContainer' && entry.phase === 'success');
        expect(success?.properties).toMatchObject({
            transport: 'arm',
            newDatabase: true,
            sharded: true,
            wildcardIndex: true,
            analyticalStore: true,
        });
        expect(JSON.stringify(telemetry)).not.toContain('db1');
    });

    it("refuses an existing database or collection with Data Explorer's text", async () => {
        const { host, requests } = createHost({
            [`GET ${DB}`]: [{ status: 200, body: { name: 'db1' } }],
            [`GET ${COLLECTION}`]: [{ status: 200, body: { name: 'c1' } }],
        });
        const service = createMongoService(host);
        await expect(service.createCollection(input())).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create database failed: database with id db1 already exists',
        });
        await expect(service.createCollection(input({ database: { id: 'db1', isNew: false } }))).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create collection failed: collection with id c1 already exists',
        });
        expect(requests.map((request) => request.method)).toEqual(['GET', 'GET']);
    });

    it('the created event carries the shard key as typed, and none for an unsharded collection', async () => {
        const routes = {
            [`GET ${COLLECTION}`]: [{ status: 404, body: { code: 'NotFound' } }],
            [`PUT ${COLLECTION}`]: [{ status: 200, body: {} }],
        };
        const existing = { database: { id: 'db1', isNew: false } };
        const sharded = await createMongoService(createHost(routes).host).createCollection(
            input({ ...existing, shardKey: 'categoryId' }),
        );
        expect(sharded.partitionKeyPaths).toEqual(['categoryId']);
        const unsharded = await createMongoService(createHost(routes).host).createCollection(
            input({ ...existing, shardKey: undefined }),
        );
        expect(unsharded).not.toHaveProperty('partitionKeyPaths');
    });

    it('reports partial success when the collection PUT fails after the database was created (I8)', async () => {
        const { host } = createHost({
            [`GET ${DB}`]: [{ status: 404, body: { code: 'NotFound' } }],
            [`PUT ${DB}`]: [{ status: 200, body: {} }],
            [`PUT ${COLLECTION}`]: [{ status: 400, body: { code: 'BadRequest', message: 'Shard key is invalid' } }],
        });
        await expect(createMongoService(host).createCollection(input())).rejects.toMatchObject({
            code: 'ArmRequestFailed',
            partial: { databaseCreated: true, databaseId: 'db1' },
        });
    });
});

describe('createCollection over the Mongo proxy (Data Explorer non-ARM sessions)', () => {
    it('without a data-plane transport sends one request with no reads (K4)', async () => {
        const { proxy, requests: proxyRequests } = recordingProxy();
        const { host, requests } = createHost({}, { proxy, authType: 'EncryptedToken' });
        const event = await createMongoService(host).createCollection(input());
        expect(event).toEqual({
            databaseId: 'db1',
            containerId: 'c1',
            databaseCreated: true,
            containerCreated: true,
            partitionKeyPaths: ['pk'],
        });
        expect(requests).toEqual([]);
        expect(proxyRequests).toHaveLength(1);
    });

    it('checks that a new database is absent on the data plane, then sends exactly one request', async () => {
        const { proxy, requests: proxyRequests } = recordingProxy();
        const plane = dataPlane();
        vi.mocked(plane.listDatabases).mockResolvedValue([{ id: 'other' }]);
        const { host, requests, telemetry } = createHost({}, { proxy, dataPlane: plane, authType: 'EncryptedToken' });
        const event = await createMongoService(host).createCollection(input({ analyticalStorageTtl: -1 }));
        expect(event).toEqual({
            databaseId: 'db1',
            containerId: 'c1',
            databaseCreated: true,
            containerCreated: true,
            partitionKeyPaths: ['pk'],
        });
        expect(requests).toEqual([]);
        expect(plane.listDatabases).toHaveBeenCalledTimes(1);
        expect(plane.listContainers).not.toHaveBeenCalled();
        expect(plane.createDatabase).not.toHaveBeenCalled();
        expect(plane.createContainer).not.toHaveBeenCalled();
        expect(proxy.createCollection).toHaveBeenCalledTimes(1);
        const { signal, ...body } = proxyRequests[0];
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(body).toEqual({
            databaseID: 'db1',
            collectionID: 'c1',
            partitionKey: 'pk',
            isAutoscale: true,
            hasSharedThroughput: false,
            offerThroughput: 1000,
            createDatabase: true,
            isSharded: true,
        });
        expect(
            telemetry.find((entry) => entry.name === 'CreateContainer' && entry.phase === 'success')?.properties,
        ).toMatchObject({ transport: 'proxy' });
    });

    it('refuses an existing new-database id with AlreadyExists and sends no proxy request', async () => {
        const { proxy } = recordingProxy();
        const plane = dataPlane();
        vi.mocked(plane.listDatabases).mockResolvedValue([{ id: 'db1' }]);
        const { host } = createHost({}, { proxy, dataPlane: plane, authType: 'EncryptedToken' });
        await expect(createMongoService(host).createCollection(input())).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create database failed: database with id db1 already exists',
        });
        expect(proxy.createCollection).not.toHaveBeenCalled();
        expect(host.notifications?.progress).not.toHaveBeenCalled();
    });

    it('refuses an existing collection id in an existing database and sends no proxy request', async () => {
        const { proxy } = recordingProxy();
        const plane = dataPlane();
        vi.mocked(plane.listContainers).mockResolvedValue([{ id: 'c1' }]);
        const { host } = createHost({}, { proxy, dataPlane: plane, authType: 'EncryptedToken' });
        await expect(
            createMongoService(host).createCollection(input({ database: { id: 'db1', isNew: false } })),
        ).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create collection failed: collection with id c1 already exists',
        });
        expect(plane.listContainers).toHaveBeenCalledWith('db1', undefined);
        expect(plane.listDatabases).not.toHaveBeenCalled();
        expect(proxy.createCollection).not.toHaveBeenCalled();
    });

    it('an absent collection in an existing database: exactly one proxy request, without the shard key when unsharded', async () => {
        const { proxy, requests: proxyRequests } = recordingProxy();
        const plane = dataPlane();
        vi.mocked(plane.listContainers).mockResolvedValue([{ id: 'other' }]);
        const { host } = createHost({}, { proxy, dataPlane: plane, authType: 'EncryptedToken' });
        const event = await createMongoService(host).createCollection(
            input({ database: { id: 'db1', isNew: false }, shardKey: undefined }),
        );
        expect(event).toEqual({ databaseId: 'db1', containerId: 'c1', databaseCreated: false, containerCreated: true });
        expect(proxy.createCollection).toHaveBeenCalledTimes(1);
        expect(proxyRequests[0]).toMatchObject({ createDatabase: false, isSharded: false });
        expect(proxyRequests[0]).not.toHaveProperty('partitionKey');
    });

    it('a failed existence read stops before any proxy request', async () => {
        const { proxy } = recordingProxy();
        const plane = dataPlane();
        vi.mocked(plane.listDatabases).mockRejectedValue(Object.assign(new Error('Forbidden'), { code: 403 }));
        const { host } = createHost({}, { proxy, dataPlane: plane, authType: 'EncryptedToken' });
        await expect(createMongoService(host).createCollection(input())).rejects.toMatchObject({
            code: 'DataPlaneRequestFailed',
            status: 403,
        });
        expect(proxy.createCollection).not.toHaveBeenCalled();
    });

    it('an abort during the existence read rejects as Aborted with no proxy request', async () => {
        const { proxy } = recordingProxy();
        const plane = dataPlane();
        const controller = new AbortController();
        vi.mocked(plane.listDatabases).mockImplementation(async () => {
            controller.abort();
            throw new Error('aborted');
        });
        const { host } = createHost({}, { proxy, dataPlane: plane, authType: 'EncryptedToken' });
        await expect(createMongoService(host).createCollection(input(), controller.signal)).rejects.toMatchObject({
            code: 'Aborted',
        });
        expect(proxy.createCollection).not.toHaveBeenCalled();
    });

    it('does not refuse Entra ID data-plane credentials: the proxy does not use the SDK (I5)', async () => {
        const { proxy } = recordingProxy();
        const { host } = createHost(
            {},
            { proxy, dataPlane: dataPlane('aad'), featureFlags: { enableSDKoperations: true } },
        );
        await expect(createMongoService(host).createCollection(input())).resolves.toMatchObject({
            containerCreated: true,
        });
    });

    it('reports success when the host transport resolves a 403 (K1)', async () => {
        const { proxy } = recordingProxy(async () => undefined);
        const { host } = createHost({}, { proxy, authType: 'EncryptedToken' });
        await expect(createMongoService(host).createCollection(input())).resolves.toMatchObject({
            containerCreated: true,
        });
    });

    it('wraps proxy failures and refuses a missing proxy', async () => {
        const failing = recordingProxy(async () => {
            throw Object.assign(new Error('Error=16500, RetryAfterMs=4'), { status: 400 });
        });
        const { host } = createHost({}, { proxy: failing.proxy, authType: 'EncryptedToken' });
        await expect(createMongoService(host).createCollection(input())).rejects.toMatchObject({
            code: 'ProxyRequestFailed',
            status: 400,
            message: 'Error=16500, RetryAfterMs=4',
        });
        expect(failing.proxy.createCollection).toHaveBeenCalledTimes(1);

        const { host: noProxy } = createHost({}, { authType: 'EncryptedToken' });
        await expect(createMongoService(noProxy).createCollection(input())).rejects.toMatchObject({
            code: 'ProxyNotConfigured',
        });
    });

    it('has no timeout unless the host sets proxyTimeoutMs (K8)', async () => {
        vi.useFakeTimers();
        try {
            let release: () => void = () => undefined;
            const hanging = recordingProxy(
                (request) =>
                    new Promise<void>((resolve, reject) => {
                        release = resolve;
                        request.signal?.addEventListener('abort', () => reject(new Error('aborted')));
                    }),
            );
            const { host } = createHost({}, { proxy: hanging.proxy, authType: 'EncryptedToken' });
            const untimed = createMongoService(host).createCollection(input());
            await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
            release();
            await expect(untimed).resolves.toMatchObject({ containerCreated: true });

            const { host: timed } = createHost({}, { proxy: hanging.proxy, authType: 'EncryptedToken' });
            timed.transport.proxyTimeoutMs = 1000;
            const outcome = createMongoService(timed)
                .createCollection(input())
                .catch((error: unknown) => error);
            await vi.advanceTimersByTimeAsync(1000);
            expect(await outcome).toMatchObject({ code: 'OperationTimedOut' });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('reads and deletes use the mongodbDatabases paths', () => {
    it('lists databases and deletes a collection over ARM', async () => {
        const { host, requests } = createHost({
            [`GET ${DATABASES}`]: [
                { status: 200, body: { value: [{ name: 'db1', properties: { resource: { id: 'db1' } } }] } },
            ],
            [`DELETE ${COLLECTION}`]: [{ status: 204 }],
        });
        const service = createMongoService(host);
        expect(await service.listDatabases()).toEqual([{ id: 'db1', offer: undefined }]);
        await expect(service.deleteContainer({ databaseId: 'db1', containerId: 'c1' })).resolves.toEqual({
            kind: 'container',
            databaseId: 'db1',
            containerId: 'c1',
            alreadyDeleted: false,
        });
        expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
            'GET /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/mongodbDatabases',
            'DELETE /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/mongodbDatabases/db1/collections/c1',
        ]);
    });

    it('uses the collection wording in delete notifications, and the console texts say container (K5)', async () => {
        const { host } = createHost({ [`DELETE ${COLLECTION}`]: [{ status: 404, body: { code: 'NotFound' } }] });
        await createMongoService(host).deleteContainer({ databaseId: 'db1', containerId: 'c1' });
        expect(host.notifications?.progress).toHaveBeenCalledWith('Deleting container c1');
        expect(host.notifications?.info).toHaveBeenCalledWith('Collection c1 was already deleted');
    });

    it('refuses an account of another API with NotMongoAccount', async () => {
        const { host } = createHost({
            'GET /databaseAccounts/acct?': [{ status: 200, body: { kind: 'GlobalDocumentDB', properties: {} } }],
        });
        delete host.accountSnapshot;
        await expect(createMongoService(host).getAccount()).rejects.toMatchObject({ code: 'NotMongoAccount' });
    });
});
