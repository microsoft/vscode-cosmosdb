/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import { createScenarioState, fixtures, type PreviewHost } from '../../../playground/fixtures.js';
import { createMockSession } from '../../../playground/mockHost.js';
import {
    buildCreateContainerInput,
    createResourceService,
    getContainerFormView,
    validateContainerForm,
} from '../../../src/nosql/core/index.js';

const setup = (id: string, previewHost: PreviewHost = 'portal') => {
    const scenario = fixtures.scenarios.find((item) => item.id === id);
    if (!scenario) {
        throw new Error(`Unknown scenario ${id}`);
    }
    const session = createMockSession(scenario, scenario.account, previewHost);
    session.setSettings({ latency: 0 });
    const service = createResourceService(session.host);
    const load = async () => {
        const context = {
            account: await service.getAccount(),
            databases: await service.listDatabases({ includeOffers: true }),
            provisionedThroughput: await service.getProvisionedThroughput(),
        };
        const state = createScenarioState(scenario, context);
        return { context, state, input: buildCreateContainerInput(state, context) };
    };
    return { session, service, load };
};

describe.each(['portal', 'explorer'] as const)('playground mock host (%s)', (host) => {
    it('uses real request builders, preserves policies, and supports create/duplicate/delete without fetch', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network access'));
        try {
            const { session, service, load } = setup('C-51', host);
            const { input } = await load();
            await service.createContainer(input);
            const database = session.getSnapshot().databases.find((item) => item.id === 'all-db-01');
            expect(database?.offer).toBeUndefined();
            expect(database?.containers).toHaveLength(1);
            expect(database?.containers[0].payload).toMatchObject({
                properties: {
                    resource: {
                        partitionKey: { kind: 'MultiHash', paths: ['/tenantId', '/docId'], version: 2 },
                        analyticalStorageTtl: -1,
                        vectorEmbeddingPolicy: { vectorEmbeddings: expect.any(Array) },
                        fullTextPolicy: { package: 'standard', fullTextPaths: expect.any(Array) },
                    },
                    options: { autoscaleSettings: { maxThroughput: 5000 } },
                },
            });
            await expect(
                service.createContainer({ ...input, database: { ...input.database, isNew: false } }),
            ).rejects.toMatchObject({ code: 'AlreadyExists' });
            await service.deleteContainer({ databaseId: 'all-db-01', containerId: input.containerId });
            await expect(service.listContainers('all-db-01')).resolves.toEqual([]);
            await service.deleteDatabase({ databaseId: 'all-db-01' });
            await expect(service.deleteDatabase({ databaseId: 'all-db-01' })).resolves.toMatchObject({
                alreadyDeleted: true,
            });
            expect(fetch).not.toHaveBeenCalled();
        } finally {
            fetch.mockRestore();
        }
    });

    it('preserves partial creation so a container-only retry can succeed', async () => {
        const { session, service, load } = setup('C-22', host);
        const { input } = await load();
        await expect(service.createContainer(input)).rejects.toMatchObject({
            status: 400,
            partial: { databaseCreated: true, databaseId: 'tv-db-22' },
        });
        expect(session.getSnapshot().databases.find((item) => item.id === 'tv-db-22')?.containers).toEqual([]);
        await service.createContainer({
            ...input,
            database: { ...input.database, isNew: false },
            partitionKey: { paths: ['/firstName'], kind: 'Hash', version: 2 },
        });
        expect(await service.listContainers('tv-db-22')).toHaveLength(1);
    });

    it('seeds shared offers and exactly 3000 RU/s for throughput-cap scenarios', async () => {
        const { service, load } = setup('C-34', host);
        const { state, context } = await load();
        expect(await service.getProvisionedThroughput()).toBe(3000);
        expect(getContainerFormView(state, context).throughputCap).toMatchObject({
            exceeded: true,
            projectedTotal: 4100,
        });
        const shared = setup('C-35', host);
        const loaded = await shared.load();
        expect(getContainerFormView(loaded.state, loaded.context).showThroughput).toBe(false);
        expect(validateContainerForm(loaded.state, loaded.context).isValid).toBe(true);
    });

    it('surfaces read/write failures without changing resources, and supports cancellation', async () => {
        const { session, service } = setup('C-01', host);
        const before = session.getSnapshot().databases;
        session.setSettings({ failWrites: true });
        await expect(service.createDatabase({ databaseId: 'denied' })).rejects.toMatchObject({ status: 403 });
        expect(session.getSnapshot().databases).toEqual(before);
        session.setSettings({ failWrites: false, failReads: true });
        await expect(service.listDatabases()).rejects.toMatchObject({ status: 403 });
        session.setSettings({ failReads: false, latency: 1000 });
        const abort = new AbortController();
        const result = service.createDatabase({ databaseId: 'cancelled' }, abort.signal);
        abort.abort();
        await expect(result).rejects.toMatchObject({ code: 'Aborted' });
        expect(session.getSnapshot().databases).toEqual(before);
    });
});

it('routes Explorer SDK fixtures through mock data plane, including duplicates and Entra refusal', async () => {
    const { session, service, load } = setup('C-53', 'explorer');
    const { input } = await load();
    await service.createContainer(input);
    expect(session.getSnapshot().requests.every((request) => request.transport === 'SDK')).toBe(true);
    await expect(service.createContainer(input)).rejects.toMatchObject({ code: 'AlreadyExists' });
    const aad = setup('C-55', 'explorer');
    const loaded = await aad.load();
    await expect(aad.service.createContainer(loaded.input)).rejects.toMatchObject({
        code: 'UnsupportedAuthForManagement',
    });
    expect(aad.session.getSnapshot().requests.some((request) => request.operation === 'createContainer')).toBe(false);
});

it('does not provision offers for serverless fixtures', async () => {
    const { service, load } = setup('C-28');
    const { input, state, context } = await load();
    expect(getContainerFormView(state, context)).toMatchObject({ showThroughput: false, showVectorPolicy: true });
    await service.createContainer(input);
    expect(await service.getProvisionedThroughput()).toBe(0);
});
