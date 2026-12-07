/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { expect, test } from '../fixtures/vscode';
import { closeAllEditorTabs, getWebviewByPredicate, maximizeWindow, runCommand } from '../fixtures/webviewHelpers';

test('Selected workload radios keep their color on hover and show focus only on the card', async ({ vscodeApp }) => {
    const vscodeWindow = await vscodeApp.firstWindow();
    await maximizeWindow(vscodeApp);
    await runCommand(vscodeWindow, 'Cosmos DB: [E2E Test] Open Data Modeler');
    const webview = await getWebviewByPredicate(
        vscodeWindow,
        async (frame) => (await frame.getByRole('radiogroup', { name: 'Workload scenarios' }).count()) > 0,
    );
    try {
        const radio = webview.getByRole('radio', { name: 'Inventory & Supply Chain' });
        const card = radio.locator('..');
        const readAppearance = () =>
            radio.evaluate((element) => {
                const style = getComputedStyle(element);
                const dot = getComputedStyle(element, '::before');

                return {
                    hovered: element.matches(':hover'),
                    indicator: {
                        background: style.backgroundColor,
                        border: style.borderTopColor,
                        dotColor: dot.backgroundColor,
                        dotOpacity: dot.opacity,
                    },
                };
            });

        await card.getByText('Inventory & Supply Chain', { exact: true }).click();
        await expect(radio).toBeChecked();
        await expect(radio).toHaveAccessibleName('Inventory & Supply Chain');
        await expect(card).toHaveCSS('outline-style', 'none');
        await expect(card).not.toHaveCSS('box-shadow', 'none');
        await radio.press('Tab');
        const start = webview.getByRole('button', { name: 'Start', exact: true });
        await expect(start).toBeFocused();
        await start.press('Shift+Tab');
        await expect(radio).toBeFocused();
        await expect(card).toHaveCSS('outline-style', 'solid');
        await expect(card).toHaveCSS('outline-width', '2px');
        await expect.soft(radio).toHaveCSS('outline-style', 'none');

        // A screenshot of the round radio includes the card background in its corners, which can change on hover.
        await start.hover();
        const selected = await readAppearance();
        expect(selected.hovered).toBe(false);
        expect(selected.indicator.dotOpacity).toBe('1');
        expect(selected.indicator.dotColor).not.toBe(selected.indicator.background);
        await radio.hover();
        await expect(radio).toBeFocused();
        expect(await readAppearance(), 'The selected radio should not change color on hover').toEqual({
            hovered: true,
            indicator: selected.indicator,
        });
        await radio.press('ArrowLeft');
        await expect(radio).not.toBeChecked();
        await expect(card).toHaveCSS('outline-style', 'none');
        expect((await readAppearance()).indicator.dotOpacity).toBe('0');

        await vscodeWindow.emulateMedia({ forcedColors: 'active' });
        await radio.click();
        await expect(radio).toBeChecked();
        const highContrastSelected = (await readAppearance()).indicator;
        expect(highContrastSelected.dotOpacity).toBe('1');
        expect(highContrastSelected.dotColor).not.toBe(highContrastSelected.background);
        await radio.press('ArrowLeft');
        await expect(radio).not.toBeChecked();
        expect((await readAppearance()).indicator.dotOpacity).toBe('0');
    } finally {
        await vscodeWindow.emulateMedia({ forcedColors: null });
        await closeAllEditorTabs(vscodeWindow);
    }
});

