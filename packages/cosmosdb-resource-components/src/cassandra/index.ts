/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @azure/cosmosdb-resource-components/cassandra: the public entry for Azure Cosmos DB for Apache Cassandra.
 *
 * - Headless core (React-free): host contract types, keyspace and table form models, the CQL column-definition parser,
 *   request builders (ARM bodies and Data Explorer's CQL), the Cassandra resource service and strings.
 * - React hooks: `useCreateKeyspace`, `useCreateTable`, `useDeleteKeyspace`, `useDeleteTable`.
 * - Fluent UI v9 forms and fields, styled through `styles` props or `ResourceCreatorStylesProvider`.
 * - `createDataPlaneTransport` over a host-owned Cosmos DB client (keyspace create, deletes and reads on non-ARM
 *   sessions). Add Table uses the host's `CassandraProxyTransport` when supplied, ARM otherwise.
 */
export * from './core/index.js';
export * from './hooks/index.js';
export * from './ui/index.js';
export { createDataPlaneTransport } from '../shared/data-plane/index.js';
export type {
    CosmosClientLike,
    CosmosQueryIteratorLike,
    CosmosRequestOptionsLike,
    CosmosResourceLike,
    DataPlaneTransportSource,
} from '../shared/data-plane/index.js';
