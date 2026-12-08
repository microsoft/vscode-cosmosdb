/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import {
    LegacyCreateContainerForm,
    CreateDatabaseForm,
    createRuleBasedPartitionKeyAdvisor,
    DeleteContainerForm,
    DeleteDatabaseForm,
    CreateContainerForm,
    LegacyCreateDatabaseForm,
    LegacyDeleteContainerForm,
    LegacyDeleteDatabaseForm,
    useCreateContainer,
    useCreateDatabase,
    useDeleteContainer,
    useDeleteDatabase,
    type HostContext,
    type PartitionKeyAdvisorProvider,
} from '../src/nosql/index.js';
import { createScenarioState, getDatabaseId, type PreviewHost, type Scenario } from './fixtures.js';
import { defaultFormLayoutOptions, PreviewFrame, type FormLayoutOptions } from './shared/preview.js';

/** Playground-only switches for the New Container form (default "Recommended setup" design or legacy). */
export interface ContainerPreviewOptions extends FormLayoutOptions {
    /** Simulates a host that widens its panel by 440px while the Copilot pane is open (inline layout). */
    widenForAdvisor: boolean;
    copilot: 'built-in' | 'host' | 'off';
    provider: 'rules' | 'slow' | 'failing';
    advisorLayout: 'inline' | 'overlay';
    vsCode: boolean;
    throughputExtras: boolean;
}

export const defaultContainerPreviewOptions: ContainerPreviewOptions = {
    layout: 'default',
    theme: 'light',
    paneWidth: 'fill',
    widenForAdvisor: true,
    copilot: 'off',
    provider: 'rules',
    advisorLayout: 'inline',
    vsCode: true,
    throughputExtras: false,
};

const delay = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => {
            clearTimeout(timer);
            const error = new Error('Aborted');
            error.name = 'AbortError';
            reject(error);
        });
    });

const createPlaygroundProvider = (kind: ContainerPreviewOptions['provider']): PartitionKeyAdvisorProvider => {
    const rules = createRuleBasedPartitionKeyAdvisor();
    if (kind === 'slow') {
        return {
            recommend: async (request, signal) => {
                await delay(1500, signal);
                return rules.recommend(request, signal);
            },
        };
    }
    if (kind === 'failing') {
        return {
            recommend: async (_request, signal) => {
                await delay(300, signal);
                throw new Error('Simulated advisor failure');
            },
        };
    }
    return rules;
};

interface FormProps {
    host: HostContext;
    previewHost: PreviewHost;
    onComplete(message: string): void;
}

