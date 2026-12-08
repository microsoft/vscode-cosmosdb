/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    buildArmCreateContainerBody,
    buildArmCreateDatabaseBody,
    buildSdkCreateContainerBodies,
    buildSdkCreateDatabaseBody,
    createAllPropertiesIndexedPolicy,
    createNoPropertiesIndexedPolicy,
    DEFAULT_ARM_API_VERSION,
    sqlContainerPath,
    sqlDatabasePath,
    type CreateContainerInput,
    type CreateDatabaseInput,
} from '../../../src/nosql/core/index.js';

interface ArmCall {
    method: string;
    path: string;
    apiVersion: string;
    body: unknown;
}
interface SdkCall {
    fn: string;
    args: unknown[];
}
interface Scenario {
    name: string;
    operation: 'createDatabase' | 'createContainer';
    packageInput: CreateDatabaseInput | CreateContainerInput;
    arm: ArmCall[];
    sdk: SdkCall[];
}

const golden = JSON.parse(
    readFileSync(new URL('../fixtures/golden/explorer-payloads.json', import.meta.url), 'utf8'),
) as { allPropertiesIndexed: unknown; sharedDatabaseDefault: unknown; scenarios: Scenario[] };

// Explorer's SDK arguments were captured through JSON, which drops `undefined` members.
const normalize = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const account = { subscriptionId: 'sub', resourceGroup: 'rg', accountName: 'acct' };

describe('payload parity with Data Explorer (golden fixtures)', () => {
    it('uses the same default indexing policies', () => {
        expect(createAllPropertiesIndexedPolicy()).toEqual(golden.allPropertiesIndexed);
        expect(createNoPropertiesIndexedPolicy()).toEqual(golden.sharedDatabaseDefault);
    });

    describe.each(golden.scenarios.map((scenario) => [scenario.name, scenario] as const))('%s', (_name, scenario) => {
        it('builds identical ARM requests', () => {
            if (scenario.operation === 'createDatabase') {
                const input = scenario.packageInput as CreateDatabaseInput;
                // oxlint-disable-next-line vitest/no-conditional-expect
                expect(scenario.arm).toHaveLength(1);
                // oxlint-disable-next-line vitest/no-conditional-expect
                expect(scenario.arm[0]).toEqual({
                    method: 'PUT',
                    path: sqlDatabasePath(account, input.databaseId),
                    apiVersion: DEFAULT_ARM_API_VERSION,
                    body: normalize(buildArmCreateDatabaseBody(input)),
                });
                return;
            }
            const input = scenario.packageInput as CreateContainerInput;
            const expected: ArmCall[] = [];
            if (input.database.isNew) {
                expected.push({
                    method: 'PUT',
                    path: sqlDatabasePath(account, input.database.id),
                    apiVersion: DEFAULT_ARM_API_VERSION,
                    body: normalize(buildArmCreateDatabaseBody({ databaseId: input.database.id })),
                });
            }
            expected.push({
                method: 'PUT',
                path: sqlContainerPath(account, input.database.id, input.containerId),
                apiVersion: DEFAULT_ARM_API_VERSION,
                body: normalize(buildArmCreateContainerBody(input)),
            });
            expect(scenario.arm).toEqual(expected);
        });

        it('builds identical SDK requests', () => {
            if (scenario.operation === 'createDatabase') {
                const input = scenario.packageInput as CreateDatabaseInput;
                // oxlint-disable-next-line vitest/no-conditional-expect
                expect(scenario.sdk).toEqual([
                    { fn: 'databases.create', args: [normalize(buildSdkCreateDatabaseBody(input))] },
                ]);
                return;
            }
            const { databaseBody, containerBody } = buildSdkCreateContainerBodies(
                scenario.packageInput as CreateContainerInput,
            );
            expect(scenario.sdk).toEqual([
                { fn: 'databases.createIfNotExists', args: [normalize(databaseBody)] },
                { fn: 'containers.create', args: [normalize(containerBody), {}] },
            ]);
        });
    });
});
