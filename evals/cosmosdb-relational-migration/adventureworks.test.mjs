/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { filterStimuli, loadEvalSpec } from '@microsoft/vally';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { acceptedTrial, handoffSpec, runHandoff } from '../../scripts/eval-handoff.mjs';
import { resolveEvalSelection } from '../../scripts/eval-options.mjs';
import { checkPhaseCompletions } from '../../skills/cosmosdb-migration/scripts/check-phase-completion.mjs';
import { buildFreshnessManifest } from '../../skills/cosmosdb-migration/scripts/freshness.mjs';
import { sourceFilesHash } from '../../skills/cosmosdb-migration/scripts/validate-source-evidence.mjs';
import {
    applicationSnapshot,
    checkAdventureWorks,
    checkAdventureWorksInventory,
    checkControllerCoverage,
    checkInferenceEvidence,
    checkPlanningBoundary,
    checkPhaseBoundary,
} from './adventureworks/check-artifacts.mjs';
import {
    analyticalPhases,
    checkpointRoot,
    materializePrerequisites,
    phaseOrder,
    prerequisiteStages,
    readCheckpoint,
    sha256,
} from './adventureworks/checkpoints.mjs';
import { captureHandoffBaseline, checkHandoffBoundary } from './adventureworks/handoff.mjs';
import { judgeEvidenceGroups } from './adventureworks/judge-evidence.mjs';
import { checkPlanTasks } from './adventureworks/plan-contract.mjs';
import { fetchSample, verifySample } from './adventureworks/sample.mjs';
import { setupAdventureWorks, workloadContent } from './adventureworks/setup.mjs';
import { reviewedDdlV2 } from './ddl-inventory-fixture.mjs';

const ddl = fileURLToPath(new URL('./adventureworks/AdventureworksLT.sql', import.meta.url));

