/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Link, mergeClasses, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { IndexingField } from '../../../shared/ui/fields/IndexingField.js';
import { NameField } from '../../../shared/ui/fields/NameField.js';
import { ThroughputSetupRow } from '../../../shared/ui/fields/ThroughputSetupRow.js';
import { CollapsibleSection } from '../../../shared/ui/layout/CollapsibleSection.js';
import { FormSection } from '../../../shared/ui/layout/FormSection.js';
import { SetupCard } from '../../../shared/ui/layout/SetupCard.js';
import { QuickstartTour } from '../../../shared/ui/quickstart/QuickstartTour.js';
import { FormFrame } from '../../../shared/ui/shared/FormFrame.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSetupFormStyles } from '../../../shared/ui/styles/setupFormStyles.js';
import {
    combineStyles,
    useResourceCreatorStyles,
    useSlotClassNames,
} from '../../../shared/ui/styles/StylesProvider.js';
import {
    type CreateTablesTableFormFieldStyles,
    type CreateTablesTableFormStyles,
} from '../../../shared/ui/styles/types.js';
import {
    FreeTierLimits,
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    getUpsellMessage,
    Links,
    ManualThroughput,
    QuickstartDefaults,
    TABLES_DATABASE_ID,
    TABLES_MAX_THROUGHPUT,
    type StringKey,
    type TableFormAction,
} from '../../core/index.js';
import { getTableSubmitErrorMessage, type CreateTablesTableController } from '../../hooks/useCreateTablesTable.js';
import { getTableQuickstartTourLabels, getTableQuickstartTourSteps } from '../quickstart/tableQuickstartTour.js';

export interface CreateTablesTableFormProps {
    controller: CreateTablesTableController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the table name once the form is ready. */
    autoFocus?: boolean;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: CreateTablesTableFormStyles;
}

const COST_ACK_ERRORS: ReadonlyArray<StringKey | undefined> = [
    'addCollection.acknowledgeSpendErrorMonthly',
    'addCollection.acknowledgeSpendErrorDaily',
];

/**
 * "New Table" form for Azure Cosmos DB for Table in the "Recommended setup" design: the table name, a setup card with
 * the Throughput summary row (shared `TablesDB` or dedicated throughput in its editor, capped at 10,000 RU/s), the
 * free-tier indexing choice behind "Additional table settings", and a Cancel / Review + create footer. Same hook,
 * validation and request as `LegacyCreateTablesTableForm`, which keeps Data Explorer's panel layout.
 */
