/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type CosmosDBManagementClient, type DatabaseAccountGetResults } from '@azure/arm-cosmosdb';
import { type MonitorClient } from '@azure/arm-monitor';
import {
    getSqlInventoryDetails,
    type InventoryContainerRow,
    type InventoryThroughputOffer,
    type ThroughputMode,
} from '../inventory';
import { captureReadDiagnostics, readRequest } from '../readDiagnostics';
import { getContainerCreatedAt, getKnownResourceAgeDays, getSystemCreatedAt } from '../resourceAge';
import { classifyUnavailable, containerKey, parseMonitorTimestamp } from '../shared';
import { DAY } from '../units';
import { configurationFailures, offerScope } from './core/helpers';
import { type ModeComparison } from './core/modeComparison';
import { summarizeRequestStatuses } from './core/requestMetrics';
import { DIAGNOSTIC_POLICY } from './core/thresholds';
import { throughputHistory, type HourlyThroughputHistory } from './core/throughputHistory';
import {
    type AccountConfigInput,
    type ContainerStorageInput,
    type ContainerStorageHistory,
    type CrossPartitionInput,
    type ConsistencyReadRuInput,
    type CostFailureKind,
    type CostSourceStatus,
    type DerivedAdvisory,
    type DerivedAdvisoryRule,
    type DerivedAdvisoryThresholds,
    type DerivedObservation,
    type DetectorCoverage,
    type IdleContainerInput,
    type IndexingUsageInput,
    type LogsSourceStatus,
    type LogicalStorageEvidence,
    type MetricSourceStatus,
    type ScopedCapacityThrottling,
    type PartitionMergeInput,
    type PartitionSaturationInput,
    type ServerlessThrottlingInput,
    type SharedThroughputInput,
    type UncontrolledIngestionInput,
} from './core/types';
import { enrichAdvisoryCosts } from './costEstimates';
import { completeDetectorCoverage } from './coverage';
import { expensiveConsistencyDetector } from './detectors/ExpensiveConsistencyDetector';
import { throttlingByOperationDetector } from './detectors/ThrottlingByOperationDetector';
import { analyzeDerivedAdvisories } from './engine';
import { classifyCostFailure, MULTI_WRITE_METER, throughputMeter, type CostContext } from './fetchers/costManagement';
import { getAdvisoryLogExports } from './fetchers/diagnosticSettings';
import {
    getIndexingBatch,
    indexingGroups,
    INDEXING_METRICS,
    INDEXING_RECOVERY_LIMIT,
    latestPairedIndexingSizes,
    validIndexingIdentity,
} from './fetchers/indexingBatch';
import {
    fetchConsistencyReadRu,
    fetchCrossPartitionShapes,
    fetchIngestionIntervals,
    fetchLogicalStorage,
    fetchSharedThroughputTraffic,
    fetchSharedTrafficIntervals,
    fetchUncontrolledIngestion,
    logWindow,
    probeCdbLogs,
    requestLogEvidence,
    requestLogWindow,
    selectDataPlaneSource,
    type LogsQueryExecutor,
} from './fetchers/logs';
import { classifyLogsFailure, type LogsDiagnostic, type LogsDiagnosticReporter } from './fetchers/logsDiagnostics';
import {
    getAccountRequestStatusCounts,
    getAutoscaleUtilization,
    getContainerIdleEvidence,
    getContainerIndexingMetric,
    getContainerIndexingUsage,
    getContainerMergeStoragePeak,
    getContainerPartitionCount,
    getContainerStorageHistory,
    getOfferRequestHours,
    getServerlessRequestCounts,
    getThrottledOperationCounts,
    readOfferHourlyHistory,
} from './fetchers/metrics';
import { getRegionalPartitionEvidence, partitionCoverage } from './fetchers/partitionEvidence';
import {
    compareServerlessPrices,
    readServerlessConsumption,
    serverlessEligibility,
    type ServerlessEconomics,
} from './fetchers/serverlessEconomics';

// ─── Server-side orchestration ──────────────────────────────────────────────────

const METRIC_BATCH_SIZE = 5;
const AGE_GATED_RULES: readonly DerivedAdvisoryRule[] = [
    'OverProvisioning',
    'AutoscaleCandidate',
    'IdleContainer',
    'AutoscaleMaxOverProvisioned',
    'AutoscaleToManualCandidate',
];

const INVENTORY_DEPENDENT_RULES: readonly DerivedAdvisoryRule[] = [
    'OverProvisioning',
    'AutoscaleCandidate',
    'IdleContainer',
    'SustainedThrottlingInRegion',
    'HotPartitionRisk',
    'PartitionMergeCandidate',
    'AutoscaleMaxOverProvisioned',
    'AutoscaleToManualCandidate',
    'StorageGrowthRisk',
    'StorageSkewRisk',
    'IndexingCostRisk',
    'ServerlessThrottling',
    'CrossPartitionQuery',
    'ShardKeyMisalignment',
    'UncontrolledIngestion',
    'SharedThroughputStarvation',
] as const;

interface CollectResult<T> {
    value?: T;
    reason?: MetricSourceStatus['failures'][number]['reason'];
    failures: readonly MetricSourceStatus['failures'][number]['reason'][];
}

/** Everything {@link collectDerivedAdvisories} needs, gathered by the router as data preparation. */
export interface CollectDerivedAdvisoriesParams {
    monitorClient: MonitorClient;
    cosmosClient: CosmosDBManagementClient;
    accountId: string;
    resourceGroup: string;
    accountName: string;
    isServerless: boolean;
    advisoryThresholds: DerivedAdvisoryThresholds;
    /** Previously read account state can rule out Serverless, but cannot establish eligibility after a failed refresh. */
    accountSnapshot?: DatabaseAccountGetResults;
    /** Account-level ARM configuration for the config-only advisories (DX-016 / DX-008). */
    accountConfig?: AccountConfigInput;
    /**
     * Data-plane Log Analytics client for the Tier-2 log-based advisories (DX-002/003/007/010). Absent when the
     * client could not be acquired — the collector then reports Tier-2 as unavailable while still returning
     * Tier-1 advisories. A known acquisition cause takes precedence over the generic `noData` fallback.
     */
    logsClient?: LogsQueryExecutor;
    /** Known acquisition cause; preserves sign-in/access guidance without forwarding SDK errors. */
    logsClientFailure?: Pick<LogsDiagnostic, 'kind' | 'reason'>;
    /** Sanitized Log Analytics failures for the local Output channel, not telemetry. */
    onLogsDiagnostic?: LogsDiagnosticReporter;
    /** Existing ARM cloud/subscription context for optional read-only financial enrichment. */
    costContext?: CostContext;
}

/** What {@link collectDerivedAdvisories} returns: the fired advisories plus the Tier-2 (Log Analytics) coverage status. */
export interface CollectedDerivedAdvisories {
    advisories: DerivedAdvisory[];
    logSource: LogsSourceStatus;
    metricSource: MetricSourceStatus;
    costSource?: CostSourceStatus;
    detectorCoverage: DetectorCoverage[];
    capacityThrottling?: ScopedCapacityThrottling[];
    observations?: DerivedObservation[];
}

