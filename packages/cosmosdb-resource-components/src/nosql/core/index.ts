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
    HostContext,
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
} from './types/host.js';
export type {
    ContainerSpec,
    CreateContainerInput,
    CreateDatabaseInput,
    DeleteContainerInput,
    DeleteDatabaseInput,
} from './types/inputs.js';
export type {
    ContainerInfo,
    DatabaseInfo,
    FullTextAnalysisSpec,
    FullTextIndex,
    FullTextPath,
    FullTextPolicy,
    IndexingPath,
    IndexingPolicy,
    Offer,
    PartitionKey,
    UniqueKey,
    UniqueKeyPolicy,
    VectorEmbedding,
    VectorEmbeddingPolicy,
    VectorIndex,
    VectorIndexType,
} from './types/resources.js';
export {
    CreateResourceError,
    getErrorMessage,
    isCreateResourceError,
    isResourceOperationError,
    ResourceOperationError,
} from '../../shared/core/types/errors.js';
export type { CreateErrorCode, PartialCreateResult, ResourceErrorCode } from '../../shared/core/types/errors.js';

export { createTranslator, en, format, mergeStrings } from './strings/index.js';
export type { FormatValues, StringKey, StringOverrides, StringTable, Translate } from './strings/index.js';
export type { CoreStringKey, CoreTranslate } from '../../shared/core/strings/index.js';

export * from './logic/constants.js';
export {
    getDefaultAutoscaleThroughput,
    hasCapability,
    hasThroughputCap,
    isFullTextSearchPreviewFeaturesEnabled,
    isNoSqlAccount,
    isServerlessAccount,
    isSynapseLinkEnabled,
    isVectorSearchEnabled,
    toAccountSnapshot,
} from './logic/account.js';
export type { ArmDatabaseAccount } from './logic/account.js';
export * from './logic/fullText.js';
export * from './logic/partitionKey.js';
export * from './logic/partitionKeyAdvisor.js';
export * from './logic/partitionKeyAssessment.js';
export * from './logic/policies.js';
export * from './logic/quickstart.js';
export * from '../../shared/core/logic/pricing.js';
export * from '../../shared/core/logic/throughput.js';
export * from '../../shared/core/logic/throughputSummary.js';
export * from './logic/vector.js';

export * from './requests/builders.js';

export { ArmClient, parseRetryAfter } from '../../shared/core/arm/armClient.js';
export type { ArmClientMessageKey, ArmClientOptions, ArmClientTranslate } from '../../shared/core/arm/armClient.js';
export { createFetchHttpClient } from '../../shared/core/arm/httpClient.js';
export * from '../../shared/core/arm/urls.js';
export * from './arm/sqlUrls.js';

export { createResourceService, parseArmOffer, parseSdkOffer, resolveTransport } from './services/resourceService.js';
export type {
    ArmThroughputSettings,
    DeleteFeedbackOptions,
    DeleteSupport,
    ReadOptions,
    ResourceCoreService,
    ResourceService,
    WriteTransport,
} from './services/resourceService.js';

export * from './model/containerForm.js';
export * from '../../shared/core/model/databaseForm.js';
export * from '../../shared/core/model/messages.js';
