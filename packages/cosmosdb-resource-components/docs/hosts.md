# Host integration guide

Every API entry (`/nosql`, `/cassandra`, `/mongo`, `/gremlin`, `/tables`) is host-agnostic. The host tells the package
who the account is, how to authorize requests and which transport to use by passing one object, the **host context**,
to a hook (for example `useCreateContainer(host, ...)`) or to `createResourceService(host)`.

This page covers the contract shared by all APIs. Each API README lists what is specific to it (proxy transports, split
reads and writes, and so on).

- [Host context](#host-context)
- [Transport modes](#transport-modes)
- [Authorizing ARM requests](#authorizing-arm-requests)
- [Data-plane transport](#data-plane-transport)
- [Account information](#account-information)
- [Optional host services](#optional-host-services)
- [Hosts](#hosts): Portal, Data Explorer and standalone, Fabric
- [Rules that apply to every host](#rules-that-apply-to-every-host)

## Host context

`HostContext` extends `HostContextBase` (`src/shared/core/types/host.ts`) with the API's own `strings` overrides and,
for Cassandra and Mongo, a proxy transport option.

| Field                 | Required | Purpose                                                                                                                                                                                                                                    |
| --------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `transport`           | Yes      | Chooses ARM, data plane or automatic routing, and carries the HTTP client, the data-plane transport and timeouts. See [Transport modes](#transport-modes).                                                                                 |
| `account`             | For ARM  | `{ subscriptionId, resourceGroup, accountName }`. Every ARM URL is built from it, so it is required whenever ARM is used.                                                                                                                  |
| `credentials`         | For ARM  | `{ getArmAuthorizationHeader() }` returns the full `Authorization` header. Optional only when `transport.httpClient` authorizes requests itself.                                                                                           |
| `accountSnapshot`     | No       | The account's properties (API kind, capabilities, locations, ...) when the host already holds them. Avoids an ARM GET.                                                                                                                     |
| `readAccountSnapshot` | No       | Async reader used when there is no `accountSnapshot` and no ARM access, such as a Data Explorer account-key session. Ignored when `accountSnapshot` is set.                                                                                |
| `authType`            | `auto`   | `"AAD" \| "MasterKey" \| "ConnectionString" \| "ResourceToken" \| "EncryptedToken"`. Only read by `transport.mode: "auto"`.                                                                                                                |
| `arm`                 | No       | `{ endpoint?, apiVersion? }`. Defaults to `https://management.azure.com` and `DEFAULT_ARM_API_VERSION`. Override for sovereign clouds or a pinned version.                                                                                 |
| `environment`         | No       | `{ portalEnv?, isEmulator? }`. `portalEnv: "mooncake"` selects RMB pricing; `isEmulator` hides analytical store as Data Explorer does.                                                                                                     |
| `featureFlags`        | No       | `partitionKeyDefault`, `partitionKeyDefault2`, `ttl90Days`, `enableSDKoperations`, `enableFixedCollectionWithSharedThroughput`. Mirror Data Explorer's flags.                                                                              |
| `telemetry`           | No       | `{ track(event) }`. Receives `open`, `start`, `success` and `failure` events for each operation. Events never contain resource names, keys or tokens; `error.message` is the error category (`ResourceErrorCode`), never raw service text. |
| `notifications`       | No       | `{ progress, info, error }`. Lets the host show its own progress and error notifications.                                                                                                                                                  |
| `strings`             | No       | Overrides for the English strings, in the same nested shape as the package's `Resources.json`.                                                                                                                                             |

Keep the `host` object referentially stable (for example with `useMemo`). The hooks create one service per host object,
so a new object on every render discards cached account and list data.

## Transport modes

`transport.mode` decides which plane carries each operation.

| Mode        | Behaviour                                                                                                                    | Typical host                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `arm`       | Control plane only. Needs `account` and either `credentials` or `transport.httpClient`.                                      | Azure Portal                          |
| `dataPlane` | Cosmos SDK only, through `transport.dataPlane`.                                                                              | Key or connection-string sessions     |
| `auto`      | Data Explorer's rule: ARM when `authType === "AAD"` and `featureFlags.enableSDKoperations` is off, otherwise the data plane. | Data Explorer and standalone explorer |

Other `transport` options:

| Option         | Default  | Purpose                                                                                                |
| -------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `httpClient`   | built-in | `{ send(request) }`. Replace to route ARM calls through the host's own pipeline, which then adds auth. |
| `dataPlane`    | none     | A `DataPlaneTransport`. Required for `dataPlane` mode and for the data-plane branch of `auto`.         |
| `armTimeoutMs` | 5000     | Per-request ARM timeout.                                                                               |
| `lro`          | see note | Long-running operation polling: `initialDelayMs` 1000, `maxDelayMs` 10000, `timeoutMs` 600000.         |

Cassandra and Mongo accept extra proxy options (`CassandraProxyTransport`, `MongoProxyTransport`). See their READMEs.

## Authorizing ARM requests

Pick one:

```ts
// 1. The package sends the header you return. Called for every ARM request, including long-running-operation polls.
const host = {
  account: { subscriptionId, resourceGroup, accountName },
  transport: { mode: "arm" },
  credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
};

// 2. Your HTTP client authorizes the request itself. The package then sends no Authorization header.
const host = {
  account: { subscriptionId, resourceGroup, accountName },
  transport: { mode: "arm", httpClient: { send: (request) => myPipeline.send(request) } },
};
```

The package never caches the header, so return a fresh token each time.

## Data-plane transport

Hosts that create or delete through the data plane pass the Cosmos DB client they already own. It carries the
credentials, endpoint, proxy and plugins. The package types it structurally (`CosmosClientLike`), so it never imports
`@azure/cosmos`; a 4.x `CosmosClient` satisfies it.

```ts
import { createDataPlaneTransport } from "@azure/cosmosdb-resource-components/nosql";

const host = {
  // ...
  authType: "MasterKey",
  transport: {
    mode: "auto",
    dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }),
  },
};
```

`credentialKind` is `"key" | "resourceToken" | "tokenProvider" | "aad"`. It tells the service how the client signs. The
service refuses data-plane writes for `aad`, because Entra ID tokens cannot perform management operations, and raises
`UnsupportedAuthForManagement`.

A custom `DataPlaneTransport` must follow these contracts: `listOffers` resolves to `[]` on serverless accounts,
`createDatabase` rejects with `code === 409` when the database exists, and the delete calls reject with `code === 404`
when it does not. `createContainer(request, ..., createDatabase)` takes an optional fourth parameter `createDatabase`
(default `true`); `false` means the form uses an existing database, so the transport must not create the parent database.

The same factory is available without React or Fluent UI from `@azure/cosmosdb-resource-components/<api>/headless`.

## Account information

The package needs the account's facts (API kind, capabilities, serverless or provisioned, free tier, throughput cap,
location count, analytical storage and more) to decide which options to show. It resolves them in this order:

1. `host.accountSnapshot`, when the host already holds the account.
2. `host.readAccountSnapshot()`, for hosts without ARM access.
3. An ARM GET on the account, using `host.account`.

The snapshot's `apiKind` must match the entry: `SQL` for `/nosql`, `Cassandra`, `Mongo`, `Gremlin` or `Tables`. Each
entry refuses the other kinds.

## Optional host services

```ts
const host = {
  // ...
  telemetry: { track: (event) => appInsights.trackEvent({ name: `${event.name}.${event.phase}` }) },
  notifications: {
    progress: (message) => ({ complete: (m) => toast(m ?? message), fail: (m) => toastError(m) }),
    info: (message) => toast(message),
    error: (message) => toastError(message),
  },
};
```

Hooks also report results through callbacks such as `onCreated` and `onDeleted`. Use them to refresh the host's resource
tree and close the pane.

## Hosts

| Host                        | Renders                                                 | Calls                                                           | Typical `transport`                           |
| --------------------------- | ------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------- |
| Azure Portal (React view)   | v9 forms in context panes, package default styles       | ARM only                                                        | `{ mode: "arm" }` with `credentials`          |
| Data Explorer or standalone | v9 forms in a side panel, host gutters through `styles` | ARM **and** the data plane through the host's own Cosmos client | `{ mode: "auto", dataPlane }` with `authType` |
| Fabric                      | Backlog                                                 | Not supported yet                                               | Not defined                                   |

### Azure Portal

- Use `mode: "arm"`. The Portal has no data-plane client for management.
- Supply `account` from the blade's resource id and `credentials.getArmAuthorizationHeader` from the Portal's token
  provider.
- Pass `accountSnapshot` when the blade already holds the account, so the package skips the extra ARM GET.
- Set `environment.portalEnv` so pricing matches the Portal environment (`"mooncake"` selects RMB).
- Render the forms inside a context pane. Package default styles are tuned for it, so no `styles` are needed.

```tsx
const host = useMemo<HostContext>(
  () => ({
    account: { subscriptionId, resourceGroup, accountName },
    accountSnapshot,
    environment: { portalEnv },
    transport: { mode: "arm" },
    credentials: { getArmAuthorizationHeader: async () => (await Az.getAuthorizationToken()).header },
  }),
  [subscriptionId, resourceGroup, accountName, accountSnapshot, portalEnv],
);
```

### Data Explorer and standalone

- Use `mode: "auto"` with the session's `authType`. Entra ID sessions go through ARM; key, resource-token and
  connection-string sessions go through the data plane.
- Build the data-plane transport with `createDataPlaneTransport({ client, credentialKind })` over the explorer's own
  Cosmos client.
- Sessions without ARM access (account key or connection string) have no `account`. Pass `readAccountSnapshot` that
  reads the account facts over the data plane.
- Mirror the explorer's flags in `featureFlags`, and set `environment.isEmulator` when connected to the emulator.
- Cassandra and Mongo create their tables and collections through a host proxy on non-ARM sessions. Supply the API's
  proxy transport. See the API README.
- Style the forms to the explorer's gutters with the `styles` prop. See [styling](./styling.md).

```tsx
const host = useMemo<HostContext>(
  () => ({
    account: armAccount, // undefined on key or connection-string sessions
    readAccountSnapshot: () => readAccountOverDataPlane(),
    authType,
    featureFlags: { enableSDKoperations, partitionKeyDefault },
    environment: { isEmulator },
    transport: {
      mode: "auto",
      dataPlane: createDataPlaneTransport({ client: cosmosClient, credentialKind: "key" }),
    },
    credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getArmToken()}` },
  }),
  [armAccount, authType, enableSDKoperations, partitionKeyDefault, isEmulator, cosmosClient],
);
```

### Fabric

Fabric is on the backlog. There is no Fabric-specific host contract yet. A Fabric host would use the same host context
and choose `arm` or `dataPlane` according to how it reaches the account.

## Rules that apply to every host

- **Peer dependencies.** React and Fluent UI v9 (`@fluentui/react-components`) must come from the host, so the package
  uses the host's copy. Install the package from a tarball, not `npm link`, to avoid duplicate React and Fluent.
- **No SDK import.** The package never imports `@azure/cosmos` or Fluent UI v8 (`@fluentui/react`).
- **Existence check.** Before each ARM `PUT` the package does a `GET`, and an existing resource fails with
  `AlreadyExists`.
- **Long-running operations.** The client polls `Azure-AsyncOperation` first, then `Location`, and honours
  `Retry-After`. A `Failed` or `Canceled` operation raises `OperationFailed`, a 403 on the status URL raises
  `OperationStatusUnavailable`, and polling past the timeout raises `OperationTimedOut`.
- **Partial success.** If a new database is created and the container then fails, the error carries
  `partial.databaseCreated`, and the form lets the user retry only the container.
