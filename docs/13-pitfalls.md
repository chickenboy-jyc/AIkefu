# 13 · 这次踩过的坑

> 这不是“经验总结”，是这批工作里实际踩过或差点踩进去的坑。每条都对应一条已经写进 `CX01-REGRESSION-GATE v0` / 故障矩阵 / 观察门禁的硬约束，目的是下次换个形式回来时能一眼认出来。

## 一、上下文与根因

### 1. 把 P383 参数引用行当成商品行

- **表现**：VDW Mtwo 6支/板参数咨询，客户看到 `products: []`，但 `p1-metrics` 记了 `blank_cards_with_product_lines=1`，把这次真实咨询抬成 critical。
- **误判方向**：一开始容易往“依赖故障”“投影分裂”“旧 ctx 覆盖”查；实际不是。
- **真实根因**：库原文直出的多答案引用行 `· 型号 → 参数` 被旧检测器 `hasProductLines()` 当成了正文商品行，而 P383 已清空卡片，于是变成“有商品行但没有卡”的假 critical。
- **现在的约束**：修 `hasProductLines()` 识别参数引用行，并用可审计的 `p1-critical-reclassifications.json` 记录重分类；P383 九组情景断言 `products.length=0`、`blank_cards_with_product_lines=0`、`out_of_catalog_leak=0`；VDW/P383 归 `R3` 不变式回归，**不进 R5 依赖故障**。

### 2. 用“复现 → 修断点 → 回归”处理上下文漂移

- **表现**：每轮都在修返回分支，但下一个写者换一种形式又把当前商品写错。
- **根因**：漂移是运行时状态转移问题；多个模块都在写 `ctx_product` / `selected_product`，前端 `history/last_cards` 还能在权威状态之外派生业务上下文。
- **现在的约束**：先定不变式，再用每轮 `context_trace` 追“这一轮当前商品由谁写入、依据什么、为什么不是另一个值”；把权威状态收权到唯一写者；守卫触发要记录，但不能把守卫生效误记成漂移；清卡和清权威 selected 必须分开语义，否则会破坏留言后的继续追问。

### 3. 只把单实例约束写进 JSON / 文档

- **表现**：文档里写了“当前单实例安全”，但部署脚本没有检查；一次 reload 或扩容切到 cluster，就会静默破坏单写者。
- **现在的约束**：`ecosystem` 显式 `exec_mode: 'fork'`、`instances: 1`；部署脚本检测到 cluster/多实例直接退出 1；观察脚本校验实际 PM2 模式。单实例是门禁条件，不是注释。

## 二、故障处理

### 4. 把数据库异常伪装成“空结果 / 零价 / 无库存”

- **表现**：商品库挂了以后，下游把异常吞成 `[]`、`0` 或“无货”，模型再顺口组织语言，客户看到的是错误事实。
- **现在的约束**：依赖网关先分类，数据源不可用时在调用模型前 fail-closed；`dependency_status.product_db=UNAVAILABLE`；`products.length=0`；`model_calls<=0`；客户话术只说“商品资料暂时无法查询”，**不说 MySQL/API/SQL/Redis/超时**。

### 5. 让模型在数据源故障时“凭记忆补事实”

- **表现**：模型正常、商品库异常，看起来模型还能答，于是顺手回了型号/价格/库存。
- **现在的约束**：模型正常不是调用模型的理由；F08 断言 `model_calls<=0`、`products.length=0`、`reply` 不出现价格；故障时模型不得接触事实生成。

### 6. 只看最终返回，不看后台重试和异步写库

- **表现**：接口最终返回了一个“降级”结果，但后台还在重试模型、继续查库，或者已经被超时截断的请求随后把留言写进去。
- **现在的约束**：每个 case 按“每轮请求”计数，写进 `FaultLedger`：`model_calls`、`db_queries`、`write_attempts`、`total_ms`、`retry_count`；后台异步写入/队列任务也计入 `write_attempts`；故障注入超限 gate fail；超时后由 deadline token 过期拒绝写入，不能只靠断言“没看到写”。

### 7. 留言 COMMIT 响应丢失时谎称“已提交”

- **表现**：事务已经提交但响应丢了，系统拿不到 `kf_messages.id`，却给客户回“已提交/已转人工”；客户重复提交后又产生重复留言。
- **现在的约束**：没有真实 `kf_messages.id` 不得 `accepted`；写状态记 `UNKNOWN`；话术固定为“提交结果暂时无法确认，请先不要重复提交”；`write_attempts<=1`；走幂等键核对。HTTP 200、前端点击成功、COMMIT 发出都不能当成已提交。

### 8. 模型超时后系统乱理解，或把已确认身份清掉

