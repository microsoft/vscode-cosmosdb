# Azure Cosmos DB for MongoDB (RU): `@azure/cosmosdb-resource-components/mongo`

## Overview

The `/mongo` entry provides the "New Database", "New Collection", "Delete Database" and "Delete Collection" workflows
for **Azure Cosmos DB for MongoDB (RU)** accounts. Hosts (the Azure portal, Data Explorer, or any standalone app)
supply a `HostContext`; the package supplies validation, request building, transport routing and the UI.

```ts
import { CreateCollectionForm, useCreateCollection } from "@azure/cosmosdb-resource-components/mongo";
```

### Layers

| Layer                | Exports                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Headless core        | Host contract types, collection form model, request builders, `createMongoService`, ARM URL helpers, strings (React-free). See [Headless core](#headless-core). |
| Hooks                | `useCreateMongoDatabase`, `useCreateCollection`, `useDeleteMongoDatabase`, `useDeleteCollection`. See [Hooks](#hooks).                                          |
| Fluent UI v9 UI      | Forms, legacy (Data Explorer parity) forms, fields, `FormFrame`, `ResourceCreatorStylesProvider`. Requires `react` and `@fluentui/react-components` (v9).       |
| Data plane transport | `createDataPlaneTransport` over a host-owned Cosmos DB client (types `CosmosClientLike`, `DataPlaneTransportSource`, ...).                                      |

### Supported operations

| Operation         | Hook                     | Form (default)            | Form (legacy)                   |
| ----------------- | ------------------------ | ------------------------- | ------------------------------- |
| New Database      | `useCreateMongoDatabase` | `CreateMongoDatabaseForm` | `LegacyCreateMongoDatabaseForm` |
| New Collection    | `useCreateCollection`    | `CreateCollectionForm`    | `LegacyCreateCollectionForm`    |
| Delete Database   | `useDeleteMongoDatabase` | `DeleteMongoDatabaseForm` | `LegacyDeleteMongoDatabaseForm` |
| Delete Collection | `useDeleteCollection`    | `DeleteCollectionForm`    | `LegacyDeleteCollectionForm`    |

Quick start (a pre-filled sample collection with a guided tour) is an option of `useCreateCollection`, not a separate
component.

### Mongo specifics

- **Accounts.** Mongo RU only, using Data Explorer's `apiType()` order: Cassandra and Gremlin capabilities win,
  `EnableMongo` is Mongo, `EnableTable` is not, otherwise kind `MongoDB` or `Parse`. vCore (`VCoreMongo`) is a different
  product and is refused with `NotMongoAccount` (`isMongoAccount`).
- **Terminology.** "Collection" and "shard key" (sent as typed: no leading `/`, nested paths such as `address.zip`
  unchanged). ARM uses the segment `collections` under `mongodbDatabases`.
- **Sharding.** The Unsharded (20 GB) / Sharded choice is shown with `EnableMongo` or the
  `enableFixedCollectionWithSharedThroughput` feature flag (`isShardingChoiceSupported`); otherwise the collection is
  always sharded. Unsharded collections are limited to 10,000 RU/s. A sharded collection requires a non-blank shard
  key (blank keys are refused; Data Explorer created an unsharded collection).
- **Wildcard index.** "Create a Wildcard Index on all fields" needs `EnableMongo` without
  `EnableMongo16MBDocumentSupport` (`isWildcardIndexSupported`). It is sent on the ARM path only.
- **Analytical store** (Synapse Link accounts, hidden on the emulator) is sent on the ARM path only.
- **Free-tier indexing** choice is shown for an existing shared database on a free-tier account and is never sent.
- **Created event.** A sharded collection's `CreatedEvent.partitionKeyPaths` is `[shardKey]` (the property name as
  typed); it is omitted when unsharded.
- **Opt-in database shared throughput.** New Database is id only (Data Explorer parity) unless the host passes
  `sharedThroughput: true` to `useCreateMongoDatabase`.

## Quick start

A Portal-style host (ARM only). The host object must be referentially stable (`useMemo`), because one service is
created per host object.

```tsx
import * as React from "react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import {
  CreateCollectionForm,
  useCreateCollection,
  type CreatedEvent,
  type HostContext,
} from "@azure/cosmosdb-resource-components/mongo";

const NewCollection = ({ getToken, onClose }: { getToken(): Promise<string>; onClose(): void }) => {
  const host = React.useMemo<HostContext>(
    () => ({
      account: { subscriptionId: "<sub-id>", resourceGroup: "<rg>", accountName: "<account>" },
      credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
      transport: { mode: "arm" },
    }),
    [getToken],
  );
  const controller = useCreateCollection(host, {
    onCreated: (event: CreatedEvent) => {
      console.log("Created", event.databaseId, event.containerId);
      onClose();
    },
  });
  return (
    <FluentProvider theme={webLightTheme}>
      <CreateCollectionForm controller={controller} onCancel={onClose} autoFocus />
    </FluentProvider>
  );
};
```

The hook reads the account (ARM GET, validated as Mongo RU), the databases with their throughput, and, when the
account has a throughput cap, the provisioned total. The form shows a spinner while loading and a banner on failure
(`controller.reload()` retries).

## Components

All forms take a `controller` returned by the matching hook. They render inside a Fluent UI v9 `FluentProvider` and
need no other setup. Every `styles` prop accepts class names per slot (see [Styling and strings](#styling-and-strings)).

### `CreateCollectionForm`

"New Collection" in the "Recommended setup" design: database (new or existing) and collection name, a setup card with
the Throughput row and the Shard key row, optional "Additional collection settings" (free-tier indexing, analytical
store, wildcard index; hidden when empty), and a Cancel / Review + create footer. Shows the Quick start tour when the
hook was called with `isQuickstart: true`.

| Prop                | Type                         | Required | Why it is needed                                                                                                                                                            |
| ------------------- | ---------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller`        | `CreateCollectionController` | Yes      | From `useCreateCollection`; owns load state, form state, validation and submit.                                                                                             |
| `onCancel`          | `() => void`                 | No       | Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel).                                                                     |
| `onAdvancedExpand`  | `() => void`                 | No       | Called when "Additional collection settings" is opened (Data Explorer traces `ExpandAddCollectionPaneAdvancedSection`).                                                     |
| `autoFocus`         | `boolean`                    | No       | Focuses the database name once the form is ready.                                                                                                                           |
| `vsCodeAdvisorHref` | `string \| false`            | No       | Target of the shard key row's "Open in VS Code" help footer. Defaults to `DEFAULT_VSCODE_ADVISOR_HREF`; `false` hides it.                                                   |
| `styles`            | `CreateCollectionFormStyles` | No       | Class names per slot; `fields.*` entries (`database`, `collectionName`, `throughput`, `shardKey`, `indexing`, `analyticalStore`, `wildcardIndex`) go to the matching field. |

```tsx
import { CreateCollectionForm, useCreateCollection } from "@azure/cosmosdb-resource-components/mongo";

const Example = ({ host }: { host: HostContext }) => {
  const controller = useCreateCollection(host, { initialDatabaseId: "store_db" });
  return <CreateCollectionForm controller={controller} onCancel={close} vsCodeAdvisorHref={false} />;
};
```

### `CreateMongoDatabaseForm`

"New Database": database name, error and free-tier banners, Cancel / Review + create footer. Renders the "Share
throughput across collections" field only when the controller opted in (`useCreateMongoDatabase(host, { sharedThroughput: true })`)
or the `sharedThroughput` prop is passed.

| Prop               | Type                              | Required | Why it is needed                                                                                                                                                                                                                                                          |
| ------------------ | --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller`       | `CreateMongoDatabaseController`   | Yes      | From `useCreateMongoDatabase`; owns the id state, validation and submit. Its `sharedThroughput` field state renders when opted in.                                                                                                                                        |
| `onCancel`         | `() => void`                      | No       | Shows a Cancel button when supplied.                                                                                                                                                                                                                                      |
| `autoFocus`        | `boolean`                         | No       | Focuses the name input once the form is ready.                                                                                                                                                                                                                            |
| `styles`           | `CreateDatabaseFormStyles`        | No       | Class names per slot; `fields.databaseId` goes to the name field.                                                                                                                                                                                                         |
| `sharedThroughput` | `SharedDatabaseThroughputOptions` | No       | Host-controlled shared throughput; overrides the controller's. Prefer the hook option. Fields: `value`, `onChange`, `disabled`, `autoscaleAvailable`, `errorMessage`, `minRu`, `maxRu`, `label`. With a host-controlled value, validation and submission stay host-owned. |

```tsx
const controller = useCreateMongoDatabase(host, { sharedThroughput: true, onCreated: refreshTree });
return <CreateMongoDatabaseForm controller={controller} onCancel={close} autoFocus />;
```

### `DeleteMongoDatabaseForm`

"Delete Database". With `databaseId` passed to `useDeleteMongoDatabase` it shows the id with Copy and a
type-to-confirm input; without it a database picker is shown first. An optional feedback box appears when the database
is the last non-empty one.

| Prop         | Type                            | Required | Why it is needed                                                                        |
| ------------ | ------------------------------- | -------- | --------------------------------------------------------------------------------------- |
| `controller` | `DeleteMongoDatabaseController` | Yes      | From `useDeleteMongoDatabase`; owns the target, confirmation text, feedback and submit. |
| `onCancel`   | `() => void`                    | No       | Shows a Cancel button when supplied.                                                    |
| `styles`     | `DeleteFormStyles`              | No       | Class names per slot; `fields.*` entries go to the matching field.                      |

```tsx
const controller = useDeleteMongoDatabase(host, { databaseId: "store_db", onDeleted: refreshTree });
return <DeleteMongoDatabaseForm controller={controller} onCancel={close} />;
```

### `DeleteCollectionForm`

"Delete Collection". Pickers are shown only for the ids not passed to `useDeleteCollection`.

| Prop         | Type                         | Required | Why it is needed                                                                                    |
| ------------ | ---------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `controller` | `DeleteCollectionController` | Yes      | From `useDeleteCollection`; owns the target, confirmation text, feedback and submit.                |
| `onCancel`   | `() => void`                 | No       | Shows a Cancel button when supplied.                                                                |
| `styles`     | `DeleteFormStyles`           | No       | Class names per slot; `databasePicker` / `containerPicker` are the database and collection pickers. |

```tsx
const controller = useDeleteCollection(host, {
  databaseId: "store_db",
  collectionId: "orders",
  onDeleted: refreshTree,
});
return <DeleteCollectionForm controller={controller} onCancel={close} />;
```

### Legacy forms (strict Data Explorer parity)

The legacy forms keep Data Explorer's panel layout, field order, element ids and strings, with an OK / Cancel footer.
They use the same hooks and controllers as the default forms, so switching layout needs no other change.

| Component                       | Controller                      | Notes                                                                                                                                                                            |
| ------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LegacyCreateCollectionForm`    | `CreateCollectionController`    | Database, collection id, free-tier Indexing, Sharding, shard key, dedicated throughput, throughput, analytical store, Advanced (wildcard index). Advanced shows even when empty. |
| `LegacyCreateMongoDatabaseForm` | `CreateMongoDatabaseController` | "Database id" only; never shows shared throughput.                                                                                                                               |
| `LegacyDeleteMongoDatabaseForm` | `DeleteMongoDatabaseController` | Same behavior as `DeleteMongoDatabaseForm`, classic layout.                                                                                                                      |
| `LegacyDeleteCollectionForm`    | `DeleteCollectionController`    | Same behavior as `DeleteCollectionForm`, classic layout.                                                                                                                         |

Props of `LegacyCreateCollectionForm`:

| Prop               | Type                               | Required | Why it is needed                                                                                            |
| ------------------ | ---------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `controller`       | `CreateCollectionController`       | Yes      | From `useCreateCollection`.                                                                                 |
| `onCancel`         | `() => void`                       | No       | Shows a Cancel button when supplied.                                                                        |
| `onAdvancedExpand` | `() => void`                       | No       | Called when the Advanced section is opened (Data Explorer traces `ExpandAddCollectionPaneAdvancedSection`). |
| `autoFocus`        | `boolean`                          | No       | Focuses the new database id once the form is ready.                                                         |
| `styles`           | `LegacyCreateCollectionFormStyles` | No       | Class names per slot; `fields.*` entries go to the matching field.                                          |

`LegacyCreateMongoDatabaseForm` takes `controller` (required), `onCancel`, `autoFocus` and
`styles?: LegacyCreateDatabaseFormStyles` (`fields.databaseId`). `LegacyDeleteMongoDatabaseForm` and
`LegacyDeleteCollectionForm` take `controller` (required), `onCancel` and `styles?: LegacyDeleteFormStyles`.

```tsx
import { LegacyCreateCollectionForm, useCreateCollection } from "@azure/cosmosdb-resource-components/mongo";

const controller = useCreateCollection(host);
return <LegacyCreateCollectionForm controller={controller} onCancel={close} />;
```

### Fields

Exported so hosts can compose their own forms inside `FormFrame`. Every field takes `t` (a translator, usually
`controller.t`) and an optional `styles`.

**Mongo-specific fields**

| Component                                                           | Key props (all required unless marked `?`)                                                                                                          | Why                                                                                                                                                                                      |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ShardKeySetupRow`                                                  | `t`, `showSharding`, `isSharded`, `onShardedChange`, `showShardKey`, `value`, `onChange`, `showDefaultSubtext?`, `error?`, `vsCodeHref?`, `styles?` | The New Collection setup-card row. `showSharding` / `showShardKey` come from `controller.view`; `error` is shown in a callout; the VS Code footer appears only when `vsCodeHref` is set. |
| `LegacyShardingField` (alias `ShardingField`, deprecated)           | `t`, `isSharded`, `onChange`, `styles?`                                                                                                             | Classic Unsharded (20GB) / Sharded radio with Data Explorer's ids.                                                                                                                       |
| `LegacyShardKeyField` (alias `ShardKeyField`, deprecated)           | `t`, `value`, `onChange`, `showDefaultSubtext?`, `errorMessage?`, `styles?`                                                                         | Classic required "Shard key" input. The key is stored as typed.                                                                                                                          |
| `LegacyWildcardIndexField` (alias `WildcardIndexField`, deprecated) | `t`, `checked`, `onChange`, `styles?`                                                                                                               | Advanced-section "Create a Wildcard Index on all fields" checkbox.                                                                                                                       |

**Shared fields** (also used by `/nosql`; collection wording comes from the controller's translator)

| Component                                                                                                                                                                | Purpose                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DatabaseField`, `NameField`, `CheckboxField`, `ThroughputSetupRow`                                                                                                      | "Recommended setup" New Collection fields.                                                                                                                                                                                                          |
| `FreeTierIndexingField` (`IndexingField`)                                                                                                                                | Free-tier Automatic / Off indexing choice.                                                                                                                                                                                                          |
| `LegacyDatabaseIdField`, `LegacyDatabaseSelectField`, `LegacyCollectionIdField`, `LegacyThroughputField`, `LegacyDedicatedThroughputField`, `LegacyAnalyticalStoreField` | Classic New Database / New Collection fields (non-prefixed aliases are exported too).                                                                                                                                                               |
| `LegacyConfirmIdField`, `LegacyCopyableIdField`, `DeleteFeedbackField`, `ResourcePickerField`                                                                            | Delete-form building blocks.                                                                                                                                                                                                                        |
| `FormFrame`                                                                                                                                                              | Form chrome: submit / cancel footer, spinner. Props: `t`, `noValidate`, `submitDisabled`, `isExecuting`, `onSubmit` (required); `onCancel`, `submitLabel`, `executingLabel`, `footerLayout` (`"start"` or `"end"`), `testId`, `styles`, `children`. |

Prop interfaces of every field are exported as `<Name>Props` (for example `ThroughputSetupRowProps`,
`DatabaseFieldProps`); see `api-extractor/reports/cosmosdb-resource-components-mongo.api.md`.

### `ResourceCreatorStylesProvider`

Supplies class names to every form and field below it; see [Styling and strings](#styling-and-strings).

| Prop       | Type                    | Required | Why it is needed                        |
| ---------- | ----------------------- | -------- | --------------------------------------- |
| `styles`   | `ResourceCreatorStyles` | Yes      | Class names per component key and slot. |
| `children` | `React.ReactNode`       | No       | The forms to style.                     |

```tsx
import { ResourceCreatorStylesProvider } from "@azure/cosmosdb-resource-components/mongo";

<ResourceCreatorStylesProvider styles={{ createCollectionForm: { root: "my-form" } }}>
  <CreateCollectionForm controller={controller} />
</ResourceCreatorStylesProvider>;
```

`useResourceCreatorStyles()` returns the current styles object.

## Hooks

Every hook takes `host: HostContext`. Keep `host` referentially stable (`useMemo`); one `MongoService` is created per
host object. All hooks read on mount and abort in-flight requests on unmount. Hook sources are in `src/mongo/hooks`.

### `useCreateCollection`

```ts
useCreateCollection(host: HostContext, options?: UseCreateCollectionOptions): CreateCollectionController
```

| Option              | Type                            | Description                                                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialDatabaseId` | `string`                        | Preselects an existing database ("Use existing"), as Data Explorer's database context menu does.                                                                                                                                                                                                  |
| `isQuickstart`      | `boolean`                       | Pre-fills `SampleCollection`, shard key `categoryId`, dedicated autoscale 1,000 RU/s (none on serverless), in a new `SampleDB` or the first free `SampleDB1`, `SampleDB2`, ... unless `initialDatabaseId` is set. Every value stays editable. `CreateCollectionForm` adds the step-by-step guide. |
| `onCreated`         | `(event: CreatedEvent) => void` | Called after a successful create; the host typically refreshes its tree and closes the panel. Use `event.partitionKeyPaths` to decide whether to add sample documents.                                                                                                                            |

Returns `CreateCollectionController`:

| Field                             | Description                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `status`, `loadError`, `reload()` | `"loading" \| "ready" \| "error"`; `ResourceOperationError` for load failures; re-runs the load.               |
| `t`                               | Translator (`Translate`) with the host's string overrides applied.                                             |
| `context`                         | `CollectionFormContext` (account, databases with offers, provisioned throughput, flags); `ready` only.         |
| `isFirstResourceCreated`          | Computed for free-tier accounts only (selects the free-tier banner text).                                      |
| `state`, `view`, `errors`         | `CollectionFormState`, `CollectionFormView` (what to show), `CollectionFormErrors`; `ready` only.              |
| `dispatch(action)`                | Applies a `CollectionFormAction`; clears the last submit error.                                                |
| `submitAttempted`                 | True after the first submit; show field errors from then on.                                                   |
| `isExecuting`, `submitError`      | Submit progress and last failure (`ResourceOperationError`; `partial.databaseCreated` on ARM partial failure). |
| `submit()`                        | Validates and creates; resolves to `CreatedEvent`, or `undefined` on validation failure, error or abort.       |

After an ARM failure that happens after the new database was created, the controller switches to "Use existing" with
that database selected, so a retry creates only the collection.

Helpers (each takes the controller and returns `string | undefined`):

- `getCollectionFormErrorMessage(controller)`: the single banner text (load error, submit error, or the first
  validation error after a submit attempt), for hosts that show one error banner.
- `getCollectionSubmitErrorMessage(controller)`: the submit failure; says so when the database was already created.
- `getCollectionThroughputErrorMessage(controller)`: the text under the throughput input.

```tsx
const controller = useCreateCollection(host, { isQuickstart: true, onCreated: refreshTree });
const banner = getCollectionFormErrorMessage(controller);
if (controller.status === "ready") {
  controller.dispatch({ type: "setCollectionId", value: "orders" });
}
await controller.submit();
```

### `useCreateMongoDatabase`

```ts
useCreateMongoDatabase(host: HostContext, options?: UseCreateMongoDatabaseOptions): CreateMongoDatabaseController
```

| Option             | Type                            | Description                                                                                                                                              |
| ------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onCreated`        | `(event: CreatedEvent) => void` | Called after a successful create.                                                                                                                        |
| `sharedThroughput` | `boolean`                       | Opts in to database-level throughput. The hook owns and validates the value and submits it with the id. Hidden on serverless accounts. Omitted: id only. |

Returns `CreateMongoDatabaseController` (`CreateDatabaseControllerOf<Translate>`): `status`, `loadError`, `reload()`,
`t`, `account`, `portalEnv`, `isFirstResourceCreated`, `state`, `errors`, `idWarning`, `setDatabaseId(value)`,
`submitAttempted`, `isExecuting`, `submitError`, `submit()`, plus `sharedThroughput?: SharedDatabaseThroughputOptions`
when opted in and the account supports it. `getMongoDatabaseFormErrorMessage(controller)` returns the banner text (load
or submit failure, or the id error after a submit attempt).

```tsx
const controller = useCreateMongoDatabase(host, { onCreated: refreshTree });
controller.setDatabaseId("store_db");
const created = await controller.submit();
```

### `useDeleteMongoDatabase`

```ts
useDeleteMongoDatabase(host: HostContext, options?: UseDeleteMongoDatabaseOptions): DeleteMongoDatabaseController
```

| Option       | Type                            | Description                                                                              |
| ------------ | ------------------------------- | ---------------------------------------------------------------------------------------- |
| `databaseId` | `string`                        | The database to delete. When set, the database picker is hidden.                         |
| `onDeleted`  | `(event: DeletedEvent) => void` | Called after a successful delete, including "already deleted" (404); also after unmount. |

### `useDeleteCollection`

```ts
useDeleteCollection(host: HostContext, options?: UseDeleteCollectionOptions): DeleteCollectionController
```

Options: `databaseId`, `collectionId` (ignored unless `databaseId` is also set; when both are set no picker is shown),
`onDeleted`.

### Delete controllers

`DeleteMongoDatabaseController` (`kind: "database"`) and `DeleteCollectionController` (`kind: "container"`) share:

| Field                                                        | Description                                                                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `t`, `text`                                                  | Translator and `DeleteFormText` (title, warning, id label, confirm prompt, feedback title and reason).      |
| `unsupported`                                                | Set when this host can never delete (for example Entra ID data-plane credentials); submitting does nothing. |
| `databasePicker`                                             | `PickerState`: `visible`, `status`, `loadError`, `options`, `reload()`.                                     |
| `databaseId`, `selectDatabase(id)`                           | Current database and its setter.                                                                            |
| `targetId`                                                   | The id shown read-only and compared with the typed confirmation, once known.                                |
| `confirm`                                                    | `{ text, setText(value), error? }`. `confirmationMatches(typed, id)` trims both sides.                      |
| `feedback`                                                   | `{ visible, text, setText(value), maxLength }`; optional, never blocks submit.                              |
| `submitAttempted`, `isExecuting`, `submitError`, `canSubmit` | Submit state.                                                                                               |
| `submit()`                                                   | Resolves to a `DeletedEvent` (`alreadyDeleted`, `feedback`) or `undefined`.                                 |

`DeleteCollectionController` adds `containerPicker`, `containerId` and `selectContainer(id)`.
`getDeleteFormErrorMessage` returns the banner text for a delete controller.

```tsx
const controller = useDeleteCollection(host, { databaseId: "store_db" });
// no collectionId: the collection picker is shown
controller.selectContainer("orders");
controller.confirm.setText("orders");
const result = await controller.submit();
```

## Host integration

The shared host contract is documented in [docs/hosts.md](../../docs/hosts.md). This section covers what `/mongo`
needs.

```ts
import type { HostContext } from "@azure/cosmosdb-resource-components/mongo";
```

### `HostContext` fields

| Field                 | Type                                                                                                                                | Required                                          | Why it is needed                                                                                                                                                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transport`           | `MongoTransportOptions`                                                                                                             | Yes                                               | Selects and configures ARM, data plane and proxy. See below.                                                                                                                                                                                                                                        |
| `account`             | `{ subscriptionId, resourceGroup, accountName }`                                                                                    | For every ARM call                                | Coordinates of the account. Missing: `ArmNotConfigured`. Not needed on pure data-plane sessions (connection strings have no ARM coordinates).                                                                                                                                                       |
| `accountSnapshot`     | `AccountSnapshot`                                                                                                                   | No                                                | Supplied by hosts that already hold the account; skips the account read. `apiKind` must be `"Mongo"`.                                                                                                                                                                                               |
| `readAccountSnapshot` | `() => Promise<AccountSnapshot>`                                                                                                    | No                                                | Reads the account when no snapshot is supplied, for hosts without ARM access. Called at most once per service until it succeeds; ignored when `accountSnapshot` is set. Without both, the package does an ARM GET and refuses non-Mongo accounts with `NotMongoAccount`.                            |
| `arm`                 | `{ endpoint?, apiVersion? }`                                                                                                        | No                                                | Defaults: `https://management.azure.com`, `DEFAULT_ARM_API_VERSION`.                                                                                                                                                                                                                                |
| `environment`         | `{ portalEnv?, isEmulator? }`                                                                                                       | No                                                | `portalEnv` selects pricing (`"mooncake"` selects RMB). `isEmulator` hides the analytical store.                                                                                                                                                                                                    |
| `featureFlags`        | `Partial<{ partitionKeyDefault, partitionKeyDefault2, ttl90Days, enableSDKoperations, enableFixedCollectionWithSharedThroughput }>` | No                                                | `partitionKeyDefault` / `partitionKeyDefault2` prefill the shard key with `_id` / `pk`; `ttl90Days` changes the analytical TTL; `enableSDKoperations` is read by `transport.mode: "auto"`; `enableFixedCollectionWithSharedThroughput` shows the Sharding choice on accounts without `EnableMongo`. |
| `authType`            | `"AAD" \| "MasterKey" \| "ConnectionString" \| "ResourceToken" \| "EncryptedToken"`                                                 | Only for `mode: "auto"`                           | Mirrors Data Explorer's `AuthType`; `auto` chooses ARM when `authType === "AAD"` and `enableSDKoperations` is off.                                                                                                                                                                                  |
| `credentials`         | `{ getArmAuthorizationHeader?(): Promise<string> }`                                                                                 | For ARM, unless `transport.httpClient` authorizes | Returns the full `Authorization` header value (for example `"Bearer ..."`); called for every ARM request including LRO polls; never cached.                                                                                                                                                         |
| `telemetry`           | `TelemetrySink`                                                                                                                     | No                                                | Receives `ReadAccount`, `ReadDatabases`, `ReadContainers`, `ReadOffers`, `CreateDatabase`, `CreateContainer`, `DeleteDatabase`, `DeleteContainer` events (no names, keys or tokens).                                                                                                                |
| `notifications`       | `NotificationSink`                                                                                                                  | No                                                | `progress`, `info`, `error` messages for the host's notification center.                                                                                                                                                                                                                            |
| `strings`             | `StringOverrides`                                                                                                                   | No                                                | English overrides, for example localized strings. See [Styling and strings](#styling-and-strings).                                                                                                                                                                                                  |

### `transport` (`MongoTransportOptions`)

| Field            | Type                                           | Description                                                                                                                                                    |
| ---------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`           | `"arm" \| "dataPlane" \| "auto"`               | `arm`: control plane only (Portal). `dataPlane`: Cosmos SDK only. `auto`: ARM when `authType === "AAD"` and `enableSDKoperations` is off, else data plane.     |
| `httpClient`     | `ArmHttpClient`                                | Custom ARM transport (`send(request)`). When supplied it may authorize requests itself and `credentials` becomes optional. Default: `createFetchHttpClient()`. |
| `dataPlane`      | `DataPlaneTransport`                           | Build with `createDataPlaneTransport({ client, credentialKind })`. Used for reads, New Database and deletes on non-ARM sessions.                               |
| `mongoProxy`     | `MongoProxyTransport`                          | Used for New Collection when the write transport is not ARM. Never set by the Azure portal.                                                                    |
| `proxyTimeoutMs` | `number`                                       | Timeout of the proxy request (it aborts `signal` and fails with `OperationTimedOut`). Absent: no timeout (Data Explorer parity).                               |
| `armTimeoutMs`   | `number`                                       | Per-request ARM timeout. Default 5000 ms.                                                                                                                      |
| `lro`            | `{ initialDelayMs?, maxDelayMs?, timeoutMs? }` | Long-running-operation polling. Defaults 1000 ms, 10000 ms, 600000 ms.                                                                                         |

### Transport per operation

`resolveTransport(host)` gives `"arm"` or `"dataPlane"`: `mode: "arm"` and `"dataPlane"` are explicit; `"auto"` is ARM
for `authType === "AAD"` without `enableSDKoperations`.

| Operation                               | Azure portal (`mode: "arm"`)                         | Data Explorer / standalone (`mode: "auto"` or `"dataPlane"`)                                                                             | Fabric                   |
| --------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Read account                            | `accountSnapshot`, else ARM GET                      | `accountSnapshot`, else `readAccountSnapshot`, else ARM GET (needs `account` and credentials)                                            | Backlog; not implemented |
| List databases, collections, throughput | ARM                                                  | ARM on Entra ID sessions, else `transport.dataPlane`                                                                                     | Backlog                  |
| New Database                            | ARM                                                  | ARM on Entra ID sessions, else `transport.dataPlane.createDatabase`                                                                      | Backlog                  |
| New Collection                          | ARM (`GET`, `PUT` database if new, `PUT` collection) | ARM on Entra ID sessions without `enableSDKoperations`, else `transport.mongoProxy.createCollection` (`ProxyNotConfigured` when missing) | Backlog                  |
| Delete Database / Collection            | ARM                                                  | ARM on Entra ID sessions, else `transport.dataPlane` (`UnsupportedAuthForManagement` when its `credentialKind` is `"aad"`)               | Backlog                  |

Notes:

- `resolveCollectionTransport(host)` returns `"arm"` or `"proxy"` for New Collection. A supplied `mongoProxy` is never
  used on ARM sessions.
- **Proxy path.** The package builds the semantic body (`databaseID`, `collectionID`, `partitionKey`, `isAutoscale`,
  `hasSharedThroughput`, `offerThroughput`, `createDatabase`, `isSharded`, plus an `AbortSignal`); the host adds
  `resourceUrl`, `resourceID`, `resourceType`, the account coordinates, the URL, headers and tokens. The wildcard index
  and analytical store are not part of the proxy body. A rejection may carry `status` and `message` (`MongoProxyError`)
  and becomes `ProxyRequestFailed`. Data Explorer resolves a 403 after posting its own `ForbiddenError`, so the form then
  reports success.
- **Existence check.** When the host also supplies `transport.dataPlane`, the proxy path first lists databases (new
  database) or the database's collections (existing database) and refuses an existing id with `AlreadyExists` before the
  proxy request. Without a data-plane transport nothing is read.
- **Data plane credentials.** `credentialKind` is `"key" | "resourceToken" | "tokenProvider" | "aad"`; writes with
  `"aad"` are refused because Entra ID tokens cannot perform management operations.
- **Fabric** is on the backlog: no Fabric transport or host preset exists in `/mongo` yet.

### `MongoProxyTransport`

```ts
import type { MongoProxyTransport } from "@azure/cosmosdb-resource-components/mongo";

const mongoProxy: MongoProxyTransport = {
  async createCollection({ signal, ...request }) {
    const response = await fetch(`${proxyUrl}/createCollection`, {
      method: "POST",
      headers: proxyHeaders(),
      body: JSON.stringify({ ...request, resourceType: "colls", resourceID: "", ...accountFields }),
      signal,
    });
    if (!response.ok) {
      throw { status: response.status, message: await response.text() };
    }
  },
};
```

### Data plane transport

```ts
import { createDataPlaneTransport } from "@azure/cosmosdb-resource-components/mongo";

const dataPlane = createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" });
```

`client` is a host-owned `@azure/cosmos` client (4.x), declared structurally as `CosmosClientLike`, so the package never
imports the SDK. Mongo collections are created through ARM or the proxy, never through the SDK.

### Complete Data Explorer-style host

```tsx
const host = React.useMemo<HostContext>(
  () => ({
    account: connectionStringSession ? undefined : { subscriptionId, resourceGroup, accountName },
    accountSnapshot,
    credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getArmToken()}` },
    authType,
    featureFlags: { enableSDKoperations, partitionKeyDefault },
    transport: {
      mode: "auto",
      dataPlane: createDataPlaneTransport({ client, credentialKind: "key" }),
      mongoProxy,
      proxyTimeoutMs: 120000,
    },
  }),
  [
    /* stable dependencies */
  ],
);
```

## Playground

The development-only playground imports package source directly (React Fast Refresh) and uses in-memory mocks: no
Azure requests and no credentials.

```bash
npm install
npm run dev
```

Open the printed Vite URL and select the `#mongo` page (`http://localhost:<port>/#mongo`). Files are under
`playground/mongo/`:

| File           | Role                                                                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MongoApp.tsx` | Page: host UI, session, account preset, feature flag and mock-behavior controls, the form preview and the inspector (in-memory databases, resource JSON, recorded mock requests).   |
| `Forms.tsx`    | One preview component per workflow; shows the hook plus form pairing (default or legacy layout).                                                                                    |
| `mockHost.ts`  | `createMockSession`: builds a `HostContext` and in-memory ARM (`ArmHttpClient`), SDK (`DataPlaneTransport`) and `MongoProxyTransport` adapters that mutate the same in-memory data. |
| `fixtures.ts`  | Account presets `M1` to `M7`, seed databases and the `AccountSnapshot` builder.                                                                                                     |

**Mock host.** The Portal host uses `mode: "arm"` and an ARM-only mock. The Data Explorer host uses `mode: "auto"` with
ARM, SDK and the Mongo proxy, and one of four sessions: `E` (Entra ID, ARM), `E-RBAC` (Entra ID with Mongo RBAC; ARM,
the proxy request would carry `x-ms-entraid-token`), `E-CS` (connection string: SDK plus connection-string proxy, no ARM
coordinates), `E-SDK` (Entra ID with `enableSDKoperations`: SDK plus proxy). Mock controls: latency (instant, 200 ms,
1500 ms), simulate read 403, simulate write 403, proxy answers 403 (resolves as success), "Reset data".

**Fixtures.** Account presets: `M1` Mongo 4.2 (`EnableMongo`), `M2` 3.2 (kind `MongoDB`, no Sharding choice unless the
flag is on), `M3` `EnableMongo16MBDocumentSupport` (no wildcard checkbox), `M4` serverless, `M5` free tier, `M6` Synapse
Link (analytical store), `M7` 5,000 RU/s total throughput limit. Seed data: `shared_db` (400 RU/s shared, collection
`events`) and `store_db` (collection `orders` with 400 RU/s).

**Trying each form**

1. **New Database:** choose workflow "New Database"; enter an id, submit; the database appears in the inspector. Repeat
   the id to see `AlreadyExists`.
2. **New Collection:** choose "New Collection". Try a new database versus `shared_db` (shows the dedicated throughput
   option) versus `store_db`; switch Unsharded / Sharded (the unsharded 10,000 RU/s limit); switch presets (`M2` hides
   Sharding, `M3` hides the wildcard index, `M4` hides throughput, `M6` shows the analytical store, `M5` shows the
   free-tier banner, `M7` the throughput cap). Under Data Explorer, "Open from database menu" tests `initialDatabaseId`;
   sessions `E-CS` and `E-SDK` send the request through the proxy.
3. **Delete Database / Delete Collection:** under Portal the forms start with pickers; under Data Explorer pick a target
   database (and collection) first; type the id to confirm.
4. Use the layout controls to switch between the default and legacy forms, the theme and the panel width.

## Styling and strings

The forms use Fluent UI v9 tokens, so they follow the surrounding `FluentProvider` theme. Shared styling rules are in
[docs/styling.md](../../docs/styling.md). Mongo-specific parts:

- **Provider keys** (`ResourceCreatorStyles`): `createMongoDatabaseForm`, `createCollectionForm`, `shardKeySetupRow`,
  `deleteMongoDatabaseForm`, `deleteCollectionForm`, and for the legacy forms `legacyCreateMongoDatabaseForm`,
  `legacyCreateCollectionForm`, `legacyDeleteMongoDatabaseForm`, `legacyDeleteCollectionForm`, `shardingField`,
  `shardKeyField`, `wildcardIndexField`. The New Database form reuses `databaseIdField`; the collection forms reuse the
  shared container entries (`containerIdField`, `indexingField`, `analyticalStoreField`, `throughputField`, ...).
- **Slots.** `ShardKeySetupRowStyles`: `root`, `radios`, `input`, `guidance` (and `setupRow`). `ShardKeyFieldStyles`:
  `root`, `hint`, `input`. `ShardingFieldStyles` and `WildcardIndexFieldStyles`: `root`. `CreateCollectionFormStyles`
  has the form chrome slots plus `fields` (`database`, `collectionName`, `throughput`, `shardKey`, `indexing`,
  `analyticalStore`, `wildcardIndex`).
- **Precedence.** Package defaults, then the provider's component entry, then the provider's form `fields` entry, then
  the `styles` prop.
- **Strings.** English strings use "Database" / "Collection" wording. Override with `host.strings`
  (`StringOverrides`); `createTranslator(overrides)`, `mergeStrings(en, overrides)` and `en` are exported, and
  `controller.t` is the translator for the host. Field components take that translator as `t`.

```tsx
const host: HostContext = {
  // ...
  strings: { "setup.databaseName": "Database name" },
};
```

## Headless core

Import from the same path; nothing here needs React.

| Area                | Exports                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host contract       | `HostContext`, `MongoTransportOptions`, `MongoProxyTransport`, `MongoProxyCreateCollectionRequest`, `MongoProxyError`, `HostContextBase`, `TransportOptions`, `DataPlaneTransport`, `ArmHttpClient`, `CredentialProvider`, `TelemetrySink`, `NotificationSink`, `CreatedEvent`, `DeletedEvent`, `DeleteResult`, `DeleteTarget`                                                                                  |
| Service             | `createMongoService(host)` returning `MongoService`: `getAccount`, `listDatabases`, `listContainers`, `getProvisionedThroughput`, `isFirstResourceCreated`, `createDatabase`, `createCollection(input, signal?)`, `checkDeleteSupport`, `deleteDatabase`, `deleteContainer`, `getDeleteFeedbackEligibility`, `collectionTransport`. Also `mongoResourceKind`, `resolveTransport`, `resolveCollectionTransport`. |
| Inputs              | `CreateCollectionInput` (`database: { id, isNew }`, `collectionId`, `shardKey?`, `throughput?`, `hasSharedThroughput`, `wildcardIndex`, `analyticalStorageTtl?`), `CreateDatabaseInput`, `DeleteDatabaseInput`, `DeleteCollectionInput`                                                                                                                                                                         |
| Request builders    | `buildArmCreateCollectionBody(input)` (ARM `properties.resource` with `shardKey: { key: "Hash" }`, wildcard `indexes`, `analyticalStorageTtl`, throughput options), `buildMongoProxyCreateCollectionRequest(input)`, `buildArmCreateDatabaseBody`                                                                                                                                                               |
| ARM paths           | `mongoDatabasesPath`, `mongoDatabasePath`, `mongoCollectionsPath`, `mongoCollectionPath`; `ArmClient`, `createFetchHttpClient`, `DEFAULT_ARM_ENDPOINT`, `DEFAULT_ARM_API_VERSION`                                                                                                                                                                                                                               |
| Form model          | `CollectionFormContext`, `CollectionFormState`, `CollectionFormAction`, `createInitialCollectionFormState`, `collectionFormReducer`, `getCollectionFormView`, `validateCollectionForm`, `buildCreateCollectionInput`, `getDefaultShardKey`; database form model from `databaseForm`                                                                                                                             |
| Account logic       | `isMongoAccount`, `toMongoAccountSnapshot`, `isShardingChoiceSupported`, `isWildcardIndexSupported`, `hasCapability`, `isServerlessAccount`, `isSynapseLinkEnabled`, `hasThroughputCap`, `getDefaultAutoscaleThroughput`, `resolveAnalyticalStorageTtl`                                                                                                                                                         |
| Validation, pricing | `isValidCosmosDbResourceId`, `VALID_COSMOS_DB_ID_INPUT_PATTERN`, `checkThroughputCap`, `getThroughputRangeError`, `computeCostEstimate`, `ManualThroughput`, `AutoPilot`, `FreeTierLimits`, `CollectionCreation`, `Links`                                                                                                                                                                                       |
| Constants           | `MONGO_WILDCARD_INDEXES`, `MongoShardKeyDefaults`, `QuickstartDefaults`, `nextSampleDatabaseId(existingIds)`                                                                                                                                                                                                                                                                                                    |
| Errors              | `ResourceOperationError` (`code`, `status`, `serviceCode`, `partial`, `validationErrors`), `isResourceOperationError`, `getErrorMessage`, `ResourceErrorCode`                                                                                                                                                                                                                                                   |

Non-UI example (create a sharded collection and handle a partial failure):

```ts
import {
  createMongoService,
  isResourceOperationError,
  type CreateCollectionInput,
  type HostContext,
} from "@azure/cosmosdb-resource-components/mongo";

const service = createMongoService(host as HostContext);
const input: CreateCollectionInput = {
  database: { id: "store_db", isNew: false },
  collectionId: "orders",
  shardKey: "customerId",
  throughput: { mode: "autoscale", maxThroughput: 4000 },
  hasSharedThroughput: false,
  wildcardIndex: true,
};
try {
  const event = await service.createCollection(input);
  console.log(event.partitionKeyPaths); // ["customerId"]
} catch (error) {
  if (isResourceOperationError(error) && error.partial?.databaseCreated) {
    // the new database exists; only the collection failed
  }
}
```

## Troubleshooting

| Symptom                                                                                    | Cause (from code)                                                                                                                                                                                                                                      | Fix                                                                                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `NotMongoAccount`                                                                          | The account is not Mongo RU (vCore, Cassandra, Gremlin, Table, NoSQL). Raised when the package converts the ARM account GET.                                                                                                                           | Use the `/mongo` entry only with Mongo RU accounts; supply an `accountSnapshot` with `apiKind: "Mongo"` if the host holds the account. |
| `ArmNotConfigured`                                                                         | An ARM call was needed but `account` is missing, or neither `credentials.getArmAuthorizationHeader` nor `transport.httpClient` is set.                                                                                                                 | Provide `account` and credentials, or an authorizing `httpClient`.                                                                     |
| `DataPlaneNotConfigured`                                                                   | The data plane was needed (`mode: "dataPlane"`, or `"auto"` without `authType: "AAD"` or with `enableSDKoperations`) but `transport.dataPlane` is missing.                                                                                             | Supply `createDataPlaneTransport(...)`, or use `mode: "arm"`.                                                                          |
| `ProxyNotConfigured` on New Collection                                                     | The write transport is not ARM and `transport.mongoProxy` is missing.                                                                                                                                                                                  | Supply a `MongoProxyTransport`, or use ARM with an Entra ID session.                                                                   |
| `UnsupportedAuthForManagement`, or the delete form does nothing (`controller.unsupported`) | The data-plane transport's `credentialKind` is `"aad"`; Entra ID tokens cannot create or delete databases over the data plane.                                                                                                                         | Use ARM, or a key, resource-token or token-provider credential.                                                                        |
| `ProxyRequestFailed`                                                                       | The proxy rejected. `status` and `message` are read from the rejection.                                                                                                                                                                                | Throw `{ status, message }` (or an `Error` with them) from `createCollection`.                                                         |
| `OperationTimedOut` on the proxy path                                                      | `transport.proxyTimeoutMs` elapsed.                                                                                                                                                                                                                    | Raise or remove `proxyTimeoutMs` (no timeout is the Data Explorer default).                                                            |
| `AlreadyExists` before the proxy request                                                   | A data-plane transport is present, so existing databases and collections are checked first (a Data Explorer divergence).                                                                                                                               | Choose another id, or omit `transport.dataPlane` to skip the check.                                                                    |
| Proxy returned 403 but the form reports success                                            | Data Explorer's transport resolves on 403 after posting its `ForbiddenError`; the package reports success for a resolved request.                                                                                                                      | Reject from your `MongoProxyTransport` if you want the form to fail.                                                                   |
| Partial success message after a failed create                                              | ARM path: the new database was created, then the collection `PUT` failed (`error.partial.databaseCreated`).                                                                                                                                            | The form switches to "Use existing" with that database; fix the cause and submit again.                                                |
| Form invalid: shard key required                                                           | Sharded with an empty or whitespace-only key.                                                                                                                                                                                                          | Enter a shard key, or select Unsharded where the choice exists.                                                                        |
| Unsharded throughput error                                                                 | Unsharded collections are limited to 10,000 RU/s.                                                                                                                                                                                                      | Lower the throughput or select Sharded.                                                                                                |
| No Sharding choice, wildcard checkbox or analytical store shown                            | Gated by account capabilities and flags: Sharding needs `EnableMongo` or `enableFixedCollectionWithSharedThroughput`; wildcard needs `EnableMongo` without `EnableMongo16MBDocumentSupport`; analytical store needs Synapse Link and `isEmulator` off. | Check `accountSnapshot.capabilities`, `featureFlags` and `environment.isEmulator`.                                                     |
| Throughput row missing                                                                     | The account is serverless, or the selected database has shared throughput and "Provision dedicated throughput" is off.                                                                                                                                 | Expected; no throughput is sent in these cases.                                                                                        |
| Stale data or a new service on every render                                                | `useMongoService` creates one service per `host` object.                                                                                                                                                                                               | Memoize `host` (`useMemo`).                                                                                                            |
| New Database does not show shared throughput                                               | It is opt-in; Data Explorer never offers it, and it is hidden on serverless accounts.                                                                                                                                                                  | Call `useCreateMongoDatabase(host, { sharedThroughput: true })`; the legacy form never shows it.                                       |
