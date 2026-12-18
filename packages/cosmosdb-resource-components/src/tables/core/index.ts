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
export type { HostContext, TablesDbHints, TablesTransportOptions } from './types/host.js';
export type {
    ContainerInfo,
    DatabaseInfo,
    IndexingPath,
    IndexingPolicy,
    Offer,
    PartitionKey,
} from '../../shared/core/types/resources.js';
export type { CreateTableInput, DeleteTableInput } from './types/inputs.js';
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
export { createAllPropertiesIndexedPolicy, createNoPropertiesIndexedPolicy } from '../../shared/core/logic/policies.js';
export { computeCostEstimate } from '../../shared/core/logic/pricing.js';
export type { CostEstimate } from '../../shared/core/logic/pricing.js';
export { checkThroughputCap, getThroughputRangeError, sumOfferThroughput } from '../../shared/core/logic/throughput.js';
export type { ThroughputCapResult, ThroughputSetting } from '../../shared/core/logic/throughput.js';
export {
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    getUpsellMessage,
} from '../../shared/core/model/messages.js';

export { isTablesAccount, toTablesAccountSnapshot } from './logic/account.js';
export { QuickstartDefaults } from './logic/quickstart.js';
export {
    createTablesPartitionKey,
    TABLES_DATABASE_ID,
    TABLES_MAX_THROUGHPUT,
    TABLES_PARTITION_KEY_PATH,
} from './logic/constants.js';
export { buildArmCreateTableBody, buildSdkCreateTableBodies } from './requests/builders.js';
export type { ArmTableCreateUpdateParameters } from './requests/builders.js';
export type { ArmCreateUpdateOptions } from '../../shared/core/requests/builders.js';

export { ArmClient, parseRetryAfter } from '../../shared/core/arm/armClient.js';
export type { ArmClientOptions } from '../../shared/core/arm/armClient.js';
export { createFetchHttpClient } from '../../shared/core/arm/httpClient.js';
export { DEFAULT_ARM_API_VERSION, DEFAULT_ARM_ENDPOINT } from '../../shared/core/arm/urls.js';
export * from './arm/tablesUrls.js';

export { createTablesService, resolveTransport } from './services/tablesService.js';
export type { ReadTablesOptions, TablesService, TablesSnapshot } from './services/tablesService.js';
export type {
    DeleteFeedbackOptions,
    DeleteSupport,
    ReadOptions,
    ResourceCoreService,
    ResourceKind,
    WriteTransport,
} from '../../shared/core/services/resourceCore.js';

export * from './model/tableForm.js';
