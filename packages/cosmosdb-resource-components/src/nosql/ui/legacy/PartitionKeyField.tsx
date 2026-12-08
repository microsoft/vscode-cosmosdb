/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Button,
    Field,
    InfoLabel,
    Input,
    Link,
    makeStyles,
    mergeClasses,
    Text,
    tokens,
} from '@fluentui/react-components';
import { AddRegular, DeleteRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type LegacyPartitionKeyFieldStyles } from '../../../shared/ui/styles/types.js';
import { Links, type Translate } from '../../core/index.js';

export interface LegacyPartitionKeyFieldProps {
    t: Translate;
    /** First entry is the partition key; the rest are hierarchical sub-partition keys. */
    paths: string[];
    /** Error per path, same order as `paths`. */
    errorMessages: Array<string | undefined>;
    /** Shows Data Explorer's "default partition key" subtext. */
    showDefaultSubtext: boolean;
    /** False hides "Add hierarchical partition key" (legacy-SDK hash v1). */
    allowSubPartitionKeys: boolean;
    canAddPath: boolean;
    onPathChange(index: number, value: string): void;
    onAddPath(): void;
    onRemovePath(index: number): void;
    styles?: LegacyPartitionKeyFieldStyles;
}

const useStyles = makeStyles({
    subKey: { paddingLeft: tokens.spacingHorizontalXL },
});

/** Partition key with up to two hierarchical sub-partition keys. */
export const LegacyPartitionKeyField: React.FunctionComponent<LegacyPartitionKeyFieldProps> = ({
    t,
    paths,
    errorMessages,
    showDefaultSubtext,
    allowSubPartitionKeys,
    canAddPath,
    onPathChange,
    onAddPath,
    onRemovePath,
    styles,
}: LegacyPartitionKeyFieldProps) => {
    const formStyles = useFormStyles();
    const ownStyles = useStyles();
    const classes = useSlotClassNames(
        'legacyPartitionKeyField',
        {
            root: formStyles.section,
            hint: formStyles.hint,
            input: formStyles.growInput,
            subKeyRow: mergeClasses(formStyles.row, ownStyles.subKey),
            addButton: formStyles.addButton,
        },
        styles,
    );
    const partitionKeyName = t('addCollectionUtility.partitionKeyLabel');
    const [partitionKey, ...subPartitionKeys] = paths;
    const subPartitionKeyPlaceholders = [
        t('addCollectionUtility.partitionKeyPlaceholderSecond'),
        t('addCollectionUtility.partitionKeyPlaceholderThird'),
    ];
    return (
        <div data-testid="partition-key-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`add-collection-partition-key-value-label-info`) }}
                data-testid={`add-collection-partition-key-value-label`}
                htmlFor="addCollection-partitionKeyValue"
                required
                info={
                    t('addCollectionUtility.partitionKeyTooltip', {
                        partitionKeyName: partitionKeyName.toLocaleLowerCase(),
                    }) + t('addCollectionUtility.partitionKeyTooltipSqlSuffix')
                }
            >
                {partitionKeyName}
            </InfoLabel>
            {showDefaultSubtext && (
                <Text data-testid="partition-key-field-hint" size={200} className={classes.hint}>
                    {t('addCollectionUtility.partitionKeySubtext')}
                </Text>
            )}
            <Field
                data-testid={`add-collection-partition-key-value-field`}
                validationState={errorMessages[0] ? 'error' : 'none'}
                validationMessage={errorMessages[0]}
            >
                <Input
                    input={{ ...testIdProps('add-collection-partition-key-value') }}
                    id="addCollection-partitionKeyValue"
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('addCollectionUtility.partitionKeyPlaceholderFirst')}
                    aria-label={partitionKeyName}
                    value={partitionKey}
                    onChange={(_event, data) => onPathChange(0, data.value)}
                />
            </Field>
            {subPartitionKeys.map((subPartitionKey, index) => {
                const error = errorMessages[index + 1];
                return (
                    <div key={`subPartitionKey${index}`} className={classes.subKeyRow}>
                        <Field
                            data-testid={`add-collection-sub-partition-key-value-${index + 1}-field`}
                            className={classes.input}
                            validationState={error ? 'error' : 'none'}
                            validationMessage={error}
                        >
                            <Input
                                input={{ ...testIdProps(`add-collection-sub-partition-key-value-${index + 1}`) }}
                                id={`addCollection-subPartitionKeyValue-${index + 1}`}
                                autoComplete="off"
                                aria-label={partitionKeyName}
                                placeholder={subPartitionKeyPlaceholders[index]}
                                value={subPartitionKey}
                                onChange={(_event, data) => onPathChange(index + 1, data.value)}
                            />
                        </Field>
                        <Button
                            data-testid={`partition-key-remove-level-${index + 1}`}
                            appearance="subtle"
                            icon={<DeleteRegular />}
                            aria-label={t('common.delete')}
                            onClick={() => onRemovePath(index + 1)}
                        />
                    </div>
                );
            })}
            {allowSubPartitionKeys && (
                <Button
                    data-testid="partition-key-add-level"
                    className={classes.addButton}
                    icon={<AddRegular />}
                    disabled={!canAddPath}
                    onClick={onAddPath}
                >
                    {t('addCollection.addPartitionKey')}
                </Button>
            )}
            {subPartitionKeys.length > 0 && (
                <Text data-testid="partition-key-field-text-2" size={200}>
                    {t('addCollection.hierarchicalPartitionKeyInfo')}{' '}
                    <Link
                        data-testid="partition-key-field-link"
                        href={Links.hierarchicalPartitioning}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        {t('common.learnMore')}
                    </Link>
                </Text>
            )}
        </div>
    );
};

/** @deprecated Renamed to {@link LegacyPartitionKeyField} (the classic Data Explorer field); this alias keeps working. */
export const PartitionKeyField = LegacyPartitionKeyField;
/** @deprecated Use {@link LegacyPartitionKeyFieldProps}. */
export type PartitionKeyFieldProps = LegacyPartitionKeyFieldProps;
