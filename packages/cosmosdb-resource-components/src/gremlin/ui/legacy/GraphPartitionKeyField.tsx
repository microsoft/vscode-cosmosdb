/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Field, InfoLabel, Input } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type GraphPartitionKeyFieldStyles } from '../../../shared/ui/styles/types.js';
import { GRAPH_PARTITION_KEY_PATTERN, GRAPH_PARTITION_KEY_TITLE, type Translate } from '../../core/index.js';

export interface LegacyGraphPartitionKeyFieldProps {
    t: Translate;
    /** As typed; the `/` auto-prefix is applied by the form model. */
    value: string;
    errorMessage?: string;
    onChange(value: string): void;
    /**
     * Native constraint attributes of Data Explorer's input (G3), kept as they are. Defaults are
     * `GRAPH_PARTITION_KEY_PATTERN` and `GRAPH_PARTITION_KEY_TITLE`; pass `""` to drop one, or a localized title.
     */
    pattern?: string;
    title?: string;
    /** Lets the form call `reportValidity()` on the input before it submits (GR15). */
    inputRef?: React.Ref<HTMLInputElement>;
    styles?: GraphPartitionKeyFieldStyles;
}

/**
 * Classic (Data Explorer parity) required single-path "Partition key" input of the New Graph form, with Data Explorer's id, placeholder, accessible
 * name ("Partition key") and native `pattern` / `title`. The input has no native `required`: an empty key is a model
 * error (GR16).
 */
export const LegacyGraphPartitionKeyField: React.FunctionComponent<LegacyGraphPartitionKeyFieldProps> = ({
    t,
    value,
    errorMessage,
    onChange,
    pattern = GRAPH_PARTITION_KEY_PATTERN,
    title = GRAPH_PARTITION_KEY_TITLE,
    inputRef,
    styles,
}: LegacyGraphPartitionKeyFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'graphPartitionKeyField',
        { root: formStyles.labelledField, hint: formStyles.hint, input: formStyles.growInput },
        styles,
    );
    const label = t('addCollectionUtility.partitionKeyLabel');
    return (
        <div data-testid="graph-partition-key-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`add-collection-partition-key-value-label-info`) }}
                data-testid={`add-collection-partition-key-value-label`}
                htmlFor="addCollection-partitionKeyValue"
                required
                info={t('addCollectionUtility.partitionKeyTooltip', { partitionKeyName: label.toLocaleLowerCase() })}
            >
                {label}
            </InfoLabel>
            <Field
                data-testid={`add-collection-partition-key-value-field`}
                validationState={errorMessage ? 'error' : 'none'}
                validationMessage={errorMessage}
            >
                <Input
                    input={{ ...testIdProps('add-collection-partition-key-value') }}
                    id="addCollection-partitionKeyValue"
                    ref={inputRef}
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('addCollectionUtility.partitionKeyPlaceholderDefault')}
                    aria-label={label}
                    pattern={pattern || undefined}
                    title={title || undefined}
                    value={value}
                    onChange={(_event, data) => onChange(data.value)}
                />
            </Field>
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyGraphPartitionKeyField} (the classic Data Explorer field); this alias keeps working. */
export const GraphPartitionKeyField = LegacyGraphPartitionKeyField;
/** @deprecated Use {@link LegacyGraphPartitionKeyFieldProps}. */
export type GraphPartitionKeyFieldProps = LegacyGraphPartitionKeyFieldProps;
