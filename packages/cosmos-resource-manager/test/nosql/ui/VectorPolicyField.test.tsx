/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../../src/nosql/core/index.js';
import { type VectorEmbeddingEntry } from '../../../src/nosql/core/index.js';
import { VectorPolicyField } from '../../../src/nosql/ui/fields/VectorPolicyField.js';

const t = createTranslator();

interface HarnessProps {
    initialEntries: VectorEmbeddingEntry[];
    onChange: (entries: VectorEmbeddingEntry[]) => void;
}

const Harness = ({ initialEntries, onChange }: HarnessProps): React.ReactElement => {
    const [entries, setEntries] = React.useState(initialEntries);
    return (
        <FluentProvider theme={webLightTheme}>
            <VectorPolicyField
                entries={entries}
                t={t}
                onChange={(next) => {
                    setEntries(next);
                    onChange(next);
                }}
            />
        </FluentProvider>
    );
};

const renderField = (initialEntries: VectorEmbeddingEntry[] = []) => {
    const onChange = vi.fn<(entries: VectorEmbeddingEntry[]) => void>();
    const result = render(<Harness initialEntries={initialEntries} onChange={onChange} />);
    const lastEntries = (): VectorEmbeddingEntry[] => onChange.mock.calls[onChange.mock.calls.length - 1][0];
    const input = (id: string): HTMLInputElement => result.container.querySelector(`#${id}`) as HTMLInputElement;
    return { ...result, onChange, lastEntries, input };
};

const selectOption = (dropdownIndex: number, optionText: string): void => {
    fireEvent.click(screen.getAllByRole('combobox')[dropdownIndex]);
    fireEvent.click(screen.getByRole('option', { name: optionText }));
};

const flatEntry: VectorEmbeddingEntry = {
    path: '/vector1',
    dataType: 'float32',
    distanceFunction: 'euclidean',
    dimensions: 0,
    indexType: 'flat',
};

afterEach(cleanup);

