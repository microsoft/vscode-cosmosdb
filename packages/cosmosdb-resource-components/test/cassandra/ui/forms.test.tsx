/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CreateKeyspaceForm,
    LegacyCreateKeyspaceForm,
    CreateTableForm,
    LegacyCreateTableForm,
    LegacyDeleteKeyspaceForm,
    LegacyDeleteTableForm,
    useCreateKeyspace,
    useCreateTable,
    useDeleteKeyspace,
    useDeleteTable,
    type AccountSnapshot,
    type CassandraDdlRequest,
    type CreatedEvent,
    type DataPlaneTransport,
    type DeletedEvent,
    type HostContext,
} from '../../../src/cassandra/index.js';

// Selectors Data Explorer's Playwright test uses on these panels (test/cassandra/container.spec.ts and the
// `whilePanelOpen` helper in test/fx.ts) are asserted below so the flagged panels can run the same E2E flow.

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account: AccountSnapshot = {
    apiKind: 'Cassandra',
    capabilities: ['EnableCassandra'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
};

/** `keyspaces` maps each keyspace id to its table ids; `shared` keyspaces get an offer. */
const dataPlane = (keyspaces: Record<string, string[]> = {}, shared: string[] = []): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => Object.keys(keyspaces).map((id) => ({ id, selfLink: `dbs/${id}/` }))),
    listContainers: vi.fn(async (keyspaceId: string) => (keyspaces[keyspaceId] ?? []).map((id) => ({ id }))),
    listOffers: vi.fn(async () =>
        shared.map((id) => ({ id: `o-${id}`, resource: `dbs/${id}/`, content: { offerThroughput: 400 } })),
    ),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: false })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

const makeHost = (transport: DataPlaneTransport, statements?: string[]): HostContext => ({
    accountSnapshot: account,
    transport: {
        mode: 'dataPlane',
        dataPlane: transport,
        cassandraProxy: statements
            ? {
                  executeDdl: async (request: CassandraDdlRequest) => {
                      statements.push(request.statement);
                  },
              }
            : undefined,
    },
    credentials: {},
});

const Provider: React.FunctionComponent<{ children: React.ReactNode }> = ({ children }) => (
    <FluentProvider theme={webLightTheme}>{children}</FluentProvider>
);

const TableHost: React.FunctionComponent<{
    host: HostContext;
    keyspaceId?: string;
    onCreated?(event: CreatedEvent): void;
}> = ({ host, keyspaceId, onCreated }) => (
    <Provider>
        <LegacyCreateTableForm
            controller={useCreateTable(host, { initialKeyspaceId: keyspaceId, onCreated })}
            autoFocus
        />
    </Provider>
);

const DefaultTableHost: React.FunctionComponent<{
    host: HostContext;
    keyspaceId?: string;
    isQuickstart?: boolean;
    onCreated?(event: CreatedEvent): void;
}> = ({ host, keyspaceId, isQuickstart, onCreated }) => (
    <Provider>
        <CreateTableForm
            controller={useCreateTable(host, { initialKeyspaceId: keyspaceId, isQuickstart, onCreated })}
            onCancel={vi.fn()}
            autoFocus
        />
    </Provider>
);

const footerButtons = (): string[] =>
    Array.from(document.querySelectorAll('form > div:nth-of-type(2) button')).map((button) => button.textContent ?? '');

const okButton = (): HTMLElement => document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!;

describe('LegacyCreateKeyspaceForm', () => {
    it("shows Data Explorer's keyspace wording and creates the keyspace", async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        const host = makeHost(transport);
        const KeyspaceHost = () => (
            <Provider>
                <LegacyCreateKeyspaceForm controller={useCreateKeyspace(host, { onCreated })} autoFocus />
            </Provider>
        );
        render(<KeyspaceHost />);
        const input = await screen.findByPlaceholderText('Type a new keyspace id');
        expect(screen.getByText('Keyspace id')).toBeTruthy();
        expect(document.activeElement).toBe(input);
        fireEvent.change(input, { target: { value: 'ks1' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: 'ks1' }, expect.anything());
    });

    it('trims the keyspace id and warns, without blocking, about unconventional CQL names (F1, F2)', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        const host = makeHost(transport);
        const KeyspaceHost = () => (
            <Provider>
                <LegacyCreateKeyspaceForm controller={useCreateKeyspace(host, { onCreated })} />
            </Provider>
        );
        render(<KeyspaceHost />);
        const input = await screen.findByPlaceholderText('Type a new keyspace id');
        fireEvent.change(input, { target: { value: 'nk-ks-06' } });
        expect(screen.getByText(/Cassandra names normally start with a letter/)).toBeTruthy();
        expect(input.getAttribute('aria-invalid')).not.toBe('true');
        fireEvent.change(input, { target: { value: '  nk_ks04 ' } });
        expect(screen.queryByText(/Cassandra names normally start with a letter/)).toBeNull();
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ databaseId: 'nk_ks04' })));
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: 'nk_ks04' }, expect.anything());
    });
});

