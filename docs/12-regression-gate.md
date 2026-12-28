# 12 · CX01 回归门禁 v0

- 日期：2026-12-23（2026-12-28 v0 启用）
- 状态：`GATE_ENABLED`（v0 范围：10 case / 47 断言；10/10 case、47/47 断言通过，证据完整率 100%；12 条 R5 故障注入 F01–F12 移至 `FAULT-CASES-v1.json`，标 `NOT_IMPLEMENTED_V1`，不计入 v0、不宣称覆盖）
- 版本：`spec_version=0.1.0` / `dsl_version=0.1.0` / `case_schema_version=0.1.0` / `registry_version=cx01-gate-registry-v0.2.0` / `fault_policy_version=0.1.0`

## 为什么做

前面反复出现同类问题：上下文漂移修一个返回分支又换形式回来；P383 参数引用行被误判成商品行导致空卡 critical；故障时容易把“数据库异常”伪装成“没商品/零价/无库存”，或者让模型补事实；留言 COMMIT 响应丢失时容易把“不确定”说成“已提交”。

这套门禁不解决“怎么多跑测试”，只解决一件事：**任何已知错误不得进入下一次上线；任何门禁结论都必须可被机器复核。**

## 冻结 ≠ 启用，v0 已按可取证范围启用

- `SPEC_FROZEN_GATE_PENDING`（历史状态）：规格、DSL、P0 六类枚举、变体策略、调用预算、环境隔离冻结，但证据适配器未接、门禁未启用。
- `GATE_ENABLED`（当前状态）：要求 `turn_id` 贯穿、FaultLedger 最小版、fixture 同源验证完成，且 P0 断言证据可得率 100%。**v0 只对满足这些条件、能真实取到生产同 `turn_id` 证据的 10 条 case 启用**，不代表 22 条原始种子全部覆盖。
- **编译通过 ≠ 门禁通过**：初版 136/136（后来 145/145）编译 dry-run 只证明断言可编译；v0 启用前证据可用曾只有 9/145、1/22 READY。当前 v0 dry-run 为 47/47 编译通过、证据可用 47/47、10/10 case READY，断言执行结果由 `tools/cx01-run.mjs` 给出：10/10 case、47/47 断言 PASS。
- **未实现的不混进来**：12 条 R5 故障注入（F01–F12）需要生产侧故障注入与 AnswerAssembler 契约；当前生产未实现（关键字检索为 0，FaultLedger 只是最小版、缺 `counters / dependency_status` 等字段）。因此 F01–F12 已移至 [FAULT-CASES-v1.json](cx01-regression-gate-v0/FAULT-CASES-v1.json)，标 `NOT_IMPLEMENTED_V1`，不计入 v0、不宣称覆盖，留待 v1。
- CI 第 6 道检查已从“过渡期只跑 1 条试点”改为：runner 自测 16 条 + v0 全量 10 case / 47 断言；当前 fail-closed 语义不变（缺证据 `pending_evidence` / `BLOCKED_EVIDENCE`，`GATE_ENABLED` 下出现 pending 直接 exit 3 且 `gate_infra_status=FAIL`；P0 不可豁免；runner 只读 registry 状态，不自行翻状态）。

## 六个风险域

| 域 | 内容 |
|---|---|
| `R1` | 意图与对话理解 |
| `R2` | 上下文与实体身份 |
| `R3` | 商品事实与卡片一致性 |
| `R4` | 工作流与人工交接 |
| `R5` | 依赖故障与降级（独立可靠性域；v0 未覆盖故障注入，F01–F12 在 v1） |
| `R6` | 最终出口一致性：只验真实路由/DOM/点击后状态与 `AnswerResult`、日志一致，不重复业务断言 |

## 五层执行

