/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Checkbox, InfoLabel } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type WildcardIndexFieldStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface LegacyWildcardIndexFieldProps {
    t: Translate;
    checked: boolean;
    onChange(checked: boolean): void;
    styles?: WildcardIndexFieldStyles;
}

/**
 * Content of the Advanced section for MongoDB: "Indexing" with "Create a Wildcard Index on all fields". Shown only with
 * `EnableMongo` and without `EnableMongo16MBDocumentSupport`, as in Data Explorer.
 */
export const LegacyWildcardIndexField: React.FunctionComponent<LegacyWildcardIndexFieldProps> = ({
    t,
    checked,
    onChange,
    styles,
}: LegacyWildcardIndexFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames('wildcardIndexField', { root: formStyles.section }, styles);
    return (
        <div data-testid="wildcard-index-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`wildcard-index-field-info-label-info`) }}
                data-testid="wildcard-index-field-info-label"
                required
                info={t('addCollection.mongoIndexingTooltip')}
            >
                {t('addCollection.indexing')}
            </InfoLabel>
            <Checkbox
                input={{ ...testIdProps('create-wildcard-index') }}
                label={t('addCollection.createWildcardIndex')}
                checked={checked}
                onChange={(_event, data) => onChange(!!data.checked)}
            />
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyWildcardIndexField} (the classic Data Explorer field); this alias keeps working. */
export const WildcardIndexField = LegacyWildcardIndexField;
/** @deprecated Use {@link LegacyWildcardIndexFieldProps}. */
export type WildcardIndexFieldProps = LegacyWildcardIndexFieldProps;
