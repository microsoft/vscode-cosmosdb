/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import { createResourceCore, type ResourceKind } from '../../../src/shared/core/index.js';
import {
    createTablesService,
    createTranslator,
    resolveTransport,
    type AccountSnapshot,
    type CreateTableInput,
    type DataPlaneTransport,
    type HostContext,
    type SdkOfferDefinition,
    type TelemetryEvent,
} from '../../../src/tables/core/index.js';
import { armAccount, createFakeHttpClient, type Responder } from '../../shared/fakes.js';

const snapshot = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Tables',
    capabilities: ['EnableTable'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const TABLES = '/tables?';
const TABLE = '/tables/t1?';
const TABLE_THROUGHPUT = '/tables/t1/throughputSettings/default?';

const sdkOffer = (resource: string, throughput: number): SdkOfferDefinition => ({
    id: `offer-${resource}`,
    resource,
    content: { offerThroughput: throughput },
});

const dataPlane = (
    credentialKind: DataPlaneTransport['credentialKind'] = 'key',
    overrides: Partial<DataPlaneTransport> = {},
): DataPlaneTransport => ({
    credentialKind,
    listDatabases: vi.fn(async () => [{ id: 'TablesDB', selfLink: 'dbs/tdb/' }]),
    listContainers: vi.fn(async () => [{ id: 'existing', selfLink: 'dbs/tdb/colls/e/' }]),
    listOffers: vi.fn(async () => []),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: false })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
    ...overrides,
});

const createHost = (
    routes: Record<string, Responder[]>,
    overrides: Partial<HostContext> & { dataPlane?: DataPlaneTransport; reads?: 'arm' | 'dataPlane' } = {},
) => {
    const fake = createFakeHttpClient(routes);
    const telemetry: TelemetryEvent[] = [];
    const { dataPlane: plane, reads, ...rest } = overrides;
    const host: HostContext = {
        account: armAccount,
        accountSnapshot: snapshot(),
        authType: 'AAD',
        transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 }, dataPlane: plane, reads },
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

const input = (overrides: Partial<CreateTableInput> = {}): CreateTableInput => ({
    tableId: 't1',
    indexingPolicy: ALL,
    throughput: { mode: 'autoscale', maxThroughput: 1000 },
    hasSharedThroughput: false,
    ...overrides,
});

describe('routing (T5, T12)', () => {
    it('writes: ARM for Entra ID sessions, the data plane for connection strings and enableSDKoperations', () => {
        expect(resolveTransport(createHost({}).host)).toBe('arm');
        expect(resolveTransport(createHost({}, { authType: 'ConnectionString' }).host)).toBe('dataPlane');
        expect(resolveTransport(createHost({}, { featureFlags: { enableSDKoperations: true } }).host)).toBe(
            'dataPlane',
        );
    });

    it('reads: transport.reads when set, else the write transport', () => {
        expect(createTablesService(createHost({}).host).readTransport).toBe('arm');
        expect(createTablesService(createHost({}, { reads: 'dataPlane', dataPlane: dataPlane() }).host)).toMatchObject({
            transport: 'arm',
            readTransport: 'dataPlane',
        });
        expect(createTablesService(createHost({}, { authType: 'ConnectionString' }).host).readTransport).toBe(
            'dataPlane',
        );
    });
});

