/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import {
    capacityMaterialitySeverity,
    clampRationale,
    hasMinimumKnownResourceAge,
    offerScope,
    utilizationBand,
} from '../core/helpers';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import { trailingThroughputHours } from '../core/throughputHistory';
import { type AutoscaleUtilizationInput, type DerivedAdvisory, type ProvisioningEvaluation } from '../core/types';

// Analytical minimum autoscale maximum, distinct from the 400 RU/s manual minimum.
// Resource-specific minima and service increments still require validation:
// https://learn.microsoft.com/azure/cosmos-db/set-throughput
const AUTOSCALE_MIN_MAX_RU = 1_000;

// DX-004/011: autoscale bills between 10% and 100% of the configured max (`0.1*Tmax ≤ T ≤ Tmax`), so an idle
// or over-sized autoscale container only recovers its idle floor, never the full max:
// https://learn.microsoft.com/azure/cosmos-db/provision-throughput-autoscale#how-autoscale-throughput-works
const AUTOSCALE_IDLE_FRACTION = 0.1;

/**
 * AutoscaleMaxOverProvisioned (CODA DX-011): for autoscale, `NormalizedRUConsumption` measures against the
 * *currently-scaled* value, so it cannot tell whether the configured **max** is too high. The correct signal is
 * `AutoscaledRU` (what autoscale actually provisioned) as a % of the configured max. We band on the **peak** of
 * that series (autoscale's max must cover legitimate spikes, so lowering it below a real peak would throttle):
 * the max is over-provisioned when the busiest sample stayed below the moderate band. Autoscale bills the idle
 * floor (10% of max) even at zero load, so lowering the max only recovers the floor reduction, not the full
 * headroom. Severity is capacity materiality on that recoverable floor. Pure.
 */
