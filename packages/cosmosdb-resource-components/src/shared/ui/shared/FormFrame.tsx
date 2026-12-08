/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button, makeStyles, mergeClasses, Spinner, tokens } from '@fluentui/react-components';
import * as React from 'react';
import { type CoreTranslate } from '../../core/index.js';
import { useFormStyles } from '../styles/formStyles.js';
import { mergeSlotClassNames } from '../styles/StylesProvider.js';
import { type FormChromeSlot, type FormFrameStyles } from '../styles/types.js';
import { PackageIdentifierBanner } from './PackageIdentifierBanner.js';

export interface FormFrameProps {
    /** Stable E2E selector for the form root; scope field and action selectors to this form. */
    testId?: string;
    t: CoreTranslate;
    /** False keeps native validation (the delete forms' `required` confirmation input, as in Data Explorer). */
    noValidate: boolean;
    submitDisabled: boolean;
    isExecuting: boolean;
    onSubmit(): void;
    /** Shows a Cancel button when supplied. */
    onCancel?(): void;
    /** Submit button text (default "OK"; the New Container form uses "Review + create"). */
    submitLabel?: string;
    /**
     * Visible text next to the progress spinner while the submit runs (e.g. "Creating…"), also announced to screen
     * readers. Without it the spinner has no text and screen readers hear "Loading", as in Data Explorer's panels.
     */
    executingLabel?: string;
    /**
     * `"start"` (default): OK then Cancel, left-aligned, as in Data Explorer's panels. `"end"`: Cancel then the submit
     * button, right-aligned on a raised footer, as in the New Container design.
     */
    footerLayout?: 'start' | 'end';
    /** Class names per slot (`messageBar` styles the package banner; `spinner` is not used by the frame itself). */
    styles?: FormFrameStyles;
    children?: React.ReactNode;
}

const useEndFooterStyles = makeStyles({
    footer: {
        justifyContent: 'flex-end',
        paddingBottom: tokens.spacingVerticalM,
        paddingLeft: tokens.spacingHorizontalL,
        paddingRight: tokens.spacingHorizontalL,
        backgroundColor: tokens.colorNeutralBackground2,
    },
});

const useSubmitStyles = makeStyles({
    /**
     * Fluent's Button animates `background`, `border` and `color` for `durationFaster`. When the submit button turns
     * from disabled (the form is loading, or a delete is not confirmed yet) to enabled, the first frames of that
     * animation paint the now-enabled button in the disabled colors (`colorNeutralForegroundDisabled` on
     * `colorNeutralBackgroundDisabled`, about 1.5:1), which fails WCAG 1.4.3 and is what axe reports. The submit button
     * therefore switches straight to its enabled (or disabled) colors; its tokens are unchanged.
     */
    submit: {
        transitionProperty: 'none',
    },
});

/**
 * The `<form>` shared by every form: scrollable body, OK / Cancel footer and a screen-reader progress status. Hosts
 * that compose their own form from the exported fields can reuse it.
 */
export const FormFrame: React.FunctionComponent<FormFrameProps> = ({
    testId = 'resource-form',
    t,
    noValidate,
    submitDisabled,
    isExecuting,
    onSubmit,
    onCancel,
    submitLabel,
    executingLabel,
    footerLayout = 'start',
    styles,
    children,
}: FormFrameProps) => {
    const formStyles = useFormStyles();
    const endFooter = useEndFooterStyles();
    const submitStyles = useSubmitStyles();
    const isEnd = footerLayout === 'end';
    const classes = mergeSlotClassNames<FormChromeSlot>(
        {
            root: formStyles.form,
            body: formStyles.body,
            messageBar: formStyles.messageBar,
            spinner: formStyles.spinner,
            footer: isEnd ? mergeClasses(formStyles.footer, endFooter.footer) : formStyles.footer,
            status: formStyles.status,
        },
        styles,
    );
    const submitButton = (
        <Button
            data-testid="form-submit"
            appearance="primary"
            type="submit"
            className={submitStyles.submit}
            // While the submit runs the button stays focusable (`aria-disabled`): a natively disabled button drops the
            // focus of a user who just activated it to `<body>`, outside the host's modal surface, where its Escape key
            // and focus trap no longer apply (Fluent's focus restorer then moves keyboard users to the surface opener).
            // `onSubmit` below ignores the activations a focusable button still lets through.
            disabled={submitDisabled && !isExecuting}
            disabledFocusable={isExecuting}
            // Data Explorer's Playwright helper (`whilePanelOpen`) finds the OK button by this hook.
            data-test="Panel/OkButton"
        >
            {submitLabel ?? t('common.ok')}
        </Button>
    );
    // The live status below announces the progress, so the spinner's own label is not announced again.
    const spinner = <Spinner data-testid="form-progress" size="tiny" label={executingLabel} aria-hidden={true} />;
    const cancelButton = onCancel && (
        <Button data-testid="form-cancel" type="button" onClick={onCancel} disabled={isExecuting}>
            {t('common.cancel')}
        </Button>
    );
    return (
        <form
            data-testid={testId}
            className={classes.root}
            noValidate={noValidate}
            onSubmit={(event) => {
                event.preventDefault();
                // The executing submit button is focusable rather than disabled, so a click on it or Enter in a field still
                // submits the form natively; only one operation runs at a time.
                if (isExecuting) {
                    return;
                }
                onSubmit();
            }}
        >
            <div className={classes.body}>
                <PackageIdentifierBanner className={classes.messageBar} />
                {children}
            </div>
            <div className={classes.footer}>
                {isEnd && isExecuting && spinner}
                {isEnd ? cancelButton : submitButton}
                {isEnd ? submitButton : cancelButton}
                {!isEnd && isExecuting && spinner}
            </div>
            <span data-testid="form-frame-status" aria-live="polite" aria-atomic="true" className={classes.status}>
                {isExecuting ? (executingLabel ?? t('panel.loading')) : ''}
            </span>
        </form>
    );
};
