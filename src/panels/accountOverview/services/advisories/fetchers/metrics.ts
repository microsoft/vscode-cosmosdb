/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type MonitorClient } from '@azure/arm-monitor';
import { readMetrics } from '../../readDiagnostics';
import { querySeries } from '../../ruTrends';
import {
    containerFilter,
    escapeODataLiteral,
    parseMonitorTimestamp,
    pickPointValue,
    requestMetricFilter,
    throughputOfferFilter,
    type MetricAggregation,
    type RangeConfig,
} from '../../shared';
import { DAY, HOUR } from '../../units';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import { throughputHistory, type HourlyThroughputHistory } from '../core/throughputHistory';
import { type RequestCountHour } from '../core/types';
import {
    latestPairedIndexingSizes,
    parseIndexingHistories,
    type IndexingHistory,
    type IndexingMetric,
} from './indexingBatch';

// ─── Batch-2 derived-advisory metric fetchers ─────────────────────────────────────
//
// The metrics-based Tier-1 detectors (DX-004 idle, DX-009 partition-merge, DX-011 autoscale-max, DX-013
// autoscale→manual, DX-014 serverless) each need an Azure Monitor query path the rest of the dashboard does not
// already fetch. Idle reads 30 days in five-minute buckets so periodic workloads are not mistaken for idle;
// autoscale/serverless use hourly buckets, while partition-merge reads the most recent six hours.
// All series are read as `Total`/`Maximum` and folded to per-container (or account-total) shapes the pure
// evaluators consume. Empty and failed consumption reads are not evidence of idleness.

/** Builds the `start/end` ISO-8601 timespan for a diagnostic observation ending now. */
function advisoryTimespan(observation: RangeConfig, now = Date.now()): string {
    const start = now - observation.windowMs;
    return `${new Date(start).toISOString()}/${new Date(now).toISOString()}`;
}

