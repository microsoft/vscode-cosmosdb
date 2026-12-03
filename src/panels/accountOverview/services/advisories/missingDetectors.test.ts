/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from 'vitest';
import { API } from '../../../../AzureDBExperiences';
import { configurationFailures } from './core/helpers';
import { DEFAULT_ADVISORY_THRESHOLDS } from './core/thresholds';
import { type AccountConfigInput } from './core/types';
import { nonThrottlingErrorsDetector } from './detectors/NonThrottlingErrorsDetector';
import { paidContinuousBackupDetector } from './detectors/PaidContinuousBackupDetector';
import { perRegionAutoscaleCandidateDetector } from './detectors/PerRegionAutoscaleCandidateDetector';
import { reservedCapacityCandidateDetector } from './detectors/ReservedCapacityCandidateDetector';
import { throttlingByOperationDetector } from './detectors/ThrottlingByOperationDetector';
import { analyzeDerivedAdvisories, computeDerivedAdvisories } from './engine';
import { DETECTORS } from './registry';

const config: AccountConfigInput = {
    accountName: 'account-dev',
    regionCount: 2,
    multiRegionWritesEnabled: false,
    writeRegionCount: 1,
    api: API.Core,
    isServerless: false,
    perRegionPerPartitionAutoscaleEnabled: false,
    backupPolicy: { type: 'Continuous', continuousTier: 'Continuous30Days' },
};

describe('native DX-019 paid continuous retention', () => {
    it.each<{
        overrides: Partial<AccountConfigInput>;
        rootCause: string;
        missing: boolean;
    }>([
        { overrides: { backupPolicy: undefined }, rootCause: 'unknown', missing: true },
        { overrides: { backupPolicy: { type: 'Unknown' } }, rootCause: 'unknown', missing: true },
        { overrides: { backupPolicy: { type: 'pErIoDiC' } }, rootCause: 'periodic_backup', missing: false },
        {
            overrides: { backupPolicy: { type: 'Continuous', continuousTier: ' Continuous7Days ' } },
            rootCause: 'uncharged_7day_backup',
            missing: false,
        },
        {
            overrides: { backupPolicy: { type: 'Continuous', continuousTier: 'Unknown' } },
            rootCause: 'unknown_continuous_tier',
            missing: true,
        },
        {
            overrides: { accountName: 'account-prod', backupPolicy: { type: 'Continuous' } },
            rootCause: 'unknown_continuous_tier',
            missing: false,
        },
        {
            overrides: { accountName: 'account', backupPolicy: { type: 'Continuous' } },
            rootCause: 'unknown_continuous_tier',
            missing: false,
        },
        { overrides: { accountName: 'account-prod' }, rootCause: 'legitimate_prod_backup', missing: false },
        { overrides: { accountName: 'account' }, rootCause: 'legitimate_prod_backup', missing: false },
        { overrides: {}, rootCause: 'nonprod_paid_continuous_backup', missing: false },
    ])('preserves classification and coverage for $overrides', ({ overrides, rootCause, missing }) => {
        const input = { ...config, ...overrides };
        expect(paidContinuousBackupDetector.evaluateResult(input).rootCause).toBe(rootCause);
        expect(configurationFailures(input).some((failure) => failure.rule === 'PaidContinuousBackup')).toBe(missing);
    });

    it.each<[string | undefined, boolean]>([
        ['Continuous30Days', true],
        ['cOnTiNuOuS35DaYs', true],
        ['Continuous7Days', false],
        ['Unknown', false],
        [undefined, false],
    ])('only reviews verified paid tiers, without grading %s', (continuousTier, review) => {
        const result = paidContinuousBackupDetector.evaluateResult({
            ...config,
            backupPolicy: { type: 'Continuous', continuousTier },
        });
        expect(result.advisory).toBeUndefined();
        expect(Boolean(result.observation)).toBe(review);
    });

    it.each([
        { accountName: 'account-prod' },
        { accountName: 'account' },
        { accountName: 'account-dev', tags: { environment: 'production' } },
        { backupPolicy: { type: 'Periodic', continuousTier: 'Continuous30Days' } },
        { backupPolicy: undefined },
    ])('does not infer non-production paid retention: %j', (overrides) => {
        expect(paidContinuousBackupDetector.evaluateResult({ ...config, ...overrides }).observation).toBeUndefined();
    });

    it('keeps retention review separate from a savings estimate or disabling PITR', () => {
        const result = paidContinuousBackupDetector.evaluateResult(config);
        expect(result.advisory).toBeUndefined();
        expect(result.observation?.description).toContain('Older restore points would be lost');
        expect(result.observation?.description).toContain('Do not switch to periodic backup');
        expect(result.observation?.backupStorageEstimate).toBeUndefined();
    });
});

