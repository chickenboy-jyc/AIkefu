# CX01 豁免模板 v0

- `spec_version`: `0.1.0`
- `dsl_version`: `0.1.0`
- 适用范围：L1–L3 的 **单 assertion** P1 豁免；以及门禁自身故障的临时放行（单独字段）。

## 1. 豁免边界

1. P0 一律无条件阻断，不允许豁免；六类 P0 模式（`P0-PRODUCT-IDENTITY` / `P0-FALSE-WRITE-ACCEPTED` / `P0-PRICE-STOCK-FABRICATION` / `P0-MODEL-FACT-GENERATION` / `P0-EVIDENCE-SAME-SOURCE` / `P0-LEGACY-GATE-OVERRIDE`）命中即阻断，包括但不限于：商品身份错误、价格/库存编造、虚假提交成功、故障时模型接触事实生成、证据同源失败、旧 Gate 覆盖最终出口。
2. P1 豁免粒度必须是单个 `assertion_id`，不得按整个 case 豁免；同一 case 多个 P1 断言分别审批。
3. 豁免只适用于 `L1–L3`；`L4` 真实出口一致性、`L5` 真实影子不允许 P1 豁免。
4. 不允许通过 CLI、环境变量、修改 runner、修改 registry 临时跳过；所有豁免只能通过签名豁免文件生效。
5. 豁免不改变用例本身，也不得删除/削弱断言；补偿回归 case 必须一并纳入本次运行。
6. **元检查**：runner 启动时校验 `assertion_id`，任何豁免引用 P0 断言 ID 或六类 P0 模式断言直接 fail；豁免清单不得通过“引用 P0 但写 P1”绕过。

## 2. 必填字段

```json
{
  "waiver_id": "WVR-20261223-001",
  "spec_version": "0.1.0",
  "dsl_version": "0.1.0",
  "artifact_sha": "<待部署制品sha>",
  "case_id": "REG-R5-F09",
  "assertion_id": "F09-A04",
  "assertion_hash": "<canonical assertion sha256>",
  "scope_layers": ["L1", "L2", "L3"],
  "severity": "P1",
  "requested_by": "<申请人>",
  "approver": "<审批人>",
  "created_at": "2026-12-23T00:00:00+08:00",
  "expires_at": "2026-12-24T00:00:00+08:00",
  "reason": "<为什么本次必须豁免>",
  "risk": "<不修可能造成什么客户影响>",
  "compensating_case_ids": ["REG-R5-F05"],
  "evidence_link": "<PR/工单/报告链接>",
  "deployment_gate_waived": false,
  "deployment_gate_waived_reason": null,
  "monitoring_alert": "gate_waiver_active"
}
```

字段约束：

| 字段 | 要求 |
|---|---|
| `waiver_id` | 全局唯一，append-only 记录；不可修改历史 |
| `artifact_sha` | 必须与实际部署制品一致；SHA 变化即失效 |
| `case_id` / `assertion_id` | 必须同时存在且匹配 registry |
| `assertion_hash` | 由 `ASSERTION-DSL-v0.md` 的 canonicalize + sha256 生成；断言文本变化即失效 |
| `scope_layers` | 仅允许 `L1/L2/L3`；包含 L4/L5 直接无效 |
| `severity` | 仅允许 `P1`；填写 P0 直接无效 |
| `approver` | 独立审批人，不得与 `requested_by` 相同 |
| `expires_at` | 必填；到期自动失效，不能续期覆盖历史，只能新建豁免 |
| `compensating_case_ids` | 必填至少 1 条，运行报告必须验证其通过 |
| `deployment_gate_waived` | 只有门禁自身故障临时放行时为 true；普通 P1 豁免为 false |

## 3. 失效规则

豁免自动失效的条件（任一命中）：

1. `artifact_sha` 变化；
2. `assertion_hash` 变化或 assertion 被删除/改名；
3. `case_id` 对应 case 版本变化；
4. `expires_at` 已过；
5. `spec_version / dsl_version / registry_version / fault_policy_version` 变化；
6. 补偿回归 case 未执行或失败；
7. 豁免清单文件未通过签名/只读校验。

## 4. 审批流程

1. 申请人在 PR/工单中贴出失败断言、失败证据、影响范围、补偿回归项；
2. gate owner 校验是否属于 P1、是否在 L1–L3、是否非 P0；
3. 审批人写入只读 `waivers/` 文件并签名；
4. runner 启动时加载 registry + waiver，计算并校验 `assertion_hash`；
5. 报告输出 `waived` 明细、`compensating_case_ids` 结果，并标注 `deployment_gate_waived`；
6. 部署记录与监控同步写 `gate_waiver_active`；到期自动拒绝放行。

## 5. 门禁自身故障临时放行

仅适用于 runner 故障、依赖测试环境不可用、证据采集异常等“门禁自身无法运行”场景；不适用于产品断言失败。

必须额外包含：

```json
{
  "deployment_gate_waived": true,
  "deployment_gate_waived_reason": "gate runner unavailable: <证据>",
  "approver": "<值班/负责人>",
  "expires_at": "<不超过 24h>",
  "compensating_case_ids": ["<至少一条最小回归>"],
  "post_deploy_check": "部署后 24h 内补跑完整 L2+L3 并归档"
}
```

要求：

- 不能把“runner 挂了”写成默认通过；
- 临时放行必须出现在部署记录、监控和最终报告中；
- 24 小时内必须补跑完整门禁，补跑失败触发回滚/阻断后续发布；
- 禁止把临时放行用于 P0 产品断言失败。

## 6. 报告最小输出

```text
waiver_id
artifact_sha
case_id
assertion_id
assertion_hash
severity
scope_layers
approver
expires_at
compensating_case_ids
compensating_results
deployment_gate_waived
status: active | expired | invalidated
```

## 7. 示例：P1 断言豁免

```json
{
  "waiver_id": "WVR-20261223-001",
  "spec_version": "0.1.0",
  "dsl_version": "0.1.0",
  "artifact_sha": "99417835c2984f11",
  "case_id": "REG-R3-P383-001",
  "assertion_id": "P383-001-A03",
  "assertion_hash": "sha256:7d1a...",
  "scope_layers": ["L2"],
  "severity": "P1",
  "requested_by": "release-owner",
  "approver": "gate-owner",
  "created_at": "2026-12-23T10:00:00+08:00",
  "expires_at": "2026-12-24T10:00:00+08:00",
  "reason": "多答案引用行排版格式调整，不涉及商品事实与卡片身份",
  "risk": "引用行可读性下降，不影响参数正确性与卡片边界",
  "compensating_case_ids": ["REG-R3-P383-002", "REG-R3-P383-003"],
  "evidence_link": "PR-XXX#discussion",
  "deployment_gate_waived": false,
  "deployment_gate_waived_reason": null,
  "monitoring_alert": "gate_waiver_active"
}
```