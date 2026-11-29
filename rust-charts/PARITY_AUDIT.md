# TradingView Charting Library v29.4.0 Parity Audit (`rust-charts`)

> **Scope**: Step 1 baseline audit comparing `d:\tradingopen\charting_library-master` (TradingView Charting Library v29.4.0) and the workspace's active widget configuration in `d:\tradingopen\apps\web\src\chart\ChartPane.tsx` against `d:\tradingopen\rust-charts\src\`.
>
> **Note**: No Rust source files were modified during this audit. Reference symbols in `library.6ef314468a2a940f40f4.js` are cited with exact Webpack module IDs / byte offsets so Step 2 implementers can inspect them directly.

---

## 1. Architecture & File Mapping Overview

| Concern | Reference Source (`charting_library-master` + `ChartPane.tsx`) | Target Rust File(s) (`rust-charts/src/`) |
| :--- | :--- | :--- |
| **HiDPI & Pixel Snapping** | `charting_library/bundles/library.6ef314468a2a940f40f4.js` (`CanvasRenderingTarget2D`, `BitmapCoordinatesPaneRenderer`, `optimalBarWidth`/`optimalCandlestickWidth`/line parity helpers `@680348`, `@992943`, `@994600`, `@999276`) | `src/core/viewport.rs`, `src/render/gpu.rs`, `src/render/candle_pass.rs`, `src/render/grid_pass.rs`, `src/shaders/candle.wgsl`, `src/shaders/lines.wgsl` |
| **Candlestick & Series Geometry** | `charting_library/bundles/library.6ef314468a2a940f40f4.js` (`optimalCandlestickWidth` `@999800`, `PaneRendererCandles` `@1238600`, chunk conflation `barsToMerge` `@782114`) | `src/data/candle.rs`, `src/render/candle_pass.rs`, `src/shaders/candle.wgsl` |
| **Grid, Axes & Tick Algorithms** | `charting_library/bundles/library.6ef314468a2a940f40f4.js` (`PriceTickMarkBuilder` / `hh` & `ch` `@1896500`, `TimeScale.marks()` `@1995255`, `TickMarkWeight` `me()` `@397700`, `PriceAxisWidget.optimalWidth()` `@1685866`, `TimeAxisWidget` `@1812833` / `@1815000`) | `src/core/price_scale.rs`, `src/core/time_scale.rs`, `src/core/viewport.rs`, `src/render/grid_pass.rs`, `src/render/text.rs` |
| **Crosshair, Badges & Z-Order** | `charting_library/bundles/library.6ef314468a2a940f40f4.js` (`LINESTYLE_*` `@483350`, `P()` dash table `@998280`, `AxisViewRenderer` `@1057500`, `TimeAxisView` `@1540700`, `PaneWidget._drawSources`/`_drawCrossHair` `@1747600`, `@1766900`, `Bd` crosshair price view `@2031700`) | `src/input/state.rs`, `src/render/mod.rs`, `src/render/grid_pass.rs`, `src/render/text.rs`, `src/render/candle_pass.rs` |
| **Theme Colors & Font Specs** | `apps/web/src/chart/ChartPane.tsx` (L111-128, L222-228), `charting_library/charting_library.d.ts` (L3138-3600), `library.6ef314468a2a940f40f4.js` (palette `@2580000`, `darkTheme`/`lightTheme` `@63650`/`@68000`, `CHART_FONT_FAMILY` `@691554`, `defaultProperties` `@805600`) | `src/data/theme.rs`, `src/render/grid_pass.rs`, `src/render/text.rs`, `src/render/gpu.rs` |
| **Interaction & Feel** | `library.6ef314468a2a940f40f4.js` (`TimeScale.zoom` `@2004300`, `DEFAULT_BAR_SPACING` `@1542931`, `To` wheel normalizer `@1648762`, `PriceAxisWidget` scale/dblclick `@1693796`/`@1702625`, `TimeAxisWidget` scale/dblclick `@1821291`/`@1821990`, `Magnet` `@2027000`, `Vr` easeOutCubic `@1822080`) | `src/input/state.rs`, `src/core/time_scale.rs`, `src/core/price_scale.rs`, `src/app.rs` |

---

## 2. Detailed Module Audit Checklist

### Module A: HiDPI 与像素对齐（Pixel Snapping）

- **Reference**:
  - `charting_library/bundles/library.6ef314468a2a940f40f4.js`:
    - `horizontalPixelRatio` / `verticalPixelRatio` (`@680674`): `Math.max(1, bitmapSize.width / mediaSize.width)`
    - Odd/even stroke alignment (`@995020` `d`, `_`): `const o = e.lineWidth % 2 ? 0.5 : 0` on Canvas 2D stroke centers; `y(e, t)` (`@1000280`): `Math.round(e * t) + (Math.max(1, Math.floor(t)) % 2 ? 0.5 : 0)`
    - `strokeScaledRadius` (`@1000330`): matches pixel parity against `i` (`lineWidth` parity)
    - `PaneRendererCandles` `c()` (`@1238740`): `center = Math.round(e.center * t)`, `r = Math.floor(0.5 * n)`, `left = center - r`, `right = left + n - 1` (exact integer pixel edges in bitmap space)
