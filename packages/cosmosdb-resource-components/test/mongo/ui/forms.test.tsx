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
    CreateCollectionForm,
    CreateMongoDatabaseForm,
    LegacyCreateCollectionForm,
    LegacyCreateMongoDatabaseForm,
    LegacyDeleteCollectionForm,
    LegacyDeleteMongoDatabaseForm,
    ResourceCreatorStylesProvider,
    useCreateCollection,
    useCreateMongoDatabase,
    useDeleteCollection,
    useDeleteMongoDatabase,
    type AccountSnapshot,
    type CreatedEvent,
    type DataPlaneTransport,
    type DeletedEvent,
    type HostContext,
    type MongoProxyCreateCollectionRequest,
} from '../../../src/mongo/index.js';
import { armAccount, createFakeHttpClient } from '../../shared/fakes.js';

// Selectors Data Explorer's Playwright test uses on these panels (test/mongo/container.spec.ts and the
// `whilePanelOpen` helper in test/fx.ts) are asserted below so the flagged panels can run the same E2E flow.

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
    apiKind: 'Mongo',
    capabilities: ['EnableMongo'],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
    ...overrides,
});

/** `databases` maps each database id to its collection ids; `shared` databases get an offer. */
const dataPlane = (databases: Record<string, string[]> = {}, shared: string[] = []): DataPlaneTransport => ({
    credentialKind: 'tokenProvider',
    listDatabases: vi.fn(async () => Object.keys(databases).map((id) => ({ id, selfLink: `dbs/${id}/` }))),
    listContainers: vi.fn(async (databaseId: string) => (databases[databaseId] ?? []).map((id) => ({ id }))),
    listOffers: vi.fn(async () =>
        shared.map((id) => ({ id: `o-${id}`, resource: `dbs/${id}/`, content: { offerThroughput: 400 } })),
    ),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: false })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

/** A Data Explorer connection-string session: data plane for reads, the proxy for New Collection. */
const makeHost = (
    transport: DataPlaneTransport,
    proxyRequests: MongoProxyCreateCollectionRequest[] = [],
    snapshot: AccountSnapshot = account(),
): HostContext => ({
    accountSnapshot: snapshot,
    authType: 'EncryptedToken',
    transport: {
        mode: 'auto',
        dataPlane: transport,
        mongoProxy: {
            createCollection: async (request) => {
                proxyRequests.push(request);
            },
        },
    },
    credentials: {},
});

const Provider: React.FunctionComponent<{ children: React.ReactNode }> = ({ children }) => (
    <FluentProvider theme={webLightTheme}>{children}</FluentProvider>
);

const CollectionHost: React.FunctionComponent<{
    host: HostContext;
    databaseId?: string;
    onCreated?(event: CreatedEvent): void;
    onAdvancedExpand?(): void;
}> = ({ host, databaseId, onCreated, onAdvancedExpand }) => (
    <Provider>
        <LegacyCreateCollectionForm
            controller={useCreateCollection(host, { initialDatabaseId: databaseId, onCreated })}
            onAdvancedExpand={onAdvancedExpand}
        />
    </Provider>
);

const DefaultCollectionHost: React.FunctionComponent<{
    host: HostContext;
    databaseId?: string;
    isQuickstart?: boolean;
    onCreated?(event: CreatedEvent): void;
    onAdvancedExpand?(): void;
    vsCodeAdvisorHref?: string | false;
}> = ({ host, databaseId, isQuickstart, onCreated, onAdvancedExpand, vsCodeAdvisorHref }) => (
    <Provider>
        <CreateCollectionForm
            controller={useCreateCollection(host, { initialDatabaseId: databaseId, isQuickstart, onCreated })}
            onCancel={vi.fn()}
            onAdvancedExpand={onAdvancedExpand}
            vsCodeAdvisorHref={vsCodeAdvisorHref}
        />
    </Provider>
);

