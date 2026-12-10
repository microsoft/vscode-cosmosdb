/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountPresets, type PreviewHost } from '../../../playground/mongo/fixtures.js';
import { CollectionPreview } from '../../../playground/mongo/Forms.js';
import { createMockSession, type MockSessionOptions } from '../../../playground/mongo/mockHost.js';
import { defaultFormLayoutOptions } from '../../../playground/shared/preview.js';

// The flows below assert Data Explorer's labels, so they run the legacy layout; the parity suite at the end runs both.
const legacy = { ...defaultFormLayoutOptions, layout: 'legacy' as const };

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const setup = (previewHost: PreviewHost, session: MockSessionOptions['session'] = 'E') => {
    const mock = createMockSession({ accountId: 'M1', previewHost, session });
    mock.setSettings({ latency: 0 });
    const onComplete = vi.fn();
    render(
        <FluentProvider theme={webLightTheme}>
            <CollectionPreview host={mock.host} previewHost={previewHost} onComplete={onComplete} options={legacy} />
        </FluentProvider>,
    );
    return { mock, onComplete };
};

const fillAndSubmit = async (databaseId: string) => {
    fireEvent.change(await screen.findByPlaceholderText('Type a new database id'), { target: { value: databaseId } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Collection id, Example Collection1' }), {
        target: { value: 'coll1' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Shard key' }), { target: { value: 'pk' } });
    fireEvent.click(document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!);
};

it('Portal: creates the database and the collection over ARM', async () => {
    const { mock, onComplete } = setup('portal');
    await fillAndSubmit('new_db');
    await waitFor(() =>
        expect(onComplete).toHaveBeenCalledWith('Created mock collection new_db.coll1 (and its database).'),
    );
    const puts = mock.getSnapshot().requests.filter((request) => request.operation === 'PUT');
    expect(puts.map((request) => new URL(request.target).pathname.split('/mongodbDatabases/')[1])).toEqual([
        'new_db',
        'new_db/collections/coll1',
    ]);
    expect(puts[1].payload).toMatchObject({
        properties: {
            resource: { shardKey: { pk: 'Hash' }, indexes: [{ key: { keys: ['$**'] } }, { key: { keys: ['_id'] } }] },
        },
    });
});

it("Explorer connection string: one proxy request with Data Explorer's full body", async () => {
    const { mock, onComplete } = setup('explorer', 'E-CS');
    await fillAndSubmit('cs_db');
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    const writes = mock.getSnapshot().requests.filter((request) => request.transport !== 'SDK');
    expect(writes).toHaveLength(1);
    expect(writes[0].target).toContain('/api/connectionstring/mongo/explorer/createCollection');
    expect(writes[0].payload).toMatchObject({
        body: { databaseID: 'cs_db', resourceID: '', resourceType: 'colls', createDatabase: true, isSharded: true },
    });
    expect(mock.getSnapshot().databases.find((database) => database.id === 'cs_db')?.collections[0].id).toBe('coll1');
});

it('Explorer proxy 403 resolves, so the form reports success without creating anything (K1)', async () => {
    const mock = createMockSession({ accountId: 'M1', previewHost: 'explorer', session: 'E-CS' });
    mock.setSettings({ latency: 0, proxyForbidden: true });
    const onComplete = vi.fn();
    render(
        <FluentProvider theme={webLightTheme}>
            <CollectionPreview host={mock.host} previewHost="explorer" onComplete={onComplete} options={legacy} />
        </FluentProvider>,
    );
    await fillAndSubmit('forbidden_db');
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(mock.getSnapshot().requests.at(-1)).toMatchObject({ transport: 'PROXY', status: 403 });
    expect(mock.getSnapshot().databases.some((database) => database.id === 'forbidden_db')).toBe(false);
});

type Route = readonly [PreviewHost, MockSessionOptions['session']];
const routes: Route[] = [
    ['portal', 'E'],
    ['explorer', 'E'],
    ['explorer', 'E-RBAC'],
    ['explorer', 'E-CS'],
    ['explorer', 'E-SDK'],
];

interface ParityCase {
    accountId: string;
    route: Route;
    /** Existing database to open from (Data Explorer's database menu); a new database otherwise. */
    databaseId?: string;
    unsharded?: boolean;
}

/** Fills the same values by element id (shared by both layouts), submits once and returns everything observable. */
const collectionOutcome = async (
    { accountId, route, databaseId, unsharded }: ParityCase,
    layout: 'default' | 'legacy',
) => {
    const [previewHost, session] = route;
    const mock = createMockSession({ accountId, previewHost, session });
    mock.setSettings({ latency: 0 });
    const onComplete = vi.fn();
    const { container } = render(
        <FluentProvider theme={webLightTheme}>
            <CollectionPreview
                host={mock.host}
                previewHost={previewHost}
                onComplete={onComplete}
                initialDatabaseId={databaseId}
                options={{ ...defaultFormLayoutOptions, layout }}
            />
        </FluentProvider>,
    );
    await waitFor(() => expect(container.querySelector('#collectionId')).not.toBeNull());
    const byId = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`);
    if (!databaseId) {
        fireEvent.change(byId('newDatabaseId')!, { target: { value: 'parity_db' } });
    }
    fireEvent.change(byId('collectionId')!, { target: { value: 'parity_coll' } });
    if (unsharded && byId('unshardedOption')) {
        fireEvent.click(byId('unshardedOption')!);
    }
    const shardKey = byId('addCollection-partitionKeyValue');
    if (shardKey) {
        fireEvent.change(shardKey, { target: { value: 'region.code' } });
    }
    fireEvent.click(container.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!);
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    const { requests, databases } = mock.getSnapshot();
    const outcome = { requests, databases, completed: onComplete.mock.calls };
    cleanup();
    return outcome;
};

const parityCases: ParityCase[] = [
    ...accountPresets.flatMap((preset) => routes.map((route) => ({ accountId: preset.id, route }))),
    ...['M1', 'M2'].flatMap((accountId) =>
        routes.flatMap((route) => [
            { accountId, route, unsharded: true },
            { accountId, route, databaseId: 'shared_db' },
        ]),
    ),
];

describe('New Collection default vs legacy parity (every account preset and route)', () => {
    it.each(parityCases.map((item) => [item.accountId, item.route.join('/'), item] as const))(
        '%s %s %j has the same outcome in both layouts',
        async (_account, _route, item) => {
            const legacyOutcome = await collectionOutcome(item, 'legacy');
            expect(await collectionOutcome(item, 'default')).toEqual(legacyOutcome);
        },
    );

    it('submits for real (M1 in the Portal creates the database and the collection in both layouts)', async () => {
        for (const layout of ['legacy', 'default'] as const) {
            const { completed } = await collectionOutcome({ accountId: 'M1', route: ['portal', 'E'] }, layout);
            expect(completed).toEqual([['Created mock collection parity_db.parity_coll (and its database).']]);
        }
    });
});
