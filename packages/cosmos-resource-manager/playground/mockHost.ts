/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type ArmHttpClient,
    type ArmHttpResponse,
    type DataPlaneTransport,
    type HostContext,
    type PartitionKey,
    type SdkContainerRequest,
    type SdkDatabaseRequest,
    type SdkOfferDefinition,
} from '../src/nosql/core/index.js';
import {
    choice,
    createAccountSnapshot,
    fixtures,
    getAccountFixture,
    getDatabaseId,
    type PreviewHost,
    type Scenario,
} from './fixtures.js';

interface MockOffer {
    throughput?: number;
    autoscale?: number;
}

export interface MockContainer {
    id: string;
    partitionKey?: PartitionKey;
    offer?: MockOffer;
    payload?: unknown;
}

export interface MockDatabase {
    id: string;
    offer?: MockOffer;
    containers: MockContainer[];
    payload?: unknown;
}

export interface MockRequest {
    transport: 'ARM' | 'SDK';
    operation: string;
    target: string;
    payload?: unknown;
    status: number;
}

export interface MockSettings {
    latency: number;
    failReads: boolean;
    failWrites: boolean;
}

interface MockSnapshot {
    databases: MockDatabase[];
    requests: MockRequest[];
    settings: MockSettings;
}

interface ArmBody {
    properties: {
        resource: {
            id: string;
            partitionKey?: PartitionKey;
        };
        options?: { throughput?: number; autoscaleSettings?: { maxThroughput: number } };
    };
}

const failure = (status: number, message: string): Error & { code: number } =>
    Object.assign(new Error(message), { code: status });

const response = (status: number, body?: unknown): ArmHttpResponse => ({
    status,
    headers: {},
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
});

const readPartitionKey = (value: unknown): PartitionKey | undefined => {
    if (value === undefined) {
        return undefined;
    }
    if (
        typeof value !== 'object' ||
        !value ||
        !('paths' in value) ||
        !Array.isArray(value.paths) ||
        !value.paths.every((path: unknown) => typeof path === 'string') ||
        !('kind' in value) ||
        (value.kind !== 'Hash' && value.kind !== 'MultiHash') ||
        ('version' in value && value.version !== undefined && value.version !== 2)
    ) {
        throw failure(400, 'Invalid mock partition-key payload.');
    }
    return {
        paths: value.paths,
        kind: value.kind,
        version: 'version' in value && value.version === 2 ? 2 : undefined,
    };
};

const seedDatabases = (scenario: Scenario, accountId: string, serverless: boolean, capped: boolean): MockDatabase[] => {
    const baseline = fixtures.databases.filter(
        (database) => accountId === 'A1' || (accountId === 'A4' && database.id === 'SharedDb'),
    );
    const databases: MockDatabase[] = baseline.map((database) => ({
        id: database.id,
        offer: !serverless && database.autoscale ? { autoscale: database.autoscale } : undefined,
        containers: [
            ...(database.containers ?? []).map((container) => ({
                id: container.id,
                partitionKey: { paths: container.partitionKey, kind: 'Hash', version: 2 } satisfies PartitionKey,
                offer: !serverless && container.throughput ? { throughput: container.throughput } : undefined,
            })),
            ...Array.from({ length: database.containerCount ?? 0 }, (_, index) => ({ id: `container-${index + 1}` })),
        ],
    }));
    if (capped) {
        // Both cap scenarios start from exactly 3000 RU/s, including the shared database used by C-35.
        databases.splice(
            0,
            databases.length,
            { id: 'DedicatedDb', containers: [{ id: 'Orders', offer: { throughput: 2000 } }] },
            { id: 'capSharedDb', offer: { autoscale: 1000 }, containers: [] },
        );
    }
    const databaseId = getDatabaseId(scenario);
    if (scenario.existing && databaseId && !databases.some((database) => database.id === databaseId)) {
        databases.push({
            id: databaseId,
            offer: !serverless && databaseId.endsWith('SharedDb') ? { autoscale: 1000 } : undefined,
            containers: [],
        });
    }
    return databases;
};

