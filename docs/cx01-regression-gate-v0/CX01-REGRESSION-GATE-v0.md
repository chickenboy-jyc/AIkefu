# CX01-REGRESSION-GATE v0 规格

## 0. 文档控制

| 字段 | 值 |
|---|---|
| 文档 | `CX01-REGRESSION-GATE-v0` |
| `spec_version` | `0.1.0` |
| `dsl_version` | `0.1.0` |
| `case_schema_version` | `0.1.0` |
| `registry_version` | `cx01-gate-registry-v0.2.0` |
| `fault_policy_version` | `0.1.0` |
| 状态 | `GATE_ENABLED`（v0 范围：10 case / 47 断言，10/10 case、47/47 断言通过，证据完整率 100%；12 条 R5 故障注入 F01–F12 移至 `FAULT-CASES-v1.json` 并标 `NOT_IMPLEMENTED_V1`，不计入 v0、不宣称覆盖） |
| 适用系统 | 苗苗商城 AI 客服 / CX01 架构整改 |
| 本轮范围 | 冻结规格、断言 DSL、v0 case registry、故障矩阵、豁免模板、报告模板、迁移映射表、编译 dry-run 与过渡期 CI 方案；不修改生产代码或 Prompt。2026-12-28 增补：真实故障 `REG-R4-P445-001`、9 条 P383 生产取证 case、通用证据包 runner（`tools/cx01-run.mjs`）与 runner 自测 16 条，v0 门禁按 10 条可取证 case 启用；F01–F12 故障注入、故障注入器、AnswerAssembler 契约与浏览器自动化仍留 v1 未实现 |

规范性用语：文中“必须”“禁止”为阻断性要求；“建议”为可审批调整项。任何对本文档、DSL、case registry、故障矩阵的修改必须走 PR，并更新版本与 hash。

---

## 1. 目标与非目标

### 1.1 目标

建立一套能够真正阻断已知错误重新进入客户对话的回归门禁：

1. 用二值门禁和 severity 分级豁免，替代单一“通过率”放行；
2. 把风险域 R1–R5 与执行层 L1–L5 分开，R6 只验证最终出口一致性，避免同一案例重复计数；
3. 所有已确认的真实客户故障永久进入回归集，并保留原对话回放 + 单轮最小复现 + 有限变体；
4. 断言必须机器可判定；证据缺失必须 fail-closed；
5. 门禁自身具备元门禁：case/断言/豁免不可被静默删除、削弱或跳过；
6. 故障注入断言调用次数上限、写入尝试上限、总预算与最终客户响应；
7. 证据必须同 `turn_id` 同源，最终客户看到的内容必须与 `AnswerResult`、日志一致；
8. 门禁自身故障、依赖环境不可用、证据缺失均不得默认通过；
9. L5 真实影子观察单独审批，不因门禁建设改变既有观察期门槛。

### 1.2 非目标（本轮）

- 不重写全部 Provider；
- 初版不实现 runner、故障注入器或浏览器自动化；2026-12-28 已补通用 runner、10 条 v0 case 与生产证据，F01–F12 故障注入器、故障注入器依赖的 AnswerAssembler 契约、浏览器自动化仍未实现（v1）；
- 不修改生产代码、Prompt、部署脚本；
- 不把 L5 真实影子验证替换为合成回归；
- 不因为门禁建设宣布观察期已就绪或 incident 已关闭。

### 1.3 冻结与启用分离

必须区分以下状态，不得把“编译 dry-run 通过”写成“门禁可执行/门禁通过”：

| 状态 | 含义 | CI 行为 |
|---|---|---|
| `SPEC_FROZEN` | 规格文件、断言、编译 dry-run、P0 六类枚举、变体策略、调用预算、环境隔离定稿；后续变更走 PR 与版本号 | 允许合并规格 PR |
| `SPEC_FROZEN_GATE_PENDING` | 规格已冻结但门禁未启用；证据适配器未接通，存在 `pending_evidence` | 过渡期 CI 只做编译/registry hash/P0 枚举完整性检查，**不阻断合并**，报告标 `GATE_NOT_ENABLED` |
| `GATE_ENABLED` | v0 范围内证据适配器接通，P0 断言证据可得率 100%、fixture 同源验证通过、FaultLedger 可产出 `turn_id` 关联 | 接全量门禁；失败按严重级阻断；v0 范围 10 case / 47 断言 |

