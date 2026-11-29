# Development Rules

## Conversational Style

- Keep answers short and concise
- No emojis in commits, issues, PR comments, or code
- No fluff or cheerful filler text (e.g., "Thanks @user" not "Thanks so much @user!")
- Technical prose only, be direct
- Use concise, clear, simple language. Define unavoidable jargon before using it.
- Explain non-trivial designs and problems as: problem, concrete example or short trace, then solution. State why the solution is necessary and distinguish it from optional complexity.
- Prefer concrete behavior and small illustrations over abstract summaries, dense terminology, or unexplained lists of changes.
- When the user asks a question, answer it first before making edits or running implementation commands.
- When responding to user feedback or an analysis, explicitly say whether you agree or disagree before saying what you changed.

## Code Quality

- Read files in full before wide-ranging changes, before editing files you have not fully inspected, and when asked to investigate or audit. Do not rely on search snippets for broad changes.
- Before recommending a fix design, check how sibling implementations (other adapters, providers, commands) handle the same concern, and follow that pattern. If you deviate, say why.
- No `any` unless absolutely necessary.
- Never tell the members of a typed union apart with `in` (`"report" in entry`): make it a tagged union (a `kind` field) and switch on the tag. `in` is only for values of unknown type at a trust boundary (wire input, files, Node errors), for feature detection, and for stored or frozen wire formats that a version bump would have to change (say so in a comment).
- No runtime checks of values whose types TypeScript already guarantees (no `typeof`/`instanceof`/`Array.isArray`/shape guards on typed parameters, typed callback results or typed declarations). Validate only at decided trust boundaries (wire input, schema-checked arguments and params).
- Never compare values by serializing them (`JSON.stringify`, canonical JSON, a joined text key): it allocates on every comparison, also when nothing changed. Compare by identity where the value is shared, else field by field (a set of names: same size and each name in the other). Where a text key is unavoidable (a `Map` key), build it once and keep it.
- Inline single-line helpers that have only one call site.
- Check node_modules for external API types; don't guess.
- **No inline imports** (`await import()`, `import("pkg").Type`, dynamic type imports). Top-level imports only.
- In `packages/coding-agent`, resolve package assets through helpers in `src/config.ts`. Do not use `__dirname` directly; the helpers account for source checkouts, npm installations, and standalone binaries.
- Never remove or downgrade code to fix type errors from outdated deps; upgrade the dep instead.
- Use only erasable TypeScript syntax (Node strip-only mode) in code checked by the root config (`packages/*/src`, `packages/*/test`, `packages/coding-agent/examples`): no parameter properties, `enum`, `namespace`/`module`, `import =`, `export =`, or other constructs needing JS emit. Use explicit fields with constructor assignments.
- Always ask before removing functionality or code that appears intentional.
- Do not preserve backward compatibility unless the user asks for it.
- Never hardcode key checks (e.g. `matchesKey(keyData, "ctrl+x")`). Add defaults to `TUI_KEYBINDINGS` (`packages/tui`) or `APP_KEYBINDINGS` (`packages/coding-agent`) so they stay configurable.
- Never modify `packages/ai/src/models.generated.ts` directly; update the catalog definitions in `packages/ai/catalog/` instead (see its README), then regenerate. Including the resulting `models.generated.ts` diff is always OK, even if regeneration includes unrelated upstream model metadata changes. The generated model data in `packages/ai/src/providers/data/` is gitignored: never stage it, and don't look for it in git history.

## Chord v2 Code Style

Binding for Chord v2 (`packages/chord/src/`) and its tests, when writing and when reviewing. The model is pi-durable's source.

