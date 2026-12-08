/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InfoLabel, Link, Radio, RadioGroup, Text } from '@fluentui/react-components';
import * as React from 'react';
import { type FormatValues } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type IndexingFieldStyles } from '../styles/types.js';

/** The strings this field reads; `/nosql` and `/mongo` both define them. */
export type IndexingFieldStringKey =
    | 'addCollection.indexing'
    | 'addCollection.automatic'
    | 'addCollection.turnOnIndexing'
    | 'addCollection.off'
    | 'addCollection.turnOffIndexing'
    | 'addCollection.indexingOnInfo'
    | 'addCollection.indexingOffInfo'
    | 'common.learnMore';

export interface IndexingFieldProps {
    t: (key: IndexingFieldStringKey, values?: FormatValues) => string;
    enabled: boolean;
    onChange(enabled: boolean): void;
    styles?: IndexingFieldStyles;
}

/** Automatic / Off indexing choice (shown only where Data Explorer shows it). */
export const IndexingField: React.FunctionComponent<IndexingFieldProps> = ({
    t,
    enabled,
    onChange,
    styles,
}: IndexingFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames('indexingField', { root: formStyles.section }, styles);
    return (
        <div data-testid="indexing-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`indexing-field-info-label-info`) }}
                data-testid="indexing-field-info-label"
                required
            >
                {t('addCollection.indexing')}
            </InfoLabel>
            <RadioGroup
                data-testid="indexing-mode"
                layout="horizontal"
                aria-label={t('addCollection.indexing')}
                value={enabled ? 'on' : 'off'}
                onChange={(_event, data) => onChange(data.value === 'on')}
            >
                <Radio
                    input={{ ...testIdProps('indexing-on') }}
                    value="on"
                    label={t('addCollection.automatic')}
                    aria-label={t('addCollection.turnOnIndexing')}
                />
                <Radio
                    input={{ ...testIdProps('indexing-off') }}
                    value="off"
                    label={t('addCollection.off')}
                    aria-label={t('addCollection.turnOffIndexing')}
                />
            </RadioGroup>
            <Text data-testid="indexing-field-text" size={200}>
                {enabled ? t('addCollection.indexingOnInfo') : t('addCollection.indexingOffInfo')}{' '}
                <Link
                    data-testid="indexing-field-link"
                    href="https://aka.ms/cosmos-indexing-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    {t('common.learnMore')}
                </Link>
            </Text>
        </div>
    );
};
