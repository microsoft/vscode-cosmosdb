# Account Overview guide

Account Overview helps you answer three questions about an Azure Cosmos DB for NoSQL account:
**What is happening? Which resources need attention? What should I investigate next?**

In the Azure resources Explorer, open your account's **Account Overview (Preview) → Overview**.
Alternatively, run **Cosmos DB: Open Account Overview** from the Command Palette and select an Azure account.
Selection stops at the account; no database or container selection is required.
The account stays the same as you move between tabs or select a database.
Reading the dashboard does not change Azure resources. Actions such as **Add database**, **Add container**
and **Delete account** are separate, explicit operations with the extension's usual wizard or confirmation.

This guide explains the current repository implementation. Maintainers and coding agents should use the
[implementation specification](../specs/account-overview.md) for exact calculations, lifecycle rules and known limitations.

## Start here

1. Check **Health** beside the account name. Activate the badge to read what was checked and what is unknown.
2. Use **Monitoring** to compare traffic, throughput, storage and latency over the last hour, day or week.
3. Open **Databases and Containers** to find a particular container and investigate its physical partitions.
4. Open **Advisories** for suggested investigations, Azure Advisor recommendations and Azure Monitor alerts.
5. Select **Refresh** when you want a new snapshot. Overview does not update automatically.

The header remains visible across the three tabs. **Account details** is expanded by default and shows
all account properties in one grid, including API type, consistency and automatic failover, without a nested expander.
**View Cost** and **View JSON** are alongside **Add database**
and **Add container** in the account actions row, even when Account details is collapsed.
The Explorer's metric shortcuts select a chart in the same dashboard, preserving your filters.
Use the smiley **Provide Feedback** button beside **Refresh**, then choose **Provide Feedback** in its menu,
to open the same NoSQL survey available in Query Editor. The button respects VS Code's
`telemetry.feedback.enabled` preference, including changes made while Overview is open.
Opening Overview does not accumulate survey usage or trigger an automatic feedback prompt.

## Understanding health

**Health is an extension diagnostic summary, not Azure Resource Health or an availability guarantee.**
It combines provisioning problems, account-wide throttling, active Azure alerts, selected Azure Advisor
recommendations and critical containers.

| Badge               | What it means                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Critical**        | Account provisioning failed/was canceled, sustained account-wide throttling was detected, or a Sev0/Sev1 active alert was found.                                                    |
| **Needs Attention** | The account is being created/updated/deleted, a Sev2/Sev3 active alert exists, a High-impact Performance/Cost Advisor recommendation exists, or at least one container is Critical. |
| **Healthy**         | Account request observations support a healthy result and none of the available contributing signals escalates it. This does not mean every check has complete data.                |
| **Unknown**         | There is insufficient evidence for a healthy result, or active alerts could not be checked and there is no known problem to show instead.                                           |

Known problems take priority over Healthy or Unknown. One unavailable check does not erase a known critical alert.
If an alert refresh fails, Overview retains previously known alert problems until a successful check replaces them.
The checklist tells you whether each check passed, found a problem, is still running, or could not be assessed.

### What counts as account throttling?

HTTP **429** means a request was throttled. For the health badge, Overview checks the **whole account**
over the last hour, in one-minute buckets. It flags a run lasting at least five minutes when **more than 1%**
of requests in each qualifying bucket received 429.

For example, five consecutive minutes above 1% can make account health Critical.
A single busy container does not do so by itself: its 429s are compared with all account requests.
Changing the selected database or chart period does not change this account-wide check.
Actual observations of zero requests are valid; missing observations are not the same as zero.

### Why can a tab be red while account health only needs attention?

Tab warning icons point to the **source** of a problem, not a copy of the overall badge:

- **Monitoring:** sustained account-wide throttling.
- **Databases and Containers:** critical or warning container health.
- **Advisories:** active alert severity, High/Medium-impact Azure Advisor recommendations in any category,
  or visible High/Medium-severity Derived Advisories.

