# Azure Cosmos DB for Apache Gremlin (`/gremlin`)

## Overview

The Gremlin module creates and deletes the management-plane resources of an Azure Cosmos DB for Apache Gremlin account:

- **Databases**: New Database, Delete Database.
- **Graphs**: New Graph (database new or existing, graph name, single-path partition key, throughput, free-tier
  indexing), Delete Graph.

Import everything from one entry:

```ts
import { CreateGraphForm, useCreateGraph } from "@azure/cosmosdb-resource-components/gremlin";
```

The entry exports four layers:

| Layer                      | What it gives you                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Headless core (no React)   | `HostContext`, the graph form model, request builders, `createGremlinService`, ARM paths, strings.                                                                       |
| Hooks                      | `useCreateGremlinDatabase`, `useCreateGraph`, `useDeleteGremlinDatabase`, `useDeleteGraph`: own loading, state, validation and submit.                                   |
| Fluent UI v9 UI            | Forms (recommended and legacy), fields, `FormFrame`, `ResourceCreatorStylesProvider`. Peer dependencies: `react`, `@fluentui/react-components`, `@fluentui/react-icons`. |
| `createDataPlaneTransport` | Adapts a host-owned Cosmos DB client (`@azure/cosmos`-shaped) to the `DataPlaneTransport` the service uses on non-ARM sessions.                                          |

Supported operations: create database, create graph (creating the database first when new), delete database, delete
graph, plus the reads the forms need (account, databases with throughput, graphs, provisioned throughput).

Gremlin specifics:

- **No proxy.** Creates and deletes go to ARM, or to the host's Cosmos DB client through `transport.dataPlane`.
- **The package never opens the Gremlin websocket.** Anything that needs graph traffic (for example loading quick
  start sample data) stays in the host. The created event carries `partitionKeyPaths` so the host can decide.
- **Accounts.** Only accounts with the `EnableGremlin` capability are accepted (Data Explorer's `apiType()` order:
  Cassandra wins; an account that also has `EnableTable` is refused). Others fail with `NotGremlinAccount`.
- **Partition key.** One property path, `Hash`, version 2. `/id` and `/label` are refused (trimmed, case-insensitive).

## Quick start

A Portal-style host (ARM only) rendering the New Graph form:

```tsx
import * as React from "react";
import { CreateGraphForm, useCreateGraph, type HostContext } from "@azure/cosmosdb-resource-components/gremlin";

const host: HostContext = {
  account: { subscriptionId: "<sub>", resourceGroup: "<rg>", accountName: "<account>" },
  credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
  transport: { mode: "arm" },
};

export const NewGraphPanel = ({ onClose }: { onClose(): void }): React.ReactElement => {
  const controller = useCreateGraph(host, {
    onCreated: (event) => {
      console.log(`Created ${event.databaseId}/${event.containerId}`);
      onClose();
    },
  });
  return <CreateGraphForm controller={controller} onCancel={onClose} autoFocus />;
};
```

Keep `host` referentially stable (module constant or `useMemo`): the hooks create one service per host object and
reload when it changes. Wrap the form in your own Fluent `FluentProvider`; the package does not supply a theme.

## Components

