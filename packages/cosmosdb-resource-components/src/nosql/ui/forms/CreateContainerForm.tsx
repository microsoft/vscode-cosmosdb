/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    InlineDrawer,
    Link,
    makeStyles,
    mergeClasses,
    MessageBar,
    MessageBarBody,
    OverlayDrawer,
    Spinner,
    Text,
    tokens,
} from '@fluentui/react-components';
import { SparkleRegular } from '@fluentui/react-icons';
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
import { FormFrame } from '../../../shared/ui/shared/FormFrame.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import {
    combineStyles,
    useResourceCreatorStyles,
    useSlotClassNames,
} from '../../../shared/ui/styles/StylesProvider.js';
import {
    type CreateContainerFormFieldStyles,
    type CreateContainerFormStyles,
} from '../../../shared/ui/styles/types.js';
import {
    assessPartitionKey,
    createRuleBasedPartitionKeyAdvisor,
    FreeTierLimits,
    getCostAcknowledgementText,
    getThroughputCapErrorText,
    getUpsellMessage,
    Links,
    ManualThroughput,
    MAX_PARTITION_KEY_PATHS,
    QuickstartDefaults,
    type ContainerFormAction,
    type PartitionKeyAdvisorProvider,
    type PartitionKeyAdvisorRequest,
    type PartitionKeyRecommendation,
    type StringKey,
} from '../../core/index.js';
import { type CreateContainerController } from '../../hooks/useCreateContainer.js';
import { PartitionKeyAdvisorPane, type PartitionKeyAdvisorEvent } from '../advisor/PartitionKeyAdvisorPane.js';
import { FullTextPolicyField } from '../fields/FullTextPolicyField.js';
import { LegacySdkField } from '../fields/LegacySdkField.js';
import { PartitionKeySetupRow, type PartitionKeyFeedback } from '../fields/PartitionKeySetupRow.js';
import { UniqueKeysField } from '../fields/UniqueKeysField.js';
import { VectorPolicyField } from '../fields/VectorPolicyField.js';
import { getQuickstartTourLabels, getQuickstartTourSteps, QuickstartTour } from '../quickstart/QuickstartTour.js';

export { DEFAULT_VSCODE_ADVISOR_HREF };

/** Partition key help: the Copilot pane, its recommendation source and the VS Code hand-off. */
export interface PartitionKeyAssist {
    /**
     * `"built-in"` opens the package's Copilot pane; `"host"` calls `onOpenCopilot` instead (e.g. the host's
     * own Copilot); `false` (default) hides the Check with Copilot button. A provider alone does not enable it.
     */
    copilot?: 'built-in' | 'host' | false;
    /** Recommendation source for the built-in pane. Default: the local, rule-based advisor (no network). */
    advisorProvider?: PartitionKeyAdvisorProvider;
    /** Used with `copilot: "host"`. */
    onOpenCopilot?(request: Omit<PartitionKeyAdvisorRequest, 'description'>): void;
    /** "Open in VS Code" menu item and help footer target; `false` hides both. */
    vsCodeAdvisorHref?: string | false;
    /** Copilot logo supplied by the host; defaults to a sparkle icon. */
    copilotIcon?: React.ReactElement;
    /** Pane title and badge; default "Copilot" and "Preview" (`false` hides the badge). */
    advisorTitle?: string;
    advisorBadge?: string | false;
    /**
     * `"inline"` (default) opens the pane beside the form (the host panel should widen by about 440px, see
     * `onAdvisorOpenChange`); in containers narrower than 680px the pane replaces the form. `"overlay"` opens it over
     * the form.
     */
    advisorLayout?: 'inline' | 'overlay';
}

/** Items the design leaves out of the throughput editor; hidden by default. */
export interface ThroughputDisplayOptions {
    showCostDisclaimer?: boolean;
    showCapacityCalculatorLink?: boolean;
}

