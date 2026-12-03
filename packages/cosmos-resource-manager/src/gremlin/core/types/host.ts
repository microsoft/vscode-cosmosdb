import type { HostContextBase, TransportOptions } from "../../../shared/core/types/host.js";
import type { StringOverrides } from "../strings/index.js";

/**
 * What the `/gremlin` workflows need from their host. There is no proxy: Gremlin creates and deletes go to ARM, or to
 * the host's Cosmos DB client through `transport.dataPlane` (Data Explorer's connection-string sessions and
 * `enableSDKoperations`). The package never opens the Gremlin websocket.
 */
export interface HostContext extends HostContextBase {
  transport: TransportOptions;
  /** English overrides, e.g. the host's localized strings. */
  strings?: StringOverrides;
}