export const createMockSession = (scenario: Scenario, accountId: string, previewHost: PreviewHost) => {
    const account = createAccountSnapshot(accountId, scenario);
    const databases = seedDatabases(
        scenario,
        accountId,
        account.capacityMode === 'Serverless',
        !!account.totalThroughputLimit,
    );
    const requests: MockRequest[] = [];
    const listeners = new Set<() => void>();
    let settings: MockSettings = { latency: 200, failReads: false, failWrites: false };
    let rejectContainerOnce = scenario.rejectContainerOnce ?? false;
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

    const findDatabase = (id: string): MockDatabase => {
        const database = databases.find((candidate) => candidate.id === id);
        if (!database) {
            throw failure(404, `Mock database ${id} was not found.`);
        }
        return database;
    };
    const addDatabase = (id: string, offer?: MockOffer, payload?: unknown): void => {
        if (databases.some((database) => database.id === id)) {
            throw failure(409, `Mock database ${id} already exists.`);
        }
        databases.push({ id, offer, containers: [], payload });
    };
    const addContainer = (databaseId: string, container: MockContainer): void => {
        const database = findDatabase(databaseId);
        if (database.containers.some((candidate) => candidate.id === container.id)) {
            throw failure(409, `Mock container ${container.id} already exists.`);
        }
        if (rejectContainerOnce) {
            rejectContainerOnce = false;
            throw failure(400, 'Simulated service rejection of the container. Correct the fields and retry.');
        }
        database.containers.push(container);
    };
    const removeDatabase = (databaseId: string): void => {
        const database = findDatabase(databaseId);
        databases.splice(databases.indexOf(database), 1);
    };
    const removeContainer = (databaseId: string, containerId: string): void => {
        const database = findDatabase(databaseId);
        const index = database.containers.findIndex((container) => container.id === containerId);
        if (index < 0) {
            throw failure(404, `Mock container ${containerId} was not found.`);
        }
        database.containers.splice(index, 1);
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
            requests.push({ ...request, status: error instanceof Error && 'code' in error ? Number(error.code) : 500 });
            throw error;
        } finally {
            publish();
        }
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
                        const root = segments.indexOf('sqlDatabases');
                        if (root < 0) {
                            throw failure(400, `Unhandled mock ARM path: ${request.url}`);
                        }
                        const [databaseId, child, containerId, throughput] = segments.slice(root + 1);
                        if ([databaseId, containerId].some((id) => id === '.' || id === '..')) {
                            throw failure(400, 'Dot-segment resource paths require verification in a real host.');
                        }
                        if (request.method === 'GET') {
                            if (!databaseId) {
                                return response(200, {
                                    value: databases.map((database) => ({
                                        properties: { resource: { id: database.id } },
                                    })),
                                });
                            }
                            const database = findDatabase(databaseId);
                            if (child === 'containers' && !containerId) {
                                return response(200, {
                                    value: database.containers.map((container) => ({
                                        properties: {
                                            resource: { id: container.id, partitionKey: container.partitionKey },
                                        },
                                    })),
                                });
                            }
                            const container =
                                child === 'containers'
                                    ? database.containers.find((item) => item.id === containerId)
                                    : undefined;
                            if (child === 'containers' && !container) {
                                throw failure(404, `Mock container ${containerId} was not found.`);
                            }
                            if (child === 'throughputSettings' || throughput === 'throughputSettings') {
                                const offer = container ? container.offer : database.offer;
                                if (!offer) {
                                    throw failure(404, 'Mock throughput offer was not found.');
                                }
                                return response(200, {
                                    name: 'default',
                                    properties: {
                                        resource: {
                                            throughput: offer.throughput,
                                            autoscaleSettings: offer.autoscale
                                                ? { maxThroughput: offer.autoscale }
                                                : undefined,
                                        },
                                    },
                                });
                            }
                            return response(200, { properties: { resource: { id: container?.id ?? databaseId } } });
                        }
                        if (request.method === 'PUT') {
                            const body = JSON.parse(request.body ?? '{}') as ArmBody;
                            const resource = body.properties.resource;
                            const options = body.properties.options;
                            const offer =
                                options?.throughput !== undefined || options?.autoscaleSettings !== undefined
                                    ? {
                                          throughput: options.throughput,
                                          autoscale: options.autoscaleSettings?.maxThroughput,
                                      }
                                    : undefined;
                            if (child === 'containers' && containerId) {
                                addContainer(databaseId, {
                                    id: resource.id,
                                    partitionKey: resource.partitionKey,
                                    offer,
                                    payload: body,
                                });
                            } else if (databaseId && !child) {
                                addDatabase(databaseId, offer, body);
                            } else {
                                throw failure(400, `Unhandled mock ARM write: ${request.url}`);
                            }
                            return response(200);
                        }
                        if (request.method === 'DELETE') {
                            if (child === 'containers' && containerId) {
                                removeContainer(databaseId, containerId);
                            } else if (databaseId && !child) {
                                removeDatabase(databaseId);
                            } else {
                                throw failure(400, `Unhandled mock ARM delete: ${request.url}`);
                            }
                            return response(200);
                        }
                        throw failure(400, `Unhandled mock ARM method: ${request.method}`);
                    },
                    request.signal,
                );
            } catch (error) {
                if (
                    !(error instanceof Error) ||
                    !('code' in error) ||
                    typeof error.code !== 'number' ||
                    error.code < 400 ||
                    error.code > 599
                ) {
                    throw error;
                }
                return response(Number(error.code), {
                    error: {
                        code: Number(error.code) === 404 ? 'NotFound' : 'MockServiceError',
                        message: error.message,
                    },
                });
            }
        },
    };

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
    const databaseOffer = (body: SdkDatabaseRequest | SdkContainerRequest): MockOffer | undefined =>
        body.throughput !== undefined || body.maxThroughput !== undefined
            ? { throughput: body.throughput, autoscale: body.maxThroughput }
            : undefined;
    const dataPlane: DataPlaneTransport = {
        credentialKind: choice(scenario.credentialKind ?? 'key', ['key', 'aad', 'resourceToken', 'tokenProvider']),
        listDatabases: (signal) =>
            sdk(
                'listDatabases',
                'databases',
                false,
                () => databases.map(({ id }) => ({ id, selfLink: `dbs/${id}` })),
                signal,
            ),
        listContainers: (databaseId, signal) =>
            sdk(
                'listContainers',
                databaseId,
                false,
                () =>
                    findDatabase(databaseId).containers.map(({ id, partitionKey }) => ({
                        id,
                        selfLink: `dbs/${databaseId}/colls/${id}`,
                        partitionKey,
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
                        ...(database.offer ? [sdkOffer(`dbs/${database.id}`, database.offer)] : []),
                        ...database.containers.flatMap((container) =>
                            container.offer
                                ? [sdkOffer(`dbs/${database.id}/colls/${container.id}`, container.offer)]
                                : [],
                        ),
                    ]),
                signal,
            ),
        createDatabase: (body, signal) =>
            sdk('createDatabase', body.id, true, () => addDatabase(body.id, databaseOffer(body), body), signal, body),
        createContainer: (databaseBody, containerBody, signal) =>
            sdk(
                'createContainer',
                `${databaseBody.id}/${containerBody.id}`,
                true,
                () => {
                    const databaseCreated = !databases.some((database) => database.id === databaseBody.id);
                    if (databaseCreated) {
                        addDatabase(databaseBody.id, databaseOffer(databaseBody), databaseBody);
                    }
                    try {
                        addContainer(databaseBody.id, {
                            id: containerBody.id,
                            partitionKey: readPartitionKey(containerBody.partitionKey),
                            offer: databaseOffer(containerBody),
                            payload: containerBody,
                        });
                    } catch (error) {
                        if (error instanceof Error) {
                            Object.assign(error, { databaseCreated });
                        }
                        throw error;
                    }
                    return { databaseCreated };
                },
                signal,
                { databaseBody, containerBody },
            ),
        deleteDatabase: (id, signal) => sdk('deleteDatabase', id, true, () => removeDatabase(id), signal),
        deleteContainer: (databaseId, containerId, signal) =>
            sdk(
                'deleteContainer',
                `${databaseId}/${containerId}`,
                true,
                () => removeContainer(databaseId, containerId),
                signal,
            ),
    };

    const host: HostContext = {
        account: { subscriptionId: 'mock-subscription', resourceGroup: 'mock-resources', accountName: accountId },
        accountSnapshot: account,
        arm: {
            endpoint: 'https://management.mock.invalid',
            apiVersion: previewHost === 'portal' ? '2025-10-15' : undefined,
        },
        credentials: { getArmAuthorizationHeader: async () => 'Mock playground - not a real token' },
        environment: { portalEnv: getAccountFixture(accountId).portalEnv, isEmulator: scenario.isEmulator },
        authType: scenario.credentialKind === 'key' ? 'ConnectionString' : 'AAD',
        featureFlags: { enableSDKoperations: scenario.credentialKind === 'aad' },
        transport: {
            mode: previewHost === 'portal' ? 'arm' : 'auto',
            httpClient,
            dataPlane,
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
    };
};

export type MockSession = ReturnType<typeof createMockSession>;
