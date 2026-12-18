/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    createTableTranslator,
    format,
    mergeStringTables,
    type FormatValues,
} from '../../../shared/core/strings/index.js';
import { en, type StringKey, type StringOverrides, type StringTable } from './en.generated.js';

export { en, format };
export type { FormatValues, StringKey, StringOverrides, StringTable };

/**
 * Shared design copy moved from `createContainer.*` to `setup.*` in 0.12.0. The old keys stay in the table (deprecated)
 * and a host override of an old key still applies to its `setup.*` key, unless that key is overridden too.
 */
type SetupKeyName<Key> = Key extends `setup.${infer Name}` ? Name : never;

const DEPRECATED_SETUP_KEYS = [
    'change',
    'editing',
    'done',
    'optional',
    'recommendedSetup',
    'reviewAndCreate',
    'throughputLabel',
    'autoscaleSummary',
    'manualSummary',
    'costAutoscale',
    'costManual',
    'autoscaleHelper',
    'manualHelper',
    'requiredRu',
    'sharedThroughputSummary',
    'sharedThroughputNote',
    'databaseName',
    'databaseNameTooltip',
    'databaseNamePlaceholder',
    'helpLead',
    'helpText',
    'openInVsCode',
] as const satisfies ReadonlyArray<SetupKeyName<StringKey>>;

const withDeprecatedKeys = (overrides?: StringOverrides): StringOverrides | undefined => {
    if (!overrides) {
        return overrides;
    }
    const resolved: StringOverrides = { ...overrides };
    for (const name of DEPRECATED_SETUP_KEYS) {
        const old = overrides[`createContainer.${name}`];
        if (!resolved[`setup.${name}`] && old) {
            resolved[`setup.${name}`] = old;
        }
    }
    return resolved;
};

export const mergeStrings = (base: StringTable, overrides?: StringOverrides): StringTable =>
    mergeStringTables(base, withDeprecatedKeys(overrides));

export type Translate = (key: StringKey, values?: FormatValues) => string;

export const createTranslator = (overrides?: StringOverrides): Translate =>
    createTableTranslator(en, withDeprecatedKeys(overrides));