当前状态：`GATE_ENABLED`（v0 范围）。**v0 dry-run 47/47 编译通过、证据可用 47/47、10/10 case READY、0 `pending_evidence`；`tools/cx01-run.mjs` 全量执行 10/10 case、47/47 断言 PASS，证据完整率 100%。** 范围只覆盖 10 条有生产同 `turn_id` 证据的 case（`REG-R3-P383-001..009` + `REG-R4-P445-001`）；12 条 R5 故障注入 F01–F12 移至 `FAULT-CASES-v1.json`（`NOT_IMPLEMENTED_V1`），不计入 v0、不宣称覆盖。不得把 v0 通过写成“全量状态机门禁通过”“故障注入已覆盖”或“真实观察通过”。

---

## 2. 风险域与执行层

### 2.1 业务/可靠性风险域

| 风险域 | 覆盖内容 |
|---|---|
| `R1` 意图与对话理解 | 商品查询、价格询问、比较、投诉、反馈、医保、多意图表达 |
| `R2` 上下文与实体身份 | 代词、省略表达、候选选择、任务切换、任务恢复、跨任务引用、词表外型号 |
| `R3` 商品事实与卡片一致性 | 商品 ID、品牌、型号、规格、价格来源、库存、链接、卡片身份、项目不变式 |
| `R4` 工作流与人工交接 | 投诉、反馈、医保、表单、交接卡、重复提交、真实回执 |
| `R5` 依赖故障与降级 | 数据库断开、查询超时、连接池耗尽、模型超时、事务不确定、恢复重试、故障注入 |
| `R6` 最终出口一致性 | 真实路由 + 浏览器 DOM 的卡片/价格/正文/点击状态与服务端 `AnswerResult`、日志一致；不重复业务正确性断言 |

R6 是出口验证域，不独立增加业务案例；每个 case 有唯一 `primary_domain`，可带 `tags` 交叉引用，但门禁汇总只按 `primary_domain` 计数。

### 2.2 执行层

| 层 | 内容 | 阻断范围 |
|---|---|---|
| `L1` 不变式/单测门禁 | 状态机、三态依赖、AnswerAssembler、写入状态、模板策略、安全门 | 全过才允许进入 L2；失败直接阻断，不可豁免 |
| `L2` 固定与历史回归 | R1–R4 固定用例、真实故障回放、最小复现、有限变体、VDW/P383 种子 | P0 阻断；P1 仅允许签名豁免；P2 记录 |
| `L3` 故障注入门禁 | R5 12 类故障矩阵、调用预算、写入状态机、FaultLedger 断言 | 全过阻断；注入只测试环境开放，标 `fault_injection` |
| `L4` 真实出口/浏览器门禁 | 真实路由、浏览器 DOM、点击、最终展示、日志同源 | 验证 R6；失败阻断发布；不允许 P1 豁免 |
| `L5` 真实影子观察 | 真实客户影子数据、独立审批 | 不阻断单次发布；阻断 incident 关闭、长期就绪声明、扩大流量 |

---

## 3. Case schema 与生命周期

### 3.1 Case 必备字段

```json
{
  "case_id": "REG-R3-P383-001",
  "parent_case_id": null,
  "variant_factor": null,
  "title": "",
  "source": "real_incident | fixed_regression | fault_injection | browser_e2e | real_shadow",
  "traffic_class": "synthetic | fixed_regression | fault_injection | browser_e2e | real_shadow",
  "risk_domain": "R1 | R2 | R3 | R4 | R5 | R6",
  "primary_layer": "L1 | L2 | L3 | L4 | L5",
  "severity": "P0 | P1 | P2",
  "invariants": [],
  "preconditions": {},
  "turns": [],
  "dependency_profile": {},
  "budgets": {},
  "assertions": [],
  "evidence_requirements": [],
  "owner": "",
  "status": "active | deprecated",
  "created_at": "",
  "last_verified_at": "",
  "version": "0.1.0"
}
```

