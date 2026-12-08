/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import * as React from 'react';
import { defaultFormLayoutOptions, FormLayoutControls, type FormLayoutOptions } from '../shared/preview.js';
import {
    accounts,
    choice,
    explorerSessions,
    getPreset,
    presets,
    workflows,
    type ExplorerSession,
    type Preset,
    type PreviewHost,
    type Workflow,
} from './fixtures.js';
import { CreateTablePreview, DeleteTablePreview } from './Forms.js';
import { createMockSession, type MockSession } from './mockHost.js';

const workflowLabels: Record<Workflow, string> = {
    'create-table': 'New Table',
    'delete-table': 'Delete Table',
};

const sessionLabels: Record<ExplorerSession, string> = {
    E: 'E: Entra ID (ARM writes, SDK reads, T4)',
    'E-CS': 'E-CS: Table connection string (SDK, account key; synthetic account, K8)',
    'E-SDK': 'E-SDK: Entra ID with enableSDKoperations (SDK, account key)',
    'E-SDK-RBAC': 'E-SDK-RBAC: enableSDKoperations with data-plane RBAC (Entra token attempted, T16)',
};

const offerText = (offer: { throughput?: number; autoscale?: number } | undefined): string =>
    offer ? (offer.autoscale ? `autoscale ${offer.autoscale} RU/s` : `manual ${offer.throughput} RU/s`) : '';

const SessionPreview = ({
    session,
    preset,
    previewHost,
    options,
}: {
    session: MockSession;
    preset: Preset;
    previewHost: PreviewHost;
    options: FormLayoutOptions;
}): React.ReactElement => {
    const snapshot = React.useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [workflow, setWorkflow] = React.useState<Workflow>(preset.workflow);
    const [tableId, setTableId] = React.useState(preset.tableId ?? snapshot.tables[0]?.id ?? '');
    const [message, setMessage] = React.useState('');
    const props = { host: session.host, previewHost, preset, onComplete: setMessage, options };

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
                        checked={snapshot.settings.keyBasedWritesBlocked}
                        onChange={(event) => session.setSettings({ keyBasedWritesBlocked: event.target.checked })}
                    />
                    Key-based metadata writes disabled (SDK key writes rejected)
                </label>
            </section>
            {workflow === 'delete-table' && previewHost === 'explorer' && (
                <section className="controls" aria-label="Explorer delete target">
                    <label>
                        Target table (TablesDB)
                        <select
                            value={tableId}
                            onChange={(event) => {
                                setTableId(event.target.value);
                                setMessage('');
                            }}
                        >
                            <option value="">Select a table</option>
                            {snapshot.tables.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.id}
                                </option>
                            ))}
                        </select>
                    </label>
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
                    {workflow === 'create-table' && <CreateTablePreview {...props} />}
                    {workflow === 'delete-table' &&
                        (previewHost === 'portal' || tableId ? (
                            <DeleteTablePreview key={tableId} {...props} tableId={tableId} />
                        ) : (
                            <p>Select a target table.</p>
                        ))}
                </section>
                <aside aria-label="Mock inspector">
                    <h2>In-memory account</h2>
                    <p>
                        {snapshot.tablesDb
                            ? `TablesDB ${
                                  snapshot.tablesDb.offer
                                      ? `(shared ${offerText(snapshot.tablesDb.offer)})`
                                      : '(not shared)'
                              }`
                            : 'No TablesDB yet (new account).'}
                    </p>
                    {snapshot.tables.length === 0 && <p>No tables.</p>}
                    <ul className="inventory">
                        {snapshot.tables.map((table) => (
                            <li key={table.id}>
                                {table.id} {table.offer ? `(${offerText(table.offer)})` : ''}{' '}
                                <button
                                    type="button"
                                    className="link"
                                    onClick={() => session.deleteElsewhere(table.id)}
                                >
                                    Delete elsewhere
                                </button>
                            </li>
                        ))}
                    </ul>
                    <details>
                        <summary>Resource JSON (ARM bodies and SDK requests)</summary>
                        <pre>
                            {JSON.stringify({ tablesDb: snapshot.tablesDb, tables: snapshot.tables }, undefined, 2)}
                        </pre>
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

