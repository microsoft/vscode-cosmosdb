/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import path from 'path';
import * as vscode from 'vscode';
import { ext } from '../extensionVariables';
import { TelemetryContext } from '../Telemetry';
import { escapeHtml } from '../utils/sanitization';

export class BaseTab {
    protected readonly id: string;
    protected readonly panel: vscode.WebviewPanel;
    protected readonly start: number;
    protected readonly telemetryContext: TelemetryContext;
    protected readonly viewType: string;

    protected disposables: vscode.Disposable[] = [];

    /**
     * Fires once when the tab has been disposed (after the panel is gone
     * and the disposables chain has been drained, but before the closed
     * telemetry event is reported).
     *
     * Subscribe to react to tab lifecycle from outside the disposables
     * chain — e.g. a controller holding a `Map<TabId, BaseTab>` that
     * needs to remove its entry, or a parent that owns resources whose
     * lifetime is tied to a specific tab instance and which cannot be
     * routed through `this.disposables` (because they outlive a single
     * tab, or because they belong to a different ownership graph).
     *
     * For everything that *is* tied to the tab's own lifetime, prefer
     * `this.disposables.push(...)` — it's simpler and runs in the same
     * pass without a round-trip through the event-emitter.
     *
     * The emitter is itself part of `this.disposables`, so subscribers
     * automatically get unhooked when the tab goes away. There is no
     * need (and no harm) to dispose the returned subscription manually.
     */
    private readonly _onDisposed = new vscode.EventEmitter<void>();
    public readonly onDisposed: vscode.Event<void> = this._onDisposed.event;

    private _isDisposed = false;
    /** `true` once {@link dispose} has run (or has been entered). */
    public get isDisposed(): boolean {
        return this._isDisposed;
    }

    protected constructor(panel: vscode.WebviewPanel, viewType: string, telemetryProperties?: Record<string, string>) {
        this.id = globalThis.crypto.randomUUID();
        this.start = Date.now();
        this.telemetryContext = new TelemetryContext(viewType);

        this.panel = panel;
        this.viewType = viewType;

        // Ensure the event emitter is torn down with the tab. Listeners
        // are released automatically by `EventEmitter.dispose()`.
        this.disposables.push(this._onDisposed);

        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

        this.panel.webview.html = this.getWebviewContent();

        void this.telemetryContext.reportWebviewEvent('opened', {
            panelId: this.id,
            ...telemetryProperties,
        });
    }

    public dispose(): void {
        if (this._isDisposed) {
            return;
        }
        this._isDisposed = true;

        // Notify subscribers *before* the disposables chain runs, so that
        // listeners see a consistent "tab is going away" view of the world.
        // The emitter itself sits inside `this.disposables` and is torn
        // down in the loop below.
        this._onDisposed.fire();

        this.panel.dispose();

        while (this.disposables.length) {
            const disposable = this.disposables.pop();
            if (disposable) {
                disposable.dispose();
            }
        }

        void this.telemetryContext.reportWebviewEvent(
            'closed',
            {
                panelId: this.id,
            },
            { openedTime: (Date.now() - this.start) / 1000 },
        );
    }

    private getWebviewContent(): string {
        const ctx = ext.context;
        const cspSource = this.panel.webview.cspSource;
        const devServer = !!process.env.DEVSERVER;
        const isProduction = ext.context.extensionMode === vscode.ExtensionMode.Production;
        const devServerHost = process.env.COSMOSDB_WEBVIEW_ORIGIN ?? '';
        if (!isProduction && devServer && !devServerHost) {
            throw new Error('COSMOSDB_WEBVIEW_ORIGIN must be set when DEVSERVER is enabled.');
        }
        const nonce = Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(16))).toString('base64');

        const dir = ext.isBundle ? '' : 'out/src/webviews';
        const filename = ext.isBundle ? 'views.js' : 'index.js';
        const uri = (...parts: string[]) =>
            this.panel.webview
                .asWebviewUri(vscode.Uri.file(path.join(ctx.extensionPath, dir, ...parts)))
                .toString(true);

        const srcUri = isProduction || !devServer ? uri(filename) : `${devServerHost}/${filename}`;

        const csp = (
            isProduction
                ? [
                      `form-action 'none';`,
                      `default-src ${cspSource};`,
                      `script-src ${cspSource} 'nonce-${nonce}';`,
                      `style-src ${cspSource} 'unsafe-inline';`,
                      `font-src ${cspSource} data:;`,
                      `worker-src ${cspSource} blob:;`,
                      `img-src ${cspSource} data:;`,
                  ]
                : [
                      `form-action 'none';`,
                      `default-src ${cspSource} ${devServerHost};`,
                      `style-src ${cspSource} ${devServerHost} 'unsafe-inline';`,
                      `script-src ${cspSource} ${devServerHost} 'nonce-${nonce}' 'unsafe-eval';`,
                      `connect-src ${cspSource} ${devServerHost} ws:;`,
                      `font-src ${cspSource} ${devServerHost} data:;`,
                      `worker-src ${cspSource} ${devServerHost} blob:;`,
                      `img-src ${cspSource} ${devServerHost} data:;`,
                  ]
        ).join(' ');

        return this.template({
            title: this.panel.title,
            csp,
            srcUri,
            viewType: this.viewType,
            nonce,
        });
    }

    private template(params: { csp: string; viewType: string; srcUri: string; title: string; nonce: string }) {
        const loadingLabel = l10n.t('Loading…');
        return `
<!DOCTYPE html>
<html lang="${escapeHtml(vscode.env.language || 'en')}">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${params.csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(params.title)}</title>
    <style>
      html, body, #root { height: 100%; margin: 0; }
      .initial-loader {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        color: var(--vscode-foreground);
        font-family: var(--vscode-font-family);
        font-size: var(--vscode-font-size);
      }
      .initial-loader__spinner {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: 3px solid var(--vscode-progressBar-background, var(--vscode-foreground));
        border-top-color: transparent;
        animation: initial-loader-spin 1s linear infinite;
      }
      .initial-loader__label { opacity: 0.8; }
      @keyframes initial-loader-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) {
        .initial-loader__spinner { animation-duration: 2.5s; }
      }
    </style>
  </head>

  <body>
    <div id="root">
      <div class="initial-loader" role="status" aria-live="polite">
        <div class="initial-loader__spinner" aria-hidden="true"></div>
        <div class="initial-loader__label">${loadingLabel}</div>
      </div>
    </div>
    <script nonce="${params.nonce}">
      globalThis.l10n_bundle = ${
          // oxlint-disable-next-line cosmosdb/no-restricted-syntax -- Pass the host bundle into the webview.
          JSON.stringify(vscode.l10n.bundle ?? {})
      };
    </script>
    <script type="module" nonce="${params.nonce}">
      import { render } from "${params.srcUri}";
      render("${params.viewType}", acquireVsCodeApi());
    </script>
  </body>
</html>
`;
    }
}
