/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type CosmosDBManagementClient } from '@azure/arm-cosmosdb';
import {
    createDefaultHttpClient,
    createHttpHeaders,
    createPipelineRequest,
    RestError,
} from '@azure/core-rest-pipeline';
import { z } from 'zod';
import { DAY } from '../../shared';
import { type CostFailureKind, type ThroughputRate } from '../core/types';

export interface CostContext {
    subscriptionId: string;
    resourceManagerEndpoint: string;
    /** Complete ARM location list, or the read locations when paired with writeLocationNames. */
    locationNames: readonly string[];
    /** Present only when ARM reports separate read and write location lists instead of a combined list. */
    writeLocationNames?: readonly string[];
    /** Raw ARM setting; absent is unknown, not a single-write account. */
    multiRegionWritesEnabled?: boolean;
    writeRegionCount?: number;
    zoneRedundantRegionCount?: number;
    /** In configured-location order; absent entries are unknown. */
    zoneRedundancyByLocation?: readonly (boolean | undefined)[];
    freeTier?: boolean;
    isServerless?: boolean;
    abortSignal?: AbortSignal;
}

export const STANDARD_METER = '100 RU/s';
export const MULTI_WRITE_METER = '100 Multi-master RU/s';
type ThroughputMeter = typeof STANDARD_METER | typeof MULTI_WRITE_METER;

/** Bounds optional cost reads, including SDK retry waits, without shortening the server's retry delay. */
export async function withCostDeadline<T>(
    parentSignal: AbortSignal | undefined,
    read: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
    const deadline = new AbortController();
    const signal = parentSignal ? AbortSignal.any([parentSignal, deadline.signal]) : deadline.signal;
    const timer = setTimeout(() => deadline.abort(), 20_000);

    try {
        return await read(signal);
    } finally {
        clearTimeout(timer);
        deadline.abort();
    }
}

export function throughputMeter(context: CostContext): ThroughputMeter | undefined {
    const regionNames = context.locationNames.map((name) => name.trim().toLowerCase().replace(/\s+/g, ''));
    if (
        context.freeTier !== false ||
        context.isServerless !== false ||
        context.writeLocationNames !== undefined ||
        regionNames.length === 0 ||
        regionNames.includes('') ||
        new Set(regionNames).size !== regionNames.length
    ) {
        return undefined;
    }
    if (context.multiRegionWritesEnabled === false && context.writeRegionCount === 1) {
        return STANDARD_METER;
    }
    if (
        context.multiRegionWritesEnabled === true &&
        regionNames.length >= 2 &&
        context.writeRegionCount === regionNames.length
    ) {
        return MULTI_WRITE_METER;
    }
    return undefined;
}

export class CostEvidenceError extends Error {
    constructor(public readonly kind: CostFailureKind) {
        super(`Cost evidence unavailable: ${kind}.`);
    }
}

export function classifyCostFailure(error: unknown): CostFailureKind {
    if (error instanceof CostEvidenceError) {
        return error.kind;
    }
    if (error && typeof error === 'object') {
        const status = 'statusCode' in error ? error.statusCode : undefined;
        if (status === 401) {
            return 'authentication';
        }
        if (status === 403) {
            return 'accessDenied';
        }
        if (status === 429) {
            return 'rateLimited';
        }
        if (typeof status === 'number' && status >= 500) {
            return 'serviceError';
        }
        const code = 'code' in error ? error.code : undefined;
        const name = 'name' in error ? error.name : undefined;
        switch (code) {
            case 'Unauthorized':
            case 'AuthenticationFailed':
            case 'InvalidAuthenticationToken':
                return 'authentication';
            case 403:
            case 'Forbidden':
            case 'AuthorizationFailed':
                return 'accessDenied';
            case 'TooManyRequests':
                return 'rateLimited';
            case 'InternalServerError':
            case 'ServiceUnavailable':
            case 'BadGateway':
            case 'GatewayTimeout':
                return 'serviceError';
        }
        if (code === 'ETIMEDOUT' || name === 'AbortError' || name === 'TimeoutError') {
            return 'timeout';
        }
    }
    return 'queryError';
}

