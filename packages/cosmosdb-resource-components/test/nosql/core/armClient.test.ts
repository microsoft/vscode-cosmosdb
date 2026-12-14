/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from 'vitest';
import { ArmClient, CreateResourceError, parseRetryAfter } from '../../../src/nosql/core/index.js';
import { createFakeHttpClient, noSleep, type Responder } from '../../shared/fakes.js';

const createClient = (routes: Record<string, Responder[]>, sleep = vi.fn(noSleep)) => {
    const fake = createFakeHttpClient(routes);
    const getAuthorizationHeader = vi.fn(async () => 'Bearer token');
    const client = new ArmClient({
        apiVersion: '2025-11-01-preview',
        httpClient: fake.client,
        getAuthorizationHeader,
        sleep,
        lro: { initialDelayMs: 10, maxDelayMs: 40, timeoutMs: 60000 },
    });
    return { client, requests: fake.requests, sleep, getAuthorizationHeader };
};

describe('ArmClient', () => {
    it('adds the api-version and asks the host for the Authorization header on every request', async () => {
        const { client, requests, getAuthorizationHeader } = createClient({
            'GET /dbs/a': [{ status: 200, body: { id: 'a' } }],
        });
        await expect(client.get('/dbs/a')).resolves.toEqual({ id: 'a' });
        expect(requests[0].url).toBe('https://management.azure.com/dbs/a?api-version=2025-11-01-preview');
        expect(requests[0].headers).toEqual({ Authorization: 'Bearer token', 'Content-Type': 'application/json' });
        expect(getAuthorizationHeader).toHaveBeenCalledTimes(1);
    });

    it('does not send a write when the signal aborts while the authorization header is pending', async () => {
        const fake = createFakeHttpClient({ 'PUT /dbs/a': [{ status: 200, body: { id: 'a' } }] });
        const controller = new AbortController();
        const client = new ArmClient({
            apiVersion: '2025-11-01-preview',
            httpClient: fake.client,
            getAuthorizationHeader: async () => {
                controller.abort();
                return 'Bearer token';
            },
            sleep: vi.fn(noSleep),
        });

        await expect(client.put('/dbs/a', { id: 'a' }, controller.signal)).rejects.toMatchObject({
            message: 'The operation was aborted.',
        });

        expect(fake.requests).toHaveLength(0);
    });

    it("sends no Authorization header when the host's httpClient authorizes requests itself", async () => {
        const fake = createFakeHttpClient({ 'PUT /dbs/a': [{ status: 200, body: { id: 'a' } }] });
        const client = new ArmClient({ apiVersion: '2025-11-01-preview', httpClient: fake.client });
        await client.put('/dbs/a', { properties: {} });
        expect(fake.requests[0].headers).toEqual({ 'Content-Type': 'application/json' });
    });

    it('returns undefined for 404 and maps other failures to typed errors', async () => {
        const { client } = createClient({
            'GET /missing': [{ status: 404, body: { code: 'NotFound', message: 'nope' } }],
            'GET /denied': [
                {
                    status: 403,
                    body: { error: { code: 'AuthorizationFailed', message: 'The client does not have authorization' } },
                },
            ],
        });
        await expect(client.get('/missing')).resolves.toBeUndefined();
        await expect(client.get('/denied')).rejects.toMatchObject({
            code: 'ArmRequestFailed',
            status: 403,
            serviceCode: 'AuthorizationFailed',
            message: 'The client does not have authorization',
        });
    });

    it('follows nextLink when listing', async () => {
        const { client } = createClient({
            'GET /list': [{ status: 200, body: { value: [1, 2], nextLink: 'https://management.azure.com/page2' } }],
            'GET /page2': [{ status: 200, body: { value: [3] } }],
        });
        await expect(client.list('/list')).resolves.toEqual([1, 2, 3]);
    });

    it('polls Azure-AsyncOperation before Location, honours Retry-After, then reads the resource', async () => {
        const { client, requests, sleep } = createClient({
            'PUT /res': [
                {
                    status: 202,
                    headers: {
                        'Azure-AsyncOperation': 'https://management.azure.com/ops/1',
                        Location: 'https://management.azure.com/results/1',
                        'Retry-After': '3',
                    },
                },
            ],
            'GET /ops/1': [
                { status: 200, body: { status: 'InProgress' } },
                { status: 200, body: { status: 'Succeeded' } },
            ],
            'GET /res': [{ status: 200, body: { properties: { resource: { id: 'res' } } } }],
        });
        await expect(client.put('/res', { a: 1 })).resolves.toEqual({ properties: { resource: { id: 'res' } } });
        expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
            'PUT /res',
            'GET /ops/1',
            'GET /ops/1',
            'GET /res',
        ]);
        expect(requests[0].body).toBe(JSON.stringify({ a: 1 }));
        expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([3000, 20]);
    });

    it('falls back to Location polling until a terminal response', async () => {
        const { client } = createClient({
            'PUT /res': [{ status: 202, headers: { Location: 'https://management.azure.com/results/1' } }],
            'GET /results/1': [{ status: 202 }, { status: 200, body: { id: 'done' } }],
        });
        await expect(client.put('/res', {})).resolves.toEqual({ id: 'done' });
    });

    it('returns the body of synchronous 200/201 responses without polling', async () => {
        const { client, requests } = createClient({ 'PUT /res': [{ status: 200, body: { id: 'sync' } }] });
        await expect(client.put('/res', {})).resolves.toEqual({ id: 'sync' });
        expect(requests).toHaveLength(1);
    });

    it('surfaces failed operations with the service error', async () => {
        const { client } = createClient({
            'PUT /res': [{ status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/ops/1' } }],
            'GET /ops/1': [
                {
                    status: 200,
                    body: { status: 'Failed', error: { code: 'BadRequest', message: 'Invalid partition key' } },
                },
            ],
        });
        await expect(client.put('/res', {})).rejects.toMatchObject({
            code: 'OperationFailed',
            serviceCode: 'BadRequest',
            message: 'Invalid partition key',
        });
    });

    it('reports an accepted-but-untrackable operation when polling is forbidden', async () => {
        const { client } = createClient({
            'PUT /res': [{ status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/ops/1' } }],
            'GET /ops/1': [{ status: 403, body: { error: { code: 'AuthorizationFailed' } } }],
        });
        await expect(client.put('/res', {})).rejects.toMatchObject({ code: 'OperationStatusUnavailable', status: 403 });
    });

    it('keeps polling through throttling and transient server errors', async () => {
        const { client } = createClient({
            'PUT /res': [{ status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/ops/1' } }],
            'GET /ops/1': [{ status: 429 }, { status: 503 }, { status: 200, body: { status: 'Succeeded' } }],
            'GET /res': [{ status: 200, body: { id: 'res' } }],
        });
        await expect(client.put('/res', {})).resolves.toEqual({ id: 'res' });
    });

    it('times out long-running operations', async () => {
        let now = 0;
        const fake = createFakeHttpClient({
            'PUT /res': [{ status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/ops/1' } }],
            'GET /ops/1': [{ status: 200, body: { status: 'InProgress' } }],
        });
        const client = new ArmClient({
            apiVersion: 'v',
            httpClient: fake.client,
            getAuthorizationHeader: async () => 'Bearer t',
            lro: { initialDelayMs: 100, maxDelayMs: 100, timeoutMs: 250 },
            now: () => now,
            sleep: async (ms) => {
                now += ms;
            },
        });
        await expect(client.put('/res', {})).rejects.toMatchObject({ code: 'OperationTimedOut' });
    });

    it("builds its own messages through the host's translator (English by default)", async () => {
        const translate = vi.fn((key: string, values?: Record<string, string | number>) =>
            values?.status === undefined ? `T:${key}` : `T:${key}:${values.status}`,
        );
        const fake = createFakeHttpClient({
            'PUT /untracked': [
                { status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/ops/1' } },
            ],
            'GET /ops/1': [{ status: 403 }],
            'PUT /failed': [{ status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/ops/2' } }],
            'GET /ops/2': [{ status: 200, body: { status: 'Canceled' } }],
            'PUT /bare': [{ status: 409 }],
        });
        const client = new ArmClient({ apiVersion: 'v', httpClient: fake.client, translate, sleep: noSleep });
        await expect(client.put('/untracked', {})).rejects.toMatchObject({
            message: 'T:operations.armOperationStatusUnavailable',
        });
        await expect(client.put('/failed', {})).rejects.toMatchObject({
            message: 'T:operations.operationEndedWithStatus:Canceled',
        });
        await expect(client.put('/bare', {})).rejects.toMatchObject({
            message: 'T:operations.armRequestFailedWithStatus:409',
        });
        const aborted = new AbortController();
        aborted.abort();
        await expect(client.get('/x', aborted.signal)).rejects.toMatchObject({ message: 'T:operations.aborted' });

        const english = new ArmClient({ apiVersion: 'v', httpClient: fake.client, sleep: noSleep });
        await expect(english.get('/x', aborted.signal)).rejects.toMatchObject({
            message: 'The operation was aborted.',
        });
    });

    it('retries GETs that time out with escalating timeouts but never retries PUTs', async () => {
        let getAttempts = 0;
        const hang = (request: { signal?: AbortSignal }) =>
            new Promise<never>((_, reject) =>
                request.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
            );
        const fake = createFakeHttpClient({
            'GET /slow': [
                (request) => {
                    getAttempts++;
                    return getAttempts < 3 ? hang(request) : { status: 200, body: { ok: true } };
                },
            ],
            'PUT /slow': [hang],
        });
        const client = new ArmClient({
            apiVersion: 'v',
            httpClient: fake.client,
            getAuthorizationHeader: async () => 'Bearer t',
            timeoutMs: 5,
            sleep: noSleep,
        });
        await expect(client.get('/slow')).resolves.toEqual({ ok: true });
        expect(getAttempts).toBe(3);
        await expect(client.put('/slow', {})).rejects.toMatchObject({
            code: 'ArmRequestFailed',
            serviceCode: 'RequestTimeout',
        });
        expect(fake.requests.filter((request) => request.method === 'PUT')).toHaveLength(1);
    });

    it('stops when the caller aborts', async () => {
        const controller = new AbortController();
        controller.abort();
        const { client } = createClient({ 'GET /x': [{ status: 200 }] });
        await expect(client.get('/x', controller.signal)).rejects.toBeInstanceOf(CreateResourceError);
        await expect(client.get('/x', controller.signal)).rejects.toMatchObject({ code: 'Aborted' });
    });
});

describe('parseRetryAfter', () => {
    it('accepts seconds and HTTP dates', () => {
        expect(parseRetryAfter('2', 0)).toBe(2000);
        expect(parseRetryAfter(new Date(5000).toUTCString(), 1000)).toBe(4000);
        expect(parseRetryAfter(undefined, 0)).toBeUndefined();
        expect(parseRetryAfter('soon', 0)).toBeUndefined();
    });
});

describe('ArmClient.delete', () => {
    it('sends one DELETE with no body and resolves on 204 or an empty 200', async () => {
        const { client, requests } = createClient({
            'DELETE /dbs/a': [{ status: 204 }],
            'DELETE /dbs/b': [{ status: 200 }],
        });
        await expect(client.delete('/dbs/a')).resolves.toBeUndefined();
        await expect(client.delete('/dbs/b')).resolves.toBeUndefined();
        expect(requests.map((request) => request.method)).toEqual(['DELETE', 'DELETE']);
        expect(requests[0].body).toBeUndefined();
        expect(requests[0].url).toBe('https://management.azure.com/dbs/a?api-version=2025-11-01-preview');
    });

    it('polls Azure-AsyncOperation first and does not re-read the deleted resource', async () => {
        const { client, requests } = createClient({
            'DELETE /dbs/a': [
                {
                    status: 202,
                    headers: {
                        'Azure-AsyncOperation': 'https://management.azure.com/op/1',
                        Location: 'https://management.azure.com/loc/1',
                    },
                },
            ],
            'GET /op/1': [
                { status: 200, body: { status: 'InProgress' } },
                { status: 200, body: { status: 'Succeeded' } },
            ],
        });
        await expect(client.delete('/dbs/a')).resolves.toBeUndefined();
        expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
            'DELETE /dbs/a',
            'GET /op/1',
            'GET /op/1',
        ]);
    });

    it('falls back to Location, and treats a 202 without LRO headers as done', async () => {
        const { client, requests } = createClient({
            'DELETE /dbs/a': [{ status: 202, headers: { Location: 'https://management.azure.com/loc/1' } }],
            'GET /loc/1': [{ status: 202 }, { status: 204 }],
            'DELETE /dbs/b': [{ status: 202 }],
        });
        await expect(client.delete('/dbs/a')).resolves.toBeUndefined();
        await expect(client.delete('/dbs/b')).resolves.toBeUndefined();
        expect(requests).toHaveLength(4);
    });

    it('maps a failed operation, and surfaces 404 and other errors without retrying the DELETE', async () => {
        const { client, requests } = createClient({
            'DELETE /dbs/a': [
                { status: 202, headers: { 'Azure-AsyncOperation': 'https://management.azure.com/op/2' } },
            ],
            'GET /op/2': [{ status: 200, body: { status: 'Failed', error: { code: 'Conflict', message: 'locked' } } }],
            'DELETE /dbs/missing': [{ status: 404, body: { code: 'NotFound', message: 'gone' } }],
            'DELETE /dbs/busy': [{ status: 500, body: { code: 'InternalServerError', message: 'boom' } }],
        });
        await expect(client.delete('/dbs/a')).rejects.toMatchObject({ code: 'OperationFailed', message: 'locked' });
        await expect(client.delete('/dbs/missing')).rejects.toMatchObject({
            code: 'ArmRequestFailed',
            status: 404,
            serviceCode: 'NotFound',
        });
        await expect(client.delete('/dbs/busy')).rejects.toBeInstanceOf(CreateResourceError);
        expect(requests.filter((request) => request.url.includes('/dbs/busy'))).toHaveLength(1);
    });
});
