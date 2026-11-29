# 相机领域智能测试助手：基于 Pi Agent + LangGraph 的系统架构研究报告

> 
> 面向需求："用户提出相机域需求 → 智能助手识别意图 → 分类 → 路由到不同工作流（压测稳定性 / 跑红线用例 / 问题回归 等）→ 受控执行 → 结果回填与报告"。
> 
> 
> 技术底座：**Pi Agent**（pi-main monorepo）作为**执行引擎**（执行节点），**LangGraph**（控制平面）作为**独立编排层**。编排（工作流状态机、恢复、人工审批、超时重试、熔断）从 Pi 里抽离到控制平面；Pi 只当"单任务 Agent 执行节点"，双方通过 SDK（`createAgentSession`）与事件订阅衔接。
> 
> 
> 本报告是既有《相机域业务智能助手：系统化软件架构研究报告》的改版：以"Pi Agent + LangGraph 双平面"为主干重写，融合原报告已核验的 pi 源码事实、缝点全景与业界调研，并对设计中的术语做了与真实源码一致的修正（见 §2.4 术语对齐）。报告只做设计，不涉及任何代码改动。

---

## 0. 执行摘要

- **核心结论**：把"谁能干、怎么干、怎么不干坏事"端到端交给一个独立控制平面（LangGraph），让它用**有状态图（TypedState + Checkpointer）**编排压测 / 红线 / 回归等长流程——支持**跨进程断点续跑、人工审批中断（`interrupt()`）、节点级超时与有限重试、全局熔断**；Pi 只服务一种角色：**在单个节点里把一个"测试子目标"当作一个 Agent 任务跑完**（`createAgentSession().then(session => session.prompt(...))`），通过 `session.subscribe()` 把事件流回控制平面做进度与审计。
- **对 Pi 的修改量：0。** 一切业务（分类、工作流、状态、审批、工具）都在 LangGraph 控制平面与 `@earendil-works/pi-coding-agent` SDK 层完成，pi 核心代码零改动；仅需按 §5.3 包装一层 `piExecutionNode` 防腐层，把 SDK 版本差异挡在 Pi 侧。
- **状态事实源是"文件系统"，不是检查点。** 每个任务实例独立目录（`tasks/{taskId}/`），`state.json` / `env/` / `logs/` / `artifacts/` / `checkpoints/` 各自职责清晰；LangGraph 的 SQLite Checkpointer 只做"加速恢复"的缓存，两者不一致时**以文件为准**。这规避了 LangGraph (TS) sqlite 检查点实现成熟度不及 Python 生态的问题（见 §4.3、§5.4）。
- **业界收敛形态相同。** 金融券商投研自动化、智能测试（Uber AutoCover 等）、通用 RAG、文档助手长任务 harness，最终都是"意图路由 + 有状态工作流编排（持久化 / 人工审批 / 检查点恢复）+ agent loop 嵌套（阶段内自由探索）"的三层混合架构。LangGraph 版本只是把旧方案里"宿主自研 DSL 状态机"换成了现成的图式编排引擎，形态不变、能力升维（§3、§4.3）。

---

## 1. 背景、目标与设计原则

### 1.1 背景

相机领域智能测试助手要解决的真实痛点：

- **压测稳定性**：老化 / 高低温 / 功耗 / 长时间跑测，动辄数小时到数天，期间要"资源、监控、崩溃日志、稳定性判定"，全程可中断可恢复。
- **跑红线用例**：标定、白平衡、对焦边界、曝光边界等红线项目，执行结果要与基线比对，**高风险、必须人工复核后放行**。
- **问题回归**：从用户问题（bug/issue）出发，解析、匹配关联用例、复现、验证、回归，形成报告闭环。
这三类任务都跨"多个阶段、多个进程生命周期、多次人工介入"，纯问答式 / 纯扩展式的 Agent 形态撑不住（进程一退、阶段就丢；审批无人等待；超时不焊死就无限挂起）。因此架构主线条件反射：

1. **跨阶段状态**必须落在控制平面且可断点续跑；
2. **人工审批**必须是一等公民（可长时间挂起，不占用对话流）；
3. **每个阶段的执行**仍要发挥 agent 的规划与工具能力（开放任务由 Agent 自由探索，而不是被硬编码流程锁死）。

### 1.2 设计原则（八条）

| # | 设计原则 | 具体含义 |
| --- | --- | --- |
| 1 | **对 Pi Agent 源码零修改** | Pi 只是执行节点 / 执行引擎，一切编排独立于 Pi，不改任何 pi 包源码与行为 |
| 2 | **编排与执行解耦（双平面）** | LangGraph 控制面负责"做什么、按什么顺序、出问题怎么办"；Pi 执行面只负责"把单个任务做好" |
| 3 | **工作流状态集中管理** | 全部状态由 TypedState + Checkpointer 统一承载（当前阶段、各阶段结果、错误历史、中断信息），满足前后阶段依赖 |
| 4 | **可扩展、可组合的工作流** | 节点注册制 + 声明式定义（§5.2.1）：新增工作流 = 写一份定义文件自动生成一张图；新增能力 = 新增节点，不牵一发动全身 |
| 5 | **发挥 Agent Loop 在业务中的真正能力** | Agent 阶段内自由 ReAct（规划/工具/迭代）完成开放任务；判定、生成、复盘等环节让 LLM 参与，而不是全部硬编码（五类价值见 §5.6） |
| 6 | **异常、超时、容错、熔断** | 节点级超时/有限重试、工作流级中断、全局步数/时长熔断（三层防御见 §5.5） |
| 7 | **文件即事实 · 状态可恢复** | 文件系统是唯一事实源，Checkpoint 仅加速；进程崩溃、机器重启后可从检查点无缝恢复 |
| 8 | **可观测、可审计** | 每个阶段埋点、事件上抛、JSONL 审计轨迹，方便复盘与追责 |

### 1.3 原始五条设计原则的逐条兑现（映射表）

新设计在改版前必须逐条显式回答原始五条诉求，落点如下：

| # | 原始原则（逐字） | 本架构的兑现方式 |
| --- | --- | --- |
| 1 | **对pi agent代码最大复用，最小修改** | 复用 `@earendil-works/pi-coding-agent` SDK 的 `createAgentSession` + `AgentSession`（prompt/steer/followUp/subscribe/compact/abort/dispose），agent 循环 / 工具规范化 / 扩展 / 技能 / prompt 模板 / 会话 JSONL 100% 复用；pi 源码零修改，仅包装一层 `piExecutionNode` 防腐层 |
| 2 | **能够灵活扩展后续能力，而不需要牵一发动全身** | 双平面解耦 + 节点注册制：执行能力新增 = 新增/替换一个节点；工作流新增 = 注册一张图；Pi 侧工具/技能新增 = SDK `customTools` + `.pi/skills`、`.pi/prompts` 资源文件，无需动既有图 |
| 3 | **能够做好工作流的状态管理，满足前后各种依赖的** | TypedState（`CameraTestState`）承载全部阶段结果；LangGraph 图结构天然表达节点间依赖（边 = 依赖）；SQLite Checkpointer + 文件双轨保证"阶段二能读到阶段一产出"且可断点续跑 |
| 4 | **能够方便扩展工作流** | 新增工作流 = 写一份声明式定义文件（§5.2.1）→ 生成器自动产出 `workflows/<name>.ts` 并注册进 `workflows/registry.ts`，无需手写 LangGraph；节点可复用；路由表由注册表生成（§5.1、§5.2） |
| 5 | **能够发挥agent loop真正在业务中的能力** | `piExecutionNode` 内 Pi 跑完整 agent loop（思考→工具→观察→再思考）完成开放子任务；LLM 参与路由判定 / 稳定性判定 / 根因分析 / 报告生成（§5.6 五类价值） |

---

## 2. Pi Agent 原生架构与复用边界（真实源码研读结论）

本章是基于 pi 源码研读后确认的"事实层"，是双平面方案里"Pi 能复用什么、哪些缝点可挂业务"的依据。与编号一并给出"设计里出现过的说法 → 真实情况"的对齐。

### 2.1 单仓库与包划分（真实命名）

| 包（真实） | npm 名 | 职责 | 与相机助手的关系 |
| --- | --- | --- | --- |
| `packages/agent` | `@earendil-works/pi-agent-core` | 无 UI 的 agent 核心：`agentLoop()`/`Agent`、`AgentHarness`、`ThinkingLevel`、工具规范化、持久化/恢复设计 | 底层执行引擎，最大复用对象（经 SDK 间接复用，**不直接 import**） |
| `packages/ai` | `@earendil-works/pi-ai` | 模型提供方：统一流式协议、鉴权、重试，覆盖数十家主流模型供应商（OpenAI/Anthropic/Google/Azure/Bedrock/Vertex/Ollama/LM Studio…，并支持 `models.json` 自定义 provider） | 分类器 / 执行节点共用一套模型运行时 |
| `packages/coding-agent` | `@earendil-works/pi-coding-agent` | **SDK 所在层**：`createAgentSession`/`AgentSession`/`SessionManager`、扩展系统、技能、prompt 模板、slash 命令、四种模式（tui/print/rpc/json） | **宿主与 LangGraph 控制平面 import 的包**；`"bin": { "pi": "dist/cli.js" }`，`configDir = ".pi"` |
| `packages/tui` | `@earendil-works/pi-tui` | 交互式终端 UI | 开发期演示入口 |
| `packages/server` | — | 实验性 headless 服务 | V1 嵌入形态的可选外壳参考 |

