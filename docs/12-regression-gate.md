# 12 · CX01 回归门禁 v0

- 日期：2026-12-23
- 状态：`SPEC_FROZEN_GATE_PENDING`（规格已冻结；门禁未启用；证据可用 0/136、21/21 `pending_evidence`、可执行性 0%；不实现 runner，不改生产代码/Prompt）
- 版本：`spec_version=0.1.0` / `dsl_version=0.1.0` / `case_schema_version=0.1.0` / `registry_version=cx01-gate-registry-v0.1.0` / `fault_policy_version=0.1.0`

## 为什么做

前面反复出现同类问题：上下文漂移修一个返回分支又换形式回来；P383 参数引用行被误判成商品行导致空卡 critical；故障时容易把“数据库异常”伪装成“没商品/零价/无库存”，或者让模型补事实；留言 COMMIT 响应丢失时容易把“不确定”说成“已提交”。

这套门禁不解决“怎么多跑测试”，只解决一件事：**任何已知错误不得进入下一次上线；任何门禁结论都必须可被机器复核。**

## 冻结 ≠ 启用

- `SPEC_FROZEN_GATE_PENDING`：规格、DSL、136 断言、P0 六类枚举、变体策略、调用预算、环境隔离全部冻结；但证据适配器未接，门禁未启用。
- `GATE_ENABLED`：需 `turn_id` 贯穿、FaultLedger 最小版、fixture 同源验证完成，且 P0 断言证据可得率 100%。
- **136/136 编译通过只证明可编译，不代表门禁可执行。** 当前证据可用 0/136，可执行性 0%，整体状态为 `BLOCKED_EVIDENCE`，不是 `PASS`，也不是 `FAIL`。
- 过渡期 CI 按方案 A（[TRANSITION-CI-PLAN-v0.md](cx01-regression-gate-v0/TRANSITION-CI-PLAN-v0.md)）：只跑编译/hash/P0 枚举完整性检查，不执行断言、不阻断合并，报告标 `GATE_NOT_ENABLED`。

## 六个风险域

| 域 | 内容 |
|---|---|
| `R1` | 意图与对话理解 |
| `R2` | 上下文与实体身份 |
| `R3` | 商品事实与卡片一致性 |
| `R4` | 工作流与人工交接 |
| `R5` | 依赖故障与降级（独立可靠性域） |
| `R6` | 最终出口一致性：只验真实路由/DOM/点击后状态与 `AnswerResult`、日志一致，不重复业务断言 |

## 五层执行

| 层 | 内容 | 阻断/接入点 |
|---|---|---|
| `L1` | 不变式 / 单测 | 全过才进 L2；失败不可豁免 |
| `L2` | 固定回归 + 历史真实故障 | P0 全过；P1 仅断言级签名豁免；CI + reload 前关键集 |
| `L3` | 故障注入 | `F01–F12` 矩阵 + 调用次数上限 + 写入状态机；CI + reload 前关键集 |
| `L4` | 浏览器 / 真实出口 | 预发/灰度跑；只验出口一致性，不重复业务逻辑 |
| `L5` | 真实影子 | 单独审批；不阻断“发布”，阻断“关闭 incident / 宣布长期就绪 / 扩大流量” |

## 四条硬规则

1. **P0 不可豁免**；P1 豁免只能到单个 assertion、只能 L1–L3、必须绑定 `artifact_sha + assertion_hash + approver + expires_at + compensating_case_ids`；P2 只记录。
2. **断言必须可编译**：`target/path/op/value/severity/evidence_required`；证据缺失时所有断言（包括否定断言）都 fail；编译失败或断言数为 0 判 gate fail，不能 skip。
3. **故障关闭不等于回放通过**：incident 状态与 case 状态分离，case 永久 active；`observing → closed` 需回放通过 + 观察窗口同类事件 0 + 真实样本覆盖（首批建议 N≥20）；复发新建 incident 并关联原 case。
4. **门禁自身故障 fail-closed**：runner 异常、依赖环境不可用、证据缺失一律 fail；临时放行必须带审批人、时长、补偿回归，`deployment_gate_waived=true` 写部署记录与监控；不能“runner 挂了默认过”。

## 首批种子

`CASE-REGISTRY-v0.json` 共 **21 个 case、136 条断言**（P0 130 / P1 6）；v0 仅基础种子，不含变体，因子枚举表已冻结、v1 再补：

- `REG-R3-P383-001..009`：VDW/P383 参数类 9 组相似情景，归 **R3/不变式回归**，不进 R5；断言 `products.length=0`、`p383_param_hit=true`（无答案原因类为 false）、`clear_gate=P383`、`blank_cards_with_product_lines=0`、`out_of_catalog_leak=0`。
- `REG-R5-F01..F12`：商品库连接拒绝、价格超时、库存异常、模型超时（SKU 已确认 / 复杂指代）、留言 COMMIT 响应丢失、恢复后续办、模型正常但 DB 异常、模型异常但 DB 正常、双故障、旧状态污染、最终出口旧 Gate 覆盖；每条均补齐 `model_calls / db_queries / write_attempts / total_ms` 四条 `counter_lte` 预算断言。

