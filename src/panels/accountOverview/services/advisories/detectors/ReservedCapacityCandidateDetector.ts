/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { type AdvisoryEvaluation } from '../core/types';

export class ReservedCapacityCandidateDetector extends Detector {
    readonly rule = 'ReservedCapacityCandidate' as const;
    protected readonly notApplicableRootCauses = ['serverless'];

    evaluateResult = (
        provisionedRu: number | undefined,
        isServerless: boolean | undefined,
    ): AdvisoryEvaluation<'ReservedCapacityCandidate'> => {
        if (isServerless === true) {
            return { rootCause: 'serverless' };
        }
        if (
            isServerless !== false ||
            provisionedRu === undefined ||
            !Number.isFinite(provisionedRu) ||
            provisionedRu < 0
        ) {
            return { rootCause: 'unknown' };
        }
        return {
            rootCause: 'reservation_review',
            observation: {
                rule: this.rule,
                description:
                    l10n.t(
                        'Configured offers total {ru} RU/s across manual allocations and autoscale maxima. This is not a measured billable baseline.',
                        { ru: provisionedRu.toLocaleString() },
                    ) +
                    ' ' +
                    l10n.t(
                        'Review eligible usage, existing reservation coverage, and future demand in Cost Management before considering a commitment.',
                    ),
            },
        };
    };

    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return [this.evaluateResult(ctx.inputs.scopeProvisionedRuTotal, ctx.inputs.accountConfig?.isServerless)];
    }
}

export const reservedCapacityCandidateDetector = new ReservedCapacityCandidateDetector();
