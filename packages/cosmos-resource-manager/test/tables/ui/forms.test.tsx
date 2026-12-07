/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CreateTablesTableForm,
    LegacyCreateTablesTableForm,
    LegacyDeleteTablesTableForm,
    ResourceCreatorStylesProvider,
    useCreateTablesTable,
    useDeleteTablesTable,
    type AccountSnapshot,
    type CreatedEvent,
    type DataPlaneTransport,
    type DeletedEvent,
    type HostContext,
} from '../../../src/tables/index.js';
import { armAccount, createFakeHttpClient } from '../../shared/fakes.js';

// Selectors Data Explorer's Playwright test uses on these panels (test/tables/container.spec.ts: the "Table id, Example
// Table1" textbox, the autoscaleRUInput test id, "Confirm by typing the table id" and the OK button) are asserted below
// so the flagged panels can run the same E2E flow.

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Tables',
    capabilities: ['EnableTable'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 2,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'Learning',
    ...overrides,
});

/** A Tables account's data plane: `TablesDB` (shared or not) with `tables`, or no `TablesDB` at all. */
const dataPlane = (
    tables: string[] | undefined = [],
    options: { shared?: boolean; credentialKind?: DataPlaneTransport['credentialKind'] } = {},
): DataPlaneTransport => ({
    credentialKind: options.credentialKind ?? 'key',
    listDatabases: vi.fn(async () => (tables ? [{ id: 'TablesDB', selfLink: 'dbs/tdb/' }] : [])),
    listContainers: vi.fn(async () => (tables ?? []).map((id) => ({ id }))),
    listOffers: vi.fn(async () =>
        options.shared ? [{ id: 'o', resource: 'dbs/tdb/', content: { offerThroughput: 400 } }] : [],
    ),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: false })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

/** A Data Explorer Table connection-string session: everything over the host's Cosmos DB client. */
const makeHost = (transport: DataPlaneTransport, snapshot: AccountSnapshot = account()): HostContext => ({
    accountSnapshot: snapshot,
    authType: 'ConnectionString',
    transport: { mode: 'auto', dataPlane: transport, reads: 'dataPlane' },
    credentials: {},
});

const Provider: React.FunctionComponent<{ children: React.ReactNode }> = ({ children }) => (
    <FluentProvider theme={webLightTheme}>{children}</FluentProvider>
);

const TableHost: React.FunctionComponent<{ host: HostContext; onCreated?(event: CreatedEvent): void }> = ({
    host,
    onCreated,
}) => (
    <Provider>
        <LegacyCreateTablesTableForm controller={useCreateTablesTable(host, { onCreated })} />
    </Provider>
);

const DefaultTableHost: React.FunctionComponent<{ host: HostContext; onCreated?(event: CreatedEvent): void }> = ({
    host,
    onCreated,
}) => (
    <Provider>
        <CreateTablesTableForm controller={useCreateTablesTable(host, { onCreated })} onCancel={vi.fn()} />
    </Provider>
);

const okButton = (): HTMLElement => document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!;

const QuickstartTableHost: React.FunctionComponent<{ host: HostContext; onCreated?(event: CreatedEvent): void }> = ({
    host,
    onCreated,
}) => (
    <Provider>
        <CreateTablesTableForm controller={useCreateTablesTable(host, { isQuickstart: true, onCreated })} />
    </Provider>
);

const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

/** Playwright's default name matching: case-insensitive substring. */
const named = (name: string): RegExp => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

