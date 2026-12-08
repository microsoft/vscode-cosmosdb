/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Field, makeStyles, Textarea, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../../../shared/ui/shared/testIds.js';
import { useSlotClassNames } from '../../../shared/ui/styles/StylesProvider.js';
import { type TableSchemaFieldSlot, type TableSchemaFieldStyles } from '../../../shared/ui/styles/types.js';
import { type CqlSchemaError, type Translate } from '../../core/index.js';

export interface TableSchemaFieldProps {
    t: Translate;
    /** Column definitions, everything after `CREATE TABLE ks.t`. */
    value: string;
    /** ARM path only (the Data Explorer proxy path sends the text as typed and reports service errors). */
    errors?: CqlSchemaError[];
    onChange(value: string): void;
    styles?: TableSchemaFieldStyles;
}

const useStyles = makeStyles({
    root: { display: 'flex', flexDirection: 'column' },
    textarea: { fontFamily: tokens.fontFamilyMonospace },
});

/** The CQL column definitions textarea of Data Explorer's Add Table panel (`#editor-area`, 5 rows). */
export const TableSchemaField: React.FunctionComponent<TableSchemaFieldProps> = ({
    t,
    value,
    errors = [],
    onChange,
    styles,
}: TableSchemaFieldProps) => {
    const local = useStyles();
    const defaults: Record<TableSchemaFieldSlot, string> = { root: local.root, textarea: local.textarea };
    const classes = useSlotClassNames('tableSchemaField', defaults, styles);
    const message = errors.map((error) => t(error.key, error.values)).join(' ');
    return (
        <Field
            data-testid={`editor-area-field`}
            className={classes.root}
            validationState={errors.length > 0 ? 'error' : 'none'}
            validationMessage={message || undefined}
        >
            <Textarea
                textarea={{ ...testIdProps('editor-area') }}
                id="editor-area"
                className={classes.textarea}
                rows={5}
                resize="vertical"
                aria-label={t('addTable.schemaAriaLabel')}
                value={value}
                onChange={(_event, data) => onChange(data.value)}
            />
        </Field>
    );
};
