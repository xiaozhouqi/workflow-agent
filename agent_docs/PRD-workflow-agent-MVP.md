已按开发者版模板生成。文档如下，可直接保存为 `PRD-workflow-agent-MVP.md`。
````markdown
# Product Requirements Document: workflow-agent MVP
## Executive Summary
**Product:** workflow-agent
**Version:** MVP (1.0)
**Document Status:** Draft — Ready for Technical Design
**Last Updated:** 2026-11-27
> Last verified: 2026-11-27. Pricing, quotas, provider data-retention settings, and preview/beta statuses must be re-checked before Part 3 and before any production dependency is pinned.
### Product Vision
让没有业务流程经验的新手，在 AI 助手的逐步引导下完成真实业务处理：助手先说明能做什么，再收集必要信息，发现缺字段时明确提示补充，提交前用“按 Enter”作为显式确认，提交后持续告知任务状态。MVP 以“稳定性测试任务提交”为第一条端到端流程，验证 **Pi Agent 运行时 + LangGraph 持久化 HITL + 可替换 WorkflowProvider** 的最小闭环。
### Success Criteria
- 用户本人端到端跑通“稳定性测试”流程 1 次。
- 缺少 1 个关键字段时，系统能捕获并引导补充，补充后重新校验通过。
- 提交前进入等待确认状态；关闭桌面 app ≥1 小时后重新打开，能恢复任务状态与关键上下文。
- ≥80% 的瞬时/参数类异常自动恢复，不进入人工队列。
- 审计日志完整记录工具调用、字段校验结果与 Enter 确认事件。
## Problem Statement
### Problem Definition
业务流程对新手不透明：不知道系统有哪些能力、不知道启动流程需要哪些信息、缺字段时容易卡住、提交不可逆操作时缺少明确确认、关闭应用后任务状态容易丢失。现有通用聊天助手能回答“怎么做”，但不能可靠地“带着新手做完”，也缺少可审计的提交确认与异常恢复。
### Impact Analysis
- **User Impact:** 新手需要反复询问、试错、找文档；一次缺字段就可能中断流程。
- **Market Impact:** 不引用未经验证的市场规模数据；本研究未提供可引用的市场规模结论。
- **Business Impact:** 本项目为个人 side project，商业收益不是 MVP 目标；核心价值是验证可复用的“引导式业务流 + HITL + 异常自愈”架构。
## Target Audience
### Primary Persona: 新手业务执行者
**Demographics:**
- 个人开发者本人及同类新手用户；单用户本地桌面使用。
- 不熟悉具体业务流程的字段要求与异常处理路径。
**Psychographics:**
- 愿意按助手提示操作，但不愿阅读长篇文档。
- 关注“下一步做什么”“还缺什么”“提交后到哪了”。
**Jobs to Be Done:**
1. 功能性：在不知道字段清单的情况下启动并完成一条业务流。
2. 情感性：缺信息时不被卡住，知道如何补救。
3. 社会性：提交前有明确确认，避免误操作带来的责任风险。
**Current Solutions & Pain Points:**
| Current Solution | Pain Points | Our Advantage |
|---|---|---|
| 通用聊天助手 | 不能持久化工作流状态，不能保证提交确认 | LangGraph 检查点 + 显式 Enter 确认 |
| 手工填表/工单系统 | 新手不知道必填项，缺字段才报错 | 启动即提示字段，缺字段即时引导 |
| 文档/FAQ | 静态、不针对当前任务 | 按当前工作流动态引导 |
### Secondary Personas
P1 可扩展为需要审批角色的团队用户；MVP 不实现多用户与角色权限。
## User Stories
### Epic: 引导式业务流提交
**Primary User Story:**
“作为新手业务执行者，我想在 AI 助手引导下提交一条稳定性测试任务，以便不熟悉流程也能一次完成，并在提交前明确确认。”
**Acceptance Criteria:**
- [ ] 用户问“你能干什么”时，助手返回可用业务流清单，至少包含“稳定性测试”。
- [ ] 用户选择“稳定性测试”后，助手列出必填字段及格式要求。
- [ ] 用户提交信息缺少 1 个关键字段时，助手明确指出缺失字段并请求补充，不执行提交。
- [ ] 用户补充后，系统重新校验通过，展示完整信息摘要并提示“按 Enter 提交”。
- [ ] 用户按 Enter 后，系统记录确认事件并提交 mock 工作流，返回任务 ID 与状态。
- [ ] 提交后关闭 app ≥1 小时再打开，用户可查询该任务状态，关键上下文可恢复。
### Supporting User Stories
1. “作为新手用户，我想在缺字段时只被要求补充缺失项，以便不用重填全部信息。”
   - AC: 缺失字段以结构化错误返回；已填字段保留；最多 2 轮参数修正后转人工提示。