/** Fixed ARM endpoint and existing authenticated pipeline preserve cloud, identity and bounded SDK retry policy. */
export async function readCostArmJson(
    client: CosmosDBManagementClient,
    context: CostContext,
    path: string,
    body?: unknown,
): Promise<unknown> {
    context.abortSignal?.throwIfAborted();
    const response = await client.pipeline.sendRequest(
        createDefaultHttpClient(),
        createPipelineRequest({
            url: `${context.resourceManagerEndpoint.replace(/\/+$/, '')}${path}`,
            method: body === undefined ? 'GET' : 'POST',
            headers: createHttpHeaders({ 'Content-Type': 'application/json' }),
            body: body === undefined ? undefined : JSON.stringify(body),
            timeout: 20_000,
            abortSignal: context.abortSignal,
        }),
    );
    if (response.status < 200 || response.status >= 300) {
        throw new RestError('Optional cost evidence request failed.', { statusCode: response.status });
    }
    if (response.status === 204) {
        throw new CostEvidenceError('noData');
    }
    try {
        return JSON.parse(response.bodyAsText ?? 'null') as unknown;
    } catch (error) {
        if (error instanceof SyntaxError) {
            throw new CostEvidenceError('invalidData');
        }
        throw error;
    }
}

const responseSchema = z.object({
    error: z.undefined().optional(),
    properties: z.object({
        nextLink: z.string().nullable().optional(),
        columns: z.array(z.object({ name: z.string(), type: z.string() })),
        rows: z.array(z.array(z.unknown())),
    }),
});

export async function getDailyServerlessCosts(
    client: CosmosDBManagementClient,
    context: CostContext,
    accountId: string,
    start: number,
    end: number,
) {
    const dimension = (name: string, values: string[]) => ({ dimensions: { name, operator: 'In', values } });
    const region = context.locationNames[0];
    const meterRows = async (serverless: boolean) => {
        const meter = serverless ? '1M RUs' : STANDARD_METER;
        const payload = await readCostArmJson(
            client,
            context,
            `/subscriptions/${encodeURIComponent(context.subscriptionId)}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`,
            {
                type: 'AmortizedCost',
                timeframe: 'Custom',
                timePeriod: { from: new Date(start).toISOString(), to: new Date(end - 1).toISOString() },
                dataset: {
                    granularity: 'Daily',
                    aggregation: {
                        totalCost: { name: 'Cost', function: 'Sum' },
                        usage: { name: 'UsageQuantity', function: 'Sum' },
                    },
                    grouping: ['MeterCategory', 'Meter'].map((name) => ({ type: 'Dimension', name })),
                    filter: {
                        and: [
                            dimension('MeterCategory', ['Azure Cosmos DB']),
                            dimension('Meter', [meter]),
                            serverless
                                ? dimension('ResourceLocation', [
                                      ...new Set([region, region.toLowerCase().replace(/\s+/g, '')]),
                                  ])
                                : dimension('ResourceId', [accountId]),
                        ],
                    },
                },
            },
        );
        const parsed = responseSchema.safeParse(payload);
        if (!parsed.success || typeof parsed.data.properties.nextLink === 'string') {
            throw new CostEvidenceError('invalidData');
        }
        const { columns, rows } = parsed.data.properties;
        const indexes = new Map(columns.map(({ name }, i) => [name, i]));
        if (
            indexes.size !== columns.length ||
            !['UsageDate', 'Cost', 'UsageQuantity', 'Currency', 'MeterCategory', 'Meter'].every((key) =>
                indexes.has(key),
            )
        ) {
            throw new CostEvidenceError('invalidData');
        }
        const output = new Map<number, { cost: number; usage: number; currency: string }>();
        for (const row of rows) {
            const value = (name: string) => row[indexes.get(name)!];
            const rawDate = String(value('UsageDate'));
            if (row.length !== columns.length || !/^\d{8}$/.test(rawDate)) {
                throw new CostEvidenceError('invalidData');
            }
            const date = Date.parse(`${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6)}T00:00:00Z`);
            const cost = value('Cost');
            const usage = value('UsageQuantity');
            const currency = value('Currency');
            if (
                !(date >= start && date < end) ||
                new Date(date).toISOString().slice(0, 10).replace(/-/g, '') !== rawDate ||
                output.has(date) ||
                value('MeterCategory') !== 'Azure Cosmos DB' ||
                value('Meter') !== meter ||
                typeof cost !== 'number' ||
                !Number.isFinite(cost) ||
                cost < 0 ||
                typeof usage !== 'number' ||
                !Number.isFinite(usage) ||
                usage <= 0 ||
                (serverless && cost === 0) ||
                typeof currency !== 'string' ||
                !/^[A-Z]{3}$/.test(currency)
            ) {
                throw new CostEvidenceError('invalidData');
            }
            output.set(date, { cost, usage, currency });
        }
        if (output.size !== (end - start) / DAY) {
            throw new CostEvidenceError('noData');
        }
        return output;
    };
    const [provisioned, serverless] = await Promise.all([meterRows(false), meterRows(true)]);
    const currencies = new Set([...provisioned.values(), ...serverless.values()].map(({ currency }) => currency));
    const [currency] = currencies;
    if (!currency || currencies.size !== 1) {
        throw new CostEvidenceError('invalidData');
    }
    return { currency, provisioned, serverless };
}

