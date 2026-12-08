/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from 'react';
import {
    createResourceService,
    createTranslator,
    type HostContext,
    type ResourceService,
    type Translate,
} from '../core/index.js';

export {
    isAbort,
    toCreateResourceError,
    useIsMounted,
    useSubmitAbort,
    type LoadStatus,
} from '../../shared/hooks/shared.js';

/** One service per host object. Hosts should keep `host` referentially stable (e.g. `useMemo`). */
export const useResourceService = (host: HostContext): ResourceService =>
    useMemo(() => createResourceService(host), [host]);

export const useTranslator = (host: HostContext): Translate =>
    useMemo(() => createTranslator(host.strings), [host.strings]);