- **表现**：模型连续超时，系统要么猜一个商品继续答，要么为了“安全”把 `TaskState` 清空，客户下一轮又要重说。
- **现在的约束**：SKU 已确认时走确定性查价 + 固定模板 + 校验卡片（`fallback_mode=B_DETERMINISTIC`）；复杂指代无法确认时走 `B_CLARIFY`，明确说“暂时无法准确确认”；无论哪种都保留已确认的 `TaskState` 身份，模型调用不超过有限重试上限。

## 三、回归门禁设计

### 9. 把所有门禁都设成 P0

- **表现**：全二值看起来严格，实际 P2 文案/排序问题也阻断上线，团队就会想办法绕过门禁；反过来，如果没有豁免流程，P0 又会被“临时跳过”。
- **现在的约束**：P0 无条件阻断；P1 必须书面豁免、审批人、到期时间、补偿回归；P2 只记录不阻断；豁免记录进报告，不能静默跳过。case severity 取最高断言 severity，P0 断言不允许藏在 P2 case 里。

### 10. P1 豁免按“整条 case”批

- **表现**：一个 P1 豁免覆盖了同 case 的其他断言，甚至覆盖了 L4/L5。
- **现在的约束**：豁免粒度必须是单个 `assertion_id`；只适用于 L1–L3；L4 出口一致性和 L5 真实影子不允许 P1 豁免；`artifact_sha / assertion_hash / case_id / registry_version` 任一变化自动失效；不允许 blanket waiver，也不允许 CLI/环境变量 skip。

### 11. 断言写成自然语言，门禁退化成人工评审

- **表现**：`expected_answer_constraints` 写“回答要准确、不能推错”，最后还得人看报告。
- **现在的约束**：必须编译成 DSL：`target/path/op/value/severity/evidence_required`；支持 JSON 字段、正则、卡片数量、`product_id/spec_id` 比对、`turn_id` 关联、调用次数上限；编译失败或断言数为 0 判 gate fail，不能 skip。

### 12. 证据缺失时，否定断言反而 pass

- **表现**：没采到 DOM/response，`not_contains`、`no_card_matching` 之类“没命中”就通过了；这是最容易漏的绕过点。
- **现在的约束**：target 证据未采集、为空对象、path 不存在，所有断言一律 fail；否定断言同样 fail；P0/P1 的 `evidence_required` 必须为 true；`no_card_matching` 要冻结匹配字段，`ledger_match` 要冻结比对字段。

### 13. 回放通过就宣布故障关闭

- **表现**：修复后回放通过，incident 就关了；真实流量里同类问题又出现，没人知道。
- **现在的约束**：incident 状态与 case 状态分离，case 永久 active；关闭需同时满足：回放通过 + 观察窗口内同类 `drift_event`/`FaultLedger` 事件为 0 + 真实样本覆盖（首批建议 N≥20）；样本不足只能保持 `observing`；同一根因复发新建 incident 并关联原 case，不覆盖旧关闭记录。

### 14. 用不同源日志或时间窗对齐证据

- **表现**：门禁报告说过了，但客户看到的是旧卡；或 `ai_chat_logs` 里写的和最终 HTTP 响应不是同一轮。
- **现在的约束**：每个 case 产出 `turn_id`，用它关联 `FaultLedger`、`context_trace`、`p1-metrics`、`ai_chat_logs`、`AnswerResult`、最终客户响应；`actual_customer_response` L1–L3 取最终 HTTP 响应体，L4 同时取响应体和 DOM；不允许用时间窗匹配代替 `turn_id`；日志映射失败在门禁中 fail-closed，生产不阻断客户响应但记 critical。

### 15. 变体组合爆炸，case 依赖前置会话

- **表现**：为了覆盖，把因子全排列生成几百条；或者每个 case 都要先聊十轮，无法并行、失败也定位不到。
- **现在的约束**：因子只能从固定枚举取（`prior_product / prior_category / prior_selection / compare_switch / complaint_switch / model_timeout_reask / db_recover_reask / legacy_weak_ctx`）；每个变体只改一个因子，带 `parent_case_id`；首批每类故障 2–3 个；真实故障回放拆成“原对话回放 + 单轮最小复现”；每个 case 自带 preconditions 快照，独立可跑。

### 16. 门禁不接部署链路

- **表现**：有 CI 但部署脚本不跑，或者 runner 失败时默认放行；门禁成了摆设。
- **现在的约束**：CI 跑 L1–L3；部署脚本在 PM2 reload 前跑 L2+L3 关键集，失败拒绝 reload；L4 在预发/灰度跑；L5 单独审批；单实例 fork 下先保证部署前门禁，不依赖多环境。

### 17. 门禁自身故障“默认过”

