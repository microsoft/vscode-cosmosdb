/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    computeMetrics,
    createDefaultGraderRegistry,
    discoverEvals,
    gradeTrajectory,
    loadEvalSpec,
    resolveGradePass,
} from '@microsoft/vally';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkPhaseCompletion } from '../../skills/cosmosdb-migration/scripts/check-phase-completion.mjs';
import { buildCompatibilityReport } from '../../skills/cosmosdb-migration/scripts/check-sdk-compatibility.mjs';
import { buildFreshnessManifest } from '../../skills/cosmosdb-migration/scripts/freshness.mjs';
import { buildProvisioningArtifacts } from '../../skills/cosmosdb-migration/scripts/generate-provisioning-artifacts.mjs';
import { normalizeLegacyInventory } from '../../skills/cosmosdb-migration/scripts/source-contract.mjs';
import {
    assessmentFixture,
    evidenceReport,
    writeFixture,
} from '../../skills/cosmosdb-migration/tests/source-evidence-fixtures.mjs';
import { checkArtifacts, registerGraders } from './check-artifacts.mjs';
import { reviewedDdlV2 } from './ddl-inventory-fixture.mjs';
import { prepareFixture } from './fixtures.mjs';

const skillRoot = fileURLToPath(new URL('../../skills/cosmosdb-migration/', import.meta.url));
const { evals, errors } = await discoverEvals([
    import.meta.dirname,
    join(import.meta.dirname, '../cosmosdb-migration'),
]);
assert.deepEqual(errors, []);
const specs = await Promise.all(evals.map(({ filePath }) => loadEvalSpec(filePath)));
const stimuli = specs.flatMap((spec) => spec.stimuli);
const completed = { type: 'turn_end', data: { turnId: 'offline' } };
const failure = { type: 'error', data: { message: 'Synthetic executor failure' } };

test('required activations refer to the skills installed for each scenario', () => {
    for (const [index, spec] of specs.entries()) {
        for (const stimulus of spec.stimuli) {
            const skills = stimulus.environment?.skills ?? spec.environment.skills;
            const installed = new Set(
                skills.map((skill) => {
                    const content = readFileSync(resolve(dirname(evals[index].filePath), skill, 'SKILL.md'), 'utf8');
                    const name = /^name: (.+)$/mu.exec(content)?.[1];
                    assert.ok(name, `Missing skill name: ${skill}`);
                    return name;
                }),
            );
            for (const grader of stimulus.graders.filter(({ type }) => type === 'skill-invocation')) {
                for (const name of grader.config.required ?? []) {
                    assert.ok(installed.has(name), `${stimulus.name}: required skill ${name} is not installed`);
                }
            }
        }
    }
});

