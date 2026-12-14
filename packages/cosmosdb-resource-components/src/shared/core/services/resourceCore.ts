/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ArmClient } from '../arm/armClient.js';
import { createFetchHttpClient } from '../arm/httpClient.js';
import { accountPath, DEFAULT_ARM_API_VERSION, throughputSettingsPath } from '../arm/urls.js';
import { isServerlessAccount, type ArmDatabaseAccount } from '../logic/account.js';
import { isValidCosmosDbResourceId } from '../logic/ids.js';
import { sumOfferThroughput } from '../logic/throughput.js';
import { buildArmCreateDatabaseBody, buildSdkCreateDatabaseBody } from '../requests/builders.js';
import { type CoreTranslate } from '../strings/index.js';
import { type AccountCoordinates, type AccountSnapshot } from '../types/account.js';
import { ResourceOperationError, getErrorMessage } from '../types/errors.js';
import {
    type CreatedEvent,
    type DataPlaneTransport,
    type DeleteResult,
    type DeleteTarget,
    type HostContextBase,
    type SdkOfferDefinition,
    type TelemetryEvent,
    type TelemetryEventName,
} from '../types/host.js';
import { type CreateDatabaseInput, type DeleteContainerInput, type DeleteDatabaseInput } from '../types/inputs.js';
import { type ContainerInfo, type DatabaseInfo, type Offer, type PartitionKey } from '../types/resources.js';
import { createOperationProgress } from './operationProgress.js';

export type WriteTransport = 'arm' | 'dataPlane';

/** Routing rule. `auto` reproduces Data Explorer: ARM for AAD sessions unless `enableSDKoperations` is on. */
export const resolveTransport = (host: HostContextBase): WriteTransport => {
    switch (host.transport.mode) {
        case 'arm':
            return 'arm';
        case 'dataPlane':
            return 'dataPlane';
        case 'auto':
            return host.authType === 'AAD' && !host.featureFlags?.enableSDKoperations ? 'arm' : 'dataPlane';
    }
};

export interface ReadOptions {
    /** Also read throughput (offers). Skipped automatically for serverless accounts. */
    includeOffers?: boolean;
    signal?: AbortSignal;
}

/** Whether the host's transport and credentials can delete databases and containers at all. */
export type DeleteSupport =
    | { supported: true; transport: WriteTransport }
    | { supported: false; error: ResourceOperationError };

export interface DeleteFeedbackOptions {
    /** Databases the caller already listed; skips the first read. */
    knownDatabases?: DatabaseInfo[];
    signal?: AbortSignal;
}

/**
 * Reads, database (keyspace) create and deletes, shared by every entry. Each entry adds its own container (table)
 * create on top.
 */
export interface ResourceCoreService {
    readonly transport: WriteTransport;
    getAccount(signal?: AbortSignal): Promise<AccountSnapshot>;
    listDatabases(options?: ReadOptions): Promise<DatabaseInfo[]>;
    listContainers(databaseId: string, options?: ReadOptions): Promise<ContainerInfo[]>;
    /** Sum of every database and container offer (Data Explorer `loadAllOffers`), for throughput-cap checks. */
    getProvisionedThroughput(signal?: AbortSignal): Promise<number>;
    /**
     * Whether the account already has a database with throughput or any container (selects the free-tier banner text).
     * Stops reading as soon as one is found.
     */
    isFirstResourceCreated(databases: DatabaseInfo[], signal?: AbortSignal): Promise<boolean>;
    createDatabase(input: CreateDatabaseInput, signal?: AbortSignal): Promise<CreatedEvent>;
    /** No I/O. Unsupported when ARM is not configured, or when the data plane would sign with an Entra ID token. */
    checkDeleteSupport(): DeleteSupport;
    /** A 404 Not Found resolves with `alreadyDeleted: true`. */
    deleteDatabase(input: DeleteDatabaseInput, signal?: AbortSignal): Promise<DeleteResult>;
    /** A 404 Not Found resolves with `alreadyDeleted: true`. */
    deleteContainer(input: DeleteContainerInput, signal?: AbortSignal): Promise<DeleteResult>;
    /**
     * Data Explorer's rules for showing the delete feedback box, computed from fresh reads that stop as soon as the
     * answer is known:
     * - database: the account has exactly this one database, and it has a container or a database-level offer;
     * - container: the account has at least one database, at most one container across all databases, and the parent
     *   database has no offer (not shared).
     * Resolves `false` when any read fails; it never rejects.
     */
    getDeleteFeedbackEligibility(target: DeleteTarget, options?: DeleteFeedbackOptions): Promise<boolean>;
}

