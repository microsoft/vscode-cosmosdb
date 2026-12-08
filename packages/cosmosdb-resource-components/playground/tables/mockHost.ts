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
    type Offer,
    type SdkOfferDefinition,
} from '../../src/tables/core/index.js';
import {
    createAccountSnapshot,
    getAccountFixture,
    type ExplorerSession,
    type MockOfferSeed,
    type PreviewHost,
} from './fixtures.js';

export interface MockTable {
    id: string;
    offer?: MockOfferSeed;
    /** The ARM body or the SDK request that created it. */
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
    /** `disableKeyBasedMetadataWriteAccess`: key-signed SDK creates and deletes are rejected. */
    keyBasedWritesBlocked: boolean;
}

export interface MockSnapshot {
    tablesDb?: { offer?: MockOfferSeed };
    tables: MockTable[];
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

/** How a session authenticates and routes in Data Explorer (TWF §12). */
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

const toOffer = (seed: MockOfferSeed | undefined): Offer | undefined =>
    seed
        ? {
              id: 'tablesdb-offer',
              manualThroughput: seed.autoscale ? undefined : seed.throughput,
              autoscaleMaxThroughput: seed.autoscale,
              offerReplacePending: false,
          }
        : undefined;

export interface MockSessionOptions {
    accountId: string;
    previewHost: PreviewHost;
    session: ExplorerSession;
    /** Portal: wire the optional `tablesDb.readOffer` hook. */
    readOfferHook?: boolean;
    settings?: Partial<MockSettings>;
}

/** In-memory Azure Cosmos DB for Table account: ARM `…/tables` and the data plane's `TablesDB`, kept in sync. */
export const createMockSession = ({
    accountId,
    previewHost,
    session,
    readOfferHook,
    settings: initialSettings,
}: MockSessionOptions) => {
    const account = createAccountSnapshot(accountId);
    const fixture = getAccountFixture(accountId);
    const serverless = account.capacityMode === 'Serverless';
    let tablesDb: { offer?: MockOfferSeed } | undefined = fixture.tablesDb
        ? { offer: fixture.tablesDb.offer }
        : undefined;
    const tables: MockTable[] = fixture.tables.map((table) => ({ id: table.id, offer: table.offer }));
    const requests: MockRequest[] = [];
    const listeners = new Set<() => void>();
    let settings: MockSettings = {
        latency: 200,
        failReads: false,
        failWrites: false,
        keyBasedWritesBlocked: false,
        ...initialSettings,
    };
    let snapshot: MockSnapshot;

    const publish = (): void => {
        snapshot = structuredClone({ tablesDb, tables, requests, settings });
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

    const findTable = (id: string): MockTable | undefined => tables.find((table) => table.id === id);

    const offerFromThroughput = (throughput?: number, autoscale?: number): MockOfferSeed | undefined => {
        if (throughput === undefined && autoscale === undefined) {
            return undefined;
        }
        if (serverless) {
            throw failure(400, 'Mock: throughput cannot be set on a serverless account.');
        }
        return { throughput, autoscale };
    };

    const removeTable = (id: string): void => {
        const index = tables.findIndex((table) => table.id === id);
        if (index < 0) {
            throw failure(404, `Mock table ${id} was not found.`);
        }
        tables.splice(index, 1);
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
                        const root = segments.indexOf('tables');
                        if (root < 0) {
                            throw failure(400, `Unhandled mock ARM path: ${request.url}`);
                        }
                        const [tableId, child] = segments.slice(root + 1);
                        if (request.method === 'GET') {
                            if (!tableId) {
                                return response(200, {
                                    value: tables.map(({ id }) => ({ name: id, properties: { resource: { id } } })),
                                });
                            }
                            const table = findTable(tableId);
                            if (!table) {
                                throw failure(404, `Mock table ${tableId} was not found.`);
                            }
                            if (child === 'throughputSettings') {
                                if (!table.offer) {
                                    throw failure(404, 'Mock throughput offer was not found.');
                                }
                                return response(200, {
                                    name: 'default',
                                    properties: {
                                        resource: {
                                            throughput: table.offer.throughput,
                                            autoscaleSettings: table.offer.autoscale
                                                ? { maxThroughput: table.offer.autoscale }
                                                : undefined,
                                        },
                                    },
                                });
                            }
                            return response(200, { name: table.id, properties: { resource: { id: table.id } } });
                        }
                        if (request.method === 'PUT' && tableId && !child) {
                            const body = JSON.parse(request.body ?? '{}') as {
                                properties: {
                                    options?: { throughput?: number; autoscaleSettings?: { maxThroughput: number } };
                                };
                            };
                            const options = body.properties.options ?? {};
                            // The service supplies TablesDB on the ARM path (TWF §7.2). PUT is "create or update" (ST3).
                            tablesDb ??= {};
                            const offer = offerFromThroughput(
                                options.throughput,
                                options.autoscaleSettings?.maxThroughput,
                            );
                            const existing = findTable(tableId);
                            if (existing) {
                                existing.offer = offer;
                                existing.payload = body;
                            } else {
                                tables.push({ id: tableId, offer, payload: body });
                            }
                            return response(200);
                        }
                        if (request.method === 'DELETE' && tableId && !child) {
                            removeTable(tableId);
                            return response(200);
                        }
                        throw failure(400, `Unhandled mock ARM request: ${request.method} ${request.url}`);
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
    const assertKeyBasedWriteAllowed = (operation: string, resource: string): void => {
        if (settings.keyBasedWritesBlocked && routes.credentialKind !== 'aad') {
            throw failure(
                403,
                `Operation '${operation}' on resource '${resource}' is not allowed through Azure Cosmos DB endpoint.`,
            );
        }
    };
    const sdkOffer = (resource: string, offer: MockOfferSeed): SdkOfferDefinition => ({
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
                () => (tablesDb ? [{ id: 'TablesDB', selfLink: 'dbs/TablesDB/' }] : []),
                signal,
            ),
        listContainers: (databaseId, signal) =>
            sdk(
                'listContainers',
                `dbs/${databaseId}/colls`,
                false,
                () => {
                    if (!tablesDb || databaseId !== 'TablesDB') {
                        throw failure(404, `Mock database ${databaseId} was not found.`);
                    }
                    return tables.map(({ id }) => ({ id, selfLink: `dbs/TablesDB/colls/${id}/` }));
                },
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
                        : [
                              ...(tablesDb?.offer ? [sdkOffer('dbs/TablesDB/', tablesDb.offer)] : []),
                              ...tables.flatMap((table) =>
                                  table.offer ? [sdkOffer(`dbs/TablesDB/colls/${table.id}/`, table.offer)] : [],
                              ),
                          ],
                signal,
            ),
        createDatabase: () => Promise.reject(failure(400, 'Mock: /tables never creates a database.')),
        createContainer: async (databaseBody, containerBody, signal) => {
            let databaseCreated = false;
            await sdk(
                'createIfNotExists',
                `dbs/${databaseBody.id}`,
                true,
                () => {
                    if (!tablesDb) {
                        assertKeyBasedWriteAllowed('POST', 'dbs');
                        tablesDb = {};
                        databaseCreated = true;
                    }
                },
                signal,
                databaseBody,
            );
            await sdk(
                'containers.create',
                `dbs/${databaseBody.id}/colls/${containerBody.id}`,
                true,
                () => {
                    assertKeyBasedWriteAllowed('POST', 'colls');
                    if (findTable(containerBody.id)) {
                        throw failure(409, `Mock table ${containerBody.id} already exists.`);
                    }
                    tables.push({
                        id: containerBody.id,
                        offer: offerFromThroughput(containerBody.throughput, containerBody.maxThroughput),
                        payload: containerBody,
                    });
                },
                signal,
                containerBody,
            );
            return { databaseCreated };
        },
        deleteDatabase: () => Promise.reject(failure(400, 'Mock: /tables never deletes TablesDB (T29).')),
        deleteContainer: (databaseId, tableId, signal) =>
            sdk(
                'deleteContainer',
                `dbs/${databaseId}/colls/${tableId}`,
                true,
                () => {
                    assertKeyBasedWriteAllowed('DELETE', 'colls');
                    removeTable(tableId);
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
                  tablesDb: readOfferHook ? { readOffer: async () => toOffer(tablesDb?.offer) } : undefined,
              }
            : {
                  // Connection-string sessions have no ARM coordinates (Data Explorer's synthetic account).
                  account: session === 'E-CS' ? undefined : coordinates,
                  accountSnapshot: account,
                  arm: { endpoint: 'https://management.mock.invalid' },
                  credentials: { getArmAuthorizationHeader: async () => 'Mock playground - not a real token' },
                  authType: routes.authType,
                  featureFlags: { enableSDKoperations: routes.enableSDKoperations },
                  // T4: Data Explorer's Tables reads always use its Cosmos DB client.
                  transport: { mode: 'auto', httpClient, dataPlane, reads: 'dataPlane' },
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
        /** Removes a table without a request, like an `az cosmosdb table delete` run elsewhere. */
        deleteElsewhere: (tableId: string): void => {
            const index = tables.findIndex((table) => table.id === tableId);
            if (index >= 0) {
                tables.splice(index, 1);
            }
            publish();
        },
    };
};

export type MockSession = ReturnType<typeof createMockSession>;