/** Split only one low-cardinality account dimension, never database/container inventory discovery. */
async function getAccountRequestDimension(
    client: MonitorClient,
    resourceUri: string,
    dimension: 'StatusCode' | 'OperationType',
    now: number,
    scope?: { databaseId: string; containerId: string },
): Promise<RequestCountHour[]> {
    const observation = DIAGNOSTIC_POLICY.accountRequests.observation;
    const end = Math.floor(now / observation.bucketMs) * observation.bucketMs;
    const start = end - observation.windowMs;
    const seriesLimit = 1000;
    const filter = dimension === 'StatusCode' ? "StatusCode eq '*'" : "StatusCode eq '429' and OperationType eq '*'";
    const readEnd = scope ? now : end;
    const response = await readMetrics(
        client,
        resourceUri,
        {
            metricnames: 'TotalRequests',
            aggregation: 'Count',
            timespan: `${new Date(start).toISOString()}/${new Date(readEnd).toISOString()}`,
            interval: observation.interval,
            filter: scope ? `${containerFilter(scope.databaseId, scope.containerId)} and ${filter}` : filter,
            top: seriesLimit,
        },
        scope ? [scope.databaseId, scope.containerId] : undefined,
    );
    const hours = new Map<number, Map<string, number>>();
    const incompleteHours = new Set<number>();
    const seriesCounts = new Map<string, { key?: string; samples: Map<number, number | null> }>();
    let responseIncomplete = !!response.interval && response.interval !== observation.interval;

    for (const metric of response.value ?? []) {
        if (metric.name?.value !== 'TotalRequests') {
            continue;
        }
        if (metric.errorCode && metric.errorCode !== 'Success') {
            throw new Error(metric.errorMessage ?? metric.errorCode);
        }
        if ((metric.timeseries?.length ?? 0) >= seriesLimit) {
            throw new Error('Account request metric series may be truncated.');
        }
        for (const series of metric.timeseries ?? []) {
            if (
                scope &&
                series.metadatavalues?.some(
                    ({ name, value }) =>
                        (name?.value?.toLowerCase() === 'databasename' && value !== scope.databaseId) ||
                        (name?.value?.toLowerCase() === 'collectionname' && value !== scope.containerId),
                )
            ) {
                throw new Error('Request metric scope does not match the requested container.');
            }
            const keys = series.metadatavalues?.filter(
                (value) => value.name?.value?.toLowerCase() === dimension.toLowerCase(),
            );
            const key = keys?.length === 1 ? keys[0].value?.trim() : undefined;
            const knownKey = !!key && (dimension === 'OperationType' || /^[1-5]\d{2}$/.test(key));
            const identity = JSON.stringify(
                (series.metadatavalues ?? [])
                    .map(({ name, value }) => JSON.stringify([name?.value?.toLowerCase(), value?.trim()]))
                    .sort(),
            );
            const previousSeries = seriesCounts.get(identity);
            const samples = previousSeries?.samples ?? new Map<number, number | null>();
            seriesCounts.set(identity, { key: knownKey ? key : undefined, samples });
            if (previousSeries) {
                for (const timestamp of samples.keys()) {
                    incompleteHours.add(timestamp);
                }
            }

            for (const point of series.data ?? []) {
                const count = pickPointValue(point, 'Count');
                const timestamp = parseMonitorTimestamp(point.timeStamp);

                if (timestamp === undefined) {
                    responseIncomplete = true;
                    continue;
                }
                if (timestamp < start || timestamp >= readEnd) {
                    continue;
                }
                const hour = Math.floor(timestamp / observation.bucketMs) * observation.bucketMs;
                if (previousSeries || timestamp !== hour) {
                    incompleteHours.add(hour);
                }
                if (
                    timestamp !== hour ||
                    !knownKey ||
                    count === undefined ||
                    !Number.isSafeInteger(count) ||
                    count < 0
                ) {
                    incompleteHours.add(hour);
                    continue;
                }
                const previousCount = samples.get(timestamp);
                if (previousCount !== undefined) {
                    incompleteHours.add(hour);
                }
                samples.set(timestamp, previousCount === undefined || previousCount === count ? count : null);
            }
        }
    }
    for (const { key, samples } of seriesCounts.values()) {
        if (key === undefined) {
            continue;
        }
        for (const [timestamp, count] of samples) {
            if (count === null || count === 0) {
                continue;
            }
            const counts = hours.get(timestamp) ?? new Map<string, number>();
            const total = (counts.get(key) ?? 0) + count;
            if (!Number.isSafeInteger(total)) {
                throw new Error('Account request metric count exceeds the integer precision limit.');
            }
            counts.set(key, total);
            hours.set(timestamp, counts);
        }
    }
    for (const hour of incompleteHours) {
        if (!hours.has(hour)) {
            hours.set(hour, new Map());
        }
    }

    return [...hours]
        .sort(([a], [b]) => a - b)
        .map(([hourStart, counts]) => ({
            hourStart,
            counts: Object.fromEntries(counts),
            ...((responseIncomplete || incompleteHours.has(hourStart)) && { incomplete: true }),
        }));
}

export function getAccountRequestStatusCounts(client: MonitorClient, resourceUri: string, now = Date.now()) {
    return getAccountRequestDimension(client, resourceUri, 'StatusCode', now);
}

export function getThrottledOperationCounts(client: MonitorClient, resourceUri: string, now = Date.now()) {
    return getAccountRequestDimension(client, resourceUri, 'OperationType', now);
}

export function getServerlessRequestCounts(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string,
    now: number,
) {
    return getAccountRequestDimension(client, resourceUri, 'StatusCode', now, { databaseId, containerId });
}

export async function getOfferRequestHours(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    members: readonly string[],
    now: number,
): Promise<RequestCountHour[]> {
    if (!members.length) {
        return [];
    }
    if (members.length === 1) {
        return getServerlessRequestCounts(client, resourceUri, databaseId, members[0], now);
    }
    const histories = new Map<number, { members: number; counts: Map<string, number>; incomplete: boolean }>();
    for (const containerId of members) {
        for (const { hourStart, counts, incomplete } of await getServerlessRequestCounts(
            client,
            resourceUri,
            databaseId,
            containerId,
            now,
        )) {
            const entry = histories.get(hourStart) ?? {
                members: 0,
                counts: new Map<string, number>(),
                incomplete: false,
            };
            entry.members++;
            entry.incomplete ||= incomplete === true;
            for (const [status, count] of Object.entries(counts)) {
                const total = (entry.counts.get(status) ?? 0) + count;
                if (!Number.isSafeInteger(total)) {
                    throw new Error('Offer request metric count exceeds the integer precision limit.');
                }
                entry.counts.set(status, total);
            }
            histories.set(hourStart, entry);
        }
    }
    return [...histories].map(([hourStart, entry]) => ({
        hourStart,
        counts: Object.fromEntries(entry.counts),
        ...((entry.incomplete || entry.members !== members.length) && { incomplete: true }),
    }));
}

