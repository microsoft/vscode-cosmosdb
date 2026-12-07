/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Field, InfoLabel, Input } from '@fluentui/react-components';
import * as React from 'react';
import { type FormatValues } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type ContainerIdFieldStyles } from '../styles/types.js';

/** The strings this field reads; `/nosql` and `/mongo` both define them. */
export type LegacyContainerIdFieldStringKey =
    | 'panel.containerLabel'
    | 'addCollection.collectionIdTooltip'
    | 'addCollection.collectionIdLabel'
    | 'addCollection.collectionIdPlaceholder'
    | 'addCollection.collectionIdAriaLabel';

export interface LegacyContainerIdFieldProps {
    t: (key: LegacyContainerIdFieldStringKey, values?: FormatValues) => string;
    value: string;
    errorMessage?: string;
    onChange(value: string): void;
    styles?: ContainerIdFieldStyles;
}

/** Required container (`/nosql`) or collection (`/mongo`) id input. */
export const LegacyContainerIdField: React.FunctionComponent<LegacyContainerIdFieldProps> = ({
    t,
    value,
    errorMessage,
    onChange,
    styles,
}: LegacyContainerIdFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'containerIdField',
        { root: formStyles.labelledField, input: formStyles.growInput },
        styles,
    );
    const containerLabel = t('panel.containerLabel');
    return (
        <div data-testid="container-id-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`collection-id-label-info`) }}
                data-testid={`collection-id-label`}
                htmlFor="collectionId"
                required
                info={t('addCollection.collectionIdTooltip', { collectionName: containerLabel.toLocaleLowerCase() })}
            >
                {t('addCollection.collectionIdLabel', { collectionName: containerLabel })}
            </InfoLabel>
            <Field
                data-testid={`collection-id-field`}
                validationState={errorMessage ? 'error' : 'none'}
                validationMessage={errorMessage}
            >
                <Input
                    input={{ ...testIdProps('collection-id') }}
                    id="collectionId"
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('addCollection.collectionIdPlaceholder', { collectionName: containerLabel })}
                    // Data Explorer's accessible name ("Container id, Example Container1" / "Collection id, Example
                    // Collection1"), used by its Playwright tests.
                    aria-label={t('addCollection.collectionIdAriaLabel', { collectionName: containerLabel })}
                    value={value}
                    onChange={(_event, data) => onChange(data.value)}
                />
            </Field>
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyContainerIdField} (the classic Data Explorer field); this alias keeps working. */
export const ContainerIdField = LegacyContainerIdField;
/** @deprecated Use {@link LegacyContainerIdFieldProps}. */
export type ContainerIdFieldProps = LegacyContainerIdFieldProps;
/** @deprecated Use {@link LegacyContainerIdFieldStringKey}. */
export type ContainerIdFieldStringKey = LegacyContainerIdFieldStringKey;
