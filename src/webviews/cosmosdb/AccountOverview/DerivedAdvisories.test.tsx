/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import {
    accordionClassNames,
    accordionHeaderClassNames,
    accordionPanelClassNames,
    AnnounceProvider,
    badgeClassNames,
    cardClassNames,
    FluentProvider,
    messageBarClassNames,
    webLightTheme,
} from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ADVISORY_THRESHOLDS } from '../../../panels/accountOverview/services/advisories/core/thresholds';
import { analyzeDerivedAdvisories } from '../../../panels/accountOverview/services/advisories/engine';
import { type DerivedAdvisoriesResult, type DerivedAdvisoryRule } from '../../api/types';
import { CollapsibleNotice } from './CollapsibleNotice';
import { DashboardActionsProvider } from './DashboardChrome';
import { DerivedAdvisories } from './DerivedAdvisories';

vi.mock('./CollapsibleNotice', async (importOriginal) => {
    const actual = await importOriginal<{ CollapsibleNotice: typeof CollapsibleNotice }>();

    return { ...actual, CollapsibleNotice: vi.fn(actual.CollapsibleNotice) };
});

afterEach(() => {
    cleanup();
    vi.mocked(CollapsibleNotice).mockClear();
});

function noticeIntent(title: string) {
    screen.getByRole('group', { name: title });

    return vi.mocked(CollapsibleNotice).mock.calls.findLast(([props]) => props.title === title)?.[0].intent;
}

function showCoverage(source: DerivedAdvisoriesResult['logSource'], overrides: Partial<DerivedAdvisoriesResult> = {}) {
    const openUrl = vi.fn();
    const showOutput = vi.fn();
    const onDismiss = vi.fn();
    const view = (logSource: DerivedAdvisoriesResult['logSource']) => (
        <FluentProvider theme={webLightTheme}>
            <DashboardActionsProvider value={{ openUrl, showOutput, reportEvent: vi.fn() }}>
                <DerivedAdvisories
                    result={{ available: true, generatedAt: 0, advisories: [], logSource, ...overrides }}
                    loading={false}
                    dismissedIds={new Set()}
                    onDismiss={onDismiss}
                />
            </DashboardActionsProvider>
        </FluentProvider>
    );
    const { rerender } = render(view(source));
    return {
        openUrl,
        showOutput,
        onDismiss,
        rerenderCoverage: (logSource: DerivedAdvisoriesResult['logSource']) => rerender(view(logSource)),
    };
}

function expandNotice(title: string) {
    const notice = screen.getByRole('group', { name: title });
    fireEvent.click(within(notice).getByRole('button', { name: title }));
    return notice;
}

it('does not mount thousands of hourly observations while the list is collapsed', () => {
    const count = 3360;
    const observations: NonNullable<DerivedAdvisoriesResult['observations']> = Array.from(
        { length: count },
        (_, i) => ({
            rule: 'ServerlessThrottling',
            scope: `db/container-${Math.floor(i / 168)}`,
            intervalStart: Date.UTC(2026, 11, 1) + (i % 168) * 3_600_000,
            description: 'Some responses were throttled in this hour.',
        }),
    );

    showCoverage(undefined, { observations });

    const summary = screen.getByText('Telemetry observations (3360)');

    expect(summary).toHaveAccessibleName('Telemetry observations (3360)');
    expect(screen.queryByText(/Some responses were throttled/)).not.toBeInTheDocument();
});

it('mounts observations in report order on expansion and removes them on collapse without moving focus', async () => {
    const user = userEvent.setup();

    showCoverage(undefined, {
        observations: [
            { rule: 'ThrottlingByOperation', intervalStart: 0, description: '500 observed responses' },
            { rule: 'ThrottlingByOperation', intervalStart: 3_600_000, description: '1 observed response' },
        ],
    });

    const summary = screen.getByText('Telemetry observations (2)');

    await user.tab();
    expect(summary).toHaveFocus();
    await user.click(summary);

    const rows = await screen.findAllByRole('listitem');

    expect(rows.map((row) => row.textContent)).toEqual(['500 observed responses', '1 observed response']);
    expect(summary).toHaveFocus();
    await user.click(summary);
    await waitFor(() => expect(rows[0]).not.toBeInTheDocument());
    expect(summary).toHaveFocus();
});

it('shows measured zero usage without a retirement recommendation when 30 days are not verified', async () => {
    const result = analyzeDerivedAdvisories(
        {
            weeklyRuPercents: [],
            hasManualThroughput: true,
            manualThroughput: [],
            partitions: [],
            storage: [],
            indexing: [],
            idleContainers: [
                {
                    databaseId: 'db',
                    containerId: 'new-orders',
                    throughputMode: 'dedicated',
                    provisionedRu: 1000,
                    resourceAgeDays: 2,
                    peakRuPerBucket: 0,
                },
            ],
        },
        DEFAULT_ADVISORY_THRESHOLDS,
    );
    showCoverage(undefined, result);

    await userEvent.setup().click(screen.getByText('Telemetry observations (1)'));
    expect(await screen.findByText(/no RU consumption was measured/i)).toBeVisible();
    expect(screen.getByText(/30 consecutive days/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /provisioned offer looks idle/i })).not.toBeInTheDocument();
    expect(screen.getByText('No advisories from your telemetry right now.')).toBeVisible();
});

it('describes cross-partition query shapes without claiming every execution fans out', async () => {
    const name = 'Cross-partition queries';
    const description = 'Some query shapes touch multiple partitions on average, which can increase RU use.';

    showCoverage(undefined, {
        advisories: [
            {
                id: 'CrossPartitionQuery/db/items',
                rule: 'CrossPartitionQuery',
                scope: 'db/items',
                severity: 'Low',
                title: 'Cross-partition query fan-out in items',
                rationale: 'Some query executions matched shapes averaging at least 1.5 partitions per run.',
                suggestedAction: 'Review the partition key filter.',
                thresholdReference: 'Shape-level thresholds apply.',
            },
        ],
    });

    const card = screen.getByRole('button', { name: /^Cross-partition queries\./ });

    expect(within(card).getByText(name)).toBeVisible();
    expect(within(card).getByText(description)).toBeVisible();
    expect(card).toHaveAccessibleName(/^Cross-partition queries\./);
    expect(card).toHaveAccessibleDescription(`Low ${description}`);
    await userEvent.setup().click(card);

    const dialog = await screen.findByRole('dialog', { name });

    expect(dialog).toHaveAccessibleName(name);
    expect(within(dialog).getByText(description)).toBeVisible();
});

