/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MonitorClient, type MetricsListOptionalParams, type Response as MetricsResponse } from '@azure/arm-monitor';
import { vi } from 'vitest';
import { dims } from '../../testFixtures';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';

export function indexingMetricResponse(
    name: 'IndexUsage' | 'DataUsage',
    options: MetricsListOptionalParams | undefined,
    database: string,
    members: readonly { container: string; readings: readonly (number | undefined)[]; truncated?: boolean }[],
): MetricsResponse {
    const response = metricResponse(
        name,
        members.map(() => []),
    );
    response.interval = options?.interval;
    response.timespan = options?.timespan ?? '';
    const first = Date.parse(response.timespan.split('/')[0]);
    const { windowMs, bucketMs } = DIAGNOSTIC_POLICY.indexing.observation;
    const slots = windowMs / bucketMs;
    response.value[0].unit = 'Bytes';
    response.value[0].timeseries?.forEach((series, i) => {
        const { container, readings, truncated } = members[i];
        series.metadatavalues = dims(database, container);
        series.data = Array.from({ length: truncated ? readings.length : slots }, (_, slot) => ({
            timeStamp: new Date(first + slot * bucketMs),
            maximum: readings[slot],
        }));
    });
    return response;
}

export function requestMetricResponse(
    dimension: 'StatusCode' | 'OperationType',
    firstHour: number,
    buckets: readonly Readonly<Record<string, number>>[],
): MetricsResponse {
    const keys = [...new Set(buckets.flatMap((counts) => Object.keys(counts)))];
    const response = metricResponse(
        'TotalRequests',
        keys.map(() => []),
        'count',
    );
    response.value[0].timeseries?.forEach((series, index) => {
        const key = keys[index];
        series.metadatavalues = [{ name: { value: dimension }, value: key }];
        series.data = buckets.flatMap((counts, hour) => {
            const count = counts[key];
            return count === undefined ? [] : [{ timeStamp: new Date(firstHour + hour * 3_600_000), count }];
        });
    });
    return response;
}

export function idleMetricResponse(
    options: MetricsListOptionalParams | undefined,
    bucketReading: (index: number) => number | null | undefined,
): MetricsResponse {
    const response = metricResponse('TotalRequestUnits', [[]], 'total');
    const [start, end] = (options?.timespan ?? '').split('/').map(Date.parse);
    response.interval = options?.interval;
    response.timespan = options?.timespan ?? '';
    const series = response.value[0].timeseries?.[0];
    if (series) {
        series.metadatavalues = [];
        const bucketMs = 5 * 60 * 1000;
        for (let timestamp = start, index = 0; timestamp + bucketMs <= end; timestamp += bucketMs, index++) {
            const total = bucketReading(index);
            if (total !== undefined) {
                series.data?.push({ timeStamp: new Date(timestamp), total: total ?? undefined });
            }
        }
    }
    return response;
}

export async function withMetrics<T>(
    response: MetricsResponse | ((options?: MetricsListOptionalParams) => MetricsResponse | Promise<MetricsResponse>),
    action: (client: MonitorClient) => Promise<T>,
): Promise<T> {
    const client = new MonitorClient(
        {
            getToken: async () => {
                throw new Error('Network access is forbidden in CODA conformance.');
            },
        },
        'fixture',
    );
    const list = vi
        .spyOn(client.metrics, 'list')
        .mockImplementation(async (_resource, options) =>
            typeof response === 'function' ? response(options) : response,
        );
    try {
        return await action(client);
    } finally {
        list.mockRestore();
    }
}

export function metricResponse(
    name: string,
    series: readonly (readonly (number | undefined)[])[],
    aggregation: 'maximum' | 'total' | 'count' = 'maximum',
): MetricsResponse {
    return {
        timespan: '',
        value: [
            {
                id: 'fixture',
                type: 'Microsoft.Insights/metrics',
                name: { value: name },
                unit: 'Count',
                timeseries: series.map((values, partition) => ({
                    metadatavalues: [{ name: { value: 'PhysicalPartitionId' }, value: `${partition}` }],
                    data: values.map((value, index) => ({
                        timeStamp: new Date(Date.UTC(2026, 0, 1, index)),
                        [aggregation]: value,
                    })),
                })),
            },
        ],
    };
}
