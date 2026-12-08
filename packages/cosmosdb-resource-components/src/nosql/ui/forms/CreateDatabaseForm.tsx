/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type CreateDatabaseControllerOf } from '../../../shared/hooks/useCreateDatabase.js';
import { type SharedDatabaseThroughputOptions } from '../../../shared/ui/fields/sharedDatabaseThroughput.js';
import { SharedDatabaseThroughputField } from '../../../shared/ui/fields/SharedDatabaseThroughputField.js';
import {
    CreateDatabaseFormBase,
    type CreateDatabaseFormProps as BaseCreateDatabaseFormProps,
} from '../../../shared/ui/forms/CreateDatabaseForm.js';
import { en } from '../../core/strings/index.js';

export type { BaseCreateDatabaseFormProps, SharedDatabaseThroughputOptions };

export interface CreateDatabaseFormProps extends Omit<BaseCreateDatabaseFormProps, 'controller'> {
    /** From `useCreateDatabase`; its `sharedThroughput` field state renders when the hook opted in. */
    controller: CreateDatabaseControllerOf & { sharedThroughput?: SharedDatabaseThroughputOptions };
    /** Host-controlled shared throughput; overrides the controller's. Prefer `useCreateDatabase({ sharedThroughput })`. */
    sharedThroughput?: SharedDatabaseThroughputOptions;
}

/**
 * "New Database" form (Azure Cosmos DB for NoSQL): fields, error and free-tier banners, and the Cancel / Review +
 * create footer ("Recommended setup" design). Behaviour comes from `useCreateDatabase`.
 */
export const CreateDatabaseForm: React.FunctionComponent<CreateDatabaseFormProps> = ({
    sharedThroughput,
    ...props
}: CreateDatabaseFormProps) => {
    const throughputOptions = sharedThroughput ?? props.controller.sharedThroughput;
    return (
        <CreateDatabaseFormBase {...props} component="createDatabaseForm">
            {throughputOptions && (
                <SharedDatabaseThroughputField
                    t={props.controller.t}
                    options={throughputOptions}
                    isExecuting={props.controller.isExecuting}
                    defaultLabel={en['addDatabase.provisionSharedThroughput']}
                />
            )}
        </CreateDatabaseFormBase>
    );
};
