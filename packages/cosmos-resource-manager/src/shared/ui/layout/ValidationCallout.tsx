/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { makeStyles, mergeClasses, shorthands, Text, tokens } from '@fluentui/react-components';
import { CheckmarkRegular, ProhibitedRegular, WarningRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { getTestId } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type ValidationCalloutSlot, type ValidationCalloutStyles } from '../styles/types.js';

export type ValidationSeverity = 'success' | 'warning' | 'error';

/** A field error: bold title plus optional message, shown in a {@link ValidationCallout}. */
export interface FieldError {
    title: string;
    message?: string;
}

export interface ValidationCalloutProps {
    /** Stable E2E selector; defaults to the normalized element id or "validation-callout". */
    testId?: string;
    id?: string;
    severity: ValidationSeverity;
    /** Bold, status-coloured lead text. */
    title: string;
    /** Plain text after the title. */
    message?: string;
    styles?: ValidationCalloutStyles;
}

const useStyles = makeStyles({
    root: {
        display: 'flex',
        alignItems: 'flex-start',
        columnGap: tokens.spacingHorizontalS,
        marginTop: tokens.spacingVerticalS,
        padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalMNudge}`,
        ...shorthands.border(tokens.strokeWidthThin, 'solid', tokens.colorNeutralStroke1),
        backgroundColor: 'transparent',
        color: tokens.colorNeutralForeground1,
        fontSize: tokens.fontSizeBase200,
        lineHeight: tokens.lineHeightBase200,
        minWidth: 0,
        overflowWrap: 'anywhere',
    },
    icon: { flexShrink: 0, fontSize: '16px', lineHeight: tokens.lineHeightBase200 },
    successRoot: { ...shorthands.borderColor(tokens.colorStatusSuccessBorderActive) },
    warningRoot: { ...shorthands.borderColor(tokens.colorStatusWarningBorderActive) },
    errorRoot: { ...shorthands.borderColor(tokens.colorStatusDangerBorderActive) },
    successTitle: { color: tokens.colorStatusSuccessForeground1 },
    warningTitle: { color: tokens.colorStatusWarningForeground1 },
    errorTitle: { color: tokens.colorStatusDangerForeground1 },
});

const icons: Record<ValidationSeverity, React.ReactElement> = {
    success: <CheckmarkRegular />,
    warning: <WarningRegular />,
    error: <ProhibitedRegular />,
};

/**
 * Success / warning / error feedback in the "Recommended setup" design: a bordered box whose border and bold title take
 * the status colour, an icon, and the message in regular text. Errors are announced assertively.
 */
export const ValidationCallout: React.FunctionComponent<ValidationCalloutProps> = ({
    testId,
    id,
    severity,
    title,
    message,
    styles,
}: ValidationCalloutProps) => {
    const own = useStyles();
    const defaults: Record<ValidationCalloutSlot, string> = {
        root: mergeClasses(own.root, own[`${severity}Root`]),
        icon: own.icon,
        title: own[`${severity}Title`],
        message: '',
    };
    const classes = useSlotClassNames('validationCallout', defaults, styles);
    return (
        <div
            data-testid={testId ?? (id ? getTestId(id) : 'validation-callout')}
            id={id}
            role={severity === 'error' ? 'alert' : 'status'}
            data-severity={severity}
            className={classes.root}
        >
            <span className={classes.icon} aria-hidden="true">
                {icons[severity]}
            </span>
            <span>
                <Text
                    data-testid={`${testId ?? (id ? getTestId(id) : 'validation-callout')}-title`}
                    weight="semibold"
                    size={200}
                    className={classes.title}
                >
                    {title}
                </Text>
                {message && (
                    <Text
                        data-testid={`${testId ?? (id ? getTestId(id) : 'validation-callout')}-message`}
                        size={200}
                        className={classes.message}
                    >
                        {' '}
                        {message}
                    </Text>
                )}
            </span>
        </div>
    );
};
