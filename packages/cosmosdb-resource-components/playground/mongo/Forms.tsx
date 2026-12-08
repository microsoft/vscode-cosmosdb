/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import * as React from 'react';
import {
    CreateCollectionForm,
    CreateMongoDatabaseForm,
    DeleteCollectionForm,
    DeleteMongoDatabaseForm,
    LegacyCreateCollectionForm,
    LegacyCreateMongoDatabaseForm,
    LegacyDeleteCollectionForm,
    LegacyDeleteMongoDatabaseForm,
    useCreateCollection,
    useCreateMongoDatabase,
    useDeleteCollection,
    useDeleteMongoDatabase,
    type HostContext,
} from '../../src/mongo/index.js';
import { defaultFormLayoutOptions, PreviewFrame, type FormLayoutOptions } from '../shared/preview.js';
import { type PreviewHost } from './fixtures.js';

interface FormProps {
    host: HostContext;
    previewHost: PreviewHost;
    onComplete(message: string): void;
    /** Default ("Recommended setup") or legacy forms, theme and host panel width. */
    options?: FormLayoutOptions;
}

export const DatabasePreview = ({
    host,
    previewHost,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps): React.ReactElement => {
    const controller = useCreateMongoDatabase(host, {
        onCreated: (event) => onComplete(`Created mock database ${event.databaseId}.`),
    });
    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateMongoDatabaseForm controller={controller} autoFocus={previewHost === 'explorer'} />
                ) : (
                    <LegacyCreateMongoDatabaseForm controller={controller} autoFocus={previewHost === 'explorer'} />
                )}
            </PreviewFrame>
        </>
    );
};

export const CollectionPreview = ({
    host,
    previewHost,
    onComplete,
    initialDatabaseId,
    options = defaultFormLayoutOptions,
}: FormProps & { initialDatabaseId?: string }): React.ReactElement => {
    const controller = useCreateCollection(host, {
        initialDatabaseId,
        onCreated: (event) =>
            onComplete(
                `Created mock collection ${event.databaseId}.${event.containerId}${
                    event.databaseCreated ? ' (and its database)' : ''
                }.`,
            ),
    });
    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateCollectionForm
                        controller={controller}
                        autoFocus={previewHost === 'explorer'}
                        onAdvancedExpand={() => onComplete('Advanced section expanded (Data Explorer traces it).')}
                    />
                ) : (
                    <LegacyCreateCollectionForm
                        controller={controller}
                        autoFocus={previewHost === 'explorer'}
                        onAdvancedExpand={() => onComplete('Advanced section expanded (Data Explorer traces it).')}
                    />
                )}
            </PreviewFrame>
        </>
    );
};

interface DeleteProps extends FormProps {
    databaseId?: string;
    collectionId?: string;
}

/** Data Explorer passes the ids of the tree node; the Portal panes start with pickers (D1). */
export const DeleteDatabasePreview = ({
    host,
    previewHost,
    databaseId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteMongoDatabase(host, {
        databaseId: previewHost === 'explorer' ? databaseId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock database ${event.databaseId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}${
                    event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''
                }.`,
            ),
    });
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteMongoDatabaseForm controller={controller} />
            ) : (
                <LegacyDeleteMongoDatabaseForm controller={controller} />
            )}
        </PreviewFrame>
    );
};

export const DeleteCollectionPreview = ({
    host,
    previewHost,
    databaseId,
    collectionId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteCollection(host, {
        databaseId: previewHost === 'explorer' ? databaseId : undefined,
        collectionId: previewHost === 'explorer' ? collectionId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock collection ${event.databaseId}.${event.containerId}: ${
                    event.alreadyDeleted ? 'already deleted' : 'deleted'
                }${event.feedback !== undefined ? `; feedback "${event.feedback}"` : ''}.`,
            ),
    });
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteCollectionForm controller={controller} />
            ) : (
                <LegacyDeleteCollectionForm controller={controller} />
            )}
        </PreviewFrame>
    );
};
