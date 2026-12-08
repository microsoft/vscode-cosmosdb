/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button, InfoLabel, Input } from '@fluentui/react-components';
import { AddRegular, DeleteRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type LegacyUniqueKeysFieldStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface LegacyUniqueKeysFieldProps {
    t: Translate;
    keys: string[];
    onKeyChange(index: number, value: string): void;
    onAddKey(): void;
    onRemoveKey(index: number): void;
    styles?: LegacyUniqueKeysFieldStyles;
}

/** Unique keys: one comma-separated path list per row. */
export const LegacyUniqueKeysField: React.FunctionComponent<LegacyUniqueKeysFieldProps> = ({
    t,
    keys,
    onKeyChange,
    onAddKey,
    onRemoveKey,
    styles,
}: LegacyUniqueKeysFieldProps) => {
    const formStyles = useFormStyles();
    const classes = useSlotClassNames(
        'legacyUniqueKeysField',
        { root: formStyles.section, row: formStyles.row, input: formStyles.growInput, addButton: formStyles.addButton },
        styles,
    );
    return (
        <div data-testid="unique-keys-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`unique-keys-field-info-label-info`) }}
                data-testid="unique-keys-field-info-label"
                info={t('addCollectionUtility.uniqueKeysTooltip')}
            >
                {t('addCollectionUtility.uniqueKeysLabel')}
            </InfoLabel>
            {keys.map((uniqueKey, index) => (
                <div key={`uniqueKey${index}`} className={classes.row}>
                    <Input
                        input={{ ...testIdProps(`unique-key-${index}`) }}
                        className={classes.input}
                        autoComplete="off"
                        aria-label={t('addCollectionUtility.uniqueKeysLabel')}
                        placeholder={t('addCollection.uniqueKeysPlaceholderSql')}
                        value={uniqueKey}
                        onChange={(_event, data) => onKeyChange(index, data.value)}
                    />
                    <Button
                        data-testid={`unique-key-remove-${index}`}
                        appearance="subtle"
                        icon={<DeleteRegular />}
                        aria-label={t('common.delete')}
                        onClick={() => onRemoveKey(index)}
                    />
                </div>
            ))}
            <Button
                data-testid="unique-key-add"
                className={classes.addButton}
                appearance="subtle"
                icon={<AddRegular />}
                onClick={onAddKey}
            >
                {t('addCollection.addUniqueKey')}
            </Button>
        </div>
    );
};
