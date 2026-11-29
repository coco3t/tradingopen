# Rust 图表对齐 TradingView v29.4.0 详细实施计划

2026-11-26 · 源码对照、区域映射、兼容清单和 Swarm 实施计划

## 0. 实施进度记录（2026-11-26）

本节记录已经落入代码和验证的部分。下表和首批验证为当时快照，较新的实现及限制以 0.1、0.2 和 0.3 节为准。第 3 节保留原始计划，未因部分实现而将整个工作包标为完成。

本轮按环境上限最多并发三个子代理，分批处理 Rust 样式与轴、行情和 UDF、画线、指标会话、告警、工作台和独立验证；复杂子任务使用 Terra，较小的独立核查和修复使用 Luna。共享文件按单写入者汇合，未通过端到端验证或仅有独立基础模块的工作在下表列出限制。

| 区域 | 已实施和验证的范围 | 仍需完成 |
| --- | --- | --- |
| 数据与视口 | 历史和实时合并、请求版本、左侧回填、范围跳转补载、行情错误及来源、浏览器与交易所上游连接状态。Wasm OHLCV 输入拒绝列长不一、非整数或越界时间戳及非法 OHLCV；乱序输入排序，同时间戳保留最后输入行。交易所商品目录和精度元数据接入；价格步长支持 0.25 和科学计数法。UDF 配置、品种、历史分页、K 线和报价轮询已有独立适配器与协议测试。 | 实际交易所的实时断线重连、长历史和多分辨率回放仍需联调。毫秒输入换算、周期边界和缺量策略仍需明确；UDF 需由调用方注入地址且尚未接入应用或真实后端，标记与权威服务器时间未接入。 |
| 主图与价格轴 | 18 种样式均有接线，线性/对数/百分比/基准 100、自动/手动和反转价格轴可设置。普通蜡烛的实体、边框、影线支持独立涨跌色与显隐并按图保存；点数图固定箱体与反转格数可按商品保存。百分比和基准 100 采用首个有效可见收盘价作为基准；GPU 轴、末价和十字标签支持真实十进制报价精度，线性刻度按最小变动整数倍排列。浏览器 mock 夹具验证了切换、恢复、互斥提示、颜色及四位价格显示。 | 18 种样式并不代表原版细节验收通过。蜡烛样式仅适用于普通蜡烛，当前不支持统一撤销，多设置项回滚不保证严格原子性。Renko、换行图、Kagi 和点数图使用收盘价的简化算法，缺 ATR 和高低价模式；点数图默认箱体 1、反转 3。成交量蜡烛宽度为近似实现。百分比/基准 100 与比较品种当前互斥，手动范围使用原始价格；极端浮点场景回退旧刻度算法，分数、动态 tick、多价格轴和原版基准细节仍待实施验证。 |
| 多图与 Pine | 各图保存商品、周期、样式、画线、视口、对比配置和 Pine 指标；指标副窗格、刻度和分隔条已接入，指标窗格间移动有单测。执行器、运行代次、队列、已提交基线与画布行情按图隔离；异步创建核验令牌。内置指标输入可校验并在重算成功后提交。两图不同品种/周期、相同脚本 ID 的 mock 行情交错、切焦、删除、共享回放截止和重建已验证。具有可信调用点的后台本地每 Bar/收盘告警经真实 Pine 引擎与 mock 浏览器验证去重、切焦及回放屏蔽；服务端图表身份字段与迁移脚本已准备。 | 后台手动写入指标输入尚不支持；Rust 的输入 setter 返回 Promise，与原版同步 void 契约不同。后台 `freq_all`、缺稳定调用点事件和回放告警不触发；服务端后台投递尚未接通，数据库迁移未执行。告警去重账本仅驻留进程且会增长。每图独立回放边界、完整副窗格 API 和全部指标模板待完成。多图验收通过 store 驱动指标增删与布局，尚非完整编辑器 UI 流程；缺调用点事件由 store 人工注入验证。副窗格最大化仍禁用；十字线、价格轴与绘图交互尚未完成。参见 [后台图指标设计](D:/tradingopen/rust-charts/BACKGROUND_STUDY_DESIGN.md)。 |
| 工作台 | 布局具名保存、恢复、删除、重命名和失败反馈；日期定位、对比品种、图表设置、移动侧栏、回到最新和时间轴重置有入口。桌面侧栏宽度可拖动/键盘调整并保存在本机；对象树支持按图管理绘图组，组级显示、锁定和删除未锁定对象均作为单条撤销记录。商品搜索接交易所目录、筛选及失败提示；数据窗口按图表数据会话元数据格式化十进制价格。已加载或可见原始主图数据可导出 CSV；图表类型模板与按工具的基础画线样式模板可保存、应用与删除。 | 图表类型模板尚不保存颜色或其他图表属性；画线模板仅支持颜色、线宽和线型，旧版复杂模板与跨客户端并发同名保存未覆盖。搜索关闭后会丢弃迟到结果，但底层请求尚不能取消；数据源搜索在某交易所失败时返回空结果。分数报价、单位和自定义格式器尚不支持。原始数据导出不包含指标、对比品种、合成显示值及用户时区。更多同步项、完整设置、剩余右栏和底部功能待完成；对比曲线当前使用主图价格轴，以首个共同历史点归一化。 |
| 绘图 | 已有工具的命中、锚点及整体拖动、删除、撤销/重做、锁定/显隐和布局恢复；基本画线可编辑颜色、线宽和线型，支持预览、取消及一次撤销。增加水平射线、延长线、箭头、圆、十字线、上下左右箭头、旗标、椭圆、三角形、平行通道、信息线、趋势角度、趋势斐波那契扩展、斐波那契时间区间、斐波那契圆、速度阻力扇、江恩扇形、文字便笺及手动 ABCD 形态。新增工具经 DPR 2 浏览器验证创建、拖动、删除、撤销及刷新恢复。 | 复杂斐波那契、江恩、测量、信息线和趋势角度暂不开放属性编辑。信息线和趋势角度使用屏幕角度，缩放时会改变；趋势斐波那契扩展的水平范围、斐波那契圆与江恩扇形几何为近似，江恩比例未核实。速度阻力扇的 reverse 默认在公开声明为 false、分包缺值时为 true，当前明确取 false；无柱数据时的时间层级按屏幕插值。文字便笺与 ABCD 的原版行为未核实。层级样式、延伸、反转、对数公式和时间区间的未来交易日历待补；其他画线工具、模板、属性、图层和多选等仍待完成。 |
| 截图与渲染 | GPU 离屏截图读取及 Canvas 绘图层合成，WebGPU/WebGL 和浏览器 PNG 下载已核验。Pine 表格与指标图例按目标图合成到截图，浏览器 mock 夹具核验过 PNG。 | 表格与图例为近似排版，不含全部悬浮控件、阴影和背景模糊；其他 DOM 层和更多设备待验证。 |
| 行情缺失 | 历史与实时路径移除隐式模拟数据回退；缺报价时界面显示空态，模拟市价单不会使用固定价格成交。显式 mock 数据保留来源标识；服务端按 ticker 事件时间过滤过期、未来、无效和乱序数据，并在活跃 ticker 订阅时禁止 K 线覆盖报价；客户端过滤无效、倒序和旧连接消息。 | 上游订阅确认、客户端新鲜度展示及真实交易所联调仍需补充。未订阅 ticker 时 K 线报价按接收时间缓存，其数据时间不是交易所事件时间。 |

首批阶段验证：Rust 88 项单元测试和 15 项集成测试、Web 304 项测试、Server 71 项测试、Pine Engine 97 项测试，以及 Web/Server/Pine Engine 类型检查、Web 生产构建均通过。Wasm release 重新构建并更新绑定。浏览器使用 Chrome 和本地 mock 行情验证样式、点数图参数及刷新恢复、百分比/基准 100 和对比互斥、截图 Pine 表格及图例、原始 CSV、画线属性、指标输入、时间轴动作、双图指标与受限本地告警隔离，以及 420×480 设置窗口滚动与键盘操作；更早的 mock 检查覆盖绘图、日期、对比、布局与指标模板。Web 构建仍有非模块化脚本和较大 chunk 警告。真实交易所 WebSocket 未连通，未据此声称实时行情验证通过；原版逐项及像素验收仍未完成。

本文件用于对照 `D:/tradingopen/charting_library-master` 和 `D:/tradingopen/rust-charts` 及 TradingOpen Web 接线。原版包 `29.4.0`，仓库 HEAD `8b9cd23`，内部 ID `29ac1aba6675f14818f3a5a9da75fa91c79107d0`。参考目录中的两个 Python 示例包含既有工作区变更。证据来自静态声明、发行分包、HTML、UDF 源码及当前 Rust/Web 路径。 [版本元数据](D:/tradingopen/charting_library-master/charting_library/package.json) · [Rust 和 TV Backup 入口](D:/tradingopen/apps/web/src/chart/ChartPane.tsx:34)

首批交付解决布局保存误报、历史回调覆盖实时尾部、顶部样式空实现、范围跳转和事件缺失。源码对齐的重点是行为、数据和接口。工作台继续采用自己的功能组织与视觉设计。

### 0.1 继续实施记录（2026-11-26）

本节补充上表与原始计划，较上表的旧状态更新。任务仍未全部完成，以下是本轮增量和明确边界：

| 范围 | 本轮代码增量 | 待完成或验收限制 |
| --- | --- | --- |
| UDF 应用接入 | `VITE_UDF_URL` 显式选择 UDF，商品搜索、图表历史、轮询和回放使用同一 UDF 源；未配置时保留交易所源。UDF 配置允许时按图请求 K 线标记和时间轴标记，支持对象数组及列式响应；清理时取消订阅和请求。服务端时间接口贯通至 TradingView 备份。 | 本地 mock 浏览器验证过搜索、四图、回放控件、两种标记及关闭清理；未联调真实 UDF 服务器。Rust 主图尚未使用服务器时间，历史柱回放假定已经收盘；自选、快速交易仍是交易所后端，外部源 Pine 告警禁用。TradingView 备份暂不启用 UDF 标记。标记完整提示交互和原版几何细节未完成。 |
| 数据窗口与格式 | 活动图指标列表和快照按图身份选择；外部源等待图表注册时不再回落同名交易所缓存。根据原版 formatter 支持常见分数和 `minmove2` 格式，包括补零、负号及非单位 tick；GPU 价格轴、末价和十字线已接入相同格式。 | 原版所有报价边界和字体/设备仍需验收；动态 tick、单位和自定义格式器仍待实施。外部源在非 Rust 备份画布下没有对应的数据窗口缓存接线。 |
| Pine 次级请求 | 相同次级请求使用独立取消信号，避免一个取消另一个；无信号缓存的失败请求可重试。外部源同品种同周期使用主图数据，其余次级请求使用该图 UDF 数据源；无 Rust 会话时不再回退交易所缓存。`syminfo` 部分字段使用当前图表解析的元数据，多图分别保存。mock 浏览器已验证 Worker 次级品种和周期请求。 | 不同商品、周期、回放及异常尚需真实服务和多图联调。basecurrency、pointvalue、mincontract、root、行业及公司字段尚不可用；缺时区时 PineTS 内部时间运算仍回退 UTC。 |
| 指标输入 | 内置指标手动输入支持同步校验、旧句柄拒绝、逐图路由及失败时保留已提交的指标基线。 | setter 返回 Promise，调用方必须等待，与原版同步 `void` 契约不同；非活动图手动更新仍不支持。极端情况下绘图同步在 plot 提交后失败，缺少跨两者的完整事务回滚。 |
| 指标窗格 | 普通研究窗格在支持的时间型图表上增加了悬停十字线、时间/指标轴值和数据窗口同步；主图绘图命中按实际窗格几何限制。隔离 mock 浏览器在 DPR 1/2 验证悬停、滚轮、折叠及键盘/拖动调整分隔条后的光标清理。新增研究窗格的时间平移与缩放输入，研究值轴手势不修改主图价格轴。 | 研究窗格最大化仍禁用；新增平移缩放、轴手势和触摸行为正在浏览器验收。双指缩放、研究值轴缩放、非时间型图表与可访问最大化控件仍未实现或验证。 |
| 画线模板 | 文字便笺模板可保存和应用文字；兼容 v1 和旧版扁平样式，界面按工具说明可保存内容。 | 复杂画线层级、坐标和其他原版属性尚未实现；模板并发同名保存及原版兼容格式仍需核验。 |
| 区间绘图 | 已增加日期区间、价格区间和日期价格组合区间的双点绘制、命中、拖动、撤销及布局恢复。标签使用绝对秒数和已加载 Bar 数，不虚构成交量。隔离 mock 浏览器在 DPR 1/2 下验证创建、预览、整体拖动、撤销/重做及恢复。工具栏增加单对象橡皮擦，锁定对象保护和撤销有单测。 | 当前是通用矩形近似；交易日历、时区格式、成交量和原版独立属性尚未实现。第二图创建、单锚点拖动和锁定尚未经过浏览器验收；橡皮擦原版具体交互尚未核实。 |
| 标记、状态行与比较数据源 | 标记悬停提示使用纯文本，离开、失焦、滚轮或切换来源时隐藏；图片采用匿名 CORS、缓存及失败标签回退。主序列状态行显示每图当前或悬浮 OHLC，普通柱涨跌按前一根收盘价计算，支持 HLC、HA 与聚合砖。UDF 比较支持搜索、逐图加载、回放过滤和持久化来源标识。隔离 mock 浏览器核验了标记图片、状态行、比较搜索、刷新恢复、回放截断及 390×844 下布局。 | 提示尚无标记逐个键盘导航，图片与原版样式仍待真实服务验收；聚合砖上无法取得前一砖时不显示涨跌。状态行截图合成已验收四图隔离，窄屏背景修复正在复验。比较目前拒绝零价或负价，真实 UDF 及多图比较仍需验收。 |
| CSV 导出 | 原始 K 线导出核对开始和结束时的活动图、品种、周期及回放状态。可选导出可见 Pine 数值线和水平线，按时间对齐，并检查图表会话、数据、运行代次及指标元数据。隔离 mock 浏览器验证了下载内容、修改后数值、回放截止与普通导出。 | 重算中或快照不匹配时拒绝导出；其他指标输出类型明确不支持，比较和合成主图值尚不包含在内。 |
| 数据时间与成交量边界 | Datafeed Bar 时间按 UTC 毫秒处理，Rust 入口换算为整数秒；比较、明确的 Bar 绘制路径和 Pine 市场数据不再按数值大小猜单位。隔离 mock 浏览器验证了 1970 年早期柱的图表、十字线、数据窗口及比较曲线。缺失成交量在内存中使用 NaN，与真实 0 区分；Rust、回放、CSV 和 Pine 部分指标已接入，浏览器分别验证了无量和零量。 | 亚秒柱目前不能输入整数秒 Rust 引擎；混合来源的绘图信号和历史请求时间仍需逐项核对。NVI/PVI 按参考示例处理前一根缺量，但尚未与原版运行时逐点对照；其他所有成交量指标的缺量语义仍需验证。 |
| UDF 历史空档 | 显式标记 UDF 的 `nextTime` 为秒，首次历史加载和向左回填可跟随更早提示；限制最多 8 次并防止无进展和过期回调。隔离 mock 浏览器验证了首次空档跳转与重复提示终止。 | 原版类型声明写毫秒，随库参考适配器和运行时使用秒，本实现保留此差异；无单位声明的数据源不会猜测。定位到完全无数据的指定区间仍会明确失败。 |

本轮并行任务由 UDF 接线、Pine 源隔离、标记接线与验收、分数格式、比较保护、UDF 浏览器模拟验收、画线模板和服务器时间等子代理分批完成；环境上限为同时三个子代理。各模块仍需最终综合验证，真实外部行情或通知未作为测试发送。

阶段综合检查：Rust 93 项单元和 15 项集成测试、Web 401 项测试、Server 71 项测试、Pine Engine 107 项测试通过；Rust Wasm target 与 Pinets 类型检查通过。浏览器 mock 验证了 Pine Worker 对次级品种及周期使用 UDF、缺量与零量的图表/CSV/Pine 区别，以及窄屏重叠修复。阶段检查之后仍有后续改动，全部合入后需重跑；生产构建仍提示非模块脚本和大 chunk。

恢复记录：一次分数价格轴试验误截断 `src/core/chart.rs`。已使用任务记录中的完整源码快照及其后修改重建；独立代理核对重放记录，截断前已读取的前 180 行逐字一致，Rust 全套测试通过。恢复后、重新实现分数轴之前编译的 Wasm 及三个绑定文件与事故前产物 SHA-256 一致。该校验验证了当时编译产物一致性，不能单独证明未被记录且不影响编译产物的源码文字也完全一致。

### 0.2 本次继续实施与核验（2026-11-26）

以下记录覆盖上文的较旧状态；原始功能清单仍是待逐项完成的计划，不代表已经全部对齐。

| 范围 | 本次增量和证据 | 尚存限制 |
| --- | --- | --- |
| 图表样式模板 | Rust 模板 v2 保存普通蜡烛的涨跌实体、边框、影线颜色与显隐，同时保存图表类型；旧 v1 模板仍只应用图表类型。异步读取后检查目标图，应用失败尝试恢复之前设置，备份图表不具蜡烛样式 API 时继续保存 v1。独立 mock 浏览器核验了保存、改回、刷新后应用、v1 兼容及两图隔离。见 [模板服务](D:/tradingopen/apps/web/src/chart/chart-template-service.ts) 和 [模板测试](D:/tradingopen/apps/web/src/chart/chart-template-service.test.ts)。 | 未保存价格轴、砖尺寸、反转值及其他图表类型的样式；跨多个设置的回滚是尽力恢复，失败时会明确提示。 |
| 商品搜索取消 | 关闭或卸载弹窗时的 AbortSignal 贯通至 Binance/OKX 商品目录 HTTP 请求；UDF 弹窗换关键词或关闭时也中止独立搜索，并屏蔽迟到响应。分组搜索的可取消请求不污染共享缓存，失败可重试；公开 TradingView callback 契约保持不变。见 [交易所搜索](D:/tradingopen/apps/web/src/components/SymbolSearchModal.tsx)、[UDF 搜索](D:/tradingopen/apps/web/src/components/UdfSymbolSearchModal.tsx) 和 [UDF 取消测试](D:/tradingopen/apps/web/test/udf-search-cancellation.test.ts)。 | 部分交易所失败仍按现有降级逻辑显示；UDF 取消尚未对真实服务器进行验收。 |
| 数据源商品搜索 | `CryptoDatafeed.searchSymbols` 在部分交易所失败或请求超时后返回已完成目录，超时请求被中止；回调仍按调用次序交付。见 [适配器](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts) 和 [协议测试](D:/tradingopen/apps/web/test/cryptoDatafeedContract.test.ts)。 | 无法从只返回列表的原版回调契约向其调用方单独返回部分失败详情；真实交易所联调待做。 |
| UDF 轮询和时钟 | Bar 请求只向请求开始时已存在且仍有效的订阅送结果或错误，订阅回调异常不影响其他订阅；新增独立服务器时间样本状态和逐订阅轮询状态，支持取消、超时、过期、错误和销毁观察。分组品种私有解析可独立取消，不中断并发消费者，失败可重试。见 [时钟](D:/tradingopen/apps/web/src/chart/udf-server-clock.ts) 和 [轮询](D:/tradingopen/apps/web/src/chart/udf-bar-poller.ts)。 | 尚未连接主图倒计时；缺少行情新鲜度期限与交易时段规则，因而不会显示未经确认的倒计时。真实 UDF 联调尚未完成。 |
| CSV 导出 | 拒绝非有限或重复的主图时间；可选导出对比品种原始收盘价，按主图 UTC 秒精确对齐并在会话、数据、回放或可见范围发生变化时拒绝导出。独立 mock Chromium 实际验证单图已加载范围的 CSV 下载、匹配值和缺失值；会话隔离、回放过滤和 Pine 列对齐有自动测试。见 [CSV 生成](D:/tradingopen/apps/web/src/chart/raw-chart-csv.ts)、[对比范围说明](D:/tradingopen/apps/web/src/chart/COMPARISON-CSV.md)。 | 对比列仅覆盖已加载收盘价，不导出完整 OHLCV、归一化显示值或额外时间行；不导出合成主图值。多图、回放、Pine 混合导出和错误路径尚未做浏览器端到端验收，也未逐项与原版对照。 |
| 研究窗格输入验收 | 本地 mock 浏览器检查了研究窗格水平拖动、纵横滚轮、研究值轴不改变主价轴、CDP 模拟单指触摸、数据窗口同步与 Escape 取消；跨窗格拖动持续至松开。 | 双指触摸、真实触摸设备、独立研究值轴缩放、非时间型图表和研究窗格最大化仍未完成或验收。 |
| 主窗格最大化 | 有研究窗格时增加主窗格最大化/恢复按钮，支持键盘、焦点和 Escape，最大化状态可持久化；本地 mock Chromium 验证切换、重载及恢复。见 [窗格状态说明](D:/tradingopen/apps/web/src/chart/PANE_MAXIMIZATION_STATUS.md)。 | 研究窗格最大化仍禁用；窄屏、真实设备和研究移除后的恢复路径尚未经过浏览器验收。 |
| 标记与键盘导航 | 可聚焦画布通过方向键、Home/End 浏览当前可见区的 Bar 与时间轴标记，Enter/Space 派发原始 ID，空提示使用标签或 ID，失焦、切换及标记消失时清理提示。同一位置的多个标记可逐一访问；UDF mock 浏览器验证了浏览、提示、失焦和刷新清理。Bar 标记按半径向上定位，绘制和键盘使用相同几何；48px 标记的绘制、悬停和点击 ID 已用隔离 mock 验证。见 [导航状态](D:/tradingopen/apps/web/src/chart/mark-keyboard-navigation.ts)。 | 键盘激活时的原始 ID 有单测，实际浏览器回调及真实 UDF 待核验。无法在窗格内完整容纳的标记仍会跳过；原版几何和移动设备仍待对照。 |
| Pine 商品元数据 | 交易所目录和 UDF 的基础货币传递到当前图表的 Pine `syminfo.basecurrency`；按会话隔离，默认交易所保持既有 PineTS 缺省字段并以数据源提供值覆盖，UDF 保持未知值策略。`request.security` 次级品种不会套用主图元数据，`syminfo.main_tickerid` 保持主图身份，并有执行级测试。见 [数据源](D:/tradingopen/packages/pine-engine/src/market-data.ts) 和 [会话](D:/tradingopen/apps/web/src/stores/pineStore.ts)。 | 内部 `pointvalue`、`mincontract` 等缺少来源时仍是既有 PineTS 默认值，不等于交易所权威值；次级品种暂未独立解析真实元数据，外部字段完整性与真实服务仍待验证。 |
| 历史时间与次级行情 | 交易所和外部 loader 的次级 Bar 在进入 Pine 前校验安全整数时间、OHLC 有限性与范围，错误显式失败且可重试；缺失成交量与真实零量区分。UDF 主图、分页、左侧回填、范围定位、Pine 和回放现支持负 Unix 时间，1960 年固定行情及负 `nextTime` 有模块级测试。新增可见数据存在性检查，内部区分空视口与真实 Unix 零点，滚出已加载数据时仍用外推时间回填。[次级实时订阅设计](D:/tradingopen/rust-charts/PINE_SECONDARY_LIVE_DESIGN.md)记录了依赖、缓存与生命周期方案。 | MACD 的其他商品输入尚未开放：次级行情目前不独立触发实时重算，缺数对齐也未与原版确认。旧公开 `getVisibleRange` 在空视口仍返回 `{0,0}`；交易所历史范围由上游决定，负纪元浏览器验收尚未进行。 |
| 后台图指标输入 | 已接入按图表会话更新内置指标输入；验证 widget、会话、行情代次与原指标身份，旧异步结果失效，执行失败保留已提交输入和图线。相同脚本 ID 的多图、并发、切焦和会话替换有自动测试。 | 此 setter 仍返回 Promise，与原版同步 void 接口不同；后台样式覆盖尚不支持，所有绘图通知异常下的完整事务回滚和浏览器交互未验证。 |
| 多图十字线时间同步 | 增加默认关闭并按工作区保存的开关；使用来源图 ID 和布局代次发布实际 Bar 时间，目标图使用自身分钟柱时间映射，接收端不回发事件。支持逐源 Bar 时间排列的 14 种图表类型；空档、不可见区域与 Renko/Kagi/点数/换行聚合图不绘制，日周月仅匹配精确开盘时间。逐样式 Rust 与 Web 自动测试通过。 | 当前仅绘制同步竖线，不同步价格或视口；日周月需交易日历才能完善映射，浏览器验收受策略限制尚未完成。 |
| 内置指标数值核验 | 使用手算固定行情核验 RSI、MACD 和 ATR 的预热及数值；修复旧 Pine 标准库 RSI 预热种子。MACD 开放周期、七种价格源和 SMA/EMA/WMA 类型；RSI 增加 50 中线、平滑方式、周期及 70–30 背景，默认隐藏平滑线，ATR 周期上限按声明校验。MACD 旧内置布局严格识别后迁移，普通 Pine 源选项不受影响。副窗格填充按指标和窗格绘制；实际 RSI 执行、桥接和无量数据的渲染已测试。含填充脚本当前由执行器全量重算，实测末柱、追加和历史回退不使用增量尾部。 | 静态声明不足以证明原版全部逐点语义；MACD 的其他商品输入未实现。若未来放开填充脚本的增量执行，必须先实现安全的填充数据合并；当前帧不一致时会隐藏以防旧值。 |
| Renko ATR | 新增按品种设置和持久化的 ATR 周期，保留固定砖旧默认；Rust 根据 OHLC 真波幅和 Wilder 平滑计算最新 ATR，并以该尺寸全量重建收盘价砖。正价 mock 浏览器核验 ATR 14 的应用与刷新恢复；负价 UDF mock 核验 ATR 不误存固定尺寸、刷新恢复、显式切回固定尺寸 2 并再次恢复。 | 客户端包无法证明原版服务端砖算法，本实现是近似并可能重绘历史；高低价模式、影线及与原版逐点比较尚未完成。零价有单测，尚未浏览器验收。 |
| 点标记绘图 | 新增单点 `dot` 工具，接入创建、命中、移动、删除、撤销、保存恢复及渲染；隔离 mock 浏览器在 DPR 1 验证创建、拖动、删除、撤销与刷新恢复，在 DPR 2 验证创建与拖动。颜色属性与仅颜色模板有自动测试。 | 原版声明只证明工具存在，尺寸和描边采用近似；属性与模板的最新增量尚未做浏览器验收。 |
| 价格标签绘图 | 新增单点 `price_label`，支持创建、命中、拖动、撤销及恢复；价格使用当前图表元数据格式化，缺元数据时保留原数值，十进制和分数格式有测试。颜色属性与仅颜色模板有自动测试。 | 原版的单点与默认颜色字号有公开证据，标签布局为近似；尚未进行界面验收。本次浏览器代理无法连接可用的 CUA 浏览器，Firefox 被 URL 策略检查阻止。 |
| 显示时区 | 按图持久化 9 个 IANA 时区，覆盖时间轴、十字线、指标窗格、数据窗口与日期定位；DST 缺失或重复时间会明确拒绝。源时间仍为 UTC，原始 CSV 保持 UTC 秒。修复前的双图 UDF mock 浏览器验证 UTC/纽约设置、数据窗口、绝对时间定位、DST 拒绝及刷新恢复；随后补了恢复失败与订阅通知、旧设置草稿校验、历史秒级偏移和 DST 回拨刻度测试。新构建复验到双图纽约设置并写入工作区后，因浏览器策略限制停止。 | 新构建的刷新、DST 输入、布局切换及拒绝回退尚未浏览器复验；交易所时区自动选择、交易会话、节假日和完整时区列表尚未实现，原版逐项对照仍待完成。 |
| 订单与仓位线 | Rust 适配器的数量与背景、边框、文字颜色 setter 更新绘制状态，画布以独立标签呈现数量；自有模拟交易文本不重复数量。重复 ID 按最后状态去重，异步调用按图表会话和版本清理过期或失败的线。独立 mock 浏览器核验了多空仓位、限价订单、关闭、撤单及重复 ID 后清空无残留；异步交错、释放与替换另有回归测试。见 [适配器](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts)、[覆盖层](D:/tradingopen/apps/web/src/chart/rust-overlay-renderer.ts)、[回归测试](D:/tradingopen/apps/web/test/pinePaperLines.test.ts)。 | 标签布局为近似实现，拖价、改撤单、回调及原版完整样式仍未实现；未连接真实交易服务。 |

阶段检查：Rust 100 项单元测试与 16 项集成测试、Web 569 项测试、Server 71 项测试、Pine Engine 118 项测试通过；Rust Wasm target、Web/Server/Pine Engine 类型检查及 Web 生产构建通过，Wasm 产物已按最新 Rust 源码重建。Web 全套默认并行时对象树用例曾超时，单独重跑及限制并发后的整套均通过。Pine 主图标识新增测试曾在 Pinets 重建前失败，重建后整套通过。构建仍提示非模块脚本和大 chunk。不将 mock 验收视为真实交易所或原版逐项对照。

### 0.3 后续实施记录（2026-11-26）

本批按最多三个子代理并发分批执行，主代理汇合和复核；大任务使用 Terra，独立小任务使用 Luna。下列为增量而非全部任务完成：

| 范围 | 已实施 | 未完成或验证边界 |
| --- | --- | --- |
| Pine 次级依赖 | 实际访问按执行上下文发现；完整运行成功的暂定集合经图表会话、study 身份与代次守卫后保存，失败和过期结果不覆盖；删除、隐藏与会话替换清理。增量运行后集合标记不完整，不作为当前完整依赖返回。引擎、批处理和会话竞态有测试。 | 仅代表已观察的历史依赖，Worker 通道与交易所来源尚未统一；缓存修订、订阅、断线重连、回放隔离和次级变化触发重算均未完成。动态请求和原版逐点语义仍需核验；MACD 其他商品保持关闭。见 [设计](D:/tradingopen/rust-charts/PINE_SECONDARY_LIVE_DESIGN.md)。 |
| 研究窗格输入 | 在使用源 Bar 时间的一一对应样式 0–3、8–10、12–16、19、21 上开放研究窗格悬停、单指拖动与滚轮；Rust 对每个样式验证时间映射和平移、缩放，拖动中滚轮保持互斥。 | 4–7 聚合图及未知类型仍排除；新开放样式的浏览器、DPR、触摸和界面交互未验收。研究窗格最大化、双指缩放和研究值轴独立缩放仍关闭或未实现。见 [窗格状态](D:/tradingopen/apps/web/src/chart/PANE_MAXIMIZATION_STATUS.md)。 |
| UDF 轮询与服务器时钟 | 订阅回调异常只影响该监听者，失败柱重试成功后才推进时间，继续检查前柱，并投递服务器对同时间柱的修订；旧响应不会因重放而标记新鲜。服务器时间记录请求前后单调及墙钟采样，受限倒计时判定检测请求和后续时间漂移。 | 倒计时仍未接 UI；自动刷新、周期切换和回放生命周期、服务器时钟跳变、交易时段和价格轴碰撞未完成。真实 UDF 联调未做。 |
| 轴与数据边界 | 轴双击需要相近位置、独立按下并避免拖动误复位；溢出跨度的有限价格轴可正确映射中点，时间桶下溢或成交量累加溢出拒绝且不部分修改 K 线。 | 双击容差是本地实现选择，未与原版和真实触摸逐项对照；极端自动拟合、相对轴和刻度仍待处理。 |
| 显示时区与箭头 | 增加洛杉矶 IANA 时区，Web 持久化和夏令时、Rust setter 有测试；上下箭头命中几何在 DPR 2 下随绘制尺寸缩放。 | 时区列表仍不完整；新增时区和箭头修复未经过浏览器验收。箭头原版尺寸未获证实。 |
| 画线与导出 | 增加三点旋转矩形的创建、命中、移动、样式、撤销、模板和布局恢复；修复价格标签尖角命中。CSV 拒绝乱序、重复和非有限主图时间并显示错误；支持负纪元。 | 旋转矩形按屏幕法向近似，缩放时形状可能变化，原版几何与新工具界面未验收；CSV 对比列仍仅导出已加载收盘价。 |
| UDF 历史与价格格式 | UDF 历史页拒绝乱序或重复 Bar 时间，错误经图表回调反馈且并发消费者互不污染；十进制价格在极大数值时改用科学计数法。 | 严格拒绝是本实现的防错行为，参考 UDF 代码仅体现升序假设；真实后端联调和价格格式的其他原版极端边界尚未完成。 |

### 0.4 本批继续实施记录（2026-11-26）

本批按三路并行收口（Track 1 Rust/Wasm、Track 2 研究窗格与独立值轴状态、Track 3 Web UI 接线与工具完善），并由独立验证核对。下列为本批增量与仍存边界：

