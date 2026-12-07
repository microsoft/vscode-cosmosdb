import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMigrationProjectCompatibility, resolveDdlParsingChoice, resolveDdlParsingFallback, validateMigrationProject } from '../scripts/validate-migration-project.mjs';

function compatibleProject() {
    return {
        version: 1,
        name: 'migration-app',
        sourceCode: 'parent',
        sessionId: 'session-id',
        consentGiven: true,
        migrationInstructions: 'Preserve repository boundaries.',
        migrationMode: 'plan',
        runCounts: { discovery: 1, assessment: 1, schemaConversion: 1, provisioning: 0 },
        phases: {
            discovery: {
                status: 'complete',
                discoveryInstructions: 'Include archived orders.',
                schemaInventory: { path: 'database', includedFiles: ['schema.sql'], excludedFiles: [] },
                applicationAnalysis: {
                    projectName: 'migration-app',
                    projectType: 'Web API',
                    language: 'TypeScript',
                    frameworks: ['Express'],
                    databaseType: 'PostgreSQL',
                    databaseAccess: 'Prisma',
                    completedAt: '2026-09-03T00:00:00.000Z',
                },
            },
            assessment: {
                status: 'complete',
                assessmentInstructions: 'Keep sales separate.',
                domains: [
                    {
                        name: 'Sales',
                        tables: ['sales.orders'],
                        crossDomainDependencies: [],
                        estimatedTokens: 1000,
                        isMapped: true,
                    },
                ],
                parsedAccessPatterns: [
                    {
                        name: 'GetOrder',
                        type: 'read',
                        tables: ['sales.orders'],
                        frequency: 'high',
                        codeReferences: ['src/orders.ts:10'],
                    },
                ],
                completedAt: '2026-09-03T00:00:00.000Z',
            },
            schemaConversion: {
                status: 'complete',
                schemaConversionInstructions: 'Use tenantId first.',
                domains: ['Sales'],
                completedAt: '2026-09-03T00:00:00.000Z',
            },
            targetEnvironment: { type: 'emulator', endpoint: 'https://localhost:8081', verified: true },
            provisioning: {
                status: 'complete',
                databaseName: 'migration-db',
                containersCreated: ['Orders'],
                sampleDataInserted: true,
                completedAt: '2026-09-03T00:00:00.000Z',
            },
        },
    };
}

test('accepts the complete established project shape', () => {
    assert.deepEqual(validateMigrationProject(compatibleProject()), []);
});

test('preserves portable domain names including Unicode, internal spaces, and boundary lengths', () => {
    for (const name of ['Sales', 'Sales EU', "Customer's Orders", 'Sales.EU', '\u00c4nderungen', '\u5ba2\u6237',
        'Order\u{10400}', 'COM0', 'COM10', 'LPT0', 'NULled', 'x'.repeat(241), '\u00e9'.repeat(120),
        'e\u0301'.repeat(80), '\u{10400}'.repeat(60)]) {
        const project = compatibleProject();
        project.phases.assessment.domains[0].name = name;
        project.phases.schemaConversion.domains = [name];
        const original = structuredClone(project);
        assert.deepEqual(validateMigrationProject(project), [], JSON.stringify(name));
        assert.deepEqual(project, original);
    }
});

