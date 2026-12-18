/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { InfoLabel, Input, makeStyles, Text, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { ValidationCallout, type FieldError } from '../layout/ValidationCallout.js';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type NameFieldStyles } from '../styles/types.js';

const describedBy = (...ids: Array<string | false | undefined>): string | undefined =>
    ids.filter(Boolean).join(' ') || undefined;

const useStyles = makeStyles({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    input: { width: '100%' },
    helper: { color: tokens.colorNeutralForeground3 },
});

export interface NameFieldProps {
    id: string;
    label: string;
    info?: string;
    required?: boolean;
    placeholder?: string;
    value: string;
    error?: FieldError;
    /** Non-blocking note, shown as a warning callout when there is no error. */
    warning?: FieldError;
    helper?: string;
    /** Focus the input when it mounts. */
    autoFocus?: boolean;
    /** Sets the native `required` attribute (forms that keep the browser's validation, e.g. the delete confirmation). */
    nativeRequired?: boolean;
    /** `data-test` hook on the input. */
    dataTest?: string;
    /** Asks password managers not to offer autofill. */
    ignorePasswordManagers?: boolean;
    onChange(value: string): void;
    onBlur?(): void;
    inputRef?: React.Ref<HTMLInputElement>;
    styles?: NameFieldStyles;
}

/** Labelled text input with an optional info popover, helper text and an error or warning callout. */
export const NameField: React.FunctionComponent<NameFieldProps> = ({
    id,
    label,
    info,
    required,
    placeholder,
    value,
    error,
    warning,
    helper,
    autoFocus,
    nativeRequired,
    dataTest,
    ignorePasswordManagers,
    onChange,
    onBlur,
    inputRef,
    styles,
}: NameFieldProps) => {
    const classes = useSlotClassNames('nameField', useStyles(), styles);
    const helperId = `${id}-helper`;
    const errorId = `${id}-error`;
    const feedback = error
        ? { ...error, severity: 'error' as const }
        : warning && { ...warning, severity: 'warning' as const };
    return (
        <div data-testid={getTestId(`${id}-field`)} className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`${getTestId(id)}-label-info`) }}
                data-testid={`${getTestId(id)}-label`}
                htmlFor={id}
                required={required}
                info={info}
                weight="semibold"
            >
                {label}
            </InfoLabel>
            <Input
                input={{ ...testIdProps(getTestId(id)) }}
                id={id}
                ref={inputRef}
                className={classes.input}
                autoComplete="off"
                placeholder={placeholder}
                value={value}
                autoFocus={autoFocus}
                required={nativeRequired}
                data-test={dataTest}
                data-lpignore={ignorePasswordManagers ? 'true' : undefined}
                data-1p-ignore={ignorePasswordManagers ? 'true' : undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy(helper && helperId, feedback && errorId)}
                onChange={(_event, data) => onChange(data.value)}
                onBlur={onBlur}
            />
            {helper && (
                <Text data-testid={`${getTestId(id)}-helper`} id={helperId} size={200} className={classes.helper}>
                    {helper}
                </Text>
            )}
            {feedback && (
                <ValidationCallout
                    testId={`${getTestId(id)}-error`}
                    id={errorId}
                    severity={feedback.severity}
                    title={feedback.title}
                    message={feedback.message}
                />
            )}
        </div>
    );
};
