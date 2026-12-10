/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Link, mergeClasses, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { CheckboxField } from '../../../shared/ui/fields/CheckboxField.js';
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
import {
    type CreateCollectionFormFieldStyles,
    type CreateCollectionFormStyles,
} from '../../../shared/ui/styles/types.js';
import {
    FreeTierLimits,
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    getUpsellMessage,
    Links,
    ManualThroughput,
    QuickstartDefaults,
    type CollectionFormAction,
    type StringKey,
} from '../../core/index.js';
import { getCollectionSubmitErrorMessage, type CreateCollectionController } from '../../hooks/useCreateCollection.js';
import { ShardKeySetupRow } from '../fields/ShardKeySetupRow.js';
import {
    getCollectionQuickstartTourLabels,
    getCollectionQuickstartTourSteps,
} from '../quickstart/collectionQuickstartTour.js';

/** Data Explorer's create-time limit for unsharded collections. */
const UNSHARDED_MAX_RU = 10000;

export interface CreateCollectionFormProps {
    controller: CreateCollectionController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /**
     * Called when "Additional collection settings" is opened (Data Explorer traces
     * `ExpandAddCollectionPaneAdvancedSection` for its Advanced section).
     */
    onAdvancedExpand?(): void;
    /** Focus the database name once the form is ready. */
    autoFocus?: boolean;
    /** Target of the shard key row's "Open in VS Code" help footer; `false` hides it. */
    vsCodeAdvisorHref?: string | false;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: CreateCollectionFormStyles;
}

const COST_ACK_ERRORS: ReadonlyArray<StringKey | undefined> = [
    'addCollection.acknowledgeSpendErrorMonthly',
    'addCollection.acknowledgeSpendErrorDaily',
];

/**
 * "New Collection" form for Azure Cosmos DB for MongoDB in the "Recommended setup" design: database and collection
 * names, a setup card with the Throughput summary row (capped at 10,000 RU/s when unsharded) and the Shard key row
 * (Unsharded / Sharded, the key as typed, the VS Code help footer), free-tier indexing, analytical store and the
 * wildcard index behind "Additional collection settings", and a Cancel / Review + create footer. Same hook, validation
 * and request as `LegacyCreateCollectionForm`, which keeps Data Explorer's panel layout.
 */
