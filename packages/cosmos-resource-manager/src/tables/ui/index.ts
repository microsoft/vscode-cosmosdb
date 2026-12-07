/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Forms
export { CreateTablesTableForm } from './forms/CreateTablesTableForm.js';
export type { CreateTablesTableFormProps } from './forms/CreateTablesTableForm.js';
export { DeleteTablesTableForm } from './forms/DeleteTablesTableForm.js';
export type { DeleteTablesTableFormProps } from './forms/DeleteTablesTableForm.js';

// Form chrome, for hosts composing their own forms from the fields
export { FormFrame } from '../../shared/ui/shared/FormFrame.js';
export type { FormFrameProps } from '../../shared/ui/shared/FormFrame.js';

// Legacy forms (strict Data Explorer parity)
export { LegacyCreateTablesTableForm } from './legacy/CreateTablesTableForm.js';
export type { LegacyCreateTablesTableFormProps } from './legacy/CreateTablesTableForm.js';
export { LegacyDeleteTablesTableForm } from './legacy/DeleteTablesTableForm.js';
export type { LegacyDeleteTablesTableFormProps } from './legacy/DeleteTablesTableForm.js';

// New Table fields (shared; the table wording comes from the controller's translator)
export { NameField } from '../../shared/ui/fields/NameField.js';
export type { NameFieldProps } from '../../shared/ui/fields/NameField.js';
export { ThroughputSetupRow } from '../../shared/ui/fields/ThroughputSetupRow.js';
export type {
    SharedThroughputOptions,
    ThroughputSetupRowProps,
    ThroughputSetupRowStringKey,
} from '../../shared/ui/fields/ThroughputSetupRow.js';
export {
    LegacyContainerIdField as LegacyTableIdField,
    ContainerIdField as TableIdField,
} from '../../shared/ui/legacy/ContainerIdField.js';
export type {
    LegacyContainerIdFieldProps as LegacyTableIdFieldProps,
    ContainerIdFieldProps as TableIdFieldProps,
    LegacyContainerIdFieldStringKey as LegacyTableIdFieldStringKey,
    ContainerIdFieldStringKey as TableIdFieldStringKey,
} from '../../shared/ui/legacy/ContainerIdField.js';
export { IndexingField as FreeTierIndexingField } from '../../shared/ui/fields/IndexingField.js';
export type {
    IndexingFieldProps as FreeTierIndexingFieldProps,
    IndexingFieldStringKey as FreeTierIndexingFieldStringKey,
} from '../../shared/ui/fields/IndexingField.js';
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

// Delete Table fields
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
