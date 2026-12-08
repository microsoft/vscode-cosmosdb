/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type { AccountCoordinates, AccountSnapshot, ApiKind, WorkloadType } from '../../shared/core/types/account.js';
export type {
    ArmHttpClient,
    ArmHttpRequest,
    ArmHttpResponse,
    CreatedEvent,
    CredentialProvider,
    DataPlaneCredentialKind,
    DataPlaneTransport,
    DeletedEvent,
    DeleteResult,
    DeleteTarget,
    HostAuthType,
    HostContextBase,
    LroOptions,
    NotificationSink,
    ProgressHandle,
    SdkContainerRef,
    SdkContainerRequest,
    SdkDatabaseRequest,
    SdkOfferDefinition,
    SdkResourceRef,
    TelemetryEvent,
    TelemetryEventName,
    TelemetryPhase,
    TelemetrySink,
    TransportMode,
    TransportOptions,
} from '../../shared/core/types/host.js';
export type { HostContext } from './types/host.js';
export type {
    ContainerInfo,
    DatabaseInfo,
    FullTextIndex,
    IndexingPath,
    IndexingPolicy,
    Offer,
    PartitionKey,
    VectorIndex,
    VectorIndexType,
} from '../../shared/core/types/resources.js';
export type { CreateDatabaseInput, CreateGraphInput, DeleteDatabaseInput, DeleteGraphInput } from './types/inputs.js';
export { getErrorMessage, isResourceOperationError, ResourceOperationError } from '../../shared/core/types/errors.js';
export type { PartialCreateResult, ResourceErrorCode } from '../../shared/core/types/errors.js';

export { createTranslator, en, format, mergeStrings } from './strings/index.js';
export type { FormatValues, StringKey, StringOverrides, StringTable, Translate } from './strings/index.js';
export type { CoreStringKey, CoreTranslate } from '../../shared/core/strings/index.js';

export {
    AutoPilot,
    CapabilityNames,
    CollectionCreation,
    FreeTierLimits,
    Links,
    ManualThroughput,
} from '../../shared/core/logic/constants.js';
export {
    getDefaultAutoscaleThroughput,
    hasCapability,
    hasThroughputCap,
    isServerlessAccount,
} from '../../shared/core/logic/account.js';
export type { ArmDatabaseAccount } from '../../shared/core/logic/account.js';
export { isValidCosmosDbResourceId, VALID_COSMOS_DB_ID_INPUT_PATTERN } from '../../shared/core/logic/ids.js';
export { applyPartitionKeyInput, PARTITION_KEY_VERSION } from '../../shared/core/logic/partitionKey.js';
export { createAllPropertiesIndexedPolicy, createNoPropertiesIndexedPolicy } from '../../shared/core/logic/policies.js';
export { computeCostEstimate } from '../../shared/core/logic/pricing.js';
export type { CostEstimate } from '../../shared/core/logic/pricing.js';
export { checkThroughputCap, getThroughputRangeError } from '../../shared/core/logic/throughput.js';
export type { ThroughputCapResult, ThroughputSetting } from '../../shared/core/logic/throughput.js';
export {
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    getUpsellMessage,
} from '../../shared/core/model/messages.js';
export * from '../../shared/core/model/databaseForm.js';

export { isGremlinAccount, toGremlinAccountSnapshot } from './logic/account.js';
export {
    GRAPH_PARTITION_KEY_PATTERN,
    GRAPH_PARTITION_KEY_TITLE,
    RESERVED_GRAPH_PARTITION_KEYS,
} from './logic/constants.js';
export { buildGraphPartitionKey, isReservedGraphPartitionKey } from './logic/partitionKey.js';
export { QuickstartDefaults } from './logic/quickstart.js';
export { buildArmCreateGraphBody, buildSdkCreateGraphBodies } from './requests/builders.js';
export type { ArmGremlinGraphCreateUpdateParameters, ArmGremlinGraphResource } from './requests/builders.js';
export { buildArmCreateDatabaseBody, buildSdkCreateDatabaseBody } from '../../shared/core/requests/builders.js';
export type { ArmCreateUpdateOptions, ArmDatabaseCreateUpdateParameters } from '../../shared/core/requests/builders.js';

export { ArmClient, parseRetryAfter } from '../../shared/core/arm/armClient.js';
export type { ArmClientOptions } from '../../shared/core/arm/armClient.js';
export { createFetchHttpClient } from '../../shared/core/arm/httpClient.js';
export { DEFAULT_ARM_API_VERSION, DEFAULT_ARM_ENDPOINT } from '../../shared/core/arm/urls.js';
export * from './arm/gremlinUrls.js';

export { createGremlinService, gremlinResourceKind, resolveTransport } from './services/gremlinService.js';
export type { GremlinService } from './services/gremlinService.js';
export type {
    DeleteFeedbackOptions,
    DeleteSupport,
    ReadOptions,
    ResourceCoreService,
    ResourceKind,
    WriteTransport,
} from '../../shared/core/services/resourceCore.js';

export * from './model/graphForm.js';
