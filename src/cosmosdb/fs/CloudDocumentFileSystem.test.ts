/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { CloudDocumentFileSystem } from './CloudDocumentFileSystem';

const mocks = vi.hoisted(() => ({
    editor: undefined as vscode.TextEditor | undefined,
    showDocument: vi.fn(),
    confirm: vi.fn(),
    onClose: vi.fn(() => ({ dispose: vi.fn() })),
    refresh: vi.fn(),
}));

vi.mock('../../extensionVariables', () => ({ ext: { state: { notifyChildrenChanged: mocks.refresh } } }));
vi.mock('../../utils/survey', () => ({ promptAfterActionEventually: vi.fn() }));
vi.mock('vscode', async (importOriginal) => {
    const original = await importOriginal<typeof vscode>();

    return {
        ...original,
        // jest-mock-vscode wraps Uri; use the class that actually constructs its URI values for instanceof checks.
        Uri: original.Uri.from({ scheme: 'test' }).constructor,
        window: {
            get activeTextEditor() {
                return mocks.editor;
            },
            showTextDocument: mocks.showDocument,
            showWarningMessage: mocks.confirm,
        },
        workspace: { onDidCloseTextDocument: mocks.onClose },
    };
});

describe('CloudDocumentFileSystem', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.editor = undefined;
        mocks.confirm.mockResolvedValue(undefined);
    });

    async function openDraft() {
        const fs = new CloudDocumentFileSystem();
        const initialText = '{"id":""}';
        const changedText = '{"id":"new-document"}';
        const descriptor = {
            containerLabel: 'private-container',
            upload: vi.fn().mockResolvedValue({
                text: changedText,
                target: { id: 'new-document', rid: 'item-rid', etag: 'etag' },
            }),
        };

        await fs.showDocument(
            descriptor as unknown as Parameters<typeof fs.showDocument>[0],
            { text: initialText },
            'parent',
        );

        const uri = mocks.showDocument.mock.calls[0][0] as vscode.Uri;
        const document = {
            uri,
            version: 1,
            isClosed: false,
            getText: () => changedText,
            save: vi.fn(async () => {
                fs.writeFile(uri, Buffer.from(changedText));

                return true;
            }),
        };

        mocks.editor = { document } as unknown as vscode.TextEditor;

        return { fs, uri, descriptor, document, initialText, changedText };
    }

    it('never uploads or deletes via filesystem methods, even for an open handle', async () => {
        const { fs, uri, descriptor, initialText, changedText } = await openDraft();
        const forgedUri = uri.with({ query: 'container=private-container' });

        expect(uri.query).toBe('');
        expect(uri.toString()).not.toContain('private-container');
        expect(() => fs.readFile(forgedUri)).toThrow();
        expect(() => fs.writeFile(uri, Buffer.from(changedText))).toThrow();
        expect(() => fs.delete()).toThrow();
        expect(Buffer.from(fs.readFile(uri)).toString()).toBe(initialText);
        expect(descriptor.upload).not.toHaveBeenCalled();
    });

    it('only uploads the active buffer after confirmation', async () => {
        const { fs, uri, descriptor, document, changedText } = await openDraft();

        await fs.uploadActiveDocument(uri.with({ path: '/different/item.json' }));
        expect(mocks.confirm).not.toHaveBeenCalled();
        await fs.uploadActiveDocument(uri);
        expect(mocks.confirm).toHaveBeenCalledOnce();
        expect(descriptor.upload).not.toHaveBeenCalled();

        mocks.confirm.mockResolvedValue('Upload to Cloud');
        await fs.uploadActiveDocument(uri);

        expect(descriptor.upload).toHaveBeenCalledTimes(1);
        expect(document.save).toHaveBeenCalledTimes(1);
        expect(Buffer.from(fs.readFile(uri)).toString()).toBe(changedText);
    });

    it('does not upload if the editor changed while the confirmation was open', async () => {
        const { fs, uri, descriptor, document } = await openDraft();
        mocks.confirm.mockImplementation(async () => {
            document.version++;

            return 'Upload to Cloud';
        });

        await fs.uploadActiveDocument(uri);

        expect(mocks.confirm).toHaveBeenCalledOnce();
        expect(descriptor.upload).not.toHaveBeenCalled();
    });
});
