# Webview build (Vite) and theming — rationale

Detailed background for the non-obvious parts of the webview layer: the settings
in `vite.config.views.mjs`, the local plugins under `plugins/vite-plugin-*.mjs`,
and the shared theming that every webview renders under. The config itself keeps
only short comments that link back to the sections here.

The webview is loaded by `src/panels/BaseTab.ts` and ships as a single
`views.js` module. Two runtimes share most of this config:

- **Production** — `views.js` is loaded by the webview from an
  `https://<uuid>.vscode-cdn.net/<ext-path>/dist/views.js` URL produced by
  `webview.asWebviewUri()`.
- **Development** — `views.js` is served by Vite at
  `http://127.0.0.1:18082/views.js` by default, and the webview loads it cross-origin from
  `vscode-webview://<uuid>`. The host and port are [configurable](#server-origin), and HMR is fully wired.

### Host API changes require a host restart

Vite HMR updates React webviews, not the extension host's in-memory tRPC routers. After adding or changing host
procedures, ensure `vite-watch:ext` has rebuilt successfully (or run `npm run vite-dev-ext`), then restart the
Extension Development Host or run **Developer: Reload Window** in the window running the extension.

A webview error such as `No procedure found on path "dataModeling.getDeploymentOptions"` means the new UI is calling
an API absent from the running host. Rebuilding files on disk or reloading only the webview is insufficient.
Reopen the modeler after the host restart. Unsaved deployment choices and Bicep edits are intentionally transient.

### Watch task lifetime

`Launch Extension` and `Launch Extension + AzureResources` keep their two Vite Watch tasks running after debug ends.
For automatic cleanup, select `Launch Extension (stop Watch on exit)`. This launches the extension build watcher
through the Node debugger. Its `serverReadyAction` starts the webview server after the first successful build;
the server's readiness action then starts the Extension Development Host. Output appears in the Debug Console.
Both Vite sessions set `NO_COLOR=1` so ANSI formatting cannot interrupt the readiness patterns.

All three configurations link to each other with `cascadeTerminateToConfigurations`. Stopping any one, or closing
the Extension Development Host, stops the other two through the debugger's normal process management. There are no
custom start/stop scripts, control sockets, or process-name-based termination.

The two intermediate configurations are hidden from the launch picker. Use only one instance of this profile per
VS Code window: cascading termination targets debug sessions by name. Other Watch tasks are not affected.
Stop default Watch tasks before switching profiles, since both profiles use the same output directory and dev-server port.
Unlike a compound, which starts all configurations in parallel, the readiness chain waits for both the build and server.

After switching branches, restart Watch tasks as well as the Extension Development Host. A running Vite watcher may
still use the previous branch's build configuration; a host restart alone does not refresh it.

---

## Shared webview theming

All four webviews use `VSCodeFluentProvider` from `@microsoft/vscode-ext-webview-fluentui` in
[src/webviews/index.tsx](../src/webviews/index.tsx). The package owns theme observation, adaptive Fluent token
generation, palette math and Monaco color mapping. It tracks theme-kind changes and root CSS updates, including
same-kind switches and `workbench.colorCustomizations`. Do not recreate a local theme context or color catalog.

Importing the package root injects its adaptive stylesheet once per document, including overrides for portaled
Fluent surfaces. The rules have zero specificity and intentionally affect existing Fluent controls. Do not copy
the stylesheet or deep-import package internals. The current `style-src 'unsafe-inline'` policy already supports
this and Griffel; no script-policy relaxation is needed.

The Data Modeler imports `Wizard`, `WizardStep`, `ContainerHeader`, and `ContainerFooter` from the public `/components`
entry. Keep these components together so they share the package's layout, overflow, and focus context; do not copy their
implementation into the extension. The wizard uses `headerBehavior="sticky-navigation"`: step navigation stays pinned,
the workload header scrolls away (with a reduced-motion-aware fade), and the footer remains pinned. The package owns
footer overflow elevation. The extension owns step state, navigation, page content, and localized
labels, including the step-overflow button.

The wizard header uses Fluent's decorative `DatabaseLinkRegular` icon in `ContainerHeader`'s `media` slot.
The shared header supplies its sizing, alignment, and theme-aware accent color; the icon is hidden from screen readers.

The Data Modeler uses the package's uncapped content width by leaving `Wizard`'s `contentMaxWidth` prop unset.
The package owns content padding and scroll behavior; no internal-DOM width override is needed.

[MonacoEditor.tsx](../src/webviews/MonacoEditor.tsx) consumes `useVSCodeMonacoTheme` from the public `/monaco` entry.
It registers the latest theme before editor creation, composes the caller's `beforeMount`, and reapplies changed
snapshots without replacing the editor. The extension still owns Monaco, loader/workers, language services,
resize handling, model state and focus behavior. The package has no Monaco runtime dependency; its color catalog
is generated from Monaco 0.52.2, matching the extension. Syntax rules still inherit Monaco's built-in palette,
not the user's TextMate theme. Feature-specific styles such as react-data-grid's VS Code variable mappings remain
local because they are not Fluent or Monaco theme derivation.

### Verification and upstream follow-ups

- [MonacoEditor.test.tsx](../src/webviews/MonacoEditor.test.tsx) exercises the installed package with a mocked editor
  boundary: first registration, delayed loading, live color changes, all four theme bases and stable snapshots.
- Vitest inlines the ESM theming package so its Fluent imports use Vite's CommonJS interoperability. Version 1.1.0
  emits sourcemap warnings because the published maps reference missing source files. Fix the published maps
  upstream ([vscode-documentdb#926](https://github.com/microsoft/vscode-documentdb/issues/926)), rather than
  suppressing warnings or copying package code.
- [smoke.spec.ts](../test/e2e/specs/smoke.spec.ts) checks stylesheet injection and live Fluent/Monaco updates in a
  production VS Code webview using deterministic DOM color mutations. Run with
  `COSMOSDB_E2E_SKIP_EMULATOR=1 npm run e2e -- test/e2e/specs/smoke.spec.ts`; Electron requires its Linux GUI libraries
  and a working display. These mutations test the package's DOM contract, not actual VS Code settings changes.
- The package currently retains static Fluent high-contrast fallbacks (Teams Light for HC Light), and some global
  neutral text/stroke tokens remain fixed Fluent colors. Result tree/table text uses `colorNeutralForeground4`
  outside the package's field overrides. Improvements belong upstream, with contrast and interaction tests, and are
  tracked in [vscode-documentdb#926](https://github.com/microsoft/vscode-documentdb/issues/926).
  A demonstrated integration regression should be fixed in a package release, not hidden by a local theme engine.

---

## <a id="base"></a> `base` — relative in prod, root in dev

```js
base: isDev ? '/' : './';
```

**Prod (`./`).** The webview document lives at one path under
`vscode-webview://<uuid>/...` and the bundle at a different path under the
same origin. A root-relative URL like `/assets/foo.js` would resolve to the
origin root and 404. `base: './'` makes Vite emit asset URLs resolved against
`import.meta.url` of the loading chunk — i.e. siblings of `views.js`, where
the assets actually live. Without this you see "Could not create web
worker(s). Falling back to loading web worker code in main thread" plus a
worker error event for Monaco language workers, and 403s on the codicon TTF.

**Dev (`/`).** Modules are served by the dev server at `127.0.0.1:18082` by default, and
Vite's import-analysis emits absolute URLs against `server.origin` (see
[server.origin](#server-origin)). Forcing `base: './'` in dev makes Vite emit
relative module URLs that the webview document resolves against
`vscode-webview://…`, the requests go through the webview's service worker
and fail with `net::ERR_FAILED` / "FetchEvent … promise was rejected".

---

## <a id="worker-format"></a> `worker.format: 'es'`

Workers are imported via `?worker&inline` (see
[monaco-workers](#monaco-workers)), so Vite embeds the worker script as a
base64 blob and no standalone worker chunk is emitted — this setting is moot
in the normal path. Kept as a defensive default in case any future code path
falls back to a standalone worker chunk: Monaco's language workers expect ES
module semantics, Vite's default is `'iife'` in prod which breaks them.

---

## <a id="assets-inline-fonts"></a> `assetsInlineLimit` — inline font assets

```js
assetsInlineLimit: (filePath) => (/\.(woff2?|ttf|otf|eot)$/i.test(filePath) ? true : undefined);
```

CSS is concatenated into `views.js` by the `inline-css` plugin and injected
via a single `<style>` tag at runtime. Relative `url(./foo.ttf)` inside a
`<style>` element is resolved against the **document base URL**, which in a
VS Code webview is `vscode-webview://<uuid>/` — requests to that origin
bypass `webview.asWebviewUri()` and the resource server replies **403
Forbidden**. Inlining the font bytes as `data:` URIs sidesteps the entire
resource-resolution issue.

`import.meta.url`-based asset URLs in JS (e.g. Monaco worker imports) are
**not** affected — those resolve against the script URL
(`https://<uuid>.vscode-cdn.net/.../views.js`), which is already an
`asWebviewUri` and serves correctly. Returning `undefined` for non-fonts
defers to Vite's default 4 KB threshold so other assets behave normally.

---

## <a id="assets-dir"></a> `assetsDir: ''` — flat asset layout

Vite's default `assetsDir: 'assets'` breaks two things in our pipeline:

1. **`inline-css`** moves CSS into `views.js` (in `dist/`), but font URLs
   inside that CSS were emitted relative to the CSS's original location
   (`dist/assets/foo.css`), so e.g. `url(./codicon-HASH.ttf)` resolves to
   `dist/codicon-HASH.ttf` — wrong, the file is in `dist/assets/`.
2. **Monaco worker trampoline** imports `assets/json.worker-HASH.js` from
   `monaco-editor-HASH.js` via `import.meta.url`. That works only if the
   `assets/` directory exists alongside the chunk; flattening keeps
   everything sibling-relative.

With `assetsDir: ''` everything lives at `dist/` root, matching what webpack's
`asset/resource` + `MonacoWebpackPlugin` produced before the Vite migration.
A single sibling-relative URL space is what `inline-css` and the worker
trampoline both rely on.

---

## <a id="chunk-size-warning"></a> `chunkSizeWarningLimit: 5000`

`monaco-editor` is ~3.7 MB on its own; with the editor + JSON language workers
inlined via `?worker&inline` it grows by ~650 KB to ~4.4 MB. The threshold is
raised above that so the warning does not fire on every build, but kept low
enough that growth in any **other** chunk is still flagged.

---

## <a id="rollup-output"></a> Rollup output

```js
preserveEntrySignatures: 'strict',
entryFileNames: 'views.js',
chunkFileNames: '[name]-[hash].js',
manualChunks: ...
```

- **`preserveEntrySignatures: 'strict'`** — the webview HTML does
  `import { render } from "./views.js"`. Without this, app-mode builds treat
  the entry as side-effect only and strip its exports.
- **`entryFileNames: 'views.js'`** — matches the filename `BaseTab.ts`
  loads.
- **`manualChunks`** — minimal split (prod only):
  - `monaco-editor` is isolated because it dominates the bundle and its hash
    should stay stable across builds where only app code changes.
  - Everything else from `node_modules` lands in `vendor`. Splitting it
    further (react/fluent-ui/…) gives no real benefit in a webview, where
    all chunks load together as static imports and the extension ships as a
    monolithic .vsix.
  - App source stays in the `views.js` entry.

---

## <a id="server-origin"></a> Dev-server port and `server.origin`

Makes Vite emit **absolute** asset URLs (e.g. for `?worker` imports) instead
of root-relative paths. Critical for VS Code webviews: the webview document
lives at `vscode-webview://…` so a root-relative
`/node_modules/.../json.worker.js?worker_file` would resolve to
`vscode-webview:///node_modules/...` (404, empty MIME) instead of
`http://127.0.0.1:18082/node_modules/...`. Symptom without this: "Failed to
load module script: non-JavaScript MIME type ''" when Monaco tries to create
a language worker.

The tracked root `.env` contains the non-secret development defaults:

```dotenv
COSMOSDB_WEBVIEW_HOST=127.0.0.1
COSMOSDB_WEBVIEW_PORT=18082
COSMOSDB_WEBVIEW_ORIGIN=http://${COSMOSDB_WEBVIEW_HOST}:${COSMOSDB_WEBVIEW_PORT}
```

Port **18082** avoids colliding with `microsoft/vscode-documentdb` on port 18080.
To choose another host or port, set `COSMOSDB_WEBVIEW_HOST` or `COSMOSDB_WEBVIEW_PORT` in the ignored `.env.local` file or in
the environment inherited by VS Code and both Watch tasks. Do not put secrets in the tracked `.env`.
Both Vite configs use Vite's built-in `loadEnv` with the same repository root and mode.
Standard Vite precedence applies: process environment overrides `.env.[mode].local`, `.env.[mode]`,
`.env.local`, and `.env`. Vite's existing `dotenv-expand` support resolves `COSMOSDB_WEBVIEW_ORIGIN`
after applying overrides, so changing HOST or PORT also updates ORIGIN. Do not override ORIGIN independently:
it must match the server's HTTP host and port. No separate dotenv dependency is needed.

The webview Vite config validates an integer port from 1 through 65535 and checks that ORIGIN matches HOST and PORT.
The extension build embeds the resolved ORIGIN, and `BaseTab.ts` uses it directly for the bundle URL and development CSP.
There is no shared runtime configuration helper or import from `src` in the Vite configs.
VS Code JSON interpolation is not required, and `launch.json`'s debug-only environment does not need to reach `preLaunchTask`.
Production builds ignore the development server configuration.

By default, the server binds to `127.0.0.1`, and the origin uses the same IPv4 literal rather than `localhost`.
Keeping an IPv4 literal avoids reaching a different process listening on IPv6 `::1` at the same port.

After changing the host or port, stop and restart both Watch tasks and restart the Extension Development Host.
The dev server can reload environment files, but HMR cannot replace the origin embedded in a running host.

`server.strictPort: true` makes an occupied port an immediate startup error instead of silently choosing
another port while the webview keeps loading the original URL (and potentially another project's bundle).
If startup reports `Port … is already in use`, stop the process that owns that port, reuse the Cosmos DB
dev server that is already running, or choose another port in `.env.local` and restart both tasks.

---

## <a id="server-cors"></a> `server.cors: { origin: '*' }`

Vite 5+ made the default `cors: true` restrictive: it only emits
`Access-Control-Allow-Origin` for `localhost` / `127.0.0.1` origins. Our
webview document runs at `vscode-webview://<uuid>`, which doesn't match that
allow-list — Vite's CORS middleware then strips the header and overrides the
explicit `headers: { 'Access-Control-Allow-Origin': '*' }` next to it.

**Symptom:** the webview can load `/views.js` (served by
[`webview-entry`](#plugin-webview-entry), which writes ACAO:\* by hand and
bypasses the middleware), but every chained ESM import
(`/src/webviews/...tsx`, `/node_modules/.vite/deps/...`) fails with
`net::ERR_FAILED` plus a service-worker
"FetchEvent … promise was rejected" log.

Explicit `cors: { origin: '*' }` opts back into the wildcard behaviour we had
with old Vite defaults. Safe in dev because the dev server only serves source
code we own.

---

## <a id="server-warmup"></a> `server.warmup` — browser-only source files

The dev server pre-transforms webview source files and workspace-package dependencies to reduce the first-panel
import waterfall. The warmup globs exclude `*.test.ts`, `*.test.tsx`, `*.spec.ts`, `*.spec.tsx`, `__tests__` and `__mocks__`
in both source trees. These exclusions do not change production entry points or Vitest discovery.

Warmup uses browser import analysis, not the Vitest environment: test mocks and the test-only `vscode` alias do not apply.
For example, `deriveMigrationPhaseStates.test.ts` legitimately imports the host's `migrationStateSync.ts` to check the
project-view contract. Warming that test as browser code follows the host import and fails on `node:fs/promises`.
Keep test modules out of warmup rather than weakening `noExtensionImports` or removing valid filesystem code from the host.

`src/webviewWarmup.test.ts` checks the resolved development configuration: the migration test and other test/mock modules
must be excluded, while production webview and workspace-package modules remain selected.

---

## Plugins

### <a id="plugin-no-extension-imports"></a> `noExtensionImports`

Fails the build immediately if any module in the browser bundle tries to
import `vscode` or a Node.js built-in (`node:*`, `fs`, `path`, `os`, …).
Catches accidental extension-host code leaking into the webview bundle at
build time rather than at runtime.

### <a id="plugin-webview-entry"></a> `webviewEntry`

Dev-server only. Serves `/views.js` as a re-export of the real entry
(`src/webviews/index.tsx`) so the webview can load it from
`http://127.0.0.1:18082/views.js` by default with full HMR. Sets CORS headers itself
because middleware ordering with Vite's built-in cors is not guaranteed.
No-op in production.

### <a id="plugin-react-refresh-preamble"></a> `reactRefreshPreamble`

Dev-only. Injects the React Refresh runtime preamble required by
`@vitejs/plugin-react` so HMR works inside the webview. Webpack got this via
`@pmmmwh/react-refresh-webpack-plugin`; `@vitejs/plugin-react` expects an
HTML author to inject the preamble through `transformIndexHtml`, but our HTML
is generated server-side in `BaseTab.ts`. The plugin exposes a virtual
module `virtual:react-refresh-preamble` and prepends
`import 'virtual:react-refresh-preamble';` to `src/webviews/index.tsx`.
Source-order import hoisting guarantees it runs before any React module.

### <a id="monaco-workers"></a> `monacoWorkers`

Vite equivalent of `monaco-editor-webpack-plugin`. For each language it:

1. Imports the language **contribution** so Monaco knows about the language
   id (without this `language: 'json'` is unknown — plain unhighlighted
   text).
2. Loads the worker with a strategy that depends on dev vs build (see below).
3. Wires `MonacoEnvironment.getWorker` to return a worker per label.

The worker script is on a **different origin** from the webview document
(`vscode-webview://<uuid>`) in BOTH environments — `https://*.vscode-cdn.net`
in prod (via `asWebviewUri`), `http://127.0.0.1:18082/…` on the default dev server —
so `new Worker(<cross-origin url>)` is blocked either way. The two
environments solve this differently.

**Prod (`vite build`) → `?worker&inline`.**
Vite embeds the worker script as a base64 Blob in the surrounding chunk and
emits `new XxxWorker()` wrappers; the Blob carries the actual bytes, so there
is no remote `import` to fetch. Cost: ~870 KB added to the monaco chunk
(editor.worker ≈ 260 KB + json.worker ≈ 390 KB, base64-encoded), negligible
next to monaco-editor's own 3.8 MB.

Why not `?worker&url` + a Blob trampoline in prod? A Blob URL inherits the
page origin, so the `import "<asWebviewUri worker url>";` inside the worker
becomes a cross-origin ESM fetch from `vscode-webview://` to
`https://…vscode-cdn.net/…`. VS Code's webview resource server does **not**
serve those assets with the CORS headers a cross-origin module import needs:
the fetch hangs/fails silently, and Monaco's ~30 s startup timeout surfaces
"Could not create web worker(s). Falling back to loading web worker code in
main thread" plus an opaque `Worker error`.

**Dev (`vite serve`) → `?worker&url` + a same-origin Blob trampoline.**
`?worker&inline` does **not** actually inline under `vite serve`; it degrades
to a URL worker (`?worker_file&type=module`) on the dev-server origin, which
the webview cannot construct cross-origin — the same `Failed to construct
'Worker' … cannot be accessed from origin 'vscode-webview://…'` error. So in
dev the plugin imports each worker's absolute dev URL (`?worker&url`) and
wraps it in a Blob whose body is `import "<absolute url>";`. The Blob inherits
the webview origin (so `new Worker(blobUrl, { type: 'module' })` is
same-origin and constructs fine); the module `import` inside then fetches the
real worker from the dev server, which **is** CORS-enabled (`server.cors: '*'`,
and the dev CSP allows `script-src`/`worker-src` from the dev host + `blob:`).
This dev path must not be used in prod for the CORS reason above; the plugin
branches on `config.command === 'serve'`.

> Note: `vite build --mode development` (the `vite-watch:*` / `vite-dev-*`
> scripts) is still a **build**, so it takes the inline path — only the
> `vite-serve:views` dev server uses the Blob trampoline.

**Why an injected import, not a transform on `MonacoEditor.tsx`?** Webpack
injects `MonacoEnvironment` into a runtime chunk that runs _before_ any
module body — possible because webpack output is an IIFE. Vite/Rolldown emit
pure ES modules whose `import`s are hoisted, so prepending text to the
output chunk would not help. Instead a virtual module `virtual:monaco-env`
is exposed and `import 'virtual:monaco-env';` is injected as the FIRST
statement of `src/webviews/index.tsx`. ESM hoisting guarantees it runs
before any module that pulls in monaco.

### <a id="plugin-inline-css"></a> `inlineCss`

Inlines every emitted `.css` into the entry chunk and removes the separate
`.css` files. The webview HTML loads a single `<script type="module">`, so
CSS must travel through JS. ~30-line local plugin that replaces
`vite-plugin-css-injected-by-js`. No-op in dev — Vite already serves CSS via
HMR-managed `<style>` tags.

### <a id="plugin-bundle-report"></a> `bundleReport` and `analyzer`

Production only. `bundleReport` emits a lightweight `bundle-report.json` for
CI size tracking. The full HTML bundle report is opt-in via the
`BUNDLE_ANALYZE=true` environment variable.
