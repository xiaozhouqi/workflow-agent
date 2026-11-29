# Tech Stack — workflow-agent
## Languages and runtime
- TypeScript (erasable TS only, Node strip-only mode per the pi framework rules), running on Node.
- Single-process control plane; local single-user; no Docker.
## Core frameworks
- **LangGraph (TypeScript)** — control plane: typed state (`CameraTestState`), workflow graphs,
  routing between workflows/nodes, `interrupt()` for human-in-the-loop, checkpointer, `session.compact()`.
- **Pi coding-agent SDK** (the pi framework in this repo) — execution plane. The
  `piExecutionNode` wraps the SDK as an anti-corruption layer so graph code never touches pi internals
  directly. Tool registration via `registerTool`; `tool_call` hook for RBAC/guard/audit.
- **TypeBox / JSON Schema** — output contract for every tool result and report; schema doubles as
  runtime validator (schema == contract == docs).
- **Storage** — file-as-truth under `tasks/{taskId}/` + LangGraph checkpointer (SQLite or file; exact
  split is an open decision — see MEMORY.md).
- **Interfaces (MVP)** — thin local Web UI (submit → classification label → approval → report) on the
  same single-process HTTP backend as `POST /tasks` / `POST /tasks/{taskId}/review`, plus CLI
  submission.
## Workflows
- Defined **declaratively** in `src/orchestration/workflow-defs/*.yaml` (nodes, edges/branches,
  per-node timeouts/retry, `kind: human` approval gates); `npm run gen:workflows` validates and
  emits `src/orchestration/workflows/*.ts` + `registry.ts`. No hand-written LangGraph for the default
  path (`custom: true` only as an escape hatch). Tech Design §5.2.1.
- `stress_test` (stability test) — entry detection, field collection, validation with retry,
  execution behind approval gate(s), report.
- `red_line` — **stops at human review; NEVER auto-approves** (approval gate independent of
  confidence, Tech Design §5.1 safety sort).
- `regression` — issue parse → matched-case selection → repro & regression run → report.
- **Router is two-axis (Tech Design §5.1)**: (1) intent → workflow — rules first (device table /
  keywords / regex → `stress_test`/`red_line`/`regression`), LLM classification as backfill;
  (2) confidence gates human-confirmation level only: >=0.9 → build the task instance directly;
  0.6–0.9 → clarify/confirm node (`interrupt()`); <0.6 → `debug` (free Q&A / manual ticket).
  Confidence does **not** pick the workflow kind.
## LLM / AI layer
- LLM participation maps to Tech Design §5.6's five value classes (requirement parsing /
  parameterization, tool-chain orchestration & self-correction, result judging & root-cause
  attribution, report narrative, anomaly self-heal & review) and lands on the router / clarify /
  stability-judge / root-cause / reporter nodes (§5.1, §6). No invented fixed "N roles" list — §6 is
  workflow detail, not a role inventory.
- Provider: API-first and switchable. Self-host considered only if usage exceeds ~2M tokens/day
  (UNVERIFIED, re-check). Verify each provider's data-retention policy before shipping.
- Dev token usage: logged with soft alert; no hard ceiling.
- Outputs conform to the TypeBox/JSON Schema contract; fallback retry <=3 exp backoff → actionable
  prompt to the user.
- Eval set of 8 scenarios defines the AI quality bar (see `testing.md`).
## Packaging / UX (open)
- PRD assumed Electron desktop; Tech Design defines control plane + interfaces. Final packaging
  (Electron vs Tauri, target OS, signing, auto-update) is open — ask user when it matters.
## Tooling
- **Workflow generator**: `npm run gen:workflows` — reads `workflow-defs/*.yaml`, validates each
  against `workflow.schema.ts` (TypeBox) plus business constraints (node `id` uniqueness, edge
  targets exist, branches cover all node outputs, timeout/retry within §5.5 bounds, ≥1 exit node),
  and emits `workflows/*.ts` + `registry.ts` deterministically. Run it before `npm run check` when
  a definition changes; generated files are committed (Tech Design §5.2.1).
- Check: `npm run check` (full output). Tests: `./test.sh` for the repo's non-e2e suite; specific
  tests via vitest CLI from the package root. Per framework rules: no `npm run build`/`npm test`
  unless asked.
- Assistant: DeepSeek Harness, consuming `AGENTS.md` (appended workflow-agent section).
## Version pins / verification notes
- Framework selection facts verified from `research-workflow-agent.md` (Pi as runtime + external engine;
  8 built-in tools; Mode A sequential execution; `tool_call` hook `{block, reason}`).
- Pricing / quota / retention / preview-status facts: **last verified 2026-11-27**; re-verify before
  shipping anything dependent on them.
- Tech Design 附录 B external industry URLs were unverified at authoring time — do not cite as facts.