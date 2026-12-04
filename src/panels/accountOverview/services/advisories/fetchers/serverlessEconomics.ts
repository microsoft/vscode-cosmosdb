/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type CosmosDBManagementClient, type DatabaseAccountGetResults } from '@azure/arm-cosmosdb';
import { type MonitorClient } from '@azure/arm-monitor';
import { API } from '../../../../../AzureDBExperiences';
import { type InventoryThroughputOffer } from '../../inventory';
import { readMetrics } from '../../readDiagnostics';
import { parseMonitorTimestamp, pickPointValue } from '../../shared';
import { DAY, HOUR } from '../../units';
import { type AccountConfigInput } from '../core/types';
import { type CostContext, getDailyServerlessCosts, withCostDeadline } from './costManagement';
import { billingRegionKey } from './metrics';

type Ineligible = 'not_applicable' | 'eligibility_unverified';
export type ServerlessEconomics =
    | { state: Ineligible }
    | {
          state:
              | 'incomplete_history'
              | 'pricing_unavailable'
              | 'insufficient_data'
              | 'serverless_candidate'
              | 'not_cheaper';
          observedRu: number;
          measuredHours: number;
          comparisonHours: number;
          bill?: { currency: string; actual: number; alternative: number; start: number; end: number };
      };

export function serverlessEligibility(
    account: DatabaseAccountGetResults | undefined,
    config: AccountConfigInput | undefined,
    isServerless: boolean,
    offers: readonly InventoryThroughputOffer[],
    inventoryComplete: boolean,
): Ineligible | 'compatible' {
    const declared = account?.locations ?? account?.readLocations ?? [];
    const locations = [...declared, ...(account?.readLocations ?? []), ...(account?.writeLocations ?? [])];
    const names = new Set(locations.map((location) => billingRegionKey(location.locationName ?? '')).filter(Boolean));
    if (
        isServerless ||
        account?.capabilities?.some(({ name }) => name?.toLowerCase() === 'enableserverless') ||
        names.size > 1 ||
        declared.length > 1 ||
        (account?.readLocations?.length ?? 0) > 1 ||
        (account?.writeLocations?.length ?? 0) > 1 ||
        (config?.regionCount ?? 0) > 1 ||
        offers.some(({ offerLevel }) => offerLevel === 'database') ||
        account?.enableFreeTier === true ||
        account?.enablePriorityBasedExecution === true ||
        account?.enableBurstCapacity === true
    ) {
        return 'not_applicable';
    }
    if (
        !account ||
        declared.length !== 1 ||
        account.writeLocations?.length !== 1 ||
        names.size !== 1 ||
        locations.some(({ locationName }) => !locationName?.trim()) ||
        !inventoryComplete ||
        !offers.length ||
        offers.some(
            ({ offerLevel, offerThroughputMode }) =>
                offerLevel !== 'container' || (offerThroughputMode !== 'manual' && offerThroughputMode !== 'autoscale'),
        ) ||
        config?.api !== API.Core ||
        account.kind?.toLowerCase() !== 'globaldocumentdb' ||
        account.enableFreeTier !== false ||
        account.enablePriorityBasedExecution !== false ||
        account.enableBurstCapacity !== false ||
        account.enableMultipleWriteLocations !== false ||
        account.capabilities?.length !== 0
    ) {
        return 'eligibility_unverified';
    }
    return 'compatible';
}

export async function readServerlessConsumption(client: MonitorClient, resourceId: string, now: number) {
    const end = Math.floor(now / DAY) * DAY;
    const start = end - 30 * DAY;
    const response = await readMetrics(client, resourceId, {
        metricnames: 'TotalRequestUnits',
        aggregation: 'Total',
        timespan: `${new Date(start).toISOString()}/${new Date(now).toISOString()}`,
        interval: 'PT1H',
        top: 2,
    });
    const metrics = response.value?.filter(({ name }) => name?.value === 'TotalRequestUnits') ?? [];
    const series = metrics.length === 1 ? (metrics[0].timeseries ?? []) : [];
    const buckets = new Map<number, number | undefined>();
    if (
        series.length === 1 &&
        (!response.interval || response.interval === 'PT1H') &&
        !series[0].metadatavalues?.length
    ) {
        for (const point of series[0].data ?? []) {
            const stamp = parseMonitorTimestamp(point.timeStamp);
            if (stamp === undefined || stamp < start || stamp >= now) {
                continue;
            }
            const hour = Math.floor(stamp / HOUR) * HOUR;
            const value = pickPointValue(point, 'Total');
            buckets.set(
                hour,
                stamp === hour && !buckets.has(hour) && value !== undefined && value >= 0 ? value : undefined,
            );
        }
    }
    let observedRu = 0;
    let measuredHours = 0;
    let comparisonHours = 0;
    const dailyRu = new Map<number, number>();
    for (const [hour, value] of buckets) {
        if (value === undefined) {
            continue;
        }
        observedRu += value;
        measuredHours++;
        if (hour < end) {
            comparisonHours++;
            const date = Math.floor(hour / DAY) * DAY;
            dailyRu.set(date, (dailyRu.get(date) ?? 0) + value);
        }
    }
    return { start, end, observedRu, measuredHours, comparisonHours, dailyRu };
}

export async function compareServerlessPrices(
    client: CosmosDBManagementClient,
    context: CostContext,
    resourceId: string,
    consumption: Awaited<ReturnType<typeof readServerlessConsumption>>,
) {
    const { start, end, dailyRu } = consumption;
    const dailyCosts = await withCostDeadline(context.abortSignal, async (abortSignal) => {
        const { promise: aborted, reject } = Promise.withResolvers<never>();
        const onAbort = () => reject(abortSignal.reason);

        abortSignal.throwIfAborted();
        abortSignal.addEventListener('abort', onAbort, { once: true });

        try {
            // The SDK can wait for an authentication challenge even after its requests are aborted.
            return await Promise.race([
                aborted,
                getDailyServerlessCosts(client, { ...context, abortSignal }, resourceId, start, end),
            ]);
        } finally {
            abortSignal.removeEventListener('abort', onAbort);
        }
    });
    let actual = 0;
    let alternative = 0;

    for (const [day, ru] of dailyRu) {
        const cost = dailyCosts.provisioned.get(day)!;
        const benchmark = dailyCosts.serverless.get(day)!;
        actual += cost.cost;
        alternative += (ru / 1_000_000) * (benchmark.cost / benchmark.usage);
    }
    return Number.isFinite(actual) && Number.isFinite(alternative)
        ? { actual, alternative, currency: dailyCosts.currency, start, end }
        : undefined;
}
