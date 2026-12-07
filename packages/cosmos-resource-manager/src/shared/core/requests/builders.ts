/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ThroughputSetting } from '../logic/throughput.js';
import { type SdkDatabaseRequest } from '../types/host.js';
import { type CreateDatabaseInput } from '../types/inputs.js';

export interface ArmCreateUpdateOptions {
    throughput?: number;
    autoscaleSettings?: { maxThroughput: number };
}

/** ARM body of `sqlDatabases/{id}` and `cassandraKeyspaces/{id}` (same shape). */
export interface ArmDatabaseCreateUpdateParameters {
    properties: {
        resource: { id: string };
        options: ArmCreateUpdateOptions;
    };
}

/** Data Explorer `constructRpOptions`. */
export const buildArmThroughputOptions = (throughput: ThroughputSetting | undefined): ArmCreateUpdateOptions => {
    if (!throughput) {
        return {};
    }
    return throughput.mode === 'autoscale'
        ? { autoscaleSettings: { maxThroughput: throughput.maxThroughput } }
        : { throughput: throughput.throughput };
};

export const buildArmCreateDatabaseBody = (input: CreateDatabaseInput): ArmDatabaseCreateUpdateParameters => ({
    properties: {
        resource: { id: input.databaseId },
        options: buildArmThroughputOptions(input.throughput),
    },
});

export const applySdkThroughput = <T extends { throughput?: number; maxThroughput?: number }>(
    body: T,
    throughput: ThroughputSetting | undefined,
): T => {
    if (throughput?.mode === 'autoscale') {
        body.maxThroughput = throughput.maxThroughput;
    } else if (throughput?.mode === 'manual') {
        body.throughput = throughput.throughput;
    }
    return body;
};

/** Data Explorer `createDatabaseWithSDK`. */
export const buildSdkCreateDatabaseBody = (input: CreateDatabaseInput): SdkDatabaseRequest =>
    applySdkThroughput<SdkDatabaseRequest>({ id: input.databaseId }, input.throughput);