it('shows HTTP 429s by observed hour without creating an operation advisory', async () => {
    const result = analyzeDerivedAdvisories(
        {
            weeklyRuPercents: [],
            hasManualThroughput: false,
            partitions: [],
            storage: [],
            indexing: [],
            accountResponseHours: [{ hourStart: Date.UTC(2026, 0, 1, 10), counts: { 200: 1995, 429: 5 } }],
        },
        DEFAULT_ADVISORY_THRESHOLDS,
    );
    showCoverage(undefined, result);
    const summary = screen.getByText('Telemetry observations (1)');
    expect(summary).toHaveAccessibleName('Telemetry observations (1)');
    await userEvent.setup().click(summary);
    const status = await screen.findByText(/5 of 2000 attempts returned HTTP 429 \(0\.25%\)/);
    expect(status).toBeVisible();
    expect(status).toHaveTextContent('Operation attribution is unavailable for this hour.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /throttling by operation/i })).not.toBeInTheDocument();
});

it('announces when observations arrive, change or disappear without repeating hidden or unchanged results', () => {
    const announce = vi.fn();
    const announcer = { announce };
    const view = (count: number, active = true, capacityOnly = false) => (
        <FluentProvider theme={webLightTheme}>
            <AnnounceProvider value={announcer}>
                <DashboardActionsProvider value={{ openUrl: vi.fn(), showOutput: vi.fn(), reportEvent: vi.fn() }}>
                    <DerivedAdvisories
                        active={active}
                        result={{
                            available: true,
                            generatedAt: 0,
                            advisories: [],
                            capacityThrottling: capacityOnly
                                ? [
                                      {
                                          scope: 'db/items',
                                          throttledRequests: 1,
                                          totalRequests: 10,
                                          throttleRatePercent: 10,
                                      },
                                  ]
                                : [],
                            observations:
                                count > 0 && !capacityOnly
                                    ? [
                                          {
                                              rule: 'NonThrottlingErrors',
                                              description: `${count} observed HTTP 404 responses.`,
                                          },
                                      ]
                                    : [],
                        }}
                        loading={false}
                        dismissedIds={new Set()}
                        onDismiss={vi.fn()}
                    />
                </DashboardActionsProvider>
            </AnnounceProvider>
        </FluentProvider>
    );
    const { rerender } = render(view(0));
    expect(announce).not.toHaveBeenCalled();
    rerender(view(5));
    expect(announce).toHaveBeenCalledExactlyOnceWith('Telemetry observations (1)', { polite: true });
    expect(screen.getByText('Telemetry observations (1)')).toHaveAccessibleName('Telemetry observations (1)');
    announce.mockClear();
    rerender(view(5));
    expect(announce).not.toHaveBeenCalled();
    rerender(view(10));
    expect(announce).toHaveBeenCalledExactlyOnceWith('Telemetry observations (1)', { polite: true });
    announce.mockClear();
    rerender(view(15, false));
    expect(announce).not.toHaveBeenCalled();
    rerender(view(15));
    expect(announce).not.toHaveBeenCalled();
    rerender(view(0));
    expect(announce).toHaveBeenCalledExactlyOnceWith('Telemetry observations (0)', { polite: true });
    announce.mockClear();
    rerender(view(0, true, true));
    expect(announce).toHaveBeenCalledExactlyOnceWith('Observed throttling by resource (1)', { polite: true });
    expect(screen.getByText('Observed throttling by resource (1)')).toHaveAccessibleName(
        'Observed throttling by resource (1)',
    );
});

it('shows resource-level throttling details without a capacity recommendation', async () => {
    const user = userEvent.setup();
    showCoverage(undefined, {
        capacityThrottling: [
            {
                scope: 'db/items',
                throttledRequests: 500,
                totalRequests: 10_000,
                throttleRatePercent: 5,
                explanation: 'Partition evidence is incomplete.',
            },
        ],
    });
    const summary = screen.getByText('Observed throttling by resource (1)');
    expect(summary).toHaveAccessibleName('Observed throttling by resource (1)');
    expect(screen.queryByText(/500 of 10,000 requests/)).not.toBeInTheDocument();
    await user.click(summary);
    expect(await screen.findByText(/db\/items: 500 of 10,000 requests returned HTTP 429/)).toHaveTextContent(
        'Partition evidence is incomplete.',
    );
    expect(screen.queryByRole('button', { name: /sustained throttling/i })).not.toBeInTheDocument();
});

describe('log coverage guidance', () => {
    it.each([
        {
            name: 'a missing table',
            kind: 'missingTable',
            reason: 'logAnalyticsDisabled',
            label: 'Required table unavailable',
        },
        { name: 'a temporary failure', kind: 'transient', reason: 'noData', label: 'Temporary service failure' },
        { name: 'a query failure', kind: 'queryError', reason: 'noData', label: 'Query error' },
    ] as const)('prioritizes sign-in guidance when authentication is mixed with $name', ({ kind, reason, label }) => {
        const failures: NonNullable<DerivedAdvisoriesResult['logSource']>['failures'] = [
            { operation: 'probeDataPlane5M', kind, reason },
            { operation: 'probeDataPlane', kind: 'authentication', reason: 'rbac' },
        ];
        const { rerenderCoverage } = showCoverage({
            available: false,
            reason: 'rbac',
            failures,
        });
        const notice = expandNotice('Partial coverage');
        expect(within(notice).getByText(/Sign-in required\. Check your Azure sign-in/)).toBeVisible();
        expect(within(notice).getByText(`DataPlaneRequests5M availability: ${label}`)).toBeVisible();
        expect(within(notice).getByText('DataPlaneRequests availability: Sign-in required')).toBeVisible();
        expect(
            within(notice).queryByRole('button', { name: 'Learn about Log Analytics access' }),
        ).not.toBeInTheDocument();
        rerenderCoverage({ available: false, reason: 'rbac', failures: [...failures].reverse() });
        expect(within(notice).getByText(/Sign-in required\. Check your Azure sign-in/)).toBeVisible();
        expect(
            within(notice).queryByRole('button', { name: 'Learn about Log Analytics access' }),
        ).not.toBeInTheDocument();
    });

    it.each(['accessDenied', 'partialFailure'] as const)(
        'retains permission guidance for authentication mixed with an independent %s requiring authorization',
        (kind) => {
            const failures: NonNullable<DerivedAdvisoriesResult['logSource']>['failures'] = [
                { operation: 'probeDataPlane', kind: 'authentication', reason: 'rbac' },
                { operation: 'crossPartitionRu', kind, reason: 'rbac' },
            ];
            const { rerenderCoverage } = showCoverage({ available: false, reason: 'rbac', failures });
            const notice = expandNotice('Partial coverage');
            const guidance = within(notice).getByRole('button', { name: 'Learn about Log Analytics access' });
            expect(guidance).toHaveTextContent('Learn about Log Analytics access');
            expect(guidance).toHaveAccessibleName('Learn about Log Analytics access');
            expect(within(notice).getByText('DataPlaneRequests availability: Sign-in required')).toBeVisible();
            expect(within(notice).queryByText(/Sign-in required\. Check your Azure sign-in/)).not.toBeInTheDocument();
            rerenderCoverage({ available: false, reason: 'rbac', failures: [...failures].reverse() });
            expect(within(notice).getByRole('button', { name: 'Learn about Log Analytics access' })).toBeVisible();
        },
    );

    it('reconciles partial failures with distinct reasons independently on refresh', () => {
        const errors = vi.spyOn(console, 'error');
        const failures: NonNullable<DerivedAdvisoriesResult['logSource']>['failures'] = [
            { operation: 'crossPartitionRu', kind: 'partialFailure', reason: 'noData' },
            { operation: 'crossPartitionRu', kind: 'partialFailure', reason: 'rbac' },
        ];
        try {
            const { rerenderCoverage } = showCoverage({ available: false, reason: 'rbac', failures });
            const notice = expandNotice('Partial coverage');
            const [missing, denied] = within(notice).getAllByRole('listitem');
            rerenderCoverage({ available: false, reason: 'rbac', failures: [failures[1], failures[0]] });
            const reordered = within(notice).getAllByRole('listitem');
            expect(reordered).toHaveLength(2);
            expect(reordered[0]).toBe(denied);
            expect(reordered[1]).toBe(missing);
            rerenderCoverage({ available: false, reason: 'noData', failures: [failures[0]] });
            const remaining = within(notice).getAllByRole('listitem');
            expect(remaining).toHaveLength(1);
            expect(remaining[0]).toBe(missing);
            expect(
                errors.mock.calls.flat().filter((arg) => typeof arg === 'string' && arg.includes('same key')),
            ).toEqual([]);
        } finally {
            errors.mockRestore();
        }
    });

    it('explains expired log authentication without suggesting that a role grant will fix it', () => {
        showCoverage({
            available: false,
            reason: 'rbac',
            failures: [{ operation: 'probeDataPlane5M', kind: 'authentication', reason: 'rbac' }],
        });
        const notice = expandNotice('Partial coverage');
        expect(within(notice).getByText(/Sign-in required\. Check your Azure sign-in/)).toBeVisible();
        expect(within(notice).getByText('DataPlaneRequests5M availability: Sign-in required')).toBeVisible();
        expect(within(notice).queryByText(/Some log-based checks were denied access/)).not.toBeInTheDocument();
        expect(
            within(notice).queryByRole('button', { name: 'Learn about Log Analytics access' }),
        ).not.toBeInTheDocument();
    });

    it('names the failed check and explains resource/workspace access instead of assuming one missing role', () => {
        const { openUrl } = showCoverage({
            available: false,
            reason: 'rbac',
            failures: [{ operation: 'probeDataPlane', kind: 'accessDenied', reason: 'rbac' }],
        });

        const notice = screen.getByRole('group', { name: 'Partial coverage' });
        expect(notice).toHaveClass(messageBarClassNames.root);
        expect(notice).not.toHaveAttribute('tabindex');
        expect(notice.querySelector(`.${messageBarClassNames.icon}`)).toHaveAttribute('aria-hidden', 'true');
        const toggle = within(notice).getByRole('button', { name: 'Partial coverage' });
        expect(toggle).toHaveTextContent('Partial coverage');
        expect(toggle).toHaveAccessibleName('Partial coverage');
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(within(notice).queryByRole('list')).not.toBeInTheDocument();
        expandNotice('Partial coverage');
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText('DataPlaneRequests availability: Access denied')).toBeDefined();
        expect(
            screen.getByText(
                'Some log-based checks were denied access. ' +
                    'Check the signed-in identity, resource log permissions, and the workspace access-control mode and table permissions. ' +
                    'Enabling diagnostic settings does not grant query access.',
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText(/missing Log Analytics Reader/)).toBeNull();
        const guidance = screen.getByRole('button', { name: 'Learn about Log Analytics access' });
        expect(guidance.textContent).toBe('Learn about Log Analytics access');
        fireEvent.click(guidance);
        expect(openUrl).toHaveBeenCalledWith('https://learn.microsoft.com/azure/azure-monitor/logs/manage-access');
    });

    it('explains required categories and legacy mode without claiming logging is disabled', () => {
        showCoverage({
            available: false,
            reason: 'logAnalyticsDisabled',
            failures: [{ operation: 'probeQueryRuntime', kind: 'missingTable', reason: 'logAnalyticsDisabled' }],
        });
        expandNotice('Partial coverage');
        expect(
            screen.getByText(
                'Some required CDB log tables could not be queried. ' +
                    'Check that DataPlaneRequests5M or DataPlaneRequests, and QueryRuntimeStatistics, are exported to Log Analytics ' +
                    'in resource-specific mode, not only AzureDiagnostics. Query RU evidence requires raw DataPlaneRequests. ' +
                    'Missing tables can also reflect access restrictions or delayed ingestion.',
            ),
        ).toBeInTheDocument();
        expect(screen.getByText('QueryRuntimeStatistics availability: Required table unavailable')).toBeDefined();
        expect(screen.queryByText(/diagnostic settings aren't exporting/)).toBeNull();
    });

    it('distinguishes query errors from an empty time window and points to Output', () => {
        showCoverage({
            available: false,
            reason: 'noData',
            failures: [{ operation: 'crossPartition', kind: 'queryError', reason: 'noData' }],
        });
        expandNotice('Partial coverage');
        expect(screen.getByText('Query fan-out: Query error')).toBeDefined();
        expect(
            screen.getByText(
                'Some log-based queries failed or returned incomplete results. ' +
                    'Available checks still contribute recommendations; this does not mean Log Analytics is disabled.',
            ),
        ).toBeInTheDocument();
        expect(screen.getByText(/extension Output channel/)).toBeDefined();
        expect(screen.queryByText(/no log telemetry in the window/)).toBeNull();
    });

    it('does not warn for successful empty queries', () => {
        showCoverage({ available: true });
        expect(screen.queryByText('Partial coverage')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Show Output' })).not.toBeInTheDocument();
    });

    it('names optional enrichment failures without hiding configuration findings', () => {
        showCoverage(
            {
                available: false,
                reason: 'noData',
                failures: [
                    { operation: 'probeDataPlane5M', kind: 'queryError', reason: 'noData' },
                    { operation: 'crossPartitionRu', kind: 'partialFailure', reason: 'noData' },
                    { operation: 'consistencyReadRu', kind: 'unknown', reason: 'noData' },
                ],
            },
            {
                advisories: [
                    {
                        id: 'ExpensiveConsistency',
                        rule: 'ExpensiveConsistency',
                        severity: 'Medium',
                        title: 'Review consistency',
                        rationale: 'Strong in two regions.',
                        suggestedAction: 'Validate application requirements.',
                        thresholdReference: 'Configuration policy.',
                    },
                ],
            },
        );
        const notice = screen.getByRole('group', { name: 'Partial coverage' });
        expect(notice).toHaveTextContent('DataPlaneRequests5M availability: Query error');
        expect(notice).toHaveTextContent('Query RU evidence: Incomplete query result');
        expect(notice).toHaveTextContent('Consistency read RU evidence: Unknown query failure');
        const review = screen.getByRole('button', { name: /^Expensive consistency\./ });
        expect(review).toHaveTextContent('Expensive consistency');
        expect(review).toHaveAccessibleName(/^Expensive consistency\./);
    });

    it.each(['rbac', 'logAnalyticsDisabled', 'noData'] as const)(
        'opens Output from the %s coverage notice',
        async (reason) => {
            const user = userEvent.setup();
            const { showOutput, openUrl } = showCoverage({ available: false, reason });
            const button = screen.getByRole('button', { name: 'Show Output' });
            expect(button).toHaveTextContent('Show Output');
            expect(button).toHaveAccessibleName('Show Output');
            await user.click(button);
            expect(showOutput).toHaveBeenCalledTimes(1);
            expect(openUrl).not.toHaveBeenCalled();
        },
    );

    it('opens Output using the keyboard', async () => {
        const user = userEvent.setup();
        const { showOutput } = showCoverage({ available: false, reason: 'rbac' });
        const button = screen.getByRole('button', { name: 'Show Output' });
        await user.tab();
        const coverage = screen.getByLabelText('Partial coverage', { selector: '[tabindex="0"]' });
        expect(coverage).toHaveFocus();
        expect(coverage).toHaveTextContent('Partial coverage');
        expect(coverage).toHaveAccessibleName('Partial coverage');
        expect(coverage).toHaveAccessibleDescription('Some analyzers could not run, so coverage is partial.');
        await user.tab();
        const toggle = screen.getByRole('button', { name: 'Partial coverage' });
        expect(toggle).toHaveFocus();
        await user.keyboard('{Enter}');
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await user.tab();
        expect(button).toHaveFocus();
        await user.keyboard('{Enter}');
        expect(showOutput).toHaveBeenCalledTimes(1);
    });
});

describe('metric coverage and actionable findings', () => {
    it('does not blame only the cloud for unsupported account APIs', async () => {
        const user = userEvent.setup();
        showCoverage(
            { available: true },
            { costSource: { available: false, failures: [{ operation: 'backup', kind: 'unsupported' }] } },
        );
        const toggle = screen.getByRole('button', { name: 'Some cost estimates are unavailable' });
        expect(toggle).toHaveTextContent('Some cost estimates are unavailable');
        expect(toggle).toHaveAccessibleName('Some cost estimates are unavailable');
        toggle.focus();
        await user.keyboard('{Enter}');
        expect(
            screen.getByText(
                'Continuous backup: Cost estimates are not supported for this account API or Azure cloud.',
            ),
        ).toBeVisible();
    });

    it('reconciles multiple cost failures for one operation independently on refresh', () => {
        const errors = vi.spyOn(console, 'error');
        const view = (failures: NonNullable<DerivedAdvisoriesResult['costSource']>['failures']) => (
            <FluentProvider theme={webLightTheme}>
                <DashboardActionsProvider value={{ openUrl: vi.fn(), showOutput: vi.fn(), reportEvent: vi.fn() }}>
                    <DerivedAdvisories
                        result={{
                            available: true,
                            generatedAt: 0,
                            advisories: [],
                            costSource: { available: false, failures },
                        }}
                        loading={false}
                        dismissedIds={new Set()}
                        onDismiss={vi.fn()}
                    />
                </DashboardActionsProvider>
            </FluentProvider>
        );
        try {
            const { rerender } = render(
                view([
                    { operation: 'throughput', kind: 'noData' },
                    { operation: 'throughput', kind: 'accessDenied' },
                ]),
            );
            const notice = screen.getByRole('group', { name: 'Some cost estimates are unavailable' });
            fireEvent.click(within(notice).getByRole('button', { name: 'Some cost estimates are unavailable' }));
            expect(within(notice).getAllByRole('listitem')).toHaveLength(2);
            rerender(view([{ operation: 'throughput', kind: 'accessDenied' }]));
            expect(within(notice).getAllByRole('listitem')).toHaveLength(1);
            expect(notice).toHaveTextContent('Cost evidence access was denied.');
            expect(notice).not.toHaveTextContent('Missing data is not zero cost.');
            rerender(
                view([
                    { operation: 'throughput', kind: 'accessDenied' },
                    { operation: 'throughput', kind: 'noData' },
                ]),
            );
            expect(
                within(notice)
                    .getAllByRole('listitem')
                    .map((item) => item.textContent),
            ).toEqual([
                expect.stringContaining('Cost evidence access was denied.'),
                expect.stringContaining('Missing data is not zero cost.'),
            ]);
            expect(
                errors.mock.calls.flat().filter((arg) => typeof arg === 'string' && arg.includes('same key')),
            ).toEqual([]);
        } finally {
            errors.mockRestore();
        }
    });

    it('announces changed cost guidance on refresh without repeating unchanged or hidden guidance', () => {
        const announce = vi.fn();
        const announcer = { announce };
        const view = (kind: 'noData' | 'accessDenied', active = true) => (
            <FluentProvider theme={webLightTheme}>
                <AnnounceProvider value={announcer}>
                    <DashboardActionsProvider value={{ openUrl: vi.fn(), showOutput: vi.fn(), reportEvent: vi.fn() }}>
                        <DerivedAdvisories
                            active={active}
                            result={{
                                available: true,
                                generatedAt: 0,
                                advisories: [],
                                costSource: { available: false, failures: [{ operation: 'throughput', kind }] },
                            }}
                            loading={false}
                            dismissedIds={new Set()}
                            onDismiss={vi.fn()}
                        />
                    </DashboardActionsProvider>
                </AnnounceProvider>
            </FluentProvider>
        );
        const { rerender } = render(view('noData', false));
        expect(screen.queryByRole('button', { name: 'Some cost estimates are unavailable' })).not.toBeInTheDocument();
        expect(announce).not.toHaveBeenCalled();
        rerender(view('noData'));
        expect(screen.getByRole('button', { name: 'Some cost estimates are unavailable' })).toBeVisible();
        expect(announce).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Missing data is not zero cost.'),
            expect.objectContaining({ polite: true }),
        );
        announce.mockClear();
        rerender(view('accessDenied'));
        expect(announce).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining('Cost evidence access was denied.'),
            expect.objectContaining({ polite: true }),
        );
        announce.mockClear();
        rerender(view('accessDenied'));
        rerender(view('noData', false));
        expect(announce).not.toHaveBeenCalled();
    });

    it('keeps cost coverage collapsed and separate without hiding recommendations or losing keyboard access', async () => {
        const user = userEvent.setup();
        showCoverage(
            { available: true },
            {
                metricSource: { available: true, failures: [] },
                costSource: {
                    available: false,
                    failures: [
                        { operation: 'throughput', kind: 'accessDenied' },
                        { operation: 'backup', kind: 'rateLimited' },
                    ],
                },
                advisories: [
                    {
                        id: 'idle',
                        rule: 'IdleContainer',
                        severity: 'Low',
                        title: 'Idle',
                        rationale: 'Capacity observation.',
                        suggestedAction: 'Review.',
                        thresholdReference: 'Policy.',
                    },
                ],
            },
        );
        const notice = screen.getByRole('group', { name: 'Some cost estimates are unavailable' });
        const toggle = within(notice).getByRole('button', { name: 'Some cost estimates are unavailable' });
        expect(toggle).toHaveTextContent('Some cost estimates are unavailable');
        expect(toggle).toHaveAccessibleName('Some cost estimates are unavailable');
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(within(notice).queryByRole('list')).not.toBeInTheDocument();
        toggle.focus();
        await user.keyboard('{Enter}');
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(within(notice).getByRole('list')).toBeVisible();
        expect(notice).toHaveTextContent(
            'Capacity and configuration recommendations remain valid without monetary estimates.',
        );
        expect(notice).toHaveTextContent('Cost Management Reader may be required');
        expect(notice).toHaveTextContent('Continuous backup: The service rate-limited the cost query.');
        expect(notice.querySelector(`.${messageBarClassNames.icon}`)).toHaveAttribute('aria-hidden', 'true');
        expect(screen.queryByText('Incomplete workload analysis')).not.toBeInTheDocument();
        expect(screen.queryByText('Partial coverage')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Idle provisioned offers\./ })).toHaveTextContent(
            'Idle provisioned offers',
        );
    });

    it.each(['account', 'subscription_fallback'] as const)(
        'exposes CODA rate scope %s in keyboard-accessible resource details',
        async (scope) => {
            const user = userEvent.setup();
            showCoverage(
                { available: true },
                {
                    advisories: [
                        {
                            id: 'idle',
                            rule: 'IdleContainer',
                            severity: 'Low',
                            title: 'Idle',
                            scope: 'db/items',
                            rationale: 'Shared observation.',
                            suggestedAction: 'Review.',
                            thresholdReference: 'Policy.',
                            costEstimate: {
                                basis: 'customerAmortizedBill',
                                currency: 'EUR',
                                monthlyAmount: 58.4,
                                recoverableRu: 1000,
                                billedUnitsPerHour: 10,
                                rate: {
                                    source: 'customerAmortizedBill',
                                    scope,
                                    currency: 'EUR',
                                    cost: 8,
                                    usage100RuHours: 1000,
                                    meters: ['100 RU/s'],
                                    observationStart: '2026-10-12T00:00:00.000Z',
                                    observationEnd: '2026-11-11T00:00:00.000Z',
                                    perRuMonth: 0.0584,
                                },
                            },
                        },
                    ],
                },
            );
            const trigger = screen.getByRole('button', { name: /^Idle provisioned offers\./ });
            trigger.focus();
            await user.keyboard('{Enter}');
            const dialog = screen.getByRole('dialog', { name: 'Idle provisioned offers' });
            const resource = within(dialog).getByRole('button', { name: 'db/items' });
            expect(resource).toHaveTextContent('db/items');
            expect(resource).toHaveAccessibleName('db/items');
            resource.focus();
            await user.keyboard('{Enter}');
            const detail = within(dialog).getByRole('region', { name: 'db/items' });
            expect(detail).toHaveTextContent('Estimated capacity savings: 58.40 EUR per month');
            expect(detail).toHaveTextContent(
                'Model: 1,000.00 recoverable RU/s maps to 10.00 billed 100-RU/s units per hour for this account. The meter rate is 0.008 EUR per billed unit-hour.',
            );
            expect(detail).toHaveTextContent(
                scope === 'account' ? 'Rate scope: account.' : 'Rate scope: subscription fallback',
            );
            expect(detail).toHaveTextContent('not a guaranteed bill reduction');
            expect(detail).toHaveTextContent('Estimates can overlap and must not be added together.');
            expect(detail).toHaveTextContent('Throughput meter: 100 RU/s');
            expect(detail).toHaveTextContent('2026-10-12T00:00:00.000Z');
            await user.keyboard('{Escape}');
            expect(trigger).toHaveFocus();
        },
    );

    it('labels backup as a separate retail scenario and does not render a tiny positive estimate as zero', async () => {
        const user = userEvent.setup();
        showCoverage(
            { available: true },
            {
                observations: [
                    {
                        rule: 'PaidContinuousBackup',
                        description: 'Review continuous backup retention.',
                        backupStorageEstimate: {
                            basis: 'azureRetailPrice',
                            currency: 'USD',
                            monthlyAmount: 0.001,
                            storageBytes: 1_000_000,
                            snapshotAt: '2026-11-11T12:00:00Z',
                            referenceRegion: 'East US',
                            logicalContainers: 1,
                            prices: [
                                {
                                    region: 'eastus',
                                    perGbMonth: 0.2,
                                    meterId: 'meter',
                                    effectiveStart: '2026-01-01T00:00:00Z',
                                },
                            ],
                        },
                    },
                ],
            },
        );
        await user.click(screen.getByText('Telemetry observations (1)'));
        const detail = (await screen.findByText('Review continuous backup retention.')).closest('li');
        expect(detail).toBeVisible();
        expect(detail).toHaveTextContent('Estimated backup storage at retail prices: Less than 0.01 USD per month');
        expect(detail).toHaveTextContent('not customer-bill savings');
        expect(detail).toHaveTextContent('Discounts, restore charges and future storage changes are excluded.');
        expect(detail).toHaveTextContent('0.001 decimal GB');
        expect(detail).toHaveTextContent(
            'eastus: 0.2 USD per decimal GB-month; meter meter; effective from 2026-01-01T00:00:00Z.',
        );
        expect(detail).not.toHaveTextContent('0.00 USD per month');
    });

    it.each<{ rule: DerivedAdvisoryRule; name: string }>([
        { rule: 'PaidContinuousBackup', name: 'Paid continuous backup' },
        { rule: 'NonThrottlingErrors', name: 'Non-throttling errors' },
        { rule: 'ThrottlingByOperation', name: 'Throttling by operation' },
        { rule: 'PerRegionAutoscaleCandidate', name: 'Per-region autoscale review' },
        { rule: 'ReservedCapacityCandidate', name: 'Reserved-capacity review' },
    ])('renders an accessible account-wide $rule review and opens its details by keyboard', async ({ rule, name }) => {
        const user = userEvent.setup();
        showCoverage(
            { available: true },
            {
                advisories: [
                    {
                        id: rule,
                        rule,
                        severity: 'Low',
                        title: name,
                        rationale: 'Account observation.',
                        suggestedAction: 'Review requirements.',
                        thresholdReference: 'Internal policy.',
                    },
                ],
            },
        );
        const button = screen.getByRole('button', { name: new RegExp(`^${name}\\.`) });
        expect(button).toHaveTextContent(name);
        expect(button).toHaveAccessibleName(new RegExp(`^${name}\\.`));
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        button.focus();
        await user.keyboard('{Enter}');
        const dialog = screen.getByRole('dialog', { name });
        expect(dialog).toHaveTextContent('Account observation.');
        expect(dialog).toHaveTextContent('Review requirements.');
    });

    it.each([false, true])('keeps notices in normal page flow with findings=%s', (withFindings) => {
        showCoverage(
            { available: true },
            {
                metricSource: { available: false, failures: [{ rule: 'IndexingCostRisk', reason: 'noData' }] },
                advisories: withFindings
                    ? [
                          {
                              id: 'idle',
                              rule: 'IdleContainer',
                              severity: 'Low',
                              title: 'Idle container',
                              rationale: 'Almost no traffic was observed.',
                              suggestedAction: 'Remove unused provisioned capacity.',
                              thresholdReference: 'Peak consumption at most 50 RU.',
                              scope: 'db/a',
                          },
                      ]
                    : [],
            },
        );
        const section = screen.getByLabelText('Recommendations');
        expect(getComputedStyle(section).overflow).not.toBe('hidden');
        const content = withFindings
            ? within(section).getByRole('button', { name: /^Idle provisioned offers\./ })
            : within(section).getByText('No advisories from the checks that completed.');
        expect(content).toBeVisible();
        const notice = screen.getByRole('group', { name: 'Incomplete workload analysis' });
        const toggle = within(notice).getByRole('button', { name: 'Incomplete workload analysis' });
        expect(toggle).toHaveTextContent('Incomplete workload analysis');
        expect(toggle).toHaveAccessibleName('Incomplete workload analysis');
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(within(notice).queryByRole('list')).not.toBeInTheDocument();
        expandNotice('Incomplete workload analysis');
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        let element: HTMLElement | null = within(section).getByRole('button', { name: 'Show Output' });
        while (element && section.contains(element)) {
            const style = getComputedStyle(element);
            expect(['auto', 'scroll']).not.toContain(style.overflowY || style.overflow);
            element = element.parentElement;
        }
        expect(within(section).getByText('Indexing cost risk: Metric data unavailable or incomplete')).toBeVisible();
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(within(notice).queryByRole('list')).not.toBeInTheDocument();
        expect(content).toBeVisible();
    });

    it.each(['noData', 'unsupported'] as const)(
        'uses an informational background for %s without read errors',
        (reason) => {
            showCoverage(
                { available: true },
                { metricSource: { available: false, failures: [{ rule: 'IdleContainer', reason }] } },
            );
            const notice = screen.getByRole('group', { name: 'Incomplete workload analysis' });
            expect(noticeIntent('Incomplete workload analysis')).toBe('info');
            expect(notice.querySelector(`.${messageBarClassNames.icon}`)).toHaveAttribute('aria-hidden', 'true');
            expect(within(notice).getByRole('button', { name: 'Show Output' })).toHaveAccessibleName('Show Output');
        },
    );

    it.each(['metrics', 'inventory', 'account', 'activityLog'] as const)(
        'retains a warning background for a %s request error classified as noData',
        (source) => {
            showCoverage(
                { available: true },
                {
                    metricSource: { available: false, failures: [{ rule: 'IdleContainer', reason: 'noData' }] },
                    diagnostics: [{ source, kind: 'transient', reason: 'noData' }],
                },
            );
            expect(noticeIntent('Incomplete workload analysis')).toBe('warning');
        },
    );

    it.each(['accessDenied', 'authentication'] as const)('retains a warning background for %s', (kind) => {
        showCoverage(
            { available: true },
            {
                metricSource: { available: false, failures: [{ rule: 'IdleContainer', reason: 'rbac' }] },
                diagnostics: [{ source: 'metrics', kind, reason: 'rbac' }],
            },
        );
        expect(noticeIntent('Incomplete workload analysis')).toBe('warning');
    });

    it('retains a warning when empty data and denied checks are mixed', () => {
        showCoverage(
            { available: true },
            {
                metricSource: {
                    available: false,
                    failures: [
                        { rule: 'IdleContainer', reason: 'noData' },
                        { rule: 'HotPartitionRisk', reason: 'rbac' },
                    ],
                },
            },
        );
        expect(noticeIntent('Incomplete workload analysis')).toBe('warning');
    });

    it('keeps empty metric data informational independently of Log Analytics failures', () => {
        showCoverage(
            { available: false, reason: 'rbac' },
            {
                metricSource: { available: false, failures: [{ rule: 'IdleContainer', reason: 'noData' }] },
                diagnostics: [{ source: 'logs', kind: 'accessDenied', reason: 'rbac' }],
            },
        );
        expect(noticeIntent('Incomplete workload analysis')).toBe('info');
        expect(noticeIntent('Partial coverage')).toBe('warning');
    });

    it('opens Output for incomplete metric analysis even when no request diagnostic was returned', async () => {
        const user = userEvent.setup();
        const { showOutput } = showCoverage(
            { available: true },
            {
                metricSource: {
                    available: false,
                    failures: [
                        { rule: 'SustainedThrottlingInRegion', reason: 'noData' },
                        { rule: 'HotPartitionRisk', reason: 'noData' },
                    ],
                },
            },
        );
        const notice = expandNotice('Incomplete workload analysis');
        expect(
            within(notice).getByText('Sustained throttling: Metric data unavailable or incomplete'),
        ).toBeInTheDocument();
        expect(within(notice).getByText('Hot partitions: Metric data unavailable or incomplete')).toBeInTheDocument();
        const button = within(notice).getByRole('button', { name: 'Show Output' });
        expect(button).toHaveTextContent('Show Output');
        expect(button).toHaveAccessibleName('Show Output');
        button.focus();
        await user.keyboard('{Enter}');
        expect(showOutput).toHaveBeenCalledOnce();
        expect(screen.queryByText(/Access denied/)).not.toBeInTheDocument();
    });

    it('announces incomplete metric checks without claiming a clean result or blaming Log Analytics', () => {
        showCoverage(
            { available: true },
            {
                metricSource: {
                    available: false,
                    failures: [
                        { rule: 'IdleContainer', scope: 'db/a', reason: 'rbac' },
                        { rule: 'IdleContainer', scope: 'db/b', reason: 'rbac' },
                    ],
                },
            },
        );
        const notice = screen.getByRole('group', { name: 'Incomplete workload analysis' });
        expect(notice).toHaveClass(messageBarClassNames.root);
        expect(notice).not.toHaveAttribute('tabindex');
        expect(notice.querySelector(`.${messageBarClassNames.icon}`)).toHaveAttribute('aria-hidden', 'true');
        expandNotice('Incomplete workload analysis');
        expect(within(notice).getByText('Incomplete workload analysis')).toBeInTheDocument();
        expect(
            screen.getByText(
                'Some workload checks could not run. Missing or failed metric queries are not treated as zero usage. ' +
                    'Configuration checks and successful analyses still contribute recommendations.',
            ),
        ).toBeInTheDocument();
        expect(screen.getAllByText(/Idle provisioned offers: Access denied/)).toHaveLength(1);
        expect(screen.getByText('No advisories from the checks that completed.')).toBeInTheDocument();
        expect(screen.queryByText('No advisories from your telemetry right now.')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Learn/ })).not.toBeInTheDocument();
        expect(screen.getByLabelText('Partial coverage', { selector: '[tabindex="0"]' })).toHaveAccessibleName(
            'Partial coverage',
        );
    });

    describe('advisory resource details', () => {
        const common = {
            rule: 'IdleContainer',
            severity: 'Low',
            title: 'Idle container',
            rationale: 'Almost no traffic was observed.',
            suggestedAction: 'Remove unused provisioned capacity.',
            thresholdReference: 'Peak consumption at most 50 RU.',
        } as const;

        it.each([
            { scopes: ['shared-db'], label: '1 resource affected' },
            { scopes: ['db/items'], label: '1 resource affected' },
            { scopes: ['shared-db', 'db/items'], label: 'Some resources affected' },
            { scopes: ['shared-db', 'shared-db'], label: '1 resource affected' },
            { scopes: [undefined], label: 'Account-wide' },
        ])('uses resource-aware visible and accessible summaries for $scopes', ({ scopes, label }) => {
            showCoverage(undefined, {
                advisories: scopes.map((scope, index) => ({ ...common, id: `idle-${index}`, scope })),
            });
            const trigger = screen.getByRole('button', { name: /^Idle provisioned offers/ });
            expect(trigger).toHaveTextContent('Idle provisioned offers');
            expect(within(trigger).getByText(label)).toBeVisible();
            expect(trigger).toHaveAccessibleName(`Idle provisioned offers. ${label}. Show affected resources.`);
            expect(trigger).not.toHaveTextContent(/containers? affected/);
        });

        function showDismissibleGroup() {
            function Harness() {
                const [dismissedIds, setDismissedIds] = useState<ReadonlySet<string>>(new Set());
                return (
                    <DerivedAdvisories
                        result={{
                            available: true,
                            generatedAt: 0,
                            advisories: ['a', 'b', 'c'].map((key) => ({
                                ...common,
                                id: `idle-${key}`,
                                scope: `db/${key}`,
                            })),
                        }}
                        loading={false}
                        dismissedIds={dismissedIds}
                        onDismiss={(id) => setDismissedIds((previous) => new Set([...previous, id]))}
                    />
                );
            }
            render(
                <FluentProvider theme={webLightTheme}>
                    <DashboardActionsProvider value={{ openUrl: vi.fn(), showOutput: vi.fn(), reportEvent: vi.fn() }}>
                        <Harness />
                    </DashboardActionsProvider>
                </FluentProvider>,
            );
        }

        it.each([
            ['a', 'b', '{Enter}'],
            ['b', 'c', ' '],
            ['c', 'b', '{Enter}'],
        ])('keeps focus inside the dialog after dismissing db/%s', async (removed, next, key) => {
            const user = userEvent.setup();
            showDismissibleGroup();
            const trigger = screen.getByRole('button', { name: /^Idle provisioned offers/ });
            await user.click(trigger);
            screen.getByRole('button', { name: `Dismiss advisory for db/${removed}` }).focus();
            await user.keyboard(key);
            const dialog = screen.getByRole('dialog');
            const listStyle = getComputedStyle(within(dialog).getByRole('list'));
            expect(listStyle.overflowY).toBe('auto');
            expect(Number.parseFloat(listStyle.maxHeight)).toBeCloseTo(window.innerHeight * 0.6);
            expect(within(dialog).queryByRole('button', { name: `Dismiss advisory for db/${removed}` })).toBeNull();
            expect(within(dialog).getByRole('button', { name: `Dismiss advisory for db/${next}` })).toHaveFocus();
            expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
            await user.keyboard('{Escape}');
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
            expect(trigger).toHaveFocus();
        });

        it('closes the emptied group and focuses the surviving section after the last dismissal', async () => {
            const user = userEvent.setup();
            showDismissibleGroup();
            await user.click(screen.getByRole('button', { name: /^Idle provisioned offers/ }));
            screen.getByRole('button', { name: 'Dismiss advisory for db/a' }).focus();
            for (const key of ['a', 'b', 'c']) {
                expect(screen.getByRole('button', { name: `Dismiss advisory for db/${key}` })).toHaveFocus();
                await user.keyboard('{Enter}');
            }
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /^Idle provisioned offers/ })).not.toBeInTheDocument();
            expect(screen.getByLabelText('Recommendations')).toHaveFocus();
            expect(screen.getByText('No advisories from your telemetry right now.')).toBeVisible();
        });

        it('does not move focus when a dismissal removes an unfocused button', async () => {
            const user = userEvent.setup();
            showDismissibleGroup();
            await user.click(screen.getByRole('button', { name: /^Idle provisioned offers/ }));
            const close = screen.getByRole('button', { name: 'Close' });
            close.focus();
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss advisory for db/a' }));
            expect(close).toHaveFocus();
            expect(screen.getAllByRole('listitem')).toHaveLength(2);
        });

        it('shows identical guidance once above a plain resource list and keeps individual dismissal', async () => {
            const user = userEvent.setup();
            const { onDismiss } = showCoverage(undefined, {
                advisories: [
                    { ...common, id: 'idle-a', scope: 'db/a' },
                    { ...common, id: 'idle-b', scope: 'db/b' },
                ],
            });
            await user.click(screen.getByRole('button', { name: /^Idle provisioned offers/ }));
            const dialog = within(screen.getByRole('dialog'));
            const list = dialog.getByRole('list', { name: 'Idle provisioned offers' });
            const items = within(list).getAllByRole('listitem');
            expect(items).toHaveLength(2);
            expect(items[0]).toHaveTextContent(/^db\/a$/);
            expect(items[1]).toHaveTextContent(/^db\/b$/);
            for (const text of [common.rationale, common.suggestedAction, common.thresholdReference]) {
                expect(dialog.getAllByText(text)).toHaveLength(1);
                expect(within(list).queryByText(text)).not.toBeInTheDocument();
            }
            expect(list.querySelector(`.${accordionClassNames.root}`)).toBeNull();
            const dismiss = dialog.getByRole('button', { name: 'Dismiss advisory for db/b' });
            expect(dismiss).toHaveAccessibleName('Dismiss advisory for db/b');
            await user.click(dismiss);
            expect(onDismiss).toHaveBeenCalledExactlyOnceWith('idle-b');
        });

        it.each([
            ['Enter', 'Escape'],
            ['Enter', 'Close button'],
            ['Space', 'Escape'],
            ['Space', 'Close button'],
        ] as const)(
            'opens a Fluent card with %s, keeps resource evidence, and restores focus after %s',
            async (openWith, closeWith) => {
                const user = userEvent.setup();
                showCoverage(undefined, {
                    advisories: [
                        { ...common, id: 'idle-a', scope: 'db/a', rationale: 'Peak: 10 RU.' },
                        { ...common, id: 'idle-b', scope: 'db/b', rationale: 'Peak: 20 RU.' },
                    ],
                });
                const trigger = screen.getByRole('button', { name: /^Idle provisioned offers/ });
                expect(trigger).toHaveClass(cardClassNames.root);
                const badge = within(trigger).getByText('Low');
                expect(badge).toHaveClass(badgeClassNames.root);
                expect(badge).not.toHaveAttribute('tabindex');
                expect(badge).not.toHaveAttribute('aria-hidden');
                expect(trigger).toHaveTextContent('Idle provisioned offers');
                expect(trigger).toHaveAccessibleName(/^Idle provisioned offers/);
                const descriptions = trigger
                    .getAttribute('aria-describedby')
                    ?.split(' ')
                    .map((id) => document.getElementById(id));
                expect(descriptions).toHaveLength(2);
                expect(descriptions?.[0]).toBe(badge);
                expect(descriptions?.[1]).toBeVisible();
                expect(trigger).toHaveAccessibleDescription(`Low ${descriptions?.[1]?.textContent}`);
                expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
                expect(within(trigger).queryByRole('button')).not.toBeInTheDocument();
                await user.tab();
                expect(trigger).toHaveFocus();
                await user.keyboard(`[${openWith}>]`);
                expect(screen.queryAllByRole('dialog')).toHaveLength(openWith === 'Enter' ? 1 : 0);
                await user.keyboard(`[/${openWith}]`);
                const dialog = within(screen.getByRole('dialog'));
                const list = dialog.getByRole('list', { name: 'Idle provisioned offers' });
                const summary = within(list).getByRole('button', { name: 'db/a' });
                expect(summary).toHaveClass(accordionHeaderClassNames.button);
                expect(summary).toHaveTextContent('db/a');
                expect(summary).toHaveAccessibleName('db/a');
                expect(summary).toHaveAttribute('aria-expanded', 'false');
                expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
                expect(dialog.getByText('Peak: 10 RU.').closest('[inert]')).not.toBeNull();
                expect(dialog.getByText('Peak: 20 RU.').closest('[inert]')).not.toBeNull();
                summary.focus();
                await user.keyboard('{Enter}');
                const evidence = dialog.getByRole('region', { name: 'db/a' });
                expect(evidence).toHaveClass(accordionPanelClassNames.root);
                expect(evidence).toHaveAttribute('id', summary.getAttribute('aria-controls'));
                expect(evidence).toHaveAttribute('aria-labelledby', summary.id);
                expect(summary).toHaveAttribute('aria-expanded', 'true');
                expect(summary).toHaveFocus();
                expect(dialog.getByText('Peak: 10 RU.')).toBeVisible();
                expect(dialog.getByText('Peak: 20 RU.').closest('[inert]')).not.toBeNull();
                expect(dialog.getAllByText(common.suggestedAction)).toHaveLength(1);
                expect(within(list).queryByText(common.suggestedAction)).not.toBeInTheDocument();
                expect(dialog.getAllByText(common.thresholdReference)).toHaveLength(1);
                await user.keyboard(' ');
                expect(summary).toHaveAttribute('aria-expanded', 'false');
                await waitFor(() => expect(evidence).toHaveAttribute('inert'));
                expect(summary).toHaveFocus();
                const close = dialog.getByRole('button', { name: 'Close' });
                expect(close).toHaveTextContent('Close');
                expect(close).toHaveAccessibleName('Close');
                if (closeWith === 'Escape') {
                    await user.keyboard('{Escape}');
                } else {
                    await user.click(close);
                }
                expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
                expect(trigger).toHaveFocus();
            },
        );

        it('keeps the full evidence and recommendation visible for a single account-wide finding', async () => {
            const user = userEvent.setup();
            showCoverage(undefined, {
                advisories: [{ ...common, id: 'account', rule: 'ServerlessCandidate' }],
            });
            await user.click(screen.getByRole('button', { name: /^Serverless candidates/ }));
            const dialog = within(screen.getByRole('dialog'));
            for (const text of [common.rationale, common.suggestedAction, common.thresholdReference]) {
                expect(dialog.getByText(text)).toBeVisible();
            }
            const list = dialog.getByRole('list', { name: 'Serverless candidates' });
            expect(within(list).getByRole('listitem')).toHaveTextContent(/^Account-wide$/);
            expect(list.querySelector(`.${accordionClassNames.root}`)).toBeNull();
        });

        it('renders marked values in shared guidance and resource-specific evidence without changing focus', async () => {
            const user = userEvent.setup();
            showCoverage(undefined, {
                advisories: [
                    {
                        ...common,
                        id: 'idle-a',
                        scope: 'db/a',
                        rationale: 'Peak: `10 RU`.',
                        suggestedAction: 'Recover `400 RU/s`.',
                        thresholdReference: 'Threshold: `50 RU`.',
                    },
                    {
                        ...common,
                        id: 'idle-b',
                        scope: 'db/b',
                        rationale: 'Peak: `20 RU`.',
                        suggestedAction: 'Recover `400 RU/s`.',
                        thresholdReference: 'Threshold: `50 RU`.',
                    },
                ],
            });
            await user.click(screen.getByRole('button', { name: /^Idle provisioned offers/ }));
            const dialog = within(screen.getByRole('dialog'));
            expect(dialog.getByText('400 RU/s').tagName).toBe('SPAN');
            expect(dialog.getByText('50 RU').tagName).toBe('SPAN');
            const toggle = dialog.getByRole('button', { name: 'db/a' });
            await user.click(toggle);
            expect(toggle).toHaveAccessibleName('db/a');
            expect(toggle).toHaveFocus();
            const evidence = dialog.getByRole('region', { name: 'db/a' });
            expect(evidence.textContent).toBe('Peak: 10 RU.');
            expect(within(evidence).getByText('10 RU')).toBeVisible();
            expect(within(evidence).getByText('10 RU')).not.toHaveAttribute('tabindex');
            expect(evidence.querySelector('[aria-live], [role="alert"]')).toBeNull();
        });
    });

    it('renders the serverless check and hides retained superseded findings', async () => {
        showCoverage(
            { available: true },
            {
                advisories: [
                    {
                        id: 'ServerlessThrottling:db/a',
                        rule: 'ServerlessThrottling',
                        severity: 'High',
                        scope: 'db/a',
                        title: 'Serverless request throttling',
                        rationale: '20% of requests were throttled.',
                        suggestedAction: 'Consider provisioned capacity.',
                        thresholdReference: 'At least 1000 requests.',
                    },
                    {
                        id: 'OverProvisioning:db/b',
                        rule: 'OverProvisioning',
                        severity: 'Low',
                        scope: 'db/b',
                        title: 'Superseded sizing advice',
                        rationale: 'Unused capacity.',
                        suggestedAction: 'Lower RU.',
                        thresholdReference: 'Low demand.',
                        supersededBy: 'IdleContainer:db/b',
                    },
                ],
            },
        );
        expect(screen.queryByRole('button', { name: /Over-provisioned throughput/ })).not.toBeInTheDocument();
        const button = screen.getByRole('button', { name: /^Serverless throttling/ });
        expect(button).toHaveTextContent('Serverless throttling');
        expect(button).toHaveAccessibleName(/^Serverless throttling/);
        expect(button).toHaveTextContent(
            'A serverless container is throttling requests. ' +
                'Investigate the affected hours; serverless has no provisioned RU/s setting to raise.',
        );
        await userEvent.setup().click(button);
        expect(screen.getByRole('dialog')).toHaveTextContent('Consider provisioned capacity.');
    });
});
