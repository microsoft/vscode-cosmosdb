/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../logic/throughput.js';

export interface CreateDatabaseInput {
    databaseId: string;
    /** Shared (database-level) throughput. The v1 UI never sets it (Data Explorer parity). */
    throughput?: ThroughputSetting;
}

export interface DeleteDatabaseInput {
    databaseId: string;
}

export interface DeleteContainerInput {
    databaseId: string;
    containerId: string;
}