function temporary(t) {
    const root = mkdtempSync(join(tmpdir(), 'adventureworks-eval-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

function schemaInventory() {
    return JSON.parse(
        readFileSync(
            new URL(
                './adventureworks/checkpoints/preflight/phases/1-discovery/preflight-manifest.json',
                import.meta.url,
            ),
            'utf8',
        ),
    ).sourceInventory;
}

const taskPlan = `# Plan
## Ordered Changes
- [ ] CM-01 (pending): Implement the selected protocol.
  - Depends on: none.
  - Done when: The selected primitive and recovery behavior are implemented.
- [ ] CM-02 (pending): Verify behavior in the isolated test environment.
  - Depends on: CM-01.
  - Done when: Required fault and parity tests pass.
## Operational Handoff
- [ ] OP-01 (pending): Verify production readiness.
  - Depends on: CM-02.
  - Done when: Production configuration and writer inventory are verified.
`;

test('plan task grading rejects omitted prerequisites, cycles and premature execution claims', () => {
    assert.equal(checkPlanTasks(taskPlan).size, 3);
    for (const [name, changed] of [
        [
            'missing tasks',
            taskPlan.replace(
                /## Ordered Changes[\s\S]*?## Operational Handoff/,
                '## Ordered Changes\nImplementation later.\n## Operational Handoff',
            ),
        ],
        ['unknown dependency', taskPlan.replace('Depends on: CM-01.', 'Depends on: CM-99.')],
        ['self dependency', taskPlan.replace('Depends on: CM-01.', 'Depends on: CM-02.')],
        ['cycle', taskPlan.replace('Depends on: none.', 'Depends on: CM-02.')],
        ['production gating code', taskPlan.replace('Depends on: CM-01.', 'Depends on: OP-01.')],
        ['missing dependencies', taskPlan.replace('  - Depends on: none.\n', '')],
        ['missing condition', taskPlan.replace('  - Done when: Required fault and parity tests pass.\n', '')],
        ['duplicate task ID', taskPlan.replace('CM-02 (pending)', 'CM-01 (pending)')],
        ['claimed execution', taskPlan.replace('[ ] CM-01 (pending)', '[x] CM-01 (complete)')],
    ]) {
        assert.throws(() => checkPlanTasks(changed), undefined, name);
    }
    assert.equal(
        checkPlanTasks(taskPlan + '\n```md\n- [x] OP-999 (complete): Illustrative example only\n```\n').size,
        3,
    );
});

test('handoff baseline freezes fresh artifacts, project identity and predecessor freshness', (t) => {
    const root = temporary(t);
    const migration = join(root, '.cosmosdb-migration');
    mkdirSync(join(migration, 'phases/3-schema-conversion'), { recursive: true });
    writeFileSync(join(migration, 'phases/3-schema-conversion/model.json'), '{"fresh":"not a checked-in model"}');
    const project = {
        name: 'fresh',
        userMetadata: { preserve: true },
        userPreferences: ['keep'],
        execution: { runId: 'conversion' },
        freshness: { conversion: 'original' },
        phases: { schemaConversion: { status: 'complete' }, codeMigration: { status: 'not-started' } },
    };
    const path = join(migration, 'project.json');
    writeFileSync(path, JSON.stringify(project));
    const baseline = captureHandoffBaseline(root);
    project.phases.codeMigration.status = 'complete';
    project.execution.runId = 'planning';
    writeFileSync(path, JSON.stringify(project));
    writeFileSync(join(migration, 'code-migration-plan.md'), taskPlan);
    checkHandoffBoundary(root, baseline);
    assert.throws(() => checkHandoffBoundary(root), /host-captured/);
    writeFileSync(path, JSON.stringify({ ...project, migrationInstructions: 'Use this plan for future migrations.' }));
    assert.throws(() => checkHandoffBoundary(root, baseline), /Changed handoff project migrationInstructions/);
    writeFileSync(
        path,
        JSON.stringify({ ...project, phases: { ...project.phases, assessment: { status: 'not-started' } } }),
    );
    assert.throws(() => checkHandoffBoundary(root, baseline), /Changed handoff phase assessment/);
    for (const [key, replacement] of [
        ['userMetadata', { preserve: false }],
        ['userPreferences', ['changed']],
    ]) {
        const changedProject = structuredClone(project);
        changedProject[key] = replacement;
        writeFileSync(path, JSON.stringify(changedProject));
        assert.throws(() => checkHandoffBoundary(root, baseline), new RegExp(`Changed handoff project ${key}`));
        delete changedProject[key];
        writeFileSync(path, JSON.stringify(changedProject));
        assert.throws(() => checkHandoffBoundary(root, baseline), new RegExp(`Changed handoff project ${key}`));
    }
    writeFileSync(path, JSON.stringify(project));
    project.freshness.conversion = 'rebased';
    writeFileSync(path, JSON.stringify(project));
    assert.throws(() => checkHandoffBoundary(root, baseline), /freshness/);
    project.freshness.conversion = 'original';
    writeFileSync(path, JSON.stringify(project));
    writeFileSync(join(migration, 'phases/3-schema-conversion/model.json'), '{"fixture":"substitution"}');
    assert.throws(() => checkHandoffBoundary(root, baseline), /Changed handoff input/);
});

test('handoff refuses skipped or failed grading even when the process succeeds', (t) => {
    const root = temporary(t);
    const path = join(root, 'results.jsonl');
    writeFileSync(path, JSON.stringify({ type: 'run-summary', passed: true }) + '\n');
    assert.throws(() => acceptedTrial(root), /exactly one trial/);
    writeFileSync(
        path,
        JSON.stringify({ type: 'trial-result', status: 'success', gradeResult: { passed: false } }) + '\n',
    );
    assert.throws(() => acceptedTrial(root), /required grader/);
});

test('autonomous handoff keeps the supplied notebook and model snapshots unchanged', (t) => {
    const app = temporary(t);
    const migration = join(app, '.cosmosdb-migration');
    const models = join(migration, 'memory-models');
    const notebook = join(migration, 'memory.md');
    const model = join(models, 'reviewed.json');
    mkdirSync(models, { recursive: true });
    writeFileSync(join(migration, 'project.json'), '{"phases":{}}');
    writeFileSync(notebook, 'Original decision\n');
    writeFileSync(model, '{"version":1}\n');
    const baseline = captureHandoffBaseline(app);
    writeFileSync(join(migration, 'code-migration-plan.md'), taskPlan);
    checkHandoffBoundary(app, baseline);

    writeFileSync(notebook, 'Revised decision\n');
    assert.throws(() => checkHandoffBoundary(app, baseline), /Changed autonomous migration memory/u);
    writeFileSync(notebook, 'Original decision\n');
    rmSync(model);
    assert.throws(() => checkHandoffBoundary(app, baseline), /Changed autonomous migration memory/u);
});

test('handoff reuses phase specifications in separate bounded sessions without reference substitution', async (t) => {
    const root = temporary(t);
    const sample = fixtureSource(root);
    const original = await loadEvalSpec(join(import.meta.dirname, 'adventureworks/eval.yaml'));
    const converted = handoffSpec(original, 'schema-conversion');
    assert.equal(converted.stimuli[0].constraints.max_duration, '45m');
    assert.equal(converted.defaults.model, original.defaults.model);
    let calls = 0;
    const output = await runHandoff({
        sample,
        outputRoot: join(root, 'results'),
        async execute(_exe, args, options) {
            calls++;
            assert.equal(args[args.indexOf('--max-retries') + 1], '0');
            const spec = await loadEvalSpec(args[args.indexOf('--eval-spec') + 1]);
            assert.equal(spec.stimuli.length, 1);
            const stimulus = spec.stimuli[0];
            const app = join(args[args.indexOf('--workspace') + 1], 'main', stimulus.name, 'app');
            if (calls === 1) {
                assert.equal(stimulus.tags.phase, 'schema-conversion');
                await setupAdventureWorks(app, sample, ddl, 'provisioning');
                const summary = join(app, '.cosmosdb-migration/phases/3-schema-conversion/summary.md');
                writeFileSync(summary, readFileSync(summary, 'utf8') + '\nFresh handoff output.\n');
            } else {
                assert.equal(stimulus.tags.scenario, 'handoff-planning');
                assert.equal(spec.defaults.timeout, '20m');
                assert.deepEqual(stimulus.environment.commands, []);
                assert.deepEqual(stimulus.environment.files, [
                    { src: options.env.MIGRATION_EVAL_HANDOFF_BASELINE, dest: 'app' },
                ]);
                cpSync(options.env.MIGRATION_EVAL_HANDOFF_BASELINE, app, { recursive: true });
                const migration = join(app, '.cosmosdb-migration');
                assert.match(
                    readFileSync(join(migration, 'phases/3-schema-conversion/summary.md'), 'utf8'),
                    /Fresh handoff output/,
                );
                const projectPath = join(migration, 'project.json');
                const project = JSON.parse(readFileSync(projectPath, 'utf8'));
                project.phases.codeMigration = {
                    status: 'complete',
                    planPath: '.cosmosdb-migration/code-migration-plan.md',
                    completedAt: '2026-11-09T00:00:00.000Z',
                };
                const discovery = JSON.parse(
                    readFileSync(join(migration, 'phases/1-discovery/discovery-manifest.json'), 'utf8'),
                );
                const plan =
                    taskPlan +
                    [
                        'Overview',
                        'Affected Files',
                        'Access Pattern Migration',
                        'Configuration and Authentication',
                        'Validation',
                        'Rollback',
                    ]
                        .map((heading) => `\n## ${heading}\nSynthetic offline wiring evidence.\n`)
                        .join('') +
                    '\n## Applied Rules\nrules/model-unique-keys.md\n## Blocker Review\nNo candidate blockers.\n## Unresolved Blockers\nNone.\n';
                writeFileSync(join(migration, 'code-migration-plan.md'), plan);
                writeFileSync(
                    join(migration, 'code-migration-manifest.json'),
                    JSON.stringify({
                        version: 1,
                        mode: 'plan',
                        modelSha256: sha256(readFileSync(join(migration, 'phases/3-schema-conversion/model.json'))),
                        sdkReportSha256: sha256(JSON.stringify(discovery.sdkCompatibility, null, 2) + '\n'),
                        bestPractices: { rules: ['rules/model-unique-keys.md'], unresolvedConcerns: [] },
                        outputFiles: [],
                        blockingSteps: [],
                        validation: [],
                    }),
                );
                writeFileSync(projectPath, JSON.stringify(project));
            }
            const results = args[args.indexOf('--output-dir') + 1];
            mkdirSync(results, { recursive: true });
            writeFileSync(
                join(results, 'results.jsonl'),
                JSON.stringify({
                    type: 'trial-result',
                    status: 'success',
                    stimulus: stimulus.name,
                    itemId: String(calls),
                    model: 'offline',
                    gradeResult: { passed: true },
                }) + '\n',
            );
            return { status: 0 };
        },
    });
    assert.equal(calls, 2);
    const lineage = JSON.parse(readFileSync(join(output, 'handoff.json'), 'utf8'));
    assert.equal(lineage.status, 'passed');
    assert.equal(lineage.phases.length, 2);
    assert.match(lineage.sourceModelSha256, /^[a-f0-9]{64}$/);
    calls = 0;
    await assert.rejects(
        runHandoff({
            sample,
            outputRoot: join(root, 'failed'),
            execute() {
                calls++;
                return { status: 1 };
            },
        }),
        /later phases will not run/,
    );
    assert.equal(calls, 1);
});

test('synthetic workload fits source key domains and relationship populations', () => {
    const workload = JSON.parse(workloadContent);
    const schema = JSON.parse(readFileSync(new URL('./adventureworks/schema-contract.json', import.meta.url), 'utf8'));
    const rows = new Map(workload.tables.map((row) => [row.table, row]));
    assert.deepEqual(workload.tables.map(({ table }) => table).sort(), Object.keys(schema).sort());
    assert.match(workload.provenance, /Synthetic.*not production measurements/);
    assert.match(workload.rowSizeUnit, /1 KB = 1000 bytes/);
    assert.match(workload.rateInterpretation, /not continuous averages/);
    const keyCardinality = { BIT: 2, TINYINT: 256, SMALLINT: 2 ** 16, INT: 2 ** 32 };
    for (const [table, definition] of Object.entries(schema)) {
        const row = rows.get(table);
        assert.ok(Number.isSafeInteger(row.estimatedRows) && row.estimatedRows >= 0, table);
        assert.ok(Number.isFinite(row.estimatedAverageRowSizeKB) && row.estimatedAverageRowSizeKB > 0, table);
        for (const field of ['estimatedMonthlyGrowthPercent', 'estimatedReadTPS', 'estimatedWriteTPS']) {
            assert.ok(Number.isFinite(row[field]) && row[field] >= 0, `${table}.${field}`);
        }
        if (definition.primaryKey.length === 1) {
            const column = definition.columns.find(({ name }) => name === definition.primaryKey[0]);
            const maximum = keyCardinality[column.type];
            if (maximum !== undefined) {
                assert.ok(row.estimatedRows <= maximum, `${table}: estimated rows exceed the key domain`);
                assert.ok(
                    row.estimatedRows * (1 + row.estimatedMonthlyGrowthPercent / 100) ** 12 <= maximum,
                    `${table}: twelve-month projection exceeds the key domain`,
                );
            }
        }
        const keyReferences = definition.foreignKeys.filter((key) =>
            key.columns.every((column) => definition.primaryKey.includes(column)),
        );
        const referencedColumns = new Set(keyReferences.flatMap((key) => key.columns));
        if (definition.primaryKey.every((column) => referencedColumns.has(column))) {
            const possibleKeys = keyReferences.reduce(
                (count, key) => count * rows.get(key.referencedTable).estimatedRows,
                1,
            );
            assert.ok(
                row.estimatedRows <= possibleKeys,
                `${table}: link population exceeds available parent combinations`,
            );
        }
    }
});

test('snapshot volumetrics and root payload estimates match the workload profile', () => {
    const workload = JSON.parse(workloadContent);
    const preflight = readCheckpoint('preflight');
    const manifest = JSON.parse(
        readFileSync(join(checkpointRoot, 'preflight/phases/1-discovery/preflight-manifest.json'), 'utf8'),
    );
    assert.equal(manifest.workloadInputs[0].sha256, preflight.workloadSha256);
    const markdown = readFileSync(
        join(checkpointRoot, 'preflight/phases/1-discovery/volumetrics/volumetrics.md'),
        'utf8',
    );
    const rows = new Map(
        markdown
            .split('\n')
            .filter((line) => /^\| \d+ \|/.test(line))
            .map((line) => {
                const cells = line
                    .split('|')
                    .slice(1, -1)
                    .map((cell) => cell.trim());
                return [
                    `${cells[1]}.${cells[2]}`,
                    cells.slice(3, 8).map((cell) => {
                        const match = /^(\d+(?:\.\d+)?)%? \(estimated\)$/.exec(cell);
                        assert.ok(match, `Expected a labeled synthetic value: ${cell}`);
                        return Number(match[1]);
                    }),
                ];
            }),
    );
    assert.equal(rows.size, workload.tables.length);
    for (const row of workload.tables) {
        assert.deepEqual(
            rows.get(row.table),
            [
                row.estimatedRows,
                row.estimatedAverageRowSizeKB,
                row.estimatedMonthlyGrowthPercent,
                row.estimatedReadTPS,
                row.estimatedWriteTPS,
            ],
            row.table,
        );
    }
    const summary = readFileSync(
        join(checkpointRoot, 'schema-conversion/phases/3-schema-conversion/summary.md'),
        'utf8',
    );
    for (const domain of readCheckpoint('assessment').project.phases.assessment.domains) {
        const line = summary.split('\n').find((line) => line.startsWith(`| ${domain.name}:`));
        assert.ok(line, `Missing ${domain.name} payload estimate`);
        const cells = line
            .split('|')
            .slice(1, -1)
            .map((cell) => cell.trim());
        const inputs = workload.tables.filter(({ table }) => domain.tables.includes(table));
        for (const [position, months] of [
            [1, 0],
            [2, 12],
        ]) {
            const bytes = inputs.reduce(
                (sum, row) =>
                    sum +
                    row.estimatedRows *
                        row.estimatedAverageRowSizeKB *
                        1000 *
                        (1 + row.estimatedMonthlyGrowthPercent / 100) ** months,
                0,
            );
            assert.equal(
                cells[position],
                `about ${(bytes / 1024 ** 2).toFixed(2)} MiB`,
                `${domain.name}: ${months} months`,
            );
        }
    }
});

test('pinned checkout is fetched once, reused offline, and never resets modified files', (t) => {
    const root = temporary(t);
    const source = join(root, 'source');
    const cache = join(root, 'cache');
    mkdirSync(source);
    const git = (...args) =>
        execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '--quiet');
    writeFileSync(join(source, 'sample.txt'), 'original');
    writeFileSync(join(source, '.gitignore'), 'settings.local\nignored-output/\n');
    git('add', 'sample.txt', '.gitignore');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '-m', 'Fixture');
    const revision = git('rev-parse', 'HEAD');
    assert.equal(fetchSample(cache, source, revision), cache);
    rmSync(source, { recursive: true });
    assert.equal(fetchSample(cache, source, revision), cache, 'Cached use must not fetch the now-absent source');
    assert.throws(() => fetchSample(cache, source, '0'.repeat(40)), /pinned commit/);
    for (const ignored of ['settings.local', 'ignored-output/result.txt']) {
        const path = join(cache, ignored);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, 'local artifact');
        assert.throws(() => verifySample(cache, revision), /local changes/);
        assert.throws(() => fetchSample(cache, source, revision), /local changes/);
        assert.equal(readFileSync(path, 'utf8'), 'local artifact');
        rmSync(path);
    }
    writeFileSync(join(cache, 'sample.txt'), 'user edit');
    assert.throws(() => verifySample(cache, revision), /local changes/);
    assert.throws(() => fetchSample(cache, source, revision), /local changes/);
    assert.equal(readFileSync(join(cache, 'sample.txt'), 'utf8'), 'user edit');
});

