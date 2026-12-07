/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Accordion,
    AccordionHeader,
    AccordionItem,
    AccordionPanel,
    Badge,
    type BadgeProps,
    Button,
    Card,
    Dialog,
    DialogActions,
    DialogBody,
    DialogContent,
    DialogSurface,
    DialogTitle,
    DialogTrigger,
    Link,
    makeStyles,
    Text,
    tokens,
    typographyStyles,
    useAnnounce,
    useRestoreFocusTarget,
} from '@fluentui/react-components';
import { ChevronRight16Regular, Dismiss16Regular, Sparkle16Regular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { getVisibleAdvisories } from '../../../panels/accountOverview/services/advisories/core/helpers';
import {
    type DerivedAdvisory,
    type DerivedAdvisoryRule,
    type DerivedAdvisorySeverity,
    type DerivedAdvisoriesResult,
    type UnavailableReason,
} from '../../api/types';
import { ThemedTooltip as Tooltip } from '../../common/ThemedTooltip';
import { AdvisoryText } from './AdvisoryText';
import { CollapsibleNotice } from './CollapsibleNotice';
import { DIAGNOSTIC_SETTINGS_URL, EmptyState, useDashboardActions } from './DashboardChrome';

const SEVERITY_TONE: Record<DerivedAdvisorySeverity, BadgeProps['color']> = {
    High: 'danger',
    Medium: 'warning',
    Low: 'subtle',
};

/** Higher wins when picking a group's headline severity and when ordering the cards. */
const SEVERITY_RANK: Record<DerivedAdvisorySeverity, number> = {
    High: 3,
    Medium: 2,
    Low: 1,
};

const useStyles = makeStyles({
    root: {
        display: 'flex',
        flexDirection: 'column',
        gap: tokens.spacingVerticalM,
    },
    provenanceRow: {
        display: 'flex',
        alignItems: 'center',
        gap: tokens.spacingHorizontalS,
        flexWrap: 'wrap',
        flexShrink: 0,
    },
    provenance: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: tokens.spacingHorizontalXS,
        alignSelf: 'flex-start',
        flexShrink: 0,
    },
    coveragePill: {
        // A focusable badge so keyboard/screen-reader users can reach the "why" tooltip (focusableBadge pattern).
        cursor: 'default',
    },
    body: {
        display: 'flex',
        flexDirection: 'column',
    },
    list: {
        display: 'flex',
        flexDirection: 'column',
        gap: tokens.spacingVerticalS,
    },
    groupCard: {
        gap: tokens.spacingVerticalXS,
        width: '100%',
        textAlign: 'left',
    },
    groupDescription: {
        ...typographyStyles.body1,
        color: tokens.colorNeutralForeground2,
    },
    groupMeta: {
        display: 'flex',
        alignItems: 'center',
        gap: tokens.spacingHorizontalS,
        marginTop: tokens.spacingVerticalXXS,
    },
    groupCount: {
        ...typographyStyles.body1Strong,
        color: tokens.colorNeutralForeground1,
    },
    chevron: {
        marginLeft: 'auto',
        color: tokens.colorNeutralForeground2,
        flexShrink: 0,
    },
    dialogSurface: {
        maxWidth: '640px',
    },
    dialogList: {
        display: 'flex',
        flexDirection: 'column',
        listStyleType: 'none',
        padding: 0,
        marginBottom: 0,
        maxHeight: '60vh',
        overflowY: 'auto',
    },
    detailItem: {
        display: 'flex',
        alignItems: 'flex-start',
        gap: tokens.spacingHorizontalS,
        paddingTop: tokens.spacingVerticalS,
        paddingBottom: tokens.spacingVerticalS,
        borderBottom: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
    },
    detailContent: {
        flexGrow: 1,
        minWidth: 0,
    },
    detailDescription: {
        display: 'flex',
        flexDirection: 'column',
        gap: tokens.spacingVerticalXS,
        marginTop: tokens.spacingVerticalS,
    },
    detailScope: {
        ...typographyStyles.body1Strong,
        overflowWrap: 'anywhere',
    },
    item: {
        display: 'flex',
        flexDirection: 'column',
        gap: tokens.spacingVerticalXXS,
        padding: tokens.spacingHorizontalM,
        borderRadius: tokens.borderRadiusMedium,
        border: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke1}`,
        backgroundColor: tokens.colorNeutralBackground1,
    },
    titleRow: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: tokens.spacingHorizontalS,
    },
    titleGroup: {
        display: 'flex',
        alignItems: 'center',
        gap: tokens.spacingHorizontalS,
        minWidth: 0,
    },
    title: {
        ...typographyStyles.body1Strong,
        overflowWrap: 'anywhere',
    },
    rationale: {
        ...typographyStyles.body1,
        color: tokens.colorNeutralForeground1,
    },
    action: {
        ...typographyStyles.body1,
        color: tokens.colorNeutralForeground2,
    },
    threshold: {
        ...typographyStyles.caption1,
        color: tokens.colorNeutralForeground2,
    },
    emptyState: {
        padding: tokens.spacingVerticalL,
        textAlign: 'center',
        color: tokens.colorNeutralForeground2,
    },
    srOnly: {
        position: 'absolute',
        width: '1px',
        height: '1px',
        padding: 0,
        margin: '-1px',
        overflow: 'hidden',
        clipPath: 'inset(50%)',
        whiteSpace: 'nowrap',
        border: 0,
    },
});

function severityLabel(severity: DerivedAdvisorySeverity): string {
    switch (severity) {
        case 'High':
            return l10n.t('High');
        case 'Medium':
            return l10n.t('Medium');
        case 'Low':
            return l10n.t('Low');
    }
}

/**
 * Detector-level display copy for a rule: the group card shows this name + description once per detector, no matter
 * how many containers fired it. The per-container specifics (which container, the exact numbers, the suggested fix)
 * stay on each {@link DerivedAdvisory} and are shown in the drill-in dialog. Keeping this map in the webview avoids a
 * server round-trip for static presentation strings while the detectors keep owning the per-container rationale.
 */
function ruleMeta(rule: DerivedAdvisoryRule): { name: string; description: string } {
    switch (rule) {
        case 'HotPartitionRisk':
            return {
                name: l10n.t('Hot partitions'),
                description: l10n.t(
                    'One physical partition is saturated while its siblings sit idle. Traffic is skewed toward a single partition-key range.',
                ),
            };
        case 'SustainedThrottlingInRegion':
            return {
                name: l10n.t('Sustained throttling'),
                description: l10n.t(
                    'A physical partition is saturated and no sibling has sufficient headroom, indicating uniform capacity pressure while requests are throttled.',
                ),
            };
        case 'OverProvisioning':
            return {
                name: l10n.t('Over-provisioned throughput'),
                description: l10n.t(
                    'Provisioned RU/s stays well above observed demand, so you are paying for capacity the workload never uses.',
                ),
            };
        case 'AutoscaleCandidate':
            return {
                name: l10n.t('Autoscale candidates'),
                description: l10n.t(
                    'Measured hourly demand and regional billing terms indicate autoscale could cost less at the same capacity.',
                ),
            };
        case 'StorageGrowthRisk':
            return {
                name: l10n.t('Container storage growth'),
                description: l10n.t(
                    'Measured container data size and changes support retention planning, not a forecast of partition limits.',
                ),
            };
        case 'StorageSkewRisk':
            return {
                name: l10n.t('Logical partition storage'),
                description: l10n.t(
                    'A recent logical-key size sample is close to the default limit. Verify the applicable limit and remaining headroom.',
                ),
            };
        case 'IndexingCostRisk':
            return {
                name: l10n.t('Indexing cost risk'),
                description: l10n.t(
                    'Index storage is large relative to data. Review query requirements; this ratio alone does not prove indexes are unused.',
                ),
            };
        case 'ExpensiveConsistency':
            return {
                name: l10n.t('Expensive consistency'),
                description: l10n.t(
                    'A strong or bounded-staleness consistency level multiplies read RU cost. Relax it where the workload allows.',
                ),
            };
        case 'MultiRegionWriteAntipattern':
            return {
                name: l10n.t('Multi-region write antipattern'),
                description: l10n.t(
                    'Review whether multi-region writes fit the API, write-region configuration and environment requirements.',
                ),
            };
        case 'IdleContainer':
            return {
                name: l10n.t('Idle provisioned offers'),
                description: l10n.t(
                    'Provisioned containers or shared database offers serve almost no traffic. Review recoverable manual capacity or the autoscale idle floor.',
                ),
            };
        case 'PartitionMergeCandidate':
            return {
                name: l10n.t('Partition merge candidates'),
                description: l10n.t(
                    'Containers have more physical partitions than their RU/s and storage need, adding avoidable per-partition overhead.',
                ),
            };
        case 'AutoscaleMaxOverProvisioned':
            return {
                name: l10n.t('Autoscale max set too high'),
                description: l10n.t(
                    'Autoscale offers rarely approach their configured maximum. Review analytical targets and service minima before changing capacity.',
                ),
            };
        case 'AutoscaleToManualCandidate':
            return {
                name: l10n.t('Autoscale to manual candidates'),
                description: l10n.t(
                    'Measured hourly provisioning and regional billing terms indicate manual throughput could cost less at the same capacity.',
                ),
            };
        case 'ServerlessCandidate':
            return {
                name: l10n.t('Serverless candidates'),
                description: l10n.t(
                    'Measured account consumption at regional serverless rates would have cost less than provisioned throughput for the same dates.',
                ),
            };
        case 'ServerlessThrottling':
            return {
                name: l10n.t('Serverless throttling'),
                description:
                    l10n.t('A serverless container is throttling requests.') +
                    ' ' +
                    l10n.t('Investigate the affected hours; serverless has no provisioned RU/s setting to raise.'),
            };
        case 'CrossPartitionQuery':
            return {
                name: l10n.t('Cross-partition queries'),
                description: l10n.t(
                    'Some query shapes touch multiple partitions on average, which can increase RU use.',
                ),
            };
        case 'ShardKeyMisalignment':
            return {
                name: l10n.t('Partition key misalignment'),
                description: l10n.t(
                    'Queries filter on a field other than the partition key, so they cannot target a single partition.',
                ),
            };
        case 'UncontrolledIngestion':
            return {
                name: l10n.t('Throttling during write activity'),
                description: l10n.t(
                    'Writes accounted for most measured RU in the same interval that an operation group was throttled. Timing alone does not establish cause.',
                ),
            };
        case 'SharedThroughputStarvation':
            return {
                name: l10n.t('Shared-pool contention'),
                description: l10n.t(
                    'Recurring differences in RU consumption and throttling between the same shared containers suggest contention.',
                ),
            };
        case 'PaidContinuousBackup':
            return {
                name: l10n.t('Paid continuous backup'),
                description: l10n.t(
                    'Review paid restore-history retention on positively inferred non-production accounts without compromising recovery requirements.',
                ),
            };
        case 'NonThrottlingErrors':
            return {
                name: l10n.t('Non-throttling errors'),
                description: l10n.t(
                    'Only service error responses (HTTP 5xx) are graded, independently in each completed hour. Other error statuses are shown separately in Telemetry observations.',
                ),
            };
        case 'ThrottlingByOperation':
            return {
                name: l10n.t('Throttling by operation'),
                description: l10n.t(
                    'See which operations received HTTP 429 responses in each observed hour. Operation shares do not indicate the cause.',
                ),
            };
        case 'PerRegionAutoscaleCandidate':
            return {
                name: l10n.t('Per-region autoscale review'),
                description: l10n.t(
                    'Dynamic scaling lets each region and physical partition scale independently on provisioned autoscale offers, including in single-region accounts.',
                ),
            };
        case 'ReservedCapacityCandidate':
            return {
                name: l10n.t('Reserved-capacity review'),
                description: l10n.t(
                    'Provisioned capacity warrants reviewing eligible usage and existing reservations. This is not a savings estimate or a purchase recommendation.',
                ),
            };
    }
}

/** A detector's advisories grouped for the summary card + drill-in dialog. */
interface AdvisoryGroup {
    rule: DerivedAdvisoryRule;
    name: string;
    description: string;
    /** The most severe advisory in the group drives the card's badge and sort order. */
    severity: DerivedAdvisorySeverity;
    advisories: DerivedAdvisory[];
    /** Distinct resource scopes that fired this rule; empty for account-wide rules. */
    scopeCount: number;
}

/**
 * Collapses the flat advisory list into one entry per detector. At scale a per-resource list can run to tens of
 * thousands of rows; grouping keeps the card to at most one row per detector and defers the resource list to
 * an on-demand dialog, so the DOM never holds every finding at once.
 */
function groupAdvisories(advisories: readonly DerivedAdvisory[]): AdvisoryGroup[] {
    const byRule = new Map<DerivedAdvisoryRule, DerivedAdvisory[]>();
    for (const advisory of advisories) {
        const bucket = byRule.get(advisory.rule);
        if (bucket) {
            bucket.push(advisory);
        } else {
            byRule.set(advisory.rule, [advisory]);
        }
    }
    const groups: AdvisoryGroup[] = [];
    for (const [rule, ruleAdvisories] of byRule) {
        const meta = ruleMeta(rule);
        const severity = ruleAdvisories.reduce<DerivedAdvisorySeverity>(
            (worst, a) => (SEVERITY_RANK[a.severity] > SEVERITY_RANK[worst] ? a.severity : worst),
            'Low',
        );
        const scopeCount = new Set(ruleAdvisories.map((a) => a.scope).filter((s): s is string => !!s)).size;
        groups.push({
            rule,
            name: meta.name,
            description: meta.description,
            severity,
            advisories: ruleAdvisories,
            scopeCount,
        });
    }
    groups.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.name.localeCompare(b.name));
    return groups;
}

/**
 * Reason-specific copy for the partial-coverage notice shown when the Log Analytics ("Tier-2") analyzers were
 * skipped. Each reason has a different fix, so the notice names it and, where actionable, links to guidance. The
 * Tier-1 advisories still render above/below — this notice explains that some log-based checks did not run.
 */
function logCoverageNotice(source: DerivedAdvisoriesResult['logSource']): {
    body: string;
    linkLabel?: string;
    linkUrl?: string;
} {
    if (
        source?.failures?.some((failure) => failure.kind === 'authentication') &&
        !source.failures.some((failure) => failure.reason === 'rbac' && failure.kind !== 'authentication')
    ) {
        return {
            body: l10n.t(
                'Sign-in required. Check your Azure sign-in, tenant and credentials; assigning a role alone may not resolve this failure.',
            ),
        };
    }
    switch (source?.reason) {
        case 'logAnalyticsDisabled':
            return {
                body:
                    l10n.t('Some required CDB log tables could not be queried.') +
                    ' ' +
                    l10n.t(
                        'Check that DataPlaneRequests5M or DataPlaneRequests, and QueryRuntimeStatistics, are exported to Log Analytics in resource-specific mode, not only AzureDiagnostics. Query RU evidence requires raw DataPlaneRequests.',
                    ) +
                    ' ' +
                    l10n.t('Missing tables can also reflect access restrictions or delayed ingestion.'),
                linkLabel: l10n.t('Learn how to enable diagnostic settings'),
                linkUrl: DIAGNOSTIC_SETTINGS_URL,
            };
        case 'rbac':
            return {
                body:
                    l10n.t('Some log-based checks were denied access.') +
                    ' ' +
                    l10n.t(
                        'Check the signed-in identity, resource log permissions, and the workspace access-control mode and table permissions.',
                    ) +
                    ' ' +
                    l10n.t('Enabling diagnostic settings does not grant query access.'),
                linkLabel: l10n.t('Learn about Log Analytics access'),
                linkUrl: 'https://learn.microsoft.com/azure/azure-monitor/logs/manage-access',
            };
        case 'noData':
        default:
            return {
                body:
                    l10n.t('Some log-based queries failed or returned incomplete results.') +
                    ' ' +
                    l10n.t(
                        'Available checks still contribute recommendations; this does not mean Log Analytics is disabled.',
                    ),
            };
    }
}

/** Card summary line: whether a scoped detector hit one or multiple resources, or the finding is account-wide. */
function groupCountLabel(group: AdvisoryGroup): string {
    if (group.scopeCount === 0) {
        return l10n.t('Account-wide');
    }
    return group.scopeCount === 1 ? l10n.t('1 resource affected') : l10n.t('Some resources affected');
}

/**
 * One summary card per detector. Shows the detector's name, description, headline severity, and affected-resource
 * summary — but not the resources themselves. Activating it opens the drill-in dialog with the full per-resource
 * list, so the section stays at one row per detector no matter how many findings the account has.
 */
const AdvisoryGroupCard = ({
    group,
    onOpen,
    buttonRef,
}: {
    group: AdvisoryGroup;
    onOpen: (rule: DerivedAdvisoryRule) => void;
    buttonRef: (el: HTMLDivElement | null) => void;
}) => {
    const styles = useStyles();
    const restoreFocusTargetAttributes = useRestoreFocusTarget();
    const count = groupCountLabel(group);
    const id = useId();
    return (
        <Card
            ref={buttonRef}
            className={styles.groupCard}
            appearance="outline"
            focusMode="off"
            // Card only supports a div root.
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="button"
            tabIndex={0}
            onClick={() => onOpen(group.rule)}
            // Card renders a div; activate this single action instead of entering a card focus group.
            onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    if (event.key === 'Enter') {
                        event.currentTarget.click();
                    }
                }
            }}
            onKeyUp={(event) => {
                if (event.key === ' ') {
                    event.preventDefault();
                    event.currentTarget.click();
                }
            }}
            aria-label={l10n.t('{name}. {count}. Show affected resources.', { name: group.name, count })}
            aria-describedby={`${id}-severity ${id}-description`}
            aria-haspopup="dialog"
            {...restoreFocusTargetAttributes}
        >
            <div className={styles.titleRow}>
                <div className={styles.titleGroup}>
                    <Badge
                        id={`${id}-severity`}
                        appearance="outline"
                        shape="circular"
                        color={SEVERITY_TONE[group.severity]}
                    >
                        {severityLabel(group.severity)}
                    </Badge>
                    <Text className={styles.title}>{group.name}</Text>
                </div>
            </div>
            <Text id={`${id}-description`} className={styles.groupDescription}>
                {group.description}
            </Text>
            <div className={styles.groupMeta}>
                <Text className={styles.groupCount}>{count}</Text>
                <ChevronRight16Regular className={styles.chevron} aria-hidden="true" />
            </div>
        </Card>
    );
};

/**
 * Shared guidance appears once above a compact resource list. Resource-specific evidence stays in disclosures,
 * so different measurements and recommendations remain available without repeating the common description.
 */
const AdvisoryDetailDialog = ({
    group,
    open,
    onOpenChange,
    dismissedIds,
    onDismiss,
}: {
    group: AdvisoryGroup | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    dismissedIds: ReadonlySet<string>;
    onDismiss: (id: string) => void;
}) => {
    const styles = useStyles();
    const id = useId();
    const dismissButtonRefs = useRef(new Map<string, HTMLButtonElement | HTMLAnchorElement>());
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    if (!group) {
        return null;
    }
    const rows = group.advisories.filter((advisory) => !dismissedIds.has(advisory.id));
    const detailFields = [
        { key: 'rationale', className: styles.rationale },
        { key: 'suggestedAction', className: styles.action },
        { key: 'thresholdReference', className: styles.threshold },
    ] as const;
    const first = rows[0];
    const sharedFields = detailFields.filter(
        ({ key }) => first && rows.every((advisory) => advisory[key] === first[key]),
    );
    const resourceFields = detailFields.filter((field) => !sharedFields.includes(field));
    return (
        <Dialog open={open} onOpenChange={(_, data) => onOpenChange(data.open)}>
            <DialogSurface className={styles.dialogSurface}>
                <DialogBody>
                    <DialogTitle>{group.name}</DialogTitle>
                    <DialogContent>
                        <Text className={styles.groupDescription} block>
                            {group.description}
                        </Text>
                        <div className={styles.detailDescription}>
                            {first &&
                                sharedFields.map(({ key, className }) => (
                                    <Text key={key} className={className}>
                                        <AdvisoryText text={first[key]} />
                                    </Text>
                                ))}
                        </div>
                        {/* Safari needs the explicit role when list-style is none. */}
                        {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles */}
                        <ul className={styles.dialogList} aria-label={group.name} role="list">
                            {rows.map((advisory, index) => {
                                const scopeLabel = advisory.scope ?? l10n.t('Account-wide');
                                const headerId = `${id}-${index}-toggle`;
                                const panelId = `${id}-${index}-evidence`;
                                return (
                                    <li key={advisory.id} className={styles.detailItem}>
                                        {resourceFields.length > 0 || advisory.costEstimate ? (
                                            <Accordion className={styles.detailContent} collapsible>
                                                <AccordionItem value={advisory.id}>
                                                    <AccordionHeader
                                                        as="h3"
                                                        size="small"
                                                        button={{ id: headerId, 'aria-controls': panelId }}
                                                    >
                                                        <span className={styles.detailScope}>{scopeLabel}</span>
                                                    </AccordionHeader>
                                                    <AccordionPanel
                                                        className={styles.detailDescription}
                                                        // AccordionPanel only supports a div root.
                                                        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                                                        role="region"
                                                        id={panelId}
                                                        aria-labelledby={headerId}
                                                        collapseMotion={{
                                                            children: (Component, props) => (
                                                                <Component {...props} unmountOnExit={false} />
                                                            ),
                                                        }}
                                                    >
                                                        {resourceFields.map(({ key, className }) => (
                                                            <Text key={key} className={className}>
                                                                <AdvisoryText text={advisory[key]} />
                                                            </Text>
                                                        ))}
                                                        {advisory.costEstimate && (
                                                            <CostEstimateDetails estimate={advisory.costEstimate} />
                                                        )}
                                                    </AccordionPanel>
                                                </AccordionItem>
                                            </Accordion>
                                        ) : (
                                            <Text className={styles.detailContent}>
                                                <span className={styles.detailScope}>{scopeLabel}</span>
                                            </Text>
                                        )}
                                        <Button
                                            ref={(element) => {
                                                if (element) {
                                                    dismissButtonRefs.current.set(advisory.id, element);
                                                } else {
                                                    dismissButtonRefs.current.delete(advisory.id);
                                                }
                                            }}
                                            size="small"
                                            appearance="subtle"
                                            icon={<Dismiss16Regular />}
                                            onClick={(event) => {
                                                if (
                                                    event.currentTarget.ownerDocument.activeElement ===
                                                    event.currentTarget
                                                ) {
                                                    // Move focus before removal so Fluent does not restore it outside the open dialog.
                                                    const neighbor = rows[index + 1] ?? rows[index - 1];
                                                    const target =
                                                        neighbor && dismissButtonRefs.current.get(neighbor.id);
                                                    (target ?? closeButtonRef.current)?.focus();
                                                }
                                                onDismiss(advisory.id);
                                            }}
                                            aria-label={l10n.t('Dismiss advisory for {scope}', {
                                                scope: scopeLabel,
                                            })}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    </DialogContent>
                    <DialogActions>
                        <DialogTrigger disableButtonEnhancement>
                            <Button ref={closeButtonRef} appearance="secondary">
                                {l10n.t('Close')}
                            </Button>
                        </DialogTrigger>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
};

export const DerivedAdvisories = ({
    active = true,
    navigationRevision = 0,
    result,
    loading,
    dismissedIds,
    onDismiss,
}: {
    active?: boolean;
    navigationRevision?: number;
    result?: DerivedAdvisoriesResult;
    loading: boolean;
    dismissedIds: ReadonlySet<string>;
    onDismiss: (id: string) => void;
}) => {
    const styles = useStyles();
    const { reportEvent } = useDashboardActions();
    const { announce } = useAnnounce();

    const rootRef = useRef<HTMLDivElement>(null);
    // Card buttons keyed by rule, so focus can return to the section when the open group's last advisory is dismissed.
    const cardRefs = useRef(new Map<string, HTMLDivElement | null>());
    const [announcement, setAnnouncement] = useState('');
    const [openRule, setOpenRule] = useState<DerivedAdvisoryRule | null>(null);
    const [openedAtRevision, setOpenedAtRevision] = useState(navigationRevision);

    // Collapse the flat advisory list (worst case: tens of thousands of container-scoped findings) into one group per
    // detector. Memoized on the raw list + dismissals so a card re-render never re-buckets the whole account.
    const groups = useMemo(() => {
        const visible = getVisibleAdvisories(result?.advisories ?? [], dismissedIds);
        return groupAdvisories(visible);
    }, [result?.advisories, dismissedIds]);
    const visibleCount = groups.reduce((total, group) => total + group.advisories.length, 0);
    const navigationChanged = openedAtRevision !== navigationRevision;
    const openGroup = active && !navigationChanged ? (groups.find((group) => group.rule === openRule) ?? null) : null;

    // Partial coverage: the section itself is available (Tier-1 ran) but some Log Analytics (Tier-2) checks failed.
    // We keep rendering all available advisories and surface Tier-2's degradation explicitly, rather than
    // blanking the card with an all-or-nothing empty-state.
    const logSource = result?.logSource;
    const partialCoverage = !!result?.available && !!logSource && logSource.available === false;
    const coverageReason = logSource?.reason;
    const metricPartialCoverage = !!result?.available && result.metricSource?.available === false;
    const metricCoverageIntent =
        result?.metricSource?.failures.some(
            (failure) => failure.reason !== 'noData' && failure.reason !== 'unsupported',
        ) || result?.diagnostics?.some((failure) => failure.source !== 'logs')
            ? 'warning'
            : 'info';

    useEffect(() => {
        if (partialCoverage) {
            reportEvent('analyzerSkipped', { tier: 'logAnalytics', reason: coverageReason ?? 'noData' });
        }
    }, [partialCoverage, coverageReason, reportEvent]);

    useEffect(() => {
        if (!active || navigationChanged) {
            setOpenRule(null);
            return;
        }
        // The open group emptied out (its last advisory was dismissed): close the dialog and move focus to the
        // section container, since the card that opened it is now gone.
        if (openRule && !openGroup) {
            setOpenRule(null);
            rootRef.current?.focus();
        }
    }, [openRule, openGroup, active, navigationChanged]);

    const handleOpen = (rule: DerivedAdvisoryRule) => {
        reportEvent('recommendationClicked', { source: 'derived', action: 'expand' });
        setOpenRule(rule);
        setOpenedAtRevision(navigationRevision);
    };

    const handleDismiss = (id: string) => {
        reportEvent('recommendationClicked', { source: 'derived', action: 'dismiss' });
        setAnnouncement(l10n.t('Advisory dismissed. {count} remaining.', { count: visibleCount - 1 }));
        onDismiss(id);
    };

    const provenance = (
        <Badge className={styles.provenance} appearance="tint" color="informative" icon={<Sparkle16Regular />}>
            {l10n.t('Derived from your telemetry')}
        </Badge>
    );

    const coverageLabel = l10n.t('Partial coverage');
    const coverageDescription = l10n.t('Some analyzers could not run, so coverage is partial.');
    const coverageBadge =
        partialCoverage || metricPartialCoverage ? (
            <Tooltip content={coverageDescription} relationship="description">
                <Badge
                    className={styles.coveragePill}
                    tabIndex={0}
                    appearance="tint"
                    color={partialCoverage || metricCoverageIntent === 'warning' ? 'warning' : 'informative'}
                    aria-label={coverageLabel}
                >
                    <span aria-hidden="true">{coverageLabel}</span>
                </Badge>
            </Tooltip>
        ) : null;

    const capacityThrottling = result?.available ? result.capacityThrottling : undefined;
    const observations = result?.available ? result.observations : undefined;
    const observationCount = observations?.length ?? 0;
    const capacityCount = capacityThrottling?.length ?? 0;
    const observationLabel = l10n.t('Telemetry observations ({count})', { count: observationCount });
    const capacityLabel = l10n.t('Observed throttling by resource ({count})', { count: capacityCount });
    const observationSignature = useMemo(
        () => (observations?.length ? JSON.stringify(observations) : ''),
        [observations],
    );
    const capacitySignature = useMemo(
        () => (capacityThrottling?.length ? JSON.stringify(capacityThrottling) : ''),
        [capacityThrottling],
    );
    const previousObservations = useRef(observationSignature);
    const previousCapacity = useRef(capacitySignature);

    useEffect(() => {
        const updates = [
            ...(previousCapacity.current !== capacitySignature ? [capacityLabel] : []),
            ...(previousObservations.current !== observationSignature ? [observationLabel] : []),
        ];
        if (active && updates.length) {
            announce(updates.join('\n'), { polite: true });
        }
        previousObservations.current = observationSignature;
        previousCapacity.current = capacitySignature;
    }, [active, announce, capacityLabel, capacitySignature, observationLabel, observationSignature]);
    const formatRate = (percent: number): string =>
        (percent / 100).toLocaleString(undefined, { style: 'percent', maximumSignificantDigits: 3 });

    let body: ReactNode;
    if (loading && !result) {
        body = <Text className={styles.emptyState}>{l10n.t('Analyzing your telemetry…')}</Text>;
    } else if (!result || !result.available) {
        body = <EmptyState reason={result?.reason ?? 'noData'} requiredRole={l10n.t('Monitoring Reader')} />;
    } else if (groups.length === 0) {
        body = (
            <Text className={styles.emptyState}>
                {partialCoverage || metricPartialCoverage
                    ? l10n.t('No advisories from the checks that completed.')
                    : l10n.t('No advisories from your telemetry right now.')}
            </Text>
        );
    } else {
        body = (
            <div className={styles.list}>
                {groups.map((group) => (
                    <AdvisoryGroupCard
                        key={group.rule}
                        group={group}
                        onOpen={handleOpen}
                        buttonRef={(el) => {
                            if (el) {
                                cardRefs.current.set(group.rule, el);
                            } else {
                                cardRefs.current.delete(group.rule);
                            }
                        }}
                    />
                ))}
            </div>
        );
    }

    return (
        <div ref={rootRef} className={styles.root} tabIndex={-1} aria-label={l10n.t('Recommendations')}>
            <output className={styles.srOnly} aria-live="polite">
                {announcement}
            </output>
            <div className={styles.provenanceRow}>
                {provenance}
                {coverageBadge}
            </div>
            <div className={styles.body}>
                {partialCoverage && <PartialCoverageNotice source={logSource} />}
                {metricPartialCoverage && (
                    <MetricCoverageNotice source={result?.metricSource} intent={metricCoverageIntent} />
                )}
                {active && result?.available && result.costSource?.available === false && (
                    <CostCoverageNotice source={result.costSource} />
                )}
                {!!capacityThrottling?.length && (
                    <TelemetryDetails label={capacityLabel}>
                        {() =>
                            capacityThrottling.map((item) => (
                                <li key={item.scope}>
                                    {l10n.t('{scope}: {throttled} of {total} requests returned HTTP 429 ({rate}).', {
                                        scope: item.scope,
                                        throttled: item.throttledRequests.toLocaleString(),
                                        total: item.totalRequests.toLocaleString(),
                                        rate: formatRate(item.throttleRatePercent),
                                    })}
                                    {item.explanation && ` ${item.explanation}`}
                                </li>
                            ))
                        }
                    </TelemetryDetails>
                )}
                {!!observations?.length && (
                    <TelemetryDetails label={observationLabel}>
                        {() =>
                            observations.map(({ rule, scope, intervalStart, description, backupStorageEstimate }) => (
                                <li key={JSON.stringify([rule, scope, intervalStart])}>
                                    {scope ? `${scope}: ${description}` : description}
                                    {backupStorageEstimate && (
                                        <div className={styles.detailDescription}>
                                            <CostEstimateDetails estimate={backupStorageEstimate} />
                                        </div>
                                    )}
                                </li>
                            ))
                        }
                    </TelemetryDetails>
                )}
                {body}
            </div>
            <AdvisoryDetailDialog
                group={openGroup}
                open={!!openGroup}
                onOpenChange={(open) => {
                    if (!open) {
                        setOpenRule(null);
                    }
                }}
                dismissedIds={dismissedIds}
                onDismiss={handleDismiss}
            />
        </div>
    );
};

const TelemetryDetails = ({ label, children }: { label: string; children: () => ReactNode }) => {
    const [open, setOpen] = useState(false);

    return (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>{label}</summary>
            {open && <ul>{children()}</ul>}
        </details>
    );
};

const CostEstimateDetails = ({ estimate }: { estimate: NonNullable<DerivedAdvisory['costEstimate']> }) => {
    const format = (value: number, maximumFractionDigits = 2) =>
        value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits });
    const amount =
        estimate.monthlyAmount > 0 && estimate.monthlyAmount < 0.01
            ? l10n.t('Less than {amount} {currency} per month', {
                  amount: format(0.01),
                  currency: estimate.currency,
              })
            : l10n.t('{amount} {currency} per month', {
                  amount: format(estimate.monthlyAmount),
                  currency: estimate.currency,
              });
    return estimate.basis === 'customerAmortizedBill' ? (
        <>
            <Text weight="semibold">{l10n.t('Estimated capacity savings: {amount}', { amount })}</Text>
            <Text>
                {l10n.t(
                    'Modeled at the matching amortized throughput meter rate, using 730 hours per month. This is not a guaranteed bill reduction; reservations, commitments and future demand affect realization. Estimates can overlap and must not be added together.',
                )}
            </Text>
            <Text>
                {estimate.rate.scope === 'account'
                    ? l10n.t('Rate scope: account.')
                    : l10n.t(
                          'Rate scope: subscription fallback after a successful account query returned no usable matching rate. This rate is not account-attributed.',
                      )}
            </Text>
            <Text>
                {l10n.t(
                    'Billing evidence: {cost} {currency} / {usage} billed 100-RU/s-hours, from {start} to {end} (UTC).',
                    {
                        cost: format(estimate.rate.cost),
                        currency: estimate.currency,
                        usage: format(estimate.rate.usage100RuHours),
                        start: estimate.rate.observationStart,
                        end: estimate.rate.observationEnd,
                    },
                )}
            </Text>
            <Text>
                {l10n.t(
                    'Model: {ru} recoverable RU/s maps to {units} billed 100-RU/s units per hour for this account. The meter rate is {rate} {currency} per billed unit-hour.',
                    {
                        ru: format(estimate.recoverableRu),
                        units: format(estimate.billedUnitsPerHour),
                        rate: (estimate.rate.cost / estimate.rate.usage100RuHours).toLocaleString(undefined, {
                            maximumSignificantDigits: 6,
                        }),
                        currency: estimate.currency,
                    },
                )}
            </Text>
            <Text>{l10n.t('Throughput meter: {meter}', { meter: estimate.rate.meters.join(', ') })}</Text>
        </>
    ) : (
        <>
            <Text weight="semibold">{l10n.t('Estimated backup storage at retail prices: {amount}', { amount })}</Text>
            <Text>
                {l10n.t(
                    'Estimated storage cost at retail prices, not customer-bill savings. Discounts, restore charges and future storage changes are excluded. Confirm recovery requirements before changing retention.',
                )}
            </Text>
            <Text>
                {l10n.t(
                    'DataUsageV2: {gb} decimal GB across {containers} logical containers at {timestamp}, observed once in {region}.',
                    {
                        gb: format(estimate.storageBytes / 1_000_000_000, 6),
                        containers: estimate.logicalContainers,
                        timestamp: estimate.snapshotAt,
                        region: estimate.referenceRegion,
                    },
                )}
            </Text>
            <Text>
                {l10n.t('Azure Retail Prices (USD), continuous-backup storage in: {regions}', {
                    regions: estimate.prices.map((price) => price.region).join(', '),
                })}
            </Text>
            {estimate.prices.map((price) => (
                <Text key={price.region}>
                    {l10n.t('{region}: {rate} USD per decimal GB-month; meter {meter}; effective from {start}.', {
                        region: price.region,
                        rate: price.perGbMonth.toLocaleString(undefined, { maximumSignificantDigits: 6 }),
                        meter: price.meterId,
                        start: price.effectiveStart,
                    })}
                    {price.effectiveEnd && ' ' + l10n.t('Effective until {end}.', { end: price.effectiveEnd })}
                </Text>
            ))}
        </>
    );
};

const CostCoverageNotice = ({ source }: { source: NonNullable<DerivedAdvisoriesResult['costSource']> }) => {
    const { announce } = useAnnounce();
    const title = l10n.t('Some cost estimates are unavailable');
    const reasons: Record<NonNullable<DerivedAdvisoriesResult['costSource']>['failures'][number]['kind'], string> = {
        notConfigured: l10n.t('Billing context was not available for this analysis.'),
        authentication: l10n.t('Verify Azure sign-in before retrying the billing query.'),
        accessDenied: l10n.t(
            'Cost evidence access was denied. Review billing and resource permissions with your administrator; Cost Management Reader may be required for throughput estimates.',
        ),
        rateLimited: l10n.t('The service rate-limited the cost query. Wait before refreshing again.'),
        timeout: l10n.t('The cost query timed out. Check network and service availability before retrying.'),
        serviceError: l10n.t('The cost service could not complete the request. Retry later.'),
        queryError: l10n.t('The cost query failed. This does not establish a missing permission.'),
        invalidData: l10n.t('Cost evidence was invalid, ambiguous or incomplete; no estimate was substituted.'),
        noData: l10n.t(
            'No usable billing rate or complete fresh storage and regional pricing evidence was available. Missing data is not zero cost.',
        ),
        unsupported: l10n.t('Cost estimates are not supported for this account API or Azure cloud.'),
    };
    const items = source.failures.map(({ operation, kind }) => ({
        key: `${operation}-${kind}`,
        message:
            operation === 'throughput'
                ? l10n.t('Throughput: {reason}', { reason: reasons[kind] })
                : l10n.t('Continuous backup: {reason}', { reason: reasons[kind] }),
    }));
    const summary = items
        .map(({ message }) => message)
        .sort()
        .join(' ');
    const previousSummary = useRef(summary);
    useEffect(() => {
        // Fluent announces the mounted message bar; announce only subsequent changes here.
        if (previousSummary.current !== summary) {
            announce(summary, { polite: true });
        }
        previousSummary.current = summary;
    }, [announce, summary]);

    return (
        <CollapsibleNotice title={title} intent="warning" actions={null}>
            <div>{l10n.t('Capacity and configuration recommendations remain valid without monetary estimates.')}</div>
            <ul>
                {items.map(({ key, message }) => (
                    <li key={key}>{message}</li>
                ))}
            </ul>
        </CollapsibleNotice>
    );
};

const MetricCoverageNotice = ({
    source,
    intent,
}: {
    source: DerivedAdvisoriesResult['metricSource'];
    intent: 'info' | 'warning';
}) => {
    const { showOutput } = useDashboardActions();
    const reasons: Record<UnavailableReason, string> = {
        noData: l10n.t('Metric data unavailable or incomplete'),
        rbac: l10n.t('Access denied'),
        unsupported: l10n.t('Not supported for this account'),
        logAnalyticsDisabled: l10n.t('Required table unavailable'),
    };
    const failures = new Map(
        (source?.failures ?? []).map((failure) => [
            JSON.stringify([
                failure.rule,
                failure.reason,
                failure.rule === 'IndexingCostRisk' ? failure.scope : undefined,
            ]),
            failure,
        ]),
    );
    return (
        <CollapsibleNotice
            title={l10n.t('Incomplete workload analysis')}
            intent={intent}
            actions={
                <Button size="small" onClick={showOutput}>
                    {l10n.t('Show Output')}
                </Button>
            }
        >
            <div>
                {l10n.t(
                    'Some workload checks could not run. Missing or failed metric queries are not treated as zero usage.',
                ) +
                    ' ' +
                    l10n.t('Configuration checks and successful analyses still contribute recommendations.')}
            </div>
            <ul>
                {[...failures].map(([key, failure]) => (
                    <li key={key}>
                        {failure.rule === 'IndexingCostRisk' && failure.scope
                            ? `${ruleMeta(failure.rule).name} (${failure.scope}): ${reasons[failure.reason]}`
                            : `${ruleMeta(failure.rule).name}: ${reasons[failure.reason]}`}
                    </li>
                ))}
            </ul>
            <div>
                {l10n.t(
                    'The Output channel lists skipped checks and any request errors. Missing metric observations do not by themselves indicate insufficient permissions.',
                )}
            </div>
        </CollapsibleNotice>
    );
};

/**
 * Inline notice explaining which Log Analytics ("Tier-2") checks failed, above findings from successful checks.
 * Names the failure category and links to guidance where actionable.
 */
const PartialCoverageNotice = ({ source }: { source: DerivedAdvisoriesResult['logSource'] }) => {
    const { openUrl, showOutput } = useDashboardActions();
    const { body, linkLabel, linkUrl } = logCoverageNotice(source);
    const operations = {
        probeDataPlane: l10n.t('DataPlaneRequests availability'),
        probeDataPlane5M: l10n.t('DataPlaneRequests5M availability'),
        probeQueryRuntime: l10n.t('QueryRuntimeStatistics availability'),
        crossPartition: l10n.t('Query fan-out'),
        crossPartitionRu: l10n.t('Query RU evidence'),
        logicalStorage: l10n.t('Logical partition storage evidence'),
        consistencyReadRu: l10n.t('Consistency read RU evidence'),
        ingestionSummary: l10n.t('Ingestion totals'),
        ingestionBurst: l10n.t('Ingestion bursts'),
        ingestionUserAgent: l10n.t('Ingestion clients'),
        sharedThroughput: l10n.t('Shared throughput'),
        client: l10n.t('Log Analytics client'),
    };
    const kinds = {
        accessDenied: l10n.t('Access denied'),
        authentication: l10n.t('Sign-in required'),
        missingTable: l10n.t('Required table unavailable'),
        queryError: l10n.t('Query error'),
        partialFailure: l10n.t('Incomplete query result'),
        transient: l10n.t('Temporary service failure'),
        unknown: l10n.t('Unknown query failure'),
        clientUnavailable: l10n.t('Client unavailable'),
    };
    return (
        <CollapsibleNotice
            title={l10n.t('Partial coverage')}
            intent="warning"
            actions={
                <>
                    <Button size="small" onClick={showOutput}>
                        {l10n.t('Show Output')}
                    </Button>
                    {linkLabel && linkUrl && (
                        <Link as="button" onClick={() => openUrl(linkUrl)}>
                            {linkLabel}
                        </Link>
                    )}
                </>
            }
        >
            <div>{body}</div>
            {!!source?.failures?.length && (
                <ul>
                    {source.failures.map((failure) => (
                        <li key={`${failure.operation}-${failure.kind}-${failure.reason}`}>
                            {`${operations[failure.operation]}: ${kinds[failure.kind]}`}
                        </li>
                    ))}
                </ul>
            )}
            <div>
                {l10n.t('See the extension Output channel for the HTTP status, service error details, and request ID.')}
            </div>
        </CollapsibleNotice>
    );
};
