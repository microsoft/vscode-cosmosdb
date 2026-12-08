/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Accordion,
    AccordionHeader,
    AccordionItem,
    AccordionPanel,
    Link,
    MessageBar,
    MessageBarBody,
    Spinner,
    Text,
} from '@fluentui/react-components';
import * as React from 'react';
import { IndexingField } from '../../../shared/ui/fields/IndexingField.js';
import { LegacyAnalyticalStoreField } from '../../../shared/ui/legacy/AnalyticalStoreField.js';
import { LegacyContainerIdField } from '../../../shared/ui/legacy/ContainerIdField.js';
import { LegacyDatabaseSelectField } from '../../../shared/ui/legacy/DatabaseSelectField.js';
import { LegacyDedicatedThroughputField } from '../../../shared/ui/legacy/DedicatedThroughputField.js';
import { LegacyThroughputField } from '../../../shared/ui/legacy/ThroughputField.js';
import { FormFrame } from '../../../shared/ui/shared/FormFrame.js';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import {
    combineStyles,
    useResourceCreatorStyles,
    useSlotClassNames,
} from '../../../shared/ui/styles/StylesProvider.js';
import {
    type LegacyCreateContainerFormFieldStyles,
    type LegacyCreateContainerFormStyles,
} from '../../../shared/ui/styles/types.js';
import {
    getCostAcknowledgementText,
    getUpsellMessage,
    Links,
    MAX_PARTITION_KEY_PATHS,
    type ContainerFormAction,
    type StringKey,
} from '../../core/index.js';
import { getThroughputErrorMessage } from '../../hooks/formError.js';
import { type CreateContainerController } from '../../hooks/useCreateContainer.js';
import { FullTextPolicyField } from '../fields/FullTextPolicyField.js';
import { LegacySdkField } from '../fields/LegacySdkField.js';
import { VectorPolicyField } from '../fields/VectorPolicyField.js';
import { LegacyPartitionKeyField } from './PartitionKeyField.js';
import { LegacyUniqueKeysField } from './UniqueKeysField.js';

export interface LegacyCreateContainerFormProps {
    controller: CreateContainerController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Called when the Advanced section is opened (Data Explorer traces `ExpandAddCollectionPaneAdvancedSection`). */
    onAdvancedExpand?(): void;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyCreateContainerFormStyles;
}

/**
 * Legacy Fluent UI v9 "New Container" form (Azure Cosmos DB for NoSQL): the same fields, order, strings and validation
 * as Data Explorer's panel, plus error / free-tier banners and the OK / Cancel footer. Behaviour comes from
 * `useCreateContainer`.
 */
