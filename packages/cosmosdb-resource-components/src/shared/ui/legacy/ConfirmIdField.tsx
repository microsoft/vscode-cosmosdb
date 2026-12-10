/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Input, Label } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type ConfirmIdFieldStyles } from '../styles/types.js';

export interface LegacyConfirmIdFieldProps {
    id: string;
    /** Prompt, e.g. "Confirm by typing the Database id (name)". */
    label: string;
    value: string;
    dataTest?: string;
    autoFocus: boolean;
    onChange(value: string): void;
    styles?: ConfirmIdFieldStyles;
}

/** Required type-to-confirm input of the delete forms. */
export const LegacyConfirmIdField: React.FunctionComponent<LegacyConfirmIdFieldProps> = ({
    id,
    label,
    value,
    dataTest,
    autoFocus,
    onChange,
    styles,
}: LegacyConfirmIdFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'confirmIdField',
        { root: formStyles.labelledField, input: formStyles.input },
        styles,
    );
    return (
        <div data-testid={getTestId(`${id}-field`)} className={classes.root}>
            <Label htmlFor={id} required>
                {label}
            </Label>
            <Input
                input={{ ...testIdProps(getTestId(id)) }}
                id={id}
                data-test={dataTest}
                className={classes.input}
                required
                autoFocus={autoFocus}
                autoComplete="off"
                aria-label={label}
                value={value}
                onChange={(_event, data) => onChange(data.value)}
            />
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyConfirmIdField} (the classic Data Explorer field); this alias keeps working. */
export const ConfirmIdField = LegacyConfirmIdField;
/** @deprecated Use {@link LegacyConfirmIdFieldProps}. */
export type ConfirmIdFieldProps = LegacyConfirmIdFieldProps;
