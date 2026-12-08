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
    type AccountSnapshot,
    type DataPlaneTransport,
    type DeletedEvent,
    type HostContext,
} from '../../../src/nosql/core/index.js';
import {
    CreateDatabaseForm,
    DeleteContainerForm,
    DeleteDatabaseForm,
    useCreateDatabase,
    useDeleteContainer,
    useDeleteDatabase,
} from '../../../src/nosql/index.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account: AccountSnapshot = {
    apiKind: 'SQL',
    capabilities: [],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
};

/** `databases` maps each database id to its number of containers. */
const transport = (databases: Record<string, number>, overrides: Partial<DataPlaneTransport> = {}) =>
    ({
        credentialKind: 'key',
        listDatabases: vi.fn(async () => Object.keys(databases).map((id) => ({ id, selfLink: `dbs/${id}/` }))),
        listContainers: vi.fn(async (databaseId: string) =>
            Array.from({ length: databases[databaseId] ?? 0 }, (_, index) => ({ id: `c${index + 1}` })),
        ),
        listOffers: vi.fn(async () => []),
        createDatabase: vi.fn(async () => undefined),
        createContainer: vi.fn(async () => ({ databaseCreated: false })),
        deleteDatabase: vi.fn(async () => undefined),
        deleteContainer: vi.fn(async () => undefined),
        ...overrides,
    }) satisfies DataPlaneTransport;

const makeHost = (dataPlane: DataPlaneTransport): HostContext => ({
    accountSnapshot: account,
    transport: { mode: 'dataPlane', dataPlane },
    credentials: {},
});

const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

const footerButtons = (container: HTMLElement): string[] =>
    Array.from(container.querySelectorAll('form > div:nth-of-type(2) button')).map(
        (button) => button.textContent ?? '',
    );

const pick = async (comboboxName: string, option: string): Promise<void> => {
    fireEvent.click(await screen.findByRole('combobox', { name: comboboxName }));
    fireEvent.click(await screen.findByRole('option', { name: option }));
};

