/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import {
    Badge,
    Button,
    DrawerBody,
    DrawerFooter,
    DrawerHeader,
    DrawerHeaderTitle,
    Field,
    makeStyles,
    Spinner,
    Tag,
    Text,
    Textarea,
    tokens,
    useId,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { ValidationCallout } from '../../../shared/ui/layout/ValidationCallout.js';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import {
    type PartitionKeyAdvisorPaneSlot,
    type PartitionKeyAdvisorPaneStyles,
} from '../../../shared/ui/styles/types.js';
import {
    getPartitionKeyAdvisorScenarios,
    type PartitionKeyAdvisorProvider,
    type PartitionKeyAdvisorRequest,
    type PartitionKeyRecommendation,
    type Translate,
} from '../../core/index.js';

export type PartitionKeyAdvisorPhase = 'open' | 'recommend' | 'recommendError' | 'apply' | 'close';

/** Advisor telemetry: phases and the scenario id only, never the description or the key. */
export interface PartitionKeyAdvisorEvent {
    phase: PartitionKeyAdvisorPhase;
    scenario?: string;
}

export interface PartitionKeyAdvisorPaneProps {
    t: Translate;
    icon: React.ReactElement;
    /** Header title (default "Copilot"). */
    title?: string;
    /** Header badge (default "Preview"); `false` hides it. */
    badge?: string | false;
    provider: PartitionKeyAdvisorProvider;
    /** Form context sent with every request. */
    getRequestContext(): Omit<PartitionKeyAdvisorRequest, 'description'>;
    /** Controlled so the text survives closing and reopening the pane. */
    description: string;
    onDescriptionChange(description: string): void;
    recommendation?: PartitionKeyRecommendation;
    onRecommendationChange(recommendation: PartitionKeyRecommendation | undefined): void;
    /** Why the recommendation can't be applied (e.g. a hierarchical key with the legacy SDK option); disables Use. */
    getApplyBlockedReason?(recommendation: PartitionKeyRecommendation): string | undefined;
    onApply(recommendation: PartitionKeyRecommendation): void;
    onClose(): void;
    onEvent?(event: PartitionKeyAdvisorEvent): void;
    styles?: PartitionKeyAdvisorPaneStyles;
}

const useStyles = makeStyles<PartitionKeyAdvisorPaneSlot>({
    root: {
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        backgroundColor: tokens.colorNeutralBackground1,
    },
    header: { borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}` },
    body: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
        paddingTop: tokens.spacingVerticalL,
    },
    author: { display: 'flex', alignItems: 'center', columnGap: tokens.spacingHorizontalS },
    intro: { color: tokens.colorNeutralForeground3 },
    scenarios: { display: 'flex', flexWrap: 'wrap', gap: tokens.spacingHorizontalS },
    scenario: {},
    result: {
        border: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
        borderRadius: tokens.borderRadiusXLarge,
        overflow: 'hidden',
    },
    resultHead: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalXXS,
        padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}`,
        backgroundColor: tokens.colorNeutralBackground2,
        borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    resultKey: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase400 },
    resultBody: {
        display: 'flex',
        flexDirection: 'column',
        rowGap: tokens.spacingVerticalM,
        padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}`,
    },
    tags: { display: 'flex', flexWrap: 'wrap', gap: tokens.spacingHorizontalXS },
    resultActions: {
        display: 'flex',
        justifyContent: 'flex-end',
        columnGap: tokens.spacingHorizontalS,
        padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}`,
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    footer: {
        flexDirection: 'column',
        alignItems: 'stretch',
        rowGap: tokens.spacingVerticalS,
        borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    privacy: { color: tokens.colorNeutralForeground3 },
});

const useLocalStyles = makeStyles({
    footerActions: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: tokens.spacingHorizontalS,
    },
    heading: { margin: 0 },
    definitions: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalM, margin: 0 },
    term: { fontWeight: tokens.fontWeightSemibold },
    definitionText: {
        margin: `${tokens.spacingVerticalXXS} 0 0`,
        color: tokens.colorNeutralForeground3,
        fontSize: tokens.fontSizeBase200,
        lineHeight: tokens.lineHeightBase200,
    },
});