describe('VectorPolicyField (v9)', () => {
    it('provides native, row-specific selectors independent of localized embedding titles', () => {
        render(
            <FluentProvider theme={webLightTheme}>
                <VectorPolicyField
                    entries={[flatEntry, { ...flatEntry, path: '/vector2' }]}
                    onChange={vi.fn()}
                    t={(key, values) =>
                        key === 'vectorEmbeddingPolicies.vectorEmbeddingTitle' ? 'Localized title' : t(key, values)
                    }
                />
            </FluentProvider>,
        );
        expect(screen.getByTestId('vector-policy-path-1').tagName).toBe('INPUT');
        expect(screen.getByTestId('vector-policy-path-2').tagName).toBe('INPUT');
        expect(screen.getByTestId('vector-policy-delete-1').tagName).toBe('BUTTON');
        expect(screen.getByTestId('vector-policy-delete-2').tagName).toBe('BUTTON');
        const dropdown = screen.getByTestId('vector-policy-data-type-2');
        expect(dropdown.getAttribute('role')).toBe('combobox');
        fireEvent.click(dropdown);
        expect(screen.getByTestId('vector-policy-data-type-2-option-float16')).toBe(
            screen.getByRole('option', { name: 'float16' }),
        );
    });

    it('renders an existing entry', () => {
        renderField([flatEntry]);
        expect(screen.getByText('Vector embedding 1')).toBeTruthy();
        expect(screen.getByPlaceholderText<HTMLInputElement>('/vector1').value).toBe('/vector1');
        expect(screen.getAllByRole('combobox').map((combobox) => combobox.textContent)).toEqual([
            'float32',
            'euclidean',
            'flat',
            '',
        ]);
    });

    it("adds a row with Data Explorer's defaults and shows its errors", async () => {
        const { onChange, lastEntries, input } = renderField();
        fireEvent.click(screen.getByRole('button', { name: 'Add vector embedding' }));
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(lastEntries()).toEqual([
            { path: '', dataType: 'float32', distanceFunction: 'euclidean', dimensions: 0, indexType: 'none' },
        ]);
        expect(screen.getByText('Vector embedding 1')).toBeTruthy();
        expect(input('vector-policy-path-1').value).toBe('');
        expect(input('vector-policy-dimension-1').value).toBe('0');
        expect(await screen.findByText('Path should not be empty')).toBeTruthy();
        expect(await screen.findByText('Dimension must be greater than 0 and less than or equal 4096')).toBeTruthy();
        expect(input('vector-policy-path-1').getAttribute('aria-invalid')).toBe('true');
    });

    it('changes data type and distance function', () => {
        const { lastEntries } = renderField([flatEntry]);
        selectOption(0, 'float16');
        expect(lastEntries()[0].dataType).toBe('float16');
        selectOption(1, 'cosine');
        expect(lastEntries()[0].distanceFunction).toBe('cosine');
    });

    it("auto-prefixes '/' on an empty path and the shard key", async () => {
        const { lastEntries, input } = renderField([{ ...flatEntry, path: '' }]);
        fireEvent.change(input('vector-policy-path-1'), { target: { value: 'embedding' } });
        expect(lastEntries()[0].path).toBe('/embedding');
        expect(screen.queryByText('Path should not be empty')).toBeNull();

        fireEvent.change(input('vector-policy-path-1'), { target: { value: '' } });
        expect(lastEntries()[0].path).toBe('');
        expect(await screen.findByText('Path should not be empty')).toBeTruthy();

        selectOption(2, 'diskANN');
        fireEvent.change(input('vector-policy-vectorIndexShardKey-1'), { target: { value: 'tenant' } });
        expect(lastEntries()[0].vectorIndexShardKey).toEqual(['/tenant']);
    });

    it('validates dimensions against the range and the flat index limit', async () => {
        const { lastEntries, input } = renderField([flatEntry]);
        expect(await screen.findByText('Dimension must be greater than 0 and less than or equal 4096')).toBeTruthy();

        fireEvent.change(input('vector-policy-dimension-1'), { target: { value: 'abc' } });
        expect(lastEntries()[0].dimensions).toBe(0);

        fireEvent.change(input('vector-policy-dimension-1'), { target: { value: '4096' } });
        expect(lastEntries()[0].dimensions).toBe(4096);
        expect(screen.queryByText('Dimension must be greater than 0 and less than or equal 4096')).toBeNull();
        expect(await screen.findByText('Maximum allowed dimension for flat index is 505')).toBeTruthy();

        fireEvent.change(input('vector-policy-dimension-1'), { target: { value: '505' } });
        expect(screen.queryByText('Maximum allowed dimension for flat index is 505')).toBeNull();

        fireEvent.change(input('vector-policy-dimension-1'), { target: { value: '4097' } });
        selectOption(2, 'quantizedFlat');
        expect(await screen.findByText('Dimension must be greater than 0 and less than or equal 4096')).toBeTruthy();
    });

    it('flags duplicate paths', async () => {
        const { input } = renderField([flatEntry]);
        fireEvent.click(screen.getByRole('button', { name: 'Add vector embedding' }));
        fireEvent.change(input('vector-policy-path-2'), { target: { value: '/vector1' } });
        await waitFor(() => expect(screen.getAllByText('Path is already defined')).toHaveLength(2));
    });

    it('applies index type and quantizer side effects', () => {
        const { lastEntries, input } = renderField([{ ...flatEntry, indexType: 'none' }]);
        expect(input('vector-policy-indexingSearchListSize-1').disabled).toBe(true);
        expect(input('vector-policy-quantizationByteSize-1').disabled).toBe(true);
        expect(input('vector-policy-quantizerType-1').disabled).toBe(true);
        expect(screen.getByLabelText('Quantization byte size', { selector: 'input' })).toBe(
            input('vector-policy-quantizationByteSize-1'),
        );
        selectOption(2, 'diskANN');
        expect(lastEntries()[0]).toMatchObject({
            indexType: 'diskANN',
            indexingSearchListSize: 100,
            quantizerType: 'spherical',
        });
        expect(input('vector-policy-indexingSearchListSize-1').value).toBe('100');
        expect(input('vector-policy-indexingSearchListSize-1').disabled).toBe(false);
        expect(input('vector-policy-quantizerType-1').disabled).toBe(false);
        expect(input('vector-policy-quantizerType-1').textContent).toBe('Spherical');
        expect(input('vector-policy-quantizationByteSize-1').disabled).toBe(true);

        selectOption(3, 'Product');
        expect(lastEntries()[0].quantizerType).toBe('product');
        expect(input('vector-policy-quantizationByteSize-1').disabled).toBe(false);
        fireEvent.change(input('vector-policy-quantizationByteSize-1'), { target: { value: '64' } });
        expect(lastEntries()[0].quantizationByteSize).toBe(64);

        selectOption(3, 'Spherical');
        expect(lastEntries()[0].quantizerType).toBe('spherical');
        expect(lastEntries()[0].quantizationByteSize).toBeUndefined();

        selectOption(2, 'flat');
        expect(lastEntries()[0]).toMatchObject({ indexType: 'flat' });
        expect(lastEntries()[0].indexingSearchListSize).toBeUndefined();
        expect(lastEntries()[0].quantizerType).toBeUndefined();
        expect(input('vector-policy-indexingSearchListSize-1').value).toBe('');
    });

    it('deletes a row', () => {
        const { container, lastEntries } = renderField([flatEntry, { ...flatEntry, path: '/vector2' }]);
        fireEvent.click(container.querySelector('#delete-Vector-embedding-1') as HTMLElement);
        expect(lastEntries()).toEqual([{ ...flatEntry, path: '/vector2' }]);
        expect(screen.queryByText('Vector embedding 2')).toBeNull();
        expect(screen.getByPlaceholderText<HTMLInputElement>('/vector1').value).toBe('/vector2');
    });
});