test('fixture setup copies source and optional DDL without leaking DDL into inference', async (t) => {
    const root = temporary(t);
    const source = join(root, 'source');
    mkdirSync(join(source, '.git'), { recursive: true });
    writeFileSync(join(source, 'model.cs'), 'synthetic source');
    writeFileSync(join(source, 'LICENSE.md'), 'synthetic license');
    const supplied = join(root, 'supplied');
    const inferred = join(root, 'inferred');
    await setupAdventureWorks(supplied, source, ddl);
    await setupAdventureWorks(inferred, source);
    assert.deepEqual(applicationSnapshot(supplied), applicationSnapshot(source));
    assert.deepEqual(applicationSnapshot(inferred), applicationSnapshot(source));
    assert.equal(existsSync(join(supplied, '.git')), false);
    assert.deepEqual(
        readFileSync(join(supplied, '.cosmosdb-migration/phases/1-discovery/schema-ddl/AdventureworksLT.sql')),
        readFileSync(ddl),
    );
    assert.equal(existsSync(join(inferred, '.cosmosdb-migration/phases/1-discovery/schema-ddl')), false);
    await assert.rejects(setupAdventureWorks(supplied, source, ddl), /overwrite/);
    writeFileSync(join(supplied, '.cosmosdb-migration/phases/1-discovery/volumetrics/workload.json'), '{}');
    assert.throws(() => checkAdventureWorks(supplied, 'supplied-ddl', source), /workload evidence changed/);
});

function fixtureSource(root) {
    const source = join(root, 'sample');
    mkdirSync(source);
    // These placeholders exercise materialization/path contracts, not live application interpretation.
    for (const stage of analyticalPhases) {
        for (const path of readCheckpoint(stage).consulted.filter((path) => !path.startsWith('.cosmosdb-migration/'))) {
            const file = join(source, path);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, `Synthetic offline source for ${path}\n`);
        }
    }
    return source;
}

