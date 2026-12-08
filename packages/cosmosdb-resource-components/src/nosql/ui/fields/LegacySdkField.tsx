/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Checkbox, Link, Text } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type LegacySdkFieldStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface LegacySdkFieldProps {
    t: Translate;
    /** Hash v1 partition keys (no hierarchical keys, no large partition keys). */
    checked: boolean;
    onChange(checked: boolean): void;
    styles?: LegacySdkFieldStyles;
}

/** Content of the Advanced section: "My application uses an older Cosmos .NET or Java SDK version". */
export const LegacySdkField: React.FunctionComponent<LegacySdkFieldProps> = ({
    t,
    checked,
    onChange,
    styles,
}: LegacySdkFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames('legacySdkField', { root: formStyles.section }, styles);
    return (
        <div
            data-testid="collapsible-advanced-section-content"
            id="collapsibleAdvancedSectionContent"
            className={classes.root}
        >
            <Checkbox
                input={{ ...testIdProps('legacy-sdk') }}
                label={t('addCollection.legacySdkCheckbox')}
                checked={checked}
                onChange={(_event, data) => onChange(!!data.checked)}
            />
            <Text data-testid="legacy-sdk-field-text" size={200}>
                {t('addCollection.legacySdkInfo')}{' '}
                <Link
                    data-testid="legacy-sdk-field-link"
                    href="https://aka.ms/cosmos-large-pk"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    {t('common.learnMore')}
                </Link>
            </Text>
        </div>
    );
};
