/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Dropdown, Field, InfoLabel, Input, Option, Radio, RadioGroup } from '@fluentui/react-components';
import * as React from 'react';
import { type CoreTranslate } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type DatabaseSelectFieldStyles } from '../styles/types.js';

export interface LegacyDatabaseSelectFieldProps {
    t: CoreTranslate;
    mode: 'new' | 'existing';
    newDatabaseId: string;
    selectedDatabaseId: string;
    databases: ReadonlyArray<{ id: string }>;
    /** Shown under the new-database input. */
    errorMessage?: string;
    /** Non-blocking note under the new-database input, shown with the warning style when there is no error. */
    warningMessage?: string;
    onModeChange(mode: 'new' | 'existing'): void;
    onNewDatabaseIdChange(value: string): void;
    onSelectDatabase(databaseId: string): void;
    /** Focus the new-database input when it mounts (Data Explorer's Add Table panel does). */
    autoFocus?: boolean;
    styles?: DatabaseSelectFieldStyles;
}

/** "Database id" (or "Keyspace name") with Create new / Use existing, as in Data Explorer's New Container panel. */
export const LegacyDatabaseSelectField: React.FunctionComponent<LegacyDatabaseSelectFieldProps> = ({
    t,
    mode,
    newDatabaseId,
    selectedDatabaseId,
    databases,
    errorMessage,
    warningMessage,
    onModeChange,
    onNewDatabaseIdChange,
    onSelectDatabase,
    autoFocus,
    styles,
}: LegacyDatabaseSelectFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'databaseSelectField',
        { root: formStyles.section, input: formStyles.growInput },
        styles,
    );
    const databaseLabel = t('addCollection.databaseFieldLabelId');
    const containersLabelLower = t('panel.containerLabelPlural').toLocaleLowerCase();
    return (
        <div data-testid="database-select-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`database-select-field-info-label-info`) }}
                data-testid="database-select-field-info-label"
                required
                info={t('addCollection.databaseTooltip', { collectionName: containersLabelLower })}
            >
                {databaseLabel}
            </InfoLabel>
            <RadioGroup
                data-testid="database-mode"
                layout="horizontal"
                aria-label={databaseLabel}
                value={mode}
                onChange={(_event, data) => onModeChange(data.value as 'new' | 'existing')}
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
                <Field
                    data-testid={`new-database-id-field`}
                    validationState={errorMessage ? 'error' : warningMessage ? 'warning' : 'none'}
                    validationMessage={errorMessage ?? warningMessage}
                >
                    <Input
                        input={{ ...testIdProps('new-database-id') }}
                        id="newDatabaseId"
                        className={classes.input}
                        autoComplete="off"
                        placeholder={t('addCollection.newDatabaseIdPlaceholder')}
                        aria-label={t('addCollection.newDatabaseIdAriaLabel')}
                        value={newDatabaseId}
                        autoFocus={autoFocus}
                        onChange={(_event, data) => onNewDatabaseIdChange(data.value)}
                    />
                </Field>
            ) : (
                <Dropdown
                    button={{ ...testIdProps('existing-database-id') }}
                    id="existingDatabaseId"
                    className={classes.input}
                    aria-label={t('addCollection.chooseExistingDatabase')}
                    placeholder={t('addCollection.chooseExistingDatabase')}
                    value={selectedDatabaseId}
                    selectedOptions={selectedDatabaseId ? [selectedDatabaseId] : []}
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
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyDatabaseSelectField} (the classic Data Explorer field); this alias keeps working. */
export const DatabaseSelectField = LegacyDatabaseSelectField;
/** @deprecated Use {@link LegacyDatabaseSelectFieldProps}. */
export type DatabaseSelectFieldProps = LegacyDatabaseSelectFieldProps;
