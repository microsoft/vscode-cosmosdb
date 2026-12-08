/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type ArmHttpClient,
    type ArmHttpResponse,
    type DataPlaneTransport,
    type HostAuthType,
    type HostContext,
    type SdkOfferDefinition,
} from '../../src/gremlin/core/index.js';
import {
    createAccountSnapshot,
    fixtures,
    isServerlessFixture,
    type CardValues,
    type DatabaseFixture,
    type ExplorerSession,
    type PreviewHost,
} from './fixtures.js';

export interface MockOffer {
    throughput?: number;
    autoscale?: number;
}

export interface MockGraph {
    id: string;
    offer?: MockOffer;
    /** The ARM body or the SDK request that created it. */
    payload?: unknown;
}

export interface MockDatabase {
    id: string;
    offer?: MockOffer;
    graphs: MockGraph[];
    payload?: unknown;
}

export interface MockRequest {
    transport: 'ARM' | 'SDK';
    operation: string;
    target: string;
    payload?: unknown;
    status: number;
    message?: string;
}

export interface MockSettings {
    latency: number;
    failReads: boolean;
    failWrites: boolean;
    /** The graph PUT (ARM) or `containers.create` (SDK) fails once, after the database was created. */
    failNextGraphWrite: boolean;
}

export interface MockSnapshot {
    databases: MockDatabase[];
    requests: MockRequest[];
    settings: MockSettings;
}

const failure = (status: number, message: string): Error & { code: number } =>
    Object.assign(new Error(message), { code: status });

const statusOf = (error: unknown): number =>
    error instanceof Error && 'code' in error && typeof error.code === 'number' ? error.code : 500;

