/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { containerKey } from '../../shared';
import { HOUR } from '../../units';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { clampRationale } from '../core/helpers';
import { DIAGNOSTIC_POLICY } from '../core/thresholds';
import {
    type AdvisoryEvaluation,
    type CrossPartitionInput,
    type DerivedAdvisory,
    type ShardKeyThresholds,
} from '../core/types';
import { fanoutRuDescription, fanoutRuEvidence, fanoutSeverity, fanoutStats } from './fanout';

function reviewVerifiedQueries(input: CrossPartitionInput): AdvisoryEvaluation<'ShardKeyMisalignment'> {
    if (input.verifiedHistory !== true || input.shapes.some((shape) => !shape.fanoutStarts)) {
        return { rootCause: 'insufficient_data' };
    }
    const scope = containerKey(input.databaseId, input.containerId);
    const allStarts = input.shapes.flatMap((shape) => (shape.fanoutStarts ? [shape.fanoutStarts] : []));
    const positives = allStarts.filter(({ executions }) => executions > 0);
    if (positives.length === 0) {
        return { rootCause: 'not_misaligned' };
    }
    const fanout = positives.reduce((sum, { executions }) => sum + executions, 0);
    const total = input.shapes.reduce((sum, { executions }) => sum + executions, 0);
    const first = Math.min(...positives.map((starts) => starts.first));
    const last = Math.max(...positives.map((starts) => starts.last));
    const hours = new Set(positives.flatMap((starts) => starts.hours));
    const measured = l10n.t(
        'Partition key review: {fanout} of {total} logical query executions touched multiple partitions.',
        { fanout, total },
    );
    if (fanout === total && hours.size >= 3 && last - first >= 4 * HOUR) {
        return {
            rootCause: 'shard_key_misaligned',
            advisory: {
                id: `ShardKeyMisalignment/${scope}`,
                rule: 'ShardKeyMisalignment',
                severity: 'High',
                scope,
                title: l10n.t('Recurring fan-out on every observed logical query'),
                rationale:
                    measured +
                    ' ' +
                    l10n.t('Query starts spanned at least four hours across three or more distinct UTC hours.'),
                suggestedAction: l10n.t(
                    'Re-key the container around the verified access pattern. Validate application, migration, and routing requirements first.',
                ),
                thresholdReference: l10n.t(
                    'Every observed query fans out across at least three UTC start hours spanning four hours in a verified day',
                ),
            },
        };
    }
    const recurring = input.shapes.find(
        ({ fanoutStarts }) =>
            fanoutStarts && fanoutStarts.executions >= 2 && fanoutStarts.last - fanoutStarts.first >= HOUR,
    );
    const cost =
        recurring?.avgRu !== undefined && recurring.fanoutStarts?.executions === recurring.executions
            ? recurring.avgRu * recurring.executions
            : undefined;
    const description =
        fanout < total && recurring
            ? l10n.t('Design review: a recurring lookup fanned out {count} times in this mixed query workload.', {
                  count: recurring.fanoutStarts?.executions ?? 0,
              }) +
              (cost !== undefined && Number.isFinite(cost)
                  ? ' ' +
                    l10n.t('The lookup consumed {ru} measured RU in the window.', { ru: Math.round(cost * 100) / 100 })
                  : '')
            : measured;
    return { rootCause: 'not_misaligned', observation: { rule: 'ShardKeyMisalignment', scope, description } };
}

/**
 * ShardKeyMisalignment (CODA DX-007): the structural escalation of DX-002. When the *dominant* share of query
 * executions fans out (≥ `structuralPct`) across ≥ `minPartitions` physical partitions, the problem is the
 * partition key itself (the data model), not individual queries — the fix is to re-key the container
 * (migration-class). Customer reports require verified recurrence and keep the DX-002 routing finding visible.
 */
function evaluateShardKeyMisalignment(
    input: CrossPartitionInput,
    thresholds: ShardKeyThresholds,
    crossPartitionFanoutThreshold: number,
    minQueries: number = DIAGNOSTIC_POLICY.crossPartition.minQueries,
): AdvisoryEvaluation<'ShardKeyMisalignment'> {
    if (input.verifiedHistory !== undefined) {
        return reviewVerifiedQueries(input);
    }
    const stats = fanoutStats(input, crossPartitionFanoutThreshold);
    if (!stats) {
        return { rootCause: 'insufficient_data' };
    }
    const { totalQueries, containerPartitions, crossPartitionPct, crossQueriesPerSecond, worst } = stats;
    if (totalQueries < minQueries || containerPartitions <= 0) {
        return { rootCause: 'insufficient_data' };
    }
    if (
        crossPartitionPct < thresholds.structuralPct ||
        crossQueriesPerSecond < DIAGNOSTIC_POLICY.crossPartition.minQueriesPerSecond ||
        containerPartitions < thresholds.minPartitions
    ) {
        return { rootCause: 'not_misaligned' };
    }
    const severity = fanoutSeverity(containerPartitions, crossQueriesPerSecond);
    const pct = Math.round(crossPartitionPct);
    const advisory: DerivedAdvisory = {
        id: `ShardKeyMisalignment/${containerKey(input.databaseId, input.containerId)}`,
        rule: 'ShardKeyMisalignment',
        severity,
        scope: containerKey(input.databaseId, input.containerId),
        title: l10n.t('Partition key misaligned in {container}', { container: input.containerId }),
        rationale: clampRationale(
            l10n.t(
                "`{pct}%` of this container's query executions fan out across `~{partitions} physical partitions`.",
                {
                    pct,
                    partitions: containerPartitions,
                },
            ) +
                ' ' +
                l10n.t(
                    'The partition key is structurally misaligned with the workload (the data model, not a single bad query).',
                ),
        ),
        suggestedAction:
            l10n.t('Re-key the container so the dominant query filter becomes the partition key.') +
            ' ' +
            l10n.t(
                'This is migration-class: create a new container with the corrected key, backfill the data, and cut over.',
            ) +
            ' ' +
            l10n.t(
                'Per-query fixes cannot resolve a fundamentally mismatched key, and the cost grows as the container adds partitions.',
            ) +
            fanoutRuDescription(worst),
        evidence: {
            totalQueries,
            containerPartitions,
            crossPartitionPct,
            crossQueriesPerSecond,
            ...fanoutRuEvidence(input, worst),
        },
        thresholdReference: l10n.t(
            'Threshold: ≥ `{pct}%` fan-out share across ≥ `{partitions} partitions`, and ≥ `0.1 fan-out queries/s`',
            {
                pct: thresholds.structuralPct,
                partitions: thresholds.minPartitions,
            },
        ),
    };
    return { rootCause: 'shard_key_misaligned', advisory };
}

export class ShardKeyMisalignmentDetector extends Detector {
    readonly rule = 'ShardKeyMisalignment' as const;
    evaluateResult = evaluateShardKeyMisalignment;
    evaluate = (...args: Parameters<typeof evaluateShardKeyMisalignment>) =>
        evaluateShardKeyMisalignment(...args).advisory;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        const t = ctx.thresholds;

        return (ctx.inputs.crossPartition ?? []).map((input) =>
            this.evaluateResult(
                input,
                {
                    structuralPct: t.shardKeyStructuralPct,
                    minPartitions: DIAGNOSTIC_POLICY.shardKey.minPartitions,
                },
                t.crossPartitionFanoutThreshold,
                t.crossPartitionMinQueries,
            ),
        );
    }
}

export const shardKeyMisalignmentDetector = new ShardKeyMisalignmentDetector();
