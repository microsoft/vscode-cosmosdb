/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { Link, makeStyles, Text, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type SetupCardStyles, type SetupRowSlot, type SetupRowStyles } from '../styles/types.js';

/** Below this card width the setup rows stack (label above the content). */
const STACK_BELOW = '360px';

const useCardStyles = makeStyles({
    root: {
        containerType: 'inline-size',
        border: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
        backgroundColor: tokens.colorNeutralBackground1,
    },
});

export interface SetupCardProps {
    styles?: SetupCardStyles;
    children?: React.ReactNode;
}

/** The bordered "Recommended setup" shell that groups {@link SetupRow}s. */
export const SetupCard: React.FunctionComponent<SetupCardProps> = ({ styles, children }: SetupCardProps) => {
    const classes = useSlotClassNames('setupCard', useCardStyles(), styles);
    return (
        <div data-testid="setup-card" className={classes.root}>
            {children}
        </div>
    );
};

const useRowStyles = makeStyles<SetupRowSlot>({
    root: {
        display: 'grid',
        gridTemplateColumns: '92px minmax(0, 1fr) auto',
        columnGap: tokens.spacingHorizontalM,
        alignItems: 'start',
        padding: tokens.spacingHorizontalM,
        ':not(:first-child)': { borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}` },
        [`@container (max-width: ${STACK_BELOW})`]: {
            gridTemplateColumns: 'minmax(0, 1fr) auto',
            rowGap: tokens.spacingVerticalXS,
        },
    },
    label: {
        paddingTop: '2px',
        color: tokens.colorNeutralForeground3,
        fontSize: tokens.fontSizeBase200,
        lineHeight: tokens.lineHeightBase200,
        [`@container (max-width: ${STACK_BELOW})`]: { gridColumn: '1 / 3' },
    },
    content: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXXS, minWidth: 0 },
    summary: { fontWeight: tokens.fontWeightSemibold, overflowWrap: 'anywhere' },
    note: { color: tokens.colorNeutralForeground3 },
    action: { display: 'flex', justifyContent: 'flex-end', whiteSpace: 'nowrap' },
    status: { gridColumn: '2 / 4', [`@container (max-width: ${STACK_BELOW})`]: { gridColumn: '1 / 3' } },
    editor: {
        gridColumn: '2 / 4',
        paddingTop: tokens.spacingVerticalM,
        minWidth: 0,
        [`@container (max-width: ${STACK_BELOW})`]: { gridColumn: '1 / 3' },
    },
});

export interface SetupRowAction {
    /** "Change". */
    label: string;
    /** "Editing", shown while the editor is open. */
    editingLabel: string;
    editing: boolean;
    /** Opens the editor (the prototype keeps the link active while editing; clicking again re-focuses the editor). */
    onEdit(): void;
    /** Accessible name, e.g. "Change throughput". */
    ariaLabel?: string;
}

export interface SetupRowProps {
    /** Stable E2E selector for this row and its summary, action and editor. */
    testId?: string;
    label: string;
    /** Bold summary, e.g. "Autoscale up to 1,000 RU/s". */
    summary?: React.ReactNode;
    /** Secondary line under the summary, e.g. the cost estimate. */
    note?: React.ReactNode;
    /** Summary → Change → editor → Done pattern. Omit for rows whose editor is always open. */
    action?: SetupRowAction;
    /** A custom element in the action cell (e.g. a Copy button), used when there is no `action`. */
    actionElement?: React.ReactNode;
    /** Content shown under the summary whether or not the editor is open (e.g. a blocking error). */
    status?: React.ReactNode;
    /** Id of the editor region (referenced by the action's `aria-controls`). */
    editorId?: string;
    /** Renders the editor regardless of `action.editing`. */
    alwaysOpen?: boolean;
    /** Focus target for the action button (e.g. to return focus after Done). */
    actionRef?: React.Ref<HTMLButtonElement>;
    styles?: SetupRowStyles;
    /** The editor. */
    children?: React.ReactNode;
}

/** One row of the setup card: muted label, summary + note, an optional Change link and an inline editor. */
export const SetupRow: React.FunctionComponent<SetupRowProps> = ({
    testId = 'setup-row',
    label,
    summary,
    note,
    action,
    actionElement,
    status,
    editorId,
    alwaysOpen,
    actionRef,
    styles,
    children,
}: SetupRowProps) => {
    const classes = useSlotClassNames('setupRow', useRowStyles(), styles);
    const open = alwaysOpen || !!action?.editing;
    return (
        <div data-testid={testId} className={classes.root} role="group" aria-label={label}>
            <Text data-testid={`${testId}-label`} className={classes.label}>
                {label}
            </Text>
            <div className={classes.content}>
                {summary !== undefined && (
                    <Text data-testid={`${testId}-summary`} className={classes.summary}>
                        {summary}
                    </Text>
                )}
                {note !== undefined && (
                    <Text data-testid={`${testId}-note`} size={200} className={classes.note}>
                        {note}
                    </Text>
                )}
            </div>
            <div className={classes.action}>
                {!action && actionElement}
                {action && (
                    <Link
                        data-testid={`${testId}-change`}
                        as="button"
                        type="button"
                        ref={actionRef}
                        aria-expanded={action.editing}
                        aria-controls={editorId}
                        aria-label={action.ariaLabel}
                        onClick={action.onEdit}
                    >
                        {action.editing ? action.editingLabel : action.label}
                    </Link>
                )}
            </div>
            {status && (
                <div data-testid={`${testId}-status`} className={classes.status}>
                    {status}
                </div>
            )}
            {open && (
                <div data-testid={`${testId}-editor`} id={editorId} className={classes.editor}>
                    {children}
                </div>
            )}
        </div>
    );
};
