/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { makeStyles, tokens, useId } from '@fluentui/react-components';
import * as React from 'react';
import { SetupRow } from '../../../shared/ui/layout/SetupCard.js';
import { ValidationCallout } from '../../../shared/ui/layout/ValidationCallout.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import {
    type TableIdFieldStyles,
    type TableSchemaFieldStyles,
    type TableSchemaSetupRowSlot,
    type TableSchemaSetupRowStyles,
} from '../../../shared/ui/styles/types.js';
import { type CqlSchemaError, type Translate } from '../../core/index.js';
import { TableIdField } from './TableIdField.js';
import { TableSchemaField } from './TableSchemaField.js';

export interface TableSchemaSetupRowProps {
    t: Translate;
    /** Shown in the read-only `CREATE TABLE {keyspace}.` prefix. */
    keyspaceId: string;
    tableId: string;
    tableIdError?: string;
    /** Non-blocking note (e.g. the id is not a conventional CQL name). */
    tableIdWarning?: string;
    onTableIdChange(value: string): void;
    /** Column definitions, everything after `CREATE TABLE ks.t`. */
    schemaText: string;
    /** ARM path only: the parse errors, listed under the column definitions. */
    schemaErrors?: CqlSchemaError[];
    onSchemaTextChange(value: string): void;
    /** Shown in an error callout under the column definitions (e.g. "Fix the table schema before creating the table."). */
    error?: string;
    styles?: TableSchemaSetupRowStyles;
    tableIdStyles?: TableIdFieldStyles;
    schemaStyles?: TableSchemaFieldStyles;
}

const useStyles = makeStyles<TableSchemaSetupRowSlot>({
    root: { display: 'flex', flexDirection: 'column', rowGap: tokens.spacingVerticalS, minWidth: 0 },
});

/**
 * The Add Table form's always-open "Schema" row: Data Explorer's `CREATE TABLE {keyspace}.` + table id control and the
 * column definitions textarea, both unchanged ({@link TableIdField}, {@link TableSchemaField}), plus an error callout.
 */
export const TableSchemaSetupRow: React.FunctionComponent<TableSchemaSetupRowProps> = ({
    t,
    keyspaceId,
    tableId,
    tableIdError,
    tableIdWarning,
    onTableIdChange,
    schemaText,
    schemaErrors,
    onSchemaTextChange,
    error,
    styles,
    tableIdStyles,
    schemaStyles,
}: TableSchemaSetupRowProps) => {
    const classes = useSlotClassNames('tableSchemaSetupRow', useStyles(), styles);
    const editorId = useId('table-schema-editor');
    return (
        <SetupRow
            testId="table-schema-setup-row"
            label={t('createTable.schemaLabel')}
            editorId={editorId}
            alwaysOpen
            styles={styles?.setupRow}
        >
            <div data-testid="table-schema-setup-row-div" className={classes.root}>
                <TableIdField
                    t={t}
                    keyspaceId={keyspaceId}
                    value={tableId}
                    errorMessage={tableIdError}
                    warningMessage={tableIdWarning}
                    onChange={onTableIdChange}
                    styles={tableIdStyles}
                />
                <TableSchemaField
                    t={t}
                    value={schemaText}
                    errors={schemaErrors}
                    onChange={onSchemaTextChange}
                    styles={schemaStyles}
                />
                {error && (
                    <ValidationCallout
                        testId="table-schema-setup-row-validation-callout"
                        severity="error"
                        title={error}
                    />
                )}
            </div>
        </SetupRow>
    );
};
