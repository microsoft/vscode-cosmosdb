/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtures } from '../../../playground/fixtures.js';
import { ContainerPreview, DatabasePreview, defaultContainerPreviewOptions } from '../../../playground/Forms.js';
import { createMockSession } from '../../../playground/mockHost.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

describe('New Database shared throughput in the playground', () => {
    const scenario = { ...fixtures.scenarios[0], databaseId: 'playground-shared-db', existing: false };

    it.each(['manual', 'autoscale'] as const)('creates a database with shared %s throughput', async (mode) => {
        const session = createMockSession(scenario, 'A1', 'portal');
        session.setSettings({ latency: 0 });
        const onComplete = vi.fn();
        render(
            <DatabasePreview host={session.host} previewHost="portal" scenario={scenario} onComplete={onComplete} />,
        );
        fireEvent.click(await screen.findByRole('checkbox', { name: 'Share throughput across containers' }));
        if (mode === 'autoscale') {
            fireEvent.click(screen.getByRole('radio', { name: 'Autoscale' }));
        }
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onComplete).toHaveBeenCalled());
        expect(session.getSnapshot().databases.find((db) => db.id === scenario.databaseId)?.offer).toEqual(
            mode === 'manual' ? { throughput: 400 } : { autoscale: 1000 },
        );
    });

    it('hides shared throughput for serverless accounts', async () => {
        const session = createMockSession(scenario, 'A3', 'portal');
        session.setSettings({ latency: 0 });
        render(<DatabasePreview host={session.host} previewHost="portal" scenario={scenario} onComplete={vi.fn()} />);
        await screen.findByRole('textbox', { name: /Database name/ });
        expect(screen.queryByRole('checkbox')).toBeNull();
    });
});

describe('New Container creates the expected payload (portal)', () => {
    const createdPayload = async (scenarioId: string): Promise<unknown> => {
        const scenario = fixtures.scenarios.find((item) => item.id === scenarioId);
        if (!scenario) {
            throw new Error(`Missing ${scenarioId} fixture`);
        }
        const session = createMockSession(scenario, scenario.account, 'portal');
        session.setSettings({ latency: 0 });
        const onComplete = vi.fn();
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <ContainerPreview
                    host={session.host}
                    previewHost="portal"
                    scenario={scenario}
                    onComplete={onComplete}
                    options={defaultContainerPreviewOptions}
                />
            </FluentProvider>,
        );
        await waitFor(() =>
            expect(container.querySelector<HTMLInputElement>('#collectionId')?.value).toBe(scenario.containerId),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(onComplete).toHaveBeenCalled());
        const created = session
            .getSnapshot()
            .databases.flatMap((database) => database.containers)
            .find((item) => item.id === scenario.containerId);
        cleanup();
        return created?.payload;
    };

    it.each(['C-01', 'C-03', 'C-06', 'C-10', 'C-12', 'C-25', 'C-49'])(
        '%s creates a container request',
        async (scenarioId) => {
            expect(await createdPayload(scenarioId)).toBeTruthy();
        },
    );

    it('blocks C-24 (/region + /id)', async () => {
        const scenario = fixtures.scenarios.find((item) => item.id === 'C-24');
        if (!scenario) {
            throw new Error('Missing C-24 fixture');
        }
        const session = createMockSession(scenario, scenario.account, 'portal');
        session.setSettings({ latency: 0 });
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <ContainerPreview
                    host={session.host}
                    previewHost="portal"
                    scenario={scenario}
                    onComplete={vi.fn()}
                    options={defaultContainerPreviewOptions}
                />
            </FluentProvider>,
        );
        await waitFor(() =>
            expect(container.querySelector<HTMLInputElement>('#collectionId')?.value).toBe(scenario.containerId),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect((await screen.findByRole('alert')).textContent).toContain('This key has too few possible values.');
        const snapshot = session.getSnapshot();
        expect(snapshot.requests.filter((request) => request.operation === 'PUT')).toEqual([]);
        expect(
            snapshot.databases
                .flatMap((database) => database.containers)
                .some((item) => item.id === scenario.containerId),
        ).toBe(false);
    });
});

