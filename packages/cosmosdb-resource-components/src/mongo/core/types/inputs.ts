/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../../shared/core/logic/throughput.js';

export type {
    CreateDatabaseInput,
    DeleteContainerInput as DeleteCollectionInput,
    DeleteDatabaseInput,
} from '../../../shared/core/types/inputs.js';

/** Data Explorer's `CreateCollectionParams` for a Mongo collection, after its submit mapping. */
export interface CreateCollectionInput {
    database: {
        id: string;
        /** Create the database first, without throughput (ARM), or let the proxy create it. */
        isNew: boolean;
    };
    collectionId: string;
    /** The shard key as typed (trimmed). `undefined` creates an unsharded collection. */
    shardKey?: string;
    /** Collection throughput. Absent for a shared database without dedicated throughput, and for serverless. */
    throughput?: ThroughputSetting;
    /** An existing shared-throughput database without dedicated throughput (`databaseLevelThroughput`). */
    hasSharedThroughput: boolean;
    /** Add the wildcard (`$**`) and `_id` indexes. Sent on the ARM path only. */
    wildcardIndex: boolean;
    /** Sent on the ARM path only, and only when truthy. */
    analyticalStorageTtl?: number;
}
