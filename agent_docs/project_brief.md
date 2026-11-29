# Project Brief — workflow-agent

## One-liner

An AI assistant that guides a novice user through a real business workflow, step by step, verifying
each action before anything externally visible happens. The MVP is a camera-domain test assistant for
submitting and running test tasks.

## Background

- The user has a camera-domain test scenario: a novice business user needs an AI that understands the
  task ("run a stability test on these files"), collects the required fields, validates them, runs the
  workflow with human approval at gateways, and reports back.
- The product name (from the supplied docs) is **workflow-agent**. The supporting docs are
  `agent_docs/PRD-workflow-agent-MVP.md` (product/vision), `agent_docs/tech-workflow-agent.md` (authoritative
  architecture), and `agent_docs/research-workflow-agent.md` (framework selection).

## Scope authority

- User-confirmed 2026-11-27: **Tech Design** is authoritative for architecture. The PRD remains
  product background. Superseded by Tech Design: Electron-only control-plane internals, a mock-only
  WorkflowProvider as the build target, and Enter-only confirmation.
- Where they do not conflict, PRD product constraints still apply (audit, RBAC, output contract, eval set).

## MVP scope (in)

- 3 workflows: `stress_test` (stability test — first flow), `red_line` (stops at human review, never
  auto-approved), `regression`.
- Define or change a workflow by editing its `workflow-defs/<name>.yaml` (nodes, edges/branches,
  per-node timeout/retry, human approval gates); the generator emits the graph + registry — no
  LangGraph edits (Tech Design §5.2.1).
- Guided field collection + validation with recovery on missing/invalid input (only within the agreed
  retry budget; unresolved business-rule rejection always goes to a human).
- Human-in-the-loop approvals via `interrupt()` for gateways; resume via `POST /tasks/{taskId}/review`.
- File-as-truth task store + SQLite checkpointer, cross-session resume without re-entering data.
- Audit log with PII redaction; per-node tool allowlist; RBAC guard on `tool_call`.
- Single-process control plane with a thin local Web UI (submit → classification label → approval →
  report); HTTP + CLI submission on the same backend; local single-user; no Docker.

## Out of scope (later phases)

- MCP Gateway (P1 boundary), multi-user/dashboard/cloud, Electron/Tauri final packaging decision,
  full enterprise integrations, model fine-tuning.

## Success bar

- A novice can submit a stability test end-to-end with the assistant's guidance.
- Missing-field / format errors are caught and fixed within the retry budget (<=3 attempts).
- The app survives a >1h close/reopen; the user does not re-enter submitted data.
- `red_line` never proceeds without an explicit human approval.
- Every tool call and review action is in the audit log; no PII stored in clear.

## References

- Brief (this file): `agent_docs/project_brief.md`
- Stack: `agent_docs/tech_stack.md`
- Testing: `agent_docs/testing.md`
- Patterns: `agent_docs/code_patterns.md`
- Requirements summary: `agent_docs/product_requirements.md`
- Working notes: `agent_docs/MEMORY.md`; checklist: `agent_docs/REVIEW-CHECKLIST.md`