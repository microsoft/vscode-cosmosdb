# Cassandra (`@azure/cosmosdb-resource-components/cassandra`)

## Overview

The Cassandra module covers Azure Cosmos DB for Apache Cassandra **keyspaces** and **tables**:

| Operation                                    | Hook                | Form                                             |
| -------------------------------------------- | ------------------- | ------------------------------------------------ |
| New Keyspace                                 | `useCreateKeyspace` | `CreateKeyspaceForm`, `LegacyCreateKeyspaceForm` |
| Add Table (optionally creating the keyspace) | `useCreateTable`    | `CreateTableForm`, `LegacyCreateTableForm`       |
| Delete Keyspace                              | `useDeleteKeyspace` | `DeleteKeyspaceForm`, `LegacyDeleteKeyspaceForm` |
| Delete Table                                 | `useDeleteTable`    | `DeleteTableForm`, `LegacyDeleteTableForm`       |

Import path: `@azure/cosmosdb-resource-components/cassandra`. It exports four layers:

- **Headless core** (React-free): host contract types, form models and reducers, the CQL column-definition parser,
  request builders (ARM bodies and CQL), `createCassandraService`, strings. See [Headless core](#headless-core).
- **Hooks**: `useCreateKeyspace`, `useCreateTable`, `useDeleteKeyspace`, `useDeleteTable`. Each owns loading, state,
  validation and submission and returns a controller.
- **Fluent UI v9 UI**: forms and fields, styled through `styles` props or `ResourceCreatorStylesProvider`. Every
  form takes a controller from the matching hook.
- **`createDataPlaneTransport`**: wraps a host-owned Cosmos DB client (structurally typed, the package never imports
  `@azure/cosmos`) into the `DataPlaneTransport` used for keyspace create, deletes and reads on non-ARM sessions.

Cassandra specifics:

- The account must have the `EnableCassandra` capability and not `EnableTable`; any other account is refused with the
  error code `NotCassandraAccount` (`isCassandraAccount`, `toCassandraAccountSnapshot`).
- Keyspace and table ids follow Data Explorer's id rule (`isValidCosmosDbResourceId`). Ids that are valid but not a
  conventional unquoted CQL name (letter first, letters, digits and underscores, at most 255 characters) get a
  non-blocking warning, not an error.
- Add Table takes the **column definitions** as CQL text (everything after `CREATE TABLE ks.t`; default
  `(userid int, name text, email text, PRIMARY KEY (userid))`). On the ARM path the text is parsed with
  `parseCqlTableSchema`; on the proxy path it is sent as typed.
- Add Table has two transports: CQL through the host's `CassandraProxyTransport` when
  `host.transport.cassandraProxy` is set (Data Explorer), otherwise ARM with the parsed schema (Azure portal).
- The keyspace for a new table is created first (without throughput); if the table then fails, the error carries
  `partial.databaseCreated` and the form switches to "Use existing" with that keyspace so a retry only creates the table.
- Throughput is autoscale (max RU/s) or manual, on the table. A shared (keyspace-level) throughput keyspace hides the
  table throughput unless "dedicated throughput" is chosen. Serverless accounts have no throughput controls.

## Quick start

```tsx
import * as React from "react";
import { CreateTableForm, useCreateTable, type HostContext } from "@azure/cosmosdb-resource-components/cassandra";

// Azure portal host: ARM only. Keep `host` referentially stable (useMemo / module scope): the hook builds one
// service per host object.
const host: HostContext = {
  account: { subscriptionId: "<sub>", resourceGroup: "<rg>", accountName: "<account>" },
  credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
  transport: { mode: "arm" },
};

export const AddTable = ({ onClose }: { onClose(): void }): React.ReactElement => {
  const controller = useCreateTable(host, { onCreated: onClose });
  return <CreateTableForm controller={controller} onCancel={onClose} autoFocus />;
};
```

The form shows its own loading spinner and error banner. Wrap the tree in `FluentProvider` (Fluent UI v9) with your
theme. For Data Explorer, add `authType`, `featureFlags`, `transport.mode: "auto"`, `transport.dataPlane` and
`transport.cassandraProxy` (see [Host integration](#host-integration)).

## Components

Every form takes a `controller` from its hook. All components are exported from the package root of the entry.
`styles` props accept class names per slot (see [Styling and strings](#styling-and-strings)).

### CreateTableForm

"Add Table" in the "Recommended setup" design: keyspace (Create new / Use existing, with the CQL-name warning), a
setup card with the Throughput row and the Schema row, a Cancel / Review + create footer, and the Quick start tour when
the controller was created with `isQuickstart`.

| Prop         | Type                    | Required | Why it is needed                                                                                                                                                  |
| ------------ | ----------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller` | `CreateTableController` | Yes      | From `useCreateTable`; supplies state, validation, errors, `dispatch` and `submit`.                                                                               |
| `onCancel`   | `() => void`            | No       | Shows a Cancel button when supplied (close the Portal context pane or Data Explorer's side panel).                                                                |
| `autoFocus`  | `boolean`               | No       | Focuses the keyspace name once ready (Data Explorer's panel does).                                                                                                |
| `styles`     | `CreateTableFormStyles` | No       | Slot class names (`root`, `body`, `messageBar`, `spinner`, `footer`, `status`); `fields.{keyspace,throughput,schemaRow,tableId,schema}` go to the matching field. |

```tsx
import { CreateTableForm, useCreateTable } from "@azure/cosmosdb-resource-components/cassandra";

const controller = useCreateTable(host, { initialKeyspaceId: "ks1", onCreated: refreshTree });
<CreateTableForm controller={controller} onCancel={close} autoFocus />;
```

### LegacyCreateTableForm

Data Explorer parity panel: keyspace select, `CREATE TABLE ks.` + table id, column definitions, dedicated throughput,
throughput, error banner and OK / Cancel footer. Same hook, validation and request as `CreateTableForm`.

| Prop         | Type                          | Required | Why it is needed                                                                                            |
| ------------ | ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `controller` | `CreateTableController`       | Yes      | From `useCreateTable`.                                                                                      |
| `onCancel`   | `() => void`                  | No       | Shows a Cancel button when supplied.                                                                        |
| `autoFocus`  | `boolean`                     | No       | Focuses the new keyspace id once ready.                                                                     |
| `styles`     | `LegacyCreateTableFormStyles` | No       | Slot class names; `fields.{keyspaceSelect,tableId,schema,dedicatedThroughput,throughput}` go to the fields. |

```tsx
import { LegacyCreateTableForm, useCreateTable } from "@azure/cosmosdb-resource-components/cassandra";

const controller = useCreateTable(host, { onCreated });
<LegacyCreateTableForm controller={controller} onCancel={close} />;
```

### CreateKeyspaceForm

"New Keyspace": keyspace name (with CQL-name warning), error and free-tier banners, Cancel / Review + create footer.
Shows a shared-throughput field when the controller opted in.

| Prop               | Type                              | Required | Why it is needed                                                                                                                                                                                             |
| ------------------ | --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `controller`       | `CreateKeyspaceController`        | Yes      | From `useCreateKeyspace`; its `sharedThroughput` field state renders when the hook opted in.                                                                                                                 |
| `onCancel`         | `() => void`                      | No       | Shows a Cancel button when supplied.                                                                                                                                                                         |
| `autoFocus`        | `boolean`                         | No       | Focuses the name input once ready.                                                                                                                                                                           |
| `styles`           | `CreateDatabaseFormStyles`        | No       | Slot class names; `fields.databaseId` goes to the name field.                                                                                                                                                |
| `sharedThroughput` | `SharedDatabaseThroughputOptions` | No       | Host-owned shared throughput; overrides the controller's. Prefer `useCreateKeyspace({ sharedThroughput: true })`. The hook ignores this prop's value, so the host owns validation and submit gating with it. |

`SharedDatabaseThroughputOptions`: `value: ThroughputSetting | undefined`, `onChange`, and optional `disabled`,
`autoscaleAvailable` (default true), `errorMessage` (already translated), `minRu`, `maxRu`, `label`.

```tsx
import { CreateKeyspaceForm, useCreateKeyspace } from "@azure/cosmosdb-resource-components/cassandra";

const controller = useCreateKeyspace(host, { sharedThroughput: true, onCreated });
<CreateKeyspaceForm controller={controller} onCancel={close} />;
```

### LegacyCreateKeyspaceForm

Data Explorer parity "New Keyspace": "Keyspace id" only (no shared throughput), banners, OK / Cancel footer.

| Prop         | Type                             | Required | Why it is needed                                            |
| ------------ | -------------------------------- | -------- | ----------------------------------------------------------- |
| `controller` | `CreateKeyspaceController`       | Yes      | From `useCreateKeyspace`.                                   |
| `onCancel`   | `() => void`                     | No       | Shows a Cancel button when supplied.                        |
| `autoFocus`  | `boolean`                        | No       | Focuses the id input once ready.                            |
| `styles`     | `LegacyCreateDatabaseFormStyles` | No       | Slot class names; `fields.databaseId` goes to the id field. |

```tsx
import { LegacyCreateKeyspaceForm, useCreateKeyspace } from "@azure/cosmosdb-resource-components/cassandra";

<LegacyCreateKeyspaceForm controller={useCreateKeyspace(host, { onCreated })} onCancel={close} />;
```

### DeleteKeyspaceForm / LegacyDeleteKeyspaceForm

Type-to-confirm delete. With `keyspaceId` passed to `useDeleteKeyspace` the form shows the id with Copy and the
confirmation input; without it a keyspace picker is shown first. A feedback box appears when Data Explorer's rules say
so. If the host cannot delete (no ARM, or Entra ID data-plane credential), the controller's `unsupported` error is shown.

| Prop         | Type                                                  | Required | Why it is needed                                                                                       |
| ------------ | ----------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `controller` | `DeleteKeyspaceController`                            | Yes      | From `useDeleteKeyspace`.                                                                              |
| `onCancel`   | `() => void`                                          | No       | Shows a Cancel button when supplied.                                                                   |
| `styles`     | `DeleteFormStyles` (legacy: `LegacyDeleteFormStyles`) | No       | Slot class names; `fields.databasePicker` is the keyspace picker, other `fields.*` go to their fields. |

```tsx
import { DeleteKeyspaceForm, useDeleteKeyspace } from "@azure/cosmosdb-resource-components/cassandra";

const controller = useDeleteKeyspace(host, { keyspaceId: "ks1", onDeleted });
<DeleteKeyspaceForm controller={controller} onCancel={close} />;
```

### DeleteTableForm / LegacyDeleteTableForm

As above for a table. Pickers are shown only for ids not passed to `useDeleteTable`.

| Prop         | Type                                                  | Required | Why it is needed                                                                           |
| ------------ | ----------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| `controller` | `DeleteTableController`                               | Yes      | From `useDeleteTable`.                                                                     |
| `onCancel`   | `() => void`                                          | No       | Shows a Cancel button when supplied.                                                       |
| `styles`     | `DeleteFormStyles` (legacy: `LegacyDeleteFormStyles`) | No       | Slot class names; `databasePicker` / `containerPicker` are the keyspace and table pickers. |

```tsx
import { DeleteTableForm, useDeleteTable } from "@azure/cosmosdb-resource-components/cassandra";

const controller = useDeleteTable(host, { keyspaceId: "ks1", tableId: "t1", onDeleted });
<DeleteTableForm controller={controller} onCancel={close} />;
```

### Quick start

There is no separate component. Create the table controller with `isQuickstart: true`: the form pre-fills a sample
keyspace (`SampleKeyspace`, or the first free `SampleKeyspace_2`, `_3`, ...) and `SampleTable`, uses the quick-start
throughput default, and `CreateTableForm` shows a guided tour. If `initialKeyspaceId` is also set, only the table
is pre-filled. `LegacyCreateTableForm` does not render the tour.

```tsx
const controller = useCreateTable(host, { isQuickstart: true, onCreated });
<CreateTableForm controller={controller} onCancel={close} />;
```

### FormFrame

The form chrome (`<form>`, error handling slots, footer buttons) for hosts composing their own forms from the fields.

| Prop             | Type               | Required | Why it is needed                                                                                  |
| ---------------- | ------------------ | -------- | ------------------------------------------------------------------------------------------------- |
| `t`              | `CoreTranslate`    | Yes      | Button and spinner texts.                                                                         |
| `noValidate`     | `boolean`          | Yes      | `false` keeps native validation (the delete forms' `required` confirmation input).                |
| `submitDisabled` | `boolean`          | Yes      | Disables the submit button.                                                                       |
| `isExecuting`    | `boolean`          | Yes      | Shows the progress spinner while the submit runs.                                                 |
| `onSubmit`       | `() => void`       | Yes      | Called on submit.                                                                                 |
| `onCancel`       | `() => void`       | No       | Shows a Cancel button when supplied.                                                              |
| `testId`         | `string`           | No       | Stable E2E selector for the form root.                                                            |
| `submitLabel`    | `string`           | No       | Submit text (default "OK").                                                                       |
| `executingLabel` | `string`           | No       | Text next to the spinner, announced to screen readers.                                            |
| `footerLayout`   | `"start" \| "end"` | No       | `"start"` (default): OK then Cancel, left. `"end"`: Cancel then submit, right on a raised footer. |
| `styles`         | `FormFrameStyles`  | No       | Slot class names (`messageBar` styles the package banner).                                        |
| `children`       | `React.ReactNode`  | No       | The form body.                                                                                    |

```tsx
import { FormFrame, TableIdField } from "@azure/cosmosdb-resource-components/cassandra";

<FormFrame t={controller.t} noValidate submitDisabled={false} isExecuting={false} onSubmit={save} onCancel={close}>
  {/* fields */}
</FormFrame>;
```

### Add Table fields

Building blocks used by `CreateTableForm`, exported for hosts that compose their own form. All take the hook's
translator as `t` and an optional `styles` object of slot class names.

**TableIdField**: "Enter CQL command to create the table." with the read-only `CREATE TABLE {keyspace}.` prefix and the
table id input (`#cassandra-table-id`).

| Prop             | Type                      | Required | Why it is needed                                                 |
| ---------------- | ------------------------- | -------- | ---------------------------------------------------------------- |
| `t`              | `Translate`               | Yes      | Labels, placeholder and the Learn more link text.                |
| `keyspaceId`     | `string`                  | Yes      | Shown in the read-only `CREATE TABLE {keyspace}.` prefix.        |
| `value`          | `string`                  | Yes      | The table id.                                                    |
| `onChange`       | `(value: string) => void` | Yes      | Receives edits.                                                  |
| `errorMessage`   | `string`                  | No       | Blocking error under the input.                                  |
| `warningMessage` | `string`                  | No       | Non-blocking note (unconventional CQL name); hidden by an error. |
| `styles`         | `TableIdFieldStyles`      | No       | Slots `root`, `header`, `row`, `prefix`, `input`.                |

**TableSchemaField**: the column definitions textarea (`#editor-area`, 5 rows).

| Prop       | Type                      | Required | Why it is needed                                                                               |
| ---------- | ------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `t`        | `Translate`               | Yes      | Aria label and parse error texts.                                                              |
| `value`    | `string`                  | Yes      | Column definitions, everything after `CREATE TABLE ks.t`.                                      |
| `onChange` | `(value: string) => void` | Yes      | Receives edits.                                                                                |
| `errors`   | `CqlSchemaError[]`        | No       | ARM path only: parse errors listed under the textarea (the proxy path reports service errors). |
| `styles`   | `TableSchemaFieldStyles`  | No       | Slots `root`, `textarea`.                                                                      |

**TableSchemaSetupRow**: the always-open "Schema" row of the setup card, combining the two fields above plus an error
callout.

| Prop                 | Type                        | Required | Why it is needed                                                                          |
| -------------------- | --------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `t`                  | `Translate`                 | Yes      | Row label and child texts.                                                                |
| `keyspaceId`         | `string`                    | Yes      | Passed to the `CREATE TABLE {keyspace}.` prefix.                                          |
| `tableId`            | `string`                    | Yes      | Table id value.                                                                           |
| `onTableIdChange`    | `(value: string) => void`   | Yes      | Receives table id edits.                                                                  |
| `schemaText`         | `string`                    | Yes      | Column definitions value.                                                                 |
| `onSchemaTextChange` | `(value: string) => void`   | Yes      | Receives column definition edits.                                                         |
| `tableIdError`       | `string`                    | No       | Blocking table id error.                                                                  |
| `tableIdWarning`     | `string`                    | No       | Non-blocking table id note.                                                               |
| `schemaErrors`       | `CqlSchemaError[]`          | No       | ARM path parse errors.                                                                    |
| `error`              | `string`                    | No       | Error callout under the columns (e.g. "Fix the table schema before creating the table."). |
| `styles`             | `TableSchemaSetupRowStyles` | No       | `root`, plus `setupRow` for the row chrome.                                               |
| `tableIdStyles`      | `TableIdFieldStyles`        | No       | Forwarded to `TableIdField`.                                                              |
| `schemaStyles`       | `TableSchemaFieldStyles`    | No       | Forwarded to `TableSchemaField`.                                                          |

**DatabaseField** (the keyspace Create new / Use existing field):

| Prop                    | Type                                               | Required | Why it is needed                                                              |
| ----------------------- | -------------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| `t`                     | `(key: DatabaseFieldStringKey, values?) => string` | Yes      | Texts; pass the controller's `t`.                                             |
| `mode`                  | `"new" \| "existing"`                              | Yes      | Which option is active.                                                       |
| `newDatabaseId`         | `string`                                           | Yes      | Value of the new keyspace input.                                              |
| `selectedDatabaseId`    | `string`                                           | Yes      | Value of the existing keyspace dropdown.                                      |
| `databases`             | `ReadonlyArray<{ id: string }>`                    | Yes      | Existing keyspaces to choose from.                                            |
| `onModeChange`          | `(mode) => void`                                   | Yes      | Receives the mode switch.                                                     |
| `onNewDatabaseIdChange` | `(value: string) => void`                          | Yes      | Receives new id edits.                                                        |
| `onSelectDatabase`      | `(databaseId: string) => void`                     | Yes      | Receives the dropdown selection.                                              |
| `error` / `warning`     | `FieldError` (`{ title: string }`)                 | No       | Callouts; the warning is shown only when there is no error (e.g. CQL naming). |
| `autoFocus`             | `boolean`                                          | No       | Focuses the input (or dropdown) on mount.                                     |
| `onBlur`, `inputRef`    | callback, ref                                      | No       | Host focus handling.                                                          |
| `styles`                | `DatabaseFieldStyles`                              | No       | Slot class names.                                                             |

**NameField** (a labelled text input with error/warning callout): required `id`, `label`, `value`, `onChange`;
optional `info` (tooltip), `required`, `placeholder`, `error`, `warning`, `helper`, `autoFocus`, `nativeRequired`,
`dataTest`, `ignorePasswordManagers`, `onBlur`, `inputRef`, `styles`.

**ThroughputSetupRow** (the collapsible Throughput summary/editor row). Wire it to the controller as
`CreateTableForm` does (`state.throughputMode`, `state.throughputValue`, `view.costEstimate`, ...).

| Prop                                                                            | Type                                       | Required | Why it is needed                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------ | -------- | ----------------------------------------------------------------------------- |
| `t`                                                                             | translator (`ThroughputSetupRowStringKey`) | Yes      | Texts.                                                                        |
| `mode`, `value`                                                                 | `"autoscale" \| "manual"`, `number`        | Yes      | Current throughput setting.                                                   |
| `editing`, `onEditingChange`                                                    | `boolean`, callback                        | Yes      | Controlled open state of the editor.                                          |
| `showErrors`                                                                    | `boolean`                                  | Yes      | Show every pending error (form submit attempted).                             |
| `requiresCostAcknowledgement`, `isCostAcknowledged`, `onCostAcknowledgedChange` | `boolean`, `boolean`, callback             | Yes      | Cost acknowledgement checkbox state (required above 100,000 RU/s).            |
| `onModeChange`, `onValueChange`                                                 | callbacks                                  | Yes      | Receive edits.                                                                |
| `costEstimate`                                                                  | `CostEstimate`                             | No       | Cost summary (`computeCostEstimate`).                                         |
| `rangeError`                                                                    | `string`                                   | No       | RU range error, shown after Done or once `showErrors`.                        |
| `blockingError`                                                                 | `string`                                   | No       | Shown even when collapsed (account throughput cap).                           |
| `costAcknowledgementText`, `costAcknowledgementError`                           | `string`                                   | No       | Checkbox text and the error when missing on submit.                           |
| `freeTierHint`                                                                  | `string`                                   | No       | Free-tier note under the RU input.                                            |
| `shared`                                                                        | `SharedThroughputOptions`                  | No       | Set for an existing shared-throughput keyspace (dedicated throughput choice). |
| `maxRu`                                                                         | `number`                                   | No       | Upper bound of the autoscale input.                                           |
| `showCostDisclaimer`, `showCapacityCalculatorLink`                              | `boolean`                                  | No       | Optional extras, hidden by default.                                           |
| `styles`                                                                        | `ThroughputSetupRowStyles`                 | No       | Slot class names.                                                             |

### Legacy and shared fields

Exported for composing Data Explorer parity panels. The un-prefixed names (`DatabaseIdField`, `DatabaseSelectField`,
`DedicatedThroughputField`, `ThroughputField`, `ConfirmIdField`, `CopyableIdField`) are deprecated aliases of the
`Legacy*` components and take the same props.

| Component                        | Required props                                                                                                                                                                                              | Optional props                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `LegacyDatabaseIdField`          | `t`, `value`, `onChange`                                                                                                                                                                                    | `errorMessage`, `warningMessage`, `autoFocus`, `styles`             |
| `LegacyDatabaseSelectField`      | `t`, `mode`, `newDatabaseId`, `selectedDatabaseId`, `databases`, `onModeChange`, `onNewDatabaseIdChange`, `onSelectDatabase`                                                                                | `errorMessage`, `warningMessage`, `autoFocus`, `styles`             |
| `LegacyDedicatedThroughputField` | `t`, `checked`, `onChange`                                                                                                                                                                                  | `styles`                                                            |
| `LegacyThroughputField`          | `t`, `resourceLabel`, `mode`, `value`, `isSharded`, `requiresCostAcknowledgement`, `isCostAcknowledged`, `showFreeTierExceedThroughputTooltip`, `onModeChange`, `onValueChange`, `onCostAcknowledgedChange` | `costEstimate`, `costAcknowledgementText`, `errorMessage`, `styles` |
| `LegacyConfirmIdField`           | `id`, `label`, `value`, `autoFocus`, `onChange`                                                                                                                                                             | `dataTest`, `styles`                                                |
| `LegacyCopyableIdField`          | `t`, `id`, `label`, `value`                                                                                                                                                                                 | `styles`                                                            |
| `DeleteFeedbackField`            | `id`, `title`, `reason`, `value`, `onChange`                                                                                                                                                                | `aside`, `maxLength`, `characterCount`, `limitReached`, `styles`    |
| `ResourcePickerField`            | `id`, `label`, `placeholder`, `emptyText`, `loadingText`, `picker` (`PickerState`), `disabled`, `onSelect`                                                                                                  | `value`, `styles`                                                   |

For `LegacyThroughputField`, `isSharded: false` applies the 10,000 RU/s unsharded limit; `LegacyCreateTableForm` passes
`isSharded={true}`. `resourceLabel` is the "Database" or "Container" word used in headers and aria labels.

### ResourceCreatorStylesProvider

Supplies class names to every package component below it; see [Styling and strings](#styling-and-strings).

| Prop       | Type                    | Required | Why it is needed                                               |
| ---------- | ----------------------- | -------- | -------------------------------------------------------------- |
| `styles`   | `ResourceCreatorStyles` | Yes      | Class names per component key (for example `createTableForm`). |
| `children` | `React.ReactNode`       | No       | The subtree to style.                                          |

```tsx
import { ResourceCreatorStylesProvider } from "@azure/cosmosdb-resource-components/cassandra";

<ResourceCreatorStylesProvider styles={{ createTableForm: { footer: "my-footer" } }}>
  <CreateTableForm controller={controller} />
</ResourceCreatorStylesProvider>;
```

## Hooks

Every hook takes the `HostContext` as its first argument and returns a controller for the matching form. Keep `host`
referentially stable: the hook creates one service per host object (`useMemo` on `host`) and reloads when it changes.
Each hook emits an `open` telemetry event once on mount (`CreateDatabase`, `CreateContainer`, `DeleteDatabase`,
`DeleteContainer`) when `host.telemetry` is set.

### useCreateKeyspace

```ts
useCreateKeyspace(host: HostContext, options?: UseCreateKeyspaceOptions): CreateKeyspaceController
```

| Option             | Type                            | Description                                                                                                                                             |
| ------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onCreated`        | `(event: CreatedEvent) => void` | Called after a successful create; typically refresh the tree and close the panel.                                                                       |
| `sharedThroughput` | `boolean`                       | Opt in to keyspace-level throughput. The hook owns and validates the value; hidden on serverless accounts. Default off (id only, Data Explorer parity). |

Returns `CreateKeyspaceController`: `status` (`"loading" | "ready" | "error"`), `loadError`, `reload()`, `t`,
`account`, `portalEnv`, `isFirstResourceCreated` (free-tier accounts only), `state.databaseId`, `errors.databaseId`
(string key), `idWarning`, `setDatabaseId(value)`, `submitAttempted`, `isExecuting`, `submitError`, `submit()`
(resolves to the `CreatedEvent`, or `undefined` on validation failure, error or abort), and `sharedThroughput`
(`SharedDatabaseThroughputOptions`, present only when opted in and supported). The keyspace id is trimmed on submit.

```tsx
const controller = useCreateKeyspace(host, { sharedThroughput: true, onCreated: (e) => console.log(e.databaseId) });
```

`getKeyspaceFormErrorMessage(controller)` returns the single banner message (load or submit failure, or the id error
after a submit attempt) for hosts that render their own banner.

### useCreateTable

```ts
useCreateTable(host: HostContext, options?: UseCreateTableOptions): CreateTableController
```

| Option              | Type                            | Description                                                                                      |
| ------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `initialKeyspaceId` | `string`                        | Preselects an existing keyspace ("Use existing"), as Data Explorer's keyspace context menu does. |
| `isQuickstart`      | `boolean`                       | Pre-fills a sample keyspace and table and shows the guide in `CreateTableForm`.                  |
| `onCreated`         | `(event: CreatedEvent) => void` | Called after a successful create.                                                                |

Returns `CreateTableController`: `status`, `loadError`, `reload()`, `t`, `context` (`TableFormContext`, once ready),
`isFirstResourceCreated`, `state` (`TableFormState`), `view` (`TableFormView`: trimmed keyspace id, shared/serverless
flags, throughput, cost estimate, cap result, parsed schema on the ARM path), `errors` (`TableFormErrors`),
`dispatch(action: TableFormAction)`, `submitAttempted`, `isExecuting`, `submitError`, `submit()`.

On load it reads the account, the keyspaces with their throughput, the provisioned total when the account has a
throughput cap, and (free tier) whether a first resource exists. Dispatching any action clears the last submit error.

```tsx
const controller = useCreateTable(host, { initialKeyspaceId: "ks1", onCreated });
controller.dispatch({ type: "setTableId", value: "orders" });
await controller.submit();
```

Helpers for hosts with their own banner: `getTableFormErrorMessage(controller)` (load or submit failure, then the first
validation error after a submit attempt), `getTableSubmitErrorMessage(controller)` (adds the "keyspace was created"
wording on partial failure) and `getTableThroughputErrorMessage(controller)` (text under the RU input).

### useDeleteKeyspace

```ts
useDeleteKeyspace(host: HostContext, options?: UseDeleteKeyspaceOptions): DeleteKeyspaceController
```

| Option       | Type                            | Description                                                                            |
| ------------ | ------------------------------- | -------------------------------------------------------------------------------------- |
| `keyspaceId` | `string`                        | The keyspace to delete. When set, the picker is hidden.                                |
| `onDeleted`  | `(event: DeletedEvent) => void` | Called after a successful delete, including "already deleted" (404) and after unmount. |

Returns `DeleteKeyspaceController` (`kind: "database"`): `t`, `text` (Data Explorer's texts with keyspace wording),
`unsupported` (set when the host can never delete), `databasePicker` (`PickerState`: `visible`, `status`, `loadError`,
`options`, `reload()`), `databaseId`, `selectDatabase(id)`, `targetId`, `confirm` (`text`, `setText`, `error`),
`feedback` (`visible`, `text`, `setText`, `maxLength`), `submitAttempted`, `isExecuting`, `submitError`, `canSubmit`,
`submit()`. The confirmation is compared after trimming both sides. The delete is not aborted on unmount.

```tsx
const controller = useDeleteKeyspace(host, { onDeleted: (e) => console.log(e.alreadyDeleted, e.feedback) });
```

### useDeleteTable

```ts
useDeleteTable(host: HostContext, options?: UseDeleteTableOptions): DeleteTableController
```

| Option       | Type                            | Description                                                                            |
| ------------ | ------------------------------- | -------------------------------------------------------------------------------------- |
| `keyspaceId` | `string`                        | The table's keyspace. When set, the keyspace picker is hidden.                         |
| `tableId`    | `string`                        | The table to delete. Ignored (with a console warning) unless `keyspaceId` is also set. |
| `onDeleted`  | `(event: DeletedEvent) => void` | Called after a successful delete.                                                      |

Returns `DeleteTableController` (`kind: "container"`): everything in `DeleteKeyspaceController` plus `containerPicker`,
`containerId` and `selectContainer(id)`.

```tsx
const controller = useDeleteTable(host, { keyspaceId: "ks1", tableId: "t1", onDeleted });
```

`getDeleteFormErrorMessage(controller)` returns the banner message for either delete controller (unsupported
credentials, picker load failure, last delete failure, then the confirmation mismatch); `confirmationMatches(typed, id)`
is the trimming comparison.

## Host integration

The package never owns URLs, tokens or clients; the host passes them in `HostContext`. The shared contract is in
[../../docs/hosts.md](../../docs/hosts.md). The types are defined in `src/shared/core/types/host.ts` and
`src/cassandra/core/types/host.ts`.

| Field                 | Type                                                                                | Notes                                                                                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account`             | `{ subscriptionId, resourceGroup, accountName }`                                    | Required for every ARM call (account GET, lists, throughput reads, creates, deletes). Omit for sessions without ARM (connection string).                                                                  |
| `accountSnapshot`     | `AccountSnapshot` (`apiKind: "Cassandra"`)                                          | Supply when the host already holds the account; otherwise the package does an ARM GET on the account.                                                                                                     |
| `readAccountSnapshot` | `() => Promise<AccountSnapshot>`                                                    | For hosts without ARM (e.g. account-key sessions): read the account over the data plane. Called at most once until it succeeds; ignored when `accountSnapshot` is set; must describe a Cassandra account. |
| `arm`                 | `{ endpoint?, apiVersion? }`                                                        | Defaults to `https://management.azure.com` and `DEFAULT_ARM_API_VERSION`.                                                                                                                                 |
| `environment`         | `{ portalEnv?, isEmulator? }`                                                       | `portalEnv` selects pricing (`"mooncake"` selects RMB pricing). `isEmulator` is part of the shared contract.                                                                                              |
| `featureFlags`        | `Partial<{ enableSDKoperations, ... }>`                                             | `enableSDKoperations` changes `auto` routing (below). Other flags are shared with other entries.                                                                                                          |
| `authType`            | `"AAD" \| "MasterKey" \| "ConnectionString" \| "ResourceToken" \| "EncryptedToken"` | Used only by `transport.mode: "auto"`.                                                                                                                                                                    |
| `transport`           | `CassandraTransportOptions`                                                         | Required. See below.                                                                                                                                                                                      |
| `credentials`         | `{ getArmAuthorizationHeader?(): Promise<string> }`                                 | Returns the full `Authorization` value (`"Bearer ..."`), called for every ARM request including LRO polls; never cached. Optional when `transport.httpClient` authorizes requests itself.                 |
| `telemetry`           | `TelemetrySink`                                                                     | Receives `track(event)` for reads, creates and deletes; never contains names, keys or tokens.                                                                                                             |
| `notifications`       | `NotificationSink`                                                                  | `progress(message)`, `info`, `error`: host toasts.                                                                                                                                                        |
| `strings`             | `StringOverrides`                                                                   | Cassandra English overrides (localization).                                                                                                                                                               |

`transport` (`CassandraTransportOptions`):

| Field            | Type                                           | Notes                                                                                                                                                                                                 |
| ---------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`           | `"arm" \| "dataPlane" \| "auto"`               | Required. `arm`: control plane only (Portal). `dataPlane`: host's Cosmos client only. `auto`: ARM when `authType === "AAD"` and `enableSDKoperations` is off, else data plane (Data Explorer's rule). |
| `httpClient`     | `ArmHttpClient`                                | Replaces the built-in `fetch` client; may authorize requests itself.                                                                                                                                  |
| `dataPlane`      | `DataPlaneTransport`                           | Required when a data-plane route is taken; build it with `createDataPlaneTransport`.                                                                                                                  |
| `armTimeoutMs`   | `number`                                       | Per-request ARM timeout, default 5000 ms.                                                                                                                                                             |
| `lro`            | `{ initialDelayMs?, maxDelayMs?, timeoutMs? }` | Long-running operation polling (defaults 1000 ms, 10000 ms, 600000 ms).                                                                                                                               |
| `cassandraProxy` | `CassandraProxyTransport`                      | When set, Add Table runs CQL through it. Absent: Add Table uses ARM.                                                                                                                                  |
| `proxyTimeoutMs` | `number`                                       | Timeout of each proxy request, default 60000 ms.                                                                                                                                                      |

### Transport per operation

| Operation                                | Azure portal (`mode: "arm"`)     | Data Explorer / standalone (`mode: "auto"` or `"dataPlane"`)                                    | Fabric  |
| ---------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------- | ------- |
| Read account                             | `accountSnapshot` or ARM GET     | `accountSnapshot` or `readAccountSnapshot`; otherwise ARM GET (needs `account` and credentials) | Backlog |
| List keyspaces / tables, read throughput | ARM                              | ARM (Entra ID, `enableSDKoperations` off) or data plane (Cosmos client)                         | Backlog |
| New Keyspace form (`createDatabase`)     | ARM                              | ARM (Entra ID, flag off) or data plane `createDatabase`; Entra ID data-plane writes are refused | Backlog |
| Add Table                                | ARM with the parsed table schema | CQL through `cassandraProxy.executeDdl` (keyspace statement, then table statement)              | Backlog |
| Delete Keyspace / Delete Table           | ARM                              | ARM (Entra ID, flag off) or data plane delete; Entra ID data-plane deletes are refused          | Backlog |

Notes drawn from the code:

- Add Table's transport depends only on whether `cassandraProxy` is set, not on `mode`. The ARM Add Table path needs
  `account` and a credential or `httpClient`, even when `mode` is `"dataPlane"`.
- On the ARM path Add Table checks that the keyspace (when new) or the table does not exist (ARM GET), then PUTs the
  keyspace (no throughput) and the table. On the proxy path it first lists keyspaces/tables (best effort; a failed
  read does not block) and compares names case-insensitively, then executes `CREATE KEYSPACE` and `CREATE TABLE`.
- `createCassandraService(host)` exposes `tableTransport` (`"proxy"` or `"arm"`) and `transport`
  (`"arm"` or `"dataPlane"`) so a host can inspect routing.
- Fabric is a backlog item; the package has no Fabric-specific transport.

### CassandraProxyTransport

Implement one method; the host owns URL, headers, tokens and retries. The package only builds the CQL.

```ts
import type {
  CassandraDdlRequest,
  CassandraProxyTransport,
  HostContext,
} from "@azure/cosmosdb-resource-components/cassandra";

const cassandraProxy: CassandraProxyTransport = {
  async executeDdl({ statement, kind, signal }: CassandraDdlRequest): Promise<void> {
    const response = await fetch(proxyUrl, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: await getProxyAuthorization() },
      body: JSON.stringify({ query: statement, accountName }),
      signal,
    });
    if (!response.ok) {
      throw { status: response.status, message: await response.text() }; // any error is accepted
    }
  },
};
```

`CassandraDdlRequest`: `statement` (the CQL), `kind` (`"createKeyspace" | "createTable"`) and `signal`, which aborts
when the timeout (`transport.proxyTimeoutMs`, default 60000 ms) expires or the caller cancels. Reject with any error;
`status` and `message` are read when present (`CassandraProxyError`) and surfaced as `ProxyRequestFailed`. A timeout
surfaces as `OperationTimedOut` with the message that the request may still complete.

### Data Explorer example

```ts
import { createDataPlaneTransport, type HostContext } from "@azure/cosmosdb-resource-components/cassandra";

const host: HostContext = {
  account,
  accountSnapshot,
  credentials: { getArmAuthorizationHeader },
  authType: "AAD",
  featureFlags: { enableSDKoperations: false },
  transport: {
    mode: "auto",
    dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }),
    cassandraProxy,
  },
};
```

`createDataPlaneTransport({ client, credentialKind })` takes a structurally typed `CosmosClientLike` (an
`@azure/cosmos` 4.x `CosmosClient` satisfies it; the other exported structural types are `CosmosQueryIteratorLike`,
`CosmosRequestOptionsLike`, `CosmosResourceLike`) and the credential kind the client signs with:
`"key" | "resourceToken" | "tokenProvider" | "aad"`. With `"aad"` the service refuses keyspace create and deletes
(Entra ID tokens cannot perform management operations); use ARM there. Offer reads on serverless accounts resolve to
an empty list.

## Playground

The development-only playground imports package source directly with Fast Refresh and uses in-memory ARM, SDK and
Cassandra proxy adapters; no Azure requests or credentials.

```bash
npm install
npm run dev
```

Open the printed localhost URL and select the `#cassandra` tab. Files: `playground/cassandra/CassandraApp.tsx` (page,
controls and inspector), `Forms.tsx` (the real forms and hooks wired to a host), `mockHost.ts` (the mock host and
in-memory services), `fixtures.ts` and `manual-values.json` (accounts and manual test cards).

- **Mock host.** `createMockSession` builds a `HostContext`. The Portal host is `transport: { mode: "arm", httpClient }`
  with an account snapshot. The Data Explorer host is `mode: "auto"` with `authType`, `featureFlags.enableSDKoperations`,
  a mock `dataPlane` and a `cassandraProxy` whose `executeDdl` parses the CQL with the package's parser, folds
  unquoted names to lower case, rejects invalid names and applies `cosmosdb_*_throughput`. Explorer sessions: `E`
  (Entra ID: ARM + proxy), `E-RBAC` (proxy call carries `x-ms-entraid-token`), `E-CS` (connection string: SDK + the
  connection-string proxy path, no ARM) and `E-SDK` (Entra ID with `enableSDKoperations`).
- **Fixtures.** Accounts K1-K7 (provisioned, multi-region writes, serverless, free tier, throughput limit 4000,
  Production tag, empty), pre-created keyspaces and tables, and 67 manual test cards (NK keyspace create, AT Add Table,
  DT/DK deletes, RT routing, PM permissions, GT gating). Cards with several values have a **Variant** list; GT cards are
  not simulated. Mock outcomes marked `[S]` / `[SC]` are assumptions, not Azure results.
- **Try each form.** Pick a **Manual test card** (it selects the workflow and prefills values) or change **Workflow**:
  New Keyspace (`useCreateKeyspace`), Add Table (`useCreateTable`), Delete Keyspace (`useDeleteKeyspace`), Delete Table
  (`useDeleteTable`). **Host UI** switches Portal / Data Explorer (Explorer passes the target ids to the delete hooks and
  starts Add Table from a keyspace when the card says so; Portal shows pickers). **Form layout** switches between the
  default forms and the `Legacy*` forms, plus theme and panel width.
- **Controls.** Mock latency, simulated read 403 (reload the form afterwards), simulated write 403, a proxy that never
  answers (the playground's proxy timeout is 5 s), **Delete elsewhere** per resource, and **Reset card**. The inspector
  lists in-memory keyspaces and every mock request (ARM URL and body, SDK call, proxy URL and CQL).

## Styling and strings

- **Styles.** Forms accept `styles` (slot class names) and `ResourceCreatorStylesProvider` accepts a
  `ResourceCreatorStyles` object. Precedence, lowest first: package defaults, provider component entry, provider form
  `fields` entry, `styles` prop. Cassandra provider keys: `createKeyspaceForm`, `createTableForm`, `deleteKeyspaceForm`,
  `deleteTableForm`, `tableSchemaSetupRow`, `tableIdField`, `tableSchemaField`, and the legacy forms
  `legacyCreateKeyspaceForm`, `legacyCreateTableForm`, `legacyDeleteKeyspaceForm`, `legacyDeleteTableForm`. The
  keyspace and delete forms reuse the shared field keys (`databaseField`, `databaseIdField`, `databaseSelectField`,
  `throughputSetupRow`, `throughputField`, `dedicatedThroughputField`, `confirmIdField`, `copyableIdField`,
  `deleteFeedbackField`, `resourcePickerField`). Form-level `fields` keys: `CreateTableFormStyles.fields`
  (`keyspace`, `throughput`, `schemaRow`, `tableId`, `schema`) and `LegacyCreateTableFormStyles.fields`
  (`keyspaceSelect`, `tableId`, `schema`, `dedicatedThroughput`, `throughput`). The types (`CreateTableFormStyles`,
  `TableIdFieldStyles`, ...) are exported from the entry. See [../../docs/styling.md](../../docs/styling.md) and
  `src/shared/ui/styles/types.ts`.
- **Strings.** All wording comes from the Cassandra string table (`en`; "Keyspace" and "Table", Data Explorer's
  prompts). Pass `host.strings` (`StringOverrides`) to override any key; `createTranslator(overrides)` and
  `mergeStrings(base, overrides)` are exported for hosts that need a translator outside the hooks. Placeholders use
  `{{name}}` and `format(template, values)`.
- **E2E selectors.** Form roots use the kebab-case provider key as `data-testid` (for example `create-table-form`,
  `legacy-create-table-form`); footer actions are `form-submit` and `form-cancel`. Existing element ids are unchanged
  (`#cassandra-table-id`, `#editor-area`).

## Headless core

Everything below is exported from the same entry and has no React dependency.

**Account and constants**

- `isCassandraAccount(armAccount)`, `toCassandraAccountSnapshot(armAccount)`: the account check and snapshot
  (`NotCassandraAccount` error otherwise).
- `DEFAULT_TABLE_SCHEMA`, `KEYSPACE_REPLICATION`, `DEFAULT_PROXY_TIMEOUT_MS` (60000), `MAX_CQL_IDENTIFIER_LENGTH` (255),
  `isConventionalCqlIdentifier(id)`, `CassandraLinks`, `QuickstartDefaults`, `getQuickstartKeyspaceId(existingIds)`.
- Shared helpers: `isServerlessAccount`, `hasCapability`, `hasThroughputCap`, `getDefaultAutoscaleThroughput`,
  `isValidCosmosDbResourceId`, `computeCostEstimate`, `checkThroughputCap`, `getThroughputRangeError`,
  `ManualThroughput`, `AutoPilot`, `FreeTierLimits`.

**CQL column-definition parser**

`parseCqlTableSchema(text): CqlSchemaParseResult` parses what follows `CREATE TABLE ks.t` into the ARM schema. It
supports column definitions with an optional inline `PRIMARY KEY`, a table-level `PRIMARY KEY ((pk1, pk2), ck1, ...)`,
`WITH CLUSTERING ORDER BY (...)`, quoted names, parameterized types (`map<text, int>`, `frozen<"Address">`,
`vector<float, 3>`) and comments. Unquoted names fold to lower case; quoted names keep their case.

```ts
import { parseCqlTableSchema } from "@azure/cosmosdb-resource-components/cassandra";

const { schema, errors } = parseCqlTableSchema(
  "(id int, ts timestamp, body text, PRIMARY KEY ((id), ts)) WITH CLUSTERING ORDER BY (ts DESC)",
);
// schema: { columns: [{ name, type }...], partitionKeys: ["id"], clusterKeys: [{ name: "ts", orderBy: "Desc" }] }
```

`schema` is set only when `errors` is empty. Each `CqlSchemaError` has `key` (`CqlSchemaErrorKey`, for example
`schema.missingPrimaryKey`, `schema.staticNotSupported`, `schema.tableOptionsNotSupported`), optional `values`, and
`offset` / `length` locating it in the text; translate with `t(error.key, error.values)`. Static columns, other table
options (only `CLUSTERING ORDER BY` is accepted), multiple primary keys, duplicate or undeclared key columns, and more
than one statement are reported as errors. Types: `CassandraTableSchema`, `CassandraColumn`, `CassandraClusterKey`.

**Request builders**

| Builder                                                                 | Result                                                                                                                                              |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildArmCreateKeyspaceBody(input)`                                     | ARM body for `PUT .../cassandraKeyspaces/{ks}` (re-export of the shared database body builder).                                                     |
| `buildArmCreateTableBody(tableId, schema, throughput)`                  | ARM body for `PUT .../cassandraKeyspaces/{ks}/tables/{t}`: `properties.resource` (`id`, `schema`) and `properties.options` (throughput).            |
| `buildCreateKeyspaceCql(keyspaceId)`                                    | `CREATE KEYSPACE {id} WITH REPLICATION = { 'class' : 'SimpleStrategy', 'replication_factor' : 3 };` (id trimmed).                                   |
| `buildCreateTableCql({ keyspaceId, tableId, schemaText, throughput? })` | `CREATE TABLE ks.t <schemaText>` followed by `WITH cosmosdb_autoscale_max_throughput=N;` or `WITH cosmosdb_provisioned_throughput=N;`, or just `;`. |

ARM paths: `cassandraKeyspacesPath`, `cassandraKeyspacePath`, `cassandraTablesPath`, `cassandraTablePath` (the table
segment is `tables`). Lower level: `ArmClient`, `createFetchHttpClient`, `DEFAULT_ARM_API_VERSION`, `DEFAULT_ARM_ENDPOINT`.

**Form model (what the hooks use)**

`createInitialTableFormState(context, { initialKeyspaceId? })`, `tableFormReducer(state, action)`,
`getTableFormView(state, context)`, `validateTableForm(state, context)` (returns `TableFormErrors` with `isValid`),
`buildCreateTableInput(state, context)` (returns `CreateTableInput`), `getCqlIdentifierWarning(id)`, plus the types
`TableFormContext`, `TableFormState`, `TableFormAction`, `TableFormView`, `TableFormErrors`. The keyspace form model
(`createInitialDatabaseFormState`, `validateDatabaseForm`, `buildCreateDatabaseInput`, ...) is re-exported from the
shared `databaseForm` module.

**Service**

```ts
import { createCassandraService, type HostContext } from "@azure/cosmosdb-resource-components/cassandra";

const service = createCassandraService(host);
await service.createTable({
  keyspace: { id: "ks1", isNew: true },
  tableId: "t1",
  schemaText: "(id int, PRIMARY KEY (id))",
  throughput: { mode: "manual", throughput: 400 },
});
await service.deleteContainer({ databaseId: "ks1", containerId: "t1" });
```

`CassandraService` adds `tableTransport` and `createTable(input, signal?)` to `ResourceCoreService`:
`transport`, `getAccount`, `listDatabases(options?)`, `listContainers(databaseId, options?)`,
`getProvisionedThroughput`, `isFirstResourceCreated`, `createDatabase`, `checkDeleteSupport`, `deleteDatabase`,
`deleteContainer` and `getDeleteFeedbackEligibility`. In these shared types a keyspace is a "database" and a table a
"container". `CreateTableInput` is `{ keyspace: { id, isNew }, tableId, schemaText, schema?, throughput? }`; `schema`
is parsed from `schemaText` on the ARM path when omitted. `resolveTableTransport(host)` and `resolveTransport(host)`
return the routing decision.

**Errors**

Failures are `ResourceOperationError` (`isResourceOperationError`, `getErrorMessage`) with `code` (for example
`AlreadyExists`, `Validation`, `ArmNotConfigured`, `DataPlaneNotConfigured`, `UnsupportedAuthForManagement`,
`ProxyRequestFailed`, `ArmRequestFailed`, `OperationTimedOut`, `Aborted`), optional `status`, `serviceCode`,
`validationErrors` and `partial` (`PartialCreateResult`: `databaseCreated`, `databaseId`).

## Troubleshooting

| Symptom                                                                                      | Cause (from the code)                                                                                                                                                                            | Fix                                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `ArmNotConfigured`: "requires Azure Resource Manager access"                                 | An ARM call was needed but `host.account` is missing, or neither `credentials.getArmAuthorizationHeader` nor `transport.httpClient` is set. Add Table without `cassandraProxy` always needs ARM. | Provide `account` and a credential or `httpClient`; or supply `cassandraProxy` for Add Table.                   |
| `DataPlaneNotConfigured`                                                                     | The route is the data plane (`mode: "dataPlane"`, or `"auto"` with a non-AAD session or `enableSDKoperations`) and `transport.dataPlane` is not set.                                             | Pass `createDataPlaneTransport({ client, credentialKind })`.                                                    |
| `UnsupportedAuthForManagement`, or the delete form shows an "unsupported" message            | The data-plane transport's `credentialKind` is `"aad"`; Entra ID tokens cannot create or delete keyspaces or tables on the data plane.                                                           | Route through ARM (`mode: "arm"`, or `"auto"` with `authType: "AAD"` and the flag off), or use key credentials. |
| `NotCassandraAccount`                                                                        | The account lacks `EnableCassandra`, or also has `EnableTable`.                                                                                                                                  | Use the matching entry for the account's API.                                                                   |
| Add Table is blocked with "Fix the table schema before creating the table."                  | ARM path only: `parseCqlTableSchema` returned errors (missing or multiple primary keys, static columns, table options other than `CLUSTERING ORDER BY`, undeclared or duplicate columns).        | Fix the column definitions; the errors are listed under the textarea. The proxy path sends text as typed.       |
| "The request is taking longer than expected and may still complete..." (`OperationTimedOut`) | A proxy statement exceeded `transport.proxyTimeoutMs` (default 60000 ms); the `signal` passed to `executeDdl` was aborted.                                                                       | Refresh to check whether the keyspace or table was created; raise `proxyTimeoutMs` or fix the proxy.            |
| `ProxyRequestFailed`                                                                         | `executeDdl` rejected; `status` and `message` of the rejection are surfaced.                                                                                                                     | Reject with `{ status, message }` carrying the service error.                                                   |
| `AlreadyExists` on a table or keyspace that differs only by case                             | CQL folds unquoted names to lower case; the proxy path compares existing names case-insensitively before sending.                                                                                | Choose another name.                                                                                            |
| Table creation fails after the new keyspace was created                                      | The keyspace is created first; the error has `partial.databaseCreated`. The form message says so and switches to "Use existing" with that keyspace.                                              | Fix the table and submit again; only the table is created.                                                      |
| A delete reports success for something that was not deleted by this request                  | A 404 resolves as `alreadyDeleted: true` (on ARM only `NotFound` counts, so a wrong resource group or account is still an error).                                                                | Check `DeletedEvent.alreadyDeleted`.                                                                            |
| The form never leaves the loading state, or reloads repeatedly                               | `host` changes identity on every render, so a new service and a new load start each time.                                                                                                        | Keep `host` stable (`useMemo` or module scope).                                                                 |
| Cost acknowledgement error on submit                                                         | Throughput above the acknowledgement threshold (100,000 RU/s) requires the checkbox.                                                                                                             | Tick the acknowledgement in the Throughput row.                                                                 |
