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
} from '../../../shared/core/services/resourceCore.js';
import { getErrorMessage, ResourceOperationError } from '../../../shared/core/types/errors.js';
import { type CreatedEvent } from '../../../shared/core/types/host.js';
import {
    cassandraKeyspacePath,
    cassandraKeyspacesPath,
    cassandraTablePath,
    cassandraTablesPath,
} from '../arm/cassandraUrls.js';
import { toCassandraAccountSnapshot } from '../logic/account.js';
import { DEFAULT_PROXY_TIMEOUT_MS } from '../logic/constants.js';
import {
    buildArmCreateKeyspaceBody,
    buildArmCreateTableBody,
    buildCreateKeyspaceCql,
    buildCreateTableCql,
} from '../requests/builders.js';
import { parseCqlTableSchema } from '../schema/parseCqlSchema.js';
import { createTranslator, type Translate } from '../strings/index.js';
import { type CassandraDdlRequest, type CassandraProxyTransport, type HostContext } from '../types/host.js';
import { type CreateTableInput } from '../types/inputs.js';

/** How Add Table reaches the service: CQL through the host's proxy (Data Explorer) or ARM (Azure portal). */
export type TableTransport = 'proxy' | 'arm';

export const resolveTableTransport = (host: HostContext): TableTransport =>
    host.transport.cassandraProxy ? 'proxy' : 'arm';

export interface CassandraService extends ResourceCoreService {
    readonly tableTransport: TableTransport;
    /**
     * Creates the keyspace first when `keyspace.isNew`, then the table. A failure after the keyspace was created rejects
     * with `partial.databaseCreated`. Keyspace create via this method uses the table transport (CQL or ARM); the New
     * Keyspace form uses `createDatabase` (ARM or SDK), as Data Explorer does.
     */
    createTable(input: CreateTableInput, signal?: AbortSignal): Promise<CreatedEvent>;
}

export const cassandraResourceKind: ResourceKind = {
    toAccountSnapshot: toCassandraAccountSnapshot,
    databasesPath: cassandraKeyspacesPath,
    databasePath: cassandraKeyspacePath,
    containersPath: cassandraTablesPath,
    containerPath: cassandraTablePath,
};

const getStatus = (error: unknown): number | undefined => {
    const status = (error as { status?: unknown } | undefined)?.status;
    return typeof status === 'number' ? status : undefined;
};

