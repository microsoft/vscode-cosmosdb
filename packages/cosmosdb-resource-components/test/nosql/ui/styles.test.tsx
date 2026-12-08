/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom
import { FluentProvider, makeStyles, webLightTheme } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createTranslator,
    LegacyCreateContainerForm,
    CreateDatabaseForm,
    DeleteDatabaseForm,
    FullTextPolicyField,
    fullTextLanguages,
    LegacyDeleteDatabaseForm,
    ResourceCreatorStylesProvider,
    useCreateContainer,
    useCreateDatabase,
    useDeleteDatabase,
    type AccountSnapshot,
    type LegacyCreateContainerFormStyles,
    type DataPlaneTransport,
    type HostContext,
    type ResourceCreatorStyles,
} from '../../../src/nosql/index.js';
import { combineStyles, mergeSlotClassNames } from '../../../src/shared/ui/styles/StylesProvider.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

const account: AccountSnapshot = {
    apiKind: 'SQL',
    capabilities: [],
    enableFreeTier: false,
    locationCount: 1,
    readLocationCount: 1,
    enableMultipleWriteLocations: false,
    enableAnalyticalStorage: false,
    disableLocalAuth: false,
    workloadType: 'None',
};

const transport = (overrides: Partial<DataPlaneTransport> = {}): DataPlaneTransport => ({
    credentialKind: 'key',
    listDatabases: vi.fn(async () => [{ id: 'db1', selfLink: 'dbs/A/' }]),
    listContainers: vi.fn(async () => []),
    listOffers: vi.fn(async () => []),
    createDatabase: vi.fn(async () => undefined),
    createContainer: vi.fn(async () => ({ databaseCreated: true })),
    deleteDatabase: vi.fn(async () => undefined),
    deleteContainer: vi.fn(async () => undefined),
    ...overrides,
});

const makeHost = (dataPlane: DataPlaneTransport = transport()): HostContext => ({
    accountSnapshot: account,
    transport: { mode: 'dataPlane', dataPlane },
    credentials: {},
});

const ContainerHost = ({ host, styles }: { host: HostContext; styles?: LegacyCreateContainerFormStyles }) => (
    <LegacyCreateContainerForm controller={useCreateContainer(host)} styles={styles} />
);

const DatabaseHost = ({ host }: { host: HostContext }) => <CreateDatabaseForm controller={useCreateDatabase(host)} />;

const closest = (container: HTMLElement, selector: string, className: string): Element | null =>
    container.querySelector(selector)?.closest(`.${className}`) ?? null;

