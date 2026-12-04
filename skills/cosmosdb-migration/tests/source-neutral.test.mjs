import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { checkCodeMigrationPrerequisites, checkPhaseCompletion } from '../scripts/check-phase-completion.mjs';
import { fileSha256, selectedSourceFiles, validateFreshnessManifest } from '../scripts/freshness.mjs';
import { buildProvisioningArtifacts } from '../scripts/generate-provisioning-artifacts.mjs';
import { encodeSourceIdentity, resolveItemId } from '../scripts/identity-mapping.mjs';
import { inspectMigrationState } from '../scripts/inspect-migration-state.mjs';
import { executeBehaviorExample, executeDocumentMapping, executeFieldMapping, executeMapping, readFieldValue, validateMappingEvidence } from '../scripts/mapping-examples.mjs';
import { mergeCosmosModels } from '../scripts/merge-cosmos-models.mjs';
import { directIdentityField, normalizeDomains, resolveField, sourceFieldId, validateSourceContract } from '../scripts/source-contract.mjs';
import { selectSchemaConversionDomains } from '../scripts/select-schema-conversion-domains.mjs';
import { modelHash, validateConversionEvidence } from '../scripts/validate-conversion-evidence.mjs';
import { validateCosmosModel } from '../scripts/validate-cosmos-model.mjs';
import { validateSampleData } from '../scripts/validate-sample-data.mjs';
import { createSourceResolver, readSourceInventory, sourceFilesHash, validateSourceReport } from '../scripts/validate-source-evidence.mjs';
import {
    createSourceNeutralFixture as fixture,
    sourceFixture,
    writeFixture,
    writeSourceNeutralAnalysis as writeAnalysis,
} from './source-evidence-fixtures.mjs';

const value = entry => ({ state: 'value', value: entry });
const missing = { state: 'missing' };
const property = name => ({ kind: 'property', name });
const sourcePath = 'source.json';

test('readable field IDs distinguish nested paths, literal names, and array traversal without evaluation', () => {
    const element = { kind: 'array' };
    const cases = [
        [[property('_id')], '$._id'],
        [[property('eventHeader'), property('eventTimestamp')], '$.eventHeader.eventTimestamp'],
        [[property('a.b')], '$["a.b"]'],
        [[property('a'), property('b')], '$.a.b'],
        [[property('barcodes')], '$.barcodes'],
        [[property('barcodes'), element], '$.barcodes[*]'],
        [[property('items'), element, property('sku')], '$.items[*].sku'],
        [[property('items'), property('*')], '$.items["*"]'],
        [[property('items'), property('[*]')], '$.items["[*]"]'],
        [[property('items'), property('0')], '$.items["0"]'],
        [[property('items'), element, element], '$.items[*][*]'],
        [[property('')], '$[""]'],
        [[property('$date')], '$["$date"]'],
        [[property('a"b\\c\n')], '$["a\\"b\\\\c\\n"]'],
        [[property('\u90ae\u4ef6')], '$["\u90ae\u4ef6"]'],
        [[property('Name')], '$.Name'],
        [[property('name')], '$.name'],
        [[property('$..items[?(@.active)]')], '$["$..items[?(@.active)]"]'],
    ];
    const ids = cases.map(([path, expected]) => {
        const before = structuredClone(path);
        const id = sourceFieldId(path);
        assert.equal(id, expected);
        assert.deepEqual(path, before);
        return id;
    });
    assert.equal(new Set(ids).size, cases.length);
    for (const invalid of [[], ['a.b'], [{ kind: 'index', index: 0 }], [{ kind: 'array', name: '*' }]]) {
        assert.throws(() => sourceFieldId(invalid), /path|segments/u);
    }
});

function workspace(t) {
    const root = path.join(process.cwd(), '.migration-test-work');
    fs.mkdirSync(root, { recursive: true });
    const directory = fs.mkdtempSync(path.join(root, 'source-neutral-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return directory;
}

test('Document-oriented and unfamiliar databases complete analysis, generate provisioning artifacts, and hand off without DDL', t => {
    for (const engine of ['ExampleDocumentStore', 'UncataloguedNativeStore']) {
        const directory = workspace(t);
        const data = fixture(directory, engine);
        if (engine !== 'ExampleDocumentStore') {
            data.inventory.datasets[0].kind = 'other';
            data.evidence.documentMappings = [];
        }
        writeAnalysis(directory, data);
        assert.deepEqual(readSourceInventory(directory, data.project).errors, []);
        assert.deepEqual(validateCosmosModel(data.model), []);
        for (const phase of ['preflight', 'discovery', 'assessment', 'schema-conversion']) {
            const result = checkPhaseCompletion(directory, phase);
            assert.equal(result.complete, true, JSON.stringify(result));
        }
        assert.equal(inspectMigrationState(directory, 'code-migration').action, 'run');
        const artifacts = buildProvisioningArtifacts(data.root, { sampleData: [{ containerName: 'Orders', items: [data.item] }] }, data.project, undefined, data.inventory);
        assert.match(artifacts['main.bicep'], /Microsoft\.DocumentDB/u);
        assert.match(artifacts['seed-data.csh'], /--container=\$entry\.containerName/u);
        assert.equal(data.project.phases.discovery.ddlParsing, undefined);
        const sourceBytes = fs.readFileSync(path.join(directory, sourcePath));
        fs.appendFileSync(path.join(directory, sourcePath), '\n');
        assert.equal(checkPhaseCompletion(directory, 'schema-conversion').complete, false);
        assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false);
        assert.equal(inspectMigrationState(directory, 'code-migration').action, 'blocked');
        fs.writeFileSync(path.join(directory, sourcePath), sourceBytes);
        assert.equal(checkCodeMigrationPrerequisites(directory).complete, true);
        const conversionPath = path.join(directory, '.cosmosdb-migration/phases/3-schema-conversion/manifest.json');
        const acceptedBytes = fs.readFileSync(conversionPath, 'utf8');
        const changed = JSON.parse(acceptedBytes);
        changed.fieldMappings[0].examples.push(structuredClone(changed.fieldMappings[0].examples[0]));
        fs.writeFileSync(conversionPath, JSON.stringify(changed));
        assert.equal(checkCodeMigrationPrerequisites(directory).complete, false);
        fs.writeFileSync(conversionPath, acceptedBytes);
        assert.equal(checkCodeMigrationPrerequisites(directory).complete, true);
        data.project.phases.discovery.schemaInventory.files = [];
        writeFixture(directory, 'project.json', JSON.stringify(data.project));
        assert.equal(checkCodeMigrationPrerequisites(directory).complete, false);
    }
});

test('accepted handoff rejects mutations and removals of every selected non-code evidence kind', t => {
    for (const kind of ['metadata', 'sample', 'documentation', 'ddl']) {
        const directory = workspace(t);
        const data = fixture(directory);
        const relative = kind === 'ddl' ? 'selected.sql' : `${kind}.json`;
        const sourceFile = path.join(directory, relative);
        fs.writeFileSync(sourceFile, kind === 'ddl' ? 'CREATE TABLE excluded_table (id INT);' : '{}');
        data.project.phases.discovery.schemaInventory.files.push(`../${relative}`);
        data.inventory.files.push({
            path: relative, sha256: fileSha256(sourceFile), kind,
            disposition: kind === 'ddl' ? 'excluded' : 'used',
            rationale: kind === 'ddl' ? 'Reviewed declaration outside the migration scope.' : 'Reviewed selected source evidence.',
            provenance: { method: 'test fixture', scope: relative },
        });
        if (kind === 'ddl') {
            data.project.phases.discovery.ddlParsing = { method: 'model', decisionSource: 'explicit' };
            data.inventory.parser = { method: 'model' };
        }
        data.inventory.sha256 = sourceFilesHash(data.inventory.source.engine, data.inventory.files);
        data.evidence.sourceSha256 = data.inventory.sha256;
        writeAnalysis(directory, data);
        const checkpointPath = path.join(directory, '.cosmosdb-migration/project.json');
        const checkpointBytes = fs.readFileSync(checkpointPath);
        const sourceBytes = fs.readFileSync(sourceFile);
        assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true, kind);
        fs.appendFileSync(sourceFile, '\n');
        assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false, `${kind} mutation`);
        fs.writeFileSync(sourceFile, sourceBytes);
        assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true, `${kind} restoration`);
        fs.rmSync(sourceFile);
        assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false, `${kind} removal`);
        assert.equal(inspectMigrationState(directory, 'code-migration').action, 'blocked', kind);
        assert.deepEqual(fs.readFileSync(checkpointPath), checkpointBytes);
    }
});

test('accepted code evidence may evolve or disappear without exempting native evidence or relabeled files', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    const codePath = path.join(directory, 'app.ts');
    fs.writeFileSync(codePath, 'export const original = true;\n');
    data.project.phases.discovery.schemaInventory.files.push('../app.ts');
    data.inventory.files.push({
        path: 'app.ts', sha256: fileSha256(codePath), kind: 'code', disposition: 'used',
        rationale: 'Reviewed application data-access code.',
        provenance: { method: 'test fixture', scope: 'application module' },
    });
    data.inventory.sha256 = sourceFilesHash(data.inventory.source.engine, data.inventory.files);
    data.evidence.sourceSha256 = data.inventory.sha256;
    writeAnalysis(directory, data);
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true);
    fs.writeFileSync(codePath, 'export const migrated = true;\n');
    assert.equal(checkPhaseCompletion(directory, 'schema-conversion').complete, false);
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true);
    fs.rmSync(codePath);
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true);
    fs.appendFileSync(path.join(directory, sourcePath), '\n');
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false);
    const manifestPath = path.join(directory, '.cosmosdb-migration/phases/1-discovery/preflight-manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.sourceInventory.files[0].kind = 'code';
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const result = checkCodeMigrationPrerequisites(directory);
    assert.equal(result.complete, false);
    assert.match(JSON.stringify(result), /Accepted source inventory changed/u);
});

test('accepted handoff still detects additions and removals in a dynamic source selection', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    data.project.phases.discovery.schemaInventory = { path: '.' };
    writeAnalysis(directory, data);
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true);
    const added = path.join(directory, 'additional-metadata.json');
    fs.writeFileSync(added, '{}');
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false);
    fs.rmSync(added);
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true);
    fs.rmSync(path.join(directory, sourcePath));
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false);
});

test('coverage, every selected disposition, source hashes and selection changes are enforced', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    writeAnalysis(directory, data);
    const inventory = structuredClone(data.inventory);
    inventory.datasets[0].coverage.complete = true;
    assert.throws(() => validateSourceContract(inventory), /cannot certify/u);
    data.project.phases.discovery.schemaInventory.files.push('../second.json');
    fs.writeFileSync(path.join(directory, 'second.json'), '{}');
    assert.match(readSourceInventory(directory, data.project).errors[0].message, /selected evidence/u);
    assert.equal(validateFreshnessManifest(directory, data.project, 'preflight', data.project.freshness.preflight).freshness, 'stale');
    data.project.phases.discovery.schemaInventory.files = [];
    assert.deepEqual(selectedSourceFiles(directory, data.project), []);
    assert.match(readSourceInventory(directory, data.project).errors[0].message, /selected evidence/u);
});

