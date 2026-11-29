# Code Patterns — workflow-agent

> 
> Real conventions for this codebase, distilled from the Tech Design and the pi framework rules.
> The `piExecutionNode` anti-corruption layer binds them together. Apply these before inventing new ones.
> Why an agent loop here instead of a classic if-else pipeline (Tech Design §5.6 five value classes):
> long-tail requirement parsing & parameterization, tool-chain orchestration & self-correction, result
> judging & root-cause attribution, report narrative, and anomaly self-heal/review. A fixed pipeline
> cannot self-correct mid-run or narrate failures across a 30-node, multi-hour workflow; the loop can.

## Layout

Mirror the Tech Design §7.2 tree exactly; do not invent alternate layouts:

- `src/orchestration/` — LangGraph control plane.
  - `state.ts` — the single `CameraTestState` / `StageResult` type definition.
  - `nodes/` — `classifier.ts` (Router: rules → LLM → confidence → clarify/debug), `pi-executor.ts`
    (`piExecutionNode`: the one wrapper around the pi coding-agent SDK; graph code must not import pi
    internals directly), `registry.ts` (node registry), `reporter.ts`, plus any per-workflow node.
  - `workflows/` — generated output only (Tech Design §5.2.1): `registry.ts` (workflow registry, §5.2,
    synced by the generator) plus one graph file per workflow (`stress-test.ts`, `red-line.ts`,
    `regression.ts`), each with an `AUTO-GENERATED` header. Do NOT hand-edit; change the definition
    file and run the generator.
  - `workflow-defs/` — the user-editable, LangGraph-free source of truth: one `.yaml` per workflow
    (`<name>.yaml`) plus `workflow.schema.ts` (TypeBox schema the generator validates against). This is
    where a workflow is created or changed (§5.2.1).
- `scripts/` — `gen-workflows.ts`: validates `workflow-defs/*.yaml` against the schema + business
  constraints, then emits `workflows/*.ts` and rewrites `registry.ts` (deterministic; `npm run   gen:workflows`).
- `src/pi-integration/` — `session-factory.ts` (createAgentSession factory) and `event-bridge.ts`
  (session.subscribe → control-plane events → `logs/workflow.log` + metrics).
- `src/storage/` — `file-store.ts` (file-as-truth read/write, atomic temp+rename) and `checkpoint.ts`
  (SQLite checkpointer wiring).
- `src/index.ts` — thin local Web UI (submit → classification label → approval → report) + HTTP/CLI
  submission entry point (MVP, single process, one HTTP backend).
- `.pi/` — real pi resource dirs, auto-loaded by DefaultResourceLoader: `skills/` (e.g.
  `red-line-run/SKILL.md`), `prompts/` (e.g. `red-line-template.md`), `extensions/` (optional).
- `tasks/{taskId}/` — file-as-truth per task (§5.4): `task.json`, `state.json`, `env/`, `logs/`
  (`workflow.log` control-plane + `pi-session.jsonl` pi-side + `device.log`), `artifacts/`,
  `checkpoints/`, `report/`. Audit lives in the `logs/` JSONL track — there is NO `audit.jsonl`.
- TypeBox/JSON Schema contracts live with the code they validate (no separate `schemas/` dir in the
  §7.2 tree); schema == contract == runtime validator.

## Conventions

- **Erasable TS only** (Node strip-only): no parameter properties, no `enum`, no `namespace`/`import =`,
  no inline imports. Explicit fields with constructor assignments.
- No `any` unless absolutely necessary; check `node_modules` for external API types rather than guessing.
- TypeBox schema is the single source of truth for any tool input/output; never write a second,
  drifting validator.
- Structured error codes everywhere; `BUSINESS_RULE_REJECTED` maps to "surface to human", never bypass.
- Audit every tool call and every review action; store hashes/summaries of sensitive values, plus a
  source marker tagging the return's origin.
- Never hardcode secrets; provider keys come from env/secret store, never files or logs.
- **Zero Pi modification**: never edit the pi monorepo `packages/*` (Tech Design §9); product code only
  adds new files outside `packages/*`.

## Workflow construction (LangGraph)

- **Default path is declarative, not hand-written TS** (Tech Design §5.2.1): edit
  `workflow-defs/<name>.yaml` (nodes with `kind: pi | control | human`, `edges`/`branches`,
  per-node `timeoutMs`/`retry`, `tools` allowlist) → run `npm run gen:workflows` → the generator
  validates and emits `workflows/<name>.ts` + updates `registry.ts`. No LangGraph API knowledge
  needed to define or change a workflow.
- Escapes: a definition with `custom: true` stays hand-written (generator skips it but keeps it
  registered); use it only for Graph API special cases — not the default.
- Define a per-workflow typed state; keep it the only way to pass data between nodes.
- One node = one responsibility. Gateway nodes use `interrupt()` and resume on the review decision
  (`POST /tasks/{taskId}/review {decision, by}`).
- Router node is two-axis (Tech Design §5.1): rules first (device table / keywords / regex) route
  intent → `stress_test`/`red_line`/`regression`; LLM classification backfills when rules miss;
  confidence only decides human-confirmation level (>=0.9 build directly, 0.6–0.9 clarify `interrupt()`,
  <0.6 `debug`). Confidence does NOT pick the workflow kind; `red_line` + production `stress_test`
  always hit the approval gate.
- Because the checkpointer is part of the loop, keep node inputs/outputs serializable; store heavy
  artifacts on disk under `tasks/{taskId}/` rather than inside graph state.
- Call `session.compact()` when context grows beyond comfortable bounds (Tech Design §8.1 bloat risk).

## Defenses (three layers)

1. Per-node timeout + retry (Tech Design §5.5: retry max 2 default, exponential backoff; red-line exec
   timeout 30min / stress collect 20min). Distinct from the PROVIDER/API fallback chain (<=3 with
   backoff) — the two numbers are separate knobs; do not conflate them.
2. `interrupt()` human-in-the-loop at any irreversible/externally visible step.
3. Global circuit breaker tripping on repeated failures (Tech Design §5.5): steps <=30, wall time <=48h;
   N consecutive node failures -> `failed` + partial report, human takeover.

## Tool registration

- Use `registerTool` to expose only the tools a node is allowlisted for; no wide built-ins on default.
- The `tool_call` hook enforces RBAC (`{block, reason}`) and emits the audit event before execution.

## Anti-corruption boundary

- `piExecutionNode` is the only place that knows the pi SDK contract. If pi's contract changes, only
  this node changes — graph state and schemas stay stable. Never leak pi types past this node.

## Error taxonomy

- `VALIDATION_FAILED` (field missing/format) → guided re-entry within retry budget.
- `RATE_LIMITED` / `TIMEOUT` → retry with backoff, then actionable failure.
- `BUSINESS_RULE_REJECTED` → human decision required; never auto-bypassed.
- `INTERNAL_ERROR` → circuit breaker + report; audit always.