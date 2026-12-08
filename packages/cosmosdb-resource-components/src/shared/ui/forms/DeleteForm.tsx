/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import {
    Button,
    makeStyles,
    mergeClasses,
    MessageBar,
    MessageBarActions,
    MessageBarBody,
    tokens,
} from '@fluentui/react-components';
import { CopyRegular } from '@fluentui/react-icons';
import * as React from 'react';
import { type DeleteContainerControllerOf, type DeleteDatabaseControllerOf } from '../../hooks/useDeleteResource.js';
import { DeleteFeedbackField } from '../fields/DeleteFeedbackField.js';
import { NameField } from '../fields/NameField.js';
import { ResourcePickerField } from '../fields/ResourcePickerField.js';
import { FormSection } from '../layout/FormSection.js';
import { SetupCard, SetupRow } from '../layout/SetupCard.js';
import { ValidationCallout } from '../layout/ValidationCallout.js';
import { FormFrame } from '../shared/FormFrame.js';
import { getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSetupFormStyles } from '../styles/setupFormStyles.js';
import { combineStyles, useResourceCreatorStyles, useSlotClassNames } from '../styles/StylesProvider.js';
import { type DeleteFormFieldStyles, type DeleteFormStyles } from '../styles/types.js';

export interface DeleteDatabaseFormProps {
    controller: DeleteDatabaseControllerOf;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: DeleteFormStyles;
}

export interface DeleteContainerFormProps {
    controller: DeleteContainerControllerOf;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: DeleteFormStyles;
}

export interface DeleteFormBaseProps {
    controller: DeleteDatabaseControllerOf | DeleteContainerControllerOf;
    onCancel?(): void;
    styles?: DeleteFormStyles;
    /** Provider entry for this form. */
    component:
        | 'deleteDatabaseForm'
        | 'deleteContainerForm'
        | 'deleteKeyspaceForm'
        | 'deleteTableForm'
        | 'deleteMongoDatabaseForm'
        | 'deleteCollectionForm'
        | 'deleteGremlinDatabaseForm'
        | 'deleteGraphForm'
        | 'deleteTablesTableForm';
    ids: DeleteFormIds;
}

/** Element ids (and the confirmation's `data-test` hook) Data Explorer's delete panels use, for every API. */
export interface DeleteFormIds {
    databasePicker: string;
    containerPicker: string;
    copyable: string;
    confirm: string;
    feedback: string;
    confirmDataTest?: string;
}

export const DELETE_DATABASE_FORM_IDS: DeleteFormIds = {
    databasePicker: 'deleteDatabasePicker',
    containerPicker: 'deleteContainerPicker',
    copyable: 'copyableDatabaseId',
    confirm: 'confirmDatabaseId',
    confirmDataTest: 'Input:confirmDatabaseId',
    feedback: 'deleteDatabaseFeedbackInput',
};

export const DELETE_CONTAINER_FORM_IDS: DeleteFormIds = {
    databasePicker: 'deleteDatabasePicker',
    containerPicker: 'deleteContainerPicker',
    copyable: 'copyableCollectionId',
    confirm: 'confirmCollectionId',
    feedback: 'deleteCollectionFeedbackInput',
};

const useStyles = makeStyles({
    warning: { marginTop: 0, flexShrink: 0 },
    targetId: { fontFamily: tokens.fontFamilyMonospace, fontWeight: tokens.fontWeightRegular },
    pickers: { rowGap: tokens.spacingVerticalM },
});

/**
 * Delete Database / Container (or Keyspace / Table / Collection / Graph) form in the "Recommended setup" design: a
 * warning callout, pickers for ids the host did not pass, a "Resource to delete" card with the id and a Copy button,
 * the type-to-confirm input (still natively `required`) with the mismatch shown under it, the optional feedback, and a
 * Cancel / Delete footer. Same hook and outcome as the legacy base.
 */