/** What differs between APIs: the account check and the ARM resource paths. */
export interface ResourceKind {
    /** Builds the snapshot from an ARM account GET; throws a typed error for another API kind. */
    toAccountSnapshot(account: ArmDatabaseAccount): AccountSnapshot;
    databasesPath(account: AccountCoordinates): string;
    databasePath(account: AccountCoordinates, databaseId: string): string;
    containersPath(account: AccountCoordinates, databaseId: string): string;
    containerPath(account: AccountCoordinates, databaseId: string, containerId: string): string;
}

/** Building blocks the entries use to implement their container (table) create. */
export interface ResourceCoreInternals {
    requireArm(): { arm: ArmClient; account: AccountCoordinates };
    requireDataPlaneForManagement(): DataPlaneTransport;
    toDataPlaneError(error: unknown, alreadyExistsMessage: string): ResourceOperationError;
    tracked<T>(
        name: TelemetryEventName,
        properties: TelemetryEvent['properties'],
        run: () => Promise<T>,
        successProperties?: (result: T) => TelemetryEvent['properties'],
    ): Promise<T>;
    /** Throws a `Validation` error unless the id passes Data Explorer's id rule. */
    assertValidId(id: string): void;
}

interface ArmListItem<TResource> {
    name?: string;
    properties?: { resource?: TResource };
}

export interface ArmThroughputSettings {
    name?: string;
    properties?: {
        resource?: {
            throughput?: number;
            autoscaleSettings?: { maxThroughput?: number };
            minimumThroughput?: number | string;
            offerReplacePending?: string;
        };
    };
}

const toNumber = (value: number | string | undefined): number | undefined =>
    typeof value === 'string' ? parseInt(value, 10) : value;

/** Data Explorer `readDatabaseOfferWithARM` / `readCollectionOfferWithARM` mapping. */
export const parseArmOffer = (settings: ArmThroughputSettings | undefined): Offer | undefined => {
    const resource = settings?.properties?.resource;
    if (!resource) {
        return undefined;
    }
    const maxThroughput = resource.autoscaleSettings?.maxThroughput;
    return {
        id: settings?.name ?? '',
        autoscaleMaxThroughput: maxThroughput || undefined,
        manualThroughput: maxThroughput ? undefined : resource.throughput,
        minimumThroughput: toNumber(resource.minimumThroughput),
        offerReplacePending: resource.offerReplacePending === 'true',
    };
};

/**
 * Data Explorer `parseSDKOfferResponse`, applied to offers from `offers.readAll()`. Autoscale is detected from
 * `offerAutopilotSettings.maxThroughput` alone because list results may omit `collectionThroughputInfo`.
 */
export const parseSdkOffer = (definition: SdkOfferDefinition): Offer | undefined => {
    const content = definition.content;
    if (!content) {
        return undefined;
    }
    const maxThroughput = content.offerAutopilotSettings?.maxThroughput;
    return {
        id: definition.id,
        autoscaleMaxThroughput: maxThroughput || undefined,
        manualThroughput: maxThroughput ? undefined : content.offerThroughput,
        minimumThroughput: content.collectionThroughputInfo?.minimumRUForCollection,
        offerReplacePending: false,
    };
};

const getStatusCode = (error: unknown): number | undefined => {
    if (!error || typeof error !== 'object') {
        return undefined;
    }
    const { code, statusCode } = error as { code?: unknown; statusCode?: unknown };
    const value = typeof code === 'number' ? code : typeof statusCode === 'number' ? statusCode : Number(code);
    return Number.isFinite(value) ? value : undefined;
};

const SERVERLESS_SHARED_THROUGHPUT_ERROR =
    'Shared throughput database creation is not supported for serverless accounts';