- **Rust Targets**:
  - `src/core/viewport.rs` (`Viewport::new`, `Viewport::resize`, `DEFAULT_PRICE_AXIS_WIDTH`, `DEFAULT_TIME_AXIS_HEIGHT`)
  - `src/render/candle_pass.rs` (`candle_widths`, `build_candle_instance`)
  - `src/render/grid_pass.rs` (`push_hline`, `push_vline`)
  - `src/shaders/candle.wgsl` (`vs_main`), `src/shaders/lines.wgsl` (`vs_main`)
  - `src/app.rs` (`resumed`, `Resized`, `ScaleFactorChanged`)

**Audit Items**:
- [x] **Uniform `media -> bitmap` coordinate boundary**: Added `src/core/pixel.rs` (`pixel_ratio`, `base_stroke_px`, `positions_line`, `positions_box`, `snap_parity_width`), rounded `Viewport` physical dimensions & axis sizes to exact integers in `Viewport::new`/`resize`, and routed `TimeScale` (`chart.rs`, `input/state.rs`, `candle_pass.rs`, `grid_pass.rs`) through logical media-space width (`Viewport::chart_media_width()`) with `pixel_ratio` bitmap projection so `bar_spacing` renders at consistent logical size across `1.0x`/`1.25x`/`1.5x`/`2.0x` DPRs.
- [x] **Candlestick horizontal parity & integer edges (`src/render/candle_pass.rs` vs `candle.wgsl`)**: Replaced `x.floor() + 0.5` and `scale_factor.round()` with `base_stroke_px(pr)` (`max(1, floor(pr))`), `snap_parity_width`, and `positions_line(x_media, pr, body_w).center_f32()`, guaranteeing exact integer physical pixel edges `[start, end)` for both body and centered wick in `candle.wgsl`.
- [x] **1px crisp grid & separator lines (`src/render/grid_pass.rs`)**: Switched `thick` from `scale_factor.round()` to `base_stroke_px(scale_factor)` (`1px` at `1.0x`/`1.25x`/`1.5x`, `2px` at `2.0x`), routed `push_hline`/`push_vline` through `positions_line_bitmap` + `positions_box_bitmap`, and snapped dashed crosshair endpoints so every emitted vertex sits on exact integer physical pixels.
- [x] **Candlestick vertical `high_y`/`low_y`/`body_top`/`body_bottom` snapping (`src/render/candle_pass.rs`)**: Snapped all vertical edges with `.round()` and enforced TV's doji minimum height `max(1, floor(vpr))` (`base_stroke_px(pr)`) matching `candle.wgsl`.
- [x] **Scissor rect alignment (`src/render/gpu.rs`, `src/render/grid_pass.rs`)**: Updated `scissor_for` to `.round()` and placed axis separator quads flush at `[chart.right(), chart.right() + thick)` and `[chart.bottom(), chart.bottom() + thick)` so scissored candles neither overlap the border nor leave a 1px gap at any DPR.

**Module A Diff Summary (Implemented & Verified)**:
| 检查项 | 原版 JS 逻辑与数值 | 修复前 Rust 实现 | 修复后 Rust 实现 |
| :--- | :--- | :--- | :--- |
| **Media -> Bitmap 坐标分离** | `TimeScale`/`PriceAxis` 用逻辑 `mediaSize`，绘制时乘 `hpr`/`vpr` (`@680674`, `@2028800`) | `Viewport` 轴宽未取整；`TimeScale::bar_spacing` 直接当物理像素用 | `Viewport` 物理边界 `.round()` 取整；`TimeScale` 统一使用 `chart_media_width()` 逻辑坐标，绘制与输入按 `pixel_ratio` 换算 |
| **1px 基准线宽 DPR 取整** | `Math.max(1, Math.floor(pixelRatio))` (`@1238740`, `@2028800`) | `scale_factor.max(1.0).round()`（150% DPR 变 2px） | `core::pixel::base_stroke_px`（`floor(pr).max(1)`：1.0x/1.25x/1.5x 均为 1px，2.0x 为 2px） |
| **直线/十字星像素对齐** | `Math.round(coord * ratio)` + 奇偶线宽 `0.5` 偏移 (`@995020`, `@1000280`) | `(y - thick * 0.5).round()`；虚线起止点未取整 | 统一走 `positions_line_bitmap` / `positions_box_bitmap`，所有直线与虚线段顶点均为精确整数像素 |
| **K 线中心与宽度奇偶对齐** | `center = Math.round(x * hpr)`, `left = center - Math.floor(0.5 * n)` (`@1238740`) | `x.floor() + 0.5`（在 `x.9` 处左偏 1px） | `positions_line(x_media, pr, body_w).center_f32()` + `snap_parity_width`，`candle.wgsl` 展开边界精确落整数像素，Doji 最小高 `base_stroke_px` |
| **Scissor 与容器边界对齐** | 整数 `bitmapSize` 裁剪，分割线占 `borderSize` 整数像素 (`@1688869`, `@1815800`) | `chart_rect` 允许浮点；`scissor_for` 用 `floor`/`ceil` | `chart_rect` 整数像素；`scissor_for` `.round()`；分割线紧贴 `[chart.right(), +thick)` 与 `[chart.bottom(), +thick)` 零重叠零缝隙 |