| 范围 | 本批已实施与验证 | 未完成或验证边界 |
| --- | --- | --- |
| 扩展显示时区 | Rust `SUPPORTED_DISPLAY_TIMEZONES` 与 Web `DISPLAY_TIMEZONES` 扩展至 19 个全球金融中心（保留原有 10 个并新增 `America/Toronto`、`America/Sao_Paulo`、`Europe/Paris`、`Europe/Zurich`、`Asia/Dubai`、`Asia/Kolkata`、`Asia/Singapore`、`Asia/Seoul`、`Pacific/Auckland`，`set_timezone` 继续兼容 `"UTC"`），新增 `WasmChart.supported_timezones()` 并接入 `ChartSettingsDialog` 与 `rust-chart-adapter.ts`。Rust 时区与 DST 单测/集成测试（含 `+05:30` 半时区、南北半球及欧美夏令时切换）与 Web `display-timezone.test.ts`、`ChartSettingsDialog.test.tsx` 通过。 | 新扩 9 个时区的真实浏览器视觉/交互与完整交易所自动时区、交易时段及节假日日历仍未完成。 |
| Renko High/Low 模式 | Rust 新增 `RenkoSource::{Close, HighLow}`（默认 `Close`）、`OhlcSample`、`renko_high_low`、`renko_with_source`、`RenkoDisplay::rebuild_with_source` 与 `ChartEngine::{set_renko_source, renko_source}`，支持固定砖与 Wilder ATR 及失败原子回滚；导出 `WasmChart.{set_renko_source, renko_source}` 并接入 `renko-settings.ts`、`workspace-layout.ts`、`ChartSettingsDialog.tsx`、`TopBar.tsx` 与 `RustChartCanvas.tsx`。新增 Close vs High/Low 分歧、同柱不反复反转、平盘与零/负/极值安全测试。 | 仍未连接真实浏览器验收，亦无法从闭源服务端证明与 TradingView 服务端 Renko High/Low 逐砖完全一致。 |
| 研究窗格最大化与独立值轴 | `pane-canvas-layout.ts` 开放单个研究窗格最大化/恢复（含持久化恢复、`handlePaneEscape` 与移除/隐藏后的 `reconcileMaximizedPane` 清理）；新增 `study-value-scale.ts` 为每个研究窗格提供独立的 `autoScale`、`manualMin`/`manualMax`、锚定垂直拖拽缩放与双击自动复位（不改变主图价格轴）；`RustChartCanvas.tsx` 与 `rust-overlay-renderer.ts` 接入窗格最大化按钮及研究值轴手势。`pane-canvas-layout.test.ts`、`study-value-scale.test.ts`、`rust-pane-api.test.ts`（17/17）通过。参见 [窗格状态](D:/tradingopen/apps/web/src/chart/PANE_MAXIMIZATION_STATUS.md)。 | 多窗格、多 DPR 与刷新切换的浏览器端到端界面验收尚未执行；双指缩放与非时间型（`4–7` 聚合）研究窗格仍未开放。 |
| UDF Bar 倒计时 UI | 新增 `udf-countdown.ts`（`formatBarCountdown`、`computeUdfBarCountdown`）包装 `restrictedCountdown`，仅在 `UdfServerClock` 新鲜、未超龄/超时/漂移、`UdfBarPoller` 就绪、非回放且处于源 Bar 时间序列时生成 `MM:SS` / `HH:MM:SS`；接入 `RustChartCanvas.tsx` 1s 刷新并在 `rust-overlay-renderer.ts` 价格轴末价角标下方绘制；`udf-countdown.test.ts`（6/6）通过。 | 真实 UDF 服务器联调、交易时段休市判断与价格轴标签极限碰撞的浏览器实测尚未完成。 |
| 绘图图层顺序与属性编辑 | `drawing-object-bridge.ts` 新增 `'bring-to-front'` 与 `'send-to-back'` 命令（纳入 `commitDrawings` 单步撤销/重做），`ObjectTreeTab.tsx` 增加置顶/置底操作；`drawing-zorder-properties.test.ts`（5/5）验证图层重排撤销及 `dot`、`price_label`、`rotated_rectangle` 属性编辑；同步修复 `comparison-series.ts` 中同步 `history()` 调用时序与重复错误拼接并恢复相关单测通过。 | 图层置顶/置底与属性弹窗未做新轮浏览器验收，其余复杂工具属性与多选仍待补充。 |

本批阶段检查：Rust `cargo check --all-targets`（0 警告）与 `cargo test` 130 项全部通过（107 项单元测试、10 项 `aggregated_bars`、4 项 `display_timezone`、9 项 `fib_speed_resist_fan_geometry`），`wasm32-unknown-unknown --release` 产物已更新至 `apps/web/src/wasm/rust_charts`；Web `tsc --noEmit` 与 `vite build` 通过；受限并发 `vitest run --minWorkers=1 --maxWorkers=2` 下 91/92 个测试文件、617/618 项测试通过，仅存本批前既有的 `test/rust-stochastic-study.test.ts`（断言 `i.name` 为 `'%K Length'` 而编译产物为 `'kLength'`）1 项失败。

### 0.5 源码复核与继续实施（2026-11-26）

本批以计划第 3 节所列 TradingView v29.4.0 声明、UDF 源码和发行 bundle 逐项复核后再改代码。以下均为增量进展；Rust/Web 仓库仍有大量原版差异，不能视为全面对齐。

| 区域 | 原版证据与本次实现 | 剩余差异及边界 |
| --- | --- | --- |
| K 线收盘倒计时 | `charting_library.d.ts` 的 `mainSeriesProperties.showCountdown` 默认 `false`，仅日内；`showCountdown` 是公开 action。设置对话框增加每图开关并进入 `RustPaneState` 保存/恢复；画布默认不显示，action 与设置共用同一开关，适配器读取当前图实际状态。仍仅在 UDF 24x7 整分钟、有效服务器时钟和轮询状态下显示。 | 秒级周期、ticks、DWM、分段 session、交易日历和节假日尚未按各自 Bar close 规则实现；真实 UDF 联调及轴标签碰撞未验收。原版 `PriceAxisView` 参考 `charting_library/bundles/library.6ef314468a2a940f40f4.js` 约 383 行，倒计时仍是 Rust overlay 近似。 |
| Stochastic 输入 | 声明 `charting_library.d.ts:24852-24870` 和 bundle study 构造器核实 `%K Length=14`、`%K Smoothing=1`、`%D Smoothing=3`，均为 1–10000；Web 新建研究使用这些输入并按随机值、SMA(K)、SMA(D) 顺序计算。 | 全指标逐点运行语义和图表 UI 对照未完成；旧已保存脚本代码原样保留，不迁移旧布局默认值。 |
| 对比品种/价差 | 声明 `charting_library.d.ts:5416`、`:12394` 和 bundle 中 Compare metainfo 先行核对。多腿价差中单腿同步订阅失败现在保留该腿错误，不会被其他腿的成功 tick 清除；失败腿恢复后仅清除自身错误。 | Compare 仍是自绘收盘价覆盖线，不是完整 Compare study；`source` 输入、轴百分比切换和样式仍与原版不同。真实数据源和复杂异步失败仍需联测。 |
| 画线模板 | 声明 `charting_library.d.ts:7882+`、`:29473` 与 fan bundle 核实速度阻力扇 `reverse`。模板服务只允许该工具保存、校验、恢复 `reverse`，旧模板格式继续可读，其他工具拒绝该属性。 | 原版完整 property schema、图层/延伸和复杂斐波那契工具尚未齐全。 |
| 显示时区 | 将声明 `charting_library.d.ts:29165` 的 `CustomTimezones` 与 `Etc/UTC` 对照，Web/Rust 列表均为 93 项，缺失与额外项均为 0；新增逐项解析/格式化测试。 | 原版 `exchange` 时区取决于品种元数据，不能由静态时区列表伪装支持；交易时区自动选择、会话和节假日尚未完成。 |
| 报价格式 | `datafeed-api.d.ts:527-589` 与 bundle 的 `PriceFormatter` 核对；Web/Rust 按 `minmov/pricescale` 取整，保持 Unicode 负号及负零语义。`variable_tick_size` 已贯通共享元数据、datafeed、WASM、价格轴及格式器，支持十进制与分数规则。 | 线性网格使用视觉候选间距后按规则吸附并重新判断区间，仍为近似；对数网格尚未按动态 tick 吸附，仅标签使用动态格式。最多 16 档，异常串回退固定格式；真实服务、自定义格式器及原版逐刻度验收未完成。 |
| UDF 历史分页 | 对照 `datafeeds/udf/src/history-provider.ts`：后续分页失败保留已取数据，取消仍向上传播；`countBack` 优先于 `from`，最早及最晚优先分页均覆盖早于原始 `from` 和重叠页。UDF 响应的 `nextTime` 转成毫秒并在内部链路声明单位。 | 原版 provider 直接透传 `nextTime`，但公开 `HistoryMetadata` 类型声明为毫秒，当前选择公开声明契约，并非逐字复刻 provider。实际服务联调未做。 |
| 磁吸状态及编译 | 修复 Canvas 中三态磁吸状态改名后的旧二态 ref/setter，工具栏传递实际 weak/strong 模式，画线锚点弱磁吸使用 50 逻辑像素阈值；适配器倒计时 action 状态读取修正并增加测试。 | 绘图吸附候选当前仍为最近 Bar 的 OHLC，原版其他样式候选及 UI 行为尚未逐项验收。 |
| 回放快照隔离 | 对照 TradingView 十字线实体值声明：历史、回填和导航请求在发起时捕获回放代次与 cutoff，过期响应在合并前拒绝；Pine 和合成蜡烛快照携带来源，DataWindow 匹配当前回放代次、截止时间及主图 bars。测试覆盖同 bars 的旧 Pine 快照、旧合成蜡烛和迟到历史。 | 主要渲染层和所有次级实时数据尚未完成同等证明；真实服务及完整页面回放流程未验收。 |

本批最终源码验证：Rust `cargo test` 136 单测及 47 集成测试、Web 限制并发全量 773 项测试、Server 71 项测试、Pine Engine 122 项测试、全部工作区类型检查及 Web 生产构建通过；WASM release 已按最新 Rust 源码重新构建并生成绑定。生产构建仍提示原版非模块脚本及较大 chunk。无浏览器或页面审计，未做真实 UDF/交易所服务验收。自动测试通过不代表计划全部功能或 TradingView 逐项兼容已完成。

#### 后续源码复核补充

| 区域 | 已实施及验证 | 限制 |
| --- | --- | --- |
| 比较序列与 CSV | 根据 Compare 声明及发行 bundle 复核后，比较曲线按可见范围的首个有效共同基准归一化；图表、自动范围、图例和 CSV 对每个主图时间使用不晚于该时间的最近有效比较值，Pine 导出仍按时间精确匹配。非同步时间、回放及未来数据边界有测试。 | 当前为自绘比较线，完整 Compare 指标的输入、样式与独立价格轴尚未对齐；真实服务未联调。 |
| UDF 缺口回填 | 轮询发现多柱缺口时按时间顺序投递历史；失败监听者可独立重试，取消后不再接收迟到结果，历史响应不会使已交付时间倒退。 | 数据源、断线重连与真实服务器的完整联调尚未完成。 |
| 交易所时区 | `exchange` 作为选择值持久化，并以当前商品的元数据解析；切换商品时清除旧元数据，等待新元数据期间回退 UTC。 | 会话、节假日及真实交易所元数据仍需验收。 |
| 线图价格源 | 对照主序列公开属性，线图的 open/high/low/close 接入设置和每图持久化，并用于 Rust 绘制、自动范围、末价及比较序列基准；切到 Kagi/Line Break 时使用各自默认 close，切回线图恢复配置。 | 线图状态行和其他序列的完整价格源语义仍待逐项核对。 |
| 扇形模板与倒计时 | 速度阻力扇保存模板时显式写入公开声明默认值 `reverse: false`；倒计时对照发行 bundle 的秒数显示使用 `Math.round`。 | 倒计时仍仅适用于有效时钟和轮询下的 24×7 会话，服务器时间采样存在不确定性；分段交易时段、节假日和真实 UDF 尚未验收。 |
| 对数轴 | 核对发行 bundle module 49256 的对数变换、默认参数与边界，现有 Rust 公式一致。 | 动态 tick 的对数网格仍未按动态规则构造；当前仅标签格式使用动态规则。 |
| Compare 数据窗口 | 核对发行 bundle 的 Compare 数据窗口视图及连续数据对齐，新增按图表、品种、周期和回放代次隔离的快照；按光标时间显示不晚于该时间的比较值及其自身价格格式，覆盖切图、回放和退出回放时的旧快照。 | 仅覆盖当前自绘比较序列的收盘价；完整 Compare 输入、样式和独立轴行为尚未实现。 |
| UDF 分组搜索 | 对照 `datafeeds/udf/src/symbols-storage.ts`，单个交易所请求失败不阻止其他交易所的搜索结果；取消和无效响应继续传播，失败分组下次调用可重试。 | 原版初始化后不重试失败组；这里有意允许恢复。所有分组失败返回空列表，与所核对原版路径一致，但不能向搜索调用者单独呈现失败详情。 |

| `exportData` 用户时间 | 对照 `charting_library.d.ts` 的 `ExportDataOptions.includeUserTime`、`UserTimeFieldDescriptor` 以及 `bundles/export-data.aae444f8273ee2d54f9b.js`：Rust adapter 现在在请求 `includeUserTime: true` 时输出独立 `userTime` schema 列，按当前图表显示时区（`exchange` 使用当前商品元数据）将绝对 UTC 秒转换为图表墙上时间；原始 UTC 列继续保留。CSV 转换增加 `time_user_seconds` 标题。覆盖固定偏移、DST 和非法时间测试。 | 研究指标/隐藏研究、合成显示蜡烛、完整 Compare study 仍不在 Rust 导出范围；用户时间当前导出为墙上时间的 Unix 秒，CSV 尚未提供 TradingView 原版格式化字符串列。 |

| `exportData` displayed values | 对照同一 `export-data` bundle 对 `displayedData` 的逐列填充逻辑，Rust adapter 现在允许 `includeDisplayedValues: true`，保持 `data` 的原始数值，同时按 symbol metadata 的价格精度/分数/动态 tick 复用 `formatSymbolPrice` 生成价格字符串，时间列按当前显示时区生成字符串，volume 保留原始字符串。`RustChartCapabilities.exportData` 描述同步更新，adapter/export/timezone 窄测试通过。 | 研究值、隐藏研究、合成显示蜡烛和完整 Compare study 仍未导出；日期显示字符串目前采用现有 ISO 本地时间格式，未复刻所有 TradingView locale/date formatter 细节。 |
| Flag Marker | 对照 `FlagmarkLineToolOverrides.flagColor` 与 `LineToolFlagMark` bundle，单锚点工具现使用固定屏幕尺寸立杆和实心圆角旗面，覆盖完整图标范围命中、拖动和布局恢复；新增独立几何模块及定向测试。 | 原版 flagColor 属性编辑、复杂标签样式和浏览器验收仍待补。 |
| 研究可见性 API | 对照 `charting_library.d.ts` 的 `IStudyApi.isVisible/setVisible`，Rust adapter 现在从 Pine Store 当前图的 `visible` 状态读取并通过现有 visibility action 更新；隐藏/显示仍复用 Store 原有重算与缓存清理流程。测试覆盖状态读取、写入、失效句柄及无变化调用。 | async Pine 重算失败时公开 API 仍为同步 `void`，adapter 以后台 Promise 完成更新；该可见性 setter 的异步失败无法通过 TradingView 同步契约向调用者返回。 |
| 价格与柱宽比例 | 依照声明和 bundle 中主价格轴锁的连接，将适配器的比例和锁接口接入实际 WASM 引擎；主轴锁与图表锁共享状态。 | 未设置比例时 Rust 可能返回计算值，原版属性可能为 null；锁模式细节与 `disableUndo` 尚未完全对齐。 |

后续验证：Rust 138 项单元测试及 47 项集成测试、Web 99 个测试文件共 798 项、Server 71 项、Pine Engine 122 项和工作区 TypeScript 检查通过；Web 生产构建通过并保留大 chunk 提示。Web 全量测试、类型检查和构建已覆盖上表新增的合并改动。未使用浏览器审计。

#### K 线主图上下拖动修复（2026-11-26）

对照 TradingView `library.6ef314468a2a940f40f4a.js` 的 `_processScroll`、价格轴 `startScroll/scrollTo` 和 `charting_library.d.ts` 价格轴契约后，修复主图拖动只处理时间轴的缺口：

| 项目 | 实现 |
| --- | --- |
| 交互状态 | `InteractionMode::Panning` 保存按下时的 `start_y`、价格范围快照和自动缩放状态；研究窗格仍只平移时间轴。 |
| 价格平移 | `PriceScale::scroll_by_pixels` 按 `dy * transformedRange / (paneHeight - 1)` 从快照计算，不累计当前帧，保持跨度并支持线性、对数、百分比/基准 100、反转轴。 |
| 自动缩放 | 默认自动范围在纯水平拖动或点击时保持不变；发生实际垂直拖动后转为手动范围。拖回起点从原快照重算，避免漂移。 |
| 比例锁定 | 比例锁定不再禁止垂直平移，平移保持范围跨度；锁定继续由比例逻辑控制缩放。 |
| 验证 | 新增主图竖拖、水平拖动自动范围、拖回零漂移、比例锁定、线性/对数/相对/反转轴测试；`cargo test --locked` 143 单元测试、47 集成测试全部通过；WASM release 与绑定已重建；Web `tsc --noEmit` 通过。 |

仍有限制：Rust 标准正值对数模式的既有 `ln/exp` 数据过滤策略与 TradingView 逻辑对数边界需后续逐刻度核验；本修复未改变该既有范围策略。页面视觉验收按用户要求暂不执行，开发服务器保持在 `http://localhost:5173/`，后端为 `http://localhost:3001/`。

#### 0.6 继续源码对齐（2026-11-26）

本轮继续要求代理先读取 TradingView v29.4.0 声明或发行 bundle，再落地实现。网站服务保持运行，未进行浏览器页面审计。

| 范围 | 本轮实现与证据 | 当前边界 |
| --- | --- | --- |
| 价格轴 Log 与网格 | 对照 `library.6ef314468a2a940f40f4a.js` 的 Log 变换模块及 `PriceTickMarkBuilder`，Rust `PriceScale` 改用 TradingView `toLog/fromLog` 偏移公式；Log 网格遵守固定 `minmov/pricescale` 基础步长，`variable_tick_size` 只影响 formatter。新增微小范围映射、拖动和基础步长测试；Rust 145 项单测及全部集成测试通过，Wasm 已重建。 | 非十进制基础刻度的全部 divider 规则仍需逐项核对；非正价格仍按现有严格过滤策略处理。 |
| 倒计时 | 对照 `charting_library.d.ts` 的 `showCountdown` 契约、bundle `_countdownText`、UDF `checksession.html` 及 Rust `session.rs`，主图倒计时支持同日、跨午夜及多段交易时段、星期、`F/F2` 跨日偏移、holidays、`dayoff` 和指定日期 corrections；休市隐藏，秒级 1S、DWM/ticks、回放、旧时钟和轮询状态隐藏，归零时按原版不显示。24x7 无时区保留兼容行为。 | 真实 UDF 未联调；交易所品种真实会话和节假日元数据完整度依赖数据源。 |
| 图表模板 | 对照 `ChartTemplateContent.mainSourceProperties` 声明，Rust 图表模板 v5 按模板样式保存/恢复 Line、Baseline、Stepline、Area、Column、Line with Markers 各自 `priceSource` 及 Baseline 水位，另保存蜡烛外观与图表类型；旧 v1/v2/v3/v4 模板继续读取，应用失败进行恢复。模板、布局和适配器定向测试通过。 | 仍未保存原版全部 `chartProperties.paneProperties/scalesProperties` 和复杂序列样式；模板服务仍是 Rust 工作台兼容子集。 |
| Compare 独立轴 | 对照 Compare metainfo 与 `IStudyApi.changePriceScale("new-right")`，新增 `ComparisonPriceAxis.tsx` 和独立范围映射；所选 OHLC 源按主图时间对齐，范围仅拟合可见值，支持零/负/平值。比较线以原始值独立映射，主图 auto-range 排除独立轴序列；画布预留 72px，工具菜单可在主轴/独立轴切换并持久化。定向 5 个测试文件共 61 项通过，Web 类型检查通过。 | 多个 Compare 序列共用一个独立轴；尚未做到 TradingView 每序列独立轴、轴拖拽缩放和 GPU 原生轴渲染；缺真实行情浏览器验收。 |
| 序列价格源与 Baseline 水位 | 对照 `mainSeriesProperties.lineStyle/steplineStyle/baselineStyle/areaStyle/columnStyle/lineWithMarkersStyle.priceSource` 及 Baseline `baseLevelPercentage`，Rust `ChartEngine` 拆分六种样式的独立源槽位，并支持 0–100 Baseline 水位；绘制、自动范围、相对轴基准、比较基准、Overlay、DataWindow、Wasm、ChartSettings、TopBar、布局持久化和模板 v5 均按当前样式读写，旧 `linePriceSource` 自动迁移。Rust 149 项单测、Web 80 项定向测试和类型检查通过，Wasm 已重建。 | TradingView 通过拖动水位线修改基准的交互尚未实现；其他序列完整样式属性仍待补。 |

#### 0.7 继续主序列设置对齐（2026-11-26）

按 TradingView `charting_library.d.ts` 的 `columnStyle.priceSource`、`lineWithMarkersStyle.priceSource`、`areaStyle.priceSource` 及对应 series bundle 扩展主序列设置：Area、Column、Line with Markers 各自有独立 price source；绘制、自动范围、相对轴基准、工作区恢复和比较 Overlay 读取当前样式自己的来源。模板 v5 以 `priceSources` 保存六种样式来源和 Baseline 水位，兼容旧 v1–v4。Wasm release 与 bindings 重建。Web 类型检查通过；模板、工作区、Overlay 和数据窗口 80 项定向测试通过，Rust Area/Column/Markers 独立源测试通过。其它样式属性、成交量蜡烛线宽及点标记参数待补；未做浏览器审计。

#### 0.8 Curve 绘图契约对齐（2026-11-26）

对照 `charting_library.d.ts` 的 `BezierquadroLineToolOverrides` 和 `line-tool-bezier-quadro.34e4a41c4df11cc2722c.js`，Curve 工具创建点数修正为两点，内部控制点偏移按端点距离的 15% 生成。现有绘图管线已覆盖预览、Canvas 渲染、命中、锚点拖动和布局恢复；补充 `drawing-tools-curve.test.ts` 3 项测试并通过 Web 类型检查。复杂 Curve 属性编辑和 Double Curve/Cubic Curve 仍待补，未做浏览器审计。

#### 0.9 本批继续实施（2026-11-26）

本批继续要求代理先读取 TradingView v29.4.0 的声明或发行 bundle，再修改对应 Rust/Web 路径；网站保持运行，验证限定为改动相关窄测试。

| 范围 | 本批实现与证据 | 当前边界 |
| --- | --- | --- |
| Baseline 水位拖动 | 对照 `charting_library.d.ts` 的 `mainSeriesProperties.baselineStyle.baseLevelPercentage`（默认 50）及 `4482.047c81d44aa4df09a0eb.js` 的 “change base level” 属性，将主图 Baseline 水位线命中和拖动接入现有 `set_baseline_base_level_percentage`，按绘图区 Y 坐标换算 0–100 并持久化到当前图布局。 | 暂未做浏览器视觉验收；轴锁定、撤销历史和触摸长按行为仍未逐项对齐。 |
| Cubic/Double Curve | 对照 `BeziercubicLineToolOverrides` 与 `line-tool-bezier-cubic.3dfdff2b64d0a5ca56f0.js`，按原版两点创建并派生两个控制点，补齐预览、路径绘制、命中、端点和控制点拖动及定向测试。 | 复杂属性编辑与浏览器验收仍待补。 |

| 时间轴右边距 | 对照 `SetVisibleRangeOptions.percentRightMargin` 及主库 bundle 的 `r += i*e/(1-i)` 公式，适配器在 `setVisibleRange` 中按最新 Bar 和有效可见 Bar 数设置右侧空白，并拒绝非有限百分比。 | 完整 watched value 订阅及 `applyDefaultRightMargin` 的跨品种验收仍待补。 |
| Arrow Marker | 对照 `ArrowmarkerLineToolOverrides` 与 `LineToolArrowMarker` bundle，补齐两锚点工具注册、TV ID/class 映射、箭体绘制、DPR 命中、序列化恢复和工具栏入口。 | 原版背景/标签复杂属性编辑与浏览器验收仍待补。 |

#### 0.10 图表模板属性扩展（2026-11-26）

对照 `charting_library.d.ts` 的 `ChartTemplateContent.chartProperties.paneProperties/scalesProperties`，图表模板升级为 v6 并在 `chartProperties.scalesProperties.rightOffset` 保存当前时间轴右侧空白。恢复前校验模板字段和有限数值，应用失败时恢复原右偏移；旧 v1–v5 模板读取路径保留。模板服务 15 项定向测试与 Web TypeScript 检查通过。当前只覆盖 `rightOffset`，尚未保存原版完整 `paneProperties`、刻度外观、时区与默认边距属性。

#### 0.11 源码审计、公开 API 对齐、内置指标目录补齐与多指缩放接线（2026-11-26）

先读取 TradingView v29.4.0 `charting_library.d.ts`、`bundles/library.6ef314468a2a940f40f4.js` 与 `bundles/export-data.aae444f8273ee2d54f9b.js` 源码，随后补齐剩余缺口并修复既有回归测试（未执行浏览器页面审计）：

| 范围 | 对照原版证据与本轮实现 | 当前边界 |
| --- | --- | --- |
| 回归修复 | 修复 `MainSeriesStatusLine.tsx` 在 SSR/Zustand v5 下通过 `useSyncExternalStore` 读取回放状态；同步 `drawing-interaction.test.ts` 与 `rust-overlay-renderer.test.ts` 对齐 TradingView `LineToolFlagMark` 旗标几何；修复 `DrawingToolbar.tsx` 弹出菜单层级上下文（展开时 `z-40`）。 | 仅源码与单测验证，未做浏览器视觉审计。 |
| Widget / Chart / TimeScale / Series / Selection / Group API | 对照 `charting_library.d.ts` 新增 `rust-watched-value.ts`，完整实现 `IWatchedValue`、`ISelectionApi`、`IShapesGroupControllerApi`、`IWatermarkApi` 及 `IOrderLineAdapter`（54 成员）/`IPositionLineAdapter`（57 成员）；补齐 `IChartWidgetApi`（`resetData`、`refreshMarks`/`clearMarks`、`getSeries`、`selection`、`shapesGroupController`、`priceFormatter`、`canZoomOut`/`zoomOut`、`setZoomEnabled`/`setScrollEnabled`/`setDragExportEnabled`、`barTimeToEndOfPeriod`/`endOfPeriodToBarTime`、`requestSelectBar`/`cancelSelectBar`/`isSelectBarRequested`、`marketStatus`、`intradayInactivityGaps`、`getLineToolsState`/`applyLineToolsState`、`createStudyTemplate`/`applyStudyTemplate`、`setTimeFrame`）、`ITimeScaleApi`（`defaultRightOffset`、`defaultRightOffsetPercentage`、`usePercentageRightOffset`）、`IStudyApi` 与 `ILineDataSourceApi` 剩余成员，以及 `IChartingLibraryWidget`（`headerReady`、`getLanguage`、`getTheme`、`symbolInterval`、`mainSeriesPriceFormatter`、`getIntervals`、`selectLineTool`/`selectedLineTool`、全部同步与绘图 `WatchedValue`、`supportedChartTypes`、`watermark`、`save`/`load`、CSS 变量、`customThemes`、`applyOverrides` 蜡烛/线源/Baseline 水位扩展）。 | 订单/仓位线回调与样式状态已在适配器闭环，画布内拖拽改价与服务端经纪商联调仍属自有模拟交易边界；`exportData` 仍保持原始主序列契约（不含合成显示柱与研究列）。 |
| 内置技术指标目录（STUDY01 / STUDY07） | 从 `library.6ef314468a2a940f40f4.js` 精确偏移提取 35 个剩余单品种内置指标的 `is_price_study`、`shortDescription` 与默认输入（含 `Accelerator Oscillator`、`Accumulative Swing Index`、`Chaikin Volatility`、`Chande Kroll Stop`、`Chop Zone`、`Connors RSI`、`Guppy Multiple Moving Average`、`Know Sure Thing`、`LSMA`、`LRC`、`Linear Regression Slope`、`MA with EMA Cross`、`Majority Rule`、`Mass Index`、`KAMA`、`MAC`、`PPO`、`RCI`、`RVGI`、`RVI`、`SMI Ergodic`、`Standard Error`/`Bands`、`Trend Strength Index` 及 4 种 Volatility 指标等），全部写入 `rust-builtin-studies-catalog.ts` 并通过 `@tradingopen/pine-engine` 120 柱编译执行验收（79 个扩展规范指标 + 20 个核心内置指标，115 项静态目录中除 13 项跨品种/内部平台条件项外全部覆盖）。 | 跨品种（Compare/Overlay/Spread/Ratio/Correlation/Advance-Decline/52W）与内部会话/Volume Profile 工具保留 `platform_conditional` 标记。 |
| 多指缩放与选柱交互（INTER03 / INTER08） | 将 `RustChartCanvas.tsx` 的 `touch` Pointer Events 接入 Wasm `PinchZoomController`（`on_pinch_pointer_down/move/up/cancel`、`is_pinching`、`on_blur`），并接入 `requestSelectBar` 点击选柱解析。 | 尚未在真实触屏设备进行视觉与手势实测。 |

#### 0.12 `charting_library-master` 全量盘点与画线/覆盖层下沉至 `rust-charts`（2026-11-26）

对 `charting_library-master` 全部 **2,051 个文件** 分类盘点：约 1,500+ 为 25 语言翻译分包、190 个 CSS、84 个 `line-tool-*.js` 与 66 个命名功能分包。对照原版 `line-tool-*.js`（含此前缺失的 `icon`、`emoji`、`sticker`、`image`、`table` 及 `arrow_cursor`、`zoom`），将画线与覆盖层核心正式下沉进 `rust-charts` 并重建 Wasm 绑定：

| 范围 | `rust-charts` 下沉实现与证据 | 当前边界 |
| --- | --- | --- |
| 纯 Rust 绘图引擎（`rust-charts/src/drawing/`） | 新增 `model.rs`（完整覆盖 98 个 TradingView 工具标识与 `LineTool*` / 短别名互转、`required_points`、`DrawingStore` Z-order/分组/锁定/显隐/事务撤销重做）、`geometry.rs`（`ScreenProjector`、`compute_drawing_primitives`、`hit_test_drawings`、`move_drawing_points`，覆盖线/射线/通道/干草叉/斐波那契/江恩/旋转矩形/圆/椭圆/二次与三次贝塞尔曲线/旗标等）与 `parse_hex_color`。 | 文本字形与复杂图标/贴纸/图片纹理仍保留在 Web 覆盖层渲染，几何命中、实体存储、Z-order 与基础 GPU 图元已下沉至 Rust。 |
| 纯 Rust 覆盖层引擎（`rust-charts/src/overlay/`） | 新增 `OverlayStore`：统一管理订单/仓位线（`TradingLineOverlay`）、成交执行标记（`ExecutionMarker` + TradingView v29.4.0 同 Bar 多笔竖向堆叠 `stacked_executions`）、研究副窗格与独立值轴（`StudyPaneOverlay` / `StudyValueScale`）、多品种比较序列（`ComparisonSeriesOverlay` at-or-before 对齐与可见极值）以及 K 线/时间轴标记（`ChartMark`）。 | 订单/仓位线标签文字与副窗格 DOM 图例仍由前端配合绘制；水平线、画线线段/矩形/椭圆已直接接入 `GridPass` 原生 GPU 渲染管线。 |
| GPU 渲染与 Wasm ABI 接线 | `ChartEngine` 拥有 `drawings: DrawingStore` 与 `overlays: OverlayStore` 并实现 `ScreenProjector`；`GridPass::build_grid_and_overlay_vertices` 在 K 线之上、十字星之下按原版 Z-order 原生绘制 GPU 绘图与交易线；`WasmChart` 导出 `supported_drawing_tools`、`upsert_drawing`、`remove_drawing`、`clear_drawings`、`undo_drawing`、`redo_drawing`、`hit_test_drawing`、`move_drawing_by_px`、`upsert_trading_line`、`upsert_execution_marker`、`upsert_comparison_series` 等接口并重建 `apps/web/src/wasm/rust_charts` release 绑定。 | Web `DrawingToolbar` 与 `drawing-registry.ts` 同步补齐 `arrow_cursor`、`zoom`、`icon`、`emoji`、`sticker`、`image`、`table`（98/98 全覆盖）。 |

## 1. 区域速查

