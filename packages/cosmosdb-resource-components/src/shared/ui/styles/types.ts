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

export type DatabaseIdFieldSlot = 'root' | 'input';
export type DatabaseIdFieldStyles = SlotClassNames<DatabaseIdFieldSlot>;

export type DatabaseSelectFieldSlot = 'root' | 'input';
export type DatabaseSelectFieldStyles = SlotClassNames<DatabaseSelectFieldSlot>;

export type ContainerIdFieldSlot = 'root' | 'input';
export type ContainerIdFieldStyles = SlotClassNames<ContainerIdFieldSlot>;

export type IndexingFieldSlot = 'root';
export type IndexingFieldStyles = SlotClassNames<IndexingFieldSlot>;

export type LegacyPartitionKeyFieldSlot = 'root' | 'hint' | 'input' | 'subKeyRow' | 'addButton';
export type LegacyPartitionKeyFieldStyles = SlotClassNames<LegacyPartitionKeyFieldSlot>;

export type DedicatedThroughputFieldSlot = 'root';
export type DedicatedThroughputFieldStyles = SlotClassNames<DedicatedThroughputFieldSlot>;

export type ThroughputFieldSlot =
    | 'root'
    | 'section'
    | 'autoscaleRow'
    | 'minimumRu'
    | 'minimumRuValue'
    | 'multiplier'
    | 'autoscaleInput'
    | 'manualInput'
    | 'secondaryText'
    | 'infoField';
export type ThroughputFieldStyles = SlotClassNames<ThroughputFieldSlot>;

export type LegacyUniqueKeysFieldSlot = 'root' | 'row' | 'input' | 'addButton';
export type LegacyUniqueKeysFieldStyles = SlotClassNames<LegacyUniqueKeysFieldSlot>;

export type AnalyticalStoreFieldSlot = 'root';
export type AnalyticalStoreFieldStyles = SlotClassNames<AnalyticalStoreFieldSlot>;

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

export type CopyableIdFieldSlot = 'root' | 'input';
export type CopyableIdFieldStyles = SlotClassNames<CopyableIdFieldSlot>;

export type ConfirmIdFieldSlot = 'root' | 'input';
export type ConfirmIdFieldStyles = SlotClassNames<ConfirmIdFieldSlot>;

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

export type LegacyCreateDatabaseFormSlot = FormChromeSlot;
export type LegacyCreateDatabaseFormStyles = SlotClassNames<LegacyCreateDatabaseFormSlot> & {
    fields?: { databaseId?: DatabaseIdFieldStyles };
};

