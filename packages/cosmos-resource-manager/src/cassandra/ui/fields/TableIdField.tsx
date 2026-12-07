/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Field, Input, Label, Link, makeStyles, Text, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useFormStyles } from '../../../shared/ui/styles/formStyles.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type TableIdFieldSlot, type TableIdFieldStyles } from '../../../shared/ui/styles/types.js';
import { CassandraLinks, type Translate } from '../../core/index.js';

export interface TableIdFieldProps {
    t: Translate;
    /** Shown in the read-only `CREATE TABLE {keyspace}.` prefix. */
    keyspaceId: string;
    value: string;
    errorMessage?: string;
    /** Non-blocking note (e.g. the id is not a conventional CQL name). */
    warningMessage?: string;
    onChange(value: string): void;
    styles?: TableIdFieldStyles;
}

const useStyles = makeStyles({
    row: {
        display: 'flex',
        alignItems: 'center',
        columnGap: tokens.spacingHorizontalXS,
        flexWrap: 'wrap',
    },
    prefix: {
        fontFamily: tokens.fontFamilyMonospace,
    },
    input: {
        width: '150px',
    },
});

/** "Enter CQL command to create the table." with the `CREATE TABLE {keyspace}.` prefix and the table id input. */
export const TableIdField: React.FunctionComponent<TableIdFieldProps> = ({
    t,
    keyspaceId,
    value,
    errorMessage,
    warningMessage,
    onChange,
    styles,
}: TableIdFieldProps) => {
    const formStyles = useFormStyles();
    const local = useStyles();
    const defaults: Record<TableIdFieldSlot, string> = {
        root: formStyles.labelledField,
        header: '',
        row: local.row,
        prefix: local.prefix,
        input: local.input,
    };
    const classes = useSlotClassNames('tableIdField', defaults, styles);
    const message = errorMessage ?? warningMessage;
    return (
        <div data-testid="table-id-field-div" className={classes.root}>
            <Label required htmlFor="cassandra-table-id" className={classes.header}>
                {t('addTable.tableIdHeader')}{' '}
                <Link
                    data-testid="table-id-field-link"
                    inline
                    href={CassandraLinks.createTable}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    {t('common.learnMore')}
                </Link>
            </Label>
            <Field
                data-testid="table-id-field-field"
                validationState={errorMessage ? 'error' : warningMessage ? 'warning' : 'none'}
                validationMessage={message}
            >
                <div className={classes.row}>
                    <Text data-testid="table-id-field-prefix" size={200} className={classes.prefix}>
                        {t('addTable.createTablePrefix', { keyspaceId })}
                    </Text>
                    <Input
                        input={{ ...testIdProps('cassandra-table-id') }}
                        id="cassandra-table-id"
                        className={classes.input}
                        appearance="underline"
                        autoComplete="off"
                        required
                        aria-label={t('addTable.tableIdAriaLabel')}
                        placeholder={t('addTable.tableIdPlaceholder')}
                        value={value}
                        onChange={(_event, data) => onChange(data.value)}
                    />
                </div>
            </Field>
        </div>
    );
};
