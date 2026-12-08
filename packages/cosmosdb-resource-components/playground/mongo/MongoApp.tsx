/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import * as React from 'react';
import { defaultFormLayoutOptions, FormLayoutControls, type FormLayoutOptions } from '../shared/preview.js';
import {
    accountPresets,
    choice,
    explorerSessions,
    workflows,
    type ExplorerSession,
    type PreviewHost,
    type Workflow,
} from './fixtures.js';
import { CollectionPreview, DatabasePreview, DeleteCollectionPreview, DeleteDatabasePreview } from './Forms.js';
import { createMockSession, type MockFeatureFlags, type MockSession } from './mockHost.js';

const workflowLabels: Record<Workflow, string> = {
    'create-database': 'New Database',
    'create-collection': 'New Collection',
    'delete-database': 'Delete Database',
    'delete-collection': 'Delete Collection',
};

const sessionLabels: Record<ExplorerSession, string> = {
    E: 'E: Entra ID (ARM)',
    'E-RBAC': 'E-RBAC: Entra ID, Mongo RBAC (ARM; proxy would add x-ms-entraid-token)',
    'E-CS': 'E-CS: connection string (SDK + connection-string proxy)',
    'E-SDK': 'E-SDK: Entra ID with enableSDKoperations (SDK + proxy)',
};