test('typed paths distinguish literal dots, nested arrays, missing and null; BSON digits remain exact', () => {
    const document = { 'a.b': null, a: { b: 3 }, items: [[{ value: 1 }, {}], [{ value: null }]] };
    assert.deepEqual(readFieldValue(document, [property('a.b')]), value(null));
    assert.deepEqual(readFieldValue(document, [property('a'), property('b')]), value(3));
    assert.deepEqual(readFieldValue(document, [property('items'), { kind: 'array' }, { kind: 'array' }, property('value')]), {
        state: 'array', items: [{ state: 'array', items: [value(1), missing] }, { state: 'array', items: [value(null)] }],
    });
    assert.deepEqual(executeMapping('array-envelope', [
        readFieldValue(document, [property('items'), { kind: 'array' }, { kind: 'array' }, property('value')]),
    ]), value([
        { items: [{ present: true, value: 1 }, { present: false }] },
        { items: [{ present: true, value: null }] },
    ]));
    assert.deepEqual(executeMapping('extended-json-string', [value({ $numberLong: '9007199254740993' })]), value('9007199254740993'));
    assert.deepEqual(executeMapping('extended-json-string', [value({ $numberDecimal: '12345678901234567890.0010' })]), value('12345678901234567890.0010'));
    assert.throws(() => executeMapping('copy', [value(9007199254740992)]), /precision/u);
    assert.throws(() => executeMapping('constant', [value('source')], 'dropped'), /cannot replace/u);
    assert.deepEqual(executeMapping('tuple', [value('tenant'), value(5)]), value(['tenant', 5]));
    assert.throws(() => readFieldValue(document, ['a.b']), /typed|paths/u);
});

test('mixed variants and missing/null require executable cases rather than descriptive strings', t => {
    const data = fixture(workspace(t));
    const field = data.inventory.datasets[0].fields[1];
    field.nativeTypes = ['string', 'integer'];
    const mapping = data.evidence.fieldMappings[1];
    mapping.operation = 'json-string';
    mapping.examples = [{ nativeTypes: ['string'], inputs: [value('a')], output: value('"a"') }];
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    assert.throws(validate, /native variant/u);
    mapping.examples.push({ nativeTypes: ['integer'], inputs: [value(2)], output: value('2') });
    data.evidence.documentMappings[0].examples[0].output.tenant = '"a"';
    assert.doesNotThrow(validate);
    field.presence = 'optional'; field.nullable = true;
    data.entity.attributes[2].optional = true; data.entity.attributes[2].nullable = true;
    assert.throws(validate, /missing example/u);
    mapping.examples.push({ inputs: [missing], output: missing });
    assert.throws(validate, /null example/u);
    mapping.examples.push({ inputs: [value(null)], output: value(null) });
    assert.doesNotThrow(validate);
    mapping.examples[0].output = value('incorrect');
    assert.throws(validate, /example failed/u);
});

test('mixed BSON integer widths round-trip through a string target in authoritative reshape evidence', t => {
    const data = fixture(workspace(t));
    const dataset = data.inventory.datasets[0];
    dataset.fields.push({ id: 'counter', path: [property('counter')], nativeTypes: ['int32', 'int64'],
        presence: 'optional', nullable: true, evidence: [sourcePath] });
    const ref = { dataset: dataset.id, field: 'counter' };
    data.entity.attributes.push({ target: 'counter', type: 'string', source: { ...ref, type: 'int32' }, optional: true, nullable: true });
    const cases = [
        { nativeTypes: ['int32'], inputs: [value({ $numberInt: '7' })], output: value('{"$numberInt":"7"}') },
        { nativeTypes: ['int64'], inputs: [value({ $numberLong: '7' })], output: value('{"$numberLong":"7"}') },
        { nativeTypes: ['int64'], inputs: [value({ $numberLong: '9007199254740993' })], output: value('{"$numberLong":"9007199254740993"}') },
        { inputs: [value(null)], output: value(null) }, { inputs: [missing], output: missing },
    ];
    const [decision] = data.evidence.documentMappings;
    const [base] = decision.examples;
    data.evidence.fieldMappings.push({ domain: decision.domain, container: decision.container, entity: decision.entity,
        target: 'counter', operation: 'json-string', inputs: [ref], examples: cases });
    decision.examples = cases.map(({ inputs: [input], output }) => input.state === 'missing' ? base : {
        source: { ...base.source, counter: input.value }, output: { ...base.output, counter: output.value },
    });
    refreshDocumentModel(data);
    const validate = () => validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence);
    assert.match(validate()[0].message, /Preserve mode/u);
    Object.assign(decision, { mode: 'reshape', justification: { benefit: 'reliability', evidence: [sourcePath],
        rationale: 'Retain the native width and exact digits.', tradeoffs: 'Decode the tagged text before arithmetic.' } });
    assert.deepEqual(validate(), []);
});

test('required behavior needs a passing executable check or explicit approved replacement', t => {
    const data = fixture(workspace(t));
    data.inventory.semantics.push({ id: 'transaction', kind: 'atomicity', datasets: ['orders'],
        required: true, status: 'known', description: 'Multi-record atomic writes', evidence: [sourcePath] });
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    assert.throws(validate, /obligations/u);
    data.evidence.behaviorDecisions = [{ semantic: 'transaction', action: 'preserve',
        rationale: 'Use transactional batch', implementation: 'Same logical partition',
        examples: [{ operation: 'partition-batch', input: { partitionKeys: [['tenant-a'], ['tenant-b']], payloadBytes: 100 }, expected: { supported: true } }] }];
    assert.throws(validate, /not preserved/u);
    const decision = data.evidence.behaviorDecisions[0];
    decision.action = 'replace';
    assert.throws(validate, /approval/u);
    decision.approval = { by: 'engineer', at: '2026-10-01T00:00:00Z' };
    decision.implementation = 'Approved saga with reconciliation; integration tests remain required.';
    assert.doesNotThrow(validate);
    assert.deepEqual(executeBehaviorExample({
        operation: 'partition-batch', input: { partitionKeys: [['tenant-a'], ['tenant-a']], payloadBytes: 2 * 1024 * 1024 + 1 },
    }), { supported: false });
});

test('TTL-enabled document preservation separates business fields from intentional item overrides', t => {
    const data = fixture(workspace(t));
    const decision = data.evidence.documentMappings[0];
    const source = { ...decision.examples[0].source, ttl: 60, details: { ttl: -2 } };
    const run = defaultTtl => executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, source, { defaultTtl });
    assert.equal(run(undefined).ttl, 60);
    assert.throws(() => run(-1), /collides/u);
    data.inventory.datasets[0].fields.push({ id: 'ttl', path: [property('ttl')], nativeTypes: ['integer'] });
    const attribute = { target: 'businessTtl', type: 'integer', source: { dataset: 'orders', field: 'ttl' } };
    const mapping = { ...data.evidence.fieldMappings[1], target: 'businessTtl', inputs: [attribute.source] };
    data.entity.attributes.push(attribute);
    data.evidence.fieldMappings.push(mapping);
    const renamed = run(3600);
    assert.equal(renamed.businessTtl, 60);
    assert.equal(Object.hasOwn(renamed, 'ttl'), false);
    assert.deepEqual(renamed.details, { ttl: -2 });
    attribute.target = mapping.target = 'ttl';
    assert.throws(() => run(-1), /itemTtl/u);
    decision.itemTtl = true;
    for (const ttl of [-1, 1, 2147483647]) {
        source.ttl = ttl;
        assert.equal(run(3600).ttl, ttl);
    }
    for (const ttl of [null, 0, 0.5, 2147483648]) {
        source.ttl = ttl;
        assert.throws(() => run(-1), /Invalid mapped item ttl/u);
    }
});

test('preserve mode permits only declared constant TTL metadata with explicit opt-in', t => {
    const data = fixture(workspace(t));
    const decision = data.evidence.documentMappings[0];
    const source = structuredClone(decision.examples[0].source);
    const attribute = { target: 'ttl', type: 'integer', source: { generated: 'constant', type: 'integer' } };
    const mapping = { domain: 'Orders', container: 'Orders', entity: 'Order', target: 'ttl',
        inputs: [], operation: 'constant', constant: -1 };
    data.entity.attributes.push(attribute);
    data.evidence.fieldMappings.push(mapping);
    const run = defaultTtl => executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, source, { defaultTtl });
    assert.throws(() => run(30), /itemTtl/u);
    decision.itemTtl = true;
    for (const ttl of [-1, 1, 2147483647]) {
        mapping.constant = ttl;
        assert.deepEqual(run(30), { ...data.item, ttl });
    }
    for (const ttl of [null, 0, 0.5, 2147483648]) {
        mapping.constant = ttl;
        assert.throws(() => run(30), /Invalid mapped item ttl/u);
    }
    mapping.constant = -1;
    assert.throws(() => run(undefined), /Preserve mode/u);
    source.ttl = 60;
    assert.throws(() => run(30), /collides/u);
    delete source.ttl;
    attribute.target = mapping.target = 'retention';
    assert.throws(() => run(30), /Preserve mode/u);
});

test('non-document field examples validate root TTL overrides even without a retention decision', t => {
    const data = fixture(workspace(t));
    const dataset = data.inventory.datasets[0];
    dataset.kind = 'other';
    data.evidence.documentMappings = [];
    const duration = { ...dataset.fields[1], id: 'duration', path: [property('duration')], nativeTypes: ['number'], presence: 'optional' };
    dataset.fields.push(duration);
    const source = { dataset: dataset.id, field: duration.id };
    data.entity.attributes.push({ target: 'ttl', type: 'number', optional: true, nullable: true, source });
    const mapping = { domain: 'Orders', container: 'Orders', entity: 'Order', target: 'ttl', operation: 'copy', inputs: [source] };
    data.evidence.fieldMappings.push(mapping);
    const validate = (...extra) => {
        mapping.examples = [missing, value(-1), value(1), value(2147483647), ...extra].map(input => ({ inputs: [input], output: input }));
        validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    };

    const container = data.model.containers[0];
    for (const defaultTtl of [-1, 30]) {
        container.defaultTtl = defaultTtl;
        assert.doesNotThrow(() => validate());
        for (const invalid of [-2, 0, 0.5, 2147483648]) {
            assert.throws(() => validate(value(invalid)), /Invalid mapped item ttl override/u);
        }
    }
    duration.nullable = true;
    assert.throws(() => validate(value(null)), /Invalid mapped item ttl override/u);
    delete container.defaultTtl;
    assert.doesNotThrow(() => validate(value(null)));
    container.defaultTtl = 30;
    data.entity.isEmbeddedOnly = true;
    data.evidence.identityExamples = [];
    assert.doesNotThrow(() => validate(value(null)));
});