/** The Tier-2 inputs gathered from Log Analytics plus the coverage status the card surfaces. */
interface Tier2Logs {
    crossPartition: CrossPartitionInput[];
    ingestion: UncontrolledIngestionInput[];
    sharedThroughput: SharedThroughputInput[];
    consistencyReadRu?: ConsistencyReadRuInput;
    logSource: LogsSourceStatus;
}

type LogFailure = NonNullable<LogsSourceStatus['failures']>[number];

interface LogicalStorageRead {
    forScope: (databaseId: string, containerId: string) => LogicalStorageEvidence;
    failure?: LogFailure;
    blockedByClient?: true;
}

function addMetricFailure(
    failures: MetricSourceStatus['failures'],
    rule: DerivedAdvisoryRule,
    reason: MetricSourceStatus['failures'][number]['reason'],
    scope?: string,
): void {
    if (!failures.some((failure) => failure.rule === rule && failure.scope === scope && failure.reason === reason)) {
        failures.push({ rule, scope, reason });
    }
}

async function mapInBatches<TItem, TResult>(
    items: readonly TItem[],
    worker: (item: TItem, index: number) => Promise<TResult>,
    batchSize = METRIC_BATCH_SIZE,
): Promise<TResult[]> {
    const results: TResult[] = [];
    for (let start = 0; start < items.length; start += batchSize) {
        const batch = items.slice(start, start + batchSize);
        results.push(...(await Promise.all(batch.map((item, index) => worker(item, start + index)))));
    }
    return results;
}

async function capture<T>(
    work: () => Promise<T>,
    costFailureFor?: (error: unknown) => CostFailureKind,
): Promise<CollectResult<T> & { costFailure?: CostFailureKind }> {
    const captured = await captureReadDiagnostics(async () => {
        try {
            return { value: await work() };
        } catch (error) {
            return { reason: classifyUnavailable(error), costFailure: costFailureFor?.(error) };
        }
    });

    return { ...captured.result, failures: captured.diagnostics.map(({ reason }) => reason) };
}

async function collectLogicalStorage(
    enabled: boolean | undefined,
    accountId: string,
    now: number,
    logs: LogsQueryExecutor | undefined,
    onDiagnostic?: LogsDiagnosticReporter,
): Promise<LogicalStorageRead> {
    if (enabled === undefined) {
        return { forScope: () => ({ state: 'unknown' }) };
    }
    if (!enabled) {
        return { forScope: () => ({ state: 'disabled' }) };
    }
    if (!logs) {
        return {
            forScope: () => ({ state: 'unavailable' }),
            blockedByClient: true,
        };
    }
    try {
        const samples = await fetchLogicalStorage(logs, accountId, now, onDiagnostic);

        return {
            forScope: (databaseId, containerId) => {
                const sample = samples.get(containerKey(databaseId, containerId));

                return sample ? { state: 'sample', sample, observationEnd: now } : { state: 'noSamples' };
            },
        };
    } catch (error) {
        return {
            forScope: () => ({ state: 'unavailable' }),
            failure: { operation: 'logicalStorage', ...classifyLogsFailure(error) },
        };
    }
}

function isDedicatedContainerOffer(row: InventoryContainerRow): boolean {
    return row.offerLevel === 'container' && row.throughputRU !== undefined && row.throughputRU > 0;
}

function isServerlessContainer(row: InventoryContainerRow): boolean {
    return row.throughputMode === 'serverless';
}

function scopeOf(row: { databaseId: string; containerId?: string }): string {
    return offerScope(row);
}

function rowAgeDays(row: InventoryContainerRow, accountCreatedAt: string | undefined, now: number): number | undefined {
    return getKnownResourceAgeDays(row.resourceCreatedAt ?? row.offerCreatedAt, accountCreatedAt, now);
}

/**
 * Gathers the telemetry the derived-advisory rules need — authoritative offer inventory, per-offer/manual RU history,
 * per-container partition/storage signals, account-level serverless shape, and Tier-2 Log Analytics evidence — then
 * runs {@link analyzeDerivedAdvisories}. Failures degrade to per-rule coverage rather than blanking config-only checks.
 */
