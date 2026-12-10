/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { type BoundFunctions, fireEvent, type queries, render, within } from '@testing-library/react';
import { expect } from 'vitest';
import { healthIndicatorDescriptions } from '../../../../../webviews/cosmosdb/AccountOverview/AccountHealthStatus';
import { DashboardActionsProvider } from '../../../../../webviews/cosmosdb/AccountOverview/DashboardChrome';
import { DerivedAdvisories } from '../../../../../webviews/cosmosdb/AccountOverview/DerivedAdvisories';
import { TabbedOverviewLayout } from '../../../../../webviews/cosmosdb/AccountOverview/TabbedOverviewLayout';
import { deriveOverviewHealth } from '../../../overviewHealthModel';
import { DEFAULT_ADVISORY_THRESHOLDS } from '../core/thresholds';
import { type DerivedAdvisoriesResult } from '../core/types';
import { analyzeDerivedAdvisories } from '../engine';
import { type World } from './shared';

/** Project the same report payload through the advisory panel and the Account Overview tab's accessible count. */
export async function verifyRenderedReport(world: Readonly<World>, steps: readonly { text: string }[]): Promise<void> {
    const report: DerivedAdvisoriesResult = {
        available: true,
        generatedAt: 0,
        ...(world.collected ?? analyzeDerivedAdvisories(world.inputs, DEFAULT_ADVISORY_THRESHOLDS)),
        ...(world.pricedAdvisories && { advisories: world.pricedAdvisories }),
    };
    const { indicators } = deriveOverviewHealth({
        accountLoading: false,
        activeAlertsLoading: false,
        activeAlertsUnavailable: false,
        inventory: { available: true, supported: true, rows: [] },
        inventoryMetricsLoading: false,
        recommendationsLoading: false,
        derivedAdvisories: report,
    });
    const visibleFindings = report.advisories.filter((finding) => !finding.supersededBy);
    const expectedActionableCount = visibleFindings.filter((finding) => finding.severity !== 'Low').length;
    const view = render(
        <FluentProvider theme={webLightTheme}>
            <DashboardActionsProvider value={{ openUrl: () => {}, showOutput: () => {}, reportEvent: () => {} }}>
                <TabbedOverviewLayout
                    selectedTab="advisories"
                    onTabSelect={() => {}}
                    header={null}
                    monitoring={null}
                    inventory={null}
                    partitionHealth={null}
                    recommendations={null}
                    alerts={null}
                    healthIndicators={healthIndicatorDescriptions(indicators)}
                    advisories={
                        <DerivedAdvisories
                            result={report}
                            loading={false}
                            dismissedIds={new Set()}
                            onDismiss={() => {}}
                        />
                    }
                />
            </DashboardActionsProvider>
        </FluentProvider>,
    );
    try {
        const tab = view.getByRole('tab', { name: 'Advisories' });
        if (expectedActionableCount === 0) {
            expect(tab).not.toHaveAttribute('aria-description');
        } else {
            expect(tab).toHaveAccessibleDescription(
                `High- or medium-severity derived advisories: ${expectedActionableCount}. These findings do not escalate account health.`,
            );
        }
        const panel = within(view.getByRole('tabpanel', { name: 'Advisories' }));
        const cards = panel
            .queryAllByRole('button')
            .filter((button) => button.getAttribute('aria-haspopup') === 'dialog');
        const rules = new Set(visibleFindings.map(({ rule }) => rule));
        expect(cards).toHaveLength(rules.size);
        const grades = ['High', 'Medium', 'Low'] as const;
        const headlines = [...rules].map((rule) =>
            grades.find((grade) =>
                visibleFindings.some((finding) => finding.rule === rule && finding.severity === grade),
            ),
        );
        for (const grade of grades) {
            const count = cards.filter((card) => within(card).queryByText(grade)).length;
            expect(count).toBe(headlines.filter((headline) => headline === grade).length);
        }
        if (
            steps.some(({ text }) => text === 'the production report recommends enablement without a savings estimate')
        ) {
            const card = panel.getByRole('button', { name: /Per-region autoscale review/ });
            expect(within(card).getByText('High')).toBeVisible();
            fireEvent.click(card);
            const details = within(view.getByRole('dialog', { name: 'Per-region autoscale review' }));
            expect(details.getByText(/enable dynamic scaling/i)).toBeVisible();
            expect(details.queryByText(/^Estimated capacity savings:/)).not.toBeInTheDocument();
        }
        const observations = report.observations ?? [];
        if (observations.length > 0) {
            const summary = panel.getByText(`Telemetry observations (${observations.length})`);
            expect(summary).toBeVisible();
            expect(summary).toHaveAccessibleName(`Telemetry observations (${observations.length})`);
            const details = summary.closest('details');
            if (!(details instanceof HTMLDetailsElement)) {
                throw new Error('Expected the telemetry observations to have expandable details.');
            }
            fireEvent.click(summary);
            const rows = await within(details).findAllByRole('listitem');
            expect(rows).toHaveLength(observations.length);
            for (const [index, { scope, description }] of observations.entries()) {
                expect(rows[index]).toBeVisible();
                expect(rows[index]).toHaveTextContent(scope ? `${scope}: ${description}` : description);
            }
        } else {
            expect(panel.queryByText(/^Telemetry observations \(/)).not.toBeInTheDocument();
        }
        verifyRequestReport(panel, steps, world);
        verifyBackupReview(panel, steps);
        verifyIndexingReview(panel, steps);
        if (world.contentionReport) {
            const count = steps.find(({ text }) => text.startsWith('the report retains '))?.text.match(/\d+/)?.[0];
            const observation = panel.getByText(
                /^db: Verified shared members returned \d+ observed HTTP 429 responses/,
            );
            expect(observation).toBeVisible();
            if (count) {
                expect(observation).toHaveTextContent(`returned ${count} observed HTTP 429`);
            }
            const outcome = steps.find(({ text }) => text.startsWith('it reports '))?.text;
            const high = !outcome || outcome.includes('likely contention');
            const card = panel.queryByRole('button', { name: /Shared-pool contention/ });
            expect(observation.textContent?.includes('Possible contention')).toBe(
                Boolean(outcome?.includes('possible contention')),
            );
            if (high) {
                expect(card).toBeVisible();
                fireEvent.click(card!);
                expect(
                    within(view.getByRole('dialog')).getByText(/^Investigate pacing or scheduling first/),
                ).toBeVisible();
            } else {
                expect(card).not.toBeInTheDocument();
            }
        }
        if (world.writeActivity) {
            const readings = panel.getAllByText(/^db\/c0: Five-minute interval at /);
            for (const reading of readings) {
                expect(reading).toBeVisible();
            }
            const counts = steps.find(({ text }) => text.startsWith('it reports '))?.text.slice('it reports '.length);
            if (counts) {
                expect(panel.getByText(new RegExp(counts.replace(' writes and ', ' writes; ')))).toBeVisible();
            }
            const grade = steps.find(({ text }) => text.startsWith('the report shows '))?.text;
            const card = panel.queryByRole('button', { name: /Throttling during write activity/ });
            if (grade?.includes('finding')) {
                expect(card).toBeVisible();
            } else {
                expect(card).not.toBeInTheDocument();
            }
        }
        if (world.pressureReport) {
            const capacity = steps.find(({ text }) => text.startsWith('capacity advice is '));
            if (capacity) {
                const card = panel.queryByRole('button', { name: /Sustained throttling/ });
                if (capacity.text.endsWith('allowed')) {
                    expect(card).toBeVisible();
                    fireEvent.click(card!);
                    expect(
                        within(view.getByRole('dialog')).getByText(/HTTP 429 responses were 100 of 1000 \(10%\)/),
                    ).toBeVisible();
                } else {
                    expect(card).not.toBeInTheDocument();
                    const summary = panel.getByText(/^Observed throttling by resource/);
                    expect(summary).toHaveAccessibleName(summary.textContent);
                    fireEvent.click(summary);
                    expect(
                        await panel.findByText(
                            /fixture-db\/fixture-container: [\d,]+ of [\d,]+ requests returned HTTP 429/,
                        ),
                    ).toBeVisible();
                }
            } else {
                expect(
                    panel.getByText(/cannot identify a logical partition key or tell which partition returned a 429/),
                ).toBeVisible();
                const card = panel.queryByRole('button', { name: /Hot partitions/ });
                if (steps.some(({ text }) => text.startsWith('DX-006 reports observation only'))) {
                    expect(card).not.toBeInTheDocument();
                } else {
                    expect(card).toBeVisible();
                }
            }
        }
        if (world.serverlessEconomics) {
            const result = steps.find(({ text }) => text.startsWith('consumption is visible'));
            const card = panel.queryByRole('button', { name: /Serverless candidates/ });
            if (result) {
                expect(panel.getByText(/^Observed [\d,]+ RU across /)).toBeVisible();
            } else {
                expect(
                    panel.getByText(
                        /^Serverless (cost evaluation is not applicable|compatibility could not be verified)/,
                    ),
                ).toBeVisible();
            }
            if (result?.text.endsWith('serverless_candidate')) {
                expect(card).toBeVisible();
                fireEvent.click(card!);
                const dialog = within(view.getByRole('dialog'));
                expect(
                    dialog.getByText(
                        /provisioned throughput cost was USD 720; estimated serverless throughput cost at regional rates was USD 360/,
                    ),
                ).toBeVisible();
                expect(dialog.getByText(/^Evaluate application fit/)).toBeVisible();
                expect(dialog.queryByText(/migrat/i)).not.toBeInTheDocument();
            } else {
                expect(card).not.toBeInTheDocument();
            }
        }
        const sizing = steps.find(({ text }) => text.startsWith('the throughput report provides '));
        if (sizing && world.sizingReport?.comparison) {
            const manual = world.sizingReport.mode === 'manual';
            const observed = panel.getByText(/^db\/c0: Equal-capacity comparison: /);
            expect(observed).toBeVisible();
            expect(observed.textContent?.includes('is representative')).toBe(sizing.text.includes('review only'));
            const card = panel.queryByRole('button', {
                name: manual ? /Autoscale candidates/ : /Autoscale to manual candidates/,
            });
            if (sizing.text.includes('a switch')) {
                expect(card).toBeVisible();
                fireEvent.click(card!);
                const dialog = within(view.getByRole('dialog'));
                expect(dialog.getByText(/at the same 10,?000 RU\/s/)).toBeVisible();
                expect(dialog.getByText(/not a savings guarantee/)).toBeVisible();
            } else {
                expect(card).not.toBeInTheDocument();
            }
        } else if (sizing) {
            const manual = world.sizingReport?.mode === 'manual';
            const observed = panel.getByText(
                manual ? /^db\/c0: Manual throughput of 10000 RU\/s/ : /^db\/c0: Autoscale maximum 10000 RU\/s/,
            );
            expect(observed).toBeVisible();
            const card = panel.queryByRole('button', {
                name: manual ? /Over-provisioned throughput/ : /Autoscale max set too high/,
            });
            if (sizing.text.includes('a lower')) {
                expect(card).toBeVisible();
                fireEvent.click(card!);
                const dialog = within(view.getByRole('dialog'));
                for (const target of dialog.getAllByText(manual ? /650 RU\/s/ : /1,?300 RU\/s/)) {
                    expect(target).toBeVisible();
                }
            } else {
                expect(card).not.toBeInTheDocument();
                expect(observed.textContent?.includes('is typical')).toBe(sizing.text.includes('review only'));
            }
        }
        const serverlessReview = steps.find(({ text }) =>
            text.startsWith('the conditional account-level capacity review is '),
        );
        if (serverlessReview) {
            const card = panel.getByRole('button', { name: /Serverless throttling/ });
            expect(within(card).getByText('High')).toBeVisible();
            expect(panel.getAllByText(/250 HTTP 429 responses out of 1000 attempts \(25\.00%\)/)).toHaveLength(
                world.serverlessIncidentHours?.length ?? 0,
            );
            fireEvent.click(card);
            const dialog = within(view.getByRole('dialog', { name: 'Serverless throttling' }));
            const action = dialog.queryByText(/review account-level capacity options/);
            if (serverlessReview.text.endsWith('present')) {
                expect(action).toBeVisible();
            } else {
                expect(action).not.toBeInTheDocument();
            }
        }
        const routing = steps.find(({ text }) => text.startsWith('the DX-002 report shows '));
        if (routing) {
            const count = /for (\d+) observed fan-out queries$/.exec(routing.text)?.[1];
            expect(panel.getByText(new RegExp(`Observed ${count} fan-out queries`))).toBeVisible();
            const card = panel.queryByRole('button', { name: /cross-partition queries/i });
            if (routing.text.includes('Low investigation')) {
                expect(card).toBeVisible();
                expect(within(card!).getByText('Low')).toBeVisible();
            } else {
                expect(card).not.toBeInTheDocument();
            }
        }
        if (steps.some(({ text }) => text === 'the actionable DX-002 query-routing finding remains visible')) {
            expect(panel.getByRole('button', { name: /cross-partition queries/i })).toBeVisible();
        }
        if (steps.some(({ text }) => text.startsWith('DX-007 shows a design-review prompt'))) {
            const review = panel.getByText(/Design review: a recurring lookup/);
            expect(review).toBeVisible();
            expect(review).toHaveTextContent(/20000 times.+120000 measured RU/);
            expect(panel.queryByRole('button', { name: /partition key misalign/i })).not.toBeInTheDocument();
        }
        if (steps.some(({ text }) => text.startsWith('DX-007 is High and explicitly recommends'))) {
            const card = panel.getByRole('button', { name: /partition key misalign/i });
            expect(within(card).getByText('High')).toBeVisible();
            fireEvent.click(card);
            expect(within(view.getByRole('dialog')).getByText(/re-key the container/i)).toBeVisible();
        }
        if (steps.some(({ text }) => text.startsWith('the fan-out report is incomplete without'))) {
            expect(panel.getByRole('button', { name: 'Incomplete workload analysis' })).toBeVisible();
            expect(panel.queryByText(/Observed \d+ fan-out queries/)).not.toBeInTheDocument();
            expect(panel.queryByRole('button', { name: /cross-partition queries/i })).not.toBeInTheDocument();
        }
        const logical = steps.find(({ text }) => text.startsWith('the logical observation is '));
        if (logical) {
            const sample = panel.getByText(/largest sampled logical key/i);
            expect(sample).toBeVisible();
            expect(sample).toHaveTextContent('default 20 GiB limit');
            if (logical.text.endsWith('severity is high')) {
                expect(cards).toHaveLength(1);
                expect(within(cards[0]).getByText('High')).toBeVisible();
            } else {
                expect(cards).toHaveLength(0);
            }
        }
        if (steps.some(({ text }) => text.startsWith('the report shows physical skew and explains'))) {
            const skew = panel.getByText(/physical storage is uneven/i);
            expect(skew).toBeVisible();
            expect(skew).toHaveTextContent(/4 GiB and 40 GiB.+enable PartitionKeyStatistics.+resource-specific mode/i);
            expect(cards).toHaveLength(0);
        }
        const mergeGuidance = steps.flatMap(
            ({ text }) => /^the merge guidance contains "([^"]+)"$/.exec(text)?.[1] ?? [],
        );
        if (mergeGuidance.length > 0) {
            expect(cards).toHaveLength(1);
            fireEvent.click(cards[0]);
            const dialog = within(view.getByRole('dialog'));
            for (const phrase of mergeGuidance) {
                expect(dialog.getByText((text) => text.includes(phrase))).toBeVisible();
            }
        }
        if (steps.some(({ text }) => text === 'the root cause is storage_unknown')) {
            expect(cards).toHaveLength(0);
            expect(panel.getByText(/Observed 4 physical partitions\. Storage data is unavailable/)).toBeVisible();
        }
        const regional = steps.find(
            ({ text }) =>
                /(?:an |is )(\d+)(?: regional RU\/s footprint| RU\/s)$/.test(text) &&
                (text.includes('regional RU/s footprint') || text.startsWith('the global regional footprint is')),
        );
        if (regional) {
            const footprint = /(?:an |is )(\d+)/.exec(regional.text)?.[1];
            const review = panel.getByText(new RegExp(`the regional footprint is ${footprint} RU/s`));
            expect(review).toBeVisible();
            expect(review).toHaveTextContent('Neither is an estimate of removable capacity.');
            if (regional.text.includes('ungraded review prompt')) {
                expect(review).toHaveTextContent('Review multi-region writes with the owner');
                expect(cards).toHaveLength(0);
                expect(panel.queryByText(/Estimated capacity savings|USD/)).not.toBeInTheDocument();
            }
        }
        const retention = steps.find(({ text }) => /^the retention review is (present|absent)$/.test(text));
        if (retention) {
            const change = panel.getByText(/Measured container data storage changed from 40 GiB/);
            expect(change).toBeVisible();
            expect(change).toHaveTextContent(/a net change of (6|50) GiB/);
            expect(change).not.toHaveTextContent(/50 GiB.*ceiling|countdown|days to (the )?limit/);
            expect(change.textContent?.includes('Review retention or archival needs')).toBe(
                retention.text.endsWith('present'),
            );
            expect(
                panel.queryByRole('button', { name: /storage growth|approaching its storage limit/i }),
            ).not.toBeInTheDocument();
        }
        if (world.pricedAdvisories) {
            const [finding] = world.pricedAdvisories;
            fireEvent.click(cards[0]);
            const dialog = within(view.getByRole('dialog'));
            if (finding.costEstimate) {
                fireEvent.click(dialog.getByRole('button', { name: finding.scope ?? 'Account-wide' }));
                expect(dialog.getByText(/^Estimated capacity savings:/)).toBeVisible();
            } else {
                expect(dialog.queryByText(/^Estimated capacity savings:/)).not.toBeInTheDocument();
            }
        }
    } finally {
        view.unmount();
    }
}

