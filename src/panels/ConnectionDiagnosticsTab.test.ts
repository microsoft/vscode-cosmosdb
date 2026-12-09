/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { type DiagnosticsState } from '../connectionDiagnostics/model';
import { runDiagnostics } from '../connectionDiagnostics/run';
import { armTestSubscription, createArmTestContext } from '../cosmosdb/armTestUtils';
import { type CosmosDBAccountModel } from '../tree/cosmosdb/models/CosmosDBAccountModel';
import { ConnectionDiagnosticsTab } from './ConnectionDiagnosticsTab';
import { type DiagnosticsRouterContext } from './trpc/routers/connectionDiagnosticsRouter';

const mocks = vi.hoisted(() => ({ attach: vi.fn(), assign: vi.fn() }));
vi.mock('@microsoft/vscode-ext-webview/host', () => ({
    attachTrpc: mocks.attach,
    default: { attachTrpc: mocks.attach },
}));
vi.mock('@microsoft/vscode-azext-utils', () => ({}));
vi.mock('../connectionDiagnostics/run', () => ({ runDiagnostics: vi.fn() }));
vi.mock('../cosmosdb/utils/rbacUtils', () => ({ addRbacContributorPermission: mocks.assign }));
vi.mock('../utils/azureClients', () => ({}));
vi.mock('../extensionVariables', () => ({
    ext: { context: { extensionPath: 'C:\\extension', extensionMode: 1 }, isBundle: true },
}));
vi.mock('../Telemetry', () => ({
    TelemetryContext: class {
        addMaskedValue = vi.fn();
        reportWebviewEvent = vi.fn();
    },
}));
vi.mock('./trpc/routers/connectionDiagnosticsRouter', () => ({ connectionDiagnosticsRouter: {} }));
vi.mock('./trpc/trpc', () => ({ diagnosticsCallerFactory: {} }));

const account: CosmosDBAccountModel = {
    id: '/subscriptions/sub-1/resourceGroups/rg/providers/Microsoft.DocumentDB/databaseAccounts/account',
    name: 'account',
    resourceGroup: 'rg',
    subscription: armTestSubscription,
    azureResourceType: { type: 'microsoft.documentdb/databaseaccounts' },
    raw: {},
};
const principal = '44c205ac-c76f-44ce-9212-04a60b429589';
const nextPrincipal = '44c205ac-c76f-44ce-9212-04a60b429590';
const panels: vscode.WebviewPanel[] = [];
const warningWindow: {
    showWarningMessage(
        message: string,
        options: vscode.MessageOptions,
        ...items: string[]
    ): Thenable<string | undefined>;
} = vscode.window;

function createPanel(_viewType: string, title: string): vscode.WebviewPanel {
    const disposed = new vscode.EventEmitter<void>();
    let closed = false;
    const panel = {
        title,
        webview: { html: '', cspSource: 'test-webview:', asWebviewUri: (uri: vscode.Uri) => uri },
        reveal() {},
        onDidDispose: disposed.event,
        dispose: () => {
            if (closed) return;
            closed = true;
            disposed.fire();
            disposed.dispose();
        },
    } as vscode.WebviewPanel;
    panels.push(panel);
    return panel;
}

function open(
    target: Parameters<typeof ConnectionDiagnosticsTab.render>[0] = { kind: 'azure', account, probe: 'nosql' },
) {
    ConnectionDiagnosticsTab.render(target);
    const [panel, context] = mocks.attach.mock.lastCall as [vscode.WebviewPanel, DiagnosticsRouterContext];
    return { panel, context };
}

function finishRun(runId: string, recipient?: string) {
    const [, , publish, onRoleTarget] = vi.mocked(runDiagnostics).mock.lastCall!;
    if (recipient) onRoleTarget?.({ account, principalId: recipient });
    publish({
        kind: 'azure',
        phase: 'completed',
        checks: recipient ? [{ step: 'access', finding: 'dataRbac', status: 'failed' }] : [],
        trace: { runId, lines: [] },
    } satisfies DiagnosticsState);
}

