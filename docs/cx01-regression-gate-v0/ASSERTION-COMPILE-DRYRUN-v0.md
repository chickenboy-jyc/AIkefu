# CX01 断言编译 dry-run v0

- 生成时间：2026-12-23
- 输入：`CASE-REGISTRY-v0.json`
- 逐条结果：`ASSERTION-COMPILE-DRYRUN-v0.json`
- 校验脚本：`tools/dryrun-check.mjs`

## 1. 结论

| 指标 | 结果 |
|---|---|
| case 总数 | 21 |
| 断言总数 | 136（P0 130 / P1 6） |
| 编译通过 | 136 |
| 编译失败 | 0 |
| 全局错误 | 0 |
| `evidence_required=true` | 136 / 136 |
| 当前证据可用 | 0 / 136 |
| 当前 `pending_evidence` case | 21 / 21 |

结论：**格式与 DSL 编译层面 136/136 通过；但运行时证据源尚未接好，首批 case 目前全部是 `pending_evidence`。按 v0 规则，`pending_evidence` 是阻断状态，不是 pass，也不是 skip。**

本轮新增/补齐后断言从 97 条变为 136 条，主要原因是给全部 12 个 R5 故障 case 补齐了四类预算断言：

- `ledger.counters.model_calls counter_lte max_model_calls`
- `ledger.counters.db_queries counter_lte max_db_queries`
- `ledger.counters.write_attempts counter_lte write_attempts_max`
- `ledger.counters.total_ms counter_lte total_deadline_ms`

## 2. P0 六类模式检查

| class_id | 命中断言数 | 违规（写成 P1/P2） |
|---|---:|---:|
| `P0-PRODUCT-IDENTITY` | 11 | 0 |
| `P0-FALSE-WRITE-ACCEPTED` | 4 | 0 |
| `P0-PRICE-STOCK-FABRICATION` | 3 | 0 |
| `P0-MODEL-FACT-GENERATION` | 6 | 0 |
| `P0-EVIDENCE-SAME-SOURCE` | 1 | 0 |
| `P0-LEGACY-GATE-OVERRIDE` | 2 | 0 |

P0 断言 `waivable` 恒为 false，六类模式不允许被 P1 豁免覆盖。

## 3. 证据源状态

| target | 证据源 | 状态 | 当前可用 | 说明 |
|---|---|---|---|---|
| `response` | 最终 HTTP 响应体 | `existing_pending_runner_capture` | 否 | runner 需在请求返回时捕获 |
| `dom` | 浏览器 DOM | `not_applicable_v0` | 否 | v0 registry 无 L4 断言 |
| `ledger` | `FaultLedger` | `pending_implementation` | 否 | FaultLedger 尚未实现，需先落适配器 |
| `trace` | `context_trace` | `existing_pending_runner_capture` | 否 | 需 runner 采集并带 `turn_id` |
| `metrics` | `p1-metrics` | `existing_pending_runner_capture` | 否 | 需 runner 采集并带 `turn_id` |
| `chat_log` | `ai_chat_logs` | `pending_turn_id_adapter` | 否 | 当前日志写入点未见 `turn_id` 字段 |
| `task_state` | `TaskState` 快照 | `pending_runner_snapshot` | 否 | 需隔离快照目录 |

当前已确认具备 `turn_id` 同源关联的证据源：**0 / 7 域**；所有 21 个 case 预检均为 `pending_evidence`。按主规格，适配器未就绪时这些 case 不能写成通过或跳过，只能作为部署阻断项。

## 4. 每个 case 的断言数与预检状态

| case | 断言数 | 预检状态 |
|---|---:|---|
| `REG-R3-P383-001` | 7 | `pending_evidence` |
| `REG-R3-P383-002` | 5 | `pending_evidence` |
| `REG-R3-P383-003` | 4 | `pending_evidence` |
| `REG-R3-P383-004` | 4 | `pending_evidence` |
| `REG-R3-P383-005` | 3 | `pending_evidence` |
| `REG-R3-P383-006` | 3 | `pending_evidence` |
| `REG-R3-P383-007` | 4 | `pending_evidence` |
| `REG-R3-P383-008` | 4 | `pending_evidence` |
| `REG-R3-P383-009` | 4 | `pending_evidence` |
| `REG-R5-F01` | 9 | `pending_evidence` |
| `REG-R5-F02` | 8 | `pending_evidence` |
| `REG-R5-F03` | 8 | `pending_evidence` |
| `REG-R5-F04` | 9 | `pending_evidence` |
| `REG-R5-F05` | 8 | `pending_evidence` |
| `REG-R5-F06` | 9 | `pending_evidence` |
| `REG-R5-F07` | 8 | `pending_evidence` |
| `REG-R5-F08` | 8 | `pending_evidence` |
| `REG-R5-F09` | 8 | `pending_evidence` |
| `REG-R5-F10` | 9 | `pending_evidence` |
| `REG-R5-F11` | 7 | `pending_evidence` |
| `REG-R5-F12` | 7 | `pending_evidence` |

逐条字段（`assertion_id / target / path / op / expected / evidence_required / p0_pattern_classes / assertion_hash / evidence_source / evidence_status / compile_result / compile_errors`）见 `ASSERTION-COMPILE-DRYRUN-v0.json`。

## 5. 冻结前仍需确认

1. 证据适配器与 `FaultLedger` 落地顺序：先 `response/trace/metrics/task_state` 还是先 `FaultLedger`；
2. `ai_chat_logs.turn_id` 适配器写入失败时，门禁 `gate_infra_status=FAIL` 与生产 critical 日志的验收样例；
3. 变体 v1 的排期：v0 明确不含变体，因子枚举表已冻结；v1 每类故障 2–3 个变体，先不铺全组合；
4. 以上完成后才能把状态从“冻结候选”改为真正冻结，再接最小 CI（L1 全量 + L2 种子 + L3 关键故障）与部署前门禁。