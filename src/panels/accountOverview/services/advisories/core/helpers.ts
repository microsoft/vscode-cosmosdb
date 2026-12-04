/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { classifyEnvironment } from '../../environmentClassifier';
import { DIAGNOSTIC_POLICY } from './thresholds';
import {
    type AccountConfigInput,
    type AdvisoryEvaluation,
    type DerivedAdvisory,
    type DerivedAdvisorySeverity,
    type MetricSourceStatus,
    type UtilizationBand,
} from './types';

export function roundMonthlySavings(amount: number): number {
    const rounded = amount.toFixed(2);

    // Match Python round(amount, 2): exact binary half-cent ties occur at odd eighth-unit values.
    if (amount % 0.25 !== 0.125) {
        return Number(rounded);
    }

    const lastDigit = Number(rounded.at(-1));

    return lastDigit % 2 === 0 ? Number(rounded) : Number(rounded.slice(0, -1) + String(lastDigit - 1));
}

export function utilizationBand(value: number, moderateUpperPercent: number): UtilizationBand {
    return value < DIAGNOSTIC_POLICY.overProvisioning.idleBandPercent
        ? 'idle'
        : value < DIAGNOSTIC_POLICY.overProvisioning.lowBandPercent
          ? 'low'
          : value < moderateUpperPercent
            ? 'moderate'
            : 'ok';
}

function continuousBackupTier(config: AccountConfigInput) {
    const tier = config.backupPolicy?.continuousTier?.trim().toLowerCase();
    return tier === 'continuous7days' || tier === 'continuous30days' || tier === 'continuous35days' ? tier : undefined;
}

type PaidBackupClassification =
    | {
          rootCause: Exclude<AdvisoryEvaluation<'PaidContinuousBackup'>['rootCause'], 'nonprod_paid_continuous_backup'>;
          hasRequiredInputs: boolean;
      }
    | {
          rootCause: 'nonprod_paid_continuous_backup';
          hasRequiredInputs: true;
          tier: 'continuous30days' | 'continuous35days';
          inferredEnvironment: string;
      };

export function classifyPaidContinuousBackup(config: AccountConfigInput | undefined): PaidBackupClassification {
    if (config === undefined) {
        return { rootCause: 'unknown', hasRequiredInputs: false };
    }
    const mode = config.backupPolicy?.type?.toLowerCase();
    if (mode === 'periodic') {
        return { rootCause: 'periodic_backup', hasRequiredInputs: true };
    }
    if (mode !== 'continuous') {
        return { rootCause: 'unknown', hasRequiredInputs: false };
    }
    const tier = continuousBackupTier(config);
    if (tier === 'continuous7days') {
        return { rootCause: 'uncharged_7day_backup', hasRequiredInputs: true };
    }
    const environment = classifyEnvironment(config.accountName, config.tags, config.subscriptionName);
    if (tier === undefined) {
        return { rootCause: 'unknown_continuous_tier', hasRequiredInputs: !environment.isNonProd };
    }
    if (!environment.isNonProd) {
        return { rootCause: 'legitimate_prod_backup', hasRequiredInputs: true };
    }
    return {
        rootCause: 'nonprod_paid_continuous_backup',
        hasRequiredInputs: true,
        tier,
        inferredEnvironment: environment.inferredEnv,
    };
}

export function classifyPerRegionAutoscale(
    config: AccountConfigInput | undefined,
    hasVerifiedAutoscaleOffer?: boolean,
): {
    rootCause: AdvisoryEvaluation<'PerRegionAutoscaleCandidate'>['rootCause'];
    hasRequiredInputs: boolean;
} {
    if (config?.isServerless === true) {
        return { rootCause: 'serverless', hasRequiredInputs: true };
    }
    if (config?.perRegionPerPartitionAutoscaleEnabled === true) {
        return { rootCause: 'already_enabled', hasRequiredInputs: true };
    }
    if (config?.isServerless === false && hasVerifiedAutoscaleOffer === false) {
        return { rootCause: 'no_autoscale_offers', hasRequiredInputs: true };
    }
    if (config?.isServerless !== false || config.perRegionPerPartitionAutoscaleEnabled !== false) {
        return { rootCause: 'unknown', hasRequiredInputs: false };
    }
    if (hasVerifiedAutoscaleOffer !== true) {
        return { rootCause: 'unknown', hasRequiredInputs: false };
    }
    return { rootCause: 'prpa_candidate', hasRequiredInputs: true };
}

