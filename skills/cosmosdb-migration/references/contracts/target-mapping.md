# Target mapping contract

## Target lineage and ownership

The target schema stays version 1; additions are defined in `schemas/cosmos-model.schema.json`.

- Entity: `sourceDataset` stable ID instead of legacy `sourceTable`.
- Attribute source: `{dataset,field,type}`, `{inputs:[{dataset,field}],type}`, or
  `{generated:"uuid"|"constant",type}`. Legacy `{table,column,type}` remains valid only through exact
  resolution. Multi-input order is meaningful; no fake column is needed.
  These IDs are catalog references, never source record values or target document properties. In summaries and
  identity decisions, show the native dataset name and human-readable field path alongside the internal references.
- Attribute `optional` and `nullable` are optional booleans. Missing and null are different.
  Identity inputs remain required/non-null. Partition-key attributes may be optional or nullable
  when supported by source evidence; preserve these distinctions instead of forcing required values.
  Null and missing (undefined) route to distinct logical partitions, including within full hierarchical tuples.
- Standalone entity `identity` is `{kind:"fields",fields:[{dataset,field}],encoding:"typed-hex-v1"|"native-uuid"|"native-string"|"objectid-hex",sourceKey?}`
  or `{kind:"generated-uuid"}`, mutually exclusive with legacy `idTemplate`. Source identity components are preserved
  separately by default. The typed-hex encoding preserves scalar type and component order,
  rejects unsafe integers, never truncates IDs, and retains existing ID byte constraints.
  Its source namespace is the entity's `sourceDataset` or retained legacy `sourceTable`.
  Prefer `native-string` for a single evidenced string key already compatible with Cosmos item IDs and the
  target uniqueness scope. It retains the exact value and rejects empty, forbidden, oversized, or invalid-Unicode
  values rather than sanitizing them. Shared-container collision risks still require an explicit design.
  For a single homogeneous `ObjectId`/`BSON ObjectId` source, `objectid-hex` yields canonical lowercase
  24-character hex from a canonical `$oid` wrapper or its hexadecimal representation. It does not stringify arbitrary
  BSON values. Direct encodings require one known native type; mixed or unknown types need an explicit type-preserving
  mapping. Whole-document checks compare direct IDs with the original source key, not just a transformed target copy.
  `sourceKey` defaults to `preserve`. Use `rename` only if the engineer explicitly approves moving that key to `id`
  without keeping the original property. A passing mapping check is not approval. `rename` is limited to direct encodings
  of a required, non-null root field on a standalone document entity. The original property is removed only after its value
  is assigned to `id`; no separate natural-key attribute or field mapping is then required. Whole-document source/output
  examples prove that step. Relational and composite identities retain their separate-key requirements.
  A source field named `id` is handled the same way; an unrelated existing `id` must be explicitly remapped, not overwritten.
- Relationship `sourceRelationship` replaces `sourceFK`, never alongside it. Native relational
  constraints still resolve exactly; target endpoints must match. Reference and embedded sample keys resolve through
  exactly one direct attribute mapping per source field, including an explicitly renamed `id`.
  Derived `source.inputs` lineage does not count as a natural-key mapping.
  ObjectId relationship comparisons accept canonical `$oid` wrappers, hexadecimal strings, and serialized wrappers
  produced by `json-string`, without changing stored values or relaxing direct item-ID validation.
  Reference samples need no parent match when every key component is missing or null and both its target attribute and
  source field permit that state. Partly populated keys still require a matching complete tuple.
- Ownership/reference-registry entries use `sourceDataset` instead of `sourceTable`. Existing
  authoritative/embedded/projection/consolidated distinctions and deterministic root merge remain.

## Executable conversion evidence

Keep these arrays in the existing conversion manifest, with current `domainSha256`, `sourceSha256`,
selection policy, ownership, and merge evidence. They are required for version-2 inventories.

### Document preservation

Document-oriented sources preserve field names, object nesting, arrays, order, and additional properties by default.
Do not flatten every inventoried path or duplicate a subtree and all its descendants merely to satisfy coverage.
A unary `copy` mapping of an object/array accounts for its descendant field paths, including literal names and
array traversal. Relational column coverage remains exact and does not receive this subtree exemption.
The native type label `document` is an alias for `object` in subtree coverage and recursive conversions.
Keep that native label in the inventory and source lineage; the target attribute still uses JSON type `object`.
Scalar or unknown native types alone do not qualify for subtree coverage or recursive conversions.
Identity/routing metadata and explicit source-property collisions are narrow exceptions to name preservation.

