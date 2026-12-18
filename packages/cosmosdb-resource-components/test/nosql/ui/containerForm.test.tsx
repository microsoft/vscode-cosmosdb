/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AccountSnapshot, type DataPlaneTransport, type HostContext } from '../../../src/nosql/core/index.js';
import {
    CreateContainerForm,
    useCreateContainer,
    type CreateContainerFormProps,
    type PartitionKeyAdvisorProvider,
} from '../../../src/nosql/index.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account = (overrides: Partial<AccountSnapshot> = {}): AccountSnapshot => ({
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

const transport = (): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => [
        { id: 'shared', selfLink: 'dbs/S/' },
        { id: 'dedicated', selfLink: 'dbs/D/' },
    ]),
    listContainers: vi.fn(async () => []),
    listOffers: vi.fn(async () => [{ id: 'o', resource: 'dbs/S/', content: { offerThroughput: 400 } }]),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: true })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

const makeHost = (dataPlane: DataPlaneTransport, accountOverrides: Partial<AccountSnapshot> = {}): HostContext => ({
    accountSnapshot: account(accountOverrides),
    transport: { mode: 'dataPlane', dataPlane },
    credentials: {},
});

type FormOptions = Omit<CreateContainerFormProps, 'controller'> & { initialDatabaseId?: string };

const ContainerHost: React.FunctionComponent<{ host: HostContext } & FormOptions> = ({
    host,
    initialDatabaseId,
    ...props
}) => (
    <FluentProvider theme={webLightTheme}>
        <CreateContainerForm controller={useCreateContainer(host, { initialDatabaseId })} {...props} />
    </FluentProvider>
);

const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

const setup = async (
    options: FormOptions = {},
    accountOverrides: Partial<AccountSnapshot> = {},
): Promise<{ container: HTMLElement; dataPlane: DataPlaneTransport }> => {
    const dataPlane = transport();
    const { container } = render(<ContainerHost host={makeHost(dataPlane, accountOverrides)} {...options} />);
    await waitFor(() => byId(container, 'collectionId'));
    return { container, dataPlane };
};

const fillNames = (container: HTMLElement): void => {
    fireEvent.change(byId(container, 'newDatabaseId'), { target: { value: 'Sales' } });
    fireEvent.change(byId(container, 'collectionId'), { target: { value: 'Orders' } });
};

const keyInput = (container: HTMLElement): HTMLInputElement => byId(container, 'addCollection-partitionKeyValue');
const reviewAndCreate = (): HTMLElement => screen.getByRole('button', { name: 'Review + create' });
const containerBody = (dataPlane: DataPlaneTransport): Record<string, unknown> =>
    vi.mocked(dataPlane.createContainer).mock.calls[0][1] as unknown as Record<string, unknown>;

describe('CreateContainerForm layout', () => {
    it("renders the design's sections, summary row and footer order", async () => {
        const { container } = await setup({ onCancel: () => undefined });
        expect(screen.getByText('Database name')).toBeTruthy();
        expect(screen.getByText('Container name')).toBeTruthy();
        expect(screen.getByRole('heading', { name: 'Recommended setup' })).toBeTruthy();
        const throughputRow = screen.getByRole('group', { name: 'Throughput' });
        expect(within(throughputRow).getByText(`Autoscale up to ${(4000).toLocaleString()} RU/s`)).toBeTruthy();
        expect(within(throughputRow).getByText(/^Estimated: \$35\.04–\$350\.40\/month · 1 region$/)).toBeTruthy();
        expect(container.querySelector('#autoscaleRUValueField')).toBeNull();
        expect(
            screen.getByRole('button', { name: /Additional container settings/ }).getAttribute('aria-expanded'),
        ).toBe('false');
        const footerButtons = screen
            .getAllByRole('button')
            .filter((button) => /^(Cancel|Review \+ create)$/.test(button.textContent ?? ''));
        expect(footerButtons.map((button) => button.textContent)).toEqual(['Cancel', 'Review + create']);
        expect(reviewAndCreate().getAttribute('data-test')).toBe('Panel/OkButton');
    });
});

