# Playground

The playground is a development-only mock UI that runs the real forms, hooks, validation, pricing, request builders and
services against in-memory ARM, data-plane and proxy adapters. No Azure requests, credentials or emulator are used.
Mock success is not Azure acceptance: service-dependent outcomes, authentication, ARM long-running operations and real
service limits still need testing in a real host.

## Run it

```bash
npm install
npm run dev
```

Open the localhost URL printed by Vite. The playground imports the package source directly and uses React Fast
Refresh, so saving UI or hook changes updates the preview without building, packing or reinstalling the package.
Source updates may preserve form state through Fast Refresh; use **Reset scenario** to restore the original values.

`npm run playground:build` validates the browser bundle into the ignored `playground-dist` directory. The playground and
its fixtures are excluded from the published package and from the TypeScript library build.

## One tab per API

Select an API with the URL hash:

| Tab       | URL hash     | Playground files                        | Fixtures                                  |
| --------- | ------------ | --------------------------------------- | ----------------------------------------- |
| NoSQL     | `#nosql`     | `playground/App.tsx`, `Forms.tsx`       | `playground/manual-values.json`           |
| Cassandra | `#cassandra` | `playground/cassandra/CassandraApp.tsx` | `playground/cassandra/manual-values.json` |
| MongoDB   | `#mongo`     | `playground/mongo/MongoApp.tsx`         | `playground/mongo/fixtures.ts`            |
| Gremlin   | `#gremlin`   | `playground/gremlin/GremlinApp.tsx`     | `playground/gremlin/manual-values.json`   |
| Table     | `#tables`    | `playground/tables/TablesApp.tsx`       | `playground/tables/fixtures.ts`           |

Each API folder also has a `mockHost.ts`, which builds the host context from in-memory adapters. It is the best
working example of how a host wires the package. See [host integration](./hosts.md).

## Controls on every tab

- **Host**: Portal (ARM only) or Data Explorer (SDK routing and the explorer's sessions). Switching the host changes
  routing and host behavior, not the form's gutters.
- **Form layout**: Default (the "Recommended setup" forms) or Legacy (Data Explorer parity forms). Running a card in both
  layouts should produce the same request and outcome.
- **Theme**: light, dark or high contrast.
- **Host panel width**: 360, 470 or 640 px, or fill.
- **Account** preset or overrides, to try other capabilities.
- **Latency** and read or write **403** controls, to exercise error banners and retry.
- **Reset scenario**: restores seeded resources, failure settings and form state. Data persists across workflow
  switches otherwise.
- An inspector showing the requests that were sent (ARM URL and body, SDK call, proxy URL and CQL or payload) and the
  current resources.

## Per API notes

| API       | What is simulated                                                                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NoSQL     | Accounts A1-A12, pre-created databases, container cards C-01 to C-55 and design cards N-01 to N-20. Extra controls: Copilot (built-in, host callback or off), advisor provider and layout.          |
| Cassandra | Accounts K1-K7, seeded keyspaces and tables, 67 cards. Sessions E, E-RBAC, E-CS and E-SDK. A mock CQL proxy using the package's parser. A proxy that never answers (5 s timeout in the playground). |
| MongoDB   | Account presets M1-M7 with two seeded databases. Sessions E, E-RBAC, E-CS and E-SDK. A mock proxy that builds the full `createCollection` body and a "Proxy answers 403" control.                   |
| Gremlin   | Accounts G1-G5 and G7, 29 form cards, a **Column** preset per card column, "Fail the next graph write" for the partial-success retry. Sessions E, E-CS, E-SDK and E-SDK-RBAC.                       |
| Table     | Accounts T1-T7. Portal toggle for the `tablesDb.readOffer` hook. ARM `tables` and the data plane's `TablesDB` kept in sync. Sessions E, E-CS, E-SDK and E-SDK-RBAC.                                 |

Each API README has a Playground section that explains how to try its forms.

## Consuming the package in a host

Install the tarball, not `npm link`. Linking resolves the package outside the host's `node_modules`, which can
duplicate React and Fluent and stops the Portal build from externalising Fluent.

```bash
npm pack                                   # -> azure-cosmosdb-resource-components-<version>.tgz
cd <host> && npm install <path>/azure-cosmosdb-resource-components-<version>.tgz
```

- Each entry resolves through `exports` (`types`, `import`, `default`) and, for TypeScript with
  `moduleResolution: "node"`, through `typesVersions`. Jest needs the `default` condition. There is no root (`.`) entry;
  add one `exports` and `typesVersions` entry per new API type.
- After changing the package, run `npm pack` here and `npm install` in each host to refresh it.
