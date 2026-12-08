/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ArmHttpClient, type ArmHttpRequest, type ArmHttpResponse } from '../types/host.js';

const headersToRecord = (headers: Headers): Record<string, string> => {
    const record: Record<string, string> = {};
    headers.forEach((value, name) => {
        record[name.toLowerCase()] = value;
    });
    return record;
};

/** Default `ArmHttpClient` built on the global `fetch`. */
export const createFetchHttpClient = (
    fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
): ArmHttpClient => ({
    send: async (request: ArmHttpRequest): Promise<ArmHttpResponse> => {
        const response = await fetchImpl(request.url, {
            method: request.method,
            headers: request.headers,
            body: request.body,
            signal: request.signal,
        });
        return {
            status: response.status,
            headers: headersToRecord(response.headers),
            text: () => response.text(),
        };
    },
});
