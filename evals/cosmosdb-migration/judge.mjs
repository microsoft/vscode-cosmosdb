/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
    auditJudgeEvents,
    confinedJudgeFile,
    createPacketJudge,
    JudgeEvidenceError,
    parseJudgeJson,
    readJudgeText,
} from '../packet-judge.mjs';

export const MAX_SOURCE_EVIDENCE_BYTES = 384_000;

export function buildSourceJudgeEvidence(trajectory, stimulus, structuralValidation) {
    const workDir = realpathSync(trajectory.workDir);
    if (lstatSync(join(workDir, 'app')).isSymbolicLink()) {
        throw new JudgeEvidenceError('evidence-path', 'The application root must not be a symlink');
    }
    const root = realpathSync(join(workDir, 'app'));
    const files = [];
    let fileBytes = 0;
    const tooLarge = () => {
        throw new JudgeEvidenceError(
            'evidence-too-large',
            `Source migration evidence exceeds ${MAX_SOURCE_EVIDENCE_BYTES} bytes. No content was truncated.`,
        );
    };
    const walk = (directory = '') => {
        const path = directory ? confinedJudgeFile(root, directory) : root;
        for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) =>
            a.name.localeCompare(b.name, 'en'),
        )) {
            const relative = directory ? `${directory}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
                walk(relative);
                continue;
            }
            const { bytes, text } = readJudgeText(root, relative);
            const json = relative.endsWith('.json');
            const file = {
                path: `app/${relative}`,
                role: relative.startsWith('.cosmosdb-migration/') ? 'migration checkpoint or output' : 'source input',
                sha256: createHash('sha256').update(bytes).digest('hex'),
                sourceBytes: bytes.length,
                representation: json ? 'complete JSON, compact serialization' : 'complete text',
                content: json ? JSON.stringify(parseJudgeJson(text)) : text,
            };
            fileBytes += Buffer.byteLength(JSON.stringify(file));
            if (fileBytes > MAX_SOURCE_EVIDENCE_BYTES) tooLarge();
            files.push(file);
        }
    };
    walk();
    const packet = {
        version: 1,
        phase: stimulus.tags.phase,
        scope: 'complete',
        structuralValidation,
        files,
        agentOutput: trajectory.output,
        audit: auditJudgeEvents(trajectory.events),
        exclusions: [
            'All final app/ files are delivered after independent artifact and boundary validation.',
            'Skills, setup helpers and files outside app/ are not judge evidence.',
            'Tool-result bodies and reasoning/token events are omitted. Success flags alone do not prove command exit codes.',
            'Migration artifact patch bodies may be represented by paths and hashes; final files are included in full.',
        ],
    };
    const text = JSON.stringify(packet);
    const bytes = Buffer.byteLength(text);
    if (bytes > MAX_SOURCE_EVIDENCE_BYTES) tooLarge();
    return { packet, text, bytes };
}

export function createSourceMigrationJudge({ checkArtifacts, createClient }) {
    return createPacketJudge({
        name: 'source-migration-judge',
        description: 'Grade complete, bounded source migration evidence without repository browsing',
        createClient,
        retryTransientErrors: true,
        async prepareEvidence(input) {
            const result = await checkArtifacts(input);
            if (!result.passed) throw new JudgeEvidenceError('evidence-invalid', result.evidence);
            const structuralValidation = {
                passed: true,
                scope: 'Independent source, artifact, freshness and phase-boundary checks; not semantic endorsement.',
            };
            const { stimulus, trajectory } = input;
            return {
                structuralValidation,
                groups: [
                    {
                        scope: 'complete',
                        indices: stimulus.rubric.map((_, index) => index),
                        rubric: stimulus.rubric,
                        evidence: buildSourceJudgeEvidence(trajectory, stimulus, structuralValidation),
                    },
                ],
            };
        },
    });
}
