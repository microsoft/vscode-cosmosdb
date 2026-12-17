/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { type SerializedQueryResult } from '../../../../cosmosdb/types/queryResult';
import { CopyToClipboardButton } from './CopyToClipboardButton';
import { DeleteItemButton } from './DeleteItemButton';
import { EditItemButton } from './EditItemButton';
import { ExportButton } from './ExportButton';
import { NewItemButton } from './NewItemButton';
import { ReloadQueryButton } from './ReloadQueryButton';
import { ViewItemButton } from './ViewItemButton';

const { state, dispatcher, hotkeys, hotkeyDisabled } = vi.hoisted(() => ({
    state: {
        selectedRows: [] as number[],
        deletedRows: new Set<number>(),
        isConnected: true,
        isChangingConnection: false,
        isExecuting: false,
        isEditMode: true,
        currentExecutionId: 'execution-A',
        dbName: 'database',
        containerName: 'container',
        partitionKey: undefined,
        currentQueryResult: {
            documents: [{ id: 'first' }, { id: 'second' }, { id: 'third' }],
            iteration: 1,
            metadata: {},
            indexMetrics: '',
            requestCharge: 0,
            roundTrips: 1,
            hasMoreResults: false,
            query: 'SELECT * FROM c',
        } satisfies SerializedQueryResult,
    },
    dispatcher: {
        copyCSVToClipboard: vi.fn(),
        copyToClipboard: vi.fn(),
        saveCSV: vi.fn(),
        saveToFile: vi.fn(),
        deleteDocument: vi.fn(),
        deleteDocuments: vi.fn(),
        openDocuments: vi.fn(),
    },
    hotkeys: new Map<string, () => Promise<unknown>>(),
    hotkeyDisabled: new Map<string, boolean>(),
}));

vi.mock('../state/QueryEditorContext', () => ({
    useQueryEditorState: () => state,
    useQueryEditorDispatcher: () => dispatcher,
}));

vi.mock('../../../common/hotkeys', () => ({
    getShortcutDisplay: () => undefined,
    useCommandHotkey: (
        _scope: string,
        command: string,
        callback: () => Promise<unknown>,
        options?: { disabled?: boolean },
    ) => {
        hotkeys.set(command, callback);
        hotkeyDisabled.set(command, options?.disabled ?? false);
    },
}));

const selections = [
    { label: 'no selection', rows: [], expected: ['first', 'second', 'third'] },
    { label: 'one selected row', rows: [1], expected: ['second'] },
    { label: 'multiple selected rows', rows: [0, 2], expected: ['first', 'third'] },
];

afterEach(() => {
    state.deletedRows = new Set();
});

const actions = [
    {
        label: 'copy',
        Component: CopyToClipboardButton,
        allResultsAccessibleName: 'Copy all results from the current page to clipboard',
        selectedItemsAccessibleName: 'Copy selected items to clipboard',
        metricsAccessibleName: 'Copy query metrics to clipboard',
        csvSink: dispatcher.copyCSVToClipboard,
        csvPrefix: [],
        jsonSink: dispatcher.copyToClipboard,
        jsonSuffix: [],
        hotkey: 'CopyToClipboard',
    },
    {
        label: 'export',
        Component: ExportButton,
        allResultsAccessibleName: 'Export all results from the current page',
        selectedItemsAccessibleName: 'Export selected items',
        metricsAccessibleName: 'Export query metrics',
        csvSink: dispatcher.saveCSV,
        csvPrefix: ['database_container_query_result'],
        jsonSink: dispatcher.saveToFile,
        jsonSuffix: ['database_container_query_result', 'json'],
        hotkey: 'SaveToDisk',
    },
];