---

### Module B: K 线与序列几何公式

- **Reference**:
  - `charting_library/bundles/library.6ef314468a2a940f40f4.js`:
    - `optimalCandlestickWidth(barSpacing, hpr)` (`@999800`):
      - If `2.5 <= barSpacing <= 4.0`: `Math.floor(3 * hpr)`
      - Else: `coeff = 1 - 0.2 * Math.atan(Math.max(4, barSpacing) - 4) / (0.5 * Math.PI)`, `Math.max(Math.floor(hpr), Math.min(Math.floor(barSpacing * coeff * hpr), Math.floor(barSpacing * hpr)))`
    - `PaneRendererCandles` `c()` (`@1238740`):
      - `candleWidth = optimalCandlestickWidth((bar.right - bar.left) * scaleCoeff, hpr)`
      - Parity adjustment: `if (candleWidth >= 2 && Math.floor(hpr) % 2 !== candleWidth % 2) candleWidth--`
      - `wickWidth = Math.max(Math.floor(hpr), Math.min(Math.min(Math.floor(hpr), Math.floor(candleWidth * hpr)), candleWidth))`
      - `borderWidth`: `1 * hpr` (reduces when `candleWidth <= 2 * borderWidth`)
      - Adjacent candle anti-overlap clamping in `_drawWicks` / `_drawBorder` / `_drawCandles` (`@1239800`): `left = Math.max(prevRight + 1, left)`
    - Extreme zoom-out data conflation (`@782114`): merges bars `{barsToMerge: 10, >0.03}`, `{30, >0.01}`, `{100, >0.003}`, `{500, >0}` when `barSpacing` drops below `0.03..0.01`.
- **Rust Targets**:
  - `src/render/candle_pass.rs` (`candle_widths`, `build_candle_instance`, `build_instances`)
  - `src/core/time_scale.rs` (`TimeScale::new`: `min_bar_spacing`, `max_bar_spacing`, `bar_spacing`)
  - `src/data/candle.rs` (`CandleInstance`)
  - `src/shaders/candle.wgsl` (`vs_main`)

**Audit Items**:
- [x] **Candlestick body width formula (`src/render/candle_pass.rs` vs TV `optimalCandlestickWidth`)**: Replaced linear `0.8` with TradingView's exact `optimal_candlestick_width(bar_spacing_media, pr)` (`2.5..=4.0` plateau `floor(3 * hpr)`, asymptotic `1 - 0.2 * atan(max(4, bs) - 4) / (PI / 2)` curve, clamped to `[floor(hpr), floor(bs * hpr)]`, plus `>= 2` parity adjustment against `floor(hpr)`).
- [x] **`bar_spacing` units & HiDPI scaling (`src/render/candle_pass.rs`, `src/core/time_scale.rs`)**: `bar_spacing` is in logical (media) pixels and multiplied by `pixel_ratio` inside `optimal_candlestick_width`, producing consistent visual candle widths across `1.0x`, `1.25x`, `1.5x`, and `2.0x` DPRs.
- [x] **Wick width & border rendering (`src/render/candle_pass.rs`, `src/shaders/candle.wgsl`)**: Implemented TV's `candle_widths` formula (`wick_w = max(floor(hpr), min(min(floor(hpr), floor(body_w * hpr)), body_w))`, matching `base_stroke_px(pr)` and `body_w` parity). Documented opaque-candle equivalence with `ChartPane.tsx` (`upColor == borderUpColor`, `downColor == borderDownColor`) preserving single-draw-call `wgpu` instancing (`draw(0..12, 0..visible_count)`).
- [x] **Adjacent candle overlap & extreme zoom-out degeneration (`src/core/time_scale.rs`, `src/render/candle_pass.rs`)**: Lowered `TimeScale::min_bar_spacing` from `1.5` to TV's `0.5` (and enforced dynamic `max = min(max_bar_spacing, pane_width / 2)` for `>= 2` visible bars). Below `bar_spacing < 2.5`, `optimal_candlestick_width` degenerates smoothly to `floor(hpr)` (`body_w == wick_w`); in `build_instances`, adjacent horizontal overlaps clamp `left = max(prev_right, left)` with parity preservation, and sub-pixel column collisions merge OHLC extrema (`high_y`/`low_y`/`body_top`/`body_bottom`) into `out.last_mut()` in-place with zero heap allocation and zero overdraw while keeping 32-byte `update_last_candle` intact.
- [x] **Doji & inverted-body handling (`src/render/candle_pass.rs`, `src/shaders/candle.wgsl`)**: When `|y_open - y_close| <= min_body_h` (`base_stroke_px(pr)`), centered the doji bar via `positions_line_bitmap((raw_top + raw_bottom) * 0.5, min_body_h)` and clamped inside `[high_y, low_y]` whenever `low_y - high_y >= min_body_h` so doji bars never shift downward or protrude past the wick.

