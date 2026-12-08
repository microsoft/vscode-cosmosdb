/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Link, makeStyles, Text, tokens } from '@fluentui/react-components';
import { OpenRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type HelpFooterSlot, type HelpFooterStyles } from '../styles/types.js';

/** Opens the Azure Cosmos DB extension in VS Code. */
export const DEFAULT_VSCODE_ADVISOR_HREF = 'vscode:extension/ms-azuretools.vscode-cosmosdb';

export interface HelpFooterProps {
    /** Bold lead, e.g. "Need more detailed help?". */
    lead: string;
    text: string;
    linkLabel: string;
    href: string;
    styles?: HelpFooterStyles;
}

const useStyles = makeStyles<HelpFooterSlot>({
    root: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: tokens.spacingHorizontalM,
        marginTop: tokens.spacingVerticalM,
        paddingTop: tokens.spacingVerticalM,
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    text: { color: tokens.colorNeutralForeground3, minWidth: 0 },
    link: {
        display: 'inline-flex',
        alignItems: 'center',
        columnGap: tokens.spacingHorizontalXS,
        flexShrink: 0,
        whiteSpace: 'nowrap',
        fontSize: tokens.fontSizeBase200,
        fontWeight: tokens.fontWeightSemibold,
    },
});

/** "Need more detailed help? … Open in VS Code ↗" under a partition or shard key editor. */
export const HelpFooter: React.FunctionComponent<HelpFooterProps> = ({
    lead,
    text,
    linkLabel,
    href,
    styles,
}: HelpFooterProps) => {
    const classes = useSlotClassNames('helpFooter', useStyles(), styles);
    return (
        <div data-testid="help-footer-div" className={classes.root}>
            <Text data-testid="help-footer-text" size={200} className={classes.text}>
                <Text data-testid="help-footer-text-2" size={200} weight="semibold">
                    {lead}
                </Text>{' '}
                {text}
            </Text>
            <Link data-testid="open-in-vs-code" href={href} className={classes.link}>
                {linkLabel}
                <OpenRegular aria-hidden="true" />
            </Link>
        </div>
    );
};
