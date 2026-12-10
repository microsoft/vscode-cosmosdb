/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';
import { defineConfig } from 'vitest/config';

const __dirname = import.meta.dirname;

export default defineConfig({
    // Vite's built-in esbuild transform handles the automatic JSX runtime for the React component
    // tests (driven by the `jsx: react-jsx` compiler option), so no extra React plugin is needed.
    // React component tests opt into a DOM environment per-file via a `// @vitest-environment jsdom`
    // docblock; everything else runs in the default node environment.
    resolve: {
        alias: {
            vscode: path.resolve(__dirname, 'src/__mocks__/vscode.ts'),
            '@azure/cosmosdb-nosql-language-service': path.resolve(
                __dirname,
                'packages/nosql-language-service/src/index.ts',
            ),
            '@azure/cosmosdb-resource-components/nosql': path.resolve(
                __dirname,
                'packages/cosmosdb-resource-components/src/nosql/index.ts',
            ),
            '@azure/cosmosdb-resource-components/cassandra': path.resolve(
                __dirname,
                'packages/cosmosdb-resource-components/src/cassandra/index.ts',
            ),
            '@azure/cosmosdb-resource-components/mongo': path.resolve(
                __dirname,
                'packages/cosmosdb-resource-components/src/mongo/index.ts',
            ),
            '@azure/cosmosdb-resource-components/gremlin': path.resolve(
                __dirname,
                'packages/cosmosdb-resource-components/src/gremlin/index.ts',
            ),
            '@azure/cosmosdb-resource-components/tables': path.resolve(
                __dirname,
                'packages/cosmosdb-resource-components/src/tables/index.ts',
            ),
            '@azure/cosmosdb-schema-analyzer/json': path.resolve(
                __dirname,
                'packages/schema-analyzer/src/json/index.ts',
            ),
            '@azure/cosmosdb-schema-analyzer/bson': path.resolve(
                __dirname,
                'packages/schema-analyzer/src/bson/index.ts',
            ),
            '@azure/cosmosdb-schema-analyzer': path.resolve(__dirname, 'packages/schema-analyzer/src/index.ts'),
        },
    },
    test: {
        globals: true,
        server: {
            deps: {
                // `@microsoft/vscode-ext-webview-fluentui` is ESM and imports named exports such as
                // `createDarkTheme` from `@fluentui/react-components`, which resolves to CommonJS under Node.
                // Left external, importing it throws `Named export 'createDarkTheme' not found`; inlining lets
                // Vite transform the package so its CommonJS interop applies.
                inline: ['@microsoft/vscode-ext-webview-fluentui'],
            },
        },
        deps: {
            optimizer: {
                ssr: {
                    // `@microsoft/vscode-ext-webview` ships CommonJS and `require`s `vscode` from its host
                    // entry. Pre-bundling it with esbuild rewrites those internal `require()` calls so the
                    // `vscode` alias above resolves to the test mock instead of hitting Node's resolver.
                    enabled: true,
                    include: [
                        '@microsoft/vscode-ext-webview',
                        '@microsoft/vscode-ext-webview/host',
                        '@microsoft/vscode-ext-webview/react',
                        '@microsoft/vscode-ext-webview/webview',
                    ],
                },
            },
        },
        // Node is the default for the bulk of the suite. React component tests opt into a DOM
        // environment per-file via a `// @vitest-environment jsdom` docblock at the top of the file.
        environment: 'node',
        include: [
            'src/**/*.test.ts',
            'src/**/*.test.tsx',
            'packages/*/src/**/*.test.ts',
            'packages/*/src/**/*.test.tsx',
        ],
        setupFiles: ['./vitest.setup.ts'],
        testTimeout: 15_000,
        coverage: {
            reporter: ['text', 'cobertura', 'html'],
        },
    },
});
