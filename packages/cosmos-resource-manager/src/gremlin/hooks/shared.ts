import { useMemo } from "react";
import {
  createGremlinService,
  createTranslator,
  type GremlinService,
  type HostContext,
  type Translate,
} from "../core/index.js";

export {
  isAbort,
  toCreateResourceError,
  useIsMounted,
  useSubmitAbort,
  type LoadStatus,
} from "../../shared/hooks/shared.js";

/** One service per host object. Hosts should keep `host` referentially stable (e.g. `useMemo`). */
export const useGremlinService = (host: HostContext): GremlinService =>
  useMemo(() => createGremlinService(host), [host]);

export const useTranslator = (host: HostContext): Translate =>
  useMemo(() => createTranslator(host.strings), [host.strings]);
