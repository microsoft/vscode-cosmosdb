/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AccountSnapshot, type ApiKind, type WorkloadType } from '../types/account.js';
import { AnalyticalStorageTtl, AutoPilot, CapabilityNames, WORKLOAD_TYPE_TAG } from './constants.js';

/** Minimal shape of the ARM `Microsoft.DocumentDB/databaseAccounts` GET response consumed here. */
export interface ArmDatabaseAccount {
    name?: string;
    kind?: string;
    tags?: Record<string, string>;
    properties?: {
        documentEndpoint?: string;
        capabilities?: Array<{ name: string }>;
        capacityMode?: string;
        enableFreeTier?: boolean;
        capacity?: { totalThroughputLimit?: number };
        locations?: unknown[];
        readLocations?: unknown[];
        enableMultipleWriteLocations?: boolean;
        enableAnalyticalStorage?: boolean;
        disableLocalAuth?: boolean;
    };
}

const toWorkloadType = (value: string | undefined): WorkloadType =>
    value === 'Learning' || value === 'Development/Testing' || value === 'Production' ? value : 'None';

/** Maps the ARM account to the snapshot the workflows use. Callers check the API kind first. */
export const buildAccountSnapshot = (account: ArmDatabaseAccount, apiKind: ApiKind): AccountSnapshot => {
    const properties = account.properties ?? {};
    return {
        apiKind,
        documentEndpoint: properties.documentEndpoint,
        capabilities: (properties.capabilities ?? []).map(({ name }) => name),
        capacityMode:
            properties.capacityMode === 'Serverless'
                ? 'Serverless'
                : properties.capacityMode
                  ? 'Provisioned'
                  : undefined,
        enableFreeTier: !!properties.enableFreeTier,
        totalThroughputLimit: properties.capacity?.totalThroughputLimit,
        locationCount: properties.locations?.length || 1,
        readLocationCount: properties.readLocations?.length || 1,
        enableMultipleWriteLocations: !!properties.enableMultipleWriteLocations,
        enableAnalyticalStorage: !!properties.enableAnalyticalStorage,
        disableLocalAuth: !!properties.disableLocalAuth,
        workloadType: toWorkloadType(account.tags?.[WORKLOAD_TYPE_TAG]),
    };
};

export const hasCapability = (account: AccountSnapshot, capability: string): boolean =>
    account.capabilities.includes(capability);

export const isServerlessAccount = (account: AccountSnapshot): boolean =>
    account.capacityMode === 'Serverless' || hasCapability(account, CapabilityNames.EnableServerless);

export const hasThroughputCap = (account: AccountSnapshot): boolean =>
    !!account.totalThroughputLimit && account.totalThroughputLimit !== -1;

/** Data Explorer `isSynapseLinkEnabled`: analytical store can be used on this account. */
export const isSynapseLinkEnabled = (account: AccountSnapshot): boolean =>
    account.enableAnalyticalStorage || hasCapability(account, CapabilityNames.EnableStorageAnalytics);

/**
 * Data Explorer `AddCollectionPanel.getAnalyticalStorageTtl`: `undefined` when the analytical store choice is not shown,
 * else `-1` (or 90 days with `ttl90Days`) when enabled and `0` when disabled.
 */
export const resolveAnalyticalStorageTtl = (args: {
    show: boolean;
    enabled: boolean;
    ttl90Days?: boolean;
}): number | undefined => {
    if (!args.show) {
        return undefined;
    }
    if (!args.enabled) {
        return AnalyticalStorageTtl.Disabled;
    }
    return args.ttl90Days ? AnalyticalStorageTtl.Days90 : AnalyticalStorageTtl.Infinite;
};

/** Data Explorer `ThroughputInput` default autoscale max (Fabric Native's 5K default is out of scope). */
export const getDefaultAutoscaleThroughput = (account: AccountSnapshot, options: { isQuickstart?: boolean } = {}) => {
    if (
        account.enableFreeTier ||
        options.isQuickstart ||
        account.workloadType === 'Learning' ||
        account.workloadType === 'Development/Testing'
    ) {
        return AutoPilot.throughput1K;
    }
    if (account.workloadType === 'Production') {
        return AutoPilot.throughput10K;
    }
    return AutoPilot.throughput4K;
};