**Module B Diff Summary (Implemented & Verified)**:
| 检查项 | 原版 JS 逻辑与数值 | 修复前 Rust 实现 | 修复后 Rust 实现 |
| :--- | :--- | :--- | :--- |
| **K 线宽度公式 (`optimalCandlestickWidth`)** | `2.5..=4.0` 平台 `floor(3*hpr)`；其余 `bs * (1 - 0.2*atan(max(4,bs)-4)/(PI/2))` + `>=2` 奇偶对齐 (`@999980`, `@1238740`) | 线性 `(bs * pr * 0.8).floor()` + `snap_parity_width`（`bs=6, 1x` 仅 `3px`） | `optimal_candlestick_width` 精确复现 `2.5..=4.0` 平台 + `atan` 渐近曲线 + 奇偶对齐（`bs=6, 1x` 为 `5px`，`bs=3.5, 1x` 为 `3px`） |
| **`min_bar_spacing` / `max_bar_spacing`** | `minBarSpacing = 0.5` (`@1989600`), `maxBarSpacing = width / 2` (`@2006260`) | `min = 1.5`, `max = 80.0` | `min_bar_spacing = 0.5`；`zoom_at_x` 动态上限 `min(max_bar_spacing, pane_width / 2)`（注：`DEFAULT_BAR_SPACING = 6.0` 留待 Module F 统一调整） |
| **极端缩小时的退化与防重叠** | `bs < 2.5` 退化至 `floor(hpr)`；`< 1px` 邻柱 `left = max(prev_right+1, left)` (`@1241300`) | 无邻柱防重叠；最小间距卡在 `1.5` | `bs < 2.5` 平滑退化至 `base_stroke_px`；部分重叠裁剪 `left >= prev_end` 并保持奇偶；亚像素同列零分配合并高低点至 `out.last_mut()`，保留 32B `update_last_candle` |
| **Doji / 亚像素实体居中** | `rawBodyHeight <= borderWidth` 时居中绘制高 `borderWidth` 横杠并贴合影线 (`@1241250`, `@1242350`) | `body_top.round()` 向下延伸 `min_body_h`（下偏半个线宽） | `positions_line_bitmap` 居中对齐并在 `low_y - high_y >= min_body_h` 时钳制于 `[high_y, low_y]` 内，不突越影线 |

---

### Module C: 网格、坐标轴与刻度算法

- **Reference**:
  - `charting_library/bundles/library.6ef314468a2a940f40f4.js`:
    - **Price Nice-Number Step (`ch` & `hh` `@1896500..1898300`)**:
      - `tickMarkHeight = Math.ceil(2.5 * fontSize)` (for `fontSize = 12`: `30` logical px!)
      - Tests divider sequences `[2, 2.5, 2]`, `[2, 2, 2.5]`, `[2.5, 2, 2]` (both fractional and integral modes) to pick the smallest step `>= (high - low) * tickMarkHeight / height`, then filters marks closer than `tickMarkHeight` (`30` logical px).
    - **Time Tick Weights & Multi-Weight Bold (`me()` `@397700`, `TimeScale.marks()` `@1995255`, `TimeAxisWidget.drawTickMarks()` `@1815800`)**:
      - Weights: `70` = Year boundary, `60` = Month boundary, `50` = Day boundary, `33` = 12h, `32` = 6h, `31` = 3h, `30` = 1h, `22` = 30m, `21` = 5m, `20` = 1m, `19` = 1s, `18` = 1ms.
      - Spacing threshold in `TimeScale.marks()`: `tickMarkMaxWidth = 5 * (fontSize + 4)` (`80` logical px for `fontSize = 12`).
      - Highest visible span `s` (clamped from `31..39` down to `30`) is drawn in **bold** (`baseBoldFont()`), lower spans in regular `baseFont()`.
      - Format per span (`formatLabelImpl` `@2010460`): Year (`YYYY`), Month (`Jan`..`Dec` / `MM`), DayOfMonth (`DD`), Time (`HH:MM`), TimeWithSeconds (`HH:MM:SS`).
    - **Adaptive Price Axis Width (`PriceAxisWidget.optimalWidth()` `@1685866`, `Pc` options `@1880535`)**:
      - Measures max width across active `priceAxisViews` (including `secondLine`/`thirdLine`), adds `borderSize (1) + additionalPaddingInner (4) + paddingInner (4) + paddingOuter (4) + 4` (for `fontSize=12`), rounds up to even integer (`o += o % 2`).
- **Rust Targets**:
  - `src/core/price_scale.rs` (`PriceScale::compute_ticks`)
  - `src/core/viewport.rs` (`Viewport::DEFAULT_PRICE_AXIS_WIDTH`, `DEFAULT_TIME_AXIS_HEIGHT`)
  - `src/render/grid_pass.rs` (`AxisTicks::compute`, `TIME_STEP_TABLE`, `GridPass::prepare`)
  - `src/render/text.rs` (`AxisTextRenderer::prepare`, `decimals_for_step`, `format_time_label`)