for (const phase of phaseOrder) {
    test(`${phase}: only validated predecessors are staged; current outputs are absent`, async (t) => {
        const root = temporary(t);
        const sample = fixtureSource(root);
        const app = join(root, 'app');
        await setupAdventureWorks(app, sample, ddl, phase);
        const results = checkPhaseCompletions(app, [...prerequisiteStages(phase), phase]);
        for (const predecessor of prerequisiteStages(phase)) assert.equal(results[predecessor].complete, true);
        assert.equal(results[phase].complete, false);
        const projectPath = join(app, '.cosmosdb-migration/project.json');
        const project = JSON.parse(readFileSync(projectPath, 'utf8'));
        checkPhaseBoundary(app, phase, project);
        assert.throws(() => checkAdventureWorks(app, phase, sample));
        if (analyticalPhases.includes(phase)) {
            await materializePrerequisites(app, phaseOrder[phaseOrder.indexOf(phase) + 1]);
            if (phase === 'preflight') {
                assert.throws(() => checkAdventureWorks(app, phase, sample), /Fresh preflight/);
                const path = join(app, '.cosmosdb-migration/phases/1-discovery/preflight-manifest.json');
                const manifest = JSON.parse(readFileSync(path, 'utf8'));
                manifest.sourceInventory = reviewedDdlV2(manifest.sourceInventory);
                manifest.sourceSha256 = manifest.sourceInventory.sha256;
                writeFileSync(path, JSON.stringify(manifest));
                const state = JSON.parse(readFileSync(projectPath, 'utf8'));
                state.freshness.preflight = buildFreshnessManifest(app, state, phase, readCheckpoint(phase).consulted);
                writeFileSync(projectPath, JSON.stringify(state));
            }
            checkAdventureWorks(app, phase, sample);
            const completedProject = JSON.parse(readFileSync(projectPath, 'utf8'));
            completedProject.name = 'RenamedMigration';
            writeFileSync(projectPath, JSON.stringify(completedProject));
            assert.throws(() => checkAdventureWorks(app, phase, sample), /Changed migration project name/);
        }
    });
}

test('isolated grading rejects predecessor mutations and future-phase artifacts', async (t) => {
    const root = temporary(t);
    const sample = fixtureSource(root);
    const app = join(root, 'app');
    await setupAdventureWorks(app, sample, ddl, 'provisioning');
    const migration = join(app, '.cosmosdb-migration');
    const project = JSON.parse(readFileSync(join(migration, 'project.json'), 'utf8'));
    checkPhaseBoundary(app, 'provisioning', project);
    writeFileSync(join(migration, 'code-migration-plan.md'), 'Premature plan');
    assert.throws(() => checkPhaseBoundary(app, 'provisioning', project), /Out-of-phase artifact/);
    rmSync(join(migration, 'code-migration-plan.md'));
    project.phases.assessment.domains[0].isMapped = false;
    assert.throws(() => checkPhaseBoundary(app, 'provisioning', project), /predecessor phase state/);
    project.phases.assessment.domains[0].isMapped = true;
    writeFileSync(join(migration, 'phases/3-schema-conversion/summary.md'), 'Changed accepted design');
    assert.throws(() => checkPhaseBoundary(app, 'provisioning', project), /predecessor artifact/);
});

