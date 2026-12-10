/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API } from '../../../../AzureDBExperiences';
import type * as InventoryModule from '../inventory';
import type * as EngineModule from './engine';
import type * as MetricsModule from './fetchers/metrics';
import type * as PartitionEvidenceModule from './fetchers/partitionEvidence';

vi.mock('../inventory', () => ({
    getSqlInventoryDetails: vi.fn(),
}));

vi.mock('./fetchers/partitionEvidence', async (importOriginal) => ({
    ...(await importOriginal<typeof PartitionEvidenceModule>()),
    getRegionalPartitionEvidence: vi.fn(),
}));

vi.mock('./engine', () => ({
    analyzeDerivedAdvisories: vi.fn(),
}));

vi.mock('./fetchers/logs', () => ({
    fetchConsistencyReadRu: vi.fn(),
    fetchCrossPartitionShapes: vi.fn(),
    fetchSharedTrafficIntervals: vi.fn(async () => undefined),
    fetchIngestionIntervals: vi.fn(async () => undefined),
    logWindow: vi.fn(() => ({ startTime: new Date(0), endTime: new Date(1) })),
    probeCdbLogs: vi.fn(),
    selectDataPlaneSource: vi.fn(),
    requestLogWindow: vi.fn(() => ({ startTime: new Date(0), endTime: new Date(1) })),
}));

vi.mock('./fetchers/metrics', () => ({
    getAccountRequestStatusCounts: vi.fn(),
    getOfferRequestHours: vi.fn(),
    readOfferHourlyHistory: vi.fn(),
    getServerlessRequestCounts: vi.fn(async () => []),
    getThrottledOperationCounts: vi.fn(),
    getAutoscaleUtilization: vi.fn(),
    getContainerIdleEvidence: vi.fn(),
    getContainerIndexingUsage: vi.fn(),
    getContainerMergeStoragePeak: vi.fn(),
    getContainerPartitionCount: vi.fn(),
    getContainerStorageHistory: vi.fn(async () => new Map()),
}));

import { CosmosDBManagementClient, type ThroughputSettingsGetResults } from '@azure/arm-cosmosdb';
import { MonitorClient, type Response as MetricsResponse } from '@azure/arm-monitor';
import { createHttpHeaders } from '@azure/core-rest-pipeline';
import { getSqlInventoryDetails } from '../inventory';
import * as resourceAge from '../resourceAge';
import { GB, pagedItems } from '../testFixtures';
import { HOUR } from '../units';
import { collectDerivedAdvisories } from './collect';
import { DEFAULT_ADVISORY_THRESHOLDS, DIAGNOSTIC_POLICY } from './core/thresholds';
import { throughputHistory } from './core/throughputHistory';
import { type DerivedAdvisory, type DerivedAdvisoryRule } from './core/types';
import { analyzeDerivedAdvisories } from './engine';
import {
    fetchConsistencyReadRu,
    fetchCrossPartitionShapes,
    fetchSharedTrafficIntervals,
    fetchIngestionIntervals,
    probeCdbLogs,
    selectDataPlaneSource,
} from './fetchers/logs';
import {
    getAccountRequestStatusCounts,
    getAutoscaleUtilization,
    getContainerIdleEvidence,
    getContainerIndexingUsage,
    getContainerMergeStoragePeak,
    getContainerPartitionCount,
    getContainerStorageHistory,
    getOfferRequestHours,
    getServerlessRequestCounts,
    getThrottledOperationCounts,
    readOfferHourlyHistory,
} from './fetchers/metrics';
import { getRegionalPartitionEvidence } from './fetchers/partitionEvidence';

const oneRequestHour = (counts: Record<string, number>) => [{ hourStart: Date.UTC(2026, 0, 1), counts }];
const mockManualReadings = (hours: number, percent: number) =>
    vi.mocked(readOfferHourlyHistory).mockImplementation(async (_client, _id, _metric, { now, createdAt }) => {
        const end = Math.floor(now / HOUR) * HOUR;
        return throughputHistory(
            now,
            Array.from({ length: hours }, (_, i) => [end - (hours - i) * HOUR, percent] as const),
            createdAt,
        );
    });

beforeEach(() => {
    vi.mocked(getAccountRequestStatusCounts).mockResolvedValue(oneRequestHour({ 200: 1000 }));
    vi.mocked(selectDataPlaneSource).mockResolvedValue({ source: 'CDBDataPlaneRequests', hasData: true });
    vi.mocked(probeCdbLogs).mockResolvedValue({ available: false, reason: 'noData' });
    vi.mocked(getRegionalPartitionEvidence).mockResolvedValue({ regions: [] });
    vi.mocked(getOfferRequestHours).mockResolvedValue([]);
    vi.mocked(getServerlessRequestCounts).mockResolvedValue([]);
    mockManualReadings(0, 0);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
});

function inventoryRow(
    overrides: Partial<InventoryModule.InventoryContainerRow> = {},
): InventoryModule.InventoryContainerRow {
    return {
        databaseId: 'private-db',
        containerId: 'private-container',
        throughputMode: 'dedicated',
        throughputRU: 1000,
        offerLevel: 'container',
        offerThroughputMode: 'manual',
        resourceCreatedAt: '2020-01-01T00:00:00.000Z',
        partitionKeyPaths: [],
        indexingMode: 'consistent',
        excludedPathCount: 0,
        userExcludedPathCount: 0,
        compositeIndexCount: 0,
        health: 'Healthy',
        ...overrides,
    };
}

function advisory(rule: DerivedAdvisoryRule, scope?: string): DerivedAdvisory {
    return {
        id: `${rule}:${scope ?? 'account'}`,
        rule,
        severity: 'Low',
        title: rule,
        rationale: rule,
        suggestedAction: rule,
        thresholdReference: rule,
        scope,
    };
}

function params(overrides: Partial<Parameters<typeof collectDerivedAdvisories>[0]> = {}) {
    return {
        monitorClient: {
            metrics: { list: vi.fn(async () => ({ value: [] })) },
            diagnosticSettings: { list: () => pagedItems([]) },
        } as unknown as MonitorClient,
        cosmosClient: {
            databaseAccounts: {
                get: vi.fn(async () => ({ systemData: { createdAt: '2026-01-01T00:00:00.000Z' } })),
            },
        } as unknown as CosmosDBManagementClient,
        accountId: '/subscriptions/test/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/acct',
        resourceGroup: 'rg',
        accountName: 'acct',
        isServerless: false,
        advisoryThresholds: DEFAULT_ADVISORY_THRESHOLDS,
        accountConfig: {
            accountName: 'acct-prod',
            regionCount: 2,
            multiRegionWritesEnabled: false,
            writeRegionCount: 1,
            api: API.Core,
            backupPolicy: { type: 'Periodic' },
            perRegionPerPartitionAutoscaleEnabled: true,
        },
        logsClient: { queryResource: vi.fn() },
        ...overrides,
    };
}

