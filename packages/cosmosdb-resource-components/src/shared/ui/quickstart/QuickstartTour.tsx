/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Button,
    makeStyles,
    TeachingPopover,
    TeachingPopoverBody,
    TeachingPopoverHeader,
    TeachingPopoverSurface,
    TeachingPopoverTitle,
    Text,
    tokens,
} from '@fluentui/react-components';
import * as React from 'react';

/** A guided-tour step: what it points at, what to focus when the tour closes on it, and its copy. */
export interface QuickstartTourStep {
    /** Selector of the element the callout points at, resolved within the form. */
    anchor: string;
    /** Selector of the control that receives focus if the tour closes on this step. */
    focus: string;
    title: string;
    description: string;
}

/** The tour chrome, translated by the entry that renders it. */
export interface QuickstartTourLabels {
    header: string;
    back: string;
    next: string;
    gotIt: string;
    stepCount(current: number, total: number): string;
}

export interface QuickstartTourProps {
    labels: QuickstartTourLabels;
    steps: readonly QuickstartTourStep[];
    /** The form element the anchors are resolved within. */
    rootRef: React.RefObject<HTMLElement | null>;
    /** Called on Escape, an outside click or the final "Got it", with the current step's focus selector. */
    onDismiss(focus: string | undefined): void;
}

const useStyles = makeStyles({
    description: { display: 'block', marginTop: tokens.spacingVerticalXS },
    footer: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: tokens.spacingHorizontalM,
        marginTop: tokens.spacingVerticalM,
    },
    actions: { display: 'flex', columnGap: tokens.spacingHorizontalS },
});

/**
 * Quick start walkthrough for a create form (New Container, Add Table): one controlled TeachingPopover whose anchor and copy change
 * per step (Back / Next / Got it). Anchors are re-resolved on every render, so a field that moves or re-mounts is
 * still found. Escape or an outside click dismisses the tour; the form itself is never blocked. The callout is a named
 * dialog (header and step title) described by the step copy, and each step starts on its primary button (Next / Got it)
 * rather than the header's dismiss button.
 */
export const QuickstartTour: React.FunctionComponent<QuickstartTourProps> = ({ labels, steps, rootRef, onDismiss }) => {
    const styles = useStyles();
    const [index, setIndex] = React.useState(0);
    const headerId = React.useId();
    const titleId = React.useId();
    const descriptionId = React.useId();
    const nextRef = React.useRef<HTMLButtonElement>(null);
    // The form's fields commit before effects run; re-render once so the first step resolves an attached anchor.
    const [, setTick] = React.useState(0);
    React.useEffect(() => setTick((tick) => tick + 1), []);

    const step = steps[Math.min(index, steps.length - 1)];
    const target = step ? (rootRef.current?.querySelector<HTMLElement>(step.anchor) ?? null) : null;

    React.useEffect(() => {
        target?.scrollIntoView?.({ block: 'nearest' });
    }, [target]);

    // On open and on every step change (Back unmounts on the first step), focus the primary action. The callout may not
    // be positioned yet, so focusing must not scroll.
    React.useEffect(() => {
        nextRef.current?.focus({ preventScroll: true });
    }, [index, target]);

    if (!step || !target) {
        return null;
    }

    const isLast = index >= steps.length - 1;
    const dismiss = (): void => onDismiss(step.focus);

    return (
        <TeachingPopover
            open
            withArrow
            unstable_disableAutoFocus
            positioning={{ target, position: 'before', align: 'center' }}
            onOpenChange={(_event, data) => {
                if (!data.open) {
                    dismiss();
                }
            }}
        >
            <TeachingPopoverSurface
                data-testid="quickstart-tour"
                aria-labelledby={`${headerId} ${titleId}`}
                aria-describedby={descriptionId}
            >
                <TeachingPopoverHeader>
                    <span id={headerId}>{labels.header}</span>
                </TeachingPopoverHeader>
                <TeachingPopoverBody>
                    <TeachingPopoverTitle id={titleId}>{step.title}</TeachingPopoverTitle>
                    <Text id={descriptionId} className={styles.description}>
                        {step.description}
                    </Text>
                </TeachingPopoverBody>
                <div className={styles.footer}>
                    <Text size={200} data-testid="quickstart-tour-step">
                        {labels.stepCount(index + 1, steps.length)}
                    </Text>
                    <div className={styles.actions}>
                        {index > 0 ? (
                            <Button
                                data-testid="quickstart-tour-back"
                                appearance="secondary"
                                onClick={() => setIndex(index - 1)}
                            >
                                {labels.back}
                            </Button>
                        ) : null}
                        <Button
                            ref={nextRef}
                            data-testid="quickstart-tour-next"
                            appearance="primary"
                            onClick={isLast ? dismiss : () => setIndex(index + 1)}
                        >
                            {isLast ? labels.gotIt : labels.next}
                        </Button>
                    </div>
                </div>
            </TeachingPopoverSurface>
        </TeachingPopover>
    );
};
