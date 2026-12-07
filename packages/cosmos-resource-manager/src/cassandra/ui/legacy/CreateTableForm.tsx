/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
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
    type LegacyCreateTableFormFieldStyles,
    type LegacyCreateTableFormStyles,
} from '../../../shared/ui/styles/types.js';
import { getCostAcknowledgementText, type StringKey, type TableFormAction } from '../../core/index.js';
import {
    getTableSubmitErrorMessage,
    getTableThroughputErrorMessage,
    type CreateTableController,
} from '../../hooks/useCreateTable.js';
import { TableIdField } from '../fields/TableIdField.js';
import { TableSchemaField } from '../fields/TableSchemaField.js';

export interface LegacyCreateTableFormProps {
    controller: CreateTableController;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the new keyspace id once the form is ready (Data Explorer's panel does). */
    autoFocus?: boolean;
    /** Class names per slot; `fields.*` entries are passed to the matching field. */
    styles?: LegacyCreateTableFormStyles;
}

/**
 * Classic (Data Explorer parity) "Add Table" form (Azure Cosmos DB for Apache Cassandra): the fields, order and strings of Data
 * Explorer's panel (keyspace, `CREATE TABLE ks.` + table id, column definitions, dedicated throughput, throughput),
 * plus the error banner and the OK / Cancel footer. Behaviour comes from `useCreateTable`.
 */
export const LegacyCreateTableForm: React.FunctionComponent<LegacyCreateTableFormProps> = ({
    controller,
    onCancel,
    autoFocus,
    styles,
}: LegacyCreateTableFormProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        'legacyCreateTableForm',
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
    const fieldStyles = <Key extends keyof LegacyCreateTableFormFieldStyles>(
        key: Key,
    ): LegacyCreateTableFormFieldStyles[Key] =>
        combineStyles(context.legacyCreateTableForm?.fields?.[key], styles?.fields?.[key]);
    const { t, state, view, context: formContext, errors } = controller;
    const dispatch = (action: TableFormAction): void => controller.dispatch(action);

    const loadOrSubmitError =
        controller.status === 'error' ? controller.loadError?.message : getTableSubmitErrorMessage(controller);
    const formLevelError = controller.submitAttempted && errors?.form ? t(errors.form) : undefined;
    const bannerError = loadOrSubmitError ?? formLevelError;
    const fieldError = (key: StringKey | undefined, label: string): string | undefined =>
        controller.submitAttempted && key ? t(key, { label }) : undefined;
    const isReady = controller.status === 'ready' && !!state && !!view && !!formContext;

    const renderBody = (): React.ReactNode => {
        if (!state || !view || !formContext || !errors) {
            return undefined;
        }
        const tableLabel = t('panel.containerLabel');
        return (
            <>
                <LegacyDatabaseSelectField
                    t={t}
                    mode={state.keyspaceMode}
                    newDatabaseId={state.newKeyspaceId}
                    selectedDatabaseId={state.selectedKeyspaceId}
                    databases={formContext.keyspaces}
                    errorMessage={fieldError(errors.newKeyspaceId, t('addDatabase.databaseIdLabel'))}
                    warningMessage={
                        state.keyspaceMode === 'new' && errors.keyspaceIdWarning
                            ? t(errors.keyspaceIdWarning)
                            : undefined
                    }
                    autoFocus={autoFocus}
                    onModeChange={(mode) => dispatch({ type: 'setKeyspaceMode', mode })}
                    onNewDatabaseIdChange={(value) => dispatch({ type: 'setNewKeyspaceId', value })}
                    onSelectDatabase={(keyspaceId) => dispatch({ type: 'selectKeyspace', keyspaceId })}
                    styles={fieldStyles('keyspaceSelect')}
                />

                <TableIdField
                    t={t}
                    keyspaceId={state.keyspaceMode === 'new' ? state.newKeyspaceId : state.selectedKeyspaceId}
                    value={state.tableId}
                    errorMessage={fieldError(errors.tableId, t('addTable.tableIdLabel'))}
                    warningMessage={errors.tableIdWarning && t(errors.tableIdWarning)}
                    onChange={(value) => dispatch({ type: 'setTableId', value })}
                    styles={fieldStyles('tableId')}
                />

                <TableSchemaField
                    t={t}
                    value={state.schemaText}
                    errors={errors.schema}
                    onChange={(value) => dispatch({ type: 'setSchemaText', value })}
                    styles={fieldStyles('schema')}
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
                        resourceLabel={tableLabel}
                        mode={state.throughputMode}
                        value={state.throughputValue}
                        isSharded={true}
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
            testId="legacy-create-table-form"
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
            {isReady && renderBody()}
        </FormFrame>
    );
};
