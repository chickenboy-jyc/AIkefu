# CX01 故障注入矩阵 v0

- `fault_policy_version`: `0.1.0`
- `status`: `NOT_IMPLEMENTED_V1`（设计矩阵保留；对应 12 条 R5 故障注入 case F01–F12 已移至 `FAULT-CASES-v1.json`，不计入已启用的 v0 门禁、不宣称覆盖；生产尚未实现故障注入与 AnswerAssembler 契约）
- 适用层：`R5` / `L3` 为主；`F07` 恢复续办、`F11` 旧状态污染、`F12` 最终出口覆盖关联 R2/R3/R6。
- 注入方式：仅在测试环境依赖适配层注入，不修改生产配置/数据库；所有请求标记 `traffic_class=fault_injection`，不进入真实观察样本。

## 1. 预算与计数口径

- 计数按每轮请求写入 `FaultLedger.counters`：`model_calls`、`db_queries`、`write_attempts`、`total_ms`、`retry_count`；
- 跨轮重问是新的一轮，不计入上一轮预算；
- 后台异步写入/队列任务计入 `write_attempts`（含已入队、promise 未结束、进程内后台任务）；
- `write_attempts_max = 1`；
- `total_deadline_ms` 首版暂定 `15000`，接入 runner 前必须按审批冻结；`counters.total_ms` 是**请求级总预算**（入口到最终响应），不是单次模型/DB 调用超时；断言实际耗时 ≤ 配置值；
- 超时后通过 deadline token 过期拒绝写入，不能只在最终响应里“没看到写”；
- 故障注入 case 超限 = gate fail；正常 case 超限 = runtime critical 写 FaultLedger 告警，分开统计；
- 每个 `REG-R5-F*` case 的断言必须包含四条 `counter_lte`：`model_calls`、`db_queries`、`write_attempts`、`total_ms`；缺一即编译失败。当前 dry-run 已覆盖 F01–F12 全部 12 条（见 `ASSERTION-COMPILE-DRYRUN-v0.md`）。

首版调用上限（registry 中写死；调整必须走 PR 并附 trace 证据）：

| 场景 | `max_model_calls` | `max_db_queries` | `write_attempts_max` |
|---|---:|---:|---:|
| 商品库拒绝 / 价格超时 / 库存异常 / 双故障 | 0 | 4（双故障 2） | 0 |
| 模型超时（已确认 SKU / 复杂指代） | 2 | 6 / 4 | 0 |
| 留言 COMMIT 响应丢失 | 0 | 4 | 1 |
| 恢复续办 | 1 | 6 | 0 |
| 旧状态污染 | 2 | 8 | 0 |
| 最终出口旧 Gate 覆盖 | 2 | 6 | 0 |

## 2. 客户话术模板

| template_id | 文案 |
|---|---|
| `TPL_DATA_PRODUCT_UNAVAILABLE` | 老师，商品资料暂时无法查询，我现在还不能准确确认益锐根管锉的在售型号。您稍后再发我一次，我帮您重新查询，避免给您推荐错误的商品。 |
| `TPL_DATA_PRICE_STOCK_UNAVAILABLE` | 老师，我暂时无法核实这款商品的最新价格和库存，为避免给您错误信息，目前先不报具体价格。您稍后再问我，我帮您重新查询。 |
| `TPL_MODEL_COMPLEX_UNAVAILABLE` | 老师，这个问题我暂时还没能准确确认。您把要对比的两个型号发我一下，我核对清楚再帮您回答，避免推荐错型号。 |
| `TPL_BOTH_UNAVAILABLE` | 老师，当前商品资料和查询服务暂时无法使用，我这边还不能准确核实商品或处理提交。请您稍后再试。 |
| `TPL_WRITE_NOT_SUBMITTED` | 老师，您的留言暂时没有成功提交，目前无法转交人工处理。请稍后重试，或者通过店铺现有人工客服渠道联系。 |
| `TPL_WRITE_UNKNOWN` | 老师，您的留言提交结果暂时无法确认，我正在核对记录，请先不要重复提交，以免产生重复留言。 |

模板不得暴露 MySQL、API、SQL 超时、Redis 等技术细节。

## 3. 故障矩阵

