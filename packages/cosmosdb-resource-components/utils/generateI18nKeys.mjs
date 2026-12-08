/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Generates src/<entry>/core/strings/en.generated.ts from src/<entry>/core/strings/en/Resources.json for every entry
 * (`nosql`, `cassandra`, ...) that has one.
 *
 * Mirrors Data Explorer's `utils/generateI18nKeys.mjs`: Resources.json is the source of truth (so the
 * localization pipeline can add `<locale>/Resources.json` files), and a typed TypeScript table is generated
 * from it. The package does not use i18next at runtime; nested keys are flattened to dot-notation
 * (`addCollection.collectionIdLabel`) and `{{placeholder}}` syntax is preserved for `format()`.
 *
 * Usage:  node utils/generateI18nKeys.mjs
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ENTRIES = readdirSync(resolve(ROOT, 'src'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => existsSync(resolve(ROOT, `src/${name}/core/strings/en/Resources.json`)));

const flatten = (node, prefix, out) => {
    for (const [key, value] of Object.entries(node)) {
        if (!/^[A-Za-z0-9_]+$/.test(key)) {
            throw new Error(`Invalid key segment "${key}" under "${prefix || '<root>'}"`);
        }
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') {
            out.push([path, value]);
        } else if (value && typeof value === 'object' && !Array.isArray(value)) {
            flatten(value, path, out);
        } else {
            throw new Error(`Unsupported value at "${path}": only strings and nested objects are allowed`);
        }
    }
    return out;
};

for (const name of ENTRIES) {
    const source = `src/${name}/core/strings/en/Resources.json`;
    const output = resolve(ROOT, `src/${name}/core/strings/en.generated.ts`);
    const entries = flatten(JSON.parse(readFileSync(resolve(ROOT, source), 'utf-8')), '', []);

    const banner = `\
// -----------------------------------------------------------------
// THIS FILE IS AUTO-GENERATED — DO NOT EDIT BY HAND
// Source:      ${source}
// Regenerate:  npm run generate:i18n-keys
// -----------------------------------------------------------------
`;

    const body = `/** English strings, flattened to dot-notation keys. \`{{name}}\` placeholders are filled by \`format()\`. */
export const en = {
${entries.map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join('\n')}
} as const;

export type StringKey = keyof typeof en;
export type StringTable = Record<StringKey, string>;
export type StringOverrides = Partial<StringTable>;
`;

    writeFileSync(output, banner + body, 'utf-8');
    // eslint-disable-next-line no-console
    console.log(`Generated ${output} (${entries.length} strings)`);
}