describe('collectDerivedAdvisories parity wiring', () => {
    it.each([
        'present',
        'empty',
        'denied',
        'incompleteElsewhere',
        'incompleteMember',
        'singletonDenied',
        'applicablePoolDenied',
    ] as const)('classifies a verified one-member pool when request logs are %s', async (state) => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        const singletonDenied = state === 'singletonDenied';
        const applicablePoolDenied = state === 'applicablePoolDenied';
        const mixed = singletonDenied || applicablePoolDenied;
        const incompleteElsewhere = state === 'incompleteElsewhere';
        const incompleteMember = state === 'incompleteMember';
        const probeDenied = state === 'denied' || applicablePoolDenied;
        const hasData = state !== 'empty' && !probeDenied && !incompleteMember;
        const pool = inventoryRow({
            throughputMode: 'shared',
            offerLevel: 'database',
            offerThroughputMode: 'manual',
            indexingMode: 'none',
        });
        const offers = ['private-db', ...(mixed ? ['other'] : [])].map((databaseId) => ({
            databaseId,
            throughputMode: 'shared' as const,
            offerLevel: 'database' as const,
            offerThroughputMode: 'manual' as const,
            throughputRU: 1000,
            resourceCreatedAt: '2020-01-01T00:00:00.000Z',
        }));
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows: [
                pool,
                ...(mixed
                    ? [
                          { ...pool, databaseId: 'other', containerId: 'one' },
                          { ...pool, databaseId: 'other', containerId: 'two' },
                      ]
                    : []),
                ...(incompleteElsewhere
                    ? [inventoryRow({ databaseId: 'other', throughputRU: undefined, indexingMode: 'none' })]
                    : []),
                ...(incompleteMember
                    ? [inventoryRow({ containerId: 'unverified', throughputRU: undefined, indexingMode: 'none' })]
                    : []),
            ],
            offers,
            databases: [],
            throughputInventoryComplete: !incompleteElsewhere && !incompleteMember,
        });
        vi.mocked(selectDataPlaneSource).mockImplementation(async (_client, _resource, _window, report) => {
            if (probeDenied) {
                report?.({
                    operation: 'probeDataPlane5M',
                    kind: 'accessDenied',
                    reason: 'rbac',
                    codes: [],
                    messages: [],
                });
                return undefined;
            }
            return { source: 'CDBDataPlaneRequests', hasData };
        });
        vi.mocked(probeCdbLogs).mockResolvedValue({ available: true, hasData: false });
        vi.mocked(fetchSharedTrafficIntervals).mockImplementation(
            async (_client, _resource, databaseId, sharedRu, _window, report) => {
                if (singletonDenied && databaseId === pool.databaseId) {
                    report?.({
                        operation: 'sharedThroughput',
                        kind: 'accessDenied',
                        reason: 'rbac',
                        codes: [],
                        messages: [],
                    });
                    throw new Error('Simulated log access denial');
                }
                return {
                    databaseId,
                    sharedRu,
                    collections: [],
                    trafficIntervals: [
                        {
                            start: Date.UTC(2026, 0, 1),
                            complete: true,
                            collections: (mixed ? ['one', 'two'] : ['private-container']).map((containerId) => ({
                                containerId,
                                requests: 200,
                                throttledRequests: 4,
                                ruConsumed: 100,
                            })),
                        },
                    ],
                };
            },
        );

        const onLogsDiagnostic = vi.fn();
        const result = await collectDerivedAdvisories(params({ onLogsDiagnostic }));

        expect(result.detectorCoverage.find(({ rule }) => rule === 'SharedThroughputStarvation')).toMatchObject({
            status: singletonDenied
                ? 'evaluated'
                : incompleteElsewhere || applicablePoolDenied
                  ? 'partial'
                  : incompleteMember
                    ? 'insufficientData'
                    : 'notApplicable',
            evaluatedCount: Number(singletonDenied),
            notApplicableCount: Number(!incompleteMember),
            unavailableReasons: applicablePoolDenied ? ['rbac'] : [],
        });
        const observation = result.observations?.find(
            ({ rule, scope }) => rule === 'SharedThroughputStarvation' && scope === pool.databaseId,
        );
        expect(observation?.description).toBe(
            hasData && !mixed ? 'Verified shared members returned 4 observed HTTP 429 responses.' : undefined,
        );
        expect(result.logSource.available).toBe(!applicablePoolDenied);
        expect(onLogsDiagnostic.mock.calls.map(([{ operation, reason }]) => ({ operation, reason }))).toEqual(
            probeDenied || singletonDenied
                ? [{ operation: singletonDenied ? 'sharedThroughput' : 'probeDataPlane5M', reason: 'rbac' }]
                : [],
        );
    });

    it.each([
        [1, false],
        [2, false],
        [1, true],
    ] as const)(
        'retains account read denial only if it blocks Serverless eligibility (%i regions, Free Tier: %s)',
        async (regionCount, freeTier) => {
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const row = inventoryRow({ indexingMode: 'none' });
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                rows: [row],
                offers: [
                    {
                        databaseId: row.databaseId,
                        containerId: row.containerId,
                        throughputMode: 'dedicated',
                        offerLevel: 'container',
                        offerThroughputMode: 'manual',
                        throughputRU: 1000,
                        resourceCreatedAt: row.resourceCreatedAt,
                    },
                ],
                databases: [],
                throughputInventoryComplete: true,
            });
            const defaults = params();
            vi.mocked(defaults.cosmosClient.databaseAccounts.get).mockRejectedValue({ statusCode: 403 });

            const result = await collectDerivedAdvisories({
                ...defaults,
                accountConfig: { ...defaults.accountConfig, regionCount },
                accountSnapshot: { enableFreeTier: freeTier },
            });

            const unavailable = regionCount === 1 && !freeTier;
            expect(result.detectorCoverage.find(({ rule }) => rule === 'ServerlessCandidate')).toMatchObject({
                status: unavailable ? 'unavailable' : 'notApplicable',
                evaluatedCount: 0,
                unavailableReasons: unavailable ? ['rbac'] : [],
            });
        },
    );

    it('retains inventory denial when it blocks Serverless eligibility', async () => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockRejectedValue({ statusCode: 403 });
        const defaults = params();

        const result = await collectDerivedAdvisories({
            ...defaults,
            accountConfig: { ...defaults.accountConfig, regionCount: 1 },
        });

        expect(result.detectorCoverage.find(({ rule }) => rule === 'ServerlessCandidate')).toMatchObject({
            status: 'unavailable',
            evaluatedCount: 0,
            unavailableReasons: ['rbac'],
        });
    });

    it('keeps known offer checks partial when throughput inventory contains an unknown row', async () => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        const known = inventoryRow();
        const unknown = inventoryRow({
            containerId: 'private-unknown',
            throughputMode: 'unknown',
            throughputRU: undefined,
            offerLevel: 'none',
            offerThroughputMode: 'unknown',
            indexingMode: 'none',
        });

        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows: [known, unknown],
            offers: [
                {
                    databaseId: known.databaseId,
                    containerId: known.containerId,
                    offerLevel: 'container',
                    throughputMode: 'dedicated',
                    offerThroughputMode: 'manual',
                    throughputRU: 1000,
                    resourceCreatedAt: known.resourceCreatedAt,
                },
            ],
            databases: [known.databaseId],
            throughputInventoryComplete: false,
        });
        vi.mocked(getContainerIdleEvidence).mockResolvedValue({ peakRuPerBucket: 0, completeZeroWindow: true });
        vi.mocked(getContainerIndexingUsage).mockResolvedValue({ indexUsageBytes: 10, dataUsageBytes: 100 });

        const result = await collectDerivedAdvisories(params({ logsClient: undefined }));

        expect(result.detectorCoverage).toHaveLength(24);
        expect(result.detectorCoverage.find(({ rule }) => rule === 'IdleContainer')).toMatchObject({
            status: 'partial',
            evaluatedCount: 1,
            matchedCount: 1,
            insufficientDataCount: 0,
            unavailableReasons: [],
        });
        expect(result.detectorCoverage.find(({ rule }) => rule === 'IndexingCostRisk')).toMatchObject({
            status: 'evaluated',
            evaluatedCount: 1,
            unavailableReasons: [],
        });
        expect(result.advisories.some(({ rule }) => rule === 'IdleContainer')).toBe(true);
        expect(JSON.stringify(result.detectorCoverage)).not.toContain('private-');
    });

    it.each([
        'containerDate',
        'offerDate',
        'discoveredDate',
        'accountFallback',
        'sharedOfferDate',
        'unverifiedSharedMembership',
        'unknown',
        'singleObservedHistory',
        'idleFailure',
    ] as const)('attributes age failures to the actual offer and container dependencies (%s)', async (state) => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
        const createdAt = '2020-01-01T00:00:00.000Z';
        const unverifiedShared = state === 'unverifiedSharedMembership';
        const shared = state === 'sharedOfferDate' || unverifiedShared;
        const row = inventoryRow({
            throughputMode: shared ? 'shared' : 'dedicated',
            offerLevel: shared ? 'database' : 'container',
            resourceCreatedAt: state === 'containerDate' || state === 'idleFailure' ? createdAt : undefined,
            offerCreatedAt: state === 'offerDate' ? createdAt : undefined,
        });
        const getAccount = vi.spyOn(cosmosClient.databaseAccounts, 'get');
        const getContainerAge = vi.spyOn(resourceAge, 'getContainerCreatedAt');

        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows: unverifiedShared
                ? [
                      row,
                      {
                          ...row,
                          containerId: 'unclassified',
                          offerLevel: 'container',
                          throughputMode: 'dedicated',
                          throughputRU: undefined,
                      },
                  ]
                : [row],
            offers: [
                {
                    databaseId: row.databaseId,
                    containerId: shared ? undefined : row.containerId,
                    offerLevel: shared ? 'database' : 'container',
                    throughputMode: shared ? 'shared' : 'dedicated',
                    offerThroughputMode: 'manual',
                    throughputRU: 1000,
                    resourceCreatedAt: state === 'offerDate' || shared ? createdAt : undefined,
                },
            ],
            databases: [row.databaseId],
            throughputInventoryComplete: true,
        });
        if (state === 'accountFallback') {
            getAccount.mockResolvedValue({ systemData: { createdAt: new Date(createdAt) } });
        } else {
            getAccount.mockRejectedValue(Object.assign(new Error('private-age-error'), { statusCode: 403 }));
        }
        if (state === 'accountFallback') {
            getContainerAge.mockRejectedValue(
                Object.assign(new Error('private-container-age-error'), { statusCode: 503 }),
            );
        } else {
            getContainerAge.mockResolvedValue(state === 'discoveredDate' ? createdAt : undefined);
        }
        if (state === 'idleFailure') {
            vi.mocked(getContainerIdleEvidence).mockRejectedValue(
                Object.assign(new Error('private-idle-error'), { statusCode: 403 }),
            );
        } else {
            vi.mocked(getContainerIdleEvidence).mockResolvedValue({ peakRuPerBucket: 0, completeZeroWindow: true });
        }
        vi.mocked(getContainerPartitionCount).mockResolvedValueOnce(state === 'singleObservedHistory' ? 1 : undefined);
        const sampledSingle = state === 'singleObservedHistory';
        vi.mocked(getRegionalPartitionEvidence).mockResolvedValue({
            regions: [
                {
                    region: 'West',
                    expected: sampledSingle ? 1 : 2,
                    observed: sampledSingle ? 1 : 2,
                    histories: new Map((sampledSingle ? ['0'] : ['0', '1']).map((id) => [id, new Map([[0, 20 * GB]])])),
                    bucketMs: DIAGNOSTIC_POLICY.storageSkew.observation.bucketMs,
                    issues: [],
                },
            ],
        });

        const result = await collectDerivedAdvisories(params({ cosmosClient, logsClient: undefined }));

        const ageUnknown = ['accountFallback', 'unknown', 'singleObservedHistory'].includes(state);
        const ageReadFailed = state === 'accountFallback';
        expect(result.detectorCoverage.find(({ rule }) => rule === 'IdleContainer')).toMatchObject({
            status:
                state === 'idleFailure' || ageReadFailed
                    ? 'unavailable'
                    : ageUnknown || unverifiedShared
                      ? 'insufficientData'
                      : 'evaluated',
            evaluatedCount: ageUnknown || unverifiedShared || state === 'idleFailure' ? 0 : 1,
            insufficientDataCount: ageUnknown || unverifiedShared ? 1 : 0,
            unavailableReasons: state === 'idleFailure' ? ['rbac'] : ageReadFailed ? ['noData'] : [],
        });
        expect(result.advisories.some(({ rule }) => rule === 'IdleContainer')).toBe(
            !ageUnknown && !unverifiedShared && state !== 'idleFailure',
        );
        expect(result.observations?.some(({ rule }) => rule === 'IdleContainer') ?? false).toBe(
            ageUnknown || unverifiedShared,
        );
        expect(result.detectorCoverage.find(({ rule }) => rule === 'StorageSkewRisk')).toMatchObject({
            status: shared || sampledSingle ? 'notApplicable' : 'evaluated',
            evaluatedCount: shared || sampledSingle ? 0 : 1,
            notApplicableCount: Number(sampledSingle),
            unavailableReasons: [],
        });
        expect(result.metricSource.available).toBe(false);
        expect(result.metricSource.failures.filter(({ rule }) => rule === 'IdleContainer')).toEqual(
            ageUnknown || state === 'idleFailure'
                ? [
                      {
                          rule: 'IdleContainer',
                          reason: state === 'idleFailure' ? 'rbac' : 'noData',
                          scope: 'private-db/private-container',
                      },
                  ]
                : [],
        );
    });

    it('attributes redundant scoped age failures with a linear number of identity reads', async () => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        const count = 64;
        let identityReads = 0;
        const identities = Array.from({ length: count }, (_, index) => ({
            databaseId: 'private-db',
            get containerId() {
                identityReads++;
                return `private-container-${index}`;
            },
        }));
        const rows = identities.map((identity) => ({
            ...inventoryRow({ resourceCreatedAt: undefined }),
            get containerId() {
                return identity.containerId;
            },
        }));
        const offers = identities.map((identity) => ({
            databaseId: identity.databaseId,
            get containerId() {
                return identity.containerId;
            },
            offerLevel: 'container' as const,
            throughputMode: 'dedicated' as const,
            offerThroughputMode: 'manual' as const,
            throughputRU: 1000,
        }));

        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows,
            offers,
            databases: ['private-db'],
            throughputInventoryComplete: true,
        });
        vi.spyOn(resourceAge, 'getContainerCreatedAt').mockRejectedValue({ statusCode: 503 });
        vi.mocked(getContainerIdleEvidence).mockResolvedValue({ peakRuPerBucket: 0, completeZeroWindow: true });

        const result = await collectDerivedAdvisories(params({ logsClient: undefined }));

        expect(result.detectorCoverage.find(({ rule }) => rule === 'IdleContainer')).toMatchObject({
            status: 'unavailable',
            evaluatedCount: 0,
            insufficientDataCount: count,
            unavailableReasons: ['noData'],
        });
        expect(result.metricSource.failures.filter(({ rule }) => rule === 'IdleContainer')).toHaveLength(count);
        expect(identityReads).toBeLessThan(128 * count);
    });

    it.each([
        [{ statusCode: 403 }, 'accessDenied', 'rbac'],
        [{ code: 'AuthorizationFailed' }, 'accessDenied', 'rbac'],
        [{ statusCode: 429 }, 'rateLimited', 'noData'],
        [{ statusCode: 503 }, 'serviceError', 'noData'],
        [{ name: 'TimeoutError' }, 'timeout', 'noData'],
    ])('preserves inventory failure %j as backup cost %s', async (error, kind, reason) => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockRejectedValue(error);
        const defaults = params();
        const result = await collectDerivedAdvisories(
            params({
                logsClient: undefined,
                accountConfig: {
                    ...defaults.accountConfig,
                    accountName: 'acct-dev',
                    backupPolicy: { type: 'Continuous', continuousTier: 'Continuous30Days' },
                },
                costContext: {
                    subscriptionId: 'sub',
                    resourceManagerEndpoint: 'https://management.azure.com',
                    locationNames: ['East US'],
                },
            }),
        );
        const backup = result.observations?.find((finding) => finding.rule === 'PaidContinuousBackup');
        expect(backup).toBeDefined();
        expect(backup?.backupStorageEstimate).toBeUndefined();
        expect(result.costSource).toEqual({
            available: false,
            failures: [{ operation: 'backup', kind }],
        });
        expect(result.detectorCoverage).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    rule: 'HotPartitionRisk',
                    status: 'unavailable',
                    evaluatedCount: 0,
                    matchedCount: 0,
                    unavailableReasons: [reason],
                }),
                expect.objectContaining({
                    rule: 'PaidContinuousBackup',
                    status: 'evaluated',
                    evaluatedCount: 1,
                    matchedCount: 0,
                    unavailableReasons: [],
                }),
            ]),
        );
    });

    it.each(['empty', 'incomplete', 'denied'] as const)(
        'preserves the meaning of %s inventory in detector coverage',
        async (inventoryState) => {
            const engine = await vi.importActual<typeof EngineModule>('./engine');

            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            if (inventoryState === 'denied') {
                vi.mocked(getSqlInventoryDetails).mockRejectedValue({ statusCode: 403 });
            } else {
                vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                    databases: [],
                    rows: [],
                    offers: [],
                    throughputInventoryComplete: inventoryState === 'empty',
                });
            }

            const result = await collectDerivedAdvisories(params({ isServerless: true, logsClient: undefined }));
            const coverage = result.detectorCoverage.find(({ rule }) => rule === 'HotPartitionRisk');

            expect(coverage).toMatchObject({
                status:
                    inventoryState === 'empty'
                        ? 'notApplicable'
                        : inventoryState === 'denied'
                          ? 'unavailable'
                          : 'insufficientData',
                evaluatedCount: 0,
                matchedCount: 0,
                notApplicableCount: 0,
                insufficientDataCount: 0,
                unavailableReasons: inventoryState === 'denied' ? ['rbac'] : [],
            });
            expect(result.detectorCoverage.find(({ rule }) => rule === 'ServerlessCandidate')).toMatchObject({
                status: 'notApplicable',
                evaluatedCount: 0,
            });
        },
    );

    it.each([true, false])(
        'reports reservation inventory failure only for provisioned accounts (serverless=%s)',
        async (isServerless) => {
            vi.mocked(getSqlInventoryDetails).mockRejectedValue({ statusCode: 403 });
            vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });
            const result = await collectDerivedAdvisories(params({ isServerless, logsClient: undefined }));
            const failures = result.metricSource.failures.filter(
                (failure) => failure.rule === 'ReservedCapacityCandidate',
            );
            expect(failures).toEqual(isServerless ? [] : [{ rule: 'ReservedCapacityCandidate', reason: 'rbac' }]);
            expect(vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0].scopeProvisionedRuTotal).toBeUndefined();
        },
    );

    it.each([true, false])(
        'uses the account capacity baseline only for complete throughput inventory (complete=%s)',
        async (throughputInventoryComplete) => {
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                databases: ['db'],
                rows: [],
                offers: [
                    {
                        databaseId: 'db',
                        offerLevel: 'database',
                        throughputMode: 'shared',
                        offerThroughputMode: 'manual',
                        throughputRU: 6000,
                        resourceCreatedAt: '2020-01-01T00:00:00Z',
                    },
                ],
                throughputInventoryComplete,
            });
            vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });
            await collectDerivedAdvisories(params({ logsClient: undefined }));
            const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];
            expect(inputs.scopeProvisionedRuTotal).toBe(throughputInventoryComplete ? 6000 : undefined);
            expect(inputs.manualProvisionedRuTotal === undefined || throughputInventoryComplete).toBe(true);
        },
    );

    it.each([
        { name: 'all manual', complete: true, sharedAutoscale: false, dedicatedAutoscale: false, capacity: 7000 },
        {
            name: 'shared autoscale',
            complete: true,
            sharedAutoscale: true,
            dedicatedAutoscale: false,
            capacity: undefined,
        },
        {
            name: 'dedicated autoscale',
            complete: true,
            sharedAutoscale: false,
            dedicatedAutoscale: true,
            capacity: undefined,
        },
        { name: 'incomplete', complete: false, sharedAutoscale: false, dedicatedAutoscale: false, capacity: undefined },
    ])(
        'quantifies regional capacity only for complete all-manual offers ($name)',
        async ({ complete, sharedAutoscale, dedicatedAutoscale, capacity }) => {
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const offers: InventoryModule.InventoryThroughputOffer[] = [
                {
                    databaseId: 'db',
                    offerLevel: 'database',
                    throughputMode: sharedAutoscale ? 'autoscale' : 'shared',
                    offerThroughputMode: sharedAutoscale ? 'autoscale' : 'manual',
                    throughputRU: 6000,
                },
                {
                    databaseId: 'db',
                    containerId: 'dedicated',
                    offerLevel: 'container',
                    throughputMode: dedicatedAutoscale ? 'autoscale' : 'dedicated',
                    offerThroughputMode: dedicatedAutoscale ? 'autoscale' : 'manual',
                    throughputRU: 1000,
                },
            ];
            const rows = offers.flatMap((offer) =>
                (offer.containerId === undefined
                    ? ['shared-a', 'shared-b']
                    : [offer.containerId]
                ).map<InventoryModule.InventoryContainerRow>((containerId) => ({
                    ...offer,
                    containerId,
                    resourceCreatedAt: '2020-01-01T00:00:00Z',
                    partitionKeyPaths: [],
                    indexingMode: 'none',
                    excludedPathCount: 0,
                    userExcludedPathCount: 0,
                    compositeIndexCount: 0,
                    health: 'Healthy',
                })),
            );
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                databases: ['db'],
                rows,
                offers,
                throughputInventoryComplete: complete,
            });

            const result = await collectDerivedAdvisories(
                params({
                    logsClient: undefined,
                    accountConfig: {
                        accountName: 'orders-dev',
                        regionCount: 3,
                        multiRegionWritesEnabled: true,
                        writeRegionCount: 3,
                        api: API.Core,
                    },
                }),
            );

            const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];
            expect(inputs.scopeProvisionedRuTotal).toBe(complete ? 7000 : undefined);
            expect(inputs.manualRegionalCapacityRu).toBe(capacity);
            const review = result.observations?.find((item) => item.rule === 'MultiRegionWriteAntipattern');
            expect(review).toBeDefined();
            expect(review?.regionalCapacity).toEqual(
                capacity === undefined
                    ? undefined
                    : {
                          configuredPerRegionRu: 7000,
                          globalRegionalFootprintRu: 21000,
                      },
            );
        },
    );

    it.each([
        { status: 200, autoscale: false },
        { status: 403, autoscale: false },
        { status: 200, autoscale: true },
        { status: 403, autoscale: true },
    ])(
        'preserves production supersession and capacity findings with billing HTTP $status, autoscale=$autoscale',
        async ({ status, autoscale }) => {
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const row = {
                databaseId: 'db',
                containerId: 'items',
                throughputMode: autoscale ? ('autoscale' as const) : ('dedicated' as const),
                throughputRU: autoscale ? 10000 : 1000,
                offerLevel: 'container' as const,
                offerThroughputMode: autoscale ? ('autoscale' as const) : ('manual' as const),
                resourceCreatedAt: '2020-01-01T00:00:00Z',
                partitionKeyPaths: [],
                indexingMode: 'none',
                excludedPathCount: 0,
                userExcludedPathCount: 0,
                compositeIndexCount: 0,
                health: 'Healthy' as const,
            };
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                rows: [row],
                offers: [row],
                databases: ['db'],
                throughputInventoryComplete: true,
            });
            mockManualReadings(720, 5);
            vi.mocked(getContainerIdleEvidence).mockResolvedValue({ peakRuPerBucket: 0, completeZeroWindow: true });
            vi.mocked(getRegionalPartitionEvidence).mockRejectedValue(new Error('unavailable'));
            const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
            vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({
                systemData: { createdAt: new Date('2020-01-01T00:00:00Z') },
            });
            const send = vi.spyOn(cosmosClient.pipeline, 'sendRequest').mockImplementation(async (_http, request) => ({
                request,
                status,
                headers: createHttpHeaders(),
                bodyAsText: JSON.stringify({
                    properties: {
                        columns: [
                            { name: 'Cost', type: 'Number' },
                            { name: 'UsageQuantity', type: 'Number' },
                            { name: 'MeterCategory', type: 'String' },
                            { name: 'Meter', type: 'String' },
                            { name: 'Currency', type: 'String' },
                        ],
                        rows: [[8, 1000, 'Azure Cosmos DB', '100 RU/s', 'EUR']],
                    },
                }),
            }));
            const result = await collectDerivedAdvisories(
                params({
                    cosmosClient,
                    logsClient: undefined,
                    costContext: {
                        multiRegionWritesEnabled: false,
                        writeRegionCount: 1,
                        isServerless: false,
                        freeTier: false,
                        zoneRedundantRegionCount: 0,
                        subscriptionId: 'sub',
                        resourceManagerEndpoint: 'https://management.azure.com',
                        locationNames: ['East US', 'West US'],
                    },
                }),
            );
            const idle = result.advisories.find((finding) => finding.rule === 'IdleContainer');
            const sizing = result.advisories.find((finding) => finding.rule === 'OverProvisioning');
            expect(idle?.evidence).toMatchObject({
                provisionedRu: autoscale ? 10000 : 1000,
                recoverableRu: 1000,
                peakRuPerBucket: 0,
                throughputMode: autoscale ? 'autoscale' : 'manual',
            });
            expect(sizing?.supersededBy).toBe(autoscale ? undefined : 'IdleContainer');
            expect(sizing?.costEstimate).toBeUndefined();
            const estimated = expect.objectContaining({
                basis: 'customerAmortizedBill',
                currency: 'EUR',
                monthlyAmount: autoscale ? 175.2 : 116.8,
                recoverableRu: 1000,
            });
            expect(idle?.costEstimate).toEqual(status === 200 ? estimated : undefined);
            expect(result.costSource).toEqual(
                status === 200
                    ? { available: true, failures: [] }
                    : { available: false, failures: [{ operation: 'throughput', kind: 'accessDenied' }] },
            );
            expect(send).toHaveBeenCalledOnce();
        },
    );

    it('passes optional read-charge evidence through the production collector to the configuration finding', async () => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows: [],
            offers: [],
            databases: [],
            throughputInventoryComplete: true,
        });
        const readCharge = {
            sourceTable: 'CDBDataPlaneRequests' as const,
            sourceResolution: 'perRequest' as const,
            observationStart: '2026-11-10T00:00:00Z',
            observationEnd: '2026-11-11T00:00:00Z',
            status: 'observed' as const,
            readRequests: 50,
            readRu: 400,
        };
        vi.mocked(fetchConsistencyReadRu).mockResolvedValue(readCharge);
        const base = params();
        const result = await collectDerivedAdvisories({
            ...base,
            accountConfig: { ...base.accountConfig, consistencyLevel: 'Strong' },
        });
        expect(fetchConsistencyReadRu).toHaveBeenCalledOnce();
        expect(result.advisories.find((item) => item.rule === 'ExpensiveConsistency')?.evidence).toMatchObject({
            readRuStatus: 'observed',
            observedReadRequests: 50,
            observedReadRu: 400,
            upperBoundAvoidableReadRu: 200,
        });
    });

    it.each([
        ['Session', 2],
        ['BoundedStaleness', 0],
        [undefined, 2],
    ] as const)(
        'does not request optional read RU without a positive consistency finding: %s/%s',
        async (consistencyLevel, regionCount) => {
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                rows: [],
                offers: [],
                databases: [],
                throughputInventoryComplete: true,
            });
            vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });
            const base = params();
            await collectDerivedAdvisories({
                ...base,
                accountConfig: { ...base.accountConfig, consistencyLevel, regionCount },
            });
            expect(fetchConsistencyReadRu).not.toHaveBeenCalled();
        },
    );

    it('shares one account status read between DX-020/021 even when inventory is denied', async () => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getSqlInventoryDetails).mockRejectedValue({ statusCode: 403 });
        vi.mocked(getAccountRequestStatusCounts).mockResolvedValue(
            oneRequestHour({ 200: 700, 404: 100, 503: 100, 429: 100 }),
        );
        vi.mocked(getThrottledOperationCounts).mockResolvedValue(oneRequestHour({ Create: 100 }));

        const result = await collectDerivedAdvisories(params({ logsClient: undefined }));
        expect(result.advisories.map((item) => item.rule)).toEqual(['NonThrottlingErrors']);
        expect(
            result.observations?.find(({ rule }) => rule === 'ThrottlingByOperation')?.throttling?.operationShares,
        ).toEqual([{ operation: 'Create', count: 100, percent: 100 }]);
        expect(getAccountRequestStatusCounts).toHaveBeenCalledOnce();
        expect(getThrottledOperationCounts).toHaveBeenCalledOnce();
        expect(vi.mocked(getAccountRequestStatusCounts).mock.calls[0][2]).toBe(
            vi.mocked(getThrottledOperationCounts).mock.calls[0][2],
        );
        expect(result.metricSource.failures).toContainEqual({ rule: 'ReservedCapacityCandidate', reason: 'rbac' });
        expect(result.logSource.available).toBe(false);
    });

    it('does not request an operation split when there are no HTTP 429s', async () => {
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows: [],
            offers: [],
            databases: [],
            throughputInventoryComplete: true,
        });
        vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });
        await collectDerivedAdvisories(params({ logsClient: undefined }));
        expect(getThrottledOperationCounts).not.toHaveBeenCalled();
    });

    it('reads and publishes operation shares even when only a small fraction of attempts received 429s', async () => {
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        vi.mocked(getAccountRequestStatusCounts).mockResolvedValue(oneRequestHour({ 200: 9901, 429: 99 }));
        vi.mocked(getThrottledOperationCounts).mockResolvedValue(oneRequestHour({ Read: 99 }));

        const result = await collectDerivedAdvisories(params({ logsClient: undefined }));

        expect(getThrottledOperationCounts).toHaveBeenCalledOnce();
        expect(result.advisories.some(({ rule }) => rule === 'ThrottlingByOperation')).toBe(false);
        expect(result.observations?.find(({ rule }) => rule === 'ThrottlingByOperation')?.throttling).toEqual({
            totalRequests: 10_000,
            totalThrottled: 99,
            throttleRatePercent: 0.99,
            operationShares: [{ operation: 'Read', count: 99, percent: 100 }],
        });
        expect(result.detectorCoverage.find(({ rule }) => rule === 'ThrottlingByOperation')).toMatchObject({
            status: 'evaluated',
            evaluatedCount: 1,
            matchedCount: 0,
            insufficientDataCount: 0,
        });
    });

    it.each(['denied', 'empty', 'underreported', 'overreported'] as const)(
        'preserves errors while reporting %s throttled-operation evidence as incomplete',
        async (scenario) => {
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                rows: [],
                offers: [],
                databases: [],
                throughputInventoryComplete: true,
            });
            vi.mocked(getAccountRequestStatusCounts).mockResolvedValue(
                oneRequestHour({ 200: 800, 500: 100, 429: 100 }),
            );
            if (scenario === 'denied') {
                vi.mocked(getThrottledOperationCounts).mockRejectedValue({ statusCode: 403 });
            } else {
                vi.mocked(getThrottledOperationCounts).mockResolvedValue(
                    scenario === 'empty' ? [] : oneRequestHour({ Create: scenario === 'underreported' ? 50 : 200 }),
                );
            }
            const result = await collectDerivedAdvisories(params({ logsClient: undefined }));
            expect(result.advisories.map((item) => item.rule)).toEqual(['NonThrottlingErrors']);
            expect(result.observations?.find(({ rule }) => rule === 'ThrottlingByOperation')?.throttling).toEqual({
                totalRequests: 1000,
                totalThrottled: 100,
                throttleRatePercent: 10,
            });
            expect(result.metricSource.failures).toContainEqual({
                rule: 'ThrottlingByOperation',
                reason: scenario === 'denied' ? 'rbac' : 'noData',
                scope: undefined,
            });
            expect(result.detectorCoverage.find(({ rule }) => rule === 'ThrottlingByOperation')).toMatchObject({
                status: scenario === 'denied' ? 'unavailable' : 'insufficientData',
                evaluatedCount: 0,
                matchedCount: 0,
                insufficientDataCount: 1,
                unavailableReasons: scenario === 'denied' ? ['rbac'] : [],
            });
        },
    );

    it('reports both account rules when status collection fails, without attempting operations', async () => {
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows: [],
            offers: [],
            databases: [],
            throughputInventoryComplete: true,
        });
        vi.mocked(getAccountRequestStatusCounts).mockRejectedValue({ statusCode: 403 });
        vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });
        const result = await collectDerivedAdvisories(params({ logsClient: undefined }));
        expect(result.metricSource.failures).toEqual([
            { rule: 'ReservedCapacityCandidate', reason: 'noData', scope: undefined },
            { rule: 'NonThrottlingErrors', reason: 'rbac', scope: undefined },
            { rule: 'ThrottlingByOperation', reason: 'rbac', scope: undefined },
        ]);
        expect(getThrottledOperationCounts).not.toHaveBeenCalled();
    });

    it.each([false, true])(
        'uses one authoritative shared offer for reservation review; duplicate=%s',
        async (duplicate) => {
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const offer = {
                databaseId: 'db',
                throughputRU: 3000,
                offerLevel: 'database',
                throughputMode: 'shared',
                offerThroughputMode: 'manual',
                resourceCreatedAt: '2020-01-01T00:00:00.000Z',
            } as const;
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                rows: [],
                offers: duplicate ? [offer, offer] : [offer],
                databases: ['db'],
                throughputInventoryComplete: true,
            });
            const result = await collectDerivedAdvisories(params({ logsClient: undefined }));
            const reservations = result.observations?.filter((item) => item.rule === 'ReservedCapacityCandidate');
            expect(reservations ?? []).toHaveLength(duplicate ? 0 : 1);
            const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];
            expect(inputs.scopeProvisionedRuTotal).toBe(duplicate ? undefined : 3000);
            expect(inputs.manualRegionalCapacityRu).toBe(duplicate ? undefined : 3000);
            expect(result.metricSource.failures.some((failure) => failure.rule === 'ReservedCapacityCandidate')).toBe(
                duplicate,
            );
        },
    );

    it.each<{
        scope:
            | 'container'
            | 'shared database'
            | 'empty database'
            | 'unresolved container'
            | 'container on shared database';
        response?: ThroughputSettingsGetResults;
        total?: number;
    }>([
        { scope: 'container', response: { resource: {} } },
        { scope: 'container', response: {} },
        { scope: 'shared database', response: { resource: {} } },
        { scope: 'shared database', response: {} },
        { scope: 'empty database', response: { resource: {} } },
        { scope: 'empty database', response: {} },
        { scope: 'unresolved container' },
        { scope: 'container on shared database', response: {} },
        { scope: 'container on shared database', response: { resource: {} } },
        { scope: 'container', response: { resource: { throughput: 1000 } }, total: 4000 },
        { scope: 'shared database', response: { resource: { throughput: 1000 } }, total: 4000 },
        { scope: 'empty database', response: { resource: { throughput: 1000 } }, total: 4000 },
        { scope: 'empty database', total: 3000 },
    ])('requires complete ARM inventory for DX-023 and DX-008: %j', async ({ scope, response, total }) => {
        const inventory = await vi.importActual<typeof InventoryModule>('../inventory');
        const engine = await vi.importActual<typeof EngineModule>('./engine');
        vi.mocked(getSqlInventoryDetails).mockImplementation(inventory.getSqlInventoryDetails);
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
        const missingOffer = Object.assign(new Error('Not found'), { statusCode: 404 });
        const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
        vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({
            systemData: { createdAt: new Date('2020-01-01T00:00:00.000Z') },
        });
        vi.spyOn(cosmosClient.sqlResources, 'listSqlDatabases').mockImplementation(() =>
            pagedItems([{ resource: { id: 'known-db' } }, { resource: { id: 'target-db' } }]),
        );
        vi.spyOn(cosmosClient.sqlResources, 'getSqlDatabaseThroughput').mockImplementation(
            async (_rg, _account, database) => {
                if (database !== 'target-db' || scope === 'container' || scope === 'unresolved container') {
                    throw missingOffer;
                }
                if (scope === 'container on shared database') {
                    return { resource: { throughput: 1000 } };
                }
                if (response === undefined) {
                    throw missingOffer;
                }
                return response;
            },
        );
        vi.spyOn(cosmosClient.sqlResources, 'listSqlContainers').mockImplementation((_rg, _account, database) =>
            pagedItems(
                database === 'known-db' || scope !== 'empty database'
                    ? [
                          {
                              resource: { id: database === 'known-db' ? 'known' : 'target' },
                              systemData: { createdAt: new Date('2020-01-01T00:00:00.000Z') },
                          },
                      ]
                    : [],
            ),
        );
        vi.spyOn(cosmosClient.sqlResources, 'getSqlContainerThroughput').mockImplementation(
            async (_rg, _account, database) => {
                if (database === 'known-db') {
                    return { resource: { throughput: 3000 } };
                }
                if ((scope === 'container' || scope === 'container on shared database') && response !== undefined) {
                    return response;
                }
                throw missingOffer;
            },
        );
        mockManualReadings(720, 10);
        vi.mocked(getContainerIdleEvidence).mockResolvedValue({ peakRuPerBucket: 1000, completeZeroWindow: false });
        const result = await collectDerivedAdvisories(
            params({
                cosmosClient,
                logsClient: undefined,
                accountConfig: {
                    accountName: 'acct-dev',
                    regionCount: 2,
                    writeRegionCount: 2,
                    multiRegionWritesEnabled: true,
                    api: API.Core,
                    backupPolicy: { type: 'Periodic' },
                    perRegionPerPartitionAutoscaleEnabled: true,
                },
            }),
        );
        const collectedInventory = await vi.mocked(getSqlInventoryDetails).mock.results[0].value;
        expect(collectedInventory.throughputInventoryComplete).toBe(total !== undefined);
        const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];
        expect(inputs.scopeProvisionedRuTotal).toBe(total);
        expect(inputs.manualProvisionedRuTotal).toBe(total);
        expect(inputs.manualRegionalCapacityRu).toBe(total);
        expect(result.observations?.some((item) => item.rule === 'ReservedCapacityCandidate') ?? false).toBe(
            total !== undefined,
        );
        expect(
            result.advisories.filter((item) => item.rule === 'OverProvisioning').map((item) => item.scope),
        ).toContain('known-db/known');
        const regional = result.observations?.find((item) => item.rule === 'MultiRegionWriteAntipattern');
        expect(regional).toBeDefined();
        expect(regional?.regionalCapacity).toEqual(
            total === undefined
                ? undefined
                : {
                      configuredPerRegionRu: total,
                      globalRegionalFootprintRu: total * 2,
                  },
        );
        expect(result.metricSource.failures.filter((failure) => failure.rule === 'ReservedCapacityCandidate')).toEqual(
            total === undefined ? [{ rule: 'ReservedCapacityCandidate', reason: 'noData', scope: undefined }] : [],
        );
    });

    it.each(['none', 'NoNe', 'NONE'])(
        'skips DX-024 metric acquisition and coverage failures for %s indexing',
        async (indexingMode) => {
            const inventory = await vi.importActual<typeof InventoryModule>('../inventory');
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(getSqlInventoryDetails).mockImplementation(inventory.getSqlInventoryDetails);
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
            vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({});
            vi.spyOn(cosmosClient.sqlResources, 'listSqlDatabases').mockImplementation(() =>
                pagedItems([{ resource: { id: 'db' } }]),
            );
            vi.spyOn(cosmosClient.sqlResources, 'listSqlContainers').mockImplementation(() =>
                pagedItems([{ resource: { id: 'disabled', indexingPolicy: { indexingMode } } }]),
            );
            vi.mocked(getContainerIndexingUsage).mockRejectedValue({ statusCode: 403 });

            const result = await collectDerivedAdvisories(
                params({ cosmosClient, isServerless: true, logsClient: undefined }),
            );

            expect(result.metricSource.failures.filter((failure) => failure.rule === 'IndexingCostRisk')).toEqual([]);
            expect(getContainerIndexingUsage).not.toHaveBeenCalled();
            expect(result.advisories.filter((item) => item.rule === 'IndexingCostRisk')).toEqual([]);
            expect(result.detectorCoverage.find(({ rule }) => rule === 'IndexingCostRisk')).toMatchObject({
                status: 'notApplicable',
                notApplicableCount: 1,
                evaluatedCount: 0,
                insufficientDataCount: 0,
                unavailableReasons: [],
            });
        },
    );

    it.each<{ indexingMode: string | undefined; outcome: 'positive' | 'empty' | 'denied' | 'transient' }>([
        { indexingMode: 'consistent', outcome: 'positive' },
        { indexingMode: 'lazy', outcome: 'positive' },
        { indexingMode: undefined, outcome: 'positive' },
        { indexingMode: 'unknown', outcome: 'positive' },
        { indexingMode: 'consistent', outcome: 'empty' },
        { indexingMode: 'consistent', outcome: 'denied' },
        { indexingMode: 'consistent', outcome: 'transient' },
    ])(
        'preserves DX-024 $outcome results for $indexingMode indexing beside a disabled container',
        async ({ indexingMode, outcome }) => {
            const inventory = await vi.importActual<typeof InventoryModule>('../inventory');
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(getSqlInventoryDetails).mockImplementation(inventory.getSqlInventoryDetails);
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
            vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({});
            vi.spyOn(cosmosClient.sqlResources, 'listSqlDatabases').mockImplementation(() =>
                pagedItems([{ resource: { id: 'db' } }]),
            );
            vi.spyOn(cosmosClient.sqlResources, 'listSqlContainers').mockImplementation(() =>
                pagedItems([
                    { resource: { id: 'disabled', indexingPolicy: { indexingMode: 'none' } } },
                    { resource: { id: 'eligible', indexingPolicy: { indexingMode } } },
                ]),
            );
            if (outcome === 'denied' || outcome === 'transient') {
                vi.mocked(getContainerIndexingUsage).mockRejectedValue({
                    statusCode: outcome === 'denied' ? 403 : 503,
                });
            } else {
                vi.mocked(getContainerIndexingUsage).mockResolvedValue(
                    outcome === 'positive' ? { indexUsageBytes: 60, dataUsageBytes: 100 } : {},
                );
            }

            const collectionParams = params({ cosmosClient, isServerless: true, logsClient: undefined });
            const result = await collectDerivedAdvisories(collectionParams);

            expect(getContainerIndexingUsage).toHaveBeenCalledExactlyOnceWith(
                collectionParams.monitorClient,
                collectionParams.accountId,
                'db',
                'eligible',
                expect.any(Number),
            );
            expect(
                (result.observations ?? [])
                    .filter((item) => item.rule === 'IndexingCostRisk')
                    .map((item) => item.scope),
            ).toEqual(outcome === 'positive' ? ['db/eligible'] : []);
            expect(result.metricSource.failures.filter((failure) => failure.rule === 'IndexingCostRisk')).toEqual(
                outcome === 'positive'
                    ? []
                    : [
                          {
                              rule: 'IndexingCostRisk',
                              scope: 'db/eligible',
                              reason: outcome === 'denied' ? 'rbac' : 'noData',
                          },
                      ],
            );
            expect(result.detectorCoverage.find(({ rule }) => rule === 'IndexingCostRisk')).toMatchObject({
                status: outcome === 'positive' ? 'evaluated' : 'partial',
                evaluatedCount: outcome === 'positive' ? 1 : 0,
                matchedCount: 0,
                notApplicableCount: 1,
                unavailableReasons:
                    outcome === 'positive' || outcome === 'empty' ? [] : [outcome === 'denied' ? 'rbac' : 'noData'],
            });
        },
    );

    it.each([
        { paths: [], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/_etag/?'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/"_etag"/?'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/_etag/?', '/payload/*'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/"_etag"/?', '/payload/*'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/payload/_etag/?'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/payload/"_etag"/?'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/_etag/*'], indexUsageBytes: 50, dataUsageBytes: 100, fires: true },
        { paths: ['/_etag/?'], indexUsageBytes: 20, dataUsageBytes: 100, fires: false },
        { paths: ['/_etag/?'], indexUsageBytes: 30, dataUsageBytes: 100, fires: false },
        { paths: ['/_etag/?'], indexUsageBytes: undefined, dataUsageBytes: 100, fires: false },
        { paths: ['/_etag/?'], indexUsageBytes: 50, dataUsageBytes: undefined, fires: false },
        { paths: ['/_etag/?'], indexUsageBytes: 50, dataUsageBytes: 0, fires: false },
        { paths: ['/_etag/?'], indexUsageBytes: 50, dataUsageBytes: -1, fires: false },
        { paths: ['/_etag/?'], indexUsageBytes: -1, dataUsageBytes: 100, fires: false },
    ])(
        'evaluates indexing exclusions $paths with index=$indexUsageBytes, data=$dataUsageBytes: fires=$fires',
        async ({ paths, indexUsageBytes, dataUsageBytes, fires }) => {
            const inventory = await vi.importActual<typeof InventoryModule>('../inventory');
            const engine = await vi.importActual<typeof EngineModule>('./engine');
            vi.mocked(getSqlInventoryDetails).mockImplementation(inventory.getSqlInventoryDetails);
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(engine.analyzeDerivedAdvisories);
            const indexingPolicy = {
                indexingMode: 'consistent',
                includedPaths: [{ path: '/*' }],
                excludedPaths: paths.map((path) => ({ path })),
            };
            const originalPolicy = structuredClone(indexingPolicy);
            const cosmosClient = new CosmosDBManagementClient({ getToken: async () => null }, 'sub');
            vi.spyOn(cosmosClient.databaseAccounts, 'get').mockResolvedValue({});
            vi.spyOn(cosmosClient.sqlResources, 'listSqlDatabases').mockImplementation(() =>
                pagedItems([{ resource: { id: 'db' } }]),
            );
            vi.spyOn(cosmosClient.sqlResources, 'listSqlContainers').mockImplementation(() =>
                pagedItems([{ resource: { id: 'events', indexingPolicy } }]),
            );
            vi.mocked(getContainerIndexingUsage).mockResolvedValue({ indexUsageBytes, dataUsageBytes });

            const result = await collectDerivedAdvisories(
                params({ cosmosClient, isServerless: true, logsClient: undefined }),
            );

            expect((result.observations ?? []).filter((item) => item.rule === 'IndexingCostRisk')).toHaveLength(
                fires ? 1 : 0,
            );
            expect(getContainerIndexingUsage).toHaveBeenCalledWith(
                expect.anything(),
                expect.any(String),
                'db',
                'events',
                expect.any(Number),
            );
            expect(readOfferHourlyHistory).not.toHaveBeenCalled();
            expect(getRegionalPartitionEvidence).not.toHaveBeenCalled();
            const collectedInventory = await vi.mocked(getSqlInventoryDetails).mock.results[0].value;
            expect(collectedInventory.rows[0].excludedPathCount).toBe(paths.length);
            expect(indexingPolicy).toEqual(originalPolicy);

            vi.mocked(getContainerIndexingUsage).mockResolvedValue({});
            const unavailable = await collectDerivedAdvisories(
                params({ cosmosClient, isServerless: true, logsClient: undefined }),
            );
            expect(unavailable.advisories.some((item) => item.rule === 'IndexingCostRisk')).toBe(false);
            expect(unavailable.metricSource.failures).toContainEqual({
                rule: 'IndexingCostRisk',
                reason: 'noData',
                scope: 'db/events',
            });
        },
    );

    it.each([
        'complete',
        'missing idle',
        'missing partition count',
        'missing storage',
        'zero storage',
        'access denied',
        'full fidelity',
        'full fidelity without backup policy',
        'disabled full fidelity',
    ] as const)(
        'collects idle and merge metrics for all twelve active containers without wildcard truncation: %s',
        async (scenario) => {
            const metrics = await vi.importActual<typeof MetricsModule>('./fetchers/metrics');
            const { analyzeDerivedAdvisories: evaluate } = await vi.importActual<{
                analyzeDerivedAdvisories: typeof analyzeDerivedAdvisories;
            }>('./engine');
            vi.mocked(getContainerIdleEvidence).mockImplementation(metrics.getContainerIdleEvidence);
            vi.mocked(getContainerPartitionCount).mockImplementation(metrics.getContainerPartitionCount);
            vi.mocked(getContainerMergeStoragePeak).mockImplementation(metrics.getContainerMergeStoragePeak);
            vi.mocked(analyzeDerivedAdvisories).mockImplementation(evaluate);
            const rows = Array.from({ length: 12 }, (_, index) => ({
                databaseId: `db${Math.floor(index / 6)}`,
                containerId: `c${index % 6}`,
                throughputMode: 'dedicated' as const,
                throughputRU: 1000,
                offerLevel: 'container' as const,
                offerThroughputMode: 'manual' as const,
                resourceCreatedAt: '2020-01-01T00:00:00.000Z',
                partitionKeyPaths: [],
                indexingMode: 'consistent',
                excludedPathCount: 0,
                userExcludedPathCount: 0,
                compositeIndexCount: 0,
                health: 'Healthy' as const,
            }));
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                rows,
                offers: rows,
                databases: [...new Set(rows.map((row) => row.databaseId))],
                throughputInventoryComplete: true,
            });
            vi.mocked(getRegionalPartitionEvidence).mockRejectedValue(new Error('unavailable'));
            const monitorClient = new MonitorClient({ getToken: async () => null }, 'sub');
            let inFlight = 0;
            let peakConcurrency = 0;
            const list = vi
                .spyOn(monitorClient.metrics, 'list')
                .mockImplementation(async (_resource, options): Promise<MetricsResponse> => {
                    inFlight++;
                    peakConcurrency = Math.max(peakConcurrency, inFlight);
                    await Promise.resolve();
                    inFlight--;
                    const targets = options?.filter?.includes("eq '*'")
                        ? rows.slice(0, 10)
                        : rows.filter(
                              (row) =>
                                  options?.filter?.includes(`DatabaseName eq '${row.databaseId}'`) &&
                                  options.filter.includes(`CollectionName eq '${row.containerId}'`),
                          );
                    const metricName = options?.metricnames ?? '';
                    const affected = targets.length === 1 && targets[0] === rows[0];
                    if (affected && scenario === 'access denied') {
                        throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
                    }
                    const missing =
                        affected &&
                        ((scenario === 'missing idle' && metricName === 'TotalRequestUnits') ||
                            (scenario === 'missing partition count' && metricName === 'PhysicalPartitionCount') ||
                            (scenario === 'missing storage' && metricName === 'DataUsage'));
                    return {
                        timespan: options?.timespan ?? '',
                        value: [
                            {
                                id: metricName,
                                type: 'Microsoft.Insights/metrics',
                                name: { value: metricName },
                                unit: 'Count',
                                timeseries: (missing ? [] : targets).map((row) => ({
                                    metadatavalues: [
                                        { name: { value: 'DatabaseName' }, value: row.databaseId },
                                        { name: { value: 'CollectionName' }, value: row.containerId },
                                    ],
                                    data: [
                                        {
                                            timeStamp:
                                                metricName === 'TotalRequestUnits'
                                                    ? new Date(Date.parse(options?.timespan?.split('/')[0] ?? ''))
                                                    : new Date(),
                                            ...(metricName === 'TotalRequestUnits'
                                                ? { total: 1000 }
                                                : {
                                                      maximum:
                                                          metricName === 'PhysicalPartitionCount'
                                                              ? 4
                                                              : affected && scenario === 'zero storage'
                                                                ? 0
                                                                : GB,
                                                  }),
                                        },
                                    ],
                                })),
                            },
                        ],
                    };
                });

            const fullFidelityChangeFeedEnabled =
                scenario === 'full fidelity' || scenario === 'full fidelity without backup policy'
                    ? true
                    : scenario === 'disabled full fidelity'
                      ? false
                      : undefined;
            const backupPolicy = {
                type: scenario === 'full fidelity without backup policy' ? undefined : 'Periodic',
                fullFidelityChangeFeedEnabled,
            };
            const options = params({ monitorClient, logsClient: undefined });
            options.accountConfig = { ...options.accountConfig, backupPolicy };
            const result = await collectDerivedAdvisories(options);
            const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];
            const missingIdle = scenario === 'access denied';
            const missingMerge =
                scenario === 'missing partition count' ||
                scenario === 'missing storage' ||
                scenario === 'access denied';
            const idleRows = missingIdle ? rows.slice(1) : rows;
            const mergeRows = missingMerge && scenario !== 'missing storage' ? rows.slice(1) : rows;
            const metricFailures = result.metricSource.failures.filter(
                (failure) => failure.rule === 'IdleContainer' || failure.rule === 'PartitionMergeCandidate',
            );

            const idleAdvisories = result.advisories.filter((item) => item.rule === 'IdleContainer');
            expect.soft(idleAdvisories).toEqual([]);
            expect.soft(result.detectorCoverage.find(({ rule }) => rule === 'IdleContainer')).toMatchObject({
                status: missingIdle || scenario === 'missing idle' ? 'partial' : 'evaluated',
                evaluatedCount: missingIdle || scenario === 'missing idle' ? 11 : 12,
                insufficientDataCount: scenario === 'missing idle' ? 1 : 0,
            });
            expect.soft(inputs.idleContainers).toHaveLength(idleRows.length);
            for (const row of idleRows) {
                expect.soft(inputs.idleContainers).toContainEqual(
                    expect.objectContaining({
                        databaseId: row.databaseId,
                        containerId: row.containerId,
                        peakRuPerBucket: scenario === 'missing idle' && row === rows[0] ? undefined : 1000,
                    }),
                );
            }
            expect.soft(inputs.partitionMerges).toHaveLength(mergeRows.length);
            const mergeAdvisories = result.advisories.filter((item) => item.rule === 'PartitionMergeCandidate');
            expect.soft(mergeAdvisories).toHaveLength(missingMerge ? rows.length - 1 : rows.length);
            for (const row of mergeRows) {
                expect.soft(inputs.partitionMerges).toContainEqual({
                    databaseId: row.databaseId,
                    containerId: row.containerId,
                    actualPartitions: 4,
                    provisionedRu: 1000,
                    dataUsageBytes:
                        row === rows[0] && scenario === 'zero storage'
                            ? 0
                            : row === rows[0] && scenario === 'missing storage'
                              ? undefined
                              : GB,
                    backupPolicy,
                });
                expect
                    .soft(
                        mergeAdvisories.find((advisory) => advisory.scope === `${row.databaseId}/${row.containerId}`)
                            ?.actionEligibility,
                    )
                    .toBe(
                        row === rows[0] && scenario === 'missing storage'
                            ? undefined
                            : fullFidelityChangeFeedEnabled === true
                              ? 'blocked'
                              : 'requiresValidation',
                    );
            }
            expect
                .soft(
                    list.mock.calls.filter(([, options]) =>
                        ['TotalRequestUnits', 'PhysicalPartitionCount', 'DataUsage'].includes(
                            options?.metricnames ?? '',
                        ),
                    ),
                )
                .toHaveLength(rows.length * 3);
            expect.soft(peakConcurrency).toBeGreaterThan(1);
            expect.soft(peakConcurrency).toBeLessThanOrEqual(5);
            expect.soft(list.mock.calls.every(([, options]) => !options?.filter?.includes("eq '*'"))).toBe(true);
            expect.soft(metricFailures).toEqual([
                ...(missingIdle || scenario === 'missing idle'
                    ? [
                          {
                              rule: 'IdleContainer',
                              scope: 'db0/c0',
                              reason: scenario === 'access denied' ? 'rbac' : 'noData',
                          },
                      ]
                    : []),
                ...(missingMerge
                    ? [
                          {
                              rule: 'PartitionMergeCandidate',
                              scope: 'db0/c0',
                              reason: scenario === 'access denied' ? 'rbac' : 'noData',
                          },
                      ]
                    : []),
            ]);
        },
    );

    it('observes more than ten offers but grades only those with 30 days of evidence', async () => {
        const { analyzeDerivedAdvisories: evaluate } = await vi.importActual<{
            analyzeDerivedAdvisories: typeof analyzeDerivedAdvisories;
        }>('./engine');
        vi.mocked(analyzeDerivedAdvisories).mockImplementation(evaluate);
        const rows = Array.from({ length: 12 }, (_, index) => ({
            databaseId: 'db',
            containerId: `c${index}`,
            throughputMode: 'dedicated' as const,
            throughputRU: 1000,
            offerLevel: 'container' as const,
            offerThroughputMode: 'manual' as const,
            resourceCreatedAt: index === 0 ? new Date(Date.now() - 3 * HOUR).toISOString() : '2020-01-01T00:00:00.000Z',
            partitionKeyPaths: [],
            indexingMode: 'consistent',
            excludedPathCount: 0,
            userExcludedPathCount: 0,
            compositeIndexCount: 0,
            health: 'Healthy' as const,
        }));
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            rows,
            offers: rows,
            databases: [...new Set(rows.map((row) => row.databaseId))],
            throughputInventoryComplete: true,
        });
        mockManualReadings(720, 10);
        vi.mocked(getContainerIdleEvidence).mockResolvedValue({ peakRuPerBucket: 1000, completeZeroWindow: false });
        vi.mocked(getRegionalPartitionEvidence).mockRejectedValue(new Error('unavailable'));
        vi.mocked(getContainerPartitionCount).mockResolvedValue(undefined);
        vi.mocked(getContainerMergeStoragePeak).mockResolvedValue(undefined);
        const monitorClient = new MonitorClient({ getToken: async () => null }, 'sub');
        vi.spyOn(monitorClient.activityLogs, 'list').mockImplementation(() =>
            pagedItems([
                {
                    operationName: { value: 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers/write' },
                    eventTimestamp: new Date(Date.now() - 3_600_000),
                },
            ]),
        );
        const result = await collectDerivedAdvisories(params({ monitorClient, logsClient: undefined }));
        const sizing = result.advisories.filter((item) => item.rule === 'OverProvisioning');
        expect(sizing).toHaveLength(11);
        expect(sizing.some((item) => item.scope === 'db/c0')).toBe(false);
        expect(sizing.some((item) => item.scope === 'db/c11')).toBe(true);
        expect(result.observations).toContainEqual(
            expect.objectContaining({ rule: 'OverProvisioning', scope: 'db/c0' }),
        );
    });

    it('evaluates dedicated and shared database offers, with capacity counted once per offer', async () => {
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            databases: ['db-shared', 'db-manual', 'db-auto', 'db-sls'],
            throughputInventoryComplete: true,
            rows: [
                {
                    databaseId: 'db-shared',
                    containerId: 'shared-child',
                    throughputMode: 'autoscale',
                    throughputRU: 4000,
                    offerLevel: 'database',
                    offerThroughputMode: 'autoscale',
                    resourceCreatedAt: '2026-01-10T00:00:00.000Z',
                    partitionKeyPaths: [],
                    indexingMode: 'consistent',
                    excludedPathCount: 0,
                    userExcludedPathCount: 0,
                    compositeIndexCount: 0,
                    health: 'Healthy',
                },
                {
                    databaseId: 'db-manual',
                    containerId: 'manual-c',
                    throughputMode: 'dedicated',
                    throughputRU: 1000,
                    offerLevel: 'container',
                    offerThroughputMode: 'manual',
                    resourceCreatedAt: '2026-01-11T00:00:00.000Z',
                    partitionKeyPaths: [],
                    indexingMode: 'consistent',
                    excludedPathCount: 0,
                    userExcludedPathCount: 0,
                    compositeIndexCount: 0,
                    health: 'Healthy',
                },
                {
                    databaseId: 'db-auto',
                    containerId: 'auto-c',
                    throughputMode: 'autoscale',
                    throughputRU: 5000,
                    offerLevel: 'container',
                    offerThroughputMode: 'autoscale',
                    resourceCreatedAt: '2026-01-12T00:00:00.000Z',
                    partitionKeyPaths: [],
                    indexingMode: 'consistent',
                    excludedPathCount: 0,
                    userExcludedPathCount: 0,
                    compositeIndexCount: 0,
                    health: 'Healthy',
                },
                {
                    databaseId: 'db-sls',
                    containerId: 'serverless-c',
                    throughputMode: 'serverless',
                    offerLevel: 'none',
                    offerThroughputMode: 'serverless',
                    resourceCreatedAt: '2026-01-13T00:00:00.000Z',
                    partitionKeyPaths: [],
                    indexingMode: 'consistent',
                    excludedPathCount: 0,
                    userExcludedPathCount: 0,
                    compositeIndexCount: 0,
                    health: 'Healthy',
                },
            ],
            offers: [
                {
                    databaseId: 'db-shared',
                    offerLevel: 'database',
                    throughputMode: 'autoscale',
                    offerThroughputMode: 'autoscale',
                    throughputRU: 4000,
                    resourceCreatedAt: '2026-01-10T00:00:00.000Z',
                },
                {
                    databaseId: 'db-manual',
                    containerId: 'manual-c',
                    offerLevel: 'container',
                    throughputMode: 'dedicated',
                    offerThroughputMode: 'manual',
                    throughputRU: 1000,
                },
                {
                    databaseId: 'db-auto',
                    containerId: 'auto-c',
                    offerLevel: 'container',
                    throughputMode: 'autoscale',
                    offerThroughputMode: 'autoscale',
                    throughputRU: 5000,
                },
            ],
        });
        mockManualReadings(1, 10);
        vi.mocked(getContainerIdleEvidence).mockImplementation(async (_client, _resource, databaseId) => ({
            peakRuPerBucket: databaseId === 'db-manual' ? 0 : 20,
            completeZeroWindow: databaseId === 'db-manual',
        }));
        vi.mocked(getContainerIndexingUsage).mockResolvedValue({ indexUsageBytes: 20, dataUsageBytes: 100 });
        vi.mocked(getRegionalPartitionEvidence).mockResolvedValue({
            regions: [
                {
                    region: 'West',
                    expected: 2,
                    observed: 2,
                    histories: new Map([
                        ['0', new Map([[0, 95]])],
                        ['1', new Map([[0, 70]])],
                    ]),
                    bucketMs: DIAGNOSTIC_POLICY.partitionSaturation.observation.bucketMs,
                    issues: [],
                },
            ],
        });
        vi.mocked(getOfferRequestHours).mockResolvedValue(oneRequestHour({ 200: 2940, 429: 60 }));
        vi.mocked(getServerlessRequestCounts).mockResolvedValue(oneRequestHour({ 200: 4700, 429: 300 }));
        vi.mocked(getContainerStorageHistory).mockResolvedValue(new Map([[0, 10]]));
        vi.mocked(getContainerPartitionCount).mockImplementation(async (_client, _resource, databaseId) =>
            databaseId === 'db-manual' ? 3 : 4,
        );
        vi.mocked(getAutoscaleUtilization).mockResolvedValue({
            peakPercent: 25,
            avgPercent: 15,
            sampleCount: 30,
        });
        vi.mocked(probeCdbLogs).mockResolvedValue({ available: true, hasData: true });
        vi.mocked(fetchCrossPartitionShapes).mockImplementation(async (_logs, _account, databaseId, containerId) => ({
            databaseId,
            containerId,
            shapes: [],
            evaluationWindowSeconds: 86400,
        }));
        vi.mocked(fetchIngestionIntervals).mockImplementation(async (_logs, _account, databaseId, containerId) => ({
            databaseId,
            containerId,
            writeRu: 0,
            totalRu: 0,
            totalRequests: 0,
            throttledRequests: 0,
            burstFactor: 0,
            operationIntervals: [],
        }));
        vi.mocked(fetchSharedTrafficIntervals).mockImplementation(async (_logs, _account, databaseId, sharedRu) => ({
            databaseId,
            sharedRu,
            collections: [],
            trafficIntervals: [],
        }));
        vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });

        vi.mocked(getContainerMergeStoragePeak).mockImplementation(async (_client, _resource, databaseId) =>
            databaseId === 'db-manual' ? 100 : 200,
        );

        const result = await collectDerivedAdvisories(params());
        const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];
        expect(getRegionalPartitionEvidence).toHaveBeenCalledWith(
            expect.anything(),
            expect.any(String),
            'NormalizedRUConsumption',
            DIAGNOSTIC_POLICY.partitionSaturation.observation,
            expect.objectContaining({ databaseId: 'db-shared', offerLevel: 'database' }),
            expect.any(Array),
            expect.any(Number),
            true,
        );

        expect(inputs.manualThroughput).toEqual([
            expect.objectContaining({ databaseId: 'db-manual', containerId: 'manual-c', provisionedRu: 1000 }),
        ]);
        expect(inputs.idleContainers).toEqual([
            expect.objectContaining({ databaseId: 'db-shared', containerId: undefined, peakRuPerBucket: 20 }),
            expect.objectContaining({ containerId: 'manual-c', peakRuPerBucket: 0 }),
            expect.objectContaining({ containerId: 'auto-c', peakRuPerBucket: 20 }),
        ]);
        expect(inputs.partitions.map((item) => item.containerId)).toEqual([undefined, 'manual-c', 'auto-c']);
        expect(inputs.partitionMerges?.map((item) => item.containerId)).toEqual(['manual-c', 'auto-c']);
        expect(inputs.autoscaleUtilizations?.map((item) => item.containerId)).toEqual([undefined, 'auto-c']);
        expect(inputs.serverlessThrottling?.map((item) => item.containerId)).toEqual(['serverless-c']);
        expect(inputs.scopeProvisionedRuTotal).toBe(10_000);
        expect(inputs.manualRegionalCapacityRu).toBeUndefined();
        expect(inputs.sharedThroughput).toEqual([expect.objectContaining({ databaseId: 'db-shared', sharedRu: 4000 })]);
        expect(vi.mocked(fetchCrossPartitionShapes).mock.calls.map((call) => call[3])).toEqual([
            'manual-c',
            'auto-c',
            'serverless-c',
        ]);
        expect(vi.mocked(fetchIngestionIntervals).mock.calls.map((call) => call[3])).toEqual(['manual-c', 'auto-c']);
        expect(result.metricSource).toEqual({ available: true, failures: [] });
    });

    it('records failures instead of downgrading missing metrics to zero', async () => {
        vi.mocked(getSqlInventoryDetails).mockResolvedValue({
            databases: ['db'],
            throughputInventoryComplete: true,
            rows: [
                {
                    databaseId: 'db',
                    containerId: 'c',
                    throughputMode: 'dedicated',
                    throughputRU: 1000,
                    offerLevel: 'container',
                    offerThroughputMode: 'manual',
                    partitionKeyPaths: [],
                    indexingMode: 'consistent',
                    excludedPathCount: 0,
                    userExcludedPathCount: 0,
                    compositeIndexCount: 0,
                    health: 'Healthy',
                },
            ],
            offers: [
                {
                    databaseId: 'db',
                    containerId: 'c',
                    offerLevel: 'container',
                    throughputMode: 'dedicated',
                    offerThroughputMode: 'manual',
                    throughputRU: 1000,
                },
            ],
        });
        mockManualReadings(1, 20);
        vi.mocked(getContainerIdleEvidence).mockRejectedValue(new Error('idle failed'));
        vi.mocked(getOfferRequestHours).mockRejectedValue(new Error('throttle failed'));
        vi.mocked(getContainerPartitionCount).mockResolvedValue(2);
        vi.mocked(getAutoscaleUtilization).mockResolvedValue({
            peakPercent: 10,
            avgPercent: 5,
            sampleCount: 24,
        });
        vi.mocked(probeCdbLogs).mockResolvedValue({ available: true, hasData: true });
        vi.mocked(fetchCrossPartitionShapes).mockResolvedValue({
            databaseId: 'db',
            containerId: 'c',
            shapes: [],
            evaluationWindowSeconds: 86400,
        });
        vi.mocked(analyzeDerivedAdvisories).mockReturnValue({ advisories: [], detectorCoverage: [] });

        vi.mocked(getContainerMergeStoragePeak).mockRejectedValue(new Error('merge failed'));

        const result = await collectDerivedAdvisories(params());
        const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];

        expect(inputs.idleContainers).toEqual([]);
        expect(inputs.partitions).toEqual([
            expect.objectContaining({
                regionalEvidence: { regions: [] },
                hourlyPressure: { now: expect.any(Number), requests: [] },
            }),
        ]);
        expect(inputs.partitionMerges).toEqual([
            expect.objectContaining({
                databaseId: 'db',
                containerId: 'c',
                actualPartitions: 2,
                dataUsageBytes: undefined,
            }),
        ]);
        expect(result.metricSource.available).toBe(false);
        expect(result.metricSource.failures).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ rule: 'IdleContainer' }),
                expect.objectContaining({ rule: 'SustainedThrottlingInRegion', scope: 'db/c' }),
                expect.objectContaining({ rule: 'HotPartitionRisk', scope: 'db/c' }),
                expect.objectContaining({ rule: 'PartitionMergeCandidate' }),
            ]),
        );
    });

    it.each([true, false])(
        'preserves Serverless fan-out measurements when diagnostic settings access is %s',
        async (allowed) => {
            const existedAt = new Date(Date.now() - 48 * HOUR).toISOString();
            vi.mocked(getSqlInventoryDetails).mockResolvedValue({
                databases: ['db'],
                throughputInventoryComplete: true,
                offers: [],
                rows: [
                    {
                        databaseId: 'db',
                        containerId: 'c',
                        throughputMode: 'serverless',
                        resourceExistedAt: existedAt,
                        partitionKeyPaths: [],
                        indexingMode: 'none',
                        excludedPathCount: 0,
                        userExcludedPathCount: 0,
                        compositeIndexCount: 0,
                        health: 'Healthy',
                    },
                ],
            });
            vi.mocked(probeCdbLogs).mockResolvedValue({ available: true, hasData: true });
            vi.mocked(fetchCrossPartitionShapes).mockResolvedValue({
                databaseId: 'db',
                containerId: 'c',
                shapes: [{ text: 'SELECT 1', executions: 30, avgFanout: 2, maxFanout: 2 }],
                evaluationWindowSeconds: 86400,
            });
            const monitorClient = Object.assign(params().monitorClient, {
                diagnosticSettings: {
                    list: () => {
                        if (!allowed) {
                            throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
                        }
                        return pagedItems([
                            {
                                workspaceId: 'workspace',
                                logAnalyticsDestinationType: 'Dedicated',
                                systemData: { lastModifiedAt: existedAt },
                                logs: ['QueryRuntimeStatistics', 'DataPlaneRequests'].map((category) => ({
                                    category,
                                    enabled: true,
                                })),
                            },
                        ]);
                    },
                },
            });
            vi.mocked(analyzeDerivedAdvisories).mockReturnValue({
                advisories: [],
                detectorCoverage: (['CrossPartitionQuery', 'ShardKeyMisalignment'] as const).map((rule) => ({
                    rule,
                    status: 'insufficientData',
                    evaluatedCount: 0,
                    matchedCount: 0,
                    notApplicableCount: 0,
                    insufficientDataCount: 1,
                    unavailableReasons: [],
                })),
            });

            const result = await collectDerivedAdvisories(params({ isServerless: true, monitorClient }));
            const inputs = vi.mocked(analyzeDerivedAdvisories).mock.calls[0][0];

            expect(result.logSource.available).toBe(true);
            expect(inputs.crossPartition?.[0]).toMatchObject({
                verifiedHistory: allowed,
                shapes: [{ executions: 30 }],
            });
            expect(result.detectorCoverage.map(({ unavailableReasons }) => unavailableReasons)).toEqual(
                allowed ? [[], []] : [['rbac'], ['rbac']],
            );
            expect(
                result.metricSource.failures.filter(({ rule }) =>
                    ['CrossPartitionQuery', 'ShardKeyMisalignment'].includes(rule),
                ),
            ).toEqual(
                allowed
                    ? []
                    : [
                          { rule: 'CrossPartitionQuery', reason: 'rbac' },
                          { rule: 'ShardKeyMisalignment', reason: 'rbac' },
                      ],
            );
        },
    );

    it('returns config-backed advisories even when inventory collection fails', async () => {
        vi.mocked(getSqlInventoryDetails).mockRejectedValue(Object.assign(new Error('boom'), { statusCode: 403 }));
        vi.mocked(probeCdbLogs).mockResolvedValue({ available: true, hasData: true });
        vi.mocked(fetchCrossPartitionShapes).mockResolvedValue({
            databaseId: 'db',
            containerId: 'c',
            shapes: [],
            evaluationWindowSeconds: 86400,
        });
        vi.mocked(analyzeDerivedAdvisories).mockReturnValue({
            advisories: [advisory('ExpensiveConsistency')],
            detectorCoverage: [],
        });

        const result = await collectDerivedAdvisories(params({ logsClient: undefined }));

        expect(result.advisories).toEqual([expect.objectContaining({ rule: 'ExpensiveConsistency' })]);
        expect(result.metricSource.available).toBe(false);
        expect(result.metricSource.failures).toEqual(
            expect.arrayContaining([expect.objectContaining({ rule: 'OverProvisioning', reason: 'rbac' })]),
        );
    });
});
