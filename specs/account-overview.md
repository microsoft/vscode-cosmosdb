# Account Overview: implementation specification

**Audience:** maintainers and coding agents. For product usage, read the
[user guide](../docs/account-overview-dashboard.md).

**Scope:** the Account Overview implementation in this repository, including the health-module extraction.
This is an as-implemented specification, not a roadmap or a claim that every described change has been released.
Requirements apply to the current implementation unless explicitly labeled **Known limitation** or **Not implemented**.
`MUST` identifies behavior to preserve; a deliberate behavior change requires updating this specification and its tests.
If code, tests and this document disagree, identify the discrepancy rather than silently choosing a new behavior.

## Contents

- [1. Vocabulary and ownership](#1-vocabulary-and-ownership)
- [2. Loading, refresh and navigation](#2-loading-refresh-and-navigation)
- [3. Metric calculations](#3-metric-calculations)
- [4. Inventory and partition distribution](#4-inventory-and-partition-distribution)
- [5. Health](#5-health)
- [6. Alerts and Azure Advisor](#6-alerts-and-azure-advisor)
- [7. Derived advisories](#7-derived-advisories)
- [8. Actions, permissions and feedback](#8-actions-permissions-and-feedback)
- [9. Verification contract](#9-verification-contract)
- [10. Known limitations and excluded work](#10-known-limitations-and-excluded-work)

## 1. Vocabulary and ownership

| Term                   | Exact meaning                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Account                | The Azure resource ID bound to the panel's host context. Header filters do not change this identity.                          |
| Chart scope            | Account, database, or the contract's database/container pair. The current header offers account/database scope only.          |
| Chart window           | `1H`, `24H`, or `7D`; controls displayed metrics, inventory RU peak and the selected partition distribution.                  |
| Diagnostic window      | A rule-specific interval independent of the chart window. See section 7.                                                      |
| Observation            | A sample with a valid timestamp and a finite numeric value in the requested aggregation field. Zero is an observation.        |
| Available              | A result-specific flag, not proof of complete account coverage. Successful empty alert lists differ from empty metric series. |
| Applicable             | Whether account metadata permits a metric, independently of observations, transport success and emission family.              |
| Account health         | Extension diagnostic severity, not Azure Resource Health, availability, provisioning status or a service-level objective.     |
| Row health             | One inventory container's diagnostic severity. It has different escalation rules from account health.                         |
| Active alert           | `monitorCondition = Fired`, regardless of incident workflow state.                                                            |
| Workflow state         | Azure `alertState`: New, Acknowledged or Closed. Separate from monitor condition.                                             |
| Recommendation         | Azure Advisor output.                                                                                                         |
| Derived advisory       | A finding computed by the extension's detector registry. Its High/Medium/Low severity is not account health.                  |
| Partition              | A physical partition. These views do not enumerate logical partition-key values.                                              |
| Capacity mode          | Serverless or Provisioned throughput. Manual/autoscale are offer modes within provisioned capacity.                           |
| Total throughput limit | Account-wide allocation cap; not consumed RU, reserved capacity or a performance measurement.                                 |

All Azure reads and writes run on the extension host using the bound account's Azure credentials.
The webview communicates through tRPC and MUST NOT acquire Azure tokens or perform Azure SDK calls.
Overview supports NoSQL inventory and its dependent diagnostics; unsupported API paths return structured unsupported results.

### Module responsibilities

Paths below are relative to `src/`.

| Module                                                          | Owns                                                                                                                        | Does not own                                                  |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `panels/accountOverview/overviewHealthModel.ts`                 | Pure base-health derivation, escalation, final health resolution, row fallback, semantic checklist outcomes and tab signals | Fetching, localization, React, Azure runtime clients          |
| `webviews/cosmosdb/AccountOverview/useOverviewHealthSignals.ts` | Account request-health and Fired-summary lifecycles, retained alert evidence, per-source sequencing, awaitable refresh      | Inventory, list filters, global Refresh, severity thresholds  |
| `webviews/cosmosdb/AccountOverview/AccountHealthStatus.tsx`     | Localized badge, checklist, health live status and tab explanations                                                         | Data acquisition or a second escalation policy                |
| `webviews/cosmosdb/AccountOverview/AccountOverview.tsx`         | Section coordination, shared filters, actions, navigation and global Refresh                                                | A duplicate health policy or separate alert-summary lifecycle |
| `panels/accountOverview/metrics/contracts.ts`                   | Metric keys, applicability and wire result types                                                                            | SDK acquisition or chart presentation                         |
| `panels/accountOverview/metrics/hostFetchers.ts`                | Metric queries, bucket merging, storage/document special cases                                                              | Localized labels                                              |
| `webviews/cosmosdb/AccountOverview/metrics/descriptors.ts`      | Labels, units, grouping and tile reduction                                                                                  | Azure metric names and collection                             |
| `panels/accountOverview/services/advisories/collect.ts`         | Evidence collection and per-rule coverage                                                                                   | Detector decisions                                            |
| `panels/accountOverview/services/advisories/engine.ts`          | Pure detector execution, supersession and ordering                                                                          | Azure calls, UI dismissals                                    |

The model's service DTO imports MUST remain type-only. Existing service exports of `deriveAccountHealth`,
`escalateAccountHealth` and `AccountHealthSignals` re-export the shared model for compatibility.
The hook's lifetime is identified by the **stable root tRPC client**, not `client.accountOverview`:
nested tRPC property access can create new proxies.

## 2. Loading, refresh and navigation

### Initial state

Without a tree node, Overview commands use the Azure Cosmos DB resource picker and stop at the account.
They MUST NOT pass a child-context filter, which would add a recursive selection step inside the account.
Commands invoked with an account tree node bypass the picker.

The default tab is Monitoring unless explicit navigation requests another destination.
Chart window defaults to `24H`; chart scope defaults to all databases.
The alert list defaults to `1d` and `Fired`. Partition selection defaults to the first inventory row.
Provisioned accounts initially select Normalized RU; confirmed Serverless accounts select Total request units.
Once an applicable metric is explicitly selected, late metadata, Refresh and filter changes MUST preserve it.
Explicit navigation to an inapplicable metric selects consumed RU. Metadata removing a focused metric moves focus
to the selected applicable tile while the webview owns focus.

There is no polling, refresh-on-editor-visibility, or automatic refresh timer.
Opening a panel starts initial reads even for sections on hidden tabs.
Switching tabs preserves filters, selection and local section state.

### Manual feedback

The header uses the same shared smiley/menu component as Query Editor, adjacent to Refresh.
The menu dispatches `accountOverview.provideFeedback`, opening the existing NoSQL survey with an Overview-specific
bounded trigger name. The shared survey helper enforces `telemetry.feedback.enabled`; a live subscription also updates
button visibility and disposes its configuration listener on unsubscribe/abort.
Feedback remains usable during metric loading. Action failures use the existing native notification route.
The feedback mutation waits for the browser launch; both a refused launch (`false`) and a rejected launch propagate
to that notification route rather than completing successfully. The survey helper does not display a duplicate notification.
No Overview usage scoring, additional questionnaire or automatic survey prompt is introduced.

### Extension telemetry

`cosmosDB.accountOverview.webview.tabViewed` records `tab = monitoring | databases | advisories` and
`trigger = initial | user | navigation`. The initial event waits until the dashboard can render its tabs and the webview
document is visible. Loads and navigation in a hidden retained webview remain pending until `visibilitychange` reveals it;
only the latest pending destination is reported, without refetching data.
A changed selection emits once; selecting the current tab, rerendering, refreshing, or changing filters does not.
An explicit Explorer navigation emits once for the resulting tab, including reopening the same destination.
All Overview RPCs and webview events share the in-memory random `panelId` used by the panel's `opened` and `closed` events.
It is not derived from account identity.

Existing `cosmosDB.rpc.<type>.accountOverview.<procedure>` events retain their timing and thrown-error handling.
A dedicated Account Overview middleware runs inside the existing RPC telemetry scope. It registers account and
sensitive input masks before validation or service work, then enriches that same event from the completed read result.
Resolvers reuse these masks; newly acquired credentials and separate nested telemetry contexts register their own masks.
Read helpers and advisory collection do not receive telemetry contexts or reporting callbacks.
The shared telemetry adapter propagates a required `actionContext` through tRPC's context override typing.
The Overview middleware requires that enriched context, so removing or reordering its telemetry prerequisite is a
compile-time error rather than a runtime assertion failure.
Read RPCs additionally report `dataResult = complete | partial | unavailable`, a numeric `readFailureCount`
(distinct source/kind/reason combinations), and sorted, deduplicated `readFailureSources`, `readFailureKinds`
and `readFailureReasons` when failures exist. These failures have `errorCategory = infrastructure`.
Canceled invocations retain the outer runner's `result = Canceled` classification without an infrastructure error category.
Diagnostics include caught failures, optional-client failures and partial Log Analytics responses observed before the
read completes, even when the RPC returns a usable fallback. Unfinished sibling reads never delay that fallback;
their later failures remain in sanitized local Output and do not mutate the completed result or emitted telemetry.
Successful empty reads have zero failures, not an exception.
Advisory results with an unavailable metric or log source report partial data even when a configuration-only fallback
remains available; this does not create an exception or an artificial read failure.
Storage reads with an unavailable data or index component also report partial data without inventing read failures.
Metric reads attach only the metric enum, time-range enum and account/database/container scope kind;
partition reads attach the effective RU/storage mode and time range. Account actions attach the bounded action enum.
Advisory collection reports finding/check counts, per-tier coverage booleans and cost-failure categories,
never finding evidence, metric values, billing amounts or scoped identifiers.

Each registered detector also returns a pure coverage summary; it does not receive telemetry contexts or callbacks.
The existing advisory RPC event reports `detector<Rule>Status` as `evaluated`, `notApplicable`, `insufficientData`,
`unavailable` or `partial`. `EvaluatedCount` and `MatchedCount` are numeric measurements under the same prefix;
nonzero `NotApplicableCount` and `InsufficientDataCount` are also measurements. Counts describe actual input evaluations,
not inferred missing resources. Matches are counted before supersession or UI dismissal.
Source failures add sorted, deduplicated `detector<Rule>UnavailableReasons` from the shared unavailable-reason enum.
Known targets without observations remain insufficient/partial; a known empty eligible target set is not applicable.
Failed or incomplete inventory never implies zero targets, and missing-resource counts are not fabricated.
Completed checks remain partial when incomplete throughput inventory leaves other targets potentially eligible.
Age-read failures affect detector coverage only when an eligible target still lacks its required age evidence;
redundant failures remain in source diagnostics without reducing completed detector coverage.
Partition checks compare observations from the same region and comparable time buckets. Independent
`PhysicalPartitionCount` evidence establishes whether the observed partition series cover each configured region; it
does not supply missing utilization or storage measurements. Known-young age gates still apply. Failed count reads and
unresolved age reads remain separately visible in source/coverage diagnostics. An incomplete read can establish
observed skew, but cannot prove single-partition applicability, balanced load/storage, or whole-offer saturation.
Age dependency attribution indexes only unresolved scopes and scans observations at most once, without nested scope searches.
Missing throttle observations are never replaced with synthetic values or counted as under-provisioning evaluations.
Successful empty observations are distinct from failed reads and may be insufficient evidence. Empty idle consumption
does not establish idleness. Disabled indexing skips storage reads and is not applicable. A single observed partition
is not applicable to a skew check only when the independent evidence confirms complete coverage. User-excluded paths
do not suppress indexing checks.
DX-021 preserves the measured HTTP 429 count and rate independently of operation attribution.
Sufficient query traffic with known low fan-out is a completed negative evaluation, not proof of container inapplicability.
Missing configuration fields remain insufficient evidence, not a failed workload-data dependency.
Required log-query failures affect only their dependent rules; optional cost, request-charge or consistency-charge
enrichment does not change detector coverage. No per-container or detector-entry/exit events are emitted.
After sufficient traffic and at least 1% throttling are established, the operation breakdown is read.
An empty, denied or unreconciled breakdown is `insufficient_data` for attribution, not an evaluated negative.
Denied reads retain their `rbac` reason. Recommendations show the measured 429s separately from alerts and
identify incomplete attribution without naming an operation or providing operation-specific advice.

`cosmosDB.accountOverview.webviewError` records subscription failures, render failures and unhandled JavaScript
errors/rejections with `errorCategory = webview`, `failureKind` and an optional bounded subscription name.
It deliberately omits original messages, stacks and rejection payloads. Query/mutation errors are reported only by
the existing host RPC middleware, not again by a client RPC observer. Global webview error/rejection handlers also
exclude tRPC client errors. Telemetry failures are caught locally and excluded from recursive reporting.
There is no additional client RPC telemetry middleware: tab visits depend on visible React state, while ErrorBoundary,
global handlers and subscription callbacks cover failures outside ordinary query/mutation execution.

The host validates webview telemetry names and property values against a bounded schema and drops unknown fields.
Webview event and read-result schemas live in the telemetry contract; diagnostic categories share one runtime list
with their domain types rather than maintaining separate telemetry enums.
No account/resource identities, database/container names, partition keys, URLs, queries, error payloads or deterministic
hashes are added as telemetry fields. Detailed sanitized diagnostics remain in local Output.
Background reads and best-effort telemetry suppress native notifications. Existing inline errors and the single native
notification owner for explicit auxiliary actions remain unchanged; ordinary RPC failures still reach their caller.

### Refresh dependency matrix

| Trigger                                       | Reads or state changes                                                                                                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open panel                                    | Summary, inventory, all nine metric series, inventory metrics, account request health, Fired summary, alert list, Advisor, derived advisories; partition read once a container and applicability are known |
| Full Refresh                                  | All of the above; partition read only if a container is selected                                                                                                                                           |
| Change chart window                           | All metric series, inventory metrics, selected partition distribution                                                                                                                                      |
| Change database scope                         | All metric series only; Service availability remains account-scoped                                                                                                                                        |
| Change partition container or RU/Storage mode | Selected partition distribution only                                                                                                                                                                       |
| Change alert window or Active/Resolved        | Alert detail list only                                                                                                                                                                                     |
| Select metric, switch tab, return to editor   | No new data read solely for that event                                                                                                                                                                     |
| Successful database/container creation        | Inventory reload; not a full metric/health/advisory refresh                                                                                                                                                |
| Dismiss derived advisory                      | Add its ID to this mounted dashboard's dismissal set; no Azure write                                                                                                                                       |

**R1.** Full Refresh uses settled outcomes and waits for every scheduled section, even after a failure.
Concurrent full-Refresh invocations are suppressed. The two account signals are scheduled through one
`refreshHealthSignals()` call, not separately in nested refresh helpers.

**R2.** Trend, inventory, inventory-metric, partition and alert-list publication use latest-request guards.
The health hook has independent monotonic counters for account health and Fired summary.
An obsolete health response, error or `finally` MUST NOT overwrite current state or invoke the error callback.
Cleanup invalidates in-flight health publications; a root-client change clears retained health evidence.

**R3.** The health hook sets both loading flags during refresh and waits for both reads.
Its boolean result is true only if both operations fulfilled with true.
A structured unavailable Fired summary returns false except for `unsupported`; transport failures return false.
Transport failures call the current error callback; structured unavailable results are represented by their DTO state.
Changing callback identity alone MUST NOT trigger collection.

**R4.** Header controls are locked by explicit Refresh or pending trend, inventory-metric, account-health,
partition, alert-list, Fired-summary, Advisor or derived-advisory loading.
The spinner on Refresh represents explicit Refresh or a pending user header-filter update, not initial loading.
Locked header/alert selectors remain focusable but cannot activate or change selection.
Alert selectors remain locked until the entire full Refresh settles.

**R5.** Charts generated at is webview `Date.now()` when the latest accepted trend batch is published,
provided at least one result is available. It is absent when that batch has no available result.
It is not a metric DTO's `generatedAt`, the latest Azure sample timestamp, an ingestion timestamp
or the freshness of every section.

**R6.** Explorer navigation reuses the existing panel, closes advisory dialogs/open selectors for a new explicit
navigation revision, and preserves data filters. Generic navigation focuses the destination tab;
metric navigation selects the metric and focuses its chart region. A replayed revision or background completion
MUST NOT refocus the view or dismiss a dialog.
Metric navigation MUST wait for the requested selection to commit before focusing the chart, including when
an inapplicable metric resolves to consumed RU, so the focus event exposes the destination's name and content.

## 3. Metric calculations

Sources: [contracts](../src/panels/accountOverview/metrics/contracts.ts),
[host fetchers](../src/panels/accountOverview/metrics/hostFetchers.ts),
[shared sample helpers](../src/panels/accountOverview/services/shared.ts),
[presentation descriptors](../src/webviews/cosmosdb/AccountOverview/metrics/descriptors.ts).

### 3.1 Windows, observations and reduction

Chart presets are `1H = 1 hour/PT1M`, `24H = 24 hours/PT5M`, `7D = 7 days/PT1H`.
The actual query interval is the coarser of the preset and the metric's minimum supported interval.
Each host query ends at its own collection time; Refresh does not establish a transactional cross-source snapshot.

`Maximum`, `Average`, `Total` and `Count` read only `maximum`, `average`, `total` and `count`, respectively.
No fallback to another aggregation field is permitted. Missing/null/non-finite values are skipped.
The shared timestamp parser skips invalid timestamps; the document-count fetcher has a legacy exception noted below.
Generic same-timestamp collisions sum for Total/Count and take maximum for Maximum/Average.
In particular, merging Average series is **not** a sample-weighted average.
Generic points are sorted by timestamp; peak is the largest observed bucket.

| Key / visible label                              | Azure metric and aggregation                                                                        | Minimum interval | Tile reduction                                | Family   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------- | -------- |
| `normalizedRu` / Normalized RU                   | `NormalizedRUConsumption`, Maximum                                                                  | PT1M             | Peak                                          | State    |
| `totalRequests` / Total requests                 | `TotalRequests`, Count                                                                              | PT1M             | Sum of buckets                                | Activity |
| `totalRequestUnits` / Total request units        | `TotalRequestUnits`, Total                                                                          | PT1M             | Sum of buckets                                | Activity |
| `metadataRequests` / Metadata requests           | `MetadataRequests`, Total                                                                           | PT1M             | Sum of buckets                                | Activity |
| `serverLatency` / Server-side latency            | `ServerSideLatencyDirect` and `ServerSideLatencyGateway`, Average; maximum of the two per timestamp | PT1M             | Peak of merged averages                       | Activity |
| `serviceAvailability` / Service availability     | `ServiceAvailability`, Average; always account-scoped                                               | PT1H             | Latest observed value                         | Activity |
| `dataIndexUsage` / Data + index usage            | `DataUsage` and `IndexUsage`, Maximum; component rules below                                        | PT5M             | Latest observed bucket's available components | State    |
| `provisionedThroughput` / Provisioned throughput | `ProvisionedThroughput`, Maximum                                                                    | PT5M             | Latest observed value                         | State    |
| `documentCount` / Document count                 | `DocumentCountV2`, Maximum; collection snapshot rules below                                         | PT5M             | Latest combined snapshot                      | State    |

Total request units is a volume in RU over the window, not RU/s. Provisioned throughput is RU/s.
Normalized RU is already a percentage; MUST NOT divide it by provisioned throughput.
Its 100% reference is a percentage ceiling, not a second RU/s series.
Latency is server-side, not end-to-end latency or a latency percentile.
Latest means the last **observed** value, not a claim that Azure has a sample for the current instant.

The UI groups applicable tiles State then Activity, preserving descriptor order within each group.
Inapplicable tiles are omitted. Family affects presentation, not applicability or health.
Formatting rounds percent/ms to integers, count/RU values compactly, and byte values with binary divisors
1024/1024²/1024³ despite the current KB/MB/GB labels. Comparisons operate on unrounded values unless specified otherwise.

### 3.2 Applicability and unavailable states

Confirmed Serverless metadata makes only `normalizedRu` and `provisionedThroughput` not applicable.
Their router returns a structured reason before Monitor-client acquisition/query.
The UI omits their tiles, inventory throughput/normalized-RU columns and throughput-mode filter.
The header omits the provisioned-throughput cap. Inapplicable chart links select consumed RU instead.
If metadata removes a focused tile, focus moves to the selected applicable tile without stealing focus from another editor.
An account throughput cap, absent metric data or failed request MUST NOT establish Serverless.
Unknown capacity metadata yields unknown applicability, not not-applicable.

| State                                 | Required interpretation                                     |
| ------------------------------------- | ----------------------------------------------------------- |
| Observed zero                         | Render 0 in the metric's unit                               |
| `available: false`, `reason: noData`  | No usable observations/result; not evidence of good health  |
| `applicability.status: notApplicable` | Omit the metric tile, table column and associated controls  |
| `reason: rbac`                        | Permission-related failure                                  |
| `reason: unsupported`                 | An explicitly unsupported source/API                        |
| Metric `reason: error`                | Request failed; distinct from a successful empty query      |
| Loading                               | Pending operation; not an observation or a proof of absence |

Metric fetchers, storage components and account request-health use `metricFailureReason`: recognized 403/Forbidden/
AuthorizationFailed becomes `rbac`, other caught failures become `error`.
Legacy `classifyUnavailable` instead maps non-permission errors to `noData`; alerts, Advisor and some advisory paths
still use it. The spec MUST NOT imply that every `noData` in every DTO proves a successful empty Azure query.

A failed metric request replaces only its tile's result. A chart batch MUST retain other successful metrics.
For the generic latency fetcher, failure of either metric-name query fails that tile; storage has independent partial reads.

### 3.3 Storage

Each data/index component is either `{status: available, bytes, timestamp}` or
`{status: unavailable, reason}`. A storage summary is:

1. Both components available: complete, bytes = data + index.
2. Exactly one available: partial, bytes = the available component.
3. Neither available: unavailable, no numeric total.

**Monitoring:** queries use the selected window/scope. Components match only at an identical timestamp.
`MetricPoint.value` exists only for a complete total at that timestamp; component observations remain on partial points.
The Data and Indexes chart series are independent, solid and dashed respectively.
No interpolation/forward-fill of a missing component is permitted.
If consecutive observed timestamps are more than one effective bucket apart, the host inserts an empty point at
`previous timestamp + bucketMs` to break both lines. It does not synthesize every missing bucket.
The tile uses components at the newest observed timestamp, even if an older point had a complete total.
Point tooltips expose component values/reasons; an entirely unavailable component has a legend explanation.

**Inventory:** each container uses the latest available data observation and latest available index observation
over seven days at hourly grain; their timestamps may differ.
The inventory total can therefore differ from Monitoring's timestamp-aligned total.
Data growth is `last DataUsage - first DataUsage` within that seven-day series, not index growth,
not percentage growth and not a projection. Fewer observations do not imply a full seven-day history;
one observation produces a zero difference. Sparklines retain at most 24 sampled values including endpoints.

If `getMonitorClient()` returns undefined, inventory returns no metric rows and both `storageFallback` components
have reason `error`; the legacy top-level reason remains `noData`. Storage explanations MUST use the component
reasons so client initialization failure is shown as Unable to load, not No data.

**Known limitation:** generic Monitoring storage uses unsplit scope queries and maximum collision merging.
It is not a canonical sum of all per-container snapshots; do not claim inventory/account-storage reconciliation.

### 3.4 Documents

Document count is a gauge, not a request counter. Split `DocumentCountV2` by database/container.
For each collection/timestamp, fold replicas with maximum rather than sum.
Walk the union of observed timestamps; forward-fill each collection's last observed value, then sum collections
that have an observation by that time. Do not invent a value before a collection's first observation.
The tile is the last resulting snapshot, not the sum of snapshots across the chart window.
Inventory uses each container's latest observed gauge over its seven-day collection window.
These counts remain best-effort: no observation for a collection means it cannot contribute to the total.
**Known limitation:** the document-count fetcher currently parses timestamps directly with `new Date(...).getTime()`
rather than the shared validity guard, groups missing collection metadata under an empty key, and does not inspect
per-metric `errorCode` fields. Do not infer identical malformed-response handling from the generic fetcher.

### 3.5 Sustained-throttling algorithm

The shared bucket algorithm uses `TotalRequests`, Count, split by `StatusCode` plus the caller's scope.
For each valid timestamp, sum all statuses into `total`; only the exact status string `429` contributes to `throttled`.
A bucket qualifies when `total > 0` and `throttled / total > 0.01` (**strictly greater**, not greater-or-equal).
Sort qualifying timestamps and split runs whenever the gap exceeds `1.5 * bucketMs`.
A run qualifies when `lastTimestamp - firstTimestamp + bucketMs >= 5 minutes`.
Mark every qualifying timestamp in such a run.

Account/row health use a separate one-hour, one-minute request query.
Normalized RU and Total requests chart overlays instead use the chart's scope/window/grain and only mark
timestamps present in the primary series. A failed overlay keeps the primary series without bands.
Thus one five-minute/hourly qualifying bucket can satisfy the chart-overlay duration test, while account health
still needs the corresponding run in its minute-grain query. Overlay absence MUST NOT certify zero throttling.
The seven-day derived-advisory 429 rate is another calculation: total 429 counts / total request counts over the
whole diagnostic window, with a default **greater-or-equal 1%** gate, plus the rule's other gates.

## 4. Inventory and partition distribution

Sources: [inventory](../src/panels/accountOverview/services/inventory.ts),
[inventory metrics](../src/panels/accountOverview/services/inventoryMetrics.ts),
[partition calculations](../src/panels/accountOverview/services/partitionHealth.ts),
[inventory UI](../src/webviews/cosmosdb/AccountOverview/InventoryTable.tsx).

### Inventory

ARM enumeration records databases, containers, indexing exclusions and actual throughput offers.
Shared database offers are distinct from dedicated container offers; an autoscale maximum is not a manual reservation.
Empty databases remain available to account actions even though the table consists of container rows.
Enumeration retains an explicit throughput-completeness flag: a successful offer read without throughput, or a
provisioned container without a resolved dedicated/shared offer, makes account capacity unknown. An unresolved
database offer also invalidates the total when that database has no containers. A container-offer 404 may inherit
a known shared offer; a successful but incomplete response does not establish that the container offer is absent.
Throughput enumeration has no resumable cursor exposed to the webview.

Inventory metrics make account-level queries split by `DatabaseName`/`CollectionName`, not one request per row.
RU peak uses the selected chart window; storage/documents use seven days; sustained 429 uses one hour.
Serverless skips normalized-RU collection. Index, document and 429 observations can survive data/RU collection failure.
Top-level `available` is false after a primary DataUsage/RU query failure or if there are no container keys;
the `metrics` map can nevertheless contain usable independent results.

Search/filtering precedes sorting and pagination. Critical rows sort before non-Critical rows in either sort direction;
the chosen column/direction sorts within those groups. Pagination is 25 rows, zero-based internally.
The viewport shows roughly five rows before internal scrolling; all rows on the page remain mounted in a native table.
Sorting/filtering resets to page one; shorter results clamp the current page; tab changes preserve it.
Header database scope does not filter health aggregation over inventory.

### Partition distribution

The selected container is independent of the header's database scope.
Serverless forces Storage on the host even if an older caller requests RU; the UI hides the RU/Storage toggle.
Provisioned accounts keep both modes. Missing storage remains no-data/error, not not-applicable.
The selected chart window controls the interactive distribution; derived rules use their own windows.

**RU mode:** query Maximum `NormalizedRUConsumption` split by `PhysicalPartitionId`.
For each partition compute p99 using linear interpolation at rank `0.99 * (n - 1)` on sorted finite samples.
The displayed percent is that partition's p99 utilization, **not its fraction of total account RU**.
With defaults, the container is hot/skewed when there are at least two partitions,
maximum p99 >= 90 and minimum p99 < 70.
Only partitions with p99 >= 90 in such a container get a hot flag.
Uniform saturation is not skew and does not light hot tiles, even though it can support an under-provisioning advisory.

**Storage mode:** take each partition's peak size over the selected window.
Let `v_i = max(0, peak_i)`, `total = sum(v_i)`, `coolest = min(v_i)`.
The displayed share is `100 * v_i / total`, or zero if total is zero.
Flag a tile only with at least two partitions, `v_i >= 1 GiB`, and `coolest / v_i < 0.7`.
The peaks need not be simultaneous; the view is not a point-in-time physical-storage snapshot.

Tiles sort descending by displayed value then partition ID. The ranked list defaults to five.
A hot tile is intensity 5; other intensities are `clamp(1 + floor(4 * excess), 1, 4)`,
with non-finite/non-positive excess mapped to 1.
RU excess is p99/saturation threshold. Storage excess is
`(1 - coolest/value) / (1 - balanceThreshold)` for a balance threshold strictly between 0 and 1.
RU `skewScore` is the maximum over timestamps of `100 * max(positive values) / sum(positive values)`;
storage `skewScore` equals the largest storage share. Neither is an account-health input.
User saturation, headroom and storage-balance overrides affect this view only, not Derived Advisories.
The shared metric reader accepts an explicit internal percentile for Derived collection; the interactive view
retains the fixed Health p99 policy.

## 5. Health

Sources: [pure model](../src/panels/accountOverview/overviewHealthModel.ts),
[request-health collection](../src/panels/accountOverview/services/accountHealth.ts),
[signal hook](../src/webviews/cosmosdb/AccountOverview/useOverviewHealthSignals.ts),
[presentation](../src/webviews/cosmosdb/AccountOverview/AccountHealthStatus.tsx).

### 5.1 Base, escalation and final display

The known-state order is Healthy < Needs Attention < Critical. Unknown is absence of health evidence, not rank zero.
Base health is evaluated in this order:

1. Sustained account-wide throttling OR provisioning Failed/Canceled: Critical.
2. Provisioning Creating/Updating/Deleting: Needs Attention.
3. Usable account-wide request observations: Healthy.
4. Otherwise: undefined, displayed as Unknown.

The request query has no database/container filter and no inventory dependency.
Observed zero counts permit Healthy in step 3. `Succeeded` alone does not.

Apply the following signals with a maximum operation; escalation MUST NOT downgrade a known base.
If no base exists, an adverse signal can establish its severity. No adverse signal plus no base stays Unknown.

| Signal                                                                    | Minimum aggregate severity | Tab source severity                       |
| ------------------------------------------------------------------------- | -------------------------- | ----------------------------------------- |
| Account sustained 429                                                     | Critical                   | Monitoring: Critical                      |
| At least one Fired Sev0/Sev1 alert                                        | Critical                   | Advisories: Critical                      |
| At least one Fired Sev2/Sev3 alert                                        | Needs Attention            | Advisories: Needs Attention               |
| Available Advisor result containing High-impact Performance or Cost       | Needs Attention            | Advisories: Needs Attention               |
| At least one Critical inventory container                                 | Needs Attention            | Databases and Containers: Critical        |
| Warning-only inventory containers                                         | No account escalation      | Databases and Containers: Needs Attention |
| Available High/Medium-impact Advisor recommendations outside Health rules | No account escalation      | Advisories: Needs Attention               |
| Visible High/Medium-severity derived advisories                           | No account escalation      | Advisories: Needs Attention               |
| Informational alerts and Low-impact/severity recommendations              | No account escalation      | No health indicator from these inputs     |

Tab indicators are broader than aggregate Health: High/Medium Advisor recommendations in any category and
High/Medium derived findings add a yellow Advisories indicator without changing Health escalation rules.
The indicator description counts significant recommendations separately for each source.
Superseded and session-dismissed derived findings are excluded using the same visibility filter as the advisory cards.
Unavailable recommendation sources and partial-coverage notices alone do not add a finding-based indicator.
Critical active alerts retain precedence over recommendation warnings.

The final badge also resolves against the header's provisioning state, keeping the higher known severity.
If the latest Fired-summary check is unavailable and the resolved result would be Healthy, display Unknown.
Known Critical/Needs Attention survives this failure. Missing Advisor/container checks alone do not suppress Healthy.
Therefore Healthy is **not** a statement that all checklist checks passed.
Provisioning can appear in Account details without a warning triangle on any tab.

### 5.2 Retained evidence and row fallback

Starting a health refresh retains previous results while showing Checking.
An account request-health transport rejection clears that account result; a structured result replaces it.
A failed/unavailable Fired summary retains the previous summary if one exists and marks it stale.
A successful summary replaces it, including zero counts, which can clear old alert signals.
Stale adverse alerts continue to drive account and tab severity.
Alert-list filters/results MUST NOT clear or replace the independent Fired summary.

The table labels its row diagnostic **Throttling**, not overall Health, and renders internal Healthy as **Passed**.
Provisioned metric row health: sustained row 429 OR peak RU >= critical threshold -> Critical;
otherwise peak RU >= warning threshold -> Needs Attention; otherwise an observed RU peak -> Healthy;
otherwise undefined. Serverless ignores normalized RU: sustained row 429 -> Critical; observed requests without
sustained 429 -> Healthy; missing observations or a failed request read -> undefined.
Default critical/warning thresholds are 90/80, independently configurable.
Both modes use the sustained-throttling share/duration policy in §3.5 over the last hour.
Observed zero Count buckets are evidence; empty/null/invalid buckets are not.
`ContainerMetrics.throttled` is true/false only with usable per-container request observations; otherwise it is absent,
with `throttlingReason` distinguishing noData, rbac and error. Embedded metric errors are failures, not clear checks.
Embedded errors retain their service code for permission classification. `throttlingFallbackReason` carries the
request-check outcome to rows absent from the metric snapshot, including when every Monitor read failed.
The fallback is independent of storage/RU failure reasons; successful reads without request observations use noData.
Storage growth and consumed RU do not participate.

The shared `rowHealth` display fallback is intentionally more specific:

| Input                                                | Display/aggregation health                     |
| ---------------------------------------------------- | ---------------------------------------------- |
| Metric object exists and has health                  | That health                                    |
| Metric object exists without health                  | Unknown                                        |
| No metric object and normalized RU is not applicable | Unknown                                        |
| No metric object otherwise                           | Inventory row's existing static `health` value |

The final fallback can display a provisioned row as Passed (internal Healthy) without observations.
This is a **known compatibility limitation**, not evidence to generalize into a missing-data policy.
The container checklist independently counts rows with no metric health as unassessed.

### 5.3 Checklist precedence

The badge has one polite health status output and a keyboard-focusable description when explanatory text exists.
Visible health text and its accessible name derive from the same localized label.
The checklist tooltip is sized to the available viewport space and scrolls internally when necessary.
It remains visible while the badge has focus or the pointer is over the tooltip; Escape dismisses it.
While the tooltip is open and overflows, Arrow Up/Down, Page Up/Down, Home and End scroll its content without moving focus.
Check descriptions interpolate diagnostic-policy thresholds/durations; they do not maintain separate constants.
Provisioning is prepended by presentation to the model's four checks.

| Check            | Outcome precedence, first matching condition wins                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provisioning     | Succeeded -> Passed; Failed/Canceled -> Critical; Creating/Updating/Deleting -> Needs Attention; absent -> Not assessed                                       |
| Account requests | Loading -> Checking; sustained 429 -> Critical; available -> Passed; otherwise Not assessed                                                                   |
| Containers       | Any Critical -> Needs Attention; loading -> Checking; unsupported/unavailable inventory or any unassessed row -> Not assessed; otherwise Passed               |
| Fired alerts     | Loading -> Checking; stale/unavailable/absent summary -> Not assessed; critical count > 0 -> Critical; warning count > 0 -> Needs Attention; otherwise Passed |
| Advisor          | Loading -> Checking; unavailable/absent result -> Not assessed; qualifying recommendation -> Needs Attention; otherwise Passed                                |

Checklist details may describe retained evidence while the outcome is Checking.
Warning-only rows can coexist with a Passed container checklist and a yellow tab indicator.
An available empty inventory has no unassessed rows and yields Passed for its container check.
These are current precedence rules, not synonyms for “every resource is healthy.”

The badge explicitly excludes HTTP 5xx, service availability, latency, storage limits and index health.
Displaying those metrics or findings elsewhere MUST NOT silently add them to aggregate health.

## 6. Alerts and Azure Advisor

Source: [alerts/recommendations service](../src/panels/accountOverview/services/alertsRecommendations.ts).

### Alert list

`getAlerts` iterates Alerts Management `alerts.getAll` under subscription scope with `targetResource = account ID`,
the selected Azure `timeRange` and selected `monitorCondition`.
Windows are `1h`, `1d`, `7d`, `30d`; Active maps to Fired and Resolved maps to Resolved.
Each window displays the Resource Graph aggregate for the selected condition. Counts are based on alert start time,
not resolution time; windows are cumulative lookbacks. Retention is 30 days, not 90.
Switching filters announces the matching aggregate rather than counting loaded detail rows.
Unavailable/stale aggregate checks display a dash and announce count unavailability, not zero.
Each load queries only the selected condition. No All or workflow-state filter exists.
Failures replace stale list rows with an unavailable result; they do not erase retained account-wide health evidence.
An available empty list means no returned matches for these Azure filters, not no account-wide alerts.

Severity mapping is exact: Sev0/1 -> Critical; Sev2/3 -> Warning; everything else -> Informational.
List ordering is severity then descending start time, with missing start time treated as zero.
The DTO retains raw severity, monitor condition and workflow state. No state is modified by Overview.

### Account-wide Fired summary

One Resource Graph POST targets the account's configured Resource Manager endpoint,
`/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01`, using the existing authenticated ARM pipeline.
The request limits subscriptions to the bound subscription, sets object-array results and `allowPartialScopes: false`.
Its `alertsmanagementresources` query filters case-insensitively by alert resource type and exact target account ID.
It computes total, Sev0/1 and Sev2/3 counts using Fired-only `countif` expressions without a time restriction.
The same query also computes Fired/Resolved counts for every supported window with start-time predicates.
There is no workflow-state predicate. No alert instances are downloaded to compute counts.

The parser accepts exactly one aggregate row, one total record, no continuation token, no truncation,
and non-negative integer counts; critical + warning must not exceed total. All period/condition counts must be present,
monotonic across expanding windows, and Fired counts must not exceed the account-wide total.
Malformed/non-success responses become unavailable, not a successful zero-count summary.
Successful counts mean all retained results visible through this query, not an unbounded incident history.
Azure retention, RBAC and Resource Graph propagation can omit or delay evidence.

A Closed-but-Fired alert currently still contributes. A Resolved-but-New alert does not.
No dedicated notification of unclosed active incidents exists.
The list's period never determines the badge count; the portal maintains its own filters.

Account Alerts links remain usable after query failures.
Alert details use `AlertDetails.ReactView` and double-encode the full alert ID as a single route parameter.
Account Alerts uses `AlertsSummaryBlade` and double-encodes the full account ID as its `resourceId` route parameter.
Both IDs remain a single parameter after VS Code's external opener serializes the URI.
Portal URLs use the subscription's configured portal base and tenant; do not guess the cloud from a tenant ID.

### Advisor

There is one subscription-wide `recommendations.list()` iteration, cached by subscription ID for 55,000 ms from
request start. Callers within the TTL share the promise; a rejected cached promise is evicted.
Full Refresh invokes the read but does **not** bypass this cache or force Azure Advisor to recompute recommendations.
This cache does not implement polling.

Filter recommendations to case-insensitive account resource ID equality or the `accountId + "/"` descendant prefix.
Omit recommendations without problem text. Normalize unknown impact to Low.
Sort High/Medium/Low then category. Health qualification requires exact category Performance/Cost and impact High.
The Advisories tab indicator separately includes High/Medium impact in every category.
Azure recommendation prose and links remain Azure-authored; DTO normalization means the payload is not literally verbatim.
Derived advisories do not substitute for unavailable Advisor evidence.

## 7. Derived advisories

Read [the collector](../src/panels/accountOverview/services/advisories/collect.ts) when changing acquisition,
[the registry](../src/panels/accountOverview/services/advisories/registry.ts) when adding/removing rules,
and [diagnostic policy](../src/panels/accountOverview/services/advisories/core/thresholds.ts) when changing thresholds/windows.
Rule implementations are in [detectors](../src/panels/accountOverview/services/advisories/detectors).

### 7.1 Evidence and policy

The collector independently enumerates authoritative offers; it does not reuse a filtered/paged UI inventory.
Dedicated means an actual container-level offer with positive throughput.
Manual-only and autoscale-only rules use that offer's mode, not a database's copied RU value.
Account capacity materiality sums offers once, including database-level shared offers.
Container worker batches are size five; a worker may issue multiple source requests concurrently.
This is not a global limit of five HTTP requests for the entire collector.

Autoscale utilization queries Maximum `AutoscaledRU` split by physical partition, sums returned values at each
timestamp, and multiplies by `100 / configuredMaxRu`. Peak and arithmetic mean of those percentages feed AO-D14/15.
It is not normalized RU divided by the configured max. The Serverless-candidate shape sums account
`TotalRequestUnits` Total collisions per timestamp, divides each bucket by 3,600 seconds, then takes peak/mean
over observed hourly buckets. Missing buckets do not become zero samples in either calculation.

| Evidence                            | Window / grain                                 | Live collector targets                                    |
| ----------------------------------- | ---------------------------------------------- | --------------------------------------------------------- |
| Manual normalized RU                | 30 days / 1 hour                               | Dedicated manual and shared manual database offers        |
| Idle consumed RU, Total             | 30 days / 5 minutes                            | Dedicated and shared database offers, manual/autoscale    |
| Partition p99 + request-rate totals | 7 days / 1 hour                                | Dedicated and shared database offers                      |
| Partition storage for growth        | 30 days / 1 hour                               | Dedicated containers                                      |
| Partition storage for skew          | 7 days / 1 hour                                | Dedicated containers                                      |
| Index/data storage                  | Latest populated samples, 6 hours / 5 minutes  | All inventory containers, including shared and Serverless |
| Partition count and DataUsage peaks | 6 hours / 5 minutes                            | Dedicated containers, explicit database/container queries |
| AutoscaledRU                        | 30 days / 1 hour                               | Dedicated and shared database autoscale offers            |
| Consumed-RU shape                   | 30 days / 1 hour                               | Non-Serverless account, no database filter                |
| Serverless request-rate totals      | 7 days / 1 hour                                | Serverless containers                                     |
| Account status counts               | 7 days / 1 hour, Count TotalRequests           | Account, one shared input for DX-020/021                  |
| Throttled operation counts          | Same window / grain, StatusCode=429            | Account; only after DX-021 volume/rate gates pass         |
| Log query fan-out evidence          | Last 24 hours, raw event aggregation           | Dedicated and Serverless containers                       |
| Log ingestion evidence              | 24 hours, five-minute aggregates or raw events | Dedicated containers                                      |
| Log shared-pool evidence            | Same selected request-log source/window        | Shared-throughput database offers                         |
| Optional consistency read charge    | Same selected request-log source/window        | Account; only after a positive configuration finding      |

Workload log queries count one diagnostic destination per table, not every workspace copy returned by a
resource-context query. Within the explicit half-open observation window `[start, end)`, choose the workspace
(`TenantId`) with the most rows of that table across the account; ties use ascending `TenantId`.
Apply this selection before database/container/operation filters. Fan-out, ingestion summary/burst/user-agent and
shared-pool queries use the same selection policy; different tables may select different workspaces.
Selection runs inside each KQL query without additional HTTP requests. It avoids counting diagnostic copies
together, but row counts do not prove complete collection or visibility into every destination.
Table-presence probes remain independent and do not select a destination. Each applies the same explicit
half-open analysis window as its downstream queries, takes at most one row, and returns only a validated
zero/one count. Aggregate probes use the same five-minute-aligned boundaries as aggregate analysis.
An accessible table with no rows skips only that table's dependent queries, without reporting a service failure,
falling back to another source or claiming a healthy workload. Query-runtime structural checks still run when
query-runtime data exists but request logs are empty.

Request-log acquisition prefers `CDBDataPlaneRequests5M`, with `CDBDataPlaneRequests` as compatibility source only
when the aggregate table is explicitly missing. A denied, malformed, partial or failed aggregate query is not
silently retried against raw logs. A successful empty aggregate source is not proof of missing collection and
does not cause fallback. Select the table once per collection; never union or add raw and aggregate representations.
Aggregate windows retain a full 24 hours and end at the last five-minute boundary. Both ends are explicit,
half-open and aligned; explicit partial-bucket windows are rejected rather than prorated.
Aggregate requests/429s/user-agent frequencies use `RequestCount` weights; RU uses `TotalRequestCharge`, never
the mean of aggregate rows. Null, nonfinite, negative or fractional request counts, nonpositive input-row
counts, invalid RU and misaligned source buckets invalidate the affected check, with local diagnostics and
partial coverage. Successful all-zero totals remain distinct from invalid aggregates.
Burst evidence uses observed five-minute write buckets for aggregates and one-minute write buckets for raw
events, without filling missing buckets with zero. Findings retain source table/resolution and absolute bounds.
For a window without write buckets, Kusto's `NaN` average (serialized as `"NaN"`) is normalized to null before
validation and the burst factor is zero. This requires a null peak and zero invalid source-row count.
Nonempty invalid burst measurements and invalid source-row counts remain failures.

DX-002/007 keep their query-runtime-only structural decision. Raw data-plane logs optionally enrich query RU.
Charge reads start only after nonempty structural observations, without a separate raw-table probe.
An already selected raw source with no rows skips optional charge reads as well.
Each table selects one destination over the same absolute window; distinct logical-query/activity/shape tuples
join charges pre-aggregated by activity ID. Mean logical-query RU is exposed only when every execution and
its activities matched valid charges. Runtime rows with missing activity IDs stay on the left side of the
join as unmatched evidence, so a partially identified execution cannot publish a partial charge as full RU.
Missing matches do not become zero RU. A missing raw table or failed
enrichment records partial coverage but does not suppress structural findings, change thresholds or severity.
Successful charge queries with missing shape rows, mismatched execution counts or incomplete/invalid activity
matches also report one `crossPartitionRu` partial-failure diagnostic per container read. Fully matched shapes
retain their observed RU, including zero; empty structural observations do not create an enrichment failure.
The same observed cost evidence survives DX-007 superseding DX-002; it is not recoverable capacity or money.

DX-016 optionally observes only live-validated `Read`, `Query` and `QueryPlan` operations, with an exact
case-insensitive account-resource predicate and the selected request-log window/source. Invalid or duplicate
operation aggregates are failures, not zero observations. Successful empty results record `noObservations`;
failed/unavailable enrichment records `unavailable`, while the ARM configuration finding stays visible.
An empty successful source probe also records `noObservations` without an additional read-charge query.
Observed read RU and half that amount as a theoretical upper bound are separate evidence: diagnostic logs do
not identify per-request consistency overrides. Neither value establishes measured or monetary savings.

**Financial enrichment:** after detection and supersession, positive recoverable capacity from manual
over-provisioning, idle offers, autoscale maximum over-provisioning (idle-floor RU), and quantified removable
extra-region capacity can receive optional monetary estimates. An account-filtered subscription-scope Cost Management
`AmortizedCost` query per analysis filters the exact account `ResourceId`, aggregates `Cost` and `UsageQuantity`,
and groups by `MeterCategory` and `Meter`. Its observation is the preceding 30 UTC days, ending at today's
midnight. Select one applicable Cosmos DB meter (`100 RU/s` or `100 Multi-master RU/s`) from the
verified paid provisioned account topology. Do not mix meters. Responses require unique typed columns, complete rows, one currency, finite
cost/usage and positive totals. Signed billing adjustments participate in those totals, as in CODA.
Pagination is rejected rather than treating a first page as a complete rate.
The native client reuses the authenticated ARM pipeline and configured cloud endpoint, including bounded
SDK retries; it does not acquire credentials, add dependencies or change role assignments.
Cost Management HTTP 429 responses also honor the service's
`x-ms-ratelimit-microsoft.costmanagement-{qpu,entity,tenant,clienttype}-retry-after` headers, in seconds.
A response adapter supplies the longest valid service/standard delay to that same SDK retry policy, including
standard HTTP-date delays, without adding a retry loop or changing its attempt limits or cancellation.
Empty, invalid, negative and timer-overflowing service delays do not create an immediate retry; unhandled or
exhausted throttling remains a categorized cost-coverage failure. Other ARM providers are unchanged.

The hourly meter rate is `amortizedCost / billed100RuHours`. Compute billed 100-RU/s units separately from
the finding's physical capacity. Offer-local savings count every configured region once. Single-write manual
throughput in a zone-redundant region uses 1.25 units for each standard unit; single-write autoscale uses 1.5
times the idle-floor quantity in each region. Multi-write offers use their matching meter without those
premiums. `removableExtraRegionRu` already includes the removed copies and is not multiplied again.
Multiply billed units by the hourly rate and 730 hours to estimate monthly savings.
Amounts use CODA's two-decimal, ties-to-even rounding; a positive amount that rounds to zero is not emitted.
Billed usage, not configured capacity times window duration, is the divisor.
Currency, the matching throughput meter, cost, billed usage, window, rate and its scope remain in structured provenance.
As in CODA, a successful account query with no usable positive rate permits one subscription-wide bill query.
This fallback is explicitly labeled `subscription_fallback`; it is a blended subscription rate, not account
attribution. Authentication, access, service, timeout and invalid-response failures never broaden the query.
Unlike the pinned CODA reader, the extension validates required column names and types even with zero rows:
a valid empty result permits fallback, but an invalid schema does not.
Estimates do not alter findings, severity, thresholds or supersession. Superseded, blocked, unquantified,
zero-capacity and unrelated findings receive no throughput estimate. The UI shows the physical and billed quantities
separately and describes savings as modeled, not a guaranteed invoice reduction; reservations, commitments and future demand
can prevent realization. There is no monetary rollup because actions can overlap across findings.

Paid continuous-backup findings use a **separate USD retail-price scenario**, not the customer-bill rate.
Only the public Azure cloud is supported for this source. Every configured account region must resolve
unambiguously through subscription location metadata, and ARM container inventory must have completed.
Use the combined ARM location list when present; otherwise, require both read and write locations and take their
union after resolving aliases. An incomplete location footprint cannot produce an estimate.
Accepted region aliases resolve separately to the canonical retail key and the Monitor display name.
Storage filters, dimension validation and provenance use the resolved display name, not the caller's alias.
`DataUsageV2` (`Total`, bytes, five-minute grain, last 24 hours) is read for one reference region,
with exact current-inventory database/container filters. Requests group containers within each database,
with at most twenty containers and a 4,096-character URL-encoded filter per request; the series limit equals
that batch's inventory size rather than Azure Monitor's default ten. This excludes historical deleted-container
series before limiting results, without introducing cross-product identities across databases.
Wildcard identities or a single identity exceeding the filter budget are unsupported, not broad wildcard reads.
Returned identities must belong to the requested batch; missing or truncated series never establish a partial
account total or trigger pricing. Snapshot completeness is checked across all batches.
Inventory-filtered requests run in waves of at most five concurrent reads, not serial round trips per database.
A failed wave prevents subsequent waves and pricing; successful reads in that wave never establish a partial total.
The newest complete common timestamp must contain every inventory container exactly once,
with correct resource/region dimensions, finite nonnegative bytes, age at most six hours and future skew at
most five minutes. Duplicate series are invalid even when their timestamps do not overlap. Missing series and
partial inventories never become zero storage. Observed zero bytes are valid. No time buckets or replicated-region
storage copies are added together.
Monitor dimension values are matched case-insensitively to ARM database/container names.
Inventories with identities that collide after case folding are rejected rather than double-counted.

Unauthenticated Azure Retail Prices requests accept no redirects and follow only bounded, non-looping
pagination on the fixed HTTPS endpoint. Only an absent or null continuation ends pagination; malformed links,
including empty strings, are invalid evidence, not query failures.
Every configured region needs exactly one current primary consumption
record for `Azure Cosmos DB - PITR` / `Backup` / `Cont 30D Bckp Continuous Backup`, unit `1 GB`, base tier and USD.
Restore meters, other tiers, duplicate current records, invalid prices/dates and currency mismatches cannot
produce an estimate. Decimal logical GB times the sum of regional monthly prices gives the scenario amount,
rounded to two decimals with CODA's ties-to-even rule. Unlike throughput savings, an observed zero amount is retained.
Snapshot timestamp/reference region, container count, byte total, regional prices, meter IDs and effective
dates remain inspectable provenance. Discounts, restore charges and future storage changes are excluded;
the qualitative recovery-policy review is retained even when this enrichment fails.

Optional cost coverage has its own categorized notice, independent of metric/log detector coverage.
A billing HTTP 204 No Content response means unavailable data; an empty HTTP 200 response remains invalid evidence.
Missing or inconsistent account topology, tier or mode withholds pricing, not physical capacity.
Unavailable zone settings withhold single-write manual pricing only.
Any future billing-model correction must be coordinated with CODA's versioned contract and shared fixtures;
the extension does not independently reinterpret the pinned model.
Inventory and embedded Monitor failures retain their cost-coverage category rather than becoming missing or invalid
storage data. A changed cost warning is announced politely when Recommendations is active.
Unsupported-cost guidance covers both account API restrictions and cloud restrictions.
All optional cost reads share a 20-second cancellable deadline, including SDK retry waits, storage waves and
retail-price pagination. A server retry delay longer than the remaining budget cancels enrichment rather than
retrying early or blocking qualitative findings. Completed independent estimates remain available; unfinished
operations report timeout coverage.
Cleanup aborts the owned signal before removing the timer, including early failed waves, so outstanding siblings cannot
outlive enrichment. It does not abort the caller's controller.
Authentication, access denial, rate limiting, timeouts, service/query errors, invalid/incomplete evidence,
unsupported clouds and no usable data stay distinguishable without forwarding raw service errors or billing
rows. Missing access or data means no monetary figure, never fabricated zero. No billing query runs without
an eligible capacity finding, and no backup storage/pricing query runs without a paid-backup finding.
Azure Advisor's separately supplied savings remain Azure-authored.

Per-container idle/merge queries MUST target known containers, not discover them through wildcard metric series or a larger `top`.
Shared-offer throughput utilization/saturation queries select the database offer's empty `CollectionName` dimension,
not the database-wide aggregate that also includes dedicated offers. Shared-offer idle consumption and throttling
query authoritative shared member containers separately, excluding dedicated siblings, and combine aligned buckets
before taking peaks or computing request-rate proportions. Missing membership is not permission to query the whole
database; a failed member read records incomplete coverage rather than contributing zero.
Shared-offer findings use the database scope, never a per-member copy of the offer's recoverable capacity.
DX-003 filters traffic to authoritative shared membership before counting active members or computing proportions.
Every shared member must have a valid traffic row; an absent row means insufficient data, not an idle member.
DX-011 does not size a shared autoscale pool when its database has dedicated offers: the `AutoscaledRU` aggregate
cannot establish the pool's provisioned level independently. Dedicated autoscale offers are still evaluated separately.
These deliberately narrower filters are not a literal port of CODA's database-wide metric scope.
The shared-offer `CollectionName eq ''` dimension and dedicated-traffic exclusion still require live verification
on an existing mixed database with populated metric series; controlled SDK fixtures do not establish that fact.
The November 11 read-only check found no shared database offers in the operator's two accessible test accounts,
so no qualifying mixed target was available. No database, offer, workload or billable verification fixture was created.
Duplicate/invalid offer inventory records incomplete coverage and withholds the account materiality denominator.
DX-004 requires evidence that the resource is at least seven days old: the database for a shared offer and the
container for a dedicated offer. When the resource's ARM creation time is missing, its Cosmos `_ts` last-modified
timestamp can establish that lower bound, but a recent modification does not prove the resource is new.
Account age is never substituted. DX-004 does not apply to serverless accounts.
Empty or all-null responses are `insufficient_data`; measured zero remains valid.
For a shared offer, sum each verified shared member once per aligned timestamp.
If any member's data is missing, the total is incomplete; a dedicated sibling is evaluated on its own.
Failed idle reads retain their failure reason in coverage and are not converted to zero.
Unlike CODA's corroborating idle evidence, this path intentionally does not additionally request
`NormalizedRUConsumption`: that observation is not part of the idle predicate, so collecting it would add cost
and a failure dependency without changing the spike-aware consumed-RU decision.
Missing either merge count/storage excludes that input and records coverage failure. Unlike the pinned CODA
acquisition path, absent storage samples are not replaced with zero: unknown storage cannot establish merge capacity.
A successfully observed zero is valid evidence; an empty history records `noData`, while read failures retain
their classified failure reason. Existing production-reader/collector regressions cover these distinctions.
Failed checks preserve findings from successful checks and configuration-only inputs.
The result exposes metric and log coverage separately. An empty finding list does not prove full coverage.
Some empty successful sources abstain via sample gates without marking a failure; coverage flags are not a
complete inventory of every insufficient-evidence case.

DX-019/022 use the existing ARM snapshot, including continuous retention tier and the explicit
per-region/per-partition autoscale flag. Missing backup mode, unknown tier on non-production, and missing
applicable autoscale configuration are reported in workload coverage, not interpreted as disabled/free.
DX-020 and DX-021 do not require Log Analytics or inventory. Status parsing accepts finite positive counts
with numeric integer status codes; hard errors are codes >=400 excluding 429. All parsed requests, including
429s, remain in the denominator. One status read feeds both rules; a failed, empty or unreconciled operation
breakdown at a qualifying throttle rate is recorded in source diagnostics without removing a successful DX-020 finding.
Both split queries request up to 1,000 series and reject a response at that cap as potentially truncated.
DX-023 uses the same distinct-offer total as materiality, not replicated container rows or regional copies.
Unavailable, incomplete, invalid or duplicate inventory withholds its baseline and records incomplete coverage.
The inventory-completeness flag is checked before summing returned numeric offers: an omitted unknown-throughput
offer is not zero capacity. Incomplete inventory also withholds DX-008 regional quantification and account/manual
materiality totals, while known per-offer workload findings and configuration-only DX-008 findings remain available.

Known age below a rule's minimum suppresses that rule; unknown/non-finite age does not.
Collector age derives from resource/offer creation metadata with account creation as fallback.
Manual/autoscale utilization rules require at least 24 finite observations; this is not 24 days or complete coverage.

User controls are read only by [router threshold preparation](../src/panels/trpc/routers/accountOverview/thresholds.ts).
Exactly six `cosmosDB.accountOverview.*` properties are registered in the localized **Account Overview** Settings category:
`health.criticalRuPercent`, `health.warningRuPercent`, `partition.topN`,
`health.partitionSaturationPercent`, `health.partitionHeadroomPercent` and `health.storageSkewBalanceRatio`.
The three Partition Health keys were renamed from `advisories.*` to `health.*`, preserving defaults, constraints,
implicit scope and descriptions. Former keys are unregistered and ignored, with no legacy aliases or automatic migration.
Health thresholds retain nullish fallback; partition marks require positive overrides, and `topN >= 1` is floored.

[`healthPolicy.ts`](../src/panels/accountOverview/services/healthPolicy.ts) owns Health/view defaults (`OVERVIEW_DEFAULTS`)
and fixed Health observation/evidence rules (`HEALTH_POLICY`). Settings registration and runtime readers determine
configurability independently of the constant names. Sustained-429 share/duration/window and partition percentile/minimum
count/materiality have no hidden setting overrides; neither do provisioning-state handling, Fired-alert severity or
qualifying Azure Advisor impact.
The latter state/severity rules remain in the pure Health model and Azure-source normalization.

[`advisories/core/thresholds.ts`](../src/panels/accountOverview/services/advisories/core/thresholds.ts) owns the independent,
internal Derived Advisory policy maintained against CODA. The router uses its defaults directly, for both normal collection
and configuration-only fallback, without reading any VS Code settings. The collector does not accept user Health or
partition-threshold objects. The other 28 former advisory settings are unregistered and ignored even when explicitly
present in user/workspace JSON. No user files are rewritten, and no CODA import/synchronization is introduced here.
No-override behavior is preserved. The tables below describe the adopted internal policy,
not user-configurable defaults; changing Health/view settings must not change Derived findings.

### 7.2 Rule predicates and severity

All predicates in one row are AND unless the row explicitly says OR.
“Rate” is `100 * sum(429 counts) / sum(all counts)`, zero for a zero denominator.
`p99` uses the interpolation in section 4. `avg` is arithmetic mean of observed samples.
`M` is the capacity-materiality function defined after the table.
AO-D identifiers preserve the previous dashboard-document taxonomy; AO-D1 is health and AO-D8 is Azure passthrough,
not entries in the derived-detector registry.

| ID / rule                                     | Predicate on collected input, default thresholds                                                                                                                                                | Severity                                                             |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| AO-D2 `HotPartitionRisk` / DX-006             | Age not known <1 day; in one region over comparable buckets, >=2 partitions, max p99 >=90% and min p99 <70%                                                                                     | High if offer 429 rate >=1%; otherwise Medium                        |
| AO-D4 `SustainedThrottlingInRegion` / DX-005  | Age not known <1 day; >=1,000 requests; rate >=1%; complete partition coverage in every configured region, max p99 >=90% and min p99 >=70% in each region                                       | High rate >=20%; Medium >=5%; otherwise Low                          |
| AO-D5 `OverProvisioning` / DX-001             | Manual offer; age not known <7 days; >=24 samples; p99 <30%; peak <90%                                                                                                                          | M(recoverable RU/s)                                                  |
| AO-D6 `AutoscaleCandidate` / DX-012           | Manual offer; same age/sample gates as AO-D5; avg >0; peak >=40%; avg <=30%; peak/avg >=5                                                                                                       | Medium                                                               |
| AO-D7 `IndexingCostRisk` / DX-024             | Finite data >0; finite index >=0; indexing mode not none; index/data >0.3; exclusions are evidence                                                                                              | Medium ratio >1; otherwise Low                                       |
| AO-D9 `StorageGrowthRisk` / DX-017            | At least one material partition already >=50 GiB OR projected to 50 GiB within <=180 days; detailed rules below                                                                                 | High <=30 days, Medium <=90, otherwise Low; already at limit is High |
| AO-D10 `ExpensiveConsistency` / DX-016        | Known integer region count; Strong with >=1 region OR Bounded Staleness with >=2 regions                                                                                                        | Strong: Medium; Bounded Staleness: Low                               |
| AO-D11 `MultiRegionWriteAntipattern` / DX-008 | Multi-write enabled, then first match: MongoDB/Cassandra/Gremlin/Table client check; else <2 write regions; else positively classified non-production                                           | Low; Low; Medium respectively; otherwise absent                      |
| AO-D12 `IdleContainer` / DX-004               | Manual/autoscale offer; finite positive capacity; known resource age >=7 days; observed maximum consumed RU per 5-minute bucket <=50                                                            | M(full manual RU/s or 10% autoscale max)                             |
| AO-D13 `PartitionMergeCandidate` / DX-009     | Integer actual partition count >=2 and >needed; finite known non-negative throughput/storage; needed defined below                                                                              | Medium if actual >=2*needed; otherwise Low                           |
| AO-D14 `AutoscaleMaxOverProvisioned` / DX-011 | Autoscale configured max >0; age not known <7 days; >=24 samples; peak AutoscaledRU percentage <30% and <90%                                                                                    | M(recoverable floor RU/s)                                            |
| AO-D15 `AutoscaleToManualCandidate` / DX-013  | Autoscale; same age/sample gates; avg >0 and >=66% of configured max; peak/avg <=1.3                                                                                                            | Medium                                                               |
| AO-D16 `ServerlessCandidate` / DX-014         | Not Serverless; >=24 hourly samples; peak RU/s in **[10, 5000]**; avg/peak <0.1                                                                                                                 | Low                                                                  |
| AO-D17 `CrossPartitionQuery` / DX-002         | >=50 observed executions; inferred partition count >1; >=10% executions belong to shapes with avg fan-out >=1.5; >=0.1 fan-out queries/s over actual duration                                   | Partition-count/rate matrix below                                    |
| AO-D18 `ShardKeyMisalignment` / DX-007        | >=50 executions; inferred partitions >=2; unrounded fan-out share >=60%; >=0.1 fan-out queries/s over actual duration                                                                           | Partition-count/rate matrix below                                    |
| AO-D19 `UncontrolledIngestion` / DX-010       | >=1,000 requests; write RU/total RU >=80%; rate >=10%                                                                                                                                           | High rate >=20%; otherwise Medium                                    |
| AO-D20 `SharedThroughputStarvation` / DX-003  | Complete shared-member traffic; >=2 active members each with >=100 requests; their pool rate >=5%, total RU >0, largest RU share >=60%, and a different member has rate >=5% and RU share <=20% | High                                                                 |
| AO-D21 `ServerlessThrottling` / DX-018        | Serverless container; >=1,000 requests; rate >=1%; no normalized-RU prerequisite                                                                                                                | High rate >=20%; Medium >=5%; otherwise Low                          |
| AO-D3 `StorageSkewRisk` / DX-015              | Age not known <1 day; in one region over comparable buckets, >=2 valid non-negative partition peaks, busiest >=1 GiB and coolest/busiest <0.7                                                   | High busiest >=40 GiB; Medium >=25 GiB; otherwise Low                |
| `PaidContinuousBackup` / DX-019               | Continuous30Days/Continuous35Days, case-insensitive, and positively classified non-production                                                                                                   | Medium                                                               |
| `NonThrottlingErrors` / DX-020                | >=1,000 account requests and >=1% hard non-429 errors                                                                                                                                           | High >=10%; Medium >=5%; otherwise Low                               |
| `ThrottlingByOperation` / DX-021              | >=1,000 account requests, >=1% 429s and operation counts that sum to the status-reported 429 count                                                                                              | High >=20%; Medium >=5%; otherwise Low                               |
| `PerRegionAutoscaleCandidate` / DX-022        | Known provisioned account, >=2 regions and independent autoscale explicitly disabled; an autoscale offer is not required for this review                                                        | Low                                                                  |
| `ReservedCapacityCandidate` / DX-023          | Known provisioned account and complete distinct-offer baseline >=3,000 RU/s                                                                                                                     | Always Low, including very large accounts                            |

The proposed CODA DX-020/021/023 thresholds above were explicitly adopted for native advisories.
They remain ranking heuristics, separate from Account Health and user settings.
DX-005 reports measured 429 counts and rates by offer separately from findings. It withholds a capacity recommendation
when partition coverage is incomplete, regional skew is observed, or saturation is absent or not account-wide for the
offer. An observed regional DX-006 or DX-015 witness can support a finding with partial coverage; incomplete evidence
cannot establish a clean negative or prove that only one partition exists. These metrics do not identify a logical key
or attribute individual 429s to a physical partition.
DX-019 advises reviewing seven-day continuous retention only if recovery requirements allow losing older restore
points; it never recommends switching to Periodic. An optional USD storage/retail-price estimate requires
a complete common-timestamp storage snapshot and current prices for every configured region; otherwise the
qualitative finding remains without a monetary figure.
DX-020 uses the most frequent individual hard-error status. Only dominant 404/409 map to
`sdk-conditional-create-etag`, only 412 maps to `sdk-etag-concurrency`; other statuses map to null.
These are conditional investigations, not proof of existence-check-before-create, a missing ETag or a hot item.
SDK-specific atomic-create semantics matter: unconditional upsert can overwrite, and .NET IfNoneMatchEtag is
not write protection. Expected 412s may show concurrency protection working.
DX-021 selects the most frequent individual throttled operation, not the largest combined category.
Category shares use status-reported total 429s and are withheld when the sources disagree.
With sufficient volume, zero 429s are `not_throttling`; nonzero throttling below 1% is
`below_throttle_threshold`. Its measured count and rate remain visible, with no alert or operation read.
Write/read/query/execute/other map respectively to `sdk-ingestion-rate-control`, `partition-avoid-hotspots`,
`query-avoid-cross-partition`, `monitoring-ru-consumption`, `monitoring-throttling`.
The nullable `agentKitRule` field preserves these mappings for consumers; it does not execute a skill.
DX-022 requires throughput/feature/demand review and quantifies no savings.
DX-023 does not establish a stable billable baseline, absent reservations, future demand or a discount.
Its constant Low severity describes a reservation-review advisory, not low utilization or small potential savings.

**Storage-skew classification:** match CODA's observed-data ordering: no usable histories is
`insufficient_data`; one usable history is `single_partition`; multiple histories below the 1 GiB
materiality floor are `too_small` before testing balance. Only material balanced observations are
`uniform_storage`. Missing histories are excluded, not replaced with zero-byte partitions.

**Capacity materiality M:** with positive known account offer total, High if recoverable/total >=5%,
Medium if >=1%, otherwise Low. Without that total, High if recoverable >=5,000 RU/s,
Medium if >=1,000 RU/s, otherwise Low. These are capacity heuristics, not money saved.

**Right-sizing formulas:** let P be current offer RU/s, C99=P*p99/100 and Cpeak=P*peak/100.
Manual recommended RU is `min(P, max(400, ceil(1.3*C99), ceil(Cpeak)))`; recoverable is `max(0, P-recommended)`.
Autoscale max recommendation is `min(P, max(1000, ceil(1.3*Cpeak), ceil(Cpeak)))`;
recoverable floor is `max(0, 0.1*P - 0.1*recommended)`, without a manual 400-RU/s floor clamp.
Manual-to-autoscale suggested max is `max(1000, ceil(1.3*Cpeak/1000)*1000)`.
These outputs are guidance, not an ARM-validated legal target or a change operation.
The current over-provisioning rules can emit a finding with zero recoverable capacity, including 400 -> 400 RU/s.
Zero-recovery guidance explains that no modeled reduction is available rather than prescribing an unchanged target.

**Fan-out severity:** 2-3 physical partitions are Low; 4-6 are Medium at >=1 fan-out queries/s, otherwise Low;

> =7 are High at >=1 fan-out queries/s, otherwise Medium. All finding/rate gates use unrounded observations.
> Insufficient or invalid observation duration cannot establish a rate. A composite index alone does not remove fan-out.

**Merge:** `needed = max(ceil(offer RU/10000), ceil(DataUsage peak/(50*1024^3)), 1)`.
The storage input is DataUsage only, not the UI's data-plus-index sum.
Both the collector and evaluator require known finite count/throughput/storage; unknown storage is never zero.
Structural findings remain visible independently of merge eligibility. Continuous backup at any tier or an enabled
all-versions-and-deletes change feed blocks merge. Account acquisition preserves the optional boolean from the raw
ARM account response, including when the SDK omits this field, without issuing an additional request. The router and
collector forward this state even if backup policy is missing; missing/nonboolean flags remain unknown, not disabled.
Unknown/unsettled migration metadata withholds instructions. Settled Periodic requires the Portal eligibility checker
and current platform/SDK/connector restrictions. Do not recommend disabling PITR or inferring Fabric Mirroring use.

**Storage growth:** use the newest valid sample per partition for current bytes, not its peak.
Ignore partitions smaller than 1 GiB. Current >=50 GiB wins immediately, even with flat/shrinking history.
Otherwise fit ordinary least-squares bytes/day:
`slope = sum((day-meanDay)*(bytes-meanBytes)) / sum((day-meanDay)^2)`.
Require at least two finite samples at distinct times and slope >=0.1 GiB/day.
Projection is `(50*1024^3 - currentBytes)/slope`. Choose the soonest qualifying partition per container;
already-at-limit partitions take precedence, with the largest current size breaking that case's tie.
The horizon comparison is inclusive. This is not a container-wide storage limit or a growth-based health input.
Horizon and 30/90-day severity comparisons use the fitted slope's arithmetic roundoff, just like the inclusive
minimum-slope gate. Presentation rounding must not decide eligibility or severity. A material partition without
two distinct finite observations produces `insufficient_data`, not `stable`, when no other partition establishes
a finding; already-at-limit and qualifying-growth findings remain available despite another partition's missing history.
As in CODA, a largest current observation of zero bytes produces `insufficient_data`, not `too_small`.
Positive observations below the materiality floor remain `too_small` when all histories are usable.
An empty partition list or a partition without usable history remains `insufficient_data` when no other partition
establishes a finding. Observed zero bytes are retained as data, not replaced with a missing-series sentinel.

**Index exclusions:** ignore only exact root strings `/_etag/?` and `/"_etag"/?` when counting exclusions.
Nested `_etag`, differently cased, other paths and unknown path entries are not implicitly system exclusions.
This is an index-storage proxy, not a measurement of write RU spent maintaining indexes.
Exclusions do not suppress DX-024; large composite/spatial/vector indexes may be justified.
The collector skips DX-024 storage-metric requests for an explicitly disabled indexing mode (`none`, case-insensitive),
counting `indexing_disabled` as `notApplicable` even when storage is unavailable. Missing or unrecognized modes do
not establish disabled indexing. Group eligible storage reads by database and verify each returned metric and
container identity against inventory. An absent, truncated or ambiguous series can use an exact read within a
report-wide budget of eight. After recovery is exhausted, unverified containers remain incomplete without
discarding usable results for their siblings.

**Conformance:** `externalSpecifications.coda` in `package.json` pins the private source revision.
`npm run test:coda` fetches/verifies an isolated Git-ignored checkout and executes its unmodified `.feature` files
through Cucumber's Gherkin compiler and TypeScript bindings for all 24 rules. Bindings prepare synthetic inputs
and call production evaluations plus the native registry. Metric/log-reader fixtures exercise partition summation,
account RU folding, storage history, latest populated index/data samples, recent throttling and acquisition failures.
Production results expose utilization bands, sizing observations, root causes and non-finding outcomes.
Diagnostic evaluation types constrain root causes and observation shapes per rule; configuration coverage and
configuration-only detectors share the same pure classifications while keeping applicability separate from missing inputs.
Bindings do not reconstruct detector decisions from the absence of a recommendation. Acquisition-error vocabulary
is normalized from actual native structured failures, not fabricated as a clean negative result.
Every selected scenario must evaluate and assert; unknown bindings fail. The private local report inventories all
scenarios, including those outside an explicitly selected subset. Original wording-sensitive guidance assertions
are retained; cross-rule `supersededBy` is additional pipeline metadata, not part of an isolated detector verdict.
Setup fidelity is checked independently of verdict assertions: the DX-008 Serverless exclusion receives otherwise
quantifiable positive manual capacity, and DX-009 migration starts from a known Periodic policy. Missing retention
tiers remain absent rather than literal strings; storage histories, query windows and configured-region normalization
retain the original bindings' inputs.
The pin tracks the verified private CODA revision, not the public release tag. The default conformance run checks
the whole pinned inventory. Use an explicit `--detectors` selection for focused iteration, not as evidence that
the full inventory passed. Findings and coverage are checked independently.
DX-017 compares fitted growth against the inclusive 0.1 GiB/day floor using a roundoff estimate scaled by sample
magnitudes and regression conditioning, not an arbitrary policy epsilon or rounded fixtures. Growth measurably below
the floor remains stable. Synthetic conformance does not establish live collector acceptance.

DX-008 regional capacity observations require a complete, positive all-manual offer inventory and known provisioned
account/region count. They report configured per-region RU/s and the global regional footprint, not measured usage,
billable savings or permission to remove regions. Extra-region capacity is only identified for the non-production
finding; legitimate HA has no removable extra-region capacity. Autoscale, serverless and incomplete inventories are
not quantified. The API-specific client advisory records failover as not assessed and recommends a controlled client
test, not disabling multi-region writes or removing regions. MongoDB metadata support in this configuration evaluation
does not introduce a MongoDB provider.

`npm run coda:check` independently compares the tracked branch HEAD and pin, reports exact ahead/behind counts including
rewound/divergent/unrelated histories, and exits nonzero for mismatch or unverifiable source access. It never repins.
The package-feed workflow defines a separate advisory job without build dependencies or `continue-on-error`;
that hosted job is currently disabled. The local command remains available.
Private read credentials are withheld from every PR; owner-managed push/manual credentials and optional branch-rule
configuration are required separately. Freshness equality is not a conformance result.

**Adoption limits:** native collection and computation remain separate; there is no CODA MCP/Python dependency.
Aggregate request-log support, complete per-rule/per-scope evaluation outcomes, other upstream enrichment and approved
public contract distribution remain separate work. Private upstream files are not vendored into tracked source.
These checks do not establish full behavioral parity, Azure collection equivalence or live acceptance.

**Environment classification:** AO-D11 uses `classifyEnvironment` in
[environmentClassifier.ts](../src/panels/accountOverview/services/environmentClassifier.ts), including its ordered
tag keys, synonym map and name patterns. These tables are part of the rule, not a free-form substring heuristic.
Unknown classification does not establish non-production; the explicit API and write-region branches precede it.

### 7.3 Log semantics, output and supersession

Log reads use `LogsQueryClient.queryResource` with the account resource ID, not a user-selected workspace ID.
Required resource-specific tables are `CDBQueryRuntimeStatistics` and `CDBDataPlaneRequests`.
Legacy AzureDiagnostics schemas are not supported. A missing required table is reported as
`logAnalyticsDisabled`; this legacy name does not prove diagnostic settings are disabled.
An SDK partial-query failure excludes that query's evidence rather than treating partial tables as a complete result.
Independent probes/queries can still provide successful findings.

Query fan-out groups `dcount(PartitionKeyRangeId)` by correlated activity ID and query text,
then aggregates execution count/average/max fan-out per query shape without a top-shape cap.
Execution shares, rates and inferred partition count use all returned shapes, not a display-limited subset;
“inferred partitions” is maximum observed fan-out, not an ARM partition inventory.
The strongest query shape is the qualifying shape with the most executions.
Ingestion write RU sums RequestCharge for exact operations Create, Upsert, Replace, Delete, Patch, Batch and Execute.
Total RU sums all operations; request/429 counts use event count and `StatusCode == 429`.
Burst factor is peak/mean of observed one-minute write-RU totals, or zero when the mean is zero;
the dominant client is the UserAgent with the most write events.
Burst factor and client are supporting evidence, not additional firing thresholds.
Nevertheless the current fetcher waits for all three summary/burst/client queries and rejects its input if any fails.
Shared-pool percentages exclude collections below the minimum-request gate.

The engine evaluates every registered detector, marks superseded findings by matching rule and scope,
and sorts High/Medium/Low, then rule, then scope.
Supersession relationships:

- `AutoscaleCandidate` supersedes `OverProvisioning`.
- `IdleContainer` supersedes `OverProvisioning` and `AutoscaleMaxOverProvisioned`.
- `ShardKeyMisalignment` supersedes `CrossPartitionQuery`.

The engine returns marked findings; the UI hides superseded and locally dismissed IDs.
Dismissals survive Refresh in the mounted dashboard, are not Azure dismissals and are not persistent across remounts.
Grouped guidance precedes per-resource details; each finding remains individually dismissible.
Backtick-delimited evidence is parsed as text emphasis, not HTML/general Markdown; resource text is escaped before interpolation.
Rendered rationale is capped at 500 characters by the existing helper.

### 7.4 External references

CODA commit `53d43cec4e46885d8610751e24d937bc794a4550` is the historical comparison baseline for DX identifiers:
[azure-data-database-platform/coda](https://github.com/azure-data-database-platform/coda).
It does not override this repository's predicates, collector coverage or acceptance criteria.
The older AO-D numbering includes UI health and Azure passthrough, so it is not a detector count.
Policy motivation includes [partitioning](https://learn.microsoft.com/azure/cosmos-db/partitioning),
[autoscale](https://learn.microsoft.com/azure/cosmos-db/provision-throughput-autoscale) and
[serverless performance](https://learn.microsoft.com/azure/cosmos-db/serverless-performance).
Stored constants are the implementation's numbers; heuristic thresholds and eligibility hints MUST NOT be presented
as proof of current Azure limits, migration eligibility or guaranteed cost savings.

## 8. Actions, permissions and feedback

### Actions and account metadata

Diagnostics collection is read-only; the dashboard as a whole is not: explicit create/delete actions reuse native wizards.
Creation/deletion entrypoints receive account data, not an Explorer-node lookup or reconstructed node.
Container creation validates the selected database against that account's ARM database list.
With All databases selected, it asks within the current account, including empty databases; no unscoped account picker.
Tree refresh/progress is secondary to the action, so an empty Explorer cache does not block the operation.

Create wizards make Overview dimmed/inert with a centered progress spinner until cancellation, failure,
or successful inventory reload. The existing account-action announcement supplies accessible progress feedback;
the visual overlay is hidden from assistive technology to avoid duplicate announcements and does not take wizard focus.
Cancellation is not a failure. Delete success leaves the dashboard in its deleted-account state.
View Cost and View JSON stay in the account actions row alongside Add database and Add container,
outside the collapsible Account details.
Account details is expanded by default and renders all account properties in one responsive grid.
Its expand/collapse button has no heading semantics and labels the account details region.
API type, Consistency and Automatic failover are not hidden behind an additional-properties expander.

View Cost opens account-scoped portal Cost Analysis. View JSON reads the ARM resource and opens formatted JSON,
not account keys/connection strings. Data Modeler receives this account's metadata-derived capabilities without a picker;
it requires AI features enabled and available Copilot models, and does not refresh Overview on launch.
The Cost Analysis ARM scope is encoded once and passed as a raw URL string to VS Code's opener,
so URI serialization cannot decode its separators or double-encode its percent escapes.

Suggested advisory actions do not execute Azure changes automatically.

Total throughput limit formatting: positive value -> RU/s; zero -> explicit 0 RU/s;
exactly -1 -> No total throughput limit; absent/null -> Unknown.
Serverless omits Total throughput limit in both the status strip and Account details.
This cap MUST NOT drive metric applicability, utilization or health.

### Source acquisition

| Source               | Host operation / constraint                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Cosmos control plane | Summary from bound resource metadata; database/container and offer enumeration; explicit account reads for JSON and advisory metadata |
| Monitor              | `metrics.list` against account resource ID; metric-specific aggregation, scope and interval                                           |
| Advisor              | Subscription-wide iteration and TTL cache described in section 6                                                                      |
| Alerts Management    | Target-account list described in section 6                                                                                            |
| Resource Graph       | Authenticated pipeline POST described in section 6; no new Resource Graph package                                                     |
| Log Analytics        | Resource-centric log queries described in section 7                                                                                   |

Monitor, Advisor and Alerts Management SDKs remain lazily acquired, off the extension activation hot path.
Reading diagnostics uses Azure identity permissions; write actions require separate write permissions.
Typical role assignments and log setup are described in the [user guide](../docs/account-overview-dashboard.md#permissions).
A role name in an empty state is guidance, not proof that a particular assignment is absent;
effective access also depends on scope and custom roles.

### Accessibility and errors

The four auxiliary actions `openUrl`, `revealInTree`, `openQueryEditor`, `showOutput` report failures once through the
shared native VS Code notification path. Local auxiliary catches do not redisplay or rethrow that notification.
A refused browser launch is a failure. Account-action/global-refresh feedback stays in the dashboard.
Background query unavailability is not routed through the auxiliary-action notification path.

Visible labels MUST remain in computed accessible names. Tooltip descriptions MUST preserve the visible label.
Overview uses the shared `ThemedTooltip`, which defaults to Fluent's standard `appearance="inverted"` in `vscode-dark`.
This appearance uses `colorNeutralBackgroundStatic` and `colorNeutralForegroundStaticInverted`: a static dark surface
with light text, not a custom light surface or an inversion of the active theme's colors.
Explicit appearance props are preserved. Chart-value popups retain their own styles without custom color inversion.
Light and high-contrast themes default to normal styling. Open tooltips follow theme-kind changes without moving focus.
The wrapper MUST preserve content-slot props, accessible relationships and Fluent nested-trigger traversal.
Status feedback uses existing announcement infrastructure; the health badge keeps one polite output.
The chart's storage-unavailable and metric-request-error messages use visible `<output>` elements with implicit
status semantics, matching the shared empty state.
Color is supplemented by labels/descriptions for severity, partial data and inapplicability.
Hidden tabs suppress list-result announcements; background initial collection does not announce list counts.
Inventory filter results announce politely after 300 ms; page changes announce the displayed range.
Sort buttons support Enter/Space and expose `aria-sort`.
Tabs wrap horizontally and use manual activation with Enter/Space.

Async completion MUST NOT steal focus from another editor or a control the user moved to.
If inventory refresh removes the focused element, focus fallback applies only on its active tab while the webview owns focus.
Dismissing a focused advisory moves to the next dismissal control, or previous at the end;
removing the group's last finding closes its dialog and focuses the surviving recommendations region.
Ordinary dialog closure retains Fluent's trigger-focus restoration.
Advisory group summaries and accessible names describe affected resources, not containers: a scope may identify
a shared database offer or a dedicated container. Findings without a resource scope remain account-wide.
The current chart does not establish complete screen-reader/exact-data-table acceptance; see section 10.

## 9. Verification contract

For a behavior change, update the relevant numbered section and the user explanation if its meaning changes.
For a behavior-preserving refactor, preserve the following cases through existing public test surfaces.
Use repository validation policy rather than introducing a second command sequence here.

| Contract            | Required regression examples                                                                                       | Principal test surface                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Health precedence   | Failed + no telemetry -> Critical; observed zero + successful clear summary -> Healthy; Succeeded alone -> Unknown | `overviewHealthModel.test.ts`, `services/accountHealth.test.ts`                                       |
| Health separation   | Critical container -> account Needs Attention + red container tab; warning-only -> no aggregate escalation         | `overviewHealthModel.test.ts`, `AccountOverview.test.tsx`                                             |
| Alert lifecycle     | List filters do not fetch summary; failed summary retains critical evidence; successful zero clears it             | `useOverviewHealthSignals.test.tsx`, `AccountOverview.test.tsx`                                       |
| Async sequencing    | Older result/rejection ignored; unmount ignored; fresh nested tRPC proxies do not refetch                          | `useOverviewHealthSignals.test.tsx`                                                                   |
| Refresh             | Every section awaited after one failure; no duplicated account-signal request; controls unlock                     | `AccountOverview.test.tsx`, `AccountHeader.test.tsx`                                                  |
| Applicability       | Serverless RU/throughput make zero Monitor calls; other metrics unaffected; unknown capacity not inapplicable      | `metricSeriesRouter.test.ts`, `hostFetchers.test.ts`, `MetricsSection.test.tsx`                       |
| Storage             | Zero, missing component, failed component, mismatched timestamps, shared gaps and newer partial bucket             | `metrics/storage.test.ts`, `hostFetchers.test.ts`, `MetricChart.test.tsx`, `inventoryMetrics.test.ts` |
| Documents           | Replica max, sum across containers, staggered snapshots, no observation -> not zero                                | `hostFetchers.test.ts`, `inventoryMetrics.test.ts`                                                    |
| Partition           | p99 hot vs uniform saturation, zero-sized storage, Serverless coerced to Storage                                   | `partitionHealth.test.ts`, `partitionHealthRouter.test.ts`                                            |
| Detectors           | Equality at each threshold, age/sample abstention, missing evidence, per-scope supersession                        | `derivedAdvisories*.test.ts`, `collectParity.test.ts`, `diagnosticPolicy.test.ts`                     |
| Index exclusions    | Both exact root `_etag` spellings ignored; real/nested exclusions retained                                         | `inventory.test.ts`, `derivedAdvisories.test.ts`                                                      |
| Actions             | Bound account without Explorer node; cancellation, successful reload, no duplicate auxiliary notification          | `accountResourceActions.test.ts`, router/action tests, `AccountOverview.test.tsx`                     |
| Accessible feedback | Visible/computed label agreement, one health status, locked-control focus, no hidden-tab announcement              | `AccountHealthStatus.test.tsx`, header/dashboard tests; manual screen-reader acceptance               |

The table names test files, not an assertion that every manual acceptance check has passed.
Threshold tests must distinguish `>` from `>=`, notably account/chart 429 vs diagnostic whole-window 429,
storage ratio equality, Serverless peak floor equality and storage-growth horizon equality.

## 10. Known limitations and excluded work

These items are not authorization to silently change the current contract during unrelated work:

| Area                     | Current boundary                                                                                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unclosed-alert awareness | No workflow-state notification/count. A future requirement is awareness of Fired + New/Acknowledged, including informational incidents, separate from health escalation. Exact UX and source contract remain to be implemented. |
| Health completeness      | Healthy can coexist with unassessed Advisor/container checks; row fallback can show Healthy without a metric object.                                                                                                            |
| Error semantics          | Legacy `noData` can represent an error; only metric-specific paths have the distinct `error` reason.                                                                                                                            |
| Storage reconciliation   | No canonical account/container storage snapshot or cross-surface equality guarantee.                                                                                                                                            |
| Inventory scale          | No resumable/incremental enumeration, persisted continuation, or throughput-enumeration fast path is specified as implemented.                                                                                                  |
| Metric coverage          | Missing observations, dimension limits and Azure visibility can omit evidence; no complete coverage guarantee.                                                                                                                  |
| Right-sizing             | Zero-recovery findings and non-validated target RU suggestions remain; advisory text may differ from exact implemented inequality at boundary values. The predicates in section 7 describe actual evaluation.                   |
| Accessibility            | Automated labels/focus checks do not prove real VS Code screen-reader, themes, zoom or chart-value exploration acceptance. An exact chart data-table alternative is not implemented.                                            |
| External methodology     | CODA parity labels are historical mapping, not equality of all collectors, permissions, outputs or Azure limits.                                                                                                                |

The future alert-awareness requirement MUST NOT redefine Active to mean New, make all High derived advisories
account-health inputs, or replace independent Fired-summary health with the currently filtered alert list.