export async function getContainerStorageHistory(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string,
    now: number,
): Promise<ReadonlyMap<number, number>> {
    const observation = DIAGNOSTIC_POLICY.storageGrowth.observation;
    const start = Math.floor(now / observation.bucketMs) * observation.bucketMs - observation.windowMs;
    const response = await readMetrics(
        client,
        resourceUri,
        {
            metricnames: 'DataUsage',
            aggregation: 'Maximum',
            timespan: `${new Date(start).toISOString()}/${new Date(now).toISOString()}`,
            interval: observation.interval,
            filter: containerFilter(databaseId, containerId),
        },
        [databaseId, containerId],
    );
    const metrics = response.value?.filter(({ name }) => name?.value === 'DataUsage') ?? [];
    if (metrics.some(({ errorCode }) => errorCode && errorCode !== 'Success')) {
        throw new Error('Container data storage metric failed.');
    }
    if (metrics.length !== 1 || metrics[0].unit !== 'Bytes' || metrics[0].timeseries?.length !== 1) {
        return new Map();
    }
    const series = metrics[0].timeseries[0];
    if (
        series.metadatavalues?.some(({ name, value }) =>
            name?.value?.toLowerCase() === 'databasename'
                ? value !== databaseId
                : name?.value?.toLowerCase() === 'collectionname'
                  ? value !== containerId
                  : true,
        )
    ) {
        return new Map();
    }
    const samples = new Map<number, number>();
    const seen = new Set<number>();
    for (const point of series.data ?? []) {
        const timestamp = parseMonitorTimestamp(point.timeStamp);
        if (
            timestamp === undefined ||
            timestamp < start ||
            timestamp >= now ||
            timestamp % observation.bucketMs !== 0
        ) {
            continue;
        }
        if (seen.has(timestamp)) {
            samples.delete(timestamp);
            continue;
        }
        seen.add(timestamp);
        const bytes = pickPointValue(point, 'Maximum');
        if (bytes !== undefined && bytes >= 0) {
            samples.set(timestamp, bytes);
        }
    }
    return samples;
}

/** Account-total consumed-RU shape over the 30-day window (DX-014 serverless-candidate signal). */
export interface AccountConsumedRuShape {
    /** Account-total average consumed RU/s across the sampled buckets. */
    avgRuPerSec: number;
    /** Account-total peak consumed RU/s across the sampled buckets. */
    peakRuPerSec: number;
    /** Number of buckets sampled (0 ⇒ no telemetry in window). */
    sampleCount: number;
}

/**
 * Reads the account-total `TotalRequestUnits` (`Total`, no container filter) over the 30-day window and folds it
 * into an average/peak RU/s shape. Sums colliding series (e.g. per-region) per bucket so the result is the
 * account-total consumed RU per bucket, then divides by the bucket length to get RU/s. Feeds DX-014.
 */
