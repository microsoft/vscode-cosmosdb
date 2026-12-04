/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import { dims, mockClient, type Series } from '../../testFixtures';
import {
    getAutoscaleUtilization,
    getContainerIdleEvidence,
    getContainerIdlePeak,
    getContainerIndexingUsage,
    getContainerMergeStoragePeak,
    getContainerPartitionCount,
} from './metrics';

const timestamp = '2026-01-01T00:00:00.000Z';
const fixtureNow = Date.parse('2026-01-01T12:00:00.000Z');
const readers = [
    { metric: 'TotalRequestUnits', read: getContainerIdlePeak, regionalPeak: 60, emptyPeak: undefined },
    { metric: 'PhysicalPartitionCount', read: getContainerPartitionCount, regionalPeak: 8, emptyPeak: undefined },
    { metric: 'DataUsage', read: getContainerMergeStoragePeak, regionalPeak: 8, emptyPeak: undefined },
];

describe.each(readers)('$metric container evidence', ({ metric, read, regionalPeak, emptyPeak }) => {
    it.each([
        { label: 'missing metric', value: [] },
        { label: 'missing series', value: [{ timeseries: [] }] },
        { label: 'empty series', value: [{ timeseries: [{ data: [] }] }] },
        {
            label: 'invalid samples',
            value: [
                {
                    timeseries: [
                        {
                            data: [
                                { timeStamp: timestamp, total: null, maximum: null },
                                { timeStamp: timestamp, total: NaN, maximum: Infinity },
                                { timeStamp: 'invalid', total: 0, maximum: 0 },
                            ],
                        },
                    ],
                },
            ],
        },
    ])('applies the metric-specific empty policy to $label', async ({ value }) => {
        const client = mockClient({ [metric]: { value } });
        expect(await read(client, 'resource', 'db', 'container')).toBe(emptyPeak);
    });

    it('propagates request failures instead of treating them as empty telemetry', async () => {
        const client = mockClient({});
        const error = new Error('Metric request failed');
        vi.spyOn(client.metrics, 'list').mockRejectedValueOnce(error);
        await expect(read(client, 'resource', 'db', 'container')).rejects.toBe(error);
    });

    describe('diagnostic offer scope and indexing window', () => {
        it('pairs storage sizes from the same bucket, ignoring newer unpaired samples', async () => {
            const now = Date.parse('2026-01-01T00:15:00.000Z');
            const start = Date.parse('2025-12-31T18:15:00.000Z');
            const storage = (metric: 'IndexUsage' | 'DataUsage') => ({
                interval: 'PT5M',
                timespan: '2025-12-31T18:15:00.000Z/2026-01-01T00:15:00.000Z',
                value: [
                    {
                        name: { value: metric },
                        unit: 'Bytes',
                        timeseries: [
                            {
                                metadatavalues: [
                                    { name: { value: 'DatabaseName' }, value: 'db' },
                                    { name: { value: 'CollectionName' }, value: 'container' },
                                ],
                                data: Array.from({ length: 72 }, (_, i) => ({
                                    timeStamp: new Date(start + i * 300_000).toISOString(),
                                    maximum:
                                        i === 69
                                            ? metric === 'IndexUsage'
                                                ? 30
                                                : 100
                                            : i === 70 && metric === 'IndexUsage'
                                              ? 40
                                              : i === 71 && metric === 'DataUsage'
                                                ? 200
                                                : undefined,
                                })),
                            },
                        ],
                    },
                ],
            });
            const client = mockClient({ IndexUsage: storage('IndexUsage'), DataUsage: storage('DataUsage') });
            const list = vi.spyOn(client.metrics, 'list');
            expect(await getContainerIndexingUsage(client, 'resource', 'db', 'container', now)).toEqual({
                indexUsageBytes: 30,
                dataUsageBytes: 100,
            });
            expect(list).toHaveBeenCalledWith(
                'resource',
                expect.objectContaining({
                    interval: 'PT5M',
                    timespan: '2025-12-31T18:15:00.000Z/2026-01-01T00:15:00.000Z',
                    filter: "CollectionName eq 'container' and DatabaseName eq 'db'",
                }),
            );
        });

        it('retains missing index telemetry rather than turning it into zero', async () => {
            const client = mockClient({
                IndexUsage: { value: [] },
                DataUsage: { value: [{ timeseries: [{ data: [{ timeStamp: timestamp, maximum: 100 }] }] }] },
            });
            expect(await getContainerIndexingUsage(client, 'resource', 'db', 'container')).toEqual({});
        });

        it('queries the empty collection dimension for a shared autoscale offer', async () => {
            const client = mockClient({
                AutoscaledRU: {
                    value: [
                        {
                            timeseries: [
                                { data: [{ timeStamp: timestamp, maximum: 200 }] },
                                { data: [{ timeStamp: timestamp, maximum: 200 }] },
                            ],
                        },
                    ],
                },
            });
            const list = vi.spyOn(client.metrics, 'list');
            expect(await getAutoscaleUtilization(client, 'resource', 'db', undefined, 4000)).toEqual({
                peakPercent: 10,
                avgPercent: 10,
                sampleCount: 1,
            });
            expect(list).toHaveBeenCalledWith(
                'resource',
                expect.objectContaining({
                    filter: "CollectionName eq '' and DatabaseName eq 'db' and PhysicalPartitionId eq '*'",
                }),
            );
        });

        it('reads shared idle consumption from authoritative member containers', async () => {
            const client = mockClient({
                TotalRequestUnits: {
                    value: [
                        {
                            name: { value: 'TotalRequestUnits' },
                            timeseries: [{ data: [{ timeStamp: timestamp, total: 0 }] }],
                        },
                    ],
                },
            });
            const list = vi.spyOn(client.metrics, 'list');
            expect(await getContainerIdlePeak(client, 'resource', 'db', undefined, fixtureNow, ['member'])).toBe(0);
            expect(list).toHaveBeenCalledExactlyOnceWith(
                'resource',
                expect.objectContaining({ filter: "CollectionName eq 'member' and DatabaseName eq 'db'" }),
            );
        });

        describe('retirement evidence from Azure Monitor', () => {
            const bucket = 5 * 60 * 1000;
            const readings = 8640;
            const start = fixtureNow - readings * bucket;

            it.each([
                { change: 'none', peak: 0, complete: true },
                { change: 'duplicate', peak: 0, complete: false },
                { change: 'missing', peak: 0, complete: false },
                { change: 'null', peak: 0, complete: false },
                { change: 'open positive', peak: 0.001, complete: false },
                { change: 'positive', peak: 0.001, complete: false },
                { change: 'partial region', peak: 0, complete: false },
            ])('requires verified completed buckets with $change', async ({ change, peak, complete }) => {
                const data = Array.from({ length: readings }, (_, index) => ({
                    timeStamp: new Date(start + index * bucket).toISOString(),
                    total: index === 1 && change === 'null' ? null : index === 1 && change === 'positive' ? 0.001 : 0,
                }));
                if (change === 'missing') {
                    data.splice(1, 1);
                } else if (change === 'duplicate') {
                    data[1] = data[0];
                } else if (change === 'open positive') {
                    data.push({ timeStamp: new Date(fixtureNow).toISOString(), total: 0.001 });
                }
                const metadatavalues =
                    change === 'partial region' ? [{ name: { value: 'Region' }, value: 'west' }] : undefined;
                const response = {
                    interval: 'PT5M',
                    value: [{ name: { value: 'TotalRequestUnits' }, timeseries: [{ data, metadatavalues }] }],
                };
                const client = mockClient({ TotalRequestUnits: response });
                expect(
                    await getContainerIdleEvidence(client, 'resource', 'db', 'container', fixtureNow + 1000),
                ).toEqual({
                    peakRuPerBucket: peak,
                    completeZeroWindow: complete,
                });
            });

            it.each([
                ['NormalizedRUConsumption', 'db', 'member'],
                ['TotalRequestUnits', 'wrong-db', 'member'],
                ['TotalRequestUnits', 'db', 'dedicated-sibling'],
            ])('rejects a complete zero grid from %s for %s/%s', async (name, databaseId, containerId) => {
                const response = {
                    interval: 'PT5M',
                    value: [
                        {
                            name: { value: name },
                            timeseries: [
                                {
                                    metadatavalues: dims(databaseId, containerId),
                                    data: Array.from({ length: readings }, (_, index) => ({
                                        timeStamp: new Date(start + index * bucket).toISOString(),
                                        total: 0,
                                    })),
                                },
                            ],
                        },
                    ],
                };
                const client = mockClient({ TotalRequestUnits: response });

                await expect(
                    getContainerIdleEvidence(client, 'resource', 'db', undefined, fixtureNow, ['member']),
                ).resolves.toEqual({ peakRuPerBucket: undefined, completeZeroWindow: false });
            });
        });
    });

    it('preserves an observed zero and scopes both escaped identifiers without wildcard dimensions', async () => {
        const client = mockClient({
            [metric]: {
                value: [
                    {
                        name: { value: metric },
                        timeseries: [{ data: [{ timeStamp: timestamp, total: 0, maximum: 0 }] }],
                    },
                ],
            },
        });
        const list = vi.spyOn(client.metrics, 'list');

        expect(await read(client, 'resource', "db'one", "container'two", fixtureNow)).toBe(0);
        expect(list).toHaveBeenCalledWith(
            'resource',
            expect.objectContaining({
                metricnames: metric,
                filter: "CollectionName eq 'container''two' and DatabaseName eq 'db''one'",
            }),
        );
        expect(list.mock.calls[0][1]?.top).toBeUndefined();
    });

    it('combines regional samples without relying on dimension metadata', async () => {
        const timeseries: Series[] = [
            {
                data: [
                    { timeStamp: timestamp, total: 20, maximum: 4 },
                    { timeStamp: '2026-01-01T00:05:00.000Z', total: 50, maximum: 6 },
                ],
            },
            { data: [{ timeStamp: timestamp, total: 40, maximum: 8 }] },
        ];
        const client = mockClient({ [metric]: { value: [{ name: { value: metric }, timeseries }] } });

        expect(await read(client, 'resource', 'db', 'container', fixtureNow)).toBe(regionalPeak);
    });

    it('rejects metric-level failures even when the response contains zero-valued samples', async () => {
        const response = {
            value: [
                {
                    errorCode: 'InternalServerError',
                    errorMessage: 'Incomplete metric response',
                    timeseries: [{ data: [{ timeStamp: timestamp, total: 0, maximum: 0 }] }],
                },
            ],
        };
        const client = mockClient({ [metric]: response });

        await expect(read(client, 'resource', 'db', 'container')).rejects.toThrow('Incomplete metric response');
    });
});
