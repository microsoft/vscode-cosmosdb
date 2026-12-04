/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { HOUR } from '../../units';
import { type DetectorEvaluation } from './Detector';
import { offerScope } from './helpers';
import { trailingThroughputHours, type HourlyThroughputHistory } from './throughputHistory';
import { type DerivedObservation } from './types';

export interface ModeComparison {
    regions: readonly HourlyThroughputHistory[];
    terms?: {
        manualFactors: readonly number[];
        autoscaleFactor: number;
        modelGlobalPeak: boolean;
    };
}

function priceComparison(evidence: ModeComparison, hours: number, isManual: boolean) {
    const { regions, terms } = evidence;
    if (!terms || regions.length !== terms.manualFactors.length) {
        return 'unverified_terms';
    }
    if (!regions.length || regions.some((history) => trailingThroughputHours(history) < hours)) {
        return 'incomplete_week';
    }
    // Work in fractions of the unchanged capacity. A shared regional price cancels only within that region.
    const deltas = regions.map((history, i) => {
        let total = 0;
        for (let t = history.end - hours * HOUR; t < history.end; t += HOUR) {
            const percent = terms.modelGlobalPeak
                ? Math.max(...regions.map((item) => item.percentByHour.get(t) ?? Infinity))
                : (history.percentByHour.get(t) ?? Infinity);
            total += Math.max(10, percent);
        }
        const autoscale = (total / 100) * terms.autoscaleFactor;
        const manual = hours * terms.manualFactors[i];
        return isManual ? autoscale - manual : manual - autoscale;
    });
    const less = deltas.some((delta) => delta < -1e-8);
    const more = deltas.some((delta) => delta > 1e-8);
    return less && more ? 'regional_prices_required' : less ? 'lower_estimated_cost' : 'not_cheaper';
}

export function evaluateModeComparison(
    input: { databaseId: string; containerId?: string; modeComparison: ModeComparison },
    capacity: number | undefined,
    isManual: boolean,
): DetectorEvaluation {
    const rule = isManual ? 'AutoscaleCandidate' : 'AutoscaleToManualCandidate';
    const scope = offerScope(input);
    const { regions } = input.modeComparison;
    const measuredHours = regions.reduce((total, region) => total + region.percentByHour.size, 0);
    const validCapacity = capacity !== undefined && capacity >= 1000 && capacity % (isManual ? 1000 : 100) === 0;
    const month = !!regions.length && regions.every((region) => trailingThroughputHours(region) >= 720);
    const result = validCapacity
        ? priceComparison(input.modeComparison, month ? 720 : 168, isManual)
        : 'unverified_terms';
    const rootCause = result === 'lower_estimated_cost' && !month ? 'review' : result;
    const description = l10n.t(
        'Equal-capacity comparison: {hours} measured hourly throughput readings across the configured regions.',
        {
            hours: measuredHours,
        },
    );
    const detail =
        rootCause === 'review'
            ? l10n.t('Review whether the measured week is representative before comparing modes over a complete month.')
            : rootCause === 'regional_prices_required'
              ? l10n.t('Projected regional costs move in opposite directions. Separate regional prices are required.')
              : rootCause === 'unverified_terms'
                ? l10n.t('A supported equal-capacity price comparison could not be verified.')
                : rootCause === 'incomplete_week'
                  ? l10n.t('The most recent week is not fully measured in every required region.')
                  : rootCause === 'not_cheaper'
                    ? l10n.t('The comparison did not show a strictly lower throughput cost at the same capacity.')
                    : undefined;
    const observation: DerivedObservation = {
        rule,
        scope,
        description: detail ? `${description} ${detail}` : description,
        throughputComparisonResult: rootCause,
    };
    if (rootCause !== 'lower_estimated_cost') {
        return {
            rootCause:
                measuredHours && (rootCause === 'review' || rootCause === 'not_cheaper')
                    ? rootCause
                    : 'insufficient_data',
            observation,
        };
    }
    return {
        rootCause,
        observation,
        advisory: {
            id: `${rule}:${scope}`,
            rule,
            scope,
            severity: 'Medium',
            title: isManual
                ? l10n.t('Compare autoscale at equal capacity')
                : l10n.t('Compare manual throughput at equal capacity'),
            rationale: l10n.t(
                'Across 30 fully measured days, the alternate mode modeled a lower throughput cost without reducing peak capacity. This is not a savings guarantee.',
            ),
            suggestedAction: isManual
                ? l10n.t(
                      'Consider autoscale at the same {ru} RU/s maximum. Verify service limits, billing terms, and future workload before converting.',
                      { ru: capacity! },
                  )
                : l10n.t(
                      'Consider manual throughput at the same {ru} RU/s. Verify service limits, billing terms, and future workload before converting.',
                      { ru: capacity! },
                  ),
            actionEligibility: 'requiresValidation',
            evidence: { equalCapacityRu: capacity! },
            thresholdReference: l10n.t(
                'Threshold: strictly lower modeled throughput cost over a complete month at equal capacity',
            ),
        },
    };
}
