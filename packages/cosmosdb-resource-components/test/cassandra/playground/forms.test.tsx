/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    fixtures,
    getDefaultSession,
    getScenario,
    getWorkflow,
    resolveCard,
    type PreviewHost,
} from '../../../playground/cassandra/fixtures.js';
import {
    DeleteKeyspacePreview,
    DeleteTablePreview,
    KeyspacePreview,
    TablePreview,
} from '../../../playground/cassandra/Forms.js';
import { createMockSession } from '../../../playground/cassandra/mockHost.js';
import { defaultFormLayoutOptions } from '../../../playground/shared/preview.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const setup = (id: string, previewHost: PreviewHost, variantIndex = 0) => {
    const scenario = getScenario(id);
    const values = resolveCard(scenario, variantIndex);
    const session = createMockSession({ scenario, values, accountId: scenario.account, previewHost, session: 'E' });
    session.setSettings({ latency: 0 });
    return { session, values };
};

const okButton = (): HTMLElement => document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!;

describe('New Keyspace shared throughput in the playground', () => {
    it.each(['manual', 'autoscale'] as const)('creates a keyspace with shared %s throughput', async (mode) => {
        const { session, values } = setup('NK-04', 'portal');
        const onComplete = vi.fn();
        render(<KeyspacePreview host={session.host} previewHost="portal" values={values} onComplete={onComplete} />);
        fireEvent.click(await screen.findByRole('checkbox', { name: 'Share throughput across tables' }));
        if (mode === 'autoscale') {
            fireEvent.click(screen.getByRole('radio', { name: 'Autoscale' }));
        }
        fireEvent.click(okButton());
        await waitFor(() => expect(onComplete).toHaveBeenCalled());
        expect(session.getSnapshot().keyspaces.find((ks) => ks.id === 'nk_ks04')?.offer).toEqual(
            mode === 'manual' ? { throughput: 400 } : { autoscale: 1000 },
        );
    });

    it('does not submit a hidden value after switching to legacy', async () => {
        const { session, values } = setup('NK-04', 'portal');
        const onComplete = vi.fn();
        const props = { host: session.host, previewHost: 'portal' as const, values, onComplete };
        const { rerender } = render(<KeyspacePreview {...props} />);
        fireEvent.click(await screen.findByRole('checkbox', { name: 'Share throughput across tables' }));
        rerender(<KeyspacePreview {...props} options={{ ...defaultFormLayoutOptions, layout: 'legacy' }} />);
        expect(screen.queryByRole('checkbox')).toBeNull();
        fireEvent.click(okButton());
        await waitFor(() => expect(onComplete).toHaveBeenCalled());
        expect(session.getSnapshot().keyspaces.find((ks) => ks.id === 'nk_ks04')?.offer).toBeUndefined();
    });

    it('hides shared throughput for serverless accounts', async () => {
        const scenario = getScenario('NK-04');
        const values = resolveCard(scenario, 0);
        const session = createMockSession({ scenario, values, accountId: 'K3', previewHost: 'portal', session: 'E' });
        session.setSettings({ latency: 0 });
        render(<KeyspacePreview host={session.host} previewHost="portal" values={values} onComplete={vi.fn()} />);
        await screen.findByPlaceholderText('Type a new keyspace name');
        expect(screen.queryByRole('checkbox')).toBeNull();
    });
});

it('prefills NK-04 and creates the trimmed keyspace through the real hook (F1)', async () => {
    const { session, values } = setup('NK-04', 'portal');
    const onComplete = vi.fn();
    render(
        <FluentProvider theme={webLightTheme}>
            <KeyspacePreview host={session.host} previewHost="portal" values={values} onComplete={onComplete} />
        </FluentProvider>,
    );
    await waitFor(() =>
        expect(screen.getByPlaceholderText<HTMLInputElement>('Type a new keyspace name').value).toBe(' nk_ks04'),
    );
    fireEvent.click(okButton());
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith('Created mock keyspace nk_ks04.'));
    expect(session.getSnapshot().requests.find((request) => request.operation === 'PUT')?.target).toMatch(
        /cassandraKeyspaces\/nk_ks04\?/,
    );
});

