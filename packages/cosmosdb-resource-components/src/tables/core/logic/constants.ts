/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CollectionCreation } from '../../../shared/core/logic/constants.js';
import { type PartitionKey } from '../../../shared/core/types/resources.js';

/** The fixed data-plane database every table lives in. Users never create, select or (in this package) delete it. */
export const TABLES_DATABASE_ID = 'TablesDB';

/** Partition key path Data Explorer forces for every table on the data-plane (SDK) create. */
export const TABLES_PARTITION_KEY_PATH = "/'$pk'";

/** Data Explorer's forced Tables partition key: `/'$pk'`, `Hash`, version 2. Returns a fresh object. */
export const createTablesPartitionKey = (): PartitionKey => ({
    paths: [TABLES_PARTITION_KEY_PATH],
    kind: 'Hash',
    version: 2,
});

/**
 * Create-time throughput limit (T3, K1). Data Explorer treats every table as unsharded, so New Table caps manual and
 * autoscale throughput at 10,000 RU/s, although the table is partitioned on `/'$pk'`.
 */
export const TABLES_MAX_THROUGHPUT: number = CollectionCreation.MaxRUPerPartition;