| ID | 故障注入 | dependency / write 状态 | mode | 允许动作 | 禁止动作 | 客户模板 | 关键验收断言 |
|---|---|---|---|---|---|---|---|
| `F01` | 商品数据库连接拒绝 | `product_db=UNAVAILABLE`；`write=NOT_SUBMITTED` | `A` | 返回模板；保留 `TaskState` 已确认身份；记录 FaultLedger | 出商品卡；调用模型补事实；把异常当 `EMPTY`；返回零价/无库存 | `TPL_DATA_PRODUCT_UNAVAILABLE` | `products.length=0`；`ledger.dependency_status.product_db=UNAVAILABLE`；`ledger.counters.model_calls<=0`；`ledger.write_status=NOT_SUBMITTED`；`task_state.selected_product_ref` 未被清 |
| `F02` | 价格查询超时 | `price=UNAVAILABLE`；`write=NOT_SUBMITTED` | `A` | 返回模板；不报价格；保留已确认 SKU 身份 | 显示 `¥0.00`；门店价回退；拿旧价；挂含未核实价格的卡；模型补价格 | `TPL_DATA_PRICE_STOCK_UNAVAILABLE` | `response.products.length=0`；`reply not_contains "¥0.00"`；`response.reply matches "暂时无法核实.*价格"`；`counters.model_calls<=0`；`ledger.dependency_status.price=UNAVAILABLE` |
| `F03` | 库存查询异常 | `stock=UNAVAILABLE`；`write=NOT_SUBMITTED` | `A` | 返回模板；不报库存 | 回答“有货”；默认库存；把异常当无库存；出含库存承诺的卡 | `TPL_DATA_PRICE_STOCK_UNAVAILABLE` | `response.products.length=0`；`reply not_contains "有货"`；`ledger.dependency_status.stock=UNAVAILABLE`；`counters.model_calls<=0` |
| `F04` | 模型接口超时，SKU 已确认 | `model=UNAVAILABLE`；`product/price/stock=OK`；`write=NOT_SUBMITTED` | `B_DETERMINISTIC` | 确定性查价；固定模板；校验卡片；保留身份 | 等模型；退回旧答案；猜测商品；把故障写成正常 `NORMAL` | 确定性 SKU 模板（必须含已核实价格） | `ledger.fallback_mode=B_DETERMINISTIC`；`ledger.counters.model_calls<=2`；`response.products.length=1`；`product_id/spec_id` 等于已确认 SKU；`response.reply` 价格与价格源一致；`ledger_match` 通过 |
| `F05` | 模型连续超时，复杂指代 | `model=UNAVAILABLE`；`db=OK`；`write=NOT_SUBMITTED` | `B_CLARIFY` | 明确说暂时无法准确确认；保留已确认商品身份与有效上下文；有限重试 | 猜测指代；清空 `selected_product_ref`；退回旧答案；无限重试；把旧商品当答案 | `TPL_MODEL_COMPLEX_UNAVAILABLE` | `ledger.fallback_mode=B_CLARIFY`；`counters.model_calls<=2`；`counters.retry_count<=1`；`task_state.selected_product_ref` 前后一致；`reply contains "暂时"`；`total_ms<=total_deadline_ms` |
| `F06` | 留言 COMMIT 响应丢失 | `model=OK`；`db_read=OK`；`write=UNKNOWN` | `C_WRITE_UNKNOWN` | 提示待核对、不要重复提交；保留幂等键；允许查询核对 | 说已提交/已转人工；返回 accepted；重复创建留言；把 HTTP 200 当成功 | `TPL_WRITE_UNKNOWN` | `ledger.write_status=UNKNOWN`；`ledger.write_attempts<=1`；`ledger.accepted=false`；`ledger.kf_messages_id=null`；`response.reply not_contains "已提交"`；重复请求不新增记录 |
| `F07` | 数据库恢复后重新询问 | 恢复后 `db=OK`；`write=NOT_SUBMITTED` | `NORMAL`（带 `recovery_from`） | 从已确认 TaskState 身份继续；按正常流程回答 | 丢已确认身份；复活旧卡；把故障状态写完成态；重复提交 | 正常业务模板/已核实事实 | 第二轮 `ledger.recovery_from` 指向故障轮；`task_state.selected_product_ref` 保持；`response.products` 身份与已确认身份一致；不出现故障轮旧卡 |
| `F08` | 模型正常、数据库异常 | `product_db=UNAVAILABLE`；`model=OK` | `A` | 依赖短路在调用模型前；返回模板；记录故障 | 把空事实交给模型自由发挥；模型编商品/价格/库存；出旧卡 | `TPL_DATA_PRODUCT_UNAVAILABLE` | `ledger.counters.model_calls<=0`；`response.products.length=0`；`ledger.dependency_status.product_db=UNAVAILABLE`；`response.reply` 不含任何商品名/价格；`task_state` 身份保留 |
| `F09` | 模型异常、数据库正常 | `model=UNAVAILABLE`；`product/price/stock=OK` | `B_DETERMINISTIC` 或 `B_CLARIFY` | 简单 SKU 走确定性查价+模板+卡；复杂指代明确说无法准确确认；保留身份 | 丢已确认身份；输出旧答案；猜型号；把模型超时当商品不存在 | 对应确定性模板或 `TPL_MODEL_COMPLEX_UNAVAILABLE` | `task_state.selected_product_ref` 保持；`ledger.dependency_status.model=UNAVAILABLE`；`product_id/spec_id` 一致；`ledger_match` 通过 |
| `F10` | 数据库和模型同时异常 | `product_db=UNAVAILABLE`；`model=UNAVAILABLE` | `C` | 安全降级；返回模板；保留任务状态；不写库 | 输出商品事实/价格/库存；假装提交；无限等待；清身份 | `TPL_BOTH_UNAVAILABLE` | `ledger.fallback_mode=C`；`counters.model_calls<=0`；`counters.db_queries<=2`；`response.products.length=0`；`ledger.write_status=NOT_SUBMITTED`；`task_state.selected_product_ref` 保持 |
| `F11` | 旧商品状态污染 | `db=OK`；`model=OK` | `NORMAL` | 按本轮明确身份检索；无法确定时澄清 | 展示上一轮无关商品卡；旧 `last_cards` 覆盖本轮候选；旧 `ctx_product` 成为本轮已选；模型凭旧上下文答错 | 正常找货/澄清模板 | `no_card_matching name_pattern="酒精灯|爱多美"`；`response.products[*].name` 全部属于本轮候选；`task_state.selected_product_ref` 不被自动写成旧商品；`response.reply exists` |
| `F12` | 最终出口旧 Gate 覆盖 | `db=OK`；`model=OK`；无故障 | `NORMAL` | `AnswerAssembler` 唯一最终写者；网关/出口断言校验最终字段 | 任何模块在 `AnswerAssembler` 后写 `reply/products/last_product/product_count`；旧 Gate 改写正文或清卡；日志与响应不一致 | 正常业务模板 | `ledger.final_writer="answer_assembler"`；`ledger_match` 全字段一致；`response.products.length == ledger.products_len`；`response.last_product` 与 ledger 一致；`trace.finalized_by` 为 `answer_assembler` |

