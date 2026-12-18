/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * @azure/cosmosdb-resource-components/cassandra/headless: the React-free part of the `/cassandra` entry (host contract
 * types, form models, validation, request builders, ARM client, resource service, strings and
 * `createDataPlaneTransport`). It never loads React or Fluent UI, so Node consumers can use it without those optional
 * peer dependencies.
 */
export * from './core/index.js';
export { createDataPlaneTransport } from '../shared/data-plane/index.js';
export type {
    CosmosClientLike,
    CosmosQueryIteratorLike,
    CosmosRequestOptionsLike,
    CosmosResourceLike,
    DataPlaneTransportSource,
} from '../shared/data-plane/index.js';