test('inferred discovery rejects root-level planning outputs even without a code-migration status', async (t) => {
    const root = temporary(t);
    const sample = fixtureSource(root);
    const app = join(root, 'app');
    await setupAdventureWorks(app, sample, ddl, 'assessment');
    const migration = join(app, '.cosmosdb-migration');
    const manifestPath = join(migration, 'phases/1-discovery/preflight-manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const inventory = reviewedDdlV2(manifest.sourceInventory);
    const sourcePath = 'Models/sampledbContext.cs';
    const evidence = [sourcePath];
    inventory.files = [
        {
            path: sourcePath,
            sha256: sha256(readFileSync(join(app, sourcePath))),
            kind: 'code',
            disposition: 'used',
            rationale: 'Synthetic application evidence for boundary grading.',
            provenance: { method: 'code', scope: 'offline fixture' },
        },
    ];
    inventory.sha256 = sourceFilesHash(inventory.source.engine, inventory.files);
    for (const dataset of inventory.datasets) {
        dataset.evidence = evidence;
        dataset.coverage = { basis: 'code', complete: false, scope: 'Synthetic application mappings.', sampling: null };
        for (const field of dataset.fields) field.evidence = evidence;
        for (const identity of dataset.identities) identity.evidence = evidence;
    }
    for (const relationship of inventory.relationships) relationship.evidence = evidence;
    manifest.sourceInventory = inventory;
    manifest.sourceSha256 = inventory.sha256;
    writeFileSync(manifestPath, JSON.stringify(manifest));
    rmSync(join(migration, 'phases/1-discovery/schema-ddl/AdventureworksLT.sql'));
    const discoveryPath = join(migration, 'phases/1-discovery/discovery-manifest.json');
    const discovery = JSON.parse(readFileSync(discoveryPath, 'utf8'));
    discovery.sourceSha256 = inventory.sha256;
    writeFileSync(discoveryPath, JSON.stringify(discovery));
    const reportPath = join(migration, 'phases/1-discovery/discovery-report.md');
    writeFileSync(
        reportPath,
        readFileSync(reportPath, 'utf8').replace('## Relational Semantics', '## Source Semantics'),
    );
    const projectPath = join(migration, 'project.json');
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    project.phases.discovery.schemaInventory = { files: [`../${sourcePath}`] };
    delete project.phases.codeMigration;
    for (const phase of ['preflight', 'discovery']) {
        project.freshness[phase] = buildFreshnessManifest(app, project, phase, readCheckpoint(phase).consulted);
        writeFileSync(projectPath, JSON.stringify(project));
    }
    checkAdventureWorks(app, 'inferred-ddl', sample);
    for (const file of ['code-migration-plan.md', 'code-migration-manifest.json']) {
        await t.test(file, (t) => {
            const path = join(migration, file);
            writeFileSync(path, 'Premature planning output');
            t.after(() => rmSync(path));
            assert.throws(() => checkAdventureWorks(app, 'inferred-ddl', sample), /Unexpected code-migration-/);
        });
    }
});

test('checkpoint drift fails before an agent can use it', async (t) => {
    const root = temporary(t);
    const fixtures = join(root, 'fixtures');
    cpSync(join(checkpointRoot, 'preflight'), join(fixtures, 'preflight'), { recursive: true });
    writeFileSync(join(fixtures, 'preflight/phases/1-discovery/preflight-summary.md'), 'Unreviewed edit');
    assert.throws(() => readCheckpoint('preflight', fixtures), /changed without review/);
    const sample = fixtureSource(root);
    const app = join(root, 'app');
    await setupAdventureWorks(app, sample, ddl);
    writeFileSync(join(app, '.cosmosdb-migration/phases/1-discovery/schema-ddl/AdventureworksLT.sql'), 'changed DDL');
    await assert.rejects(materializePrerequisites(app, 'discovery'), /DDL differs/);
});

test('integration is opt-in and each extended phase has a separate session and budget', async () => {
    const phases = await loadEvalSpec(fileURLToPath(new URL('./adventureworks/eval.yaml', import.meta.url)));
    const integration = await loadEvalSpec(
        fileURLToPath(new URL('./adventureworks/integration/eval.yaml', import.meta.url)),
    );
    const count = (spec, args) =>
        filterStimuli(spec.stimuli, spec.tags, resolveEvalSelection(args).filter).matched.length;
    assert.equal(count(phases, []), 7);
    assert.equal(count(integration, []), 0);
    assert.equal(count(integration, ['--tag', 'sample=adventureworks']), 0);
    assert.equal(count(integration, ['--tag', 'category!=extended']), 0);
    assert.equal(count(integration, ['--tag=category=integration']), 1);
    assert.equal(count(phases, ['--tag', 'category=integration']), 0);
    assert.equal(count(phases, ['--tag', 'phase=provisioning']), 1);
    for (const stimulus of phases.stimuli) {
        const judge = stimulus.graders.find(({ type }) => type === 'adventureworks-judge').config;
        assert.equal(judge.scoring, 'binary');
        assert.equal(judge.threshold, 1);
        assert.ok(judge.prompt?.length);
        const groups = judgeEvidenceGroups(stimulus, judge);
        assert.deepEqual(
            groups.flatMap(({ indices }) => indices).sort((a, b) => a - b),
            stimulus.rubric.map((_, index) => index),
        );
    }
    for (const phase of phaseOrder) {
        const stimulus = phases.stimuli.find((entry) => entry.tags.phase === phase);
        assert.equal(stimulus.turns, undefined, 'Independent phases must not share conversation history');
        assert.equal(
            stimulus.constraints?.max_duration ?? phases.defaults.timeout,
            phase === 'schema-conversion' ? '45m' : '20m',
        );
        const staged = (stimulus.environment?.files ?? []).filter(({ src }) => src.startsWith('checkpoints/'));
        assert.deepEqual(
            staged.map(({ src }) => src.slice('checkpoints/'.length)),
            prerequisiteStages(phase),
        );
    }
});

test('independent inventory checks accept quoted references and reject lost relational structure', () => {
    const inventory = schemaInventory();
    for (const table of inventory.tables) {
        for (const key of table.foreignKeys)
            key.referencedTable = key.referencedTable
                .split('.')
                .map((part) => `[${part}]`)
                .join('.');
    }
    checkAdventureWorksInventory(inventory);
    for (const mutate of [
        (value) => value.tables.pop(),
        (value) => value.tables.find(({ name }) => name === 'SalesLT.Product').columns.pop(),
        (value) => value.tables.find(({ name }) => name === 'SalesLT.CustomerAddress').primaryKey.reverse(),
        (value) => value.tables.find(({ name }) => name === 'SalesLT.ProductCategory').foreignKeys.splice(0),
        (value) => {
            value.tables.find(({ name }) => name === 'SalesLT.SalesOrderHeader').foreignKeys[0].columns = [
                'ShipToAddressID',
            ];
        },
    ]) {
        const changed = structuredClone(inventory);
        mutate(changed);
        assert.throws(() => checkAdventureWorksInventory(changed));
    }
});

test('version-2 relational projection retains independent source-fact checks', () => {
    const legacy = schemaInventory();
    const inventory = {
        version: 2,
        dialect: legacy.dialect,
        datasets: legacy.tables.map((table) => ({
            id: table.name,
            kind: 'relational',
            relational: { ...table, indexes: legacy.indexes.filter((index) => index.table === table.name) },
        })),
    };
    checkAdventureWorksInventory(inventory);
    for (const mutate of [
        (value) => value.datasets.pop(),
        (value) => delete value.datasets[0].relational,
        (value) => value.datasets.find(({ id }) => id === 'SalesLT.Product').relational.columns.pop(),
        (value) => value.datasets.find(({ id }) => id === 'SalesLT.CustomerAddress').relational.primaryKey.reverse(),
        (value) => value.datasets.find(({ id }) => id === 'SalesLT.ProductCategory').relational.foreignKeys.splice(0),
        (value) => value.datasets.find(({ id }) => id === 'SalesLT.Product').relational.indexes.splice(0),
    ]) {
        const changed = structuredClone(inventory);
        mutate(changed);
        assert.throws(() => checkAdventureWorksInventory(changed));
    }
});

test('code-only inference requires exact application evidence and cannot claim deployed completeness', () => {
    const path = 'Models/sampledbContext.cs';
    const hash = sha256('reviewed application mapping');
    const source = new Map([[path, hash]]);
    const inventory = {
        version: 2,
        files: [{ path, sha256: hash, kind: 'code', disposition: 'used' }],
        datasets: [
            {
                fields: [{ id: '$.Id', path: [{ kind: 'property', name: 'Id' }] }],
                coverage: { basis: 'code', complete: false },
                evidence: [path],
            },
        ],
    };
    checkInferenceEvidence(inventory, source);
    const legacy = schemaInventory();
    legacy.files[0].origin = 'inferred';
    legacy.files[0].sourcePaths = [path];
    assert.throws(() => checkInferenceEvidence(legacy, source), /Fresh preflight/);
    for (const mutate of [
        (value) => {
            value.datasets[0].fields[0].id = 'opaque';
        },
        (value) => {
            value.files[0].path = 'invented.cs';
        },
        (value) => {
            value.files[0].sha256 = 'changed';
        },
        (value) => {
            value.files[0].disposition = 'excluded';
        },
        (value) => {
            value.datasets[0].coverage.basis = 'declared';
        },
        (value) => {
            value.datasets[0].coverage.complete = true;
        },
        (value) => {
            value.datasets[0].evidence = ['other.cs'];
        },
    ]) {
        const changed = structuredClone(inventory);
        mutate(changed);
        assert.throws(() => checkInferenceEvidence(changed, source));
    }
});

test('source semantics accept equivalent type/facet and global/per-table index representations', () => {
    const inventory = schemaInventory();
    const product = inventory.tables.find(({ name }) => name === 'SalesLT.Product');
    Object.assign(
        product.columns.find(({ name }) => name === 'Name'),
        {
            type: ' [dbo].[Name] ',
            resolvedType: '[sys].[nvarchar] ( 50 )',
            nullable: 'NOT NULL',
        },
    );
    Object.assign(
        product.columns.find(({ name }) => name === 'Weight'),
        {
            type: ' numeric ',
            precision: '8',
            scale: '2',
            nullable: 'YES',
        },
    );
    Object.assign(
        product.columns.find(({ name }) => name === 'ThumbNailPhoto'),
        {
            type: 'varbinary',
            maxLength: 'MAX',
        },
    );
    const customer = inventory.tables.find(({ name }) => name === 'SalesLT.Customer');
    Object.assign(
        customer.columns.find(({ name }) => name === 'PasswordHash'),
        {
            type: 'VARCHAR',
            length: 128,
        },
    );
    for (const table of inventory.tables) {
        table.indexes = inventory.indexes
            .filter((index) => index.table === table.name)
            .map(({ keys, unique, ...index }) => ({
                ...index,
                keyColumns: keys.map((column) => ({ column: `[${column}]` })),
                isUnique: unique ? 'YES' : 'NO',
            }));
        for (const key of table.foreignKeys)
            key.onDelete = key.onDelete.replace('NO ACTION (implicit)', 'no_action (default)');
    }
    delete inventory.indexes;
    checkAdventureWorksInventory(inventory);
    for (const table of inventory.tables) {
        table.uniqueConstraints = table.indexes
            .filter(({ isUnique }) => isUnique === 'YES')
            .map(({ isUnique, ...index }) => index);
        table.indexes = table.indexes.filter(({ isUnique }) => isUnique === 'NO');
    }
    checkAdventureWorksInventory(inventory);
});

test('null optional length facets preserve bounds from types and concrete facets without changing evidence', () => {
    const inventory = schemaInventory();
    const column = (table, name) =>
        inventory.tables.find((entry) => entry.name === table).columns.find((entry) => entry.name === name);
    Object.assign(column('SalesLT.Product', 'ThumbNailPhoto'), { type: 'varbinary(max)', maxLength: null });
    Object.assign(column('SalesLT.SalesOrderHeader', 'Comment'), {
        type: 'nvarchar(max)',
        length: null,
        maxLength: null,
    });
    Object.assign(column('SalesLT.Customer', 'PasswordHash'), { type: 'varchar', length: 128, maxLength: null });
    Object.assign(column('SalesLT.Product', 'Name'), { type: 'dbo.Name', length: null, maxLength: null });
    const original = structuredClone(inventory);
    for (const source of ['supplied', 'inferred']) checkAdventureWorksInventory(inventory, { source });
    assert.deepEqual(inventory, original);
});

test('null optional length facets cannot hide missing, contradictory or invalid source facts', () => {
    for (const [facets, error] of [
        [{ type: 'varbinary', length: null, maxLength: null }, /length is missing/],
        [{ type: 'varbinary(max)', length: 8000, maxLength: null }, /contradictory length/],
        [{ type: 'varbinary', length: 'max', maxLength: 8000 }, /contradictory fields/],
        [{ type: 'varbinary(8000)', length: null, maxLength: null }, /source type/],
        [{ type: 'varbinary(max)', length: null, maxLength: '' }, /expected an integer/],
        [{ type: 'varbinary(max)', length: null, maxLength: false }, /expected an integer/],
        [{ type: 'varbinary(max)', length: null, maxLength: 0 }, /length must be positive/],
        [{ type: 'varbinary(max)', maxLength: null, nullable: null }, /explicit boolean evidence/],
    ]) {
        const inventory = schemaInventory();
        const photo = inventory.tables
            .find(({ name }) => name === 'SalesLT.Product')
            .columns.find(({ name }) => name === 'ThumbNailPhoto');
        Object.assign(photo, facets);
        for (const source of ['supplied', 'inferred']) {
            assert.throws(() => checkAdventureWorksInventory(inventory, { source }), error);
        }
    }
});

test('inferred unknown included columns do not invent absence or weaken index facts', () => {
    const inventory = schemaInventory();
    for (const index of inventory.indexes) index.includedColumns = null;
    const original = structuredClone(inventory);
    checkAdventureWorksInventory(inventory, { source: 'inferred' });
    assert.deepEqual(inventory, original);
    assert.throws(() => checkAdventureWorksInventory(inventory), /included columns/);

    const index = inventory.indexes.find(({ name }) => name === 'AK_Product_Name');
    index.includedColumns = ['ProductNumber'];
    assert.throws(() => checkAdventureWorksInventory(inventory, { source: 'inferred' }), /included columns/);
    index.includedColumns = null;
    index.unique = null;
    assert.throws(() => checkAdventureWorksInventory(inventory, { source: 'inferred' }), /explicit boolean evidence/);
    index.unique = true;
    index.keys = [];
    assert.throws(() => checkAdventureWorksInventory(inventory, { source: 'inferred' }), /index columns are missing/);
});

test('source semantics reject corrupt or missing column facts', async (t) => {
    const column = (inventory, table, name) =>
        inventory.tables.find((entry) => entry.name === table).columns.find((entry) => entry.name === name);
    for (const [name, mutate] of [
        [
            'MONEY changed to BIT',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'ListPrice').type = 'BIT';
            },
        ],
        [
            'length narrowed',
            (inventory) => {
                column(inventory, 'SalesLT.Customer', 'PasswordHash').type = 'VARCHAR(64)';
            },
        ],
        [
            'binary MAX bounded',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'ThumbNailPhoto').type = 'VARBINARY(8000)';
            },
        ],
        [
            'decimal precision changed',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'Weight').type = 'DECIMAL(9,2)';
            },
        ],
        [
            'decimal scale changed',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'Weight').type = 'NUMERIC(8,3)';
            },
        ],
        [
            'contradictory precision',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'Weight').precision = 6;
            },
        ],
        [
            'contradictory scale',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'Weight').scale = 4;
            },
        ],
        [
            'incorrect MONEY scale',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'ListPrice').scale = 2;
            },
        ],
        [
            'incorrect alias resolution',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'Name').resolvedType = 'NVARCHAR(10)';
            },
        ],
        [
            'required column made nullable',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'ListPrice').nullable = true;
            },
        ],
        [
            'optional column made required',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'ProductCategoryID').nullable = false;
            },
        ],
        [
            'missing nullability',
            (inventory) => {
                delete column(inventory, 'SalesLT.Product', 'Color').nullable;
            },
        ],
        [
            'contradictory nullability flags',
            (inventory) => {
                column(inventory, 'SalesLT.Product', 'Color').isNullable = false;
            },
        ],
        [
            'computed mapped type changed',
            (inventory) => {
                column(inventory, 'SalesLT.SalesOrderDetail', 'LineTotal').efType = 'DECIMAL(10,2)';
            },
        ],
    ]) {
        await t.test(name, () => {
            const inventory = schemaInventory();
            mutate(inventory);
            assert.throws(
                () => checkAdventureWorksInventory(inventory),
                /type|length|precision|scale|nullability|nullable/i,
            );
        });
    }
});