describe.each(['portal', 'explorer'] as const)('playground form (%s)', (host) => {
    const submitName = 'Review + create';

    it('restores the kitchen-sink preset after a failed read and reload', async () => {
        const scenario = fixtures.scenarios.find((item) => item.id === 'C-51');
        if (!scenario) {
            throw new Error('Missing C-51 fixture');
        }
        const session = createMockSession(scenario, scenario.account, host);
        session.setSettings({ latency: 0 });
        const onComplete = vi.fn();
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <ContainerPreview
                    host={session.host}
                    previewHost={host}
                    scenario={scenario}
                    onComplete={onComplete}
                    options={defaultContainerPreviewOptions}
                />
            </FluentProvider>,
        );
        const containerId = () => container.querySelector<HTMLInputElement>('#collectionId')?.value;
        await waitFor(() => expect(containerId()).toBe('docs-all-features'));
        const form = screen.getByTestId('create-container-form');
        const untaggedControls = Array.from(
            form.querySelectorAll('input, textarea, button, a, select, [role=combobox]'),
        )
            .filter((control) => !control.getAttribute('data-testid'))
            .map((control) => control.outerHTML);
        expect(untaggedControls).toEqual([]);
        session.setSettings({ failReads: true });
        fireEvent.click(screen.getByRole('button', { name: 'Reload form data' }));
        await screen.findByText(/Simulated 403/);
        session.setSettings({ failReads: false });
        fireEvent.click(screen.getByRole('button', { name: 'Reload form data' }));
        await waitFor(() => expect(containerId()).toBe('docs-all-features'));
        fireEvent.click(screen.getByRole('button', { name: submitName }));
        await waitFor(() =>
            expect(onComplete).toHaveBeenCalledWith('Created mock container all-db-01/docs-all-features.'),
        );
        expect(session.getSnapshot().databases[0].containers[0].payload).toMatchObject({
            properties: {
                resource: {
                    fullTextPolicy: {
                        package: 'standard',
                        defaultSpec: { language: 'fr-FR', addStopWords: ['le', 'la'] },
                        fullTextPaths: [{ path: '/title' }, { path: '/body', language: 'en-US' }],
                    },
                },
            },
        });
    });

    it('prefills the manual card, submits through the real hook, and allows partial-success retry', async () => {
        const scenario = fixtures.scenarios.find((item) => item.id === 'C-22');
        if (!scenario) {
            throw new Error('Missing C-22 fixture');
        }
        const session = createMockSession(scenario, scenario.account, host);
        session.setSettings({ latency: 0 });
        const onComplete = vi.fn();
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <ContainerPreview
                    host={session.host}
                    previewHost={host}
                    scenario={scenario}
                    onComplete={onComplete}
                    options={defaultContainerPreviewOptions}
                />
            </FluentProvider>,
        );
        const input = (id: string): HTMLInputElement => {
            const element = container.querySelector<HTMLInputElement>(`#${id}`);
            if (!element) {
                throw new Error(`Missing input ${id}`);
            }
            return element;
        };
        await waitFor(() => expect(input('collectionId').value).toBe('pk-bad'));
        expect(input('newDatabaseId').value).toBe('tv-db-22');
        fireEvent.click(screen.getByRole('button', { name: submitName }));
        await screen.findByText(/Simulated service rejection/);
        await waitFor(() => expect(container.querySelector('#newDatabaseId')).toBeNull());
        fireEvent.change(input('addCollection-partitionKeyValue'), { target: { value: '/firstName' } });
        fireEvent.click(screen.getByRole('button', { name: submitName }));
        await waitFor(() => expect(onComplete).toHaveBeenCalledWith('Created mock container tv-db-22/pk-bad.'));
        expect(session.getSnapshot().databases.find((item) => item.id === 'tv-db-22')?.containers).toHaveLength(1);
    });
});
