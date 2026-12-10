/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { HOUR } from '../../units';
import { type DetectorEvaluation } from './Detector';
import { offerScope } from './helpers';
import { formatIncompleteThrottleHour, formatUtcRequestHour, summarizeRequestStatuses } from './requestMetrics';
import { DIAGNOSTIC_POLICY } from './thresholds';
import { type PartitionSaturationInput } from './types';

type HourlyInput = PartitionSaturationInput & {
    hourlyPressure: NonNullable<PartitionSaturationInput['hourlyPressure']>;
};
type Cutoffs = { hot: number; cool: number; throttled: number };

function requestImpact(input: HourlyInput) {
    return new Map(
        input.hourlyPressure.requests.flatMap(({ hourStart, counts, incomplete }) => {
            const { totalRequests, totalThrottled } = summarizeRequestStatuses(counts);
            return !incomplete && totalRequests && Number.isSafeInteger(totalRequests)
                ? [
                      [
                          hourStart,
                          {
                              totalRequests,
                              throttledRequests: totalThrottled,
                              throttleRatePercent: (100 * totalThrottled) / totalRequests,
                          },
                      ] as const,
                  ]
                : [];
        }),
    );
}

function completeHour(time: number, input: HourlyInput) {
    return (
        time % HOUR === 0 &&
        time >= (input.regionalEvidence?.firstFullHour ?? -Infinity) &&
        time + HOUR <= input.hourlyPressure.now
    );
}

function materialImpact(impact: ReturnType<typeof requestImpact>, time: number, cutoffs: Cutoffs) {
    const value = impact.get(time);
    return (
        value !== undefined &&
        value.totalRequests >= DIAGNOSTIC_POLICY.underProvisioning.minRequests &&
        value.throttleRatePercent >= cutoffs.throttled
    );
}

export function evaluateHourlyCapacity(input: HourlyInput, cutoffs: Cutoffs): DetectorEvaluation {
    const rule = 'SustainedThrottlingInRegion';
    const scope = offerScope(input);
    const impact = requestImpact(input);
    const regions = input.regionalEvidence?.regions ?? [];
    const qualifies = [...impact.keys()].filter(
        (time) =>
            completeHour(time, input) &&
            materialImpact(impact, time, cutoffs) &&
            regions.length > 0 &&
            regions.every(({ histories, splitUnambiguous, expectedByHour }) => {
                const readings = [...histories.values()].flatMap((series) => {
                    const value = series.get(time);
                    return value === undefined ? [] : [value];
                });
                return (
                    splitUnambiguous &&
                    readings.length > 0 &&
                    expectedByHour?.get(time) === readings.length &&
                    Math.max(...readings) >= cutoffs.hot &&
                    Math.min(...readings) >= cutoffs.cool
                );
            }),
    );
    const eligible = new Set(qualifies);
    const witnesses = qualifies
        .flatMap((time) =>
            eligible.has(time - HOUR)
                ? [
                      {
                          time,
                          rate: Math.min(
                              impact.get(time)!.throttleRatePercent,
                              impact.get(time - HOUR)!.throttleRatePercent,
                          ),
                      },
                  ]
                : [],
        )
        .sort((a, b) => b.rate - a.rate || b.time - a.time);
    const witness = witnesses[0];
    if (!witness) {
        const observed = [...impact].filter(([, value]) => value.throttledRequests > 0).sort(([a], [b]) => b - a)[0];
        if (!observed) {
            const partial = input.hourlyPressure.requests
                .filter(({ incomplete }) => incomplete)
                .map(({ hourStart, counts }) => ({ hourStart, count: counts['429'] ?? 0 }))
                .filter(({ count }) => count > 0)
                .sort((a, b) => b.hourStart - a.hourStart)[0];
            if (partial) {
                return {
                    rootCause: 'throttling_without_confirmed_broad_saturation',
                    observation: {
                        rule,
                        scope,
                        intervalStart: partial.hourStart,
                        description: formatIncompleteThrottleHour(partial.hourStart, partial.count),
                    },
                };
            }
            return { rootCause: impact.size ? 'not_throttling' : 'insufficient_data' };
        }
        return {
            rootCause: 'throttling_without_confirmed_broad_saturation',
            capacityThrottling: {
                scope,
                ...observed[1],
                explanation: l10n.t(
                    'Observed at {hour} UTC. Increasing throughput requires broad saturation in all configured regions during two consecutive completed hours.',
                    {
                        hour: formatUtcRequestHour(observed[0]),
                    },
                ),
            },
        };
    }
    const { highThrottleRatePercent, mediumThrottleRatePercent } = DIAGNOSTIC_POLICY.underProvisioning;
    const [first, second] = [impact.get(witness.time - HOUR)!, impact.get(witness.time)!];
    return {
        rootCause: 'global_under_provisioning',
        advisory: {
            id: `${rule}:${scope}`,
            rule,
            scope,
            severity:
                witness.rate >= highThrottleRatePercent
                    ? 'High'
                    : witness.rate >= mediumThrottleRatePercent
                      ? 'Medium'
                      : 'Low',
            title: l10n.t('Sustained throttling in {container}', { container: input.containerId ?? input.databaseId }),
            rationale: l10n.t(
                'All configured regions showed broad saturation in two consecutive completed hours. From {hour} UTC, HTTP 429 responses were {first} of {totalFirst} ({rateFirst}%) and {second} of {totalSecond} ({rateSecond}%).',
                {
                    hour: formatUtcRequestHour(witness.time - HOUR),
                    first: first.throttledRequests,
                    totalFirst: first.totalRequests,
                    rateFirst: Number(first.throttleRatePercent.toFixed(2)),
                    second: second.throttledRequests,
                    totalSecond: second.totalRequests,
                    rateSecond: Number(second.throttleRatePercent.toFixed(2)),
                },
            ),
            suggestedAction:
                input.throughputMode === 'autoscale'
                    ? l10n.t(
                          'Consider raising the autoscale maximum if the pressure is representative. Verify workload and regional impact first.',
                      )
                    : l10n.t(
                          'Consider increasing provisioned throughput if the pressure is representative. Verify workload and regional impact first.',
                      ),
            thresholdReference: l10n.t(
                'Threshold: two adjacent completed hours, each with at least 1,000 requests, {rate}% HTTP 429s and verified regional partition maxima of at least {hot}% and minima of at least {cool}%.',
                {
                    rate: cutoffs.throttled,
                    hot: cutoffs.hot,
                    cool: cutoffs.cool,
                },
            ),
            evidence: { intervalStart: witness.time - HOUR, lowerHourly429Percent: witness.rate },
            actionEligibility: 'requiresValidation',
        },
    };
}

