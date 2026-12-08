/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    type IActionContext,
    registerCommand,
    registerCommandWithTreeNodeUnwrapping,
} from '@microsoft/vscode-azext-utils';
import type * as vscode from 'vscode';
import { doubleClickDebounceDelay } from '../constants';
import { ext } from '../extensionVariables';
import { copyConnectionString } from './copyConnectionString/copyConnectionString';
import { cosmosDBCreateContainer } from './createContainer/createContainer';
import { cosmosDBCreateDatabase } from './createDatabase/createDatabase';
import { cosmosDBCreateDocument } from './createDocument/createDocument';
import { createServer } from './createServer/createServer';
import { cosmosDBCreateStoredProcedure } from './createStoredProcedure/createStoredProcedure';
import { cosmosDBCreateTrigger } from './createTrigger/createTrigger';
import { deleteAllDataModelerData } from './dataModeling/deleteAllDataModelerData';
import { openDataModelingWizard } from './dataModeling/openDataModelingWizard';
import { type DataModelerAccountSource } from './dataModeling/resolveDataModelerAccount';
import { deleteAllSavedSchemas } from './deleteAllSavedSchemas/deleteAllSavedSchemas';
import { cosmosDBDeleteContainer } from './deleteContainer/deleteContainer';
import { cosmosDBDeleteDatabase } from './deleteDatabase/deleteDatabase';
import { cosmosDBDeleteDatabaseAccount } from './deleteDatabaseAccount/deleteDatabaseAccount';
import { cosmosDBDeleteItem } from './deleteItems/deleteItems';
import { cosmosDBDeleteStoredProcedure } from './deleteStoredProcedure/deleteStoredProcedure';
import { cosmosDBDeleteTrigger } from './deleteTrigger/deleteTrigger';
import { diagnoseConnection } from './diagnoseConnection';
import { cosmosDBExecuteStoredProcedure } from './executeStoredProcedure/executeStoredProcedure';
import { filterTreeItems } from './filterTreeItems/filterTreeItems';
import { importDocuments } from './importDocuments/importDocuments';
import { cosmosDBLoadMore } from './loadMore/loadMore';
import { openExistingMigration } from './migration/openExistingMigration';
import { openMigrationAssistant } from './migration/openMigrationAssistant';
import { removeMigration } from './migration/removeMigration';
import { newConnection } from './newConnection/newConnection';
import { newEmulatorConnection } from './newEmulatorConnection/newEmulatorConnection';
import {
    openAccountOverview,
    registerAccountOverviewNavigationCommands,
} from './openAccountOverview/openAccountOverview';
import { cosmosDBOpenItem } from './openDocument/openDocument';
import { openInDatabaseHub } from './openInDatabaseHub/openInDatabaseHub';
import { openNoSqlQueryEditor } from './openNoSqlQueryEditor/openNoSqlQueryEditor';
import { cosmosDBOpenStoredProcedure } from './openStoredProcedure/openStoredProcedure';
import { cosmosDBOpenTrigger } from './openTrigger/openTrigger';
import { openUnsupportedAccount } from './openUnsupportedAccount/openUnsupportedAccount';
import { resetQuickStart } from './quickStart/resetQuickStart';
import { refreshTreeElement } from './refreshTreeElement/refreshTreeElement';
import { cosmosDBRemoveConnection } from './removeConnection/removeConnection';
import { sortTreeItems } from './sortTreeItems/sortTreeItems';
import { cosmosDBViewContainerOffer, cosmosDBViewDatabaseOffer } from './viewOffer/viewOffer';

/**
 * DISCLAIMER:
 * It does not any matter to which category the command belongs to as long as it is a command.
 * Today it might be a resource group command, tomorrow it might be a subscription command.
 * Therefore, it is better to categorize the command as a command.
 *
 * However, in this file the commands might be categorized using different functions.
 */