beforeEach(() => {
    vi.resetAllMocks();
    mocks.attach.mockReturnValue({ disposable: { dispose: vi.fn() } });
    vi.spyOn(vscode.window, 'createWebviewPanel').mockImplementation(createPanel);
});

afterEach(() => {
    for (const panel of panels.splice(0)) panel.dispose();
    vi.restoreAllMocks();
});

it('keeps the diagnostics webview alive when switching editor tabs', () => {
    open();

    expect(vi.mocked(vscode.window.createWebviewPanel).mock.lastCall?.[3]).toMatchObject({
        retainContextWhenHidden: true,
    });
    expect(runDiagnostics).toHaveBeenCalledOnce();
});

it('keeps local trace details off the webview state and clears them on rerun', () => {
    const { context } = open();
    const local = ['configured endpoint=https://account.example.test'];
    vi.mocked(runDiagnostics).mock.lastCall?.[4]?.(local);
    finishRun('run-one');

    expect(context.getLocalTrace()).toEqual(local);
    expect(JSON.stringify(context.getState())).not.toContain('account.example.test');
    context.rerun();
    expect(context.getLocalTrace()).toEqual([]);
});

it('shows only the validated emulator endpoint, not the attachment connection string', () => {
    const savedEmulator = {
        id: 'emulator',
        storageId: 'emulator',
        name: 'NoSQL Emulator : 8081',
        isEmulator: true,
        connectionString: 'AccountEndpoint=https://localhost:8081/;AccountKey=synthetic-key;',
    };
    const { context } = open({ kind: 'emulator', account: savedEmulator, probe: 'nosql' });
    const [, , publish] = vi.mocked(runDiagnostics).mock.lastCall!;
    publish({ kind: 'emulator', phase: 'completed', checks: [], connectionEndpoint: 'https://localhost:8081' });

    expect(context.getState()).toMatchObject({
        connectionName: savedEmulator.name,
        connectionEndpoint: 'https://localhost:8081',
    });
    expect(JSON.stringify(context.getState())).not.toContain('synthetic-key');
});

it('shows the validated origin published by the run instead of the cached Azure endpoint', () => {
    const { context } = open({
        kind: 'azure',
        probe: 'nosql',
        account: { ...account, raw: { properties: { documentEndpoint: 'https://old.example.test/' } } },
    });
    const [, , publish] = vi.mocked(runDiagnostics).mock.lastCall!;
    publish({ kind: 'azure', phase: 'completed', checks: [], connectionEndpoint: 'https://new.example.test' });

    expect(context.getState().connectionEndpoint).toBe('https://new.example.test');
});

it('signs in only for the current completed run and starts a new diagnosis after success', async () => {
    const { context } = open();
    const [, , publish, , , offerSignIn] = vi.mocked(runDiagnostics).mock.lastCall!;
    const session = Promise.withResolvers<boolean>();
    const signIn = vi.fn().mockResolvedValueOnce(false).mockReturnValueOnce(session.promise);
    offerSignIn?.('access', signIn);
    expect(context.getState().signInStep).toBeUndefined();
    await expect(context.signIn('run-one')).resolves.toBe('unavailable');

    publish({
        kind: 'azure',
        phase: 'completed',
        checks: [{ step: 'access', status: 'failed', finding: 'tokenUnavailable' }],
        trace: { runId: 'run-one', lines: [] },
    });
    expect(context.getState().signInStep).toBe('access');
    await expect(context.signIn('stale-run')).resolves.toBe('unavailable');
    expect(signIn).not.toHaveBeenCalled();

    await expect(context.signIn('run-one')).resolves.toBeUndefined();
    expect(runDiagnostics).toHaveBeenCalledOnce();
    const pending = context.signIn('run-one');
    await expect(context.signIn('run-one')).resolves.toBeUndefined();
    expect(signIn).toHaveBeenCalledTimes(2);
    context.rerun();
    expect(runDiagnostics).toHaveBeenCalledOnce();

    session.resolve(true);
    await expect(pending).resolves.toMatchObject({ signInStep: undefined });
    expect(runDiagnostics).toHaveBeenCalledTimes(2);
});

