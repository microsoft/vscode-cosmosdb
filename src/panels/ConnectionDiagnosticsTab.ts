/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type IActionContext } from '@microsoft/vscode-azext-utils';
import { attachTrpc } from '@microsoft/vscode-ext-webview/host';
import * as l10n from '@vscode/l10n';
import * as vscode from 'vscode';
import { type DiagnosticsState, type SignInStep } from '../connectionDiagnostics/model';
import {
    assignDiagnosticsDataRole,
    type DiagnosticsRoleTarget,
    type RoleActionOutcome,
} from '../connectionDiagnostics/roleAction';
import { runDiagnostics } from '../connectionDiagnostics/run';
import {
    type DiagnosticsTarget,
    getConnectionDetails,
    getDiagnosticsAzureAccount,
} from '../connectionDiagnostics/target';
import { type CosmosInteractiveSignIn } from '../cosmosdb/getCosmosClient';
import { maskConnectionTelemetry } from '../cosmosdb/maskConnectionTelemetry';
import { type NoSqlQueryConnection } from '../cosmosdb/NoSqlQueryConnection';
import { BaseTab } from './BaseTab';
import { connectionDiagnosticsRouter, type DiagnosticsRouterContext } from './trpc/routers/connectionDiagnosticsRouter';
import { diagnosticsCallerFactory } from './trpc/trpc';

function matchesSignInSource(previous: DiagnosticsTarget, current: DiagnosticsTarget): boolean {
    if (previous === current) return true;
    if (previous.kind !== current.kind || previous.probe !== current.probe) return false;
    if (previous.kind === 'queryEditor' || current.kind === 'queryEditor') {
        return (
            previous.kind === 'queryEditor' &&
            current.kind === 'queryEditor' &&
            previous.connection === current.connection
        );
    }
    if (previous.account.id !== current.account.id) return false;
    const before = getConnectionDetails(previous);
    const after = getConnectionDetails(current);

    return before.endpoint === after.endpoint && before.key === after.key && before.tenantId === after.tenantId;
}

export class ConnectionDiagnosticsTab extends BaseTab {
    private static readonly viewType = 'cosmosDbConnectionDiagnostics';
    private static readonly tabs = new Map<string | NoSqlQueryConnection, ConnectionDiagnosticsTab>();
    private state: DiagnosticsState;
    private localTrace: readonly string[] = [];
    private controller?: AbortController;
    private applyingRole = false;
    private roleTarget?: DiagnosticsRoleTarget;
    private signingIn = false;
    private signInTarget?: {
        step: SignInStep;
        source: DiagnosticsTarget;
        signIn: CosmosInteractiveSignIn;
    };

    private constructor(
        panel: vscode.WebviewPanel,
        private target: DiagnosticsTarget,
    ) {
        super(panel, ConnectionDiagnosticsTab.viewType);
        if (target.kind === 'queryEditor') {
            const masks: string[] = [];
            maskConnectionTelemetry({ valuesToMask: masks }, target.connection);
            this.telemetryContext.addMaskedValue(masks);
        } else {
            this.telemetryContext.addMaskedValue([
                target.account.id,
                target.account.name,
                getConnectionDetails(target).endpoint ?? '',
            ]);
        }
        this.state = {
            kind: getDiagnosticsAzureAccount(target)
                ? 'azure'
                : target.kind === 'queryEditor' && target.connection.isEmulator
                  ? 'emulator'
                  : target.kind,
            scope: target.kind === 'queryEditor' ? 'container' : undefined,
            phase: 'running',
            checks: [],
        };
        try {
            const context: DiagnosticsRouterContext = {
                getState: () => this.getState(),
                getLocalTrace: () => this.localTrace,
                rerun: () => this.startRun(),
                cancel: () => this.controller?.abort(),
                addDataRole: (runId, actionContext) => this.addDataRole(runId, actionContext),
                signIn: (runId) => this.signIn(runId),
            };
            this.disposables.push(
                attachTrpc(panel, context, connectionDiagnosticsRouter, diagnosticsCallerFactory).disposable,
            );
        } catch (error) {
            this.dispose();
            throw error;
        }
        this.startRun();
    }

