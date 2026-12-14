/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildArmCreateDatabaseBody } from '../../../shared/core/requests/builders.js';
import { createOperationProgress } from '../../../shared/core/services/operationProgress.js';
import {
    createResourceCore,
    resolveTransport,
    type ResourceCoreService,
    type ResourceKind,
} from '../../../shared/core/services/resourceCore.js';
import { getErrorMessage, ResourceOperationError } from '../../../shared/core/types/errors.js';
import { type CreatedEvent } from '../../../shared/core/types/host.js';
import { gremlinDatabasePath, gremlinDatabasesPath, gremlinGraphPath, gremlinGraphsPath } from '../arm/gremlinUrls.js';
import { toGremlinAccountSnapshot } from '../logic/account.js';
import { buildArmCreateGraphBody, buildSdkCreateGraphBodies } from '../requests/builders.js';
import { createTranslator, type Translate } from '../strings/index.js';
import { type HostContext } from '../types/host.js';
import { type CreateGraphInput } from '../types/inputs.js';

export interface GremlinService extends ResourceCoreService {
    /**
     * ARM: `GET` the database (new) or the graph (existing), `PUT` the database when new, then `PUT` the graph; a failure
     * after the database `PUT` rejects with `partial.databaseCreated`. Data plane: refused for an Entra ID credential;
     * a new database whose id is already listed is refused with `AlreadyExists` before any write; else
     * `createIfNotExists` + `containers.create` (a 409 maps to `AlreadyExists`).
     */
    createGraph(input: CreateGraphInput, signal?: AbortSignal): Promise<CreatedEvent>;
}

export const gremlinResourceKind: ResourceKind = {
    toAccountSnapshot: toGremlinAccountSnapshot,
    databasesPath: gremlinDatabasesPath,
    databasePath: gremlinDatabasePath,
    containersPath: gremlinGraphsPath,
    containerPath: gremlinGraphPath,
};

export const createGremlinService = (host: HostContext): GremlinService => {
    const t: Translate = createTranslator(host.strings);
    const { service, internals } = createResourceCore(host, gremlinResourceKind, t);
    const { requireArm, requireDataPlaneForManagement, toDataPlaneError, tracked, assertValidId } = internals;
    const { transport } = service;

    const createGraph = async (input: CreateGraphInput, signal?: AbortSignal): Promise<CreatedEvent> => {
        const databaseId = input.database.id;
        const graphId = input.graphId;
        const values = { databaseId, containerId: graphId };
        const progress = createOperationProgress(host.notifications, t('operations.creatingContainer', values));
        try {
            const event = await tracked(
                'CreateContainer',
                {
                    transport,
                    newDatabase: input.database.isNew,
                    throughputMode: input.throughput?.mode ?? 'none',
                    sharedThroughput: input.hasSharedThroughput,
                    indexing: input.indexingPolicy.includedPaths.length > 0 ? 'automatic' : 'off',
                },
                async (): Promise<CreatedEvent> => {
                    assertValidId(databaseId);
                    assertValidId(graphId);
                    let databaseCreated = false;
                    try {
                        if (transport === 'arm') {
                            const { arm, account } = requireArm();
                            if (input.database.isNew) {
                                const databasePath = gremlinDatabasePath(account, databaseId);
                                if (await arm.get(databasePath, signal)) {
                                    throw new ResourceOperationError(
                                        'AlreadyExists',
                                        t('operations.databaseAlreadyExists', values),
                                    );
                                }
                                progress.open();
                                await arm.put(databasePath, buildArmCreateDatabaseBody({ databaseId }), signal);
                                databaseCreated = true;
                            } else if (await arm.get(gremlinGraphPath(account, databaseId, graphId), signal)) {
                                throw new ResourceOperationError(
                                    'AlreadyExists',
                                    t('operations.containerAlreadyExists', values),
                                );
                            }
                            progress.open();
                            await arm.put(
                                gremlinGraphPath(account, databaseId, graphId),
                                buildArmCreateGraphBody(input),
                                signal,
                            );
                        } else {
                            const dataPlane = requireDataPlaneForManagement();
                            const { databaseBody, containerBody } = buildSdkCreateGraphBodies(input);
                            try {
                                if (
                                    input.database.isNew &&
                                    (await dataPlane.listDatabases(signal)).some((d) => d.id === databaseId)
                                ) {
                                    throw new ResourceOperationError(
                                        'AlreadyExists',
                                        t('operations.databaseAlreadyExists', values),
                                    );
                                }
                                progress.open();
                                ({ databaseCreated } = await dataPlane.createContainer(
                                    databaseBody,
                                    containerBody,
                                    signal,
                                    input.database.isNew,
                                ));
                            } catch (error) {
                                databaseCreated = !!(error as { databaseCreated?: boolean } | undefined)
                                    ?.databaseCreated;
                                throw toDataPlaneError(error, t('operations.containerAlreadyExists', values));
                            }
                        }
                    } catch (error) {
                        const typed =
                            error instanceof ResourceOperationError
                                ? error
                                : new ResourceOperationError('ArmRequestFailed', getErrorMessage(error), {
                                      cause: error,
                                  });
                        throw databaseCreated ? typed.withPartial({ databaseCreated: true, databaseId }) : typed;
                    }
                    return {
                        databaseId,
                        containerId: graphId,
                        databaseCreated,
                        containerCreated: true,
                        partitionKeyPaths: input.partitionKey.paths,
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

    return { ...service, createGraph };
};

export { resolveTransport };
