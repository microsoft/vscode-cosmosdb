/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type Offer } from '../types/resources.js';
import { AutoPilot, CollectionCreation, ManualThroughput } from './constants.js';

export type ThroughputSetting = { mode: 'autoscale'; maxThroughput: number } | { mode: 'manual'; throughput: number };

export const getThroughputValue = (setting: ThroughputSetting): number =>
    setting.mode === 'autoscale' ? setting.maxThroughput : setting.throughput;

export const requiresCostAcknowledgement = (setting: ThroughputSetting): boolean =>
    getThroughputValue(setting) > CollectionCreation.DefaultCollectionRUs100K;

/** Mirrors the HTML `min`/`step` constraints Data Explorer's throughput inputs enforce before submit. */
export const getThroughputRangeError = (
    setting: ThroughputSetting,
): 'validation.autoscaleInvalid' | 'validation.throughputBelowMinimum' | 'validation.manualStep' | undefined => {
    if (setting.mode === 'autoscale') {
        const value = setting.maxThroughput;
        return !Number.isFinite(value) || value < AutoPilot.throughput1K || value % AutoPilot.incrementStep !== 0
            ? 'validation.autoscaleInvalid'
            : undefined;
    }
    const value = setting.throughput;
    if (!Number.isFinite(value) || value < ManualThroughput.min) {
        return 'validation.throughputBelowMinimum';
    }
    return value % ManualThroughput.step !== 0 ? 'validation.manualStep' : undefined;
};

export const getOfferThroughput = (offer: Offer | undefined): number =>
    offer ? offer.autoscaleMaxThroughput || offer.manualThroughput || 0 : 0;

/** Sum of every database and container offer, as Data Explorer's `ThroughputInput` computes before the region multiplier. */
export const sumOfferThroughput = (offers: Array<Offer | undefined>): number =>
    offers.reduce((total, offer) => total + getOfferThroughput(offer), 0);

export interface ThroughputCapResult {
    exceeded: boolean;
    cap?: number;
    /** Total the account would reach, in RU/s across regions; used for the error text. */
    projectedTotal?: number;
}

/**
 * Data Explorer parity: `usedAcrossRegions = sum(offers) * locations`; exceeded when
 * `cap - usedAcrossRegions < requested` (the requested value is not multiplied by regions in the comparison).
 */
export const checkThroughputCap = (args: {
    totalThroughputLimit: number | undefined;
    locationCount: number;
    provisionedThroughput: number;
    requestedThroughput: number;
}): ThroughputCapResult => {
    const cap = args.totalThroughputLimit;
    if (!cap || cap === -1) {
        return { exceeded: false };
    }
    const usedAcrossRegions = args.provisionedThroughput * args.locationCount;
    if (cap - usedAcrossRegions < args.requestedThroughput) {
        return {
            exceeded: true,
            cap,
            projectedTotal: usedAcrossRegions + args.requestedThroughput * args.locationCount,
        };
    }
    return { exceeded: false, cap };
};