describe('stylesheet contract', () => {
    it('applies form slots and passes fields.* down to each field', async () => {
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <ContainerHost
                    host={makeHost()}
                    styles={{
                        root: 'host-root',
                        body: 'host-body',
                        footer: 'host-footer',
                        fields: {
                            databaseSelect: { input: 'host-database' },
                            containerId: { input: 'host-container-id' },
                            partitionKey: { root: 'host-partition-key' },
                            throughput: { autoscaleInput: 'host-ru' },
                            uniqueKeys: { addButton: 'host-unique-add' },
                        },
                    }}
                />
            </FluentProvider>,
        );
        await waitFor(() => expect(container.querySelector('#collectionId')).not.toBeNull());

        const form = container.querySelector('form');
        expect(form?.classList.contains('host-root')).toBe(true);
        expect(form?.firstElementChild?.classList.contains('host-body')).toBe(true);
        expect(
            within(container.querySelector('.host-footer') as HTMLElement).getByRole('button', { name: 'OK' }),
        ).toBeTruthy();
        expect(closest(container, '#newDatabaseId', 'host-database')).not.toBeNull();
        expect(closest(container, '#collectionId', 'host-container-id')).not.toBeNull();
        expect(closest(container, '#addCollection-partitionKeyValue', 'host-partition-key')).not.toBeNull();
        expect(closest(container, '#autoscaleRUValueField', 'host-ru')).not.toBeNull();
        expect(screen.getByRole('button', { name: 'Add unique key' }).classList.contains('host-unique-add')).toBe(true);
    });

    it('lets provider entries style every instance and the prop win conflicting rules', async () => {
        const useHostStyles = makeStyles({
            providerFooter: { paddingTop: '11px', paddingLeft: '7px' },
            propFooter: { paddingTop: '22px' },
        });
        const host = makeHost();
        const Host = () => {
            const classes = useHostStyles();
            const styles: ResourceCreatorStyles = { legacyCreateContainerForm: { footer: classes.providerFooter } };
            return (
                <ResourceCreatorStylesProvider styles={styles}>
                    <ContainerHost host={host} styles={{ footer: classes.propFooter }} />
                </ResourceCreatorStylesProvider>
            );
        };
        render(
            <FluentProvider theme={webLightTheme}>
                <Host />
            </FluentProvider>,
        );
        const footer = (await screen.findByRole('button', { name: 'OK' })).parentElement as HTMLElement;
        expect(getComputedStyle(footer).paddingTop).toBe('22px');
        expect(getComputedStyle(footer).paddingLeft).toBe('7px');
    });

    it("reaches fields through the provider's component entry and form fields entry", async () => {
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <ResourceCreatorStylesProvider
                    styles={{
                        throughputField: { root: 'provider-throughput' },
                        legacyCreateContainerForm: { fields: { containerId: { root: 'provider-container-id' } } },
                    }}
                >
                    <ContainerHost host={makeHost()} />
                </ResourceCreatorStylesProvider>
            </FluentProvider>,
        );
        await waitFor(() => expect(container.querySelector('#collectionId')).not.toBeNull());
        expect(closest(container, '#autoscaleRUValueField', 'provider-throughput')).not.toBeNull();
        expect(closest(container, '#collectionId', 'provider-container-id')).not.toBeNull();
    });

    it('passes full-text styles down to the nested stopword editors', () => {
        const t = createTranslator();
        render(
            <FluentProvider theme={webLightTheme}>
                <ResourceCreatorStylesProvider
                    styles={{ fullTextPolicyField: { stopwordSettings: { root: 'provider-stop' } } }}
                >
                    <FullTextPolicyField
                        policy={{
                            defaultLanguage: 'en-US',
                            package: 'standard',
                            defaultSpec: {
                                language: 'en-US',
                                stopWordListKind: 'basic',
                                tokenizer: 'word',
                                filters: ['stop'],
                            },
                            fullTextPaths: [],
                        }}
                        onChange={vi.fn()}
                        t={t}
                        languageOptions={fullTextLanguages.map(({ value, label }) => ({ value, label }))}
                        styles={{ root: 'prop-editor', stopwordSettings: { heading: 'prop-stop-heading' } }}
                    />
                </ResourceCreatorStylesProvider>
            </FluentProvider>,
        );
        const stopwords = screen.getByRole('group', { name: 'Default stopwords' });
        expect(stopwords.classList.contains('provider-stop')).toBe(true);
        expect(within(stopwords).getByText('Default stopwords').classList.contains('prop-stop-heading')).toBe(true);
        expect(stopwords.closest('.prop-editor')).not.toBeNull();
    });

    it('styles delete form fields', async () => {
        const host = makeHost();
        const DeleteHost = () => (
            <DeleteDatabaseForm
                controller={useDeleteDatabase(host, { databaseId: 'db1' })}
                styles={{ fields: { target: { summary: 'host-target' }, confirmId: { root: 'host-confirm' } } }}
            />
        );
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <DeleteHost />
            </FluentProvider>,
        );
        await waitFor(() => expect(container.querySelector('#confirmDatabaseId')).not.toBeNull());
        expect(closest(container, '#copyableDatabaseId', 'host-target')).not.toBeNull();
        expect(closest(container, '#confirmDatabaseId', 'host-confirm')).not.toBeNull();
    });

    it('styles legacy delete form fields', async () => {
        const host = makeHost();
        const DeleteHost = () => (
            <LegacyDeleteDatabaseForm
                controller={useDeleteDatabase(host, { databaseId: 'db1' })}
                styles={{ fields: { copyableId: { input: 'host-copyable' }, confirmId: { root: 'host-confirm' } } }}
            />
        );
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <DeleteHost />
            </FluentProvider>,
        );
        await waitFor(() => expect(container.querySelector('#confirmDatabaseId')).not.toBeNull());
        expect(closest(container, '#copyableDatabaseId', 'host-copyable')).not.toBeNull();
        expect(closest(container, '#confirmDatabaseId', 'host-confirm')).not.toBeNull();
    });

    it('merges slot maps and nested child styles, later entries winning', () => {
        expect(mergeSlotClassNames({ root: 'a', body: 'b' }, { root: 'c', unknown: 'x' } as never)).toEqual({
            root: 'a c',
            body: 'b',
        });
        expect(
            combineStyles<LegacyCreateContainerFormStyles>(
                { root: 'a', fields: { throughput: { root: 'b' } } },
                undefined,
                {
                    root: 'c',
                    fields: { throughput: { section: 'd' } },
                },
            ),
        ).toEqual({ root: 'a c', fields: { throughput: { root: 'b', section: 'd' } } });
        expect(combineStyles(undefined, undefined)).toBeUndefined();
    });
});

