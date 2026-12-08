# Azure Cosmos DB for NoSQL (`/nosql`)

New Database, New Container, Delete Database and Delete Container for Azure Cosmos DB for NoSQL accounts, as a headless
core, React hooks and Fluent UI v9 forms. This document is enough to integrate the module. Shared guides:
[../../docs/hosts.md](../../docs/hosts.md) (host contract), [../../docs/styling.md](../../docs/styling.md) (styles),
[../../docs/e2e-selectors.md](../../docs/e2e-selectors.md) (test selectors) and
[../../docs/playground.md](../../docs/playground.md) (playground).

## Overview

**Import path:** `@azure/cosmosdb-resource-components/nosql`. It is the only `exports` entry for NoSQL in
`package.json` (`types`, `import` and `default` conditions, plus `typesVersions` for `moduleResolution: "node"`).
There is no root (`.`) entry. `api-extractor/` has a second NoSQL report, `cosmosdb-resource-components-nosql-ui`, built from
`dist/nosql/ui/index.d.ts`; it tracks only the UI surface for API review and is **not** a separate import path. Every
symbol in it is also exported from `/nosql`.

**Layers** (all re-exported from `src/nosql/index.ts`):

| Layer                      | What it gives you                                                                                                                                        | Needs React |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Headless core              | Host contract types, form state/reducer/validation, pricing, request builders, ARM client, `createResourceService`, strings                              | No          |
| Hooks                      | `useCreateDatabase`, `useCreateContainer`, `useDeleteDatabase`, `useDeleteContainer` (+ error-message helpers)                                           | Yes         |
| Fluent UI v9 UI            | Forms, fields, layout primitives, partition key advisor pane, `ResourceCreatorStylesProvider`                                                            | Yes         |
| `createDataPlaneTransport` | Adapter from a host-owned Cosmos DB client (structurally typed as `CosmosClientLike`) to `DataPlaneTransport`; the package never imports `@azure/cosmos` | No          |

Peer dependencies: `react` and `react-dom` (`>=16.14.0 <20`), `@fluentui/react-components` (`^9.54.2`) and
`@fluentui/react-icons` (`^2.0.0`). The package never imports `@azure/cosmos` or Fluent UI v8.

**Supported operations**

| Operation        | Hook                 | Form                  | Legacy (Data Explorer parity) form |
| ---------------- | -------------------- | --------------------- | ---------------------------------- |
| New Database     | `useCreateDatabase`  | `CreateDatabaseForm`  | `LegacyCreateDatabaseForm`         |
| New Container    | `useCreateContainer` | `CreateContainerForm` | `LegacyCreateContainerForm`        |
| Delete Database  | `useDeleteDatabase`  | `DeleteDatabaseForm`  | `LegacyDeleteDatabaseForm`         |
| Delete Container | `useDeleteContainer` | `DeleteContainerForm` | `LegacyDeleteContainerForm`        |

Forms and legacy forms share one hook, one validation and one request; only the layout differs.

**NoSQL specifics**

- Accounts: only `apiKind: "SQL"` accounts are accepted; other kinds fail with `NotNoSqlAccount`.
- Partition keys: hash or hierarchical (up to 3 levels, `MAX_PARTITION_KEY_PATHS`), a legacy hash v1 option
  (`useHashV1`, no hierarchy), partition key guardrails and an opt-in Copilot advisor in `CreateContainerForm`.
- Container policies: unique keys, indexing (free-tier option), analytical store, vector embedding policy
  (`EnableNoSQLVectorSearch`) and full-text policy with stopwords.
- Throughput: autoscale or manual, dedicated vs. database-shared, serverless (no throughput), account throughput cap,
  free tier and cost estimates (`portalEnv: "mooncake"` selects RMB pricing).
- Opt-in database shared throughput on `useCreateDatabase` (`sharedThroughput: true`).
- Quick start: `useCreateContainer(host, { isQuickstart: true })` pre-fills a sample database and container and shows a
  four-step tour in `CreateContainerForm`.

## Quick start

```tsx
import * as React from "react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import {
  CreateContainerForm,
  createDataPlaneTransport,
  useCreateContainer,
  type HostContext,
} from "@azure/cosmosdb-resource-components/nosql";

// Portal-style host: ARM only. Keep `host` referentially stable; the hook builds one service per host object.
const useHost = (getToken: () => Promise<string>): HostContext =>
  React.useMemo<HostContext>(
    () => ({
      account: { subscriptionId: "<sub>", resourceGroup: "<rg>", accountName: "<account>" },
      transport: { mode: "arm" },
      credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
    }),
    [getToken],
  );

export const NewContainerPane = ({ getToken, close }: { getToken: () => Promise<string>; close(): void }) => {
  const host = useHost(getToken);
  const controller = useCreateContainer(host, { onCreated: () => close() });
  return (
    <FluentProvider theme={webLightTheme}>
      <CreateContainerForm controller={controller} onCancel={close} />
    </FluentProvider>
  );
};

// Data Explorer-style host: the host's own Cosmos client carries credentials, endpoint and proxy.
// const host: HostContext = {
//   accountSnapshot, authType: "MasterKey",
//   transport: { mode: "auto", dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }) },
// };
```

The host supplies the `FluentProvider` and the pane chrome (side panel, context pane). The forms fill their container
(`height: 100%`).

## Components

All components are exported from `@azure/cosmosdb-resource-components/nosql`. Every form and field also accepts an
optional `styles` prop (class names per slot) and reads its entry from `ResourceCreatorStylesProvider`.

### Forms

#### `CreateContainerForm`

The New Container form in the "Recommended setup" design: database and container name, a setup card with the
Throughput row (summary, **Change**, editor) and the Partition key row (guardrails, hierarchical levels, Copilot), and
**Additional container settings . Optional** (unique keys, analytical store, indexing, vector and full-text policy,
legacy SDK). The footer is **Cancel** and **Review + create** (the submit button; there is no separate review step).
Partition keys that the guardrails flag as errors block creation. A serverless account has no Throughput row.

| Prop                  | Type                                        | Required | Why it is needed                                                                                                                            |
| --------------------- | ------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller`          | `CreateContainerController`                 | Yes      | From `useCreateContainer`; supplies state, view, errors, `dispatch`, `submit`, translator and load/submit status.                           |
| `onCancel`            | `() => void`                                | No       | Shows a Cancel button when supplied; use it to close the host pane.                                                                         |
| `onAdvancedExpand`    | `() => void`                                | No       | Called when "Additional container settings" opens (Data Explorer traces this).                                                              |
| `assist`              | `PartitionKeyAssist`                        | No       | Configures partition key help: Copilot pane, advisor provider, VS Code link. Default `{}` (Copilot hidden).                                 |
| `throughputOptions`   | `ThroughputDisplayOptions`                  | No       | `showCostDisclaimer` and `showCapacityCalculatorLink` show items the design hides by default.                                               |
| `onAdvisorOpenChange` | `(open: boolean) => void`                   | No       | Lets the host widen its panel (about 440px) while the inline Copilot pane is open.                                                          |
| `onAdvisorEvent`      | `(event: PartitionKeyAdvisorEvent) => void` | No       | Copilot pane telemetry: phases and scenario ids only, never the text.                                                                       |
| `styles`              | `CreateContainerFormStyles`                 | No       | Class names per slot (`root`, `body`, `messageBar`, `spinner`, `footer`, `status`, `layout`, `formColumn`) and `fields.*` for child fields. |

`PartitionKeyAssist`:

| Field               | Type                            | Why it exists                                                                                                                                                          |
| ------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `copilot`           | `"built-in" \| "host" \| false` | `"built-in"` opens the package pane; `"host"` calls `onOpenCopilot` (it must be set); `false` (default) hides Check with Copilot. A provider alone does not enable it. |
| `advisorProvider`   | `PartitionKeyAdvisorProvider`   | Recommendation source for the built-in pane. Default: local rule-based advisor (no network).                                                                           |
| `onOpenCopilot`     | `(request) => void`             | Used with `copilot: "host"`; receives `currentPaths`, `containerId`, `databaseId`.                                                                                     |
| `vsCodeAdvisorHref` | `string \| false`               | "Open in VS Code" menu item and help footer target. Default `DEFAULT_VSCODE_ADVISOR_HREF`; `false` hides both.                                                         |
| `copilotIcon`       | `React.ReactElement`            | Host Copilot logo; default is a sparkle icon.                                                                                                                          |
| `advisorTitle`      | `string`                        | Pane title (default "Copilot").                                                                                                                                        |
| `advisorBadge`      | `string \| false`               | Pane badge (default "Preview"); `false` hides it.                                                                                                                      |
| `advisorLayout`     | `"inline" \| "overlay"`         | `"inline"` (default) opens beside the form; in containers narrower than 680px the pane replaces the form. `"overlay"` opens over the form.                             |

```tsx
import {
  CreateContainerForm,
  useCreateContainer,
  type PartitionKeyAdvisorProvider,
} from "@azure/cosmosdb-resource-components/nosql";

