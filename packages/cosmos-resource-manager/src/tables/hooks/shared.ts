import { useMemo } from "react";
import {
  createTablesService,
  createTranslator,
  type HostContext,
  type TablesService,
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
export const useTablesService = (host: HostContext): TablesService => useMemo(() => createTablesService(host), [host]);

export const useTranslator = (host: HostContext): Translate =>
  useMemo(() => createTranslator(host.strings), [host.strings]);
