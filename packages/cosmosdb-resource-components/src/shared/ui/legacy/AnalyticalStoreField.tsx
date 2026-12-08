/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InfoLabel, Radio, RadioGroup } from '@fluentui/react-components';
import * as React from 'react';
import { type FormatValues } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type AnalyticalStoreFieldStyles } from '../styles/types.js';

/** The strings this field reads; `/nosql` and `/mongo` both define them. */
export type LegacyAnalyticalStoreFieldStringKey =
    | 'addCollectionUtility.analyticalStoreLabel'
    | 'addCollectionUtility.analyticalStoreTooltip'
    | 'addCollection.on'
    | 'addCollection.off'
    | 'addCollection.enableAnalyticalStore'
    | 'addCollection.disableAnalyticalStore';

export interface LegacyAnalyticalStoreFieldProps {
    t: (key: LegacyAnalyticalStoreFieldStringKey, values?: FormatValues) => string;
    enabled: boolean;
    onChange(enabled: boolean): void;
    styles?: AnalyticalStoreFieldStyles;
}

/** Analytical store On / Off (accounts with Synapse Link). */
export const LegacyAnalyticalStoreField: React.FunctionComponent<LegacyAnalyticalStoreFieldProps> = ({
    t,
    enabled,
    onChange,
    styles,
}: LegacyAnalyticalStoreFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames('analyticalStoreField', { root: formStyles.section }, styles);
    return (
        <div data-testid="analytical-store-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`analytical-store-field-info-label-info`) }}
                data-testid="analytical-store-field-info-label"
                info={t('addCollectionUtility.analyticalStoreTooltip')}
            >
                {t('addCollectionUtility.analyticalStoreLabel')}
            </InfoLabel>
            <RadioGroup
                data-testid="analytical-store-mode"
                layout="horizontal"
                aria-label={t('addCollectionUtility.analyticalStoreLabel')}
                value={enabled ? 'on' : 'off'}
                onChange={(_event, data) => onChange(data.value === 'on')}
            >
                <Radio
                    input={{ ...testIdProps('enable-analytical-store-btn') }}
                    id="enableAnalyticalStoreBtn"
                    value="on"
                    label={t('addCollection.on')}
                    aria-label={t('addCollection.enableAnalyticalStore')}
                />
                <Radio
                    input={{ ...testIdProps('disable-analytical-store-btn') }}
                    id="disableAnalyticalStoreBtn"
                    value="off"
                    label={t('addCollection.off')}
                    aria-label={t('addCollection.disableAnalyticalStore')}
                />
            </RadioGroup>
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyAnalyticalStoreField} (the classic Data Explorer field); this alias keeps working. */
export const AnalyticalStoreField = LegacyAnalyticalStoreField;
/** @deprecated Use {@link LegacyAnalyticalStoreFieldProps}. */
export type AnalyticalStoreFieldProps = LegacyAnalyticalStoreFieldProps;
/** @deprecated Use {@link LegacyAnalyticalStoreFieldStringKey}. */
export type AnalyticalStoreFieldStringKey = LegacyAnalyticalStoreFieldStringKey;
