/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Link, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { getUpsellMessage, Links } from '../../core/index.js';
import { type CreateDatabaseControllerOf } from '../../hooks/useCreateDatabase.js';
import { FormFrame } from '../shared/FormFrame.js';
import { getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { combineStyles, useResourceCreatorStyles, useSlotClassNames } from '../styles/StylesProvider.js';
import { type LegacyCreateDatabaseFormStyles } from '../styles/types.js';
import { LegacyDatabaseIdField } from './DatabaseIdField.js';

export interface LegacyCreateDatabaseFormProps {
    controller: CreateDatabaseControllerOf;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the database id input once the form is ready (Data Explorer's panel does). */
    autoFocus?: boolean;
    /** Class names per slot; `fields.databaseId` is passed to the database id field. */
    styles?: LegacyCreateDatabaseFormStyles;
}

export interface LegacyCreateDatabaseFormBaseProps extends LegacyCreateDatabaseFormProps {
    /** Provider entry for this form. */
    component:
        | 'legacyCreateDatabaseForm'
        | 'legacyCreateKeyspaceForm'
        | 'legacyCreateMongoDatabaseForm'
        | 'legacyCreateGremlinDatabaseForm';
}

/**
 * Classic (Data Explorer parity) "New Database" / "New Keyspace" form: fields, error and free-tier banners, and the OK
 * / Cancel footer. Wording comes from the entry's strings; behaviour from the entry's create-database hook.
 */
export const LegacyCreateDatabaseFormBase: React.FunctionComponent<LegacyCreateDatabaseFormBaseProps> = ({
    controller,
    onCancel,
    autoFocus,
    styles,
    component,
}: LegacyCreateDatabaseFormBaseProps) => {
    const formStyles = useFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        component,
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
    const { t, account } = controller;
    const label = t('addDatabase.databaseIdLabel');
    const bannerError = controller.status === 'error' ? controller.loadError?.message : controller.submitError?.message;
    const fieldError =
        controller.submitAttempted && controller.errors.databaseId
            ? t(controller.errors.databaseId, { label })
            : undefined;
    const isReady = controller.status === 'ready';

    return (
        <FormFrame
            testId={getTestId(component)}
            styles={classes}
            t={t}
            noValidate
            submitDisabled={!isReady || controller.isExecuting}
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
            {!bannerError && account?.enableFreeTier && (
                <MessageBar data-testid="form-info" intent="info" layout="multiline" className={classes.messageBar}>
                    <MessageBarBody>
                        {getUpsellMessage(t, {
                            serverId: controller.portalEnv,
                            isFreeTier: true,
                            isFirstResourceCreated: !!controller.isFirstResourceCreated,
                            isCollection: true,
                        })}{' '}
                        <Link
                            data-testid="create-database-form-link"
                            href={Links.freeTierInformation}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {t('common.learnMore')}
                        </Link>
                    </MessageBarBody>
                </MessageBar>
            )}
            {isReady && (
                <LegacyDatabaseIdField
                    t={t}
                    value={controller.state.databaseId}
                    errorMessage={fieldError}
                    warningMessage={controller.idWarning}
                    autoFocus={autoFocus}
                    onChange={controller.setDatabaseId}
                    styles={combineStyles(context[component]?.fields?.databaseId, styles?.fields?.databaseId)}
                />
            )}
        </FormFrame>
    );
};
