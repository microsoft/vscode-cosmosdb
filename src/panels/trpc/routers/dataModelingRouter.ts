/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import { homedir } from 'os';
import { extname } from 'path';
import * as vscode from 'vscode';
import { z } from 'zod';
import {
    deployDataModel,
    generateDeploymentTemplate,
    getDeploymentOptions,
} from '../../../commands/dataModeling/deployDataModel';
import {
    DeploymentRequestSchema,
    DownloadDeploymentTemplateInputSchema,
    type DownloadDeploymentTemplateResult,
    GenerateDeploymentTemplateInputSchema,
    getDeploymentTemplateFileName,
    validateDeploymentContainerName,
} from '../../../dataModeling/deploymentModel';
import { ModelingAdvisorSnapshotSchema, WizardStateSchema } from '../../../dataModeling/modelingAdvisorSchema';
import { ModelingTelemetryEventSchema } from '../../../dataModeling/modelingTelemetrySchema';
import { buildRecommendationPrompt } from '../../../dataModeling/recommendationPrompt';
import { ensureAIFeaturesEnabled } from '../../../utils/copilotUtils';
import { confirmChatStopped } from '../../../utils/dialogs/confirmChatStopped';
import { openUrl } from '../../../utils/openUrl';
import { MAX_CONTAINERS } from '../../../webviews/cosmosdb/DataModeling/models';
import { dataModelingProcedure, dataModelingRouter } from '../trpc';

export { buildRecommendationPrompt } from '../../../dataModeling/recommendationPrompt';

type RequestWizardState = z.output<typeof WizardStateSchema>;
// WizardStateSchema's declared input is unknown; retain the complete caller contract at the tRPC boundary.
const RecommendationRequestSchema = z.intersection(
    WizardStateSchema as z.ZodType<RequestWizardState, RequestWizardState>,
    z.object({ requestId: z.string().uuid().optional() }),
);

function ensureModelActive(isModelActive?: () => boolean): void {
    if (isModelActive?.() === false) {
        throw new Error(l10n.t('This data model has been closed or is being replaced. Reopen the Data Modeler.'));
    }
}

// Modeling requests, autosaves, and deployments contain user inputs and AI output. Suppress validation telemetry too.
// The webview presents request/storage failures; deployment helpers also show native VS Code notifications.
const stateProcedure = dataModelingProcedure.use(({ ctx, next }) => {
    if (ctx.actionContext) {
        ctx.actionContext.telemetry.suppressAll = true;
        ctx.actionContext.errorHandling.suppressDisplay = true;
    }
    ensureModelActive(ctx.isModelActive);
    return next();
});

