/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import {
    type FullTextAnalysisSpec,
    type FullTextIndex,
    type FullTextPath,
    type FullTextPolicy,
} from '../types/resources.js';
import { isFullTextSearchPreviewFeaturesEnabled } from './account.js';

// Ported from Data Explorer `Explorer/Controls/FullTextSeach/FullTextPolicyUtils.ts`.

export type StopwordValidationError = 'languageRequired' | 'presetRequired' | 'invalidPreset' | 'invalidWord';

export const fullTextLanguages = [
    { value: 'en-US', legacyId: '1033', label: 'english' },
    { value: 'fr-FR', legacyId: '1036', label: 'french' },
    { value: 'de-DE', legacyId: '1031', label: 'german' },
    { value: 'es-ES', legacyId: '3082', label: 'spanish' },
    { value: 'it-IT', legacyId: '1040', label: 'italian' },
    { value: 'pt-PT', legacyId: '2070', label: 'portuguesePortugal' },
    { value: 'pt-BR', legacyId: '1046', label: 'portugueseBrazil' },
] as const;

export type FullTextLanguageLabel = (typeof fullTextLanguages)[number]['label'];

export const createDefaultFullTextPolicy = (): FullTextPolicy => ({ defaultLanguage: 'en-US', fullTextPaths: [] });

/** Languages offered by the editor: English only unless the preview-features capability is enabled. */
export const getFullTextLanguageOptions = (
    account: AccountSnapshot,
    englishOnly = false,
): Array<{ value: string; label: FullTextLanguageLabel }> => {
    const multiLanguage = isFullTextSearchPreviewFeaturesEnabled(account) && !englishOnly;
    return fullTextLanguages
        .filter((language) => language.value === 'en-US' || multiLanguage)
        .map(({ value, label }) => ({ value, label }));
};

export const getFullTextDefaultLanguage = (policy: FullTextPolicy): string =>
    policy.defaultSpec?.language ?? policy.defaultLanguage ?? 'en-US';

export const getStopwordPresets = (packageName: string | undefined, language: string): string[] => {
    if (packageName === 'standard') {
        return ['none', 'basic'];
    }
    if (packageName === undefined || packageName === 'legacy') {
        return language === 'en-US' || language === '1033' ? ['none', 'extended'] : ['none'];
    }
    return [];
};

export const isSupportedFullTextPolicy = (policy: FullTextPolicy): boolean => {
    if (policy.package !== undefined && policy.package !== 'legacy' && policy.package !== 'standard') {
        return false;
    }
    const specs: (FullTextAnalysisSpec | undefined)[] = [
        { language: policy.defaultLanguage },
        policy.defaultSpec,
        ...policy.fullTextPaths,
    ];
    return specs.every(
        (spec) =>
            !spec ||
            ((!spec.language ||
                fullTextLanguages.some(
                    ({ value, legacyId }) => value === spec.language || legacyId === spec.language,
                )) &&
                (spec.stopWordListKind === undefined ||
                    ['none', 'basic', 'extended'].includes(spec.stopWordListKind)) &&
                (spec.tokenizer === undefined || spec.tokenizer === 'word') &&
                (spec.filters === undefined ||
                    spec.filters.every((filter) => ['lowercase', 'ascii', 'stop', 'stem'].includes(filter)))),
    );
};

export const getStopwordValidationError = (
    spec: FullTextAnalysisSpec | undefined,
    packageName: string | undefined,
): StopwordValidationError | undefined => {
    if (!spec) {
        return undefined;
    }
    const hasWords = spec.addStopWords !== undefined || spec.removeStopWords !== undefined;
    if ((spec.language !== undefined || spec.stopWordListKind !== undefined || hasWords) && !spec.language) {
        return 'languageRequired';
    }
    if (hasWords && spec.stopWordListKind === undefined) {
        return 'presetRequired';
    }
    if (
        spec.stopWordListKind !== undefined &&
        !getStopwordPresets(packageName, spec.language ?? 'en-US').includes(spec.stopWordListKind)
    ) {
        return 'invalidPreset';
    }
    // Mirrors the server's whitespace/control/punctuation checks without normalizing customer words.
    const invalidWord = /[\s\p{Cc}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e\p{P}]/u;
    if ([...(spec.addStopWords ?? []), ...(spec.removeStopWords ?? [])].some((word) => invalidWord.test(word))) {
        return 'invalidWord';
    }
    return undefined;
};

export const isFullTextPolicyValid = (
    policy: FullTextPolicy,
    lockedIndexes: readonly FullTextIndex[] = [],
): boolean => {
    // Policies this editor cannot represent are preserved read-only and must not block the form.
    if (!isSupportedFullTextPolicy(policy)) {
        return true;
    }
    const lockedPaths = new Set(lockedIndexes.map(({ path }) => path));
    const paths = policy.fullTextPaths.map(({ path }) => path);
    return (
        paths.every((path) => path.trim().length > 0) &&
        new Set(paths).size === paths.length &&
        (lockedPaths.size > 0 || getStopwordValidationError(policy.defaultSpec, policy.package) === undefined) &&
        policy.fullTextPaths.every(
            (path) => lockedPaths.has(path.path) || getStopwordValidationError(path, policy.package) === undefined,
        )
    );
};

export const setFullTextDefaultLanguage = (policy: FullTextPolicy, language: string): FullTextPolicy => ({
    ...policy,
    ...(!policy.defaultSpec || policy.defaultLanguage !== undefined ? { defaultLanguage: language } : {}),
    ...(policy.defaultSpec ? { defaultSpec: { ...policy.defaultSpec, language } } : {}),
});

const analysisFields = [
    'language',
    'stopWordListKind',
    'addStopWords',
    'removeStopWords',
    'tokenizer',
    'filters',
] as const;

export const isFullTextPathInherited = (path: FullTextPath): boolean =>
    analysisFields.every((field) => path[field] === undefined);

export const inheritFullTextPathAnalysis = (path: FullTextPath): FullTextPath => {
    const result = { ...path };
    for (const field of analysisFields) {
        delete result[field];
    }
    return result;
};

/** Full-text indexes Data Explorer creates for a new container: one per policy path. */
export const getFullTextIndexes = (policy: FullTextPolicy): FullTextIndex[] =>
    policy.fullTextPaths.map(({ path }) => ({ path }));
