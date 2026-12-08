/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { mergeClasses, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { DatabaseField } from '../../../shared/ui/fields/DatabaseField.js';
import { ThroughputSetupRow } from '../../../shared/ui/fields/ThroughputSetupRow.js';
import { FormSection } from '../../../shared/ui/layout/FormSection.js';
import { SetupCard } from '../../../shared/ui/layout/SetupCard.js';
import { type FieldError } from '../../../shared/ui/layout/ValidationCallout.js';
import { QuickstartTour } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { FormFrame } from '../../../shared/ui/shared/FormFrame.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSetupFormStyles } from '../../../shared/ui/styles/setupFormStyles.js';
import {
    combineStyles,
    useResourceCreatorStyles,
    useSlotClassNames,
} from '../../../shared/ui/styles/StylesProvider.js';
import { type CreateTableFormFieldStyles, type CreateTableFormStyles } from '../../../shared/ui/styles/types.js';
import {
    FreeTierLimits,
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    ManualThroughput,
    QuickstartDefaults,
    type StringKey,
    type TableFormAction,
} from '../../core/index.js';
import { getTableSubmitErrorMessage, type CreateTableController } from '../../hooks/useCreateTable.js';
import { TableSchemaSetupRow } from '../fields/TableSchemaSetupRow.js';
import { getTableQuickstartTourLabels, getTableQuickstartTourSteps } from '../quickstart/tableQuickstartTour.js';

export interface CreateTableFormProps {
    controller: CreateTableController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the keyspace name once the form is ready (Data Explorer's panel does). */
    autoFocus?: boolean;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: CreateTableFormStyles;
}

const COST_ACK_ERRORS: ReadonlyArray<StringKey | undefined> = [
    'addCollection.acknowledgeSpendErrorMonthly',
    'addCollection.acknowledgeSpendErrorDaily',
];

/**
 * "Add Table" form for Azure Cosmos DB for Apache Cassandra in the "Recommended setup" design: the keyspace name (with
 * the non-blocking CQL-name warning), a setup card with the Throughput summary row and the Schema row (Data Explorer's
 * `CREATE TABLE {keyspace}.` + table id control and the column definitions, unchanged), and a Cancel / Review + create
 * footer. Same hook, validation and request as `LegacyCreateTableForm`, which keeps Data Explorer's panel layout.
 */
export const CreateTableForm: React.FunctionComponent<CreateTableFormProps> = ({
    controller,
    onCancel,
    autoFocus,
    styles,
}: CreateTableFormProps) => {
    const formStyles = useFormStyles();
    const setupStyles = useSetupFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'createTableForm',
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
    const fieldStyles = <Key extends keyof CreateTableFormFieldStyles>(key: Key): CreateTableFormFieldStyles[Key] =>
        combineStyles(context.createTableForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: TableFormAction): void => controller.dispatch(action);
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext && !!errors;
    const formRef = React.useRef<HTMLDivElement>(null);
    const [throughputEditing, setThroughputEditing] = React.useState(false);
    const [focusTarget, setFocusTarget] = React.useState<string>();
    const [quickstartTourDismissed, setQuickstartTourDismissed] = React.useState(false);

    React.useEffect(() => {
        if (focusTarget) {
            formRef.current?.querySelector<HTMLElement>(focusTarget)?.focus();
            setFocusTarget(undefined);
        }
    }, [focusTarget]);

    // Errors with an inline home (keyspace, table id, schema, throughput, cost acknowledgement) are shown next to their
    // field; the banner keeps load and submit failures.
    const bannerError =
        controller.status === 'error' ? controller.loadError?.message : getTableSubmitErrorMessage(controller);
    const formError = errors?.form;
    const costAckError = formError && COST_ACK_ERRORS.includes(formError) ? formError : undefined;

    const submit = (): void => {
        if (isReady) {
            const throughputError = !!errors.throughput && !view.throughputCap.exceeded;
            if (throughputError || costAckError) {
                setThroughputEditing(true);
            }
            const keyspaceTarget = state.keyspaceMode === 'new' ? '#newDatabaseId' : '#existingDatabaseId';
            setFocusTarget(
                (errors.newKeyspaceId || formError === 'validation.selectExistingKeyspace'
                    ? keyspaceTarget
                    : undefined) ??
                    (errors.tableId ? '#cassandra-table-id' : undefined) ??
                    (formError === 'addTable.schemaInvalid' ? '#editor-area' : undefined) ??
                    (throughputError ? '#autoscaleRUValueField, #manualRUValueField' : undefined) ??
                    (costAckError ? '#throughputCostAcknowledgement' : undefined),
            );
        }
        void controller.submit();
    };

    const renderBody = (): React.ReactNode => {
        if (!isReady) {
            return undefined;
        }
        const shown = controller.submitAttempted;
        const idError = (key: StringKey | undefined, label: string): FieldError | undefined =>
            shown && key ? { title: t(key, { label }) } : undefined;
        const keyspaceError =
            idError(errors.newKeyspaceId, t('setup.databaseName')) ??
            (shown && formError === 'validation.selectExistingKeyspace' ? { title: t(formError) } : undefined);
        const keyspaceWarning =
            state.keyspaceMode === 'new' && errors.keyspaceIdWarning
                ? { title: t(errors.keyspaceIdWarning) }
                : undefined;
        const showThroughputRow = !view.isServerless && (view.showThroughput || view.showDedicatedThroughputOption);
        const rangeError =
            errors.throughput && !view.throughputCap.exceeded
                ? t(errors.throughput, { min: ManualThroughput.min })
                : undefined;
        const freeTierHint =
            state.throughputMode === 'manual' &&
            view.isFreeTier &&
            !controller.isFirstResourceCreated &&
            state.throughputValue > FreeTierLimits.RU
                ? t('throughput.freeTierExceeded', { freeTierRu: FreeTierLimits.RU })
                : undefined;

        return (
            <>
                <FormSection testId="resource-details">
                    <DatabaseField
                        t={t}
                        mode={state.keyspaceMode}
                        newDatabaseId={state.newKeyspaceId}
                        selectedDatabaseId={state.selectedKeyspaceId}
                        databases={formContext.keyspaces}
                        error={keyspaceError}
                        warning={keyspaceWarning}
                        autoFocus={autoFocus}
                        onModeChange={(mode) => dispatch({ type: 'setKeyspaceMode', mode })}
                        onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewKeyspaceId', value })}
                        onSelectDatabase={(keyspaceId) => dispatch({ type: 'selectKeyspace', keyspaceId })}
                        styles={fieldStyles('keyspace')}
                    />
                </FormSection>

                <FormSection testId="recommended-setup" title={t('setup.recommendedSetup')} divider={false}>
                    <SetupCard>
                        {showThroughputRow && (
                            <ThroughputSetupRow
                                t={t}
                                mode={state.throughputMode}
                                value={state.throughputValue}
                                costEstimate={view.costEstimate}
                                editing={throughputEditing}
                                onEditingChange={setThroughputEditing}
                                rangeError={rangeError}
                                blockingError={getThroughputCapErrorText(t, view.throughputCap)}
                                showErrors={shown}
                                requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                                isCostAcknowledged={state.isCostAcknowledged}
                                costAcknowledgementText={
                                    view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)
                                }
                                costAcknowledgementError={shown && costAckError ? t(costAckError) : undefined}
                                freeTierHint={freeTierHint}
                                shared={
                                    view.showDedicatedThroughputOption
                                        ? {
                                              databaseId: state.selectedKeyspaceId,
                                              dedicated: state.enableDedicatedThroughput,
                                              onDedicatedChange: (value) =>
                                                  dispatch({ type: 'setEnableDedicatedThroughput', value }),
                                          }
                                        : undefined
                                }
                                onModeChange={(mode) =>
                                    dispatch({
                                        type: 'setThroughputMode',
                                        mode,
                                        defaultAutoscaleThroughput: view.defaultAutoscaleThroughput,
                                    })
                                }
                                onValueChange={(value) => dispatch({ type: 'setThroughputValue', value })}
                                onCostAcknowledgedChange={(value) => dispatch({ type: 'setCostAcknowledged', value })}
                                styles={fieldStyles('throughput')}
                            />
                        )}
                        <TableSchemaSetupRow
                            t={t}
                            keyspaceId={state.keyspaceMode === 'new' ? state.newKeyspaceId : state.selectedKeyspaceId}
                            tableId={state.tableId}
                            tableIdError={
                                shown && errors.tableId
                                    ? t(errors.tableId, { label: t('addTable.tableIdLabel') })
                                    : undefined
                            }
                            tableIdWarning={errors.tableIdWarning && t(errors.tableIdWarning)}
                            onTableIdChange={(value) => dispatch({ type: 'setTableId', value })}
                            schemaText={state.schemaText}
                            schemaErrors={errors.schema}
                            onSchemaTextChange={(value) => dispatch({ type: 'setSchemaText', value })}
                            error={shown && formError === 'addTable.schemaInvalid' ? t(formError) : undefined}
                            styles={fieldStyles('schemaRow')}
                            tableIdStyles={fieldStyles('tableId')}
                            schemaStyles={fieldStyles('schema')}
                        />
                    </SetupCard>
                </FormSection>
            </>
        );
    };

    return (
        <div ref={formRef} className={formStyles.form}>
            <FormFrame
                testId="create-table-form"
                styles={classes}
                t={t}
                noValidate
                submitLabel={t('setup.reviewAndCreate')}
                executingLabel={t('setup.creating')}
                footerLayout="end"
                submitDisabled={!isReady || controller.isExecuting || !!view?.throughputCap.exceeded}
                isExecuting={controller.isExecuting}
                onSubmit={submit}
                onCancel={onCancel}
            >
                {bannerError && (
                    <MessageBar
                        data-testid="form-error"
                        intent="error"
                        layout="multiline"
                        className={classes.messageBar}
                    >
                        <MessageBarBody>{bannerError}</MessageBarBody>
                    </MessageBar>
                )}
                {controller.status === 'loading' && (
                    <Spinner
                        data-testid="form-loading"
                        className={classes.spinner}
                        size="small"
                        label={t('panel.loading')}
                    />
                )}
                {renderBody()}
            </FormFrame>
            {isReady && formContext.isQuickstart && !quickstartTourDismissed && (
                <QuickstartTour
                    labels={getTableQuickstartTourLabels(t)}
                    rootRef={formRef}
                    steps={getTableQuickstartTourSteps(t, {
                        keyspaceId:
                            (state.keyspaceMode === 'new' ? state.newKeyspaceId : state.selectedKeyspaceId) ||
                            QuickstartDefaults.keyspaceId,
                        tableId: state.tableId || QuickstartDefaults.tableId,
                        submitLabel: t('setup.reviewAndCreate'),
                    })}
                    onDismiss={(focus) => {
                        setQuickstartTourDismissed(true);
                        setFocusTarget(focus);
                    }}
                />
            )}
        </div>
    );
};
