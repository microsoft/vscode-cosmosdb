/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Field, InfoLabel, Input, Text } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type ShardKeyFieldStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface LegacyShardKeyFieldProps {
    t: Translate;
    /** As typed. Data Explorer adds no leading `/` for Mongo and sends nested paths (`address.zip`) unchanged. */
    value: string;
    /** Shows "For small workloads, the item ID is a suitable choice..." (Data Explorer's `partitionKeyDefault` flag). */
    showDefaultSubtext?: boolean;
    errorMessage?: string;
    onChange(value: string): void;
    styles?: ShardKeyFieldStyles;
}

/** Required "Shard key" input, with Data Explorer's id, placeholder and accessible name ("Shard key"). */
export const LegacyShardKeyField: React.FunctionComponent<LegacyShardKeyFieldProps> = ({
    t,
    value,
    showDefaultSubtext,
    errorMessage,
    onChange,
    styles,
}: LegacyShardKeyFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'shardKeyField',
        { root: formStyles.labelledField, hint: formStyles.hint, input: formStyles.growInput },
        styles,
    );
    const label = t('addCollectionUtility.shardKeyLabel');
    return (
        <div data-testid="shard-key-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`add-collection-partition-key-value-label-info`) }}
                data-testid={`add-collection-partition-key-value-label`}
                htmlFor="addCollection-partitionKeyValue"
                required
                info={t('addCollectionUtility.shardKeyTooltip')}
            >
                {label}
            </InfoLabel>
            {showDefaultSubtext && (
                <Text data-testid="shard-key-field-hint" size={200} className={classes.hint}>
                    {t('addCollectionUtility.partitionKeySubtext')}
                </Text>
            )}
            <Field
                data-testid={`add-collection-partition-key-value-field`}
                validationState={errorMessage ? 'error' : 'none'}
                validationMessage={errorMessage}
            >
                <Input
                    input={{ ...testIdProps('add-collection-partition-key-value') }}
                    id="addCollection-partitionKeyValue"
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('addCollectionUtility.shardKeyPlaceholder')}
                    aria-label={label}
                    value={value}
                    onChange={(_event, data) => onChange(data.value)}
                />
            </Field>
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyShardKeyField} (the classic Data Explorer field); this alias keeps working. */
export const ShardKeyField = LegacyShardKeyField;
/** @deprecated Use {@link LegacyShardKeyFieldProps}. */
export type ShardKeyFieldProps = LegacyShardKeyFieldProps;