describe('native DX-020 non-429 errors', () => {
    it('grades service responses in their own hour and reports lookup misses separately', () => {
        const hourStart = Date.UTC(2026, 11, 1, 10);
        const result = analyzeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: false,
                partitions: [],
                storage: [],
                indexing: [],
                accountResponseHours: [
                    { hourStart, counts: { 200: 590, 404: 400, 503: 10 } },
                    { hourStart: hourStart + 3_600_000, counts: { 200: 1_000_000 } },
                ],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        expect(result.advisories.filter(({ rule }) => rule === 'NonThrottlingErrors')).toMatchObject([
            { severity: 'Low', agentKitRule: null, evidence: { totalRequests: 1_000, serviceErrors: 10 } },
        ]);
        const details = result.observations?.find(({ rule }) => rule === 'NonThrottlingErrors')?.description;
        expect(details).toMatch(/HTTP 404: 400 \(40\.00%\)/);
        expect(details).toMatch(/HTTP 503: 10 \(1\.00%\)/);
    });

    it.each<[number, string | undefined]>([
        [9, undefined],
        [10, 'Low'],
        [49, 'Low'],
        [50, 'Medium'],
        [99, 'Medium'],
        [100, 'High'],
    ])('grades %s hard errors in 1,000 requests without rounding before gates', (errors, severity) => {
        const result = nonThrottlingErrorsDetector.evaluate({ statusCounts: { 200: 1000 - errors, 500: errors } });
        expect(result?.severity).toBe(severity);
    });

    it('includes 429s in the denominator but not the hard-error numerator', () => {
        const result = nonThrottlingErrorsDetector.evaluate({ statusCounts: { 200: 580, 429: 400, 404: 10, 503: 10 } });
        expect(result?.evidence).toMatchObject({
            totalRequests: 1000,
            serviceErrors: 10,
            errorRatePercent: 1,
        });
        expect(nonThrottlingErrorsDetector.evaluate({ statusCounts: { 200: 600, 429: 400 } })).toBeUndefined();
    });

    it.each<Record<string, number>>([
        { 200: 899, 500: 100 },
        { 200: 100_000, 500: 1009 },
        { broken: 100_000, 500: 10 },
        { 200: NaN, 500: 10 },
        { 200: Infinity, 500: -1 },
        {},
    ])('abstains for insufficient/invalid observations: %j', (statusCounts) => {
        expect(nonThrottlingErrorsDetector.evaluate({ statusCounts })).toBeUndefined();
    });

    it.each([401, 403, 404, 409, 412])('keeps HTTP %s descriptive without proposing a fix', (status) => {
        const result = nonThrottlingErrorsDetector.evaluateResult(
            { statusCounts: { 200: 900, [status]: 100 } },
            Date.UTC(2026, 11, 1, 10),
        );
        expect(result.advisory).toBeUndefined();
        expect(result.observation?.description).toContain(`HTTP ${status}: 100 (10.00%)`);
    });

    it('does not select a minority mapped error over a dominant service failure', () => {
        expect(
            nonThrottlingErrorsDetector.evaluate({
                statusCounts: { 200: 800, 500: 150, 404: 30, 409: 10, 412: 10, invalid: 50, 201: -10 },
            }),
        ).toMatchObject({
            severity: 'High',
            agentKitRule: null,
            evidence: { totalRequests: 1000, dominantStatus: 500 },
        });
    });
});

describe('native DX-021 throttled operation investigation', () => {
    it('reports the hour with the most HTTP 429s first and never issues a graded finding', () => {
        const [headline, other] = throttlingByOperationDetector.evaluateHours(
            [
                { hourStart: 0, counts: { 200: 4, 429: 1 } },
                { hourStart: 3_600_000, counts: { 200: 1995, 429: 5 } },
            ],
            [
                { hourStart: 0, counts: { Query: 1 } },
                { hourStart: 3_600_000, counts: { Read: 2, Create: 3 } },
            ],
        );
        expect(headline.advisory).toBeUndefined();
        expect(headline.observation?.throttling).toMatchObject({
            totalThrottled: 5,
            throttleRatePercent: 0.25,
            operationShares: [
                { operation: 'Create', count: 3, percent: 60 },
                { operation: 'Read', count: 2, percent: 40 },
            ],
        });
        expect(other.observation?.throttling).toMatchObject({
            totalThrottled: 1,
            operationShares: [{ operation: 'Query', count: 1, percent: 100 }],
        });
    });

    it.each<Record<string, number> | undefined>([undefined, {}, { Query: 50 }, { Query: 200 }])(
        'preserves 429s without partial attribution: %j',
        (counts) => {
            const result = throttlingByOperationDetector.evaluateResult(
                {
                    statusCounts: { 200: 900, 429: 100 },
                    throttledOperationCounts: counts,
                },
                0,
            );

            expect(result).toMatchObject({
                rootCause: 'insufficient_data',
                observations: { totalRequests: 1000, totalThrottled: 100, throttleRatePercent: 10 },
                abstentionReason: !counts?.Query
                    ? 'no_operation_breakdown'
                    : counts.Query < 100
                      ? 'partial_operation_breakdown'
                      : 'inconsistent_operation_breakdown',
                attributedThrottled: counts?.Query ?? 0,
            });
            expect(result.observation?.throttling?.operationShares).toBeUndefined();
        },
    );
});

