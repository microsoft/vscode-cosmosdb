/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { type WorkspaceResource } from '@microsoft/vscode-azureresources-api';
import { expect, it, vi } from 'vitest';
import { BaseCachedBranchDataProvider } from './BaseCachedBranchDataProvider';

const mocks = vi.hoisted(() => ({
    diagnosticsEnabled: vi.fn(),
    createGenericElement: vi.fn(),
    callWithTelemetryAndErrorHandling: vi.fn(),
}));
vi.mock('../connectionDiagnostics/featureFlag', () => ({
    isConnectionDiagnosticsEnabled: mocks.diagnosticsEnabled,
}));
vi.mock('@microsoft/vscode-azext-utils', () => ({
    createGenericElement: mocks.createGenericElement,
    callWithTelemetryAndErrorHandling: mocks.callWithTelemetryAndErrorHandling,
}));

class TestBranchDataProvider extends BaseCachedBranchDataProvider<WorkspaceResource> {
    protected readonly providerName = 'test';
    protected readonly contextValue = 'test';

    protected createResourceItem(): undefined {
        return undefined;
    }
}

it.each([false, true])(
    'masks failed account loads and shows the diagnostics action only when enabled (%s)',
    async (enabled) => {
        const provider = new TestBranchDataProvider();
        const context = {
            errorHandling: { issueProperties: {} },
            telemetry: { properties: {}, measurements: {} },
        } satisfies Pick<IActionContext, 'errorHandling' | 'telemetry'>;
        const node = {
            id: 'saved-account',
            contextValue: 'treeItem.account;experience.Core;cosmosDBConnectionTarget',
            account: {
                id: 'saved-account',
                name: 'Saved account',
                storageId: 'saved-account',
                connectionString: '',
                isEmulator: false,
            },
            getTreeItem: () => ({ label: 'Saved account' }),
            getChildren: () => Promise.reject(new Error('getaddrinfo ENOTFOUND example.invalid')),
        };
        mocks.diagnosticsEnabled.mockReturnValue(enabled);
        mocks.createGenericElement.mockClear();
        mocks.callWithTelemetryAndErrorHandling.mockImplementationOnce(
            (_name: string, callback: (actionContext: typeof context) => Promise<unknown>) => callback(context),
        );

        try {
            await provider.getChildren(node);

            expect(context.telemetry).toHaveProperty('maskEntireErrorMessage', true);
            expect(mocks.createGenericElement).toHaveBeenCalledExactlyOnceWith({
                id: 'saved-account/connection-error',
                contextValue: 'treeItem.generic',
                ...(enabled
                    ? {
                          label: 'Could not load databases. Diagnose Connection…',
                          commandId: 'cosmosDB.diagnoseConnection',
                          commandArgs: [node],
                      }
                    : { label: 'Could not load databases.' }),
            });
        } finally {
            provider.dispose();
        }
    },
);