/** Databases whose containers are counted in parallel by `getDeleteFeedbackEligibility`. */
const FEEDBACK_COUNT_CHUNK = 5;

export interface ResourceCoreOptions {
    /**
     * Attempt data-plane creates and deletes with an Entra ID (`aad`) credential instead of refusing them up front, and
     * let the service answer. Off by default; only `/tables` turns it on, for parity with Data Explorer.
     */
    allowEntraDataPlaneManagement?: boolean;
}

export const createResourceCore = (
    host: HostContextBase,
    kind: ResourceKind,
    t: CoreTranslate,
    options: ResourceCoreOptions = {},
): { service: ResourceCoreService; internals: ResourceCoreInternals } => {
    const transport = resolveTransport(host);
    let armClient: ArmClient | undefined;
    let accountPromise: Promise<AccountSnapshot> | undefined;

    const requireAccountCoordinates = (): AccountCoordinates => {
        if (!host.account) {
            throw new ResourceOperationError('ArmNotConfigured', t('operations.armNotConfigured'));
        }
        return host.account;
    };

    const requireArm = (): { arm: ArmClient; account: AccountCoordinates } => {
        const account = requireAccountCoordinates();
        const getAuthorizationHeader = host.credentials?.getArmAuthorizationHeader;
        const hostHttpClient = host.transport.httpClient;
        // A host-supplied `httpClient` may authorize requests itself (tokens stay in the host); only the built-in
        // fetch client needs the credential callback.
        if (!getAuthorizationHeader && !hostHttpClient) {
            throw new ResourceOperationError('ArmNotConfigured', t('operations.armNotConfigured'));
        }
        armClient ??= new ArmClient({
            endpoint: host.arm?.endpoint,
            apiVersion: host.arm?.apiVersion || DEFAULT_ARM_API_VERSION,
            httpClient: hostHttpClient ?? createFetchHttpClient(),
            getAuthorizationHeader: getAuthorizationHeader ? () => getAuthorizationHeader() : undefined,
            timeoutMs: host.transport.armTimeoutMs,
            lro: host.transport.lro,
            translate: t,
        });
        return { arm: armClient, account };
    };

    const requireDataPlane = (): DataPlaneTransport => {
        if (!host.transport.dataPlane) {
            throw new ResourceOperationError('DataPlaneNotConfigured', t('operations.dataPlaneNotConfigured'));
        }
        return host.transport.dataPlane;
    };

    const requireDataPlaneForManagement = (
        unsupportedMessageKey:
            | 'operations.unsupportedAuthForManagement'
            | 'operations.unsupportedAuthForDelete' = 'operations.unsupportedAuthForManagement',
    ): DataPlaneTransport => {
        const dataPlane = requireDataPlane();
        if (dataPlane.credentialKind === 'aad' && !options.allowEntraDataPlaneManagement) {
            throw new ResourceOperationError('UnsupportedAuthForManagement', t(unsupportedMessageKey));
        }
        return dataPlane;
    };

    const toDataPlaneError = (error: unknown, alreadyExistsMessage: string): ResourceOperationError => {
        if (error instanceof ResourceOperationError) {
            return error;
        }
        const status = getStatusCode(error);
        if (status === 409) {
            return new ResourceOperationError('AlreadyExists', alreadyExistsMessage, { status, cause: error });
        }
        return new ResourceOperationError('DataPlaneRequestFailed', getErrorMessage(error), { status, cause: error });
    };

    const tracked = async <T>(
        name: TelemetryEventName,
        properties: TelemetryEvent['properties'],
        run: () => Promise<T>,
        successProperties?: (result: T) => TelemetryEvent['properties'],
    ): Promise<T> => {
        const started = Date.now();
        host.telemetry?.track({ name, phase: 'start', properties });
        try {
            const result = await run();
            host.telemetry?.track({
                name,
                phase: 'success',
                properties: successProperties ? { ...properties, ...successProperties(result) } : properties,
                durationMs: Date.now() - started,
            });
            return result;
        } catch (error) {
            const typed = error instanceof ResourceOperationError ? error : undefined;
            host.telemetry?.track({
                name,
                phase: 'failure',
                properties,
                durationMs: Date.now() - started,
                error: {
                    code: typed?.serviceCode ?? typed?.code,
                    status: typed?.status,
                    message: typed?.code ?? 'UnknownError',
                },
            });
            throw error;
        }
    };

    /** Lets one caller stop waiting on a shared promise without cancelling it for the other callers. */
    const awaitWithSignal = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
        if (!signal) {
            return promise;
        }
        if (signal.aborted) {
            return Promise.reject(new ResourceOperationError('Aborted', t('operations.aborted')));
        }
        return new Promise<T>((resolve, reject) => {
            const onAbort = () => reject(new ResourceOperationError('Aborted', t('operations.aborted')));
            signal.addEventListener('abort', onAbort, { once: true });
            promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
        });
    };

    const getAccount = (signal?: AbortSignal): Promise<AccountSnapshot> => {
        if (host.accountSnapshot) {
            return Promise.resolve(host.accountSnapshot);
        }
        // The read is shared by every caller, so it must not inherit one caller's signal: an aborted first caller
        // (e.g. a React StrictMode effect replay) would otherwise reject every later caller as "Aborted".
        const readAccountSnapshot = host.readAccountSnapshot;
        if (readAccountSnapshot) {
            accountPromise ??= tracked('ReadAccount', { transport: 'dataPlane' }, async () => {
                try {
                    return await readAccountSnapshot();
                } catch (error) {
                    if (error instanceof ResourceOperationError) {
                        throw error;
                    }
                    throw new ResourceOperationError('DataPlaneRequestFailed', getErrorMessage(error), {
                        status: getStatusCode(error),
                        cause: error,
                    });
                }
            }).catch((error) => {
                accountPromise = undefined;
                throw error;
            });
            return awaitWithSignal(accountPromise, signal);
        }
        accountPromise ??= tracked('ReadAccount', { transport: 'arm' }, async () => {
            const { arm, account } = requireArm();
            const result = await arm.get<ArmDatabaseAccount>(accountPath(account));
            if (!result) {
                throw new ResourceOperationError(
                    'ArmRequestFailed',
                    t('operations.accountNotFound', { accountName: account.accountName }),
                    { status: 404, serviceCode: 'NotFound' },
                );
            }
            return kind.toAccountSnapshot(result);
        }).catch((error) => {
            accountPromise = undefined;
            throw error;
        });
        return awaitWithSignal(accountPromise, signal);
    };

    const shouldReadOffers = async (options: ReadOptions | undefined): Promise<boolean> =>
        !!options?.includeOffers && !isServerlessAccount(await getAccount(options.signal));

    const readArmOffer = async (resourcePath: string, signal?: AbortSignal): Promise<Offer | undefined> => {
        const { arm } = requireArm();
        try {
            return parseArmOffer(await arm.get<ArmThroughputSettings>(throughputSettingsPath(resourcePath), signal));
        } catch (error) {
            if (error instanceof ResourceOperationError && error.serviceCode === 'NotFound') {
                return undefined;
            }
            throw error;
        }
    };

    const matchSdkOffer = (
        offers: SdkOfferDefinition[],
        ref: { selfLink?: string; rid?: string },
    ): Offer | undefined => {
        const match = offers.find(
            (offer) =>
                (ref.selfLink && offer.resource === ref.selfLink) || (ref.rid && offer.offerResourceId === ref.rid),
        );
        return match ? parseSdkOffer(match) : undefined;
    };

    const listDatabases = (options?: ReadOptions): Promise<DatabaseInfo[]> =>
        tracked('ReadDatabases', { transport, includeOffers: !!options?.includeOffers }, async () => {
            const signal = options?.signal;
            const includeOffers = await shouldReadOffers(options);
            if (transport === 'arm') {
                const { arm, account } = requireArm();
                const items = await arm.list<ArmListItem<{ id: string }>>(kind.databasesPath(account), signal);
                const ids = items.map((item) => item.properties?.resource?.id ?? item.name ?? '');
                return Promise.all(
                    ids.map(async (id) => ({
                        id,
                        offer: includeOffers ? await readArmOffer(kind.databasePath(account, id), signal) : undefined,
                    })),
                );
            }
            const dataPlane = requireDataPlane();
            const [databases, offers] = await Promise.all([
                dataPlane.listDatabases(signal),
                includeOffers ? dataPlane.listOffers(signal) : Promise.resolve([]),
            ]);
            return databases.map((database) => ({
                id: database.id,
                offer: includeOffers ? matchSdkOffer(offers, database) : undefined,
            }));
        });

    const listContainers = (databaseId: string, options?: ReadOptions): Promise<ContainerInfo[]> =>
        tracked('ReadContainers', { transport, includeOffers: !!options?.includeOffers }, async () => {
            const signal = options?.signal;
            const includeOffers = await shouldReadOffers(options);
            if (transport === 'arm') {
                const { arm, account } = requireArm();
                const items = await arm.list<ArmListItem<{ id: string; partitionKey?: PartitionKey }>>(
                    kind.containersPath(account, databaseId),
                    signal,
                );
                return Promise.all(
                    items.map(async (item) => {
                        const id = item.properties?.resource?.id ?? item.name ?? '';
                        return {
                            id,
                            databaseId,
                            partitionKey: item.properties?.resource?.partitionKey,
                            offer: includeOffers
                                ? await readArmOffer(kind.containerPath(account, databaseId, id), signal)
                                : undefined,
                        };
                    }),
                );
            }
            const dataPlane = requireDataPlane();
            const [containers, offers] = await Promise.all([
                dataPlane.listContainers(databaseId, signal),
                includeOffers ? dataPlane.listOffers(signal) : Promise.resolve([]),
            ]);
            return containers.map((container) => ({
                id: container.id,
                databaseId,
                partitionKey: container.partitionKey as PartitionKey | undefined,
                offer: includeOffers ? matchSdkOffer(offers, container) : undefined,
            }));
        });

    const getProvisionedThroughput = (signal?: AbortSignal): Promise<number> =>
        tracked('ReadOffers', { transport }, async () => {
            const databases = await listDatabases({ includeOffers: true, signal });
            const containerLists = await Promise.all(
                databases.map((database) => listContainers(database.id, { includeOffers: true, signal })),
            );
            return sumOfferThroughput([
                ...databases.map((database) => database.offer),
                ...containerLists.flat().map((container) => container.offer),
            ]);
        });

    const isFirstResourceCreated = async (databases: DatabaseInfo[], signal?: AbortSignal): Promise<boolean> => {
        if (databases.some((database) => database.offer)) {
            return true;
        }
        for (const database of databases) {
            if ((await listContainers(database.id, { signal })).length > 0) {
                return true;
            }
        }
        return false;
    };

    const assertValidId = (id: string): void => {
        if (!isValidCosmosDbResourceId(id)) {
            throw new ResourceOperationError('Validation', t('validation.idInvalid'), {
                validationErrors: [t('validation.idInvalid')],
            });
        }
    };

    const createDatabase = async (input: CreateDatabaseInput, signal?: AbortSignal): Promise<CreatedEvent> => {
        const values = { databaseId: input.databaseId };
        const progress = createOperationProgress(host.notifications, t('operations.creatingDatabase', values));
        try {
            const event = await tracked(
                'CreateDatabase',
                { transport, throughputMode: input.throughput?.mode ?? 'none' },
                async (): Promise<CreatedEvent> => {
                    assertValidId(input.databaseId);
                    if (transport === 'arm') {
                        const { arm, account } = requireArm();
                        const path = kind.databasePath(account, input.databaseId);
                        if (await arm.get(path, signal)) {
                            throw new ResourceOperationError(
                                'AlreadyExists',
                                t('operations.databaseAlreadyExists', values),
                            );
                        }
                        progress.open();
                        await arm.put(path, buildArmCreateDatabaseBody(input), signal);
                    } else {
                        const dataPlane = requireDataPlaneForManagement();
                        const body = buildSdkCreateDatabaseBody(input);
                        progress.open();
                        try {
                            await dataPlane.createDatabase(body, signal);
                        } catch (error) {
                            if (!getErrorMessage(error).includes(SERVERLESS_SHARED_THROUGHPUT_ERROR)) {
                                throw toDataPlaneError(error, t('operations.databaseAlreadyExists', values));
                            }
                            try {
                                await dataPlane.createDatabase({ id: body.id }, signal);
                            } catch (retryError) {
                                throw toDataPlaneError(retryError, t('operations.databaseAlreadyExists', values));
                            }
                        }
                    }
                    return { databaseId: input.databaseId, databaseCreated: true, containerCreated: false };
                },
            );
            progress.complete();
            host.notifications?.info(t('operations.createdDatabase', values));
            return event;
        } catch (error) {
            progress.fail(t('operations.createDatabaseError', values), error);
            throw error;
        }
    };

    const deleteResourceLabel = (target: DeleteTarget): string =>
        (target.kind === 'database' ? t('panel.databaseLabel') : t('panel.containerLabel')).toLowerCase();

    /** 404 means the resource is gone (decision D9). On ARM only `NotFound` (or no code) counts, so a wrong resource
     * group or account (`ResourceGroupNotFound`, `ResourceNotFound`, ...) is still reported as an error. */
    const isAlreadyDeleted = (error: unknown): boolean => {
        if (error instanceof ResourceOperationError) {
            return (
                error.code === 'ArmRequestFailed' &&
                error.status === 404 &&
                (!error.serviceCode || error.serviceCode === 'NotFound')
            );
        }
        return getStatusCode(error) === 404;
    };

    const toDeleteError = (error: unknown, target: DeleteTarget): ResourceOperationError => {
        const resource = deleteResourceLabel(target);
        if (error instanceof ResourceOperationError) {
            const details = { status: error.status, serviceCode: error.serviceCode, cause: error };
            if (error.code === 'ArmRequestFailed' && error.status === 403) {
                return new ResourceOperationError(
                    'ArmRequestFailed',
                    t('operations.deleteForbiddenArm', { resource, error: error.message }),
                    details,
                );
            }
            if (error.code === 'OperationStatusUnavailable') {
                return new ResourceOperationError(
                    'OperationStatusUnavailable',
                    t('operations.deleteOperationStatusUnavailable'),
                    details,
                );
            }
            if (error.code === 'OperationTimedOut') {
                return new ResourceOperationError(
                    'OperationTimedOut',
                    t('operations.deleteOperationTimedOut'),
                    details,
                );
            }
            return error;
        }
        const status = getStatusCode(error);
        const message =
            status === 403
                ? t('operations.deleteForbiddenDataPlane', { resource, error: getErrorMessage(error) })
                : getErrorMessage(error);
        return new ResourceOperationError('DataPlaneRequestFailed', message, { status, cause: error });
    };

    const checkDeleteSupport = (): DeleteSupport => {
        try {
            if (transport === 'arm') {
                requireArm();
            } else {
                requireDataPlaneForManagement('operations.unsupportedAuthForDelete');
            }
            return { supported: true, transport };
        } catch (error) {
            return {
                supported: false,
                error:
                    error instanceof ResourceOperationError
                        ? error
                        : new ResourceOperationError('ArmNotConfigured', getErrorMessage(error), { cause: error }),
            };
        }
    };

    const deleteResource = async (target: DeleteTarget, signal?: AbortSignal): Promise<DeleteResult> => {
        const isDatabase = target.kind === 'database';
        const containerId = target.kind === 'container' ? target.containerId : undefined;
        if (!target.databaseId || (!isDatabase && !containerId)) {
            const message = t('operations.deleteTargetRequired', { resource: deleteResourceLabel(target) });
            throw new ResourceOperationError('Validation', message, { validationErrors: [message] });
        }
        const values = { databaseId: target.databaseId, containerId };
        const progress = host.notifications?.progress(
            t(isDatabase ? 'operations.deletingDatabase' : 'operations.deletingContainer', values),
        );
        try {
            const result = await tracked(
                isDatabase ? 'DeleteDatabase' : 'DeleteContainer',
                { transport },
                async (): Promise<DeleteResult> => {
                    let alreadyDeleted = false;
                    try {
                        if (transport === 'arm') {
                            const { arm, account } = requireArm();
                            await arm.delete(
                                containerId === undefined
                                    ? kind.databasePath(account, target.databaseId)
                                    : kind.containerPath(account, target.databaseId, containerId),
                                signal,
                            );
                        } else {
                            const dataPlane = requireDataPlaneForManagement('operations.unsupportedAuthForDelete');
                            await (containerId === undefined
                                ? dataPlane.deleteDatabase(target.databaseId, signal)
                                : dataPlane.deleteContainer(target.databaseId, containerId, signal));
                        }
                    } catch (error) {
                        if (!isAlreadyDeleted(error)) {
                            throw toDeleteError(error, target);
                        }
                        alreadyDeleted = true;
                    }
                    return containerId === undefined
                        ? { kind: 'database', databaseId: target.databaseId, alreadyDeleted }
                        : { kind: 'container', databaseId: target.databaseId, containerId, alreadyDeleted };
                },
                (result) => ({ alreadyDeleted: result.alreadyDeleted }),
            );
            progress?.complete();
            host.notifications?.info(
                t(
                    isDatabase
                        ? result.alreadyDeleted
                            ? 'operations.databaseAlreadyDeleted'
                            : 'operations.deletedDatabase'
                        : result.alreadyDeleted
                          ? 'operations.containerAlreadyDeleted'
                          : 'operations.deletedContainer',
                    values,
                ),
            );
            return result;
        } catch (error) {
            progress?.fail(
                t(isDatabase ? 'operations.deleteDatabaseError' : 'operations.deleteContainerError', {
                    ...values,
                    error: getErrorMessage(error),
                }),
                error,
            );
            throw error;
        }
    };

    const readDatabaseOfferForFeedback = async (
        databaseId: string,
        signal?: AbortSignal,
    ): Promise<Offer | undefined> => {
        if (isServerlessAccount(await getAccount(signal))) {
            return undefined;
        }
        return tracked('ReadOffers', { transport, purpose: 'deleteFeedback' }, async () => {
            if (transport === 'arm') {
                const { account } = requireArm();
                return readArmOffer(kind.databasePath(account, databaseId), signal);
            }
            const dataPlane = requireDataPlane();
            const [databases, offers] = await Promise.all([
                dataPlane.listDatabases(signal),
                dataPlane.listOffers(signal),
            ]);
            const database = databases.find((candidate) => candidate.id === databaseId);
            return database ? matchSdkOffer(offers, database) : undefined;
        });
    };

    const getDeleteFeedbackEligibility = async (
        target: DeleteTarget,
        options: DeleteFeedbackOptions = {},
    ): Promise<boolean> => {
        const { signal } = options;
        const countContainers = async (databaseId: string): Promise<number> =>
            (await listContainers(databaseId, { signal })).length;
        try {
            const databases = options.knownDatabases ?? (await listDatabases({ signal }));
            if (target.kind === 'database') {
                if (databases.length !== 1 || databases[0].id !== target.databaseId) {
                    return false;
                }
                return (
                    (await countContainers(target.databaseId)) > 0 ||
                    !!(await readDatabaseOfferForFeedback(target.databaseId, signal))
                );
            }
            if (databases.length === 0) {
                return false;
            }
            let total = await countContainers(target.databaseId);
            const others = databases.filter((database) => database.id !== target.databaseId);
            for (let index = 0; total <= 1 && index < others.length; index += FEEDBACK_COUNT_CHUNK) {
                const counts = await Promise.all(
                    others.slice(index, index + FEEDBACK_COUNT_CHUNK).map((database) => countContainers(database.id)),
                );
                total += counts.reduce((sum, count) => sum + count, 0);
            }
            return total <= 1 && !(await readDatabaseOfferForFeedback(target.databaseId, signal));
        } catch {
            return false;
        }
    };

    return {
        service: {
            transport,
            getAccount,
            listDatabases,
            listContainers,
            getProvisionedThroughput,
            isFirstResourceCreated,
            createDatabase,
            checkDeleteSupport,
            deleteDatabase: (input, signal) =>
                deleteResource({ kind: 'database', databaseId: input.databaseId }, signal),
            deleteContainer: (input, signal) =>
                deleteResource(
                    { kind: 'container', databaseId: input.databaseId, containerId: input.containerId },
                    signal,
                ),
            getDeleteFeedbackEligibility,
        },
        internals: {
            requireArm,
            requireDataPlaneForManagement: () => requireDataPlaneForManagement(),
            toDataPlaneError,
            tracked,
            assertValidId,
        },
    };
};
