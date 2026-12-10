/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator, fullTextLanguages } from '../../../src/nosql/core/index.js';
import {
    type FullTextAnalysisSpec,
    type FullTextLanguageLabel,
    type FullTextPolicy,
} from '../../../src/nosql/core/index.js';
import { FullTextPolicyField } from '../../../src/nosql/ui/fields/FullTextPolicyField.js';
import { StopwordSettings } from '../../../src/nosql/ui/fields/StopwordSettings.js';

const t = createTranslator();
const allLanguages: Array<{ value: string; label: FullTextLanguageLabel }> = fullTextLanguages.map(
    ({ value, label }) => ({ value, label }),
);
const englishOnly: Array<{ value: string; label: FullTextLanguageLabel }> = [{ value: 'en-US', label: 'english' }];

type Changed = ReturnType<typeof vi.fn<(policy: FullTextPolicy, isValid: boolean) => void>>;

const last = (changed: Changed): [FullTextPolicy, boolean] => changed.mock.calls[changed.mock.calls.length - 1];

const renderField = (
    policy: FullTextPolicy,
    languageOptions = allLanguages,
): { changed: Changed; container: HTMLElement } => {
    const changed: Changed = vi.fn();
    const { container } = render(
        <FluentProvider theme={webLightTheme}>
            <FullTextPolicyField policy={policy} onChange={changed} t={t} languageOptions={languageOptions} />
        </FluentProvider>,
    );
    return { changed, container };
};

const pathInput = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: /^Path/ });

const standardPolicy: FullTextPolicy = {
    defaultLanguage: 'en-US',
    package: 'standard',
    defaultSpec: {
        language: 'en-US',
        stopWordListKind: 'basic',
        addStopWords: ['cosmos'],
        tokenizer: 'word',
        filters: ['lowercase', 'stop'],
        futureField: { preserved: true },
    },
    fullTextPaths: [{ path: '/text' }],
};

afterEach(cleanup);