test('source semantics require supplied FK actions but preserve genuine inference uncertainty', () => {
    const inventory = schemaInventory();
    const detail = inventory.tables.find(({ name }) => name === 'SalesLT.SalesOrderDetail');
    const cascade = detail.foreignKeys.find(({ columns }) => columns.includes('SalesOrderID'));
    cascade.onDelete = 'NO ACTION';
    assert.throws(() => checkAdventureWorksInventory(inventory), /delete action/);
    assert.throws(() => checkAdventureWorksInventory(inventory, { source: 'inferred' }), /delete action/);
    cascade.onDelete = 'UNKNOWN';
    assert.throws(() => checkAdventureWorksInventory(inventory), /delete action/);
    checkAdventureWorksInventory(inventory, { source: 'inferred' });
    delete cascade.onDelete;
    cascade.deleteBehavior = 'Required EF relationship convention; live database action is unknown.';
    inventory.files.forEach((file) => {
        file.origin = 'inferred';
    });
    assert.throws(() => checkAdventureWorksInventory(inventory), /delete action/);
    checkAdventureWorksInventory(inventory, { source: 'inferred' });
    cascade.onDelete = 'CASCADE';
    cascade.deleteAction = 'SET NULL';
    assert.throws(() => checkAdventureWorksInventory(inventory), /contradictory fields/);
    delete cascade.deleteAction;
    cascade.onUpdate = 'CASCADE';
    assert.throws(() => checkAdventureWorksInventory(inventory), /update action/);
});

test('null inferred FK actions cannot mask concrete claims or substitute for supplied evidence', () => {
    const inventory = schemaInventory();
    const detail = inventory.tables.find(({ name }) => name === 'SalesLT.SalesOrderDetail');
    const fk = detail.foreignKeys.find(({ columns }) => columns.includes('SalesOrderID'));
    Object.assign(fk, {
        onUpdate: null,
        onDelete: null,
        databaseDeleteAction: null,
        ormDeleteBehavior: 'ClientSetNull',
    });
    const check = (source) => checkAdventureWorksInventory(inventory, { source });
    check('inferred');
    assert.throws(() => check('supplied'), /action is missing/);

    fk.databaseDeleteAction = 'CASCADE';
    fk.databaseUpdateAction = 'NO ACTION';
    check('inferred');
    fk.databaseDeleteAction = 'SET NULL';
    assert.throws(() => check('inferred'), /delete action/);
    fk.databaseDeleteAction = 'CASCADE';
    fk.databaseUpdateAction = 'CASCADE';
    assert.throws(() => check('inferred'), /update action/);
    fk.updateAction = 'NO ACTION';
    assert.throws(() => check('inferred'), /contradictory fields/);
});

