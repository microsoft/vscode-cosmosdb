/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AccountSnapshot, type DataPlaneTransport, type HostContext } from '../../../src/nosql/core/index.js';
import {
    LegacyCreateContainerForm,
    LegacyCreateDatabaseForm,
    useCreateContainer,
    useCreateDatabase,
} from '../../../src/nosql/index.js';

afterEach(cleanup);

// Fluent's MessageBar observes its own size; jsdom has no ResizeObserver.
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

// The forms are transport-agnostic; a fake data-plane transport keeps these tests free of HTTP plumbing.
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

const DatabaseHost: React.FunctionComponent<{ host: HostContext; onCancel?: () => void }> = ({ host, onCancel }) => (
    <FluentProvider theme={webLightTheme}>
        <LegacyCreateDatabaseForm controller={useCreateDatabase(host)} onCancel={onCancel} />
    </FluentProvider>
);

const ContainerHost: React.FunctionComponent<{
    host: HostContext;
    initialDatabaseId?: string;
    onAdvancedExpand?: () => void;
}> = ({ host, initialDatabaseId, onAdvancedExpand }) => (
    <FluentProvider theme={webLightTheme}>
        <LegacyCreateContainerForm
            controller={useCreateContainer(host, { initialDatabaseId })}
            onAdvancedExpand={onAdvancedExpand}
        />
    </FluentProvider>
);

const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

const ok = (): HTMLElement => screen.getByRole('button', { name: 'OK' });

describe('v9 banner layout', () => {
    it.each([
        ['database', DatabaseHost],
        ['container', ContainerHost],
    ] as const)('wraps %s banners without shrinking them in the scrollable body', async (_name, Host) => {
        const { container } = render(<Host host={makeHost(transport(), { enableFreeTier: true })} />);
        const message = await screen.findByText(/Your account currently has at least 1 database or container/);
        const banners = container.querySelectorAll('.fui-MessageBar');
        expect(banners.length).toBe(2);
        expect(message.closest('.fui-MessageBar')).toBeTruthy();
        for (const banner of Array.from(banners)) {
            const style = getComputedStyle(banner);
            expect(banner.querySelector('.fui-MessageBar__bottomReflowSpacer')).toBeTruthy();
            expect(style.flexShrink).toBe('0');
            expect(parseFloat(style.minWidth)).toBe(0);
            expect(style.overflowWrap).toBe('anywhere');
        }
        expect(screen.getByRole('link', { name: 'Learn more' })).toBeTruthy();
    });
});

describe('LegacyCreateDatabaseForm (v9)', () => {
    it('validates, then creates the database', async () => {
        const dataPlane = transport();
        const { container } = render(<DatabaseHost host={makeHost(dataPlane)} />);
        const input = await waitFor(() => byId(container, 'database-id'));
        expect(input.getAttribute('placeholder')).toBe('Type a new database id');

        fireEvent.click(ok());
        expect(await screen.findByText('Database id is required')).toBeTruthy();
        expect(dataPlane.createDatabase).not.toHaveBeenCalled();

        fireEvent.change(input, { target: { value: 'db1' } });
        fireEvent.click(ok());
        await waitFor(() => expect(dataPlane.createDatabase).toHaveBeenCalledWith({ id: 'db1' }, expect.anything()));
    });

    it('shows the free-tier banner and a Cancel button when requested', async () => {
        const onCancel = vi.fn();
        render(<DatabaseHost host={makeHost(transport(), { enableFreeTier: true })} onCancel={onCancel} />);
        expect(await screen.findByText(/Your account currently has at least 1 database or container/)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onCancel).toHaveBeenCalled();
    });

    it('shows submit failures in an error banner', async () => {
        const dataPlane = transport();
        dataPlane.createDatabase = vi.fn(async () => {
            throw Object.assign(new Error('Conflict'), { code: 409 });
        });
        const { container } = render(<DatabaseHost host={makeHost(dataPlane)} />);
        fireEvent.change(await waitFor(() => byId(container, 'database-id')), { target: { value: 'db1' } });
        fireEvent.click(ok());
        expect(await screen.findByText(/already exists/)).toBeTruthy();
    });

    it('focuses the database id once ready only when autoFocus is requested', async () => {
        const host = makeHost(transport());
        const Host = ({ autoFocus }: { autoFocus?: boolean }) => (
            <FluentProvider theme={webLightTheme}>
                <LegacyCreateDatabaseForm controller={useCreateDatabase(host)} autoFocus={autoFocus} />
            </FluentProvider>
        );
        const { container, unmount } = render(<Host autoFocus />);
        const input = await waitFor(() => byId(container, 'database-id'));
        expect(document.activeElement).toBe(input);
        unmount();

        const { container: plain } = render(<Host />);
        expect(document.activeElement).not.toBe(await waitFor(() => byId(plain, 'database-id')));
    });
});

