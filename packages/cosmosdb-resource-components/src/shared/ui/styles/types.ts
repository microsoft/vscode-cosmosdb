/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Stylesheet contract for the package's Fluent UI v9 components.
 *
 * Every component accepts a `styles` object whose values are class names, keyed by the component's slots. Create
 * them in the host with `makeStyles` from the same `@fluentui/react-components` the package resolves, so Griffel's
 * `mergeClasses` can resolve conflicts (the host's class wins over the package default). Forms pass the matching
 * `fields.*` entry down to each field they render.
 */
export type SlotClassNames<Slot extends string> = Partial<Record<Slot, string>>;

/** Slots shared by every form: the `<form>`, its scrollable body, banners, the footer and the screen-reader status. */
export type FormChromeSlot = 'root' | 'body' | 'messageBar' | 'spinner' | 'footer' | 'status';
export type FormFrameStyles = SlotClassNames<FormChromeSlot>;

export type IndexingFieldSlot = 'root';
export type IndexingFieldStyles = SlotClassNames<IndexingFieldSlot>;

export type LegacySdkFieldSlot = 'root';
export type LegacySdkFieldStyles = SlotClassNames<LegacySdkFieldSlot>;

export type VectorPolicyFieldSlot =
    | 'root'
    | 'entry'
    | 'header'
    | 'indexOptions'
    | 'dropdown'
    | 'addButton'
    | 'infoField';
export type VectorPolicyFieldStyles = SlotClassNames<VectorPolicyFieldSlot>;

export type StopwordSettingsSlot =
    | 'root'
    | 'heading'
    | 'introduction'
    | 'presetDropdown'
    | 'wordLists'
    | 'wordField'
    | 'wordTextarea'
    | 'hint'
    | 'error';
export type StopwordSettingsStyles = SlotClassNames<StopwordSettingsSlot>;

export type FullTextPolicyFieldSlot =
    | 'root'
    | 'defaultLanguage'
    | 'dropdown'
    | 'pathInput'
    | 'pathsHeading'
    | 'pathSection'
    | 'pathHeaderRow'
    | 'pathHeader'
    | 'pathHeaderButton'
    | 'pathIdentity'
    | 'pathName'
    | 'pathStatus'
    | 'pathError'
    | 'pathPanel'
    | 'pathFields'
    | 'inheritDescription'
    | 'addButton';
export type FullTextPolicyFieldStyles = SlotClassNames<FullTextPolicyFieldSlot> & {
    /** Passed to the default and per-path stopword editors. */
    stopwordSettings?: StopwordSettingsStyles;
};

export type ResourcePickerFieldSlot = 'root' | 'spinner' | 'dropdown';
export type ResourcePickerFieldStyles = SlotClassNames<ResourcePickerFieldSlot>;

export type DeleteFeedbackFieldSlot = 'root' | 'textarea';
export type DeleteFeedbackFieldStyles = SlotClassNames<DeleteFeedbackFieldSlot>;

// Layout primitives (the "Recommended setup" design)
export type FormSectionSlot = 'root' | 'title';
export type FormSectionStyles = SlotClassNames<FormSectionSlot>;

export type SetupCardSlot = 'root';
export type SetupCardStyles = SlotClassNames<SetupCardSlot>;

export type SetupRowSlot = 'root' | 'label' | 'content' | 'summary' | 'note' | 'action' | 'status' | 'editor';
export type SetupRowStyles = SlotClassNames<SetupRowSlot>;

export type CollapsibleSectionSlot = 'root' | 'header' | 'title' | 'marker' | 'aside' | 'body';
export type CollapsibleSectionStyles = SlotClassNames<CollapsibleSectionSlot>;

export type ValidationCalloutSlot = 'root' | 'icon' | 'title' | 'message';
export type ValidationCalloutStyles = SlotClassNames<ValidationCalloutSlot>;

export type HelpFooterSlot = 'root' | 'text' | 'link';
export type HelpFooterStyles = SlotClassNames<HelpFooterSlot>;

export type AssistButtonSlot = 'root' | 'menuItem' | 'itemDescription';
export type AssistButtonStyles = SlotClassNames<AssistButtonSlot>;

// Setup fields (the "Recommended setup" design)
export type NameFieldSlot = 'root' | 'input' | 'helper';
export type NameFieldStyles = SlotClassNames<NameFieldSlot>;

export type DatabaseFieldSlot = 'root' | 'radios' | 'input';
export type DatabaseFieldStyles = SlotClassNames<DatabaseFieldSlot>;

export type CheckboxFieldSlot = 'root' | 'description';
export type CheckboxFieldStyles = SlotClassNames<CheckboxFieldSlot>;

export type ThroughputSetupRowSlot =
    | 'editor'
    | 'radios'
    | 'helper'
    | 'grid'
    | 'field'
    | 'input'
    | 'checkbox'
    | 'actions'
    | 'secondaryText';
export type ThroughputSetupRowStyles = SlotClassNames<ThroughputSetupRowSlot> & { setupRow?: SetupRowStyles };

export type PartitionKeySetupRowSlot =
    | 'root'
    | 'keyRow'
    | 'input'
    | 'guidance'
    | 'levels'
    | 'levelRow'
    | 'levelLabel'
    | 'levelError'
    | 'finalId'
    | 'finalIdDescription'
    | 'levelsUsed'
    | 'addButton';
export type PartitionKeySetupRowStyles = SlotClassNames<PartitionKeySetupRowSlot> & { setupRow?: SetupRowStyles };

export type UniqueKeysFieldSlot = 'root' | 'row' | 'input' | 'helper' | 'addButton';
export type UniqueKeysFieldStyles = SlotClassNames<UniqueKeysFieldSlot>;

export type PartitionKeyAdvisorPaneSlot =
    | 'root'
    | 'header'
    | 'body'
    | 'author'
    | 'intro'
    | 'scenarios'
    | 'scenario'
    | 'result'
    | 'resultHead'
    | 'resultKey'
    | 'resultBody'
    | 'tags'
    | 'resultActions'
    | 'footer'
    | 'privacy';
export type PartitionKeyAdvisorPaneStyles = SlotClassNames<PartitionKeyAdvisorPaneSlot>;

export type CreateDatabaseFormSlot = FormChromeSlot;
export type CreateDatabaseFormStyles = SlotClassNames<CreateDatabaseFormSlot> & {
    fields?: { databaseId?: NameFieldStyles };
};

/** `layout` wraps the form and the Copilot pane; `formColumn` is the form side. */
export type CreateContainerFormSlot = FormChromeSlot | 'layout' | 'formColumn';
export interface CreateContainerFormFieldStyles {
    database?: DatabaseFieldStyles;
    containerName?: NameFieldStyles;
    throughput?: ThroughputSetupRowStyles;
    partitionKey?: PartitionKeySetupRowStyles;
    uniqueKeys?: UniqueKeysFieldStyles;
    analyticalStore?: CheckboxFieldStyles;
    indexing?: IndexingFieldStyles;
    vectorPolicy?: VectorPolicyFieldStyles;
    fullTextPolicy?: FullTextPolicyFieldStyles;
    legacySdk?: LegacySdkFieldStyles;
    advisor?: PartitionKeyAdvisorPaneStyles;
}
export type CreateContainerFormStyles = SlotClassNames<CreateContainerFormSlot> & {
    fields?: CreateContainerFormFieldStyles;
};

export type DeleteFormSlot = FormChromeSlot;
export interface DeleteFormFieldStyles {
    databasePicker?: ResourcePickerFieldStyles;
    containerPicker?: ResourcePickerFieldStyles;
    /** The "Resource to delete" row: the id and its Copy button. */
    target?: SetupRowStyles;
    confirmId?: NameFieldStyles;
    feedback?: DeleteFeedbackFieldStyles;
}
export type DeleteFormStyles = SlotClassNames<DeleteFormSlot> & { fields?: DeleteFormFieldStyles };

// Azure Cosmos DB for Apache Cassandra (`/cassandra`). The keyspace form and the delete forms reuse the slot types
// above; only the Add Table form and its two table fields are Cassandra-specific.

/** The read-only `CREATE TABLE {keyspace}.` prefix and the table id input. */
export type TableIdFieldSlot = 'root' | 'header' | 'row' | 'prefix' | 'input';
export type TableIdFieldStyles = SlotClassNames<TableIdFieldSlot>;

/** The CQL column definition textarea. */
export type TableSchemaFieldSlot = 'root' | 'textarea';
export type TableSchemaFieldStyles = SlotClassNames<TableSchemaFieldSlot>;

/** The "Schema" row of the Add Table form: the table id with its `CREATE TABLE` prefix, then the column definitions. */
export type TableSchemaSetupRowSlot = 'root';
export type TableSchemaSetupRowStyles = SlotClassNames<TableSchemaSetupRowSlot> & { setupRow?: SetupRowStyles };

/** The Add Table form ("Recommended setup" design). `tableId` and `schema` style the reused table fields. */
export type CreateTableFormSlot = FormChromeSlot;
export interface CreateTableFormFieldStyles {
    keyspace?: DatabaseFieldStyles;
    throughput?: ThroughputSetupRowStyles;
    schemaRow?: TableSchemaSetupRowStyles;
    tableId?: TableIdFieldStyles;
    schema?: TableSchemaFieldStyles;
}
export type CreateTableFormStyles = SlotClassNames<CreateTableFormSlot> & { fields?: CreateTableFormFieldStyles };

// Azure Cosmos DB for MongoDB (`/mongo`). The New Database and delete forms reuse the slot types above; the collection
// id, indexing and analytical store fields are the shared container fields.

/** The "Shard key" row of the New Collection form: Unsharded / Sharded, the key, guidance, error and VS Code help. */
export type ShardKeySetupRowSlot = 'root' | 'radios' | 'input' | 'guidance';
export type ShardKeySetupRowStyles = SlotClassNames<ShardKeySetupRowSlot> & { setupRow?: SetupRowStyles };

/** The New Collection form ("Recommended setup" design). */
export type CreateCollectionFormSlot = FormChromeSlot;
export interface CreateCollectionFormFieldStyles {
    database?: DatabaseFieldStyles;
    collectionName?: NameFieldStyles;
    throughput?: ThroughputSetupRowStyles;
    shardKey?: ShardKeySetupRowStyles;
    indexing?: IndexingFieldStyles;
    analyticalStore?: CheckboxFieldStyles;
    wildcardIndex?: CheckboxFieldStyles;
}
export type CreateCollectionFormStyles = SlotClassNames<CreateCollectionFormSlot> & {
    fields?: CreateCollectionFormFieldStyles;
};

// Azure Cosmos DB for Apache Gremlin (`/gremlin`). The New Database and delete forms reuse the slot types above; the
// graph id, indexing and throughput fields are the shared container fields. There is no Advanced section (F3).

/** The "Partition key" row of the New Graph form: input, guidance, error callout and the VS Code help footer. */
export type GraphPartitionKeySetupRowSlot = 'root' | 'input' | 'guidance';
export type GraphPartitionKeySetupRowStyles = SlotClassNames<GraphPartitionKeySetupRowSlot> & {
    setupRow?: SetupRowStyles;
};

/** The New Graph form ("Recommended setup" design). */
export type CreateGraphFormSlot = FormChromeSlot;
export interface CreateGraphFormFieldStyles {
    database?: DatabaseFieldStyles;
    graphName?: NameFieldStyles;
    throughput?: ThroughputSetupRowStyles;
    partitionKey?: GraphPartitionKeySetupRowStyles;
    indexing?: IndexingFieldStyles;
}
export type CreateGraphFormStyles = SlotClassNames<CreateGraphFormSlot> & { fields?: CreateGraphFormFieldStyles };

// Azure Cosmos DB for Table (`/tables`). There is no database step (every table lives in the fixed `TablesDB`) and no
// New Database or Delete Database form; the table id, indexing and throughput fields are the shared container fields.

/** The New Table form ("Recommended setup" design). */
export type CreateTablesTableFormSlot = FormChromeSlot;
export interface CreateTablesTableFormFieldStyles {
    tableName?: NameFieldStyles;
    throughput?: ThroughputSetupRowStyles;
    indexing?: IndexingFieldStyles;
}
export type CreateTablesTableFormStyles = SlotClassNames<CreateTablesTableFormSlot> & {
    fields?: CreateTablesTableFormFieldStyles;
};

/**
 * Styles supplied once through `ResourceCreatorStylesProvider`. Keys name a component; a form's `fields` entry
 * targets the fields rendered by that form only.
 */
export interface ResourceCreatorStyles {
    createDatabaseForm?: CreateDatabaseFormStyles;
    /** The New Container form and its building blocks. */
    createContainerForm?: CreateContainerFormStyles;
    formSection?: FormSectionStyles;
    setupCard?: SetupCardStyles;
    setupRow?: SetupRowStyles;
    collapsibleSection?: CollapsibleSectionStyles;
    validationCallout?: ValidationCalloutStyles;
    helpFooter?: HelpFooterStyles;
    assistButton?: AssistButtonStyles;
    nameField?: NameFieldStyles;
    databaseField?: DatabaseFieldStyles;
    checkboxField?: CheckboxFieldStyles;
    throughputSetupRow?: ThroughputSetupRowStyles;
    partitionKeySetupRow?: PartitionKeySetupRowStyles;
    uniqueKeysField?: UniqueKeysFieldStyles;
    partitionKeyAdvisorPane?: PartitionKeyAdvisorPaneStyles;
    deleteDatabaseForm?: DeleteFormStyles;
    deleteContainerForm?: DeleteFormStyles;
    indexingField?: IndexingFieldStyles;
    legacySdkField?: LegacySdkFieldStyles;
    vectorPolicyField?: VectorPolicyFieldStyles;
    fullTextPolicyField?: FullTextPolicyFieldStyles;
    stopwordSettings?: StopwordSettingsStyles;
    resourcePickerField?: ResourcePickerFieldStyles;
    deleteFeedbackField?: DeleteFeedbackFieldStyles;
    /** `/cassandra` forms; the keyspace forms reuse the database field entries (`databaseIdField`, ...). */
    createKeyspaceForm?: CreateDatabaseFormStyles;
    createTableForm?: CreateTableFormStyles;
    tableSchemaSetupRow?: TableSchemaSetupRowStyles;
    deleteKeyspaceForm?: DeleteFormStyles;
    deleteTableForm?: DeleteFormStyles;
    tableIdField?: TableIdFieldStyles;
    tableSchemaField?: TableSchemaFieldStyles;
    /**
     * `/mongo` forms; the New Database form reuses `databaseIdField`, and the collection form reuses the container
     * entries (`containerIdField`, `indexingField`, `analyticalStoreField`, ...).
     */
    createMongoDatabaseForm?: CreateDatabaseFormStyles;
    createCollectionForm?: CreateCollectionFormStyles;
    shardKeySetupRow?: ShardKeySetupRowStyles;
    deleteMongoDatabaseForm?: DeleteFormStyles;
    deleteCollectionForm?: DeleteFormStyles;
    /**
     * `/gremlin` forms; the New Database form reuses `databaseIdField`, and the graph form reuses the container entries
     * (`containerIdField`, `indexingField`, `throughputField`, ...).
     */
    createGremlinDatabaseForm?: CreateDatabaseFormStyles;
    createGraphForm?: CreateGraphFormStyles;
    graphPartitionKeySetupRow?: GraphPartitionKeySetupRowStyles;
    deleteGremlinDatabaseForm?: DeleteFormStyles;
    deleteGraphForm?: DeleteFormStyles;
    /**
     * `/tables` forms (Azure Cosmos DB for Table); the table form reuses the container entries (`containerIdField`,
     * `indexingField`, `throughputField`, ...). Prefixed with `Tables` because `/cassandra` owns `createTableForm` and
     * `deleteTableForm`.
     */
    createTablesTableForm?: CreateTablesTableFormStyles;
    deleteTablesTableForm?: DeleteFormStyles;
}
