/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import {
    Accordion,
    AccordionHeader,
    AccordionItem,
    AccordionPanel,
    Link,
    MessageBar,
    MessageBarBody,
    Spinner,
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
    type LegacyCreateCollectionFormFieldStyles,
    type LegacyCreateCollectionFormStyles,
} from '../../../shared/ui/styles/types.js';
import {
    getCostAcknowledgementText,
    getUpsellMessage,
    Links,
    type CollectionFormAction,
    type StringKey,
} from '../../core/index.js';
import {
    getCollectionSubmitErrorMessage,
    getCollectionThroughputErrorMessage,
    type CreateCollectionController,
} from '../../hooks/useCreateCollection.js';
import { LegacyShardingField } from './ShardingField.js';
import { LegacyShardKeyField } from './ShardKeyField.js';
import { LegacyWildcardIndexField } from './WildcardIndexField.js';

export interface LegacyCreateCollectionFormProps {
    controller: CreateCollectionController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Called when the Advanced section is opened (Data Explorer traces `ExpandAddCollectionPaneAdvancedSection`). */
    onAdvancedExpand?(): void;
    /** Focus the new database id once the form is ready. */
    autoFocus?: boolean;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyCreateCollectionFormStyles;
}

/**
 * Classic (Data Explorer parity) "New Collection" form (Azure Cosmos DB for MongoDB): the fields, order and strings of Data Explorer's
 * panel (database, collection id, free-tier indexing, sharding, shard key, dedicated throughput, throughput, analytical
 * store, Advanced: wildcard index), plus error / free-tier banners and the OK / Cancel footer. Behaviour comes from
 * `useCreateCollection`.
 */
export const LegacyCreateCollectionForm: React.FunctionComponent<LegacyCreateCollectionFormProps> = ({
    controller,
    onCancel,
    onAdvancedExpand,
    autoFocus,
    styles,
}: LegacyCreateCollectionFormProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'legacyCreateCollectionForm',
        {
            root: formStyles.form,
            body: formStyles.body,
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: formStyles.footer,
            status: formStyles.status,
            accordion: '',
        },
        styles,
    );
    const fieldStyles = <Key extends keyof LegacyCreateCollectionFormFieldStyles>(
        key: Key,
    ): LegacyCreateCollectionFormFieldStyles[Key] =>
        combineStyles(context.legacyCreateCollectionForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: CollectionFormAction): void => controller.dispatch(action);

    const loadOrSubmitError =
        controller.status === 'error' ? controller.loadError?.message : getCollectionSubmitErrorMessage(controller);
    const formLevelError = controller.submitAttempted && errors?.form ? t(errors.form) : undefined;
    const bannerError = loadOrSubmitError ?? formLevelError;
    const fieldError = (key: StringKey | undefined, label: string): string | undefined =>
        controller.submitAttempted && key ? t(key, { label }) : undefined;
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext;

    const renderBody = (): React.ReactNode => {
        if (!state || !view || !formContext || !errors) {
            return undefined;
        }
        const collectionLabel = t('panel.containerLabel');
        return (
            <>
                <LegacyDatabaseSelectField
                    t={t}
                    mode={state.databaseMode}
                    newDatabaseId={state.newDatabaseId}
                    selectedDatabaseId={state.selectedDatabaseId}
                    databases={formContext.databases}
                    errorMessage={fieldError(errors.newDatabaseId, t('addCollection.databaseFieldLabelId'))}
                    autoFocus={autoFocus}
                    onModeChange={(mode) => dispatch({ type: 'setDatabaseMode', mode })}
                    onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewDatabaseId', value })}
                    onSelectDatabase={(databaseId) => dispatch({ type: 'selectDatabase', databaseId })}
                    styles={fieldStyles('databaseSelect')}
                />

                <LegacyContainerIdField
                    t={t}
                    value={state.collectionId}
                    errorMessage={fieldError(
                        errors.collectionId,
                        t('addCollection.collectionIdLabel', { collectionName: collectionLabel }),
                    )}
                    onChange={(value) => dispatch({ type: 'setCollectionId', value })}
                    styles={fieldStyles('collectionId')}
                />

                {view.showIndexingOptions && (
                    <IndexingField
                        t={t}
                        enabled={state.enableIndexing}
                        onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                        styles={fieldStyles('indexing')}
                    />
                )}

                {view.showSharding && (
                    <LegacyShardingField
                        t={t}
                        isSharded={state.isSharded}
                        onChange={(value) => dispatch({ type: 'setSharded', value })}
                        styles={fieldStyles('sharding')}
                    />
                )}

                {view.showShardKey && (
                    <LegacyShardKeyField
                        t={t}
                        value={state.shardKey}
                        showDefaultSubtext={view.showShardKeySubtext}
                        errorMessage={controller.submitAttempted && errors.shardKey ? t(errors.shardKey) : undefined}
                        onChange={(value) => dispatch({ type: 'setShardKey', value })}
                        styles={fieldStyles('shardKey')}
                    />
                )}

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
                        resourceLabel={collectionLabel}
                        mode={state.throughputMode}
                        value={state.throughputValue}
                        isSharded={state.isSharded}
                        costEstimate={view.costEstimate}
                        requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                        isCostAcknowledged={state.isCostAcknowledged}
                        costAcknowledgementText={view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)}
                        errorMessage={getCollectionThroughputErrorMessage(controller)}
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

                {view.showAnalyticalStore && (
                    <LegacyAnalyticalStoreField
                        t={t}
                        enabled={state.enableAnalyticalStore}
                        onChange={(value) => dispatch({ type: 'setEnableAnalyticalStore', value })}
                        styles={fieldStyles('analyticalStore')}
                    />
                )}

                {/* Data Explorer renders the Advanced section even when it is empty (3.2 and 16 MB accounts, K12). */}
                <Accordion
                    data-testid="create-collection-form-accordion"
                    className={classes.accordion}
                    collapsible
                    onToggle={(_event, data) => {
                        if (data.value === 'advanced' && data.openItems.includes('advanced')) {
                            onAdvancedExpand?.();
                        }
                    }}
                >
                    <AccordionItem value="advanced">
                        <AccordionHeader button={{ ...testIdProps('create-collection-form-accordion-header') }}>
                            {t('addCollection.advanced')}
                        </AccordionHeader>
                        <AccordionPanel data-testid="create-collection-form-accordion-panel">
                            <div
                                data-testid="collapsible-advanced-section-content"
                                id="collapsibleAdvancedSectionContent"
                            >
                                {view.showWildcardIndex && (
                                    <LegacyWildcardIndexField
                                        t={t}
                                        checked={state.createWildcardIndex}
                                        onChange={(value) => dispatch({ type: 'setCreateWildcardIndex', value })}
                                        styles={fieldStyles('wildcardIndex')}
                                    />
                                )}
                            </div>
                        </AccordionPanel>
                    </AccordionItem>
                </Accordion>
            </>
        );
    };

    return (
        <FormFrame
            testId="legacy-create-collection-form"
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
            {isReady && renderBody()}
        </FormFrame>
    );
};
