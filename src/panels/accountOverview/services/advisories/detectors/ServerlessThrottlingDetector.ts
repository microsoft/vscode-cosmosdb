/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { containerKey } from '../../shared';
import { DAY, HOUR } from '../../units';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { clampRationale } from '../core/helpers';
import { formatIncompleteThrottleHour, formatUtcRequestHour, summarizeRequestStatuses } from '../core/requestMetrics';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import {
    type AdvisoryEvaluation,
    type DerivedAdvisory,
    type DerivedAdvisorySeverity,
    type ServerlessThrottlingInput,
} from '../core/types';

const SERVERLESS_RU_PER_PARTITION = 5_000;

function hourlyIncidents(
    input: Extract<ServerlessThrottlingInput, { hours: unknown }>,
): AdvisoryEvaluation<'ServerlessThrottling'>[] {
    const policy = DIAGNOSTIC_POLICY.serverlessThrottling;
    const scope = containerKey(input.databaseId, input.containerId);
    const end = Math.floor(input.observationEnd / HOUR) * HOUR;
    const hours = input.hours
        .map(({ hourStart, counts, incomplete }) => {
            const { totalRequests, totalThrottled } = summarizeRequestStatuses(counts);
            const rate = totalRequests > 0 ? (100 * totalThrottled) / totalRequests : 0;
            const verified = !incomplete && Number.isSafeInteger(totalRequests);
            const material =
                verified &&
                hourStart < end &&
                totalRequests >= policy.minRequests &&
                rate >= policy.throttleRatePercent;
            return { hourStart, totalRequests, totalThrottled, rate, verified, material };
        })
        .sort((a, b) => a.hourStart - b.hourStart);
    const material = hours.filter((hour) => hour.material);
    const review =
        material.some((hour, i) => hour.hourStart - (material[i - 1]?.hourStart ?? NaN) === HOUR) ||
        new Set(material.map(({ hourStart }) => Math.floor(hourStart / DAY))).size >= 3;
    const worst = material.reduce<(typeof material)[number] | undefined>(
        (best, hour) =>
            !best || hour.rate > best.rate || (hour.rate === best.rate && hour.totalThrottled > best.totalThrottled)
                ? hour
                : best,
        undefined,
    );
    if (!hours.length) {
        return [{ rootCause: 'insufficient_data' }];
    }
    return hours.map((hour) => {
        if (hour.totalThrottled === 0) {
            return { rootCause: hour.verified && hour.totalRequests > 0 ? 'not_throttling' : 'insufficient_data' };
        }
        if (!hour.verified) {
            return {
                rootCause: 'insufficient_data',
                observation: {
                    rule: 'ServerlessThrottling',
                    scope,
                    intervalStart: hour.hourStart,
                    description: formatIncompleteThrottleHour(hour.hourStart, hour.totalThrottled),
                },
            };
        }
        const description =
            l10n.t(
                '{hour} UTC: {throttled} HTTP 429 responses out of {total} attempts ({rate}%). These are server responses, not application failures.',
                {
                    hour: formatUtcRequestHour(hour.hourStart),
                    throttled: hour.totalThrottled,
                    total: hour.totalRequests,
                    rate: hour.rate.toFixed(2),
                },
            ) + (hour.hourStart >= end ? ' ' + l10n.t('This hour is still in progress.') : '');
        return {
            rootCause: 'serverless_throttling',
            observations: { throttleRatePercent: hour.rate },
            observation: { rule: 'ServerlessThrottling', scope, intervalStart: hour.hourStart, description },
            advisory:
                hour === worst
                    ? {
                          id: `ServerlessThrottling:${scope}`,
                          rule: 'ServerlessThrottling',
                          scope,
                          severity:
                              hour.rate >= policy.highThrottleRatePercent
                                  ? 'High'
                                  : hour.rate >= policy.mediumThrottleRatePercent
                                    ? 'Medium'
                                    : 'Low',
                          title: l10n.t('Serverless throttling incident'),
                          rationale: description,
                          suggestedAction:
                              l10n.t(
                                  'Investigate the affected hour using SDK diagnostics, request bursts, and partition distribution. Serverless has no provisioned RU/s setting to raise.',
                              ) +
                              (review
                                  ? ' ' +
                                    l10n.t(
                                        'If this traffic is representative, review account-level capacity options and current migration eligibility before choosing provisioned throughput.',
                                    )
                                  : ''),
                          thresholdReference: l10n.t(
                              'Completed UTC hour with at least 1,000 attempts: Low at 1%, Medium at 5%, High at 20% HTTP 429 responses',
                          ),
                          evidence: {
                              hourStart: hour.hourStart,
                              throttledRequests: hour.totalThrottled,
                              totalRequests: hour.totalRequests,
                              throttleRatePercent: hour.rate,
                              capacityReview: review,
                          },
                          agentKitRule: review ? 'throughput-serverless' : null,
                      }
                    : undefined,
        };
    });
}