/** Configuration-only checks can still report missing inputs when workload collection is unavailable. */
export function configurationFailures(
    config: AccountConfigInput | undefined,
    hasVerifiedAutoscaleOffer?: boolean,
    inventoryFailureReason?: MetricSourceStatus['failures'][number]['reason'],
): MetricSourceStatus['failures'] {
    const failures: MetricSourceStatus['failures'] = [];
    if (!classifyPaidContinuousBackup(config).hasRequiredInputs) {
        failures.push({ rule: 'PaidContinuousBackup', reason: 'noData' });
    }
    if (!classifyPerRegionAutoscale(config, hasVerifiedAutoscaleOffer).hasRequiredInputs) {
        failures.push({
            rule: 'PerRegionAutoscaleCandidate',
            reason:
                config?.perRegionPerPartitionAutoscaleEnabled === false && hasVerifiedAutoscaleOffer === undefined
                    ? (inventoryFailureReason ?? 'noData')
                    : 'noData',
        });
    }
    return failures;
}

const ADVISORY_SEVERITY_ORDER: Record<DerivedAdvisorySeverity, number> = { High: 0, Medium: 1, Low: 2 };

/** Shared throughput belongs to the database offer; it must never be recovered once per member. */
export function offerScope(input: { databaseId: string; containerId?: string }): string {
    return input.containerId === undefined ? input.databaseId : `${input.databaseId}/${input.containerId}`;
}

export function getVisibleAdvisories(
    advisories: readonly DerivedAdvisory[],
    dismissedIds?: ReadonlySet<string>,
): DerivedAdvisory[] {
    return advisories.filter((advisory) => !advisory.supersededBy && !dismissedIds?.has(advisory.id));
}

/** Sorts advisories by severity (High first), then rule, then scope. Pure. */
export function compareAdvisories(a: DerivedAdvisory, b: DerivedAdvisory): number {
    return (
        ADVISORY_SEVERITY_ORDER[a.severity] - ADVISORY_SEVERITY_ORDER[b.severity] ||
        a.rule.localeCompare(b.rule) ||
        (a.scope ?? '').localeCompare(b.scope ?? '')
    );
}

/** Defensive clamp so a rationale never exceeds the 500-char budget. */
export function clampRationale(text: string): string {
    return text.length <= 500 ? text : text.slice(0, 499) + '…';
}

/** Arithmetic mean of the finite values in a series; 0 for an empty series. Pure. */
export function mean(values: readonly number[]): number {
    const clean = values.filter((v) => Number.isFinite(v));
    if (clean.length === 0) {
        return 0;
    }
    return clean.reduce((sum, v) => sum + v, 0) / clean.length;
}

/** Returns only the finite numbers from a series, preserving order. Pure. */
export function finiteNumbers(values: readonly number[]): number[] {
    return values.filter((value): value is number => Number.isFinite(value));
}

/**
 * Known-young resources are gated out; unknown age is allowed through so missing metadata does not manufacture a
 * false "new resource" abstention. Pure.
 */
export function hasMinimumKnownResourceAge(resourceAgeDays: number | undefined, minAgeDays: number): boolean {
    return (
        !Number.isFinite(minAgeDays) ||
        minAgeDays <= 0 ||
        resourceAgeDays === undefined ||
        !Number.isFinite(resourceAgeDays) ||
        resourceAgeDays >= minAgeDays
    );
}

// ─── Shared capacity-materiality severity (CODA framework/materiality) ─────────────
//
// The cost-oriented rules (DX-001 over-provisioning, DX-004 idle, DX-011 autoscale-max) grade severity by
// **relative materiality in capacity terms**: a finding's recoverable/wasted RU/s as a percentage of the scope's
// total provisioned RU/s (the same waste is material against a small account, trivial against a fleet). When the
// scope total is unknown the model falls back to absolute-RU bands. CODA reports capacity, not cost (ADR-0012).

/**
 * Maps a finding's RU/s (recoverable for idle, wasted for over-provisioning) to a severity — relative to the
 * scope's provisioned RU/s when known, else an absolute-RU fallback. Shared so DX-001/DX-004/DX-011 stay
 * consistent (CODA framework/materiality, ADR-0012). Pure.
 */
export function capacityMaterialitySeverity(
    findingRu: number,
    scopeProvisionedRu: number | undefined,
): DerivedAdvisorySeverity {
    if (scopeProvisionedRu !== undefined && scopeProvisionedRu > 0) {
        const pct = (findingRu / scopeProvisionedRu) * 100;
        if (pct >= DIAGNOSTIC_POLICY.capacityMateriality.highPercent) {
            return 'High';
        }
        return pct >= DIAGNOSTIC_POLICY.capacityMateriality.mediumPercent ? 'Medium' : 'Low';
    }
    if (findingRu >= DIAGNOSTIC_POLICY.capacityMateriality.absoluteHighRu) {
        return 'High';
    }
    return findingRu >= DIAGNOSTIC_POLICY.capacityMateriality.absoluteMediumRu ? 'Medium' : 'Low';
}
