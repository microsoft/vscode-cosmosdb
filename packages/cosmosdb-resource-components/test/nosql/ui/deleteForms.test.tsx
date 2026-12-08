/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    type AccountSnapshot,
    type DataPlaneTransport,
    type DeletedEvent,
    type HostContext,
} from '../../../src/nosql/core/index.js';
import {
    DeleteDatabaseForm,
    LegacyDeleteContainerForm,
    LegacyDeleteDatabaseForm,
    useDeleteContainer,
    useDeleteDatabase,
} from '../../../src/nosql/index.js';

afterEach(cleanup);

// Fluent's MessageBar observes its own size; jsdom has no ResizeObserver.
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

interface HostProps {
    host: HostContext;
    databaseId?: string;
    containerId?: string;
    onDeleted?(event: DeletedEvent): void;
    onCancel?(): void;
}

const DatabaseHost: React.FunctionComponent<HostProps> = ({ host, databaseId, onDeleted, onCancel }) => (
    <FluentProvider theme={webLightTheme}>
        <LegacyDeleteDatabaseForm controller={useDeleteDatabase(host, { databaseId, onDeleted })} onCancel={onCancel} />
    </FluentProvider>
);

const ContainerHost: React.FunctionComponent<HostProps> = ({ host, databaseId, containerId, onDeleted }) => (
    <FluentProvider theme={webLightTheme}>
        <LegacyDeleteContainerForm controller={useDeleteContainer(host, { databaseId, containerId, onDeleted })} />
    </FluentProvider>
);

const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

const pick = async (comboboxName: string, option: string): Promise<void> => {
    fireEvent.click(await screen.findByRole('combobox', { name: comboboxName }));
    fireEvent.click(await screen.findByRole('option', { name: option }));
};

describe('LegacyDeleteDatabaseForm (v9)', () => {
    it('with a database id: behaves like Data Explorer (no picker, read-only id, mismatch in the error banner)', async () => {
        const dataPlane = transport({ db1: 1 });
        const onDeleted = vi.fn();
        const onCancel = vi.fn();
        const { container } = render(
            <DatabaseHost host={makeHost(dataPlane)} databaseId="db1" onDeleted={onDeleted} onCancel={onCancel} />,
        );

        expect(screen.getByText(/This form is rendered by/)).toBeTruthy();
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.getByText(/^Warning! The action you are about to take cannot be undone/)).toBeTruthy();
        expect(byId(container, 'copyableDatabaseId').value).toBe('db1');
        expect(byId(container, 'copyableDatabaseId').readOnly).toBe(true);
        expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
        const confirm = byId(container, 'confirmDatabaseId');
        expect(screen.getByTestId('legacy-delete-database-form').tagName).toBe('FORM');
        expect(screen.getByTestId('confirm-database-id')).toBe(confirm);
        expect(screen.getByTestId('copyable-database-id')).toBe(byId(container, 'copyableDatabaseId'));
        expect(screen.getByTestId('form-submit')).toBe(screen.getByRole('button', { name: 'OK' }));
        expect(screen.getByTestId('form-cancel')).toBe(screen.getByRole('button', { name: 'Cancel' }));
        expect(confirm.getAttribute('data-test')).toBe('Input:confirmDatabaseId');
        expect(confirm.required).toBe(true);
        expect(screen.getByRole('button', { name: 'OK' })).toBeTruthy();
        await waitFor(() => expect(container.querySelector('#deleteDatabaseFeedbackInput')).not.toBeNull());
        expect(screen.getByTestId('delete-database-feedback-input')).toBe(
            byId(container, 'deleteDatabaseFeedbackInput'),
        );

        fireEvent.change(confirm, { target: { value: 'DB1' } });
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));
        expect(
            await screen.findByText('Input Database name "DB1" does not match the selected Database "db1"'),
        ).toBeTruthy();
        expect(screen.queryByText(/^Warning!/)).toBeNull();

        fireEvent.change(confirm, { target: { value: 'db1 ' } });
        fireEvent.change(byId(container, 'deleteDatabaseFeedbackInput'), { target: { value: 'moving' } });
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));
        await waitFor(() =>
            expect(onDeleted).toHaveBeenCalledWith({
                kind: 'database',
                databaseId: 'db1',
                alreadyDeleted: false,
                feedback: 'moving',
            }),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onCancel).toHaveBeenCalled();
    });

    it("without a database id: picks the database first, then shows Data Explorer's confirmation", async () => {
        const dataPlane = transport({ db1: 0, db2: 0 });
        const onDeleted = vi.fn();
        const { container } = render(<DatabaseHost host={makeHost(dataPlane)} onDeleted={onDeleted} />);

        expect(container.querySelector('#confirmDatabaseId')).toBeNull();
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'OK' }).disabled).toBe(true);
        await pick('Database', 'db2');
        expect(byId(container, 'copyableDatabaseId').value).toBe('db2');
        fireEvent.change(byId(container, 'confirmDatabaseId'), { target: { value: 'db2' } });
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));
        await waitFor(() => expect(dataPlane.deleteDatabase).toHaveBeenCalledWith('db2', undefined));
        expect(onDeleted).toHaveBeenCalledWith({ kind: 'database', databaseId: 'db2', alreadyDeleted: false });
    });

    it('shows a picker load error with Retry', async () => {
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

describe('LegacyDeleteContainerForm (v9)', () => {
    it('without ids: picks a database, then a container', async () => {
        const dataPlane = transport({ db1: 2, db2: 1 });
        const onDeleted = vi.fn();
        const { container } = render(<ContainerHost host={makeHost(dataPlane)} onDeleted={onDeleted} />);

        await pick('Database', 'db1');
        await pick('Container', 'c2');
        expect(byId(container, 'copyableCollectionId').value).toBe('c2');
        expect(screen.getByText('Confirm by typing the container id')).toBeTruthy();
        fireEvent.change(byId(container, 'confirmCollectionId'), { target: { value: 'c2' } });
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));
        await waitFor(() => expect(dataPlane.deleteContainer).toHaveBeenCalledWith('db1', 'c2', undefined));
    });

    it('with a database id only: shows just the container picker', async () => {
        render(<ContainerHost host={makeHost(transport({ db1: 1 }))} databaseId="db1" />);
        expect(screen.queryByRole('combobox', { name: 'Database' })).toBeNull();
        expect(await screen.findByRole('combobox', { name: 'Container' })).toBeTruthy();
    });

    it('with both ids: no pickers', async () => {
        const { container } = render(
            <ContainerHost host={makeHost(transport({ db1: 1 }))} databaseId="db1" containerId="c1" />,
        );
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(byId(container, 'copyableCollectionId').value).toBe('c1');
        expect(screen.getByText('Container Id:')).toBeTruthy();
    });
});

