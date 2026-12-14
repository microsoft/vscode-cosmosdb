# Changelog

All notable changes to `@azure/cosmosdb-resource-components` (formerly `@microsoft/cosmos-nosql-resource-creator`). The
package is distributed as a local tarball (`npm pack`) until it is published to the public npm registry.

## 0.1.0

### Removed

- All `ui/legacy` components: every `Legacy*Form`, `Legacy*Field` and `Legacy*Base`, their deprecated non-Legacy aliases
  (`ThroughputField`, `ConfirmIdField`, `CopyableIdField`, `DatabaseIdField`, `DatabaseSelectField`,
  `ContainerIdField`, `DedicatedThroughputField`, `AnalyticalStoreField`, `PartitionKeyField`, `ShardingField`,
  `ShardKeyField`, `WildcardIndexField`, `GraphPartitionKeyField`, the `LegacyGraphIdField`, `LegacyCollectionIdField`
  and `LegacyTableIdField` aliases and the NoSQL `LegacyUniqueKeysField`), the `Legacy*FormStyles` types and the
  `legacy*Form` / `legacy*Field` keys of `ResourceCreatorStyles`. The NoSQL `LegacySdkField` ("older Cosmos SDK" /
  hash v1 checkbox) and its `legacySdk` / `legacySdkField` style keys stay. The playground "Form layout" switch is
  gone: it shows only the default forms.
- Temporary package-identification banners, ARM and data-plane request headers, and their package identity constants.

### Added

- React-free `@azure/cosmosdb-resource-components/<api>/headless` entries for `nosql`, `cassandra`, `mongo`, `gremlin`
  and `tables`: core types, validation, request builders, ARM client, services, strings and `createDataPlaneTransport`,
  without loading React or Fluent UI.

### Fixed

- `DataPlaneTransport.createContainer` takes an optional fourth parameter `createDatabase` (default `true`); `false`
  skips creating the parent database when the form uses an existing one.
- `TelemetryEvent.error.message` is now the error category (`ResourceErrorCode`), never raw service text.
- Cassandra proxy `createTable` returns the case-folded (lower-case) keyspace and table ids actually created, and
  appends throughput as `AND cosmosdb_…` when the schema already has a top-level `WITH` clause.
- `IndexingField` radios keep their visible labels as accessible names; the "Turn on/off indexing" text is an
  accessible description.
- The ARM write is no longer sent when the form is closed while authorization is pending.
- Unique-key paths are trimmed before empty entries are filtered out.

### Changed

- Initial workspace release under `@azure/cosmosdb-resource-components`. The prior release history is retained below.

## 0.25.0

### Added

- Mongo: `useCreateMongoDatabase(host, { sharedThroughput: true })` owns shared (database-level) throughput, mirroring
  Gremlin `useCreateGremlinDatabase`. `CreateMongoDatabaseController.sharedThroughput` exposes the field state when
  opted in, loaded and not serverless, and `CreateMongoDatabaseForm` renders it ("Share throughput across collections",
  `addDatabase.provisionSharedThroughput`); its optional `sharedThroughput` prop overrides the controller's.
  `UseCreateMongoDatabaseOptions` and `CreateMongoDatabaseController` are now interfaces. Omitting the option keeps
  the id-only default (Data Explorer parity). `SharedDatabaseThroughputOptions` is exported from `/mongo`.
- Mongo Quick start: `UseCreateCollectionOptions.isQuickstart` and `CollectionFormContext.isQuickstart` pre-fill a new
  database `SampleDB` (or the first free `SampleDB1`, `SampleDB2`, …, from the loaded list, compared
  case-insensitively), collection `SampleCollection`, Sharded on `categoryId`, and dedicated autoscale throughput up to
  1,000 RU/s (`QuickstartDefaults`, `nextSampleDatabaseId`). A preselected `initialDatabaseId` is kept under Use
  existing. Serverless accounts get no throughput; the wildcard index keeps its default. `CreateCollectionForm` shows
  the shared Quick start guide (database, collection name, shard key, throughput when shown, create) with
  `addCollection.quickstart.*` strings. Data Explorer's "any name starting with SampleDB" suffix rule is not reproduced.
- Mongo: the `CreatedEvent` of `createCollection` carries `partitionKeyPaths: [shardKey]` for a sharded collection on
  both the ARM and the proxy paths. For Mongo the entry is the shard-key property name as typed (no leading `/`); it
  is omitted for an unsharded collection.

### Changed

- Mongo proxy path: when the host also supplies a data-plane transport, `createCollection` lists the databases (new
  database) or the database's collections (existing database) and refuses an existing id with `AlreadyExists` before
  any proxy request, as `/nosql` and `/gremlin` do on the data plane. A failed read stops the create before any proxy
  request. This diverges from Data Explorer, which sends the proxy request unchecked (K4). Without a data-plane
  transport the proxy path still makes no reads.

### Fixed

- All entries: the form footer's submit button (`FormFrame`; "Review + create", "OK", "Delete") no longer animates its
  colors. Fluent's Button transition painted the just-enabled button in the disabled colors for its first frames
  (about 1.5:1), which axe reported as a WCAG 1.4.3 color-contrast failure when the form finished loading or a delete
  was confirmed. The button's tokens are unchanged.
