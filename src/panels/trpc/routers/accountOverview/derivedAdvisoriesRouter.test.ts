/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CosmosDBManagementClient, type DatabaseAccountGetResults } from '@azure/arm-cosmosdb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { API } from '../../../../AzureDBExperiences';
import { ext } from '../../../../extensionVariables';
import { collectDerivedAdvisories } from '../../../accountOverview/services/advisories';
import type * as advisories from '../../../accountOverview/services/advisories';
import { DEFAULT_ADVISORY_THRESHOLDS } from '../../../accountOverview/services/advisories/core/thresholds';
import { PartitionMergeCandidateDetector } from '../../../accountOverview/services/advisories/detectors/PartitionMergeCandidateDetector';
import { mockClient } from '../../../accountOverview/services/testFixtures';
import { getDerivedAdvisoriesForAccount } from './derivedAdvisoriesRouter';

vi.mock('../../trpc', () => ({ accountOverviewProcedure: { query: vi.fn() } }));
vi.mock('../../../../extensionVariables', () => ({ ext: { outputChannel: { warn: vi.fn() } } }));
vi.mock('../../../accountOverview/services/advisories', async (importOriginal) => ({
    ...(await importOriginal<typeof advisories>()),
    collectDerivedAdvisories: vi.fn(),
}));

type Metadata = Parameters<typeof getDerivedAdvisoriesForAccount>[0];

function metadata(account: DatabaseAccountGetResults = {}) {
    return {
        accountId: '/subscriptions/sub/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/account',
        accountName: 'account',
        resourceGroup: 'rg',
        subscription: {
            name: 'Production',
            subscriptionId: 'sub',
            environment: { resourceManagerEndpointUrl: 'https://management.azure.com' },
        },
        isServerless: false,
        databaseAccount: {
            kind: 'GlobalDocumentDB',
            locations: [{ locationName: 'westus' }, { locationName: 'eastus' }],
            consistencyPolicy: { defaultConsistencyLevel: 'Strong' },
            backupPolicy: { type: 'Periodic' },
            enablePerRegionPerPartitionAutoscale: true,
            ...account,
        },
        getMonitorClient: vi.fn<Metadata['getMonitorClient']>().mockResolvedValue(mockClient({})),
        getClient: vi
            .fn<Metadata['getClient']>()
            .mockResolvedValue(new CosmosDBManagementClient({ getToken: async () => null }, 'sub')),
        getLogsQueryClient: vi.fn<Metadata['getLogsQueryClient']>().mockResolvedValue(undefined),
    } satisfies Metadata;
}

beforeEach(() => vi.clearAllMocks());

