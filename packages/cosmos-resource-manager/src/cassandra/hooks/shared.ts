import { useMemo } from "react";
import {
  createCassandraService,
  createTranslator,
  type CassandraService,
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
export const useCassandraService = (host: HostContext): CassandraService =>
  useMemo(() => createCassandraService(host), [host]);

export const useTranslator = (host: HostContext): Translate =>
  useMemo(() => createTranslator(host.strings), [host.strings]);
