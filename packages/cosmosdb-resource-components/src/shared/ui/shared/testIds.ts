/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as React from 'react';

/** Normalize host-supplied element IDs without using labels or generated React IDs. */
export const getTestId = (id: string): string =>
    id
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/[._]/g, '-')
        .toLowerCase();

/** Fluent slot types omit data attributes; keep the native attributes typed rather than casting the slot. */
export const testIdProps = (
    testId: string,
): Omit<React.HTMLAttributes<HTMLElement>, 'children' | 'popover'> & { 'data-testid': string } => ({
    'data-testid': testId,
});
