/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IndexingPolicy } from '../types/resources.js';

/** Default indexing policy. Returns a fresh object (Data Explorer mutates a shared constant). */
export const createAllPropertiesIndexedPolicy = (): IndexingPolicy => ({
    indexingMode: 'consistent',
    automatic: true,
    includedPaths: [
        {
            path: '/*',
            indexes: [
                { kind: 'Range', dataType: 'Number', precision: -1 },
                { kind: 'Range', dataType: 'String', precision: -1 },
            ],
        },
    ],
    excludedPaths: [],
});

/** "Indexing off" policy offered for free-tier accounts creating a container in a shared-throughput database. */
export const createNoPropertiesIndexedPolicy = (): IndexingPolicy => ({
    indexingMode: 'consistent',
    automatic: true,
    includedPaths: [],
    excludedPaths: [{ path: '/*' }],
});
