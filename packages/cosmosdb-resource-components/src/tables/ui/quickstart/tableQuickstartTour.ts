/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type QuickstartTourLabels, type QuickstartTourStep } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { type Translate } from '../../core/index.js';

/**
 * The Quick start steps of the New Table form: table name, throughput and create. The throughput step is left out when
 * the form shows no throughput row (serverless), so every step has an anchor.
 */
export const getTableQuickstartTourSteps = (
    t: Translate,
    values: { tableId: string; maxThroughput: number; submitLabel: string; showThroughput: boolean },
): QuickstartTourStep[] => [
    {
        anchor: '#collectionId',
        focus: '#collectionId',
        title: t('createTablesTable.quickstart.nameTableTitle'),
        description: t('createTablesTable.quickstart.nameTableDescription', { tableId: values.tableId }),
    },
    ...(values.showThroughput
        ? [
              {
                  anchor: '[data-testid="recommended-setup"]',
                  focus: '[data-testid="throughput-setup-row"] button',
                  title: t('createTablesTable.quickstart.throughputTitle'),
                  description: t('createTablesTable.quickstart.throughputDescription', {
                      maxThroughput: values.maxThroughput,
                  }),
              },
          ]
        : []),
    {
        anchor: '[data-testid="form-submit"]',
        focus: '[data-testid="form-submit"]',
        title: t('createTablesTable.quickstart.createExploreTitle'),
        description: t('createTablesTable.quickstart.createExploreDescription', { submitLabel: values.submitLabel }),
    },
];

export const getTableQuickstartTourLabels = (t: Translate): QuickstartTourLabels => ({
    header: t('createTablesTable.quickstart.header'),
    back: t('createTablesTable.quickstart.back'),
    next: t('createTablesTable.quickstart.next'),
    gotIt: t('createTablesTable.quickstart.gotIt'),
    stepCount: (current, total) => t('createTablesTable.quickstart.stepCount', { current, total }),
});