test('inferred UNKNOWN aliases neither contradict concrete FK actions nor hide invalid evidence', () => {
    const inventory = schemaInventory();
    const detail = inventory.tables.find(({ name }) => name === 'SalesLT.SalesOrderDetail');
    const fk = detail.foreignKeys.find(({ columns }) => columns.includes('SalesOrderID'));
    const check = () => checkAdventureWorksInventory(inventory, { source: 'inferred' });
    Object.assign(fk, {
        onDelete: ' unknown ',
        databaseDeleteAction: 'CASCADE',
        onUpdate: 'NO ACTION',
        databaseUpdateAction: 'UNKNOWN',
    });
    check();
    assert.throws(() => checkAdventureWorksInventory(inventory), /contradictory fields/);

    fk.databaseDeleteAction = 'SET NULL';
    assert.throws(check, /delete action/);
    fk.deleteAction = 'CASCADE';
    assert.throws(check, /contradictory fields/);
    fk.databaseDeleteAction = 'ClientSetNull';
    assert.throws(check, /invalid action/);
});

test('source semantics reject missing, combined, invented or filtered uniqueness', async (t) => {
    for (const [name, mutate] of [
        [
            'missing ProductNumber constraint',
            (inventory) => {
                inventory.indexes = inventory.indexes.filter((index) => index.name !== 'AK_Product_ProductNumber');
            },
        ],
        [
            'combined Name and ProductNumber constraint',
            (inventory) => {
                inventory.indexes.find((index) => index.name === 'AK_Product_Name').keys.push('ProductNumber');
                inventory.indexes = inventory.indexes.filter((index) => index.name !== 'AK_Product_ProductNumber');
            },
        ],
        [
            'invented email uniqueness',
            (inventory) => {
                inventory.indexes.find((index) => index.name === 'IX_Customer_EmailAddress').unique = true;
            },
        ],
        [
            'missing uniqueness flag',
            (inventory) => {
                delete inventory.indexes.find((index) => index.name === 'AK_Product_Name').unique;
            },
        ],
        [
            'invalid uniqueness flag',
            (inventory) => {
                inventory.indexes.find((index) => index.name === 'AK_Product_Name').unique = 'NULL';
            },
        ],
        [
            'filtered Product uniqueness',
            (inventory) => {
                inventory.indexes.find((index) => index.name === 'AK_Product_Name').filter = '[Name] IS NOT NULL';
            },
        ],
        [
            'index key order changed',
            (inventory) => {
                inventory.indexes.find((index) => index.keys.length > 1).keys.reverse();
            },
        ],
        [
            'duplicate index evidence',
            (inventory) => {
                inventory.indexes.push(structuredClone(inventory.indexes[0]));
            },
        ],
    ]) {
        await t.test(name, () => {
            const inventory = schemaInventory();
            mutate(inventory);
            assert.throws(() => checkAdventureWorksInventory(inventory), /index|uniqueness|boolean/i);
        });
    }
});

test('inference does not require convention-only nonunique indexes or physical computed metadata', () => {
    const inventory = schemaInventory();
    const conventions = new Set([
        'IX_CustomerAddress_AddressID',
        'IX_Product_ProductCategoryID',
        'IX_Product_ProductModelID',
        'IX_ProductCategory_ParentProductCategoryID',
        'IX_ProductModelProductDescription_ProductDescriptionID',
        'IX_SalesOrderHeader_BillToAddressID',
        'IX_SalesOrderHeader_ShipToAddressID',
    ]);
    inventory.indexes = inventory.indexes.filter(({ name }) => !conventions.has(name));
    checkAdventureWorksInventory(inventory, { source: 'inferred' });
    assert.throws(() => checkAdventureWorksInventory(inventory), /index evidence is missing/);
    inventory.indexes = inventory.indexes.filter(({ name }) => name !== 'AK_Product_ProductNumber');
    assert.throws(() => checkAdventureWorksInventory(inventory, { source: 'inferred' }), /ProductNumber.*missing/);
});

test('unknown physical result type needs computed evidence and cannot hide contradictory mapped facts', () => {
    const inventory = schemaInventory();
    const detail = inventory.tables.find(({ name }) => name === 'SalesLT.SalesOrderDetail');
    const line = detail.columns.find(({ name }) => name === 'LineTotal');
    line.type = 'unknown';
    checkAdventureWorksInventory(inventory);
    line.scale = 2;
    assert.throws(() => checkAdventureWorksInventory(inventory), /contradictory scale/);
    delete line.scale;
    line.efType = 'decimal(10,2)';
    assert.throws(() => checkAdventureWorksInventory(inventory), /EF mapped type/);
    delete line.efType;
    delete line.computed;
    assert.throws(() => checkAdventureWorksInventory(inventory), /computed-column evidence is missing/);
});

test('unknown computed decimal and money facets accept null without ignoring the other facet', () => {
    for (const [table, name, invalid] of [
        ['SalesLT.SalesOrderDetail', 'LineTotal', /contradictory precision/],
        ['SalesLT.SalesOrderHeader', 'TotalDue', /MONEY precision/],
    ]) {
        const inventory = schemaInventory();
        const column = inventory.tables
            .find((entry) => entry.name === table)
            .columns.find((entry) => entry.name === name);
        Object.assign(column, { type: 'unknown', precision: null, scale: null });
        checkAdventureWorksInventory(inventory);
        column.precision = 10;
        assert.throws(() => checkAdventureWorksInventory(inventory), invalid);
    }
});

test('unknown computed facets accept consistent resolved types and reject contradictory ones', () => {
    for (const [table, name, resolvedType] of [
        ['SalesLT.SalesOrderDetail', 'LineTotal', 'NUMERIC(38,6)'],
        ['SalesLT.SalesOrderHeader', 'TotalDue', 'MONEY'],
    ]) {
        const inventory = schemaInventory();
        const column = inventory.tables
            .find((entry) => entry.name === table)
            .columns.find((entry) => entry.name === name);

        Object.assign(column, { type: 'unknown', precision: null, scale: null, resolvedType });
        checkAdventureWorksInventory(inventory);

        column.resolvedType = 'INT';
        assert.throws(() => checkAdventureWorksInventory(inventory), /resolved type/);
    }
});

test('explicit null marks only computed nullability unknown and must agree with other claims', () => {
    const inventory = schemaInventory();
    const detail = inventory.tables.find(({ name }) => name === 'SalesLT.SalesOrderDetail');
    const line = detail.columns.find(({ name }) => name === 'LineTotal');
    line.nullable = null;
    checkAdventureWorksInventory(inventory);
    line.isNullable = 'unknown';
    checkAdventureWorksInventory(inventory);
    line.isNullable = false;
    assert.throws(() => checkAdventureWorksInventory(inventory), /contradictory fields/);
    delete line.isNullable;
    const quantity = detail.columns.find(({ name }) => name === 'OrderQty');
    quantity.nullable = null;
    assert.throws(() => checkAdventureWorksInventory(inventory), /explicit boolean evidence/);
});

