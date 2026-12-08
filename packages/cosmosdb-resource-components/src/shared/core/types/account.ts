/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface AccountCoordinates {
    subscriptionId: string;
    resourceGroup: string;
    accountName: string;
}

export type WorkloadType = 'Learning' | 'Development/Testing' | 'Production' | 'None';

/** API kinds the package supports. Each entry (`/nosql`, `/cassandra`, `/mongo`, `/gremlin`, `/tables`) refuses the other kinds. */
export type ApiKind = 'SQL' | 'Cassandra' | 'Mongo' | 'Gremlin' | 'Tables';

/**
 * Account properties the workflows depend on. Hosts that already hold the database account
 * (Data Explorer) pass it; otherwise the package reads it with an ARM GET on the account.
 */
export interface AccountSnapshot {
    /** `"SQL"` for `/nosql`, `"Cassandra"` for `/cassandra`, `"Mongo"` for `/mongo`, `"Gremlin"` for `/gremlin`, `"Tables"` for `/tables`. */
    apiKind: ApiKind;
    documentEndpoint?: string;
    /** Capability names, e.g. `EnableServerless`, `EnableNoSQLVectorSearch`. */
    capabilities: string[];
    capacityMode?: 'Provisioned' | 'Serverless';
    enableFreeTier: boolean;
    /** `capacity.totalThroughputLimit`; `-1` or `undefined` means no cap. */
    totalThroughputLimit?: number;
    /** Number of locations used for the throughput-cap calculation (`properties.locations.length`). */
    locationCount: number;
    /** Number of read locations used for cost estimates (`properties.readLocations.length`). */
    readLocationCount: number;
    enableMultipleWriteLocations: boolean;
    enableAnalyticalStorage: boolean;
    disableLocalAuth: boolean;
    workloadType: WorkloadType;
}
