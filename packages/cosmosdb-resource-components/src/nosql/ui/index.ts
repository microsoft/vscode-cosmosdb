/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Forms
export { CreateContainerForm, DEFAULT_VSCODE_ADVISOR_HREF } from './forms/CreateContainerForm.js';
export type {
    CreateContainerFormProps,
    PartitionKeyAssist,
    ThroughputDisplayOptions,
} from './forms/CreateContainerForm.js';
export { CreateDatabaseForm } from './forms/CreateDatabaseForm.js';
export type {
    BaseCreateDatabaseFormProps,
    CreateDatabaseFormProps,
    SharedDatabaseThroughputOptions,
} from './forms/CreateDatabaseForm.js';
export { DeleteContainerForm, DeleteDatabaseForm } from './forms/DeleteForm.js';
export type { DeleteContainerFormProps, DeleteDatabaseFormProps } from './forms/DeleteForm.js';

// Form chrome and layout, for hosts composing their own forms from the fields
export { FormFrame } from '../../shared/ui/shared/FormFrame.js';
export type { FormFrameProps } from '../../shared/ui/shared/FormFrame.js';
export { AssistButton } from '../../shared/ui/layout/AssistButton.js';
export type { AssistButtonProps, AssistMenuItem } from '../../shared/ui/layout/AssistButton.js';
export { CollapsibleSection } from '../../shared/ui/layout/CollapsibleSection.js';
export type { CollapsibleSectionProps } from '../../shared/ui/layout/CollapsibleSection.js';
export { FormSection } from '../../shared/ui/layout/FormSection.js';
export type { FormSectionProps } from '../../shared/ui/layout/FormSection.js';
export { HelpFooter } from '../../shared/ui/layout/HelpFooter.js';
export type { HelpFooterProps } from '../../shared/ui/layout/HelpFooter.js';
export { SetupCard, SetupRow } from '../../shared/ui/layout/SetupCard.js';
export type { SetupCardProps, SetupRowAction, SetupRowProps } from '../../shared/ui/layout/SetupCard.js';
export { ValidationCallout } from '../../shared/ui/layout/ValidationCallout.js';
export type {
    FieldError,
    ValidationCalloutProps,
    ValidationSeverity,
} from '../../shared/ui/layout/ValidationCallout.js';

// New Database / New Container fields
export { CheckboxField } from '../../shared/ui/fields/CheckboxField.js';
export type { CheckboxFieldProps } from '../../shared/ui/fields/CheckboxField.js';
export { DatabaseField } from '../../shared/ui/fields/DatabaseField.js';
export type { DatabaseFieldProps, DatabaseFieldStringKey } from '../../shared/ui/fields/DatabaseField.js';
export { FullTextPolicyField } from './fields/FullTextPolicyField.js';
export type { FullTextPolicyFieldProps } from './fields/FullTextPolicyField.js';
export { IndexingField } from '../../shared/ui/fields/IndexingField.js';
export type { IndexingFieldProps, IndexingFieldStringKey } from '../../shared/ui/fields/IndexingField.js';
export { LegacySdkField } from './fields/LegacySdkField.js';
export type { LegacySdkFieldProps } from './fields/LegacySdkField.js';
export { NameField } from '../../shared/ui/fields/NameField.js';
export type { NameFieldProps } from '../../shared/ui/fields/NameField.js';
export { PartitionKeyAdvisorPane } from './advisor/PartitionKeyAdvisorPane.js';
export type {
    PartitionKeyAdvisorEvent,
    PartitionKeyAdvisorPaneProps,
    PartitionKeyAdvisorPhase,
} from './advisor/PartitionKeyAdvisorPane.js';
export { PartitionKeySetupRow } from './fields/PartitionKeySetupRow.js';
export type {
    PartitionKeyFeedback,
    PartitionKeySetupRowCopilot,
    PartitionKeySetupRowProps,
} from './fields/PartitionKeySetupRow.js';
export { StopwordSettings } from './fields/StopwordSettings.js';
export type { StopwordSettingsProps } from './fields/StopwordSettings.js';
export { ThroughputSetupRow } from '../../shared/ui/fields/ThroughputSetupRow.js';
export type {
    SharedThroughputOptions,
    ThroughputSetupRowProps,
    ThroughputSetupRowStringKey,
} from '../../shared/ui/fields/ThroughputSetupRow.js';
export { UniqueKeysField } from './fields/UniqueKeysField.js';
export type { UniqueKeysFieldProps } from './fields/UniqueKeysField.js';
export { VectorPolicyField } from './fields/VectorPolicyField.js';
export type { VectorPolicyFieldProps } from './fields/VectorPolicyField.js';

// Delete Database / Delete Container fields
export { DeleteFeedbackField } from '../../shared/ui/fields/DeleteFeedbackField.js';
export type { DeleteFeedbackFieldProps } from '../../shared/ui/fields/DeleteFeedbackField.js';
export { ResourcePickerField } from '../../shared/ui/fields/ResourcePickerField.js';
export type { ResourcePickerFieldProps } from '../../shared/ui/fields/ResourcePickerField.js';

// Stylesheet contract
export { ResourceCreatorStylesProvider, useResourceCreatorStyles } from '../../shared/ui/styles/StylesProvider.js';
export type { ResourceCreatorStylesProviderProps } from '../../shared/ui/styles/StylesProvider.js';
// Type-only module; `export type *` is avoided because Data Explorer type-checks the declarations with TypeScript 4.9.
export * from '../../shared/ui/styles/types.js';
