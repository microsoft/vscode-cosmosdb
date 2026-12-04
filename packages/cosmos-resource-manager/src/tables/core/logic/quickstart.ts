/**
 * The table the Quick start form pre-fills. The name is fixed: an existing `SampleTable` is reported by the create's
 * existence check (ARM) or the service's conflict (data plane) rather than renamed.
 */
export const QuickstartDefaults = {
  tableId: "SampleTable",
} as const;
