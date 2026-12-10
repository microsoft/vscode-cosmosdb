/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { makeStyles, tokens } from '@fluentui/react-components';

/** Body spacing of the "Recommended setup" design forms (sections separated by dividers, roomier padding). */
export const useSetupFormStyles = makeStyles({
    body: {
        rowGap: tokens.spacingVerticalXL,
        paddingTop: tokens.spacingVerticalXL,
        paddingLeft: tokens.spacingHorizontalXL,
        paddingRight: tokens.spacingHorizontalXL,
    },
});
