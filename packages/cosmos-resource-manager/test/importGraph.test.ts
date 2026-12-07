/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = fileURLToPath(new URL('../src', import.meta.url));
const ENTRIES = ['nosql', 'cassandra', 'mongo', 'gremlin', 'tables'].filter((entry) =>
    existsSync(join(srcDir, entry, 'index.ts')),
);
const IMPORT = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

/** Walks relative imports from an entry and returns every bare (package) specifier and every source file reached. */
const walk = (entry: string): { packages: Set<string>; files: Set<string> } => {
    const packages = new Set<string>();
    const files = new Set<string>();
    const visit = (file: string) => {
        if (files.has(file)) {
            return;
        }
        files.add(file);
        for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
            const specifier = match[1] ?? match[2];
            if (!specifier.startsWith('.')) {
                packages.add(specifier);
                continue;
            }
            const base = resolve(dirname(file), specifier).replace(/\.js$/, '');
            const target = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((candidate) =>
                existsSync(candidate),
            );
            if (!target) {
                throw new Error(`Cannot resolve ${specifier} from ${file}`);
            }
            visit(target);
        }
    };
    visit(join(srcDir, entry));
    return { packages, files };
};

/** First folder under src (`shared`, `nosql`, `cassandra`, `mongo`, `gremlin`, `tables`). */
const topFolder = (file: string): string => relative(srcDir, file).split(sep)[0];

const isFluentV8 = (specifier: string) => specifier === '@fluentui/react' || specifier.startsWith('@fluentui/react/');
const isCosmosSdk = (specifier: string) => specifier === '@azure/cosmos' || specifier.startsWith('@azure/cosmos/');

describe('import graphs', () => {
    it('the shared core reaches no third-party packages', () => {
        expect([...walk('shared/core/index.ts').packages]).toEqual([]);
    });

    describe.each(ENTRIES)('/%s', (entry) => {
        it('core reaches no third-party packages', () => {
            expect([...walk(`${entry}/core/index.ts`).packages]).toEqual([]);
        });

        it('is Fluent UI v9 only and never reaches the Cosmos SDK', () => {
            const packages = [...walk(`${entry}/index.ts`).packages];
            expect(packages.filter((specifier) => isCosmosSdk(specifier) || isFluentV8(specifier))).toEqual([]);
            expect(packages.sort()).toEqual(['@fluentui/react-components', '@fluentui/react-icons', 'react']);
        });

        it('reaches only its own folder and src/shared', () => {
            const folders = new Set([...walk(`${entry}/index.ts`).files].map(topFolder));
            expect([...folders].sort()).toEqual([entry, 'shared'].sort());
        });
    });
});
