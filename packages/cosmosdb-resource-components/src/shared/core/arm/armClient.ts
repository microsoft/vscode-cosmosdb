/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResourceOperationError } from '../types/errors.js';
import { type ArmHttpClient, type ArmHttpResponse, type LroOptions } from '../types/host.js';
import { buildArmUrl } from './urls.js';

export interface ArmClientOptions {
    endpoint?: string;
    apiVersion: string;
    httpClient: ArmHttpClient;
    /**
     * Returns the `Authorization` header value for every request. Omitted when the host-supplied `httpClient`
     * authorizes requests itself; the client then sends no `Authorization` header.
     */
    getAuthorizationHeader?: () => Promise<string>;
    /** Per-request timeout; GETs are retried on timeout with 1x/2x/4x the value (Data Explorer parity). */
    timeoutMs?: number;
    lro?: LroOptions;
    /**
     * Translates the messages the client creates itself (timeouts, aborts, untracked operations). Defaults to English;
     * the services pass their string table so hosts can override every user-facing message.
     */
    translate?: ArmClientTranslate;
    /** Test seams. */
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    now?: () => number;
}

const DEFAULT_TIMEOUT_MS = 5000;
const GET_RETRY_TIMEOUT_MULTIPLIERS = [1, 2, 4];
const GET_RETRY_BACKOFF_MS = 100;
const DEFAULT_LRO: Required<LroOptions> = { initialDelayMs: 1000, maxDelayMs: 10000, timeoutMs: 600000 };

class TimeoutError extends Error {
    constructor(message = DEFAULT_MESSAGES['operations.requestTimedOut']) {
        super(message);
        this.name = 'TimeoutError';
    }
}

/** String keys for the messages {@link ArmClient} creates itself; all are in every entry's string table. */
export type ArmClientMessageKey =
    | 'operations.aborted'
    | 'operations.requestTimedOut'
    | 'operations.armOperationTimedOut'
    | 'operations.armOperationStatusUnavailable'
    | 'operations.operationEndedWithStatus'
    | 'operations.armRequestFailedWithStatus';

export type ArmClientTranslate = (key: ArmClientMessageKey, values?: Record<string, string | number>) => string;

const DEFAULT_MESSAGES: Record<ArmClientMessageKey, string> = {
    'operations.aborted': 'The operation was aborted.',
    'operations.requestTimedOut': 'The request timed out',
    'operations.armOperationTimedOut': 'The operation did not complete in time.',
    'operations.armOperationStatusUnavailable': 'The request was accepted, but its status could not be tracked.',
    'operations.operationEndedWithStatus': 'The operation ended with status {{status}}',
    'operations.armRequestFailedWithStatus': 'ARM request failed with status {{status}}',
};

const defaultTranslate: ArmClientTranslate = (key, values) =>
    DEFAULT_MESSAGES[key].replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
        values?.[name] === undefined ? match : String(values[name]),
    );

const abortError = (message = DEFAULT_MESSAGES['operations.aborted']): ResourceOperationError =>
    new ResourceOperationError('Aborted', message);

export const defaultSleep = (ms: number, signal?: AbortSignal, abortMessage?: string): Promise<void> =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(abortError(abortMessage));
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(abortError(abortMessage));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
    });

const parseJson = async (response: ArmHttpResponse): Promise<unknown> => {
    const text = await response.text();
    if (!text) {
        return undefined;
    }
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
};

const toArmError = async (
    response: ArmHttpResponse,
    translate: ArmClientTranslate = defaultTranslate,
): Promise<ResourceOperationError> => {
    const body = await parseJson(response);
    const details: { code?: string; message?: string } | undefined =
        body && typeof body === 'object'
            ? ((body as { error?: { code?: string; message?: string } }).error ?? body)
            : undefined;
    const message =
        details?.message ||
        (typeof body === 'string' && body) ||
        translate('operations.armRequestFailedWithStatus', { status: response.status });
    return new ResourceOperationError('ArmRequestFailed', message, {
        status: response.status,
        serviceCode: details?.code,
    });
};

/** Parses `Retry-After` (seconds or HTTP date) into milliseconds. */
export const parseRetryAfter = (value: string | undefined, now: number): number | undefined => {
    if (!value) {
        return undefined;
    }
    const seconds = Number(value);
    if (Number.isFinite(seconds)) {
        return Math.max(0, seconds * 1000);
    }
    const date = Date.parse(value);
    return Number.isNaN(date) ? undefined : Math.max(0, date - now);
};

