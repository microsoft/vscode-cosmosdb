#!/usr/bin/env node
// Purpose: Validate migration sample data against the target model and identity rules.

import fs from 'node:fs';
import path from 'node:path';
import { requireOptionValue } from './cli-arguments.mjs';
import { isMainModule } from './cli-entrypoint.mjs';
import { showHelp } from './cli-help.mjs';
import { objectIdHex, readIdentityManifest, resolveItemId, validateIdentityManifest } from './identity-mapping.mjs';
import { readPartitionKeyValue } from './partition-key-values.mjs';
import { parseJson } from './phase-summary.mjs';
import { isObjectIdSourceType, isValidTtl, splitIndexPathParts, validateCosmosModel } from './validate-cosmos-model.mjs';
import { createSourceResolver, readSourceInventory, resolveForeignKey } from './validate-source-evidence.mjs';
import { datasetKey, entitySource, sourceRefs, resolveField } from './source-contract.mjs';

const ROOT_KEYS = new Set(['sampleData']);
const ENTRY_KEYS = new Set(['containerName', 'items']);
const UNRESOLVED_VALUE = /(?:\{[^{}]+\}|<value>|\bTBD\b|\bREPLACE[_ -]?ME\b|\bTODO\b)/iu;
const MAX_ITEM_BYTES = 2 * 1024 * 1024;
const MAX_NESTING_DEPTH = 128;

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function addError(errors, jsonPath, message) {
    errors.push({ path: jsonPath, message });
}

function checkObject(value, jsonPath, allowedKeys, errors) {
    if (!isObject(value)) {
        addError(errors, jsonPath, 'must be an object');
        return false;
    }
    for (const key of Object.keys(value)) {
        if (!allowedKeys.has(key)) addError(errors, `${jsonPath}.${key}`, 'is not allowed');
    }
    return true;
}

function matchesJsonType(value, type) {
    if (type === 'null') return value === null;
    if (type === 'array') return Array.isArray(value);
    if (type === 'object') return isObject(value);
    if (type === 'integer') return Number.isInteger(value);
    return typeof value === type && (type !== 'number' || Number.isFinite(value));
}

function containsUnresolvedValue(value) {
    const pending = [value];
    while (pending.length > 0) {
        const candidate = pending.pop();
        if (typeof candidate === 'string') {
            const first = candidate.trimStart()[0];
            if (first === '{' || first === '[' || first === '"') {
                try {
                    pending.push(JSON.parse(candidate));
                    continue;
                } catch (error) {
                    if (!(error instanceof SyntaxError)) throw error;
                }
            }
            if (UNRESOLVED_VALUE.test(candidate)) return true;
        } else if (candidate !== null && typeof candidate === 'object') {
            for (const child of Object.values(candidate)) pending.push(child);
        }
    }
    return false;
}

function scanValue(value, jsonPath, errors, depth = 1, checkPlaceholders = true) {
    if ((Array.isArray(value) || isObject(value)) && depth > MAX_NESTING_DEPTH) {
        addError(errors, jsonPath, `exceeds the ${MAX_NESTING_DEPTH}-level object/array nesting limit`);
        return false;
    }
    if (checkPlaceholders && typeof value === 'string' && containsUnresolvedValue(value)) {
        addError(errors, jsonPath, 'contains an unresolved placeholder');
    }
    let withinDepthLimit = true;
    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            if (!scanValue(item, `${jsonPath}[${index}]`, errors, depth + 1, checkPlaceholders)) withinDepthLimit = false;
        });
    } else if (isObject(value)) {
        for (const [key, child] of Object.entries(value)) {
            if (!scanValue(child, `${jsonPath}.${key}`, errors, depth + 1, checkPlaceholders)) withinDepthLimit = false;
        }
    }
    return withinDepthLimit;
}

