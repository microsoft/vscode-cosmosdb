/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type PartitionKeyDefinition } from '@azure/cosmos';
import { type CosmosDBRecordIdentifier, type SerializedQueryResult } from '../../../../cosmosdb/types/queryResult';
import { arePartitionKeysEqual, getDocumentId } from '../../../../utils/document';

export function getDeletedRows(
    result: SerializedQueryResult | null,
    partitionKey: PartitionKeyDefinition | undefined,
    deletedDocuments: readonly CosmosDBRecordIdentifier[],
): ReadonlySet<number> {
    const rows = new Set<number>();
    if (!result || deletedDocuments.length === 0) return rows;

    const deletedById = new Map<string, CosmosDBRecordIdentifier[]>();
    for (const document of deletedDocuments) {
        if (!document.id) continue;

        const matches = deletedById.get(document.id);
        if (matches) {
            matches.push(document);
        } else {
            deletedById.set(document.id, [document]);
        }
    }

    result.documents.forEach((value, row) => {
        if (!value || typeof value !== 'object' || Array.isArray(value) || !('id' in value)) return;
        if (typeof value.id !== 'string') return;

        const candidates = deletedById.get(value.id);
        if (!candidates) return;

        const document = getDocumentId(value, partitionKey);
        if (
            document &&
            candidates.some(
                (deleted) =>
                    arePartitionKeysEqual(deleted.partitionKey, document.partitionKey) &&
                    (!deleted._rid || !document._rid || deleted._rid === document._rid),
            )
        ) {
            rows.add(row);
        }
    });

    return rows;
}