export class ArmClient {
    private readonly options: ArmClientOptions;
    private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
    private readonly now: () => number;
    private readonly lro: Required<LroOptions>;
    private readonly translate: ArmClientTranslate;

    constructor(options: ArmClientOptions) {
        this.options = options;
        this.translate = options.translate ?? defaultTranslate;
        this.sleep = options.sleep ?? ((ms, signal) => defaultSleep(ms, signal, this.translate('operations.aborted')));
        this.now = options.now ?? Date.now;
        this.lro = { ...DEFAULT_LRO, ...options.lro };
    }

    url(path: string): string {
        return buildArmUrl(this.options.endpoint, path, this.options.apiVersion);
    }

    /** GET a resource; resolves `undefined` on 404. */
    async get<T>(path: string, signal?: AbortSignal): Promise<T | undefined> {
        const response = await this.sendGet(this.url(path), signal);
        if (response.status === 404) {
            return undefined;
        }
        if (response.status < 200 || response.status >= 300) {
            throw await toArmError(response, this.translate);
        }
        return (await parseJson(response)) as T;
    }

    /** GET a collection, following `nextLink`. */
    async list<T>(path: string, signal?: AbortSignal): Promise<T[]> {
        const items: T[] = [];
        let url: string | undefined = this.url(path);
        while (url) {
            const response = await this.sendGet(url, signal);
            if (response.status < 200 || response.status >= 300) {
                throw await toArmError(response, this.translate);
            }
            const body = (await parseJson(response)) as { value?: T[]; nextLink?: string } | undefined;
            items.push(...(body?.value ?? []));
            url = body?.nextLink;
        }
        return items;
    }

    /** PUT and wait for the long-running operation to finish. Returns the final resource when available. */
    async put<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T | undefined> {
        const url = this.url(path);
        let response: ArmHttpResponse;
        try {
            response = await this.send(
                'PUT',
                url,
                signal,
                JSON.stringify(body),
                this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            );
        } catch (error) {
            throw this.normalizeTransportError(error);
        }
        if (response.status < 200 || response.status >= 300) {
            throw await toArmError(response, this.translate);
        }
        const asyncOperationUrl = response.headers['azure-asyncoperation'];
        const locationUrl = response.headers['location'];
        const isAsync = response.status === 202 || (response.status === 201 && !!(asyncOperationUrl || locationUrl));
        if (!isAsync) {
            return (await parseJson(response)) as T;
        }
        if (asyncOperationUrl) {
            await this.pollAsyncOperation(asyncOperationUrl, response, signal);
            return this.get<T>(path, signal).catch(() => undefined);
        }
        if (locationUrl) {
            return this.pollLocation<T>(locationUrl, response, signal);
        }
        return undefined;
    }

    /**
     * DELETE and wait for the long-running operation to finish. Sent once (never retried). 200/204 complete
     * immediately; 202 (or 201 with LRO headers) polls `Azure-AsyncOperation`, else `Location`. Unlike {@link put}, the
     * resource is not re-read afterwards. Non-2xx responses, including 404, throw `ArmRequestFailed`; callers decide
     * what a 404 means.
     */
    async delete(path: string, signal?: AbortSignal): Promise<void> {
        let response: ArmHttpResponse;
        try {
            response = await this.send(
                'DELETE',
                this.url(path),
                signal,
                undefined,
                this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            );
        } catch (error) {
            throw this.normalizeTransportError(error);
        }
        if (response.status < 200 || response.status >= 300) {
            throw await toArmError(response, this.translate);
        }
        const asyncOperationUrl = response.headers['azure-asyncoperation'];
        const locationUrl = response.headers['location'];
        const isAsync = response.status === 202 || (response.status === 201 && !!(asyncOperationUrl || locationUrl));
        if (!isAsync) {
            return;
        }
        if (asyncOperationUrl) {
            await this.pollAsyncOperation(asyncOperationUrl, response, signal);
        } else if (locationUrl) {
            await this.pollLocation(locationUrl, response, signal);
        }
    }

    private async pollAsyncOperation(url: string, initial: ArmHttpResponse, signal?: AbortSignal): Promise<void> {
        const deadline = this.now() + this.lro.timeoutMs;
        let previous = initial;
        let attempt = 0;
        for (;;) {
            await this.waitBeforePoll(previous, attempt++, deadline, signal);
            const response = await this.sendGet(url, signal);
            previous = response;
            if (this.isRetryableStatus(response.status)) {
                continue;
            }
            if (response.status < 200 || response.status >= 300) {
                throw this.statusUnavailable(response.status);
            }
            const body = (await parseJson(response)) as {
                status?: string;
                error?: { code?: string; message?: string };
            };
            const status = body?.status;
            if (status === 'Succeeded') {
                return;
            }
            if (status === 'Failed' || status === 'Canceled') {
                throw new ResourceOperationError(
                    'OperationFailed',
                    body.error?.message || this.translate('operations.operationEndedWithStatus', { status }),
                    { serviceCode: body.error?.code },
                );
            }
        }
    }