function evaluateAutoscaleMaxOverProvisioned(
    input: AutoscaleUtilizationInput,
    bandPercent: number,
    scopeProvisionedRu?: number,
): ProvisioningEvaluation {
    if (
        !Number.isFinite(input.sampleCount) ||
        input.sampleCount <= 0 ||
        input.configuredMaxRu === undefined ||
        !Number.isFinite(input.configuredMaxRu) ||
        input.configuredMaxRu <= 0 ||
        !Number.isFinite(input.peakPercent) ||
        input.peakPercent < 0
    ) {
        return { band: 'insufficient_data' };
    }
    const peak = input.peakPercent;
    const history = input.hourlyHistory;
    const trailing = history && trailingThroughputHours(history);
    const review =
        trailing !== undefined &&
        trailing >= 168 &&
        trailing < 720 &&
        peak < bandPercent &&
        peak < DIAGNOSTIC_POLICY.overProvisioning.peakGuardPercent;
    const measured =
        history &&
        l10n.t(
            'Autoscale maximum {max} RU/s: observed peak {peak} RU/s across {hours} completed hours with measured partition contributions.',
            {
                max: input.configuredMaxRu,
                peak: Math.round((input.configuredMaxRu * peak) / 100),
                hours: history.percentByHour.size,
            },
        );
    const observation = measured
        ? {
              rule: 'AutoscaleMaxOverProvisioned' as const,
              scope: offerScope(input),
              description: review
                  ? measured +
                    ' ' +
                    l10n.t(
                        'Review whether low throughput during the measured week is typical; no lower maximum is suggested yet.',
                    )
                  : measured,
          }
        : undefined;
    if (trailing !== undefined && trailing < 720) {
        return { band: utilizationBand(peak, bandPercent), observation, insufficientHistory: true };
    }
    if (
        !history &&
        (input.sampleCount < DIAGNOSTIC_POLICY.autoscaleUtilization.minSamples ||
            !hasMinimumKnownResourceAge(
                input.resourceAgeDays,
                DIAGNOSTIC_POLICY.autoscaleUtilization.minResourceAgeDays,
            ))
    ) {
        return { band: 'insufficient_data' };
    }
    // Peak at/above the saturation guard, or at/above the moderate band, means the max is genuinely needed.
    if (peak >= DIAGNOSTIC_POLICY.overProvisioning.peakGuardPercent || peak >= bandPercent) {
        return { band: 'ok', recommendedRu: input.configuredMaxRu, recoverableRu: 0, observation };
    }
    const max = input.configuredMaxRu;
    const peakConsumed = (peak / 100) * max;
    const recommended = Math.min(
        max,
        Math.max(
            AUTOSCALE_MIN_MAX_RU,
            Math.ceil(peakConsumed * DIAGNOSTIC_POLICY.overProvisioning.headroomMultiplier),
            Math.ceil(peakConsumed),
        ),
    );
    const wastedExact = Math.max(0, AUTOSCALE_IDLE_FRACTION * max - AUTOSCALE_IDLE_FRACTION * recommended);
    const wastedRu = Math.round(wastedExact);
    const severity = capacityMaterialitySeverity(wastedExact, scopeProvisionedRu);
    const scope = offerScope(input);
    const peakPct = Math.round(peak);
    const recommend = Math.round(recommended);
    const advisory: DerivedAdvisory = {
        id: `AutoscaleMaxOverProvisioned:${scope}`,
        rule: 'AutoscaleMaxOverProvisioned',
        severity,
        title: l10n.t('Autoscale max may be set too high'),
        rationale: clampRationale(
            l10n.t(
                'Autoscale offer "{container}" never provisioned more than `{peak}%` of its `{max} RU/s` max over the window, below the `{band}%` band.',
                {
                    container: escapeAdvisoryText(input.containerId ?? input.databaseId),
                    peak: peakPct,
                    max: Math.round(max),
                    band: Math.round(bandPercent),
                },
            ) +
                ' ' +
                l10n.t(
                    'Autoscale bills a `10%` idle floor of the max even at zero load, so an over-high max wastes `~{wasted} RU/s` of that floor.',
                    { wasted: wastedRu },
                ),
        ),
        evidence: {
            configuredMaxRu: max,
            recommendedMaxRu: recommended,
            recoverableIdleFloorRu: wastedExact,
            peakPercent: peak,
        },
        actionEligibility: wastedExact > 0 ? 'requiresValidation' : 'blocked',
        suggestedAction:
            wastedExact > 0
                ? l10n.t(
                      'Review lowering the autoscale max on "{container}" toward the analytical target `~{recommended} RU/s`.',
                      {
                          container: escapeAdvisoryText(input.containerId ?? input.databaseId),
                          recommended: recommend,
                      },
                  ) +
                  ' ' +
                  l10n.t(
                      'Validate service increments, resource-specific minimum throughput, storage and future demand before changing the maximum.',
                  )
                : l10n.t(
                      'No maximum reduction is available under this model. Review workload placement; do not lower below the service minimum.',
                  ),
        thresholdReference: l10n.t('Threshold: peak AutoscaledRU < `{band}%` of the configured max', {
            band: Math.round(bandPercent),
        }),
        scope,
    };
    return {
        band: utilizationBand(peak, bandPercent),
        recommendedRu: recommended,
        recoverableRu: wastedExact,
        advisory: history && wastedExact === 0 ? undefined : advisory,
        observation,
    };
}

export class AutoscaleMaxOverProvisionedDetector extends Detector {
    readonly rule = 'AutoscaleMaxOverProvisioned' as const;
    evaluateResult = evaluateAutoscaleMaxOverProvisioned;
    evaluate = (
        input: AutoscaleUtilizationInput,
        bandPercent: number,
        scopeProvisionedRu?: number,
    ): DerivedAdvisory | undefined => {
        return this.evaluateResult(input, bandPercent, scopeProvisionedRu).advisory;
    };
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return (ctx.inputs.autoscaleUtilizations ?? []).map((util) =>
            this.evaluateResult(util, ctx.thresholds.overProvisioningBandPercent, ctx.inputs.scopeProvisionedRuTotal),
        );
    }
}

export const autoscaleMaxOverProvisionedDetector = new AutoscaleMaxOverProvisionedDetector();