**Audit Items**:
- [x] **Price tick density & minimum vertical spacing (`src/core/price_scale.rs`, `src/render/grid_pass.rs`)**: Added `nice_price_step` covering TV's full `{1, 2, 2.5, 4, 5, 10} * 10^k` divider families and `PriceScale::compute_ticks_with_spacing` enforcing TV's `30` logical px (`ceil(2.5 * fontSize)`) minimum vertical distance between consecutive ticks.
- [x] **Price decimal formatting & trailing precision (`src/render/text.rs`)**: Added `crosshair_price_decimals` so crosshair and last-price badges retain full display precision (min 2 decimals for `>= 1.0`, scale-adaptive up to 8 decimals for micro-caps) even when coarse grid ticks step by `500`.
- [x] **Time tick algorithm: replace fixed `TIME_STEP_TABLE` modulo (`src/render/grid_pass.rs`)**: Implemented TradingView's `TickMarkWeight` hierarchy (`70` Year > `60` Month > `50` Day > `33` 12h > `32` 6h > `31` 3h > `30` 1h > `22` 30m > `21` 5m > `20` 1m > `19` 1s > `18` ms) with zero-alloc `Gh.build` greedy descending-weight merge enforcing `>= 80` logical px (`5 * (fontSize + 4)`) spacing.
- [x] **Time label multi-weight bolding & format (`src/render/grid_pass.rs`, `src/render/text.rs`)**: Implemented TV's bold rule (`max_span` clamped `31..39 -> 30`, bolding `weight >= max_span` via `glyphon::Weight::BOLD` cached per `LabelSlot`) and `format_time_label_for_weight` (`YYYY`, `Jan`..`Dec`, `1`..`31`, `HH:MM`, `HH:MM:SS`).
- [x] **Time label collision avoidance (`src/render/text.rs`)**: Added zero-alloc descending-weight bounding-box culling (`placed_time_bounds`, `time_order`, `4px` min gap + crosshair time badge avoidance) so adjacent time labels never overlap.
- [x] **Adaptive price axis width & padding (`src/core/viewport.rs`, `src/render/text.rs`, `src/render/mod.rs`)**: Implemented TV's `Viewport::optimal_price_axis_width_media` (`ceil(max(text_w, 34) + 17)` rounded up to even, min `52px`), `PRICE_AXIS_TEXT_LEFT_LOGICAL = 9.0` (`border(1) + inner(4+4)`), `TIME_LABEL_CENTER_Y_LOGICAL = 15.0`, and hover-jitter-free worst-case price width measurement wired into `ChartRenderer::render`.

**Module C Diff Summary (Implemented & Verified)**:
| 检查项 | 原版 JS 逻辑与数值 | 修复前 Rust 实现 | 修复后 Rust 实现 |
| :--- | :--- | :--- | :--- |
| **价格 Nice Numbers 步长与间距** | `tickMarkHeight = 30` 逻辑 px；`{1,2,2.5,4,5,10}*10^k` 并过滤间距 `< 30px` (`@1895700`) | `[1,2,2.5,5,10]`；`48px` 步距无最小像素过滤 | `nice_price_step` 补齐 `4*10^k`；`compute_ticks_with_spacing(30.0)` 精确过滤最小间距 |
| **价格小数精度** | 网格按步长格式化；角标保留完整精度 (`@2031700`) | 十字星价签复用粗网格 `decimals_for_step` | `crosshair_price_decimals` 为十字星与最新价角标保留完整精度（BTC 保留 `.xx`，微价自适应至 8 位） |
| **时间轴分级权重与加粗** | `70(年)>60(月)>50(日)>33..20>19(秒)`；最高层级加粗 (`@397700`, `@1815800`) | `TIME_STEP_TABLE` 取模；全常规字重 | `tick_mark_weight` + `Gh.build` 零分配降权贪心合并；`Weight::BOLD` 加粗主边界 + `YYYY`/`Jan`/`DD`/`HH:MM`/`HH:MM:SS` |
| **时间标签防重叠** | `80px` 最小间隔 + 权重优先避让 (`@1986312`) | 相邻普通时间标签无碰撞检测 | `AxisTicks` 保证 `>= 80px` 间距 + `AxisTextRenderer` 降权测量边界二次避让 |
| **自适应价格轴宽度与内边距** | `optimalWidth = ceil(max(w,34)+17)` 取偶（最小 `52px`），左内边距 `9px` (`@1685866`) | 固定 `72px` 宽、`8px` 左边距 | `Viewport::optimal_price_axis_width_media` 动态扩缩、`9px` 左边距、全精度采样防悬浮抖动 |

---

### Module D: 十字星、标签与渲染层级（Z-Order）