describe('createTable over ARM with ARM reads (Portal)', () => {
    it("GETs the table, then PUTs Explorer's body (id and options only)", async () => {
        const { host, requests, telemetry } = createHost({
            [`GET ${TABLE}`]: [{ status: 404, body: { code: 'NotFound' } }],
            [`PUT ${TABLE}`]: [{ status: 200, body: {} }],
        });
        const event = await createTablesService(host).createTable(input());
        expect(event).toEqual({
            databaseId: 'TablesDB',
            containerId: 't1',
            databaseCreated: false,
            containerCreated: true,
        });
        expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
            'GET /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/tables/t1',
            'PUT /subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct/tables/t1',
        ]);
        expect(JSON.parse(requests[1].body!)).toEqual({
            properties: { resource: { id: 't1' }, options: { autoscaleSettings: { maxThroughput: 1000 } } },
        });
        const success = telemetry.find((entry) => entry.name === 'CreateContainer' && entry.phase === 'success');
        expect(success?.properties).toEqual({
            transport: 'arm',
            readTransport: 'arm',
            throughputMode: 'autoscale',
            sharedThroughput: false,
            indexing: 'automatic',
        });
        expect(JSON.stringify(telemetry)).not.toContain('t1');
    });

    it("an existing table is AlreadyExists with Explorer's text and no PUT", async () => {
        const { host, requests } = createHost({ [`GET ${TABLE}`]: [{ status: 200, body: { name: 't1' } }] });
        await expect(createTablesService(host).createTable(input())).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create table failed: table with id t1 already exists',
        });
        expect(requests.map((request) => request.method)).toEqual(['GET']);
    });

    it('shared TablesDB without dedicated throughput sends options {}', async () => {
        const { host, requests } = createHost({
            [`GET ${TABLE}`]: [{ status: 404 }],
            [`PUT ${TABLE}`]: [{ status: 200, body: {} }],
        });
        await createTablesService(host).createTable(input({ throughput: undefined, hasSharedThroughput: true }));
        expect(JSON.parse(requests[1].body!).properties.options).toEqual({});
    });
});

describe("createTable in Data Explorer's Entra ID session (ARM writes, data-plane reads, T4)", () => {
    it('checks duplicates with a fresh data-plane read, then PUTs over ARM', async () => {
        const plane = dataPlane();
        const { host, requests } = createHost(
            { [`PUT ${TABLE}`]: [{ status: 200, body: {} }] },
            {
                reads: 'dataPlane',
                dataPlane: plane,
            },
        );
        await createTablesService(host).createTable(input());
        expect(plane.listDatabases).toHaveBeenCalled();
        expect(plane.listContainers).toHaveBeenCalledWith('TablesDB', undefined);
        expect(requests.map((request) => request.method)).toEqual(['PUT']);
        expect(plane.createContainer).not.toHaveBeenCalled();
    });

    it('a duplicate found on the data plane stops before ARM', async () => {
        const plane = dataPlane('key', { listContainers: vi.fn(async () => [{ id: 't1' }]) });
        const { host, requests } = createHost({}, { reads: 'dataPlane', dataPlane: plane });
        await expect(createTablesService(host).createTable(input())).rejects.toMatchObject({ code: 'AlreadyExists' });
        expect(requests).toEqual([]);
    });

    it('F3: no TablesDB yet (first table) means no duplicate and no containers.readAll', async () => {
        const plane = dataPlane('key', { listDatabases: vi.fn(async () => []) });
        const { host } = createHost(
            { [`PUT ${TABLE}`]: [{ status: 200, body: {} }] },
            {
                reads: 'dataPlane',
                dataPlane: plane,
            },
        );
        await createTablesService(host).createTable(input());
        expect(plane.listContainers).not.toHaveBeenCalled();
    });
});

