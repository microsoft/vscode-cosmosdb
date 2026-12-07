/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HOURS_IN_A_MONTH } from './constants.js';

const OfferPricing = {
    monthly: {
        default: { StartingPrice: 24 },
        mooncake: { StartingPrice: 152 },
    },
    hourly: {
        default: {
            Currency: 'USD',
            CurrencySign: '$',
            SingleMasterPricePerRU: 0.00008,
            MultiMasterPricePerRU: 0.00016,
        },
        mooncake: {
            Currency: 'RMB',
            CurrencySign: '\u00a5',
            SingleMasterPricePerRU: 0.00051,
            MultiMasterPricePerRU: 0.00102,
        },
    },
} as const;

const AutoscalePricing = {
    hourly: {
        default: { singleMaster: 0.00012, multiMaster: 0.00016 },
        mooncake: { singleMaster: 0.000765, multiMaster: 0.00102 },
    },
} as const;

const isMooncake = (serverId: string | undefined): boolean => serverId === 'mooncake';

/** Anything that is not a number returns 0. */
export const normalizeNumber = (value: null | undefined | string | number): number =>
    value ? Math.floor(Number(value)) : 0;

export const getRegionMultiplier = (numberOfRegions: number): number =>
    normalizeNumber(numberOfRegions) <= 0 ? 0 : numberOfRegions;

export const getMultimasterMultiplier = (numberOfRegions: number, multimasterEnabled: boolean): number =>
    !multimasterEnabled ? 1 : getRegionMultiplier(numberOfRegions) > 1 ? 2 : 1;

export const getAutoscalePricePerRu = (serverId: string | undefined, mmMultiplier: number): number => {
    const prices = isMooncake(serverId) ? AutoscalePricing.hourly.mooncake : AutoscalePricing.hourly.default;
    return mmMultiplier > 1 ? prices.multiMaster : prices.singleMaster;
};

export const getPricePerRu = (serverId: string | undefined, mmMultiplier: number): number => {
    const prices = isMooncake(serverId) ? OfferPricing.hourly.mooncake : OfferPricing.hourly.default;
    return mmMultiplier > 1 ? prices.MultiMasterPricePerRU : prices.SingleMasterPricePerRU;
};

export const getPriceCurrency = (serverId: string | undefined): string =>
    (isMooncake(serverId) ? OfferPricing.hourly.mooncake : OfferPricing.hourly.default).Currency;

export const getCurrencySign = (serverId: string | undefined): string =>
    (isMooncake(serverId) ? OfferPricing.hourly.mooncake : OfferPricing.hourly.default).CurrencySign;

export const getStartingMonthlyPrice = (serverId: string | undefined): number =>
    (isMooncake(serverId) ? OfferPricing.monthly.mooncake : OfferPricing.monthly.default).StartingPrice;

export interface ComputeRUUsagePriceHourlyArgs {
    serverId: string | undefined;
    requestUnits: number;
    numberOfRegions: number;
    multimasterEnabled: boolean;
    isAutoscale: boolean;
}

export const computeRUUsagePriceHourly = ({
    serverId,
    requestUnits,
    numberOfRegions,
    multimasterEnabled,
    isAutoscale,
}: ComputeRUUsagePriceHourlyArgs): number => {
    const regionMultiplier = getRegionMultiplier(numberOfRegions);
    const multimasterMultiplier = getMultimasterMultiplier(numberOfRegions, multimasterEnabled);
    const pricePerRu = isAutoscale
        ? getAutoscalePricePerRu(serverId, multimasterMultiplier)
        : getPricePerRu(serverId, multimasterMultiplier);
    return Number((requestUnits * pricePerRu * regionMultiplier).toFixed(5));
};

export const calculateEstimateNumber = (n: number): string => (n >= 1 ? n.toFixed(2) : n.toPrecision(2));

export interface CostEstimate {
    isAutoscale: boolean;
    currency: string;
    currencySign: string;
    numberOfRegions: number;
    requestUnits: number;
    /** Autoscale lower bound (10% of max). */
    minRequestUnits: number;
    pricePerRu: number;
    hourly: string;
    daily: string;
    monthly: string;
    /** Autoscale monthly lower bound (10% of max). */
    monthlyMin: string;
}

/** Numbers behind Data Explorer's `CostEstimateText` and spend-acknowledgement text. */
export const computeCostEstimate = (args: ComputeRUUsagePriceHourlyArgs): CostEstimate => {
    const hourlyPrice = computeRUUsagePriceHourly(args);
    const monthlyPrice = hourlyPrice * HOURS_IN_A_MONTH;
    const multiplier = getMultimasterMultiplier(args.numberOfRegions, args.multimasterEnabled);
    return {
        isAutoscale: args.isAutoscale,
        currency: getPriceCurrency(args.serverId),
        currencySign: getCurrencySign(args.serverId),
        numberOfRegions: args.numberOfRegions,
        requestUnits: args.requestUnits,
        minRequestUnits: args.requestUnits / 10,
        pricePerRu: args.isAutoscale
            ? getAutoscalePricePerRu(args.serverId, multiplier)
            : getPricePerRu(args.serverId, multiplier),
        hourly: calculateEstimateNumber(hourlyPrice),
        daily: calculateEstimateNumber(hourlyPrice * 24),
        monthly: calculateEstimateNumber(monthlyPrice),
        monthlyMin: calculateEstimateNumber(monthlyPrice / 10),
    };
};
