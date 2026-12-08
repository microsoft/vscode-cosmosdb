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
    getDefaultSession,
    getScenario,
    getWorkflow,
    resolveCard,
    workflows,
    type ExplorerSession,
    type PreviewHost,
    type Scenario,
    type Workflow,
} from './fixtures.js';
import { DeleteKeyspacePreview, DeleteTablePreview, KeyspacePreview, TablePreview } from './Forms.js';
import { createMockSession, PLAYGROUND_PROXY_TIMEOUT_MS, type MockSession } from './mockHost.js';

const workflowLabels: Record<Workflow, string> = {
    'create-keyspace': 'New Keyspace',
    'create-table': 'Add Table',
    'delete-keyspace': 'Delete Keyspace',
    'delete-table': 'Delete Table',
};

const sessionLabels: Record<ExplorerSession, string> = {
    E: 'E: Entra ID (ARM + proxy)',
    'E-RBAC': 'E-RBAC: Entra ID, Cassandra RBAC (proxy adds x-ms-entraid-token)',
    'E-CS': 'E-CS: connection string (SDK + connection-string proxy)',
    'E-SDK': 'E-SDK: Entra ID with enableSDKoperations (SDK + proxy)',
};

const SessionPreview = ({
    session,
    initialWorkflow,
    values,
    previewHost,
    options,
}: {
    session: MockSession;
    initialWorkflow: Workflow;
    values: ReturnType<typeof resolveCard>;
    previewHost: PreviewHost;
    options: FormLayoutOptions;
}): React.ReactElement => {
    const snapshot = React.useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [workflow, setWorkflow] = React.useState<Workflow>(initialWorkflow);
    const [keyspaceId, setKeyspaceId] = React.useState(values.target?.keyspaceId ?? snapshot.keyspaces[0]?.id ?? '');
    const [tableId, setTableId] = React.useState(
        () => values.target?.tableId ?? snapshot.keyspaces.find((item) => item.id === keyspaceId)?.tables[0]?.id ?? '',
    );
    const [message, setMessage] = React.useState('');
    const keyspace = snapshot.keyspaces.find((item) => item.id === keyspaceId);
    const props = { host: session.host, previewHost, values, onComplete: setMessage, options };
    const deleting = workflow === 'delete-keyspace' || workflow === 'delete-table';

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
                            checked={snapshot.settings.proxyHang}
                            onChange={(event) => session.setSettings({ proxyHang: event.target.checked })}
                        />
                        Proxy never answers ({PLAYGROUND_PROXY_TIMEOUT_MS / 1000} s timeout)
                    </label>
                )}
            </section>
            {deleting && previewHost === 'explorer' && (
                <section className="controls" aria-label="Explorer delete target">
                    <label>
                        Target keyspace
                        <select
                            value={keyspaceId}
                            onChange={(event) => {
                                setKeyspaceId(event.target.value);
                                setTableId(
                                    snapshot.keyspaces.find((item) => item.id === event.target.value)?.tables[0]?.id ??
                                        '',
                                );
                                setMessage('');
                            }}
                        >
                            <option value="">Select a keyspace</option>
                            {snapshot.keyspaces.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.id}
                                </option>
                            ))}
                        </select>
                    </label>
                    {workflow === 'delete-table' && (
                        <label>
                            Target table
                            <select
                                value={tableId}
                                onChange={(event) => {
                                    setTableId(event.target.value);
                                    setMessage('');
                                }}
                            >
                                <option value="">Select a table</option>
                                {keyspace?.tables.map((item) => (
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
                    {workflow === 'create-keyspace' && <KeyspacePreview {...props} />}
                    {workflow === 'create-table' && <TablePreview {...props} />}
                    {workflow === 'delete-keyspace' &&
                        (previewHost === 'portal' || keyspaceId ? (
                            <DeleteKeyspacePreview key={keyspaceId} {...props} keyspaceId={keyspaceId} />
                        ) : (
                            <p>Select a target keyspace.</p>
                        ))}
                    {workflow === 'delete-table' &&
                        (previewHost === 'portal' || (keyspaceId && tableId) ? (
                            <DeleteTablePreview
                                key={`${keyspaceId}/${tableId}`}
                                {...props}
                                keyspaceId={keyspaceId}
                                tableId={tableId}
                            />
                        ) : (
                            <p>Select a target keyspace and table.</p>
                        ))}
                </section>
                <aside aria-label="Mock inspector">
                    <h2>In-memory keyspaces</h2>
                    <p>
                        Changes survive workflow switches, but reset with the host, session, account, card or variant.
                        &quot;Delete elsewhere&quot; removes a resource without a request, like the cards&apos; az CLI
                        step.
                    </p>
                    <ul className="inventory">
                        {snapshot.keyspaces.map((item) => (
                            <li key={item.id}>
                                <strong>{item.id}</strong> {item.offer ? '(shared throughput)' : ''}{' '}
                                <button type="button" className="link" onClick={() => session.deleteElsewhere(item.id)}>
                                    Delete elsewhere
                                </button>
                                <ul>
                                    {item.tables.map((table) => (
                                        <li key={table.id}>
                                            {table.id}{' '}
                                            {table.offer
                                                ? `(${
                                                      table.offer.autoscale
                                                          ? `autoscale ${table.offer.autoscale}`
                                                          : `manual ${table.offer.throughput}`
                                                  } RU/s)`
                                                : ''}{' '}
                                            <button
                                                type="button"
                                                className="link"
                                                onClick={() => session.deleteElsewhere(item.id, table.id)}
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
                        <summary>Resource JSON (schemas, ARM bodies, CQL)</summary>
                        <pre>{JSON.stringify(snapshot.keyspaces, undefined, 2)}</pre>
                    </details>
                    <h2>Mock requests ({snapshot.requests.length})</h2>
                    <p>
                        No Azure requests or credentials. ARM, SDK and Cassandra proxy calls are intercepted in memory.
                    </p>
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

const hostLabel = (scenario: Scenario): string =>
    scenario.hosts === 'explorer' ? 'Explorer only' : scenario.hosts === 'portal' ? 'Portal only' : 'Both hosts';

export const CassandraApp = (): React.ReactElement => {
    const [scenarioId, setScenarioId] = React.useState('NK-01');
    const [variantIndex, setVariantIndex] = React.useState(0);
    const [accountId, setAccountId] = React.useState('K1');
    const [previewHost, setPreviewHost] = React.useState<PreviewHost>('portal');
    const [explorerSession, setExplorerSession] = React.useState<ExplorerSession>('E');
    const [reset, setReset] = React.useState(0);
    const [layoutOptions, setLayoutOptions] = React.useState<FormLayoutOptions>(defaultFormLayoutOptions);
    const scenario = getScenario(scenarioId);
    const values = React.useMemo(() => resolveCard(scenario, variantIndex), [scenario, variantIndex]);
    const session = React.useMemo(
        () => createMockSession({ scenario, values, accountId, previewHost, session: explorerSession }),
        // Reset intentionally creates a fresh in-memory session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [scenario, values, accountId, previewHost, explorerSession, reset],
    );

    const selectScenario = (next: Scenario): void => {
        setScenarioId(next.id);
        setVariantIndex(0);
        setAccountId(next.account);
        setExplorerSession(getDefaultSession(next));
        if (next.hosts !== 'both') {
            setPreviewHost(choice(next.hosts, ['portal', 'explorer']));
        }
    };

    return (
        <main className="playground">
            <header>
                <span className="mock-badge">MOCK DATA ONLY</span>
                <h1>Cassandra resource manager playground</h1>
                <p>
                    New Keyspace, Add Table, Delete Keyspace and Delete Table from <code>/cassandra</code>, with the
                    manual test cards as presets. Edit package source and save to preview changes.
                </p>
            </header>
            <section className="controls" aria-label="Preview configuration">
                <label>
                    Host UI
                    <select
                        value={previewHost}
                        onChange={(event) => setPreviewHost(choice(event.target.value, ['portal', 'explorer']))}
                    >
                        <option value="portal">Portal (ARM only, parsed schema)</option>
                        <option value="explorer">Data Explorer (proxy CQL)</option>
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
                <label className="scenario-select">
                    Manual test card
                    <select value={scenarioId} onChange={(event) => selectScenario(getScenario(event.target.value))}>
                        {fixtures.scenarios.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.id}: {item.title}
                            </option>
                        ))}
                    </select>
                </label>
                {scenario.variants && (
                    <label>
                        Variant
                        <select value={variantIndex} onChange={(event) => setVariantIndex(Number(event.target.value))}>
                            {scenario.variants.map((item, index) => (
                                <option key={item.label} value={index}>
                                    {item.label}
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
                    {scenario.id}: {scenario.title} ({hostLabel(scenario)})
                </h2>
                {scenario.notSimulated && (
                    <p>
                        <strong>Not simulated:</strong> {scenario.notSimulated}
                    </p>
                )}
                {scenario.steps && (
                    <p>
                        <strong>Steps:</strong> {scenario.steps}
                    </p>
                )}
                <p className="expected">{values.expected}</p>
                {accountId !== scenario.account && (
                    <p>
                        Account override active. The card expects {scenario.account}; its expectations may no longer
                        apply.
                    </p>
                )}
                {scenario.hosts !== 'both' && scenario.hosts !== previewHost && (
                    <p>Host override active. The card is for {hostLabel(scenario)}.</p>
                )}
                {scenario.serviceDependent && (
                    <p>
                        <strong>Service-dependent card ([S] / [SCn]):</strong> the mock&apos;s outcome is an assumption,
                        not an Azure result.
                    </p>
                )}
                <details>
                    <summary>Fixture source and limitations</summary>
                    <p>{fixtures.source}</p>
                    <p>{fixtures.notes}</p>
                    <pre>{JSON.stringify(values, undefined, 2)}</pre>
                </details>
            </section>
            <SessionPreview
                key={`${scenarioId}/${variantIndex}/${accountId}/${previewHost}/${explorerSession}/${reset}`}
                session={session}
                initialWorkflow={getWorkflow(values)}
                values={values}
                previewHost={previewHost}
                options={layoutOptions}
            />
        </main>
    );
};
