/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type HostContextBase } from '../../../shared/core/types/host.js';
import { type StringOverrides } from '../strings/index.js';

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
} from '../../../shared/core/types/host.js';

/** What the `/nosql` workflows need from their host. */
export interface HostContext extends HostContextBase {
    /** English overrides, e.g. the host's localized strings. */
    strings?: StringOverrides;
}
