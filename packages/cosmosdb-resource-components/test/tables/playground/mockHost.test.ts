/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { createTableState, getPreset, presets, type PreviewHost } from '../../../playground/tables/fixtures.js';
import { createMockSession } from '../../../playground/tables/mockHost.js';
import {
    buildCreateTableInput,
    createTablesService,
    getTableFormView,
    hasThroughputCap,
    sumOfferThroughput,
    validateTableForm,
    type TableFormContext,
} from '../../../src/tables/core/index.js';

const setup = (id: string, previewHost: PreviewHost, readOfferHook?: boolean) => {
    const preset = getPreset(id);
    const mock = createMockSession({
        accountId: preset.account,
        previewHost,
        session: preset.session,
        readOfferHook: readOfferHook ?? preset.readOfferHook,
        settings: {
            latency: 0,
            failReads: preset.failReads,
            failWrites: preset.failWrites,
            keyBasedWritesBlocked: preset.keyBasedWritesBlocked,
        },
    });
    const service = createTablesService(mock.host);
    const load = async () => {
        const account = await service.getAccount();
        const { tablesDb, tables } = await service.readTables({ includeTableOffers: hasThroughputCap(account) });
        const context: TableFormContext = {
            account,
            tablesDb,
            tables,
            provisionedThroughput: hasThroughputCap(account)
                ? sumOfferThroughput([tablesDb.offer, ...tables.map((table) => table.offer)])
                : undefined,
        };
        const state = createTableState(preset, context);
        return { context, state, view: getTableFormView(state, context), errors: validateTableForm(state, context) };
    };
    return { preset, mock, service, load };
};

const createCases = presets.filter((preset) => preset.workflow === 'create-table' && !preset.failReads);

describe('#tables playground presets', () => {
    it.each(createCases.map((preset) => [preset.id, preset.host] as const))(
        'case %s loads through the real service (%s)',
        async (id, host) => {
            const { load } = setup(id, host === 'both' ? 'explorer' : host);
            const { state } = await load();
            expect(state.tableId).toBeDefined();
        },
    );

    it('1: the first table creates TablesDB on the data plane, implicitly over ARM', async () => {
        for (const host of ['explorer', 'portal'] as const) {
            const { load, service, mock } = setup('1', host);
            const { context, state } = await load();
            expect(context.tablesDb.exists).toBe(false);
            await service.createTable(buildCreateTableInput(state, context));
            expect(mock.getSnapshot().tablesDb).toBeDefined();
            expect(mock.getSnapshot().tables.map((table) => table.id)).toEqual(['t1']);
        }
    });

    it('4 / 4P: the shared TablesDB is seen in Explorer and, in the Portal, only with the readOffer hook', async () => {
        expect((await setup('4', 'explorer').load()).view.showDedicatedThroughputOption).toBe(true);
        expect((await setup('4P', 'portal', false).load()).view.showDedicatedThroughputOption).toBe(false);
        expect((await setup('4P', 'portal', true).load()).view.showDedicatedThroughputOption).toBe(true);
    });

    it('5: 10,100 RU/s is blocked; 6C: the account cap is exceeded; 6S: serverless has no throughput', async () => {
        expect((await setup('5', 'portal').load()).errors.form).toBe('addCollection.unshardedMaxRuError');
        expect((await setup('6C', 'portal').load()).view.throughputCap.exceeded).toBe(true);
        expect((await setup('6S', 'explorer').load()).view.showThroughput).toBe(false);
    });

    it('14: a duplicate is refused in both hosts', async () => {
        for (const host of ['explorer', 'portal'] as const) {
            const { load, service } = setup('14', host);
            const { context, state } = await load();
            await expect(service.createTable(buildCreateTableInput(state, context))).rejects.toMatchObject({
                code: 'AlreadyExists',
            });
        }
    });

    it('15: a denied data-plane read fails the Explorer form load (I9)', async () => {
        await expect(setup('15', 'explorer').load()).rejects.toMatchObject({ code: 403 });
    });

    it('18: key-based writes disabled map to the T18 message', async () => {
        const { load, service } = setup('18', 'explorer');
        const { context, state } = await load();
        await expect(service.createTable(buildCreateTableInput(state, context))).rejects.toMatchObject({
            message: expect.stringContaining('key-based metadata writes are disabled'),
        });
    });

    it('16 / 16F: Delete Table, with the feedback box only for the last table of a non-shared TablesDB', async () => {
        const target = { kind: 'container' as const, databaseId: 'TablesDB', containerId: 'orders' };
        for (const host of ['explorer', 'portal'] as const) {
            const two = setup('16', host);
            expect(await two.service.getDeleteFeedbackEligibility(target)).toBe(false);
            await two.service.deleteContainer({ databaseId: 'TablesDB', containerId: 'orders' });
            expect(two.mock.getSnapshot().tables.map((table) => table.id)).toEqual(['customers']);
            const last = setup('16F', host);
            expect(await last.service.getDeleteFeedbackEligibility({ ...target, containerId: 'last1' })).toBe(true);
        }
    });
});
