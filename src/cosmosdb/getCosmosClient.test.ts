/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHttpHeaders, createPipelineRequest } from '@azure/core-rest-pipeline';
import { CosmosClient, type CosmosClientOptions } from '@azure/cosmos';
import { ManagedIdentityCredential } from '@azure/identity';
import { getSessionFromVSCode } from '@microsoft/vscode-azext-azureauth';
import * as https from 'node:https';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { AuthenticationMethod } from './AuthenticationMethod';
import { type CosmosDBCredential } from './CosmosDBCredential';
import { createCosmosHttpClient } from './createCosmosHttpClient';
import { getCosmosClient, type GetCosmosClientOptions } from './getCosmosClient';
import { type NoSqlQueryConnection } from './NoSqlQueryConnection';
import { SilentCosmosAuthenticationError } from './SilentCosmosAuthenticationError';
import { getAccessTokenForVSCode } from './utils/azureSessionHelper';

vi.mock('@azure/cosmos', () => ({
    CosmosClient: vi.fn(function (_options: CosmosClientOptions) {}),
}));
vi.mock('@microsoft/vscode-azext-utils', () => ({
    appendExtensionUserAgent: () => 'vscode-cosmosdb/1.0.0',
}));
vi.mock('../extensionVariables', () => ({
    ext: { settingsKeys: { enableEndpointDiscovery: 'discovery' } },
}));
vi.mock('./CosmosDBCredential', () => ({
    getCosmosDBKeyCredential: (credentials: CosmosDBCredential[]) =>
        credentials.find((credential) => credential.type === AuthenticationMethod.accountKey),
}));
vi.mock('./NoSqlQueryConnection', () => ({
    isNoSqlQueryConnection: (value: object) => 'databaseId' in value,
}));
vi.mock('@microsoft/vscode-azext-azureauth', () => ({ getSessionFromVSCode: vi.fn() }));
vi.mock(import('./utils/azureSessionHelper'), async (original) => {
    const helper = await original();
    return { ...helper, getAccessTokenForVSCode: vi.fn(helper.getAccessTokenForVSCode) };
});
vi.mock('./createCosmosHttpClient', { spy: true });

const connection: NoSqlQueryConnection = {
    endpoint: 'https://account.example.com',
    databaseId: 'database',
    containerId: 'container',
    credentials: [{ type: AuthenticationMethod.accountKey, key: 'test-key' }],
    isEmulator: false,
};