export const DeleteFormBase: React.FunctionComponent<DeleteFormBaseProps> = ({
    controller,
    onCancel,
    styles,
    component,
    ids,
}: DeleteFormBaseProps) => {
    const own = useStyles();
    const formStyles = useFormStyles();
    const setupStyles = useSetupFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        component,
        {
            root: formStyles.form,
            body: mergeClasses(formStyles.body, setupStyles.body),
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: formStyles.footer,
            status: formStyles.status,
        },
        styles,
    );
    const fieldStyles = <Key extends keyof DeleteFormFieldStyles>(key: Key): DeleteFormFieldStyles[Key] =>
        combineStyles(context[component]?.fields?.[key], styles?.fields?.[key]);
    const { t, text, confirm, feedback, databasePicker } = controller;
    const containerPicker = controller.kind === 'container' ? controller.containerPicker : undefined;
    // The confirmation mismatch has an inline home under the input; the banner keeps the rest.
    const bannerError =
        controller.unsupported?.message ??
        databasePicker.loadError?.message ??
        containerPicker?.loadError?.message ??
        controller.submitError?.message;
    const failedPicker = [databasePicker, containerPicker].find((picker) => picker?.status === 'error');
    const targetId = controller.targetId;
    const noPicker = !databasePicker.visible && !containerPicker?.visible;
    const confirmRef = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        if (confirm.error) {
            confirmRef.current?.focus();
        }
    }, [confirm.error]);

    return (
        // Native validation stays on (Data Explorer's `required` confirmation input).
        <FormFrame
            testId={getTestId(component)}
            styles={classes}
            t={t}
            noValidate={false}
            submitLabel={t('setup.delete')}
            executingLabel={t('setup.deleting')}
            footerLayout="end"
            submitDisabled={!controller.canSubmit}
            isExecuting={controller.isExecuting}
            onSubmit={() => void controller.submit()}
            onCancel={onCancel}
        >
            {bannerError && (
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
            )}
            <ValidationCallout
                testId="delete-warning"
                severity="warning"
                title={text.warning}
                styles={{ root: own.warning }}
            />

            {!noPicker && (
                <FormSection testId="delete-pickers" divider={targetId !== undefined} styles={{ root: own.pickers }}>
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
                </FormSection>
            )}

            {targetId !== undefined && (
                <>
                    <FormSection
                        testId="resource-to-delete"
                        title={t('setup.resourceToDelete')}
                        divider={feedback.visible}
                    >
                        <SetupCard>
                            <SetupRow
                                testId="resource-to-delete"
                                label={text.copyableIdLabel.replace(/:\s*$/, '')}
                                summary={
                                    <span
                                        data-testid={getTestId(ids.copyable)}
                                        id={ids.copyable}
                                        className={own.targetId}
                                    >
                                        {targetId}
                                    </span>
                                }
                                actionElement={
                                    <Button
                                        data-testid={getTestId(`${ids.copyable}-copy`)}
                                        appearance="transparent"
                                        size="small"
                                        icon={<CopyRegular />}
                                        onClick={() => void navigator.clipboard?.writeText(targetId)}
                                    >
                                        {t('common.copy')}
                                    </Button>
                                }
                                styles={fieldStyles('target')}
                            />
                        </SetupCard>
                        <NameField
                            id={ids.confirm}
                            label={text.confirmPrompt}
                            required
                            nativeRequired
                            dataTest={ids.confirmDataTest}
                            value={confirm.text}
                            error={confirm.error ? { title: confirm.error } : undefined}
                            // Data Explorer focuses the confirmation when the panel opens; with pickers the user starts there.
                            autoFocus={noPicker}
                            inputRef={confirmRef}
                            onChange={confirm.setText}
                            styles={fieldStyles('confirmId')}
                        />
                    </FormSection>
                    {feedback.visible && (
                        <DeleteFeedbackField
                            id={ids.feedback}
                            title={text.feedbackTitle}
                            reason={text.feedbackReason}
                            aside={t('setup.optional')}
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
