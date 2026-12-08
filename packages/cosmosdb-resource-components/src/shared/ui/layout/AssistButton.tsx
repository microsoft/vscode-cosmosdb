/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Button,
    makeStyles,
    Menu,
    MenuItem,
    MenuItemLink,
    MenuList,
    MenuPopover,
    MenuTrigger,
    SplitButton,
    Text,
    tokens,
    type MenuButtonProps,
} from '@fluentui/react-components';
import * as React from 'react';
import { testIdProps } from '../shared/testIds.js';
import { useSlotClassNames } from '../styles/StylesProvider.js';
import { type AssistButtonSlot, type AssistButtonStyles } from '../styles/types.js';

export interface AssistMenuItem {
    key: string;
    label: string;
    description?: string;
    icon?: React.ReactElement;
    /** Renders a link item when set. */
    href?: string;
    onClick?(): void;
}

export interface AssistButtonProps {
    label: string;
    icon?: React.ReactElement;
    onClick(): void;
    /** Accessible name of the split button's menu trigger. */
    menuLabel: string;
    /** Without items a plain button is rendered (a split menu that only repeats the primary action adds nothing). */
    items: AssistMenuItem[];
    buttonRef?: React.Ref<HTMLButtonElement>;
    styles?: AssistButtonStyles;
}

const useStyles = makeStyles<AssistButtonSlot>({
    root: { flexShrink: 0, whiteSpace: 'nowrap' },
    menuItem: { alignItems: 'flex-start' },
    itemDescription: { display: 'block', color: tokens.colorNeutralForeground3 },
});

/** "Check with Copilot ▾": a primary assist action with an optional menu of related helpers. */
export const AssistButton: React.FunctionComponent<AssistButtonProps> = ({
    label,
    icon,
    onClick,
    menuLabel,
    items,
    buttonRef,
    styles,
}: AssistButtonProps) => {
    const classes = useSlotClassNames('assistButton', useStyles(), styles);
    if (items.length === 0) {
        return (
            <Button
                data-testid="partition-key-assist"
                className={classes.root}
                icon={icon}
                onClick={onClick}
                ref={buttonRef}
            >
                {label}
            </Button>
        );
    }
    const content = (item: AssistMenuItem): React.ReactNode => (
        <span>
            <Text data-testid="assist-button-text" weight="semibold" block>
                {item.label}
            </Text>
            {item.description && (
                <Text data-testid="assist-button-item-description" size={100} className={classes.itemDescription}>
                    {item.description}
                </Text>
            )}
        </span>
    );
    return (
        <Menu positioning="below-end">
            <MenuTrigger disableButtonEnhancement>
                {(triggerProps: MenuButtonProps) => (
                    <SplitButton
                        data-testid="partition-key-assist-split-button"
                        className={classes.root}
                        icon={icon}
                        menuButton={{
                            ...testIdProps('partition-key-assist-menu-toggle'),
                            ...triggerProps,
                            'aria-label': menuLabel,
                        }}
                        primaryActionButton={{ ...testIdProps('partition-key-assist'), onClick, ref: buttonRef }}
                    >
                        {label}
                    </SplitButton>
                )}
            </MenuTrigger>
            <MenuPopover data-testid="partition-key-assist-menu">
                <MenuList data-testid="partition-key-assist-menu-list">
                    {items.map((item) =>
                        item.href ? (
                            <MenuItemLink
                                data-testid={`partition-key-assist-${item.key}`}
                                key={item.key}
                                href={item.href}
                                icon={item.icon}
                                className={classes.menuItem}
                                onClick={item.onClick}
                            >
                                {content(item)}
                            </MenuItemLink>
                        ) : (
                            <MenuItem
                                data-testid={`partition-key-assist-${item.key}`}
                                key={item.key}
                                icon={item.icon}
                                className={classes.menuItem}
                                onClick={item.onClick}
                            >
                                {content(item)}
                            </MenuItem>
                        ),
                    )}
                </MenuList>
            </MenuPopover>
        </Menu>
    );
};
