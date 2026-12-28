# CX01 过渡期 CI 方案 v0（方案 A，历史文档）

> **当前状态（2026-12-28 更新）**：CX01 v0 已启用为 `GATE_ENABLED`（范围 10 case / 47 断言，10/10 PASS、47/47 PASS，证据完整率 100%）；CI 第 6 道检查已改为 runner 自测 16 条 + 全量 10 case / 47 断言。本文档仅记录 v0 启用前的过渡方案，不再代表当前 CI 行为。12 条 R5 故障注入 F01–F12 已移至 `FAULT-CASES-v1.json`（`NOT_IMPLEMENTED_V1`），未计入 v0、不宣称覆盖。

- 适用状态（历史）：`SPEC_FROZEN_GATE_PENDING`
- 目标状态：`GATE_ENABLED`（v0 已于 2026-12-28 启用）
- 原则：**冻结 ≠ 启用；编译通过 ≠ 门禁通过；过渡期不阻断合并，但不得把过渡期绿灯写成门禁通过。**

## 1. 过渡期 CI 做什么

当 `gate_status=SPEC_FROZEN_GATE_PENDING` 时，CI 只做三类检查：

1. **断言编译检查**：读取 `CASE-REGISTRY-v0.json`，逐条校验 `target/path/op/value/severity/evidence_required`，编译失败即失败（这是门禁自身的语法错误，不是业务回归）。
2. **registry hash 校验**：校验 registry 文件与豁免清单、DSL 版本、门禁配置的 hash 一致；只读制品/受保护分支读取。
3. **P0 六类枚举完整性检查**：校验六类 P0 模式命中项全部为 `severity=P0`，且 P1 豁免清单不引用任何 P0 `assertion_id`；违规即失败。

过渡期 CI **不执行断言**，因此不会因为 21/21 `pending_evidence` 阻断所有 PR。

## 2. 过渡期报告字段

过渡期报告必须明确标记：

```json
{
  "gate_status": "SPEC_FROZEN_GATE_PENDING",
  "gate_mode": "GATE_NOT_ENABLED",
  "deployment_decision": "NOT_APPLIED",
  "ci_result": "PASS_COMPILE_ONLY",
  "compile": {"total": 136, "pass": 136, "fail": 0},
  "p0_pattern_violations": 0,
  "evidence_available": "0/136",
  "pending_evidence_cases": "21/21",
  "blocking_reason": "adapter_missing",
  "note": "仅完成编译/hash/P0 枚举检查，未执行断言，不代表门禁通过"
}
```

禁止字段/表述：

- 不得写 `GATE_ENABLED`；
- 不得写 `GATE_PASS` / `门禁通过`；
- 不得写 `deployment_decision=PASS`；
- 不得把 `ci_result=PASS_COMPILE_ONLY` 解释为业务回归通过。

## 3. 方案对比与选择

| 方案 | 做法 | 风险 | 结论 |
|---|---|---|---|
| **A（采用）** | 只跑编译/hash/P0 枚举检查，不执行断言，不阻断合并；报告标 `GATE_NOT_ENABLED` | 过渡期没有业务回归阻挡，需要明确状态与到期切换 | 采用 |
| B | 执行断言，但 `pending_evidence` 记 `PENDING` 不阻断 | 容易滑成“永远 pending 永远放行” | 不采用 |
| C | 全量执行并阻断，但只接证据已可得断言 | 当前可得 0，等于空跑，且易产生假安全感 | 不作主方案 |

## 4. 切换 `GATE_ENABLED` 的前置条件

必须按依赖顺序完成，不并行：

1. **`turn_id` 贯穿**：`ai_chat_logs`、`context_trace`、`p1-metrics`、`FaultLedger` 四个出口同一轮使用同一 `turn_id`；适配器写失败时门禁 `gate_infra_status=FAIL`，生产写 critical 进 FaultLedger 并告警、不阻断客户响应。
2. **FaultLedger 最小版**：至少记录 `turn_id / dependency_status / fallback_mode / AnswerResult 摘要 / actual_customer_response 摘要`；先覆盖 R5 F01–F12。
3. **fixture 同源验证**：用合成请求跑一轮，验证四个出口 `turn_id` 一致、runner 可取到证据；输出 `evidence_source_status` 与证据可得率。
4. **P0 证据门槛**：P0 断言证据可得率 **100%**；F01–F12 均有 FaultLedger 证据；fixture 同源通过。
5. **P1 分批**：P1 可分母分批提升，但不得用 P1 豁免替代 P0 证据；豁免仍按单 assertion、L1–L3、审批+到期+补偿回归执行。

满足后，将 gate status 改为 `GATE_ENABLED`，CI 才执行 L1–L3 并按 P0/P1 规则阻断；L4 按预发/灰度，L5 按现行观察期单独审批。

## 5. 过渡期报告示例

```text
# CX01 过渡期检查报告

gate_status: SPEC_FROZEN_GATE_PENDING
gate_mode: GATE_NOT_ENABLED
artifact_sha: <待部署sha>
registry_hash: <hash>
compile: 136/136 PASS
p0_pattern_violations: 0
evidence_available: 0/136
pending_evidence_cases: 21/21
ci_result: PASS_COMPILE_ONLY
deployment_decision: NOT_APPLIED
note: 仅编译/hash/P0枚举检查，未执行断言，不代表门禁通过
```

## 6. 当前不做

- 不修改生产代码、Prompt、部署脚本；
- **2026-12-28 状态更新**：CX01 v0 已启用（`GATE_ENABLED`），当前 CI 第 6 道检查执行 runner 自测 16 条 + `tools/cx01-run.mjs` 全量 10 case / 47 断言（10/10 PASS、47/47 PASS，证据完整率 100%）；F01–F12 故障注入（`FAULT-CASES-v1.json`，`NOT_IMPLEMENTED_V1`）、AnswerAssembler 契约、L4 浏览器测试与 TaskState 隔离快照仍未实现，留待 v1，不计入 v0；
- 不改变 L5 真实观察门槛与 `collecting` 状态；
- 不把 v0 的 10 条通过写成全量覆盖、真实客户问题全解决或长期就绪。