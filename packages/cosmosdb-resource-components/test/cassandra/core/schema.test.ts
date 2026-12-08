/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { DEFAULT_TABLE_SCHEMA, parseCqlTableSchema } from '../../../src/cassandra/core/index.js';

const errorKeys = (text: string) => parseCqlTableSchema(text).errors.map((error) => error.key);

describe('parseCqlTableSchema', () => {
    it("parses Data Explorer's default column definitions", () => {
        expect(parseCqlTableSchema(DEFAULT_TABLE_SCHEMA)).toEqual({
            schema: {
                columns: [
                    { name: 'userid', type: 'int' },
                    { name: 'name', type: 'text' },
                    { name: 'email', type: 'text' },
                ],
                partitionKeys: ['userid'],
                clusterKeys: [],
            },
            errors: [],
        });
    });

    it('parses an inline primary key', () => {
        expect(parseCqlTableSchema('(id uuid PRIMARY KEY, v text)').schema).toEqual({
            columns: [
                { name: 'id', type: 'uuid' },
                { name: 'v', type: 'text' },
            ],
            partitionKeys: ['id'],
            clusterKeys: [],
        });
    });

    it('parses composite partition keys, clustering columns and their order', () => {
        const text = `(
      tenant text, region text, -- partition
      ts timestamp, seq int,    /* clustering */
      payload map<text, frozen<list<int>>>,
      PRIMARY KEY ((tenant, region), ts, seq)
    ) WITH CLUSTERING ORDER BY (ts DESC, seq ASC);`;
        expect(parseCqlTableSchema(text).schema).toEqual({
            columns: [
                { name: 'tenant', type: 'text' },
                { name: 'region', type: 'text' },
                { name: 'ts', type: 'timestamp' },
                { name: 'seq', type: 'int' },
                { name: 'payload', type: 'map<text,frozen<list<int>>>' },
            ],
            partitionKeys: ['tenant', 'region'],
            clusterKeys: [
                { name: 'ts', orderBy: 'Desc' },
                { name: 'seq', orderBy: 'Asc' },
            ],
        });
    });

    it('folds unquoted names to lower case and keeps quoted names (with escaped quotes)', () => {
        const schema = parseCqlTableSchema(
            '(UserId int, "Mixed""Case" text, vec vector<float, 3>, PRIMARY KEY (userid))',
        ).schema;
        expect(schema?.columns).toEqual([
            { name: 'userid', type: 'int' },
            { name: 'Mixed"Case', type: 'text' },
            { name: 'vec', type: 'vector<float,3>' },
        ]);
        expect(schema?.partitionKeys).toEqual(['userid']);
    });

    it('defaults missing clustering orders to Asc', () => {
        expect(
            parseCqlTableSchema('(a int, b int, c int, PRIMARY KEY (a, b, c)) WITH CLUSTERING ORDER BY (b DESC)').schema
                ?.clusterKeys,
        ).toEqual([
            { name: 'b', orderBy: 'Desc' },
            { name: 'c', orderBy: 'Asc' },
        ]);
    });

    it.each([
        ['(a int, b text)', 'schema.missingPrimaryKey'],
        ['(a int PRIMARY KEY, b int PRIMARY KEY)', 'schema.multiplePrimaryKeys'],
        ['(a int PRIMARY KEY, PRIMARY KEY (a))', 'schema.multiplePrimaryKeys'],
        ['(a int, a text, PRIMARY KEY (a))', 'schema.duplicateColumn'],
        ['(a int, PRIMARY KEY (b))', 'schema.undeclaredKeyColumn'],
        ['(a int, b int, PRIMARY KEY (a, a))', 'schema.duplicateKeyColumn'],
        [
            '(a int, b int, PRIMARY KEY (a, b)) WITH CLUSTERING ORDER BY (a DESC)',
            'schema.clusteringOrderNotClusteringColumn',
        ],
        [
            '(a int, b int, c int, PRIMARY KEY (a, b, c)) WITH CLUSTERING ORDER BY (c ASC, b ASC)',
            'schema.clusteringOrderOutOfOrder',
        ],
        ['(a int, b int, s text STATIC, PRIMARY KEY (a, b))', 'schema.staticNotSupported'],
        ['(a int PRIMARY KEY) WITH default_time_to_live = 10', 'schema.tableOptionsNotSupported'],
        [
            "(a int, b int, PRIMARY KEY (a, b)) WITH CLUSTERING ORDER BY (b DESC) AND comment = 'x'",
            'schema.tableOptionsNotSupported',
        ],
        ['(a int PRIMARY KEY); CREATE TABLE x (b int PRIMARY KEY)', 'schema.unexpectedToken'],
        ['a int PRIMARY KEY', 'schema.unexpectedToken'],
        ['(a int PRIMARY KEY', 'schema.unexpectedEnd'],
        ['(a int, "b text, PRIMARY KEY (a))', 'schema.unterminatedQuotedIdentifier'],
        ['(a int PRIMARY KEY) /* open', 'schema.unterminatedComment'],
        ["(a int PRIMARY KEY, b 'text')", 'schema.unexpectedToken'],
    ])('rejects %s', (text, key) => {
        expect(errorKeys(text)).toContain(key);
        expect(parseCqlTableSchema(text).schema).toBeUndefined();
    });

    it('locates errors in the text', () => {
        const text = '(a int, PRIMARY KEY (missing))';
        const [error] = parseCqlTableSchema(text).errors;
        expect(text.substr(error.offset, error.length)).toBe('missing');
        expect(error.values).toEqual({ name: 'missing' });
    });
});
