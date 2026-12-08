/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createOperationProgress } from '../../../shared/core/services/operationProgress.js';
import {
    createResourceCore,
    resolveTransport,
    type ResourceCoreService,
    type ResourceKind,
    type WriteTransport,
} from '../../../shared/core/services/resourceCore.js';
import { getErrorMessage, ResourceOperationError } from '../../../shared/core/types/errors.js';
import { type CreatedEvent } from '../../../shared/core/types/host.js';
import { tablePath, tablesPath } from '../arm/tablesUrls.js';
import { toTablesAccountSnapshot } from '../logic/account.js';
import { TABLES_DATABASE_ID } from '../logic/constants.js';
import { buildArmCreateTableBody, buildSdkCreateTableBodies } from '../requests/builders.js';
import { createTranslator, type Translate } from '../strings/index.js';
import { type HostContext } from '../types/host.js';
import { type CreateTableInput } from '../types/inputs.js';
import {
    createArmTablesReader,
    createDataPlaneTablesReader,
    type ReadTablesOptions,
    type TablesSnapshot,
} from './tablesReads.js';

export type { ReadTablesOptions, TablesSnapshot };

/** Service message when key-based metadata writes are disabled on the account (`disableKeyBasedMetadataWriteAccess`). */
const KEY_BASED_METADATA_WRITE_BLOCKED = 'is not allowed through Azure Cosmos DB endpoint';

export interface TablesService extends ResourceCoreService {
    /** Where reads go: `transport.reads`, or the write transport when omitted (T4, T12). */
    readonly readTransport: WriteTransport;
    /** The form's load: the `TablesDB` state (offer when known) and the tables, with their offers on request. */
    readTables(options?: ReadTablesOptions): Promise<TablesSnapshot>;
    /**
     * ARM: a duplicate check through the read transport (`GET …/tables/{id}`, or Data Explorer's data-plane list), then
     * `PUT …/tables/{id}`. Data plane: `createIfNotExists(TablesDB)` + `containers.create` with any credential, an Entra
     * ID token included (T16); no existence check (a 409 maps to `AlreadyExists`); a service 401/403 is surfaced as is.
     */
    createTable(input: CreateTableInput, signal?: AbortSignal): Promise<CreatedEvent>;
}

const unsupported = (t: Translate): ResourceOperationError =>
    new ResourceOperationError('UnsupportedOperation', t('operations.unsupportedDatabaseOperation'));

/** ARM paths for Tables: tables have no database segment, and there is no database resource at all. */
const createTablesResourceKind = (t: Translate): ResourceKind => ({
    toAccountSnapshot: toTablesAccountSnapshot,
    databasesPath: () => {
        throw unsupported(t);
    },
    databasePath: () => {
        throw unsupported(t);
    },
    containersPath: (account) => tablesPath(account),
    containerPath: (account, _databaseId, tableId) => tablePath(account, tableId),
});

/**
 * The `/tables` service. Writes (create and delete table) follow `transport.mode` (Data Explorer's rule with `auto`);
 * reads follow `transport.reads`. There is no New Database and no Delete Database (T1, T29): both reject with
 * `UnsupportedOperation`.
 */
export const createTablesService = (host: HostContext): TablesService => {
    const t: Translate = createTranslator(host.strings);
    const kind = createTablesResourceKind(t);
    // T16: Data Explorer sends Entra ID data-plane tokens on Tables SDK writes and lets the service answer.
    const { service, internals } = createResourceCore(host, kind, t, { allowEntraDataPlaneManagement: true });
    const { requireArm, requireDataPlaneForManagement, toDataPlaneError, tracked, assertValidId } = internals;
    const { transport } = service;
    const readTransport: WriteTransport = host.transport.reads ?? resolveTransport(host);
    const reader =
        readTransport === 'dataPlane'
            ? createDataPlaneTablesReader(host, kind, t)
            : createArmTablesReader(host, internals, service.getAccount);

    const toCreateError = (error: unknown, alreadyExistsMessage: string): ResourceOperationError => {
        const typed = toDataPlaneError(error, alreadyExistsMessage);
        return getErrorMessage(error).includes(KEY_BASED_METADATA_WRITE_BLOCKED)
            ? new ResourceOperationError(typed.code, t('operations.keyBasedMetadataWriteBlocked'), {
                  status: typed.status,
                  serviceCode: typed.serviceCode,
                  cause: error,
              })
            : typed;
    };

    const createTable = async (input: CreateTableInput, signal?: AbortSignal): Promise<CreatedEvent> => {
        const tableId = input.tableId;
        const values = { databaseId: TABLES_DATABASE_ID, containerId: tableId };
        const progress = createOperationProgress(host.notifications, t('operations.creatingContainer', values));
        try {
            const event = await tracked(
                'CreateContainer',
                {
                    transport,
                    readTransport,
                    throughputMode: input.throughput?.mode ?? 'none',
                    sharedThroughput: input.hasSharedThroughput,
                    indexing: input.indexingPolicy.includedPaths.length > 0 ? 'automatic' : 'off',
                },
                async (): Promise<CreatedEvent> => {
                    assertValidId(tableId);
                    let databaseCreated = false;
                    if (transport === 'arm') {
                        const { arm, account } = requireArm();
                        if (await reader.tableExists(tableId, signal)) {
                            throw new ResourceOperationError(
                                'AlreadyExists',
                                t('operations.containerAlreadyExists', values),
                            );
                        }
                        progress.open();
                        await arm.put(tablePath(account, tableId), buildArmCreateTableBody(input), signal);
                    } else {
                        const dataPlane = requireDataPlaneForManagement();
                        const { databaseBody, containerBody } = buildSdkCreateTableBodies(input);
                        try {
                            progress.open();
                            ({ databaseCreated } = await dataPlane.createContainer(
                                databaseBody,
                                containerBody,
                                signal,
                            ));
                        } catch (error) {
                            throw toCreateError(error, t('operations.containerAlreadyExists', values));
                        }
                    }
                    return {
                        databaseId: TABLES_DATABASE_ID,
                        containerId: tableId,
                        databaseCreated,
                        containerCreated: true,
                    };
                },
            );
            progress.complete();
            host.notifications?.info(t('operations.createdContainer', values));
            return event;
        } catch (error) {
            progress.fail(t('operations.createContainerError', values), error);
            throw error;
        }
    };

    return {
        ...service,
        readTransport,
        listDatabases: reader.listDatabases,
        listContainers: reader.listContainers,
        getProvisionedThroughput: reader.getProvisionedThroughput,
        isFirstResourceCreated: reader.isFirstResourceCreated,
        getDeleteFeedbackEligibility: reader.getDeleteFeedbackEligibility,
        readTables: reader.readTables,
        createTable,
        createDatabase: () => Promise.reject(unsupported(t)),
        deleteDatabase: () => Promise.reject(unsupported(t)),
        // Every table lives in TablesDB, whatever database id the caller passes.
        deleteContainer: (input, signal) =>
            service.deleteContainer({ databaseId: TABLES_DATABASE_ID, containerId: input.containerId }, signal),
    };
};

export { resolveTransport };
