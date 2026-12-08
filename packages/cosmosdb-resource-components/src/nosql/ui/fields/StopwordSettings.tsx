/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { Checkbox, Dropdown, Field, makeStyles, Option, Textarea, tokens, useId } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type StopwordSettingsSlot, type StopwordSettingsStyles } from '../../../shared/ui/styles/types.js';
import { getStopwordPresets, getStopwordValidationError } from '../../core/index.js';
import { type FullTextAnalysisSpec, type Translate } from '../../core/index.js';

// Ported from Data Explorer `Explorer/Controls/FullTextSeach/StopwordSettings.tsx`.

export interface StopwordSettingsProps {
    label: string;
    description?: string;
    language: string;
    packageName: string | undefined;
    spec: FullTextAnalysisSpec;
    inheritedFilters?: string[];
    disabled: boolean;
    onChange: (spec: FullTextAnalysisSpec) => void;
    t: Translate;
    styles?: StopwordSettingsStyles;
}

const useStyles = makeStyles<StopwordSettingsSlot>({
    root: {
        minWidth: 0,
        paddingTop: tokens.spacingVerticalS,
        display: 'grid',
        rowGap: tokens.spacingVerticalM,
    },
    heading: {
        fontWeight: tokens.fontWeightSemibold,
        fontSize: tokens.fontSizeBase300,
        lineHeight: tokens.lineHeightBase300,
    },
    introduction: {
        display: 'grid',
        rowGap: tokens.spacingVerticalXS,
    },
    wordLists: {
        display: 'grid',
        alignItems: 'start',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
        gap: tokens.spacingHorizontalL,
        minWidth: 0,
        maxWidth: '496px',
    },
    wordField: {
        minWidth: 0,
        maxWidth: '240px',
    },
    hint: {
        color: tokens.colorNeutralForeground2,
        fontSize: tokens.fontSizeBase200,
        lineHeight: tokens.lineHeightBase200,
    },
    presetDropdown: {
        minWidth: 0,
        width: '100%',
        maxWidth: '240px',
    },
    wordTextarea: {
        width: '100%',
    },
    error: {
        color: tokens.colorPaletteRedForeground1,
    },
});

