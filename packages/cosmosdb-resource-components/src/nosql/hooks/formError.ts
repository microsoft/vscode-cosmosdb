/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    getThroughputCapErrorText,
    ManualThroughput,
    MAX_PARTITION_KEY_PATHS,
    type StringKey,
    type Translate,
} from '../core/index.js';
import { type CreateContainerController } from './useCreateContainer.js';

export { getDatabaseFormErrorMessage } from '../../shared/hooks/useCreateDatabase.js';

const idError = (t: Translate, key: StringKey | undefined, label: string): string | undefined =>
    key ? t(key, { label }) : undefined;

export const getContainerFormErrorMessage = (controller: CreateContainerController): string | undefined => {
    const { t, errors, view } = controller;
    if (controller.status === 'error') {
        return controller.loadError?.message;
    }
    if (controller.submitError) {
        return controller.submitError.message;
    }
    if (!controller.submitAttempted || !errors || !view) {
        return undefined;
    }
    if (errors.form) {
        return t(errors.form);
    }
    const partitionKeyError = errors.partitionKeyPaths.find((error) => !!error);
    return (
        idError(t, errors.newDatabaseId, t('addCollection.databaseFieldLabelId')) ??
        idError(
            t,
            errors.containerId,
            t('addCollection.collectionIdLabel', { collectionName: t('panel.containerLabel') }),
        ) ??
        (partitionKeyError ? t(partitionKeyError, { max: MAX_PARTITION_KEY_PATHS }) : undefined) ??
        getThroughputErrorMessage(controller)
    );
};

/** Text for the error under the throughput input: the cap breach always, range errors after a submit attempt. */
export const getThroughputErrorMessage = (controller: CreateContainerController): string | undefined => {
    const { t, errors, view } = controller;
    if (!errors?.throughput || !view) {
        return undefined;
    }
    if (view.throughputCap.exceeded) {
        return getThroughputCapErrorText(t, view.throughputCap);
    }
    return controller.submitAttempted ? t(errors.throughput, { min: ManualThroughput.min }) : undefined;
};
