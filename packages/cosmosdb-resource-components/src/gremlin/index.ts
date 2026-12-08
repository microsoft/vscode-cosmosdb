/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @azure/cosmosdb-resource-components/gremlin: the public entry for Azure Cosmos DB for Apache Gremlin.
 *
 * - Headless core (React-free): host contract types, the graph form model, request builders (ARM bodies and SDK
 *   requests), the Gremlin resource service and strings.
 * - React hooks: `useCreateGremlinDatabase`, `useCreateGraph`, `useDeleteGremlinDatabase`, `useDeleteGraph`.
 * - Fluent UI v9 forms and fields, styled through `styles` props or `ResourceCreatorStylesProvider`.
 * - `createDataPlaneTransport` over a host-owned Cosmos DB client (every operation on non-ARM sessions). There is no
 *   proxy, and the package never opens the Gremlin websocket.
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
