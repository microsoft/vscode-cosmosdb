/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CosmosDBManagementClient } from '@azure/arm-cosmosdb';
import { createHttpHeaders } from '@azure/core-rest-pipeline';
import { describe, expect, it, vi } from 'vitest';
import { classifyCostFailure, CostEvidenceError, getThroughputRate, type CostContext } from './costManagement';

const now = Date.parse('2026-11-11T15:40:00Z');
const accountId = '/subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/account';
const context: CostContext = {
    subscriptionId: 'sub',
    resourceManagerEndpoint: 'https://management.azure.com/',
    locationNames: ['East US'],
    multiRegionWritesEnabled: false,
    writeRegionCount: 1,
    isServerless: false,
    freeTier: false,
};
const columns = [
    { name: 'UsageQuantity', type: 'Number' },
    { name: 'Meter', type: 'String' },
    { name: 'Currency', type: 'String' },
    { name: 'Cost', type: 'Number' },
    { name: 'MeterCategory', type: 'String' },
];
const row = (
    cost: unknown = 8,
    usage: unknown = 1000,
    currency = 'EUR',
    meter = '100 RU/s',
    category = 'Azure Cosmos DB',
) => [usage, meter, currency, cost, category];

function setup(properties: unknown = { columns, rows: [row()] }, status = 200) {
    const client = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
    const send = vi.spyOn(client.pipeline, 'sendRequest').mockImplementation(async (_http, request) => ({
        request,
        status,
        headers: createHttpHeaders(),
        bodyAsText: JSON.stringify({ properties }),
    }));
    return { client, send };
}