    private async pollLocation<T>(url: string, initial: ArmHttpResponse, signal?: AbortSignal): Promise<T | undefined> {
        const deadline = this.now() + this.lro.timeoutMs;
        let previous = initial;
        let attempt = 0;
        for (;;) {
            await this.waitBeforePoll(previous, attempt++, deadline, signal);
            const response = await this.sendGet(url, signal);
            previous = response;
            if (response.status === 202 || this.isRetryableStatus(response.status)) {
                continue;
            }
            if (response.status === 204) {
                return undefined;
            }
            if (response.status >= 200 && response.status < 300) {
                return (await parseJson(response)) as T;
            }
            if (response.status === 401 || response.status === 403 || response.status === 404) {
                throw this.statusUnavailable(response.status);
            }
            throw await toArmError(response, this.translate);
        }
    }

    private isRetryableStatus(status: number): boolean {
        return status === 429 || status >= 500;
    }

    private statusUnavailable(status: number): ResourceOperationError {
        return new ResourceOperationError(
            'OperationStatusUnavailable',
            this.translate('operations.armOperationStatusUnavailable'),
            { status },
        );
    }

    private async waitBeforePoll(
        previous: ArmHttpResponse,
        attempt: number,
        deadline: number,
        signal?: AbortSignal,
    ): Promise<void> {
        const backoff = Math.min(this.lro.initialDelayMs * Math.pow(2, attempt), this.lro.maxDelayMs);
        const delay = parseRetryAfter(previous.headers['retry-after'], this.now()) ?? backoff;
        if (this.now() + delay > deadline) {
            throw new ResourceOperationError('OperationTimedOut', this.translate('operations.armOperationTimedOut'));
        }
        await this.sleep(delay, signal);
    }

    private async sendGet(url: string, signal?: AbortSignal): Promise<ArmHttpResponse> {
        const baseTimeout = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        for (let attempt = 0; ; attempt++) {
            try {
                return await this.send(
                    'GET',
                    url,
                    signal,
                    undefined,
                    baseTimeout * GET_RETRY_TIMEOUT_MULTIPLIERS[attempt],
                );
            } catch (error) {
                if (!(error instanceof TimeoutError) || attempt >= GET_RETRY_TIMEOUT_MULTIPLIERS.length - 1) {
                    throw this.normalizeTransportError(error);
                }
                await this.sleep(GET_RETRY_BACKOFF_MS, signal);
            }
        }
    }

    private async send(
        method: 'GET' | 'PUT' | 'DELETE',
        url: string,
        signal: AbortSignal | undefined,
        body: string | undefined,
        timeoutMs: number,
    ): Promise<ArmHttpResponse> {
        if (signal?.aborted) {
            throw abortError(this.translate('operations.aborted'));
        }
        const authorization = this.options.getAuthorizationHeader
            ? await this.options.getAuthorizationHeader()
            : undefined;
        // The form may have closed while the authorization header was pending; do not send the request then.
        if (signal?.aborted) {
            throw abortError(this.translate('operations.aborted'));
        }
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);
        const onAbort = () => controller.abort();
        signal?.addEventListener('abort', onAbort, { once: true });
        try {
            return await this.options.httpClient.send({
                method,
                url,
                headers: {
                    ...(authorization === undefined ? {} : { Authorization: authorization }),
                    'Content-Type': 'application/json',
                },
                body,
                signal: controller.signal,
            });
        } catch (error) {
            if (signal?.aborted) {
                throw abortError(this.translate('operations.aborted'));
            }
            if (timedOut) {
                throw new TimeoutError(this.translate('operations.requestTimedOut'));
            }
            throw error;
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        }
    }

    private normalizeTransportError(error: unknown): ResourceOperationError {
        if (error instanceof ResourceOperationError) {
            return error;
        }
        if (error instanceof TimeoutError) {
            return new ResourceOperationError('ArmRequestFailed', error.message, { serviceCode: 'RequestTimeout' });
        }
        const message = error instanceof Error ? error.message : String(error);
        return new ResourceOperationError('ArmRequestFailed', message, { cause: error });
    }
}
