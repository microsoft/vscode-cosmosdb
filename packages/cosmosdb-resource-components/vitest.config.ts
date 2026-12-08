/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        dedupe: ['react', 'react-dom'],
    },
    test: {
        include: ['test/**/*.test.{ts,tsx}'],
        environment: 'node',
        minWorkers: 1,
        maxWorkers: 2,
        testTimeout: 15_000,
    },
});
