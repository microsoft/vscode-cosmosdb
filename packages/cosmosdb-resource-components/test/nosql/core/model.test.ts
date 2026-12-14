/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    buildCreateContainerInput,
    buildCreateDatabaseInput,
    containerFormReducer,
    createInitialContainerFormState,
    getContainerFormView,
    setVectorEntryIndexType,
    validateContainerForm,
    validateDatabaseForm,
    type AccountSnapshot,
    type ContainerFormAction,
    type ContainerFormContext,
    type ContainerFormState,
} from '../../../src/nosql/core/index.js';
import { checkThroughputCap } from '../../../src/shared/core/logic/throughput.js';

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'SQL',
    capabilities: [],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const context = (overrides: Partial<ContainerFormContext> = {}): ContainerFormContext => ({
    account: account(),
    databases: [
        { id: 'dedicated' },
        { id: 'shared', offer: { id: 'o', manualThroughput: 400, offerReplacePending: false } },
    ],
    ...overrides,
});

const apply = (state: ContainerFormState, ...actions: ContainerFormAction[]): ContainerFormState =>
    actions.reduce(containerFormReducer, state);

describe('container form defaults', () => {
    it('starts in create-new mode with autoscale defaults by workload type', () => {
        expect(createInitialContainerFormState(context())).toMatchObject({
            databaseMode: 'new',
            throughputMode: 'autoscale',
            throughputValue: 4000,
            partitionKeyPaths: [''],
            enableIndexing: true,
        });
        expect(
            createInitialContainerFormState(context({ account: account({ workloadType: 'Production' }) }))
                .throughputValue,
        ).toBe(10000);
        expect(
            createInitialContainerFormState(context({ account: account({ enableFreeTier: true }) })).throughputValue,
        ).toBe(1000);
    });

    it('preselects a database and applies partition key feature flags', () => {
        const state = createInitialContainerFormState(context({ featureFlags: { partitionKeyDefault: true } }), {
            initialDatabaseId: 'shared',
        });
        expect(state).toMatchObject({
            databaseMode: 'existing',
            selectedDatabaseId: 'shared',
            partitionKeyPaths: ['/id'],
        });
    });
});

describe('container form view', () => {
    it('hides container throughput for a shared database until dedicated throughput is chosen', () => {
        const ctx = context();
        let state = apply(
            createInitialContainerFormState(ctx),
            { type: 'setDatabaseMode', mode: 'existing' },
            { type: 'selectDatabase', databaseId: 'shared' },
        );
        expect(getContainerFormView(state, ctx)).toMatchObject({
            isSelectedDatabaseShared: true,
            showDedicatedThroughputOption: true,
            showThroughput: false,
            throughput: undefined,
        });
        state = apply(state, { type: 'setEnableDedicatedThroughput', value: true });
        expect(getContainerFormView(state, ctx)).toMatchObject({ showThroughput: true });
    });

    it('never shows throughput for serverless accounts but still offers vector search', () => {
        const ctx = context({ account: account({ capabilities: ['EnableServerless', 'EnableNoSQLVectorSearch'] }) });
        expect(getContainerFormView(createInitialContainerFormState(ctx), ctx)).toMatchObject({
            showThroughput: false,
            showVectorPolicy: true,
            throughput: undefined,
        });
    });

    it('shows analytical store only when Synapse Link is enabled and not on the emulator', () => {
        const synapse = context({ account: account({ enableAnalyticalStorage: true }) });
        expect(getContainerFormView(createInitialContainerFormState(synapse), synapse).showAnalyticalStore).toBe(true);
        expect(getContainerFormView(createInitialContainerFormState(context()), context()).showAnalyticalStore).toBe(
            false,
        );
        const emulator = { ...synapse, isEmulator: true };
        expect(getContainerFormView(createInitialContainerFormState(emulator), emulator).showAnalyticalStore).toBe(
            false,
        );
    });

    it('flags a throughput cap breach across regions', () => {
        const ctx = context({
            account: account({ totalThroughputLimit: 5000, locationCount: 2 }),
            provisionedThroughput: 2000,
        });
        const view = getContainerFormView(createInitialContainerFormState(ctx), ctx);
        expect(view.throughputCap).toEqual({ exceeded: true, cap: 5000, projectedTotal: 12000 });
        expect(validateContainerForm(createInitialContainerFormState(ctx), ctx).throughput).toBe(
            'throughput.capExceededError',
        );
    });

    it('compares requested throughput across all regions, including the cap boundary', () => {
        const args = { totalThroughputLimit: 5000, locationCount: 2, provisionedThroughput: 2000 };
        expect(checkThroughputCap({ ...args, requestedThroughput: 1000 })).toEqual({
            exceeded: true,
            cap: 5000,
            projectedTotal: 6000,
        });
        expect(checkThroughputCap({ ...args, requestedThroughput: 500 })).toEqual({ exceeded: false, cap: 5000 });
        expect(checkThroughputCap({ ...args, requestedThroughput: 400 })).toEqual({ exceeded: false, cap: 5000 });
        expect(checkThroughputCap({ ...args, totalThroughputLimit: -1, requestedThroughput: 1000 })).toEqual({
            exceeded: false,
        });
    });

    it('computes the cost estimate from read regions and multi-region writes', () => {
        const ctx = context({ account: account({ readLocationCount: 2, enableMultipleWriteLocations: true }) });
        const state = apply(createInitialContainerFormState(ctx), {
            type: 'setThroughputMode',
            mode: 'manual',
            defaultAutoscaleThroughput: 4000,
        });
        expect(getContainerFormView(state, ctx).costEstimate).toMatchObject({
            currencySign: '$',
            pricePerRu: 0.00016,
            hourly: '0.13',
            numberOfRegions: 2,
        });
    });
});