test('expiration preservation replays backfill and update against the modeled target', t => {
    const data = fixture(workspace(t));
    const semantic = { id: 'retention', kind: 'expiration', required: true, datasets: ['orders'], expirationBasis: 'sliding' };
    const example = { domain: 'Orders', container: 'Orders', entity: 'Order', operation: 'ttl-relative', expected: { equivalent: true },
        input: { backfill: { exampleIndex: 0, lastModifiedSeconds: 100, sourceExpiresAtSeconds: 130 },
            update: { exampleIndex: 0, lastModifiedSeconds: 120, sourceExpiresAtSeconds: 150 } } };
    data.inventory.semantics.push(semantic);
    data.evidence.behaviorDecisions = [{ semantic: 'retention', action: 'preserve', rationale: 'Source retention', implementation: 'Item TTL', examples: [example] }];
    const container = data.model.containers[0];
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    assert.throws(validate, /TTL enabled/u);
    container.defaultTtl = -1;
    assert.throws(validate, /not preserved/u);
    container.defaultTtl = 30;
    assert.doesNotThrow(validate);
    container.defaultTtl = 1;
    const { backfill, update } = example.input;
    backfill.sourceExpiresAtSeconds = 101;
    Object.assign(update, { lastModifiedSeconds: 100, sourceExpiresAtSeconds: 101 });
    assert.doesNotThrow(validate);
    semantic.expirationBasis = 'fixed';
    assert.doesNotThrow(validate);
    semantic.expirationBasis = 'sliding';
    for (const second of [99, 101, 102]) {
        Object.assign(update, { lastModifiedSeconds: second, sourceExpiresAtSeconds: second + 1 });
        assert.throws(validate, /subsequent update before expiry/u);
    }
    container.defaultTtl = 30;
    backfill.sourceExpiresAtSeconds = 130;
    Object.assign(update, { lastModifiedSeconds: 120, sourceExpiresAtSeconds: 150 });
    semantic.expirationBasis = 'fixed';
    assert.throws(validate, /source deadline/u);
    example.input.update.sourceExpiresAtSeconds = 130;
    assert.throws(validate, /not preserved/u);

    const documents = data.evidence.documentMappings[0];
    documents.itemTtl = true;
    const field = { ...data.inventory.datasets[0].fields[1], id: 'remaining', path: [property('remaining')], nativeTypes: ['integer'] };
    data.inventory.datasets[0].fields.push(field);
    data.entity.attributes.push({ target: 'ttl', type: 'integer', source: { dataset: 'orders', field: field.id } });
    data.evidence.fieldMappings.push({ domain: 'Orders', container: 'Orders', entity: 'Order', target: 'ttl', operation: 'copy',
        inputs: [{ dataset: 'orders', field: field.id }], examples: [30, 10].map(ttl => ({ inputs: [value(ttl)], output: value(ttl) })) });
    documents.examples = [30, 10].map(ttl => ({
        source: { ...documents.examples[0].source, remaining: ttl }, output: { ...data.item, ttl },
    }));
    container.defaultTtl = -1;
    example.input.update.exampleIndex = 1;
    assert.doesNotThrow(validate);
    documents.examples[1].source.tenant = documents.examples[1].output.tenant = 'different partition';
    assert.throws(validate, /same target item/u);
});

test('expiration evidence for non-document sources uses resolved IDs and covers derived copies', t => {
    const data = fixture(workspace(t));
    data.inventory.datasets[0].kind = 'other';
    data.evidence.documentMappings = [];
    data.model.containers[0].defaultTtl = 30;
    const cases = [data.item.sourceId, '507f1f77bcf86cd799439012'].map(sourceId => {
        const item = { sourceId, tenant: 'a' };
        return { sources: { orders: { _id: { $oid: sourceId }, tenant: 'a' } }, item, id: resolveItemId(data.entity, item) };
    });
    data.evidence.identityExamples[0].cases = cases;
    data.inventory.semantics.push({ id: 'retention', kind: 'expiration', required: true, datasets: ['orders'], expirationBasis: 'sliding' });
    const example = { domain: 'Orders', container: 'Orders', entity: 'Order', operation: 'ttl-relative', expected: { equivalent: true },
        input: { backfill: { exampleIndex: 0, lastModifiedSeconds: 100, sourceExpiresAtSeconds: 130 },
            update: { exampleIndex: 1, lastModifiedSeconds: 120, sourceExpiresAtSeconds: 150 } } };
    const examples = [example];
    data.evidence.behaviorDecisions = [{ semantic: 'retention', action: 'preserve', rationale: 'Sliding retention', implementation: 'Container TTL', examples }];
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders'], ['archive', 'Orders']]));
    assert.throws(validate, /same target item/u);
    example.input.update.exampleIndex = 0;
    assert.doesNotThrow(validate);

    const copy = structuredClone(data.entity);
    copy.name = 'ArchiveEntry';
    copy.sourceDataset = 'archive';
    data.inventory.datasets.push({ ...data.inventory.datasets[0], id: 'archive' });
    data.model.containers.push({ ...data.model.containers[0], name: 'Archive', entities: [copy] });
    const target = { domain: 'Orders', container: 'Archive', entity: copy.name };
    data.evidence.fieldMappings.push(...data.evidence.fieldMappings.map(mapping => ({ ...mapping, ...target })));
    data.evidence.identityExamples.push({ ...target, cases: cases.map(({ item, sources }) => ({ sources, item, id: resolveItemId(copy, item) })) });
    assert.throws(validate, /every affected target/u);
    data.evidence.sourceDispositions = [{ sourceDataset: 'orders', targets: [{ domain: 'Orders', container: 'Orders', entity: 'Order', kind: 'authoritative' },
        { ...target, kind: 'projection' }] }];
    assert.throws(validate, /every affected target/u);
    examples.push({ ...example, ...target });
    assert.doesNotThrow(validate);
    delete data.model.containers[1].defaultTtl;
    assert.throws(validate, /TTL enabled/u);
});

test('non-document expiration replays TTL mappings against each referenced source record', t => {
    const data = fixture(workspace(t));
    const source = data.evidence.documentMappings[0].examples[0].source;
    data.inventory.datasets[0].kind = 'other';
    data.evidence.documentMappings = [];
    data.model.containers[0].defaultTtl = 30;
    const field = { ...data.inventory.datasets[0].fields[1], id: 'duration', path: [property('duration')], nativeTypes: ['integer'] };
    data.inventory.datasets[0].fields.push(field);
    for (const target of ['duration', 'ttl']) {
        data.entity.attributes.push({ target, type: 'integer', source: { dataset: 'orders', field: field.id } });
        data.evidence.fieldMappings.push({ domain: 'Orders', container: 'Orders', entity: 'Order', target, operation: 'copy',
            inputs: [{ dataset: 'orders', field: field.id }], examples: [30, 10].map(ttl => ({ inputs: [value(ttl)], output: value(ttl) })) });
    }
    const cases = [30, 10].map(ttl => ({
        sources: { orders: { ...source, duration: 30 } },
        item: { ...data.item, duration: 30, ttl }, id: data.item.id,
    }));
    data.evidence.identityExamples[0].cases = cases;
    const semantic = { id: 'retention', kind: 'expiration', required: true, datasets: ['orders'], expirationBasis: 'fixed' };
    data.inventory.semantics.push(semantic);
    const example = { domain: 'Orders', container: 'Orders', entity: 'Order', operation: 'ttl-relative', expected: { equivalent: true },
        input: { backfill: { exampleIndex: 0, lastModifiedSeconds: 100, sourceExpiresAtSeconds: 130 },
            update: { exampleIndex: 1, lastModifiedSeconds: 120, sourceExpiresAtSeconds: 130 } } };
    data.evidence.behaviorDecisions = [{ semantic: 'retention', action: 'preserve',
        rationale: 'Fixed source deadline', implementation: 'Copy remaining duration', examples: [example] }];
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    assert.throws(validate, /mapping replay/u);
    cases[1].sources.orders.duration = cases[1].item.duration = 10;
    assert.doesNotThrow(validate);
    cases[0].item.ttl = 10;
    assert.throws(validate, /mapping replay/u);
    cases[0].item.ttl = 30;
    delete cases[1].sources.orders;
    assert.throws(validate, /requires source records/u);
    cases[1].sources.orders = { ...source, duration: 10 };
    assert.doesNotThrow(validate);

    data.model.containers[0].defaultTtl = 10;
    delete cases[1].sources.orders.duration;
    delete cases[1].item.ttl;
    assert.throws(validate, /missing required target field/u);
    field.presence = 'optional';
    for (const target of ['duration', 'ttl']) {
        data.entity.attributes.find(attribute => attribute.target === target).optional = true;
        data.evidence.fieldMappings.find(mapping => mapping.target === target).examples.push({
            inputs: [missing], output: missing,
        });
    }
    delete cases[1].item.duration;
    assert.doesNotThrow(validate);
    cases[1].sources.orders.duration = cases[1].item.duration = cases[1].item.ttl = 10;

    const mapping = data.evidence.fieldMappings.find(entry => entry.target === 'ttl');
    data.entity.attributes.find(attribute => attribute.target === 'ttl').source = { generated: 'constant', type: 'integer' };
    Object.assign(mapping, { operation: 'constant', inputs: [], constant: 30, examples: [{ inputs: [], output: value(30) }] });
    for (const entry of cases) {
        delete entry.sources.orders.duration;
        entry.item.ttl = 30;
    }
    semantic.expirationBasis = 'sliding';
    example.input.update.sourceExpiresAtSeconds = 150;
    assert.doesNotThrow(validate);
});

test('non-document TTL and partition replay resolve legacy columns by name, not field ID', t => {
    const data = fixture(workspace(t));
    const dataset = data.inventory.datasets[0];
    dataset.kind = 'other';
    const source = data.evidence.documentMappings[0].examples[0].source;
    data.evidence.documentMappings = [];
    data.model.containers[0].defaultTtl = -1;
    const tenant = dataset.fields.find(field => field.id === 'tenant');
    tenant.id = '$.tenant';
    data.entity.attributes.find(attribute => attribute.target === 'tenant').source = { table: 'orders', column: 'tenant', type: 'string' };
    dataset.fields.push({ ...tenant, id: '$.duration', path: [property('duration')], nativeTypes: ['integer'] });
    const ttl = { target: 'ttl', type: 'integer', source: { table: 'orders', column: 'duration', type: 'integer' } };
    data.entity.attributes.push(ttl);
    const target = { domain: 'Orders', container: 'Orders', entity: 'Order' };
    const mapping = { ...target, target: 'ttl', operation: 'copy', inputs: [{ dataset: 'orders', field: 'duration' }],
        examples: [30, 10].map(seconds => ({ inputs: [value(seconds)], output: value(seconds) })) };
    data.evidence.fieldMappings.push(mapping);
    const cases = [30, 10].map(seconds => ({
        sources: { orders: { ...source, duration: seconds } }, item: { ...data.item, ttl: seconds }, id: data.item.id,
    }));
    data.evidence.identityExamples[0].cases = cases;
    data.inventory.semantics.push({ id: 'retention', kind: 'expiration', required: true, datasets: ['orders'], expirationBasis: 'fixed' });
    data.evidence.behaviorDecisions = [{ semantic: 'retention', action: 'preserve', rationale: 'Fixed deadline',
        implementation: 'Copy remaining duration', examples: [{ ...target, operation: 'ttl-relative', expected: { equivalent: true },
            input: { backfill: { exampleIndex: 0, lastModifiedSeconds: 100, sourceExpiresAtSeconds: 130 },
                update: { exampleIndex: 1, lastModifiedSeconds: 120, sourceExpiresAtSeconds: 130 } } }] }];
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    assert.doesNotThrow(validate);
    cases[1].sources.orders.tenant = 'other';
    assert.throws(validate, /target route does not match/u);
    cases[1].sources.orders.tenant = source.tenant;

    ttl.source = { dataset: 'orders', field: 'duration', type: 'integer' };
    assert.throws(validate, /Unknown source field: orders\.duration/u);
    ttl.source = { table: 'orders', column: '$.duration', type: 'integer' };
    mapping.inputs[0].field = '$.duration';
    assert.throws(validate, /Unknown source field: orders\.\$\.duration/u);
});

