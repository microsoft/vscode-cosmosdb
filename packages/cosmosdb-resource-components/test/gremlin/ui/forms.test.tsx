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
    CreateGraphForm,
    CreateGremlinDatabaseForm,
    createTranslator,
    LegacyCreateGraphForm,
    LegacyCreateGremlinDatabaseForm,
    LegacyDeleteGraphForm,
    LegacyDeleteGremlinDatabaseForm,
    ResourceCreatorStylesProvider,
    useCreateGraph,
    useCreateGremlinDatabase,
    useDeleteGraph,
    useDeleteGremlinDatabase,
    type AccountSnapshot,
    type CreatedEvent,
    type DataPlaneTransport,
    type DeletedEvent,
    type HostContext,
    type StringOverrides,
} from '../../../src/gremlin/index.js';
import { armAccount, createFakeHttpClient } from '../../shared/fakes.js';

// Selectors Data Explorer's Playwright test uses on these panels (test/gremlin/container.spec.ts and the
// `whilePanelOpen` helper in test/fx.ts) are asserted below so the flagged panels can run the same E2E flow.

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Gremlin',
    capabilities: ['EnableGremlin'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

/** `databases` maps each database id to its graph ids; `shared` databases get an offer. */
const dataPlane = (databases: Record<string, string[]> = {}, shared: string[] = []): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => Object.keys(databases).map((id) => ({ id, selfLink: `dbs/${id}/` }))),
    listContainers: vi.fn(async (databaseId: string) => (databases[databaseId] ?? []).map((id) => ({ id }))),
    listOffers: vi.fn(async () =>
        shared.map((id) => ({ id: `o-${id}`, resource: `dbs/${id}/`, content: { offerThroughput: 400 } })),
    ),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: true })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

/** A Data Explorer Gremlin connection-string session: everything over the host's Cosmos DB client. */
const makeHost = (
    transport: DataPlaneTransport,
    snapshot: AccountSnapshot = account(),
    strings?: StringOverrides,
): HostContext => ({
    accountSnapshot: snapshot,
    authType: 'ConnectionString',
    transport: { mode: 'auto', dataPlane: transport },
    credentials: {},
    strings,
});

const Provider: React.FunctionComponent<{ children: React.ReactNode }> = ({ children }) => (
    <FluentProvider theme={webLightTheme}>{children}</FluentProvider>
);

const GraphHost: React.FunctionComponent<{
    host: HostContext;
    databaseId?: string;
    onCreated?(event: CreatedEvent): void;
    partitionKeyPattern?: string;
    partitionKeyTitle?: string;
}> = ({ host, databaseId, onCreated, partitionKeyPattern, partitionKeyTitle }) => (
    <Provider>
        <LegacyCreateGraphForm
            controller={useCreateGraph(host, { initialDatabaseId: databaseId, onCreated })}
            partitionKeyPattern={partitionKeyPattern}
            partitionKeyTitle={partitionKeyTitle}
        />
    </Provider>
);

const DefaultGraphHost: React.FunctionComponent<{
    host: HostContext;
    databaseId?: string;
    isQuickstart?: boolean;
    onCreated?(event: CreatedEvent): void;
    vsCodeAdvisorHref?: string | false;
}> = ({ host, databaseId, isQuickstart, onCreated, vsCodeAdvisorHref }) => (
    <Provider>
        <CreateGraphForm
            controller={useCreateGraph(host, { initialDatabaseId: databaseId, isQuickstart, onCreated })}
            onCancel={vi.fn()}
            vsCodeAdvisorHref={vsCodeAdvisorHref}
        />
    </Provider>
);

const footerButtons = (container: HTMLElement): string[] =>
    Array.from(container.querySelectorAll('form > div:nth-of-type(2) button')).map(
        (button) => button.textContent ?? '',
    );