export async function collectDerivedAdvisories(
    params: CollectDerivedAdvisoriesParams,
): Promise<CollectedDerivedAdvisories> {
    const {
        monitorClient,
        cosmosClient,
        accountId,
        resourceGroup,
        accountName,
        isServerless,
        advisoryThresholds,
        accountConfig,
        logsClient,
    } = params;

    const now = Date.now();
    const effectiveAccountConfig = accountConfig && { ...accountConfig, isServerless };
    const costContext = params.costContext;
    const billingMeter = costContext && throughputMeter(costContext);
    const regions = costContext?.locationNames ?? [];
    const scaling = accountConfig?.perRegionPerPartitionAutoscaleEnabled;
    const zoneStatus =
        costContext?.zoneRedundancyByLocation ??
        (regions.length === 1 && costContext?.zoneRedundantRegionCount !== undefined
            ? [costContext.zoneRedundantRegionCount === 1]
            : []);
    const multiWrite = billingMeter === MULTI_WRITE_METER;
    const comparisonTerms =
        billingMeter &&
        (regions.length === 1 || scaling !== undefined) &&
        (multiWrite || (zoneStatus.length === regions.length && zoneStatus.every((zone) => typeof zone === 'boolean')))
            ? {
                  manualFactors: regions.map((_, i) => (!multiWrite && zoneStatus[i] ? 1.25 : 1)),
                  autoscaleFactor: multiWrite ? 1 : 1.5,
                  modelGlobalPeak: false,
              }
            : undefined;
    const emptyHistory = () => throughputHistory(now, []);
    async function compareOffer(
        row: InventoryThroughputOffer,
        history: HourlyThroughputHistory,
        createdAt: number | undefined,
        manual: boolean,
    ): Promise<ModeComparison | undefined> {
        const { databaseId, containerId, throughputRU: capacity } = row;
        if (!containerId || !costContext) {
            return undefined;
        }
        if (!comparisonTerms) {
            return { regions: [history] };
        }
        const offer = { databaseId, containerId, now, createdAt, capacity };
        const regionalHistories = await mapInBatches(regions, async (region) => {
            if (regions.length === 1 && (manual || scaling !== false)) {
                return history;
            }
            const evidenceRegion = regions.length === 1 ? undefined : region;
            const result = await capture(() =>
                manual || scaling === false
                    ? readOfferHourlyHistory(
                          monitorClient,
                          accountId,
                          manual ? 'NormalizedRUConsumption' : 'ProvisionedThroughput',
                          offer,
                          evidenceRegion,
                      )
                    : getAutoscaleUtilization(monitorClient, accountId, databaseId, containerId, capacity, {
                          now,
                          createdAt,
                          region: evidenceRegion,
                      }).then((result) => result.hourlyHistory),
            );
            const value = result.value;
            if (!value) {
                recordMetricFailure(manual ? 'AutoscaleCandidate' : 'AutoscaleToManualCandidate', result, scopeOf(row));
            }
            return value ?? emptyHistory();
        });
        return {
            regions: regionalHistories,
            terms: { ...comparisonTerms, modelGlobalPeak: manual && scaling === false },
        };
    }
    const metricFailures: MetricSourceStatus['failures'] = [];
    const ageFailures: MetricSourceStatus['failures'] = [];
    const metricCoverageFailures: MetricSourceStatus['failures'] = [];
    const accountReadPromise = capture(() =>
        readRequest('account', 'databaseAccounts.get', () =>
            cosmosClient.databaseAccounts.get(resourceGroup, accountName),
        ),
    );
    const accountRequestsPromise = capture(() => getAccountRequestStatusCounts(monitorClient, accountId, now));

    function recordMetricFailure(
        rule: DerivedAdvisoryRule,
        read: CollectResult<unknown>,
        scope?: string,
        reason = read.reason ?? 'noData',
        required = true,
    ): void {
        addMetricFailure(metricFailures, rule, reason, scope);
        if (required) {
            const reasons = [...read.failures, ...(read.reason ? [read.reason] : [])];
            if (reason !== 'noData') {
                reasons.push(reason);
            }
            for (const failure of reasons) {
                addMetricFailure(metricCoverageFailures, rule, failure, scope);
            }
        }
    }

    let rows: InventoryContainerRow[] = [];
    let offers: InventoryThroughputOffer[] = [];
    const inventory = await capture(
        () => getSqlInventoryDetails(cosmosClient, resourceGroup, accountName, isServerless),
        classifyCostFailure,
    );
    if (inventory.value) {
        rows = inventory.value.rows;
        offers = inventory.value.offers;
    } else if (inventory.reason) {
        for (const rule of INVENTORY_DEPENDENT_RULES) {
            recordMetricFailure(rule, inventory);
        }
    }

    const accountCreation = await accountReadPromise;
    const accountCreatedAt = getSystemCreatedAt(accountCreation.value);
    const dedicatedTargets = rows.filter(isDedicatedContainerOffer);
    if (accountCreation.reason && offers.length > 0) {
        for (const rule of AGE_GATED_RULES) {
            if (rule !== 'IdleContainer') {
                addMetricFailure(ageFailures, rule, accountCreation.reason);
            }
        }
    }
    await mapInBatches(
        dedicatedTargets.filter((row) => !row.resourceCreatedAt),
        async (row) => {
            const creation = await capture(() =>
                getContainerCreatedAt(monitorClient, accountId, row.databaseId, row.containerId, now),
            );
            if (creation.reason) {
                for (const rule of AGE_GATED_RULES) {
                    addMetricFailure(ageFailures, rule, creation.reason, scopeOf(row));
                }
            } else if (creation.value) {
                row.resourceCreatedAt = creation.value;
            }
        },
    );
    const uniqueOffers = new Map<string, InventoryThroughputOffer>();
    const invalidOfferScopes = new Set<string>();
    for (const offer of offers) {
        const scope = scopeOf(offer);
        if (
            !Number.isFinite(offer.throughputRU) ||
            offer.throughputRU <= 0 ||
            uniqueOffers.has(scope) ||
            invalidOfferScopes.has(scope)
        ) {
            uniqueOffers.delete(scope);
            invalidOfferScopes.add(scope);
            for (const rule of AGE_GATED_RULES) {
                addMetricFailure(metricFailures, rule, 'noData', scope);
            }
            continue;
        }
        uniqueOffers.set(scope, offer);
    }
    const offerTargets = [...uniqueOffers.values()];
    const manualTargets = offerTargets.filter((offer) => offer.offerThroughputMode === 'manual');
    const autoscaleTargets = offerTargets.filter((offer) => offer.offerThroughputMode === 'autoscale');
    const inventoryTargetsKnown =
        inventory.value?.throughputInventoryComplete === true && invalidOfferScopes.size === 0;
    const hasVerifiedAutoscaleOffer = autoscaleTargets.length > 0 ? true : inventoryTargetsKnown ? false : undefined;
    metricFailures.push(...configurationFailures(effectiveAccountConfig, hasVerifiedAutoscaleOffer, inventory.reason));
    const serverlessTargets = rows.filter(isServerlessContainer);
    const storageGrowthTargets = [
        ...offerTargets.flatMap(({ databaseId, containerId }) =>
            containerId === undefined ? [] : [{ databaseId, containerId }],
        ),
        ...serverlessTargets,
    ];
    const logTargets = rows.filter((row) => isDedicatedContainerOffer(row) || isServerlessContainer(row));
    const logExports =
        dedicatedTargets.length || (logsClient && logTargets.length)
            ? capture(() => getAdvisoryLogExports(monitorClient, accountId, now))
            : undefined;
    const rowsByScope = new Map(rows.map((row) => [scopeOf(row), row]));
    const sharedMembersByDatabase = new Map<string, Set<string>>();
    const uncertainSharedDatabases = new Set<string>();

    for (const row of rows) {
        if (
            !row.containerId ||
            row.offerLevel === undefined ||
            row.offerLevel === 'none' ||
            (row.offerLevel === 'container' && !uniqueOffers.has(scopeOf(row)))
        ) {
            uncertainSharedDatabases.add(row.databaseId);
        }
        if (row.offerLevel === 'database') {
            const members = sharedMembersByDatabase.get(row.databaseId) ?? new Set<string>();
            members.add(row.containerId);
            sharedMembersByDatabase.set(row.databaseId, members);
        }
    }
    const verifiedSharedMembers = new Map(
        offerTargets
            .filter(
                (offer) =>
                    offer.offerLevel === 'database' &&
                    offer.databaseId &&
                    !uncertainSharedDatabases.has(offer.databaseId),
            )
            .map(({ databaseId }) => [databaseId, [...(sharedMembersByDatabase.get(databaseId) ?? [])]] as const),
    );
    const sharedContainerIds = (offer: InventoryThroughputOffer): string[] | undefined =>
        offer.offerLevel === 'database' ? [...(sharedMembersByDatabase.get(offer.databaseId) ?? [])] : undefined;
    const offerAgeDays = (offer: InventoryThroughputOffer): number | undefined =>
        getKnownResourceAgeDays(
            rowsByScope.get(scopeOf(offer))?.resourceCreatedAt ?? offer.resourceCreatedAt,
            accountCreatedAt,
            now,
        );
    const idleResourceAgeDays = (offer: InventoryThroughputOffer): number | undefined => {
        const { bucketMs } = DIAGNOSTIC_POLICY.idle.observation;
        const closedEnd = Math.floor(now / bucketMs) * bucketMs;
        const createdAge = getKnownResourceAgeDays(offer.resourceCreatedAt, undefined, closedEnd);
        if (createdAge !== undefined) {
            return createdAge;
        }
        const existenceAge = getKnownResourceAgeDays(offer.resourceExistedAt, undefined, closedEnd);
        if (existenceAge !== undefined && existenceAge >= DIAGNOSTIC_POLICY.idle.minResourceAgeDays) {
            return existenceAge;
        }
        // The container lookup can return a retained write, not necessarily a creation event.
        return offer.offerLevel === 'container'
            ? getKnownResourceAgeDays(rowsByScope.get(scopeOf(offer))?.resourceCreatedAt, undefined, closedEnd)
            : undefined;
    };
    const scopeProvisionedRuTotal = inventoryTargetsKnown
        ? offerTargets.reduce<number | undefined>((sum, offer) => (sum ?? 0) + offer.throughputRU, undefined)
        : undefined;
    if (!isServerless && scopeProvisionedRuTotal === undefined) {
        recordMetricFailure('ReservedCapacityCandidate', inventory, undefined, inventory.reason ?? 'noData');
    }

    const statusResult = await accountRequestsPromise;
    const accountResponseHours = statusResult.value ?? [];
    const hourlyStatuses = accountResponseHours.map(({ counts }) => summarizeRequestStatuses(counts));
    const operationResult = hourlyStatuses.some(({ totalThrottled }) => totalThrottled > 0)
        ? await capture(() => getThrottledOperationCounts(monitorClient, accountId, now))
        : undefined;
    if (!hourlyStatuses.some(({ totalRequests }) => Number.isSafeInteger(totalRequests) && totalRequests > 0)) {
        for (const rule of ['NonThrottlingErrors', 'ThrottlingByOperation'] as const) {
            recordMetricFailure(rule, statusResult);
        }
    } else if (
        operationResult &&
        throttlingByOperationDetector
            .evaluateHours(accountResponseHours, operationResult.value)
            .some(({ rootCause }) => rootCause === 'insufficient_data')
    ) {
        recordMetricFailure('ThrottlingByOperation', operationResult);
    }
    if (accountResponseHours.some(({ incomplete }) => incomplete)) {
        recordMetricFailure('NonThrottlingErrors', statusResult);
    }

    const saturationObservation = DIAGNOSTIC_POLICY.partitionSaturation.observation;
    const storageSkewObservation = DIAGNOSTIC_POLICY.storageSkew.observation;

    const manualThroughput = (
        await mapInBatches(manualTargets, async (row) => {
            const createdAt = parseMonitorTimestamp(
                row.resourceCreatedAt ?? rowsByScope.get(scopeOf(row))?.resourceCreatedAt,
            );
            const result = await capture(() =>
                readOfferHourlyHistory(monitorClient, accountId, 'NormalizedRUConsumption', {
                    databaseId: row.databaseId,
                    containerId: row.containerId,
                    capacity: row.throughputRU,
                    now,
                    createdAt,
                }),
            );
            const history = result.value ?? emptyHistory();
            return { row, result, history, modeComparison: await compareOffer(row, history, createdAt, true) };
        })
    ).flatMap(({ row, result, history, modeComparison }) => {
        const scope = scopeOf(row);
        const ruPercents = [...history.percentByHour.values()];
        if (!ruPercents.length) {
            recordMetricFailure('OverProvisioning', result, scope);
            recordMetricFailure('AutoscaleCandidate', result, scope);
            if (!modeComparison?.regions.some((region) => region.percentByHour.size)) {
                return [];
            }
        }
        return row.throughputRU === undefined
            ? []
            : [
                  {
                      databaseId: row.databaseId,
                      containerId: row.containerId,
                      ruPercents,
                      hourlyHistory: history,
                      modeComparison,
                      peakPercent: ruPercents.length ? Math.max(...ruPercents) : undefined,
                      provisionedRu: row.throughputRU,
                      resourceAgeDays: offerAgeDays(row),
                  },
              ];
    });

    const idleContainers: IdleContainerInput[] = (
        await mapInBatches(offerTargets, async (row) => ({
            row,
            result: await capture(() =>
                getContainerIdleEvidence(
                    monitorClient,
                    accountId,
                    row.databaseId,
                    row.containerId,
                    now,
                    sharedContainerIds(row),
                ),
            ),
        }))
    ).flatMap(({ row, result }) => {
        const resourceAgeDays = idleResourceAgeDays(row);
        if (result.value?.peakRuPerBucket === undefined) {
            recordMetricFailure('IdleContainer', result, scopeOf(row));
            if (result.reason) {
                return [];
            }
        } else if (resourceAgeDays === undefined) {
            if (row.malformedCreationTime) {
                metricFailures.push({
                    rule: 'IdleContainer',
                    reason: 'noData',
                    scope: scopeOf(row),
                    detail: 'invalidResourceCreationTime',
                });
            } else {
                addMetricFailure(metricFailures, 'IdleContainer', 'noData', scopeOf(row));
            }
        }
        return [
            {
                databaseId: row.databaseId,
                containerId: row.containerId,
                ...result.value,
                completeZeroWindow:
                    result.value?.completeZeroWindow === true &&
                    (row.offerLevel !== 'database' || verifiedSharedMembers.has(row.databaseId)),
                throughputMode: row.throughputMode,
                provisionedRu: row.throughputRU,
                resourceAgeDays,
            },
        ];
    });

    const indexingInput = (row: InventoryContainerRow): IndexingUsageInput => ({
        databaseId: row.databaseId,
        containerId: row.containerId,
        userExcludedPathCount: row.userExcludedPathCount,
        indexingMode: row.indexingMode,
    });
    const indexing: IndexingUsageInput[] = [];
    const indexingTargets = rows.filter((row) => {
        if (row.indexingMode.toLowerCase() === 'none') {
            indexing.push(indexingInput(row));
            return false;
        }
        if (!validIndexingIdentity(row.databaseId) || !validIndexingIdentity(row.containerId)) {
            addMetricFailure(metricFailures, 'IndexingCostRisk', 'noData', scopeOf(row));
            return false;
        }
        return true;
    });
    let remainingRecovery = INDEXING_RECOVERY_LIMIT;
    let indexingRejected: CollectResult<never> | undefined;
    const readIndexing = <T>(work: () => Promise<T>): Promise<CollectResult<T>> =>
        capture(async () => {
            try {
                return await work();
            } catch (error) {
                const status =
                    error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
                if (status === 401 || status === 403 || status === 429) {
                    indexingRejected = { reason: classifyUnavailable(error), failures: [] };
                    remainingRecovery = 0;
                }
                throw error;
            }
        });
    const groups = indexingGroups(indexingTargets);
    for (let offset = 0; offset < groups.length; offset += 4) {
        const reads = await Promise.all(
            groups.slice(offset, offset + 4).map(async (group) => {
                if (indexingRejected) {
                    return { group, skipped: indexingRejected };
                }
                const [row] = group;
                if (group.length === 1) {
                    const exact = await readIndexing(() =>
                        getContainerIndexingUsage(monitorClient, accountId, row.databaseId, row.containerId, now),
                    );
                    return { group, exact };
                }
                const batch = await readIndexing(() =>
                    getIndexingBatch(
                        monitorClient,
                        accountId,
                        row.databaseId,
                        group.map(({ containerId }) => containerId),
                        now,
                    ),
                );
                return { group, batch };
            }),
        );
        for (const { group, skipped, exact, batch } of reads) {
            const [first] = group;
            if (skipped) {
                for (const row of group) {
                    recordMetricFailure('IndexingCostRisk', skipped, scopeOf(row));
                    indexing.push(indexingInput(row));
                }
                continue;
            }
            if (exact) {
                const { indexUsageBytes, dataUsageBytes } = exact.value ?? {};
                if (
                    indexUsageBytes === undefined ||
                    !Number.isFinite(indexUsageBytes) ||
                    indexUsageBytes < 0 ||
                    dataUsageBytes === undefined ||
                    !Number.isFinite(dataUsageBytes) ||
                    dataUsageBytes <= 0
                ) {
                    recordMetricFailure('IndexingCostRisk', exact, scopeOf(first));
                } else {
                    indexing.push({ ...indexingInput(first), indexUsageBytes, dataUsageBytes });
                }
                continue;
            }
            if (!batch) {
                throw new Error('Expected an indexing read for every unskipped group.');
            }
            for (const row of group) {
                if (!batch.value) {
                    recordMetricFailure('IndexingCostRisk', batch, scopeOf(row));
                    indexing.push(indexingInput(row));
                    continue;
                }
                const histories = batch.value.get(row.containerId) ?? {};
                for (const metric of INDEXING_METRICS) {
                    if (!histories[metric]?.size && remainingRecovery > 0) {
                        remainingRecovery--;
                        const exact = await readIndexing(() =>
                            getContainerIndexingMetric(
                                monitorClient,
                                accountId,
                                row.databaseId,
                                row.containerId,
                                metric,
                                now,
                            ),
                        );
                        histories[metric] = exact.value;
                        if (exact.reason) {
                            recordMetricFailure('IndexingCostRisk', exact, scopeOf(row));
                            if (exact.reason === 'rbac') {
                                remainingRecovery = 0;
                            }
                        }
                    }
                }
                const sizes = latestPairedIndexingSizes(histories);
                if (
                    sizes.indexUsageBytes === undefined ||
                    sizes.dataUsageBytes === undefined ||
                    sizes.dataUsageBytes <= 0
                ) {
                    recordMetricFailure('IndexingCostRisk', indexingRejected ?? { failures: [] }, scopeOf(row));
                }
                indexing.push({
                    ...indexingInput(row),
                    ...sizes,
                });
            }
        }
    }

    const partitionCounts = await mapInBatches(dedicatedTargets, async (row) => ({
        row,
        count: await capture(() =>
            getContainerPartitionCount(monitorClient, accountId, row.databaseId, row.containerId, now),
        ),
    }));
    const configuredRegions =
        params.costContext?.locationNames ??
        (accountCreation.value?.locations ?? accountCreation.value?.readLocations ?? []).map(
            (location) => location.locationName ?? '',
        );
    const logicalStorage = dedicatedTargets.length
        ? logExports?.then(({ value }) =>
              collectLogicalStorage(value?.logicalStorage, accountId, now, logsClient, params.onLogsDiagnostic),
          )
        : undefined;
    const partitionSignals = await mapInBatches(offerTargets, async (row) => {
        const { containerId } = row;
        const createdAt = parseMonitorTimestamp(
            row.resourceCreatedAt ?? rowsByScope.get(scopeOf(row))?.resourceCreatedAt,
        );
        const [partition, throttle, skew] = await Promise.all([
            capture(() =>
                getRegionalPartitionEvidence(
                    monitorClient,
                    accountId,
                    'NormalizedRUConsumption',
                    saturationObservation,
                    createdAt === undefined ? row : { ...row, createdAt },
                    configuredRegions,
                    now,
                    true,
                ),
            ),
            capture(() =>
                getOfferRequestHours(
                    monitorClient,
                    accountId,
                    row.databaseId,
                    row.containerId ? [row.containerId] : (sharedContainerIds(row) ?? []),
                    now,
                ),
            ),
            containerId === undefined
                ? undefined
                : capture(() =>
                      getRegionalPartitionEvidence(
                          monitorClient,
                          accountId,
                          'PhysicalPartitionSizeInfo',
                          storageSkewObservation,
                          row,
                          configuredRegions,
                          now,
                      ),
                  ),
        ]);
        return { row, partition, throttle, skew };
    });

    const partitions: PartitionSaturationInput[] = [];
    const storageSkew: ContainerStorageInput[] = [];
    const incompletePartitionCoverage = new Set<DerivedAdvisoryRule>();
    const logical = await logicalStorage;
    for (const { row, partition, throttle, skew } of partitionSignals) {
        const scope = scopeOf(row);
        const ageDays = offerAgeDays(row);
        const regionalEvidence = partition.value ?? { regions: [] };
        if (!partitionCoverage(regionalEvidence).coverageComplete) {
            const topologyFailure = configuredRegions.length === 0 ? accountCreation.reason : undefined;
            for (const rule of ['SustainedThrottlingInRegion', 'HotPartitionRisk'] as const) {
                incompletePartitionCoverage.add(rule);
                recordMetricFailure(
                    rule,
                    partition,
                    scope,
                    partition.reason ?? partition.failures[0] ?? topologyFailure ?? 'noData',
                );
            }
        }
        if (throttle.reason || throttle.value?.some(({ incomplete }) => incomplete)) {
            recordMetricFailure('SustainedThrottlingInRegion', throttle, scope);
            recordMetricFailure('HotPartitionRisk', throttle, scope, throttle.reason ?? 'noData', false);
        }
        const input: PartitionSaturationInput = {
            databaseId: row.databaseId,
            containerId: row.containerId,
            regionalEvidence,
            hourlyPressure: { now, requests: throttle.value ?? [] },
            maxP99: 0,
            minP99: 0,
            partitionCount: 0,
            throughputMode: row.throughputMode,
            provisionedRu: row.throughputRU,
            resourceAgeDays: ageDays,
        };
        partitions.push(input);

        if (row.containerId === undefined || !skew) {
            continue;
        }

        const skewEvidence = skew.value ?? { regions: [] };
        if (!partitionCoverage(skewEvidence).coverageComplete) {
            incompletePartitionCoverage.add('StorageSkewRisk');
            recordMetricFailure('StorageSkewRisk', skew, scope, skew.reason ?? skew.failures[0] ?? 'noData');
        }
        storageSkew.push({
            databaseId: row.databaseId,
            containerId: row.containerId,
            partitions: [],
            resourceAgeDays: ageDays,
            regionalEvidence: skewEvidence,
            logicalStorage: logical?.forScope(row.databaseId, row.containerId),
        });
    }

    const storageHistories: ContainerStorageHistory[] = [];
    const growthReads = await mapInBatches(storageGrowthTargets, async (row) => ({
        row,
        growth: await capture(() =>
            getContainerStorageHistory(monitorClient, accountId, row.databaseId, row.containerId, now),
        ),
    }));

    for (const { row, growth } of growthReads) {
        if (!growth.value?.size) {
            recordMetricFailure('StorageGrowthRisk', growth, scopeOf(row));
        } else {
            storageHistories.push({
                databaseId: row.databaseId,
                containerId: row.containerId,
                hourlyBytes: growth.value,
                observationEnd: now,
            });
        }
    }

    const partitionMerges: PartitionMergeInput[] = (
        await mapInBatches(partitionCounts, async ({ row, count }) => ({
            row,
            count,
            storage: await capture(() =>
                getContainerMergeStoragePeak(monitorClient, accountId, row.databaseId, row.containerId, now),
            ),
        }))
    ).flatMap(({ row, count, storage }) => {
        const scope = scopeOf(row);
        if (count.value === undefined) {
            recordMetricFailure('PartitionMergeCandidate', count, scope);
        }
        if (storage.value === undefined) {
            recordMetricFailure(
                'PartitionMergeCandidate',
                storage,
                scope,
                storage.reason ?? 'noData',
                count.value !== 1,
            );
        }
        if (count.value === undefined) {
            return [];
        }
        return [
            {
                databaseId: row.databaseId,
                containerId: row.containerId,
                actualPartitions: count.value,
                provisionedRu: row.throughputRU,
                dataUsageBytes: storage.value,
                backupPolicy: accountConfig?.backupPolicy,
            },
        ];
    });

    // AutoscaledRU cannot establish the shared pool's provisioned level when the database also has dedicated offers.
    // Keep independently scoped reads for dedicated containers and shared-only databases.
    const databasesWithDedicatedOffers = new Set(
        rows.filter((row) => row.offerLevel === 'container').map((row) => row.databaseId),
    );
    const autoscaleUtilizations = (
        await mapInBatches(autoscaleTargets, async (row) => {
            const createdAt = parseMonitorTimestamp(
                row.resourceCreatedAt ?? rowsByScope.get(scopeOf(row))?.resourceCreatedAt,
            );
            const result =
                row.offerLevel === 'database' && databasesWithDedicatedOffers.has(row.databaseId)
                    ? { reason: 'noData' as const, failures: [] }
                    : await capture(() =>
                          getAutoscaleUtilization(
                              monitorClient,
                              accountId,
                              row.databaseId,
                              row.containerId,
                              row.throughputRU,
                              {
                                  now,
                                  createdAt,
                              },
                          ),
                      );
            const history = result.value?.hourlyHistory ?? emptyHistory();
            return { row, result, history, modeComparison: await compareOffer(row, history, createdAt, false) };
        })
    ).flatMap(({ row, result, history, modeComparison }) => {
        const scope = scopeOf(row);
        if (result.reason) {
            recordMetricFailure('AutoscaleMaxOverProvisioned', result, scope);
            recordMetricFailure('AutoscaleToManualCandidate', result, scope);
        } else if (result.failures.length) {
            recordMetricFailure('AutoscaleMaxOverProvisioned', result, scope, result.failures[0]);
            recordMetricFailure('AutoscaleToManualCandidate', result, scope, result.failures[0]);
        }
        if (!result.value || result.value.sampleCount === 0) {
            addMetricFailure(metricFailures, 'AutoscaleMaxOverProvisioned', 'noData', scope);
            addMetricFailure(metricFailures, 'AutoscaleToManualCandidate', 'noData', scope);
            if (!modeComparison) {
                return [];
            }
        }
        return [
            {
                databaseId: row.databaseId,
                containerId: row.containerId,
                peakPercent: result.value?.peakPercent ?? 0,
                avgPercent: result.value?.avgPercent ?? 0,
                sampleCount: result.value?.sampleCount ?? 0,
                hourlyHistory: history,
                modeComparison,
                configuredMaxRu: row.throughputRU,
                resourceAgeDays: offerAgeDays(row),
            },
        ];
    });

    const serverlessThrottling = (
        await mapInBatches(serverlessTargets, async (row) => ({
            row,
            result: await capture(() =>
                getServerlessRequestCounts(monitorClient, accountId, row.databaseId, row.containerId, now),
            ),
        }))
    ).flatMap(({ row, result }) => {
        const scope = scopeOf(row);
        if (result.reason) {
            recordMetricFailure('ServerlessThrottling', result, scope);
            return [];
        }
        if (result.value?.some(({ incomplete }) => incomplete)) {
            recordMetricFailure('ServerlessThrottling', result, scope);
        }
        return result.value
            ? [
                  {
                      databaseId: row.databaseId,
                      containerId: row.containerId,
                      hours: result.value,
                      observationEnd: now,
                  } satisfies ServerlessThrottlingInput,
              ]
            : [];
    });

    let compatibility = serverlessEligibility(
        accountCreation.value,
        accountConfig,
        isServerless,
        offers,
        inventoryTargetsKnown,
    );
    if (
        compatibility === 'eligibility_unverified' &&
        !accountCreation.value &&
        params.accountSnapshot &&
        serverlessEligibility(
            params.accountSnapshot,
            effectiveAccountConfig,
            isServerless,
            offers,
            inventoryTargetsKnown,
        ) === 'not_applicable'
    ) {
        compatibility = 'not_applicable';
    }
    let serverlessEconomics: ServerlessEconomics;
    let serverlessCostFailure: ReturnType<typeof classifyCostFailure> | undefined;
    if (compatibility !== 'compatible') {
        if (compatibility === 'eligibility_unverified') {
            for (const read of [accountCreation, inventory]) {
                if (read.reason) {
                    recordMetricFailure('ServerlessCandidate', read);
                }
            }
        }
        serverlessEconomics = { state: compatibility };
    } else {
        const read = await capture(() => readServerlessConsumption(monitorClient, accountId, now));
        if (!read.value) {
            recordMetricFailure('ServerlessCandidate', read);
            serverlessEconomics = { state: 'insufficient_data', observedRu: 0, measuredHours: 0, comparisonHours: 0 };
        } else {
            const { comparisonHours, measuredHours, observedRu, ...window } = read.value;
            const measured = { comparisonHours, measuredHours, observedRu };
            serverlessEconomics = {
                ...measured,
                state: !measuredHours
                    ? 'insufficient_data'
                    : comparisonHours < 720
                      ? 'incomplete_history'
                      : 'pricing_unavailable',
            };
            if (
                comparisonHours === 720 &&
                costContext &&
                regions.length === 1 &&
                costContext.zoneRedundantRegionCount === 0
            ) {
                try {
                    const bill = await compareServerlessPrices(cosmosClient, costContext, accountId, {
                        ...window,
                        ...measured,
                    });
                    if (bill) {
                        const favorable = bill.actual - bill.alternative > Math.max(1, bill.actual) * 1e-10;
                        serverlessEconomics = {
                            ...measured,
                            bill,
                            state: favorable ? 'serverless_candidate' : 'not_cheaper',
                        };
                    } else {
                        serverlessCostFailure = 'invalidData';
                    }
                } catch (error) {
                    serverlessCostFailure = classifyCostFailure(error);
                }
            }
        }
    }

    const logExportResult = await logExports;
    if (logTargets.length && logsClient && logExportResult?.reason) {
        recordMetricFailure('CrossPartitionQuery', logExportResult);
        recordMetricFailure('ShardKeyMisalignment', logExportResult);
    }

    const logs = await collectTier2Logs(
        logsClient,
        accountId,
        logTargets,
        offerTargets,
        params.onLogsDiagnostic,
        dedicatedTargets,
        rows.filter((row) => row.offerLevel === 'database'),
        effectiveAccountConfig !== undefined &&
            expensiveConsistencyDetector.evaluate(effectiveAccountConfig) !== undefined,
        params.logsClientFailure,
        {
            now,
            queryHistorySince: logExportResult?.value?.queryHistorySince,
            logicalStorageFailure: logical?.failure,
            verifiedSharedMembers,
            inventoryTargetsKnown,
        },
    );

    const observedDatabases = new Set(logs.sharedThroughput.map(({ databaseId }) => databaseId));

    for (const offer of offerTargets) {
        const members = verifiedSharedMembers.get(offer.databaseId);

        if (offer.offerLevel === 'database' && members?.length === 1 && !observedDatabases.has(offer.databaseId)) {
            logs.sharedThroughput.push({
                databaseId: offer.databaseId,
                sharedRu: offer.throughputRU,
                sharedContainerIds: members,
                collections: [],
                trafficIntervals: [],
            });
        }
    }

    const { advisories, detectorCoverage, capacityThrottling, observations } = analyzeDerivedAdvisories(
        {
            manualThroughput,
            serverlessThrottling,
            storageSkew,
            // Compatibility fields stay populated for older detectors, but the per-offer manual inputs above are the
            // authoritative parity path for DX-001 / DX-012.
            weeklyRuPercents: [],
            weeklyPeakPercent: undefined,
            hasManualThroughput: manualTargets.length > 0,
            manualProvisionedRuTotal:
                scopeProvisionedRuTotal === undefined
                    ? undefined
                    : manualTargets.reduce<number | undefined>((sum, row) => (sum ?? 0) + row.throughputRU, undefined),
            partitions,
            storage: [],
            storageHistories,
            indexing,
            idleContainers,
            partitionMerges,
            autoscaleUtilizations,
            hasVerifiedAutoscaleOffer,
            serverlessEconomics,
            scopeProvisionedRuTotal,
            manualRegionalCapacityRu:
                scopeProvisionedRuTotal !== undefined &&
                manualTargets.length > 0 &&
                manualTargets.length === offerTargets.length &&
                !isServerless
                    ? scopeProvisionedRuTotal
                    : undefined,
            accountConfig: effectiveAccountConfig,
            consistencyReadRu: logs.consistencyReadRu,
            accountResponseHours,
            accountThrottledOperationHours: operationResult?.value,
            crossPartition: logs.crossPartition,
            ingestion: logs.ingestion,
            sharedThroughput: logs.sharedThroughput,
        },
        advisoryThresholds,
    );

    if (ageFailures.length > 0) {
        const unknownOfferAges = new Set(
            offerTargets.filter((offer) => offerAgeDays(offer) === undefined).map(scopeOf),
        );
        const unknownIdleAges = new Set(
            offerTargets.filter((offer) => idleResourceAgeDays(offer) === undefined).map(scopeOf),
        );
        const unknownManualAges = new Set(manualTargets.map(scopeOf).filter((scope) => unknownOfferAges.has(scope)));
        const unknownAutoscaleAges = new Set(
            autoscaleTargets.map(scopeOf).filter((scope) => unknownOfferAges.has(scope)),
        );
        const unknownStorageAges = new Set(
            dedicatedTargets.filter((row) => rowAgeDays(row, accountCreatedAt, now) === undefined).map(scopeOf),
        );

        // Preserve source failures even when the target's timestamp or an account fallback supplies its age.
        for (const failure of ageFailures) {
            const unknownAges =
                failure.rule === 'StorageSkewRisk'
                    ? unknownStorageAges
                    : failure.rule === 'OverProvisioning' || failure.rule === 'AutoscaleCandidate'
                      ? unknownManualAges
                      : failure.rule === 'AutoscaleMaxOverProvisioned' || failure.rule === 'AutoscaleToManualCandidate'
                        ? unknownAutoscaleAges
                        : failure.rule === 'IdleContainer'
                          ? unknownIdleAges
                          : unknownOfferAges;
            const needsAge = failure.scope === undefined ? unknownAges.size > 0 : unknownAges.has(failure.scope);

            if (needsAge) {
                addMetricFailure(metricCoverageFailures, failure.rule, failure.reason, failure.scope);
            }
            addMetricFailure(metricFailures, failure.rule, failure.reason, failure.scope);
        }
    }

    const metricSource = { available: metricFailures.length === 0, failures: metricFailures };
    const targetCounts: Partial<Record<DerivedAdvisoryRule, number>> = {
        ServerlessCandidate: isServerless ? 0 : 1,
        ...(inventory.value && {
            IndexingCostRisk: rows.length,
        }),
        ...(inventoryTargetsKnown && {
            HotPartitionRisk: offerTargets.length,
            SustainedThrottlingInRegion: offerTargets.length,
            OverProvisioning: manualTargets.length,
            AutoscaleCandidate: manualTargets.length,
            IdleContainer: offerTargets.length,
            StorageGrowthRisk: storageGrowthTargets.length,
            StorageSkewRisk: offerTargets.filter((offer) => offer.containerId !== undefined).length,
            PartitionMergeCandidate: dedicatedTargets.length,
            AutoscaleMaxOverProvisioned: autoscaleTargets.length,
            AutoscaleToManualCandidate: autoscaleTargets.length,
            ServerlessThrottling: serverlessTargets.length,
            CrossPartitionQuery: logTargets.length,
            ShardKeyMisalignment: logTargets.length,
            UncontrolledIngestion: dedicatedTargets.length,
            SharedThroughputStarvation: offerTargets.filter((offer) => offer.offerLevel === 'database').length,
        }),
    };
    const enrichedCosts = await enrichAdvisoryCosts({
        advisories,
        observations,
        cosmosClient,
        monitorClient,
        context: params.costContext,
        accountId,
        inventoryRows: inventory.value?.rows,
        inventoryCostFailure: inventory.costFailure,
        now,
    });
    const costSource: CostSourceStatus | undefined = serverlessCostFailure
        ? {
              available: false,
              failures: [...(enrichedCosts?.failures ?? []), { operation: 'throughput', kind: serverlessCostFailure }],
          }
        : enrichedCosts;

    return {
        advisories,
        logSource: logs.logSource,
        metricSource,
        detectorCoverage: completeDetectorCoverage(detectorCoverage, {
            metricSource: { available: metricCoverageFailures.length === 0, failures: metricCoverageFailures },
            logSource: logs.logSource,
            logicalStorageBlockedByClient: logical?.blockedByClient,
            targetCounts,
            uncertainTargetRules: [
                ...incompletePartitionCoverage,
                ...(inventory.value && !inventoryTargetsKnown
                    ? INVENTORY_DEPENDENT_RULES.filter((rule) => rule !== 'IndexingCostRisk')
                    : []),
            ],
        }),
        ...(costSource && { costSource }),
        ...(capacityThrottling && { capacityThrottling }),
        ...(observations && { observations }),
    };
}

