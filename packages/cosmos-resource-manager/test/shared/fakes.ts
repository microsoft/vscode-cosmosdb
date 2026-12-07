/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ArmHttpClient, type ArmHttpRequest, type ArmHttpResponse } from '../../src/shared/core/index.js';

export interface FakeResponse {
    status: number;
    headers?: Record<string, string>;
    body?: unknown;
}

export type Responder = FakeResponse | ((request: ArmHttpRequest) => FakeResponse | Promise<FakeResponse>);

/**
 * Scripted ARM HTTP client. Each route is `"METHOD substring"`; responses are consumed in order and the last one
 * repeats. Unmatched requests fail the test.
 */
export const createFakeHttpClient = (routes: Record<string, Responder[]>) => {
    const requests: ArmHttpRequest[] = [];
    const queues = new Map(Object.entries(routes).map(([key, value]) => [key, [...value]]));
    const client: ArmHttpClient = {
        send: async (request) => {
            requests.push(request);
            const key = [...queues.keys()]
                .filter((route) => {
                    const [method, ...rest] = route.split(' ');
                    return method === request.method && decodeURIComponent(request.url).includes(rest.join(' '));
                })
                .sort((a, b) => b.length - a.length)[0];
            if (!key) {
                throw new Error(`Unexpected ARM request ${request.method} ${request.url}`);
            }
            const queue = queues.get(key)!;
            const responder = queue.length > 1 ? queue.shift()! : queue[0];
            const response = typeof responder === 'function' ? await responder(request) : responder;
            const result: ArmHttpResponse = {
                status: response.status,
                headers: Object.fromEntries(
                    Object.entries(response.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
                ),
                text: async () =>
                    response.body === undefined
                        ? ''
                        : typeof response.body === 'string'
                          ? response.body
                          : JSON.stringify(response.body),
            };
            return result;
        },
    };
    return { client, requests };
};

export const noSleep: (ms: number, signal?: AbortSignal) => Promise<void> = async () => undefined;

export const armAccount = { subscriptionId: 'sub', resourceGroup: 'rg', accountName: 'acct' };