describe('FullTextPolicyField (Fluent v9)', () => {
    it('keeps path selectors stable across remounts and distinguishes native controls in repeated rows', () => {
        const policy: FullTextPolicy = {
            defaultLanguage: 'en-US',
            fullTextPaths: [
                { path: '/a', language: 'en-US' },
                { path: '/b', language: 'en-US' },
            ],
        };
        renderField(policy);
        const generatedId = screen.getByTestId('full-text-path-1').id;
        expect(screen.getByTestId('full-text-path-1').tagName).toBe('INPUT');
        expect(screen.getByTestId('full-text-path-2').tagName).toBe('INPUT');
        expect(screen.getByTestId('full-text-path-toggle-2').tagName).toBe('BUTTON');
        expect(screen.getByTestId('full-text-default-language').getAttribute('role')).toBe('combobox');
        expect(screen.getByTestId('full-text-path-language-2').getAttribute('role')).toBe('combobox');
        cleanup();
        renderField(policy);
        expect(screen.getByTestId('full-text-path-1').id).not.toBe(generatedId);
    });

    it('reports the initial policy as valid on mount', () => {
        const policy: FullTextPolicy = { defaultLanguage: 'en-US', fullTextPaths: [] };
        const { changed } = renderField(policy);
        expect(changed).toHaveBeenLastCalledWith(policy, true);
        expect(screen.getByText('Full-text paths (0)')).toBeTruthy();
        expect(screen.getByTestId('full-text-empty-paths').textContent).toBe(
            'Add a path to choose which document fields use full-text search.',
        );
    });

    it('adds a path, focuses it, reports it invalid until filled in, and prefixes a slash', async () => {
        const { changed, container } = renderField({ defaultLanguage: 'en-US', fullTextPaths: [] });
        const add = container.querySelector<HTMLButtonElement>('#add-full-text-policy');
        expect(add).toBe(screen.getByRole('button', { name: 'Add full text path' }));
        fireEvent.click(add as HTMLButtonElement);
        expect(last(changed)).toEqual([
            { defaultLanguage: 'en-US', fullTextPaths: [{ path: '', language: 'en-US' }] },
            false,
        ]);
        expect(await screen.findByText('Full text path should not be empty')).toBeTruthy();
        expect(screen.getByText(/Needs attention/)).toBeTruthy();
        const path = pathInput();
        expect(document.activeElement).toBe(path);
        expect(path.getAttribute('placeholder')).toBe('/fullTextPath1');
        expect(path.getAttribute('aria-invalid')).toBe('true');
        fireEvent.change(path, { target: { value: 'added' } });
        expect(last(changed)).toEqual([
            { defaultLanguage: 'en-US', fullTextPaths: [{ path: '/added', language: 'en-US' }] },
            true,
        ]);
        expect(screen.getByText('Full-text paths (1)')).toBeTruthy();
        expect(screen.queryByText('Full text path should not be empty')).toBeNull();
    });

    it('reports duplicate paths invalid and deleting a path restores validity and focuses the add button', async () => {
        const { changed } = renderField({
            defaultLanguage: 'en-US',
            fullTextPaths: [
                { path: '/a', language: 'en-US' },
                { path: '/a', language: 'en-US' },
            ],
        });
        expect(last(changed)[1]).toBe(false);
        await waitFor(() => expect(screen.getAllByText('Full text path is already defined')).toHaveLength(2));
        fireEvent.click(screen.getByRole('button', { name: 'Delete full text path 2' }));
        expect(last(changed)).toEqual([
            { defaultLanguage: 'en-US', fullTextPaths: [{ path: '/a', language: 'en-US' }] },
            true,
        ]);
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add full text path' }));
    });

    it('changes the default language', async () => {
        const { changed } = renderField({ defaultLanguage: 'en-US', fullTextPaths: [] });
        const dropdown = screen.getByRole('combobox', { name: /^Default language/ });
        expect(dropdown.textContent).toContain('English (US)');
        await act(async () => {
            fireEvent.click(dropdown);
        });
        fireEvent.click(await screen.findByRole('option', { name: 'French' }));
        expect(last(changed)).toEqual([{ defaultLanguage: 'fr-FR', fullTextPaths: [] }, true]);
        expect(dropdown.textContent).toContain('French');
    });

    it('changes a path language', async () => {
        const { changed } = renderField({
            defaultLanguage: 'en-US',
            fullTextPaths: [{ path: '/x', language: 'en-US' }],
        });
        await act(async () => {
            fireEvent.click(screen.getByRole('combobox', { name: /^Language/ }));
        });
        fireEvent.click(await screen.findByRole('option', { name: 'German' }));
        expect(last(changed)).toEqual([
            { defaultLanguage: 'en-US', fullTextPaths: [{ path: '/x', language: 'de-DE' }] },
            true,
        ]);
    });

    it('opts into standard customization, blocks invalid stopwords, and restores the legacy shape when unchecked', () => {
        const legacy: FullTextPolicy = {
            defaultLanguage: 'en-US',
            fullTextPaths: [{ path: '/text', language: 'en-US' }],
        };
        const { changed } = renderField(legacy);
        expect(screen.queryByRole('group', { name: 'Default stopwords' })).toBeNull();
        const toggle = screen.getByRole('checkbox', { name: 'Customize stopwords with standard analysis' });
        fireEvent.click(toggle);
        expect(last(changed)).toEqual([
            {
                defaultLanguage: 'en-US',
                package: 'standard',
                defaultSpec: {
                    language: 'en-US',
                    stopWordListKind: 'basic',
                    tokenizer: 'word',
                    filters: ['lowercase', 'stop'],
                },
                fullTextPaths: [{ path: '/text' }],
            },
            true,
        ]);
        const defaults = within(screen.getByRole('group', { name: 'Default stopwords' }));
        const words = defaults.getByRole('textbox', { name: 'Additional stopwords' });
        fireEvent.change(words, { target: { value: 'two words' } });
        expect(last(changed)[1]).toBe(false);
        expect(words.getAttribute('aria-invalid')).toBe('true');
        fireEvent.change(words, { target: { value: 'Cosmos\ncosmos' } });
        expect(last(changed)[0].defaultSpec?.addStopWords).toEqual(['Cosmos', 'cosmos']);
        expect(last(changed)[1]).toBe(true);
        fireEvent.click(toggle);
        expect(last(changed)).toEqual([legacy, true]);
    });

    it('adds new paths as inherited under standard analysis and toggles path overrides', () => {
        const { changed } = renderField({ defaultLanguage: 'en-US', fullTextPaths: [] });
        fireEvent.click(screen.getByRole('checkbox', { name: 'Customize stopwords with standard analysis' }));
        fireEvent.click(screen.getByRole('button', { name: 'Add full text path' }));
        fireEvent.change(pathInput(), { target: { value: '/text' } });
        expect(last(changed)[0].fullTextPaths).toEqual([{ path: '/text' }]);
        const inherit = screen.getByRole('checkbox', { name: "Inherit the container's language and stopwords" });
        expect((inherit as HTMLInputElement).checked).toBe(true);
        expect(screen.getByText('Uses English (US) and all default analysis settings, including stopwords.').id).toBe(
            inherit.getAttribute('aria-describedby'),
        );
        expect(screen.queryByRole('combobox', { name: /^Language/ })).toBeNull();
        fireEvent.click(inherit);
        expect(last(changed)[0].fullTextPaths).toEqual([{ path: '/text', language: 'en-US' }]);
        expect(screen.getByRole('group', { name: 'Stopwords for /text' })).toBeTruthy();
        expect(screen.getByRole('combobox', { name: /^Language/ })).toBeTruthy();
    });

    it('does not offer stopword customization without preview languages', () => {
        const { changed } = renderField({ defaultLanguage: 'en-US', fullTextPaths: [] }, englishOnly);
        expect(screen.queryByRole('checkbox', { name: 'Customize stopwords with standard analysis' })).toBeNull();
        expect(screen.queryByRole('status')).toBeNull();
        expect(last(changed)[1]).toBe(true);
    });

    it('preserves a customized policy read-only when customization is unavailable', () => {
        const { changed } = renderField(standardPolicy, englishOnly);
        expect(screen.getByRole('status').textContent).toContain('customization is not enabled for this connection');
        expect(screen.queryByRole('group', { name: 'Default stopwords' })).toBeNull();
        expect(pathInput().disabled).toBe(true);
        expect(screen.getByText('Read-only - Inherits defaults')).toBeTruthy();
        expect(changed).toHaveBeenLastCalledWith(standardPolicy, true);
    });

    it('treats unsupported or future policies as read-only and valid', () => {
        const future: FullTextPolicy = { ...standardPolicy, package: 'future', fullTextPaths: [{ path: '' }] };
        const { changed } = renderField(future);
        expect(screen.getByRole('status').textContent).toContain('settings this editor cannot safely change');
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add full text path' }).disabled).toBe(true);
        expect(screen.getByRole<HTMLButtonElement>('combobox', { name: /^Default language/ }).disabled).toBe(true);
        expect(screen.queryByRole('button', { name: 'Delete full text path 1' })).toBeNull();
        expect(screen.queryByText(/Needs attention/)).toBeNull();
        expect(changed).toHaveBeenLastCalledWith(future, true);
    });

    it('keeps an unknown preset read-only and lossless', () => {
        const future: FullTextPolicy = {
            ...standardPolicy,
            defaultSpec: { ...standardPolicy.defaultSpec, stopWordListKind: 'future' },
        };
        const { changed } = renderField(future);
        expect(screen.getByText(/settings this editor cannot safely change/)).toBeTruthy();
        expect(changed).toHaveBeenLastCalledWith(future, true);
    });

    it('blocks an editable invalid preset until the user corrects it', async () => {
        const { changed } = renderField({
            ...standardPolicy,
            defaultSpec: { ...standardPolicy.defaultSpec, stopWordListKind: 'extended' },
        });
        expect(last(changed)[1]).toBe(false);
        const defaults = within(screen.getByRole('group', { name: 'Default stopwords' }));
        expect(defaults.getByRole('alert').textContent).toBe(
            'This stopword list is not supported for the selected language and analysis package.',
        );
        await act(async () => {
            fireEvent.click(defaults.getByRole('combobox', { name: 'Stopword list' }));
        });
        fireEvent.click(screen.getByRole('option', { name: 'Basic' }));
        expect(last(changed)[1]).toBe(true);
    });

    it('re-syncs when the host supplies a new policy', () => {
        const changed: Changed = vi.fn();
        const props = { onChange: changed, t, languageOptions: allLanguages };
        const { rerender } = render(
            <FluentProvider theme={webLightTheme}>
                <FullTextPolicyField {...props} policy={{ defaultLanguage: 'en-US', fullTextPaths: [] }} />
            </FluentProvider>,
        );
        const next: FullTextPolicy = { defaultLanguage: 'en-US', fullTextPaths: [{ path: '/x', language: 'en-US' }] };
        rerender(
            <FluentProvider theme={webLightTheme}>
                <FullTextPolicyField {...props} policy={next} />
            </FluentProvider>,
        );
        expect(pathInput().value).toBe('/x');
        expect(changed).toHaveBeenLastCalledWith(next, true);
    });
});

