/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Input, makeStyles, Radio, RadioGroup, Text, tokens, useId } from '@fluentui/react-components';
import * as React from 'react';
import { HelpFooter } from '../../../shared/ui/layout/HelpFooter.js';
import { SetupRow } from '../../../shared/ui/layout/SetupCard.js';
import { ValidationCallout } from '../../../shared/ui/layout/ValidationCallout.js';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type ShardKeySetupRowSlot, type ShardKeySetupRowStyles } from '../../../shared/ui/styles/types.js';
import { type Translate } from '../../core/index.js';

export interface ShardKeySetupRowProps {
    t: Translate;
    /** Shows the Unsharded / Sharded choice (Data Explorer's `showSharding`). */
    showSharding: boolean;
    isSharded: boolean;
    onShardedChange(isSharded: boolean): void;
    /** Shows the key input (Data Explorer's `showShardKey`: Sharded, or no sharding choice). */
    showShardKey: boolean;
    /** As typed. Data Explorer adds no leading `/` for Mongo and sends nested paths (`address.zip`) unchanged. */
    value: string;
    onChange(value: string): void;
    /** Adds "For small workloads, the item ID is a suitable choice..." to the guidance (`partitionKeyDefault`). */
    showDefaultSubtext?: boolean;
    /** Shown in an error callout under the input (required key). */
    error?: string;
    /** Target of the "Open in VS Code" help footer; omit to hide it. */
    vsCodeHref?: string;
    styles?: ShardKeySetupRowStyles;
}

const useStyles = makeStyles<ShardKeySetupRowSlot>({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    radios: { marginLeft: `calc(-1 * ${tokens.spacingHorizontalS})` },
    input: { width: '100%' },
    guidance: { color: tokens.colorNeutralForeground3 },
});

/**
 * The New Collection form's always-open "Shard key" row: Unsharded / Sharded (Data Explorer's ids and accessible
 * names), the shard key input when it applies, guidance, an error callout and the VS Code help footer. No guardrails.
 */
export const ShardKeySetupRow: React.FunctionComponent<ShardKeySetupRowProps> = ({
    t,
    showSharding,
    isSharded,
    onShardedChange,
    showShardKey,
    value,
    onChange,
    showDefaultSubtext,
    error,
    vsCodeHref,
    styles,
}: ShardKeySetupRowProps) => {
    const classes = useSlotClassNames('shardKeySetupRow', useStyles(), styles);
    const editorId = useId('shard-key-editor');
    const guidanceId = useId('shard-key-guidance');
    const errorId = useId('shard-key-error');
    const label = t('addCollectionUtility.shardKeyLabel');
    return (
        <SetupRow testId="shard-key-setup-row" label={label} editorId={editorId} alwaysOpen styles={styles?.setupRow}>
            <div data-testid="shard-key-setup-row-div" className={classes.root}>
                {showSharding && (
                    <RadioGroup
                        data-testid="sharding-mode"
                        className={classes.radios}
                        layout="horizontal"
                        aria-label={t('addCollection.sharding')}
                        value={isSharded ? 'sharded' : 'unsharded'}
                        onChange={(_event, data) => onShardedChange(data.value === 'sharded')}
                    >
                        <Radio
                            input={{ ...testIdProps('unsharded-option') }}
                            id="unshardedOption"
                            value="unsharded"
                            label={t('addCollection.unshardedLabel')}
                            aria-label={t('addCollection.unshardedLabel')}
                        />
                        <Radio
                            input={{ ...testIdProps('sharded-option') }}
                            id="shardedOption"
                            value="sharded"
                            label={t('addCollection.sharded')}
                            aria-label={t('addCollection.sharded')}
                        />
                    </RadioGroup>
                )}
                {showShardKey && (
                    <>
                        <Input
                            input={{ ...testIdProps('add-collection-partition-key-value') }}
                            id="addCollection-partitionKeyValue"
                            className={classes.input}
                            autoComplete="off"
                            placeholder={t('addCollectionUtility.shardKeyPlaceholder')}
                            aria-label={label}
                            aria-required
                            aria-invalid={error ? true : undefined}
                            aria-describedby={[guidanceId, error && errorId].filter(Boolean).join(' ')}
                            value={value}
                            onChange={(_event, data) => onChange(data.value)}
                        />
                        <Text data-testid="shard-key-guidance" id={guidanceId} size={200} className={classes.guidance}>
                            {t('createCollection.shardKeyGuidance')}
                            {showDefaultSubtext && <> {t('addCollectionUtility.partitionKeySubtext')}</>}
                        </Text>
                        {error && (
                            <ValidationCallout testId="shard-key-error" id={errorId} severity="error" title={error} />
                        )}
                    </>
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
