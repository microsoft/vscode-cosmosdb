/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { fireEvent, render } from '@testing-library/react';
import { HotkeyCommandService } from './HotkeyCommandService';
import { type HotkeyMapping } from './HotkeyTypes';
import { useHotkeyScope } from './useHotkeyScope';

type Command = 'CopyToClipboard';

const hotkeys: HotkeyMapping<Command>[] = [
    { key: 'mod+c', command: 'CopyToClipboard', shortcutDisplay: { windows: 'Ctrl+C', mac: '⌘C' } },
];

const Scoped = () => {
    const ref = useHotkeyScope('resultPanel', hotkeys);
    return (
        <div ref={ref} tabIndex={-1} data-testid="panel">
            <span data-testid="text">some selectable text</span>
        </div>
    );
};

describe('useHotkeyScope copy shortcut', () => {
    afterEach(() => {
        window.getSelection()?.removeAllRanges();
    });

    it('does not claim Ctrl+C when text is selected so the native copy copies the selection', async () => {
        const handler = vi.fn();
        HotkeyCommandService.getInstance<string, Command>().registerActionHandler(
            'resultPanel',
            'CopyToClipboard',
            handler,
        );

        const { getByTestId } = render(<Scoped />);
        const panel = getByTestId('panel');
        panel.focus();

        const range = document.createRange();
        range.selectNodeContents(getByTestId('text'));
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);

        const notPrevented = fireEvent.keyDown(panel, { key: 'c', code: 'KeyC', ctrlKey: true });

        expect(notPrevented).toBe(true);
        expect(handler).not.toHaveBeenCalled();
    });

    it('still runs the copy command on Ctrl+C when nothing is selected', () => {
        const handler = vi.fn();
        HotkeyCommandService.getInstance<string, Command>().registerActionHandler(
            'resultPanel',
            'CopyToClipboard',
            handler,
        );

        const { getByTestId } = render(<Scoped />);
        const panel = getByTestId('panel');
        panel.focus();

        const notPrevented = fireEvent.keyDown(panel, { key: 'c', code: 'KeyC', ctrlKey: true });

        expect(notPrevented).toBe(false);
        expect(handler).toHaveBeenCalled();
    });
});
