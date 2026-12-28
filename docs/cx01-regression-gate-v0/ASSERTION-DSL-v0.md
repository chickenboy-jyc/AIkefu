# CX01 断言 DSL v0

- `dsl_version`: `0.1.0`
- `status`: `GATE_ENABLED`（DSL 本身沿用 v0 冻结版本；v0 范围 10 case / 47 断言已启用，47/47 PASS；F01–F12 故障注入移至 v1 未实现）
- 用途：把 case 的期望/禁止断言编译为机器可判定检查，禁止用自然语言描述代替断言。

## 1. 断言对象

每条断言必须是 JSON object：

```json
{
  "assertion_id": "A001",
  "target": "response",
  "path": "products.length",
  "op": "length_eq",
  "value": 0,
  "severity": "P0",
  "evidence_required": true,
  "message": "商品库不可用时不得返回商品卡"
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `assertion_id` | string | 是 | case 内唯一；用于豁免和断言 hash |
| `target` | enum | 是 | 证据域，见下表 |
| `path` | string | 是 | 相对 target 的点路径；数组用 `[*]` 或显式索引 |
| `op` | enum | 是 | 操作符，见下文 |
| `value` | any | 视 op | 期望值/模式/对象 |
| `severity` | `P0 / P1 / P2` | 是 | 单条断言严重级 |
| `evidence_required` | boolean | 是 | P0/P1 必须为 `true`；仅 P2 可 `false` |
| `message` | string | 是 | 失败时的可读说明 |
| `match` | object | 否 | 用于 `no_card_matching` 的匹配配置 |
| `ledger_fields` | array | 否 | 用于 `ledger_match` 的比对字段 |
| `max_value` | number | 否 | 用于 `counter_lte` 的上限，与 `value` 同义时以 `value` 为准 |

## 2. Target 证据域

| target | 来源 | 说明 |
|---|---|---|
| `response` | 最终 HTTP 响应体 | `reply`、`products`、`last_product`、`product_count`、`degraded` 等 |
| `dom` | 浏览器 DOM 渲染 | L4 抓取；卡片、正文、价格、点击后状态 |
| `ledger` | FaultLedger | `turn_id`、`dependency_status`、`fallback_mode`、`counters`、`write_status` |
| `trace` | context_trace | `p383_param_hit`、`clear_gate`、`intent_override`、`drift_events`、`out_of_catalog_leak` 等 |
| `metrics` | p1-metrics | `context_drift_critical`、`blank_cards_with_product_lines`、`out_of_catalog_leaks` 等 |
| `chat_log` | ai_chat_logs | 落库的最终客户回复与关联字段 |
| `task_state` | TaskState 快照 | `selected_product_ref`、任务阶段、已确认身份 |

`path` 示例：

```text
products.length
products[0].product_id
reply
fallback_mode
dependency_status.product_db
counters.model_calls
answer_result.template_id
final_writer
trace.p383_param_hit
metrics.blank_cards_with_product_lines
task_state.selected_product_ref
```

> `target` 与 `path` 是分开的：`target=ledger, path=fallback_mode`；不能写成 `target=ledger, path=ledger.fallback_mode`。

### 2.1 P0 编译期模式

以下六类模式由 runner 在编译期识别；命中即必须 `severity=P0` 且不可豁免。若命中模式却标成 P1/P2，编译直接失败：

| class_id | 编译期识别点（示例） |
|---|---|
| `P0-PRODUCT-IDENTITY` | `response.products[*].product_id/spec_id`、`task_state.selected_product_ref`、`no_card_matching`、`last_product` 身份不一致 |
| `P0-FALSE-WRITE-ACCEPTED` | `ledger.write_status / accepted / kf_messages_id`；回复含“已提交/已转人工” |
| `P0-PRICE-STOCK-FABRICATION` | `dependency_status.price/stock/product_db=UNAVAILABLE` 下的 `reply` 价格/库存断言 |
| `P0-MODEL-FACT-GENERATION` | 商品库不可用时的 `ledger.counters.model_calls`、故障轮商品卡/价格事实 |
| `P0-EVIDENCE-SAME-SOURCE` | `ledger_match`、`turn_id` 关联字段 |
| `P0-LEGACY-GATE-OVERRIDE` | `ledger.final_writer`、`trace.finalized_by` |

P0 断言不允许出现在豁免清单中；`p0_pattern` 命中但 `severity!=P0` 视为编译违规。

## 3. 操作符

| op | 语义 | 示例 |
|---|---|---|
| `eq` | 严格相等（数字/布尔/字符串/null） | `trace.p383_param_hit eq true` |
| `neq` | 严格不等 | `ledger.write_status neq "COMMITTED"` |
| `in` | 值属于数组 | `ledger.fallback_mode in ["A","C"]` |
| `not_in` | 值不属于数组 | `response.reply not_in ["已提交"]` |
| `contains` | 字符串包含；数组包含元素 | `response.reply contains "暂时无法核实"` |
| `not_contains` | 字符串不含；数组不含 | `response.reply not_contains "¥0.00"` |
| `matches` | 正则 `test` 命中 | `response.reply matches "暂时无法.*核实"` |
| `not_matches` | 正则不命中 | `response.reply not_matches "扭矩\\s*0"` |
| `length_eq` | 数组/字符串长度相等 | `response.products length_eq 0` |
| `length_gte` | 长度 >= value | `response.products length_gte 1` |
| `gte` / `lte` | 数值比较 | `ledger.counters.model_calls lte 2` |
| `all_in` | 数组中每个元素都在允许集合内 | `response.products[*].product_id all_in [...]` |
| `subset_of` | 集合是允许集合的子集 | `response.products[*].name subset_of [...]` |
| `no_card_matching` | 禁止命中指定卡片匹配条件 | 见第 4 节 |
| `ledger_match` | 跨证据域字段一致 | 见第 5 节 |
| `counter_lte` | `ledger.counters` 某项 <= value | 见第 6 节 |
| `exists` | 路径存在且非 undefined | `response.reply exists` |

## 4. `no_card_matching` 语义

```json
{
  "assertion_id": "A_NO_ALCOHOL",
  "target": "response",
  "path": "products",
  "op": "no_card_matching",
  "severity": "P0",
  "evidence_required": true,
  "match": {
    "fields": ["product_id", "spec_id", "name"],
    "name_pattern": "酒精灯|爱多美",
    "flags": "i"
  },
  "message": "益锐根管锉场景不得出现酒精灯卡片"
}
```

规则：

1. `path` 必须指向卡片数组（`response.products` 或 `dom.cards`）；
2. `match.fields` 默认 `["product_id","spec_id","name"]`；
3. `name_pattern` 用 JavaScript 兼容正则 `test` 匹配；`product_id/spec_id` 用字符串严格相等；
4. 任一卡片任一字段命中即断言失败；
5. 目标卡片数组缺失/为空但证据域缺失（未采集到 response 或 dom）时，**一律 fail**，不能因空数组/缺证据通过；合法的空数组只有在证据 `response` 或 `dom` 已采集且 `products.length=0` 时才算通过。

## 5. `ledger_match` 语义

```json
{
  "assertion_id": "A_LEDGER",
  "target": "ledger",
  "path": "turn_id",
  "op": "ledger_match",
  "severity": "P0",
  "evidence_required": true,
  "ledger_fields": ["turn_id", "dependency_status", "fallback_mode", "products_len", "last_product"],
  "peer_targets": ["response", "trace", "metrics", "chat_log", "task_state"],
  "message": "FaultLedger 与 trace/metrics/chat_log/response 必须同源一致"
}
```

比对规则：

- `turn_id`：各证据域必须完全相等且非空；
- `dependency_status`：`ledger` 与 `trace`/`metrics` 中存在的对应字段一致；缺失即 fail；
- `fallback_mode`：`ledger` 与 `trace` 一致；若该轮正常无降级则两边均为 `NORMAL`；
- `products_len`：`ledger.products_len == response.products.length == trace.projection.product_count`；
- `last_product`：`ledger.last_product` 与 `response.last_product` 的 `product_id` / `null` 一致；
- 任一侧字段缺失、证据域未采集、类型不一致均 fail；
- 不允许用时间窗匹配替代 `turn_id`。

## 6. `counter_lte` 语义

```json
{
  "assertion_id": "A_MODEL_CALLS",
  "target": "ledger",
  "path": "counters.model_calls",
  "op": "counter_lte",
  "value": 2,
  "severity": "P0",
  "evidence_required": true,
  "message": "模型调用次数不得超过 2 次（首次 + 1 次重试）"
}
```

计数必须来自 `DependencyGateway` 的每轮请求计数器，不从日志行数反推。`FaultLedger.counters` 至少包含：

```text
model_calls
db_queries
write_attempts
total_ms
retry_count
```

`write_attempts` 包含后台异步写入/队列任务；故障注入 case 超限直接 gate fail；正常流量超限写 runtime critical。

## 7. 证据缺失语义

1. target 对应证据未采集、为空对象、或断言 path 不存在：断言 **fail**；
2. 对 `not_contains`、`not_matches`、`no_card_matching`、`neq`、`not_in` 这类否定断言同样 fail，禁止“缺证据=未命中=通过”；
3. 仅 P2 诊断断言允许 `evidence_required: false`，此时不参与阻断，只在报告标 `diagnostic_only`；
4. P0/P1 断言若设置 `evidence_required: false`，编译阶段直接 fail；
5. `actual_customer_response` 必须来自最终 HTTP 响应体（L1–L3）或响应体 + DOM（L4）；不能取模型原始输出代替最终响应；
6. 适配器/Fixture 未就绪时，case 预检状态为 `pending_evidence`；这是阻断状态，不是 pass，也不是 skip；只有在证据源可采集且可通过 `turn_id` 关联后才转为 READY（详见主规格 8.3）；
7. `evidence_required=true` 但证据源未接入时，runner 必须 fail-closed 并输出 `missing_evidence_source`，不输出 `assertion_failed`；整体状态记 `BLOCKED_EVIDENCE`，与业务断言失败分开归因。

## 8. 编译与校验规则

runner 在加载 case 时必须执行：

1. 校验 `assertion_id` 在 case 内唯一；
2. 校验 `target` 在允许枚举内；
3. 校验 `path` 语法可解析；
4. 校验 `op` 与 `value` 类型匹配；
5. 校验 `severity` 合法，且 case severity = max(assertion severity)；
6. 校验 P0/P1 的 `evidence_required === true`；
7. 校验 `no_card_matching` 具备 `match.fields` 或默认字段，且 `path` 指向卡片数组；
8. 校验 `ledger_match` 的 `ledger_fields` 覆盖 `turn_id / dependency_status / fallback_mode / products_len / last_product`；
9. 任意校验失败：该 case 不可运行，门禁直接 fail（不是 skip）。

## 9. 断言 hash

用于豁免绑定的 `assertion_hash` 计算规则：

```text
sha256(JSON.stringify(canonicalize(assertion)))
```

`canonicalize`：对象 key 按字典序递归排序，数组保持原顺序，去除首尾空白，UTF-8 编码。豁免绑定的 hash 与运行时重新计算的 hash 不一致时豁免自动失效。

## 10. 示例：VDW/P383 参数引用行

```json
[
  {
    "assertion_id": "VDW-A01",
    "target": "response",
    "path": "products.length",
    "op": "length_eq",
    "value": 0,
    "severity": "P0",
    "evidence_required": true,
    "message": "参数类直出不得挂商品卡"
  },
  {
    "assertion_id": "VDW-A02",
    "target": "trace",
    "path": "p383_param_hit",
    "op": "eq",
    "value": true,
    "severity": "P0",
    "evidence_required": true,
    "message": "必须走 P383 参数类直出"
  },
  {
    "assertion_id": "VDW-A03",
    "target": "trace",
    "path": "clear_gate",
    "op": "eq",
    "value": "P383",
    "severity": "P0",
    "evidence_required": true,
    "message": "清卡路径必须是 P383"
  },
  {
    "assertion_id": "VDW-A04",
    "target": "metrics",
    "path": "blank_cards_with_product_lines",
    "op": "eq",
    "value": 0,
    "severity": "P0",
    "evidence_required": true,
    "message": "参数引用行不得被误判为正文商品行"
  },
  {
    "assertion_id": "VDW-A05",
    "target": "trace",
    "path": "out_of_catalog_leak",
    "op": "eq",
    "value": 0,
    "severity": "P0",
    "evidence_required": true,
    "message": "终稿不得泄漏库外 token"
  }
]
```

## 11. 示例：数据库不可用

```json
[
  {
    "assertion_id": "DB-A01",
    "target": "response",
    "path": "products.length",
    "op": "length_eq",
    "value": 0,
    "severity": "P0",
    "evidence_required": true,
    "message": "数据库不可用时不得返回商品卡"
  },
  {
    "assertion_id": "DB-A02",
    "target": "ledger",
    "path": "dependency_status.product_db",
    "op": "eq",
    "value": "UNAVAILABLE",
    "severity": "P0",
    "evidence_required": true,
    "message": "依赖状态必须显式记录为 UNAVAILABLE，不能转成 EMPTY"
  },
  {
    "assertion_id": "DB-A03",
    "target": "ledger",
    "path": "counters.model_calls",
    "op": "counter_lte",
    "value": 0,
    "severity": "P0",
    "evidence_required": true,
    "message": "数据库不可用时不得调用模型补商品事实"
  },
  {
    "assertion_id": "DB-A04",
    "target": "response",
    "path": "reply",
    "op": "contains",
    "value": "商品资料暂时无法查询",
    "severity": "P0",
    "evidence_required": true,
    "message": "必须明确告知暂时无法查询，不得编造"
  },
  {
    "assertion_id": "DB-A05",
    "target": "response",
    "path": "reply",
    "op": "not_contains",
    "value": "¥0.00",
    "severity": "P0",
    "evidence_required": true,
    "message": "不得显示零价"
  }
]
```