function verifyIndexingReview(panel: BoundFunctions<typeof queries>, steps: readonly { text: string }[]): void {
    function checkIncomplete(scopes: readonly string[]): void {
        const expander = panel.getByRole('button', { name: 'Incomplete workload analysis' });
        if (expander.getAttribute('aria-expanded') === 'false') {
            fireEvent.click(expander);
        }
        for (const scope of scopes) {
            expect(
                panel.getByText((value: string) => value.includes(`(${scope}): Metric data unavailable`)),
            ).toBeVisible();
        }
    }

    for (const { text } of steps) {
        if (text === 'the root cause is high_index_ratio') {
            expect(panel.getByText(/Index storage is .*of data.*review threshold/)).toBeVisible();
            expect(panel.queryByRole('button', { name: /Indexing overhead/ })).not.toBeInTheDocument();
        }
        if (text === 'the root cause is normal_ratio') {
            expect(panel.queryByText(/Index storage is .*of data/)).not.toBeInTheDocument();
            expect(panel.queryByRole('button', { name: /Indexing overhead/ })).not.toBeInTheDocument();
        }
        const incomplete = /^the report shows partial indexing coverage with (\S+) and (\S+) incomplete$/.exec(text);
        if (incomplete) {
            checkIncomplete(incomplete.slice(1));
        }
        if (
            text ===
                'the report marks db/c incomplete rather than counting a successful empty read as a completed check' ||
            text === 'the indexing check is incomplete with unknown index bytes and no indexing advice'
        ) {
            checkIncomplete(['db/c']);
            expect(panel.queryByText(/^db\/c: Index storage/)).not.toBeInTheDocument();
        }
        if (text === 'the indexing check is not detected with 5 index bytes and no indexing advice') {
            expect(panel.queryByText(/^db\/c: Index storage/)).not.toBeInTheDocument();
        }
        if (text === 'east/items has a high index ratio and west/items has a normal ratio, in that order') {
            expect(panel.getByText(/^east\/items: Index storage is 60% of data.*review threshold/)).toBeVisible();
            expect(panel.queryByText(/^west\/items: Index storage/)).not.toBeInTheDocument();
        }
    }
}