describe('createTable on the data plane (connection string, enableSDKoperations)', () => {
    it("createIfNotExists(TablesDB) + containers.create with /'$pk' and no fullTextPolicy (F4); no pre-check", async () => {
        const plane = dataPlane('key', { createContainer: vi.fn(async () => ({ databaseCreated: true })) });
        const { host, requests } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        const event = await createTablesService(host).createTable(
            input({ throughput: { mode: 'manual', throughput: 400 } }),
        );
        expect(event.databaseCreated).toBe(true);
        expect(plane.listContainers).not.toHaveBeenCalled();
        expect(plane.createContainer).toHaveBeenCalledWith(
            { id: 'TablesDB' },
            {
                id: 't1',
                partitionKey: { paths: ["/'$pk'"], kind: 'Hash', version: 2 },
                indexingPolicy: ALL,
                throughput: 400,
            },
            undefined,
        );
        expect(requests).toEqual([]);
    });

    it('a 409 maps to AlreadyExists', async () => {
        const plane = dataPlane('key', {
            createContainer: vi.fn(async () => Promise.reject(Object.assign(new Error('Conflict'), { code: 409 }))),
        });
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        await expect(createTablesService(host).createTable(input())).rejects.toMatchObject({
            code: 'AlreadyExists',
            status: 409,
            message: 'Create table failed: table with id t1 already exists',
        });
    });

    it("T16: an Entra ID data-plane credential is attempted and the service's 403 is surfaced as is", async () => {
        const plane = dataPlane('aad', {
            createContainer: vi.fn(async () =>
                Promise.reject(Object.assign(new Error('Forbidden by RBAC'), { code: 403 })),
            ),
        });
        const { host } = createHost({}, { featureFlags: { enableSDKoperations: true }, dataPlane: plane });
        await expect(createTablesService(host).createTable(input())).rejects.toMatchObject({
            code: 'DataPlaneRequestFailed',
            status: 403,
            message: 'Forbidden by RBAC',
        });
        expect(plane.createContainer).toHaveBeenCalled();
    });

    it('T18: key-based metadata writes disabled maps to a clear message', async () => {
        const plane = dataPlane('key', {
            createContainer: vi.fn(async () =>
                Promise.reject(
                    Object.assign(
                        new Error(
                            "Operation 'POST' on resource 'colls' is not allowed through Azure Cosmos DB endpoint.",
                        ),
                        { code: 403 },
                    ),
                ),
            ),
        });
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        await expect(createTablesService(host).createTable(input())).rejects.toMatchObject({
            status: 403,
            message: expect.stringContaining('key-based metadata writes are disabled'),
        });
    });
});

describe('deletes', () => {
    it('Delete Table over ARM: DELETE …/tables/{id}, whatever database id is passed', async () => {
        const { host, requests } = createHost({ [`DELETE ${TABLE}`]: [{ status: 204 }] });
        const result = await createTablesService(host).deleteContainer({ databaseId: 'ignored', containerId: 't1' });
        expect(result).toEqual({ kind: 'container', databaseId: 'TablesDB', containerId: 't1', alreadyDeleted: false });
        expect(requests.map((request) => request.method)).toEqual(['DELETE']);
    });

    it('Delete Table on the data plane, with an Entra ID credential attempted (T16)', async () => {
        const plane = dataPlane('aad');
        const { host } = createHost({}, { featureFlags: { enableSDKoperations: true }, dataPlane: plane });
        const service = createTablesService(host);
        expect(service.checkDeleteSupport()).toEqual({ supported: true, transport: 'dataPlane' });
        await service.deleteContainer({ databaseId: 'TablesDB', containerId: 't1' });
        expect(plane.deleteContainer).toHaveBeenCalledWith('TablesDB', 't1', undefined);
    });

    it('T29 and T1: no Delete Database and no New Database', async () => {
        const plane = dataPlane();
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: plane });
        const service = createTablesService(host);
        await expect(service.deleteDatabase({ databaseId: 'TablesDB' })).rejects.toMatchObject({
            code: 'UnsupportedOperation',
        });
        await expect(service.createDatabase({ databaseId: 'db' })).rejects.toMatchObject({
            code: 'UnsupportedOperation',
        });
        expect(plane.deleteDatabase).not.toHaveBeenCalled();
        expect(plane.createDatabase).not.toHaveBeenCalled();
    });

    it('the Entra ID bypass is opt-in: the shared core still refuses aad by default (other entries, I5)', () => {
        const kind = {} as ResourceKind;
        const { host } = createHost({}, { authType: 'ConnectionString', dataPlane: dataPlane('aad') });
        const t = createTranslator();
        expect(createResourceCore(host, kind, t).service.checkDeleteSupport()).toMatchObject({
            supported: false,
            error: { code: 'UnsupportedAuthForManagement' },
        });
        expect(
            createResourceCore(host, kind, t, { allowEntraDataPlaneManagement: true }).service.checkDeleteSupport(),
        ).toEqual({ supported: true, transport: 'dataPlane' });
    });
});