export async function getAccountConsumedRuShape(
    client: MonitorClient,
    resourceUri: string,
): Promise<AccountConsumedRuShape> {
    const observation = DIAGNOSTIC_POLICY.serverless.observation;
    const response = await readMetrics(client, resourceUri, {
        metricnames: 'TotalRequestUnits',
        aggregation: 'Total',
        timespan: advisoryTimespan(observation),
        interval: observation.interval,
    });

    const perBucket = new Map<number, number>();
    for (const metric of response.value ?? []) {
        if (metric.errorCode && metric.errorCode !== 'Success') {
            throw new Error(metric.errorMessage ?? metric.errorCode);
        }
        for (const series of metric.timeseries ?? []) {
            for (const point of series.data ?? []) {
                const value = pickPointValue(point, 'Total');
                if (value === undefined) {
                    continue;
                }
                const ts = parseMonitorTimestamp(point.timeStamp);
                if (ts === undefined) {
                    continue;
                }
                perBucket.set(ts, (perBucket.get(ts) ?? 0) + value);
            }
        }
    }

    if (perBucket.size === 0) {
        return { avgRuPerSec: 0, peakRuPerSec: 0, sampleCount: 0 };
    }
    const bucketSeconds = observation.bucketMs / 1000;
    const ruPerSec = [...perBucket.values()].map((total) => total / bucketSeconds);
    const avgRuPerSec = ruPerSec.reduce((sum, v) => sum + v, 0) / ruPerSec.length;
    const peakRuPerSec = Math.max(...ruPerSec);
    return { avgRuPerSec, peakRuPerSec, sampleCount: ruPerSec.length };
}

/**
 * Reads known containers without wildcard dimensions, so Azure Monitor's series limit cannot omit other
 * containers. Shared member buckets are combined before taking the peak. An empty response remains unknown here.
 */
async function getContainerMetricPeak(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string | undefined,
    metricName: string,
    aggregation: MetricAggregation,
    observation: RangeConfig,
    now: number,
    sharedContainerIds?: readonly string[],
): Promise<number | undefined> {
    const buckets = await querySeries(
        client,
        resourceUri,
        metricName,
        aggregation,
        advisoryTimespan(observation, now),
        observation.interval,
        requestMetricFilter(databaseId, containerId, sharedContainerIds),
        [databaseId, containerId ?? '', ...(sharedContainerIds ?? [])],
    );
    return buckets.size > 0 ? Math.max(...buckets.values()) : undefined;
}

/**
 * Reads an offer's peak `TotalRequestUnits` per bucket for the spike-aware idle gate (DX-004).
 * Shared membership must be explicit. Available member and regional series contribute to the observed peak.
 * Retirement evidence requires one unsplit series with complete coverage for each member.
 */
export async function getContainerIdlePeak(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string | undefined,
    now = Date.now(),
    sharedContainerIds?: readonly string[],
): Promise<number | undefined> {
    return (await getContainerIdleEvidence(client, resourceUri, databaseId, containerId, now, sharedContainerIds))
        .peakRuPerBucket;
}