2. “作为新手用户，我想在提交前看到完整摘要，以便确认我没有填错。”
   - AC: 摘要包含所有必填字段与关键可选字段；Enter 前不产生提交副作用。
3. “作为新手用户，我想在瞬时失败时自动重试，以便不用理解技术错误。”
   - AC: 超时/限流按指数退避重试最多 3 次；重试耗尽后给出可操作提示。
4. “作为项目所有者，我想查看工具调用与确认审计日志，以便复盘流程是否按预期执行。”
   - AC: 日志包含 workflowId、toolName、参数摘要（脱敏）、结果状态、Enter 确认时间。
## Functional Requirements
### Core Features (MVP — P0)
#### Feature 1: 能力发现与引导
- **Description:** 用户询问能力时，助手返回可用业务流清单；用户选择后进入字段收集。
- **User Value:** 新手不需要预先知道系统能做什么。
- **Business Value:** 建立“先说明能力、再执行”的引导模式。
- **Acceptance Criteria:**
  - [ ] `workflow_list_capabilities` 返回至少 1 条能力：`stability_test`。
  - [ ] 能力项包含名称、一句话说明、预计所需字段数。
  - [ ] 用户选择后，助手在 1 轮对话内列出必填字段。
- **Dependencies:** `WorkflowProvider` 抽象。
- **Estimated Effort:** S
#### Feature 2: 启动流程与动态字段收集
- **Description:** `workflow_start` 创建 workflowId，返回必填字段 schema 与填写提示。
- **User Value:** 新手知道“要填什么、格式是什么”。
- **Business Value:** 把字段要求前置，减少提交期失败。
- **Acceptance Criteria:**
  - [ ] 启动返回 `workflowId`、`requiredFields[]`、`optionalFields[]`。
  - [ ] 每个字段包含名称、类型、是否必填、示例。
  - [ ] 同一用户可同时存在多个未完成 workflow，列表可查询。
- **Dependencies:** LangGraph 初始状态；本地持久化。
- **Estimated Effort:** M
#### Feature 3: 参数校验与缺字段自愈
- **Description:** `workflow_advance` 的 `submit_request` 动作校验字段；缺关键字段时返回结构化 `MISSING_FIELD`，助手引导补充。
- **User Value:** 不因缺字段中断，不需要重填全部内容。
- **Business Value:** 减少人工介入，验证异常分类。
- **Acceptance Criteria:**
  - [ ] 缺少必填字段时返回 `MISSING_FIELD`，包含字段名与补救说明。
  - [ ] 已填字段在补充轮次中保留。
  - [ ] 参数修正最多 5 轮；仍失败则转人工提示并记录审计。
  - [ ] 校验通过后进入待确认状态，不产生提交副作用。
- **Dependencies:** 结构化错误码；LangGraph 状态。
- **Estimated Effort:** M
#### Feature 4: 提交确认门（Enter 显式确认 + suspend/resume）
- **Description:** 校验通过后展示完整摘要与“按 Enter 提交”；Enter 事件触发 LangGraph resume 并执行提交。
- **User Value:** 不可逆提交前有明确、低摩擦的确认。
- **Business Value:** 满足 HITL 语义且不增加额外点击步骤。
- **Acceptance Criteria:**
  - [ ] 待确认状态下不调用提交接口。
  - [ ] 摘要展示全部必填字段及关键可选字段。
  - [ ] Enter 事件写入审计日志（时间、workflowId、摘要哈希）。
  - [ ] Enter 后调用 mock 提交接口并返回任务 ID 与状态。
  - [ ] 非 Enter 的普通消息不触发提交，助手继续对话。
