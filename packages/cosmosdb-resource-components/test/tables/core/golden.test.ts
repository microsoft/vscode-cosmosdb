/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    buildArmCreateTableBody,
    buildCreateTableInput,
    buildSdkCreateTableBodies,
    createInitialTableFormState,
    validateTableForm,
    type AccountSnapshot,
    type TableFormContext,
    type TableFormState,
} from '../../../src/tables/core/index.js';

interface GoldenCase {
    name: string;
    account: Partial<AccountSnapshot>;
    tablesDbShared: boolean;
    state: Partial<TableFormState>;
    armTableBody: unknown;
    sdkDatabaseBody: unknown;
    sdkContainerBody: unknown;
}

const { cases } = JSON.parse(
    readFileSync(new URL('../fixtures/golden/explorer-payloads.json', import.meta.url), 'utf8'),
) as { cases: GoldenCase[] };

// JSON round trip: the wire body, with undefined values dropped and key order kept.
const wire = (value: unknown): string => JSON.stringify(JSON.parse(JSON.stringify(value)));

const contextFor = (golden: GoldenCase): TableFormContext => ({
    account: {
        apiKind: 'Tables',
        capabilities: ['EnableTable'],
        enableFreeTier: false,
        locationCount: 1,
        readLocationCount: 1,
        enableMultipleWriteLocations: false,
        enableAnalyticalStorage: false,
        disableLocalAuth: false,
        workloadType: 'None',
        ...golden.account,
    },
    tablesDb: golden.tablesDbShared
        ? {
              exists: true,
              isShared: true,
              isSharedKnown: true,
              offer: { id: 'o', manualThroughput: 400, offerReplacePending: false },
          }
        : { exists: false, isShared: false, isSharedKnown: true },
    tables: [],
});

describe('golden Data Explorer Tables payloads (form state → bodies)', () => {
    it.each(cases.map((golden) => [golden.name, golden] as const))('%s', (_name, golden) => {
        const context = contextFor(golden);
        const state: TableFormState = { ...createInitialTableFormState(context), ...golden.state };
        expect(validateTableForm(state, context).isValid).toBe(true);
        const input = buildCreateTableInput(state, context);
        expect(wire(buildArmCreateTableBody(input))).toBe(JSON.stringify(golden.armTableBody));
        const { databaseBody, containerBody } = buildSdkCreateTableBodies(input);
        expect(wire(databaseBody)).toBe(JSON.stringify(golden.sdkDatabaseBody));
        expect(wire(containerBody)).toBe(JSON.stringify(golden.sdkContainerBody));
    });

    it('no body carries fullTextPolicy (F4), vector, unique-key or analytical-store fields, and ARM has only the id', () => {
        for (const golden of cases) {
            const input = buildCreateTableInput(
                { ...createInitialTableFormState(contextFor(golden)), ...golden.state },
                contextFor(golden),
            );
            expect(Object.keys(buildArmCreateTableBody(input).properties.resource)).toEqual(['id']);
            const container = buildSdkCreateTableBodies(input).containerBody;
            for (const key of ['fullTextPolicy', 'vectorEmbeddingPolicy', 'uniqueKeyPolicy', 'analyticalStorageTtl']) {
                expect(container).not.toHaveProperty(key);
            }
        }
    });
});
