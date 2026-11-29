# TradingOpen

[简体中文文档](./doc/README.zh-CN.md)

A self-hosted trading chart workbench and Pine Script® v5/v6 development environment powered by a **pure-Rust WebGPU/WebGL2 chart engine (`rust-charts`)**, PineTS, Fastify, and React.

> **Note**:
> - Pine Script® support is currently partial/incomplete and will be gradually improved based on feedback.
> - This project is built with **Vibe Coding** — some parts of the codebase may be experimental or difficult to follow.
> - **Collaborator**: Gemini

![TradingOpen English UI](./doc/assets/preview-en.jpg)

## Features

- **Rust WebGPU/WebGL2 Chart Engine (`rust-charts`)**: High-FPS candlestick, Heikin Ashi, Renko, Kagi, Point & Figure, Line Break, and baseline rendering compiled to WebAssembly (`apps/web/src/wasm/rust_charts`).
- **Multi-Pane Charting**: `1x1`, `1x2`, `2x1`, and `2x2` chart layouts with resizable indicator sub-panes, right-axis price badges, and native Rust context menus.
- **Pine Script® v5/v6 Engine**: Compiles and executes indicators and strategies in a Web Worker via [`@tradingopen/pine-engine`](./packages/pine-engine) and [`pinets`](./packages/pinets), supporting incremental bar updates, plots, fills, tables, labels, lines, boxes, polylines, and `import` libraries.
- **Drawing Tools & Overlays**: Interactive drawing tools (rectangles with custom fill/opacity, trendlines, channels, Fibonacci, Gann, patterns) and high-FPS Canvas overlays.
- **Pine Editor & Workbench**: Monaco Editor with Pine syntax highlighting, built-in templates, input/style settings modal, console logs, strategy tester metrics, and object tree.
- **Market Data & Server Caching**: Binance/OKX market data sync + WebSocket live streaming, disk-persisted server K-line cache with background `KlineKeeper`, mock market fallback (`USE_MOCK_MARKET=true`), and historical bar replay.
- **Alerts**: Alert evaluation engine with SSRF-safe webhooks.
- **Zero-Setup Persistence**: Optional PostgreSQL 16 (via Drizzle ORM) with automatic fallback to an in-memory store for local development and tests.

## Workspace Structure

```text
tradingopen/
├── apps/
│   ├── web/                # React + Vite + Tailwind + Monaco + Rust Wasm Chart UI
│   └── server/             # Fastify REST + WebSocket backend & market/alert services
├── packages/
│   ├── pine-engine/        # Pine compiler/runtime adapter, builtin libraries, backtester
│   ├── pinets/             # Adapted LuxAlgo PineTS runtime & transpiler
│   └── shared/             # Shared TypeScript domain & API contracts
├── rust-charts/            # Pure-Rust wgpu/Wasm charting engine
├── .env.example            # Environment variable template
├── docker-compose.yml      # Local PostgreSQL 16 service
└── pnpm-workspace.yaml     # pnpm monorepo workspace configuration
```

## Prerequisites

- **Node.js** `>= 22`
- **pnpm** `11.x` (declared via `packageManager` in `package.json`, enable with `corepack enable`)
- **Rust toolchain + `wasm-bindgen-cli`** *(optional — only needed if modifying `rust-charts/`; prebuilt `.wasm` bindings are included in `apps/web/src/wasm/rust_charts/`)*

## Quick Start

1. **Install dependencies**:
   ```bash
   pnpm install
   ```

2. **Configure environment** *(optional for local dev)*:
   ```bash
   cp .env.example .env
   ```

3. **Start optional PostgreSQL database** *(skippable — server falls back to in-memory storage if Postgres is unavailable)*:
   ```bash
   pnpm db:up
   ```

4. **Run dev servers** (Frontend on `http://localhost:5173`, API & WS on `http://127.0.0.1:3001`):
   ```bash
   pnpm dev
   ```

## Common Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Run all workspace dev watchers in parallel |
| `pnpm build` | Build all packages and apps |
| `pnpm typecheck` | Run TypeScript checks across workspaces |
| `pnpm test` | Run Vitest suites across `pine-engine`, `server`, `web`, and `pinets` |
| `pnpm db:up` / `pnpm db:down` | Start / stop local PostgreSQL 16 container via Docker Compose |

## Third-Party Attribution & Licensing

- **`packages/pinets`**: Incorporates and adapts [LuxAlgo/PineTS](https://github.com/LuxAlgo/PineTS), dual-licensed under **AGPL-3.0** ([`packages/pinets/LICENSE`](./packages/pinets/LICENSE)) or a commercial license ([`packages/pinets/LICENSE-COMMERCIAL.md`](./packages/pinets/LICENSE-COMMERCIAL.md)).
- Before publishing publicly or deploying as a hosted service, ensure your root repository `LICENSE` complies with AGPL-3.0 requirements (or obtain appropriate commercial licenses).