export interface CreateContainerFormProps {
    controller: CreateContainerController;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Called when "Additional container settings" is opened. */
    onAdvancedExpand?(): void;
    assist?: PartitionKeyAssist;
    throughputOptions?: ThroughputDisplayOptions;
    /** The Copilot pane opened or closed (hosts can widen their panel for the inline layout). */
    onAdvisorOpenChange?(open: boolean): void;
    /** Copilot pane telemetry: phases and scenario ids only. */
    onAdvisorEvent?(event: PartitionKeyAdvisorEvent): void;
    styles?: CreateContainerFormStyles;
}

const NARROW = '@container (max-width: 680px)';

const useStyles = makeStyles({
    layout: { display: 'flex', height: '100%', minHeight: 0, containerType: 'inline-size' },
    formColumn: { display: 'flex', flexDirection: 'column', flexGrow: 1, flexBasis: 0, minWidth: 0 },
    formColumnHidden: { [NARROW]: { display: 'none' } },
    body: {
        rowGap: tokens.spacingVerticalXL,
        paddingTop: tokens.spacingVerticalXL,
        paddingLeft: tokens.spacingHorizontalXL,
        paddingRight: tokens.spacingHorizontalXL,
    },
    drawer: { width: '440px', flexShrink: 0, [NARROW]: { width: '100%' } },
    overlayDrawer: { width: '440px', maxWidth: '100vw' },
    subheading: { margin: 0 },
    subsection: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalS },
});

type FocusTarget = string | undefined;

const COST_ACK_ERRORS: ReadonlyArray<StringKey | undefined> = [
    'addCollection.acknowledgeSpendErrorMonthly',
    'addCollection.acknowledgeSpendErrorDaily',
];

/**
 * The New Container form for Azure Cosmos DB for NoSQL ("Recommended setup" design): database and container names, a
 * setup card with the Throughput summary row and the Partition key row (guardrails, hierarchy, Copilot), and optional
 * settings behind a disclosure. Partition keys that the guardrails flag as errors block creation. Same hook,
 * validation and request as {@link LegacyCreateContainerForm}, which keeps Data Explorer's panel layout.
 */
