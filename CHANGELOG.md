# Change Log

## 0.39.5 (Preview)

### Added

- Added **Connection Diagnostics** for Azure Cosmos DB accounts, Query Editor connections, and emulators. Diagnostics report control-plane and data-plane checks separately, provide inline guidance and actions, offer **Sign in** to retry when Microsoft Entra authentication needs user interaction, and can export reports without identifiers, endpoints, credentials, or query text. ([#3623](https://github.com/microsoft/vscode-cosmosdb/pull/3623), [#3653](https://github.com/microsoft/vscode-cosmosdb/pull/3653))
- Added **Account Overview** advisories with optional cost estimates, and distinguished incomplete metrics evidence from clean results. ([#3566](https://github.com/microsoft/vscode-cosmosdb/pull/3566), [#3567](https://github.com/microsoft/vscode-cosmosdb/pull/3567), [#3638](https://github.com/microsoft/vscode-cosmosdb/pull/3638))
- Added a **Data Modeler** option when creating a database or container. ([#3630](https://github.com/microsoft/vscode-cosmosdb/pull/3630))

### Fixed

- Fixed **Data Modeler** container renaming for screen readers by using a validated VS Code input box instead of an inline field inside the heading. ([#3641](https://github.com/microsoft/vscode-cosmosdb/pull/3641))
- Fixed the `cosmosDB.shell.path` setting to be read only from user or remote settings; workspace settings are ignored, even in trusted workspaces. ([#3647](https://github.com/microsoft/vscode-cosmosdb/pull/3647))
- Fixed partition key recommendations to treat nested paths as single fields. ([#3654](https://github.com/microsoft/vscode-cosmosdb/pull/3654))

### Changed

- Made the migration workflow source-agnostic, including document-oriented sources and schema-only projects, with TTL preservation, migration readiness checks, reuse of remembered decisions, and task-specific guidance loading. ([#3547](https://github.com/microsoft/vscode-cosmosdb/pull/3547), [#3615](https://github.com/microsoft/vscode-cosmosdb/pull/3615), [#3640](https://github.com/microsoft/vscode-cosmosdb/pull/3640), [#3644](https://github.com/microsoft/vscode-cosmosdb/pull/3644), [#3645](https://github.com/microsoft/vscode-cosmosdb/pull/3645), [#3656](https://github.com/microsoft/vscode-cosmosdb/pull/3656))
- Added migration skill evaluations and completed the Oxlint migration.
- Updated localization.
- Updated dependencies.

## 0.39.4 (Preview)

### Fixed

- Fixed extension activation failures in VS Code Server environments, including Dev Containers, SSH, and WSL, when the extension-host launcher path does not exist on disk. ([#3625](https://github.com/microsoft/vscode-cosmosdb/issues/3625))
- Fixed query execution and document loading failures when a system-assigned managed identity credential has a null client ID, including when that credential is only a fallback. ([#3612](https://github.com/microsoft/vscode-cosmosdb/issues/3612))
- Fixed stale **Data Modeler** workload search announcements for screen readers after editing the search text or clearing filters. ([#3590](https://github.com/microsoft/vscode-cosmosdb/issues/3590))

### Changed

- Made **Data Modeler** easier to discover in **Account Overview** with an explanatory callout that can be collapsed to a button and expanded again, with the preference saved locally. ([#3530](https://github.com/microsoft/vscode-cosmosdb/issues/3530))
- Improved unit test network isolation.
- Updated authentication and extension packaging dependencies and lockfile registry handling.

## 0.39.3 (Preview)

### Fixed

- Fixed **Data Modeler** load and save failures to preserve editing access, warn about invalid saved models, and offer retry actions without losing current edits after a save failure. Temporary edits made while saved work is unavailable are clearly marked as unsaved, with recommendations disabled until loading succeeds. ([#3602](https://github.com/microsoft/vscode-cosmosdb/pull/3602))
- Fixed **Data Modeler** workload filtering announcements for screen readers, including search results, selected filters, and clearing filters. ([#3590](https://github.com/microsoft/vscode-cosmosdb/issues/3590))
- Fixed the accessible label for the **Data Modeler** Arrays & nested collections dropdown. ([#3595](https://github.com/microsoft/vscode-cosmosdb/issues/3595))
- Fixed **Account Overview** health details to open in a keyboard-accessible popover with focus restoration, and associated legend tooltips with their focusable labels. ([#3586](https://github.com/microsoft/vscode-cosmosdb/issues/3586), [#3597](https://github.com/microsoft/vscode-cosmosdb/issues/3597))
- Added a persistent visible label to the **Account Overview** container and database search field. ([#3596](https://github.com/microsoft/vscode-cosmosdb/issues/3596))

### Changed

- Replaced repeated **Data Modeler** configuration prompts with tab-visit indicators and Review-page links to unvisited configuration tabs. ([#3506](https://github.com/microsoft/vscode-cosmosdb/issues/3506))
- Updated the unit test runner and Extension Host activation test infrastructure.
- Updated localization.
- Updated dependencies.

## 0.39.2 (Preview)

### Fixed

- Fixed **Data Modeler** validation for document sizes, attribute counts, and array estimates, preserving invalid draft values for correction and treating schema attribute-count mismatches as non-blocking warnings. ([#3581](https://github.com/microsoft/vscode-cosmosdb/pull/3581))
- Fixed **Data Modeler** workload filtering to keep the custom workload option visible. ([#3565](https://github.com/microsoft/vscode-cosmosdb/pull/3565))
- Fixed **Account Overview** portal links opening duplicate browser tabs and removed incorrect heading semantics from the Account details control. ([#3562](https://github.com/microsoft/vscode-cosmosdb/pull/3562), [#3587](https://github.com/microsoft/vscode-cosmosdb/pull/3587))
- Fixed the **Account Overview** health tooltip to stay visible while the health badge has focus, fit the available viewport, and support keyboard scrolling. ([#3560](https://github.com/microsoft/vscode-cosmosdb/pull/3560))

### Changed

- Improved **Data Modeler** workload navigation with options to reset or keep the current model and tracking of input changes between wizard steps. ([#3564](https://github.com/microsoft/vscode-cosmosdb/pull/3564))
- Improved **Data Modeler** dropdown descriptions, property-role options, and accessibility. ([#3563](https://github.com/microsoft/vscode-cosmosdb/pull/3563), [#3565](https://github.com/microsoft/vscode-cosmosdb/pull/3565))
- Updated localization.

## 0.39.1 (Preview)

### Added

- Added **View in Database Hub** for Azure Cosmos DB for NoSQL accounts in public Azure. ([#3529](https://github.com/microsoft/vscode-cosmosdb/pull/3529))
- Added relational migration support for inferring DDL from application code and schema artifacts when supplied DDL is unavailable. ([#3528](https://github.com/microsoft/vscode-cosmosdb/pull/3528))
- Added **Data Modeler** input validation and workload throughput warnings. ([#3518](https://github.com/microsoft/vscode-cosmosdb/pull/3518))

### Fixed

- Fixed **Data Modeler** schema imports to preserve edits made while an import is pending and discard superseded imports. ([#3546](https://github.com/microsoft/vscode-cosmosdb/pull/3546))
- Fixed stale **Data Modeler** recommendations after inputs change, started a fresh Copilot Chat for each recommendation request, and improved recommendation cancellation and result handling. ([#3545](https://github.com/microsoft/vscode-cosmosdb/pull/3545), [#3523](https://github.com/microsoft/vscode-cosmosdb/pull/3523), [#3520](https://github.com/microsoft/vscode-cosmosdb/pull/3520), [#3525](https://github.com/microsoft/vscode-cosmosdb/pull/3525))
- Fixed **Data Modeler** Workload selection highlighting and moved error messages into the wizard footer. ([#3543](https://github.com/microsoft/vscode-cosmosdb/pull/3543), [#3519](https://github.com/microsoft/vscode-cosmosdb/pull/3519))
- Fixed migration provisioning to preserve saved targets and approved capacity choices, allow deployment target names independent of the model, and scope throughput overrides to the recorded model. ([#3474](https://github.com/microsoft/vscode-cosmosdb/pull/3474), [#3472](https://github.com/microsoft/vscode-cosmosdb/pull/3472), [#3478](https://github.com/microsoft/vscode-cosmosdb/pull/3478))
- Fixed migration JSON readers to accept UTF-8 byte-order marks, made canonical ordering locale-independent, and validated portable domain names. ([#3483](https://github.com/microsoft/vscode-cosmosdb/pull/3483), [#3482](https://github.com/microsoft/vscode-cosmosdb/pull/3482), [#3485](https://github.com/microsoft/vscode-cosmosdb/pull/3485))
- Fixed stored procedure parameter validation so invalid JSON and non-array values are rejected instead of silently discarded. ([#3481](https://github.com/microsoft/vscode-cosmosdb/pull/3481))
- Fixed packaged translations, the **Account Overview** Cost Analysis portal link, and account selection in the overview command. ([#3517](https://github.com/microsoft/vscode-cosmosdb/pull/3517), [#3515](https://github.com/microsoft/vscode-cosmosdb/pull/3515), [#3516](https://github.com/microsoft/vscode-cosmosdb/pull/3516))
- Fixed floating Preview badge positioning across webviews. ([#3512](https://github.com/microsoft/vscode-cosmosdb/pull/3512))

### Changed

- Reworked **Data Modeler** query inputs to accept a description, a query, or both; removed the Filters on dropdown, added actionable validation, and corrected default query syntax. Clarified Copilot Chat recommendation and deployment guidance. ([#3549](https://github.com/microsoft/vscode-cosmosdb/pull/3549), [#3556](https://github.com/microsoft/vscode-cosmosdb/pull/3556))
- Improved **Account Overview** with creation progress, directly visible account properties, grouped account actions, and links from Advisor recommendations to the Azure portal. ([#3513](https://github.com/microsoft/vscode-cosmosdb/pull/3513), [#3526](https://github.com/microsoft/vscode-cosmosdb/pull/3526), [#3514](https://github.com/microsoft/vscode-cosmosdb/pull/3514), [#3544](https://github.com/microsoft/vscode-cosmosdb/pull/3544))
- Marked **Account Overview** as Preview and unified Preview badges and tooltips across Account Overview, Migration Assistant, and Data Modeler. ([#3484](https://github.com/microsoft/vscode-cosmosdb/pull/3484), [#3486](https://github.com/microsoft/vscode-cosmosdb/pull/3486))
- Improved **Migration Assistant** tooltip theming and clarified which actions use Copilot Chat; expanded migration tooling, Bicep MCP, and emulator verification guidance. ([#3536](https://github.com/microsoft/vscode-cosmosdb/pull/3536), [#3538](https://github.com/microsoft/vscode-cosmosdb/pull/3538), [#3476](https://github.com/microsoft/vscode-cosmosdb/pull/3476), [#3473](https://github.com/microsoft/vscode-cosmosdb/pull/3473))
- Improved build and end-to-end test reliability, including external skill download recovery and flaky-test reporting.
- Updated localization.
- Updated dependencies.

## 0.39.0 (Preview)

### Added

- Added always-visible folding controls for nested objects and arrays in Query Results JSON, including large-result previews. ([#3299](https://github.com/microsoft/vscode-cosmosdb/issues/3299), [#3305](https://github.com/microsoft/vscode-cosmosdb/issues/3305))
- Added an experimental **Cosmos DB Data Modeler** for designing document models and receiving partition key recommendations, with configuration options to enable the experience. ([#3341](https://github.com/microsoft/vscode-cosmosdb/issues/3341), [#3450](https://github.com/microsoft/vscode-cosmosdb/issues/3450))
- Added a portable **relational migration Skill** for agent-guided source analysis, assessment, document-model design, authorized provisioning, and application code migration. Supports resumable project-local checkpoints, shared and hybrid throughput models, and reusable migration decisions and model snapshots. ([#3403](https://github.com/microsoft/vscode-cosmosdb/issues/3403))
- Added configurable connection timeouts for attached accounts. ([#3456](https://github.com/microsoft/vscode-cosmosdb/issues/3456))

### Fixed

- Fixed webview development server collisions with other extensions by using a distinct, `.env`-configurable port shared with the extension host and failing immediately when that port is occupied. ([#3216](https://github.com/microsoft/vscode-cosmosdb/issues/3216))
- Fixed Query Editor result ownership after connection changes, copying selected JSON text, and copying or exporting a single selected result; clarified copy and export scope labels and prevented freezes with large JSON results. ([#3138](https://github.com/microsoft/vscode-cosmosdb/issues/3138), [#3336](https://github.com/microsoft/vscode-cosmosdb/issues/3336), [#3302](https://github.com/microsoft/vscode-cosmosdb/issues/3302), [#3328](https://github.com/microsoft/vscode-cosmosdb/issues/3328), [#3348](https://github.com/microsoft/vscode-cosmosdb/issues/3348), [#3192](https://github.com/microsoft/vscode-cosmosdb/issues/3192))
- Fixed NoSQL parsing of subquery collection ranges and aggregate functions, validated ranking directions, and bounded parser complexity. ([#3405](https://github.com/microsoft/vscode-cosmosdb/issues/3405), [#3361](https://github.com/microsoft/vscode-cosmosdb/issues/3361), [#3379](https://github.com/microsoft/vscode-cosmosdb/issues/3379))
- Fixed schema analysis of document fields, BSON values, and browser byte arrays, preserved simplified schemas, and corrected variant navigation and failed-update handling. ([#3373](https://github.com/microsoft/vscode-cosmosdb/issues/3373), [#3374](https://github.com/microsoft/vscode-cosmosdb/issues/3374), [#3375](https://github.com/microsoft/vscode-cosmosdb/issues/3375), [#3376](https://github.com/microsoft/vscode-cosmosdb/issues/3376))
- Fixed document tab identity across resources and kept the results grid column menu accessible when closed. ([#3264](https://github.com/microsoft/vscode-cosmosdb/issues/3264), [#3407](https://github.com/microsoft/vscode-cosmosdb/issues/3407))
- Fixed Cosmos DB proxy routing through VS Code, emulator connection detection and port validation, and attaching accounts from the Command Palette. ([#3367](https://github.com/microsoft/vscode-cosmosdb/issues/3367), [#2143](https://github.com/microsoft/vscode-cosmosdb/issues/2143), [#3329](https://github.com/microsoft/vscode-cosmosdb/issues/3329))
- Fixed Cosmos DB Shell MCP server detection to verify server identity. ([#3396](https://github.com/microsoft/vscode-cosmosdb/issues/3396))
- Fixed migration provisioning verification for emulator targets that report an unknown throughput replacement status, while retaining strict verification for Azure targets. ([#3467](https://github.com/microsoft/vscode-cosmosdb/issues/3467))
- Fixed Account Overview advisories and Log Analytics authentication, including default root ETag indexing exclusions, Serverless applicability, and partially available storage metrics. ([#3410](https://github.com/microsoft/vscode-cosmosdb/issues/3410), [#3428](https://github.com/microsoft/vscode-cosmosdb/issues/3428), [#3429](https://github.com/microsoft/vscode-cosmosdb/issues/3429), [#3443](https://github.com/microsoft/vscode-cosmosdb/issues/3443))
- Escaped webview titles before rendering HTML, restricted URI-based attachments to Fabric, removed sensitive telemetry hashes, and scoped emulator TLS exceptions to integration clients. ([#3423](https://github.com/microsoft/vscode-cosmosdb/issues/3423), [#3455](https://github.com/microsoft/vscode-cosmosdb/issues/3455), [#3364](https://github.com/microsoft/vscode-cosmosdb/issues/3364), [#3422](https://github.com/microsoft/vscode-cosmosdb/issues/3422))

### Changed

- Replaced the legacy programmatic **Migration Assistant** workflow with the relational migration Skill, including Chat model selection, phase diagnostics, source-freshness explanations, read-only Review and Fix handoffs, and improved accessibility and recovery controls. Resource provisioning and application edits require explicit authorization. ([#3403](https://github.com/microsoft/vscode-cosmosdb/issues/3403))
- Improved **Migration Assistant** model selection, including model metadata handling and automatic model selection. ([#3466](https://github.com/microsoft/vscode-cosmosdb/issues/3466))
- Improved **Account Overview** navigation, manual refresh, and account actions; added independent health and alert signals, per-period alert counts, and a shared Feedback control; improved dark-theme tooltip contrast and grouped settings with separate Derived advisory controls. ([#3416](https://github.com/microsoft/vscode-cosmosdb/issues/3416), [#3427](https://github.com/microsoft/vscode-cosmosdb/issues/3427), [#3430](https://github.com/microsoft/vscode-cosmosdb/issues/3430), [#3444](https://github.com/microsoft/vscode-cosmosdb/issues/3444), [#3445](https://github.com/microsoft/vscode-cosmosdb/issues/3445), [#3447](https://github.com/microsoft/vscode-cosmosdb/issues/3447), [#3457](https://github.com/microsoft/vscode-cosmosdb/issues/3457))
- Updated the bundled **Cosmos DB best-practices Skill** to upstream 1.4.0, including partition-scoped unique-key guidance, corrected counter increments, and Cosmos DB Shell setup and write-safety rules. ([#3400](https://github.com/microsoft/vscode-cosmosdb/issues/3400), [#3462](https://github.com/microsoft/vscode-cosmosdb/issues/3462))
- Added emulator verification guidance that distinguishes local configuration and sample-data checks from Azure runtime behavior and production readiness. ([#3467](https://github.com/microsoft/vscode-cosmosdb/issues/3467))
- Updated NL2Query guidance and adopted shared Fluent UI and Monaco theming while preserving local overrides. ([#3326](https://github.com/microsoft/vscode-cosmosdb/issues/3326), [#3351](https://github.com/microsoft/vscode-cosmosdb/issues/3351))
- Raised the minimum supported VS Code version to **1.125.0** and the development Node.js requirement to **24.15**. ([#3393](https://github.com/microsoft/vscode-cosmosdb/issues/3393))
- Improved build, release, and end-to-end test reliability.
- Updated localization.
- Updated dependencies.

## 0.37.2 (Preview)

### Fixed

- Prevented command injection when opening Cosmos DB Shell at a database or container whose ID contains shell syntax or control characters. ([#3313](https://github.com/microsoft/vscode-cosmosdb/issues/3313), [#3315](https://github.com/microsoft/vscode-cosmosdb/issues/3315))
- Fixed Cosmos DB Shell startup navigation across older and newer Shell versions, with compatibility guidance and consent-based update notifications that account for custom executable paths. ([#3316](https://github.com/microsoft/vscode-cosmosdb/issues/3316))
- Fixed cancelled Cosmos DB Shell install and update operations to exit silently instead of showing a misleading failure notification. ([#3321](https://github.com/microsoft/vscode-cosmosdb/issues/3321))
- Fixed Fabric artifact tree items to use the Cosmos DB product icon in light and dark themes. ([#3323](https://github.com/microsoft/vscode-cosmosdb/issues/3323))

### Changed

- Migrated the extension's webview transport to the published `@microsoft/vscode-ext-webview` package. ([#3217](https://github.com/microsoft/vscode-cosmosdb/issues/3217))
- Updated localization.

## 0.37.1 (Preview)

### Fixed

- Prevented document data loss and stale overwrites by detecting concurrent edits, preserving conflict recovery state, and cleaning up document sessions when their source disappears. ([#3262](https://github.com/microsoft/vscode-cosmosdb/issues/3262), [#3263](https://github.com/microsoft/vscode-cosmosdb/issues/3263), [#3293](https://github.com/microsoft/vscode-cosmosdb/issues/3293))
- Fixed external URI handling during extension activation. ([#3273](https://github.com/microsoft/vscode-cosmosdb/issues/3273))
- Fixed the Query Editor to show and refresh throughput bucket availability after the account's preview feature registration changes. ([#2727](https://github.com/microsoft/vscode-cosmosdb/issues/2727), [#3296](https://github.com/microsoft/vscode-cosmosdb/issues/3296))
- Sorted tree resources case-insensitively, including resources under attached accounts. ([#3193](https://github.com/microsoft/vscode-cosmosdb/issues/3193))

### Changed

- Expanded the **Account Overview dashboard** with richer metric charts, additional cost, performance, partition, and configuration advisories, partial-coverage guidance for missing Log Analytics permissions or data, RBAC-aware actions, and improved accessibility. ([#3207](https://github.com/microsoft/vscode-cosmosdb/issues/3207))
- Reduced the schema information sent to GitHub Copilot by NL2Query and schema sampling while preserving the statistics needed to generate queries. ([#3261](https://github.com/microsoft/vscode-cosmosdb/issues/3261), [#3297](https://github.com/microsoft/vscode-cosmosdb/issues/3297))
- Improved Query Editor telemetry handling and removed unused query functions. ([#3279](https://github.com/microsoft/vscode-cosmosdb/issues/3279))
- Hardened build and release pipelines with network isolation, pinned signing tooling, reliable status reporting, and more focused workflow triggers and test execution.
- Updated localization.
- Updated dependencies.

## 0.37.0 (Preview)

### Added

- Added an **Account Overview dashboard** for Azure Cosmos DB accounts, with inventory and summary metrics, RU trends, partition health, active alerts, recommendations, and derived advisories. ([#3197](https://github.com/microsoft/vscode-cosmosdb/issues/3197))

## 0.36.0

### Added

- Added a **Quick Start tour** for the NoSQL Query Editor, with contextual tips for query, document, schema, connection, and results actions and commands to replay or reset the tour. ([#3180](https://github.com/microsoft/vscode-cosmosdb/issues/3180))
- Added GitHub Copilot tools and skills for opening and focusing Query Editors, inspecting editor and connection context, sampling data, applying generated queries, and executing the current query. ([#3206](https://github.com/microsoft/vscode-cosmosdb/issues/3206))
- Added support for **query-enabled throughput buckets**, gated on the account's preview feature registration. ([#3189](https://github.com/microsoft/vscode-cosmosdb/issues/3189))

### Fixed

- Improved keyboard and screen reader accessibility throughout the Migration Assistant, including focus management, status announcements, and dialog labeling. ([#3228](https://github.com/microsoft/vscode-cosmosdb/issues/3228), [#3229](https://github.com/microsoft/vscode-cosmosdb/issues/3229), [#3230](https://github.com/microsoft/vscode-cosmosdb/issues/3230), [#3231](https://github.com/microsoft/vscode-cosmosdb/issues/3231), [#3232](https://github.com/microsoft/vscode-cosmosdb/issues/3232))

### Changed

- Reworked **Natural Language to Query (NL2Query)** to use GitHub Copilot tools and skills instead of the previous in-editor generation experience and chat participant. ([#3206](https://github.com/microsoft/vscode-cosmosdb/issues/3206))
- Expanded end-to-end coverage for NL2Query, the Learn menu, Query Editor onboarding, and the Migration Assistant; isolated migration tests from Copilot sign-in. ([#3175](https://github.com/microsoft/vscode-cosmosdb/issues/3175), [#3225](https://github.com/microsoft/vscode-cosmosdb/issues/3225), [#3244](https://github.com/microsoft/vscode-cosmosdb/issues/3244))
- Updated localization.
- Updated several dependencies to address vulnerabilities.

## 0.35.2 (Preview)

### Added

- Added support for the official [Microsoft Fabric extension](https://marketplace.visualstudio.com/items?itemName=fabric.vscode-fabric), letting this extension act as its satellite. Cosmos DB in Fabric commands and experiences (via new tree node providers) now light up directly inside the Fabric workspace view. ([#2921](https://github.com/microsoft/vscode-cosmosdb/issues/2921))
- Added **schema generation from queries** in the NoSQL Query Editor, backed by a new `SchemaService` that provides schema simplification, cascade deletion, and telemetry. ([#3074](https://github.com/microsoft/vscode-cosmosdb/issues/3074), [#3079](https://github.com/microsoft/vscode-cosmosdb/issues/3079))
- Added **Priority Level** support in the Query Editor, allowing requests to be issued with a low or high priority. ([#3007](https://github.com/microsoft/vscode-cosmosdb/issues/3007))
- Added a NoSQL diagnostic that detects and reports **`ORDER BY` used inside a subquery**, which is not supported. ([#3148](https://github.com/microsoft/vscode-cosmosdb/issues/3148))

### Fixed

- Simplified the hotkey mechanism and fixed **Edit / View / Delete** actions on selected rows in the results grid. ([#3168](https://github.com/microsoft/vscode-cosmosdb/issues/3168))
- Improved error handling when generating a query with **NL2Query**. ([#3078](https://github.com/microsoft/vscode-cosmosdb/issues/3078))
- Guarded Fabric provider registration and dropped an abandoned activation call. ([#3161](https://github.com/microsoft/vscode-cosmosdb/issues/3161))
- Corrected several **Learn Microsoft** documentation URLs. ([#3153](https://github.com/microsoft/vscode-cosmosdb/issues/3153), [#3162](https://github.com/microsoft/vscode-cosmosdb/issues/3162))
- Fixed the telemetry property name used for feedback direction in the Query Editor. ([#3127](https://github.com/microsoft/vscode-cosmosdb/issues/3127))
- Added explicit IDs to wizard steps to prevent mangled telemetry. ([#3086](https://github.com/microsoft/vscode-cosmosdb/issues/3086))

### Changed

- The **Migration Assistant** is now gated behind a feature flag and clearly labeled as **Preview**. ([#3176](https://github.com/microsoft/vscode-cosmosdb/issues/3176))
- Refactored the **Azure Cosmos DB Shell** integration into split modules with centralized constants and added tests. ([#3077](https://github.com/microsoft/vscode-cosmosdb/issues/3077))
- Extracted the webview **tRPC** communication layer into dedicated packages. ([#3121](https://github.com/microsoft/vscode-cosmosdb/issues/3121))
- Removed the legacy LLM instructions deployment logic. ([#3125](https://github.com/microsoft/vscode-cosmosdb/issues/3125))
- Unified the `nosql-language-service` provider APIs and documented their options. ([#3114](https://github.com/microsoft/vscode-cosmosdb/issues/3114))
- Aligned the NoSQL query-generation prompt with the language service and removed legacy language-reference injection. ([#3072](https://github.com/microsoft/vscode-cosmosdb/issues/3072))
- Enhanced telemetry tracking and data privacy in the migration process, including correlating DDL extractor telemetry with the session and source database and stamping a baseline run index. ([#3087](https://github.com/microsoft/vscode-cosmosdb/issues/3087), [#3182](https://github.com/microsoft/vscode-cosmosdb/issues/3182), [#3183](https://github.com/microsoft/vscode-cosmosdb/issues/3183))
- Documented the `LOG`/`LOG10` zero-argument limitation in NoSQL. ([#3149](https://github.com/microsoft/vscode-cosmosdb/issues/3149))
- Expanded automated testing: migrated tests to **Vitest**, added **Playwright** end-to-end suites (Query Editor, webviews, relational-migration), enabled React component unit tests, and added a reusable Language Model mock and NL2Query quality test runner. ([#3136](https://github.com/microsoft/vscode-cosmosdb/issues/3136), [#3170](https://github.com/microsoft/vscode-cosmosdb/issues/3170), [#3172](https://github.com/microsoft/vscode-cosmosdb/issues/3172), [#3174](https://github.com/microsoft/vscode-cosmosdb/issues/3174), [#3181](https://github.com/microsoft/vscode-cosmosdb/issues/3181), [#3116](https://github.com/microsoft/vscode-cosmosdb/issues/3116), [#3146](https://github.com/microsoft/vscode-cosmosdb/issues/3146), [#3147](https://github.com/microsoft/vscode-cosmosdb/issues/3147), [#3151](https://github.com/microsoft/vscode-cosmosdb/issues/3151))
- Improved CI reliability by splitting the build and test workflows to run in parallel, tuning CodeQL configuration, and removing disabled workflows. ([#3150](https://github.com/microsoft/vscode-cosmosdb/issues/3150), [#3158](https://github.com/microsoft/vscode-cosmosdb/issues/3158), [#3160](https://github.com/microsoft/vscode-cosmosdb/issues/3160))
- Made Monaco workers load correctly in the dev server. ([#3169](https://github.com/microsoft/vscode-cosmosdb/issues/3169))
- Updated localization.
- Updated several dependencies to address vulnerabilities.

## 0.35.0 (Preview)

### Added

- Added **Natural Language to Query (NL2Query)**, allowing users to generate NoSQL queries from plain-language prompts directly in the Query Editor. The feature uses the active container's sampled schema for grounding, supports follow-up refinements, and lets users send feedback on generated queries. ([#2859](https://github.com/microsoft/vscode-cosmosdb/issues/2859))
- Added **Monaco autocompletion** for the Azure Cosmos DB NoSQL query language, providing context-aware suggestions for keywords, built-in functions, and identifiers based on the connected container's schema. ([#2968](https://github.com/microsoft/vscode-cosmosdb/issues/2968))
- Added a shared **schema sampling** capability with persistence and caching of sampled container schemas. Sampling is gated by a unified consent prompt and the persisted schema is consumed by NL2Query (for prompt grounding), Monaco autocompletion (for context-aware suggestions), the Query Editor (for result schema inference), and the Migration Assistant. ([#2994](https://github.com/microsoft/vscode-cosmosdb/issues/2994), [#2859](https://github.com/microsoft/vscode-cosmosdb/issues/2859), [#3059](https://github.com/microsoft/vscode-cosmosdb/issues/3059))
- Added the **Migration Assistant** for AI-assisted migration from relational databases (RDBMS) to Azure Cosmos DB. Guides users through discovery of source schemas, access pattern analysis, volumetric estimation, application-details capture, and schema/DDL conversion to a Cosmos DB target model. ([#2991](https://github.com/microsoft/vscode-cosmosdb/issues/2991))
- Added integration with the **Azure Cosmos DB Shell**, a lightweight bash-like CLI for interacting with Cosmos DB accounts (separately installable as a .NET global tool from [Azure/CosmosDBShell](https://github.com/Azure/CosmosDBShell)). When the Shell is installed, the extension can launch it directly against a connected account from the tree view. The Shell supports Entra ID, connection string, and Azure CLI authentication; navigation of the account → database → container → item hierarchy with `ls`, `cd`, and `pwd`; data and management operations (`query`, `mkdb`, `mkcon`, `mkitem`, `replace`, `patch`, `rm`); pipelines and scripting with variables, loops, and functions; and an optional MCP server mode for AI-powered automation from GitHub Copilot and other MCP clients. ([#2536](https://github.com/microsoft/vscode-cosmosdb/issues/2536))
- Added a **multi-query active block gutter bar** in the Query Editor that highlights the currently selected/executing query block when the editor contains multiple statements separated by semicolons, making it clear which query will run. ([#3071](https://github.com/microsoft/vscode-cosmosdb/issues/3071))

### Fixed

- Fixed the Throughput Bucket menu being shown when connected to the Cosmos DB Emulator. ([#3058](https://github.com/microsoft/vscode-cosmosdb/issues/3058))
- Fixed dropdown UX in the Query Editor without swallowing telemetry. ([#3036](https://github.com/microsoft/vscode-cosmosdb/issues/3036))
- Fixed button and container styles to use VS Code theme variables for better theme compatibility. ([#3035](https://github.com/microsoft/vscode-cosmosdb/issues/3035))
- Fixed handling of absent index metrics when a query returns zero results. ([#3008](https://github.com/microsoft/vscode-cosmosdb/issues/3008))
- Refactored the Cosmos DB control-plane RBAC implementation. ([#2990](https://github.com/microsoft/vscode-cosmosdb/issues/2990))

### Changed

- Updated learning resources links in the `LearnButton` component. ([#3080](https://github.com/microsoft/vscode-cosmosdb/issues/3080))
- Migrated webview–extension communication to **tRPC** and prepared the codebase for TypeScript 6. ([#2982](https://github.com/microsoft/vscode-cosmosdb/issues/2982))
- Migrated the build system from **webpack to Vite** (ESM-based) and made Vite the default; migrated tests from **Jest to Vitest**. ([#2997](https://github.com/microsoft/vscode-cosmosdb/issues/2997), [#2999](https://github.com/microsoft/vscode-cosmosdb/issues/2999))
- Migrated linting from **ESLint to oxlint** and tightened the lint configuration. ([#2986](https://github.com/microsoft/vscode-cosmosdb/issues/2986), [#2996](https://github.com/microsoft/vscode-cosmosdb/issues/2996))
- Replaced the `ext` namespace with an `ExtensionService` class. ([#2995](https://github.com/microsoft/vscode-cosmosdb/issues/2995))
- Updated `azext` libraries and GitHub Actions workflows for **Node.js 24** compatibility. ([#3082](https://github.com/microsoft/vscode-cosmosdb/issues/3082), [#2989](https://github.com/microsoft/vscode-cosmosdb/issues/2989))
- Refactored the NoSQL AST query layer and added a SELECT query fixture suite with Cosmos DB Emulator integration tests. ([#3005](https://github.com/microsoft/vscode-cosmosdb/issues/3005), [#3011](https://github.com/microsoft/vscode-cosmosdb/issues/3011))
- Enforced a stable provider name for Cosmos DB data provider telemetry and standardized the telemetry duration field. ([#2972](https://github.com/microsoft/vscode-cosmosdb/issues/2972), [#2974](https://github.com/microsoft/vscode-cosmosdb/issues/2974))
- Reduced l10n key size and added validation checks for localization dictionary keys. ([#2977](https://github.com/microsoft/vscode-cosmosdb/issues/2977), [#2980](https://github.com/microsoft/vscode-cosmosdb/issues/2980))
- Improved PR triggers, build summaries, and pipeline reliability. ([#3001](https://github.com/microsoft/vscode-cosmosdb/issues/3001), [#3030](https://github.com/microsoft/vscode-cosmosdb/issues/3030), [#3046](https://github.com/microsoft/vscode-cosmosdb/issues/3046), [#3003](https://github.com/microsoft/vscode-cosmosdb/issues/3003), [#3004](https://github.com/microsoft/vscode-cosmosdb/issues/3004))
- Updated localization.
- Updated several dependencies to address vulnerabilities.

## 0.33.2 (Preview)

### Changed

- Migrated from Slickgrid to React Data Grid to address several accessibility and theming issues. ([#2960](https://github.com/microsoft/vscode-cosmosdb/issues/2960))
- Updated Cosmos DB best practices skill including a set of supplementary rule files for different scenarios. ([#2965](https://github.com/microsoft/vscode-cosmosdb/issues/2965))
- Updated localization.
- Updated several dependencies to address vulnerabilities.

## 0.33.1 (Preview)

### Fixed

- Fixed an issue where the SKILL.md was not packaged correctly. ([#2954](https://github.com/microsoft/vscode-cosmosdb/issues/2954))

## 0.32.0

### Added

- Added support for attaching Cosmos DB accounts to the workspace using a tenant instead of an account key. ([#2620](https://github.com/microsoft/vscode-cosmosdb/issues/2620))
  - The connection string now supports a `TenantId` value.
  - If only the endpoint has been provided, the extension will prompt to sign in and select a tenant.
- Added support for the `telemetry.feedback.enabled` setting.

### Fixed

- Fixed an issue where the contributed chat skill was not properly picked up by GitHub Copilot.
- Fixed an issue where Keyboard shortcuts didn't work in the Query Editor. ([#2949](https://github.com/microsoft/vscode-cosmosdb/issues/2949))

### Changed

- Updated localization.
- Updated several dependencies to address vulnerabilities.

## 0.31.3 (Preview)

### Added

- Added a `chatSkills` contribution, enabling GitHub Copilot to provide contextual Azure Cosmos DB best practices guidance, replacing the previous instructions files. The old deprecated files can be removed using the `CosmosDB AI: Remove LLM instructions from user profile folder` command. ([#2937](https://github.com/microsoft/vscode-cosmosdb/issues/2937))
- Added information about Partition Key naming restrictions with a help button and a "Learn more" link to the Partition Key prompt during Container creation. ([#2144](https://github.com/microsoft/vscode-cosmosdb/issues/2144))

### Fixed

- Fixed an issue where Document and Query session errors were neither logged nor surfaced in the UI. ([#2803](https://github.com/microsoft/vscode-cosmosdb/issues/2803))
- Improved timout handling and timeout error messages. ([#2707](https://github.com/microsoft/vscode-cosmosdb/issues/2707))

### Changed

- Updated the minimum required VS Code version to 1.109.0.
- Updated several dependencies to address vulnerabilities.

## 0.31.2 (Preview)

### Fixed

- Fixed an issue where opening a deleted Item was loading indefinitely ([#2822](https://github.com/microsoft/vscode-cosmosdb/issues/2822)).
- Fixed an issue where Serverless NoSQL accounts were not loading ([#2902](https://github.com/microsoft/vscode-cosmosdb/issues/2902)).
- Fixed an issue where text in Fluent UI tooltips, dropdowns and tabs was invisible for certain dark themes (e.g., Nord)([#2903](https://github.com/microsoft/vscode-cosmosdb/issues/2903)).
- Fixed an issue where LLM assets were added to all Chats without relation to Cosmos DB ([#2901](https://github.com/microsoft/vscode-cosmosdb/issues/2901))

### Added

- Added support for connecting using Read-Only keys, if the user account doesn't have access to all account keys ([#2856](https://github.com/microsoft/vscode-cosmosdb/issues/2856)).

### Removed

- Removed support for discontinued services:
  - MongoDB (RU, Scrapbook)
  - DocumentDB
  - PostgreSQL
  - Graph (Gremlin)
  - Table
  - Cassandra
  - Grammar (Language Server)

> **Note:** For MongoDB support, use the [DocumentDB Extension for VS Code](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-documentdb). For PostgreSQL support, use the [PostgreSQL Extension for VS Code](https://marketplace.visualstudio.com/items?itemName=ms-ossdata.vscode-pgsql).

### Changed

- Update source map configuration for development mode (fixes debugging in VS Code).
- Updated several dependencies to address vulnerabilities.
- Updated the link to the privacy statement in the Readme ([#2896](https://github.com/microsoft/vscode-cosmosdb/issues/2896)).

## 0.31.1 (Preview)

### Fixed

- Fixed an issue where the Query Editor didn't resize properly with it's parent Tab ([#2869](https://github.com/microsoft/vscode-cosmosdb/issues/2869)).
- Added missing translations ([#2878](https://github.com/microsoft/vscode-cosmosdb/issues/2878)).

## 0.31.0 (Preview)

### Added

- Added "Create Database" and "Create Container" nodes to NoSQL accounts and Databases ([#2823](https://github.com/microsoft/vscode-cosmosdb/issues/2823)).
- Added Database/Container selection to the Query Editor toolbar and updated the Query Editor Icon ([#2690](https://github.com/microsoft/vscode-cosmosdb/issues/2690)).
- Added missing filter and sort buttons to Items, Procedures, Triggers and attached Accounts ([#2851](https://github.com/microsoft/vscode-cosmosdb/issues/2851), [#2852](https://github.com/microsoft/vscode-cosmosdb/issues/2852)).
- Enabled Emulator support on Apple Silicon (darwin-arm64) ([#2825](https://github.com/microsoft/vscode-cosmosdb/issues/2825)).
- Updated localization for 13 languages ([#2860](https://github.com/microsoft/vscode-cosmosdb/issues/2860)).

### Fixed

- Fixed an issue where pasting text into the Query Editor was broken ([#2843](https://github.com/microsoft/vscode-cosmosdb/issues/2843)).
- Fixed an issue where creating containers failed with default settings for serverless accounts ([#1931](https://github.com/microsoft/vscode-cosmosdb/issues/1931)).
- Fixed an issue where the Extension Settings were missing in the Extensions Settings section ([#2826](https://github.com/microsoft/vscode-cosmosdb/issues/2826)).
- Updated several dependencies to address security issues.

### Changed

- Updated to React 19 ([#2760](https://github.com/microsoft/vscode-cosmosdb/issues/2760)).
- Improved Tooltips for single items and added tooltips showing partition keys for containers ([#2798](https://github.com/microsoft/vscode-cosmosdb/issues/2798)).
- Renamed the "Create Database Server" wizard and removed MongoDB and PostgreSQL support, please use the specialized extensions instead ([#2862](https://github.com/microsoft/vscode-cosmosdb/issues/2862)).

## 0.30.0

### Changed

- Removed the Preview flag, this is the first GA release of this extension.

## 0.29.0 (Preview)

### Added

- Cosmos DB Items inside the Resources Tree will now be opened with the new DocumentTab experience from the Query Editor fixing several issues where it was not possible to change the `id` or Partition Keys of an item ([#2775](https://github.com/microsoft/vscode-cosmosdb/issues/2775)).

### Fixed

- Fixed an issue where changing Partition Key(s) of an item led to a document validation error making Partition Key changes impossible ([#2764](https://github.com/microsoft/vscode-cosmosdb/issues/2764)).
- Special Partition Key values such as `None` and `null` will be correctly shown in the Query Editor results, making it easier to identify documents stored on special system partitions ([#2764](https://github.com/microsoft/vscode-cosmosdb/issues/2764)).
- Fixed authentication flow with challenge-based authentication and Azure mandatory MFA ([#2749](https://github.com/microsoft/vscode-cosmosdb/issues/2749)).

### Changed

- Improved PostgreSQL deprecation scenario, selecting a PostgreSQL server from Azure Resources will now navigate to the [PostgreSQL extension](https://marketplace.visualstudio.com/items?itemName=ms-ossdata.vscode-pgsql). If the extension is not installed VS Code will ask to install it ([#2800](https://github.com/microsoft/vscode-cosmosdb/issues/2800)).

### Breaking Changes

- New PostgreSQL connections can not be attached to the Azure Workspace. Creating a new PostgreSQL connection will navigate to the [PostgreSQL extension](https://marketplace.visualstudio.com/items?itemName=ms-ossdata.vscode-pgsql) where the new connection can be created ([#2804](https://github.com/microsoft/vscode-cosmosdb/issues/2804)).

## 0.28.2

### Added

- Deploy and manage [LLM instruction files](resources/llm-assets/azurecosmosdb.instructions.md) ([#2758](https://github.com/microsoft/vscode-cosmosdb/issues/2758)).

## 0.28.1

### Added

- Add filtering and sorting capabilities for CosmosDB resources in the Azure Resources view ([#2755](https://github.com/microsoft/vscode-cosmosdb/issues/2755)).

## 0.28.0

### Breaking changes

- PostgreSQL functionality was moved to another [extension](https://marketplace.visualstudio.com/items?itemName=ms-ossdata.vscode-pgsql).
- Gremlin (Graph) and Table databases have been retired.

### Changed

- Fixed throughput buckets submenu.
- Improved accessibility in Query Editor.

## 0.27.0

### Added

- Support for Bulk Deleting selected documents from the NoSQL Query Results with confirmation and status notification ([#2682](https://github.com/microsoft/vscode-cosmosdb/issues/2682)).
- Added support for different Shell environments when running the Shell ([#2697](https://github.com/microsoft/vscode-cosmosdb/issues/2697))

### Changed

- Fixed NoSQL "Index Metrics" parsing and error handling ([#2724](https://github.com/microsoft/vscode-cosmosdb/issues/2724)).
- Fixed various accessibility issues.
- Fixed an issue with container creation where the first partition key was carried over to the next partition key entry causing confusion ([#2703](https://github.com/microsoft/vscode-cosmosdb/issues/2703))
- Minor Bugfixes, component updates and code improvements.

## 0.26.0

### Added

- New configuration setting `cosmosDB.preferredAuthenticationMethod` for the preferred authentication method for Cosmos DB accounts inside a new "Authentication" section (deprecating the `azureDatabases.useCosmosOAuth` setting).
- Support for Managed Identity authentication with Cosmos DB.
- Support exporting selected rows to CSV.
- New `cosmosDB.csvSeparator` setting to configure a custom CSV separator.
- NoSQL Query History is now persisted for each Collection across sessions.
- New 'Open Documents' command to Mongo 'Documents' tree node.
- UriHandler to handle external requests to open/attach a specific account and open the Query Editor.

### Changed

- Fixed "Create Database"/"Create Collection" command spelling for Mongo ([#2452](https://github.com/microsoft/vscode-cosmosdb/issues/2452)).
- Fixed a bug where rendering query results failed with a "Maximum call stack size exceeded" error ([#2624](https://github.com/microsoft/vscode-cosmosdb/issues/2624)).
- Improved Cosmos DB Authentication logic for accounts with `databaseAccount.disableLocalAuth`.
- Renamed "Documents" to "Items" for Cosmos DB.
- Minor Bugfixes, component updates and code improvements.

## 0.25.1

### Added

- A feature to Provide Feedback using a button in the query editor toolbars and a prompt, which will open a survey if you would like to share some feedback about the extension. The prompt will only be shown after the extension has been used for a while and provides an option to be reminded later or to fully opt out from being prompted again.

### Changed

- Fixed a performance issue when reconnecting to Mongo with incorrect auth data.
- Improved NoSQL CSV export compatibility.
- Moved to Node.js 20.0.
- Minor Bugfixes.

## 0.25.0

### Added

- Feature parity across all MongoDB API platforms.
  - Improved Azure Cosmos DB for MongoDB (RU) interface.
  - MongoDB Scrapbook support added for all MongoDB API-supported databases.
- Unified context menus across all experiences.
- Supporting TenantId for CosmosDB authentication
- Improved support for local emulators.
- Added support for the [Cosmos DB Emulator on Linux](https://aka.ms/CosmosVNextEmulator) and macOS (Intel)

### Changed

- Optimized resource tree exploration.
  - Time-consuming queries are now executed only when interacting with a selected cluster.
- Migrated Tree View API from V1 to V2.
- Create server/account command opens Azure Portal with corresponding blade instead of going through command palette wizard.

## 0.24.2

### Changed

- Enhanced error handling.
- Improved index metrics display.
- Made minor adjustments.

## 0.24.1

### Changed

- Fixed several issues around keyboard access and accessibility in general.
- NoSQL query editor toolbar now folds to a menu to fit the window size keeping all elements accessible.
- Fixed some minor issues.

## 0.24.0

### Added

- Added support for Azure Cosmos DB for MongoDB vCore. Azure Resources now lists existing MongoDB vCore clusters.
- Added support for universal MongoDB Cluster connectivity using a connection string (MongoDB Cluster Connections). This supports both MongoDB vCore clusters and other MongoDB cluster platforms.
- New UI for executing queries in the NoSQL account. UI supports viewing results in a table, tree or a JSON view, showing the query stats, the RU cost and Index Metrics.
- New UI for executing search queries in the vCore account. UI supports viewing results in a table, tree or a JSON view.
- New UI for creating, viewing and editing documents in a separate tab.
- New UI supports VS Code theming (except Monarch).

### Changed

- Bumped dependencies to latest versions. Extension still supports Node 18 and VS Code 1.82.0.
- Updated eslint and prettier configurations.

### Removed

- Gulp was removed from the project.
- Husky was removed from the project.

## 0.23.0

### Changed

- Use Entra ID automatically for NoSQL accounts with local auth disabled.
- Don't fetch NoSQL account keys when using Entra ID.

### Added

- Added RBAC permission error handling for NoSQL accounts. If RBAC permission is missing, show a notification with an option to assign a contributor role for the current account and a link to RBAC documentation.

## 0.22.0

- Added support to authenticate with CosmosDB NoSQL database accounts using MS Entra ID.

## 0.21.0

### Changed

- Updated the supported Mongo version when creating a MongoDB database server. [#1999](https://github.com/microsoft/vscode-cosmosdb/issues/1999)
- Fixed a bug which blocks creating a Postgres database. [#2224](https://github.com/microsoft/vscode-cosmosdb/issues/2224)

### Added

- Added support to execute a SQL style NoSQL query in a NoSQL query editor. [#2206](https://github.com/microsoft/vscode-cosmosdb/issues/2206)
- Added support to execute a NoSQL stored procedure. [#2235](https://github.com/microsoft/vscode-cosmosdb/issues/2235)
- Added support to view, create or delete NoSQL triggers. [#2236](https://github.com/microsoft/vscode-cosmosdb/issues/2236)
- Added support to view the offer information of a NoSQL collection. [#1979](https://github.com/microsoft/vscode-cosmosdb/issues/1979)

## 0.20.1

### Changed

- Fixed a bug where the azure user session cannot be auto-detected for Postgres Flexible server. [#2209](https://github.com/microsoft/vscode-cosmosdb/issues/2209)

## 0.20.0

This release adds the initial Azure AD authentication support for PostgreSQL flexible database servers and fixed various bugs. See [0.20.0](https://github.com/microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A0.20.0+is%3Aclosed+) for all closed issues.

### Breaking change

- The extension is migrated to use vscode secretStorage module for storing user credentials [#2137](https://github.com/microsoft/vscode-cosmosdb/issues/2137). If you have local attachments that are broken due to this change, please re-attach them.
- The CosmosDB Graph extension has been removed from the marketplace. Attempting to open the graph explorer will open a documentation suggesting alternative tools for viewing graphs [#2086](https://github.com/microsoft/vscode-cosmosdb/issues/2086).

### Added

- The extension now supports connecting to PostgreSQL flexible database server as Azure AD users. Read this [wiki](https://aka.ms/postgresql-passwordless-wiki) to learn more.

## 0.19.4 - 2023-05-17

### Added

- Add support for the upcoming Azure Resources Focus feature

## 0.19.3 - 2023-02-15

### Added

- Forward compatibility with Azure Resources API v2 @alexweininger in [#2095](https://github.com/microsoft/vscode-cosmosdb/pull/2095)

### Changed

- Remove Preview label for Postgres Flexible by @tonybaloney in [#2058](https://github.com/microsoft/vscode-cosmosdb/pull/2058)
- Fix revealing attached database by @alexweininger in [#2091](https://github.com/microsoft/vscode-cosmosdb/issues/2091)

### Engineering

- Remove version checker action by @alexweininger in [#2046](https://github.com/microsoft/vscode-cosmosdb/pull/2046)
- Replace public-ip with our own util to fix CVE-2022-33987 by @alexweininger in [#2048](https://github.com/microsoft/vscode-cosmosdb/pull/2048)
- Migrate to vscode-azext-dev by @alexweininger in [#2050](https://github.com/microsoft/vscode-cosmosdb/pull/2050)
- Update AppInsights key by @bwateratmsft in [#2052](https://github.com/microsoft/vscode-cosmosdb/pull/2052)
- Add post release version bumper by @alexweininger in [#2053](https://github.com/microsoft/vscode-cosmosdb/pull/2053)
- Use shared Azure Id parsing utils by @alexweininger in [#2054](https://github.com/microsoft/vscode-cosmosdb/pull/2054)
- Rename info-needed-closer by @bwateratmsft in [#2056](https://github.com/microsoft/vscode-cosmosdb/pull/2056)
- Move workflow from root to workflows folder by @alexweininger in [#2057](https://github.com/microsoft/vscode-cosmosdb/pull/2057)
- Change filter for treeItemPicker by @nturinski in [#2038](https://github.com/microsoft/vscode-cosmosdb/issues/2038)
- Finalize CodeQL settings by @bwateratmsft in [#2068](https://github.com/microsoft/vscode-cosmosdb/pull/2068)
- Fix readme badges by @bwateratmsft in [#2070](https://github.com/microsoft/vscode-cosmosdb/pull/2070)
- Skip test suite to enable CodeQL build by @nturinski in [#2081](https://github.com/microsoft/vscode-cosmosdb/pull/2081)
- Add .nvmrc file by @alexweininger in [#2085](https://github.com/microsoft/vscode-cosmosdb/pull/2085)
- Use updated AzExtTreeFileSystem by @alexweininger in [#2094](https://github.com/microsoft/vscode-cosmosdb/pull/2094)

### Dependencies

- Bump extension version post release by @alexweininger in [#2045](https://github.com/microsoft/vscode-cosmosdb/pull/2045)
- Bump moment from 2.29.2 to 2.29.4 by @dependabot in [#2049](https://github.com/microsoft/vscode-cosmosdb/pull/2049)
- Bump loader-utils from 1.4.0 to 1.4.2 by @dependabot in [#2077](https://github.com/microsoft/vscode-cosmosdb/pull/2077)
- Bump yargs-parser and yargs by @dependabot in [#2078](https://github.com/microsoft/vscode-cosmosdb/pull/2078)
- Bump decode-uri-component from 0.2.0 to 0.2.2 by @dependabot in [#2083](https://github.com/microsoft/vscode-cosmosdb/pull/2083)
- Bump qs from 6.10.1 to 6.11.0 by @dependabot in [#2084](https://github.com/microsoft/vscode-cosmosdb/pull/2084)
- Bump @xmldom/xmldom from 0.7.5 to 0.7.8 by @dependabot in [#2074](https://github.com/microsoft/vscode-cosmosdb/pull/2074)
- Bump flat and mocha by @dependabot in [#2088](https://github.com/microsoft/vscode-cosmosdb/pull/2088)
- Bump json5 from 1.0.1 to 1.0.2 by @dependabot in [#2089](https://github.com/microsoft/vscode-cosmosdb/pull/2089)

## 0.19.2 - 2022-06-30

### Changed

- Update @vscode/extension-telemetry to 0.6.2 [#2042](https://github.com/microsoft/vscode-cosmosdb/pull/2042)

## 0.19.1 - 2022-06-01

### Changed

- Update @vscode/extension-telemetry to 0.5.2 [#2032](https://github.com/microsoft/vscode-cosmosdb/pull/2032)

## 0.19.0 - 2022-05-24

We've made some large design changes to the Azure extensions for VS Code. [View App Centric release notes](https://aka.ms/AzCode/AppCentric)

### Changed

- Minimum version of VS Code is now 1.57.0

## 0.18.1 - 2021-08-11

### [Fixed](https://github.com/microsoft/vscode-cosmosdb/milestone/32?closed=1)

- Fixed the ETIMEDOUT issue when signing in to a PostgreSQL Flexible server on multiple machines

## 0.18.0 - 2021-07-21

### Added

- Postgres Flexible Servers (Preview) includes support for Databases, Functions and Stored Procedures

### Changed

- Postgres Single Server defaults to version "11"

### Fixed

- [Bugs Fixed](https://github.com/microsoft/vscode-cosmosdb/milestone/26?closed=1)

## 0.17.0 - 2021-06-22

### Added

- SKU type option is now available while creating PostgreSQL servers
- Option to select either "Provisioned throughput" or "Serverless" model while creating CosmosDB accounts

### Changed

- Icons updated to match VS Code's theme. Install new product icon themes [here](https://marketplace.visualstudio.com/search?term=tag%3Aproduct-icon-theme&target=VSCode)

### Fixed

- [Bugs Fixed](https://github.com/microsoft/vscode-cosmosdb/milestone/30?closed=1)

## 0.16.0 - 2021-02-23

### Added

- Now depends on the "Azure Resources" extension, which provides a "Resource Groups" and "Help and Feedback" view
- Grouped items in all context menus to improve access and readability
- "Attached Emulator..." option added to Attach Database Accounts context menu

### Changed

- "Report an Issue" button was removed from errors. Use the "Help and Feedback" view or command palette instead

### Fixed

- [Bugs Fixed](https://github.com/microsoft/vscode-cosmosdb/milestone/29?closed=1)

## 0.15.1 - 2020-12-04

### Added

- Newly created Azure CosmosDB - MongoDB servers default to version “3.6”

### Changed

- Minimum version of VS Code is now 1.48.0
- Improved extension activation time (by switching to the azure-sdk-for-js)

### Fixed

- [Bugs Fixed](https://github.com/microsoft/vscode-cosmosdb/milestone/25?closed=1)

## 0.15.0 - 2020-09-15

### Added

- Attach PostgreSQL servers by connection string
- PostgreSQL support for integration with App Service extension

### Changed

- PostgreSQL server defaults to version "10"

### Fixed

- [Bugs fixed](https://github.com/microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A0.15.0+is%3Aclosed)

## 0.14.0 - 2020-07-14

### Added

- Use the setting "azureDatabases.batchSize" to configure the Mongo "DBQuery.shellBatchSize" attribute and the batch size when loading children in the tree view.
- Create and edit stored procedures in PostgreSQL. NOTE: only applies to PostgreSQL server versions 11 and above.

### Fixed

- [Bugs fixed](https://github.com/microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A0.14.0+is%3Aclosed)

### Changed

- Results from executing most Mongo commands open in a single read-only editor.

## 0.13.0 - 2020-05-28

In this release, we're rebranding the Cosmos DB Extension to Azure Databases to expand our database support beyond just Cosmos DB. This release also marks the first new database engine: PostgreSQL with other database engines coming later this year.

### Added

- PostgreSQL support
  - Create and view PostgreSQL servers, databases, and functions.
  - Create, edit, and execute PostgreSQL queries

### Fixed

- [Bugs fixed](https://github.com/microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A0.13.0+is%3Aclosed)

### Changed

- Viewing and querying Azure Cosmos DB graphs has been moved to a separate graph-specific extension, [vscode-cosmosdbgraph](https://github.com/microsoft/vscode-cosmosdbgraph)

## 0.12.2 - 2020-03-10

### Fixed

- Language client is not ready yet [#1334](https://github.com/microsoft/vscode-cosmosdb/issues/1334)

## 0.12.1 - 2020-01-22

### Fixed

- When updating a Mongo document, the operation would fail with the following error: `update operation document must contain atomic operators.` [#1298](https://github.com/microsoft/vscode-cosmosdb/issues/1298)
- When importing a `.json` document into a Mongo collection, it would throw the following error: `Error: r.insertedIds is not iterable` [#1307](https://github.com/microsoft/vscode-cosmosdb/issues/1307)

## 0.12.0 - 2020-01-16

### Added

- Support for Private Endpoint Connections
- Collapse All button for Cosmos DB explorer

### Fixed

- When using `find()` in MongoScrapbooks, it would not work properly with chained commands [#981](https://github.com/microsoft/vscode-cosmosdb/issues/981)
- [Bugs fixed](https://github.com/microsoft/vscode-cosmosdb/milestone/18?closed=1)

## 0.11.0 - 2019-09-03

### Added

- Add `mongo.shell.args` setting to allow passing arguments to mongo shell [#1104](https://github.com/Microsoft/vscode-cosmosdb/issues/1104), [#1126](https://github.com/Microsoft/vscode-cosmosdb/issues/1126)

### Changed

- Due to a change in the Azure Cosmos DB Emulator, users must explicitly enable the Mongo DB port when starting the emulator. Updated error messages to point to debugging tips at https://aka.ms/AA5zah5. [#1137](https://github.com/microsoft/vscode-cosmosdb/issues/1137), [#1000](https://github.com/microsoft/vscode-cosmosdb/issues/1000)

### Fixed

- Better shell error handling, add mongo.shell.args setting [#1101](https://github.com/Microsoft/vscode-cosmosdb/issues/1101), [#1092](https://github.com/Microsoft/vscode-cosmosdb/issues/1092), [#1071](https://github.com/Microsoft/vscode-cosmosdb/issues/1071), [#988](https://github.com/Microsoft/vscode-cosmosdb/issues/988), [#838](https://github.com/Microsoft/vscode-cosmosdb/issues/838), [#820](https://github.com/Microsoft/vscode-cosmosdb/issues/820)
- Increase mongo.shell.timeout default value from 5 to 30 [#1115](https://github.com/Microsoft/vscode-cosmosdb/issues/1115)
- Fix document save prompt message [#1021](https://github.com/Microsoft/vscode-cosmosdb/issues/1021)

## 0.10.2 - 2019-05-01

### Fixed

- Handle opening resources to use native vscode APIs
- Running the extension in older versions of VS Code
- Report an issue opening a blank webpage due to a large stack frame

## 0.10.1 - 2019-03-26

### Added

- Wizards are more informative and allow you to redo some steps

### Fixed

- Graph views moved from using previewHtml (deprecated) to Webview API

## 0.10.0 - 2019-02-13

### Added

- Improved startup and installation performance

### Fixed

- Accounts created in portal are not recognized as graph/mongo by the extension [#1018](https://github.com/Microsoft/vscode-cosmosdb/issues/1018)
- Confusing error message when running 'Import Document into a Collection' with no Workspace opened [#961](https://github.com/Microsoft/vscode-cosmosdb/issues/961)
- Improve emulator connection error messages [#1016](https://github.com/Microsoft/vscode-cosmosdb/issues/1016)

## 0.9.1 - 2018-11-28

### Added

- API support for integration with [App Service extension](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-azureappservice)
- Multiple documents, collections, or stored procedures can be viewed/edited at once (thanks [@tec-goblin](https://github.com/tec-goblin))

### [Fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A0.9.1+label%3Abug+is%3Aclosed)

- Refresh button doesn't refresh attached accounts [#904](https://github.com/Microsoft/vscode-cosmosdb/issues/904)
- Some scrapbook parse errors were causing an error alert [#959](https://github.com/Microsoft/vscode-cosmosdb/pull/959)
- Downgrade event-stream version due to [event-stream#116](https://github.com/dominictarr/event-stream/issues/116)

## 0.9.0 - 2018-11-05

### Added

- Mongo
  - Support for [ObjectId, ISODate](https://github.com/Microsoft/vscode-cosmosdb/issues/769) and [regular expression](https://github.com/Microsoft/vscode-cosmosdb/issues/786) [(/pattern/flag)](https://github.com/Microsoft/vscode-cosmosdb/issues/667) syntax in the scrapbook
  - Support for [method chaining](https://github.com/Microsoft/vscode-cosmosdb/issues/785).
  - Ability to [change timeout](https://github.com/Microsoft/vscode-cosmosdb/issues/809) for commands in scrapbook
- Support [importing documents](https://github.com/Microsoft/vscode-cosmosdb/issues/404) into CosmosDB and Mongo databases.
- Support for [sovereign clouds](https://github.com/Microsoft/vscode-cosmosdb/commit/5b573f535cdeba109d7ff037b914575e0172c6bd)
- Support creation of fixed collections and graphs [#295](https://github.com/Microsoft/vscode-cosmosdb/issues/295) and [#504](https://github.com/Microsoft/vscode-cosmosdb/issues/504)

### Fixed

- Collections having two documents of the same id will render properly [#588](https://github.com/Microsoft/vscode-cosmosdb/issues/588) and [#892](https://github.com/Microsoft/vscode-cosmosdb/issues/892)
- Some UI fixes [#576](https://github.com/Microsoft/vscode-cosmosdb/issues/576) and [#873](https://github.com/Microsoft/vscode-cosmosdb/issues/873)
- [Additional bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/milestone/16?closed=1)

### Thank you

A big thank you to the following contributors that helped make the extension even better!

- [Nicolas Kyriazopuolos-Panagiotopoulos @tec-goblin](https://github.com/tec-goblin):
  - Updates to a collection now update the corresponding tree item [PR#856](https://github.com/Microsoft/vscode-cosmosdb/pull/856)
  - Uploading a document by closing it no longer tries to update the closed editor [PR#818](https://github.com/Microsoft/vscode-cosmosdb/pull/818)
  - Fixing tslint issues [PR#829](https://github.com/Microsoft/vscode-cosmosdb/pull/829)
  - Use consistent language for various commands [PR#828](https://github.com/Microsoft/vscode-cosmosdb/pull/828)
  - Fix some typos [PR#810](https://github.com/Microsoft/vscode-cosmosdb/pull/810) and [PR#816](https://github.com/Microsoft/vscode-cosmosdb/pull/816)
- [Nguyen Long Nhat @torn4dom4n](https://github.com/torn4dom4n), for updating our tasks [PR#887](https://github.com/Microsoft/vscode-cosmosdb/pull/887)

## 0.8.0 - 2018-07-05

### Added

- Improved scrapbook experience with better error handling. We now [highlight errors on the scrapbook as you type](https://github.com/Microsoft/vscode-cosmosdb/issues/471)!
- See your [stored procedures for graph accounts](https://github.com/Microsoft/vscode-cosmosdb/issues/422) too!
- [Document labels](https://github.com/Microsoft/vscode-cosmosdb/issues/381) in the tree view are now more descriptive.

### Fixed

- Scrapbook: can now parse commands with [single quotes](https://github.com/Microsoft/vscode-cosmosdb/issues/467) or [no quotes](https://github.com/Microsoft/vscode-cosmosdb/issues/467). Examples from the mongo docs should now work when directly pasted.
- Fewer timeout errors on [running commands in the emulator](https://github.com/Microsoft/vscode-cosmosdb/pull/731).
- We correctly parse [collection names with dots](https://github.com/Microsoft/vscode-cosmosdb/issues/666)
- Invalid database accounts will not [prevent the tree from loading](https://github.com/Microsoft/vscode-cosmosdb/issues/628)
- [Additional bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?page=1&q=is%3Aissue+milestone%3A0.8.0+is%3Aclosed)

## 0.7.2 - 2018-06-08

### Added

- [Support DNS Seedlist Connection Format](https://github.com/Microsoft/vscode-cosmosdb/pull/670) for mongo connection strings (mongodb+srv://). Thanks [@plusn-nuri](https://github.com/plusn-nuri)!

### Fixed

- [Support for Extended JSON in scrapbook queries](https://github.com/Microsoft/vscode-cosmosdb/issues/621)
- [Updating mongo documents without an ObjectID in the ID field ](https://github.com/Microsoft/vscode-cosmosdb/issues/534)
- [Log of fixed bugs](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A0.7.2+is%3Aclosed)

## 0.7.1 - 2018-05-10

### [Fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.7.1%22+is%3Aclosed+label%3Abug)

- Fixed error "Unexpected Experience Value" when retrieving database accounts

## 0.7.0 - 2018-05-04

### Added

- Mongo
  - CodeLens support for scrapbook
  - Execute all commands in a scrapbook, allowing you to use scrapbooks as scripts
  - Support for ObjectIDs, ISODate, and extended JSON data types in document views

- SQL
  - View, open, edit and update Stored Procedures

- Miscellaneous
  - Error messages are now modal
  - Open newly created docs in editor

### Changed

- Moved Azure CosmosDB Explorer to new Azure view container instead of file explorer

### Fixed

- [Better error messages for connection strings](https://github.com/Microsoft/vscode-cosmosdb/pull/600)
- [Don't throw errors on dropping non-existent collections](https://github.com/Microsoft/vscode-cosmosdb/pull/541)
- [Errors no longer written to output in the middle of writing a scrapbook command](https://github.com/Microsoft/vscode-cosmosdb/issues/516)
- [Additional bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.7.0%22+is%3Aclosed+label%3Abug)

## 0.6.0 - 2018-04-09

### Added

- Mongo
  - mongo.shell.path setting no longer required if shell is in system path
  - Allow mongo.shell.path to be specified in workspace settings as well as user settings
  - No longer asking for an id for new documents
  - Connected database is now persisted between sessions
  - Improvements to scrapbook setup and error handling

- Azure subscriptions
  - New "filter" button on subscription nodes
  - New "Open in Portal" menu item for subscriptions

- Miscellaneous
  - New "Report an Issue" button on error dialogs

### Fixed

- [Allow access to multi-tenant mongo server](https://github.com/Microsoft/vscode-cosmosdb/issues/473)
- [Can only run the first command in a Mongo Scrapbook on Windows](https://github.com/Microsoft/vscode-cosmosdb/issues/386)
- [Projections Not Working In Mongo Scrapbooks](https://github.com/Microsoft/vscode-cosmosdb/issues/214)
- [Additional bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.6.0%22+is%3Aclosed+label%3Abug)

## 0.5.1 - 2018-03-23

### Fixed

- [Bug fixed](https://github.com/Microsoft/vscode-cosmosdb/issues/372)

## 0.5.0 - 2018-03-05

### Fixed

- [Bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.5.0%22+is%3Aclosed+label%3Abug)

### Added

- DocumentDB and Mongo
  - Allow updating documents and collections re-opened from a previous VS Code session
- Mongo
  - Delete databases

## 0.4.0 - 2018-01-25

### Added

- Attach to Cosmos DB emulator
- Run commands from the command palette

### Fixed

- [Bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.4.0%22+is%3Aclosed+label%3Abug)

## 0.3.0 - 2017-12-15

### Added

- Attach Cosmos DB accounts by connection string
- Graph:
  - Customize the color and display text of vertices through VS Code settings
  - By default, display vertex IDs and labels and choose vertex color based on label
  - Honor current VS Code theme

### Fixed

- [Bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.3.0%22+is%3Aclosed+label%3Abug)

## 0.2.2 - 2017-12-04

### Added

- View, edit, and persist a Mongo collection
- Edit and persist the result of a Mongo command

## 0.2.1 - 2017-11-16

### Fixed

- [Graph bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.2.1%22+is%3Aclosed+label%3Abug)
  - Source to target arrows are backwards
  - Side effects from executing a Gremlin query can occur twice
  - Duplicate vertices can show up in graph viewer
  - Query performance improved for large graphs

## 0.2.0 - 2017-11-10

### Added

- Graph:
  - View/Create/Delete databases and graphs
  - Click on a graph to visualize data
  - Query graph using [Gremlin](https://docs.microsoft.com/azure/cosmos-db/gremlin-support)
- DocumentDB:
  - View/Create/Delete databases, collections, and documents
- Mongo
  - View documents in the explorer
- DocumentDB and Mongo:
  - Click on a document to open in the editor
  - Edit a document and persist changes to the cloud

### Removed

- View Mongo documents in 'result.json' by clicking on a collection in the explorer
- Edit and persist the result of a Mongo scrapbook command

### Fixed

- [Bugs fixed](https://github.com/Microsoft/vscode-cosmosdb/issues?q=is%3Aissue+milestone%3A%220.2.0%22+is%3Aclosed+label%3Abug)

## 0.1.1 - 2017-09-19

### Changed

- Correctly set version to preview

## 0.1.0 - 2017-09-19

### Added

- Cosmos DB UI component (sash)
- Connect to local MongoDB
- Create Cosmos DB (with MongoDB adaptor)
- Connect to Cosmos DB via MongoDB adaptor
- Command to launch the `mongo` shell
- Rich MongoDB intellisense in scrapbooks