describe('CODA account-first throughput billing', () => {
    it.each([
        [204, '', 'noData'],
        [204, undefined, 'noData'],
        [200, '', 'invalidData'],
        [200, undefined, 'invalidData'],
    ] as const)('classifies an empty HTTP %s response (body=%j) as %s', async (status, bodyAsText, kind) => {
        const { client, send } = setup();
        send.mockImplementation(async (_http, request) => ({
            request,
            status,
            headers: createHttpHeaders(),
            bodyAsText,
        }));
        await expect(getThroughputRate(client, context, accountId, now)).rejects.toMatchObject({ kind });
        expect(send).toHaveBeenCalledOnce();
    });

    it('uses the existing cloud pipeline, exact account filter and billed usage rather than configured RU', async () => {
        const { client, send } = setup({
            columns,
            rows: [
                row(),
                row(16, 1000, 'EUR', '100 Multi-master RU/s'),
                row(900, 1, 'USD', 'Standard 100 RU/s', 'Microsoft Defender for Cloud'),
                row(200, 1, 'USD', 'Data Stored'),
                row(300, 1, 'USD', '1M RUs'),
            ],
        });
        const cloud = { ...context, resourceManagerEndpoint: 'https://management.usgovcloudapi.net/' };
        const rate = await getThroughputRate(client, cloud, accountId, now);
        expect(send).toHaveBeenCalledOnce();
        const request = send.mock.calls[0][1];
        expect(request.url).toBe(
            'https://management.usgovcloudapi.net/subscriptions/sub/providers/Microsoft.CostManagement/query?api-version=2023-11-01',
        );
        expect(request.method).toBe('POST');
        expect(request.timeout).toBe(20_000);
        expect(JSON.parse(String(request.body))).toEqual({
            type: 'AmortizedCost',
            timeframe: 'Custom',
            timePeriod: { from: '2026-10-12T00:00:00.000Z', to: '2026-11-11T00:00:00.000Z' },
            dataset: {
                granularity: 'None',
                aggregation: {
                    totalCost: { name: 'Cost', function: 'Sum' },
                    usage: { name: 'UsageQuantity', function: 'Sum' },
                },
                grouping: [
                    { type: 'Dimension', name: 'MeterCategory' },
                    { type: 'Dimension', name: 'Meter' },
                ],
                filter: { dimensions: { name: 'ResourceId', operator: 'In', values: [accountId] } },
            },
        });
        expect(rate).toMatchObject({
            scope: 'account',
            source: 'customerAmortizedBill',
            currency: 'EUR',
            cost: 8,
            usage100RuHours: 1000,
            meters: ['100 RU/s'],
        });
        expect(rate.perRuMonth).toBeCloseTo((8 / 1000 / 100) * 730, 12);
    });

    it.each([
        { rows: [row(0, 1000)] },
        { rows: [row(8, 0)] },
        { rows: [row(-1)] },
        { rows: [row(8, -1)] },
        { rows: [] },
        { rows: [row(1, 1, 'USD', '1M RUs')] },
        { rows: [row(Number.MAX_VALUE), row(Number.MAX_VALUE)] },
        { rows: [row(1, Number.MIN_VALUE)] },
    ])(
        'reports no data when neither account nor subscription has positive throughput cost/usage: %j',
        async ({ rows }) => {
            const { client, send } = setup({ columns, rows });
            await expect(getThroughputRate(client, context, accountId, now)).rejects.toMatchObject({ kind: 'noData' });
            expect(send).toHaveBeenCalledTimes(2);
        },
    );

    it('includes signed billing adjustments in the positive aggregate, matching CODA', async () => {
        const { client, send } = setup({ columns, rows: [row(12, 1200), row(-4, -200)] });
        const rate = await getThroughputRate(client, context, accountId, now);

        expect(rate).toMatchObject({ scope: 'account', cost: 8, usage100RuHours: 1000 });
        expect(rate.perRuMonth).toBeCloseTo(0.0584, 12);
        expect(send).toHaveBeenCalledOnce();
    });

    it.each([
        { accountRows: [] },
        { accountRows: [row(16, 1000, 'USD', '100 Multi-master RU/s')] },
        { accountRows: [row(0, 1000)] },
        { accountRows: [row(-1)] },
        { accountRows: [row(Number.MAX_VALUE), row(Number.MAX_VALUE)] },
    ])(
        'uses a labeled subscription rate only after a successful unusable account response: %j',
        async ({ accountRows }) => {
            const { client, send } = setup();

            send.mockImplementationOnce(async (_http, request) => ({
                request,
                status: 200,
                headers: createHttpHeaders(),
                bodyAsText: JSON.stringify({ properties: { columns, rows: accountRows } }),
            }));

            expect(await getThroughputRate(client, context, accountId, now)).toMatchObject({
                scope: 'subscription_fallback',
                cost: 8,
                usage100RuHours: 1000,
            });
            expect(send).toHaveBeenCalledTimes(2);
            expect(JSON.parse(String(send.mock.calls[0][1].body))).toHaveProperty('dataset.filter');
            expect(JSON.parse(String(send.mock.calls[1][1].body))).not.toHaveProperty('dataset.filter');
            expect(send.mock.calls[1][1].url).toBe(send.mock.calls[0][1].url);
        },
    );

    it('retains a rate that underflows to zero without broadening the account query', async () => {
        const { client, send } = setup({ columns, rows: [row(Number.MIN_VALUE, Number.MAX_VALUE)] });

        expect(await getThroughputRate(client, context, accountId, now)).toMatchObject({
            scope: 'account',
            perRuMonth: 0,
        });
        expect(send).toHaveBeenCalledOnce();
    });

    it('surfaces a subscription fallback failure without trying another query', async () => {
        const { client, send } = setup(undefined, 403);

        send.mockImplementationOnce(async (_http, request) => ({
            request,
            status: 200,
            headers: createHttpHeaders(),
            bodyAsText: JSON.stringify({ properties: { columns, rows: [] } }),
        }));

        const error: unknown = await getThroughputRate(client, context, accountId, now).catch(
            (failure: unknown) => failure,
        );

        expect(classifyCostFailure(error)).toBe('accessDenied');
        expect(send).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['missing Cost', { columns: columns.filter((column) => column.name !== 'Cost') }],
        [
            'wrong Cost type',
            { columns: columns.map((column) => (column.name === 'Cost' ? { ...column, type: 'String' } : column)) },
        ],
        ['an empty continuation link', { columns, nextLink: '' }],
    ])(
        'does not fall back to a usable subscription rate when empty account rows have %s',
        async (_label, properties) => {
            const { client, send } = setup();
            send.mockImplementationOnce(async (_http, request) => ({
                request,
                status: 200,
                headers: createHttpHeaders(),
                bodyAsText: JSON.stringify({ properties: { ...properties, rows: [] } }),
            }));
            await expect(getThroughputRate(client, context, accountId, now)).rejects.toMatchObject({
                kind: 'invalidData',
            });
            expect(send).toHaveBeenCalledOnce();
        },
    );

    it.each([
        { columns: [...columns, columns[0]], rows: [] },
        { columns: columns.slice(1), rows: [row()] },
        { columns: columns.map((col) => ({ ...col, type: 'String' })), rows: [row()] },
        { columns, rows: [[...row(), 'extra']] },
        { columns, rows: [row(8, 1000, '')] },
        { columns, rows: [row(8, 1000, 'EUR'), row(8, 1000, 'USD')] },
        { columns, rows: [row(8, 1000), [1000, null, 'EUR', 8, 'Azure Cosmos DB']] },
        { columns, rows: [row('8')] },
        { columns, rows: [row(8, '1000')] },
        { columns, rows: [row()], nextLink: 'https://management.azure.com/next' },
    ])('rejects invalid or incomplete billing evidence: %j', async (properties) => {
        const { client, send } = setup(properties);
        await expect(getThroughputRate(client, context, accountId, now)).rejects.toMatchObject({
            kind: 'invalidData',
        });
        expect(send).toHaveBeenCalledOnce();
    });

    it('rejects non-finite numeric cells without silently defaulting them', async () => {
        const { client, send } = setup();
        send.mockImplementation(async (_http, request) => ({
            request,
            status: 200,
            headers: createHttpHeaders(),
            bodyAsText:
                '{"properties":{"columns":' +
                JSON.stringify(columns) +
                ',"rows":[[1000,"100 RU/s","EUR",1e999,"Azure Cosmos DB"]]}}',
        }));
        await expect(getThroughputRate(client, context, accountId, now)).rejects.toMatchObject({ kind: 'invalidData' });
    });

    it.each([
        [401, 'authentication'],
        [403, 'accessDenied'],
        [429, 'rateLimited'],
        [503, 'serviceError'],
        [400, 'queryError'],
    ] as const)(
        'classifies HTTP %s without retrying a broader query or forwarding service prose',
        async (status, kind) => {
            const { client, send } = setup({ error: 'private billing response' }, status);
            const error: unknown = await getThroughputRate(client, context, accountId, now).catch(
                (failure: unknown) => failure,
            );
            expect(classifyCostFailure(error)).toBe(kind);
            expect(String(error)).not.toContain('private billing response');
            expect(send).toHaveBeenCalledOnce();
        },
    );

    it.each([
        [Object.assign(new Error('private'), { name: 'AbortError' }), 'timeout'],
        [Object.assign(new Error('private'), { name: 'TimeoutError' }), 'timeout'],
        [Object.assign(new Error('private'), { code: 'ETIMEDOUT' }), 'timeout'],
        [new CostEvidenceError('invalidData'), 'invalidData'],
        [new Error('private'), 'queryError'],
    ] as const)('retains a bounded category for %s', (error, expected) => {
        expect(classifyCostFailure(error)).toBe(expected);
    });
});
