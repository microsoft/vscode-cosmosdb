/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type FormatValues } from '../../../shared/core/strings/index.js';

export interface CassandraColumn {
    /** Unquoted names are folded to lower case (CQL rules); quoted names keep their case. */
    name: string;
    /** As typed, without spaces, e.g. `int`, `map<text,int>`, `frozen<address>`. */
    type: string;
}

export interface CassandraClusterKey {
    name: string;
    orderBy: 'Asc' | 'Desc';
}

/** The ARM `properties.resource.schema` of a Cassandra table. */
export interface CassandraTableSchema {
    columns: CassandraColumn[];
    /** Ordered partition key column names. */
    partitionKeys: string[];
    /** Ordered clustering columns with their order (`Asc` unless `WITH CLUSTERING ORDER BY` says otherwise). */
    clusterKeys: CassandraClusterKey[];
}

export type CqlSchemaErrorKey =
    | 'schema.unexpectedEnd'
    | 'schema.unexpectedToken'
    | 'schema.unterminatedQuotedIdentifier'
    | 'schema.unterminatedComment'
    | 'schema.missingPrimaryKey'
    | 'schema.multiplePrimaryKeys'
    | 'schema.duplicateColumn'
    | 'schema.undeclaredKeyColumn'
    | 'schema.duplicateKeyColumn'
    | 'schema.clusteringOrderNotClusteringColumn'
    | 'schema.clusteringOrderOutOfOrder'
    | 'schema.staticNotSupported'
    | 'schema.tableOptionsNotSupported';

/** A problem in the column definitions; `offset`/`length` locate it in the text. */
export interface CqlSchemaError {
    key: CqlSchemaErrorKey;
    values?: FormatValues;
    offset: number;
    length: number;
}

export interface CqlSchemaParseResult {
    /** Set only when there are no errors. */
    schema?: CassandraTableSchema;
    errors: CqlSchemaError[];
}
