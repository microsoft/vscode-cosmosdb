/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { lstatSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileSha256 } from '../../skills/cosmosdb-migration/scripts/freshness.mjs';

export const temporaryWorkspace = () => mkdtempSync(join(realpathSync(tmpdir()), 'migration-eval-'));

export function fileStamp(file) {
    return `${lstatSync(file).mode & 0o111}:${fileSha256(file)}`;
}

export function snapshot(root) {
    const entries = new Map();
    function walk(relative) {
        const file = join(root, relative);
        const stat = lstatSync(file);
        if (stat.isDirectory()) {
            entries.set(relative, 'directory');
            for (const name of readdirSync(file)) walk(relative ? `${relative}/${name}` : name);
        } else {
            assert.ok(stat.isFile(), `Unexpected link or special file: ${relative}`);
            entries.set(relative, fileStamp(file));
        }
    }
    walk('');
    return entries;
}

// Scope the comparison to reusable memory: autonomous phases still write checkpoints and phase artifacts.
export function snapshotMigrationMemory(workspace) {
    const root = join(workspace, '.cosmosdb-migration');
    const entries = new Map();
    const stat = lstatSync(root, { throwIfNoEntry: false });
    if (!stat) return entries;
    assert.ok(stat.isDirectory(), 'Expected a regular migration directory');
    for (const name of ['memory.md', 'memory-models']) {
        const path = join(root, name);
        if (!lstatSync(path, { throwIfNoEntry: false })) continue;
        for (const [child, stamp] of snapshot(path)) entries.set(child ? `${name}/${child}` : name, stamp);
    }
    return entries;
}
