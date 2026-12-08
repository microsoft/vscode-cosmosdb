/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import {
    Button,
    Dropdown,
    Field,
    InfoLabel,
    Input,
    makeStyles,
    Option,
    Text,
    tokens,
} from '@fluentui/react-components';
import { type FieldProps } from '@fluentui/react-components';
import { AddRegular, DeleteRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { testIdProps, getTestId } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type VectorPolicyFieldSlot, type VectorPolicyFieldStyles } from '../../../shared/ui/styles/types.js';
import {
    createDefaultVectorEntry,
    getVectorEntryErrors,
    setVectorEntryIndexType,
    setVectorEntryQuantizerType,
    supportsQuantization,
    supportsQuantizationByteSize,
    Vector,
} from '../../core/index.js';
import { type Translate, type VectorEmbeddingEntry } from '../../core/index.js';

export interface VectorPolicyFieldProps {
    entries: VectorEmbeddingEntry[];
    onChange(entries: VectorEmbeddingEntry[]): void;
    t: Translate;
    styles?: VectorPolicyFieldStyles;
}

const useStyles = makeStyles<VectorPolicyFieldSlot>({
    root: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
    },
    entry: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
        borderRadius: tokens.borderRadiusMedium,
        padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalM}`,
    },
    header: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: tokens.spacingHorizontalS,
    },
    indexOptions: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
        paddingLeft: tokens.spacingHorizontalL,
    },
    dropdown: {
        minWidth: 0,
    },
    addButton: {
        alignSelf: 'flex-start',
    },
    infoField: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXXS,
    },
});

const parseNumber = (value: string | undefined): number => parseInt((value ?? '').trim()) || 0;

const errorProps = (message: string | undefined): Pick<FieldProps, 'validationState' | 'validationMessage'> =>
    message ? { validationState: 'error', validationMessage: message } : { validationState: 'none' };

interface InfoFieldProps {
    className: string;
    controlId: string;
    label: string;
    info: string;
    disabled: boolean;
    children: React.ReactElement;
}

// Field's label slot render function doesn't type-check against this package's @types/react, so the InfoLabel
// sits beside the Field and is tied to the control through htmlFor.
const InfoField = ({ className, controlId, label, info, disabled, children }: InfoFieldProps): React.ReactElement => (
    <div className={className}>
        <InfoLabel
            infoButton={{ ...testIdProps(`${getTestId(controlId)}-label-info`) }}
            data-testid={`${getTestId(controlId)}-label`}
            htmlFor={controlId}
            info={info}
            disabled={disabled}
        >
            {label}
        </InfoLabel>
        <Field data-testid="vector-policy-field-field">{children}</Field>
    </div>
);

/** Creation-mode, controlled vector embedding policy editor (Fluent UI v9 counterpart of the v8 port). */
export const VectorPolicyField = ({ entries, onChange, t, styles }: VectorPolicyFieldProps): React.ReactElement => {
    const classes = useSlotClassNames('vectorPolicyField', useStyles(), styles);
    const errors = getVectorEntryErrors(entries);
    const quantizerTypeLabels: Record<NonNullable<VectorEmbeddingEntry['quantizerType']>, string> = {
        spherical: t('vectorEmbeddingPolicies.quantizerTypeSpherical'),
        product: t('vectorEmbeddingPolicies.quantizerTypeProduct'),
    };
    const quantizationByteSizeTooltip = t('vectorEmbeddingPolicies.quantizationByteSizeTooltip', {
        containerName: t('vectorEmbeddingPolicies.quantizationByteSizeTooltipContainerName'),
    });

    const replaceEntry = (index: number, entry: VectorEmbeddingEntry): void =>
        onChange(entries.map((current, i) => (i === index ? entry : current)));

    const onPathChange = (index: number, newValue: string | undefined): void => {
        const value = (newValue ?? '').trim();
        const entry = entries[index];
        replaceEntry(index, { ...entry, path: !entry.path && !value.startsWith('/') ? '/' + value : value });
    };

    const onShardKeyChange = (index: number, newValue: string | undefined): void => {
        const value = (newValue ?? '').trim();
        const entry = entries[index];
        replaceEntry(index, {
            ...entry,
            vectorIndexShardKey: [!entry.vectorIndexShardKey?.[0] && !value.startsWith('/') ? '/' + value : value],
        });
    };

    const onAdd = (): void => onChange([...entries, createDefaultVectorEntry()]);

    const onDelete = (index: number): void => onChange(entries.filter((_entry, i) => i !== index));

    return (
        <div data-testid="vector-policy-field-div-2" className={classes.root}>
            {entries.map((entry: VectorEmbeddingEntry, index: number) => {
                const entryErrors = errors[index];
                const title = t('vectorEmbeddingPolicies.vectorEmbeddingTitle', { index: index + 1 });
                const quantizationDisabled = !supportsQuantization(entry.indexType);
                const byteSizeDisabled = quantizationDisabled || !supportsQuantizationByteSize(entry.quantizerType);
                const diskAnnDisabled = entry.indexType !== 'diskANN';
                return (
                    <div
                        data-testid={`vector-policy-entry-${index + 1}`}
                        key={index}
                        role="group"
                        aria-label={title}
                        className={classes.entry}
                    >
                        <div className={classes.header}>
                            <Text data-testid={`vector-policy-field-text-${index + 1}`} weight="semibold">
                                {title}
                            </Text>
                            <Button
                                data-testid={`vector-policy-delete-${index + 1}`}
                                appearance="subtle"
                                icon={<DeleteRegular />}
                                id={`delete-${title.split(' ').join('-')}`}
                                aria-label={t('vectorEmbeddingPolicies.deleteVectorEmbedding', { index: index + 1 })}
                                onClick={() => onDelete(index)}
                            />
                        </div>
                        <Field
                            data-testid={`vector-policy-path-${index + 1}-field`}
                            label={t('vectorEmbeddingPolicies.path')}
                            required
                            {...errorProps(entryErrors.path && t(entryErrors.path))}
                        >
                            <Input
                                input={{ ...testIdProps(`vector-policy-path-${index + 1}`) }}
                                id={`vector-policy-path-${index + 1}`}
                                placeholder="/vector1"
                                value={entry.path || ''}
                                onChange={(_event, data) => onPathChange(index, data.value)}
                            />
                        </Field>
                        <Field
                            data-testid={`vector-policy-data-type-${index + 1}-field`}
                            label={t('vectorEmbeddingPolicies.dataType')}
                            required
                        >
                            <Dropdown
                                button={{ ...testIdProps(`vector-policy-data-type-${index + 1}`) }}
                                className={classes.dropdown}
                                value={entry.dataType}
                                selectedOptions={[entry.dataType]}
                                onOptionSelect={(_event, data) =>
                                    data.optionValue &&
                                    replaceEntry(index, {
                                        ...entry,
                                        dataType: data.optionValue as VectorEmbeddingEntry['dataType'],
                                    })
                                }
                            >
                                {Vector.dataTypes.map((value) => (
                                    <Option
                                        data-testid={`vector-policy-data-type-${index + 1}-option-${value}`}
                                        key={value}
                                        value={value}
                                    >
                                        {value}
                                    </Option>
                                ))}
                            </Dropdown>
                        </Field>
                        <Field
                            data-testid={`vector-policy-distance-function-${index + 1}-field`}
                            label={t('vectorEmbeddingPolicies.distanceFunction')}
                            required
                        >
                            <Dropdown
                                button={{ ...testIdProps(`vector-policy-distance-function-${index + 1}`) }}
                                className={classes.dropdown}
                                value={entry.distanceFunction}
                                selectedOptions={[entry.distanceFunction]}
                                onOptionSelect={(_event, data) =>
                                    data.optionValue &&
                                    replaceEntry(index, {
                                        ...entry,
                                        distanceFunction: data.optionValue as VectorEmbeddingEntry['distanceFunction'],
                                    })
                                }
                            >
                                {Vector.distanceFunctions.map((value) => (
                                    <Option
                                        data-testid={`vector-policy-distance-function-${index + 1}-option-${value}`}
                                        key={value}
                                        value={value}
                                    >
                                        {value}
                                    </Option>
                                ))}
                            </Dropdown>
                        </Field>
                        <Field
                            data-testid={`vector-policy-dimension-${index + 1}-field`}
                            label={t('vectorEmbeddingPolicies.dimensions')}
                            required
                            {...errorProps(entryErrors.dimensions && t(entryErrors.dimensions))}
                        >
                            <Input
                                input={{ ...testIdProps(`vector-policy-dimension-${index + 1}`) }}
                                id={`vector-policy-dimension-${index + 1}`}
                                value={String(entry.dimensions || 0)}
                                onChange={(_event, data) =>
                                    replaceEntry(index, { ...entry, dimensions: parseNumber(data.value) })
                                }
                            />
                        </Field>
                        <Field
                            data-testid={`vector-policy-index-type-${index + 1}-field`}
                            label={t('vectorEmbeddingPolicies.indexType')}
                            required
                        >
                            <Dropdown
                                button={{ ...testIdProps(`vector-policy-index-type-${index + 1}`) }}
                                className={classes.dropdown}
                                value={entry.indexType}
                                selectedOptions={[entry.indexType]}
                                onOptionSelect={(_event, data) =>
                                    data.optionValue &&
                                    replaceEntry(
                                        index,
                                        setVectorEntryIndexType(
                                            entry,
                                            data.optionValue as VectorEmbeddingEntry['indexType'],
                                        ),
                                    )
                                }
                            >
                                {Vector.indexTypes.map((value) => (
                                    <Option
                                        data-testid={`vector-policy-index-type-${index + 1}-option-${value}`}
                                        key={value}
                                        value={value}
                                    >
                                        {value}
                                    </Option>
                                ))}
                            </Dropdown>
                        </Field>
                        <div className={classes.indexOptions}>
                            <InfoField
                                className={classes.infoField}
                                controlId={`vector-policy-quantizerType-${index + 1}`}
                                label={t('vectorEmbeddingPolicies.quantizerType')}
                                info={t('vectorEmbeddingPolicies.quantizerTypeTooltip')}
                                disabled={quantizationDisabled}
                            >
                                <Dropdown
                                    button={{ ...testIdProps(`vector-policy-quantizer-type-${index + 1}`) }}
                                    className={classes.dropdown}
                                    id={`vector-policy-quantizerType-${index + 1}`}
                                    disabled={quantizationDisabled}
                                    value={entry.quantizerType ? quantizerTypeLabels[entry.quantizerType] : ''}
                                    selectedOptions={entry.quantizerType ? [entry.quantizerType] : []}
                                    onOptionSelect={(_event, data) =>
                                        data.optionValue &&
                                        replaceEntry(
                                            index,
                                            setVectorEntryQuantizerType(
                                                entry,
                                                data.optionValue as VectorEmbeddingEntry['quantizerType'],
                                            ),
                                        )
                                    }
                                >
                                    <Option
                                        data-testid={`vector-policy-quantizer-type-${index + 1}-option-spherical`}
                                        value="spherical"
                                    >
                                        {quantizerTypeLabels.spherical}
                                    </Option>
                                    <Option
                                        data-testid={`vector-policy-quantizer-type-${index + 1}-option-product`}
                                        value="product"
                                    >
                                        {quantizerTypeLabels.product}
                                    </Option>
                                </Dropdown>
                            </InfoField>
                            <InfoField
                                className={classes.infoField}
                                controlId={`vector-policy-quantizationByteSize-${index + 1}`}
                                label={t('vectorEmbeddingPolicies.quantizationByteSize')}
                                info={quantizationByteSizeTooltip}
                                disabled={byteSizeDisabled}
                            >
                                <Input
                                    input={{ ...testIdProps(`vector-policy-quantization-byte-size-${index + 1}`) }}
                                    id={`vector-policy-quantizationByteSize-${index + 1}`}
                                    disabled={byteSizeDisabled}
                                    value={String(entry.quantizationByteSize || '')}
                                    onChange={(_event, data) =>
                                        replaceEntry(index, { ...entry, quantizationByteSize: parseNumber(data.value) })
                                    }
                                />
                            </InfoField>
                            <Field
                                data-testid={`vector-policy-indexing-search-list-size-${index + 1}-field`}
                                label={t('vectorEmbeddingPolicies.indexingSearchListSize')}
                            >
                                <Input
                                    input={{ ...testIdProps(`vector-policy-indexing-search-list-size-${index + 1}`) }}
                                    id={`vector-policy-indexingSearchListSize-${index + 1}`}
                                    disabled={diskAnnDisabled}
                                    value={String(entry.indexingSearchListSize || '')}
                                    onChange={(_event, data) =>
                                        replaceEntry(index, {
                                            ...entry,
                                            indexingSearchListSize: parseNumber(data.value),
                                        })
                                    }
                                />
                            </Field>
                            <Field
                                data-testid={`vector-policy-vector-index-shard-key-${index + 1}-field`}
                                label={t('vectorEmbeddingPolicies.vectorIndexShardKey')}
                            >
                                <Input
                                    input={{ ...testIdProps(`vector-policy-vector-index-shard-key-${index + 1}`) }}
                                    id={`vector-policy-vectorIndexShardKey-${index + 1}`}
                                    disabled={diskAnnDisabled}
                                    value={String(entry.vectorIndexShardKey?.[0] ?? '')}
                                    onChange={(_event, data) => onShardKeyChange(index, data.value)}
                                />
                            </Field>
                        </div>
                    </div>
                );
            })}
            <Button
                data-testid="add-vector-policy"
                id="add-vector-policy"
                className={classes.addButton}
                icon={<AddRegular />}
                onClick={onAdd}
            >
                {t('vectorEmbeddingPolicies.addVectorEmbedding')}
            </Button>
        </div>
    );
};
