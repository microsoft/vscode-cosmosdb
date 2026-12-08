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
    LegacyCreateContainerForm,
    LegacyCreateDatabaseForm,
    LegacyDeleteContainerForm,
    LegacyDeleteDatabaseForm,
    useCreateContainer,
    useCreateDatabase,
    useDeleteContainer,
    useDeleteDatabase,
    type AccountSnapshot,
    type DataPlaneTransport,
    type HostContext,
} from '../../../src/nosql/index.js';

// Selectors Data Explorer's Playwright tests use on these panels (test/fx.ts `whilePanelOpen`,
// test/sql/container.spec.ts, test/sql/scaleAndSettings/sharedThroughput.spec.ts). Keep them working so the
// flagged panels can run the same E2E flows.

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

const transport = (): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => [{ id: 'shared', selfLink: 'dbs/S/' }]),
    listContainers: vi.fn(async () => [{ id: 'c1' }]),
    listOffers: vi.fn(async () => [{ id: 'o', resource: 'dbs/S/', content: { offerThroughput: 400 } }]),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: true })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
});

const host: HostContext = {
    accountSnapshot: account,
    transport: { mode: 'dataPlane', dataPlane: transport() },
    credentials: {},
};

const wrap = (node: React.ReactElement) => render(<FluentProvider theme={webLightTheme}>{node}</FluentProvider>);

/** Playwright's default name matching: case-insensitive substring. */
const named = (name: string): RegExp => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

const byTestId = (container: HTMLElement, testId: string): HTMLElement => {
    const element = container.querySelector<HTMLElement>(`[data-test="${testId}"]`);
    if (!element) {
        throw new Error(`[data-test="${testId}"] not found`);
    }
    return element;
};

const ContainerHost = () => <LegacyCreateContainerForm controller={useCreateContainer(host)} />;
const DatabaseHost = () => <LegacyCreateDatabaseForm controller={useCreateDatabase(host)} />;
const DeleteDatabaseHost = () => (
    <LegacyDeleteDatabaseForm controller={useDeleteDatabase(host, { databaseId: 'shared' })} />
);
const DeleteContainerHost = () => (
    <LegacyDeleteContainerForm controller={useDeleteContainer(host, { databaseId: 'shared', containerId: 'c1' })} />
);

describe('Data Explorer E2E selector parity', () => {
    it('every form exposes the panel OK button hook', () => {
        for (const Host of [ContainerHost, DatabaseHost, DeleteDatabaseHost, DeleteContainerHost]) {
            const { container, unmount } = wrap(<Host />);
            const ok = byTestId(container, 'Panel/OkButton');
            expect(ok.tagName).toBe('BUTTON');
            expect(ok.textContent).toBe('OK');
            expect(ok.getAttribute('type')).toBe('submit');
            unmount();
        }
    });

    it('New Container: container.spec.ts and sharedThroughput.spec.ts queries', async () => {
        const { container } = wrap(<ContainerHost />);
        await screen.findByPlaceholderText('Type a new database id');
        expect(screen.getByRole('radio', { name: /Create new/i })).toHaveProperty('checked', true);
        expect(screen.getByRole('textbox', { name: named('Container id, Example Container1') })).toBe(
            container.querySelector('#collectionId'),
        );
        expect(screen.getAllByRole('textbox', { name: named('Partition key') })[0]).toBe(
            container.querySelector('#addCollection-partitionKeyValue'),
        );
        expect(byTestId(container, 'autoscaleRUInput').id).toBe('autoscaleRUValueField');
        expect(screen.queryByRole('checkbox', { name: /Share throughput/i })).toBeNull();

        fireEvent.click(screen.getByRole('radio', { name: /Use existing/i }));
        fireEvent.click(screen.getByRole('combobox', { name: named('Choose an existing database') }));
        fireEvent.click(await screen.findByRole('option', { name: 'shared' }));
        expect(
            await screen.findByRole('checkbox', { name: /Provision dedicated throughput for this container/i }),
        ).toBeTruthy();
    });

    it('New Database: no shared-throughput checkbox', async () => {
        const { container } = wrap(<DatabaseHost />);
        await waitFor(() => expect(container.querySelector('#database-id')).not.toBeNull());
        expect(screen.queryByRole('checkbox', { name: /Provision.*throughput|Share.*throughput/i })).toBeNull();
    });

    it('Delete Container / Delete Database: confirmation textboxes', () => {
        const deleteContainer = wrap(<DeleteContainerHost />);
        expect(
            within(deleteContainer.container).getByRole('textbox', {
                name: named('Confirm by typing the container id'),
            }),
        ).toBe(deleteContainer.container.querySelector('#confirmCollectionId'));
        deleteContainer.unmount();

        const deleteDatabase = wrap(<DeleteDatabaseHost />);
        expect(
            within(deleteDatabase.container).getByRole('textbox', { name: named('Confirm by typing the database id') }),
        ).toBe(byTestId(deleteDatabase.container, 'Input:confirmDatabaseId'));
    });
});