export const CreateTablesTableForm: React.FunctionComponent<CreateTablesTableFormProps> = ({
    controller,
    onCancel,
    autoFocus,
    styles,
}: CreateTablesTableFormProps) => {
    const formStyles = useFormStyles();
    const setupStyles = useSetupFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'createTablesTableForm',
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
    const fieldStyles = <Key extends keyof CreateTablesTableFormFieldStyles>(
        key: Key,
    ): CreateTablesTableFormFieldStyles[Key] =>
        combineStyles(context.createTablesTableForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: TableFormAction): void => controller.dispatch(action);
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext && !!errors;
    const formRef = React.useRef<HTMLDivElement>(null);
    const [throughputEditing, setThroughputEditing] = React.useState(false);
    const [additionalOpen, setAdditionalOpen] = React.useState(false);
    const [focusTarget, setFocusTarget] = React.useState<string>();
    const [quickstartTourDismissed, setQuickstartTourDismissed] = React.useState(false);

    React.useEffect(() => {
        if (autoFocus && isReady) {
            document.getElementById('collectionId')?.focus();
        }
    }, [autoFocus, isReady]);

    React.useEffect(() => {
        if (focusTarget) {
            formRef.current?.querySelector<HTMLElement>(focusTarget)?.focus();
            setFocusTarget(undefined);
        }
    }, [focusTarget]);

    // Errors with an inline home (name, throughput, cost acknowledgement) are shown next to their field.
    const bannerError =
        controller.status === 'error' ? controller.loadError?.message : getTableSubmitErrorMessage(controller);
    const costAckError = errors?.form && COST_ACK_ERRORS.includes(errors.form) ? errors.form : undefined;

    const submit = (): void => {
        if (!isReady) {
            return;
        }
        const throughputError = !!errors.throughput && !view.throughputCap.exceeded;
        if (throughputError || costAckError) {
            setThroughputEditing(true);
        }
        setFocusTarget(
            (errors.tableId ? '#collectionId' : undefined) ??
                (throughputError ? '#autoscaleRUValueField, #manualRUValueField' : undefined) ??
                (costAckError ? '#throughputCostAcknowledgement' : undefined),
        );
        void controller.submit();
    };

    const renderBody = (): React.ReactNode => {
        if (!isReady) {
            return undefined;
        }
        const tableName = t('createTablesTable.tableName');
        const showThroughputRow = !view.isServerless && (view.showThroughput || view.showDedicatedThroughputOption);
        const showAdditional = view.showIndexingOptions;
        const rangeError =
            errors.throughput && !view.unshardedCapExceeded && !view.throughputCap.exceeded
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
                <FormSection testId="resource-details" divider={showThroughputRow || showAdditional}>
                    <NameField
                        id="collectionId"
                        label={tableName}
                        info={t('createTablesTable.tableNameTooltip')}
                        required
                        placeholder={t('createTablesTable.tableNamePlaceholder')}
                        value={state.tableId}
                        error={
                            controller.submitAttempted && errors.tableId
                                ? { title: t(errors.tableId, { label: tableName }) }
                                : undefined
                        }
                        onChange={(value) => dispatch({ type: 'setTableId', value })}
                        styles={fieldStyles('tableName')}
                    />
                </FormSection>

                {showThroughputRow && (
                    <FormSection
                        testId="recommended-setup"
                        title={t('setup.recommendedSetup')}
                        divider={showAdditional}
                    >
                        <SetupCard>
                            <ThroughputSetupRow
                                t={t}
                                mode={state.throughputMode}
                                value={state.throughputValue}
                                costEstimate={view.costEstimate}
                                editing={throughputEditing}
                                onEditingChange={setThroughputEditing}
                                rangeError={rangeError}
                                // Data Explorer shows the 10,000 RU/s table limit and the cap breach as soon as they are typed.
                                blockingError={
                                    view.unshardedCapExceeded
                                        ? t('addCollection.unshardedMaxRuError')
                                        : getThroughputCapErrorText(t, view.throughputCap)
                                }
                                showErrors={controller.submitAttempted}
                                requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                                isCostAcknowledged={state.isCostAcknowledged}
                                costAcknowledgementText={
                                    view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)
                                }
                                costAcknowledgementError={
                                    controller.submitAttempted && costAckError ? t(costAckError) : undefined
                                }
                                freeTierHint={freeTierHint}
                                shared={
                                    view.showDedicatedThroughputOption
                                        ? {
                                              databaseId: TABLES_DATABASE_ID,
                                              dedicated: state.enableDedicatedThroughput,
                                              onDedicatedChange: (value) =>
                                                  dispatch({ type: 'setEnableDedicatedThroughput', value }),
                                          }
                                        : undefined
                                }
                                maxRu={TABLES_MAX_THROUGHPUT}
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
                        </SetupCard>
                    </FormSection>
                )}

                {showAdditional && (
                    <CollapsibleSection
                        id="additionalTableSettings"
                        title={t('createTablesTable.additionalSettings')}
                        aside={t('setup.optional')}
                        divider
                        open={additionalOpen}
                        onOpenChange={setAdditionalOpen}
                    >
                        <IndexingField
                            t={t}
                            enabled={state.enableIndexing}
                            onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                            styles={fieldStyles('indexing')}
                        />
                    </CollapsibleSection>
                )}
            </>
        );
    };

    return (
        <div ref={formRef} className={formStyles.form}>
            <FormFrame
                testId="create-tables-table-form"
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
                {!bannerError && isReady && view.isFreeTier && (
                    <MessageBar data-testid="form-info" intent="info" layout="multiline" className={classes.messageBar}>
                        <MessageBarBody>
                            {getUpsellMessage(t, {
                                serverId: formContext.portalEnv,
                                isFreeTier: true,
                                isFirstResourceCreated: !!controller.isFirstResourceCreated,
                                isCollection: true,
                            })}{' '}
                            <Link
                                data-testid="create-tables-table-form-link"
                                href={Links.freeTierInformation}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                {t('common.learnMore')}
                            </Link>
                        </MessageBarBody>
                    </MessageBar>
                )}
                {renderBody()}
            </FormFrame>
            {isReady && formContext.isQuickstart && !quickstartTourDismissed && (
                <QuickstartTour
                    labels={getTableQuickstartTourLabels(t)}
                    rootRef={formRef}
                    steps={getTableQuickstartTourSteps(t, {
                        tableId: state.tableId || QuickstartDefaults.tableId,
                        maxThroughput: state.throughputValue,
                        submitLabel: t('setup.reviewAndCreate'),
                        showThroughput:
                            !view.isServerless && (view.showThroughput || view.showDedicatedThroughputOption),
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
