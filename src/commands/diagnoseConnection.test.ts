/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { AzExtResourceType } from '@microsoft/vscode-azureresources-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { API } from '../AzureDBExperiences';
import { WorkspaceResourceType } from '../tree/workspace-api/SharedWorkspaceResourceProvider';
import { diagnoseConnection } from './diagnoseConnection';

const mocks = vi.hoisted(() => ({
    render: vi.fn(),
    pickAppResource: vi.fn(),
    warn: vi.fn(),
    getItems: vi.fn(),
    push: vi.fn(),
    delete: vi.fn(),
    getSetting: vi.fn(),
}));
vi.mock('vscode', () => ({
    window: { showQuickPick: vi.fn(), showInformationMessage: vi.fn() },
    workspace: { getConfiguration: () => ({ get: mocks.getSetting }) },
}));
vi.mock('@microsoft/vscode-azureresources-api', () => ({
    AzExtResourceType: { AzureCosmosDb: 'AzureCosmosDb' },
}));
vi.mock('../panels/ConnectionDiagnosticsTab', () => ({ ConnectionDiagnosticsTab: { render: mocks.render } }));
vi.mock('../utils/pickItem/pickAppResource', () => ({ pickAppResource: mocks.pickAppResource }));
vi.mock('@microsoft/vscode-azext-utils', () => ({}));
vi.mock('../constants', () => ({ isEmulatorSupported: true }));
vi.mock('../extensionVariables', () => ({ ext: { outputChannel: { warn: mocks.warn } } }));
vi.mock('../services/StorageService', () => ({
    StorageNames: { Workspace: 'workspace' },
    StorageService: { get: () => ({ getItems: mocks.getItems, push: mocks.push, delete: mocks.delete }) },
}));

const azureAccount = {
    id: '/subscriptions/example/resourceGroups/test/providers/Microsoft.DocumentDB/databaseAccounts/example',
    name: 'Example',
    type: 'Microsoft.DocumentDB/databaseAccounts',
    subscription: { subscriptionId: 'example' },
};
const attachedAccount = {
    id: `${WorkspaceResourceType.AttachedAccounts}/saved`,
    name: 'Saved',
    storageId: 'saved',
    isEmulator: false,
    connectionString: 'AccountEndpoint=https://example.test/;AccountKey=test-key;',
};
const azureNode = { contextValue: 'treeItem.unsupportedAccount;cosmosDBConnectionTarget', account: azureAccount };
const savedRecord = {
    id: attachedAccount.storageId,
    name: attachedAccount.name,
    properties: { api: API.Cassandra, isEmulator: false },
    secrets: [attachedAccount.connectionString],
};

function actionContext(): IActionContext {
    return {
        errorHandling: { issueProperties: {} },
        telemetry: { properties: {}, measurements: {} },
        ui: {} as IActionContext['ui'],
        valuesToMask: [],
    };
}