- **Dependencies:** LangGraph `interrupt()`/resume；前端 Enter 事件 IPC。
- **Estimated Effort:** M
#### Feature 5: 任务状态查询与跨会话恢复
- **Description:** `workflow_status` 查询任务状态；app 重启后可从 LangGraph 检查点恢复未完成/已提交任务。
- **User Value:** 关闭应用后不丢任务。
- **Business Value:** 验证持久化执行边界。
- **Acceptance Criteria:**
  - [ ] 提交成功后返回 `taskId` 与 `status`。
  - [ ] 关闭 app ≥1 小时后重开，可列出未完成任务与最近任务状态。
  - [ ] 恢复后助手能继续待确认流程，不需用户重填已保存字段。
  - [ ] 检查点存储本地持久化，重启不丢。
- **Dependencies:** LangGraph checkpointer（SQLite/本地文件，Part 3 定）；本地存储。
- **Estimated Effort:** M
#### Feature 6: 异常分类与瞬时错误重试
- **Description:** 对工具/接口错误分类：瞬时错误自动重试；参数错误回灌修正；业务规则拒绝与高影响操作转人工。
- **User Value:** 不被技术错误卡住。
- **Business Value:** 控制 HITL 队列噪音。
- **Acceptance Criteria:**
  - [ ] 超时/限流重试最多 3 次，指数退避，记录每次尝试。
  - [ ] `MISSING_FIELD`/`INVALID_FORMAT` 进入参数修正循环。
  - [ ] `BUSINESS_RULE_REJECTED` 不自动绕过，转人工提示。
  - [ ] 重试耗尽返回可操作提示与错误码。
- **Dependencies:** `WorkflowProvider` 错误码规范。
- **Estimated Effort:** M
#### Feature 7: 审计日志
- **Description:** 记录工具调用、参数摘要（脱敏）、结果、确认事件与异常分类。
- **User Value:** 可复盘“为什么提交/为什么没提交”。
- **Business Value:** 为后续合规与调试打基础。
- **Acceptance Criteria:**
  - [ ] 每次 `workflow_*` 调用有日志记录。
  - [ ] Enter 确认有独立事件。
  - [ ] 日志不记录完整敏感字段值；使用摘要/哈希。
  - [ ] 日志可按 workflowId 查询。
- **Dependencies:** 本地日志存储。
- **Estimated Effort:** S
#### Feature 8: 桌面应用打包与安全基线
- **Description:** Electron 桌面 app；主进程运行 Pi Agent + LangGraph；渲染进程聊天 UI；本地构建，不用 Docker。
- **User Value:** 一键打开即用，无需部署服务。
- **Business Value:** 符合“桌面级 app 助手”的产品形态。
- **Acceptance Criteria:**
  - [ ] `contextIsolation: true`、`nodeIntegration: false`。
  - [ ] Pi 扩展仅注册业务工具；MVP 不启用 `bash`/`write` 等宽泛内置工具。
  - [ ] `tool_call` 钩子执行 RBAC/风险判定。
  - [ ] 本地构建产物可在开发机启动并完成主流程。
