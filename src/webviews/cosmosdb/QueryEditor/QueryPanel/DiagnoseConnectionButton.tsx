/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { NetworkCheckRegular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { ToolbarOverflowButton } from '../../../common/ToolbarOverflow/ToolbarOverflowButton';
import { type ToolbarOverflowItemProps } from '../../../common/ToolbarOverflow/ToolbarOverflowItem';
import { useQueryEditorDispatcher, useQueryEditorState } from '../state/QueryEditorContext';

export function DiagnoseConnectionButton({ ref, type }: ToolbarOverflowItemProps<HTMLButtonElement>) {
    const dispatcher = useQueryEditorDispatcher();
    const { isConnected, isChangingConnection } = useQueryEditorState();
    const label = l10n.t('Diagnose Connection');
    return (
        <ToolbarOverflowButton
            ref={ref}
            type={type}
            ariaLabel={label}
            content={label}
            tooltip={l10n.t('Check the current container or choose a connection to diagnose')}
            tooltipRelationship="description"
            showButtonText={false}
            icon={<NetworkCheckRegular aria-hidden />}
            onClick={() => dispatcher.diagnoseConnection(isConnected && !isChangingConnection)}
        />
    );
}
