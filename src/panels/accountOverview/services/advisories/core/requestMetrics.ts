/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';

export function formatUtcRequestHour(hourStart: number): string {
    return new Date(hourStart).toISOString().slice(0, 16).replace('T', ' ');
}

export function formatIncompleteThrottleHour(hourStart: number, throttled: number): string {
    return l10n.t(
        'Hour starting {hour} UTC: observed {throttled} HTTP 429 responses. The total number of attempts is not verified.',
        { hour: formatUtcRequestHour(hourStart), throttled },
    );
}

export function summarizeRequestStatuses(counts: Readonly<Record<string, number>>) {
    let totalRequests = 0;
    let totalThrottled = 0;
    let totalErrors = 0;
    const errors = new Map<number, number>();
    for (const [rawStatus, count] of Object.entries(counts)) {
        const status = Number(rawStatus.trim());
        if (!/^[1-5]\d{2}$/.test(rawStatus.trim()) || !Number.isSafeInteger(count) || count <= 0) {
            continue;
        }
        totalRequests += count;
        if (status === 429) {
            totalThrottled += count;
        } else if (status >= 400) {
            totalErrors += count;
            errors.set(status, (errors.get(status) ?? 0) + count);
        }
    }
    return { totalRequests, totalThrottled, totalErrors, errors };
}
