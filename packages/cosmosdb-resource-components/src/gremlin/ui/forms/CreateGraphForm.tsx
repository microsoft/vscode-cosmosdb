/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Link, mergeClasses, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { DatabaseField } from '../../../shared/ui/fields/DatabaseField.js';
import { IndexingField } from '../../../shared/ui/fields/IndexingField.js';
import { NameField } from '../../../shared/ui/fields/NameField.js';
import { ThroughputSetupRow } from '../../../shared/ui/fields/ThroughputSetupRow.js';
import { CollapsibleSection } from '../../../shared/ui/layout/CollapsibleSection.js';
import { FormSection } from '../../../shared/ui/layout/FormSection.js';
import { DEFAULT_VSCODE_ADVISOR_HREF } from '../../../shared/ui/layout/HelpFooter.js';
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
import { type CreateGraphFormFieldStyles, type CreateGraphFormStyles } from '../../../shared/ui/styles/types.js';
import {
    FreeTierLimits,
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    getUpsellMessage,
    Links,
    ManualThroughput,
    QuickstartDefaults,
    type GraphFormAction,
    type StringKey,
} from '../../core/index.js';
import { getGraphSubmitErrorMessage, type CreateGraphController } from '../../hooks/useCreateGraph.js';
import { GraphPartitionKeySetupRow } from '../fields/GraphPartitionKeySetupRow.js';
import { getGraphQuickstartTourLabels, getGraphQuickstartTourSteps } from '../quickstart/graphQuickstartTour.js';

export interface CreateGraphFormProps {
    controller: CreateGraphController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the database name once the form is ready. */
    autoFocus?: boolean;
    /** Overrides of the partition key input's native `pattern` / `title` (G3); see `GraphPartitionKeySetupRow`. */
    partitionKeyPattern?: string;
    partitionKeyTitle?: string;
    /** Target of the partition key row's "Open in VS Code" help footer; `false` hides it. */
    vsCodeAdvisorHref?: string | false;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: CreateGraphFormStyles;
}

const COST_ACK_ERRORS: ReadonlyArray<StringKey | undefined> = [
    'addCollection.acknowledgeSpendErrorMonthly',
    'addCollection.acknowledgeSpendErrorDaily',
];

/**
 * "New Graph" form for Azure Cosmos DB for Apache Gremlin in the "Recommended setup" design: database and graph names,
 * a setup card with the Throughput summary row and the single-path Partition key row (with the VS Code help footer),
 * free-tier indexing behind "Additional graph settings", and a Cancel / Review + create footer. Same hook, native
 * partition key check, validation and request as `LegacyCreateGraphForm`, which keeps Data Explorer's panel layout.
 */