> 
> **术语对齐 ①（重要）**：原设计/常识里"SDK 从 `pi-agent-core` 导入 `createAgentSession`"不准确。
> 事实（已核验 `packages/coding-agent/docs/sdk.md` 与 `src/core/sdk.ts`）：
> `createAgentSession` 由 **`@earendil-works/pi-coding-agent`**（产品/SDK 层）导出；`@earendil-works/pi-agent-core` 提供的是底层 `Agent`/`setDefaultStreamFn`/`ThinkingLevel` 等原语（sdk.ts 反向 import pi-agent-core）。
> 因此本报告所有 `createAgentSession` 引用统一为 `@earendil-works/pi-coding-agent`。

### 2.2 可直接复用的关键机制速览

- **AgentSession（执行单元，SDK 公开面，已核验 `docs/sdk.md` + `src/core/agent-session.ts`）**：
  - `session.prompt(text, options?): Promise<void>` —— 一条用户消息走完整管道（输入事件 → slash 命令 → 技能/模板展开 → 权限校验 → 压缩检查 → `before_agent_start` → agent loop → `agent_settled`）。
  - `session.steer(text)` / `session.followUp(text)` —— 流式中排队注入（`streamingBehavior: "steer" | "followUp"`，见 `PromptOptions`）；即"控制平面唤醒/转向执行中 Agent"的原生通道。
  - `session.subscribe(listener: (e: AgentSessionEvent) => void): () => void` —— **事件订阅（注意：不是 Node EventEmitter）**，`event.type === "message_update" / "message_end" / ...` 供控制平面做进度与审计。
  - `session.setModel/setThinkingLevel/cycleModel/cycleThinkingLevel`、`session.messages/isStreaming`、`session.navigateTree/compact/abort/dispose`。
  - `createAgentSession(options): Promise<{ session, extensionsResult, modelFallbackMessage }>`，其中 `sessionManager: SessionManager.inMemory()` 可免落盘；默认经 `SessionManager.create(cwd)` 持久化。
- **`CreateAgentSessionOptions`（已核验 `src/core/sdk.ts` CreateAgentSessionOptions）**：`cwd`（默认 `process.cwd()`，即设计里 workDir 的真实落点）、`agentDir`（默认 `~/.pi/agent`）、`modelRuntime`、`model`、`thinkingLevel`、`scopedModels`、`noTools: "all"|"builtin"`、`tools`（**allowlist**）、`excludeTools`（denylist）、**`customTools`（注册额外工具的正确入参）**、`resourceLoader`、`sessionManager`、`settingsManager`、`sessionStartEvent`。
- **资源 / 装配（`resourceLoader` / `DefaultResourceLoader`）**：自动发现与加载
  - 扩展（Extension）：项目 `cwd/.pi/extensions/` ＋ 用户 `agentDir/extensions/`（`*.ts`、`*/index.ts`、package.json `pi.extensions` 三形态）；
  - **技能（Skills）**：项目 **`cwd/.pi/skills/`** ＋ 用户 `agentDir/skills/`；每个技能 = Markdown（frontmatter `name/description/disable-model-invocation`），`formatSkillsForPrompt` 生成 `<available_skills>` 注入 system prompt，模型按需展开调用；
  - **Prompt 模板**：项目 **`cwd/.pi/prompts/`** ＋ 用户 `agentDir/prompts/`；`.md` + frontmatter（`name/description/argument-hint`），非递归扫描，`prompt()` 默认 `expandPromptTemplates: true` 时按名展开。
- **扩展事件面（`ExtensionAPI.on`，约 30 类事件）**：`input`（transform/handled）、`before_agent_start`（返回 `{messages, systemPrompt}`，可覆盖整轮 system prompt）、`agent_start|end|settled`、`turn_start|end`、`message_start|update|end`、`tool_call`（返回 `{block, reason}`）、`tool_result`、`tool_execution_start|update|end`、`session_start|switch|fork|compact|shutdown|tree`、`project_trust`、`resources_discover`、`before_provider_request/after_provider_response`、`model_select/thinking_level_select`、`user_bash`；配 `registerTool/registerCommand/registerShortcut/registerMessageRenderer/registerEntryRenderer`；扩展上下文带 `ui/mode/cwd/sessionManager/modelRegistry/isIdle()/shutdown()/compact()`。
- **会话运行时**：`sendMessage(sendUserMessage)` 的 `deliverAs` 可选 `steer/followUp/nextTurn/triggerTurn`；`ExtensionCommandContext` 提供 `getSystemPromptOptions()/waitForIdle()/newSession()/fork(entryId)/navigateTree(targetId)/switchSession(path)`——天然的子会话/分支能力（问题回归 fork 历史会话）。
- **会话持久化**：append-only JSONL 会话树（`session-manager.ts`），落 `agentDir/sessions/<...>/<fileTimestamp>_<sessionId>.jsonl`；`/export .jsonl`、`/import`、CLI `--export`。
- **运行模式**：`interactive/tui`、`print (-p)`、`rpc`（headless JSON-lines，事件流式输出）、`json`。> 
> **术语对齐 ②**：设计里的 `.agents/skills/` 与真实布局不一致。真实技能目录是**项目 `.pi/skills/`** 与**用户 `agentDir/skills/`**（`configDir = ".pi"`）。下文统一用 `.pi/skills/{skill}/SKILL.md`。`.pi/prompts/` 与真实项目模板目录一致，可沿用。

### 2.3 可挂业务的"缝点全景"（沿用旧报告，更新到 SDK 视角）

| Pi 机制 | 相机业务用途 |
| --- | --- |
| `createAgentSession` + `AgentSession.prompt/steer/followUp` | **执行节点核心**：每个测试子任务 = 一次 Agent 会话；控制平面用 prompt 下发目标、用 steer/followUp 在流式中注入阶段指令 |
| `session.subscribe` | 事件桥：把 `message_update`/`message_end`/agent/turn 事件上抛给控制平面做进度、审计、判定 |
| `customTools` / `tools`(allowlist) / `excludeTools` | 每节点**白名单**限定工具（压测/红线/日志/回归/报告工具），越权动作根本不在会话里 |
| 技能 `.pi/skills/*/SKILL.md` | 每个工作流的"操作手册"，自动注入 system prompt，模型按需展开调用（如 `red-line-run` 技能） |
| Prompt 模板 `.pi/prompts/*.md` | 每节点可选的 fixture 化提示模板（如红线执行模板），`prompt(..., {expandPromptTemplates:true})` 展开 |
| `session.setModel/setThinkingLevel` | 换挡：解析/规划阶段用大模型高思考，执行/汇总阶段切快模型 |
| `session.compact()` | 长流程阶段末压缩上下文，防膨胀 |
| `session.abort()` / 节点超时 | 节点级超时：杀执行进程、abort 会话、LangGraph 标记节点失败/重试 |
| `dialogFile/sessionId/session.messages` + `session-manager` JSONL | 审计轨迹 + 可回放历史 + 恢复 durable 边界（pi 侧事实源） |
| 扩展事件（若启用 extension） | 兜底缝点：`input`/`before_agent_start`/`tool_call(block)`/`agent_settled` 等可作为"Pi 会话内"补充钩子（本方案默认不需要，SDK 面够用） |

> 
> 关键取舍：本方案**优先走 SDK 面**（subscribe + prompt + customTools），把编排留在 LangGraph；若未来需要"Pi 会话内部的自主路由/护栏"，再补一层扩展返回 `extensionsResult` 装配，不改变双平面结构（见 §8）。

### 2.4 术语对齐一览（设计说法 → 真实事实）

| 项 | 设计/旧稿说法 | 真实情况（已核验） |
| --- | --- | --- |
| SDK 包名 | `@earendil-works/pi-agent-core`（createAgentSession） | `createAgentSession`/`AgentSession`/`SessionManager` 在 **`@earendil-works/pi-coding-agent`**；pi-agent-core 是底层原语包 |
| 技能目录 | `.agents/skills/` | 项目 **`.pi/skills/`** ＋ 用户 `agentDir/skills/` |
| Prompt 模板目录 | `.pi/prompts/` | 正确：项目 **`.pi/prompts/`** ＋ 用户 `agentDir/prompts/`，`.md`+frontmatter |
| `createAgentSession` 入参 | `{tools, systemPrompt, workDir, onEvent}` | 真实为 `{cwd, agentDir, modelRuntime, model, customTools, tools, excludeTools, noTools, resourceLoader, sessionManager, ...}`；**无** `systemPrompt/workDir/onEvent` 直参——工作目录用 `cwd`，工具用 `customTools`+白名单，事件用 `session.subscribe()`，system prompt 覆盖用 `before_agent_start` 扩展钩子或 `agent.state.systemPrompt` |
| 会话持久化 | — | append-only JSONL 树，`agentDir/sessions/...`；`SessionManager.inMemory()` 可免落盘 |
| 内置 MCP | 隐含存在 | pi 无内置 MCP；统一经工具（`customTools`/扩展 `registerTool`）接入业务数据源 |

