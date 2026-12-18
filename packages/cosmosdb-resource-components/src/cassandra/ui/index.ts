/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Forms
export { CreateTableForm } from './forms/CreateTableForm.js';
export type { CreateTableFormProps } from './forms/CreateTableForm.js';
export { CreateKeyspaceForm, DeleteKeyspaceForm, DeleteTableForm } from './forms/KeyspaceAndDeleteForms.js';
export type {
    CreateKeyspaceFormProps,
    DeleteKeyspaceFormProps,
    DeleteTableFormProps,
    SharedDatabaseThroughputOptions,
} from './forms/KeyspaceAndDeleteForms.js';

// Form chrome, for hosts composing their own forms from the fields
export { FormFrame } from '../../shared/ui/shared/FormFrame.js';
export type { FormFrameProps } from '../../shared/ui/shared/FormFrame.js';

// Add Table fields ("Recommended setup" design; the table id and schema fields are Data Explorer's, unchanged)
export { DatabaseField } from '../../shared/ui/fields/DatabaseField.js';
export type { DatabaseFieldProps, DatabaseFieldStringKey } from '../../shared/ui/fields/DatabaseField.js';
export { NameField } from '../../shared/ui/fields/NameField.js';
export type { NameFieldProps } from '../../shared/ui/fields/NameField.js';
export { TableIdField } from './fields/TableIdField.js';
export type { TableIdFieldProps } from './fields/TableIdField.js';
export { TableSchemaField } from './fields/TableSchemaField.js';
export type { TableSchemaFieldProps } from './fields/TableSchemaField.js';
export { TableSchemaSetupRow } from './fields/TableSchemaSetupRow.js';
export type { TableSchemaSetupRowProps } from './fields/TableSchemaSetupRow.js';
export { ThroughputSetupRow } from '../../shared/ui/fields/ThroughputSetupRow.js';
export type {
    SharedThroughputOptions,
    ThroughputSetupRowProps,
    ThroughputSetupRowStringKey,
} from '../../shared/ui/fields/ThroughputSetupRow.js';

// Delete Keyspace / Delete Table fields
export { DeleteFeedbackField } from '../../shared/ui/fields/DeleteFeedbackField.js';
export type { DeleteFeedbackFieldProps } from '../../shared/ui/fields/DeleteFeedbackField.js';
export { ResourcePickerField } from '../../shared/ui/fields/ResourcePickerField.js';
export type { ResourcePickerFieldProps } from '../../shared/ui/fields/ResourcePickerField.js';

// Stylesheet contract (one provider and React context for every entry)
export { ResourceCreatorStylesProvider, useResourceCreatorStyles } from '../../shared/ui/styles/StylesProvider.js';
export type { ResourceCreatorStylesProviderProps } from '../../shared/ui/styles/StylesProvider.js';
// Type-only module; `export type *` is avoided because Data Explorer type-checks the declarations with TypeScript 4.9.
export * from '../../shared/ui/styles/types.js';
