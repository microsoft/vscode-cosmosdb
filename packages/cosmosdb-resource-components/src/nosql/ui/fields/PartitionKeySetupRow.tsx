/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button, Checkbox, Input, Link, makeStyles, Text, tokens, useId } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { AssistButton, type AssistMenuItem } from '../../../shared/ui/layout/AssistButton.js';
import { CollapsibleSection } from '../../../shared/ui/layout/CollapsibleSection.js';
import { HelpFooter } from '../../../shared/ui/layout/HelpFooter.js';
import { SetupRow } from '../../../shared/ui/layout/SetupCard.js';
import { ValidationCallout, type ValidationSeverity } from '../../../shared/ui/layout/ValidationCallout.js';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type PartitionKeySetupRowSlot, type PartitionKeySetupRowStyles } from '../../../shared/ui/styles/types.js';
import {
    composePartitionKeyPaths,
    FINAL_ID_PATH,
    getHierarchicalLevels,
    hasFinalIdLevel,
    Links,
    MAX_PARTITION_KEY_PATHS,
    type Translate,
} from '../../core/index.js';

export interface PartitionKeyFeedback {
    severity: ValidationSeverity;
    title: string;
    message?: string;
}

export interface PartitionKeySetupRowCopilot {
    icon: React.ReactElement;
    onOpen(): void;
    buttonRef?: React.Ref<HTMLButtonElement>;
}

export interface PartitionKeySetupRowProps {
    t: Translate;
    /** First entry is the partition key; then hierarchical levels; a trailing `/id` is the "final /id" level. */
    paths: string[];
    /** Callout under the key input (guardrails or core path errors), already filtered for timing by the form. */
    feedback?: PartitionKeyFeedback;
    /** Errors for the hierarchical levels, by path index (index 0 is ignored). */
    levelErrors: Array<string | undefined>;
    /** False hides the hierarchical section (legacy SDK, hash v1). */
    allowHierarchical: boolean;
    hierarchicalOpen: boolean;
    onHierarchicalOpenChange(open: boolean): void;
    /** Data Explorer's "default partition key" subtext (feature flag). */
    showDefaultSubtext: boolean;
    onPathChange(index: number, value: string): void;
    onPathsChange(paths: string[]): void;
    onKeyBlur(): void;
    /** Structural changes (levels, final /id) hide the callout until the next blur or submit, like the prototype. */
    onStructureChange(): void;
    copilot?: PartitionKeySetupRowCopilot;
    /** "Open in VS Code" target; omitted hides the menu item and the help footer. */
    vsCodeHref?: string;
    inputRef?: React.Ref<HTMLInputElement>;
    styles?: PartitionKeySetupRowStyles;
}

const useStyles = makeStyles<PartitionKeySetupRowSlot>({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalXS, minWidth: 0 },
    keyRow: {
        display: 'flex',
        columnGap: tokens.spacingHorizontalS,
        rowGap: tokens.spacingVerticalS,
        '@container (max-width: 360px)': { flexDirection: 'column' },
    },
    input: { flexGrow: 1, minWidth: '80px' },
    guidance: { color: tokens.colorNeutralForeground3 },
    levels: {
        marginTop: tokens.spacingVerticalS,
        paddingTop: tokens.spacingVerticalS,
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    levelRow: {
        display: 'grid',
        gridTemplateColumns: '64px minmax(0, 1fr) auto',
        columnGap: tokens.spacingHorizontalS,
        alignItems: 'center',
    },
    /** Under the level input only: the callout spans the input column, not the label or the Remove button. */
    levelError: { gridColumn: '2 / 3', minWidth: 0 },
    levelLabel: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
    finalId: { alignItems: 'flex-start', marginLeft: `calc(-1 * ${tokens.spacingHorizontalS})` },
    finalIdDescription: { display: 'block', color: tokens.colorNeutralForeground3 },
    levelsUsed: { color: tokens.colorNeutralForeground3 },
    addButton: { alignSelf: 'flex-start', paddingLeft: 0, paddingRight: 0, minWidth: 0 },
});

