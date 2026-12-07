/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../../shared/core/logic/throughput.js';
import { type IndexingPolicy } from '../../../shared/core/types/resources.js';

export type { DeleteContainerInput as DeleteTableInput } from '../../../shared/core/types/inputs.js';

/** Data Explorer's `CreateCollectionParams` for a table, after its submit mapping (`TablesDB` and `/'$pk'` are fixed). */
export interface CreateTableInput {
    /** Trimmed. */
    tableId: string;
    /** All properties, or the free-tier "off" policy. Sent on the data plane only; ARM drops it (K6). */
    indexingPolicy: IndexingPolicy;
    /** Table throughput. Absent for a shared `TablesDB` without dedicated throughput, and for serverless. */
    throughput?: ThroughputSetting;
    /** `TablesDB` has shared throughput and the table has no dedicated throughput (`databaseLevelThroughput`). */
    hasSharedThroughput: boolean;
}