/** CODA's account-first bill rate; only valid account evidence without a usable rate permits subscription fallback. */
export async function getThroughputRate(
    client: CosmosDBManagementClient,
    context: CostContext,
    accountId: string,
    now: number,
): Promise<ThroughputRate> {
    const meter = throughputMeter(context);
    if (!meter) {
        throw new CostEvidenceError('noData');
    }
    const accountRate = await queryThroughputRate(client, context, accountId, now, 'account', meter);
    if (accountRate) {
        return accountRate;
    }

    const subscriptionRate = await queryThroughputRate(client, context, accountId, now, 'subscription_fallback', meter);
    if (!subscriptionRate) {
        throw new CostEvidenceError('noData');
    }

    return subscriptionRate;
}

async function queryThroughputRate(
    client: CosmosDBManagementClient,
    context: CostContext,
    accountId: string,
    now: number,
    scope: ThroughputRate['scope'],
    expectedMeter: ThroughputMeter,
): Promise<ThroughputRate | undefined> {
    const end = new Date(now);
    end.setUTCHours(0, 0, 0, 0);
    const observationEnd = end.toISOString();
    const observationStart = new Date(end.getTime() - 30 * DAY).toISOString();
    const payload = await readCostArmJson(
        client,
        context,
        `/subscriptions/${encodeURIComponent(context.subscriptionId)}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`,
        {
            type: 'AmortizedCost',
            timeframe: 'Custom',
            timePeriod: { from: observationStart, to: observationEnd },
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
                ...(scope === 'account'
                    ? { filter: { dimensions: { name: 'ResourceId', operator: 'In', values: [accountId] } } }
                    : {}),
            },
        },
    );
    const parsed = responseSchema.safeParse(payload);
    if (!parsed.success || typeof parsed.data.properties.nextLink === 'string') {
        throw new CostEvidenceError('invalidData');
    }
    const { columns, rows } = parsed.data.properties;
    const indexes = new Map(columns.map((column, index) => [column.name, index]));
    if (indexes.size !== columns.length) {
        throw new CostEvidenceError('invalidData');
    }
    const indexOf = (name: string, type: string): number => {
        const index = indexes.get(name);
        if (index === undefined || columns[index].type !== type) {
            throw new CostEvidenceError('invalidData');
        }
        return index;
    };
    const costIndex = indexOf('Cost', 'Number');
    const usageIndex = indexOf('UsageQuantity', 'Number');
    const categoryIndex = indexOf('MeterCategory', 'String');
    const meterIndex = indexOf('Meter', 'String');
    const currencyIndex = indexOf('Currency', 'String');
    let cost = 0;
    let usage = 0;
    let currency: string | undefined;
    for (const row of rows) {
        const category = row[categoryIndex];
        const meter = row[meterIndex];
        if (row.length !== columns.length || typeof category !== 'string' || typeof meter !== 'string') {
            throw new CostEvidenceError('invalidData');
        }
        if (category !== 'Azure Cosmos DB' || meter.trim() !== expectedMeter) {
            continue;
        }
        const rowCost = row[costIndex];
        const rowUsage = row[usageIndex];
        const rowCurrency = row[currencyIndex];
        if (
            typeof rowCost !== 'number' ||
            !Number.isFinite(rowCost) ||
            typeof rowUsage !== 'number' ||
            !Number.isFinite(rowUsage) ||
            typeof rowCurrency !== 'string' ||
            !/^[A-Z]{3}$/.test(rowCurrency) ||
            (currency !== undefined && currency !== rowCurrency)
        ) {
            throw new CostEvidenceError('invalidData');
        }
        cost += rowCost;
        usage += rowUsage;
        currency = rowCurrency;
    }
    if (!Number.isFinite(cost) || !Number.isFinite(usage) || cost <= 0 || usage <= 0 || currency === undefined) {
        return undefined;
    }
    const perRuMonth = (cost / usage / 100) * 730;
    if (!Number.isFinite(perRuMonth)) {
        return undefined;
    }
    return {
        source: 'customerAmortizedBill',
        scope,
        currency,
        cost,
        usage100RuHours: usage,
        meters: [expectedMeter],
        observationStart,
        observationEnd,
        perRuMonth,
    };
}
