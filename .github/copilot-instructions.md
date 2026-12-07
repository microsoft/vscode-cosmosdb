# GitHub Copilot Instructions for vscode-cosmosdb

## Branch Naming

- Name new work branches `dev/<username>/<prefix>-<short-description>`, for example `dev/dshilov/test-vitest-loopback-only`.

## Critical Build Commands

| Command                | Purpose                                                      |
| ---------------------- | ------------------------------------------------------------ |
| `npm run build`        | **Build the project** (use this, NOT `npm run compile`)      |
| `npm run lint`         | Check for linting errors                                     |
| `npm run prettier-fix` | Format code                                                  |
| `npm run l10n`         | Update localization files after changing user-facing strings |

> **NEVER use `npm run compile`** - always use `npm run build` to build the project.

## Code Style

- **Keep functions to about one screen (~64 lines).** Review longer functions for separable responsibilities. Split
  functions over 100 lines where practical; choose meaningful boundaries rather than splitting to meet a line count.
- **Separate logical blocks with blank lines.** Within each block, put declarations first: single-line declarations before
  multiline declarations where dependencies and evaluation order allow. Follow the declarations with a blank line, then
  group related actions (such as property assignments) together. Separate actions, loops, and the final `return` into their
  own blocks with blank lines. Keep declarations local to the block they support; preserve scope and side-effect order.
- **Wrap comments at 120 characters**, the same as the code line width — do **not** wrap comments at 80. This applies to `//` line comments and `/* */` block comments. When reflowing, preserve URLs on their own line, blank `//` paragraph separators, and lint directives (e.g. `// oxlint-disable-next-line ...`).
- **Break comment lines at logical boundaries, not greedily at the character limit.** Prefer breaks at the end of a sentence or clause so each line reads as a coherent unit, and keep the lines reasonably balanced. Never leave a dangling orphan line with just a word or two (e.g. a lone `// 3).` or `// path.`); pull an earlier word down so the last line is substantial.
- The repository is formatted with **oxfmt** (`npm run prettier-fix`), not Prettier. Never run `npx prettier` — it uses different defaults (e.g. quote style) and will diverge from the repo format.

## Localization PR Reviews

- When reviewing localization PRs, including OneLocBuild translation handbacks updating `l10n/bundle.l10n.<locale>.json` or `package.nls.<locale>.json`, **ignore translation completeness**: missing translated entries, partial locale coverage, and values still identical to the English source. Do not request translations, reject the handback, or suggest manual translation edits solely for these gaps.
- **Continue reporting malformed localization changes** introduced by the PR: corrupted text or encoding artifacts (for example, literal `~007E;` instead of `~`), invalid JSON, and missing, added, or altered interpolation placeholders compared with the source string. A missing translation is not the same as a broken placeholder in an existing translation.
- This exception applies only to translation completeness in localization PRs. It does not waive review of source-code localization defects or the integrity of translated content.

## Localization