describe('StopwordSettings', () => {
    const spec: FullTextAnalysisSpec = {
        language: 'en-US',
        stopWordListKind: 'basic',
        tokenizer: 'word',
        filters: ['lowercase', 'stop'],
        addStopWords: ['cosmos'],
        removeStopWords: ['the'],
    };
    const baseProps = { label: 'Default stopwords', language: 'en-US', packageName: 'standard', t };

    it.each<[string[], string[], boolean, boolean]>([
        [['invalid phrase'], ['the'], true, false],
        [['cosmos'], ['invalid phrase'], false, true],
        [['bad!'], ['bad?'], true, true],
        [['cosmos'], ['the'], false, false],
    ])(
        'associates validation with the exact word list: %j / %j',
        (addStopWords, removeStopWords, addBad, removeBad) => {
            render(
                <StopwordSettings
                    {...baseProps}
                    spec={{ ...spec, addStopWords, removeStopWords }}
                    disabled={false}
                    onChange={vi.fn()}
                />,
            );
            const added = screen.getByRole('textbox', { name: 'Additional stopwords' });
            const removed = screen.getByRole('textbox', { name: 'Words to keep' });
            expect(added.getAttribute('aria-invalid') === 'true').toBe(addBad);
            expect(removed.getAttribute('aria-invalid') === 'true').toBe(removeBad);
            expect(screen.queryAllByRole('alert')).toHaveLength(Number(addBad) + Number(removeBad));
        },
    );

    it('disables word lists until a preset is selected and explains why', () => {
        const onChange = vi.fn();
        const { rerender } = render(
            <StopwordSettings
                {...baseProps}
                spec={{ language: 'en-US', tokenizer: 'word', filters: ['lowercase', 'stop'] }}
                disabled={false}
                onChange={onChange}
            />,
        );
        expect(screen.getByText('Select a stopword list to customize the words below.')).toBeTruthy();
        expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Additional stopwords' }).disabled).toBe(true);
        rerender(<StopwordSettings {...baseProps} spec={spec} disabled={false} onChange={onChange} />);
        expect(screen.queryByText('Select a stopword list to customize the words below.')).toBeNull();
        expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Additional stopwords' }).disabled).toBe(false);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('toggles the stop filter and splits words on newlines', () => {
        const onChange = vi.fn();
        render(<StopwordSettings {...baseProps} spec={spec} disabled={false} onChange={onChange} />);
        fireEvent.change(screen.getByRole('textbox', { name: 'Words to keep' }), { target: { value: 'a\r\nb' } });
        expect(onChange).toHaveBeenLastCalledWith({ ...spec, removeStopWords: ['a', 'b'] });
        fireEvent.click(screen.getByRole('checkbox', { name: 'Enable stopword filtering' }));
        expect(onChange).toHaveBeenLastCalledWith({ ...spec, filters: ['lowercase'] });
    });

    it('hides editing hints and errors when disabled', () => {
        render(
            <StopwordSettings
                {...baseProps}
                spec={{ ...spec, addStopWords: ['invalid phrase'] }}
                disabled
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Additional stopwords' }).disabled).toBe(true);
        expect(screen.queryByRole('alert')).toBeNull();
        expect(
            screen.queryByText(
                'Enter one word per line. Words cannot contain whitespace, punctuation, or control characters.',
            ),
        ).toBeNull();
    });
});
