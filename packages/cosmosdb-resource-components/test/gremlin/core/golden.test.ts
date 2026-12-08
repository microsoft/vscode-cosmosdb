/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    buildArmCreateDatabaseBody,
    buildArmCreateGraphBody,
    buildSdkCreateGraphBodies,
    type CreateGraphInput,
} from '../../../src/gremlin/core/index.js';

interface GoldenCase {
    name: string;
    input: CreateGraphInput;
    armDatabase?: unknown;
    armGraph: unknown;
    sdkDatabase: unknown;
    sdkContainer: unknown;
}

const { cases } = JSON.parse(
    readFileSync(new URL('../fixtures/golden/explorer-payloads.json', import.meta.url), 'utf8'),
) as { cases: GoldenCase[] };

// JSON round trip: the wire body, with undefined values dropped and key order kept.
const wire = (value: unknown): string => JSON.stringify(JSON.parse(JSON.stringify(value)));

describe('golden Data Explorer Gremlin payloads', () => {
    it.each(cases.map((golden) => [golden.name, golden] as const))('%s', (_name, golden) => {
        expect(wire(buildArmCreateGraphBody(golden.input))).toBe(JSON.stringify(golden.armGraph));
        const { databaseBody, containerBody } = buildSdkCreateGraphBodies(golden.input);
        expect(wire(databaseBody)).toBe(JSON.stringify(golden.sdkDatabase));
        expect(wire(containerBody)).toBe(JSON.stringify(golden.sdkContainer));
        if (golden.armDatabase) {
            // oxlint-disable-next-line vitest/no-conditional-expect
            expect(wire(buildArmCreateDatabaseBody({ databaseId: golden.input.database.id }))).toBe(
                JSON.stringify(golden.armDatabase),
            );
        }
    });

    it('no body carries fullTextPolicy, vector, unique-key or analytical-store fields (F5, K10)', () => {
        for (const golden of cases) {
            const bodies = [
                buildArmCreateGraphBody(golden.input).properties.resource,
                buildSdkCreateGraphBodies(golden.input).containerBody,
            ];
            for (const body of bodies) {
                for (const key of [
                    'fullTextPolicy',
                    'vectorEmbeddingPolicy',
                    'uniqueKeyPolicy',
                    'analyticalStorageTtl',
                ]) {
                    expect(body).not.toHaveProperty(key);
                }
            }
        }
    });
});
