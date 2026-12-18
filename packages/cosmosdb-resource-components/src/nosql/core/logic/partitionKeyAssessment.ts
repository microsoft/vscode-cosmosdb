/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type StringKey } from '../strings/index.js';
import { MAX_PARTITION_KEY_PATHS } from './constants.js';

export const FINAL_ID_PATH = '/id';

export type PartitionKeyAssessmentKind =
    | 'empty'
    | 'hotPartition'
    | 'lowCardinality'
    | 'idKey'
    | 'growthProtection'
    | 'noRisk';

export type PartitionKeyAssessmentSeverity = 'success' | 'warning' | 'error';

export interface PartitionKeyAssessment {
    kind: PartitionKeyAssessmentKind;
    severity: PartitionKeyAssessmentSeverity;
    /** Errors block creation in the New Container form. */
    blocking: boolean;
    title: StringKey;
    message: StringKey;
}

const TIME_LIKE_EXACT = /(^|_)(time|timestamp|date|createdat|updatedat)$/;
const TIME_LIKE_SUFFIX = /(time|timestamp|date)$/i;
const SEQUENTIAL = ['sequence', 'counter', 'number', 'index'];
const LOW_CARDINALITY = ['type', 'status', 'category', 'state', 'priority', 'region', 'country', 'boolean', 'active'];

const result = (
    kind: PartitionKeyAssessmentKind,
    severity: PartitionKeyAssessmentSeverity,
    title: StringKey,
    message: StringKey,
): PartitionKeyAssessment => ({ kind, severity, blocking: severity === 'error', title, message });

/** True when the hierarchical key ends with the "final `/id`" growth-protection level. */
export const hasFinalIdLevel = (paths: readonly string[]): boolean =>
    paths.length > 1 && paths[paths.length - 1].trim() === FINAL_ID_PATH;

/** The user-entered hierarchical levels: everything after the first path, without the final `/id` level. */
export const getHierarchicalLevels = (paths: readonly string[]): string[] =>
    paths.slice(1, hasFinalIdLevel(paths) ? -1 : undefined);

/** Rebuilds the partition key paths from the New Container form's parts: first path, extra levels and the final `/id`. */
export const composePartitionKeyPaths = (first: string, levels: readonly string[], finalId: boolean): string[] =>
    [first, ...levels, ...(finalId ? [FINAL_ID_PATH] : [])].slice(0, MAX_PARTITION_KEY_PATHS);

/**
 * Partition-key guardrails from the New Container design. Only the first path is assessed; rules and their
 * order follow the design prototype exactly: empty, hot partition (time-like or sequential), low cardinality, `/id`,
 * final `/id` growth protection, otherwise no common risks.
 */
export const assessPartitionKey = (paths: readonly string[]): PartitionKeyAssessment => {
    const path = (paths[0] ?? '').trim();
    if (!path) {
        return result(
            'empty',
            'error',
            'createContainer.assessment.emptyTitle',
            'createContainer.assessment.emptyMessage',
        );
    }
    const leaf = path.replace(/^\/+/, '').toLowerCase();
    if (TIME_LIKE_EXACT.test(leaf) || TIME_LIKE_SUFFIX.test(leaf) || SEQUENTIAL.includes(leaf)) {
        return result(
            'hotPartition',
            'error',
            'createContainer.assessment.hotPartitionTitle',
            'createContainer.assessment.hotPartitionMessage',
        );
    }
    if (LOW_CARDINALITY.includes(leaf)) {
        return result(
            'lowCardinality',
            'error',
            'createContainer.assessment.lowCardinalityTitle',
            'createContainer.assessment.lowCardinalityMessage',
        );
    }
    if (path === FINAL_ID_PATH) {
        return result(
            'idKey',
            'success',
            'createContainer.assessment.idKeyTitle',
            'createContainer.assessment.idKeyMessage',
        );
    }
    if (hasFinalIdLevel(paths)) {
        return result(
            'growthProtection',
            'warning',
            'createContainer.assessment.growthProtectionTitle',
            'createContainer.assessment.growthProtectionMessage',
        );
    }
    return result(
        'noRisk',
        'success',
        'createContainer.assessment.noRiskTitle',
        'createContainer.assessment.noRiskMessage',
    );
};
