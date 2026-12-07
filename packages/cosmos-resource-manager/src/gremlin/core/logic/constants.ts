/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Vertex properties Azure Cosmos DB for Apache Gremlin does not accept as partition keys. */
export const RESERVED_GRAPH_PARTITION_KEYS = ["/id", "/label"] as const;

/**
 * Data Explorer's native constraint attributes on the graph partition key input, kept as they are (hard-coded English,
 * not localized; G3 / K2). Browsers compile `pattern` with the `v` flag, where this pattern is invalid and therefore
 * ignored, so in current browsers only the `title` tooltip shows.
 */
export const GRAPH_PARTITION_KEY_PATTERN = "^/[^/]*";
export const GRAPH_PARTITION_KEY_TITLE = "May not use composite partition key";
