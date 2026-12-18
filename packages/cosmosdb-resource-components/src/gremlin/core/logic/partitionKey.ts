/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { PARTITION_KEY_VERSION } from '../../../shared/core/logic/partitionKey.js';
import { type PartitionKey } from '../../../shared/core/types/resources.js';
import { RESERVED_GRAPH_PARTITION_KEYS } from './constants.js';

/**
 * `/id` and `/label`, compared after trimming and ignoring case (F1). Data Explorer compares the untrimmed value
 * exactly, so `/ID` or `/id ` pass its check; nested paths such as `/id/x` are allowed (GR18).
 */
export const isReservedGraphPartitionKey = (value: string): boolean =>
    (RESERVED_GRAPH_PARTITION_KEYS as readonly string[]).includes(value.trim().toLowerCase());

/** Data Explorer's Gremlin submit mapping: trimmed, single path, `Hash`, version 2 (never MultiHash or hash v1). */
export const buildGraphPartitionKey = (value: string): PartitionKey => ({
    paths: [value.trim()],
    kind: 'Hash',
    version: PARTITION_KEY_VERSION,
});