| TradingView 对应区域 | 源码证据 | Rust 当前处理 | 任务入口 |
| --- | --- | --- | --- |
| 顶部工具栏 | header-toolbar、symbol search、interval、compare、studies、layout、properties、snapshot | TopBar 有入口，若干动作传给只有 reset 的适配器 | HEAD01–HEAD13 |
| 左侧绘图栏 | drawing-toolbar、line/shape 模块、浮动栏和属性页 | 独立工具栏，现有七种手绘工具及光标 | DRAW01–DRAW10，D01–D10 |
| 主图区 | series-pane-views、library、compare、标记和绘制层 | 单 CandleSeries 和 GPU 渲染，2D 覆盖层承接 Pine 与画线 | SER01–SER11，STYLE01–STYLE18 |
| 主图区左上角状态行与图例 | symbol、OHLC、研究值、图例按钮 | 最新价和 Pine 图例为主，缺主序列的完整状态行 | SER09，RIGHT02，STUDY04 |
| 右侧及左侧价格轴 | price-scale-mode-buttons、currency-label-menu、IPriceScaleApi | Rust 一个线性右轴，已有缩放与自动范围 | AXIS01–AXIS06 |
| 底部时间轴与导航 | chart-bottom-toolbar、go-to-date、time scale、marker | 裁剪后留时间刻度，缺原版底部导航区和日期定位 | AXIS07–AXIS14 |
| 指标副窗格与分隔条 | study pane views、IPaneApi | 2D 覆盖层有研究条带及各自局部范围 | PANE01–PANE03，STUDY05 |
| 多图布局与活动图 | layout API、watched values、同步工具 | 工作台四种布局与商品周期同步 | PANE04–PANE07 |
| 右栏工作台 | object tree、数据窗、symbol 信息；原版 Widgetbar 属平台条件 | 自有自选、提醒、数据窗、对象树和编辑器入口 | RIGHT01–RIGHT09 |
| 底部工作台 | 策略、Pine、模拟交易为 TradingOpen 自有入口 | 策略跳转、回放和快速交易对接需要适配当前图 | RIGHT05–RIGHT09 |
| 图表浮层与菜单 | 上下文、帮助提示、对象属性、图片、模板 | 多个应用组件和 Canvas 存在局部反馈 | INTER06、INTER09、DRAW08–DRAW09、SET01 |
| 窄屏与触摸 | 移动亮暗示例、hammerjs、控制开关 | 固定侧栏、固定画线栏、基础单指事件 | INTER03、INTER07、INTER10 |
| 后台契约与服务 | Datafeed、UDF、保存、快照、主题、构建入口 | REST/WS、回放和存储已有基础，Rust 接线待补 | BASE、DATA、SAVE、GPU、SET |
| Trading Platform 专项与参考示例 | Broker、盘口、平台同步、19 个根 HTML 与服务 | 自有模拟交易，参考示例保留在参考目录 | PLAT、DEMO |

右栏、底部工作台和布局菜单里的 TradingOpen 功能按当前业务保留。原版多图、五类同步 watched value、Widgetbar、原版自选与新闻，以及订单、仓位和执行接口的产品条件单独核验。 [原版平台边界](D:/tradingopen/charting_library-master/changelog.md:166) · [原版多图](D:/tradingopen/charting_library-master/changelog.md:892) · [原版跨图同步](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11894)

### 1.1 图表区域与任务编号

这张示意图用于查找工作包。应用布局可以按设备和工作台需求调整。

```mermaid
flowchart TB
  H["顶部工具栏 · HEAD"]
  subgraph Chart["图表主体"]
    direction LR
    L["左绘图栏 · DRAW / TOOLS"]
    subgraph Center["图表内容"]
      direction TB
      S["状态行、图例、主图区 · SER / STYLE"]
      P["分隔条和指标窗格 · PANE / STUDY"]
      T["时间轴与底部导航 · AXIS"]
      S --- P --- T
    end
    A["左右价格轴 · AXIS"]
    R["侧栏与数据窗 · RIGHT"]
    L --- Center --- A --- R
  end
  H --- Chart
  Chart --- D["底部工作台 · RIGHT"]
  Chart -.-> O["右键、浮层、对话框与触摸 · INTER / SET"]
  Chart -.-> B["行情、存储、Wasm、绘制 · DATA / SAVE / GPU"]
```

## 2. 执行次序与资源分配

各任务可以独立指派，也可由同一子代理连续完成同域小任务。约定每个任务可交接的源码范围、所需前置和验收。182 个任务包含基础契约、实现和独立验收。附录逐项索引纳入对照的 20 组公开接口成员、18 种样式与 97 个工具标识，并作为指派证据。

| 波次 | 并行建议 | 收口条件 |
| --- | --- | --- |
| 0 契约与只读核对 | 工作台契约/图表会话，数据与坐标边界，原版与产品边界并行。BASE05 可以同时整理存储 schema。 | BASE01–BASE08 的共享类型、状态归属和匹配基线可被引用 |
| 1 数据、构建与提前止损 | DATA01–DATA08 分批轮转。GPU01/GPU03/GPU06 可并行。SAVE01 在 BASE05 后前置，HEAD 各 UI 可先接明确失败或不可用状态。 | 历史及实时合并、前插锚定、过期请求防护、保存反馈和半成品菜单行为有验证 |
| 2 主工作台功能 | 按主序列、轴与时间、工作台与存储分别派发。先交 SER01、AXIS01/03/07/08、PANE01。并行准备各独立样式。 | 已有六种样式、日期跳转、允许的设置、保存加载和对比拥有真实入口 |
| 3 绘图、指标、移动与定制 | 绘图模型、Pine 跨图隔离、输入和设置各自一名负责人。专属参考工具组可连续派给不同子代理实现。 | 真实绘图编辑和指标窗格、移动和键盘体验、导出与恢复可验收 |
| 4 完整交付与可选模块 | 剩余图形与工具可并入前波次的空槽。QA 按已交付的依赖提前运行。PLAT、DEMO 与扩展 UDF 按所选产品覆盖独立实施。 | 保存迁移、截图、行情、渲染与用户流程验证汇总，条件功能状态完成登记 |

波次为调度建议。任务依赖满足后即可开始。高优先级任务可以先交独立的错误反馈、接口和夹具。跨不同目录的实现可以并行，等待外部数据或原版权限时可改用固定输入完成确定性验证。

实施负责人与验收负责人可以独立分派。同一任务的验收以节内条件为准。平台、示例和扩展接口按功能范围启用，范围内任务不得因缺少原版运行权限而被标记通过。

### 2.1 子代理写入边界

| 共享文件 | 唯一汇合负责人 | 并行交付 |
| --- | --- | --- |
| `rust-charts/src/core/chart.rs` 与核心模块注册 | SER01 | 数据、时间、价格与窗格各自模块提交接口和独立测试 |
| `rust-charts/src/render/mod.rs`、绘制编排 | GPU02 | 样式 pass、轴文字、clip、capture 与后端恢复分别提交 |
| `rust-charts/src/wasm.rs`、生成 JS、声明及 WASM | GPU06 | 核心与渲染所有者提供 ABI 签名、调用契约和测试 |
| `apps/web/src/chart/rust-chart-adapter.ts` | BASE01 | 每个功能交实现与类型，各入口由负责人合并 |
| `apps/web/src/chart/RustChartCanvas.tsx` | BASE03 | 行情订阅、输入、覆盖层、DPR 与销毁逻辑独立交付 |
| `apps/web/src/components/TopBar.tsx` | HEAD03 | 保存、对比、设置、截图与撤销作为独立动作模块 |
| `pine-study-bridge.ts` 与 `pineStore.ts` | STUDY02 | 指标目录、输出测试及样式对话框自持边界 |
| `chartStore.ts` 与工作台布局入口 | PANE04 | 跨图同步、布局持久化、窄屏侧栏各自模块 |
| `save-load-adapter.ts` | SAVE03 | 保存、模板、迁移和布局管理 UI 的数据契约由此审核 |

同一目录的独立几何和测试可并行。任务开工前由主代理记录单写文件、分支或工作树、交接输入。每次汇合只登记已验证的能力。受阻任务记录精确原因和下游影响，其余可用槽位继续执行。

### 2.2 每个子代理的交接格式

| 字段 | 提交要求 |
| --- | --- |
| 任务 | ID、区域、优先级、相关原版证据 |
| 前置与假设 | 已签收接口，未决产品条件，复用的已有模块 |
| 写入 | 文件或工作树位置、装配入口、需要同步的类型和状态 |
| 行为 | 正常输入、空态、失败、重试、销毁或竞争条件 |
| 验证 | 实际执行的命令、固定输入、观察值及未验证平台 |
| 交接 | 下游任务 ID、待复核事项、原数据或旧布局兼容方式 |

建议主代理维护调度和合并，最多使用当时可调度的子代理数。只有三个子代理槽位时，可先按「Rust 与 GPU」「Web 工作台」「参考对照或独立验收」轮转。大型同类任务可以按同一个工具组继续拆分，不要求每个任务保持独一子代理。

## 3. 分区域源码差异与子代理任务

### BASE · 契约、入口与代码所有权

首选波次 0。区域默认优先级 P0。角色为工作台契约与各域装配。建议写入范围包括 rust-chart-adapter.ts / ChartPane.tsx / wasm.rs。 [原版配置](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4520) · [原版 Chart API](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10418) · [原版 Widget API](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11374) · [Rust Widget](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:247) · [引擎入口](D:/tradingopen/apps/web/src/chart/ChartPane.tsx:34)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| BASE01 契约基线 | CL Widget、Chart 和 Datafeed 声明 | 适配器经 any 断言，已出现的同名方法有空实现 | 定义工作台能力、错误与事件类型，记录原版兼容状态 | 类型检查能识别空实现与缺失方法，能力查询区分可用、条件可用和未实现 | 可独立开始 |
| BASE02 实例路由 | Widget activeChart 与原版多图路由 | Pine bridge 存单一当前 Widget | 建立按 chartId 解析的图表会话，统一所有调用获取目标实例 | 四图快速切焦点时操作只命中活动图，销毁后无法发送到旧实例 | 可独立开始 |
| BASE03 初始化与销毁 | Widget 就绪、数据就绪和 remove | 适配器 onChartReady 立即调用，remove 为空 | 区分创建画布、引擎就绪、行情就绪、销毁 | 迟到初始化或行情回调在卸载后不注册事件或重建画布 | 可独立开始 |
| BASE04 功能开关 | enabled_features、disabled_features 与嵌入选项 | Rust 分支缺统一开关和 API | 给应用开关与引擎能力建立交叉判定 | 配置关闭、数据源不支持、备份可用三类状态在 UI 可区分 | 可独立开始 |
| BASE05 持久化契约 | Widget save/load 和四类模板 | 现有存储端点有布局、模板、线工具组 | 先冻结 engine、schemaVersion、chart IDs、序列、指标、画线和可见范围结构 | 未知版本、可局部迁移、完整恢复及不支持字段都能识别 | 可独立开始 |
| BASE06 输入与坐标契约 | Chart、Pane、TimeScale 和 PriceScale 的坐标 API | Web 用 CSS 像素，Wasm 入口使用物理像素，日期有秒毫秒转换 | 给坐标、DPR、时间单位和序列标识定义唯一边界 | DPR 1.25 和 2 下转换往返，日界线与亚秒输入不会混用单位 | 可独立开始 |
| BASE07 组件装配边界 | 原版 Widget 入口和 iframe | RustChartCanvas、适配器、TopBar 承担多个职责 | 把可并行模块的导入和调用交给共享文件负责人 | 模块可单独验证，汇合层每文件只有一个写入者 | 可独立开始 |
| BASE08 证据分级 | 公开声明、专有静态分包、适用的产品设置 | 既有审计仅覆盖部分像素和交互 | 登记证据类型、在用入口与产品适用条件 | 每项差异附来源及明确验收状态 | 可独立开始 |

### HEAD · 顶部工具栏与全屏

首选波次 2。区域默认优先级 P0。角色为顶部工具栏负责人。建议写入范围包括 TopBar.tsx。 [顶部 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/header-toolbar.b988704f5babf67fa9a6.js) · [设置 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/general-chart-properties-dialog.b8d24061f85e7c41e09e.js) · [当前顶部](D:/tradingopen/apps/web/src/components/TopBar.tsx:178) · [备份功能开关](D:/tradingopen/apps/web/src/chart/ChartPane.tradingview.backup.tsx:97)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| HEAD01 商品搜索 | symbol-search-dialog、Widget setSymbol | 自有 SymbolSearchModal 和 CryptoDatafeed | 统一 ticker 与展示名、交易所筛选、搜索来源、空结果及取消 | 同名跨交易所可区分，关闭对话框后迟到响应不覆盖结果 | BASE01、BASE02 |
| HEAD02 周期选择 | change-interval-dialog、custom-intervals-add-dialog | 顶部已有若干周期，Rust 只发基础行情请求 | 校验数据源分辨率并维护收藏、自定义和输入格式 | 无效周期有反馈，合法周期切换不影响其他图 | BASE01、BASE02 |
| HEAD03 样式入口 | header-toolbar 与 SeriesType | 顶部 6 项，适配器 setChartType 为空 | 接 per-chart 样式命令，失败时不保留虚假选中态 | 六项与实际主图和图例一致，双图样式可不同 | BASE02、STYLE01、STYLE02、STYLE03、STYLE04、STYLE05、STYLE06 |
| HEAD04 添加对比 | add-compare-dialog、compare-model | 顶部已有按钮，Rust 动作只有 reset | 接对比面板及多序列服务 | 添加、隐藏和删除后图例和按钮状态一致 | HEAD01、SER07、SER08 |
| HEAD05 指标菜单 | study-market、getStudiesList | 工作台有 IndicatorPickerModal 与 Pine 目录 | 统一目录检索、类别、收藏和不支持项提示 | 同名多实例分开，添加失败可反馈 | BASE01、BASE02 |
| HEAD06 指标模板入口 | study-template-dialog | 存储代码存在，Rust 无对应菜单流程 | 接当前指标组合的保存、加载、收藏 | 模板应用不重复创建实例，前导空格名称可正常显示 | STUDY06、SAVE05 |
| HEAD07 撤销与重做 | undoRedoState、undo/redo events | 顶部动作未接，Rust 绘图仅截掉最后一项 | 接统一命令栈和可用状态 | 一次拖动为一条记录，撤销后做新操作清掉重做分支 | DRAW05 |
| HEAD08 布局与同步入口 | layout APIs、sync watched values | 已有四种布局与商品周期同步 | 把现有设置接图表会话与可选十字星、时间、画线同步 | 布局切换后 activeChart 及图表 ID 不错位 | BASE01、BASE02 |
| HEAD09 保存与布局命名 | chart-storage、load-chart-dialog | 顶部无条件显示成功，缺 Rust save/load | 分别实现保存、另存、管理、打开、删除交互 | 服务失败无成功提示，另存不覆盖原布局 | SAVE01、SAVE02 |
| HEAD10 属性面板入口 | general-chart-properties-dialog | 按钮 dispatch，Rust 无对应动作 | 按交易商品、价格轴、画布、图例、时区与交易配置组织设置 | 取消恢复草稿，保存变更可恢复并正确分图 | SET01 |
| HEAD11 全屏 | Widget fullscreen API、移动示例控制开关 | 工作台用 document fullscreen | 明确工作台全屏和单图放大，保证焦点与退出 | Esc、浏览器主动退出与失败事件正确回写 | BASE01、BASE02 |
| HEAD12 快照菜单 | take-chart-image、snapshot_url | 顶部可触发本地合成下载 | 接复制、下载和经配置启用的快照服务 | 实际 PNG 可解码，无服务时明确可用操作 | SAVE08、SAVE09 |
| HEAD13 应用功能入口 | 工作台提醒、回放、纸面交易属于自有产品入口 | 顶部和底部 UI 已存在 | 按 Rust 会话接它们的图上状态，保留原有服务调用 | 更换引擎后功能可用，事件与当前图一致 | BASE01、BASE02 |

### SER · 主图与交易商品序列

首选波次 2。区域默认优先级 P1。角色为Rust 序列模型和主图负责人。建议写入范围包括 core/chart.rs / render/candle_pass.rs。 [主序列枚举](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:493) · [主序列 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/series-pane-views.2960218970c17f66f4d5.js) · [对比模型](D:/tradingopen/charting_library-master/charting_library/bundles/compare-model.b36834782b1510f27b4e.js) · [当前核心](D:/tradingopen/rust-charts/src/core/chart.rs:24) · [CandlePass](D:/tradingopen/rust-charts/src/render/candle_pass.rs:171)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| SER01 主 OHLCV 系列 | library、series-pane-views | Rust CandleSeries 加 GPU 渲染 | 增加可见、名称、区间、样式和轴归属状态 | 主序列状态可查询和恢复，切图不会把股票层叠到另一图 | BASE01、BASE06、DATA02 |
| SER02 蜡烛边框和影线 | Candles overrides 与独立色样 | GPU 两种四边形，主题色默认统一 | 支持分别着色、边框显隐、空心及 doji | 高低等值、涨跌色、DPR 和相邻 Bar 仍清晰 | SER01、GPU01 |
| SER03 数据低密度聚合 | 主包 barsToMerge、多层级视图 | Rust 合并同像素列 | 明确定义合并 open、close、高低边界与成交量 | 不同缩放层级结果可复现，不丢区间极值 | SER01、DATA05 |
| SER04 尾 Bar 快速路径 | 原版实时更新及渲染失效 | Rust 已有 32 字节局部更新 | 多样式和视口事务保留可用快速路径 | 比较单 tick、追加与合并，其他层只在依赖变化时更新 | SER03、GPU05 |
| SER05 普通成交量 | 默认 Volume、成交量样式 | Rust 有 volume 字段，无主图默认成交量层 | 新增成交量源、独立轴及涨跌着色 | 缺量、零量、实时更新、隐藏及导出行为一致 | BASE01、BASE06、DATA02 |
| SER06 价格源选择 | 原版 series 与 study 的 source | 主图使用固定 OHLC 输入 | 支持相关样式选择 close、OHLC派生与显式价格源 | 切换来源同步图形、auto-range、图例与导出值 | SER01 |
| SER07 对比与叠加源 | compare-model、对比序列 | 单 CandleSeries，未形成通用多行情层 | 建立时间对齐、序列缺值、各自轴、归一化价格和显隐 | 不同时段、不同周期、停牌和空历史仍可对比 | SER01、DATA03、AXIS03 |
| SER08 价差和比率 | 29.4 Compare 价差运算修复 | 无 Rust 对比表达式 | 独立解析受支持的运算符及有意义的除零处理 | 明显无效表达式给出反馈，缺 Bar 不静默补零 | SER07 |
| SER09 状态栏和图例 | 原版 symbol、OHLC、涨跌、交易所、图例按钮 | Rust 有末价、十字星和 Pine 图例 | 统一 last Bar 与选中 Bar 视图，增加可配置字段 | 悬浮、离开、实时更新、HLC 样式及移动关闭价选项联动 | SER01、INTER01 |
| SER10 标记与来源悬浮 | user-defined-bars-marks-tooltip、onHoveredSourceChanged | Rust 无通用源悬浮与标记层 | 定义标记锚点、颜色、优先级、命中和提示 | 密集事件可命中并正确分层，销毁后无孤立浮层 | BASE03、DATA12 |
| SER11 主图空态 | get-error-card 和 loading_screen | Rust 初始化失败 banner，历史失败主要写日志 | 显示首次加载、无结果、错误、重试与原版备份入口 | 错误类型可区分，换品种清理旧图，不让空态覆盖恢复后的数据 | BASE01、BASE06、DATA02 |

### STYLE · 18 种主序列样式实施

首选波次 2 至 4。区域默认优先级 P1。角色为图元或序列变换子代理，按样式单独指派。建议写入范围包括 按样式独立图元或转换模块，render/mod.rs 由 GPU02 所属装配负责人提交。 [样式枚举](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:493) · [序列视图 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/series-pane-views.2960218970c17f66f4d5.js) · [当前菜单](D:/tradingopen/apps/web/src/components/TopBar.tsx:70)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| STYLE01 Candles (1) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:495) | 主图已实现，独立样式配置待补 | 保留普通蜡烛与末 Bar 快速更新，独立实体、影线和边框 | 多 DPR 验证 OHLC 实体、影线与末 Bar 更新 | SER01、AXIS08 |
| STYLE02 HollowCandles (9) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:499) | 菜单已有，主图未接 | 按原版规则验证空心与实心及前一收盘色 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE03 Bars (0) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:494) | 菜单已有，主图未接 | 绘制 OHLC 四价和 open/close 短线 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE04 Line (2) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:496) | 菜单已有，主图未接 | 指定价格源、缺值断线及可配置线样式 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE05 Area (3) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:497) | 菜单已有，主图未接 | 价格曲线、透明/渐变填充及裁剪 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE06 Baseline (10) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:500) | 菜单已有，主图未接 | 按基准价格分区着色和交叉处理 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE07 HeikenAshi (8) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:498) | 当前主图无对应分支 | 计算合成 OHLC，并支持实际末价标签 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE08 HiLo (12) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:501) | 当前主图无对应分支 | 以高低值和样式为输入，核对图例字段 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE09 Column (13) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:502) | 当前主图无对应分支 | 按输入值与零线或指定基准绘制柱 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE10 LineWithMarkers (14) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:503) | 当前主图无对应分支 | 统一线段和点标记命中 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE11 LineBreak (7) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:511) | 当前主图无对应分支 | 按线反转条件独立生成事件序列 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08、DATA05 |
| STYLE12 Stepline (15) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:504) | 当前主图无对应分支 | 确定水平和垂直转折锚点 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE13 HLCArea (16) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:505) | 当前主图无对应分支 | 核验高低区带和收盘线的图例及导出 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE14 VolCandle (19) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:506) | 当前主图无对应分支 | 按成交量决定宽度并处理零成交量 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE15 HLCBars (21) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:507) | 当前主图无对应分支 | 省略 open 绘制、图例、数据窗与导出字段 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08 |
| STYLE16 Renko (4) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:508) | 当前主图无对应分支 | 砖块大小、反转、时间映射和实时预览 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08、DATA05 |
| STYLE17 Kagi (5) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:509) | 当前主图无对应分支 | 拐点、反转阈值、状态和实时预览 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08、DATA05 |
| STYLE18 PointAndFigure (6) | [枚举值](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:510) | 当前主图无对应分支 | 箱体、圆叉列、反转数量及非时间序列映射 | 用固定行情验证输入、图形、可见范围、图例及数据导出 | SER01、AXIS08、DATA05 |

### AXIS · 价格轴、时间轴与底部区域

首选波次 2。区域默认优先级 P1。角色为价格轴、时间轴、会话三类负责人。建议写入范围包括 price_scale.rs / time_scale.rs / viewport.rs。 [价格轴 API](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13639) · [时间轴 API](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14260) · [时区 API](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14297) · [底部导航 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/chart-bottom-toolbar.f5400bf815bf18a71f91.js) · [日期定位 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/go-to-date-dialog-impl.2964d9695fbef38df17c.js) · [Rust 核心坐标](D:/tradingopen/rust-charts/src/core/chart.rs:127) · [Rust 轴文字](D:/tradingopen/rust-charts/src/render/text.rs:695)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| AXIS01 价格尺度四模式 | PriceScaleMode、price-scale-mode-buttons | Rust 线性、反转字段，Web mode 恒为 0 | 实现线性、对数、百分比、基准 100 及用户反转 | 正负零、无量、人工范围、小数精度的边界有预期结果 | BASE06、DATA01 |
| AXIS02 价格轴锁定与拖动 | IPriceScaleApi、比例锁与自动缩放 | 已有鼠标拖动和自动范围 | 加入锁、手动 range、比例锁及跨数据更新策略 | 拖动和自动缩放可恢复，锁定后实时 Bar 不跳尺度 | BASE06、DATA01 |
| AXIS03 左右多价格轴 | IPaneApi 的左右轴及 axis lookup | 单一右轴 | 明确轴位置、序列归属、空轴策略、最小宽度 | 新增、迁移、隐藏和删除序列时轴可预测 | BASE06、DATA01 |
| AXIS04 报价格式 | mainSeriesPriceFormatter、custom_formatters、currency-label-menu | Rust 按价格与步长推小数 | 接 minmov、pricescale、分数价格、币种、单位和格式器 | 同一个价格在轴、图例、数据窗和导出一致 | BASE06、DATA01 |
| AXIS05 价格标签 | 原版末价线、研究值、币种与单位标签 | 已有末价及十字星标签 | 统一主序列、指标、对比、订单标签的碰撞排序 | 同价多标签可读，反转、多轴及极窄时处理正确 | BASE06、DATA01 |
| AXIS06 价格轴右键 | context-menu、price scale menu | 未接 Rust 区域上下文操作 | 按轴 ID、pane ID、chart ID 发动作 | 右键改轴模式只命中目标，键盘亦可触发 | AXIS01、INTER06 |
| AXIS07 时间轴读写 | ITimeScaleApi 的 barSpacing、rightOffset 和 watched values；`setVisibleRange` 的 `percentRightMargin`、`applyDefaultRightMargin`、`rejectByTimeout` | Web 适配器已支持真实 barSpacing/rightOffset，并在 `setVisibleRange` options 下按 TradingView 公式定位最新 Bar 后应用百分比空白或 10-bar 默认空白；非法百分比和加载超时拒绝。定向 adapter 19 项测试通过。 | 继续补 watched value 的完整外部订阅及跨品种真实验收；超时不会取消底层 fetch，只会使当前图表请求代次失效 | 连续滚轮和拖动时读接口与显示同步，百分比/默认右边距不改变请求时间范围语义 | BASE06、DATA01 |
| AXIS08 时间坐标与可见范围 | coordinateToTime、setVisibleRange、endOfPeriodToBarTime | 已支持往返，但可见源复用扩张后的渲染范围 | 分别维护逻辑可见范围与渲染预取范围，区分空档映射 | 选中最左最右 Bar、单 Bar、未来坐标及极值正确 | DATA04 |
| AXIS09 时区和会话 | ITimezoneApi、LibrarySymbolInfo | 按 UTC 刻度和等间距 Bar 索引 | 显示用户时区、交易所时区和会话分段 | DST 切换、跨午夜、周末、节假日可重放 | BASE06、DATA01 |
| AXIS10 日历与期内空档 | intradayInactivityGaps、session holidays | 空档被等距索引压缩 | 交易所日历提供有效时段和可选期内空档 | 不同会话下缺 Bar、假日、停牌的轴映射正确 | AXIS09 |
| AXIS11 时间轴标记 | timescale_marks 及提示分包 | 数据源广告支持，Rust 缺消费 | 按时间点分组并处理图标、悬浮、重叠策略 | 重叠及无效时间不阻塞导航，点击派发原始标记 ID | DATA12 |
| AXIS12 底部导航与预设 | chart-bottom-toolbar、time_frames | Rust 无独立底栏 | 接日期范围按钮、导航方向、缩放和回到最新 | 回到最新保留约定偏移，窄屏仍可访问 | BASE06、DATA01 |
| AXIS13 跳到日期 | go-to-date-dialog-impl、setTimeFrame | 策略列表有调用，Rust setVisibleRange 为空 | 统一日期跳转、时间点定位与历史补载 | 目标跨缓存、无交易日、换品种和乱序请求行为确定 | DATA06、AXIS08 |
| AXIS14 交易所时间与倒计时 | GetServerTime、showCountdown | CryptoDatafeed 返回本机秒数，图上缺倒计时 | 分服务器时钟与本地时钟，依据会话与 bar end 更新 | 暂停、回放、切周期及不规则时段有正确结束时间 | AXIS09、DATA12 |

### PANE · 窗格、分隔条、布局与图表激活

首选波次 2。区域默认优先级 P1。角色为视口模型和应用布局负责人。建议写入范围包括 core/viewport.rs / App.tsx / chartStore.ts。 [Pane 接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13197) · [跨图同步](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11894) · [备份授权边界](D:/tradingopen/charting_library-master/changelog.md:892) · [应用布局](D:/tradingopen/apps/web/src/App.tsx:70) · [Rust 副区](D:/tradingopen/apps/web/src/chart/rust-overlay-renderer.ts:633)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| PANE01 真实指标窗格 | IPaneApi 与 StudyAPI merge/unmerge | 覆盖层为研究分局部坐标，没有独立轴 | `Pane`、`Axis`、`Series` 具 stable ID，定义外边界、轴与绘图区 | 指标迁移、移除、重排和同脚本分别有稳定归属 | BASE02、BASE06、SER01、AXIS03 |
| PANE02 窗格分隔和大小 | setHeight、panes_height_changed | 覆盖层无调整分隔条 | 接拖动、最小高度、折叠、恢复 | 轴和主图区不会重叠，resize 后继续有效 | PANE01 |
| PANE03 窗格换位与最大化 | moveTo、collapse、setMaximized | Rust 无独立 API | 建立 viewport 布局命令和恢复比例 | 换位后研究、上下文、焦点保留，最大化可复原 | PANE01、PANE02 |
| PANE04 多图布局持久化 | Widget layout、setActiveChart、resetLayoutSizes，原版平台条件 | 自有四种多图布局与 active pane | 保存布局模式与每图尺寸、稳定图 ID | 从 1×1 改 2×2 再恢复，各图配置正确归位 | BASE05 |
| PANE05 十字星与时间同步 | 原版跨图同步为 Trading Platform 条件 | 自有商品周期同步，缺同步时间与十字星 | 以时间和来源图 ID 发布，防止事件环 | 两个周期映射允许不同 X，取消同步不会串状态 | BASE02、AXIS08、INTER01 |
| PANE06 绘图同步 | line-tools-synchronizer、同布局绘图开关 | 绘图在各 Canvas 局部 state | 定义不同品种、同品种和全布局的共享范围 | 不同图的编辑带版本信息，撤销不会重复广播 | DRAW02、PANE04 |
| PANE07 切换引擎与卸载 | Widget remove 与 iframe 生命周期 | 全局广播重挂载，画线和视觉状态失去组件载体 | 在工作台会话保存跨引擎可迁移状态，明确全局切换规则 | 从 Rust 切备份再返回支持的状态可恢复，句柄释放 | BASE03、BASE05、SAVE03 |

### INTER · 绘图区输入、上下文与移动端

首选波次 3。区域默认优先级 P1。角色为输入状态机及 Web 交互负责人。建议写入范围包括 input/state.rs / RustChartCanvas.tsx。 [十字星](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10521) · [菜单 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/context-menu-renderer.7fff087c0bda17935d02.js) · [移动示例](D:/tradingopen/charting_library-master/mobile_black.html:29) · [Rust 输入状态](D:/tradingopen/rust-charts/src/input/state.rs:178) · [Canvas 输入](D:/tradingopen/apps/web/src/chart/RustChartCanvas.tsx:593)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| INTER01 十字星定位 | crossHairMoved、hoveredSourceChanged | 核心有十字星状态但没有公开事件 | 输出 plot、坐标、Bar、price、pane 与 entity payload | 切换窗格、离开画布和缺失 Bar 正确清空 | BASE03、BASE06、PANE01 |
| INTER02 弱强磁吸 | magnetEnabled、magnetMode | Rust Normal/Magnet 二态 | 定义弱强吸附、容差、允许吸附数据来源 | 在不同缩放及价格轴模式下使用屏幕空间阈值 | BASE03、BASE06、PANE01 |
| INTER03 双指缩放 | hammerjs 分包与移动示例 | Pointer Events 但无专门多触点器 | 跟踪 pointerId、双指中心和缩放比 | 第二触点离开、页面切换、取消时正确结束动作 | BASE03、BASE06、PANE01 |
| INTER04 滚轮鼠标与触控板 | 缩放、滚动方向和捕获 | Rust 已使用 deltaMode 和基本拖动 | 补拦截策略、惯性、滑动边界与可移植缩放锚 | 滚轮、平滑触控板、手势 cancels 均可复现 | BASE03、BASE06、PANE01 |
| INTER05 键盘和焦点 | onShortcut、键盘导航说明 | 基础 M/R/Esc 与撤销快捷键 | 支持可配置快捷键、对话框焦点、表单冲突和屏幕阅读器状态 | Tab、Esc、方向键和快捷键跨区域无焦点陷阱 | BASE03、BASE06、PANE01 |
| INTER06 主要图表右键菜单 | context-menu-renderer | 只有绘图过程中右键取消 | 按空白区域、序列、绘图、轴、时间轴选择动作 | 同一按钮和菜单触发同一命令，移动长按有对应入口 | BASE03、BASE06、PANE01 |
| INTER07 缩小屏幕布局 | 原版移动亮暗示例及功能开关 | 右工作台侧栏固定宽度，加左绘图栏 | 把面板与工具移成可切换区域，设置最小可操作画布 | 390px 视口能画线、打开设置、关闭侧栏并返回主图 | BASE03、BASE06、PANE01 |
| INTER08 选中 Bar 模式 | requestSelectBar、cancelSelectBar | 工作台回放与策略操作各自走业务入口 | 提供选择开始、取消、提交回调与可见指示 | 回放、策略和绘图模式切换只走一条互斥路径 | BASE03、BASE06、PANE01 |
| INTER09 工具提示和菜单层级 | floating-toolbars、full-tooltips-popup | Canvas 不共享完整浮层管理 | 管理 hover、菜单和覆盖层图层，以及 portal 位置 | 放大、滚动、不同 DPR 下无图层遮挡和偏位 | BASE03、BASE06、PANE01 |
| INTER10 响应式可访问性验收 | 设置、工具栏、图例、模态框 | 源码中多为 title 提示，画布语义有限 | 给可操作控件设置名称、选中/禁用态和键盘等价路径 | 键盘、阅读器、 reduced motion 及触屏有等价入口 | BASE03、BASE06、PANE01 |

### RIGHT · 右栏、底部工作台与自有产品流程

