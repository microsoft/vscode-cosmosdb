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
    getDeleteTarget,
    getScenario,
    getSession,
    getWorkflow,
    resolveCard,
    type PreviewHost,
} from '../../../playground/gremlin/fixtures.js';
import {
    DatabasePreview,
    DeleteDatabasePreview,
    DeleteGraphPreview,
    GraphPreview,
} from '../../../playground/gremlin/Forms.js';
import { createMockSession } from '../../../playground/gremlin/mockHost.js';
import { defaultFormLayoutOptions } from '../../../playground/shared/preview.js';

// The card flows below assert Data Explorer's labels, so they run the legacy layout; the parity suite at the end runs
// every card column in both layouts.
const legacy = { ...defaultFormLayoutOptions, layout: 'legacy' as const };

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const setup = (id: string, variantIndex: number, previewHost: PreviewHost) => {
    const values = resolveCard(getScenario(id), variantIndex);
    const mock = createMockSession({ values, accountId: values.account, previewHost, session: getSession(values) });
    mock.setSettings({ latency: 0 });
    return { values, mock, onComplete: vi.fn() };
};

const renderGraph = (id: string, variantIndex: number, previewHost: PreviewHost) => {
    const { values, mock, onComplete } = setup(id, variantIndex, previewHost);
    render(
        <FluentProvider theme={webLightTheme}>
            <GraphPreview
                host={mock.host}
                previewHost={previewHost}
                values={values}
                onComplete={onComplete}
                options={legacy}
            />
        </FluentProvider>,
    );
    return { mock, onComplete };
};

const okButton = (): HTMLElement => document.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!;

const PREFILL_TIMEOUT = { timeout: 5000 };

/** Waits until the form has loaded and the card's graph id is in place, then returns it. */
const prefilledGraphId = async (): Promise<string> => {
    const input = await screen.findByRole<HTMLInputElement>(
        'textbox',
        { name: 'Graph id, Example Graph1' },
        PREFILL_TIMEOUT,
    );
    await waitFor(() => expect(input.value).not.toBe(''), PREFILL_TIMEOUT);
    return input.value;
};

it('NG-01 S1 in the Portal: prefilled, then creates the database and the graph over ARM', async () => {
    const { mock, onComplete } = renderGraph('NG-01', 0, 'portal');
    expect(await prefilledGraphId()).toBe('ng01g');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Partition key' }).value).toBe('/pk');
    fireEvent.click(okButton());
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith('Created mock graph ng01db.ng01g (and its database).'));
    const puts = mock.getSnapshot().requests.filter((request) => request.operation === 'PUT');
    expect(puts.map((request) => new URL(request.target).pathname.split('/gremlinDatabases/')[1])).toEqual([
        'ng01db',
        'ng01db/graphs/ng01g',
    ]);
    expect(puts[1].payload).toMatchObject({
        properties: {
            resource: { id: 'ng01g', partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 } },
            options: { autoscaleSettings: { maxThroughput: 4000 } },
        },
    });
});

it('NG-17 S1 over a connection string: createIfNotExists then containers.create, never ARM (F5)', async () => {
    const { mock, onComplete } = renderGraph('NG-17', 0, 'explorer');
    expect(await prefilledGraphId()).toBe('ng17g1');
    fireEvent.click(okButton());
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    const requests = mock.getSnapshot().requests;
    expect(requests.some((request) => request.transport === 'ARM')).toBe(false);
    const create = requests.find((request) => request.operation === 'containers.create');
    expect(create?.payload).toMatchObject({ id: 'ng17g1', partitionKey: { paths: ['/pk'] }, throughput: 400 });
    expect(create?.payload).not.toHaveProperty('fullTextPolicy');
});

it('NG-17 S4 with data-plane RBAC: the create is refused up front (I5)', async () => {
    const { mock, onComplete } = renderGraph('NG-17', 3, 'explorer');
    expect(await prefilledGraphId()).toBe('ng17g4');
    fireEvent.click(okButton());
    expect(await screen.findByText(/Creating databases or graphs is not supported/)).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();
    expect(mock.getSnapshot().requests.some((request) => request.operation === 'containers.create')).toBe(false);
});

