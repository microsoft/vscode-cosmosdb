/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type HostContextBase, type TransportOptions } from '../../../shared/core/types/host.js';
import { type StringOverrides } from '../strings/index.js';

/**
 * The semantic part of Data Explorer's Mongo proxy `createCollection` body (`createMongoCollectionWithProxy`). The host
 * adds `resourceUrl`, `resourceID: ""`, `resourceType: "colls"`, `subscriptionID`, `resourceGroup` and
 * `databaseAccountName`, and owns the URL, headers and tokens. Undefined fields are left out.
 */
export interface MongoProxyCreateCollectionRequest {
    databaseID: string;
    collectionID: string;
    /** The shard key as typed (trimmed; no `/` handling). Absent for an unsharded collection. */
    partitionKey?: string;
    isAutoscale: boolean;
    /** The collection goes into an existing shared-throughput database without dedicated throughput. */
    hasSharedThroughput: boolean;
    /** Autoscale max or manual RU/s. Absent with shared database throughput and on serverless accounts. */
    offerThroughput?: number;
    /** The database is new: the proxy creates it first. */
    createDatabase: boolean;
    isSharded: boolean;
    /** Not part of the body: aborted when the caller cancels, or when `proxyTimeoutMs` is set and expires. */
    signal?: AbortSignal;
}

/**
 * Creates a collection through Data Explorer's Mongo proxy (or any host-owned equivalent). Rejects with any error;
 * `status` and `message` are read when present. Data Explorer resolves a 403 after posting its `ForbiddenError`
 * message (kept for parity), so the package then reports success.
 */
export interface MongoProxyTransport {
    createCollection(request: MongoProxyCreateCollectionRequest): Promise<void>;
}

/** Thrown (or rejected) by a {@link MongoProxyTransport} for a failed request. */
export interface MongoProxyError {
    status?: number;
    message?: string;
}

export interface MongoTransportOptions extends TransportOptions {
    /**
     * Used for New Collection when the write transport is not ARM (Data Explorer's connection-string sessions and
     * `enableSDKoperations`). Never set by the Azure portal.
     */
    mongoProxy?: MongoProxyTransport;
    /** Timeout of the proxy request. Absent means no timeout (Data Explorer parity). */
    proxyTimeoutMs?: number;
}

/** What the `/mongo` workflows need from their host. */
export interface HostContext extends HostContextBase {
    transport: MongoTransportOptions;
    /** English overrides, e.g. the host's localized strings. */
    strings?: StringOverrides;
}
