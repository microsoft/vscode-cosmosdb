/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import {
    assessPartitionKey,
    composePartitionKeyPaths,
    computeCostEstimate,
    containerFormReducer,
    createRuleBasedPartitionKeyAdvisor,
    createTranslator,
    getHierarchicalLevels,
    getPartitionKeyAdvisorScenarios,
    getThroughputSummary,
    hasFinalIdLevel,
    recommendPartitionKey,
    type ContainerFormState,
} from '../../../src/nosql/core/index.js';

const t = createTranslator();

describe('assessPartitionKey (New Container guardrails)', () => {
    it.each([
        [[''], 'empty', 'error', 'Enter a property path.'],
        [['  '], 'empty', 'error', 'Enter a property path.'],
        [['/createdAt'], 'hotPartition', 'error', 'This key can create a hot partition.'],
        [['/event_timestamp'], 'hotPartition', 'error', 'This key can create a hot partition.'],
        [['/orderDate'], 'hotPartition', 'error', 'This key can create a hot partition.'],
        [['/sequence'], 'hotPartition', 'error', 'This key can create a hot partition.'],
        [['/index'], 'hotPartition', 'error', 'This key can create a hot partition.'],
        [['/type'], 'lowCardinality', 'error', 'This key has too few possible values.'],
        [['/Status'], 'lowCardinality', 'error', 'This key has too few possible values.'],
        [['/region', '/id'], 'lowCardinality', 'error', 'This key has too few possible values.'],
        [['/id'], 'idKey', 'success', 'This key distributes independent items well.'],
        [['/id', '/x'], 'idKey', 'success', 'This key distributes independent items well.'],
        [['/tenantId', '/id'], 'growthProtection', 'warning', 'Growth protection added.'],
        [['/tenantId', '/userId', '/id'], 'growthProtection', 'warning', 'Growth protection added.'],
        [['/tenantId'], 'noRisk', 'success', 'No common key risks detected.'],
        [['/categoryId'], 'noRisk', 'success', 'No common key risks detected.'],
        [['/address/zipCode'], 'noRisk', 'success', 'No common key risks detected.'],
    ] as const)('%j is %s (%s)', (paths, kind, severity, title) => {
        const result = assessPartitionKey(paths);
        expect(result).toMatchObject({ kind, severity, blocking: severity === 'error' });
        expect(t(result.title)).toBe(title);
    });

    it('only assesses the first path', () => {
        expect(assessPartitionKey(['/deviceId', '/timeBucket', '/id']).kind).toBe('growthProtection');
    });

    // Known false positives of the prototype's suffix rule, ported as designed (see the plan's risk list).
    it.each(['/runtime', '/candidate', '/mandate', '/lifetime'])('flags %s as time-like', (path) => {
        expect(assessPartitionKey([path]).kind).toBe('hotPartition');
    });
});

describe('hierarchical partition key helpers', () => {
    it('derives the final /id level and the user levels', () => {
        expect(hasFinalIdLevel(['/id'])).toBe(false);
        expect(hasFinalIdLevel(['/a', '/id'])).toBe(true);
        expect(getHierarchicalLevels(['/a', '/b', '/id'])).toEqual(['/b']);
        expect(getHierarchicalLevels(['/a', '/b', '/c'])).toEqual(['/b', '/c']);
    });

    it('keeps the final /id last and caps the paths', () => {
        expect(composePartitionKeyPaths('/a', ['/b'], true)).toEqual(['/a', '/b', '/id']);
        expect(composePartitionKeyPaths('/a', ['/b', '/c'], true)).toEqual(['/a', '/b', '/c']);
    });
});

describe('setPartitionKeyPaths', () => {
    const base = { partitionKeyPaths: ['/a'], useHashV1: false } as ContainerFormState;

    it('sets the paths, trimming only the sub-partition keys', () => {
        const next = containerFormReducer(base, { type: 'setPartitionKeyPaths', paths: ['/first ', ' /b ', '/id'] });
        expect(next.partitionKeyPaths).toEqual(['/first ', '/b', '/id']);
    });

    it('caps at three paths, keeps one entry and drops levels with the legacy SDK option', () => {
        expect(
            containerFormReducer(base, { type: 'setPartitionKeyPaths', paths: ['/a', '/b', '/c', '/d'] })
                .partitionKeyPaths,
        ).toEqual(['/a', '/b', '/c']);
        expect(containerFormReducer(base, { type: 'setPartitionKeyPaths', paths: [] }).partitionKeyPaths).toEqual(['']);
        expect(
            containerFormReducer({ ...base, useHashV1: true }, { type: 'setPartitionKeyPaths', paths: ['/a', '/id'] })
                .partitionKeyPaths,
        ).toEqual(['/a']);
    });
});

