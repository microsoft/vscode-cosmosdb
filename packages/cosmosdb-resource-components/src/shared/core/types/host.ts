/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AccountCoordinates, type AccountSnapshot } from './account.js';

/** Mirrors Data Explorer's `AuthType`. Only used by `transport.mode: "auto"` routing. */
export type HostAuthType = 'AAD' | 'MasterKey' | 'ConnectionString' | 'ResourceToken' | 'EncryptedToken';

/**
 * What every entry needs from its host. Each entry's `HostContext` extends it with its own `strings` overrides (and,
 * for `/cassandra` and `/mongo`, its transport options).
 */
export interface HostContextBase {
    /** Required for every ARM call (account GET, lists, throughput reads, creates). */
    account?: AccountCoordinates;
    /**
     * Supplied by hosts that already hold the account; otherwise read with {@link readAccountSnapshot} or, without it,
     * an ARM GET on the account.
     */
    accountSnapshot?: AccountSnapshot;
    /**
     * Reads the account when no {@link accountSnapshot} is supplied, for hosts without ARM access (e.g. Data Explorer
     * account-key sessions that read account facts over the data plane). Called at most once per service until it
     * succeeds; the result must describe this entry's API kind. Ignored when `accountSnapshot` is set.
     */
    readAccountSnapshot?: () => Promise<AccountSnapshot>;
    arm?: {
        /** Defaults to `https://management.azure.com`. */
        endpoint?: string;
        /** Defaults to {@link DEFAULT_ARM_API_VERSION}. */
        apiVersion?: string;
    };
    environment?: {
        /** Portal environment / server id used for pricing (`"mooncake"` selects RMB pricing). */
        portalEnv?: string;
        /** Data Explorer connected to the Cosmos DB emulator (hides analytical store, as Explorer does). */
        isEmulator?: boolean;
    };
    featureFlags?: Partial<{
        partitionKeyDefault: boolean;
        partitionKeyDefault2: boolean;
        ttl90Days: boolean;
        enableSDKoperations: boolean;
        /** Data Explorer flag: shows the Mongo Sharding choice on accounts without `EnableMongo` (3.2). */
        enableFixedCollectionWithSharedThroughput: boolean;
    }>;
    authType?: HostAuthType;
    transport: TransportOptions;
    /**
     * Optional when `transport.httpClient` is supplied: that client then authorizes ARM requests itself and the
     * package sends no `Authorization` header.
     */
    credentials?: CredentialProvider;
    telemetry?: TelemetrySink;
    notifications?: NotificationSink;
}

export interface CredentialProvider {
    /**
     * Returns the complete `Authorization` header value (e.g. `"Bearer eyJ..."`). Called for every ARM request,
     * including long-running-operation polls, so hosts can refresh tokens; the package never caches it. Not needed
     * when `transport.httpClient` is supplied and authorizes requests itself; the package then omits `Authorization`.
     */
    getArmAuthorizationHeader?(): Promise<string>;
}

/**
 * How the host's Cosmos client signs data-plane requests. The service refuses data-plane writes for `aad`
 * (Entra ID tokens cannot perform management operations).
 */
export type DataPlaneCredentialKind = 'key' | 'resourceToken' | 'tokenProvider' | 'aad';

export type TransportMode = 'arm' | 'dataPlane' | 'auto';

export interface TransportOptions {
    /**
     * - `arm`: control plane only (Portal).
     * - `dataPlane`: Cosmos SDK only.
     * - `auto`: Data Explorer's rule — ARM when `authType === "AAD"` and `enableSDKoperations` is off, else data plane.
     */
    mode: TransportMode;
    httpClient?: ArmHttpClient;
    dataPlane?: DataPlaneTransport;
    /** Per-request ARM timeout. Defaults to 5000 ms (Data Explorer parity). */
    armTimeoutMs?: number;
    lro?: LroOptions;
}

export interface LroOptions {
    /** Delay before the first poll when the service sends no `Retry-After`. Default 1000 ms. */
    initialDelayMs?: number;
    /** Upper bound for the exponential backoff between polls. Default 10000 ms. */
    maxDelayMs?: number;
    /** Give up after this long. Default 600000 ms (10 minutes). */
    timeoutMs?: number;
}

export interface ArmHttpRequest {
    method: 'GET' | 'PUT' | 'POST' | 'DELETE';
    url: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
}

export interface ArmHttpResponse {
    status: number;
    /** Header names are lower-case. */
    headers: Record<string, string>;
    text(): Promise<string>;
}

export interface ArmHttpClient {
    send(request: ArmHttpRequest): Promise<ArmHttpResponse>;
}