- **Reference**:
  - `charting_library/bundles/library.6ef314468a2a940f40f4.js`:
    - **Crosshair default line style (`@805730`)**: `crossHairProperties: { style: LINESTYLE_DASHED (2), transparency: 0, width: 1 }`
    - **Dash pattern table `P(lineWidth, style)` (`@998280`)**:
      - `1` (`DOTTED`): `[w, 2*w]`
      - `2` (`DASHED`): `[5*w, 6*w]` (5px dash, 6px gap at `1px` width!)
      - `3` (`LARGE_DASHED`): `[6*w, 6*w]`
      - `4` (`SPARSE_DOTTED`): `[w, 4*w]`
      - `5` (`SMALL_DASHED`): `[2*w, w]`
    - **Axis badge geometry (`AxisViewRenderer.draw` `@1058050`, `TimeAxisView` `@1540700`, `Bd` `@2031700`)**:
      - Price badge height: `21` logical px (parity-snapped to `vpr`), `2 * pr` rounded corners `[2*pr, 0, 0, 2*pr]`.
      - Time badge: `paddingHorizontal = 9` logical px each side, dynamic width = `measured_text_width + 18 * pr`, bottom corners rounded `[0, 0, 2*pr, 2*pr]`.
    - **Z-Order (`PaneWidget._paintImpl` `@1747659`, `_drawSources` `@1766900`, `PriceAxisWidget` `@1688869`, `TimeAxisWidget` `@1815000`)**:
      `Background -> Grid & Axis Separators -> Candles (scissored) -> Last-Price Dotted Line (scissored) -> Crosshair Dashed Lines (scissored) -> Axis Highlight Badges (Last-Price then Crosshair) -> Axis & Badge Text`.
- **Rust Targets**:
  - `src/render/mod.rs` (`ChartRenderer::render`)
  - `src/render/grid_pass.rs` (`GridPass`, `build_grid_and_overlay_vertices`, `last_price_badge_rect`, `crosshair_price_badge_rect`, `crosshair_time_badge_rect`, `push_rounded_rect`)
  - `src/render/text.rs` (`AxisTextRenderer::prepare`, `measure_crosshair_time_width`)

**Audit Items**:
- [x] **CRITICAL Z-Order Bug (`src/render/mod.rs`, `src/render/grid_pass.rs`)**: Partitioned `GridPass` into three contiguous sub-ranges inside the single reused vertex buffer (`draw_background`, `draw_chart_overlay`, `draw_axis_badges`) so render order strictly matches TradingView: `Background -> Grid & Separators -> Candles (scissored) -> Last-Price Dotted Line + Crosshair Dashed Lines (scissored, ABOVE candles!) -> Axis Badges (Last-Price then Crosshair) -> Text (glyphon)`.
- [x] **Crosshair dash pattern (`src/render/grid_pass.rs`, `src/data/theme.rs`)**: Switched crosshair lines to `engine.theme.crosshair_dash` (`[5.0, 6.0]` logical px scaled by `pr`) with full `engine.theme.crosshair_line` (`#9C9C9C`, alpha `1.0`).
- [x] **Crosshair axis badge sizing, dynamic width & corner radius (`src/render/grid_pass.rs`, `src/render/text.rs`)**: Updated price badge height to TV's `21.0 * pr` (parity-snapped), computed dynamic time badge width `measured_text_width + 2 * 9.0 * pr` via zero-alloc `AxisTextRenderer::measure_crosshair_time_width`, and added integer-aligned `2.0 * pr` corner rounding (`push_rounded_rect`).
- [x] **Text baseline / vertical centering (`src/render/text.rs`)**: Centered regular, last-price, and crosshair text cleanly inside `21 * pr` badges and aligned time labels to `TIME_LABEL_CENTER_Y_LOGICAL = 15.0`.
- [x] **Last-Price horizontal line & price-axis badge (`src/render/grid_pass.rs`, `src/render/text.rs`)**: Added TradingView's dotted (`[1.0, 2.0]`) horizontal last-price line at `last_candle.close` + colored (`#089981`/`#F23645`) right-axis rounded badge and white price label (drawn below crosshair badge and suppressed when occluded by crosshair).

**Module D Diff Summary (Implemented & Verified)**:
| 检查项 | 原版 JS 逻辑与数值 | 修复前 Rust 实现 | 修复后 Rust 实现 |
| :--- | :--- | :--- | :--- |
| **渲染 Z-Order** | Grid -> Candles -> PriceLine -> Crosshair -> Badges -> Text (`@1747659`) | `grid`（含十字星）画在 `candles` 之前，K 线遮挡十字星 | `GridPass` 同缓冲三段绘制：`draw_background` -> `candles` -> `draw_chart_overlay`（最新价+十字星）-> `draw_axis_badges` -> `text` |
| **十字星 & 最新价虚线样式** | Crosshair `[5w, 6w]` 全不透明；LastPrice `[w, 2w]` 涨跌色 (`@998280`, `@1067300`) | 十字星 `[4, 4]` 且乘 `0.75` alpha；无最新价线 | 读取 `theme.crosshair_dash` `[5, 6]`、`theme.crosshair_line`（alpha 1.0）与 `theme.last_price_dash` `[1, 2]` + 涨跌色最新价线 |
| **角标尺寸、圆角与动态宽度** | Price badge `21px` 高、`2px` 圆角；Time badge `text_w + 18px` 宽 (`@1057500`, `@1540700`) | 固定 `20px` 高、`92px` 宽、直角矩形 | `21px` 奇偶对齐高度、`push_rounded_rect` `2px` 圆角、动态测量 `text_w + 18 * pr` 宽，新增最新价右轴角标 |

---

### Module E: 默认配色主题与字体规范

