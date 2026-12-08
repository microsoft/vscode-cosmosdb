# Support

## Report an issue

In VS Code, open the Command Palette and run **Azure Cosmos DB: Report Issue…**. You can also use
[GitHub Issues](https://github.com/microsoft/vscode-cosmosdb/issues) to report bugs or request features. See the
[issue reporting guidelines](https://aka.ms/azCodeIssueReporting).

For a bug, include the VS Code and extension versions, where the extension runs (for example, locally or over SSH),
steps to reproduce the problem, and what you expected versus what happened. For a connection problem, include a redacted
report from [Diagnose Connection](#diagnose-a-connection). Review any report, logs, or screenshots before posting and
remove credentials and other sensitive information.

## Diagnose a connection

To enable Connection Diagnostics (Preview), set `cosmosDB.experimental.connectionDiagnostics.enabled` to `true` in
VS Code settings. It is off by default.

Right-click a Cosmos DB account, saved connection, or local emulator and choose **Diagnose Connection**. You can also run
**Cosmos DB: Diagnose Connection** from the Command Palette without opening the Workspace tree first, or use the
diagnosis action when an account cannot load its databases in the tree. The diagnostics picker reads saved connections
without changing them. If a connection is missing its saved connection string, reattach it to make it available in the picker.

In the NoSQL Query Editor, use **Diagnose Connection** in the toolbar to check the selected container with the editor's
connection. It runs the same base checks, including Azure settings when the account is known, and makes a read-only query
that returns no document contents. If the editor is disconnected, initializing, or switching connections, the button
opens a picker instead. Account-level diagnostics do not query items.

### Interpret the results

Diagnostics runs where the VS Code extension runs, whether that's locally, in WSL, over SSH, or in a dev container.

- **Azure account settings (control plane)** checks access to Azure Resource Manager and reads available network settings
  for accounts selected from Azure Resources. This does not confirm access to Cosmos DB data.
- **Cosmos DB data-plane access** uses the Cosmos DB SDK to read NoSQL database metadata. It follows the same credential
  selection as Query Editor without prompting for a data-plane sign-in. For other APIs this check is skipped, so a
  successful control-plane or DNS check does not confirm that the API is reachable.
- **Server address (DNS)** checks how the extension host resolves the hostname when an SDK error indicates name
  resolution, transport, a timeout, or possibly private routing. Public IP addresses are normal for public access.
  DNS results do not prove which route the SDK took or whether access was allowed.

The panel shows the endpoint used to configure the current probe. It does not show subsequent SDK routing decisions.
A credential acquisition timeout is reported separately from an SDK request timeout and does not trigger a Cosmos DB
DNS check. In **Account Overview access**, a successful metrics read may have no data points; a metric-level error
does not verify read access, even if Azure Monitor returned HTTP 200.

When a firewall denial identifies the network route, diagnostics distinguish public internet, VNet service endpoints, and
Private Link. For public requests, diagnostics show the outgoing IP locally when Cosmos DB reports it and compare it with
explicit IP or CIDR rules when the account settings are available. If public network access is disabled, adding an IP
or VNet service endpoint rule does not open access. For Private Link, check endpoint approval, private DNS, and routing.
Diagnostics does not change network settings.

Failed SDK checks show the stage and any available HTTP status and Cosmos DB substatus. For emulators, the results
distinguish connection refusals, timeouts, resets, and TLS failures on the configured endpoint; they do not infer the
emulator variant or port mappings. If an HTTPS connection to the emulator reports a TLS failure, check that the
configured port serves HTTPS rather than plain HTTP. The checks and Markdown report link to relevant troubleshooting
documentation.

On an Azure VM, managed identity requires an identity assigned to the VM and direct access to
[Azure Instance Metadata Service](https://learn.microsoft.com/azure/virtual-machines/instance-metadata-service) without a
proxy. A Dev Center identity is not the developer's credential inside Microsoft Dev Box. Use Microsoft Entra sign-in if
the extension host has no managed identity. The diagnostics log distinguishes identity discovery from token acquisition.
Acquiring a token does not grant Cosmos DB data-plane permissions or bypass network rules.

### Resolve missing data-plane permissions

**Cosmos DB data role required** means Cosmos DB reported missing NoSQL data-plane permissions. For supported Azure
accounts, if diagnostics verifies the principal that was denied access, **Add Data Contributor role** lets an authorized
user grant that principal account-wide read and write access after confirmation. If Azure saves the assignment but the
request fails, retrying from diagnostics targets the same assignment. Wait for the role to take effect, then select
**Re-run**. Diagnostics never assigns a role automatically.

### Share a diagnostics report

Use **Share report** to copy or save a redacted Markdown or JSON report. It includes the run ID but omits account
identifiers, endpoints, IP addresses, and Azure activity IDs.

**Show report** opens a local, read-only Markdown report. **Show Output** opens the local **Azure Cosmos DB** channel
with the same check log. These local views may contain SDK request origins and timings, proxy configuration flags,
authentication attempts, DNS addresses, and Azure activity IDs. The log does not show network hops, prove that a proxy
was used, or include tokens, account keys, HTTP payloads, or raw errors. Use the redacted report rather than the local
report or Output log when filing an issue.

## Microsoft Support Policy

Support for this project is limited to the resources listed above.