首选波次 2。区域默认优先级 P1。角色为各工作台页签负责人。建议写入范围包括 RightSidebar.tsx / BottomDock.tsx。 [对象树 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/object-tree-dialog.260a976938e387b0726b.js) · [商品详情 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/symbol-info-dialog-impl.bfa616edcb923b7a6e94.js) · [对象树](D:/tradingopen/apps/web/src/components/ObjectTreeTab.tsx:13) · [数据窗](D:/tradingopen/apps/web/src/components/DataWindowTab.tsx:17) · [策略跳转](D:/tradingopen/apps/web/src/components/StrategyTesterTab.tsx:46)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| RIGHT01 对象树 | object-tree-dialog、getAllShapes、getAllStudies | 工作台只列 Pine 指标 | 列主序列、对比、绘图、指标、分组和窗格 | 选择与画布双向联动，隐藏、锁定和删除作用于正确 ID | DRAW02、PANE01、STUDY02 |
| RIGHT02 数据窗口 | 原版数据窗和导出字段 | 缓存尾 Bar 加指标摘要 | 订阅十字星并列完整 OHLCV、指标输出及缺失状态 | 跨图、跨周期、HLC 和未来空档无错值 | INTER01、SER09 |
| RIGHT03 商品详情与自选 | symbol-info-dialog、原版 Watchlist 平台接口 | 工作台有 WatchlistTab 和 SymbolDetailsPanel | 复用自有状态，接商品身份和统一格式 | 同名符号不混写，切换时状态与当前活动图一致 | BASE02、BASE03 |
| RIGHT04 右栏尺寸与布局 | 原版 widgetbar 为平台能力 | 现有侧栏模态和固定宽度 | 根据工作台需要做可调整宽度、窄屏切换与状态保存 | 改变宽度不丢视口时间，恢复后宽度和页签正确 | BASE02、BASE03 |
| RIGHT05 Pine 编辑器 | 工作台现有 Pine 流程 | 有 Monaco、运行服务与结果桥 | 明确同脚本跨图实例归属，保留错误定位 | 编译报错、重跑、切引擎和多图不会串到其他图 | BASE02、BASE03 |
| RIGHT06 策略测试器 | 图表范围 API 与自有策略模块 | 交易列表跳转落到空 setVisibleRange | 接异步范围请求并标注交易位置 | 已加载、需补载、无数据三种跳转正确反馈 | DATA06、AXIS13 |
| RIGHT07 回放工具条 | 工作台自有回放、原版时间轴契约 | 已有播放、单步、速度、退出 | 选 Bar、数据会话、取消与回实时保持原有功能 | 同一回放的切换周期和退出不会显示未来 Bar | DATA07、INTER08 |
| RIGHT08 告警与图上提醒 | 原版标记 API 与自有 Alerts | 已有 Webhook、价格/Pine 告警相关工作台组件 | 把已启用的提醒映射成兼容图上标记，用统一显示状态 | 切品种与禁用提醒后移除相应标记 | SER10 |
| RIGHT09 模拟交易与订单层 | 自有 Paper Trading 与平台 Broker 契约 | 已有快捷下单和简化订单线，数量 setter 为空 | 按自有交易状态渲染订单、仓位、成交量与状态 | 已成交、撤销、改单失败与旧图数据不会互相覆盖 | SER01、BASE02 |

### STUDY · 指标目录、设置、Pine 覆盖和模板

首选波次 3。区域默认优先级 P1。角色为Pine 桥与指标目录维护者。建议写入范围包括 pine-study-bridge.ts / pineStore.ts。 [Study API](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13988) · [指标模板 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/study-template-dialog.1e4a3250df7209707900.js) · [研究属性 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/study-property-pages-with-definitions.49669f6cdb5f430c10b2.js) · [Rust 入口](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:34) · [Pine 快照](D:/tradingopen/apps/web/src/chart/pine-study-bridge.ts:1029)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| STUDY01 指标目录静态核查 | library-studies、studies、元数据 | 20 个 Rust 内置 Pine 入口 | 整理静态名称、别名、产品和选项，建立逐项是否可迁移字段 | 目录中未知、隐藏、授权和实际可用项有独立状态 | BASE01、BASE02、PANE01 |
| STUDY02 指标实体与生命周期 | IStudyApi、getAllStudies、onStudyError | 已知模板异步触发，Map 未记录内置分支 | 统一 ID、成功错误与生命周期事件 | 同脚本双实例、未知指标和失败创建行为确定 | STUDY01、BASE03 |
| STUDY03 指标输入 | createStudy、输入定义、setInputValues | 初始参数忽略，setter 仅失效 | 按类型和元数据绑定输入，支持回显和重新求值 | 非法输入给出错误，失败保留上次成功输出 | STUDY02 |
| STUDY04 指标样式与编辑页 | study-property-pages-with-definitions | 已有 PineSettingsModal 与覆盖层部分样式 | 分清输入、样式、可见性、比例轴、预设和恢复 | 线/柱/填充/颜色/偏移和禁用状态可恢复 | STUDY03、PANE01 |
| STUDY05 指标窗格迁移 | mergeUp、unmerge、changePriceScale | 有副区与 overlay 概念，缺真实窗格 | 以统一实体归属实现迁移和独立价格刻度 | 同轴与新轴选择生效，撤销恢复源位置 | STUDY02、PANE01 |
| STUDY06 指标收藏和模板 | favorite-indicators、study-template-dialog | 原版 SaveLoadAdapter 有模板入口 | 支持收藏、模板应用、重名、排序和前导空格 | 过期模板中缺研究可报告并继续加载其他研究 | STUDY03、SAVE05 |
| STUDY07 内置量价与趋势 | 原版 Volume、OBV、Keltner、Pivot Points | 未进 Rust 内置目录或覆盖不齐 | 复用项目已有 Pine 标准库实现可核验的模板 | 对照初始化、样本缺失、偏移、异步重算 | STUDY01、STUDY03 |
| STUDY08 VWAP 与成交量分布 | 可见/固定区间、锚定 VWAP、缺数据警告 | 有基础 VWAP 模板，缺告警和 profile | 建立交易时段、起始锚点、数据分桶与标签 | 缺量、反向范围、部分加载和跨时段结果明确 | STUDY07、AXIS09 |
| STUDY09 PineJS 兼容（可选扩展） | custom_indicators_getter、PineJS、StudyMetaInfo | 当前自有 Pine 与 TV Backup 桥 | 明确自有脚本与原版 JS 自定义指标的输入、输出和选项差异 | 多序列、投影、offset、缺值、样式钩子逐项验收 | STUDY02、STUDY03 |
| STUDY10 覆盖层层级 | 原版 study pane views 与 source z-order | 当前 Canvas 2D 绘图及 DOM 表格混合 | 统一 plot、fill、bg、label、shape、line、box、table 的层级和窗格归属 | 同时间多输出不相互覆盖，截图按选项包含相关层 | PANE01、GPU02 |
| STUDY11 跨图快照 | 多实例图表与研究 ID | 不同 Rust Canvas 订阅同一 Pine 快照总线 | 事件带 chartId 和 revision，取消旧图异步任务 | 两个图同 scriptId 不重绘错误窗格，卸载能清理 | STUDY02、BASE02 |

### DRAW · 左栏绘图、对象编辑与命令

首选波次 3。区域默认优先级 P1。角色为绘图模型、工具栏及命令栈负责人。建议写入范围包括 DrawingToolbar.tsx / rust-overlay-renderer.ts。 [原版工具类型](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29473) · [原版图形对象](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12738) · [绘图工具栏 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/drawing-toolbar.e22124b593441fe5404a.js) · [对象编辑 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/new-edit-object-dialog.085c77106105c12777fe.js) · [Rust 工具栏](D:/tradingopen/apps/web/src/chart/DrawingToolbar.tsx:57) · [Rust API](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:481)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| DRAW01 工具目录与分组 | drawing-toolbar、line-tools-icons、97 标识 | 当前七种手绘工具、光标、磁吸和撤销 | 建立工具注册、参数、图标、热键与适用产品条件 | 每个支持工具选择后有可解释的点击行为和键盘反馈 | BASE02、BASE05、BASE06、PANE01 |
| DRAW02 绘图实体 | ILineDataSourceApi、shape IDs | 画线局部 React state | 统一稳定 ID、点位、属性、图层、归属和 revision | 工具栏手绘、API 创建和恢复共享同一模型 | DRAW01 |
| DRAW03 绘图命中和选择 | selection、onHoveredSourceChanged | 只有创建与预览 | 按绘图层级命中图形、控制点和重叠图形 | 线宽容差适配 DPR，可多选和键盘切换 | DRAW02、INTER01 |
| DRAW04 绘图拖动与编辑 | lt-property-pages、edit-object-dialog | 没有既有形状拖动或属性编辑 | 编辑锚点、整体移动、样式和锁定 | 最后一根 Bar 右侧可放竖线，锁定对象不可编辑 | DRAW03 |
| DRAW05 绘图命令历史 | undo、redo、删除确认 | 已有局部删末项和全部清空 | 用命令栈覆盖新增、修改、拖动、删除和批量动作 | 每次完整拖动只记一条，可撤销批量删除 | DRAW02 |
| DRAW06 分组、层级与对象树 | shapesGroupController、manage-drawings-dialog | 未实现组合、层次和对象原生菜单 | 实现分组、重命名、锁定、可见性、置顶和下移 | 修改组以后刷新恢复层级，同名对象仍有正确 ID | DRAW03、DRAW05 |
| DRAW07 图形 API | createShape、createMultipointShape、createAnchoredShape | createShape 只看价格 | 校验工具参数、时间和价格点、百分比定位和 Promise 错误 | 单点、多点、锚定、无效输入与实体删除可测 | DRAW02 |
| DRAW08 绘图模板和收藏 | favorite-drawings-api、外部模板 | Rust 无模板与收藏状态 | 与布局格式分开保存工具样式、收藏顺序和快捷入口 | 套用模板不改变点位，重名、更新、删除可测试 | DRAW02、SAVE05 |
| DRAW09 图像、文本和表格 | insert-image、chart-text-editor、tablecontext-menu | Pine 有表和标签，缺用户绘图入口 | 独立管理文本编辑、可选图片存储、表格焦点及导出 | 首次进入、取消、缩放换尺寸和保存恢复一致 | DRAW07 |
| DRAW10 交易测量与绘图 | 日期/价格区间、多空风险收益、测量 | 有一般测量，缺日期区间、风险收益、成交量选项 | 针对日历时间、Bar 数、交易 tick 与价格变动单测 | 跨休市区间、反向拖动、空历史和手动轴下读数正确 | DRAW07、AXIS08 |

### TOOLS · 绘图工具几何与交互实施

首选波次 3 至 4。区域默认优先级 P2。角色为各绘图工具组的几何负责人。建议写入范围包括 各工具组的独立几何、属性定义和夹具，工具栏注册由 DRAW01 整合。 [绘图工具 union](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29473) · [工具样式类型](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29230) · [属性页分包](D:/tradingopen/charting_library-master/charting_library/bundles/lt-property-pages-with-definitions.7750bdfe8b8d39e6ee0a.js)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| D01 光标、选择和缩放 | cursor、dot、arrow_cursor、eraser、measure、zoom | 基础工具的现有映射见附录 | 定义瞬时交互、连续工具、可取消状态与 Ctrl 组合键 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW01、DRAW03 |
| D02 基本线段、射线和箭头 | vertical_line、horizontal_line、cross_line、horizontal_ray、trend_line、info_line、trend_angle、arrow、ray、extended、arrow_up、arrow_down、arrow_left、arrow_right、arrow_marker、flag | 基础工具的现有映射见附录 | 统一单点/双点坐标、方向、延长、可编辑控制点 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW04、DRAW07 |
| D03 通道、回归、叉形与角度 | parallel_channel、disjoint_angle、flat_bottom、pitchfork、schiff_pitchfork_modified、schiff_pitchfork、inside_pitchfork、pitchfan、regression_trend | 基础工具的现有映射见附录 | 核对第三点与平行约束、斜率、偏移和量程 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW04、DRAW07 |
| D04 Fibonacci 工具 | fib_retracement、fib_trend_ext、fib_speed_resist_fan、fib_timezone、fib_trend_time、fib_circles、fib_spiral、fib_speed_resist_arcs、fib_channel、fib_wedge | 基础工具的现有映射见附录 | 定义层级、延长、镜像、反转、价格/时间基准及模板 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW04、DRAW07 |
| D05 Gann 工具 | gannbox、gannbox_square、gannbox_fixed、gannbox_fan | 基础工具的现有映射见附录 | 核对价格与时间比率在不同轴模式的行为 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW04、AXIS02 |
| D06 几何和路径 | double_curve、arc、rectangle、rotated_rectangle、circle、ellipse、triangle、polyline、path、curve、brush、highlighter | 基础工具的现有映射见附录 | 核对点数、闭合、编辑锚点、填充和命中 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW04、DRAW07 |
| D07 文字、标签和表格 | text、anchored_text、note、anchored_note、signpost、icon、emoji、sticker、price_label、price_note、balloon、comment、callout、text_note、table | 基础工具的现有映射见附录 | 核对数据锚定、屏幕锚定、文字编辑、缩放和持久化 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW07、DRAW09 |
| D08 形态、波浪和时间周期 | xabcd_pattern、cypher_pattern、abcd_pattern、triangle_pattern、3divers_pattern、head_and_shoulders、elliott_impulse_wave、elliott_triangle_wave、elliott_triple_combo、elliott_correction、elliott_double_combo、cyclic_lines、time_cycles、sine_line | 基础工具的现有映射见附录 | 固定点数和方向，区分手动画线与自动扫描 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW04、DRAW07 |
| D09 预测、风险收益和测量 | long_position、short_position、forecast、date_range、price_range、date_and_price_range、bars_pattern、ghost_feed、projection | 基础工具的现有映射见附录 | 校验价格、天数、Bar 数、成交量和风险收益标签 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW07、DRAW10 |
| D10 量价绘图 | anchored_vwap、fixed_range_volume_profile | 基础工具的现有映射见附录 | 处理交易会话、价格分桶、数据不充分和可见窗口变化 | 逐工具提交创建、取消、命中、编辑、可保存及无效输入用例 | DRAW07、STUDY08 |

### DATA · 行情会话、历史、实时、UDF

首选波次 1。区域默认优先级 P0。角色为会话、Rust 数据结构及协议负责人。建议写入范围包括 CryptoDatafeed / RustChartCanvas / wasm.rs。 [Datafeed API](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:261) · [UDF source](D:/tradingopen/charting_library-master/datafeeds/udf/src/udf-compatible-datafeed-base.ts:106) · [UDF 之前历史](D:/tradingopen/charting_library-master/datafeeds/udf/src/history-provider.ts:67) · [Rust 历史入口](D:/tradingopen/apps/web/src/chart/RustChartCanvas.tsx:367) · [Wasm 更新](D:/tradingopen/rust-charts/src/wasm.rs:52)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| DATA01 时间单位与 Bar 校验 | Datafeed Bar、symbol metadata | Wasm 校验列长、UTC 整数秒安全范围和 OHLCV；乱序排序，重复时间最后输入行优先。毫秒换算、周期边界和缺量策略仍待定义 | 统一 UTC 毫秒/秒与周期边界，入库严格校验 | 错长、乱序、重复、异常 OHLC、缺量与亚秒输入有定义 | BASE01、BASE06 |
| DATA02 会话与请求生命周期 | 原版 dataReady、resetData、onDataLoaded | React 局部 cancellation 有，事件未真实发布 | 会话 key 使用交易所、品种、周期、回放截止，统一请求版本 | 切品种时旧响应不能覆盖新图，重置不会跨会话 | DATA01 |
| DATA03 初始历史与实时合并 | getBars、subscribeBars | 历史 set_bars 替换实时尾部 | 基于时间键合并并定义冲突优先级，必要时保留修订元数据 | 历史/实时互相乱序、同时间多更新及新 Bar 均正确 | DATA01、DATA02 |
| DATA04 左端补载与锚点 | 原版滚动加载及请求限流 | 只有初始化与重置请求 | 露出左侧阈值、按需预取、同页并发去重、无数据游标和保锚前插 | 连续滚动只请求一次同页，加载后当前 Bar 坐标不抖动 | DATA02、DATA03 |
| DATA05 尾部追加、修订和原生 tick | Bar 的 last update、旧修复 | Wasm 忽略更早修订，原生不同桶直接追加 | 分开历史修改与实时尾部，避免破坏排序 | 旧 tick 和异常 OHLC 不会破坏坐标二分查找 | DATA01、DATA02 |
| DATA06 可见范围异步跳转 | setVisibleRange、时间范围查询 | 只读范围，写接口为空 | 先判定缓存、回补后定位、取消旧跳转 | 连续跳转只以最后请求为准，目标无行情有清晰错误 | DATA04、DATA05 |
| DATA07 回放会话和回实时 | 自有 ReplayDatafeed | 已有截断和步进，历史视口仍全量重置 | 回放保留视口、数据边界与实时状态 | 回放隐藏未来 Bar，恢复合并不会重复或漏掉尾部 | DATA03、DATA06 |
| DATA08 数据状态与断线 | data_status、loading_screen、连接状态 | 大多 console.warn，缺用户状态 | 定义缓存、加载、断线、重连、无数据、无效品种与错误 | 失败有重试和恢复，切换后旧状态及时清理 | DATA02 |
| DATA09 UDF 初始化与品种（可选扩展） | config、symbols、search、symbol_info | 自有 REST 配置，未接 UDF 合同 | 按需求接支持分辨率、批量组解析和扩展品种参数 | 有无群组搜索和未知品种均按协议返回 | BASE04 |
| DATA10 UDF 历史（可选扩展） | history、countback、nextTime、页顺序 | 无同协议分页 | 测试 earliestFirst/latestFirst、边界重复和部分页失败 | 遵守 `[from,to)`、保留分钟和日周月单位 | DATA09、DATA04 |
| DATA11 UDF 实时和报价（可选扩展） | DataPulseProvider、QuotesPulseProvider | 自有 WS 和 quote，缺 UDF 轮询 | 按协议提供 K 线、快速与常规报价轮询及退订 | 多个 listener 共享请求，销毁时计时器清理 | DATA09、DATA02 |
| DATA12 标记能力和时钟 | marks、timescale_marks、time | 宣告支持标记实际没有方法，时钟取客户端 | 先修能力声明与客户端时钟。通用标记及服务器时间接口接多数据源，UDF 作为 DATA09–DATA11 的扩展适配 | 不支持不会请求，两个 marker channel 独立，断线可识别 | BASE03 |

### SAVE · 布局、模板、导出与截图

首选波次 2。区域默认优先级 P0。角色为布局仓储、抓帧和导出负责人。建议写入范围包括 save-load-adapter.ts / services/api.ts / TopBar.tsx。 [原版存储接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12603) · [客户端快照](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11868) · [导出 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/export-data.aae444f8273ee2d54f9b.js) · [存储适配器](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:46) · [顶部保存](D:/tradingopen/apps/web/src/components/TopBar.tsx:197) · [Rust 截图](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:519)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| SAVE01 保存反馈 | saveChartToServer 成功、失败回调 | Rust 缺方法仍开启已保存提示 | 顶部等明确结果并展示服务端、本地、失败状态 | 模拟超时、权限、无方法和成功时反馈正确 | BASE01、BASE05 |
| SAVE02 布局列表和加载 | load-chart-dialog、list、remove | 已有存储代码，Rust 无列表流程 | 接打开、删除、重命名、另存及同名冲突 | 列表变更可恢复，切图前保留状态且读后台失败有反馈 | SAVE01、SAVE03 |
| SAVE03 版本和迁移 | 原版 saved_data、layout format | Rust 无引擎格式 | 以可版本化 schema 保存图表，旧 TradingView 内容保留并逐字段迁移 | 旧格式打开、未知实体部分迁移、部分数据失败可恢复 | BASE05 |
| SAVE04 访客、登录和重试 | 客户端 save/load adapters 与设置 | Web 部分模板本地，服务端端点已存在 | 明确定义账号和本地数据的落地及迁移 | 登录切换、同名和重复提交不互相覆盖 | SAVE01、SAVE03 |
| SAVE05 指标、图表与画线模板 | IExternalSaveLoadAdapter 的独立模板族 | 部分模板在现有 Web 适配器只走 localStorage | 统一使用约定的持久化入口，每类模板保留类型和兼容版本 | 所有模板可列、可保存、可应用、可删除 | SAVE03 |
| SAVE06 画线分离和组同步 | saveLineToolsAndGroups、reload | Rust 无状态出口 | 用 chartId、layoutId、symbol 和绘图组标识写入 | 图表换品种时只加载适用画线，同组状态不丢 | SAVE03、DRAW02 |
| SAVE07 数据导出 | export-data、exportData | 未接 Rust | 按原始值或显示值导出时间列、主图、对比、指标和可见范围 | HLC 不含 open，未知字段及非数值有明确编码 | SER01、AXIS08 |
| SAVE08 GPU 截图捕获 | take-chart-image、ClientSnapshotOptions | 截图为 drawImage 合成，无指定帧捕获 | 从可读渲染目标捕获，再合成指定层与样式 | WebGPU、WebGL2、DPR 1/2、深浅色和多窗格验证内容 | GPU02、GPU03 |
| SAVE09 快照分享及网络（可选扩展） | snapshot_url、share-chart-to-social-utils | 本地截图入口 | 已配置 URL 时可上传并返回链接，调用失败可重试 | 文件有效，错误后不误报，用户主动触发分享 | SAVE08 |
| SAVE10 布局自动保存与恢复 | onAutoSaveNeeded、auto_save_delay、load_last_chart | 未接 Rust 移动或绘图更新事件 | 以状态修订号节流自动保存与恢复 | 连续拖动只保存结束状态，多个并发写入按版本收敛 | SAVE03、BASE03 |

### GPU · 渲染、Wasm、构建与交付

首选波次 1。区域默认优先级 P1。角色为GPU、Wasm 及构建负责人。建议写入范围包括 render/gpu.rs / render/mod.rs / wasm.rs。 [原版渲染包](D:/tradingopen/charting_library-master/charting_library/bundles/library.6ef314468a2a940f40f4.js) · [原版入口](D:/tradingopen/charting_library-master/charting_library/sameorigin.html) · [GPU 初始化](D:/tradingopen/rust-charts/src/render/gpu.rs:67) · [渲染编排](D:/tradingopen/rust-charts/src/render/mod.rs:93) · [Web 构建与资源](D:/tradingopen/apps/web/vite.config.ts:67)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| GPU01 DPR 与裁剪 | 原版媒体/位图坐标和 axispanes | 已有 viewport 取整、像素辅助、scissor | 用统一 CSS 与物理尺寸，处理过大、零尺寸和恢复 | 1、1.25、1.5、2、3 DPR 的轴线和实体对齐 | BASE03、BASE06 |
| GPU02 图层顺序 | 原版 pane draw sources、十字星、标签 | Rust GPU 与 Canvas 2D 双层，部分覆盖叠在最上方 | 定义叠层顺序、scissor 和截图一致性 | 网格、覆盖、图形和十字星在多个窗格均有正常层次 | GPU01 |
| GPU03 GPU 后端回退 | 原版 Canvas 可运行路径与项目备份入口 | WebGL2 回退仅在 WebGPU adapter 缺失时触发 | 分类处理 adapter、surface、device 失败，必要时重建 canvas | 分别模拟不同失败点，成功回退或输出确定错误 | BASE03、BASE06 |
| GPU04 设备与表面恢复 | Surface Lost/Outdated 等 | 重配一次，其余记录日志 | 分开表面尺寸恢复与设备重建，保留数据和视口 | 切 display、后台返回、context loss 后画面恢复 | GPU03 |
| GPU05 数据到 GPU 性能 | 局部更新、聚合与可见区 | 已支持实例化和局部末 Bar | 为多序列定义按层失效，缓存可见数据 | 以固定数据规模记录帧耗时和内存，无明显退化 | GPU01、DATA01 |
| GPU06 Wasm ABI | Rust crate、绑定与 TS 消费 | 绑定产物现存，脚本缺端到端生成 | ABI 收敛、固定依赖、生成可重复，按常规入口加载 | 源码接口与 TS 类型一致，干净构建可生成所需产物 | BASE06 |
| GPU07 Web 打包与懒加载 | 四个 JS、iframe 与分包入口 | HTML 默认加载原版脚本，Vite 直接复制资源 | 让备份依赖从实际功能配置决定，建立构建与 MIME 验收 | Rust 页面选择、备份加载、非根路径及资源可达均可验证 | GPU06 |
| GPU08 原生入口 | 本地 Rust Winit 示例 | 生成模拟数据，Web 功能经 TS 实现 | 清点原生与 Web 共享核心及各自可用能力 | 原生 smoke 和 Web Wasm 数据/轴行为可分别验证 | BASE03、BASE06 |
| GPU09 字体与错误降级 | 字体和语言资源、加载屏 | Rust glyph、字体加载与日志 | 按需加载字形及语言字体，提供失效时的明确状态 | 中文、英文和可选 RTL 字符不掉字，fallback 可见 | BASE03、BASE06 |

### SET · 图表设置、语言、可访问性和嵌入

首选波次 3。区域默认优先级 P2。角色为设置、主题及语言负责人。建议写入范围包括 theme.rs / TradingOpen i18n / Settings components。 [原版 Widget 选项](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4520) · [主题 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/custom-themes-api.03c3a946dbdd9acb5770.js) · [设置对话框 bundle](D:/tradingopen/charting_library-master/charting_library/bundles/general-chart-properties-dialog.b8d24061f85e7c41e09e.js) · [Rust 主题](D:/tradingopen/rust-charts/src/wasm.rs:186)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| SET01 属性页与字段 | general-chart-properties-dialog、source-properties-editor | 现有主题按钮，Rust 无通用设置实现 | 按商品、状态栏、坐标轴、画布和交易相关字段建立配置 | 取消、确认、恢复默认和适用范围可验收 | AXIS01、SER01 |
| SET02 自定义主题 | custom-themes-api、overrides、主题模板 | Wasm set_theme 布尔，Widget 方法为空 | 用类型安全主题值和属性覆盖，支持深浅及模板 | 覆盖可合并、保存恢复，未识别键有反馈 | SET01、SAVE05 |
| SET03 价格日期时间格式器 | custom_formatters、dateFormat、timeHoursFormat | 每个区域各自格式化 | 共享数值、日期、量和时区设置 | 价格轴、图例、数据窗以及导出一致 | AXIS04 |
| SET04 语言与 RTL | 原版声明 21 个 locale | 工作台中英，绘图栏有英文硬编码 | 先覆盖现有语言，再按产品范围增加语言与方向 | 对话框、快捷键说明、轴与窄屏 RTL 可读 | SET01 |
| SET05 设置适配及优先级 | settings_adapter、saved_data、settings_overrides | 自有配置分散在 React/localStorage | 定义默认、应用级、用户级、布局级和当前图级优先顺序 | 确认后重载可重现，更改全局设置不会覆盖局部值 | SET01、SAVE03 |
| SET06 定制图标、访问和组件 | drawings_access、studies_access、headerReady | 侧栏和工具不按 adapter 能力查询 | 将产品角色、数据源、启用项和工具限制相连 | 禁用与隐藏行为可预期，键盘访问同样受配置 | BASE04 |
| SET07 嵌入资源与时机 | library_path、sameorigin.html、custom_css_url、Widget Options | Rust 直接 Canvas，备用需要原版资源 | 确认相对路径、iframe host 与备份可选集成 | 子路径部署、首次加载、错误状态和热切换入口正确 | GPU07 |

### PLAT · Trading Platform 条件功能

