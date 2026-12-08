/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import * as React from 'react';
import {
    CreateKeyspaceForm,
    CreateTableForm,
    DeleteKeyspaceForm,
    DeleteTableForm,
    LegacyCreateKeyspaceForm,
    LegacyCreateTableForm,
    LegacyDeleteKeyspaceForm,
    LegacyDeleteTableForm,
    useCreateKeyspace,
    useCreateTable,
    useDeleteKeyspace,
    useDeleteTable,
    type HostContext,
} from '../../src/cassandra/index.js';
import { defaultFormLayoutOptions, PreviewFrame, type FormLayoutOptions } from '../shared/preview.js';
import { createTableState, getKeyspaceId, type CardValues, type PreviewHost } from './fixtures.js';

interface FormProps {
    host: HostContext;
    previewHost: PreviewHost;
    values: CardValues;
    onComplete(message: string): void;
    /** Default ("Recommended setup") or legacy forms, theme and host panel width. */
    options?: FormLayoutOptions;
}

export const KeyspacePreview = ({
    host,
    previewHost,
    values,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps): React.ReactElement => {
    const controller = useCreateKeyspace(host, {
        sharedThroughput: options.layout === 'default',
        onCreated: (event) => onComplete(`Created mock keyspace ${event.databaseId}.`),
    });
    const { setDatabaseId } = controller;
    React.useEffect(() => {
        setDatabaseId(getKeyspaceId(values));
    }, [setDatabaseId, values]);
    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateKeyspaceForm controller={controller} autoFocus={previewHost === 'explorer'} />
                ) : (
                    <LegacyCreateKeyspaceForm controller={controller} autoFocus={previewHost === 'explorer'} />
                )}
            </PreviewFrame>
        </>
    );
};

export const TablePreview = ({
    host,
    previewHost,
    values,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps): React.ReactElement => {
    const controller = useCreateTable(host, {
        initialKeyspaceId: values.openFromKeyspace,
        onCreated: (event) =>
            onComplete(
                `Created mock table ${event.databaseId}.${event.containerId}${
                    event.databaseCreated ? ' (and its keyspace)' : ''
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
            dispatch({ type: 'reset', state: createTableState(values, context, previewHost) });
        }
    }, [status, context, dispatch, values, previewHost]);

    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateTableForm controller={controller} autoFocus={previewHost === 'explorer'} />
                ) : (
                    <LegacyCreateTableForm controller={controller} autoFocus={previewHost === 'explorer'} />
                )}
            </PreviewFrame>
        </>
    );
};

interface DeleteProps extends FormProps {
    keyspaceId?: string;
    tableId?: string;
}

/** Data Explorer passes the ids of the tree node; the Portal panes start with pickers (D1). */
export const DeleteKeyspacePreview = ({
    host,
    previewHost,
    keyspaceId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteKeyspace(host, {
        keyspaceId: previewHost === 'explorer' ? keyspaceId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock keyspace ${event.databaseId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}${
                    event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''
                }.`,
            ),
    });
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteKeyspaceForm controller={controller} />
            ) : (
                <LegacyDeleteKeyspaceForm controller={controller} />
            )}
        </PreviewFrame>
    );
};

export const DeleteTablePreview = ({
    host,
    previewHost,
    keyspaceId,
    tableId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteTable(host, {
        keyspaceId: previewHost === 'explorer' ? keyspaceId : undefined,
        tableId: previewHost === 'explorer' ? tableId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock table ${event.databaseId}.${event.containerId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}${
                    event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''
                }.`,
            ),
    });
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteTableForm controller={controller} />
            ) : (
                <LegacyDeleteTableForm controller={controller} />
            )}
        </PreviewFrame>
    );
};
