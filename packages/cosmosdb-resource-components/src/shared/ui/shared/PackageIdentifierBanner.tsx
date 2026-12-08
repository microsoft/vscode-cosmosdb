/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// TEMPORARY: see core/packageInfo.ts.
import { MessageBar, MessageBarBody } from '@fluentui/react-components';
import * as React from 'react';
import { PACKAGE_NAME, PACKAGE_VERSION } from '../../core/packageInfo.js';

export const PackageIdentifierBanner: React.FunctionComponent<{ className: string }> = ({ className }) => (
    <MessageBar data-testid="package-identifier-banner" intent="info" layout="multiline" className={className}>
        <MessageBarBody>
            🧩 This form is rendered by <code>{PACKAGE_NAME}</code> v{PACKAGE_VERSION}
        </MessageBarBody>
    </MessageBar>
);
