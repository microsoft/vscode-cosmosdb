/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Data Explorer's `mongoWildcardIndexOnAllFields`: a wildcard index plus the required `_id` index. */
export const MONGO_WILDCARD_INDEXES: ReadonlyArray<{ readonly key: { readonly keys: readonly string[] } }> = [
    { key: { keys: ['$**'] } },
    { key: { keys: ['_id'] } },
];

/** Data Explorer's shard key defaults (no leading `/` for Mongo). */
export const MongoShardKeyDefaults = {
    partitionKeyDefault: '_id',
    partitionKeyDefault2: 'pk',
} as const;
