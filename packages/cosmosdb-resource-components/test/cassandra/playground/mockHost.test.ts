/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import {
    createTableState,
    explorerSessions,
    fixtures,
    getAccountFixture,
    getDefaultSession,
    getScenario,
    getWorkflow,
    resolveCard,
    type ExplorerSession,
    type PreviewHost,
} from '../../../playground/cassandra/fixtures.js';
import { createMockSession } from '../../../playground/cassandra/mockHost.js';
import {
    buildCreateTableInput,
    createCassandraService,
    getTableFormView,
    validateTableForm,
    type TableFormContext,
} from '../../../src/cassandra/core/index.js';

const setup = (id: string, previewHost: PreviewHost, variantIndex = 0, session?: ExplorerSession) => {
    const scenario = getScenario(id);
    const values = resolveCard(scenario, variantIndex);
    const mock = createMockSession({
        scenario,
        values,
        accountId: scenario.account,
        previewHost,
        session: session ?? getDefaultSession(scenario),
    });
    mock.setSettings({ latency: 0 });
    const service = createCassandraService(mock.host);
    const load = async () => {
        const context: TableFormContext = {
            account: await service.getAccount(),
            keyspaces: await service.listDatabases({ includeOffers: true }),
            provisionedThroughput: await service.getProvisionedThroughput(),
            tableTransport: service.tableTransport,
        };
        const state = createTableState(values, context, previewHost);
        return { context, state, input: buildCreateTableInput(state, context) };
    };
    return { mock, service, load };
};

const keyspace = (mock: ReturnType<typeof setup>['mock'], id: string) =>
    mock.getSnapshot().keyspaces.find((item) => item.id === id);

describe('Cassandra playground fixtures', () => {
    it('resolves every card and variant to a known account, workflow, host and session', () => {
        for (const scenario of fixtures.scenarios) {
            expect(getAccountFixture(scenario.account).id).toBe(scenario.account);
            expect(['both', 'explorer', 'portal']).toContain(scenario.hosts);
            expect(explorerSessions).toContain(getDefaultSession(scenario));
            for (const index of scenario.variants ? scenario.variants.keys() : [0]) {
                const values = resolveCard(scenario, index);
                expect(getWorkflow(values)).toBeTruthy();
                expect(values.expected).toBeTruthy();
            }
        }
    });

    it("seeds the doc's pre-created data, including 3000 RU/s on the capped account", async () => {
        const { service } = setup('AT-34', 'portal');
        expect(await service.getProvisionedThroughput()).toBe(3000);
        const k1 = setup('AT-05', 'explorer');
        const keyspaces = await k1.service.listDatabases({ includeOffers: true });
        expect(keyspaces.map((item) => [item.id, !!item.offer])).toEqual([
            ['shared_ks', true],
            ['dedicated_ks', false],
            ['del_ks', false],
            ['del_ks2', false],
        ]);
    });
});

describe('Portal (ARM) mock', () => {
    it('creates a keyspace and a table with the parsed schema, without network access', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network access'));
        try {
            const { mock, service, load } = setup('AT-03', 'portal');
            const { input } = await load();
            await service.createTable(input);
            expect(keyspace(mock, 'at_ks03')?.tables[0]).toMatchObject({
                id: 'events',
                offer: { autoscale: 1000 },
                schema: {
                    partitionKeys: [{ name: 'tenant_id' }, { name: 'user_id' }],
                    clusterKeys: [
                        { name: 'event_time', orderBy: 'Asc' },
                        { name: 'event_id', orderBy: 'Asc' },
                    ],
                },
            });
            expect(mock.getSnapshot().requests.every((request) => request.transport === 'ARM')).toBe(true);
            expect(fetch).not.toHaveBeenCalled();
        } finally {
            fetch.mockRestore();
        }
    });

    it('rejects an unknown column type after the keyspace PUT, as a partial success (AT-22)', async () => {
        const { mock, service, load } = setup('AT-22', 'portal');
        const { input } = await load();
        await expect(service.createTable(input)).rejects.toMatchObject({
            partial: { databaseCreated: true, databaseId: 'at_ks22' },
            message: expect.stringContaining('unknown column type "notatype"'),
        });
        expect(keyspace(mock, 'at_ks22')?.tables).toEqual([]);
    });

    it('reports a table deleted elsewhere as already deleted (DT-03)', async () => {
        const { mock, service } = setup('DT-03', 'portal');
        mock.deleteElsewhere('del_ks2', 'del_t3');
        await expect(service.deleteContainer({ databaseId: 'del_ks2', containerId: 'del_t3' })).resolves.toMatchObject({
            alreadyDeleted: true,
        });
    });
});

