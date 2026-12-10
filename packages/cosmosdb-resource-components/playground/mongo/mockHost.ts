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
    type MongoProxyTransport,
    type SdkOfferDefinition,
} from '../../src/mongo/core/index.js';
import {
    createAccountSnapshot,
    getAccountPreset,
    seedDatabases,
    type ExplorerSession,
    type PreviewHost,
} from './fixtures.js';

export interface MockOffer {
    throughput?: number;
    autoscale?: number;
}

export interface MockCollection {
    id: string;
    offer?: MockOffer;
    /** The ARM body or the proxy body that created it. */
    payload?: unknown;
}

export interface MockDatabase {
    id: string;
    offer?: MockOffer;
    collections: MockCollection[];
    payload?: unknown;
}

export interface MockRequest {
    transport: 'ARM' | 'SDK' | 'PROXY';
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
    /** The proxy answers 403; Data Explorer's transport resolves, so the panel reports success (K1). */
    proxyForbidden: boolean;
}

export interface MockSnapshot {
    databases: MockDatabase[];
    requests: MockRequest[];
    settings: MockSettings;
}

export interface MockFeatureFlags {
    enableFixedCollectionWithSharedThroughput: boolean;
    partitionKeyDefault: boolean;
    ttl90Days: boolean;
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

/** How a session authenticates and routes in Data Explorer (MWF §12). */
const sessionRoutes = (
    session: ExplorerSession,
): { authType: HostAuthType; enableSDKoperations: boolean; proxyPath: string; entraIdHeader: boolean } => {
    switch (session) {
        case 'E':
            return {
                authType: 'AAD',
                enableSDKoperations: false,
                proxyPath: 'api/mongo/explorer',
                entraIdHeader: false,
            };
        case 'E-RBAC':
            return {
                authType: 'AAD',
                enableSDKoperations: false,
                proxyPath: 'api/mongo/explorer',
                entraIdHeader: true,
            };
        case 'E-CS':
            return {
                authType: 'EncryptedToken',
                enableSDKoperations: false,
                proxyPath: 'api/connectionstring/mongo/explorer',
                entraIdHeader: false,
            };
        case 'E-SDK':
            return {
                authType: 'AAD',
                enableSDKoperations: true,
                proxyPath: 'api/mongo/explorer',
                entraIdHeader: false,
            };
    }
};

export interface MockSessionOptions {
    accountId: string;
    previewHost: PreviewHost;
    session: ExplorerSession;
    featureFlags?: Partial<MockFeatureFlags>;
}

export const createMockSession = ({ accountId, previewHost, session, featureFlags = {} }: MockSessionOptions) => {
    const account = createAccountSnapshot(getAccountPreset(accountId));
    const serverless = account.capacityMode === 'Serverless';
    const offerOf = (seed: { throughput?: number; autoscale?: number }): MockOffer | undefined =>
        !serverless && (seed.throughput !== undefined || seed.autoscale !== undefined)
            ? { throughput: seed.throughput, autoscale: seed.autoscale }
            : undefined;
    const databases: MockDatabase[] = seedDatabases.map((seed) => ({
        id: seed.id,
        offer: offerOf(seed),
        collections: seed.collections.map((collection) => ({ id: collection.id, offer: offerOf(collection) })),
    }));
    const requests: MockRequest[] = [];
    const listeners = new Set<() => void>();
    let settings: MockSettings = { latency: 200, failReads: false, failWrites: false, proxyForbidden: false };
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

    const offerFromOptions = (options: { throughput?: number; autoscaleSettings?: { maxThroughput: number } }) => {
        if (options.throughput === undefined && options.autoscaleSettings === undefined) {
            return undefined;
        }
        if (serverless) {
            throw failure(400, 'Mock ARM: throughput cannot be set on a serverless account.');
        }
        return { throughput: options.throughput, autoscale: options.autoscaleSettings?.maxThroughput };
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
                        const root = segments.indexOf('mongodbDatabases');
                        if (root < 0) {
                            throw failure(400, `Unhandled mock ARM path: ${request.url}`);
                        }
                        const [databaseId, child, collectionId, throughput] = segments.slice(root + 1);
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
                            if (child === 'collections' && !collectionId) {
                                return response(200, {
                                    value: database.collections.map(({ id }) => ({
                                        name: id,
                                        properties: { resource: { id } },
                                    })),
                                });
                            }
                            if (child === 'collections') {
                                const collection = database.collections.find((item) => item.id === collectionId);
                                if (!collection) {
                                    throw failure(404, `Mock collection ${collectionId} was not found.`);
                                }
                                return throughput === 'throughputSettings'
                                    ? throughputBody(collection.offer)
                                    : response(200, {
                                          name: collection.id,
                                          properties: { resource: { id: collection.id } },
                                      });
                            }
                            return response(200, { name: database.id, properties: { resource: { id: database.id } } });
                        }
                        if (request.method === 'PUT') {
                            const body = JSON.parse(request.body ?? '{}') as {
                                properties: {
                                    resource: { id: string; shardKey?: Record<string, string> };
                                    options?: { throughput?: number; autoscaleSettings?: { maxThroughput: number } };
                                };
                            };
                            const offer = offerFromOptions(body.properties.options ?? {});
                            if (child === 'collections' && collectionId) {
                                const database = requireDatabase(databaseId);
                                const shardKey = Object.keys(body.properties.resource.shardKey ?? {})[0];
                                if (!shardKey && offer && (offer.autoscale ?? offer.throughput ?? 0) > 10000) {
                                    throw failure(400, 'Mock ARM: unsharded collections support up to 10,000 RU/s.');
                                }
                                database.collections = database.collections.filter((item) => item.id !== collectionId);
                                database.collections.push({ id: collectionId, offer, payload: body });
                            } else if (databaseId && !child) {
                                if (!findDatabase(databaseId)) {
                                    databases.push({ id: databaseId, offer, collections: [], payload: body });
                                }
                            } else {
                                throw failure(400, `Unhandled mock ARM write: ${request.url}`);
                            }
                            return response(200);
                        }
                        if (request.method === 'DELETE') {
                            const database = requireDatabase(databaseId);
                            if (child === 'collections' && collectionId) {
                                const index = database.collections.findIndex((item) => item.id === collectionId);
                                if (index < 0) {
                                    throw failure(404, `Mock collection ${collectionId} was not found.`);
                                }
                                database.collections.splice(index, 1);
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
    const dataPlane: DataPlaneTransport = {
        credentialKind: session === 'E-CS' ? 'tokenProvider' : 'key',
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
                    requireDatabase(databaseId).collections.map(({ id }) => ({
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
                        ...database.collections.flatMap((collection) =>
                            collection.offer
                                ? [sdkOffer(`dbs/${database.id}/colls/${collection.id}/`, collection.offer)]
                                : [],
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
                    if (findDatabase(body.id)) {
                        throw failure(409, `Mock database ${body.id} already exists.`);
                    }
                    databases.push({ id: body.id, collections: [], payload: body });
                },
                signal,
            ),
        createContainer: () => Promise.reject(failure(400, 'Mongo collections are created through ARM or the proxy.')),
        deleteDatabase: (id, signal) =>
            sdk(
                'deleteDatabase',
                `dbs/${id}`,
                true,
                () => void databases.splice(databases.indexOf(requireDatabase(id)), 1),
                signal,
            ),
        deleteContainer: (databaseId, collectionId, signal) =>
            sdk(
                'deleteContainer',
                `dbs/${databaseId}/colls/${collectionId}`,
                true,
                () => {
                    const database = requireDatabase(databaseId);
                    const index = database.collections.findIndex((item) => item.id === collectionId);
                    if (index < 0) {
                        throw failure(404, `Mock collection ${collectionId} was not found.`);
                    }
                    database.collections.splice(index, 1);
                },
                signal,
            ),
    };

    const routes = sessionRoutes(session);

    /** Data Explorer's `createMongoCollectionWithProxy`: adds the host fields, and resolves on 403 (K1). */
    const mongoProxy: MongoProxyTransport = {
        createCollection: async ({ signal, ...request }) => {
            const body = {
                databaseID: request.databaseID,
                collectionID: request.collectionID,
                resourceUrl: `https://${accountId}.mongo.cosmos.mock.invalid:10255/`,
                resourceID: '',
                resourceType: 'colls',
                subscriptionID: 'mock-subscription',
                resourceGroup: 'mock-resources',
                databaseAccountName: accountId,
                partitionKey: request.partitionKey,
                isAutoscale: request.isAutoscale,
                hasSharedThroughput: request.hasSharedThroughput,
                offerThroughput: request.offerThroughput,
                createDatabase: request.createDatabase,
                isSharded: request.isSharded,
            };
            const target = `https://cdb-ms-mpac-mp.mock.invalid/${routes.proxyPath}/createCollection`;
            const headers = routes.entraIdHeader ? { 'x-ms-entraid-token': '<mock Entra ID token>' } : {};
            await wait(signal);
            if (settings.proxyForbidden) {
                requests.push({
                    transport: 'PROXY',
                    operation: 'createCollection',
                    target,
                    payload: { body, headers },
                    status: 403,
                    message: 'Simulated 403; Data Explorer logs it, posts ForbiddenError and resolves (K1).',
                });
                publish();
                return;
            }
            try {
                await execute(
                    { transport: 'PROXY', operation: 'createCollection', target, payload: { body, headers } },
                    true,
                    () => {
                        let database = findDatabase(request.databaseID);
                        if (!database && request.createDatabase) {
                            database = { id: request.databaseID, collections: [] };
                            databases.push(database);
                        }
                        if (!database) {
                            throw failure(400, `Mock Mongo proxy: database ${request.databaseID} does not exist.`);
                        }
                        if (database.collections.some((item) => item.id === request.collectionID)) {
                            throw failure(400, `Mock Mongo proxy: collection ${request.collectionID} already exists.`);
                        }
                        const offer =
                            request.offerThroughput === undefined
                                ? undefined
                                : request.isAutoscale
                                  ? { autoscale: request.offerThroughput }
                                  : { throughput: request.offerThroughput };
                        database.collections.push({ id: request.collectionID, offer, payload: body });
                    },
                    signal,
                );
            } catch (error) {
                // oxlint-disable-next-line typescript/only-throw-error
                throw { status: statusOf(error), message: error instanceof Error ? error.message : String(error) };
            }
        },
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
                  featureFlags: { ...featureFlags, enableSDKoperations: routes.enableSDKoperations },
                  transport: { mode: 'auto', httpClient, dataPlane, mongoProxy },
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
    };
};

export type MockSession = ReturnType<typeof createMockSession>;
