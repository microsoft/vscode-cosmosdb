/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { type DetectorEvaluation } from './Detector';
import { offerScope } from './helpers';
import { formatUtcRequestHour } from './requestMetrics';
import {
    type CollectionTrafficInput,
    type DerivedAdvisorySeverity,
    type DerivedObservation,
    type SharedThroughputInput,
    type SharedThroughputThresholds,
    type UncontrolledIngestionInput,
} from './types';

const fiveMinutes = 300_000;

export function evaluateIngestionIntervals(input: UncontrolledIngestionInput): DetectorEvaluation[] {
    const rule = 'UncontrolledIngestion';
    const scope = offerScope(input);
    const readings = (input.operationIntervals ?? []).map(({ start, groups }) => {
        const writes = groups.find(({ operation }) => operation === 'writes');
        const totalRu = groups.reduce((sum, group) => sum + group.ru, 0);
        const incomplete = groups.some((group) => group.incomplete) || !Number.isFinite(totalRu);
        const writeShare = writes && totalRu > 0 ? writes.ru / totalRu : 0;
        const qualify = ({ requests, throttled }: (typeof groups)[number]) =>
            throttled >= 10 && throttled / requests >= 0.1;
        const nonWriteImpact = groups.some((group) => group.operation !== 'writes' && qualify(group));
        const severity: DerivedAdvisorySeverity | undefined =
            incomplete || writeShare < 0.8
                ? undefined
                : nonWriteImpact
                  ? 'High'
                  : writes && qualify(writes)
                    ? 'Medium'
                    : undefined;
        const counts = groups
            .toSorted((a, b) => Number(b.operation === 'writes') - Number(a.operation === 'writes'))
            .map(({ operation, requests, throttled }) =>
                operation === 'writes'
                    ? l10n.t('{throttled} of {total} writes', { throttled, total: requests })
                    : l10n.t('{throttled} of {total} {operation} attempts', {
                          throttled,
                          total: requests,
                          operation: operation || l10n.t('unattributed'),
                      }),
            )
            .join('; ');
        const description =
            l10n.t('Five-minute interval at {time} UTC (HTTP 429s): {counts}.', {
                time: formatUtcRequestHour(start),
                counts,
            }) +
            (incomplete
                ? ' ' +
                  l10n.t(
                      'Operation attribution or request evidence is incomplete; the measured 429 count may be a lower bound.',
                  )
                : '');
        return { severity, start, description, incomplete };
    });
    const candidate = readings
        .filter(({ severity }) => severity)
        .sort((a, b) => Number(b.severity === 'High') - Number(a.severity === 'High') || b.start - a.start)[0];
    return readings.length
        ? readings.map(({ severity, start, description, incomplete }): DetectorEvaluation => ({
              rootCause: incomplete ? 'insufficient_data' : severity ? 'uncontrolled_ingestion' : 'observed_operations',
              observation: { rule, scope, intervalStart: start, description },
              ...(candidate?.start === start &&
                  severity && {
                      advisory: {
                          id: `${rule}:${scope}`,
                          rule,
                          scope,
                          severity,
                          title: l10n.t('Throttling during write activity'),
                          rationale:
                              description +
                              ' ' +
                              l10n.t(
                                  'Writes accounted for at least 80% of measured RU in that interval. Overlap does not establish cause or failed application requests.',
                              ),
                          suggestedAction: l10n.t(
                              'Review writer pacing, limit concurrency and honor retry-after. Check whether interactive operations need isolation before changing throughput.',
                          ),
                          thresholdReference: l10n.t(
                              'Threshold: writes consume at least 80% of measured RU and at least 10 attempts and 10% of one operation group receive HTTP 429 in the same interval.',
                          ),
                      },
                  }),
          }))
        : [{ rootCause: 'insufficient_data' }];
}

function sharedPairs(rows: SharedThroughputInput['collections'], start: number, t: SharedThroughputThresholds) {
    const active = rows.filter(({ requests }) => requests >= t.minRequests);
    const ru = active.reduce((sum, item) => sum + item.ruConsumed, 0);
    const requests = active.reduce((sum, item) => sum + item.requests, 0);
    const throttled = active.reduce((sum, item) => sum + item.throttledRequests, 0);
    if (
        !Number.isFinite(ru) ||
        ru <= 0 ||
        !Number.isSafeInteger(requests) ||
        !requests ||
        (100 * throttled) / requests < t.poolThrottlePct
    ) {
        return [];
    }
    return active
        .filter((item) => (100 * item.ruConsumed) / ru >= t.dominancePct)
        .flatMap((source) =>
            active
                .filter(
                    (target) =>
                        target !== source &&
                        (100 * target.ruConsumed) / ru <= t.victimSharePct &&
                        (100 * target.throttledRequests) / target.requests >= t.victimThrottlePct,
                )
                .map((target) => ({ source, target, time: start })),
        );
}