---

## 3. 业界调研对照

> 
> 说明：本节行业引用基于训练知识与既有报告（原 §5），沙箱无外网、未能在运行时逐条核验 URL；正式采用前请在企业网络环境二次核实（见 §附录 B）。兰色标出的采纳启示均已映射到本方案对应章节。

### 3.1 金融 / 券商投研自动化

- **Jefferies**（投研机构）：用大数据平台支撑研报数据流水线、风控模型实时计算，把"读数据→取数→计算→出表"做成半自动化接口，分析师专注判断，而非重复取数。启示：**报告/数据环节做成受控节点、LLM 只做"判定与叙述"，取数与计算走确定代码路径**；对应本方案"节点 = 目标 + 白名单工具 + 结构化输出"。
- **招商证券等券商知识服务**：把投顾/客服知识库 + 检索 + 生成结合，先检索再生成，保留出处。启示：**回归用例的"关联用例匹配"阶段采用检索优先**，用例库向量化 + 关键词兜底（§6.3 关联用例匹配节点），保证可解释、可引用。
- 其它国内券商竞品：入口统一、意图分层（闲聊/合规问答/投研任务），与本方案 Router 异曲同工。

### 3.2 智能测试（本次改版新增域）

- **Uber AutoCover / Uber 端到端测试自动化**：用海量线上流量 + 自动生成 UI 测试覆盖，测试用例由"真实用户路径"驱动，减少人工撰写。启示：**红线用例与回归用例的"用例生成"由 Agent 辅助**（解析需求→枚举边界→映射到用例库），人工只做审批与核对。
- **Testin XAgent 等移动端测试 Agent**：把"需求→用例→执行→报告"做成 Agent 管线，测试设备/脚本/日志全自动串联。启示：**与设备资源层解耦**：压测/红线执行节点只对"测试资源预留接口"说话（本方案工具白名单里的环境/设备操作，统一走 `camera_reserve_env` 语义的工具）。
- **微软 Azure Test Plans / 智能回归**：用例优先级化、失败定位回填到代码/用例，形成"失败→定位→回填"闭环。启示：**异常诊断节点把结果回填到工作流状态**（`errorHistory` / `stageResults`），供后续报告与自学习（§6.1 异常诊断分支）。

### 3.3 智能问答 / RAG（原有域保留）

- 通用 RAG 三段式：**知识切分 → 向量 + 关键词混合检索 → 生成（附引用）**；企业落地还要做权限过滤、知识时效、评测集。
- 采纳（映射本方案）：
  - **A. 路由最小化原则**：能用规则/正则就先用规则，规则不中再上 LLM（§5.1 三层路由：规则→LLM→阈值）——既省成本又保审计；
  - **B1. 混合检索**：红线/回归场景的"关联用例匹配"用向量相似度 + 用例 ID/特性关键词双路召回，召回集交给 LLM 二次排序（§6.3）；
  - **C. 权限前置**：用例/设备/缺陷库的查询在进入 Agent 前先过 ACL，绝不把权限逻辑交给模型（§5.5 工具白名单天然隔离）。

### 3.4 投资投研（原有域保留）

- 大模型在投研是"半自动流程"：信息采集/研报生成可自动，但**投资决策、交易执行必须人工**。
- 采纳（映射）：
  - **D. 高风险环节人工强制干预**：红线用例 / 线上压测 / 产线变更 = 必须审批节点（`interrupt()` 挂起等人），绝不自动放行（§6.2、§5.5）。
  - **B2. 人机分界**：Agent 输出"建议 + 证据链"，人做最终决定；本方案每个审批节点保留完整上下文（`interruptInfo` + 证据链接）供审批人决策。

### 3.5 文档助手 / 长时任务 Agent（原有域保留，升级观点）

- Anthropic 系长任务 harness 引入 **external-command（在子进程里逐步推进）** 与 **filesystem 持久化状态**，本质是"进程管生命周期、文件管状态"。这正是本方案 §4.3 的机理：**Pi 的 AgentSession 是子进程内的一次性执行单元；跨阶段的真相在文件系统**。
- 采纳（映射）：
  - **E. 进程 = 生命周期，文件 = 真相**：控制平面（LangGraph worker）负责"驱动作业、接收事件、按图推进"；任务状态、环境下发、日志、产物全部落地到 `tasks/{taskId}/`（§5.4 文件即事实）。

### 3.6 采纳启示汇总（A–E）

| 启示 | 内容 | 本节落点 |
| --- | --- | --- |
| A | 可规则绝不 LLM，LLM 兜长尾（Router 三层） | §5.1 |
| B1/B2 | 混合检索（向量+关键词）+ 人机分界（建议+证据链） | §6.3、§6.2 |
| C | 权限/ACL 前置，绝不交给模型 | §5.5 |
| D | 高风险强制人工审批，先挂起后放行 | §6.2、§5.5 |
| E | 进程管生命周期、文件管状态 | §4.3、§5.4 |

### 3.7 与典型编排框架的取舍（LangGraph vs Temporal）

| 维度 | LangGraph（本方案选定） | Temporal（备选/演进位） |
| --- | --- | --- |
| 编排模型 | 图（StateGraph）+ 状态快照 + `interrupt()` 打断恢复 | 状态机 via 工作流代码 + Signal/Query 驱动 |
| 与 Agent 亲和度 | 同为 TS/JS、同为"节点=可挂 agent"心智，图上天然有"执行/判定/审批"节点 | 略重，需把 agent 包成 Activity |
| 超时/重试/熔断 | 节点级 RetryPolicy 内建；超时需自实现 | Activity 级 Timeout/RetryPolicy 成熟 |
| 人工审批 | `interrupt()` 一等公民 | Signal + await 人为模式 |
| 检查点 | Checkpointer（SQLite 内存态加速） | 工作流状态内建自动 durable |
| 适用阶段 | MVP/V1（单机多进程、看图编排） | V2（多实例、独立 worker、数小时 soak、需要 query/审计服务化） |
| 结论：**MVP 与 V1 用 LangGraph**（与 Pi 同生态、上手快、图即文档）；**V2 若出现跨机器调度 / 数小时 soak 独立 worker / 需要企业级审计服务化，把控制平面平移到 Temporal**，Pi 依旧只当"Activity 内的 agent 引擎"，执行面形态不变（§8.2 演进）。 |  |  |

---

## 4. 整体系统架构设计

### 4.1 总体分层（四层）

```
┌──────────────────────────────────────────────────────────────────────────┐
│  接入层   Web / CLI / 工单 / CI 触发（<camera-test-assistant> 对外接口）        │
└──────────────┬───────────────────────────────────────────────────────────┘
               │  submit(task)
┌──────────────▼───────────────────────────────────────────────────────────┐
│  1 控制平面（编排层） LangGraph                                              │
│     · 需求分类与路由（Router：规则 + LLM + 阈值 + 人工兜底）                     │
│     · StateGraph 工作流：执行 / 判定 / 审批 / 诊断 / 报告 节点                     │
│     · Checkpointer(SQLite) + 文件双轨；interrupt() 人工审批             │
│     · 节点级超时 / RetryPolicy，全局步数与时长熔断              │
└──────┬──────────────────────────────┬────────────────────────────────────┘
       │  per-node: run(pi)            │  approve/reject、事件上抛
┌──────▼──────────────────────────────▼────────────────────────────────────┐
│  2 执行平面（执行层） Pi Agent（最大复用，零修改）                                │
│     · @earendil-works/pi-coding-agent：createAgentSession → AgentSession     │
│       session.prompt(taskGoal) 跑一个完整 agent loop（思考→工具→观察→再思考）      │
│     · session.subscribe() 事件流上抛给控制平面                                  │
│     · session.steer/followUp、abort、compact、setModel                        │
│     · customTools 白名单（解析/环境预留/压测/红线/日志/回归/报告）                 │
│     · resourceLoader 装配 .pi/skills + .pi/prompts                            │
└──────┬────────────────────────────────────────────────────────────────────┘
       ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  3 持久与可观测层                                                          │
│     · 文件即事实：tasks/{taskId}/{task.json, state.json, env/, logs/,        │
│       artifacts/, checkpoints/, report/}                                   │
│     · sqlite checkpoint（加速恢复缓存，以文件为准）                             │
│     · JSONL 审计轨迹 / 事件指标（prometheus 等）                                │
└──────────────────────────────────────────────────────────────────────────┘
```

### 4.2 各层职责

