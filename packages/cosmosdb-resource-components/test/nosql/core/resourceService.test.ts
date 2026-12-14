/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import {
    createResourceService,
    resolveTransport,
    type AccountSnapshot,
    type DataPlaneTransport,
    type HostContext,
    type NotificationSink,
    type TelemetryEvent,
} from '../../../src/nosql/core/index.js';
import { armAccount, createFakeHttpClient, type Responder } from '../../shared/fakes.js';

const snapshot = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'SQL',
    capabilities: [],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

const DB = '/sqlDatabases/db1';
const CONTAINER = '/sqlDatabases/db1/containers/c1';

const armHost = (routes: Record<string, Responder[]>, extra: Partial<HostContext> = {}) => {
    const fake = createFakeHttpClient(routes);
    const telemetry: TelemetryEvent[] = [];
    const notifications = {
        progress: vi.fn(() => ({ complete: vi.fn(), fail: vi.fn() })),
        info: vi.fn(),
        error: vi.fn(),
    } satisfies NotificationSink;
    const host: HostContext = {
        account: armAccount,
        accountSnapshot: snapshot(),
        transport: { mode: 'arm', httpClient: fake.client, lro: { initialDelayMs: 1 } },
        credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        telemetry: { track: (event) => telemetry.push(event) },
        notifications,
        ...extra,
    };
    return { host, requests: fake.requests, telemetry, notifications };
};

const dataPlane = (overrides: Partial<DataPlaneTransport> = {}): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => []),
    listContainers: vi.fn(async () => []),
    listOffers: vi.fn(async () => []),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: false })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
    ...overrides,
});

describe('resolveTransport', () => {
    it("reproduces Data Explorer's auto rule", () => {
        const base = { transport: { mode: 'auto' as const }, credentials: {} };
        expect(resolveTransport({ ...base, authType: 'AAD' })).toBe('arm');
        expect(resolveTransport({ ...base, authType: 'AAD', featureFlags: { enableSDKoperations: true } })).toBe(
            'dataPlane',
        );
        expect(resolveTransport({ ...base, authType: 'MasterKey' })).toBe('dataPlane');
        expect(resolveTransport({ ...base, authType: 'ConnectionString' })).toBe('dataPlane');
    });
});

