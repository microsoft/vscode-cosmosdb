/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type QuickstartTourLabels, type QuickstartTourStep } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { type Translate } from '../../core/index.js';

/** The four Quick start steps of the New Graph form: database, graph name, partition key, create. */
export const getGraphQuickstartTourSteps = (
    t: Translate,
    values: { databaseId: string; graphId: string; partitionKey: string; submitLabel: string },
): QuickstartTourStep[] => [
    {
        anchor: '[data-testid="database-field-div"]',
        focus: '#newDatabaseId, #existingDatabaseId',
        title: t('addGraph.quickstart.chooseDatabaseTitle'),
        description: t('addGraph.quickstart.chooseDatabaseDescription', { databaseId: values.databaseId }),
    },
    {
        anchor: '#collectionId',
        focus: '#collectionId',
        title: t('addGraph.quickstart.nameGraphTitle'),
        description: t('addGraph.quickstart.nameGraphDescription', { graphId: values.graphId }),
    },
    {
        anchor: '#addCollection-partitionKeyValue',
        focus: '#addCollection-partitionKeyValue',
        title: t('addGraph.quickstart.partitionKeyTitle'),
        description: t('addGraph.quickstart.partitionKeyDescription', { partitionKey: values.partitionKey }),
    },
    {
        anchor: '[data-testid="form-submit"]',
        focus: '[data-testid="form-submit"]',
        title: t('addGraph.quickstart.createExploreTitle'),
        description: t('addGraph.quickstart.createExploreDescription', { submitLabel: values.submitLabel }),
    },
];

export const getGraphQuickstartTourLabels = (t: Translate): QuickstartTourLabels => ({
    header: t('addGraph.quickstart.header'),
    back: t('addGraph.quickstart.back'),
    next: t('addGraph.quickstart.next'),
    gotIt: t('addGraph.quickstart.gotIt'),
    stepCount: (current, total) => t('addGraph.quickstart.stepCount', { current, total }),
});