编译 dry-run（2026-12-28 补入试点 case 后）：145/145 编译通过，P0 六类模式违规 0；证据可用 9/145（仅试点 `REG-R4-P445-001`），1/22 case READY，21/22 case 预检为 `pending_evidence`（阻断状态，不是 pass，也不是 skip），详见 [dry-run 报告](cx01-regression-gate-v0/ASSERTION-COMPILE-DRYRUN-v0.md)。

五类来源必须分开统计：`synthetic / fixed_regression / fault_injection / browser_e2e / real_shadow`；合成通过只能写“已知路径未回归”，不能写成“真实客户问题已解决”。

## 文件

- [主规格](cx01-regression-gate-v0/CX01-REGRESSION-GATE-v0.md)
- [断言 DSL](cx01-regression-gate-v0/ASSERTION-DSL-v0.md)
- [故障矩阵](cx01-regression-gate-v0/FAULT-MATRIX-v0.md)
- [首批 case registry](cx01-regression-gate-v0/CASE-REGISTRY-v0.json)
- [豁免模板](cx01-regression-gate-v0/WAIVER-TEMPLATE-v0.md)
- [报告模板](cx01-regression-gate-v0/REPORT-TEMPLATE-v0.md)
- [迁移映射表](cx01-regression-gate-v0/MIGRATION-MAP-v0.md)
- [断言编译 dry-run 报告](cx01-regression-gate-v0/ASSERTION-COMPILE-DRYRUN-v0.md)
- [过渡期 CI 方案 v0](cx01-regression-gate-v0/TRANSITION-CI-PLAN-v0.md)
- [逐条 dry-run JSON](cx01-regression-gate-v0/ASSERTION-COMPILE-DRYRUN-v0.json)
- [dry-run 校验脚本](cx01-regression-gate-v0/tools/dryrun-check.mjs)
- [SHA256 清单](cx01-regression-gate-v0/SHA256SUMS.txt)
- [踩过的坑](13-pitfalls.md)

## 当前边界

- 本轮未修改生产代码、Prompt、部署脚本；
- 初版未实现 runner、故障注入器、浏览器测试；2026-12-28 已补通用证据包 runner 与 1 条试点 case，其余 21 case 的证据适配器、故障注入器、浏览器测试仍未实现；
- L5 真实观察期门槛不因门禁建设改变：真实样本 ≥200、覆盖三类 + 一个新品类、≥7 天、`context_drift_critical=0`，当前状态仍为 `collecting`。

## 后续状态（2026-12-28 补记）

- **门禁整体状态没有变化**：仍是 `SPEC_FROZEN_GATE_PENDING` / `BLOCKED_EVIDENCE`；145/145 仅编译 dry-run 通过，证据可用 9/145，1/22 试点 case READY（`REG-R4-P445-001`），21/22 case 仍为 `pending_evidence`；通用证据包 runner（`tools/cx01-run.mjs`）与 runner 自测（14/14）已实现，但其余 21 case 的证据适配器、故障注入器、浏览器测试未实现，自动化门禁未启用，过渡期 CI 只执行 runner 自测 + 试点 case，仍不做全量断言阻断（`GATE_NOT_ENABLED`）。
- **2026-12-24 staging 80 条真实会话回放（80 条评测集的 `eval/check.mjs --live`，不是 CX01 runner）**：79 PASS / 1 FAIL。失败项是 `real-0002`（`known_issue`），触发句「不是我要买这个加工单怎么联系」；客户否定购买意图时系统没有正确进入加工单留言流程，实际返回通用下单话术 + 客服电话。记录见 [Issue #1](https://github.com/chickenboy-jyc/AIkefu/issues/1)。
- **2026-12-28 修复 `real-0002` 并补入 CX01 首条试点可执行 case**：修复两处最小代码——`_gateAction462` 增加否定购买守卫，`P479-R2.1` 跳过已有工作人员留言答复不追加热线；staging 与生产全量回放均 80/80 PASS，固定策略回归 27/27 PASS。该故障写为 `REG-R4-P445-001`（9 条 response 断言），通用 runner（`tools/cx01-run.mjs`）在采集到的生产最终响应上 9/9 通过；registry 从 21 case / 136 断言变为 22 case / 145 断言（`cx01-gate-registry-v0.1.1`）。runner 自测 14/14 通过，覆盖缺证据 `BLOCKED_EVIDENCE`、坏回复失败、path 缺失不误判通过、P0 不可豁免；这是一条试点 case 的可执行闭环，不改变 CX01 整体 `GATE_NOT_ENABLED` 的状态，也不能写成「测试门禁已落地」。