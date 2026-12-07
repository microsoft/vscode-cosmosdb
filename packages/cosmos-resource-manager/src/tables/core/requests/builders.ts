/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    applySdkThroughput,
    buildArmThroughputOptions,
    type ArmCreateUpdateOptions,
} from '../../../shared/core/requests/builders.js';
import { type SdkContainerRequest, type SdkDatabaseRequest } from '../../../shared/core/types/host.js';
import { createTablesPartitionKey, TABLES_DATABASE_ID } from '../logic/constants.js';
import { type CreateTableInput } from '../types/inputs.js';

/** ARM `TableCreateUpdateParameters`, as Data Explorer fills it: no `location`, `tags`, partition key or indexing (K3). */
export interface ArmTableCreateUpdateParameters {
    properties: {
        resource: { id: string };
        options: ArmCreateUpdateOptions;
    };
}

/**
 * Data Explorer `createTable`: only the table id and the throughput options. `options` is `{}` for a shared `TablesDB`
 * without dedicated throughput and for serverless.
 */
export const buildArmCreateTableBody = (input: CreateTableInput): ArmTableCreateUpdateParameters => ({
    properties: {
        resource: { id: input.tableId },
        options: buildArmThroughputOptions(input.throughput),
    },
});

/**
 * Data Explorer `createCollectionWithSDK` for a table: `TablesDB` is created if missing (never with throughput), then
 * the table with the forced `/'$pk'` Hash v2 partition key and the indexing policy. Unlike Data Explorer, the container
 * body never carries `fullTextPolicy` (F4).
 */
export const buildSdkCreateTableBodies = (
    input: CreateTableInput,
): { databaseBody: SdkDatabaseRequest; containerBody: SdkContainerRequest } => ({
    databaseBody: { id: TABLES_DATABASE_ID },
    containerBody: applySdkThroughput<SdkContainerRequest>(
        { id: input.tableId, partitionKey: createTablesPartitionKey(), indexingPolicy: input.indexingPolicy },
        input.throughput,
    ),
});