test('Workload and Scale cards use native radio keyboard navigation, including filtered scenarios', async ({
    vscodeApp,
}) => {
    const vscodeWindow = await vscodeApp.firstWindow();
    await maximizeWindow(vscodeApp);
    await runCommand(vscodeWindow, 'Cosmos DB: [E2E Test] Open Data Modeler');
    const webview = await getWebviewByPredicate(
        vscodeWindow,
        async (frame) => (await frame.getByRole('radiogroup', { name: 'Workload scenarios' }).count()) > 0,
    );
    try {
        const filter = webview.getByRole('textbox', { name: 'Filter scenarios…' });
        const traits = webview.getByRole('toolbar', { name: 'Filter by workload trait' });
        const firstTrait = traits.getByRole('button').first();
        const clear = webview.getByRole('button', { name: 'Clear all', exact: true });
        const scenarios = webview.getByRole('radiogroup', { name: 'Workload scenarios' });
        const chat = scenarios.getByRole('radio', { name: 'Chat & Sessions' });
        const orders = scenarios.getByRole('radio', { name: 'Orders & Transactions' });
        const custom = scenarios.getByRole('radio', { name: 'None of these fit' });
        await filter.focus();
        await filter.press('Tab');
        await expect(firstTrait).toBeFocused();
        const focusRing = await firstTrait.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            const ring = getComputedStyle(element, '::after');
            return {
                buttonWidth: bounds.width,
                buttonHeight: bounds.height,
                ringWidth: parseFloat(ring.width),
                ringHeight: parseFloat(ring.height),
                borderStyle: ring.borderTopStyle,
            };
        });
        expect(focusRing.borderStyle).toBe('solid');
        expect(focusRing.ringWidth).toBeLessThanOrEqual(focusRing.buttonWidth + 4);
        expect(focusRing.ringHeight).toBeLessThanOrEqual(focusRing.buttonHeight + 4);
        await expect(clear).toBeHidden();
        await firstTrait.press('ArrowRight');
        const secondTrait = traits.getByRole('button').nth(1);
        await expect(secondTrait).toBeFocused();
        await secondTrait.press('Home');
        await expect(firstTrait).toBeFocused();
        await firstTrait.press('Tab');
        await expect(chat).toBeFocused();
        await expect(chat).toHaveAttribute('type', 'radio');
        await chat.press('Space');
        await expect(chat).toBeChecked();
        await chat.press('ArrowRight');
        await expect(orders).toBeFocused();
        await expect(orders).toBeChecked();
        await orders.press('ArrowLeft');
        await chat.press('ArrowLeft');
        await expect(custom).toBeFocused();
        await expect(custom).toBeChecked();
        await custom.press('ArrowRight');
        await expect(chat).toBeFocused();
        await expect(chat).toBeChecked();
        await expect(chat).toHaveAccessibleName('Chat & Sessions');
        await expect(chat.locator('..').getByText('Chat & Sessions', { exact: true })).toBeVisible();
        await expect(chat.locator('..')).toHaveCSS('outline-style', 'solid');
        await expect(chat.locator('..')).toHaveCSS('outline-width', '2px');
        await chat.press('Tab');
        await expect(webview.getByRole('button', { name: 'Start', exact: true })).toBeFocused();
        await webview.getByRole('button', { name: 'Start', exact: true }).press('Shift+Tab');
        await expect(chat).toBeFocused();

        await filter.fill('transactions');
        // Orders & Transactions, Financial Ledger, and the custom workload, which stays visible under any filter.
        await expect(scenarios.getByRole('radio')).toHaveCount(3);
        await expect(custom).toBeVisible();
        await filter.press('Tab');
        await expect(firstTrait).toBeFocused();
        await firstTrait.press('Tab');
        await expect(clear).toBeFocused();
        await expect(clear).toHaveText('Clear all');
        await expect(clear).toHaveAccessibleName('Clear all');
        await expect(clear).toHaveAccessibleDescription('Clear the search text and selected filters');
        await clear.press('Tab');
        await expect(orders).toBeFocused();
        await expect(orders).not.toBeChecked();
        const ledger = scenarios.getByRole('radio', { name: 'Financial Ledger' });
        await orders.press('ArrowDown');
        await expect(ledger).toBeFocused();
        await expect(ledger).toBeChecked();
        await filter.fill('no matching workload');
        await expect(scenarios.getByRole('radio')).toHaveCount(1);
        await expect(custom).toBeVisible();
        await expect(custom).not.toBeChecked();
        await filter.press('Tab');
        await expect(firstTrait).toBeFocused();
        await firstTrait.press('Tab');
        await expect(clear).toBeFocused();
        await clear.press('Tab');
        await expect(custom).toBeFocused();
        await custom.press('Tab');
        await expect(webview.getByRole('button', { name: 'Start', exact: true })).toBeFocused();
        await webview.getByRole('button', { name: 'Start', exact: true }).press('Shift+Tab');
        await expect(custom).toBeFocused();
        await custom.press('Shift+Tab');
        await expect(clear).toBeFocused();
        await clear.press('Enter');
        await expect(filter).toBeFocused();
        await expect(filter).toHaveValue('');
        // Focus lands on the search box, whose description carries the restored result count.
        await expect(filter).toHaveAccessibleDescription(
            /^\d+ matching predefined scenarios Scenarios filter as you type\.$/,
        );
        await expect(clear).toBeHidden();
        await filter.press('Tab');
        await expect(firstTrait).toBeFocused();
        await firstTrait.press('Tab');
        await expect(ledger).toBeFocused();
        await expect(ledger).toBeChecked();

        await orders.locator('..').getByText('Orders & Transactions', { exact: true }).click();
        await expect(orders).toBeChecked();
        await webview.getByRole('button', { name: 'Start', exact: true }).click();
        await webview.getByRole('tab', { name: 'Scale', exact: true }).click();
        const items = webview.getByRole('radiogroup', { name: 'Items per partition key value' });
        const medium = items.getByRole('radio', { name: '1K – 100K items' });
        const high = items.getByRole('radio', { name: '100K – 1M items' });
        await medium.focus();
        await medium.press('ArrowRight');
        await expect(high).toBeFocused();
        await expect(high).toBeChecked();
        await expect(high.locator('..')).toHaveCSS('outline-style', 'solid');
        await high.press('Tab');
        const writes = webview.getByRole('radiogroup', { name: 'Write distribution' });
        const even = writes.getByRole('radio', { name: 'Even', exact: true });
        await expect(even).toBeFocused();
        await even.press('ArrowUp');
        const time = writes.getByRole('radio', { name: 'Time-correlated' });
        await expect(time).toBeFocused();
        await expect(time).toBeChecked();
        await time.press('Tab');
        const growth = webview.getByRole('radiogroup', { name: 'Data growth per PK value' });
        const slow = growth.getByRole('radio', { name: 'Grows slowly' });
        await expect(slow).toBeFocused();
        await slow.press('ArrowDown');
        const rapid = growth.getByRole('radio', { name: /^Grows rapidly/ });
        await expect(rapid).toBeFocused();
        await expect(rapid).toBeChecked();
        await rapid.press('Tab');
        const next = webview.getByRole('button', { name: 'Next', exact: true });
        await expect(next).toBeFocused();
        await next.press('Shift+Tab');
        await expect(rapid).toBeFocused();
        await rapid.press('Shift+Tab');
        await expect(time).toBeFocused();
        await time.press('Shift+Tab');
        await expect(high).toBeFocused();
        await expect(high).toBeChecked();
    } finally {
        await closeAllEditorTabs(vscodeWindow);
    }
});
