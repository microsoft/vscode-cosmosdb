/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CosmosClient } from '@azure/cosmos';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createResourceService, type CreateContainerInput } from '../../../src/nosql/core/index.js';
import { createDataPlaneTransport, type CosmosClientLike } from '../../../src/shared/data-plane/index.js';

describe('CosmosClientLike', () => {
    it('is satisfied by a real @azure/cosmos CosmosClient (what Data Explorer passes)', () => {
        // Compile-time check: the assignment fails type-checking if the SDK's shape drifts from CosmosClientLike.
        const client: CosmosClientLike = new CosmosClient({
            endpoint: 'https://acct.documents.azure.com:443/',
            key: 'a2V5',
        });
        expect(createDataPlaneTransport({ client, credentialKind: 'key' }).credentialKind).toBe('key');
    });
});
const fakeClient = () => {
    const calls: Array<{ fn: string; args: unknown[] }> = [];
    const containerCreate = vi.fn(async (...args: unknown[]) => {
        calls.push({ fn: 'containers.create', args });
        return {};
    });
    const client = {
        databases: {
            readAll: () => ({
                fetchAll: async () => ({ resources: [{ id: 'db1', _self: 'dbs/A/', _rid: 'A' }] }),
            }),
            create: vi.fn(async (...args: unknown[]) => {
                calls.push({ fn: 'databases.create', args });
                return {};
            }),
            createIfNotExists: vi.fn(async (...args: unknown[]) => {
                calls.push({ fn: 'databases.createIfNotExists', args });
                return { statusCode: 201, database: { containers: { create: containerCreate } } };
            }),
        },
        database: () => ({
            containers: {
                readAll: () => ({
                    fetchAll: async () => ({
                        resources: [
                            {
                                id: 'c1',
                                _self: 'dbs/A/colls/B/',
                                _rid: 'B',
                                partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
                            },
                        ],
                    }),
                }),
            },
        }),
        offers: {
            readAll: () => ({
                fetchAll: async () => ({
                    resources: [{ id: 'o1', resource: 'dbs/A/', content: { offerThroughput: 400 } }],
                }),
            }),
        },
    };
    return { client: client as unknown as CosmosClientLike, calls, containerCreate };
};

