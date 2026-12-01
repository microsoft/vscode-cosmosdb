/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import { ext } from '../../extensionVariables';
import { promptAfterActionEventually } from '../../utils/survey';
import { ExperienceKind, UsageImpact } from '../../utils/surveyTypes';
import { type DocumentFileDescriptor, type DocumentFileSnapshot } from './DocumentFileDescriptor';

type OpenDocument = {
    descriptor: DocumentFileDescriptor;
    snapshot: DocumentFileSnapshot;
    text: string;
    persistedText: string;
    ctime: number;
    mtime: number;
    parentId: string;
    busy: boolean;
};

/** The provider only exposes in-memory buffers; no filesystem method mutates a cloud resource. */
export class CloudDocumentFileSystem implements vscode.FileSystemProvider, vscode.Disposable {
    public static readonly scheme = 'cosmosdb-document';
    private readonly files = new Map<string, OpenDocument>();
    public readonly onDidChangeFile = (): vscode.Disposable => this.watch();
    private readonly onDidClose = vscode.workspace.onDidCloseTextDocument((document) => {
        this.files.delete(document.uri.toString());
    });

    public dispose(): void {
        this.onDidClose.dispose();
        this.files.clear();
    }

    public async showDocument(
        descriptor: DocumentFileDescriptor,
        snapshot: DocumentFileSnapshot,
        parentId: string,
    ): Promise<void> {
        const name = snapshot.target ? 'item.json' : 'new-item.json';
        const uri = vscode.Uri.from({ scheme: CloudDocumentFileSystem.scheme, path: `/${randomUUID()}/${name}` });
        const now = Date.now();

        this.files.set(uri.toString(), {
            descriptor,
            snapshot,
            text: snapshot.text,
            persistedText: snapshot.text,
            parentId,
            ctime: now,
            mtime: now,
            busy: false,
        });

        try {
            await vscode.window.showTextDocument(uri, { preview: false });
        } catch (error) {
            this.files.delete(uri.toString());
            throw error;
        }
    }

    public async uploadActiveDocument(uri?: vscode.Uri): Promise<void> {
        await this.withActiveDocument(uri, async (editor, entry) => {
            const { document } = editor;
            const text = document.getText();
            const version = document.version;
            const target = entry.snapshot.target;

            if (target && text === entry.text) {
                await document.save();
                return;
            }

            const upload = l10n.t('Upload to Cloud');
            const container = entry.descriptor.containerLabel;
            const message = target
                ? l10n.t('Replace item "{id}" in {container}?', { id: target.id, container })
                : l10n.t('Create an item in {container}?', { container });
            const detail =
                target?.partitionKey !== undefined
                    ? l10n.t('Partition key: {value}', { value: JSON.stringify(target.partitionKey) })
                    : undefined;
            const confirmed = await vscode.window.showWarningMessage(message, { modal: true, detail }, upload);

            if (confirmed !== upload || !this.isCurrent(editor, version)) {
                return;
            }

            entry.snapshot = await entry.descriptor.upload(entry.snapshot, text);
            entry.text = text;

            ext.state.notifyChildrenChanged(entry.parentId);
            void promptAfterActionEventually(ExperienceKind.NoSQL, UsageImpact.Medium, 'writeFile');

            if (this.isCurrent(editor, version)) {
                await document.save();
            }
        });
    }

    public async reloadActiveDocument(uri?: vscode.Uri): Promise<void> {
        await this.withActiveDocument(uri, async (editor, entry) => {
            const { document } = editor;
            const version = document.version;

            if (document.isDirty || document.getText() !== entry.text) {
                const discard = l10n.t('Discard Changes');
                const response = await vscode.window.showWarningMessage(
                    l10n.t('Discard the changes in this JSON editor?'),
                    { modal: true },
                    discard,
                );

                if (response !== discard || !this.isCurrent(editor, version)) {
                    return;
                }
            }

            const latest = await entry.descriptor.reload(entry.snapshot);

            if (!this.isCurrent(editor, version)) {
                return;
            }

            const text = latest.text.replaceAll('\n', document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n');
            if (text !== document.getText()) {
                const end = document.lineAt(document.lineCount - 1).range.end;
                const replaced = await editor.edit((edit) =>
                    edit.replace(new vscode.Range(0, 0, end.line, end.character), text),
                );

                if (!replaced) {
                    return;
                }
            }

            entry.snapshot = latest;
            entry.text = text;
            if (document.getText() === text) {
                await document.save();
            }
        });
    }

    public watch(): vscode.Disposable {
        return new vscode.Disposable(() => {});
    }

    public stat(uri: vscode.Uri): vscode.FileStat {
        const { ctime, mtime, persistedText } = this.getFile(uri);

        return { type: vscode.FileType.File, ctime, mtime, size: Buffer.byteLength(persistedText) };
    }

    public readFile(uri: vscode.Uri): Uint8Array {
        return Buffer.from(this.getFile(uri).persistedText);
    }

    public writeFile(uri: vscode.Uri, content: Uint8Array): void {
        const file = this.getFile(uri);
        const text = Buffer.from(content)
            .toString('utf8')
            .replace(/^\uFEFF/, '');

        // Keep unuploaded changes dirty, including on Auto Save. Once uploaded, VS Code can save the matching bytes.
        if (text !== file.text) {
            throw vscode.FileSystemError.NoPermissions(l10n.t('Use Upload to Cloud to save changes to this item.'));
        }

        if (file.persistedText !== text) {
            file.persistedText = text;
            file.mtime = Math.max(Date.now(), file.mtime + 1);
        }
    }

    public readDirectory(): never {
        throw vscode.FileSystemError.NoPermissions();
    }

    public createDirectory(): never {
        throw vscode.FileSystemError.NoPermissions();
    }

    public delete(): never {
        throw vscode.FileSystemError.NoPermissions();
    }

    public rename(): never {
        throw vscode.FileSystemError.NoPermissions();
    }

    private getFile(uri: vscode.Uri): OpenDocument {
        const file = this.files.get(uri.toString());

        if (!file) {
            throw vscode.FileSystemError.FileNotFound();
        }

        return file;
    }

    private isCurrent(editor: vscode.TextEditor, version: number): boolean {
        const { document } = editor;
        return vscode.window.activeTextEditor === editor && !document.isClosed && document.version === version;
    }

    private async withActiveDocument(
        uri: vscode.Uri | undefined,
        operation: (editor: vscode.TextEditor, file: OpenDocument) => Promise<void>,
    ): Promise<void> {
        const editor = vscode.window.activeTextEditor;
        const key = editor?.document.uri.toString();
        const file = key ? this.files.get(key) : undefined;

        const matchesEditor = uri === undefined || (uri instanceof vscode.Uri && uri.toString() === key);
        if (!editor || !file || file.busy || !matchesEditor) {
            return;
        }

        file.busy = true;
        try {
            await operation(editor, file);
        } finally {
            file.busy = false;
        }
    }
}