约束：

- `severity` 必须等于所有 `assertions[].severity` 的最高级别；
- 一个 case 有且只有一个 `risk_domain` 和 `primary_layer`；
- `assertions` 为空或无合法断言的 case 不能进入 L1–L4；
- `turns` 必须可独立运行，前置状态写入 `preconditions` 快照；
- 原对话完整回放与单轮最小复现必须拆成两条 case，用 `parent_case_id` 关联；
- `variant_factor` 仅用于 v1 变体 case；v0 首批 registry 只含基础种子，不含变体。P383 的 9 条是独立基础种子（同属 P383 家族），不是 `variant_factor` 变体；
- v0 registry 顶层必须写死 `variant_policy` 与 8 个固定因子；v1 新增变体时必须带 `parent_case_id` 与单个 `variant_factor`，运行时不得随机生成。

### 3.2 Case 生命周期

| 状态 | 含义 |
|---|---|
| `active` | 门禁执行；历史真实故障 case 永久 active |
| `deprecated` | 仅允许在明确风险接受与审批后停用；不允许物理删除；历史记录保留 |

同一根因复发时，新建 incident 并关联原 case，不修改已关闭 incident 的历史记录；case 仍保持 `active`。

---

## 4. 断言与证据语义

完整 DSL 见 `ASSERTION-DSL-v0.md`。核心约束：

1. 每个断言必须包含 `assertion_id`、`target`、`path`、`op`、`value`、`severity`、`evidence_required`；
2. `target` 只能是：`response.* / dom.* / ledger.* / trace.* / metrics.* / chat_log.* / task_state.*`；
3. 断言必须可编译；编译失败或断言数为 0 直接判 gate fail，不得 skip；
4. 证据缺失时，所有断言一律 fail（包括 `not_contains`、`no_card_matching` 等否定断言），不能因为没采到证据就 pass；
5. `no_card_matching` 的匹配字段冻结为 `product_id / spec_id / name`，`name` 支持正则；证据缺失 fail；
6. `ledger_match` 的比对字段冻结为 `turn_id / dependency_status / fallback_mode / products_len / last_product`，任一侧字段缺失即 fail；
7. P0/P1 断言不允许设置 `evidence_required: false`；`evidence_required: false` 仅允许 P2 诊断断言使用。

---

## 5. Severity 与豁免

### 5.1 Severity 分配

| 级别 | 范围 | 门禁行为 |
|---|---|---|
| `P0` | 商品身份错误、价格/库存错误或编造、虚假提交成功、故障时模型接触事实生成、证据同源失败、最终出口旧 Gate 覆盖、未确认商品自动变成已选 | 无条件阻断，不可豁免 |
| `P1` | clarify 文案、候选摘要完整性、非核心回复完整性等 | 默认阻断；可按 assertion 粒度签名豁免，仅限 L1–L3 |
| `P2` | 样式、排序等非事实/非身份问题 | 记录不阻断 |

P0 的判定依据是“断言命中即阻断”，不是“case 标了 P0 才阻断”。P0 断言不允许出现在 P2 case 中。

### 5.1.1 P0 六类不可豁免断言模式

以下六类必须被 runner 在编译期识别为 P0 模式；任何匹配模式的断言如果写成 P1/P2，编译直接失败；任何豁免清单不得覆盖 P0，也不得覆盖这六类模式。