Record one `documentMappings[]` entry per document-sourced target entity:

```json
{
  "domain": "Sales",
  "container": "orders",
  "entity": "Order",
  "mode": "preserve",
  "examples": [{ "source": { "_id": "order-1", "details": { "notes": [] } },
                 "output": { "id": "order-1", "docType": "order", "_id": "order-1", "details": { "notes": [] } } }]
}
```

Examples must be complete documents matching the actual entity mappings, not isolated field samples.
In project summaries and conversion manifests, take source field names and paths from the inventory or
selected source evidence. Use realistic synthetic values of the evidenced types. Target examples may also contain
fields introduced by the mapping, such as `id`, `docType`, or a derived routing key. Preserve additional properties present in
the source; do not invent root or nested properties to demonstrate that behavior. Use isolated test fixtures
for cases that need a genuinely unseen property.
`executeDocumentMapping` in `mapping-examples.mjs` replays the field mappings, preserves unaccounted root properties by default,
checks metadata collisions, and resolves identity. It takes the inventory, entity, that entity's field mappings,
document decision, source object, and optional `{partitionKeys, generatedId, defaultTtl}`. A generated UUID example supplies
its already assigned ID; the helper does not generate production assignments. Source objects are not mutated.
Copied subtrees preserve unlisted nested properties. A source `id`, `docType`, or Cosmos system-property collision
must be inventoried and explicitly remapped; never silently overwrite or drop it.
In TTL-enabled containers a standalone item's root `ttl` also needs an explicit mapping.
Rename an unrelated source field in preserve mode, or set `itemTtl:true` on the document
decision and map the intended override as an attribute. An override is `-1` (never expire)
or an integer from 1 through 2147483647 seconds; omit the property to inherit the default.
Preserve mode also permits a declared `ttl` attribute with `source.generated:"constant"`, a zero-input `constant`
mapping, and `itemTtl:true`. For example, a constant `-1` opts that document type out of a shared container's default
expiration without restructuring source content. TTL must be enabled, and the override still passes TTL-value validation.
Nested properties named `ttl` are ordinary data.
Fixed routing metadata may be supplied by a generated constant mapping (including a matching `docType` discriminator).
This can preserve collection namespaces in a composite partition key without re-encoding otherwise compatible IDs.
Examples from distinct target entities that collide on the same container, full partition tuple, and ID are rejected.
Passing finite examples is not proof of population-wide uniqueness or application enforcement.

Splitting, flattening, denormalization, or ordinary field renaming requires `mode:"reshape"` and
`justification:{benefit,rationale,evidence,tradeoffs}`. Benefit is `performance`, `reliability`, `cost`, or
`service-limit`. Explain the specific target advantage and additional migration/application complexity.
Evidence references selected used source files or the reviewed access-pattern/volumetrics templates
(workspace-relative paths, optionally with a fragment). Do not manufacture measurements. If evidence is missing,
ask focused workload questions or retain the simpler source-shaped design.
Reshaping still needs complete executable examples and full source coverage; justification is not permission
to discard data. Splits requiring unrepresented joins or multi-item execution need an explicit supported mapping
extension, not fabricated successful examples.

For a derived target that needs only selected fields, use `mode:"projection"` with the same justification.
Every `sourceDispositions` entry naming that target must classify it as `projection`; omission is not allowed
on authoritative, embedded, or consolidated targets. A projection emits only mapped fields, identity, and
discriminator. Show the exact output from a full source example, including unselected fields in the input
when the source evidence supports them. Describe what happens to other properties without inventing any.
Identity, routing, metadata collisions, types, and missing/null checks still apply. The authoritative target
must preserve known and unknown content independently; a projection never supplies authoritative coverage.
These examples verify document shape, not how the projection stays current.