/** Verify the completed grid without allowing missing, duplicate, or ambiguous points to certify zero usage. */
export async function getContainerIdleEvidence(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string | undefined,
    now = Date.now(),
    sharedContainerIds?: readonly string[],
): Promise<{ peakRuPerBucket?: number; completeZeroWindow: boolean }> {
    if (containerId === undefined && sharedContainerIds === undefined) {
        throw new Error('Shared-offer idle metrics require authoritative container membership.');
    }
    if (!databaseId || containerId === '') {
        throw new Error('Idle metrics require a verified resource scope.');
    }
    const observation = DIAGNOSTIC_POLICY.idle.observation;
    const closedEnd = Math.floor(now / observation.bucketMs) * observation.bucketMs;
    const start = closedEnd - observation.windowMs;
    const timespan = `${new Date(start).toISOString()}/${new Date(now).toISOString()}`;
    const sensitiveValues = [databaseId, containerId ?? '', ...(sharedContainerIds ?? [])];
    const filter = requestMetricFilter(databaseId, containerId, sharedContainerIds);
    const filters = typeof filter === 'string' || filter === undefined ? [filter] : filter;
    const members = containerId === undefined ? [...new Set(sharedContainerIds)] : [containerId];
    const totals = new Map<number, { ru: number; observedMembers: number }>();
    let complete = filters.length > 0;
    for (const [index, memberFilter] of filters.entries()) {
        const response = await readMetrics(
            client,
            resourceUri,
            {
                metricnames: 'TotalRequestUnits',
                aggregation: 'Total',
                timespan,
                interval: observation.interval,
                filter: memberFilter,
            },
            sensitiveValues,
        );
        const metrics = response.value ?? [];
        const series =
            metrics.length === 1 && metrics[0].name?.value === 'TotalRequestUnits' ? (metrics[0].timeseries ?? []) : [];
        const buckets = new Map<number, number>();
        const identities = new Set<string>();
        complete &&=
            series.length === 1 &&
            (!metrics[0].errorCode || metrics[0].errorCode === 'Success') &&
            response.interval === observation.interval;
        for (const item of series) {
            complete &&= !(item.metadatavalues ?? []).some(
                ({ name }) => !['databasename', 'collectionname'].includes(name?.value?.toLowerCase() ?? ''),
            );
            if (
                item.metadatavalues?.some(
                    ({ name, value }) =>
                        (name?.value?.toLowerCase() === 'databasename' && value !== databaseId) ||
                        (name?.value?.toLowerCase() === 'collectionname' && value !== members[index]),
                )
            ) {
                complete = false;
                continue;
            }
            const identity = JSON.stringify(
                (item.metadatavalues ?? []).map(({ name, value }) => JSON.stringify([name?.value, value])).sort(),
            );
            if (identities.has(identity)) {
                complete = false;
            }
            identities.add(identity);
            const stamps = new Set<number>();
            for (const point of item.data ?? []) {
                const timestamp = parseMonitorTimestamp(point.timeStamp);
                const ru = pickPointValue(point, 'Total');
                if (timestamp === undefined || ru === undefined || ru < 0) {
                    complete = false;
                    continue;
                }
                if (timestamp < start || timestamp > now) {
                    complete = false;
                    continue;
                }
                if (stamps.has(timestamp) || (timestamp - start) % observation.bucketMs !== 0) {
                    complete = false;
                }
                stamps.add(timestamp);
                buckets.set(timestamp, (buckets.get(timestamp) ?? 0) + ru);
            }
            const closedCount = stamps.size - Number(stamps.has(closedEnd));
            complete &&= closedCount === observation.windowMs / observation.bucketMs;
        }
        for (const [timestamp, ru] of buckets) {
            if (!Number.isFinite(ru) || ru < 0) {
                continue;
            }
            const bucket = totals.get(timestamp) ?? { ru: 0, observedMembers: 0 };
            bucket.ru += ru;
            bucket.observedMembers++;
            totals.set(timestamp, bucket);
        }
    }
    let peak: number | undefined;
    for (const { ru, observedMembers } of totals.values()) {
        if ((observedMembers === filters.length && Number.isFinite(ru)) || ru > 0) {
            peak = Math.max(peak ?? 0, ru);
        }
    }
    return { peakRuPerBucket: peak, completeZeroWindow: complete && peak === 0 };
}

/**
 * Reads a container's peak `PhysicalPartitionCount` for DX-009. Regional counts are folded with `max`.
 */
export async function getContainerPartitionCount(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string,
    now = Date.now(),
): Promise<number | undefined> {
    const peak = await getContainerMetricPeak(
        client,
        resourceUri,
        databaseId,
        containerId,
        'PhysicalPartitionCount',
        'Maximum',
        DIAGNOSTIC_POLICY.partitionMerge.countObservation,
        now,
    );
    return peak === undefined ? undefined : Math.round(peak);
}

/**
 * Reads a container's peak `DataUsage` over the same recent window as {@link getContainerPartitionCount}.
 * Regional replicas are folded with `max`, not summed.
 */
export async function getContainerMergeStoragePeak(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string,
    now = Date.now(),
): Promise<number | undefined> {
    return getContainerMetricPeak(
        client,
        resourceUri,
        databaseId,
        containerId,
        'DataUsage',
        'Maximum',
        DIAGNOSTIC_POLICY.partitionMerge.countObservation,
        now,
    );
}

/** Autoscale duty-cycle summary from the `AutoscaledRU`-as-%-of-configured-max series (DX-011 / DX-013). */
export interface AutoscaleUtilizationSummary {
    /** Peak of the series (0..100). */
    peakPercent: number;
    /** Average of the series (0..100). */
    avgPercent: number;
    /** Number of samples (0 ⇒ no telemetry in window). */
    sampleCount: number;
    hourlyHistory?: HourlyThroughputHistory;
}

type ThroughputMetricsResponse = Awaited<ReturnType<typeof readMetrics>>;
const autoscalePartitionLimit = 1000;

export function billingRegionKey(region: string): string {
    return region.trim().toLowerCase().replace(/\s+/g, '');
}

