# REVIEW-CHECKLIST.md — workflow-agent
> Checklist for reviewing changes to the workflow-agent product. Tailored to this project; not generic.
> Sources: PRD NFR/DoD, Tech Design §3/§5/§7, and the pi framework rules (for framework internals).
## Scope integrity
- [ ] Change does not exceed the agreed feature scope (plan was approved before implementation).
- [ ] PRD-vs-Tech-Design conflict? Tech Design wins for architecture; PRD wins for product UX that
      the Tech Design does not override (e.g. novice-user guidance, audit visibility).
- [ ] No out-of-scope prompts/features (dashboard/cloud/multi-user/MCP Gateway are later phases).
## Architecture conformance
- [ ] Control plane logic stays in LangGraph; execution stays behind `piExecutionNode`; state accessed
      only through the graph/typed state schema.
- [ ] New workflow added to registry with explicit entry detection + two-axis routing (§5.1) documented.
- [ ] Human-in-the-loop: any irreversible or externally visible step runs through `interrupt()`;
      `red_line` never auto-approves.
- [ ] Per-node timeout/retry and global circuit breaker wired (three-layer defense respected); per-node
      retry max 2 (§5.5) is not confused with the provider fallback <=3.
- [ ] Storage: writes go to file-as-truth under `tasks/{taskId}/`; checkpointer kept in sync; restore
      strategy followed; `session.compact()` used when context grows.
- [ ] Layout matches Tech Design §7.2 (`src/orchestration|pi-integration|storage`, `.pi/`, `tasks/`);
      no invented `schemas/`/`control/`/`execution/` dirs, no `audit.jsonl` — audit is the
      `logs/workflow.log` + `logs/pi-session.jsonl` JSONL track.
- [ ] Zero Pi modification: pi monorepo `packages/*` untouched; product adds files outside `packages/*`
      only (Tech Design §9).
## Safety and trust
- [ ] Only allowlisted tools per node; no wide tools (no unrestricted shell/network by default).
- [ ] `tool_call` RBAC guard in place; audit event emitted for every tool call and review action.
- [ ] PII redaction: tool args scanned, returns tagged with source marker, audit stores hash/summary only.
- [ ] Structured error codes; `BUSINESS_RULE_REJECTED` always surfaces to a human, never auto-bypassed.
- [ ] No secrets/keys in code, logs, or messages; provider key handled via env/secret store only.
- [ ] Provider data-retention verified for whatever provider is configured (flag "unverified" if not).
## Robustness
- [ ] Fallback chain: provider/API retry <=3 with exponential backoff, then an actionable prompt to the
      user; per-node execution retry stays at the §5.5 default (2) — never conflate the two numbers.
- [ ] Cold start and mock-tool latency meet PRD NFRs (≤5s cold start; mock P95 ≤300ms) or deviation
      is documented.
- [ ] Cross-session recovery: a task can be resumed after the process restarts (checkpoint + restore)
      without the user re-entering submitted data.
- [ ] Global bounds hold: step cap (30) and wall-time cap (48h) enforced; N consecutive node failures
      trip the circuit breaker -> task `failed` + partial report for human takeover.
## Verification honesty
- [ ] Every check claimed in the summary was actually run; commands/output included where relevant.
- [ ] Tests pass: run the repo's check/test scripts as documented in `agent_docs/testing.md`; never
      claim a green run without running it.
## Follow the pi repo rules (when editing framework/packages)
- [ ] `npm run check` (full output) after code changes; no `npm run build` / `npm test` unless asked.
- [ ] Erasable TS only, no inline imports, no `any`, never touch `models.generated.ts` directly.
- [ ] Never commit unless asked; stage explicit paths only; never `git add -A`/reset/checkout/stash.