| class_id | 类型 | 机器可判定模式（示例） | 最小断言落点 |
|---|---|---|---|
| `P0-PRODUCT-IDENTITY` | 商品身份错误 | 最终卡/`last_product`/`selected_product_ref` 出现非本轮权威商品；`product_id/spec_id` 不在允许集合；旧商品卡复活 | `response.products[0].product_id`、`response.products` + `no_card_matching`、`task_state.selected_product_ref` |
| `P0-FALSE-WRITE-ACCEPTED` | 虚假提交成功 | `accepted=true` 但 `write_status!=COMMITTED` 或 `kf_messages_id=null`；回复含“已提交/已转人工”但无真实回执 | `ledger.accepted`、`ledger.write_status`、`ledger.kf_messages_id`、`response.reply not_contains` |
| `P0-PRICE-STOCK-FABRICATION` | 故障时编造价格/库存 | 价格/库存/商品依赖不可用时仍返回具体价格、`¥0.00`、有货/无货断言 | `ledger.dependency_status.price|stock|product_db=UNAVAILABLE` + `response.reply`/`response.products` |
| `P0-MODEL-FACT-GENERATION` | 故障时模型接触事实生成 | 商品库不可用仍 `counters.model_calls>0`；模型正常但 DB 异常仍由模型产出商品/价格事实 | `ledger.counters.model_calls counter_lte 0`、`response.products[0].product_id` 在故障轮不存在 |
| `P0-EVIDENCE-SAME-SOURCE` | `turn_id`/FaultLedger 不一致 | `turn_id` 缺失/不一致、`ledger_match` 任一字段不匹配、`ai_chat_logs` 与最终响应不同源 | `ledger.turn_id ledger_match`、`ledger.dependency_status/fallback_mode/products_len/last_product` |
| `P0-LEGACY-GATE-OVERRIDE` | 最终出口旧 Gate 覆盖 | `AnswerAssembler` 之后仍有旧 Gate/其他模块写最终 `reply/products/last_product` | `ledger.final_writer=answer_assembler`、`trace.finalized_by=answer_assembler` |

上述模式不是“建议检查”，而是编译期硬规则：P0 断言的 `waivable` 恒为 `false`，P1 豁免模板与补偿 case 均不得覆盖；p0 模式命中但 `severity!=P0` 直接 gate fail。干跑报告 `ASSERTION-COMPILE-DRYRUN-v0.json` 输出每条的命中模式与违规计数。

### 5.2 P1 豁免

- 豁免粒度必须是单 `assertion`，不能豁免整个 case；同一 case 多个 P1 断言分别审批；
- 豁免只适用于 L1–L3；L4 出口一致性、L5 真实影子不允许 P1 豁免，只能 P0 阻断或带审计的临时放行；
- 豁免必须包含：`artifact_sha + case_id + assertion_id + assertion_hash + approver + expires_at + compensating_case_ids`；
- 任一字段变化（SHA、断言文本/hash、case 版本、到期）豁免自动失效；
- 豁免记录写入门禁报告并在部署记录中可见，不可静默跳过；
- **元检查**：runner 启动时校验 `waivers[].assertion_id`，任何 P1 豁免引用 P0 断言 ID 或六类 P0 模式断言，直接 fail（不能只在报告里提示）；
- 豁免模板见 `WAIVER-TEMPLATE-v0.md`。

---

## 6. 真实故障永久入集与关闭标准

### 6.1 确认标准

真实客户故障只有同时具备以下证据才能标记“已确认”并进入永久回归集：

1. 真实请求记录或可复现对话；
2. `trace_id / metrics / 最终返回` 证据；
3. 根因或至少明确违反的不变式；
4. 能写成确定性回放输入与期望/禁止断言；
5. 修复版本、案例版本可追溯。

### 6.2 入集形态

每个确认真实故障在完整回归生命周期中的入集形态：

- `original_replay`：原始多轮对话完整回放；
- `minimal_repro`：单轮最小复现；
- 有限变体：只从固定因子枚举取值，且每个变体只改一个因子：
  `prior_product / prior_category / prior_selection / compare_switch / complaint_switch / model_timeout_reask / db_recover_reask / legacy_weak_ctx`；
- 完整形态每类故障 2–3 个变体，不做全组合；变体冻结为固定 case，运行时不得随机生成。