describe('Data Explorer mock', () => {
    it('sends the CQL through the proxy and rejects schemas Cassandra would reject (AT-20 row a)', async () => {
        const { mock, service, load } = setup('AT-20', 'explorer');
        const { input } = await load();
        await expect(service.createTable(input)).rejects.toMatchObject({
            code: 'ProxyRequestFailed',
            message: 'Mock Cassandra: The table schema needs a PRIMARY KEY.',
        });
        const proxy = mock.getSnapshot().requests.filter((request) => request.transport === 'PROXY');
        expect(proxy).toMatchObject([
            {
                target: expect.stringMatching(/\/api\/cassandra\/createordelete$/),
                payload: {
                    query: 'CREATE TABLE dedicated_ks.bad_a (userid int, name text) WITH cosmosdb_provisioned_throughput=400;',
                },
                status: 400,
            },
        ]);
    });

    it('accepts a static column and throughput joined to an existing WITH clause (AT-20 row h, AT-24)', async () => {
        const rowH = setup('AT-20', 'explorer', 7);
        await rowH.service.createTable((await rowH.load()).input);
        expect(keyspace(rowH.mock, 'dedicated_ks')?.tables.map((table) => table.id)).toContain('bad_h');
        const twoWith = setup('AT-24', 'explorer');
        await twoWith.service.createTable((await twoWith.load()).input);
        expect(keyspace(twoWith.mock, 'dedicated_ks')?.tables.map((table) => table.id)).toContain('at_desc');
    });

    it('keeps the keyspace after the table fails, then retries into it (AT-22)', async () => {
        const { mock, service, load } = setup('AT-22', 'explorer');
        const { input } = await load();
        await expect(service.createTable(input)).rejects.toMatchObject({ partial: { databaseCreated: true } });
        await service.createTable({
            ...input,
            keyspace: { id: 'at_ks22', isNew: false },
            schemaText: '(a int PRIMARY KEY, b text)',
        });
        expect(keyspace(mock, 'at_ks22')?.tables.map((table) => table.id)).toEqual(['retry_me']);
    });

    it('routes connection-string sessions through the SDK and the connection-string proxy path (RT-03)', async () => {
        const { mock, service, load } = setup('RT-03', 'explorer', 1);
        expect(mock.host.account).toBeUndefined();
        await service.createDatabase({ databaseId: 'cs_ks03' });
        await service.createTable((await load()).input);
        const requests = mock.getSnapshot().requests;
        expect(requests.some((request) => request.transport === 'ARM')).toBe(false);
        expect(requests.find((request) => request.operation === 'createDatabase')?.transport).toBe('SDK');
        expect(requests.filter((request) => request.transport === 'PROXY').map((request) => request.target)).toEqual([
            expect.stringMatching(/\/api\/connectionstring\/cassandra\/createordelete$/),
            expect.stringMatching(/\/api\/connectionstring\/cassandra\/createordelete$/),
        ]);
    });

    it('adds the Entra ID header on RBAC sessions (RT-02)', async () => {
        const { mock, service, load } = setup('RT-02', 'explorer');
        await service.createTable((await load()).input);
        expect(mock.getSnapshot().requests.find((request) => request.transport === 'PROXY')?.payload).toMatchObject({
            headers: { 'x-ms-entraid-token': expect.any(String) },
        });
    });

    it('times out a proxy that never answers (AT-27)', async () => {
        const { mock, service, load } = setup('AT-27', 'explorer');
        mock.host.transport.proxyTimeoutMs = 20;
        await expect(service.createTable((await load()).input)).rejects.toMatchObject({ code: 'OperationTimedOut' });
        expect(mock.getSnapshot().requests.at(-1)).toMatchObject({ transport: 'PROXY', status: 0 });
    });

    it("matches the doc's mixed-case outcome: CQL folds NkMixed07 and misses the ARM keyspace (AT-13)", async () => {
        const { service, load } = setup('AT-13', 'explorer', 1);
        await expect(service.createTable((await load()).input)).rejects.toMatchObject({
            message: 'Mock Cassandra: Keyspace nkmixed07 does not exist.',
        });
    });

    it('refuses writes with 403 for Reader cards (PM-03)', async () => {
        const { service, load } = setup('PM-03', 'explorer');
        await expect(service.createTable((await load()).input)).rejects.toMatchObject({ status: 403 });
    });

    it('hides throughput on the serverless account and creates without an offer (AT-30)', async () => {
        const { mock, service, load } = setup('AT-30', 'explorer');
        const { state, context, input } = await load();
        expect(getTableFormView(state, context).showThroughput).toBe(false);
        expect(validateTableForm(state, context).isValid).toBe(true);
        await service.createTable(input);
        expect(keyspace(mock, 'sl_ks02')?.tables[0].offer).toBeUndefined();
    });
});