test('non-document expiration binds each source identity and full partition tuple to the claimed target route', t => {
    for (const ttlMode of ['mapped', 'constant', 'inherited']) {
        const data = fixture(workspace(t));
        const source = data.evidence.documentMappings[0].examples[0].source;
        data.inventory.datasets[0].kind = 'other';
        data.evidence.documentMappings = [];
        const container = data.model.containers[0];
        container.defaultTtl = 30;
        container.partitionKeys.push({ path: '/region' });
        const target = { domain: 'Orders', container: 'Orders', entity: 'Order' };
        const region = { ...data.inventory.datasets[0].fields[1], id: 'region', path: [property('region')], presence: 'optional', nullable: true };
        data.inventory.datasets[0].fields.push(region);
        data.entity.attributes.push({ target: 'region', type: 'string', optional: true, nullable: true, source: { dataset: 'orders', field: region.id } });
        data.evidence.fieldMappings.push({ ...target, target: 'region', operation: 'copy', inputs: [{ dataset: 'orders', field: region.id }],
            examples: [value('west'), value(null), missing].map(input => ({ inputs: [input], output: input })) });
        const cases = [30, ttlMode === 'mapped' ? 10 : 30].map(ttl => ({
            sources: { orders: { ...structuredClone(source), region: null, duration: ttl } },
            item: { ...data.item, region: null, ...(ttlMode === 'inherited' ? {} : { ttl }) }, id: data.item.id,
        }));
        data.evidence.identityExamples[0].cases = cases;
        if (ttlMode !== 'inherited') {
            const reference = { dataset: 'orders', field: 'duration' };
            const duration = { ...data.inventory.datasets[0].fields[1], id: reference.field, path: [property('duration')], nativeTypes: ['integer'] };
            data.inventory.datasets[0].fields.push(duration);
            data.entity.attributes.push({ target: 'ttl', type: 'integer', source: ttlMode === 'mapped' ? reference : { generated: 'constant', type: 'integer' } });
            data.evidence.fieldMappings.push({ ...target, target: 'ttl', operation: ttlMode === 'mapped' ? 'copy' : 'constant',
                inputs: ttlMode === 'mapped' ? [reference] : [], constant: 30,
                examples: [30, 10].slice(0, ttlMode === 'mapped' ? 2 : 1).map(ttl => ({
                    inputs: ttlMode === 'mapped' ? [value(ttl)] : [], output: value(ttl),
                })) });
        }
        data.inventory.semantics.push({ id: 'retention', kind: 'expiration', required: true,
            datasets: ['orders'], expirationBasis: ttlMode === 'mapped' ? 'fixed' : 'sliding' });
        data.evidence.behaviorDecisions = [{ semantic: 'retention', action: 'preserve',
            rationale: 'Source retention', implementation: 'Same-item retention replay', examples: [{
                ...target, operation: 'ttl-relative', expected: { equivalent: true },
                input: { backfill: { exampleIndex: 0, lastModifiedSeconds: 100, sourceExpiresAtSeconds: 130 },
                    update: { exampleIndex: 1, lastModifiedSeconds: 120, sourceExpiresAtSeconds: ttlMode === 'mapped' ? 130 : 150 } },
            }] }];
        const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
        assert.doesNotThrow(validate);
        for (const entry of cases) {
            const original = structuredClone(entry.sources.orders);
            for (const change of [{ _id: { $oid: '507f1f77bcf86cd799439012' } }, { tenant: 'b' }, { region: 'west' },
                { _id: { $oid: '507f1f77bcf86cd799439012' }, tenant: 'b' }]) {
                entry.sources.orders = { ...original, ...change };
                assert.throws(validate, /target route does not match/u, ttlMode);
            }
            entry.sources.orders = structuredClone(original);
            delete entry.sources.orders.region;
            assert.throws(validate, /target route does not match/u, ttlMode);
            delete entry.item.region;
            assert.throws(validate, /same target item/u);
            entry.sources.orders.region = entry.item.region = null;
            delete entry.sources;
            assert.throws(validate, /requires source records/u, ttlMode);
            entry.sources = { orders: original };
        }
        for (const state of [missing, value(null), value(42)]) {
            for (const entry of cases) {
                if (state.state === 'missing') {
                    delete entry.sources.orders.tenant;
                    delete entry.item.tenant;
                } else {
                    entry.sources.orders.tenant = entry.item.tenant = state.value;
                }
            }
            assert.throws(validate, /missing required target field|declared target type/u, ttlMode);
        }
        for (const entry of cases) {
            entry.sources.orders.tenant = entry.item.tenant = source.tenant;
            delete entry.sources.orders.region;
            delete entry.item.region;
        }
        assert.doesNotThrow(validate);
    }
});

test('provisioning samples allow only declared, valid root TTL overrides in enabled containers', t => {
    const data = fixture(workspace(t));
    const container = data.root.containers[0];
    const check = fields => validateSampleData(data.root, {
        sampleData: [{ containerName: container.name, items: [{ ...data.item, ...fields }] }],
    }, undefined, data.inventory);
    assert.deepEqual(check({ ttl: 0 }), []);
    container.defaultTtl = -1;
    assert.deepEqual(check({ details: { ttl: 0 } }), []);
    assert(check({ ttl: 60 }).some(error => error.path.endsWith('.ttl') && error.message.includes('declared')));
    container.entities[0].attributes.push({ target: 'ttl', type: 'number', optional: true, nullable: true, source: { generated: 'constant', type: 'number' } });
    for (const ttl of [0, 1.5, 2147483648, null]) {
        assert(check({ ttl }).some(error => error.path.endsWith('.ttl') && error.message.includes('2147483647')));
    }
    for (const fields of [{}, { ttl: 1 }, { ttl: -1 }, { ttl: 2147483647 }]) assert.deepEqual(check(fields), []);
});

test('batch evidence distinguishes null from missing components without shortening hierarchical keys', () => {
    for (const [partitionKeys, supported] of [
        [[[null], [null]], true],
        [[[missing], [missing]], true],
        [[[null], [missing]], false],
        [[['tenant', null, missing], ['tenant', null, missing]], true],
        [[['tenant', null, missing], ['tenant', missing, null]], false],
        [[['tenant'], ['tenant', missing]], false],
    ]) {
        const example = JSON.parse(JSON.stringify({ operation: 'partition-batch', input: { partitionKeys, payloadBytes: 100 } }));
        assert.deepEqual(executeBehaviorExample(example), { supported });
    }
    for (const component of [undefined, {}, { state: 'missing', value: null }, [], NaN, Infinity]) {
        assert.throws(() => executeBehaviorExample({
            operation: 'partition-batch', input: { partitionKeys: [[component]], payloadBytes: 100 },
        }), /complete routing tuples/u);
    }
    assert.throws(() => executeBehaviorExample({
        operation: 'partition-batch', input: { partitionKeys: [Array(1)], payloadBytes: 100 },
    }), /complete routing tuples/u);
});

test('optional nullable document keys pass conversion without strengthening source evidence', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    const field = data.inventory.datasets[0].fields.find(entry => entry.id === 'tenant');
    field.presence = 'unknown';
    field.nullable = null;
    Object.assign(data.entity.attributes.find(attribute => attribute.target === 'tenant'), { optional: true, nullable: true });
    data.evidence.fieldMappings.find(mapping => mapping.target === 'tenant').examples.push(
        { inputs: [missing], output: missing },
        { inputs: [value(null)], output: value(null) },
    );
    const decision = data.evidence.documentMappings[0];
    for (const state of [missing, value(null)]) {
        const example = structuredClone(decision.examples[0]);
        if (state.state === 'missing') {
            delete example.source.tenant;
            delete example.output.tenant;
        } else {
            example.source.tenant = null;
            example.output.tenant = null;
        }
        decision.examples.push(example);
    }
    refreshDocumentModel(data);
    const before = structuredClone(data.inventory);
    assert.deepEqual(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence), []);
    const sampleData = { sampleData: [{ containerName: 'Orders', items: decision.examples.map(example => example.output) }] };
    assert.deepEqual(validateSampleData(data.root, sampleData, undefined, data.inventory), []);
    assert.doesNotThrow(() => buildProvisioningArtifacts(data.root, sampleData, data.project, undefined, data.inventory));
    writeAnalysis(directory, data);
    const completion = checkPhaseCompletion(directory, 'schema-conversion');
    assert.equal(completion.complete, true, JSON.stringify(completion));
    assert.deepEqual(data.inventory, before);
});

test('v1 resumption validates originals and preserves authority, unknown details, names and ordered keys', t => {
    const directory = workspace(t);
    const project = { version: 1, name: 'legacy', sourceCode: 'parent', phases: { discovery: { status: 'not-started' } } };
    sourceFixture(directory, project);
    const manifest = path.join(directory, '.cosmosdb-migration/phases/1-discovery/preflight-manifest.json');
    const original = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    const table = original.sourceInventory.tables[0];
    table.primaryKey = ['TenantId', 'Id'];
    table.unknownNativeProperty = { preserved: ['in', 'order'] };
    fs.writeFileSync(manifest, JSON.stringify(original));
    const bytes = fs.readFileSync(manifest, 'utf8');
    const inventory = readSourceInventory(directory, project);
    assert.deepEqual(inventory.errors, []);
    assert.deepEqual(inventory.datasets[0].relational.primaryKey, ['TenantId', 'Id']);
    assert.deepEqual(inventory.datasets[0].unknownNativeProperty, table.unknownNativeProperty);
    const domains = normalizeDomains([{ name: 'Orders', tables: ['dbo.Orders'], unknown: 42 }], createSourceResolver(inventory));
    assert.deepEqual(domains[0].datasets, [inventory.datasets[0].id]);
    assert.equal(domains[0].unknown, 42);
    assert.equal(fs.readFileSync(manifest, 'utf8'), bytes);
    original.sourceInventory.tables[0].primaryKey = ['missing'];
    fs.writeFileSync(manifest, JSON.stringify(original));
    assert.match(readSourceInventory(directory, project).errors[0].message, /key structure/u);
});

