/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AccountSnapshot, type DataPlaneTransport, type HostContext } from '../../../src/nosql/core/index.js';
import {
    CreateContainerForm,
    CreateDatabaseForm,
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
        <CreateDatabaseForm controller={useCreateDatabase(host)} onCancel={onCancel} />
    </FluentProvider>
);

const ContainerHost: React.FunctionComponent<{
    host: HostContext;
    initialDatabaseId?: string;
    onAdvancedExpand?: () => void;
}> = ({ host, initialDatabaseId, onAdvancedExpand }) => (
    <FluentProvider theme={webLightTheme}>
        <CreateContainerForm
            controller={useCreateContainer(host, { initialDatabaseId })}
            onAdvancedExpand={onAdvancedExpand}
        />
    </FluentProvider>
);

describe('banner layout', () => {
    it.each([
        ['database', DatabaseHost],
        ['container', ContainerHost],
    ] as const)('wraps %s banners without shrinking them in the scrollable body', async (_name, Host) => {
        const { container } = render(<Host host={makeHost(transport(), { enableFreeTier: true })} />);
        const message = await screen.findByText(/Your account currently has at least 1 database or container/);
        const banners = container.querySelectorAll('.fui-MessageBar');
        expect(banners.length).toBe(1);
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

describe('CreateDatabaseForm', () => {
    it('shows the free-tier banner and a Cancel button when requested', async () => {
        const onCancel = vi.fn();
        render(<DatabaseHost host={makeHost(transport(), { enableFreeTier: true })} onCancel={onCancel} />);
        expect(await screen.findByText(/Your account currently has at least 1 database or container/)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onCancel).toHaveBeenCalled();
    });
});

describe('CreateContainerForm', () => {
    it('disables the submit button when the throughput cap would be exceeded', async () => {
        render(<ContainerHost host={makeHost(transport(), { totalThroughputLimit: 1000 })} />);
        expect(await screen.findByText(/total throughput limit of 1000 RU\/s/)).toBeTruthy();
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Review + create' }).disabled).toBe(true);
    });
});