- **Reference**:
  - **Workspace active overrides (`d:\tradingopen\apps\web\src\chart\ChartPane.tsx` L111-128, L222-228)** & **TradingView v29.4.0 defaults (`library.6ef314468a2a940f40f4.js` `@68000`, `@691554`, `@806347`, `@2583000`)**.
- **Rust Targets**:
  - `src/data/theme.rs` (`ChartTheme::dark`)
  - `src/render/grid_pass.rs`
  - `src/render/text.rs`
  - `src/render/gpu.rs`

**Audit Items**:
- [x] **Grid color mismatch (`src/data/theme.rs` vs `ChartPane.tsx`)**: Updated `ChartTheme::dark().grid` to `#1E222D` (matching `ChartPane.tsx` `vertGridProperties`/`horzGridProperties`) while keeping `border` at `#2A2E39`.
- [x] **Crosshair line color & opacity (`src/data/theme.rs`, `src/render/grid_pass.rs`)**: Set `crosshair` / `crosshair_line` to TV's `#9C9C9C` (`alpha = 1.0`, `colorColdGray400`) and removed the `0.75` alpha dim in `grid_pass.rs`.
- [x] **Crosshair badge background & text color (`src/data/theme.rs`, `src/render/grid_pass.rs`, `src/render/text.rs`)**: Moved badge colors into `ChartTheme` (`crosshair_badge_bg = #3D3D3D`, `crosshair_badge_text = #FFFFFF`, `last_price_badge_text = #FFFFFF`, `last_price_up = #089981`, `last_price_down = #F23645`) and removed hardcoded colors in `grid_pass.rs` / `text.rs`.
- [x] **Font family parity (`src/data/theme.rs`, `src/render/text.rs`)**: Stored TV's font stack (`font_family`, `font_size = 12.0`) on `ChartTheme`; `AxisTextRenderer` resolves TV's preferred installed family (`Trebuchet MS` -> `Roboto` -> `Ubuntu` -> `Segoe UI` -> `SansSerif`) once at initialization and dynamically honors `engine.theme.font_size`.
- [x] **sRGB vs UNORM color accuracy (`src/render/gpu.rs`, `src/render/text.rs`)**: `GpuContext` prefers UNORM 1:1 sRGB mapping with `color_for_target` linearization fallback on sRGB targets, paired with `glyphon::ColorMode::Web` / `ColorMode::Accurate`.

**Module E Diff Summary (Implemented & Verified)**:
| 检查项 | 原版 JS / `ChartPane.tsx` 规范 | 修复前 Rust 实现 | 修复后 Rust 实现 |
| :--- | :--- | :--- | :--- |
| **网格线颜色** | `#1E222D`（`border` 保持 `#2A2E39`） | `grid = #2A2E39`（偏亮） | `ChartTheme::dark().grid = #1E222D`，`border = #2A2E39` |
| **十字星 & 角标配色** | 线 `#9C9C9C` (1.0)；角标底 `#3D3D3D`、字 `#FFFFFF`；最新价 `#089981`/`#F23645` | 线 `#787B86` (0.75)；角标硬编码 `#434651` | 全部配置化至 `ChartTheme` 并接入 `grid_pass.rs` 与 `text.rs` |
| **字体族与字号** | `Trebuchet MS` / `Roboto` / `Ubuntu` / `sans-serif`, `12px` | 硬编码 `Family::SansSerif`, `12.0` | `AxisTextRenderer` 启动时匹配系统 TV 优先字体栈，并读取 `theme.font_size` |

---

### Module F: 交互微调与动画手感

- **Reference**:
  - `charting_library/bundles/library.6ef314468a2a940f40f4.js` (`TimeScale.zoom` `@2004300`, `startScale`/`scaleTo` `@2008385`, `PriceScale.startScale`/`scaleTo` `@1920804`, `TimeAxisWidget` `@1821291`/`@1821990`, `Magnet` `@2027000`).
- **Rust Targets**:
  - `src/input/state.rs`, `src/core/time_scale.rs`, `src/core/chart.rs`, `src/app.rs`

