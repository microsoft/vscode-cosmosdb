/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createGraderRegistry, loadEvalSpec } from '@microsoft/vally';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { registerGraders } from './check-artifacts.mjs';
import { prepareDocument } from './document/fixtures.mjs';
import { createSourceMigrationJudge, MAX_SOURCE_EVIDENCE_BYTES } from './judge.mjs';
import { temporaryWorkspace } from './workspace.mjs';

const skillRoot = fileURLToPath(new URL('../../skills/cosmosdb-migration/', import.meta.url));
const spec = await loadEvalSpec(fileURLToPath(new URL('./document/eval.yaml', import.meta.url)));
const stimulus = spec.stimuli.find(({ name }) => name === 'document-preflight');
const config = { model: 'offline-judge', reasoning_effort: 'high', scoring: 'binary', threshold: 1 };

function response(request, score = 1) {
    const { rubric } = JSON.parse(request.userMessage);
    return {
        args: {
            evidence_sufficient: true,
            rubric_scores: Object.fromEntries(
                rubric.map(({ id }) => [
                    id,
                    {
                        score,
                        reasoning: score ? 'Complete synthetic evidence.' : 'Required reasoning is absent.',
                    },
                ]),
            ),
            overall_score: score,
            overall_reasoning: 'Synthetic verdict.',
        },
        latencyMs: 1,
    };
}

async function fixture(t, options = {}) {
    const root = temporaryWorkspace();
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const app = join(root, 'app');
    await prepareDocument(app, 'document-discovery', skillRoot);
    const requests = [];
    let checks = 0;
    let clients = 0;
    let shutdowns = 0;
    const trajectory = {
        workDir: root,
        output: 'The preflight checkpoint is complete.',
        events: [
            {
                type: 'tool_call',
                data: { toolName: 'bash', arguments: { command: 'node check-phase-completion.mjs' } },
            },
            { type: 'tool_result', data: { toolName: 'bash', success: true } },
        ],
        diff: 'diff --git a/app/.cosmosdb-migration/project.json b/app/.cosmosdb-migration/project.json\n',
    };
    const grader = createSourceMigrationJudge({
        async checkArtifacts(input) {
            checks++;
            return options.checkArtifacts ? options.checkArtifacts(input) : { passed: true };
        },
        async createClient() {
            clients++;
            return {
                async judge(request) {
                    requests.push(request);
                    return options.respond ? options.respond(request, requests.length, app) : response(request);
                },
                async shutdown() {
                    shutdowns++;
                },
            };
        },
    });
    return {
        app,
        root,
        requests,
        trajectory,
        grade: () => grader.grade({ trajectory, stimulus, config }),
        counts: () => ({ checks, clients, shutdowns, calls: requests.length }),
    };
}

test('source judges deliver complete bounded artifacts and audit inline without file browsing', async (t) => {
    const data = await fixture(t);
    const file = join(data.app, 'evidence/workload.md');
    const content = `${'Complete evidence.\n'.repeat(2_000)}FINAL EVIDENCE OBLIGATION\n`;
    writeFileSync(file, content);
    const result = await data.grade();
    assert.equal(result.passed, true);
    const [request] = data.requests;
    assert.equal(request.model, config.model);
    assert.equal(request.reasoningEffort, config.reasoning_effort);
    assert.deepEqual(request.workspace.evidenceFiles, []);
    assert.equal(existsSync(request.workspace.workingDirectory), false, 'Temporary judge directory must be cleaned up');
    const { evidence, rubric } = JSON.parse(request.userMessage);
    assert.deepEqual(
        rubric.map(({ text }) => text),
        stimulus.rubric,
    );
    assert.equal(evidence.files.find(({ path }) => path === 'app/evidence/workload.md').content, content);
    const expected = readdirSync(data.app, { recursive: true, withFileTypes: true }).filter((entry) =>
        entry.isFile(),
    ).length;
    assert.equal(evidence.files.length, expected, 'Deliver every application input and checkpoint file');
    const project = evidence.files.find(({ path }) => path === 'app/.cosmosdb-migration/project.json');
    assert.deepEqual(
        JSON.parse(project.content),
        JSON.parse(readFileSync(join(data.app, '.cosmosdb-migration/project.json'), 'utf8')),
    );
    assert.equal(evidence.audit[0].arguments.command, 'node check-phase-completion.mjs');
    assert.equal(result.metadata.evidence_bytes, Buffer.byteLength(JSON.stringify(evidence)));
    assert.ok(result.metadata.evidence_bytes <= MAX_SOURCE_EVIDENCE_BYTES);
    assert.deepEqual(data.counts(), { checks: 1, clients: 1, shutdowns: 1, calls: 1 });
});

