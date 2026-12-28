# CX01 断言编译 dry-run v0

- 生成时间：2026-12-23（2026-12-28 补入试点 case 后重生成）
- 输入：`CASE-REGISTRY-v0.json`（`cx01-gate-registry-v0.1.1`）
- 逐条结果：`ASSERTION-COMPILE-DRYRUN-v0.json`
- 校验脚本：`tools/dryrun-check.mjs`

## 1. 结论

| 指标 | 结果 |
|---|---|
| `gate_status` | `SPEC_FROZEN_GATE_PENDING` |
| `gate_mode` | `GATE_NOT_ENABLED` |
| `deployment_decision` | `NOT_APPLIED` |
| case 总数 | 22（原 21 + 试点 1） |
| 断言总数 | 145（P0 130 / P1 15） |
| 编译通过 | 145 |
| 编译失败 | 0 |
| 全局错误 | 0 |
| `evidence_required=true` | 145 / 145 |
| 当前证据可用 | 9 / 145（仅 `REG-R4-P445-001` 的 response 断言） |
| 当前可执行断言 | 9 / 145（可执行性 6.21%） |
| 当前 `pending_evidence` case | 21 / 22（1 个试点 case READY） |
| 风险域重复计数 case | 0 |

结论：**规格已冻结，但门禁仍未启用。格式与 DSL 编译层面 145/145 通过；证据可用 9/145、21/22 case 仍为 `pending_evidence`；整体状态仍是 `SPEC_FROZEN_GATE_PENDING` / `BLOCKED_EVIDENCE`，不是门禁通过。** 2026-12-28 补入真实故障试点 case `REG-R4-P445-001`（`real-0002`），并实现只跑该 case 的 response 断言 runner；它在采集到的生产最终响应上 9/9 通过，但这只证明「第一条 case 可执行」，不代表 CX01 v0 全量门禁已启用。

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
| `response` | 最终 HTTP 响应体 | `partial_pilot_ready` | 仅试点 1 个 case | `REG-R4-P445-001` 已有可执行 pilot runner；其余 case 仍需 runner 接入 |
| `dom` | 浏览器 DOM | `not_applicable_v0` | 否 | v0 registry 无 L4 断言 |
| `ledger` | `FaultLedger` | `pending_implementation` | 否 | FaultLedger 尚未实现，需先落适配器 |
| `trace` | `context_trace` | `existing_pending_runner_capture` | 否 | 需 runner 采集并带 `turn_id` |
| `metrics` | `p1-metrics` | `existing_pending_runner_capture` | 否 | 需 runner 采集并带 `turn_id` |
| `chat_log` | `ai_chat_logs` | `pending_turn_id_adapter` | 否 | 当前日志写入点未见 `turn_id` 字段 |
| `task_state` | `TaskState` 快照 | `pending_runner_snapshot` | 否 | 需隔离快照目录 |

当前已确认具备 `turn_id` 同源关联的证据源：**0 / 7 域**；21 / 22 个 case 预检仍为 `pending_evidence`，仅 `REG-R4-P445-001` 通过 pilot runner 的最终响应 fixture 预检为 `READY`。按主规格，其余适配器未就绪时这些 case 不能写成通过或跳过，只能作为部署阻断项。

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
| `REG-R4-P445-001` | 9 | `READY`（仅 response 断言，试点 runner） |

逐条字段（`assertion_id / target / path / op / expected / evidence_required / p0_pattern_classes / assertion_hash / evidence_source / evidence_status / compile_result / compile_errors`）见 `ASSERTION-COMPILE-DRYRUN-v0.json`。

## 5. 启用前仍需完成（冻结 ≠ 启用）

1. 先补 `turn_id` 贯穿：`ai_chat_logs`、`context_trace`、`p1-metrics`、`FaultLedger` 四个出口同一轮同一 `turn_id`；
2. 再实现 `FaultLedger` 最小版（`turn_id / dependency_status / fallback_mode / AnswerResult 摘要 / actual_customer_response 摘要`）；
3. 再做 fixture 同源验证，逐项把 `evidence_available` 从 9/145 起步提升（先复制 `REG-R4-P445-001` 的 pilot runner 模式，再补其余 case）；
4. P0 断言证据可得率 100%、F01–F12 有 FaultLedger 证据、fixture 同源通过后，才从 `SPEC_FROZEN_GATE_PENDING` 切到 `GATE_ENABLED`；
5. 过渡期 CI 采用方案 A（`TRANSITION-CI-PLAN-v0.md`）：只跑编译/hash/P0 枚举检查，不阻断合并，报告标 `GATE_NOT_ENABLED`。

## 6. 首个试点 case（2026-12-28）

- case：`REG-R4-P445-001`，来源 `real-0002`，输入「不是我要买这个加工单怎么联系」。
- 断言：9 条 `response` 断言——`mode=chat`、有 `feedback_card`、`products.length=0`、reply 含「加工单」「工作人员」，且不含「客服电话」「客服热线」「400-965-6618」「上一轮说过一遍」。
- runner：通用 runner `tools/cx01-run.mjs --case REG-R4-P445-001`（默认读取 `pilot/REG-R4-P445-001.evidence.json`；也可用 `--fixture` 指向单 case 证据包/旧版响应 fixture）；旧版单 case runner `tools/run-real-0002-case.mjs` 保留向后兼容。
- 证据：`pilot/REG-R4-P445-001.evidence.json` 与旧版 `pilot/real-0002.fixture.json` 为 2026-12-28 生产最终响应；staging 与生产 80 条真实会话评测均 80/80 PASS，`real-0002` 已从 FAIL 转为 PASS。
- 自测：`tools/test-cx01-runner.mjs` 14/14 通过（覆盖试点通过、坏回复失败、缺证据 `BLOCKED_EVIDENCE`、path 缺失不误判通过、P0 不可豁免、全量 1 executed / 21 pending）；CI 增加 runner 自测 + 试点 case 两步，仍不执行其余 21 case。
- 边界：这只是 1 条试点 case 的可执行闭环；原 21 条 case 仍 `pending_evidence`，CX01 整体门禁仍未启用。