首选波次 4。区域默认优先级 可选。角色为交易接口与工作台模拟交易负责人。建议写入范围包括 独立 broker、quote、trade overlay 模块。 [原版产品边界](D:/tradingopen/charting_library-master/changelog.md:166) · [Broker Terminal](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10256) · [订单、仓位及执行接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11009) · [Rust 订单线](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| PLAT01 订单线 | createOrderLine 和 IOrderLineAdapter | Rust 有线价格文本，数量及部分颜色 setter 占位 | 支持拖价、改撤单、数量、提示、失败回滚和事件 | 同一订单多次更新幂等，后端失败恢复原价 | BASE04、RIGHT09 |
| PLAT02 仓位线 | createPositionLine、IPositionLineAdapter | 有简化文字和价格线 | 接盈亏、资金单位、关闭和反向仓位交互 | 长空状态、数量、失败回滚和移动显示一致 | BASE04、RIGHT09 |
| PLAT03 成交执行 | createExecutionShape 及 v29.4 多笔同 Bar | 缺执行形状接口 | 用 execution ID 表示同 Bar 多笔，定义重叠排序 | 同 Bar 至少两笔均显示并可查看详情 | BASE04、RIGHT09 |
| PLAT04 Broker 账户和权限 | IBrokerTerminal、IBrokerCommon、BrokerCustomUI | 有自有纸面账户 | 逐项映射账户、委托类型、可用资金、预览与警告 | 开户或切账号后的订单、仓位、成交状态不串 | BASE04、RIGHT09 |
| PLAT05 深度及报价 | subscribeDepth、quotes、盘前盘后 | 自有市场流未接平台 DOM | 定义快照/增量、价位排序、重新订阅和停盘行为 | 断线重连的 orderbook 不残留旧深度 | BASE04、RIGHT09 |
| PLAT06 自选、新闻、Widgetbar | 原版明确 Trading Platform 条件 | 工作台有自选，无原版 widgetbar/news 接口 | 按产品决定实现相应公开接口，保留自有产品状态 | 缺权限按约定反馈，新闻或报价刷新可限定活跃图 | BASE04、RIGHT09 |
| PLAT07 Tick 分辨率 | 原版 29.4 多 tick resolution | 当前以时间 Bar 为主 | 只注册实际可供给的 1T、10T 等分辨率 | 数据源分别供给各级，混合时间与 tick 时不会错误聚合 | BASE04、RIGHT09 |
| PLAT08 原版多图同步契约 | 原版 symbol/interval/time/dateRange/crosshair watched values | 实现部分工作台自己的同步 | 按平台条件提供 API 适配和事件映射 | 同步状态独立于是否处于双图或四图 | BASE04、RIGHT09 |

### DEMO · 参考仓库附带示例及数据服务

首选波次 4。区域默认优先级 可选。角色为示例、数据服务及扫描负责人。建议写入范围包括 独立 demo / scanner 模块。 [标准示例](D:/tradingopen/charting_library-master/index.html) · [会话工具](D:/tradingopen/charting_library-master/checksession.html) · [形态算法](D:/tradingopen/charting_library-master/harmonic-pattern-detector.js:32) · [实时服务](D:/tradingopen/charting_library-master/live_data_server.py:211) · [Yahoo Finance](D:/tradingopen/charting_library-master/yfinance_server.py:20)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| DEMO01 标准嵌入与移动页 | index、mobile_white、mobile_black | 工作台入口不同，原版示例保留 | 提炼可配置嵌入、主题、数据源和移动布局用例 | 桌面和移动各有最小示例可加载 | BASE04、DATA09、DRAW07 |
| DEMO02 CSS 主题和会话工具 | themed、themed.css、checksession | 现有主题切换，缺独立会话解析 UI | 对齐可配置主题和交易时段测试工具 | 自然时段、跨午夜、DST 和无效语法提示 | BASE04、DATA09、DRAW07 |
| DEMO03 原版测试页案例 | test.html | 无一比一测试页 | 归纳可执行的交互、菜单、状态和截图案例 | 用对照矩阵按 API 和可见区域验收 | BASE04、DATA09、DRAW07 |
| DEMO04 谐波算法共享模块 | harmonic-pattern-detector | 仅有工作台一般绘图和 Pine | 给六类形态分别定义摆动点、容差、置信度、完成区间 | Gartley、Bat、Butterfly、Crab、Shark、Cypher 固定输入可验证 | BASE04、DATA09、DRAW07 |
| DEMO05 扫描工作流及可视化 | 13 个扫描和行情页面 | Rust 无专项扫描入口 | 实现按品种、周期、过滤、排序和画线结果展示 | 同时多结果、无结果、重新扫描和清理可测 | BASE04、DATA09、DRAW07 |
| DEMO06 Yahoo Finance 与临时服务 | 两份 Python 示例与启动脚本 | 工作台有 Fastify 和加密数据提供端 | 逐项记路由、资产类型、会话和限制，按需求实现适配 | 接本地夹具验证股票、外汇、加密与错误反馈 | BASE04、DATA09、DRAW07 |

### QA · 集成与独立验收

首选波次 4。区域默认优先级 P0。角色为独立验收代理。建议写入范围包括 只读评审与按任务的测试夹具。 [现有渲染审计](D:/tradingopen/rust-charts/PARITY_AUDIT.md:22) · [现有 CI](D:/tradingopen/.github/workflows/ci.yml) · [Rust tests 与 bin](D:/tradingopen/rust-charts/Cargo.toml) · [Web 命令](D:/tradingopen/apps/web/package.json)

| 任务 | 原版接口或区域 | Rust 当前状态 | 建议修改 | 验收条件 | 前置 |
| --- | --- | --- | --- | --- | --- |
| QA01 合同矩阵验收 | API、动作、事件与 feature flags | 同名、空实现与实际能力混合 | 对照公开签名、返回类型、错误、事件生命周期与条件范围 | 每个已声明支持项都从真实入口调用通过 | BASE08、HEAD03、DATA06 |
| QA02 数据正确性验收 | Datafeed、常规市场行为 | 行情与视口有乱序和自动重置 | 以固定夹具测前插、修订、重连、回放与跨市场切换 | 无重复丢失，时间锚点和价格范围符合规则 | DATA03、DATA04、DATA05、DATA07 |
| QA03 主图与轴验收 | 18 样式、轴设置与时间轴 | 当前普通蜡烛覆盖较多 | 选取固定 OHLCV、低间距、极值、非正价格、盘中空档 | 各样式图形、图例、数据窗、导出一致 | SER03、AXIS10、STYLE01 |
| QA04 绘图端到端 | 97 工具、编辑、选择、布局状态 | 基础创建和撤销 | 按启用工具验证点位、拖拽、历史、对象树、持久化 | 旧布局、异步切图及窗口变化后结果可恢复 | DRAW04、DRAW05、DRAW07、SAVE06 |
| QA05 研究与 Pine 验收 | 静态目录及内置输出 | 20 个模板与自有 Pine | 对比预热、缺值、精度、偏移、设置与多图隔离 | 同名算法用固定数据给出差异，不以名称相同当作功能等价 | STUDY03、STUDY08、STUDY11 |
| QA06 移动、键盘与 GPU 验收 | 移动样例、可操作控件和主题 | 现有固定列宽及 GPU fallback | 覆盖窄屏、触摸、键盘、多 DPR、WebGPU/WebGL2、展示语言 | 主图可操作、标题无截断、截图包含指定图层 | INTER07、GPU04、SAVE08 |
| QA07 存储与导出验收 | 原版存储、图片和数据导出 | 存储无 Rust 接线，截图缺帧捕获 | 验证用户/访客/错误、schema 迁移、生成图片及列 | 恢复可重现，失败路径无伪成功 | SAVE03、SAVE04、SAVE07、SAVE08 |
| QA08 产品范围及发布验收 | Advanced Charts、Trading Platform 与附带示例 | 前序输出包含条件项 | 按已选范围检查 29.4 及相邻版本，记录退出条件 | 每一未上车功能有范围理由或依赖，可审计 | BASE08 |
| QA09 构建与可复现性验收 | Rust/Wasm/Web 现有入口 | 源码与产物未打通统一链路 | 运行 Rust 严格构建和 Web 类型检查、生产构建，核验产物出处 | 干净环境使用固定工具链可生成预期资源 | GPU06、GPU07 |

## 4. 执行时重点防回归的细节

### 行情、视口与回放

- 接口分别处理替换、追加、前插和修订。当前 `set_bars` 按数组最短长度读取、对时间取整、直接替换并重置视图。原生 tick 与 Wasm update 在旧时间上的行为也不同，先统一输入校验与排序。 [输入函数](D:/tradingopen/rust-charts/src/wasm.rs:52) · [序列合并](D:/tradingopen/rust-charts/src/data/series.rs:72)
- 区分严格可见、用于绘制的屏外预留区和用于补载的缓存区。补载时保留可见 Bar 的时间锚点，忽略旧会话响应。OHLCV 合并还应维护可见价格范围及图层失效。 [时间轴范围](D:/tradingopen/rust-charts/src/core/time_scale.rs:100) · [现有历史效果](D:/tradingopen/apps/web/src/chart/RustChartCanvas.tsx:367)
- 回放与实时各自维护数据会话。验证回放速度、单步、查找、暂停、返回实时、切品种和周期，避免早到实时消息穿透回放边界。 [回放入口](D:/tradingopen/apps/web/src/chart/replay-datafeed.ts:143)

### 绘图、研究与图表元数据

- 展示式副区目前按研究分别算局部范围，但缺真实 Pane/Axis 对象。每项研究保存 chartId、paneId、axisId、seriesId 和自身输入修订号。 [副区绘制](D:/tradingopen/apps/web/src/chart/rust-overlay-renderer.ts:633) · [Pine 快照](D:/tradingopen/apps/web/src/chart/pine-study-bridge.ts:1029)
- 用户控件、右键、键盘、Widget API、图表对象树指向同一份实体和命令历史。绘图用时间及价格或屏幕锚点表达。鼠标命中使用当前显示像素，保存恢复保留源坐标。 [Rust 创建形状](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:481) · [原版图形接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12738)
- 报价、图例、轴标签、数据窗和导出采用已选择的系列及价格格式，根据样式确定字段。HLC Bars 去除 Open，在图例和导出中同步。 [HLC 版本说明](D:/tradingopen/charting_library-master/changelog.md:61)

### 运行、存储与导出

- 保存返回服务端成功、访客本地成功或失败。单独记录旧 TradingView 布局的原始内容与迁移摘要。测试部分不可转换的图层，加载时保留能识别的数据。 [顶部保存](D:/tradingopen/apps/web/src/components/TopBar.tsx:196) · [存储适配](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:46)
- GPU 回退分 adapter、surface、device 三段处理。渲染帧捕获单独等待和校验，给 DPR、主题、窗格及覆盖层加稳定夹具。源码中 Canvas 合成已存在，截图内容须在两个后端单独验证。 [GPU 初始化](D:/tradingopen/rust-charts/src/render/gpu.rs:67) · [截图合成](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:519)
- 独立 Rust 的样式、日历和数据规则可单测。Web 入口按源码生成相符的 Wasm。最小构建验证执行 `cargo test --locked`、`cargo check --locked --target wasm32-unknown-unknown --lib`、`pnpm --filter @tradingopen/web typecheck`、`pnpm --filter @tradingopen/web test`、`pnpm --filter @tradingopen/web build`。 [Rust crate](D:/tradingopen/rust-charts/Cargo.toml) · [现有 Web CI](D:/tradingopen/.github/workflows/ci.yml)

## 5. 原版兼容矩阵

主接口用本地 TypeScript 语法树提取，重载按成员名去重。同名状态依据当前 Rust 对象字面量及调用路径。嵌套接口逐项列出。平台条件以产品声明和发布说明为准。

| 主接口 | 参考唯一成员 | Rust 同名项 | Rust 缺失项 |
| --- | ---: | ---: | ---: |
| `IChartWidgetApi` | 78 | 17 | 61 |
| `IChartingLibraryWidget` | 79 | 9 | 70 |

### IChartWidgetApi

78 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10418)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `onDataLoaded` | [L10432](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10432) | 占位，能登记，未发布。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:469) |
| `onSymbolChanged` | [L10442](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10442) | 占位，能登记，未发布。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:470) |
| `onIntervalChanged` | [L10473](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10473) | 占位，能登记，未发布。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:471) |
| `onVisibleRangeChanged` | [L10488](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10488) | 占位，能登记，未发布。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:468) |
| `onChartTypeChanged` | [L10501](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10501) | 适配器缺少对应成员 |
| `dataReady` | [L10515](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10515) | 适配器缺少对应成员 |
| `crossHairMoved` | [L10528](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10528) | 适配器缺少对应成员 |
| `onHoveredSourceChanged` | [L10534](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10534) | 适配器缺少对应成员 |
| `setVisibleRange` | [L10549](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10549) | 空实现。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:412) |
| `setSymbol` | [L10564](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10564) | 适配器缺少对应成员 |
| `setResolution` | [L10579](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10579) | 适配器缺少对应成员 |
| `setChartType` | [L10592](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10592) | 空实现。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:507) |
| `resetData` | [L10603](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10603) | 适配器缺少对应成员 |
| `executeActionById` | [L10619](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10619) | 部分，只有 chartReset。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:500) |
| `getCheckableActionState` | [L10633](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10633) | 适配器缺少对应成员 |
| `refreshMarks` | [L10643](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10643) | 适配器缺少对应成员 |
| `clearMarks` | [L10654](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10654) | 适配器缺少对应成员 |
| `getAllShapes` | [L10665](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10665) | 适配器缺少对应成员 |
| `getAllStudies` | [L10676](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10676) | 部分，内置分支未写入 Map。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:396) |
| `getPriceToBarRatio` | [L10687](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10687) | 适配器缺少对应成员 |
| `setPriceToBarRatio` | [L10699](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10699) | 适配器缺少对应成员 |
| `isPriceToBarRatioLocked` | [L10709](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10709) | 适配器缺少对应成员 |
| `setPriceToBarRatioLocked` | [L10721](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10721) | 适配器缺少对应成员 |
| `getAllPanesHeight` | [L10732](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10732) | 适配器缺少对应成员 |
| `setAllPanesHeight` | [L10743](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10743) | 适配器缺少对应成员 |
| `maximizeChart` | [L10752](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10752) | 适配器缺少对应成员 |
| `isMaximized` | [L10758](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10758) | 适配器缺少对应成员 |
| `restoreChart` | [L10767](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10767) | 适配器缺少对应成员 |
| `availableZOrderOperations` | [L10778](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10778) | 适配器缺少对应成员 |
| `sendToBack` | [L10789](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10789) | 适配器缺少对应成员 |
| `bringToFront` | [L10800](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10800) | 适配器缺少对应成员 |
| `bringForward` | [L10811](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10811) | 适配器缺少对应成员 |
| `sendBackward` | [L10822](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10822) | 适配器缺少对应成员 |
| `createStudy` | [L10835](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10835) | 部分，20 个模板，参数与异步完成语义有差异。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:342) |
| `getStudyById` | [L10847](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10847) | 部分，setter 及实体检查不完整。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:372) |
| `getSeries` | [L10858](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10858) | 适配器缺少对应成员 |
| `createShape` | [L10873](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10873) | 部分，只按价格添加横线。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:481) |
| `createMultipointShape` | [L10900](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10900) | 适配器缺少对应成员 |
| `createAnchoredShape` | [L10914](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10914) | 适配器缺少对应成员 |
| `getShapeById` | [L10928](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10928) | 适配器缺少对应成员 |
| `removeEntity` | [L10940](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10940) | 部分，只删适配器注册项。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:389) |
| `removeAllShapes` | [L10950](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10950) | 适配器缺少对应成员 |
| `removeAllStudies` | [L10960](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10960) | 适配器缺少对应成员 |
| `selection` | [L10970](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10970) | 适配器缺少对应成员 |
| `showPropertiesDialog` | [L10982](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10982) | 适配器缺少对应成员 |
| `createStudyTemplate` | [L10995](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10995) | 适配器缺少对应成员 |
| `applyStudyTemplate` | [L11006](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11006) | 适配器缺少对应成员 |
| `createOrderLine` | [L11033](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11033) | 平台条件，简化线。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:477) |
| `createPositionLine` | [L11065](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11065) | 平台条件，简化线。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:473) |
| `createExecutionShape` | [L11084](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11084) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `symbol` | [L11094](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11094) | 适配器缺少对应成员 |
| `symbolExt` | [L11104](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11104) | 适配器缺少对应成员 |
| `resolution` | [L11114](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11114) | 适配器缺少对应成员 |
| `getVisibleRange` | [L11124](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11124) | 部分，读取预留渲染范围。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:403) |
| `priceFormatter` | [L11132](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11132) | 适配器缺少对应成员 |
| `chartType` | [L11140](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11140) | 适配器缺少对应成员 |
| `getTimezoneApi` | [L11144](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11144) | 适配器缺少对应成员 |
| `getPanes` | [L11154](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11154) | 部分，返回一个主窗格。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:439) |
| `exportData` | [L11183](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11183) | 适配器缺少对应成员 |
| `setDragExportEnabled` | [L11205](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11205) | 适配器缺少对应成员 |
| `canZoomOut` | [L11218](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11218) | 适配器缺少对应成员 |
| `zoomOut` | [L11222](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11222) | 适配器缺少对应成员 |
| `setZoomEnabled` | [L11233](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11233) | 适配器缺少对应成员 |
| `setScrollEnabled` | [L11244](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11244) | 适配器缺少对应成员 |
| `shapesGroupController` | [L11255](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11255) | 适配器缺少对应成员 |
| `barTimeToEndOfPeriod` | [L11260](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11260) | 适配器缺少对应成员 |
| `endOfPeriodToBarTime` | [L11265](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11265) | 适配器缺少对应成员 |
| `getTimeScale` | [L11275](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11275) | 部分，实际坐标配固定间距和偏移。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `isSelectBarRequested` | [L11286](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11286) | 适配器缺少对应成员 |
| `requestSelectBar` | [L11303](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11303) | 适配器缺少对应成员 |
| `cancelSelectBar` | [L11313](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11313) | 适配器缺少对应成员 |
| `loadChartTemplate` | [L11319](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11319) | 适配器缺少对应成员 |
| `marketStatus` | [L11323](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11323) | 适配器缺少对应成员 |
| `setTimeFrame` | [L11340](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11340) | 适配器缺少对应成员 |
| `getLineToolsState` | [L11346](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11346) | 适配器缺少对应成员 |
| `applyLineToolsState` | [L11352](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11352) | 适配器缺少对应成员 |
| `reloadLineToolsFromServer` | [L11359](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11359) | 适配器缺少对应成员 |
| `intradayInactivityGaps` | [L11368](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11368) | 适配器缺少对应成员 |

### IChartingLibraryWidget

79 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11374)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `headerReady` | [L11378](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11378) | 适配器缺少对应成员 |
| `onChartReady` | [L11384](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11384) | 部分，注册后立即回调。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:513) |
| `onGrayedObjectClicked` | [L11390](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11390) | 适配器缺少对应成员 |
| `onShortcut` | [L11403](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11403) | 适配器缺少对应成员 |
| `subscribe` | [L11410](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11410) | 空实现。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:514) |
| `unsubscribe` | [L11417](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11417) | 空实现。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:515) |
| `chart` | [L11424](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11424) | 适配器缺少对应成员 |
| `getLanguage` | [L11430](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11430) | 适配器缺少对应成员 |
| `setSymbol` | [L11437](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11437) | 适配器缺少对应成员 |
| `remove` | [L11441](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11441) | 空实现。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:518) |
| `closePopupsAndDialogs` | [L11445](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11445) | 适配器缺少对应成员 |
| `selectLineTool` | [L11452](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11452)、[L11458](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11458)、[L11465](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11465)、[L11472](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11472)、[L11479](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11479) | 适配器缺少对应成员 |
| `selectedLineTool` | [L11485](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11485) | 适配器缺少对应成员 |
| `save` | [L11492](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11492) | 适配器缺少对应成员 |
| `load` | [L11499](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11499) | 适配器缺少对应成员 |
| `getSavedCharts` | [L11505](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11505) | 适配器缺少对应成员 |
| `loadChartFromServer` | [L11511](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11511) | 适配器缺少对应成员 |
| `saveChartToServer` | [L11519](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11519) | 适配器缺少对应成员 |
| `removeChartFromServer` | [L11526](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11526) | 适配器缺少对应成员 |
| `onContextMenu` | [L11558](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11558) | 适配器缺少对应成员 |
| `createButton` | [L11575](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11575)、[L11583](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11583)、[L11589](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11589) | 适配器缺少对应成员 |
| `removeButton` | [L11603](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11603) | 适配器缺少对应成员 |
| `createDropdown` | [L11653](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11653) | 适配器缺少对应成员 |
| `showNoticeDialog` | [L11658](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11658) | 适配器缺少对应成员 |
| `showConfirmDialog` | [L11664](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11664) | 适配器缺少对应成员 |
| `showLoadChartDialog` | [L11668](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11668) | 适配器缺少对应成员 |
| `showSaveAsChartDialog` | [L11672](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11672) | 适配器缺少对应成员 |
| `symbolInterval` | [L11676](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11676) | 适配器缺少对应成员 |
| `mainSeriesPriceFormatter` | [L11680](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11680) | 适配器缺少对应成员 |
| `getIntervals` | [L11686](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11686) | 适配器缺少对应成员 |
| `getStudiesList` | [L11692](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11692) | 当前可读，目录仅 20 项。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:512) |
| `getStudyInputs` | [L11701](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11701) | 适配器缺少对应成员 |
| `getStudyStyles` | [L11712](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11712) | 适配器缺少对应成员 |
| `addCustomCSSFile` | [L11718](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11718) | 适配器缺少对应成员 |
| `applyOverrides` | [L11724](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11724) | 空实现。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:517) |
| `applyStudiesOverrides` | [L11732](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11732) | 适配器缺少对应成员 |
| `watchList` | [L11747](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11747) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `news` | [L11753](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11753) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `widgetbar` | [L11759](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11759) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `activeChart` | [L11769](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11769) | 工作台调用入口，对象能力部分符合。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:511) |
| `activeChartIndex` | [L11775](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11775) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setActiveChart` | [L11786](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11786) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `chartsCount` | [L11792](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11792) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `unloadUnusedCharts` | [L11810](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11810) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `layout` | [L11816](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11816) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLayout` | [L11822](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11822) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `layoutName` | [L11828](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11828) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `resetLayoutSizes` | [L11835](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11835) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `changeTheme` | [L11843](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11843) | 空实现，React props 另有深浅色入口。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:516) |
| `getTheme` | [L11854](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11854) | 适配器缺少对应成员 |
| `takeScreenshot` | [L11860](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11860) | 适配器缺少对应成员 |
| `takeClientScreenshot` | [L11868](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11868) | 部分，Canvas 合成，无已呈现帧捕获。 [当前实现](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:519) |
| `lockAllDrawingTools` | [L11874](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11874) | 适配器缺少对应成员 |
| `hideAllDrawingTools` | [L11880](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11880) | 适配器缺少对应成员 |
| `magnetEnabled` | [L11886](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11886) | 适配器缺少对应成员 |
| `magnetMode` | [L11892](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11892) | 适配器缺少对应成员 |
| `symbolSync` | [L11905](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11905) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `intervalSync` | [L11916](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11916) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `crosshairSync` | [L11927](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11927) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `timeSync` | [L11938](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11938) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `dateRangeSync` | [L11949](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11949) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `startFullscreen` | [L11953](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11953) | 适配器缺少对应成员 |
| `exitFullscreen` | [L11957](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11957) | 适配器缺少对应成员 |
| `undoRedoState` | [L11961](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11961) | 适配器缺少对应成员 |
| `navigationButtonsVisibility` | [L11967](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11967) | 适配器缺少对应成员 |
| `paneButtonsVisibility` | [L11973](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11973) | 适配器缺少对应成员 |
| `dateFormat` | [L11979](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11979) | 适配器缺少对应成员 |
| `timeHoursFormat` | [L11983](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11983) | 适配器缺少对应成员 |
| `currencyAndUnitVisibility` | [L11990](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11990) | 适配器缺少对应成员 |
| `setDebugMode` | [L11996](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:11996) | 适配器缺少对应成员 |
| `drawOnAllChartsEnabled` | [L12003](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12003) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `clearUndoHistory` | [L12015](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12015) | 适配器缺少对应成员 |
| `supportedChartTypes` | [L12026](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12026) | 适配器缺少对应成员 |
| `watermark` | [L12033](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12033) | 适配器缺少对应成员 |
| `customSymbolStatus` | [L12042](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12042) | 适配器缺少对应成员 |
| `setCSSCustomProperty` | [L12054](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12054) | 适配器缺少对应成员 |
| `getCSSCustomPropertyValue` | [L12066](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12066) | 适配器缺少对应成员 |
| `customThemes` | [L12072](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12072) | 适配器缺少对应成员 |
| `resetCache` | [L12078](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12078) | 适配器缺少对应成员 |

### ITimeScaleApi

11 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14260)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `coordinateToTime` | [L14262](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14262) | 可读，按 CSS 像素转换到 Wasm。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `barSpacingChanged` | [L14267](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14267) | 只登记监听器。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `rightOffsetChanged` | [L14272](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14272) | 只登记监听器。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `setRightOffset` | [L14274](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14274) | 适配器缺少对应成员 |
| `setBarSpacing` | [L14276](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14276) | 适配器缺少对应成员 |
| `barSpacing` | [L14278](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14278) | 常量 8。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `rightOffset` | [L14280](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14280) | 常量 5。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `width` | [L14282](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14282) | 可读。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:416) |
| `defaultRightOffset` | [L14284](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14284) | 适配器缺少对应成员 |
| `defaultRightOffsetPercentage` | [L14286](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14286) | 适配器缺少对应成员 |
| `usePercentageRightOffset` | [L14295](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14295) | 适配器缺少对应成员 |

### IPaneApi

14 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13197)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `hasMainSeries` | [L13199](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13199) | 适配器缺少对应成员 |
| `getLeftPriceScales` | [L13204](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13204) | 适配器缺少对应成员 |
| `getRightPriceScales` | [L13209](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13209) | 适配器缺少对应成员 |
| `getMainSourcePriceScale` | [L13214](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13214) | 仅供主图区。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:439) |
| `getPriceScaleById` | [L13219](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13219) | 适配器缺少对应成员 |
| `getHeight` | [L13221](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13221) | 主图区的尺寸。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:439) |
| `setHeight` | [L13223](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13223) | 适配器缺少对应成员 |
| `moveTo` | [L13225](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13225) | 适配器缺少对应成员 |
| `paneIndex` | [L13227](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13227) | 适配器缺少对应成员 |
| `collapse` | [L13229](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13229) | 适配器缺少对应成员 |
| `restore` | [L13231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13231) | 适配器缺少对应成员 |
| `isCollapsed` | [L13233](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13233) | 适配器缺少对应成员 |
| `setMaximized` | [L13235](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13235) | 适配器缺少对应成员 |
| `isMaximized` | [L13237](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13237) | 适配器缺少对应成员 |

### IPriceScaleApi

16 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13639)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `getMode` | [L13641](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13641) | 常量线性。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:439) |
| `setMode` | [L13646](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13646) | 适配器缺少对应成员 |
| `isInverted` | [L13648](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13648) | 常量 false。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:439) |
| `setInverted` | [L13653](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13653) | 适配器缺少对应成员 |
| `isLocked` | [L13657](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13657) | 适配器缺少对应成员 |
| `setLocked` | [L13662](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13662) | 适配器缺少对应成员 |
| `isAutoScale` | [L13666](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13666) | 适配器缺少对应成员 |
| `setAutoScale` | [L13671](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13671) | 适配器缺少对应成员 |
| `getVisiblePriceRange` | [L13677](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13677) | 读当前主轴。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:439) |
| `setVisiblePriceRange` | [L13682](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13682) | 适配器缺少对应成员 |
| `hasMainSeries` | [L13684](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13684) | 适配器缺少对应成员 |
| `getStudies` | [L13686](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13686) | 适配器缺少对应成员 |
| `currency` | [L13688](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13688) | 适配器缺少对应成员 |
| `setCurrency` | [L13693](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13693) | 适配器缺少对应成员 |
| `unit` | [L13695](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13695) | 适配器缺少对应成员 |
| `setUnit` | [L13700](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13700) | 适配器缺少对应成员 |

### IStudyApi

21 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13988)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `isUserEditEnabled` | [L13994](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13994) | 恒为 true。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:372) |
| `setUserEditEnabled` | [L14000](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14000) | 适配器缺少对应成员 |
| `getInputsInfo` | [L14004](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14004) | 适配器缺少对应成员 |
| `getInputValues` | [L14008](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14008) | 适配器缺少对应成员 |
| `setInputValues` | [L14014](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14014) | 只失效，不更新输入。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:372) |
| `getStyleInfo` | [L14018](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14018) | 适配器缺少对应成员 |
| `getStyleValues` | [L14022](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14022) | 适配器缺少对应成员 |
| `mergeUp` | [L14026](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14026) | 适配器缺少对应成员 |
| `mergeDown` | [L14030](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14030) | 适配器缺少对应成员 |
| `unmergeUp` | [L14034](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14034) | 适配器缺少对应成员 |
| `unmergeDown` | [L14038](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14038) | 适配器缺少对应成员 |
| `paneIndex` | [L14044](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14044) | 适配器缺少对应成员 |
| `changePriceScale` | [L14050](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14050) | 适配器缺少对应成员 |
| `isVisible` | [L14056](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14056) | 适配器缺少对应成员 |
| `setVisible` | [L14062](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14062) | 适配器缺少对应成员 |
| `bringToFront` | [L14066](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14066) | 适配器缺少对应成员 |
| `sendToBack` | [L14070](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14070) | 适配器缺少对应成员 |
| `applyOverrides` | [L14078](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14078) | 仅更新已登记实体，内置 Map 不完整。 [嵌套代理](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:372) |
| `applyToEntireLayout` | [L14083](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14083) | 适配器缺少对应成员 |
| `onDataLoaded` | [L14098](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14098) | 适配器缺少对应成员 |
| `onStudyError` | [L14113](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14113) | 适配器缺少对应成员 |

### ILineDataSourceApi

16 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12738)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `isSelectionEnabled` | [L12743](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12743) | 适配器缺少对应成员 |
| `setSelectionEnabled` | [L12748](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12748) | 适配器缺少对应成员 |
| `isSavingEnabled` | [L12753](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12753) | 适配器缺少对应成员 |
| `setSavingEnabled` | [L12758](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12758) | 适配器缺少对应成员 |
| `isShowInObjectsTreeEnabled` | [L12763](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12763) | 适配器缺少对应成员 |
| `setShowInObjectsTreeEnabled` | [L12768](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12768) | 适配器缺少对应成员 |
| `isUserEditEnabled` | [L12773](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12773) | 适配器缺少对应成员 |
| `setUserEditEnabled` | [L12778](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12778) | 适配器缺少对应成员 |
| `bringToFront` | [L12782](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12782) | 适配器缺少对应成员 |
| `sendToBack` | [L12786](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12786) | 适配器缺少对应成员 |
| `getProperties` | [L12791](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12791) | 适配器缺少对应成员 |
| `setProperties` | [L12797](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12797) | 适配器缺少对应成员 |
| `getPoints` | [L12801](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12801) | 适配器缺少对应成员 |
| `setPoints` | [L12808](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12808) | 适配器缺少对应成员 |
| `getAnchoredPosition` | [L12812](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12812) | 适配器缺少对应成员 |
| `setAnchoredPosition` | [L12820](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12820) | 适配器缺少对应成员 |

### ITimezoneApi

4 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14297)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `availableTimezones` | [L14299](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14299) | 适配器缺少对应成员 |
| `getTimezone` | [L14301](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14301) | 适配器缺少对应成员 |
| `setTimezone` | [L14303](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14303) | 适配器缺少对应成员 |
| `onTimezoneChanged` | [L14316](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:14316) | 适配器缺少对应成员 |

### IExternalSaveLoadAdapter

18 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12603)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `getAllCharts` | [L12608](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12608) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:46) |
| `removeChart` | [L12613](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12613) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:74) |
| `saveChart` | [L12619](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12619) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:92) |
| `getChartContent` | [L12625](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12625) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:126) |
| `getAllStudyTemplates` | [L12630](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12630) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:149) |
| `removeStudyTemplate` | [L12635](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12635) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:165) |
| `saveStudyTemplate` | [L12640](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12640) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:182) |
| `getStudyTemplateContent` | [L12646](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12646) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:210) |
| `getDrawingTemplates` | [L12652](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12652) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:232) |
| `loadDrawingTemplate` | [L12659](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12659) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:247) |
| `removeDrawingTemplate` | [L12665](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12665) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:264) |
| `saveDrawingTemplate` | [L12672](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12672) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:283) |
| `getChartTemplateContent` | [L12680](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12680) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:307) |
| `getAllChartTemplates` | [L12686](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12686) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:317) |
| `saveChartTemplate` | [L12693](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12693) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:322) |
| `removeChartTemplate` | [L12699](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12699) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:331) |
| `saveLineToolsAndGroups` | [L12707](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12707) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:338) |
| `loadLineToolsAndGroups` | [L12718](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12718) | 现有存储适配器有实现。Rust Widget 未接。 [当前存储实现](D:/tradingopen/apps/web/src/chart/save-load-adapter.ts:347) |

### IDatafeedChartApi

11 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:261)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `getMarks` | [L276](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:276) | CryptoDatafeed 宣告支持，未提供该方法 |
| `getTimescaleMarks` | [L289](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:289) | CryptoDatafeed 宣告支持，未提供该方法 |
| `getServerTime` | [L298](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:298) | 返回客户端时间。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:148) |
| `searchSymbols` | [L308](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:308) | 目前未消费 searchSource。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:152) |
| `resolveSymbol` | [L317](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:317) | 现有 CryptoDatafeed 提供。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:176) |
| `getBars` | [L327](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:327) | 现有 CryptoDatafeed 提供。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:238) |
| `subscribeBars` | [L338](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:338) | 现有 CryptoDatafeed 提供。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:290) |
| `unsubscribeBars` | [L344](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:344) | 现有 CryptoDatafeed 提供。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:313) |
| `subscribeDepth` | [L353](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:353) | 适配器缺少对应成员 |
| `unsubscribeDepth` | [L360](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:360) | 适配器缺少对应成员 |
| `getVolumeProfileResolutionForPeriod` | [L374](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:374) | 适配器缺少对应成员 |

### IExternalDatafeed

1 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:402)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `onReady` | [L409](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:409) | 现有 CryptoDatafeed 提供。 [当前数据源](D:/tradingopen/apps/web/src/chart/crypto-datafeed.ts:120) |

### IDatafeedQuotesApi

3 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:377)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `getQuotes` | [L385](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:385) | 适配器缺少对应成员 |
| `subscribeQuotes` | [L394](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:394) | 适配器缺少对应成员 |
| `unsubscribeQuotes` | [L400](D:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts:400) | 适配器缺少对应成员 |

### ISettingsAdapter

3 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13836)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `initialSettings` | [L13838](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13838) | 适配器缺少对应成员 |
| `setValue` | [L13840](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13840) | 适配器缺少对应成员 |
| `removeValue` | [L13842](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13842) | 适配器缺少对应成员 |

### ICustomThemesApi

2 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12303)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `applyCustomThemes` | [L12311](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12311) | 适配器缺少对应成员 |
| `resetCustomThemes` | [L12315](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12315) | 适配器缺少对应成员 |

### IBrokerTerminal

19 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10256)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `placeOrder` | [L10267](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10267) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `previewOrder` | [L10275](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10275) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `modifyOrder` | [L10288](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10288) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `cancelOrder` | [L10294](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10294) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `cancelOrders` | [L10304](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10304) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `reversePosition` | [L10313](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10313) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `closePosition` | [L10323](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10323) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `closeIndividualPosition` | [L10333](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10333) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `editPositionBrackets` | [L10343](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10343) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `editIndividualPositionBrackets` | [L10352](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10352) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `leverageInfo` | [L10357](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10357) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLeverage` | [L10362](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10362) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `previewLeverage` | [L10367](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10367) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `subscribeEquity` | [L10373](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10373) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `subscribeMarginAvailable` | [L10380](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10380) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `subscribePipValue` | [L10389](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10389) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `unsubscribePipValue` | [L10396](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10396) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `unsubscribeMarginAvailable` | [L10403](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10403) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `unsubscribeEquity` | [L10409](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:10409) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |

### IBrokerCommon

16 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9810)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `chartContextMenuActions` | [L9821](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9821) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `isTradable` | [L9829](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9829) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `connectionStatus` | [L9838](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9838) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `orders` | [L9842](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9842) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `ordersHistory` | [L9851](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9851) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `positions` | [L9856](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9856) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `individualPositions` | [L9861](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9861) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `executions` | [L9867](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9867) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `symbolInfo` | [L9872](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9872) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `accountManagerInfo` | [L9876](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9876) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `formatter` | [L9882](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9882) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `spreadFormatter` | [L9887](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9887) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `quantityFormatter` | [L9892](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9892) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getOrderDialogOptions` | [L9899](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9899) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getPositionDialogOptions` | [L9906](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9906) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getSymbolSpecificTradingOptions` | [L9911](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9911) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |

### IBrokerAccountInfo

3 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9787)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `accountsMetainfo` | [L9795](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9795) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `currentAccount` | [L9799](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9799) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCurrentAccount` | [L9808](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:9808) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |

### IOrderLineAdapter

54 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12878)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `remove` | [L12882](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12882) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `onModify` | [L12888](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12888)、[L12895](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12895) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `onMove` | [L12901](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12901)、[L12908](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12908) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `onMoving` | [L12914](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12914)、[L12921](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12921) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `onCancel` | [L12927](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12927)、[L12934](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12934) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getPrice` | [L12938](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12938) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setPrice` | [L12944](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12944) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getText` | [L12948](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12948) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setText` | [L12954](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12954) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getTooltip` | [L12958](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12958) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setTooltip` | [L12964](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12964) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getModifyTooltip` | [L12968](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12968) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setModifyTooltip` | [L12974](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12974) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCancelTooltip` | [L12978](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12978) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCancelTooltip` | [L12984](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12984) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantity` | [L12988](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12988) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantity` | [L12994](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12994) | 调用后只返回自身，未修改状态。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getEditable` | [L12998](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12998) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setEditable` | [L13004](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13004) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCancellable` | [L13008](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13008) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCancellable` | [L13014](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13014) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getExtendLeft` | [L13018](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13018) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setExtendLeft` | [L13024](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13024) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineLength` | [L13028](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13028) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineLengthUnit` | [L13032](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13032) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineLength` | [L13042](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13042) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineStyle` | [L13046](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13046) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineStyle` | [L13052](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13052) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getLineWidth` | [L13056](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13056) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineWidth` | [L13062](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13062) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyFont` | [L13066](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13066) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyFont` | [L13077](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13077) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityFont` | [L13081](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13081) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityFont` | [L13092](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13092) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineColor` | [L13096](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13096) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineColor` | [L13102](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13102) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyBorderColor` | [L13106](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13106) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyBorderColor` | [L13112](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13112) | 调用后只返回自身，未修改状态。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyBackgroundColor` | [L13116](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13116) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyBackgroundColor` | [L13122](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13122) | 调用后只返回自身，未修改状态。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyTextColor` | [L13126](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13126) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyTextColor` | [L13132](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13132) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityBorderColor` | [L13136](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13136) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityBorderColor` | [L13142](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13142) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityBackgroundColor` | [L13146](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13146) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityBackgroundColor` | [L13152](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13152) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityTextColor` | [L13156](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13156) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityTextColor` | [L13162](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13162) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCancelButtonBorderColor` | [L13166](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13166) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCancelButtonBorderColor` | [L13172](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13172) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCancelButtonBackgroundColor` | [L13176](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13176) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCancelButtonBackgroundColor` | [L13182](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13182) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCancelButtonIconColor` | [L13186](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13186) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCancelButtonIconColor` | [L13192](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13192) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |

