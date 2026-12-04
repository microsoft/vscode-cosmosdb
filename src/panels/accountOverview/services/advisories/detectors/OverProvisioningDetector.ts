/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { percentile } from '../../shared';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import {
    capacityMaterialitySeverity,
    clampRationale,
    finiteNumbers,
    hasMinimumKnownResourceAge,
    offerScope,
    utilizationBand,
} from '../core/helpers';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import { trailingThroughputHours } from '../core/throughputHistory';
import { type DerivedAdvisory, type ManualThroughputInput, type ProvisioningEvaluation } from '../core/types';

// Platform minimum RU/s floor a right-size recommendation never drops below — a container's minimum manual
// throughput is 400 RU/s:
// https://learn.microsoft.com/azure/cosmos-db/set-throughput
const OVERPROVISIONING_MIN_RU = 400;

/**
 * OverProvisioning (CODA DX-001): sustained low **p99** RU on manual throughput over the trailing window, banded
 * below the moderate threshold. Two guards keep it from firing on workloads that genuinely need their capacity: the
 * p99 band ignores brief spikes, and a **peak-saturation guard** suppresses the finding when the busiest sample
 * saturated capacity. Severity is capacity materiality. Pure.
 */
function evaluateOverProvisioning(
    p99Percent: number | undefined,
    peakPercent: number | undefined,
    thresholdPercent: number,
    hasManualThroughput: boolean,
    provisionedRu?: number,
    scopeProvisionedRuTotal?: number,
    scope?: string,
    containerId?: string,
    observationLabel: string = l10n.t('7 days'),
): DerivedAdvisory | undefined {
    if (!hasManualThroughput || p99Percent === undefined || p99Percent >= thresholdPercent) {
        return undefined;
    }
    if (peakPercent !== undefined && peakPercent >= DIAGNOSTIC_POLICY.overProvisioning.peakGuardPercent) {
        return undefined;
    }
    const p99 = Math.round(p99Percent);
    const threshold = Math.round(thresholdPercent);

    let wastedRu: number | undefined;
    let wastedExact: number | undefined;
    let recommendedRu: number | undefined;
    if (provisionedRu !== undefined && provisionedRu > 0) {
        const consumedAtP99 = (p99Percent / 100) * provisionedRu;
        const peakConsumed = ((peakPercent ?? p99Percent) / 100) * provisionedRu;
        const recommended = Math.min(
            provisionedRu,
            Math.max(
                OVERPROVISIONING_MIN_RU,
                Math.ceil(consumedAtP99 * DIAGNOSTIC_POLICY.overProvisioning.headroomMultiplier),
                Math.ceil(peakConsumed),
            ),
        );
        recommendedRu = Math.round(recommended);
        wastedExact = Math.max(0, provisionedRu - recommended);
        wastedRu = Math.round(wastedExact);
    }
    const severity =
        wastedExact !== undefined
            ? capacityMaterialitySeverity(
                  wastedExact,
                  scope ? scopeProvisionedRuTotal : (scopeProvisionedRuTotal ?? provisionedRu),
              )
            : 'Medium';
    const materiality =
        wastedRu !== undefined && recommendedRu !== undefined
            ? wastedExact === 0
                ? l10n.t(
                      ' The modeled recoverable capacity is `{wasted} RU/s`; the target remains `~{recommended} RU/s`, so no reduction is available.',
                      { wasted: wastedRu.toLocaleString(), recommended: recommendedRu.toLocaleString() },
                  )
                : l10n.t(
                      ' That leaves roughly `{wasted} RU/s` recoverable by lowering the offer toward `~{recommended} RU/s`.',
                      { wasted: wastedRu.toLocaleString(), recommended: recommendedRu.toLocaleString() },
                  )
            : '';

    return {
        id: scope ? `OverProvisioning:${scope}` : 'OverProvisioning',
        rule: 'OverProvisioning',
        severity,
        title: containerId
            ? l10n.t('Throughput may be over-provisioned in {container}', { container: containerId })
            : l10n.t('Throughput may be over-provisioned'),
        rationale: clampRationale(
            (containerId
                ? l10n.t(
                      'Offer "{container}" stayed at `{p99}%` 99th-percentile normalized RU over the last `{window}`.',
                      { container: escapeAdvisoryText(containerId), p99, window: observationLabel },
                  ) +
                  ' ' +
                  l10n.t('This is below the `{threshold}%` over-provisioning band.', { threshold })
                : l10n.t(
                      '99th-percentile normalized RU consumption stayed at `{p99}%` over the last `{window}`, below the `{threshold}%` over-provisioning threshold.',
                      { p99, window: observationLabel, threshold },
                  )) +
                l10n.t(
                    ' The busiest observed sample still stayed below the `90%` peak guard, so this looks steadily oversized rather than bursty.',
                ) +
                materiality,
        ),
        evidence: {
            p99Percent,
            peakPercent: peakPercent ?? null,
            provisionedRu: provisionedRu ?? null,
            recommendedRu: recommendedRu ?? null,
            recoverableRu: wastedExact ?? null,
        },
        actionEligibility: wastedExact === 0 ? 'blocked' : 'requiresValidation',
        suggestedAction:
            wastedExact === 0
                ? l10n.t(
                      'No throughput reduction is available under this model. Validate the service minimum and workload needs; do not apply an unchanged target.',
                  )
                : containerId && recommendedRu !== undefined && provisionedRu !== undefined
                  ? l10n.t(
                        'Review lowering "{container}" from `{provisioned} RU/s` toward `~{recommended} RU/s`. Verify the service minimum and workload needs first.',
                        {
                            container: escapeAdvisoryText(containerId),
                            provisioned: Math.round(provisionedRu).toLocaleString(),
                            recommended: recommendedRu.toLocaleString(),
                        },
                    )
                  : l10n.t(
                        'Review lowering provisioned RU/s to match observed demand. Validate the applicable minimum and workload needs first.',
                    ),
        thresholdReference: l10n.t('Threshold: p99 RU < `{threshold}%` and peak < `90%`', { threshold }),
        scope,
    };
}

