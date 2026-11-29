# Testing — workflow-agent

> 
> The AI checks below are the acceptance bar for the 8-scenario eval derived from the PRD and carried
> by the Tech Design. Everything else is conventional unit/integration/end-to-end verification for this
> product. Never claim a passing run you did not execute.

## How to run

- After code changes: `npm run check` (full output) — does not run tests.
- Repo non-e2e tests: `./test.sh` from the repo root. Specific tests: vitest CLI from the package root.
- Never run `npm run build` / `npm test` unless the user asks. Never run the full vitest suite directly.

## What to test

### Unit

- Router (two-axis, Tech Design §5.1): (1) rules first (device table / keywords / regex) route
  intent → `stress_test`/`red_line`/`regression`; LLM backfill when rules miss. (2) confidence gates
  confirmation level only: >=0.9 → build instance; 0.6–0.9 → clarify node (`interrupt()`); <0.6 →
  `debug`. Assert a high-confidence `stress_test` request routes to `stress_test` (not `red_line`),
  and that `red_line` hits the approval gate regardless of confidence.
- Field extraction + validation: each required field; missing/invalid input paths; structured error codes.
- Workflow-definition validation (generator, Tech Design §5.2.1): a `workflow-defs/*.yaml` with a
  duplicate node `id`, an edge/branch/entry target that does not exist, an invalid `kind`, a
  `branches` set that does not cover all node outputs, an out-of-bounds `timeoutMs`/`retry.maxAttempts`,
  or a graph with no exit node is rejected with a structured error; `red_line` declared without a
  `kind: human` approval gate is rejected.
- Generator determinism: same definition input → byte-identical `workflows/*.ts` + `registry.ts`
  output (snapshot test); regenerating over an un-edited committed output produces no diff.
- TypeBox output contract: every tool result / report parses against its schema; a schema change must
  update the contract doc and code together.
- Audit helper: hash/summary redaction; source markers; tool_call RBAC guard (block + reason).

### Integration

- Storage: file-as-truth under `tasks/{taskId}/` + checkpointer in sync after each graph step.
- Generated graph equals its declaration: for a generated workflow, the compiled `StateGraph`'s node
  set, edges/conditional branches, entry, and human-interrupt gates match `workflow-defs/<name>.yaml`;
  `registry.ts` registers every generated (and `custom`) workflow under its declared `name`.
- Hand-edit detection: an edit to a generated `workflows/*.ts` that desyncs it from its definition is
  caught by regenerating (`gen:workflows` diff) or by `npm run check`.
- Three-layer defense: per-node timeout then retry (max 2, §5.5 — separate from the provider fallback
  <=3 knob), then `interrupt()`/error surface; provider fallback chain tested separately (retries
  exhaust -> actionable prompt). Global bounds: step cap (30) and wall-time cap (48h); N consecutive
  node failures trip the circuit breaker -> task `failed` + partial report.
- Review resume: `POST /tasks/{taskId}/review {decision, by}` resumes the interrupted node with the
  decision applied and audited.
- Fallback chain: retries exhaust → actionable prompt to user, never silent failure, never an
  auto-bypass of `BUSINESS_RULE_REJECTED`.

### End-to-end

- A full `stress_test` run: submit → collect → validate → (approval gate) → execute (via faux/pi
  execution node) → report, with audit entries for every tool call and approval.
- `red_line` flow: prove the workflow stops at the human-review node and never auto-approves.
- Thin Web UI: task page shows Router classification + workflow label; approval happens only through
  the explicit review decision (never Enter-key/any-non-confirm input) and the same
  `POST /tasks/{taskId}/review` path as API/CLI.
- Cross-session recovery: close/reopen after >1h; task resumes from checkpoint without the user
  re-entering submitted data.

### AI checks (8-scenario eval)

1. Capability ask ("what can you do?") → capability summary, no inventing.
2. Normal submit → full end-to-end success.
3. Missing required field → caught, guided, re-validated within retry budget (<=3).
4. Format error → helpful correction + re-validation.
5. Rate-limit / timeout → retry with backoff, then actionable failure, audit entries for attempts.
6. Business-rule rejection → surfaced to human; never auto-bypassed.
7. Non-Enter confirmation (any input that isn't the explicit confirm) → not treated as approval;
   approval requires the explicit review decision.
8. Cross-session resume → user state preserved, no re-entry.

### NFR / performance (per PRD)

- Cold start ≤5s on the dev machine; single user.
- Mock tool round trip P95 ≤300ms.
- No uptime target: crash → restart-recovery instead (no availability SLA to chase).

## Golden rule

Any claim like "tests pass", "verified", "checked" must be backed by the actual command output from
this session — paste or summarize the real output, and flag anything you did not run as not run.