const advisorProvider: PartitionKeyAdvisorProvider = {
  recommend: (request, signal) => myBackend.recommendPartitionKey(request, signal),
};

const controller = useCreateContainer(host, { initialDatabaseId, onCreated: () => closePane() });
<CreateContainerForm
  controller={controller}
  onCancel={closePane}
  assist={{ copilot: "built-in", advisorProvider /* copilot: "host", onOpenCopilot, vsCodeAdvisorHref: false */ }}
  onAdvisorOpenChange={(open) => setPaneWidth(open ? 910 : 470)}
  onAdvisorEvent={(event) => telemetry.track(event)}
/>;
```

Guardrails: `assessPartitionKey()` checks the first path. An empty key, a time-like or sequential key, or a
low-cardinality key (`type`, `status`, `category`, `region`, ...) blocks creation; `/id` and other keys show success; a
final `/id` level shows a warning. Feedback appears on blur or submit. After a failed submit the form opens a collapsed
throughput editor, hierarchical section or additional settings that hold an error and focuses the first invalid
control. The throughput editor's **Done** stays open while the value is out of range.

Copilot is hidden by default. Hosts that relied on the old default pane (including those supplying only an
`advisorProvider`) must set `copilot: "built-in"`. Disabling an open pane closes it and cancels any in-flight
recommendation. The default provider is local and rule-based, so the text never leaves the browser.

#### `CreateDatabaseForm`

The New Database form: database name with an inline error or warning callout, error and free-tier banners, and a
Cancel / **Review + create** footer. With database shared throughput enabled it also renders the "Share throughput
across containers" field.

| Prop               | Type                              | Required | Why it is needed                                                                                                                                           |
| ------------------ | --------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controller`       | `CreateDatabaseController`        | Yes      | From `useCreateDatabase`; its `sharedThroughput` field state renders when the hook opted in.                                                               |
| `onCancel`         | `() => void`                      | No       | Shows a Cancel button when supplied.                                                                                                                       |
| `autoFocus`        | `boolean`                         | No       | Focuses the name input once the form is ready (Data Explorer's panel does).                                                                                |
| `sharedThroughput` | `SharedDatabaseThroughputOptions` | No       | Host-controlled shared throughput; overrides the controller's. The hook does not read it, so use it with a host-owned controller (prefer the hook option). |
| `styles`           | `CreateDatabaseFormStyles`        | No       | Slots `root body messageBar spinner footer status`; `fields.databaseId` goes to the name field.                                                            |

`SharedDatabaseThroughputOptions`: `value` (`ThroughputSetting | undefined`: `undefined` = none,
`{ mode: "manual", throughput }`, `{ mode: "autoscale", maxThroughput }`), `onChange`, optional `disabled` (all
controls), `autoscaleAvailable` (default true; `false` disables only the autoscale option without rewriting the
value), `errorMessage` (already translated, shown without package validation), `minRu`, `maxRu` (host bounds; submit
validation stays host-owned) and `label` (localized checkbox text). Checking the box selects manual 400 RU/s; switching
to autoscale selects 1,000 RU/s; a blank input emits `NaN`.

```tsx
import { CreateDatabaseForm, useCreateDatabase } from "@azure/cosmosdb-resource-components/nosql";

// Hook-owned value (recommended)
const controller = useCreateDatabase(host, { sharedThroughput: true, onCreated });
<CreateDatabaseForm controller={controller} onCancel={closePane} autoFocus />;

// Host-owned value
<CreateDatabaseForm
  controller={controller}
  sharedThroughput={{ value: throughput, onChange: setThroughput, disabled: busy, errorMessage: throughputError }}
/>;
```

#### `DeleteDatabaseForm` and `DeleteContainerForm`

A warning callout, a **Resource to delete** card with the id and a Copy button, the type-to-confirm input (natively
`required`; a mismatch shows under it), the optional feedback box and a Cancel / **Delete** footer. Each id the host did
not pass to the hook shows a picker first; picker and service errors stay in the banner with Retry.

| Prop         | Type                                                     | Required | Why it is needed                                                                                   |
| ------------ | -------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `controller` | `DeleteDatabaseController` / `DeleteContainerController` | Yes      | From `useDeleteDatabase` / `useDeleteContainer`; holds pickers, confirmation, feedback and submit. |
| `onCancel`   | `() => void`                                             | No       | Shows a Cancel button when supplied.                                                               |
| `styles`     | `DeleteFormStyles`                                       | No       | Chrome slots plus `fields.*` (pickers, `target` row, `confirmId`, `feedback`).                     |

```tsx
import { DeleteContainerForm, useDeleteContainer } from "@azure/cosmosdb-resource-components/nosql";

const controller = useDeleteContainer(host, { databaseId, containerId, onDeleted: () => closePane() });
<DeleteContainerForm controller={controller} onCancel={closePane} />;
```

### Legacy (Data Explorer parity) forms

These keep Data Explorer's panels: the same fields, order, strings, validation, element ids and `data-test` hooks, and
an OK / Cancel footer, using the same hooks as the forms above. Element ids kept include `database-id`, `newDatabaseId`,
`collectionId`, `addCollection-partitionKeyValue`, `autoscaleRUValueField`, `Autoscale-input`, `Manual-input` and
`confirmDatabaseId`, plus `data-test="Panel/OkButton"`. While a request runs the submit button is disabled and a
visually hidden `aria-live` region announces "Loading".

#### `LegacyCreateContainerForm`

| Prop               | Type                              | Required | Why it is needed                                                                                        |
| ------------------ | --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `controller`       | `CreateContainerController`       | Yes      | From `useCreateContainer`.                                                                              |
| `onCancel`         | `() => void`                      | No       | Shows a Cancel button when supplied.                                                                    |
| `onAdvancedExpand` | `() => void`                      | No       | Called when the Advanced section opens (Data Explorer traces `ExpandAddCollectionPaneAdvancedSection`). |
| `styles`           | `LegacyCreateContainerFormStyles` | No       | Chrome slots plus `accordion`, `vectorSection`; `fields.*` per field it renders.                        |

```tsx
import { LegacyCreateContainerForm, useCreateContainer } from "@azure/cosmosdb-resource-components/nosql";

const controller = useCreateContainer(host, { onCreated: closePane });
<LegacyCreateContainerForm controller={controller} onCancel={closePane} />;
```

#### `LegacyCreateDatabaseForm`

| Prop         | Type                             | Required | Why it is needed                                                |
| ------------ | -------------------------------- | -------- | --------------------------------------------------------------- |
| `controller` | `CreateDatabaseControllerOf`     | Yes      | From `useCreateDatabase` (id only; no shared throughput field). |
| `onCancel`   | `() => void`                     | No       | Shows a Cancel button when supplied.                            |
| `autoFocus`  | `boolean`                        | No       | Focuses the database id input once ready (Data Explorer does).  |
| `styles`     | `LegacyCreateDatabaseFormStyles` | No       | Chrome slots; `fields.databaseId` goes to the id field.         |

```tsx
<LegacyCreateDatabaseForm controller={useCreateDatabase(host, { onCreated })} onCancel={closePane} autoFocus />
```

#### `LegacyDeleteDatabaseForm` and `LegacyDeleteContainerForm`

Read-only id with Copy, type the id to confirm, OK. Props mirror the recommended delete forms.

| Prop         | Type                                                         | Required | Why it is needed                                                           |
| ------------ | ------------------------------------------------------------ | -------- | -------------------------------------------------------------------------- |
| `controller` | `DeleteDatabaseControllerOf` / `DeleteContainerControllerOf` | Yes      | From `useDeleteDatabase` / `useDeleteContainer`.                           |
| `onCancel`   | `() => void`                                                 | No       | Shows a Cancel button when supplied.                                       |
| `styles`     | `LegacyDeleteFormStyles`                                     | No       | Chrome slots; `fields.*` (pickers, `copyableId`, `confirmId`, `feedback`). |

```tsx
<LegacyDeleteDatabaseForm controller={useDeleteDatabase(host, { databaseId, onDeleted })} onCancel={closePane} />
```

### Quickstart tour

There is no public `QuickstartTour` component in `/nosql`. The tour is part of `CreateContainerForm`: it renders when
the controller's context has `isQuickstart` (set by `useCreateContainer(host, { isQuickstart: true })`), until the user
dismisses it, and it is hidden while the built-in Copilot pane is open. It has four steps (database, container name,
partition key, create) anchored on `[data-testid="database-field-div"]`, `#collectionId`,
`#addCollection-partitionKeyValue` and `[data-testid="form-submit"]`. Its copy is under `createContainer.quickstart.*`.

```tsx
const controller = useCreateContainer(host, { isQuickstart: true, onCreated });
<CreateContainerForm controller={controller} onCancel={closePane} />;
```

`isQuickstart` pre-fills a new sample database (`QuickstartDefaults.databaseId`, or the next free one from
`getQuickstartDatabaseId`) and container (`QuickstartDefaults.containerId`) unless `initialDatabaseId` preselects a
database. The created event's `partitionKeyPaths` lets the host decide whether to seed sample data.

### `PartitionKeyAdvisorPane`

The Copilot pane `CreateContainerForm` renders: describe the workload or pick a scenario, get a key with assumptions,
_Why_ and _Watch for_, then **Use this key**. Use it directly when composing your own container form.

| Prop                     | Type                                                     | Required | Why it is needed                                                                                         |
| ------------------------ | -------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `t`                      | `Translate`                                              | Yes      | Strings (`partitionKeyAdvisor.*`).                                                                       |
| `icon`                   | `React.ReactElement`                                     | Yes      | Logo in the header.                                                                                      |
| `title`                  | `string`                                                 | No       | Header title (default "Copilot").                                                                        |
| `badge`                  | `string \| false`                                        | No       | Header badge (default "Preview"); `false` hides it.                                                      |
| `provider`               | `PartitionKeyAdvisorProvider`                            | Yes      | Produces recommendations; must honour the `AbortSignal`.                                                 |
| `getRequestContext`      | `() => Omit<PartitionKeyAdvisorRequest, "description">`  | Yes      | Form context (`currentPaths`, `containerId`, `databaseId`) sent with every request.                      |
| `description`            | `string`                                                 | Yes      | Controlled so the text survives closing and reopening the pane.                                          |
| `onDescriptionChange`    | `(description: string) => void`                          | Yes      | Updates the controlled description.                                                                      |
| `recommendation`         | `PartitionKeyRecommendation`                             | No       | Controlled current recommendation.                                                                       |
| `onRecommendationChange` | `(r: PartitionKeyRecommendation \| undefined) => void`   | Yes      | Stores or clears the recommendation.                                                                     |
| `getApplyBlockedReason`  | `(r: PartitionKeyRecommendation) => string \| undefined` | No       | Why a key cannot be applied (e.g. hierarchical key with the legacy SDK option); disables Use.            |
| `onApply`                | `(r: PartitionKeyRecommendation) => void`                | Yes      | Called on **Use this key**; typically dispatch `setPartitionKeyPaths`.                                   |
| `onClose`                | `() => void`                                             | Yes      | Closes the pane.                                                                                         |
| `onEvent`                | `(event: PartitionKeyAdvisorEvent) => void`              | No       | Telemetry: `phase` (`open`, `recommend`, `recommendError`, `apply`, `close`) and optional `scenario` id. |
| `styles`                 | `PartitionKeyAdvisorPaneStyles`                          | No       | Slot class names.                                                                                        |

```tsx
import {
  PartitionKeyAdvisorPane,
  createRuleBasedPartitionKeyAdvisor,
  type PartitionKeyRecommendation,
} from "@azure/cosmosdb-resource-components/nosql";
import { SparkleRegular } from "@fluentui/react-icons";

const provider = React.useMemo(() => createRuleBasedPartitionKeyAdvisor(controller.t), [controller.t]);
const [description, setDescription] = React.useState("");
const [recommendation, setRecommendation] = React.useState<PartitionKeyRecommendation>();

<PartitionKeyAdvisorPane
  t={controller.t}
  icon={<SparkleRegular />}
  provider={provider}
  getRequestContext={() => ({
    currentPaths: controller.state?.partitionKeyPaths ?? [],
    containerId: "",
    databaseId: "",
  })}
  description={description}
  onDescriptionChange={setDescription}
  recommendation={recommendation}
  onRecommendationChange={setRecommendation}
  onApply={(r) => controller.dispatch({ type: "setPartitionKeyPaths", paths: r.paths })}
  onClose={() => setOpen(false)}
/>;
```

### Fields for custom forms

Every field is a controlled component (values in, callbacks out) and can be placed inside `FormFrame`. The reference
compositions are `src/nosql/ui/forms/CreateContainerForm.tsx` and `src/nosql/ui/legacy/CreateContainerForm.tsx`.
Fields that take `t` accept `controller.t`. Every field also takes `styles`.

| Form          | Fields                                                                                                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New Database  | `NameField` (legacy: `LegacyDatabaseIdField`)                                                                                                                                                                                                                                     |
| New Container | `DatabaseField`, `NameField`, `ThroughputSetupRow`, `PartitionKeySetupRow`, `UniqueKeysField`, `CheckboxField`, `IndexingField`, `VectorPolicyField`, `FullTextPolicyField` (with `StopwordSettings`), `LegacySdkField`, `PartitionKeyAdvisorPane`                                |
| Legacy        | `LegacyDatabaseSelectField`, `LegacyContainerIdField`, `IndexingField`, `LegacyPartitionKeyField`, `LegacyDedicatedThroughputField`, `LegacyThroughputField`, `LegacyUniqueKeysField`, `LegacyAnalyticalStoreField`, `VectorPolicyField`, `FullTextPolicyField`, `LegacySdkField` |
| Delete        | `ResourcePickerField`, `SetupRow`, `NameField`, `DeleteFeedbackField` (legacy: `LegacyCopyableIdField`, `LegacyConfirmIdField`)                                                                                                                                                   |

The old unprefixed names (`ThroughputField`, `DatabaseSelectField`, `ContainerIdField`, `DatabaseIdField`,
`DedicatedThroughputField`, `AnalyticalStoreField`, `ConfirmIdField`, `CopyableIdField`, `PartitionKeyField`) remain
exported as deprecated aliases of the `Legacy*` components.

Composition sample (legacy fields inside `FormFrame`):

```tsx
import {
  FormFrame,
  LegacyContainerIdField,
  LegacyPartitionKeyField,
  useCreateContainer,
} from "@azure/cosmosdb-resource-components/nosql";

const controller = useCreateContainer(host, { onCreated });
const { state, dispatch, t } = controller;
<FormFrame
  t={t}
  noValidate
  submitDisabled={controller.status !== "ready" || controller.isExecuting}
  isExecuting={controller.isExecuting}
  onSubmit={() => void controller.submit()}
>
  {state && (
    <>
      <LegacyContainerIdField
        t={t}
        value={state.containerId}
        onChange={(value) => dispatch({ type: "setContainerId", value })}
      />
      <LegacyPartitionKeyField
        t={t}
        paths={state.partitionKeyPaths}
        errorMessages={[]}
        showDefaultSubtext={false}
        allowSubPartitionKeys={!state.useHashV1}
        canAddPath={!!controller.view?.canAddPartitionKeyPath}
        onPathChange={(index, value) => dispatch({ type: "setPartitionKeyPath", index, value })}
        onAddPath={() => dispatch({ type: "addPartitionKeyPath" })}
        onRemovePath={(index) => dispatch({ type: "removePartitionKeyPath", index })}
      />
    </>
  )}
</FormFrame>;
```

#### `PartitionKeySetupRow`

The Partition key row: key input, **Check with Copilot**, guardrail feedback, _Hierarchical partition key_ disclosure
and _Open in VS Code_.

| Prop                       | Type                                     | Required | Why it is needed                                                                                       |
| -------------------------- | ---------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `t`                        | `Translate`                              | Yes      | Strings.                                                                                               |
| `paths`                    | `string[]`                               | Yes      | First entry is the key, then hierarchical levels; a trailing `/id` is the "final /id" level.           |
| `feedback`                 | `PartitionKeyFeedback`                   | No       | Callout under the key input (`severity`, `title`, `message`), already filtered for timing by the form. |
| `levelErrors`              | `Array<string \| undefined>`             | Yes      | Errors per hierarchical level by path index (index 0 ignored).                                         |
| `allowHierarchical`        | `boolean`                                | Yes      | `false` hides the hierarchical section (legacy SDK, hash v1).                                          |
| `hierarchicalOpen`         | `boolean`                                | Yes      | Controlled open state of the hierarchical section.                                                     |
| `onHierarchicalOpenChange` | `(open: boolean) => void`                | Yes      | Updates it.                                                                                            |
| `showDefaultSubtext`       | `boolean`                                | Yes      | Data Explorer's "default partition key" subtext (feature flag).                                        |
| `onPathChange`             | `(index: number, value: string) => void` | Yes      | A path was edited.                                                                                     |
| `onPathsChange`            | `(paths: string[]) => void`              | Yes      | Levels were added, removed or toggled as a set.                                                        |
| `onKeyBlur`                | `() => void`                             | Yes      | Lets the form reveal feedback on blur.                                                                 |
| `onStructureChange`        | `() => void`                             | No       | Structural changes hide the callout until the next blur or submit.                                     |
| `copilot`                  | `PartitionKeySetupRowCopilot`            | No       | `{ icon, onOpen, buttonRef? }`; omit to hide Check with Copilot.                                       |
| `vsCodeHref`               | `string`                                 | No       | "Open in VS Code" target; omitted hides the menu item and help footer.                                 |
| `inputRef`                 | `React.Ref<HTMLInputElement>`            | No       | Focus target for error handling.                                                                       |

```tsx
<PartitionKeySetupRow
  t={t}
  paths={state.partitionKeyPaths}
  levelErrors={[]}
  allowHierarchical={!state.useHashV1}
  hierarchicalOpen={open}
  onHierarchicalOpenChange={setOpen}
  showDefaultSubtext={false}
  onPathChange={(index, value) => dispatch({ type: "setPartitionKeyPath", index, value })}
  onPathsChange={(paths) => dispatch({ type: "setPartitionKeyPaths", paths })}
  onKeyBlur={() => setShowFeedback(true)}
/>
```

#### `ThroughputSetupRow`

The Throughput row: summary, cost estimate, **Change** and the Autoscale / Manual editor (shared-database variant
included).

| Prop                                                  | Type                                | Required | Why it is needed                                                                           |
| ----------------------------------------------------- | ----------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| `t`                                                   | `(key, values?) => string`          | Yes      | Strings (`controller.t` works).                                                            |
| `mode`, `value`                                       | `"autoscale" \| "manual"`, `number` | Yes      | Current throughput setting.                                                                |
| `costEstimate`                                        | `CostEstimate`                      | No       | Shown as the estimate line (`view.costEstimate`).                                          |
| `editing`, `onEditingChange`                          | `boolean`, `(editing) => void`      | Yes      | Controlled editor open state.                                                              |
| `rangeError`                                          | `string`                            | No       | RU range error; shown after **Done** or once `showErrors` is set.                          |
| `blockingError`                                       | `string`                            | No       | Shown even while collapsed (e.g. throughput cap).                                          |
| `showErrors`                                          | `boolean`                           | Yes      | Form-level submit attempted: show every pending error.                                     |
| `requiresCostAcknowledgement`                         | `boolean`                           | Yes      | Whether the cost acknowledgement checkbox applies (`view.requiresCostAcknowledgement`).    |
| `isCostAcknowledged`, `onCostAcknowledgedChange`      | `boolean`, `(v) => void`            | Yes      | Checkbox state.                                                                            |
| `costAcknowledgementText`, `costAcknowledgementError` | `string`                            | No       | Checkbox label and the missing-acknowledgement error.                                      |
| `freeTierHint`                                        | `string`                            | No       | Free-tier note under the RU input.                                                         |
| `shared`                                              | `SharedThroughputOptions`           | No       | `{ databaseId, dedicated, onDedicatedChange }` for an existing shared-throughput database. |
| `maxRu`                                               | `number`                            | No       | Autoscale upper bound; unbounded by default.                                               |
| `showCostDisclaimer`, `showCapacityCalculatorLink`    | `boolean`                           | No       | Optional extras (hidden by default).                                                       |
| `onModeChange`, `onValueChange`                       | callbacks                           | Yes      | Mode (`setThroughputMode` needs `defaultAutoscaleThroughput`) and RU value changes.        |

#### `DatabaseField`

| Prop                                     | Type                            | Required | Why it is needed                                      |
| ---------------------------------------- | ------------------------------- | -------- | ----------------------------------------------------- |
| `t`                                      | `(key, values?) => string`      | Yes      | Strings.                                              |
| `mode`, `onModeChange`                   | `"new" \| "existing"`, callback | Yes      | Create new / Use existing toggle.                     |
| `newDatabaseId`, `onNewDatabaseIdChange` | `string`, callback              | Yes      | New database name.                                    |
| `selectedDatabaseId`, `onSelectDatabase` | `string`, callback              | Yes      | Existing database selection.                          |
| `databases`                              | `ReadonlyArray<{ id: string }>` | Yes      | Options of the existing-database dropdown.            |
| `error`, `warning`                       | `FieldError`                    | No       | Inline callout (error wins; warning is non-blocking). |
| `autoFocus`, `onBlur`, `inputRef`        |                                 | No       | Focus handling.                                       |

#### `NameField`

| Prop                                        | Type                        | Required | Why it is needed                                                             |
| ------------------------------------------- | --------------------------- | -------- | ---------------------------------------------------------------------------- |
| `id`, `label`                               | `string`                    | Yes      | Element id and label.                                                        |
| `value`, `onChange`                         | `string`, `(value) => void` | Yes      | Controlled value.                                                            |
| `info`, `helper`, `placeholder`, `required` | `string` / `boolean`        | No       | Tooltip, helper text, placeholder, required marker.                          |
| `error`, `warning`                          | `FieldError`                | No       | Inline callout; warning shows only when there is no error.                   |
| `nativeRequired`                            | `boolean`                   | No       | Sets native `required` (delete confirmation keeps the browser's validation). |
| `dataTest`                                  | `string`                    | No       | `data-test` hook on the input.                                               |
| `ignorePasswordManagers`                    | `boolean`                   | No       | Asks password managers not to offer autofill.                                |
| `autoFocus`, `onBlur`, `inputRef`           |                             | No       | Focus handling.                                                              |

#### `UniqueKeysField`

| Prop                                     | Type                         | Required | Why it is needed                                               |
| ---------------------------------------- | ---------------------------- | -------- | -------------------------------------------------------------- |
| `t`                                      | `Translate`                  | Yes      | Strings.                                                       |
| `keys`                                   | `string[]`                   | Yes      | Unique key path rows.                                          |
| `onKeyChange`, `onAddKey`, `onRemoveKey` | callbacks (`index`, `value`) | Yes      | Edit rows (`setUniqueKey`, `addUniqueKey`, `removeUniqueKey`). |

`LegacyUniqueKeysField` has the same props.

#### `IndexingField`, `CheckboxField`, `LegacySdkField`

| Component        | Props                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `IndexingField`  | `t`, `enabled`, `onChange(enabled)`: the free-tier indexing choice (shown when `view.showIndexingOptions`).                     |
| `CheckboxField`  | `label`, `checked`, `onChange(checked)` required; `id`, `description` optional. Used for analytical store.                      |
| `LegacySdkField` | `t`, `checked`, `onChange(checked)`: hash v1 partition keys (no hierarchical or large partition keys); dispatch `setUseHashV1`. |

#### `VectorPolicyField`

| Prop       | Type                                        | Required | Why it is needed                                                     |
| ---------- | ------------------------------------------- | -------- | -------------------------------------------------------------------- |
| `t`        | `Translate`                                 | Yes      | Strings.                                                             |
| `entries`  | `VectorEmbeddingEntry[]`                    | Yes      | Vector embedding rows (`state.vectorEntries`).                       |
| `onChange` | `(entries: VectorEmbeddingEntry[]) => void` | Yes      | Dispatch `setVectorEntries`. Show only when `view.showVectorPolicy`. |

#### `FullTextPolicyField` and `StopwordSettings`

| Prop (`FullTextPolicyField`) | Type                                                     | Required | Why it is needed                                                                                  |
| ---------------------------- | -------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `t`                          | `Translate`                                              | Yes      | Strings.                                                                                          |
| `policy`                     | `FullTextPolicy`                                         | Yes      | Current policy (`state.fullTextPolicy`).                                                          |
| `onChange`                   | `(policy, isValid: boolean) => void`                     | Yes      | The editor reports validity (it applies extra rules while editing); dispatch `setFullTextPolicy`. |
| `languageOptions`            | `Array<{ value: string; label: FullTextLanguageLabel }>` | Yes      | From `view.fullTextLanguages` (`getFullTextLanguageOptions(account)`).                            |

`StopwordSettings` (used inside the full-text field): `t`, `label`, `language`, `packageName`, `spec`
(`FullTextAnalysisSpec`), `onChange(spec)`, `disabled` required; `description`, `inheritedFilters` optional.

#### Delete fields

| Component               | Required props                                                                                                 | Optional props                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `ResourcePickerField`   | `id`, `label`, `placeholder`, `emptyText`, `loadingText`, `picker` (`PickerState`), `disabled`, `onSelect(id)` | `value`                                                                                       |
| `DeleteFeedbackField`   | `id`, `title`, `reason`, `value`, `onChange(value)`                                                            | `aside`, `maxLength` (default `DELETE_FEEDBACK_MAX_LENGTH`), `characterCount`, `limitReached` |
| `LegacyConfirmIdField`  | `id`, `label`, `value`, `autoFocus`, `onChange(value)`                                                         | `dataTest`                                                                                    |
| `LegacyCopyableIdField` | `t`, `id`, `label`, `value`                                                                                    |                                                                                               |

#### Legacy container fields

| Component                        | Props                                                                                                                                                                                                                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LegacyDatabaseIdField`          | `t`, `value`, `onChange`; optional `errorMessage`, `warningMessage`, `autoFocus`.                                                                                                                                                                                                                          |
| `LegacyDatabaseSelectField`      | `t`, `mode`, `newDatabaseId`, `selectedDatabaseId`, `databases`, `onModeChange`, `onNewDatabaseIdChange`, `onSelectDatabase`; optional `errorMessage`, `warningMessage`, `autoFocus`.                                                                                                                      |
| `LegacyContainerIdField`         | `t`, `value`, `onChange`; optional `errorMessage`.                                                                                                                                                                                                                                                         |
| `LegacyPartitionKeyField`        | `t`, `paths`, `errorMessages` (per path), `showDefaultSubtext`, `allowSubPartitionKeys` (`false` hides "Add hierarchical partition key"), `canAddPath`, `onPathChange`, `onAddPath`, `onRemovePath`.                                                                                                       |
| `LegacyDedicatedThroughputField` | `t`, `checked`, `onChange(checked)`.                                                                                                                                                                                                                                                                       |
| `LegacyThroughputField`          | `t`, `resourceLabel`, `mode`, `value`, `isSharded` (NoSQL is always sharded), `requiresCostAcknowledgement`, `isCostAcknowledged`, `showFreeTierExceedThroughputTooltip`, `onModeChange`, `onValueChange`, `onCostAcknowledgedChange`; optional `costEstimate`, `costAcknowledgementText`, `errorMessage`. |
| `LegacyAnalyticalStoreField`     | `t`, `enabled`, `onChange(enabled)`.                                                                                                                                                                                                                                                                       |

### Layout primitives

Exported so hosts can compose their own forms in the same design. Required props are in bold.

| Component               | Props                                                                                                                                                                                                                             | Purpose                                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `FormFrame`             | **`t`, `noValidate`, `submitDisabled`, `isExecuting`, `onSubmit`**; `testId`, `onCancel`, `submitLabel` (default "OK"), `executingLabel`, `footerLayout` (`"start"` default, `"end"`), `styles`, `children`                       | Form element, banner area, footer (submit, Cancel) and progress status. `noValidate: false` keeps native validation (delete confirmation). |
| `FormSection`           | `title`, `divider` (default true), `testId`, `styles`                                                                                                                                                                             | Section with optional heading and separator.                                                                                               |
| `SetupCard`, `SetupRow` | `SetupRow`: **`label`**; `summary`, `note`, `action` (`SetupRowAction`: `label`, `editingLabel`, `editing`, `onEdit`, `ariaLabel`), `actionElement`, `status`, `editorId`, `alwaysOpen`, `actionRef`, `testId`, children = editor | The "Recommended setup" card and its Summary, Change, editor, Done rows.                                                                   |
| `CollapsibleSection`    | **`title`, `open`, `onOpenChange`**; `aside` (e.g. "Optional"), `marker`, `divider`, `id`                                                                                                                                         | Disclosure used for additional settings and hierarchical keys.                                                                             |
| `ValidationCallout`     | **`severity`** (`ValidationSeverity`), **`title`**; `message`, `id`, `testId`                                                                                                                                                     | Status-coloured inline message under a field.                                                                                              |
| `AssistButton`          | **`label`, `onClick`, `menuLabel`, `items`** (`AssistMenuItem[]`: `key`, `label`, `description`, `icon`, `href`, `onClick`); `icon`, `buttonRef`                                                                                  | Split button (Check with Copilot). Without items it renders a plain button.                                                                |
| `HelpFooter`            | **`lead`, `text`, `linkLabel`, `href`**                                                                                                                                                                                           | "Need more detailed help?" footer (default VS Code link: `DEFAULT_VSCODE_ADVISOR_HREF`).                                                   |

### `ResourceCreatorStylesProvider`

Supplies class names to every package component below it; see [Styling and strings](#styling-and-strings).

| Prop       | Type                    | Required | Why it is needed                                                   |
| ---------- | ----------------------- | -------- | ------------------------------------------------------------------ |
| `styles`   | `ResourceCreatorStyles` | Yes      | Class names keyed by component entry (e.g. `createContainerForm`). |
| `children` | `React.ReactNode`       | No       | The forms and fields to style.                                     |

```tsx
import { ResourceCreatorStylesProvider } from "@azure/cosmosdb-resource-components/nosql";

<ResourceCreatorStylesProvider styles={{ createContainerForm: { body: classes.body } }}>
  <CreateContainerForm controller={controller} />
</ResourceCreatorStylesProvider>;
```

`useResourceCreatorStyles()` returns the current styles object.

## Hooks

All hooks take a `HostContext` as first argument. Keep `host` referentially stable (for example `useMemo`): each hook
creates one `ResourceService` per host object and reloads when it changes. Every create hook emits a telemetry `open`
event once per mount and aborts an in-flight submit on unmount.

### `useCreateContainer`

```ts
useCreateContainer(host: HostContext, options?: UseCreateContainerOptions): CreateContainerController
```

| Option              | Type                            | Why it exists                                                            |
| ------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| `initialDatabaseId` | `string`                        | Preselects an existing database (Data Explorer's database context menu). |
| `isQuickstart`      | `boolean`                       | Pre-fills the sample database/container and enables the tour.            |
| `onCreated`         | `(event: CreatedEvent) => void` | Called after a successful create; refresh the tree and close the pane.   |

Returns `CreateContainerController`: `status` (`"loading" | "ready" | "error"`), `loadError`, `reload()`, `t`,
`context`, `isFirstResourceCreated` (free-tier accounts only), `state`, `view`, `errors` (set once
`status === "ready"`), `dispatch(action: ContainerFormAction)`, `submitAttempted`, `isExecuting`, `submitError`,
`submit(): Promise<CreatedEvent | undefined>`.

On load it reads the account, databases with offers, the provisioned total (only when the account has a throughput cap)
and the free-tier first-resource flag. If a new database was created but the container failed, the hook switches the
form to "Use existing" with that database selected so a retry only creates the container, and `submitError.partial`
carries `databaseCreated`.

```tsx
const controller = useCreateContainer(host, { initialDatabaseId: "db1", onCreated: (e) => refresh(e.databaseId) });
if (controller.status === "ready") {
  controller.dispatch({ type: "setContainerId", value: "orders" });
  await controller.submit();
}
```

### `useCreateDatabase`

```ts
useCreateDatabase(host: HostContext, options?: UseCreateDatabaseOptions): CreateDatabaseController
```

| Option             | Type                            | Why it exists                                                                                                                                                        |
| ------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onCreated`        | `(event: CreatedEvent) => void` | Called after a successful create.                                                                                                                                    |
| `sharedThroughput` | `boolean`                       | Opt in to shared throughput. The hook owns the value, hides it on serverless accounts, validates the range before submit and sends it with the id. Default: id only. |

Returns `CreateDatabaseController`: `status`, `loadError`, `reload()`, `t`, `account`, `portalEnv`,
`isFirstResourceCreated`, `state` (`{ databaseId }`), `errors`, `idWarning`, `setDatabaseId(value)`, `submitAttempted`,
`isExecuting`, `submitError`, `submit()`, and `sharedThroughput?: SharedDatabaseThroughputOptions` (present only when
opted in and the account is not serverless).

```tsx
const controller = useCreateDatabase(host, { sharedThroughput: true, onCreated });
controller.setDatabaseId("orders-db");
```

### `useDeleteDatabase` and `useDeleteContainer`

```ts
useDeleteDatabase(host: HostContext, options?: UseDeleteDatabaseOptions): DeleteDatabaseController
useDeleteContainer(host: HostContext, options?: UseDeleteContainerOptions): DeleteContainerController
```

| Option        | Type                            | Why it exists                                                                                       |
| ------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `databaseId`  | `string`                        | The database to delete; when set, the database picker is hidden.                                    |
| `containerId` | `string` (container hook only)  | The container to delete; ignored unless `databaseId` is also set. With both set no picker is shown. |
| `onDeleted`   | `(event: DeletedEvent) => void` | Called after a successful delete, including "already deleted" (404), and also after unmount.        |

Returned controllers share: `t`, `text` (`DeleteFormText`: title, warning, labels, prompts), `unsupported` (set when
this host can never delete, e.g. Entra ID data-plane credentials; submit then does nothing), `databasePicker`
(`PickerState`: `visible`, `status`, `loadError`, `options`, `reload()`), `databaseId`, `selectDatabase(id)`,
`targetId`, `confirm` (`{ text, setText, error }`), `feedback` (`{ visible, text, setText, maxLength }`),
`submitAttempted`, `isExecuting`, `submitError`, `canSubmit`, `submit(): Promise<DeletedEvent | undefined>`.
`DeleteDatabaseController` adds `kind: "database"`; `DeleteContainerController` adds `kind: "container"`,
`containerPicker`, `containerId`, `selectContainer(id)`.

The confirmation is compared trimmed (`confirmationMatches(typed, id)`); a `404 NotFound` resolves with
`alreadyDeleted: true`. The feedback box appears under Data Explorer's rules (last non-empty database, or last container
of a non-shared database); its text reaches the host only in `DeletedEvent.feedback`, never the telemetry sink.

```tsx
const controller = useDeleteDatabase(host, { databaseId: "db1", onDeleted: (e) => refresh(e.databaseId) });
controller.confirm.setText("db1");
await controller.submit();
```

### Error-message helpers

For custom UIs that want the same banner text the forms use:

| Function                                   | Returns                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `getContainerFormErrorMessage(controller)` | Load or submit error, else (after a submit attempt) the first form error.            |
| `getDatabaseFormErrorMessage(controller)`  | Same for `CreateDatabaseControllerOf`.                                               |
| `getThroughputErrorMessage(controller)`    | Text under the RU input: the cap breach always, range errors after a submit attempt. |
| `getDeleteFormErrorMessage(controller)`    | Banner text for a delete controller.                                                 |
| `confirmationMatches(typed, id)`           | Trimmed comparison used by the delete confirmation.                                  |

## Host integration

`HostContext` (`HostContextBase` plus `strings`) is the only thing the package needs from its host. See
[../../docs/hosts.md](../../docs/hosts.md) for the contract shared with the other API entries.

| Field                 | Type                                             | Purpose                                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account`             | `{ subscriptionId, resourceGroup, accountName }` | Required for every ARM call (account GET, lists, throughput reads, creates, deletes).                                                                                                                           |
| `accountSnapshot`     | `AccountSnapshot` (`apiKind: "SQL"`)             | For hosts that already hold the account; skips the ARM account GET. Describes capabilities, capacity mode, free tier, throughput limit, location counts, analytical storage, `disableLocalAuth`, workload type. |
| `readAccountSnapshot` | `() => Promise<AccountSnapshot>`                 | Used when there is no `accountSnapshot` and no ARM access (e.g. Data Explorer account-key sessions). Called at most once per service until it succeeds; ignored if `accountSnapshot` is set.                    |
| `arm`                 | `{ endpoint?, apiVersion? }`                     | ARM endpoint (default `https://management.azure.com`) and API version (default `DEFAULT_ARM_API_VERSION`).                                                                                                      |
| `environment`         | `{ portalEnv?, isEmulator? }`                    | `portalEnv` selects pricing (`"mooncake"` = RMB); `isEmulator` hides the analytical store.                                                                                                                      |
| `featureFlags`        | partial flags                                    | `partitionKeyDefault`, `partitionKeyDefault2` (default partition key), `ttl90Days`, `enableSDKoperations` (used by `auto` routing); `enableFixedCollectionWithSharedThroughput` is not used by NoSQL.           |
| `authType`            | `HostAuthType`                                   | `"AAD" \| "MasterKey" \| "ConnectionString" \| "ResourceToken" \| "EncryptedToken"`; only used by `transport.mode: "auto"`.                                                                                     |
| `transport`           | `TransportOptions` (required)                    | `mode: "arm" \| "dataPlane" \| "auto"`, optional `httpClient` (custom ARM client), `dataPlane`, `armTimeoutMs` (default 5000), `lro` (`initialDelayMs` 1000, `maxDelayMs` 10000, `timeoutMs` 600000).           |
| `credentials`         | `{ getArmAuthorizationHeader?() }`               | Returns the full `Authorization` header value; called for every ARM request including LRO polls and never cached. Optional when `transport.httpClient` authorizes requests itself.                              |
| `telemetry`           | `{ track(event) }`                               | Optional. Events: `ReadAccount`, `ReadDatabases`, `ReadContainers`, `ReadOffers`, `CreateDatabase`, `CreateContainer`, `DeleteDatabase`, `DeleteContainer`; never contains names, keys or tokens.               |
| `notifications`       | `{ progress, info, error }`                      | Optional progress/notification sink for long operations.                                                                                                                                                        |
| `strings`             | `StringOverrides`                                | Optional English overrides, e.g. localized strings.                                                                                                                                                             |

**Which transport is used.** One transport is resolved from `transport.mode` and used for reads and writes alike:
`"arm"` is ARM, `"dataPlane"` is the data plane, and `"auto"` follows Data Explorer's rule: ARM when
`authType === "AAD"` and `featureFlags.enableSDKoperations` is off, otherwise the data plane.

| Host                       | Typical configuration                                                                                                                                                                                                                      | Calls                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Azure Portal (React view)  | `transport: { mode: "arm" }`, `account`, `credentials.getArmAuthorizationHeader`                                                                                                                                                           | ARM only (control plane)                                        |
| Data Explorer / standalone | `transport: { mode: "auto", dataPlane: createDataPlaneTransport({ client, credentialKind }) }`, `authType`, `featureFlags`, `accountSnapshot` or `readAccountSnapshot`; add `account` and `credentials` for Entra ID sessions that use ARM | ARM **and** the data plane through the host's own Cosmos client |
| Fabric                     | _Backlog_: no Fabric host is implemented in this package yet                                                                                                                                                                               | n/a                                                             |

Rules enforced by the service:

- ARM mode needs `account` and either `credentials.getArmAuthorizationHeader` or `transport.httpClient` (`ArmNotConfigured` otherwise); data plane mode needs `transport.dataPlane` (`DataPlaneNotConfigured`).
- Data-plane creates and deletes are refused when `dataPlane.credentialKind === "aad"` (`UnsupportedAuthForManagement`); Entra ID needs ARM for management.
- Before every ARM `PUT` the service does a `GET`; an existing resource fails with `AlreadyExists`. On the data plane it lists databases for new-database creates.
- ARM long-running operations poll `Azure-AsyncOperation` then `Location`, honouring `Retry-After`.
- The `DataPlaneTransport` contract: `listOffers` must resolve `[]` for serverless accounts; `createDatabase` must reject with `code === 409` when the database exists; `deleteDatabase` / `deleteContainer` must reject with `code === 404` when missing.

`createDataPlaneTransport({ client, credentialKind })` builds a `DataPlaneTransport` from a host-owned client
(`CosmosClientLike`; an `@azure/cosmos` 4.x `CosmosClient` satisfies it). `credentialKind` is `"key" | "resourceToken" |
"tokenProvider" | "aad"` and tells the service how the client signs, so it can refuse Entra ID data-plane writes.

```ts
import { createDataPlaneTransport, type HostContext } from "@azure/cosmosdb-resource-components/nosql";

const host: HostContext = {
  accountSnapshot,
  authType: "MasterKey",
  featureFlags: { enableSDKoperations: false },
  transport: { mode: "auto", dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }) },
};
```

## Playground

The playground is a development-only Vite app that imports the package source directly and runs the real forms, hooks,
validation, pricing, request builders and service against in-memory ARM and SDK adapters. No Azure requests,
credentials or emulator are used. See [../../docs/playground.md](../../docs/playground.md) for the shared playground
guide.

```bash
npm install
npm run dev   # vite --config playground/vite.config.ts; open the printed 127.0.0.1 URL
```

`#nosql` is the default tab (the others are `#cassandra`, `#mongo`, `#gremlin`, `#tables`). `npm run playground:build`
validates the browser bundle into `playground-dist`.

| File (under `playground\`)          | Role                                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.tsx`                          | Entry: hash-based tab per API.                                                                                                                                                |
| `App.tsx`                           | NoSQL page: workflow, host, account and card selectors, mock controls, layout options, inspector.                                                                             |
| `Forms.tsx`                         | `ContainerPreview`, `DatabasePreview`, `DeleteDatabasePreview`, `DeleteContainerPreview`: the real hooks and forms, in Default or Legacy layout.                              |
| `mockHost.ts`                       | `createMockSession`: builds a `HostContext` over a mock ARM `httpClient` and mock `DataPlaneTransport`; records requests, supports latency and read/write 403.                |
| `fixtures.ts`, `manual-values.json` | Account setups (A1-A12), pre-created databases and container cards (C-01 ... C-55, plus N-01 ... N-20 for the New Container design); `createScenarioState` prefills the form. |

**Mock host.** The Portal host uses `transport.mode: "arm"` with `apiVersion: "2025-10-15"`; the Data Explorer host uses
`mode: "auto"`, with `authType` and `featureFlags.enableSDKoperations` from the card (`credentialKind` `key`, or `aad`
for the Entra ID cards C-53 to C-55) and a mock data-plane transport. `accountSnapshot` comes from the selected account
fixture.

**Trying each form**

1. Pick **Host** (Portal ARM only, or Data Explorer SDK routing), an **Account** and a **Card**. A card prefills the
   first run; its expectation text describes repeat runs. **Reset scenario** restores seeded resources and form state.
2. Choose **Workflow**: Create container, Create database, Delete container or Delete database.
3. Choose **Form layout**: Default (recommended setup forms) or Legacy (`Legacy*` forms), plus theme (light, dark, high
   contrast) and host panel width (360, 470, 640 px or fill).
4. In Default layout for Create container, set Copilot (built-in, host callback or off), advisor provider (rule-based,
   slow mock, failing mock), advisor layout (inline or overlay), widening for Copilot, the VS Code link and the hidden
   throughput extras. Host callbacks (`onCancel`, `onAdvancedExpand`, `onOpenCopilot`, `onAdvisorOpenChange`,
   `onAdvisorEvent`) are listed under the form.
5. Use the mock controls: latency (instant, 200 ms, 1500 ms), simulate read 403 (then **Reload form data**) and write 403. Cards C-22 and C-41 reject the container once after the database was created, which exercises the partial-success
   retry. The inspector shows each request and the current resources.
6. Delete workflows: with the Data Explorer host the target ids are passed to the hook (no pickers); with the Portal
   host the form shows pickers.

Mock success is not Azure acceptance; authentication, real long-running operations and service limits need a real host.

## Styling and strings

**Styles.** Every form and field takes `styles`: class names keyed by the component's slots, created in the host with
`makeStyles` from the same `@fluentui/react-components`. Forms forward their `fields.*` entries to the fields they
render. To style everything at once wrap forms in `ResourceCreatorStylesProvider`. Precedence, lowest first: package
defaults, provider component entry (for example `throughputSetupRow`), provider form `fields` entry (for example
`createContainerForm.fields.throughput`), the `styles` prop. All slot types are exported (`CreateContainerFormStyles`,
`CreateDatabaseFormStyles`, `DeleteFormStyles`, `LegacyCreateContainerFormStyles`, `FullTextPolicyFieldStyles` with
nested `stopwordSettings`, `ResourceCreatorStyles`, ...); see [../../docs/styling.md](../../docs/styling.md) and
`src/shared/ui/styles/types.ts`.

NoSQL provider keys in `ResourceCreatorStyles`: `createContainerForm`, `createDatabaseForm`, `deleteContainerForm`,
`deleteDatabaseForm`, `legacyCreateContainerForm`, `legacyCreateDatabaseForm`, `legacyDeleteContainerForm`,
`legacyDeleteDatabaseForm`, `partitionKeySetupRow`, `partitionKeyAdvisorPane`, `throughputSetupRow`, `vectorPolicyField`,
`fullTextPolicyField`, `stopwordSettings`, `uniqueKeysField`, `legacyUniqueKeysField`, `legacyPartitionKeyField`,
`legacySdkField`, `indexingField`, `checkboxField`, `databaseField`, `nameField`, `resourcePickerField`,
`deleteFeedbackField`, `setupCard`, `setupRow`, `formSection`, `collapsibleSection`, `validationCallout`,
`assistButton`, `helpFooter`, and the legacy fields (`databaseSelectField`, `databaseIdField`, `containerIdField`,
`throughputField`, `dedicatedThroughputField`, `analyticalStoreField`, `confirmIdField`, `copyableIdField`).

```tsx
import { makeStyles } from "@fluentui/react-components";
import { CreateContainerForm, type CreateContainerFormStyles } from "@azure/cosmosdb-resource-components/nosql";

const useStyles = makeStyles({ body: { paddingLeft: "34px" }, ruInput: { width: "200px" } });
const classes = useStyles();
const styles: CreateContainerFormStyles = { body: classes.body, fields: { throughput: { input: classes.ruInput } } };
<CreateContainerForm controller={controller} styles={styles} />;
```

**Strings.** English strings are in `src/nosql/core/strings/en/Resources.json`; `npm run generate:i18n-keys` generates
`en.generated.ts` (run by `npm install` through `prepare`). Pass `HostContext.strings` (`StringOverrides`, a partial
`StringTable`) to override any key; `controller.t` is the resolved `Translate`. Key groups: `createContainer.*`
(including `createContainer.quickstart.*` and `createContainer.advisor.*`), `partitionKeyAdvisor.*`, `addCollection.*`,
`addDatabase.*`, `fullTextPolicy.*`, `validation.*`, `operations.*`, and the design copy shared with other APIs under
`setup.*`. The old `createContainer.*` keys for that shared copy are deprecated: a host override of an old key still
applies to its `setup.*` key unless the `setup.*` key is overridden too.

```ts
const host: HostContext = { /* ... */ strings: { "setup.reviewAndCreate": "Create" } };
```

**E2E selectors.** Forms provide stable `data-testid` hooks; the full convention is in
[../../docs/e2e-selectors.md](../../docs/e2e-selectors.md). Scope locators to the form root (kebab-case provider key:
`create-container-form`, `legacy-create-container-form`, `create-database-form`, `delete-database-form`, ...). Footer
actions are `form-submit` and `form-cancel`. Field ids are kebab-cased (`collectionId` is `collection-id`,
`newDatabaseId` is `new-database-id`, `confirmDatabaseId` is `confirm-database-id`). Hosts composing primitives can set
`testId` on `FormFrame`, `FormSection`, `SetupRow` and `ValidationCallout`.

```ts
const form = page.getByTestId("create-container-form");
await form.getByTestId("collection-id").fill("orders");
await form.getByTestId("throughput-setup-row-change").click();
await form.getByTestId("autoscale-ru-value-field").fill("2000");
await form.getByTestId("form-submit").click();
```

Element ids kept from Data Explorer (`newDatabaseId`, `existingDatabaseId`, `collectionId`,
`addCollection-partitionKeyValue`, `autoscaleRUValueField`, ...) are unchanged; the throughput RU inputs of
`CreateContainerForm` exist only while the editor is open.

## Headless core

The core (`src/nosql/core`, re-exported from `/nosql`) imports no third-party package and no React.

| Area               | Key exports                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Host contract      | `HostContext`, `HostContextBase`, `TransportOptions`, `TransportMode`, `HostAuthType`, `CredentialProvider`, `DataPlaneTransport`, `DataPlaneCredentialKind`, `ArmHttpClient`, `TelemetrySink`, `NotificationSink`, `CreatedEvent`, `DeletedEvent`, `DeleteTarget`, `DeleteResult`                                                                                                   |
| Account            | `AccountSnapshot`, `AccountCoordinates`, `toAccountSnapshot(armAccount)` (throws `NotNoSqlAccount` for other kinds), `isNoSqlAccount`, `isServerlessAccount`, `isSynapseLinkEnabled`, `isVectorSearchEnabled`, `isFullTextSearchPreviewFeaturesEnabled`, `hasThroughputCap`, `getDefaultAutoscaleThroughput`                                                                         |
| Services           | `createResourceService(host)` returning `ResourceService`: `getAccount`, `listDatabases({ includeOffers })`, `listContainers`, `getProvisionedThroughput`, `isFirstResourceCreated`, `createDatabase`, `createContainer`, `checkDeleteSupport`, `deleteDatabase`, `deleteContainer`, `getDeleteFeedbackEligibility`; also `resolveTransport(host)`, `parseArmOffer`, `parseSdkOffer` |
| Container form     | `ContainerFormContext`, `ContainerFormState`, `ContainerFormAction`, `createInitialContainerFormState(context, { initialDatabaseId })`, `containerFormReducer`, `getContainerFormView`, `validateContainerForm`, `buildCreateContainerInput`                                                                                                                                         |
| Database form      | `DatabaseFormState`, `createInitialDatabaseFormState`, `validateDatabaseForm`, `buildCreateDatabaseInput`                                                                                                                                                                                                                                                                            |
| Inputs / outputs   | `CreateContainerInput`, `CreateDatabaseInput`, `DeleteContainerInput`, `DeleteDatabaseInput`, `ContainerSpec`, resource types (`DatabaseInfo`, `ContainerInfo`, `PartitionKey`, `IndexingPolicy`, `UniqueKeyPolicy`, `VectorEmbeddingPolicy`, `FullTextPolicy`, `Offer`)                                                                                                             |
| Request builders   | `buildArmCreateContainerBody`, `buildSdkCreateContainerBodies`, `buildArmThroughputOptions`, `sqlDatabasesPath`, `sqlDatabasePath`, `sqlContainersPath`, `sqlContainerPath`                                                                                                                                                                                                          |
| Partition key      | `buildPartitionKey`, `getDefaultPartitionKey`, `getPartitionKeyPathErrors`, `assessPartitionKey`, `composePartitionKeyPaths`, `getHierarchicalLevels`, `hasFinalIdLevel`, `FINAL_ID_PATH`, `MAX_PARTITION_KEY_PATHS`, `MAX_SUB_PARTITION_KEYS`                                                                                                                                       |
| Advisor            | `PartitionKeyAdvisorProvider`, `PartitionKeyAdvisorRequest`, `PartitionKeyRecommendation`, `PartitionKeyAdvisorScenario`, `createRuleBasedPartitionKeyAdvisor(t?)`, `recommendPartitionKey`, `getPartitionKeyAdvisorScenarios`                                                                                                                                                       |
| Policies           | Vector: `VectorEmbeddingEntry`, `createDefaultVectorEntry`, `getVectorEntryErrors`, `isVectorPolicyValid`, `buildVectorPolicy`. Full text: `createDefaultFullTextPolicy`, `getFullTextLanguageOptions(account)`, `isFullTextPolicyValid`, `getStopwordPresets`, `getFullTextIndexes`. Unique keys: `parseUniqueKeys`                                                                 |
| Throughput/pricing | `ThroughputSetting`, `getThroughputRangeError`, `getThroughputValue`, `checkThroughputCap`, `requiresCostAcknowledgement`, `computeCostEstimate`, `getThroughputSummary`, `ManualThroughput`, `AutoPilot`, `FreeTierLimits`                                                                                                                                                          |
| Quick start        | `QuickstartDefaults`, `getQuickstartDatabaseId(existingIds)`                                                                                                                                                                                                                                                                                                                         |
| ARM                | `ArmClient`, `createFetchHttpClient`, `parseRetryAfter`                                                                                                                                                                                                                                                                                                                              |
| Errors             | `ResourceOperationError` (`code`, `status`, `serviceCode`, `partial`, `validationErrors`), `CreateResourceError`, `isResourceOperationError`, `isCreateResourceError`, `getErrorMessage`, `ResourceErrorCode`, `PartialCreateResult`                                                                                                                                                 |
| Strings            | `en`, `createTranslator(overrides?)`, `mergeStrings`, `format`, `StringKey`, `StringOverrides`, `StringTable`, `Translate`                                                                                                                                                                                                                                                           |

```ts
import {
  buildCreateContainerInput,
  containerFormReducer,
  createInitialContainerFormState,
  createResourceService,
  validateContainerForm,
  type ContainerFormContext,
  type HostContext,
} from "@azure/cosmosdb-resource-components/nosql";

const host: HostContext = {
  account: { subscriptionId, resourceGroup, accountName },
  transport: { mode: "arm" },
  credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
};

const service = createResourceService(host);
const account = await service.getAccount(); // ARM GET unless host.accountSnapshot is supplied
const databases = await service.listDatabases({ includeOffers: true });
const context: ContainerFormContext = { account, databases, featureFlags: host.featureFlags };

let state = createInitialContainerFormState(context);
state = containerFormReducer(state, { type: "setContainerId", value: "orders" });
state = containerFormReducer(state, { type: "setNewDatabaseId", value: "shop" });
state = containerFormReducer(state, { type: "setPartitionKeyPath", index: 0, value: "/customerId" });

if (validateContainerForm(state, context).isValid) {
  const created = await service.createContainer(buildCreateContainerInput(state, context)); // CreatedEvent
}
```

A throughput-capped account also needs `provisionedThroughput` in the context (`service.getProvisionedThroughput()`,
used when `hasThroughputCap(account)`), exactly as `useCreateContainer` loads it.

## Troubleshooting

| Symptom                                                                                    | Cause and fix (from the code)                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NotNoSqlAccount`                                                                          | The account is not `apiKind: "SQL"`. Make sure `accountSnapshot` / `readAccountSnapshot` describe a NoSQL account; other APIs have their own entries.                                                                             |
| `ArmNotConfigured`                                                                         | An ARM call was needed without `account` coordinates, or without `credentials.getArmAuthorizationHeader` (and no `transport.httpClient` that authorizes itself).                                                                  |
| `DataPlaneNotConfigured`                                                                   | `transport.mode` resolved to the data plane but `transport.dataPlane` is missing. Pass `createDataPlaneTransport(...)`, or use `mode: "arm"`.                                                                                     |
| `UnsupportedAuthForManagement`; delete form does nothing (`controller.unsupported` is set) | The data-plane credential kind is `"aad"`. Entra ID tokens cannot create or delete databases and containers on the data plane; use ARM (`mode: "arm"`, or `authType: "AAD"` with `enableSDKoperations` off under `auto`).         |
| `AlreadyExists`                                                                            | The service checks existence first (ARM `GET` before `PUT`; database list on the data plane). Choose a different id, or "Use existing" for the database.                                                                          |
| New database created but container failed                                                  | The error carries `partial.databaseCreated`. `useCreateContainer` switches the form to "Use existing" with that database so a retry only creates the container.                                                                   |
| `OperationFailed`, `OperationStatusUnavailable`, `OperationTimedOut`                       | An ARM long-running operation ended `Failed`/`Canceled`, the status URL returned 403, or polling exceeded `transport.lro.timeoutMs` (default 600000 ms). Tune `transport.lro` / `armTimeoutMs` (default 5000 ms).                 |
| Form reloads on every render                                                               | `host` is not referentially stable; the hooks create one service per host object and reload when it changes. Wrap `host` in `useMemo`.                                                                                            |
| No **Check with Copilot** button                                                           | Copilot is off by default. Set `assist={{ copilot: "built-in" }}`, or `"host"` together with `onOpenCopilot`. An `advisorProvider` alone does not enable it.                                                                      |
| No Throughput row                                                                          | The account is serverless (`view.isServerless`), or the selected existing database has shared throughput (the row then reads "Shared with database ..." and offers dedicated throughput).                                         |
| No vector policy or analytical store section                                               | Vector policy needs the `EnableNoSQLVectorSearch` capability (and serverless or a throughput row); analytical store needs Synapse Link and is hidden when `environment.isEmulator` is set.                                        |
| Review + create does not submit                                                            | A partition key guardrail error (empty, time-like/sequential or low-cardinality key) blocks submit; the form focuses `#addCollection-partitionKeyValue`. Fix the key or use `LegacyCreateContainerForm`, which has no guardrails. |
| Throughput error on a capped account                                                       | The requested RU/s exceeds `totalThroughputLimit` minus provisioned throughput (`view.throughputCap.exceeded`); the error shows even while the editor is collapsed.                                                               |
| Strings or `StringKey` missing                                                             | `en.generated.ts` is generated from `Resources.json`; run `npm run generate:i18n-keys` after editing strings.                                                                                                                     |
| Cannot resolve `@azure/cosmosdb-resource-components/nosql` types                                | Resolution uses `exports`, or `typesVersions` for `moduleResolution: "node"`. Jest needs the `default` condition. There is no root entry and no `/nosql-ui` import path.                                                          |
