/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    buildArmCreateCollectionBody,
    buildArmCreateDatabaseBody,
    buildMongoProxyCreateCollectionRequest,
    type CreateCollectionInput,
} from '../../../src/mongo/core/index.js';

interface GoldenCase {
    name: string;
    input: CreateCollectionInput;
    arm: unknown;
    proxy: unknown;
    database?: unknown;
}

const { cases } = JSON.parse(
    readFileSync(new URL('../fixtures/golden/explorer-payloads.json', import.meta.url), 'utf8'),
) as { cases: GoldenCase[] };

describe('golden Data Explorer Mongo payloads', () => {
    it.each(cases.map((golden) => [golden.name, golden] as const))('%s', (_name, golden) => {
        // JSON round trip: the wire body, with undefined values dropped and key order kept.
        const wire = (value: unknown) => JSON.parse(JSON.stringify(value));
        expect(JSON.stringify(buildArmCreateCollectionBody(golden.input))).toBe(JSON.stringify(golden.arm));
        expect(wire(buildMongoProxyCreateCollectionRequest(golden.input))).toEqual(golden.proxy);
        if (golden.database) {
            // oxlint-disable-next-line vitest/no-conditional-expect
            expect(wire(buildArmCreateDatabaseBody({ databaseId: golden.input.database.id }))).toEqual(golden.database);
        }
    });

    it('never sends the wildcard index or the analytical store to the proxy (K3)', () => {
        const request = buildMongoProxyCreateCollectionRequest(cases[0].input);
        expect(request).not.toHaveProperty('indexes');
        expect(request).not.toHaveProperty('analyticalStorageTtl');
        expect(request).not.toHaveProperty('wildcardIndex');
    });

    it('does not share the wildcard index arrays between bodies', () => {
        const first = buildArmCreateCollectionBody(cases[0].input);
        first.properties.resource.indexes![0].key.keys.push('mutated');
        expect(buildArmCreateCollectionBody(cases[0].input).properties.resource.indexes![0].key.keys).toEqual(['$**']);
    });
});
