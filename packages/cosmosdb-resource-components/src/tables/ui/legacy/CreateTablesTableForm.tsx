/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Link, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { IndexingField } from '../../../shared/ui/fields/IndexingField.js';
import { LegacyContainerIdField } from '../../../shared/ui/legacy/ContainerIdField.js';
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
    type LegacyCreateTablesTableFormFieldStyles,
    type LegacyCreateTablesTableFormStyles,
} from '../../../shared/ui/styles/types.js';
import { getCostAcknowledgementText, getUpsellMessage, Links, type TableFormAction } from '../../core/index.js';
import {
    getTableSubmitErrorMessage,
    getTableThroughputErrorMessage,
    type CreateTablesTableController,
} from '../../hooks/useCreateTablesTable.js';

export interface LegacyCreateTablesTableFormProps {
    controller: CreateTablesTableController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the table id once the form is ready. */
    autoFocus?: boolean;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyCreateTablesTableFormStyles;
}

/**
 * Classic (Data Explorer parity) "New Table" form (Azure Cosmos DB for Table): the fields, order and strings of Data Explorer's panel in
 * Tables mode (table id, free-tier indexing, dedicated throughput, throughput capped at 10,000 RU/s), plus error and
 * free-tier banners and the OK / Cancel footer. There is no database, partition key or Advanced section: every table
 * lives in `TablesDB` with the `/'$pk'` partition key. Behaviour comes from `useCreateTablesTable`.
 */
export const LegacyCreateTablesTableForm: React.FunctionComponent<LegacyCreateTablesTableFormProps> = ({
    controller,
    onCancel,
    autoFocus,
    styles,
}: LegacyCreateTablesTableFormProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'legacyCreateTablesTableForm',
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
    const fieldStyles = <Key extends keyof LegacyCreateTablesTableFormFieldStyles>(
        key: Key,
    ): LegacyCreateTablesTableFormFieldStyles[Key] =>
        combineStyles(context.legacyCreateTablesTableForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: TableFormAction): void => controller.dispatch(action);
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext;

    React.useEffect(() => {
        if (autoFocus && isReady) {
            document.getElementById('collectionId')?.focus();
        }
    }, [autoFocus, isReady]);

    const loadOrSubmitError =
        controller.status === 'error' ? controller.loadError?.message : getTableSubmitErrorMessage(controller);
    const formLevelError = controller.submitAttempted && errors?.form ? t(errors.form) : undefined;
    const bannerError = loadOrSubmitError ?? formLevelError;

    const renderBody = (): React.ReactNode => {
        if (!state || !view || !formContext || !errors) {
            return undefined;
        }
        const tableLabel = t('panel.containerLabel');
        return (
            <>
                <LegacyContainerIdField
                    t={t}
                    value={state.tableId}
                    errorMessage={
                        controller.submitAttempted && errors.tableId
                            ? t(errors.tableId, {
                                  label: t('addCollection.collectionIdLabel', { collectionName: tableLabel }),
                              })
                            : undefined
                    }
                    onChange={(value) => dispatch({ type: 'setTableId', value })}
                    styles={fieldStyles('tableId')}
                />

                {view.showIndexingOptions && (
                    <IndexingField
                        t={t}
                        enabled={state.enableIndexing}
                        onChange={(value) => dispatch({ type: 'setEnableIndexing', value })}
                        styles={fieldStyles('indexing')}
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
                        resourceLabel={tableLabel}
                        mode={state.throughputMode}
                        value={state.throughputValue}
                        // Data Explorer treats every table as unsharded: 10,000 RU/s create-time limit (T3).
                        isSharded={false}
                        costEstimate={view.costEstimate}
                        requiresCostAcknowledgement={view.requiresCostAcknowledgement}
                        isCostAcknowledged={state.isCostAcknowledged}
                        costAcknowledgementText={view.costEstimate && getCostAcknowledgementText(t, view.costEstimate)}
                        errorMessage={getTableThroughputErrorMessage(controller)}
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
            testId="legacy-create-tables-table-form"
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
            {isReady && renderBody()}
        </FormFrame>
    );
};
