/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import * as React from 'react';
import {
    CreateTablesTableForm,
    DeleteTablesTableForm,
    LegacyCreateTablesTableForm,
    LegacyDeleteTablesTableForm,
    useCreateTablesTable,
    useDeleteTablesTable,
    type HostContext,
} from '../../src/tables/index.js';
import { defaultFormLayoutOptions, PreviewFrame, type FormLayoutOptions } from '../shared/preview.js';
import { createTableState, type Preset, type PreviewHost } from './fixtures.js';

interface FormProps {
    host: HostContext;
    previewHost: PreviewHost;
    preset: Preset;
    onComplete(message: string): void;
    /** Default ("Recommended setup") or legacy forms, theme and host panel width. */
    options?: FormLayoutOptions;
}

export const CreateTablePreview = ({
    host,
    previewHost,
    preset,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps): React.ReactElement => {
    const controller = useCreateTablesTable(host, {
        onCreated: (event) =>
            onComplete(
                `Created mock table ${event.containerId} in ${event.databaseId}${
                    event.databaseCreated ? ' (and TablesDB)' : ''
                }.`,
            ),
    });
    const seeded = React.useRef(false);
    const { status, context, dispatch } = controller;
    React.useEffect(() => {
        if (status === 'loading') {
            seeded.current = false;
        }
        if (status === 'ready' && context && !seeded.current) {
            seeded.current = true;
            dispatch({ type: 'reset', state: createTableState(preset, context) });
        }
    }, [status, context, dispatch, preset]);

    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateTablesTableForm controller={controller} autoFocus={previewHost === 'explorer'} />
                ) : (
                    <LegacyCreateTablesTableForm controller={controller} autoFocus={previewHost === 'explorer'} />
                )}
            </PreviewFrame>
        </>
    );
};

/** Data Explorer passes the table of the tree node; the Portal pane starts with a table picker. */
export const DeleteTablePreview = ({
    host,
    previewHost,
    preset,
    tableId,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps & { tableId?: string }): React.ReactElement => {
    const controller = useDeleteTablesTable(host, {
        tableId: previewHost === 'explorer' ? tableId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock table ${event.containerId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}${
                    event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''
                }.`,
            ),
    });
    const done = React.useRef({ table: false, confirm: false });
    const { containerPicker, containerId, selectContainer, targetId, confirm } = controller;

    // A picker reports "ready" with no options before its first load, so wait until the target is listed.
    React.useEffect(() => {
        if (
            previewHost === 'portal' &&
            tableId &&
            !done.current.table &&
            !containerId &&
            containerPicker.status === 'ready' &&
            containerPicker.options.includes(tableId)
        ) {
            done.current.table = true;
            selectContainer(tableId);
        }
    }, [previewHost, tableId, containerPicker, containerId, selectContainer]);

    React.useEffect(() => {
        if (preset.confirmation !== undefined && targetId && !done.current.confirm) {
            done.current.confirm = true;
            confirm.setText(preset.confirmation);
        }
    }, [preset.confirmation, targetId, confirm]);

    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteTablesTableForm controller={controller} />
            ) : (
                <LegacyDeleteTablesTableForm controller={controller} />
            )}
        </PreviewFrame>
    );
};