**Audit Items**:
- [x] **Time-axis independent drag scaling & double-click reset (`src/input/state.rs`, `src/core/time_scale.rs`)**: Added `InteractionMode::TimeScaling` using TV's right-anchored `TimeScale::scale_to_x` (`start_bar_spacing * (w - x) / (w - start_x)`) + double-click reset on `time_axis_rect()` restoring `DEFAULT_BAR_SPACING = 6.0` and `DEFAULT_RIGHT_OFFSET = 10.0`.
- [x] **Price-axis wheel zoom & anchored drag scaling (`src/input/state.rs`)**: Replaced per-frame multiplicative drag with TV's drift-free snapshot-anchored `(start_from_bottom + 0.2*(h-1)) / (cur_from_bottom + 0.2*(h-1))` scaling, added wheel scaling over `price_axis_rect()`, and preserved double-click auto-scale reset.
- [x] **Wheel sensitivity & horizontal trackpad pan (`src/input/state.rs`, `src/app.rs`)**: Implemented TV's `1.0 + 0.1 * clamp(dy, -1, 1)` wheel zoom factor, normalized `LineDelta` (`* 0.32`) and `PixelDelta` (`/ 100.0` logical px), and added horizontal wheel/trackpad pan via `on_mouse_wheel_xy`.
- [x] **Default `bar_spacing` / `right_offset` & `reset_view` (`src/core/time_scale.rs`, `src/input/state.rs`)**: Set `TimeScale::DEFAULT_BAR_SPACING = 6.0` and `DEFAULT_RIGHT_OFFSET = 10.0`, and updated `reset_view` (`KeyR`) to call `time_scale.reset()`.
- [x] **Crosshair Magnet Mode (`src/core/chart.rs`, `src/input/state.rs`, `src/app.rs`)**: Added `CrosshairMode::{Normal, Magnet}`, `ChartEngine::toggle_crosshair_mode()`, OHLC `{open, high, low, close}` nearest-Y snapping in `InteractionController`, and `KeyM` toggle + `refresh_crosshair` in `src/app.rs`.
- [x] **Kinetic inertia / smooth feel note**: Deferred optional kinetic fling animation cleanly as non-blocking polish; all core deterministic TV interaction controls (wheel curve, horizontal pan, time/price axis drag & dblclick resets, `KeyM` Magnet Mode, `KeyR` full reset) are complete and zero-allocation.

**Module F Diff Summary (Implemented & Verified)**:
| 检查项 | 原版 JS 逻辑与数值 | 修复前 Rust 实现 | 修复后 Rust 实现 |
| :--- | :--- | :--- | :--- |
| **滚轮缩放曲线 & 水平滚动** | `bs * (1 + 0.1 * clamp(step, -1, 1))`；支持 `deltaX` 平移 (`@2004302`) | `1.1^delta_y`；忽略 `deltaX` 与价格轴滚轮 | `on_mouse_wheel_xy` 复现 TV 缩放曲线、`LineDelta*0.32`/`PixelDelta/100` 归一化、横向平移与价格轴滚轮缩放 |
| **时间轴拖拽缩放 & 双击重置** | 右边缘锚定 `bs0*(w-x)/(w-x0)`；双击恢复 `bs=6, offset=10` (`@2008385`) | 未处理 `time_axis_rect()`；`KeyR` 未重置 `bar_spacing` | 新增 `InteractionMode::TimeScaling` + 双击时间轴重置 + `TimeScale::reset()` (`bs=6.0, offset=10.0`) |
| **价格轴锚定缩放** | 快照式 `(start+0.2*(h-1))/(cur+0.2*(h-1))` 无漂移 (`@1920804`) | 逐帧累乘 `1 + dy*0.005` 会漂移 | 快照式锚定缩放 + 双击 `auto_scale = true` 重置 |
| **十字星磁吸模式 (Magnet)** | 吸附当前 K 线最近 `{O,H,L,C}` 价位及 Y (`@2027000`) | 仅水平吸附 `snapped_x` | `CrosshairMode::{Normal, Magnet}` + `KeyM` 切换 + OHLC 价位与 Y 坐标磁吸 |

---

## 3. Prioritized Gap Summary for Step 2

1. **P0 — Crosshair Z-Order Inversion (`src/render/mod.rs`, `src/render/grid_pass.rs`)**: Crosshair lines currently render in `GridPass` *before* `CandlePass`, causing candles to paint over the crosshair. Splitting grid/borders from crosshair lines & badges (drawing crosshair + badges *after* candles) is the highest-impact visual fix.
2. **P0 — HiDPI `bar_spacing` & Candlestick Width Formula (`src/render/candle_pass.rs`, `src/core/time_scale.rs`)**: `bar_spacing` is unscaled by `scale_factor` in `candle_widths` / `index_to_x`, and uses linear `0.8` instead of TradingView's `optimalCandlestickWidth` (`atan` curve + `2.5..4.0` plateau + parity adjustment).
3. **P0 — Grid Color & Theme Alignment (`src/data/theme.rs`, `src/render/grid_pass.rs`)**: `ChartTheme::dark().grid` is `#2A2E39` instead of `ChartPane.tsx`'s `#1E222D` (making grid lines overly prominent); crosshair dash is `4/4` instead of `[5, 6]`; time badge width is hardcoded `92px` instead of text-measured width + `9px` horizontal padding; badges lack `2px` corner rounding.
4. **P1 — Time Axis Hierarchical Ticks, Bold Boundaries & Overlap Prevention (`src/render/grid_pass.rs`, `src/render/text.rs`)**: Replace fixed `TIME_STEP_TABLE` modulo with hierarchical boundary weights (`Year > Month > Day > HH:MM`), bold major boundaries, and horizontal label collision culling; add dynamic `optimalWidth` for the price axis and instrument-aware decimal precision on the crosshair price badge.
5. **P1 — Interaction Parity (`src/input/state.rs`, `src/app.rs`)**: Add `TimeScaling` drag + double-click reset on `time_axis_rect`, fix `reset_view` to restore default `bar_spacing`, convert `PriceScaling` to anchored/exponential scaling (preventing drift), support horizontal trackpad wheel panning, and add optional `MagnetMode` (`Weak` 50px / `Strong` OHLC snap).