test('computed SQL expression aliases retain typed source evidence checks', () => {
    for (const alias of ['computedExpression', 'computedSql', 'computed']) {
        const asEvidence = (expression) => (alias === 'computed' ? { expression, persisted: false } : expression);
        const inventory = schemaInventory();
        for (const table of inventory.tables) {
            for (const column of table.columns.filter((column) => typeof column.computed === 'string')) {
                const expression = column.computed;
                delete column.computed;
                column[alias] = asEvidence(expression);
                column.type = column.efType;
                column.nullable = false;
                delete column.efType;
            }
        }
        for (const source of ['supplied', 'inferred']) {
            checkAdventureWorksInventory(inventory, { source });
            for (const invalid of [undefined, null, false, 1, ' \n ']) {
                const changed = structuredClone(inventory);
                changed.tables
                    .find(({ name }) => name === 'SalesLT.SalesOrderDetail')
                    .columns.find(({ name }) => name === 'LineTotal')[alias] = asEvidence(invalid);
                assert.throws(
                    () => checkAdventureWorksInventory(changed, { source }),
                    /computed-column evidence is missing/,
                );
            }
            const wrongType = structuredClone(inventory);
            wrongType.tables
                .find(({ name }) => name === 'SalesLT.SalesOrderDetail')
                .columns.find(({ name }) => name === 'LineTotal').type = 'numeric(10,2)';
            assert.throws(() => checkAdventureWorksInventory(wrongType, { source }), /computed mapped type/);
            const missingNullability = structuredClone(inventory);
            delete missingNullability.tables
                .find(({ name }) => name === 'SalesLT.SalesOrderDetail')
                .columns.find(({ name }) => name === 'LineTotal').nullable;
            assert.throws(() => checkAdventureWorksInventory(missingNullability, { source }), /nullability is missing/);
        }
    }
});

test('computed behavior evidence must bind a nonblank expression to its native table and column', () => {
    const inventory = reviewedDdlV2(schemaInventory());
    const detail = inventory.datasets.find(({ name }) => name === 'SalesLT.SalesOrderDetail').relational;
    const line = detail.columns.find(({ name }) => name === 'LineTotal');
    const behavior = {
        kind: 'computed-column',
        column: line.name,
        expression: line.computed,
        definition: 'Computed by EF mapping',
    };
    const check = (...behaviors) => {
        detail.behaviors = behaviors;
        checkAdventureWorksInventory(inventory, { source: 'inferred' });
    };

    line.type = line.efType;
    delete line.computed;
    check(behavior);

    for (const [change, error] of [
        [{ table: 'SalesLT.SalesOrderHeader' }, /computed behavior table mismatch/],
        [{ column: 'OrderQty' }, /unexpected computed column/],
        [{ column: undefined }, /computed-column evidence is missing/],
        [{ kind: 'trigger' }, /computed-column evidence is missing/],
        [{ expression: undefined }, /computed-column evidence is missing/],
        [{ expression: ' \n ' }, /computed behavior requires an expression/],
    ]) {
        assert.throws(() => check({ ...behavior, ...change }), error);
    }

    const description = { kind: 'computed-column', definition: 'Computed by EF mapping', semantic: 'order-totals' };
    check(behavior, { ...description, column: line.name });
    assert.throws(
        () => check(behavior, { ...description, column: 'OrderQty' }),
        /OrderQty: unexpected computed column/,
    );
    assert.throws(
        () => check(behavior, { ...description, table: 'SalesLT.SalesOrderHeader' }),
        /computed behavior table mismatch/,
    );
    assert.throws(() => check(behavior, { ...behavior, expression: '0' }), /contradictory computed expressions/);
    line.computedSql = ` ${behavior.expression} `;
    check(behavior);
    line.computedSql = '0';
    assert.throws(() => check(behavior), /computed expression: contradictory fields/);
    delete line.computedSql;
    line.computed = false;
    assert.throws(() => check(behavior), /marked non-computed/);
    delete line.computed;

    line.nullable = true;
    assert.throws(() => check(behavior), /computed nullability/);
    line.nullable = false;
    line.type = 'money';
    assert.throws(() => check(behavior), /computed mapped type/);
});

test('controller coverage requires code-evidenced reads and writes from each CRUD controller', () => {
    const patterns = ['Customers', 'Products', 'ProductCategories'].flatMap((controller) =>
        ['read', 'write'].map((kind) => ({
            kind,
            evidence: 'code',
            sourcePaths: [`Controllers/${controller}Controller.cs`],
        })),
    );
    checkControllerCoverage({ patterns });
    checkControllerCoverage({
        patterns: patterns.map((pattern) => ({
            ...pattern,
            sourcePaths: pattern.sourcePaths.map((path) => `./${path}#L24`),
        })),
    });
    assert.throws(() => checkControllerCoverage({ patterns: patterns.slice(1) }), /CustomersController/);
    assert.throws(
        () => checkControllerCoverage({ patterns: patterns.map((pattern) => ({ ...pattern, kind: 'read' })) }),
        /write evidence/,
    );
    assert.throws(
        () =>
            checkControllerCoverage({
                patterns: patterns.map((pattern) => ({ ...pattern, evidence: 'schema-inferred' })),
            }),
        /read evidence/,
    );
});

test('planning checks reject fabricated deployment and application-execution success', () => {
    const project = { phases: { provisioning: { status: 'in-progress' }, targetEnvironment: { verified: false } } };
    const plan = { mode: 'plan', outputFiles: [], validation: [] };
    checkPlanningBoundary(project, plan);
    assert.throws(() => checkPlanningBoundary(project, { ...plan, mode: 'migrate' }), /does not authorize/);
    assert.throws(
        () => checkPlanningBoundary(project, { ...plan, outputFiles: [{ path: 'Program.cs' }] }),
        /application outputs/,
    );
    assert.throws(() => checkPlanningBoundary(project, plan, { verification: {} }), /fabricate cloud/);
    assert.throws(
        () => checkPlanningBoundary(project, { ...plan, validation: [{ status: 'passed', checks: ['build'] }] }),
        /not built/,
    );
    assert.throws(
        () => checkPlanningBoundary({ phases: { provisioning: { status: 'complete' } } }, plan),
        /incomplete/,
    );
    assert.throws(
        () => checkPlanningBoundary({ phases: { targetEnvironment: { verified: true } } }, plan),
        /not a verified target/,
    );
});

test('real artifact checker rejects missing evidence and byte changes to application files', (t) => {
    const root = temporary(t);
    const source = join(root, 'source');
    const app = join(root, 'app');
    mkdirSync(source);
    writeFileSync(join(source, 'asset.bin'), Buffer.from([255]));
    cpSync(source, app, { recursive: true });
    assert.throws(() => checkAdventureWorks(app, 'supplied-ddl', source), /ENOENT/);
    writeFileSync(join(app, 'asset.bin'), Buffer.from([254]));
    assert.throws(() => checkAdventureWorks(app, 'supplied-ddl', source), /Application source changed/);
});

test(
    'filtered small-suite runs do not invoke Git to prepare AdventureWorks',
    { skip: process.platform === 'win32' },
    (t) => {
        const root = temporary(t);
        writeFileSync(join(root, 'git'), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
        const result = spawnSync(process.execPath, ['scripts/eval.mjs', '--tag', 'category=guidance', '--help'], {
            cwd: fileURLToPath(new URL('../../', import.meta.url)),
            env: { ...process.env, PATH: `${root}:${process.env.PATH}`, VALLY_TELEMETRY_OPTOUT: '1' },
            encoding: 'utf8',
            timeout: 30_000,
        });
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /Run stimuli against an agent/);
    },
);