describe('createDataPlaneTransport over a host-owned client', () => {
    it('maps SDK list results to resource references', async () => {
        const { client } = fakeClient();
        const transport = createDataPlaneTransport({ client, credentialKind: 'key' });
        expect(transport.credentialKind).toBe('key');
        await expect(transport.listDatabases()).resolves.toEqual([{ id: 'db1', selfLink: 'dbs/A/', rid: 'A' }]);
        await expect(transport.listContainers('db1')).resolves.toEqual([
            {
                id: 'c1',
                selfLink: 'dbs/A/colls/B/',
                rid: 'B',
                partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
            },
        ]);
        await expect(transport.listOffers()).resolves.toHaveLength(1);
    });

    it('returns no offers for serverless accounts', async () => {
        const { client } = fakeClient();
        (client as unknown as { offers: unknown }).offers = {
            readAll: () => ({
                fetchAll: async () => {
                    throw new Error('Message: Reading or replacing offers is not supported for serverless accounts.');
                },
            }),
        };
        await expect(createDataPlaneTransport({ client, credentialKind: 'key' }).listOffers()).resolves.toEqual([]);
    });

    it('reports whether createIfNotExists created the database and flags it on container failure', async () => {
        const { client, containerCreate } = fakeClient();
        const transport = createDataPlaneTransport({ client, credentialKind: 'key' });
        await expect(transport.createContainer({ id: 'db1' }, { id: 'c1' })).resolves.toEqual({
            databaseCreated: true,
        });
        containerCreate.mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { code: 403 }));
        await expect(transport.createContainer({ id: 'db1' }, { id: 'c1' })).rejects.toMatchObject({
            code: 403,
            databaseCreated: true,
        });
    });

    it('passes only cancellation options on creates and no database options without a signal', async () => {
        const { client, calls } = fakeClient();
        const transport = createDataPlaneTransport({ client, credentialKind: 'key' });
        const signal = new AbortController().signal;

        await transport.createDatabase({ id: 'db1' });
        await transport.createDatabase({ id: 'db1' }, signal);
        await transport.createContainer({ id: 'db1' }, { id: 'c1' }, signal);

        expect(calls).toEqual([
            { fn: 'databases.create', args: [{ id: 'db1' }] },
            { fn: 'databases.create', args: [{ id: 'db1' }, { abortSignal: signal }] },
            { fn: 'databases.createIfNotExists', args: [{ id: 'db1' }, { abortSignal: signal }] },
            { fn: 'containers.create', args: [{ id: 'c1' }, { abortSignal: signal }] },
        ]);
    });

    it('does not create the database when the form uses an existing one', async () => {
        const { client, calls } = fakeClient();
        const containerCreate = vi.fn(async () => ({}));
        const database = vi.fn(() => ({ containers: { create: containerCreate } }));
        (client as unknown as { database: unknown }).database = database;
        const transport = createDataPlaneTransport({ client, credentialKind: 'key' });

        await expect(transport.createContainer({ id: 'db1' }, { id: 'c1' }, undefined, false)).resolves.toEqual({
            databaseCreated: false,
        });

        expect(database).toHaveBeenCalledWith('db1');
        expect(containerCreate).toHaveBeenCalledTimes(1);
        expect(calls.some((call) => call.fn === 'databases.createIfNotExists')).toBe(false);
    });

    it('issues the same SDK calls as Data Explorer through the resource service (golden parity)', async () => {
        const golden = JSON.parse(
            readFileSync(new URL('../fixtures/golden/explorer-payloads.json', import.meta.url), 'utf8'),
        );
        const scenario = golden.scenarios.find((s: { name: string }) => s.name.startsWith('container: new database'));
        const { client, calls } = fakeClient();
        const service = createResourceService({
            accountSnapshot: {
                apiKind: 'SQL',
                capabilities: [],
                enableFreeTier: false,
                locationCount: 1,
                readLocationCount: 1,
                enableMultipleWriteLocations: false,
                enableAnalyticalStorage: false,
                disableLocalAuth: false,
                workloadType: 'None',
            },
            authType: 'MasterKey',
            transport: { mode: 'auto', dataPlane: createDataPlaneTransport({ client, credentialKind: 'key' }) },
            credentials: {},
        });
        await service.createContainer(scenario.packageInput as CreateContainerInput);
        expect(JSON.parse(JSON.stringify(calls))).toEqual(scenario.sdk);
    });
});

describe('createDataPlaneTransport deletes', () => {
    it('calls database(id).delete() and database(id).container(id).delete() like Data Explorer', async () => {
        const databaseDelete = vi.fn(async () => ({}));
        const containerDelete = vi.fn(async () => ({}));
        const container = vi.fn(() => ({ delete: containerDelete }));
        const database = vi.fn(() => ({ delete: databaseDelete, container }));
        const client = { database } as unknown as CosmosClientLike;
        const transport = createDataPlaneTransport({ client, credentialKind: 'key' });

        await transport.deleteDatabase('db1');
        expect(database).toHaveBeenLastCalledWith('db1');
        expect(databaseDelete).toHaveBeenCalledWith(undefined);

        const signal = new AbortController().signal;
        await transport.deleteContainer('db1', 'c1', signal);
        expect(container).toHaveBeenCalledWith('c1');
        expect(containerDelete).toHaveBeenCalledWith({
            abortSignal: signal,
        });
    });

    it('passes SDK errors through so the service can read their status code', async () => {
        const notFound = Object.assign(new Error('Resource Not Found'), { code: 404 });
        const client = {
            database: () => ({
                delete: async () => {
                    throw notFound;
                },
            }),
        } as unknown as CosmosClientLike;
        await expect(createDataPlaneTransport({ client, credentialKind: 'key' }).deleteDatabase('db1')).rejects.toBe(
            notFound,
        );
    });
});
