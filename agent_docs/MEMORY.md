# MEMORY.md — workflow-agent Working Notes
> Keep this file current. It records current milestone, decisions, progress, and open questions.
> Hard rules live in `AGENTS.md` (and the linked PRD/Tech Design); here is the moving state.
> Update after each working session; archive old content under "History" rather than deleting.
## Current milestone
- [x] Part 4 project setup: instruction files generated (this directory), docs reviewed, scope conflicts resolved.
- [x] Proposed + approved the first feature (2026-11-29).
- [x] First slice implemented + verified (2026-11-29) — 最薄端到端切片: submit stability-test intent → Router classify (rules only) → hand-written `stress_test` graph (3 nodes: parse→run→report) via `piExecutionNode` → `report.md` + `state.json` into `tasks/{id}/`. Verify: CLI run → classification=`stress_test`, graph completes, `report.md` + `state.json` written.
## TODO — de-risk before build (from 2026-11-29 feasibility audit)
- [x] Risk 1+2 · Phase 0 LangGraph spike: SKIPPED — user judged low risk (2026-11-29); `interrupt()`/`Command({resume})`/checkpointer + 1.x API will be verified incidentally during implementation, not as a dedicated spike.
- [x] Risk 2 · Pin + add dep: pinned `@langchain/langgraph@1.7.5` to `camera-test-assistant/package.json` (2026-11-29). Checkpointer pkg not added yet (no `interrupt()` in the first slice).
- [x] Risk 3 · Workflow generator scope: DECIDED — MVP hand-writes the 3 graphs first; the YAML→TS generator implementation is deferred. DSL design references `langgraph-declarative` (see Decisions); TS MVP prototype compiler planned, not started.

## Project facts (agreed)
- Product: workflow-agent — an AI assistant that guides a novice user through a real business workflow.
- MVP: camera-domain test assistant. First flow: stability-test task submission
  (`stress_test` workflow), then `red_line` (stops at human review, never auto-approve) and `regression`.
- Scope authority (user-confirmed 2026-11-27): **Tech Design** (`agent_docs/tech-workflow-agent.md`).
  PRD (`agent_docs/PRD-workflow-agent-MVP.md`) is product/vision background. Superseded by Tech Design:
  Electron-only control-plane internals, mock-only WorkflowProvider, Enter-only confirmation.
- Assistant integration: **DeepSeek Harness** reads `AGENTS.md` (appended section). No CLAUDE.md /
  .cursor / .codex / GEMINI.md / .github needed.
- User level: B (developer) → developer template B.
- AI in product scope: yes → AIS sections required throughout.
## Decisions (recorded)
- **Architecture**: LangGraph control plane + Pi execution node (`piExecutionNode` anti-corruption
  wrapper over the pi coding-agent SDK), single-process MVP with a **thin local Web UI** (submit →
  Router classification/workflow label → `interrupt()` approval → report) + HTTP + CLI submission,
  file-as-truth store under `tasks/{taskId}/` + SQLite checkpointer, `interrupt()` HITL resumed via
  `POST /tasks/{taskId}/review {decision, by}`.
- **Workflows**: `stress_test` / `red_line` / `regression`.
- **Router is two-axis (Tech Design §5.1)**: (1) intent → workflow — rules first (device table /
  keywords / regex), LLM classification (few-shot + JSON output) as backfill; (2) confidence gates
  how much human confirmation is needed only: >=0.9 → build the task instance directly; 0.6–0.9 →
  clarify/confirm node (`interrupt()`, hangs without occupying the execution flow); <0.6 → `debug`
  (free Q&A / manual ticket). Confidence does NOT pick the workflow kind.
- **Safety gate is separate from confidence**: `red_line` (and `stress_test` with online/production
  risk) always require human approval, at any confidence level.
- **Defenses (three layers)**: per-node timeout/retry → `interrupt()` → global circuit breaker.
- **Safety**: per-node `customTools` allowlist; no wide built-in tools; `tool_call` RBAC guard;
  TypeBox/JSON Schema output contract; audit log with PII redaction (hash/summary) + source markers.
- **AI/provider**: primary = DeepSeek; API-first and switchable; self-host only if > ~2M tokens/day (UNVERIFIED — recheck);
  verify each provider's data retention before shipping; dev token usage logged with soft alert, no
  hard ceiling; fallback retry <=3 exp backoff → actionable prompt; never auto-bypass a
  `BUSINESS_RULE_REJECTED` outcome.
- **Migration/opts**: no Docker; single-user local; storage SQLite + file-as-truth; `session.compact()`
  for context bloat. MCP-ready boundary; full MCP Gateway is P1, out of MVP.
- **Framework interplay**: pi framework rules (`packages/*`) remain authoritative for framework
  internals; product code follows the appended workflow-agent section.