const fillDefaultGraph = async (partitionKey: string): Promise<HTMLInputElement> => {
    fireEvent.change(await screen.findByPlaceholderText('Type a new database name'), { target: { value: 'db1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Graph name' }), { target: { value: 'g1' } });
    const key = screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' });
    fireEvent.change(key, { target: { value: '/x' } });
    fireEvent.change(key, { target: { value: partitionKey } });
    return key;
};

const okButton = (): HTMLElement => document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!;

/** Playwright's default name matching: case-insensitive substring. */
const named = (name: string): RegExp => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

const fillNewGraph = async (partitionKey: string): Promise<void> => {
    fireEvent.change(await screen.findByPlaceholderText('Type a new database id'), { target: { value: 'db1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Graph id, Example Graph1' }), { target: { value: 'g1' } });
    const key = screen.getByRole('textbox', { name: 'Partition key' });
    fireEvent.change(key, { target: { value: '/x' } });
    fireEvent.change(key, { target: { value: partitionKey } });
};

describe('LegacyCreateGraphForm', () => {
    it("fills Data Explorer's E2E selectors and creates over the data plane without fullTextPolicy", async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        const { container } = render(<GraphHost host={makeHost(transport)} onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database id'), { target: { value: 'db1' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Graph id, Example Graph1' }), {
            target: { value: 'g1' },
        });
        const key = screen.getByRole('textbox', { name: 'Partition key' });
        expect(key.id).toBe('addCollection-partitionKeyValue');
        expect(key.getAttribute('placeholder')).toBe('e.g., /address');
        fireEvent.change(key, { target: { value: 'pk' } });
        expect(key).toHaveProperty('value', '/pk');
        fireEvent.change(container.querySelector('[data-test="autoscaleRUInput"]')!, { target: { value: '1000' } });
        expect(screen.getByText('Database id')).toBeTruthy();
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const [databaseBody, containerBody] = vi.mocked(transport.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'db1' });
        expect(containerBody).toMatchObject({
            id: 'g1',
            partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
            maxThroughput: 1000,
        });
        expect(containerBody).not.toHaveProperty('fullTextPolicy');
    });

    it('renders no Advanced section, unique keys or analytical store (F3)', async () => {
        render(<GraphHost host={makeHost(dataPlane())} />);
        await screen.findByPlaceholderText('Type a new database id');
        expect(screen.queryByRole('button', { name: 'Advanced' })).toBeNull();
        expect(screen.queryByText(/unique key/i)).toBeNull();
        expect(screen.queryByText(/analytical store/i)).toBeNull();
    });

    it.each(['/id', '/ID', '/Label', '/id '])(
        'blocks the reserved key %j with the localized banner (F1, F2, GR17)',
        async (value) => {
            const transport = dataPlane();
            render(<GraphHost host={makeHost(transport)} />);
            await fillNewGraph(value);
            fireEvent.click(okButton());
            expect(await screen.findByText('/id and /label as partition keys are not allowed for graph.')).toBeTruthy();
            expect(transport.createContainer).not.toHaveBeenCalled();
        },
    );

    it('the reserved-key message is a host-overridable string (F2)', async () => {
        const host = makeHost(dataPlane(), account(), { 'validation.graphPartitionKeyReserved': 'Reservado' });
        render(<GraphHost host={host} />);
        await fillNewGraph('/label');
        fireEvent.click(okButton());
        expect(await screen.findByText('Reservado')).toBeTruthy();
    });

    it('blocks an empty or whitespace-only key with the model message, not a native required (GR16)', async () => {
        const transport = dataPlane();
        render(<GraphHost host={makeHost(transport)} />);
        await fillNewGraph('   ');
        const key = screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' });
        expect(key.hasAttribute('required')).toBe(false);
        // Current browsers ignore the `v`-flag-invalid pattern, so only the model checks the key.
        vi.spyOn(key, 'reportValidity').mockReturnValue(true);
        fireEvent.click(okButton());
        expect(await screen.findByText('Partition key is required')).toBeTruthy();
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('blocks `/a/b` natively only where the engine accepts the pattern (G3, SG5)', async () => {
        const transport = dataPlane();
        render(<GraphHost host={makeHost(transport)} />);
        await fillNewGraph('/a/b');
        const key = screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' });
        // The `v` flag rejects an unescaped `/` in a class, so jsdom ignores the pattern there (see GR16).
        const patternIsHonored = (() => {
            try {
                new RegExp(`^(?:${key.getAttribute('pattern')})$`, 'v');
                return true;
            } catch {
                return false;
            }
        })();
        expect(key.validity.patternMismatch).toBe(patternIsHonored);

        if (!patternIsHonored) {
            return;
        }

        fireEvent.click(okButton());
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(screen.queryByText('Partition key is required')).toBeNull();
        expect(transport.createContainer).not.toHaveBeenCalled();
        fireEvent.change(key, { target: { value: '/a' } });
        expect(key.validity.patternMismatch).toBe(false);
    });

    it("keeps Data Explorer's native pattern and title, and stops the submit when the input reports invalid (G3, GR15)", async () => {
        const transport = dataPlane();
        render(<GraphHost host={makeHost(transport)} />);
        await fillNewGraph('/a/b');
        const key = screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' });
        expect(key.getAttribute('pattern')).toBe('^/[^/]*');
        expect(key.getAttribute('title')).toBe('May not use composite partition key');
        const reportValidity = vi.spyOn(key, 'reportValidity').mockReturnValue(false);
        fireEvent.click(okButton());
        expect(reportValidity).toHaveBeenCalledTimes(1);
        // A native block happens before the panel's own validation, so no banner and no request.
        expect(screen.queryByRole('alert')).toBeNull();
        expect(transport.createContainer).not.toHaveBeenCalled();

        reportValidity.mockReturnValue(true);
        fireEvent.click(okButton());
        await waitFor(() => expect(transport.createContainer).toHaveBeenCalled());
        expect(vi.mocked(transport.createContainer).mock.calls[0][1]).toMatchObject({
            partitionKey: { paths: ['/a/b'] },
        });
    });

    it('lets a host drop or replace the pattern and title (GR23)', async () => {
        render(
            <GraphHost host={makeHost(dataPlane())} partitionKeyPattern="" partitionKeyTitle="Sin clave compuesta" />,
        );
        const key = await screen.findByRole('textbox', { name: 'Partition key' });
        expect(key.hasAttribute('pattern')).toBe(false);
        expect(key.getAttribute('title')).toBe('Sin clave compuesta');
    });

    it('preselects the database from the menu and offers dedicated throughput and free-tier indexing in a shared one', async () => {
        const host = makeHost(dataPlane({ shared: [] }, ['shared']), account({ enableFreeTier: true }));
        const { container } = render(<GraphHost host={host} databaseId="shared" />);
        expect(await screen.findByRole('radio', { name: /Use existing/i })).toHaveProperty('checked', true);
        expect(screen.getByRole('radiogroup', { name: 'Indexing' })).toBeTruthy();
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).toBeNull();
        fireEvent.click(screen.getByRole('checkbox', { name: /Provision dedicated throughput for this graph/i }));
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();
    });

    it('ARM: after the database is created but the graph fails, switches to Use existing for the retry (I8)', async () => {
        const fake = createFakeHttpClient({
            'GET /gremlinDatabases?': [{ status: 200, body: { value: [] } }],
            'GET /gremlinDatabases/db1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /gremlinDatabases/db1?': [{ status: 200, body: {} }],
            'GET /gremlinDatabases/db1/graphs/g1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /gremlinDatabases/db1/graphs/g1?': [
                { status: 400, body: { error: { code: 'BadRequest', message: 'Partition key is invalid' } } },
                { status: 200, body: {} },
            ],
        });
        const host: HostContext = {
            account: armAccount,
            accountSnapshot: account(),
            authType: 'AAD',
            transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 } },
            credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        };
        const onCreated = vi.fn();
        render(<GraphHost host={host} onCreated={onCreated} />);
        await fillNewGraph('/pk');
        fireEvent.click(okButton());
        expect(
            await screen.findByText(
                /^Database db1 was created, but creating graph g1 failed: .*Partition key is invalid/,
            ),
        ).toBeTruthy();
        expect(screen.getByRole('radio', { name: /Use existing/i })).toHaveProperty('checked', true);

        const before = fake.requests.length;
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const retry = fake.requests.slice(before);
        expect(retry.map((request) => request.method)).toEqual(['GET', 'PUT']);
        expect(retry[1].url).toContain('/gremlinDatabases/db1/graphs/g1?');
    });

    it('applies the legacyCreateGraphForm and graphPartitionKeyField provider entries', async () => {
        const host = makeHost(dataPlane());
        const StyledHost = () => <LegacyCreateGraphForm controller={useCreateGraph(host)} />;
        const { container } = render(
            <Provider>
                <ResourceCreatorStylesProvider
                    styles={{
                        legacyCreateGraphForm: { root: 'host-root', fields: { partitionKey: { input: 'host-pk' } } },
                        graphPartitionKeyField: { root: 'host-pk-root' },
                    }}
                >
                    <StyledHost />
                </ResourceCreatorStylesProvider>
            </Provider>,
        );
        await screen.findByRole('textbox', { name: 'Partition key' });
        expect(container.querySelector('form')?.className).toContain('host-root');
        expect(container.querySelector('.host-pk')).not.toBeNull();
        expect(container.querySelector('.host-pk-root')).not.toBeNull();
    });
});

