/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type CosmosDBManagementClient } from '@azure/arm-cosmosdb';
import { describe, expect, it } from 'vitest';
import { getInventoryResult } from './inventory';
import { pagedItems } from './testFixtures';

/** A CosmosDBManagementClient whose first `sqlResources` read rejects with the given error. */
function throwingCosmosClient(error: unknown): CosmosDBManagementClient {
    const failure = error instanceof Error ? error : Object.assign(new Error('test'), error);
    return {
        sqlResources: {
            listSqlDatabases: () => ({
                [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(failure) }),
            }),
        },
    } as unknown as CosmosDBManagementClient;
}

/** A CosmosDBManagementClient that lists no databases (an account with zero containers). */
function emptyCosmosClient(): CosmosDBManagementClient {
    return {
        sqlResources: {
            listSqlDatabases: () => ({
                [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: true, value: undefined }) }),
            }),
        },
    } as unknown as CosmosDBManagementClient;
}

describe('getInventoryResult', () => {
    it('preserves verified Serverless container existence without treating last modification as creation', async () => {
        const existedAt = '2026-10-30T00:00:00.000Z';
        const client = {
            sqlResources: {
                listSqlDatabases: () => pagedItems([{ resource: { id: 'db' } }]),
                listSqlContainers: () => pagedItems([{ resource: { id: 'c', ts: Date.parse(existedAt) / 1000 } }]),
            },
        } as unknown as CosmosDBManagementClient;

        const result = await getInventoryResult(client, 'rg', 'acct', true);

        expect(result.rows).toHaveLength(1);
        expect(result.rows[0]).toMatchObject({ throughputMode: 'serverless', resourceExistedAt: existedAt });
        expect(result.rows[0].resourceCreatedAt).toBeUndefined();
    });

    it('returns available rows for a successful ARM walk', async () => {
        const result = await getInventoryResult(emptyCosmosClient(), 'rg', 'acct', false);
        expect(result.available).toBe(true);
        expect(result.reason).toBeUndefined();
        expect(result.rows).toEqual([]);
        expect(result.databases).toEqual([]);
    });

    it('degrades a 403 to an rbac empty-state instead of throwing', async () => {
        const result = await getInventoryResult(throwingCosmosClient({ statusCode: 403 }), 'rg', 'acct', false);
        expect(result.available).toBe(false);
        expect(result.reason).toBe('rbac');
        expect(result.rows).toEqual([]);
        expect(result.databases).toEqual([]);
    });

    it('degrades any other ARM failure to a noData empty-state', async () => {
        const result = await getInventoryResult(throwingCosmosClient(new Error('boom')), 'rg', 'acct', false);
        expect(result.available).toBe(false);
        expect(result.reason).toBe('noData');
        expect(result.rows).toEqual([]);
        expect(result.databases).toEqual([]);
    });

    it('preserves empty databases even when the account has no container rows', async () => {
        const client = {
            sqlResources: {
                listSqlDatabases: async function* () {
                    yield { name: 'arm-name', resource: { id: 'empty-db' } };
                    yield { name: 'fallback-db' };
                },
                listSqlContainers: () => ({
                    [Symbol.asyncIterator]: () => ({
                        next: () => Promise.resolve({ done: true, value: undefined }),
                    }),
                }),
            },
        } as unknown as CosmosDBManagementClient;

        await expect(getInventoryResult(client, 'rg', 'acct', true)).resolves.toEqual({
            available: true,
            rows: [],
            databases: ['empty-db', 'fallback-db'],
        });
    });
});