describe('account advisory acquisition', () => {
    it.each([true, false, undefined])('preserves raw write configuration %s for billing conversion', async (writes) => {
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: true },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });
        await getDerivedAdvisoriesForAccount(metadata({ enableMultipleWriteLocations: writes }));
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({ costContext: expect.objectContaining({ multiRegionWritesEnabled: writes }) }),
        );
    });

    it.each([
        [401, 'authentication'],
        [403, 'accessDenied'],
    ] as const)('passes the known Logs client HTTP %s cause into partial coverage', async (statusCode, kind) => {
        const input = metadata();
        input.getLogsQueryClient.mockRejectedValueOnce(
            Object.assign(new Error('Client acquisition failed.'), { statusCode }),
        );
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            metricSource: { available: true, failures: [] },
            detectorCoverage: [],
            logSource: { available: false, reason: 'rbac', failures: [{ operation: 'client', kind, reason: 'rbac' }] },
        });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({
                logsClient: undefined,
                logsClientFailure: { kind, reason: 'rbac' },
            }),
        );
        expect(result.logSource).toMatchObject({
            reason: 'rbac',
            failures: [{ operation: 'client', kind, reason: 'rbac' }],
        });
        expect(result.diagnostics).toContainEqual({ source: 'logs', kind, reason: 'rbac' });
    });
    it('logs skipped metric checks without inventing request errors or exposing resource names', async () => {
        const metricSource = {
            available: false,
            failures: [
                { rule: 'SustainedThrottlingInRegion' as const, scope: 'private-db/first', reason: 'noData' as const },
                { rule: 'SustainedThrottlingInRegion' as const, scope: 'private-db/second', reason: 'noData' as const },
                { rule: 'HotPartitionRisk' as const, scope: 'private-db/first', reason: 'noData' as const },
            ],
        };
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: true },
            detectorCoverage: [],
            metricSource,
        });
        const result = await getDerivedAdvisoriesForAccount(metadata());
        expect(result.metricSource).toEqual(metricSource);
        expect(result).not.toHaveProperty('diagnostics');
        expect(ext.outputChannel.warn).toHaveBeenCalledTimes(2);
        const output = vi.mocked(ext.outputChannel.warn).mock.calls.flat().join('\n');
        expect(output).toContain('rule=SustainedThrottlingInRegion; reason=noData; skippedChecks=2');
        expect(output).toContain('rule=HotPartitionRisk; reason=noData; skippedChecks=1');
        expect(output).toContain('Requests can succeed with empty or incomplete data');
        expect(output).not.toMatch(/private-db|first|second|HTTP|accessDenied/);
    });

    it('does not log skipped checks after complete successful analysis', async () => {
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: true },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });
        const result = await getDerivedAdvisoriesForAccount(metadata());
        expect(result.metricSource?.available).toBe(true);
        expect(ext.outputChannel.warn).not.toHaveBeenCalled();
    });

    it('passes the previously read Free Tier setting to advisory collection', async () => {
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: true },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });

        await getDerivedAdvisoriesForAccount(metadata({ enableFreeTier: true }));

        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({ accountSnapshot: expect.objectContaining({ enableFreeTier: true }) }),
        );
    });

    it.each([
        [true, { type: 'Periodic' }, 'blocked'],
        [false, { type: 'Periodic' }, 'requiresValidation'],
        [undefined, { type: 'Periodic' }, 'requiresValidation'],
        [true, undefined, 'blocked'],
        [false, undefined, 'unknown'],
        [undefined, undefined, 'unknown'],
    ] as const)(
        'preserves change-feed state %s with backup %j through merge eligibility %s',
        async (enabled, backupPolicy, eligibility) => {
            vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
                advisories: [],
                logSource: { available: true },
                detectorCoverage: [],
                metricSource: { available: true, failures: [] },
            });
            const account = { backupPolicy, enableAllVersionsAndDeletesChangeFeed: enabled };
            await getDerivedAdvisoriesForAccount(metadata(account));
            const params = vi.mocked(collectDerivedAdvisories).mock.calls[0][0];
            expect(params.accountConfig?.backupPolicy?.fullFidelityChangeFeedEnabled).toBe(enabled);
            const merge = new PartitionMergeCandidateDetector().evaluate({
                databaseId: 'db',
                containerId: 'items',
                actualPartitions: 4,
                provisionedRu: 1000,
                dataUsageBytes: 0,
                backupPolicy: params.accountConfig?.backupPolicy,
            });
            expect(merge?.actionEligibility).toBe(eligibility);
            expect(params.accountConfig?.backupPolicy?.type).toBe(backupPolicy?.type);
        },
    );

    it('retains ARM-only findings but does not infer an autoscale offer when Monitor acquisition is denied', async () => {
        const input = metadata({
            tags: { environment: 'dev' },
            backupPolicy: { type: 'Continuous', continuousModeProperties: { tier: 'Continuous30Days' } },
            enablePerRegionPerPartitionAutoscale: false,
        });
        input.getMonitorClient.mockRejectedValue({ statusCode: 403 });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(result.advisories.map((item) => item.rule)).toEqual(['ExpensiveConsistency']);
        expect(result.observations?.map((item) => item.rule)).toEqual(['PaidContinuousBackup']);
        expect(result.costSource).toEqual({
            available: false,
            failures: [{ operation: 'backup', kind: 'accessDenied' }],
        });
        expect(result.metricSource?.failures.map((failure) => failure.rule)).not.toContain('PaidContinuousBackup');
        expect(result.metricSource?.failures).toContainEqual({ rule: 'PerRegionAutoscaleCandidate', reason: 'rbac' });
        expect(input.getClient).not.toHaveBeenCalled();
        expect(input.getLogsQueryClient).not.toHaveBeenCalled();
    });

    it('passes continuous tier and explicit independent-autoscale state from the existing snapshot', async () => {
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: true },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });
        await getDerivedAdvisoriesForAccount(
            metadata({
                backupPolicy: { type: 'Continuous', continuousModeProperties: { tier: 'Continuous35Days' } },
                enablePerRegionPerPartitionAutoscale: false,
            }),
        );
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({
                accountConfig: expect.objectContaining({
                    isServerless: false,
                    perRegionPerPartitionAutoscaleEnabled: false,
                    backupPolicy: expect.objectContaining({ type: 'Continuous', continuousTier: 'Continuous35Days' }),
                }),
                costContext: expect.objectContaining({
                    subscriptionId: 'sub',
                    resourceManagerEndpoint: 'https://management.azure.com',
                    locationNames: ['westus', 'eastus'],
                }),
            }),
        );
    });

    it('does not silently omit an unknown configured region from backup pricing context', async () => {
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: true },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });
        const input = metadata({ locations: [{ locationName: 'East US' }, {}] });
        input.subscription.environment.resourceManagerEndpointUrl = 'https://management.usgovcloudapi.net';
        await getDerivedAdvisoriesForAccount(input);
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({
                costContext: expect.objectContaining({
                    subscriptionId: 'sub',
                    resourceManagerEndpoint: 'https://management.usgovcloudapi.net',
                    locationNames: ['East US', ''],
                }),
            }),
        );
    });

    it.each([
        { locations: undefined, writeLocations: [{ locationName: 'westus' }, { locationName: 'East US' }] },
        { locations: null, writeLocations: [{ locationName: 'eastus' }] },
        { locations: undefined, writeLocations: undefined },
    ])(
        'preserves separate read and write locations when the combined list is absent: %j',
        async ({ locations, writeLocations }) => {
            vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
                advisories: [],
                detectorCoverage: [],
                logSource: { available: true },
                metricSource: { available: true, failures: [] },
            });
            const input = metadata({
                locations: locations ?? undefined,
                readLocations: [{ locationName: 'eastus' }],
                writeLocations,
            });
            if (locations === null) {
                Reflect.set(input.databaseAccount, 'locations', null);
            }
            await getDerivedAdvisoriesForAccount(input);
            expect(collectDerivedAdvisories).toHaveBeenCalledWith(
                expect.objectContaining({
                    costContext: expect.objectContaining({
                        locationNames: writeLocations ? ['eastus'] : [],
                        ...(writeLocations
                            ? { writeLocationNames: writeLocations.map(({ locationName }) => locationName) }
                            : {}),
                    }),
                }),
            );
        },
    );

    it('reports unknown configuration rather than interpreting absent ARM fields as off', async () => {
        const input = metadata({ backupPolicy: undefined, enablePerRegionPerPartitionAutoscale: undefined });
        input.getMonitorClient.mockResolvedValue(undefined);
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(result.metricSource?.failures).toEqual(
            expect.arrayContaining([
                { rule: 'PaidContinuousBackup', reason: 'noData' },
                { rule: 'PerRegionAutoscaleCandidate', reason: 'noData' },
            ]),
        );
        expect(result.advisories.map((item) => item.rule)).toEqual(['ExpensiveConsistency']);
    });

    it('passes existing ARM backup and migration metadata without acquiring another identity', async () => {
        const backupPolicy = { type: 'Periodic', migrationState: { status: 'InProgress', targetType: 'Continuous' } };
        const input = metadata({ backupPolicy });
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: false, reason: 'noData' },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });
        await getDerivedAdvisoriesForAccount(input);
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({
                accountConfig: expect.objectContaining({ backupPolicy }),
            }),
        );
        expect(input.getClient).toHaveBeenCalledOnce();
        expect(input.getMonitorClient).toHaveBeenCalledOnce();
    });

    it.each(['unsupported', 'noData', 'rbac'] as const)(
        'separates metric and log coverage in the %s configuration-only fallback',
        async (reason) => {
            const input = metadata(reason === 'unsupported' ? { capabilities: [{ name: 'EnableGremlin' }] } : {});
            if (reason === 'noData') {
                input.getMonitorClient.mockResolvedValue(undefined);
            } else if (reason === 'rbac') {
                input.getMonitorClient.mockRejectedValue({ statusCode: 403 });
            }

            const result = await getDerivedAdvisoriesForAccount(input);
            expect(result.metricSource?.available).toBe(false);
            expect(result.metricSource?.failures).toHaveLength(16);
            expect(result.metricSource?.failures.every((failure) => failure.reason === reason)).toBe(true);
            const failedRules = result.metricSource?.failures.map((failure) => failure.rule);
            for (const rule of [
                'ExpensiveConsistency',
                'MultiRegionWriteAntipattern',
                'PaidContinuousBackup',
                'PerRegionAutoscaleCandidate',
                'CrossPartitionQuery',
                'ShardKeyMisalignment',
                'UncontrolledIngestion',
                'SharedThroughputStarvation',
            ]) {
                expect(failedRules).not.toContain(rule);
            }
            expect(result.logSource).toEqual({ available: false, reason });
        },
    );

    it.each([
        { capabilities: [{ name: 'EnableGremlin' }] },
        { capabilities: [{ name: 'EnableCassandra' }] },
        { capabilities: [{ name: 'EnableTable' }] },
    ])('advises checking client write failover without querying SQL inventory: %j', async (account) => {
        const input = metadata({ ...account, enableMultipleWriteLocations: true });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(result.advisories).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    rule: 'MultiRegionWriteAntipattern',
                    severity: 'Low',
                    agentKitRule: null,
                    evidence: { clientWriteFailover: 'not_assessed' },
                }),
            ]),
        );
        expect(result.metricSource?.available).toBe(false);
        expect(result.metricSource?.failures.every((failure) => failure.reason === 'unsupported')).toBe(true);
        expect(input.getMonitorClient).not.toHaveBeenCalled();
        expect(input.getClient).not.toHaveBeenCalled();
        expect(input.getLogsQueryClient).not.toHaveBeenCalled();
        expect(collectDerivedAdvisories).not.toHaveBeenCalled();
    });

    it('does not collect SQL inventory for an unknown API', async () => {
        const input = metadata({ kind: 'Unknown', capabilities: [{ name: 'Unknown' }] });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(result.advisories).toEqual([expect.objectContaining({ rule: 'ExpensiveConsistency' })]);
        expect(result.metricSource?.available).toBe(false);
        expect(result.metricSource?.failures.every((failure) => failure.reason === 'unsupported')).toBe(true);
        expect(input.getMonitorClient).not.toHaveBeenCalled();
        expect(input.getClient).not.toHaveBeenCalled();
        expect(input.getLogsQueryClient).not.toHaveBeenCalled();
        expect(collectDerivedAdvisories).not.toHaveBeenCalled();
    });

    it.each([{}, { capabilities: [] }])('passes the canonical NoSQL API to collection: %j', async (account) => {
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: false, reason: 'noData' },
            detectorCoverage: [],
            metricSource: { available: true, failures: [] },
        });
        await getDerivedAdvisoriesForAccount(metadata(account));
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(
            expect.objectContaining({
                accountConfig: expect.objectContaining({ api: API.Core }),
                advisoryThresholds: DEFAULT_ADVISORY_THRESHOLDS,
            }),
        );
        const params = vi.mocked(collectDerivedAdvisories).mock.calls[0][0];
        expect(params).not.toHaveProperty('healthThresholds');
        expect(params).not.toHaveProperty('partitionThresholds');
        expect(vscode.workspace.getConfiguration).not.toHaveBeenCalled();
    });

    it('keeps configuration findings and reports denied client acquisition', async () => {
        const input = metadata();
        input.getMonitorClient.mockRejectedValue({ statusCode: 403 });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(result.available).toBe(true);
        expect(result.advisories).toEqual([expect.objectContaining({ rule: 'ExpensiveConsistency' })]);
        expect(result.metricSource?.failures.every((failure) => failure.reason === 'rbac')).toBe(true);
        expect(result.diagnostics).toEqual([{ source: 'metrics', kind: 'accessDenied', reason: 'rbac' }]);
        expect(result.detectorCoverage).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    rule: 'HotPartitionRisk',
                    status: 'unavailable',
                    evaluatedCount: 0,
                    matchedCount: 0,
                    unavailableReasons: ['rbac'],
                }),
                expect.objectContaining({
                    rule: 'ExpensiveConsistency',
                    status: 'evaluated',
                    evaluatedCount: 1,
                    matchedCount: 1,
                    unavailableReasons: [],
                }),
            ]),
        );
        expect(vscode.workspace.getConfiguration).not.toHaveBeenCalled();
    });

    it('keeps configuration findings when inventory collection fails', async () => {
        vi.mocked(collectDerivedAdvisories).mockRejectedValueOnce({ statusCode: 403 });
        const result = await getDerivedAdvisoriesForAccount(metadata());
        expect(result.advisories).toEqual([expect.objectContaining({ rule: 'ExpensiveConsistency' })]);
        expect(result.metricSource?.available).toBe(false);
    });

    it('keeps denied Log Analytics acquisition distinct from client unavailability', async () => {
        const input = metadata();
        input.getLogsQueryClient.mockRejectedValue({ statusCode: 403, code: 'InsufficientAccessError' });
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            metricSource: { available: true, failures: [] },
            detectorCoverage: [],
            logSource: { available: false, reason: 'noData' },
        });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(result.diagnostics).toEqual([{ source: 'logs', kind: 'accessDenied', reason: 'rbac' }]);
    });

    it('preserves collection coverage even when the optional log client throws', async () => {
        const input = metadata();
        input.getLogsQueryClient.mockRejectedValue(new Error('unavailable'));
        const metricSource = {
            available: false,
            failures: [{ rule: 'IdleContainer' as const, scope: 'db/container', reason: 'rbac' as const }],
        };
        vi.mocked(collectDerivedAdvisories).mockResolvedValueOnce({
            advisories: [],
            logSource: { available: false, reason: 'noData' },
            detectorCoverage: [],
            metricSource,
        });
        const result = await getDerivedAdvisoriesForAccount(input);
        expect(collectDerivedAdvisories).toHaveBeenCalledWith(expect.objectContaining({ logsClient: undefined }));
        expect(result.metricSource).toEqual(metricSource);
    });
});
