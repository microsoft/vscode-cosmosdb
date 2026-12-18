/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { isCassandraAccount, toCassandraAccountSnapshot } from '../../../src/cassandra/core/index.js';
import { isGremlinAccount, toGremlinAccountSnapshot } from '../../../src/gremlin/core/index.js';
import { isMongoAccount } from '../../../src/mongo/core/index.js';
import { isNoSqlAccount } from '../../../src/nosql/core/index.js';
import {
    buildCreateTableInput,
    createInitialTableFormState,
    getTableFormView,
    isTablesAccount,
    tableFormReducer,
    toTablesAccountSnapshot,
    validateTableForm,
    type AccountSnapshot,
    type TableFormAction,
    type TableFormContext,
    type TableFormState,
} from '../../../src/tables/core/index.js';

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Tables',
    capabilities: ['EnableTable'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const sharedOffer = { id: 'o', manualThroughput: 400, offerReplacePending: false };

const context = (overrides: Partial<TableFormContext> = {}): TableFormContext => ({
    account: account(),
    tablesDb: { exists: true, isShared: false, isSharedKnown: true },
    tables: [],
    ...overrides,
});

const shared = (overrides: Partial<TableFormContext> = {}): TableFormContext =>
    context({ tablesDb: { exists: true, isShared: true, isSharedKnown: true, offer: sharedOffer }, ...overrides });

const apply = (state: TableFormState, ...actions: TableFormAction[]): TableFormState =>
    actions.reduce(tableFormReducer, state);

const valid = (ctx: TableFormContext = context()): TableFormState =>
    apply(createInitialTableFormState(ctx), { type: 'setTableId', value: 't1' });

const withCapabilities = (...names: string[]) => ({ properties: { capabilities: names.map((name) => ({ name })) } });

describe('account', () => {
    it("follows Data Explorer's apiType() order", () => {
        expect(isTablesAccount(withCapabilities('EnableTable'))).toBe(true);
        expect(isTablesAccount(withCapabilities('EnableTable', 'EnableServerless'))).toBe(true);
        expect(isTablesAccount(withCapabilities('EnableCassandra', 'EnableTable'))).toBe(false);
        expect(isTablesAccount(withCapabilities('EnableGremlin', 'EnableTable'))).toBe(false);
        expect(isTablesAccount(withCapabilities('EnableMongo', 'EnableTable'))).toBe(false);
        expect(isTablesAccount(withCapabilities('EnableGremlin'))).toBe(false);
        expect(isTablesAccount({ kind: 'GlobalDocumentDB' })).toBe(false);
    });

    it('refuses other accounts with NotTablesAccount, and NoSQL and Mongo refuse Tables', () => {
        expect(() => toTablesAccountSnapshot(withCapabilities('EnableGremlin'))).toThrow(
            expect.objectContaining({ code: 'NotTablesAccount' }),
        );
        expect(toTablesAccountSnapshot(withCapabilities('EnableTable')).apiKind).toBe('Tables');
        expect(isNoSqlAccount(withCapabilities('EnableTable'))).toBe(false);
        expect(isMongoAccount(withCapabilities('EnableTable'))).toBe(false);
    });

    it('F6: the Gremlin and Cassandra guards refuse an account that also has EnableTable', () => {
        expect(isGremlinAccount(withCapabilities('EnableGremlin'))).toBe(true);
        expect(isGremlinAccount(withCapabilities('EnableGremlin', 'EnableTable'))).toBe(false);
        expect(() => toGremlinAccountSnapshot(withCapabilities('EnableGremlin', 'EnableTable'))).toThrow(
            expect.objectContaining({ code: 'NotGremlinAccount' }),
        );
        expect(isCassandraAccount(withCapabilities('EnableCassandra'))).toBe(true);
        expect(isCassandraAccount(withCapabilities('EnableCassandra', 'EnableTable'))).toBe(false);
        expect(() => toCassandraAccountSnapshot(withCapabilities('EnableCassandra', 'EnableTable'))).toThrow(
            expect.objectContaining({ code: 'NotCassandraAccount' }),
        );
        expect(isTablesAccount(withCapabilities('EnableTable'))).toBe(true);
    });
});

describe('initial state and reducer', () => {
    it("starts with autoscale at Data Explorer's default and indexing on", () => {
        expect(createInitialTableFormState(context())).toEqual({
            tableId: '',
            enableIndexing: true,
            enableDedicatedThroughput: false,
            throughputMode: 'autoscale',
            throughputValue: 4000,
            isCostAcknowledged: false,
        });
        expect(
            createInitialTableFormState(context({ account: account({ enableFreeTier: true }) })).throughputValue,
        ).toBe(1000);
        expect(
            createInitialTableFormState(context({ account: account({ workloadType: 'Production' }) })).throughputValue,
        ).toBe(10000);
    });

    it('switching to manual resets the value to 400; back to autoscale uses the default', () => {
        const manual = apply(valid(), { type: 'setThroughputMode', mode: 'manual', defaultAutoscaleThroughput: 4000 });
        expect(manual.throughputValue).toBe(400);
        expect(
            apply(manual, { type: 'setThroughputMode', mode: 'autoscale', defaultAutoscaleThroughput: 4000 })
                .throughputValue,
        ).toBe(4000);
    });
});

describe('view (Data Explorer visibility rules, TablesDB fixed)', () => {
    it('non-shared TablesDB: throughput shown, no dedicated checkbox, no indexing choice', () => {
        const view = getTableFormView(valid(), context());
        expect(view).toMatchObject({
            showThroughput: true,
            showDedicatedThroughputOption: false,
            showIndexingOptions: false,
            throughput: { mode: 'autoscale', maxThroughput: 4000 },
        });
    });

    it('shared TablesDB: dedicated checkbox; throughput only when it is checked', () => {
        const ctx = shared();
        expect(getTableFormView(valid(ctx), ctx)).toMatchObject({
            isTablesDbShared: true,
            showDedicatedThroughputOption: true,
            showThroughput: false,
            throughput: undefined,
        });
        const dedicated = apply(valid(ctx), { type: 'setEnableDedicatedThroughput', value: true });
        expect(getTableFormView(dedicated, ctx).showThroughput).toBe(true);
    });

    it('free-tier indexing choice only on a free-tier account with a shared TablesDB, on every transport (K6)', () => {
        expect(
            getTableFormView(valid(), context({ account: account({ enableFreeTier: true }) })).showIndexingOptions,
        ).toBe(false);
        const ctx = shared({ account: account({ enableFreeTier: true }) });
        expect(getTableFormView(valid(ctx), ctx).showIndexingOptions).toBe(true);
    });

    it('serverless: no throughput and no dedicated checkbox, even with a shared TablesDB', () => {
        const ctx = shared({ account: account({ capacityMode: 'Serverless' }) });
        expect(getTableFormView(valid(ctx), ctx)).toMatchObject({
            isServerless: true,
            showThroughput: false,
            showDedicatedThroughputOption: false,
        });
    });
});

describe('validation (Data Explorer order)', () => {
    it('requires a valid table id', () => {
        const ctx = context();
        expect(validateTableForm(createInitialTableFormState(ctx), ctx)).toMatchObject({
            tableId: 'validation.idRequired',
            isValid: false,
        });
        expect(validateTableForm(apply(valid(), { type: 'setTableId', value: 'a/b' }), ctx).tableId).toBe(
            'validation.idInvalid',
        );
        expect(validateTableForm(apply(valid(), { type: 'setTableId', value: '  ' }), ctx).tableId).toBe(
            'validation.idRequired',
        );
    });

    it.each([
        ['manual', 10000, true],
        ['manual', 10100, false],
        ['autoscale', 10000, true],
        ['autoscale', 11000, false],
    ] as const)('10,000 RU/s create-time cap (T3, K1): %s %d valid=%s', (mode, value, isValid) => {
        const state = apply(
            valid(),
            { type: 'setThroughputMode', mode, defaultAutoscaleThroughput: 4000 },
            { type: 'setThroughputValue', value },
        );
        const errors = validateTableForm(state, context());
        expect(errors.isValid).toBe(isValid);
        expect(getTableFormView(state, context()).unshardedCapExceeded).toBe(!isValid);
        if (!isValid) {
            // oxlint-disable-next-line vitest/no-conditional-expect
            expect(errors.form).toBe('addCollection.unshardedMaxRuError');
            // oxlint-disable-next-line vitest/no-conditional-expect
            expect(errors.throughput).toBe('addCollection.unshardedMaxRuError');
        }
    });

    it('the cost acknowledgement comes before the unsharded cap', () => {
        const state = apply(
            valid(),
            { type: 'setThroughputMode', mode: 'manual', defaultAutoscaleThroughput: 4000 },
            { type: 'setThroughputValue', value: 200000 },
        );
        expect(validateTableForm(state, context()).form).toBe('addCollection.acknowledgeSpendErrorDaily');
        expect(validateTableForm(apply(state, { type: 'setCostAcknowledged', value: true }), context()).form).toBe(
            'addCollection.unshardedMaxRuError',
        );
    });

    it('the account throughput cap blocks', () => {
        const ctx = context({
            account: account({ totalThroughputLimit: 5000, locationCount: 2 }),
            provisionedThroughput: 1000,
        });
        const state = apply(valid(ctx), { type: 'setThroughputValue', value: 4000 });
        expect(getTableFormView(state, ctx).throughputCap).toEqual({
            exceeded: true,
            cap: 5000,
            projectedTotal: 10000,
        });
        expect(validateTableForm(state, ctx).throughput).toBe('throughput.capExceededError');
    });

    it('range errors: autoscale multiple of 1000, manual at least 400 in steps of 100', () => {
        expect(
            validateTableForm(apply(valid(), { type: 'setThroughputValue', value: 1500 }), context()).throughput,
        ).toBe('validation.autoscaleInvalid');
        const manual = apply(valid(), { type: 'setThroughputMode', mode: 'manual', defaultAutoscaleThroughput: 4000 });
        expect(validateTableForm(apply(manual, { type: 'setThroughputValue', value: 300 }), context()).throughput).toBe(
            'validation.throughputBelowMinimum',
        );
        expect(validateTableForm(apply(manual, { type: 'setThroughputValue', value: 450 }), context()).throughput).toBe(
            'validation.manualStep',
        );
    });
});

describe('submit mapping', () => {
    it('trims the id; shared TablesDB without dedicated throughput has no throughput', () => {
        const ctx = shared();
        expect(buildCreateTableInput(apply(valid(ctx), { type: 'setTableId', value: ' t1 ' }), ctx)).toMatchObject({
            tableId: 't1',
            throughput: undefined,
            hasSharedThroughput: true,
        });
    });
});

describe('Quick start pre-fill', () => {
    it('pre-fills SampleTable with dedicated autoscale throughput at the Quick start default', () => {
        const ctx = context({ isQuickstart: true });
        const state = createInitialTableFormState(ctx);
        expect(state).toMatchObject({
            tableId: 'SampleTable',
            enableDedicatedThroughput: false,
            throughputMode: 'autoscale',
            throughputValue: 1000,
        });
        expect(createInitialTableFormState(context()).throughputValue).toBe(4000);
        expect(buildCreateTableInput(state, ctx)).toMatchObject({
            tableId: 'SampleTable',
            throughput: { mode: 'autoscale', maxThroughput: 1000 },
            hasSharedThroughput: false,
        });
    });

    it('opts into dedicated throughput under a shared TablesDB so the pre-filled value applies', () => {
        const ctx = shared({ isQuickstart: true });
        const state = createInitialTableFormState(ctx);
        expect(state.enableDedicatedThroughput).toBe(true);
        expect(getTableFormView(state, ctx).showThroughput).toBe(true);
        expect(buildCreateTableInput(state, ctx)).toMatchObject({
            throughput: { mode: 'autoscale', maxThroughput: 1000 },
            hasSharedThroughput: false,
        });
    });

    it('sends no throughput on a serverless account', () => {
        const ctx = context({
            isQuickstart: true,
            account: account({ capabilities: ['EnableTable', 'EnableServerless'], capacityMode: 'Serverless' }),
        });
        const state = createInitialTableFormState(ctx);
        expect(state.tableId).toBe('SampleTable');
        expect(buildCreateTableInput(state, ctx).throughput).toBeUndefined();
    });
});