test('rejects nonportable domain components on both assessment and conversion surfaces', () => {
    const invalidNames = [null, 42, false, {}, [], '', ' ', '.', '..', '../Orders', 'Orders/Europe',
        'Orders\\Europe', '/Orders', 'C:Orders', 'Sales:EU', 'Orders<', 'Orders>', 'Orders"', 'Orders|',
        'Orders?', 'Orders*', 'Orders\u0000', 'Orders\u0001', 'Orders\u001f', 'Orders\u007f', 'Orders\u0085',
        'Orders\n', 'Orders.', 'Orders ', 'Orders. ', 'CON', 'con.txt', 'CON .txt', 'PRN', 'AUX.md', 'NUL',
        'COM1', 'com9.json', 'LPT1', 'lpt9.md', 'COM\u00b9', 'COM\u00b2.txt', 'LPT\u00b3', 'CONIN$', 'CONOUT$.txt',
        'x'.repeat(242), '\u00e9'.repeat(121), '\u01fa'.repeat(81), '\u{10400}'.repeat(61), '\ud800', '\udfff'];
    for (const name of invalidNames) {
        for (const phase of ['assessment', 'schemaConversion']) {
            const project = compatibleProject();
            if (phase === 'assessment') project.phases.assessment.domains[0].name = name;
            else project.phases.schemaConversion.domains = [name];
            const original = structuredClone(project);
            const expectedPath = `$.phases.${phase}.domains[0]${phase === 'assessment' ? '.name' : ''}`;
            assert(validateMigrationProject(project).some(error => error.path === expectedPath), `${phase}: ${JSON.stringify(name)}`);
            assert.deepEqual(project, original);
        }
    }
});

test('rejects duplicate, case-insensitive, and canonically equivalent domain names in each phase', () => {
    for (const names of [['Sales', 'Sales'], ['Sales', 'sales'], ['\u00c9quipe', 'E\u0301QUIPE'],
        ['\u03c3', '\u03c2'], ['\u00df', '\u1e9e'], ['\u{10400}', '\u{10428}']]) {
        for (const phase of ['assessment', 'schemaConversion']) {
            const project = compatibleProject();
            if (phase === 'assessment') {
                project.phases.assessment.domains = names.map(name => ({ ...project.phases.assessment.domains[0], name }));
            } else project.phases.schemaConversion.domains = names;
            const original = structuredClone(project);
            const expectedPath = `$.phases.${phase}.domains[1]${phase === 'assessment' ? '.name' : ''}`;
            assert(validateMigrationProject(project).some(error => error.path === expectedPath && /collides with/u.test(error.message)));
            assert.deepEqual(project, original);
        }
    }
});

test('normalizes only known optional null fields without mutating project state', () => {
    const project = compatibleProject();
    const pattern = project.phases.assessment.parsedAccessPatterns[0];
    Object.assign(pattern, { filterFields: null, singleOrBatch: null, sqlExample: null, codeExample: null, futureField: null });
    project.futureMetadata = { keep: ['unchanged'], nullable: null };
    const original = structuredClone(project);
    const result = normalizeMigrationProjectCompatibility(project);
    assert.deepEqual(project, original);
    assert.equal(validateMigrationProject(project).length, 4);
    assert.deepEqual(validateMigrationProject(result.project), []);
    assert.deepEqual(result.changes, ['filterFields', 'singleOrBatch', 'sqlExample', 'codeExample']
        .map(field => `/phases/assessment/parsedAccessPatterns/0/${field}`));
    for (const field of ['filterFields', 'singleOrBatch', 'sqlExample', 'codeExample']) delete original.phases.assessment.parsedAccessPatterns[0][field];
    assert.deepEqual(result.project, original);
    assert.notEqual(result.project, project);
    assert.deepEqual(normalizeMigrationProjectCompatibility(result.project), { project: result.project, changes: [] });
});

test('does not coerce invalid values or required fields during compatibility normalization', () => {
    for (const invalid of [0, false, [], {}]) {
        const project = compatibleProject();
        project.phases.assessment.parsedAccessPatterns[0].singleOrBatch = invalid;
        const result = normalizeMigrationProjectCompatibility(project);
        assert.deepEqual(result.changes, []);
        assert.deepEqual(validateMigrationProject(result.project), validateMigrationProject(project));
        assert(validateMigrationProject(result.project).some(error => error.path.endsWith('.singleOrBatch')));
    }
    for (const invalid of [null, 'not-an-object', { version: 2 }, { version: 1, phases: { assessment: { parsedAccessPatterns: 'invalid' } } }]) {
        const result = normalizeMigrationProjectCompatibility(invalid);
        assert.deepEqual(result, { project: invalid, changes: [] });
    }
    const project = compatibleProject();
    project.phases.assessment.parsedAccessPatterns[0].name = null;
    project.phases.assessment.parsedAccessPatterns[0].filterFields = 'CustomerID';
    const result = normalizeMigrationProjectCompatibility(project);
    assert.deepEqual(result.changes, []);
    assert(validateMigrationProject(result.project).some(error => error.path.endsWith('.name')));
    assert.equal(result.project.phases.assessment.parsedAccessPatterns[0].filterFields, 'CustomerID');
});

