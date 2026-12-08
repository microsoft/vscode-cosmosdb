/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildArmCreateDatabaseBody } from '../../../shared/core/requests/builders.js';
import { createOperationProgress } from '../../../shared/core/services/operationProgress.js';
import {
    createResourceCore,
    resolveTransport,
    type ResourceCoreService,
    type ResourceKind,
} from '../../../shared/core/services/resourceCore.js';
import { getErrorMessage, ResourceOperationError } from '../../../shared/core/types/errors.js';
import { type CreatedEvent } from '../../../shared/core/types/host.js';
import { mongoCollectionPath, mongoCollectionsPath, mongoDatabasePath, mongoDatabasesPath } from '../arm/mongoUrls.js';
import { toMongoAccountSnapshot } from '../logic/account.js';
import { buildArmCreateCollectionBody, buildMongoProxyCreateCollectionRequest } from '../requests/builders.js';
import { createTranslator, type Translate } from '../strings/index.js';
import { type HostContext, type MongoProxyCreateCollectionRequest, type MongoProxyTransport } from '../types/host.js';
import { type CreateCollectionInput } from '../types/inputs.js';

/** How New Collection reaches the service: ARM, or the host's Mongo proxy (Data Explorer's non-ARM sessions). */
export type CollectionTransport = 'arm' | 'proxy';

/**
 * Data Explorer's `createCollection` routing for Mongo: ARM for Entra ID sessions without `enableSDKoperations`
 * (always in the Azure portal), else the Mongo proxy. Unlike `/cassandra`, a supplied proxy is not used on ARM sessions.
 */
export const resolveCollectionTransport = (host: HostContext): CollectionTransport =>
    resolveTransport(host) === 'arm' ? 'arm' : 'proxy';

export interface MongoService extends ResourceCoreService {
    readonly collectionTransport: CollectionTransport;
    /**
     * ARM: `GET` the database (new) or the collection (existing), `PUT` the database when new, then `PUT` the collection;
     * a failure after the database `PUT` rejects with `partial.databaseCreated`. Proxy: one request; the proxy creates a
     * new database itself. When the host also supplies a data-plane transport, the proxy path first lists the databases
     * (new database) or the database's collections (existing database) and refuses an existing id with `AlreadyExists`
     * before any proxy request. This diverges from Data Explorer, which sends the proxy request unchecked (K4).
     *
     * The resolved event carries `partitionKeyPaths: [shardKey]` for a sharded collection on both paths. For Mongo the
     * entry is the shard-key property name as typed (trimmed), not a `/`-prefixed path; it is omitted when unsharded.
     */
    createCollection(input: CreateCollectionInput, signal?: AbortSignal): Promise<CreatedEvent>;
}

export const mongoResourceKind: ResourceKind = {
    toAccountSnapshot: toMongoAccountSnapshot,
    databasesPath: mongoDatabasesPath,
    databasePath: mongoDatabasePath,
    containersPath: mongoCollectionsPath,
    containerPath: mongoCollectionPath,
};

const getStatus = (error: unknown): number | undefined => {
    const status = (error as { status?: unknown } | undefined)?.status;
    return typeof status === 'number' ? status : undefined;
};

