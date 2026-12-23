# CX01-REGRESSION-GATE v0

- `spec_version`: `0.1.0`
- `dsl_version`: `0.1.0`
- `case_schema_version`: `0.1.0`
- `registry_version`: `cx01-gate-registry-v0.1.0`
- `fault_policy_version`: `0.1.0`
- `status`: `SPEC_FROZEN_GATE_PENDING`（规格已冻结；门禁未启用；当前证据可用 0/136，21/21 case 为 `pending_evidence`，可执行性 0%；本轮不修改生产代码/Prompt，不实现 runner）

## 文件索引

| 文件 | 用途 |
|---|---|
| `CX01-REGRESSION-GATE-v0.md` | 门禁主规格：风险域、执行层、severity、豁免、关闭标准、环境隔离、门禁自身故障、L5 阻断对象 |
| `ASSERTION-DSL-v0.md` | 机器可判定断言的 target、op、证据缺失语义、`no_card_matching` / `ledger_match` / `counter_lte` 定义 |
| `FAULT-MATRIX-v0.md` | 12 类故障注入矩阵、调用预算、禁止动作、客户话术模板、验收断言 |
| `CASE-REGISTRY-v0.json` | 首批 case registry：VDW/P383 9 条基础种子 + R5 故障 12 条基础种子，共 21 case / 136 断言；不含变体 |
| `ASSERTION-COMPILE-DRYRUN-v0.md` / `.json` | 逐条断言编译与证据来源 dry-run：136/136 编译通过，当前 21/21 case `pending_evidence`、可执行性 0% |
| `TRANSITION-CI-PLAN-v0.md` | 过渡期 CI 方案 A：只跑编译/hash/P0 枚举完整性检查，不执行断言、不阻断合并，报告标 `GATE_NOT_ENABLED` |
| `tools/dryrun-check.mjs` | 断言编译 dry-run 校验脚本 |
| `WAIVER-TEMPLATE-v0.md` | P1 断言级豁免模板、失效规则、审批流、门禁自身故障临时放行 |
| `REPORT-TEMPLATE-v0.md` | 门禁报告模板：版本、hash、五类来源、各层结果、P0 违规、证据完整率、部署结论 |
| `MIGRATION-MAP-v0.md` | 现有回归到 R1–R4/L2 的迁移映射，VDW/P383 与 9 类故障的归类，避免重复计数 |
| `SHA256SUMS.txt` | 上述文件的 SHA256 冻结值 |

## 本轮明确未做

- 不修改生产代码或 Prompt；
- 不实现 runner、故障注入器或浏览器测试；
- 不改变观察期门槛：L5 真实影子继续按 `真实样本 >= 200、覆盖三类 + 一个新品类、>= 7 天、context_drift_critical = 0` 执行，状态仍为 `collecting`；
- 不把合成/故障注入结果表述为真实客户验证通过。