function scopedThroughputSeries(
    response: ThroughputMetricsResponse,
    name: string,
    databaseId: string,
    containerId: string | undefined,
    region?: string,
) {
    return autoscaleSeries(response, name).filter((series) => {
        const dimensions = series.metadatavalues ?? [];
        const matches = (
            dimension: string,
            expected: string,
            required = false,
            normalize = (value: string) => value,
        ) => {
            const values = dimensions.filter(({ name }) => name?.value?.toLowerCase() === dimension);
            return values.length === 0
                ? !required
                : values.length === 1 &&
                      values[0].value !== undefined &&
                      normalize(values[0].value) === normalize(expected);
        };
        return (
            matches('databasename', databaseId) &&
            matches('collectionname', containerId ?? '') &&
            (region === undefined
                ? !dimensions.some(({ name }) => name?.value?.toLowerCase() === 'region')
                : matches('region', region, true, billingRegionKey))
        );
    });
}

function autoscaleSeries(response: ThroughputMetricsResponse, name: string) {
    const metrics = response.value?.filter((metric) => metric.name?.value === name) ?? [];
    if (metrics.some((metric) => metric.errorCode && metric.errorCode !== 'Success')) {
        throw new Error('Autoscale offer metric failed.');
    }
    return metrics.length === 1 ? (metrics[0].timeseries ?? []) : [];
}

function measuredAutoscaleTotals(
    scaled: ThroughputMetricsResponse,
    counts: ThroughputMetricsResponse,
    start: number,
    end: number,
    databaseId: string,
    containerId: string | undefined,
    region?: string,
): Map<number, number> {
    const countIntervalMs = 300_000;
    const countSeries = scopedThroughputSeries(counts, 'PhysicalPartitionCount', databaseId, containerId, region);
    const countBySeries = countSeries.map((series) => samplesByTime(series.data ?? [], start, end, countIntervalMs));
    const partitionSeries = scopedThroughputSeries(scaled, 'AutoscaledRU', databaseId, containerId, region);
    const id = (series: (typeof partitionSeries)[number]) =>
        series.metadatavalues?.find(({ name }) => name?.value?.toLowerCase() === 'physicalpartitionid')?.value;
    const partitionIds = partitionSeries.map(id);
    if (
        countSeries.length !== 1 ||
        partitionSeries.length >= autoscalePartitionLimit ||
        !partitionIds.every(Boolean) ||
        new Set(partitionIds).size !== partitionIds.length
    ) {
        return new Map();
    }
    const contributions = new Map<number, { count: number; total: number }>();
    for (const series of partitionSeries) {
        for (const [hour, value] of samplesByTime(series.data ?? [], start, end, HOUR)) {
            const sum = contributions.get(hour) ?? { count: 0, total: 0 };
            sum.count++;
            sum.total += value;
            contributions.set(hour, sum);
        }
    }
    const result = new Map<number, number>();
    for (const [hour, { count, total }] of contributions) {
        const complete = countBySeries.every((series) => {
            for (let time = hour; time < hour + HOUR; time += countIntervalMs) {
                if (series.get(time) !== count) {
                    return false;
                }
            }
            return true;
        });
        if (complete && Number.isFinite(total)) {
            result.set(hour, total);
        }
    }
    return result;
}

