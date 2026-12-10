/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button, Input, Label } from '@fluentui/react-components';
import { CopyRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { type CoreTranslate } from '../../core/index.js';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type CopyableIdFieldStyles } from '../styles/types.js';

export interface LegacyCopyableIdFieldProps {
    t: CoreTranslate;
    id: string;
    label: string;
    value: string;
    styles?: CopyableIdFieldStyles;
}

/** Read-only resource id with a Copy button (delete forms). */
export const LegacyCopyableIdField: React.FunctionComponent<LegacyCopyableIdFieldProps> = ({
    t,
    id,
    label,
    value,
    styles,
}: LegacyCopyableIdFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'copyableIdField',
        { root: formStyles.labelledField, input: formStyles.input },
        styles,
    );
    return (
        <div data-testid={getTestId(`${id}-field`)} className={classes.root}>
            <Label htmlFor={id}>{label}</Label>
            <Input
                input={{ ...testIdProps(getTestId(id)) }}
                id={id}
                className={classes.input}
                readOnly
                value={value}
                aria-label={label}
                contentAfter={
                    <Button
                        data-testid={getTestId(`${id}-copy`)}
                        appearance="transparent"
                        size="small"
                        icon={<CopyRegular />}
                        title={t('common.copy')}
                        aria-label={t('common.copy')}
                        onClick={() => void navigator.clipboard?.writeText(value)}
                    />
                }
            />
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyCopyableIdField} (the classic Data Explorer field); this alias keeps working. */
export const CopyableIdField = LegacyCopyableIdField;
/** @deprecated Use {@link LegacyCopyableIdFieldProps}. */
export type CopyableIdFieldProps = LegacyCopyableIdFieldProps;
