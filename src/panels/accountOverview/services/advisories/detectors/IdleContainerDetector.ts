/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { type ThroughputMode } from '../../inventory';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { capacityMaterialitySeverity, clampRationale, offerScope } from '../core/helpers';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import { type AdvisoryEvaluation, type DerivedAdvisory, type IdleContainerInput } from '../core/types';

// DX-004/011: autoscale bills between 10% and 100% of the configured max (`0.1*Tmax ≤ T ≤ Tmax`), so an idle
// or over-sized autoscale container only recovers its idle floor, never the full max:
// https://learn.microsoft.com/azure/cosmos-db/provision-throughput-autoscale#how-autoscale-throughput-works
const AUTOSCALE_IDLE_FRACTION = 0.1;

/** Manual (non-autoscale, non-serverless) throughput modes that the over-provisioning/autoscale rules key on. */
const MANUAL_THROUGHPUT_MODES: ReadonlySet<ThroughputMode> = new Set<ThroughputMode>(['dedicated', 'shared']);

/** DX-004: only a complete month of measured zero consumption on the offer supports retirement advice. */
function evaluateIdleContainer(
    input: IdleContainerInput,
    scopeProvisionedRu?: number,
): AdvisoryEvaluation<'IdleContainer'> {
    const isAutoscale = input.throughputMode === 'autoscale';
    const isManual = MANUAL_THROUGHPUT_MODES.has(input.throughputMode);
    // Only manual/autoscale containers have a provisioned offer to recover; serverless has none.
    if (
        (!isAutoscale && !isManual) ||
        input.provisionedRu === undefined ||
        !Number.isFinite(input.provisionedRu) ||
        input.provisionedRu <= 0
    ) {
        return { rootCause: 'insufficient_data' };
    }
    if (input.peakRuPerBucket === undefined || !Number.isFinite(input.peakRuPerBucket) || input.peakRuPerBucket < 0) {
        return { rootCause: 'insufficient_data', abstentionReason: 'no_data' };
    }
    if (input.peakRuPerBucket > 0) {
        return { rootCause: 'active' };
    }
    const scope = offerScope(input);
    const abstentionReason =
        input.resourceAgeDays === undefined || !Number.isFinite(input.resourceAgeDays)
            ? 'resource_age_unknown'
            : input.resourceAgeDays < DIAGNOSTIC_POLICY.idle.minResourceAgeDays
              ? 'too_new'
              : !input.completeZeroWindow
                ? 'incomplete_idle_window'
                : undefined;
    if (abstentionReason) {
        return {
            rootCause: 'insufficient_data',
            abstentionReason,
            observation: {
                rule: 'IdleContainer',
                scope,
                description: l10n.t(
                    'No RU consumption was measured in the available readings. Retirement advice requires 30 consecutive days of verified zero usage.',
                ),
            },
        };
    }
    const recoverableRu = isAutoscale ? AUTOSCALE_IDLE_FRACTION * input.provisionedRu : input.provisionedRu;
    const severity = capacityMaterialitySeverity(recoverableRu, scopeProvisionedRu);
    const recoverable = Math.round(recoverableRu);
    const provisioned = Math.round(input.provisionedRu);
    const rationale =
        l10n.t('Offer "{container}" consumed `0 RU` in every completed five-minute interval over `30 days`.', {
            container: escapeAdvisoryText(input.containerId ?? input.databaseId),
        }) +
        ' ' +
        (isAutoscale
            ? l10n.t(
                  'Retiring it recovers the autoscale idle floor (`~{recoverable} RU/s` of its `{provisioned} RU/s` max).',
                  {
                      recoverable,
                      provisioned,
                  },
              )
            : l10n.t('Its full `{recoverable} RU/s` provisioned capacity is recoverable.', { recoverable }));
    const advisory: DerivedAdvisory = {
        id: `IdleContainer:${scope}`,
        rule: 'IdleContainer',
        severity,
        title: l10n.t('Provisioned offer looks idle'),
        evidence: {
            provisionedRu: input.provisionedRu,
            recoverableRu,
            peakRuPerBucket: input.peakRuPerBucket,
            throughputMode: isAutoscale ? 'autoscale' : 'manual',
        },
        rationale: clampRationale(rationale),
        suggestedAction:
            input.containerId === undefined
                ? l10n.t(
                      'Review the shared database offer and all its member workloads before decommissioning or changing capacity. An idle member alone does not make the shared offer recoverable.',
                  )
                : l10n.t(
                      'Review "{container}" for decommission, a TTL policy, or archival; confirm it is genuinely unused before removing it.',
                      { container: escapeAdvisoryText(input.containerId ?? input.databaseId) },
                  ),
        thresholdReference: l10n.t('Threshold: `0 RU` per completed five-minute interval over `30 consecutive days`'),
        scope,
    };
    return { rootCause: 'idle', advisory, observations: { recoverableRu } };
}

export class IdleContainerDetector extends Detector {
    readonly rule = 'IdleContainer' as const;
    protected readonly notApplicableRootCauses = ['not_applicable'];
    readonly supersedes = [
        'OverProvisioning',
        'AutoscaleMaxOverProvisioned',
        'AutoscaleCandidate',
        'AutoscaleToManualCandidate',
    ] as const;
    appliesTo(mode: ThroughputMode): boolean {
        return mode === 'autoscale' || MANUAL_THROUGHPUT_MODES.has(mode);
    }
    evaluateResult = evaluateIdleContainer;
    evaluate = (...args: Parameters<typeof evaluateIdleContainer>) => evaluateIdleContainer(...args).advisory;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return (ctx.inputs.idleContainers ?? []).map((idle) =>
            this.appliesTo(idle.throughputMode)
                ? this.evaluateResult(idle, ctx.inputs.scopeProvisionedRuTotal)
                : { rootCause: 'not_applicable' },
        );
    }
}

export const idleContainerDetector = new IdleContainerDetector();
