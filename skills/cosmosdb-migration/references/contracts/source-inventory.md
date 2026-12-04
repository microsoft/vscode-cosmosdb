# Source inventory contract, version 2

The destination is **Azure Cosmos DB for NoSQL**, independently of the source engine.
The portable validator checks evidence consistency and executes bounded mapping examples; it
does not extract from live engines, prove deployed completeness, or validate arbitrary application behavior.
No engine registry, connector, plugin, executable hook, or SQL intermediate is required.
For target lineage and executable examples during conversion, see [target mapping](./target-mapping.md).

## Storage, authority, and compatibility

Keep project `version: 1`, `.cosmosdb-migration`, `schemaInventory`, existing manifests,
and `schema-ddl/` storage. `inspect-migration-state.mjs --inputs source-evidence` enumerates
the entire source selection, including non-SQL files. Existing `schema-ddl` and `schema-evidence`
views remain available. Explicit `files: []` means no selected files; omitted `files` remains
dynamic. Exclusions, workspace boundaries, realpath checks, and managed-output exclusions still apply.

Store `sourceInventory` below in `phases/1-discovery/preflight-manifest.json`, not a new ledger.
The outer manifest remains version 1. Its `sourceSha256` uses
`sourceFilesHash(inventory.source.engine, inventory.files)`: exact selected bytes, not semantic assurance.
Every selected file needs a disposition, current hash, and acquisition provenance. Selection exclusions
are not selected files. Conflicting/unusable selected evidence also needs an unresolved obligation.
Never silently downgrade supplied declarations to inferred evidence or exclude inconvenient facts.

Existing inventory version 1 is read through the **same pipeline**: validate its original parser choice,
selection, original source hash, table identities, columns, PKs and exact ordered FK endpoints first.
Only then attach normalized dataset/field views in memory, retaining original tables, unknown properties,
parser/source provenance, case, quotes, and order. Stable legacy IDs are SHA-256 of the native ordered
identity (`dataset-…`) and of `[datasetID,columnName]` (`field-…`).
Legacy model mappings are resolved exactly, never reinterpreted as new IDs. No read modifies project
state, artifact bytes, selections, or hashes. `normalizeDomains` converts validated legacy ownership to
IDs for shared validation without rewriting persisted metadata.

`phases.discovery.applicationAnalysis.codebaseAvailable: false` explicitly records schema-only scope.
In that scope application type/language/access metadata and an SDK report are not analytical prerequisites,
and application mapping does not filter assessed datasets out of conversion. Existing code-migration execution
records remain historical, but new code-migration planning/execution requires an available codebase and renewed
application discovery. Omitting the flag preserves legacy application-migration behavior.

New semantic analysis writes version 2. That is a real contract change: repeat applicable source,
discovery, assessment, and conversion review, then record freshness. Do not copy hashes onto historical
reports to imply review. Version-2 preflight freshness includes a source-contract version input; output
hashes and inherited phase dependencies invalidate changed inventory/selection/evidence. Code-migration
execution history remains historical. Its accepted-model handoff still validates artifacts and SDK
compatibility without requiring old application files to remain unchanged. This exception applies only
to selected v2 files already accepted as `kind:"code"` and to application files outside the selected
source-evidence set. Selected metadata, samples, DDL, and documentation must still exist with their
accepted bytes; additions/removals from a dynamic evidence selection also require review. The accepted
inventory hash binds the original kinds, so relabeling evidence as code cannot bypass this check.
V1 selected DDL and untyped supplementary evidence remain live-checked; do not infer a code exemption
from an extension or from an inferred DDL's supporting `sourcePaths`. Unselected supporting application
code may still change or disappear. Recorded analytical output
hashes and non-source analytical dependencies must still match; a changed conversion mapping/decision
cannot silently become the accepted handoff merely because the canonical model still parses.

## Exact inventory shape

All arrays below are required, even when empty, unless marked optional. IDs and native names are
non-empty strings, unique within their documented scope. Dataset IDs remain stable across native dataset renames
and reordering. New field IDs are derived from source paths; source-path changes require renewed dependent mappings.
Engine/version are evidence, not feature switches. `errors` is an empty array at readiness.
The example uses a fictional document-oriented database engine.