describe('createResourceService over ARM', () => {
    it('checks for an existing database before the PUT and refuses to overwrite it, without logging a failed operation', async () => {
        const { host, requests, notifications } = armHost({ [`GET ${DB}`]: [{ status: 200, body: { id: 'db1' } }] });
        const service = createResourceService(host);
        await expect(service.createDatabase({ databaseId: 'db1' })).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create database failed: database with id db1 already exists',
        });
        expect(requests.some((request) => request.method === 'PUT')).toBe(false);
        // Blocked before any write: the form shows the error inline, and the host's notifications log nothing.
        expect(notifications.progress).not.toHaveBeenCalled();
        expect(notifications.error).not.toHaveBeenCalled();
    });

    it('creates a database and reports progress, success and telemetry', async () => {
        const { host, requests, notifications, telemetry } = armHost({
            [`GET ${DB}`]: [{ status: 404 }],
            [`PUT ${DB}`]: [{ status: 200, body: {} }],
        });
        await expect(createResourceService(host).createDatabase({ databaseId: 'db1' })).resolves.toEqual({
            databaseId: 'db1',
            databaseCreated: true,
            containerCreated: false,
        });
        expect(JSON.parse(requests[1].body!)).toEqual({ properties: { resource: { id: 'db1' }, options: {} } });
        expect(notifications.info).toHaveBeenCalledWith('Successfully created database db1');
        expect(telemetry.map((event) => `${event.name}:${event.phase}`)).toEqual([
            'CreateDatabase:start',
            'CreateDatabase:success',
        ]);
        expect(JSON.stringify(telemetry)).not.toContain('db1');
    });

    it('creates the new database first and reports partial success when the container fails', async () => {
        const { host, requests } = armHost({
            [`GET ${DB}`]: [{ status: 404 }],
            [`PUT ${DB}`]: [{ status: 200, body: {} }],
            [`PUT ${CONTAINER}`]: [
                {
                    status: 400,
                    body: { code: 'BadRequest', message: 'Partition key paths must contain only valid characters' },
                },
            ],
        });
        const error = await createResourceService(host)
            .createContainer({
                database: { id: 'db1', isNew: true },
                containerId: 'c1',
                partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
                throughput: { mode: 'manual', throughput: 400 },
            })
            .catch((e) => e);
        expect(error).toMatchObject({
            code: 'ArmRequestFailed',
            status: 400,
            partial: { databaseCreated: true, databaseId: 'db1' },
        });
        expect(requests.map((request) => request.method)).toEqual(['GET', 'PUT', 'PUT']);
        expect(JSON.parse(requests[1].body!).properties.options).toEqual({});
        expect(JSON.parse(requests[2].body!).properties.options).toEqual({ throughput: 400 });
    });

    it('checks for an existing container when using an existing database', async () => {
        const { host } = armHost({ [`GET ${CONTAINER}`]: [{ status: 200, body: { id: 'c1' } }] });
        await expect(
            createResourceService(host).createContainer({ database: { id: 'db1', isNew: false }, containerId: 'c1' }),
        ).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create container failed: container with id c1 already exists',
        });
    });

    it('reports only the error category to telemetry, never service text that can name resources', async () => {
        const { host, telemetry } = armHost({ [`GET ${CONTAINER}`]: [{ status: 200, body: { id: 'c1' } }] });
        await createResourceService(host)
            .createContainer({ database: { id: 'db1', isNew: false }, containerId: 'c1' })
            .catch(() => undefined);

        const failure = telemetry.find((event) => event.phase === 'failure');

        expect(failure?.error).toMatchObject({ message: 'AlreadyExists' });
        expect(JSON.stringify(telemetry)).not.toContain('c1');
    });

    it('lists databases with offers parsed from throughput settings', async () => {
        const { host } = armHost({
            'GET /sqlDatabases?': [
                { status: 200, body: { value: [{ properties: { resource: { id: 'db1' } } }, { name: 'db2' }] } },
            ],
            [`GET ${DB}/throughputSettings/default`]: [
                {
                    status: 200,
                    body: {
                        name: 'offer1',
                        properties: {
                            resource: {
                                autoscaleSettings: { maxThroughput: 4000 },
                                minimumThroughput: '400',
                                offerReplacePending: 'false',
                            },
                        },
                    },
                },
            ],
            'GET /sqlDatabases/db2/throughputSettings/default': [{ status: 404, body: { code: 'NotFound' } }],
        });
        await expect(createResourceService(host).listDatabases({ includeOffers: true })).resolves.toEqual([
            {
                id: 'db1',
                offer: {
                    id: 'offer1',
                    autoscaleMaxThroughput: 4000,
                    manualThroughput: undefined,
                    minimumThroughput: 400,
                    offerReplacePending: false,
                },
            },
            { id: 'db2', offer: undefined },
        ]);
    });

    it('skips offer reads for serverless accounts', async () => {
        const { host, requests } = armHost(
            { 'GET /sqlDatabases?': [{ status: 200, body: { value: [{ name: 'db1' }] } }] },
            { accountSnapshot: snapshot({ capabilities: ['EnableServerless'] }) },
        );
        await createResourceService(host).listDatabases({ includeOffers: true });
        expect(requests).toHaveLength(1);
    });

    it('reads the account with an ARM GET when the host does not supply it, and rejects non-NoSQL accounts', async () => {
        const { host } = armHost(
            {
                'GET /databaseAccounts/acct?': [
                    {
                        status: 200,
                        body: {
                            kind: 'GlobalDocumentDB',
                            properties: { enableFreeTier: true, capabilities: [{ name: 'EnableNoSQLVectorSearch' }] },
                        },
                    },
                ],
            },
            { accountSnapshot: undefined },
        );
        await expect(createResourceService(host).getAccount()).resolves.toMatchObject({
            enableFreeTier: true,
            capabilities: ['EnableNoSQLVectorSearch'],
        });

        const mongo = armHost(
            { 'GET /databaseAccounts/acct?': [{ status: 200, body: { kind: 'MongoDB', properties: {} } }] },
            { accountSnapshot: undefined },
        );
        await expect(createResourceService(mongo.host).getAccount()).rejects.toMatchObject({ code: 'NotNoSqlAccount' });
    });

    it('requires ARM coordinates and credentials', async () => {
        const service = createResourceService({ transport: { mode: 'arm' }, credentials: {} });
        await expect(service.createDatabase({ databaseId: 'db1' })).rejects.toMatchObject({ code: 'ArmNotConfigured' });
    });

    it('lets a host-supplied httpClient authorize requests without credentials', async () => {
        const { host, requests } = armHost({ [`DELETE ${CONTAINER}`]: [{ status: 204 }] });
        const service = createResourceService({ ...host, credentials: undefined });
        expect(service.checkDeleteSupport()).toEqual({ supported: true, transport: 'arm' });
        await expect(service.deleteContainer({ databaseId: 'db1', containerId: 'c1' })).resolves.toMatchObject({
            alreadyDeleted: false,
        });
        expect(requests).toHaveLength(1);
        expect(requests[0].headers).not.toHaveProperty('Authorization');
    });

    it('still requires credentials when the built-in fetch client would be used', () => {
        const service = createResourceService({ account: armAccount, transport: { mode: 'arm' } });
        expect(service.checkDeleteSupport()).toMatchObject({ supported: false, error: { code: 'ArmNotConfigured' } });
    });

    it('uses host string overrides for the messages the ARM client builds', async () => {
        const { host } = armHost(
            { [`DELETE ${CONTAINER}`]: [{ status: 409 }] },
            { strings: { 'operations.armRequestFailedWithStatus': 'Custom failure {{status}}' } },
        );
        await expect(
            createResourceService(host).deleteContainer({ databaseId: 'db1', containerId: 'c1' }),
        ).rejects.toMatchObject({ message: 'Custom failure 409' });
    });
});