describe('CreateKeyspaceForm shared throughput', () => {
    const KeyspaceHost: React.FunctionComponent<{
        host: HostContext;
        sharedThroughput?: boolean;
        onCreated?(event: CreatedEvent): void;
    }> = ({ host, sharedThroughput, onCreated }) => (
        <Provider>
            <CreateKeyspaceForm controller={useCreateKeyspace(host, { sharedThroughput, onCreated })} />
        </Provider>
    );

    it('is keyspace name only without the hook option', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        render(<KeyspaceHost host={makeHost(transport)} onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new keyspace name'), { target: { value: 'ks1' } });
        expect(screen.queryByRole('checkbox')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: 'ks1' }, expect.anything());
    });

    it('renders the hook-owned field with keyspace wording and submits the shared throughput', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        render(<KeyspaceHost host={makeHost(transport)} sharedThroughput onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new keyspace name'), { target: { value: 'ks1' } });
        const checkbox = screen.getByRole('checkbox', { name: 'Share throughput across tables' });
        expect(screen.getByTestId('provision-shared-throughput')).toBe(checkbox);
        fireEvent.click(checkbox);
        const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Required RU/s' });
        expect(input.value).toBe('400');
        expect(screen.getByText('Tables in this keyspace share its throughput.')).toBeTruthy();
        fireEvent.change(input, { target: { value: '450' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(await screen.findByText('Throughput must be a multiple of 100')).toBeTruthy();
        expect(transport.createDatabase).not.toHaveBeenCalled();
        fireEvent.change(input, { target: { value: '500' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: 'ks1', throughput: 500 }, expect.anything());
    });

    it("lets a host-controlled sharedThroughput prop override the controller's", async () => {
        const onChange = vi.fn();
        const host = makeHost(dataPlane());
        const Host = () => (
            <Provider>
                <CreateKeyspaceForm
                    controller={useCreateKeyspace(host, { sharedThroughput: true })}
                    sharedThroughput={{ value: undefined, onChange }}
                />
            </Provider>
        );
        render(<Host />);
        fireEvent.click(await screen.findByRole('checkbox', { name: 'Share throughput across tables' }));
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'manual', throughput: 400 });
        expect(screen.queryByRole('spinbutton')).toBeNull();
    });
});

describe('LegacyCreateTableForm', () => {
    it("creates a keyspace and a table through the host's proxy with Data Explorer's selectors", async () => {
        const statements: string[] = [];
        const onCreated = vi.fn();
        render(<TableHost host={makeHost(dataPlane(), statements)} onCreated={onCreated} />);
        const keyspaceInput = await screen.findByPlaceholderText('Type a new keyspace id');
        expect(document.activeElement).toBe(keyspaceInput);
        expect(screen.getByRole('radio', { name: 'Create new keyspace' })).toBeTruthy();
        expect(screen.getByRole('textbox', { name: 'Table schema' })).toHaveProperty(
            'value',
            '(userid int, name text, email text, PRIMARY KEY (userid))',
        );
        expect(document.querySelector('[data-test="autoscaleRUInput"]')).toBeTruthy();
        fireEvent.change(keyspaceInput, { target: { value: 'ks1' } });
        expect(screen.getByText('CREATE TABLE ks1.')).toBeTruthy();
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 'users' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(statements).toEqual([
            "CREATE KEYSPACE ks1 WITH REPLICATION = { 'class' : 'SimpleStrategy', 'replication_factor' : 3 };",
            'CREATE TABLE ks1.users (userid int, name text, email text, PRIMARY KEY (userid)) WITH cosmosdb_autoscale_max_throughput=4000;',
        ]);
    });

    it("preselects the host's keyspace and detects shared throughput (deviations 1 and 2)", async () => {
        const statements: string[] = [];
        render(<TableHost host={makeHost(dataPlane({ shared: [] }, ['shared']), statements)} keyspaceId="shared" />);
        const dedicated = await screen.findByRole('checkbox', {
            name: 'Provision dedicated throughput for this table',
        });
        expect(document.querySelector('[data-test="autoscaleRUInput"]')).toBeNull();
        fireEvent.click(dedicated);
        expect(document.querySelector('[data-test="autoscaleRUInput"]')).toBeTruthy();
        fireEvent.click(dedicated);
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 't1' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(statements).toHaveLength(1));
        expect(statements[0]).toBe('CREATE TABLE shared.t1 (userid int, name text, email text, PRIMARY KEY (userid));');
    });

    it('parses the column definitions on the ARM path and blocks submit on errors', async () => {
        const transport = dataPlane();
        const host = makeHost(transport);
        render(<TableHost host={host} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new keyspace id'), { target: { value: 'ks1' } });
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 't1' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Table schema' }), {
            target: { value: '(a int, b text)' },
        });
        expect(await screen.findByText('The table schema needs a PRIMARY KEY.')).toBeTruthy();
        fireEvent.click(okButton());
        expect(await screen.findByText('Fix the table schema before creating the table.')).toBeTruthy();
    });

    it('shows a partial success and switches to the created keyspace for the retry (deviation 12)', async () => {
        const host = makeHost(dataPlane());
        host.transport.cassandraProxy = {
            executeDdl: async (request) => {
                if (request.kind === 'createTable') {
                    // oxlint-disable-next-line typescript/only-throw-error
                    throw { status: 400, message: 'Invalid column type' };
                }
            },
        };
        render(<TableHost host={host} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new keyspace id'), { target: { value: 'ks1' } });
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 't1' } });
        fireEvent.click(okButton());
        expect(
            await screen.findByText('Keyspace ks1 was created, but creating table t1 failed: Invalid column type'),
        ).toBeTruthy();
        expect(screen.getByRole('radio', { name: 'Use existing keyspace' })).toHaveProperty('checked', true);
    });

    it('shows the keyspace and table CQL-name notes as warnings, not errors (F3)', async () => {
        const statements: string[] = [];
        render(<TableHost host={makeHost(dataPlane(), statements)} />);
        const keyspaceInput = await screen.findByPlaceholderText('Type a new keyspace id');
        fireEvent.change(keyspaceInput, { target: { value: 'at-ks-25' } });
        const tableInput = screen.getByPlaceholderText('Enter table Id');
        fireEvent.change(tableInput, { target: { value: 'order-items' } });
        expect(screen.getAllByText(/Cassandra names normally start with a letter/)).toHaveLength(2);
        expect(keyspaceInput.getAttribute('aria-invalid')).not.toBe('true');
        expect(tableInput.getAttribute('aria-invalid')).not.toBe('true');
        fireEvent.click(okButton());
        await waitFor(() => expect(statements).toHaveLength(2));
    });
});