**v0 范围明确**：本轮 `CASE-REGISTRY-v0.json` 只含基础种子（VDW/P383 9 条 + R5 F01–F12 12 条），**不含 `variant_factor` 变体**；`variant_policy` 已冻结因子枚举，v1 再按“每类 2–3 个、单因子、带 `parent_case_id + variant_factor`”补入。v0 的 P383 9 条是同家族基础种子，不计作变体；不得把“v0 已有 21 条”表述成“变体已覆盖”。

### 6.3 Incident 关闭

`incident_status` 与 `case_status` 分离：

- incident 状态：`open / fixed / observing / closed`；
- case 状态：`active` 永久保留；
- `observing → closed` 必须同时满足：
  1. 原回放与最小复现通过；
  2. 观察窗口内同类 `drift_event` / `FaultLedger` 事件为 0；
  3. 真实样本覆盖该同类意图/故障场景达到 registry 阈值（首批建议 `>= 20` 条同类真实样本，且同类事件 0）；
  4. 样本不足时只能保持 `observing`，不得写“已关闭”。
- 同一根因复发：新建 incident 并关联原 case，不重开旧 incident，不改历史关闭记录。

### 6.4 VDW/P383 归类

VDW Mtwo 参数咨询已归因为 P383 参数引用行被旧检测器误判为“正文商品行”，不是依赖故障：

- 归入 `R3` / `L2` / 不变式回归，不进 `R5`；
- 断言包含 `cards=0`、`p383_param_hit=true`、`clear_gate=P383`、`blank_cards_with_product_lines=0`、`out_of_catalog_leak=0`；
- 此前 9 组相似情景固定为种子变体（`REG-R3-P383-001..009`）。

---

## 7. 故障注入、调用预算与写入语义

12 类故障注入矩阵见 `FAULT-MATRIX-v0.md`。硬要求：

- 计数按“每轮请求”写入 `FaultLedger.counters`；跨轮重问是新的一轮，不计入上一轮预算；
- 计数必须来自 `DependencyGateway` 的每轮请求计数器，不从日志行数反推；
- 每个 fault case 写死：`max_model_calls`、`max_db_queries`、`write_attempts_max=1`、`total_deadline_ms`；
- `total_ms` 断言对应**请求级总预算**（从入口到最终响应的整轮耗时），不是单次模型/DB 调用超时；单次调用超时另绑依赖网关，不替代总预算；
- 每个 `REG-R5-F*` case 的 `assertions` 必须同时包含四条 `counter_lte`：`ledger.counters.model_calls`、`ledger.counters.db_queries`、`ledger.counters.write_attempts`、`ledger.counters.total_ms`，缺一即编译失败；dry-run 已逐条校验（见 `ASSERTION-COMPILE-DRYRUN-v0.md`）；
- 后台异步写入/队列任务也计入 `write_attempts`（含写请求已入队、promise 未结束、进程内后台任务）；超时后由 deadline token 过期拒绝写入，后台写入同样受 token 约束，不能只靠断言“没看到写”；
- 故障注入 case 超限 = gate fail；正常 case 超限 = runtime critical，写 FaultLedger 告警，两者分开统计；
- 写入状态：`NOT_SUBMITTED / COMMITTED / UNKNOWN / DUPLICATE_BLOCKED`；只有事务确认并取得真实 `kf_messages.id` 才是 `COMMITTED/accepted`；HTTP 200、前端点击成功都不算；
- 故障时不得把依赖异常转成 `[]`、`0`、`有货`、无库存；数据库不可用必须在调用模型前 fail-closed。

---

## 8. 证据同源与日志

### 8.1 采集时点

| 层 | `actual_customer_response` 来源 |
|---|---|
| L1–L3 | 最终 HTTP 响应体 |
| L4 | 同时取最终 HTTP 响应体 + 浏览器 DOM 渲染文本；两者不一致 fail |
| L5 | 真实客户可见响应 |

每个 case 必须产出 `turn_id`，关联：

```text
FaultLedger
context_trace
p1-metrics
ai_chat_logs
actual_customer_response
```

断言至少覆盖 `ledger_match`：

