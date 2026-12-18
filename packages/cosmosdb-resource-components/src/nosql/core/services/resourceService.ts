/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { buildArmCreateDatabaseBody } from '../../../shared/core/requests/builders.js';
import { createOperationProgress } from '../../../shared/core/services/operationProgress.js';
import {
    createResourceCore,
    type ResourceCoreService,
    type ResourceKind,
} from '../../../shared/core/services/resourceCore.js';
import { getErrorMessage, ResourceOperationError } from '../../../shared/core/types/errors.js';
import { sqlContainerPath, sqlContainersPath, sqlDatabasePath, sqlDatabasesPath } from '../arm/sqlUrls.js';
import { toAccountSnapshot } from '../logic/account.js';
import { buildArmCreateContainerBody, buildSdkCreateContainerBodies } from '../requests/builders.js';
import { createTranslator } from '../strings/index.js';
import { type CreatedEvent, type HostContext } from '../types/host.js';
import { type CreateContainerInput } from '../types/inputs.js';

export { parseArmOffer, parseSdkOffer, resolveTransport } from '../../../shared/core/services/resourceCore.js';
export type {
    ArmThroughputSettings,
    DeleteFeedbackOptions,
    DeleteSupport,
    ReadOptions,
    ResourceCoreService,
    WriteTransport,
} from '../../../shared/core/services/resourceCore.js';

export interface ResourceService extends ResourceCoreService {
    createContainer(input: CreateContainerInput, signal?: AbortSignal): Promise<CreatedEvent>;
}

const nosqlResourceKind: ResourceKind = {
    toAccountSnapshot,
    databasesPath: sqlDatabasesPath,
    databasePath: sqlDatabasePath,
    containersPath: sqlContainersPath,
    containerPath: sqlContainerPath,
};

export const createResourceService = (host: HostContext): ResourceService => {
    const t = createTranslator(host.strings);
    const { service, internals } = createResourceCore(host, nosqlResourceKind, t);
    const { requireArm, requireDataPlaneForManagement, toDataPlaneError, tracked, assertValidId } = internals;
    const { transport } = service;

    const createContainer = async (input: CreateContainerInput, signal?: AbortSignal): Promise<CreatedEvent> => {
        const values = { databaseId: input.database.id, containerId: input.containerId };
        const progress = createOperationProgress(host.notifications, t('operations.creatingContainer', values));
        try {
            const event = await tracked(
                'CreateContainer',
                {
                    transport,
                    newDatabase: input.database.isNew,
                    throughputMode: input.throughput?.mode ?? 'none',
                    partitionKeyKind: input.partitionKey?.kind,
                    largePartitionKey: input.partitionKey?.version === 2,
                    hasUniqueKeys: !!input.uniqueKeyPolicy?.uniqueKeys.length,
                    hasVectorPolicy: !!input.vectorEmbeddingPolicy?.vectorEmbeddings.length,
                    hasFullTextPolicy: !!input.fullTextPolicy?.fullTextPaths.length,
                    analyticalStore: !!input.analyticalStorageTtl,
                },
                async (): Promise<CreatedEvent> => {
                    assertValidId(input.database.id);
                    assertValidId(input.containerId);
                    let databaseCreated = false;
                    try {
                        if (transport === 'arm') {
                            const { arm, account } = requireArm();
                            if (input.database.isNew) {
                                const databasePath = sqlDatabasePath(account, input.database.id);
                                if (await arm.get(databasePath, signal)) {
                                    throw new ResourceOperationError(
                                        'AlreadyExists',
                                        t('operations.databaseAlreadyExists', values),
                                    );
                                }
                                progress.open();
                                await arm.put(
                                    databasePath,
                                    buildArmCreateDatabaseBody({ databaseId: input.database.id }),
                                    signal,
                                );
                                databaseCreated = true;
                            } else if (
                                await arm.get(sqlContainerPath(account, input.database.id, input.containerId), signal)
                            ) {
                                throw new ResourceOperationError(
                                    'AlreadyExists',
                                    t('operations.containerAlreadyExists', values),
                                );
                            }
                            progress.open();
                            await arm.put(
                                sqlContainerPath(account, input.database.id, input.containerId),
                                buildArmCreateContainerBody(input),
                                signal,
                            );
                        } else {
                            const dataPlane = requireDataPlaneForManagement();
                            const { databaseBody, containerBody } = buildSdkCreateContainerBodies(input);
                            try {
                                if (
                                    input.database.isNew &&
                                    (await dataPlane.listDatabases(signal)).some((d) => d.id === input.database.id)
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
                        throw databaseCreated
                            ? typed.withPartial({ databaseCreated: true, databaseId: input.database.id })
                            : typed;
                    }
                    return {
                        databaseId: input.database.id,
                        containerId: input.containerId,
                        databaseCreated,
                        containerCreated: true,
                        ...(input.partitionKey ? { partitionKeyPaths: [...input.partitionKey.paths] } : {}),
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

    return { ...service, createContainer };
};
