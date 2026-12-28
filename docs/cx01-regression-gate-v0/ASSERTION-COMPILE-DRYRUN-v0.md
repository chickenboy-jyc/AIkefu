# CX01 断言编译 dry-run v0

- 生成时间：2026-12-23（2026-12-28 v0 范围调整后重生成）
- 输入：`CASE-REGISTRY-v0.json`（`cx01-gate-registry-v0.2.0`）
- 逐条结果：`ASSERTION-COMPILE-DRYRUN-v0.json`
- 校验脚本：`tools/dryrun-check.mjs`

## 1. 结论

| 指标 | 结果 |
|---|---|
| `gate_status` | `GATE_ENABLED`（v0 范围） |
| `gate_mode` | `GATE_ENABLED` |
| `deployment_decision` | `PENDING`（本 dry-run 只做编译与证据映射；断言执行结论以 `tools/cx01-run.mjs` 为准） |
| case 总数 | 10（`REG-R3-P383-001..009` + `REG-R4-P445-001`） |
| 断言总数 | 47（P0 35 / P1 12） |
| 编译通过 | 47 |
| 编译失败 | 0 |
| 全局错误 | 0 |
| `evidence_required=true` | 47 / 47 |
| 当前证据可用 | 47 / 47（100%） |
| 当前可执行断言 | 47 / 47（可执行性 100%） |
| 当前 `pending_evidence` case | 0 / 10（10 个 case READY） |
| 风险域重复计数 case | 0 |

结论：**CX01 v0 已按可取证范围启用（`GATE_ENABLED`）：10 case / 47 断言编译全部通过，证据可用 47/47、10/10 case 预检 READY、0 pending。** 本 dry-run 只验证断言可编译与证据映射；断言执行由 `tools/cx01-run.mjs` 完成，结果为 10/10 case、47/47 断言 PASS，证据完整率 100%。

**范围边界**：原 22 case / 145 断言是历史冻结规模；其中 12 条 R5 故障注入（F01–F12）因生产尚未实现故障注入与 AnswerAssembler 契约，已移至 `FAULT-CASES-v1.json` 并标 `NOT_IMPLEMENTED_V1`，**不计入 v0、不宣称覆盖**。历史数字（145/145 编译通过、证据可用 9/145、1/22 READY、21/22 pending）仅代表 v0 启用前的过渡状态。

## 2. P0 模式检查

v0 当前 10 条 case 里没有命中六类 P0 模式的断言（原命中项在 R5 故障注入 case 中，已移至 v1）；P0 断言 35 条，`waivable` 恒为 false，六类模式不允许被 P1 豁免覆盖，违规 0。

| class_id | 命中断言数 | 违规（写成 P1/P2） |
|---|---:|---:|
| `P0-PRODUCT-IDENTITY` | 0 | 0 |
| `P0-FALSE-WRITE-ACCEPTED` | 0 | 0 |
| `P0-PRICE-STOCK-FABRICATION` | 0 | 0 |
| `P0-MODEL-FACT-GENERATION` | 0 | 0 |
| `P0-EVIDENCE-SAME-SOURCE` | 0 | 0 |
| `P0-LEGACY-GATE-OVERRIDE` | 0 | 0 |

## 3. 证据源状态

| target | 证据源 | 状态 | 当前可用 | 说明 |
|---|---|---|---|---|
| `response` | 最终 HTTP 响应体 | `captured_in_v0_evidence` | 是（10/10） | 10 条 v0 case 均已采集生产最终响应 |
| `dom` | 浏览器 DOM | `not_applicable_v0` | 否 | v0 无 L4 断言 |
| `ledger` | `FaultLedger`（最小版） | `captured_in_v0_evidence` | 是（10/10） | v0 10 条 case 已采集 `logs/fault-ledger.jsonl`，同 `turn_id` 校验通过 |
| `trace` | `context_trace` | `captured_in_v0_evidence` | 是（10/10） | 已采集 `logs/p1-context-trace.jsonl`，同 `turn_id` |
| `metrics` | `p1_metrics` | `captured_in_v0_evidence` | 是（10/10） | 已采集 `logs/p1-metrics.jsonl`，同 `turn_id` |
| `chat_log` | `ai_chat_logs` | `captured_in_v0_evidence` | 是（10/10） | 已按 `ai_chat_logs.turn_id` 采集 |
| `task_state` | `TaskState` 快照 | `not_required_v0` | 否 | v0 10 条 case 不要求；F01–F12 在 v1、未计入 v0 |