export type LegacyCreateContainerFormSlot = FormChromeSlot | 'accordion' | 'vectorSection';
export interface LegacyCreateContainerFormFieldStyles {
    databaseSelect?: DatabaseSelectFieldStyles;
    containerId?: ContainerIdFieldStyles;
    indexing?: IndexingFieldStyles;
    partitionKey?: LegacyPartitionKeyFieldStyles;
    dedicatedThroughput?: DedicatedThroughputFieldStyles;
    throughput?: ThroughputFieldStyles;
    uniqueKeys?: LegacyUniqueKeysFieldStyles;
    analyticalStore?: AnalyticalStoreFieldStyles;
    vectorPolicy?: VectorPolicyFieldStyles;
    fullTextPolicy?: FullTextPolicyFieldStyles;
    legacySdk?: LegacySdkFieldStyles;
}
export type LegacyCreateContainerFormStyles = SlotClassNames<LegacyCreateContainerFormSlot> & {
    fields?: LegacyCreateContainerFormFieldStyles;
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

export type LegacyDeleteFormSlot = FormChromeSlot;
export interface LegacyDeleteFormFieldStyles {
    databasePicker?: ResourcePickerFieldStyles;
    containerPicker?: ResourcePickerFieldStyles;
    copyableId?: CopyableIdFieldStyles;
    confirmId?: ConfirmIdFieldStyles;
    feedback?: DeleteFeedbackFieldStyles;
}
export type LegacyDeleteFormStyles = SlotClassNames<LegacyDeleteFormSlot> & { fields?: LegacyDeleteFormFieldStyles };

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

/** The classic (Data Explorer parity) Add Table form. */
export type LegacyCreateTableFormSlot = FormChromeSlot;
export interface LegacyCreateTableFormFieldStyles {
    keyspaceSelect?: DatabaseSelectFieldStyles;
    tableId?: TableIdFieldStyles;
    schema?: TableSchemaFieldStyles;
    dedicatedThroughput?: DedicatedThroughputFieldStyles;
    throughput?: ThroughputFieldStyles;
}
export type LegacyCreateTableFormStyles = SlotClassNames<LegacyCreateTableFormSlot> & {
    fields?: LegacyCreateTableFormFieldStyles;
};

// Azure Cosmos DB for MongoDB (`/mongo`). The New Database and delete forms reuse the slot types above; the collection
// id, indexing and analytical store fields are the shared container fields.

/** The "Sharding" Unsharded / Sharded choice. */
export type ShardingFieldSlot = 'root';
export type ShardingFieldStyles = SlotClassNames<ShardingFieldSlot>;

/** The "Shard key" input with its optional default-key note. */
export type ShardKeyFieldSlot = 'root' | 'hint' | 'input';
export type ShardKeyFieldStyles = SlotClassNames<ShardKeyFieldSlot>;

/** The "Create a Wildcard Index on all fields" checkbox in the Advanced section. */
export type WildcardIndexFieldSlot = 'root';
export type WildcardIndexFieldStyles = SlotClassNames<WildcardIndexFieldSlot>;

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

/** The classic (Data Explorer parity) New Collection form. */
export type LegacyCreateCollectionFormSlot = FormChromeSlot | 'accordion';
export interface LegacyCreateCollectionFormFieldStyles {
    databaseSelect?: DatabaseSelectFieldStyles;
    collectionId?: ContainerIdFieldStyles;
    indexing?: IndexingFieldStyles;
    sharding?: ShardingFieldStyles;
    shardKey?: ShardKeyFieldStyles;
    dedicatedThroughput?: DedicatedThroughputFieldStyles;
    throughput?: ThroughputFieldStyles;
    analyticalStore?: AnalyticalStoreFieldStyles;
    wildcardIndex?: WildcardIndexFieldStyles;
}
export type LegacyCreateCollectionFormStyles = SlotClassNames<LegacyCreateCollectionFormSlot> & {
    fields?: LegacyCreateCollectionFormFieldStyles;
};

// Azure Cosmos DB for Apache Gremlin (`/gremlin`). The New Database and delete forms reuse the slot types above; the
// graph id, indexing and throughput fields are the shared container fields. There is no Advanced section (F3).

/** The classic single-path "Partition key" input of the legacy New Graph form. */
export type GraphPartitionKeyFieldSlot = 'root' | 'hint' | 'input';
export type GraphPartitionKeyFieldStyles = SlotClassNames<GraphPartitionKeyFieldSlot>;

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

/** The classic (Data Explorer parity) New Graph form. */
export type LegacyCreateGraphFormSlot = FormChromeSlot;
export interface LegacyCreateGraphFormFieldStyles {
    databaseSelect?: DatabaseSelectFieldStyles;
    graphId?: ContainerIdFieldStyles;
    indexing?: IndexingFieldStyles;
    partitionKey?: GraphPartitionKeyFieldStyles;
    dedicatedThroughput?: DedicatedThroughputFieldStyles;
    throughput?: ThroughputFieldStyles;
}
export type LegacyCreateGraphFormStyles = SlotClassNames<LegacyCreateGraphFormSlot> & {
    fields?: LegacyCreateGraphFormFieldStyles;
};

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

/** The classic (Data Explorer parity) New Table form. */
export type LegacyCreateTablesTableFormSlot = FormChromeSlot;
export interface LegacyCreateTablesTableFormFieldStyles {
    tableId?: ContainerIdFieldStyles;
    indexing?: IndexingFieldStyles;
    dedicatedThroughput?: DedicatedThroughputFieldStyles;
    throughput?: ThroughputFieldStyles;
}
export type LegacyCreateTablesTableFormStyles = SlotClassNames<LegacyCreateTablesTableFormSlot> & {
    fields?: LegacyCreateTablesTableFormFieldStyles;
};

/**
 * Styles supplied once through `ResourceCreatorStylesProvider`. Keys name a component; a form's `fields` entry
 * targets the fields rendered by that form only.
 */
export interface ResourceCreatorStyles {
    createDatabaseForm?: CreateDatabaseFormStyles;
    legacyCreateDatabaseForm?: LegacyCreateDatabaseFormStyles;
    legacyCreateContainerForm?: LegacyCreateContainerFormStyles;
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
    legacyDeleteDatabaseForm?: LegacyDeleteFormStyles;
    legacyDeleteContainerForm?: LegacyDeleteFormStyles;
    databaseIdField?: DatabaseIdFieldStyles;
    databaseSelectField?: DatabaseSelectFieldStyles;
    containerIdField?: ContainerIdFieldStyles;
    indexingField?: IndexingFieldStyles;
    legacyPartitionKeyField?: LegacyPartitionKeyFieldStyles;
    dedicatedThroughputField?: DedicatedThroughputFieldStyles;
    throughputField?: ThroughputFieldStyles;
    legacyUniqueKeysField?: LegacyUniqueKeysFieldStyles;
    analyticalStoreField?: AnalyticalStoreFieldStyles;
    legacySdkField?: LegacySdkFieldStyles;
    vectorPolicyField?: VectorPolicyFieldStyles;
    fullTextPolicyField?: FullTextPolicyFieldStyles;
    stopwordSettings?: StopwordSettingsStyles;
    resourcePickerField?: ResourcePickerFieldStyles;
    copyableIdField?: CopyableIdFieldStyles;
    confirmIdField?: ConfirmIdFieldStyles;
    deleteFeedbackField?: DeleteFeedbackFieldStyles;
    /** `/cassandra` forms; the keyspace forms reuse the database field entries (`databaseIdField`, ...). */
    createKeyspaceForm?: CreateDatabaseFormStyles;
    createTableForm?: CreateTableFormStyles;
    legacyCreateTableForm?: LegacyCreateTableFormStyles;
    tableSchemaSetupRow?: TableSchemaSetupRowStyles;
    deleteKeyspaceForm?: DeleteFormStyles;
    deleteTableForm?: DeleteFormStyles;
    legacyCreateKeyspaceForm?: LegacyCreateDatabaseFormStyles;
    legacyDeleteKeyspaceForm?: LegacyDeleteFormStyles;
    legacyDeleteTableForm?: LegacyDeleteFormStyles;
    tableIdField?: TableIdFieldStyles;
    tableSchemaField?: TableSchemaFieldStyles;
    /**
     * `/mongo` forms; the New Database form reuses `databaseIdField`, and the collection form reuses the container
     * entries (`containerIdField`, `indexingField`, `analyticalStoreField`, ...).
     */
    createMongoDatabaseForm?: CreateDatabaseFormStyles;
    createCollectionForm?: CreateCollectionFormStyles;
    legacyCreateCollectionForm?: LegacyCreateCollectionFormStyles;
    shardKeySetupRow?: ShardKeySetupRowStyles;
    deleteMongoDatabaseForm?: DeleteFormStyles;
    deleteCollectionForm?: DeleteFormStyles;
    legacyCreateMongoDatabaseForm?: LegacyCreateDatabaseFormStyles;
    legacyDeleteMongoDatabaseForm?: LegacyDeleteFormStyles;
    legacyDeleteCollectionForm?: LegacyDeleteFormStyles;
    shardingField?: ShardingFieldStyles;
    shardKeyField?: ShardKeyFieldStyles;
    wildcardIndexField?: WildcardIndexFieldStyles;
    /**
     * `/gremlin` forms; the New Database form reuses `databaseIdField`, and the graph form reuses the container entries
     * (`containerIdField`, `indexingField`, `throughputField`, ...).
     */
    createGremlinDatabaseForm?: CreateDatabaseFormStyles;
    createGraphForm?: CreateGraphFormStyles;
    legacyCreateGraphForm?: LegacyCreateGraphFormStyles;
    graphPartitionKeySetupRow?: GraphPartitionKeySetupRowStyles;
    deleteGremlinDatabaseForm?: DeleteFormStyles;
    deleteGraphForm?: DeleteFormStyles;
    legacyCreateGremlinDatabaseForm?: LegacyCreateDatabaseFormStyles;
    legacyDeleteGremlinDatabaseForm?: LegacyDeleteFormStyles;
    legacyDeleteGraphForm?: LegacyDeleteFormStyles;
    graphPartitionKeyField?: GraphPartitionKeyFieldStyles;
    /**
     * `/tables` forms (Azure Cosmos DB for Table); the table form reuses the container entries (`containerIdField`,
     * `indexingField`, `throughputField`, ...). Prefixed with `Tables` because `/cassandra` owns `createTableForm` and
     * `deleteTableForm`.
     */
    createTablesTableForm?: CreateTablesTableFormStyles;
    legacyCreateTablesTableForm?: LegacyCreateTablesTableFormStyles;
    deleteTablesTableForm?: DeleteFormStyles;
    legacyDeleteTablesTableForm?: LegacyDeleteFormStyles;
}