- Do **not** make direct changes to localization files inside the `l10n/` (e.g., `bundle.l10n.json`, `bundle.l10n.[lang].json`, etc.) folder or `package.[lang].nls.json` files (e.g., `package.nls.de.json`, `package.nls.fr.json`, etc.).
- To update strings used in `package.json`, modify `package.nls.json` only. Do **not** update the actual translation files.
- Regenerate changed localizable strings with `npm run l10n` at the validation point defined under **Validation, Commits, and Pushes**, rather than after each edit.
- Each `l10n.t()` translation key (the template string) must be **500 characters or fewer**. If a string exceeds this limit, split it into multiple separate `l10n.t()` calls and concatenate them (e.g., `l10n.t('Part one.') + l10n.t('Part two.')`).
- **Each translation key must contain translatable text or concepts beyond its placeholders.** If a string contains only interpolation, optionally joined by punctuation, symbols, or formatting, use a plain template literal instead of `l10n.t()`; there is nothing to translate. Examples: `` `${check}: ${reason}` `` (not `l10n.t('{check}: {reason}', ...)`), `` `${percent}%` `` (not `l10n.t('{percent}%')`), `` `${label} — ${share}` `` (not `l10n.t('{label} — {share}')`). Keep the interpolated values localized where they are defined.
- **Keep decorative symbols out of the translation key.** Emoji and other decoration should be concatenated in code, not embedded in the key — e.g. `'❌ ' + l10n.t('Command failed:')`, not `l10n.t('❌ Command failed:')`.
- **Do not hardcode punctuation that is locale-dependent.** In particular, keep a trailing colon **inside** the translated string (e.g. `l10n.t('Database:')`), do **not** rewrite it as `l10n.t('Database') + ':'`. Colon spacing/glyph varies by locale (French uses a narrow no-break space `Type :`, CJK uses fullwidth `：`), so translators must control it.
- Distinguish **label-colon** from **sentence-colon**: a trailing colon that is natural sentence punctuation introducing following detail (e.g. `l10n.t('The query has syntax errors:')`) is fine and should be left as-is; it is not the same anti-pattern as a short UI label.
- When auditing keys, the source-of-truth catalog of all extracted `l10n.t()` template strings is `l10n/bundle.l10n.json` (regenerated by `npm run l10n`).

## Webview tRPC Routers

- Define webview tRPC procedures in `src/panels/trpc/routers/`. Tab classes own panel lifecycle and state, supply the router
  context, and connect the router via `attachTrpc`.
- Use `src/panels/trpc/appRouter.ts` to compose routers that share `common` or combine multiple router modules. A standalone
  router can be attached directly.

## Accessibility Skill Routing

- When implementing or modifying UI in React/Fluent UI webviews (for example under `src/webviews/`), use the `accessibility-aria-expert` skill.
- Apply the skill for ARIA labeling, tooltip accessibility, keyboard/focus behavior, status announcements, and dialog focus management.
- Keep all user-facing accessibility messages localizable and follow the Localization rules above.

## Telemetry Skill Routing

- When adding, modifying, or reviewing telemetry — any `callWithTelemetryAndErrorHandling` call, any `context.telemetry.properties`/`measurements` assignment, any helper that mutates an `IActionContext` to record stats, or any new telemetry event name — use the `telemetry-best-practices` skill.
- Apply the skill specifically to verify that no PII/EUII (file names, paths, resource names, IDs, queries, free-form user input, raw error messages) is emitted, and that properties vs. measurements, naming, and error categorization follow the repo conventions.

## Validation, Commits, and Pushes

- **During ordinary edits:** review the diff; reserve linting, formatting, localization generation, builds, and test runs for
  an explicit user request or preparation for a push, except for the finalization and targeted-test cases below.
  Starting or finishing an ordinary task is not itself a trigger for these commands.
- **On an explicit validation request:** run only the requested checks or generators. After completing ordinary work, the
  agent may ask whether to run checks or file-changing tasks such as lint fixes, formatting, or localization generation;
  wait for approval before running them.
- **Before a commit without a push:** at most run formatting and linting; reserve builds, tests, and localization generation
  for their other triggers in this section. Use individual commands rather than `npm run pre-commit`, which also runs
  builds, localization generation, and tests.
- **Before a push:** run the applicable steps in the validation sequence below against the changes being pushed. A combined
  commit-and-push request follows this rule; include any generated changes in the commit before pushing.

### Independent correctness review

Before pushing a behavior change, get a fresh, read-only review of the diff from the PR's actual base to the exact
head being pushed. For stacked PRs, use the predecessor branch as the base. Give the reviewer the spec or acceptance
criteria and the diff, without the implementer's rationale. A green build or test run does not replace this review.

- Trace changed behavior from input through validation, fallback, side effects, and the observable result. For
  external responses, distinguish valid empty data from malformed data and failed requests. Verify when a retry,
  next-page request, or broader query is allowed, and whether partial data can produce a result.
