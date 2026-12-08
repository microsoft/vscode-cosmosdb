/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { Label, makeStyles, Text, Textarea, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { DELETE_FEEDBACK_MAX_LENGTH } from '../../core/logic/constants.js';
import { testIdProps, getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type DeleteFeedbackFieldStyles } from '../styles/types.js';

export interface DeleteFeedbackFieldProps {
    id: string;
    title: string;
    reason: string;
    /** Muted text at the end of a semibold title row, e.g. "Optional" (the "Recommended setup" design). */
    aside?: string;
    value: string;
    onChange(value: string): void;
    /** Longest text, in UTF-16 code units. Defaults to {@link DELETE_FEEDBACK_MAX_LENGTH}. */
    maxLength?: number;
    /** Counter under the textarea (`deleteFeedback.characterCount`). Defaults to "{count}/{max}". */
    characterCount?: (count: number, max: number) => string;
    /** Announced politely once the limit is reached (`deleteFeedback.limitReached`). Defaults to English. */
    limitReached?: (max: number) => string;
    styles?: DeleteFeedbackFieldStyles;
}

const useStyles = makeStyles({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS },
    header: { display: 'flex', justifyContent: 'space-between', columnGap: tokens.spacingHorizontalS },
    aside: { color: tokens.colorNeutralForeground3, flexShrink: 0 },
    counter: { alignSelf: 'flex-end', color: tokens.colorNeutralForeground3 },
    visuallyHidden: {
        position: 'absolute',
        width: '1px',
        height: '1px',
        margin: '-1px',
        padding: 0,
        overflow: 'hidden',
        clip: 'rect(0, 0, 0, 0)',
        whiteSpace: 'nowrap',
        border: 0,
    },
});

const defaultCharacterCount = (count: number, max: number): string => `${count}/${max}`;
const defaultLimitReached = (max: number): string => `You have reached the ${max}-character limit.`;

/**
 * Optional "Help us improve" feedback shown when deleting the account's last resource. Native `maxLength` stops typing
 * and cuts pastes at the limit; a counter (linked with `aria-describedby`) shows the length, and a polite live region
 * speaks only when the limit is reached. The limit is never an error and never blocks submit.
 */
export const DeleteFeedbackField: React.FunctionComponent<DeleteFeedbackFieldProps> = ({
    id,
    title,
    reason,
    aside,
    value,
    onChange,
    maxLength = DELETE_FEEDBACK_MAX_LENGTH,
    characterCount = defaultCharacterCount,
    limitReached = defaultLimitReached,
    styles,
}: DeleteFeedbackFieldProps) => {
    const formStyles = useFormStyles();
    const ownStyles = useStyles();
    const classes = useSlotClassNames(
        'deleteFeedbackField',
        { root: ownStyles.root, textarea: formStyles.input },
        styles,
    );
    const counterId = `${id}-count`;
    const atLimit = value.length >= maxLength;
    return (
        <div data-testid={getTestId(`${id}-field`)} className={classes.root}>
            {aside === undefined ? (
                <Text data-testid="delete-feedback-field-text">{title}</Text>
            ) : (
                <div className={ownStyles.header}>
                    <Text data-testid="delete-feedback-field-text-2" weight="semibold">
                        {title}
                    </Text>
                    <Text data-testid="delete-feedback-field-aside" size={200} className={ownStyles.aside}>
                        {aside}
                    </Text>
                </div>
            )}
            <Label htmlFor={id}>{reason}</Label>
            <Textarea
                textarea={{ ...testIdProps(getTestId(id)) }}
                id={id}
                className={classes.textarea}
                rows={3}
                aria-label={`${title} ${reason}`}
                aria-describedby={counterId}
                maxLength={maxLength}
                value={value}
                onChange={(_event, data) =>
                    onChange(data.value.length > maxLength ? data.value.slice(0, maxLength) : data.value)
                }
            />
            <Text data-testid={`${getTestId(id)}-count`} id={counterId} size={200} className={ownStyles.counter}>
                {characterCount(Math.min(value.length, maxLength), maxLength)}
            </Text>
            <div
                data-testid={`${getTestId(id)}-limit`}
                id={`${id}-limit`}
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className={ownStyles.visuallyHidden}
            >
                {atLimit ? limitReached(maxLength) : ''}
            </div>
        </div>
    );
};
