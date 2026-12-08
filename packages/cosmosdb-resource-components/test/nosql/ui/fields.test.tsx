/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

// @vitest-environment jsdom
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    AnalyticalStoreField,
    ConfirmIdField,
    ContainerIdField,
    CopyableIdField,
    createTranslator,
    DatabaseIdField,
    DatabaseSelectField,
    DedicatedThroughputField,
    DeleteFeedbackField,
    FormFrame,
    IndexingField,
    LegacySdkField,
    LegacyPartitionKeyField,
    ResourcePickerField,
    LegacyUniqueKeysField,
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
    it('DatabaseSelectField switches modes, edits the new id and selects an existing database', async () => {
        const props = {
            t,
            newDatabaseId: '',
            selectedDatabaseId: '',
            databases: [{ id: 'db1' }, { id: 'db2' }],
            onModeChange: vi.fn(),
            onNewDatabaseIdChange: vi.fn(),
            onSelectDatabase: vi.fn(),
        };
        const { container, rerender } = wrap(<DatabaseSelectField {...props} mode="new" errorMessage="Required" />);
        expect(screen.getByTestId('new-database-id')).toBe(byId(container, 'newDatabaseId'));
        expect(screen.getByTestId('database-use-existing')).toBe(byId(container, 'databaseUseExisting'));
        fireEvent.change(byId(container, 'newDatabaseId'), { target: { value: 'db3' } });
        expect(props.onNewDatabaseIdChange).toHaveBeenCalledWith('db3');
        expect(screen.getByText('Required')).toBeTruthy();
        fireEvent.click(byId(container, 'databaseUseExisting'));
        expect(props.onModeChange).toHaveBeenCalledWith('existing');

        rerender(
            <FluentProvider theme={webLightTheme}>
                <DatabaseSelectField {...props} mode="existing" />
            </FluentProvider>,
        );
        expect(screen.getByTestId('existing-database-id')).toBe(byId(container, 'existingDatabaseId'));
        fireEvent.click(byId(container, 'existingDatabaseId'));
        const option = await screen.findByTestId('existing-database-id-option-db2');
        expect(option).toBe(screen.getByRole('option', { name: 'db2' }));
        fireEvent.click(option);
        expect(props.onSelectDatabase).toHaveBeenCalledWith('db2');
    });

    it('ContainerIdField and DatabaseIdField report edits and show errors', () => {
        const onContainerId = vi.fn();
        const onDatabaseId = vi.fn();
        const { container } = wrap(
            <>
                <ContainerIdField t={t} value="" errorMessage="Container id is required" onChange={onContainerId} />
                <DatabaseIdField t={t} value="" errorMessage="Database id is required" onChange={onDatabaseId} />
            </>,
        );
        fireEvent.change(byId(container, 'collectionId'), { target: { value: 'c1' } });
        fireEvent.change(byId(container, 'database-id'), { target: { value: 'd1' } });
        expect(onContainerId).toHaveBeenCalledWith('c1');
        expect(onDatabaseId).toHaveBeenCalledWith('d1');
        expect(screen.getByText('Container id is required')).toBeTruthy();
        expect(screen.getByText('Database id is required')).toBeTruthy();
    });

    it('LegacyPartitionKeyField edits, adds and removes hierarchical keys within its limits', () => {
        const props = {
            t,
            onPathChange: vi.fn(),
            onAddPath: vi.fn(),
            onRemovePath: vi.fn(),
        };
        const { container, rerender } = wrap(
            <LegacyPartitionKeyField
                {...props}
                paths={['/a', '/b']}
                errorMessages={[undefined, 'Partition key is required']}
                showDefaultSubtext
                allowSubPartitionKeys
                canAddPath
            />,
        );
        fireEvent.change(byId(container, 'addCollection-subPartitionKeyValue-1'), { target: { value: '/c' } });
        expect(props.onPathChange).toHaveBeenCalledWith(1, '/c');
        fireEvent.click(screen.getByRole('button', { name: 'Add hierarchical partition key' }));
        expect(props.onAddPath).toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(props.onRemovePath).toHaveBeenCalledWith(1);
        expect(screen.getByText('Partition key is required')).toBeTruthy();
        expect(screen.getByText(t('addCollectionUtility.partitionKeySubtext'))).toBeTruthy();

        rerender(
            <FluentProvider theme={webLightTheme}>
                <LegacyPartitionKeyField
                    {...props}
                    paths={['/a']}
                    errorMessages={[]}
                    showDefaultSubtext={false}
                    allowSubPartitionKeys={false}
                    canAddPath
                />
            </FluentProvider>,
        );
        expect(screen.queryByRole('button', { name: 'Add hierarchical partition key' })).toBeNull();
    });

    it('LegacyUniqueKeysField edits, adds and removes rows', () => {
        const props = { onKeyChange: vi.fn(), onAddKey: vi.fn(), onRemoveKey: vi.fn() };
        wrap(<LegacyUniqueKeysField t={t} keys={['/x']} {...props} />);
        fireEvent.change(screen.getByRole('textbox', { name: 'Unique keys' }), { target: { value: '/y' } });
        expect(props.onKeyChange).toHaveBeenCalledWith(0, '/y');
        fireEvent.click(screen.getByRole('button', { name: 'Add unique key' }));
        expect(props.onAddKey).toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        expect(props.onRemoveKey).toHaveBeenCalledWith(0);
    });

    it('toggle fields report booleans', () => {
        const onIndexing = vi.fn();
        const onAnalytical = vi.fn();
        const onDedicated = vi.fn();
        const onLegacy = vi.fn();
        const { container } = wrap(
            <>
                <IndexingField t={t} enabled onChange={onIndexing} />
                <AnalyticalStoreField t={t} enabled={false} onChange={onAnalytical} />
                <DedicatedThroughputField t={t} checked={false} onChange={onDedicated} />
                <LegacySdkField t={t} checked={false} onChange={onLegacy} />
            </>,
        );
        fireEvent.click(screen.getByRole('radio', { name: t('addCollection.turnOffIndexing') }));
        fireEvent.click(byId(container, 'enableAnalyticalStoreBtn'));
        fireEvent.click(screen.getByRole('checkbox', { name: /Provision dedicated throughput/ }));
        fireEvent.click(screen.getByRole('checkbox', { name: t('addCollection.legacySdkCheckbox') }));
        expect(onIndexing).toHaveBeenCalledWith(false);
        expect(onAnalytical).toHaveBeenCalledWith(true);
        expect(onDedicated).toHaveBeenCalledWith(true);
        expect(onLegacy).toHaveBeenCalledWith(true);
    });

    it('delete fields: picker states, copy, confirm and feedback', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const onSelect = vi.fn();
        const onConfirm = vi.fn();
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
                <CopyableIdField t={t} id="copyable" label="Database Id:" value="db1" />
                <ConfirmIdField
                    id="confirm"
                    label="Confirm"
                    value=""
                    dataTest="Input:confirm"
                    autoFocus
                    onChange={onConfirm}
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
        fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
        expect(writeText).toHaveBeenCalledWith('db1');
        const confirm = byId(container, 'confirm');
        expect(confirm.required).toBe(true);
        expect(confirm.getAttribute('data-test')).toBe('Input:confirm');
        fireEvent.change(confirm, { target: { value: 'db1' } });
        fireEvent.change(byId(container, 'feedback'), { target: { value: 'moving' } });
        expect(onConfirm).toHaveBeenCalledWith('db1');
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

        // A minimal layout: database, container id and partition key only.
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
                            <DatabaseSelectField
                                t={controller.t}
                                mode={state.databaseMode}
                                newDatabaseId={state.newDatabaseId}
                                selectedDatabaseId={state.selectedDatabaseId}
                                databases={controller.context.databases}
                                onModeChange={(mode) => dispatch({ type: 'setDatabaseMode', mode })}
                                onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewDatabaseId', value })}
                                onSelectDatabase={(databaseId) => dispatch({ type: 'selectDatabase', databaseId })}
                            />
                            <ContainerIdField
                                t={controller.t}
                                value={state.containerId}
                                onChange={(value) => dispatch({ type: 'setContainerId', value })}
                            />
                            <LegacyPartitionKeyField
                                t={controller.t}
                                paths={state.partitionKeyPaths}
                                errorMessages={[]}
                                showDefaultSubtext={false}
                                allowSubPartitionKeys={!state.useHashV1}
                                canAddPath={false}
                                onPathChange={(index, value) => dispatch({ type: 'setPartitionKeyPath', index, value })}
                                onAddPath={() => dispatch({ type: 'addPartitionKeyPath' })}
                                onRemovePath={(index) => dispatch({ type: 'removePartitionKeyPath', index })}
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