```json
{
  "version": 2,
  "source": {
    "engine": "ExampleDocumentStore",
    "version": null,
    "namespaces": ["sales"],
    "capabilities": []
  },
  "files": [{
    "path": "evidence/orders.json",
    "sha256": "<exact-byte-sha256>",
    "kind": "sample",
    "disposition": "used",
    "rationale": "Bounded collection sample, not a complete schema.",
    "provenance": { "method": "user-supplied export", "scope": "orders, first 100 documents" }
  }],
  "datasets": [{
    "id": "orders",
    "name": "sales.orders",
    "kind": "document",
    "evidence": ["evidence/orders.json"],
    "coverage": {
      "basis": "observed",
      "scope": "orders collection, selected export only",
      "complete": false,
      "sampling": { "method": "first 100", "size": 100, "limitations": "No guarantee of rare variants or uniqueness." }
    },
    "fields": [{
      "id": "$._id",
      "path": [{ "kind": "property", "name": "_id" }],
      "nativeTypes": ["ObjectId"],
      "presence": "required",
      "nullable": false,
      "evidence": ["evidence/orders.json"]
    }],
    "identities": [{
      "id": "native-id",
      "kind": "native",
      "fields": ["$._id"],
      "scope": "collection",
      "evidence": ["evidence/orders.json"]
    }]
  }],
  "relationships": [],
  "semantics": [],
  "errors": []
}
```

- `source.capabilities[]`: `{name,evidence}`; `source.version` is a string or `null`.
- `files[].kind`: `ddl | metadata | code | sample | documentation`. A selected `.sql`/`.ddl`
  cannot be relabeled. `disposition`: `used | conflicting | unusable | excluded`; every disposition
  has substantive rationale. Exclusion changing scope requires user approval in the phase summary.
- `evidence` arrays contain selected, used, workspace-relative file paths. They are non-empty.
- `datasets[].kind`: `relational | document | other`. `coverage.basis`:
  `declared | observed | code | inferred`. Only declared coverage may say `complete:true`, and only
  within its stated scope. Non-observed coverage records `sampling:null`. Sample size is non-negative;
  observation scope, method, and limitations are mandatory. Never infer absence, uniqueness, or
  database constraints from sampled/code coverage.
- `fields[].id` is unique within its dataset. Paths are ordered arrays of 1–128 segments.
  `{kind:"property",name:"a.b"}` means a literal property; `[{kind:"property",name:"a"},
  {kind:"property",name:"b"}]` means nesting. `{kind:"array"}` traverses every element, preserves order
  and array dimensions, and is distinct from a property named `"[]"`. Repeated traversal supports nested arrays.
  Field paths are unique. Native types are non-empty string arrays (include `"unknown"` explicitly);
  multiple entries describe heterogeneous variants, never an inferred universal type.
  `presence`: `required | optional | unknown`; `nullable`: `true | false | null` (unknown).
- `identities[]`: `{id,kind,fields,scope,evidence}`, where kind is `primary | unique | native | routing`.
  Ordered non-empty field IDs cannot repeat. Scope must explain native uniqueness/routing, not claim
  sample-derived uniqueness. No identity is permitted when genuinely unknown; explain the obligation.
- `relationships[]`: `{id,kind,from:{dataset,fields},to:{dataset,fields},evidence}`.
  Kind is `foreign-key | containment | reference | association`. Non-containment endpoints need
  equal-length, non-empty ordered field IDs. Containment can use empty field arrays, but then only
  embedding is supported by sample validation. `constraintName` optionally identifies the exact native FK.
  Containment modeled as standalone references requires non-empty, equal-length endpoint keys and matching samples.
  Application references/associations are not foreign keys.
- `semantics[]`: `{id,kind,datasets,description,required,status,evidence}`. Kind is
  `atomicity | concurrency | ordering | expiration | deletion | uniqueness | native`;
  status is `known | unresolved`; required is boolean. IDs are inventory-wide.
  For required expiration to be preserved, record `expirationBasis:"fixed"` (absolute
  deadline) or `"sliding"` (source writes reset the window), grounded in source evidence.
  Unknown native behavior stays an explicit obligation, not an empty constraints list.

### Readable field identifiers

For new version-2 inventory fields, use `sourceFieldId(path)` from
[`source-contract.mjs`](../../scripts/source-contract.mjs). Construct the typed path once, then use its generated
identifier throughout inventory identities/relationships, target lineage, conversion inputs, and subtree conversions.
The dataset remains a separate reference; do not repeat it in each field ID.

