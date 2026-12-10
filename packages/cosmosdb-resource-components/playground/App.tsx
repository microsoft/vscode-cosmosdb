/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import * as React from 'react';
import { choice, fixtures, type PreviewHost, type Scenario } from './fixtures.js';
import {
    ContainerPreview,
    DatabasePreview,
    defaultContainerPreviewOptions,
    DeleteContainerPreview,
    DeleteDatabasePreview,
    type ContainerPreviewOptions,
} from './Forms.js';
import { createMockSession, type MockSession } from './mockHost.js';
import { FormLayoutControls, type FormLayoutOptions } from './shared/preview.js';

const operations = ['create-container', 'create-database', 'delete-container', 'delete-database'] as const;
type Operation = (typeof operations)[number];

const SessionPreview = ({
    session,
    scenario,
    previewHost,
    containerOptions,
}: {
    session: MockSession;
    scenario: Scenario;
    previewHost: PreviewHost;
    containerOptions: ContainerPreviewOptions;
}): React.ReactElement => {
    const snapshot = React.useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [operation, setOperation] = React.useState<Operation>('create-container');
    const [databaseId, setDatabaseId] = React.useState(
        () => snapshot.databases.find((item) => item.id === 'DedicatedDb')?.id ?? snapshot.databases[0]?.id ?? '',
    );
    const [containerId, setContainerId] = React.useState(
        () => snapshot.databases.find((item) => item.id === databaseId)?.containers[0]?.id ?? '',
    );
    const [message, setMessage] = React.useState('');
    const database = snapshot.databases.find((item) => item.id === databaseId);
    const props = { host: session.host, previewHost, scenario, onComplete: setMessage };
    const deleting = operation === 'delete-container' || operation === 'delete-database';

    return (
        <>
            <section className="controls" aria-label="Mock behavior">
                <label>
                    Workflow
                    <select
                        value={operation}
                        onChange={(event) => {
                            setOperation(choice(event.target.value, operations));
                            setMessage('');
                        }}
                    >
                        <option value="create-container">Create container</option>
                        <option value="create-database">Create database</option>
                        <option value="delete-container">Delete container</option>
                        <option value="delete-database">Delete database</option>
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
                    Simulate write 403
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
                                setContainerId(
                                    snapshot.databases.find((item) => item.id === event.target.value)?.containers[0]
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
                    {operation === 'delete-container' && (
                        <label>
                            Target container
                            <select
                                value={containerId}
                                onChange={(event) => {
                                    setContainerId(event.target.value);
                                    setMessage('');
                                }}
                            >
                                <option value="">Select a container</option>
                                {database?.containers.map((item) => (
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
                    <h2>{operation.replace('-', ' ')}</h2>
                    {message && (
                        <p className="success" role="status">
                            {message}
                        </p>
                    )}
                    {operation === 'create-container' && <ContainerPreview {...props} options={containerOptions} />}
                    {operation === 'create-database' && <DatabasePreview {...props} options={containerOptions} />}
                    {operation === 'delete-database' &&
                        (previewHost === 'portal' || databaseId ? (
                            <DeleteDatabasePreview
                                key={databaseId}
                                {...props}
                                databaseId={databaseId}
                                options={containerOptions}
                            />
                        ) : (
                            <p>Select a target database.</p>
                        ))}
                    {operation === 'delete-container' &&
                        (previewHost === 'portal' || (databaseId && containerId) ? (
                            <DeleteContainerPreview
                                key={`${databaseId}/${containerId}`}
                                {...props}
                                databaseId={databaseId}
                                containerId={containerId}
                                options={containerOptions}
                            />
                        ) : (
                            <p>Select a target database and container.</p>
                        ))}
                </section>
                <aside aria-label="Mock inspector">
                    <h2>In-memory resources</h2>
                    <p>Changes survive workflow switches, but reset when the host, account, or card changes.</p>
                    <ul className="inventory">
                        {snapshot.databases.map((item) => (
                            <li key={item.id}>
                                <strong>{item.id}</strong> {item.offer ? '(shared throughput)' : ''}
                                <ul>
                                    {item.containers.map((container) => (
                                        <li key={container.id}>{container.id}</li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                    <details>
                        <summary>Resource JSON (including submitted policies)</summary>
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

const optionChoices: {
    [
        Key in Exclude<keyof ContainerPreviewOptions, keyof FormLayoutOptions>
    ]: ContainerPreviewOptions[Key] extends boolean
        ? undefined
        : ReadonlyArray<readonly [ContainerPreviewOptions[Key], string]>;
} = {
    copilot: [
        ['built-in', 'Built-in pane'],
        ['host', 'Host Copilot (callback)'],
        ['off', 'Off'],
    ],
    provider: [
        ['rules', 'Rule-based (default)'],
        ['slow', 'Slow mock (1.5 s)'],
        ['failing', 'Failing mock'],
    ],
    advisorLayout: [
        ['inline', 'Inline'],
        ['overlay', 'Overlay'],
    ],
    widenForAdvisor: undefined,
    vsCode: undefined,
    throughputExtras: undefined,
};

/** Form layout controls plus the New Container form's Copilot switches (N-cards in the manual test list). */
const ContainerOptionsControls = ({
    options,
    onChange,
}: {
    options: ContainerPreviewOptions;
    onChange(options: ContainerPreviewOptions): void;
}): React.ReactElement => {
    const select = <Key extends 'copilot' | 'provider' | 'advisorLayout'>(
        key: Key,
        label: string,
    ): React.ReactElement => {
        const choices = optionChoices[key] as ReadonlyArray<readonly [ContainerPreviewOptions[Key], string]>;
        return (
            <label>
                {label}
                <select
                    value={options[key]}
                    onChange={(event) => {
                        const selected = choices.find(([value]) => value === event.target.value);
                        if (selected) {
                            onChange({ ...options, [key]: selected[0] });
                        }
                    }}
                >
                    {choices.map(([value, text]) => (
                        <option key={value} value={value}>
                            {text}
                        </option>
                    ))}
                </select>
            </label>
        );
    };
    const toggle = (key: 'widenForAdvisor' | 'vsCode' | 'throughputExtras', label: string): React.ReactElement => (
        <label className="checkbox">
            <input
                type="checkbox"
                checked={options[key]}
                onChange={(event) => onChange({ ...options, [key]: event.target.checked })}
            />
            {label}
        </label>
    );
    return (
        <FormLayoutControls options={options} onChange={(layout) => onChange({ ...options, ...layout })}>
            {options.layout === 'default' && (
                <>
                    {select('copilot', 'Copilot')}
                    {select('provider', 'Advisor provider')}
                    {select('advisorLayout', 'Advisor layout')}
                    {toggle('widenForAdvisor', 'Host widens panel for Copilot')}
                    {toggle('vsCode', 'Open in VS Code link')}
                    {toggle('throughputExtras', 'Throughput extras (disclaimer, calculator)')}
                </>
            )}
        </FormLayoutControls>
    );
};

export const App = (): React.ReactElement => {
    const [scenarioId, setScenarioId] = React.useState('C-01');
    const [accountId, setAccountId] = React.useState('A1');
    const [previewHost, setPreviewHost] = React.useState<PreviewHost>('portal');
    const [containerOptions, setContainerOptions] =
        React.useState<ContainerPreviewOptions>(defaultContainerPreviewOptions);
    const [reset, setReset] = React.useState(0);
    const scenario = fixtures.scenarios.find((item) => item.id === scenarioId);
    if (!scenario) {
        throw new Error(`Unknown playground scenario: ${scenarioId}`);
    }
    const session = React.useMemo(
        () => createMockSession(scenario, accountId, previewHost),
        // Reset intentionally creates a fresh in-memory session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [scenario, accountId, previewHost, reset],
    );

    return (
        <FluentProvider theme={webLightTheme}>
            <main className="playground">
                <header>
                    <span className="mock-badge">MOCK DATA ONLY</span>
                    <h1>NoSQL resource creator playground</h1>
                    <p>
                        Edit package source and save to preview changes. No packing, installation, tokens, or Azure
                        resources.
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
                            <option value="explorer">Data Explorer (SDK routing)</option>
                        </select>
                    </label>
                    <label className="scenario-select">
                        Manual test card
                        <select
                            value={scenarioId}
                            onChange={(event) => {
                                const next = fixtures.scenarios.find((item) => item.id === event.target.value);
                                if (!next) {
                                    throw new Error(`Unknown playground scenario: ${event.target.value}`);
                                }
                                setScenarioId(next.id);
                                setAccountId(next.account);
                                if (next.id.startsWith('N-')) {
                                    setContainerOptions((current) => ({ ...current, layout: 'default' }));
                                }
                            }}
                        >
                            {fixtures.scenarios.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {item.id}: {item.title}
                                </option>
                            ))}
                        </select>
                    </label>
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
                        Reset scenario
                    </button>
                </section>
                <ContainerOptionsControls options={containerOptions} onChange={setContainerOptions} />
                <section className="expectations" aria-label="Manual test expectations">
                    <h2>
                        {scenario.id}: {scenario.title}
                    </h2>
                    <p>{scenario.expected}</p>
                    {accountId !== scenario.account && (
                        <p>
                            Account override active. The original card expects {scenario.account}; its expectations may
                            no longer apply.
                        </p>
                    )}
                    {scenario.serviceDependent && (
                        <p>
                            <strong>Service-dependent card:</strong> mock results are not Azure acceptance results.
                        </p>
                    )}
                    <details>
                        <summary>Fixture source and limitations</summary>
                        <p>{fixtures.source}</p>
                        <p>{fixtures.notes}</p>
                        <p>
                            Existing-database prerequisites are seeded automatically. Explorer panel styles are
                            representative, not the consumer&apos;s complete CSS. Authentication routes are simulated;
                            no real client or token is used.
                        </p>
                        <pre>{JSON.stringify(scenario, undefined, 2)}</pre>
                    </details>
                </section>
                <SessionPreview
                    key={`${scenarioId}/${accountId}/${previewHost}/${reset}`}
                    session={session}
                    scenario={scenario}
                    previewHost={previewHost}
                    containerOptions={containerOptions}
                />
            </main>
        </FluentProvider>
    );
};