A Critical container gives its tab a red indicator but raises the account only to Needs Attention.
Warning-only containers give a yellow indicator without raising account health.
Informational alerts and the extension's Derived Advisories do not escalate account health.
The Advisories tab uses a yellow indicator for significant recommendations even when Health remains Healthy or Unknown.
Low-impact/severity recommendations, superseded derived findings and session-dismissed findings do not add an indicator.
Only High-impact Performance/Cost Advisor recommendations affect Health; the broader tab indication does not change that rule.

### Health and Status are different

**Status** in Account details describes Azure provisioning; **Online** means provisioning succeeded.
It does not prove that the workload is healthy.

The health badge does **not** evaluate HTTP 5xx, service availability, latency, storage limits or index health.
Those charts and advisories may still contain important information when the badge is Healthy.
Also check any **Not assessed** entries: Healthy is not an all-clear for every possible issue.

## Reading Monitoring

Choose a period (**1 hour**, **24 hours** or **7 days**) and either **All databases** or one database.
Select a metric tile to show its chart. Switching charts does not trigger another data collection.
**Service availability always describes the account**, even when a database is selected.

The number on a tile is not always the last point on its chart:

| Metric                     | Meaning of the tile                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Normalized RU**          | Highest observed throughput utilization in the selected period. 100% is the provisioned-capacity reference, not “100 RU/s.”          |
| **Total requests**         | Sum of observed request counts in the selected period.                                                                               |
| **Total request units**    | Total observed RU consumed in the period. This is usage volume, not RU/s or your configured throughput.                              |
| **Metadata requests**      | Total observed metadata/control-plane requests, a separate metric from Total requests.                                               |
| **Server-side latency**    | Highest observed bucket average, taking the higher of Direct and Gateway latency. It is not a client round-trip time or p99 latency. |
| **Service availability**   | Latest available account-level availability reading. It is not an average calculated by Overview over the selected period.           |
| **Data + index usage**     | Data and index storage in the newest observed chart bucket, including a partial reading when only one component is available.        |
| **Provisioned throughput** | Latest observed provisioned RU/s. This is different from the account's total throughput limit.                                       |
| **Document count**         | Latest combined snapshot from collections that reported observations; not the number of documents created during the period.         |

Charts normally use one-minute buckets for 1 hour, five-minute buckets for 24 hours, and hourly buckets for 7 days.
Some metrics are coarser: storage, throughput and document count start at five minutes;
service availability uses hourly readings. A wider window can therefore smooth short spikes.
Tile values may be rounded; thresholds use the underlying values.

**State** tiles describe stored or provisioned state. **Activity** tiles describe request activity.
These groups help explain why some readings remain visible on an idle account while others are blank;
they do not guarantee that Azure has returned every expected sample.

### Shaded throttling periods

Normalized RU and Total requests charts can mark periods with sustained 429s.
These overlays follow the selected **chart scope, period and bucket size**.
The account health badge uses its separate account-wide, one-minute check.
Consequently a chart band and the health badge can differ without contradicting each other.
If overlay collection fails, the main chart can still be shown without bands.

### Storage: data, indexes and partial readings

The storage chart shows **Data** as a solid line and **Indexes** as a dashed line.
Its point details explain what was observed for each component.

- Both readings available: the tile can show their total.
- Only one available: the tile shows the available amount with **Partial data**. It is not the full storage size.
- Neither available: a dash replaces the number.

A missing component is never silently treated as a measured zero. Missing chart buckets remain gaps.
For example, a 2 GB data reading with indexes unavailable means “at least the observed 2 GB,” not “2 GB total.”
The tile uses the newest observed bucket rather than showing an older complete total as if it were current.

The inventory table uses each component's latest observation over seven days.
Monitoring uses the selected scope/period and aligns components at the same timestamp.
Azure's aggregation and collection coverage also differ, so these views are **not guaranteed to match exactly**.
Current byte labels use binary sizes: for example, a displayed GB uses 1,024³ bytes.

### Serverless accounts

