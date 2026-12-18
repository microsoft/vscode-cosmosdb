/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type DataPlaneCredentialKind,
    type DataPlaneTransport,
    type SdkContainerRef,
    type SdkContainerRequest,
    type SdkDatabaseRequest,
    type SdkOfferDefinition,
    type SdkResourceRef,
} from '../core/types/host.js';

/** Options the transport passes on every SDK call (a subset of `@azure/cosmos` `RequestOptions` / `FeedOptions`). */
export interface CosmosRequestOptionsLike {
    abortSignal?: AbortSignal;
}

export interface CosmosResourceLike {
    id: string;
    _self?: string;
    _rid?: string;
}

export interface CosmosQueryIteratorLike<Resource> {
    fetchAll(): Promise<{ resources: Resource[] }>;
}

/**
 * The part of an `@azure/cosmos` (4.x) `CosmosClient` the package calls. Declared structurally so the package never
 * imports the SDK: the host passes its own client (Data Explorer's `client()`), which already carries its
 * credentials, endpoint, proxy and plugins.
 */
export interface CosmosClientLike {
    databases: {
        readAll(options?: CosmosRequestOptionsLike): CosmosQueryIteratorLike<CosmosResourceLike>;
        create(body: unknown, options?: CosmosRequestOptionsLike): Promise<unknown>;
        createIfNotExists(
            body: unknown,
            options?: CosmosRequestOptionsLike,
        ): Promise<{
            statusCode: number;
            database: { containers: { create(body: unknown, options?: CosmosRequestOptionsLike): Promise<unknown> } };
        }>;
    };
    database(id: string): {
        containers: {
            readAll(
                options?: CosmosRequestOptionsLike,
            ): CosmosQueryIteratorLike<CosmosResourceLike & { partitionKey?: unknown }>;
            create(body: unknown, options?: CosmosRequestOptionsLike): Promise<unknown>;
        };
        container(id: string): { delete(options?: CosmosRequestOptionsLike): Promise<unknown> };
        delete(options?: CosmosRequestOptionsLike): Promise<unknown>;
    };
    offers: { readAll(options?: CosmosRequestOptionsLike): CosmosQueryIteratorLike<unknown> };
}

export interface DataPlaneTransportSource {
    /** A host-owned client. */
    client: CosmosClientLike;
    /** The credential kind the client signs with (Entra ID data-plane writes are refused). */
    credentialKind: DataPlaneCredentialKind;
}

const SERVERLESS_OFFERS_ERROR = 'Reading or replacing offers is not supported for serverless accounts';

const getMessage = (error: unknown): string =>
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';

const requestOptions = (signal: AbortSignal | undefined): CosmosRequestOptionsLike | undefined =>
    signal ? { abortSignal: signal } : undefined;

/** Implements core's `DataPlaneTransport` on top of the host's Cosmos DB client. */
export const createDataPlaneTransport = ({ client, credentialKind }: DataPlaneTransportSource): DataPlaneTransport => ({
    credentialKind,
    listDatabases: async (signal): Promise<SdkResourceRef[]> => {
        const { resources } = await client.databases.readAll(requestOptions(signal)).fetchAll();
        return resources.map((database) => ({ id: database.id, selfLink: database._self, rid: database._rid }));
    },
    listContainers: async (databaseId, signal): Promise<SdkContainerRef[]> => {
        const { resources } = await client.database(databaseId).containers.readAll(requestOptions(signal)).fetchAll();
        return resources.map((container) => ({
            id: container.id,
            selfLink: container._self,
            rid: container._rid,
            partitionKey: container.partitionKey as SdkContainerRef['partitionKey'],
        }));
    },
    listOffers: async (signal): Promise<SdkOfferDefinition[]> => {
        try {
            const { resources } = await client.offers.readAll(requestOptions(signal)).fetchAll();
            return resources as SdkOfferDefinition[];
        } catch (error) {
            // Data Explorer parity: serverless accounts reject offer reads.
            if (getMessage(error).includes(SERVERLESS_OFFERS_ERROR)) {
                return [];
            }
            throw error;
        }
    },
    createDatabase: async (body: SdkDatabaseRequest, signal): Promise<void> => {
        await (signal ? client.databases.create(body, requestOptions(signal)) : client.databases.create(body));
    },
    createContainer: async (
        databaseBody: SdkDatabaseRequest,
        containerBody: SdkContainerRequest,
        signal,
        createDatabase = true,
    ): Promise<{ databaseCreated: boolean }> => {
        const databaseResponse = createDatabase
            ? await (signal
                  ? client.databases.createIfNotExists(databaseBody, requestOptions(signal))
                  : client.databases.createIfNotExists(databaseBody))
            : undefined;
        const database = databaseResponse?.database ?? client.database(databaseBody.id);
        const databaseCreated = databaseResponse?.statusCode === 201;
        try {
            await database.containers.create(containerBody, requestOptions(signal) ?? {});
        } catch (error) {
            if (databaseCreated && error && typeof error === 'object') {
                (error as { databaseCreated?: boolean }).databaseCreated = true;
            }
            throw error;
        }
        return { databaseCreated };
    },
    // Data Explorer calls `delete()` without options; the abort signal is the only option added.
    deleteDatabase: async (databaseId, signal): Promise<void> => {
        await client.database(databaseId).delete(requestOptions(signal));
    },
    deleteContainer: async (databaseId, containerId, signal): Promise<void> => {
        await client.database(databaseId).container(containerId).delete(requestOptions(signal));
    },
});