/**
 * Fetches the Tier-2 (Log Analytics) inputs for the dedicated/serverless containers and the database-level shared
 * throughput offers. Each required table is gated independently: missing query-runtime logs must not suppress
 * ingestion or shared-throughput checks. Failed queries are excluded from evaluation and recorded as partial coverage.
 */
export async function collectTier2Logs(
    logsClient: LogsQueryExecutor | undefined,
    accountId: string,
    scanTargets: readonly {
        databaseId: string;
        containerId: string;
        resourceCreatedAt?: string;
        resourceExistedAt?: string;
    }[],
    rows: readonly {
        databaseId: string;
        containerId?: string;
        throughputMode: ThroughputMode;
        throughputRU?: number;
        offerLevel?: 'database' | 'container' | 'none';
    }[],
    onDiagnostic?: LogsDiagnosticReporter,
    ingestionTargets: readonly { databaseId: string; containerId: string }[] = scanTargets,
    sharedMembers: readonly { databaseId: string; containerId: string }[] = [],
    includeConsistencyReadRu = false,
    clientFailure?: Pick<LogsDiagnostic, 'kind' | 'reason'>,
    queryReport?: {
        now: number;
        queryHistorySince?: number;
        logicalStorageFailure?: LogFailure;
        verifiedSharedMembers: ReadonlyMap<string, readonly string[]>;
        inventoryTargetsKnown: boolean;
    },
): Promise<Tier2Logs> {
    const empty = { crossPartition: [], ingestion: [], sharedThroughput: [] };
    const failures: LogFailure[] = queryReport?.logicalStorageFailure ? [queryReport.logicalStorageFailure] : [];
    const report = (diagnostic: LogsDiagnostic, blocksCoverage = true) => {
        const { operation, kind, reason } = diagnostic;

        if (
            blocksCoverage &&
            !failures.some(
                (failure) => failure.operation === operation && failure.kind === kind && failure.reason === reason,
            )
        ) {
            failures.push({ operation, kind, reason });
        }

        onDiagnostic?.(diagnostic);
    };
    const coverage = (): LogsSourceStatus => {
        if (failures.length === 0) {
            return { available: true };
        }
        const reason = failures.some((failure) => failure.reason === 'rbac')
            ? 'rbac'
            : failures.some((failure) => failure.reason === 'logAnalyticsDisabled')
              ? 'logAnalyticsDisabled'
              : 'noData';
        return { available: false, reason, failures };
    };
    if (!logsClient) {
        if (clientFailure) {
            failures.push({ operation: 'client', ...clientFailure });
            return { ...empty, logSource: coverage() };
        }
        report({
            operation: 'client',
            kind: 'clientUnavailable',
            reason: 'noData',
            codes: [],
            messages: ['The Log Analytics query client could not be acquired.'],
        });
        return { ...empty, logSource: coverage() };
    }

    const sharedDatabases = new Map<string, number>();
    for (const row of rows) {
        const isDatabaseOffer = row.offerLevel === 'database';
        if (isDatabaseOffer && row.throughputRU !== undefined) {
            sharedDatabases.set(row.databaseId, row.throughputRU);
        } else if (!row.offerLevel && row.throughputMode === 'shared' && !sharedDatabases.has(row.databaseId)) {
            sharedDatabases.set(row.databaseId, row.throughputRU ?? 0);
        }
    }

    const now = queryReport?.now ?? Date.now();
    const timespan = logWindow(now);
    const requestLogsOptional =
        queryReport?.inventoryTargetsKnown === true &&
        sharedDatabases.size > 0 &&
        ingestionTargets.length === 0 &&
        !includeConsistencyReadRu &&
        [...sharedDatabases.keys()].every(
            (databaseId) => queryReport.verifiedSharedMembers.get(databaseId)?.length === 1,
        );
    const [dataPlane, queryRuntime] = await Promise.all([
        selectDataPlaneSource(logsClient, accountId, timespan, (diagnostic) =>
            report(diagnostic, !requestLogsOptional),
        ),
        probeCdbLogs(logsClient, accountId, timespan, { onDiagnostic: report, table: 'CDBQueryRuntimeStatistics' }),
    ]);
    const dataPlaneSource = dataPlane?.source;
    const hasRequestData = dataPlane?.hasData === true;
    const hasQueryData = queryRuntime.available && queryRuntime.hasData;
    const dataPlaneTimespan = dataPlaneSource ? requestLogWindow(dataPlaneSource, now) : timespan;
    const emptyReadCharge: ConsistencyReadRuInput | undefined =
        includeConsistencyReadRu && dataPlaneSource && !hasRequestData
            ? {
                  ...requestLogEvidence(dataPlaneSource, dataPlaneTimespan),
                  status: 'noObservations',
                  readRequests: 0,
                  readRu: 0,
              }
            : undefined;

    const [crossPartitionResults, ingestionResults, sharedResults, consistencyReadRu] = await Promise.all([
        mapInBatches(hasQueryData ? scanTargets : [], async (row) => {
            const created = parseMonitorTimestamp(row.resourceCreatedAt);
            const existed = created ?? parseMonitorTimestamp(row.resourceExistedAt);
            const scopedTimespan =
                created !== undefined && created > timespan.startTime.getTime() && created < now
                    ? { ...timespan, startTime: new Date(created) }
                    : timespan;
            const input = await fetchCrossPartitionShapes(
                logsClient,
                accountId,
                row.databaseId,
                row.containerId,
                scopedTimespan,
                report,
                dataPlaneSource !== 'CDBDataPlaneRequests' || hasRequestData,
            ).catch(() => undefined);
            if (input && queryReport) {
                input.verifiedHistory =
                    existed !== undefined &&
                    existed <= now - DAY &&
                    queryReport.queryHistorySince !== undefined &&
                    queryReport.queryHistorySince <= now - DAY;
            }
            return input;
        }),
        mapInBatches(hasRequestData ? ingestionTargets : [], (row) =>
            (queryReport ? fetchIngestionIntervals : fetchUncontrolledIngestion)(
                logsClient,
                accountId,
                row.databaseId,
                row.containerId,
                dataPlaneTimespan,
                report,
                dataPlaneSource!,
            ).catch(() => undefined),
        ),
        mapInBatches(hasRequestData ? [...sharedDatabases] : [], ([databaseId, sharedRu]) => {
            const members = queryReport?.verifiedSharedMembers.get(databaseId);
            const args = [
                logsClient,
                accountId,
                databaseId,
                sharedRu,
                dataPlaneTimespan,
                (diagnostic: LogsDiagnostic) => report(diagnostic, members?.length !== 1),
                dataPlaneSource!,
            ] as const;

            return (
                queryReport ? fetchSharedTrafficIntervals(...args, members) : fetchSharedThroughputTraffic(...args)
            ).catch(() => undefined);
        }),
        includeConsistencyReadRu && dataPlaneSource && hasRequestData
            ? fetchConsistencyReadRu(logsClient, accountId, dataPlaneTimespan, report, dataPlaneSource).catch(
                  () => undefined,
              )
            : emptyReadCharge,
    ]);

    return {
        crossPartition: crossPartitionResults.filter((result): result is CrossPartitionInput => result !== undefined),
        ingestion: ingestionResults.filter((result): result is UncontrolledIngestionInput => result !== undefined),
        sharedThroughput: sharedResults
            .filter((result): result is SharedThroughputInput => result !== undefined)
            .map((result) => ({
                ...result,
                sharedContainerIds: queryReport
                    ? queryReport.verifiedSharedMembers.get(result.databaseId)
                    : sharedMembers
                          .filter((member) => member.databaseId === result.databaseId)
                          .map((member) => member.containerId),
                observationEnd: now,
            })),
        consistencyReadRu,
        logSource: coverage(),
    };
}
