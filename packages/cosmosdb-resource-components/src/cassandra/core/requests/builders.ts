/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../../../shared/core/logic/throughput.js';
import { buildArmThroughputOptions, type ArmCreateUpdateOptions } from '../../../shared/core/requests/builders.js';
import { KEYSPACE_REPLICATION } from '../logic/constants.js';
import { type CassandraTableSchema } from '../schema/types.js';

export { buildArmCreateDatabaseBody as buildArmCreateKeyspaceBody } from '../../../shared/core/requests/builders.js';

export interface ArmCassandraTableResource {
    id: string;
    schema: {
        columns: Array<{ name: string; type: string }>;
        partitionKeys: Array<{ name: string }>;
        clusterKeys?: Array<{ name: string; orderBy: 'Asc' | 'Desc' }>;
    };
}

export interface ArmCassandraTableCreateUpdateParameters {
    properties: {
        resource: ArmCassandraTableResource;
        options: ArmCreateUpdateOptions;
    };
}

/** `PUT …/cassandraKeyspaces/{ks}/tables/{t}`: `options` sits next to `resource`, not inside it. */
export const buildArmCreateTableBody = (
    tableId: string,
    schema: CassandraTableSchema,
    throughput: ThroughputSetting | undefined,
): ArmCassandraTableCreateUpdateParameters => {
    const resource: ArmCassandraTableResource = {
        id: tableId,
        schema: {
            columns: schema.columns.map(({ name, type }) => ({ name, type })),
            partitionKeys: schema.partitionKeys.map((name) => ({ name })),
        },
    };
    if (schema.clusterKeys.length > 0) {
        resource.schema.clusterKeys = schema.clusterKeys.map(({ name, orderBy }) => ({ name, orderBy }));
    }
    return { properties: { resource, options: buildArmThroughputOptions(throughput) } };
};

/** Data Explorer's Add Table → "Create new" keyspace statement, byte for byte (the id is trimmed). */
export const buildCreateKeyspaceCql = (keyspaceId: string): string =>
    `CREATE KEYSPACE ${keyspaceId.trim()} ${KEYSPACE_REPLICATION};`;

/**
 * Data Explorer's `CREATE TABLE` statement: the column definitions are appended as typed, followed by the throughput
 * option when the table has dedicated throughput. Unlike Data Explorer, the keyspace id is trimmed here too.
 */
export const buildCreateTableCql = (args: {
    keyspaceId: string;
    tableId: string;
    schemaText: string;
    throughput?: ThroughputSetting;
}): string => {
    const prefix = `CREATE TABLE ${args.keyspaceId.trim()}.${args.tableId.trim()} ${args.schemaText}`;
    const { throughput } = args;
    let option: string | undefined;
    if (throughput?.mode === 'autoscale') {
        option = `cosmosdb_autoscale_max_throughput=${throughput.maxThroughput}`;
    } else if (throughput?.mode === 'manual') {
        option = `cosmosdb_provisioned_throughput=${throughput.throughput}`;
    }
    if (option === undefined) {
        return `${prefix};`;
    }

    // CQL allows a single WITH clause, so options join an existing one (e.g. WITH CLUSTERING ORDER BY (...)) with AND.
    return `${prefix} ${hasTopLevelWithClause(args.schemaText) ? 'AND' : 'WITH'} ${option};`;
};

/** True when the text has a `WITH` keyword outside parentheses, quoted strings and quoted identifiers. */
const hasTopLevelWithClause = (cql: string): boolean => {
    let depth = 0;
    let quote: string | undefined;
    for (let index = 0; index < cql.length; index++) {
        const char = cql[index];
        if (quote !== undefined) {
            if (char === quote) {
                quote = undefined;
            }
        } else if (char === "'" || char === '"') {
            quote = char;
        } else if (char === '(') {
            depth++;
        } else if (char === ')') {
            depth = Math.max(0, depth - 1);
        } else if (
            depth === 0 &&
            /^with\b/i.test(cql.slice(index, index + 5)) &&
            !/[\w$]/.test(cql[index - 1] ?? ' ')
        ) {
            return true;
        }
    }
    return false;
};
