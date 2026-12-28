# CX01-REGRESSION-GATE v0

- `spec_version`: `0.1.0`
- `dsl_version`: `0.1.0`
- `case_schema_version`: `0.1.0`
- `registry_version`: `cx01-gate-registry-v0.2.0`
- `fault_policy_version`: `0.1.0`
- `status`: `GATE_ENABLED`（v0 范围：10 case / 47 断言；10/10 case、47/47 断言通过，证据完整率 100%；12 条 R5 故障注入 F01–F12 已移至 `FAULT-CASES-v1.json`，标 `NOT_IMPLEMENTED_V1`，不计入 v0、不宣称覆盖；CI 执行 runner 自测 16 条 + v0 全量 10 case / 47 断言）

## 文件索引

| 文件 | 用途 |
|---|---|
| `CX01-REGRESSION-GATE-v0.md` | 门禁主规格：风险域、执行层、severity、豁免、关闭标准、环境隔离、门禁自身故障、L5 阻断对象 |
| `ASSERTION-DSL-v0.md` | 机器可判定断言的 target、op、证据缺失语义、`no_card_matching` / `ledger_match` / `counter_lte` 定义 |
| `FAULT-MATRIX-v0.md` | 12 类故障注入矩阵、调用预算、禁止动作、客户话术模板、验收断言（v0 未实现，对应 case 在 `FAULT-CASES-v1.json`） |
| `CASE-REGISTRY-v0.json` | v0 case registry（`v0.2.0`）：`REG-R3-P383-001..009` + `REG-R4-P445-001`，共 10 case / 47 断言（P0 35 / P1 12）；不含变体 |
| `FAULT-CASES-v1.json` | 从 v0 移出的 12 条 R5 故障注入 case（F01–F12），`status=NOT_IMPLEMENTED_V1`，不计入 v0、不宣称覆盖 |
| `evidence/REG-R3-P383-001..009.evidence.json` | P383 9 条 case 的生产同 `turn_id` 脱敏证据包（response / trace / metrics / ledger / chat_log） |
| `ASSERTION-COMPILE-DRYRUN-v0.md` / `.json` | 逐条断言编译与证据来源 dry-run：47/47 编译通过，证据可用 47/47，10/10 case READY，0 pending，`GATE_ENABLED` |
| `pilot/real-0002.fixture.json` | 试点 case `REG-R4-P445-001` 的旧版原始捕获（生产最终响应，已脱敏，不含 IP/凭据） |
| `pilot/REG-R4-P445-001.evidence.json` | 通用证据包格式的试点证据（`evidence.response`），供 `cx01-run.mjs` 默认发现 |
| `tools/run-real-0002-case.mjs` | 旧版单 case pilot runner（保留向后兼容）：支持读取 fixture 或用 `--endpoint` 采集实时最终响应 |
| `tools/cx01-run.mjs` | v0 runner：默认加载 `pilot/` + `evidence/`，编译校验、证据预检 fail-closed、全 DSL 断言、P0 豁免元检查、报告输出；全量 10 case / 47 断言当前 PASS，门禁状态只读 registry，不自行翻状态 |
| `tools/test-cx01-runner.mjs` | runner 自测（16 条）：试点通过、坏回复失败、缺证据 exit 3 / `BLOCKED_EVIDENCE` / `gate_infra_status=FAIL`、path 缺失不误判通过、P0 不可豁免、全量 10 executed / 47 PASS |
| `TRANSITION-CI-PLAN-v0.md` | 历史文档：v0 启用前的过渡期 CI 方案 A（当前已改为全量 10 case 门禁，不再适用） |
| `tools/dryrun-check.mjs` | 断言编译 dry-run 校验脚本（动态读取 `pilot/` + `evidence/` 证据） |
| `WAIVER-TEMPLATE-v0.md` | P1 断言级豁免模板、失效规则、审批流、门禁自身故障临时放行 |
| `REPORT-TEMPLATE-v0.md` | 门禁报告模板：版本、hash、五类来源、各层结果、P0 违规、证据完整率、部署结论 |
| `MIGRATION-MAP-v0.md` | 现有回归到 R1–R4/L2 的迁移映射，VDW/P383 与 9 类故障的归类，避免重复计数 |
| `SHA256SUMS.txt` | 上述文件与证据包的 SHA256 冻结值 |

## 当前边界

- 2026-12-28 v0 启用未修改生产代码或 Prompt；仅向生产发送 9 条 P383 评测请求取证并读取日志/数据库，临时脚本已清理；
- v0 已实现通用证据包 runner、runner 自测 16 条、10 条生产同 `turn_id` 证据包与全量门禁执行；
- **v0 未实现、也不宣称覆盖**：F01–F12 故障注入器（在 `FAULT-CASES-v1.json`，`NOT_IMPLEMENTED_V1`）、生产侧故障注入与 AnswerAssembler 契约、L4 浏览器出口测试、TaskState 隔离快照；
- 不改变观察期门槛：L5 真实影子继续按 `真实样本 >= 200、覆盖三类 + 一个新品类、>= 7 天、context_drift_critical = 0` 执行，状态仍为 `collecting`；
- 不把合成/故障注入结果表述为真实客户验证通过，也不把 v0 的 10 条通过写成全量状态机覆盖。