/** The New Container form's "Partition key" row: key input + Copilot assist, guidance, guardrail callout and hierarchy. */
export const PartitionKeySetupRow: React.FunctionComponent<PartitionKeySetupRowProps> = ({
    t,
    paths,
    feedback,
    levelErrors,
    allowHierarchical,
    hierarchicalOpen,
    onHierarchicalOpenChange,
    showDefaultSubtext,
    onPathChange,
    onPathsChange,
    onKeyBlur,
    onStructureChange,
    copilot,
    vsCodeHref,
    inputRef,
    styles,
}: PartitionKeySetupRowProps) => {
    const classes = useSlotClassNames('partitionKeySetupRow', useStyles(), styles);
    const editorId = useId('partition-key-editor');
    const guidanceId = useId('partition-key-guidance');
    const feedbackId = useId('partition-key-feedback');
    const levelErrorId = useId('partition-key-level-error');
    const finalIdRef = React.useRef<HTMLInputElement>(null);
    const levelRefs = React.useRef<Array<HTMLInputElement | null>>([]);
    const [focusLevel, setFocusLevel] = React.useState<number>();

    const first = paths[0] ?? '';
    const finalId = hasFinalIdLevel(paths);
    const levels = getHierarchicalLevels(paths);
    const used = 1 + levels.length + (finalId ? 1 : 0);
    const full = used >= MAX_PARTITION_KEY_PATHS;

    React.useEffect(() => {
        if (focusLevel !== undefined) {
            levelRefs.current[focusLevel]?.focus();
            setFocusLevel(undefined);
        }
    }, [focusLevel]);

    const change = (nextLevels: string[], nextFinalId: boolean): void => {
        onPathsChange(composePartitionKeyPaths(first, nextLevels, nextFinalId));
        onStructureChange();
    };

    const menuItems: AssistMenuItem[] = [];
    if (copilot && vsCodeHref) {
        menuItems.push(
            {
                key: 'copilot',
                label: t('createContainer.menuPortalCopilot'),
                description: t('createContainer.menuPortalCopilotDescription'),
                icon: copilot.icon,
                onClick: copilot.onOpen,
            },
            {
                key: 'vscode',
                label: t('createContainer.menuVsCode'),
                description: t('createContainer.menuVsCodeDescription'),
                icon: <span aria-hidden="true">&lt;/&gt;</span>,
                href: vsCodeHref,
            },
        );
    }

    return (
        <SetupRow
            testId="partition-key-setup-row"
            label={t('createContainer.partitionKeyLabel')}
            editorId={editorId}
            alwaysOpen
            styles={styles?.setupRow}
        >
            <div data-testid="partition-key-setup-row-div" className={classes.root}>
                <div className={classes.keyRow}>
                    <Input
                        input={{ ...testIdProps('add-collection-partition-key-value') }}
                        id="addCollection-partitionKeyValue"
                        ref={inputRef}
                        className={classes.input}
                        autoComplete="off"
                        placeholder={t('createContainer.partitionKeyPlaceholder')}
                        aria-label={t('createContainer.partitionKeyLabel')}
                        aria-required
                        aria-invalid={feedback?.severity === 'error' ? true : undefined}
                        aria-describedby={[guidanceId, feedback && feedbackId].filter(Boolean).join(' ')}
                        value={first}
                        onChange={(_event, data) => onPathChange(0, data.value)}
                        onBlur={onKeyBlur}
                    />
                    {copilot && (
                        <AssistButton
                            label={t('createContainer.checkWithCopilot')}
                            icon={copilot.icon}
                            onClick={copilot.onOpen}
                            menuLabel={t('createContainer.assistMenuLabel')}
                            items={menuItems}
                            buttonRef={copilot.buttonRef}
                        />
                    )}
                </div>
                <Text data-testid="partition-key-guidance" id={guidanceId} size={200} className={classes.guidance}>
                    {t('createContainer.partitionKeyGuidance')}
                    {showDefaultSubtext && <> {t('addCollectionUtility.partitionKeySubtext')}</>}
                </Text>
                {feedback && (
                    <ValidationCallout
                        testId="partition-key-feedback"
                        id={feedbackId}
                        severity={feedback.severity}
                        title={feedback.title}
                        message={feedback.message}
                    />
                )}
                {allowHierarchical && (
                    <div className={classes.levels}>
                        <CollapsibleSection
                            id="addCollection-hierarchicalPartitionKey"
                            title={t('createContainer.hierarchicalPartitionKey')}
                            marker
                            open={hierarchicalOpen}
                            onOpenChange={onHierarchicalOpenChange}
                        >
                            <Checkbox
                                input={{ ...testIdProps('partition-key-final-id') }}
                                ref={finalIdRef}
                                className={classes.finalId}
                                checked={finalId}
                                disabled={!finalId && full}
                                onChange={(_event, data) => change(levels, data.checked === true)}
                                label={
                                    <span>
                                        <Text
                                            data-testid="partition-key-setup-row-text-2"
                                            weight="semibold"
                                            size={200}
                                            block
                                        >
                                            {t('createContainer.finalIdLabel', { path: FINAL_ID_PATH })}
                                        </Text>
                                        <Text
                                            data-testid="partition-key-setup-row-final-id-description"
                                            size={200}
                                            className={classes.finalIdDescription}
                                        >
                                            {t('createContainer.finalIdDescription')}
                                        </Text>
                                    </span>
                                }
                            />
                            {levels.map((level, index) => {
                                const pathIndex = index + 1;
                                const levelNumber = index + 2;
                                const error = levelErrors[pathIndex];
                                return (
                                    <div key={`level-${index}`}>
                                        <div className={classes.levelRow}>
                                            <Text
                                                data-testid={`partition-key-setup-row-level-label-${index + 1}`}
                                                className={classes.levelLabel}
                                            >
                                                {t('createContainer.levelLabel', { level: levelNumber })}
                                            </Text>
                                            <Input
                                                input={{
                                                    ...testIdProps(
                                                        `add-collection-sub-partition-key-value-${pathIndex}`,
                                                    ),
                                                }}
                                                id={`addCollection-subPartitionKeyValue-${pathIndex}`}
                                                ref={(element) => {
                                                    levelRefs.current[index] = element;
                                                }}
                                                autoComplete="off"
                                                placeholder={t('createContainer.levelPlaceholder')}
                                                aria-label={t('createContainer.levelLabel', { level: levelNumber })}
                                                aria-invalid={error ? true : undefined}
                                                aria-describedby={error ? `${levelErrorId}-${pathIndex}` : undefined}
                                                value={level}
                                                onChange={(_event, data) => {
                                                    onPathChange(pathIndex, data.value);
                                                    if (
                                                        data.value.trim() === FINAL_ID_PATH &&
                                                        index === levels.length - 1
                                                    ) {
                                                        // The level now reads as the "final /id" checkbox; keep focus nearby.
                                                        finalIdRef.current?.focus();
                                                    }
                                                }}
                                            />
                                            <Button
                                                data-testid={`partition-key-remove-level-${index + 1}`}
                                                aria-label={t('createContainer.removeLevelAriaLabel', {
                                                    level: levelNumber,
                                                })}
                                                onClick={() =>
                                                    change(
                                                        levels.filter((_item, itemIndex) => itemIndex !== index),
                                                        finalId,
                                                    )
                                                }
                                            >
                                                {t('createContainer.remove')}
                                            </Button>
                                            {error && (
                                                <div
                                                    data-testid={`partition-key-setup-row-level-error-${index + 1}`}
                                                    className={classes.levelError}
                                                >
                                                    <ValidationCallout
                                                        testId={`partition-key-level-error-${pathIndex}`}
                                                        id={`${levelErrorId}-${pathIndex}`}
                                                        severity="error"
                                                        title={error}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                            {!full && (
                                <Button
                                    data-testid="partition-key-add-level"
                                    appearance="transparent"
                                    className={classes.addButton}
                                    icon={<AddRegular />}
                                    onClick={() => {
                                        change([...levels, ''], finalId);
                                        setFocusLevel(levels.length);
                                    }}
                                >
                                    {t('createContainer.addLevel')}
                                </Button>
                            )}
                            <Text
                                data-testid="partition-key-setup-row-levels-used"
                                size={200}
                                className={classes.levelsUsed}
                            >
                                {t('createContainer.levelsUsed', { used, max: MAX_PARTITION_KEY_PATHS })}{' '}
                                <Link
                                    data-testid="partition-key-setup-row-link"
                                    href={Links.hierarchicalPartitioning}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    {t('common.learnMore')}
                                </Link>
                            </Text>
                        </CollapsibleSection>
                    </div>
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