- All entries: the submit button keeps keyboard focus while its operation runs. `FormFrame` marks the executing button
  `aria-disabled` (Fluent `disabledFocusable`) instead of disabling it, so a failed submit no longer leaves the user
  who activated it on `<body>` outside the host's modal (where its Escape key no longer worked and Fluent's focus
  restorer moved keyboard users to the panel's opener). The form ignores submits while one runs; `submitDisabled`
  still disables the button natively in every other state.

## 0.24.0

### Changed

- Version-only release: no source, API or behavior changes from 0.23.0 (which includes the NoSQL Copilot opt-in listed
  there). Only `package.json` and `PACKAGE_VERSION` (and so the request header value) moved to 0.24.0.

## 0.23.0

### Added

- Tables Quick start: `UseCreateTablesTableOptions.isQuickstart` and `TableFormContext.isQuickstart` pre-fill the table
  `SampleTable` (`QuickstartDefaults`) with autoscale throughput at the Quick start default (1,000 RU/s), opting into
  dedicated throughput under a shared `TablesDB`. `CreateTablesTableForm` shows the shared Quick start guide (table
  name, throughput, create; the throughput step is skipped when the form has no throughput row) with
  `createTablesTable.quickstart.*` strings. An existing `SampleTable` is reported as already existing, not renamed.

### Changed

- NoSQL `CreateContainerForm`: Copilot is now opt-in. Hosts must set `assist.copilot: "built-in"` or `"host"`
  (with `onOpenCopilot`) to show it; supplying only an `advisorProvider` no longer enables the pane. The VS Code
  help link remains independently configurable. Disabling an open built-in pane closes it, cancels any in-flight
  recommendation and notifies the host. The NoSQL playground now starts with Copilot off.

## 0.22.0

### Added

- All entries: optional `HostContextBase.readAccountSnapshot` lets hosts without ARM access (for example account-key
  sessions) supply the account read. It is used only when `accountSnapshot` is not set, is shared by concurrent callers,
  is retried after a failure (non-typed failures become `DataPlaneRequestFailed`) and is tracked as `ReadAccount` with
  `transport: "dataPlane"`.
- Gremlin `useCreateGremlinDatabase(host, { sharedThroughput: true })` owns shared (database-level) throughput,
  mirroring Cassandra `useCreateKeyspace`. `CreateGremlinDatabaseController.sharedThroughput` exposes the field state
  and `CreateGremlinDatabaseForm` renders it ("Share throughput across graphs", `addDatabase.provisionSharedThroughput`);
  its optional `sharedThroughput` prop overrides the controller's. `UseCreateGremlinDatabaseOptions` and
  `CreateGremlinDatabaseController` are now interfaces. Omitting the option keeps the id-only default.
- Gremlin Quick start: `UseCreateGraphOptions.isQuickstart` and `GraphFormContext.isQuickstart` pre-fill `SampleDB`,
  `Persons`, `/name` and manual 400 RU/s (`QuickstartDefaults`), and `CreateGraphForm` shows the shared Quick start
  guide (`addGraph.quickstart.*` strings).
- The `CreatedEvent` of `createGraph` carries `partitionKeyPaths` on both transports.
- `FormFrame` takes an optional `executingLabel`: visible text next to the submit spinner, also announced by the
  screen-reader status. The Recommended setup create forms pass "Creating…" (`setup.creating`) and `DeleteForm` passes
  "Deleting…" (`setup.deleting`); the legacy forms keep the unlabeled spinner and the "Loading" announcement.

### Changed

- All entries: a create blocked before any write (an invalid id, or a database or container that already exists) no
  longer raises a host progress notification or an error notification; the form shows the error inline. The progress is
  raised right before the first write, so failures after it still fail the progress. A Delete confirmation mismatch no
  longer calls `notifications.error`.
- All entries: editing a create form field, or the Delete confirmation text, clears the last submit failure. Switching
  between Create new and Use existing database (keyspace for `/cassandra`) resets the submit attempt, so the new
  picker's "required" error waits for the next submit.
- Gremlin: the create and delete notifications say "graph" instead of "container".
- `/nosql`, `/gremlin`: a data-plane create into a new database (connection-string or account-key sessions) lists the
  databases first and refuses an existing id with `AlreadyExists` before any write, matching the ARM path. Previously
  `createIfNotExists` silently reused it (for example, an existing Quick start `SampleDB`).
- Quick start guide (all entries): the callout dialog is named by its header and step title and described by the step
  copy, and each step focuses Next / Got it instead of the header's dismiss button. It stays modal.

## 0.21.0

### Added

