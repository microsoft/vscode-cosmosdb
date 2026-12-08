/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Button,
    Menu,
    MenuList,
    MenuPopover,
    MenuTrigger,
    Overflow,
    OverflowItem,
    tokens,
    Toolbar,
    type ToolbarProps,
    useOverflowMenu,
} from '@fluentui/react-components';
import { MoreHorizontalFilled } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import { ToolbarOverflowDivider } from '../../../common/ToolbarOverflow/ToolbarOverflowDivider';
import { ToolbarOverflowMenuDivider } from '../../../common/ToolbarOverflow/ToolbarOverflowMenuDivider';
import { ToolbarOverflowMenuItem } from '../../../common/ToolbarOverflow/ToolbarOverflowMenuItem';
import { useQuickStartEnabled } from '../quickStart/quickStartContext';
import { useQueryEditorState } from '../state/QueryEditorContext';
import { AIButton } from './AIButton';
import { CancelQueryButton } from './CancelQueryButton';
import { ConnectionButton } from './ConnectionButton';
import { DiagnoseConnectionButton } from './DiagnoseConnectionButton';
import { DuplicateTabButton } from './DuplicateTabButton';
import { LearnButton } from './LearnButton';
import { OpenFileButton } from './OpenFileButton';
import { ProvideFeedbackButton } from './ProvideFeedbackButton';
import { QuickStartButton } from './QuickStartButton';
import { RunQueryButton } from './RunQueryButton';
import { SaveToFileButton } from './SaveToFileButton';
import { SchemaButton } from './SchemaButton';

const OverflowMenu = () => {
    const { ref, isOverflowing } = useOverflowMenu<HTMLButtonElement>();
    const state = useQueryEditorState();
    const quickStartEnabled = useQuickStartEnabled();

    if (!isOverflowing) {
        return null;
    }

    return (
        <Menu>
            <MenuTrigger disableButtonEnhancement>
                <Button
                    ref={ref}
                    icon={<MoreHorizontalFilled fontSize={20} />}
                    aria-label={l10n.t('More items')}
                    appearance="subtle"
                />
            </MenuTrigger>

            <MenuPopover>
                <MenuList>
                    <ToolbarOverflowMenuItem id="1">
                        <RunQueryButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    <ToolbarOverflowMenuItem id="2">
                        <CancelQueryButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    <ToolbarOverflowMenuDivider id="1" />
                    {state.isAIFeaturesEnabled && (
                        <ToolbarOverflowMenuItem id="3">
                            <AIButton type={'menuitem'} />
                        </ToolbarOverflowMenuItem>
                    )}
                    <ToolbarOverflowMenuItem id="4">
                        <OpenFileButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    <ToolbarOverflowMenuItem id="5">
                        <SaveToFileButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    <ToolbarOverflowMenuItem id="6">
                        <DuplicateTabButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    <ToolbarOverflowMenuItem id="7">
                        <LearnButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    <ToolbarOverflowMenuItem id="8">
                        <SchemaButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    {quickStartEnabled && (
                        <ToolbarOverflowMenuItem id="11">
                            <QuickStartButton type={'menuitem'} />
                        </ToolbarOverflowMenuItem>
                    )}
                    {state.isSurveyCandidate && (
                        <ToolbarOverflowMenuItem id="9">
                            <ProvideFeedbackButton type={'menuitem'} />
                        </ToolbarOverflowMenuItem>
                    )}
                    <ToolbarOverflowMenuDivider id="2" />
                    <ToolbarOverflowMenuItem id="10">
                        <ConnectionButton type={'menuitem'} />
                    </ToolbarOverflowMenuItem>
                    {state.isConnectionDiagnosticsEnabled && (
                        <ToolbarOverflowMenuItem id="12">
                            <DiagnoseConnectionButton type="menuitem" />
                        </ToolbarOverflowMenuItem>
                    )}
                </MenuList>
            </MenuPopover>
        </Menu>
    );
};

export const QueryToolbarOverflow = (props: Partial<ToolbarProps>) => {
    const state = useQueryEditorState();
    const quickStartEnabled = useQuickStartEnabled();
    return (
        <Overflow padding={40}>
            <Toolbar aria-label={l10n.t('Default')} size={'small'} {...props}>
                <OverflowItem id={'1'} groupId={'1'}>
                    <RunQueryButton type={'button'} />
                </OverflowItem>
                <OverflowItem id={'2'} groupId={'1'}>
                    <CancelQueryButton type={'button'} />
                </OverflowItem>
                <ToolbarOverflowDivider groupId="1" />
                {state.isAIFeaturesEnabled && (
                    <OverflowItem id={'3'} groupId={'2'}>
                        <AIButton type={'button'} />
                    </OverflowItem>
                )}
                <OverflowItem id={'4'} groupId={'2'}>
                    <OpenFileButton type={'button'} />
                </OverflowItem>
                <OverflowItem id={'5'} groupId={'2'}>
                    <SaveToFileButton type={'button'} />
                </OverflowItem>
                <OverflowItem id={'6'} groupId={'2'}>
                    <DuplicateTabButton type={'button'} />
                </OverflowItem>
                <OverflowItem id={'7'} groupId={'2'}>
                    <LearnButton type={'button'} />
                </OverflowItem>
                <OverflowItem id={'8'} groupId={'2'}>
                    <SchemaButton type={'button'} />
                </OverflowItem>
                {quickStartEnabled && (
                    <OverflowItem id={'11'} groupId={'2'}>
                        <QuickStartButton type={'button'} />
                    </OverflowItem>
                )}
                {state.isSurveyCandidate && (
                    <OverflowItem id={'9'} groupId={'2'}>
                        <ProvideFeedbackButton type={'button'} />
                    </OverflowItem>
                )}
                <ToolbarOverflowDivider groupId="2" />
                <OverflowItem id={'10'} groupId={'3'}>
                    <ConnectionButton type={'button'} />
                </OverflowItem>
                {state.isConnectionDiagnosticsEnabled && (
                    <OverflowItem id="12">
                        {/* Overflow measures the item width, including padding but not gap or margin. */}
                        <div style={{ paddingInlineStart: tokens.spacingHorizontalS }}>
                            <DiagnoseConnectionButton type="button" />
                        </div>
                    </OverflowItem>
                )}
                <OverflowMenu />
            </Toolbar>
        </Overflow>
    );
};
