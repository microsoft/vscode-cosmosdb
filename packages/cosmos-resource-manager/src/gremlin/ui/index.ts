/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Forms
export { CreateGraphForm } from './forms/CreateGraphForm.js';
export { DEFAULT_VSCODE_ADVISOR_HREF } from '../../shared/ui/layout/HelpFooter.js';
export type { CreateGraphFormProps } from './forms/CreateGraphForm.js';
export {
    CreateGremlinDatabaseForm,
    DeleteGraphForm,
    DeleteGremlinDatabaseForm,
} from './forms/DatabaseAndDeleteForms.js';
export type {
    CreateGremlinDatabaseFormProps,
    DeleteGraphFormProps,
    DeleteGremlinDatabaseFormProps,
    SharedDatabaseThroughputOptions,
} from './forms/DatabaseAndDeleteForms.js';

// Form chrome, for hosts composing their own forms from the fields
export { FormFrame } from '../../shared/ui/shared/FormFrame.js';
export type { FormFrameProps } from '../../shared/ui/shared/FormFrame.js';

// Legacy forms (strict Data Explorer parity)
export { LegacyCreateGraphForm } from './legacy/CreateGraphForm.js';
export type { LegacyCreateGraphFormProps } from './legacy/CreateGraphForm.js';
export {
    LegacyCreateGremlinDatabaseForm,
    LegacyDeleteGraphForm,
    LegacyDeleteGremlinDatabaseForm,
} from './legacy/DatabaseAndDeleteForms.js';
export type {
    LegacyCreateGremlinDatabaseFormProps,
    LegacyDeleteGraphFormProps,
    LegacyDeleteGremlinDatabaseFormProps,
} from './legacy/DatabaseAndDeleteForms.js';

// New Graph fields ("Recommended setup" design)
export { DatabaseField } from '../../shared/ui/fields/DatabaseField.js';
export type { DatabaseFieldProps, DatabaseFieldStringKey } from '../../shared/ui/fields/DatabaseField.js';
export { GraphPartitionKeySetupRow } from './fields/GraphPartitionKeySetupRow.js';
export type { GraphPartitionKeySetupRowProps } from './fields/GraphPartitionKeySetupRow.js';
export { NameField } from '../../shared/ui/fields/NameField.js';
export type { NameFieldProps } from '../../shared/ui/fields/NameField.js';
export { ThroughputSetupRow } from '../../shared/ui/fields/ThroughputSetupRow.js';
export type {
    SharedThroughputOptions,
    ThroughputSetupRowProps,
    ThroughputSetupRowStringKey,
} from '../../shared/ui/fields/ThroughputSetupRow.js';

// Classic (Data Explorer parity) New Graph fields; the old names are deprecated aliases
export { LegacyGraphPartitionKeyField, GraphPartitionKeyField } from './legacy/GraphPartitionKeyField.js';
export type {
    LegacyGraphPartitionKeyFieldProps,
    GraphPartitionKeyFieldProps,
} from './legacy/GraphPartitionKeyField.js';
// Shared with /nosql and /mongo; the graph wording comes from the controller's translator.
export {
    LegacyContainerIdField as LegacyGraphIdField,
    ContainerIdField as GraphIdField,
} from '../../shared/ui/legacy/ContainerIdField.js';
export type {
    LegacyContainerIdFieldProps as LegacyGraphIdFieldProps,
    ContainerIdFieldProps as GraphIdFieldProps,
    LegacyContainerIdFieldStringKey as LegacyGraphIdFieldStringKey,
    ContainerIdFieldStringKey as GraphIdFieldStringKey,
} from '../../shared/ui/legacy/ContainerIdField.js';
export { IndexingField as FreeTierIndexingField } from '../../shared/ui/fields/IndexingField.js';
export type {
    IndexingFieldProps as FreeTierIndexingFieldProps,
    IndexingFieldStringKey as FreeTierIndexingFieldStringKey,
} from '../../shared/ui/fields/IndexingField.js';
export { LegacyDatabaseIdField, DatabaseIdField } from '../../shared/ui/legacy/DatabaseIdField.js';
export type { LegacyDatabaseIdFieldProps, DatabaseIdFieldProps } from '../../shared/ui/legacy/DatabaseIdField.js';
export { LegacyDatabaseSelectField, DatabaseSelectField } from '../../shared/ui/legacy/DatabaseSelectField.js';
export type {
    LegacyDatabaseSelectFieldProps,
    DatabaseSelectFieldProps,
} from '../../shared/ui/legacy/DatabaseSelectField.js';
export {
    LegacyDedicatedThroughputField,
    DedicatedThroughputField,
} from '../../shared/ui/legacy/DedicatedThroughputField.js';
export type {
    LegacyDedicatedThroughputFieldProps,
    DedicatedThroughputFieldProps,
} from '../../shared/ui/legacy/DedicatedThroughputField.js';
export { LegacyThroughputField, ThroughputField } from '../../shared/ui/legacy/ThroughputField.js';
export type { LegacyThroughputFieldProps, ThroughputFieldProps } from '../../shared/ui/legacy/ThroughputField.js';

// Delete Database / Delete Graph fields
export { LegacyConfirmIdField, ConfirmIdField } from '../../shared/ui/legacy/ConfirmIdField.js';
export type { LegacyConfirmIdFieldProps, ConfirmIdFieldProps } from '../../shared/ui/legacy/ConfirmIdField.js';
export { LegacyCopyableIdField, CopyableIdField } from '../../shared/ui/legacy/CopyableIdField.js';
export type { LegacyCopyableIdFieldProps, CopyableIdFieldProps } from '../../shared/ui/legacy/CopyableIdField.js';
export { DeleteFeedbackField } from '../../shared/ui/fields/DeleteFeedbackField.js';
export type { DeleteFeedbackFieldProps } from '../../shared/ui/fields/DeleteFeedbackField.js';
export { ResourcePickerField } from '../../shared/ui/fields/ResourcePickerField.js';
export type { ResourcePickerFieldProps } from '../../shared/ui/fields/ResourcePickerField.js';

// Stylesheet contract (one provider and React context for every entry)
export { ResourceCreatorStylesProvider, useResourceCreatorStyles } from '../../shared/ui/styles/StylesProvider.js';
export type { ResourceCreatorStylesProviderProps } from '../../shared/ui/styles/StylesProvider.js';
// Type-only module; `export type *` is avoided because Data Explorer type-checks the declarations with TypeScript 4.9.
export * from '../../shared/ui/styles/types.js';
