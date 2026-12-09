/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type CosmosClient } from '@azure/cosmos';
import { Agent } from 'node:https';
import { AuthenticationMethod } from '../cosmosdb/AuthenticationMethod';
import { type CosmosDBCredential, getCosmosDBCredentials } from '../cosmosdb/CosmosDBCredential';
import {
    type CosmosAuthentication,
    type CosmosInteractiveSignIn,
    getCosmosClient,
    type GetCosmosClientOptions,
} from '../cosmosdb/getCosmosClient';
import { classifyAccessError, getHttpFailure, matchesDeniedPrincipal } from './classify';
import { type CheckResult, type FailureStage, type SignInStep } from './model';
import { diagnoseNetworkDenial, matchesAccountEndpoint } from './networkDiagnosis';
import { type DiagnosticsRoleTarget } from './roleAction';
import { type DiagnosticsRunTrace, sdkStage } from './runTrace';
import { StepTimeoutError, withStepTimeout } from './stepTimeout';
import {
    type DiagnosticsArmAccount,
    type DiagnosticsAzureAccount,
    type DiagnosticsTarget,
    validEndpoint,
} from './target';

const containerProbe = 'SELECT TOP 1 VALUE 1 FROM c';
const probeTimeoutMs = 12_000;

const authLabels = {
    [AuthenticationMethod.accountKey]: 'key',
    [AuthenticationMethod.entraId]: 'entra',
    [AuthenticationMethod.managedIdentity]: 'identity',
} as const satisfies Record<CosmosDBCredential['type'], NonNullable<CheckResult['auth']>>;

type DataPlaneProbeOptions = {
    target: DiagnosticsTarget;
    url: URL;
    emulator: boolean;
    key?: string;
    tenantId?: string;
    arm?: DiagnosticsArmAccount;
    azureAccount?: DiagnosticsAzureAccount;
    signal: AbortSignal;
    trace: DiagnosticsRunTrace;
    record: (result: CheckResult) => void;
    beginQuery: () => void;
    onRoleTarget?: (roleTarget: DiagnosticsRoleTarget) => void;
    onSignInAvailable?: (step: SignInStep, signIn: CosmosInteractiveSignIn) => void;
};

export class DataPlaneProbe {
    private auth: CheckResult['auth'];
    private principal: CosmosAuthentication['principal'];
    private stage: FailureStage = 'credentials';
    private lastRequest?: FailureStage;
    private lastOrigin?: string;
    private lastHttp: CheckResult['http'];
    private timeoutStage?: FailureStage;
    private pendingTokens = 0;
    private signIn?: CosmosInteractiveSignIn;
    private readonly pendingRequests = new Map<string, FailureStage>();

    private readonly probeOptions = {
        onHttpRequest: (request) => {
            this.options.trace.recordRequest(request, this.options.url);
            this.lastRequest = sdkStage(request);
            const requestStage = this.lastRequest ?? (this.stage === 'credentials' ? 'accountMetadata' : this.stage);

            this.pendingRequests.set(request.requestId, requestStage);
            this.lastOrigin = URL.parse(request.url)?.origin;
            this.lastHttp = undefined;
        },
        onHttpResponse: (response) => {
            this.pendingRequests.delete(response.request.requestId);
            this.options.trace.recordResponse(response, this.options.url);
            this.lastRequest = sdkStage(response.request);
            this.lastOrigin = URL.parse(response.request.url)?.origin;
            this.lastHttp = getHttpFailure({
                statusCode: response.status,
                substatus: response.headers.get('x-ms-substatus'),
            });
        },
        onHttpError: (request, error) => {
            this.pendingRequests.delete(request.requestId);
            this.options.trace.recordTransportError(request, error);
        },
        onTokenAcquisition: (pending) => {
            this.pendingTokens += pending ? 1 : -1;
        },
        onAuthenticationAttempt: (method, outcome, identity) =>
            this.options.trace.recordAuthenticationAttempt(authLabels[method], outcome, identity),
        onProxyConfiguration: (mode, configured, strictSSL) =>
            this.options.trace.recordProxyConfiguration(mode, configured, strictSSL),
        connectionPolicy: {
            enableBackgroundEndpointRefreshing: false,
            retryOptions: { maxRetryAttemptCount: 0 },
        },
    } satisfies GetCosmosClientOptions;

