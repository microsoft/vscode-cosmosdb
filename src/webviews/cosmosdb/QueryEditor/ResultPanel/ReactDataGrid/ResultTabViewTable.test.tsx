/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { ResultTabViewTable } from './ResultTabViewTable';

const { dispatcher, state } = vi.hoisted(() => ({
    dispatcher: {
        setSelectedRows: vi.fn(),
        openDocument: vi.fn(),
    },
    state: {
        isConnected: true,
        isEditMode: true,
        currentExecutionId: 'A',
        deletedRows: new Set<number>(),
    },
}));

vi.mock('../../state/QueryEditorContext', () => ({
    useQueryEditorState: () => state,
    useQueryEditorDispatcher: () => dispatcher,
}));

const renderTable = () => {
    render(
        <FluentProvider theme={webLightTheme}>
            <ResultTabViewTable
                headers={['id']}
                dataset={[
                    { __id: '1', id: 'first', __documentId: { id: 'first' } },
                    { __id: '2', id: 'second', __documentId: { id: 'second' } },
                    { __id: '3', id: 'third' },
                ]}
            />
        </FluentProvider>,
    );

    // jsdom lacks the grid's CSS nesting selector syntax and scrollIntoView.
    const grid = screen.getByRole('grid', { name: 'Query results table' });
    const queryRoot: { querySelector: (selector: string) => Element | null } = grid;
    const querySelector = queryRoot.querySelector.bind(grid);
    vi.spyOn(grid, 'querySelector').mockImplementation((selector) => querySelector(selector.replace(/^&/, ':scope')));
    for (const cell of [...screen.getAllByRole('gridcell'), ...screen.getAllByRole('columnheader')]) {
        cell.scrollIntoView = vi.fn();
    }
};

afterEach(() => {
    state.deletedRows = new Set();
});

it('retains and labels deleted rows but blocks document double-click for them', () => {
    state.deletedRows = new Set([0]);
    renderTable();

    const deletedCell = screen.getByRole('gridcell', { name: 'Deleted: first' });
    expect(deletedCell).toHaveTextContent('Deleted: first');
    expect(deletedCell).toHaveAccessibleName('Deleted: first');
    fireEvent.doubleClick(deletedCell);
    expect(dispatcher.openDocument).not.toHaveBeenCalled();

    fireEvent.doubleClick(screen.getByRole('gridcell', { name: 'second' }));
    expect(dispatcher.openDocument).toHaveBeenCalledWith('view', { id: 'second' }, 'A');
});

describe('ResultTabViewTable column header menu accessibility', () => {
    it('keeps the closed menu button in the accessibility tree', () => {
        renderTable();

        expect(screen.getByRole('button', { name: 'Column context menu for id' })).not.toHaveAttribute('aria-hidden');
    });
});

describe('ResultTabViewTable keyboard selection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('toggles the active row with Space without native scrolling', () => {
        renderTable();
        const cell = screen.getByRole('gridcell', { name: 'first' });
        fireEvent.mouseDown(cell);
        fireEvent.click(cell);
        expect(dispatcher.setSelectedRows).toHaveBeenLastCalledWith([0]);

        expect(fireEvent.keyDown(cell, { key: ' ' })).toBe(false);
        expect(dispatcher.setSelectedRows).toHaveBeenLastCalledWith([]);

        expect(fireEvent.keyDown(cell, { key: ' ' })).toBe(false);
        expect(dispatcher.setSelectedRows).toHaveBeenLastCalledWith([0]);
    });

    it('extends and shrinks the selection with Shift+Arrow', () => {
        renderTable();
        const firstCell = screen.getByRole('gridcell', { name: 'first' });
        fireEvent.mouseDown(firstCell);
        fireEvent.click(firstCell);

        fireEvent.keyDown(firstCell, { key: 'ArrowDown', shiftKey: true });
        expect(dispatcher.setSelectedRows).toHaveBeenLastCalledWith([0, 1]);

        const secondCell = screen.getByRole('gridcell', { name: 'second' });
        expect(secondCell).toHaveFocus();
        fireEvent.keyDown(secondCell, { key: 'ArrowUp', shiftKey: true });
        expect(dispatcher.setSelectedRows).toHaveBeenLastCalledWith([0]);
        expect(firstCell).toHaveFocus();
    });

    it('selects a range from the anchor with Shift+Space without native scrolling', () => {
        renderTable();
        const firstCell = screen.getByRole('gridcell', { name: 'first' });
        fireEvent.mouseDown(firstCell);
        fireEvent.click(firstCell);

        fireEvent.keyDown(firstCell, { key: 'ArrowDown' });
        const secondCell = screen.getByRole('gridcell', { name: 'second' });
        expect(secondCell).toHaveFocus();
        expect(fireEvent.keyDown(secondCell, { key: ' ', shiftKey: true })).toBe(false);
        expect(dispatcher.setSelectedRows).toHaveBeenLastCalledWith([0, 1]);
    });

    it('ignores header keyboard events without a data row', () => {
        renderTable();
        const cell = screen.getByRole('gridcell', { name: 'first' });
        fireEvent.mouseDown(cell);
        fireEvent.click(cell);
        fireEvent.keyDown(cell, { key: 'ArrowUp' });
        dispatcher.setSelectedRows.mockClear();

        const header = screen.getByRole('columnheader');
        expect(header).toHaveFocus();
        fireEvent.keyDown(header, { key: ' ' });
        expect(dispatcher.setSelectedRows).not.toHaveBeenCalled();
    });
});