export async function readOfferHourlyHistory(
    client: MonitorClient,
    resourceUri: string,
    metric: 'NormalizedRUConsumption' | 'ProvisionedThroughput',
    offer: { databaseId: string; containerId?: string; now: number; createdAt?: number; capacity: number },
    region?: string,
): Promise<HourlyThroughputHistory> {
    const { databaseId, containerId, now, createdAt, capacity } = offer;
    const end = Math.floor(now / HOUR) * HOUR;
    const start = end - 30 * DAY;
    const filter =
        throughputOfferFilter(databaseId, containerId) +
        (region === undefined ? '' : ` and Region eq '${escapeODataLiteral(region)}'`);
    const response = await readMetrics(
        client,
        resourceUri,
        {
            metricnames: metric,
            aggregation: 'Maximum',
            timespan: `${new Date(start).toISOString()}/${new Date(end).toISOString()}`,
            interval: 'PT1H',
            filter,
            top: 2,
        },
        [databaseId, containerId ?? ''],
    );
    const returned = scopedThroughputSeries(response, metric, databaseId, containerId, region);
    const values =
        returned.length === 1 &&
        autoscaleSeries(response, metric).length === 1 &&
        !returned[0].metadatavalues?.some(
            ({ name }) => !['databasename', 'collectionname', 'region'].includes(name?.value?.toLowerCase() ?? ''),
        ) &&
        (!response.interval || response.interval === 'PT1H')
            ? samplesByTime(returned[0].data ?? [], start, end, HOUR)
            : new Map<number, number>();
    const knownExistence =
        createdAt ??
        [...values].reduce((earliest, [time, value]) => (value > 0 ? Math.min(time, earliest) : earliest), Infinity);
    return throughputHistory(
        now,
        [...values]
            .filter(([time, value]) => value > 0 || time >= knownExistence)
            .map(
                ([time, value]) =>
                    [time, metric === 'ProvisionedThroughput' ? (100 * value) / capacity : value] as const,
            ),
        createdAt,
    );
}

function samplesByTime(
    data: readonly { timeStamp: Date; maximum?: number }[],
    start: number,
    end: number,
    intervalMs: number,
): Map<number, number> {
    const result = new Map<number, number>();
    const seen = new Set<number>();
    for (const point of data) {
        const ts = parseMonitorTimestamp(point.timeStamp);
        if (ts === undefined || ts < start || ts >= end || ts % intervalMs !== 0) {
            continue;
        }
        const value = pickPointValue(point, 'Maximum');
        if (seen.has(ts)) {
            result.delete(ts);
        } else if (value !== undefined && value >= 0) {
            result.set(ts, value);
        }
        seen.add(ts);
    }
    return result;
}

/**
 * Reads one autoscale offer's `AutoscaledRU` (`Maximum`) over the 30-day window, split by
 * `PhysicalPartitionId`, sums the per-partition provisioned value at each timestamp (the offer's provisioned
 * value is the sum across partitions), and normalises by the configured max to a 0..100 "how much of the max was
 * provisioned" series. Returns its peak/average duty cycle for DX-011 (peak band) and DX-013 (steady-high read).
 */