describe('screen-reader progress status', () => {
    it('shows and announces Creating… while a submit runs, then clears', async () => {
        let finish: () => void = () => undefined;
        const dataPlane = transport({
            createDatabase: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))),
        });
        const { container } = render(
            <FluentProvider theme={webLightTheme}>
                <DatabaseHost host={makeHost(dataPlane)} />
            </FluentProvider>,
        );
        const status = container.querySelector('form > span[aria-live="polite"]') as HTMLElement;
        expect(status.textContent).toBe('');
        const input = await waitFor(() => {
            const element = container.querySelector('#database-id');
            if (!element) {
                throw new Error('#database-id not rendered yet');
            }
            return element;
        });
        fireEvent.change(input, { target: { value: 'db2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review + create' }));
        await waitFor(() => expect(status.textContent).toBe('Creating…'));
        expect(screen.getByTestId('form-progress').textContent).toBe('Creating…');
        finish();
        await waitFor(() => expect(status.textContent).toBe(''));
    });
});

describe('submit button contrast', () => {
    // DB12 (Data Explorer e2e, axe color-contrast 1.49:1): Fluent's Button animates its colors, so for the first
    // frames after the form becomes ready the enabled "Review + create" button still painted the disabled colors.
    // jsdom does not order Griffel's style buckets like a browser (where the atomic class wins over Fluent's reset
    // class), so this reads the button's own declared rules instead of the computed style.
    const declared = (element: Element, property: string): string[] => {
        const classes = new Set(Array.from(element.classList));
        return Array.from(document.styleSheets)
            .flatMap((sheet) => Array.from(sheet.cssRules))
            .filter(
                (rule): rule is CSSStyleRule =>
                    rule instanceof CSSStyleRule &&
                    /^\.[\w-]+$/.test(rule.selectorText) &&
                    classes.has(rule.selectorText.slice(1)),
            )
            .map((rule) => rule.style.getPropertyValue(property))
            .filter((value) => value !== '');
    };

    it('enables Review + create without animating from the disabled colors', async () => {
        let releaseList: () => void = () => undefined;
        const dataPlane = transport({
            listDatabases: vi.fn(
                () =>
                    new Promise<{ id: string; selfLink: string }[]>(
                        (resolve) => (releaseList = () => resolve([{ id: 'db1', selfLink: 'dbs/A/' }])),
                    ),
            ),
        });
        render(
            <FluentProvider theme={webLightTheme}>
                <DatabaseHost host={makeHost(dataPlane)} />
            </FluentProvider>,
        );
        const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Review + create' });
        expect(submit.disabled).toBe(true);
        releaseList();
        await waitFor(() => expect(submit.disabled).toBe(false));
        // Fluent's own animated properties are still declared by its reset class; the form's class turns them off.
        expect(declared(submit, 'transition-property')).toEqual(expect.arrayContaining(['none']));
    });
});