- Cassandra `useCreateKeyspace(host, { sharedThroughput: true })` owns shared (keyspace-level) throughput, mirroring
  NoSQL `useCreateDatabase`: the hook holds the value, hides the field on serverless accounts, validates the range
  before submit and sends it as `CreateKeyspaceInput.throughput`. `CreateKeyspaceController.sharedThroughput` exposes
  the field state and `CreateKeyspaceForm` renders it ("Share throughput across tables",
  `addDatabase.provisionSharedThroughput`) without host props; its optional `sharedThroughput` prop overrides the
  controller's. `UseCreateKeyspaceOptions` is now an interface and `/cassandra` exports
  `SharedDatabaseThroughputOptions`. Omitting the option keeps the keyspace-id-only default.

### Changed

- Maintenance only: the shared-throughput field moved from the NoSQL entry to the shared UI. The NoSQL API is
  unchanged.

### Fixed

- Aligned Explorer and Portal playground form spacing across all five APIs and both layouts by removing the
  Explorer-only body and footer gutter overrides.

## 0.20.0

### Added

- NoSQL entry now exports `ArmClientMessageKey`, `ArmClientTranslate`, `BaseCreateDatabaseFormProps` and
  `BaseUseCreateDatabaseOptions`, which the public `ArmClientOptions`, `CreateDatabaseFormProps` and
  `UseCreateDatabaseOptions` already referenced. The NoSQL API report no longer has forgotten-export warnings and
  `api:check` now fails if one is introduced.
- `api-extractor/reports/cosmosdb-resource-components-nosql-ui.api.md`: a dedicated report of the NoSQL UI surface
  (`dist/nosql/ui`), covering forms, fields and their props.

### Changed

- Maintenance only: API Extractor configs now live in `api-extractor/` (shared `api-extractor.base.json`) and the
  reports moved from `etc/` to `api-extractor/reports/`; the NoSQL report is now `cosmosdb-resource-components-nosql.api.md`.
  `api:check` / `api:update` run every config through `scripts/api-extractor.mjs`. Removed the unused `pack:local` and
  `test:watch` scripts.

## 0.16.0

### Added

- NoSQL Quick start: `useCreateContainer(host, { isQuickstart: true })` now also pre-fills a new database named
  `SampleDB` (or the first non-colliding `SampleDB-<n>`) and the container name `SampleContainer`, alongside the
  existing `/categoryId` partition key and 1,000 RU/s autoscale defaults. `CreateContainerForm` renders a
  package-owned, dismissible four-step guided tour (database, container name, partition key, create) built on
  Fluent `TeachingPopover`; closing it returns focus to the current step's field. Copy lives under
  `createContainer.quickstart.*`. New exports: `QuickstartDefaults`, `getQuickstartDatabaseId`.
- `CreatedEvent.partitionKeyPaths` reports the created container's partition key paths, so hosts can act on the new
  container (for example, seeding sample data) without re-reading it.
- Stable `data-testid` selectors for recommended and legacy library UI across all five APIs, including native
  controls, repeated rows, actions, form/section roots and messages. Existing element IDs and `data-test` hooks
  remain unchanged. `FormFrame`, `FormSection`, `SetupRow` and `ValidationCallout` accept optional `testId` overrides.

## 0.15.0

### Added

- NoSQL `useCreateDatabase(host, { sharedThroughput: true })` owns shared (database-level) throughput: the hook
  holds the value, hides the field on serverless accounts, validates the range before submit and sends it as
  `CreateDatabaseInput.throughput`. The controller exposes `sharedThroughput` field state and `CreateDatabaseForm`
  renders it without host props. Omitting the option keeps the ID-only default. The 0.14.0 controlled prop still
  overrides the controller's state.

## 0.14.0

### Added

- NoSQL `CreateDatabaseForm.sharedThroughput` opts into controlled shared-throughput controls: no shared throughput,
  manual RU/s or autoscale maximum RU/s. Hosts supply capability/disabled state, bounds, localized checkbox copy and
  validation errors, and retain mutation ownership. Omitting the prop preserves the ID-only form and default hooks.
  Container forms are unchanged.

## 0.13.0

### Added

- Delete feedback is limited to 1,000 characters (`DELETE_FEEDBACK_MAX_LENGTH`, counted in UTF-16 code units) for every
  host. `DeleteFeedbackField` sets native `maxLength`, shows a `{{count}}/{{max}}` counter linked with
  `aria-describedby`, and announces `deleteFeedback.limitReached` in a polite live region once the limit is reached.
  `feedback.setText` clamps programmatic input, so `DeletedEvent.feedback` never exceeds the limit. The limit is never an
  error and never blocks submit. New props `maxLength`, `characterCount` and `limitReached` are optional.
- New overridable string keys `deleteFeedback.characterCount` and `deleteFeedback.limitReached`, plus
  `operations.aborted`, `operations.requestTimedOut`, `operations.armOperationTimedOut`,
  `operations.armOperationStatusUnavailable`, `operations.operationEndedWithStatus`,
  `operations.armRequestFailedWithStatus` and `operations.accountNotFound`. ARM client messages are now translated
  through the host's `strings` (`ArmClient` `translate` option, English by default).

### Changed

- `HostContextBase.credentials` and `ArmClientOptions.getAuthorizationHeader` are optional. When a host supplies
  `transport.httpClient` without `credentials.getArmAuthorizationHeader`, ARM requests are sent without an
  `Authorization` header and the host's client authenticates them.