- Files: one concept per file, named after it; no one-helper files, no grab-bag files. First line: a comment saying what the file is for. Order: imports, exported types, then the public entry point first and its helpers below it in the order they are used; constants right above their first user. A blank line between top-level declarations. Split files by concept, never by size: one concept may take a long file (up to about 1,000 lines is fine); a second concept in a file is the reason to split.
- Functions: every export has a one-line doc comment saying what it does or guarantees. Inline comments explain a non-obvious why (cost, race, decided rule), never what the next line does. Short functions with one job (about 40 lines needs a reason; one `switch` over a tagged union is fine). No boolean flag parameters that switch behaviour: two functions or a tagged value. Never write the same lines twice. Context last: required args, then `context`/`ctx` (always required, as in Durable; optional only on error-reporting paths), then optional args.
- Types and checks: tagged unions for every state and result. Casts only where TypeScript cannot express a decided invariant, each with a short why. Every remaining runtime check names the trust boundary it serves (wire input, schema-checked params and arguments, declaration policy the types cannot express). Same-host values are plain data, immutable by convention: never copied, frozen or walked to enforce it; freeze only Chord-owned metadata when a decision says so. No defensive code against broken adapters, callers or our own modules.
- Cost and memory: no hot-path work a decision did not ask for (walks, copies, compilations, per-call allocations). The function doing counted work counts it through its context; call sites never count for others. Caches are `WeakMap`s keyed by their owner, each with a GC test; no module-level strong caches.
- Names and API: the design's vocabulary (`params`, `binding`, `principal key`), no invented synonyms; decided `ChordError` codes and reasons. Export only what a later layer or app needs. No dev or test modes, no unrequested options.
- Tests: one test file per source file, one `describe` per mechanism, the layer spec's test list case by case; cost guards through the in-memory telemetry adapter; GC tests for every cache and binding. Every slice also adds one or more runnable examples in `packages/chord/test/examples/NN-topic.ts`, one topic each, numbered across slices, written as references for Chord's users (Durable's `test/examples/` format: header with what it shows and how to run it, commented steps, printed results).
- Slices: Chord v2 is built in vertical slices (`packages/chord/docs/slices.md`). Implementers and reviewers read the slice spec, the feature map in `slices.md` and the whole of `packages/chord/docs/design.md` in full, and check the work against all three; slice specs cite design sections for orientation, not as a reading limit.
- Deferred work: anything left to a later slice goes into the section "Carry-over" of `packages/chord/docs/slices.md` under that slice, in the same change; a slice's spec and build include every entry of its section.
- Before reporting: re-read every changed file top to bottom as a stranger would; each file must be understandable without jumping around. Then `npm run check` and the layer's tests.

## Reviews

- When reviewers (subagents or other sessions) report while others are still reviewing, do not summarize or relay their findings piecemeal. Wait until every report is in, then give one report that covers all of them.

## Commands

- After code changes (not docs): `npm run check` (full output, no tail). Fix all errors, warnings, and infos before committing. Does not run tests.
- `apps/p2` is outside the root check and the root tests. After p2 changes also run `cd apps/p2 && npm run check`; p2's suite is `cd apps/p2 && npm test` (TUI tests need Node 26, browser tests need `CHROMIUM_BIN`).
- Run `npm run build` whenever something needs built output (`dist/`): tests or benchmarks that import built packages, Durable's workerd suite. The full suites of Chord and Durable need it: Chord's tests that start Node processes or bundle with esbuild load workspace packages from `dist/` (the rest run from source by its vitest config), and Durable imports pi-ai's `utils/*`, which have no source export. Never use it to type check or lint: that is `npm run check`, the preferred check.
- Never run `npm test` unless requested by the user.
- Never run the full vitest suite directly: it includes e2e tests that activate when endpoint/auth env vars are present. For all non-e2e tests, run `./test.sh` from the repo root. It runs `packages/*` only. Otherwise run specific tests from the package root:
  - Vitest: `node "$(git rev-parse --show-toplevel)/node_modules/vitest/dist/cli.js" --run test/specific.test.ts`
  - `packages/tui` (`node:test`): `node --test test/specific.test.ts`
- If you create or modify a test file, run it and iterate on test or implementation until it passes.
- For `packages/coding-agent/test/suite/`, use `test/suite/harness.ts` + the faux provider. No real provider APIs, keys, or paid tokens.
- When regressions tests for fixing a github issue, add a comment with the github issue number next to the test.
- For ad-hoc scripts, `write` them to a temp file (e.g. `/tmp`), run, edit if needed, remove when done. Don't embed multi-line scripts in `bash` commands.
- Never commit unless the user asks.

## Dependency and Install Security

- Treat npm dep and lockfile changes as reviewed code. Direct registry deps, including internal workspace deps, stay pinned to exact versions.
- When updating `undici`, you MUST read its changelog/release notes for the target version and evaluate whether any changes may affect functionality before applying the update.
- Hydrate/update locally with `npm install --ignore-scripts`; clean/CI-style with `npm ci --ignore-scripts`. Don't run lifecycle scripts unless the user asks.
- If dep metadata changes, refresh `package-lock.json` with `npm install --package-lock-only --ignore-scripts`.
- If `packages/coding-agent/install-lock/` needs regen, run `node scripts/generate-coding-agent-install-lock.mjs` (verify with `--check` or `npm run check`). New deps with lifecycle scripts require review and an explicit allowlist entry in that script; never add one silently.
- Pre-commit blocks lockfile commits unless `PI_ALLOW_LOCKFILE_CHANGE=1`. Don't bypass unless the user wants the lockfile change committed.

## Git

Multiple pi sessions may be running in this cwd at the same time, each modifying different files. Git operations that touch unstaged, staged, or untracked files outside your own changes will stomp on other sessions' work. Follow these rules:

Committing:

- Only commit files YOU changed in THIS session.
- Stage explicit paths (`git add <path1> <path2>`); never `git add -A` / `git add .`.
- Before committing, run `git status` and verify you are only staging your files.
- `packages/ai/src/models.generated.ts` may always be included alongside your files.
- Message format: `{feat,fix,docs}[(ai,tui,agent,coding-agent)]: <commit message> (optionally multiple lines)`. Message is informative and concise.

Never run (destroys other agents' work or bypasses checks):

- `git reset --hard`, `git checkout .`, `git clean -fd`, `git stash`, `git add -A`, `git add .`, `git commit --no-verify`.

If rebase conflicts occur:

- Resolve conflicts only in files you modified.
- If a conflict is in a file you did not modify, abort and ask the user.
- Never force push.

## Issues and PRs

See `CONTRIBUTING.md` for the contributor gate (auto-close workflows, `lgtm`/`lgtmi`, quality bar).

When reviewing PRs:

- Do not run `gh pr checkout`, `git switch`, or otherwise move the worktree to the PR branch unless the user explicitly asks.
- Use `gh pr view`, `gh pr diff`, `gh api`, and local `git show`/`git diff` against fetched refs to inspect PR metadata, commits, and patches without changing branches.
- If you need PR file contents, fetch/read them into temporary files or use `git show <ref>:<path>` without switching branches.

When creating issues:

- Add `pkg:*` labels for affected packages (`pkg:agent`, `pkg:ai`, `pkg:coding-agent`, `pkg:tui`); use all that apply.

When posting issue/PR comments:

- Write the comment to a temp file and post with `gh issue/pr comment --body-file` (never multi-line markdown via `--body`).
- Keep comments concise, technical, in the user's tone.
- End every AI-posted comment with the AI-generated disclaimer line specified by the originating prompt (e.g. `This comment is AI-generated by `/wr``).

When closing issues via commit:

- Include `fixes #<number>` or `closes #<number>` in the message so merging auto-closes the issue. For multiple issues, repeat the keyword per issue (`closes #1, closes #2`); a shared keyword (`closes #1, #2`) only closes the first.

## Writing p2 plugin code

Before writing or reviewing plugin code in `apps/p2` (server and worker facets, contracts, stores), read [apps/p2/docs/plugin-practices.md](apps/p2/docs/plugin-practices.md) in full and follow it.

## Working on p3 (Pi Roam) packages

Work on a p3 (Pi Roam) package in `apps/p3` starts by reading [apps/p3/docs/README.md](apps/p3/docs/README.md), then the guides it lists, in its order, in full. Follow them.

## Building p2's web UI

For building or changing p2's web UI (`apps/p2`), load and follow [.pi/skills/p2-ui.md](.pi/skills/p2-ui.md).

## Testing pi Interactive Mode with tmux

For testing pi's interactive mode, load and follow [.pi/skills/interactive-testing.md](.pi/skills/interactive-testing.md).

## Changelog

Location: `packages/*/CHANGELOG.md` (one per package).

Sections under `## [Unreleased]`: `### Breaking Changes` (API changes requiring migration), `### Added`, `### Changed`, `### Fixed`, `### Removed`.

Rules:

- All new entries go under `## [Unreleased]`. Read the full section first and append to existing subsections; never duplicate them.
- Released version sections (e.g. `## [0.12.2]`) are immutable; never modify them.
- Do not create changelog entries when the work targets a branch other than `main`

Attribution:

- Internal (from issues): `Fixed foo bar ([#123](https://github.com/earendil-works/pi/issues/123))`
- External contributions: `Added feature X ([#456](https://github.com/earendil-works/pi/pull/456) by [@username](https://github.com/username))`

## Releasing

For release preparation, publishing, verification, or recovery, load and follow [.pi/skills/release.md](.pi/skills/release.md).

## User Override

If the user's instructions conflict with any rule in this document, ask for explicit confirmation before overriding. Only then execute their instructions.

# workflow-agent — Build Instructions (appended per user request)

> Appended to the pi framework's own `AGENTS.md` at the user's request. The `# Development Rules` section above governs the pi framework itself. This section governs building the **workflow-agent** product that runs on top of / alongside the pi framework. Where this section conflicts with the development rules above for product code, this section and the linked PRD + Tech Design are authoritative for the product; the framework rules remain authoritative for pi framework internals (`packages/*`).

## What this project is

- **workflow-agent**: an AI assistant that guides a novice user through a real business workflow. MVP is a  camera-domain test assistant: user submits a stability-test task, the assistant collects required  fields, validates them, runs the workflow with human-in-the-loop approvals, and reports results.
- Authoritative scope (user-confirmed 2026-11-27): the **Tech Design** `agent_docs/tech-workflow-agent.md`.  The PRD `agent_docs/PRD-workflow-agent-MVP.md` provides product/vision background; its superseded specifics  (Electron-only control plane internals, mock-only WorkflowProvider, Enter-only confirmation) are  not the build target. Where they conflict, Tech Design wins.

## Reference files (in this repo)

- `agent_docs/PRD-workflow-agent-MVP.md` — product requirements (background, product constraints)
- `agent_docs/tech-workflow-agent.md` — architecture/spec (authoritative build target)
- `agent_docs/research-workflow-agent.md` — framework-selection research (background)
- `agent_docs/MEMORY.md` — decisions, progress, open questions (update after each session)
- `agent_docs/REVIEW-CHECKLIST.md` - Checklist for reviewing changes to the workflow-agent product (check after each generation)
- `agent_docs/project_brief.md`, `agent_docs/tech_stack.md`, `agent_docs/testing.md`,  `agent_docs/code_patterns.md`, `agent_docs/product_requirements.md` — supporting setup docs

## Target architecture (from Tech Design)

- **Dual-plane**: LangGraph control plane (planning/orchestration/state/human-in-the-loop) + Pi  execution node (`piExecutionNode` anti-corruption layer wrapping the pi coding-agent SDK).
- **3 workflows**: `stress_test`, `red_line` (stops at human review; NEVER auto-approve),  `regression`.
- **Three-layer defense**: per-node timeout/retry -> `interrupt()` human-in-the-loop -> global  circuit breaker. Bounded (Tech Design §5.5): per-node retry max 2 + backoff (red-line exec 30min /  stress collect 20min timeouts); global steps <=30, wall time <=48h; N consecutive node failures trip  the circuit breaker -> task `failed` + partial report, then human takeover.
- **Router is two-axis (Tech Design §5.1)**: (1) intent -> workflow, rules first (device table /  keywords / regex -> `stress_test` / `red_line` / `regression`), LLM classification as backfill;  (2) confidence only gates how much human confirmation is needed: >=0.9 -> build the task instance  directly, 0.6-0.9 -> clarify/confirm node (`interrupt()`, hangs without occupying the execution  flow), <0.6 -> `debug` (free Q&A / manual ticket). Confidence does NOT pick the workflow kind.
- **Safety gate is separate from confidence**: `red_line` (and `stress_test` with online/production  risk) always require human approval, at any confidence level.
- **Storage**: file-as-truth under `tasks/{taskId}/` + SQLite checkpointer; use the Tech Design  restore strategy; `session.compact()` when context grows.
- **Where the agent loop adds value (Tech Design §5.6 — five value classes)**: requirement parsing  & parameterization, tool-chain orchestration & self-correction, result judging & root-cause  attribution, report generation & narrative, anomaly self-heal & review. Concretely LLM participates  via the router / clarify / stability-judge / root-cause / reporter nodes (§5.1, §6). There is no  "N roles in §6" list — §6 is workflow detail, not a role inventory.
- **MVP interfaces**: single-process control plane with a thin local Web UI (submit form -> Router  result & workflow label -> `interrupt()` approval buttons -> report page) plus HTTP + CLI  submission; all three surface the same single-process backend.  `POST /tasks/{taskId}/review {decision, by}` resumes an `interrupt()`.
- **Tool safety**: per-node `customTools` allowlist; no wide built-in tools; `tool_call` RBAC guard.
- **Zero Pi modification (mandatory)**: `packages/*` in the pi monorepo stay untouched; product code  only adds new files outside `packages/*` (Tech Design §9). Never edit pi source, including inside  our own `camera-test-assistant/` (which lives beside, not inside, `packages/*`). `camera-test-assistant/` is a standalone project (not a workspace member): its `package.json` depends on `@earendil-works/pi-coding-agent` via `file:../packages/coding-agent`; after any pi change run `npm run build` to refresh `dist/`.

## Build workflow (that the assistant must follow)

1. Plan the smallest useful first feature and how to check it (informed by PRD P0 + Tech Design §7).
2. Wait for the user's approval of that plan.
3. Implement within the agreed scope; fix any failures in the agreed scope.
4. Report what changed and what was actually checked — never claim checks you did not run.

## Constraints from the PRD that still hold

- Single-user local tool; no Docker; local SQLite + file-as-truth storage; audit log with PII  redaction (hash/summary) and source markers on tool returns.
- TypeBox/JSON Schema output contract + structured error codes; TS strict.
- Dev token usage: no hard ceiling, but log usage and raise a soft alert; fallback retry <=3 with  exponential backoff then an actionable prompt to the user; never auto-bypass a  `BUSINESS_RULE_REJECTED` outcome.
- Provider strategy: API-first and switchable; self-host only if > ~2M tokens/day (unverified —  re-verify before relying on it); verify each provider's data retention policy before shipping.
- Eval set of 8 scenarios carries the AI-check bar (see `agent_docs/testing.md`).

## Open decisions / unknowns (record in MEMORY.md, do not invent answers)

- LangGraph TS checkpointer: SQLite vs file-as-truth (Tech Design keeps both; details open).
- Real provider API contract/auth/error mapping; target OS/signing/auto-update; MCP Gateway P1 boundary.
- Tech Design 附录 B external URLs were unverified at authoring time (sandbox had no internet).
- Pricing/quota/retention/preview-status facts: **Last verified 2026-11-27**. 