    constructor(private readonly options: DataPlaneProbeOptions) {}

    async run(): Promise<void> {
        const { target, emulator, key, record } = this.options;
        try {
            // Do not send cloud credentials to an emulator when its saved key is missing.
            const credentials =
                target.kind === 'queryEditor'
                    ? target.connection.credentials
                    : emulator && !key
                      ? []
                      : await this.resolveAccountCredentials(target.account.name);
            if (!credentials.length) {
                record({ step: 'access', finding: 'missingCredentials', status: 'failed', failureStage: this.stage });
                return;
            }
            await this.probeWithClient(credentials);
        } catch (error) {
            this.recordFailure(error);
        }
    }

    private resolveAccountCredentials(accountName: string): Promise<CosmosDBCredential[]> {
        const { emulator, key, url, arm, tenantId } = this.options;

        return this.withProbeTimeout((abortSignal) =>
            getCosmosDBCredentials(
                {
                    accountName,
                    documentEndpoint: url.href,
                    isEmulator: emulator,
                    arm,
                    masterKey: key,
                    tenantId,
                },
                {
                    silent: true,
                    abortSignal,
                    keyProbeOptions: this.probeOptions,
                    onManagedIdentity: this.options.trace.recordManagedIdentity,
                },
            ),
        );
    }

    private withProbeTimeout<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
        this.timeoutStage = undefined;