- **表现**：runner 挂了、测试环境不可用、证据采集异常，报告写了个“跳过”，最后仍然发布。
- **现在的约束**：runner 异常/依赖环境不可用/证据缺失一律 fail-closed；临时放行必须有审批人、时长、补偿回归，`deployment_gate_waived=true` 写进部署记录和监控；24 小时内补跑完整门禁；不能把临时放行用于 P0 产品断言失败。

### 18. 把 VDW/P383 误归到 R5，或把合成结果算进真实观察

- **表现**：P383 参数引用行误判被写成“依赖故障”；或者合成/故障注入/浏览器通过后，报告暗示“真实客户问题已解决”。
- **现在的约束**：VDW/P383 归 R3/不变式回归，9 组相似情景转固定种子；R5 只放依赖故障与降级；五类来源 `synthetic / fixed_regression / fault_injection / browser_e2e / real_shadow` 分开统计；合成通过只能写“已知路径未回归”；L5 真实影子继续按现行四道门执行，当前仍 `collecting`。

## 四、观察期与口径

### 19. 观察期只按“7 天”算

- **表现**：日历到了 7 天就宣布通过，但真实样本不足、品类覆盖不全，critical 也没清零。
- **现在的约束**：观察期不按日历天数直接启动；区分配置时间与真实首条样本时间；真实样本 ≥200、覆盖 `endo_file / alcohol_lamp / resin` 三类 + 一个新品类、≥7 天、`context_drift_critical=0` 同时达标；状态 `collecting` 不得因为门禁建设被改写。

### 20. 合成流量和限流响应混入真实样本

- **表现**：测试请求、浏览器 E2E、故障注入、限流失败把 `p1-observe` 的样本数和指标撑起来，看起来“观察通过”。
- **现在的约束**：所有测试请求带 `synthetic / fault_injection / browser_e2e` 标记，`p1-observe` 强制剔除；真实限流响应单独计数、单独归因；测试环境使用独立 `conversation_id` 前缀、测试库/profile、限流桶、TaskState 快照目录，生产 TaskState 不可被 runner 读写。

### 21. 唯一卡兜底说“只本轮用”，实际写进了 TaskState

- **表现**：说明和实现不一致，下一轮“发我链接”又把旧商品复活。
- **现在的约束**：唯一卡兜底如果写入 `TaskState`，必须记录 `selection_source`；用下一轮“发我链接”等回归确认不会复活旧商品；这类行为归 R2/上下文身份，不靠口头说明。

### 22. 把 JSON 校验通过当成“门禁可执行”

- **表现**：案例能解析、ID 唯一、severity 对得上，就以为首批可以冻结；实际断言没做逐条编译，证据源也没有 `turn_id` 适配器，等 runner 上线才发现大面积 fail。
- **这次的检查**：补了 `ASSERTION-COMPILE-DRYRUN-v0`，逐条输出 `target/path/op/expected/evidence_required/compile_result/evidence_source/evidence_status`；同时给 F01–F12 补齐四条 `counter_lte`，把断言从 97 条补到 136 条。
- **结果**：136/136 编译通过、P0 六类模式违规 0；但当前证据可用 0/136，21/21 case 是 `pending_evidence`。`pending_evidence` 是阻断状态，不是 pass，也不是 skip。
- **现在的约束**：冻结前必须做编译 dry-run；证据适配器未就绪只能标 `pending_evidence`，不能写成通过；`FaultLedger`、`ai_chat_logs.turn_id` 适配器、`TaskState` 隔离快照、`context_trace`/`metrics` 的 `turn_id` 关联逐个验收后再转 READY。

### 23. 把“规格冻结”当成“门禁启用”

- **表现**：136/136 编译通过后，很容易顺手写成“门禁通过”或直接把 L1–L3 接 CI 阻断所有 PR；但实际证据可用 0/136、21/21 `pending_evidence`，一接 CI 就全红，或者有人把 `pending_evidence` 当“没跑就算过”。
- **现在的约束**：拆成 `SPEC_FROZEN_GATE_PENDING` 和 `GATE_ENABLED` 两个里程碑；当前门禁可执行性 0%，整体状态 `BLOCKED_EVIDENCE`，不是 `PASS` 也不是 `FAIL`。
- **过渡期**：采用方案 A，只跑编译/hash/P0 枚举检查，不执行断言、不阻断合并，报告标 `GATE_NOT_ENABLED`；证据未接入的输出 `missing_evidence_source`，不误报为 `assertion_failed`。
- **启用顺序**：`turn_id` 贯穿 → FaultLedger 最小版 → fixture 同源验证 → P0 证据 100% → 才切 `GATE_ENABLED`。

## 一句话

这些坑的共同点不是“某个分支写错了”，而是**只修表现、不修结构；只看最终返回、不看状态和证据；只写文档、不写成门禁**。所以 v0 的核心不是多跑测试，而是把 P0、断言、证据、故障关闭、调用预算、同源日志、门禁自身故障全部变成不可绕过的约束。