const response = (status: number, body?: unknown): ArmHttpResponse => ({
    status,
    headers: {},
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

/** How a session authenticates and routes in Data Explorer (GWF §12). */
const sessionRoutes = (
    session: ExplorerSession,
): { authType: HostAuthType; enableSDKoperations: boolean; credentialKind: DataPlaneTransport['credentialKind'] } => {
    switch (session) {
        case 'E':
            return { authType: 'AAD', enableSDKoperations: false, credentialKind: 'key' };
        case 'E-CS':
            return { authType: 'ConnectionString', enableSDKoperations: false, credentialKind: 'key' };
        case 'E-SDK':
            return { authType: 'AAD', enableSDKoperations: true, credentialKind: 'key' };
        case 'E-SDK-RBAC':
            return { authType: 'AAD', enableSDKoperations: true, credentialKind: 'aad' };
    }
};

/** Cosmos DB resource ids are limited to 255 characters; the mock rejects longer ones (an assumption, NG-16 S3). */
export const MAX_ID_LENGTH = 255;

const checkIdLength = (id: string): void => {
    if (id.length > MAX_ID_LENGTH) {
        throw failure(400, `Mock: the id is ${id.length} characters long; ids are limited to ${MAX_ID_LENGTH}.`);
    }
};

export interface MockSessionOptions {
    values: CardValues;
    accountId: string;
    previewHost: PreviewHost;
    session: ExplorerSession;
}

/** The account's pre-created data (§0.3) unless the column empties it, plus the column's own prerequisites. */
const seedDatabases = (values: CardValues, accountId: string): DatabaseFixture[] => {
    const seeded = values.emptyAccount ? [] : [...(fixtures.databases[accountId] ?? [])];
    for (const fixture of values.seed ?? []) {
        if (!seeded.some((database) => database.id === fixture.id)) {
            seeded.push(fixture);
        }
    }
    return seeded;
};

export const createMockSession = ({ values, accountId, previewHost, session }: MockSessionOptions) => {
    const account = createAccountSnapshot(accountId, values, previewHost, session);
    // The service knows the real capacity mode, even when a connection-string session does not (K11).
    const serverless = isServerlessFixture(accountId);
    const offerOf = (seed: { throughput?: number; autoscale?: number }): MockOffer | undefined =>
        !serverless && (seed.throughput !== undefined || seed.autoscale !== undefined)
            ? { throughput: seed.throughput, autoscale: seed.autoscale }
            : undefined;
    const databases: MockDatabase[] = seedDatabases(values, accountId).map((seed) => ({
        id: seed.id,
        offer: offerOf(seed),
        graphs: (seed.graphs ?? []).map((graph) => ({ id: graph.id, offer: offerOf(graph) })),
    }));
    const requests: MockRequest[] = [];
    const listeners = new Set<() => void>();
    let settings: MockSettings = {
        latency: 200,
        failReads: values.failReads ?? false,
        failWrites: values.failWrites ?? false,
        failNextGraphWrite: false,
    };
    let snapshot: MockSnapshot;

    const publish = (): void => {
        snapshot = structuredClone({ databases, requests, settings });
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

    const findDatabase = (id: string): MockDatabase | undefined => databases.find((database) => database.id === id);
    const requireDatabase = (id: string): MockDatabase => {
        const database = findDatabase(id);
        if (!database) {
            throw failure(404, `Mock database ${id} was not found.`);
        }
        return database;
    };

    const consumeGraphWriteFailure = (): void => {
        if (settings.failNextGraphWrite) {
            settings = { ...settings, failNextGraphWrite: false };
            throw failure(400, 'Simulated 400: the graph request was rejected.');
        }
    };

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

    const offerFromThroughput = (throughput?: number, autoscale?: number): MockOffer | undefined => {
        if (throughput === undefined && autoscale === undefined) {
            return undefined;
        }
        if (serverless) {
            throw failure(400, 'Mock: throughput cannot be set on a serverless account.');
        }
        return { throughput, autoscale };
    };

    const addGraph = (database: MockDatabase, graph: MockGraph): void => {
        database.graphs = database.graphs.filter((item) => item.id !== graph.id);
        database.graphs.push(graph);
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
                        const root = segments.indexOf('gremlinDatabases');
                        if (root < 0) {
                            throw failure(400, `Unhandled mock ARM path: ${request.url}`);
                        }
                        const [databaseId, child, graphId, throughput] = segments.slice(root + 1);
                        if (request.method === 'GET') {
                            if (!databaseId) {
                                return response(200, {
                                    value: databases.map(({ id }) => ({ name: id, properties: { resource: { id } } })),
                                });
                            }
                            const database = requireDatabase(databaseId);
                            if (child === 'throughputSettings') {
                                return throughputBody(database.offer);
                            }
                            if (child === 'graphs' && !graphId) {
                                return response(200, {
                                    value: database.graphs.map(({ id }) => ({
                                        name: id,
                                        properties: { resource: { id } },
                                    })),
                                });
                            }
                            if (child === 'graphs') {
                                const graph = database.graphs.find((item) => item.id === graphId);
                                if (!graph) {
                                    throw failure(404, `Mock graph ${graphId} was not found.`);
                                }
                                return throughput === 'throughputSettings'
                                    ? throughputBody(graph.offer)
                                    : response(200, { name: graph.id, properties: { resource: { id: graph.id } } });
                            }
                            return response(200, { name: database.id, properties: { resource: { id: database.id } } });
                        }
                        if (request.method === 'PUT') {
                            const body = JSON.parse(request.body ?? '{}') as {
                                properties: {
                                    options?: { throughput?: number; autoscaleSettings?: { maxThroughput: number } };
                                };
                            };
                            const options = body.properties.options ?? {};
                            const offer = offerFromThroughput(
                                options.throughput,
                                options.autoscaleSettings?.maxThroughput,
                            );
                            if (child === 'graphs' && graphId) {
                                const database = requireDatabase(databaseId);
                                checkIdLength(graphId);
                                consumeGraphWriteFailure();
                                addGraph(database, { id: graphId, offer, payload: body });
                            } else if (databaseId && !child) {
                                checkIdLength(databaseId);
                                if (!findDatabase(databaseId)) {
                                    databases.push({ id: databaseId, offer, graphs: [], payload: body });
                                }
                            } else {
                                throw failure(400, `Unhandled mock ARM write: ${request.url}`);
                            }
                            return response(200);
                        }
                        if (request.method === 'DELETE') {
                            const database = requireDatabase(databaseId);
                            if (child === 'graphs' && graphId) {
                                const index = database.graphs.findIndex((item) => item.id === graphId);
                                if (index < 0) {
                                    throw failure(404, `Mock graph ${graphId} was not found.`);
                                }
                                database.graphs.splice(index, 1);
                            } else {
                                databases.splice(databases.indexOf(database), 1);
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

    const routes = sessionRoutes(session);
    const sdk = <T>(
        operation: string,
        target: string,
        write: boolean,
        run: () => T,
        signal?: AbortSignal,
        payload?: unknown,
    ) => execute({ transport: 'SDK', operation, target, payload }, write, run, signal);
    const sdkOffer = (resource: string, offer: MockOffer): SdkOfferDefinition => ({
        id: resource,
        resource,
        content: {
            offerThroughput: offer.throughput,
            offerAutopilotSettings: offer.autoscale ? { maxThroughput: offer.autoscale } : undefined,
        },
    });
    const dataPlane: DataPlaneTransport = {
        credentialKind: routes.credentialKind,
        listDatabases: (signal) =>
            sdk(
                'listDatabases',
                'dbs',
                false,
                () => databases.map(({ id }) => ({ id, selfLink: `dbs/${id}/` })),
                signal,
            ),
        listContainers: (databaseId, signal) =>
            sdk(
                'listContainers',
                `dbs/${databaseId}/colls`,
                false,
                () =>
                    requireDatabase(databaseId).graphs.map(({ id }) => ({
                        id,
                        selfLink: `dbs/${databaseId}/colls/${id}/`,
                    })),
                signal,
            ),
        listOffers: (signal) =>
            sdk(
                'listOffers',
                'offers',
                false,
                () =>
                    databases.flatMap((database) => [
                        ...(database.offer ? [sdkOffer(`dbs/${database.id}/`, database.offer)] : []),
                        ...database.graphs.flatMap((graph) =>
                            graph.offer ? [sdkOffer(`dbs/${database.id}/colls/${graph.id}/`, graph.offer)] : [],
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
                    checkIdLength(body.id);
                    if (findDatabase(body.id)) {
                        throw failure(409, `Mock database ${body.id} already exists.`);
                    }
                    databases.push({
                        id: body.id,
                        offer: offerFromThroughput(body.throughput, body.maxThroughput),
                        graphs: [],
                        payload: body,
                    });
                },
                signal,
                body,
            ),
        createContainer: async (databaseBody, containerBody, signal) => {
            let databaseCreated = false;
            await sdk(
                'createIfNotExists',
                `dbs/${databaseBody.id}`,
                true,
                () => {
                    checkIdLength(databaseBody.id);
                    if (!findDatabase(databaseBody.id)) {
                        databases.push({ id: databaseBody.id, graphs: [], payload: databaseBody });
                        databaseCreated = true;
                    }
                },
                signal,
                databaseBody,
            );
            try {
                await sdk(
                    'containers.create',
                    `dbs/${databaseBody.id}/colls/${containerBody.id}`,
                    true,
                    () => {
                        const database = requireDatabase(databaseBody.id);
                        if (database.graphs.some((item) => item.id === containerBody.id)) {
                            throw failure(409, `Mock graph ${containerBody.id} already exists.`);
                        }
                        checkIdLength(containerBody.id);
                        consumeGraphWriteFailure();
                        addGraph(database, {
                            id: containerBody.id,
                            offer: offerFromThroughput(containerBody.throughput, containerBody.maxThroughput),
                            payload: containerBody,
                        });
                    },
                    signal,
                    containerBody,
                );
            } catch (error) {
                if (databaseCreated && error && typeof error === 'object') {
                    (error as { databaseCreated?: boolean }).databaseCreated = true;
                }
                throw error;
            }
            return { databaseCreated };
        },
        deleteDatabase: (id, signal) =>
            sdk(
                'deleteDatabase',
                `dbs/${id}`,
                true,
                () => void databases.splice(databases.indexOf(requireDatabase(id)), 1),
                signal,
            ),
        deleteContainer: (databaseId, graphId, signal) =>
            sdk(
                'deleteContainer',
                `dbs/${databaseId}/colls/${graphId}`,
                true,
                () => {
                    const database = requireDatabase(databaseId);
                    const index = database.graphs.findIndex((item) => item.id === graphId);
                    if (index < 0) {
                        throw failure(404, `Mock graph ${graphId} was not found.`);
                    }
                    database.graphs.splice(index, 1);
                },
                signal,
            ),
    };

    const coordinates = {
        subscriptionId: 'mock-subscription',
        resourceGroup: 'mock-resources',
        accountName: accountId,
    };
    const host: HostContext =
        previewHost === 'portal'
            ? {
                  account: coordinates,
                  accountSnapshot: account,
                  arm: { endpoint: 'https://management.mock.invalid', apiVersion: '2025-10-15' },
                  credentials: { getArmAuthorizationHeader: async () => 'Mock playground - not a real token' },
                  transport: { mode: 'arm', httpClient },
              }
            : {
                  // Connection-string sessions have no ARM coordinates (Data Explorer's synthetic account).
                  account: session === 'E-CS' ? undefined : coordinates,
                  accountSnapshot: account,
                  arm: { endpoint: 'https://management.mock.invalid' },
                  credentials: { getArmAuthorizationHeader: async () => 'Mock playground - not a real token' },
                  authType: routes.authType,
                  featureFlags: { enableSDKoperations: routes.enableSDKoperations },
                  transport: { mode: 'auto', httpClient, dataPlane },
              };

    return {
        host,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getSnapshot: (): MockSnapshot => snapshot,
        setSettings: (next: Partial<MockSettings>) => {
            settings = { ...settings, ...next };
            publish();
        },
        /** Removes a resource without a request, like the cards' `az … delete` step (DG-01 S2, DD-01 S2). */
        deleteElsewhere: (databaseId: string, graphId?: string): void => {
            const database = findDatabase(databaseId);
            if (database && graphId) {
                database.graphs = database.graphs.filter((graph) => graph.id !== graphId);
            } else if (database) {
                databases.splice(databases.indexOf(database), 1);
            }
            publish();
        },
    };
};

export type MockSession = ReturnType<typeof createMockSession>;