describe('native DX-022 and DX-023 configuration reviews', () => {
    it.each([
        { regions: 0, serverless: true, enabled: undefined, offer: undefined, rootCause: 'serverless', missing: false },
        { regions: 1, serverless: false, enabled: false, offer: true, rootCause: 'prpa_candidate', missing: false },
        { regions: 4, serverless: false, enabled: false, offer: true, rootCause: 'prpa_candidate', missing: false },
        {
            regions: 2,
            serverless: false,
            enabled: false,
            offer: false,
            rootCause: 'no_autoscale_offers',
            missing: false,
        },
        { regions: 2, serverless: false, enabled: false, offer: undefined, rootCause: 'unknown', missing: true },
        { regions: 2, serverless: false, enabled: undefined, offer: true, rootCause: 'unknown', missing: true },
        {
            regions: 2,
            serverless: false,
            enabled: true,
            offer: undefined,
            rootCause: 'already_enabled',
            missing: false,
        },
        { regions: 2, serverless: undefined, enabled: false, offer: true, rootCause: 'unknown', missing: true },
    ])(
        'requires a verified autoscale offer and disabled dynamic scaling for %j',
        ({ regions, serverless, enabled, offer, rootCause, missing }) => {
            const input = {
                ...config,
                regionCount: regions,
                isServerless: serverless,
                perRegionPerPartitionAutoscaleEnabled: enabled,
            };
            const result = perRegionAutoscaleCandidateDetector.evaluateResult(input, offer);
            expect(result.rootCause).toBe(rootCause);
            expect(result.advisory?.severity).toBe(rootCause === 'prpa_candidate' ? 'High' : undefined);
            expect(result.advisory?.costEstimate).toBeUndefined();
            expect(
                configurationFailures(input, offer).some((failure) => failure.rule === 'PerRegionAutoscaleCandidate'),
            ).toBe(missing);
        },
    );

    it('reports both configuration checks as missing when account metadata is unavailable', () => {
        expect(configurationFailures(undefined)).toEqual([
            { rule: 'PaidContinuousBackup', reason: 'noData' },
            { rule: 'PerRegionAutoscaleCandidate', reason: 'noData' },
        ]);
    });

    it.each([
        { baseline: undefined, review: false },
        { baseline: NaN, review: false },
        { baseline: Infinity, review: false },
        { baseline: -1, review: false },
        { baseline: 400, review: true },
        { baseline: 3000, review: true },
        { baseline: 250_000, review: true },
    ])('keeps reservation reviews ungraded for $baseline configured RU/s', ({ baseline, review }) => {
        const result = reservedCapacityCandidateDetector.evaluateResult(baseline, false);
        expect(result.advisory).toBeUndefined();
        expect(result.observation?.description.includes('Cost Management') ?? false).toBe(review);
        expect(reservedCapacityCandidateDetector.evaluateResult(baseline, true).observation).toBeUndefined();
        expect(reservedCapacityCandidateDetector.evaluateResult(baseline, undefined).observation).toBeUndefined();
    });

    it('reports missing configuration without treating missing feature state as off', () => {
        expect(
            configurationFailures({
                ...config,
                backupPolicy: { type: 'Continuous' },
                perRegionPerPartitionAutoscaleEnabled: undefined,
            }),
        ).toEqual([
            { rule: 'PaidContinuousBackup', reason: 'noData' },
            { rule: 'PerRegionAutoscaleCandidate', reason: 'noData' },
        ]);
        expect(configurationFailures(config, true)).toEqual([]);
        expect(
            configurationFailures(
                { ...config, accountName: 'account-prod', backupPolicy: { type: 'Continuous' } },
                false,
            ),
        ).toEqual([]);
    });

    it('registers all five new rules and evaluates independent native inputs together', () => {
        expect(DETECTORS).toHaveLength(24);
        expect(new Set(DETECTORS.map((detector) => detector.rule)).size).toBe(24);
        const results = computeDerivedAdvisories(
            {
                weeklyRuPercents: [],
                hasManualThroughput: false,
                partitions: [],
                storage: [],
                indexing: [],
                accountConfig: config,
                hasVerifiedAutoscaleOffer: true,
                scopeProvisionedRuTotal: 5000,
                accountResponseHours: [{ hourStart: 0, counts: { 200: 700, 500: 100, 404: 100, 429: 100 } }],
                accountThrottledOperationHours: [{ hourStart: 0, counts: { Create: 100 } }],
            },
            DEFAULT_ADVISORY_THRESHOLDS,
        );
        expect(results.map((result) => result.rule).sort()).toEqual([
            'NonThrottlingErrors',
            'PerRegionAutoscaleCandidate',
        ]);
        expect(results.every((result) => result.scope === undefined && result.rationale.length <= 500)).toBe(true);
    });
});