const ModernDatabaseHost: React.FunctionComponent<HostProps> = ({ host, databaseId, onDeleted }) => (
    <FluentProvider theme={webLightTheme}>
        <DeleteDatabaseForm controller={useDeleteDatabase(host, { databaseId, onDeleted })} />
    </FluentProvider>
);

describe.each([
    ['DeleteDatabaseForm', ModernDatabaseHost, 'Delete'],
    ['LegacyDeleteDatabaseForm', DatabaseHost, 'OK'],
] as const)('%s feedback limit', (_name, Host, submitName) => {
    it('limits feedback to 1,000 characters with a linked counter and a polite announcement, never blocking submit', async () => {
        const onDeleted = vi.fn();
        const { container } = render(
            <Host host={makeHost(transport({ db1: 1 }))} databaseId="db1" onDeleted={onDeleted} />,
        );
        await waitFor(() => expect(container.querySelector('#deleteDatabaseFeedbackInput')).not.toBeNull());
        const feedback = byId(container, 'deleteDatabaseFeedbackInput');
        expect(feedback.maxLength).toBe(1000);
        const counter = byId(container, 'deleteDatabaseFeedbackInput-count');
        expect(feedback.getAttribute('aria-describedby')).toBe('deleteDatabaseFeedbackInput-count');
        expect(counter.textContent).toBe('0/1000');
        const status = container.querySelector('#deleteDatabaseFeedbackInput-limit[role="status"][aria-live="polite"]');
        expect(status?.textContent).toBe('');

        fireEvent.change(feedback, { target: { value: 'FEEDBACK_SENTINEL' } });
        expect(counter.textContent).toBe('17/1000');
        expect(status?.textContent).toBe('');

        // A paste longer than the limit is cut to it (jsdom does not enforce `maxLength`, so the field clamps too).
        fireEvent.change(feedback, { target: { value: 'FEEDBACK_SENTINEL_'.padEnd(1200, 'y') } });
        expect(feedback.value).toHaveLength(1000);
        expect(counter.textContent).toBe('1000/1000');
        expect(status?.textContent).toBe('You have reached the 1000-character limit.');
        expect(feedback.getAttribute('aria-invalid')).not.toBe('true');

        fireEvent.change(byId(container, 'confirmDatabaseId'), { target: { value: 'db1' } });
        const submit = screen.getByRole<HTMLButtonElement>('button', { name: submitName });
        expect(submit.disabled).toBe(false);
        fireEvent.click(submit);
        await waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(onDeleted.mock.calls[0]?.[0].feedback).toBe('FEEDBACK_SENTINEL_'.padEnd(1000, 'y'));
    });

    it('uses host string overrides for the counter and the announcement', async () => {
        const host: HostContext = {
            ...makeHost(transport({ db1: 1 })),
            strings: {
                'deleteFeedback.characterCount': '{{count}} of {{max}}',
                'deleteFeedback.limitReached': 'Max {{max}}',
            },
        };
        const { container } = render(<Host host={host} databaseId="db1" />);
        await waitFor(() => expect(container.querySelector('#deleteDatabaseFeedbackInput')).not.toBeNull());
        fireEvent.change(byId(container, 'deleteDatabaseFeedbackInput'), { target: { value: 'z'.repeat(1000) } });
        expect(byId(container, 'deleteDatabaseFeedbackInput-count').textContent).toBe('1000 of 1000');
        expect(container.querySelector('#deleteDatabaseFeedbackInput-limit')?.textContent).toBe('Max 1000');
    });
});