describe('container form reducer', () => {
    it("prefixes partition key paths with '/' as the user starts typing", () => {
        const state = apply(createInitialContainerFormState(context()), {
            type: 'setPartitionKeyPath',
            index: 0,
            value: 't',
        });
        expect(state.partitionKeyPaths).toEqual(['/t']);
    });

    it('allows up to two hierarchical sub-keys and clears them for hash v1', () => {
        let state = apply(
            createInitialContainerFormState(context()),
            { type: 'addPartitionKeyPath' },
            { type: 'addPartitionKeyPath' },
            { type: 'addPartitionKeyPath' },
        );
        expect(state.partitionKeyPaths).toHaveLength(3);
        state = apply(state, { type: 'setUseHashV1', value: true }, { type: 'addPartitionKeyPath' });
        expect(state.partitionKeyPaths).toHaveLength(1);
    });

    it('resets throughput to the mode default when switching modes', () => {
        const state = apply(
            createInitialContainerFormState(context()),
            { type: 'setThroughputValue', value: 7000 },
            { type: 'setThroughputMode', mode: 'manual', defaultAutoscaleThroughput: 4000 },
        );
        expect(state).toMatchObject({ throughputMode: 'manual', throughputValue: 400 });
    });

    it('applies the vector index-type side effects', () => {
        const entry = setVectorEntryIndexType(
            {
                path: '/v',
                dataType: 'float32',
                distanceFunction: 'cosine',
                dimensions: 3,
                indexType: 'none',
                quantizationByteSize: 8,
            },
            'diskANN',
        );
        expect(entry).toMatchObject({ indexType: 'diskANN', indexingSearchListSize: 100, quantizerType: 'spherical' });
        expect(entry.quantizationByteSize).toBeUndefined();
    });
});

describe('container form validation', () => {
    const filled = (ctx: ContainerFormContext) =>
        apply(
            createInitialContainerFormState(ctx),
            { type: 'setNewDatabaseId', value: 'db' },
            { type: 'setContainerId', value: 'c' },
            { type: 'setPartitionKeyPath', index: 0, value: '/pk' },
        );

    it('accepts a complete form', () => {
        const errors = validateContainerForm(filled(context()), context());
        expect(errors.isValid).toBe(true);
        expect(errors.form).toBeUndefined();
    });

    it('requires ids and partition key paths, and rejects invalid ids', () => {
        const errors = validateContainerForm(
            apply(createInitialContainerFormState(context()), { type: 'setContainerId', value: 'bad#id' }),
            context(),
        );
        expect(errors).toMatchObject({
            isValid: false,
            newDatabaseId: 'validation.idRequired',
            containerId: 'validation.idInvalid',
            partitionKeyPaths: ['validation.partitionKeyRequired'],
        });
    });

    it("reports form errors in Data Explorer's order", () => {
        const ctx = context({ account: account({ capabilities: ['EnableNoSQLVectorSearch'] }) });
        let state = apply(filled(ctx), { type: 'setDatabaseMode', mode: 'existing' });
        expect(validateContainerForm(state, ctx).form).toBe('validation.selectExistingDatabase');

        state = apply(filled(ctx), { type: 'setThroughputValue', value: 200000 });
        expect(validateContainerForm(state, ctx).form).toBe('addCollection.acknowledgeSpendErrorMonthly');

        state = apply(
            state,
            { type: 'setCostAcknowledged', value: true },
            {
                type: 'setVectorEntries',
                entries: [
                    { path: '', dataType: 'float32', distanceFunction: 'cosine', dimensions: 0, indexType: 'none' },
                ],
            },
        );
        expect(validateContainerForm(state, ctx).form).toBe('addCollection.vectorPolicyError');

        state = apply(filled(ctx), {
            type: 'setFullTextPolicy',
            policy: { defaultLanguage: 'en-US', fullTextPaths: [{ path: '/a' }, { path: '/a' }] },
            isValid: true,
        });
        expect(validateContainerForm(state, ctx).form).toBe('addCollection.fullTextSearchPolicyError');
    });

    it('enforces autoscale and manual throughput steps', () => {
        expect(
            validateContainerForm(apply(filled(context()), { type: 'setThroughputValue', value: 4500 }), context())
                .throughput,
        ).toBe('validation.autoscaleInvalid');
        const manual = apply(filled(context()), {
            type: 'setThroughputMode',
            mode: 'manual',
            defaultAutoscaleThroughput: 4000,
        });
        expect(
            validateContainerForm(apply(manual, { type: 'setThroughputValue', value: 450 }), context()).throughput,
        ).toBe('validation.manualStep');
        expect(
            validateContainerForm(apply(manual, { type: 'setThroughputValue', value: 300 }), context()).throughput,
        ).toBe('validation.throughputBelowMinimum');
    });
});

