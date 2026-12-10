/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button, InfoLabel, Input, makeStyles, Text, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type UniqueKeysFieldSlot, type UniqueKeysFieldStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface UniqueKeysFieldProps {
    t: Translate;
    keys: string[];
    onKeyChange(index: number, value: string): void;
    onAddKey(): void;
    onRemoveKey(index: number): void;
    styles?: UniqueKeysFieldStyles;
}

const useStyles = makeStyles<UniqueKeysFieldSlot>({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    row: { display: 'flex', alignItems: 'center', columnGap: tokens.spacingHorizontalS },
    input: { flexGrow: 1, minWidth: 0 },
    helper: { color: tokens.colorNeutralForeground3 },
    addButton: { alignSelf: 'flex-start', paddingLeft: 0, paddingRight: 0, minWidth: 0 },
});

/**
 * "Unique key path" in the New Container design, with multiple keys. The first input is always visible but only enters the
 * form state once it has text, so an untouched field still submits no unique key policy.
 */
export const UniqueKeysField: React.FunctionComponent<UniqueKeysFieldProps> = ({
    t,
    keys,
    onKeyChange,
    onAddKey,
    onRemoveKey,
    styles,
}: UniqueKeysFieldProps) => {
    const classes = useSlotClassNames('uniqueKeysField', useStyles(), styles);
    const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
    const [focusIndex, setFocusIndex] = React.useState<number>();
    const rows = keys.length ? keys : [''];
    const helperId = 'uniqueKey-helper';

    React.useEffect(() => {
        if (focusIndex !== undefined) {
            inputRefs.current[focusIndex]?.focus();
            setFocusIndex(undefined);
        }
    }, [focusIndex]);

    const change = (index: number, value: string): void => {
        if (keys.length === 0) {
            if (!value) {
                return;
            }
            onAddKey();
        } else if (keys.length === 1 && index === 0 && !value) {
            // Back to the untouched state: no unique key policy is submitted.
            onRemoveKey(0);
            return;
        }
        onKeyChange(index, value);
    };

    return (
        <div data-testid="unique-keys-field-div" className={classes.root}>
            <InfoLabel
                infoButton={{ ...testIdProps(`unique-key-0-label-info`) }}
                data-testid={`unique-key-0-label`}
                htmlFor="uniqueKey-0"
                weight="semibold"
                info={t('createContainer.uniqueKeyTooltip')}
            >
                {t('createContainer.uniqueKeyPath')}
            </InfoLabel>
            {rows.map((value, index) => (
                <React.Fragment key={`uniqueKey${index}`}>
                    <div className={classes.row}>
                        <Input
                            input={{ ...testIdProps(`unique-key-${index}`) }}
                            id={`uniqueKey-${index}`}
                            ref={(element) => {
                                inputRefs.current[index] = element;
                            }}
                            className={classes.input}
                            autoComplete="off"
                            placeholder={t('createContainer.uniqueKeyPlaceholder')}
                            aria-label={index === 0 ? undefined : `${t('createContainer.uniqueKeyPath')} ${index + 1}`}
                            aria-describedby={index === 0 ? helperId : undefined}
                            value={value}
                            onChange={(_event, data) => change(index, data.value)}
                        />
                        {index > 0 && (
                            <Button
                                data-testid={`unique-key-remove-${index}`}
                                aria-label={t('createContainer.removeUniqueKeyAriaLabel', { index: index + 1 })}
                                onClick={() => onRemoveKey(index)}
                            >
                                {t('createContainer.remove')}
                            </Button>
                        )}
                    </div>
                    {index === 0 && (
                        <Text data-testid="unique-key-helper" id={helperId} size={200} className={classes.helper}>
                            {t('createContainer.uniqueKeyHelper')}
                        </Text>
                    )}
                </React.Fragment>
            ))}
            {!!rows[0]?.trim() && (
                <Button
                    data-testid="unique-key-add"
                    appearance="transparent"
                    className={classes.addButton}
                    icon={<AddRegular />}
                    onClick={() => {
                        onAddKey();
                        setFocusIndex(rows.length);
                    }}
                >
                    {t('createContainer.addUniqueKey')}
                </Button>
            )}
        </div>
    );
};