For example, if one document dataset feeds both a full authority and a routed lookup, record the authority as
`kind:"authoritative"` with `mode:"reshape"` and the lookup as `kind:"projection"` with `mode:"projection"`.
Justify both modes with the lookup benefit, evidence and write/consistency costs. Even if the authority's fields
keep their names and shape, the validator counts **all targets of the source dataset**. A successful replay of
the authority alone in `preserve` mode does not validate the pair. A different dataset with just one standalone
target and preserve-compatible operations can still use `preserve`.

This document-evidence requirement is a conversion-contract change. Existing version-2 document models lacking
it need renewed conversion review; do not infer preservation or manufacture examples from old outputs.
Freshness records the document-mapping contract version. Version-1 relational evidence is unchanged.

### Field mappings and identity examples

`fieldMappings[]` has `{domain,container,entity,target,inputs,operation,examples,constant?}`.
Inputs exactly match ordered attribute source references. Cover every non-id target attribute once.
For a standalone item in a TTL-enabled container, every example that emits a root `ttl` must produce `-1`
or an integer from 1 through 2147483647 seconds, even if the source has no expiration requirement.
An optional mapping may output `{state:"missing"}` to inherit the container default; emitting `null` is not omission.
Supported bounded operations are `copy`, `tuple` (ordered present values), `constant`,
`extended-json-string` (canonical BSON wrappers, exact digits), `json-string` (lossless JSON text),
and `array-envelope` (typed traversal to JSON arrays with `{present:false}`, `{present:true,value}`,
or nested `{items:[...]}` envelopes, preserving missing versus null and dimensions).
`date-iso8601` explicitly converts a canonical Extended JSON date (UTC milliseconds string or exact
`$numberLong` epoch milliseconds) to an ISO UTC string. Out-of-range or noncanonical values fail rather than
losing precision. The existing `extended-json-string` operation retains its previous behavior for old evidence.
Prefer the explicit date operation to storing JSON text inside a string when time queries require ISO dates.
No scripts or arbitrary expressions execute. Example cases use
`{inputs:[{state:"value",value:...}],output:{state:"value",value:...}}`; missing is `{state:"missing"}`.
Typed path traversal produces `{state:"array",items:[...states]}`, preserving nested dimensions.
Traversal states are evidence, not target JSON; map whole source arrays with `copy` or use an explicit
`array-envelope` when projecting a field through arrays. Do not silently turn absent elements into null.
Optional/unknown and nullable/unknown inputs require missing and null examples respectively.
For heterogeneous native types, each example records `nativeTypes` aligned with its inputs;
cover every declared variant with a present-value example. Mixed native variants cannot use
untyped scalar extraction that would collapse BSON identity into an ordinary string.

For a string target that must distinguish BSON Int32 from Int64, use `json-string` on the **tagged input**.
Replay the same value at both widths (`{"$numberInt":"7"}` and `{"$numberLong":"7"}`): parsing each target
string must recover the original tag and digits. Test an Int64 beyond the safe integer range without passing
it through a floating-point number. `extended-json-string` can extract exact digits for a known Int64, but
does not accept `$numberInt`; bare decimal text would also lose the width. Missing remains absent and null
remains JSON null, not the string `"null"`.

In whole-document `preserve` mode, `json-string` is supported only when every inventoried input type is a known
JSON scalar (`string`, `integer`, `number`, `boolean`, or `null`). For a tagged or `unknown` field stored as JSON
text on an authority, use `reshape` with a reliability justification even if that dataset has no projection.
Keep the field name and the rest of the payload. This preserves the supplied JSON representation, not proof of
the original native type: require type-aware extraction rather than guessing from wrapper-like business data.

By contrast, scalar extraction is appropriate for a single known ObjectId type:

```json
{
  "domain": "Sales", "container": "orders", "entity": "Order", "target": "sourceId",
  "inputs": [{ "dataset": "orders", "field": "$._id" }],
  "operation": "extended-json-string",
  "examples": [{
    "inputs": [{ "state": "value", "value": { "$oid": "507f1f77bcf86cd799439011" } }],
    "output": { "state": "value", "value": "507f1f77bcf86cd799439011" }
  }]
}
```