describe('buildCreateContainerInput', () => {
    it("produces the golden 'new database + every NoSQL feature' input from form state", () => {
        const golden = JSON.parse(
            readFileSync(new URL('../fixtures/golden/explorer-payloads.json', import.meta.url), 'utf8'),
        );
        const expected = golden.scenarios.find((scenario: { name: string }) =>
            scenario.name.startsWith('container: new database'),
        ).packageInput;
        const ctx = context({
            account: account({ capabilities: ['EnableNoSQLVectorSearch'], enableAnalyticalStorage: true }),
        });
        const state = apply(
            createInitialContainerFormState(ctx),
            { type: 'setNewDatabaseId', value: ' newdb ' },
            { type: 'setContainerId', value: 'c2' },
            { type: 'setPartitionKeyPath', index: 0, value: '/tenantId' },
            { type: 'addPartitionKeyPath' },
            { type: 'setPartitionKeyPath', index: 1, value: 'userId' },
            { type: 'addPartitionKeyPath' },
            { type: 'setPartitionKeyPath', index: 2, value: '/sessionId' },
            { type: 'addUniqueKey' },
            { type: 'setUniqueKey', index: 0, value: '/email' },
            { type: 'addUniqueKey' },
            { type: 'setUniqueKey', index: 1, value: '/firstName, /lastName' },
            { type: 'setEnableAnalyticalStore', value: true },
            {
                type: 'setVectorEntries',
                entries: [
                    setVectorEntryIndexType(
                        {
                            path: '/embedding',
                            dataType: 'float32',
                            dimensions: 1536,
                            distanceFunction: 'cosine',
                            indexType: 'none',
                        },
                        'diskANN',
                    ),
                    {
                        path: '/small',
                        dataType: 'float32',
                        dimensions: 128,
                        distanceFunction: 'euclidean',
                        indexType: 'none',
                    },
                ],
            },
            { type: 'setFullTextPolicy', policy: expected.fullTextPolicy, isValid: true },
        );
        expect(validateContainerForm(state, ctx).isValid).toBe(true);
        expect(JSON.parse(JSON.stringify(buildCreateContainerInput(state, ctx)))).toEqual(expected);
    });

    it('omits container throughput for an existing shared database and disables analytical store explicitly', () => {
        const ctx = context({ account: account({ enableAnalyticalStorage: true, enableFreeTier: true }) });
        const state = apply(
            createInitialContainerFormState(ctx, { initialDatabaseId: 'shared' }),
            { type: 'setContainerId', value: 'c3' },
            { type: 'setPartitionKeyPath', index: 0, value: '/legacy' },
            { type: 'setUseHashV1', value: true },
            { type: 'setEnableIndexing', value: false },
        );
        expect(getContainerFormView(state, ctx).showIndexingOptions).toBe(true);
        const input = buildCreateContainerInput(state, ctx);
        expect(input).toMatchObject({
            database: { id: 'shared', isNew: false },
            throughput: undefined,
            analyticalStorageTtl: 0,
            partitionKey: { paths: ['/legacy'], kind: 'Hash', version: undefined },
            indexingPolicy: { includedPaths: [], excludedPaths: [{ path: '/*' }], fullTextIndexes: [] },
        });
    });

    it('uses a 90-day analytical TTL behind the ttl90Days flag', () => {
        const ctx = context({ account: account({ enableAnalyticalStorage: true }), featureFlags: { ttl90Days: true } });
        const state = apply(createInitialContainerFormState(ctx), { type: 'setEnableAnalyticalStore', value: true });
        expect(buildCreateContainerInput(state, ctx).analyticalStorageTtl).toBe(7776000);
    });
});

describe('database form', () => {
    it('validates the id and submits it as typed', () => {
        expect(validateDatabaseForm({ databaseId: '' })).toEqual({
            databaseId: 'validation.idRequired',
            isValid: false,
        });
        expect(validateDatabaseForm({ databaseId: 'ends with space ' }).databaseId).toBe('validation.idInvalid');
        expect(validateDatabaseForm({ databaseId: 'db1' }).isValid).toBe(true);
        expect(buildCreateDatabaseInput({ databaseId: 'db1' })).toEqual({ databaseId: 'db1' });
    });
});