export function registerCommands(): void {
    registerCommandWithTreeNodeUnwrapping('azureDatabases.createServer', createServer);

    registerAccountCommands();
    registerDatabaseCommands();
    registerContainerCommands();
    registerDocumentCommands();
    registerStoredProcedureCommands();
    registerTriggerCommands();

    registerCommandWithTreeNodeUnwrapping('azureDatabases.refresh', refreshTreeElement);

    // For Cosmos DB FileSystem
    registerCommandWithTreeNodeUnwrapping(
        'azureDatabases.update',
        async (_actionContext: IActionContext, uri?: vscode.Uri) => ext.fileSystem.updateWithoutPrompt(uri),
    );

    registerCommandWithTreeNodeUnwrapping('azureDatabases.filterTreeItems', filterTreeItems);
    registerCommandWithTreeNodeUnwrapping('azureDatabases.sortTreeItems', sortTreeItems);

    registerMigrationCommands();

    registerCommand('cosmosDB.quickStart.reset', resetQuickStart);
    registerCommand('cosmosDB.dataModeling.deleteAllData', deleteAllDataModelerData);
}

export function registerAccountCommands() {
    registerCommandWithTreeNodeUnwrapping('cosmosDB.diagnoseConnection', diagnoseConnection);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.createDatabase', cosmosDBCreateDatabase);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.deleteAccount', cosmosDBDeleteDatabaseAccount);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.newConnection', newConnection);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.newEmulatorConnection', newEmulatorConnection);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.removeConnection', cosmosDBRemoveConnection);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.copyConnectionString', copyConnectionString);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.openUnsupportedAccount', openUnsupportedAccount);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.openAccountOverview', openAccountOverview);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.openInDatabaseHub', openInDatabaseHub);
    registerAccountOverviewNavigationCommands();
}

export function registerDatabaseCommands() {
    registerCommandWithTreeNodeUnwrapping('cosmosDB.createContainer', cosmosDBCreateContainer);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.deleteDatabase', cosmosDBDeleteDatabase);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.viewDatabaseOffer', cosmosDBViewDatabaseOffer);
}

export function registerContainerCommands() {
    registerCommandWithTreeNodeUnwrapping('cosmosDB.openNoSqlQueryEditor', openNoSqlQueryEditor);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.importDocument', importDocuments);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.deleteContainer', cosmosDBDeleteContainer);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.viewContainerOffer', cosmosDBViewContainerOffer);
    registerCommand('cosmosDB.deleteAllSavedSchemas', deleteAllSavedSchemas);
}

export function registerDocumentCommands() {
    registerCommandWithTreeNodeUnwrapping('cosmosDB.createDocument', cosmosDBCreateDocument);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.openDocument', cosmosDBOpenItem, doubleClickDebounceDelay);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.deleteDocument', cosmosDBDeleteItem);
    registerCommand('cosmosDB.loadMore', cosmosDBLoadMore);
}

export function registerStoredProcedureCommands() {
    registerCommandWithTreeNodeUnwrapping(
        'cosmosDB.openStoredProcedure',
        cosmosDBOpenStoredProcedure,
        doubleClickDebounceDelay,
    );
    registerCommandWithTreeNodeUnwrapping('cosmosDB.createStoredProcedure', cosmosDBCreateStoredProcedure);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.executeStoredProcedure', cosmosDBExecuteStoredProcedure);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.deleteStoredProcedure', cosmosDBDeleteStoredProcedure);
}

export function registerTriggerCommands() {
    registerCommandWithTreeNodeUnwrapping('cosmosDB.createTrigger', cosmosDBCreateTrigger);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.openTrigger', cosmosDBOpenTrigger, doubleClickDebounceDelay);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.deleteTrigger', cosmosDBDeleteTrigger);

    registerCommandWithTreeNodeUnwrapping('cosmosDB.dataModeling.open', (context, source?: DataModelerAccountSource) =>
        openDataModelingWizard(context, source),
    );
}

export function registerMigrationCommands() {
    registerCommandWithTreeNodeUnwrapping('cosmosDB.migration.open', openMigrationAssistant);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.migration.openExisting', openExistingMigration);
    registerCommandWithTreeNodeUnwrapping('cosmosDB.migration.remove', removeMigration);
}
