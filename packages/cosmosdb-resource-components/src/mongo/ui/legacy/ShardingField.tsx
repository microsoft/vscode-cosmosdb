/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InfoLabel, Radio, RadioGroup } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type ShardingFieldStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface LegacyShardingFieldProps {
    t: Translate;
    isSharded: boolean;
    onChange(isSharded: boolean): void;
    styles?: ShardingFieldStyles;
}

/**
 * "Sharding": Unsharded (20GB limit) / Sharded, with Data Explorer's element ids and accessible names. Shown only where
 * Data Explorer shows it (`EnableMongo`, or the `enableFixedCollectionWithSharedThroughput` flag).
 */
export const LegacyShardingField: React.FunctionComponent<LegacyShardingFieldProps> = ({
    t,
    isSharded,
    onChange,
    styles,
}: LegacyShardingFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames('shardingField', { root: formStyles.section }, styles);
    return (
        <div data-testid="sharding-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`sharding-field-info-label-info`) }}
                data-testid="sharding-field-info-label"
                required
                info={t('addCollection.shardingTooltip')}
            >
                {t('addCollection.sharding')}
            </InfoLabel>
            <RadioGroup
                data-testid="sharding-mode"
                layout="horizontal"
                aria-label={t('addCollection.sharding')}
                value={isSharded ? 'sharded' : 'unsharded'}
                onChange={(_event, data) => onChange(data.value === 'sharded')}
            >
                <Radio
                    input={{ ...testIdProps('unsharded-option') }}
                    id="unshardedOption"
                    value="unsharded"
                    label={t('addCollection.unshardedLabel')}
                    aria-label={t('addCollection.unsharded')}
                />
                <Radio
                    input={{ ...testIdProps('sharded-option') }}
                    id="shardedOption"
                    value="sharded"
                    label={t('addCollection.sharded')}
                    aria-label={t('addCollection.sharded')}
                />
            </RadioGroup>
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyShardingField} (the classic Data Explorer field); this alias keeps working. */
export const ShardingField = LegacyShardingField;
/** @deprecated Use {@link LegacyShardingFieldProps}. */
export type ShardingFieldProps = LegacyShardingFieldProps;
