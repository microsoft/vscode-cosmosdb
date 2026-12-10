/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Detector, type DetectorContext } from '../core/Detector';
import { formatUtcRequestHour, summarizeRequestStatuses } from '../core/requestMetrics';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import {
    type AccountRequestMetricsInput,
    type DerivedAdvisory,
    type RequestCountHour,
    type RequestErrorEvaluation,
} from '../core/types';

export class NonThrottlingErrorsDetector extends Detector {
    readonly rule = 'NonThrottlingErrors' as const;

    evaluateResult(input: AccountRequestMetricsInput, hourStart?: number): RequestErrorEvaluation {
        const { totalRequests, errors } = summarizeRequestStatuses(input.statusCounts);
        const hour = hourStart === undefined ? undefined : formatUtcRequestHour(hourStart);
        if (input.incomplete || !Number.isSafeInteger(totalRequests)) {
            const statuses = [...errors]
                .sort(([a], [b]) => a - b)
                .map(([code, count]) => l10n.t('HTTP {code}: {count}', { code, count }));
            return {
                rootCause: 'insufficient_data',
                errorRatePercent: undefined,
                ...(hour &&
                    statuses.length > 0 && {
                        observation: {
                            rule: this.rule,
                            intervalStart: hourStart,
                            description: l10n.t(
                                'Observed server responses for the hour starting {hour} UTC: {statuses}. The total number of attempts is not verified.',
                                { hour, statuses: statuses.join('; ') },
                            ),
                        },
                    }),
            };
        }
        const policy = DIAGNOSTIC_POLICY.nonThrottlingErrors;
        const serviceStatuses = [...errors].filter(([code]) => code >= 500 && code < 600);
        const serviceErrors = serviceStatuses.reduce((sum, [, count]) => sum + count, 0);
        const rate = totalRequests > 0 ? (100 * serviceErrors) / totalRequests : 0;
        const observed: Pick<RequestErrorEvaluation, 'errorRatePercent' | 'observation'> = { errorRatePercent: rate };
        if (errors.size > 0 && Number.isFinite(totalRequests) && hour) {
            const statuses = [...errors]
                .sort(([a], [b]) => a - b)
                .map(([code, count]) =>
                    l10n.t('HTTP {code}: {count} ({rate}%)', {
                        code,
                        count,
                        rate: ((100 * count) / totalRequests).toFixed(2),
                    }),
                );
            observed.observation = {
                rule: this.rule,
                intervalStart: hourStart,
                description: l10n.t(
                    'Server responses for the hour starting {hour} UTC, from {total} attempts: {statuses}. These counts do not measure failed user requests.',
                    { hour, total: totalRequests, statuses: statuses.join('; ') },
                ),
            };
        }
        if (!Number.isFinite(totalRequests) || totalRequests < DIAGNOSTIC_POLICY.accountRequests.minRequests) {
            return { ...observed, rootCause: 'too_few_requests' };
        }
        if (rate < policy.ratePercent) {
            return { ...observed, rootCause: 'clean' };
        }
        serviceStatuses.sort(([a, aCount], [b, bCount]) => bCount - aCount || a - b);
        const [status] = serviceStatuses[0];
        const advisory: DerivedAdvisory = {
            id: this.rule,
            rule: this.rule,
            severity: rate >= policy.highPercent ? 'High' : rate >= policy.mediumPercent ? 'Medium' : 'Low',
            title: l10n.t('Service error responses'),
            rationale: l10n.t(
                '`{rate}%` of `{total} requests` returned HTTP 5xx in the worst affected completed hour. These are server responses, not necessarily failed user requests.',
                { rate: rate.toFixed(2), total: totalRequests },
            ),
            suggestedAction: l10n.t(
                'Check service health and SDK diagnostics for the affected hour. Status counts alone do not identify a cause, application, operation, or item.',
            ),
            thresholdReference: l10n.t(
                'Threshold per completed UTC hour: ≥`1,000 requests` and ≥`1%` HTTP 5xx; Medium ≥`5%`, High ≥`10%`',
            ),
            evidence: {
                hourStart: hourStart ?? null,
                totalRequests,
                serviceErrors,
                errorRatePercent: rate,
                dominantStatus: status,
            },
            agentKitRule: null,
        };
        return { ...observed, rootCause: 'has_errors', dominantStatus: status, advisory };
    }

    evaluate(input: AccountRequestMetricsInput): DerivedAdvisory | undefined {
        return this.evaluateResult(input).advisory;
    }

    evaluateHours(hours: readonly RequestCountHour[]): RequestErrorEvaluation[] {
        const evaluations = hours.map(({ hourStart, counts, incomplete }) =>
            this.evaluateResult({ statusCounts: counts, incomplete }, hourStart),
        );
        const worst = evaluations.reduce<RequestErrorEvaluation | undefined>(
            (best, row) =>
                row.advisory &&
                row.errorRatePercent !== undefined &&
                (best?.errorRatePercent === undefined || row.errorRatePercent > best.errorRatePercent)
                    ? row
                    : best,
            undefined,
        );
        return evaluations.map((row) => (row.advisory && row !== worst ? { ...row, advisory: undefined } : row));
    }

    protected evaluateInputs(ctx: DetectorContext): RequestErrorEvaluation[] {
        return this.evaluateHours(ctx.inputs.accountResponseHours ?? []);
    }
}

export const nonThrottlingErrorsDetector = new NonThrottlingErrorsDetector();
