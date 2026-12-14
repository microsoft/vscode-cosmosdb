/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    buildArmCreateKeyspaceBody,
    buildArmCreateTableBody,
    buildCreateKeyspaceCql,
    buildCreateTableCql,
    parseCqlTableSchema,
    type ThroughputSetting,
} from '../../../src/cassandra/core/index.js';

interface Golden {
    createKeyspaceCql: { keyspaceId: string; expected: string };
    createTableCql: Array<{
        name: string;
        input: { keyspaceId: string; tableId: string; schemaText: string; throughput?: ThroughputSetting };
        expected: string;
    }>;
    createKeyspaceArm: { keyspaceId: string; expected: unknown };
}

const golden = JSON.parse(
    readFileSync(new URL('../fixtures/golden/explorer-cql.json', import.meta.url), 'utf8'),
) as Golden;

describe('Data Explorer parity (golden)', () => {
    it('builds the CREATE KEYSPACE statement byte for byte', () => {
        expect(buildCreateKeyspaceCql(golden.createKeyspaceCql.keyspaceId)).toBe(golden.createKeyspaceCql.expected);
    });

    it.each(golden.createTableCql.map((entry) => [entry.name, entry] as const))(
        'builds the CREATE TABLE statement: %s',
        (_name, entry) => {
            expect(buildCreateTableCql(entry.input)).toBe(entry.expected);
        },
    );

    it('builds the New Keyspace ARM body', () => {
        expect(buildArmCreateKeyspaceBody({ databaseId: golden.createKeyspaceArm.keyspaceId })).toEqual(
            golden.createKeyspaceArm.expected,
        );
    });
});

describe('buildCreateTableCql with an existing WITH clause', () => {
    const schemaText = '(a int, b int, c text, PRIMARY KEY (a, b)) WITH CLUSTERING ORDER BY (b DESC)';
    const base = { keyspaceId: 'ks', tableId: 't', schemaText };

    it('appends manual throughput with AND instead of a second WITH', () => {
        expect(buildCreateTableCql({ ...base, throughput: { mode: 'manual', throughput: 400 } })).toBe(
            `CREATE TABLE ks.t ${schemaText} AND cosmosdb_provisioned_throughput=400;`,
        );
    });

    it('appends autoscale throughput with AND instead of a second WITH', () => {
        expect(buildCreateTableCql({ ...base, throughput: { mode: 'autoscale', maxThroughput: 4000 } })).toBe(
            `CREATE TABLE ks.t ${schemaText} AND cosmosdb_autoscale_max_throughput=4000;`,
        );
    });

    it('does not mistake a WITH inside a name or a quoted identifier for a clause', () => {
        const throughput = { mode: 'manual', throughput: 400 } as const;

        expect(buildCreateTableCql({ ...base, schemaText: '(withdrawn int PRIMARY KEY)', throughput })).toBe(
            'CREATE TABLE ks.t (withdrawn int PRIMARY KEY) WITH cosmosdb_provisioned_throughput=400;',
        );
        expect(buildCreateTableCql({ ...base, schemaText: '("with" int PRIMARY KEY)', throughput })).toBe(
            'CREATE TABLE ks.t ("with" int PRIMARY KEY) WITH cosmosdb_provisioned_throughput=400;',
        );
    });
});

describe('buildArmCreateTableBody', () => {
    it('maps the parsed schema and throughput (options next to resource)', () => {
        const schema = parseCqlTableSchema(
            '(tenant text, ts timestamp, v text, PRIMARY KEY ((tenant), ts)) WITH CLUSTERING ORDER BY (ts DESC)',
        ).schema!;
        expect(buildArmCreateTableBody('t1', schema, { mode: 'autoscale', maxThroughput: 4000 })).toEqual({
            properties: {
                resource: {
                    id: 't1',
                    schema: {
                        columns: [
                            { name: 'tenant', type: 'text' },
                            { name: 'ts', type: 'timestamp' },
                            { name: 'v', type: 'text' },
                        ],
                        partitionKeys: [{ name: 'tenant' }],
                        clusterKeys: [{ name: 'ts', orderBy: 'Desc' }],
                    },
                },
                options: { autoscaleSettings: { maxThroughput: 4000 } },
            },
        });
    });

    it('omits clusterKeys without clustering columns and sends empty options without throughput', () => {
        const schema = parseCqlTableSchema('(id int PRIMARY KEY)').schema!;
        expect(buildArmCreateTableBody('t1', schema, undefined)).toEqual({
            properties: {
                resource: {
                    id: 't1',
                    schema: { columns: [{ name: 'id', type: 'int' }], partitionKeys: [{ name: 'id' }] },
                },
                options: {},
            },
        });
        expect(buildArmCreateTableBody('t1', schema, { mode: 'manual', throughput: 400 }).properties.options).toEqual({
            throughput: 400,
        });
    });
});