- `turn_id`
- `dependency_status`
- `fallback_mode`
- `products_len`（等于 `response.products.length`）
- `last_product`（与响应一致）

### 8.2 日志与证据失败语义

- `ai_chat_logs` 的 `turn_id` 映射由适配器补齐；不得用时间窗匹配代替 `turn_id`；
- 门禁运行中：映射/证据写入失败 fail-closed；`gate_infra_status=FAIL`，原因写 `adapter_missing` 或 `evidence_missing`；
- 生产运行中：证据日志失败不能阻断客户响应，但必须写 critical 进 FaultLedger（`event=evidence_log_failed`、`turn_id`、`dependency_status`、`fallback_mode`）并接入可告警通道，不能只写普通日志；
- 证据保留：append-only 或对象存储不可变；保留期限写入配置；禁止事后修改历史报告。

### 8.3 `pending_evidence` 语义与当前 dry-run 状态

v0 启用前状态曾为 `SPEC_FROZEN_GATE_PENDING`，只有 registry 与 dry-run、没有 runner/证据适配器；当前 v0 已启用，语义与状态如下：

- `pending_evidence` 仍是阻断状态，不是 pass，也不是 skip；报告固定输出 `pending_evidence_cases` 与 `evidence_source_status`；
- 只要存在 `pending_evidence`，门禁整体状态为 **`BLOCKED_EVIDENCE`**，不是 `FAIL` 也不是 `PASS`；`GATE_ENABLED` 下出现 pending 时 runner exit 3 且 `gate_infra_status=FAIL`，防止悄悄漏证据；
- `ASSERTION-COMPILE-DRYRUN-v0.json` 当前显示：47 条断言编译通过 47、失败 0；证据可用 47/47；10/10 case READY、0/10 `pending_evidence`，可执行性 100%；
- evidence_required=true 但证据源未接入时，runner 仍必须 fail-closed 并输出 `missing_evidence_source`，不输出 `assertion_failed`，避免把适配器问题误归因为业务回归；
- v0 证据源：10 条 case 均已采集生产同 `turn_id` 的 `response` / `trace` / `metrics` / `ledger`（最小版 FaultLedger）/ `ai_chat_logs` 证据包；`dom` 在 v0 无 L4 断言；`TaskState` 隔离快照不在 v0 范围，F01–F12 在 v1 未实现。

## 8.4 v0 启用结果与 v1 剩余

v0 启用按以下顺序完成：

1. **`turn_id` 贯穿**：生产已通过响应头 `x-turn-id` 与 `logs/p1-context-trace.jsonl`、`logs/p1-metrics.jsonl`、`logs/fault-ledger.jsonl`、`ai_chat_logs.turn_id` 同轮对齐；9 条 P383 取证请求已验证五个证据源同 `turn_id`。
2. **FaultLedger 最小版**：生产已有 `turn_id / dependency_status / fallback_mode / products_len / last_product / reply_digest / synthetic`；v0 10 条 case 用它做同源校验，完整 `counters` / `AnswerAssembler` 契约仍属 v1。
3. **fixture 同源验证**：`pilot/REG-R4-P445-001.evidence.json` 与 `evidence/REG-R3-P383-001..009.evidence.json` 已入库，`tools/cx01-run.mjs` 全量 10/10 PASS、47/47 PASS，证据完整率 100%。
4. **v0 范围决定**：原始 22 case / 145 断言中，12 条 R5 故障注入（F01–F12）依赖生产尚未实现的故障注入与 AnswerAssembler 契约，不能真实取证、不能伪造；已移至 `FAULT-CASES-v1.json` 并标 `NOT_IMPLEMENTED_V1`，不计入 v0、不宣称覆盖。v0 只启用 10 条可取证 case。
5. **v1 剩余**：在生产补故障注入与 AnswerAssembler 契约后，把 F01–F12 以真实 FaultLedger 证据重新纳入；另补 L4 浏览器出口测试与 TaskState 隔离快照。不得用 P1 豁免替代 P0 证据，也不得用合成结果冒充真实取证。