function validateId(item, entity, jsonPath, errors, mapping) {
    if (typeof item.id !== 'string' || item.id.length === 0) {
        addError(errors, `${jsonPath}.id`, 'must be a non-empty string');
        return;
    }
    if (/[\/\\?#]/u.test(item.id) || /\s$/u.test(item.id)) {
        addError(errors, `${jsonPath}.id`, 'contains a forbidden ID character or trailing whitespace');
    }
    try {
        if (resolveItemId(entity, item, mapping) !== item.id) addError(errors, `${jsonPath}.id`, 'must equal idTemplate resolved using the selected identity mapping');
    } catch (error) {
        addError(errors, `${jsonPath}.id`, error.message);
    }
}

function attributeForSource(entity, table, column, resolve) {
    const field = resolveField(table, column, table.legacy === true || !table.fields);
    const matches = entity.attributes.filter(attribute =>
        (attribute.isId !== true || entity.identity?.sourceKey === 'rename') &&
        attribute.source.inputs === undefined &&
        sourceRefs(attribute.source).some(reference =>
            datasetKey(resolve(reference.dataset)) === datasetKey(table) &&
            (attribute.source.table !== undefined ? reference.field === column : reference.field === field.id)),
    );
    if (matches.length !== 1) {
        throw new Error(`Entity ${entity.name} must map ${table.name}.${column} to exactly one natural-key field.`);
    }
    return matches[0];
}

function keyValues(entity, item, table, columns, resolve) {
    return columns.map(column => {
        const attribute = attributeForSource(entity, table, column, resolve);
        const value = item[attribute.target];
        if (value !== undefined && value !== null && isObjectIdSourceType(attribute.source.type)) {
            const nativeValue = typeof value === 'string' && value.trimStart().startsWith('{')
                ? JSON.parse(value) : value;
            return objectIdHex(nativeValue);
        }
        return value;
    });
}

function sameValues(left, right) {
    return left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
}

function relationshipEndpoints(owner, target, foreignKey, resolve) {
    const ownerTable = resolve(entitySource(owner));
    const targetTable = resolve(entitySource(target));
    const sourceEntity = datasetKey(foreignKey.table) === datasetKey(ownerTable)
        ? owner
        : datasetKey(foreignKey.table) === datasetKey(targetTable)
          ? target
          : undefined;
    const referencedEntity = datasetKey(foreignKey.referencedTable) === datasetKey(ownerTable)
        ? owner
        : datasetKey(foreignKey.referencedTable) === datasetKey(targetTable)
          ? target
          : undefined;
    if (!sourceEntity || !referencedEntity) {
        throw new Error(`Foreign-key endpoints do not match relationship ${owner.name} -> ${target.name}.`);
    }
    return { sourceEntity, referencedEntity };
}

function validateEmbeddedDocument(document, entity, jsonPath, errors) {
    if (!isObject(document)) {
        addError(errors, jsonPath, 'must be an embedded object');
        return false;
    }
    scanValue(document, jsonPath, errors);
    if (document.docType !== undefined && document.docType !== entity.docType) {
        addError(errors, `${jsonPath}.docType`, `must equal ${entity.docType} when present`);
    }
    for (const attribute of entity.attributes) {
        const attributePath = `${jsonPath}.${attribute.target}`;
        if (!Object.hasOwn(document, attribute.target)) {
            if (!attribute.optional) addError(errors, attributePath, 'is required by the embedded entity model');
        } else if (!(attribute.nullable && document[attribute.target] === null) && !matchesJsonType(document[attribute.target], attribute.type)) {
            addError(errors, attributePath, `must have JSON type ${attribute.type}`);
        }
    }
    return true;
}

function validateReferenceRelationship(
    relationship,
    owner,
    target,
    foreignKey,
    samplesByEntity,
    errors,
    resolve,
) {
    const { sourceEntity, referencedEntity } = relationshipEndpoints(owner, target, foreignKey, resolve);
    if (sourceEntity.isEmbeddedOnly === true || referencedEntity.isEmbeddedOnly === true) {
        throw new Error('Reference relationships require standalone source and target entities.');
    }
    const referencedSamples = samplesByEntity.get(referencedEntity.name) ?? [];
    for (const sample of samplesByEntity.get(sourceEntity.name) ?? []) {
        const sourceValues = keyValues(sourceEntity, sample.item, foreignKey.table, foreignKey.columns, resolve);
        const absent = sourceValues.length > 0 && sourceValues.every((value, index) => {
            if (value !== undefined && value !== null) return false;
            const column = foreignKey.columns[index];
            const attribute = attributeForSource(sourceEntity, foreignKey.table, column, resolve);
            const field = resolveField(foreignKey.table, column, foreignKey.table.legacy === true || !foreignKey.table.fields);
            return value === undefined
                ? !Object.hasOwn(sample.item, attribute.target) && attribute.optional === true && field.presence !== 'required'
                : attribute.nullable === true && field.nullable !== false;
        });
        if (absent) continue;
        const found = referencedSamples.some(candidate =>
            sameValues(
                sourceValues,
                keyValues(
                    referencedEntity,
                    candidate.item,
                    foreignKey.referencedTable,
                    foreignKey.referencedColumns,
                    resolve,
                ),
            ),
        );
        if (!found) {
            addError(
                errors,
                sample.path,
                `has no ${referencedEntity.docType} sample matching relationship ${owner.name} -> ${target.name}`,
            );
        }
    }
}

function validateEmbedRelationship(
    relationship,
    owner,
    target,
    foreignKey,
    samplesByEntity,
    errors,
    resolve,
) {
    const { sourceEntity, referencedEntity } = relationshipEndpoints(owner, target, foreignKey, resolve);
    let embeddedCount = 0;
    for (const sample of samplesByEntity.get(owner.name) ?? []) {
        if (!Object.hasOwn(sample.item, relationship.targetProperty)) continue;
        const propertyPath = `${sample.path}.${relationship.targetProperty}`;
        const value = sample.item[relationship.targetProperty];
        const documents = relationship.type === 'one-to-one' ? [value] : value;
        if (relationship.type !== 'one-to-one' && !Array.isArray(value)) {
            addError(errors, propertyPath, 'must be an array for a to-many embedded relationship');
            continue;
        }
        for (const [index, document] of documents.entries()) {
            const documentPath = relationship.type === 'one-to-one' ? propertyPath : `${propertyPath}[${index}]`;
            if (!validateEmbeddedDocument(document, target, documentPath, errors)) continue;
            embeddedCount++;
            const sourceDocument = sourceEntity === owner ? sample.item : document;
            const referencedDocument = referencedEntity === owner ? sample.item : document;
            const sourceValues = keyValues(
                sourceEntity,
                sourceDocument,
                foreignKey.table,
                foreignKey.columns,
                resolve,
            );
            const referencedValues = keyValues(
                referencedEntity,
                referencedDocument,
                foreignKey.referencedTable,
                foreignKey.referencedColumns,
                resolve,
            );
            if (!sameValues(sourceValues, referencedValues)) {
                addError(errors, documentPath, `does not match relationship ${owner.name} -> ${target.name}`);
            }
        }
    }
    if (embeddedCount === 0) {
        addError(
            errors,
            '$.sampleData',
            `must include embedded samples for ${owner.name}.${relationship.targetProperty}`,
        );
    }
}

function collectEmbeddedSamples(owner, sample, entities, samplesByEntity, ancestors = new Set(), depth = 1) {
    if (!isObject(sample.item) || ancestors.has(sample.item) || depth >= MAX_NESTING_DEPTH) return;
    const nextAncestors = new Set(ancestors).add(sample.item);
    for (const relationship of owner.relationships ?? []) {
        if (relationship.strategy !== 'embed') continue;
        const target = entities.get(relationship.targetEntity.toLocaleLowerCase('en-US'));
        if (!target) continue;
        const value = sample.item[relationship.targetProperty];
        const toOne = relationship.type === 'one-to-one';
        const documents = toOne ? [value] : Array.isArray(value) ? value : [];
        const childDepth = depth + (toOne ? 1 : 2);
        if (childDepth > MAX_NESTING_DEPTH) continue;
        for (const [index, document] of documents.entries()) {
            if (!isObject(document)) continue;
            const child = {
                item: document,
                path: `${sample.path}.${relationship.targetProperty}${toOne ? '' : `[${index}]`}`,
            };
            const samples = samplesByEntity.get(target.name) ?? [];
            samples.push(child);
            samplesByEntity.set(target.name, samples);
            collectEmbeddedSamples(target, child, entities, samplesByEntity, nextAncestors, childDepth);
        }
    }
}

function validateRelationships(model, samplesByEntity, errors, inventory) {
    const relationships = model.containers.flatMap(container =>
        container.entities.flatMap(owner =>
            (owner.relationships ?? []).map(relationship => ({ owner, relationship })),
        ),
    );
    if (!relationships.length) return;
    if (!inventory || inventory.errors?.length) {
        addError(errors, '$.sampleData', 'source inventory is required to validate modeled relationships');
        return;
    }
    const resolveIndexed = createSourceResolver(inventory);
    const resolvedSources = new Map();
    const resolve = value => {
        if (!resolvedSources.has(value)) resolvedSources.set(value, resolveIndexed(value));
        return resolvedSources.get(value);
    };
    const entities = new Map(
        model.containers.flatMap(container =>
            container.entities.map(entity => [entity.name.toLocaleLowerCase('en-US'), entity]),
        ),
    );
    const rootSamples = [...samplesByEntity].flatMap(([name, samples]) =>
        samples.map(sample => ({ owner: entities.get(name.toLocaleLowerCase('en-US')), sample })),
    );
    const allSamplesByEntity = new Map([...samplesByEntity].map(([name, samples]) => [name, [...samples]]));
    for (const { owner, sample } of rootSamples) {
        collectEmbeddedSamples(owner, sample, entities, allSamplesByEntity);
    }
    for (const { owner, relationship } of relationships) {
        try {
            const target = entities.get(relationship.targetEntity.toLocaleLowerCase('en-US'));
            const foreignKey = resolveForeignKey(relationship.sourceRelationship ?? relationship.sourceFK, inventory, resolve);
            if (foreignKey.kind === 'containment' && relationship.strategy !== 'embed' &&
                (!foreignKey.columns.length || foreignKey.columns.length !== foreignKey.referencedColumns.length)) {
                throw new Error('Containment without explicit reference keys requires embedding');
            }
            if (relationship.strategy === 'reference') {
                validateReferenceRelationship(
                    relationship,
                    owner,
                    target,
                    foreignKey,
                    samplesByEntity,
                    errors,
                    resolve,
                );
            } else {
                validateEmbedRelationship(
                    relationship,
                    owner,
                    target,
                    foreignKey,
                    allSamplesByEntity,
                    errors,
                    resolve,
                );
            }
        } catch (error) {
            addError(errors, '$.sampleData', error.message);
        }
    }
}

function uniquePathValue(item, uniquePath) {
    let value = item;
    for (const segment of splitIndexPathParts(uniquePath.slice(1), '/')) {
        const property = segment.startsWith('"') ? JSON.parse(segment) : segment;
        value = isObject(value) && Object.hasOwn(value, property) ? value[property] : null;
    }
    return value ?? null;
}

function validateItem(item, container, entityByDocType, jsonPath, uniqueKeys, coverage, errors, manifest) {
    if (!isObject(item)) {
        addError(errors, jsonPath, 'must be an object');
        return false;
    }
    // Check stored nesting before serialization, without decoding embedded JSON.
    const withinDepthLimit = scanValue(item, jsonPath, errors, 1, false);
    if (typeof item.docType !== 'string') {
        addError(errors, `${jsonPath}.docType`, 'must be a string');
        return false;
    }
    const entity = entityByDocType.get(item.docType);
    if (!entity) {
        addError(errors, `${jsonPath}.docType`, `does not identify a standalone entity in container ${container.name}`);
        return false;
    }
    coverage.add(item.docType);
    if (!withinDepthLimit) return false;

    try {
        const itemBytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
        if (itemBytes > MAX_ITEM_BYTES) {
            addError(errors, jsonPath, `exceeds the ${MAX_ITEM_BYTES}-byte item limit (${itemBytes} UTF-8 JSON bytes)`);
            return false;
        }
    } catch {
        addError(errors, jsonPath, 'must be serializable JSON');
        return false;
    }

    scanValue(item, jsonPath, errors);
    for (const attribute of entity.attributes) {
        const attributePath = `${jsonPath}.${attribute.target}`;
        if (!Object.hasOwn(item, attribute.target)) {
            if (!attribute.optional) addError(errors, attributePath, 'is required by the canonical model');
        } else if (!(attribute.nullable && item[attribute.target] === null) && !matchesJsonType(item[attribute.target], attribute.type)) {
            addError(errors, attributePath, `must have JSON type ${attribute.type}`);
        }
    }
    if (container.defaultTtl !== undefined && Object.hasOwn(item, 'ttl')) {
        if (!entity.attributes.some(attribute => attribute.target === 'ttl')) {
            addError(errors, `${jsonPath}.ttl`, 'item TTL override must be declared on this entity');
        } else if (!isValidTtl(item.ttl)) {
            addError(errors, `${jsonPath}.ttl`, 'must be -1 or an integer from 1 to 2147483647 seconds');
        }
    }
    validateId(item, entity, jsonPath, errors, manifest?.mappings.find(mapping => mapping.containerName === container.name && mapping.docType === entity.docType));

    const partitionValues = [];
    for (const partitionKey of container.partitionKeys) {
        const target = partitionKey.path.slice(1);
        try {
            partitionValues.push(readPartitionKeyValue(item, partitionKey.path));
        } catch (error) {
            addError(errors, `${jsonPath}.${target}`, error.message);
        }
    }
    if (partitionValues.length !== container.partitionKeys.length) return;
    if (typeof item.id === 'string') {
        const uniqueKey = JSON.stringify([partitionValues, item.id]);
        if (uniqueKeys.has(uniqueKey)) addError(errors, jsonPath, 'duplicates an id within the same logical partition');
        uniqueKeys.add(uniqueKey);
    }
    for (const [index, constraint] of (container.uniqueKeyPolicy?.uniqueKeys ?? []).entries()) {
        const values = constraint.paths.map(uniquePath => uniquePathValue(item, uniquePath));
        if (values.some(value => value !== null && !['string', 'number', 'boolean'].includes(typeof value))) {
            addError(errors, jsonPath, `unique-key constraint ${index} must resolve to scalar or null values`);
            continue;
        }
        const uniqueKey = JSON.stringify([partitionValues, 'unique-key', index, values]);
        if (uniqueKeys.has(uniqueKey)) {
            addError(errors, jsonPath, `duplicates unique-key constraint ${index} within the same logical partition`);
        }
        uniqueKeys.add(uniqueKey);
    }
    return true;
}

export function validateSampleData(model, sampleData, identityManifest, sourceInventory) {
    const errors = validateCosmosModel(model).map((error) => ({
        path: `$.model${error.path.slice(1)}`,
        message: error.message,
    }));
    if (errors.length > 0) return errors;
    errors.push(...validateIdentityManifest(model, identityManifest));
    if (errors.length > 0) return errors;
    if (!checkObject(sampleData, '$', ROOT_KEYS, errors)) return errors;
    if (!Array.isArray(sampleData.sampleData)) {
        addError(errors, '$.sampleData', 'must be an array');
        return errors;
    }

    const containers = Array.isArray(model?.containers) ? model.containers : [];
    const containerByName = new Map(containers.map((container) => [container.name, container]));
    const samplesByEntity = new Map();
    const seenContainers = new Set();
    for (const [entryIndex, entry] of sampleData.sampleData.entries()) {
        const entryPath = `$.sampleData[${entryIndex}]`;
        if (!checkObject(entry, entryPath, ENTRY_KEYS, errors)) continue;
        if (typeof entry.containerName !== 'string' || entry.containerName.length === 0) {
            addError(errors, `${entryPath}.containerName`, 'must be a non-empty string');
            continue;
        }
        if (seenContainers.has(entry.containerName)) {
            addError(errors, `${entryPath}.containerName`, `duplicates container ${entry.containerName}`);
            continue;
        }
        seenContainers.add(entry.containerName);
        const container = containerByName.get(entry.containerName);
        if (!container) {
            addError(errors, `${entryPath}.containerName`, `does not exist in the canonical model (${entry.containerName})`);
            continue;
        }
        if (!Array.isArray(entry.items) || entry.items.length === 0) {
            addError(errors, `${entryPath}.items`, 'must be a non-empty array');
            continue;
        }

        const standaloneEntities = container.entities.filter((entity) => entity.isEmbeddedOnly !== true);
        const entityByDocType = new Map(standaloneEntities.map((entity) => [entity.docType, entity]));
        const coverage = new Set();
        const uniqueKeys = new Set();
        entry.items.forEach((item, itemIndex) => {
            const itemPath = `${entryPath}.items[${itemIndex}]`;
            const entity = entityByDocType.get(item?.docType);
            const canValidateRelationships = validateItem(
                item, container, entityByDocType, itemPath, uniqueKeys, coverage, errors, identityManifest,
            );
            // Relationship checks must not revisit items rejected by the depth or size guards.
            if (entity && canValidateRelationships) {
                const samples = samplesByEntity.get(entity.name) ?? [];
                samples.push({ item, path: itemPath });
                samplesByEntity.set(entity.name, samples);
            }
        });
        for (const entity of standaloneEntities) {
            if (!coverage.has(entity.docType)) {
                addError(errors, `${entryPath}.items`, `must include a sample for docType ${entity.docType}`);
            }
        }
    }

    for (const containerName of containerByName.keys()) {
        if (!seenContainers.has(containerName)) addError(errors, '$.sampleData', `missing container ${containerName}`);
    }
    validateRelationships(model, samplesByEntity, errors, sourceInventory);
    return errors;
}

export function runCli(argv) {
    if (showHelp(argv, `
Usage: node validate-sample-data.mjs --model <model.json> <sample-data.json> [--workspace <path>]

Read-only validation of sample documents, identities, and relationships.
File paths resolve from the current working directory, not from --workspace.

  --model <path>       Required canonical model; reads sibling manifest.json for identity mappings.
  <sample-data.json>  Required positional sample file (not --sample-data).
  --workspace <path>   Application root for source inventory. Supply in the migration workflow;
                      omit only for isolated model/sample checks without source evidence.

Outputs JSON {valid, errors}. Does not seed data or prove live provisioning.
Exit: 0 when valid; 1 for invalid samples, evidence, arguments, or I/O errors.
`)) return 0;
    try {
        let modelPath;
        let sampleDataPath;
        let workspace;
        for (let index = 0; index < argv.length; index++) {
            if (argv[index] === '--model') modelPath = path.resolve(requireOptionValue(argv, index++));
            else if (argv[index] === '--workspace') workspace = path.resolve(requireOptionValue(argv, index++));
            else if (!sampleDataPath) sampleDataPath = path.resolve(argv[index]);
            else throw new Error(`Unexpected argument: ${argv[index]}`);
        }
        if (!modelPath || !sampleDataPath) {
            process.stderr.write(
                'Usage: validate-sample-data.mjs [--workspace <path>] --model <model.json> <sample-data.json>\n',
            );
            return 1;
        }
        const model = parseJson(fs.readFileSync(modelPath, 'utf8'));
        const sampleData = parseJson(fs.readFileSync(sampleDataPath, 'utf8'));
        const project = workspace
            ? parseJson(fs.readFileSync(path.join(workspace, '.cosmosdb-migration', 'project.json'), 'utf8'))
            : undefined;
        const sourceInventory = project ? readSourceInventory(workspace, project) : undefined;
        const errors = validateSampleData(model, sampleData, readIdentityManifest(modelPath), sourceInventory);
        process.stdout.write(`${JSON.stringify({ valid: errors.length === 0, errors }, null, 2)}\n`);
        return errors.length === 0 ? 0 : 1;
    } catch (error) {
        process.stderr.write(`${error.message}\n`);
        return 1;
    }
}

if (isMainModule(import.meta.url)) process.exitCode = runCli(process.argv.slice(2));
