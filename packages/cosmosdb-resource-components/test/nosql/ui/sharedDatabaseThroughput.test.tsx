/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CreateDatabaseForm,
    createTranslator,
    type CreateDatabaseController,
    type SharedDatabaseThroughputOptions,
    type ThroughputSetting,
} from '../../../src/nosql/index.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const makeController = (overrides: Partial<CreateDatabaseController> = {}): CreateDatabaseController => ({
    status: 'ready',
    reload: vi.fn(),
    t: createTranslator(),
    state: { databaseId: 'new-db' },
    errors: { isValid: true },
    setDatabaseId: vi.fn(),
    submitAttempted: false,
    isExecuting: false,
    submit: vi.fn(async () => undefined),
    ...overrides,
});

const Form = ({
    controller = makeController(),
    config,
}: {
    controller?: CreateDatabaseController;
    config?: SharedDatabaseThroughputOptions;
}): React.ReactElement => (
    <FluentProvider theme={webLightTheme}>
        <CreateDatabaseForm controller={controller} sharedThroughput={config} />
    </FluentProvider>
);

describe('NoSQL CreateDatabaseForm controlled shared throughput', () => {
    it('preserves ID-only submission, the package banner and footer when omitted', () => {
        const controller = makeController();
        const { container } = render(<Form controller={controller} />);
        expect(container.querySelectorAll('form')).toHaveLength(1);
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.queryByRole('spinbutton')).toBeNull();
        expect(screen.getByText('@azure/cosmosdb-resource-components')).toBeTruthy();
        fireEvent.change(screen.getByRole('textbox', { name: /Database name/ }), { target: { value: 'next-db' } });
        expect(controller.setDatabaseId).toHaveBeenCalledWith('next-db');
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        expect(controller.submit).toHaveBeenCalledOnce();
    });

    it('opts into no shared throughput, then emits manual defaults and can disable sharing', () => {
        const onChange = vi.fn();
        const config: SharedDatabaseThroughputOptions = { value: undefined, onChange };
        const { rerender } = render(<Form config={config} />);
        expect(screen.getByTestId('create-database-form').tagName).toBe('FORM');
        expect(screen.getByTestId('provision-shared-throughput')).toBe(screen.getByRole('checkbox'));
        expect(screen.queryByRole('spinbutton')).toBeNull();
        fireEvent.click(screen.getByRole('checkbox', { name: 'Share throughput across containers' }));
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'manual', throughput: 400 });
        expect(screen.queryByRole('spinbutton')).toBeNull();

        rerender(<Form config={{ ...config, value: { mode: 'manual', throughput: 600 } }} />);
        const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Required RU/s' });
        expect(screen.getByTestId('shared-throughput-value')).toBe(input);
        expect(screen.getByTestId('shared-throughput-manual')).toBe(screen.getByRole('radio', { name: 'Manual' }));
        expect(input.value).toBe('600');
        fireEvent.change(input, { target: { value: '900' } });
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'manual', throughput: 900 });
        fireEvent.click(screen.getByRole('checkbox'));
        expect(onChange).toHaveBeenLastCalledWith(undefined);
    });

    it('emits autoscale max RU/s and manual changes without submitting', () => {
        const onChange = vi.fn();
        const controller = makeController();
        const { rerender } = render(
            <Form controller={controller} config={{ value: { mode: 'manual', throughput: 400 }, onChange }} />,
        );
        fireEvent.click(screen.getByRole('radio', { name: 'Autoscale' }));
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'autoscale', maxThroughput: 1000 });
        rerender(
            <Form controller={controller} config={{ value: { mode: 'autoscale', maxThroughput: 5000 }, onChange }} />,
        );
        const input = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Maximum RU/s' });
        expect(input.value).toBe('5000');
        fireEvent.change(input, { target: { value: '8000' } });
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'autoscale', maxThroughput: 8000 });
        fireEvent.change(input, { target: { value: '' } });
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'autoscale', maxThroughput: Number.NaN });
        fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'manual', throughput: 400 });
        expect(controller.submit).not.toHaveBeenCalled();
    });

    it('honors host bounds, localized checkbox copy and accessible validation errors', () => {
        const onChange = vi.fn();
        render(
            <Form
                config={{
                    value: { mode: 'manual', throughput: 500 },
                    onChange,
                    minRu: 800,
                    maxRu: 2000,
                    label: 'Localized shared throughput',
                    errorMessage: 'Host floor is 800 RU/s',
                }}
            />,
        );
        expect(screen.getByRole('checkbox', { name: 'Localized shared throughput' })).toBeTruthy();
        const input = screen.getByRole('spinbutton', { name: 'Required RU/s' });
        expect(input.getAttribute('min')).toBe('800');
        expect(input.getAttribute('max')).toBe('2000');
        expect(input.getAttribute('aria-invalid')).toBe('true');
        const error = screen.getByText('Host floor is 800 RU/s');
        expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
        fireEvent.click(screen.getByRole('radio', { name: 'Autoscale' }));
        expect(onChange).toHaveBeenLastCalledWith({ mode: 'autoscale', maxThroughput: 800 });
    });

    it('disables unavailable autoscale without rewriting a host-controlled autoscale value', () => {
        const onChange = vi.fn();
        render(
            <Form
                config={{ value: { mode: 'autoscale', maxThroughput: 5000 }, onChange, autoscaleAvailable: false }}
            />,
        );
        expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Autoscale' }).disabled).toBe(true);
        expect(screen.getByRole<HTMLInputElement>('spinbutton').value).toBe('5000');
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
        expect(onChange).toHaveBeenCalledWith({ mode: 'manual', throughput: 400 });
    });

    it.each(['host', 'executing'] as const)('disables every throughput control while %s-disabled', (reason) => {
        const onChange = vi.fn();
        render(
            <Form
                controller={makeController({ isExecuting: reason === 'executing' })}
                config={{ value: { mode: 'manual', throughput: 400 }, onChange, disabled: reason === 'host' }}
            />,
        );
        for (const role of ['checkbox', 'radio', 'spinbutton']) {
            for (const control of screen.getAllByRole(role)) {
                expect((control as HTMLInputElement).disabled).toBe(true);
            }
        }
        expect(onChange).not.toHaveBeenCalled();
    });

    it('shows host gate errors even with sharing unchecked and hides controls until ready', () => {
        const config: SharedDatabaseThroughputOptions = {
            value: undefined,
            onChange: vi.fn<(value: ThroughputSetting | undefined) => void>(),
            errorMessage: 'Throughput discovery unavailable',
        };
        const { rerender } = render(<Form config={config} />);
        expect(screen.getByText('Throughput discovery unavailable')).toBeTruthy();
        rerender(<Form controller={makeController({ status: 'loading' })} config={config} />);
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.getByText('@azure/cosmosdb-resource-components')).toBeTruthy();
    });
});