function hourlySkew(input: HourlyInput, cutoffs: Cutoffs) {
    const observations: { region: string; time: number; id: string; peak: number; coolest: number }[] = [];
    for (const { region, histories } of input.regionalEvidence?.regions ?? []) {
        const coolestByHour = new Map<number, number>();
        for (const series of histories.values()) {
            for (const [time, value] of series) {
                if (time % HOUR === 0 && time <= input.hourlyPressure.now && value < cutoffs.cool) {
                    coolestByHour.set(time, Math.min(value, coolestByHour.get(time) ?? Infinity));
                }
            }
        }
        for (const [id, series] of histories) {
            for (const [time, peak] of series) {
                const coolest = coolestByHour.get(time);
                if (peak >= cutoffs.hot && coolest !== undefined) {
                    observations.push({ region, time, id, peak, coolest });
                }
            }
        }
    }
    return observations.sort((a, b) => b.time - a.time);
}

export function evaluateHourlySkew(input: HourlyInput, cutoffs: Cutoffs): DetectorEvaluation {
    const rule = 'HotPartitionRisk';
    const scope = offerScope(input);
    const observations = hourlySkew(input, cutoffs);
    if (!observations.length) {
        const regions = input.regionalEvidence?.regions ?? [];
        if (regions.length && regions.every(({ issues, expected }) => issues.length === 0 && expected !== undefined)) {
            return { rootCause: regions.every(({ expected }) => expected === 1) ? 'single_partition' : 'no_skew' };
        }
        return { rootCause: 'insufficient_data' };
    }
    const impact = requestImpact(input);
    const key = (region: string, id: string, time: number) => JSON.stringify([region, id, time]);
    const completed = new Set(
        observations
            .filter(({ time }) => completeHour(time, input))
            .map(({ region, id, time }) => key(region, id, time)),
    );
    const recurring = observations.filter(
        ({ time, region, id }) => completeHour(time, input) && completed.has(key(region, id, time - HOUR)),
    );
    const material = recurring.find(
        ({ time }) => materialImpact(impact, time, cutoffs) && materialImpact(impact, time - HOUR, cutoffs),
    );
    const witness = material ?? recurring[0];
    const sample = witness ?? observations[0];
    const limits = l10n.t(
        'These metrics cannot identify a logical partition key or tell which partition returned a 429.',
    );
    const contrast = l10n.t(
        'Physical partition {id} in {region} reached {peak}% while a sibling peaked at {cool}% in the {hour} UTC hour.',
        {
            id: escapeAdvisoryText(sample.id),
            region: escapeAdvisoryText(sample.region),
            peak: sample.peak,
            cool: sample.coolest,
            hour: formatUtcRequestHour(sample.time),
        },
    );
    const observation = { rule, scope, intervalStart: sample.time, description: `${contrast} ${limits}` } as const;
    if (!witness) {
        return { rootCause: 'observed_skew', observation };
    }
    return {
        rootCause: 'hot_partition',
        observation,
        advisory: {
            id: `${rule}:${scope}`,
            rule,
            scope,
            severity: material ? 'High' : 'Medium',
            title: l10n.t('Hot physical partition in {container}', {
                container: input.containerId ?? input.databaseId,
            }),
            rationale:
                contrast +
                ' ' +
                l10n.t(
                    'The same physical partition reached the saturation threshold with a cooler sibling in two consecutive completed hours.',
                ),
            suggestedAction:
                l10n.t(
                    'Investigate which keys consume the most RU before changing throughput or redesigning the partition key.',
                ) +
                ' ' +
                limits,
            thresholdReference: l10n.t(
                'Threshold: the same partition reaches {hot}% with a sibling below {cool}% in two adjacent completed UTC hours.',
                { hot: cutoffs.hot, cool: cutoffs.cool },
            ),
            evidence: { intervalStart: witness.time - HOUR, witnessRegion: witness.region },
        },
    };
}
