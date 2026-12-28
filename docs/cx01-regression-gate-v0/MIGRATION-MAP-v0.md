# CX01 现有回归迁移映射 v0

- `registry_version`: `cx01-gate-registry-v0.2.0`
- 状态：`GATE_ENABLED`（v0 范围 10 case / 47 断言已启用；F01–F12 故障注入移至 `FAULT-CASES-v1.json`，`NOT_IMPLEMENTED_V1`，未计入 v0）
- 目的：把现有零散测试映射到 `R1–R4 / L2` 与 `R6 / L4`，避免重复计数、避免旧测试与新门禁两套口径。

## 1. 迁移总规则

1. 每个 case 只能有唯一 `primary_domain` 和 `primary_layer`；跨域能力只作为 `tags`，不重复计数；
2. 现有测试先按“测试家族”映射，再拆分具体 case；未拆分的旧测试标记 `legacy_only`，不得计入新门禁通过率；
3. 现有脚本保留可运行，但新门禁最终以 `CASE-REGISTRY-v0.json` 编译后的断言为准；
4. 旧测试中自然语言检查不能直接转成机器断言时，必须改写为 DSL；改写前不得进入 L1–L4；
5. 业务正确性归 R1–R4；R6/L4 只验证最终出口/浏览器展示与 `AnswerResult`、日志一致；
6. 历史真实故障不得只在旧脚本里保留；必须进入注册表并有 `parent_case_id`、`invariants`、断言和证据。

## 2. 现有测试家族映射

| 现有测试/脚本家族 | 主要风险域 | 执行层 | 迁移目标 | 说明 |
|---|---|---|---|---|
| `p1_regress.js` | `R1` / `R2` | `L2` | `REG-R1/R2-*` 基线集合 | 原基础回归；逐条拆分为机器断言；未拆分前 `legacy_only` |
| `p1e`（edge/边界族） | `R1` / `R2` | `L2` | `REG-R1/R2-EDGE-*` | 意图/上下文边界；按原断言标签拆分 |
| `p1f` | `R1` / `R3` | `L2` | `REG-R1/R3-*` | 商品事实与问答路径；需补 `product_id/spec_id` 断言 |
| `p1g_regress.js` | `R2` / `R3` | `L2` | `REG-R2/R3-*` | 上下文/商品边界；原脚本保留，转 DSL 后进 L2 |
| `p1h_regress.js`（H1–H8） | `R2` / `R3` | `L2` | `REG-R2-H*` | 上下文/身份/漂移相关；需绑定 `turn_id` 证据 |
| `p1j_selfcheck.js` | `R1` / `R2` / `R3` | `L2` | `REG-R1/R2/R3-SELF-*` | 自检 21 项；逐项映射主风险域 |
| `p1k_15turn.js` | `R1` / `R2` / `R3` | `L2` | `REG-R2-15TURN-*` | 15 轮/18 请求；按轮拆 case；验证身份、卡片、价格 1.1 倍、blank、G leak |
| `p1k_s2b_regress.js` | `R2` | `L2` | `REG-R2-S2B-*` | 上下文切换/history 污染；带/不带 `last_cards` 均需通过 |
| `p1k_p1m_regress.js` | `R2` / `R3` / `R4` / `R5` | `L2` | 拆分：`REG-R2-*`、`REG-R3-*`、`REG-R4-*`、`REG-R5-*` | 含 P420 弱兜底、G hit/leak、VDW/P383、S2b；**不得整包只记一个 case** |
| `p1m_similar_cases.js` | `R3` | `L2` | `REG-R3-P383-001..009` | 9 组 P383/V 参数类相似情景；作为首批种子变体 |
| `p1m_replay_report.js` | `R3` / 报告工具 | `L2` 工具 | 不作为独立业务 case | 只读回放/证据工具；生成的 trace 需被具体 case 引用 |
| `docs/logs/cron-selfcheck.log` 43 项自检 | `R1` / `R2` / `R4` | `L2` | `REG-R1/R2/R4-SELFCHECK-*` | 逐 tag 映射；`PASS` 不是门禁结论，必须转为断言 |
| 现有 `CX01-W2/W3/W4` 浏览器验收报告/截图 | `R6` | `L4` | `REG-R6-W2/W3/W4-*` | 只验证出口一致性：DOM/卡片/价格/正文/点击状态与服务端/日志一致；不重复 R1–R4 业务断言 |
| `CX01-W1-FAULT-INJECTION.log`（历史） | `R5` | `L3` | 参考证据，不直接作为门禁用例 | 需按 `FAULT-MATRIX-v0.md` 重写为 12 条可机断言 case |
| 故障矩阵 `FAULT-MATRIX-v0.md` | `R5` | `L3` | `REG-R5-F01..F12` | 新写 12 条；全部 `fault_injection` 标记 |
| 浏览器新用例（待建） | `R6` | `L4` | `REG-R6-*` | 真实路由 + DOM + 点击 + 日志同源，不重复业务断言 |