const footerButtons = (container: HTMLElement): string[] =>
    Array.from(container.querySelectorAll('form > div:nth-of-type(2) button')).map(
        (button) => button.textContent ?? '',
    );

const fillDefaultNames = async (): Promise<void> => {
    fireEvent.change(await screen.findByPlaceholderText('Type a new database name'), { target: { value: 'db1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Collection name' }), { target: { value: 'c1' } });
};

const okButton = (): HTMLElement => document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!;

/**
 * Browsers move focus off a focused control that becomes disabled (the focus fixup rule) to `<body>`; jsdom does not,
 * so this emulates it. Returns the teardown.
 */
const emulateFocusFixup = (): (() => void) => {
    const observer = new MutationObserver(() => {
        const active = document.activeElement;
        if (active instanceof HTMLButtonElement && active.disabled) {
            // jsdom ignores blur() on a disabled element; focusing and removing a stand-in leaves focus on <body>.
            const standIn = document.createElement('input');
            document.body.append(standIn);
            standIn.focus();
            standIn.remove();
        }
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['disabled'], subtree: true });
    return () => observer.disconnect();
};

/** Playwright's default name matching: case-insensitive substring. */
const named = (name: string): RegExp => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

describe('LegacyCreateCollectionForm', () => {
    it("fills Data Explorer's E2E selectors and creates through the proxy", async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const onCreated = vi.fn();
        const { container } = render(
            <CollectionHost host={makeHost(dataPlane(), proxyRequests)} onCreated={onCreated} />,
        );
        fireEvent.change(await screen.findByPlaceholderText('Type a new database id'), { target: { value: 'db1' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Collection id, Example Collection1' }), {
            target: { value: 'c1' },
        });
        const shardKey = screen.getByRole('textbox', { name: 'Shard key' });
        expect(shardKey.id).toBe('addCollection-partitionKeyValue');
        expect(shardKey.getAttribute('placeholder')).toBe('e.g., categoryId');
        fireEvent.change(shardKey, { target: { value: 'pk' } });
        fireEvent.change(container.querySelector('[data-test="autoscaleRUInput"]')!, { target: { value: '1000' } });
        expect(screen.getByText('Database name')).toBeTruthy();
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(proxyRequests[0]).toEqual({
            databaseID: 'db1',
            collectionID: 'c1',
            partitionKey: 'pk',
            isAutoscale: true,
            hasSharedThroughput: false,
            offerThroughput: 1000,
            createDatabase: true,
            isSharded: true,
            signal: expect.any(AbortSignal),
        });
    });

    it("shows the Sharding radio with Data Explorer's ids and hides the shard key when Unsharded", async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const { container } = render(<CollectionHost host={makeHost(dataPlane(), proxyRequests)} />);
        await screen.findByPlaceholderText('Type a new database id');
        expect(container.querySelector('#shardedOption')).toHaveProperty('checked', true);
        fireEvent.click(screen.getByRole('radio', { name: 'Unsharded' }));
        expect(screen.queryByRole('textbox', { name: 'Shard key' })).toBeNull();
        fireEvent.change(screen.getByPlaceholderText('Type a new database id'), { target: { value: 'db1' } });
        fireEvent.change(screen.getByRole('textbox', { name: named('Collection id') }), { target: { value: 'c1' } });
        fireEvent.change(container.querySelector('[data-test="autoscaleRUInput"]')!, { target: { value: '20000' } });
        // Under the input as soon as the value is typed, like Data Explorer's ThroughputInput.
        expect(screen.getByText('Unsharded collections support up to 10,000 RUs')).toBeTruthy();
        fireEvent.click(okButton());
        await waitFor(() =>
            expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(2),
        );
        expect(proxyRequests).toEqual([]);
    });

    it('blocks an empty or whitespace-only shard key (M16)', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        render(<CollectionHost host={makeHost(dataPlane(), proxyRequests)} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database id'), { target: { value: 'db1' } });
        fireEvent.change(screen.getByRole('textbox', { name: named('Collection id') }), { target: { value: 'c1' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Shard key' }), { target: { value: '   ' } });
        fireEvent.click(okButton());
        expect(await screen.findByText('Shard key is required')).toBeTruthy();
        expect(proxyRequests).toEqual([]);
    });

    it('3.2 accounts: no Sharding radio and an empty Advanced section (K7, K12)', async () => {
        const onAdvancedExpand = vi.fn();
        const host = makeHost(dataPlane(), [], account({ capabilities: [] }));
        render(<CollectionHost host={host} onAdvancedExpand={onAdvancedExpand} />);
        await screen.findByPlaceholderText('Type a new database id');
        expect(screen.queryByRole('radio', { name: 'Unsharded' })).toBeNull();
        expect(screen.getByRole('textbox', { name: 'Shard key' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
        expect(onAdvancedExpand).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('checkbox', { name: named('Wildcard') })).toBeNull();
    });

    it('shows the wildcard checkbox, checked, in the Advanced section (EnableMongo)', async () => {
        render(<CollectionHost host={makeHost(dataPlane())} />);
        await screen.findByPlaceholderText('Type a new database id');
        fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
        expect(await screen.findByRole('checkbox', { name: 'Create a Wildcard Index on all fields' })).toHaveProperty(
            'checked',
            true,
        );
    });

    it('preselects the database from the menu and offers dedicated throughput in a shared database', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const host = makeHost(dataPlane({ shared: [] }, ['shared']), proxyRequests, account({ enableFreeTier: true }));
        const { container } = render(<CollectionHost host={host} databaseId="shared" />);
        expect(await screen.findByRole('radio', { name: /Use existing/i })).toHaveProperty('checked', true);
        expect(screen.getByRole('radiogroup', { name: 'Indexing' })).toBeTruthy();
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).toBeNull();
        const dedicated = screen.getByRole('checkbox', { name: /Provision dedicated throughput for this collection/i });
        fireEvent.click(dedicated);
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();
    });

    it('ARM: after the database is created but the collection fails, switches to Use existing for the retry (I8)', async () => {
        const fake = createFakeHttpClient({
            'GET /mongodbDatabases?': [{ status: 200, body: { value: [] } }],
            'GET /mongodbDatabases/db1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /mongodbDatabases/db1?': [{ status: 200, body: {} }],
            'GET /mongodbDatabases/db1/collections/c1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /mongodbDatabases/db1/collections/c1?': [
                { status: 400, body: { error: { code: 'BadRequest', message: 'Shard key is invalid' } } },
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
        const { container } = render(<CollectionHost host={host} onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database id'), { target: { value: 'db1' } });
        fireEvent.change(screen.getByRole('textbox', { name: named('Collection id') }), { target: { value: 'c1' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Shard key' }), { target: { value: 'pk' } });
        fireEvent.click(okButton());
        expect(
            await screen.findByText(
                /^Database db1 was created, but creating collection c1 failed: .*Shard key is invalid/,
            ),
        ).toBeTruthy();
        expect(screen.getByRole('radio', { name: /Use existing/i })).toHaveProperty('checked', true);
        // db1 has no offer, so it is not a shared database: the collection keeps its own throughput.
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();

        const before = fake.requests.length;
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        const retry = fake.requests.slice(before);
        expect(retry.map((request) => request.method)).toEqual(['GET', 'PUT']);
        expect(retry[1].url).toContain('/mongodbDatabases/db1/collections/c1?');
        expect(JSON.parse(retry[1].body!).properties.options).toEqual({ autoscaleSettings: { maxThroughput: 4000 } });
    });

    it('applies the legacyCreateCollectionForm and shardKeyField provider entries', async () => {
        const host = makeHost(dataPlane());
        const StyledHost = () => <LegacyCreateCollectionForm controller={useCreateCollection(host)} />;
        const { container } = render(
            <Provider>
                <ResourceCreatorStylesProvider
                    styles={{
                        legacyCreateCollectionForm: {
                            root: 'host-root',
                            fields: { shardKey: { input: 'host-shard' } },
                        },
                    }}
                >
                    <StyledHost />
                </ResourceCreatorStylesProvider>
            </Provider>,
        );
        await screen.findByRole('textbox', { name: 'Shard key' });
        expect(container.querySelector('form')?.className).toContain('host-root');
        expect(container.querySelector('.host-shard')).not.toBeNull();
    });
});

describe('CreateCollectionForm (Recommended setup design)', () => {
    it('puts Unsharded / Sharded and the key in the Shard key row, with the VS Code footer, and sends the key as typed', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const onCreated = vi.fn();
        const { container } = render(
            <DefaultCollectionHost host={makeHost(dataPlane(), proxyRequests)} onCreated={onCreated} />,
        );
        await fillDefaultNames();
        const row = screen.getByRole('group', { name: 'Shard key' });
        expect(within(row).getByRole('radio', { name: 'Sharded' })).toHaveProperty('checked', true);
        expect(within(row).getByRole('radio', { name: 'Unsharded' }).id).toBe('unshardedOption');
        const shardKey = within(row).getByRole('textbox', { name: 'Shard key' });
        expect(shardKey.id).toBe('addCollection-partitionKeyValue');
        expect(shardKey.getAttribute('placeholder')).toBe('e.g., categoryId');
        expect(within(row).getByRole('link', { name: /Open in VS Code/ })).toBeTruthy();
        expect(footerButtons(container)).toEqual(['Cancel', 'Review + create']);
        fireEvent.change(shardKey, { target: { value: 'address.zip' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(proxyRequests[0]).toMatchObject({
            databaseID: 'db1',
            collectionID: 'c1',
            partitionKey: 'address.zip',
            isSharded: true,
            offerThroughput: 4000,
        });
    });

    it('Unsharded: hides the key and caps throughput at 10,000 RU/s, visible while collapsed and blocking', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const { container } = render(<DefaultCollectionHost host={makeHost(dataPlane(), proxyRequests)} />);
        await fillDefaultNames();
        fireEvent.click(screen.getByRole('radio', { name: 'Unsharded' }));
        expect(screen.queryByRole('textbox', { name: 'Shard key' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        const ru = container.querySelector<HTMLInputElement>('[data-test="autoscaleRUInput"]')!;
        expect(ru.getAttribute('max')).toBe('10000');
        fireEvent.change(ru, { target: { value: '20000' } });
        expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(document.activeElement?.id).toBe('autoscaleRUValueField'));
        expect(screen.getAllByText('Unsharded collections support up to 10,000 RUs')).toHaveLength(1);
        expect(proxyRequests).toEqual([]);
    });

    it('shows a missing shard key under the input and focuses it (M16)', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        render(<DefaultCollectionHost host={makeHost(dataPlane(), proxyRequests)} />);
        await fillDefaultNames();
        const shardKey = screen.getByRole('textbox', { name: 'Shard key' });
        fireEvent.change(shardKey, { target: { value: '   ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        const error = await within(screen.getByRole('group', { name: 'Shard key' })).findByRole('alert');
        expect(error.textContent).toBe('Shard key is required');
        await waitFor(() => expect(document.activeElement).toBe(shardKey));
        expect(proxyRequests).toEqual([]);
    });

    it('3.2 accounts: no Sharding radio and no empty Additional section (K7, Q5)', async () => {
        render(<DefaultCollectionHost host={makeHost(dataPlane(), [], account({ capabilities: [] }))} />);
        await screen.findByPlaceholderText('Type a new database name');
        expect(screen.queryByRole('radio', { name: 'Unsharded' })).toBeNull();
        expect(screen.getByRole('textbox', { name: 'Shard key' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Additional collection settings/ })).toBeNull();
    });

    it('puts the wildcard index under Additional collection settings and calls onAdvancedExpand when opened', async () => {
        const onAdvancedExpand = vi.fn();
        render(<DefaultCollectionHost host={makeHost(dataPlane())} onAdvancedExpand={onAdvancedExpand} />);
        await screen.findByPlaceholderText('Type a new database name');
        fireEvent.click(screen.getByRole('button', { name: /Additional collection settings/ }));
        expect(onAdvancedExpand).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('checkbox', { name: /Wildcard index/ })).toHaveProperty('checked', true);
        expect(screen.getByText('Create a Wildcard Index on all fields')).toBeTruthy();
    });

    it('shared database: dedicated throughput in the editor, free-tier indexing under Additional; VS Code footer can be hidden', async () => {
        const host = makeHost(dataPlane({ shared: [] }, ['shared']), [], account({ enableFreeTier: true }));
        const { container } = render(
            <DefaultCollectionHost host={host} databaseId="shared" vsCodeAdvisorHref={false} />,
        );
        expect(await screen.findByText('Shared with database shared')).toBeTruthy();
        expect(screen.queryByRole('link', { name: /Open in VS Code/ })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /Provision dedicated throughput for this collection/i }));
        expect(container.querySelector('[data-test="autoscaleRUInput"]')).not.toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Additional collection settings/ }));
        expect(screen.getByRole('radiogroup', { name: 'Indexing' })).toBeTruthy();
    });

    it('ARM: keeps the partial-success message in the banner and switches to Use existing for the retry (I8)', async () => {
        const fake = createFakeHttpClient({
            'GET /mongodbDatabases?': [{ status: 200, body: { value: [] } }],
            'GET /mongodbDatabases/db1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /mongodbDatabases/db1?': [{ status: 200, body: {} }],
            'GET /mongodbDatabases/db1/collections/c1?': [{ status: 404, body: { code: 'NotFound' } }],
            'PUT /mongodbDatabases/db1/collections/c1?': [
                { status: 400, body: { error: { code: 'BadRequest', message: 'Shard key is invalid' } } },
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
        render(<DefaultCollectionHost host={host} onCreated={onCreated} />);
        await fillDefaultNames();
        fireEvent.change(screen.getByRole('textbox', { name: 'Shard key' }), { target: { value: 'pk' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(
            await screen.findByText(
                /^Database db1 was created, but creating collection c1 failed: .*Shard key is invalid/,
            ),
        ).toBeTruthy();
        expect(screen.getByRole('radio', { name: /Use existing/i })).toHaveProperty('checked', true);
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
    });
});

describe('CreateCollectionForm quick start', () => {
    const armHost = (routes: Parameters<typeof createFakeHttpClient>[0]) => {
        const fake = createFakeHttpClient(routes);
        const host: HostContext = {
            account: armAccount,
            accountSnapshot: account(),
            authType: 'AAD',
            transport: { mode: 'auto', httpClient: fake.client, lro: { initialDelayMs: 1 } },
            credentials: { getArmAuthorizationHeader: async () => 'Bearer arm' },
        };
        return { host, requests: fake.requests };
    };

    it('pre-fills the first free sample database, the collection and the shard key, and walks the five guide steps', async () => {
        render(<DefaultCollectionHost host={makeHost(dataPlane({ SampleDB: [] }))} isQuickstart />);
        const tour = await screen.findByTestId('quickstart-tour');
        expect(screen.getByRole('dialog', { name: /Choose a database/ })).toBe(tour);
        await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('quickstart-tour-next')));
        expect(screen.getByPlaceholderText<HTMLInputElement>('Type a new database name').value).toBe('SampleDB1');
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Collection name' }).value).toBe(
            'SampleCollection',
        );
        expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Shard key' }).value).toBe('categoryId');
        expect(screen.getByRole('radio', { name: 'Sharded' })).toHaveProperty('checked', true);
        expect(within(tour).getByText('1 of 5')).toBeTruthy();
        expect(within(tour).getByText(/"SampleDB1"/)).toBeTruthy();
        for (const title of [
            'Name your collection',
            'Choose the throughput',
            'Set the shard key',
            'Create and explore',
        ]) {
            fireEvent.click(screen.getByTestId('quickstart-tour-next'));
            expect(within(tour).getByText(title)).toBeTruthy();
        }
        expect(within(tour).getByText('5 of 5')).toBeTruthy();
        fireEvent.click(screen.getByTestId('quickstart-tour-next'));
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
    });

    it('serverless: no throughput step and no throughput sent', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const serverless = account({ capabilities: ['EnableMongo', 'EnableServerless'] });
        render(<DefaultCollectionHost host={makeHost(dataPlane(), proxyRequests, serverless)} isQuickstart />);
        const tour = await screen.findByTestId('quickstart-tour');
        expect(within(tour).getByText('1 of 4')).toBeTruthy();
        for (const title of ['Name your collection', 'Set the shard key', 'Create and explore']) {
            fireEvent.click(screen.getByTestId('quickstart-tour-next'));
            expect(within(tour).getByText(title)).toBeTruthy();
        }
        fireEvent.keyDown(tour, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(proxyRequests).toHaveLength(1));
        expect(proxyRequests[0]).not.toHaveProperty('offerThroughput');
    });

    it('dismisses the guide on Escape without blocking the form, and creates the sample collection through the proxy', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const onCreated = vi.fn<(event: CreatedEvent) => void>();
        render(
            <DefaultCollectionHost host={makeHost(dataPlane(), proxyRequests)} isQuickstart onCreated={onCreated} />,
        );
        const tour = await screen.findByTestId('quickstart-tour');
        fireEvent.keyDown(tour, { key: 'Escape' });
        await waitFor(() => expect(screen.queryByTestId('quickstart-tour')).toBeNull());
        await waitFor(() => expect(document.activeElement?.id).toBe('newDatabaseId'));
        fireEvent.change(screen.getByRole('textbox', { name: 'Collection name' }), { target: { value: 'Renamed' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(onCreated.mock.calls[0][0]).toEqual({
            databaseId: 'SampleDB',
            containerId: 'Renamed',
            databaseCreated: true,
            containerCreated: true,
            partitionKeyPaths: ['categoryId'],
        });
        const { signal, ...body } = proxyRequests[0];
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(body).toEqual({
            databaseID: 'SampleDB',
            collectionID: 'Renamed',
            partitionKey: 'categoryId',
            isAutoscale: true,
            hasSharedThroughput: false,
            offerThroughput: 1000,
            createDatabase: true,
            isSharded: true,
        });
    });

    it('proxy path: a sample database created elsewhere before submit is refused with no proxy request', async () => {
        const proxyRequests: MongoProxyCreateCollectionRequest[] = [];
        const databases: Record<string, string[]> = {};
        const onCreated = vi.fn();
        render(
            <DefaultCollectionHost
                host={makeHost(dataPlane(databases), proxyRequests)}
                isQuickstart
                onCreated={onCreated}
            />,
        );
        fireEvent.keyDown(await screen.findByTestId('quickstart-tour'), { key: 'Escape' });
        expect(screen.getByPlaceholderText<HTMLInputElement>('Type a new database name').value).toBe('SampleDB');
        databases.SampleDB = [];
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(
            await screen.findByText('Create database failed: database with id SampleDB already exists'),
        ).toBeTruthy();
        expect(proxyRequests).toEqual([]);
        expect(onCreated).not.toHaveBeenCalled();
    });

    it('ARM: an existing sample database (GET 200) is refused with no write', async () => {
        const { host, requests } = armHost({
            'GET /mongodbDatabases?': [{ status: 200, body: { value: [] } }],
            'GET /mongodbDatabases/SampleDB?': [{ status: 200, body: { name: 'SampleDB' } }],
        });
        const onCreated = vi.fn();
        render(<DefaultCollectionHost host={host} isQuickstart onCreated={onCreated} />);
        fireEvent.keyDown(await screen.findByTestId('quickstart-tour'), { key: 'Escape' });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(
            await screen.findByText('Create database failed: database with id SampleDB already exists'),
        ).toBeTruthy();
        expect(requests.filter((request) => request.method === 'PUT')).toEqual([]);
        expect(onCreated).not.toHaveBeenCalled();
    });

    it('shows no guide outside quick start', async () => {
        render(<DefaultCollectionHost host={makeHost(dataPlane())} />);
        await screen.findByPlaceholderText('Type a new database name');
        expect(screen.queryByTestId('quickstart-tour')).toBeNull();
    });
});

describe('CreateMongoDatabaseForm shared throughput', () => {
    const DatabaseHost = ({
        host,
        sharedThroughput,
        onCreated,
    }: {
        host: HostContext;
        sharedThroughput?: boolean;
        onCreated?: (event: CreatedEvent) => void;
    }) => (
        <Provider>
            <CreateMongoDatabaseForm controller={useCreateMongoDatabase(host, { sharedThroughput, onCreated })} />
        </Provider>
    );

    it('offers no shared throughput by default and creates by id only', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        render(<DatabaseHost host={makeHost(transport)} onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database name'), { target: { value: 'db1' } });
        expect(screen.queryByRole('checkbox', { name: /throughput/i })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: 'db1' }, expect.anything());
    });

    it('renders the opted-in field and submits a valid shared throughput', async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        render(<DatabaseHost host={makeHost(transport)} sharedThroughput onCreated={onCreated} />);
        fireEvent.change(await screen.findByPlaceholderText('Type a new database name'), { target: { value: 'db1' } });
        fireEvent.click(screen.getByRole('checkbox', { name: 'Share throughput across collections' }));
        const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Required RU/s' });
        expect(input.value).toBe('400');
        expect(screen.getByText('Collections in this database share its throughput.')).toBeTruthy();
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
                host={makeHost(dataPlane(), [], account({ capabilities: ['EnableMongo', 'EnableServerless'] }))}
                sharedThroughput
            />,
        );
        await screen.findByPlaceholderText('Type a new database name');
        expect(screen.queryByRole('checkbox', { name: /throughput/i })).toBeNull();
    });

    it('keeps Review + create focused through a failed create and ignores repeat submits while it runs', async () => {
        let fail: (error: Error) => void = () => undefined;
        const transport = {
            ...dataPlane(),
            createDatabase: vi.fn(() => new Promise<void>((_resolve, reject) => (fail = reject))),
        };
        const stopFocusFixup = emulateFocusFixup();
        try {
            render(<DatabaseHost host={makeHost(transport)} />);
            const input = await screen.findByPlaceholderText('Type a new database name');
            fireEvent.change(input, { target: { value: 'db1' } });
            const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Review + create' });
            submit.focus();
            fireEvent.click(submit);
            // Focusable but inactive while the create runs: the user who activated it stays in the form.
            await screen.findByTestId('form-progress');
            expect(document.activeElement).toBe(submit);
            expect(submit.getAttribute('aria-disabled')).toBe('true');
            expect(submit.disabled).toBe(false);
            fireEvent.click(submit);
            fireEvent.submit(input.closest('form')!);
            expect(transport.createDatabase).toHaveBeenCalledTimes(1);

            fail(new Error('denied'));
            expect((await screen.findByTestId('form-error')).textContent).toBe('denied');
            expect(submit.getAttribute('aria-disabled')).toBeNull();
            expect(submit.disabled).toBe(false);
            expect(document.activeElement).toBe(submit);
        } finally {
            stopFocusFixup();
        }
    });
});

describe('LegacyCreateMongoDatabaseForm', () => {
    it("is id only with Data Explorer's label and submits the id as typed (K13)", async () => {
        const transport = dataPlane();
        const onCreated = vi.fn();
        const host = makeHost(transport);
        const DatabaseHost = () => (
            <Provider>
                <LegacyCreateMongoDatabaseForm controller={useCreateMongoDatabase(host, { onCreated })} />
            </Provider>
        );
        render(<DatabaseHost />);
        const input = await screen.findByPlaceholderText('Type a new database id');
        expect(screen.getByText('Database id')).toBeTruthy();
        expect(screen.queryByRole('checkbox', { name: /throughput/i })).toBeNull();
        fireEvent.change(input, { target: { value: ' db1' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onCreated).toHaveBeenCalled());
        expect(transport.createDatabase).toHaveBeenCalledWith({ id: ' db1' }, expect.anything());
    });
});

describe('Delete forms', () => {
    it("Delete Collection: Data Explorer's confirmation textbox, then deletes", async () => {
        const transport = dataPlane({ db1: ['c1', 'c2'] });
        const onDeleted = vi.fn<(event: DeletedEvent) => void>();
        const host = makeHost(transport);
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteCollectionForm
                    controller={useDeleteCollection(host, { databaseId: 'db1', collectionId: 'c1', onDeleted })}
                />
            </Provider>
        );
        const { container } = render(<DeleteHost />);
        const confirm = within(container).getByRole('textbox', { name: named('Confirm by typing the collection id') });
        expect(confirm.id).toBe('confirmCollectionId');
        expect(screen.getByText('Collection Id:')).toBeTruthy();
        fireEvent.change(confirm, { target: { value: ' c1 ' } });
        fireEvent.click(okButton());
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(vi.mocked(transport.deleteContainer).mock.calls[0].slice(0, 2)).toEqual(['db1', 'c1']);
    });

    it("Delete Database: Data Explorer's confirmation textbox", async () => {
        const transport = dataPlane({ db1: [] });
        const onDeleted = vi.fn();
        const host = makeHost(transport);
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteMongoDatabaseForm
                    controller={useDeleteMongoDatabase(host, { databaseId: 'db1', onDeleted })}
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

    it('Delete Collection: the executing OK button keeps focus through a failed delete', async () => {
        let fail: (error: Error) => void = () => undefined;
        const transport = {
            ...dataPlane({ db1: ['c1'] }),
            deleteContainer: vi.fn(() => new Promise<void>((_resolve, reject) => (fail = reject))),
        };
        const host = makeHost(transport);
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteCollectionForm
                    controller={useDeleteCollection(host, { databaseId: 'db1', collectionId: 'c1' })}
                />
            </Provider>
        );
        const stopFocusFixup = emulateFocusFixup();
        try {
            const { container } = render(<DeleteHost />);
            const confirm = within(container).getByRole('textbox', {
                name: named('Confirm by typing the collection id'),
            });
            fireEvent.change(confirm, { target: { value: 'c1' } });
            const submit = okButton() as HTMLButtonElement;
            submit.focus();
            fireEvent.click(submit);
            await screen.findByTestId('form-progress');
            expect(document.activeElement).toBe(submit);
            expect(submit.getAttribute('aria-disabled')).toBe('true');
            fail(new Error('denied'));
            expect(await screen.findByText('denied')).toBeTruthy();
            expect(submit.getAttribute('aria-disabled')).toBeNull();
            expect(document.activeElement).toBe(submit);
            expect(transport.deleteContainer).toHaveBeenCalledTimes(1);
        } finally {
            stopFocusFixup();
        }
    });

    it('refuses Entra ID data-plane deletes up front (D3)', () => {
        const host = makeHost({ ...dataPlane(), credentialKind: 'aad' });
        const DeleteHost = () => (
            <Provider>
                <LegacyDeleteMongoDatabaseForm controller={useDeleteMongoDatabase(host, { databaseId: 'db1' })} />
            </Provider>
        );
        render(<DeleteHost />);
        expect(screen.getByText(/Deleting databases or collections is not supported/)).toBeTruthy();
    });
});
