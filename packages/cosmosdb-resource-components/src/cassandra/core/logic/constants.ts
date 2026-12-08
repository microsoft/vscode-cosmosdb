/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Data Explorer's default column definitions in the Add Table panel. */
export const DEFAULT_TABLE_SCHEMA = '(userid int, name text, email text, PRIMARY KEY (userid))';

/** Data Explorer's replication clause; the service ignores it (it manages replication itself). */
export const KEYSPACE_REPLICATION = "WITH REPLICATION = { 'class' : 'SimpleStrategy', 'replication_factor' : 3 }";

/** Client-side timeout of each Cassandra proxy request (Data Explorer's `ClientDefaults.requestTimeoutMs`). */
export const DEFAULT_PROXY_TIMEOUT_MS = 60000;

export const CassandraLinks = {
    createTable: 'https://aka.ms/cassandra-create-table',
} as const;

/** CQL unquoted identifier; used only for a non-blocking warning (Data Explorer's id pattern is the blocking rule). */
const CQL_IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;
export const MAX_CQL_IDENTIFIER_LENGTH = 255;

export const isConventionalCqlIdentifier = (id: string): boolean =>
    CQL_IDENTIFIER.test(id) && id.length <= MAX_CQL_IDENTIFIER_LENGTH;