describe('CreateDatabaseForm (Recommended setup design)', () => {
    const DatabaseHost: React.FunctionComponent<{ host: HostContext; autoFocus?: boolean }> = ({ host, autoFocus }) => (
        <FluentProvider theme={webLightTheme}>
            <CreateDatabaseForm controller={useCreateDatabase(host)} onCancel={vi.fn()} autoFocus={autoFocus} />
        </FluentProvider>
    );

    it('shows the name error under the input and focuses it, then creates the database', async () => {
        const dataPlane = transport({});
        const { container } = render(<DatabaseHost host={makeHost(dataPlane)} />);
        const input = await waitFor(() => byId(container, 'database-id'));
        expect(input.getAttribute('placeholder')).toBe('Type a new database name');
        expect(screen.getByText('Database name')).toBeTruthy();
        expect(footerButtons(container)).toEqual(['Cancel', 'Review + create']);

        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        const error = await screen.findByRole('alert');
        expect(error.textContent).toContain('Database name is required');
        expect(input.getAttribute('aria-describedby')).toBe(error.id);
        expect(document.activeElement).toBe(input);
        expect(dataPlane.createDatabase).not.toHaveBeenCalled();

        fireEvent.change(input, { target: { value: 'db1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(dataPlane.createDatabase).toHaveBeenCalledWith({ id: 'db1' }, expect.anything()));
    });

    it('keeps submit failures in the banner and honours autoFocus', async () => {
        const dataPlane = transport(
            {},
            {
                createDatabase: vi.fn(async () => {
                    throw Object.assign(new Error('Conflict'), { code: 409 });
                }),
            },
        );
        const { container } = render(<DatabaseHost host={makeHost(dataPlane)} autoFocus />);
        const input = await waitFor(() => byId(container, 'database-id'));
        expect(document.activeElement).toBe(input);
        fireEvent.change(input, { target: { value: 'db1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(await screen.findByText(/already exists/)).toBeTruthy();
        expect(screen.queryByRole('alert', { name: /already exists/ })).toBeNull();
    });
});

describe('DeleteDatabaseForm / DeleteContainerForm (Recommended setup design)', () => {
    interface HostProps {
        host: HostContext;
        databaseId?: string;
        containerId?: string;
        onDeleted?(event: DeletedEvent): void;
    }

    const DatabaseHost: React.FunctionComponent<HostProps> = ({ host, databaseId, onDeleted }) => (
        <FluentProvider theme={webLightTheme}>
            <DeleteDatabaseForm controller={useDeleteDatabase(host, { databaseId, onDeleted })} onCancel={vi.fn()} />
        </FluentProvider>
    );

    const ContainerHost: React.FunctionComponent<HostProps> = ({ host, databaseId, containerId, onDeleted }) => (
        <FluentProvider theme={webLightTheme}>
            <DeleteContainerForm controller={useDeleteContainer(host, { databaseId, containerId, onDeleted })} />
        </FluentProvider>
    );

    it('shows the warning, the resource card with Copy, the mismatch under the input and the feedback', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const onDeleted = vi.fn();
        const { container } = render(
            <DatabaseHost host={makeHost(transport({ db1: 1 }))} databaseId="db1" onDeleted={onDeleted} />,
        );

        expect(screen.getByRole('status').textContent).toMatch(/^Warning! The action you are about to take/);
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.getByRole('heading', { name: 'Resource to delete' })).toBeTruthy();
        const row = screen.getByRole('group', { name: 'Database Id' });
        expect(byId(row, 'copyableDatabaseId').textContent).toBe('db1');
        fireEvent.click(within(row).getByRole('button', { name: 'Copy' }));
        expect(writeText).toHaveBeenCalledWith('db1');

        const confirm = byId(container, 'confirmDatabaseId');
        expect(screen.getByTestId('delete-database-form').tagName).toBe('FORM');
        expect(screen.getByTestId('confirm-database-id')).toBe(confirm);
        expect(screen.getByTestId('copyable-database-id')).toBe(byId(row, 'copyableDatabaseId'));
        expect(screen.getByTestId('copyable-database-id-copy')).toBe(within(row).getByRole('button', { name: 'Copy' }));
        expect(confirm.required).toBe(true);
        expect(confirm.getAttribute('data-test')).toBe('Input:confirmDatabaseId');
        expect(document.activeElement).toBe(confirm);
        expect(footerButtons(container)).toEqual(['Cancel', 'Delete']);
        await waitFor(() => expect(container.querySelector('#deleteDatabaseFeedbackInput')).not.toBeNull());
        expect(screen.getByText('Help us improve Azure Cosmos DB!')).toBeTruthy();
        expect(screen.getByText('Optional')).toBeTruthy();

        fireEvent.change(confirm, { target: { value: 'DB1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        const error = await screen.findByRole('alert');
        expect(screen.getByTestId('confirm-database-id-error')).toBe(error);
        expect(error.textContent).toBe('Input Database name "DB1" does not match the selected Database "db1"');
        expect(confirm.getAttribute('aria-describedby')).toBe(error.id);
        expect(screen.getAllByText(/does not match/)).toHaveLength(1);
        expect(document.activeElement).toBe(confirm);

        fireEvent.change(confirm, { target: { value: 'db1 ' } });
        fireEvent.change(byId(container, 'deleteDatabaseFeedbackInput'), { target: { value: 'moving' } });
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() =>
            expect(onDeleted).toHaveBeenCalledWith({
                kind: 'database',
                databaseId: 'db1',
                alreadyDeleted: false,
                feedback: 'moving',
            }),
        );
    });

    it('without ids: picks a database, then a container, then shows the card', async () => {
        const dataPlane = transport({ db1: 2, db2: 1 });
        const { container } = render(<ContainerHost host={makeHost(dataPlane)} />);
        expect(container.querySelector('#confirmCollectionId')).toBeNull();
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' }).disabled).toBe(true);

        await pick('Database', 'db1');
        await pick('Container', 'c2');
        expect(byId(screen.getByRole('group', { name: 'Container Id' }), 'copyableCollectionId').textContent).toBe(
            'c2',
        );
        fireEvent.change(byId(container, 'confirmCollectionId'), { target: { value: 'c2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        await waitFor(() => expect(dataPlane.deleteContainer).toHaveBeenCalledWith('db1', 'c2', undefined));
    });

    it('keeps picker load errors in the banner with Retry', async () => {
        const listDatabases = vi
            .fn<DataPlaneTransport['listDatabases']>()
            .mockRejectedValueOnce(new Error('throttled'))
            .mockResolvedValue([{ id: 'db1' }]);
        render(<DatabaseHost host={makeHost(transport({}, { listDatabases }))} />);
        expect(await screen.findByText('throttled')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await waitFor(() => expect(listDatabases).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByText('throttled')).toBeNull());
    });
});
