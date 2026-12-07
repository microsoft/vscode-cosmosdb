/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { throughputSettingsPath } from '../../../shared/core/arm/urls.js';
import { isServerlessAccount } from '../../../shared/core/logic/account.js';
import { sumOfferThroughput } from '../../../shared/core/logic/throughput.js';
import {
    createResourceCore,
    parseArmOffer,
    type ArmThroughputSettings,
    type DeleteFeedbackOptions,
    type ReadOptions,
    type ResourceCoreInternals,
    type ResourceKind,
} from '../../../shared/core/services/resourceCore.js';
import { type CoreTranslate } from '../../../shared/core/strings/index.js';
import { type AccountSnapshot } from '../../../shared/core/types/account.js';
import { ResourceOperationError } from '../../../shared/core/types/errors.js';
import { type DeleteTarget, type HostContextBase } from '../../../shared/core/types/host.js';
import { type ContainerInfo, type DatabaseInfo, type Offer } from '../../../shared/core/types/resources.js';
import { tablePath, tablesPath } from '../arm/tablesUrls.js';
import { TABLES_DATABASE_ID } from '../logic/constants.js';
import { type TablesDbState } from '../model/tableForm.js';
import { type HostContext } from '../types/host.js';

export interface TablesSnapshot {
    tablesDb: TablesDbState;
    tables: ContainerInfo[];
}

export interface ReadTablesOptions {
    /** Also read every table's throughput (needed for the throughput-cap total). */
    includeTableOffers?: boolean;
    signal?: AbortSignal;
}

/** The reads `/tables` needs, from the data plane (Data Explorer, T4) or from ARM (Portal). */
export interface TablesReader {
    listDatabases(options?: ReadOptions): Promise<DatabaseInfo[]>;
    listContainers(databaseId: string, options?: ReadOptions): Promise<ContainerInfo[]>;
    getProvisionedThroughput(signal?: AbortSignal): Promise<number>;
    isFirstResourceCreated(databases: DatabaseInfo[], signal?: AbortSignal): Promise<boolean>;
    getDeleteFeedbackEligibility(target: DeleteTarget, options?: DeleteFeedbackOptions): Promise<boolean>;
    readTables(options?: ReadTablesOptions): Promise<TablesSnapshot>;
    /** Duplicate check before an ARM create. */
    tableExists(tableId: string, signal?: AbortSignal): Promise<boolean>;
}

/**
 * Data Explorer's Tables reads: always the Cosmos DB client, even when writes go to ARM. A brand-new account has no
 * `TablesDB` yet, so `TablesDB` is looked up first and its tables are read only when it exists.
 */
export const createDataPlaneTablesReader = (
    host: HostContextBase,
    kind: ResourceKind,
    t: CoreTranslate,
): TablesReader => {
    const { service: core } = createResourceCore(
        { ...host, transport: { ...host.transport, mode: 'dataPlane' } },
        kind,
        t,
    );
    const findTablesDb = async (options: ReadOptions): Promise<DatabaseInfo | undefined> =>
        (await core.listDatabases(options)).find((database) => database.id === TABLES_DATABASE_ID);
    const listTables = async (options: ReadOptions = {}): Promise<ContainerInfo[]> =>
        (await findTablesDb({ signal: options.signal })) ? core.listContainers(TABLES_DATABASE_ID, options) : [];

    return {
        listDatabases: core.listDatabases,
        listContainers: (databaseId, options) =>
            databaseId === TABLES_DATABASE_ID ? listTables(options) : Promise.resolve([]),
        getProvisionedThroughput: core.getProvisionedThroughput,
        isFirstResourceCreated: core.isFirstResourceCreated,
        getDeleteFeedbackEligibility: core.getDeleteFeedbackEligibility,
        readTables: async ({ includeTableOffers, signal } = {}) => {
            const tablesDb = await findTablesDb({ includeOffers: true, signal });
            const tables = tablesDb
                ? await core.listContainers(TABLES_DATABASE_ID, { includeOffers: includeTableOffers, signal })
                : [];
            return {
                tablesDb: {
                    exists: !!tablesDb,
                    isShared: !!tablesDb?.offer,
                    isSharedKnown: true,
                    offer: tablesDb?.offer,
                },
                tables,
            };
        },
        tableExists: async (tableId, signal) => (await listTables({ signal })).some((table) => table.id === tableId),
    };
};

