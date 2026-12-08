/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type FormatValues = Record<string, string | number | undefined>;

/** Replaces `{{name}}` placeholders. Unknown placeholders are left untouched. */
export const format = (template: string, values?: FormatValues): string =>
    values
        ? template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) =>
              values[name] === undefined ? match : String(values[name]),
          )
        : template;

/** Returns `base` with every non-empty override applied. */
export const mergeStringTables = <Key extends string>(
    base: Record<Key, string>,
    overrides?: Partial<Record<Key, string>>,
): Record<Key, string> => {
    if (!overrides) {
        return base;
    }
    const merged: Record<Key, string> = { ...base };
    for (const key of Object.keys(overrides) as Key[]) {
        const value = overrides[key];
        if (typeof value === 'string' && value.length > 0) {
            merged[key] = value;
        }
    }
    return merged;
};

export const createTableTranslator = <Key extends string>(
    table: Record<Key, string>,
    overrides?: Partial<Record<Key, string>>,
): ((key: Key, values?: FormatValues) => string) => {
    const merged = mergeStringTables(table, overrides);
    return (key, values) => format(merged[key], values);
};

/**
 * Keys the shared code (service, hooks, shared fields and forms) reads. Every entry's English table must contain all
 * of them, with its own wording (e.g. "database" for `/nosql`, "keyspace" for `/cassandra`); the entries'
 * `Translate` types are then assignable to {@link CoreTranslate}.
 */
export type CoreStringKey =
    | 'addCollection.chooseExistingDatabase'
    | 'addCollection.createNew'
    | 'addCollection.createNewDatabaseAriaLabel'
    | 'addCollection.databaseFieldLabelId'
    | 'addCollection.databaseTooltip'
    | 'addCollection.newDatabaseIdAriaLabel'
    | 'addCollection.newDatabaseIdPlaceholder'
    | 'addCollection.provisionDedicatedThroughput'
    | 'addCollection.provisionDedicatedThroughputTooltip'
    | 'addCollection.useExisting'
    | 'addCollection.useExistingDatabaseAriaLabel'
    | 'addDatabase.collectionsLabelLower'
    | 'addDatabase.databaseIdLabel'
    | 'addDatabase.databaseIdPlaceholder'
    | 'addDatabase.databaseLabelLower'
    | 'addDatabase.databaseTooltip'
    | 'common.cancel'
    | 'common.copy'
    | 'common.learnMore'
    | 'common.ok'
    | 'deleteCollection.confirmPrompt'
    | 'deleteCollection.copyableId'
    | 'deleteCollection.feedbackReason'
    | 'deleteCollection.feedbackTitle'
    | 'deleteCollection.inputMismatch'
    | 'deleteCollection.panelTitle'
    | 'deleteCollection.warningMessage'
    | 'deleteDatabase.confirmPrompt'
    | 'deleteDatabase.copyableId'
    | 'deleteDatabase.feedbackReason'
    | 'deleteDatabase.feedbackTitle'
    | 'deleteDatabase.inputMismatch'
    | 'deleteDatabase.panelTitle'
    | 'deleteDatabase.warningMessage'
    | 'deleteFeedback.characterCount'
    | 'deleteFeedback.limitReached'
    | 'deletePicker.containerLabel'
    | 'deletePicker.containerPlaceholder'
    | 'deletePicker.databaseLabel'
    | 'deletePicker.databasePlaceholder'
    | 'deletePicker.noContainers'
    | 'deletePicker.noDatabases'
    | 'deletePicker.retry'
    | 'operations.aborted'
    | 'operations.accountNotFound'
    | 'operations.armNotConfigured'
    | 'operations.armOperationStatusUnavailable'
    | 'operations.armOperationTimedOut'
    | 'operations.armRequestFailedWithStatus'
    | 'operations.containerAlreadyDeleted'
    | 'operations.createDatabaseError'
    | 'operations.createdDatabase'
    | 'operations.creatingDatabase'
    | 'operations.databaseAlreadyDeleted'
    | 'operations.databaseAlreadyExists'
    | 'operations.dataPlaneNotConfigured'
    | 'operations.deleteContainerError'
    | 'operations.deleteDatabaseError'
    | 'operations.deletedContainer'
    | 'operations.deletedDatabase'
    | 'operations.deleteForbiddenArm'
    | 'operations.deleteForbiddenDataPlane'
    | 'operations.deleteOperationStatusUnavailable'
    | 'operations.deleteOperationTimedOut'
    | 'operations.deleteTargetRequired'
    | 'operations.deletingContainer'
    | 'operations.deletingDatabase'
    | 'operations.operationEndedWithStatus'
    | 'operations.requestTimedOut'
    | 'operations.unsupportedAuthForDelete'
    | 'operations.unsupportedAuthForManagement'
    | 'panel.containerLabel'
    | 'panel.containerLabelPlural'
    | 'panel.databaseLabel'
    | 'panel.information'
    | 'panel.loading'
    | 'setup.autoscaleHelper'
    | 'setup.autoscaleSummary'
    | 'setup.change'
    | 'setup.costAutoscale'
    | 'setup.costManual'
    | 'setup.creating'
    | 'setup.databaseName'
    | 'setup.databaseNamePlaceholder'
    | 'setup.databaseNameTooltip'
    | 'setup.delete'
    | 'setup.deleting'
    | 'setup.done'
    | 'setup.editing'
    | 'setup.manualHelper'
    | 'setup.manualSummary'
    | 'setup.optional'
    | 'setup.recommendedSetup'
    | 'setup.requiredRu'
    | 'setup.resourceToDelete'
    | 'setup.reviewAndCreate'
    | 'setup.sharedThroughputNote'
    | 'setup.sharedThroughputSummary'
    | 'setup.throughputLabel'
    | 'throughput.acknowledgeDaily'
    | 'throughput.acknowledgeMonthly'
    | 'throughput.autoscale'
    | 'throughput.autoscaleDescription'
    | 'throughput.autoscaleHeader'
    | 'throughput.autoscaleTooltip'
    | 'throughput.capacityCalculator'
    | 'throughput.capacityCalculatorPrefix'
    | 'throughput.capExceededError'
    | 'throughput.costDisclaimer'
    | 'throughput.daily'
    | 'throughput.estimatedCost'
    | 'throughput.estimatedMonthlyCost'
    | 'throughput.freeTierExceeded'
    | 'throughput.freeTierUpsellExisting'
    | 'throughput.freeTierUpsellFirst'
    | 'throughput.hourly'
    | 'throughput.manual'
    | 'throughput.manualHeader'
    | 'throughput.maximumRu'
    | 'throughput.minimumRu'
    | 'throughput.minimumRuTooltip'
    | 'throughput.monthly'
    | 'throughput.region'
    | 'throughput.regions'
    | 'throughput.requiredRu'
    | 'throughput.ruTooltip'
    | 'throughput.unlimited'
    | 'throughput.upsellStartingPrice'
    | 'validation.autoscaleInvalid'
    | 'validation.idInvalid'
    | 'validation.idRequired'
    | 'validation.manualStep'
    | 'validation.throughputBelowMinimum';

export type CoreTranslate = (key: CoreStringKey, values?: FormatValues) => string;
