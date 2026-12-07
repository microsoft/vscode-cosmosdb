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

/** Every `/cassandra` English string, keyed like `/nosql`'s where the shared code reads them. */
export const mergeStrings = (base: StringTable, overrides?: StringOverrides): StringTable =>
    mergeStringTables(base, overrides);

export type Translate = (key: StringKey, values?: FormatValues) => string;

export const createTranslator = (overrides?: StringOverrides): Translate => createTableTranslator(en, overrides);
