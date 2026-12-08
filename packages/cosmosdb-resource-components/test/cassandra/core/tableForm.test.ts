/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    buildCreateTableInput,
    createInitialTableFormState,
    DEFAULT_TABLE_SCHEMA,
    getQuickstartKeyspaceId,
    getTableFormView,
    tableFormReducer,
    validateTableForm,
    type AccountSnapshot,
    type TableFormContext,
    type TableFormState,
} from '../../../src/cassandra/core/index.js';

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Cassandra',
    capabilities: ['EnableCassandra'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const context = (overrides: Partial<TableFormContext> = {}): TableFormContext => ({
    account: account(),
    keyspaces: [
        { id: 'shared', offer: { id: 'o', manualThroughput: 400, offerReplacePending: false } },
        { id: 'dedicated' },
    ],
    tableTransport: 'proxy',
    ...overrides,
});

const filled = (state: Partial<TableFormState>, ctx = context()): TableFormState => ({
    ...createInitialTableFormState(ctx),
    newKeyspaceId: 'ks1',
    tableId: 't1',
    ...state,
});

describe('table form', () => {
    it('starts like Data Explorer: create new keyspace, default schema, autoscale', () => {
        const state = createInitialTableFormState(context());
        expect(state).toMatchObject({
            keyspaceMode: 'new',
            schemaText: DEFAULT_TABLE_SCHEMA,
            throughputMode: 'autoscale',
        });
        expect(state.throughputValue).toBe(4000);
    });

    it('preselects the keyspace passed by the host (deviation 2)', () => {
        expect(createInitialTableFormState(context(), { initialKeyspaceId: 'shared' })).toMatchObject({
            keyspaceMode: 'existing',
            selectedKeyspaceId: 'shared',
        });
    });

    it('quick start: names the next free sample keyspace case-insensitively', () => {
        expect(getQuickstartKeyspaceId([])).toBe('SampleKeyspace');
        expect(getQuickstartKeyspaceId(['samplekeyspace'])).toBe('SampleKeyspace_2');
        expect(getQuickstartKeyspaceId(['SampleKeyspace', 'SAMPLEKEYSPACE_2', 'SampleKeyspace_4'])).toBe(
            'SampleKeyspace_3',
        );
    });

    it('quick start: pre-fills a new sample keyspace and table with the 1,000 RU/s autoscale default', () => {
        const ctx = context({ isQuickstart: true, keyspaces: [{ id: 'SampleKeyspace' }] });
        const state = createInitialTableFormState(ctx);
        expect(state).toMatchObject({
            keyspaceMode: 'new',
            newKeyspaceId: 'SampleKeyspace_2',
            tableId: 'SampleTable',
            schemaText: DEFAULT_TABLE_SCHEMA,
            throughputValue: 1000,
        });
        expect(getTableFormView(state, ctx).throughput).toEqual({ mode: 'autoscale', maxThroughput: 1000 });
    });

    it('quick start: keeps a keyspace preselected by the host', () => {
        expect(
            createInitialTableFormState(context({ isQuickstart: true }), { initialKeyspaceId: 'shared' }),
        ).toMatchObject({
            keyspaceMode: 'existing',
            selectedKeyspaceId: 'shared',
            newKeyspaceId: '',
            tableId: 'SampleTable',
        });
    });

    it('quick start on serverless shows no throughput', () => {
        const ctx = context({ isQuickstart: true, account: account({ capacityMode: 'Serverless' }) });
        expect(getTableFormView(createInitialTableFormState(ctx), ctx)).toMatchObject({
            showThroughput: false,
            throughput: undefined,
        });
    });

    it('detects shared keyspaces and hides throughput until dedicated throughput is chosen', () => {
        const state = filled({ keyspaceMode: 'existing', selectedKeyspaceId: 'shared' });
        expect(getTableFormView(state, context())).toMatchObject({
            isSelectedKeyspaceShared: true,
            showDedicatedThroughputOption: true,
            showThroughput: false,
            throughput: undefined,
        });
        const dedicated = tableFormReducer(state, { type: 'setEnableDedicatedThroughput', value: true });
        expect(getTableFormView(dedicated, context()).throughput).toEqual({ mode: 'autoscale', maxThroughput: 4000 });
    });

    it('hides throughput on serverless accounts', () => {
        const ctx = context({ account: account({ capacityMode: 'Serverless' }) });
        expect(getTableFormView(filled({}, ctx), ctx)).toMatchObject({ showThroughput: false, throughput: undefined });
    });

    it('clears the selection when switching back to create new', () => {
        const state = tableFormReducer(filled({ keyspaceMode: 'existing', selectedKeyspaceId: 'shared' }), {
            type: 'setKeyspaceMode',
            mode: 'new',
        });
        expect(state.selectedKeyspaceId).toBe('');
    });

    it('requires a selected keyspace (deviation 9) and the cost acknowledgement above 100,000 RU/s', () => {
        expect(validateTableForm(filled({ keyspaceMode: 'existing' }), context()).form).toBe(
            'validation.selectExistingKeyspace',
        );
        const expensive = filled({ throughputValue: 200000 });
        expect(validateTableForm(expensive, context()).form).toBe('addCollection.acknowledgeSpendErrorMonthly');
        // Deviation 4: the acknowledgement is form state, so it survives later edits.
        const acknowledged = tableFormReducer(
            tableFormReducer(expensive, { type: 'setCostAcknowledged', value: true }),
            {
                type: 'setTableId',
                value: 't2',
            },
        );
        expect(validateTableForm(acknowledged, context()).isValid).toBe(true);
    });

    it("validates ids with Data Explorer's rule and only warns about non-CQL names (C16)", () => {
        const errors = validateTableForm(filled({ newKeyspaceId: 'bad/', tableId: '1table' }), context());
        expect(errors.newKeyspaceId).toBe('validation.idInvalid');
        expect(errors.tableId).toBeUndefined();
        expect(errors.tableIdWarning).toBe('validation.cqlIdentifierWarning');
        expect(validateTableForm(filled({ tableId: '' }), context()).tableId).toBe('validation.idRequired');
    });

    it('sends the column definitions as typed on the proxy path (C15) and parses them on the ARM path', () => {
        const schemaText = '(a int, s text static, b int, PRIMARY KEY (a, b))';
        const proxyErrors = validateTableForm(filled({ schemaText }), context());
        expect(proxyErrors.schema).toEqual([]);
        expect(proxyErrors.isValid).toBe(true);
        expect(buildCreateTableInput(filled({ schemaText }), context())).toEqual({
            keyspace: { id: 'ks1', isNew: true },
            tableId: 't1',
            schemaText,
            schema: undefined,
            throughput: { mode: 'autoscale', maxThroughput: 4000 },
        });

        const arm = context({ tableTransport: 'arm' });
        const armErrors = validateTableForm(filled({ schemaText }, arm), arm);
        expect(armErrors.form).toBe('addTable.schemaInvalid');
        expect(armErrors.schema.map((error) => error.key)).toEqual(['schema.staticNotSupported']);
        expect(buildCreateTableInput(filled({}, arm), arm).schema?.partitionKeys).toEqual(['userid']);
    });

    it('trims both ids (deviation 3)', () => {
        expect(buildCreateTableInput(filled({ newKeyspaceId: ' ks1 ', tableId: ' t1 ' }), context())).toMatchObject({
            keyspace: { id: 'ks1' },
            tableId: 't1',
        });
    });
});
