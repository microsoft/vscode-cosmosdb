/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import {
    Dropdown,
    InfoLabel,
    Input,
    makeStyles,
    Option,
    Radio,
    RadioGroup,
    tokens,
    useId,
} from '@fluentui/react-components';
import * as React from 'react';
import { type FormatValues } from '../../core/index.js';
import { ValidationCallout, type FieldError } from '../layout/ValidationCallout.js';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type DatabaseFieldStyles } from '../styles/types.js';

/** The strings {@link DatabaseField} reads. */
export type DatabaseFieldStringKey =
    | 'setup.databaseName'
    | 'setup.databaseNameTooltip'
    | 'setup.databaseNamePlaceholder'
    | 'addCollection.createNew'
    | 'addCollection.useExisting'
    | 'addCollection.createNewDatabaseAriaLabel'
    | 'addCollection.useExistingDatabaseAriaLabel'
    | 'addCollection.chooseExistingDatabase';

export interface DatabaseFieldProps {
    t: (key: DatabaseFieldStringKey, values?: FormatValues) => string;
    mode: 'new' | 'existing';
    newDatabaseId: string;
    selectedDatabaseId: string;
    databases: ReadonlyArray<{ id: string }>;
    error?: FieldError;
    /** Non-blocking note (e.g. a CQL naming warning), shown as a warning callout when there is no error. */
    warning?: FieldError;
    /** Focus the name input (or the existing-database dropdown) when it mounts. */
    autoFocus?: boolean;
    onModeChange(mode: 'new' | 'existing'): void;
    onNewDatabaseIdChange(value: string): void;
    onSelectDatabase(databaseId: string): void;
    onBlur?(): void;
    inputRef?: React.Ref<HTMLInputElement | HTMLButtonElement>;
    styles?: DatabaseFieldStyles;
}

const useStyles = makeStyles({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    radios: { marginLeft: `calc(-1 * ${tokens.spacingHorizontalS})` },
    input: { width: '100%' },
});

/** "Database name" with Create new / Use existing, in the "Recommended setup" design. Keeps Data Explorer's element ids. */
export const DatabaseField: React.FunctionComponent<DatabaseFieldProps> = ({
    t,
    mode,
    newDatabaseId,
    selectedDatabaseId,
    databases,
    error,
    warning,
    autoFocus,
    onModeChange,
    onNewDatabaseIdChange,
    onSelectDatabase,
    onBlur,
    inputRef,
    styles,
}: DatabaseFieldProps) => {
    const classes = useSlotClassNames('databaseField', useStyles(), styles);
    const labelId = useId('database-label');
    const controlId = mode === 'new' ? 'newDatabaseId' : 'existingDatabaseId';
    const errorId = `${controlId}-error`;
    const feedback = error
        ? { ...error, severity: 'error' as const }
        : warning && { ...warning, severity: 'warning' as const };
    return (
        <div data-testid="database-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`database-label-info`) }}
                data-testid="database-label"
                id={labelId}
                htmlFor={controlId}
                required
                info={t('setup.databaseNameTooltip')}
                weight="semibold"
            >
                {t('setup.databaseName')}
            </InfoLabel>
            <RadioGroup
                data-testid="database-mode"
                className={classes.radios}
                layout="horizontal"
                aria-labelledby={labelId}
                value={mode}
                onChange={(_event, data) => onModeChange(data.value === 'existing' ? 'existing' : 'new')}
            >
                <Radio
                    input={{ ...testIdProps('database-create-new') }}
                    id="databaseCreateNew"
                    value="new"
                    label={t('addCollection.createNew')}
                    aria-label={t('addCollection.createNewDatabaseAriaLabel')}
                />
                <Radio
                    input={{ ...testIdProps('database-use-existing') }}
                    id="databaseUseExisting"
                    value="existing"
                    label={t('addCollection.useExisting')}
                    aria-label={t('addCollection.useExistingDatabaseAriaLabel')}
                />
            </RadioGroup>
            {mode === 'new' ? (
                <Input
                    input={{ ...testIdProps('new-database-id') }}
                    id="newDatabaseId"
                    ref={inputRef as React.Ref<HTMLInputElement>}
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('setup.databaseNamePlaceholder')}
                    value={newDatabaseId}
                    autoFocus={autoFocus}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={feedback ? errorId : undefined}
                    onChange={(_event, data) => onNewDatabaseIdChange(data.value)}
                    onBlur={onBlur}
                />
            ) : (
                <Dropdown
                    button={{ ...testIdProps('existing-database-id') }}
                    id="existingDatabaseId"
                    ref={inputRef as React.Ref<HTMLButtonElement>}
                    className={classes.input}
                    aria-labelledby={labelId}
                    placeholder={t('addCollection.chooseExistingDatabase')}
                    value={selectedDatabaseId}
                    selectedOptions={selectedDatabaseId ? [selectedDatabaseId] : []}
                    autoFocus={autoFocus}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={feedback ? errorId : undefined}
                    onOptionSelect={(_event, data) => data.optionValue && onSelectDatabase(data.optionValue)}
                >
                    {databases.map((database) => (
                        <Option
                            data-testid={`existing-database-id-option-${database.id}`}
                            key={database.id}
                            value={database.id}
                        >
                            {database.id}
                        </Option>
                    ))}
                </Dropdown>
            )}
            {feedback && (
                <ValidationCallout
                    testId={`${getTestId(controlId)}-error`}
                    id={errorId}
                    severity={feedback.severity}
                    title={feedback.title}
                    message={feedback.message}
                />
            )}
        </div>
    );
};