export const createMongoService = (host: HostContext): MongoService => {
    const t: Translate = createTranslator(host.strings);
    const { service, internals } = createResourceCore(host, mongoResourceKind, t);
    const { requireArm, toDataPlaneError, tracked, assertValidId } = internals;
    const collectionTransport = resolveCollectionTransport(host);

    /**
     * Proxy path only: with a data-plane transport, refuse an existing new-database id or an existing collection id before
     * the proxy request (the proxy itself would create into an existing database). Without one, nothing is read (K4).
     */
    const assertAbsentBeforeProxy = async (input: CreateCollectionInput, signal?: AbortSignal): Promise<void> => {
        const dataPlane = host.transport.dataPlane;
        if (!dataPlane) {
            return;
        }
        const databaseId = input.database.id;
        const values = { databaseId, containerId: input.collectionId };
        try {
            if (input.database.isNew) {
                if ((await dataPlane.listDatabases(signal)).some((database) => database.id === databaseId)) {
                    throw new ResourceOperationError('AlreadyExists', t('operations.databaseAlreadyExists', values));
                }
            } else if (
                (await dataPlane.listContainers(databaseId, signal)).some(
                    (collection) => collection.id === input.collectionId,
                )
            ) {
                throw new ResourceOperationError('AlreadyExists', t('operations.containerAlreadyExists', values));
            }
        } catch (error) {
            if (signal?.aborted) {
                throw new ResourceOperationError('Aborted', 'The operation was aborted.');
            }
            throw toDataPlaneError(error, t('operations.containerAlreadyExists', values));
        }
    };

    /** No timeout unless the host sets `proxyTimeoutMs` (Data Explorer's proxy call has none, K8). */
    const callProxy = async (
        proxy: MongoProxyTransport,
        request: Omit<MongoProxyCreateCollectionRequest, 'signal'>,
        signal?: AbortSignal,
    ): Promise<void> => {
        if (signal?.aborted) {
            throw new ResourceOperationError('Aborted', 'The operation was aborted.');
        }
        const timeoutMs = host.transport.proxyTimeoutMs;
        const controller = new AbortController();
        let timedOut = false;
        const timer =
            timeoutMs === undefined
                ? undefined
                : setTimeout(() => {
                      timedOut = true;
                      controller.abort();
                  }, timeoutMs);
        const onAbort = () => controller.abort();
        signal?.addEventListener('abort', onAbort, { once: true });
        try {
            await proxy.createCollection({ ...request, signal: controller.signal });
        } catch (error) {
            if (signal?.aborted) {
                throw new ResourceOperationError('Aborted', 'The operation was aborted.');
            }
            if (timedOut) {
                throw new ResourceOperationError(
                    'OperationTimedOut',
                    t('operations.proxyTimedOut', { resource: t('panel.containerLabel').toLocaleLowerCase() }),
                );
            }
            if (error instanceof ResourceOperationError) {
                throw error;
            }
            throw new ResourceOperationError('ProxyRequestFailed', getErrorMessage(error), {
                status: getStatus(error),
                cause: error,
            });
        } finally {
            if (timer !== undefined) {
                clearTimeout(timer);
            }
            signal?.removeEventListener('abort', onAbort);
        }
    };

    const createCollection = async (input: CreateCollectionInput, signal?: AbortSignal): Promise<CreatedEvent> => {
        const databaseId = input.database.id;
        const collectionId = input.collectionId;
        const values = { databaseId, containerId: collectionId };
        // Mongo meaning: the shard-key property name as typed, not a `/` path; omitted for an unsharded collection.
        const shardKeyPaths: Pick<CreatedEvent, 'partitionKeyPaths'> = input.shardKey
            ? { partitionKeyPaths: [input.shardKey] }
            : {};
        const progress = createOperationProgress(host.notifications, t('operations.creatingContainer', values));
        try {
            const event = await tracked(
                'CreateContainer',
                {
                    transport: collectionTransport,
                    newDatabase: input.database.isNew,
                    throughputMode: input.throughput?.mode ?? 'none',
                    sharded: !!input.shardKey,
                    sharedThroughput: input.hasSharedThroughput,
                    wildcardIndex: input.wildcardIndex,
                    analyticalStore: !!input.analyticalStorageTtl,
                },
                async (): Promise<CreatedEvent> => {
                    assertValidId(databaseId);
                    assertValidId(collectionId);
                    let databaseCreated = false;
                    if (collectionTransport === 'proxy') {
                        const proxy = host.transport.mongoProxy;
                        if (!proxy) {
                            throw new ResourceOperationError('ProxyNotConfigured', t('operations.proxyNotConfigured'));
                        }
                        await assertAbsentBeforeProxy(input, signal);
                        progress.open();
                        await callProxy(proxy, buildMongoProxyCreateCollectionRequest(input), signal);
                        return {
                            databaseId,
                            containerId: collectionId,
                            databaseCreated: input.database.isNew,
                            containerCreated: true,
                            ...shardKeyPaths,
                        };
                    }
                    try {
                        const { arm, account } = requireArm();
                        if (input.database.isNew) {
                            const databasePath = mongoDatabasePath(account, databaseId);
                            if (await arm.get(databasePath, signal)) {
                                throw new ResourceOperationError(
                                    'AlreadyExists',
                                    t('operations.databaseAlreadyExists', values),
                                );
                            }
                            progress.open();
                            await arm.put(databasePath, buildArmCreateDatabaseBody({ databaseId }), signal);
                            databaseCreated = true;
                        } else if (await arm.get(mongoCollectionPath(account, databaseId, collectionId), signal)) {
                            throw new ResourceOperationError(
                                'AlreadyExists',
                                t('operations.containerAlreadyExists', values),
                            );
                        }
                        progress.open();
                        await arm.put(
                            mongoCollectionPath(account, databaseId, collectionId),
                            buildArmCreateCollectionBody(input),
                            signal,
                        );
                    } catch (error) {
                        const typed =
                            error instanceof ResourceOperationError
                                ? error
                                : new ResourceOperationError('ArmRequestFailed', getErrorMessage(error), {
                                      cause: error,
                                  });
                        throw databaseCreated ? typed.withPartial({ databaseCreated: true, databaseId }) : typed;
                    }
                    return {
                        databaseId,
                        containerId: collectionId,
                        databaseCreated,
                        containerCreated: true,
                        ...shardKeyPaths,
                    };
                },
            );
            progress.complete();
            host.notifications?.info(t('operations.createdContainer', values));
            return event;
        } catch (error) {
            progress.fail(t('operations.createContainerError', values), error);
            throw error;
        }
    };

    return { ...service, collectionTransport, createCollection };
};

export { resolveTransport };