const SessionPreview = ({
    session,
    previewHost,
    options,
}: {
    session: MockSession;
    previewHost: PreviewHost;
    options: FormLayoutOptions;
}): React.ReactElement => {
    const snapshot = React.useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [workflow, setWorkflow] = React.useState<Workflow>('create-collection');
    const [databaseId, setDatabaseId] = React.useState(snapshot.databases[0]?.id ?? '');
    const [collectionId, setCollectionId] = React.useState(snapshot.databases[0]?.collections[0]?.id ?? '');
    const [openFromDatabase, setOpenFromDatabase] = React.useState('');
    const [message, setMessage] = React.useState('');
    const database = snapshot.databases.find((item) => item.id === databaseId);
    const props = { host: session.host, previewHost, onComplete: setMessage, options };
    const deleting = workflow === 'delete-database' || workflow === 'delete-collection';

    return (
        <>
            <section className="controls" aria-label="Mock behavior">
                <label>
                    Workflow
                    <select
                        value={workflow}
                        onChange={(event) => {
                            setWorkflow(choice(event.target.value, workflows));
                            setMessage('');
                        }}
                    >
                        {workflows.map((item) => (
                            <option key={item} value={item}>
                                {workflowLabels[item]}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Mock latency
                    <select
                        value={snapshot.settings.latency}
                        onChange={(event) => session.setSettings({ latency: Number(event.target.value) })}
                    >
                        <option value={0}>Instant</option>
                        <option value={200}>200 ms</option>
                        <option value={1500}>1500 ms (loading preview)</option>
                    </select>
                </label>
                <label className="checkbox">
                    <input
                        type="checkbox"
                        checked={snapshot.settings.failReads}
                        onChange={(event) => session.setSettings({ failReads: event.target.checked })}
                    />
                    Simulate read 403 (then reload form)
                </label>
                <label className="checkbox">
                    <input
                        type="checkbox"
                        checked={snapshot.settings.failWrites}
                        onChange={(event) => session.setSettings({ failWrites: event.target.checked })}
                    />
                    Simulate write 403 (Reader)
                </label>
                {previewHost === 'explorer' && (
                    <label className="checkbox">
                        <input
                            type="checkbox"
                            checked={snapshot.settings.proxyForbidden}
                            onChange={(event) => session.setSettings({ proxyForbidden: event.target.checked })}
                        />
                        Proxy answers 403 (resolves as success, K1)
                    </label>
                )}
                {workflow === 'create-collection' && previewHost === 'explorer' && (
                    <label>
                        Open from database menu
                        <select value={openFromDatabase} onChange={(event) => setOpenFromDatabase(event.target.value)}>
                            <option value="">No (global New Collection)</option>
                            {snapshot.databases.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.id}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
            </section>
            {deleting && previewHost === 'explorer' && (
                <section className="controls" aria-label="Explorer delete target">
                    <label>
                        Target database
                        <select
                            value={databaseId}
                            onChange={(event) => {
                                setDatabaseId(event.target.value);
                                setCollectionId(
                                    snapshot.databases.find((item) => item.id === event.target.value)?.collections[0]
                                        ?.id ?? '',
                                );
                                setMessage('');
                            }}
                        >
                            <option value="">Select a database</option>
                            {snapshot.databases.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.id}
                                </option>
                            ))}
                        </select>
                    </label>
                    {workflow === 'delete-collection' && (
                        <label>
                            Target collection
                            <select
                                value={collectionId}
                                onChange={(event) => {
                                    setCollectionId(event.target.value);
                                    setMessage('');
                                }}
                            >
                                <option value="">Select a collection</option>
                                {database?.collections.map((item) => (
                                    <option key={item.id} value={item.id}>
                                        {item.id}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                </section>
            )}
            <div className="workspace">
                <section className="form-preview" aria-label="Form preview">
                    <h2>{workflowLabels[workflow]}</h2>
                    {message && (
                        <p className="success" role="status">
                            {message}
                        </p>
                    )}
                    {workflow === 'create-database' && <DatabasePreview {...props} />}
                    {workflow === 'create-collection' && (
                        <CollectionPreview
                            key={openFromDatabase}
                            {...props}
                            initialDatabaseId={openFromDatabase || undefined}
                        />
                    )}
                    {workflow === 'delete-database' &&
                        (previewHost === 'portal' || databaseId ? (
                            <DeleteDatabasePreview key={databaseId} {...props} databaseId={databaseId} />
                        ) : (
                            <p>Select a target database.</p>
                        ))}
                    {workflow === 'delete-collection' &&
                        (previewHost === 'portal' || (databaseId && collectionId) ? (
                            <DeleteCollectionPreview
                                key={`${databaseId}/${collectionId}`}
                                {...props}
                                databaseId={databaseId}
                                collectionId={collectionId}
                            />
                        ) : (
                            <p>Select a target database and collection.</p>
                        ))}
                </section>
                <aside aria-label="Mock inspector">
                    <h2>In-memory databases</h2>
                    <ul className="inventory">
                        {snapshot.databases.map((item) => (
                            <li key={item.id}>
                                <strong>{item.id}</strong> {item.offer ? '(shared throughput)' : ''}
                                <ul>
                                    {item.collections.map((collection) => (
                                        <li key={collection.id}>
                                            {collection.id}{' '}
                                            {collection.offer
                                                ? `(${
                                                      collection.offer.autoscale
                                                          ? `autoscale ${collection.offer.autoscale}`
                                                          : `manual ${collection.offer.throughput}`
                                                  } RU/s)`
                                                : ''}
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                    <details>
                        <summary>Resource JSON (ARM and proxy bodies)</summary>
                        <pre>{JSON.stringify(snapshot.databases, undefined, 2)}</pre>
                    </details>
                    <h2>Mock requests ({snapshot.requests.length})</h2>
                    <p>No Azure requests or credentials. ARM, SDK and Mongo proxy calls are intercepted in memory.</p>
                    {snapshot.requests.length === 0 && <p>No transport calls yet.</p>}
                    {[...snapshot.requests].reverse().map((request, index) => (
                        <details key={snapshot.requests.length - index}>
                            <summary>
                                {request.transport} {request.operation} - {request.status}
                            </summary>
                            <pre>{JSON.stringify(request, undefined, 2)}</pre>
                        </details>
                    ))}
                </aside>
            </div>
        </>
    );
};

export const MongoApp = (): React.ReactElement => {
    const [accountId, setAccountId] = React.useState('M1');
    const [previewHost, setPreviewHost] = React.useState<PreviewHost>('portal');
    const [explorerSession, setExplorerSession] = React.useState<ExplorerSession>('E');
    const [flags, setFlags] = React.useState<MockFeatureFlags>({
        enableFixedCollectionWithSharedThroughput: false,
        partitionKeyDefault: false,
        ttl90Days: false,
    });
    const [reset, setReset] = React.useState(0);
    const [layoutOptions, setLayoutOptions] = React.useState<FormLayoutOptions>(defaultFormLayoutOptions);
    const session = React.useMemo(
        () => createMockSession({ accountId, previewHost, session: explorerSession, featureFlags: flags }),
        // Reset intentionally creates a fresh in-memory session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [accountId, previewHost, explorerSession, flags, reset],
    );
    const flag = (name: keyof MockFeatureFlags, label: string): React.ReactElement => (
        <label className="checkbox">
            <input
                type="checkbox"
                checked={flags[name]}
                onChange={(event) => setFlags((current) => ({ ...current, [name]: event.target.checked }))}
            />
            {label}
        </label>
    );

    return (
        <main className="playground">
            <header>
                <span className="mock-badge">MOCK DATA ONLY</span>
                <h1>MongoDB resource manager playground</h1>
                <p>
                    New Database, New Collection, Delete Database and Delete Collection from <code>/mongo</code>. Edit
                    package source and save to preview changes.
                </p>
            </header>
            <section className="controls" aria-label="Preview configuration">
                <label>
                    Host UI
                    <select
                        value={previewHost}
                        onChange={(event) => setPreviewHost(choice(event.target.value, ['portal', 'explorer']))}
                    >
                        <option value="portal">Portal (ARM only)</option>
                        <option value="explorer">Data Explorer (ARM, SDK or Mongo proxy)</option>
                    </select>
                </label>
                {previewHost === 'explorer' && (
                    <label>
                        Explorer session
                        <select
                            value={explorerSession}
                            onChange={(event) => setExplorerSession(choice(event.target.value, explorerSessions))}
                        >
                            {explorerSessions.map((item) => (
                                <option key={item} value={item}>
                                    {sessionLabels[item]}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                <label>
                    Account preset
                    <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                        {accountPresets.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.id}: {item.label}
                            </option>
                        ))}
                    </select>
                </label>
                {previewHost === 'explorer' && (
                    <>
                        {flag('enableFixedCollectionWithSharedThroughput', 'enableFixedCollectionWithSharedThroughput')}
                        {flag('partitionKeyDefault', 'partitionKeyDefault (shard key _id)')}
                        {flag('ttl90Days', 'ttl90Days')}
                    </>
                )}
                <button type="button" onClick={() => setReset((value) => value + 1)}>
                    Reset data
                </button>
            </section>
            <FormLayoutControls options={layoutOptions} onChange={setLayoutOptions} />
            <SessionPreview
                key={`${accountId}/${previewHost}/${explorerSession}/${reset}`}
                session={session}
                previewHost={previewHost}
                options={layoutOptions}
            />
        </main>
    );
};
