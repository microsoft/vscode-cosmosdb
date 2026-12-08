/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    FluentProvider,
    makeStyles,
    teamsHighContrastTheme,
    webDarkTheme,
    webLightTheme,
    type Theme,
} from '@fluentui/react-components';
import * as React from 'react';

/** Playground-only switches shared by every entry: default "Recommended setup" design or legacy, theme and width. */
export interface FormLayoutOptions {
    layout: 'default' | 'legacy';
    theme: 'light' | 'dark' | 'highContrast';
    /** Host panel width in px, or "fill". */
    paneWidth: '360' | '470' | '640' | 'fill';
}

export const defaultFormLayoutOptions: FormLayoutOptions = { layout: 'default', theme: 'light', paneWidth: 'fill' };

export const previewThemes: Record<FormLayoutOptions['theme'], Theme> = {
    light: webLightTheme,
    dark: webDarkTheme,
    highContrast: teamsHighContrastTheme,
};

export const formLayoutChoices: {
    [Key in keyof FormLayoutOptions]: ReadonlyArray<readonly [FormLayoutOptions[Key], string]>;
} = {
    layout: [
        ['default', 'Default (Recommended setup)'],
        ['legacy', 'Legacy (Data Explorer parity)'],
    ],
    theme: [
        ['light', 'Light'],
        ['dark', 'Dark'],
        ['highContrast', 'High contrast'],
    ],
    paneWidth: [
        ['fill', 'Fill'],
        ['360', '360 px'],
        ['470', '470 px (prototype blade)'],
        ['640', '640 px'],
    ],
};

/** Form layout, theme and host panel width selects. */
export const FormLayoutControls = ({
    options,
    onChange,
    children,
}: {
    options: FormLayoutOptions;
    onChange(options: FormLayoutOptions): void;
    /** Extra controls (e.g. the NoSQL Copilot switches). */
    children?: React.ReactNode;
}): React.ReactElement => {
    const select = <Key extends keyof FormLayoutOptions>(key: Key, label: string): React.ReactElement => {
        const choices = formLayoutChoices[key];
        return (
            <label>
                {label}
                <select
                    value={options[key]}
                    onChange={(event) => {
                        const selected = choices.find(([value]) => value === event.target.value);
                        if (selected) {
                            onChange({ ...options, [key]: selected[0] });
                        }
                    }}
                >
                    {choices.map(([value, text]) => (
                        <option key={value} value={value}>
                            {text}
                        </option>
                    ))}
                </select>
            </label>
        );
    };
    return (
        <section className="controls" aria-label="Form layout">
            {select('layout', 'Form layout')}
            {select('theme', 'Theme')}
            {select('paneWidth', 'Host panel width')}
            {children}
        </section>
    );
};

const useFrameStyles = makeStyles({
    frame: {
        height: '760px',
        maxWidth: '100%',
        border: '1px solid #c8c8c8',
        overflow: 'hidden',
        boxSizing: 'border-box',
    },
    provider: { height: '100%' },
});

/** A host panel of the chosen width and theme around a form. */
export const PreviewFrame = ({
    options,
    extraWidth = 0,
    children,
}: {
    options: Pick<FormLayoutOptions, 'theme' | 'paneWidth'>;
    /** Added to a fixed width (e.g. a host that widens its panel for the Copilot pane). */
    extraWidth?: number;
    children: React.ReactNode;
}): React.ReactElement => {
    const classes = useFrameStyles();
    const width = options.paneWidth === 'fill' ? '100%' : `${Number(options.paneWidth) + extraWidth}px`;
    return (
        <div className={classes.frame} style={{ width }}>
            <FluentProvider theme={previewThemes[options.theme]} className={classes.provider}>
                {children}
            </FluentProvider>
        </div>
    );
};
