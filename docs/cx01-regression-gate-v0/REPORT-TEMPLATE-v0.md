# CX01 回归门禁报告模板 v0

- 报告不可修改，只能追加新报告；
- 每次运行必须绑定同一 `artifact_sha` 与 `registry_hash`；
- 五类来源必须分开统计，不允许合并成单一“通过率”。

## 1. 报告元数据

| 字段 | 说明 |
|---|---|
| `report_id` | 全局唯一 |
| `generated_at` | ISO8601 + 时区 |
| `spec_version` / `dsl_version` / `case_schema_version` / `registry_version` / `fault_policy_version` | 版本绑定 |
| `registry_hash` | 包含 case、断言、豁免、DSL 版本、门禁配置的 hash |
| `artifact_sha` | 待部署制品 SHA；runner 校验一致 |
| `gate_status` | `SPEC_FROZEN_GATE_PENDING / GATE_ENABLED / BLOCKED_EVIDENCE` |
| `gate_mode` | `GATE_NOT_ENABLED / GATE_ENABLED` |
| `gate_infra_status` | `OK / FAIL`；非 OK 一律 fail-closed |
| `blocking_reason` | `null / adapter_missing / evidence_missing / registry_hash_mismatch / runner_unavailable` |
| `deployment_decision` | `NOT_APPLIED / BLOCK / PASS / PASS_WITH_WAIVER / BLOCKED_GATE_INFRA / BLOCKED_EVIDENCE` |

## 2. 各层结果

```text
L1 不变式/单测:        executed / failed / status(BLOCK|PASS)
L2 固定与历史回归:     executed / failed / waived / status
L3 故障注入:           executed / failed / waived / status
L4 浏览器/出口:        executed / failed / status
L5 真实影子:           status(collecting|passed|blocked) / blocking_target
```

L5 状态必须沿用观察期门槛，不能用 L1–L4 通过替代：

```text
real_samples >= 200
categories covered: endo_file + alcohol_lamp + resin + one new category
days >= 7
context_drift_critical = 0
```

## 3. 计数与证据

```json
{
  "counts": {
    "executed": 0,
    "skipped": 0,
    "waived": 0,
    "assertions_total": 0,
    "assertions_passed": 0,
    "assertions_failed": 0,
    "p0_violations": 0,
    "p1_waivers": 0,
    "p2_findings": 0
  },
  "evidence": {
    "required_domains": ["response", "dom", "ledger", "trace", "metrics", "chat_log", "task_state"],
    "completeness_pct": 0,
    "missing_cases": [],
    "turn_id_mismatch_cases": [],
    "pending_evidence_cases": [],
    "evidence_source_status": {
      "response": "existing_pending_runner_capture",
      "dom": "not_applicable_v0",
      "ledger": "pending_implementation",
      "trace": "existing_pending_runner_capture",
      "metrics": "existing_pending_runner_capture",
      "chat_log": "pending_turn_id_adapter",
      "task_state": "pending_runner_snapshot"
    }
  },
  "gate_health": {
    "gate_runtime_ms": 0,
    "flaky_case_count": 0,
    "stale_case_count": 0,
    "expired_waiver_count": 0,
    "gate_infra_error_count": 0
  }
}
```

硬规则：

- `skipped > 0` 且未登记豁免 => fail；
- `waived > 0` 但缺少签名/审批/到期/补偿 case => fail；
- `pending_evidence_cases` 非空：整体状态 `BLOCKED_EVIDENCE`，不是 `FAIL`，也不是 `PASS`；不能写入 `passed` 或 `skipped`；
- `evidence_required=true` 但证据源未接入：输出 `missing_evidence_source`，不输出 `assertion_failed`；
- `evidence.completeness_pct` 对 P0/P1 必须为 `100`，否则 fail（未启用前按 `pending_evidence` 计）；
- `p0_violations > 0` => 直接 `BLOCK`，不得带豁免；
- `gate_infra_status != OK` => `BLOCKED_GATE_INFRA` 或走带审计临时放行；`blocking_reason` 必填，如 `adapter_missing` / `evidence_missing` / `registry_hash_mismatch` / `runner_unavailable`；
- `gate_status=SPEC_FROZEN_GATE_PENDING` 时 `deployment_decision=NOT_APPLIED`，CI 只做编译/hash/P0 枚举检查，不得写“门禁通过”。

## 4. 五类来源统计

必须分别输出，禁止合并计算：

```json
{
  "source_breakdown": {
    "synthetic": {"executed": 0, "failed": 0, "note": "已知路径未回归，不代表真实客户验证"},
    "fixed_regression": {"executed": 0, "failed": 0, "handled_cases": []},
    "fault_injection": {"executed": 0, "failed": 0, "handled_cases": []},
    "browser_e2e": {"executed": 0, "failed": 0},
    "real_shadow": {"status": "collecting", "real_samples": 0, "categories_seen": [], "categories_missing": [], "days": 0, "critical": 0, "blocking_targets": ["incident_closure", "long_term_readiness", "traffic_expansion"]}
  }
}
```

## 5. 豁免与临时放行明细

```json
{
  "waivers": [
    {
      "waiver_id": "",
      "case_id": "",
      "assertion_id": "",
      "assertion_hash": "",
      "scope_layers": [],
      "approver": "",
      "expires_at": "",
      "compensating_case_ids": [],
      "compensating_results": "PASS",
      "deployment_gate_waived": false,
      "status": "active"
    }
  ],
  "gate_infra_waived": false,
  "gate_infra_waived_reason": null
}
```

## 6. 报告正文模板

```text
# CX01 回归门禁报告 <report_id>

artifact_sha: <sha>
registry_hash: <hash>
versions: spec=<...> dsl=<...> case_schema=<...> registry=<...> fault_policy=<...>
generated_at: <ISO8601>

## 决策
gate_status: SPEC_FROZEN_GATE_PENDING / GATE_ENABLED / BLOCKED_EVIDENCE
gate_mode: GATE_NOT_ENABLED / GATE_ENABLED
deployment_decision: NOT_APPLIED / BLOCK / PASS / PASS_WITH_WAIVER / BLOCKED_GATE_INFRA / BLOCKED_EVIDENCE
gate_infra_status: OK / FAIL
blocking_reason: null / adapter_missing / evidence_missing / registry_hash_mismatch / runner_unavailable

## 分层结果
L1: ...
L2: ...
L3: ...
L4: ...
L5: collecting / blocked / passed（阻断对象：incident 关闭、长期就绪声明、扩大流量）

## 计数
executed=... failed=... skipped=... waived=... assertions=... p0=... p1=... p2=...
evidence_completeness=...%
turn_id_mismatch=...

## 来源分开统计
synthetic: ...
fixed_regression: ...
fault_injection: ...
browser_e2e: ...
real_shadow: ...

## 失败与豁免
P0 violations: ...
P1 exemptions: ...
gate infra errors: ...

## 结论
- 已通过范围：...
- 未通过/未覆盖范围：...
- 是否可部署：...
- 是否可关闭 incident：...
- 是否可宣布长期就绪/扩量：...
```

## 7. 不可变归档

- 报告正文、原始证据索引、registry hash、waiver 文件、artifact SHA 一起归档；
- append-only 或对象存储不可变；
- 不能事后修改旧报告；修正只能新增 `report_id` 并列明关联旧报告；
- 归档保留期限写入门禁配置，未配置不得运行。