**Normalized RU** and **Provisioned throughput** tiles are hidden because Serverless has no provisioned RU/s.
The inventory also hides Throughput, Peak normalized RU and the throughput-mode filter.
The account header and details omit Total throughput limit; Capacity mode still identifies Serverless.
The first chart is **Total request units** instead of Normalized RU.
Partition investigation shows **Storage distribution**, without an RU/Storage switch.
Request counts, consumed RU and account-wide throttling remain useful on Serverless.

### No data is not zero

| Display                             | How to interpret it                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| **0**                               | A numeric zero was observed.                                                                |
| **No data**                         | No usable result is available. It does not establish that the account is healthy or unused. |
| **Not applicable**                  | The metric does not apply to this capacity mode.                                            |
| **Not supported**                   | This source/view is not supported for the account/API.                                      |
| **No permission / Access required** | Your Azure identity cannot read the source at the required scope.                           |
| **Unable to load**                  | The metric request failed; retry or investigate access/connectivity.                        |
| **Partial data / Partial coverage** | Some readings or checks succeeded, but the result is incomplete.                            |

Some older data sources also use No data for request failures. If the result is unexpected, try Refresh,
check the account in Azure Portal, and use **Show Output** where diagnostic details are offered.

## Databases and Containers

Use the inventory table to search, filter and sort containers. Critical containers come first even when sorting
another column; pagination shows 25 containers per page. The table scrolls within the panel.
Container actions let you locate a resource in Explorer or open its query editor.

The main measurements are:

- **Peak RU:** highest normalized RU in the selected chart period.
- **Storage:** latest observed data plus index storage, with partial-data details.
- **Data growth:** latest minus first observed **data** size over seven days. Index growth is not included.
- **Document count:** latest observed count for the container, not a live data-plane count.

### Container throttling

The **Throttling** column is a scoped diagnostic, not an overall container-health assessment.
For **Provisioned** containers, the default thresholds are Critical at a normalized RU peak of **90% or more**
or sustained 429s, and Needs Attention at a peak of **80% or more**. Lower observed RU gives Passed.
For **Serverless**, normalized RU is not required: usable request observations without sustained 429s give Passed,
sustained 429s give Critical, and missing observations or a failed request check give Unknown.

Sustained 429s mean **more than 1% of all requests** for **at least five minutes** in the last hour, not an absolute
number of 429s. Observed zero counts are usable observations; an empty response is not.
Container 429 checks use the last hour even when Peak RU uses another period.
Storage growth does not directly change this assessment. Consumed RU remains useful for Serverless cost and load
analysis, but is not a percentage of available capacity.

Missing metric health normally shows Unknown.
There is a current limitation: a provisioned row with no metric result at all can retain its initial Passed label.
Use the account checklist's unassessed count and the actual metric values rather than treating that row label
as proof that telemetry was collected.

### Physical-partition distribution

Select a container in the partition section; this selection is independent of the header database filter.

**RU mode** shows each partition's p99 normalized utilization in the selected period.
P99 is a high-end value that is less sensitive to one isolated spike than a maximum.
The percentage is that partition's utilization, **not its share of all account RU**.
A partition is flagged hot when it reaches at least 90% while another is below 70%.
If all partitions are busy, this is not classified as uneven distribution; it may instead indicate insufficient throughput.

**Storage mode** compares partition sizes. With default settings, a partition is flagged when it has at least
1 GiB and the smallest sibling is less than 70% of its size.
Its percentage is a share of the observed partition-size peaks, not a share of the account's capacity limit.
The view uses physical partitions, not individual logical partition-key values.

## Advisories and alerts

### Derived Advisories: investigations suggested by the extension

These findings help you investigate hot partitions, throttling, uneven or growing storage, indexing overhead,
unused or oversized throughput, possible capacity-mode changes, expensive configuration choices,
query fan-out and shared-throughput contention.

Open a finding for its evidence and suggested action. Shared guidance appears before resource-specific details.
If the extension measures HTTP 429 responses but cannot establish a capacity problem, expand **Observed
throttling by resource** to see the measured counts, rates, and any reason a recommendation was withheld.
This is separate from the account-wide throttling result. A regional skew finding with partial coverage is
evidence to investigate in that region, not a diagnosis for every region or for a specific partition key.
Dismissal hides that finding in the current dashboard; it does not fix the resource or dismiss an Azure alert.
Dismissals survive Refresh but reset when the dashboard is remounted.

