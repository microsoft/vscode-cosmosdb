/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { CassandraApp } from './cassandra/CassandraApp.js';
import { GremlinApp } from './gremlin/GremlinApp.js';
import { MongoApp } from './mongo/MongoApp.js';
import { TablesApp } from './tables/TablesApp.js';
import './styles.css';

type Page = 'nosql' | 'cassandra' | 'mongo' | 'gremlin' | 'tables';

const pages: readonly Page[] = ['nosql', 'cassandra', 'mongo', 'gremlin', 'tables'];

const pageFromHash = (): Page => pages.find((page) => window.location.hash === `#${page}`) ?? 'nosql';

const titles: Record<Page, string> = {
    nosql: 'NoSQL resource creator playground',
    cassandra: 'Cassandra resource manager playground',
    mongo: 'MongoDB resource manager playground',
    gremlin: 'Gremlin resource manager playground',
    tables: 'Tables resource manager playground',
};

const apps: Record<Exclude<Page, 'nosql'>, () => React.ReactElement> = {
    cassandra: CassandraApp,
    mongo: MongoApp,
    gremlin: GremlinApp,
    tables: TablesApp,
};

/** One playground per entry: `#nosql` (default), `#cassandra`, `#mongo`, `#gremlin` and `#tables`. */
const Root = (): React.ReactElement => {
    const [page, setPage] = React.useState<Page>(pageFromHash);
    React.useEffect(() => {
        const onHashChange = (): void => setPage(pageFromHash());
        window.addEventListener('hashchange', onHashChange);
        return () => window.removeEventListener('hashchange', onHashChange);
    }, []);
    React.useEffect(() => {
        document.title = titles[page];
    }, [page]);
    return (
        <>
            <nav className="api-nav" aria-label="Playground entry">
                {pages.map((item) => (
                    <a key={item} href={`#${item}`} aria-current={page === item ? 'page' : undefined}>
                        /{item}
                    </a>
                ))}
            </nav>
            {page === 'nosql' ? (
                <App />
            ) : (
                <FluentProvider theme={webLightTheme}>{React.createElement(apps[page])}</FluentProvider>
            )}
        </>
    );
};

const root = document.getElementById('root');
if (!root) {
    throw new Error('Playground root element was not found.');
}
createRoot(root).render(<Root />);