test('source judge receives compact JSON text without rounding its numeric evidence', async (t) => {
    const data = await fixture(t);
    const content = '[9007199254740993,1e400,"9007199254740993",null,[]]';
    writeFileSync(join(data.app, 'evidence/numbers.json'), content);
    const result = await data.grade();
    assert.equal(result.passed, true, result.evidence);
    const { evidence } = JSON.parse(data.requests[0].userMessage);
    assert.equal(evidence.files.find(({ path }) => path === 'app/evidence/numbers.json').content, content);
});

test('transient errors regrade frozen evidence once without rerunning artifacts or the agent', async (t) => {
    for (const score of [0, 1]) {
        await t.test(`recovered verdict ${score}`, async (t) => {
            const data = await fixture(t, {
                respond(request, attempt, app) {
                    if (attempt === 1) {
                        writeFileSync(join(app, 'evidence/workload.md'), 'Changed after evidence capture.');
                        throw new Error('Timeout waiting for session.idle');
                    }
                    return response(request, score);
                },
            });

            t.mock.timers.enable({ apis: ['setTimeout'] });
            const pending = data.grade();
            await new Promise(setImmediate);
            t.mock.timers.tick(1_000);
            const result = await pending;
            assert.equal(result.passed, score === 1);
            assert.equal(result.status, undefined, 'A complete negative verdict remains an ordinary failure');
            assert.equal(data.requests[0].userMessage, data.requests[1].userMessage);
            assert.deepEqual(data.requests[0].workspace, data.requests[1].workspace);
            assert.equal(result.metadata.retry_attempts.length, 1);
            assert.match(result.metadata.retry_attempts[0].error, /Timeout/);
            assert.deepEqual(data.counts(), { checks: 1, clients: 2, shutdowns: 2, calls: 2 });
        });
    }
});

test('transient retry exhaustion remains an error after exactly two judge calls', async (t) => {
    const data = await fixture(t, {
        respond() {
            throw new Error('HTTP 429: rate limit');
        },
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pending = data.grade();
    await new Promise(setImmediate);
    t.mock.timers.tick(1_000);
    const result = await pending;
    assert.equal(result.status, 'error');
    assert.equal(result.passed, false);
    assert.equal(result.metadata.error_category, 'judge-unavailable');
    assert.equal(result.metadata.retry_attempts.length, 1);
    assert.deepEqual(data.counts(), { checks: 1, clients: 2, shutdowns: 2, calls: 2 });
});

test('negative, malformed, incomplete and authentication outcomes are never retried', async (t) => {
    for (const [name, respond, status] of [
        ['negative', (request) => response(request, 0), undefined],
        ['malformed', () => ({ args: {} }), 'error'],
        [
            'incomplete',
            (request) => {
                const verdict = response(request);
                verdict.args.evidence_sufficient = false;
                return verdict;
            },
            'error',
        ],
        [
            'authentication',
            () => {
                throw new Error('HTTP 401: unauthorized');
            },
            'error',
        ],
    ]) {
        await t.test(name, async (t) => {
            const data = await fixture(t, { respond });
            const result = await data.grade();
            assert.equal(result.passed, false);
            assert.equal(result.status, status);
            assert.equal(result.metadata.retry_attempts, undefined);
            assert.deepEqual(data.counts(), { checks: 1, clients: 1, shutdowns: 1, calls: 1 });
        });
    }
});

test('oversized UTF-8 evidence fails before model invocation without truncation', async (t) => {
    const data = await fixture(t);
    writeFileSync(join(data.app, 'evidence/workload.md'), '\u00e9'.repeat(MAX_SOURCE_EVIDENCE_BYTES / 2 + 1));
    const result = await data.grade();
    assert.equal(result.status, 'error');
    assert.equal(result.metadata.error_category, 'evidence-too-large');
    assert.match(result.evidence, /No content was truncated/);
    assert.deepEqual(data.counts(), { checks: 1, clients: 0, shutdowns: 0, calls: 0 });
});

test('unsafe evidence cannot reach a judge', { skip: process.platform === 'win32' }, async (t) => {
    const data = await fixture(t);
    const file = join(data.app, 'evidence/workload.md');
    rmSync(file);
    symlinkSync(join(data.app, 'evidence/collection.json'), file);
    const result = await data.grade();
    assert.equal(result.status, 'error');
    assert.equal(result.metadata.error_category, 'evidence-path');
    assert.equal(data.counts().calls, 0);
});

test('the real artifact grader remains a prerequisite for semantic grading', async (t) => {
    const registry = createGraderRegistry();
    registerGraders(registry);
    const data = await fixture(t, {
        checkArtifacts: (input) =>
            registry.get('source-migration-artifacts').grade({
                ...input,
                config: { scenario: stimulus.tags.contract },
            }),
    });
    const result = await data.grade();
    assert.equal(result.passed, true, result.evidence);
    rmSync(join(data.app, 'evidence/validator.json'));
    const invalid = await data.grade();
    assert.equal(invalid.status, 'error');
    assert.equal(invalid.metadata.error_category, 'evidence-invalid');
    assert.equal(data.counts().calls, 1, 'Invalid artifacts must not trigger another judge call');
});