describe('CreateGraphForm (Recommended setup design)', () => {
    it('shows the names, the setup card with the partition key row and its VS Code footer, and creates the same graph', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        const { container } = render(<DefaultGraphHost host={makeHost(transport)} onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database name'), { target: { value: 'db1' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Graph name' }), { target: { value: 'g1' } });
        const key = screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' });
        fireEvent.change(key, { target: { value: 'pk' } });
        expect(key.id).toBe('addCollection-partitionKeyValue');
        expect(key.value).toBe('/pk');
        expect(key.getAttribute('placeholder')).toBe('e.g., /address');
        expect(key.getAttribute('pattern')).toBe('^/[^/]*');
        expect(key.getAttribute('title')).toBe('May not use composite partition key');
        expect(screen.getByText('Database name')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Recommended setup' })).toBeTruthy();
        const row = screen.getByRole('group', { name: 'Partition key' });
        expect(within(row).getByText('Required. A single property path, for example /city.')).toBeTruthy();
        expect(
            within(row)
                .getByRole('link', { name: /Open in VS Code/ })
                .getAttribute('href'),
        ).toBe('vscode:extension/ms-azuretools.vscode-cosmosdb');
        expect(within(row).queryByRole('button', { name: /Copilot/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Additional graph settings/ })).toBeNull();
        expect(footerButtons(container)).toEqual(['Cancel', 'Review + create']);

        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const [databaseBody, containerBody] = vi.mocked(transport.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'db1' });
        expect(containerBody).toMatchObject({ id: 'g1', partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 } });
        expect(containerBody).not.toHaveProperty('fullTextPolicy');
    });

    it.each(['/id', '/Label'])('shows the reserved key %j under the partition key and focuses it', async (value) => {
        const transport = dataPlane();
        render(<DefaultGraphHost host={makeHost(transport)} />);
        const key = await fillDefaultGraph(value);
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        const error = await within(screen.getByRole('group', { name: 'Partition key' })).findByRole('alert');
        expect(error.textContent).toBe('/id and /label as partition keys are not allowed for graph.');
        await waitFor(() => expect(document.activeElement).toBe(key));
        expect(screen.getAllByText('/id and /label as partition keys are not allowed for graph.')).toHaveLength(1);
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('shows the required-key error inline, and keeps the native pattern check before the submit (GR15, GR16)', async () => {
        const transport = dataPlane();
        render(<DefaultGraphHost host={makeHost(transport)} />);
        const key = await fillDefaultGraph('   ');
        expect(key.hasAttribute('required')).toBe(false);
        const reportValidity = vi.spyOn(key, 'reportValidity').mockReturnValue(false);
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(reportValidity).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('alert')).toBeNull();

        reportValidity.mockReturnValue(true);
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect((await screen.findByRole('alert')).textContent).toBe('Partition key is required');
        expect(transport.createContainer).not.toHaveBeenCalled();
    });

    it('hides or retargets the VS Code footer', async () => {
        const { unmount } = render(<DefaultGraphHost host={makeHost(dataPlane())} vsCodeAdvisorHref={false} />);
        await screen.findByRole('textbox', { name: 'Partition key' });
        expect(screen.queryByRole('link', { name: /Open in VS Code/ })).toBeNull();
        unmount();
        render(<DefaultGraphHost host={makeHost(dataPlane())} vsCodeAdvisorHref="https://example.test/help" />);
        expect((await screen.findByRole('link', { name: /Open in VS Code/ })).getAttribute('href')).toBe(
            'https://example.test/help',
        );
    });

    it('shared database: the shared summary, dedicated throughput in the editor, indexing under Additional', async () => {
        const host = makeHost(dataPlane({ shared: [] }, ['shared']), account({ enableFreeTier: true }));
        const { container } = render(<DefaultGraphHost host={host} databaseId="shared" />);
        expect(await screen.findByText('Shared with database shared')).toBeTruthy();
        expect(screen.getByText('Graphs in this database share its throughput.')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /Provision dedicated throughput for this graph/i }));
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Additional graph settings/ }));
        expect(screen.getByRole('radiogroup', { name: 'Indexing' })).toBeTruthy();
    });

    it('ARM: keeps the partial-success message in the banner and switches to Use existing for the retry (I8)', async () => {
        const fake = createFakeHttpClient({
            'GET /gremlinDatabases?': [{ status: 200, body: { value: [] } }],
            'GET /gremlinDatabases/db1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /gremlinDatabases/db1?': [{ status: 200, body: {} }],
            'GET /gremlinDatabases/db1/graphs/g1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /gremlinDatabases/db1/graphs/g1?': [
                { status: 400, body: { error: { code: 'BadRequest', message: 'Partition key is invalid' } } },
                { status: 200, body: {} },
            ],
        });
        const host: HostContext = {
            account: armAccount,
            accountSnapshot: account(),
            authType: 'AAD',
            transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 } },
            credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        };
        const onCreated = vi.fn();
        render(<DefaultGraphHost host={host} onCreated={onCreated} />);
        await fillDefaultGraph('/pk');
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(
            await screen.findByText(
                /^Database db1 was created, but creating graph g1 failed: .*Partition key is invalid/,
            ),
        ).toBeTruthy();
        expect(screen.getByRole('radio', { name: /Use existing/i })).toHaveProperty('checked', true);
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
    });
});

