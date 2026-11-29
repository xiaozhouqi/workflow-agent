# Product Requirements — workflow-agent (summary)
> Full source of truth: `agent_docs/PRD-workflow-agent-MVP.md` (Version 1.0, owner: individual
> developer). This page is a condensed reference for the coding assistant so it can stay oriented
> without re-reading the full PRD on every turn. If anything here conflicts with the PRD, the PRD wins.
## Audience and job
- Persona: a novice business user (not an engineer) who must complete a semi-structured business task.
- Product job: guide the user through the task step by step, collect what's needed, validate, get an
  explicit confirmation at gateways, run it, and report — with everything auditable.
## MVP flows (P0)
- Guided capability discovery + task field collection.
- Validation with recovery: missing/invalid fields are caught, explained, and re-collected
  (bounded retries; unresolved business-rule rejection always goes to a human).
- Explicit confirmation gate (the PRD calls it the Enter gate) before execution.
- Task status + cross-session resume (survives >1h close/reopen without losing entered data).
- Exception classification: transient errors retried (<=3, exponential backoff), then actionable prompt.
- Audit log of tool calls + confirmations with PII redaction.
- Local single-user packaging; no Docker.
## Non-functional requirements (from PRD)
- Single user; cold start ≤5s on dev machine; mock-tool round trip P95 ≤300ms.
- No uptime SLA; crash ⇒ restart-recovery instead.
- Dev token usage: no hard ceiling, but log usage + soft alert.
- Security baseline: no auto-bypass of business-rule rejection; no wide built-in tools; RBAC on
  tool calls; secrets never in logs/code.
- 8-scenario eval set is the AI quality bar (see `agent_docs/testing.md`).
## Open PRD questions still unresolved
- Real provider API contract, auth, and error mapping (never assumed — verify when integrating).
- Target OS / signing / auto-update (Electron vs Tauri undecided).
- MCP Gateway P1 boundary; dashboard/cloud/multi-user are later phases.
- Pricing / quota / retention / preview-status facts: **last verified 2026-11-27** — re-verify.
- LangGraph TS checkpointer: SQLite vs file-as-truth exact split (see MEMORY.md).
## Key mapping to this repo's docs
- PRD → architecture caps in `AGENTS.md` (appended section) and `agent_docs/tech_stack.md`.
- PRD flow/UX assumptions overridden by Tech Design where noted (`MEMORY.md`, scope decisions).
- PRD names the stability-test capability `stability_test`; the Tech Design (authoritative) workflow is `stress_test` — same flow, use `stress_test`.