test('no-DDL relational code inventory preserves exact native columns and cannot drop relational details', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    const dataset = data.inventory.datasets[0];
    data.inventory.source.engine = 'PostgreSQL';
    data.inventory.dialect = 'postgres';
    data.inventory.files[0].kind = 'code';
    dataset.kind = 'relational';
    data.evidence.documentMappings = [];
    dataset.name = '"Sales"."Orders"';
    dataset.coverage = { basis: 'code', scope: 'selected code only', complete: false, sampling: null };
    dataset.fields[0].nativeTypes = ['uuid'];
    dataset.identities[0].kind = 'primary';
    dataset.identities[0].fields = ['tenant', '_id'];
    dataset.relational = {
        name: dataset.name, identity: [{ name: 'Sales', quoted: true }, { name: 'Orders', quoted: true }],
        columns: [{ name: '_id', type: 'uuid' }, { name: 'tenant', type: 'string' }],
        primaryKey: ['tenant', '_id'], foreignKeys: [], uniqueConstraints: [], checks: [], defaults: [], indexes: [], behaviors: [],
    };
    data.inventory.sha256 = sourceFilesHash('PostgreSQL', data.inventory.files);
    writeFixture(directory, 'phases/1-discovery/preflight-manifest.json', JSON.stringify({
        version: 1, blockingIssues: [], sourceSha256: data.inventory.sha256, sourceInventory: data.inventory,
    }));
    assert.deepEqual(readSourceInventory(directory, data.project).errors, []);
    assert.equal(data.project.phases.discovery.ddlParsing, undefined);
    fs.writeFileSync(path.join(directory, 'source.ts'), 'export interface Order { _id: string; tenant: string; }\n');
    data.project.phases.discovery.schemaInventory.files = ['../source.ts'];
    data.inventory.files[0].path = 'source.ts';
    data.inventory.files[0].sha256 = fileSha256(path.join(directory, 'source.ts'));
    for (const entry of [dataset, ...dataset.fields, ...dataset.identities]) entry.evidence = ['source.ts'];
    data.model.sourceType = 'PostgreSQL';
    data.entity.identity.fields = [{ dataset: 'orders', field: 'tenant' }, { dataset: 'orders', field: '_id' }];
    data.entity.attributes[0].source = { inputs: data.entity.identity.fields, type: 'composite' };
    data.entity.attributes[1].source.type = 'uuid';
    data.item.sourceId = 'c0d09a6b-e7fa-4970-917e-745a001a2aab';
    data.item.id = resolveItemId(data.entity, data.item);
    data.evidence.fieldMappings[0].operation = 'copy';
    data.evidence.fieldMappings[0].examples = [{ inputs: [value(data.item.sourceId)], output: value(data.item.sourceId) }];
    data.evidence.identityExamples[0].cases = [{ item: data.item, id: data.item.id }];
    data.inventory.sha256 = sourceFilesHash('PostgreSQL', data.inventory.files);
    data.evidence.sourceSha256 = data.inventory.sha256;
    data.evidence.domainSha256.Orders = modelHash(data.model);
    data.root = mergeCosmosModels(data.models, { databaseName: 'app', capacityMode: 'serverless' }).model;
    writeAnalysis(directory, data);
    assert.equal(checkPhaseCompletion(directory, 'schema-conversion').complete, true);
    data.entity.identity.fields.reverse();
    data.evidence.domainSha256.Orders = modelHash(data.model);
    assert.match(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence)[0].message, /primary-key order/u);
    data.entity.identity.fields.reverse();
    const invalid = structuredClone(data.inventory);
    invalid.datasets[0].identities[0].fields.reverse();
    assert.throws(() => validateSourceContract(invalid), /order/u);
    invalid.datasets[0].identities[0].fields.reverse();
    delete invalid.datasets[0].relational;
    assert.throws(() => validateSourceContract(invalid), /cannot be dropped/u);
    invalid.datasets[0].kind = 'document';
    invalid.files[0].path = 'selected.sql'; invalid.files[0].kind = 'metadata';
    assert.throws(() => validateSourceContract(invalid), /relabeled/u);
});

test('typed relational foreign keys retain exact ordered endpoints and cannot be fabricated', t => {
    const directory = workspace(t);
    const data = fixture(directory, 'postgres');
    const dataset = data.inventory.datasets[0];
    dataset.kind = 'relational';
    data.inventory.dialect = 'postgres';
    dataset.relational = {
        name: dataset.name, identity: [{ name: 'native', quoted: false }, { name: 'orders', quoted: false }],
        columns: [{ name: '_id', type: 'ObjectId' }, { name: 'tenant', type: 'string' }],
        primaryKey: ['tenant', '_id'], foreignKeys: [{
            name: 'self-reference', columns: ['tenant', '_id'], referencedTable: 'native.orders', referencedColumns: ['tenant', '_id'],
        }], uniqueConstraints: [], checks: [], defaults: [], indexes: [], behaviors: [],
    };
    dataset.identities[0].kind = 'primary';
    dataset.identities[0].fields = ['tenant', '_id'];
    data.inventory.relationships = [{
        id: 'self-reference', kind: 'foreign-key', constraintName: 'self-reference',
        from: { dataset: 'orders', fields: ['tenant', '_id'] }, to: { dataset: 'orders', fields: ['tenant', '_id'] }, evidence: [sourcePath],
    }];
    const persist = () => writeFixture(directory, 'phases/1-discovery/preflight-manifest.json', JSON.stringify({
        version: 1, sourceSha256: data.inventory.sha256, sourceInventory: data.inventory, blockingIssues: [],
    }));
    persist();
    assert.deepEqual(readSourceInventory(directory, data.project).errors, []);
    data.inventory.relationships[0].to.fields.reverse();
    persist();
    assert.match(readSourceInventory(directory, data.project).errors[0].message, /exact ordered relationship/u);
    data.inventory.relationships[0].to.fields.reverse();
    dataset.relational.foreignKeys = [];
    persist();
    assert.match(readSourceInventory(directory, data.project).errors[0].message, /exact native constraint/u);
});

test('source-neutral ownership, identity order and root agreement remain enforced', t => {
    const data = fixture(workspace(t));
    const validate = () => validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence);
    assert.deepEqual(validate(), []);
    data.entity.attributes.pop();
    data.evidence.domainSha256.Orders = modelHash(data.model);
    assert.match(validate()[0].message, /omits source column/u);
});

test('schema-only analysis needs neither invented application details nor SDK evidence or mapped domains', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    const analysis = data.project.phases.discovery.applicationAnalysis;
    analysis.codebaseAvailable = false;
    delete analysis.language;
    delete analysis.projectType;
    delete analysis.databaseAccess;
    data.project.phases.assessment.domains[0].isMapped = false;
    writeAnalysis(directory, data);
    for (const phase of ['preflight', 'discovery', 'assessment', 'schema-conversion']) {
        const result = checkPhaseCompletion(directory, phase);
        assert.equal(result.complete, true, JSON.stringify(result));
    }
    const discovery = JSON.parse(fs.readFileSync(path.join(directory, '.cosmosdb-migration/phases/1-discovery/discovery-manifest.json')));
    assert.equal(discovery.sdkCompatibility, undefined);
    const report = fs.readFileSync(path.join(directory, '.cosmosdb-migration/phases/1-discovery/discovery-report.md'), 'utf8');
    discovery.patterns = [{ id: 'R001', kind: 'read', datasets: ['orders'], sourcePaths: [], tps: null,
        evidence: 'user-declared', declaration: 'Look up an order by its known identity.', operation: 'Point read' }];
    discovery.noObservedAccess = [];
    assert.deepEqual(validateSourceReport(report, discovery, data.inventory, 'discovery'), []);
    delete discovery.patterns[0].declaration;
    assert.match(validateSourceReport(report, discovery, data.inventory, 'discovery')[0].message, /workload statement/u);
    assert.equal(selectSchemaConversionDomains(data.project).selectedDomains.length, 1);
    assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, false);
    assert.match(checkCodeMigrationPrerequisites(directory).errors.join(' '), /Application code is unavailable/u);
    assert.equal(inspectMigrationState(directory, 'code-migration').action, 'blocked');
    delete analysis.codebaseAvailable;
    assert.throws(() => selectSchemaConversionDomains(data.project), /No mapped domains/u);
    writeFixture(directory, 'project.json', JSON.stringify(data.project));
    assert.equal(checkPhaseCompletion(directory, 'preflight').complete, false);
});

function documentFixture(t, directory = workspace(t)) {
    const data = fixture(directory);
    const dataset = data.inventory.datasets[0];
    const field = (id, path, nativeTypes, nullable = false) => ({
        id, path, nativeTypes, presence: 'optional', nullable, evidence: [sourcePath],
    });
    dataset.fields.push(
        field('details', [property('details')], ['object']),
        field('literal', [property('details'), property('a.b')], ['string']),
        field('nested', [property('details'), property('a'), property('b')], ['integer']),
        field('items', [property('details'), property('items')], ['array']),
        field('item-value', [property('details'), property('items'), { kind: 'array' }, { kind: 'array' }, property('value')], ['integer', 'null'], true),
    );
    const details = { 'a.b': 'literal', a: { b: 3 }, items: [[{ value: 1 }, {}], [{ value: null }]], unlisted: { retained: true } };
    const source = { _id: { $oid: data.item.sourceId }, tenant: 'a', details, unlistedRoot: { retained: [1, null] } };
    data.entity.attributes.push({ target: 'details', source: { dataset: 'orders', field: 'details', type: 'object' }, type: 'object', optional: true });
    data.evidence.fieldMappings.push({
        domain: 'Orders', container: 'Orders', entity: 'Order', target: 'details',
        inputs: [{ dataset: 'orders', field: 'details' }], operation: 'copy',
        examples: [{ inputs: [value(details)], output: value(structuredClone(details)) }, { inputs: [missing], output: missing }],
    });
    Object.assign(data.item, { details: structuredClone(details), unlistedRoot: structuredClone(source.unlistedRoot) });
    data.evidence.documentMappings[0].examples = [{ source, output: structuredClone(data.item) }];
    fs.writeFileSync(path.join(directory, sourcePath), JSON.stringify(source));
    data.inventory.files[0].sha256 = fileSha256(path.join(directory, sourcePath));
    data.inventory.sha256 = sourceFilesHash(data.inventory.source.engine, data.inventory.files);
    data.evidence.sourceSha256 = data.inventory.sha256;
    refreshDocumentModel(data);
    return data;
}

function refreshDocumentModel(data) {
    data.evidence.domainSha256.Orders = modelHash(data.model);
    data.root = mergeCosmosModels(data.models, { databaseName: 'app', capacityMode: 'serverless' }).model;
}