test('validates optional deployment database names independently of project and completed provisioning names', () => {
    const project = compatibleProject();
    for (const type of ['emulator', 'azure', 'provision']) {
        for (const databaseName of ['alternate-db', 'name with spaces', 'x'.repeat(255), '\u00e9'.repeat(127)]) {
            project.phases.targetEnvironment = { type, databaseName };
            assert.deepEqual(validateMigrationProject(project), []);
        }
    }
    for (const databaseName of [null, 42, false, {}, [], '', ' ', 'db/', 'db\\', 'db?', 'db#', 'db ',
        'x'.repeat(256), '\u00e9'.repeat(128)]) {
        project.phases.targetEnvironment = { type: 'azure', databaseName };
        assert(validateMigrationProject(project).some(error => error.path === '$.phases.targetEnvironment.databaseName'),
            JSON.stringify(databaseName));
    }
    delete project.phases.targetEnvironment.databaseName;
    assert.deepEqual(validateMigrationProject(project), []);
    assert.equal(project.name, 'migration-app');
    assert.equal(project.phases.provisioning.databaseName, 'migration-db');
});

test('validates optional target capacity without changing the model decision', () => {
    const project = compatibleProject();
    for (const capacityMode of ['provisioned', 'serverless']) {
        project.phases.targetEnvironment = { type: 'azure', capacityMode };
        assert.deepEqual(validateMigrationProject(project), []);
    }
    project.phases.targetEnvironment = { type: 'azure', capacityMode: 'provisioned', maxThroughput: 2000 };
    assert.deepEqual(validateMigrationProject(project), []);
    for (const target of [
        { capacityMode: 'invalid' }, { capacityMode: null },
        { capacityMode: 'serverless', maxThroughput: 2000 }, { maxThroughput: 2000 },
        ...[null, 0, 400, 1500, '2000'].map(maxThroughput => ({ capacityMode: 'provisioned', maxThroughput })),
    ]) {
        project.phases.targetEnvironment = { type: 'azure', ...target };
        assert(validateMigrationProject(project).some(error => error.path.startsWith('$.phases.targetEnvironment')));
    }
});

test('validates optional agent activity independently of phase status', () => {
    const project = compatibleProject();
    const execution = {
        version: 1, runId: 'run-123', phase: 'preflight', step: 'volumetrics', activity: 'running',
        startedAt: '2026-10-04T10:00:00.000Z', updatedAt: '2026-10-04T10:00:00.000Z', detail: '',
    };
    for (const activity of ['running', 'waiting-for-decision', 'blocked', 'complete', 'failed', 'cancelled']) {
        project.execution = { ...execution, activity };
        assert.deepEqual(validateMigrationProject(project), []);
    }
    for (const change of [
        { version: 2 }, { runId: '' }, { runId: 'invalid identifier' }, { phase: '__proto__' },
        { phase: 'assessment', step: 'volumetrics' }, { step: undefined }, { activity: 'launching' },
        { startedAt: 'yesterday' }, { updatedAt: '2026-10-03T10:00:00.000Z' }, { detail: 'x'.repeat(501) },
        { allowProvisioning: true }, { 'allow-provisioning': true },
    ]) {
        project.execution = { ...execution, ...change };
        assert(validateMigrationProject(project).some(error => error.path.startsWith('$.execution')));
    }
    project.execution = { ...execution, phase: 'assessment', step: null };
    assert.deepEqual(validateMigrationProject(project), []);
    assert.equal(project.phases.discovery.status, 'complete');
});