export async function getAutoscaleUtilization(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string | undefined,
    configuredMaxRu: number,
    report?: { now: number; createdAt?: number; region?: string },
): Promise<AutoscaleUtilizationSummary> {
    if (!Number.isFinite(configuredMaxRu) || configuredMaxRu <= 0) {
        throw new Error('Autoscale utilization requires a finite positive configured maximum.');
    }
    const offerFilter =
        throughputOfferFilter(databaseId, containerId) +
        (report?.region === undefined ? '' : ` and Region eq '${escapeODataLiteral(report.region)}'`);
    const filter = `${offerFilter} and PhysicalPartitionId eq '*'`;
    const observation = DIAGNOSTIC_POLICY.autoscaleUtilization.observation;
    const end = report && Math.floor(report.now / observation.bucketMs) * observation.bucketMs;
    const timespan = advisoryTimespan(observation, end);
    const dimensions = [databaseId, containerId ?? ''];
    if (report && end !== undefined) {
        const start = end - observation.windowMs;
        const totals = new Map<number, number>();
        let failedChunk: PromiseRejectedResult | undefined;
        // Keep five-minute requests below 1,440 datapoints per series. A missing chunk cannot fill the window.
        for (let chunkStart = start; chunkStart < end; chunkStart += 5 * DAY) {
            const chunkEnd = Math.min(end, chunkStart + 5 * DAY);
            const range = `${new Date(chunkStart).toISOString()}/${new Date(chunkEnd).toISOString()}`;
            const [scaled, counts] = await Promise.allSettled([
                readMetrics(
                    client,
                    resourceUri,
                    {
                        metricnames: 'AutoscaledRU',
                        aggregation: 'Maximum',
                        timespan: range,
                        interval: observation.interval,
                        filter,
                        top: autoscalePartitionLimit,
                    },
                    dimensions,
                ),
                readMetrics(
                    client,
                    resourceUri,
                    {
                        metricnames: 'PhysicalPartitionCount',
                        aggregation: 'Maximum',
                        timespan: range,
                        interval: 'PT5M',
                        filter: offerFilter,
                        top: 2,
                    },
                    dimensions,
                ),
            ]);
            if (scaled.status === 'rejected' || counts.status === 'rejected') {
                failedChunk ??=
                    scaled.status === 'rejected' ? scaled : counts.status === 'rejected' ? counts : undefined;
                continue;
            }
            if (
                (scaled.value.interval && scaled.value.interval !== observation.interval) ||
                (counts.value.interval && counts.value.interval !== 'PT5M')
            ) {
                continue;
            }
            for (const [time, value] of measuredAutoscaleTotals(
                scaled.value,
                counts.value,
                chunkStart,
                chunkEnd,
                databaseId,
                containerId,
                report.region,
            )) {
                totals.set(time, value);
            }
        }
        if (!totals.size && failedChunk) {
            throw failedChunk.reason;
        }
        const hourlyHistory = throughputHistory(
            report.now,
            [...totals].map(([time, value]) => [time, (100 * value) / configuredMaxRu] as const),
            report.createdAt,
        );
        const samples = [...hourlyHistory.percentByHour.values()];
        return {
            hourlyHistory,
            sampleCount: samples.length,
            peakPercent: samples.length ? Math.max(...samples) : 0,
            avgPercent: samples.length ? samples.reduce((sum, value) => sum + value, 0) / samples.length : 0,
        };
    }
    const response = await readMetrics(
        client,
        resourceUri,
        {
            metricnames: 'AutoscaledRU',
            aggregation: 'Maximum',
            timespan,
            interval: observation.interval,
            filter,
        },
        dimensions,
    );

    // timestamp → summed AutoscaledRU across the container's physical partitions.
    const totals = new Map<number, number>();
    for (const metric of response.value ?? []) {
        if (metric.errorCode && metric.errorCode !== 'Success') {
            throw new Error(metric.errorMessage ?? metric.errorCode);
        }
        for (const series of metric.timeseries ?? []) {
            for (const point of series.data ?? []) {
                const value = pickPointValue(point, 'Maximum');
                if (value === undefined) {
                    continue;
                }
                const ts = parseMonitorTimestamp(point.timeStamp);
                if (ts === undefined) {
                    continue;
                }
                totals.set(ts, (totals.get(ts) ?? 0) + value);
            }
        }
    }

    if (totals.size === 0) {
        return { peakPercent: 0, avgPercent: 0, sampleCount: 0 };
    }
    const scale = 100 / configuredMaxRu;
    const percents = [...totals.values()].map((v) => v * scale);
    const avgPercent = percents.reduce((sum, v) => sum + v, 0) / percents.length;
    const peakPercent = Math.max(...percents);
    return { peakPercent, avgPercent, sampleCount: percents.length };
}

/** Exact reads have the same evidentiary requirements as grouped reads. */
export async function getContainerIndexingMetric(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string,
    metricName: IndexingMetric,
    now: number,
): Promise<IndexingHistory | undefined> {
    const observation = DIAGNOSTIC_POLICY.indexing.observation;
    const top = 2;
    const response = await readMetrics(
        client,
        resourceUri,
        {
            metricnames: metricName,
            aggregation: 'Maximum',
            timespan: advisoryTimespan(observation, now),
            interval: observation.interval,
            filter: containerFilter(databaseId, containerId),
            top,
        },
        [databaseId, containerId],
    );
    return parseIndexingHistories(response, databaseId, [containerId], now, top).get(containerId)?.[metricName];
}

export async function getContainerIndexingUsage(
    client: MonitorClient,
    resourceUri: string,
    databaseId: string,
    containerId: string,
    now = Date.now(),
): Promise<{ indexUsageBytes?: number; dataUsageBytes?: number }> {
    const read = (metricName: 'IndexUsage' | 'DataUsage') =>
        getContainerIndexingMetric(client, resourceUri, databaseId, containerId, metricName, now);
    const [IndexUsage, DataUsage] = await Promise.all([read('IndexUsage'), read('DataUsage')]);
    return latestPairedIndexingSizes({ IndexUsage, DataUsage });
}
