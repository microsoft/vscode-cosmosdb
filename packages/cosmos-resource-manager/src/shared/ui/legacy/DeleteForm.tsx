/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Button, MessageBar, MessageBarActions, MessageBarBody } from '@fluentui/react-components';
import * as React from 'react';
import {
    getDeleteFormErrorMessage,
    type DeleteContainerControllerOf,
    type DeleteDatabaseControllerOf,
} from '../../hooks/useDeleteResource.js';
import { DeleteFeedbackField } from '../fields/DeleteFeedbackField.js';
import { ResourcePickerField } from '../fields/ResourcePickerField.js';
import { type DeleteFormIds } from '../forms/DeleteForm.js';
import { FormFrame } from '../shared/FormFrame.js';
import { getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { combineStyles, useResourceCreatorStyles, useSlotClassNames } from '../styles/StylesProvider.js';
import { type LegacyDeleteFormFieldStyles, type LegacyDeleteFormStyles } from '../styles/types.js';
import { LegacyConfirmIdField } from './ConfirmIdField.js';
import { LegacyCopyableIdField } from './CopyableIdField.js';

export interface LegacyDeleteDatabaseFormProps {
    controller: DeleteDatabaseControllerOf;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyDeleteFormStyles;
}

export interface LegacyDeleteContainerFormProps {
    controller: DeleteContainerControllerOf;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyDeleteFormStyles;
}

export interface LegacyDeleteFormBaseProps {
    controller: DeleteDatabaseControllerOf | DeleteContainerControllerOf;
    onCancel?(): void;
    styles?: LegacyDeleteFormStyles;
    /** Provider entry for this form. */
    component:
        | 'legacyDeleteDatabaseForm'
        | 'legacyDeleteContainerForm'
        | 'legacyDeleteKeyspaceForm'
        | 'legacyDeleteTableForm'
        | 'legacyDeleteMongoDatabaseForm'
        | 'legacyDeleteCollectionForm'
        | 'legacyDeleteGremlinDatabaseForm'
        | 'legacyDeleteGraphForm'
        | 'legacyDeleteTablesTableForm';
    ids: DeleteFormIds;
}

/**
 * Classic (Data Explorer parity) Delete Database / Container (or Keyspace / Table) form; wording comes from the
 * controller's translator.
 */
export const LegacyDeleteFormBase: React.FunctionComponent<LegacyDeleteFormBaseProps> = ({
    controller,
    onCancel,
    styles,
    component,
    ids,
}: LegacyDeleteFormBaseProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        component,
        {
            root: formStyles.form,
            body: formStyles.body,
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: formStyles.footer,
            status: formStyles.status,
        },
        styles,
    );
    const fieldStyles = <Key extends keyof LegacyDeleteFormFieldStyles>(key: Key): LegacyDeleteFormFieldStyles[Key] =>
        combineStyles(context[component]?.fields?.[key], styles?.fields?.[key]);
    const { t, text, confirm, feedback, databasePicker } = controller;
    const containerPicker = controller.kind === 'container' ? controller.containerPicker : undefined;
    const bannerError = getDeleteFormErrorMessage(controller);
    const failedPicker = [databasePicker, containerPicker].find((picker) => picker?.status === 'error');
    const targetId = controller.targetId;
    const noPicker = !databasePicker.visible && !containerPicker?.visible;

    return (
        // Native validation stays on (Data Explorer's `required` confirmation input).
        <FormFrame
            testId={getTestId(component)}
            styles={classes}
            t={t}
            noValidate={false}
            submitDisabled={!controller.canSubmit}
            isExecuting={controller.isExecuting}
            onSubmit={() => void controller.submit()}
            onCancel={onCancel}
        >
            {bannerError ? (
                <MessageBar data-testid="form-error" intent="error" layout="multiline" className={classes.messageBar}>
                    <MessageBarBody>{bannerError}</MessageBarBody>
                    {failedPicker && !controller.unsupported && (
                        <MessageBarActions>
                            <Button data-testid="delete-picker-retry" size="small" onClick={failedPicker.reload}>
                                {t('deletePicker.retry')}
                            </Button>
                        </MessageBarActions>
                    )}
                </MessageBar>
            ) : (
                <MessageBar
                    data-testid="form-warning"
                    intent="warning"
                    layout="multiline"
                    className={classes.messageBar}
                >
                    <MessageBarBody>{text.warning}</MessageBarBody>
                </MessageBar>
            )}

            {databasePicker.visible && (
                <ResourcePickerField
                    id={ids.databasePicker}
                    label={t('deletePicker.databaseLabel')}
                    placeholder={t('deletePicker.databasePlaceholder')}
                    emptyText={t('deletePicker.noDatabases')}
                    loadingText={t('panel.loading')}
                    picker={databasePicker}
                    value={controller.databaseId}
                    disabled={controller.isExecuting || !!controller.unsupported}
                    onSelect={controller.selectDatabase}
                    styles={fieldStyles('databasePicker')}
                />
            )}
            {controller.kind === 'container' && controller.containerPicker.visible && (
                <ResourcePickerField
                    id={ids.containerPicker}
                    label={t('deletePicker.containerLabel')}
                    placeholder={t('deletePicker.containerPlaceholder')}
                    emptyText={t('deletePicker.noContainers')}
                    loadingText={t('panel.loading')}
                    picker={controller.containerPicker}
                    value={controller.containerId}
                    disabled={controller.isExecuting || !!controller.unsupported || !controller.databaseId}
                    onSelect={controller.selectContainer}
                    styles={fieldStyles('containerPicker')}
                />
            )}

            {targetId !== undefined && (
                <>
                    <LegacyCopyableIdField
                        t={t}
                        id={ids.copyable}
                        label={text.copyableIdLabel}
                        value={targetId}
                        styles={fieldStyles('copyableId')}
                    />
                    <LegacyConfirmIdField
                        id={ids.confirm}
                        label={text.confirmPrompt}
                        value={confirm.text}
                        dataTest={ids.confirmDataTest}
                        // Data Explorer focuses the confirmation when the panel opens; with pickers the user starts there.
                        autoFocus={noPicker}
                        onChange={confirm.setText}
                        styles={fieldStyles('confirmId')}
                    />
                    {feedback.visible && (
                        <DeleteFeedbackField
                            id={ids.feedback}
                            title={text.feedbackTitle}
                            reason={text.feedbackReason}
                            value={feedback.text}
                            onChange={feedback.setText}
                            maxLength={feedback.maxLength}
                            characterCount={(count, max) => t('deleteFeedback.characterCount', { count, max })}
                            limitReached={(max) => t('deleteFeedback.limitReached', { max })}
                            styles={fieldStyles('feedback')}
                        />
                    )}
                </>
            )}
        </FormFrame>
    );
};
