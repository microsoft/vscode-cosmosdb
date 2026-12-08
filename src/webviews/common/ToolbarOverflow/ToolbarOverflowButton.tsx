/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    makeStyles,
    MenuItem,
    ToolbarButton,
    Tooltip,
    useRestoreFocusSource,
    useRestoreFocusTarget,
    type MenuItemProps,
    type ToolbarButtonProps,
} from '@fluentui/react-components';
import type React from 'react';

const useStyles = makeStyles({
    tooltip: {
        maxWidth: '400px',
    },
});

// Helper function to ensure ariaLabel ends with a stop symbol
const ensureStopSymbol = (text: string): string => {
    text = text.trim();
    // Check if the text already ends with a stop symbol
    if (/[.,!?;:…]$/.test(text)) {
        return text;
    }
    // Add a period if no stop symbol is present
    return text + '.';
};

type ToolbarOverflowButtonProps = {
    ariaLabel: string;
    content: React.ReactNode | string;
    disabled?: boolean;
    icon?: React.ReactElement;
    hotkey?: string;
    onClick: (() => Promise<void> | void) | undefined;
    ref?: React.Ref<HTMLButtonElement | HTMLAnchorElement>;
    showButtonText?: boolean;
    tooltip: string;
    tooltipRelationship?: 'label' | 'description';
    type: 'button' | 'menuitem';
    menuItemProps?: MenuItemProps;
    toolbarButtonProps?: ToolbarButtonProps;
};

export const ToolbarOverflowButton = function ToolbarOverflowButton(props: ToolbarOverflowButtonProps) {
    const classes = useStyles();
    const { ariaLabel, content, disabled, icon, hotkey, onClick, ref, showButtonText, tooltip, type } = props;
    const formattedAriaLabel = ensureStopSymbol(ariaLabel);

    const restoreFocusTargetAttribute = useRestoreFocusTarget();
    const restoreFocusSourceAttribute = useRestoreFocusSource();

    if (type === 'button') {
        return (
            <Tooltip
                content={{ children: tooltip + `${hotkey ? ` (${hotkey})` : ''}`, className: classes.tooltip }}
                relationship={props.tooltipRelationship ?? (showButtonText ? 'description' : 'label')}
                appearance="inverted"
                withArrow
            >
                <ToolbarButton
                    ref={ref}
                    {...props.toolbarButtonProps}
                    onClick={
                        onClick
                            ? () => {
                                  void onClick();
                              }
                            : undefined
                    }
                    aria-label={formattedAriaLabel}
                    aria-keyshortcuts={hotkey}
                    icon={icon}
                    disabled={disabled}
                    {...restoreFocusTargetAttribute}
                >
                    {showButtonText !== false ? content : undefined}
                </ToolbarButton>
            </Tooltip>
        );
    }

    if (type === 'menuitem') {
        return (
            <MenuItem
                {...props.menuItemProps}
                onClick={
                    onClick
                        ? () => {
                              void onClick();
                          }
                        : undefined
                }
                aria-label={formattedAriaLabel}
                secondaryContent={hotkey}
                icon={icon}
                disabled={disabled}
                {...restoreFocusSourceAttribute}
            >
                {content}
            </MenuItem>
        );
    }

    return <></>;
};
