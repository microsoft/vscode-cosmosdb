/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from 'node:path';
import { createPacketJudge, JudgeEvidenceError } from '../../packet-judge.mjs';
import { buildJudgeEvidence, judgeEvidenceGroups } from './judge-evidence.mjs';
import { verifySample } from './sample.mjs';

export { createPacketJudgeRequest } from '../../packet-judge.mjs';

export function createAdventureWorksJudge({
    checkArtifacts,
    createClient,
    checkSample = verifySample,
    sample = process.env.MIGRATION_EVAL_ADVENTUREWORKS_SOURCE,
}) {
    return createPacketJudge({
        name: 'adventureworks-judge',
        description: 'Grade complete, bounded phase evidence without repository browsing',
        createClient,
        prepareEvidence({ trajectory, stimulus, config }) {
            if (!sample)
                throw new JudgeEvidenceError('evidence-unavailable', 'Pinned application source is unavailable');
            checkSample(sample);
            let structuralValidation;
            try {
                checkArtifacts(
                    join(trajectory.workDir, 'app'),
                    ['inferred-ddl', 'handoff-planning'].includes(stimulus.tags.scenario)
                        ? stimulus.tags.scenario
                        : stimulus.tags.phase,
                    sample,
                );
                structuralValidation = {
                    passed: true,
                    scope: 'Independent artifact, source-preservation and phase-boundary checks; not proof of semantic correctness or deployed behavior.',
                };
            } catch (error) {
                structuralValidation = {
                    passed: false,
                    error: error instanceof Error ? error.message : String(error),
                };
            }
            const groups = judgeEvidenceGroups(stimulus, config).map((group) => ({
                ...group,
                evidence: buildJudgeEvidence(trajectory, stimulus, structuralValidation, group.scope),
            }));
            return { structuralValidation, groups };
        },
    });
}