- **接入层**：接收任务（HTTP/CLI/工单/CI），解析为 `TaskClassification`，交给控制平面，返回 `taskId` 与可轮询/订阅的进度；不承载业务逻辑。
- **控制平面（LangGraph）**：唯一"知道怎么编排"的地方。持有 TypedState、按图推进节点、检查点落盘、处理人工审批、执行超时/重试/熔断、向接入层暴露状态查询与审批接口。
- **执行平面（Pi）**：唯一"知道怎么把一个目标做好"的地方。`piExecutionNode` 封装 `createAgentSession`，一次调用 = 一次 Agent 会话 = 一个完整 agent loop；把事件流回控制平面。Pi 完全不感知"我在第几个阶段、工作流长什么样"。
- **持久与可观测层**：三类存储（任务文件、checkpoint、审计/指标），全生命周期可复盘。

### 4.3 架构关键决策与动因（含与旧方案演进对照）

1. **为什么把编排从"Pi 扩展 + 宿主自研 DSL 状态机"升级为"LangGraph 独立控制平面"？**
   旧方案（既有报告）把工作流状态机放在宿主壳（host）+ Pi 扩展事件钩子里推动，靠实例库 + turn 边界恢复。它能覆盖 MVP，但在**跨进程长流程、独立 worker、人工审批中断、节点级超时/重试、全局熔断、可观测审计**这几个维度都要自己造轮子。LangGraph 把这些能力现成内置（StateGraph + Checkpointer + `interrupt()` + RetryPolicy + 电报级可观测）。**形态不变**（"对话进流程"、"阶段内自由 agent"、"审批即暂停"），**编排后端升维**。
2. **为什么 Pi 不直接跑整个长流程，而只当执行节点？**
   - Pi 的 AgentSession 是**有状态对话会话**，天然面向"一轮/一轮内自主"，不适合承载"跨天、跨进程、跨人工审批"的工作流状态；
   - 长流程编排（恢复、重试、熔断、审批）若放进 Pi 会话/扩展事件里，会把业务生命周期和"进程生命周期"焊死——进程一退状态就丢；
   - 双平面后，**Pi 崩溃/重启只损失"当前这一个节点的当前一次执行"**，控制平面用 RetryPolicy 或换节点续跑，工作流整体无恙。
3. **文件即事实 + Checkpoint 仅加速**（用户设计 5.4 的原意，与 LangGraph (TS) 生态现实天然吻合）：
   - LangGraph 官方 checkpoint 在新版 Python 生态成熟，TS 的 sqlite 适配器**成熟度与稳定性弱于文件方案**；
   - 因此：`state.json`、`env/`、`artifacts/` 等**文件是唯一事实源**；SQLite Checkpointer 只做"内存态快速恢复缓存"。两者冲突时**以文件为准**（§5.4 恢复策略）。
4. **一个任务 = 一套目录 + 一个图实例**：不共享全局状态，天然支持并发任务、隔离离线归档、按任务维度审计。

### 4.4 运行期物理视图

```
camera-test-assistant 进程（控制平面 + 同进程最薄本地 Web UI，可选独立 worker）
 ├─ @langchain/langgraph  StateGraph + SQLite Checkpointer
 ├─ workflows/registry.ts  → 图注册表（压测/红线/回归）
 ├─ nodes/*                → 执行/判定/审批/诊断/报告 节点
 ├─ pi-integration/ → session-factory.ts（createAgentSession 工厂）+ event-bridge.ts（事件桥）
 └─ storage/               → tasks/{taskId}/ 文件、checkpoints.sqlite、logs/ 双轨审计（workflow.log + pi-session.jsonl）
Pi Agent 会话（执行节点内部，可进程内亦可子进程）
 └─ @earendil-works/pi-coding-agent
     ├─ createAgentSession({cwd: tasks/{id}/env, customTools:[...], resourceLoader})
     ├─ session.prompt(goalText, {expandPromptTemplates:true})
     ├─ session.subscribe(evt => 控制平面)   ← 事件上抛
     └─ session.abort() / session.compact()  ← 超时 / 压缩
```

---

## 5. 核心模块设计

### 5.1 需求分类与路由（Router）

**接口（原文保留）：**

```
interface TaskClassification {
  workflowType: "stress_test" | "red_line" | "regression" | "debug";
  target: string;                 // 设备/模块/用例目标
  priority: "P0" | "P1" | "P2";
  constraints: Record<string, any>;
}
```

**三层路由（规则 → LLM → 阈值 → 人工兜底，原则 A）：**

1. **规则层（确定性、零成本、可审计）**：设备型号表、关键词/正则（压测/老化/高低温/功耗/稳定性/soak/stress → `stress_test`；红线/标定/白平衡/对焦边界/曝光边界 → `red_line`；回归/bug/复现/issue/缺陷 → `regression`）、结构化入口元数据（工单标题/标签/优先级）。命中即路由。
2. **LLM 层（兜底、覆盖长尾）**：规则未命中或低置信时，一次轻量分类调用（few-shot + JSON structured output，schema 见上），输出 `TaskClassification`。
3. **阈值策略**：`confidence ≥ 0.9` 直接建任务实例；`0.6~0.9` 进入"人工确认/追问澄清"节点（`interrupt()` 挂起，不占用执行流）；`< 0.6` 归 `debug`（自由问答/人工工单）。
4. **安全分拣**：`red_line` 强制走审批节点；`stress_test` 若 `constraints.risk ∈ {online, production}` 也强制审批。**高风险动作绝不留在自由执行里放行**（原则 D、§5.5）。
5. **路由产物**：`taskId` + `TaskClassification` + 一张"起始图"引用 + 路由上下文快照，写入 `tasks/{taskId}/task.json`，随后交给对应 StateGraph。

### 5.2 LangGraph 工作流编排（有状态图 + 注册制）

**工作流参数化状态（原文保留，字段合并为 `CameraTestState`）：**

```
interface StageResult {
  stage: string;
  status: "pending" | "running" | "passed" | "failed" | "skipped";
  output?: unknown;          // 结构化结果
  startedAt?: number;
  finishedAt?: number;
  rawLog?: string;           // 关联日志文件路径 or 摘要
}
interface CameraTestState {
  taskId: string;
  workflowType: "stress_test" | "red_line" | "regression" | "debug";
  targetDevice: string;
  firmwareVersion: string;
  currentStage: string;
  stageResults: Record<string, StageResult>;
  workDir: string;          // tasks/{taskId}/env
  logDir: string;           // tasks/{taskId}/logs
  reportPath?: string;      // tasks/{taskId}/report/…
  errorHistory: Array<{ node: string; error: string; retryCount: number }>;
  interruptInfo?: { node: string; reason: string; requestedAt: number; resolvedBy?: string };
  startTime: number;
  updateTime: number;
}
```

**节点注册制（原则 4）：**

```
// src/orchestration/nodes/registry.ts —— 统一节点注册表
export interface WorkflowNode<State extends CameraTestState> {
  name: string;
  description: string;
  timeoutMs?: number;                 // 节点级超时
  retry?: { maxAttempts: number; backoffMs: number };   // 节点级重试
  run: (state: State, ctx: NodeContext) => Promise<Partial<State>>;
}
// src/orchestration/workflows/registry.ts —— 工作流 = 节点 + 图
export const workflows: Record<string, () => StateGraph<CameraTestState>> = {
  stress_test: stressTestGraph,   // §6.1
  red_line:     redLineGraph,     // §6.2
  regression:   regressionGraph,  // §6.3
};
```

- **新增工作流 = 新增一个图**（组成链与分支）＋ 注册进 `workflows/registry.ts`；新节点只需实现 `WorkflowNode` 并在一张图里引用，**不动既有图**（原则 2、4）。默认经 §5.2.1 的声明式定义文件落地，`workflows/*.ts` 由生成器产出维护；仅极少数 Graph API 特例手写（`custom: true`）。
- **依赖**：图的边（`addEdge`/条件边）即前后依赖声明；`stageResults[stage]` 满足"阶段二读取阶段一产物"。
- **人工审批**：审批用 `interrupt()` 一等公民挂起（见 §6.2 红线工作流示范），恢复时从被打断点继续，不需要外部 signal hack。

#### 5.2.1 工作流图的两种定义方式（声明式定义文件 + 生成器）

