/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Forms
export { CreateCollectionForm } from './forms/CreateCollectionForm.js';
export { DEFAULT_VSCODE_ADVISOR_HREF } from '../../shared/ui/layout/HelpFooter.js';
export type { CreateCollectionFormProps } from './forms/CreateCollectionForm.js';
export {
    CreateMongoDatabaseForm,
    DeleteCollectionForm,
    DeleteMongoDatabaseForm,
} from './forms/DatabaseAndDeleteForms.js';
export type {
    CreateMongoDatabaseFormProps,
    DeleteCollectionFormProps,
    DeleteMongoDatabaseFormProps,
    SharedDatabaseThroughputOptions,
} from './forms/DatabaseAndDeleteForms.js';

// Form chrome, for hosts composing their own forms from the fields
export { FormFrame } from '../../shared/ui/shared/FormFrame.js';
export type { FormFrameProps } from '../../shared/ui/shared/FormFrame.js';

// New Collection fields ("Recommended setup" design)
export { CheckboxField } from '../../shared/ui/fields/CheckboxField.js';
export type { CheckboxFieldProps } from '../../shared/ui/fields/CheckboxField.js';
export { DatabaseField } from '../../shared/ui/fields/DatabaseField.js';
export type { DatabaseFieldProps, DatabaseFieldStringKey } from '../../shared/ui/fields/DatabaseField.js';
export { NameField } from '../../shared/ui/fields/NameField.js';
export type { NameFieldProps } from '../../shared/ui/fields/NameField.js';
export { ShardKeySetupRow } from './fields/ShardKeySetupRow.js';
export type { ShardKeySetupRowProps } from './fields/ShardKeySetupRow.js';
export { ThroughputSetupRow } from '../../shared/ui/fields/ThroughputSetupRow.js';
export type {
    SharedThroughputOptions,
    ThroughputSetupRowProps,
    ThroughputSetupRowStringKey,
} from '../../shared/ui/fields/ThroughputSetupRow.js';

// Shared with /nosql; the collection wording comes from the controller's translator.
export { IndexingField as FreeTierIndexingField } from '../../shared/ui/fields/IndexingField.js';
export type {
    IndexingFieldProps as FreeTierIndexingFieldProps,
    IndexingFieldStringKey as FreeTierIndexingFieldStringKey,
} from '../../shared/ui/fields/IndexingField.js';

// Delete Database / Delete Collection fields
export { DeleteFeedbackField } from '../../shared/ui/fields/DeleteFeedbackField.js';
export type { DeleteFeedbackFieldProps } from '../../shared/ui/fields/DeleteFeedbackField.js';
export { ResourcePickerField } from '../../shared/ui/fields/ResourcePickerField.js';
export type { ResourcePickerFieldProps } from '../../shared/ui/fields/ResourcePickerField.js';

// Stylesheet contract (one provider and React context for every entry)
export { ResourceCreatorStylesProvider, useResourceCreatorStyles } from '../../shared/ui/styles/StylesProvider.js';
export type { ResourceCreatorStylesProviderProps } from '../../shared/ui/styles/StylesProvider.js';
// Type-only module; `export type *` is avoided because Data Explorer type-checks the declarations with TypeScript 4.9.
export * from '../../shared/ui/styles/types.js';