A subtree `copy` may declare `conversions:[{field,operation}]`, referencing descendant field IDs in the same
source dataset. Operations are bounded `date-iso8601` or `extended-json-string`; paths must not overlap.
`executeFieldMapping` applies them recursively through the inventory's typed array/property paths while retaining
names, array dimensions, order, missing/null distinctions, and unknown properties. Field examples show the complete
subtree before and after conversion. Apply the same native-value policy consistently instead of keeping a raw copy
and a separately converted projection of the same value.

`identityExamples[]` has `{domain,container,entity,cases:[{item,id,sources?}]}`. Cover every standalone entity.
The helper actually resolves each supplied item's identity and compares the expected ID.

### Behavior decisions

`behaviorDecisions[]` has `{semantic,action,rationale,implementation,approval?,examples?}`.
Cover every selected dataset's semantic obligation. Action is `preserve | replace | waive`.
Replacement, waiver, or an unresolved native obligation requires `{by,at}` approval (ISO timestamp).
Required preservation must include a supported bounded executable check:
`{operation:"partition-batch",input:{partitionKeys:[[...],...],payloadBytes:100},expected:{supported:true}}` or
for expiration, a `ttl-relative` example for each affected standalone target:

```json
{"operation":"ttl-relative","domain":"Sales","container":"orders","entity":"Order",
 "input":{"backfill":{"exampleIndex":0,"lastModifiedSeconds":100,"sourceExpiresAtSeconds":130},
          "update":{"exampleIndex":1,"lastModifiedSeconds":120,"sourceExpiresAtSeconds":130}},
 "expected":{"equivalent":true}}
```

Each zero-based index selects a verified whole-document output for that entity, or an
identity case's item for non-document sources. Each referenced non-document identity case supplies
`sources:{<datasetId>:<source record>}` for every dataset read by its identity, partition-key, and TTL mappings.
For example, `sources:{"orders":{"_id":1,"tenant":"a","duration":10}}` binds that case's source key, partition, and duration,
not another mapping example. Field examples and expiration replay resolve lineage the same way: `table`/`column`
uses the exact source column name, while `dataset`/`field` uses the exact inventory field ID. Neither is an alias
for the other. The helper reads the inventory's typed field paths, replays the routing and TTL mappings,
resolves the item ID, and requires the complete route and TTL override or missing property to match the claimed item.
Replayed TTL and routing values must satisfy their target attribute types and nullability.
A missing mapped value is allowed only for an optional target attribute; a container default
does not excuse a missing required `ttl`.
Missing source records and mismatched outputs are rejected before comparing the backfill and update routes;
matching an unrelated field-mapping example is not evidence for the selected write. Constant mappings have no source inputs,
but source-based routing still needs its records even with constant or inherited TTL. Generated UUID identities reuse the
case's persisted assignment, as in whole-document replay; the helper does not generate IDs.
Targets without a TTL mapping can still inherit the modeled container default.
Include projected and consolidated copies identified by source dispositions or field lineage,
even when their primary dataset differs. Both writes must have the same resolved item ID
and complete partition key; use **target write times** and source
deadlines in integer epoch seconds. The update must not precede backfill and must occur
before the original deadline. Sequential writes may share a timestamp because its precision is one second.
In the fixed-deadline example above, effective TTL must be 30 then 10 seconds. For a sliding
30-second source window the second deadline would instead be 150. An unchanged target item
shape can reuse an example index. The check uses the mapped root `ttl` or modeled container
default, not a duration asserted by the behavior example. Disabled TTL and non-expiring
items cannot demonstrate finite expiration. An embedded value cannot expire independently.
Replace old arithmetic-only examples before claiming preservation.

Partition tuples use JSON scalars or null; represent each missing/undefined component as
`{state:"missing"}`. This evidence marker is not a document value or an SDK request value.
Keep every configured component in order; a missing component is not a shorter prefix tuple.
These demonstrate target scope/arithmetic only, not live transactions or asynchronous deletion timing.
Other required behaviors need an explicit approved replacement/waiver design with verification obligations;
do not label unexecuted application behavior proven. Missing guidance alone is not a blocker.

Arbitrary reshaping can be represented by explicit field lineage and JSON envelopes; if the bounded
example vocabulary cannot demonstrate a required transform, retain the evidence and propose a reviewed
extension to the portable contract instead of executing a plugin or fabricating a passing example.
Production data transfer, CDC, reconciliation, cutover, and rollback remain separate execution work.
