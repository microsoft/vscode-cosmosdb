/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type QuickstartTourLabels, type QuickstartTourStep } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { type Translate } from '../../core/index.js';

export { QuickstartTour } from '../../../shared/ui/quickstart/QuickstartTour.js';

/** The four Data Explorer Quick start steps: database, container name, partition key, create. */
export const getQuickstartTourSteps = (
    t: Translate,
    values: { databaseId: string; containerId: string; partitionKey: string; submitLabel: string },
): QuickstartTourStep[] => [
    {
        anchor: '[data-testid="database-field-div"]',
        focus: '#newDatabaseId, #existingDatabaseId',
        title: t('createContainer.quickstart.chooseDatabaseTitle'),
        description: t('createContainer.quickstart.chooseDatabaseDescription', { databaseId: values.databaseId }),
    },
    {
        anchor: '#collectionId',
        focus: '#collectionId',
        title: t('createContainer.quickstart.nameContainerTitle'),
        description: t('createContainer.quickstart.nameContainerDescription', { containerId: values.containerId }),
    },
    {
        anchor: '#addCollection-partitionKeyValue',
        focus: '#addCollection-partitionKeyValue',
        title: t('createContainer.quickstart.setPartitionKeyTitle'),
        description: t('createContainer.quickstart.setPartitionKeyDescription', { partitionKey: values.partitionKey }),
    },
    {
        anchor: '[data-testid="form-submit"]',
        focus: '[data-testid="form-submit"]',
        title: t('createContainer.quickstart.createExploreTitle'),
        description: t('createContainer.quickstart.createExploreDescription', { submitLabel: values.submitLabel }),
    },
];

export const getQuickstartTourLabels = (t: Translate): QuickstartTourLabels => ({
    header: t('createContainer.quickstart.header'),
    back: t('createContainer.quickstart.back'),
    next: t('createContainer.quickstart.next'),
    gotIt: t('createContainer.quickstart.gotIt'),
    stepCount: (current, total) => t('createContainer.quickstart.stepCount', { current, total }),
});
