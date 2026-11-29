# TradingOpen 中文文档

TradingOpen 是一个可自托管的量化看盘图表工作台与 Pine Script® v5/v6 脚本开发环境，基于 **纯 Rust WebGPU/WebGL2 图表引擎（`rust-charts`）**、PineTS、Fastify 和 React 构建。

> 返回 [English README](../README.md)

> **说明**：
> - 当前对 Pine Script® 语法与内置函数的支持尚不完全，后续将根据使用反馈逐步完善与优化。
> - 本项目采用 **Vibe Coding** 方式开发，代码中可能存在部分难以理解或实验性的实现。
> - **协作人**：Gemini

![TradingOpen 中文界面预览](./assets/preview-zh.png)

---

## 核心特性

- **纯 Rust WebGPU/WebGL2 图表引擎（`rust-charts`）**：通过 WebAssembly（`apps/web/src/wasm/rust_charts`）在浏览器中实现高帧率渲染，支持 K 线、平均 K 线（Heikin Ashi）、砖形图（Renko）、卡吉图（Kagi）、点数图（Point & Figure）、新价线（Line Break）及基准线等图表类型。
- **多窗格与副图布局**：支持 `1x1`、`1x2`、`2x1`、`2x2` 多图布局、可拖拽调整高度的指标副图、由 Rust 统一计算的副图图例锚点、右侧价格轴去重/防重叠标签，以及原生 Rust 右键菜单。
- **Pine Script® v5/v6 引擎**：通过 [`@tradingopen/pine-engine`](../packages/pine-engine) 与 [`pinets`](../packages/pinets) 在 Web Worker 中编译并执行指标与策略脚本，支持增量 K 线更新、`plot`、`fill`、`hline`、`table`、`label`、`line`、`box`、`polyline`、`plotshape` 及 `import` 库。
- **绘图工具与叠加层**：支持矩形（含自定义填充色与透明度）、趋势线、通道、斐波那契、江恩、谐波形态等绘图工具，并由 Rust 与高帧率 Canvas 协同渲染。
- **Pine 编辑器与工作台**：内置 Monaco Editor（Pine 语法高亮）、内置模板、参数与样式设置弹窗、控制台日志、策略回测统计和对象树管理。
- **行情数据与服务端缓存**：支持 Binance / OKX 历史同步与 WebSocket 实时推流，内置磁盘持久化 K 线缓存（`apps/server/data/klines/`）与后台常驻保鲜服务 `KlineKeeper`，支持模拟行情回退（`USE_MOCK_MARKET=true`）与历史 K 线回放。
- **警报系统**：支持价格警报与 Pine 事件警报评估，以及防 SSRF 的 Webhook 通知。
- **零配置持久化**：支持可选 PostgreSQL 16（Drizzle ORM），本地未启动数据库时自动无缝回退到内存存储。

---

## 目录结构

```text
tradingopen/
├── apps/
│   ├── web/                # React + Vite + Tailwind + Monaco + Rust Wasm 图表前端
│   └── server/             # Fastify REST + WebSocket 后端、行情缓存与警报服务
├── packages/
│   ├── pine-engine/        # Pine 编译器/运行时适配器、内置库与回测器
│   ├── pinets/             # 适配的 PineTS 运行时与转译器
│   └── shared/             # 前后端共享的 TypeScript 类型与接口契约
├── rust-charts/            # 纯 Rust wgpu/Wasm 图表引擎源码
├── doc/                    # 中文文档目录
├── .env.example            # 环境变量配置模板
├── docker-compose.yml      # 本地 PostgreSQL 16 服务编排
└── pnpm-workspace.yaml     # pnpm monorepo 工作区配置
```

---

## 环境要求

- **Node.js** `>= 22`
- **pnpm** `11.x`（已在 `package.json` 的 `packageManager` 中声明，可通过 `corepack enable` 启用）
- **Rust 工具链 + `wasm-bindgen-cli`** *（可选：仅在需要修改 `rust-charts/` 源码并重新编译 `.wasm` 时需要；仓库已预置编译好的 `apps/web/src/wasm/rust_charts/`）*

---

## 快速开始

1. **安装依赖**：
   ```bash
   pnpm install
   ```

2. **配置环境变量** *（本地开发可选）*：
   ```bash
   cp .env.example .env
   ```
   - 如需通过代理访问交易所 REST/WebSocket，请在 `.env` 中配置 `HTTP_PROXY` / `HTTPS_PROXY`。
   - 如需离线使用模拟行情，请在 `.env` 中设置 `USE_MOCK_MARKET=true`。
   - 可通过 `KLINE_PREFETCH_SYMBOLS` 和 `KLINE_PREFETCH_RESOLUTIONS` 自定义服务端后台预热保鲜的交易对与周期。

3. **启动可选 PostgreSQL 数据库** *（可跳过，不可用时自动使用内存存储）*：
   ```bash
   pnpm db:up
   ```

4. **启动开发服务器**（前端 `http://localhost:5173`，后端 API & WS `http://127.0.0.1:3001`）：
   ```bash
   pnpm dev
   ```

---

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 并行启动所有工作区开发服务 |
| `pnpm build` | 构建所有包与前后端应用 |
| `pnpm typecheck` | 全工作区运行 TypeScript 类型检查 |
| `pnpm test` | 运行 `pine-engine`、`server`、`web`、`pinets` 的 Vitest 测试 |
| `pnpm db:up` / `pnpm db:down` | 通过 Docker Compose 启动 / 停止本地 PostgreSQL 16 |

---

## 开源协议说明

- **`packages/pinets`**：基于 [LuxAlgo/PineTS](https://github.com/LuxAlgo/PineTS) 适配，采用 **AGPL-3.0**（[`packages/pinets/LICENSE`](../packages/pinets/LICENSE)）或商业授权（[`packages/pinets/LICENSE-COMMERCIAL.md`](../packages/pinets/LICENSE-COMMERCIAL.md)）双协议。
- 公开发布或作为托管服务部署前，请确保你的仓库根 `LICENSE` 符合 AGPL-3.0 协议要求（或取得对应商业授权）。
