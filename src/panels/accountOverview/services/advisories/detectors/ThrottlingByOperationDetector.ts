/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { Detector, type DetectorContext } from '../core/Detector';
import { formatIncompleteThrottleHour, formatUtcRequestHour, summarizeRequestStatuses } from '../core/requestMetrics';
import { type AccountRequestMetricsInput, type AdvisoryEvaluation, type RequestCountHour } from '../core/types';

type OperationEvaluation = AdvisoryEvaluation<'ThrottlingByOperation'>;

export class ThrottlingByOperationDetector extends Detector {
    readonly rule = 'ThrottlingByOperation' as const;

    evaluateResult(input: AccountRequestMetricsInput, hourStart: number): OperationEvaluation {
        const { totalRequests, totalThrottled } = summarizeRequestStatuses(input.statusCounts);
        if (input.incomplete || !Number.isSafeInteger(totalRequests)) {
            return {
                rootCause: 'insufficient_data',
                abstentionReason: 'unverified_request_total',
                ...(totalThrottled > 0 && {
                    observation: {
                        rule: this.rule,
                        intervalStart: hourStart,
                        description: formatIncompleteThrottleHour(hourStart, totalThrottled),
                    },
                }),
            };
        }
        if (!Number.isSafeInteger(totalRequests) || totalRequests <= 0) {
            return { rootCause: 'too_few_requests' };
        }
        if (totalThrottled === 0) {
            return { rootCause: 'not_throttling' };
        }
        const rate = (100 * totalThrottled) / totalRequests;
        const operations = Object.entries(input.throttledOperationCounts ?? {})
            .filter(([operation, count]) => operation.trim().length > 0 && Number.isSafeInteger(count) && count > 0)
            .sort(([opA, countA], [opB, countB]) => countB - countA || opA.localeCompare(opB));
        const attributedThrottled = operations.reduce((sum, [, count]) => sum + count, 0);
        const shares =
            attributedThrottled === totalThrottled
                ? operations.map(([operation, count]) => ({
                      operation,
                      count,
                      percent: (100 * count) / totalThrottled,
                  }))
                : undefined;
        const observations = {
            totalRequests,
            totalThrottled,
            throttleRatePercent: rate,
            ...(shares && { operationShares: shares }),
        };
        const summary = l10n.t(
            'Hour starting {hour} UTC: {throttled} of {total} attempts returned HTTP 429 ({rate}).',
            {
                hour: formatUtcRequestHour(hourStart),
                throttled: totalThrottled,
                total: totalRequests,
                rate: (rate / 100).toLocaleString(undefined, { style: 'percent', maximumSignificantDigits: 3 }),
            },
        );
        const detail = shares
            ? l10n.t('Share of HTTP 429 responses by recipient operation: {shares}. This does not identify a cause.', {
                  shares: shares
                      .map(({ operation, count, percent }) =>
                          l10n.t('{operation}: {count} ({share} of 429s)', {
                              operation,
                              count,
                              share: (percent / 100).toLocaleString(undefined, {
                                  style: 'percent',
                                  maximumSignificantDigits: 3,
                              }),
                          }),
                      )
                      .join('; '),
              })
            : l10n.t('Operation attribution is unavailable for this hour.');
        const observation = {
            rule: this.rule,
            intervalStart: hourStart,
            description: `${summary} ${detail}`,
            throttling: observations,
        };
        if (shares) {
            return { rootCause: 'decomposed', observations, observation };
        }
        const abstentionReason =
            attributedThrottled === 0
                ? 'no_operation_breakdown'
                : attributedThrottled < totalThrottled
                  ? 'partial_operation_breakdown'
                  : 'inconsistent_operation_breakdown';
        return { rootCause: 'insufficient_data', observations, observation, abstentionReason, attributedThrottled };
    }

    evaluateHours(
        hours: readonly RequestCountHour[],
        operationHours: readonly RequestCountHour[] = [],
    ): OperationEvaluation[] {
        const operations = new Map(
            operationHours.filter(({ incomplete }) => !incomplete).map(({ hourStart, counts }) => [hourStart, counts]),
        );
        return hours
            .map(({ hourStart, counts, incomplete }) =>
                this.evaluateResult(
                    { statusCounts: counts, incomplete, throttledOperationCounts: operations.get(hourStart) },
                    hourStart,
                ),
            )
            .sort((a, b) => (b.observations?.totalThrottled ?? 0) - (a.observations?.totalThrottled ?? 0));
    }

    protected evaluateInputs(ctx: DetectorContext): OperationEvaluation[] {
        return this.evaluateHours(ctx.inputs.accountResponseHours ?? [], ctx.inputs.accountThrottledOperationHours);
    }
}

export const throttlingByOperationDetector = new ThrottlingByOperationDetector();
