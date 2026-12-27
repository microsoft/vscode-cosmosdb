/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeleteRegular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { useCallback, useMemo } from 'react';
import { getShortcutDisplay, useCommandHotkey } from '../../../common/hotkeys';
import { ToolbarOverflowButton } from '../../../common/ToolbarOverflow/ToolbarOverflowButton';
import { type ToolbarOverflowItemProps } from '../../../common/ToolbarOverflow/ToolbarOverflowItem';
import { type QueryEditorHotkeyCommand, type QueryEditorHotkeyScope, ResultPanelHotkeys } from '../QueryEditorHotkeys';
import { useQueryEditorDispatcher, useQueryEditorState } from '../state/QueryEditorContext';
import { getSelectedDocumentIds } from './getSelectedDocumentIds';

export const DeleteItemButton = (props: ToolbarOverflowItemProps<HTMLButtonElement>) => {
    const state = useQueryEditorState();
    const dispatcher = useQueryEditorDispatcher();
    const label = l10n.t('Delete item');
    const selectedDocuments = useMemo(
        () =>
            getSelectedDocumentIds(state.selectedRows, state.currentQueryResult, state.partitionKey, state.deletedRows),
        [state.selectedRows, state.currentQueryResult, state.partitionKey, state.deletedRows],
    );

    const isEditDisabled =
        !state.isConnected ||
        state.isChangingConnection ||
        !state.isEditMode ||
        selectedDocuments.length === 0 ||
        state.isExecuting;

    const deleteSelectedItem = useCallback(() => {
        if (selectedDocuments.length === 1) {
            void dispatcher.deleteDocument(selectedDocuments[0], state.currentExecutionId);
        } else if (selectedDocuments.length > 1) {
            void dispatcher.deleteDocuments(selectedDocuments, state.currentExecutionId);
        }
    }, [dispatcher, selectedDocuments, state.currentExecutionId]);

    const deleteItemHotkeyTooltip = useMemo(() => getShortcutDisplay(ResultPanelHotkeys, 'DeleteItem'), []);

    useCommandHotkey<QueryEditorHotkeyScope, QueryEditorHotkeyCommand>(
        'resultPanel',
        'DeleteItem',
        deleteSelectedItem,
        { disabled: isEditDisabled },
    );

    return (
        <ToolbarOverflowButton
            ariaLabel={props.type === 'menuitem' ? label : l10n.t('Delete selected item(s)')}
            content={label}
            disabled={isEditDisabled}
            icon={<DeleteRegular />}
            hotkey={deleteItemHotkeyTooltip}
            onClick={deleteSelectedItem}
            showButtonText={false}
            tooltip={l10n.t('Delete selected item(s)')}
            type={props.type ?? 'button'}
        />
    );
};
