/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultFormLayoutOptions } from '../../../playground/shared/preview.js';
import { presets, type PreviewHost } from '../../../playground/tables/fixtures.js';
import { CreateTablePreview } from '../../../playground/tables/Forms.js';
import { createMockSession } from '../../../playground/tables/mockHost.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const createCases = presets.filter((preset) => preset.workflow === 'create-table' && !preset.failReads);

/** Renders a preset in one layout, submits it and returns every mock request and the completion message. */
const outcome = async (presetId: string, layout: 'default' | 'legacy') => {
    const preset = presets.find((item) => item.id === presetId)!;
    const previewHost: PreviewHost = preset.host === 'both' ? 'explorer' : preset.host;
    const session = createMockSession({
        accountId: preset.account,
        previewHost,
        session: preset.session,
        readOfferHook: preset.readOfferHook,
        settings: { latency: 0, failWrites: preset.failWrites, keyBasedWritesBlocked: preset.keyBasedWritesBlocked },
    });
    const onComplete = vi.fn();
    const { container } = render(
        <FluentProvider theme={webLightTheme}>
            <CreateTablePreview
                host={session.host}
                previewHost={previewHost}
                preset={preset}
                onComplete={onComplete}
                options={{ ...defaultFormLayoutOptions, layout }}
            />
        </FluentProvider>,
    );
    await waitFor(() =>
        expect(container.querySelector<HTMLInputElement>('#collectionId')?.value).toBe(preset.state?.tableId ?? ''),
    );
    fireEvent.click(container.querySelector<HTMLElement>('[data-test="Panel/OkButton"]')!);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    const result = { requests: session.getSnapshot().requests, completed: onComplete.mock.calls };
    cleanup();
    return result;
};

describe('New Table default vs legacy parity (every create preset)', () => {
    it.each(createCases.map((preset) => preset.id))('case %s sends the same requests in both layouts', async (id) => {
        const legacy = await outcome(id, 'legacy');
        if (id === '1') {
            // oxlint-disable-next-line vitest/no-conditional-expect
            expect(legacy.completed).toEqual([['Created mock table t1 in TablesDB.']]);
        }
        expect(await outcome(id, 'default')).toEqual(legacy);
    });
});