test('readable field IDs work throughout conversion while legacy opaque references remain accepted unchanged', t => {
    for (const readable of [true, false]) {
        const directory = workspace(t);
        const data = documentFixture(t, directory);
        const dataset = data.inventory.datasets[0];
        const ids = new Map(dataset.fields.map((field, index) =>
            [field.id, readable ? sourceFieldId(field.path) : `field-legacy-${index}`]));
        for (const field of dataset.fields) field.id = ids.get(field.id);
        for (const identity of dataset.identities) identity.fields = identity.fields.map(id => ids.get(id));
        for (const attribute of data.entity.attributes) attribute.source.field = ids.get(attribute.source.field);
        for (const reference of data.entity.identity.fields) reference.field = ids.get(reference.field);
        for (const mapping of data.evidence.fieldMappings) {
            for (const reference of mapping.inputs) reference.field = ids.get(reference.field);
        }
        refreshDocumentModel(data);
        writeAnalysis(directory, data);
        const inventoryFile = path.join(directory, '.cosmosdb-migration/phases/1-discovery/preflight-manifest.json');
        const original = fs.readFileSync(inventoryFile);
        const accepted = readSourceInventory(directory, data.project);
        assert.deepEqual(accepted.errors, []);
        assert.deepEqual(accepted.datasets[0].fields.map(field => field.id), [...ids.values()]);
        assert.deepEqual(resolveField(accepted.datasets[0], ids.get('literal')).path, [property('details'), property('a.b')]);
        const result = checkPhaseCompletion(directory, 'schema-conversion');
        assert.equal(result.complete, true, JSON.stringify(result));
        assert.equal(checkPhaseCompletion(directory, 'code-migration').ready, true);
        assert.deepEqual(fs.readFileSync(inventoryFile), original);
        // Labels are exact references; even an equivalent-looking path is not evaluated or treated as an alias.
        assert.throws(() => resolveField(accepted.datasets[0], '$["details"]["a.b"]'), /Unknown source field/u);
        assert.deepEqual(validateSampleData(data.root, {
            sampleData: [{ containerName: 'Orders', items: [data.item] }],
        }, undefined, accepted), []);
    }
});

test('one subtree mapping covers descendants and preserves unknown roots, nesting, array order, missing and null', t => {
    const data = documentFixture(t);
    const validate = () => validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence);
    assert.deepEqual(validate(), []);
    assert.equal(data.entity.attributes.length, 4);
    const decision = data.evidence.documentMappings[0];
    const source = decision.examples[0].source;
    const result = executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, source);
    assert.deepEqual(result.details, source.details);
    assert.deepEqual(result.unlistedRoot, source.unlistedRoot);
    result.details.items[0][0].value = 99;
    assert.equal(source.details.items[0][0].value, 1);
    delete decision.examples[0].output.unlistedRoot;
    assert.match(validate()[0].message, /Whole-document mapping example/u);
    decision.examples[0].output.unlistedRoot = structuredClone(source.unlistedRoot);
    delete data.evidence.documentMappings;
    assert.match(validate()[0].message, /whole-document preservation evidence/u);
});

test('document aliases cover nested source fields without crediting scalar or unknown parents', t => {
    const data = documentFixture(t);
    const parent = data.inventory.datasets[0].fields.find(field => field.id === 'details');
    const attribute = data.entity.attributes.find(entry => entry.target === 'details');
    parent.nativeTypes = ['document'];
    attribute.source.type = 'document';
    refreshDocumentModel(data);
    const inventory = structuredClone(data.inventory);
    assert.deepEqual(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence), []);
    assert.deepEqual(data.inventory, inventory);
    for (const type of ['string', 'unknown']) {
        parent.nativeTypes = [type];
        attribute.source.type = type;
        refreshDocumentModel(data);
        assert.match(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence)[0].message, /omits source column/u);
    }
});

test('document aliases support recursive native conversions without changing unknown properties or input values', t => {
    const data = documentFixture(t);
    const dataset = data.inventory.datasets[0];
    const parent = dataset.fields.find(field => field.id === 'details');
    parent.nativeTypes = ['document'];
    dataset.fields.push({ id: 'native-date', path: [...parent.path, property('events'), { kind: 'array' }, property('at')],
        nativeTypes: ['BSON Date'], presence: 'optional', nullable: true, evidence: [sourcePath] });
    const mapping = data.evidence.fieldMappings.find(entry => entry.target === 'details');
    mapping.conversions = [{ field: 'native-date', operation: 'date-iso8601' }];
    const input = { events: [{ at: { $date: '2026-01-01T00:00:00.000Z' } }, {}, { at: null }], extra: { retained: [1, null] } };
    const before = structuredClone(input);
    assert.deepEqual(executeFieldMapping(mapping, [value(input)], data.inventory),
        value({ events: [{ at: '2026-01-01T00:00:00.000Z' }, {}, { at: null }], extra: { retained: [1, null] } }));
    assert.deepEqual(input, before);
    assert.deepEqual(executeFieldMapping(mapping, [missing], data.inventory), missing);
    assert.deepEqual(executeFieldMapping(mapping, [value(null)], data.inventory), value(null));
    for (const type of ['string', 'unknown']) {
        parent.nativeTypes = [type];
        assert.throws(() => executeFieldMapping(mapping, [value(input)], data.inventory), /Subtree conversions require an object or array source/u);
    }
});

test('earlier conversion checkpoints without the preservation contract become stale', t => {
    const directory = workspace(t);
    const data = fixture(directory);
    writeAnalysis(directory, data);
    const manifest = structuredClone(data.project.freshness['schema-conversion']);
    manifest.inputs = manifest.inputs.filter(input => input.id !== 'document-mapping-contract');
    const result = validateFreshnessManifest(directory, data.project, 'schema-conversion', manifest);
    assert.equal(result.freshness, 'stale');
    assert(result.staleInputs.some(input => input.id === 'document-mapping-contract'));
});

test('flattened document projections require an evidenced benefit and migration tradeoffs', t => {
    const data = documentFixture(t);
    const mapping = { domain: 'Orders', container: 'Orders', entity: 'Order', target: 'lookupKey',
        inputs: [{ dataset: 'orders', field: 'literal' }], operation: 'copy',
        examples: [{ inputs: [value('literal')], output: value('literal') }, { inputs: [missing], output: missing }] };
    data.entity.attributes.push({ target: 'lookupKey', source: { dataset: 'orders', field: 'literal', type: 'string' }, type: 'string', optional: true });
    data.evidence.fieldMappings.push(mapping);
    const decision = data.evidence.documentMappings[0];
    decision.examples[0].output.lookupKey = 'literal';
    refreshDocumentModel(data);
    const validate = () => validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence);
    assert.match(validate()[0].message, /benefit/u);
    decision.mode = 'reshape';
    assert.match(validate()[0].message, /benefit/u);
    decision.justification = {
        benefit: 'performance',
        rationale: 'Route the declared lookup workload by its stable key rather than querying every partition.',
        evidence: ['.cosmosdb-migration/phases/1-discovery/access-patterns/access-patterns.md#R001'],
        tradeoffs: 'Duplicates the routing key and changes the write contract; verify its distribution before adoption.',
    };
    assert.deepEqual(validate(), []);
    decision.justification.evidence = ['not-reviewed.txt'];
    assert.match(validate()[0].message, /benefit/u);
});

test('only a justified projection can omit known and unknown document properties', t => {
    const data = documentFixture(t);
    const authority = data.evidence.documentMappings[0];
    const source = authority.examples[0].source;
    const original = structuredClone(source);
    const justification = { benefit: 'performance', rationale: 'Route reverse lookups by tenant.',
        evidence: [sourcePath], tradeoffs: 'Derived membership needs reconciliation.' };
    Object.assign(authority, { mode: 'reshape', justification });
    const container = structuredClone(data.model.containers[0]);
    container.name = 'OrdersByTenant';
    const entity = container.entities[0];
    entity.name = 'OrderMembership';
    entity.docType = 'orderMembership';
    entity.attributes = entity.attributes.filter(attribute => attribute.target !== 'details');
    data.model.containers.push(container);
    const target = { domain: 'Orders', container: container.name, entity: entity.name };
    const mappings = data.evidence.fieldMappings.filter(mapping => mapping.target !== 'details')
        .map(mapping => ({ ...structuredClone(mapping), ...target }));
    data.evidence.fieldMappings.push(...mappings);
    const { sourceId, tenant } = data.item;
    const output = { sourceId, tenant, docType: entity.docType };
    output.id = resolveItemId(entity, output);
    const decision = { ...target, mode: 'projection', justification, examples: [{ source, output }] };
    data.evidence.documentMappings.push(decision);
    data.evidence.identityExamples.push({ ...target, cases: [{ item: output, id: output.id }] });
    data.evidence.sourceDispositions = [{ sourceDataset: 'orders', domain: 'Orders', targets: [
        { domain: 'Orders', container: 'Orders', entity: 'Order', kind: 'authoritative' },
        { ...target, kind: 'projection' },
    ] }];
    refreshDocumentModel(data);
    assert.deepEqual(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence), []);
    assert.deepEqual(source, original);
    assert.deepEqual(authority.examples[0].output.details, original.details);
    assert.deepEqual(authority.examples[0].output.unlistedRoot, original.unlistedRoot);
    assert.throws(() => executeDocumentMapping(data.inventory, entity, mappings, decision,
        { ...source, _etag: 'unmapped' }), /collides/u);
    const validate = () => validateMappingEvidence(data.inventory, data.models, data.evidence, new Map([['orders', 'Orders']]));
    authority.mode = 'preserve';
    assert.throws(validate, /across targets/u);
    authority.mode = 'reshape';
    delete decision.justification;
    assert.throws(validate, /evidenced Cosmos DB benefit/u);
    decision.justification = justification;
    for (const kind of ['authoritative', 'embedded', 'consolidated']) {
        data.evidence.sourceDispositions[0].targets[1].kind = kind;
        assert.throws(validate, /projection-only target disposition/u);
    }
    delete data.evidence.sourceDispositions;
    assert.throws(validate, /projection-only target disposition/u);
});

test('whole-document mapping rejects metadata collisions instead of silently losing source values', t => {
    const data = documentFixture(t);
    const decision = data.evidence.documentMappings[0];
    for (const name of ['id', 'docType', '_etag', 'sourceId']) {
        const source = { ...decision.examples[0].source, [name]: 'must-not-be-lost' };
        assert.throws(() => executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, source), /collides|overwrite/u);
    }
});

test('preserved whole-document examples still enforce exact item and partition-key byte limits', t => {
    const data = documentFixture(t);
    const decision = data.evidence.documentMappings[0];
    const source = structuredClone(decision.examples[0].source);
    const run = () => executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, source, {
        partitionKeys: data.model.containers[0].partitionKeys,
    });
    const limit = 2 * 1024 * 1024;
    source.extraLarge = 'x'.repeat(limit - Buffer.byteLength(JSON.stringify(run()), 'utf8') - Buffer.byteLength(',"extraLarge":""', 'utf8'));
    assert.equal(Buffer.byteLength(JSON.stringify(run()), 'utf8'), limit);
    source.extraLarge += 'x';
    assert.throws(run, /2 MiB/u);
    delete source.extraLarge;
    source.tenant = 'x'.repeat(2048);
    assert.equal(run().tenant.length, 2048);
    source.tenant += 'x';
    assert.throws(run, /partition-key limit/u);
});