describe('Cosmos client transport configuration', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        for (const [options] of vi.mocked(CosmosClient).mock.calls) {
            options.agent?.destroy();
        }
        vi.restoreAllMocks();
    });

    it('preserves an explicitly supplied HTTP client', () => {
        const httpClient = { sendRequest: vi.fn() };
        getCosmosClient(connection, { httpClient });

        expect(vi.mocked(CosmosClient).mock.calls[0][0].httpClient).toBe(httpClient);
        expect(createCosmosHttpClient).not.toHaveBeenCalled();
    });

    it('observes when SDK token acquisition is pending and when it fails', async () => {
        const token = Promise.withResolvers<never>();
        const onTokenAcquisition = vi.fn();

        vi.mocked(getAccessTokenForVSCode).mockReturnValueOnce(token.promise);
        getCosmosClient(
            { ...connection, credentials: [{ type: AuthenticationMethod.entraId, tenantId: 'test-tenant' }] },
            { silentAuthentication: true, onTokenAcquisition },
        );

        const pending = vi.mocked(CosmosClient).mock.calls[0][0].aadCredentials?.getToken('https://cosmos.azure.com/');
        expect(onTokenAcquisition).toHaveBeenCalledExactlyOnceWith(true);

        token.reject(new Error('Could not refresh token'));
        await expect(pending).rejects.toBeInstanceOf(SilentCosmosAuthenticationError);
        expect(onTokenAcquisition.mock.calls).toEqual([[true], [false]]);
    });

    it('observes the transport response before Cosmos converts it to an SDK error', async () => {
        const request = createPipelineRequest({ url: 'https://alternate.example.com/dbs' });
        const response = { request, status: 403, headers: createHttpHeaders() };
        const sendRequest = vi.fn().mockResolvedValue(response);
        const onHttpResponse = vi.fn();
        getCosmosClient(connection, { httpClient: { sendRequest }, onHttpResponse });

        const actual = vi.mocked(CosmosClient).mock.calls[0][0].httpClient;
        await expect(actual?.sendRequest(request)).resolves.toBe(response);
        expect(sendRequest).toHaveBeenCalledExactlyOnceWith(request);
        expect(onHttpResponse).toHaveBeenCalledExactlyOnceWith(response);
    });

    it('observes the request even when the transport rejects without a response', async () => {
        const request = createPipelineRequest({ url: 'https://account.example.com/' });
        const error = new Error('Connection refused');
        const onHttpRequest = vi.fn();
        const onHttpResponse = vi.fn();
        const onHttpError = vi.fn();
        const sendRequest = vi.fn().mockRejectedValue(error);
        getCosmosClient(connection, { httpClient: { sendRequest }, onHttpRequest, onHttpResponse, onHttpError });

        const actual = vi.mocked(CosmosClient).mock.calls[0][0].httpClient;
        await expect(actual?.sendRequest(request)).rejects.toBe(error);
        expect(onHttpRequest).toHaveBeenCalledExactlyOnceWith(request);
        expect(onHttpRequest).toHaveBeenCalledBefore(sendRequest);
        expect(onHttpResponse).not.toHaveBeenCalled();
        expect(onHttpError).toHaveBeenCalledExactlyOnceWith(request, error);
    });

    it.each([
        'https://localhost:8081',
        'https://127.0.0.1:8081',
        'https://[::1]:8081',
        'https://remote-emulator.example.com:8081',
    ])('preserves the existing emulator TLS agent for %s', (endpoint) => {
        getCosmosClient({ ...connection, endpoint, isEmulator: true });

        const options = vi.mocked(CosmosClient).mock.calls[0][0];
        expect(options.agent).toBeInstanceOf(https.Agent);
        expect(options.agent).toMatchObject({ options: { rejectUnauthorized: false } });
        expect(options.httpClient).toBeUndefined();
        expect(createCosmosHttpClient).not.toHaveBeenCalled();
    });

    it('defers agent selection to VS Code for non-emulators', () => {
        getCosmosClient(connection);

        expect(createCosmosHttpClient).toHaveBeenCalledExactlyOnceWith(true);
        const options = vi.mocked(CosmosClient).mock.calls[0][0];
        expect(options.agent).toBeUndefined();
        expect(options.httpClient).toEqual({ sendRequest: expect.any(Function) });
    });

    it.each([true, false, undefined])('honors http.proxyStrictSSL=%s', (strictSSL) => {
        const configuration = vscode.workspace.getConfiguration('http');
        vi.spyOn(configuration, 'get').mockImplementation((key) => (key === 'proxyStrictSSL' ? strictSSL : undefined));
        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue(configuration);

        getCosmosClient(connection);

        expect(createCosmosHttpClient).toHaveBeenCalledExactlyOnceWith(strictSSL !== false);
        expect(vscode.workspace.getConfiguration).toHaveBeenCalledWith('http');
    });

    it('preserves an explicitly supplied agent instead of overriding it', () => {
        const agent = new https.Agent({ keepAlive: true });
        try {
            getCosmosClient(connection, { agent });

            const options = vi.mocked(CosmosClient).mock.calls[0][0];
            expect(options.agent).toBe(agent);
            expect(options.httpClient).toBeUndefined();
            expect(createCosmosHttpClient).not.toHaveBeenCalled();
        } finally {
            agent.destroy();
        }
    });

    it('reports account-key authentication without a principal', () => {
        const onAuthenticationMethod = vi.fn();

        getCosmosClient(connection, { onAuthenticationMethod });

        expect(onAuthenticationMethod).toHaveBeenCalledExactlyOnceWith({ method: AuthenticationMethod.accountKey });
    });

    it('does not prompt or log raw credential errors for diagnostic authentication', async () => {
        vi.mocked(getAccessTokenForVSCode).mockRejectedValueOnce(new Error('sensitive auth details'));
        const onAuthenticationMethod = vi.fn();
        const onInteractiveSignInAvailable =
            vi.fn<NonNullable<GetCosmosClientOptions['onInteractiveSignInAvailable']>>();
        getCosmosClient(
            {
                ...connection,
                credentials: [{ type: AuthenticationMethod.entraId, tenantId: 'test-tenant' }],
            },
            { silentAuthentication: true, onAuthenticationMethod, onInteractiveSignInAvailable },
        );

        const credential = vi.mocked(CosmosClient).mock.calls[0][0].aadCredentials!;
        await expect(credential.getToken(['https://cosmos.azure.com/.default'])).rejects.toBeInstanceOf(
            SilentCosmosAuthenticationError,
        );
        expect(getAccessTokenForVSCode).toHaveBeenCalledExactlyOnceWith(
            ['https://cosmos.azure.com/.default'],
            'test-tenant',
            { silent: true },
        );
        expect(onAuthenticationMethod).not.toHaveBeenCalled();
        expect(onInteractiveSignInAvailable).toHaveBeenCalledOnce();
        vi.mocked(getAccessTokenForVSCode).mockResolvedValueOnce({ token: 'synthetic-token', expiresOnTimestamp: 0 });
        const [signIn] = onInteractiveSignInAvailable.mock.calls[0];
        await expect(signIn(() => true)).resolves.toBe(true);
        expect(getAccessTokenForVSCode).toHaveBeenLastCalledWith(['https://cosmos.azure.com/.default'], 'test-tenant', {
            createIfNone: true,
        });
    });

    it('reuses the Cosmos fallback scope for explicit sign-in and the next silent check', async () => {
        const primary = ['https://example.test/.default'];
        const fallback = ['https://cosmos.azure.com/.default'];
        const token = { token: 'synthetic-token', expiresOnTimestamp: 0 };
        const offerSignIn = vi.fn<NonNullable<GetCosmosClientOptions['onInteractiveSignInAvailable']>>();
        vi.mocked(getAccessTokenForVSCode)
            .mockRejectedValueOnce(new Error('AADSTS500011: resource not found'))
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(token)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(token);
        getCosmosClient(
            { ...connection, credentials: [{ type: AuthenticationMethod.entraId, tenantId: 'test-tenant' }] },
            { silentAuthentication: true, onInteractiveSignInAvailable: offerSignIn },
        );

        const credential = vi.mocked(CosmosClient).mock.calls[0][0].aadCredentials!;
        await expect(credential.getToken(primary)).rejects.toBeInstanceOf(SilentCosmosAuthenticationError);
        expect(getAccessTokenForVSCode).toHaveBeenCalledTimes(2);
        await expect(offerSignIn.mock.calls[0][0](() => true)).resolves.toBe(true);
        await expect(credential.getToken(primary)).resolves.toBe(token);
        expect(vi.mocked(getAccessTokenForVSCode).mock.calls).toEqual([
            [primary, 'test-tenant', { silent: true }],
            [fallback, 'test-tenant', { silent: true }],
            [fallback, 'test-tenant', { createIfNone: true }],
            [primary, 'test-tenant', { silent: true }],
            [fallback, 'test-tenant', { silent: true }],
        ]);
    });

    it('does not open a fallback prompt after the original target is no longer current', async () => {
        const primary = ['https://example.test/.default'];
        const offerSignIn = vi.fn<NonNullable<GetCosmosClientOptions['onInteractiveSignInAvailable']>>();
        const prompt = Promise.withResolvers<never>();
        vi.mocked(getAccessTokenForVSCode)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(null)
            .mockReturnValueOnce(prompt.promise);
        getCosmosClient(
            { ...connection, credentials: [{ type: AuthenticationMethod.entraId, tenantId: 'test-tenant' }] },
            { silentAuthentication: true, onInteractiveSignInAvailable: offerSignIn },
        );
        const credential = vi.mocked(CosmosClient).mock.calls[0][0].aadCredentials!;
        await expect(credential.getToken(primary)).rejects.toBeInstanceOf(SilentCosmosAuthenticationError);

        let current = true;
        const signIn = offerSignIn.mock.calls[0][0](() => current);
        current = false;
        prompt.reject(new Error('AADSTS500011: resource not found'));
        await expect(signIn).resolves.toBe(false);
        expect(getAccessTokenForVSCode).toHaveBeenCalledTimes(3);
        expect(getAccessTokenForVSCode).toHaveBeenLastCalledWith(primary, 'test-tenant', { createIfNone: true });
    });

    it('reports the fallback method that acquired a token without prompting for Entra', async () => {
        const oid = 'f89e099d-3d03-46b0-b36d-d0ab4eaa81af';
        const accessToken = {
            token: `test.${Buffer.from(JSON.stringify({ oid })).toString('base64url')}.test`,
            expiresOnTimestamp: 0,
        };
        vi.mocked(getAccessTokenForVSCode).mockResolvedValueOnce(null);
        vi.spyOn(ManagedIdentityCredential.prototype, 'getToken').mockResolvedValueOnce(accessToken);
        const onAuthenticationMethod = vi.fn();
        const onAuthenticationAttempt = vi.fn();
        const onInteractiveSignInAvailable = vi.fn();
        getCosmosClient(
            {
                ...connection,
                credentials: [
                    { type: AuthenticationMethod.entraId, tenantId: 'test-tenant' },
                    { type: AuthenticationMethod.managedIdentity, clientId: undefined },
                ],
            },
            {
                silentAuthentication: true,
                onAuthenticationMethod,
                onAuthenticationAttempt,
                onInteractiveSignInAvailable,
            },
        );

        const credential = vi.mocked(CosmosClient).mock.calls[0][0].aadCredentials!;
        await expect(credential.getToken('https://cosmos.azure.com/.default')).resolves.toBe(accessToken);
        expect(getAccessTokenForVSCode).toHaveBeenCalledExactlyOnceWith(
            ['https://cosmos.azure.com/.default'],
            'test-tenant',
            { silent: true },
        );
        expect(onAuthenticationMethod).toHaveBeenCalledExactlyOnceWith({
            method: AuthenticationMethod.managedIdentity,
            principal: { id: oid },
        });
        expect(onAuthenticationAttempt.mock.calls).toEqual([
            [AuthenticationMethod.entraId, 'unavailable', undefined],
            [AuthenticationMethod.managedIdentity, 'succeeded', 'default'],
        ]);
        expect(onInteractiveSignInAvailable).not.toHaveBeenCalled();
    });

    it.each(['f89e099d-3d03-46b0-b36d-d0ab4eaa81af', undefined])(
        'reports the existing Entra session with oid %s',
        async (oid) => {
            const accountLabel = 'selected@example.test';
            const scopes = ['https://cosmos.azure.com/.default'];
            const accessToken = `test.${Buffer.from(JSON.stringify({ oid })).toString('base64url')}.test`;
            const onAuthenticationMethod = vi.fn();
            const method = AuthenticationMethod.entraId;

            vi.mocked(getSessionFromVSCode).mockResolvedValueOnce({
                id: 'existing-session',
                accessToken,
                account: { id: 'different-home-tenant-id', label: accountLabel },
                scopes,
            });
            getCosmosClient(
                { ...connection, credentials: [{ type: method, tenantId: 'target-tenant' }] },
                { silentAuthentication: true, onAuthenticationMethod },
            );

            const credential = vi.mocked(CosmosClient).mock.calls[0][0].aadCredentials!;
            await expect(credential.getToken(scopes)).resolves.toMatchObject({ token: accessToken });
            expect(getSessionFromVSCode).toHaveBeenCalledExactlyOnceWith(scopes, 'target-tenant', { silent: true });
            expect(onAuthenticationMethod).toHaveBeenCalledExactlyOnceWith(
                oid ? { method, principal: { id: oid, label: accountLabel } } : { method },
            );
        },
    );
});
