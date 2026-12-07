/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../../shared/core/logic/throughput.js';
import { type CassandraTableSchema } from '../schema/types.js';

export type {
    CreateDatabaseInput as CreateKeyspaceInput,
    DeleteContainerInput as DeleteTableInput,
    DeleteDatabaseInput as DeleteKeyspaceInput,
} from '../../../shared/core/types/inputs.js';

export interface CreateTableInput {
    keyspace: {
        id: string;
        /** Create the keyspace first (without throughput), then the table. */
        isNew: boolean;
    };
    tableId: string;
    /** The column definitions as typed (everything after `CREATE TABLE ks.t`); sent as is on the proxy path. */
    schemaText: string;
    /** Parsed from `schemaText`; required on the ARM path. */
    schema?: CassandraTableSchema;
    /** Dedicated table throughput. Omit to use the keyspace's shared throughput, or for serverless accounts. */
    throughput?: ThroughputSetting;
}
