# Azure Cosmos DB for Table (`/tables`)

## Overview

The Table module gives a host application "New Table" and "Delete Table" experiences for Azure Cosmos DB for Table
accounts. It covers tables only: there is no New Database and no Delete Database, because every table lives in the
fixed database `TablesDB` (`TABLES_DATABASE_ID`). Asking the service for a database operation rejects with
`ResourceOperationError` code `UnsupportedOperation`.

Import path:

```ts
import { CreateTablesTableForm, useCreateTablesTable } from "@azure/cosmosdb-resource-components/tables";
```

React and `@fluentui/react-components` (Fluent UI v9) are peer dependencies and must come from the host. The package
never imports `@azure/cosmos`.

Layers exported from the one entry:

| Layer                      | What you get                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Headless core              | Host contract types, the table form model (`tableFormReducer`, `validateTableForm`, ...), request builders, `createTablesService`, ARM client, strings. No React. |
| Hooks                      | `useCreateTablesTable`, `useDeleteTablesTable` and message helpers.                                                                                               |
| Fluent UI v9 UI            | `CreateTablesTableForm`, `DeleteTablesTableForm`, legacy (Data Explorer parity) forms, reusable fields, `FormFrame`, `ResourceCreatorStylesProvider`.             |
| `createDataPlaneTransport` | Adapts a host-owned Cosmos DB client (structurally typed as `CosmosClientLike`) to the package's `DataPlaneTransport`.                                            |

Supported operations:

- Create table (ARM `PUT .../tables/{id}`, or data plane `createIfNotExists(TablesDB)` + `containers.create`).
- Delete table (ARM or data plane).
- Reads: account facts, `TablesDB` state (exists, shared throughput), table list with optional throughput, the
  throughput-cap total, the duplicate check and the delete-feedback rule.
- Quick start: a pre-filled `SampleTable` with a step-by-step guide (an option of the create hook, not a separate
  component).

Tables specifics:

