# Read-only code-migration handoff review

Use this review only to determine whether **new planning** may start. To review a plan's ordering or blocker clearance,
use [Readiness Gates](../phases/code-migration.md#readiness-gates). Neither review authorizes writes or execution.

1. Use the `inspect-migration-state.mjs --workspace <workspace> --phase code-migration` result. If it returns a
   blocked prerequisite, its `completion` describes that prerequisite, **not** execution history. For code migration
   itself, `ready` describes the accepted-model handoff; `complete` describes only the historical record.
2. Follow the diagnostic to the affected evidence. If a change needs locating, compare current paths and hashes
   (`--inputs source-evidence` for selected files) with the accepted inventory or consulted-file hashes. Read the current
   file and just enough accepted evidence to explain the difference. A hash mismatch does not tell you what changed.
   Edits to already accepted v2 `kind:"code"` or unselected application code need not block planning. Selected metadata,
   samples, DDL, documentation and untyped legacy evidence have no such exemption. Do not infer the kind from the filename.
3. Report current readiness and its evidence separately from the prior execution. If blocked, identify the earliest
   affected checkpoint, what must be reviewed there, and the next action. If code is unavailable, use the
   [schema-only response checklist](../phases/code-migration.md#schema-only-code-migration-requests).

Stop once the decision, impact, history and next action are supported. Open another artifact, consult
[Iterative Handoff](../phases/code-migration.md#iterative-handoff), or run a focused check only for a specific
unanswered question. For example, if the inspector returned only prerequisite diagnostics and history matters, check
`check-phase-completion.mjs --workspace <workspace> --phase code-migration` for the historical result. Do not repeat
unchanged checks, initialize a project, write a plan, repair artifacts, or refresh hashes.