function verifyBackupReview(panel: BoundFunctions<typeof queries>, steps: readonly { text: string }[]): void {
    if (
        !steps.some(({ text }) =>
            [
                'the paid backup review is visible without a graded issue',
                'the root cause is nonprod_paid_continuous_backup',
            ].includes(text),
        )
    ) {
        return;
    }
    expect(panel.getByText(/^Paid continuous backup on an inferred non-production account/)).toBeVisible();
    expect(panel.queryByRole('button', { name: /Paid continuous backup/ })).not.toBeInTheDocument();
    const estimate = steps.find(({ text }) => text.startsWith('the monthly storage estimate is '));
    if (estimate?.text.endsWith('USD 3.00')) {
        expect(panel.getByText('Estimated backup storage at retail prices: 3.00 USD per month')).toBeVisible();
        expect(panel.getByText(/not customer-bill savings/)).toBeVisible();
    } else {
        expect(panel.queryByText(/^Estimated backup storage at retail prices:/)).not.toBeInTheDocument();
    }
}

function verifyRequestReport(
    panel: BoundFunctions<typeof queries>,
    steps: readonly { text: string }[],
    world: Readonly<World>,
): void {
    for (const { text } of steps) {
        const errorGrade =
            /^the visible issue severity is (none|low|medium|high) and the report separates the two statuses$/.exec(
                text,
            )?.[1];
        if (errorGrade) {
            if (errorGrade === 'none') {
                expect(panel.queryByRole('button', { name: /Non-throttling errors/ })).not.toBeInTheDocument();
            } else {
                const card = panel.getByRole('button', { name: /Non-throttling errors/ });
                expect(within(card).getByText(new RegExp(`^${errorGrade}$`, 'i'))).toBeVisible();
            }
            const misses = panel.getByText(/HTTP 404: 400 \(40\.00%\)/);
            expect(misses).toBeVisible();
            const services = world.responseCountsByHour?.[0][503];
            expect(services).toBeDefined();
            if (services) {
                expect(misses).toHaveTextContent(`HTTP 503: ${services} (${(services / 10).toFixed(2)}%)`);
            } else {
                expect(misses).not.toHaveTextContent('HTTP 503:');
            }
        }
        const shares = /^the same-hour operation shares are (visible|absent)$/.exec(text)?.[1];
        if (shares) {
            expect(panel.queryByRole('button', { name: /Throttling by operation/ })).not.toBeInTheDocument();
            const evidence = panel.getByText(/5 of 2000 attempts returned HTTP 429 \(0\.25%\)/);
            expect(evidence).toBeVisible();
            if (shares === 'visible') {
                expect(evidence).toHaveTextContent('Read: 2 (40% of 429s)');
                expect(evidence).toHaveTextContent('Create: 3 (60% of 429s)');
            } else {
                expect(evidence).not.toHaveTextContent('of 429s)');
                expect(evidence).toHaveTextContent('Operation attribution is unavailable for this hour.');
            }
        }
    }
}
