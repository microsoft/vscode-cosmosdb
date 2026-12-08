/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { createFocusOutlineStyle, makeStyles, mergeClasses, Text, tokens, useId } from '@fluentui/react-components';
import { ChevronDownRegular, ChevronRightRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { getTestId } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type CollapsibleSectionSlot, type CollapsibleSectionStyles } from '../styles/types.js';

export interface CollapsibleSectionProps {
    title: string;
    /** Muted text at the end of the header, e.g. "Optional". */
    aside?: string;
    open: boolean;
    onOpenChange(open: boolean): void;
    /** Shows a ▶ / ▼ chevron before the title (hierarchical partition key); off for "Additional settings". */
    marker?: boolean;
    /** Draws the separator under the section, as the design's top-level sections do. */
    divider?: boolean;
    /** Id of the header button (lets tests and hosts target it). */
    id?: string;
    styles?: CollapsibleSectionStyles;
    children?: React.ReactNode;
}

const useStyles = makeStyles({
    root: { display: 'flex', flexDirection: 'column', flexShrink: 0 },
    divider: {
        paddingBottom: tokens.spacingVerticalXL,
        borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    header: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: tokens.spacingHorizontalS,
        width: '100%',
        padding: 0,
        border: 'none',
        background: 'none',
        cursor: 'pointer',
        textAlign: 'start',
        fontFamily: 'inherit',
        color: tokens.colorBrandForegroundLink,
        ':hover': { color: tokens.colorBrandForegroundLinkHover },
        ':hover .collapsible-title': { textDecorationLine: 'underline' },
        ...createFocusOutlineStyle(),
    },
    title: {
        display: 'inline-flex',
        alignItems: 'center',
        columnGap: tokens.spacingHorizontalXS,
        fontWeight: tokens.fontWeightSemibold,
        color: 'inherit',
    },
    marker: { fontSize: '12px' },
    aside: { color: tokens.colorNeutralForeground3, flexShrink: 0 },
    body: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalL,
        paddingTop: tokens.spacingVerticalL,
    },
});

/** A link-styled disclosure ("Hierarchical partition key", "Additional container settings · Optional"). */
export const CollapsibleSection: React.FunctionComponent<CollapsibleSectionProps> = ({
    title,
    aside,
    open,
    onOpenChange,
    marker,
    divider,
    id,
    styles,
    children,
}: CollapsibleSectionProps) => {
    const own = useStyles();
    const classes = useSlotClassNames(
        'collapsibleSection',
        {
            root: divider ? mergeClasses(own.root, own.divider) : own.root,
            header: own.header,
            title: own.title,
            marker: own.marker,
            aside: own.aside,
            body: own.body,
        } satisfies Record<CollapsibleSectionSlot, string>,
        styles,
    );
    const bodyId = useId('collapsible-body');
    return (
        <div data-testid={getTestId(`${id ?? 'collapsible-section'}-section`)} className={classes.root}>
            <button
                data-testid={getTestId(id ?? 'collapsible-section-toggle')}
                id={id}
                type="button"
                className={classes.header}
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => onOpenChange(!open)}
            >
                <Text
                    data-testid="collapsible-section-text"
                    className={mergeClasses('collapsible-title', classes.title)}
                >
                    {marker && (
                        <span className={classes.marker} aria-hidden="true">
                            {open ? <ChevronDownRegular /> : <ChevronRightRegular />}
                        </span>
                    )}
                    {title}
                </Text>
                {aside && (
                    <Text data-testid="collapsible-section-aside" size={200} className={classes.aside}>
                        {aside}
                    </Text>
                )}
            </button>
            {open && (
                <div
                    data-testid={getTestId(`${id ?? 'collapsible-section'}-body`)}
                    id={bodyId}
                    className={classes.body}
                    role="region"
                    aria-label={title}
                >
                    {children}
                </div>
            )}
        </div>
    );
};
