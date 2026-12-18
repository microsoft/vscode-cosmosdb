/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apis = ['nosql', 'cassandra', 'mongo', 'gremlin', 'tables'] as const;

const importSpecifiers = (source: string): string[] =>
    [...source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);

/** Every bare (non-relative) module the entry loads at runtime, following relative imports. */
const bareImportsOf = (entry: string): Set<string> => {
    const bare = new Set<string>();
    const visited = new Set<string>();
    const queue = [entry];
    while (queue.length > 0) {
        const file = queue.pop()!;
        if (visited.has(file)) {
            continue;
        }
        visited.add(file);
        const source = readFileSync(file, 'utf8');
        for (const specifier of importSpecifiers(source)) {
            if (!specifier.startsWith('.')) {
                bare.add(specifier);
                continue;
            }
            const target = resolve(dirname(file), specifier.replace(/\.js$/, ''));
            const resolved = [`${target}.ts`, `${target}.tsx`, resolve(target, 'index.ts')].find((path) =>
                existsSync(path),
            );
            expect(resolved, `${specifier} imported by ${file}`).toBeDefined();
            queue.push(resolved!);
        }
    }
    return bare;
};

describe('headless entries', () => {
    const pkg = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8'));

    it.each(apis)('%s/headless loads no React or Fluent UI', (api) => {
        const bare = [...bareImportsOf(resolve(packageRoot, 'src', api, 'headless.ts'))];

        expect(bare.filter((name) => /^(react|react-dom|@fluentui\/)/.test(name))).toEqual([]);
    });

    it.each(apis)('%s/headless is exported with matching type resolution', (api) => {
        expect(pkg.exports[`./${api}/headless`]).toEqual({
            types: `./dist/${api}/headless.d.ts`,
            import: `./dist/${api}/headless.js`,
            default: `./dist/${api}/headless.js`,
        });
        expect(pkg.typesVersions['*'][`${api}/headless`]).toEqual([`./dist/${api}/headless.d.ts`]);
    });
});
