/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeCostEstimate, createTranslator } from '../../../src/nosql/core/index.js';
import {
    LegacyThroughputField,
    type LegacyThroughputFieldProps,
} from '../../../src/shared/ui/legacy/ThroughputField.js';

const t = createTranslator();

const renderField = (
    overrides: Partial<LegacyThroughputFieldProps> = {},
): ReturnType<typeof render> & {
    props: LegacyThroughputFieldProps;
} => {
    const props: LegacyThroughputFieldProps = {
        t,
        resourceLabel: 'Container',
        mode: 'manual',
        value: 400,
        isSharded: true,
        requiresCostAcknowledgement: false,
        isCostAcknowledged: false,
        showFreeTierExceedThroughputTooltip: false,
        onModeChange: vi.fn(),
        onValueChange: vi.fn(),
        onCostAcknowledgedChange: vi.fn(),
        ...overrides,
    };
    const result = render(
        <FluentProvider theme={webLightTheme}>
            <LegacyThroughputField {...props} />
        </FluentProvider>,
    );
    return { ...result, props };
};

describe('LegacyThroughputField', () => {
    afterEach(cleanup);

    it('keeps native input and info-button selectors stable when generated accessibility IDs change', () => {
        renderField();
        const input = screen.getByTestId('manual-ru-value-field');
        const generatedId = input.id;
        expect(input).toBe(screen.getByRole('spinbutton', { name: /Container Required RU\/s/ }));
        expect(screen.getByTestId('manual-ru-value-field-info').tagName).toBe('BUTTON');
        cleanup();
        renderField();
        expect(screen.getByTestId('manual-ru-value-field').id).not.toBe(generatedId);
        expect(screen.getByTestId('manual-ru-value-field-info').tagName).toBe('BUTTON');
    });

    it('renders the manual header text', () => {
        renderField();
        const header = t('throughput.manualHeader', {
            resource: 'Container',
            min: (400).toLocaleString(),
            max: t('throughput.unlimited'),
        });
        expect(screen.getByText(header)).toBeTruthy();
    });

    it("calls onModeChange('autoscale') when the Autoscale radio is clicked", () => {
        const { container, props } = renderField();
        const autoscale = container.querySelector('#Autoscale-input');
        expect(autoscale?.tagName).toBe('INPUT');
        fireEvent.click(autoscale as HTMLInputElement);
        expect(props.onModeChange).toHaveBeenCalledWith('autoscale');
        expect(container.querySelector('#Manual-input')?.tagName).toBe('INPUT');
    });

    it('parses the manual RU input value', () => {
        const { props } = renderField();
        const input = screen.getByRole('spinbutton', { name: /Container Required RU\/s/ });
        fireEvent.change(input, { target: { value: '500' } });
        expect(props.onValueChange).toHaveBeenCalledWith(500);
    });

    it('shows minimum RU and the autoscale input in autoscale mode', () => {
        const { container } = renderField({ mode: 'autoscale', value: 4000 });
        expect(screen.getByText(t('throughput.autoscaleHeader', { resource: 'Container' }))).toBeTruthy();
        expect(screen.getByText('400')).toBeTruthy();
        const input = container.querySelector<HTMLInputElement>('#autoscaleRUValueField');
        expect(input?.value).toBe('4000');
    });

    it('renders the error message', () => {
        renderField({ errorMessage: 'Too many RUs' });
        expect(screen.getByText('Too many RUs')).toBeTruthy();
    });

    it('shows the free-tier note when the manual value exceeds the free allowance', () => {
        renderField({ value: 1500, showFreeTierExceedThroughputTooltip: true });
        expect(screen.getByText(t('throughput.freeTierExceeded', { freeTierRu: 1000 }))).toBeTruthy();
    });

    it('shows the cost acknowledgement checkbox only above 100,000 RU/s', () => {
        renderField({ requiresCostAcknowledgement: true, value: 100000, costAcknowledgementText: 'I acknowledge' });
        expect(screen.queryByRole('checkbox')).toBeNull();
        cleanup();

        const { props } = renderField({
            requiresCostAcknowledgement: true,
            value: 100001,
            costAcknowledgementText: 'I acknowledge',
        });
        fireEvent.click(screen.getByRole('checkbox', { name: 'I acknowledge' }));
        expect(props.onCostAcknowledgedChange).toHaveBeenCalledWith(true);
    });

    it('renders the cost estimate text', () => {
        const costEstimate = computeCostEstimate({
            serverId: undefined,
            requestUnits: 400,
            numberOfRegions: 1,
            multimasterEnabled: false,
            isAutoscale: false,
        });
        const { container } = renderField({ costEstimate });
        const text = container.textContent ?? '';
        expect(text).toContain(`${t('throughput.estimatedCost')} (${costEstimate.currency})`);
        expect(text).toContain(`${costEstimate.currencySign}${costEstimate.hourly} ${t('throughput.hourly')}`);
        expect(text).toContain(`1 ${t('throughput.region')}, 400RU/s`);
    });
});