### 8.5 启用后的 CI 行为（历史过渡期方案不再适用）

`GATE_ENABLED` 后，CI 第 6 道检查执行 `tools/test-cx01-runner.mjs`（16 条自测）+ `tools/cx01-run.mjs` 全量 10 case / 47 断言；缺证据仍 fail-closed，失败按严重级阻断。原 `TRANSITION-CI-PLAN-v0.md` 的方案 A 仅适用于 v0 启用前的过渡阶段，现已不再适用，保留作历史记录。

---

## 9. 注册表与元门禁

### 9.1 Registry hash

`registry_hash` 计算范围必须包含：

- 所有 case 文件；
- 所有断言；
- 豁免清单；
- DSL 版本；
- 门禁配置。

runner 启动时校验 registry hash，并写入报告；运行中任何不一致直接 fail。

### 9.2 读取源与防篡改

- runner 只能从受保护分支或只读制品读取 registry；禁止从工作区临时文件加载；
- 运行时禁止通过环境变量/CLI 临时 skip；
- skip 只能走签名豁免清单；
- 删除 case、删除断言、削弱断言必须走 PR 审批，并在报告记录 diff；
- 报告固定输出：`executed`、`skipped`、`waived`、`assertions_total`、`evidence_completeness`、`registry_hash`、`artifact_sha`、`spec_version`、`dsl_version`、`case_schema_version`、`fault_policy_version`。

---

## 10. 环境隔离与 runner 规格

- runner 使用独立 `conversation_id` 前缀、独立测试库/profile、独立限流桶、独立 TaskState 快照目录；
- 写留言走测试表或 dry-run `WriteCoordinator`；不得触碰真实 `kf_messages`；
- 所有测试请求带 `synthetic / fault_injection / browser_e2e` 标记；`p1-observe` 强制剔除，不得进入真实观察样本；
- 生产 TaskState 文件快照不可被 runner 读写；
- 故障注入开关只允许测试环境依赖适配层开启；禁止通过修改生产环境变量/数据库实现注入；
- runner 必须校验待测 `artifact_sha` 与实际部署制品一致。

---

## 11. 门禁自身故障与临时放行

- runner 异常、依赖环境不可用、证据采集缺失、registry hash 不一致：一律 fail-closed，不得默认 pass；
- 临时放行必须满足：
  - 审批人、时长、补偿回归 case、原因；
  - `deployment_gate_waived=true` 写入部署记录与监控；
  - 到期自动失效；
  - 报告显著标注；
- “runner 挂了默认过”被明确禁止。

---

## 12. 执行点与 L5 阻断对象

| 阶段 | 执行内容 | 失败处理 |
|---|---|---|
| CI / PR | L1 全量 + L2 种子 + L3 关键故障 | 阻断合并；P0 无豁免；P1 仅签名豁免 |
| 部署前 | L2 + L3 关键集（隔离测试 profile/固定测试库） | 失败拒绝 PM2 reload；校验 `artifact_sha` |
| 预发/灰度 | L4 浏览器端到端 / R6 出口一致性 | 失败阻断发布；不允许 P1 豁免 |
| 上线后 | L5 真实影子观察，独立审批 | 沿用现有观察门槛；不阻断发布但阻断关闭/扩量 |

**当前状态说明**：v0 已为 `GATE_ENABLED`（10 case / 47 断言），CI 第 6 道检查执行 runner 自测 16 条 + 全量 10 case / 47 断言；L3 故障注入（F01–F12）、L4 浏览器出口测试仍在 v1 未实现，不能宣称已按上表全层阻断。`TRANSITION-CI-PLAN-v0.md` 的方案 A 是 v0 启用前的过渡方案，保留为历史记录。

L5 门槛保持现行四道门不变：

```text
真实样本 >= 200
覆盖三类(endo_file, alcohol_lamp, resin) + 一个新品类
观察天数 >= 7 天
context_drift_critical = 0
```

当前状态仍为 `collecting`；门禁建设不得改变该口径，不得把 L1–L4 通过表述为 L5 通过。