test('compares UTC activity timestamps by instant without requiring three fractional digits', () => {
    const project = compatibleProject();
    const validate = (startedAt, updatedAt) => {
        project.execution = { version: 1, runId: 'run-123', phase: 'discovery', step: null, activity: 'running',
            startedAt, updatedAt, detail: '' };
        return validateMigrationProject(project);
    };
    const second = '2026-12-02T10:42:48';
    for (const [start, update] of [['Z', 'Z'], ['.000Z', 'Z'], ['Z', '.001Z'], ['.1Z', '.10Z'], ['.12Z', '.120Z']]) {
        assert.deepEqual(validate(second + start, second + update), []);
    }
    assert.deepEqual(validate(`${second}.001Z`, `${second}Z`), [
        { path: '$.execution.updatedAt', message: 'must not precede startedAt' },
    ]);
    for (const invalid of ['2026-02-30T10:42:48Z', '2026-12-02T10:42Z', second, `${second}+01:00`, `${second}.1234Z`]) {
        const errors = validate(invalid, invalid);
        assert.deepEqual(errors.map(error => error.path), ['$.execution.startedAt', '$.execution.updatedAt'], invalid);
    }
});

test('validates migration-relative file lists and rejects ambiguous or unsafe path formats', () => {
    const project = compatibleProject();
    const valid = { files: ['../schema.sql', 'phases/1-discovery/schema-ddl/copied.sql'], excludedFiles: ['../schema.sql'] };
    project.phases.discovery.schemaInventory = valid;
    assert.deepEqual(validateMigrationProject(project), []);
    project.phases.discovery.schemaInventory = { files: [] };
    assert.deepEqual(validateMigrationProject(project), []);
    project.phases.discovery.schemaInventory = { excludedFiles: ['phases/1-discovery/schema-ddl/ignored.sql'] };
    assert.deepEqual(validateMigrationProject(project), []);
    for (const selection of [
        { ...valid, path: '.' }, { ...valid, includedFiles: ['schema.sql'] },
        { files: 'schema.sql' }, { files: [''] }, { files: [null] }, { files: ['../../outside.sql'] },
        { files: ['/tmp/schema.sql'] }, { files: ['C:/schema.sql'] }, { files: ['..\\schema.sql'] },
        { files: ['../db/../schema.sql'] }, { files: ['.'] }, { files: ['..'] },
        { files: ['../schema.sql'], excludedFiles: ['../../outside.sql'] },
        { excludedFiles: ['../../outside.sql'] }, { excludedFiles: ['/tmp/schema.sql'] },
        { excludedFiles: ['..\\schema.sql'] }, { excludedFiles: [''] },
    ]) {
        project.phases.discovery.schemaInventory = selection;
        assert(validateMigrationProject(project).some(error => error.path.includes('schemaInventory')));
    }
});

test('asks interactively and uses SQLGlot by default only when unattended', () => {
    const project = compatibleProject();
    assert.deepEqual(resolveDdlParsingChoice(project), { needsConfirmation: true });
    assert.deepEqual(resolveDdlParsingChoice(project, { mode: 'autonomous' }), { method: 'sqlglot', decisionSource: 'unattended-default' });
    project.phases.discovery.ddlParsing = { method: 'model', decisionSource: 'explicit' };
    assert.deepEqual(resolveDdlParsingChoice(project, { mode: 'autonomous' }), project.phases.discovery.ddlParsing);
    assert.deepEqual(resolveDdlParsingChoice(project, { requestedMethod: 'sqlglot' }), { method: 'sqlglot', decisionSource: 'explicit' });
    assert.deepEqual(validateMigrationProject(JSON.parse(JSON.stringify(project))), []);
});

test('preserves user decisions but confirms an unattended default on interactive use', () => {
    const project = compatibleProject();
    project.phases.discovery.ddlParsing = { method: 'sqlglot', decisionSource: 'unattended-default' };
    assert.deepEqual(resolveDdlParsingChoice(project), { needsConfirmation: true });
    project.phases.discovery.ddlParsing.decisionSource = 'interactive';
    assert.deepEqual(resolveDdlParsingChoice(project), project.phases.discovery.ddlParsing);
    project.phases.discovery.ddlParsing.method = 'invalid';
    assert(validateMigrationProject(project).some(error => error.path.endsWith('ddlParsing.method')));
});