All forms take a `controller` from the matching hook and render loading, error and free-tier banners, fields and the
footer. All `styles` props take class names per slot (see [Styling and strings](#styling-and-strings)).

### CreateGraphForm

"New Graph" in the "Recommended setup" design: database (create new or use existing), graph name, a setup card with
the Throughput row and the single-path Partition key row, free-tier indexing under "Additional graph settings", and a
Cancel / Review + create footer. With `useCreateGraph(host, { isQuickstart: true })` it also shows a dismissible
step-by-step guide.

| Prop                  | Type                    | Required | Why it is needed                                                                                                                                                                |
| --------------------- | ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller`          | `CreateGraphController` | Yes      | From `useCreateGraph`. Holds status, form state, validation and `submit`; the form is a pure view of it.                                                                        |
| `onCancel`            | `() => void`            | No       | Shows a Cancel button when supplied; use it to close the Portal context pane or Data Explorer side panel.                                                                       |
| `autoFocus`           | `boolean`               | No       | Focuses the database name once the form is ready (Data Explorer's panel does).                                                                                                  |
| `partitionKeyPattern` | `string`                | No       | Overrides the native `pattern` of the partition key input (default `GRAPH_PARTITION_KEY_PATTERN`). Pass `""` to drop it.                                                        |
| `partitionKeyTitle`   | `string`                | No       | Overrides the native `title` tooltip (default `GRAPH_PARTITION_KEY_TITLE`, English). Use it to localize.                                                                        |
| `vsCodeAdvisorHref`   | `string \| false`       | No       | Target of the partition key row's "Open in VS Code" footer. Defaults to `DEFAULT_VSCODE_ADVISOR_HREF`; `false` hides the footer.                                                |
| `styles`              | `CreateGraphFormStyles` | No       | Class names per slot (`root`, `body`, `messageBar`, `spinner`, `footer`, `status`) and `fields.*` for the inner fields (for example `fields.graphName`, `fields.partitionKey`). |

```tsx
import { CreateGraphForm, useCreateGraph } from "@azure/cosmosdb-resource-components/gremlin";

const NewGraph = ({ host }: { host: HostContext }) => {
  const controller = useCreateGraph(host, { initialDatabaseId: "db1" });
  return <CreateGraphForm controller={controller} vsCodeAdvisorHref={false} />;
};
```

### CreateGremlinDatabaseForm

"New Database": the database name, error and free-tier banners, and a Cancel / Review + create footer. Shows the
"Share throughput across graphs" field only when the hook opted in with `sharedThroughput: true` (hidden on serverless).

| Prop               | Type                              | Required | Why it is needed                                                                                                              |
| ------------------ | --------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `controller`       | `CreateGremlinDatabaseController` | Yes      | From `useCreateGremlinDatabase`. Owns the id, validation, submit and the optional `sharedThroughput` field state.             |
| `onCancel`         | `() => void`                      | No       | Shows a Cancel button when supplied.                                                                                          |
| `autoFocus`        | `boolean`                         | No       | Focuses the name input once the form is ready.                                                                                |
| `styles`           | `CreateDatabaseFormStyles`        | No       | Class names per slot; `fields.databaseId` styles the name field.                                                              |
| `sharedThroughput` | `SharedDatabaseThroughputOptions` | No       | Host-controlled shared-throughput field; overrides the controller's. Prefer `useCreateGremlinDatabase({ sharedThroughput })`. |

```tsx
import { CreateGremlinDatabaseForm, useCreateGremlinDatabase } from "@azure/cosmosdb-resource-components/gremlin";

const NewDatabase = ({ host, onClose }: { host: HostContext; onClose(): void }) => {
  const controller = useCreateGremlinDatabase(host, { sharedThroughput: true, onCreated: onClose });
  return <CreateGremlinDatabaseForm controller={controller} onCancel={onClose} autoFocus />;
};
```

### DeleteGremlinDatabaseForm

"Delete Database". With `databaseId` passed to the hook it shows the id with a Copy button and a type-to-confirm input;
without it a database picker is shown first. An optional feedback box appears when Data Explorer's rules say so.

| Prop         | Type                              | Required | Why it is needed                                                                     |
| ------------ | --------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| `controller` | `DeleteGremlinDatabaseController` | Yes      | From `useDeleteGremlinDatabase`. Owns the picker, confirmation, feedback and submit. |
| `onCancel`   | `() => void`                      | No       | Shows a Cancel button when supplied.                                                 |
| `styles`     | `DeleteFormStyles`                | No       | Class names per slot; `fields.*` entries go to the matching field.                   |

```tsx
import { DeleteGremlinDatabaseForm, useDeleteGremlinDatabase } from "@azure/cosmosdb-resource-components/gremlin";

const DeleteDb = ({ host, databaseId }: { host: HostContext; databaseId?: string }) => {
  const controller = useDeleteGremlinDatabase(host, { databaseId, onDeleted: (e) => console.log(e.alreadyDeleted) });
  return <DeleteGremlinDatabaseForm controller={controller} />;
};
```

### DeleteGraphForm

"Delete Graph". A picker is shown only for the ids not passed to `useDeleteGraph`.

| Prop         | Type                    | Required | Why it is needed                                                                                               |
| ------------ | ----------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| `controller` | `DeleteGraphController` | Yes      | From `useDeleteGraph`. Owns the database and graph pickers, confirmation, feedback and submit.                 |
| `onCancel`   | `() => void`            | No       | Shows a Cancel button when supplied.                                                                           |
| `styles`     | `DeleteFormStyles`      | No       | Class names per slot; `databasePicker` / `containerPicker` style the two pickers, `fields.*` the inner fields. |

```tsx
import { DeleteGraphForm, useDeleteGraph } from "@azure/cosmosdb-resource-components/gremlin";

const DeleteGraphPanel = ({ host }: { host: HostContext }) => {
  const controller = useDeleteGraph(host, { databaseId: "db1", graphId: "graph1" });
  return <DeleteGraphForm controller={controller} />;
};
```

### Legacy parity forms

Strict Data Explorer layout, element ids and strings (OK / Cancel footer). Same hooks, same requests. Props mirror the
recommended forms; only the `styles` types differ.

| Component                         | Controller (hook)                          | Props                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LegacyCreateGraphForm`           | `CreateGraphController` (`useCreateGraph`) | `controller`, `onCancel?`, `autoFocus?`, `partitionKeyPattern?`, `partitionKeyTitle?`, `styles?: LegacyCreateGraphFormStyles`. No `vsCodeAdvisorHref` and no Advanced section. |
| `LegacyCreateGremlinDatabaseForm` | `CreateGremlinDatabaseController`          | `controller`, `onCancel?`, `autoFocus?`, `styles?: LegacyCreateDatabaseFormStyles`. Id only: it never shows shared throughput.                                                 |
| `LegacyDeleteGremlinDatabaseForm` | `DeleteGremlinDatabaseController`          | `controller`, `onCancel?`, `styles?: LegacyDeleteFormStyles`.                                                                                                                  |
| `LegacyDeleteGraphForm`           | `DeleteGraphController`                    | `controller`, `onCancel?`, `styles?: LegacyDeleteFormStyles`.                                                                                                                  |

```tsx
import { LegacyCreateGraphForm, useCreateGraph } from "@azure/cosmosdb-resource-components/gremlin";

const Legacy = ({ host }: { host: HostContext }) => (
  <LegacyCreateGraphForm controller={useCreateGraph(host)} autoFocus />
);
```

### Quick start (sample database)

Quick start is an option, not a separate component. `useCreateGraph(host, { isQuickstart: true })` pre-fills Data
Explorer's sample: new database `SampleDB` (unless `initialDatabaseId` preselects one), graph `Persons`, partition key
`/name`, manual 400 RU/s. The constants are exported as `QuickstartDefaults`. Names are never suffixed: an existing
`SampleDB` or `Persons` is reported by the submit-time existence check. `CreateGraphForm` adds a dismissible four-step
guide (database, graph name, partition key, create); `LegacyCreateGraphForm` only pre-fills. Loading sample vertices
is the host's job (no websocket in this package).

```tsx
const controller = useCreateGraph(host, { isQuickstart: true, onCreated: (e) => addSampleData(e) });
return <CreateGraphForm controller={controller} />;
```

### ResourceCreatorStylesProvider

Supplies class names to every package component below it (one provider for every entry). Precedence, lowest first:
package defaults, the provider's component entry, the provider's form `fields` entry, then the `styles` prop.

| Prop       | Type                    | Required | Why it is needed                                                                  |
| ---------- | ----------------------- | -------- | --------------------------------------------------------------------------------- |
| `styles`   | `ResourceCreatorStyles` | Yes      | Class names keyed by component (see [Styling and strings](#styling-and-strings)). |
| `children` | `React.ReactNode`       | No       | The package components to style.                                                  |

```tsx
import { ResourceCreatorStylesProvider } from "@azure/cosmosdb-resource-components/gremlin";

<ResourceCreatorStylesProvider styles={{ createGraphForm: { root: "my-form" } }}>
  <CreateGraphForm controller={controller} />
</ResourceCreatorStylesProvider>;
```

`useResourceCreatorStyles()` reads the current value.

### Fields and form chrome

Use these to compose your own form. Every field takes `styles?` (its own slot type) and, where it shows text, a
translator `t`. All are exported from `@azure/cosmosdb-resource-components/gremlin`.

**Recommended-setup fields**

| Component                   | Key props (all required unless marked `?`)                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DatabaseField`             | `t`, `mode` (`"new" \| "existing"`), `newDatabaseId`, `selectedDatabaseId`, `databases` (`{ id }[]`), `onModeChange`, `onNewDatabaseIdChange`, `onSelectDatabase`; `error?`, `warning?`, `autoFocus?`, `onBlur?`, `inputRef?`.                                                                                                                                                                                        |
| `NameField`                 | `id`, `label`, `value`, `onChange`; `info?`, `required?`, `placeholder?`, `error?`, `warning?`, `helper?`, `autoFocus?`, `nativeRequired?`, `dataTest?`, `ignorePasswordManagers?`, `onBlur?`, `inputRef?`.                                                                                                                                                                                                           |
| `GraphPartitionKeySetupRow` | `t`, `value` (as typed; the `/` prefix is applied by the form model), `onChange`; `error?` (callout under the input), `pattern?` / `title?` (native constraint overrides, `""` drops one), `inputRef?` (lets the form call `reportValidity()` before submit), `vsCodeHref?` (omit to hide the help footer).                                                                                                           |
| `ThroughputSetupRow`        | `t`, `mode`, `value`, `editing`, `onEditingChange`, `showErrors`, `requiresCostAcknowledgement`, `isCostAcknowledged`, `onModeChange`, `onValueChange`, `onCostAcknowledgedChange`; `costEstimate?`, `rangeError?`, `blockingError?`, `costAcknowledgementText?`, `costAcknowledgementError?`, `freeTierHint?`, `shared?` (existing shared database), `maxRu?`, `showCostDisclaimer?`, `showCapacityCalculatorLink?`. |
| `FreeTierIndexingField`     | `t`, `enabled`, `onChange`. Automatic / Off indexing; shown by the form only for free-tier accounts with an existing shared database.                                                                                                                                                                                                                                                                                 |
| `FormFrame`                 | `t`, `noValidate`, `submitDisabled`, `isExecuting`, `onSubmit`; `testId?`, `onCancel?`, `submitLabel?`, `executingLabel?`, `footerLayout?` (`"start"` or `"end"`), `styles?`, `children?`. Form chrome: banner, footer and submit state.                                                                                                                                                                              |

**Delete and picker fields**: `ResourcePickerField` (`id`, `label`, `placeholder`, `emptyText`, `loadingText`,
`picker: PickerState`, `value?`, `disabled`, `onSelect`) and `DeleteFeedbackField` (`id`, `title`, `reason`, `value`,
`onChange`; `aside?`, `maxLength?`, `characterCount?`, `limitReached?`).

**Legacy fields** (Data Explorer parity; the unprefixed names are deprecated aliases):

| Component                                                     | Key props                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LegacyGraphPartitionKeyField` (`GraphPartitionKeyField`)     | `t`, `value`, `onChange`; `errorMessage?`, `pattern?`, `title?`, `inputRef?`, `styles?`. Required single-path input without a native `required`.                                                                                                                           |
| `LegacyGraphIdField` (`GraphIdField`)                         | `t`, `value`, `onChange`; `errorMessage?`, `styles?`. Wording ("Graph") comes from the controller's translator.                                                                                                                                                            |
| `LegacyDatabaseIdField` (`DatabaseIdField`)                   | `t`, `value`, `onChange`; `errorMessage?`, `warningMessage?`, `autoFocus?`.                                                                                                                                                                                                |
| `LegacyDatabaseSelectField` (`DatabaseSelectField`)           | `t`, `mode`, `newDatabaseId`, `selectedDatabaseId`, `databases`, `onModeChange`, `onNewDatabaseIdChange`, `onSelectDatabase`; `errorMessage?`, `warningMessage?`, `autoFocus?`.                                                                                            |
| `LegacyDedicatedThroughputField` (`DedicatedThroughputField`) | `t`, `checked`, `onChange`. Shown for an existing shared-throughput database.                                                                                                                                                                                              |
| `LegacyThroughputField` (`ThroughputField`)                   | `t`, `resourceLabel`, `mode`, `value`, `isSharded`, `requiresCostAcknowledgement`, `isCostAcknowledged`, `showFreeTierExceedThroughputTooltip`, `onModeChange`, `onValueChange`, `onCostAcknowledgedChange`; `costEstimate?`, `costAcknowledgementText?`, `errorMessage?`. |
| `LegacyConfirmIdField` (`ConfirmIdField`)                     | `id`, `label`, `value`, `autoFocus`, `onChange`; `dataTest?`.                                                                                                                                                                                                              |
| `LegacyCopyableIdField` (`CopyableIdField`)                   | `t`, `id`, `label`, `value`. Read-only id with Copy.                                                                                                                                                                                                                       |

For exact slot names read the `*FieldStyles` types exported from the entry.

## Hooks

All hooks take `host: HostContext` as the first argument. They return a controller: pass it to the matching form, or
drive your own UI from it. Every controller exposes `status` (`"loading" | "ready" | "error"`), `loadError`, `reload()`
and a translator `t`. Submit failures arrive as `ResourceOperationError` in `submitError`.

### useCreateGraph

```ts
useCreateGraph(host: HostContext, options?: UseCreateGraphOptions): CreateGraphController
```

| Option              | Type                            | Meaning                                                                                             |
| ------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `initialDatabaseId` | `string`                        | Preselects an existing database (Data Explorer's database context menu).                            |
| `isQuickstart`      | `boolean`                       | Pre-fills the sample (`SampleDB`, `Persons`, `/name`, manual 400 RU/s). Every value stays editable. |
| `onCreated`         | `(event: CreatedEvent) => void` | Called after a successful create; typically refresh the tree and close the panel.                   |

Returns `CreateGraphController`: `status`, `loadError?`, `reload()`, `t`, `context?` (account, databases, provisioned
throughput; ready only), `isFirstResourceCreated?` (free-tier accounts only), `state?`, `view?` (visibility and derived
values), `errors?`, `dispatch(action: GraphFormAction)`, `submitAttempted`, `isExecuting`, `submitError?`,
`submit(options?: { isNativeValid?: boolean }): Promise<CreatedEvent | undefined>`. Pass `isNativeValid: false` when the
partition key input failed `reportValidity()`; submit then stops before any validation or request.

On a partial failure (database created, graph failed) the hook switches to "use existing" with the new database
selected, so a retry only creates the graph. Message helpers: `getGraphFormErrorMessage(controller)` (single banner
text), `getGraphSubmitErrorMessage(controller)`, `getGraphThroughputErrorMessage(controller)`.

```tsx
const c = useCreateGraph(host, { onCreated });
if (c.status === "ready") {
  c.dispatch({ type: "setGraphId", value: "Persons" });
  c.dispatch({ type: "setPartitionKey", value: "name" }); // stored as "/name"
}
await c.submit();
```

### useCreateGremlinDatabase

```ts
useCreateGremlinDatabase(host: HostContext, options?: UseCreateGremlinDatabaseOptions): CreateGremlinDatabaseController
```

| Option             | Type                            | Meaning                                                                                                                  |
| ------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `onCreated`        | `(event: CreatedEvent) => void` | Called after a successful create.                                                                                        |
| `sharedThroughput` | `boolean`                       | Opt in to database-level throughput. The hook owns and validates the value and submits it with the id. Default: id only. |

Returns: `status`, `loadError?`, `reload()`, `t`, `account?`, `portalEnv?`, `isFirstResourceCreated?`, `state`,
`errors`, `idWarning?`, `setDatabaseId(value)`, `submitAttempted`, `isExecuting`, `submitError?`, `submit()`, and
`sharedThroughput?` (`{ value, onChange, errorMessage, label }`, present only when opted in and the account is not
serverless). Helper: `getGremlinDatabaseFormErrorMessage(controller)`. The id is submitted as typed.

```tsx
const c = useCreateGremlinDatabase(host, { sharedThroughput: true });
c.setDatabaseId("db1");
const event = await c.submit();
```

### useDeleteGremlinDatabase

```ts
useDeleteGremlinDatabase(host: HostContext, options?: { databaseId?: string; onDeleted?(event: DeletedEvent): void }): DeleteGremlinDatabaseController
```

`databaseId` hides the picker. `onDeleted` also fires for "already deleted" (404, `alreadyDeleted: true`).

### useDeleteGraph

```ts
useDeleteGraph(host: HostContext, options?: { databaseId?: string; graphId?: string; onDeleted?(event: DeletedEvent): void }): DeleteGraphController
```

`graphId` is ignored unless `databaseId` is also set; when both are set no picker is shown.

Both delete controllers share: `kind` (`"database"` or `"container"`), `t`, `text` (titles and prompts, already filled
in), `unsupported?` (set when the host can never delete, for example Entra ID data-plane credentials; submit does
nothing), `databasePicker` (`PickerState`: `visible`, `status`, `loadError?`, `options`, `reload()`), `databaseId?`,
`selectDatabase(id)`, `targetId?`, `confirm` (`{ text, setText, error? }`), `feedback` (`{ visible, text, setText,
maxLength }`), `submitAttempted`, `isExecuting`, `submitError?`, `canSubmit`, `submit(): Promise<DeletedEvent |
undefined>`. The graph controller adds `containerPicker`, `containerId?` and `selectContainer(id)`. Helpers:
`confirmationMatches(typed, id)` (trimmed comparison) and `getDeleteFormErrorMessage`.

```tsx
const c = useDeleteGraph(host, { databaseId: "db1", graphId: "g1" });
c.confirm.setText("g1");
if (c.canSubmit) await c.submit();
```

## Host integration

`HostContext` extends the shared `HostContextBase` with `transport` (required) and `strings?`. The shared contract is
described in [../../docs/hosts.md](../../docs/hosts.md).

| Field                        | Required                                          | Purpose                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account`                    | For every ARM call                                | `{ subscriptionId, resourceGroup, accountName }`: builds the ARM URLs (account GET, lists, throughput reads, creates, deletes).                                                                                                                                                                                                |
| `accountSnapshot`            | No                                                | Account facts the host already holds (capabilities, capacity mode, free tier, throughput cap, locations). Skips the account read. Must be a Gremlin snapshot (`apiKind: "Gremlin"`).                                                                                                                                           |
| `readAccountSnapshot`        | No                                                | Reads the snapshot when `accountSnapshot` is absent and ARM is unavailable (for example Data Explorer account-key sessions). Ignored when `accountSnapshot` is set. Build the result with `toGremlinAccountSnapshot` when you have the ARM account. Without either, the package does an ARM GET on the account.                |
| `arm`                        | No                                                | `{ endpoint?, apiVersion? }`. Defaults: `DEFAULT_ARM_ENDPOINT` (`https://management.azure.com`) and `DEFAULT_ARM_API_VERSION`.                                                                                                                                                                                                 |
| `environment`                | No                                                | `portalEnv` (pricing; `"mooncake"` selects RMB) and `isEmulator`.                                                                                                                                                                                                                                                              |
| `featureFlags`               | No                                                | `enableSDKoperations` takes part in `transport.mode: "auto"` routing. Other flags are shared with other entries.                                                                                                                                                                                                               |
| `authType`                   | Only for `mode: "auto"`                           | `"AAD" \| "MasterKey" \| "ConnectionString" \| "ResourceToken" \| "EncryptedToken"`; Data Explorer's auth type.                                                                                                                                                                                                                |
| `transport`                  | Yes                                               | `{ mode: "arm" \| "dataPlane" \| "auto", httpClient?, dataPlane?, armTimeoutMs?, lro? }`. `httpClient` sends ARM requests (and authorizes them itself when `credentials` is omitted); `dataPlane` is the SDK adapter; `armTimeoutMs` defaults to 5000; `lro` tunes long-running polling (1 s start, 10 s cap, 10 min timeout). |
| `credentials`                | For ARM, unless `transport.httpClient` authorizes | `getArmAuthorizationHeader()` returns the full `Authorization` value. Called for every ARM request and poll; never cached.                                                                                                                                                                                                     |
| `strings`                    | No                                                | Partial English overrides (see [Styling and strings](#styling-and-strings)).                                                                                                                                                                                                                                                   |
| `telemetry`, `notifications` | No                                                | Sinks for events (never contain names, keys or tokens) and for progress / info / error messages.                                                                                                                                                                                                                               |

Transport per operation (every operation follows the same rule, `transport.mode` decides):

| Host                                                  | `transport.mode`                                           | Reads, create database, create graph, delete database, delete graph |
| ----------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| Azure portal                                          | `"arm"`                                                    | ARM (`gremlinDatabases` / `graphs`).                                |
| Data Explorer, Entra ID session                       | `"auto"` with `authType: "AAD"`, `enableSDKoperations` off | ARM.                                                                |
| Data Explorer, other auth or `enableSDKoperations` on | `"auto"`                                                   | Data plane through `transport.dataPlane` (a Cosmos client).         |
| Standalone, no ARM                                    | `"dataPlane"`                                              | Data plane through `transport.dataPlane`.                           |
| Fabric                                                | Not yet supported                                          | Backlog; there is no Fabric transport in this package today.        |

Build the data plane transport from the host's own Cosmos client (it already carries credentials, endpoint and plugins):

```ts
import { createDataPlaneTransport, type HostContext } from "@azure/cosmosdb-resource-components/gremlin";

const host: HostContext = {
  authType: "ConnectionString",
  readAccountSnapshot: async () => gremlinSnapshot, // an AccountSnapshot with apiKind "Gremlin"
  transport: {
    mode: "dataPlane",
    dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }),
  },
};
```

`credentialKind` (`"key" | "resourceToken" | "tokenProvider" | "aad"`) says how the client signs. Data-plane
creates and deletes are refused for `"aad"` (Entra ID tokens cannot perform management operations); delete forms then
report `unsupported`. Data-plane `createDatabase` must reject with `code === 409` when the database exists and deletes
with `code === 404` when it is missing; `createDataPlaneTransport` over a real client already does so.

## Playground

```bash
npm install
npm run dev
```

Open the printed localhost URL and the `#gremlin` tab. Source lives in `playground\gremlin\`:

| File             | Role                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GremlinApp.tsx` | The page: card and column pickers, workflow selector, mock controls (latency, read 403, write 403, "Fail the next graph write"), Explorer delete target, layout / theme options. |
| `Forms.tsx`      | Wires the hooks to the recommended and legacy forms, prefills them from the selected card.                                                                                       |
| `mockHost.ts`    | `createMockSession`: an in-memory Gremlin account behind a mock ARM `httpClient` and a mock `DataPlaneTransport`, with a request log, latency and failure switches.              |
| `fixtures.ts`    | Accounts, pre-created databases and graphs, and the cards and columns that drive the presets. Data comes from `manual-values.json`.                                              |

The mock host builds two shapes: **Portal** (`transport: { mode: "arm", httpClient }`) and **Data Explorer**
(`transport: { mode: "auto", httpClient, dataPlane }` with `authType` and `enableSDKoperations` set by the session).
Sessions: `E` (Entra ID, ARM), `E-CS` (connection string, SDK with account key, no ARM), `E-SDK` (`enableSDKoperations`,
SDK) and `E-SDK-RBAC` (data-plane RBAC, writes refused). The mock rejects ids longer than 255 characters and throughput
on serverless accounts, and accepts any partition key path; these are assumptions, not service behavior.

Try each form:

1. **New Database / New Graph / Delete Database / Delete Graph**: pick the workflow, or pick a card (`ND-*`, `NG-*`,
   `DD-*`, `DG-*`, `ER-*`) and a column; each column sets its own host, account and session.
2. **New Graph**: switch layout between recommended and legacy; choose a Data Explorer session to see the SDK path.
3. **Partial success**: tick "Fail the next graph write" and submit a new database plus graph; the form switches to "use
   existing" and the retry creates only the graph.
4. **Delete**: in the Portal host the pickers load the account; in Data Explorer pick the target database / graph. Use
   "Delete elsewhere" next to a resource to test the already-deleted (404) result.
5. **Errors**: use the read / write 403 switches (reload the form after changing the read switch).

`npm run playground:build` validates the browser bundle. The playground is excluded from the published package.

## Styling and strings

Components render with Fluent UI v9 (griffel) and accept class names, not style objects. Gremlin-specific provider keys
of `ResourceCreatorStyles`:

| Recommended                                                                                                                 | Legacy                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createGremlinDatabaseForm`, `createGraphForm`, `deleteGremlinDatabaseForm`, `deleteGraphForm`, `graphPartitionKeySetupRow` | `legacyCreateGremlinDatabaseForm`, `legacyCreateGraphForm`, `legacyDeleteGremlinDatabaseForm`, `legacyDeleteGraphForm`, `graphPartitionKeyField` |

`createGraphForm.fields` accepts `graphName`, `partitionKey` and the shared field entries; `legacyCreateGraphForm.fields`
accepts `graphId`, `partitionKey` and the shared legacy field entries. The New Database form reuses the shared
`databaseIdField` slots and the graph forms reuse the shared container-field entries. See
[../../docs/styling.md](../../docs/styling.md) for the shared slot model and precedence.

Strings: the English table is `en` (keys typed as `StringKey`), with "Database" and "Graph" wording. Override any subset
through `host.strings` (`StringOverrides = Partial<StringTable>`), for example your localized text:

```ts
const host: HostContext = {
  /* ... */ strings: { "addDatabase.provisionSharedThroughput": "Share throughput across graphs (localized)" },
};
```

Helpers: `createTranslator(overrides?)`, `mergeStrings(base, overrides?)`, `format`. The partition key's native
`title` (`GRAPH_PARTITION_KEY_TITLE`) and `pattern` are hard-coded English (Data Explorer parity); localize them with
`partitionKeyTitle` / `partitionKeyPattern`. Browsers that compile `pattern` with the `v` flag ignore the default
pattern, so there only the tooltip shows.

## Headless core

Everything below is React-free and exported from the same entry.

- **Service**: `createGremlinService(host): GremlinService`. Methods: `transport`, `getAccount`, `listDatabases({
  includeOffers?, signal? })`, `listContainers(databaseId)`, `getProvisionedThroughput`, `isFirstResourceCreated`,
  `createDatabase(input)`, `createGraph(input)`, `checkDeleteSupport()`, `deleteDatabase(input)`, `deleteContainer(input)`,
  `getDeleteFeedbackEligibility(target)`. `createGraph` over ARM: GET (database or graph), PUT database when new, PUT
  graph; a failure after the database PUT rejects with `partial.databaseCreated`. Over the data plane: refused for
  `"aad"`, a new database whose id is already listed fails with `AlreadyExists`, then `createIfNotExists` + `create`.
- **Transport routing**: `resolveTransport(host)` returns `"arm"` or `"dataPlane"` (`auto`: ARM only when
  `authType === "AAD"` and `enableSDKoperations` is off). `gremlinResourceKind` describes the ARM paths and account check.
- **Form model**: `GraphFormContext`, `GraphFormState`, `GraphFormAction`, `createInitialGraphFormState`,
  `graphFormReducer`, `getGraphFormView`, `validateGraphForm` (returns `GraphFormErrors` with `isValid`),
  `buildCreateGraphInput` (state to `CreateGraphInput`). Shared database form: `createInitialDatabaseFormState`,
  `validateDatabaseForm`, `buildCreateDatabaseInput`.
- **Inputs**: `CreateGraphInput` (`database: { id, isNew }`, `graphId`, `partitionKey`, `indexingPolicy`, `throughput?`,
  `hasSharedThroughput`), `CreateDatabaseInput`, `DeleteDatabaseInput`, `DeleteGraphInput`.
- **Request builders**: `buildArmCreateGraphBody`, `buildSdkCreateGraphBodies`, `buildArmCreateDatabaseBody`,
  `buildSdkCreateDatabaseBody`. The SDK graph body never carries `fullTextPolicy`.
- **ARM paths**: `gremlinDatabasesPath`, `gremlinDatabasePath`, `gremlinGraphsPath`, `gremlinGraphPath` (segment `graphs`).
  Also `ArmClient`, `createFetchHttpClient`, `DEFAULT_ARM_ENDPOINT`, `DEFAULT_ARM_API_VERSION`.
- **Account and partition key**: `isGremlinAccount`, `toGremlinAccountSnapshot`, `buildGraphPartitionKey`,
  `isReservedGraphPartitionKey`, `RESERVED_GRAPH_PARTITION_KEYS`, `GRAPH_PARTITION_KEY_PATTERN`,
  `GRAPH_PARTITION_KEY_TITLE`, `applyPartitionKeyInput`, `PARTITION_KEY_VERSION`, `QuickstartDefaults`.
- **Throughput and cost**: `ManualThroughput`, `AutoPilot`, `getThroughputRangeError`, `checkThroughputCap`,
  `computeCostEstimate`, `isServerlessAccount`, `hasThroughputCap`, `hasCapability`, `getDefaultAutoscaleThroughput`.
- **Errors**: `ResourceOperationError` (with `code: ResourceErrorCode` and `partial?: PartialCreateResult`),
  `isResourceOperationError`, `getErrorMessage`.
- **Host types**: `HostContext`, `AccountSnapshot`, `AccountCoordinates`, `TransportOptions`, `DataPlaneTransport`,
  `CredentialProvider`, `ArmHttpClient`, `CreatedEvent`, `DeletedEvent`, `TelemetrySink`, `NotificationSink`.

```ts
import {
  buildCreateGraphInput,
  createGremlinService,
  createInitialGraphFormState,
  validateGraphForm,
} from "@azure/cosmosdb-resource-components/gremlin";

const service = createGremlinService(host);
const account = await service.getAccount();
const databases = await service.listDatabases({ includeOffers: true });
const context = { account, databases };
const state = { ...createInitialGraphFormState(context), graphId: "Persons", partitionKey: "/name" };
if (validateGraphForm(state, context).isValid) {
  const event = await service.createGraph(buildCreateGraphInput(state, context));
}
```

## Troubleshooting

| Symptom                                                                            | Cause (from the code) and fix                                                                                                                                                                 |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NotGremlinAccount`                                                                | The account lacks `EnableGremlin`, or also has `EnableCassandra` or `EnableTable`. Use the entry that matches the account.                                                                    |
| `ArmNotConfigured`                                                                 | An ARM call was needed without `account` coordinates or an ARM credential. Provide `account` and `credentials.getArmAuthorizationHeader`, or a `transport.httpClient` that authorizes itself. |
| `DataPlaneNotConfigured`                                                           | The data plane was selected (`mode: "dataPlane"`, or `"auto"` without `authType: "AAD"` or with `enableSDKoperations`) but `transport.dataPlane` is missing.                                  |
| `UnsupportedAuthForManagement`, or the delete form's `unsupported` is set          | `credentialKind: "aad"`: Entra ID data-plane tokens cannot create or delete. Use ARM (`authType: "AAD"` without `enableSDKoperations`) or a key / resource-token client.                      |
| `AlreadyExists`                                                                    | The database or graph id exists (ARM GET found it, the data-plane list contains it, or the SDK returned 409). With Quick start, `SampleDB` / `Persons` are never renamed.                     |
| Graph create fails after the database was created                                  | The error carries `partial.databaseCreated`. The form switches to "use existing" and a retry only creates the graph; `getGraphSubmitErrorMessage` explains it.                                |
| Partition key `/id` or `/label` is refused                                         | Reserved (`validation.graphPartitionKeyReserved`), compared after trimming and ignoring case. `/id/x` is allowed.                                                                             |
| Partition key tooltip says "May not use composite partition key", no pattern error | Kept Data Explorer parity: browsers using the `v` flag ignore the default `pattern`. Override with `partitionKeyPattern` / `partitionKeyTitle`.                                               |
| Form keeps reloading or resets                                                     | `host` changes identity each render. Keep it stable with `useMemo` (hooks key the service on the host object).                                                                                |
| Throughput field missing                                                           | Serverless account, or an existing shared-throughput database without "dedicated throughput" checked (`view.showThroughput`).                                                                 |
| Throughput cap error                                                               | The account has a `totalThroughputLimit` and the request would exceed it (`throughput.capExceededError`); shown even before a submit attempt.                                                 |
| Shared throughput field absent on New Database                                     | The hook was not opted in (`sharedThroughput: true`), the account is serverless, or you use `LegacyCreateGremlinDatabaseForm` (id only).                                                      |
| ARM request times out                                                              | Default per-request timeout is 5000 ms; raise `transport.armTimeoutMs`. Long-running operations poll up to `transport.lro.timeoutMs` (default 10 minutes, `OperationTimedOut`).               |
| Account facts missing without ARM                                                  | Supply `accountSnapshot` or `readAccountSnapshot` (an `AccountSnapshot` with `apiKind: "Gremlin"`).                                                                                           |