it('NG-16 S3: the 256-character id reports the partial success (I8)', async () => {
    const { onComplete } = renderGraph('NG-16', 2, 'portal');
    expect(await prefilledGraphId()).toHaveLength(256);
    fireEvent.click(okButton());
    expect(await screen.findByText(/Database ng16db3 was created, but creating graph/)).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();
});

it('DG-01 S1 in the Portal: picks delDb-p › delG1, rejects delG9, then deletes with the trimmed id', async () => {
    const { values, mock, onComplete } = setup('DG-01', 0, 'portal');
    render(
        <FluentProvider theme={webLightTheme}>
            <DeleteGraphPreview
                host={mock.host}
                previewHost="portal"
                values={values}
                onComplete={onComplete}
                options={legacy}
            />
        </FluentProvider>,
    );
    const confirm = await screen.findByRole<HTMLInputElement>(
        'textbox',
        { name: /Confirm by typing the graph id/ },
        PREFILL_TIMEOUT,
    );
    await waitFor(() => expect(confirm.value).toBe('delG9'), PREFILL_TIMEOUT);
    fireEvent.click(okButton());
    await waitFor(() =>
        expect(mock.getSnapshot().requests.some((request) => request.operation === 'DELETE')).toBe(false),
    );
    expect(onComplete).not.toHaveBeenCalled();
    fireEvent.change(confirm, { target: { value: ' delG1 ' } });
    fireEvent.click(okButton());
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith('Mock graph delDb-p.delG1: deleted.'));
});

/** Renders one card column in a layout, submits it once and returns the requests, resources and completion. */
const columnOutcome = async (id: string, variantIndex: number, layout: 'default' | 'legacy') => {
    const values = resolveCard(getScenario(id), variantIndex);
    const previewHost: PreviewHost = values.hosts === 'explorer' ? 'explorer' : 'portal';
    const mock = createMockSession({ values, accountId: values.account, previewHost, session: getSession(values) });
    mock.setSettings({ latency: 0 });
    const onComplete = vi.fn();
    const target = getDeleteTarget(values, 'explorer');
    const props = {
        host: mock.host,
        previewHost,
        values,
        onComplete,
        options: { ...defaultFormLayoutOptions, layout },
    };
    const workflow = getWorkflow(values);
    render(
        <FluentProvider theme={webLightTheme}>
            {workflow === 'create-database' && <DatabasePreview {...props} />}
            {workflow === 'create-graph' && <GraphPreview {...props} />}
            {workflow === 'delete-database' && <DeleteDatabasePreview {...props} databaseId={target?.databaseId} />}
            {workflow === 'delete-graph' && (
                <DeleteGraphPreview {...props} databaseId={target?.databaseId} graphId={target?.graphId} />
            )}
        </FluentProvider>,
    );
    // Loads, prefills (pickers, confirmation, feedback) and the submit all run on the mock's zero latency.
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    fireEvent.click(okButton());
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    const { requests, databases } = mock.getSnapshot();
    const outcome = { requests, databases, completed: onComplete.mock.calls };
    cleanup();
    return outcome;
};

const columns = fixtures.scenarios.flatMap((scenario) =>
    scenario.variants.map((variant, index) => [scenario.id, index, variant.label] as const),
);

describe('default vs legacy parity (every card column)', () => {
    it.each(columns)('%s column %i (%s) has the same outcome in both layouts', async (id, index) => {
        const legacyOutcome = await columnOutcome(id, index, 'legacy');
        expect(await columnOutcome(id, index, 'default')).toEqual(legacyOutcome);
    });

    it('submits for real (NG-01 S1 creates the graph in both layouts)', async () => {
        for (const layout of ['legacy', 'default'] as const) {
            const { completed } = await columnOutcome('NG-01', 0, layout);
            expect(completed).toEqual([['Created mock graph ng01db.ng01g (and its database).']]);
        }
    });
});
