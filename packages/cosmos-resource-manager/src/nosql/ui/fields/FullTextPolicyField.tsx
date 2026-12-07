/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import {
    Accordion,
    AccordionHeader,
    AccordionItem,
    AccordionPanel,
    Button,
    Checkbox,
    Dropdown,
    Field,
    Input,
    makeStyles,
    Option,
    tokens,
    useId,
} from '@fluentui/react-components';
import { DeleteRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import {
    combineStyles,
    useResourceCreatorStyles,
    useSlotClassNames,
} from '../../../shared/ui/styles/StylesProvider.js';
import { type FullTextPolicyFieldSlot, type FullTextPolicyFieldStyles } from '../../../shared/ui/styles/types.js';
import {
    getFullTextDefaultLanguage,
    getStopwordValidationError,
    inheritFullTextPathAnalysis,
    isFullTextPathInherited,
    isFullTextPolicyValid,
    isSupportedFullTextPolicy,
    setFullTextDefaultLanguage,
} from '../../core/index.js';
import {
    type FullTextLanguageLabel,
    type FullTextPath,
    type FullTextPolicy,
    type Translate,
} from '../../core/index.js';
import { StopwordSettings } from './StopwordSettings.js';

// Ported from Data Explorer `Explorer/Controls/FullTextSeach/FullTextPoliciesComponent.tsx` in creation mode
// (`isEditing` false, `allowStopwordCustomization` true). Pure Fluent v9: the Portal host supplies the FluentProvider.

export interface FullTextPolicyFieldProps {
    policy: FullTextPolicy;
    onChange(policy: FullTextPolicy, isValid: boolean): void;
    t: Translate;
    /** Language options (from core getFullTextLanguageOptions(account)); labels are fullTextPolicy.<label> keys. */
    languageOptions: Array<{ value: string; label: FullTextLanguageLabel }>;
    styles?: FullTextPolicyFieldStyles;
}

interface LanguageOption {
    value: string;
    text: string;
    disabled?: boolean;
}

const useStyles = makeStyles<FullTextPolicyFieldSlot>({
    root: {
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXS,
        '& .fui-Field__label': {
            paddingLeft: 0,
            paddingRight: 0,
            whiteSpace: 'normal',
        },
        '& .fui-Checkbox': {
            maxWidth: '100%',
            minWidth: 0,
        },
        '& .fui-Checkbox__label': {
            minWidth: 0,
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
        },
        '& .fui-Textarea__textarea:disabled': {
            color: tokens.colorNeutralForeground2,
        },
        '& .fui-Dropdown__button:disabled': {
            color: tokens.colorNeutralForeground2,
        },
        '& .fui-Checkbox__input:disabled ~ .fui-Checkbox__label': {
            color: tokens.colorNeutralForeground2,
        },
    },
    defaultLanguage: {
        marginBottom: tokens.spacingVerticalMNudge,
    },
    dropdown: {
        minWidth: 0,
        width: '100%',
        maxWidth: '240px',
    },
    pathInput: {
        width: '100%',
        maxWidth: '320px',
    },
    pathsHeading: {
        margin: 0,
        paddingTop: tokens.spacingVerticalL,
        paddingBottom: tokens.spacingVerticalS,
        fontSize: tokens.fontSizeBase400,
        lineHeight: tokens.lineHeightBase400,
        fontWeight: tokens.fontWeightSemibold,
    },
    pathSection: {
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
        minWidth: 0,
    },
    pathHeaderRow: {
        display: 'flex',
        alignItems: 'center',
        columnGap: tokens.spacingHorizontalS,
    },
    pathHeader: {
        flex: 1,
        minWidth: 0,
        margin: 0,
    },
    pathHeaderButton: {
        paddingLeft: 0,
        paddingRight: tokens.spacingHorizontalS,
        minHeight: '56px',
        minWidth: 0,
    },
    pathIdentity: {
        display: 'grid',
        rowGap: tokens.spacingVerticalXXS,
        minWidth: 0,
        textAlign: 'left',
    },
    pathName: {
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontWeight: tokens.fontWeightSemibold,
    },
    pathStatus: {
        color: tokens.colorNeutralForeground2,
        fontSize: tokens.fontSizeBase200,
        lineHeight: tokens.lineHeightBase200,
        fontWeight: tokens.fontWeightRegular,
        whiteSpace: 'normal',
    },
    pathError: {
        color: tokens.colorPaletteRedForeground1,
    },
    pathPanel: {
        margin: 0,
        paddingBottom: tokens.spacingVerticalL,
    },
    pathFields: {
        minWidth: 0,
        paddingLeft: tokens.spacingHorizontalL,
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXS,
    },
    inheritDescription: {
        color: tokens.colorNeutralForeground2,
    },
    addButton: {
        alignSelf: 'flex-start',
        maxWidth: '170px',
    },
});

export const FullTextPolicyField: React.FunctionComponent<FullTextPolicyFieldProps> = ({
    policy: incomingPolicy,
    onChange,
    t,
    languageOptions,
    styles,
}) => {
    const classes = useSlotClassNames('fullTextPolicyField', useStyles(), styles);
    const stopwordStyles = combineStyles(
        useResourceCreatorStyles().fullTextPolicyField?.stopwordSettings,
        styles?.stopwordSettings,
    );
    const addPathButton = React.useRef<HTMLButtonElement>(null);
    const newPathInput = React.useRef<HTMLInputElement>(null);
    const focusNewPath = React.useRef(false);
    const pathDescriptionId = useId('full-text-path-description');
    const [policy, setPolicy] = React.useState<FullTextPolicy>(incomingPolicy);
    const initialPolicy = React.useRef(incomingPolicy);
    const callbacks = React.useRef({ onChange });
    callbacks.current = { onChange };
    // Explorer gates customization on the preview capability, which is also what unlocks the non-English languages.
    const canCustomize = languageOptions.some((option) => option.value !== 'en-US');
    const showStopwords = canCustomize && policy.package === 'standard';
    const supported = isSupportedFullTextPolicy(policy);
    const hasCustomization =
        policy.package === 'standard' ||
        policy.defaultSpec !== undefined ||
        policy.fullTextPaths.some(
            (path) =>
                path.stopWordListKind !== undefined ||
                path.addStopWords !== undefined ||
                path.removeStopWords !== undefined,
        );
    const readOnly = !supported || (hasCustomization && !canCustomize);
    const defaultLanguage = getFullTextDefaultLanguage(policy);
    const canToggleCustomization =
        initialPolicy.current.defaultSpec === undefined &&
        initialPolicy.current.package === undefined &&
        initialPolicy.current.fullTextPaths.every((path) =>
            Object.keys(path).every((key) => key === 'path' || key === 'language'),
        );

    React.useEffect(() => {
        setPolicy(incomingPolicy);
    }, [incomingPolicy]);

    React.useEffect(() => {
        if (focusNewPath.current) {
            focusNewPath.current = false;
            newPathInput.current?.focus();
        }
    }, [policy.fullTextPaths.length]);

    React.useEffect(() => {
        callbacks.current.onChange(policy, readOnly || isFullTextPolicyValid(policy, []));
    }, [policy, readOnly]);

    const updatePath = (index: number, update: (path: FullTextPath) => FullTextPath): void =>
        setPolicy((current) => ({
            ...current,
            fullTextPaths: current.fullTextPaths.map((path, pathIndex) => (pathIndex === index ? update(path) : path)),
        }));

    const getLanguageOptions = (currentLanguage: string): LanguageOption[] => {
        const options: LanguageOption[] = languageOptions.map(({ value, label }) => ({
            value,
            text: t(`fullTextPolicy.${label}`),
        }));
        if (!options.some((option) => option.value === currentLanguage)) {
            options.push({ value: currentLanguage, text: currentLanguage, disabled: true });
        }
        return options;
    };

    const renderLanguageDropdown = (
        testId: string,
        selectedLanguage: string,
        disabled: boolean,
        onSelect: (language: string) => void,
    ): React.ReactElement => {
        const options = getLanguageOptions(selectedLanguage);
        return (
            <Dropdown
                button={{ ...testIdProps(testId) }}
                className={classes.dropdown}
                disabled={disabled}
                value={options.find((option) => option.value === selectedLanguage)?.text ?? selectedLanguage}
                selectedOptions={[selectedLanguage]}
                onOptionSelect={(_event, data) => {
                    if (data.optionValue !== undefined) {
                        onSelect(data.optionValue);
                    }
                }}
            >
                {options.map((option) => (
                    <Option
                        data-testid={`${testId}-option-${option.value}`}
                        key={option.value}
                        value={option.value}
                        disabled={option.disabled}
                    >
                        {option.text}
                    </Option>
                ))}
            </Dropdown>
        );
    };

    return (
        <div data-testid="full-text-policy-field-div" className={classes.root}>
            {readOnly && (
                <div data-testid="full-text-policy-read-only" role="status">
                    {t(supported ? 'fullTextPolicy.capabilityRequired' : 'fullTextPolicy.unsupported')}
                </div>
            )}
            <Field
                data-testid="full-text-policy-field-default-language"
                className={classes.defaultLanguage}
                label={t('fullTextPolicy.defaultLanguage')}
                required={true}
            >
                {renderLanguageDropdown('full-text-default-language', defaultLanguage, readOnly, (language) =>
                    setPolicy((current) => setFullTextDefaultLanguage(current, language)),
                )}
            </Field>
            {canCustomize && canToggleCustomization && (
                <Checkbox
                    input={{ ...testIdProps('full-text-customize') }}
                    label={t('fullTextPolicy.customize')}
                    checked={policy.package === 'standard'}
                    disabled={readOnly}
                    onChange={(_event, data) => {
                        if (data.checked === true) {
                            setPolicy((current) => ({
                                ...current,
                                package: 'standard',
                                defaultSpec: {
                                    language: getFullTextDefaultLanguage(current),
                                    stopWordListKind: 'basic',
                                    tokenizer: 'word',
                                    filters: ['lowercase', 'stop'],
                                },
                                fullTextPaths: current.fullTextPaths.map((path) =>
                                    path.language === getFullTextDefaultLanguage(current) &&
                                    Object.keys(path).every((key) => key === 'path' || key === 'language')
                                        ? { path: path.path }
                                        : path,
                                ),
                            }));
                        } else {
                            setPolicy((current) => {
                                const language = getFullTextDefaultLanguage(current);
                                const next = {
                                    ...current,
                                    defaultLanguage: language,
                                    fullTextPaths: current.fullTextPaths.map((path) => ({
                                        ...inheritFullTextPathAnalysis(path),
                                        language: path.language ?? language,
                                    })),
                                };
                                delete next.package;
                                delete next.defaultSpec;
                                return next;
                            });
                        }
                    }}
                />
            )}
            {showStopwords && (
                <>
                    <div data-testid="full-text-customize-description">{t('fullTextPolicy.customizeDescription')}</div>
                    <StopwordSettings
                        label={t('fullTextPolicy.defaultStopwords')}
                        description={t('fullTextPolicy.defaultDescription')}
                        language={defaultLanguage}
                        packageName={policy.package}
                        spec={{ ...policy.defaultSpec, language: defaultLanguage }}
                        disabled={readOnly}
                        onChange={(defaultSpec) => setPolicy((current) => ({ ...current, defaultSpec }))}
                        t={t}
                        styles={stopwordStyles}
                    />
                </>
            )}
            <h3 className={classes.pathsHeading}>
                {t('fullTextPolicy.pathsHeading', { count: policy.fullTextPaths.length })}
            </h3>
            {policy.fullTextPaths.length === 0 && (
                <div data-testid="full-text-empty-paths">{t('fullTextPolicy.emptyPaths')}</div>
            )}
            {policy.fullTextPaths.map((path, index) => {
                const pathLocked = readOnly;
                const inherited = isFullTextPathInherited(path);
                const pathError = !path.path.trim()
                    ? t('fullTextPolicy.pathRequired')
                    : policy.fullTextPaths.some((entry, entryIndex) => entryIndex !== index && entry.path === path.path)
                      ? t('fullTextPolicy.pathDuplicate')
                      : undefined;
                const needsAttention = !pathLocked && (pathError || getStopwordValidationError(path, policy.package));
                const analysisMode = t(
                    inherited ? 'fullTextPolicy.inheritsDefaults' : 'fullTextPolicy.overridesDefaults',
                );
                const pathSummary = readOnly
                    ? t('fullTextPolicy.readOnlyPathSummary', { mode: analysisMode })
                    : analysisMode;
                return (
                    <Accordion
                        data-testid={`full-text-path-section-${index + 1}`}
                        key={index}
                        className={classes.pathSection}
                        collapsible
                        defaultOpenItems={['path']}
                    >
                        <AccordionItem value="path">
                            <div className={classes.pathHeaderRow}>
                                <AccordionHeader
                                    as="h4"
                                    className={classes.pathHeader}
                                    button={{
                                        ...testIdProps(`full-text-path-toggle-${index + 1}`),
                                        className: classes.pathHeaderButton,
                                    }}
                                >
                                    <span className={classes.pathIdentity}>
                                        <span className={classes.pathName} title={path.path}>
                                            {path.path || t('fullTextPolicy.newPath')}
                                        </span>
                                        <span
                                            data-testid={`full-text-policy-field-path-status-${index + 1}`}
                                            className={classes.pathStatus}
                                        >
                                            {pathSummary}
                                            {needsAttention && (
                                                <span
                                                    data-testid={`full-text-policy-field-path-error-${index + 1}`}
                                                    className={classes.pathError}
                                                >
                                                    {' - '}
                                                    {t('fullTextPolicy.needsAttention')}
                                                </span>
                                            )}
                                        </span>
                                    </span>
                                </AccordionHeader>
                                {!pathLocked && (
                                    <Button
                                        data-testid={`full-text-path-delete-${index + 1}`}
                                        appearance="subtle"
                                        icon={<DeleteRegular />}
                                        aria-label={t('fullTextPolicy.deletePath', { index: index + 1 })}
                                        title={t('fullTextPolicy.deletePath', { index: index + 1 })}
                                        onClick={() => {
                                            setPolicy((current) => ({
                                                ...current,
                                                fullTextPaths: current.fullTextPaths.filter(
                                                    (_path, pathIndex) => pathIndex !== index,
                                                ),
                                            }));
                                            addPathButton.current?.focus();
                                        }}
                                    />
                                )}
                            </div>
                            <AccordionPanel
                                data-testid={`full-text-path-panel-${index + 1}`}
                                className={classes.pathPanel}
                            >
                                <div className={classes.pathFields}>
                                    <Field
                                        data-testid={`full-text-path-${index + 1}-field`}
                                        label={t('fullTextPolicy.path')}
                                        required={true}
                                        validationState={pathError ? 'error' : 'none'}
                                        validationMessage={pathError}
                                    >
                                        <Input
                                            input={{ ...testIdProps(`full-text-path-${index + 1}`) }}
                                            className={classes.pathInput}
                                            id={`${pathDescriptionId}-path-${index + 1}`}
                                            ref={index === policy.fullTextPaths.length - 1 ? newPathInput : undefined}
                                            disabled={pathLocked}
                                            placeholder="/fullTextPath1"
                                            value={path.path}
                                            onChange={(_event, data) =>
                                                updatePath(index, (current) => {
                                                    const next = data.value.trim();
                                                    return {
                                                        ...current,
                                                        path:
                                                            !current.path && next.length > 0 && !next.startsWith('/')
                                                                ? `/${next}`
                                                                : next,
                                                    };
                                                })
                                            }
                                        />
                                    </Field>
                                    {showStopwords && (
                                        <>
                                            <Checkbox
                                                input={{ ...testIdProps(`full-text-path-inherit-${index + 1}`) }}
                                                label={t('fullTextPolicy.inherit')}
                                                aria-describedby={`${pathDescriptionId}-${index}`}
                                                disabled={pathLocked}
                                                checked={inherited}
                                                onChange={(_event, data) =>
                                                    updatePath(index, (current) =>
                                                        data.checked === true
                                                            ? inheritFullTextPathAnalysis(current)
                                                            : { ...current, language: defaultLanguage },
                                                    )
                                                }
                                            />
                                            <div
                                                data-testid={`full-text-path-description-${index}`}
                                                id={`${pathDescriptionId}-${index}`}
                                                className={classes.inheritDescription}
                                            >
                                                {inherited
                                                    ? t('fullTextPolicy.inheritedLanguageDescription', {
                                                          language:
                                                              getLanguageOptions(defaultLanguage).find(
                                                                  (option) => option.value === defaultLanguage,
                                                              )?.text ?? defaultLanguage,
                                                      })
                                                    : t('fullTextPolicy.overrideDescription')}
                                            </div>
                                        </>
                                    )}
                                    {(!inherited || !showStopwords) && (
                                        <Field
                                            data-testid={`full-text-policy-field-language-${index + 1}`}
                                            label={t('fullTextPolicy.language')}
                                        >
                                            {renderLanguageDropdown(
                                                `full-text-path-language-${index + 1}`,
                                                path.language ?? defaultLanguage,
                                                pathLocked || inherited,
                                                (language) =>
                                                    updatePath(index, (current) => ({ ...current, language })),
                                            )}
                                        </Field>
                                    )}
                                    {showStopwords && !inherited && (
                                        <StopwordSettings
                                            label={t('fullTextPolicy.pathStopwords', { path: path.path })}
                                            language={path.language ?? defaultLanguage}
                                            packageName={policy.package}
                                            spec={path}
                                            inheritedFilters={policy.defaultSpec?.filters}
                                            disabled={pathLocked}
                                            onChange={(spec) =>
                                                updatePath(index, (current) => ({ ...spec, path: current.path }))
                                            }
                                            t={t}
                                            styles={stopwordStyles}
                                        />
                                    )}
                                </div>
                            </AccordionPanel>
                        </AccordionItem>
                    </Accordion>
                );
            })}
            <Button
                data-testid="add-full-text-policy"
                ref={addPathButton}
                id="add-full-text-policy"
                className={classes.addButton}
                disabled={readOnly}
                onClick={() => {
                    focusNewPath.current = true;
                    setPolicy((current) => ({
                        ...current,
                        fullTextPaths: [
                            ...current.fullTextPaths,
                            current.package === 'standard'
                                ? { path: '' }
                                : { path: '', language: getFullTextDefaultLanguage(current) },
                        ],
                    }));
                }}
            >
                {t('fullTextPolicy.addPath')}
            </Button>
        </div>
    );
};
