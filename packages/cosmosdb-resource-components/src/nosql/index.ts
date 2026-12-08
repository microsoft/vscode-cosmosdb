/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @azure/cosmosdb-resource-components/nosql: the public entry for the Azure Cosmos DB for NoSQL API.
 *
 * - Headless core (React-free): host contract types, form models, validation, pricing, request builders, ARM client,
 *   resource service and strings.
 * - React hooks: `useCreateDatabase`, `useCreateContainer`, `useDeleteDatabase`, `useDeleteContainer`.
 * - Fluent UI v9 forms and fields, styled through `styles` props or `ResourceCreatorStylesProvider`.
 * - `createDataPlaneTransport` over a host-owned Cosmos DB client (the package never imports `@azure/cosmos`).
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