describe('CreateGraphForm submit feedback', () => {
    it('ARM: an existing database is refused without a logged failure, and the next edit clears the banner', async () => {
        const fake = createFakeHttpClient({
            'GET /gremlinDatabases?': [{ status: 200, body: { value: [] } }],
            'GET /gremlinDatabases/db1?': [{ status: 200, body: { id: 'db1' } }],
        });
        const notifications = { progress: vi.fn(), info: vi.fn(), error: vi.fn() };
        const host: HostContext = {
            account: armAccount,
            accountSnapshot: account(),
            authType: 'AAD',
            transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 } },
            credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
            notifications,
        };
        render(<DefaultGraphHost host={host} />);
        await fillDefaultGraph('/pk');
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect((await screen.findByTestId('form-error')).textContent).toMatch(/already exists/);
        expect(fake.requests.some((request) => request.method === 'PUT')).toBe(false);
        expect(notifications.progress).not.toHaveBeenCalled();
        expect(notifications.error).not.toHaveBeenCalled();
        fireEvent.change(screen.getByRole('textbox', { name: 'Graph name' }), { target: { value: 'g2' } });
        expect(screen.queryByTestId('form-error')).toBeNull();
    });

    it('switching to Use existing does not show the database error before the next submit', async () => {
        render(<DefaultGraphHost host={makeHost(dataPlane({ db0: [] }))} />);
        await screen.findByPlaceholderText('Type a new database name');
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        fireEvent.click(screen.getByRole('radio', { name: /Use existing/i }));
        expect(screen.queryByText('Please select an existing database')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(await screen.findByText('Please select an existing database')).toBeTruthy();
    });
});

