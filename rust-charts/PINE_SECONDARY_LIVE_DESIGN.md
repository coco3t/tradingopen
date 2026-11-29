# Pine 次级行情实时更新设计

## 状态与范围

本文是待实施设计，不代表次级品种实时订阅已实现。当前 `request.security` 可在执行时获取次级历史，但次级品种变动不会独立触发图表 Pine 重算。内置 MACD 的其他商品输入尚未开放；它还依赖缺数与时间对齐语义的验证。不得把主图行情当成次级品种的替代数据，也不得仅凭历史加载成功宣称实时可用。

2026-11-26 增量：引擎会报告实际访问的次级品种与周期，批执行仅对成功的完整运行返回暂定集合；图表会话在指标结果通过现有身份和代次守卫后保存该集合，删除、隐藏或会话失效时清除。增量或其他不完整结果会使集合不可读取，直到完整执行重新发现。实际 Worker 传输、动态请求全面覆盖、source 身份、历史缓存版本、订阅与重连仍未完成；不得基于此增量启用实时功能。详见 [实施进度](D:/tradingopen/rust-charts/RUST_CHARTING_PARITY_SWARM_PLAN.md)。

范围包括同品种不同周期和其他品种的次级请求、图表会话隔离、交易所和 UDF 数据源、回放以及销毁。以下接口和状态均为提议，具体实现须以测试证明其语义。

## 当前链路与障碍

1. [market-data.ts](D:/tradingopen/packages/pine-engine/src/market-data.ts) 解析请求，主图同品种同周期直接使用主图 K 线；其他请求通过 `loadBars` 或 `externalLoadBars` 获取并校验历史。它对无取消信号的请求缓存 Promise，缓存属于该次 market-data 实例，并没有实时版本或失效接口。
2. [pineExecutionBatch.ts](D:/tradingopen/apps/web/src/services/pineExecutionBatch.ts) 在交易所模式直接注入 `loadPineMarketBars`；UDF 模式注入外部 loader。[pineExecution.worker.ts](D:/tradingopen/apps/web/src/services/pineExecution.worker.ts) 的 `market-request` 通道只承载外部 loader，因此主线程目前无法从交易所 Worker 的历史请求完整发现依赖。legacy 和 Worker 路径也必须具有相同依赖语义。
3. [pineMarketData.ts](D:/tradingopen/apps/web/src/services/pineMarketData.ts) 分页加载并共享缓存：实时页有效期 2 秒，已闭合历史页有效期 5 分钟。现有 TTL 用于历史去重，本身不是实时订阅；若收到 tick 后仍读取旧页，会产生过期结果。非原生周期通过 [market-data.ts](D:/tradingopen/packages/pine-engine/src/market-data.ts) 的 `getPineMarketFetchPlan` 选择原生周期再聚合，不能假定直接订阅请求周期等价。
4. [ws.ts](D:/tradingopen/apps/web/src/services/ws.ts) 按交易所、品种和周期复用订阅，但错误事件只有全局字符串，`subscribeBars` 不提供订阅成功确认或逐订阅错误。[服务端 WS 路由](D:/tradingopen/apps/server/src/routes/ws.ts) 和 [market-hub.ts](D:/tradingopen/apps/server/src/market/market-hub.ts) 也没有提供完整的逐订阅确认与失败契约。断线状态可以观察，但不足以证明某个品种已订阅成功或恢复后无缺口。
5. [udf-pine-source.ts](D:/tradingopen/apps/web/src/chart/udf-pine-source.ts) 只提供私有历史 loader。[udf-datafeed.ts](D:/tradingopen/apps/web/src/chart/udf-datafeed.ts) 将轮询错误报告到数据源级别，只有前柱不可用时调用 reset；[udf-bar-poller.ts](D:/tradingopen/apps/web/src/chart/udf-bar-poller.ts) 内部已有逐监听者错误回调，但当前公开订阅接口没有向 Pine 暴露该能力。异步解析品种和取消也需要归属于图表会话。
6. [RustChartCanvas.tsx](D:/tradingopen/apps/web/src/chart/RustChartCanvas.tsx) 为图表注册 UDF loader 和 Pine 会话；主图数据成功应用后才发布，切换回放边界会替换会话，卸载时注销。[pineStore.ts](D:/tradingopen/apps/web/src/stores/pineStore.ts) 用 generation、会话身份和当前图表上下文校验结果；这些检查尚未管理次级实时依赖。
7. [pineExecutionClient.ts](D:/tradingopen/apps/web/src/services/pineExecutionClient.ts)、[pineBarUpdate.ts](D:/tradingopen/apps/web/src/services/pineBarUpdate.ts) 和 [pinets-adapter.ts](D:/tradingopen/packages/pine-engine/src/pinets-adapter.ts) 支持基于主图柱变化的执行优化。主图不变时次级柱改变不等同于主图尾柱变化，不能直接沿用旧增量状态或旧市场数据缓存。

## 拟定接口与状态

每个图表会话持有数据源身份、generation、回放边界和活动 study 集合。数据源身份必须区分不同 UDF 实例/端点与交易所数据源；不能仅用 symbol 字符串作全局键。依赖键使用规范化的 `(sourceId, exchange 或数据源内品种身份, symbol, canonical timeframe)`，其中 UDF 的解析身份和单位等可能影响数据的字段须纳入身份或由数据源保证唯一。订阅生命周期以图表会话为所有者，底层传输可在正确隔离的前提下引用计数共享。