export const ContainerPreview = ({
    host,
    scenario,
    onComplete,
    options = defaultContainerPreviewOptions,
}: FormProps & { scenario: Scenario; options?: ContainerPreviewOptions }): React.ReactElement => {
    const controller = useCreateContainer(host, {
        onCreated: (event) => onComplete(`Created mock container ${event.databaseId}/${event.containerId}.`),
    });
    const seeded = React.useRef(false);
    const seededHost = React.useRef(host);
    const [advisorOpen, setAdvisorOpen] = React.useState(false);
    const [hostEvents, setHostEvents] = React.useState<string[]>([]);
    const provider = React.useMemo(() => createPlaygroundProvider(options.provider), [options.provider]);
    const { status, context, dispatch } = controller;
    const log = (entry: string): void => setHostEvents((events) => [...events, entry]);
    React.useEffect(() => {
        if (status === 'loading' || seededHost.current !== host) {
            seeded.current = false;
            seededHost.current = host;
        }
        if (status === 'ready' && context && !seeded.current) {
            seeded.current = true;
            dispatch({ type: 'reset', state: createScenarioState(scenario, context) });
        }
    }, [status, context, dispatch, scenario, host]);

    const widen = advisorOpen && options.widenForAdvisor && options.advisorLayout === 'inline';

    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options} extraWidth={widen ? 440 : 0}>
                {options.layout === 'default' ? (
                    <CreateContainerForm
                        controller={controller}
                        onCancel={() => log('onCancel()')}
                        onAdvancedExpand={() => log('onAdvancedExpand()')}
                        assist={{
                            copilot: options.copilot === 'off' ? false : options.copilot,
                            advisorProvider: provider,
                            advisorLayout: options.advisorLayout,
                            vsCodeAdvisorHref: options.vsCode ? undefined : false,
                            onOpenCopilot: (request) => log(`onOpenCopilot(${JSON.stringify(request)})`),
                        }}
                        throughputOptions={{
                            showCostDisclaimer: options.throughputExtras,
                            showCapacityCalculatorLink: options.throughputExtras,
                        }}
                        onAdvisorOpenChange={(open) => {
                            setAdvisorOpen(open);
                            log(`onAdvisorOpenChange(${open})`);
                        }}
                        onAdvisorEvent={(event) => log(`onAdvisorEvent(${JSON.stringify(event)})`)}
                    />
                ) : (
                    <LegacyCreateContainerForm controller={controller} />
                )}
            </PreviewFrame>
            {options.layout === 'default' && (
                <details>
                    <summary>Host callbacks ({hostEvents.length})</summary>
                    {hostEvents.length === 0 ? (
                        <p>No host callbacks yet.</p>
                    ) : (
                        <ol>
                            {hostEvents.map((entry, index) => (
                                <li key={index}>
                                    <code>{entry}</code>
                                </li>
                            ))}
                        </ol>
                    )}
                </details>
            )}
        </>
    );
};

export const DatabasePreview = ({
    host,
    scenario,
    onComplete,
    options = defaultFormLayoutOptions,
}: FormProps & { scenario: Scenario; options?: FormLayoutOptions }): React.ReactElement => {
    const controller = useCreateDatabase(host, {
        sharedThroughput: options.layout === 'default',
        onCreated: (event) => onComplete(`Created mock database ${event.databaseId}.`),
    });
    const { setDatabaseId } = controller;
    React.useEffect(() => {
        setDatabaseId(getDatabaseId(scenario));
    }, [setDatabaseId, scenario]);
    return (
        <>
            <button type="button" onClick={controller.reload} disabled={controller.isExecuting}>
                Reload form data
            </button>
            <PreviewFrame options={options}>
                {options.layout === 'default' ? (
                    <CreateDatabaseForm controller={controller} />
                ) : (
                    <LegacyCreateDatabaseForm controller={controller} />
                )}
            </PreviewFrame>
        </>
    );
};

interface DeleteProps extends FormProps {
    databaseId?: string;
    containerId?: string;
    options?: FormLayoutOptions;
}

export const DeleteDatabasePreview = ({
    host,
    previewHost,
    databaseId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteDatabase(host, {
        databaseId: previewHost === 'explorer' ? databaseId : undefined,
        onDeleted: (event) =>
            onComplete(`Mock database ${event.databaseId}: ${event.alreadyDeleted ? 'already deleted' : 'deleted'}.`),
    });
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteDatabaseForm controller={controller} />
            ) : (
                <LegacyDeleteDatabaseForm controller={controller} />
            )}
        </PreviewFrame>
    );
};

export const DeleteContainerPreview = ({
    host,
    previewHost,
    databaseId,
    containerId,
    onComplete,
    options = defaultFormLayoutOptions,
}: DeleteProps): React.ReactElement => {
    const controller = useDeleteContainer(host, {
        databaseId: previewHost === 'explorer' ? databaseId : undefined,
        containerId: previewHost === 'explorer' ? containerId : undefined,
        onDeleted: (event) =>
            onComplete(
                `Mock container ${event.databaseId}/${event.containerId}: ${
                    event.alreadyDeleted ? 'already deleted' : 'deleted'
                }.`,
            ),
    });
    return (
        <PreviewFrame options={options}>
            {options.layout === 'default' ? (
                <DeleteContainerForm controller={controller} />
            ) : (
                <LegacyDeleteContainerForm controller={controller} />
            )}
        </PreviewFrame>
    );
};
