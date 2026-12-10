/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type UniqueKeyPolicy } from '../types/resources.js';

export {
    createAllPropertiesIndexedPolicy,
    createNoPropertiesIndexedPolicy,
} from '../../../shared/core/logic/policies.js';

/** Data Explorer `parseUniqueKeys` for NoSQL: each entry is a comma-separated list of paths. */
export const parseUniqueKeys = (uniqueKeys: string[]): UniqueKeyPolicy | undefined => {
    if (uniqueKeys.length === 0) {
        return undefined;
    }
    const policy: UniqueKeyPolicy = { uniqueKeys: [] };
    for (const uniqueKey of uniqueKeys) {
        if (!uniqueKey) {
            continue;
        }
        const paths = uniqueKey
            .split(',')
            .filter((path) => path.length > 0)
            .map((path) => path.trim());
        if (paths.length > 0) {
            policy.uniqueKeys.push({ paths });
        }
    }
    return policy;
};

export { isValidCosmosDbResourceId, VALID_COSMOS_DB_ID_INPUT_PATTERN } from '../../../shared/core/logic/ids.js';
