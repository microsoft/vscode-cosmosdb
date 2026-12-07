/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { makeStyles, tokens } from '@fluentui/react-components';

/** Layout shared by the forms and fields: scrollable body plus a footer that stays at the bottom of the pane. */
export const useFormStyles = makeStyles({
    form: {
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
    },
    body: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalL,
        flexGrow: 1,
        overflowY: 'auto',
        paddingBottom: tokens.spacingVerticalL,
    },
    messageBar: {
        flexShrink: 0,
        minWidth: 0,
        overflowWrap: 'anywhere',
    },
    spinner: {
        justifyContent: 'flex-start',
        paddingTop: tokens.spacingVerticalM,
    },
    section: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalS,
    },
    labelledField: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXXS,
    },
    row: {
        display: 'flex',
        alignItems: 'center',
        columnGap: tokens.spacingHorizontalS,
    },
    footer: {
        display: 'flex',
        alignItems: 'center',
        columnGap: tokens.spacingHorizontalS,
        paddingTop: tokens.spacingVerticalM,
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    // Visually hidden, still announced by screen readers.
    status: {
        position: 'absolute',
        width: '1px',
        height: '1px',
        margin: '-1px',
        padding: 0,
        overflow: 'hidden',
        clip: 'rect(0 0 0 0)',
        whiteSpace: 'nowrap',
    },
    input: { maxWidth: '400px' },
    /** New Container inputs also fill their row (sub-partition keys, unique keys). */
    growInput: { maxWidth: '400px', flexGrow: 1 },
    addButton: { alignSelf: 'flex-start' },
    hint: { color: tokens.colorNeutralForeground2 },
});