describe('readTables', () => {
    it('data plane: the TablesDB offer marks it shared; table offers on request', async () => {
        const plane = dataPlane('key', {
            listOffers: vi.fn(async () => [sdkOffer('dbs/tdb/', 400), sdkOffer('dbs/tdb/colls/e/', 1000)]),
        });
        const { host } = createHost({}, { reads: 'dataPlane', dataPlane: plane });
        const snapshotResult = await createTablesService(host).readTables({ includeTableOffers: true });
        expect(snapshotResult.tablesDb).toMatchObject({ exists: true, isShared: true, isSharedKnown: true });
        expect(snapshotResult.tables).toEqual([
            expect.objectContaining({
                id: 'existing',
                databaseId: 'TablesDB',
                offer: expect.objectContaining({ manualThroughput: 1000 }),
            }),
        ]);
    });

    it('data plane: a brand-new account has no TablesDB and no tables', async () => {
        const plane = dataPlane('key', { listDatabases: vi.fn(async () => []) });
        const { host } = createHost({}, { reads: 'dataPlane', dataPlane: plane });
        expect(await createTablesService(host).readTables()).toEqual({
            tablesDb: { exists: false, isShared: false, isSharedKnown: true, offer: undefined },
            tables: [],
        });
        expect(plane.listContainers).not.toHaveBeenCalled();
    });

    it('ARM without the hook: tables from GET …/tables, shared state unknown (T13)', async () => {
        const { host, requests } = createHost({
            [`GET ${TABLES}`]: [
                { status: 200, body: { value: [{ name: 't1', properties: { resource: { id: 't1' } } }] } },
            ],
            [`GET ${TABLE_THROUGHPUT}`]: [{ status: 200, body: { properties: { resource: { throughput: 400 } } } }],
        });
        const result = await createTablesService(host).readTables({ includeTableOffers: true });
        expect(result.tablesDb).toEqual({ exists: true, isShared: false, isSharedKnown: false, offer: undefined });
        expect(result.tables[0]).toMatchObject({ id: 't1', offer: { manualThroughput: 400 } });
        expect(requests.every((request) => request.method === 'GET')).toBe(true);
    });

    it("ARM with the host's readOffer hook: a shared TablesDB is detected", async () => {
        const readOffer = vi.fn(async () => ({ id: 'db', manualThroughput: 400, offerReplacePending: false }));
        const { host } = createHost(
            { [`GET ${TABLES}`]: [{ status: 200, body: { value: [] } }] },
            {
                tablesDb: { readOffer },
            },
        );
        const result = await createTablesService(host).readTables();
        expect(result.tablesDb).toMatchObject({ exists: true, isShared: true, isSharedKnown: true });
    });

    it('ARM delete feedback: at most one table and TablesDB not shared', async () => {
        const one = createHost({ [`GET ${TABLES}`]: [{ status: 200, body: { value: [{ name: 't1' }] } }] });
        expect(
            await createTablesService(one.host).getDeleteFeedbackEligibility({
                kind: 'container',
                databaseId: 'TablesDB',
                containerId: 't1',
            }),
        ).toBe(true);
        const two = createHost({
            [`GET ${TABLES}`]: [{ status: 200, body: { value: [{ name: 't1' }, { name: 't2' }] } }],
        });
        expect(
            await createTablesService(two.host).getDeleteFeedbackEligibility({
                kind: 'container',
                databaseId: 'TablesDB',
                containerId: 't1',
            }),
        ).toBe(false);
    });
});
