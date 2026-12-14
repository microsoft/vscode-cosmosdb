/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import {
    createCassandraService,
    resolveTableTransport,
    type AccountSnapshot,
    type CassandraDdlRequest,
    type CassandraProxyTransport,
    type DataPlaneTransport,
    type HostContext,
    type TelemetryEvent,
} from '../../../src/cassandra/core/index.js';
import { armAccount, createFakeHttpClient, type Responder } from '../../shared/fakes.js';

const snapshot = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Cassandra',
    capabilities: ['EnableCassandra'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const KEYSPACES = '/cassandraKeyspaces?';
const KS = '/cassandraKeyspaces/ks1?';
const TABLES = '/cassandraKeyspaces/ks1/tables?';
const TABLE = '/cassandraKeyspaces/ks1/tables/t1?';

const recordingProxy = (fail?: (request: CassandraDdlRequest) => unknown) => {
    const statements: string[] = [];
    const proxy: CassandraProxyTransport = {
        executeDdl: vi.fn(async (request: CassandraDdlRequest) => {
            statements.push(request.statement);
            const error = fail?.(request);
            if (error) {
                // oxlint-disable-next-line typescript/only-throw-error
                throw error;
            }
        }),
    };
    return { proxy, statements };
};

const createHost = (
    routes: Record<string, Responder[]>,
    overrides: Partial<HostContext> & { proxy?: CassandraProxyTransport } = {},
) => {
    const fake = createFakeHttpClient(routes);
    const telemetry: TelemetryEvent[] = [];
    const { proxy, ...rest } = overrides;
    const host: HostContext = {
        account: armAccount,
        accountSnapshot: snapshot(),
        authType: 'AAD',
        transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 }, cassandraProxy: proxy },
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

const SCHEMA = '(userid int, name text, PRIMARY KEY (userid))';

describe('resolveTableTransport', () => {
    it('uses the proxy only when the host provides one', () => {
        expect(resolveTableTransport(createHost({}).host)).toBe('arm');
        expect(resolveTableTransport(createHost({}, { proxy: recordingProxy().proxy }).host)).toBe('proxy');
    });
});

describe('createTable over the Cassandra proxy (Data Explorer)', () => {
    it("creates a new keyspace, then the table, with Data Explorer's CQL and trimmed ids", async () => {
        const { proxy, statements } = recordingProxy();
        const { host, telemetry } = createHost(
            { [`GET ${KEYSPACES}`]: [{ status: 200, body: { value: [] } }] },
            { proxy },
        );
        const event = await createCassandraService(host).createTable({
            keyspace: { id: ' ks1 ', isNew: true },
            tableId: 't1 ',
            schemaText: SCHEMA,
            throughput: { mode: 'autoscale', maxThroughput: 1000 },
        });
        expect(statements).toEqual([
            "CREATE KEYSPACE ks1 WITH REPLICATION = { 'class' : 'SimpleStrategy', 'replication_factor' : 3 };",
            `CREATE TABLE ks1.t1 ${SCHEMA} WITH cosmosdb_autoscale_max_throughput=1000;`,
        ]);
        expect(event).toEqual({ databaseId: 'ks1', containerId: 't1', databaseCreated: true, containerCreated: true });
        // Deviation 6: no CQL, schema or names in telemetry.
        const serialized = JSON.stringify(telemetry);
        expect(serialized).not.toContain('CREATE');
        expect(serialized).not.toContain('ks1');
        expect(
            telemetry.find((entry) => entry.name === 'CreateContainer' && entry.phase === 'success')?.properties,
        ).toMatchObject({ transport: 'proxy', newDatabase: true, throughputMode: 'autoscale' });
    });

    it('refuses an existing keyspace or table, in any case, before sending any CQL (deviation 7, F5)', async () => {
        const { proxy, statements } = recordingProxy();
        const { host } = createHost(
            {
                [`GET ${KEYSPACES}`]: [
                    { status: 200, body: { value: [{ name: 'ks1', properties: { resource: { id: 'ks1' } } }] } },
                ],
                [`GET ${TABLES}`]: [
                    { status: 200, body: { value: [{ name: 't1', properties: { resource: { id: 't1' } } }] } },
                ],
            },
            { proxy },
        );
        const service = createCassandraService(host);
        // CQL folds the unquoted KS1 / T1 to ks1 / t1, so they name the existing resources.
        await expect(
            service.createTable({ keyspace: { id: 'KS1', isNew: true }, tableId: 't1', schemaText: SCHEMA }),
        ).rejects.toMatchObject({ code: 'AlreadyExists', message: expect.stringContaining('keyspace with id KS1') });
        await expect(
            service.createTable({ keyspace: { id: 'ks1', isNew: false }, tableId: 'T1', schemaText: SCHEMA }),
        ).rejects.toMatchObject({ code: 'AlreadyExists', message: expect.stringContaining('table with id T1') });
        expect(statements).toEqual([]);
    });

    it('does not block the create when the existence read fails', async () => {
        const { proxy, statements } = recordingProxy();
        const { host } = createHost(
            { [`GET ${TABLES}`]: [{ status: 500, body: { error: { message: 'boom' } } }] },
            { proxy },
        );
        await createCassandraService(host).createTable({
            keyspace: { id: 'ks1', isNew: false },
            tableId: 't1',
            schemaText: SCHEMA,
        });
        expect(statements).toEqual([`CREATE TABLE ks1.t1 ${SCHEMA};`]);
    });

    it('returns the ids CQL folded to lower case, also in the partial result', async () => {
        const { proxy } = recordingProxy();
        const { host } = createHost({ [`GET ${KEYSPACES}`]: [{ status: 200, body: { value: [] } }] }, { proxy });
        const event = await createCassandraService(host).createTable({
            keyspace: { id: 'SalesKS', isNew: true },
            tableId: 'Events',
            schemaText: SCHEMA,
        });
        expect(event).toMatchObject({ databaseId: 'salesks', containerId: 'events' });

        const failing = recordingProxy((request) => (request.kind === 'createTable' ? { status: 500 } : undefined));
        const { host: failingHost } = createHost(
            { [`GET ${KEYSPACES}`]: [{ status: 200, body: { value: [] } }] },
            { proxy: failing.proxy },
        );
        await expect(
            createCassandraService(failingHost).createTable({
                keyspace: { id: 'SalesKS', isNew: true },
                tableId: 'Events',
                schemaText: SCHEMA,
            }),
        ).rejects.toMatchObject({ partial: { databaseCreated: true, databaseId: 'salesks' } });
    });

    it('reports partial success when the table fails after the keyspace was created (deviation 12)', async () => {
        const { proxy } = recordingProxy((request) =>
            request.kind === 'createTable' ? { status: 403, message: 'Forbidden by RBAC' } : undefined,
        );
        const { host } = createHost({ [`GET ${KEYSPACES}`]: [{ status: 200, body: { value: [] } }] }, { proxy });
        await expect(
            createCassandraService(host).createTable({
                keyspace: { id: 'ks1', isNew: true },
                tableId: 't1',
                schemaText: SCHEMA,
            }),
        ).rejects.toMatchObject({
            code: 'ProxyRequestFailed',
            status: 403,
            message: 'Forbidden by RBAC',
            partial: { databaseCreated: true, databaseId: 'ks1' },
        });
    });

    it('times out every proxy statement, not only the keyspace one (deviation 5)', async () => {
        const proxy: CassandraProxyTransport = {
            executeDdl: ({ signal }) =>
                new Promise((_resolve, reject) =>
                    signal?.addEventListener('abort', () => reject(new Error('aborted'))),
                ),
        };
        const { host } = createHost({ [`GET ${TABLES}`]: [{ status: 200, body: { value: [] } }] }, { proxy });
        host.transport.proxyTimeoutMs = 5;
        await expect(
            createCassandraService(host).createTable({
                keyspace: { id: 'ks1', isNew: false },
                tableId: 't1',
                schemaText: SCHEMA,
            }),
        ).rejects.toMatchObject({ code: 'OperationTimedOut', message: expect.stringContaining('may still complete') });
    });
});

describe('createTable over ARM (Azure portal)', () => {
    it('creates the keyspace and the table with the parsed schema', async () => {
        const { host, requests } = createHost({
            [`GET ${KS}`]: [{ status: 404 }],
            [`PUT ${KS}`]: [{ status: 200, body: {} }],
            [`PUT ${TABLE}`]: [{ status: 200, body: {} }],
        });
        host.transport.mode = 'arm';
        const event = await createCassandraService(host).createTable({
            keyspace: { id: 'ks1', isNew: true },
            tableId: 't1',
            schemaText: '(a int, b int, PRIMARY KEY (a, b)) WITH CLUSTERING ORDER BY (b DESC)',
            throughput: { mode: 'manual', throughput: 400 },
        });
        expect(event.databaseCreated).toBe(true);
        const puts = requests.filter((request) => request.method === 'PUT').map((request) => JSON.parse(request.body!));
        expect(puts).toEqual([
            { properties: { resource: { id: 'ks1' }, options: {} } },
            {
                properties: {
                    resource: {
                        id: 't1',
                        schema: {
                            columns: [
                                { name: 'a', type: 'int' },
                                { name: 'b', type: 'int' },
                            ],
                            partitionKeys: [{ name: 'a' }],
                            clusterKeys: [{ name: 'b', orderBy: 'Desc' }],
                        },
                    },
                    options: { throughput: 400 },
                },
            },
        ]);
    });

    it('checks the table before the PUT in an existing keyspace', async () => {
        const { host, requests } = createHost({ [`GET ${TABLE}`]: [{ status: 200, body: { name: 't1' } }] });
        await expect(
            createCassandraService(host).createTable({
                keyspace: { id: 'ks1', isNew: false },
                tableId: 't1',
                schemaText: SCHEMA,
            }),
        ).rejects.toMatchObject({ code: 'AlreadyExists' });
        expect(requests.map((request) => request.method)).toEqual(['GET']);
    });

    it('refuses column definitions ARM cannot represent without sending anything', async () => {
        const { host, requests } = createHost({});
        await expect(
            createCassandraService(host).createTable({
                keyspace: { id: 'ks1', isNew: false },
                tableId: 't1',
                schemaText: '(a int, b int, s text static, PRIMARY KEY (a, b))',
            }),
        ).rejects.toMatchObject({ code: 'Validation' });
        expect(requests).toEqual([]);
    });
});

describe('shared core with Cassandra paths', () => {
    it('lists keyspaces with their throughput, so shared keyspaces are detected (deviation 1)', async () => {
        const { host } = createHost({
            [`GET ${KEYSPACES}`]: [
                { status: 200, body: { value: [{ name: 'ks1', properties: { resource: { id: 'ks1' } } }] } },
            ],
            [`GET /cassandraKeyspaces/ks1/throughputSettings/default`]: [
                { status: 200, body: { name: 'o1', properties: { resource: { throughput: 400 } } } },
            ],
        });
        expect(await createCassandraService(host).listDatabases({ includeOffers: true })).toEqual([
            {
                id: 'ks1',
                offer: {
                    id: 'o1',
                    manualThroughput: 400,
                    autoscaleMaxThroughput: undefined,
                    minimumThroughput: undefined,
                    offerReplacePending: false,
                },
            },
        ]);
    });

    it('deletes keyspaces and tables on the Cassandra ARM paths', async () => {
        const { host, requests } = createHost({
            [`DELETE ${KS}`]: [{ status: 204 }],
            [`DELETE ${TABLE}`]: [{ status: 404, body: { error: { code: 'NotFound' } } }],
        });
        const service = createCassandraService(host);
        await expect(service.deleteDatabase({ databaseId: 'ks1' })).resolves.toMatchObject({ alreadyDeleted: false });
        await expect(service.deleteContainer({ databaseId: 'ks1', containerId: 't1' })).resolves.toMatchObject({
            alreadyDeleted: true,
        });
        expect(
            requests.map(
                (request) => `${request.method} ${new URL(request.url).pathname.split('/databaseAccounts/acct')[1]}`,
            ),
        ).toEqual(['DELETE /cassandraKeyspaces/ks1', 'DELETE /cassandraKeyspaces/ks1/tables/t1']);
    });

    it("creates a keyspace through the host's SDK client on connection-string sessions", async () => {
        const createDatabase = vi.fn(async () => undefined);
        const dataPlane: DataPlaneTransport = {
            credentialKind: 'tokenProvider',
            listDatabases: vi.fn(async () => []),
            listContainers: vi.fn(async () => []),
            listOffers: vi.fn(async () => []),
            createDatabase,
            createContainer: vi.fn(async () => ({ databaseCreated: false })),
            deleteDatabase: vi.fn(async () => undefined),
            deleteContainer: vi.fn(async () => undefined),
        };
        const { host } = createHost({}, { authType: 'EncryptedToken' });
        host.transport.dataPlane = dataPlane;
        await createCassandraService(host).createDatabase({ databaseId: 'ks1' });
        expect(createDatabase).toHaveBeenCalledWith({ id: 'ks1' }, undefined);
    });

    it('reads the account when the host does not supply it and rejects non-Cassandra accounts', async () => {
        const { host } = createHost({
            'GET /databaseAccounts/acct?': [{ status: 200, body: { properties: { capabilities: [] } } }],
        });
        delete host.accountSnapshot;
        await expect(createCassandraService(host).getAccount()).rejects.toMatchObject({ code: 'NotCassandraAccount' });
    });
});