- Accounts must have the `EnableTable` capability. Cassandra, Gremlin and Mongo capabilities win over Table (Data
  Explorer's `apiType()` order). Other accounts fail with `NotTablesAccount`.
- Every table is treated as unsharded: manual and autoscale throughput are capped at 10,000 RU/s
  (`TABLES_MAX_THROUGHPUT`).
- The partition key is forced to `/'$pk'` (Hash, version 2) on the data-plane create. ARM sends only the table id and
  the throughput options. The free-tier indexing choice is sent on the data plane only; ARM ignores it.
- There is no proxy. Creates and deletes go to ARM or to the host's Cosmos DB client.
- Type and component names carry a `Tables` prefix (`CreateTablesTableForm`, `useCreateTablesTable`) because `/cassandra`
  owns `CreateTableForm` and `useCreateTable`.

## Quick start

The host provides a `HostContext`, creates the controller with a hook, and renders a form. Keep the `host` object
referentially stable (for example with `useMemo`): the hook creates one service per host object and reloads when it
changes.

Portal-style host (ARM only):

```tsx
import * as React from "react";
import {
  CreateTablesTableForm,
  useCreateTablesTable,
  type HostContext,
} from "@azure/cosmosdb-resource-components/tables";

const useHost = (getToken: () => Promise<string>): HostContext =>
  React.useMemo(
    () => ({
      account: { subscriptionId: "<sub>", resourceGroup: "<rg>", accountName: "<account>" },
      credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
      transport: { mode: "arm" },
    }),
    [getToken],
  );

export const NewTable = ({ getToken, onClose }: { getToken: () => Promise<string>; onClose(): void }) => {
  const host = useHost(getToken);
  const controller = useCreateTablesTable(host, { onCreated: () => onClose() });
  return <CreateTablesTableForm controller={controller} onCancel={onClose} autoFocus />;
};
```

Data Explorer-style host (reads over the host's Cosmos DB client, writes ARM or SDK):

```tsx
import { createDataPlaneTransport, type HostContext } from "@azure/cosmosdb-resource-components/tables";

const host: HostContext = {
  account: { subscriptionId: "<sub>", resourceGroup: "<rg>", accountName: "<account>" },
  accountSnapshot, // an AccountSnapshot with apiKind "Tables" that the host already holds
  authType: "AAD",
  featureFlags: { enableSDKoperations: false },
  credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
  transport: {
    mode: "auto",
    reads: "dataPlane",
    dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }),
  },
};
```

Delete a table (with the table known, as Data Explorer does):

```tsx
import { DeleteTablesTableForm, useDeleteTablesTable } from "@azure/cosmosdb-resource-components/tables";

const controller = useDeleteTablesTable(host, { tableId: "orders", onDeleted: (event) => refreshTree(event) });
return <DeleteTablesTableForm controller={controller} onCancel={close} />;
```

## Components

Every form takes a `controller` from its hook. The hook owns loading, state, validation and submission; the form only
renders. All `styles` props are class names per slot; see [Styling and strings](#styling-and-strings).

### CreateTablesTableForm

The "Recommended setup" New Table form: the **Table name**, a setup card with the **Throughput** summary row (capped at
10,000 RU/s; with a shared `TablesDB` it holds _Provision dedicated throughput_), the free-tier indexing choice under
**Additional table settings** when it applies, and a Cancel / Review + create footer. It also shows the Quick start tour
when the controller was created with `isQuickstart: true`.

| Prop         | Type                          | Required | Why it is needed                                                                                                                                                 |
| ------------ | ----------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller` | `CreateTablesTableController` | Yes      | Supplies loaded context, form state, validation errors, submit and the translator; the form renders nothing without it.                                          |
| `onCancel`   | `() => void`                  | No       | A Cancel button is shown only when this is supplied; the host uses it to close the Portal pane or Data Explorer's panel.                                         |
| `autoFocus`  | `boolean`                     | No       | Focuses the table name once the form is ready (the hosts that open a side panel want focus inside it).                                                           |
| `styles`     | `CreateTablesTableFormStyles` | No       | Class names per slot (`root`, `body`, `messageBar`, `spinner`, `footer`, `status`); `fields.tableName`, `fields.throughput`, `fields.indexing` style the fields. |

```tsx
import { CreateTablesTableForm, useCreateTablesTable } from "@azure/cosmosdb-resource-components/tables";

const controller = useCreateTablesTable(host, { onCreated: (event) => console.log(event.containerId) });
return <CreateTablesTableForm controller={controller} onCancel={close} autoFocus styles={{ root: classes.form }} />;
```

### DeleteTablesTableForm

The "Recommended setup" Delete Table form. With `tableId` passed to `useDeleteTablesTable` it shows the table id with
Copy, a type-to-confirm input and optional feedback. Without `tableId` a table picker is shown first. There is never a
database picker.

| Prop         | Type                          | Required | Why it is needed                                                                            |
| ------------ | ----------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `controller` | `DeleteTablesTableController` | Yes      | Supplies the table picker, confirmation, feedback, `canSubmit` and `submit`.                |
| `onCancel`   | `() => void`                  | No       | A Cancel button is shown only when this is supplied.                                        |
| `styles`     | `DeleteFormStyles`            | No       | Class names per slot; `containerPicker` is the table picker (shown only without `tableId`). |

```tsx
import { DeleteTablesTableForm, useDeleteTablesTable } from "@azure/cosmosdb-resource-components/tables";

const controller = useDeleteTablesTable(host); // no tableId: the form starts with a table picker
return <DeleteTablesTableForm controller={controller} onCancel={close} />;
```

### LegacyCreateTablesTableForm

Classic Data Explorer parity New Table form: table id, free-tier indexing, dedicated throughput and the throughput
field (capped at 10,000 RU/s), error and free-tier banners, and an OK / Cancel footer. Same hook, validation and request
as `CreateTablesTableForm`. There is no database, partition key or Advanced section.

| Prop         | Type                                | Required | Why it is needed                                                                                                               |
| ------------ | ----------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `controller` | `CreateTablesTableController`       | Yes      | Supplies state, validation and submit (same controller as the default form).                                                   |
| `onCancel`   | `() => void`                        | No       | A Cancel button is shown only when this is supplied.                                                                           |
| `autoFocus`  | `boolean`                           | No       | Focuses the table id once the form is ready.                                                                                   |
| `styles`     | `LegacyCreateTablesTableFormStyles` | No       | Class names per slot; `fields.tableId`, `fields.indexing`, `fields.dedicatedThroughput`, `fields.throughput` style the fields. |

```tsx
import { LegacyCreateTablesTableForm, useCreateTablesTable } from "@azure/cosmosdb-resource-components/tables";

const controller = useCreateTablesTable(host);
return <LegacyCreateTablesTableForm controller={controller} onCancel={close} autoFocus />;
```

### LegacyDeleteTablesTableForm

Classic Data Explorer parity Delete Table form: read-only id with Copy, type-to-confirm, feedback and OK when
`tableId` is passed to the hook; a table picker first otherwise.

| Prop         | Type                          | Required | Why it is needed                                                                            |
| ------------ | ----------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `controller` | `DeleteTablesTableController` | Yes      | Supplies the picker, confirmation, feedback and `submit`.                                   |
| `onCancel`   | `() => void`                  | No       | A Cancel button is shown only when this is supplied.                                        |
| `styles`     | `LegacyDeleteFormStyles`      | No       | Class names per slot; `containerPicker` is the table picker (shown only without `tableId`). |

```tsx
import { LegacyDeleteTablesTableForm, useDeleteTablesTable } from "@azure/cosmosdb-resource-components/tables";

const controller = useDeleteTablesTable(host, { tableId });
return <LegacyDeleteTablesTableForm controller={controller} onCancel={close} />;
```

### Quick start

There is no separate quick start component. Pass `isQuickstart: true` to `useCreateTablesTable`: the controller
pre-fills `SampleTable` (`QuickstartDefaults.tableId`) with autoscale throughput up to 1,000 RU/s, opts into dedicated
throughput when `TablesDB` is shared, and `CreateTablesTableForm` shows a three-step guide (name, throughput, create;
the throughput step is skipped when the form has no throughput row, for example serverless). Every value stays editable.
`LegacyCreateTablesTableForm` does not render the tour. An existing `SampleTable` is not renamed: the create reports
`AlreadyExists`.

```tsx
const controller = useCreateTablesTable(host, { isQuickstart: true });
return <CreateTablesTableForm controller={controller} onCancel={close} />;
```

### Fields and form chrome

For hosts composing their own form (the table wording comes from the controller's translator `t`). Each field also
accepts an optional `styles`. Aliases in parentheses are the underlying shared names.

| Component                                                     | Key props                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NameField`                                                   | `id`, `label`, `value`, `onChange` (required); `info`, `required`, `placeholder`, `error`, `warning`, `helper`, `autoFocus`, `nativeRequired`, `dataTest`, `inputRef`.                                                                                                                                                                                                                                                                                                 |
| `ThroughputSetupRow`                                          | `t`, `mode`, `value`, `editing`, `onEditingChange`, `showErrors`, `requiresCostAcknowledgement`, `isCostAcknowledged`, `onModeChange`, `onValueChange`, `onCostAcknowledgedChange` (required); `costEstimate`, `rangeError`, `blockingError`, `costAcknowledgementText`, `costAcknowledgementError`, `freeTierHint`, `shared` (`SharedThroughputOptions`: shared database), `maxRu` (use `TABLES_MAX_THROUGHPUT`), `showCostDisclaimer`, `showCapacityCalculatorLink`. |
| `FreeTierIndexingField`                                       | `t`, `enabled`, `onChange`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `LegacyTableIdField` / `TableIdField` (deprecated alias)      | `t`, `value`, `onChange`; `errorMessage`.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `LegacyDedicatedThroughputField` / `DedicatedThroughputField` | `t`, `checked`, `onChange`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `LegacyThroughputField` / `ThroughputField`                   | `t`, `resourceLabel`, `mode`, `value`, `isSharded` (pass `false` for tables), `requiresCostAcknowledgement`, `isCostAcknowledged`, `showFreeTierExceedThroughputTooltip`, `onModeChange`, `onValueChange`, `onCostAcknowledgedChange`; `costEstimate`, `costAcknowledgementText`, `errorMessage`.                                                                                                                                                                      |
| `LegacyConfirmIdField` / `ConfirmIdField`                     | `id`, `label`, `value`, `autoFocus`, `onChange`; `dataTest`.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `LegacyCopyableIdField` / `CopyableIdField`                   | `t`, `id`, `label`, `value`.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DeleteFeedbackField`                                         | `id`, `title`, `reason`, `value`, `onChange`; `aside`, `maxLength`, `characterCount`, `limitReached`.                                                                                                                                                                                                                                                                                                                                                                  |
| `ResourcePickerField`                                         | `id`, `label`, `placeholder`, `emptyText`, `loadingText`, `picker` (`PickerState`), `disabled`, `onSelect`; `value`.                                                                                                                                                                                                                                                                                                                                                   |
| `FormFrame`                                                   | `t`, `noValidate`, `submitDisabled`, `isExecuting`, `onSubmit` (required); `testId`, `onCancel`, `submitLabel`, `executingLabel`, `footerLayout`, `children`.                                                                                                                                                                                                                                                                                                          |

Prop types are in `api-extractor/reports/cosmosdb-resource-components-tables.api.md`.

### ResourceCreatorStylesProvider

Supplies class names to every package component below it, so the host styles the forms once. `useResourceCreatorStyles`
reads the current value.

| Prop       | Type                    | Required | Why it is needed                                                                                         |
| ---------- | ----------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `styles`   | `ResourceCreatorStyles` | Yes      | The class names, keyed by component (for Tables: `createTablesTableForm`, `deleteTablesTableForm`, ...). |
| `children` | `React.ReactNode`       | No       | The subtree whose package components receive the styles.                                                 |

```tsx
import { ResourceCreatorStylesProvider } from "@azure/cosmosdb-resource-components/tables";

<ResourceCreatorStylesProvider styles={{ createTablesTableForm: { root: classes.form } }}>
  <CreateTablesTableForm controller={controller} />
</ResourceCreatorStylesProvider>;
```

## Hooks

Both hooks take the `HostContext` and return a controller. Pass the same, referentially stable `host` on every render.

### useCreateTablesTable

```ts
useCreateTablesTable(host: HostContext, options?: UseCreateTablesTableOptions): CreateTablesTableController
```

Options:

| Option         | Type                            | Purpose                                                                                 |
| -------------- | ------------------------------- | --------------------------------------------------------------------------------------- |
| `isQuickstart` | `boolean`                       | Pre-fill `SampleTable` with autoscale up to 1,000 RU/s; the default form adds the tour. |
| `onCreated`    | `(event: CreatedEvent) => void` | Called after a successful create; typically refresh the tree and close the panel.       |

On mount it reads the account, `TablesDB` state and tables (with offers when the account has a throughput cap), then
initialises the form. Returned controller:

| Member                    | Type                                                 | Meaning                                                                          |
| ------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| `status`                  | `"loading" \| "ready" \| "error"` (`LoadStatus`)     | Load state. `context`, `state`, `view` and `errors` exist once `ready`.          |
| `loadError`, `reload()`   | `ResourceOperationError`, function                   | The load failure and a retry.                                                    |
| `t`                       | `Translate`                                          | Translator (English plus `host.strings`).                                        |
| `context`                 | `TableFormContext`                                   | Account, `TablesDB` state, tables, provisioned throughput.                       |
| `isFirstResourceCreated`  | `boolean \| undefined`                               | Only computed for free-tier accounts.                                            |
| `state`, `view`, `errors` | `TableFormState`, `TableFormView`, `TableFormErrors` | Form values, derived visibility and validation.                                  |
| `dispatch(action)`        | `(TableFormAction) => void`                          | Edits the form; also clears the last submit error.                               |
| `submitAttempted`         | `boolean`                                            | True after the first submit; show field errors from then on.                     |
| `isExecuting`             | `boolean`                                            | A create is running.                                                             |
| `submitError`             | `ResourceOperationError \| undefined`                | The last submit failure.                                                         |
| `submit()`                | `() => Promise<CreatedEvent \| undefined>`           | Validates and creates; resolves `undefined` when validation or the create fails. |

Helpers for a host-owned banner: `getTableFormErrorMessage(controller)` (load or submit failure, else the first
validation error after a submit attempt), `getTableSubmitErrorMessage(controller)` and
`getTableThroughputErrorMessage(controller)`.

```tsx
const controller = useCreateTablesTable(host, { onCreated: close });
const banner = getTableFormErrorMessage(controller);
// custom UI:
controller.dispatch({ type: "setTableId", value: "orders" });
const event = await controller.submit(); // CreatedEvent | undefined
```

### useDeleteTablesTable

```ts
useDeleteTablesTable(host: HostContext, options?: UseDeleteTablesTableOptions): DeleteTablesTableController
```

Options:

| Option      | Type                            | Purpose                                                                                                       |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `tableId`   | `string`                        | The table to delete. When set no picker is shown (Data Explorer); otherwise a table picker lists every table. |
| `onDeleted` | `(event: DeletedEvent) => void` | Called after a successful delete, including "already deleted" (404).                                          |

The controller (`DeleteContainerControllerOf<Translate>`, `kind: "container"`) exposes `text` (`DeleteFormText`),
`unsupported` (set when this host can never delete, for example no ARM and no data plane), `containerPicker`
(`PickerState`: `visible`, `status`, `options`, `reload`), `containerId`, `selectContainer(id)`, `targetId`,
`confirm` (`text`, `setText`, `error`), `feedback` (`visible`, `text`, `setText`, `maxLength`), `submitAttempted`,
`isExecuting`, `submitError`, `canSubmit` and `submit(): Promise<DeletedEvent | undefined>`. The database is always
`TablesDB`. Also exported: `confirmationMatches(typed, id)` (trims both sides) and `getDeleteFormErrorMessage`.

```tsx
const controller = useDeleteTablesTable(host, { tableId, onDeleted: (e) => console.log(e.alreadyDeleted) });
controller.confirm.setText(tableId);
if (controller.canSubmit) await controller.submit();
```

## Host integration

`HostContext` (tables) extends the shared `HostContextBase` with `transport: TablesTransportOptions`, `tablesDb` and
`strings`. The shared contract is in [../../docs/hosts.md](../../docs/hosts.md).

| Field                        | Type                             | Use                                                                                                                                                                                              |
| ---------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account`                    | `AccountCoordinates`             | `subscriptionId`, `resourceGroup`, `accountName`. Required for every ARM call; without it ARM operations fail with `ArmNotConfigured`.                                                           |
| `accountSnapshot`            | `AccountSnapshot`                | Account facts (`apiKind` must be `"Tables"`, capabilities, free tier, throughput limit, regions). Supplied by hosts that already hold the account; otherwise read.                               |
| `readAccountSnapshot`        | `() => Promise<AccountSnapshot>` | For hosts with no ARM access (for example key sessions). Called at most once until it succeeds; ignored when `accountSnapshot` is set. Without both, the package does an ARM GET on the account. |
| `arm`                        | `{ endpoint?, apiVersion? }`     | Defaults: `DEFAULT_ARM_ENDPOINT`, `DEFAULT_ARM_API_VERSION`.                                                                                                                                     |
| `environment`                | `{ portalEnv?, isEmulator? }`    | `portalEnv` selects pricing (`"mooncake"` is RMB).                                                                                                                                               |
| `featureFlags`               | partial flags                    | `enableSDKoperations` matters for `mode: "auto"` routing.                                                                                                                                        |
| `authType`                   | `HostAuthType`                   | `"AAD"`, `"MasterKey"`, `"ConnectionString"`, `"ResourceToken"`, `"EncryptedToken"`. Used only by `mode: "auto"`.                                                                                |
| `transport`                  | `TablesTransportOptions`         | `mode` (`"arm" \| "dataPlane" \| "auto"`) for writes; `reads` (`"arm" \| "dataPlane"`) for reads; `httpClient`, `dataPlane`, `armTimeoutMs` (default 5000), `lro`.                               |
| `credentials`                | `CredentialProvider`             | `getArmAuthorizationHeader()` returns the full `Authorization` value for each ARM request. Optional when `transport.httpClient` authorizes requests itself.                                      |
| `tablesDb`                   | `TablesDbHints`                  | `readOffer(signal?)` resolves the `TablesDB` shared offer for ARM readers (see below).                                                                                                           |
| `strings`                    | `StringOverrides`                | English overrides.                                                                                                                                                                               |
| `telemetry`, `notifications` | sinks                            | Optional telemetry (never carries names, keys or tokens) and progress/info/error notifications.                                                                                                  |

Transport per operation:

| Operation                                                                                                                                                       | Portal (ARM)       | Data Explorer / standalone                                                                                               | Fabric  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------- |
| Writes (create table, delete table) follow `transport.mode`                                                                                                     | `mode: "arm"`: ARM | `mode: "auto"`: ARM when `authType === "AAD"` and `enableSDKoperations` is off, else the data plane (host Cosmos client) | Backlog |
| Reads (table list, `TablesDB` offer, throughput-cap total, duplicate check, delete-feedback rule) follow `transport.reads`, or the write transport when omitted | ARM (omit `reads`) | `reads: "dataPlane"`: always the host's Cosmos DB client, even when writes go to ARM                                     | Backlog |

Fabric is on the backlog: there is no Fabric-specific contract yet; a Fabric host would use the same context and pick
`arm` or `dataPlane`.

Details that affect implementation:

- ARM create does a duplicate check through the read transport, then `PUT`. A duplicate fails with `AlreadyExists`.
  The data plane create has no existence check; a 409 maps to `AlreadyExists`.
- ARM has no `TablesDB` resource, so an ARM reader cannot see a shared `TablesDB` offer unless the host supplies
  `tablesDb.readOffer`; without it `TablesDB` is treated as not shared (`TablesDbState.isSharedKnown` is `false`) and the
  dedicated-throughput option is not offered.
- Data plane writes with a `credentialKind` of `"aad"` are attempted for Tables and the service's answer is shown (the
  other entries refuse them up front). `DataPlaneTransport.credentialKind` is `"key" | "resourceToken" | "tokenProvider" | "aad"`.
- `createDataPlaneTransport({ client, credentialKind })` wraps a host-owned client; it tags the package's requests with
  a header, returns `[]` for offer reads on serverless accounts and never imports the SDK. `CosmosClientLike` describes
  the subset of an `@azure/cosmos` 4.x client it calls.

## Playground

A mock UI runs the Tables forms with no Azure access and no credentials. From the repository root:

```sh
npm install
npm run dev
```

Open the Vite URL and select the `#tables` view. Files are under `playground/tables/`:

| File            | Role                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `TablesApp.tsx` | The page: preset, host, session, account and mock-behavior controls, an expectations panel and the mock inspector.                         |
| `Forms.tsx`     | `CreateTablePreview` / `DeleteTablePreview`: the hooks wired to the default or legacy forms.                                               |
| `mockHost.ts`   | `createMockSession`: an in-memory account behind a real `HostContext` (ARM `httpClient` and a `DataPlaneTransport` intercepted in memory). |
| `fixtures.ts`   | Account fixtures T1-T7, preset manual cases, and the initial form state per preset.                                                        |

What the mock does: it keeps ARM `.../tables` and the data plane's `TablesDB` in sync, creates `TablesDB` on the first
table, treats ARM `PUT` as create-or-update, records every request in an inspector, and can inject latency, read 403,
write 403 and "key-based metadata writes disabled".

Try each form:

- **New Table.** Choose Workflow "New Table", pick a preset (for example 1, first table on a new account; 3, existing
  non-shared `TablesDB`; 4, shared `TablesDB`; 5, throughput 10,100; 6S, serverless; 6C, throughput limit exceeded; 14,
  duplicate table) and read the "Expected" line. Use "Reload form data" to re-run the load.
- **Delete Table.** Choose Workflow "Delete Table" (presets 16 and 16F). On the Portal host a table picker appears; on
  the Data Explorer host choose the target table, which is passed as `tableId`. Presets pre-type the confirmation.
  Preset 16F deletes the last table of a non-shared `TablesDB`, which shows the feedback box.
- **Hosts.** "Portal (ARM only)" has a toggle for the `tablesDb.readOffer` hook (preset 4P). "Data Explorer" sets
  `reads: "dataPlane"` and offers sessions E (Entra ID, ARM writes), E-CS (connection string, synthetic account without ARM
  coordinates), E-SDK (`enableSDKoperations`) and E-SDK-RBAC (Entra token attempted on the data plane).
- **Layout.** The layout controls switch between the default and legacy forms, the theme and the panel width.
- **Reset case** creates a fresh in-memory session; "Delete elsewhere" removes a table without a request.

Edit package source and save to preview changes.

## Styling and strings

Styling is shared by every entry: see [../../docs/styling.md](../../docs/styling.md) for how to author class names
(`makeStyles` from the host's `@fluentui/react-components`), precedence and slots.

Tables-specific parts:

- `ResourceCreatorStyles` keys: `createTablesTableForm`, `deleteTablesTableForm`, `legacyCreateTablesTableForm`,
  `legacyDeleteTablesTableForm`. The table forms also reuse the shared container entries (`containerIdField`,
  `indexingField`, `throughputField`, ...).
- Form `fields` slots: `CreateTablesTableForm` -> `tableName`, `throughput`, `indexing`; `LegacyCreateTablesTableForm` ->
  `tableId`, `indexing`, `dedicatedThroughput`, `throughput`. Delete forms take `DeleteFormStyles` /
  `LegacyDeleteFormStyles`.
- Precedence, lowest first: package defaults, the provider's component entry, the provider's form `fields` entry, then
  the `styles` prop.
- Strings are English and Table-worded ("Table name", "TablesDB"). Override them with `host.strings`
  (`StringOverrides`); `createTranslator(overrides)` builds the same `Translate` function the hooks use, and `en`,
  `format` and `mergeStrings` are exported. Keys are typed as `StringKey`.
- Some console and telemetry texts still say "container" (event name `CreateContainer`, `DeleteContainer`).

## Headless core

Everything here is React-free and importable from the same entry.

- **Constants.** `TABLES_DATABASE_ID` (`"TablesDB"`), `TABLES_PARTITION_KEY_PATH` (`/'$pk'`), `TABLES_MAX_THROUGHPUT`,
  `createTablesPartitionKey()`, `QuickstartDefaults`, plus shared `ManualThroughput`, `AutoPilot`, `FreeTierLimits`,
  `CapabilityNames`, `Links`.
- **Account.** `isTablesAccount(armAccount)`, `toTablesAccountSnapshot(armAccount)` (throws `NotTablesAccount`),
  `hasCapability`, `hasThroughputCap`, `isServerlessAccount`, `getDefaultAutoscaleThroughput`.
- **Form model.** `createInitialTableFormState(context)`, `tableFormReducer(state, action)`, `getTableFormView(state,
  context)`, `validateTableForm(state, context)`, `buildCreateTableInput(state, context)`; types `TableFormContext`,
  `TableFormState`, `TableFormAction`, `TableFormView`, `TableFormErrors`, `TablesDbState`. Inputs: `CreateTableInput`
  (`tableId`, `indexingPolicy`, `throughput`, `hasSharedThroughput`) and `DeleteTableInput`.
- **Request builders.** `buildArmCreateTableBody(input)` (only the table id and throughput `options`) and
  `buildSdkCreateTableBodies(input)` (`{ databaseBody, containerBody }`, with the forced partition key; never a
  `fullTextPolicy`). ARM paths: `tablesPath(account)`, `tablePath(account, tableId)`.
- **Service.** `createTablesService(host): TablesService` with `readTransport`, `readTables({ includeTableOffers, signal })`
  (returns `TablesSnapshot`: `tablesDb` and `tables`), `createTable(input, signal?)`, `deleteContainer(...)` (always in
  `TablesDB`), plus the shared `getAccount`, `listDatabases`, `listContainers`, `getProvisionedThroughput`,
  `checkDeleteSupport`. `createDatabase` and `deleteDatabase` reject with `UnsupportedOperation`. `resolveTransport(host)`
  returns the write transport.
- **ARM.** `ArmClient`, `createFetchHttpClient`, `parseRetryAfter`, `DEFAULT_ARM_API_VERSION`, `DEFAULT_ARM_ENDPOINT`.
- **Pricing and throughput.** `computeCostEstimate`, `checkThroughputCap`, `getThroughputRangeError`, `sumOfferThroughput`,
  `getCostAcknowledgementText`, `getThroughputCapErrorText`, `getUpsellMessage`.
- **Errors.** `ResourceOperationError` (`code`, `status`, `serviceCode`, `partial`, `validationErrors`),
  `isResourceOperationError`, `getErrorMessage`. Codes (`ResourceErrorCode`) include `AlreadyExists`,
  `UnsupportedAuthForManagement`, `ArmNotConfigured`, `DataPlaneNotConfigured`, `NotTablesAccount`,
  `UnsupportedOperation`, `ArmRequestFailed`, `OperationFailed`, `OperationStatusUnavailable`, `OperationTimedOut`,
  `DataPlaneRequestFailed`, `Validation`, `Aborted`.

```ts
import {
  buildCreateTableInput,
  createInitialTableFormState,
  createTablesService,
  validateTableForm,
} from "@azure/cosmosdb-resource-components/tables";

const service = createTablesService(host);
const account = await service.getAccount();
const { tablesDb, tables } = await service.readTables({ includeTableOffers: false });
const context = { account, tablesDb, tables };
const state = { ...createInitialTableFormState(context), tableId: "orders" };
if (validateTableForm(state, context).isValid) {
  await service.createTable(buildCreateTableInput(state, context));
}
```

## Troubleshooting

| Symptom                                                                                           | Cause (from code)                                                                                                                                 |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NotTablesAccount`                                                                                | The account lacks `EnableTable`, or has a Cassandra, Gremlin or Mongo capability (those win). Pass an `accountSnapshot` with `apiKind: "Tables"`. |
| `ArmNotConfigured`                                                                                | An ARM call was needed but `host.account` is missing, or neither `credentials.getArmAuthorizationHeader` nor `transport.httpClient` is set.       |
| `DataPlaneNotConfigured`                                                                          | The data plane was needed (`mode: "dataPlane"`, `auto` resolving to data plane, or `reads: "dataPlane"`) but `transport.dataPlane` is missing.    |
| Wrong transport used for writes                                                                   | With `mode: "auto"`, ARM is chosen only when `authType === "AAD"` and `featureFlags.enableSDKoperations` is off; otherwise the data plane.        |
| Dedicated-throughput option never appears in the Portal although `TablesDB` has shared throughput | ARM cannot see the `TablesDB` offer. Supply `host.tablesDb.readOffer`.                                                                            |
| `AlreadyExists` on create                                                                         | ARM: the duplicate check found the table. Data plane: the service returned 409.                                                                   |
| "...key-based metadata writes are disabled..." on create                                          | The service rejected a key-signed write with "is not allowed through Azure Cosmos DB endpoint"; sign in with Entra ID so writes use ARM.          |
| Throughput error "Unsharded collections support up to 10,000 RUs"                                 | Tables are capped at 10,000 RU/s at create (`TABLES_MAX_THROUGHPUT`).                                                                             |
| `UnsupportedOperation` on `createDatabase` / `deleteDatabase`                                     | Tables have no databases; everything lives in `TablesDB`.                                                                                         |
| Delete form submit does nothing and `controller.unsupported` is set                               | The host has neither a usable ARM configuration nor a data-plane transport for deletes.                                                           |
| Form shows a load error                                                                           | `status === "error"`; the account, database or table read failed (for example 403). Call `controller.reload()`.                                   |
| Form reloads or re-fetches on every render                                                        | `host` is not referentially stable; build it with `useMemo`.                                                                                      |
| Indexing "Off" has no effect                                                                      | The indexing policy is sent on the data plane only; ARM ignores it.                                                                               |
| Two copies of React or Fluent                                                                     | Both are peer dependencies; install the package from a tarball, not `npm link` (see `docs/hosts.md`).                                             |