export const StopwordSettings = ({
    label,
    description,
    language,
    packageName,
    spec,
    inheritedFilters,
    disabled,
    onChange,
    t,
    styles,
}: StopwordSettingsProps): React.ReactElement => {
    const classes = useSlotClassNames('stopwordSettings', useStyles(), styles);
    const formatHintId = useId('stopword-format');
    const error = getStopwordValidationError(spec, packageName);
    const addedWordsInvalid =
        !disabled && getStopwordValidationError({ ...spec, removeStopWords: undefined }, packageName) === 'invalidWord';
    const removedWordsInvalid =
        !disabled && getStopwordValidationError({ ...spec, addStopWords: undefined }, packageName) === 'invalidWord';
    const effectiveFilters = spec.filters ?? (spec.tokenizer === undefined ? inheritedFilters : undefined) ?? [];
    const filteringEnabled = packageName !== 'standard' || effectiveFilters.includes('stop');
    const presetLabel = (preset: string): string => {
        switch (preset) {
            case 'none':
                return t('fullTextPolicy.none');
            case 'basic':
                return t('fullTextPolicy.basic');
            case 'extended':
                return t('fullTextPolicy.extended');
            default:
                return preset;
        }
    };
    const presetDescription = (): string | undefined => {
        if (!filteringEnabled) {
            return undefined;
        }
        switch (spec.stopWordListKind) {
            case 'none':
                return t('fullTextPolicy.noneDescription');
            case 'basic':
                return t('fullTextPolicy.basicDescription');
            case 'extended':
                return t('fullTextPolicy.extendedDescription');
            default:
                return !disabled ? t('fullTextPolicy.selectListHint') : undefined;
        }
    };
    const updateWords = (field: 'addStopWords' | 'removeStopWords', value: string): void =>
        onChange({ ...spec, language, [field]: value === '' ? [] : value.split(/\r?\n/) });

    return (
        <div data-testid="stopword-settings-div" role="group" aria-label={label} className={classes.root}>
            <div className={classes.introduction}>
                <div className={classes.heading}>{label}</div>
                {description && (
                    <div data-testid="stopword-settings-hint" className={classes.hint}>
                        {description}
                    </div>
                )}
            </div>
            {packageName === 'standard' && (
                <Checkbox
                    input={{ ...testIdProps('stopword-enable-filter') }}
                    label={t('fullTextPolicy.enableStopFilter')}
                    checked={filteringEnabled}
                    disabled={disabled}
                    onChange={(_event, data) =>
                        onChange({
                            ...spec,
                            language,
                            tokenizer: spec.tokenizer ?? 'word',
                            filters:
                                data.checked === true
                                    ? [...effectiveFilters.filter((filter) => filter !== 'stop'), 'stop']
                                    : effectiveFilters.filter((filter) => filter !== 'stop'),
                        })
                    }
                />
            )}
            {!filteringEnabled && (
                <div data-testid="stopword-settings-div-5" role="status">
                    {t('fullTextPolicy.stopFilterDisabled')}
                </div>
            )}
            <Field data-testid={`stopword-preset-field`} label={t('fullTextPolicy.preset')} hint={presetDescription()}>
                <Dropdown
                    button={{ ...testIdProps('stopword-preset') }}
                    className={classes.presetDropdown}
                    disabled={disabled || !filteringEnabled}
                    value={
                        spec.stopWordListKind ? presetLabel(spec.stopWordListKind) : t('fullTextPolicy.serviceDefault')
                    }
                    selectedOptions={[spec.stopWordListKind ?? '']}
                    onOptionSelect={(_event, data) => {
                        if (data.optionValue === undefined) {
                            return;
                        }
                        const next = { ...spec, language };
                        if (data.optionValue === '') {
                            delete next.stopWordListKind;
                            delete next.addStopWords;
                            delete next.removeStopWords;
                        } else {
                            next.stopWordListKind = data.optionValue;
                        }
                        onChange(next);
                    }}
                >
                    <Option
                        data-testid={`stopword-preset-option-default`}
                        value=""
                        text={t('fullTextPolicy.serviceDefault')}
                    >
                        {t('fullTextPolicy.resetStopwords')}
                    </Option>
                    {getStopwordPresets(packageName, language).map((preset) => (
                        <Option data-testid={`stopword-preset-option-${preset}`} key={preset} value={preset}>
                            {presetLabel(preset)}
                        </Option>
                    ))}
                </Dropdown>
            </Field>
            <div className={classes.wordLists}>
                <Field
                    data-testid={`stopword-added-words-field`}
                    className={classes.wordField}
                    label={t('fullTextPolicy.addedWords')}
                    hint={t('fullTextPolicy.addedWordsDescription')}
                    validationState={addedWordsInvalid ? 'error' : 'none'}
                    validationMessage={
                        addedWordsInvalid ? { children: t('fullTextPolicy.invalidWord'), role: 'alert' } : undefined
                    }
                >
                    <Textarea
                        textarea={{ ...testIdProps('stopword-added-words') }}
                        className={classes.wordTextarea}
                        resize="vertical"
                        rows={2}
                        aria-describedby={disabled ? undefined : formatHintId}
                        disabled={disabled || !filteringEnabled || spec.stopWordListKind === undefined}
                        value={(spec.addStopWords ?? []).join('\n')}
                        onChange={(_event, data) => updateWords('addStopWords', data.value)}
                    />
                </Field>
                <Field
                    data-testid={`stopword-removed-words-field`}
                    className={classes.wordField}
                    label={t('fullTextPolicy.removedWords')}
                    hint={t('fullTextPolicy.removedWordsDescription')}
                    validationState={removedWordsInvalid ? 'error' : 'none'}
                    validationMessage={
                        removedWordsInvalid ? { children: t('fullTextPolicy.invalidWord'), role: 'alert' } : undefined
                    }
                >
                    <Textarea
                        textarea={{ ...testIdProps('stopword-removed-words') }}
                        className={classes.wordTextarea}
                        resize="vertical"
                        rows={2}
                        aria-describedby={disabled ? undefined : formatHintId}
                        disabled={disabled || !filteringEnabled || spec.stopWordListKind === undefined}
                        value={(spec.removeStopWords ?? []).join('\n')}
                        onChange={(_event, data) => updateWords('removeStopWords', data.value)}
                    />
                </Field>
            </div>
            {!disabled && (
                <div data-testid="stopword-format" id={formatHintId} className={classes.hint}>
                    {t('fullTextPolicy.wordsHint')}
                </div>
            )}
            {!disabled && error && error !== 'invalidWord' && (
                <div data-testid="stopword-settings-error" role="alert" className={classes.error}>
                    {t(`fullTextPolicy.${error}`)}
                </div>
            )}
        </div>
    );
};
