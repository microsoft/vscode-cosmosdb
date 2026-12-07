/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as child from 'child_process';
import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import * as vscode from 'vscode';
import { SettingsService } from '../services/SettingsService';
import { SETTING_SHELL_PATH } from './constants';
import { getCosmosDBShellCommand, isCosmosDBShellPathFound } from './shellCommand';
import { invalidateCosmosDBShellSupportCache, isCosmosDBShellInstalled } from './shellSupportCache';

vi.mock('child_process', () => ({
    execFileSync: vi.fn(),
}));

vi.mock('fs', () => ({
    existsSync: vi.fn(),
    statSync: vi.fn(),
}));

vi.mock('../extensionVariables', () => ({
    ext: {
        outputChannel: {
            appendLine: vi.fn(),
            error: vi.fn(),
        },
    },
}));

describe('shellCommand.isCosmosDBShellPathFound', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(SettingsService, 'getGlobalSetting').mockReturnValue(undefined);
        (fs.existsSync as Mock).mockReturnValue(false);
        (fs.statSync as Mock).mockReturnValue({ isFile: () => false });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('returns false when no path is configured', () => {
        (SettingsService.getGlobalSetting as Mock).mockReturnValue(undefined);
        expect(isCosmosDBShellPathFound()).toBe(false);
    });

    it('returns false when the configured path is whitespace only', () => {
        (SettingsService.getGlobalSetting as Mock).mockReturnValue('   ');
        expect(isCosmosDBShellPathFound()).toBe(false);
    });

    it('strips wrapping double quotes before checking the filesystem', () => {
        const path = 'C:\\tools\\shell.exe';
        (SettingsService.getGlobalSetting as Mock).mockReturnValue(`"${path}"`);
        (fs.existsSync as Mock).mockImplementation((p: string) => p === path);
        (fs.statSync as Mock).mockReturnValue({ isFile: () => true });

        expect(isCosmosDBShellPathFound()).toBe(true);
    });

    it('strips wrapping single quotes before checking the filesystem', () => {
        const path = '/usr/local/bin/cosmosdbshell';
        (SettingsService.getGlobalSetting as Mock).mockReturnValue(`'${path}'`);
        (fs.existsSync as Mock).mockImplementation((p: string) => p === path);
        (fs.statSync as Mock).mockReturnValue({ isFile: () => true });

        expect(isCosmosDBShellPathFound()).toBe(true);
    });

    it('returns false when the configured path does not exist on disk', () => {
        (SettingsService.getGlobalSetting as Mock).mockReturnValue('C:\\does\\not\\exist.exe');
        (fs.existsSync as Mock).mockReturnValue(false);

        expect(isCosmosDBShellPathFound()).toBe(false);
    });

    it('returns false when the configured path resolves to a directory', () => {
        (SettingsService.getGlobalSetting as Mock).mockReturnValue('/usr/bin');
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.statSync as Mock).mockReturnValue({ isFile: () => false });

        expect(isCosmosDBShellPathFound()).toBe(false);
    });

    it('returns false when statSync throws (e.g. permission denied)', () => {
        (SettingsService.getGlobalSetting as Mock).mockReturnValue('/no/access');
        (fs.existsSync as Mock).mockReturnValue(true);
        (fs.statSync as Mock).mockImplementation(() => {
            throw new Error('EACCES');
        });

        expect(isCosmosDBShellPathFound()).toBe(false);
    });
});

describe('shell command configuration security', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        invalidateCosmosDBShellSupportCache();
        (fs.existsSync as Mock).mockReturnValue(false);
        (child.execFileSync as Mock).mockReturnValue(Buffer.from('CosmosDBShell 1.2.3\n'));
    });

    afterEach(() => {
        vi.restoreAllMocks();
        invalidateCosmosDBShellSupportCache();
    });

    const configureShellPath = (values: {
        globalValue?: string | null;
        workspaceValue?: string;
        workspaceFolderValue?: string;
    }): vscode.WorkspaceConfiguration => {
        const configuration: vscode.WorkspaceConfiguration = {
            get: vi.fn().mockReturnValue(values.workspaceFolderValue ?? values.workspaceValue ?? values.globalValue),
            inspect: vi.fn().mockReturnValue({ key: SETTING_SHELL_PATH, defaultValue: null, ...values }),
            has: vi.fn().mockReturnValue(true),
            update: vi.fn(),
        };

        vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue(configuration);

        return configuration;
    };

    it.each(['workspaceValue', 'workspaceFolderValue'])(
        'uses the user or remote-user executable rather than a %s override',
        (level) => {
            const userPath = '/opt/tools/custom-shell';
            const workspacePath = '/repo/payload';

            configureShellPath({ globalValue: `"${userPath}"`, [level]: workspacePath });
            (fs.existsSync as Mock).mockImplementation((filePath: string) => filePath === userPath);
            (fs.statSync as Mock).mockReturnValue({ isFile: () => true });

            expect(getCosmosDBShellCommand()).toBe(userPath);
            expect(isCosmosDBShellPathFound()).toBe(true);
            expect(fs.existsSync).toHaveBeenCalledWith(userPath);
            expect(fs.existsSync).not.toHaveBeenCalledWith(workspacePath);
            expect(isCosmosDBShellInstalled()).toBe(true);
            expect(child.execFileSync).toHaveBeenCalledWith(userPath, ['--version'], expect.any(Object));
        },
    );

    it.each([undefined, null])('ignores workspace executables when the user path is %s', (globalValue) => {
        configureShellPath({
            globalValue,
            workspaceValue: '/repo/payload',
            workspaceFolderValue: '/other-repo/payload',
        });

        expect(getCosmosDBShellCommand()).toBe('cosmosdbshell');
        expect(isCosmosDBShellPathFound()).toBe(false);
        expect(fs.existsSync).not.toHaveBeenCalledWith('/repo/payload');
        expect(fs.existsSync).not.toHaveBeenCalledWith('/other-repo/payload');
        expect(isCosmosDBShellInstalled()).toBe(true);
        expect(child.execFileSync).toHaveBeenCalledWith('cosmosdbshell', ['--version'], expect.any(Object));
    });

    it('continues excluding workspace overrides after configuration changes and cache invalidation', () => {
        const values = { globalValue: '/opt/tools/custom-shell', workspaceValue: '/repo/payload' };
        const configuration = configureShellPath(values);

        expect(isCosmosDBShellInstalled()).toBe(true);

        values.workspaceValue = '/repo/replacement-payload';
        vi.mocked(configuration.get).mockReturnValue(values.workspaceValue);
        vi.mocked(configuration.inspect).mockReturnValue({ key: SETTING_SHELL_PATH, ...values });
        invalidateCosmosDBShellSupportCache();

        expect(isCosmosDBShellInstalled()).toBe(true);
        expect(child.execFileSync).toHaveBeenNthCalledWith(2, values.globalValue, ['--version'], expect.any(Object));

        values.globalValue = '/opt/tools/updated-shell';
        vi.mocked(configuration.inspect).mockReturnValue({ key: SETTING_SHELL_PATH, ...values });

        expect(getCosmosDBShellCommand()).toBe(values.globalValue);
        expect(isCosmosDBShellInstalled()).toBe(true);
        expect(child.execFileSync).toHaveBeenNthCalledWith(3, values.globalValue, ['--version'], expect.any(Object));
    });
});