| 层 | 内容 | 阻断/接入点 |
|---|---|---|
| `L1` | 不变式 / 单测 | 全过才进 L2；失败不可豁免 |
| `L2` | 固定回归 + 历史真实故障 | P0 全过；P1 仅断言级签名豁免；CI + reload 前关键集 |
| `L3` | 故障注入 | `F01–F12` 矩阵 + 调用次数上限 + 写入状态机；CI + reload 前关键集（v0 未实现，v1） |
| `L4` | 浏览器 / 真实出口 | 预发/灰度跑；只验出口一致性，不重复业务逻辑（v0 未实现） |
| `L5` | 真实影子 | 单独审批；不阻断“发布”，阻断“关闭 incident / 宣布长期就绪 / 扩大流量” |

## 四条硬规则

1. **P0 不可豁免**；P1 豁免只能到单个 assertion、只能 L1–L3、必须绑定 `artifact_sha + assertion_hash + approver + expires_at + compensating_case_ids`；P2 只记录。
2. **断言必须可编译**：`target/path/op/value/severity/evidence_required`；证据缺失时所有断言（包括否定断言）都 fail；编译失败或断言数为 0 判 gate fail，不能 skip。
3. **故障关闭不等于回放通过**：incident 状态与 case 状态分离，case 永久 active；`observing → closed` 需回放通过 + 观察窗口同类事件 0 + 真实样本覆盖（首批建议 N≥20）；复发新建 incident 并关联原 case。
4. **门禁自身故障 fail-closed**：runner 异常、依赖环境不可用、证据缺失一律 fail；临时放行必须带审批人、时长、补偿回归，`deployment_gate_waived=true` 写部署记录与监控；不能“runner 挂了默认过”。

## v0 范围：10 个可取证 case、47 条断言

`CASE-REGISTRY-v0.json` 当前共 **10 个 case、47 条断言**（P0 35 / P1 12）；不含变体，因子枚举表已冻结、v1 再补：

- `REG-R3-P383-001..009`：VDW/P383 参数类 9 组相似情景（38 条断言），归 **R3/不变式回归**，不进 R5；断言 `products.length=0`、`p383_param_hit=true`（无答案原因类为 false）、`clear_gate=P383`、`blank_cards_with_product_lines=0`、`out_of_catalog_leak=0`。9 条 case 均已向生产发送评测请求并抓到同一 `turn_id` 下的 response / trace / metrics / ledger / chat_log 证据包。
- `REG-R4-P445-001`（`real-0002`）：客户否定购买意图「不是我要买这个加工单怎么联系」应进入加工单留言、不能回落下单话术或追加客服热线（9 条 response 断言）。生产最终响应与 trace/metrics/ledger/chat_log 同源证据包已入库。
- `REG-R5-F01..F12`：**不在 v0**。原 12 条故障注入 case（商品库连接拒绝、价格超时、库存异常、模型超时、留言 COMMIT 响应丢失、恢复后续办、双故障、旧状态污染、最终出口旧 Gate 覆盖等，连同 `model_calls / db_queries / write_attempts / total_ms` 预算断言）已移至 [FAULT-CASES-v1.json](cx01-regression-gate-v0/FAULT-CASES-v1.json)，`status=NOT_IMPLEMENTED_V1`，不计入 v0 统计，也不作为已覆盖能力对外描述。

编译 dry-run（2026-12-28 v0 范围调整后）：47/47 编译通过，P0 六类模式违规 0；证据可用 47/47，10/10 case READY、0 case `pending_evidence`，详见 [dry-run 报告](cx01-regression-gate-v0/ASSERTION-COMPILE-DRYRUN-v0.md)。

五类来源必须分开统计：`synthetic / fixed_regression / fault_injection / browser_e2e / real_shadow`；合成通过只能写“已知路径未回归”，不能写成“真实客户问题已解决”。

## 文件