const isAbortError = (error: unknown): boolean => error instanceof Error && error.name === 'AbortError';

/**
 * The New Container form's Copilot pane: describe the workload (or pick a scenario), get a partition key recommendation with
 * its assumptions, "Why" and "Watch for", then Use this key. Recommendations come from `provider`.
 */
export const PartitionKeyAdvisorPane: React.FunctionComponent<PartitionKeyAdvisorPaneProps> = ({
    t,
    icon,
    title,
    badge,
    provider,
    getRequestContext,
    description,
    onDescriptionChange,
    recommendation,
    onRecommendationChange,
    getApplyBlockedReason,
    onApply,
    onClose,
    onEvent,
    styles,
}: PartitionKeyAdvisorPaneProps) => {
    const classes = useSlotClassNames('partitionKeyAdvisorPane', useStyles(), styles);
    const local = useLocalStyles();
    const composerRef = React.useRef<HTMLTextAreaElement>(null);
    const request = React.useRef<AbortController | undefined>(undefined);
    const [status, setStatus] = React.useState<'idle' | 'loading' | 'error'>('idle');
    const resultHeadingId = useId('advisor-result');
    const blockedReason = recommendation && getApplyBlockedReason?.(recommendation);

    React.useEffect(() => {
        composerRef.current?.focus();
        return () => request.current?.abort();
    }, []);

    const run = async (text: string, scenario?: string): Promise<void> => {
        if (!text.trim()) {
            composerRef.current?.focus();
            return;
        }
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setStatus('loading');
        onEvent?.({ phase: 'recommend', scenario });
        try {
            const next = await provider.recommend({ ...getRequestContext(), description: text }, controller.signal);
            if (controller.signal.aborted) {
                return;
            }
            onRecommendationChange(next);
            setStatus('idle');
        } catch (error) {
            if (controller.signal.aborted || isAbortError(error)) {
                return;
            }
            onRecommendationChange(undefined);
            setStatus('error');
            onEvent?.({ phase: 'recommendError', scenario });
        }
    };

    const scenarios = getPartitionKeyAdvisorScenarios(t);

    return (
        <div
            data-testid="partition-key-advisor-pane-title"
            className={classes.root}
            role="complementary"
            aria-label={title ?? t('createContainer.advisor.title')}
            onKeyDown={(event) => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    onClose();
                }
            }}
        >
            <DrawerHeader className={classes.header}>
                <DrawerHeaderTitle
                    action={
                        <Button
                            data-testid="partition-key-advisor-close"
                            appearance="subtle"
                            aria-label={t('createContainer.advisor.close')}
                            icon={<DismissRegular />}
                            onClick={onClose}
                        />
                    }
                >
                    <span className={classes.author}>
                        {icon}
                        {title ?? t('createContainer.advisor.title')}
                        {badge !== false && (
                            <Badge appearance="tint" color="brand" size="small">
                                {badge ?? t('createContainer.advisor.badge')}
                            </Badge>
                        )}
                    </span>
                </DrawerHeaderTitle>
            </DrawerHeader>
            <DrawerBody className={classes.body}>
                <Text data-testid="partition-key-advisor-pane-author" weight="semibold" className={classes.author}>
                    {icon}
                    {t('createContainer.advisor.author')}
                </Text>
                <Text
                    data-testid="partition-key-advisor-pane-heading"
                    as="h3"
                    size={500}
                    weight="semibold"
                    block
                    className={local.heading}
                >
                    {t('createContainer.advisor.heading')}
                </Text>
                <Text data-testid="partition-key-advisor-pane-intro" className={classes.intro}>
                    {t('createContainer.advisor.intro')}
                </Text>
                <Text data-testid="partition-key-advisor-pane-text-4" weight="semibold" size={200}>
                    {t('createContainer.advisor.scenarioLabel')}
                </Text>
                <div className={classes.scenarios}>
                    {scenarios.map((scenario) => (
                        <Button
                            data-testid={`partition-key-advisor-scenario-${scenario.id}`}
                            key={scenario.id}
                            className={classes.scenario}
                            size="small"
                            shape="circular"
                            onClick={() => {
                                onDescriptionChange(scenario.prompt);
                                void run(scenario.prompt, scenario.id);
                            }}
                        >
                            {scenario.label}
                        </Button>
                    ))}
                </div>
                <div data-testid="partition-key-advisor-pane-div-3" aria-live="polite">
                    {status === 'loading' && (
                        <Spinner
                            data-testid="partition-key-advisor-loading"
                            size="tiny"
                            label={t('createContainer.advisor.loading')}
                        />
                    )}
                    {status === 'error' && (
                        <ValidationCallout
                            testId="partition-key-advisor-error"
                            severity="error"
                            title={t('createContainer.advisor.errorTitle')}
                            message={t('createContainer.advisor.errorMessage')}
                        />
                    )}
                    {status !== 'loading' && recommendation && (
                        <section
                            data-testid="partition-key-advisor-result"
                            className={classes.result}
                            aria-labelledby={resultHeadingId}
                        >
                            <div className={classes.resultHead}>
                                <Text data-testid="advisor-result" id={resultHeadingId} size={200}>
                                    {t('createContainer.advisor.resultHeading')}
                                </Text>
                                <Text
                                    data-testid="partition-key-advisor-pane-result-key"
                                    weight="semibold"
                                    className={classes.resultKey}
                                >
                                    {recommendation.paths.join(' + ')}
                                </Text>
                            </div>
                            <div className={classes.resultBody}>
                                <div
                                    data-testid="partition-key-advisor-pane-assumptions"
                                    className={classes.tags}
                                    role="list"
                                    aria-label={t('createContainer.advisor.assumptions')}
                                >
                                    {recommendation.tags.map((tag) => (
                                        <Tag key={tag} role="listitem" size="small" appearance="outline">
                                            {tag}
                                        </Tag>
                                    ))}
                                </div>
                                <dl className={local.definitions}>
                                    <div>
                                        <dt className={local.term}>{t('createContainer.advisor.why')}</dt>
                                        <dd className={local.definitionText}>{recommendation.why}</dd>
                                    </div>
                                    <div>
                                        <dt className={local.term}>{t('createContainer.advisor.watchFor')}</dt>
                                        <dd className={local.definitionText}>{recommendation.watchFor}</dd>
                                    </div>
                                </dl>
                                {blockedReason && (
                                    <ValidationCallout
                                        testId="partition-key-advisor-blocked"
                                        severity="warning"
                                        title={blockedReason}
                                    />
                                )}
                            </div>
                            <div className={classes.resultActions}>
                                <Button
                                    data-testid="partition-key-advisor-refine"
                                    onClick={() => composerRef.current?.focus()}
                                >
                                    {t('createContainer.advisor.refine')}
                                </Button>
                                <Button
                                    data-testid="partition-key-advisor-apply"
                                    appearance="primary"
                                    disabled={!!blockedReason}
                                    onClick={() => {
                                        onEvent?.({ phase: 'apply' });
                                        onApply(recommendation);
                                    }}
                                >
                                    {t('createContainer.advisor.useKey')}
                                </Button>
                            </div>
                        </section>
                    )}
                </div>
            </DrawerBody>
            <DrawerFooter className={classes.footer}>
                <Field
                    data-testid={`partition-key-advisor-description-field`}
                    label={t('createContainer.advisor.composerLabel')}
                >
                    <Textarea
                        textarea={{ ...testIdProps('partition-key-advisor-description') }}
                        ref={composerRef}
                        resize="vertical"
                        rows={4}
                        placeholder={t('createContainer.advisor.composerPlaceholder')}
                        value={description}
                        onChange={(_event, data) => onDescriptionChange(data.value)}
                        onKeyDown={(event) => {
                            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                                event.preventDefault();
                                void run(description);
                            }
                        }}
                    />
                </Field>
                <div className={local.footerActions}>
                    <Text data-testid="partition-key-advisor-pane-privacy" size={100} className={classes.privacy}>
                        {t('createContainer.advisor.privacy')}
                    </Text>
                    <Button
                        data-testid="partition-key-advisor-submit"
                        appearance="primary"
                        disabled={status === 'loading'}
                        onClick={() => void run(description)}
                    >
                        {t('createContainer.advisor.submit')}
                    </Button>
                </div>
            </DrawerFooter>
        </div>
    );
};
