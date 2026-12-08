/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import * as React from 'react';
import {
    CreateGraphForm,
    CreateGremlinDatabaseForm,
    DeleteGraphForm,
    DeleteGremlinDatabaseForm,
    LegacyCreateGraphForm,
    LegacyCreateGremlinDatabaseForm,
    LegacyDeleteGraphForm,
    LegacyDeleteGremlinDatabaseForm,
    useCreateGraph,
    useCreateGremlinDatabase,
    useDeleteGraph,
    useDeleteGremlinDatabase,
    type DeleteGraphController,
    type DeleteGremlinDatabaseController,
    type HostContext,
} from '../../src/gremlin/index.js';
import { defaultFormLayoutOptions, PreviewFrame, type FormLayoutOptions } from '../shared/preview.js';
import { createGraphState, getConfirmation, getDeleteTarget, type CardValues, type PreviewHost } from './fixtures.js';

interface FormProps {
    host: HostContext;
    previewHost: PreviewHost;
    values: CardValues;
    onComplete(message: string): void;
    /** Default ("Recommended setup") or legacy forms, theme and host panel width. */
    options?: FormLayoutOptions;
}

export const DatabasePreview = ({
    host,
    previewHost,
    values,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps): React.ReactElement => {
    const controller = useCreateGremlinDatabase(host, {
        onCreated: (event) => onComplete(`Created mock database ${event.databaseId}.`),
    });
    const { setDatabaseId } = controller;
    React.useEffect(() => {
        setDatabaseId(values.databaseId ?? '');
    }, [setDatabaseId, values]);
    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateGremlinDatabaseForm controller={controller} autoFocus={previewHost === 'explorer'} />
                ) : (
                    <LegacyCreateGremlinDatabaseForm controller={controller} autoFocus={previewHost === 'explorer'} />
                )}
            </PreviewFrame>
        </>
    );
};

/** Data Explorer's database menu opens New Graph with that database preselected; the Portal never does. */
export const GraphPreview = ({
    host,
    previewHost,
    values,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps): React.ReactElement => {
    const controller = useCreateGraph(host, {
        initialDatabaseId: previewHost === 'explorer' ? values.openFromDatabase : undefined,
        onCreated: (event) =>
            onComplete(
                `Created mock graph ${event.databaseId}.${event.containerId}${
                    event.databaseCreated ? ' (and its database)' : ''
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
            dispatch({ type: 'reset', state: createGraphState(values, context) });
        }
    }, [status, context, dispatch, values]);

    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateGraphForm controller={controller} autoFocus={previewHost === 'explorer'} />
                ) : (
                    <LegacyCreateGraphForm controller={controller} autoFocus={previewHost === 'explorer'} />
                )}
            </PreviewFrame>
        </>
    );
};

/** Picks the column's Portal target in the pickers, then types its confirmation and feedback, once each. */
const usePrefillDelete = (
    controller: DeleteGremlinDatabaseController | DeleteGraphController,
    values: CardValues,
    previewHost: PreviewHost,
): void => {
    const done = React.useRef({ database: false, graph: false, confirm: false, feedback: false });
    const target = previewHost === 'portal' ? getDeleteTarget(values, previewHost) : undefined;
    const confirmation = getConfirmation(values, previewHost);
    const { databasePicker, databaseId, selectDatabase, targetId, confirm, feedback } = controller;
    const graphPicker = controller.kind === 'container' ? controller.containerPicker : undefined;
    const graphId = controller.kind === 'container' ? controller.containerId : undefined;
    const selectGraph = controller.kind === 'container' ? controller.selectContainer : undefined;

    // A picker reports "ready" with no options before its first load, so wait until the target is listed.
    React.useEffect(() => {
        if (
            target &&
            !done.current.database &&
            !databaseId &&
            databasePicker.status === 'ready' &&
            databasePicker.options.includes(target.databaseId)
        ) {
            done.current.database = true;
            selectDatabase(target.databaseId);
        }
    }, [target, databasePicker, databaseId, selectDatabase]);

    React.useEffect(() => {
        if (
            target?.graphId &&
            selectGraph &&
            graphPicker &&
            !done.current.graph &&
            !graphId &&
            databaseId === target.databaseId &&
            graphPicker.status === 'ready' &&
            graphPicker.options.includes(target.graphId)
        ) {
            done.current.graph = true;
            selectGraph(target.graphId);
        }
    }, [target, graphPicker, graphId, databaseId, selectGraph]);

    React.useEffect(() => {
        if (confirmation !== undefined && targetId && !done.current.confirm) {
            done.current.confirm = true;
            confirm.setText(confirmation);
        }
    }, [confirmation, targetId, confirm]);

    React.useEffect(() => {
        if (values.feedback !== undefined && feedback.visible && !done.current.feedback) {
            done.current.feedback = true;
            feedback.setText(values.feedback);
        }
    }, [values.feedback, feedback]);
};

interface DeleteProps extends FormProps {
    databaseId?: string;
    graphId?: string;
}

/** Data Explorer passes the ids of the tree node; the Portal panes start with pickers (D1). */
export const DeleteDatabasePreview = ({
    host,
    previewHost,
    values,
    databaseId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteGremlinDatabase(host, {
        databaseId: previewHost === 'explorer' ? databaseId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock database ${event.databaseId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}${
                    event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''
                }.`,
            ),
    });
    usePrefillDelete(controller, values, previewHost);
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteGremlinDatabaseForm controller={controller} />
            ) : (
                <LegacyDeleteGremlinDatabaseForm controller={controller} />
            )}
        </PreviewFrame>
    );
};

export const DeleteGraphPreview = ({
    host,
    previewHost,
    values,
    databaseId,
    graphId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteGraph(host, {
        databaseId: previewHost === 'explorer' ? databaseId : undefined,
        graphId: previewHost === 'explorer' ? graphId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock graph ${event.databaseId}.${event.containerId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}${
                    event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''
                }.`,
            ),
    });
    usePrefillDelete(controller, values, previewHost);
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteGraphForm controller={controller} />
            ) : (
                <LegacyDeleteGraphForm controller={controller} />
            )}
        </PreviewFrame>
    );
};