describe('CreateGraphForm quick start', () => {
    it('pre-fills the sample database, graph and partition key and walks the four guide steps', async () => {
        render(<DefaultGraphHost host={makeHost(dataPlane())} isQuickstart />);
        const tour = await screen.findByTestId('quickstart-tour');
        expect(screen.getByRole('dialog', { name: /Choose a database/ })).toBe(tour);
        expect(tour.getAttribute('aria-describedby')).toBeTruthy();
        await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('quickstart-tour-next')));
        expect(screen.getByPlaceholderText<HTMLInputElement>('Type a new database name').value).toBe('SampleDB');
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Graph name' }).value).toBe('Persons');
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' }).value).toBe('/name');
        expect(within(tour).getByText('1 of 4')).toBeTruthy();
        expect(within(tour).getByText('Choose a database')).toBeTruthy();
        expect(within(tour).getByText(/"SampleDB"/)).toBeTruthy();
        for (const title of ['Name your graph', 'Set the partition key', 'Create and explore']) {
            fireEvent.click(screen.getByTestId('quickstart-tour-next'));
            expect(within(tour).getByText(title)).toBeTruthy();
        }
        // Back unmounts on the first step; focus moves to the primary action instead of being lost.
        fireEvent.click(screen.getByTestId('quickstart-tour-back'));
        await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('quickstart-tour-next')));
        fireEvent.click(screen.getByTestId('quickstart-tour-next'));
        fireEvent.click(screen.getByTestId('quickstart-tour-next'));
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
    });

    it('dismisses the guide on Escape and creates the sample graph with manual 400 RU/s', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn<(event: CreatedEvent) => void>();
        render(<DefaultGraphHost host={makeHost(transport)} isQuickstart onCreated={onCreated} />);
        const tour = await screen.findByTestId('quickstart-tour');
        fireEvent.keyDown(tour, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(onCreated.mock.calls[0][0]).toMatchObject({
            databaseId: 'SampleDB',
            containerId: 'Persons',
            partitionKeyPaths: ['/name'],
        });
        const [databaseBody, containerBody] = vi.mocked(transport.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'SampleDB' });
        expect(containerBody).toMatchObject({ id: 'Persons', partitionKey: { paths: ['/name'] }, throughput: 400 });
    });

    it('shows no guide outside quick start', async () => {
        render(<DefaultGraphHost host={makeHost(dataPlane())} />);
        await screen.findByPlaceholderText('Type a new database name');
        expect(screen.queryByTestId('quickstart-tour')).toBeNull();
    });
});

