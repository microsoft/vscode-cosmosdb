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
import { DeleteDatabaseForm, useDeleteDatabase } from '../../../src/nosql/index.js';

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

const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

const Host: React.FunctionComponent<HostProps> = ({ host, databaseId, onDeleted }) => (
    <FluentProvider theme={webLightTheme}>
        <DeleteDatabaseForm controller={useDeleteDatabase(host, { databaseId, onDeleted })} />
    </FluentProvider>
);

const submitName = 'Delete';

describe('DeleteDatabaseForm feedback limit', () => {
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
