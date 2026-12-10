/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @azure/cosmosdb-resource-components/tables: the public entry for Azure Cosmos DB for Table.
 *
 * - Headless core (React-free): host contract types, the table form model, request builders (ARM body and SDK
 *   request), the Tables resource service (split reads and writes) and strings.
 * - React hooks: `useCreateTablesTable`, `useDeleteTablesTable`. There is no New Database or Delete Database: every
 *   table lives in the fixed `TablesDB`.
 * - Fluent UI v9 forms and fields, styled through `styles` props or `ResourceCreatorStylesProvider`.
 * - `createDataPlaneTransport` over a host-owned Cosmos DB client (Data Explorer's reads, and its writes on non-ARM
 *   sessions). There is no proxy.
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