describe('LegacyCreateGremlinDatabaseForm', () => {
    it('is id only, submits the id as typed (K8), and its tooltip says graphs (F4)', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        const host = makeHost(transport);
        const DatabaseHost = () => (
            <Provider>
                <LegacyCreateGremlinDatabaseForm controller={useCreateGremlinDatabase(host, { onCreated })} />
            </Provider>
        );
        render(<DatabaseHost />);
        const input = await screen.findByPlaceholderText('Type a new database id');
        expect(screen.getByText('Database id')).toBeTruthy();
        expect(screen.queryByRole('checkbox', { name: /throughput/i })).toBeNull();
        const t = createTranslator();
        expect(
            t('addDatabase.databaseTooltip', {
                databaseLabel: t('addDatabase.databaseLabelLower'),
                collectionsLabel: t('addDatabase.collectionsLabelLower'),
            }),
        ).toBe('A database is a logical container of one or more graphs');
        fireEvent.change(input, { target: { value: ' db1' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: ' db1' }, expect.anything());
    });
});

describe('CreateGremlinDatabaseForm shared throughput', () => {
    const DatabaseHost = ({ host, onCreated }: { host: HostContext; onCreated?: (event: CreatedEvent) => void }) => (
        <Provider>
            <CreateGremlinDatabaseForm
                controller={useCreateGremlinDatabase(host, { sharedThroughput: true, onCreated })}
            />
        </Provider>
    );

    it('renders the opted-in field and submits a valid shared throughput', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        render(<DatabaseHost host={makeHost(transport)} onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database name'), { target: { value: 'db1' } });
        fireEvent.click(screen.getByRole('checkbox', { name: 'Share throughput across graphs' }));
        const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Required RU/s' });
        expect(input.value).toBe('400');
        expect(screen.getByText('Graphs in this database share its throughput.')).toBeTruthy();
        fireEvent.change(input, { target: { value: '450' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(await screen.findByText('Throughput must be a multiple of 100')).toBeTruthy();
        expect(transport.createDatabase).not.toHaveBeenCalled();
        fireEvent.change(input, { target: { value: '500' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: 'db1', throughput: 500 }, expect.anything());
    });

    it('hides the field on serverless accounts', async () => {
        render(
            <DatabaseHost
                host={makeHost(dataPlane(), account({ capabilities: ['EnableGremlin', 'EnableServerless'] }))}
            />,
        );
        await screen.findByPlaceholderText('Type a new database name');
        expect(screen.queryByRole('checkbox', { name: /throughput/i })).toBeNull();
    });
});

describe('Delete forms', () => {
    it("Delete Graph: Data Explorer's confirmation textbox, then deletes", async () => {
        const transport = dataPlane({ db1: ['g1', 'g2'] });
        const onDeleted = vi.fn<(event: DeletedEvent) => void>();
        const host = makeHost(transport);
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteGraphForm
                    controller={useDeleteGraph(host, { databaseId: 'db1', graphId: 'g1', onDeleted })}
                />
            </Provider>
        );
        const { container } = render(<DeleteHost />);
        const confirm = within(container).getByRole('textbox', { name: named('Confirm by typing the graph id') });
        expect(screen.getByText('Graph Id:')).toBeTruthy();
        fireEvent.change(confirm, { target: { value: ' g1 ' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(vi.mocked(transport.deleteContainer).mock.calls[0].slice(0, 2)).toEqual(['db1', 'g1']);
    });

    it("Delete Database: Data Explorer's confirmation textbox", async () => {
        const transport = dataPlane({ db1: [] });
        const onDeleted = vi.fn();
        const host = makeHost(transport);
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteGremlinDatabaseForm
                    controller={useDeleteGremlinDatabase(host, { databaseId: 'db1', onDeleted })}
                />
            </Provider>
        );
        const { container } = render(<DeleteHost />);
        const confirm = within(container).getByRole('textbox', { name: named('Confirm by typing the Database id') });
        fireEvent.change(confirm, { target: { value: 'db1' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(vi.mocked(transport.deleteDatabase).mock.calls[0][0]).toBe('db1');
    });

    it('refuses Entra ID data-plane deletes up front (D3)', () => {
        const host = makeHost({ ...dataPlane(), credentialKind: 'aad' });
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteGraphForm controller={useDeleteGraph(host, { databaseId: 'db1', graphId: 'g1' })} />
            </Provider>
        );
        render(<DeleteHost />);
        expect(screen.getByText(/Deleting databases or graphs is not supported/)).toBeTruthy();
    });
});