- **Dependencies:** Electron；Pi Agent TS；打包工具（Part 3 定）。
- **Estimated Effort:** M
### Should Have (P1)
- **MCP Gateway / MCP 工具边界落地：** MVP 先以本地 `WorkflowProvider` 适配 mock，工具契约按 MCP 语义设计；P1 引入 Gateway 做身份注入、预算与错误码规范化。
- **真实工作流系统适配器：** 实现第二个 `WorkflowProvider`，替换 mock 不改 Pi 扩展层。
- **多工作流能力清单：** 增加第 2 条业务流验证扩展性。
- **跨平台打包与签名：** Windows/macOS 目标 OS 明确后补齐。
### Could Have (P2)
- 角色化审批与多用户。
- 可视化审计看板。
- 本地小模型 fallback。
## Out of Scope (Not in MVP)
- **多 Agent 编排：** MVP 单 Agent 循环足够；多 Agent 增加状态与审计复杂度。
- **真实企业系统集成：** MVP 用 mock API 验证闭环；真实接口 P1。
- **完整 MCP Gateway：** MVP 保留 MCP-ready 工具边界，但不实现完整 Gateway。
- **UI 打磨与设计系统：** MVP 以可用聊天界面为主。
- **模型训练/微调：** 使用 API 模型，不做训练。
- **闭源商业平台依赖：** 全开源栈约束。
- **正式合规认证：** 无正式监管要求；仅保留数据安全与提示注入防护基线。
- **多用户/租户与角色权限：** MVP 单用户本地桌面。
## Non-Functional Requirements
### Performance
- **App 冷启动:** 开发机上 ≤5 秒进入可输入状态（不含模型首包）。
- **本地工具响应:** mock 工作流工具 P95 ≤300ms。
- **模型响应:** 取决于 provider；UI 需在等待时显示状态，不阻塞输入。
- **并发用户:** MVP 单用户本地；不设服务端并发目标。
- **Uptime:** 不适用（本地桌面）；以“可重启恢复”替代。
### Security
- **Authentication:** MVP 单用户本地，不做账号体系；预留 userId 字段。
- **Authorization:** `tool_call` 钩子做工具级 RBAC/风险判定；高风险提交必须经 Enter 确认。
- **Data Protection:** 本地存储；敏感字段日志脱敏；API 传输 TLS。
- **Compliance:** 无正式监管要求；遵循最小数据收集原则。
- **AI/Tool Permissions:** 禁用宽泛内置工具；工具参数做 PII 检测；工具返回内容做来源标记，降低间接提示注入风险。
- **Desktop Hardening:** `contextIsolation: true`、`nodeIntegration: false`；IPC 白名单。
### AI / Automation Requirements
- **AI Surface:** 应用内 AI 助手 + 工具调用编排。
- **Provider Strategy:** API 模型优先；provider 可切换；自托管仅在 >约 2M tokens/天时评估（研究结论，待验证）。
- **Output Contract:** 工具参数使用 TypeBox/JSON Schema；工作流错误返回结构化错误码。
- **Action Permissions:** 只读工具直接执行；提交类写操作必须 Enter 确认；禁止 MVP 内自动执行不可逆外部操作。
- **Data Retention:** 需逐一核查所选 API provider 的保留/训练设置；本地日志保留策略 Part 3 定。
- **Cost Ceiling:** 开发期 token 无限、无硬上限；保留用量日志与软告警建议。
- **Fallback Behavior:** 瞬时错误重试；重试耗尽给用户可操作提示；provider 失败可切换（P1）。
- **Eval Set:** 至少覆盖：能力询问、正常提交、缺字段、格式错误、限流/超时、业务规则拒绝、非 Enter 消息、跨会话恢复。
### Usability
- **Accessibility:** 键盘可完成主流程（Enter 确认是核心路径）；对比度与焦点可见性基线。
- **Browser/Desktop Support:** 开发机主 OS 优先；跨平台 P1。
- **Mobile Support:** 不适用（桌面 app）。
- **Internationalization:** MVP 中文界面；不要求 i18n。
### Scalability
- **User Growth:** MVP 单用户；架构上通过 `WorkflowProvider` 与工具边界支持后续多用户。
- **Data Growth:** 本地日志与检查点需可清理；MVP 不设上限。
- **Geographic Distribution:** 不适用。
## Quality Standards
*Engineering quality standards (type safety, testing, code rules) are defined later in AGENTS.md (Part 4), not in this document.*
MVP 最低要求：
- TypeScript 严格模式；工具参数 schema 与运行时校验一致。
- 主流程有自动化测试或可重复脚本；至少覆盖缺字段、Enter 确认、跨会话恢复。
- 错误显式处理，不静默吞掉；结构化错误码贯穿 provider 与 UI。
## UI/UX Requirements
### Design Principles
1. **下一步永远可见：** 每轮回复明确“当前状态 + 下一步动作”。
2. **缺什么说清楚：** 缺字段提示到字段名与示例，不泛泛说“信息不全”。
3. **确认低摩擦但不含糊：** 摘要 + “按 Enter 提交”；Enter 前无副作用。
4. **状态可追溯：** 任务状态、最近操作、待确认状态在界面可见。
### Information Architecture
```
├── 聊天主界面
│   ├── 能力清单卡片
│   ├── 字段收集表单/对话
│   ├── 提交摘要 + Enter 确认
│   └── 任务状态卡片
├── 任务列表
│   ├── 未完成 workflow
│   └── 已提交任务状态
└── 审计日志（本地查看）
```
### Key User Flows
#### Flow 1: 稳定性测试提交
1. 用户问“你能干什么” → 2. 助手返回能力清单 → 3. 用户选择“稳定性测试” → 4. 助手列出必填字段 → 5. 用户提交信息（缺 1 个关键字段） → 6. 系统返回 `MISSING_FIELD` 并提示补充 → 7. 用户补充 → 8. 校验通过，展示摘要并提示“按 Enter 提交” → 9. 用户按 Enter → 10. 记录确认事件，提交 mock API → 11. 返回 taskId 与状态。
#### Flow 2: 跨会话恢复
1. 提交后关闭 app → 2. ≥1 小时后重开 → 3. 任务列表显示未完成/最近任务 → 4. 用户查询状态 → 5. 助手恢复关键上下文并继续。
#### Flow 3: 瞬时错误重试
1. 提交时 mock API 返回 429/超时 → 2. 系统指数退避重试 ≤3 次 → 3. 成功则继续；失败则返回可操作提示并记录审计。
## Success Metrics
| Category | Metric | Target | Measurement |
|----------|--------|--------|-------------|
| Activation | 本人完成一次端到端稳定性测试提交 | 1 次 | 审计日志 + 任务 ID |
| Engagement | 缺字段后被引导补充并完成提交 | 1 次成功 | 审计日志错误码与最终状态 |
| Retention / Recovery | 关闭 app ≥1 小时后重开可恢复任务状态与关键上下文 | 通过 | 手动测试 + 检查点记录 |
| Reliability | 瞬时/参数类异常自动恢复比例 | ≥80% | 审计日志异常分类统计 |
| Audit | 工具调用与 Enter 确认均有日志 | 100% | 日志抽查 |
## Constraints & Assumptions
### Constraints
- **Budget:** token 无限；API 按用量计费；具体月度金额 TBD。
- **Timeline:** 尽快跑通第一个最小 MVP；具体发布日期 TBD。
- **Resources:** 个人 side project；开发者本人。
- **Technical:** 零/最小核心 Agent 框架源码修改；全开源栈；Pi Agent 官方 TypeScript；LangGraph TS；Electron 桌面；不用 Docker；mock API 但接口可扩展。
### Assumptions
- 单用户本地桌面足以验证 MVP；多用户/角色权限不是首里程碑必需。
- mock API 足以验证 HITL、缺字段自愈与异常分类。
- Pi Agent TS 可在 Electron 主进程运行；需在 Phase 0 做可行性验证。
- “token 无限”指开发期无硬预算，不等于零成本；仍需用量日志。
- LangGraph TS 检查点可本地持久化；具体存储选型 Part 3 定。
### Open Questions
- 真实工作流系统的 API 契约、认证方式与错误码映射（P1）。
- 桌面目标 OS 与代码签名/自动更新是否纳入 MVP（当前默认仅开发机可运行）。
- LangGraph TS checkpointer 选型：SQLite vs 文件 vs 其他；需 Phase 0 验证。
- MCP Gateway 的 P1 边界：身份注入、工具预算、错误码规范化分别何时落地。
- 所选 API provider 的数据保留/训练设置需逐一核查。
- 审计日志保留周期与脱敏规则细节。
### Dependencies
- Pi Agent 扩展系统与 `tool_call` 钩子行为。
- LangGraph TS 的 `interrupt()`/resume 与 checkpointer。
- Electron IPC 与打包工具。
- mock 工作流 API。
## MVP Definition of Done
### Feature Complete
- [ ] 所有 P0 功能实现。
- [ ] 所有 P0 验收标准满足。
- [ ] `WorkflowProvider` 抽象与 mock 实现完成，接口可替换。
### Quality Assurance
- [ ] 缺字段、Enter 确认、跨会话恢复三条关键路径测试通过。
- [ ] 瞬时错误重试与参数修正循环测试通过。
- [ ] 手动完成一次端到端流程并留存审计日志。
### Documentation
- [ ] 工具契约与错误码文档完成。
- [ ] 本地构建与启动说明完成。
- [ ] mock API 契约说明完成。
### Release Ready
- [ ] 开发机构建产物可启动并完成主流程。
- [ ] 审计日志可查询。
- [ ] 回滚/重置本地状态说明完成。
- [ ] 安全基线检查：禁用宽泛工具、IPC 白名单、日志脱敏。
---
*PRD Version: 1.0*
*Next Review: 2026-12-04（或 Phase 0 完成后）*
*Owner: 个人开发者*
*Stakeholders: 本人*
---
## Handoff Context
<!-- Machine-readable summary for the next workflow step. Do not delete; the next prompt in the workflow reads this block. -->
- Stage: prd
- App name: workflow-agent
- User level: B
- Target platform: Desktop app (Electron default, Tauri backup), local build, no Docker
- Budget: Token 无限；API 按用量计费；具体月度金额 TBD
- Timeline: ASAP 跑通最小 MVP；具体日期 TBD
- AI in product scope: yes
- Research status: Researched with sources (2026-08–2026-11 public sources); uncertain items labeled
- Constraints: 零/最小核心 Agent 框架源码修改；全开源栈；本地桌面；不用 Docker；mock API 且接口可扩展；token 无限；无正式合规要求但需数据安全与提示注入防护；MVP 单用户
- Decisions: Pi Agent 官方 TypeScript；LangGraph TS；`WorkflowProvider` 抽象；Enter 即显式提交确认；LangGraph interrupt/resume；`tool_call` RBAC；禁用宽泛内置工具；MCP-ready 工具边界，完整 MCP Gateway P1；Electron 默认
- Open questions: 真实系统 API 契约；目标 OS/签名；LangGraph TS checkpointer 选型；MCP Gateway P1 边界；API provider 数据保留设置；审计日志保留周期
- Source files: Research status Researched with sources. 本报告基.txt → agent_docs/PRD-workflow-agent-MVP.md
---
```json
{
  "schemaVersion": 1,
  "documentType": "prd",
  "appName": "workflow-agent",
  "oneLiner": "让新手在 AI 助手引导下完成业务流程处理",
  "targetUsers": "不熟悉具体业务流程的新手业务执行者（MVP 为单用户本地桌面）",
  "phase": "Foundation",
  "mustHave": [
    "能力发现与引导",
    "启动流程与动态字段收集",
    "参数校验与缺字段自愈",
    "Enter 显式提交确认门与 suspend/resume",
    "任务状态查询与跨会话恢复",
    "异常分类与瞬时错误重试",
    "审计日志",
    "Electron 桌面应用打包与安全基线"
  ],
  "niceToHave": [
    "MCP Gateway / MCP 工具边界落地",
    "真实工作流系统适配器",
    "多工作流能力清单",
    "跨平台打包与签名"
  ],
  "notInMvp": [
    "多 Agent 编排",
    "真实企业系统集成",
    "完整 MCP Gateway",
    "UI 打磨与设计系统",
    "模型训练/微调",
    "闭源商业平台依赖",
    "正式合规认证",
    "多用户/租户与角色权限"
  ],
  "successMetrics": [
    "本人完成一次端到端稳定性测试提交",
    "缺字段被捕获并引导补充后完成提交",
    "关闭 app ≥1 小时后重开可恢复任务状态与关键上下文",
    "≥80% 瞬时/参数类异常自动恢复",
    "工具调用与 Enter 确认 100% 有审计日志"
  ]
}
```
````
已按开发者模板完成，关键点已落进 PRD：**Enter 即显式确认**、**mock 但 `WorkflowProvider` 可替换**、**Electron 本地桌面、不用 Docker**、**Pi Agent TS + LangGraph TS**、**跨会话恢复**。研究中的不确定项保留在 Open Questions，没有升级为事实。
1. **审阅 PRD**：重点看 P0 功能、`Out of Scope (Not in MVP)`、成功指标是否符合你的预期。
2. **保存** `PRD-workflow-agent-MVP.md`（含 Handoff Context 与末尾 JSON），最终位置 `agent_docs/PRD-workflow-agent-MVP.md`。
3. **进入 Part 3**：在你选择的聊天中粘贴完整 `part3-tech-design-mvp.md` 提示词，并附上本 PRD；可另附研究报告。新聊天即可，不假设历史会话或仓库访问。
```text
Use the attached PRD and its Handoff Context to create my technical design with the full Part 3 prompt I have supplied. Reuse my existing answers and preserve the agreed scope, budget, timeline, and constraints. Ask for missing technical decisions. Do not assume access to my previous chat or project files that I have not provided.
```