it('keeps sign-in available when reopening the same saved connection, but not after its tenant changes', async () => {
    const saved = {
        id: 'saved',
        storageId: 'saved',
        name: 'Saved account',
        isEmulator: false,
        connectionString: 'AccountEndpoint=https://example.test/;',
        tenantId: 'original-tenant',
    };
    const target = { kind: 'attached', account: saved, probe: 'nosql' } as const;
    const { context } = open(target);
    const [, , publish, , , offerSignIn] = vi.mocked(runDiagnostics).mock.lastCall!;
    const signIn = vi.fn().mockResolvedValue(false);
    offerSignIn?.('access', signIn);
    publish({
        kind: 'attached',
        phase: 'completed',
        checks: [{ step: 'access', status: 'failed', finding: 'tokenUnavailable' }],
        trace: { runId: 'run-one', lines: [] },
    });

    ConnectionDiagnosticsTab.render({ ...target, account: { ...saved } });
    expect(context.getState().signInStep).toBe('access');
    await expect(context.signIn('run-one')).resolves.toBeUndefined();
    expect(signIn).toHaveBeenCalledOnce();

    ConnectionDiagnosticsTab.render({ ...target, account: { ...saved, tenantId: 'new-tenant' } });
    expect(context.getState().signInStep).toBeUndefined();
    await expect(context.signIn('run-one')).resolves.toBe('unavailable');
    expect(signIn).toHaveBeenCalledOnce();
});

it('allows only one concurrent role request and disables it after success', async () => {
    const { context } = open();
    finishRun('run-one', principal);
    const confirmation = Promise.withResolvers<string>();
    const prompt = vi.spyOn(warningWindow, 'showWarningMessage').mockReturnValue(confirmation.promise);
    const action = createArmTestContext();
    const first = context.addDataRole('run-one', action);

    await expect(context.addDataRole('run-one', action)).resolves.toBe('unavailable');
    expect(prompt).toHaveBeenCalledOnce();
    expect(mocks.assign).not.toHaveBeenCalled();
    confirmation.resolve('Add Data Contributor role');
    await expect(first).resolves.toBe('assigned');
    expect(mocks.assign).toHaveBeenCalledOnce();
    expect(context.getState().canAddDataRole).toBe(false);
    await expect(context.addDataRole('run-one', action)).resolves.toBe('unavailable');
    expect(prompt).toHaveBeenCalledOnce();
});

it('does not carry a role recipient across runs or accept an old run ID for a new recipient', async () => {
    const { context } = open();
    const action = createArmTestContext();
    vi.spyOn(warningWindow, 'showWarningMessage').mockResolvedValue('Add Data Contributor role');
    finishRun('run-one', principal);
    expect(context.getState().canAddDataRole).toBe(true);

    context.rerun();
    await expect(context.addDataRole('run-one', action)).resolves.toBe('unavailable');
    finishRun('run-two');
    expect(context.getState().canAddDataRole).toBe(false);
    await expect(context.addDataRole('run-two', action)).resolves.toBe('unavailable');

    context.rerun();
    finishRun('run-three', nextPrincipal);
    await expect(context.addDataRole('run-one', action)).resolves.toBe('unavailable');
    expect(mocks.assign).not.toHaveBeenCalled();
    await expect(context.addDataRole('run-three', action)).resolves.toBe('assigned');
    expect(mocks.assign).toHaveBeenCalledExactlyOnceWith(
        account.name,
        nextPrincipal,
        account.resourceGroup,
        action,
        account.subscription,
        { idempotent: true },
    );
});

it('does not write when the tab closes while the confirmation is open', async () => {
    const { context, panel } = open();
    finishRun('run-one', principal);
    const confirmation = Promise.withResolvers<string>();
    vi.spyOn(warningWindow, 'showWarningMessage').mockReturnValue(confirmation.promise);
    const result = context.addDataRole('run-one', createArmTestContext());
    panel.dispose();
    confirmation.resolve('Add Data Contributor role');
    await expect(result).resolves.toBe('unavailable');
    expect(mocks.assign).not.toHaveBeenCalled();
});