> 参考实现：[langgraph-declarative](https://github.com/pjasielski/langgraph-declarative)（Python）——"YAML 声明结构 + registry 映射行为 + 编译器接线成 `StateGraph`"，与本节的 `workflow-defs/*.yaml` + `WorkflowNode` registry + `gen-workflows.ts` 同构，DSL 设计可对照参考；本方案以 TypeScript 实现（生成器产出 TS 图）。

**为什么要有中间层。** 上文的 `StateGraph` 属于 LangGraph API，直接手写要求作者熟悉 `addNode`/`addEdge`/`addConditionalEdges`/`interrupt()` 等概念。为让不懂 LangGraph 的 B 阶段开发者也能按**规则和约束**完整地声明一张图（有哪些节点、谁连谁、何时分叉、要不要人工审批、超时/重试几何），默认走**声明式定义文件 → 生成器 → 自动产出 TS 图**：

```
src/orchestration/workflow-defs/<name>.yaml   ← 用户编辑入口（完备图信息，无 LangGraph 语法）
        │  scripts/gen-workflows.ts            ← 校验 + 生成（见下）
        ▼
src/orchestration/workflows/<name>.ts          ← 生成产物（StateGraph，带 "DO NOT EDIT" 头）
        │
        ▼
workflows/registry.ts                          ← 由生成器同步登记（无需手工维护）
```

**定义文件**：一张图一份 YAML，节点 `id` 唯一、`kind` 描述执行性质、`edges`/`branches` 描述拓扑，`human` 节点声明审批闸。示意（压测流程 §6.1 的 8 节点链）：

```
# src/orchestration/workflow-defs/stress-test.yaml
name: stress_test            # 注册表 key（= 工作流名，全局唯一）
entry: env_prep              # 入口节点
nodes:
  - id: env_prep
    kind: pi                 # pi=执行节点（piExecutionNode 封装）；control=控制平面；human=人工审批闸
    desc: 环境准备
    timeoutMs: 1800000       # 节点超时，须在 §5.5 界内
    retry: { maxAttempts: 2, backoffSec: 5 }   # retry ≤ 2 + backoff（§5.5）
    tools: [device_reserve, version_check]      # customTools 白名单
  - id: plan
    kind: pi
  - id: run_stress
    kind: pi
  - id: collect
    kind: pi
  - id: judge
    kind: control            # 判定（规则 + LLM，§5.6）
  - id: diagnose
    kind: pi
  - id: suggest
    kind: pi
  - id: report
    kind: control
edges:
  - from: env_prep
    to: plan
  - from: plan
    to: run_stress
  - from: run_stress
    to: collect
  - from: collect
    to: judge
  - from: judge
    branches:                # 条件边：judge 输出 passed → report；failed → diagnose
      passed: report
      failed: diagnose
  - from: diagnose
    to: suggest
  - from: suggest
    to: report
```

`kind: human` 节点示例（红线流程 §6.2 的 `human_review`）：声明后生成器自动装配 `interrupt()` 审批闸 + 条件边（`approved` → 继续 / `rejected` → 收尾报告）；启用审批后**永不自动放行**（§5.1 安全分拣、§1.3 原则 4）。

```
  - id: human_review
    kind: human
    desc: 人工复核（红线强制审批闸）
```

**生成器 `scripts/gen-workflows.ts`（`npm run gen:workflows`）：**

- 读取全部 `workflow-defs/*.yaml` → 先按定义文件自身的 schema（TypeBox/JSON Schema，`workflow-defs/workflow.schema.ts`）校验 → 再按业务约束校验 → 产出 `workflows/<name>.ts`（StateGraph：`channels` 取自 `state.ts`、`addNode` 使用已注册的 `WorkflowNode` 实现、`edges`/`branches` 机械翻译成 `addEdge`/`addConditionalEdges`、`kind: human` 装配 `interrupt()`）。
- 生成文件头：`// DO NOT EDIT —— generated by scripts/gen-workflows.ts from workflow-defs/<name>.yaml`。
- 同步重写 `workflows/registry.ts` 注册全部工作流（含 `custom` 图，见下）。
- **确定性生成**：同一份定义文件多次生成逐字节一致（配 snapshot 测试，见 `testing.md`）。
- 提交前必跑：`npm run gen:workflows` 先于 `npm run check`；手改生成产物与定义文件不一致即被 CI/check 拦截。
**生成期强制校验（违反即报错、拒绝生成；作者无需懂 LangGraph 也会被引导修正）：**

1. 节点 `id` 唯一；`name` 全局唯一；`entry`、每条 `edges.from/to`、`branches` 目标必须指向存在的节点。
2. `kind ∈ {pi, control, human}`；`pi` 节点可带 `tools` 白名单（不放宽内置工具，§5.5 工具安全）。
3. `timeoutMs`/`retry.maxAttempts` 落在 §5.5 界内（retry ≤ 2 + backoff；红线执行 30min / 压测采集 20min）。
4. `branches` 全集必须覆盖该节点全部可能输出，且分支目标存在——拒绝"漏分支"导致未知边。
5. 图必须有至少一个出口节点；多出口时 `entry` 保证可达。
6. 生成产物与定义文件一致性：手改 `workflows/*.ts` 会在 diff/check 阶段被拦截。
**逃生舱（`custom: true`）**：个别需要 LangGraph 特殊 API 的图可声明 `custom: true` 并手写对应 `workflows/<name>.ts`；生成器跳过它但仍登记进注册表。默认不开，属高级手段。

### 5.3 Pi Agent 执行节点封装（piExecutionNode）

**封装目标**：把"跑一个测试子任务"变成"给 Pi 一个目标 + 一组工具 + 一份环境，拿回结构化结果 + 事件流"。**对 SDK 版本差异做防腐**（原则 1）。注意：样例中直接使用了已核验的真实 API。

```
// src/orchestration/nodes/pi-executor.ts
import {
  createAgentSession,
  ModelRuntime,
  SessionManager,
  DefaultResourceLoader,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
export interface PiTaskRequest {
  cwd: string;                                   // 任务工作目录 tasks/{taskId}/env
  goal: string;                                  // 节点的目标描述（含上下文）
  model?: string;
  thinkingLevel?: "low" | "medium" | "high";
  customTools?: ToolDefinition[];                // 节点白名单内注册的相机域工具
  streamingBehavior?: "steer" | "followUp";      // 默认非流式/排队
  onEvent?: (evt: AgentSessionEvent) => void;    // 事件桥回调
  signal?: AbortSignal;                          // 节点超时/全局熔断时 abort
}
export interface PiTaskResult {
  ok: boolean;
  summary: string;                               // 结果摘要/结构化输出
  transcriptPath?: string;                       // pi 会话 JSONL 归档路径
  error?: string;
}
export async function piExecutionNode(req: PiTaskRequest): Promise<PiTaskResult> {
  const { session, extensionsResult } = await createAgentSession({
    cwd: req.cwd,                        // ← 工作目录真实落点
    modelRuntime: await ModelRuntime.create(),   // 复用统一模型运行时（分类器/执行共用）
    model: req.model,
    thinkingLevel: req.thinkingLevel,
    sessionManager: SessionManager.inMemory(),   // 会话免落盘；审计 JSONL 由 event-bridge 的 session.subscribe 写入 logs/pi-session.jsonl（§5.7）
    customTools: req.customTools,                // ← 正确加工具入口（tools 是 allowlist）
    resourceLoader: new DefaultResourceLoader({ cwd: req.cwd }),
      // 自动装配项目 .pi/skills 与 .pi/prompts（节点所需的“操作手册”与模板）
  });
  const unsub = session.subscribe((evt) => req.onEvent?.(evt));  // 事件上抛控制平面
  try {
    await session.prompt(req.goal, { expandPromptTemplates: true });
      // 若流式中需要排队注入：session.followUp(...) / session.steer(...)
    return { ok: true, summary: extractSummary(session.messages) };
  } catch (e) {
    return { ok: false, error: String(e) };
  } finally {
    unsub();
    session.dispose();
  }
}
```

**运行时注意（设计补全）：**

- **`ModelRuntime` 单例复用**：分类器/执行节点共用同一模型运行时（鉴权、供应商路由统一），避免每个节点重复建连。
- **超时 = abort**：节点超时由控制平面发 `AbortSignal` → `session.abort()` → 任务目录留存现场（会话 JSONL + 日志），LangGraph 标记节点失败 → 触发 RetryPolicy 或异常诊断分支。
- **结构化输出**：summary 提取自 `session.messages` 中工具结果/最终回答（配合节点级 prompt 约定输出 JSON 摘要，见 `.pi/prompts` 模板）。
- **环境隔离**：`cwd` 指向 `tasks/{taskId}/env`，SQLite/临时文件/脚本运行全在该目录，任务间互不污染。

### 5.4 状态管理与落盘（文件即事实 + 双轨）

**任务目录（原文保留，字节级职责清晰）：**

```
tasks/{taskId}/
├─ task.json          # 任务定义：TaskClassification + 起始图引用 + 元数据
├─ state.json         # 权威状态（CameraTestState 快照，每次节点结束更新）
├─ env/               # 执行环境工作目录（pi 会话的 cwd，脚本/临时文件都在这）
├─ logs/
│  ├─ pi-session.jsonl   # pi 会话事件/消息归档（审计）
│  ├─ device.log         # 设备日志（压测/红线采集）
│  └─ workflow.log       # 控制平面日志（节点进出、超时重试、熔断）
├─ artifacts/         # 压测数据、截图、日志包、报告中间产物
├─ checkpoints/       # 文件检查点（stage-{stage}-{ts}.json，节点完成时落）
└─ report/            # 最终报告（report.md 或打包产物）
```

**三层存储职责与恢复优先级（原文保留 + 补全）：**

| 存储 | 角色 | 说明 |
| --- | --- | --- |
| 文件系统（`state.json` + `checkpoints/`） | **唯一事实源** | `state.json` 为权威状态；每节点完成落一个 `checkpoints/stage-*.json`，文件即"可回溯、可审计、可离线归档" |
| LangGraph SQLite Checkpointer | **加速恢复缓存** | 内存态/图态快速恢复；不承担真相 |
| pi 会话 JSONL（`logs/pi-session.jsonl`） | Pi 侧事实源 | Agent 交互历史、工具结果、审计证据链 |
| **恢复策略（原文保留）：** |  |  |

1. 任务启动时**优先尝试从 LangGraph Checkpoint 恢复**（快路径）；
2. Checkpoint 失效/缺失/与文件不一致时，**扫 `checkpoints/` 目录重建** `CameraTestState`，从最后一个已完成节点续接；
3. **文件系统为唯一事实源**：`state.json` 总被当作权威，冲突一律以文件为准；
4. 每个节点结束写 `state.json` + 检查点 + `workflow.log` 是**原子性要求**（写临时文件再 rename），避免半写状态。

### 5.5 异常处理与熔断（三层防御）

| 层级 | 机制 | 说明 |
| --- | --- | --- |
| **节点级** | 节点超时（AbortSignal → `session.abort()`）+ 有限 `RetryPolicy` | 每个节点有超时（如红线执行 30min / 压测采集 20min）与最大重试次数（默认 2）+ 退避；`errorHistory` 记录每次失败 |
| **工作流级** | `interrupt()` 人工审批 + 阶段级降级 | 高风险/歧义节点**先挂起等人**而非自动继续；判定类节点失败可降级为"跳过 + 人工复核"； |
| **全局级** | 步数上限 + 总时长上限 + 熔断 | 总节点步数上限（如 30）、总运行时长上限（如 48h）；连续 N 个节点失败 → 熔断整条工作流，标记 `failed` 并出具部分报告，供人工接管 |
| **安全** | 工具白名单 + 审批闸 | `customTools` 白名单限定每节点可用工具；高风险（红线执行/线上压测）必须审批节点解锁后才允许真实执行 |

> 
> 与 Pi 侧的关系：Pi 会话内的 `tool_call` 越权风险在 SDK 层已通过 `customTools` 白名单杜绝（会话里根本没有未授权工具）；若未来启用扩展，仍可加 `tool_call → {block, reason}` 兜底护栏（旧报告缝点表，§8 保留）。**权限/ACL 一律前置在控制平面，绝不交给模型判断**（原则 C）。

### 5.6 Agent Loop 的五类业务价值（原则 5）

| # | 业务价值 | 落地节点示例 |
| --- | --- | --- |
| 1 | **需求解析与参数化** | 把自然语言需求转成可执行参数（设备/场景/时长/基线 id）：压测规划、红线参数解析 |
| 2 | **工具链编排与修正** | Agent 自主决定"怎么用工具完成目标"：找日志、写脚本、调设备、改参数、重试错误步骤 |
| 3 | **结果判定与归因** | LLM 参与"稳定性判定 / 失败样本归因"：崩溃样本聚类、异常根因建议 |
| 4 | **报告生成与叙事** | 阶段结果 → 结论 + 证据链 + 建议的人工可读报告 |
| 5 | **异常自愈与复盘** | 失败时尝试替代路径（换工具/换环境/降级），把经验沉淀回 `errorHistory` 与技能提示 |

> 
> 边界：Agent 自主只在"已经被白名单约束、且已过审批闸"的范围内；任何"打开新权限、越阶段动作、高空风险"都在控制平面被截断（§5.5）。

### 5.7 可观测与审计

- **事件桥**：`piExecutionNode` 把 Pi 会话事件经 `onEvent` 上抛，控制平面统一写入 `logs/pi-session.jsonl`（Agent 侧）与 `workflow.log`（控制平面侧）及指标（事件计数、节点耗时、token 消耗）。
- **JSONL 审计**：`logs/pi-session.jsonl`（Agent 侧）+ `workflow.log`（控制平面侧）双轨，含每个节点的进出、超时、重试、熔断、审批人/时间/理由（`interruptInfo`）。
- **可回放**：`checkpoints/` + 会话归档支持按任务/阶段回放，便于问题定位与责任认定。
- **指标**（Prometheus 等）：三类工作流完成率/时长/P95、节点失败率、审批平均等待时长、熔断次数。

---

## 6. 核心工作流详解

> 
> 三张图均由 §5.2 的节点注册制构成，拓扑由 `workflow-defs/*.yaml` 声明式定义、生成器产出 `workflows/*.ts`（§5.2.1）；`piExecutionNode` 统一处理所有 `execute` 型节点，判定/审批/报告为控制平面节点。

### 6.1 压测稳定性（stress_test）

```
[开始] → [环境准备] → [压测规划] → [循环压测执行] → [数据采集] → [稳定性判定]
                                                                │pass        │fail
                                                                ▼            ▼
                                                           [报告生成]    [异常诊断] → [建议] → [报告生成]
```

- **环境准备**：`piExecutionNode` + 工具白名单（设备预留/固件版本校验）→ `stageResults.env`。
- **压测规划**：Agent LLM 解析需求 → 输出压测参数（场景/时长/采样频率）→ 写入 `artifacts/plan.json`。
- **循环压测执行（可长时）**：受控节点启动压测（可后台/子进程），控制平面轮询 `device.log` + 崩溃采样；**每轮结束落检查点**（数小时任务可跨进程续跑，原则 7）。
- **数据采集**：收集日志/截图/指标到 `artifacts/`。
- **稳定性判定**：判定节点（规则指标 + LLM 归因）→ `passed/failed`。
- **异常诊断（pass=fail 分支）**：Agent 对失败样本聚类 + 根因建议，输出 `errorHistory` 补充与建议报告。
- **报告生成**：汇总数据 + 判定 + 证据链 → `report/report.md`。

### 6.2 红线用例（red_line）

```
[开始] → [用例拉取] → [环境校验] → [用例执行] → [结果比对]
                                   ↓                ↓ 有差异
                                   无差异            [人工复核]（interrupt() 挂起等人）
                                   ↓                ↓ approve / reject
                                   ↓            [报告生成]
                                   ↓←───────────────┘
                    （无差异直接进入报告生成）
```

- **用例拉取**：按红线项目/设备从用例库检索（§3.3 B1 混合检索），白名单工具写入 `artifacts/cases.json`。
- **用例执行**：`piExecutionNode` 按红线模板（`.pi/prompts/red-line-template.md`）驱动，串行/按优先级执行红线用例。
- **结果比对**：对比执行结果与基线（数值/图像/Pass 率）→ 差异清单。
- **人工复核（强制）**：**红线的核心闸**——有差异/首次红线一律 `interrupt({ reason: "红线结果与基线存在差异", evidence: … })` 挂起，**任何人都不允许自动放行**（原则 D）；审批人看到证据链后 approve/reject，`interruptInfo.resolvedBy` 记录。

### 6.3 问题回归（regression）

```
[开始] → [问题解析] → [关联用例匹配] → [环境搭建] → [复现验证] → [关联回归执行] → [结果汇总] → [报告生成]
```

- **问题解析**：LLM 解析 bug/issue → 复现步骤、影响面、优先级。
- **关联用例匹配**：用例库混合检索（关键词→向量）→ 候选用例 → LLM 二次排序 → 得到一个"最小回归集"。
- **环境搭建**：按固件/设备/配置准备隔离环境（env/ 目录）。
- **复现验证**：`piExecutionNode` 复现问题，产出"可复现标记 + 证据日志"。
- **关联回归执行**：跑最小回归集（红线相关子集若命中，仍走 §6.2 审批闸）。
- **结果汇总 / 报告**：回归通过率、失败项定位、建议下一步 → 报告 + 回填缺陷库（若已接入）。

---

## 7. 最小 MVP

### 7.1 范围

- **做**：(1) Router（规则 + LLM + 阈值 + 澄清节点）；(2) 三条工作流（压测/红线/回归），红线带 `interrupt()` 人工复核——以 `workflow-defs/*.yaml` 声明式定义、生成器产出图（§5.2.1）为落地方式；(3) `piExecutionNode` 封装 + 相机域工具最小集（解析/预留环境/执行/stub 压测与红线脚本/收集日志/写报告——真实执行先用 shell 命令 stub）；(4) SQLite + 文件双轨检查点（可断点续跑/Kill 恢复 demo）；(5) 报告生成 + 落盘浏览；(6) 审计日志；(7) **最薄本地 Web UI**：提交表单 → Router 分类/工作流标签展示 → `interrupt()` 审批按钮 → 报告页浏览，单进程内同一 HTTP 后端提供，与 CLI/API 共用一套服务。
- **不做**（V1 再补）：分布式调度、Temporal 化、审批 **UI 服务化/多用户/鉴权** 云化接入、真实产线数据源、多模型成本路由、权限体系、MCP 网关。（薄版本地 Web UI 已在"做"(7)，这里的"审批 UI 云化接入"指多用户/云端化形态。）

### 7.2 目录结构（MVP）

```
camera-test-assistant/
├─ package.json                 # deps: @langchain/langgraph, @earendil-works/pi-coding-agent
├─ src/
│  ├─ orchestration/
│  │  ├─ state.ts               # CameraTestState / StageResult 类型
│  │  ├─ nodes/
│  │  │  ├─ classifier.ts       # Router（规则→LLM→阈值→澄清节点）
│  │  │  ├─ pi-executor.ts      # piExecutionNode（§5.3 封装）
│  │  │  ├─ registry.ts         # WorkflowNode 节点注册表（§5.2）
│  │  │  └─ reporter.ts         # 报告生成节点（§5.6 价值 4）
│  │  ├─ workflows/
│  │  │  ├─ registry.ts         # 工作流注册表（§5.2；生成器同步登记，勿手改）
│  │  │  ├─ stress-test.ts      # ← 生成产物（§5.2.1，AUTO-GENERATED，勿手改）
│  │  │  ├─ red-line.ts
│  │  │  └─ regression.ts
│  │  └─ workflow-defs/
│  │     ├─ workflow.schema.ts  # 定义文件自身 schema（TypeBox，生成器校验用）
│  │     ├─ stress-test.yaml    # ← 用户编辑入口（§5.2.1，无 LangGraph 语法）
│  │     ├─ red-line.yaml
│  │     └─ regression.yaml
│  ├─ pi-integration/
│  │  ├─ session-factory.ts     # createAgentSession 工厂（ModelRuntime 单例、customTools）
│  │  └─ event-bridge.ts        # session.subscribe → 控制平面事件
│  ├─ storage/
│  │  ├─ file-store.ts          # tasks/{taskId} 事实源读写（原子写）
│  │  └─ checkpoint.ts          # SQLite checkpointer 装配
│  └─ index.ts               # 入口：本地 Web UI + HTTP/CLI 提交（MVP，单进程）
├─ scripts/
│  └─ gen-workflows.ts          # 定义文件 → 校验 → 生成 workflows/*.ts + 登记 registry（§5.2.1）
├─ .pi/
│  ├─ skills/red-line-run/SKILL.md    # 红线执行“操作手册”（真实技能目录 .pi/skills）
│  ├─ prompts/red-line-template.md    # 红线节点提示模板（真实模板目录 .pi/prompts）
│  └─ extensions/camera-tools.ts      # 相机域工具（若声明为扩展；也可直接走 customTools）
└─ tasks/                       # 每个任务一套目录（§5.4）
```

> 
> 设计里的 `.agents/skills/red-line-run/SKILL.md` 按 §2.4 对齐到真实技能目录 `.pi/skills/red-line-run/SKILL.md`；模板按真实模板目录 `.pi/prompts/` 放置，经 `DefaultResourceLoader` 自动装配。
> camera-test-assistant/ 是独立项目（非 workspace 成员）：package.json 用 file:../packages/coding-agent 链接 @earendil-works/pi-coding-agent，改 pi 后需 npm run build 刷新 dist/。

### 7.3 关键代码骨架（示意，真实 API）

```
// src/orchestration/nodes/pi-executor.ts —— 复用 §5.3 pi-executor
export async function piFetchNode(state: CameraTestState, req: PiTaskRequest) {
  const r = await piExecutionNode({ ...req, cwd: `${state.workDir}` });
  return { stageResults: { [state.currentStage]: toStageResult(r) } };
}
```

红线工作流按 §5.2.1，用户只写定义文件（生成器据此产出下方骨架，作者不碰 LangGraph）：

```
# src/orchestration/workflow-defs/red-line.yaml
name: red_line
entry: fetch_cases
nodes:
  - id: fetch_cases
    kind: pi
  - id: validate_env
    kind: pi
  - id: run_cases
    kind: pi
    timeoutMs: 1800000
    retry: { maxAttempts: 2, backoffSec: 5 }
  - id: compare
    kind: control
  - id: human_review
    kind: human                # 审批闸：生成器装配 interrupt()，永不自动放行（§5.1）
  - id: report
    kind: control
edges:
  - from: fetch_cases
    to: validate_env
  - from: validate_env
    to: run_cases
  - from: run_cases
    to: compare
  - from: compare
    branches:                  # 有 diff → 人工复核；无 diff → 直接报告
      diff: human_review
      none: report
  - from: human_review
    branches:                  # 批复结果都落到报告（区别记审计，见 §5.4）
      approved: report
      rejected: report
```

```
// src/orchestration/workflows/red-line.ts
// AUTO-GENERATED —— 由 src/orchestration/workflow-defs/red-line.yaml 生成（§5.2.1），勿手改
const builder = new StateGraph<CameraTestState>({
  channels: { currentStage: ..., stageResults: ..., errorHistory: ... },
});
builder.addNode("fetch_cases",  piAgentNode(fetchCases));
builder.addNode("validate_env", piAgentNode(validateEnv));
builder.addNode("run_cases",    piAgentNode(runCases));
builder.addNode("compare",      compareNode);            // 控制平面节点
builder.addNode("human_review", humanReviewNode);        // 内部 interrupt()
builder.addNode("report",       reporterNode);
builder.addEdge("fetch_cases", "validate_env")
       .addEdge("validate_env", "run_cases")
       .addEdge("run_cases", "compare");
builder.addConditionalEdges("compare", (s) => (s.stageResults.compare.diff ? "human_review" : "report"));
builder.addConditionalEdges("human_review", (s) => (approve(s) ? "report" : "report"));
// Checkpointer: MemorySaver（MVP）→ SQLite（V1）；文件 checkpoints/ 始终兜底
```

```
# .pi/skills/red-line-run/SKILL.md —— 红线执行“操作手册”（示例资源文件）
---
name: red-line-run
description: 按红线项目执行标定/白平衡/对焦边界/曝光边界用例并与基线比对
---
1. 读取 `artifacts/cases.json` 中待执行红线用例；
2. 对每条用例：确认环境（在 `env/` 工作目录）、执行用例脚本、留存 `artifacts/` 输出；
3. 输出结构化 JSON：{ caseId, pass, diff?, evidence } 到 `stageResults.run_cases.output`，
   供 `compare` 节点与基线比对、触发人工复核。
```

```
# .pi/prompts/red-line-template.md —— 红线节点提示模板（示例）
---
name: red-line-template
description: 红线用例执行节点使用的目标模板
---
你正在执行红线用例（设备：{device}，固件：{firmware}）。按技能 red-line-run 的操作手册执行，
<argument-hint>以 JSON 输出每条用例的 pass / diff / evidence。</argument-hint>
```

*（技能/模板为资源文件，经 `DefaultResourceLoader` 从 `.pi/skills` / `.pi/prompts` 自动装配；`piExecutionNode` 里 `session.prompt(goal, { expandPromptTemplates: true })` 即可按名展开模板。）*

### 7.4 运行与接入

- 启动控制平面 worker（可 `node src/index.ts`），监听 HTTP/CLI 提交任务 → 返回 `taskId`；
- 每个节点内部 `piExecutionNode` 复用 `ModelRuntime` 单例（首次建连慢，后续秒级）；
- Kill 进程 → 重启 worker → 任务按 `tasks/{taskId}/` 恢复续跑（演示原则 7）；
- 审批：`POST /tasks/{taskId}/review {decision, by}` → resume 被 `interrupt()` 挂起的图。

### 7.5 验收清单（改编自原报告，LangGraph 形态）

| # | 验收项 | 判定 |
| --- | --- | --- |
| 1 | 提交一条压测需求 → 正确路由到压测图并产出报告 | `task.json.workflowType === "stress_test"` 且 report 落盘 |
| 2 | 提交红线需求（置信度 ≥0.9）→ 自动建图并**停在人工复核节点** | `interruptInfo` 非空，无自动放行记录 |
| 3 | 审批人拒绝 → 完成回执并生成"未通过"报告 | 报告含 `resolvedBy` 与理由 |
| 4 | 执行中**手动 Kill 控制平面进程** → 重启 → 任务自动恢复续跑 | 无重复压测/回归（幂等，`stageResults` 不重跑已完成阶段） |
| 5 | 某节点人为抛错 → 有限重试后进入异常诊断分支，最终有结论 | `errorHistory` 记录 `retryCount`，报告含诊断结论 |
| 6 | 触发全局熔断（连续失败）→ 工作流标记失败并出部分报告 | 熔断计数 + 部分报告 |
| 7 | 全程审计日志可查（进出、超时、重试、审批人） | `workflow.log` + `pi-session.jsonl` 完整 |
| 8 | 越权工具调用被阻断（未入白名单的工具不在会话中） | `session.messages` 中无越权工具 |

---

## 8. 风险与演进

### 8.1 技术风险与缓解（合并用户 4 条 + 原报告 6 条）

| 风险 | 缓解 |
| --- | --- |
| **LangGraph (TS) SDK 版本变更 / checkpoint 实现不成熟** | `piExecutionNode` 防腐层隔离 Pi SDK；检查点以文件为准、SQLite 仅加速（§5.4）；锁定 LangGraph 版本 + 单元测试兜底 |
| **长时压测（数小时~数天）行为漂移 / 进程重启打断** | 受控 run 节点每轮落检查点；任务目录即恢复源；V2 引入独立 worker/Temporal 托管长 wait（§8.2） |
| **人工审批长时间无人处理** | `interrupt()` 挂起不占执行流；审批待办 + 超时提醒；红线未审批绝不自动放行 |
| **分类置信度不足 → 错路由 / 误执行（尤其红线、线上压测）** | 阈值 0.9/0.6 + 澄清节点；红线强制审批闸；**参数回显确认**（执行前展示解析出的参数） |
| **agent 在受控阶段越权** | 每节点 `customTools` 白名单（SDK 层天然隔离）+ 审批闸前置 + 可选扩展 `tool_call` 兜底 |
| **undo-able 操作被重放（重复压测/回归）** | 文件 `state.json` + `checkpoints/` 幂等：已完成阶段不重跑；运行类操作记录 work_id |
| **会话上下文膨胀（长流程多阶段）** | 节点粒度小 + `session.compact()` 阶段压缩 + 阶段级结构化 summary 落 `stageResults` |
| **双轨不一致（checkpoint vs 文件）** | 文件为唯一事实源；冲突以文件为准（§5.4 恢复策略 3） |
| **外部调研链接未现场核实** | 见 §附录 B 声明；引用前二次核验 |

### 8.2 演进路线

- **MVP（本报告 §7）**：单进程控制平面 + LangGraph 图 + `piExecutionNode`（真实 SDK）+ 3 条工作流 + 文件/SQLite 双轨检查点 + `interrupt()` 审批 + **最薄本地 Web UI**（提交/分类展示/审批/报告浏览，单进程服务）。**交付即完成全部设计原则验证**。
- **V1**：抽出独立 worker + 事件/任务 API 服务化 + Web UI 服务化/多用户/鉴权仪表盘 + 真实设备/产线数据源 + 多模型成本路由（解析大模型/执行快模型）+ 观测看板。
- **V2**：Temporal 化长流程编排（pi 仍只当"Activity 内的 agent 引擎"）、MCP 工具网关、全局任务调度/并发策略、失败根因知识库自学习、鉴权与权限体系完善。

---

## 9. 总结

本方案把相机领域智能测试助手做成**"LangGraph 独立控制平面 + Pi 执行节点"**的双平面架构：

- **控制平面**负责"做什么、按什么顺序、出问题怎么办"：需求分类路由、有状态图编排、检查点恢复、人工审批、节点超时重试、全局熔断、全链路审计；
- **执行平面（Pi）**只负责"把单个测试子目标做好"：`createAgentSession` + agent loop + 白名单工具 + 技能与模板装配，事件流回控制平面。
对原始五条原则的兑现一句话收束：**零修改复用 Pi（原则 1）、节点/工作流注册制解耦扩展（原则 2、4）、`CameraTestState` + 文件即事实 + 双轨 Checkpointer 承载状态与依赖（原则 3）、让 agent loop 在需求解析/执行/判定/归因/报告五个环节真正产生业务价值（原则 5）**。
改版相对旧稿的核心变化只有一处：**编排后端由"宿主自研 DSL 状态机"升级为 LangGraph**——形态（对话进流程、阶段内自主、审批即暂停）不变，能力（断层续跑、人工审批、熔断、审计）升维；Pi 侧从"扩展 + RPC 宿主壳"收敛为"SDK 执行节点封装"，对 Pi 的修改量维持 **0**。

---

## 附录 A. 引用清单（pi 相关源码/文档，已核验存在）

- SDK 说明：[docs/sdk.md](pi-main/packages/coding-agent/docs/sdk.md) — QuickStart（`createAgentSession` + `SessionManager.inMemory()` + `session.subscribe` + `session.prompt`）、`AgentSession` 公开面、全导出清单（`DefaultResourceLoader`/`createEventBus`/`defineTool`/`getAgentDir`/`createCodingTools`/`createReadOnlyTools`/`createBashTool`/`createEditTool`/`createWriteTool`、类型 `ToolDefinition`/`Skill`/`PromptTemplate`/`Tool`）、examples/sdk/。
- SDK 实现：[sdk.ts](pi-main/packages/coding-agent/src/core/sdk.ts) — `CreateAgentSessionOptions`（cwd/agentDir/modelRuntime/model/thinkingLevel/tools(allowlist)/excludeTools/noTools/customTools/resourceLoader/sessionManager…）、`createAgentSession` 返回 `{ session, extensionsResult, modelFallbackMessage }`。
- 会话运行时：[agent-session.ts](pi-main/packages/coding-agent/src/core/agent-session.ts) — `PromptOptions`（expandPromptTemplates 默认 true；images/streamingBehavior/source）、prompt 管道、`before_agent_start`/`agent_settled`、`sendMessage deliverAs`（steer/followUp/nextTurn/triggerTurn）、订阅/归档。
- 资源加载：[resource-loader.ts](pi-main/packages/coding-agent/src/core/resource-loader.ts) — `DefaultResourceLoader` 发现扩展/技能/prompt 模板/主题/上下文文件；[skills.ts](pi-main/packages/coding-agent/src/core/skills.ts)（项目 `.pi/skills` + 用户 `agentDir/skills`）；[prompt-templates.ts](pi-main/packages/coding-agent/src/core/prompt-templates.ts)（`.md`+frontmatter、`agentDir/prompts` + `cwd/.pi/prompts`、非递归扫描、按名展开）。
- 配置与路径：[config.ts](pi-main/packages/coding-agent/src/config.ts)（`piConfig.configDir = ".pi"`）；会话管理：[session-manager.ts](pi-main/packages/coding-agent/src/core/session-manager.ts)（append-only JSONL 树、`agentDir/sessions`）；迁移：[migrations.ts](pi-main/packages/coding-agent/src/migrations.ts)；斜杠命令：[slash-commands.ts](pi-main/packages/coding-agent/src/core/slash-commands.ts)（/export /import）；CLI 参数：[args.ts](pi-main/packages/coding-agent/src/cli/args.ts)。
- 扩展系统：[types.ts](pi-main/packages/coding-agent/src/core/extensions/types.ts)（ExtensionAPI 事件面约 30 类、ToolCall/MessageEnd/BeforeAgentStart/SessionBefore 结果、输入 transform/handled、ExtensionCommandContext）、[runner.ts](pi-main/packages/coding-agent/src/core/extensions/runner.ts)、[loader.ts](pi-main/packages/coding-agent/src/core/extensions/loader.ts)；实例：[tps.ts](pi-main/.pi/extensions/tps.ts)、[redraws.ts](pi-main/.pi/extensions/redraws.ts)。
- agent 核心（底层，间接复用）：[agent-loop.ts](pi-main/packages/agent/src/agent-loop.ts)（`agentLoop`/`runLoop` 两层循环、turn 事件、steering、`prepareNextTurn`、串并行工具执行、截断保护）、[agent.ts](pi-main/packages/agent/src/agent.ts)（`Agent`/`initialState`/`streamFn`/steer-followUp 队列）；harness 文档 [agent-harness.md](pi-main/packages/agent/docs/agent-harness.md)、[hooks.md](pi-main/packages/agent/docs/hooks.md)、[durable-harness.md](pi-main/packages/agent/docs/durable-harness.md)（半持久化恢复语义：只从 durable 边界重放、未完成工具默认不重试）。
- 模型自定义：[models.md](pi-main/packages/coding-agent/docs/models.md)（providers/models.json、OpenAI-compatible/completions API、本地 Ollama/LM Studio/vLLM 接入）；产品与包说明：`AGENTS.md`、`packages/agent/README.md`、根 `package.json`（workspaces、lockstep 版本、node>=22.19.0、MIT）。
- 目录说明：以上相对路径以 session 工作区根为基准展开（工作区内嵌商品树，其 git 仓库根为 `pi-main/`，示例形如 `pi-main/packages/...`）；本设计文档与 `agent_docs/` 均位于嵌套 git 仓库根之内。

---

## 附录 B. 外部引用与免责声明

- 报告中的行业引用（§3：Jefferies/券商知识服务、Uber AutoCover/Testin/微软测试智能、通用 RAG、Anthropic long-task harness 等）基于训练知识与既有报告整理，**沙箱无外网，未能在运行时逐条核验所列 URL**；
- 正式采用前请在企业网络环境二次核实来源并留存引用版本；
- 文件与源码路径引用（附录 A）均为本仓库内已核验存在的文件/行（如 `docs/sdk.md` 的开箱即用示例、`src/core/sdk.ts` 的 `CreateAgentSessionOptions`、`prompt-templates.ts` 的加载目录等）。