### IPositionLineAdapter

57 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13313)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `remove` | [L13317](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13317) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `onClose` | [L13323](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13323)、[L13330](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13330) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `onModify` | [L13336](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13336)、[L13343](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13343) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `onReverse` | [L13349](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13349)、[L13356](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13356) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getPrice` | [L13360](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13360) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setPrice` | [L13366](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13366) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getText` | [L13370](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13370) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setText` | [L13376](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13376) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getTooltip` | [L13380](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13380) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setTooltip` | [L13386](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13386) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getProtectTooltip` | [L13390](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13390) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setProtectTooltip` | [L13396](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13396) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCloseTooltip` | [L13400](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13400) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCloseTooltip` | [L13406](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13406) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getReverseTooltip` | [L13410](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13410) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setReverseTooltip` | [L13416](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13416) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantity` | [L13420](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13420) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantity` | [L13426](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13426) | 调用后只返回自身，未修改状态。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getExtendLeft` | [L13430](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13430) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setExtendLeft` | [L13435](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13435) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineLengthUnit` | [L13439](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13439) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineLength` | [L13443](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13443) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineLength` | [L13453](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13453) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineStyle` | [L13457](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13457) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineStyle` | [L13462](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13462) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getLineWidth` | [L13466](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13466) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineWidth` | [L13471](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13471) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyFont` | [L13475](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13475) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyFont` | [L13486](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13486) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityFont` | [L13490](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13490) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityFont` | [L13501](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13501) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getLineColor` | [L13505](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13505) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setLineColor` | [L13510](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13510) | 简化线支持。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyBorderColor` | [L13514](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13514) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyBorderColor` | [L13519](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13519) | 调用后只返回自身，未修改状态。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyBackgroundColor` | [L13523](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13523) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyBackgroundColor` | [L13528](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13528) | 调用后只返回自身，未修改状态。 [当前适配](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:261) |
| `getBodyTextColor` | [L13532](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13532) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setBodyTextColor` | [L13537](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13537) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityBorderColor` | [L13541](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13541) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityBorderColor` | [L13547](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13547) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityBackgroundColor` | [L13551](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13551) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityBackgroundColor` | [L13557](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13557) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getQuantityTextColor` | [L13561](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13561) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setQuantityTextColor` | [L13567](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13567) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getReverseButtonBorderColor` | [L13571](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13571) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setReverseButtonBorderColor` | [L13576](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13576) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getReverseButtonBackgroundColor` | [L13580](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13580) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setReverseButtonBackgroundColor` | [L13585](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13585) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getReverseButtonIconColor` | [L13589](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13589) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setReverseButtonIconColor` | [L13594](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13594) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCloseButtonBorderColor` | [L13598](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13598) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCloseButtonBorderColor` | [L13603](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13603) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCloseButtonBackgroundColor` | [L13607](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13607) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCloseButtonBackgroundColor` | [L13612](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13612) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getCloseButtonIconColor` | [L13616](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13616) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setCloseButtonIconColor` | [L13621](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:13621) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |

### IExecutionLineAdapter

21 个唯一成员。 [原版接口](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12488)

| 成员 | 原版声明 | Rust 接口或工作台现状 |
| --- | --- | --- |
| `remove` | [L12492](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12492) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getPrice` | [L12496](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12496) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setPrice` | [L12502](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12502) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getTime` | [L12506](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12506) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setTime` | [L12512](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12512) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getDirection` | [L12516](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12516) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setDirection` | [L12522](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12522) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getText` | [L12526](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12526) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setText` | [L12532](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12532) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getTooltip` | [L12536](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12536) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setTooltip` | [L12542](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12542) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getArrowHeight` | [L12546](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12546) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setArrowHeight` | [L12552](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12552) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getArrowSpacing` | [L12556](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12556) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setArrowSpacing` | [L12562](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12562) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getFont` | [L12566](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12566) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setFont` | [L12572](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12572) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getTextColor` | [L12576](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12576) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setTextColor` | [L12582](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12582) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `getArrowColor` | [L12586](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12586) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |
| `setArrowColor` | [L12592](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:12592) | 参考为 Trading Platform 条件项。Rust 没有对应接口 |

## 6. 动作、事件、选项、开关与工具附录

### 动作

| 原版动作 | Rust 路径 | 任务 |
| --- | --- | --- |
| `chartProperties` | 顶部有按钮，适配器未接 | HEAD10 |
| `compareOrAdd` | 顶部有按钮，适配器未接 | HEAD04 |
| `scalesProperties` | 适配器未处理此动作 | AXIS06 |
| `paneObjectTree` | 适配器未处理此动作 | RIGHT01 |
| `insertIndicator` | 工作台有自有指标选择器 | HEAD05 |
| `symbolSearch` | 工作台有自有商品搜索 | HEAD01 |
| `changeInterval` | 适配器未处理此动作 | HEAD02 |
| `timeScaleReset` | 适配器未处理此动作 | AXIS07 |
| `chartReset` | 已实现重置 | INTER04 |
| `seriesHide` | 适配器未处理此动作 | BASE01 INTER06 |
| `studyHide` | 适配器未处理此动作 | BASE01 INTER06 |
| `lineToggleLock` | 适配器未处理此动作 | BASE01 INTER06 |
| `lineHide` | 适配器未处理此动作 | BASE01 INTER06 |
| `scaleSeriesOnly` | 适配器未处理此动作 | BASE01 INTER06 |
| `drawingToolbarAction` | 适配器未处理此动作 | BASE01 INTER06 |
| `stayInDrawingModeAction` | 适配器未处理此动作 | BASE01 INTER06 |
| `hideAllMarks` | 适配器未处理此动作 | AXIS11 |
| `showCountdown` | 适配器未处理此动作 | AXIS14 |
| `showSeriesLastValue` | 适配器未处理此动作 | BASE01 INTER06 |
| `showSymbolLabelsAction` | 适配器未处理此动作 | BASE01 INTER06 |
| `showStudyLastValue` | 适配器未处理此动作 | BASE01 INTER06 |
| `showStudyPlotNamesAction` | 适配器未处理此动作 | BASE01 INTER06 |
| `undo` | 修本地历史与顶部接线 | DRAW05 |
| `redo` | 顶部缺执行 | DRAW05 |
| `paneRemoveAllStudiesDrawingTools` | 适配器未处理此动作 | BASE01 INTER06 |
| `showSymbolInfoDialog` | 适配器未处理此动作 | RIGHT03 |

### Widget 事件

| 原版事件 | 声明 | Rust Widget 通用发布 |
| --- | --- | --- |
| `toggle_sidebar` | [L26492](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26492) | 没有通用发布。工作台业务回调分别核对 |
| `indicators_dialog` | [L26496](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26496) | 没有通用发布。工作台业务回调分别核对 |
| `toggle_header` | [L26501](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26501) | 没有通用发布。工作台业务回调分别核对 |
| `edit_object_dialog` | [L26506](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26506) | 没有通用发布。工作台业务回调分别核对 |
| `chart_load_requested` | [L26511](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26511) | 没有通用发布。工作台业务回调分别核对 |
| `chart_loaded` | [L26515](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26515) | 没有通用发布。工作台业务回调分别核对 |
| `mouse_down` | [L26520](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26520) | 没有通用发布。工作台业务回调分别核对 |
| `mouse_up` | [L26525](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26525) | 没有通用发布。工作台业务回调分别核对 |
| `drawing` | [L26530](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26530) | 没有通用发布。工作台业务回调分别核对 |
| `study` | [L26535](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26535) | 没有通用发布。工作台业务回调分别核对 |
| `undo` | [L26537](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26537) | 没有通用发布。工作台业务回调分别核对 |
| `redo` | [L26539](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26539) | 没有通用发布。工作台业务回调分别核对 |
| `undo_redo_state_changed` | [L26544](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26544) | 没有通用发布。工作台业务回调分别核对 |
| `reset_scales` | [L26548](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26548) | 没有通用发布。工作台业务回调分别核对 |
| `compare_add` | [L26552](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26552) | 没有通用发布。工作台业务回调分别核对 |
| `add_compare` | [L26556](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26556) | 没有通用发布。工作台业务回调分别核对 |
| `load_study_template` | [L26560](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26560) | 没有通用发布。工作台业务回调分别核对 |
| `onTick` | [L26565](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26565) | 没有通用发布。工作台业务回调分别核对 |
| `onAutoSaveNeeded` | [L26570](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26570) | 没有通用发布。工作台业务回调分别核对 |
| `onScreenshotReady` | [L26575](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26575) | 没有通用发布。工作台业务回调分别核对 |
| `onMarkClick` | [L26580](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26580) | 没有通用发布。工作台业务回调分别核对 |
| `onPlusClick` | [L26585](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26585) | 没有通用发布。工作台业务回调分别核对 |
| `onTimescaleMarkClick` | [L26590](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26590) | 没有通用发布。工作台业务回调分别核对 |
| `onSelectedLineToolChanged` | [L26592](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26592) | 没有通用发布。工作台业务回调分别核对 |
| `layout_about_to_be_changed` | [L26598](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26598) | 没有通用发布。工作台业务回调分别核对 |
| `layout_changed` | [L26603](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26603) | 没有通用发布。工作台业务回调分别核对 |
| `activeChartChanged` | [L26609](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26609) | 没有通用发布。工作台业务回调分别核对 |
| `series_event` | [L26614](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26614) | 没有通用发布。工作台业务回调分别核对 |
| `study_event` | [L26620](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26620) | 没有通用发布。工作台业务回调分别核对 |
| `drawing_event` | [L26626](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26626) | 没有通用发布。工作台业务回调分别核对 |
| `study_properties_changed` | [L26631](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26631) | 没有通用发布。工作台业务回调分别核对 |
| `series_properties_changed` | [L26636](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26636) | 没有通用发布。工作台业务回调分别核对 |
| `panes_height_changed` | [L26640](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26640) | 没有通用发布。工作台业务回调分别核对 |
| `panes_order_changed` | [L26644](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26644) | 没有通用发布。工作台业务回调分别核对 |
| `widgetbar_visibility_changed` | [L26649](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26649) | 没有通用发布。工作台业务回调分别核对 |
| `study_dialog_save_defaults` | [L26654](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26654) | 没有通用发布。工作台业务回调分别核对 |
| `timeframe_interval` | [L26660](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26660) | 没有通用发布。工作台业务回调分别核对 |
| `dragStart` | [L26665](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26665) | 没有通用发布。工作台业务回调分别核对 |
| `dragEnd` | [L26669](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26669) | 没有通用发布。工作台业务回调分别核对 |
| `chart_theme_changed` | [L26681](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:26681) | 没有通用发布。工作台业务回调分别核对 |

### Widget 构造选项

| 原版选项 | 声明 | 当前应用入口观察 |
| --- | --- | --- |
| `container` | [L4534](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4534) | Canvas 内部挂载 |
| `datafeed` | [L4542](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4542) | 直接通过 ReplayDatafeed |
| `interval` | [L4551](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4551) | 通过 props 和数据源 |
| `symbol` | [L4560](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4560) | 通过 props 和数据源 |
| `auto_save_delay` | [L4568](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4568) | Rust 无对应构造选项，按能力核对 |
| `autosize` | [L4577](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4577) | Canvas ResizeObserver |
| `debug` | [L4586](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4586) | Rust 无对应构造选项，按能力核对 |
| `disabled_features` | [L4595](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4595) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `drawings_access` | [L4617](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4617) | Rust 无对应构造选项，按能力核对 |
| `enabled_features` | [L4626](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4626) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `fullscreen` | [L4635](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4635) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `library_path` | [L4645](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4645) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `locale` | [L4653](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4653) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `numeric_formatting` | [L4661](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4661) | Rust 无对应构造选项，按能力核对 |
| `saved_data` | [L4667](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4667) | Rust 无对应构造选项，按能力核对 |
| `saved_data_meta_info` | [L4671](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4671) | Rust 无对应构造选项，按能力核对 |
| `studies_access` | [L4689](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4689) | Rust 无对应构造选项，按能力核对 |
| `study_count_limit` | [L4697](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4697) | Rust 无对应构造选项，按能力核对 |
| `symbol_search_request_delay` | [L4705](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4705) | Rust 无对应构造选项，按能力核对 |
| `timeframe` | [L4726](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4726) | Rust 无对应构造选项，按能力核对 |
| `timezone` | [L4735](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4735) | Rust 无对应构造选项，按能力核对 |
| `toolbar_bg` | [L4743](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4743) | Rust 无对应构造选项，按能力核对 |
| `width` | [L4753](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4753) | Rust 无对应构造选项，按能力核对 |
| `height` | [L4763](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4763) | Rust 无对应构造选项，按能力核对 |
| `charts_storage_url` | [L4772](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4772) | Rust 无对应构造选项，按能力核对 |
| `charts_storage_api_version` | [L4780](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4780) | Rust 无对应构造选项，按能力核对 |
| `client_id` | [L4789](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4789) | Rust 无对应构造选项，按能力核对 |
| `user_id` | [L4798](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4798) | Rust 无对应构造选项，按能力核对 |
| `load_last_chart` | [L4808](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4808) | Rust 无对应构造选项，按能力核对 |
| `studies_overrides` | [L4821](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4821) | Rust 无对应构造选项，按能力核对 |
| `custom_formatters` | [L4900](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4900) | Rust 无对应构造选项，按能力核对 |
| `overrides` | [L4917](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4917) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `snapshot_url` | [L4928](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4928) | Rust 无对应构造选项，按能力核对 |
| `time_frames` | [L4944](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4944) | Rust 无对应构造选项，按能力核对 |
| `custom_css_url` | [L4952](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4952) | Rust 无对应构造选项，按能力核对 |
| `custom_font_family` | [L4973](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4973) | Rust 无对应构造选项，按能力核对 |
| `favorites` | [L4997](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:4997) | Rust 无对应构造选项，按能力核对 |
| `save_load_adapter` | [L5003](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5003) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `loading_screen` | [L5016](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5016) | Rust 无对应构造选项，按能力核对 |
| `settings_adapter` | [L5029](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5029) | Rust 无对应构造选项，按能力核对 |
| `theme` | [L5037](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5037) | React 到 Wasm 深浅色 |
| `compare_symbols` | [L5049](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5049) | Rust 无对应构造选项，按能力核对 |
| `custom_indicators_getter` | [L5065](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5065) | TV Backup 已显式传入。Rust 缺同名构造选项 |
| `additional_symbol_info_fields` | [L5077](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5077) | Rust 无对应构造选项，按能力核对 |
| `header_widget_buttons_mode` | [L5088](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5088) | Rust 无对应构造选项，按能力核对 |
| `context_menu` | [L5092](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5092) | Rust 无对应构造选项，按能力核对 |
| `time_scale` | [L5103](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5103) | Rust 无对应构造选项，按能力核对 |
| `custom_translate_function` | [L5120](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5120) | Rust 无对应构造选项，按能力核对 |
| `symbol_search_complete` | [L5143](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5143) | Rust 无对应构造选项，按能力核对 |
| `settings_overrides` | [L5157](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5157) | Rust 无对应构造选项，按能力核对 |
| `custom_timezones` | [L5163](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5163) | Rust 无对应构造选项，按能力核对 |
| `custom_chart_description_function` | [L5177](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5177) | Rust 无对应构造选项，按能力核对 |
| `custom_themes` | [L5181](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5181) | Rust 无对应构造选项，按能力核对 |
| `image_storage_adapter` | [L5187](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:5187) | Rust 无对应构造选项，按能力核对 |

### 功能开关和地区

工作台启用的几个备份功能按实际源码列出。其余开关属于参考覆盖清单，逐项标记支持范围时应继续考虑版本、授权和宿主配置。 [备份配置](D:/tradingopen/apps/web/src/chart/ChartPane.tradingview.backup.tsx:97)

#### ChartingLibraryFeatureset

| 值 | 声明 | 当前对应范围 |
| --- | --- | --- |
| `use_localstorage_for_settings` | [L28749](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28749) | TV Backup 禁用，工作台有独立壳层或选项 |
| `items_favoriting` | [L28751](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28751) | TV Backup 启用，Rust 逐功能对照 |
| `save_chart_properties_to_local_storage` | [L28753](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28753) | Rust 未暴露同名开关，功能按区域对照 |
| `create_volume_indicator_by_default` | [L28755](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28755) | TV Backup 启用，Rust 逐功能对照 |
| `create_volume_indicator_by_default_once` | [L28757](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28757) | Rust 未暴露同名开关，功能按区域对照 |
| `volume_force_overlay` | [L28759](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28759) | Rust 未暴露同名开关，功能按区域对照 |
| `right_bar_stays_on_scroll` | [L28761](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28761) | Rust 未暴露同名开关，功能按区域对照 |
| `constraint_dialogs_movement` | [L28763](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28763) | Rust 未暴露同名开关，功能按区域对照 |
| `charting_library_debug_mode` | [L28765](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28765) | Rust 未暴露同名开关，功能按区域对照 |
| `side_toolbar_in_fullscreen_mode` | [L28767](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28767) | TV Backup 启用，Rust 逐功能对照 |
| `header_in_fullscreen_mode` | [L28769](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28769) | Rust 未暴露同名开关，功能按区域对照 |
| `disable_resolution_rebuild` | [L28771](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28771) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_scroll` | [L28773](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28773) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_zoom` | [L28775](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28775) | Rust 未暴露同名开关，功能按区域对照 |
| `horz_touch_drag_scroll` | [L28777](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28777) | Rust 未暴露同名开关，功能按区域对照 |
| `vert_touch_drag_scroll` | [L28779](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28779) | Rust 未暴露同名开关，功能按区域对照 |
| `mouse_wheel_scroll` | [L28781](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28781) | Rust 未暴露同名开关，功能按区域对照 |
| `pressed_mouse_move_scroll` | [L28783](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28783) | Rust 未暴露同名开关，功能按区域对照 |
| `mouse_wheel_scale` | [L28785](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28785) | Rust 未暴露同名开关，功能按区域对照 |
| `pinch_scale` | [L28787](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28787) | Rust 未暴露同名开关，功能按区域对照 |
| `axis_pressed_mouse_move_scale` | [L28789](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28789) | Rust 未暴露同名开关，功能按区域对照 |
| `low_density_bars` | [L28791](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28791) | Rust 未暴露同名开关，功能按区域对照 |
| `uppercase_instrument_names` | [L28793](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28793) | Rust 未暴露同名开关，功能按区域对照 |
| `no_min_chart_width` | [L28795](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28795) | Rust 未暴露同名开关，功能按区域对照 |
| `fix_left_edge` | [L28797](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28797) | Rust 未暴露同名开关，功能按区域对照 |
| `lock_visible_time_range_on_resize` | [L28799](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28799) | Rust 未暴露同名开关，功能按区域对照 |
| `shift_visible_range_on_new_bar` | [L28801](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28801) | Rust 未暴露同名开关，功能按区域对照 |
| `custom_resolutions` | [L28803](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28803) | Rust 未暴露同名开关，功能按区域对照 |
| `end_of_period_timescale_marks` | [L28805](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28805) | Rust 未暴露同名开关，功能按区域对照 |
| `cropped_tick_marks` | [L28807](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28807) | Rust 未暴露同名开关，功能按区域对照 |
| `study_overlay_compare_legend_option` | [L28809](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28809) | Rust 未暴露同名开关，功能按区域对照 |
| `study_symbol_ticker_description` | [L28811](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28811) | Rust 未暴露同名开关，功能按区域对照 |
| `auto_enable_symbol_labels` | [L28813](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28813) | Rust 未暴露同名开关，功能按区域对照 |
| `insert_indicator_dialog_shortcut` | [L28815](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28815) | Rust 未暴露同名开关，功能按区域对照 |
| `two_character_bar_marks_labels` | [L28817](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28817) | Rust 未暴露同名开关，功能按区域对照 |
| `confirm_overwrite_if_chart_layout_with_name_exists` | [L28819](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28819) | Rust 未暴露同名开关，功能按区域对照 |
| `determine_first_data_request_size_using_visible_range` | [L28821](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28821) | Rust 未暴露同名开关，功能按区域对照 |
| `move_logo_to_main_pane` | [L28823](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28823) | Rust 未暴露同名开关，功能按区域对照 |
| `study_templates` | [L28825](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28825) | TV Backup 启用，Rust 逐功能对照 |
| `datasource_copypaste` | [L28827](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28827) | Rust 未暴露同名开关，功能按区域对照 |
| `seconds_resolution` | [L28829](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28829) | Rust 未暴露同名开关，功能按区域对照 |
| `tick_resolution` | [L28831](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28831) | Rust 未暴露同名开关，功能按区域对照 |
| `secondary_series_extend_time_scale` | [L28833](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28833) | Rust 未暴露同名开关，功能按区域对照 |
| `header_widget` | [L28835](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28835) | TV Backup 禁用，工作台有独立壳层或选项 |
| `header_symbol_search` | [L28837](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28837) | TV Backup 禁用，工作台有独立壳层或选项 |
| `symbol_search_hot_key` | [L28839](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28839) | Rust 未暴露同名开关，功能按区域对照 |
| `allow_arbitrary_symbol_search_input` | [L28853](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28853) | Rust 未暴露同名开关，功能按区域对照 |
| `header_resolutions` | [L28855](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28855) | Rust 未暴露同名开关，功能按区域对照 |
| `show_interval_dialog_on_key_press` | [L28857](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28857) | Rust 未暴露同名开关，功能按区域对照 |
| `header_chart_type` | [L28859](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28859) | Rust 未暴露同名开关，功能按区域对照 |
| `header_settings` | [L28861](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28861) | Rust 未暴露同名开关，功能按区域对照 |
| `header_indicators` | [L28863](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28863) | Rust 未暴露同名开关，功能按区域对照 |
| `header_compare` | [L28865](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28865) | TV Backup 禁用，工作台有独立壳层或选项 |
| `header_undo_redo` | [L28867](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28867) | Rust 未暴露同名开关，功能按区域对照 |
| `header_quick_search` | [L28869](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28869) | Rust 未暴露同名开关，功能按区域对照 |
| `header_screenshot` | [L28871](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28871) | Rust 未暴露同名开关，功能按区域对照 |
| `header_fullscreen_button` | [L28873](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28873) | Rust 未暴露同名开关，功能按区域对照 |
| `border_around_the_chart` | [L28875](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28875) | Rust 未暴露同名开关，功能按区域对照 |
| `header_saveload` | [L28877](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28877) | TV Backup 禁用，工作台有独立壳层或选项 |
| `left_toolbar` | [L28879](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28879) | Rust 未暴露同名开关，功能按区域对照 |
| `control_bar` | [L28881](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28881) | Rust 未暴露同名开关，功能按区域对照 |
| `timeframes_toolbar` | [L28883](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28883) | Rust 未暴露同名开关，功能按区域对照 |
| `legend_widget` | [L28885](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28885) | Rust 未暴露同名开关，功能按区域对照 |
| `display_legend_on_all_charts` | [L28887](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28887) | Rust 未暴露同名开关，功能按区域对照 |
| `object_tree_legend_mode` | [L28889](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28889) | Rust 未暴露同名开关，功能按区域对照 |
| `edit_buttons_in_legend` | [L28891](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28891) | Rust 未暴露同名开关，功能按区域对照 |
| `show_hide_button_in_legend` | [L28893](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28893) | Rust 未暴露同名开关，功能按区域对照 |
| `format_button_in_legend` | [L28895](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28895) | Rust 未暴露同名开关，功能按区域对照 |
| `delete_button_in_legend` | [L28897](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28897) | Rust 未暴露同名开关，功能按区域对照 |
| `context_menus` | [L28899](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28899) | Rust 未暴露同名开关，功能按区域对照 |
| `pane_context_menu` | [L28901](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28901) | Rust 未暴露同名开关，功能按区域对照 |
| `scales_context_menu` | [L28903](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28903) | Rust 未暴露同名开关，功能按区域对照 |
| `legend_context_menu` | [L28905](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28905) | Rust 未暴露同名开关，功能按区域对照 |
| `main_series_scale_menu` | [L28907](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28907) | Rust 未暴露同名开关，功能按区域对照 |
| `display_market_status` | [L28909](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28909) | Rust 未暴露同名开关，功能按区域对照 |
| `remove_library_container_border` | [L28911](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28911) | TV Backup 禁用，工作台有独立壳层或选项 |
| `property_pages` | [L28913](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28913) | Rust 未暴露同名开关，功能按区域对照 |
| `show_chart_property_page` | [L28915](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28915) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_property_page_scales` | [L28917](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28917) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_property_page_trading` | [L28919](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28919) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_property_page_right_margin_editor` | [L28921](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28921) | Rust 未暴露同名开关，功能按区域对照 |
| `countdown` | [L28923](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28923) | Rust 未暴露同名开关，功能按区域对照 |
| `dont_show_boolean_study_arguments` | [L28925](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28925) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_last_na_study_output` | [L28927](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28927) | Rust 未暴露同名开关，功能按区域对照 |
| `symbol_info` | [L28929](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28929) | Rust 未暴露同名开关，功能按区域对照 |
| `timezone_menu` | [L28931](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28931) | Rust 未暴露同名开关，功能按区域对照 |
| `snapshot_trading_drawings` | [L28933](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28933) | Rust 未暴露同名开关，功能按区域对照 |
| `source_selection_markers` | [L28935](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28935) | Rust 未暴露同名开关，功能按区域对照 |
| `go_to_date` | [L28937](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28937) | Rust 未暴露同名开关，功能按区域对照 |
| `adaptive_logo` | [L28939](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28939) | Rust 未暴露同名开关，功能按区域对照 |
| `show_dom_first_time` | [L28941](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28941) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_left_toolbar_by_default` | [L28943](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28943) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_style_hilo` | [L28945](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28945) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_style_hilo_last_price` | [L28947](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28947) | Rust 未暴露同名开关，功能按区域对照 |
| `pricescale_currency` | [L28949](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28949) | Rust 未暴露同名开关，功能按区域对照 |
| `pricescale_unit` | [L28951](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28951) | Rust 未暴露同名开关，功能按区域对照 |
| `scales_date_format` | [L28953](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28953) | Rust 未暴露同名开关，功能按区域对照 |
| `popup_hints` | [L28955](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28955) | Rust 未暴露同名开关，功能按区域对照 |
| `save_shortcut` | [L28957](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28957) | Rust 未暴露同名开关，功能按区域对照 |
| `show_right_widgets_panel_by_default` | [L28959](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28959) | Rust 未暴露同名开关，功能按区域对照 |
| `show_object_tree` | [L28961](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28961) | Rust 未暴露同名开关，功能按区域对照 |
| `show_spread_operators` | [L28963](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28963) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_exponentiation_spread_operator` | [L28965](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28965) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_reciprocal_spread_operator` | [L28967](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28967) | Rust 未暴露同名开关，功能按区域对照 |
| `compare_symbol_search_spread_operators` | [L28969](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28969) | Rust 未暴露同名开关，功能按区域对照 |
| `studies_symbol_search_spread_operators` | [L28971](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28971) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_resolution_in_legend` | [L28973](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28973) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_unresolved_symbols_in_legend` | [L28975](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28975) | Rust 未暴露同名开关，功能按区域对照 |
| `show_zoom_and_move_buttons_on_touch` | [L28977](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28977) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_main_series_symbol_from_indicator_legend` | [L28979](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28979) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_price_scale_global_last_bar_value` | [L28981](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28981) | Rust 未暴露同名开关，功能按区域对照 |
| `show_average_close_price_line_and_label` | [L28983](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28983) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_image_invalid_symbol` | [L28985](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28985) | Rust 未暴露同名开关，功能按区域对照 |
| `hide_object_tree_and_price_scale_exchange_label` | [L28987](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28987) | Rust 未暴露同名开关，功能按区域对照 |
| `scales_time_hours_format` | [L28989](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28989) | Rust 未暴露同名开关，功能按区域对照 |
| `use_na_string_for_not_available_values` | [L28991](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28991) | Rust 未暴露同名开关，功能按区域对照 |
| `pre_post_market_sessions` | [L28993](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28993) | Rust 未暴露同名开关，功能按区域对照 |
| `show_percent_option_for_right_margin` | [L28995](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:28995) | Rust 未暴露同名开关，功能按区域对照 |
| `lock_visible_time_range_when_adjusting_percentage_right_margin` | [L29001](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29001) | Rust 未暴露同名开关，功能按区域对照 |
| `iframe_loading_compatibility_mode` | [L29007](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29007) | Rust 未暴露同名开关，功能按区域对照 |
| `use_last_visible_bar_value_in_legend` | [L29009](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29009) | Rust 未暴露同名开关，功能按区域对照 |
| `symbol_info_long_description` | [L29011](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29011) | Rust 未暴露同名开关，功能按区域对照 |
| `symbol_info_price_source` | [L29013](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29013) | Rust 未暴露同名开关，功能按区域对照 |
| `chart_template_storage` | [L29015](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29015) | Rust 未暴露同名开关，功能按区域对照 |
| `request_only_visible_range_on_reset` | [L29020](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29020) | Rust 未暴露同名开关，功能按区域对照 |
| `clear_price_scale_on_error_or_empty_bars` | [L29022](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29022) | Rust 未暴露同名开关，功能按区域对照 |
| `legend_inplace_edit` | [L29024](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29024) | Rust 未暴露同名开关，功能按区域对照 |
| `show_symbol_logos` | [L29029](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29029) | Rust 未暴露同名开关，功能按区域对照 |
| `show_exchange_logos` | [L29034](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29034) | Rust 未暴露同名开关，功能按区域对照 |
| `show_symbol_logo_in_legend` | [L29039](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29039) | Rust 未暴露同名开关，功能按区域对照 |
| `show_symbol_logo_for_compare_studies` | [L29044](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29044) | Rust 未暴露同名开关，功能按区域对照 |
| `always_show_legend_values_on_mobile` | [L29049](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29049) | Rust 未暴露同名开关，功能按区域对照 |
| `studies_extend_time_scale` | [L29051](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29051) | Rust 未暴露同名开关，功能按区域对照 |
| `accessible_keyboard_shortcuts` | [L29053](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29053) | Rust 未暴露同名开关，功能按区域对照 |
| `aria_detailed_chart_descriptions` | [L29062](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29062) | Rust 未暴露同名开关，功能按区域对照 |
| `aria_crosshair_price_description` | [L29068](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29068) | Rust 未暴露同名开关，功能按区域对照 |
| `saveload_separate_drawings_storage` | [L29073](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29073) | Rust 未暴露同名开关，功能按区域对照 |
| `disable_pulse_animation` | [L29078](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29078) | Rust 未暴露同名开关，功能按区域对照 |
| `iframe_loading_same_origin` | [L29085](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29085) | Rust 未暴露同名开关，功能按区域对照 |
| `library_custom_color_themes` | [L29090](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29090) | Rust 未暴露同名开关，功能按区域对照 |
| `use_symbol_name_for_header_toolbar` | [L29095](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29095) | Rust 未暴露同名开关，功能按区域对照 |
| `intraday_inactivity_gaps` | [L29106](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29106) | Rust 未暴露同名开关，功能按区域对照 |

#### TradingTerminalFeatureset