/** Raw offer as returned by the Cosmos SDK (`offers.readAll()`). */
export interface SdkOfferDefinition {
    id: string;
    /** Self link of the database or container that owns the offer. */
    resource?: string;
    offerResourceId?: string;
    content?: {
        offerThroughput?: number;
        offerAutopilotSettings?: { maxThroughput?: number };
        collectionThroughputInfo?: { minimumRUForCollection?: number };
    };
}

export interface SdkResourceRef {
    id: string;
    /** `_self` link; used to match offers. */
    selfLink?: string;
    /** `_rid`; used to match offers. */
    rid?: string;
}

export interface SdkContainerRef extends SdkResourceRef {
    partitionKey?: { paths: string[]; kind: string; version?: number };
}

export interface SdkDatabaseRequest {
    id: string;
    throughput?: number;
    maxThroughput?: number;
}

export interface SdkContainerRequest {
    id: string;
    partitionKey?: unknown;
    indexingPolicy?: unknown;
    uniqueKeyPolicy?: unknown;
    analyticalStorageTtl?: number;
    vectorEmbeddingPolicy?: unknown;
    fullTextPolicy?: unknown;
    throughput?: number;
    maxThroughput?: number;
}

/**
 * Data-plane operations needed by the workflows. Implemented by the `explorer` entry on top of `@azure/cosmos`;
 * core only depends on this interface so the Portal build never resolves the SDK.
 */
export interface DataPlaneTransport {
    readonly credentialKind: DataPlaneCredentialKind;
    listDatabases(signal?: AbortSignal): Promise<SdkResourceRef[]>;
    listContainers(databaseId: string, signal?: AbortSignal): Promise<SdkContainerRef[]>;
    /** Must resolve to `[]` for serverless accounts ("Reading or replacing offers is not supported..."). */
    listOffers(signal?: AbortSignal): Promise<SdkOfferDefinition[]>;
    /** `databases.create`; must reject with an error carrying `code === 409` when the database exists. */
    createDatabase(body: SdkDatabaseRequest, signal?: AbortSignal): Promise<void>;
    /**
     * `databases.createIfNotExists` followed by `containers.create`. With `createDatabase: false` (the form picked an
     * existing database) the database is not created, so a database deleted since the form loaded fails the call.
     */
    createContainer(
        databaseBody: SdkDatabaseRequest,
        containerBody: SdkContainerRequest,
        signal?: AbortSignal,
        createDatabase?: boolean,
    ): Promise<{ databaseCreated: boolean }>;
    /** `database(id).delete()`; must reject with an error carrying `code === 404` when the database does not exist. */
    deleteDatabase(databaseId: string, signal?: AbortSignal): Promise<void>;
    /** `database(id).container(id).delete()`; same 404 contract as {@link deleteDatabase}. */
    deleteContainer(databaseId: string, containerId: string, signal?: AbortSignal): Promise<void>;
}

export type TelemetryPhase = 'open' | 'start' | 'success' | 'failure';

export interface TelemetryEvent {
    name: TelemetryEventName;
    phase: TelemetryPhase;
    durationMs?: number;
    /** Never contains resource names, keys or tokens. */
    properties?: Record<string, string | number | boolean | undefined>;
    /** `message` is the error category (a `ResourceErrorCode`), never the service text, which can name resources. */
    error?: { code?: string; status?: number; message: string };
}

export type TelemetryEventName =
    | 'ReadAccount'
    | 'ReadDatabases'
    | 'ReadContainers'
    | 'ReadOffers'
    | 'CreateDatabase'
    | 'CreateContainer'
    | 'DeleteDatabase'
    | 'DeleteContainer';

export interface TelemetrySink {
    track(event: TelemetryEvent): void;
}

export interface ProgressHandle {
    complete(message?: string): void;
    fail(message: string, error?: unknown): void;
}

export interface NotificationSink {
    progress(message: string): ProgressHandle;
    info(message: string): void;
    error(message: string, error?: unknown): void;
}

export interface CreatedEvent {
    databaseId: string;
    containerId?: string;
    databaseCreated: boolean;
    containerCreated: boolean;
    /** The created container's partition key paths (container creates only). */
    partitionKeyPaths?: string[];
}

export type DeleteTarget =
    | { kind: 'database'; databaseId: string }
    | { kind: 'container'; databaseId: string; containerId: string };

export interface DeleteResult {
    kind: DeleteTarget['kind'];
    databaseId: string;
    containerId?: string;
    /** The DELETE found nothing to delete (404 Not Found); reported as success. */
    alreadyDeleted: boolean;
}

export interface DeletedEvent extends DeleteResult {
    /**
     * The text typed in the feedback box. Set only when the box was shown (last non-empty database, or last container
     * in a non-shared database) and the resource was really deleted; may be `""`. Never sent to the telemetry sink.
     */
    feedback?: string;
}
