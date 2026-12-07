/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Field, InfoLabel, Input } from '@fluentui/react-components';
import * as React from 'react';
import { type CoreTranslate } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type DatabaseIdFieldStyles } from '../styles/types.js';

export interface LegacyDatabaseIdFieldProps {
    t: CoreTranslate;
    value: string;
    errorMessage?: string;
    /** Non-blocking note shown with the warning style when there is no error. */
    warningMessage?: string;
    /** Focus the input when it mounts (Data Explorer's New Database panel does). */
    autoFocus?: boolean;
    onChange(value: string): void;
    styles?: DatabaseIdFieldStyles;
}

/** Required database (or keyspace) id input of the New Database / New Keyspace form. */
export const LegacyDatabaseIdField: React.FunctionComponent<LegacyDatabaseIdFieldProps> = ({
    t,
    value,
    errorMessage,
    warningMessage,
    autoFocus,
    onChange,
    styles,
}: LegacyDatabaseIdFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'databaseIdField',
        { root: formStyles.labelledField, input: formStyles.input },
        styles,
    );
    const databaseLabel = t('addDatabase.databaseLabelLower');
    return (
        <div data-testid="database-id-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`database-id-label-info`) }}
                data-testid={`database-id-label`}
                htmlFor="database-id"
                required
                info={t('addDatabase.databaseTooltip', {
                    databaseLabel,
                    collectionsLabel: t('addDatabase.collectionsLabelLower'),
                })}
            >
                {t('addDatabase.databaseIdLabel')}
            </InfoLabel>
            <Field
                data-testid={`database-id-field`}
                required
                validationState={errorMessage ? 'error' : warningMessage ? 'warning' : 'none'}
                validationMessage={errorMessage ?? warningMessage}
            >
                <Input
                    input={{ ...testIdProps('database-id') }}
                    id="database-id"
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('addDatabase.databaseIdPlaceholder', { databaseLabel })}
                    value={value}
                    autoFocus={autoFocus}
                    onChange={(_event, data) => onChange(data.value)}
                    // Password managers have been seen offering to autofill this field.
                    data-lpignore="true"
                    data-1p-ignore="true"
                />
            </Field>
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyDatabaseIdField} (the classic Data Explorer field); this alias keeps working. */
export const DatabaseIdField = LegacyDatabaseIdField;
/** @deprecated Use {@link LegacyDatabaseIdFieldProps}. */
export type DatabaseIdFieldProps = LegacyDatabaseIdFieldProps;
