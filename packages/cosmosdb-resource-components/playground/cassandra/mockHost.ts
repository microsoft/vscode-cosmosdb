/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    createTranslator,
    parseCqlTableSchema,
    type ArmHttpClient,
    type ArmHttpResponse,
    type CassandraProxyTransport,
    type CassandraTableSchema,
    type DataPlaneTransport,
    type HostAuthType,
    type HostContext,
    type SdkOfferDefinition,
} from '../../src/cassandra/core/index.js';
import {
    createAccountSnapshot,
    fixtures,
    type CardValues,
    type ExplorerSession,
    type KeyspaceFixture,
    type PreviewHost,
    type Scenario,
} from './fixtures.js';

export interface MockOffer {
    throughput?: number;
    autoscale?: number;
}

export interface MockTable {
    id: string;
    offer?: MockOffer;
    /** The parsed CQL schema (proxy) or the ARM `resource.schema`. */
    schema?: unknown;
    /** The ARM body or the CQL statement that created it. */
    payload?: unknown;
}

export interface MockKeyspace {
    id: string;
    offer?: MockOffer;
    tables: MockTable[];
    payload?: unknown;
}

export interface MockRequest {
    transport: 'ARM' | 'SDK' | 'PROXY';
    operation: string;
    target: string;
    payload?: unknown;
    status: number;
    /** Response error message, when the request failed. */
    message?: string;
}

export interface MockSettings {
    latency: number;
    failReads: boolean;
    failWrites: boolean;
    /** The proxy never answers, so the package's per-statement timeout fires (AT-27). */
    proxyHang: boolean;
}

export interface MockSnapshot {
    keyspaces: MockKeyspace[];
    requests: MockRequest[];
    settings: MockSettings;
}

/** The playground's proxy timeout; Data Explorer uses the package default (60 s). */
export const PLAYGROUND_PROXY_TIMEOUT_MS = 5000;

const CQL_TYPES = new Set([
    'ascii',
    'bigint',
    'blob',
    'boolean',
    'counter',
    'date',
    'decimal',
    'double',
    'duration',
    'float',
    'inet',
    'int',
    'smallint',
    'text',
    'time',
    'timestamp',
    'timeuuid',
    'tinyint',
    'uuid',
    'varchar',
    'varint',
    'list',
    'set',
    'map',
    'frozen',
    'tuple',
]);

/** Mock ARM accepts the standard CQL types only (SC1 is still open, so this is an assumption). */
export const isKnownCqlType = (type: string): boolean =>
    type
        .toLowerCase()
        .split(/[<>,]/)
        .filter(Boolean)
        .every((part) => CQL_TYPES.has(part) || /^\d+$/.test(part));

const failure = (status: number, message: string): Error & { code: number } =>
    Object.assign(new Error(message), { code: status });

const statusOf = (error: unknown): number =>
    error instanceof Error && 'code' in error && typeof error.code === 'number' ? error.code : 500;