test('native subtree conversions retain structure and unknown properties while normalizing dates and exact decimals', t => {
    const data = documentFixture(t);
    const dataset = data.inventory.datasets[0];
    const parent = dataset.fields.find(field => field.id === 'details');
    for (const [id, name, type] of [['date', 'at', 'BSON Date'], ['amount', 'amount', 'BSON Decimal128']]) {
        dataset.fields.push({ id, path: [...parent.path, property('events'), { kind: 'array' }, property(name)],
            nativeTypes: [type], presence: 'optional', nullable: true, evidence: [sourcePath] });
    }
    const input = { events: [{ at: { $date: '2025-01-01T00:00:00.000Z' }, amount: { $numberDecimal: '12345678901234567890.0010' } }, {}, { at: null }], extra: ['retained'] };
    const output = { events: [{ at: '2025-01-01T00:00:00.000Z', amount: '12345678901234567890.0010' }, {}, { at: null }], extra: ['retained'] };
    const mapping = data.evidence.fieldMappings.find(entry => entry.target === 'details');
    mapping.conversions = [{ field: 'date', operation: 'date-iso8601' }, { field: 'amount', operation: 'extended-json-string' }];
    const original = structuredClone(input);
    assert.deepEqual(executeFieldMapping(mapping, [value(input)], data.inventory), value(output));
    assert.deepEqual(input, original);
    mapping.conversions.push({ field: 'date', operation: 'date-iso8601' });
    assert.throws(() => executeFieldMapping(mapping, [value(input)], data.inventory), /overlap/u);
    assert.deepEqual(executeMapping('date-iso8601', [value({ $date: { $numberLong: '0' } })]), value('1970-01-01T00:00:00.000Z'));
    for (const date of ['2025-02-31T00:00:00.000Z', '2025-01-01T00:00:00.0001Z', { $numberLong: '8640000000000001' }]) {
        assert.throws(() => executeMapping('date-iso8601', [value({ $date: date })]), /Date/u);
    }
});

test('native string identities retain compatible source IDs and reject unsafe or oversized values', t => {
    const data = fixture(workspace(t));
    data.entity.identity.encoding = 'native-string';
    data.inventory.datasets[0].fields[0].nativeTypes = ['string'];
    data.entity.attributes[0].source.type = 'string';
    data.entity.attributes[1].source.type = 'string';
    assert.deepEqual(validateCosmosModel(data.model), []);
    assert.equal(resolveItemId(data.entity, { ...data.item, sourceId: 'original-key' }), 'original-key');
    for (const id of ['', 'bad/id', 'bad\\id', 'bad?id', 'bad#id', 'trailing ', 'x'.repeat(1024), '\u00e9'.repeat(512)]) {
        assert.throws(() => resolveItemId(data.entity, { ...data.item, sourceId: id }), /identity|limit/u);
    }
    assert.equal(resolveItemId(data.entity, { ...data.item, sourceId: 'x'.repeat(1023) }).length, 1023);
});

function nativeDocumentFixture(t, encoding = 'native-string', rename = false) {
    const directory = workspace(t);
    const data = fixture(directory);
    const type = encoding === 'objectid-hex' ? 'ObjectId' : encoding === 'native-uuid' ? 'uuid' : 'string';
    const original = encoding === 'objectid-hex' ? { $oid: '507F1F77BCF86CD799439011' }
        : encoding === 'native-uuid' ? 'C56A4180-65AA-42EC-A945-5FD21DEC0538' : 'original-key';
    const source = { _id: original, tenant: 'a', extra: { retained: true } };
    data.inventory.datasets[0].fields[0].nativeTypes = [type];
    data.entity.identity.encoding = encoding;
    if (rename) data.entity.identity.sourceKey = 'rename';
    const idAttribute = data.entity.attributes[0];
    idAttribute.source.type = type;
    idAttribute.isPartitionKey = true;
    data.entity.attributes[2].isPartitionKey = false;
    data.model.containers[0].partitionKeys = [{ path: '/id' }];
    data.entity.attributes[1] = {
        target: '_id', type: encoding === 'objectid-hex' ? 'object' : 'string',
        source: { ...idAttribute.source },
    };
    data.evidence.fieldMappings[0] = {
        domain: 'Orders', container: 'Orders', entity: 'Order', target: '_id',
        inputs: [{ dataset: 'orders', field: '_id' }], operation: 'copy',
        examples: [{ inputs: [value(original)], output: value(structuredClone(original)) }],
    };
    data.item = { _id: structuredClone(original), tenant: 'a', extra: { retained: true }, docType: 'order',
        id: encodeSourceIdentity(data.entity, [original]) };
    if (rename) {
        data.entity.attributes.splice(1, 1);
        data.evidence.fieldMappings.shift();
        delete data.item._id;
    }
    data.evidence.identityExamples[0].cases = [{ item: data.item, id: data.item.id }];
    data.evidence.documentMappings[0].examples = [{ source, output: structuredClone(data.item) }];
    fs.writeFileSync(path.join(directory, sourcePath), JSON.stringify(source));
    data.inventory.files[0].sha256 = fileSha256(path.join(directory, sourcePath));
    data.inventory.sha256 = sourceFilesHash(data.inventory.source.engine, data.inventory.files);
    data.evidence.sourceSha256 = data.inventory.sha256;
    refreshDocumentModel(data);
    return data;
}

test('direct document identities retain source values and permit an explicit lossless root-key rename', t => {
    for (const encoding of ['native-string', 'native-uuid', 'objectid-hex']) for (const rename of [false, true]) {
        const data = nativeDocumentFixture(t, encoding, rename);
        assert.deepEqual(validateCosmosModel(data.model), []);
        assert.deepEqual(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence), []);
        const decision = data.evidence.documentMappings[0];
        const original = structuredClone(decision.examples[0].source);
        const output = executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, original, {
            partitionKeys: data.model.containers[0].partitionKeys,
        });
        assert.equal(Object.hasOwn(output, '_id'), !rename);
        assert.equal(output.id, encoding === 'objectid-hex' ? original._id.$oid.toLowerCase() : original._id);
        assert.deepEqual(output.extra, original.extra);
        assert.deepEqual(original, decision.examples[0].source);
        assert.deepEqual(validateSampleData(data.root, { sampleData: [{ containerName: 'Orders', items: [output] }] }, undefined, data.inventory), []);
        decision.examples[0].output.id = 'incorrect';
        assert.match(validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence)[0].message, /Whole-document/u);
    }
});

test('ObjectId conversion rejects malformed values and direct identity rejects mixed or mismatched native types', t => {
    const data = nativeDocumentFixture(t, 'objectid-hex');
    for (const input of [{ $oid: 'not-an-objectid' }, { $oid: '507f1f77bcf86cd799439011', extra: true }, {}, 42]) {
        assert.throws(() => encodeSourceIdentity(data.entity, [input]), /ObjectId/u);
    }
    const dataset = data.inventory.datasets[0];
    dataset.fields[0].nativeTypes.push('string');
    assert.throws(() => directIdentityField(data.entity, dataset), /Mixed or unknown/u);
    dataset.fields[0].nativeTypes = ['string'];
    assert.throws(() => directIdentityField(data.entity, dataset), /evidenced native source type/u);
});

test('source-key renaming cannot bypass preservation of composite, relational, nested, or nullable identities', t => {
    const data = nativeDocumentFixture(t, 'native-string', true);
    const dataset = data.inventory.datasets[0];
    data.entity.identity.encoding = 'typed-hex-v1';
    assert(validateCosmosModel(data.model).some(error => /direct identity/u.test(error.message)));
    assert.throws(() => directIdentityField(data.entity, dataset), /direct, lossless/u);
    data.entity.identity.encoding = 'native-string';
    data.entity.identity.fields.push({ dataset: 'orders', field: 'tenant' });
    assert.throws(() => directIdentityField(data.entity, dataset), /one field/u);
    data.entity.identity.fields.pop();
    dataset.kind = 'relational';
    assert.throws(() => directIdentityField(data.entity, dataset), /root document identity/u);
    dataset.kind = 'document';
    dataset.fields[0].path = [property('nested'), property('_id')];
    assert.throws(() => directIdentityField(data.entity, dataset), /root document identity/u);
    dataset.fields[0].path = [property('_id')];
    dataset.fields[0].nullable = true;
    assert.throws(() => directIdentityField(data.entity, dataset), /required and non-null/u);
    dataset.fields[0].nullable = false;
    const source = { ...data.evidence.documentMappings[0].examples[0].source, id: 'existing-business-value' };
    assert.throws(() => executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, data.evidence.documentMappings[0], source), /collides/u);
});

test('native-string IDs are checked against the source rather than a re-encoded natural-key copy', t => {
    const data = nativeDocumentFixture(t);
    const mapping = data.evidence.fieldMappings[0];
    mapping.operation = 'json-string';
    mapping.examples[0].output = value(JSON.stringify(mapping.examples[0].inputs[0].value));
    const decision = data.evidence.documentMappings[0];
    assert.throws(() => executeDocumentMapping(data.inventory, data.entity, data.evidence.fieldMappings, decision, decision.examples[0].source), /original source key/u);
});

test('shared containers detect identity collisions and can preserve source namespaces in partition routing', t => {
    const data = nativeDocumentFixture(t, 'native-string', true);
    const otherDataset = structuredClone(data.inventory.datasets[0]);
    otherDataset.id = 'other';
    otherDataset.name = 'native.other';
    data.inventory.datasets.push(otherDataset);
    data.project.phases.assessment.domains[0].datasets.push('other');
    const other = structuredClone(data.entity);
    other.name = 'OtherOrder';
    other.docType = 'otherOrder';
    other.sourceDataset = 'other';
    other.identity.fields[0].dataset = 'other';
    for (const attribute of other.attributes) attribute.source.dataset = 'other';
    data.model.containers[0].entities.push(other);
    const otherItem = { ...data.item, docType: other.docType };
    data.evidence.identityExamples.push({ domain: 'Orders', container: 'Orders', entity: other.name, cases: [{ item: otherItem, id: otherItem.id }] });
    data.evidence.documentMappings.push({ ...structuredClone(data.evidence.documentMappings[0]), entity: other.name,
        examples: [{ source: structuredClone(data.evidence.documentMappings[0].examples[0].source), output: otherItem }] });
    const otherMappings = structuredClone(data.evidence.fieldMappings);
    for (const mapping of otherMappings) {
        mapping.entity = other.name;
        for (const input of mapping.inputs) input.dataset = 'other';
    }
    data.evidence.fieldMappings.push(...otherMappings);
    refreshDocumentModel(data);
    const validate = () => validateConversionEvidence(data.project, data.inventory, data.models, data.root, data.evidence);
    assert.match(validate()[0].message, /identities collide/u);
    data.model.containers[0].partitionKeys = [{ path: '/docType' }, { path: '/id' }];
    for (const entity of [data.entity, other]) {
        entity.attributes.push({ target: 'docType', source: { generated: 'constant', type: 'string' }, type: 'string', isPartitionKey: true });
        data.evidence.fieldMappings.push({
            domain: 'Orders', container: 'Orders', entity: entity.name, target: 'docType', inputs: [], operation: 'constant',
            constant: entity.docType, examples: [{ inputs: [], output: value(entity.docType) }],
        });
    }
    refreshDocumentModel(data);
    assert.deepEqual(validate(), []);

    data.model.containers[0].partitionKeys = [{ path: '/tenant' }];
    for (const dataset of data.inventory.datasets) {
        Object.assign(dataset.fields.find(field => field.id === 'tenant'), { presence: 'optional', nullable: true });
    }
    for (const entity of [data.entity, other]) {
        for (const attribute of entity.attributes) {
            delete attribute.isPartitionKey;
            if (attribute.target === 'tenant') Object.assign(attribute, { isPartitionKey: true, optional: true, nullable: true });
        }
    }
    for (const mapping of data.evidence.fieldMappings.filter(entry => entry.target === 'tenant')) {
        mapping.examples.push({ inputs: [missing], output: missing }, { inputs: [value(null)], output: value(null) });
    }
    const [first, second] = data.evidence.documentMappings.map(decision => decision.examples[0]);
    first.source.tenant = null;
    first.output.tenant = null;
    delete second.source.tenant;
    delete second.output.tenant;
    refreshDocumentModel(data);
    assert.deepEqual(validate(), []);
    second.source.tenant = null;
    second.output.tenant = null;
    assert.match(validate()[0].message, /identities collide/u);
    for (const example of [first, second]) {
        delete example.source.tenant;
        delete example.output.tenant;
    }
    assert.match(validate()[0].message, /identities collide/u);
});

