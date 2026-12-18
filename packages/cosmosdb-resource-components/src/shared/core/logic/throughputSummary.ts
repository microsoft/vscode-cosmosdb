/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type FormatValues } from '../strings/index.js';
import { type CostEstimate } from './pricing.js';

/** The strings {@link getThroughputSummary} reads. */
export type ThroughputSummaryStringKey =
    | 'setup.autoscaleSummary'
    | 'setup.manualSummary'
    | 'setup.costAutoscale'
    | 'setup.costManual'
    | 'throughput.region'
    | 'throughput.regions';

export interface ThroughputSummary {
    /** e.g. "Autoscale up to 1,000 RU/s". */
    summary: string;
    /** e.g. "Estimated: $8.76–$87.60/month · 1 region"; absent without a cost estimate. */
    note?: string;
}

const formatRu = (value: number): string => (Number.isFinite(value) ? value.toLocaleString() : '\u2013');

/** One-line summary of a throughput choice, for the collapsed Throughput row of the create forms. */
export const getThroughputSummary = (
    t: (key: ThroughputSummaryStringKey, values?: FormatValues) => string,
    { mode, value, costEstimate }: { mode: 'autoscale' | 'manual'; value: number; costEstimate?: CostEstimate },
): ThroughputSummary => {
    const summary =
        mode === 'autoscale'
            ? t('setup.autoscaleSummary', { max: formatRu(value) })
            : t('setup.manualSummary', { ru: formatRu(value) });
    if (!costEstimate) {
        return { summary };
    }
    const count = costEstimate.numberOfRegions;
    const regions = `${count} ${count === 1 ? t('throughput.region') : t('throughput.regions')}`;
    const sign = costEstimate.currencySign;
    const note =
        mode === 'autoscale'
            ? t('setup.costAutoscale', { sign, min: costEstimate.monthlyMin, max: costEstimate.monthly, regions })
            : t('setup.costManual', { sign, monthly: costEstimate.monthly, regions });
    return { summary, note };
};