const response = (status: number, body?: unknown): ArmHttpResponse => ({
    status,
    headers: {},
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

const offerOf = (fixture: { throughput?: number; autoscale?: number }, serverless: boolean): MockOffer | undefined =>
    !serverless && (fixture.throughput !== undefined || fixture.autoscale !== undefined)
        ? { throughput: fixture.throughput, autoscale: fixture.autoscale }
        : undefined;

const DEFAULT_SCHEMA: CassandraTableSchema = {
    columns: [
        { name: 'userid', type: 'int' },
        { name: 'name', type: 'text' },
        { name: 'email', type: 'text' },
    ],
    partitionKeys: ['userid'],
    clusterKeys: [],
};

/** The account's pre-created data (doc §0.3) plus the card's own prerequisites. */
const seedKeyspaces = (scenario: Scenario, accountId: string, serverless: boolean): MockKeyspace[] => {
    const toKeyspace = (fixture: KeyspaceFixture): MockKeyspace => ({
        id: fixture.id,
        offer: offerOf(fixture, serverless),
        tables: (fixture.tables ?? []).map((table) => ({
            id: table.id,
            offer: offerOf(table, serverless),
            schema: DEFAULT_SCHEMA,
        })),
    });
    const keyspaces = (fixtures.keyspaces[accountId] ?? []).map(toKeyspace);
    for (const fixture of scenario.seed ?? []) {
        if (!keyspaces.some((keyspace) => keyspace.id === fixture.id)) {
            keyspaces.push(toKeyspace(fixture));
        }
    }
    return keyspaces;
};

/** How a session authenticates and routes, as in Data Explorer (doc §0.2, CWF §12). */
const sessionRoutes = (
    session: ExplorerSession,
): { authType: HostAuthType; enableSDKoperations: boolean; proxyPath: string; entraIdHeader: boolean } => {
    switch (session) {
        case 'E':
            return {
                authType: 'AAD',
                enableSDKoperations: false,
                proxyPath: 'api/cassandra/createordelete',
                entraIdHeader: false,
            };
        case 'E-RBAC':
            return {
                authType: 'AAD',
                enableSDKoperations: false,
                proxyPath: 'api/cassandra/createordelete',
                entraIdHeader: true,
            };
        case 'E-CS':
            return {
                authType: 'EncryptedToken',
                enableSDKoperations: false,
                proxyPath: 'api/connectionstring/cassandra/createordelete',
                entraIdHeader: false,
            };
        case 'E-SDK':
            return {
                authType: 'AAD',
                enableSDKoperations: true,
                proxyPath: 'api/cassandra/createordelete',
                entraIdHeader: false,
            };
    }
};

export interface MockSessionOptions {
    scenario: Scenario;
    values: CardValues;
    accountId: string;
    previewHost: PreviewHost;
    session: ExplorerSession;
}

export const createMockSession = ({ scenario, values, accountId, previewHost, session }: MockSessionOptions) => {
    const account = createAccountSnapshot(accountId, values);
    const serverless = account.capacityMode === 'Serverless';
    const keyspaces = seedKeyspaces(scenario, accountId, serverless);
    const requests: MockRequest[] = [];
    const listeners = new Set<() => void>();
    const t = createTranslator();
    let settings: MockSettings = {
        latency: 200,
        failReads: false,
        failWrites: scenario.failWrites ?? false,
        proxyHang: scenario.proxyHang ?? false,
    };
    let snapshot: MockSnapshot;

    const publish = (): void => {
        snapshot = structuredClone({ keyspaces, requests, settings });
        listeners.forEach((listener) => listener());
    };
    publish();

    const wait = async (signal?: AbortSignal): Promise<void> => {
        signal?.throwIfAborted();
        if (settings.latency > 0) {
            await new Promise<void>((resolve, reject) => {
                const abort = (): void => {
                    clearTimeout(timer);
                    // oxlint-disable-next-line typescript/prefer-promise-reject-errors
                    reject(signal?.reason);
                };
                const timer = setTimeout(() => {
                    signal?.removeEventListener('abort', abort);
                    resolve();
                }, settings.latency);
                signal?.addEventListener('abort', abort, { once: true });
            });
        }
        signal?.throwIfAborted();
    };

    /** ARM: names are matched case-insensitively (an assumption until SC7 is answered). */
    const armKeyspace = (id: string): MockKeyspace | undefined =>
        keyspaces.find((keyspace) => keyspace.id.toLowerCase() === id.toLowerCase());
    const armTable = (keyspace: MockKeyspace, id: string): MockTable | undefined =>
        keyspace.tables.find((table) => table.id.toLowerCase() === id.toLowerCase());
    /** SDK and CQL: names are matched exactly (CQL folds unquoted names before the lookup). */
    const exactKeyspace = (id: string): MockKeyspace | undefined => keyspaces.find((keyspace) => keyspace.id === id);

    const execute = async <T>(
        request: Omit<MockRequest, 'status'>,
        write: boolean,
        run: () => T,
        signal?: AbortSignal,
    ): Promise<T> => {
        await wait(signal);
        try {
            if (write ? settings.failWrites : settings.failReads) {
                throw failure(403, `Simulated 403: mock ${write ? 'write' : 'read'} permission denied.`);
            }
            const result = run();
            requests.push({ ...request, status: 200 });
            return result;
        } catch (error) {
            requests.push({
                ...request,
                status: statusOf(error),
                message: error instanceof Error ? error.message : undefined,
            });
            throw error;
        } finally {
            publish();
        }
    };

    const throughputBody = (offer: MockOffer | undefined) => {
        if (!offer) {
            throw failure(404, 'Mock throughput offer was not found.');
        }
        return response(200, {
            name: 'default',
            properties: {
                resource: {
                    throughput: offer.throughput,
                    autoscaleSettings: offer.autoscale ? { maxThroughput: offer.autoscale } : undefined,
                },
            },
        });
    };

    const httpClient: ArmHttpClient = {
        send: async (request) => {
            try {
                return await execute(
                    {
                        transport: 'ARM',
                        operation: request.method,
                        target: request.url,
                        payload: request.body ? JSON.parse(request.body) : undefined,
                    },
                    request.method !== 'GET',
                    () => {
                        const segments = new URL(request.url).pathname.split('/').map(decodeURIComponent);
                        const root = segments.indexOf('cassandraKeyspaces');
                        if (root < 0) {
                            throw failure(400, `Unhandled mock ARM path: ${request.url}`);
                        }
                        const [keyspaceId, child, tableId, throughput] = segments.slice(root + 1);
                        if (request.method === 'GET') {
                            if (!keyspaceId) {
                                return response(200, {
                                    value: keyspaces.map((keyspace) => ({
                                        name: keyspace.id,
                                        properties: { resource: { id: keyspace.id } },
                                    })),
                                });
                            }
                            const keyspace = armKeyspace(keyspaceId);
                            if (!keyspace) {
                                throw failure(404, `Mock keyspace ${keyspaceId} was not found.`);
                            }
                            if (child === 'throughputSettings') {
                                return throughputBody(keyspace.offer);
                            }
                            if (child === 'tables' && !tableId) {
                                return response(200, {
                                    value: keyspace.tables.map((table) => ({
                                        name: table.id,
                                        properties: { resource: { id: table.id } },
                                    })),
                                });
                            }
                            if (child === 'tables') {
                                const table = armTable(keyspace, tableId);
                                if (!table) {
                                    throw failure(404, `Mock table ${tableId} was not found.`);
                                }
                                return throughput === 'throughputSettings'
                                    ? throughputBody(table.offer)
                                    : response(200, {
                                          name: table.id,
                                          properties: { resource: { id: table.id, schema: table.schema } },
                                      });
                            }
                            return response(200, { name: keyspace.id, properties: { resource: { id: keyspace.id } } });
                        }
                        if (request.method === 'PUT') {
                            const body = JSON.parse(request.body ?? '{}') as {
                                properties: {
                                    resource: { id: string; schema?: { columns: { name: string; type: string }[] } };
                                    options?: { throughput?: number; autoscaleSettings?: { maxThroughput: number } };
                                };
                            };
                            const options = body.properties.options ?? {};
                            if (
                                serverless &&
                                (options.throughput !== undefined || options.autoscaleSettings !== undefined)
                            ) {
                                throw failure(400, 'Mock ARM: throughput cannot be set on a serverless account.');
                            }
                            const offer =
                                options.throughput !== undefined || options.autoscaleSettings !== undefined
                                    ? {
                                          throughput: options.throughput,
                                          autoscale: options.autoscaleSettings?.maxThroughput,
                                      }
                                    : undefined;
                            if (child === 'tables' && tableId) {
                                const keyspace = armKeyspace(keyspaceId);
                                if (!keyspace) {
                                    throw failure(404, `Mock keyspace ${keyspaceId} was not found.`);
                                }
                                const unknown = body.properties.resource.schema?.columns.find(
                                    (column) => !isKnownCqlType(column.type),
                                );
                                if (unknown) {
                                    throw failure(
                                        400,
                                        `Mock ARM: unknown column type "${unknown.type}" for column "${unknown.name}".`,
                                    );
                                }
                                keyspace.tables = keyspace.tables.filter(
                                    (table) => table !== armTable(keyspace, tableId),
                                );
                                keyspace.tables.push({
                                    id: body.properties.resource.id,
                                    offer,
                                    schema: body.properties.resource.schema,
                                    payload: body,
                                });
                            } else if (keyspaceId && !child) {
                                if (!armKeyspace(keyspaceId)) {
                                    keyspaces.push({ id: keyspaceId, offer, tables: [], payload: body });
                                }
                            } else {
                                throw failure(400, `Unhandled mock ARM write: ${request.url}`);
                            }
                            return response(200);
                        }
                        if (request.method === 'DELETE') {
                            const keyspace = armKeyspace(keyspaceId);
                            if (!keyspace) {
                                throw failure(404, `Mock keyspace ${keyspaceId} was not found.`);
                            }
                            if (child === 'tables' && tableId) {
                                const table = armTable(keyspace, tableId);
                                if (!table) {
                                    throw failure(404, `Mock table ${tableId} was not found.`);
                                }
                                keyspace.tables.splice(keyspace.tables.indexOf(table), 1);
                            } else {
                                keyspaces.splice(keyspaces.indexOf(keyspace), 1);
                            }
                            return response(200);
                        }
                        throw failure(400, `Unhandled mock ARM method: ${request.method}`);
                    },
                    request.signal,
                );
            } catch (error) {
                const status = statusOf(error);
                if (status < 400 || status > 599) {
                    throw error;
                }
                return response(status, {
                    error: {
                        code: status === 404 ? 'NotFound' : 'MockServiceError',
                        message: error instanceof Error ? error.message : 'Mock failure',
                    },
                });
            }
        },
    };

    const sdk = <T>(operation: string, target: string, write: boolean, run: () => T, signal?: AbortSignal) =>
        execute({ transport: 'SDK', operation, target }, write, run, signal);
    const sdkOffer = (resource: string, offer: MockOffer): SdkOfferDefinition => ({
        id: resource,
        resource,
        content: {
            offerThroughput: offer.throughput,
            offerAutopilotSettings: offer.autoscale ? { maxThroughput: offer.autoscale } : undefined,
        },
    });
    const sdkKeyspace = (id: string): MockKeyspace => {
        const keyspace = exactKeyspace(id);
        if (!keyspace) {
            throw failure(404, `Mock keyspace ${id} was not found.`);
        }
        return keyspace;
    };
    const dataPlane: DataPlaneTransport = {
        credentialKind: session === 'E-CS' ? 'tokenProvider' : 'key',
        listDatabases: (signal) =>
            sdk(
                'listDatabases',
                'dbs',
                false,
                () => keyspaces.map(({ id }) => ({ id, selfLink: `dbs/${id}/` })),
                signal,
            ),
        listContainers: (keyspaceId, signal) =>
            sdk(
                'listContainers',
                `dbs/${keyspaceId}/colls`,
                false,
                () =>
                    sdkKeyspace(keyspaceId).tables.map(({ id }) => ({
                        id,
                        selfLink: `dbs/${keyspaceId}/colls/${id}/`,
                    })),
                signal,
            ),
        listOffers: (signal) =>
            sdk(
                'listOffers',
                'offers',
                false,
                () =>
                    serverless
                        ? []
                        : keyspaces.flatMap((keyspace) => [
                              ...(keyspace.offer ? [sdkOffer(`dbs/${keyspace.id}/`, keyspace.offer)] : []),
                              ...keyspace.tables.flatMap((table) =>
                                  table.offer ? [sdkOffer(`dbs/${keyspace.id}/colls/${table.id}/`, table.offer)] : [],
                              ),
                          ]),
                signal,
            ),
        createDatabase: (body, signal) =>
            sdk(
                'createDatabase',
                `dbs/${body.id}`,
                true,
                () => {
                    if (exactKeyspace(body.id)) {
                        throw failure(409, `Mock keyspace ${body.id} already exists.`);
                    }
                    keyspaces.push({ id: body.id, tables: [], payload: body });
                },
                signal,
            ),
        createContainer: () => Promise.reject(failure(400, 'Cassandra tables are created through the proxy or ARM.')),
        deleteDatabase: (id, signal) =>
            sdk(
                'deleteDatabase',
                `dbs/${id}`,
                true,
                () => void keyspaces.splice(keyspaces.indexOf(sdkKeyspace(id)), 1),
                signal,
            ),
        deleteContainer: (keyspaceId, tableId, signal) =>
            sdk(
                'deleteContainer',
                `dbs/${keyspaceId}/colls/${tableId}`,
                true,
                () => {
                    const keyspace = sdkKeyspace(keyspaceId);
                    const index = keyspace.tables.findIndex((table) => table.id === tableId);
                    if (index < 0) {
                        throw failure(404, `Mock table ${tableId} was not found.`);
                    }
                    keyspace.tables.splice(index, 1);
                },
                signal,
            ),
    };

    const routes = sessionRoutes(session);

    /** CQL rules the mock Cassandra service applies: unquoted names fold to lower case and must be plain identifiers. */
    const cqlName = (token: string): string => {
        const quoted = token.match(/^"((?:[^"]|"")+)"$/);
        if (quoted) {
            return quoted[1].replace(/""/g, '"');
        }
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(token)) {
            throw failure(
                400,
                `Mock Cassandra: line 1: no viable alternative at input '${token}' (not a valid unquoted name).`,
            );
        }
        return token.toLowerCase();
    };

    const runCql = (statement: string): void => {
        const text = statement.trim().replace(/;$/, '');
        const keyspaceStatement = text.match(/^CREATE KEYSPACE (\S+) WITH REPLICATION/);
        if (keyspaceStatement) {
            const id = cqlName(keyspaceStatement[1]);
            if (exactKeyspace(id)) {
                throw failure(400, `Mock Cassandra: Keyspace ${id} already exists.`);
            }
            keyspaces.push({ id, tables: [], payload: statement });
            return;
        }
        const tableStatement = text.match(/^CREATE TABLE ([^.\s]+)\.(\S+)\s?([\s\S]*)$/);
        if (!tableStatement) {
            throw failure(400, 'Mock Cassandra: line 1: syntax error.');
        }
        const keyspaceId = cqlName(tableStatement[1]);
        const tableId = cqlName(tableStatement[2]);
        let schemaText = tableStatement[3];
        let offer: MockOffer | undefined;
        const throughput = schemaText.match(/ WITH cosmosdb_(autoscale_max|provisioned)_throughput=(\d+)$/);
        if (throughput) {
            schemaText = schemaText.slice(0, throughput.index);
            offer =
                throughput[1] === 'autoscale_max'
                    ? { autoscale: Number(throughput[2]) }
                    : { throughput: Number(throughput[2]) };
            if (/\bWITH\b/i.test(schemaText)) {
                throw failure(
                    400,
                    "Mock Cassandra: line 1: mismatched input 'WITH' expecting <EOF> (two WITH clauses).",
                );
            }
        }
        const parsed = parseCqlTableSchema(schemaText);
        // Static columns and table options are valid CQL; only ARM cannot express them.
        const error = parsed.errors.find(
            (item) => item.key !== 'schema.staticNotSupported' && item.key !== 'schema.tableOptionsNotSupported',
        );
        if (error) {
            throw failure(400, `Mock Cassandra: ${t(error.key, error.values)}`);
        }
        const keyspace = exactKeyspace(keyspaceId);
        if (!keyspace) {
            throw failure(400, `Mock Cassandra: Keyspace ${keyspaceId} does not exist.`);
        }
        if (keyspace.tables.some((table) => table.id === tableId)) {
            throw failure(400, `Mock Cassandra: Table ${keyspaceId}.${tableId} already exists.`);
        }
        keyspace.tables.push({ id: tableId, offer, schema: parsed.schema, payload: statement });
    };

    const cassandraProxy: CassandraProxyTransport = {
        executeDdl: async ({ statement, kind, signal }) => {
            const request = {
                transport: 'PROXY' as const,
                operation: kind,
                target: `https://cdb-ms-mpac-cp.mock.invalid/${routes.proxyPath}`,
                payload: {
                    query: statement,
                    accountName: accountId,
                    headers: routes.entraIdHeader ? { 'x-ms-entraid-token': '<mock Entra ID token>' } : {},
                },
            };
            if (settings.proxyHang) {
                await new Promise<never>((_resolve, reject) => {
                    signal?.addEventListener(
                        'abort',
                        () => {
                            requests.push({
                                ...request,
                                status: 0,
                                message: 'No response; the caller aborted (timeout).',
                            });
                            publish();
                            // oxlint-disable-next-line typescript/prefer-promise-reject-errors
                            reject(signal.reason);
                        },
                        { once: true },
                    );
                });
            }
            try {
                await execute(request, true, () => runCql(statement), signal);
            } catch (error) {
                if (signal?.aborted) {
                    throw error;
                }
                // oxlint-disable-next-line typescript/only-throw-error
                throw { status: statusOf(error), message: error instanceof Error ? error.message : String(error) };
            }
        },
    };

    const host: HostContext =
        previewHost === 'portal'
            ? {
                  account: {
                      subscriptionId: 'mock-subscription',
                      resourceGroup: 'mock-resources',
                      accountName: accountId,
                  },
                  accountSnapshot: account,
                  arm: { endpoint: 'https://management.mock.invalid', apiVersion: '2025-10-15' },
                  credentials: { getArmAuthorizationHeader: async () => 'Mock playground - not a real token' },
                  transport: { mode: 'arm', httpClient },
              }
            : {
                  // Connection-string sessions have no ARM coordinates (Data Explorer's synthetic account).
                  account:
                      session === 'E-CS'
                          ? undefined
                          : {
                                subscriptionId: 'mock-subscription',
                                resourceGroup: 'mock-resources',
                                accountName: accountId,
                            },
                  accountSnapshot: account,
                  arm: { endpoint: 'https://management.mock.invalid' },
                  credentials: { getArmAuthorizationHeader: async () => 'Mock playground - not a real token' },
                  authType: routes.authType,
                  featureFlags: { enableSDKoperations: routes.enableSDKoperations },
                  transport: {
                      mode: 'auto',
                      httpClient,
                      dataPlane,
                      cassandraProxy,
                      proxyTimeoutMs: PLAYGROUND_PROXY_TIMEOUT_MS,
                  },
              };

    return {
        host,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        getSnapshot: (): MockSnapshot => snapshot,
        setSettings: (next: Partial<MockSettings>): void => {
            settings = { ...settings, ...next };
            publish();
        },
        /** Removes a resource without a request, like the doc's `az ... delete` step (DT-03, DK-03). */
        deleteElsewhere: (keyspaceId: string, tableId?: string): void => {
            const keyspace = exactKeyspace(keyspaceId);
            if (keyspace && tableId) {
                keyspace.tables = keyspace.tables.filter((table) => table.id !== tableId);
            } else if (keyspace) {
                keyspaces.splice(keyspaces.indexOf(keyspace), 1);
            }
            publish();
        },
    };
};

export type MockSession = ReturnType<typeof createMockSession>;
