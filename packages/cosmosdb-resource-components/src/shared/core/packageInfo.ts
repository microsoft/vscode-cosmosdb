/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// TEMPORARY: identifies UI rendered by this package in its hosts; delete with its usages afterwards.
export const PACKAGE_NAME = '@azure/cosmosdb-resource-components';
/** Must match package.json (checked by test/packageInfo.test.ts). */
export const PACKAGE_VERSION = '0.1.0';
/** Added to every ARM and data-plane request the package sends. */
export const PACKAGE_REQUEST_HEADER = 'x-ms-cosmos-resource-creator';
export const PACKAGE_REQUEST_HEADER_VALUE = `cosmosdb-resource-components/${PACKAGE_VERSION}`;