export const CreateGraphForm: React.FunctionComponent<CreateGraphFormProps> = ({
    controller,
    onCancel,
    autoFocus,
    partitionKeyPattern,
    partitionKeyTitle,
    vsCodeAdvisorHref,
    styles,
}: CreateGraphFormProps) => {
    const formStyles = useFormStyles();
    const setupStyles = useSetupFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'createGraphForm',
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
    const fieldStyles = <Key extends keyof CreateGraphFormFieldStyles>(key: Key): CreateGraphFormFieldStyles[Key] =>
        combineStyles(context.createGraphForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: GraphFormAction): void => controller.dispatch(action);
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext && !!errors;
    const formRef = React.useRef<HTMLDivElement>(null);
    const partitionKeyInput = React.useRef<HTMLInputElement>(null);
    const [throughputEditing, setThroughputEditing] = React.useState(false);
    const [additionalOpen, setAdditionalOpen] = React.useState(false);
    const [focusTarget, setFocusTarget] = React.useState<string>();
    const [quickstartTourDismissed, setQuickstartTourDismissed] = React.useState(false);
    const vsCodeHref = vsCodeAdvisorHref === false ? undefined : (vsCodeAdvisorHref ?? DEFAULT_VSCODE_ADVISOR_HREF);

    React.useEffect(() => {
        if (focusTarget) {
            formRef.current?.querySelector<HTMLElement>(focusTarget)?.focus();
            setFocusTarget(undefined);
        }
    }, [focusTarget]);

    // Errors with an inline home (names, throughput, cost acknowledgement, partition key) are shown next to their field.
    const bannerError =
        controller.status === 'error' ? controller.loadError?.message : getGraphSubmitErrorMessage(controller);
    const formError = errors?.form;
    const costAckError = formError && COST_ACK_ERRORS.includes(formError) ? formError : undefined;

    // Data Explorer's form has native validation on; this form keeps it only for the partition key's `pattern` (GR15).
    const submit = (): void => {
        const isNativeValid = partitionKeyInput.current ? partitionKeyInput.current.reportValidity() : true;
        if (isReady && isNativeValid) {
            const throughputError = !!errors.throughput && !view.throughputCap.exceeded;
            if (throughputError || costAckError) {
                setThroughputEditing(true);
            }
            const databaseTarget = state.databaseMode === 'new' ? '#newDatabaseId' : '#existingDatabaseId';
            setFocusTarget(
                (errors.newDatabaseId || formError === 'validation.selectExistingDatabase'
                    ? databaseTarget
                    : undefined) ??
                    (errors.graphId ? '#collectionId' : undefined) ??
                    (throughputError ? '#autoscaleRUValueField, #manualRUValueField' : undefined) ??
                    (costAckError ? '#throughputCostAcknowledgement' : undefined) ??
                    (errors.partitionKey || formError === 'validation.graphPartitionKeyReserved'
                        ? '#addCollection-partitionKeyValue'
                        : undefined),
            );
        }
        void controller.submit({ isNativeValid });
    };

    const renderBody = (): React.ReactNode => {
        if (!isReady) {
            return undefined;
        }
        const shown = controller.submitAttempted;
        const idError = (key: StringKey | undefined, label: string): FieldError | undefined =>
            shown && key ? { title: t(key, { label }) } : undefined;
        const databaseError =
            idError(errors.newDatabaseId, t('setup.databaseName')) ??
            (shown && formError === 'validation.selectExistingDatabase' ? { title: t(formError) } : undefined);
        const partitionKeyError =
            shown && errors.partitionKey
                ? t(errors.partitionKey)
                : shown && formError === 'validation.graphPartitionKeyReserved'
                  ? t(formError)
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
        const graphName = t('createGraph.graphName');

        return (
            <>
                <FormSection testId="resource-details">
                    <DatabaseField
                        t={t}
                        mode={state.databaseMode}
                        newDatabaseId={state.newDatabaseId}
                        selectedDatabaseId={state.selectedDatabaseId}
                        databases={formContext.databases}
                        error={databaseError}
                        autoFocus={autoFocus}
                        onModeChange={(mode) => dispatch({ type: 'setDatabaseMode', mode })}
                        onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewDatabaseId', value })}
                        onSelectDatabase={(databaseId) => dispatch({ type: 'selectDatabase', databaseId })}
                        styles={fieldStyles('database')}
                    />
                    <NameField
                        id="collectionId"
                        label={graphName}
                        info={t('createGraph.graphNameTooltip')}
                        required
                        placeholder={t('createGraph.graphNamePlaceholder')}
                        value={state.graphId}
                        error={idError(errors.graphId, graphName)}
                        onChange={(value) => dispatch({ type: 'setGraphId', value })}
                        styles={fieldStyles('graphName')}
                    />
                </FormSection>

                <FormSection
                    testId="recommended-setup"
                    title={t('setup.recommendedSetup')}
                    divider={view.showIndexingOptions}
                >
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
                                              databaseId: state.selectedDatabaseId,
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
                        <GraphPartitionKeySetupRow
                            t={t}
                            value={state.partitionKey}
                            error={partitionKeyError}
                            onChange={(value) => dispatch({ type: 'setPartitionKey', value })}
                            pattern={partitionKeyPattern}
                            title={partitionKeyTitle}
                            inputRef={partitionKeyInput}
                            vsCodeHref={vsCodeHref}
                            styles={fieldStyles('partitionKey')}
                        />
                    </SetupCard>
                </FormSection>

                {view.showIndexingOptions && (
                    <CollapsibleSection
                        id="additionalGraphSettings"
                        title={t('createGraph.additionalSettings')}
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
                testId="create-graph-form"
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
                                data-testid="create-graph-form-link"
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
                    labels={getGraphQuickstartTourLabels(t)}
                    rootRef={formRef}
                    steps={getGraphQuickstartTourSteps(t, {
                        databaseId:
                            (state.databaseMode === 'new' ? state.newDatabaseId : state.selectedDatabaseId) ||
                            QuickstartDefaults.databaseId,
                        graphId: state.graphId || QuickstartDefaults.graphId,
                        partitionKey: state.partitionKey || QuickstartDefaults.partitionKey,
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
