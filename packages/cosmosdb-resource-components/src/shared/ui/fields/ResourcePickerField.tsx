/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dropdown, Field, Label, makeStyles, Option, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { type PickerState } from '../../hooks/useDeleteResource.js';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type ResourcePickerFieldStyles } from '../styles/types.js';

export interface ResourcePickerFieldProps {
    id: string;
    label: string;
    placeholder: string;
    emptyText: string;
    loadingText: string;
    picker: PickerState;
    value?: string;
    disabled: boolean;
    onSelect(id: string | undefined): void;
    styles?: ResourcePickerFieldStyles;
}

const useStyles = makeStyles({
    spinner: { justifyContent: 'flex-start' },
});

/** Database or container picker of the delete forms (shown only for ids the host did not supply). */
export const ResourcePickerField: React.FunctionComponent<ResourcePickerFieldProps> = ({
    id,
    label,
    placeholder,
    emptyText,
    loadingText,
    picker,
    value,
    disabled,
    onSelect,
    styles,
}: ResourcePickerFieldProps) => {
    const formStyles = useFormStyles();
    const ownStyles = useStyles();
    const classes = useSlotClassNames(
        'resourcePickerField',
        { root: formStyles.labelledField, spinner: ownStyles.spinner, dropdown: formStyles.input },
        styles,
    );
    const isEmpty = picker.status === 'ready' && picker.options.length === 0;
    return (
        <div data-testid={getTestId(`${id}-field`)} className={classes.root}>
            <Label htmlFor={id} required>
                {label}
            </Label>
            {picker.status === 'loading' ? (
                <Spinner
                    data-testid={getTestId(`${id}-loading`)}
                    className={classes.spinner}
                    size="tiny"
                    label={loadingText}
                />
            ) : (
                <Field
                    data-testid={getTestId(`${id}-validation`)}
                    validationState={isEmpty ? 'warning' : 'none'}
                    validationMessage={isEmpty ? emptyText : undefined}
                >
                    <Dropdown
                        button={{ ...testIdProps(getTestId(id)) }}
                        id={id}
                        className={classes.dropdown}
                        aria-label={label}
                        placeholder={placeholder}
                        value={value ?? ''}
                        selectedOptions={value ? [value] : []}
                        disabled={disabled || isEmpty || picker.status === 'error'}
                        onOptionSelect={(_event, data) => onSelect(data.optionValue)}
                    >
                        {picker.options.map((option) => (
                            <Option data-testid={`${getTestId(id)}-option-${option}`} key={option} value={option}>
                                {option}
                            </Option>
                        ))}
                    </Dropdown>
                </Field>
            )}
        </div>
    );
};
