/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { makeStyles, mergeClasses, Text, tokens, useId } from '@fluentui/react-components';
import * as React from 'react';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type FormSectionSlot, type FormSectionStyles } from '../styles/types.js';

export interface FormSectionProps {
    /** Stable E2E selector for this section. */
    testId?: string;
    /** Optional section heading ("Recommended setup"). */
    title?: string;
    /** Draws the separator under the section (default true). */
    divider?: boolean;
    styles?: FormSectionStyles;
    children?: React.ReactNode;
}

const useStyles = makeStyles<FormSectionSlot | 'divider'>({
    root: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalL,
        flexShrink: 0,
    },
    divider: {
        paddingBottom: tokens.spacingVerticalXL,
        borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    title: { margin: 0 },
});

/** A group of form fields with an optional heading and a separator underneath. */
export const FormSection: React.FunctionComponent<FormSectionProps> = ({
    testId = 'form-section',
    title,
    divider = true,
    styles,
    children,
}: FormSectionProps) => {
    const own = useStyles();
    const classes = useSlotClassNames(
        'formSection',
        { root: divider ? mergeClasses(own.root, own.divider) : own.root, title: own.title },
        styles,
    );
    const titleId = useId('form-section-title');
    return (
        <section data-testid={testId} className={classes.root} aria-labelledby={title ? titleId : undefined}>
            {title && (
                <Text
                    data-testid={`${testId}-title`}
                    as="h3"
                    id={titleId}
                    size={400}
                    weight="semibold"
                    className={classes.title}
                >
                    {title}
                </Text>
            )}
            {children}
        </section>
    );
};
