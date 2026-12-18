/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type QuickstartTourLabels, type QuickstartTourStep } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { type Translate } from '../../core/index.js';

/**
 * The Quick start steps of the New Collection form: database, collection name, shard key, throughput and create. The
 * throughput step is left out when the form shows no throughput row (serverless), so every step has an anchor.
 */
export const getCollectionQuickstartTourSteps = (
    t: Translate,
    values: {
        databaseId: string;
        collectionId: string;
        shardKey: string;
        maxThroughput: number;
        submitLabel: string;
        showThroughput: boolean;
    },
): QuickstartTourStep[] => [
    {
        anchor: '[data-testid="database-field-div"]',
        focus: '#newDatabaseId, #existingDatabaseId',
        title: t('addCollection.quickstart.chooseDatabaseTitle'),
        description: t('addCollection.quickstart.chooseDatabaseDescription', { databaseId: values.databaseId }),
    },
    {
        anchor: '#collectionId',
        focus: '#collectionId',
        title: t('addCollection.quickstart.nameCollectionTitle'),
        description: t('addCollection.quickstart.nameCollectionDescription', { collectionId: values.collectionId }),
    },
    ...(values.showThroughput
        ? [
              {
                  anchor: '[data-testid="throughput-setup-row"]',
                  focus: '[data-testid="throughput-setup-row"] button',
                  title: t('addCollection.quickstart.throughputTitle'),
                  description: t('addCollection.quickstart.throughputDescription', {
                      maxThroughput: values.maxThroughput,
                  }),
              },
          ]
        : []),
    {
        anchor: '[data-testid="shard-key-setup-row"]',
        focus: '#addCollection-partitionKeyValue, #shardedOption',
        title: t('addCollection.quickstart.shardKeyTitle'),
        description: t('addCollection.quickstart.shardKeyDescription', { shardKey: values.shardKey }),
    },
    {
        anchor: '[data-testid="form-submit"]',
        focus: '[data-testid="form-submit"]',
        title: t('addCollection.quickstart.createExploreTitle'),
        description: t('addCollection.quickstart.createExploreDescription', { submitLabel: values.submitLabel }),
    },
];

export const getCollectionQuickstartTourLabels = (t: Translate): QuickstartTourLabels => ({
    header: t('addCollection.quickstart.header'),
    back: t('addCollection.quickstart.back'),
    next: t('addCollection.quickstart.next'),
    gotIt: t('addCollection.quickstart.gotIt'),
    stepCount: (current, total) => t('addCollection.quickstart.stepCount', { current, total }),
});