export const CreateContainerForm: React.FunctionComponent<CreateContainerFormProps> = ({
    controller,
    onCancel,
    onAdvancedExpand,
    assist = {},
    throughputOptions = {},
    onAdvisorOpenChange,
    onAdvisorEvent,
    styles,
}: CreateContainerFormProps) => {
    const own = useStyles();
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'createContainerForm',
        {
            root: formStyles.form,
            body: mergeClasses(formStyles.body, own.body),
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: formStyles.footer,
            status: formStyles.status,
            layout: own.layout,
            formColumn: own.formColumn,
        },
        styles,
    );
    const fieldStyles = <Key extends keyof CreateContainerFormFieldStyles>(
        key: Key,
    ): CreateContainerFormFieldStyles[Key] =>
        combineStyles(context.createContainerForm?.fields?.[key], styles?.fields?.[key]);

    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: ContainerFormAction): void => controller.dispatch(action);

    const layoutRef = React.useRef<HTMLDivElement>(null);
    const copilotButtonRef = React.useRef<HTMLButtonElement>(null);
    const [submitAttempted, setSubmitAttempted] = React.useState(false);
    const [keyFeedbackVisible, setKeyFeedbackVisible] = React.useState(false);
    const [throughputEditing, setThroughputEditing] = React.useState(false);
    const [hierarchicalOpenState, setHierarchicalOpen] = React.useState<boolean>();
    const [additionalOpen, setAdditionalOpen] = React.useState(false);
    const [advisorOpen, setAdvisorOpen] = React.useState(false);
    const [advisorDescription, setAdvisorDescription] = React.useState('');
    const [recommendation, setRecommendation] = React.useState<PartitionKeyRecommendation>();
    const [focusTarget, setFocusTarget] = React.useState<FocusTarget>();
    const [returnFocusToCopilot, setReturnFocusToCopilot] = React.useState(false);
    const [quickstartTourDismissed, setQuickstartTourDismissed] = React.useState(false);

    const defaultProvider = React.useMemo(() => createRuleBasedPartitionKeyAdvisor(t), [t]);
    const provider = assist.advisorProvider ?? defaultProvider;
    const copilotMode = assist.copilot ?? false;
    const copilotEnabled = copilotMode === 'built-in' || (copilotMode === 'host' && !!assist.onOpenCopilot);
    const builtInAdvisorOpen = copilotMode === 'built-in' && advisorOpen;
    const vsCodeHref =
        assist.vsCodeAdvisorHref === false ? undefined : (assist.vsCodeAdvisorHref ?? DEFAULT_VSCODE_ADVISOR_HREF);
    const copilotIcon = assist.copilotIcon ?? <SparkleRegular />;
    const advisorLayout = assist.advisorLayout ?? 'inline';

    React.useEffect(() => {
        if (focusTarget) {
            layoutRef.current?.querySelector<HTMLElement>(focusTarget)?.focus();
            setFocusTarget(undefined);
        }
    }, [focusTarget]);

    React.useEffect(() => {
        if (returnFocusToCopilot) {
            copilotButtonRef.current?.focus();
            setReturnFocusToCopilot(false);
        }
    }, [returnFocusToCopilot]);

    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext && !!errors;
    const formError = errors?.form;
    const loadOrSubmitError =
        controller.status === 'error' ? controller.loadError?.message : controller.submitError?.message;
    // Errors with an inline home are shown next to their field; the banner keeps the rest (e.g. vector policy).
    const bannerFormError =
        submitAttempted &&
        formError &&
        formError !== 'validation.selectExistingDatabase' &&
        !COST_ACK_ERRORS.includes(formError)
            ? t(formError)
            : undefined;
    const bannerError = loadOrSubmitError ?? bannerFormError;

    const paths = state?.partitionKeyPaths ?? [''];
    const hierarchicalOpen = hierarchicalOpenState ?? paths.length > 1;

    const requestContext = (): Omit<PartitionKeyAdvisorRequest, 'description'> => ({
        currentPaths: [...paths],
        containerId: state?.containerId.trim() ?? '',
        databaseId: view?.databaseId ?? '',
    });

    const openAdvisor = (): void => {
        if (copilotMode === 'host') {
            assist.onOpenCopilot?.(requestContext());
            return;
        }
        const key = (paths[0] ?? '').trim();
        if (key && !advisorDescription.trim()) {
            setAdvisorDescription(t('createContainer.advisor.prefill', { path: key }));
        }
        if (!advisorOpen) {
            setAdvisorOpen(true);
            onAdvisorOpenChange?.(true);
            onAdvisorEvent?.({ phase: 'open' });
        }
    };

    const closeAdvisor = React.useCallback(
        (returnFocus: boolean): void => {
            setAdvisorOpen(false);
            onAdvisorOpenChange?.(false);
            onAdvisorEvent?.({ phase: 'close' });
            if (returnFocus) {
                setReturnFocusToCopilot(true);
            }
        },
        [onAdvisorOpenChange, onAdvisorEvent],
    );

    React.useEffect(() => {
        if (advisorOpen && copilotMode !== 'built-in') {
            closeAdvisor(false);
            setFocusTarget('#addCollection-partitionKeyValue');
        }
    }, [advisorOpen, copilotMode, closeAdvisor]);

    const applyRecommendation = (next: PartitionKeyRecommendation): void => {
        dispatch({ type: 'setPartitionKeyPaths', paths: next.paths });
        if (next.paths.length > 1) {
            setHierarchicalOpen(true);
        }
        setKeyFeedbackVisible(false);
        closeAdvisor(false);
        setFocusTarget('#addCollection-partitionKeyValue');
    };

    const submit = (): void => {
        if (!isReady) {
            return;
        }
        setSubmitAttempted(true);
        setKeyFeedbackVisible(true);
        const assessment = assessPartitionKey(state.partitionKeyPaths);
        const keyError = !!errors.partitionKeyPaths[0] || assessment.blocking;
        const levelErrorIndex = errors.partitionKeyPaths.findIndex((error, index) => index > 0 && !!error);
        const costAckMissing = !!formError && COST_ACK_ERRORS.includes(formError);
        const throughputError = !!errors.throughput && !view.throughputCap.exceeded;
        const additionalError =
            formError === 'addCollection.vectorPolicyError' || formError === 'addCollection.fullTextSearchPolicyError';

        if (throughputError || costAckMissing) {
            setThroughputEditing(true);
        }
        if (levelErrorIndex > 0) {
            setHierarchicalOpen(true);
        }
        if (additionalError) {
            setAdditionalOpen(true);
        }

        const databaseTarget = state.databaseMode === 'new' ? '#newDatabaseId' : '#existingDatabaseId';
        const target =
            (errors.newDatabaseId || formError === 'validation.selectExistingDatabase' ? databaseTarget : undefined) ??
            (errors.containerId ? '#collectionId' : undefined) ??
            (throughputError ? '#autoscaleRUValueField, #manualRUValueField' : undefined) ??
            (costAckMissing ? '#throughputCostAcknowledgement' : undefined) ??
            (keyError ? '#addCollection-partitionKeyValue' : undefined) ??
            (levelErrorIndex > 0 ? `#addCollection-subPartitionKeyValue-${levelErrorIndex}` : undefined);
        setFocusTarget(target);

        if (assessment.blocking) {
            return;
        }
        void controller.submit();
    };

    const renderBody = (): React.ReactNode => {
        if (!isReady) {
            return undefined;
        }
        const idError = (key: StringKey | undefined, label: string): FieldError | undefined =>
            submitAttempted && key ? { title: t(key, { label }) } : undefined;
        const databaseError =
            idError(errors.newDatabaseId, t('setup.databaseName')) ??
            (submitAttempted && formError === 'validation.selectExistingDatabase'
                ? { title: t(formError) }
                : undefined);

        const keyCoreError = errors.partitionKeyPaths[0];
        let keyFeedback: PartitionKeyFeedback | undefined;
        if (keyFeedbackVisible) {
            if (keyCoreError && keyCoreError !== 'validation.partitionKeyRequired') {
                keyFeedback = { severity: 'error', title: t(keyCoreError, { max: MAX_PARTITION_KEY_PATHS }) };
            } else {
                const assessment = assessPartitionKey(state.partitionKeyPaths);
                keyFeedback = {
                    severity: assessment.severity,
                    title: t(assessment.title),
                    message: t(assessment.message),
                };
            }
        }
        const levelErrors = submitAttempted
            ? errors.partitionKeyPaths.map((key) => (key ? t(key, { max: MAX_PARTITION_KEY_PATHS }) : undefined))
            : [];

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
                        mode={state.databaseMode}
                        newDatabaseId={state.newDatabaseId}
                        selectedDatabaseId={state.selectedDatabaseId}
                        databases={formContext.databases}
                        error={databaseError}
                        onModeChange={(mode) => dispatch({ type: 'setDatabaseMode', mode })}
                        onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewDatabaseId', value })}
                        onSelectDatabase={(databaseId) => dispatch({ type: 'selectDatabase', databaseId })}
                        styles={fieldStyles('database')}
                    />
                    <NameField
                        id="collectionId"
                        label={t('createContainer.containerName')}
                        info={t('createContainer.containerNameTooltip')}
                        required
                        placeholder={t('createContainer.containerNamePlaceholder')}
                        value={state.containerId}
                        error={idError(errors.containerId, t('createContainer.containerName'))}
                        onChange={(value) => dispatch({ type: 'setContainerId', value })}
                        styles={fieldStyles('containerName')}
                    />
                </FormSection>

                <FormSection testId="recommended-setup" title={t('setup.recommendedSetup')}>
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
                                showErrors={submitAttempted}
                                requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                                isCostAcknowledged={state.isCostAcknowledged}
                                costAcknowledgementText={
                                    view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)
                                }
                                costAcknowledgementError={
                                    submitAttempted && formError && COST_ACK_ERRORS.includes(formError)
                                        ? t(formError)
                                        : undefined
                                }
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
                                showCostDisclaimer={throughputOptions.showCostDisclaimer}
                                showCapacityCalculatorLink={throughputOptions.showCapacityCalculatorLink}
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
                        <PartitionKeySetupRow
                            t={t}
                            paths={state.partitionKeyPaths}
                            feedback={keyFeedback}
                            levelErrors={levelErrors}
                            allowHierarchical={!state.useHashV1}
                            hierarchicalOpen={hierarchicalOpen}
                            onHierarchicalOpenChange={setHierarchicalOpen}
                            showDefaultSubtext={!!formContext.featureFlags?.partitionKeyDefault}
                            onPathChange={(index, value) => {
                                dispatch({ type: 'setPartitionKeyPath', index, value });
                                if (index === 0) {
                                    setKeyFeedbackVisible(false);
                                }
                            }}
                            onPathsChange={(next) => dispatch({ type: 'setPartitionKeyPaths', paths: next })}
                            onKeyBlur={() =>
                                setKeyFeedbackVisible(!!(state.partitionKeyPaths[0] ?? '').trim() || submitAttempted)
                            }
                            onStructureChange={() => setKeyFeedbackVisible(false)}
                            copilot={
                                copilotEnabled
                                    ? { icon: copilotIcon, onOpen: openAdvisor, buttonRef: copilotButtonRef }
                                    : undefined
                            }
                            vsCodeHref={vsCodeHref}
                            styles={fieldStyles('partitionKey')}
                        />
                    </SetupCard>
                </FormSection>

                <CollapsibleSection
                    id="additionalContainerSettings"
                    title={t('createContainer.additionalSettings')}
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
                    <UniqueKeysField
                        t={t}
                        keys={state.uniqueKeys}
                        onKeyChange={(index, value) => dispatch({ type: 'setUniqueKey', index, value })}
                        onAddKey={() => dispatch({ type: 'addUniqueKey' })}
                        onRemoveKey={(index) => dispatch({ type: 'removeUniqueKey', index })}
                        styles={fieldStyles('uniqueKeys')}
                    />
                    {view.showAnalyticalStore && (
                        <CheckboxField
                            id="enableAnalyticalStoreBtn"
                            label={t('createContainer.analyticalStoreLabel')}
                            description={t('createContainer.analyticalStoreDescription')}
                            checked={state.enableAnalyticalStore}
                            onChange={(value) => dispatch({ type: 'setEnableAnalyticalStore', value })}
                            styles={fieldStyles('analyticalStore')}
                        />
                    )}
                    {view.showIndexingOptions && (
                        <IndexingField
                            t={t}
                            enabled={state.enableIndexing}
                            onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                            styles={fieldStyles('indexing')}
                        />
                    )}
                    {view.showVectorPolicy && (
                        <div
                            data-testid="collapsible-vector-policy-section-content"
                            id="collapsibleVectorPolicySectionContent"
                            className={own.subsection}
                        >
                            <Text
                                data-testid="create-container-form-subheading"
                                as="h4"
                                weight="semibold"
                                className={own.subheading}
                            >
                                {t('addCollection.containerVectorPolicy')}
                            </Text>
                            <Text data-testid="create-container-form-text-2" size={200}>
                                {t('addCollectionUtility.vectorPolicyTooltip')}{' '}
                                <Link
                                    data-testid="create-container-form-link"
                                    href={Links.vectorSetup}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    {t('common.learnMore')}
                                </Link>
                            </Text>
                            <VectorPolicyField
                                entries={state.vectorEntries}
                                onChange={(entries) => dispatch({ type: 'setVectorEntries', entries })}
                                t={t}
                                styles={fieldStyles('vectorPolicy')}
                            />
                        </div>
                    )}
                    {view.showFullTextPolicy && (
                        <div
                            data-testid="collapsible-full-text-policy-section-content"
                            id="collapsibleFullTextPolicySectionContent"
                            className={own.subsection}
                        >
                            <Text
                                data-testid="create-container-form-subheading"
                                as="h4"
                                weight="semibold"
                                className={own.subheading}
                            >
                                {t('addCollection.containerFullTextSearchPolicy')}
                            </Text>
                            <FullTextPolicyField
                                policy={state.fullTextPolicy}
                                onChange={(policy, isValid) => dispatch({ type: 'setFullTextPolicy', policy, isValid })}
                                t={t}
                                languageOptions={view.fullTextLanguages}
                                styles={fieldStyles('fullTextPolicy')}
                            />
                        </div>
                    )}
                    <div className={own.subsection}>
                        <Text
                            data-testid="create-container-form-subheading"
                            as="h4"
                            weight="semibold"
                            className={own.subheading}
                        >
                            {t('addCollection.advanced')}
                        </Text>
                        <LegacySdkField
                            t={t}
                            checked={state.useHashV1}
                            onChange={(value) => dispatch({ type: 'setUseHashV1', value })}
                            styles={fieldStyles('legacySdk')}
                        />
                    </div>
                </CollapsibleSection>
            </>
        );
    };

    const pane = (
        <PartitionKeyAdvisorPane
            t={t}
            icon={copilotIcon}
            title={assist.advisorTitle}
            badge={assist.advisorBadge}
            provider={provider}
            getRequestContext={requestContext}
            description={advisorDescription}
            onDescriptionChange={setAdvisorDescription}
            recommendation={recommendation}
            onRecommendationChange={setRecommendation}
            getApplyBlockedReason={(next) =>
                state?.useHashV1 && next.paths.length > 1 ? t('createContainer.advisor.legacySdkHint') : undefined
            }
            onApply={applyRecommendation}
            onClose={() => closeAdvisor(true)}
            onEvent={onAdvisorEvent}
            styles={fieldStyles('advisor')}
        />
    );

    return (
        <div ref={layoutRef} className={classes.layout}>
            <div
                className={mergeClasses(
                    classes.formColumn,
                    builtInAdvisorOpen && advisorLayout === 'inline' && own.formColumnHidden,
                )}
            >
                <FormFrame
                    testId="create-container-form"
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
                        <MessageBar
                            data-testid="form-info"
                            intent="info"
                            layout="multiline"
                            className={classes.messageBar}
                        >
                            <MessageBarBody>
                                {getUpsellMessage(t, {
                                    serverId: formContext.portalEnv,
                                    isFreeTier: true,
                                    isFirstResourceCreated: !!controller.isFirstResourceCreated,
                                    isCollection: true,
                                })}{' '}
                                <Link
                                    data-testid="create-container-form-link-2"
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
            </div>
            {advisorLayout === 'inline' && builtInAdvisorOpen && (
                <InlineDrawer open position="end" separator className={own.drawer}>
                    {pane}
                </InlineDrawer>
            )}
            {copilotMode === 'built-in' && advisorLayout === 'overlay' && (
                <OverlayDrawer
                    open={builtInAdvisorOpen}
                    position="end"
                    className={own.overlayDrawer}
                    onOpenChange={(_event, data) => !data.open && closeAdvisor(true)}
                >
                    {builtInAdvisorOpen && pane}
                </OverlayDrawer>
            )}
            {isReady && formContext.isQuickstart && !quickstartTourDismissed && !builtInAdvisorOpen && (
                <QuickstartTour
                    labels={getQuickstartTourLabels(t)}
                    rootRef={layoutRef}
                    steps={getQuickstartTourSteps(t, {
                        databaseId: state.newDatabaseId || QuickstartDefaults.databaseId,
                        containerId: state.containerId || QuickstartDefaults.containerId,
                        partitionKey: state.partitionKeyPaths[0] ?? '',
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
