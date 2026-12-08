/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../core/index.js';

/**
 * Controlled shared database (`/nosql`) or keyspace (`/cassandra`) throughput; omitted values leave throughput at
 * container (table) scope.
 */
export interface SharedDatabaseThroughputOptions {
    value: ThroughputSetting | undefined;
    onChange(value: ThroughputSetting | undefined): void;
    /** Disables all throughput controls (for example during host capability discovery). */
    disabled?: boolean;
    /** Defaults to true; false disables the autoscale option without changing the controlled value. */
    autoscaleAvailable?: boolean;
    /** Already translated host validation error, shown without running package validation. */
    errorMessage?: string;
    /** Optional host-provided bounds for the current mode; submission validation remains host-owned. */
    minRu?: number;
    maxRu?: number;
    /** Localized checkbox label; defaults to the package's English shared-throughput label. */
    label?: string;
}
