/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    computeRUUsagePriceHourly,
    createTranslator,
    en,
    mergeStrings,
    format,
    parseUniqueKeys,
} from '../../../src/nosql/core/index.js';

const coreDir = fileURLToPath(new URL('../../../src/nosql/core', import.meta.url));
const listFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? listFiles(full) : [full];
    });

describe('core import boundary', () => {
    it('never imports React, Fluent UI, the Cosmos SDK or non-core package folders', () => {
        const thirdParty = /from\s+["'](react|react-dom|@fluentui\/[^"']+|@azure\/cosmos)["']/;
        // Relative imports may only reach this core or the shared core.
        const outsideCore = /from\s+["'](?!(?:\.\.\/){2,3}shared\/core\/)(\.\.\/\.\.\/[^"']+)["']/;
        const offenders = listFiles(coreDir)
            .filter((file) => file.endsWith('.ts'))
            .filter((file) => {
                const source = readFileSync(file, 'utf8');
                return thirdParty.test(source) || outsideCore.test(source);
            });
        expect(offenders).toEqual([]);
    });
});

describe('pricing parity', () => {
    it("matches Data Explorer's hourly RU pricing", () => {
        const base = { serverId: undefined, numberOfRegions: 1, multimasterEnabled: false };
        expect(computeRUUsagePriceHourly({ ...base, requestUnits: 400, isAutoscale: false })).toBe(0.032);
        expect(computeRUUsagePriceHourly({ ...base, requestUnits: 4000, isAutoscale: true })).toBe(0.48);
        expect(
            computeRUUsagePriceHourly({ ...base, serverId: 'mooncake', requestUnits: 400, isAutoscale: false }),
        ).toBe(0.204);
        expect(
            computeRUUsagePriceHourly({
                serverId: undefined,
                numberOfRegions: 3,
                multimasterEnabled: true,
                requestUnits: 400,
                isAutoscale: false,
            }),
        ).toBe(0.192);
    });
});

describe('unique keys', () => {
    it("parses comma-separated paths and keeps Data Explorer's empty-entry behaviour", () => {
        expect(parseUniqueKeys([])).toBeUndefined();
        expect(parseUniqueKeys(['', '/a, /b', '/c'])).toEqual({
            uniqueKeys: [{ paths: ['/a', '/b'] }, { paths: ['/c'] }],
        });
        expect(parseUniqueKeys([''])).toEqual({ uniqueKeys: [] });
    });

    it('drops whitespace-only paths and rows', () => {
        expect(parseUniqueKeys(['/a, ,/b', '   '])).toEqual({ uniqueKeys: [{ paths: ['/a', '/b'] }] });
    });
});

describe('strings', () => {
    it('formats Data Explorer style placeholders and applies host overrides', () => {
        expect(format('{{a}} and {{ b }} and {{c}}', { a: 1, b: 'two' })).toBe('1 and two and {{c}}');
        const t = createTranslator({ 'common.create': 'Erstellen', 'common.cancel': '' });
        expect(t('common.create')).toBe('Erstellen');
        expect(t('common.cancel')).toBe(en['common.cancel']);
        expect(t('operations.createdDatabase', { databaseId: 'db' })).toBe('Successfully created database db');
    });

    it('applies overrides of the deprecated createContainer.* design keys to their setup.* keys', () => {
        const t = createTranslator({ 'createContainer.change': 'Edit', 'createContainer.done': 'OK' });
        expect(t('setup.change')).toBe('Edit');
        expect(t('setup.done')).toBe('OK');
        expect(t('setup.editing')).toBe(en['setup.editing']);
        const both = createTranslator({ 'createContainer.change': 'Edit', 'setup.change': 'Modify' });
        expect(both('setup.change')).toBe('Modify');
        expect(mergeStrings(en, { 'createContainer.databaseName': 'DB' })['setup.databaseName']).toBe('DB');
    });
});
