# @azure/cosmosdb-resource-components

Host-agnostic resource management for Azure Cosmos DB, extracted from
[Data Explorer](https://github.com/Azure/cosmos-explorer). It gives hosts such as the Azure Portal, Data Explorer and
standalone explorers one set of Fluent UI v9 forms, React hooks and a headless core to create and delete databases,
containers, keyspaces, collections, graphs and tables.

## Choose your API

Each Cosmos DB API has its own entry point and its own guide. The guide explains the module, every reusable component
with its props and sample code, how a host plugs in, and how to try it in the playground.

| API              | Import path                                     | Experience                                                         | Guide                                                |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------- |
| NoSQL            | `@azure/cosmosdb-resource-components/nosql`     | New Database / New Container, Delete Database / Delete Container   | [src/nosql/README.md](./src/nosql/README.md)         |
| Apache Cassandra | `@azure/cosmosdb-resource-components/cassandra` | New Keyspace / Add Table, Delete Keyspace / Delete Table           | [src/cassandra/README.md](./src/cassandra/README.md) |
| MongoDB (RU)     | `@azure/cosmosdb-resource-components/mongo`     | New Database / New Collection, Delete Database / Delete Collection | [src/mongo/README.md](./src/mongo/README.md)         |
| Apache Gremlin   | `@azure/cosmosdb-resource-components/gremlin`   | New Database / New Graph, Delete Database / Delete Graph           | [src/gremlin/README.md](./src/gremlin/README.md)     |
| Table            | `@azure/cosmosdb-resource-components/tables`    | New Table, Delete Table (every table lives in `TablesDB`)          | [src/tables/README.md](./src/tables/README.md)       |

Shared guides that apply to every API:

| Guide                                    | What it covers                                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [Host integration](./docs/hosts.md)      | The host context, transport modes, credentials, and how Portal, Data Explorer, standalone and Fabric plug in |
| [Styling](./docs/styling.md)             | The `styles` prop, `ResourceCreatorStylesProvider`, precedence and slots                                     |
| [Playground](./docs/playground.md)       | Running the mock UI playground, its controls, and consuming a packed build in a host                         |
| [E2E selectors](./docs/e2e-selectors.md) | Stable `data-testid` selectors for automated UI tests                                                        |

## Install

```bash
npm install @azure/cosmosdb-resource-components
```

The package never imports `@azure/cosmos` or Fluent UI v8 (`@fluentui/react`). `react`, `react-dom`,
`@fluentui/react-components` and `@fluentui/react-icons` are **optional peer dependencies**: npm does not install them
for you, and the package uses the host's copy. Which ones you need depends on the entry you import.

## Choosing an entry

Every API has two entries. Pick by what your app renders:

| You are building                                       | Import                                               | Peer dependencies to install                                                |
| ------------------------------------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| A React app that shows the forms (pane, panel, dialog) | `@azure/cosmosdb-resource-components/<api>`          | `react`, `react-dom`, `@fluentui/react-components`, `@fluentui/react-icons` |
| A Node script, service, CLI, or your own non-Fluent UI | `@azure/cosmosdb-resource-components/<api>/headless` | None                                                                        |

`<api>` is one of `nosql`, `cassandra`, `mongo`, `gremlin` or `tables`.

- **Full entry (`/<api>`)** exports the headless core, the React hooks (`useCreate…`, `useDelete…`), the Fluent UI v9
  forms and fields, the stylesheet contract and `createDataPlaneTransport`. Importing it loads React and Fluent UI, so
  install the four peers above. The host provides the `FluentProvider` and the pane chrome.
- **Headless entry (`/<api>/headless`)** exports only the React-free layers: host contract types, form models,
  validation, request builders, the ARM client, the services (`createResourceService` for NoSQL, and so on), strings and
  `createDataPlaneTransport`. It never loads React or Fluent UI.

Use one entry per module. Do not mix `/<api>` and `/<api>/headless` imports for the same API to get "just the types":
the headless entry already exports them, and importing the full entry pulls in React.

### Headless example

Create a container from Node, without React or Fluent UI installed:

```ts
import { createResourceService, type HostContext } from "@azure/cosmosdb-resource-components/nosql/headless";

const host: HostContext = {
  account: { subscriptionId, resourceGroup, accountName },
  transport: { mode: "arm" },
  credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
};

const event = await createResourceService(host).createContainer({
  database: { id: "sales", isNew: true },
  containerId: "orders",
  partitionKey: { paths: ["/customerId"], kind: "Hash", version: 2 },
  throughput: { mode: "autoscale", maxThroughput: 4000 },
});
```

To use the data plane instead of ARM, pass a host-owned Cosmos client through `createDataPlaneTransport` (also exported
from the headless entry). See [Host integration](./docs/hosts.md) for transport modes and credentials, and the API
guide for the service and input names of each API.

## Quick start (React forms)

Uses the full `/<api>` entry. Every API follows the same three steps: build a host context, create a controller with a hook, render the form.

```tsx
import { useMemo } from "react";
import { CreateContainerForm, useCreateContainer, type HostContext } from "@azure/cosmosdb-resource-components/nosql";

function NewContainerPane({ close }: { close: () => void }) {
  // Keep the host object stable: the hook creates one service per host object.
  const host = useMemo<HostContext>(
    () => ({
      account: { subscriptionId, resourceGroup, accountName },
      transport: { mode: "arm" },
      credentials: { getArmAuthorizationHeader: async () => `Bearer ${await getToken()}` },
    }),
    [],
  );

  const controller = useCreateContainer(host, { onCreated: close });
  return <CreateContainerForm controller={controller} onCancel={close} />;
}
```

The other APIs use the same pattern with their own names:

```ts
import { CreateTableForm, useCreateTable } from "@azure/cosmosdb-resource-components/cassandra";
import { CreateCollectionForm, useCreateCollection } from "@azure/cosmosdb-resource-components/mongo";
import { CreateGraphForm, useCreateGraph } from "@azure/cosmosdb-resource-components/gremlin";
import { CreateTablesTableForm, useCreateTablesTable } from "@azure/cosmosdb-resource-components/tables";
```

## How the package is organised

Each entry exports four layers, so a host can adopt as much or as little as it needs:

| Layer                | What it gives you                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Headless core        | React-free host contract types, form models, validation, pricing, request builders, ARM client, services and strings |
| Hooks                | `useCreate…` and `useDelete…` controllers that own state, validation and submit                                      |
| UI                   | Fluent UI v9 forms and composable fields, styled through `styles` props                                              |
| Data-plane transport | `createDataPlaneTransport` over a host-owned Cosmos DB client                                                        |

Code that does not depend on the API (ARM client, host contract, throughput, the delete workflow, `FormFrame`, the
stylesheet contract and the shared fields) lives in an internal `src/shared` folder that every entry imports. The
entries never import each other.

## Supported hosts

| Host                        | Renders                                                       | Calls                                                           |
| --------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------- |
| Data Explorer or standalone | v9 forms in its side panel, Explorer gutters through `styles` | ARM **and** the data plane through the host's own Cosmos client |
| Azure Portal (React view)   | v9 forms in context panes, package default styles             | ARM only                                                        |
| Fabric                      | _(backlog)_                                                   | -                                                               |

See [Host integration](./docs/hosts.md) for the details.

## Scripts

```bash
npm install                 # also runs `prepare` -> generate:i18n-keys
npm run generate:i18n-keys  # src/nosql/core/strings/en/Resources.json -> en.generated.ts (gitignored)
npm run lint                # oxlint with the repository root rules
npm run format              # Prettier 3 (printWidth 120)
npm run typecheck           # tsc --noEmit (src + tests)
npm test                    # vitest
npm run build               # ESM + .d.ts into dist/
npm run dev                 # the mock UI playground, see docs/playground.md
npm run api:check           # api-extractor (api-extractor/*.json): fails if the public API differs from api-extractor/reports/*.api.md
npm run api:update          # after an intended API change: rebuild, then refresh api-extractor/reports/*.api.md and commit it
npm run verify              # generate, format:check, lint, typecheck, test, build, api:check
npm pack                    # local tarball for host experiments
```

Tests use at most two workers to limit contention between jsdom and Fluent UI suites without relaxing test timeouts.

English strings live in `src/nosql/core/strings/en/Resources.json` (same nested shape as Data Explorer's). Add or change
strings there, then run `npm run generate:i18n-keys`.

Dev-only: `package.json` `overrides` pin the `@fluentui/*` sub-packages to the versions in Data Explorer's
`package-lock.json`, so tests run on Explorer's Fluent v9 tree (consumers ignore `overrides`).

## Contributing

This project welcomes contributions and suggestions. Most contributions require you to agree to a
Contributor License Agreement (CLA) declaring that you have the right to, and actually do, grant us
the rights to use your contribution. For details, visit [Contributor License Agreements](https://cla.opensource.microsoft.com).

When you submit a pull request, a CLA bot will automatically determine whether you need to provide
a CLA and decorate the PR appropriately (e.g., status check, comment). Simply follow the instructions
provided by the bot. You will only need to do this once across all repos using our CLA.

This project has adopted the [Microsoft Open Source Code of Conduct](https://opensource.microsoft.com/codeofconduct/).
For more information see the [Code of Conduct FAQ](https://opensource.microsoft.com/codeofconduct/faq/) or
contact [opencode@microsoft.com](mailto:opencode@microsoft.com) with any additional questions or comments.

See [SUPPORT.md](../../SUPPORT.md) for how to file issues and [SECURITY.md](../../SECURITY.md) for how to report
vulnerabilities.

## Trademarks

This project may contain trademarks or logos for projects, products, or services. Authorized use of Microsoft
trademarks or logos is subject to and must follow
[Microsoft's Trademark & Brand Guidelines](https://www.microsoft.com/legal/intellectualproperty/trademarks/usage/general).
Use of Microsoft trademarks or logos in modified versions of this project must not cause confusion or imply Microsoft sponsorship.
Any use of third-party trademarks or logos are subject to those third-party's policies.

## License

[MIT](LICENSE)
