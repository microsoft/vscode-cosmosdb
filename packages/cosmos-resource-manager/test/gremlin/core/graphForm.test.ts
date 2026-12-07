/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    buildCreateGraphInput,
    createInitialGraphFormState,
    getGraphFormView,
    graphFormReducer,
    isGremlinAccount,
    isReservedGraphPartitionKey,
    toGremlinAccountSnapshot,
    validateGraphForm,
    type AccountSnapshot,
    type GraphFormAction,
    type GraphFormContext,
    type GraphFormState,
} from '../../../src/gremlin/core/index.js';
import { isMongoAccount } from '../../../src/mongo/core/index.js';
import { isNoSqlAccount } from '../../../src/nosql/core/index.js';

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Gremlin',
    capabilities: ['EnableGremlin'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const context = (overrides: Partial<GraphFormContext> = {}): GraphFormContext => ({
    account: account(),
    databases: [
        { id: 'dedicated' },
        { id: 'shared', offer: { id: 'o', manualThroughput: 400, offerReplacePending: false } },
    ],
    ...overrides,
});

const apply = (state: GraphFormState, ...actions: GraphFormAction[]): GraphFormState =>
    actions.reduce(graphFormReducer, state);

const valid = (ctx: GraphFormContext = context()): GraphFormState =>
    apply(
        createInitialGraphFormState(ctx),
        { type: 'setNewDatabaseId', value: 'db1' },
        { type: 'setGraphId', value: 'g1' },
        { type: 'setPartitionKey', value: '/pk' },
    );

const withCapabilities = (...names: string[]) => ({ properties: { capabilities: names.map((name) => ({ name })) } });

describe('account', () => {
    it("follows Data Explorer's apiType() order", () => {
        expect(isGremlinAccount(withCapabilities('EnableGremlin'))).toBe(true);
        expect(isGremlinAccount(withCapabilities('EnableCassandra', 'EnableGremlin'))).toBe(false);
        expect(isGremlinAccount(withCapabilities('EnableGremlin', 'EnableMongo'))).toBe(true);
        expect(isGremlinAccount(withCapabilities('EnableMongo'))).toBe(false);
        expect(isGremlinAccount(withCapabilities('EnableTable'))).toBe(false);
        // F6 (Tables plan): an account that also has EnableTable is refused, unlike Explorer's apiType() order.
        expect(isGremlinAccount(withCapabilities('EnableGremlin', 'EnableTable'))).toBe(false);
        expect(isGremlinAccount({ kind: 'MongoDB' })).toBe(false);
        expect(isGremlinAccount({ kind: 'GlobalDocumentDB' })).toBe(false);
    });

    it('refuses other accounts with NotGremlinAccount, and the other entries refuse Gremlin', () => {
        expect(() => toGremlinAccountSnapshot(withCapabilities('EnableMongo'))).toThrow(
            expect.objectContaining({ code: 'NotGremlinAccount' }),
        );
        expect(toGremlinAccountSnapshot(withCapabilities('EnableGremlin')).apiKind).toBe('Gremlin');
        expect(isNoSqlAccount(withCapabilities('EnableGremlin'))).toBe(false);
        expect(isMongoAccount(withCapabilities('EnableGremlin'))).toBe(false);
    });
});

describe('reserved partition keys (F1, GR18)', () => {
    it.each(['/id', '/label', '/ID', '/Id', '/Label', '/LABEL', '/id ', ' /id', ' /label '])('blocks %j', (value) => {
        expect(isReservedGraphPartitionKey(value)).toBe(true);
    });

    it.each(['/identity', '/labels', '/idx', '/id/x', '/label/x', '/pk', ''])('allows %j', (value) => {
        expect(isReservedGraphPartitionKey(value)).toBe(false);
    });
});

describe('graph form model', () => {
    it('starts empty with no default partition key (K4) and preselects a database from the menu', () => {
        expect(createInitialGraphFormState(context())).toMatchObject({ databaseMode: 'new', partitionKey: '' });
        expect(createInitialGraphFormState(context(), { initialDatabaseId: 'shared' })).toMatchObject({
            databaseMode: 'existing',
            selectedDatabaseId: 'shared',
        });
    });

    it("applies Data Explorer's / auto-prefix only to the first character (K1)", () => {
        const state = createInitialGraphFormState(context());
        expect(apply(state, { type: 'setPartitionKey', value: 'p' }).partitionKey).toBe('/p');
        expect(apply(state, { type: 'setPartitionKey', value: '/p' }).partitionKey).toBe('/p');
        // Select all and type: the field is not empty, so no prefix is added.
        expect(
            apply(state, { type: 'setPartitionKey', value: 'p' }, { type: 'setPartitionKey', value: 'x' }).partitionKey,
        ).toBe('x');
    });

    it('shows throughput for a new or dedicated database, and the dedicated option and free-tier indexing for a shared one', () => {
        const ctx = context({ account: account({ enableFreeTier: true }) });
        const state = createInitialGraphFormState(ctx);
        expect(getGraphFormView(state, ctx)).toMatchObject({
            showThroughput: true,
            showDedicatedThroughputOption: false,
        });
        const shared = apply(
            state,
            { type: 'setDatabaseMode', mode: 'existing' },
            { type: 'selectDatabase', databaseId: 'shared' },
        );
        expect(getGraphFormView(shared, ctx)).toMatchObject({
            showThroughput: false,
            showDedicatedThroughputOption: true,
            showIndexingOptions: true,
        });
        expect(
            getGraphFormView(apply(shared, { type: 'setEnableDedicatedThroughput', value: true }), ctx).showThroughput,
        ).toBe(true);
        const dedicated = apply(
            state,
            { type: 'setDatabaseMode', mode: 'existing' },
            { type: 'selectDatabase', databaseId: 'dedicated' },
        );
        expect(getGraphFormView(dedicated, ctx)).toMatchObject({ showThroughput: true, showIndexingOptions: false });
    });

    it('serverless: no throughput and no dedicated option', () => {
        const ctx = context({ account: account({ capabilities: ['EnableGremlin', 'EnableServerless'] }) });
        const shared = apply(
            createInitialGraphFormState(ctx),
            { type: 'setDatabaseMode', mode: 'existing' },
            { type: 'selectDatabase', databaseId: 'shared' },
        );
        expect(getGraphFormView(createInitialGraphFormState(ctx), ctx).showThroughput).toBe(false);
        expect(getGraphFormView(shared, ctx).showDedicatedThroughputOption).toBe(false);
    });

    it("validates in Data Explorer's order: existing database, cost acknowledgement, then the reserved key (banner only)", () => {
        const ctx = context();
        const noDatabase = apply(valid(ctx), { type: 'setDatabaseMode', mode: 'existing' });
        expect(validateGraphForm(apply(noDatabase, { type: 'setPartitionKey', value: '/id' }), ctx).form).toBe(
            'validation.selectExistingDatabase',
        );
        const expensive = apply(valid(ctx), { type: 'setThroughputValue', value: 200000 });
        const reservedAndExpensive = apply(expensive, { type: 'setPartitionKey', value: '/label' });
        expect(validateGraphForm(reservedAndExpensive, ctx).form).toBe('addCollection.acknowledgeSpendErrorMonthly');
        const reserved = apply(valid(ctx), { type: 'setPartitionKey', value: '/ID' });
        const errors = validateGraphForm(reserved, ctx);
        expect(errors).toMatchObject({ form: 'validation.graphPartitionKeyReserved', isValid: false });
        expect(errors.partitionKey).toBeUndefined();
    });

    it('requires a partition key after trimming (GR16) and does not check segments (K2)', () => {
        const ctx = context();
        const blank = apply(valid(ctx), { type: 'setPartitionKey', value: '   ' });
        expect(validateGraphForm(blank, ctx).partitionKey).toBe('validation.partitionKeyRequired');
        const composite = apply(valid(ctx), { type: 'setPartitionKey', value: '/a/b' });
        expect(validateGraphForm(composite, ctx).isValid).toBe(true);
    });

    it('maps the submit like Data Explorer: trimmed ids and key, Hash v2, indexing policy, throughput (K3, K6)', () => {
        const ctx = context({ account: account({ enableFreeTier: true }) });
        const state = apply(
            createInitialGraphFormState(ctx),
            { type: 'setNewDatabaseId', value: ' db1 ' },
            { type: 'setGraphId', value: ' g1 ' },
            { type: 'setPartitionKey', value: '/x' },
            { type: 'setPartitionKey', value: ' /pk ' },
            { type: 'setThroughputMode', mode: 'manual', defaultAutoscaleThroughput: 1000 },
        );
        expect(buildCreateGraphInput(state, ctx)).toEqual({
            database: { id: 'db1', isNew: true },
            graphId: 'g1',
            partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
            indexingPolicy: expect.objectContaining({ includedPaths: [expect.objectContaining({ path: '/*' })] }),
            throughput: { mode: 'manual', throughput: 400 },
            hasSharedThroughput: false,
        });
        const offInShared = apply(
            state,
            { type: 'setDatabaseMode', mode: 'existing' },
            { type: 'selectDatabase', databaseId: 'shared' },
            { type: 'setEnableIndexing', value: false },
        );
        expect(buildCreateGraphInput(offInShared, ctx)).toMatchObject({
            database: { id: 'shared', isNew: false },
            indexingPolicy: { includedPaths: [], excludedPaths: [{ path: '/*' }] },
            throughput: undefined,
            hasSharedThroughput: true,
        });
        const composite = apply(state, { type: 'setPartitionKey', value: '/a/b' });
        expect(buildCreateGraphInput(composite, ctx).partitionKey.paths).toEqual(['/a/b']);
    });
});

describe('Quick start pre-fill', () => {
    it('pre-fills SampleDB, Persons, /name and manual 400 RU/s, and creates them unchanged', () => {
        const ctx = context({ isQuickstart: true });
        const state = createInitialGraphFormState(ctx);
        expect(state).toMatchObject({
            databaseMode: 'new',
            newDatabaseId: 'SampleDB',
            graphId: 'Persons',
            partitionKey: '/name',
            throughputMode: 'manual',
            throughputValue: 400,
        });
        expect(validateGraphForm(state, ctx).isValid).toBe(true);
        expect(buildCreateGraphInput(state, ctx)).toMatchObject({
            database: { id: 'SampleDB', isNew: true },
            graphId: 'Persons',
            partitionKey: { paths: ['/name'] },
            throughput: { mode: 'manual', throughput: 400 },
        });
    });

    it('keeps a preselected database and still pre-fills the graph', () => {
        const state = createInitialGraphFormState(context({ isQuickstart: true }), { initialDatabaseId: 'dedicated' });
        expect(state).toMatchObject({
            databaseMode: 'existing',
            newDatabaseId: '',
            selectedDatabaseId: 'dedicated',
            graphId: 'Persons',
            partitionKey: '/name',
        });
    });

    it('sends no throughput on serverless accounts', () => {
        const ctx = context({
            isQuickstart: true,
            account: account({ capabilities: ['EnableGremlin', 'EnableServerless'] }),
        });
        const state = createInitialGraphFormState(ctx);
        expect(getGraphFormView(state, ctx).showThroughput).toBe(false);
        expect(buildCreateGraphInput(state, ctx).throughput).toBeUndefined();
    });

    it('is the ordinary empty form without the flag', () => {
        expect(createInitialGraphFormState(context())).toMatchObject({
            newDatabaseId: '',
            graphId: '',
            partitionKey: '',
            throughputMode: 'autoscale',
        });
    });
});
