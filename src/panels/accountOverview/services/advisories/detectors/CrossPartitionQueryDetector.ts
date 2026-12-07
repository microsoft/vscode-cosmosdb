/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { escapeAdvisoryText } from '../../../advisoryText';
import { containerKey } from '../../shared';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { clampRationale } from '../core/helpers';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import {
    type AdvisoryEvaluation,
    type CrossPartitionInput,
    type CrossPartitionThresholds,
    type DerivedAdvisory,
} from '../core/types';
import { fanoutRuDescription, fanoutRuEvidence, fanoutSeverity, fanoutStats } from './fanout';

/** Collapses whitespace and truncates an anonymized query shape for display. Pure. */
function shortQueryShape(text: string): string {
    const collapsed = text.split(/\s+/).filter(Boolean).join(' ');
    return collapsed.length > 200 ? collapsed.slice(0, 200) + '…' : collapsed;
}

/**
 * CrossPartitionQuery (CODA DX-002): query shapes that do not filter on the container's partition key fan out
 * across every physical partition, multiplying RU and latency. Fires when the container has ≥ 2 physical
 * partitions, there is enough query traffic (`minQueries`), and the share of executions whose shape fans out
 * (average ≥ `fanoutThreshold` partitions) is at or above `medPct`, with at least 0.1 executions/s of those shapes.
 * Severity uses physical-partition count and the unrounded fan-out rate. The
 * surfaced text is the service-anonymized shape, so remediation is structural (add the partition key to the
 * filter). Container-scoped. Pure.
 */
function evaluateCrossPartitionQuery(
    input: CrossPartitionInput,
    thresholds: CrossPartitionThresholds,
): AdvisoryEvaluation<'CrossPartitionQuery'> {
    const stats = fanoutStats(input, thresholds.fanoutThreshold);
    if (!stats) {
        return { rootCause: 'insufficient_data' };
    }
    const { totalQueries, crossQueries, containerPartitions, crossPartitionPct, crossQueriesPerSecond, worst } = stats;
    const scope = containerKey(input.databaseId, input.containerId);
    const confirmedFanout = input.shapes.reduce((sum, shape) => sum + (shape.fanoutStarts?.executions ?? 0), 0);
    const measured =
        input.verifiedHistory !== undefined && confirmedFanout > 0
            ? {
                  rule: 'CrossPartitionQuery' as const,
                  scope,
                  description: l10n.t('Observed {fanout} fan-out queries out of {total} logical query executions.', {
                      fanout: confirmedFanout,
                      total: totalQueries,
                  }),
              }
            : undefined;

    if (input.verifiedHistory === false) {
        return {
            rootCause: 'insufficient_data',
            observation: measured && {
                ...measured,
                description:
                    measured.description +
                    ' ' +
                    l10n.t(
                        'A full day of container and logging history was not verified. No query-change recommendation was made.',
                    ),
            },
        };
    }
    if (totalQueries < thresholds.minQueries || containerPartitions <= 0) {
        return { rootCause: 'insufficient_data', observation: measured };
    }
    if (containerPartitions <= 1) {
        return { rootCause: 'single_partition_container' };
    }
    if (crossPartitionPct < thresholds.medPct || worst === undefined) {
        return { rootCause: 'mostly_single_partition', observation: measured };
    }
    if (crossQueriesPerSecond < DIAGNOSTIC_POLICY.crossPartition.minQueriesPerSecond) {
        const confirmedRate = confirmedFanout / input.evaluationWindowSeconds;

        return {
            rootCause: 'occasional_fanout',
            observation:
                measured && confirmedRate < DIAGNOSTIC_POLICY.crossPartition.minQueriesPerSecond
                    ? {
                          ...measured,
                          description:
                              measured.description + ' ' + l10n.t('Fan-out was occasional within the measured window.'),
                      }
                    : measured,
        };
    }
    const severity = fanoutSeverity(containerPartitions, crossQueriesPerSecond);
    const pct = Math.round(crossPartitionPct);
    const shape = shortQueryShape(worst.text);
    const advisory: DerivedAdvisory = {
        id: `CrossPartitionQuery/${scope}`,
        rule: 'CrossPartitionQuery',
        severity,
        scope,
        title: l10n.t('Cross-partition query fan-out in {container}', { container: input.containerId }),
        rationale: clampRationale(
            l10n.t(
                '`{pct}%` of query executions matched shapes averaging at least `{fanout} partitions` per run (the container has `~{partitions} physical partitions`).',
                { pct, fanout: thresholds.fanoutThreshold, partitions: containerPartitions },
            ) +
                ' ' +
                l10n.t('The most frequent offender averages `{fanout} partitions` per run. Anonymized shape: {shape}', {
                    fanout: worst.avgFanout.toFixed(1),
                    shape: escapeAdvisoryText(shape),
                }),
        ),
        suggestedAction:
            l10n.t(
                "Include the container's partition key in the query filter where the access pattern permits. A composite index alone does not eliminate fan-out.",
            ) +
            ' ' +
            l10n.t(
                'For access patterns that inherently filter on a different key, serve them from a global secondary index or a change-feed-synced copy.',
            ) +
            ' ' +
            l10n.t('Cross-partition fan-out multiplies RU and latency and does not scale as the container grows.') +
            fanoutRuDescription(worst),
        evidence: {
            totalQueries,
            crossQueries,
            containerPartitions,
            crossPartitionPct,
            crossQueriesPerSecond,
            ...fanoutRuEvidence(input, worst),
        },
        thresholdReference: l10n.t(
            'Threshold: shapes averaging at least `{fanout} partitions` per run account for ≥ `{pct}%` of all executions and ≥ `{rate} executions/s`.',
            {
                pct: thresholds.medPct,
                fanout: thresholds.fanoutThreshold,
                rate: DIAGNOSTIC_POLICY.crossPartition.minQueriesPerSecond,
            },
        ),
    };
    return { rootCause: 'cross_partition', advisory, observation: measured };
}

export class CrossPartitionQueryDetector extends Detector {
    readonly rule = 'CrossPartitionQuery' as const;
    evaluateResult = evaluateCrossPartitionQuery;
    evaluate = (...args: Parameters<typeof evaluateCrossPartitionQuery>) =>
        evaluateCrossPartitionQuery(...args).advisory;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        const t = ctx.thresholds;

        return (ctx.inputs.crossPartition ?? []).map((input) =>
            this.evaluateResult(input, {
                minQueries: t.crossPartitionMinQueries,
                fanoutThreshold: t.crossPartitionFanoutThreshold,
                medPct: t.crossPartitionMedPct,
            }),
        );
    }
}

export const crossPartitionQueryDetector = new CrossPartitionQueryDetector();
