/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createTranslator, type StringKey, type Translate } from '../strings/index.js';

/** A partition key recommendation shown in the New Container form's Copilot pane. */
export interface PartitionKeyRecommendation {
    /** The full key in order, e.g. `["/tenantId", "/id"]`. */
    paths: string[];
    /** Assumptions behind the recommendation, shown as tags. */
    tags: string[];
    why: string;
    watchFor: string;
}

export interface PartitionKeyAdvisorRequest {
    /** The user's description of the app and its queries. */
    description: string;
    /** Partition key paths currently entered in the form. */
    currentPaths: string[];
    containerId: string;
    databaseId: string;
}

/**
 * Source of recommendations for the Copilot pane. The package ships a local rule-based provider; hosts can plug in
 * their own (for example a backend that calls an AI model). Implementations must honour `signal`.
 */
export interface PartitionKeyAdvisorProvider {
    recommend(request: PartitionKeyAdvisorRequest, signal: AbortSignal): Promise<PartitionKeyRecommendation>;
}

export interface PartitionKeyAdvisorScenario {
    id: string;
    label: string;
    prompt: string;
}

type RuleId =
    | 'telemetry'
    | 'inventoryMovements'
    | 'productCatalog'
    | 'chatMessages'
    | 'orders'
    | 'ledger'
    | 'documentChunks'
    | 'playerState'
    | 'eventStream'
    | 'clickEvents'
    | 'contentItems'
    | 'stockLevels'
    | 'reservations'
    | 'orderLines'
    | 'userProfile'
    | 'customerRecord'
    | 'multiTenant'
    | 'fallback';

interface AdvisorRule {
    id: RuleId;
    match?: RegExp;
    paths: string[];
}

/** Ordered rules: the first match wins, so broad patterns (tenant, project) come last. */
const RULES: readonly AdvisorRule[] = [
    { id: 'telemetry', match: /telemetry|device|sensor|time range/i, paths: ['/deviceId', '/timeBucket', '/id'] },
    {
        id: 'inventoryMovements',
        match: /inventory movement|movement history/i,
        paths: ['/skuId', '/warehouseId', '/movementId'],
    },
    { id: 'productCatalog', match: /product|catalog|category/i, paths: ['/categoryId', '/productId'] },
    { id: 'chatMessages', match: /chat|message|conversation/i, paths: ['/sessionId'] },
    { id: 'orders', match: /order|customer purchase/i, paths: ['/customerId', '/orderId'] },
    { id: 'ledger', match: /ledger|account history/i, paths: ['/accountId', '/ledgerId'] },
    { id: 'documentChunks', match: /document chunk|chunks|source document/i, paths: ['/sourceId'] },
    { id: 'playerState', match: /player state|leaderboard/i, paths: ['/playerId'] },
    { id: 'eventStream', match: /domain event|event stream|stream replay/i, paths: ['/streamId'] },
    { id: 'clickEvents', match: /click event|session funnel/i, paths: ['/sessionId'] },
    { id: 'contentItems', match: /content item|site listing/i, paths: ['/siteId', '/contentId'] },
    { id: 'stockLevels', match: /stock level/i, paths: ['/skuId'] },
    { id: 'reservations', match: /reservation|property availability/i, paths: ['/propertyId', '/reservationId'] },
    { id: 'orderLines', match: /line item|order lines/i, paths: ['/orderId'] },
    { id: 'userProfile', match: /user profile|social user|chat user/i, paths: ['/userId'] },
    { id: 'customerRecord', match: /customer record|customer entity/i, paths: ['/customerId'] },
    { id: 'multiTenant', match: /tenant|organization|saas|multi-tenant|project/i, paths: ['/tenantId', '/id'] },
    { id: 'fallback', paths: ['/id'] },
];

const SCENARIO_IDS = ['multiTenant', 'iot', 'productCatalog', 'chatMessages', 'orders', 'inventoryMovements'] as const;

const ruleKey = (id: RuleId, field: 'tag1' | 'tag2' | 'tag3' | 'why' | 'watch'): StringKey =>
    `partitionKeyAdvisor.rules.${id}.${field}` as StringKey;

const toRecommendation = (rule: AdvisorRule, t: Translate): PartitionKeyRecommendation => ({
    paths: [...rule.paths],
    tags: [t(ruleKey(rule.id, 'tag1')), t(ruleKey(rule.id, 'tag2')), t(ruleKey(rule.id, 'tag3'))],
    why: t(ruleKey(rule.id, 'why')),
    watchFor: t(ruleKey(rule.id, 'watch')),
});

/** Matches a workload description against the built-in rules; unmatched text falls back to `/id`. */
export const recommendPartitionKey = (
    description: string,
    t: Translate = createTranslator(),
): PartitionKeyRecommendation => {
    const rule = RULES.find((item) => !item.match || item.match.test(description)) ?? RULES[RULES.length - 1];
    return toRecommendation(rule, t);
};

/** The scenario chips shown in the Copilot pane ("Try a scenario"). */
export const getPartitionKeyAdvisorScenarios = (t: Translate = createTranslator()): PartitionKeyAdvisorScenario[] =>
    SCENARIO_IDS.map((id) => ({
        id,
        label: t(`partitionKeyAdvisor.scenarios.${id}.label` as StringKey),
        prompt: t(`partitionKeyAdvisor.scenarios.${id}.prompt` as StringKey),
    }));

const abortError = (): Error => {
    const error = new Error('The operation was aborted.');
    error.name = 'AbortError';
    return error;
};

/** Default provider: local, rule-based and offline. No text leaves the browser. */
export const createRuleBasedPartitionKeyAdvisor = (t: Translate = createTranslator()): PartitionKeyAdvisorProvider => ({
    recommend: (request, signal) =>
        signal.aborted ? Promise.reject(abortError()) : Promise.resolve(recommendPartitionKey(request.description, t)),
});