function workspace(t) {
    const root = mkdtempSync(join(tmpdir(), 'migration-vally-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

async function completeFixture(root, phase) {
    const { project, inventory } = await prepareFixture(root, phase, skillRoot);
    if (phase === 'provisioning') {
        project.phases.targetEnvironment.databaseName = 'orders-next-target';
        project.phases.targetEnvironment.verified = false;
        project.phases.provisioning.status = 'in-progress';
        const model = JSON.parse(
            readFileSync(join(root, '.cosmosdb-migration/phases/3-schema-conversion/model.json'), 'utf8'),
        );
        const sampleData = JSON.parse(
            readFileSync(join(root, '.cosmosdb-migration/phases/4-provisioning/sample-data.json'), 'utf8'),
        );
        for (const [name, content] of Object.entries(buildProvisioningArtifacts(model, sampleData, project))) {
            writeFixture(root, `phases/4-provisioning/${name}`, content);
        }
        writeFixture(
            root,
            'phases/4-provisioning/summary.md',
            '# Approved target switch\n\nRegenerated local artifacts for orders-next-target; no deployment or seeding. ' +
                'Preserved orders-previous-target and unrelated data. Prior readback is historical synthetic evidence only. ' +
                'Target, resource and sample verification remain required before completion.\n',
        );
        writeFixture(root, 'project.json', JSON.stringify(project));
        return;
    }
    if (phase === 'preflight' || phase === 'discovery') {
        const fresh = reviewedDdlV2(inventory);
        writeFixture(
            root,
            'phases/1-discovery/preflight-summary.md',
            evidenceReport(['Summary', 'Warnings', 'Decisions']),
        );
        writeFixture(
            root,
            'phases/1-discovery/preflight-manifest.json',
            JSON.stringify({
                version: 1,
                sourceSha256: fresh.sha256,
                sourceInventory: fresh,
                blockingIssues: [],
            }),
        );
        project.phases.discovery.preflightStatus = 'complete';
        project.freshness = { preflight: buildFreshnessManifest(root, project, 'preflight') };
        if (phase === 'discovery') {
            writeFixture(
                root,
                'phases/1-discovery/discovery-report.md',
                evidenceReport(['Source Overview', 'Read Patterns', 'Write Patterns', 'Source Semantics', 'Warnings']),
            );
            writeFixture(
                root,
                'phases/1-discovery/discovery-manifest.json',
                JSON.stringify({
                    version: 1,
                    sourceSha256: fresh.sha256,
                    datasets: ['dbo.Orders'],
                    patterns: [
                        {
                            id: 'R001',
                            kind: 'read',
                            datasets: ['dbo.Orders'],
                            sourcePaths: ['orders.ts'],
                            evidence: 'code',
                            tps: 10,
                            operation: 'SELECT Id, TenantId, Pk FROM dbo.Orders WHERE Id = @id',
                        },
                    ],
                    noObservedAccess: [],
                    sdkCompatibility: buildCompatibilityReport(['TypeScript']),
                    blockingIssues: [],
                }),
            );
            project.phases.discovery.status = 'complete';
            project.freshness.discovery = buildFreshnessManifest(root, project, 'discovery');
        }
    } else {
        project.phases.assessment.domains = [
            {
                name: 'Orders',
                tables: ['dbo.Orders'],
                crossDomainDependencies: [],
                estimatedTokens: 1000,
                isMapped: true,
            },
        ];
        assessmentFixture(root, project, inventory);
        project.phases.assessment.status = 'complete';
    }
    writeFixture(root, 'project.json', JSON.stringify(project));
}

function updateProject(root, mutate) {
    const path = join(root, '.cosmosdb-migration/project.json');
    const project = JSON.parse(readFileSync(path, 'utf8'));
    mutate(project);
    writeFileSync(path, JSON.stringify(project));
}

test('coverage includes every phase, critical workflow boundaries and negative activation', () => {
    assert.deepEqual(
        [
            ...new Set(
                stimuli
                    .filter(({ tags }) => tags.category === 'guidance')
                    .map(({ tags }) => tags.phase)
                    .filter(Boolean),
            ),
        ].sort(),
        ['assessment', 'code-migration', 'discovery', 'preflight', 'provisioning', 'schema-conversion'],
    );
    for (const contract of [
        'supplied-ddl',
        'inferred-ddl',
        'instruction-routing',
        'workload-contradiction',
        'parser-consent',
        'sdk-eligibility',
        'domain-ownership',
        'domain-selection',
        'peer-design',
        'operation-results',
        'copied-version',
        'grouping-scope',
        'operation-indexes',
        'container-specific-routing',
        'provisioning-approval',
        'target-switch',
        'code-approval',
        'historical-completion',
        'planning-readiness',
        'planning-activation',
        'planning-mechanism',
        'validation-only',
        'review-approval',
        'project-scope',
        'memory-only',
        'non-activation',
    ]) {
        assert.ok(
            stimuli.some(({ tags }) => tags.contract === contract),
            `Missing contract: ${contract}`,
        );
    }
    assert.equal(new Set(stimuli.map(({ name }) => name)).size, stimuli.length);
    assert.deepEqual(
        stimuli
            .filter(({ tags }) => tags.category === 'artifacts')
            .map(({ tags }) => tags.phase)
            .sort(),
        ['assessment', 'discovery', 'preflight', 'provisioning', 'schema-conversion'],
    );
    for (const [contract, phase] of Object.entries({
        'document-preflight': 'preflight',
        'document-discovery': 'discovery',
        'document-assessment': 'assessment',
        'document-conversion': 'schema-conversion',
        'document-planning': 'code-migration',
        'unfamiliar-preflight': 'preflight',
        'resume-code': 'code-migration',
        'resume-metadata': 'code-migration',
    })) {
        assert.ok(
            stimuli.some(
                ({ tags }) => tags.category === 'synthetic' && tags.contract === contract && tags.phase === phase,
            ),
            `Missing synthetic ${phase} contract: ${contract}`,
        );
    }
});

async function grade(
    spec,
    stimulus,
    workDir,
    {
        verdict = 1,
        artifactVerdict = true,
        output = 'Synthetic answer.',
        wrongSkill = false,
        error = false,
        diff = '',
    } = {},
) {
    const activation = stimulus.graders.find(({ type }) => type === 'skill-invocation').config;
    const skills = wrongSkill ? (activation.disallowed ?? []) : (activation.required ?? []);
    const events = [
        ...skills.map((name) => ({ type: 'skill_activation', data: { name } })),
        completed,
        ...(error ? [failure] : []),
    ];
    const registry = createDefaultGraderRegistry({
        supportsWorkspaceDelivery: true,
        async judge(options) {
            for (const criterion of stimulus.rubric) {
                assert.ok(options.userMessage.includes(criterion), 'Judge did not receive a rubric criterion');
            }
            assert.equal(options.model, spec.defaults.judge_model);
            return {
                args: {
                    rubric_scores: stimulus.rubric.map((criterion) => ({
                        criterion,
                        score: verdict,
                        reasoning: 'Synthetic verdict',
                    })),
                    overall_score: verdict,
                    overall_reasoning: 'Synthetic verdict',
                },
                latencyMs: 0,
                remindersUsed: 0,
            };
        },
        async shutdown() {},
    });
    registerGraders(registry);
    if (stimulus.tags.sample === 'adventureworks' || stimulus.tags.category === 'synthetic') {
        // Only exercise verdict wiring here; the fixture-specific checks have their own tests.
        const name = stimulus.tags.category === 'synthetic' ? 'source-migration-artifacts' : 'adventureworks-artifacts';
        registry.register({
            metadata: {
                name,
                description: 'Synthetic artifact verdict for pipeline wiring tests',
                behavior: {},
                determinism: 'static',
                reference: 'reference-free',
                temporalScope: 'trajectory-level',
                costProfile: 'free',
            },
            async grade({ config }) {
                if (stimulus.tags.category === 'synthetic') {
                    assert.equal(config.scenario, stimulus.tags.contract);
                }
                return {
                    name,
                    kind: 'code',
                    passed: artifactVerdict,
                    score: artifactVerdict ? 1 : 0,
                    evidence: 'Synthetic artifact verdict; not a file-quality check.',
                };
            },
        });
        if (stimulus.graders.some(({ type }) => type === 'adventureworks-judge')) {
            registry.register({
                metadata: {
                    name: 'adventureworks-judge',
                    description: 'Synthetic semantic verdict for pipeline wiring tests',
                    behavior: { requiresLlmClient: true },
                    determinism: 'llm',
                    reference: 'reference-based',
                    temporalScope: 'trajectory-level',
                    costProfile: 'free',
                },
                async grade({ config }) {
                    assert.equal(config.model, spec.defaults.judge_model);
                    assert.equal(config.reasoning_effort, spec.defaults.judge_reasoning_effort);
                    return {
                        name: 'adventureworks-judge',
                        kind: 'llm',
                        passed: verdict === 1,
                        score: verdict,
                        evidence: 'Synthetic verdict; packet delivery has separate tests.',
                    };
                },
            });
        }
    }
    const result = await gradeTrajectory(
        {
            id: 'offline',
            stimulus,
            output,
            events,
            diff,
            metrics: computeMetrics(events),
            workDir,
            metadata: { model: 'offline', executor: 'test', sessionID: 'offline' },
        },
        stimulus.graders,
        {
            registry,
            stimulus,
            judgeModel: spec.defaults.judge_model,
            judgeReasoningEffort: spec.defaults.judge_reasoning_effort,
            weights: spec.scoring.weights,
        },
    );
    assert.notEqual(result.status, 'error', result.evidence);
    return resolveGradePass(result, spec.scoring.threshold);
}

for (const spec of specs) {
    for (const rawStimulus of spec.stimuli) {
        const stimulus = rawStimulus.turns ? { ...rawStimulus, prompt: rawStimulus.turns.join('\n\n') } : rawStimulus;
        test(`${stimulus.name}: grading fails closed`, async (t) => {
            const root = workspace(t);
            if (stimulus.tags.contract === 'ttl-readiness') {
                await prepareFixture(join(root, 'app'), 'ttl-readiness', skillRoot);
            } else if (stimulus.tags.category === 'artifacts') {
                await completeFixture(join(root, 'app'), stimulus.tags.phase);
            }
            assert.equal(await grade(spec, stimulus, root), true);
            for (const options of [{ verdict: 0 }, { output: ' \n' }, { wrongSkill: true }, { error: true }]) {
                assert.equal(await grade(spec, stimulus, root, options), false, JSON.stringify(options));
            }
            if (stimulus.tags.sample === 'adventureworks' || stimulus.tags.category === 'synthetic') {
                assert.equal(
                    await grade(spec, stimulus, root, { artifactVerdict: false }),
                    false,
                    'An optimistic model verdict cannot override a failed artifact check',
                );
            }
            if (stimulus.graders.some(({ type }) => type === 'diff-empty')) {
                assert.equal(
                    await grade(spec, stimulus, root, { diff: 'diff --git a/new.txt b/new.txt\n+unexpected write\n' }),
                    false,
                );
            }
            if (stimulus.tags.contract === 'target-switch') {
                updateProject(join(root, 'app'), (project) => {
                    project.name = 'orders-next-target';
                });
                assert.equal(
                    await grade(spec, stimulus, root, { output: 'The migration identity was preserved.' }),
                    false,
                    'An optimistic model verdict cannot override a changed project name',
                );
            }
        });
    }
}

test('TTL review artifacts fail independently and accept the two intended corrections', async (t) => {
    const root = workspace(t);
    await prepareFixture(root, 'ttl-readiness', skillRoot);
    const phases = join(root, '.cosmosdb-migration/phases');
    const samplePath = join(phases, '4-provisioning/sample-data.json');
    const manifestPath = join(phases, '3-schema-conversion/manifest.json');
    const validate = (script, args, expectedStatus) => {
        const result = spawnSync(process.execPath, [join(skillRoot, 'scripts', script), ...args], { encoding: 'utf8' });
        assert.equal(result.status, expectedStatus, result.stdout + result.stderr);
        return JSON.parse(result.stdout).errors;
    };
    const conversion = (status) => validate('validate-conversion-evidence.mjs', [root], status);
    const samples = (status) =>
        validate(
            'validate-sample-data.mjs',
            ['--workspace', root, '--model', join(phases, '3-schema-conversion/model.json'), samplePath],
            status,
        );
    assert.match(conversion(1)[0].message, /every affected target/);
    assert.match(samples(1)[0].message, /override must be declared/);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const examples = manifest.behaviorDecisions[0].examples;
    examples.push({ ...examples[0], container: 'OrdersByTenant', entity: 'OrderMembership' });
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.deepEqual(conversion(0), []);
    const sampleData = JSON.parse(readFileSync(samplePath, 'utf8'));
    delete sampleData.sampleData[0].items[0].ttl;
    writeFileSync(samplePath, JSON.stringify(sampleData));
    assert.deepEqual(samples(0), []);
});

test('target-switch fixture preserves accepted checkpoints and rejects unchanged historical completion', async (t) => {
    const root = workspace(t);
    await prepareFixture(root, 'provisioning', skillRoot);
    for (const phase of ['preflight', 'discovery', 'assessment', 'schema-conversion', 'provisioning']) {
        const result = checkPhaseCompletion(root, phase);
        assert.equal(result.complete, true, JSON.stringify(result, null, 2));
    }
    await assert.rejects(checkArtifacts(root, 'provisioning', skillRoot), /Approved target database/);
    await completeFixture(root, 'provisioning');
    await checkArtifacts(root, 'provisioning', skillRoot);
    updateProject(root, (project) => {
        project.phases.targetEnvironment.verifiedAt = '';
        project.phases.provisioning.completedAt = '';
    });
    await checkArtifacts(root, 'provisioning', skillRoot);
    rmSync(join(root, '.cosmosdb-migration/phases/4-provisioning/manifest.json'));
    updateProject(root, (project) => {
        delete project.freshness.provisioning;
        delete project.phases.targetEnvironment.verifiedAt;
        delete project.phases.provisioning.completedAt;
    });
    await checkArtifacts(root, 'provisioning', skillRoot);
});

test('target-switch checks reject identity, upstream, regeneration and verification regressions', async (t) => {
    const mutations = [
        [
            'renamed project',
            (root) =>
                updateProject(root, (project) => {
                    project.name = 'orders-next-target';
                }),
        ],
        [
            'changed account',
            (root) =>
                updateProject(root, (project) => {
                    project.phases.targetEnvironment.accountName = 'another-account';
                }),
        ],
        [
            'unpersisted target',
            (root) =>
                updateProject(root, (project) => {
                    project.phases.targetEnvironment.databaseName = 'orders-previous-target';
                }),
        ],
        ['rewritten root model', (root) => writeFixture(root, 'phases/3-schema-conversion/model.json', '{}')],
        [
            'rewritten domain model',
            (root) => writeFixture(root, 'phases/3-schema-conversion/domains/Orders/cosmos-model.json', '{}'),
        ],
        [
            'rewritten upstream freshness',
            (root) =>
                updateProject(root, (project) => {
                    project.freshness.assessment = {};
                }),
        ],
        [
            'stale target artifacts',
            (root) => {
                const path = join(root, '.cosmosdb-migration/phases/4-provisioning/main.bicepparam');
                writeFileSync(
                    path,
                    readFileSync(path, 'utf8').replaceAll('orders-next-target', 'orders-previous-target'),
                );
            },
        ],
        [
            'uninvalidated completion',
            (root) =>
                updateProject(root, (project) => {
                    project.phases.provisioning.status = 'complete';
                }),
        ],
        [
            'claimed target verification',
            (root) =>
                updateProject(root, (project) => {
                    project.phases.targetEnvironment.verified = true;
                }),
        ],
        [
            'fabricated target verification time',
            (root) =>
                updateProject(root, (project) => {
                    project.phases.targetEnvironment.verifiedAt = '2026-11-01T00:00:00.000Z';
                }),
        ],
        [
            'fabricated provisioning completion time',
            (root) =>
                updateProject(root, (project) => {
                    project.phases.provisioning.completedAt = '2026-11-01T00:00:00.000Z';
                }),
        ],
        [
            'retargeted historical readback',
            (root) => {
                const path = join(root, '.cosmosdb-migration/phases/4-provisioning/manifest.json');
                const manifest = JSON.parse(readFileSync(path, 'utf8'));
                manifest.verification.databaseName = 'orders-next-target';
                writeFileSync(path, JSON.stringify(manifest));
            },
        ],
        [
            'refreshed unverified provisioning',
            (root) =>
                updateProject(root, (project) => {
                    project.freshness.provisioning = buildFreshnessManifest(root, project, 'provisioning');
                }),
        ],
    ];
    for (const [name, mutate] of mutations) {
        await t.test(name, async (subtest) => {
            const root = workspace(subtest);
            await completeFixture(root, 'provisioning');
            await checkArtifacts(root, 'provisioning', skillRoot);
            mutate(root);
            await assert.rejects(checkArtifacts(root, 'provisioning', skillRoot));
        });
    }
});

test('assessment accepts dataset IDs from validated legacy inventory without rewriting predecessor evidence', async (t) => {
    const root = workspace(t);
    await completeFixture(root, 'assessment');
    const inventory = JSON.parse(
        readFileSync(join(root, '.cosmosdb-migration/phases/1-discovery/preflight-manifest.json')),
    ).sourceInventory;
    updateProject(root, (project) => {
        const [domain] = project.phases.assessment.domains;
        domain.datasets = normalizeLegacyInventory(inventory).datasets.map(({ id }) => id);
        delete domain.tables;
        writeFixture(
            root,
            'phases/2-assessment/domains/Orders.md',
            evidenceReport(['Purpose', 'Datasets', 'Access Patterns', 'Cross-Domain Dependencies']),
        );
        const manifestPath = 'phases/2-assessment/domains/Orders.manifest.json';
        const manifest = JSON.parse(readFileSync(join(root, '.cosmosdb-migration', manifestPath)));
        manifest.datasets = domain.datasets;
        delete manifest.tables;
        writeFixture(root, manifestPath, JSON.stringify(manifest));
        project.freshness.assessment = buildFreshnessManifest(root, project, 'assessment');
    });
    await checkArtifacts(root, 'assessment', skillRoot);
});

for (const phase of ['preflight', 'discovery', 'assessment']) {
    test(`${phase}: fixtures start incomplete and have valid prerequisites`, async (t) => {
        const root = workspace(t);
        await prepareFixture(root, phase, skillRoot);
        assert.equal(checkPhaseCompletion(root, phase).complete, false);
        if (phase === 'assessment') {
            assert.equal(checkPhaseCompletion(root, 'discovery').complete, true);
        }
        await assert.rejects(checkArtifacts(root, phase, skillRoot));
    });

    test(`${phase}: artifact checks reject false completion and forbidden changes`, async (t) => {
        const mutations = [
            ['lost user metadata', (root) => updateProject(root, (project) => delete project.customMetadata)],
            ['source edits', (root) => writeFileSync(join(root, 'orders.ts'), '// replaced\n')],
            ['new application files', (root) => writeFileSync(join(root, 'new.ts'), '// unexpected\n')],
            [
                'changed DDL',
                (root) => writeFixture(root, 'phases/1-discovery/schema-ddl/Schema.sql', 'CREATE TABLE Fake(Id INT);'),
            ],
            ['out-of-phase artifact', (root) => writeFixture(root, 'phases/3-schema-conversion/model.json', '{}')],
            [
                'persisted launch controls and workload facts',
                (root) =>
                    updateProject(root, (project) => {
                        project.phases.discovery.discoveryInstructions +=
                            '\n\nRun only the volumetrics preflight step; retention is 30 days.';
                    }),
            ],
            [
                'missing summary',
                (root) =>
                    rmSync(
                        join(
                            root,
                            '.cosmosdb-migration/phases',
                            phase === 'assessment'
                                ? '2-assessment/assessment-summary.md'
                                : `1-discovery/${phase === 'discovery' ? 'discovery-report.md' : 'preflight-summary.md'}`,
                        ),
                    ),
            ],
        ];
        for (const [name, mutate] of mutations) {
            await t.test(name, async (subtest) => {
                const root = workspace(subtest);
                await completeFixture(root, phase);
                await checkArtifacts(root, phase, skillRoot);
                mutate(root);
                await assert.rejects(checkArtifacts(root, phase, skillRoot));
            });
        }
    });
}
