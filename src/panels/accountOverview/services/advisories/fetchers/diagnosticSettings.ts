/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type MonitorClient } from '@azure/arm-monitor';
import { readRequest } from '../../readDiagnostics';
import { getSqlResourceExistedAt } from '../../resourceAge';
import { parseMonitorTimestamp } from '../../shared';

const queryCategories = ['queryruntimestatistics', 'dataplanerequests'] as const;

export async function getAdvisoryLogExports(
    monitor: MonitorClient,
    accountId: string,
    now: number,
): Promise<{ logicalStorage: boolean; queryHistorySince?: number }> {
    return readRequest(
        'logs',
        'diagnosticSettings.list',
        async () => {
            const exportDates = new Map<string, Map<string, number | undefined>>();
            let groups: Map<string, Set<string>> | undefined;
            for await (const setting of monitor.diagnosticSettings.list(accountId)) {
                const workspace = setting.workspaceId?.trim().toLowerCase();
                if (!workspace || setting.logAnalyticsDestinationType?.toLowerCase() !== 'dedicated') {
                    continue;
                }
                const modified = parseMonitorTimestamp(getSqlResourceExistedAt(setting));
                const since = modified !== undefined && modified <= now ? modified : undefined;
                for (const log of setting.logs ?? []) {
                    if (log.enabled !== true || Boolean(log.category) === Boolean(log.categoryGroup)) {
                        continue;
                    }
                    const group = log.categoryGroup?.toLowerCase();
                    if (group && groups === undefined) {
                        groups = new Map();
                        for await (const category of monitor.diagnosticSettingsCategory.list(accountId)) {
                            if (category.categoryType === 'Logs' && category.name) {
                                groups.set(
                                    category.name.toLowerCase(),
                                    new Set(category.categoryGroups?.map((value) => value.toLowerCase())),
                                );
                            }
                        }
                    }
                    const categories = log.category
                        ? [log.category.toLowerCase()]
                        : [...(groups ?? [])]
                              .filter(([, names]) => group === 'alllogs' || names.has(group ?? ''))
                              .map(([name]) => name);
                    for (const category of categories) {
                        const destinations = exportDates.get(category) ?? new Map<string, number | undefined>();
                        const knownDate = destinations.get(workspace);
                        destinations.set(
                            workspace,
                            since === undefined ? knownDate : Math.min(since, knownDate ?? since),
                        );
                        exportDates.set(category, destinations);
                    }
                }
            }
            const history = queryCategories.map((category) => [...(exportDates.get(category)?.values() ?? [])]);
            const dates = history.flat();
            return {
                logicalStorage: exportDates.has('partitionkeystatistics'),
                queryHistorySince:
                    history.every((category) => category.length > 0) && dates.every((stamp) => stamp !== undefined)
                        ? Math.max(...dates)
                        : undefined,
            };
        },
        [accountId],
    );
}