| 值 | 声明 | 当前对应范围 |
| --- | --- | --- |
| `chart_crosshair_menu` | [L29553](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29553) | Trading Platform 条件项 |
| `support_multicharts` | [L29555](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29555) | Trading Platform 条件项 |
| `header_layouttoggle` | [L29557](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29557) | Trading Platform 条件项 |
| `add_to_watchlist` | [L29559](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29559) | Trading Platform 条件项 |
| `open_account_manager` | [L29561](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29561) | Trading Platform 条件项 |
| `trading_notifications` | [L29563](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29563) | Trading Platform 条件项 |
| `multiple_watchlists` | [L29565](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29565) | Trading Platform 条件项 |
| `show_trading_notifications_history` | [L29567](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29567) | Trading Platform 条件项 |
| `always_pass_called_order_to_modify` | [L29569](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29569) | Trading Platform 条件项 |
| `drawing_templates` | [L29571](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29571) | Trading Platform 条件项 |
| `trading_account_manager` | [L29573](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29573) | Trading Platform 条件项 |
| `right_toolbar` | [L29575](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29575) | Trading Platform 条件项 |
| `order_panel` | [L29577](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29577) | Trading Platform 条件项 |
| `order_info` | [L29579](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29579) | Trading Platform 条件项 |
| `buy_sell_buttons` | [L29581](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29581) | Trading Platform 条件项 |
| `broker_button` | [L29583](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29583) | Trading Platform 条件项 |
| `show_order_panel_on_start` | [L29585](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29585) | Trading Platform 条件项 |
| `order_panel_close_button` | [L29587](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29587) | Trading Platform 条件项 |
| `order_panel_undock` | [L29589](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29589) | Trading Platform 条件项 |
| `chart_hide_close_position_button` | [L29591](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29591) | Trading Platform 条件项 |
| `chart_hide_close_order_button` | [L29593](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29593) | Trading Platform 条件项 |
| `watchlist_import_export` | [L29595](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29595) | Trading Platform 条件项 |
| `dom_widget` | [L29597](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29597) | Trading Platform 条件项 |
| `keep_object_tree_widget_in_right_toolbar` | [L29599](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29599) | Trading Platform 条件项 |
| `show_last_price_and_change_only_in_series_legend` | [L29601](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29601) | Trading Platform 条件项 |
| `legend_last_day_change` | [L29603](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29603) | Trading Platform 条件项 |
| `watchlist_context_menu ` | [L29605](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29605) | Trading Platform 条件项 |
| `hide_right_toolbar` | [L29607](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29607) | Trading Platform 条件项 |
| `hide_right_toolbar_tabs` | [L29609](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29609) | Trading Platform 条件项 |
| `hide_price_scale_if_all_sources_hidden` | [L29611](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29611) | Trading Platform 条件项 |
| `show_symbol_logo_in_account_manager` | [L29616](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29616) | Trading Platform 条件项 |
| `watchlist_sections` | [L29621](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29621) | Trading Platform 条件项 |
| `prefer_symbol_name_over_fullname` | [L29626](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29626) | Trading Platform 条件项 |
| `prefer_quote_short_name` | [L29631](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29631) | Trading Platform 条件项 |
| `image_drawingtool` | [L29639](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29639) | Trading Platform 条件项 |
| `pre_post_market_price_line` | [L29647](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29647) | Trading Platform 条件项 |
| `watchlist_cross_tab_sync` | [L29652](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29652) | Trading Platform 条件项 |

#### LanguageCode

| 值 | 声明 | 当前对应范围 |
| --- | --- | --- |
| `ar` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `zh` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台双语。图表内部覆盖需细查 |
| `ca_ES` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `en` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台双语。图表内部覆盖需细查 |
| `fr` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `de` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `he_IL` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `id_ID` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `it` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `ja` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `ko` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `pl` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `pt` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `ru` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `es` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `sv` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `th` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `tr` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `vi` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `ms_MY` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |
| `zh_TW` | [L29320](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29320) | 工作台 Rust 没有同值入口 |

### 全部 97 个绘图工具标识

现有基础映射按明确对应关系记录。图像等发行分包中另有元素，公开 union 只统计 `SupportedLineTools` 字面量。所有工具对应几何小组可按需继续一工具一代理。 [原版工具声明](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29473) · [Rust 工具栏](D:/tradingopen/apps/web/src/chart/DrawingToolbar.tsx:57)

| 原版标识 | 对应任务组 | Rust 交付状态 |
| --- | --- | --- |
| `text` | D07 | 无与该公开标识直接对应的工具 |
| `anchored_text` | D07 | 无与该公开标识直接对应的工具 |
| `note` | D07 | 无与该公开标识直接对应的工具 |
| `anchored_note` | D07 | 无与该公开标识直接对应的工具 |
| `signpost` | D07 | 无与该公开标识直接对应的工具 |
| `double_curve` | D06 | 无与该公开标识直接对应的工具 |
| `arc` | D06 | 无与该公开标识直接对应的工具 |
| `icon` | D07 | 无与该公开标识直接对应的工具 |
| `emoji` | D07 | 无与该公开标识直接对应的工具 |
| `sticker` | D07 | 无与该公开标识直接对应的工具 |
| `arrow_up` | D02 | 无与该公开标识直接对应的工具 |
| `arrow_down` | D02 | 无与该公开标识直接对应的工具 |
| `arrow_left` | D02 | 无与该公开标识直接对应的工具 |
| `arrow_right` | D02 | 无与该公开标识直接对应的工具 |
| `price_label` | D07 | 无与该公开标识直接对应的工具 |
| `price_note` | D07 | 无与该公开标识直接对应的工具 |
| `arrow_marker` | D02 | 无与该公开标识直接对应的工具 |
| `flag` | D02 | 无与该公开标识直接对应的工具 |
| `vertical_line` | D02 | 现有基础 `vline`，编辑/持久化按 DRAW 系列补 |
| `horizontal_line` | D02 | 现有基础 `hline`，编辑/持久化按 DRAW 系列补 |
| `cross_line` | D02 | 无与该公开标识直接对应的工具 |
| `horizontal_ray` | D02 | 无与该公开标识直接对应的工具 |
| `trend_line` | D02 | 现有基础 `trendline`，编辑/持久化按 DRAW 系列补 |
| `info_line` | D02 | 无与该公开标识直接对应的工具 |
| `trend_angle` | D02 | 无与该公开标识直接对应的工具 |
| `arrow` | D02 | 无与该公开标识直接对应的工具 |
| `ray` | D02 | 现有基础 `ray`，编辑/持久化按 DRAW 系列补 |
| `extended` | D02 | 无与该公开标识直接对应的工具 |
| `parallel_channel` | D03 | 无与该公开标识直接对应的工具 |
| `disjoint_angle` | D03 | 无与该公开标识直接对应的工具 |
| `flat_bottom` | D03 | 无与该公开标识直接对应的工具 |
| `anchored_vwap` | D10 | 无与该公开标识直接对应的工具 |
| `pitchfork` | D03 | 无与该公开标识直接对应的工具 |
| `schiff_pitchfork_modified` | D03 | 无与该公开标识直接对应的工具 |
| `schiff_pitchfork` | D03 | 无与该公开标识直接对应的工具 |
| `balloon` | D07 | 无与该公开标识直接对应的工具 |
| `comment` | D07 | 无与该公开标识直接对应的工具 |
| `inside_pitchfork` | D03 | 无与该公开标识直接对应的工具 |
| `pitchfan` | D03 | 无与该公开标识直接对应的工具 |
| `gannbox` | D05 | 无与该公开标识直接对应的工具 |
| `gannbox_square` | D05 | 无与该公开标识直接对应的工具 |
| `gannbox_fixed` | D05 | 无与该公开标识直接对应的工具 |
| `gannbox_fan` | D05 | 无与该公开标识直接对应的工具 |
| `fib_retracement` | D04 | 现有基础 `fib`，编辑/持久化按 DRAW 系列补 |
| `fib_trend_ext` | D04 | 无与该公开标识直接对应的工具 |
| `fib_speed_resist_fan` | D04 | 无与该公开标识直接对应的工具 |
| `fib_timezone` | D04 | 无与该公开标识直接对应的工具 |
| `fib_trend_time` | D04 | 无与该公开标识直接对应的工具 |
| `fib_circles` | D04 | 无与该公开标识直接对应的工具 |
| `fib_spiral` | D04 | 无与该公开标识直接对应的工具 |
| `fib_speed_resist_arcs` | D04 | 无与该公开标识直接对应的工具 |
| `fib_channel` | D04 | 无与该公开标识直接对应的工具 |
| `xabcd_pattern` | D08 | 无与该公开标识直接对应的工具 |
| `cypher_pattern` | D08 | 无与该公开标识直接对应的工具 |
| `abcd_pattern` | D08 | 无与该公开标识直接对应的工具 |
| `callout` | D07 | 无与该公开标识直接对应的工具 |
| `text_note` | D07 | 无与该公开标识直接对应的工具 |
| `triangle_pattern` | D08 | 无与该公开标识直接对应的工具 |
| `3divers_pattern` | D08 | 无与该公开标识直接对应的工具 |
| `head_and_shoulders` | D08 | 无与该公开标识直接对应的工具 |
| `fib_wedge` | D04 | 无与该公开标识直接对应的工具 |
| `elliott_impulse_wave` | D08 | 无与该公开标识直接对应的工具 |
| `elliott_triangle_wave` | D08 | 无与该公开标识直接对应的工具 |
| `elliott_triple_combo` | D08 | 无与该公开标识直接对应的工具 |
| `elliott_correction` | D08 | 无与该公开标识直接对应的工具 |
| `elliott_double_combo` | D08 | 无与该公开标识直接对应的工具 |
| `cyclic_lines` | D08 | 无与该公开标识直接对应的工具 |
| `time_cycles` | D08 | 无与该公开标识直接对应的工具 |
| `sine_line` | D08 | 无与该公开标识直接对应的工具 |
| `long_position` | D09 | 无与该公开标识直接对应的工具 |
| `short_position` | D09 | 无与该公开标识直接对应的工具 |
| `forecast` | D09 | 无与该公开标识直接对应的工具 |
| `date_range` | D09 | 无与该公开标识直接对应的工具 |
| `price_range` | D09 | 无与该公开标识直接对应的工具 |
| `date_and_price_range` | D09 | 无与该公开标识直接对应的工具 |
| `bars_pattern` | D09 | 无与该公开标识直接对应的工具 |
| `ghost_feed` | D09 | 无与该公开标识直接对应的工具 |
| `projection` | D09 | 无与该公开标识直接对应的工具 |
| `rectangle` | D06 | 现有基础 `rect`，编辑/持久化按 DRAW 系列补 |
| `rotated_rectangle` | D06 | 无与该公开标识直接对应的工具 |
| `circle` | D06 | 无与该公开标识直接对应的工具 |
| `ellipse` | D06 | 无与该公开标识直接对应的工具 |
| `triangle` | D06 | 无与该公开标识直接对应的工具 |
| `polyline` | D06 | 无与该公开标识直接对应的工具 |
| `path` | D06 | 无与该公开标识直接对应的工具 |
| `curve` | D06 | 无与该公开标识直接对应的工具 |
| `cursor` | D01 | 现有基础 `cursor`，编辑/持久化按 DRAW 系列补 |
| `dot` | D01 | 无与该公开标识直接对应的工具 |
| `arrow_cursor` | D01 | 无与该公开标识直接对应的工具 |
| `eraser` | D01 | 无与该公开标识直接对应的工具 |
| `measure` | D01 | 现有基础 `measure`，编辑/持久化按 DRAW 系列补 |
| `zoom` | D01 | 无与该公开标识直接对应的工具 |
| `brush` | D06 | 无与该公开标识直接对应的工具 |
| `highlighter` | D06 | 无与该公开标识直接对应的工具 |
| `regression_trend` | D03 | 无与该公开标识直接对应的工具 |
| `fixed_range_volume_profile` | D10 | 无与该公开标识直接对应的工具 |
| `table` | D07 | 无与该公开标识直接对应的工具 |

### 指标静态候选目录

从当前主 bundle 中提取形如 `name + metainfo` 及一组 `id + description` 的可定位项。候选包含内部、隐藏、特殊工具和产品条件条目，以此索引原代码，实际目录以产品配置和接口输出核验。名称映射用于计划，数值对齐以固定输入计算验证。 [原版主包](D:/tradingopen/charting_library-master/charting_library/bundles/library.6ef314468a2a940f40f4.js) · [Rust 模板声明](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:34)

| 原版静态名称 | 原版主包字符偏移 | Rust 目录对应 |
| --- | --- | --- |
| 52 Week High/Low | 351865 | 没有同名或已登记的别名入口 |
| Accelerator Oscillator | 213338 | 没有同名或已登记的别名入口 |
| Accumulation/Distribution | 203682 | [Accumulation/Distribution](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:35) |
| Accumulative Swing Index | 204559 | 没有同名或已登记的别名入口 |
| Advance/Decline | 205752 | 没有同名或已登记的别名入口 |
| Anchored VWAP | 143626 | 没有同名或已登记的别名入口 |
| Arnaud Legoux Moving Average | 206816 | 没有同名或已登记的别名入口 |
| Aroon | 207821 | 没有同名或已登记的别名入口 |
| Average Directional Index | 209999 | [Average Directional Index (ADX)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:42) |
| Average Price | 208920 | 没有同名或已登记的别名入口 |
| Average True Range | 211542 | [Average True Range (ATR)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:60) |
| Awesome Oscillator | 212211 | [Awesome Oscillator](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:67) |
| Balance of Power | 214545 | 没有同名或已登记的别名入口 |
| BB | 215311 | 没有同名或已登记的别名入口 |
| Bollinger Bands | 216838 | [Bollinger Bands](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:76) |
| Bollinger Bands %B | 219025 | 没有同名或已登记的别名入口 |
| Bollinger Bands Width | 220615 | 没有同名或已登记的别名入口 |
| Chaikin Money Flow | 221773 | [Chaikin Money Flow](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:88) |
| Chaikin Oscillator | 223015 | 没有同名或已登记的别名入口 |
| Chaikin Volatility | 224138 | 没有同名或已登记的别名入口 |
| Chande Kroll Stop | 225353 | 没有同名或已登记的别名入口 |
| Chande Momentum Oscillator | 226807 | 没有同名或已登记的别名入口 |
| Chop Zone | 227949 | 没有同名或已登记的别名入口 |
| Choppiness Index | 229891 | 没有同名或已登记的别名入口 |
| Commodity Channel Index | 231380 | [Commodity Channel Index (CCI)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:99) |
| Compare | 115778 | 没有同名或已登记的别名入口 |
| Connors RSI | 233475 | 没有同名或已登记的别名入口 |
| Coppock Curve | 235416 | 没有同名或已登记的别名入口 |
| Correlation - Log | 237901 | 没有同名或已登记的别名入口 |
| Correlation Coeff | 236590 | 没有同名或已登记的别名入口 |
| Detrended Price Oscillator | 239756 | 没有同名或已登记的别名入口 |
| Directional Movement Index | 241090 | 没有同名或已登记的别名入口 |
| Donchian Channels | 242709 | [Donchian Channels](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:108) |
| Double Exponential Moving Average | 244328 | 没有同名或已登记的别名入口 |
| Ease of Movement | 245303 | 没有同名或已登记的别名入口 |
| Elders Force Index | 246341 | 没有同名或已登记的别名入口 |
| EMA Cross | 247373 | 没有同名或已登记的别名入口 |
| Envelopes | 248804 | 没有同名或已登记的别名入口 |
| Fisher Transform | 254298 | 没有同名或已登记的别名入口 |
| Fixed Range | 184666 | 没有同名或已登记的别名入口 |
| Guppy Multiple Moving Average | 346499 | 没有同名或已登记的别名入口 |
| Historical Volatility | 256370 | 没有同名或已登记的别名入口 |
| Hull MA | 257412 | 没有同名或已登记的别名入口 |
| Ichimoku Cloud | 258413 | [Ichimoku Cloud](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:128) |
| IntradayInactivityGaps | 125216 | 没有同名或已登记的别名入口 |
| Keltner Channels | 261858 | 没有同名或已登记的别名入口 |
| Klinger Oscillator | 263630 | 没有同名或已登记的别名入口 |
| Know Sure Thing | 264855 | 没有同名或已登记的别名入口 |
| Least Squares Moving Average | 267265 | 没有同名或已登记的别名入口 |
| Linear Regression Curve | 268176 | 没有同名或已登记的别名入口 |
| Linear Regression Slope | 268968 | 没有同名或已登记的别名入口 |
| MA Cross | 269981 | 没有同名或已登记的别名入口 |
| MA with EMA Cross | 271409 | 没有同名或已登记的别名入口 |
| Majority Rule | 297848 | 没有同名或已登记的别名入口 |
| Mass Index | 272883 | 没有同名或已登记的别名入口 |
| McGinley Dynamic | 273875 | 没有同名或已登记的别名入口 |
| Median Price | 274837 | 没有同名或已登记的别名入口 |
| Momentum | 275428 | 没有同名或已登记的别名入口 |
| Money Flow Index | 276453 | [Money Flow Index](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:152) |
| Moving Average | 277951 | [Moving Average (SMA)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:161) |
| Moving Average Adaptive | 292054 | 没有同名或已登记的别名入口 |
| Moving Average Channel | 280211 | 没有同名或已登记的别名入口 |
| Moving Average Convergence/Divergence | 281769 | 没有同名或已登记的别名入口 |
| Moving Average Double | 287822 | 没有同名或已登记的别名入口 |
| Moving Average Exponential | 284985 | [Exponential Moving Average (EMA)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:121) |
| Moving Average Hamming | 293174 | 没有同名或已登记的别名入口 |
| Moving Average Multiple | 294288 | 没有同名或已登记的别名入口 |
| Moving Average Triple | 289706 | 没有同名或已登记的别名入口 |
| Moving Average Weighted | 286776 | 没有同名或已登记的别名入口 |
| Net Volume | 298744 | 没有同名或已登记的别名入口 |
| On Balance Volume | 299502 | 没有同名或已登记的别名入口 |
| Overlay | 116844 | 没有同名或已登记的别名入口 |
| Parabolic SAR | 301004 | [Parabolic SAR](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:168) |
| Pivot Points Standard | 146658 | 没有同名或已登记的别名入口 |
| Price Channel | 302381 | 没有同名或已登记的别名入口 |
| Price Oscillator | 303776 | 没有同名或已登记的别名入口 |
| Price Volume Trend | 304760 | 没有同名或已登记的别名入口 |
| Rank Correlation Index | 305546 | 没有同名或已登记的别名入口 |
| Rate Of Change | 306791 | 没有同名或已登记的别名入口 |
| Ratio | 150773 | 没有同名或已登记的别名入口 |
| Regression Trend | 151897 | 没有同名或已登记的别名入口 |
| Relative Strength Index | 307742 | [Relative Strength Index (RSI)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:175) |
| Relative Vigor Index | 310175 | 没有同名或已登记的别名入口 |
| Relative Volatility Index | 311531 | 没有同名或已登记的别名入口 |
| Sessions | 121947 | 没有同名或已登记的别名入口 |
| SMI Ergodic Indicator/Oscillator | 313182 | 没有同名或已登记的别名入口 |
| Smoothed Moving Average | 314758 | 没有同名或已登记的别名入口 |
| Spread | 156859 | 没有同名或已登记的别名入口 |
| Standard Deviation | 315723 | 没有同名或已登记的别名入口 |
| Standard Error | 250763 | 没有同名或已登记的别名入口 |
| Standard Error Bands | 251797 | 没有同名或已登记的别名入口 |
| Stochastic | 316554 | [Stochastic](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:184) |
| Stochastic RSI | 318412 | 没有同名或已登记的别名入口 |
| SuperTrend | 123629 | [SuperTrend](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:195) |
| Trend Strength Index | 324229 | 没有同名或已登记的别名入口 |
| Triple EMA | 321733 | 没有同名或已登记的别名入口 |
| TRIX | 320579 | 没有同名或已登记的别名入口 |
| True Strength Index | 322701 | 没有同名或已登记的别名入口 |
| Typical Price | 325572 | 没有同名或已登记的别名入口 |
| Ultimate Oscillator | 326170 | 没有同名或已登记的别名入口 |
| Volatility Close-to-Close | 327547 | 没有同名或已登记的别名入口 |
| Volatility Index | 332187 | 没有同名或已登记的别名入口 |
| Volatility O-H-L-C | 330361 | 没有同名或已登记的别名入口 |
| Volatility Zero Trend Close-to-Close | 328953 | 没有同名或已登记的别名入口 |
| Volume | 118204 | 没有同名或已登记的别名入口 |
| Volume Oscillator | 338387 | 没有同名或已登记的别名入口 |
| Volume Profile Fixed Range | 184584 | 没有同名或已登记的别名入口 |
| Volume Profile Visible Range | 190672 | 没有同名或已登记的别名入口 |
| Vortex Indicator | 339533 | 没有同名或已登记的别名入口 |
| VWAP | 335279 | [Volume Weighted Average Price (VWAP)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:202) |
| VWMA | 337659 | 没有同名或已登记的别名入口 |
| Willams %R | 340837 | 没有同名或已登记的别名入口 |
| Williams Alligator | 342219 | 没有同名或已登记的别名入口 |
| Williams Fractals | 344097 | 没有同名或已登记的别名入口 |
| ZigZag | 121058 | [Zig Zag](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:220) |

Rust 当前 20 个目录项

[Accumulation/Distribution](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:35) · [Average Directional Index (ADX)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:42) · [Average True Range (ATR)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:60) · [Awesome Oscillator](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:67) · [Bollinger Bands](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:76) · [Chaikin Money Flow](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:88) · [Commodity Channel Index (CCI)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:99) · [Donchian Channels](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:108) · [Exponential Moving Average (EMA)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:121) · [Ichimoku Cloud](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:128) · [MACD](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:142) · [Money Flow Index](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:152) · [Moving Average (SMA)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:161) · [Parabolic SAR](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:168) · [Relative Strength Index (RSI)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:175) · [Stochastic](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:184) · [SuperTrend](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:195) · [Volume Weighted Average Price (VWAP)](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:202) · [Williams %R](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:208) · [Zig Zag](D:/tradingopen/apps/web/src/chart/rust-chart-adapter.ts:220)

### Trading Platform Widget 构造选项

| 声明成员 | 声明 | 对应任务 |
| --- | --- | --- |
| `disabled_features` | [L27251](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27251) | PLAT 系列，按产品适用性核验 |
| `enabled_features` | [L27260](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27260) | PLAT 系列，按产品适用性核验 |
| `favorites` | [L27264](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27264) | PLAT 系列，按产品适用性核验 |
| `brokerConfig` | [L27269](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27269) | PLAT 系列，按产品适用性核验 |
| `broker_config` | [L27271](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27271) | PLAT 系列，按产品适用性核验 |
| `restConfig` | [L27273](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27273) | PLAT 系列，按产品适用性核验 |
| `widgetbar` | [L27278](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27278) | PLAT 系列，按产品适用性核验 |
| `rss_news_feed` | [L27294](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27294) | PLAT 系列，按产品适用性核验 |
| `rss_news_title` | [L27298](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27298) | PLAT 系列，按产品适用性核验 |
| `news_provider` | [L27327](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27327) | PLAT 系列，按产品适用性核验 |
| `trading_customization` | [L27329](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27329) | PLAT 系列，按产品适用性核验 |
| `broker_factory` | [L27339](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27339) | PLAT 系列，按产品适用性核验 |
| `debug_broker` | [L27352](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:27352) | PLAT 系列，按产品适用性核验 |

### 内部风格的公开绘图标识

DrawingToolIdentifier 是另一套公开标识。当前声明含 88 个唯一字面量，其中一个值重复声明。工具行为清单以上一节 97 个 SupportedLineTools 为基准。 [标识定义](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231)

