/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Checkbox, makeStyles, Text, tokens, useId } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type CheckboxFieldStyles } from '../styles/types.js';

const useStyles = makeStyles({
    root: { alignItems: 'flex-start' },
    description: { display: 'block', color: tokens.colorNeutralForeground1 },
});

export interface CheckboxFieldProps {
    id?: string;
    label: string;
    description?: string;
    checked: boolean;
    onChange(checked: boolean): void;
    styles?: CheckboxFieldStyles;
}

/** Checkbox with a bold label and a description line ("Analytical store"). */
export const CheckboxField: React.FunctionComponent<CheckboxFieldProps> = ({
    id,
    label,
    description,
    checked,
    onChange,
    styles,
}: CheckboxFieldProps) => {
    const classes = useSlotClassNames('checkboxField', useStyles(), styles);
    // The label is only associated with the input through its id.
    const inputId = useId('checkbox-field', id);
    return (
        <Checkbox
            input={{ ...testIdProps(getTestId(id ?? 'checkbox-field')) }}
            id={inputId}
            className={classes.root}
            checked={checked}
            onChange={(_event, data) => onChange(data.checked === true)}
            label={
                <span>
                    <Text data-testid="checkbox-field-text" weight="semibold" size={200} block>
                        {label}
                    </Text>
                    {description && (
                        <Text data-testid="checkbox-field-description" size={200} className={classes.description}>
                            {description}
                        </Text>
                    )}
                </span>
            }
        />
    );
};
