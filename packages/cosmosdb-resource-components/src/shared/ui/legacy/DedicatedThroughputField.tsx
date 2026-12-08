/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Checkbox, InfoLabel } from '@fluentui/react-components';
import * as React from 'react';
import { type CoreTranslate } from '../../core/index.js';
import { testIdProps } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type DedicatedThroughputFieldStyles } from '../styles/types.js';

export interface LegacyDedicatedThroughputFieldProps {
    t: CoreTranslate;
    checked: boolean;
    onChange(checked: boolean): void;
    styles?: DedicatedThroughputFieldStyles;
}

/** "Provision dedicated throughput for this container" (existing shared-throughput database). */
export const LegacyDedicatedThroughputField: React.FunctionComponent<LegacyDedicatedThroughputFieldProps> = ({
    t,
    checked,
    onChange,
    styles,
}: LegacyDedicatedThroughputFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames('dedicatedThroughputField', { root: formStyles.row }, styles);
    const containerLabelLower = t('panel.containerLabel').toLocaleLowerCase();
    return (
        <div data-testid="dedicated-throughput-field-div" className={classes.root}>
            <Checkbox
                input={{ ...testIdProps('provision-dedicated-throughput') }}
                label={t('addCollection.provisionDedicatedThroughput', { collectionName: containerLabelLower })}
                checked={checked}
                onChange={(_event, data) => onChange(!!data.checked)}
            />
            <InfoLabel
                infoButton={{ ...testIdProps(`dedicated-throughput-field-information-info`) }}
                data-testid="dedicated-throughput-field-information"
                aria-label={t('panel.information')}
                info={t('addCollection.provisionDedicatedThroughputTooltip', {
                    collectionName: containerLabelLower,
                    collectionNamePlural: t('panel.containerLabelPlural').toLocaleLowerCase(),
                })}
            />
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyDedicatedThroughputField} (the classic Data Explorer field); this alias keeps working. */
export const DedicatedThroughputField = LegacyDedicatedThroughputField;
/** @deprecated Use {@link LegacyDedicatedThroughputFieldProps}. */
export type DedicatedThroughputFieldProps = LegacyDedicatedThroughputFieldProps;