export function evaluateSharedIntervals(
    input: SharedThroughputInput,
    t: SharedThroughputThresholds,
): DetectorEvaluation[] {
    const rule = 'SharedThroughputStarvation';
    const members = new Set(input.sharedContainerIds);
    const scope = input.databaseId;
    const intervals = (input.trafficIntervals ?? []).map(({ start, complete, collections }) => {
        const byMember = new Map<string, (typeof collections)[number] | null>();
        let duplicate = false;

        for (const row of collections) {
            if (!members.has(row.containerId)) {
                continue;
            }

            const previous = byMember.get(row.containerId);

            if (previous === undefined) {
                byMember.set(row.containerId, row);
                continue;
            }

            duplicate = true;
            if (
                previous &&
                (previous.requests !== row.requests || previous.throttledRequests !== row.throttledRequests)
            ) {
                byMember.set(row.containerId, null);
            }
        }

        const rows = [...byMember.values()].filter((row) => row !== null);
        const measuredRows = rows.filter(
            (row): row is CollectionTrafficInput => row.ruConsumed !== undefined && Number.isFinite(row.ruConsumed),
        );
        const verified = complete && !duplicate && rows.length === members.size && measuredRows.length === members.size;

        return { start, rows, measuredRows, verified };
    });
    const observedRows = intervals.flatMap(({ rows }) => rows);
    const measured = observedRows.length
        ? l10n.t('Verified shared members returned {count} observed HTTP 429 responses.', {
              count: observedRows.reduce((sum, item) => sum + item.throttledRequests, 0),
          })
        : undefined;

    if (members.size === 1) {
        return [
            {
                rootCause: 'single_collection',
                observation: measured ? { rule, scope, description: measured } : undefined,
            },
        ];
    }

    if (!measured) {
        return [{ rootCause: 'insufficient_data' }];
    }

    const completed = intervals.filter(({ start }) => start + fiveMinutes <= (input.observationEnd ?? -Infinity));
    const usable = completed.filter(({ verified }) => verified);
    // Report one coverage gap per database; an open trailing interval is outside the completed window.
    const coverageGaps =
        usable.length > 0 && completed.length > usable.length ? [{ rootCause: 'insufficient_data' }] : [];
    const pairs = usable.flatMap(({ measuredRows, start }) => sharedPairs(measuredRows, start, t));
    const key = ({ source, target }: (typeof pairs)[number], time: number) =>
        JSON.stringify([source.containerId, target.containerId, time]);
    const byKey = new Map(pairs.map((item) => [key(item, item.time), item]));
    const witness = pairs.find((item) => byKey.has(key(item, item.time - fiveMinutes)));
    const pair = witness ?? pairs[0];
    const description = pair
        ? measured + ' ' + (witness ? l10n.t('Likely contention.') : l10n.t('Possible contention.'))
        : measured;
    const observation: DerivedObservation = { rule, scope, description };
    if (!witness) {
        const rootCause = pair ? 'possible_contention' : usable.length ? 'observations_only' : 'insufficient_data';

        return [{ rootCause, observation }, ...coverageGaps];
    }
    const previous = byKey.get(key(witness, witness.time - fiveMinutes))!;
    const evaluation: DetectorEvaluation = {
        rootCause: 'starvation',
        observation,
        advisory: {
            id: `${rule}:${scope}`,
            rule,
            scope,
            severity: 'High',
            title: l10n.t('Likely shared-pool contention in {database}', { database: scope }),
            rationale: l10n.t(
                'In intervals beginning {first} and {second} UTC, {dominant} used {firstRu} and {secondRu} RU while {affected} returned HTTP 429 for {firstThrottled} of {firstAttempts} and {secondThrottled} of {secondAttempts} attempts.',
                {
                    first: formatUtcRequestHour(previous.time),
                    second: formatUtcRequestHour(witness.time),
                    dominant: escapeAdvisoryText(witness.source.containerId),
                    affected: escapeAdvisoryText(witness.target.containerId),
                    firstRu: previous.source.ruConsumed,
                    secondRu: witness.source.ruConsumed,
                    firstThrottled: previous.target.throttledRequests,
                    firstAttempts: previous.target.requests,
                    secondThrottled: witness.target.throttledRequests,
                    secondAttempts: witness.target.requests,
                },
            ),
            suggestedAction: l10n.t(
                'Investigate pacing or scheduling first. If the workloads must coexist and still require isolation, evaluate dedicated throughput; the internal shared RU split is not observable.',
            ),
            thresholdReference: l10n.t(
                'Threshold: the same dominant and affected shared members meet the contention thresholds in two consecutive completed five-minute intervals.',
            ),
            actionEligibility: 'requiresValidation',
        },
    };
    return [evaluation, ...coverageGaps];
}
