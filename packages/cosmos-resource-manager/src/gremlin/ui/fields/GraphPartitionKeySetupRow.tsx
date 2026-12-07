/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Input, makeStyles, Text, tokens, useId } from '@fluentui/react-components';
import * as React from 'react';
import { HelpFooter } from '../../../shared/ui/layout/HelpFooter.js';
import { SetupRow } from '../../../shared/ui/layout/SetupCard.js';
import { ValidationCallout } from '../../../shared/ui/layout/ValidationCallout.js';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import {
    type GraphPartitionKeySetupRowSlot,
    type GraphPartitionKeySetupRowStyles,
} from '../../../shared/ui/styles/types.js';
import { GRAPH_PARTITION_KEY_PATTERN, GRAPH_PARTITION_KEY_TITLE, type Translate } from '../../core/index.js';

export interface GraphPartitionKeySetupRowProps {
    t: Translate;
    /** As typed; the `/` auto-prefix is applied by the form model. */
    value: string;
    /** Shown in an error callout under the input (required key, reserved `/id` or `/label`). */
    error?: string;
    onChange(value: string): void;
    /**
     * Native constraint attributes of Data Explorer's input (G3), kept as they are. Defaults are
     * `GRAPH_PARTITION_KEY_PATTERN` and `GRAPH_PARTITION_KEY_TITLE`; pass `""` to drop one, or a localized title.
     */
    pattern?: string;
    title?: string;
    /** Lets the form call `reportValidity()` on the input before it submits (GR15). */
    inputRef?: React.Ref<HTMLInputElement>;
    /** Target of the "Open in VS Code" help footer; omit to hide it. */
    vsCodeHref?: string;
    styles?: GraphPartitionKeySetupRowStyles;
}

const useStyles = makeStyles<GraphPartitionKeySetupRowSlot>({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    input: { width: '100%' },
    guidance: { color: tokens.colorNeutralForeground3 },
});

/**
 * The New Graph form's always-open "Partition key" row: one property path with Data Explorer's id, accessible name and
 * native `pattern` / `title`, guidance, an error callout and the VS Code help footer. No hierarchy or guardrails.
 */
export const GraphPartitionKeySetupRow: React.FunctionComponent<GraphPartitionKeySetupRowProps> = ({
    t,
    value,
    error,
    onChange,
    pattern = GRAPH_PARTITION_KEY_PATTERN,
    title = GRAPH_PARTITION_KEY_TITLE,
    inputRef,
    vsCodeHref,
    styles,
}: GraphPartitionKeySetupRowProps) => {
    const classes = useSlotClassNames('graphPartitionKeySetupRow', useStyles(), styles);
    const editorId = useId('graph-partition-key-editor');
    const guidanceId = useId('graph-partition-key-guidance');
    const errorId = useId('graph-partition-key-error');
    const label = t('addCollectionUtility.partitionKeyLabel');
    return (
        <SetupRow
            testId="graph-partition-key-setup-row"
            label={label}
            editorId={editorId}
            alwaysOpen
            styles={styles?.setupRow}
        >
            <div data-testid="graph-partition-key-setup-row-div" className={classes.root}>
                <Input
                    input={{ ...testIdProps('add-collection-partition-key-value') }}
                    id="addCollection-partitionKeyValue"
                    ref={inputRef}
                    className={classes.input}
                    autoComplete="off"
                    placeholder={t('addCollectionUtility.partitionKeyPlaceholderDefault')}
                    aria-label={label}
                    aria-required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={[guidanceId, error && errorId].filter(Boolean).join(' ')}
                    pattern={pattern || undefined}
                    title={title || undefined}
                    value={value}
                    onChange={(_event, data) => onChange(data.value)}
                />
                <Text
                    data-testid="graph-partition-key-guidance"
                    id={guidanceId}
                    size={200}
                    className={classes.guidance}
                >
                    {t('createGraph.partitionKeyGuidance')}
                </Text>
                {error && (
                    <ValidationCallout testId="graph-partition-key-error" id={errorId} severity="error" title={error} />
                )}
                {vsCodeHref && (
                    <HelpFooter
                        lead={t('setup.helpLead')}
                        text={t('setup.helpText')}
                        linkLabel={t('setup.openInVsCode')}
                        href={vsCodeHref}
                    />
                )}
            </div>
        </SetupRow>
    );
};
