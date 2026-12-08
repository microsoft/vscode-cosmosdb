/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @azure/cosmosdb-resource-components/mongo: the public entry for Azure Cosmos DB for MongoDB (RU).
 *
 * - Headless core (React-free): host contract types, the collection form model, request builders (ARM bodies and Data
 *   Explorer's Mongo proxy request), the Mongo resource service and strings.
 * - React hooks: `useCreateMongoDatabase`, `useCreateCollection`, `useDeleteMongoDatabase`, `useDeleteCollection`.
 * - Fluent UI v9 forms and fields, styled through `styles` props or `ResourceCreatorStylesProvider`.
 * - `createDataPlaneTransport` over a host-owned Cosmos DB client (New Database, deletes and reads on non-ARM
 *   sessions). New Collection uses ARM, or the host's `MongoProxyTransport` on non-ARM sessions.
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
