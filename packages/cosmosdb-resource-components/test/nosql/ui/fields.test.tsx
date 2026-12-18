/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createTranslator,
    DatabaseField,
    DeleteFeedbackField,
    FormFrame,
    IndexingField,
    LegacySdkField,
    NameField,
    ResourcePickerField,
    useCreateContainer,
    type AccountSnapshot,
    type DataPlaneTransport,
    type HostContext,
} from '../../../src/nosql/index.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const t = createTranslator();
const wrap = (node: React.ReactNode) => render(<FluentProvider theme={webLightTheme}>{node}</FluentProvider>);
const byId = (container: HTMLElement, id: string): HTMLInputElement => {
    const element = container.querySelector<HTMLInputElement>(`#${id}`);
    if (!element) {
        throw new Error(`#${id} not found`);
    }
    return element;
};

describe('public fields', () => {
    it('toggle fields report booleans', () => {
        const onIndexing = vi.fn();
        const onLegacy = vi.fn();
        wrap(
            <>
                <IndexingField t={t} enabled onChange={onIndexing} />
                <LegacySdkField t={t} checked={false} onChange={onLegacy} />
            </>,
        );
        expect(screen.getByRole('radio', { name: t('addCollection.automatic') })).toBeTruthy();
        fireEvent.click(screen.getByRole('radio', { name: t('addCollection.off') }));
        fireEvent.click(screen.getByRole('checkbox', { name: t('addCollection.legacySdkCheckbox') }));
        expect(onIndexing).toHaveBeenCalledWith(false);
        expect(onLegacy).toHaveBeenCalledWith(true);
    });

    it('delete fields: picker states and feedback', async () => {
        const onSelect = vi.fn();
        const onFeedback = vi.fn();
        const pickerProps = {
            id: 'picker',
            label: 'Database',
            placeholder: 'Choose',
            emptyText: 'No databases',
            loadingText: 'Loading',
            disabled: false,
            onSelect,
        };
        const { container, rerender } = wrap(
            <ResourcePickerField
                {...pickerProps}
                picker={{ visible: true, status: 'loading', options: [], reload: vi.fn() }}
            />,
        );
        expect(screen.getByText('Loading')).toBeTruthy();

        rerender(
            <FluentProvider theme={webLightTheme}>
                <ResourcePickerField
                    {...pickerProps}
                    picker={{ visible: true, status: 'ready', options: ['db1'], reload: vi.fn() }}
                />
                <DeleteFeedbackField
                    id="feedback"
                    title="Help us improve"
                    reason="Why?"
                    value=""
                    onChange={onFeedback}
                />
            </FluentProvider>,
        );
        fireEvent.click(byId(container, 'picker'));
        fireEvent.click(await screen.findByRole('option', { name: 'db1' }));
        expect(onSelect).toHaveBeenCalledWith('db1');
        fireEvent.change(byId(container, 'feedback'), { target: { value: 'moving' } });
        expect(onFeedback).toHaveBeenCalledWith('moving');
    });
});

describe('composing a custom form', () => {
    it('builds the same create request from FormFrame and the public fields', async () => {
        const dataPlane: DataPlaneTransport = {
            credentialKind: 'key',
            listDatabases: vi.fn(async () => []),
            listContainers: vi.fn(async () => []),
            listOffers: vi.fn(async () => []),
            createDatabase: vi.fn(async () => undefined),
            createContainer: vi.fn(async () => ({ databaseCreated: true })),
            deleteDatabase: vi.fn(async () => undefined),
            deleteContainer: vi.fn(async () => undefined),
        };
        const account: AccountSnapshot = {
            apiKind: 'SQL',
            capabilities: ['EnableServerless'],
            enableFreeTier: false,
            locationCount: 1,
            readLocationCount: 1,
            enableMultipleWriteLocations: false,
            enableAnalyticalStorage: false,
            disableLocalAuth: false,
            workloadType: 'None',
        };
        const host: HostContext = {
            accountSnapshot: account,
            transport: { mode: 'dataPlane', dataPlane },
            credentials: {},
        };
        const onCancel = vi.fn();

        // A minimal layout: database, container id and a plain partition key input only.
        const CustomForm = () => {
            const controller = useCreateContainer(host);
            const { state, dispatch } = controller;
            return (
                <FormFrame
                    t={controller.t}
                    noValidate
                    submitDisabled={controller.status !== 'ready' || controller.isExecuting}
                    isExecuting={controller.isExecuting}
                    onSubmit={() => void controller.submit()}
                    onCancel={onCancel}
                    styles={{ root: 'custom-form' }}
                >
                    {state && controller.context && (
                        <>
                            <DatabaseField
                                t={controller.t}
                                mode={state.databaseMode}
                                newDatabaseId={state.newDatabaseId}
                                selectedDatabaseId={state.selectedDatabaseId}
                                databases={controller.context.databases}
                                onModeChange={(mode) => dispatch({ type: 'setDatabaseMode', mode })}
                                onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewDatabaseId', value })}
                                onSelectDatabase={(databaseId) => dispatch({ type: 'selectDatabase', databaseId })}
                            />
                            <NameField
                                id="collectionId"
                                label="Container name"
                                value={state.containerId}
                                onChange={(value) => dispatch({ type: 'setContainerId', value })}
                            />
                            <NameField
                                id="addCollection-partitionKeyValue"
                                label="Partition key"
                                value={state.partitionKeyPaths[0] ?? ''}
                                onChange={(value) => dispatch({ type: 'setPartitionKeyPath', index: 0, value })}
                            />
                        </>
                    )}
                </FormFrame>
            );
        };

        const { container } = wrap(<CustomForm />);
        await waitFor(() => byId(container, 'collectionId'));
        expect(container.querySelector('form')?.classList.contains('custom-form')).toBe(true);
        fireEvent.change(byId(container, 'newDatabaseId'), { target: { value: 'db1' } });
        fireEvent.change(byId(container, 'collectionId'), { target: { value: 'c1' } });
        fireEvent.change(byId(container, 'addCollection-partitionKeyValue'), { target: { value: '/pk' } });
        fireEvent.click(screen.getByRole('button', { name: 'OK' }));
        await waitFor(() => expect(dataPlane.createContainer).toHaveBeenCalledTimes(1));
        expect(vi.mocked(dataPlane.createContainer).mock.calls[0][1]).toMatchObject({
            id: 'c1',
            partitionKey: { paths: ['/pk'], kind: 'Hash', version: 2 },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onCancel).toHaveBeenCalled();
    });
});
