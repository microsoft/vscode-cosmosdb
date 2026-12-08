/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import * as vscode from 'vscode';

const settingKey = 'experimental.connectionDiagnostics.enabled';
export const CONNECTION_DIAGNOSTICS_ENABLED_SETTING = `cosmosDB.${settingKey}`;

export function isConnectionDiagnosticsEnabled(): boolean {
    return vscode.workspace.getConfiguration('cosmosDB').get<boolean>(settingKey, false) === true;
}

export function requireConnectionDiagnosticsEnabled(): void {
    if (!isConnectionDiagnosticsEnabled()) {
        throw new Error(l10n.t('Connection Diagnostics is disabled in settings.'));
    }
}
