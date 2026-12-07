/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { cleanup, render, waitFor } from '@testing-library/react';
// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    getScenario as getCassandraScenario,
    resolveCard as resolveCassandraCard,
} from '../../../playground/cassandra/fixtures.js';
import { TablePreview } from '../../../playground/cassandra/Forms.js';
import { createMockSession as createCassandraSession } from '../../../playground/cassandra/mockHost.js';
import { fixtures as noSqlFixtures } from '../../../playground/fixtures.js';
import { ContainerPreview, defaultContainerPreviewOptions } from '../../../playground/Forms.js';
import {
    getScenario as getGremlinScenario,
    resolveCard as resolveGremlinCard,
} from '../../../playground/gremlin/fixtures.js';
import { GraphPreview } from '../../../playground/gremlin/Forms.js';
import { createMockSession as createGremlinSession } from '../../../playground/gremlin/mockHost.js';
import { createMockSession as createNoSqlSession } from '../../../playground/mockHost.js';
import { CollectionPreview } from '../../../playground/mongo/Forms.js';
import { createMockSession as createMongoSession } from '../../../playground/mongo/mockHost.js';
import { defaultFormLayoutOptions, type FormLayoutOptions } from '../../../playground/shared/preview.js';
import { presets } from '../../../playground/tables/fixtures.js';
import { CreateTablePreview } from '../../../playground/tables/Forms.js';
import { createMockSession as createTablesSession } from '../../../playground/tables/mockHost.js';

afterEach(cleanup);

globalThis.ResizeObserver ??= class {
    observe = (): void => undefined;
    unobserve = (): void => undefined;
    disconnect = (): void => undefined;
};

interface PreviewCase {
    api: string;
    preview(host: 'portal' | 'explorer', options: FormLayoutOptions): React.ReactElement;
}

const cases: PreviewCase[] = [
    {
        api: 'NoSQL',
        preview: (previewHost, options) => {
            const scenario = noSqlFixtures.scenarios[0];
            const session = createNoSqlSession(scenario, scenario.account, previewHost);
            session.setSettings({ latency: 0 });
            return (
                <ContainerPreview
                    host={session.host}
                    previewHost={previewHost}
                    scenario={scenario}
                    options={{ ...defaultContainerPreviewOptions, ...options }}
                    onComplete={vi.fn()}
                />
            );
        },
    },
    {
        api: 'Cassandra',
        preview: (previewHost, options) => {
            const scenario = getCassandraScenario('AT-01');
            const values = resolveCassandraCard(scenario, 0);
            const session = createCassandraSession({
                scenario,
                values,
                accountId: scenario.account,
                previewHost,
                session: 'E',
            });
            session.setSettings({ latency: 0 });
            return (
                <TablePreview
                    host={session.host}
                    previewHost={previewHost}
                    values={values}
                    options={options}
                    onComplete={vi.fn()}
                />
            );
        },
    },
    {
        api: 'MongoDB',
        preview: (previewHost, options) => {
            const session = createMongoSession({ accountId: 'M1', previewHost, session: 'E' });
            session.setSettings({ latency: 0 });
            return (
                <CollectionPreview
                    host={session.host}
                    previewHost={previewHost}
                    options={options}
                    onComplete={vi.fn()}
                />
            );
        },
    },
    {
        api: 'Gremlin',
        preview: (previewHost, options) => {
            const values = resolveGremlinCard(getGremlinScenario('NG-01'), 0);
            const session = createGremlinSession({ values, accountId: values.account, previewHost, session: 'E' });
            session.setSettings({ latency: 0 });
            return (
                <GraphPreview
                    host={session.host}
                    previewHost={previewHost}
                    values={values}
                    options={options}
                    onComplete={vi.fn()}
                />
            );
        },
    },
    {
        api: 'Table',
        preview: (previewHost, options) => {
            const preset = presets[0];
            const session = createTablesSession({
                accountId: preset.account,
                previewHost,
                session: 'E',
                readOfferHook: preset.readOfferHook,
            });
            session.setSettings({ latency: 0 });
            return (
                <CreateTablePreview
                    host={session.host}
                    previewHost={previewHost}
                    preset={preset}
                    options={options}
                    onComplete={vi.fn()}
                />
            );
        },
    },
];

const spacing = (element: Element): string[] => {
    const styles = getComputedStyle(element);
    return ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-left', 'margin-right'].map(
        (property) => styles.getPropertyValue(property),
    );
};

describe.each(cases)('$api preview host alignment', ({ preview }) => {
    it.each(['default', 'legacy'] as const)(
        'keeps %s body and footer spacing identical between hosts',
        async (layout) => {
            const options = { ...defaultFormLayoutOptions, layout };
            const { container } = render(
                <FluentProvider theme={webLightTheme}>
                    {preview('portal', options)}
                    {preview('explorer', options)}
                </FluentProvider>,
            );
            await waitFor(() => {
                expect(container.querySelector('[data-testid="form-loading"]')).toBeNull();
                expect(container.querySelectorAll('form input').length).toBeGreaterThanOrEqual(2);
            });
            const [portal, explorer] = Array.from(container.querySelectorAll('form')).map((form) =>
                Array.from(form.children).slice(0, 2).map(spacing),
            );
            expect(explorer).toEqual(portal);
        },
    );
});