- **Workflow definition (MVP)**: hand-write the 3 graphs (`stress_test`/`red_line`/`regression`) in TS directly; the YAML→TS generator (Tech Design §5.2.1) implementation is deferred — the design/docs stay unchanged (user decision 2026-11-29).
- **Workflow generator DSL (decided 2026-11-29, impl deferred)**: DSL design references [langgraph-declarative](https://github.com/pjasielski/langgraph-declarative) (Python) — YAML declares structure (nodes/edges/conditional router/state reducers), a registry maps node+router names to functions, a compiler wires them into a LangGraph `StateGraph` (structure=config, behaviour=code). TS prototype plan (approved, not started): minimal MVP compiler `compileWorkflow(spec, registry) → CompiledStateGraph`; YAML = `name`/`entry`/`nodes(id+function)`/`edges(from/to or from/router/branches)`; Node 24 erasable TS, deps `@langchain/langgraph@1.7.5` + `yaml`; no TypeBox/timeout/retry/tools in the prototype. Verdict: build own (no third-party TS compiler fits); reference `langgraph-gen` for TS code-gen + `langgraph-declarative` for DSL.
- **Packaging / desktop (P1)**: reuse pi's runtime & interfaces (thin Web UI + CLI/rpc); no separate Electron/Tauri desktop app (user 2026-11-29).
- **Model config (decided 2026-11-29)**: product runs on "Claude's model config" — DeepSeek's Anthropic-compatible endpoint, reached by overriding the built-in `anthropic` provider in `~/.pi/agent/models.json` (`baseUrl = https://api.deepseek.com/anthropic`, models `deepseek-v4-pro` + `deepseek-v4-flash`); auth stays the built-in `ANTHROPIC_AUTH_TOKEN` → `Authorization: Bearer` (token never lands in a file). `settings.json` default = `anthropic` / `deepseek-v4-pro`.
- **Build prerequisite (2026-11-29)**: `packages/ai`'s catalog data (`src/providers/data/*.json`, gitignored) is network-fetched; `npm run build` (strict) fails when openrouter.ai is unreachable. On this machine: `cd packages/ai && node catalog/generate.ts --data-only` (non-strict) then root `npm run build:offline`. Zero `packages/*` source modified.
## Open questions (ask user / verify before building)
## Progress log
- 2026-11-27: Reviewed the three docs; resolved PRD-vs-Tech-Design scope conflict (user chose Tech
  Design architecture); set up instruction files. Next session: propose the first feature + test plan.
- 2026-11-28: Doc self-consistency audit (user request). Step 1: Router two-axis + §5.6 role wording
  fixed across AGENTS.md/MEMORY.md/tech_stack.md/testing.md. Step 2: code_patterns.md layout aligned
  to §7.2 tree (removed control/execution/schemas + audit.jsonl) + retry 2-vs-3 split + REVIEW-CHECKLIST
  conformance. Step 3: boundedness numbers (steps 30 / 48h / circuit -> failed+partial), zero-Pi-
  modification rule, agent-loop value line added; tech §4.4:258 `audit.jsonl` internal conflict fixed
  (now `logs/` dual-track). Step 4 (MVP UI boundary): **user chose a thin local Web UI in MVP**
  (submit → classification label → approval → report, single-process HTTP backend, CLI/API unchanged);
  synced tech §7.1/§8.2/§4.4 + AGENTS.md + MEMORY + code_patterns (layout entry) + project_brief +
  tech_stack + testing (e2e). Pending: real provider API contract/auth/error mapping; report back to
  user after this audit is closed.
- 2026-11-29: Doc consistency fix (user request). Renamed `code-pattern.md` → `code_patterns.md`; prefixed `MEMORY.md`/`REVIEW-CHECKLIST.md` with `agent_docs/` in AGENTS.md + project_brief.md; unified pi-executor location to `src/orchestration/nodes/pi-executor.ts` (pi-integration/ now holds session-factory.ts/event-bridge.ts); fixed §5.2 registry path prefixes and added `nodes/registry.ts` to the §7.2 tree + `code_patterns.md`; noted `stability_test` (PRD) = `stress_test` (current) and dropped the stale PRD line count. Remaining open: src/index.ts + 澄清节点 layout (see Open questions).
- 2026-11-29 (round 2): Fixed 6 doc inconsistencies (user-approved one by one). Tool count unified to 8 built-in tools (read/bash/powershell/edit/write/grep/find/ls); §5.3 inMemory() comment clarified (audit JSONL comes from event-bridge, not session persistence); removed "TimeoutPolicy" (LangGraph has no such API — timeout via AbortSignal→session.abort()); research execute() signature fixed to 5 params and import corrected to @earendil-works/pi-coding-agent; SDK consumption = standalone project + file:../packages/coding-agent (not a workspace member); hook count aligned to 30+ (32 on() events).
- 2026-11-29 (build): implemented + verified the first slice. Prereqs: `npm ci --ignore-scripts`, model data via non-strict `catalog/generate.ts --data-only`, `npm run build:offline`, configured `~/.pi/agent/models.json` + `settings.json` (DeepSeek-Anthropic). Created `camera-test-assistant/` (standalone, erasable TS, Node type-strip): rules Router + hand-written `stress_test` graph (parse→run→report) + `piExecutionNode` + `FileStore`. `npm run check` (tsc) clean; CLI run verified end-to-end (real DeepSeek call; stages `parse,run,report`; `report.md` + `state.json` written). `git status`: only `camera-test-assistant/` added — zero Pi modification.
## History
- (nothing archived yet)