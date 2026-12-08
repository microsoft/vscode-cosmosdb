/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type HostContextBase, type TransportOptions } from '../../../shared/core/types/host.js';
import { type StringOverrides } from '../strings/index.js';

/**
 * Runs one CQL DDL statement through Data Explorer's Cassandra proxy (or any host-owned equivalent). The host owns the
 * URL, headers, tokens and retries; the package only builds the statement.
 */
export interface CassandraProxyTransport {
    executeDdl(request: CassandraDdlRequest): Promise<void>;
}

export interface CassandraDdlRequest {
    statement: string;
    kind: 'createKeyspace' | 'createTable';
    /** Aborted when the package's timeout expires or the caller cancels. */
    signal?: AbortSignal;
}

/**
 * Thrown (or rejected) by a {@link CassandraProxyTransport} for a failed request. Any error is accepted; `status` and
 * `message` are read when present.
 */
export interface CassandraProxyError {
    status?: number;
    message?: string;
}

export interface CassandraTransportOptions extends TransportOptions {
    /**
     * When set, Add Table runs CQL through this transport (Data Explorer). When absent, it uses ARM with the table
     * schema parsed from the column definitions (Azure portal).
     */
    cassandraProxy?: CassandraProxyTransport;
    /** Timeout of each proxy request. Defaults to 60000 ms. */
    proxyTimeoutMs?: number;
}

/** What the `/cassandra` workflows need from their host. */
export interface HostContext extends HostContextBase {
    transport: CassandraTransportOptions;
    /** English overrides, e.g. the host's localized strings. */
    strings?: StringOverrides;
}
