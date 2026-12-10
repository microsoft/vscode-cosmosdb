/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { classifyPaidContinuousBackup } from '../core/helpers';
import { type AccountConfigInput, type AdvisoryEvaluation } from '../core/types';

export class PaidContinuousBackupDetector extends Detector {
    readonly rule = 'PaidContinuousBackup' as const;
    protected readonly notApplicableRootCauses = ['periodic_backup', 'uncharged_7day_backup'];

    evaluateResult = (config: AccountConfigInput): AdvisoryEvaluation<'PaidContinuousBackup'> => {
        const classification = classifyPaidContinuousBackup(config);
        if (classification.rootCause !== 'nonprod_paid_continuous_backup') {
            return { rootCause: classification.rootCause };
        }
        return {
            rootCause: 'nonprod_paid_continuous_backup',
            observation: {
                rule: this.rule,
                description: l10n.t(
                    'Paid continuous backup on an inferred non-production account. Confirm recovery requirements with the owner. Review Continuous7Days only if seven days of restore history are sufficient. Older restore points would be lost and restores remain separately chargeable. Do not switch to periodic backup based on this observation.',
                ),
            },
        };
    };

    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return ctx.inputs.accountConfig ? [this.evaluateResult(ctx.inputs.accountConfig)] : [];
    }
}

export const paidContinuousBackupDetector = new PaidContinuousBackupDetector();