describe('Diagnose Connection target selection', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getSetting.mockReturnValue(true);
    });

    it('does not open the picker or diagnostics when the setting is unset', async () => {
        mocks.getSetting.mockReturnValue(undefined);

        await expect(diagnoseConnection(actionContext())).rejects.toThrow('Connection Diagnostics is disabled');
        await expect(diagnoseConnection(actionContext(), azureNode)).rejects.toThrow(
            'Connection Diagnostics is disabled',
        );
        expect(vscode.window.showQuickPick).not.toHaveBeenCalled();
        expect(mocks.render).not.toHaveBeenCalled();
    });

    it('does not open diagnostics if the setting was disabled while choosing an account', async () => {
        vi.mocked(vscode.window.showQuickPick).mockImplementationOnce((items) =>
            Promise.resolve(Array.isArray(items) ? items[0] : undefined),
        );
        mocks.pickAppResource.mockImplementationOnce(() => {
            mocks.getSetting.mockReturnValue(false);
            return azureNode;
        });

        await expect(diagnoseConnection(actionContext())).rejects.toThrow('Connection Diagnostics is disabled');
        expect(mocks.render).not.toHaveBeenCalled();
    });

    it('accepts a plain NoSQL tree element by its context, without a class instance', async () => {
        await diagnoseConnection(actionContext(), {
            contextValue: 'experience.Core;cosmosDBConnectionTarget;treeItem.account',
            account: azureAccount,
        });
        expect(mocks.render).toHaveBeenCalledWith({ kind: 'azure', probe: 'nosql', account: azureAccount });
    });

    it('allows Cosmos DB accounts that do not support the NoSQL SDK probe', async () => {
        await diagnoseConnection(actionContext(), azureNode);
        expect(mocks.render).toHaveBeenCalledWith({ kind: 'azure', probe: 'network', account: azureAccount });
    });

    it('rejects PostgreSQL even if its context happens to include the diagnostics marker', async () => {
        await diagnoseConnection(actionContext(), {
            ...azureNode,
            account: { ...azureAccount, type: 'Microsoft.DBforPostgreSQL/flexibleServers' },
        });
        expect(mocks.render).not.toHaveBeenCalled();
    });

    it('uses the Cosmos DB resource type in the Azure picker without filtering by API', async () => {
        vi.mocked(vscode.window.showQuickPick).mockImplementationOnce((items) =>
            Promise.resolve(Array.isArray(items) ? items[0] : undefined),
        );
        mocks.pickAppResource.mockResolvedValueOnce(azureNode);
        const context = actionContext();
        await diagnoseConnection(context);
        expect(mocks.pickAppResource).toHaveBeenCalledWith(context, { type: AzExtResourceType.AzureCosmosDb });
        expect(mocks.render).toHaveBeenCalledWith({ kind: 'azure', probe: 'network', account: azureAccount });
    });

    it('lists saved connections and local emulators without a cached workspace tree', async () => {
        mocks.getItems.mockResolvedValueOnce([
            {
                id: 'emulator-example',
                name: 'Emulator',
                properties: { api: API.Core, isEmulator: true },
                secrets: ['AccountEndpoint=http://localhost:8081/;AccountKey=test-key;'],
            },
            savedRecord,
        ]);
        const picker = vi.mocked(vscode.window.showQuickPick);
        picker.mockImplementationOnce((items) => Promise.resolve(Array.isArray(items) ? items[1] : undefined));
        picker.mockImplementationOnce((items) => Promise.resolve(Array.isArray(items) ? items[0] : undefined));
        const context = actionContext();
        await diagnoseConnection(context);
        expect(mocks.getItems).toHaveBeenCalledExactlyOnceWith(WorkspaceResourceType.AttachedAccounts);
        expect(picker).toHaveBeenLastCalledWith(
            [expect.objectContaining({ label: 'Saved' }), expect.objectContaining({ label: 'Emulator' })],
            expect.anything(),
        );
        expect(mocks.render).toHaveBeenCalledWith({ kind: 'attached', probe: 'network', account: attachedAccount });
        expect(context.valuesToMask).toContain(attachedAccount.connectionString);
    });

    it('keeps usable saved connections selectable when a different record is missing its secret', async () => {
        mocks.getItems.mockResolvedValueOnce([
            { ...savedRecord, id: 'missing-secret', name: 'Unavailable', secrets: [] },
            savedRecord,
        ]);
        const picker = vi.mocked(vscode.window.showQuickPick);
        picker.mockImplementationOnce((items) => Promise.resolve(Array.isArray(items) ? items[1] : undefined));
        picker.mockImplementationOnce((items) => Promise.resolve(Array.isArray(items) ? items[0] : undefined));

        await diagnoseConnection(actionContext());

        expect(picker).toHaveBeenLastCalledWith([expect.objectContaining({ label: 'Saved' })], expect.anything());
        expect(mocks.warn).toHaveBeenCalledOnce();
        expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
        expect(mocks.render).toHaveBeenCalledWith({ kind: 'attached', probe: 'network', account: attachedAccount });
    });

    it('selects a legacy emulator without migrating storage or putting credentials in the target ID', async () => {
        const connectionString = 'AccountEndpoint=http://localhost:8082/;AccountKey=test-key;';
        mocks.getItems.mockResolvedValueOnce([
            { id: connectionString, name: 'Legacy emulator', properties: { api: API.Core, isEmulator: true } },
        ]);
        const picker = vi.mocked(vscode.window.showQuickPick);
        picker.mockImplementationOnce((items) => Promise.resolve(Array.isArray(items) ? items[1] : undefined));
        picker.mockImplementationOnce((items) => Promise.resolve(Array.isArray(items) ? items[0] : undefined));

        await diagnoseConnection(actionContext());

        expect(mocks.render).toHaveBeenCalledWith({
            kind: 'emulator',
            probe: 'nosql',
            account: expect.objectContaining({
                id: expect.stringMatching(/\/localEmulators\/emulator-[a-f0-9]{24}$/),
                connectionString,
            }),
        });
        expect(mocks.push).not.toHaveBeenCalled();
        expect(mocks.delete).not.toHaveBeenCalled();
    });
});
