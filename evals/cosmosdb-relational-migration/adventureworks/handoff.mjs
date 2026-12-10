/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { snapshotMigrationMemory } from '../../cosmosdb-migration/workspace.mjs';
import { sha256 } from './checkpoints.mjs';

const migration = '.cosmosdb-migration/';

export function captureHandoffBaseline(workspace) {
    assert.ok(lstatSync(workspace).isDirectory(), 'Handoff input must be a regular directory');
    const files = {};
    for (const entry of readdirSync(workspace, { recursive: true, withFileTypes: true })) {
        assert.ok(!entry.isSymbolicLink(), 'Handoff input must not contain symlinks');
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        files[relative(workspace, path).split(sep).join('/')] = sha256(readFileSync(path));
    }
    return {
        files,
        memory: snapshotMigrationMemory(workspace),
        project: JSON.parse(readFileSync(join(workspace, migration, 'project.json'), 'utf8')),
    };
}

function checkUnchangedFields(before, after, mutable, label) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (!mutable.includes(key)) assert.deepEqual(after[key], before[key], `Changed handoff ${label} ${key}`);
    }
}

export function checkHandoffBoundary(workspace, baseline) {
    assert.ok(baseline, 'Handoff grading requires the host-captured conversion baseline');
    const actual = captureHandoffBaseline(workspace);
    assert.deepEqual(actual.memory, baseline.memory, 'Changed autonomous migration memory');
    const projectPath = `${migration}project.json`;
    const outputs = new Set([`${migration}code-migration-plan.md`, `${migration}code-migration-manifest.json`]);
    for (const [path, hash] of Object.entries(baseline.files)) {
        if (path !== projectPath) assert.equal(actual.files[path], hash, `Changed handoff input: ${path}`);
    }
    for (const path of Object.keys(actual.files)) {
        assert.ok(path in baseline.files || outputs.has(path), `Out-of-phase handoff artifact: ${path}`);
    }
    checkUnchangedFields(baseline.project, actual.project, ['execution', 'phases'], 'project');
    checkUnchangedFields(baseline.project.phases, actual.project.phases, ['codeMigration'], 'phase');
}
