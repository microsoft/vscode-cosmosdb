/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HOUR } from '../../units';

export interface HourlyThroughputHistory {
    end: number;
    percentByHour: ReadonlyMap<number, number>;
}

export function throughputHistory(
    now: number,
    values: Iterable<readonly [number, number | undefined]>,
    existedSince?: number,
): HourlyThroughputHistory {
    const end = Math.floor(now / HOUR) * HOUR;
    const start = Math.max(end - 720 * HOUR, existedSince ?? -Infinity);
    const percentByHour = new Map<number, number>();
    const seen = new Set<number>();
    for (const [time, value] of values) {
        if (!Number.isFinite(time) || time % HOUR !== 0 || time < start || time >= end) {
            continue;
        }
        if (seen.has(time)) {
            percentByHour.delete(time);
        } else if (value !== undefined && Number.isFinite(value) && value >= 0) {
            percentByHour.set(time, value);
        }
        seen.add(time);
    }
    return { end, percentByHour };
}

export function trailingThroughputHours(history: HourlyThroughputHistory): number {
    let hours = 0;
    for (let time = history.end - HOUR; history.percentByHour.has(time); time -= HOUR) {
        hours++;
    }
    return hours;
}