        return withStepTimeout(this.options.signal, probeTimeoutMs, (signal) => {
            signal.addEventListener(
                'abort',
                () => {
                    if (!(signal.reason instanceof StepTimeoutError)) return;

                    // Capture what was pending before SDK abort handlers unwind.
                    const pendingRequest = this.pendingRequests.values().next().value;
                    const fallbackStage = this.stage === 'credentials' ? this.stage : (this.lastRequest ?? this.stage);

                    this.timeoutStage = pendingRequest ?? (this.pendingTokens > 0 ? 'credentials' : fallbackStage);
                },
                { once: true },
            );

            return operation(signal);
        });
    }

    private async probeWithClient(credentials: CosmosDBCredential[]): Promise<void> {
        const { target, url, emulator } = this.options;
        const loopbackTls =
            emulator && url.protocol === 'https:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        // Only the configured loopback origin can reuse the attached emulator's self-signed certificate policy.
        const agent =
            emulator && url.protocol === 'https:' && !loopbackTls ? new Agent({ rejectUnauthorized: true }) : undefined;
        const clientOptions = {
            ...this.probeOptions,
            agent,
            onHttpRequest: (request) => {
                if (loopbackTls && URL.parse(request.url)?.origin !== url.origin) {
                    throw new Error('The emulator diagnostic request left the configured loopback origin.');
                }
                this.probeOptions.onHttpRequest(request);
            },
            silentAuthentication: true,
            onInteractiveSignInAvailable: (signIn) => {
                if (!emulator) this.signIn = signIn;
            },
            onAuthenticationMethod: ({ method, principal }) => {
                this.auth = authLabels[method];
                this.principal = principal;
            },
        } satisfies GetCosmosClientOptions;
        try {
            const client =
                target.kind === 'queryEditor'
                    ? getCosmosClient(target.connection, clientOptions)
                    : getCosmosClient(url.href, credentials, emulator, clientOptions);
            try {
                const listingFailure = await this.checkDatabases(client);
                // A role scoped to one container may allow queries without permitting account-wide listing.
                if (
                    target.kind === 'queryEditor' &&
                    (!listingFailure || (listingFailure.finding === 'dataRbac' && this.lastRequest === 'listDatabases'))
                ) {
                    await this.checkContainer(client, target.connection);
                }
            } finally {
                client.dispose();
            }
        } finally {
            agent?.destroy();
        }
    }

    private async checkDatabases(client: CosmosClient): Promise<CheckResult | undefined> {
        const { record } = this.options;
        this.beginOperation('listDatabases');
        try {
            await this.withProbeTimeout((abortSignal) =>
                client.databases.readAll({ maxItemCount: 1, abortSignal }).fetchNext(),
            );
        } catch (error) {
            return this.recordFailure(error);
        }
        record({ step: 'access', finding: 'connected', status: 'passed', auth: this.auth });
        return undefined;
    }

    private async checkContainer(
        client: CosmosClient,
        { databaseId, containerId }: { databaseId: string; containerId: string },
    ): Promise<void> {
        const { record, beginQuery } = this.options;
        beginQuery();
        this.beginOperation('query');
        await this.withProbeTimeout((abortSignal) =>
            client
                .database(databaseId)
                .container(containerId)
                .items.query(containerProbe, { maxItemCount: 1, abortSignal })
                .fetchNext(),
        );
        record({ step: 'query', finding: 'querySucceeded', status: 'passed' });
    }

    private beginOperation(stage: 'listDatabases' | 'query'): void {
        this.stage = stage;
        this.lastRequest = undefined;
        this.lastOrigin = undefined;
        this.lastHttp = undefined;
        this.signIn = undefined;
    }

    private recordFailure(error: unknown): CheckResult {
        this.options.signal.throwIfAborted();
        const sdkHttp = getHttpFailure(error);
        const http =
            sdkHttp && sdkHttp.status === this.lastHttp?.status && sdkHttp.substatus === undefined
                ? this.lastHttp
                : sdkHttp;
        const classification = this.classifyFailure(error, http);
        const { arm, url } = this.options;
        const account = arm?.databaseAccount;
        const networkDiagnosis =
            account && matchesAccountEndpoint(account, url.origin, this.lastOrigin)
                ? diagnoseNetworkDenial(classification, account)
                : undefined;
        const needsRole = classification.finding === 'dataRbac';
        const failureStage =
            classification.finding === 'tokenUnavailable'
                ? 'credentials'
                : (this.timeoutStage ?? (this.stage === 'credentials' ? this.stage : (this.lastRequest ?? this.stage)));
        if (needsRole) this.notifyRoleTarget(error);
        const result: CheckResult = {
            step: this.stage === 'query' ? 'query' : 'access',
            ...classification,
            status: needsRole ? 'info' : 'failed',
            ...(this.stage === 'query' ? {} : { auth: this.auth }),
            failureStage,
            ...(http ? { http } : {}),
            ...(networkDiagnosis ? { networkDiagnosis } : {}),
        };
        if (result.finding === 'tokenUnavailable' && this.signIn) {
            this.options.onSignInAvailable?.(this.stage === 'query' ? 'query' : 'access', this.signIn);
        }
        this.options.record(result);
        return result;
    }

    private classifyFailure(
        error: unknown,
        http: CheckResult['http'],
    ): Pick<CheckResult, 'finding' | 'observedClientIp'> {
        if (error instanceof StepTimeoutError) return { finding: 'timedOut' };
        if (this.stage === 'query' && http?.status === 404 && this.lastRequest !== 'accountMetadata') {
            return { finding: 'containerUnavailable' };
        }
        return classifyAccessError(error, http);
    }

    private notifyRoleTarget(error: unknown): void {
        const { target, azureAccount, arm, url, onRoleTarget } = this.options;
        const principal = this.principal;

        if (
            azureAccount &&
            (target.kind !== 'queryEditor' || (this.stage !== 'query' && this.lastRequest === 'accountMetadata')) &&
            validEndpoint(arm?.databaseAccount.documentEndpoint, false)?.origin === url.origin &&
            principal &&
            this.auth !== 'key' &&
            matchesDeniedPrincipal(error, principal.id)
        ) {
            onRoleTarget?.({
                account: azureAccount,
                principalId: principal.id,
                principalLabel: principal.label,
            });
        }
    }
}
