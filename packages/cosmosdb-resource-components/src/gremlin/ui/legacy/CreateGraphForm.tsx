/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Link, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { IndexingField } from '../../../shared/ui/fields/IndexingField.js';
import { LegacyContainerIdField } from '../../../shared/ui/legacy/ContainerIdField.js';
import { LegacyDatabaseSelectField } from '../../../shared/ui/legacy/DatabaseSelectField.js';
import { LegacyDedicatedThroughputField } from '../../../shared/ui/legacy/DedicatedThroughputField.js';
import { LegacyThroughputField } from '../../../shared/ui/legacy/ThroughputField.js';
import { FormFrame } from '../../../shared/ui/shared/FormFrame.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import {
    combineStyles,
    useResourceCreatorStyles,
    useSlotClassNames,
} from '../../../shared/ui/styles/StylesProvider.js';
import {
    type LegacyCreateGraphFormFieldStyles,
    type LegacyCreateGraphFormStyles,
} from '../../../shared/ui/styles/types.js';
import {
    getCostAcknowledgementText,
    getUpsellMessage,
    Links,
    type GraphFormAction,
    type StringKey,
} from '../../core/index.js';
import {
    getGraphSubmitErrorMessage,
    getGraphThroughputErrorMessage,
    type CreateGraphController,
} from '../../hooks/useCreateGraph.js';
import { LegacyGraphPartitionKeyField } from './GraphPartitionKeyField.js';

export interface LegacyCreateGraphFormProps {
    controller: CreateGraphController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the new database id once the form is ready. */
    autoFocus?: boolean;
    /** Overrides of the partition key input's native `pattern` / `title` (G3); see `LegacyGraphPartitionKeyField`. */
    partitionKeyPattern?: string;
    partitionKeyTitle?: string;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyCreateGraphFormStyles;
}

/**
 * Classic (Data Explorer parity) "New Graph" form (Azure Cosmos DB for Apache Gremlin): the fields, order and strings of Data Explorer's
 * panel (database, graph id, free-tier indexing, partition key, dedicated throughput, throughput), plus error /
 * free-tier banners and the OK / Cancel footer. There is no Advanced section (F3). Behaviour comes from
 * `useCreateGraph`.
 */
export const LegacyCreateGraphForm: React.FunctionComponent<LegacyCreateGraphFormProps> = ({
    controller,
    onCancel,
    autoFocus,
    partitionKeyPattern,
    partitionKeyTitle,
    styles,
}: LegacyCreateGraphFormProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const partitionKeyInput = React.useRef<HTMLInputElement>(null);
    const classes = useSlotClassNames(
        'legacyCreateGraphForm',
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
    const fieldStyles = <Key extends keyof LegacyCreateGraphFormFieldStyles>(
        key: Key,
    ): LegacyCreateGraphFormFieldStyles[Key] =>
        combineStyles(context.legacyCreateGraphForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: GraphFormAction): void => controller.dispatch(action);

    const loadOrSubmitError =
        controller.status === 'error' ? controller.loadError?.message : getGraphSubmitErrorMessage(controller);
    const formLevelError = controller.submitAttempted && errors?.form ? t(errors.form) : undefined;
    const bannerError = loadOrSubmitError ?? formLevelError;
    const fieldError = (key: StringKey | undefined, label: string): string | undefined =>
        controller.submitAttempted && key ? t(key, { label }) : undefined;
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext;

    // Data Explorer's form has native validation on; this form keeps it only for the partition key's `pattern` (GR15).
    const onSubmit = (): void => {
        const isNativeValid = partitionKeyInput.current ? partitionKeyInput.current.reportValidity() : true;
        void controller.submit({ isNativeValid });
    };

    const renderBody = (): React.ReactNode => {
        if (!state || !view || !formContext || !errors) {
            return undefined;
        }
        const graphLabel = t('panel.containerLabel');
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
                    value={state.graphId}
                    errorMessage={fieldError(
                        errors.graphId,
                        t('addCollection.collectionIdLabel', { collectionName: graphLabel }),
                    )}
                    onChange={(value) => dispatch({ type: 'setGraphId', value })}
                    styles={fieldStyles('graphId')}
                />

                {view.showIndexingOptions && (
                    <IndexingField
                        t={t}
                        enabled={state.enableIndexing}
                        onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                        styles={fieldStyles('indexing')}
                    />
                )}

                <LegacyGraphPartitionKeyField
                    t={t}
                    value={state.partitionKey}
                    errorMessage={
                        controller.submitAttempted && errors.partitionKey ? t(errors.partitionKey) : undefined
                    }
                    onChange={(value) => dispatch({ type: 'setPartitionKey', value })}
                    pattern={partitionKeyPattern}
                    title={partitionKeyTitle}
                    inputRef={partitionKeyInput}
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
                        resourceLabel={graphLabel}
                        mode={state.throughputMode}
                        value={state.throughputValue}
                        isSharded
                        costEstimate={view.costEstimate}
                        requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                        isCostAcknowledged={state.isCostAcknowledged}
                        costAcknowledgementText={view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)}
                        errorMessage={getGraphThroughputErrorMessage(controller)}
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
            </>
        );
    };

    return (
        <FormFrame
            testId="legacy-create-graph-form"
            styles={classes}
            t={t}
            noValidate
            submitDisabled={!isReady || controller.isExecuting || !!view?.throughputCap.exceeded}
            isExecuting={controller.isExecuting}
            onSubmit={onSubmit}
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
            {isReady && renderBody()}
        </FormFrame>
    );
};
