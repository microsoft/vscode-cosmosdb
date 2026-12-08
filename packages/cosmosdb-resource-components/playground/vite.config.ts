/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    plugins: [react()],
    resolve: {
        dedupe: ['react', 'react-dom', '@fluentui/react-components'],
    },
    server: {
        host: '127.0.0.1',
        fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
    },
    build: {
        outDir: '../playground-dist',
        emptyOutDir: true,
    },
});
