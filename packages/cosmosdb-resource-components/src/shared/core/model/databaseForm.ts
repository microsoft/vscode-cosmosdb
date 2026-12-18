/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isValidCosmosDbResourceId } from '../logic/ids.js';
import { type CoreStringKey } from '../strings/index.js';
import { type CreateDatabaseInput } from '../types/inputs.js';

/** The New Database panel only collects an id; throughput is never set (Data Explorer parity, decision #17). */
export interface DatabaseFormState {
    databaseId: string;
}

export const createInitialDatabaseFormState = (): DatabaseFormState => ({ databaseId: '' });

export interface DatabaseFormErrors {
    databaseId?: CoreStringKey;
    isValid: boolean;
}

/** Options of the New Database (`/nosql`) and New Keyspace (`/cassandra`) form model. */
export interface DatabaseFormOptions {
    /** Trim the id before validating and submitting. Data Explorer's New Database submits it as typed (default). */
    trimId?: boolean;
}

const getDatabaseId = (state: DatabaseFormState, options: DatabaseFormOptions): string =>
    options.trimId ? state.databaseId.trim() : state.databaseId;

export const validateDatabaseForm = (
    state: DatabaseFormState,
    options: DatabaseFormOptions = {},
): DatabaseFormErrors => {
    const id = getDatabaseId(state, options);
    const databaseId = !id
        ? 'validation.idRequired'
        : isValidCosmosDbResourceId(id)
          ? undefined
          : 'validation.idInvalid';
    return { databaseId, isValid: !databaseId };
};

/** The create input; Data Explorer submits the id as typed (not trimmed) unless `trimId` is set. */
export const buildCreateDatabaseInput = (
    state: DatabaseFormState,
    options: DatabaseFormOptions = {},
): CreateDatabaseInput => ({
    databaseId: getDatabaseId(state, options),
});
