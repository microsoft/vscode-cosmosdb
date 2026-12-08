/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mergeClasses } from '@fluentui/react-components';
import * as React from 'react';
import { type ResourceCreatorStyles, type SlotClassNames } from './types.js';

const StylesContext = React.createContext<ResourceCreatorStyles>({});

export interface ResourceCreatorStylesProviderProps {
    styles: ResourceCreatorStyles;
    children?: React.ReactNode;
}

/**
 * Supplies class names to every package component below it. Precedence, lowest first: package defaults, this
 * provider's component entry (e.g. `throughputField`), this provider's form `fields` entry, then the `styles` prop.
 */
export const ResourceCreatorStylesProvider: React.FunctionComponent<ResourceCreatorStylesProviderProps> = ({
    styles,
    children,
}: ResourceCreatorStylesProviderProps) => <StylesContext.Provider value={styles}>{children}</StylesContext.Provider>;

export const useResourceCreatorStyles = (): ResourceCreatorStyles => React.useContext(StylesContext);

/** Slot names of a component's styles object (nested child-style keys excluded). */
export type SlotsOf<Styles> = Exclude<keyof NonNullable<Styles>, 'fields' | 'stopwordSettings' | 'setupRow'> & string;

type StyleTree = { [key: string]: string | StyleTree | undefined };

/** Merges overrides onto the package defaults, slot by slot; later overrides win. Unknown slots are ignored. */
export const mergeSlotClassNames = <Slot extends string>(
    defaults: Record<Slot, string>,
    ...overrides: Array<SlotClassNames<Slot> | undefined>
): Record<Slot, string> => {
    const merged = {} as Record<Slot, string>;
    for (const slot of Object.keys(defaults) as Slot[]) {
        merged[slot] = mergeClasses(defaults[slot], ...overrides.map((override) => override?.[slot]));
    }
    return merged;
};

/** Combines partial styles objects (including nested child styles); later objects win. */
export const combineStyles = <Styles extends object>(...items: Array<Styles | undefined>): Styles | undefined => {
    const present = items.filter((item): item is Styles => item !== undefined);
    if (present.length <= 1) {
        return present[0];
    }
    const combined: StyleTree = {};
    for (const item of present as StyleTree[]) {
        for (const [key, value] of Object.entries(item)) {
            const current = combined[key];
            if (typeof value === 'string') {
                combined[key] = typeof current === 'string' ? mergeClasses(current, value) : value;
            } else if (value !== undefined) {
                combined[key] = typeof current === 'object' ? combineStyles<StyleTree>(current, value) : value;
            }
        }
    }
    return combined as Styles;
};

/**
 * Resolves a component's class names: `defaults` < provider entry `component` < `styles` (the prop, already combined
 * with any form-level `fields` entry by the parent form).
 */
export const useSlotClassNames = <Component extends keyof ResourceCreatorStyles>(
    component: Component,
    defaults: Record<SlotsOf<ResourceCreatorStyles[Component]>, string>,
    styles: ResourceCreatorStyles[Component] | undefined,
): Record<SlotsOf<ResourceCreatorStyles[Component]>, string> => {
    const context = useResourceCreatorStyles();
    type Slot = SlotsOf<ResourceCreatorStyles[Component]>;
    return mergeSlotClassNames<Slot>(
        defaults,
        context[component] as SlotClassNames<Slot> | undefined,
        styles as SlotClassNames<Slot> | undefined,
    );
};
