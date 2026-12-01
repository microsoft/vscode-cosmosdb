/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type Container,
    type ItemDefinition,
    type PartitionKey,
    type PartitionKeyDefinition,
    type Resource,
} from '@azure/cosmos';
import * as l10n from '@vscode/l10n';
import { arePartitionKeysEqual, extractPartitionKey } from '../../utils/document';
import { CosmosDBHiddenFields } from '../cosmosdb-shared-constants';
import { type NoSqlQueryConnection } from '../NoSqlQueryConnection';
import { resolveEffectivePriorityLevel } from '../priorityLevel';
import { withContainer } from '../session/DocumentSession';
import { validateDocument } from '../utils/validateDocument';

type DocumentTarget = { id: string; partitionKey?: PartitionKey; rid: string; etag: string };

export type DocumentFileSnapshot = { text: string; target?: DocumentTarget };

export class DocumentFileDescriptor {
    constructor(
        private readonly connection: NoSqlQueryConnection,
        private readonly containerRid: string,
        private readonly partitionKey: PartitionKeyDefinition | undefined,
        public readonly containerLabel: string,
    ) {}

    public newDraft(): DocumentFileSnapshot {
        return { text: JSON.stringify({ id: '' }, null, 2) };
    }

    public async open(item: ItemDefinition): Promise<DocumentFileSnapshot> {
        if (!item.id || typeof item._rid !== 'string' || !item._rid) {
            throw new Error(l10n.t('This item does not have a usable identity. Refresh the items list and try again.'));
        }

        return this.read({
            id: item.id,
            partitionKey: this.getPartitionKey(item),
            rid: item._rid,
        });
    }

    public async reload(snapshot: DocumentFileSnapshot): Promise<DocumentFileSnapshot> {
        return snapshot.target ? this.read(snapshot.target) : this.newDraft();
    }

    public async upload(snapshot: DocumentFileSnapshot, text: string): Promise<DocumentFileSnapshot> {
        const document = this.parse(text);
        const target = snapshot.target;
        const partitionKey = this.getPartitionKey(document);
        const priorityLevel = resolveEffectivePriorityLevel(this.connection);

        if (target && (document.id !== target.id || !arePartitionKeysEqual(partitionKey, target.partitionKey))) {
            throw new Error(l10n.t('The item ID and partition key cannot be changed in this editor.'));
        }

        const record = await performCloudOperation(this.connection, async (container) => {
            if (target) {
                const response = await container.item(target.id, target.partitionKey).replace(document, {
                    priorityLevel,
                    contentResponseOnWriteEnabled: true,
                    accessCondition: { type: 'IfMatch', condition: target.etag },
                });
                return response.resource;
            }

            const currentContainer = (await container.read()).resource;
            if (!this.containerRid || currentContainer?._rid !== this.containerRid) {
                return undefined;
            }

            return (await container.items.create(document, { priorityLevel, contentResponseOnWriteEnabled: true }))
                .resource;
        });

        return this.snapshot(record, { id: document.id, partitionKey, rid: target?.rid });
    }

    private async read(target: Omit<DocumentTarget, 'etag'>): Promise<DocumentFileSnapshot> {
        const priorityLevel = resolveEffectivePriorityLevel(this.connection);
        const record = await performCloudOperation(
            this.connection,
            async (container) =>
                (await container.item(target.id, target.partitionKey).read<ItemDefinition>({ priorityLevel })).resource,
        );

        return this.snapshot(record, target);
    }

    private snapshot(
        record: (ItemDefinition & Resource) | undefined,
        expected: Omit<DocumentTarget, 'etag' | 'rid'> & { rid?: string },
    ): DocumentFileSnapshot {
        if (
            !record?._rid ||
            !record._etag ||
            record.id !== expected.id ||
            (expected.rid !== undefined && record._rid !== expected.rid) ||
            !arePartitionKeysEqual(this.getPartitionKey(record), expected.partitionKey)
        ) {
            throw new Error(
                l10n.t('Cosmos DB did not return the expected resource. Refresh the items list before trying again.'),
            );
        }

        const content = { ...record };
        for (const field of CosmosDBHiddenFields) {
            delete content[field];
        }

        return {
            text: JSON.stringify(content, null, 2),
            target: { id: record.id, partitionKey: expected.partitionKey, rid: record._rid, etag: record._etag },
        };
    }

    private parse(text: string): ItemDefinition & { id: string } {
        if (validateDocument(text, this.partitionKey).length) {
            // JSON parser diagnostics can include document contents.
            throw new Error(l10n.t('The item is not valid. Check the JSON syntax and item ID.'));
        }

        let document: ItemDefinition;
        try {
            document = JSON.parse(text) as ItemDefinition;
        } catch {
            throw new Error(l10n.t('The item is not valid. Check the JSON syntax and item ID.'));
        }

        if (typeof document.id !== 'string' || !document.id) {
            throw new Error(l10n.t('The item must have a non-empty string ID.'));
        }

        for (const field of CosmosDBHiddenFields) {
            delete document[field];
        }

        return Object.assign(document, { id: document.id });
    }

    private getPartitionKey(document: ItemDefinition): PartitionKey | undefined {
        return this.partitionKey ? extractPartitionKey(document, this.partitionKey) : undefined;
    }
}

async function performCloudOperation<T>(
    connection: NoSqlQueryConnection,
    operation: (container: Container) => Promise<T>,
): Promise<T> {
    try {
        return await withContainer(connection, operation);
    } catch (error) {
        // SDK errors can include the endpoint, resource names, partition keys, or document content.
        const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
        switch (code) {
            case 401:
            case '401':
            case 403:
            case '403':
                throw new Error(l10n.t('The current connection is not authorized to perform this operation.'));
            case 404:
            case '404':
                throw new Error(l10n.t('The item or its container no longer exists.'));
            case 409:
            case '409':
                throw new Error(l10n.t('An item with this ID and partition key already exists.'));
            case 412:
            case '412':
                throw new Error(l10n.t('The item changed in the cloud. Reload it before uploading again.'));
            default:
                throw new Error(l10n.t('The Cosmos DB operation failed. Check the connection and try again.'));
        }
    }
}