for (const {
    label: action,
    Component,
    allResultsAccessibleName,
    selectedItemsAccessibleName,
    metricsAccessibleName,
    csvSink,
    csvPrefix,
    jsonSink,
    jsonSuffix,
    hotkey,
} of actions) {
    describe(`${action} query results`, () => {
        beforeEach(() => {
            vi.clearAllMocks();
            hotkeys.clear();
        });

        const renderAction = () =>
            render(
                <FluentProvider theme={webLightTheme}>
                    <Component type="button" selectedTab="result__tab" />
                </FluentProvider>,
            );

        for (const { label, rows, expected } of selections) {
            it(`CSV respects ${label}`, async () => {
                state.selectedRows = rows;
                renderAction();
                const button = screen.getByRole('button');
                expect(button).toHaveAccessibleName(
                    rows.length ? selectedItemsAccessibleName : allResultsAccessibleName,
                );
                fireEvent.click(button);
                fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
                await waitFor(() =>
                    expect(csvSink).toHaveBeenCalledWith(
                        ...csvPrefix,
                        state.currentQueryResult,
                        state.partitionKey,
                        rows.length ? rows : undefined,
                    ),
                );
            });

            it(`JSON respects ${label}`, async () => {
                state.selectedRows = rows;
                renderAction();
                fireEvent.click(screen.getByRole('button'));
                fireEvent.click(screen.getByRole('menuitem', { name: 'JSON' }));
                await waitFor(() => expect(jsonSink).toHaveBeenCalledOnce());
                expect(JSON.parse(jsonSink.mock.calls[0][0] as string)).toEqual(expected.map((id) => ({ id })));
                expect(jsonSink.mock.calls[0].slice(1)).toEqual(jsonSuffix);
            });

            it(`JSON hotkey respects ${label}`, async () => {
                state.selectedRows = rows;
                renderAction();
                const callback = hotkeys.get(hotkey);
                expect(callback).toBeDefined();
                await act(async () => {
                    await callback?.();
                });
                expect(jsonSink).toHaveBeenCalledOnce();
                expect(JSON.parse(jsonSink.mock.calls[0][0] as string)).toEqual(expected.map((id) => ({ id })));
                expect(jsonSink.mock.calls[0].slice(1)).toEqual(jsonSuffix);
            });
        }

        it.each([
            { rows: [], csvSelection: [0, 2], documents: [{ id: 'first' }, { id: 'third' }] },
            { rows: [1, 2], csvSelection: [2], documents: [{ id: 'third' }] },
            { rows: [1], csvSelection: [], documents: [] },
        ])(
            'excludes deleted rows from CSV and JSON with selection $rows',
            async ({ rows, csvSelection, documents }) => {
                state.selectedRows = rows;
                state.deletedRows = new Set([1]);
                renderAction();

                fireEvent.click(screen.getByRole('button'));
                fireEvent.click(screen.getByRole('menuitem', { name: 'CSV' }));
                await waitFor(() =>
                    expect(csvSink).toHaveBeenCalledWith(
                        ...csvPrefix,
                        state.currentQueryResult,
                        state.partitionKey,
                        csvSelection,
                    ),
                );
                await act(async () => {
                    await hotkeys.get(hotkey)?.();
                });
                expect(JSON.parse(jsonSink.mock.calls[0][0] as string)).toEqual(documents);
            },
        );

        it('describes query metrics on the Stats tab', () => {
            state.selectedRows = [0, 1];
            render(
                <FluentProvider theme={webLightTheme}>
                    <Component type="button" selectedTab="stats__tab" />
                </FluentProvider>,
            );

            expect(screen.getByRole('button')).toHaveAccessibleName(metricsAccessibleName);
        });
    });
}

