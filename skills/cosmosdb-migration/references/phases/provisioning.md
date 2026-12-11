# Target Provisioning (`provisioning`)

`provisioning` generates deployment and seed artifacts. It applies resource and data
mutations only when the current invocation explicitly sets
`allow-provisioning: true`.

## Expected Output Artifacts

Required before provisioning can be marked complete:

- `phases/4-provisioning/main.bicep`.
- `phases/4-provisioning/main.bicepparam`.
- `phases/4-provisioning/sample-data.json`.
- `phases/4-provisioning/seed-data.csh`.
- `phases/4-provisioning/summary.md`, including target observations and validation.
- `project.json` with verified provisioning metadata and
   `phases.provisioning.status: "complete"`.

Explain and obtain approval before adding target-specific deployment artifacts beyond
the four executable inputs and one summary. Only approved additional artifacts become
conditional requirements in `phases.provisioning.artifactPaths`.

## Prerequisites

- `schema-conversion` status is `complete`.
- The canonical root `model.json` passes validation again.
- A target environment is configured or can be selected with the user.
- Target-specific best-practice concepts are covered.

Select the capabilities needed for the requested operation from
[Recommended Tools and Capabilities](../tooling/recommended-tools.md#provisioning).
Artifact generation, Azure deployment, and emulator execution have different tool requirements.

## Resolve Target Intent Before Discovery

Before target discovery, read `/phases/targetEnvironment` explicitly from the project,
directly or with `project-state.mjs --workspace <workspace> --get /phases/targetEnvironment`.
Choose the applicable case before any account lookup, subscription enumeration, or target update:

1. **Keep the saved target.** The saved target is authoritative unless the user explicitly requests a target change.
   Capacity descriptions such as "the account is Serverless" describe the selected account,
   not an account name. Treat obvious spelling errors in a capacity description the same way.
   Retain the saved account, endpoint, tenant, subscription, resource group, and observed capacity;
   verify the described capacity on that account. Do not ask the user to select it again.
2. **Apply an explicit replacement.** A request such as "use the account named example-account instead"
   identifies a replacement. Resolve that account within the supplied or retained scope, then persist
   the change following [Target Names and Existing Data](#target-names-and-existing-data).
   Do not substitute another account if the requested replacement cannot be resolved.
3. **Clarify genuine ambiguity.** If the request could reasonably identify a different account and
   cannot be resolved as a description of the saved target, ask one concise question first.
   Keep the saved target unchanged while awaiting the answer. Do not search for a guessed account
   name or record an account-not-found blocker before clarification.
4. **Select a missing target.** If no target is saved, use the user's clearly identified target;
   otherwise ask for the target type and selection. Resolve its coordinates and persist it
   before generating artifacts.

Honor the saved `type` even when `verified` is false or the endpoint is missing.
An unverified or partially specified target is not a request to replace it; fill only its missing details.
For `emulator`, resolve only the emulator endpoint; do not enumerate Azure accounts.
If no type is selected, ask for the target type before account discovery. A status-only
summary is not evidence that target configuration is absent.
Do not infer a target change from model recommendations or historical provisioning summaries.

## Target Names and Existing Data

Project and model names are not deployment constraints. The project `name` identifies
the migration, and canonical `model.databaseName` is only the default database name.
Use `phases.targetEnvironment.accountName` and `phases.targetEnvironment.databaseName`
in `project.json` for the approved deployment target. Persist the selected database
name before generating artifacts, even when it equals the model default. Container names,
ordered partition keys, document mappings, and policies inside that database remain
authoritative model requirements.

A different account or database name is a provisioning decision, not a schema change.
Do not rename the project, edit domain/root models or the conversion manifest, or rerun
preflight, discovery, assessment, or schema conversion solely to change deployment names.
Keep their accepted artifacts and freshness unchanged. Generate Bicep, parameters, and
the seed script from the saved target; do not hand-edit generated files to redirect them.

Before mutation, inspect the selected database and every modeled container, including
whether existing data belongs to this migration. If the default database contains
unrelated data or incompatible containers, preserve it and offer a distinct database
name in the selected account, or an approved compatible account. An approved alternate
database keeps the same modeled container names. Do not delete, recreate, rename, copy,
or seed over unrelated resources or data. Reuse an existing database only after confirming
its intended scope, compatible configuration, and sample-key safety. Failed or denied
reads are unresolved, not evidence that a name is available.

Obtain approval for the concrete alternate target and its effects before switching;
current-request approval need not be requested again. Then continue provisioning within
the requested scope and its `allow-provisioning` gate, without asking for upstream renames.
For an explicit account change, update the saved target, set `verified: false`, and resolve
its endpoint, tenant, subscription, resource group, location, capacity, and access. Preserve
coordinates explicitly selected for reuse; clear observations belonging only to the old
account. Do not clear fresh metadata already saved for the new target.
An endpoint-only selection may lack scope or capacity; resolve those facts as needed before
mutation without switching accounts or treating model settings as observed facts.
Never use the old account's endpoint or observations as evidence. For an approved absent new account, an empty endpoint is
appropriate only after the account lookup required by
[Account Creation and Adoption](#account-creation-and-adoption), not to force creation
of an existing account.

After any account or database change, leave provisioning `in-progress`, regenerate its
target-dependent artifacts, and repeat target/resource/sample verification before recording
new provisioning freshness. Prior completion metadata and readback are historical, not
proof for the new target. Reuse validated synthetic sample data when the model is unchanged.
Record the decision and preserved resources in the existing provisioning summary. Only
changes to the document design require revisiting schema conversion; an accepted deployment
capacity difference does not.

## Feasibility Handoff

Before authorized mutations, reconcile the schema-conversion summaries' feasibility
assumptions and clearance conditions with the actual target configuration and selected
provisioning tools. Apply the
[service-constraint reconciliation](../workflow/best-practices-integration.md#reconcile-service-constraints)
procedure, including capacity mode, partition-key configuration, required capabilities,
and applicable throughput minima. For absent resources, check the proposed configuration
before creation and observed settings afterward; do not invent target observations.

### Capacity Compatibility

Record observed account mode in `phases.targetEnvironment.capacityMode` (`serverless`
or `provisioned`) before mutation; never infer it from the model or missing throughput.
For new accounts, record the approved mode and confirm it by readback.

| Model | Selected Azure account | Action |
| --- | --- | --- |
| Serverless | Serverless | Omit provisioned throughput settings. |
| Serverless | Provisioned | Confirm the target autoscale throughput and cost, then use it without changing the model. |
| Provisioned | Provisioned | Use modeled throughput or an approved target maximum, respecting service minima. |
| Provisioned | Serverless | Confirm the loss of modeled provisioned throughput, then omit database and container throughput settings. |

For model/target discrepancies, explain the difference, feasible deployment settings, and
capacity, cost, performance, or feature implications; ask for confirmation, then proceed
with the accepted target configuration. Do not fail provisioning solely because the account
does not match the model's recommendations. Explicit acceptance of the disclosed difference
in the current request is sufficient; do not ask for the same confirmation again.
General provisioning permission alone is not acceptance of an undisclosed discrepancy.
Record the user's decision as a warning in the existing provisioning summary, with the
modeled recommendation, actual target settings, accepted limitations, and any production
follow-up. Keep the canonical model unchanged and verify the effective target configuration.
Successful provisioning does not establish that the model's original performance assumptions hold.

For a serverless model on provisioned Azure, propose approved autoscale throughput on the
selected account. Offer a new serverless account in the same resource group and subscription
only as an alternative, reusing the location where supported; do not switch automatically.
Neither requires a model rewrite or schema-conversion rerun.
Store the approved uniform per-container maximum in `phases.targetEnvironment.maxThroughput`:
a multiple of 1,000 RU/s, at least 1,000, respecting service minima. This is one value
applied to every dedicated container, not an account-wide budget or a per-container map.
For example, an override of 1,000 replaces both a modeled 4,000 maximum and a modeled
40,000 maximum with 1,000 each. This applies to provisioned and serverless models on
provisioned targets, including emulator execution; it does not resize a shared database pool.
Disclose the affected containers, their modeled maxima, the uniform replacement, and ongoing
cost before accepting the override, and review existing or shared throughput before applying changes.
Omit the field to retain individual modeled maxima.

An override belongs to the current canonical model and selected target. Recording
[schema-conversion freshness](./schema-conversion.md#completion) clears it when the canonical
model hash changes or has no recorded baseline; re-recording an unchanged model preserves it.
After model changes, do not copy the old maximum back from a prior checkpoint or summary.
Review the new recommendations and obtain acceptance for any new uniform override during
provisioning. Explicit acceptance of the newly disclosed settings in the current request
remains sufficient. No new approval marker or artifact is required.

Switch targets only after approval; a new account needs a distinct, available name.
Preserve the existing account and resource-group/subscription coordinates, following
[Account Creation and Adoption](#account-creation-and-adoption).

Emulator capacity mismatches in either direction are warnings, not blockers. Record
actual mode when known; otherwise default to provisioned. A provisioned emulator
uses modeled throughput, or 1,000 RU/s autoscale per container for a serverless model
unless a target maximum was selected. A serverless emulator omits throughput settings
even for a provisioned model. Keep the canonical model and Azure Bicep unchanged.
Record the testing-only warning in the summary: no production throughput or serverless
parity is proven, and no Azure switch is authorized. Regenerate artifacts and recheck
capacity requirements when an Azure target is selected later.

Confirmation can accept a design trade-off, not make an unsupported service configuration
valid or make unsafe data operations safe. Block only the affected operation when actual
service constraints, missing access, data-integrity requirements, or unresolved execution
prerequisites prevent it; explain a feasible alternative. Do not turn recommendations or
accepted target differences into additional completion gates. Record evidence and resolutions
in the existing provisioning summary. Reconcile actual document-design changes with owning
domain/merge inputs, not root-only model edits.
Never silently reconfigure adopted accounts or bypass validators to make a plan fit.

This phase still provisions resources and synthetic samples only. Import feasibility
planning does not authorize production-data transfer or temporary bulk-import scaling.
Carry import-specific runtime checks forward; successful sample seeding does not
prove production-import feasibility or clear those checks.

## Shared and Hybrid Throughput

Dedicated autoscale remains the default. For an accepted shared/hybrid model on a provisioned target, use the existing generated Bicep to
provision the database pool and any dedicated containers, followed by the deterministic seed-only Shell script.
Database autoscale comes from root `databaseMaxThroughput`; shared members omit container throughput settings.
Do not change allocation because a selected tool lacks support. For an emulator, provision equivalent database/container
allocation through a supported SDK before seeding. For a confirmed Serverless target, omit both the shared pool and
dedicated throughput settings, preserve the modeled document layout, and record that shared allocation, isolation,
and modeled RU/s are not deployed or verified. This is a target-capacity adaptation, not a model rewrite.

For provisioned targets, before applying changes, inspect account capacity, database throughput, current shared members, each modeled container's
allocation and ordered keys, service-reported throughput minima, and pending scale operations. Distinguish absent resources
from denied or failed reads. Include existing and planned shared members in the 25-container limit. If unmodeled shared
containers consume the pool, stop for a scoped design decision; do not resize their pool using only migration-subset demand.
Unmodeled dedicated containers and an unrelated existing pool remain outside managed scope and must be preserved.

Shared-to-dedicated and dedicated-to-shared container transitions require data movement to a different container.
Never delete, recreate, rename, or copy data automatically. A database created without throughput cannot acquire a pool
through an implicit adoption step, and manual-to-autoscale conversion requires a separately supported operation.
Reject these incompatibilities before applying the template. Review the incremental deployment preview and stop on
account changes or effects outside the authorized scope. Wait for observed provisioning/scale convergence before seeding;
a pending offer replacement is not success. Keep partial failures incomplete without destructive rollback.

All provisioning verification uses `verification.version: 1` in the existing manifest. Explicit container allocation
on provisioned targets requires allocation-aware observations. For shared/hybrid models on those targets, record observed
`phases.targetEnvironment.capacityMode: "provisioned"` and the following readback, never values copied from expectations:

- `databaseThroughput: { mode: "autoscale", maxThroughput, isReplacePending: false }`, matching the accepted pool maximum.
- Each shared container: `capacityMode: "provisioned"`, `throughputMode: "shared"`, `dedicatedThroughputPresent: false`.
   Omit its `maxThroughput`, `scalingMode`, and `isReplacePending`; scaling belongs to the database.
- Each dedicated container when the model explicitly declares allocation: `throughputMode: "dedicated"`, `dedicatedThroughputPresent: true`,
   `scalingMode: "autoscale"`, `isReplacePending: false`, and the effective container `maxThroughput`.

Retain the existing target/model hash, ordered partition keys, policy comparisons, sample point reads, and empty failure
requirements. Missing observations or allocation drift fail independently of numeric throughput drift. A failed or
empty offer read is not proof of shared allocation. These allocation fields also apply to explicitly allocated
dedicated-only models. Models with omitted allocation remain dedicated and use their container capacity observations;
Serverless targets omit database-throughput and provisioned-allocation fields, even when the model recommends them.
Required evidence follows the model and effective target configuration, not a separate format version.
These validators check recorded evidence, not whether a remote read actually occurred. No new project checkpoint fields
or provisioning framework are introduced.

## Account Creation and Adoption

The existing version 1 target fields determine artifact generation. Only
`targetEnvironment.type: "provision"` without an endpoint generates an account
creation declaration. An `azure` target or a `provision` target with an endpoint
uses a name-only Bicep `existing` account reference. Missing target intent and
emulator targets also default to an existing reference; emulator execution uses
the seed script, not an Azure deployment. Do not clear an endpoint to force creation.

The adoption template manages only the selected database and modeled containers. It does not emit account
properties, a location parameter, or automatic account-wide role assignments.
Preserve authentication, regions, failover, zone redundancy, consistency, capabilities,
networking, backup settings, and existing access grants. Check the observed capacity
mode against [Capacity Compatibility](#capacity-compatibility) and verify required
capabilities before applying child resources. Offer a compatible account in the same
resource group if needed; resolve missing access below without changing account settings.

Before any new-account deployment, read the exact target account in the selected
subscription and resource group. An authorization or lookup failure is not evidence
of absence. If the account already exists, confirm that it is the intended target,
persist its endpoint, and regenerate adoption-only artifacts. If it is absent,
review the proposed new-account settings and required role assignments with the user
before creation. Preview the
deployment in incremental mode and stop if it would modify an existing account or
unrelated resources. Never use complete-mode deployment for these artifacts.

After successful creation, persist the endpoint before generating final resource/data
artifacts or retrying. Preserve `type: "provision"` when it records migration ownership;
the endpoint makes subsequent generation adoption-only. Regenerate and validate the
final artifacts and freshness after this transition; old creation artifacts must not
pass completion checks against an adopted target.

`allow-provisioning` is not authorization to reconfigure an adopted account. Any
change beyond the required migration grants below requires a separate explicit decision in
the current invocation, with observed settings, proposed diff, impact, and approval
recorded in the existing provisioning summary. Do not add such changes to the
deterministic adoption template or claim that its validator proves preservation of
live settings. The host must inspect the deployment preview and resulting account.

With `allow-provisioning: true`, establish required access for new and existing Azure
accounts before testing connectivity. Identify the migration principal; reuse sufficient
grants or attempt the minimum missing management-plane and Cosmos DB data-plane roles
using the signed-in user's authority. Use Cosmos DB Built-in Data Contributor for migration
reads/writes at the narrowest scope supporting the workflow. Include new-account grants
in the initial approval; perform existing-account grants separately from the adoption template.
Respect host consent controls and retry connectivity with bounded backoff for RBAC propagation.
If a grant is denied or access still fails, block the step and report the principal, role,
scope, Azure error code, and required administrator action. Never bypass denial with broader
privileges or account keys. Record the outcome in the summary. Emulator targets need no Azure RBAC.

## Artifact Generation

Follow the identity contract in [validation-evidence.md](../contracts/validation-evidence.md).
Preserve and validate `identityMapping` in `phases/3-schema-conversion/manifest.json`;
generation, sample validation, and target verification must use the same mapping. Read the domain
summaries for embedding and relationship context that the canonical model omits.

1. Generate `main.bicep` from the canonical model.
2. Generate or refine `main.bicepparam` without silently overwriting user edits.
3. Generate `sample-data.json` from model attributes, identity templates,
   partition keys, and relationships using the Sample Data Contract below.
4. Validate sample data before insertion: container and document-type coverage,
   embedded-only handling, field names and types, IDs, partition-key values,
   uniqueness, references, nesting depth, and item size.
5. Generate an idempotent `seed-data.csh` script.
6. Compare approved settings with generated Bicep. If the generator cannot express
   a required setting, record what is missing and how it will be applied and verified.
   Do not patch generated artifacts or mark provisioning complete with the requirement unmet.
   Before deployment, compare each existing container's observed TTL setting with the model. If a populated
   container would change, use the [peer guidance on TTL rollout](../workflow/best-practices-integration.md)
   to identify which items would expire under the proposed policy, including those with existing overrides.
   Record the impact and **obtain separate approval before applying the TTL change**.
   In TTL-enabled containers, seed items may set a root `ttl` only when their entity models that override;
   omit it for items that should inherit the default.

Generate only synthetic sample data. Preserve modeled fields, including credential-named
fields such as `password` or `token`, and populate sensitive fields with clearly fake,
nonfunctional values. Never copy real credentials from configuration, environment
variables, secret stores, or production records into sample data. Keep deployment
authentication separate from sample documents and supply it through the host's normal
runtime credential mechanisms. Sample validation checks structure and model alignment;
it does not prove that values are synthetic or free of secrets.

Artifact generation does not require cloud-mutation authorization.

Generate all deterministic deployment artifacts together:

```bash
node <skill-root>/scripts/generate-provisioning-artifacts.mjs \
   --model <workspace>/.cosmosdb-migration/phases/3-schema-conversion/model.json \
   --sample-data <workspace>/.cosmosdb-migration/phases/4-provisioning/sample-data.json \
   --project <workspace>/.cosmosdb-migration/project.json \
   --output <workspace>/.cosmosdb-migration/phases/4-provisioning
```

The command refuses to overwrite a divergent artifact unless `--force` is supplied.
Use `--check` to verify byte-stable parity without writing. During an explicit or
autonomous regeneration, show or record the existing diff, then use `--force` for
phase-owned generated artifacts without requesting another confirmation; the
regeneration instruction is the authorization to replace those artifacts. Outside a
regeneration, never pass `--force` without showing the diff and obtaining confirmation.
This does not authorize cloud mutations or replacement of user-managed files.

The generator already validates the model and sample data before writing the seed
script. Do not repeat that validation immediately after successful generation on
unchanged inputs. To diagnose a sample failure, or recheck changed samples, model,
identity mappings, or source evidence before applying mutations, run:

```bash
node <skill-root>/scripts/validate-sample-data.mjs \
   --workspace <workspace> \
   --model <workspace>/.cosmosdb-migration/phases/3-schema-conversion/model.json \
   <workspace>/.cosmosdb-migration/phases/4-provisioning/sample-data.json
```

The validator enforces facts represented by the canonical model and the generated
version-2 partition-key baseline: resolved IDs are limited to 1,023 UTF-8 bytes, and
each string partition-key component is limited to 2,048 UTF-8 bytes. Limits use value
bytes, not character counts or JSON escaping.
Oversized values block artifact generation without truncation or identity changes.
These sample checks do not establish that every source row or future write fits, nor
do they establish the limits of existing containers.

For modeled relationships, the validator resolves the typed source relationship (or exact legacy foreign key)
from the authoritative inventory. It checks ordered composite-key/reference targets,
embedded placement at `targetProperty`, embedded field shapes, and parent-child key
consistency. Relationships absent from the canonical model and account capabilities
remain explicit evidence checks; do not report them as structurally validated.

### Preview and Deploy Compiled Inputs

For Azure resource deployment, compile the generated `main.bicep` and resolve
`main.bicepparam` with a supported Bicep compiler. Capture complete machine-readable
template and parameter outputs in temporary files, not terminal excerpts or summaries.
Check compiler success before using either output.

Use the same compiled template and resolved parameter values for incremental what-if
and deployment. Pass file inputs when the deployment tool supports them. For an API or
tool that accepts JSON objects, populate its template and parameters programmatically
from the parsed compiler outputs. Only the transport envelope, such as deployment name,
subscription, resource group, and incremental mode, is assembled separately.

Do not hand-author, transcribe, simplify, or reconstruct the compiled ARM template in
tool arguments. Preserve compiler-generated `dependsOn`, expressions, resource types,
API versions, and parameter bindings. A Bicep `parent` relationship must reach ARM as
the compiler emits it; copying resource properties alone loses dependency ordering.
Switching authentication or transport must not change the compiled deployment payload.
If the available authenticated transport cannot submit those outputs unchanged, report
that execution limitation rather than replacing them with agent-authored JSON.

If a target, source artifact, or resolved parameter value changes after preview,
regenerate as needed, recompile, and repeat what-if before deployment. An idempotent
retry uses the same compiled inputs unless such a change requires a new preview.
Compilation outputs are temporary execution inputs, not new required phase artifacts
or manifest fields. Record the deployment outcome and any retry in the existing summary.

## Sample Data Contract

- Generate 3-5 distinct sample documents per standalone entity type in every
   modeled container, not 3-5 per container in total. Include every standalone
   `docType`; never duplicate item keys just to meet the count.
- Include every required mapped attribute. Use exact canonical field names, JSON types, and the modeled
   entity `docType` value. Use varied, plausible synthetic values, including
   representative dates, amounts, and relationship cardinalities. Distribute
   unrelated aggregates across realistic partition-key values while keeping
   documents belonging to one transactional aggregate in the same full key tuple.
- Follow the [target attribute type contract](./schema-conversion.md#target-attribute-types)
   for standalone and embedded fields. Unsupported target labels fail model validation;
   sample values are never coerced. Only `optional:true` permits omission. A present null must match `type:"null"`
   or be allowed by `nullable:true`. For example, an optional, non-nullable string may be absent but not null;
   a required, nullable string must be present. Identity inputs remain required and non-null. For partition keys,
   preserve permitted missing and null as distinct components of the ordered routing tuple; never substitute one for the other.
   Keep exact digits in a string representation of a precise decimal or large integer.
   JSON-encoded values are not placeholders merely because they contain braces;
   reject actual placeholders within their decoded values without changing the stored strings.
   Inspect JSON strings and arrays even when escape sequences hide placeholder text in their stored representation.
   Only JSON-looking object, array, or quoted-string values are decoded; ordinary text is checked directly.
   Check stored object/array nesting against the 128-level limit before serialization.
   Reject items exceeding 2 MiB of UTF-8 JSON before decoding embedded JSON or validating relationships.
- Resolve each `id` from its typed `identity` or legacy `idTemplate` and the selected identity mapping.
   Preserve the corresponding source-key values in their separate mapped fields unless
   `identity.sourceKey` is `"rename"`; then preserve the value in `id` without recreating the original source-key property.
   For `{uuid}` fallback entities, generate a valid UUID once and persist it directly
   as the synthetic document's `id` in `sample-data.json`; validation and seeding reuse
   that value. Generate a replacement only during explicit sample-data regeneration.
   Native UUID and encoded composite identities follow the shared identity contract.
- For `strategy: "embed"`, place child data at the documented parent property or
   array, using the child's mapped fields. Entities with `isEmbeddedOnly: true`
   appear only inside parent documents and have no standalone sample quota. Show
   bounded, representative child collections rather than creating independent
   child items to satisfy coverage.
- For FK-backed `strategy: "reference"` relationships, keep the source-key value
   in the mapped foreign-key field, not the target's derived Cosmos `id`. For
   example, an order's `customerId: 101` matches a customer with `customerId: 101`
   and `id: "customer-101"`. Resolve the actual source FK and referenced key from
   the authoritative inventory, attribute mappings, and summaries; target field names
   need not be identical. Match every component and JSON type of composite keys.
- When the accepted model separately defines document-ID reference fields,
   populate them with the target's resolved `id` and supply the routing values
   required by the documented lookup. Do not invent extra fields or overwrite
   preserved source keys. A point read needs both the target `id` and complete
   partition key; natural-key matching is application-side reference resolution,
   not a cross-document or cross-container SQL JOIN.

Create sample identities before linking references so cycles can be resolved.
Every required reference must resolve to a sample of the intended target entity
with matching source-key values and the documented partition scope. Do not infer
targets from similarly named fields alone. If a target is outside the selected
migration scope or its mapping is ambiguous, record and resolve that dependency
before claiming referential consistency.

Before insertion, count documents by standalone `docType`, inspect embedded
placement, and check reference targets across the complete sample set. Record
counts, checks, and unresolved issues in the existing provisioning summary.
The structural validator checks modeled relationship consistency and standalone-type
presence, but not the 3-5 generation quota, representative cardinality, or relationships
that the canonical model does not describe. Its successful exit does not replace these
generation and evidence checks.

## Seed Script Shell Contract

Minimum required version: [Cosmos DB Shell](https://github.com/Azure/CosmosDBShell)
`1.1.250-preview` or newer. Check the actual executable with `cosmosdbshell -c version`
and compare using semantic version precedence, not string ordering. A stable release
with the same numeric version is newer than its preview; build metadata does not
affect precedence. Keep any installed version at or above the minimum unchanged,
even when another release is available. Update only if the installed version is lower
than `1.1.250-preview`; never downgrade or reinstall merely to match the minimum.
If the version cannot be determined, report that uncertainty instead of assuming it
is outdated. The minimum version does not replace capability validation: require
structured JSON command help,
`create` with `--scale`, `--ru`, and `--index_policy`, `index set`,
`throughput autoscale` with `--yes`, and `mkitem --upsert`, with explicit database and
container options.

If `dotnet` is available on the host, check `dotnet --list-sdks` for a .NET 10 or
newer SDK and inspect `dotnet tool list --global`. The runtime alone is insufficient.
When the Shell is missing, suggest:

```bash
dotnet tool install --global CosmosDBShell --prerelease
```

Only when the installed global tool is below the minimum, suggest:

```bash
dotnet tool update --global CosmosDBShell --prerelease
```

These commands select the latest available version, including previews. Verify the
resolved version meets the minimum before using it; do not accept an older package
just because installation succeeded.

Explain that these commands download packages and change a user-global tool. Obtain
approval under the host's installation and network controls before executing either
command; provisioning authorization does not imply permission to install tools.
If no version meeting the minimum is available from configured feeds, follow the Shell's
[installation instructions](https://github.com/Azure/CosmosDBShell/blob/main/README.md)
and use an approved package source via `--add-source`, retaining the minimum-version requirement.
Do not assume a sibling source checkout or locally built packages exist. If `dotnet`
or a suitable SDK is unavailable, suggest the documented Shell installation options
or approved SDK setup instead of attempting tool installation. Never request feed
credentials through chat.

After an approved installation or update, verify `cosmosdbshell -c version` and use
the actual executable on the host's PATH. Before running the seed script, require
this read-only check to exit 0:

```bash
node <skill-root>/scripts/generate-provisioning-artifacts.mjs \
   --check-shell <cosmosdbshell-executable>
```

The check executes only local `help` commands. It does not connect, inspect credentials,
install software, or mutate resources. Missing capabilities or invalid command help
block script execution; report the diagnostic and request a compatible executable.
For a seed-only script, add `--seed-only` to check only its connect, file-read, and upsert commands; unsupported resource
creation or throughput commands do not block this route. Continue verifying the Shell version and documented loop/pipe
syntax. Capability help is not proof that a script ran or that allocation was deployed correctly.
For a version at or above the minimum, investigate the capability failure rather than
automatically updating it. Never remove `--upsert` or substitute create-only writes to make
an old installation work. Artifact generation itself still requires only Node.js.

The script uses `connect $1`, not a quoted literal `$1`, and reads sample data from `$2`.
For Azure, resolve and persist `subscriptionId` and `resourceGroup`, then regenerate
so the connection includes `--subscription` and `--resource-group`. Use Entra authentication
and confirm `connect` reports the intended `armAccountId` before resource operations.
Missing ARM context or denied ARM access blocks execution; do not silently fall back
to data-plane throughput calls. Emulator connections omit these options.
Arguments are Cosmos Shell syntax, not POSIX shell syntax; single quotes inside literal
index-policy JSON are doubled. Follow the Shell's
[scripting documentation](https://github.com/Azure/CosmosDBShell/blob/main/docs/programming.md).
Do not embed credentials in artifacts or copy secrets into chat.

Azure seed scripts are always data-only: connect, load fixtures, and run scoped
`mkitem --upsert`. Deploy and verify `main.bicep` first; it owns database/container
creation, indexing, and throughput. Do not replay `create`, `index set`, or
`throughput` commands against Bicep-created resources. Unspecified targets also
produce data-only scripts; select and verify a target before execution.

Only emulator scripts without shared throughput, container-level full-text, or unique-key policies
include resource operations; `defaultTtl` must also be absent. They reuse configured names,
apply `index set` after create-if-missing, and use `--scale=auto --ru=<maxThroughput>` plus
`throughput autoscale` for provisioned capacity. Review changes and immutable settings
first. On a mismatch, resolve the target using
[Target Names and Existing Data](#target-names-and-existing-data);
never delete/recreate containers, silently rename them, or run an emulator resource script against Azure.

Check every modeled container name and its immutable settings before the first
mutation, not incrementally during execution. Treat failed lookups as unresolved,
not evidence of absence.

Emulator models containing `fullTextPolicy`, `uniqueKeyPolicy`, or `defaultTtl` also use seed-only
scripts. Provision and verify resources separately before executing the unchanged seed script.
This generator restriction is not a Shell capability limit. Prefer available Shell tooling;
consult its documentation and use a supported SDK only for unmet configuration or evidence requirements.
For unique keys, compare every existing container's policy before mutation. Policies
are creation-only; a mismatch can be avoided with an approved fresh database using the
modeled container names. Replacing an existing container instead requires a separate
approved new-container and data-migration plan, never an in-place update or automatic
deletion/recreation. Check full-text
support, including any language/array-path preview features,
using the current [full-text documentation](https://learn.microsoft.com/en-us/azure/cosmos-db/gen-ai/full-text-search).
If no supported provisioning route exists (including on an emulator), stop; do not
strip the policy, assume emulator support, or enable account features implicitly.

The `--yes` throughput option only avoids a repeated Shell prompt; it does not grant
invocation-level provisioning authorization. A nonzero script exit, failed item result,
or verification mismatch leaves provisioning `in-progress`. Preserve successful work
and rerun against the same names and item keys after resolving the failure. Require
the verification report and point reads even when the script exits 0.

If a target-specific workaround is needed, record the exact credential-free
execution adjustment and verification in the existing summary. Distinguish verified
final state from successful replay of the unchanged generated script.

The portable generator tests cover data-only Azure seeding, emulator configuration updates, upsert flags,
quoting, and stale-artifact rejection. To exercise the real Shell parser and option
binder without a connection, set `MIGRATION_COSMOS_SHELL_EXECUTABLE` to a compatible
binary and run `node --test <skill-root>/tests/generate-provisioning-artifacts.test.mjs`.
The enabled test must fail, not skip, when capabilities or syntax differ. It parses the
generated Azure and emulator scripts in unexecuted branches and checks that sample
writes and emulator resource commands reach the disconnected-state guard rather than argument errors. This proves
command compatibility, not live mutation, configuration convergence, or write success;
safe-target provisioning tests and observed verification remain separate requirements.

## Authorization Gate

When `allow-provisioning` is not explicitly true:

- Do not create accounts, databases, containers, roles, or items.
- Leave provisioning incomplete.
- Report generated artifact paths and the exact authorized resume action.

Do not infer authorization from `targetEnvironment`, `verified`, a prior session,
or the existence of deployment files.

## Scoped Provisioning Operations

When `provisioning-step` is supplied, execute only the requested operation:

- `target-account`: create the configured account only when it is absent; otherwise
   adopt it without changing its settings. Persist its endpoint, establish required access, verify the connection,
   and stop. Do not create migration containers or insert sample data. The full
   generated template includes child resources and cannot be applied for this step.
- `resources-and-data`: revalidate the canonical model, generate and validate all
   provisioning artifacts against an existing account endpoint, create or update
   the database and containers, insert sample data, verify the results, and stop.
   If the account is absent, stop and request the separate `target-account` step.

Both focused steps require `allow-provisioning: true`. A successful
`target-account` step does not mark the phase complete. After either step, run the
normal provisioning completion check and mark complete only when the full phase
contract passes.

## Authorized Provisioning

1. Display or record target subscription/account, resource group, region,
   database, containers, throughput mode, and data effects before mutation.
2. Establish required access, then verify credentials and connection using the host's normal consent controls.
3. Use idempotent create/update operations and item upserts.
   For Azure deployments, follow [Preview and Deploy Compiled Inputs](#preview-and-deploy-compiled-inputs).
4. Respect retry-after responses and do not rely on burst capacity for sustained
   work.
5. Verify account capabilities, database, partition keys, index policies,
   throughput, container count, and sample item results.
   For Azure accounts, collect [Account Preservation Evidence](#account-preservation-evidence).
6. Record warnings for partial sample insertion; do not claim complete success.

Set provisioning status to `complete` only after resource verification. Persist
the actual account in `phases.targetEnvironment.accountName` for Azure targets and the
selected database in `phases.targetEnvironment.databaseName`. Record the verified database
name in `phases.provisioning.databaseName`, with created containers, sample-data status,
and `completedAt` in the existing version 1 fields. The selected and verified database
names must agree; neither needs to equal the project or modeled name.

Record `verification` in the provisioning `manifest.json` after observing
the target. After generated deployment inputs and the summary are final, record
`project.json#freshness.provisioning` through the freshness helper, then validate the
verification manifest. The validator reads its `verification` object, not the Markdown
summary. Do not write a separate verification file:

```bash
node <skill-root>/scripts/validate-provisioning-verification.mjs \
   --model <workspace>/.cosmosdb-migration/phases/3-schema-conversion/model.json \
   --sample-data <workspace>/.cosmosdb-migration/phases/4-provisioning/sample-data.json \
   --project <workspace>/.cosmosdb-migration/project.json \
   <workspace>/.cosmosdb-migration/phases/4-provisioning/manifest.json
```

Set `modelSha256` to SHA-256 of unchanged canonical `model.json`. Record the observed
database name in `verification.databaseName`, matching the saved target database
(or the model default when no override is saved), and the actual account/endpoint in
`verification.target`. Readback from a previous target must not pass verification.
Record every observed
container's ordered partition keys, indexing policy, full-text and unique-key policies when present,
capacity settings, and one point-read result for every expected sample key, including
the returned document content. Keep failures structured as
`operation`, `resource`, and `code`; completion requires an empty failure list.
Record `fullTextPolicy` beside `indexingPolicy` in each container observation, with
effective per-path languages and paths sorted by name, matching canonical ordering.
Record observed `uniqueKeyPolicy` beside those policies. Constraint/path order is
ignored during comparison, but path case and constraint membership must match.
An absent policy and the service default `{ "uniqueKeys": [] }` both mean no constraints.
Read the settings from the target, never copy expected configuration as evidence.
Record the observed container `defaultTtl` in seconds (`-1` enables item-only expiry).
An absent or null readback means TTL is off; it does not match `-1`.

Record each container's observed `capacityMode` and, for dedicated provisioned capacity, its
autoscale `maxThroughput`. Models with explicit allocation on provisioned targets use the allocation observations described above.
Match effective target settings, including selected Azure
maxima or emulator overrides, without changing the canonical model hash. Missing or
mismatched observations fail verification; never substitute expected capacity for readback.

Record observed `indexingMode` and `automatic` values even when the model omits them.
For comparison only, omitted model values mean `consistent` and `true`, matching
generated Bicep. Explicit model values, including `none` and `false`, remain binding.
Verification does not fill missing observations or change canonical model bytes or hashes.

Preserve indexing-policy readback as returned. The verifier accounts for known equivalent
service representations on both Azure and the emulator; do not normalize evidence manually.

### Account Preservation Evidence

For an existing Azure account, retain the actual pre-deployment account observation.
After deployment reaches terminal success, including any retries, make a fresh service
read of the same account in the selected subscription and resource group. Compare relevant
account settings, including capacity/capabilities, authentication, regions and failover,
zone redundancy, consistency, networking, and backup configuration. Compare configuration,
not volatile response metadata such as etags, timestamps, or provisioning status.
Claims about preserved access grants require their own before-and-after reads; an account
resource response alone does not establish that role assignments are unchanged.

Record the account identity, observation times, and comparison outcome in the existing
provisioning summary. If the manifest includes `preMutationInspection` or
`postMutationInspection`, populate each account observation from its respective service
response. Never copy a pre-deployment snapshot, checkpoint value, template property, or
hardcoded setting into a post-deployment observation. A successful child-resource deployment
or point-read verifier does not independently prove account preservation.

If the post-deployment read is unavailable or the pre-deployment baseline is missing,
report account preservation as unverified, with the reason, in the existing summary.
Omit unavailable observations rather than filling them with earlier or expected values;
do not claim the account is unchanged. Keep successful container and item verification
results, but do not use this warning to waive their required evidence or required target
identity and capacity checks. Unexpected configuration changes must be disclosed and
require authorization before corrective mutations; do not silently restore the account.

For a newly created account, compare fresh readback with the approved creation settings,
not with an invented pre-existing account. This check uses existing evidence and summary
locations; do not add a new required artifact, checkpoint field, or verification version.

### Readback Evidence

Record `target.endpoint` as the account service endpoint used to construct the client
that performed the reads, not a regional routing URL or an endpoint copied from expected
evidence. Resolve and persist `targetEnvironment.endpoint` before verification, including
the configured emulator endpoint. This binds endpoint-only selections as well as named
accounts; record `accountName` too when it is configured.

Endpoint comparison normalizes DNS casing, trailing slashes, and default ports.
Different hosts, nondefault ports, or protocols identify different targets. Azure
endpoints must use HTTPS; HTTP is also supported for configured emulator endpoints.
Do not include credentials, paths, query parameters, fragments, connection strings,
authorization headers, access keys, or tokens in endpoint evidence.

Each `sampleItems` entry requires `containerName`, `id`, ordered `partitionKeyValues`,
`found: true`, and `document`: the actual JSON object returned by the point read.
Never substitute expected samples or upsert request bodies for read responses.
Missing, duplicate, extra, or wrong-key observations prevent completion.

In `partitionKeyValues`, preserve JSON scalar types and null; encode each missing/undefined
component as `{"state":"missing"}`, not null or a string. Include every hierarchical level
in order. This is a manifest marker only: use the SDK's null/undefined partition-key
representation for actual point reads, and omit missing properties from stored JSON.
Never serialize JavaScript undefined array entries directly, which would turn them into null.

Document comparison ignores object-property order and only the top-level service
properties `_rid`, `_self`, `_etag`, `_attachments`, `_ts`, and `_lsn`. Array order,
JSON value types, nulls, all application fields, and nested properties remain binding,
including nested properties whose names match service metadata. Missing, changed, or
extra application content fails verification. Record only the synthetic samples;
do not copy unrelated production documents or secrets into the manifest or telemetry.

The host performs actual resource and point reads under its normal consent and
authentication controls. The validator checks recorded evidence, not live resources,
and cannot attest that observations were honestly collected. If readback finds drift,
report it and obtain authorization before corrective mutations.

Artifact-only execution without `allow-provisioning` intentionally remains
incomplete even when all generated files exist. A complete provisioning flag with
any missing required artifact is stale and requires regeneration or repair.
