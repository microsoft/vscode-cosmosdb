/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { containerKey } from '../../shared';
import { Detector, type DetectorContext, type DetectorEvaluation } from '../core/Detector';
import { type AdvisoryEvaluation, type IndexingUsageInput } from '../core/types';

/**
 * IndexingCostRisk (DX-024): index storage is a large fraction of data storage.
 * Exclusions are evidence, not a suppression gate or proof of unused indexes. Pure.
 */
function evaluateIndexingCostRisk(
    input: IndexingUsageInput,
    ratioThreshold: number,
): AdvisoryEvaluation<'IndexingCostRisk'> {
    const { indexUsageBytes, dataUsageBytes, userExcludedPathCount } = input;
    if (input.indexingMode?.toLowerCase() === 'none') {
        return { rootCause: 'indexing_disabled' };
    }
    if (
        dataUsageBytes === undefined ||
        !Number.isFinite(dataUsageBytes) ||
        dataUsageBytes <= 0 ||
        indexUsageBytes === undefined ||
        !Number.isFinite(indexUsageBytes) ||
        indexUsageBytes < 0
    ) {
        return { rootCause: 'insufficient_data' };
    }
    const ratio = indexUsageBytes / dataUsageBytes;
    const observations = { indexDataRatio: ratio, userExcludedPathCount };

    if (ratio <= ratioThreshold) {
        return { rootCause: 'normal_ratio', observations };
    }

    const format = (value: number) => value.toLocaleString(undefined, { maximumSignificantDigits: 4 });
    const percent = (value: number) =>
        value.toLocaleString(undefined, { style: 'percent', maximumSignificantDigits: 4 });

    return {
        rootCause: 'high_index_ratio',
        observations,
        observation: {
            rule: 'IndexingCostRisk',
            scope: containerKey(input.databaseId, input.containerId),
            description: l10n.t(
                'Index storage is {percent} of data ({index} index bytes, {data} data bytes), above the {threshold} review threshold. Review actual filter and sort needs. This ratio does not prove that paths are unused or that changing the index will save RU.',
                {
                    percent: percent(ratio),
                    index: format(indexUsageBytes),
                    data: format(dataUsageBytes),
                    threshold: percent(ratioThreshold),
                },
            ),
        },
    };
}

export class IndexingCostRiskDetector extends Detector {
    readonly rule = 'IndexingCostRisk' as const;
    protected readonly notApplicableRootCauses = ['indexing_disabled'];
    evaluateResult = evaluateIndexingCostRisk;
    protected evaluateInputs(ctx: DetectorContext): DetectorEvaluation[] {
        return ctx.inputs.indexing.map((indexing) => this.evaluateResult(indexing, ctx.thresholds.indexingUsageRatio));
    }
}

export const indexingCostRiskDetector = new IndexingCostRiskDetector();