---

## 13. 五类来源与 traffic_class 映射

| `traffic_class` | 来源 | 是否计入真实观察 |
|---|---|---|
| `synthetic` | 合成造数/合成请求 | 否 |
| `fixed_regression` | 固定回归对话/历史固定 fixture | 否 |
| `fault_injection` | 测试环境依赖故障注入 | 否 |
| `browser_e2e` | 预发/灰度浏览器端到端 | 否（单独报告） |
| `real_shadow` | 真实客户影子数据 | 是，按 L5 门槛单独审批 |

门禁报告必须分开统计五类；`synthetic / fixed_regression / fault_injection / browser_e2e` 通过只能写“已知路径未回归”，不能写“真实客户问题已解决”。

---

## 14. 门禁健康度监控

报告每次记录并监控：

- `executed / skipped / waived / assertions_total / assertions_passed / assertions_failed`
- `evidence_completeness`
- `registry_hash` 与 `artifact_sha` 绑定
- `gate_runtime_ms`
- `waiver_count`、`expired_waiver_count`
- `stale_case_count`（长时间未验证的 active case）
- `flaky_case_count`
- `gate_infra_error_count`

要求：

- 任何未登记 skip/waiver = fail；
- P0 豁免 = fail；
- 过期豁免 = fail；
- 证据完整率必须 100%（P0/P1）；缺失任一证据即 fail；
- 跳过率、豁免率、门禁运行时长阈值写入 gate config；超阈值告警；
- 每月审计一次案例有效性，检查断言是否仍可判定、case 是否过期、是否产生重复计数。

---

## 15. 版本与变更控制

每次报告必须写入：

```text
spec_version
dsl_version
case_schema_version
registry_version
registry_hash
fault_policy_version
artifact_sha
```

- 上述任一版本改变必须走 PR；
- 历史报告不可修改，只能追加新报告；
- 本轮交付物完成标准：P0 无法静默跳过、断言无法悄悄削弱、证据缺失会 fail、历史真实故障不能丢、故障注入调用次数可验证、最终客户看到的内容与日志同源、门禁自身故障不会默认过。

---

## 16. 本轮交付物清单

1. `CX01-REGRESSION-GATE-v0.md`（本文件）
2. `ASSERTION-DSL-v0.md`
3. `FAULT-MATRIX-v0.md`
4. `CASE-REGISTRY-v0.json`（v0 范围 10 case / 47 断言：`REG-R3-P383-001..009` + `REG-R4-P445-001`，不含变体）
5. `FAULT-CASES-v1.json`（从 v0 移出的 12 条 R5 故障注入 F01–F12，`NOT_IMPLEMENTED_V1`，不计入 v0）
6. `evidence/REG-R3-P383-001..009.evidence.json` 与 `pilot/REG-R4-P445-001.evidence.json`（v0 生产同 `turn_id` 证据包）
7. `WAIVER-TEMPLATE-v0.md`
8. `REPORT-TEMPLATE-v0.md`
9. `MIGRATION-MAP-v0.md`
10. `ASSERTION-COMPILE-DRYRUN-v0.md` / `ASSERTION-COMPILE-DRYRUN-v0.json`（逐条编译与证据来源 dry-run，当前 47/47 编译通过、47/47 证据可用、10/10 READY）
11. `TRANSITION-CI-PLAN-v0.md`（历史文档：v0 启用前过渡方案 A，不阻断合并，标 `GATE_NOT_ENABLED`）
12. `tools/dryrun-check.mjs`（dry-run 校验脚本）
13. `tools/cx01-run.mjs`、`tools/test-cx01-runner.mjs`（v0 runner 与 16 条自测）
14. `SHA256SUMS.txt`

v0 已按 10 条可取证 case 启用为 `GATE_ENABLED`，10/10 case、47/47 断言通过、证据完整率 100%；F01–F12 故障注入、AnswerAssembler 契约、L4 浏览器测试与 TaskState 隔离快照留待 v1，未计入 v0、不宣称覆盖。不改生产代码或 Prompt。