describe('LegacyCreateTablesTableForm', () => {
    it("fills Data Explorer's E2E selectors and creates in TablesDB with /'$pk' and no fullTextPolicy", async () => {
        const transport = dataPlane(undefined);
        const onCreated = vi.fn();
        const { container } = render(<TableHost host={makeHost(transport)} onCreated={onCreated} />);
        const id = await screen.findByRole('textbox', { name: 'Table id, Example Table1' });
        expect(id.getAttribute('placeholder')).toBe('e.g., Table1');
        expect(screen.getByText('Table id')).toBeTruthy();
        expect(screen.getByText('Table throughput (autoscale)')).toBeTruthy();
        // No database, partition key or Advanced section for Tables.
        expect(screen.queryByText(/Database id/)).toBeNull();
        expect(screen.queryByRole('textbox', { name: /Partition key/i })).toBeNull();
        fireEvent.change(id, { target: { value: 't1' } });
        fireEvent.change(container.querySelector('[data-test="autoscaleRUInput"]')!, { target: { value: '1000' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const [databaseBody, containerBody] = vi.mocked(transport.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'TablesDB' });
        expect(containerBody).toMatchObject({
            id: 't1',
            partitionKey: { paths: ["/'$pk'"], kind: 'Hash', version: 2 },
            maxThroughput: 1000,
        });
        expect(containerBody).not.toHaveProperty('fullTextPolicy');
    });

    it('caps throughput at 10,000 RU/s: the manual label, an inline error as soon as it is typed, and a blocked submit', async () => {
        const transport = dataPlane();
        render(<TableHost host={makeHost(transport)} />);
        fireEvent.change(await screen.findByRole('textbox', { name: 'Table id, Example Table1' }), {
            target: { value: 't1' },
        });
        fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
        expect(screen.getByText('Table throughput (400 - 10000 RU/s)')).toBeTruthy();
        const ru = screen.getByRole('spinbutton');
        fireEvent.change(ru, { target: { value: '10100' } });
        expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(1);
        fireEvent.click(okButton());
        await waitFor(() =>
            expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(2),
        );
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('shared TablesDB: dedicated-throughput checkbox, throughput hidden until checked, free-tier indexing', async () => {
        const host = makeHost(dataPlane(['t0'], { shared: true }), account({ enableFreeTier: true }));
        const { container } = render(<TableHost host={host} />);
        const checkbox = await screen.findByRole('checkbox', {
            name: /Provision dedicated throughput for this table/i,
        });
        expect(screen.getByRole('radiogroup', { name: 'Indexing' })).toBeTruthy();
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).toBeNull();
        fireEvent.click(checkbox);
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();
    });

    it("ARM (Portal): GET then PUT …/tables/{id}; an existing table shows Explorer's message", async () => {
        const fake = createFakeHttpClient({
            'GET /tables?': [{ status: 200, body: { value: [] } }],
            'GET /tables/t1?': [{ status: 200, body: { name: 't1' } }],
        });
        const host: HostContext = {
            account: armAccount,
            accountSnapshot: account(),
            authType: 'AAD',
            transport: { mode: 'arm', httpClient: fake.client, lro: { initialDelayMs: 1 } },
            credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        };
        render(<TableHost host={host} />);
        fireEvent.change(await screen.findByRole('textbox', { name: 'Table id, Example Table1' }), {
            target: { value: 't1' },
        });
        fireEvent.click(okButton());
        expect(await screen.findByText('Create table failed: table with id t1 already exists')).toBeTruthy();
        expect(fake.requests.some((request) => request.method === 'PUT')).toBe(false);
    });

    it('applies the legacyCreateTablesTableForm provider entry and its fields', async () => {
        const host = makeHost(dataPlane());
        const StyledHost = () => <LegacyCreateTablesTableForm controller={useCreateTablesTable(host)} />;
        const { container } = render(
            <Provider>
                <ResourceCreatorStylesProvider
                    styles={{
                        legacyCreateTablesTableForm: { root: 'host-root', fields: { tableId: { input: 'host-id' } } },
                    }}
                >
                    <StyledHost />
                </ResourceCreatorStylesProvider>
            </Provider>,
        );
        await screen.findByRole('textbox', { name: 'Table id, Example Table1' });
        expect(container.querySelector('form')?.className).toContain('host-root');
        expect(container.querySelector('.host-id')).not.toBeNull();
    });
});

describe('CreateTablesTableForm (Recommended setup design)', () => {
    const footerButtons = (container: HTMLElement): string[] =>
        Array.from(container.querySelectorAll('form > div:nth-of-type(2) button')).map(
            (button) => button.textContent ?? '',
        );

    it('shows the name, the Throughput row and the footer; the name error is inline and focused; creates in TablesDB', async () => {
        const transport = dataPlane(undefined);
        const onCreated = vi.fn();
        const { container } = render(<DefaultTableHost host={makeHost(transport)} onCreated={onCreated} />);
        const name = await screen.findByRole('textbox', { name: 'Table name' });
        expect(name.id).toBe('collectionId');
        expect(screen.getByRole('heading', { name: 'Recommended setup' })).toBeTruthy();
        expect(within(screen.getByRole('group', { name: 'Throughput' })).getByText(/^Autoscale up to/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Additional table settings/ })).toBeNull();
        expect(footerButtons(container)).toEqual(['Cancel', 'Review + create']);

        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        const error = await screen.findByRole('alert');
        expect(error.textContent).toBe('Table name is required');
        await waitFor(() => expect(document.activeElement).toBe(name));
        expect(transport.createContainer).not.toHaveBeenCalled();

        fireEvent.change(name, { target: { value: 't1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const [databaseBody, containerBody] = vi.mocked(transport.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'TablesDB' });
        expect(containerBody).toMatchObject({
            id: 't1',
            partitionKey: { paths: ["/'$pk'"], kind: 'Hash', version: 2 },
        });
    });

    it('caps throughput at 10,000 RU/s: the error shows as soon as it is typed, stays while collapsed and blocks submit', async () => {
        const transport = dataPlane();
        const { container } = render(<DefaultTableHost host={makeHost(transport)} />);
        fireEvent.change(await screen.findByRole('textbox', { name: 'Table name' }), { target: { value: 't1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        expect(byId(container, 'autoscaleRUValueField').getAttribute('max')).toBe('10000');
        fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
        fireEvent.change(screen.getByRole('spinbutton', { name: 'Required RU/s' }), { target: { value: '10100' } });
        expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(screen.getByText('Manual at 10,100 RU/s')).toBeTruthy();
        expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Required RU/s' })).toBeTruthy());
        expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(1);
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('shared TablesDB: the shared summary, dedicated throughput in the editor, free-tier indexing under Additional', async () => {
        const host = makeHost(dataPlane(['t0'], { shared: true }), account({ enableFreeTier: true }));
        const { container } = render(<DefaultTableHost host={host} />);
        expect(await screen.findByText('Shares the throughput provisioned for all tables')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        const checkbox = screen.getByRole('checkbox', { name: /Provision dedicated throughput for this table/i });
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).toBeNull();
        fireEvent.click(checkbox);
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();

        const additional = screen.getByRole('button', { name: /Additional table settings/ });
        expect(additional.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(additional);
        expect(screen.getByRole('radiogroup', { name: 'Indexing' })).toBeTruthy();
    });

    it('keeps service failures in the banner and applies the createTablesTableForm provider entry', async () => {
        const fake = createFakeHttpClient({
            'GET /tables?': [{ status: 200, body: { value: [] } }],
            'GET /tables/t1?': [{ status: 200, body: { name: 't1' } }],
        });
        const host: HostContext = {
            account: armAccount,
            accountSnapshot: account(),
            authType: 'AAD',
            transport: { mode: 'arm', httpClient: fake.client, lro: { initialDelayMs: 1 } },
            credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        };
        const StyledHost = () => <CreateTablesTableForm controller={useCreateTablesTable(host)} />;
        const { container } = render(
            <Provider>
                <ResourceCreatorStylesProvider
                    styles={{
                        createTablesTableForm: { root: 'host-root', fields: { tableName: { input: 'host-name' } } },
                    }}
                >
                    <StyledHost />
                </ResourceCreatorStylesProvider>
            </Provider>,
        );
        fireEvent.change(await screen.findByRole('textbox', { name: 'Table name' }), { target: { value: 't1' } });
        expect(container.querySelector('form')?.className).toContain('host-root');
        expect(container.querySelector('.host-name')).not.toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(await screen.findByText('Create table failed: table with id t1 already exists')).toBeTruthy();
        expect(fake.requests.some((request) => request.method === 'PUT')).toBe(false);
    });
});

describe('CreateTablesTableForm quick start', () => {
    it('pre-fills SampleTable with autoscale up to 1,000 RU/s and walks the three guide steps', async () => {
        render(<QuickstartTableHost host={makeHost(dataPlane(), account({ workloadType: 'None' }))} />);
        const tour = await screen.findByTestId('quickstart-tour');
        expect(screen.getByRole('dialog', { name: /Name your table/ })).toBe(tour);
        expect(tour.getAttribute('aria-describedby')).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('quickstart-tour-next')));
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Table name' }).value).toBe('SampleTable');
        expect(
            within(screen.getByRole('group', { name: 'Throughput' })).getByText(/^Autoscale up to 1,000/),
        ).toBeTruthy();
        expect(within(tour).getByText('1 of 3')).toBeTruthy();
        expect(within(tour).getByText(/"SampleTable"/)).toBeTruthy();
        for (const title of ['Choose the throughput', 'Create and explore']) {
            fireEvent.click(screen.getByTestId('quickstart-tour-next'));
            expect(within(tour).getByText(title)).toBeTruthy();
        }
        fireEvent.click(screen.getByTestId('quickstart-tour-next'));
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
    });

    it('dismisses the guide on Escape and creates SampleTable in TablesDB with autoscale 1,000 RU/s', async () => {
        const transport = dataPlane(undefined);
        const onCreated = vi.fn<(event: CreatedEvent) => void>();
        render(
            <QuickstartTableHost host={makeHost(transport, account({ workloadType: 'None' }))} onCreated={onCreated} />,
        );
        const tour = await screen.findByTestId('quickstart-tour');
        fireEvent.keyDown(tour, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(onCreated.mock.calls[0][0]).toMatchObject({ databaseId: 'TablesDB', containerId: 'SampleTable' });
        const [databaseBody, containerBody] = vi.mocked(transport.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'TablesDB' });
        expect(containerBody).toMatchObject({ id: 'SampleTable', maxThroughput: 1000 });
    });

    it('reports an existing SampleTable instead of renaming it', async () => {
        const transport = dataPlane(['SampleTable']);
        vi.mocked(transport.createContainer).mockRejectedValueOnce(Object.assign(new Error('Conflict'), { code: 409 }));
        const onCreated = vi.fn();
        render(<QuickstartTableHost host={makeHost(transport)} onCreated={onCreated} />);
        fireEvent.keyDown(await screen.findByTestId('quickstart-tour'), { key: 'Escape' });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(await screen.findByText(/already exists/)).toBeTruthy();
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Table name' }).value).toBe('SampleTable');
        expect(onCreated).not.toHaveBeenCalled();
    });

    it('skips the throughput step on a serverless account', async () => {
        const serverless = account({ capabilities: ['EnableTable', 'EnableServerless'], capacityMode: 'Serverless' });
        render(<QuickstartTableHost host={makeHost(dataPlane(), serverless)} />);
        const tour = await screen.findByTestId('quickstart-tour');
        expect(within(tour).getByText('1 of 2')).toBeTruthy();
        fireEvent.click(screen.getByTestId('quickstart-tour-next'));
        expect(within(tour).getByText('Create and explore')).toBeTruthy();
    });

    it('shows no guide outside quick start', async () => {
        render(<DefaultTableHost host={makeHost(dataPlane())} />);
        expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Table name' })).value).toBe('');
        expect(screen.queryByTestId('quickstart-tour')).toBeNull();
    });
});

describe('LegacyDeleteTablesTableForm', () => {
    it("Data Explorer's confirmation textbox, then deletes the table in TablesDB", async () => {
        const transport = dataPlane(['t1', 't2']);
        const onDeleted = vi.fn<(event: DeletedEvent) => void>();
        const host = makeHost(transport);
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteTablesTableForm controller={useDeleteTablesTable(host, { tableId: 't1', onDeleted })} />
            </Provider>
        );
        const { container } = render(<DeleteHost />);
        const confirm = within(container).getByRole('textbox', { name: named('Confirm by typing the table id') });
        expect(screen.getByText('Table Id:')).toBeTruthy();
        expect(screen.queryByRole('combobox')).toBeNull();
        fireEvent.change(confirm, { target: { value: ' t1 ' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(vi.mocked(transport.deleteContainer).mock.calls[0].slice(0, 2)).toEqual(['TablesDB', 't1']);
    });

    it('without tableId (Portal) shows a table picker and no database picker', async () => {
        const host = makeHost(dataPlane(['t1', 't2']));
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteTablesTableForm controller={useDeleteTablesTable(host)} />
            </Provider>
        );
        render(<DeleteHost />);
        expect(await screen.findAllByRole('combobox')).toHaveLength(1);
    });

    it('T16: an Entra ID data-plane credential is not refused up front', () => {
        const host = makeHost(dataPlane(['t1'], { credentialKind: 'aad' }));
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteTablesTableForm controller={useDeleteTablesTable(host, { tableId: 't1' })} />
            </Provider>
        );
        render(<DeleteHost />);
        expect(screen.queryByText(/is not supported with Microsoft Entra ID/)).toBeNull();
        expect(okButton()).toHaveProperty('disabled', false);
    });
});
