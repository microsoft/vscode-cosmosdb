/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LogsQueryResultStatus, type LogsQuerySuccessfulResult, type LogsTable } from '@azure/monitor-query-logs';

export function fanoutSuccess(rows?: LogsTable['rows']): LogsQuerySuccessfulResult {
    return { status: LogsQueryResultStatus.Success, tables: [fanoutLogTable(rows)] };
}

export function fanoutLogTable(rows: LogsTable['rows'] = []): LogsTable {
    return {
        name: 'PrimaryResult',
        columnDescriptors: [
            { name: 'QueryText', type: 'string' },
            { name: 'executions', type: 'long' },
            { name: 'avgFanout', type: 'real' },
            { name: 'maxFanout', type: 'long' },
            { name: 'fanoutExecutions', type: 'long' },
            { name: 'firstFanoutStart', type: 'datetime' },
            { name: 'lastFanoutStart', type: 'datetime' },
            { name: 'fanoutStartHours', type: 'dynamic' },
            { name: 'invalidVisits', type: 'long' },
        ],
        // Shape-only fixtures don't establish when the executions fanned out.
        rows: rows.map((row) => [...row, row[1] ?? 0, '', '', [], 0]),
    };
}