| Typed source location | Canonical field ID |
| --- | --- |
| Root `_id` | `$._id` |
| Nested `eventHeader` then `eventTimestamp` | `$.eventHeader.eventTimestamp` |
| Literal root property `a.b` | `$["a.b"]` |
| Nested `a` then `b` | `$.a.b` |
| Whole `barcodes` array | `$.barcodes` |
| Each element of `barcodes` | `$.barcodes[*]` |
| Each item's `sku` | `$.items[*].sku` |
| Literal `*` property under `items` | `$.items["*"]` |
| Empty property name | `$[""]` |

The generator starts with `$`, uses `.name` only for `[A-Za-z_][A-Za-z0-9_]*`, JSON-quoted brackets for all other
property names (including Unicode, dots, quotes, and backslashes), and `[*]` only for array traversal.
It preserves case and distinguishes repeated traversal, literal wildcard names, and numeric property names.
This is a bounded labeling convention, **not an executable JSONPath expression**: no evaluator, filters,
recursive descent, or inferred numeric array indexes. Typed `path` segments remain authoritative for traversal;
`source.field` is resolved by exact inventory-ID lookup.

```js
import { sourceFieldId } from '<skill-root>/scripts/source-contract.mjs';

const path = [{ kind: 'property', name: '_id' }];
const field = { id: sourceFieldId(path), path, /* native types, presence, evidence, ... */ };
// Corresponding target lineage: { dataset: 'orders', field: '$._id', type: 'string' }
```

Existing version-2 opaque identifiers and the validated version-1 normalization boundary remain accepted unchanged.
Do not silently regenerate IDs while reading or resuming a project. If an engineer requests relabeling, regenerate
the inventory and every dependent reference together, then renew affected analytical evidence/freshness normally.
A target-property rename does not change the source field ID. Renaming a source property does change its canonical
path-derived ID; do not claim that a path label or path hash tracks native source renames automatically.

### Exact relational details

Every relational dataset additionally requires `relational` with exact legacy
`name`, ordered `identity:[{name,quoted}]`, `columns:[{name,type,...nativeDetails}]`,
ordered `primaryKey`, and `foreignKeys:[{name?,columns,referencedTable,referencedColumns,...nativeDetails}]`.
Inventory `dialect` controls unquoted name folding; native quoted spelling and PK/FK order are retained.
Also record `uniqueConstraints:[{name:string|null,columns}]`, `checks:[{name:string|null,expression}]`,
`defaults:[{column,expression}]`, `indexes:[{name,columns:[{name,direction}],unique,...nativeDetails}]`,
and `behaviors:[{kind,definition,semantic}]`. Directions are `ascending | descending`; semantic
references an inventory obligation. Preserve included columns, filters, actions, nullability,
collation, precision/scale, sequences, procedures, computed expressions, and triggers as native evidence.
For an inferred foreign key, omit an unknown database delete or update action or use JSON `null` or `"UNKNOWN"`;
record ORM behavior such as `ClientSetNull` and its rationale in separate fields, not in the database action field.

Keep a length bound in the native type: for example, record SQL Server `varbinary(max)` as `varbinary(max)`,
not just `varbinary`. If the ORM does not specify a separate `length` or `maxLength`, omit that facet or use
JSON `null`. A concrete facet must agree with the type (for example, `128` for `varchar(128)` or `"max"` for
`varbinary(max)`). Explain why a facet is unknown in the preflight summary, alongside the source reference,
not in a length field. Missing ORM configuration alone does not prove a database bound.

Every native column has exactly one literal-property field with the same type.
The primary identity matches the exact ordered PK. Every native FK has exactly one
`foreign-key` relationship with exact ordered endpoints and constraint name. Dropping relational
details, native columns, or FK components is invalid. No-DDL relational code inventory uses this same
contract, with code/inferred coverage and no parser requirement. For selected SQL/DDL only, retain
the saved parser choice and `parser` evidence from the DDL interpretation contract.

## Source reports

Assessment/discovery/domain/pattern lists use `datasets` stable IDs instead of legacy `tables`.
Cross-domain edges use `fromDataset`/`toDataset`. Report headings are `Source Semantics` and `Datasets`.
Volumetrics uses Namespace/Dataset/Est. Record Count/Avg Record Size; access patterns uses Datasets.
Legacy headers remain readable. Namespace is display context; Dataset contains the stable ID.
