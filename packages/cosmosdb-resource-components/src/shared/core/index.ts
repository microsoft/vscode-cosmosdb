/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Internal barrel for code under src/shared. Not a public entry; `/nosql` and `/cassandra` re-export what they need.
// `export type *` is avoided because Data Explorer type-checks the emitted declarations with TypeScript 4.9.
export type { AccountCoordinates, AccountSnapshot, ApiKind, WorkloadType } from './types/account.js';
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
} from './types/host.js';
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
} from './types/resources.js';
export type { CreateDatabaseInput, DeleteContainerInput, DeleteDatabaseInput } from './types/inputs.js';
export {
    CreateResourceError,
    getErrorMessage,
    isCreateResourceError,
    isResourceOperationError,
    ResourceOperationError,
} from './types/errors.js';
export type { CreateErrorCode, PartialCreateResult, ResourceErrorCode } from './types/errors.js';
export * from './strings/index.js';
export * from './logic/constants.js';
export * from './logic/account.js';
export * from './logic/ids.js';
export * from './logic/pricing.js';
export * from './logic/throughput.js';
export * from './logic/throughputSummary.js';
export * from './logic/policies.js';
export * from './logic/partitionKey.js';
export * from './requests/builders.js';
export * from './arm/armClient.js';
export * from './arm/httpClient.js';
export * from './arm/urls.js';
export * from './services/resourceCore.js';
export * from './model/databaseForm.js';
export * from './model/messages.js';
export * from './packageInfo.js';