| 原版标识 | 声明 | 归口任务 |
| --- | --- | --- |
| `arrow` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `cursor` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `dot` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `eraser` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineTool5PointsPattern` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolABCD` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArc` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArrow` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArrowMarkDown` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArrowMarker` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArrowMarkLeft` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArrowMarkRight` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolArrowMarkUp` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolBarsPattern` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolBezierCubic` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolBezierQuadro` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolBrush` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolCallout` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolCircle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolCircleLines` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolComment` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolCrossLine` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolCypherPattern` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolDateAndPriceRange` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolDateRange` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolDisjointAngle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolElliottCorrection` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolElliottDoubleCombo` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolElliottImpulse` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolElliottTriangle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolElliottTripleCombo` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolEllipse` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolExtended` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibChannel` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibCircles` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibRetracement` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibSpeedResistanceArcs` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibSpeedResistanceFan` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibSpiral` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibTimeZone` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFibWedge` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFixedRangeVolumeProfile` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFlagMark` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolFlatBottom` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolGannComplex` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolGannFan` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolGannFixed` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolGannSquare` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolGhostFeed` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolHeadAndShoulders` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolHighlighter` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolHorzLine` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolHorzRay` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolInfoLine` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolInsidePitchfork` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolNote` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolNoteAbsolute` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolParallelChannel` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPath` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPitchfan` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPitchfork` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPolyline` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPrediction` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPriceLabel` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTextNote` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolPriceRange` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolProjection` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolRay` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolRectangle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolRegressionTrend` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolRiskRewardLong` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolRiskRewardShort` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolRotatedRectangle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolSchiffPitchfork` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolSchiffPitchfork2` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolSignpost` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolSineLine` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolText` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTextAbsolute` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolThreeDrivers` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTimeCycles` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTrendAngle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTrendBasedFibExtension` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTrendBasedFibTime` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTrendLine` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTriangle` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolTrianglePattern` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |
| `LineToolVertLine` | [L29231](D:/tradingopen/charting_library-master/charting_library/charting_library.d.ts:29231) | DRAW01 与 TOOLS 中对应工具组 |

## 7. 参考目录与 v29.4.0 发布覆盖

### 参考仓库根 HTML

| 页面 | 对应内容 | 任务 |
| --- | --- | --- |
| [candlestick-pattern-scanner.html](D:/tradingopen/charting_library-master/candlestick-pattern-scanner.html) | 基于蜡烛数据扫描，结果绘图 | DEMO05 |
| [checksession.html](D:/tradingopen/charting_library-master/checksession.html) | 交易时段输入和逐日解析 | DEMO02 |
| [gartley-scanner.html](D:/tradingopen/charting_library-master/gartley-scanner.html) | Gartley 专项与商品相关参数 | DEMO05 |
| [guaranteed-gartley.html](D:/tradingopen/charting_library-master/guaranteed-gartley.html) | 放宽条件的专项检测示例 | DEMO05 |
| [harmonic-pattern-test.html](D:/tradingopen/charting_library-master/harmonic-pattern-test.html) | 形态测试和结果展示 | DEMO05 |
| [harmonic-patterns.html](D:/tradingopen/charting_library-master/harmonic-patterns.html) | 综合形态页面，示例连接本机 8083 | DEMO05 |
| [harmonic-scanner-pro.html](D:/tradingopen/charting_library-master/harmonic-scanner-pro.html) | 摆动点和高级扫描 | DEMO05 |
| [harmonic-scanner.html](D:/tradingopen/charting_library-master/harmonic-scanner.html) | 专业扫描，品种切换及结果 | DEMO05 |
| [index.html](D:/tradingopen/charting_library-master/index.html) | 标准嵌入、UDF、query 参数、存储 1.1 示例 | DEMO01 |
| [market-ready-harmonics.html](D:/tradingopen/charting_library-master/market-ready-harmonics.html) | 多数据来源与市场摆动 | DEMO05 |
| [mobile_black.html](D:/tradingopen/charting_library-master/mobile_black.html) | 移动暗色与折叠控件 | DEMO01 |
| [mobile_white.html](D:/tradingopen/charting_library-master/mobile_white.html) | 移动亮色与折叠控件 | DEMO01 |
| [multi-currency-scanner.html](D:/tradingopen/charting_library-master/multi-currency-scanner.html) | 跨品种与结果筛选 | DEMO05 |
| [professional-gartley.html](D:/tradingopen/charting_library-master/professional-gartley.html) | Gartley 专项专业流程 | DEMO05 |
| [real-data-scanner.html](D:/tradingopen/charting_library-master/real-data-scanner.html) | 根据图上数据找形态 | DEMO05 |
| [simple-gartley.html](D:/tradingopen/charting_library-master/simple-gartley.html) | 简化 Gartley 与结果面板 | DEMO05 |
| [test.html](D:/tradingopen/charting_library-master/test.html) | 原版 SDK 的多个配置与操作演示 | DEMO03 |
| [themed.html](D:/tradingopen/charting_library-master/themed.html) | 注入相对 custom_css_url | DEMO02 |
| [working-current-data.html](D:/tradingopen/charting_library-master/working-current-data.html) | 直连 Binance 日线的示例 | DEMO05 |

两份示例 Python 与正式 UDF 客户端分别核验。`serve.py` 与 `start-server.py` 为启动或静态服务用途，另有三个 BAT 脚本。DPR、显示区域、菜单分包和语言文件按功能表核验，不按哈希文件数量机械拆任务。 [Python 实时服务](D:/tradingopen/charting_library-master/live_data_server.py:211) · [Python Yahoo Finance](D:/tradingopen/charting_library-master/yfinance_server.py:20) · [UDF 历史组件](D:/tradingopen/charting_library-master/datafeeds/udf/src/history-provider.ts:67)

### v29.4.0 发布条目

| 位置 | 原版变更 | 负责任务 |
| --- | --- | --- |
| [L14](D:/tradingopen/charting_library-master/changelog.md:14) | Added new legend property. | SER09 |
| [L15](D:/tradingopen/charting_library-master/changelog.md:15) | Support multiple tick resolution. | PLAT07 |
| [L17](D:/tradingopen/charting_library-master/changelog.md:17) | Enabled custom price formatting for Watchlist values. | AXIS04 PLAT06 |
| [L21](D:/tradingopen/charting_library-master/changelog.md:21) | Updated snapshots functionality in the top toolbar. | SAVE09 |
| [L24](D:/tradingopen/charting_library-master/changelog.md:24) | Added the `use_symbol_name_for_header_toolbar` featureset. | HEAD01 |
| [L25](D:/tradingopen/charting_library-master/changelog.md:25) | Added `searchSource` parameter to `searchSymbols`. | HEAD01 DATA09 |
| [L26](D:/tradingopen/charting_library-master/changelog.md:26) | Added a new property to the `BrokerCustomUI` interface. | PLAT02 |
| [L27](D:/tradingopen/charting_library-master/changelog.md:27) | Added VWAP insufficient data warning. | STUDY08 |
| [L28](D:/tradingopen/charting_library-master/changelog.md:28) | Add featureset to display inactivity gaps on intraday charts. | AXIS10 |
| [L30](D:/tradingopen/charting_library-master/changelog.md:30) | Improved data loading efficiency by throttling data requests during user scrolling. | DATA04 |
| [L31](D:/tradingopen/charting_library-master/changelog.md:31) | Order & Position lines display the same information on desktop and mobile. | PLAT01 PLAT02 |
| [L35](D:/tradingopen/charting_library-master/changelog.md:35) | Fixed indicator template favorite menu bug. | STUDY06 |
| [L36](D:/tradingopen/charting_library-master/changelog.md:36) | Fixed Relative Strength Index indicator. | QA05 |
| [L37](D:/tradingopen/charting_library-master/changelog.md:37) | Fixed a bug where switching chart type to a Japanese one would lead to an error in the console. | STYLE07 STYLE16 STYLE17 |
| [L39](D:/tradingopen/charting_library-master/changelog.md:39) | Fixed vertical line drawing bug. | DRAW04 |
| [L40](D:/tradingopen/charting_library-master/changelog.md:40) | Fixed an error when drawing execution shapes on the chart led to an invalid chart state. | PLAT03 |
| [L41](D:/tradingopen/charting_library-master/changelog.md:41) | Fixed the spread operator issue in the Compare symbol dialog. | SER08 |
| [L42](D:/tradingopen/charting_library-master/changelog.md:42) | Fix for sameorigin.html loading from relative path. | SET07 |
| [L43](D:/tradingopen/charting_library-master/changelog.md:43) | The `_getStyleOverrides` error message. | PLAT01 PLAT02 |
| [L44](D:/tradingopen/charting_library-master/changelog.md:44) | Fix rendering of multiple execution shapes on a single bar. | PLAT03 |
| [L48](D:/tradingopen/charting_library-master/changelog.md:48) | New tutorial. | PLAT04 |
| [L50](D:/tradingopen/charting_library-master/changelog.md:50) | New troubleshooting article. | SET01 |
| [L51](D:/tradingopen/charting_library-master/changelog.md:51) | Other enhancements. | SET02 |

### 文件及发行资源索引

| 范围 | 当前文件数 | 用途 |
| --- | --- | --- |
| charting_library/bundles/ | 1944 | 按功能定位 JS、CSS、语言、字体、光标与图标 |
| charting_library/ | 8 | 入口、同源宿主、类型和包元数据 |
| datafeeds/ | 33 | UDF 源码、声明、发行包及说明 |
| .github/ | 4 | 参考仓库模板 |
| 根目录 | 34 | 上述示例、服务、文档和脚本 |

参考文件共 2023 个，排除 Git 元数据。以下索引列出可辨识的功能分包，作为区域证据。匿名数字分包、语言和 CSS 资源按交付显示场景核验。

| 分包用途名 | 原版资源 |
| --- | --- |
| add-compare-dialog | [add-compare-dialog.d11bf3eec91bbb45e2e8.js](D:/tradingopen/charting_library-master/charting_library/bundles/add-compare-dialog.d11bf3eec91bbb45e2e8.js) |
| change-interval-dialog | [change-interval-dialog.43c303b12db18a924490.js](D:/tradingopen/charting_library-master/charting_library/bundles/change-interval-dialog.43c303b12db18a924490.js) |
| chart-bottom-toolbar | [chart-bottom-toolbar.f5400bf815bf18a71f91.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-bottom-toolbar.f5400bf815bf18a71f91.js) |
| chart-event-hint | [chart-event-hint.beb5ba75e0d99ca0d3ec.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-event-hint.beb5ba75e0d99ca0d3ec.js) |
| chart-screenshot-hint | [chart-screenshot-hint.9c2d9ee1d1ca65a8aa27.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-screenshot-hint.9c2d9ee1d1ca65a8aa27.js) |
| chart-storage-external-adapter | [chart-storage-external-adapter.9c1267d07e48b8d8f53f.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-storage-external-adapter.9c1267d07e48b8d8f53f.js) |
| chart-storage-library-http | [chart-storage-library-http.4fb8f2a7e2c0b2ac7071.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-storage-library-http.4fb8f2a7e2c0b2ac7071.js) |
| chart-text-editor-renderer | [chart-text-editor-renderer.96aa1d6a274550df5c5e.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-text-editor-renderer.96aa1d6a274550df5c5e.js) |
| chart-widget-gui | [chart-widget-gui.75309572eff8d8b7b023.js](D:/tradingopen/charting_library-master/charting_library/bundles/chart-widget-gui.75309572eff8d8b7b023.js) |
| compare-model | [compare-model.b36834782b1510f27b4e.js](D:/tradingopen/charting_library-master/charting_library/bundles/compare-model.b36834782b1510f27b4e.js) |
| context-menu-renderer | [context-menu-renderer.7fff087c0bda17935d02.js](D:/tradingopen/charting_library-master/charting_library/bundles/context-menu-renderer.7fff087c0bda17935d02.js) |
| currency-label-menu-events | [currency-label-menu-events.e269bd9e406f041eb8d5.js](D:/tradingopen/charting_library-master/charting_library/bundles/currency-label-menu-events.e269bd9e406f041eb8d5.js) |
| currency-label-menu | [currency-label-menu.574a3b52565fb7ee430a.js](D:/tradingopen/charting_library-master/charting_library/bundles/currency-label-menu.574a3b52565fb7ee430a.js) |
| custom-intervals-add-dialog | [custom-intervals-add-dialog.77db9d4f9796ed64c643.js](D:/tradingopen/charting_library-master/charting_library/bundles/custom-intervals-add-dialog.77db9d4f9796ed64c643.js) |
| custom-themes-api | [custom-themes-api.03c3a946dbdd9acb5770.js](D:/tradingopen/charting_library-master/charting_library/bundles/custom-themes-api.03c3a946dbdd9acb5770.js) |
| delete-locked-line-confirm-dialog-content | [delete-locked-line-confirm-dialog-content.53a9c5f5df1264b687e2.js](D:/tradingopen/charting_library-master/charting_library/bundles/delete-locked-line-confirm-dialog-content.53a9c5f5df1264b687e2.js) |
| demonstration-highlighter | [demonstration-highlighter.f67ae87ec1068bb8268d.js](D:/tradingopen/charting_library-master/charting_library/bundles/demonstration-highlighter.f67ae87ec1068bb8268d.js) |
| drawing-toolbar | [drawing-toolbar.e22124b593441fe5404a.js](D:/tradingopen/charting_library-master/charting_library/bundles/drawing-toolbar.e22124b593441fe5404a.js) |
| export-data | [export-data.aae444f8273ee2d54f9b.js](D:/tradingopen/charting_library-master/charting_library/bundles/export-data.aae444f8273ee2d54f9b.js) |
| favorite-drawings-api | [favorite-drawings-api.ec1abe78f54ce91e86da.js](D:/tradingopen/charting_library-master/charting_library/bundles/favorite-drawings-api.ec1abe78f54ce91e86da.js) |
| favorite-indicators | [favorite-indicators.1855183210ba69fff9e4.js](D:/tradingopen/charting_library-master/charting_library/bundles/favorite-indicators.1855183210ba69fff9e4.js) |
| floating-toolbars | [floating-toolbars.9b713cdcc2aaf0749bbb.js](D:/tradingopen/charting_library-master/charting_library/bundles/floating-toolbars.9b713cdcc2aaf0749bbb.js) |
| full-tooltips-popup | [full-tooltips-popup.2757efda17f6a0eec04f.js](D:/tradingopen/charting_library-master/charting_library/bundles/full-tooltips-popup.2757efda17f6a0eec04f.js) |
| general-chart-properties-dialog | [general-chart-properties-dialog.b8d24061f85e7c41e09e.js](D:/tradingopen/charting_library-master/charting_library/bundles/general-chart-properties-dialog.b8d24061f85e7c41e09e.js) |
| general-property-page | [general-property-page.8e71fcfef583b7d9ce35.js](D:/tradingopen/charting_library-master/charting_library/bundles/general-property-page.8e71fcfef583b7d9ce35.js) |
| get-error-card | [get-error-card.04b8d60c4104ce77bfae.js](D:/tradingopen/charting_library-master/charting_library/bundles/get-error-card.04b8d60c4104ce77bfae.js) |
| global-search-dialog | [global-search-dialog.f8ee5f76976f7be1234f.js](D:/tradingopen/charting_library-master/charting_library/bundles/global-search-dialog.f8ee5f76976f7be1234f.js) |
| go-to-date-dialog-impl | [go-to-date-dialog-impl.2964d9695fbef38df17c.js](D:/tradingopen/charting_library-master/charting_library/bundles/go-to-date-dialog-impl.2964d9695fbef38df17c.js) |
| hammerjs | [hammerjs.6e30e0c48af40bf2f6c0.js](D:/tradingopen/charting_library-master/charting_library/bundles/hammerjs.6e30e0c48af40bf2f6c0.js) |
| header-toolbar | [header-toolbar.b988704f5babf67fa9a6.js](D:/tradingopen/charting_library-master/charting_library/bundles/header-toolbar.b988704f5babf67fa9a6.js) |
| ichart-storage | [ichart-storage.1144e5a1b4f8503ee572.js](D:/tradingopen/charting_library-master/charting_library/bundles/ichart-storage.1144e5a1b4f8503ee572.js) |
| insert-image-dialog | [insert-image-dialog.2cd66863e222e6701e1b.js](D:/tradingopen/charting_library-master/charting_library/bundles/insert-image-dialog.2cd66863e222e6701e1b.js) |
| library-studies | [library-studies.538702d65096d9a3d6b4.js](D:/tradingopen/charting_library-master/charting_library/bundles/library-studies.538702d65096d9a3d6b4.js) |
| library | [library.6ef314468a2a940f40f4.js](D:/tradingopen/charting_library-master/charting_library/bundles/library.6ef314468a2a940f40f4.js) |
| line-tool-5points-pattern | [line-tool-5points-pattern.6263308902575ad8a026.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-5points-pattern.6263308902575ad8a026.js) |
| line-tool-abcd | [line-tool-abcd.c98d47bf3b71d452d58b.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-abcd.c98d47bf3b71d452d58b.js) |
| line-tool-anchored-vwap | [line-tool-anchored-vwap.294e75f950a6600b59c2.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-anchored-vwap.294e75f950a6600b59c2.js) |
| line-tool-arc | [line-tool-arc.d2e2962fd7645f47f876.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-arc.d2e2962fd7645f47f876.js) |
| line-tool-arrow-mark | [line-tool-arrow-mark.19e8b788cdb0919595a2.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-arrow-mark.19e8b788cdb0919595a2.js) |
| line-tool-arrow-marker | [line-tool-arrow-marker.ef1d87c6fcc9f4200c3c.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-arrow-marker.ef1d87c6fcc9f4200c3c.js) |
| line-tool-arrow | [line-tool-arrow.5337f39176d282681107.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-arrow.5337f39176d282681107.js) |
| line-tool-balloon | [line-tool-balloon.260ed2e96fa2f096e16c.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-balloon.260ed2e96fa2f096e16c.js) |
| line-tool-bars-pattern | [line-tool-bars-pattern.fd9c8e049ac79fbcc2fb.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-bars-pattern.fd9c8e049ac79fbcc2fb.js) |
| line-tool-bezier-cubic | [line-tool-bezier-cubic.3dfdff2b64d0a5ca56f0.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-bezier-cubic.3dfdff2b64d0a5ca56f0.js) |
| line-tool-bezier-quadro | [line-tool-bezier-quadro.34e4a41c4df11cc2722c.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-bezier-quadro.34e4a41c4df11cc2722c.js) |
| line-tool-brush | [line-tool-brush.ee0f230877d5db0665c5.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-brush.ee0f230877d5db0665c5.js) |
| line-tool-callout | [line-tool-callout.f2e464e61dff92f48aff.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-callout.f2e464e61dff92f48aff.js) |
| line-tool-circle | [line-tool-circle.cc334eab092e1765d566.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-circle.cc334eab092e1765d566.js) |
| line-tool-comment | [line-tool-comment.2b6661ea10d34449f371.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-comment.2b6661ea10d34449f371.js) |
| line-tool-cross-line | [line-tool-cross-line.eebadbe6029f6639649b.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-cross-line.eebadbe6029f6639649b.js) |
| line-tool-cyclic-lines | [line-tool-cyclic-lines.d262ab58e6a1e37a318c.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-cyclic-lines.d262ab58e6a1e37a318c.js) |
| line-tool-cypher-pattern | [line-tool-cypher-pattern.b08efdd378a6e81ef8d2.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-cypher-pattern.b08efdd378a6e81ef8d2.js) |
| line-tool-date-and-price-range | [line-tool-date-and-price-range.fe461cde786ddb040db9.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-date-and-price-range.fe461cde786ddb040db9.js) |
| line-tool-date-range | [line-tool-date-range.c2c265a1a3a29e00e706.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-date-range.c2c265a1a3a29e00e706.js) |
| line-tool-disjoint-channel | [line-tool-disjoint-channel.1989d22edae7a5c7ef34.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-disjoint-channel.1989d22edae7a5c7ef34.js) |
| line-tool-ellipse | [line-tool-ellipse.805f4a25f140c639eb87.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-ellipse.805f4a25f140c639eb87.js) |
| line-tool-emoji | [line-tool-emoji.4877448f5bb1b9f3de05.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-emoji.4877448f5bb1b9f3de05.js) |
| line-tool-extended | [line-tool-extended.3cbf51ef60d63e3983cf.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-extended.3cbf51ef60d63e3983cf.js) |
| line-tool-fib-channel | [line-tool-fib-channel.dafadf3d8f76c629d725.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-channel.dafadf3d8f76c629d725.js) |
| line-tool-fib-circles | [line-tool-fib-circles.3d32e2f0d522ff55bc47.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-circles.3d32e2f0d522ff55bc47.js) |
| line-tool-fib-retracement | [line-tool-fib-retracement.21cd5f9d377b168cd32e.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-retracement.21cd5f9d377b168cd32e.js) |
| line-tool-fib-speed-resistance-arcs | [line-tool-fib-speed-resistance-arcs.fa637d08945b1678e88d.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-speed-resistance-arcs.fa637d08945b1678e88d.js) |
| line-tool-fib-speed-resistance-fan | [line-tool-fib-speed-resistance-fan.dca6ff066c5fdc6feeef.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-speed-resistance-fan.dca6ff066c5fdc6feeef.js) |
| line-tool-fib-spiral | [line-tool-fib-spiral.321bcf488423993d1325.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-spiral.321bcf488423993d1325.js) |
| line-tool-fib-timezone | [line-tool-fib-timezone.1be7aea3345f62c946c0.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-timezone.1be7aea3345f62c946c0.js) |
| line-tool-fib-wedge | [line-tool-fib-wedge.2000cb0299da9d5c270a.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-fib-wedge.2000cb0299da9d5c270a.js) |
| line-tool-flag-mark | [line-tool-flag-mark.ecfbb92c1fe43bbb6eb8.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-flag-mark.ecfbb92c1fe43bbb6eb8.js) |
| line-tool-flat-bottom | [line-tool-flat-bottom.ef1dc89d7d7faf6420cc.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-flat-bottom.ef1dc89d7d7faf6420cc.js) |
| line-tool-gann-complex | [line-tool-gann-complex.8f27bb6c7b49cba52180.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-gann-complex.8f27bb6c7b49cba52180.js) |
| line-tool-gann-fan | [line-tool-gann-fan.22c773e811ba8b2d7caa.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-gann-fan.22c773e811ba8b2d7caa.js) |
| line-tool-gann-fixed | [line-tool-gann-fixed.3db1ca2ccff68d9c5618.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-gann-fixed.3db1ca2ccff68d9c5618.js) |
| line-tool-gann-square | [line-tool-gann-square.bdee506d401471928f7f.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-gann-square.bdee506d401471928f7f.js) |
| line-tool-ghost-feed | [line-tool-ghost-feed.d4c0d87d92f45e88a356.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-ghost-feed.d4c0d87d92f45e88a356.js) |
| line-tool-head-and-shoulders | [line-tool-head-and-shoulders.39551a52d95c24cfddb3.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-head-and-shoulders.39551a52d95c24cfddb3.js) |
| line-tool-highlighter | [line-tool-highlighter.2d3e8ad7c47abff0b80b.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-highlighter.2d3e8ad7c47abff0b80b.js) |
| line-tool-horizontal-line | [line-tool-horizontal-line.18e53e9628623c53f76e.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-horizontal-line.18e53e9628623c53f76e.js) |
| line-tool-horizontal-ray | [line-tool-horizontal-ray.5ef049b044be26e418f0.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-horizontal-ray.5ef049b044be26e418f0.js) |
| line-tool-icon | [line-tool-icon.da5d50b03d4be9b941d7.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-icon.da5d50b03d4be9b941d7.js) |
| line-tool-image | [line-tool-image.f18d8a63cf1dd81f0d88.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-image.f18d8a63cf1dd81f0d88.js) |
| line-tool-info-line | [line-tool-info-line.d7bb260e91a35dfd5503.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-info-line.d7bb260e91a35dfd5503.js) |
| line-tool-inside-pitchfork | [line-tool-inside-pitchfork.45316fac341acce1d8f8.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-inside-pitchfork.45316fac341acce1d8f8.js) |
| line-tool-note | [line-tool-note.6b0c21a5d86658ee9809.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-note.6b0c21a5d86658ee9809.js) |
| line-tool-order | [line-tool-order.6295ec35522b8432a85e.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-order.6295ec35522b8432a85e.js) |
| line-tool-parallel-channel | [line-tool-parallel-channel.cedec45efced95505b7d.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-parallel-channel.cedec45efced95505b7d.js) |
| line-tool-path | [line-tool-path.d999333ab31c578011b9.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-path.d999333ab31c578011b9.js) |
| line-tool-pitch-fan | [line-tool-pitch-fan.6bb3c812b7e898c9bab3.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-pitch-fan.6bb3c812b7e898c9bab3.js) |
| line-tool-pitchfork | [line-tool-pitchfork.5418a2d34d6b78f716dc.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-pitchfork.5418a2d34d6b78f716dc.js) |
| line-tool-poly-line | [line-tool-poly-line.492a52ede167918754e7.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-poly-line.492a52ede167918754e7.js) |
| line-tool-position | [line-tool-position.b2935b11001a6b3d8dba.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-position.b2935b11001a6b3d8dba.js) |
| line-tool-prediction | [line-tool-prediction.deabe2b851af076f2193.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-prediction.deabe2b851af076f2193.js) |
| line-tool-price-label | [line-tool-price-label.9928d8c78aa8e2e8686c.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-price-label.9928d8c78aa8e2e8686c.js) |
| line-tool-price-note | [line-tool-price-note.d8636434a285be606160.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-price-note.d8636434a285be606160.js) |
| line-tool-price-range | [line-tool-price-range.ec0e1080c347b97c9812.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-price-range.ec0e1080c347b97c9812.js) |
| line-tool-projection | [line-tool-projection.6d5f43c6a02878585d61.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-projection.6d5f43c6a02878585d61.js) |
| line-tool-ray | [line-tool-ray.dd3c08a366baf0d6dba6.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-ray.dd3c08a366baf0d6dba6.js) |
| line-tool-rectangle | [line-tool-rectangle.92ee36c3cca1d9408530.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-rectangle.92ee36c3cca1d9408530.js) |
| line-tool-regression-trend | [line-tool-regression-trend.9ec2dca5dd039a0d0625.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-regression-trend.9ec2dca5dd039a0d0625.js) |
| line-tool-risk-reward-long | [line-tool-risk-reward-long.72b60477bb30e1a62478.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-risk-reward-long.72b60477bb30e1a62478.js) |
| line-tool-risk-reward-short | [line-tool-risk-reward-short.ac91a7312c853449a9b5.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-risk-reward-short.ac91a7312c853449a9b5.js) |
| line-tool-rotated-rectangle | [line-tool-rotated-rectangle.9b7648d4802398a8cb51.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-rotated-rectangle.9b7648d4802398a8cb51.js) |
| line-tool-schiff-pitchfork | [line-tool-schiff-pitchfork.43fa465654886a69616a.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-schiff-pitchfork.43fa465654886a69616a.js) |
| line-tool-schiff-pitchfork2 | [line-tool-schiff-pitchfork2.4aa71e356859926db3a2.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-schiff-pitchfork2.4aa71e356859926db3a2.js) |
| line-tool-signpost | [line-tool-signpost.44337a8394827d0d1310.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-signpost.44337a8394827d0d1310.js) |
| line-tool-sine-line | [line-tool-sine-line.672ae4cff5daaebdbb5c.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-sine-line.672ae4cff5daaebdbb5c.js) |
| line-tool-sticker | [line-tool-sticker.ce6f4bb24e50170dbbbb.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-sticker.ce6f4bb24e50170dbbbb.js) |
| line-tool-table | [line-tool-table.1eb09cfdedf2e78f577d.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-table.1eb09cfdedf2e78f577d.js) |
| line-tool-text-note | [line-tool-text-note.cdad539f93d06424338a.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-text-note.cdad539f93d06424338a.js) |
| line-tool-text | [line-tool-text.8f89ff578dd468af9027.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-text.8f89ff578dd468af9027.js) |
| line-tool-three-drivers | [line-tool-three-drivers.ae561b848687458ec130.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-three-drivers.ae561b848687458ec130.js) |
| line-tool-time-cycles | [line-tool-time-cycles.df64378236249eb84118.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-time-cycles.df64378236249eb84118.js) |
| line-tool-trend-angle | [line-tool-trend-angle.a826bc4c58d73a1fba44.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-trend-angle.a826bc4c58d73a1fba44.js) |
| line-tool-trend-based-fib-extension | [line-tool-trend-based-fib-extension.9fe656a23f88c989ec9e.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-trend-based-fib-extension.9fe656a23f88c989ec9e.js) |
| line-tool-trend-based-fib-time | [line-tool-trend-based-fib-time.22fc6bd0bf04f52638ee.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-trend-based-fib-time.22fc6bd0bf04f52638ee.js) |
| line-tool-trend-line | [line-tool-trend-line.a5e4cd0c9c158e793b55.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-trend-line.a5e4cd0c9c158e793b55.js) |
| line-tool-triangle-pattern | [line-tool-triangle-pattern.47f266dbf2efbe2162c4.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-triangle-pattern.47f266dbf2efbe2162c4.js) |
| line-tool-triangle | [line-tool-triangle.55b8d2807089ae6869ee.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-triangle.55b8d2807089ae6869ee.js) |
| line-tool-vertical-line | [line-tool-vertical-line.001de2bf4e8afd5eecfe.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-vertical-line.001de2bf4e8afd5eecfe.js) |
| line-tool-volume-profile | [line-tool-volume-profile.4b3b47133acbace3e4e1.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tool-volume-profile.4b3b47133acbace3e4e1.js) |
| line-tools-icons | [line-tools-icons.6270f97faffd65a49d40.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tools-icons.6270f97faffd65a49d40.js) |
| line-tools-synchronizer | [line-tools-synchronizer.db411c09fa8a1f3938dd.js](D:/tradingopen/charting_library-master/charting_library/bundles/line-tools-synchronizer.db411c09fa8a1f3938dd.js) |
| load-chart-dialog | [load-chart-dialog.3a80aaa8a3780555d7bf.js](D:/tradingopen/charting_library-master/charting_library/bundles/load-chart-dialog.3a80aaa8a3780555d7bf.js) |
| lollipop-tooltip-renderer | [lollipop-tooltip-renderer.7c400941d19103307b25.js](D:/tradingopen/charting_library-master/charting_library/bundles/lollipop-tooltip-renderer.7c400941d19103307b25.js) |
| lt-icons-atlas | [lt-icons-atlas.b322584213cf8db18142.js](D:/tradingopen/charting_library-master/charting_library/bundles/lt-icons-atlas.b322584213cf8db18142.js) |
| lt-pane-views | [lt-pane-views.cf9d7448e928a6e8c713.js](D:/tradingopen/charting_library-master/charting_library/bundles/lt-pane-views.cf9d7448e928a6e8c713.js) |
| lt-property-pages-with-definitions | [lt-property-pages-with-definitions.7750bdfe8b8d39e6ee0a.js](D:/tradingopen/charting_library-master/charting_library/bundles/lt-property-pages-with-definitions.7750bdfe8b8d39e6ee0a.js) |
| lt-stickers-atlas | [lt-stickers-atlas.28f311a546f5aa99113a.js](D:/tradingopen/charting_library-master/charting_library/bundles/lt-stickers-atlas.28f311a546f5aa99113a.js) |
| manage-drawings-dialog | [manage-drawings-dialog.d398b4b164bfe467f5d9.js](D:/tradingopen/charting_library-master/charting_library/bundles/manage-drawings-dialog.d398b4b164bfe467f5d9.js) |
| new-confirm-inputs-dialog | [new-confirm-inputs-dialog.afc7a08821bc5df64ef9.js](D:/tradingopen/charting_library-master/charting_library/bundles/new-confirm-inputs-dialog.afc7a08821bc5df64ef9.js) |
| new-edit-object-dialog | [new-edit-object-dialog.085c77106105c12777fe.js](D:/tradingopen/charting_library-master/charting_library/bundles/new-edit-object-dialog.085c77106105c12777fe.js) |
| object-tree-dialog | [object-tree-dialog.260a976938e387b0726b.js](D:/tradingopen/charting_library-master/charting_library/bundles/object-tree-dialog.260a976938e387b0726b.js) |
| price-scale-mode-buttons-renderer | [price-scale-mode-buttons-renderer.7e813f280229de3d710b.js](D:/tradingopen/charting_library-master/charting_library/bundles/price-scale-mode-buttons-renderer.7e813f280229de3d710b.js) |
| restricted-toolset | [restricted-toolset.8ce53ffa965b5163ec2b.js](D:/tradingopen/charting_library-master/charting_library/bundles/restricted-toolset.8ce53ffa965b5163ec2b.js) |
| runtime | [runtime.23405bb06c49e3d455da.js](D:/tradingopen/charting_library-master/charting_library/bundles/runtime.23405bb06c49e3d455da.js) |
| series-icons-map | [series-icons-map.0233460790ed227b7d97.js](D:/tradingopen/charting_library-master/charting_library/bundles/series-icons-map.0233460790ed227b7d97.js) |
| series-pane-views | [series-pane-views.2960218970c17f66f4d5.js](D:/tradingopen/charting_library-master/charting_library/bundles/series-pane-views.2960218970c17f66f4d5.js) |
| share-chart-to-social-utils | [share-chart-to-social-utils.e6a25f4006607ca48421.js](D:/tradingopen/charting_library-master/charting_library/bundles/share-chart-to-social-utils.e6a25f4006607ca48421.js) |
| show-theme-save-dialog | [show-theme-save-dialog.13fd53598db85ddaf6d5.js](D:/tradingopen/charting_library-master/charting_library/bundles/show-theme-save-dialog.13fd53598db85ddaf6d5.js) |
| simple-dialog | [simple-dialog.d0bb94e2f7cbbcb4b593.js](D:/tradingopen/charting_library-master/charting_library/bundles/simple-dialog.d0bb94e2f7cbbcb4b593.js) |
| source-properties-editor | [source-properties-editor.ee8cc2b562199f399ca1.js](D:/tradingopen/charting_library-master/charting_library/bundles/source-properties-editor.ee8cc2b562199f399ca1.js) |
| studies | [studies.7e1387f8ed2a2eb9ec3a.js](D:/tradingopen/charting_library-master/charting_library/bundles/studies.7e1387f8ed2a2eb9ec3a.js) |
| study-inputs-pane-views | [study-inputs-pane-views.40514e36e1d2d7e2e969.js](D:/tradingopen/charting_library-master/charting_library/bundles/study-inputs-pane-views.40514e36e1d2d7e2e969.js) |
| study-market | [study-market.e9c97c4731663ba0ad49.js](D:/tradingopen/charting_library-master/charting_library/bundles/study-market.e9c97c4731663ba0ad49.js) |
| study-pane-views | [study-pane-views.b80513f731e4b3a193eb.js](D:/tradingopen/charting_library-master/charting_library/bundles/study-pane-views.b80513f731e4b3a193eb.js) |
| study-property-pages-with-definitions | [study-property-pages-with-definitions.49669f6cdb5f430c10b2.js](D:/tradingopen/charting_library-master/charting_library/bundles/study-property-pages-with-definitions.49669f6cdb5f430c10b2.js) |
| study-template-dialog | [study-template-dialog.1e4a3250df7209707900.js](D:/tradingopen/charting_library-master/charting_library/bundles/study-template-dialog.1e4a3250df7209707900.js) |
| symbol-info-dialog-impl | [symbol-info-dialog-impl.bfa616edcb923b7a6e94.js](D:/tradingopen/charting_library-master/charting_library/bundles/symbol-info-dialog-impl.bfa616edcb923b7a6e94.js) |
| symbol-search-dialog | [symbol-search-dialog.76e488d2d451bf03f11f.js](D:/tradingopen/charting_library-master/charting_library/bundles/symbol-search-dialog.76e488d2d451bf03f11f.js) |
| tablecontext-menu | [tablecontext-menu.73067184a7f2d03f3339.js](D:/tradingopen/charting_library-master/charting_library/bundles/tablecontext-menu.73067184a7f2d03f3339.js) |
| take-chart-image-impl | [take-chart-image-impl.06b7f0e04f7a2a290f26.js](D:/tradingopen/charting_library-master/charting_library/bundles/take-chart-image-impl.06b7f0e04f7a2a290f26.js) |
| user-defined-bars-marks-tooltip | [user-defined-bars-marks-tooltip.f1bc9e9a5112927f9e52.js](D:/tradingopen/charting_library-master/charting_library/bundles/user-defined-bars-marks-tooltip.f1bc9e9a5112927f9e52.js) |

## 8. 发布与验收记录

- 工作台基础完成时，所有已经呈现的按钮有可预期结果。保存失败不会显示成功，历史补载不覆盖实时尾部，实际六种菜单样式可用，跨图状态与策略跳转正确。
- 高级图表覆盖按已经选定的样式、工具、指标、设置和公开 API 索引记录。功能、输入、生命周期、返回值、错误、恢复和移动体验分别验证。
- 版本对齐时逐项记录原版对应入口、当前实现路径、约束、数据夹具和已验收环境。状态建议使用待实现、部分实现、静态证据已核对、通过、产品条件、范围外。
- Rust 原生和 Wasm 各过编译和验证门槛。使用同一固定行情对照样式、轴、十字星、画线、图例及导出，按 WebGPU/WebGL2、DPR、窄屏、主题和语言组合记录。
- 本计划包含既有源码复核结果及后续实施安排。文档核对依赖、文件定位与声明覆盖。运行表现与指标数值需要在实施阶段执行用例。

## 2026-11-26 补充：选中绘图后的浮动控制栏

本项专门对照 `charting_library/bundles/floating-toolbars.9b713cdcc2aaf0749bbb.js`、`drawing-toolbar.e22124b593441fe5404a.js`、`new-edit-object-dialog.085c77106105c12777fe.js` 以及 `charting_library.d.ts` 中的 selection、`ILineDataSourceApi`、对象属性和绘图模板接口。截图中的控制栏属于“选中对象上下文工具栏”，它不是左侧绘图工具目录，必须与 Canvas 的选中 ID、对象树和命令历史共享状态。

### 已落地

| 能力 | 当前实现 | 对应文件 | 状态 |
|---|---|---|---|
| 选中后显示浮动栏 | 订阅 `subscribeDrawingObjectSelection`，按选中绘图锚点平均位置定位；光标工具下显示，隐藏对象仍可保留工具栏以恢复显示 | `apps/web/src/chart/RustChartCanvas.tsx` | 已实现 |
| 拖动柄与浮动栏移动 | `GripVertical` 支持 pointer capture、拖动偏移和选中对象切换时重置；图表锚点移动时偏移随栏保留 | `apps/web/src/chart/SelectedDrawingToolbar.tsx` | 已实现，未持久化 |
| 颜色 | color input 及绘图颜色预览，提交现有属性命令栈 | `SelectedDrawingToolbar.tsx`、`drawing-object-bridge.ts` | 已实现 |
| 线宽与线型 | 线类绘图提供 `1/1.6/2/3/4px`、solid/dashed/dotted | `SelectedDrawingToolbar.tsx` | 已实现 |
| 锁定/解锁 | 锁定后隐藏样式和删除，保留解锁入口 | `RustChartCanvas.tsx`、`drawing-object-bridge.ts` | 已实现 |
| 删除 | 通过现有 `deleteDrawings` 和撤销历史删除当前对象 | `RustChartCanvas.tsx` | 已实现 |
| 更多菜单及属性快捷按钮 | 更多菜单含属性编辑/层级/45° 对齐/保存模板；新增与原版 settings 图标对应的栏内属性快捷入口 | `SelectedDrawingToolbar.tsx` | 已实现，专属属性仍按类型补齐 |
| 属性编辑与模板 | 复用属性编辑器、`DrawingTemplateService` 和版本校验 | `RustChartCanvas.tsx` | 已实现 |

### 与 TradingView 仍有差异

| TradingView 行为/接口证据 | 当前差异 | 修改建议 | 优先级 |
|---|---|---|---|
| 浮动栏可拖动并在视图变化后保持用户位置 | 已按 `floating-toolbars` 的 `_loadPosition`、`checkPosition`、`_onWindowResize`、`_savePosition` 语义实现 pointer capture、localStorage、ResizeObserver/window resize clamp；键为 chartId+drawingId，跨图不串状态 | 当前存储为浏览器本地 UI 状态，尚未纳入服务端布局快照 | P1，已实现（本地持久化） |
| `clone`/`copy`、复制后重新选择 | 已在浮动栏增加 Copy 按钮；`cloneDrawing` 深拷贝点位/样式，副本重置 locked/hidden 并发布新选择事件，单步进入 history | 后续补复制跨图同步、组归属和 TradingView 的完整 clone 菜单语义 | P1，部分完成 |
| `visibility`/hide/show | 已增加 Eye/EyeOff 快捷按钮，复用 `toggle-visibility` history；隐藏对象仍保留选择以便从浮动栏恢复显示 | 后续与对象树、跨布局同步统一，并决定隐藏后是否保留工具栏 | P1，部分完成 |
| anchor、screen anchor、45° align | `align-to-45` 已接入更多菜单、history、撤销/重做；`anchored_text`/`anchored_note` 已有 `anchorXPercent`/`anchorYPercent` 渲染与命中模型；浮动栏仍未提供 toggle-anchor 快捷键，普通数据锚点转屏幕百分比尚未完成 | 对照 `ILineDataSourceApi.getAnchoredPosition/setAnchoredPosition` 增加可逆锚定切换和持久化迁移 | P2，部分完成 |
| bring forward/backward、front/back | 已按原版 z-order 动作接入浮动栏更多菜单，单步/顶层/底层都纳入 history、对象顺序及撤销/重做 | 对象树仍需显式展示同一顺序，并补多选批量层级动作 | P2，部分完成 |
| sync drawings / visibility across layout | 原版有 line-tools-synchronizer 和组同步能力；当前为单 Canvas 局部状态 | 先定义 chart/layout/symbol 的同步范围，再以 revision 防止回环广播 | P2 |
| 多选工具栏 | 原版 selection API 支持实体集合；当前只保存单一 `selectedDrawingId` | 引入 `selectedDrawingIds`，批量锁定、删除、颜色和层级；单选属性编辑仍保持原有入口 | P2 |
| 复杂类型专属控件 | 已对照 `floating-toolbars` 与 `lt-property-pages` 为文字/标注接入字号、文字色、背景色；属性提交纳入 history，D03-D10 图元持久化白名单已补齐；图片仍按原版图片属性单独处理 | 风险收益、Fib、图片尺寸/旋转/透明度、表格行列等仍需逐工具属性页闭环 | P1/P2，部分完成 |

### 本项验收

- `apps/web/src/chart/SelectedDrawingToolbar.test.tsx`：控制栏、颜色/线宽/线型、锁定、删除、复制、隐藏/显示、更多入口和锁定态收敛测试。
- `apps/web/src/chart/drawing-zorder-properties.test.ts`：绘图属性、层级、clone 和 visibility 命令回归测试。
- `pnpm exec tsc --noEmit`：Web 类型检查通过。
- 尚未宣称 TradingView 完全一致；跨布局同步、多选、普通数据锚点与屏幕锚点可逆切换、图片/风险收益/Fib/表格专属属性仍按上表排期。