describe('result actions connection ownership', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        hotkeys.clear();
        hotkeyDisabled.clear();
        state.selectedRows = [0];
        state.isChangingConnection = false;
        state.isConnected = true;
    });

    for (const { Component, label, command } of [
        { Component: DeleteItemButton, label: 'Delete item', command: 'DeleteItem' },
        { Component: EditItemButton, label: 'Edit item', command: 'EditItem' },
        { Component: ViewItemButton, label: 'View item', command: 'ViewItem' },
        { Component: NewItemButton, label: 'Add new item', command: 'NewItem' },
        { Component: ReloadQueryButton, label: 'Refresh', command: 'Refresh' },
    ]) {
        it(`${label} is disabled during switching and after disconnect`, () => {
            state.isChangingConnection = true;
            const { rerender } = render(
                <FluentProvider theme={webLightTheme}>
                    <Component type="button" />
                </FluentProvider>,
            );
            expect(screen.getByRole('button')).toBeDisabled();
            expect(hotkeyDisabled.get(command)).toBe(true);
            state.isChangingConnection = false;
            state.isConnected = false;
            rerender(
                <FluentProvider theme={webLightTheme}>
                    <Component type="button" />
                </FluentProvider>,
            );
            expect(screen.getByRole('button')).toBeDisabled();
            expect(hotkeyDisabled.get(command)).toBe(true);
        });

        it(`${label} retains its visible name in the overflow menu`, () => {
            render(
                <FluentProvider theme={webLightTheme}>
                    <Component type="menuitem" />
                </FluentProvider>,
            );
            expect(screen.getByRole('menuitem')).toHaveTextContent(label);
            expect(screen.getByRole('menuitem')).toHaveAccessibleName(`${label}.`);
        });
    }

    it.each([
        { Component: DeleteItemButton, command: 'DeleteItem' },
        { Component: EditItemButton, command: 'EditItem' },
        { Component: ViewItemButton, command: 'ViewItem' },
    ])('disables $command and its hotkey when only a deleted row is selected', ({ Component, command }) => {
        state.deletedRows = new Set([0]);
        render(
            <FluentProvider theme={webLightTheme}>
                <Component type="button" />
            </FluentProvider>,
        );
        expect(screen.getByRole('button')).toBeDisabled();
        expect(hotkeyDisabled.get(command)).toBe(true);
    });

    it('deletes only live documents from a mixed selection', () => {
        state.selectedRows = [0, 1];
        state.deletedRows = new Set([0]);
        render(
            <FluentProvider theme={webLightTheme}>
                <DeleteItemButton type="button" />
            </FluentProvider>,
        );
        fireEvent.click(screen.getByRole('button'));
        expect(dispatcher.deleteDocument).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'second' }),
            'execution-A',
        );
        expect(dispatcher.deleteDocuments).not.toHaveBeenCalled();
    });

    it('sends the originating execution ID for single and bulk deletion', () => {
        const { rerender } = render(
            <FluentProvider theme={webLightTheme}>
                <DeleteItemButton type="button" />
            </FluentProvider>,
        );
        fireEvent.click(screen.getByRole('button'));
        expect(dispatcher.deleteDocument).toHaveBeenCalledWith(expect.objectContaining({ id: 'first' }), 'execution-A');
        state.selectedRows = [0, 1];
        rerender(
            <FluentProvider theme={webLightTheme}>
                <DeleteItemButton type="button" />
            </FluentProvider>,
        );
        fireEvent.click(screen.getByRole('button'));
        expect(dispatcher.deleteDocuments).toHaveBeenCalledWith(
            expect.arrayContaining([
                expect.objectContaining({ id: 'first' }),
                expect.objectContaining({ id: 'second' }),
            ]),
            'execution-A',
        );
    });

    for (const { Component, mode } of [
        { Component: EditItemButton, mode: 'edit' },
        { Component: ViewItemButton, mode: 'view' },
    ]) {
        it(`sends the originating execution ID for ${mode}`, () => {
            render(
                <FluentProvider theme={webLightTheme}>
                    <Component type="button" />
                </FluentProvider>,
            );
            fireEvent.click(screen.getByRole('button'));
            expect(dispatcher.openDocuments).toHaveBeenCalledWith(mode, expect.any(Array), 'execution-A');
        });
    }
});