- [主规格](cx01-regression-gate-v0/CX01-REGRESSION-GATE-v0.md)
- [断言 DSL](cx01-regression-gate-v0/ASSERTION-DSL-v0.md)
- [故障矩阵](cx01-regression-gate-v0/FAULT-MATRIX-v0.md)
- [v0 case registry](cx01-regression-gate-v0/CASE-REGISTRY-v0.json)
- [移出 v0 的 R5 故障注入 case（v1 未实现）](cx01-regression-gate-v0/FAULT-CASES-v1.json)
- [v0 生产证据包目录](cx01-regression-gate-v0/evidence/)
- [豁免模板](cx01-regression-gate-v0/WAIVER-TEMPLATE-v0.md)
- [报告模板](cx01-regression-gate-v0/REPORT-TEMPLATE-v0.md)
- [迁移映射表](cx01-regression-gate-v0/MIGRATION-MAP-v0.md)
- [断言编译 dry-run 报告](cx01-regression-gate-v0/ASSERTION-COMPILE-DRYRUN-v0.md)
- [过渡期 CI 方案 v0（历史文档）](cx01-regression-gate-v0/TRANSITION-CI-PLAN-v0.md)
- [逐条 dry-run JSON](cx01-regression-gate-v0/ASSERTION-COMPILE-DRYRUN-v0.json)
- [dry-run 校验脚本](cx01-regression-gate-v0/tools/dryrun-check.mjs)
- [v0 runner](cx01-regression-gate-v0/tools/cx01-run.mjs)
- [runner 自测](cx01-regression-gate-v0/tools/test-cx01-runner.mjs)
- [SHA256 清单](cx01-regression-gate-v0/SHA256SUMS.txt)
- [踩过的坑](13-pitfalls.md)

## 当前边界

- 2026-12-28 v0 启用没有修改生产后端代码、Prompt、部署脚本；只发了 9 条 P383 评测请求取证并读取日志/数据库，临时脚本已清理；
- v0 已实现断言编译、证据预检 fail-closed、DSL 断言执行、P0 豁免元检查、runner 自测 16 条；**未实现** R5 故障注入器（F01–F12）、AnswerAssembler 契约、L4 浏览器出口测试、TaskState 隔离快照；这些不在 v0 覆盖内；
- L5 真实观察期门槛不因门禁建设改变：真实样本 ≥200、覆盖三类 + 一个新品类、≥7 天、`context_drift_critical=0`，当前状态仍为 `collecting`。

## 后续状态（2026-12-28 更新）

- **2026-12-28：CX01 v0 正式启用（`GATE_ENABLED`，registry `v0.2.0`）**：v0 范围收敛为 10 条有生产同 `turn_id` 证据的 case（`REG-R3-P383-001..009` + `REG-R4-P445-001`），共 47 条断言；生产采证 9 条 P383 响应并抓取同 `turn_id` 的 trace / metrics / ledger / ai_chat_logs 证据包，与既有 P445 证据一起由 `tools/cx01-run.mjs` 全量执行，结果 10/10 case、47/47 断言 PASS，证据完整率 100%。runner 自测更新为 16 条并全部通过；CI 第 6 道检查改为全量 10 case/47 断言；`SHA256SUMS.txt` 已重算。**边界**：12 条 R5 故障注入 F01–F12 移至 `FAULT-CASES-v1.json`（`NOT_IMPLEMENTED_V1`），不计入 v0、不宣称覆盖；生产未实现故障注入与 AnswerAssembler 契约，v0 通过只代表这 10 条历史故障与参数回归有生产证据可复核。
- **历史阶段（2026-12-23）**：规格冻结为 `SPEC_FROZEN_GATE_PENDING`，最初 21 个种子 case / 136 条断言，仅编译 dry-run 通过，证据适配器与 runner 未实现。
- **历史阶段（2026-12-24 staging 80 条真实会话回放，非 CX01 runner）**：79 PASS / 1 FAIL。失败项 `real-0002`，触发句「不是我要买这个加工单怎么联系」；客户否定购买意图时系统没有正确进入加工单留言流程，实际返回通用下单话术 + 客服电话。记录见 [Issue #1](https://github.com/chickenboy-jyc/AIkefu/issues/1)。
- **历史阶段（2026-12-28 修复 `real-0002` 并补入首条试点 case）**：修复 `_gateAction462` 否定购买守卫、`P479-R2.1` 对已有工作人员留言答复不再追加通用热线；staging 与生产 80 条回放均 80/80 PASS，固定策略回归 27/27 PASS。该故障写为 `REG-R4-P445-001`（9 条 response 断言），当时代码先以 1 条试点闭环验证，再于同日把 v0 范围收敛为 10 条可取证 case 并启用。