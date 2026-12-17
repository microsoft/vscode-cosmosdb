/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type QueryEditorState } from '../state/QueryEditorState';

export function getExportRowSelection({
    currentQueryResult,
    selectedRows,
    deletedRows,
}: Pick<QueryEditorState, 'currentQueryResult' | 'selectedRows' | 'deletedRows'>): number[] | undefined {
    // An explicit selection containing only deleted rows must export zero rows, not fall back to the full page.
    if (selectedRows.length > 0) {
        return selectedRows.filter((row) => !deletedRows.has(row));
    }

    if (deletedRows.size === 0) return undefined;

    const rows: number[] = [];
    for (let row = 0; row < (currentQueryResult?.documents.length ?? 0); row++) {
        if (!deletedRows.has(row)) rows.push(row);
    }
    return rows;
}