interface ArmListItem {
    name?: string;
    properties?: { resource?: { id?: string } };
}

/**
 * ARM reads (Portal). ARM has no `TablesDB` resource: the reader reports a synthetic `TablesDB` whose offer comes only
 * from the host's optional `tablesDb.readOffer` hook (T13), and lists tables with `GET …/tables`.
 */
export const createArmTablesReader = (
    host: HostContext,
    internals: ResourceCoreInternals,
    getAccount: (signal?: AbortSignal) => Promise<AccountSnapshot>,
): TablesReader => {
    const { requireArm, tracked } = internals;

    const isServerless = async (signal?: AbortSignal): Promise<boolean> =>
        isServerlessAccount(await getAccount(signal));

    const readTablesDbOffer = async (signal?: AbortSignal): Promise<{ offer?: Offer; known: boolean }> => {
        if (await isServerless(signal)) {
            return { known: true };
        }
        const readOffer = host.tablesDb?.readOffer;
        return readOffer ? { offer: await readOffer(signal), known: true } : { known: false };
    };

    const readTableOffer = async (tableId: string, signal?: AbortSignal): Promise<Offer | undefined> => {
        const { arm, account } = requireArm();
        try {
            return parseArmOffer(
                await arm.get<ArmThroughputSettings>(throughputSettingsPath(tablePath(account, tableId)), signal),
            );
        } catch (error) {
            if (error instanceof ResourceOperationError && error.serviceCode === 'NotFound') {
                return undefined;
            }
            throw error;
        }
    };

    const listTables = (options: ReadOptions = {}): Promise<ContainerInfo[]> =>
        tracked('ReadContainers', { transport: 'arm', includeOffers: !!options.includeOffers }, async () => {
            const { signal } = options;
            const includeOffers = !!options.includeOffers && !(await isServerless(signal));
            const { arm, account } = requireArm();
            const items = await arm.list<ArmListItem>(tablesPath(account), signal);
            return Promise.all(
                items.map(async (item) => {
                    const id = item.properties?.resource?.id ?? item.name ?? '';
                    return {
                        id,
                        databaseId: TABLES_DATABASE_ID,
                        offer: includeOffers ? await readTableOffer(id, signal) : undefined,
                    };
                }),
            );
        });

    const listDatabases = (options: ReadOptions = {}): Promise<DatabaseInfo[]> =>
        tracked('ReadDatabases', { transport: 'arm', includeOffers: !!options.includeOffers }, async () => [
            {
                id: TABLES_DATABASE_ID,
                offer: options.includeOffers ? (await readTablesDbOffer(options.signal)).offer : undefined,
            },
        ]);

    return {
        listDatabases,
        listContainers: (databaseId, options) =>
            databaseId === TABLES_DATABASE_ID ? listTables(options) : Promise.resolve([]),
        getProvisionedThroughput: (signal) =>
            tracked('ReadOffers', { transport: 'arm' }, async () => {
                const [tablesDb, tables] = await Promise.all([
                    readTablesDbOffer(signal),
                    listTables({ includeOffers: true, signal }),
                ]);
                return sumOfferThroughput([tablesDb.offer, ...tables.map((table) => table.offer)]);
            }),
        isFirstResourceCreated: async (databases, signal) =>
            databases.some((database) => database.offer) || (await listTables({ signal })).length > 0,
        getDeleteFeedbackEligibility: async (target, options = {}) => {
            if (target.kind === 'database') {
                return false;
            }
            try {
                if ((await listTables({ signal: options.signal })).length > 1) {
                    return false;
                }
                return !(await readTablesDbOffer(options.signal)).offer;
            } catch {
                return false;
            }
        },
        readTables: async ({ includeTableOffers, signal } = {}) => {
            const [tablesDb, tables] = await Promise.all([
                readTablesDbOffer(signal),
                listTables({ includeOffers: includeTableOffers, signal }),
            ]);
            return {
                tablesDb: {
                    exists: tables.length > 0 || !!tablesDb.offer,
                    isShared: !!tablesDb.offer,
                    isSharedKnown: tablesDb.known,
                    offer: tablesDb.offer,
                },
                tables,
            };
        },
        tableExists: async (tableId, signal) => {
            const { arm, account } = requireArm();
            return !!(await arm.get(tablePath(account, tableId), signal));
        },
    };
};
