/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerCommand, registerCommandWithTreeNodeUnwrapping } from '@microsoft/vscode-azext-utils';
import * as vscode from 'vscode';
import { CloudDocumentFileSystem } from '../cosmosdb/fs/CloudDocumentFileSystem';
import { DocumentFileDescriptor } from '../cosmosdb/fs/DocumentFileDescriptor';
import { maskConnectionTelemetry } from '../cosmosdb/maskConnectionTelemetry';
import { createNoSqlQueryConnection } from '../cosmosdb/NoSqlQueryConnection';
import { CosmosDBContainerResourceItem } from '../tree/cosmosdb/CosmosDBContainerResourceItem';
import { CosmosDBItemResourceItem } from '../tree/cosmosdb/CosmosDBItemResourceItem';
import { CosmosDBItemsResourceItem } from '../tree/cosmosdb/CosmosDBItemsResourceItem';
import { isFabricTreeElement } from '../tree/fabric-resources-view/FabricTreeElement';

export function registerCloudDocumentCommands(extensionContext: vscode.ExtensionContext): void {
    const fileSystem = new CloudDocumentFileSystem();
    const registration = vscode.workspace.registerFileSystemProvider(CloudDocumentFileSystem.scheme, fileSystem, {
        isCaseSensitive: true,
    });

    extensionContext.subscriptions.push(fileSystem, registration);

    registerCommandWithTreeNodeUnwrapping('cosmosDB.fs.openDocument', async (context, resource: unknown) => {
        const node = isFabricTreeElement(resource) ? resource.element : resource;

        if (!(node instanceof CosmosDBItemResourceItem)) {
            return;
        }

        const { model } = node;
        const connection = createNoSqlQueryConnection(node);
        const descriptor = createDescriptor(node, connection);

        maskConnectionTelemetry(context, connection);
        context.valuesToMask.push(
            ...[node.id, model.accountInfo.id, model.accountInfo.name, model.item.id].filter(
                (value): value is string => !!value?.trim(),
            ),
        );
        context.telemetry.properties.experience = node.experience.api;
        context.errorHandling.suppressReportIssue = true;
        await fileSystem.showDocument(descriptor, await descriptor.open(model.item), getItemsNodeId(node));
    });

    registerCommandWithTreeNodeUnwrapping('cosmosDB.fs.createDocument', async (context, resource: unknown) => {
        const node = isFabricTreeElement(resource) ? resource.element : resource;

        if (!(node instanceof CosmosDBItemsResourceItem || node instanceof CosmosDBContainerResourceItem)) {
            return;
        }

        const connection = createNoSqlQueryConnection(node);
        const descriptor = createDescriptor(node, connection);

        maskConnectionTelemetry(context, connection);
        context.valuesToMask.push(
            ...[node.id, node.model.accountInfo.id, node.model.accountInfo.name].filter((value) => value.trim()),
        );
        context.telemetry.properties.experience = node.experience.api;
        context.errorHandling.suppressReportIssue = true;
        await fileSystem.showDocument(descriptor, descriptor.newDraft(), getItemsNodeId(node));
    });

    registerCommand('azureDatabases.fs.save', async (context, uri?: vscode.Uri) => {
        // This action handles document content and resource names; do not emit its telemetry.
        context.telemetry.suppressAll = true;
        context.errorHandling.suppressReportIssue = true;
        await fileSystem.uploadActiveDocument(uri);
    });

    registerCommand('azureDatabases.fs.revert', async (context, uri?: vscode.Uri) => {
        context.telemetry.suppressAll = true;
        context.errorHandling.suppressReportIssue = true;
        await fileSystem.reloadActiveDocument(uri);
    });
}

function createDescriptor(
    node: CosmosDBContainerResourceItem | CosmosDBItemsResourceItem | CosmosDBItemResourceItem,
    connection: ReturnType<typeof createNoSqlQueryConnection>,
): DocumentFileDescriptor {
    const { accountInfo, container, database } = node.model;
    const label = `${accountInfo.name} / ${database.id} / ${container.id}`;

    return new DocumentFileDescriptor(connection, container._rid, container.partitionKey, label);
}

function getItemsNodeId(
    node: CosmosDBContainerResourceItem | CosmosDBItemsResourceItem | CosmosDBItemResourceItem,
): string {
    const { accountInfo, database, container } = node.model;

    return `${accountInfo.id}/${database.id}/${container.id}/items`;
}