test('applies remembered parser decisions only to open choices and only autonomously', () => {
    const project = compatibleProject();
    const memory = { rememberedMethod: 'model' };
    const resolved = { method: 'model', decisionSource: 'explicit' };
    for (const saved of [undefined, { method: 'sqlglot', decisionSource: 'unattended-default' }]) {
        project.phases.discovery.ddlParsing = saved;
        assert.deepEqual(resolveDdlParsingChoice(project, { ...memory, mode: 'autonomous' }), resolved);
        assert.deepEqual(resolveDdlParsingChoice(project, memory), { needsConfirmation: true, rememberedMethod: 'model' });
        assert.equal(project.phases.discovery.ddlParsing, saved);
    }
    project.phases.discovery.ddlParsing = resolved;
    assert.deepEqual(resolveDdlParsingChoice(project, { rememberedMethod: 'sqlglot' }), resolved);
    assert.deepEqual(resolveDdlParsingChoice(project, { ...memory, requestedMethod: 'sqlglot', mode: 'autonomous' }),
        { method: 'sqlglot', decisionSource: 'explicit' });
});

test('an engineer-chosen parser from memory is not an unattended installation fallback', () => {
    const project = compatibleProject();
    const choice = resolveDdlParsingChoice(project, { mode: 'autonomous', rememberedMethod: 'sqlglot' });
    assert.equal(resolveDdlParsingFallback(choice, { reason: 'unavailable' }).abort, true);
    assert.equal(resolveDdlParsingFallback(choice, { reason: 'unsupported-dialect' }).choice.method, 'model');
    assert.throws(() => resolveDdlParsingChoice(project, { mode: 'autonomous', rememberedMethod: 'guess' }),
        /Remembered DDL parsing method/u);
});

test('reopening a settled parser choice resolves the open question without changing the checkpoint', () => {
    const project = compatibleProject();
    project.phases.discovery.ddlParsing = { method: 'sqlglot', decisionSource: 'interactive' };
    const before = structuredClone(project);
    const options = { reopen: true, rememberedMethod: 'model' };
    assert.deepEqual(resolveDdlParsingChoice(project, options), { needsConfirmation: true, rememberedMethod: 'model' });
    assert.deepEqual(resolveDdlParsingChoice(project, { ...options, mode: 'autonomous' }),
        { method: 'model', decisionSource: 'explicit' });
    assert.deepEqual(resolveDdlParsingChoice(project, { ...options, requestedMethod: 'sqlglot' }),
        { method: 'sqlglot', decisionSource: 'explicit' });
    assert.deepEqual(project, before);
    assert.deepEqual(resolveDdlParsingChoice(project, { rememberedMethod: 'model' }), before.phases.discovery.ddlParsing);
});

test('reopening a parser fallback without memory uses the normal mode default', () => {
    const project = compatibleProject();
    const saved = { method: 'model', decisionSource: 'unattended-default', fallbackFrom: 'sqlglot', fallbackReason: 'unavailable' };
    project.phases.discovery.ddlParsing = saved;
    assert.deepEqual(resolveDdlParsingChoice(project, { reopen: true }), { needsConfirmation: true });
    assert.deepEqual(resolveDdlParsingChoice(project, { reopen: true, mode: 'autonomous' }),
        { method: 'sqlglot', decisionSource: 'unattended-default' });
    assert.deepEqual(resolveDdlParsingChoice(project), saved);
    assert.throws(() => resolveDdlParsingChoice(project, { reopen: 'false' }), /reopen must be a boolean/u);
});