function evaluateServerlessThrottling(input: ServerlessThrottlingInput): AdvisoryEvaluation<'ServerlessThrottling'> {
    if ('hours' in input) {
        const incidents = hourlyIncidents(input);
        return (
            incidents.find((result) => result.advisory) ??
            incidents.find((result) => result.observation) ??
            incidents[0]
        );
    }
    if (input.totalRequests < DIAGNOSTIC_POLICY.serverlessThrottling.minRequests) {
        return { rootCause: 'insufficient_data' };
    }
    if (input.throttleRatePercent < DIAGNOSTIC_POLICY.serverlessThrottling.throttleRatePercent) {
        return { rootCause: 'not_throttling' };
    }
    const scope = containerKey(input.databaseId, input.containerId);
    const severity: DerivedAdvisorySeverity =
        input.throttleRatePercent >= DIAGNOSTIC_POLICY.serverlessThrottling.highThrottleRatePercent
            ? 'High'
            : input.throttleRatePercent >= DIAGNOSTIC_POLICY.serverlessThrottling.mediumThrottleRatePercent
              ? 'Medium'
              : 'Low';
    const rate = Math.round(input.throttleRatePercent * 10) / 10;
    const advisory: DerivedAdvisory = {
        id: `ServerlessThrottling:${scope}`,
        rule: 'ServerlessThrottling',
        severity,
        title: l10n.t('Serverless container is throttling in {container}', { container: input.containerId }),
        rationale: clampRationale(
            l10n.t(
                '"{container}" throttled `{rate}%` of requests over the last `7 days`. Serverless has no throughput knob.',
                { container: escapeAdvisoryText(input.containerId), rate },
            ) +
                ' ' +
                l10n.t(
                    'Bursts can still exceed the per-partition `{limit} RU/s` ceiling even when the average looks lower.',
                    { limit: SERVERLESS_RU_PER_PARTITION.toLocaleString() },
                ),
        ),
        suggestedAction:
            l10n.t(
                'Evaluate migrating "{container}" to provisioned throughput (manual or autoscale) for higher, predictable capacity.',
                { container: escapeAdvisoryText(input.containerId) },
            ) +
            ' ' +
            l10n.t(
                'Better partition-key distribution can help a multi-partition serverless container, but provisioned throughput is the reliable fix.',
            ),
        thresholdReference: l10n.t('Threshold: 429 rate ≥ `{rate}%` over at least `{requests} requests`', {
            rate: DIAGNOSTIC_POLICY.serverlessThrottling.throttleRatePercent,
            requests: DIAGNOSTIC_POLICY.serverlessThrottling.minRequests.toLocaleString(),
        }),
        scope,
    };
    return {
        rootCause: 'serverless_throttling',
        advisory,
        observations: { throttleRatePercent: input.throttleRatePercent },
    };
}

export class ServerlessThrottlingDetector extends Detector {
    readonly rule = 'ServerlessThrottling' as const;
    evaluateResult = evaluateServerlessThrottling;
    evaluate = (...args: Parameters<typeof evaluateServerlessThrottling>) =>
        evaluateServerlessThrottling(...args).advisory;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return (ctx.inputs.serverlessThrottling ?? []).flatMap((input) =>
            'hours' in input ? hourlyIncidents(input) : [this.evaluateResult(input)],
        );
    }
}

export const serverlessThrottlingDetector = new ServerlessThrottlingDetector();