describe('CreateTableForm (Recommended setup design)', () => {
    it('puts the unchanged CREATE TABLE prefix, table id and column definitions in the Schema row; same statements', async () => {
        const statements: string[] = [];
        const onCreated = vi.fn();
        render(<DefaultTableHost host={makeHost(dataPlane(), statements)} onCreated={onCreated} />);
        const keyspaceInput = await screen.findByPlaceholderText('Type a new keyspace name');
        expect(document.activeElement).toBe(keyspaceInput);
        expect(screen.getByText('Keyspace name')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Recommended setup' })).toBeTruthy();
        expect(footerButtons()).toEqual(['Cancel', 'Review + create']);
        const row = screen.getByRole('group', { name: 'Schema' });
        expect(within(row).getByText('Enter CQL command to create the table.')).toBeTruthy();
        expect(within(row).getByRole('link', { name: 'Learn more' })).toBeTruthy();
        const tableId = within(row).getByPlaceholderText('Enter table Id');
        expect(tableId.id).toBe('cassandra-table-id');
        expect(within(row).getByRole('textbox', { name: 'Table schema' }).id).toBe('editor-area');
        fireEvent.change(keyspaceInput, { target: { value: 'ks1' } });
        expect(within(row).getByText('CREATE TABLE ks1.')).toBeTruthy();
        fireEvent.change(tableId, { target: { value: 'users' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(statements).toEqual([
            "CREATE KEYSPACE ks1 WITH REPLICATION = { 'class' : 'SimpleStrategy', 'replication_factor' : 3 };",
            'CREATE TABLE ks1.users (userid int, name text, email text, PRIMARY KEY (userid)) WITH cosmosdb_autoscale_max_throughput=4000;',
        ]);
    });

    it('shared keyspace: the shared summary and dedicated throughput in the editor', async () => {
        const statements: string[] = [];
        render(
            <DefaultTableHost host={makeHost(dataPlane({ shared: [] }, ['shared']), statements)} keyspaceId="shared" />,
        );
        expect(await screen.findByText('Shared with keyspace shared')).toBeTruthy();
        expect(screen.getByText('Tables in this keyspace share its throughput.')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        const dedicated = screen.getByRole('checkbox', { name: 'Provision dedicated throughput for this table' });
        fireEvent.click(dedicated);
        expect(document.querySelector('[data-test="autoscaleRUInput"]')).toBeTruthy();
        fireEvent.click(dedicated);
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 't1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(statements).toHaveLength(1));
        expect(statements[0]).toBe('CREATE TABLE shared.t1 (userid int, name text, email text, PRIMARY KEY (userid));');
    });

    it('ARM path: lists parse errors and shows the blocking schema error in the Schema row, focusing the definitions', async () => {
        const transport = dataPlane();
        render(<DefaultTableHost host={makeHost(transport)} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new keyspace name'), { target: { value: 'ks1' } });
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 't1' } });
        const schema = screen.getByRole('textbox', { name: 'Table schema' });
        fireEvent.change(schema, { target: { value: '(a int, b text)' } });
        expect(await screen.findByText('The table schema needs a PRIMARY KEY.')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        const row = screen.getByRole('group', { name: 'Schema' });
        const error = await within(row).findByText('Fix the table schema before creating the table.');
        expect(error.closest('[role="alert"]')?.getAttribute('data-severity')).toBe('error');
        expect(screen.getAllByText('Fix the table schema before creating the table.')).toHaveLength(1);
        await waitFor(() => expect(document.activeElement).toBe(schema));
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('keeps the partial success in the banner and switches to the created keyspace for the retry', async () => {
        const host = makeHost(dataPlane());
        host.transport.cassandraProxy = {
            executeDdl: async (request) => {
                if (request.kind === 'createTable') {
                    // oxlint-disable-next-line typescript/only-throw-error
                    throw { status: 400, message: 'Invalid column type' };
                }
            },
        };
        render(<DefaultTableHost host={host} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new keyspace name'), { target: { value: 'ks1' } });
        fireEvent.change(screen.getByPlaceholderText('Enter table Id'), { target: { value: 't1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(
            await screen.findByText('Keyspace ks1 was created, but creating table t1 failed: Invalid column type'),
        ).toBeTruthy();
        expect(screen.getByRole('radio', { name: 'Use existing keyspace' })).toHaveProperty('checked', true);
    });

    it('shows the CQL-name notes as warnings that never block (F3)', async () => {
        const statements: string[] = [];
        render(<DefaultTableHost host={makeHost(dataPlane(), statements)} />);
        const keyspaceInput = await screen.findByPlaceholderText('Type a new keyspace name');
        fireEvent.change(keyspaceInput, { target: { value: 'at-ks-25' } });
        const tableInput = screen.getByPlaceholderText('Enter table Id');
        fireEvent.change(tableInput, { target: { value: 'order-items' } });
        expect(screen.getAllByText(/Cassandra names normally start with a letter/)).toHaveLength(2);
        expect(keyspaceInput.getAttribute('aria-invalid')).not.toBe('true');
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(statements).toHaveLength(2));
    });
});

describe('CreateTableForm quick start', () => {
    it('pre-fills the sample keyspace and table and walks the four guide steps', async () => {
        render(<DefaultTableHost host={makeHost(dataPlane({ SampleKeyspace: [] }))} isQuickstart />);
        const tour = await screen.findByTestId('quickstart-tour');
        expect(screen.getByPlaceholderText<HTMLInputElement>('Type a new keyspace name').value).toBe(
            'SampleKeyspace_2',
        );
        expect(screen.getByPlaceholderText<HTMLInputElement>('Enter table Id').value).toBe('SampleTable');
        expect(within(tour).getByText('1 of 4')).toBeTruthy();
        expect(within(tour).getByText('Choose a keyspace')).toBeTruthy();
        expect(within(tour).getByText(/"SampleKeyspace_2"/)).toBeTruthy();
        for (const title of ['Name your table', 'Define the columns', 'Create and explore']) {
            fireEvent.click(screen.getByTestId('quickstart-tour-next'));
            expect(within(tour).getByText(title)).toBeTruthy();
        }
        expect(within(tour).getByText('4 of 4')).toBeTruthy();
        fireEvent.click(screen.getByTestId('quickstart-tour-next'));
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
    });

    it('dismisses the guide on Escape and creates the sample table with 1,000 RU/s autoscale', async () => {
        const statements: string[] = [];
        const onCreated = vi.fn();
        render(<DefaultTableHost host={makeHost(dataPlane(), statements)} isQuickstart onCreated={onCreated} />);
        const tour = await screen.findByTestId('quickstart-tour');
        fireEvent.keyDown(tour, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(statements).toEqual([
            "CREATE KEYSPACE SampleKeyspace WITH REPLICATION = { 'class' : 'SimpleStrategy', 'replication_factor' : 3 };",
            'CREATE TABLE SampleKeyspace.SampleTable (userid int, name text, email text, PRIMARY KEY (userid)) WITH cosmosdb_autoscale_max_throughput=1000;',
        ]);
    });

    it('shows no guide outside quick start', async () => {
        render(<DefaultTableHost host={makeHost(dataPlane())} />);
        await screen.findByPlaceholderText('Type a new keyspace name');
        expect(screen.queryByTestId('quickstart-tour')).toBeNull();
    });
});

describe('Delete forms', () => {
    it("deletes a keyspace after typing its id, with Data Explorer's prompt", async () => {
        const transport = dataPlane({ ks1: [] });
        const onDeleted = vi.fn<(event: DeletedEvent) => void>();
        const host = makeHost(transport);
        const Host = () => (
            <Provider>
                <LegacyDeleteKeyspaceForm controller={useDeleteKeyspace(host, { keyspaceId: 'ks1', onDeleted })} />
            </Provider>
        );
        render(<Host />);
        const confirm = await screen.findByRole('textbox', { name: /Confirm by typing the Keyspace id/ });
        fireEvent.change(confirm, { target: { value: 'ks1' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(transport.deleteDatabase).toHaveBeenCalledWith('ks1', undefined);
    });

    it("deletes a table, with Data Explorer's lower-case prompt", async () => {
        const transport = dataPlane({ ks1: ['t1', 't2'] });
        const onDeleted = vi.fn();
        const host = makeHost(transport);
        const Host = () => (
            <Provider>
                <LegacyDeleteTableForm
                    controller={useDeleteTable(host, { keyspaceId: 'ks1', tableId: 't1', onDeleted })}
                />
            </Provider>
        );
        render(<Host />);
        expect(screen.getByText('Table Id:')).toBeTruthy();
        fireEvent.change(await screen.findByRole('textbox', { name: /Confirm by typing the table id/ }), {
            target: { value: 't1' },
        });
        fireEvent.click(okButton());
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(transport.deleteContainer).toHaveBeenCalledWith('ks1', 't1', undefined);
    });

    it('shows keyspace and table pickers when the host passes no ids', async () => {
        const host = makeHost(dataPlane({ ks1: ['t1'] }));
        const Host = () => (
            <Provider>
                <LegacyDeleteTableForm controller={useDeleteTable(host)} />
            </Provider>
        );
        render(<Host />);
        expect(await screen.findByText('Keyspace')).toBeTruthy();
        expect(screen.getByText('Table')).toBeTruthy();
    });
});
