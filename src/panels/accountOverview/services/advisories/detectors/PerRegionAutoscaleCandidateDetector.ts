/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { classifyPerRegionAutoscale } from '../core/helpers';
import { type AccountConfigInput, type AdvisoryEvaluation, type DerivedAdvisory } from '../core/types';

export class PerRegionAutoscaleCandidateDetector extends Detector {
    readonly rule = 'PerRegionAutoscaleCandidate' as const;
    protected readonly notApplicableRootCauses = ['serverless', 'no_autoscale_offers', 'already_enabled'];

    evaluateResult = (
        config: AccountConfigInput,
        hasVerifiedAutoscaleOffer?: boolean,
    ): AdvisoryEvaluation<'PerRegionAutoscaleCandidate'> => {
        const classification = classifyPerRegionAutoscale(config, hasVerifiedAutoscaleOffer);
        if (classification.rootCause !== 'prpa_candidate') {
            return { rootCause: classification.rootCause };
        }
        const advisory: DerivedAdvisory = {
            id: this.rule,
            rule: this.rule,
            severity: 'High',
            title: l10n.t('Review per-region and per-partition autoscale'),
            rationale: l10n.t(
                'At least one provisioned offer uses autoscale, but dynamic scaling by region and partition is disabled on this account.',
            ),
            suggestedAction: l10n.t(
                'Review the account’s eligibility and enable dynamic scaling so each region and physical partition can scale independently. This does not fix a skewed logical key or guarantee savings.',
            ),
            thresholdReference: l10n.t(
                'Threshold: at least `1 verified autoscale offer` and dynamic scaling explicitly disabled',
            ),
            evidence: { regionCount: config.regionCount, perRegionPerPartitionAutoscaleEnabled: false },
            actionEligibility: 'requiresValidation',
            agentKitRule: null,
        };
        return { rootCause: 'prpa_candidate', advisory };
    };

    evaluate = (config: AccountConfigInput, hasVerifiedAutoscaleOffer?: boolean) =>
        this.evaluateResult(config, hasVerifiedAutoscaleOffer).advisory;

    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return ctx.inputs.accountConfig
            ? [this.evaluateResult(ctx.inputs.accountConfig, ctx.inputs.hasVerifiedAutoscaleOffer)]
            : [];
    }
}

export const perRegionAutoscaleCandidateDetector = new PerRegionAutoscaleCandidateDetector();
