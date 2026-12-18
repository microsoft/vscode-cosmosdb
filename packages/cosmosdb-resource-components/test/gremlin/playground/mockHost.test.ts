/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    createGraphState,
    explorerSessions,
    fixtures,
    getAccountFixture,
    getScenario,
    getSession,
    getWorkflow,
    resolveCard,
    type PreviewHost,
} from '../../../playground/gremlin/fixtures.js';
import { createMockSession, MAX_ID_LENGTH } from '../../../playground/gremlin/mockHost.js';
import {
    buildCreateGraphInput,
    createGremlinService,
    getGraphFormView,
    hasThroughputCap,
    validateGraphForm,
    type GraphFormContext,
} from '../../../src/gremlin/core/index.js';

const setup = (id: string, variantIndex: number, previewHost: PreviewHost) => {
    const values = resolveCard(getScenario(id), variantIndex);
    const mock = createMockSession({ values, accountId: values.account, previewHost, session: getSession(values) });
    mock.setSettings({ latency: 0 });
    const service = createGremlinService(mock.host);
    const load = async () => {
        const account = await service.getAccount();
        const context: GraphFormContext = {
            account,
            databases: await service.listDatabases({ includeOffers: true }),
            provisionedThroughput: hasThroughputCap(account) ? await service.getProvisionedThroughput() : undefined,
        };
        const state = createGraphState(values, context);
        return { context, state, view: getGraphFormView(state, context), errors: validateGraphForm(state, context) };
    };
    return { values, mock, service, load };
};

describe('Gremlin playground fixtures', () => {
    it("resolves every card column to a known account, host, session and workflow, with the card's text", () => {
        for (const scenario of fixtures.scenarios) {
            expect(scenario.variants.length).toBeGreaterThan(0);
            for (const index of scenario.variants.keys()) {
                const values = resolveCard(scenario, index);
                expect(getAccountFixture(values.account).id).toBe(values.account);
                expect(['both', 'explorer', 'portal']).toContain(values.hosts);
                expect(explorerSessions).toContain(getSession(values));
                expect(getWorkflow(values)).toBeTruthy();
                expect(values.expected).toBeTruthy();
                expect(values.fields?.length).toBeGreaterThan(0);
            }
        }
    });

    it("seeds the doc's pre-created data, including 3,000 of 4,000 RU/s on G4", async () => {
        const g1 = setup('NG-01', 0, 'portal');
        expect((await g1.service.listDatabases()).map((database) => database.id)).toEqual([
            'sharedDb',
            'plainDb',
            'emptyDb',
            'delDb-e',
            'delDb2-e',
            'delDb-p',
            'delDb2-p',
            'delDb-cs',
            'delDb2-cs',
        ]);
        const { context, view } = await setup('NG-13', 0, 'portal').load();
        expect(context.provisionedThroughput).toBe(3000);
        expect(view.throughputCap.exceeded).toBe(true);
    });

    it("starts G3 empty and adds the column's seed (ftSharedDb) only where the card needs it", async () => {
        expect((await setup('NG-16', 0, 'portal').load()).context.databases).toEqual([]);
        const { state, view } = await setup('NG-09', 2, 'portal').load();
        expect(state).toMatchObject({
            databaseMode: 'existing',
            selectedDatabaseId: 'ftSharedDb',
            enableIndexing: false,
        });
        expect(view).toMatchObject({ showIndexingOptions: true, showThroughput: false });
    });

    it('empties G7 for DD-01 S4', () => {
        expect(setup('DD-01', 3, 'portal').mock.getSnapshot().databases).toEqual([]);
    });
});

describe('Card presets on the mock', () => {
    it('prefills NG-12 S5: the cost acknowledgement is asked before the reserved key (P10)', async () => {
        const { state, errors } = await setup('NG-12', 4, 'portal').load();
        expect(state).toMatchObject({ partitionKey: '/id', throughputValue: 200000, isCostAcknowledged: false });
        expect(errors.form).toBe('addCollection.acknowledgeSpendErrorMonthly');
    });

    it('K11: E-CS on the serverless G2 shows throughput, and the mock service rejects it (NG-14 S2)', async () => {
        const { service, load } = setup('NG-14', 1, 'explorer');
        const { context, state, view } = await load();
        expect(view).toMatchObject({ showThroughput: true });
        await expect(service.createGraph(buildCreateGraphInput(state, context))).rejects.toMatchObject({
            message: expect.stringContaining('serverless'),
        });
    });

    it(`NG-16 S3: the ${MAX_ID_LENGTH + 1}-character graph id fails after the database was created (I8)`, async () => {
        const { service, mock, load } = setup('NG-16', 2, 'portal');
        const { context, state } = await load();
        expect(state.graphId).toHaveLength(256);
        await expect(service.createGraph(buildCreateGraphInput(state, context))).rejects.toMatchObject({
            status: 400,
            partial: { databaseCreated: true, databaseId: 'ng16db3' },
        });
        expect(mock.getSnapshot().databases.find((database) => database.id === 'ng16db3')?.graphs).toEqual([]);
    });

    it('Delete elsewhere removes the target without a request (DG-01 S2)', () => {
        const { mock } = setup('DG-01', 1, 'explorer');
        mock.deleteElsewhere('delDb2-e', 'delG3');
        expect(mock.getSnapshot().databases.find((database) => database.id === 'delDb2-e')?.graphs).toEqual([]);
        expect(mock.getSnapshot().requests).toEqual([]);
    });
});
