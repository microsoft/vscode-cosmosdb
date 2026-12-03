# CODA conformance

`package.json.externalSpecifications.coda` pins the Git repository, tracking ref, full commit SHA and feature directory.
The SHA, not the current branch tip, determines the downloaded revision. Update the pin deliberately when adopting
another revision; normal builds and unit tests never fetch or repin CODA.

Run these commands from the repository root:

```shell
npm run fetch-coda
npm run test:coda -- --detectors DX-001,DX-011,DX-020
npm run test:coda
npm run coda:check
```

The fetch command requires Git and access to the configured private Azure DevOps repository through your existing
Git credential helper. It does not accept or store tokens in the manifest. Each commit has an isolated checkout under
`.coda`; failed downloads preserve previous checkouts, and modified caches are rejected rather than reset.
No upstream executable, Python dependency, MCP process or Azure resource collector is run.

The test command verifies the pinned checkout and compiles the original `.feature` files with Cucumber's Gherkin
compiler. TypeScript bindings prepare fixtures and call production detector evaluations and the native registry.
Bindings cover DX-001 through DX-024, including production metric/log readers and explicit acquisition failures.
The harness renders the Account Overview recommendations in jsdom and checks the visible findings, observations,
and High/Medium tab counts.
The explicit subset command selects only those features; the unfiltered command selects **every** scenario and fails on
unsupported detectors, unbound steps, unsupported arguments or failed assertions. A selected subset is not a full
conformance pass. DX-004 can report observed zero consumption before there is enough history to recommend retirement.
Retirement requires verified existence and exact zero RU in every completed five-minute bucket for 30 consecutive days,
including coverage for every verified member of a shared offer. Missing or failed reads do not establish idleness.
These fixture-based checks do not replace acceptance tests against live Azure services or an actual VS Code webview.

The local `.coda/conformance.json` report records the source and extension revisions, whether the extension worktree
was dirty, the full scenario inventory, and outcome counts. This report and downloaded files are private, Git-ignored,
excluded from formatting/linting and excluded from VSIX packaging. Do not upload them to public logs or artifacts.
Public GitHub Actions execution is refused
unless an operator explicitly sets `CODA_TRUSTED_PRIVATE_RUNNER=1` on a genuinely trusted private runner.
Ordinary contributors without private-source access can run the infrastructure's synthetic unit tests without CODA.
`npm run test:coda-tools` checks download integrity and freshness relationships against disposable local Git repositories.
It runs as an independent yellow `coda-tools` branch alongside magenta Vitest and cyan migration-skill tests in both
`npm run vitest` and `npm run vitest:coverage`. Parser/binding regressions do not need private-source access.
Public CI against the original contracts requires an approved redistributable upstream bundle.

## Freshness check

`npm run coda:check` compares the configured `trackingRef` HEAD with the immutable pin without repinning or touching the
conformance cache. Equality exits 0; a mismatch exits 1 with exact upstream-ahead and upstream-behind commit counts.
Rewound, divergent and unrelated histories are distinguished. Authentication, missing refs/objects and network errors
also fail explicitly as unverifiable. History is fetched into a disposable bare repository, never checked out or executed.

The existing package-feed workflow has an independent `CODA Freshness` advisory job. It is temporarily disabled for all
hosted triggers with `if: ${{ false }}` until server-side verification and private-source access are needed. The job
appears as skipped, not as verified current; local `npm run coda:check` remains available.
When re-enabled, failures remain red without cancelling the package-feed job or adding dependencies to build/package
workflows. Keep this job optional in branch rulesets; required-check configuration is an owner responsibility and is not
changed by the workflow.
Push/manual runs can use an owner-configured read-only Azure DevOps `CODA_READ_TOKEN` secret. Git credentials also work
locally. **All pull requests receive no private-source token**, including same-repository PRs; without another authorized
credential the private-repository check fails as unverifiable, not as current. This metadata-only job does not run
private scenarios or publish their logs/artifacts.