建议统一 Worker 与 legacy 的次级 loader 协议：每个实际请求携带执行 ID、study ID 和规范化依赖身份，host 返回历史或明确错误，并可取消。执行期间收集每个 study 实际访问的依赖；只在该 study 的结果仍属于当前 generation 且成功提交时，原子替换其依赖集合。动态分支和输入变化须通过新集合差分；失败、取消或过期结果不能意外删除仍在使用的依赖。删除 study 时释放其引用。主图同周期直用主图数据的路径无需另建次级订阅。

会话内每个依赖记录至少包含订阅 token、取消函数、订阅状态、revision 和需重算标记。成功解析或收到异步回调前均检查会话身份、generation 和 token；替换、切品种、周期或数据源、进入/退出回放、注销时取消订阅并使旧回调失效。多个 study 引用同一依赖只需一份会话内订阅，最后一个引用释放时注销。销毁和取消必须幂等。

实时 tick 更新对应依赖的 revision，先使相关历史数据可见地更新或失效，再合并触发重算。重算应取得一致的数据快照，强制重新建立受影响执行状态；若执行期间 revision 再次变化，旧结果不能作为最新结果提交，须排队重算。可对短时间内重复 tick 合并，但不能丢失最后一次更新，也不能让繁忙数据源无限期饿死显示。旧的执行结果、迟到历史响应、旧订阅回调不能覆盖新 revision。

回放时不接收实时 tick 驱动结果；每次步进使用当前边界内历史，过滤尚未完成或超出边界的数据，恢复实时后重新订阅并补齐历史。回放状态按图表会话隔离，不能跨图共享 cutoff。次级历史为空、解析失败、订阅失败或断线须可见并可恢复；不能静默回退主图，也不能把未知连接状态当作实时成功。

## 分阶段实施

1. **统一请求和依赖发现。** 将交易所及 UDF 的 Worker/legacy 次级历史请求统一交给图表绑定的 host source；引入按 study 的实际依赖收集、执行 ID 和取消。验证嵌套、动态请求以及失败和失效结果；不启用实时功能。
2. **建立数据一致性。** 在源级定义按依赖及版本的历史缓存失效或有序合并，处理进行中的旧请求与新 tick 竞态。按实际受影响范围清理，确保共享页不会因一个消费者取消而破坏其他消费者。主图不变时对次级变化强制全量重建，证明最新 revision 才能提交。
3. **补齐订阅契约。** 交易所链路需要可关联依赖的订阅确认、错误、断线和重连补历史；UDF 公开逐订阅错误、reset、取消和恢复语义。验证原生周期是否真的受每个上游支持；非原生周期订阅 fetch plan 的原生周期并使用与历史一致的聚合和时间网格。仅连接状态不能替代逐订阅确认。
4. **会话管理与回放。** 引入依赖引用计数、token、generation 和清理机制；隔离多图、不同源和回放边界，协调订阅建立与历史加载，防止两者之间漏 tick。会话替换和失败路径也须清理。
5. **对齐与产品开放。** 验证缺数、不同交易时段、`gaps`、`lookahead`、未闭合柱和 MACD 其他商品的数值及原版对齐后，才考虑开放该输入。失败或能力未知的数据源保持关闭并显示原因。

最小安全范围可先限定到经过端到端验证的单一数据源和明确支持的原生周期，但仍须覆盖会话隔离、错误、断线恢复、回放、竞态与实际输出变化。当前交易所 WS 缺少上述逐订阅确认和错误契约，UDF 公共接口也缺少逐订阅轮询错误，因此现阶段不能宣布任何范围已可靠开放。后续可选择实现等价的可靠能力证明，但需以测试支持。

## 验收用例

- 主图无变化时，次级同时间柱更新及新柱分别使指标输出更新；相同数据重复 tick 不产生错误或无界重算。
- 两图相同依赖和不同依赖、不同 UDF 源及交易所源互不串数据；同一图多个 study 共用依赖，删除一个不影响另一个，删除最后一个释放订阅。
- 条件请求、输入修改、study 删除、执行失败和重新成功正确更新依赖集合；过期执行不能提交结果或修改新会话订阅。
- 慢历史请求期间收到 tick，旧响应不能覆盖新数据；执行中连续 tick 最终输出对应最新 revision；缓存命中、失效和请求取消不污染其他消费者。
- 切换品种、周期、数据源、关闭图表、异步解析期间注销，以及重复注销后，无旧回调触发重算或泄漏订阅。
- 进入回放、步进、倒退和回实时均不泄露未来柱；不同图表的边界相互独立，回实时补齐缺口且不重复。
- 订阅失败、无数据、断线、重连、UDF 轮询错误及前柱缺失均有可观察状态与可验证恢复；不回退主图。
- 原生与非原生周期分别检查历史和实时聚合、边界和时区；检查缺数、交易时段、`gaps`、`lookahead`、未闭合柱及 MACD 对齐。
- Worker 与 legacy 模式、正常重算与取消路径结果一致；测试真实输出变化而非仅断言回调被调用。