当前 v0 所需证据源（response / trace / metrics / ledger / chat_log）均具备同 `turn_id` 证据：**10 / 10 case READY、47 / 47 断言证据可用**。`dom` 与 `task_state` 不在 v0 范围；不得把 v0 的 47/47 写成故障注入或浏览器出口已覆盖。

## 4. 每个 case 的断言数与预检状态

| case | 断言数 | 预检状态 |
|---|---:|---|
| `REG-R3-P383-001` | 7 | `READY` |
| `REG-R3-P383-002` | 5 | `READY` |
| `REG-R3-P383-003` | 4 | `READY` |
| `REG-R3-P383-004` | 4 | `READY` |
| `REG-R3-P383-005` | 3 | `READY` |
| `REG-R3-P383-006` | 3 | `READY` |
| `REG-R3-P383-007` | 4 | `READY` |
| `REG-R3-P383-008` | 4 | `READY` |
| `REG-R3-P383-009` | 4 | `READY` |
| `REG-R4-P445-001` | 9 | `READY` |

逐条字段（`assertion_id / target / path / op / expected / evidence_required / p0_pattern_classes / assertion_hash / evidence_source / evidence_status / compile_result / compile_errors`）见 `ASSERTION-COMPILE-DRYRUN-v0.json`。

## 5. 启用后的执行与 CI

1. `tools/cx01-run.mjs` 默认扫描 `pilot/` + `evidence/` 证据包，按 registry 的 `status=GATE_ENABLED` 输出门禁状态；全量执行 10 case / 47 断言，当前结果 10/10 PASS、47/47 PASS、证据完整率 100%。
2. 缺证据仍然 fail-closed：`pending_evidence` / `BLOCKED_EVIDENCE` 不写成 pass 或 skip；`GATE_ENABLED` 下存在 pending 时 exit 3 且 `gate_infra_status=FAIL`；P0 不可豁免；runner 不自行翻门禁状态。
3. 自测 `tools/test-cx01-runner.mjs`：16/16 通过（含试点通过、坏回复失败、缺证据 exit 3、缺 path 不误判通过、P0 豁免 exit 2、全量 10 executed/47 PASS）。
4. CI 第 6 道检查：runner 自测 + `tools/cx01-run.mjs` 全量 10 case / 47 断言。
5. 仍未实现、不在 v0 覆盖内：F01–F12 故障注入器、AnswerAssembler 契约、L4 浏览器出口测试、TaskState 隔离快照；这些留给 v1。

## 6. v0 证据包与试点沿革（2026-12-28）

- **P383 9 条（新增生产取证）**：向生产 `POST /v1/ai/guide` 发送 9 条 P383 参数问答评测请求（`x-kf-device: eval-cx01-*`、`x-test-src: eval`），每条取响应头 `x-turn-id`，再按同一 `turn_id` 从 `logs/p1-context-trace.jsonl`、`logs/p1-metrics.jsonl`、`logs/fault-ledger.jsonl`、MySQL `ai_chat_logs` 抓取证据行，脱敏生成 `evidence/REG-R3-P383-001..009.evidence.json`；9 条全部通过 38 条断言。
- **P445 1 条（试点沿革）**：`REG-R4-P445-001` 来源 `real-0002`，输入「不是我要买这个加工单怎么联系」；9 条 `response` 断言（`mode=chat`、有 `feedback_card`、`products.length=0`、reply 含「加工单」「工作人员」，且不含「客服电话」「客服热线」「400-965-6618」「上一轮说过一遍」）。2026-12-24 staging 80 条回放暴露 FAIL，2026-12-28 修复后 staging 与生产 80/80 PASS，并补为 `pilot/REG-R4-P445-001.evidence.json`；旧版单 case runner `tools/run-real-0002-case.mjs` 保留向后兼容。
- **证据组合并**：`tools/cx01-run.mjs` 默认同时加载 `pilot/` 与 `evidence/`，10 条 case 均可复跑；`SHA256SUMS.txt` 在 v0 启用收尾时统一重算。
- **边界**：v0 的 47/47 只覆盖这 10 条有生产同 `turn_id` 证据的 case；不覆盖 F01–F12 故障注入契约，也不代表 L4 浏览器出口或 L5 真实观察门禁已经启用。