test('falls back for unsupported dialects while keeping explicit SQLGlot availability strict', () => {
    const unattended = { method: 'sqlglot', decisionSource: 'unattended-default' };
    const unavailable = resolveDdlParsingFallback(unattended, { reason: 'unavailable' });
    assert.equal(unavailable.abort, false);
    assert.match(unavailable.warning, /continuing.*model-only/iu);
    assert.deepEqual(unavailable.choice, {
        method: 'model',
        decisionSource: 'unattended-default',
        fallbackFrom: 'sqlglot',
        fallbackReason: 'unavailable',
    });

    const unsupported = resolveDdlParsingFallback(
        { method: 'sqlglot', decisionSource: 'explicit' },
        { reason: 'unsupported-dialect', dialect: 'DB2' },
    );
    assert.equal(unsupported.abort, false);
    assert.equal(unsupported.researchDialect, true);
    assert.match(unsupported.warning, /DB2/u);
    assert.equal(unsupported.choice.fallbackReason, 'unsupported-dialect');

    const strict = resolveDdlParsingFallback(
        { method: 'sqlglot', decisionSource: 'interactive' },
        { reason: 'unavailable' },
    );
    assert.equal(strict.abort, true);
    assert.equal(strict.choice.method, 'sqlglot');
});

test('validates and resumes recorded automatic model fallbacks', () => {
    const project = compatibleProject();
    project.phases.discovery.ddlParsing = {
        method: 'model',
        decisionSource: 'unattended-default',
        fallbackFrom: 'sqlglot',
        fallbackReason: 'unavailable',
    };
    assert.deepEqual(validateMigrationProject(project), []);
    assert.deepEqual(resolveDdlParsingChoice(project), project.phases.discovery.ddlParsing);
    delete project.phases.discovery.ddlParsing.fallbackReason;
    assert(validateMigrationProject(project).some(error => error.path.endsWith('ddlParsing')));
});

test('accepts backward-compatible Skill extension fields', () => {
    const project = compatibleProject();
    project.phases.discovery.preflightStatus = 'complete';
    project.phases.discovery.preflightCompletedAt = '2026-09-03T00:00:00.000Z';
    project.phases.schemaConversion.thoroughAnalysis = true;
    project.phases.provisioning.artifactPaths = ['.cosmosdb-migration/phases/4-provisioning/main.bicep'];
    project.phases.codeMigration = {
        status: 'complete',
        planPath: '.cosmosdb-migration/code-migration-plan.md',
        outputPaths: ['src/data/cosmosClient.ts'],
        completedAt: '2026-09-03T00:00:00.000Z',
    };
    project.futureProducerField = { preserved: true };
    assert.deepEqual(validateMigrationProject(project), []);
});

test('rejects assessment metadata that would break consumer hydration', () => {
    const project = compatibleProject();
    project.phases.assessment.domains[0].estimatedTokens = 'many';
    delete project.phases.assessment.domains[0].isMapped;
    project.phases.assessment.parsedAccessPatterns[0].tables = 'sales.orders';
    const errors = validateMigrationProject(project);
    assert(errors.some((error) => error.path.endsWith('.estimatedTokens')));
    assert(errors.some((error) => error.path.endsWith('.isMapped')));
    assert(errors.some((error) => error.path.endsWith('.tables')));
});

test('rejects negative and fractional domain token estimates', () => {
    const project = compatibleProject();
    project.phases.assessment.domains[0].estimatedTokens = -1;
    assert(validateMigrationProject(project).some((error) => error.path.endsWith('.estimatedTokens')));
    project.phases.assessment.domains[0].estimatedTokens = 1.5;
    assert(validateMigrationProject(project).some((error) => error.path.endsWith('.estimatedTokens')));
});

test('rejects invalid version 1 enums and missing required base fields while ignoring legacy migration mode', () => {
    const project = compatibleProject();
    project.sourceCode = 'workspace';
    project.migrationMode = 'autonomous';
    project.phases.discovery.status = 'done';
    project.phases.targetEnvironment.type = 'local';
    const errors = validateMigrationProject(project);
    assert(errors.some((error) => error.path === '$.sourceCode'));
    assert(!errors.some((error) => error.path === '$.migrationMode'));
    assert(errors.some((error) => error.path === '$.phases.discovery.status'));
    assert(errors.some((error) => error.path === '$.phases.targetEnvironment.type'));
});