export const LegacyCreateContainerForm: React.FunctionComponent<LegacyCreateContainerFormProps> = ({
    controller,
    onCancel,
    onAdvancedExpand,
    styles,
}: LegacyCreateContainerFormProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'legacyCreateContainerForm',
        {
            root: formStyles.form,
            body: formStyles.body,
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: formStyles.footer,
            status: formStyles.status,
            accordion: '',
            vectorSection: formStyles.section,
        },
        styles,
    );
    const fieldStyles = <Key extends keyof LegacyCreateContainerFormFieldStyles>(
        key: Key,
    ): LegacyCreateContainerFormFieldStyles[Key] =>
        combineStyles(context.legacyCreateContainerForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: ContainerFormAction): void => controller.dispatch(action);

    const loadOrSubmitError =
        controller.status === 'error' ? controller.loadError?.message : controller.submitError?.message;
    const formLevelError = controller.submitAttempted && errors?.form ? t(errors.form) : undefined;
    const bannerError = loadOrSubmitError ?? formLevelError;
    const fieldError = (key: StringKey | undefined, label: string): string | undefined =>
        controller.submitAttempted && key ? t(key, { label, max: MAX_PARTITION_KEY_PATHS }) : undefined;
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext;

    const renderBody = (): React.ReactNode => {
        if (!state || !view || !formContext || !errors) {
            return undefined;
        }
        const containerLabel = t('panel.containerLabel');
        const partitionKeyName = t('addCollectionUtility.partitionKeyLabel');
        return (
            <>
                <LegacyDatabaseSelectField
                    t={t}
                    mode={state.databaseMode}
                    newDatabaseId={state.newDatabaseId}
                    selectedDatabaseId={state.selectedDatabaseId}
                    databases={formContext.databases}
                    errorMessage={fieldError(errors.newDatabaseId, t('addCollection.databaseFieldLabelId'))}
                    onModeChange={(mode) => dispatch({ type: 'setDatabaseMode', mode })}
                    onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewDatabaseId', value })}
                    onSelectDatabase={(databaseId) => dispatch({ type: 'selectDatabase', databaseId })}
                    styles={fieldStyles('databaseSelect')}
                />

                <LegacyContainerIdField
                    t={t}
                    value={state.containerId}
                    errorMessage={fieldError(
                        errors.containerId,
                        t('addCollection.collectionIdLabel', { collectionName: containerLabel }),
                    )}
                    onChange={(value) => dispatch({ type: 'setContainerId', value })}
                    styles={fieldStyles('containerId')}
                />

                {view.showIndexingOptions && (
                    <IndexingField
                        t={t}
                        enabled={state.enableIndexing}
                        onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                        styles={fieldStyles('indexing')}
                    />
                )}

                <LegacyPartitionKeyField
                    t={t}
                    paths={state.partitionKeyPaths}
                    errorMessages={state.partitionKeyPaths.map((_path, index) =>
                        fieldError(errors.partitionKeyPaths[index], partitionKeyName),
                    )}
                    showDefaultSubtext={!!formContext.featureFlags?.partitionKeyDefault}
                    allowSubPartitionKeys={!state.useHashV1}
                    canAddPath={view.canAddPartitionKeyPath}
                    onPathChange={(index, value) => dispatch({ type: 'setPartitionKeyPath', index, value })}
                    onAddPath={() => dispatch({ type: 'addPartitionKeyPath' })}
                    onRemovePath={(index) => dispatch({ type: 'removePartitionKeyPath', index })}
                    styles={fieldStyles('partitionKey')}
                />

                {view.showDedicatedThroughputOption && (
                    <LegacyDedicatedThroughputField
                        t={t}
                        checked={state.enableDedicatedThroughput}
                        onChange={(value) => dispatch({ type: 'setEnableDedicatedThroughput', value })}
                        styles={fieldStyles('dedicatedThroughput')}
                    />
                )}

                {view.showThroughput && (
                    <LegacyThroughputField
                        t={t}
                        resourceLabel={containerLabel}
                        mode={state.throughputMode}
                        value={state.throughputValue}
                        isSharded={true}
                        costEstimate={view.costEstimate}
                        requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                        isCostAcknowledged={state.isCostAcknowledged}
                        costAcknowledgementText={view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)}
                        errorMessage={getThroughputErrorMessage(controller)}
                        showFreeTierExceedThroughputTooltip={view.isFreeTier && !controller.isFirstResourceCreated}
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

                <LegacyUniqueKeysField
                    t={t}
                    keys={state.uniqueKeys}
                    onKeyChange={(index, value) => dispatch({ type: 'setUniqueKey', index, value })}
                    onAddKey={() => dispatch({ type: 'addUniqueKey' })}
                    onRemoveKey={(index) => dispatch({ type: 'removeUniqueKey', index })}
                    styles={fieldStyles('uniqueKeys')}
                />

                {view.showAnalyticalStore && (
                    <LegacyAnalyticalStoreField
                        t={t}
                        enabled={state.enableAnalyticalStore}
                        onChange={(value) => dispatch({ type: 'setEnableAnalyticalStore', value })}
                        styles={fieldStyles('analyticalStore')}
                    />
                )}

                <Accordion
                    data-testid="create-container-form-accordion"
                    className={classes.accordion}
                    multiple
                    collapsible
                    onToggle={(_event, data) => {
                        if (data.value === 'advanced' && data.openItems.includes('advanced')) {
                            onAdvancedExpand?.();
                        }
                    }}
                >
                    {view.showVectorPolicy && (
                        <AccordionItem value="vector">
                            <AccordionHeader button={{ ...testIdProps('create-container-form-accordion-header') }}>
                                {t('addCollection.containerVectorPolicy')}
                            </AccordionHeader>
                            <AccordionPanel data-testid="create-container-form-accordion-panel">
                                <div
                                    data-testid="collapsible-vector-policy-section-content"
                                    id="collapsibleVectorPolicySectionContent"
                                    className={classes.vectorSection}
                                >
                                    <Text data-testid="create-container-form-text" size={200}>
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
                            </AccordionPanel>
                        </AccordionItem>
                    )}
                    {view.showFullTextPolicy && (
                        <AccordionItem value="fullText">
                            <AccordionHeader button={{ ...testIdProps('create-container-form-accordion-header-2') }}>
                                {t('addCollection.containerFullTextSearchPolicy')}
                            </AccordionHeader>
                            <AccordionPanel data-testid="create-container-form-accordion-panel-2">
                                <div
                                    data-testid="collapsible-full-text-policy-section-content"
                                    id="collapsibleFullTextPolicySectionContent"
                                >
                                    <FullTextPolicyField
                                        policy={state.fullTextPolicy}
                                        onChange={(policy, isValid) =>
                                            dispatch({ type: 'setFullTextPolicy', policy, isValid })
                                        }
                                        t={t}
                                        languageOptions={view.fullTextLanguages}
                                        styles={fieldStyles('fullTextPolicy')}
                                    />
                                </div>
                            </AccordionPanel>
                        </AccordionItem>
                    )}
                    <AccordionItem value="advanced">
                        <AccordionHeader button={{ ...testIdProps('create-container-form-accordion-header-3') }}>
                            {t('addCollection.advanced')}
                        </AccordionHeader>
                        <AccordionPanel data-testid="create-container-form-accordion-panel-3">
                            <LegacySdkField
                                t={t}
                                checked={state.useHashV1}
                                onChange={(value) => dispatch({ type: 'setUseHashV1', value })}
                                styles={fieldStyles('legacySdk')}
                            />
                        </AccordionPanel>
                    </AccordionItem>
                </Accordion>
            </>
        );
    };

    return (
        <FormFrame
            testId="legacy-create-container-form"
            styles={classes}
            t={t}
            noValidate
            submitDisabled={!isReady || controller.isExecuting || !!view?.throughputCap.exceeded}
            isExecuting={controller.isExecuting}
            onSubmit={() => void controller.submit()}
            onCancel={onCancel}
        >
            {bannerError && (
                <MessageBar data-testid="form-error" intent="error" layout="multiline" className={classes.messageBar}>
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
            {!bannerError && isReady && view?.isFreeTier && (
                <MessageBar data-testid="form-info" intent="info" layout="multiline" className={classes.messageBar}>
                    <MessageBarBody>
                        {getUpsellMessage(t, {
                            serverId: formContext?.portalEnv,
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
            {isReady && renderBody()}
        </FormFrame>
    );
};
