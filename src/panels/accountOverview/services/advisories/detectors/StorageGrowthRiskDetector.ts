/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { containerKey } from '../../shared';
import { DAY, GIB, HOUR } from '../../units';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { formatUtcRequestHour } from '../core/requestMetrics';
import { type AdvisoryEvaluation, type ContainerStorageHistory } from '../core/types';

function measuredGrowthDays(readings: ReadonlyMap<number, number>, first: number, last: number): number {
    let consecutive = 0;
    let longest = 0;
    for (let day = Math.floor(first / DAY) * DAY; day + DAY - HOUR <= last; day += DAY) {
        const values = Array.from({ length: DAY / HOUR }, (_, hour) => readings.get(day + hour * HOUR));
        if (values.every((value) => value !== undefined) && values[values.length - 1] > values[0]) {
            consecutive++;
            longest = Math.max(longest, consecutive);
        } else {
            consecutive = 0;
        }
    }
    return longest;
}

export class StorageGrowthRiskDetector extends Detector {
    readonly rule = 'StorageGrowthRisk' as const;

    evaluateResult = (input: ContainerStorageHistory): AdvisoryEvaluation<'StorageGrowthRisk'> => {
        const readings = new Map(
            [...input.hourlyBytes]
                .filter(
                    ([timestamp, bytes]) =>
                        Number.isSafeInteger(timestamp) &&
                        timestamp % HOUR === 0 &&
                        timestamp < input.observationEnd &&
                        Number.isFinite(bytes) &&
                        bytes >= 0,
                )
                .sort(([a], [b]) => a - b),
        );
        const stamps = [...readings.keys()];
        const first = stamps[0];
        const last = stamps.at(-1);
        if (last === undefined) {
            return { rootCause: 'insufficient_data' };
        }
        const firstBytes = readings.get(first)!;
        const lastBytes = readings.get(last)!;
        const lastCompletedHour = Math.floor(input.observationEnd / HOUR) * HOUR - HOUR;
        const review = measuredGrowthDays(readings, first, Math.min(last, lastCompletedHour)) >= 3;
        const format = (bytes: number) => (bytes / GIB).toLocaleString(undefined, { maximumSignificantDigits: 4 });
        const description =
            first === last
                ? l10n.t(
                      'Measured container data storage: {size} GiB at {hour} UTC. Change is unknown with one reading.',
                      {
                          size: format(firstBytes),
                          hour: formatUtcRequestHour(first),
                      },
                  )
                : l10n.t(
                      'Measured container data storage changed from {first} GiB ({start} UTC) to {last} GiB ({end} UTC), a net change of {change} GiB.',
                      {
                          first: format(firstBytes),
                          start: formatUtcRequestHour(first),
                          last: format(lastBytes),
                          end: formatUtcRequestHour(last),
                          change: format(lastBytes - firstBytes),
                      },
                  );
        return {
            rootCause: review ? 'retention_review' : 'storage_observed',
            observation: {
                rule: this.rule,
                scope: containerKey(input.databaseId, input.containerId),
                description: review
                    ? `${description} ${l10n.t('Review retention or archival needs with the data owner after at least three consecutive days of fully measured growth.')}`
                    : description,
            },
        };
    };

    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return (ctx.inputs.storageHistories ?? []).map(this.evaluateResult);
    }
}

export const storageGrowthRiskDetector = new StorageGrowthRiskDetector();