## 3. VDW/P383 专项映射

| 资产 | 映射 | 层 | 说明 |
|---|---|---|---|
| 真实 trace `ct_mxz2x777_918279_52` | `REG-R3-P383-001` | `L2` | 原真实 critical 已归因为 P383 参数引用行被旧检测器误判为商品行；不是 R5 依赖故障 |
| 9 组相似情景（S1–S9） | `REG-R3-P383-001..009` | `L2` | 含 VDW 6支/板、4支/板、VDW 开口锉、益锐 M3 Pro、宇森 SC-One、登士柏 Protaper Gold、旧历史污染、同会话换型号、无答案原因类 |
| 故障注入 `F01–F12` | `REG-R5-F01..F12` | `L3` | 独立于 P383；不得把 P383 误报算到 R5 |

VDW/P383 关键断言：`products.length=0`、`p383_param_hit=true`、`clear_gate=P383`、`blank_cards_with_product_lines=0`、`out_of_catalog_leak=0`；多答案引用行保留 `· 型号 → 参数`，不得判为正文商品行。

**v0 变体范围**：这 9 条是 P383 同家族的基础种子，不是 `variant_factor` 变体；`CASE-REGISTRY-v0.json` 的 `variant_policy` 已冻结因子枚举，v0 不含变体，v1 再补固定变体。

**R6/L4 去重**：浏览器用例只验最终出口一致性（真实路由 + DOM 的卡片/价格/正文/点击状态与 `AnswerResult`、日志一致）；同一输入不再在 R1–R4 重复计一个业务 case。迁移时若旧浏览器脚本包含业务断言，必须拆走或标 `legacy_only`，不得把 L4 通过算成 R1–R4 通过。

## 4. 旧测试迁移状态枚举

| 状态 | 含义 | 是否计入新门禁 |
|---|---|---|
| `legacy_only` | 只在旧脚本运行，未转 DSL | 否 |
| `converted` | 已转成 registry case 且断言可编译 | 是 |
| `deprecated` | 明确退役并记录风险接受 | 否（不可删除历史） |

迁移完成标准：每个旧测试家族至少明确列出 `legacy_only → converted` 的映射；未转的必须在报告中显式列出，不能算“通过”。

## 5. 去重规则

1. 同一输入/同一根因只保留一个主 case；变体挂在 `parent_case_id` 下；
2. **机器检查**：registry 中同一 `case_id` 只能出现一次且只有一个 `risk_domain`/`primary_layer`；`dryrun-check` 输出 `duplicate_risk_domain_cases`，非空即失败；迁移映射里的重复主域也必须拆开或标 `legacy_only`；
2. 一个 case 只有一个 `primary_domain`；例如 VDW/P383 属于 R3，不因涉及参数问答再计一次 R1；
3. 浏览器 L4 只验证出口一致性，不再挂一个 R1 业务 case 计数；
4. 故障注入只计入 R5/L3，不把正常业务断言重复累加；
5. 自检/回归脚本如果与 registry case 重复，旧脚本标 `legacy_only` 或作为辅助工具，不得重复计 pass。

## 6. 与观察期口径

- 合成、固定回归、故障注入、浏览器 E2E 均不计入真实影子观察；
- L5 必须继续按现行四道门执行：真实样本 ≥ 200、覆盖三类 + 一个新品类、≥ 7 天、`context_drift_critical = 0`；
- 当前状态仍为 `collecting`；迁移完成或门禁通过不得改写观察期结论。