function evaluateManualThroughput(
    input: ManualThroughputInput,
    thresholdPercent: number,
    scopeProvisionedRuTotal?: number,
): ProvisioningEvaluation {
    const history = input.hourlyHistory;
    const samples = history ? [...history.percentByHour.values()] : finiteNumbers(input.ruPercents);
    const p99 = percentile(samples, DIAGNOSTIC_POLICY.overProvisioning.percentile);
    if (p99 === undefined) {
        return { band: 'insufficient_data' };
    }
    const peak = history ? Math.max(...samples) : (input.peakPercent ?? Math.max(...samples));
    const band =
        peak >= DIAGNOSTIC_POLICY.overProvisioning.peakGuardPercent ? 'ok' : utilizationBand(p99, thresholdPercent);
    if (history) {
        const trailing = trailingThroughputHours(history);
        const recent = [...history.percentByHour]
            .filter(([hour]) => hour >= history.end - 168 * 3_600_000)
            .map(([, value]) => value);
        const review =
            trailing >= 168 &&
            trailing < 720 &&
            band !== 'ok' &&
            (percentile(recent, DIAGNOSTIC_POLICY.overProvisioning.percentile) ?? Infinity) < thresholdPercent;
        const measured = l10n.t(
            'Manual throughput of {ru} RU/s: p99 utilization {p99}%, peak {peak}%, across {hours} observed completed hours.',
            {
                ru: input.provisionedRu,
                p99: Math.round(p99 * 10) / 10,
                peak: Math.round(peak * 10) / 10,
                hours: samples.length,
            },
        );
        const observation = {
            rule: 'OverProvisioning' as const,
            scope: offerScope(input),
            description: review
                ? measured +
                  ' ' +
                  l10n.t('Usage was low in the measured week. Review whether it is typical before changing throughput.')
                : measured,
        };
        if (trailing < 720) {
            return { band, observation, insufficientHistory: true };
        }
        if (band === 'ok') {
            return { band, observation };
        }
        const advisory = evaluateOverProvisioning(
            p99,
            peak,
            thresholdPercent,
            true,
            input.provisionedRu,
            scopeProvisionedRuTotal,
            offerScope(input),
            input.containerId ?? input.databaseId,
            l10n.t('30 fully measured days'),
        );
        const target = advisory?.evidence?.recommendedRu;
        const recoverable = advisory?.evidence?.recoverableRu;
        return {
            band,
            observation,
            advisory: typeof recoverable === 'number' && recoverable > 0 ? advisory : undefined,
            recommendedRu: typeof target === 'number' ? target : input.provisionedRu,
            recoverableRu: typeof recoverable === 'number' ? recoverable : 0,
        };
    }
    if (
        samples.length < DIAGNOSTIC_POLICY.overProvisioning.minSamples ||
        !hasMinimumKnownResourceAge(input.resourceAgeDays, DIAGNOSTIC_POLICY.overProvisioning.minResourceAgeDays)
    ) {
        return { band, insufficientHistory: true };
    }
    const advisory = evaluateOverProvisioning(
        p99,
        peak,
        thresholdPercent,
        true,
        input.provisionedRu,
        scopeProvisionedRuTotal,
        offerScope(input),
        input.containerId ?? input.databaseId,
        l10n.t('30 days'),
    );
    const recommendedRu = advisory?.evidence?.recommendedRu;
    return {
        band,
        recommendedRu: typeof recommendedRu === 'number' ? recommendedRu : input.provisionedRu,
        recoverableRu: typeof advisory?.evidence?.recoverableRu === 'number' ? advisory.evidence.recoverableRu : 0,
        advisory,
    };
}

export class OverProvisioningDetector extends Detector {
    readonly rule = 'OverProvisioning' as const;
    protected readonly notApplicableRootCauses = ['not_applicable'];
    evaluate = evaluateOverProvisioning;
    evaluateResult = evaluateManualThroughput;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        const { inputs, thresholds } = ctx;
        if (inputs.manualThroughput !== undefined) {
            return inputs.manualThroughput.map((input) =>
                this.evaluateResult(input, thresholds.overProvisioningBandPercent, inputs.scopeProvisionedRuTotal),
            );
        }
        const advisory = this.evaluate(
            percentile(inputs.weeklyRuPercents, DIAGNOSTIC_POLICY.overProvisioning.percentile),
            inputs.weeklyPeakPercent ??
                (inputs.weeklyRuPercents.length > 0 ? Math.max(...inputs.weeklyRuPercents) : undefined),
            thresholds.overProvisioningBandPercent,
            inputs.hasManualThroughput,
            inputs.manualProvisionedRuTotal,
        );
        return [
            {
                advisory,
                rootCause: !inputs.hasManualThroughput
                    ? 'not_applicable'
                    : inputs.weeklyRuPercents.length === 0
                      ? 'insufficient_data'
                      : 'evaluated',
            },
        ];
    }
}

export const overProvisioningDetector = new OverProvisioningDetector();