    static render(target: DiagnosticsTarget): void {
        const key = target.kind === 'queryEditor' ? target.connection : `${target.kind}:${target.account.id}`;
        const existing = this.tabs.get(key);
        if (existing) {
            existing.target = target;
            existing.panel.reveal();
            return;
        }
        const panel = vscode.window.createWebviewPanel(
            this.viewType,
            l10n.t('Connection diagnostics: {0}', this.connectionName(target)),
            vscode.ViewColumn.Active,
            { enableScripts: true, retainContextWhenHidden: true },
        );
        const tab = new ConnectionDiagnosticsTab(panel, target);
        this.tabs.set(key, tab);
        tab.onDisposed(() => this.tabs.delete(key));
    }

    private static connectionName(target: DiagnosticsTarget): string {
        return target.kind === 'queryEditor'
            ? `${target.connection.databaseId} / ${target.connection.containerId}`
            : target.account.name;
    }

    public override dispose(): void {
        this.controller?.abort();
        super.dispose();
    }

    private startRun(): void {
        if (this.isDisposed || this.controller || this.applyingRole || this.signingIn) return;
        this.roleTarget = undefined;
        this.signInTarget = undefined;
        this.localTrace = [];
        const target = this.target;
        const controller = new AbortController();
        this.controller = controller;
        void runDiagnostics(
            target,
            controller.signal,
            (state) => {
                if (this.isDisposed) return;
                this.state = state;
                if (state.phase !== 'running') this.controller = undefined;
            },
            (roleTarget) => {
                if (!this.isDisposed) this.roleTarget = roleTarget;
            },
            (lines) => {
                if (!this.isDisposed) this.localTrace = lines;
            },
            (step, signIn) => {
                if (this.isDisposed || controller.signal.aborted) return;
                this.signInTarget = { step, signIn, source: target };
            },
        );
    }

    private getSignInStep(): SignInStep | undefined {
        const target = this.signInTarget;
        if (
            this.isDisposed ||
            this.state.phase !== 'completed' ||
            !target ||
            !matchesSignInSource(target.source, this.target)
        ) {
            return;
        }
        return this.state.checks.some(({ step, finding }) => step === target.step && finding === 'tokenUnavailable')
            ? target.step
            : undefined;
    }

    private getState(): DiagnosticsState {
        return {
            ...this.state,
            connectionName: ConnectionDiagnosticsTab.connectionName(this.target),
            canAddDataRole: this.state.phase === 'completed' && !!this.roleTarget,
            signInStep: this.getSignInStep(),
        };
    }

    private async signIn(runId: string): Promise<DiagnosticsState | 'unavailable' | undefined> {
        const target = this.signInTarget;
        const isCurrent = () =>
            target === this.signInTarget && runId === this.state.trace?.runId && this.getSignInStep() !== undefined;

        if (!target || !isCurrent()) return 'unavailable';
        if (this.signingIn || this.applyingRole) return;
        this.signingIn = true;
        try {
            const signedIn = await target.signIn(isCurrent);
            if (!isCurrent()) return 'unavailable';
            if (!signedIn) return;
        } catch {
            if (!isCurrent()) return 'unavailable';
            // Provider errors may include account details. The webview shows a local retry message.
            throw new Error(l10n.t('Microsoft Entra sign-in was not completed. Try again.'));
        } finally {
            this.signingIn = false;
        }
        this.startRun();
        return this.getState();
    }

    private async addDataRole(runId: string, context: IActionContext): Promise<RoleActionOutcome> {
        const roleTarget = this.roleTarget;
        const isCurrent = () =>
            !this.isDisposed &&
            this.state.phase === 'completed' &&
            runId === this.state.trace?.runId &&
            roleTarget === this.roleTarget &&
            roleTarget?.account.id === getDiagnosticsAzureAccount(this.target)?.id;
        if (!roleTarget || this.applyingRole || this.signingIn || !isCurrent()) return 'unavailable';
        this.applyingRole = true;
        try {
            const outcome = await assignDiagnosticsDataRole(context, roleTarget, isCurrent);
            if (outcome === 'assigned') this.roleTarget = undefined;
            return outcome;
        } finally {
            this.applyingRole = false;
        }
    }
}