export const CreateCollectionForm: React.FunctionComponent<CreateCollectionFormProps> = ({
    controller,
    onCancel,
    onAdvancedExpand,
    autoFocus,
    vsCodeAdvisorHref,
    styles,
}: CreateCollectionFormProps) => {
    const formStyles = useFormStyles();
    const setupStyles = useSetupFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'createCollectionForm',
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
    const fieldStyles = <Key extends keyof CreateCollectionFormFieldStyles>(
        key: Key,
    ): CreateCollectionFormFieldStyles[Key] =>
        combineStyles(context.createCollectionForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: CollectionFormAction): void => controller.dispatch(action);
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext && !!errors;
    const formRef = React.useRef<HTMLDivElement>(null);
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

    // Errors with an inline home (names, throughput and its caps, cost acknowledgement, shard key) are shown next to
    // their field; the banner keeps load and submit failures.
    const bannerError =
        controller.status === 'error' ? controller.loadError?.message : getCollectionSubmitErrorMessage(controller);
    const formError = errors?.form;
    const costAckError = formError && COST_ACK_ERRORS.includes(formError) ? formError : undefined;

    const submit = (): void => {
        if (isReady) {
            const throughputError = (!!errors.throughput && !view.throughputCap.exceeded) || view.unshardedCapExceeded;
            if (throughputError || costAckError) {
                setThroughputEditing(true);
            }
            const databaseTarget = state.databaseMode === 'new' ? '#newDatabaseId' : '#existingDatabaseId';
            setFocusTarget(
                (errors.newDatabaseId || formError === 'validation.selectExistingDatabase'
                    ? databaseTarget
                    : undefined) ??
                    (errors.collectionId ? '#collectionId' : undefined) ??
                    (throughputError ? '#autoscaleRUValueField, #manualRUValueField' : undefined) ??
                    (costAckError ? '#throughputCostAcknowledgement' : undefined) ??
                    (errors.shardKey ? '#addCollection-partitionKeyValue' : undefined),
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
        const databaseError =
            idError(errors.newDatabaseId, t('setup.databaseName')) ??
            (shown && formError === 'validation.selectExistingDatabase' ? { title: t(formError) } : undefined);
        const showThroughputRow = !view.isServerless && (view.showThroughput || view.showDedicatedThroughputOption);
        const showShardKeyRow = view.showSharding || view.showShardKey;
        // Data Explorer renders an empty Advanced section on 3.2 and 16 MB accounts (K12); the design hides empty chrome.
        const showAdditional = view.showIndexingOptions || view.showAnalyticalStore || view.showWildcardIndex;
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
        const collectionName = t('createCollection.collectionName');

        return (
            <>
                <FormSection testId="resource-details" divider={showThroughputRow || showShardKeyRow || showAdditional}>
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
                        label={collectionName}
                        info={t('createCollection.collectionNameTooltip')}
                        required
                        placeholder={t('createCollection.collectionNamePlaceholder')}
                        value={state.collectionId}
                        error={idError(errors.collectionId, collectionName)}
                        onChange={(value) => dispatch({ type: 'setCollectionId', value })}
                        styles={fieldStyles('collectionName')}
                    />
                </FormSection>

                {(showThroughputRow || showShardKeyRow) && (
                    <FormSection
                        testId="recommended-setup"
                        title={t('setup.recommendedSetup')}
                        divider={showAdditional}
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
                                    // Data Explorer shows the unsharded 10,000 RU/s limit and the cap breach as soon as they are typed.
                                    blockingError={
                                        view.unshardedCapExceeded
                                            ? t('addCollection.unshardedMaxRuError')
                                            : getThroughputCapErrorText(t, view.throughputCap)
                                    }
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
                                    maxRu={state.isSharded ? undefined : UNSHARDED_MAX_RU}
                                    onModeChange={(mode) =>
                                        dispatch({
                                            type: 'setThroughputMode',
                                            mode,
                                            defaultAutoscaleThroughput: view.defaultAutoscaleThroughput,
                                        })
                                    }
                                    onValueChange={(value) => dispatch({ type: 'setThroughputValue', value })}
                                    onCostAcknowledgedChange={(value) =>
                                        dispatch({ type: 'setCostAcknowledged', value })
                                    }
                                    styles={fieldStyles('throughput')}
                                />
                            )}
                            {showShardKeyRow && (
                                <ShardKeySetupRow
                                    t={t}
                                    showSharding={view.showSharding}
                                    isSharded={state.isSharded}
                                    onShardedChange={(value) => dispatch({ type: 'setSharded', value })}
                                    showShardKey={view.showShardKey}
                                    value={state.shardKey}
                                    onChange={(value) => dispatch({ type: 'setShardKey', value })}
                                    showDefaultSubtext={view.showShardKeySubtext}
                                    error={shown && errors.shardKey ? t(errors.shardKey) : undefined}
                                    vsCodeHref={vsCodeHref}
                                    styles={fieldStyles('shardKey')}
                                />
                            )}
                        </SetupCard>
                    </FormSection>
                )}

                {showAdditional && (
                    <CollapsibleSection
                        id="additionalCollectionSettings"
                        title={t('createCollection.additionalSettings')}
                        aside={t('setup.optional')}
                        divider
                        open={additionalOpen}
                        onOpenChange={(open) => {
                            setAdditionalOpen(open);
                            if (open) {
                                onAdvancedExpand?.();
                            }
                        }}
                    >
                        {view.showIndexingOptions && (
                            <IndexingField
                                t={t}
                                enabled={state.enableIndexing}
                                onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                                styles={fieldStyles('indexing')}
                            />
                        )}
                        {view.showAnalyticalStore && (
                            <CheckboxField
                                id="enableAnalyticalStoreBtn"
                                label={t('createCollection.analyticalStoreLabel')}
                                description={t('createCollection.analyticalStoreDescription')}
                                checked={state.enableAnalyticalStore}
                                onChange={(value) => dispatch({ type: 'setEnableAnalyticalStore', value })}
                                styles={fieldStyles('analyticalStore')}
                            />
                        )}
                        {view.showWildcardIndex && (
                            <CheckboxField
                                label={t('createCollection.wildcardIndexLabel')}
                                description={t('addCollection.createWildcardIndex')}
                                checked={state.createWildcardIndex}
                                onChange={(value) => dispatch({ type: 'setCreateWildcardIndex', value })}
                                styles={fieldStyles('wildcardIndex')}
                            />
                        )}
                    </CollapsibleSection>
                )}
            </>
        );
    };

    return (
        <div ref={formRef} className={formStyles.form}>
            <FormFrame
                testId="create-collection-form"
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
                                data-testid="create-collection-form-link"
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
                    labels={getCollectionQuickstartTourLabels(t)}
                    rootRef={formRef}
                    steps={getCollectionQuickstartTourSteps(t, {
                        databaseId:
                            (state.databaseMode === 'new' ? state.newDatabaseId : state.selectedDatabaseId) ||
                            QuickstartDefaults.databaseId,
                        collectionId: state.collectionId || QuickstartDefaults.collectionId,
                        shardKey: state.shardKey || QuickstartDefaults.shardKey,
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
