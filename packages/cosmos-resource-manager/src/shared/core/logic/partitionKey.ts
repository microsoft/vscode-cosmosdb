export const PARTITION_KEY_VERSION = 2;

/**
 * Data Explorer input behaviour: when a path field is empty and the user types a character that is not `/`,
 * the path is prefixed with `/`.
 */
export const applyPartitionKeyInput = (previousValue: string, nextValue: string): string =>
  !previousValue && nextValue && !nextValue.startsWith("/") ? `/${nextValue}` : nextValue;