## 0.12.0

### Breaking changes

- Every create and delete form of `/cassandra`, `/mongo`, `/gremlin` and `/tables`, and the `/nosql` New Database,
  Delete Database and Delete Container forms, now use the "Recommended setup" design (see Added). Their layout, footer
  (**Cancel**, **Review + create** / **Delete**), labels ("Database name", "Collection name", "Graph name", "Table
  name", "Keyspace name") and some element ids differ from Data Explorer's panels. Hooks, validation and requests are
  unchanged; a default ≡ legacy request parity test runs every playground card of every entry.
- The previous forms are exported with a `Legacy` prefix and keep strict Data Explorer parity:
  `LegacyCreateDatabaseForm`, `LegacyDeleteDatabaseForm`, `LegacyDeleteContainerForm` (`/nosql`);
  `LegacyCreateKeyspaceForm`, `LegacyCreateTableForm`, `LegacyDeleteKeyspaceForm`, `LegacyDeleteTableForm`
  (`/cassandra`); `LegacyCreateMongoDatabaseForm`, `LegacyCreateCollectionForm`, `LegacyDeleteMongoDatabaseForm`,
  `LegacyDeleteCollectionForm` (`/mongo`); `LegacyCreateGremlinDatabaseForm`, `LegacyCreateGraphForm`,
  `LegacyDeleteGremlinDatabaseForm`, `LegacyDeleteGraphForm` (`/gremlin`); `LegacyCreateTablesTableForm`,
  `LegacyDeleteTablesTableForm` (`/tables`). Their provider keys have the same `legacy` prefix
  (`legacyCreateCollectionForm`, `legacyDeleteGraphForm`, ...). Hosts whose tests depend on Data Explorer's panels
  should switch to them until they migrate.
- The styles types and provider keys of the default forms now describe the new design:
  `CreateCollectionFormStyles`, `CreateTableFormStyles`, `CreateGraphFormStyles`, `CreateTablesTableFormStyles` and
  `DeleteFormStyles` (`fields.target` replaces `fields.copyableId`; the previous shapes are the `Legacy*` types).
  `CreateDatabaseFormStyles.fields.databaseId` is a `NameFieldStyles`.

### Deprecated

- The classic fields moved to `legacy` folders with a `Legacy` prefix; the old names stay exported as deprecated
  aliases that render the same markup: `DatabaseSelectField`, `ContainerIdField` (and `CollectionIdField`,
  `GraphIdField`, `/tables` `TableIdField`), `DedicatedThroughputField`, `ThroughputField`, `AnalyticalStoreField`,
  `DatabaseIdField`, `CopyableIdField`, `ConfirmIdField`, `ShardingField`, `ShardKeyField`, `WildcardIndexField`,
  `GraphPartitionKeyField`, and the `/nosql` `PartitionKeyField` (→ `LegacyPartitionKeyField`). Their props and
  string-key types have the same aliases.
- `/nosql`: the `createContainer.*` keys of the design copy shared by every entry (`change`, `done`,
  `reviewAndCreate`, `throughputLabel`, `autoscaleSummary`, `databaseName`, `helpLead`, ...) moved to `setup.*`. The
  old keys stay in the string table, and a host override of an old key still applies unless the `setup.*` key is
  overridden too.

### Added

- `/cassandra` `CreateTableForm`: Keyspace name (with the non-blocking CQL-name warning), then a setup card with the
  Throughput row and a **Schema** row that holds Data Explorer's `CREATE TABLE {keyspace}.` + table id control and the
  column definitions, unchanged (`TableSchemaSetupRow`).
- `/mongo` `CreateCollectionForm`: a **Shard key** row with Unsharded / Sharded, the key (sent as typed) and an _Open
  in VS Code_ footer (`ShardKeySetupRow`, `vsCodeAdvisorHref`); the 10,000 RU/s unsharded limit on the Throughput row;
  Indexing, Analytical store (a checkbox) and Wildcard index under "Additional collection settings", hidden when
  empty.
- `/gremlin` `CreateGraphForm`: a single-path **Partition key** row with the native `pattern` / `title` check, the
  required and reserved-key errors under the input and an _Open in VS Code_ footer (`GraphPartitionKeySetupRow`,
  `vsCodeAdvisorHref`).
- `/tables` `CreateTablesTableForm`: Table name and a Throughput row capped at 10,000 RU/s ("Shares the throughput
  provisioned for all tables" for a shared `TablesDB`), with free-tier indexing under "Additional table settings".
- Shared New Database and Delete forms: an inline name error or warning; a warning callout, a "Resource to delete"
  card with the id and Copy, the confirmation mismatch under the input and an always-open "Optional" feedback section.
- After a failed submit, every new form focuses the first invalid control and opens a collapsed Throughput row with an
  error.
- `NameField`: `warning`, `autoFocus`, `nativeRequired`, `dataTest`, `ignorePasswordManagers`. `DatabaseField`:
  `warning`, `autoFocus`. `ThroughputSetupRow`: `maxRu`. `SetupRow`: `actionElement`. `DeleteFeedbackField`: `aside`.
  `DEFAULT_VSCODE_ADVISOR_HREF` is exported by `/mongo` and `/gremlin` too.
- `setup.*` strings in every entry; `createCollection.*`, `createGraph.*`, `createTable.*` and `createTablesTable.*`
  for the new forms.
- Playground: Default / Legacy, theme and panel width controls on every tab, and default ≡ legacy parity tests over
  every Tables preset, Gremlin card column, Mongo account preset and route, and Cassandra card column.

### Fixed

- `CheckboxField` without an `id` now associates its label with the input (it had no accessible name).

## 0.11.0

### Breaking changes

- `/nosql`: `CreateContainerForm` is now the "Recommended setup" New Container design (see Added). Its layout,
  strings, footer (**Cancel**, **Review + create**) and some element ids differ from Data Explorer's panel, and
  partition keys flagged by the guardrails block creation. The request it builds is unchanged.
- The previous form moved to `src/nosql/ui/legacy` and is exported as `LegacyCreateContainerForm` (props
  `LegacyCreateContainerFormProps`, styles `LegacyCreateContainerFormStyles`, provider key
  `legacyCreateContainerForm`). It keeps strict Data Explorer parity; hosts whose tests depend on that parity (e.g.
  Data Explorer's Playwright selectors) should switch to it until they migrate.
- Renamed classic-only fields: `PartitionKeyField` → `LegacyPartitionKeyField`, `UniqueKeysField` →
  `LegacyUniqueKeysField` (and their props, slot and styles types; provider keys `legacyPartitionKeyField`,
  `legacyUniqueKeysField`). `UniqueKeysField` is now the new design's multi-key "Unique key path" field.
- `CreateContainerFormProps`, `CreateContainerFormStyles`, `CreateContainerFormSlot`,
  `CreateContainerFormFieldStyles` and the `createContainerForm` provider key now describe the new form.

### Added

- `/nosql` `CreateContainerForm` ("Recommended setup" design):
  - a Throughput summary row with an inline editor (shared database: the dedicated-throughput choice moves into the
    editor);
  - a Partition key row with blocking guardrails, a hierarchical key disclosure with a "final /id" level, and an
    Open in VS Code link;
  - "Additional container settings · Optional";
  - a **Review + create** footer.
- `/nosql`: Copilot partition key advisor pane (`PartitionKeyAdvisorPane`) with a pluggable
  `PartitionKeyAdvisorProvider`. The default `createRuleBasedPartitionKeyAdvisor()` is local and offline. Hosts can
  route to their own Copilot (`assist.copilot: "host"`).
- Core: `assessPartitionKey`, `hasFinalIdLevel`, `getHierarchicalLevels`, `composePartitionKeyPaths`,
  `recommendPartitionKey`, `getPartitionKeyAdvisorScenarios`, `getThroughputSummary`, and the `setPartitionKeyPaths`
  container form action.
- Building blocks, each with stylesheet slots:
  - layout: `FormSection`, `SetupCard`, `SetupRow`, `CollapsibleSection`, `ValidationCallout` (with `FieldError`),
    `AssistButton`, `HelpFooter`;
  - fields: `DatabaseField`, `NameField`, `CheckboxField`, `ThroughputSetupRow`, `PartitionKeySetupRow`,
    `UniqueKeysField`.
- `FormFrame`: `submitLabel` and `footerLayout: "end"` (Cancel then the submit button, right-aligned).
- `createContainer.*` and `partitionKeyAdvisor.*` English strings.
- Playground controls: Default / Legacy layout, theme, host panel width and Copilot options. Manual cards N-01..N-20
  and a Default ≡ Legacy request parity test.

### Changed

- Prepared for public release on npmjs: MIT `LICENSE`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`; `package.json`
  is no longer `private` and gains `repository`, `bugs`, `homepage`, `author`, `keywords`, `publishConfig`
  (`access: public`) and a `prepublishOnly` script that runs `npm run verify`.

## 0.10.0

### Added

- New entry `@azure/cosmosdb-resource-components/tables` (API for Table): `CreateTablesTableForm`,
  `DeleteTablesTableForm`, their hooks (`useCreateTablesTable`, `useDeleteTablesTable`), `createTablesService`, the ARM
  and SDK request builders, the table form model and the Table English strings. Every table lives in the fixed
  `TablesDB` with the `/'$pk'` partition key; there is no New Database or Delete Database. Strict parity with Data
  Explorer's panels (including the 10,000 RU/s create-time cap), with three fixes: the "Table id" label is a string key,
  the duplicate check has no first-table skip, and the SDK request never carries `fullTextPolicy`.
- `transport.reads` (`/tables` only): Data Explorer reads through its Cosmos client while writing through ARM. The
  optional `tablesDb.readOffer` host hook supplies the shared `TablesDB` offer to ARM-only hosts.
- `ApiKind` `"Tables"`, the `NotTablesAccount` and `UnsupportedOperation` error codes.
- Stylesheet keys `createTablesTableForm`, `deleteTablesTableForm`.
- API report `etc/cosmosdb-resource-components-tables.api.md`; `npm run api:check` / `api:update` cover all five entries.
- Playground: a `#tables` page with the plan's manual cases as presets and mock ARM and SDK adapters.

### Changed

- `/gremlin` and `/cassandra`: `isGremlinAccount` / `isCassandraAccount` (and their snapshot functions) now refuse an
  account that also has `EnableTable`, so no two entries claim the same account. Signatures are unchanged.
- `src/shared`: `createResourceCore` takes an internal opt-in `allowEntraDataPlaneManagement` option (default off;
  only `/tables` sets it, for Data Explorer parity).

## 0.9.0

### Added

- New entry `@azure/cosmosdb-resource-components/gremlin` (API for Apache Gremlin): `CreateGremlinDatabaseForm`,
  `CreateGraphForm`, `DeleteGremlinDatabaseForm`, `DeleteGraphForm`, their hooks (`useCreateGremlinDatabase`,
  `useCreateGraph`, `useDeleteGremlinDatabase`, `useDeleteGraph`), the `GraphPartitionKeyField` field,
  `createGremlinService`, the ARM and SDK request builders and the Apache Gremlin English strings. Strict parity with
  Data Explorer's panels, with five fixes: `/id` and `/label` are refused after trimming and ignoring case, with a
  localized message; no empty Advanced section; the New Database tooltip says "graphs"; the SDK request never carries
  `fullTextPolicy`. Data Explorer's partition key `pattern` / `title` are kept and checked with `reportValidity()`.
- `ApiKind` `"Gremlin"`, the `NotGremlinAccount` error code.
- Stylesheet keys `createGremlinDatabaseForm`, `createGraphForm`, `deleteGremlinDatabaseForm`, `deleteGraphForm`,
  `graphPartitionKeyField`.
- API report `etc/cosmosdb-resource-components-gremlin.api.md`; `npm run api:check` / `api:update` cover all four entries.
- Playground: a `#gremlin` page driven by the manual test cards (`playground/gremlin/manual-values.json`): one preset
  per card column, with the doc's accounts and pre-created data, Data Explorer sessions and mock ARM and SDK adapters.

### Changed

- `IndexingPolicy`, `IndexingPath`, `VectorIndex`, `VectorIndexType`, `FullTextIndex`,
  `createAllPropertiesIndexedPolicy`, `createNoPropertiesIndexedPolicy`, `applyPartitionKeyInput` and
  `PARTITION_KEY_VERSION` moved to `src/shared`; `/nosql` exports the same names.

## 0.8.0

### Added

- New entry `@azure/cosmosdb-resource-components/mongo` (API for MongoDB, RU): `CreateMongoDatabaseForm`,
  `CreateCollectionForm`, `DeleteMongoDatabaseForm`, `DeleteCollectionForm`, their hooks (`useCreateMongoDatabase`,
  `useCreateCollection`, `useDeleteMongoDatabase`, `useDeleteCollection`), the `ShardingField`, `ShardKeyField` and
  `WildcardIndexField` fields, `createMongoService`, the ARM and Mongo proxy request builders and the MongoDB English
  strings. Strict parity with Data Explorer's panels, except that an empty or whitespace-only shard key is refused.
- New Collection uses ARM on ARM sessions and a host-supplied `MongoProxyTransport` (`transport.mongoProxy`) otherwise.
- `HostContextBase.featureFlags.enableFixedCollectionWithSharedThroughput`, `ApiKind` `"Mongo"`, the
  `NotMongoAccount` error code, `CapabilityNames.EnableMongo16MBDocumentSupport`, `resolveAnalyticalStorageTtl`, and
  the `*StringKey` types of the three promoted fields.
- Stylesheet keys `createMongoDatabaseForm`, `createCollectionForm`, `deleteMongoDatabaseForm`, `deleteCollectionForm`,
  `shardingField`, `shardKeyField`, `wildcardIndexField`.
- API report `etc/cosmosdb-resource-components-mongo.api.md`; `npm run api:check` / `api:update` cover all three entries.
- Playground: a `#mongo` page with account presets and mock ARM, SDK and Mongo proxy adapters.

### Changed

- `AnalyticalStoreField`, `IndexingField` and `ContainerIdField`, `AnalyticalStorageTtl` and `isSynapseLinkEnabled`
  moved to `src/shared`; `/nosql` exports the same names. The three fields' `t` prop is typed by the keys they read.

## 0.7.0

Fixes from the Cassandra manual test preparation (findings F1–F5 of
`cosmos-explorer/docs/cassandra-resource-manager-manual-test-values.md`), and a Cassandra playground.

### Fixed

- `/cassandra` New Keyspace trims the keyspace id before validating and submitting, like Add Table (F1). `/nosql` New
  Database still submits the id as typed (Data Explorer parity).
- `/cassandra` New Keyspace shows the non-blocking CQL-name warning under the keyspace id, like Add Table (F2).
- `/cassandra` Add Table shows the keyspace-id CQL-name warning with the warning style instead of the error style (F3).
- `/cassandra` Add Table's existence check on the proxy path compares keyspace and table names case-insensitively,
  because CQL folds the unquoted ids to lower case (F5).

### Added

- `DatabaseIdField` and `DatabaseSelectField` take an optional `warningMessage` (non-blocking, warning style).
- The create-database controller (`useCreateDatabase` / `useCreateKeyspace`) has an optional `idWarning`.
- `validateDatabaseForm` and `buildCreateDatabaseInput` take optional `DatabaseFormOptions` (`trimId`).
- `/cassandra` exports `getCqlIdentifierWarning`.
- Playground: a `#cassandra` page with the Cassandra manual test cards as presets and mock ARM, SDK and Cassandra
  proxy adapters.

## 0.6.0

### Added

- New entry `@azure/cosmosdb-resource-components/cassandra` (API for Apache Cassandra): `CreateKeyspaceForm`,
  `CreateTableForm`, `DeleteKeyspaceForm`, `DeleteTableForm`, their hooks (`useCreateKeyspace`, `useCreateTable`,
  `useDeleteKeyspace`, `useDeleteTable`), the `TableIdField` / `TableSchemaField` fields, `createCassandraService`,
  `parseCqlTableSchema`, the CQL and ARM request builders and the Cassandra English strings.
- Add Table runs Data Explorer's CQL through a host-supplied `CassandraProxyTransport` when `transport.cassandraProxy`
  is set, and ARM (`cassandraKeyspaces/{ks}/tables/{t}` with the parsed schema) otherwise.
- `DatabaseSelectField` takes an optional `autoFocus`.
- API report `etc/cosmosdb-resource-components-cassandra.api.md` (`npm run api:check` / `api:update` cover both entries).

## 0.5.0

Internal refactor ahead of the `/cassandra` entry. No exported symbol of `/nosql` was removed and no behaviour changed.

### Changed

- Code that does not depend on the API moved to an internal `src/shared/` folder (no public entry): ARM client and
  long-running-operation polling, host contract types, errors, throughput, pricing and id rules, the database
  (keyspace) and delete workflows, `FormFrame`, the stylesheet contract and `ResourceCreatorStylesProvider` (one React
  context for every entry), and the shared fields. `/nosql` re-exports everything it exported before.
- The read / create-database / delete service is now `createResourceCore(host, kind, t)` in `src/shared`;
  `/nosql`'s `createResourceService` adds container create on top. `ResourceService` extends the new
  `ResourceCoreService`, and `HostContext` extends the new `HostContextBase`.
- Shared fields and helpers take a `CoreTranslate` (keys listed in `CoreStringKey`); `/nosql`'s `Translate` is
  assignable to it. The controllers are generic over the translator (`CreateDatabaseControllerOf<T>`,
  `DeleteControllerBaseOf<T>`, ...); `CreateDatabaseController` etc. stay as the `/nosql` instantiations.
- `AccountSnapshot.apiKind` is `ApiKind` (`"SQL" | "Cassandra"`).
- `DatabaseIdField` reads its "database" / "collections" wording from two new strings
  (`addDatabase.databaseLabelLower`, `addDatabase.collectionsLabelLower`) instead of literals.
- `utils/generateI18nKeys.mjs` generates the string table of every entry; `test/importGraph.test.ts` checks every entry
  and that entries never import each other (also enforced by ESLint).

### Added

- `ApiKind`, `armSegment`, `ArmDatabaseCreateUpdateParameters`, `CoreStringKey`, `CoreTranslate`, `HostContextBase`,
  `ResourceCoreService`, the `…Of<T>` controller types, and the Cassandra style slot types
  (`CreateTableFormStyles`, `TableIdFieldStyles`, `TableSchemaFieldStyles`) with their `ResourceCreatorStyles` keys.
- Error codes `NotCassandraAccount`, `ProxyRequestFailed`, `ProxyNotConfigured`.

## 0.4.0

Breaking: the package is renamed and the NoSQL code moves behind a `/nosql` entry.

### Changed

- Package renamed from `@microsoft/cosmos-nosql-resource-creator` to `@azure/cosmosdb-resource-components`; the tarball
  is `azure-cosmosdb-resource-components-<version>.tgz`.
- All NoSQL code moved to `src/nosql/` (tests to `test/nosql/`). The only entry is
  `@azure/cosmosdb-resource-components/nosql`; the root entry and `main` / `module` / `types` are removed.
  `typesVersions` maps `nosql` for `moduleResolution: "node"` hosts (Data Explorer).
- API report is now `etc/cosmosdb-resource-components.api.md`.
- The `x-ms-cosmos-resource-creator` header value is now `cosmosdb-resource-components/<version>`.

## 0.3.1

### Fixed

- Data Explorer Playwright selectors work on the v9 forms again (lost when the v8 bodies were removed in 0.2.0):
  - the OK button carries `data-test="Panel/OkButton"`, the hook `test/fx.ts` `whilePanelOpen` uses;
  - the container id input has the accessible name "Container id, Example Container1";
  - the first partition key input has the accessible name "Partition key".
- New `test/ui/selectorParity.test.tsx` runs the queries from Data Explorer's E2E specs against all four forms.

## 0.3.0

### Added

- Public, controlled fields for composing custom forms: `DatabaseIdField`, `DatabaseSelectField`, `ContainerIdField`,
  `IndexingField`, `PartitionKeyField`, `DedicatedThroughputField`, `UniqueKeysField`, `AnalyticalStoreField`,
  `LegacySdkField`, `StopwordSettings`, `ResourcePickerField`, `CopyableIdField`, `ConfirmIdField`,
  `DeleteFeedbackField` (in addition to `ThroughputField`, `VectorPolicyField`, `FullTextPolicyField`).
- `FormFrame` (form element, OK / Cancel footer, spinner, `aria-live` status) is public and takes `styles`.
- API report: `etc/cosmosdb-resource-components.api.md`, checked by `npm run api:check` (part of `verify`).
- `ArmThroughputSettings` and `DeleteControllerBase` are exported (they appear in public signatures).

## 0.2.0

Breaking: one Fluent UI v9 UI and one entry point for every host.

### Changed

- Single entry `@azure/cosmosdb-resource-components`; the `/core`, `/explorer` and `/portal` sub-paths are gone.
  `exports` has only `"."` (plus `./package.json`); `main` / `module` / `types` serve TypeScript 4.9 with
  `moduleResolution: "node"`; `typesVersions` removed.
- Fluent UI v9 only: `ui-v8`, `ui-v9` and `V9Island` replaced by `src/ui`. Data Explorer renders the same forms as
  the Portal (`CreateDatabaseForm`, `CreateContainerForm`, `DeleteDatabaseForm`, `DeleteContainerForm`); the v8
  `*FormBody` components are removed.
- `createDataPlaneTransport({ client, credentialKind })` takes the host's Cosmos client, typed structurally as
  `CosmosClientLike`. The package no longer imports `@azure/cosmos`.
- Peer dependencies: `@fluentui/react` and `@azure/cosmos` removed.

### Added

- Stylesheet contract: every form and field takes `styles` (class names per slot, built with `makeStyles`); forms pass
  `styles.fields.*` to each field. `ResourceCreatorStylesProvider` styles every instance below it (precedence:
  defaults < provider component entry < provider form `fields` entry < `styles` prop). Slot types are exported.
- Visually hidden `aria-live` status that announces "Loading" while a request runs.
- `CreateDatabaseForm` `autoFocus` (Data Explorer focuses the database id on open).
- ESLint `no-restricted-imports` for `@fluentui/react` and `@azure/cosmos` in `src`; the import-graph test covers the
  root entry.

### Removed

- `buildCosmosClientOptions`, `DataPlaneCredential`, `DataPlaneRequestInfo` and the credential-based branch of
  `createDataPlaneTransport` (no host used them).

## 0.1.0

### Removed

- All `ui/legacy` components: every `Legacy*Form`, `Legacy*Field` and `Legacy*Base`, their deprecated non-Legacy aliases
  (`ThroughputField`, `ConfirmIdField`, `CopyableIdField`, `DatabaseIdField`, `DatabaseSelectField`,
  `ContainerIdField`, `DedicatedThroughputField`, `AnalyticalStoreField`, `PartitionKeyField`, `ShardingField`,
  `ShardKeyField`, `WildcardIndexField`, `GraphPartitionKeyField`, the `LegacyGraphIdField`, `LegacyCollectionIdField`
  and `LegacyTableIdField` aliases and the NoSQL `LegacyUniqueKeysField`), the `Legacy*FormStyles` types and the
  `legacy*Form` / `legacy*Field` keys of `ResourceCreatorStyles`. The NoSQL `LegacySdkField` ("older Cosmos SDK" /
  hash v1 checkbox) and its `legacySdk` / `legacySdkField` style keys stay. The playground "Form layout" switch is
  gone: it shows only the default forms.
- Temporary package-identification banners, ARM and data-plane request headers, and their package identity constants.

### Added

- React-free `@azure/cosmosdb-resource-components/<api>/headless` entries for `nosql`, `cassandra`, `mongo`, `gremlin`
  and `tables`: core types, validation, request builders, ARM client, services, strings and `createDataPlaneTransport`,
  without loading React or Fluent UI.

### Fixed

- `DataPlaneTransport.createContainer` takes an optional fourth parameter `createDatabase` (default `true`); `false`
  skips creating the parent database when the form uses an existing one.
- `TelemetryEvent.error.message` is now the error category (`ResourceErrorCode`), never raw service text.
- Cassandra proxy `createTable` returns the case-folded (lower-case) keyspace and table ids actually created, and
  appends throughput as `AND cosmosdb_…` when the schema already has a top-level `WITH` clause.
- `IndexingField` radios keep their visible labels as accessible names; the "Turn on/off indexing" text is an
  accessible description.
- The ARM write is no longer sent when the form is closed while authorization is pending.
- Unique-key paths are trimmed before empty entries are filtered out.
- Headless core (models, validation, pricing, request builders, ARM client with LRO, resource service, strings),
  data-plane transport, create and delete hooks, Fluent UI v8 bodies (`/explorer`) and v9 forms (`/portal`).