export const createCassandraService = (host: HostContext): CassandraService => {
    const t: Translate = createTranslator(host.strings);
    const { service, internals } = createResourceCore(host, cassandraResourceKind, t);
    const { requireArm, tracked, assertValidId } = internals;
    const tableTransport = resolveTableTransport(host);

    /** Runs one statement with the proxy timeout (Data Explorer only timed the keyspace statement out, Δ5). */
    const executeDdl = async (
        proxy: CassandraProxyTransport,
        request: Omit<CassandraDdlRequest, 'signal'>,
        resource: string,
        signal?: AbortSignal,
    ): Promise<void> => {
        if (signal?.aborted) {
            throw new ResourceOperationError('Aborted', 'The operation was aborted.');
        }
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, host.transport.proxyTimeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS);
        const onAbort = () => controller.abort();
        signal?.addEventListener('abort', onAbort, { once: true });
        try {
            await proxy.executeDdl({ ...request, signal: controller.signal });
        } catch (error) {
            if (signal?.aborted) {
                throw new ResourceOperationError('Aborted', 'The operation was aborted.');
            }
            if (timedOut) {
                throw new ResourceOperationError('OperationTimedOut', t('operations.proxyTimedOut', { resource }));
            }
            if (error instanceof ResourceOperationError) {
                throw error;
            }
            throw new ResourceOperationError('ProxyRequestFailed', getErrorMessage(error), {
                status: getStatus(error),
                cause: error,
            });
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        }
    };

    /**
     * Δ7: Data Explorer sent the CQL without checking. The proxy path checks with the package's own reads, best effort
     * (a failed read does not block the create; the service still rejects duplicates). F5: the ids go into the CQL
     * unquoted, and CQL folds unquoted names to lower case, so the names are compared case-insensitively.
     */
    const findExisting = async (
        input: CreateTableInput,
        signal?: AbortSignal,
    ): Promise<'keyspace' | 'table' | undefined> => {
        const sameName = (id: string, other: string): boolean => id.toLowerCase() === other.toLowerCase();
        try {
            if (input.keyspace.isNew) {
                const keyspaces = await service.listDatabases({ signal });
                return keyspaces.some((keyspace) => sameName(keyspace.id, input.keyspace.id)) ? 'keyspace' : undefined;
            }
            const tables = await service.listContainers(input.keyspace.id, { signal });
            return tables.some((table) => sameName(table.id, input.tableId)) ? 'table' : undefined;
        } catch (error) {
            if (error instanceof ResourceOperationError && error.code === 'Aborted') {
                throw error;
            }
            return undefined;
        }
    };

    const createTable = async (input: CreateTableInput, signal?: AbortSignal): Promise<CreatedEvent> => {
        const keyspaceId = input.keyspace.id.trim();
        const tableId = input.tableId.trim();
        const values = { databaseId: keyspaceId, containerId: tableId };
        const tableLabel = t('panel.containerLabel').toLocaleLowerCase();
        const progress = createOperationProgress(host.notifications, t('operations.creatingContainer', values));
        try {
            const event = await tracked(
                'CreateContainer',
                {
                    transport: tableTransport,
                    newDatabase: input.keyspace.isNew,
                    throughputMode: input.throughput?.mode ?? 'none',
                    columnCount: input.schema?.columns.length,
                    partitionKeyCount: input.schema?.partitionKeys.length,
                    clusterKeyCount: input.schema?.clusterKeys.length,
                },
                async (): Promise<CreatedEvent> => {
                    assertValidId(keyspaceId);
                    assertValidId(tableId);
                    // The proxy runs CQL with unquoted names, which fold to lower case; ARM keeps the ids as typed.
                    const fold = (id: string): string => (tableTransport === 'proxy' ? id.toLowerCase() : id);
                    const createdKeyspaceId = fold(keyspaceId);
                    const createdTableId = fold(tableId);
                    let databaseCreated = false;
                    try {
                        if (tableTransport === 'proxy') {
                            const proxy = host.transport.cassandraProxy!;
                            const existing = await findExisting(
                                { ...input, keyspace: { ...input.keyspace, id: keyspaceId }, tableId },
                                signal,
                            );
                            if (existing === 'keyspace') {
                                throw new ResourceOperationError(
                                    'AlreadyExists',
                                    t('operations.databaseAlreadyExists', values),
                                );
                            }
                            if (existing === 'table') {
                                throw new ResourceOperationError(
                                    'AlreadyExists',
                                    t('operations.containerAlreadyExists', values),
                                );
                            }
                            progress.open();
                            if (input.keyspace.isNew) {
                                await executeDdl(
                                    proxy,
                                    { kind: 'createKeyspace', statement: buildCreateKeyspaceCql(keyspaceId) },
                                    t('panel.databaseLabel').toLocaleLowerCase(),
                                    signal,
                                );
                                databaseCreated = true;
                            }
                            await executeDdl(
                                proxy,
                                {
                                    kind: 'createTable',
                                    statement: buildCreateTableCql({
                                        keyspaceId,
                                        tableId,
                                        schemaText: input.schemaText,
                                        throughput: input.throughput,
                                    }),
                                },
                                tableLabel,
                                signal,
                            );
                        } else {
                            const schema = input.schema ?? parseCqlTableSchema(input.schemaText).schema;
                            if (!schema) {
                                const message = t('addTable.schemaInvalid');
                                throw new ResourceOperationError('Validation', message, {
                                    validationErrors: [message],
                                });
                            }
                            const { arm, account } = requireArm();
                            if (input.keyspace.isNew) {
                                const keyspacePath = cassandraKeyspacePath(account, keyspaceId);
                                if (await arm.get(keyspacePath, signal)) {
                                    throw new ResourceOperationError(
                                        'AlreadyExists',
                                        t('operations.databaseAlreadyExists', values),
                                    );
                                }
                                progress.open();
                                await arm.put(
                                    keyspacePath,
                                    buildArmCreateKeyspaceBody({ databaseId: keyspaceId }),
                                    signal,
                                );
                                databaseCreated = true;
                            } else if (await arm.get(cassandraTablePath(account, keyspaceId, tableId), signal)) {
                                throw new ResourceOperationError(
                                    'AlreadyExists',
                                    t('operations.containerAlreadyExists', values),
                                );
                            }
                            progress.open();
                            await arm.put(
                                cassandraTablePath(account, keyspaceId, tableId),
                                buildArmCreateTableBody(tableId, schema, input.throughput),
                                signal,
                            );
                        }
                    } catch (error) {
                        const typed =
                            error instanceof ResourceOperationError
                                ? error
                                : new ResourceOperationError('ArmRequestFailed', getErrorMessage(error), {
                                      cause: error,
                                  });
                        throw databaseCreated
                            ? typed.withPartial({ databaseCreated: true, databaseId: createdKeyspaceId })
                            : typed;
                    }
                    return {
                        databaseId: createdKeyspaceId,
                        containerId: createdTableId,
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

    return { ...service, tableTransport, createTable };
};

export { resolveTransport };