- Report each finding with the code location, a concrete reproducer, and expected versus actual behavior. Address
  confirmed bugs with a focused regression before pushing, or record the user's explicit decision to defer them.
- For CODA-related changes, verify detector behavior with conformance tests and extension-specific response handling
  with focused regressions. Document intentional differences rather than treating a parity pass as coverage for both.
- Rerun the affected review after fixes that change behavior. If an independent reviewer is unavailable, state that
  explicitly rather than counting a self-review as independent.

### Multi-step and autonomous work

For a planned series of actions, including work delegated to subagents, or when running in autopilot or allow-all mode:

1. Complete all planned implementation work and integrate all subagent results before entering finalization.
   Pass this timing policy to subagents; they must leave final validation and repository-wide generators to the coordinating
   agent rather than running them independently after each subtask.
2. Write or update the necessary tests during finalization, once implementation is complete, rather than while the design
   and code are still changing. An explicit user request for test-first work overrides this timing.
3. Run the applicable steps in the validation sequence below on the integrated result at the end, even if no push is requested.
   Follow its completion gate and three-iteration recovery limit.

**Targeted-test exception:** when continuing implementation requires test feedback, run only the specific tests needed to
unblock the next change, not the full suite. If that requires a new or updated test, limit the early test work to that case.

### Validation sequence

> **Verify every command's exit code.** A command has passed only when its process exits with code `0`; seeing the npm command
> banner or no error output is not sufficient. Some tools in this repository can terminate silently with exit code `255`.
> When the execution tool does not report the exit code reliably, capture and print it explicitly, and fail the shell command
> when it is nonzero. Do not continue to the next validation step after a nonzero exit.

1. **Localization** — If any user-facing strings were added, modified, or removed, run:
   ```bash
   npm run l10n
   ```
2. **Formatting** — Run oxfmt and verify that it exits with code `0`:
   ```bash
   npm run prettier-fix
   ```
   Do not infer success from a clean `git status`: the formatter may have exited before processing files.
3. **Linting** — Run the complete lint suite to confirm there are no linting errors:
   ```bash
   npm run lint
   ```
4. **Build** — Run all configured TypeScript build targets:
   ```bash
   npm run build
   ```
5. **Tests** — Apply both checks:
   1. **Does the diff change behavior or tests?** Run tests when the diff changes business logic, other runtime behavior,
      executable skill behavior, or tests themselves (including fixtures and snapshots). Skip tests for documentation and
      metadata-only edits, such as Markdown prose or JSON metadata. File extension alone does not determine scope:
      JSON that controls runtime behavior and Markdown that directs skill execution count as behavior changes.
   2. **Which tests are affected?** Run only added or modified tests and existing tests that exercise the changed behavior.
      Pass explicit test-file paths to `npx --no-install vitest run`; use the relevant runner for affected E2E or package tests.
      Run `npm run test:migration-skill` only when migration skill behavior or its tests change, not for unrelated changes
      or migration UI changes alone. Leave full suites and unrelated packages (such as the Chevrotain-based parser) to CI
      unless the user explicitly requests them. The root `npm run vitest` script also runs migration skill tests,
      even when Vitest receives file selectors.

> **Completion gate (validation sequence only):** once this sequence is started, the agent must not finish or terminate until
> every applicable step has run and exited with code `0`, except when pausing for user guidance as described below.
> This gate does not require starting the sequence after ordinary edits or an isolated requested check.
>
> **Recovery limit:** after the initial failure, perform at most **three fix-and-recheck iterations** across the entire
> sequence, not three per command or subagent. Each iteration consists of applying fixes and rerunning the affected steps,
> including earlier steps invalidated by those fixes, then continuing the remaining sequence in order.
> If failures remain after the third iteration, or progress is blocked earlier, stop, summarize the remaining failures and
> attempted fixes, and ask the user how to proceed. Wait for their response before another iteration; do not claim success
> or push while validation is incomplete.