export const dataModelingRouterDef = dataModelingRouter({
    recordTelemetry: stateProcedure.input(ModelingTelemetryEventSchema).mutation(({ ctx, input }) => {
        ctx.modelingTelemetry?.record(input);
    }),
    confirm: stateProcedure
        .input(
            z.object({
                message: z.string().min(1),
                detail: z.string(),
                buttons: z
                    .object({
                        primary: z.string().min(1),
                        // Omit secondary to offer only the primary action plus VS Code's native Cancel.
                        secondary: z.string().min(1).optional(),
                        secondaryIsCloseAffordance: z.boolean().optional(),
                    })
                    .optional(),
            }),
        )
        .mutation(async ({ input }) => {
            const yes = { title: input.buttons?.primary ?? l10n.t('Yes') };
            const no: vscode.MessageItem | undefined =
                input.buttons && !input.buttons.secondary
                    ? undefined
                    : { title: input.buttons?.secondary ?? l10n.t('No') };
            if (no && input.buttons?.secondaryIsCloseAffordance) no.isCloseAffordance = true;
            const choice = await vscode.window.showWarningMessage(
                input.message,
                { modal: true, detail: input.detail },
                ...(no ? [yes, no] : [yes]),
            );
            return choice === yes ? true : no && choice === no ? false : undefined;
        }),
    promptContainerName: stateProcedure
        .input(
            z.object({
                // Names of the other containers; a rename excludes the container being renamed.
                existingNames: z.array(z.string()).max(MAX_CONTAINERS - 1),
                // Present when renaming: prefills the input and allows submitting the unchanged name.
                currentName: z.string().optional(),
            }),
        )
        .mutation(async ({ input }) => {
            const validateInput = (value: string): vscode.InputBoxValidationMessage | undefined => {
                const message = validateDeploymentContainerName(value, input.existingNames);
                return message ? { message, severity: vscode.InputBoxValidationSeverity.Error } : undefined;
            };
            const inputBox = vscode.window.createInputBox();
            const subscriptions: vscode.Disposable[] = [];
            try {
                inputBox.title = input.currentName === undefined ? l10n.t('Add container') : l10n.t('Rename container');
                inputBox.prompt = l10n.t(
                    'Enter a unique container name (1-255 characters). Names cannot start or end with whitespace, contain /, \\, ?, #, %, or control characters, or be "." or "..".',
                );
                inputBox.placeholder = l10n.t('e.g., Orders');
                inputBox.ignoreFocusOut = true;
                if (input.currentName !== undefined) {
                    inputBox.value = input.currentName;
                    inputBox.valueSelection = [0, input.currentName.length];
                }
                // Resolve cancellation as null: the webview transport delivers an undefined result as null anyway.
                return await new Promise<string | null>((resolve) => {
                    subscriptions.push(
                        inputBox.onDidChangeValue((value) => {
                            inputBox.validationMessage = validateInput(value);
                        }),
                        inputBox.onDidAccept(() => {
                            const error = validateInput(inputBox.value);
                            inputBox.validationMessage = error;
                            if (!error) resolve(inputBox.value);
                        }),
                        inputBox.onDidHide(() => resolve(null)),
                    );
                    inputBox.show();
                });
            } finally {
                for (const subscription of subscriptions) {
                    subscription.dispose();
                }
                inputBox.dispose();
            }
        }),
    loadState: stateProcedure.query(async ({ ctx }) => {
        try {
            const state = await ctx.project.loadState();
            ctx.modelingTelemetry?.persistenceLoad(true, state !== null);
            return state;
        } catch (error) {
            ctx.modelingTelemetry?.persistenceLoad(false);
            throw error;
        }
    }),
    saveState: stateProcedure.input(ModelingAdvisorSnapshotSchema).mutation(async ({ ctx, input }) => {
        try {
            ensureModelActive(ctx.isModelActive);
            const databaseId =
                input.databaseId ?? input.deployment?.input.databaseName ?? ctx.getDeploymentDatabaseId?.();
            await ctx.project.saveState(databaseId === undefined ? input : { ...input, databaseId });
            ctx.setDeploymentDatabaseId?.(databaseId);
            ctx.modelingTelemetry?.persistenceSave(true);
        } catch (error) {
            ctx.modelingTelemetry?.persistenceSave(false);
            throw error;
        }
    }),
    getDeploymentOptions: stateProcedure.query(({ ctx }) => getDeploymentOptions(ctx.account)),
    downloadDeploymentTemplate: stateProcedure
        .input(DownloadDeploymentTemplateInputSchema)
        .mutation(async ({ input }): Promise<DownloadDeploymentTemplateResult> => {
            const fileName = getDeploymentTemplateFileName(input.format, input.databaseName);
            const directory = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir());
            const uri = await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.joinPath(directory, fileName),
                title: l10n.t('Download deployment code'),
                saveLabel: l10n.t('Download'),
                filters: { [l10n.t('Deployment code')]: [extname(fileName).slice(1)] },
            });
            if (!uri) return 'cancelled';
            await vscode.workspace.fs.writeFile(uri, Buffer.from(input.template, 'utf-8'));
            return 'saved';
        }),
    generateDeploymentTemplate: stateProcedure
        .input(GenerateDeploymentTemplateInputSchema)
        .query(async ({ ctx, input }) => {
            const started = Date.now();
            try {
                const template = await generateDeploymentTemplate(ctx.account, input);
                ctx.modelingTelemetry?.export(
                    'success',
                    input.format ?? 'bicep',
                    input.databaseMode,
                    Date.now() - started,
                );
                return template;
            } catch (error) {
                ctx.modelingTelemetry?.export(
                    'error',
                    input.format ?? 'bicep',
                    input.databaseMode,
                    Date.now() - started,
                );
                throw error;
            }
        }),
    deploy: stateProcedure.input(DeploymentRequestSchema).mutation(({ ctx, input }) => {
        if (!ctx.actionContext) throw new Error(l10n.t('Reopen the Data Modeler to deploy this model.'));
        return deployDataModel(
            ctx.account,
            input,
            ctx.actionContext,
            ctx.modelingTelemetry ? (result) => ctx.modelingTelemetry?.deployment(result) : undefined,
        );
    }),
    openDataExplorer: stateProcedure
        .input(z.object({ databaseId: z.string().min(1), containerId: z.string().min(1) }))
        .mutation(async ({ ctx }) => {
            const started = Date.now();
            try {
                const metadata = ctx.account.getDeploymentTarget?.();
                if (!metadata) {
                    throw new Error(l10n.t('Reopen the Data Modeler from an Azure account to open Data Explorer.'));
                }
                await openUrl(
                    `${metadata.subscription.environment.portalUrl}/#@${metadata.subscription.tenantId}/resource${metadata.accountId}/DataExplorerBlade`,
                );
                ctx.modelingTelemetry?.openDataExplorer('success', Date.now() - started);
            } catch (error) {
                ctx.modelingTelemetry?.openDataExplorer('error', Date.now() - started);
                throw error;
            }
        }),
    stopWaitingForRecommendation: stateProcedure
        .input(z.object({ requestId: z.string().uuid() }))
        .mutation(async ({ input, ctx }) => {
            if (!(await confirmChatStopped())) return false;
            return ctx.modelingTelemetry?.stopWaiting(input.requestId) ?? true;
        }),
    /**
     * Sends the finished data model to a new Copilot Chat with a prompt
     * asking for the best partition key. Copilot analyzes it and calls the
     * report tool, whose result is streamed back to the Result page.
     */
    requestRecommendation: stateProcedure.input(RecommendationRequestSchema).mutation(async ({ input, ctx }) => {
        await ensureAIFeaturesEnabled();
        if (ctx.actionContext) {
            ctx.actionContext.valuesToMask.push(JSON.stringify(input.dataModel));
        }

        if (
            ctx.modelingTelemetry?.beginRecommendation(
                input.requestId,
                input.dataModel.containers.map((container) => container.entity),
                input,
            ) === false
        ) {
            return;
        }
        try {
            const query = await buildRecommendationPrompt(input, ctx.wizardTabId, input.requestId);
            if (input.requestId && ctx.modelingTelemetry && !ctx.modelingTelemetry.acceptsResponse(input.requestId)) {
                return;
            }
            await vscode.commands.executeCommand('workbench.action.chat.newChat');
            if (input.requestId && ctx.modelingTelemetry && !ctx.modelingTelemetry.acceptsResponse(input.requestId)) {
                return;
            }
            await vscode.commands.executeCommand('workbench.action.chat.open', {
                mode: 'agent',
                query,
            });
        } catch (error) {
            ctx.modelingTelemetry?.recommendationFailed(input.requestId, 'chat');
            throw error;
        }
    }),
});