describe('rule-based partition key advisor', () => {
    it.each([
        ['multiTenant', ['/tenantId', '/id']],
        ['iot', ['/deviceId', '/timeBucket', '/id']],
        ['productCatalog', ['/categoryId', '/productId']],
        ['chatMessages', ['/sessionId']],
        ['orders', ['/customerId', '/orderId']],
        ['inventoryMovements', ['/skuId', '/warehouseId', '/movementId']],
    ])("recommends the prototype's key for the %s scenario", (id, paths) => {
        const scenario = getPartitionKeyAdvisorScenarios(t).find((item) => item.id === id);
        expect(scenario).toBeTruthy();
        expect(recommendPartitionKey(scenario?.prompt ?? '', t).paths).toEqual(paths);
    });

    it("returns the prototype's copy and falls back to /id", () => {
        expect(recommendPartitionKey('multi-tenant app', t)).toEqual({
            paths: ['/tenantId', '/id'],
            tags: ['tenant-scoped queries', 'large tenants', 'noisy-neighbor protection'],
            why: 'Tenant queries target the first-level prefix while /id lets large or hot tenants spread across child partitions.',
            watchFor: 'Multi-item transactions must share the complete /tenantId + /id value.',
        });
        const prefill = t('createContainer.advisor.prefill', { path: '/id' });
        expect(recommendPartitionKey(prefill, t).paths).toEqual(['/id']);
    });

    it('never recommends a key the guardrails would block', () => {
        const prompts = [
            'telemetry',
            'inventory movement',
            'catalog',
            'chat',
            'order',
            'ledger',
            'chunks',
            'leaderboard',
            'event stream',
            'click event',
            'site listing',
            'stock level',
            'reservation',
            'line item',
            'user profile',
            'customer record',
            'tenant',
            'something else',
        ];
        for (const prompt of prompts) {
            expect(assessPartitionKey(recommendPartitionKey(prompt, t).paths).blocking).toBe(false);
        }
    });

    it('honours an aborted signal', async () => {
        const controller = new AbortController();
        controller.abort();
        const advisor = createRuleBasedPartitionKeyAdvisor(t);
        const request = { description: 'orders', currentPaths: [''], containerId: '', databaseId: '' };
        await expect(advisor.recommend(request, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        await expect(advisor.recommend(request, new AbortController().signal)).resolves.toMatchObject({
            paths: ['/customerId', '/orderId'],
        });
    });
});

describe('getThroughputSummary', () => {
    const estimate = (isAutoscale: boolean, requestUnits: number, numberOfRegions = 1, serverId?: string) =>
        computeCostEstimate({ serverId, requestUnits, numberOfRegions, multimasterEnabled: false, isAutoscale });

    it("matches the prototype's autoscale summary and cost range", () => {
        expect(getThroughputSummary(t, { mode: 'autoscale', value: 1000, costEstimate: estimate(true, 1000) })).toEqual(
            {
                summary: `Autoscale up to ${(1000).toLocaleString()} RU/s`,
                note: 'Estimated: $8.76\u2013$87.60/month \u00b7 1 region',
            },
        );
    });

    it('summarises manual throughput with the manual rate, regions and currency', () => {
        expect(getThroughputSummary(t, { mode: 'manual', value: 400, costEstimate: estimate(false, 400, 2) })).toEqual({
            summary: 'Manual at 400 RU/s',
            note: 'Estimated: $46.72/month \u00b7 2 regions',
        });
        expect(
            getThroughputSummary(t, { mode: 'manual', value: 400, costEstimate: estimate(false, 400, 1, 'mooncake') })
                .note,
        ).toMatch(/^Estimated: \u00a5/);
        expect(getThroughputSummary(t, { mode: 'manual', value: NaN })).toEqual({ summary: 'Manual at \u2013 RU/s' });
    });
});