export const TablesApp = (): React.ReactElement => {
    const [presetId, setPresetId] = React.useState('1');
    const preset = getPreset(presetId);
    const [accountId, setAccountId] = React.useState(preset.account);
    const [previewHost, setPreviewHost] = React.useState<PreviewHost>('portal');
    const [explorerSession, setExplorerSession] = React.useState<ExplorerSession>(preset.session);
    const [readOfferHook, setReadOfferHook] = React.useState(!!preset.readOfferHook);
    const [reset, setReset] = React.useState(0);
    const [layoutOptions, setLayoutOptions] = React.useState<FormLayoutOptions>(defaultFormLayoutOptions);
    const session = React.useMemo(
        () =>
            createMockSession({
                accountId,
                previewHost,
                session: explorerSession,
                readOfferHook,
                settings: {
                    failReads: preset.failReads,
                    failWrites: preset.failWrites,
                    keyBasedWritesBlocked: preset.keyBasedWritesBlocked,
                },
            }),
        // Reset intentionally creates a fresh in-memory session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [preset, accountId, previewHost, explorerSession, readOfferHook, reset],
    );

    // Every preset brings its own account, host and session.
    const selectPreset = (id: string): void => {
        const next = getPreset(id);
        setPresetId(id);
        setAccountId(next.account);
        setExplorerSession(next.session);
        setReadOfferHook(!!next.readOfferHook);
        setPreviewHost((current) => (next.host === 'both' ? current : next.host));
    };

    return (
        <main className="playground">
            <header>
                <span className="mock-badge">MOCK DATA ONLY</span>
                <h1>Tables resource manager playground</h1>
                <p>
                    New Table and Delete Table from <code>/tables</code>, with the plan&apos;s manual cases (§14.1) as
                    presets. Every table lives in <code>TablesDB</code>; there is no New Database or Delete Database.
                    Edit package source and save to preview changes.
                </p>
            </header>
            <section className="controls" aria-label="Preview configuration">
                <label className="scenario-select">
                    Manual case
                    <select value={presetId} onChange={(event) => selectPreset(event.target.value)}>
                        {presets.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.id}: {item.title}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Host UI
                    <select
                        value={previewHost}
                        onChange={(event) =>
                            setPreviewHost(choice<PreviewHost>(event.target.value, ['portal', 'explorer']))
                        }
                    >
                        <option value="portal">Portal (ARM only)</option>
                        <option value="explorer">Data Explorer (ARM or SDK writes, SDK reads)</option>
                    </select>
                </label>
                {previewHost === 'explorer' ? (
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
                ) : (
                    <label className="checkbox">
                        <input
                            type="checkbox"
                            checked={readOfferHook}
                            onChange={(event) => setReadOfferHook(event.target.checked)}
                        />
                        Host supplies tablesDb.readOffer (T13)
                    </label>
                )}
                <label>
                    Account fixture
                    <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                        {accounts.map((item) => (
                            <option key={item.id} value={item.id}>
                                {item.id}: {item.label}
                            </option>
                        ))}
                    </select>
                </label>
                <button type="button" onClick={() => setReset((value) => value + 1)}>
                    Reset case
                </button>
            </section>
            <FormLayoutControls options={layoutOptions} onChange={setLayoutOptions} />
            <section className="expectations" aria-label="Manual test expectations">
                <h2>
                    Case {preset.id} · {preset.title} (
                    {preset.host === 'both' ? 'Explorer and Portal' : `${preset.host} only`})
                </h2>
                <p className="expected">
                    <strong>Expected:</strong> {preset.expected}
                </p>
                {preset.serviceDependent && (
                    <p>
                        <strong>Service-dependent case:</strong> the mock&apos;s outcome is an assumption, not an Azure
                        result.
                    </p>
                )}
                {accountId !== preset.account && <p>Account override active. The case expects {preset.account}.</p>}
                {preset.host !== 'both' && preset.host !== previewHost && (
                    <p>Host override active. The case is for the {preset.host}.</p>
                )}
            </section>
            <SessionPreview
                key={`${presetId}/${accountId}/${previewHost}/${explorerSession}/${readOfferHook}/${reset}`}
                session={session}
                preset={preset}
                previewHost={previewHost}
                options={layoutOptions}
            />
        </main>
    );
};