describe('LegacyCreateContainerForm (v9)', () => {
    it('builds the create request from user input', async () => {
        const dataPlane = transport();
        const { container } = render(<ContainerHost host={makeHost(dataPlane)} />);
        const databaseId = await waitFor(() => byId(container, 'newDatabaseId'));
        expect(byId(container, 'autoscaleRUValueField').value).toBe('4000');

        fireEvent.change(databaseId, { target: { value: 'db1' } });
        fireEvent.change(byId(container, 'collectionId'), { target: { value: 'c1' } });
        fireEvent.change(byId(container, 'addCollection-partitionKeyValue'), { target: { value: 't' } });
        expect(byId(container, 'addCollection-partitionKeyValue').value).toBe('/t');
        fireEvent.click(screen.getByRole('button', { name: 'Add hierarchical partition key' }));
        fireEvent.change(byId(container, 'addCollection-subPartitionKeyValue-1'), { target: { value: 'u' } });

        fireEvent.click(ok());
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        const [databaseBody, containerBody] = vi.mocked(dataPlane.createContainer).mock.calls[0];
        expect(databaseBody).toEqual({ id: 'db1' });
        expect(containerBody).toMatchObject({
            id: 'c1',
            partitionKey: { paths: ['/t', '/u'], kind: 'MultiHash', version: 2 },
            maxThroughput: 4000,
        });
    });

    it('shows field errors after a submit attempt', async () => {
        const dataPlane = transport();
        const { container } = render(<ContainerHost host={makeHost(dataPlane)} />);
        await waitFor(() => byId(container, 'collectionId'));
        fireEvent.change(byId(container, 'addCollection-partitionKeyValue'), { target: { value: '' } });
        fireEvent.click(ok());
        expect(await screen.findByText('Container id is required')).toBeTruthy();
        expect(screen.getByText('Partition key is required')).toBeTruthy();
        expect(dataPlane.createContainer).not.toHaveBeenCalled();
    });

    it('hides throughput for a shared database until dedicated throughput is chosen', async () => {
        const { container } = render(<ContainerHost host={makeHost(transport())} initialDatabaseId="shared" />);
        const dedicated = await screen.findByLabelText('Provision dedicated throughput for this container');
        expect(container.querySelector('#autoscaleRUValueField')).toBeNull();
        fireEvent.click(dedicated);
        expect(byId(container, 'autoscaleRUValueField')).toBeTruthy();
    });

    it('requires the spend acknowledgement above 100,000 RU/s', async () => {
        const dataPlane = transport();
        const { container } = render(<ContainerHost host={makeHost(dataPlane)} />);
        const ru = await waitFor(() => byId(container, 'autoscaleRUValueField'));
        fireEvent.change(byId(container, 'newDatabaseId'), { target: { value: 'db1' } });
        fireEvent.change(byId(container, 'collectionId'), { target: { value: 'c1' } });
        fireEvent.change(byId(container, 'addCollection-partitionKeyValue'), { target: { value: '/pk' } });
        fireEvent.change(ru, { target: { value: '200000' } });
        fireEvent.click(ok());
        expect(await screen.findByText('Please acknowledge the estimated monthly spend.')).toBeTruthy();
        expect(dataPlane.createContainer).not.toHaveBeenCalled();
    });

    it('disables OK when the throughput cap would be exceeded', async () => {
        render(<ContainerHost host={makeHost(transport(), { totalThroughputLimit: 1000 })} />);
        expect(await screen.findByText(/total throughput limit of 1000 RU\/s/)).toBeTruthy();
        expect((ok() as HTMLButtonElement).disabled).toBe(true);
    });

    it('reports opening the Advanced section', async () => {
        const onAdvancedExpand = vi.fn();
        render(<ContainerHost host={makeHost(transport())} onAdvancedExpand={onAdvancedExpand} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
        expect(onAdvancedExpand).toHaveBeenCalledTimes(1);
        expect(screen.getByLabelText(/older Cosmos .NET or Java SDK/)).toBeTruthy();
    });
});
