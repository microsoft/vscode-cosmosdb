/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    buildCreateCollectionInput,
    collectionFormReducer,
    createInitialCollectionFormState,
    getCollectionFormView,
    isMongoAccount,
    nextSampleDatabaseId,
    QuickstartDefaults,
    toMongoAccountSnapshot,
    validateCollectionForm,
    type AccountSnapshot,
    type ArmDatabaseAccount,
    type CollectionFormContext,
    type CollectionFormState,
} from '../../../src/mongo/core/index.js';

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Mongo',
    capabilities: ['EnableMongo'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const context = (overrides: Partial<CollectionFormContext> = {}): CollectionFormContext => ({
    account: account(),
    databases: [
        { id: 'plain' },
        { id: 'shared', offer: { id: 'o', manualThroughput: 400, offerReplacePending: false } },
    ],
    ...overrides,
});

const apply = (state: CollectionFormState, ...actions: Parameters<typeof collectionFormReducer>[1][]) =>
    actions.reduce(collectionFormReducer, state);

const arm = (kind: string | undefined, capabilities: string[] = []): ArmDatabaseAccount => ({
    kind,
    properties: { capabilities: capabilities.map((name) => ({ name })) },
});

describe('isMongoAccount (Data Explorer apiType order)', () => {
    it.each([
        ['EnableMongo', arm('GlobalDocumentDB', ['EnableMongo']), true],
        ['kind MongoDB (3.2)', arm('MongoDB'), true],
        ['kind Parse', arm('Parse'), true],
        ['EnableMongo wins over EnableTable', arm('GlobalDocumentDB', ['EnableTable', 'EnableMongo']), true],
        ['EnableCassandra wins', arm('MongoDB', ['EnableCassandra', 'EnableMongo']), false],
        ['EnableGremlin wins', arm('MongoDB', ['EnableGremlin']), false],
        ['EnableTable wins over the MongoDB kind', arm('MongoDB', ['EnableTable']), false],
        ['vCore', arm('VCoreMongo'), false],
        ['NoSQL', arm('GlobalDocumentDB'), false],
        ['no kind', arm(undefined), false],
    ])('%s', (_name, value, expected) => {
        expect(isMongoAccount(value)).toBe(expected);
    });

    it('refuses other accounts with NotMongoAccount', () => {
        expect(() => toMongoAccountSnapshot(arm('GlobalDocumentDB'))).toThrow(
            expect.objectContaining({ code: 'NotMongoAccount' }),
        );
        expect(toMongoAccountSnapshot(arm('MongoDB')).apiKind).toBe('Mongo');
    });
});

describe('collection form defaults and visibility', () => {
    it('starts sharded with an empty shard key, autoscale and the wildcard index checked (EnableMongo)', () => {
        const state = createInitialCollectionFormState(context());
        expect(state).toMatchObject({
            databaseMode: 'new',
            isSharded: true,
            shardKey: '',
            createWildcardIndex: true,
            enableIndexing: true,
            throughputMode: 'autoscale',
            throughputValue: 4000,
        });
        const view = getCollectionFormView(state, context());
        expect(view).toMatchObject({
            showSharding: true,
            showShardKey: true,
            showWildcardIndex: true,
            showThroughput: true,
            showDedicatedThroughputOption: false,
            showIndexingOptions: false,
            showAnalyticalStore: false,
        });
    });

    it('uses the _id / pk shard key defaults from the feature flags, without a leading slash', () => {
        expect(
            createInitialCollectionFormState(context({ featureFlags: { partitionKeyDefault: true } })).shardKey,
        ).toBe('_id');
        expect(
            createInitialCollectionFormState(context({ featureFlags: { partitionKeyDefault2: true } })).shardKey,
        ).toBe('pk');
        const flagged = context({ featureFlags: { partitionKeyDefault: true } });
        expect(getCollectionFormView(createInitialCollectionFormState(flagged), flagged).showShardKeySubtext).toBe(
            true,
        );
    });

    it('3.2 accounts: no Sharding choice, no wildcard checkbox (K7), unless the fixed-collection flag is set', () => {
        const old = context({ account: account({ capabilities: [] }) });
        const state = createInitialCollectionFormState(old);
        expect(state.createWildcardIndex).toBe(false);
        expect(getCollectionFormView(state, old)).toMatchObject({ showSharding: false, showWildcardIndex: false });
        const flagged = { ...old, featureFlags: { enableFixedCollectionWithSharedThroughput: true } };
        expect(getCollectionFormView(state, flagged).showSharding).toBe(true);
    });

    it('16 MB document support hides the wildcard checkbox and defaults it off', () => {
        const big = context({ account: account({ capabilities: ['EnableMongo', 'EnableMongo16MBDocumentSupport'] }) });
        const state = createInitialCollectionFormState(big);
        expect(state.createWildcardIndex).toBe(false);
        expect(getCollectionFormView(state, big).showWildcardIndex).toBe(false);
        expect(
            buildCreateCollectionInput(apply(state, { type: 'setCreateWildcardIndex', value: true }), big)
                .wildcardIndex,
        ).toBe(false);
    });

    it('keeps the typed shard key when toggling Unsharded and hides the shard key field', () => {
        const state = apply(
            createInitialCollectionFormState(context()),
            { type: 'setShardKey', value: 'pk' },
            { type: 'setSharded', value: false },
        );
        expect(state.shardKey).toBe('pk');
        expect(getCollectionFormView(state, context()).showShardKey).toBe(false);
        expect(apply(state, { type: 'setSharded', value: true }).shardKey).toBe('pk');
    });

    it('shared database: dedicated option and free-tier indexing radio; throughput only when dedicated', () => {
        const free = context({ account: account({ enableFreeTier: true }) });
        const state = apply(createInitialCollectionFormState(free, { initialDatabaseId: 'shared' }), {
            type: 'setShardKey',
            value: 'pk',
        });
        expect(getCollectionFormView(state, free)).toMatchObject({
            isSelectedDatabaseShared: true,
            showDedicatedThroughputOption: true,
            showIndexingOptions: true,
            showThroughput: false,
        });
        const dedicated = apply(state, { type: 'setEnableDedicatedThroughput', value: true });
        expect(getCollectionFormView(dedicated, free).showThroughput).toBe(true);
    });

    it('serverless: no throughput and no dedicated option', () => {
        const serverless = context({ account: account({ capabilities: ['EnableMongo', 'EnableServerless'] }) });
        const state = createInitialCollectionFormState(serverless, { initialDatabaseId: 'shared' });
        expect(getCollectionFormView(state, serverless)).toMatchObject({
            showThroughput: false,
            showDedicatedThroughputOption: false,
            throughput: undefined,
        });
    });

    it('analytical store shows with Synapse Link, not in the emulator', () => {
        const synapse = context({ account: account({ enableAnalyticalStorage: true }) });
        const state = createInitialCollectionFormState(synapse);
        expect(getCollectionFormView(state, synapse).showAnalyticalStore).toBe(true);
        expect(getCollectionFormView(state, { ...synapse, isEmulator: true }).showAnalyticalStore).toBe(false);
    });
});

describe('collection form validation (Data Explorer order)', () => {
    const filled = (ctx = context()) =>
        apply(
            createInitialCollectionFormState(ctx),
            { type: 'setNewDatabaseId', value: 'db' },
            { type: 'setCollectionId', value: 'coll' },
            { type: 'setShardKey', value: 'pk' },
        );

    it('is valid when filled', () => {
        expect(validateCollectionForm(filled(), context()).isValid).toBe(true);
    });

    it('requires a shard key when sharded, including whitespace-only keys (M16, not K11)', () => {
        expect(validateCollectionForm(apply(filled(), { type: 'setShardKey', value: '' }), context())).toMatchObject({
            shardKey: 'validation.shardKeyRequired',
            isValid: false,
        });
        expect(validateCollectionForm(apply(filled(), { type: 'setShardKey', value: '   ' }), context()).shardKey).toBe(
            'validation.shardKeyRequired',
        );
        const unsharded = apply(filled(), { type: 'setShardKey', value: '' }, { type: 'setSharded', value: false });
        expect(validateCollectionForm(unsharded, context()).isValid).toBe(true);
    });

    it('caps unsharded collections at 10,000 RU/s, for manual and autoscale', () => {
        const unsharded = apply(filled(), { type: 'setSharded', value: false });
        const autoscale = apply(unsharded, { type: 'setThroughputValue', value: 20000 });
        expect(validateCollectionForm(autoscale, context()).form).toBe('addCollection.unshardedMaxRuError');
        const manual = apply(
            unsharded,
            { type: 'setThroughputMode', mode: 'manual', defaultAutoscaleThroughput: 4000 },
            { type: 'setThroughputValue', value: 10100 },
        );
        expect(validateCollectionForm(manual, context()).form).toBe('addCollection.unshardedMaxRuError');
        expect(
            validateCollectionForm(apply(manual, { type: 'setThroughputValue', value: 10000 }), context()).isValid,
        ).toBe(true);
    });

    it('checks select-existing first, then the cost acknowledgement, then the unsharded cap', () => {
        const existing = apply(filled(), { type: 'setDatabaseMode', mode: 'existing' });
        expect(validateCollectionForm(existing, context()).form).toBe('validation.selectExistingDatabase');
        const expensive = apply(
            filled(),
            { type: 'setSharded', value: false },
            { type: 'setThroughputValue', value: 200000 },
        );
        expect(validateCollectionForm(expensive, context()).form).toBe('addCollection.acknowledgeSpendErrorMonthly');
        expect(
            validateCollectionForm(apply(expensive, { type: 'setCostAcknowledged', value: true }), context()).form,
        ).toBe('addCollection.unshardedMaxRuError');
    });

    it('does not validate hidden throughput (K16 not reproduced)', () => {
        const shared = apply(
            createInitialCollectionFormState(context(), { initialDatabaseId: 'shared' }),
            { type: 'setCollectionId', value: 'coll' },
            { type: 'setSharded', value: false },
            { type: 'setThroughputValue', value: 200000 },
        );
        expect(validateCollectionForm(shared, context()).isValid).toBe(true);
    });
});

describe('buildCreateCollectionInput (Data Explorer submit mapping)', () => {
    it('trims ids and the shard key, and maps shared throughput', () => {
        const ctx = context({ account: account({ enableAnalyticalStorage: true }), featureFlags: { ttl90Days: true } });
        const state = apply(
            createInitialCollectionFormState(ctx),
            { type: 'setNewDatabaseId', value: ' db ' },
            { type: 'setCollectionId', value: ' coll ' },
            { type: 'setShardKey', value: ' pk ' },
            { type: 'setEnableAnalyticalStore', value: true },
        );
        expect(buildCreateCollectionInput(state, ctx)).toEqual({
            database: { id: 'db', isNew: true },
            collectionId: 'coll',
            shardKey: 'pk',
            throughput: { mode: 'autoscale', maxThroughput: 4000 },
            hasSharedThroughput: false,
            wildcardIndex: true,
            analyticalStorageTtl: 7776000,
        });

        const shared = apply(
            createInitialCollectionFormState(context(), { initialDatabaseId: 'shared' }),
            { type: 'setCollectionId', value: 'c' },
            { type: 'setSharded', value: false },
            { type: 'setCreateWildcardIndex', value: false },
        );
        expect(buildCreateCollectionInput(shared, context())).toEqual({
            database: { id: 'shared', isNew: false },
            collectionId: 'c',
            shardKey: undefined,
            throughput: undefined,
            hasSharedThroughput: true,
            wildcardIndex: false,
            analyticalStorageTtl: undefined,
        });
    });
});

describe('Quick start', () => {
    it('nextSampleDatabaseId: SampleDB when free, else the first free SampleDB<n> (case-insensitive)', () => {
        expect(QuickstartDefaults).toEqual({
            databaseId: 'SampleDB',
            collectionId: 'SampleCollection',
            shardKey: 'categoryId',
            autoscaleMaxThroughput: 1000,
        });
        expect(nextSampleDatabaseId([])).toBe('SampleDB');
        expect(nextSampleDatabaseId(['SampleDB2', 'SampleDBx'])).toBe('SampleDB');
        expect(nextSampleDatabaseId(['SampleDB'])).toBe('SampleDB1');
        expect(nextSampleDatabaseId(['SampleDB', 'SampleDB1'])).toBe('SampleDB2');
        expect(nextSampleDatabaseId(['SampleDB', 'SampleDB2'])).toBe('SampleDB1');
        expect(nextSampleDatabaseId(['sampledb', 'SAMPLEDB1'])).toBe('SampleDB2');
    });

    it('without a preselected database: a new sample database, SampleCollection on categoryId, autoscale 1000', () => {
        const quickstart = context({
            isQuickstart: true,
            databases: [{ id: 'SampleDB' }, { id: 'SampleDB1' }, { id: 'plain' }],
        });
        const state = createInitialCollectionFormState(quickstart);
        expect(state).toMatchObject({
            databaseMode: 'new',
            newDatabaseId: 'SampleDB2',
            selectedDatabaseId: '',
            collectionId: 'SampleCollection',
            isSharded: true,
            shardKey: 'categoryId',
            enableDedicatedThroughput: false,
            createWildcardIndex: true,
            throughputMode: 'autoscale',
            throughputValue: 1000,
        });
        expect(validateCollectionForm(state, quickstart).isValid).toBe(true);
        expect(buildCreateCollectionInput(state, quickstart)).toEqual({
            database: { id: 'SampleDB2', isNew: true },
            collectionId: 'SampleCollection',
            shardKey: 'categoryId',
            throughput: { mode: 'autoscale', maxThroughput: 1000 },
            hasSharedThroughput: false,
            wildcardIndex: true,
            analyticalStorageTtl: undefined,
        });
    });

    it('with a preselected database: keeps it under Use existing and pre-fills the collection, key and throughput', () => {
        const quickstart = context({ isQuickstart: true });
        const state = createInitialCollectionFormState(quickstart, { initialDatabaseId: 'plain' });
        expect(state).toMatchObject({
            databaseMode: 'existing',
            newDatabaseId: '',
            selectedDatabaseId: 'plain',
            collectionId: 'SampleCollection',
            shardKey: 'categoryId',
            throughputMode: 'autoscale',
            throughputValue: 1000,
        });
        expect(buildCreateCollectionInput(state, quickstart)).toMatchObject({
            database: { id: 'plain', isNew: false },
            shardKey: 'categoryId',
            throughput: { mode: 'autoscale', maxThroughput: 1000 },
        });
    });

    it('serverless: no throughput is shown or submitted', () => {
        const serverless = context({
            isQuickstart: true,
            account: account({ capabilities: ['EnableMongo', 'EnableServerless'] }),
        });
        const state = createInitialCollectionFormState(serverless);
        expect(getCollectionFormView(state, serverless).showThroughput).toBe(false);
        expect(buildCreateCollectionInput(state, serverless)).toMatchObject({
            database: { id: 'SampleDB', isNew: true },
            collectionId: 'SampleCollection',
            shardKey: 'categoryId',
            throughput: undefined,
        });
    });

    it('is not applied outside quick start', () => {
        const state = createInitialCollectionFormState(context({ databases: [] }));
        expect(state).toMatchObject({ newDatabaseId: '', collectionId: '', shardKey: '' });
    });
});
