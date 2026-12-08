/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ResourceErrorCode =
    /** A database or container with the requested id already exists. */
    | 'AlreadyExists'
    /** Entra ID data-plane tokens cannot create or delete databases/containers; use ARM instead. */
    | 'UnsupportedAuthForManagement'
    /** An ARM call was needed but the host did not provide coordinates or an ARM credential. */
    | 'ArmNotConfigured'
    /** A data-plane call was needed but the host did not provide a data-plane transport. */
    | 'DataPlaneNotConfigured'
    /** The account is not an Azure Cosmos DB for NoSQL account. */
    | 'NotNoSqlAccount'
    /** The account is not an Azure Cosmos DB for Apache Cassandra account. */
    | 'NotCassandraAccount'
    /** The account is not an Azure Cosmos DB for MongoDB (RU) account. */
    | 'NotMongoAccount'
    /** The account is not an Azure Cosmos DB for Apache Gremlin account. */
    | 'NotGremlinAccount'
    /** The account is not an Azure Cosmos DB for Table account. */
    | 'NotTablesAccount'
    /** The operation does not exist for this API (e.g. New Database for Azure Cosmos DB for Table). */
    | 'UnsupportedOperation'
    /** A host proxy request (Cassandra CQL, Mongo createCollection) failed. */
    | 'ProxyRequestFailed'
    /** A host proxy request was needed but the host did not provide a proxy transport. */
    | 'ProxyNotConfigured'
    /** An ARM request returned a non-success status. */
    | 'ArmRequestFailed'
    /** A long-running ARM operation ended in `Failed` or `Canceled`. */
    | 'OperationFailed'
    /** The request was accepted but its status could not be tracked (e.g. 403 on the status URL). */
    | 'OperationStatusUnavailable'
    /** A long-running ARM operation did not complete before the configured timeout. */
    | 'OperationTimedOut'
    /** A data-plane (SDK) request failed. */
    | 'DataPlaneRequestFailed'
    /** Client-side validation failed; see `validationErrors`. */
    | 'Validation'
    /** The caller aborted the request. */
    | 'Aborted';

/** @deprecated Use {@link ResourceErrorCode}. */
export type CreateErrorCode = ResourceErrorCode;

export interface PartialCreateResult {
    /** The database was created before the container request failed. */
    databaseCreated: boolean;
    databaseId?: string;
}

/** Typed failure of any package operation (reads, creates and deletes). */
export class ResourceOperationError extends Error {
    readonly code: ResourceErrorCode;
    readonly status?: number;
    /** ARM/service error code (e.g. `AuthorizationFailed`, `BadRequest`). */
    readonly serviceCode?: string;
    readonly partial?: PartialCreateResult;
    readonly validationErrors?: string[];

    constructor(
        code: ResourceErrorCode,
        message: string,
        details: {
            status?: number;
            serviceCode?: string;
            partial?: PartialCreateResult;
            validationErrors?: string[];
            cause?: unknown;
        } = {},
    ) {
        super(message);
        this.name = 'ResourceOperationError';
        this.code = code;
        this.status = details.status;
        this.serviceCode = details.serviceCode;
        this.partial = details.partial;
        this.validationErrors = details.validationErrors;
        if (details.cause !== undefined) {
            (this as { cause?: unknown }).cause = details.cause;
        }
    }

    withPartial(partial: PartialCreateResult): ResourceOperationError {
        return new ResourceOperationError(this.code, this.message, {
            status: this.status,
            serviceCode: this.serviceCode,
            validationErrors: this.validationErrors,
            cause: (this as { cause?: unknown }).cause,
            partial,
        });
    }
}

export const isResourceOperationError = (error: unknown): error is ResourceOperationError =>
    error instanceof ResourceOperationError;

/** @deprecated Use {@link ResourceOperationError}; same class, so `instanceof` checks are unaffected. */
export const CreateResourceError = ResourceOperationError;
/** @deprecated Use {@link ResourceOperationError}. */
export type CreateResourceError = ResourceOperationError;
/** @deprecated Use {@link isResourceOperationError}. */
export const isCreateResourceError = isResourceOperationError;

export const getErrorMessage = (error: unknown): string => {
    if (typeof error === 'string') {
        return error;
    }
    if (error instanceof Error && error.message) {
        return error.message;
    }
    if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
        return (error as { message: string }).message;
    }
    return String(error);
};
