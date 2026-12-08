/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type QuickstartTourLabels, type QuickstartTourStep } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { type Translate } from '../../core/index.js';

/** The four Quick start steps of the Add Table form: keyspace, table name, column definitions, create. */
export const getTableQuickstartTourSteps = (
    t: Translate,
    values: { keyspaceId: string; tableId: string; submitLabel: string },
): QuickstartTourStep[] => [
    {
        anchor: '[data-testid="database-field-div"]',
        focus: '#newDatabaseId, #existingDatabaseId',
        title: t('addTable.quickstart.chooseKeyspaceTitle'),
        description: t('addTable.quickstart.chooseKeyspaceDescription', { keyspaceId: values.keyspaceId }),
    },
    {
        anchor: '#cassandra-table-id',
        focus: '#cassandra-table-id',
        title: t('addTable.quickstart.nameTableTitle'),
        description: t('addTable.quickstart.nameTableDescription', { tableId: values.tableId }),
    },
    {
        anchor: '#editor-area',
        focus: '#editor-area',
        title: t('addTable.quickstart.defineColumnsTitle'),
        description: t('addTable.quickstart.defineColumnsDescription'),
    },
    {
        anchor: '[data-testid="form-submit"]',
        focus: '[data-testid="form-submit"]',
        title: t('addTable.quickstart.createExploreTitle'),
        description: t('addTable.quickstart.createExploreDescription', { submitLabel: values.submitLabel }),
    },
];

export const getTableQuickstartTourLabels = (t: Translate): QuickstartTourLabels => ({
    header: t('addTable.quickstart.header'),
    back: t('addTable.quickstart.back'),
    next: t('addTable.quickstart.next'),
    gotIt: t('addTable.quickstart.gotIt'),
    stepCount: (current, total) => t('addTable.quickstart.stepCount', { current, total }),
});
