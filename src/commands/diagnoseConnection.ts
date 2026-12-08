/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { AzExtResourceType } from '@microsoft/vscode-azureresources-api';
import * as l10n from '@vscode/l10n';
import * as vscode from 'vscode';
import { API } from '../AzureDBExperiences';
import { requireConnectionDiagnosticsEnabled } from '../connectionDiagnostics/featureFlag';
import { type AccountDiagnosticsTarget } from '../connectionDiagnostics/target';
import { isEmulatorSupported } from '../constants';
import { ext } from '../extensionVariables';
import { ConnectionDiagnosticsTab } from '../panels/ConnectionDiagnosticsTab';
import { type StorageItem, StorageNames, StorageService } from '../services/StorageService';
import { getConnectionDiagnosticsTarget } from '../tree/cosmosdb/connectionDiagnosticsTarget';
import { type TreeElement } from '../tree/TreeElement';
import { WorkspaceResourceType } from '../tree/workspace-api/SharedWorkspaceResourceProvider';
import { getEmulatorItemUniqueId } from '../utils/emulatorUtils';
import { pickAppResource } from '../utils/pickItem/pickAppResource';

function getSavedTarget(item: StorageItem): Exclude<AccountDiagnosticsTarget, { kind: 'azure' }> | undefined {
    const { api, isEmulator, tenantId } = item.properties ?? {};
    if (api !== API.Core && api !== API.Cassandra && api !== API.Graph && api !== API.Table) return undefined;
    if (isEmulator === true && (!isEmulatorSupported || api !== API.Core)) return undefined;

    // Legacy emulator IDs may contain the connection string. Read them in place without writing a migration.
    const legacyEmulator = isEmulator === true && !item.id.startsWith('emulator-');
    const secret: unknown = Array.isArray(item.secrets) ? item.secrets[0] : undefined;
    const connectionString = secret ?? (legacyEmulator ? item.id : undefined);
    if (typeof connectionString !== 'string' || !connectionString.trim()) {
        ext.outputChannel.warn('[Connection diagnostics] Skipped a saved connection with no connection string.');
        return undefined;
    }

    const storageId = legacyEmulator ? getEmulatorItemUniqueId(connectionString) : item.id;
    const groupId =
        isEmulator === true
            ? `${WorkspaceResourceType.AttachedAccounts}/localEmulators`
            : WorkspaceResourceType.AttachedAccounts;

    return {
        kind: isEmulator === true ? 'emulator' : 'attached',
        probe: api === API.Core ? 'nosql' : 'network',
        account: {
            id: `${groupId}/${storageId}`,
            storageId,
            name: item.name,
            isEmulator: isEmulator === true,
            connectionString,
            tenantId: typeof tenantId === 'string' ? tenantId : undefined,
        },
    };
}

async function selectConnection(context: IActionContext): Promise<AccountDiagnosticsTarget | undefined> {
    const source = await vscode.window.showQuickPick(
        [
            { label: l10n.t('Azure account'), source: 'azure' },
            { label: l10n.t('Saved connection or local emulator'), source: 'saved' },
        ],
        { placeHolder: l10n.t('Select a connection source to diagnose') },
    );
    if (source?.source === 'azure') {
        const node = await pickAppResource<TreeElement>(context, { type: AzExtResourceType.AzureCosmosDb });
        const target = getConnectionDiagnosticsTarget(node);
        if (node && !target) showUnsupportedTarget();
        return target;
    }
    if (source?.source !== 'saved') return undefined;

    const stored = await StorageService.get(StorageNames.Workspace).getItems(WorkspaceResourceType.AttachedAccounts);
    const accounts = stored
        .map(getSavedTarget)
        .filter((target) => target !== undefined)
        .sort((a, b) => Number(a.kind === 'emulator') - Number(b.kind === 'emulator'))
        .map((target) => ({
            label: target.account.name,
            description: target.kind === 'emulator' ? l10n.t('Local emulator') : l10n.t('Saved connection'),
            target,
        }));
    if (!accounts.length) {
        void vscode.window.showInformationMessage(l10n.t('There are no saved Cosmos DB connections to diagnose.'));
        return undefined;
    }
    return (
        await vscode.window.showQuickPick(accounts, {
            placeHolder: l10n.t('Select a connection to diagnose'),
        })
    )?.target;
}

function showUnsupportedTarget(): void {
    void vscode.window.showInformationMessage(l10n.t('Select a Cosmos DB account or saved connection to diagnose.'));
}

export async function diagnoseConnection(context: IActionContext, node?: unknown): Promise<void> {
    requireConnectionDiagnosticsEnabled();
    context.telemetry.maskEntireErrorMessage = true;
    const fromPalette = node === undefined || node === null;
    const target = fromPalette ? await selectConnection(context) : getConnectionDiagnosticsTarget(node);
    if (!target) {
        if (!fromPalette) showUnsupportedTarget();
        return;
    }
    context.valuesToMask.push(target.account.id, target.account.name);
    if (target.kind !== 'azure' && target.account.connectionString) {
        context.valuesToMask.push(target.account.connectionString);
    }
    if (fromPalette) {
        requireConnectionDiagnosticsEnabled();
    }
    ConnectionDiagnosticsTab.render(target);
}
