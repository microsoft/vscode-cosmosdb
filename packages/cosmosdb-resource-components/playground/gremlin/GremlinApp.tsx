/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import * as React from 'react';
import { defaultFormLayoutOptions, FormLayoutControls, type FormLayoutOptions } from '../shared/preview.js';
import {
    choice,
    explorerSessions,
    fixtures,
    getDeleteTarget,
    getPreviewHost,
    getScenario,
    getSession,
    getWorkflow,
    resolveCard,
    workflows,
    type ExplorerSession,
    type PreviewHost,
    type Variant,
    type Workflow,
} from './fixtures.js';
import { DatabasePreview, DeleteDatabasePreview, DeleteGraphPreview, GraphPreview } from './Forms.js';
import { createMockSession, type MockSession } from './mockHost.js';

const workflowLabels: Record<Workflow, string> = {
    'create-database': 'New Database',
    'create-graph': 'New Graph',
    'delete-database': 'Delete Database',
    'delete-graph': 'Delete Graph',
};

const sessionLabels: Record<ExplorerSession, string> = {
    E: 'E: Entra ID (ARM)',
    'E-CS': 'E-CS: Gremlin connection string (SDK, account key; synthetic account, K11)',
    'E-SDK': 'E-SDK: Entra ID with enableSDKoperations (SDK, account key)',
    'E-SDK-RBAC': 'E-SDK-RBAC: enableSDKoperations with data-plane RBAC (writes refused)',
};

const hostLabels: Record<string, string> = {
    both: 'Explorer and Portal',
    explorer: 'Explorer only',
    portal: 'Portal only',
};

