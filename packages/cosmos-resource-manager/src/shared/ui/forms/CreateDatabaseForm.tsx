/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* oxlint-disable jsx-a11y/no-autofocus */

import { Link, mergeClasses, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import * as React from 'react';
import { getUpsellMessage, Links } from '../../core/index.js';
import { type CreateDatabaseControllerOf } from '../../hooks/useCreateDatabase.js';
import { NameField } from '../fields/NameField.js';
import { FormSection } from '../layout/FormSection.js';
import { FormFrame } from '../shared/FormFrame.js';
import { getTestId } from '../shared/testIds.js';
import { useFormStyles } from '../styles/formStyles.js';
import { useSetupFormStyles } from '../styles/setupFormStyles.js';
import { combineStyles, useResourceCreatorStyles, useSlotClassNames } from '../styles/StylesProvider.js';
import { type CreateDatabaseFormStyles } from '../styles/types.js';

export interface CreateDatabaseFormProps {
    controller: CreateDatabaseControllerOf;
    /** Shows a Cancel button when supplied (e.g. close the Portal context pane or Data Explorer's side panel). */
    onCancel?(): void;
    /** Focus the name input once the form is ready (Data Explorer's panel does). */
    autoFocus?: boolean;
    /** Class names per slot; `fields.databaseId` is passed to the name field. */
    styles?: CreateDatabaseFormStyles;
}

export interface CreateDatabaseFormBaseProps extends CreateDatabaseFormProps {
    /** Provider entry for this form. */
    component: 'createDatabaseForm' | 'createKeyspaceForm' | 'createMongoDatabaseForm' | 'createGremlinDatabaseForm';
    /** Entry-owned optional fields, rendered inside the package form. */
    children?: React.ReactNode;
}

/**
 * "New Database" / "New Keyspace" form in the "Recommended setup" design: the name with an inline error or warning
 * callout, error and free-tier banners, and a Cancel / Review + create footer. Wording comes from the entry's strings;
 * behaviour from the entry's create-database hook (same as the legacy base).
 */
export const CreateDatabaseFormBase: React.FunctionComponent<CreateDatabaseFormBaseProps> = ({
    controller,
    onCancel,
    autoFocus,
    styles,
    component,
    children,
}: CreateDatabaseFormBaseProps) => {
    const formStyles = useFormStyles();
    const setupStyles = useSetupFormStyles();
    const context = useResourceCreatorStyles();
    const classes = useSlotClassNames(
        component,
        {
            root: formStyles.form,
            body: mergeClasses(formStyles.body, setupStyles.body),
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: formStyles.footer,
            status: formStyles.status,
        },
        styles,
    );
    const inputRef = React.useRef<HTMLInputElement>(null);
    const { t, account } = controller;
    const label = t('setup.databaseName');
    const bannerError = controller.status === 'error' ? controller.loadError?.message : controller.submitError?.message;
    const fieldError =
        controller.submitAttempted && controller.errors.databaseId
            ? { title: t(controller.errors.databaseId, { label }) }
            : undefined;
    const isReady = controller.status === 'ready';

    const submit = (): void => {
        if (isReady && controller.errors.databaseId) {
            inputRef.current?.focus();
        }
        void controller.submit();
    };

    return (
        <FormFrame
            testId={getTestId(component)}
            styles={classes}
            t={t}
            noValidate
            submitLabel={t('setup.reviewAndCreate')}
            executingLabel={t('setup.creating')}
            footerLayout="end"
            submitDisabled={!isReady || controller.isExecuting}
            isExecuting={controller.isExecuting}
            onSubmit={submit}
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
                <FormSection testId="resource-details" divider={false}>
                    <NameField
                        id="database-id"
                        label={label}
                        info={t('setup.databaseNameTooltip')}
                        required
                        placeholder={t('setup.databaseNamePlaceholder')}
                        value={controller.state.databaseId}
                        error={fieldError}
                        warning={controller.idWarning ? { title: controller.idWarning } : undefined}
                        autoFocus={autoFocus}
                        ignorePasswordManagers
                        inputRef={inputRef}
                        onChange={controller.setDatabaseId}
                        styles={combineStyles(context[component]?.fields?.databaseId, styles?.fields?.databaseId)}
                    />
                    {children}
                </FormSection>
            )}
        </FormFrame>
    );
};