**High / Medium / Low ranks the finding; it does not directly set account health.**
Each check uses the history relevant to its decision, from five-minute log intervals to 30 days of billing evidence.
Changing the chart period does not change those diagnostic windows.
For example, a quiet last hour can coexist with a recommendation based on a burst earlier in the month.

Recommendations are heuristics, not automatic changes, guaranteed savings or proof that a proposed RU target is legal.
Validate workload requirements, current Azure limits and migration constraints before acting.
**Partial coverage** means successful findings are still useful but some checks could not run.
No findings does not prove that every resource was checked or that no problem exists.

Expand **Telemetry observations** to see measured conditions that do not yet justify a recommendation. They do not add
to the Advisories tab's High- or Medium-severity count. For example, zero RU in a short or incomplete history
does not justify retiring an offer. Retirement guidance requires exactly zero RU in every completed five-minute
interval for 30 consecutive days, with evidence that the offer existed throughout that period. Missing readings
are not zeros. For shared throughput, membership must be verified and the readings must cover the entire pool.
A response for a different metric or a different container, or one split by region, cannot establish offer-wide idleness.
Manual and autoscale sizing show the utilization that was measured. A reduction requires 30 days of completed
hourly evidence, and no reduction is suggested if the analytical target would leave capacity unchanged.
An observed utilization band is not a completed sizing check when the required history is incomplete.
Manual/autoscale comparisons hold configured capacity constant and apply the billing floor and regional terms
hour by hour. A complete recent week can prompt an ungraded review; a favorable complete month can support a
Medium recommendation. Independently qualifying sizing and mode-change recommendations remain visible as alternatives,
not additive savings. A recommendation to retire the offer takes precedence over both.
For compatible accounts, serverless evaluation compares measured consumption against daily billed throughput
and matching regional rates over 30 complete UTC days. A favorable result prompts evaluation, not migration.
Incomplete history or unavailable pricing leaves the economic check incomplete without hiding observed consumption.
If access to the account or throughput inventory blocks eligibility verification, the report retains the access failure.
Known restrictions such as Free Tier still rule out migration if the account cannot be refreshed.
Both Serverless pricing queries share a 20-second deadline, including retry waits, so a pricing timeout does not
block the rest of the report.
Reservation coverage is also an ungraded observation: configured RU/s is not a measured billing baseline.
Paid continuous backup on an inferred non-production account is a retention review, not a graded issue.
An estimate requires a complete storage snapshot and matching retail prices; it represents storage cost, not savings.
Strong or Bounded Staleness in one verified region is a High-priority read-cost review, not a direction to switch
to Session unless the application's consistency requirements and session-token continuity are satisfied.
With a verified provisioned autoscale offer and explicitly disabled dynamic scaling, Account Overview recommends
enabling dynamic scaling at High priority, including in single-region accounts. It does not estimate savings.
Multi-region writes on an inferred non-production account prompt an ungraded availability review. Complete
manual offer inventory can show the regional RU/s footprint, but it does not establish removable capacity or savings.
When physical partition count is available but container storage is not, Account Overview shows the count without
judging merge benefit or eligibility. Continuous backup blocks partition merge and cannot be reverted to periodic backup.
Uneven physical-partition sizes are reported without a severity or a re-key recommendation. If resource-specific
PartitionKeyStatistics export is configured, a recent logical key sample of at least 18 GiB merits High-priority review
against the default 20 GiB limit. If the query fails or the Log Analytics client cannot be acquired, the report still shows
available physical-partition evidence and reports the logical-key check as incomplete. The report never displays key values
or enables logging.
Non-throttling errors are shown by status within each completed UTC hour. Only HTTP 5xx responses contribute to
the severity, and traffic in another hour cannot raise or lower it. If the total number of attempts is not verified,
the report shows the measured counts without percentages or a severity. These are server responses, not failed user requests.
HTTP 429 observations are ungraded and ordered by the known 429 count, even when an hour's total attempts are
unverified. Operation shares are only shown when the operation counts match the status count for the same hour. They show which
operations received throttled responses, not which operations caused the throttling.
Capacity advice requires material throttling and verified saturation in every configured region in two consecutive
completed hours. Skew evidence follows the same physical partition across two consecutive hours in its own region.
When creation time is known, the partition metrics query starts no earlier than creation. A first, partial hour
can show skew, but cannot count as a completed hour for severity or capacity advice.
Shared-throughput contention does not apply to a pool with one verified member, even without request logs.
If the inventory read succeeds but some offer details are incomplete, observations for independently verified pools
are still shown. A failed inventory read cannot establish shared-pool membership.
For larger pools, contention requires the same pair of members in consecutive five-minute intervals. Dedicated containers
do not contribute to the evidence for a verified pool. Raw-log fallback
excludes the partial first bucket but can show the current open bucket as an observation. Missing RU measurements
do not hide known response counts, but the affected intervals cannot establish contention. Write-heavy
activity is assessed against throttling within each operation group in the same interval; separate intervals are not
combined to create a finding.
Query fan-out observations count confirmed cross-partition executions, not every execution of a shape whose average
fan-out crosses the threshold. A routing recommendation requires a full day of verified container existence
and a full day of resource-specific query and raw-request log configuration.
An empty fan-out or logical-key result is usable only when its columns and types match the query schema.
Serverless throttling is graded per completed UTC hour; quiet hours do not dilute an incident. The report
prompts an account-level capacity review only after consecutive material hours or material incidents on three UTC dates.
Index storage above 30% of data storage prompts an ungraded review of filter and sort needs. Ratios at or below 30%
count as completed checks but do not appear in Telemetry observations. Even an index larger than the data does not
establish that paths are unused or that changing the index will save RU.
For serverless containers and containers with dedicated provisioned throughput, storage history shows measured data
size and net change, not a partition-limit forecast. A reading from the current hour can appear in the observation,
but retention review requires three consecutive UTC days with all hours completed and measured, and growth from the
first to the last reading on each day.

