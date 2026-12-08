/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type HostContextBase, type TransportOptions } from '../../../shared/core/types/host.js';
import { type Offer } from '../../../shared/core/types/resources.js';
import { type StringOverrides } from '../strings/index.js';

export interface TablesTransportOptions extends TransportOptions {
    /**
     * Where reads go: the table list, the `TablesDB` offer (shared-throughput detection), the throughput-cap total, the
     * duplicate check before an ARM create and the delete feedback rule. Omitted: the same transport as the writes.
     * Data Explorer sets `"dataPlane"` (its Tables reads never use ARM, T4); the Portal omits it (ARM only).
     */
    reads?: 'arm' | 'dataPlane';
}

/** Optional hints for hosts whose reads go to ARM, where no `TablesDB` resource exists (T13). */
export interface TablesDbHints {
    /**
     * The `TablesDB` database-level offer. Resolve `undefined` when `TablesDB` has no shared throughput. Without this
     * hook an ARM reader cannot see a shared offer and treats `TablesDB` as not shared.
     */
    readOffer?(signal?: AbortSignal): Promise<Offer | undefined>;
}

/**
 * What the `/tables` workflows need from their host. There is no proxy: creates and deletes go to ARM, or to the
 * host's Cosmos DB client through `transport.dataPlane` (Data Explorer's connection-string sessions and
 * `enableSDKoperations`).
 */
export interface HostContext extends HostContextBase {
    transport: TablesTransportOptions;
    tablesDb?: TablesDbHints;
    /** English overrides, e.g. the host's localized strings. */
    strings?: StringOverrides;
}