const SessionPreview = ({
    session,
    values,
    previewHost,
    options,
}: {
    session: MockSession;
    values: Variant;
    previewHost: PreviewHost;
    options: FormLayoutOptions;
}): React.ReactElement => {
    const snapshot = React.useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [workflow, setWorkflow] = React.useState<Workflow>(getWorkflow(values));
    const target = getDeleteTarget(values, 'explorer');
    const [databaseId, setDatabaseId] = React.useState(target?.databaseId ?? snapshot.databases[0]?.id ?? '');
    const [graphId, setGraphId] = React.useState(
        () => target?.graphId ?? snapshot.databases.find((item) => item.id === databaseId)?.graphs[0]?.id ?? '',
    );
    const [message, setMessage] = React.useState('');
    const database = snapshot.databases.find((item) => item.id === databaseId);
    const props = { host: session.host, previewHost, values, onComplete: setMessage, options };
    const deleting = workflow === 'delete-database' || workflow === 'delete-graph';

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
                    Simulate write 403 (Reader, read-only key)
                </label>
                <label className="checkbox">
                    <input
                        type="checkbox"
                        checked={snapshot.settings.failNextGraphWrite}
                        onChange={(event) => session.setSettings({ failNextGraphWrite: event.target.checked })}
                    />
                    Fail the next graph write (partial success, I8)
                </label>
            </section>
            {deleting && previewHost === 'explorer' && (
                <section className="controls" aria-label="Explorer delete target">
                    <label>
                        Target database
                        <select
                            value={databaseId}
                            onChange={(event) => {
                                setDatabaseId(event.target.value);
                                setGraphId(
                                    snapshot.databases.find((item) => item.id === event.target.value)?.graphs[0]?.id ??
                                        '',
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
                    {workflow === 'delete-graph' && (
                        <label>
                            Target graph
                            <select
                                value={graphId}
                                onChange={(event) => {
                                    setGraphId(event.target.value);
                                    setMessage('');
                                }}
                            >
                                <option value="">Select a graph</option>
                                {database?.graphs.map((item) => (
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
                    {workflow === 'create-graph' && <GraphPreview {...props} />}
                    {workflow === 'delete-database' &&
                        (previewHost === 'portal' || databaseId ? (
                            <DeleteDatabasePreview key={databaseId} {...props} databaseId={databaseId} />
                        ) : (
                            <p>Select a target database.</p>
                        ))}
                    {workflow === 'delete-graph' &&
                        (previewHost === 'portal' || (databaseId && graphId) ? (
                            <DeleteGraphPreview
                                key={`${databaseId}/${graphId}`}
                                {...props}
                                databaseId={databaseId}
                                graphId={graphId}
                            />
                        ) : (
                            <p>Select a target database and graph.</p>
                        ))}
                </section>
                <aside aria-label="Mock inspector">
                    <h2>In-memory databases</h2>
                    <p>
                        Changes survive workflow switches, but reset with the card, column, host, session or account.
                        &quot;Delete elsewhere&quot; removes a resource without a request, like the cards&apos; az CLI
                        step.
                    </p>
                    {snapshot.databases.length === 0 && <p>No databases.</p>}
                    <ul className="inventory">
                        {snapshot.databases.map((item) => (
                            <li key={item.id}>
                                <strong>{item.id}</strong>{' '}
                                {item.offer
                                    ? `(shared ${
                                          item.offer.autoscale
                                              ? `autoscale ${item.offer.autoscale}`
                                              : item.offer.throughput
                                      } RU/s)`
                                    : ''}{' '}
                                <button type="button" className="link" onClick={() => session.deleteElsewhere(item.id)}>
                                    Delete elsewhere
                                </button>
                                <ul>
                                    {item.graphs.map((graph) => (
                                        <li key={graph.id}>
                                            {graph.id.length > 40
                                                ? `${graph.id.slice(0, 40)}… (${graph.id.length} characters)`
                                                : graph.id}{' '}
                                            {graph.offer
                                                ? `(${
                                                      graph.offer.autoscale
                                                          ? `autoscale ${graph.offer.autoscale}`
                                                          : `manual ${graph.offer.throughput}`
                                                  } RU/s)`
                                                : ''}{' '}
                                            <button
                                                type="button"
                                                className="link"
                                                onClick={() => session.deleteElsewhere(item.id, graph.id)}
                                            >
                                                Delete elsewhere
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                    <details>
                        <summary>Resource JSON (ARM bodies and SDK requests)</summary>
                        <pre>{JSON.stringify(snapshot.databases, undefined, 2)}</pre>
                    </details>
                    <h2>Mock requests ({snapshot.requests.length})</h2>
                    <p>No Azure requests or credentials. ARM and SDK calls are intercepted in memory.</p>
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

export const GremlinApp = (): React.ReactElement => {
    const [scenarioId, setScenarioId] = React.useState('NG-01');
    const [variantIndex, setVariantIndex] = React.useState(0);
    const [accountId, setAccountId] = React.useState('G1');
    const [previewHost, setPreviewHost] = React.useState<PreviewHost>('portal');
    const [explorerSession, setExplorerSession] = React.useState<ExplorerSession>('E');
    const [reset, setReset] = React.useState(0);
    const [layoutOptions, setLayoutOptions] = React.useState<FormLayoutOptions>(defaultFormLayoutOptions);
    const scenario = getScenario(scenarioId);
    const values = resolveCard(scenario, variantIndex);
    const session = React.useMemo(
        () => createMockSession({ values, accountId, previewHost, session: explorerSession }),
        // Reset intentionally creates a fresh in-memory session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [values, accountId, previewHost, explorerSession, reset],
    );

    // Every column brings its own host, account and session.
    const selectColumn = (nextScenarioId: string, nextIndex: number): void => {
        const next = resolveCard(getScenario(nextScenarioId), nextIndex);
        setScenarioId(nextScenarioId);
        setVariantIndex(nextIndex);
        setAccountId(next.account);
        setExplorerSession(getSession(next));
        setPreviewHost((current) => getPreviewHost(next, current));
    };

    return (
        <main className="playground">
            <header>
                <span className="mock-badge">MOCK DATA ONLY</span>
                <h1>Gremlin resource manager playground</h1>
                <p>
                    New Database, New Graph, Delete Database and Delete Graph from <code>/gremlin</code>, with the
                    manual test cards as presets: pick a card, then a column. Edit package source and save to preview
                    changes.
                </p>
            </header>
            <section className="controls" aria-label="Preview configuration">
                <label className="scenario-select">
                    Manual test card
                    <select value={scenarioId} onChange={(event) => selectColumn(event.target.value, 0)}>
                        {fixtures.scenarios.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.id}: {item.title}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Column
                    <select
                        value={variantIndex}
                        onChange={(event) => selectColumn(scenarioId, Number(event.target.value))}
                    >
                        {scenario.variants.map((item, index) => (
                            <option key={item.label} value={index}>
                                {item.label}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Host UI
                    <select
                        value={previewHost}
                        onChange={(event) => setPreviewHost(choice(event.target.value, ['portal', 'explorer']))}
                    >
                        <option value="portal">Portal (ARM only)</option>
                        <option value="explorer">Data Explorer (ARM or SDK)</option>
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
                    Account fixture
                    <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                        {fixtures.accounts.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.id}: {item.label}
                            </option>
                        ))}
                    </select>
                </label>
                <button type="button" onClick={() => setReset((value) => value + 1)}>
                    Reset card
                </button>
            </section>
            <FormLayoutControls options={layoutOptions} onChange={setLayoutOptions} />
            <section className="expectations" aria-label="Manual test expectations">
                <h2>
                    {scenario.id} · {scenario.title}: {values.label} ({hostLabels[values.hosts] ?? values.hosts})
                </h2>
                {values.fields && (
                    <table className="card-column">
                        <tbody>
                            {values.fields.map(([field, cell]) => (
                                <tr key={field}>
                                    <th scope="row">{field}</th>
                                    <td>{cell}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
                {values.steps && (
                    <p>
                        <strong>Steps:</strong> {values.steps}
                    </p>
                )}
                {values.notSimulated && (
                    <p>
                        <strong>Not simulated:</strong> {values.notSimulated}
                    </p>
                )}
                <p className="expected">
                    <strong>Expected:</strong> {values.expected}
                </p>
                {values.mockNote && (
                    <p>
                        <strong>Playground mock:</strong> {values.mockNote}
                    </p>
                )}
                {values.serviceDependent && (
                    <p>
                        <strong>Service-dependent column ([S]):</strong> the mock&apos;s outcome is an assumption, not
                        an Azure result.
                    </p>
                )}
                {accountId !== values.account && (
                    <p>
                        Account override active. The column expects {values.account}; its expectations may no longer
                        apply.
                    </p>
                )}
                {values.hosts !== 'both' && values.hosts !== previewHost && (
                    <p>Host override active. The column is for {hostLabels[values.hosts]}.</p>
                )}
                {previewHost === 'explorer' && explorerSession !== values.session && (
                    <p>Session override active. The column expects {values.session}.</p>
                )}
                <details>
                    <summary>Fixture source and limitations</summary>
                    <p>{fixtures.source}</p>
                    <p>{fixtures.notes}</p>
                    <pre>{JSON.stringify({ ...values, fields: undefined }, undefined, 2)}</pre>
                </details>
            </section>
            <SessionPreview
                key={`${scenarioId}/${variantIndex}/${accountId}/${previewHost}/${explorerSession}/${reset}`}
                session={session}
                values={values}
                previewHost={previewHost}
                options={layoutOptions}
            />
        </main>
    );
};