Certain query/ingestion checks need resource-specific diagnostic logs in Log Analytics.
Without those logs or access to them, other available checks still run. See [Permissions](#permissions).
Derived Advisory thresholds follow an internal policy maintained against CODA; they cannot be overridden through
VS Code Settings or `settings.json`. Health and view controls remain configurable separately.
See [Account Overview settings](#account-overview-settings).

### Azure Advisor recommendations

These are recommendations from Azure, separate from the extension's derived findings.
**View in Azure portal** opens the recommendation details for the affected resource in Azure Advisor.
If Azure omits the recommendation type, it opens the account's recommendations page instead.
**Learn more** also appears when Azure supplies a documentation link.
Only **High-impact Performance or Cost** recommendations raise account health to Needs Attention.
Refresh may reuse an Advisor response collected in the last 55 seconds; it does not ask Azure to rerun its analysis.

### Azure Monitor alerts

The list has **Active** and **Resolved** modes plus **1h / 1d / 7d / 30d** periods.
It starts with Active over 1 day. **View in Azure portal** opens the individual alert;
**Open alerts in Azure portal** opens the account's Alerts page.
Each period displays its matching count in parentheses. Switching Active/Resolved switches these counts too.
Resource Graph calculates all period counts in one aggregate query, without downloading alerts to count them.
Periods are nested lookback windows based on when an alert started and its current condition, not when it resolved.
Azure Monitor retains alert instances for 30 days; the dashboard does not imply 60/90-day coverage.
After a filter change, assistive technology announces the matching aggregate count, not the loaded row count.
Unavailable counts display a dash rather than zero. Counts and details can differ temporarily due to source propagation.

**Active means the alert condition is Fired. It does not mean the incident workflow is New or unclosed.**
Azure's New/Acknowledged/Closed workflow state is a separate field, and Overview does not filter or change it.

The account-wide summary checks retained Fired alerts independently of the list's time filter.
For example, an alert outside the selected one-day list can still contribute to health.
Conversely, switching the list to Resolved does not make resolved alerts affect health.
Sev0/Sev1 raise health to Critical; Sev2/Sev3 raise it to Needs Attention; Sev4 does not raise it.

The summary is limited by Azure retention, your access and propagation delays.
A Closed-but-Fired alert can still affect current health.
There is not yet a separate notification specifically for unclosed active incidents.

## Account Overview settings

Open Settings (`Ctrl+,` on Windows/Linux, `Cmd+,` on macOS), expand **Extensions → Azure Cosmos DB**,
and select **Account Overview**. This category contains exactly six Health and view controls.
General extension settings and **Authentication** remain in their existing categories.

All keys below have the prefix `cosmosDB.accountOverview.`:

| Key                                 | Default | Applies to                            |
| ----------------------------------- | ------- | ------------------------------------- |
| `health.criticalRuPercent`          | 90      | Container critical normalized RU peak |
| `health.warningRuPercent`           | 80      | Container warning normalized RU peak  |
| `health.partitionSaturationPercent` | 90      | Partition Health RU saturation        |
| `health.partitionHeadroomPercent`   | 70      | Partition Health RU headroom          |
| `health.storageSkewBalanceRatio`    | 0.7     | Partition Health storage-skew flags   |
| `partition.topN`                    | 5       | Partition ranked-list length          |

All five `health.*` controls are independent of Derived Advisories.
With user overrides, the heatmap flags and Derived findings can differ.
Defaults, allowed ranges and scopes are unchanged. The three Partition Health keys were renamed from `advisories.*`
to `health.*`; move any custom partition thresholds to the new keys to retain them.
All former `advisories.*` keys are unregistered and ignored even if left in `settings.json`.
Existing overrides for the other three controls remain valid; no configuration files are rewritten automatically.

Search for **Account Overview** or an existing full setting ID such as
`cosmosDB.accountOverview.health.criticalRuPercent` to find a setting directly.
Choose the **User** or **Workspace** tab to edit that scope; use the setting's gear menu and **Reset Setting**
to remove its override at the selected scope.

The fixed Health rules are not hidden user settings: sustained 429s require more than 1% in each bucket for at
least five minutes over the last hour (one-minute buckets; gaps over 1.5 buckets break a run).
Partition Health uses p99 RU observations, requires at least two partitions, and requires at least 1 GiB for a
storage-skew flag. Provisioning state, Fired-alert severity and High-impact Performance/Cost Azure Advisor findings
also affect account health as described above; there are no additional extension-setting overrides for these rules.

Maintainers can find Health/view defaults (`OVERVIEW_DEFAULTS`) and fixed Health rules (`HEALTH_POLICY`) in
[`healthPolicy.ts`](../src/panels/accountOverview/services/healthPolicy.ts), and the independent Derived policy in
[`advisories/core/thresholds.ts`](../src/panels/accountOverview/services/advisories/core/thresholds.ts).
Settings registration and runtime readers determine which values can be overridden, not the constant names.
Derived policy is maintained locally against CODA; this separation does not add an automatic CODA download or sync.

## Refresh and timestamps

Overview loads when opened. It does not refresh on a timer or just because you return to the editor.
**Refresh** reloads all sections and waits for them to finish, including failures.
While data is loading, affected selectors and Refresh cannot start another update; your selected values are retained.

Changing the chart period reloads charts, inventory RU metrics and the selected partition view.
Changing the header database reloads charts only.
Alert-list filters reload only the list, not the account-wide alert summary.
Switching tabs does not reload data.

**Charts generated at** shows when the displayed chart batch was produced, in local time.
It does not describe every section's freshness or when Azure observed the latest sample.
Azure Monitor ingestion delays and different collection windows can explain differences from Portal or another section.

## Account actions and capacity

**Add database** and **Add container** use the existing native VS Code wizards for this account.
When AI features and Data Modeler are enabled, empty **Add database** and **Add container** name prompts offer **Try Data Modeler**, with **Add container** preselecting its database for deployment and the selected database shown beneath the workload heading.
With All databases selected, Add container asks you to choose a database in the same account.
During manual container creation, use **Back** to revisit the name, partition keys, or throughput without restarting.
Overview is dimmed with a centered progress spinner while a creation wizard runs and until inventory reload finishes.
Cancel returns without changes; successful creation refreshes inventory.
Delete account uses the existing confirmation and requires permission to delete the resource.

**View Cost** opens account-scoped Azure Portal Cost Analysis.
**View JSON** opens the ARM account resource as formatted JSON; it does not retrieve account keys or connection strings.
The **Data Modeler** callout above the action row explains the guided experience.
**Start guided data modeling** opens the modeler for this account without an account picker.
It requires AI features enabled and available GitHub Copilot models.

**Capacity mode** and **Total throughput limit** are different:

- Capacity mode tells you whether the account is Serverless or uses provisioned throughput.
- Total throughput limit caps the RU/s that can be allocated across throughput-bearing resources.
  It is not current usage or an estimate of available performance.

For provisioned accounts, **No total throughput limit** means the account-wide cap is disabled.
An explicit **0 RU/s** is not the disabled value; **Unknown** means the cap metadata is absent.
Serverless hides Total throughput limit because a provisioned-throughput allocation cap does not apply.
Disabling an account cap does not remove per-resource throughput or service limits.
See [Limit total account throughput](https://learn.microsoft.com/azure/cosmos-db/limit-total-account-throughput).

## Permissions

Overview uses your signed-in Azure identity. The following are typical role assignments;
equivalent custom-role permissions and assignment scope can also determine access.
Missing access to one source does not grant or remove access to another.

| Source                                              | Typical read access                                           |
| --------------------------------------------------- | ------------------------------------------------------------- |
| Account properties, inventory and throughput offers | Reader on the account or a containing scope                   |
| Monitor metrics and alerts                          | Monitoring Reader at the relevant scope                       |
| Azure Advisor subscription read                     | Reader on the subscription                                    |
| Log-based derived checks                            | Log Analytics Reader or equivalent effective log-query access |

Log-based checks additionally require **DataPlaneRequests** and **QueryRuntimeStatistics** sent to Log Analytics
in **resource-specific** mode. Legacy AzureDiagnostics tables are not used by these checks.
Log collection and permission to query the logs are separate requirements.
Creating/deleting resources requires the corresponding Azure write permissions.

Run **Diagnose Connection** on an Azure account in the tree to check read access to the account's `TotalRequests`
metric and fired alerts, subscription-level Advisor recommendations, and the `CDBDataPlaneRequests5M` and
`CDBQueryRuntimeStatistics` tables. If `CDBDataPlaneRequests5M` is missing, diagnostics checks `CDBDataPlaneRequests`
instead. The read-access results are separate from the Cosmos DB
connection result. The Log Analytics checks query the tables without returning log rows or prompting for consent.
A successful check does not guarantee that there are records to display; a missing table is not proof that your
identity lacks permissions. Diagnostics do not assign Azure roles or enable log collection.
The checks run in parallel; each row shows the elapsed time for that check.

See [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) and
[Log Analytics access control](https://learn.microsoft.com/azure/azure-monitor/logs/manage-access).

## Keyboard use

Overview tooltips use Fluent UI's standard `inverted` appearance in dark themes: a dark surface with light text,
not a custom light surface. They follow theme changes while Overview remains open; light and high-contrast themes
retain normal styling unless a tooltip explicitly sets its appearance.
Chart-value popups retain their existing chart colors in every theme, without custom color inversion.

Use Tab to reach controls and focusable badges. Activate the health badge with Enter, Space or a click to open its details.
Focus moves into the scrollable popover, where screen readers can navigate the checklist. Escape closes it and returns
focus to the badge. Clicking outside also closes it.
Focus a metric badge or the State/Activity legend for its associated explanation.
Use Left/Right to move between tab labels, then Enter or Space to activate.
Sortable table headers support Enter/Space; pagination and filters expose their selected values.
Loading controls remain in the keyboard focus order but cannot start duplicate requests.

Labels and explanations accompany color indicators. However, complete screen-reader access to individual chart values
and an exact-data table alternative are not yet established; do not rely on chart color alone to investigate an issue.
