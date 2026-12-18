/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AccountCoordinates } from '../types/account.js';
import { ResourceOperationError } from '../types/errors.js';

export const DEFAULT_ARM_ENDPOINT = 'https://management.azure.com';
/** Data Explorer parity (decision #16). Portal passes its own version through `HostContext.arm.apiVersion`. */
export const DEFAULT_ARM_API_VERSION = '2025-11-01-preview';

/** Encodes one ARM path segment (a resource name). */
export const armSegment = (value: string): string => {
    if (value === '.' || value === '..') {
        throw new ResourceOperationError('Validation', 'ARM resource names cannot be "." or "..".');
    }

    return encodeURIComponent(value);
};

export const accountPath = ({ subscriptionId, resourceGroup, accountName }: AccountCoordinates): string =>
    `/subscriptions/${armSegment(subscriptionId)}/resourceGroups/${armSegment(resourceGroup)}` +
    `/providers/Microsoft.DocumentDB/databaseAccounts/${armSegment(accountName)}`;

export const throughputSettingsPath = (resourcePath: string): string => `${resourcePath}/throughputSettings/default`;

export const buildArmUrl = (endpoint: string | undefined, path: string, apiVersion: string): string => {
    const url = new URL(path, (endpoint || DEFAULT_ARM_ENDPOINT).replace(/\/+$/, '') + '/');
    url.searchParams.set('api-version', apiVersion);
    return url.href;
};