function relationshipSampleFixture(t) {
    const data = nativeDocumentFixture(t, 'objectid-hex', true);
    const childDataset = structuredClone(data.inventory.datasets[0]);
    childDataset.id = 'children';
    childDataset.name = 'native.children';
    childDataset.fields.push({ id: 'parent', path: [property('parent')], nativeTypes: ['ObjectId'],
        presence: 'required', nullable: false, evidence: [sourcePath] });
    data.inventory.datasets.push(childDataset);
    data.inventory.relationships.push({
        id: 'child-parent', kind: 'reference', from: { dataset: 'children', fields: ['parent'] },
        to: { dataset: 'orders', fields: ['_id'] }, evidence: [sourcePath],
    });
    const child = structuredClone(data.entity);
    child.name = 'Child';
    child.docType = 'child';
    child.sourceDataset = 'children';
    child.identity.fields[0].dataset = 'children';
    for (const attribute of child.attributes) attribute.source.dataset = 'children';
    child.attributes.push({ target: 'parent', source: { dataset: 'children', field: 'parent', type: 'ObjectId' }, type: 'object' });
    child.relationships = [{ targetEntity: data.entity.name, sourceRelationship: 'child-parent', type: 'one-to-one', strategy: 'reference' }];
    data.root.containers.push({ ...structuredClone(data.model.containers[0]), name: 'Children', entities: [child] });
    const item = { id: '507f1f77bcf86cd799439012', tenant: 'a', docType: 'child',
        parent: { $oid: data.item.id.toUpperCase() } };
    const samples = { sampleData: [{ containerName: 'Orders', items: [data.item] }, { containerName: 'Children', items: [item] }] };
    return { data, child, item, samples };
}

test('reference samples resolve a renamed ObjectId key against retained native reference values', t => {
    const { data, item, samples } = relationshipSampleFixture(t);
    assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
    item.parent.$oid = item.id;
    assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error => /no order sample matching/u.test(error.message)));
});

test('containment references require corresponding keys and matching standalone samples', t => {
    for (const composite of [false, true]) {
        const { data, child, item, samples } = relationshipSampleFixture(t);
        const parent = data.root.containers[0].entities[0];
        parent.relationships = [{ ...child.relationships[0], targetEntity: child.name, type: 'one-to-many' }];
        delete child.relationships;
        const relationship = data.inventory.relationships[0];
        const fromFields = composite ? ['_id', 'tenant'] : ['_id'];
        const toFields = composite ? ['parent', 'tenant'] : ['parent'];
        Object.assign(relationship, {
            kind: 'containment',
            from: { dataset: 'orders', fields: fromFields },
            to: { dataset: 'children', fields: toFields },
        });
        assert.doesNotThrow(() => validateSourceContract(data.inventory));
        const before = structuredClone(samples);
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
        assert.deepEqual(samples, before);

        item.parent.$oid = item.id;
        assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error => /no child sample matching/u.test(error.message)));
        item.parent.$oid = data.item.id;
        if (composite) {
            item.tenant = 'other-tenant';
            assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error => /no child sample matching/u.test(error.message)));
            item.tenant = data.item.tenant;
        }
        for (const [from, to] of [[[], []], [fromFields, []], [[], toFields], [fromFields, [...toFields, '_id']]]) {
            relationship.from.fields = from;
            relationship.to.fields = to;
            assert.doesNotThrow(() => validateSourceContract(data.inventory));
            assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), [{
                path: '$.sampleData',
                message: 'Containment without explicit reference keys requires embedding',
            }]);
        }
    }
});

test('absent native references require permission from both the target attribute and source field', t => {
    for (const state of ['missing', 'null']) {
        const { data, child, item, samples } = relationshipSampleFixture(t);
        const attribute = child.attributes.find(entry => entry.target === 'parent');
        const field = data.inventory.datasets[1].fields.find(entry => entry.id === 'parent');
        Object.assign(attribute, { optional: true, nullable: true });
        Object.assign(field, { presence: 'optional', nullable: true });
        if (state === 'missing') delete item.parent;
        else item.parent = null;
        const before = structuredClone(samples);
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
        assert.deepEqual(samples, before);

        Object.assign(field, { presence: 'required', nullable: false });
        assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error => /no order sample matching/u.test(error.message)));
        Object.assign(field, { presence: 'unknown', nullable: null });
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);

        Object.assign(attribute, { optional: false, nullable: false });
        assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error =>
            error.path.endsWith('.parent') && /required|JSON type/u.test(error.message)));
        Object.assign(attribute, { optional: true, nullable: true });
        item.parent = { $oid: item.id };
        assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error => /no order sample matching/u.test(error.message)));
        item.parent = { $oid: data.item.id };
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
    }
});

test('only wholly absent composite references skip parent matching', t => {
    const { data, child, item, samples } = relationshipSampleFixture(t);
    data.inventory.relationships[0].from.fields = ['parent', 'tenant'];
    data.inventory.relationships[0].to.fields = ['_id', 'tenant'];
    for (const target of ['parent', 'tenant']) {
        Object.assign(child.attributes.find(entry => entry.target === target), { optional: true, nullable: true });
        Object.assign(data.inventory.datasets[1].fields.find(entry => entry.id === target), { presence: 'optional', nullable: true });
    }
    const parent = structuredClone(item.parent);
    assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
    for (const [parentValue, tenantValue] of [[undefined, undefined], [null, null], [undefined, null]]) {
        delete item.parent;
        delete item.tenant;
        if (parentValue !== undefined) item.parent = parentValue;
        if (tenantValue !== undefined) item.tenant = tenantValue;
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
    }
    for (const [parentValue, tenantValue] of [[parent, undefined], [null, 'a'], [undefined, 'a']]) {
        delete item.parent;
        delete item.tenant;
        if (parentValue !== undefined) item.parent = parentValue;
        if (tenantValue !== undefined) item.tenant = tenantValue;
        assert(validateSampleData(data.root, samples, undefined, data.inventory).some(error => /no order sample matching/u.test(error.message)));
    }
});

test('relationship samples use direct natural keys rather than derived input lineage', t => {
    for (const strategy of ['reference', 'embed']) {
        const { data, child, item, samples } = relationshipSampleFixture(t);
        const relationship = child.relationships[0];
        relationship.strategy = strategy;
        if (strategy === 'embed') {
            relationship.targetProperty = 'parentSnapshot';
            item.parentSnapshot = structuredClone(data.item);
        }
        child.attributes.push({
            target: 'lookupTuple', type: 'array',
            source: { inputs: [{ dataset: 'children', field: 'parent' }, { dataset: 'children', field: 'tenant' }], type: 'tuple' },
        });
        item.lookupTuple = [structuredClone(item.parent), item.tenant];
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);

        item.parent.$oid = item.id;
        const mismatch = validateSampleData(data.root, samples, undefined, data.inventory);
        assert.equal(mismatch.length, 1);
        assert.match(mismatch[0].message, strategy === 'reference' ? /no order sample matching/u : /does not match relationship/u);

        item.parent.$oid = data.item.id;
        child.attributes = child.attributes.filter(attribute => attribute.target !== 'parent');
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), [{
            path: '$.sampleData',
            message: 'Entity Child must map native.children.parent to exactly one natural-key field.',
        }]);
    }
});

test('ObjectId relationship samples compare lossless mapping representations without changing stored values', t => {
    const operations = [
        ['json-string', 'copy'],
        ['copy', 'json-string'],
        ['json-string', 'extended-json-string'],
        ['extended-json-string', 'json-string'],
        ['json-string', 'json-string'],
    ];
    for (const strategy of ['reference', 'embed']) for (const [sourceOperation, targetOperation] of operations) {
        const { data, child, item, samples } = relationshipSampleFixture(t);
        const parentDataset = data.inventory.datasets[0];
        parentDataset.fields.push({
            ...structuredClone(parentDataset.fields[0]), id: 'lookupKey', path: [property('lookupKey')],
        });
        data.inventory.relationships[0].to.fields = ['lookupKey'];
        const parent = data.root.containers[0].entities[0];
        parent.attributes.push({
            target: 'lookupKey', source: { dataset: 'orders', field: 'lookupKey', type: 'ObjectId' },
            type: targetOperation === 'copy' ? 'object' : 'string',
        });
        data.item.lookupKey = executeMapping(targetOperation, [value({ $oid: data.item.id })]).value;
        child.attributes.find(attribute => attribute.target === 'parent').type = sourceOperation === 'copy' ? 'object' : 'string';
        item.parent = executeMapping(sourceOperation, [value(item.parent)]).value;
        const relationship = child.relationships[0];
        relationship.strategy = strategy;
        if (strategy === 'embed') {
            relationship.targetProperty = 'parentSnapshot';
            item.parentSnapshot = structuredClone(data.item);
        }
        const before = structuredClone(samples);
        assert.deepEqual(validateSampleData(data.root, samples, undefined, data.inventory), []);
        assert.deepEqual(samples, before);

        item.parent = executeMapping(sourceOperation, [value({ $oid: item.id })]).value;
        const errors = validateSampleData(data.root, samples, undefined, data.inventory);
        assert.equal(errors.length, 1);
        assert.match(errors[0].message, strategy === 'reference' ? /no order sample matching/u : /does not match relationship/u);
    }
});

test('ObjectId relationship samples reject malformed serialized wrappers', t => {
    for (const strategy of ['reference', 'embed']) {
        const { data, child, item, samples } = relationshipSampleFixture(t);
        child.attributes.find(attribute => attribute.target === 'parent').type = 'string';
        child.relationships[0].strategy = strategy;
        if (strategy === 'embed') {
            child.relationships[0].targetProperty = 'parentSnapshot';
            item.parentSnapshot = structuredClone(data.item);
        }
        const invalidValues = [
            '{"$oid":',
            JSON.stringify({ $oid: 'not-an-objectid' }),
            JSON.stringify({ $oid: data.item.id, extra: true }),
            JSON.stringify({ $oid: 7 }),
            JSON.stringify(JSON.stringify({ $oid: data.item.id })),
            '{}', '[]', 'null',
        ];
        for (const invalid of invalidValues) {
            item.parent = invalid;
            const errors = validateSampleData(data.root, samples, undefined, data.inventory);
            assert.equal(errors.length, 1, invalid);
            assert.equal(errors[0].path, '$.sampleData', invalid);
        }
    }
});
