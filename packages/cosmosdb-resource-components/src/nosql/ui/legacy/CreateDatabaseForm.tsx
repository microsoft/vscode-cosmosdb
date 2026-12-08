/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import {
    LegacyCreateDatabaseFormBase,
    type LegacyCreateDatabaseFormProps,
} from '../../../shared/ui/legacy/CreateDatabaseForm.js';

export type { LegacyCreateDatabaseFormProps };

/**
 * Classic (Data Explorer parity) "New Database" form (Azure Cosmos DB for NoSQL): fields, error and free-tier banners,
 * and the OK / Cancel footer. Behaviour comes from `useCreateDatabase`.
 */
export const LegacyCreateDatabaseForm: React.FunctionComponent<LegacyCreateDatabaseFormProps> = (
    props: LegacyCreateDatabaseFormProps,
) => <LegacyCreateDatabaseFormBase {...props} component="legacyCreateDatabaseForm" />;
