/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../../shared/core/logic/throughput.js';
import { type IndexingPolicy, type PartitionKey } from '../../../shared/core/types/resources.js';

export type {
    CreateDatabaseInput,
    DeleteContainerInput as DeleteGraphInput,
    DeleteDatabaseInput,
} from '../../../shared/core/types/inputs.js';

/** Data Explorer's `CreateCollectionParams` for a Gremlin graph, after its submit mapping. */
export interface CreateGraphInput {
    database: {
        id: string;
        /** Create the database first, without throughput (ARM), or with `createIfNotExists` (data plane). */
        isNew: boolean;
    };
    graphId: string;
    /** Single path, `Hash`, version 2. */
    partitionKey: PartitionKey;
    /** Always sent: all properties, or the free-tier "off" policy (K6). */
    indexingPolicy: IndexingPolicy;
    /** Graph throughput. Absent for a shared database without dedicated throughput, and for serverless. */
    throughput?: ThroughputSetting;
    /** An existing shared-throughput database without dedicated throughput (`databaseLevelThroughput`). */
    hasSharedThroughput: boolean;
}
