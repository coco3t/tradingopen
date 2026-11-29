# `rust-charts` 架构设计文档（Phase 1）

> **设计原则（Clean-Room & Data-Oriented Design）**
> 本引擎仅参考工作区中公开的 TypeScript 契约（[charting_library.d.ts](file:///d:/tradingopen/charting_library-master/charting_library/charting_library.d.ts)、[datafeed-api.d.ts](file:///d:/tradingopen/charting_library-master/charting_library/datafeed-api.d.ts)）与业务集成代码（[ChartPane.tsx](file:///d:/tradingopen/apps/web/src/chart/ChartPane.tsx)、[crypto-datafeed.ts](file:///d:/tradingopen/apps/web/src/chart/crypto-datafeed.ts)、[PineLabelsOverlay.tsx](file:///d:/tradingopen/apps/web/src/chart/PineLabelsOverlay.tsx)），**不接触任何闭源混淆 JS Bundle**。
> 摒弃原 JS 端深层面向对象继承树与 DOM/iframe 耦合，采用 Rust 连续内存（`Vec` / `#[repr(C)]` GPU 实例缓冲）、值语义结构体与无分支坐标运算，面向 `winit` + `wgpu`（Instanced Rendering）+ `glyphon` 构建。

---

## 1. 核心模块映射表（TS 契约 → Rust DOD 重构）

| 原版概念 / 工作区来源 | 原版痛点 / TS 特征 | Rust 目标模块 | Data-Oriented 重构策略 |
| :--- | :--- | :--- | :--- |
| **TimeScale**<br>`ITimeScaleApi` (`barSpacing`, `rightOffset`, `coordinateToTime`, `width`) | 依赖内部对象树与 `WatchedValue` 订阅回调，外部覆盖层（如 `PineLabelsOverlay`）需二分反查 `coordinateToTime` | `src/core/time_scale.rs`<br>`struct TimeScale` | 纯值结构体：维护 `bar_spacing: f64`、`right_offset: f64`、`pane_width: f32`，直接 `O(1)` 完成 `index <-> x_px` 与可见索引切片计算 |
| **PriceScale**<br>`IPriceScaleApi` (`VisiblePriceRange`, `isAutoScale`, `isInverted`) | 轴计算与 DOM Canvas 2D 绘制耦合 | `src/core/price_scale.rs`<br>`struct PriceScale` | 纯值结构体：维护 `min: f64`、`max: f64`、`auto_scale: bool`、`top_margin`/`bottom_margin`，内置可复用缓冲区生成 Nice Ticks |
| **Viewport & Coordinate**<br>`ChartPane` 区域划分与缩放联动 | iframe 内外坐标割裂，需要测算 `.chart-gui-wrapper` 偏移 | `src/core/viewport.rs`<br>`struct Viewport` | 统一管理物理像素尺寸、DPI `scale_factor`、主图区（`chart_rect`）、右侧价格轴（`price_axis_rect`）与底部时间轴（`time_axis_rect`） |
| **Bar / Series Data**<br>`Bar` (`time, open, high, low, close, volume`) | JS 对象数组（AoS 堆分散对象），每次合并 `new Map` + 拷贝数组造成 GC 压力 | `src/data/series.rs`<br>`struct Candle`, `struct CandleSeries`, `struct LineSeries` | 连续扁平 `Vec<Candle>`（64-bit `f64` 精度），末尾原地更新 `last_mut()`；上传 GPU 时转换为带基准价平移的 `#[repr(C)] CandleInstance` |
| **Interaction State Machine**<br>滚轮缩放、左键拖拽、`CrossHairMovedEventParams` | DOM `pointermove` / `wheel` 事件散落，十字星与覆盖层需手动同步 | `src/input/state.rs`<br>`enum InteractionState`, `struct CrosshairState` | 显式有限状态机（`Idle` / `Panning` / `PriceScaling`），光标位置 `O(1)` 吸附最近 K 线索引并缓存标签文本 |
| **Canvas 2D / DOM 渲染**<br>`ChartingLibraryWidget` (`#131722` / `#089981` / `#f23645`) | CPU Canvas 2D 逐根绘制，受限主线程帧率与浏览器重排 | `src/render/`<br>`GpuContext`, `CandlePipeline`, `GridPipeline`, `AxisTextRenderer` | `wgpu` 单次 Instanced Draw Call 批量绘制可见 K 线（影线+实体）与网格；`glyphon` 渲染刻度与十字星标签，渲染循环内零 `Vec` 扩容 |
| **Window / Platform**<br>浏览器 DOM 容器 (`containerId`) | 强绑定浏览器 DOM 与 `iframe` | `src/app.rs` (`winit` 原生桌面端) | 窗口层与引擎核心完全分离；核心状态不依赖 `winit` 类型，预留未来接入 `wasm32` WebGPU/Canvas 的边界 |

---

## 2. 核心算法与内存布局设计

### 2.1 坐标双向映射算法（O(1) 无分支主体）

设主图区宽度为 $W$（物理像素），高度为 $H$，K 线总数为 $N$（若 $N = 0$ 则提前返回）。以**最右侧最新 K 线为参考基准**（与 TradingView `rightOffset` 语义完全一致）：

- **时间轴 (`index <-> x_px`)**：
  设最右端基准中心位置为：
  $$\text{base\_x} = W - (\text{right\_offset} + 0.5) \cdot \text{bar\_spacing}$$
  - **索引 → 屏幕 X**：
    $$x(i) = \text{base\_x} - ((N - 1) - i) \cdot \text{bar\_spacing}$$
  - **屏幕 X → 浮点索引（及吸附整数索引）**：
    $$i_f(x) = (N - 1) - \frac{\text{base\_x} - x}{\text{bar\_spacing}}, \quad i_{\text{snap}} = \text{clamp}(\text{round}(i_f), 0, N - 1)$$
  - **可见区间裁剪 `[start_idx, end_idx]`**（只上传屏幕内 K 线到 GPU，避免无意义顶点）：
    由 $x \in [-\text{bar\_spacing}, W + \text{bar\_spacing}]$ 反解浮点索引范围并夹紧到 $[0, N)$。

- **光标锚点缩放（Zoom at Cursor X）**：
  缩放前记录光标处浮点索引 $i_{\text{anchor}} = i_f(x_{\text{cursor}})$；将 `bar_spacing` 按滚轮因子更新并夹紧到 `[min_spacing, max_spacing]`（如 `[1.5, 80.0]`）后，反推新的 `right_offset` 以保持 $x(i_{\text{anchor}}) \equiv x_{\text{cursor}}$：
  $$\text{right\_offset}_{\text{new}} = \frac{W - x_{\text{cursor}}}{\text{bar\_spacing}_{\text{new}}} - 0.5 - ((N - 1) - i_{\text{anchor}})$$

- **价格轴 (`price <-> y_px`) 与 `f32` 防抖动（Camera-Relative Precision）**：
  - 数据层全部以 `f64` 存储价格（如 BTC `96432.55` 或山寨币 `0.0001234`）。
  - 屏幕 Y 轴向下递增（顶部 `y = 0`，底部 `y = H`），设可视价格区间为 $[P_{\min}, P_{\max}]$（已包含上下边距 `padding`），跨度 $\Delta P = P_{\max} - P_{\min}$：
    $$y(p) = H \cdot \left(1.0 - \frac{p - P_{\min}}{\Delta P}\right), \quad p(y) = P_{\min} + \left(1.0 - \frac{y}{H}\right) \cdot \Delta P$$
  - **GPU 精度策略**：CPU 在 `f64` 下完成平移归一化或以视口中点价格 $P_{\text{ref}} = \frac{P_{\min} + P_{\max}}{2}$ 做相对偏移后再转为 `f32` 写入 `CandleInstance` 与 Uniform，彻底避免大数值价格转 `f32` 造成的像素抖动（Z-fighting / 闪烁）。

### 2.2 面向数据设计（DOD）与 GPU 实例化布局

```rust
// CPU 连续内存：1 个 Candle = 48 bytes，缓存行友好，Vec<Candle> 零指针跳转
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Candle {
    pub time: i64,   // UTC Unix 毫秒或秒时间戳
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

// GPU 实例化数据（32 bytes，严格 16-byte 对齐，bytemuck::Pod）
// 每根 K 线在 Vertex Shader 中拆分为实体与影线或使用两个独立轻量 Instanced Pass：
// 方案：单 Pass 6 顶点或双 Instanced Draw（1 次 Draw 画全部影线，1 次 Draw 画全部实体，总计仅 2 次 Draw Call）
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct CandleInstance {
    pub x_center: f32,     // 屏幕逻辑/物理 X 中心
    pub body_top: f32,     // 实体上边界 Y（px）
    pub body_bottom: f32,  // 实体下边界 Y（px）
    pub high_y: f32,       // 上影线顶点 Y（px）
    pub low_y: f32,        // 下影线底点 Y（px）
    pub body_width: f32,   // 实体宽度（px，随 bar_spacing 自适应）
    pub wick_width: f32,   // 影线宽度（px，通常 1.0~2.0 * dpi）
    pub is_up: u32,        // 1 = 涨 (#089981), 0 = 跌 (#f23645)
}
```

- **单 Draw Call / 零分配原则**：
  - CPU 侧在引擎结构体中常驻预分配 `scratch_instances: Vec<CandleInstance>`（初始容量 e.g. `4096`，随可见柱数增长一次后复用 `clear()`）。
  - GPU 侧预分配 `instance_buffer`（仅当 `visible_count > capacity` 时倍增重建），每帧仅通过 `queue.write_buffer(..., 0, bytemuck::cast_slice(&scratch_instances))` 写入可见切片。
  - **高频 Tick 局部更新**：当仅最后一根 K 线变化（`update_last_candle`）且视口未平移/自动缩放未触发时，可直接 `queue.write_buffer` 覆盖最后 1 个 `CandleInstance` 字节偏移（32 bytes），无需全量重传。
  - **单个 WGSL Shader 2 次极简 Instanced Draw Call（或单个 12 顶点 Instanced Draw Call）**：推荐 **单次 `draw(0..12, 0..visible_count)`**（`vertex_index 0..6` 绘制影线矩形，`6..12` 绘制实体矩形），真正做到 **1 次 Draw Call 渲染 10,000+ 根 K 线**，零逐根循环开销。

### 2.3 交互状态机

```text
           [LeftDown on Chart]                    [LeftUp]
  Idle ----------------------------> Panning -------------------> Idle
   |  ^                                 |
   |  | [Wheel at cursor_x]             | [PointerMove(dx)] -> time_scale.pan_by_px(dx)
   |  +--> time_scale.zoom_at_x(...)    |
   |
   | [LeftDown on PriceAxis]             [LeftUp]
   +------------------------------> PriceScaling ---------------> Idle
   |                                    |
   | [PointerMove in Chart]             | [PointerMove(dy)] -> 手动缩放价格轴 (auto_scale = false)
   +--> 更新 CrosshairState（吸附最近 K 线索引 + 记录 price_at_y）
```

---

## 3. Rust 目录规划（`d:\tradingopen\rust-charts\`）

```text
rust-charts/
├── ARCHITECTURE.md               # 本架构设计文档（Phase 1）
├── Cargo.toml                    # 独立 Cargo 项目配置（Phase 2 初始化）
└── src/
    ├── main.rs                   # 程序入口：初始化日志、生成模拟数据、启动事件循环
    ├── app.rs                    # winit ApplicationHandler、窗口与输入转发（隔离平台层）
    ├── data/
    │   ├── mod.rs
    │   ├── candle.rs             # Candle、LinePoint 连续存储结构
    │   ├── series.rs             # CandleSeries / LineSeries、push_tick 增量合并与模拟生成器
    │   └── theme.rs              # 配色与样式常量（匹配 #131722 / #089981 / #f23645）
    ├── core/
    │   ├── mod.rs
    │   ├── viewport.rs           # 区域划分（主图 / 价格轴 / 时间轴）与 DPI 缩放
    │   ├── time_scale.rs         # index <-> x 映射、可见范围裁剪、锚点缩放、平移
    │   ├── price_scale.rs        # price <-> y 映射、自动极值适配、Nice-Tick 刻度生成
    │   └── chart.rs              # ChartEngine 门面：聚合数据、视口、轴、十字星与脏标记
    ├── input/
    │   ├── mod.rs
    │   └── state.rs              # 鼠标拖拽/缩放/十字星吸附状态机
    ├── render/
    │   ├── mod.rs
    │   ├── gpu.rs                # wgpu Device/Queue/Surface 管理与 Resize 处理
    │   ├── buffers.rs            # 预分配 Instance/Line Buffer 与增量写入封装
    │   ├── candle_pass.rs        # 1-Draw-Call Instanced K 线渲染管线
    │   ├── grid_pass.rs          # 网格线与十字星准线渲染管线
    │   └── text.rs               # glyphon 价格/时间刻度及十字星悬浮标签（复用 Buffer）
    └── shaders/
        ├── candle.wgsl           # 12-顶点 Instanced K 线（影线 + 实体）WGSL
        └── lines.wgsl            # 网格线 / 十字星细线 WGSL
```

---

## 4. 浏览器 DOM / Canvas 2D 特性替代说明

| 原版浏览器机制 | Rust / wgpu 替代方案 |
| :--- | :--- |
| HTML `<canvas>` + `CanvasRenderingContext2D` | `wgpu::Surface` + WGSL Instanced 渲染管线（GPU 并行光栅化） |
| DOM 文字测量与 `fillText` | `glyphon`（基于 `cosmic-text` 的 GPU 字形图集缓存，复用 `glyphon::Buffer` 避免每帧堆分配） |
| `ResizeObserver` / `window.devicePixelRatio` | `winit` `WindowEvent::Resized` & `ScaleFactorChanged` 直接触发 `Surface::configure` 与 `Viewport` 更新 |
| `requestAnimationFrame` + 外部 `iframe` 事件监听 | `winit` `RedrawRequested` + 脏标记按需/持续重绘，输入事件零延迟直达 `ChartEngine` |

---

*Phase 1 架构设计已完成。等待你确认架构后，进入 **Phase 2: 初始化 Cargo 项目、核心数据结构与坐标映射引擎（含单元测试）**。*