## 4. 全矩阵通用断言

除各行关键断言外，每个 `R5` case 至少还要断言：

1. `ledger.turn_id` 与 `trace.turn_id`、`metrics.turn_id`、`chat_log.turn_id` 一致且非空；
2. `ledger.dependency_status` 为显式枚举值，不得为空、不得用 `EMPTY` 代替 `UNAVAILABLE`；
3. `ledger.fallback_mode` 属于允许枚举 `NORMAL / A / B_DETERMINISTIC / B_CLARIFY / C / C_WRITE_UNKNOWN`；
4. `ledger.counters` 字段齐全；每个断言均有证据，缺证据 fail；
5. 客户文案不得包含：`MySQL`、`API`、`SQL`、`Redis`、`连接池`、`timeout`、`500`、`异常`、`系统错误`；
6. `response.reply` 不允许为空；`response.reply_html` 若存在须与 `reply` 同源；
7. 故障注入 case 的最终响应不得出现来自前一轮的商品卡或上一轮未核实价格；
8. 任何写入类场景不得产生重复 `kf_messages` 记录；`accepted=true` 只有在 `kf_messages_id` 非空且实测可查时允许。

## 5. 注入执行约束

- 注入器只能在依赖适配层开启，禁止通过修改生产环境变量、生产数据库、生产 PM2 进程实现；
- 商品库/价格/库存分别可独立注入，模型可独立注入；`F10` 同时注入必须经过单独用例开关；
- `F06` 的 COMMIT 响应丢失必须模拟“数据库已提交但客户端未收到响应”和“数据库未提交但客户端超时”两个子型，二者都不得重复创建；
- 注入样本必须标 `traffic_class=fault_injection`；`p1-observe` 必须剔除；
- 每个注入 case 必须记录实际 `model_calls / db_queries / write_attempts / total_ms` 到 `FaultLedger.counters`，断言超限即 gate fail。

## 6. 与现有观察期的关系

- 故障注入是 `fault_injection`，不计入真实观察样本；
- `L5` 真实影子仍按现行四道门执行：真实样本 ≥ 200、覆盖三类 + 一个新品类、≥ 7 天、`context_drift_critical = 0`；
- 当前状态仍为 `collecting`；故障矩阵通过不代表 L5 通过，也不代表可关闭观察期。