it('prefills AT-21 row 3 and stops at the case-insensitive pre-check without sending CQL (F5)', async () => {
    const { session, values } = setup('AT-21', 'explorer', 2);
    render(
        <FluentProvider theme={webLightTheme}>
            <TablePreview host={session.host} previewHost="explorer" values={values} onComplete={vi.fn()} />
        </FluentProvider>,
    );
    await waitFor(() =>
        expect(screen.getByPlaceholderText<HTMLInputElement>('Enter table Id').value).toBe('EXISTING_TBL'),
    );
    fireEvent.click(okButton());
    expect(await screen.findByText(/table with id EXISTING_TBL already exists in keyspace dedicated_ks/)).toBeTruthy();
    expect(session.getSnapshot().requests.some((request) => request.transport === 'PROXY')).toBe(false);
});

/** Renders one card column in a layout, submits it once and returns the requests, resources and completion. */
const columnOutcome = async (
    id: string,
    variantIndex: number,
    previewHost: PreviewHost,
    layout: 'default' | 'legacy',
) => {
    const scenario = getScenario(id);
    const values = resolveCard(scenario, variantIndex);
    const session = createMockSession({
        scenario,
        values,
        accountId: scenario.account,
        previewHost,
        session: getDefaultSession(scenario),
    });
    session.setSettings({ latency: 0 });
    const onComplete = vi.fn();
    const props = {
        host: session.host,
        previewHost,
        values,
        onComplete,
        options: { ...defaultFormLayoutOptions, layout },
    };
    const workflow = getWorkflow(values);
    render(
        <FluentProvider theme={webLightTheme}>
            {workflow === 'create-keyspace' && <KeyspacePreview {...props} />}
            {workflow === 'create-table' && <TablePreview {...props} />}
            {workflow === 'delete-keyspace' && (
                <DeleteKeyspacePreview {...props} keyspaceId={values.target?.keyspaceId} />
            )}
            {workflow === 'delete-table' && (
                <DeleteTablePreview
                    {...props}
                    keyspaceId={values.target?.keyspaceId}
                    tableId={values.target?.tableId}
                />
            )}
        </FluentProvider>,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    fireEvent.click(okButton());
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    const { requests, keyspaces } = session.getSnapshot();
    const outcome = { requests, keyspaces, completed: onComplete.mock.calls };
    cleanup();
    return outcome;
};

const columns = fixtures.scenarios.flatMap((scenario) => {
    const host: PreviewHost = scenario.hosts === 'portal' ? 'portal' : 'explorer';
    const count = scenario.variants?.length ?? 0;
    const own =
        count === 0
            ? [[scenario.id, -1, host] as const]
            : scenario.variants!.map((_, index) => [scenario.id, index, host] as const);
    // Cards for both hosts also run their first column in the Portal (ARM path, schema parsing).
    return scenario.hosts === 'both' ? [...own, [scenario.id, count === 0 ? -1 : 0, 'portal'] as const] : own;
});

describe('default vs legacy parity (every card column)', () => {
    it.each(columns)('%s column %i (%s) has the same outcome in both layouts', async (id, index, host) => {
        const legacyOutcome = await columnOutcome(id, index, host, 'legacy');
        expect(await columnOutcome(id, index, host, 'default')).toEqual(legacyOutcome);
    });

    it('submits for real (NK-04 creates the keyspace in both layouts)', async () => {
        for (const layout of ['legacy', 'default'] as const) {
            const { completed } = await columnOutcome('NK-04', -1, 'portal', layout);
            expect(completed).toEqual([['Created mock keyspace nk_ks04.']]);
        }
    });
});