describe('partition key guardrails', () => {
    it('stays quiet while typing and shows the callout on blur', async () => {
        const { container } = await setup();
        fireEvent.change(keyInput(container), { target: { value: 'createdAt' } });
        expect(keyInput(container).value).toBe('/createdAt');
        expect(screen.queryByRole('alert')).toBeNull();
        fireEvent.blur(keyInput(container));
        const alert = await screen.findByRole('alert');
        expect(alert.textContent).toContain('This key can create a hot partition.');
        expect(alert.getAttribute('data-severity')).toBe('error');
        fireEvent.change(keyInput(container), { target: { value: '/createdA' } });
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each([
        ['/type', 'This key has too few possible values.'],
        ['/timestamp', 'This key can create a hot partition.'],
    ])('blocks creation for %s without calling the service', async (key, title) => {
        const { container, dataPlane } = await setup();
        fillNames(container);
        fireEvent.change(keyInput(container), { target: { value: key } });
        fireEvent.click(reviewAndCreate());
        expect((await screen.findByRole('alert')).textContent).toContain(title);
        await waitFor(() => expect(document.activeElement).toBe(keyInput(container)));
        expect(dataPlane.createContainer).not.toHaveBeenCalled();
    });

    it("shows the prototype's empty-key error on submit", async () => {
        const { container, dataPlane } = await setup();
        fillNames(container);
        fireEvent.click(reviewAndCreate());
        expect((await screen.findByRole('alert')).textContent).toBe(
            'Enter a property path. Choose a stable, high-cardinality value used by common queries.',
        );
        expect(dataPlane.createContainer).not.toHaveBeenCalled();
    });

    it('shows success for a good key and creates the container', async () => {
        const { container, dataPlane } = await setup();
        fillNames(container);
        fireEvent.change(keyInput(container), { target: { value: '/customerId' } });
        fireEvent.blur(keyInput(container));
        const status = await screen.findByText('No common key risks detected.');
        expect(status.closest('[role=status]')?.getAttribute('data-severity')).toBe('success');
        fireEvent.click(reviewAndCreate());
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        expect(containerBody(dataPlane)).toMatchObject({
            id: 'Orders',
            partitionKey: { paths: ['/customerId'], kind: 'Hash', version: 2 },
            maxThroughput: 4000,
        });
        expect(containerBody(dataPlane).uniqueKeyPolicy).toBeUndefined();
    });
});

describe('hierarchical partition key', () => {
    it('keeps the final /id level last and limits the levels to three', async () => {
        const { container, dataPlane } = await setup();
        fillNames(container);
        fireEvent.change(keyInput(container), { target: { value: '/tenantId' } });
        fireEvent.click(screen.getByRole('button', { name: 'Hierarchical partition key' }));
        const finalId = screen.getByRole('checkbox', { name: /Use \/id as the final level/ });
        fireEvent.click(finalId);
        expect(screen.getByText(/2 of 3 levels used\./)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Add another property' }));
        const level = byId(container, 'addCollection-subPartitionKeyValue-1');
        await waitFor(() => expect(document.activeElement).toBe(level));
        fireEvent.change(level, { target: { value: 'userId' } });
        expect(screen.getByText(/3 of 3 levels used\./)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Add another property' })).toBeNull();

        fireEvent.click(reviewAndCreate());
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        expect(containerBody(dataPlane).partitionKey).toEqual({
            paths: ['/tenantId', '/userId', '/id'],
            kind: 'MultiHash',
            version: 2,
        });
    });

    it("shows an empty level's error under that level's input", async () => {
        const { container, dataPlane } = await setup();
        fillNames(container);
        fireEvent.change(keyInput(container), { target: { value: '/tenantId' } });
        fireEvent.click(screen.getByRole('button', { name: 'Hierarchical partition key' }));
        fireEvent.click(screen.getByRole('button', { name: 'Add another property' }));
        fireEvent.click(reviewAndCreate());

        const level = byId(container, 'addCollection-subPartitionKeyValue-1');
        const error = await screen.findByText('Partition key is required');
        const callout = error.closest('[role=alert]');
        expect(callout?.id).toBeTruthy();
        expect(level.getAttribute('aria-describedby')).toBe(callout?.id);
        // The callout is a cell of the level's grid (label | input | Remove), placed in the input column.
        expect(callout?.parentElement?.parentElement).toBe(level.closest('span')?.parentElement);
        expect(dataPlane.createContainer).not.toHaveBeenCalled();
    });

    it('disables the final /id option when the levels are full and shows the growth warning', async () => {
        const { container } = await setup();
        fireEvent.change(keyInput(container), { target: { value: '/tenantId' } });
        fireEvent.click(screen.getByRole('button', { name: 'Hierarchical partition key' }));
        fireEvent.click(screen.getByRole('button', { name: 'Add another property' }));
        fireEvent.click(screen.getByRole('button', { name: 'Add another property' }));
        expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Use \/id as the final level/ }).disabled).toBe(
            true,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Remove hierarchical level 3' }));
        fireEvent.click(screen.getByRole('button', { name: 'Remove hierarchical level 2' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /Use \/id as the final level/ }));
        fireEvent.blur(keyInput(container));
        expect(
            (await screen.findByText('Growth protection added.'))
                .closest('[role=status]')
                ?.getAttribute('data-severity'),
        ).toBe('warning');
    });
});

describe('throughput row', () => {
    it('edits behind Change, updates the summary and returns focus on Done', async () => {
        const { container } = await setup();
        const change = screen.getByRole('button', { name: 'Change' });
        fireEvent.click(change);
        expect(screen.getByRole('button', { name: 'Editing' }).getAttribute('aria-expanded')).toBe('true');
        await waitFor(() => expect(document.activeElement).toBe(byId(container, 'autoscaleRUValueField')));
        expect(byId(container, 'autoscaleMinimumRu').value).toBe('400');

        fireEvent.click(byId(container, 'Manual-input'));
        expect(container.querySelector('#autoscaleMinimumRu')).toBeNull();
        expect(screen.getByText('Manual at 400 RU/s')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(container.querySelector('#manualRUValueField')).toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change' })));
    });

    it('keeps the editor open on Done while the value is out of range', async () => {
        const { container } = await setup();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        fireEvent.change(byId(container, 'autoscaleRUValueField'), { target: { value: '1500' } });
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect((await screen.findByRole('alert')).textContent).toContain(
            'Autoscale max RU/s must be a multiple of 1000',
        );
        expect(byId(container, 'autoscaleRUValueField')).toBeTruthy();
    });

    it('preserves numeric throughput values and rejects fractional or empty manual input', async () => {
        await setup();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
        const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Required RU/s' });
        expect(screen.getByText('Required RU/s')).toBeTruthy();

        fireEvent.change(input, { target: { value: '4e3' } });
        expect(input.value).toBe('4000');
        expect(screen.getByText(/Manual at 4,000 RU\/s/)).toBeTruthy();

        fireEvent.change(input, { target: { value: '400.5' } });
        expect(input.value).toBe('400.5');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(await screen.findByRole('alert')).toBeTruthy();
        expect(screen.getByRole('spinbutton', { name: 'Required RU/s' })).toBe(input);

        fireEvent.change(input, { target: { value: '' } });
        expect(input.value).toBe('');
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(screen.getByRole('alert')).toBeTruthy();
        expect(screen.getByRole('spinbutton', { name: 'Required RU/s' })).toBe(input);
    });

    it('puts the dedicated-throughput choice in the editor for a shared database', async () => {
        const { container, dataPlane } = await setup({ initialDatabaseId: 'shared' });
        expect(screen.getByText('Shared with database shared')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        const dedicated = await screen.findByRole('checkbox', {
            name: 'Provision dedicated throughput for this container',
        });
        fireEvent.click(dedicated);
        expect(byId(container, 'autoscaleRUValueField')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(screen.getByText(`Autoscale up to ${(4000).toLocaleString()} RU/s`)).toBeTruthy();

        fireEvent.change(byId(container, 'collectionId'), { target: { value: 'Orders' } });
        fireEvent.change(keyInput(container), { target: { value: '/customerId' } });
        fireEvent.click(reviewAndCreate());
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        expect(containerBody(dataPlane)).toMatchObject({ maxThroughput: 4000 });
    });

    it('hides the cost disclaimer and capacity calculator unless asked', async () => {
        await setup();
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        expect(screen.queryByRole('link', { name: 'capacity calculator' })).toBeNull();
        cleanup();
        await setup({ throughputOptions: { showCapacityCalculatorLink: true, showCostDisclaimer: true } });
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        expect(screen.getByRole('link', { name: 'capacity calculator' })).toBeTruthy();
    });
});

describe('additional container settings', () => {
    it('submits no unique key policy until a path is typed, and several keys after', async () => {
        const onAdvancedExpand = vi.fn();
        const { container, dataPlane } = await setup({ onAdvancedExpand });
        fireEvent.click(screen.getByRole('button', { name: /Additional container settings/ }));
        expect(onAdvancedExpand).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('button', { name: 'Add unique key path' })).toBeNull();

        fireEvent.change(byId(container, 'uniqueKey-0'), { target: { value: '/email' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add unique key path' }));
        await waitFor(() => expect(document.activeElement).toBe(byId(container, 'uniqueKey-1')));
        fireEvent.change(byId(container, 'uniqueKey-1'), { target: { value: '/firstName,/lastName' } });

        fillNames(container);
        fireEvent.change(keyInput(container), { target: { value: '/customerId' } });
        fireEvent.click(reviewAndCreate());
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        expect(containerBody(dataPlane).uniqueKeyPolicy).toEqual({
            uniqueKeys: [{ paths: ['/email'] }, { paths: ['/firstName', '/lastName'] }],
        });
    });

    it('drops the unique key policy again when the only path is cleared', async () => {
        const { container, dataPlane } = await setup();
        fireEvent.click(screen.getByRole('button', { name: /Additional container settings/ }));
        fireEvent.change(byId(container, 'uniqueKey-0'), { target: { value: '/email' } });
        fireEvent.change(byId(container, 'uniqueKey-0'), { target: { value: '' } });
        fillNames(container);
        fireEvent.change(keyInput(container), { target: { value: '/customerId' } });
        fireEvent.click(reviewAndCreate());
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        expect(containerBody(dataPlane).uniqueKeyPolicy).toBeUndefined();
    });

    it('renders analytical store as a checkbox', async () => {
        await setup({}, { enableAnalyticalStorage: true });
        fireEvent.click(screen.getByRole('button', { name: /Additional container settings/ }));
        const checkbox = screen.getByRole<HTMLInputElement>('checkbox', { name: /Analytical store/ });
        expect(checkbox.id).toBe('enableAnalyticalStoreBtn');
        expect(checkbox.checked).toBe(false);
    });
});

describe('Copilot partition key advisor', () => {
    it.each<FormOptions>([{}, { assist: {} }, { assist: { copilot: false } }])(
        'keeps Copilot hidden without opt-in: %j',
        async (options) => {
            const onAdvisorOpenChange = vi.fn();
            const onAdvisorEvent = vi.fn();
            const { container } = await setup({ ...options, onAdvisorOpenChange, onAdvisorEvent });
            expect(screen.queryByRole('button', { name: 'Check with Copilot' })).toBeNull();
            expect(screen.queryByRole('complementary', { name: 'Copilot' })).toBeNull();
            expect(screen.queryByTestId('partition-key-assist-menu-toggle')).toBeNull();
            expect(screen.getByRole('link', { name: /Open in VS Code/ })).toBeTruthy();
            expect(keyInput(container)).toBeTruthy();
            expect(onAdvisorOpenChange).not.toHaveBeenCalled();
            expect(onAdvisorEvent).not.toHaveBeenCalled();
        },
    );

    it('does not enable Copilot when only a provider is supplied', async () => {
        const recommend = vi.fn(async () => Promise.reject(new Error('should not run')));
        await setup({ assist: { advisorProvider: { recommend } } });
        expect(screen.queryByRole('button', { name: 'Check with Copilot' })).toBeNull();
        expect(screen.queryByRole('complementary', { name: 'Copilot' })).toBeNull();
        expect(recommend).not.toHaveBeenCalled();
    });

    it('opens prefilled, recommends from a scenario and applies the key', async () => {
        const onAdvisorOpenChange = vi.fn();
        const onAdvisorEvent = vi.fn();
        const { container } = await setup({ assist: { copilot: 'built-in' }, onAdvisorOpenChange, onAdvisorEvent });
        fireEvent.change(keyInput(container), { target: { value: '/id' } });
        fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));

        const pane = await screen.findByRole('complementary', { name: 'Copilot' });
        expect(onAdvisorOpenChange).toHaveBeenLastCalledWith(true);
        const composer = within(pane).getByRole<HTMLTextAreaElement>('textbox');
        expect(composer.value).toBe(
            'I\u2019m considering /id as my partition key. Help me check it against my query patterns and growth needs.',
        );
        await waitFor(() => expect(document.activeElement).toBe(composer));

        fireEvent.click(within(pane).getByRole('button', { name: 'Multi-tenant SaaS' }));
        expect(await within(pane).findByText('/tenantId + /id')).toBeTruthy();
        expect(within(pane).getByText('noisy-neighbor protection')).toBeTruthy();

        fireEvent.click(within(pane).getByRole('button', { name: 'Use this key' }));
        expect(screen.queryByRole('complementary', { name: 'Copilot' })).toBeNull();
        expect(keyInput(container).value).toBe('/tenantId');
        expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Use \/id as the final level/ }).checked).toBe(
            true,
        );
        await waitFor(() => expect(document.activeElement).toBe(keyInput(container)));
        expect(onAdvisorEvent.mock.calls.map(([event]) => event)).toEqual([
            { phase: 'open' },
            { phase: 'recommend', scenario: 'multiTenant' },
            { phase: 'apply' },
            { phase: 'close' },
        ]);
    });

    it('shows provider errors and disables hierarchical keys with the legacy SDK option', async () => {
        const failing: PartitionKeyAdvisorProvider = {
            recommend: vi.fn(async () => Promise.reject(new Error('down'))),
        };
        await setup({ assist: { copilot: 'built-in', advisorProvider: failing } });
        fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));
        const pane = await screen.findByRole('complementary', { name: 'Copilot' });
        fireEvent.click(within(pane).getByRole('button', { name: 'Orders' }));
        expect((await within(pane).findByRole('alert')).textContent).toContain("Couldn't get a recommendation.");
        fireEvent.click(within(pane).getByRole('button', { name: 'Close Copilot' }));
        expect(screen.queryByRole('complementary')).toBeNull();

        cleanup();
        await setup({ assist: { copilot: 'built-in' } });
        fireEvent.click(screen.getByRole('button', { name: /Additional container settings/ }));
        fireEvent.click(screen.getByRole('checkbox', { name: /older Cosmos \.NET or Java SDK/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));
        const legacyPane = await screen.findByRole('complementary', { name: 'Copilot' });
        fireEvent.click(within(legacyPane).getByRole('button', { name: 'Orders' }));
        await within(legacyPane).findByText('/customerId + /orderId');
        expect(within(legacyPane).getByRole<HTMLButtonElement>('button', { name: 'Use this key' }).disabled).toBe(true);
        expect(
            within(legacyPane).getByText("Hierarchical keys aren't available with the legacy SDK option."),
        ).toBeTruthy();
    });

    it("routes to the host's Copilot or hides the assist options", async () => {
        const onOpenCopilot = vi.fn();
        const { container } = await setup({ assist: { copilot: 'host', onOpenCopilot } });
        fireEvent.change(byId(container, 'collectionId'), { target: { value: 'Orders' } });
        fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));
        expect(onOpenCopilot).toHaveBeenCalledWith({ currentPaths: [''], containerId: 'Orders', databaseId: '' });
        expect(screen.queryByRole('complementary')).toBeNull();
        expect(screen.getByRole('link', { name: /Open in VS Code/ }).getAttribute('href')).toBe(
            'vscode:extension/ms-azuretools.vscode-cosmosdb',
        );

        cleanup();
        await setup({ assist: { copilot: false, vsCodeAdvisorHref: false } });
        expect(screen.queryByRole('button', { name: 'Check with Copilot' })).toBeNull();
        expect(screen.queryByRole('link', { name: /Open in VS Code/ })).toBeNull();
    });

    it('aborts an in-flight recommendation when the pane closes', async () => {
        let signal: AbortSignal | undefined;
        const slow: PartitionKeyAdvisorProvider = {
            recommend: (_request, abortSignal) => {
                signal = abortSignal;
                return new Promise(() => undefined);
            },
        };
        await setup({ assist: { copilot: 'built-in', advisorProvider: slow } });
        fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));
        const pane = await screen.findByRole('complementary', { name: 'Copilot' });
        fireEvent.click(within(pane).getByRole('button', { name: 'Orders' }));
        expect(within(pane).getByText('Getting a recommendation\u2026')).toBeTruthy();
        await act(async () => {
            fireEvent.keyDown(within(pane).getByRole('textbox'), { key: 'Escape' });
        });
        expect(signal?.aborted).toBe(true);
        expect(screen.queryByRole('complementary')).toBeNull();
    });

    describe.each(['inline', 'overlay'] as const)('%s pane mode changes', (advisorLayout) => {
        it.each([false, 'host'] as const)('closes and aborts when Copilot changes to %s', async (copilot) => {
            let signal: AbortSignal | undefined;
            const slow: PartitionKeyAdvisorProvider = {
                recommend: (_request, abortSignal) => {
                    signal = abortSignal;
                    return new Promise(() => undefined);
                },
            };
            const host = makeHost(transport());
            const onAdvisorOpenChange = vi.fn();
            const onAdvisorEvent = vi.fn();
            const onOpenCopilot = vi.fn();
            const callbacks = { onAdvisorOpenChange, onAdvisorEvent };
            const enabled: FormOptions = {
                assist: { copilot: 'built-in', advisorLayout, advisorProvider: slow },
                ...callbacks,
            };
            const { container, rerender } = render(<ContainerHost host={host} {...enabled} />);
            await waitFor(() => keyInput(container));
            fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));
            const pane = await screen.findByRole('complementary', { name: 'Copilot' });
            fireEvent.click(within(pane).getByRole('button', { name: 'Orders' }));
            expect(signal?.aborted).toBe(false);

            rerender(<ContainerHost host={host} assist={{ copilot, advisorLayout, onOpenCopilot }} {...callbacks} />);

            await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Copilot' })).toBeNull());
            expect(signal?.aborted).toBe(true);
            expect(onAdvisorOpenChange.mock.calls).toEqual([[true], [false]]);
            expect(onAdvisorEvent.mock.calls.map(([event]) => event.phase)).toEqual(['open', 'recommend', 'close']);
            await waitFor(() => expect(document.activeElement).toBe(keyInput(container)));
            expect(onOpenCopilot).not.toHaveBeenCalled();

            rerender(<ContainerHost host={host} {...enabled} />);
            expect(screen.queryByRole('complementary', { name: 'Copilot' })).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: 'Check with Copilot' }));
            expect(await screen.findByRole('complementary', { name: 'Copilot' })).toBeTruthy();
        });
    });
});
