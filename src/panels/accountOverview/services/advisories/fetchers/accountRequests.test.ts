/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import { mockClient, throwingClient } from '../../testFixtures';
import { DEFAULT_ADVISORY_THRESHOLDS } from '../core/thresholds';
import { analyzeDerivedAdvisories } from '../engine';
import { getAccountRequestStatusCounts, getServerlessRequestCounts, getThrottledOperationCounts } from './metrics';

const now = Date.parse('2026-11-09T12:15:00.000Z');
const timeStamp = '2026-11-09T11:00:00.000Z';
const series = (dimension: string, value: string, count: number) => ({
    metadatavalues: [{ name: { value: dimension }, value }],
    data: [{ timeStamp, count }],
});

describe('account request metric collection', () => {
    it('sums same-hour regional counts without mixing hours or including the open hour', async () => {
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [
                            ...['west', 'east'].map((region, index) => {
                                const regionSeries = series('StatusCode', '200', index === 0 ? 900 : 100);
                                return {
                                    ...regionSeries,
                                    metadatavalues: [
                                        ...regionSeries.metadatavalues,
                                        { name: { value: 'Region' }, value: region },
                                    ],
                                };
                            }),
                            series('StatusCode', '429', 50),
                            {
                                ...series('StatusCode', '404', 10),
                                data: [
                                    { timeStamp, count: 10 },
                                    { timeStamp: '2026-11-09T10:00:00.000Z', count: 20 },
                                    { timeStamp: '2026-11-09T12:00:00.000Z', count: 500 },
                                ],
                            },
                        ],
                    },
                ],
            },
        });
        const list = vi.spyOn(client.metrics, 'list');
        expect(await getAccountRequestStatusCounts(client, 'account', now)).toEqual([
            { hourStart: Date.parse('2026-11-09T10:00:00.000Z'), counts: { 404: 20 } },
            { hourStart: Date.parse(timeStamp), counts: { 200: 1000, 429: 50, 404: 10 } },
        ]);
        expect(list).toHaveBeenCalledExactlyOnceWith('account', {
            metricnames: 'TotalRequests',
            aggregation: 'Count',
            interval: 'PT1H',
            timespan: '2026-11-02T12:00:00.000Z/2026-11-09T12:00:00.000Z',
            filter: "StatusCode eq '*'",
            top: 1000,
        });
    });

    it('does not count a duplicate series as additional traffic or grade a Serverless incident from it', async () => {
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [
                            series('StatusCode', '200', 880),
                            series('StatusCode', '429', 120),
                            series('statuscode', '429', 120),
                        ],
                    },
                ],
            },
        });
        const hours = await getServerlessRequestCounts(client, 'account', 'db', 'items', now);
        const report = analyzeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: false,
                partitions: [],
                storage: [],
                indexing: [],
                serverlessThrottling: [{ databaseId: 'db', containerId: 'items', hours, observationEnd: now }],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(hours).toEqual([{ hourStart: Date.parse(timeStamp), counts: { 200: 880, 429: 120 }, incomplete: true }]);
        expect(report.advisories).toEqual([]);
        expect(report.observations?.[0]?.description).toMatch(/observed 120 HTTP 429 responses.*not verified/);
    });

    it.each([
        [0, 120],
        [120, 0],
    ])('withholds conflicting counts of %i and %i regardless of response order', async (first, second) => {
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [
                            series('StatusCode', '200', 880),
                            series('StatusCode', '429', first),
                            series('StatusCode', '429', second),
                        ],
                    },
                ],
            },
        });

        await expect(getServerlessRequestCounts(client, 'account', 'db', 'items', now)).resolves.toEqual([
            { hourStart: Date.parse(timeStamp), counts: { 200: 880 }, incomplete: true },
        ]);
    });

    it('keeps a fully conflicted hour in coverage without inventing counts or grading it', async () => {
        const previous = '2026-11-09T10:00:00.000Z';
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [
                            { ...series('StatusCode', '429', 120), data: [{ timeStamp: previous, count: 120 }] },
                            { ...series('StatusCode', '429', 200), data: [{ timeStamp: previous, count: 200 }] },
                            series('StatusCode', '200', 1000),
                        ],
                    },
                ],
            },
        });
        const hours = await getServerlessRequestCounts(client, 'account', 'db', 'items', now);
        const report = analyzeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: false,
                partitions: [],
                storage: [],
                indexing: [],
                serverlessThrottling: [{ databaseId: 'db', containerId: 'items', hours, observationEnd: now }],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(hours).toEqual([
            { hourStart: Date.parse(previous), counts: {}, incomplete: true },
            { hourStart: Date.parse(timeStamp), counts: { 200: 1000 } },
        ]);
        expect(report.advisories).toEqual([]);
        expect(report.observations ?? []).toEqual([]);
        expect(report.detectorCoverage.find(({ rule }) => rule === 'ServerlessThrottling')).toMatchObject({
            status: 'partial',
            evaluatedCount: 1,
            insufficientDataCount: 1,
        });
    });

    it('uses the same observation for the 429-only operation split', async () => {
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [series('OperationType', 'Create', 30), series('OperationType', 'Read', 20)],
                    },
                ],
            },
        });
        const list = vi.spyOn(client.metrics, 'list');
        expect(await getThrottledOperationCounts(client, 'account', now)).toEqual([
            { hourStart: Date.parse(timeStamp), counts: { Create: 30, Read: 20 } },
        ]);
        expect(list).toHaveBeenCalledExactlyOnceWith(
            'account',
            expect.objectContaining({
                filter: "StatusCode eq '429' and OperationType eq '*'",
                timespan: '2026-11-02T12:00:00.000Z/2026-11-09T12:00:00.000Z',
                interval: 'PT1H',
                aggregation: 'Count',
            }),
        );
    });

    it('does not turn absent, malformed or nonpositive samples into measured counts', async () => {
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [
                            series('StatusCode', '200', -1),
                            series('StatusCode', '404', Infinity),
                            series('StatusCode', '429', NaN),
                            series('StatusCode', '500', 0),
                            series('OperationType', 'Create', 100),
                            {
                                ...series('StatusCode', '403', 10),
                                data: [
                                    { timeStamp: 'invalid', count: 10 },
                                    { timeStamp, total: 10 },
                                ],
                            },
                            { data: [{ timeStamp, count: 1000 }] },
                        ],
                    },
                ],
            },
        });
        expect(await getAccountRequestStatusCounts(client, 'account', now)).toEqual([
            { hourStart: Date.parse(timeStamp), counts: {}, incomplete: true },
        ]);
        expect(await getAccountRequestStatusCounts(mockClient({}), 'account', now)).toEqual([]);
    });

    it('retains known counts without grading the affected hour or suppressing a separate valid hour', async () => {
        const previous = '2026-11-09T10:00:00.000Z';
        const client = mockClient({
            TotalRequests: {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        timeseries: [
                            {
                                ...series('StatusCode', '200', 900),
                                data: [
                                    { timeStamp, count: 900 },
                                    { timeStamp: previous, count: 990 },
                                ],
                            },
                            {
                                ...series('StatusCode', '503', 100),
                                data: [
                                    { timeStamp, count: 100 },
                                    { timeStamp: previous, count: 10 },
                                ],
                            },
                            series('StatusCode', '201', -1),
                            series('StatusCode', '429', 300),
                        ],
                    },
                ],
            },
        });
        const hours = await getAccountRequestStatusCounts(client, 'account', now);
        const report = analyzeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: false,
                partitions: [],
                storage: [],
                indexing: [],
                accountResponseHours: hours,
                serverlessThrottling: [{ databaseId: 'db', containerId: 'items', hours, observationEnd: now }],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );

        expect(report.advisories.map(({ rule, severity }) => ({ rule, severity }))).toEqual([
            { rule: 'NonThrottlingErrors', severity: 'Low' },
        ]);
        expect(
            report.observations?.find(
                ({ rule, intervalStart }) => rule === 'NonThrottlingErrors' && intervalStart === Date.parse(timeStamp),
            )?.description,
        ).toMatch(/HTTP 503: 100.*total number of attempts is not verified/);
        expect(report.observations?.find(({ rule }) => rule === 'ServerlessThrottling')?.description).toMatch(
            /observed 300 HTTP 429 responses.*total number of attempts is not verified/,
        );
    });

    it.each([getAccountRequestStatusCounts, getThrottledOperationCounts])(
        'propagates denied and metric-level failures from %s',
        async (read) => {
            await expect(read(throwingClient({ statusCode: 403 }), 'account', now)).rejects.toMatchObject({
                statusCode: 403,
            });
            const response = {
                value: [
                    {
                        name: { value: 'TotalRequests' },
                        errorCode: 'InternalServerError',
                        errorMessage: 'Incomplete response',
                        timeseries: [series('StatusCode', '200', 1000)],
                    },
                ],
            };
            const client = mockClient({ TotalRequests: response });
            await expect(read(client, 'account', now)).rejects.toThrow('Incomplete response');
        },
    );

    it('rejects potentially truncated responses instead of claiming complete totals', async () => {
        const response = {
            value: [
                {
                    name: { value: 'TotalRequests' },
                    timeseries: Array.from({ length: 1000 }, () => series('OperationType', 'Create', 1)),
                },
            ],
        };
        const client = mockClient({ TotalRequests: response });
        await expect(getThrottledOperationCounts(client, 'account', now)).rejects.toThrow('may be truncated');
    });
});
