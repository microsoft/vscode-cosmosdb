/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FreeTierLimits } from '../logic/constants.js';
import { getCurrencySign, getStartingMonthlyPrice, type CostEstimate } from '../logic/pricing.js';
import { type ThroughputCapResult } from '../logic/throughput.js';
import { type CoreTranslate } from '../strings/index.js';

/** Data Explorer `getUpsellMessage` (free-tier banner and the starting-price note). */
export const getUpsellMessage = (
    t: CoreTranslate,
    options: { serverId?: string; isFreeTier: boolean; isFirstResourceCreated: boolean; isCollection: boolean },
): string => {
    const collectionName = t('panel.containerLabel').toLocaleLowerCase();
    if (options.isFreeTier) {
        const values = {
            collectionName,
            resourceType: options.isCollection ? collectionName : t('panel.databaseLabel').toLocaleLowerCase(),
            freeTierRu: FreeTierLimits.RU,
            freeTierStorage: FreeTierLimits.Storage,
        };
        return options.isFirstResourceCreated
            ? t('throughput.freeTierUpsellExisting', values)
            : t('throughput.freeTierUpsellFirst', values);
    }
    return t('throughput.upsellStartingPrice', {
        currencySign: getCurrencySign(options.serverId),
        price: getStartingMonthlyPrice(options.serverId),
        collectionNamePlural: t('panel.containerLabelPlural').toLocaleLowerCase(),
    });
};

/** Data Explorer `getEstimatedSpendAcknowledgeString`. */
export const getCostAcknowledgementText = (t: CoreTranslate, estimate: CostEstimate): string =>
    estimate.isAutoscale
        ? t('throughput.acknowledgeMonthly', {
              currencySign: estimate.currencySign,
              monthlyMin: estimate.monthlyMin,
              monthlyMax: estimate.monthly,
          })
        : t('throughput.acknowledgeDaily', { currencySign: estimate.currencySign, daily: estimate.daily });

export const getThroughputCapErrorText = (t: CoreTranslate, cap: ThroughputCapResult): string | undefined =>
    cap.exceeded ? t('throughput.capExceededError', { cap: cap.cap, total: cap.projectedTotal }) : undefined;