describe('createResourceService over the data plane', () => {
    const host = (transport: DataPlaneTransport): HostContext => ({
        accountSnapshot: snapshot(),
        transport: { mode: 'dataPlane', dataPlane: transport },
        credentials: {},
    });

    it('refuses database and container creation with Entra ID data-plane credentials', async () => {
        const transport = dataPlane({ credentialKind: 'aad' });
        const service = createResourceService(host(transport));
        await expect(service.createDatabase({ databaseId: 'db1' })).rejects.toMatchObject({
            code: 'UnsupportedAuthForManagement',
        });
        await expect(
            service.createContainer({ database: { id: 'db1', isNew: true }, containerId: 'c1' }),
        ).rejects.toMatchObject({ code: 'UnsupportedAuthForManagement' });
        expect(transport.createDatabase).not.toHaveBeenCalled();
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('retries shared-throughput database creation without throughput on serverless accounts', async () => {
        const createDatabase = vi
            .fn()
            .mockRejectedValueOnce(
                new Error('Shared throughput database creation is not supported for serverless accounts'),
            )
            .mockResolvedValueOnce(undefined);
        await createResourceService(host(dataPlane({ createDatabase }))).createDatabase({
            databaseId: 'db1',
            throughput: { mode: 'manual', throughput: 400 },
        });
        expect(createDatabase.mock.calls.map(([body]) => body)).toEqual([
            { id: 'db1', throughput: 400 },
            { id: 'db1' },
        ]);
    });

    it('maps 409 conflicts to AlreadyExists', async () => {
        const createContainer = vi.fn().mockRejectedValue(Object.assign(new Error('Conflict'), { code: 409 }));
        await expect(
            createResourceService(host(dataPlane({ createContainer }))).createContainer({
                database: { id: 'db1', isNew: false },
                containerId: 'c1',
            }),
        ).rejects.toMatchObject({ code: 'AlreadyExists', status: 409 });
    });

    it('refuses a new database whose id is already listed, before any write', async () => {
        const createContainer = vi.fn();
        const transport = dataPlane({ createContainer, listDatabases: vi.fn(async () => [{ id: 'db1' }]) });
        await expect(
            createResourceService(host(transport)).createContainer({
                database: { id: 'db1', isNew: true },
                containerId: 'c1',
            }),
        ).rejects.toMatchObject({
            code: 'AlreadyExists',
            message: 'Create database failed: database with id db1 already exists',
        });
        expect(createContainer).not.toHaveBeenCalled();
    });

    it('reports partial success when the transport created the database before the container failed', async () => {
        const createContainer = vi
            .fn()
            .mockRejectedValue(Object.assign(new Error('Forbidden'), { code: 403, databaseCreated: true }));
        await expect(
            createResourceService(host(dataPlane({ createContainer }))).createContainer({
                database: { id: 'db1', isNew: true },
                containerId: 'c1',
            }),
        ).rejects.toMatchObject({ code: 'DataPlaneRequestFailed', status: 403, partial: { databaseCreated: true } });
    });

    it('matches SDK offers to databases by self link', async () => {
        const transport = dataPlane({
            listDatabases: vi.fn(async () => [
                { id: 'shared', selfLink: 'dbs/AAA=/' },
                { id: 'dedicated', selfLink: 'dbs/BBB=/' },
            ]),
            listOffers: vi.fn(async () => [
                { id: 'o1', resource: 'dbs/AAA=/', content: { offerThroughput: 400 } },
                {
                    id: 'o2',
                    resource: 'dbs/AAA=/colls/X=/',
                    content: { offerThroughput: 1000, offerAutopilotSettings: { maxThroughput: 10000 } },
                },
            ]),
        });
        await expect(createResourceService(host(transport)).listDatabases({ includeOffers: true })).resolves.toEqual([
            {
                id: 'shared',
                offer: {
                    id: 'o1',
                    autoscaleMaxThroughput: undefined,
                    manualThroughput: 400,
                    minimumThroughput: undefined,
                    offerReplacePending: false,
                },
            },
            { id: 'dedicated', offer: undefined },
        ]);
    });

    it('rejects invalid ids before calling the service', async () => {
        const transport = dataPlane();
        await expect(
            createResourceService(host(transport)).createDatabase({ databaseId: 'bad/id' }),
        ).rejects.toMatchObject({
            code: 'Validation',
        });
        expect(transport.createDatabase).not.toHaveBeenCalled();
    });
});

describe('throughput totals', () => {
    it("sums database and container offers like Data Explorer's loadAllOffers", async () => {
        const { host } = armHost({
            'GET /sqlDatabases?': [{ status: 200, body: { value: [{ name: 'db1' }] } }],
            [`GET ${DB}/throughputSettings/default`]: [
                { status: 200, body: { properties: { resource: { throughput: 400 } } } },
            ],
            [`GET ${DB}/containers?`]: [{ status: 200, body: { value: [{ name: 'c1' }, { name: 'c2' }] } }],
            [`GET ${CONTAINER}/throughputSettings/default`]: [
                { status: 200, body: { properties: { resource: { autoscaleSettings: { maxThroughput: 4000 } } } } },
            ],
            'GET /containers/c2/throughputSettings/default': [{ status: 404 }],
        });
        await expect(createResourceService(host).getProvisionedThroughput()).resolves.toBe(4400);
    });
});

const OP = 'https://management.azure.com/operations/delete1';

describe('deleting over ARM', () => {
    it('deletes a database, waits for the operation and reports progress, success and name-free telemetry', async () => {
        const { host, requests, notifications, telemetry } = armHost({
            [`DELETE ${DB}`]: [{ status: 202, headers: { 'Azure-AsyncOperation': OP } }],
            'GET /operations/delete1': [{ status: 200, body: { status: 'Succeeded' } }],
        });
        await expect(createResourceService(host).deleteDatabase({ databaseId: 'db1' })).resolves.toEqual({
            kind: 'database',
            databaseId: 'db1',
            alreadyDeleted: false,
        });
        expect(requests.map((request) => request.method)).toEqual(['DELETE', 'GET']);
        expect(notifications.progress).toHaveBeenCalledWith('Deleting database db1');
        expect(notifications.progress.mock.results[0].value.complete).toHaveBeenCalled();
        expect(notifications.info).toHaveBeenCalledWith('Successfully deleted database db1');
        expect(telemetry.map((event) => [event.name, event.phase, event.properties])).toEqual([
            ['DeleteDatabase', 'start', { transport: 'arm' }],
            ['DeleteDatabase', 'success', { transport: 'arm', alreadyDeleted: false }],
        ]);
        expect(JSON.stringify(telemetry)).not.toContain('db1');
    });

    it('deletes a container at the container path', async () => {
        const { host, requests, notifications } = armHost({ [`DELETE ${CONTAINER}`]: [{ status: 204 }] });
        await expect(
            createResourceService(host).deleteContainer({ databaseId: 'db1', containerId: 'c1' }),
        ).resolves.toEqual({ kind: 'container', databaseId: 'db1', containerId: 'c1', alreadyDeleted: false });
        expect(decodeURIComponent(requests[0].url)).toContain('/sqlDatabases/db1/containers/c1?api-version=');
        expect(notifications.progress).toHaveBeenCalledWith('Deleting container c1');
        expect(notifications.info).toHaveBeenCalledWith('Successfully deleted container c1');
    });

    it('treats 404 NotFound (or no code) as already deleted, but not a missing resource group', async () => {
        const notFound = armHost({
            [`DELETE ${DB}`]: [{ status: 404, body: { code: 'NotFound', message: 'missing' } }],
        });
        await expect(createResourceService(notFound.host).deleteDatabase({ databaseId: 'db1' })).resolves.toMatchObject(
            {
                alreadyDeleted: true,
            },
        );
        expect(notFound.notifications.info).toHaveBeenCalledWith('Database db1 was already deleted');
        expect(notFound.telemetry.at(-1)).toMatchObject({ phase: 'success', properties: { alreadyDeleted: true } });

        const empty = armHost({ [`DELETE ${CONTAINER}`]: [{ status: 404 }] });
        await expect(
            createResourceService(empty.host).deleteContainer({ databaseId: 'db1', containerId: 'c1' }),
        ).resolves.toMatchObject({ alreadyDeleted: true });
        expect(empty.notifications.info).toHaveBeenCalledWith('Container c1 was already deleted');

        const wrongGroup = armHost({
            [`DELETE ${DB}`]: [{ status: 404, body: { error: { code: 'ResourceGroupNotFound', message: 'no rg' } } }],
        });
        await expect(
            createResourceService(wrongGroup.host).deleteDatabase({ databaseId: 'db1' }),
        ).rejects.toMatchObject({
            code: 'ArmRequestFailed',
            serviceCode: 'ResourceGroupNotFound',
        });
        expect(wrongGroup.notifications.progress.mock.results[0].value.fail).toHaveBeenCalledWith(
            'Error while deleting database db1:\n no rg',
            expect.anything(),
        );
    });

    it('adds a control-plane permission hint to 403 and delete wording to untrackable operations', async () => {
        const forbidden = armHost({
            [`DELETE ${DB}`]: [{ status: 403, body: { error: { code: 'AuthorizationFailed', message: 'denied' } } }],
        });
        const error = await createResourceService(forbidden.host)
            .deleteDatabase({ databaseId: 'db1' })
            .catch((e: unknown) => e);
        expect(error).toMatchObject({ code: 'ArmRequestFailed', status: 403, serviceCode: 'AuthorizationFailed' });
        expect((error as Error).message).toMatch(/^You do not have permission to delete this database\..*denied$/);

        const untracked = armHost({
            [`DELETE ${DB}`]: [{ status: 202, headers: { 'Azure-AsyncOperation': OP } }],
            'GET /operations/delete1': [{ status: 403 }],
        });
        await expect(createResourceService(untracked.host).deleteDatabase({ databaseId: 'db1' })).rejects.toMatchObject(
            {
                code: 'OperationStatusUnavailable',
                message:
                    'The delete request was accepted, but its status could not be tracked. Refresh to check whether the resource was deleted.',
            },
        );
    });

    it('rejects a missing target without sending anything', async () => {
        const { host, requests, notifications } = armHost({});
        await expect(
            createResourceService(host).deleteContainer({ databaseId: 'db1', containerId: '' }),
        ).rejects.toMatchObject({ code: 'Validation', message: 'Select the container to delete.' });
        expect(requests).toHaveLength(0);
        expect(notifications.progress).not.toHaveBeenCalled();
    });
});

describe('deleting over the data plane', () => {
    const dataPlaneHost = (transport: DataPlaneTransport): HostContext => ({
        accountSnapshot: snapshot(),
        transport: { mode: 'dataPlane', dataPlane: transport },
        credentials: {},
    });

    it('calls the SDK transport and maps 404 to already deleted', async () => {
        const transport = dataPlane({
            deleteDatabase: vi.fn(async () => {
                throw Object.assign(new Error('Resource Not Found'), { code: 404 });
            }),
        });
        const service = createResourceService(dataPlaneHost(transport));
        await expect(service.deleteContainer({ databaseId: 'db1', containerId: 'c1' })).resolves.toMatchObject({
            alreadyDeleted: false,
        });
        expect(transport.deleteContainer).toHaveBeenCalledWith('db1', 'c1', undefined);
        await expect(service.deleteDatabase({ databaseId: 'db1' })).resolves.toMatchObject({ alreadyDeleted: true });
    });

    it('adds a key permission hint to 403', async () => {
        const transport = dataPlane({
            deleteDatabase: vi.fn(async () => {
                throw Object.assign(new Error('Forbidden'), { code: 403 });
            }),
        });
        await expect(
            createResourceService(dataPlaneHost(transport)).deleteDatabase({ databaseId: 'db1' }),
        ).rejects.toMatchObject({
            code: 'DataPlaneRequestFailed',
            status: 403,
            message: expect.stringMatching(/^You do not have permission to delete this database\..*Forbidden$/),
        });
    });

    it('refuses Entra ID data-plane credentials without sending the request', async () => {
        const transport = dataPlane({ credentialKind: 'aad' });
        const service = createResourceService(dataPlaneHost(transport));
        await expect(service.deleteDatabase({ databaseId: 'db1' })).rejects.toMatchObject({
            code: 'UnsupportedAuthForManagement',
            message: expect.stringMatching(/^Deleting databases or containers is not supported/),
        });
        expect(transport.deleteDatabase).not.toHaveBeenCalled();
    });
});

describe('checkDeleteSupport', () => {
    it('reports whether the transport and credentials can delete', () => {
        const arm = (extra: Partial<HostContext>) =>
            createResourceService({ account: armAccount, transport: { mode: 'arm' }, credentials: {}, ...extra });
        expect(
            arm({ credentials: { getArmAuthorizationHeader: async () => 'Bearer x' } }).checkDeleteSupport(),
        ).toEqual({
            supported: true,
            transport: 'arm',
        });
        expect(arm({}).checkDeleteSupport()).toMatchObject({ supported: false, error: { code: 'ArmNotConfigured' } });

        const plane = (transport?: DataPlaneTransport) =>
            createResourceService({ transport: { mode: 'dataPlane', dataPlane: transport }, credentials: {} });
        expect(plane(dataPlane()).checkDeleteSupport()).toEqual({ supported: true, transport: 'dataPlane' });
        expect(plane(dataPlane({ credentialKind: 'aad' })).checkDeleteSupport()).toMatchObject({
            supported: false,
            error: { code: 'UnsupportedAuthForManagement' },
        });
        expect(plane(undefined).checkDeleteSupport()).toMatchObject({
            supported: false,
            error: { code: 'DataPlaneNotConfigured' },
        });
    });
});

describe('getDeleteFeedbackEligibility', () => {
    const ref = (id: string) => ({ id, selfLink: `dbs/${id}/`, rid: id });
    const eligibility = (
        databases: string[],
        containers: Record<string, number>,
        offers: string[] = [],
        account: Partial<AccountSnapshot> = {},
    ) => {
        const transport = dataPlane({
            listDatabases: vi.fn(async () => databases.map(ref)),
            listContainers: vi.fn(async (databaseId: string) =>
                Array.from({ length: containers[databaseId] ?? 0 }, (_, index) => ({ id: `c${index}` })),
            ),
            listOffers: vi.fn(async () =>
                offers.map((id) => ({ id: `o-${id}`, resource: `dbs/${id}/`, content: { offerThroughput: 400 } })),
            ),
        });
        const service = createResourceService({
            accountSnapshot: snapshot(account),
            transport: { mode: 'dataPlane', dataPlane: transport },
            credentials: {},
        });
        return { service, transport };
    };

    it("database: only for the account's single database when it has a container or an offer", async () => {
        const two = eligibility(['db1', 'db2'], { db1: 1 });
        await expect(two.service.getDeleteFeedbackEligibility({ kind: 'database', databaseId: 'db1' })).resolves.toBe(
            false,
        );
        expect(two.transport.listContainers).not.toHaveBeenCalled();

        const withContainer = eligibility(['db1'], { db1: 1 });
        await expect(
            withContainer.service.getDeleteFeedbackEligibility({ kind: 'database', databaseId: 'db1' }),
        ).resolves.toBe(true);
        expect(withContainer.transport.listOffers).not.toHaveBeenCalled();

        await expect(
            eligibility(['db1'], {}, ['db1']).service.getDeleteFeedbackEligibility({
                kind: 'database',
                databaseId: 'db1',
            }),
        ).resolves.toBe(true);
        await expect(
            eligibility(['db1'], {}).service.getDeleteFeedbackEligibility({ kind: 'database', databaseId: 'db1' }),
        ).resolves.toBe(false);
        await expect(
            eligibility(['other'], { other: 1 }).service.getDeleteFeedbackEligibility({
                kind: 'database',
                databaseId: 'db1',
            }),
        ).resolves.toBe(false);
    });

    it('container: at most one container in the account and a non-shared parent', async () => {
        const target = { kind: 'container' as const, databaseId: 'db1', containerId: 'c0' };
        const crowded = eligibility(['db1', 'db2'], { db1: 2 });
        await expect(crowded.service.getDeleteFeedbackEligibility(target)).resolves.toBe(false);
        expect(crowded.transport.listContainers).toHaveBeenCalledTimes(1);

        await expect(
            eligibility(['db1', 'db2'], { db1: 1 }).service.getDeleteFeedbackEligibility(target),
        ).resolves.toBe(true);
        await expect(
            eligibility(['db1', 'db2'], { db1: 1 }, ['db1']).service.getDeleteFeedbackEligibility(target),
        ).resolves.toBe(false);
        await expect(eligibility([], {}).service.getDeleteFeedbackEligibility(target)).resolves.toBe(false);

        const serverless = eligibility(['db1'], { db1: 1 }, [], { capabilities: ['EnableServerless'] });
        await expect(serverless.service.getDeleteFeedbackEligibility(target)).resolves.toBe(true);
        expect(serverless.transport.listOffers).not.toHaveBeenCalled();
    });

    it('container: counts other databases in chunks and stops once a second container is found', async () => {
        const others = Array.from({ length: 12 }, (_, index) => `d${index + 1}`);
        const { service, transport } = eligibility(['db1', ...others], { db1: 1, d3: 1 });
        await expect(
            service.getDeleteFeedbackEligibility({ kind: 'container', databaseId: 'db1', containerId: 'c0' }),
        ).resolves.toBe(false);
        expect(transport.listContainers).toHaveBeenCalledTimes(6);
    });

    it('reuses known databases and resolves false when a read fails', async () => {
        const known = eligibility(['db1'], { db1: 1 });
        await expect(
            known.service.getDeleteFeedbackEligibility(
                { kind: 'database', databaseId: 'db1' },
                { knownDatabases: [{ id: 'db1' }] },
            ),
        ).resolves.toBe(true);
        expect(known.transport.listDatabases).not.toHaveBeenCalled();

        const failing = eligibility(['db1'], {});
        vi.mocked(failing.transport.listDatabases).mockRejectedValueOnce(new Error('throttled'));
        await expect(
            failing.service.getDeleteFeedbackEligibility({ kind: 'database', databaseId: 'db1' }),
        ).resolves.toBe(false);
    });

    it('reads the database offer over ARM when the only database is empty', async () => {
        const { host } = armHost({
            'GET /sqlDatabases': [
                { status: 200, body: { value: [{ name: 'db1', properties: { resource: { id: 'db1' } } }] } },
            ],
            [`GET ${DB}/containers`]: [{ status: 200, body: { value: [] } }],
            [`GET ${DB}/throughputSettings/default`]: [
                { status: 200, body: { name: 'o1', properties: { resource: { throughput: 400 } } } },
            ],
        });
        await expect(
            createResourceService(host).getDeleteFeedbackEligibility({ kind: 'database', databaseId: 'db1' }),
        ).resolves.toBe(true);
    });
});
