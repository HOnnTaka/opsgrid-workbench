# OpsGrid Workbench

[English](./README.md) | [简体中文](./README.zh-CN.md)

**OpsGrid Workbench** is an open-source regional inventory operations, demand planning, and factory mold-allocation workbench built with **React 19**, **TypeScript**, **AG Grid**, **ECharts**, **Express 5**, and deterministic pure-TypeScript simulation solvers.

It pairs a full-featured **12-view operational client** with an **isomorphic 99-route TypeScript API engine** (`server/demo-engine/`) so the exact same domain math, fault-injectable Outbox publish gate, procedural PNG thumbnail rasterizer, and `.xlsx` workbook builder run both behind Express (`npm run dev`) and completely offline in static browser builds such as GitHub Pages.

- **Live Static Showcase**: <https://honntaka.github.io/opsgrid-workbench/>
- **Verification Suite**: coding-standards & sanitization guard, documentation quality guard, strict TypeScript typecheck, Vitest unit & property tests (`fast-check`), and Vite production build (`npm run verify`).

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Client["React 19 + TypeScript Client (12 Operational Views)"]
    UI["Pages: Operations, Home, Rankings, Delivery, Replenishment, Config, Admin"]
    IDB["IndexedDB v3 Blob Cache + Single-Flight PNG Pipeline"]
    THEMES["Scoped CSS Tokens (Modern / Arc / Classic x Light/Dark + Glass)"]
    AXIOS["platform-kit/axiosForBackend (Isomorphic Adapter)"]
    UI --> AXIOS
    UI --> IDB
    UI --> THEMES
  end

  subgraph Shared["Pure-TS Domain & Solver Core (shared/)"]
    KPI["Inventory Semantics & V9/V10 Rolling Waterfall"]
    MOLD["Deterministic Injection Molding Solver (runInjectionMolding)"]
    CURVE["31-Template Size Curve Normalizer & Ratio Allocator"]
  end

  subgraph Backend["Node Express 5 Server or Browser Static Fallback"]
    EXPRESS["Express 5 (/api/* -> Binary + JSON)"]
    ROUTER["Isomorphic Demo Router (99 API paths)"]
    STORE["DemoEngineStore (Advisory Lock + Outbox 202 + 409 Gate)"]
    WF["6-Stage Replenishment Workflow Engine"]
    PNG["Pure-TS PNG Shoe Rasterizer & XLSX Builder"]
    EXPRESS --> ROUTER
    ROUTER --> STORE
    ROUTER --> WF
    ROUTER --> PNG
  end

  subgraph Postgres["Reference Production Schema (docs/migrations/)"]
    DDL["0001_postgres_outbox_and_audit_trigger.sql"]
  end

  AXIOS -- "Live Dev / Local API" --> EXPRESS
  AXIOS -- "GitHub Pages / Static Mode" --> ROUTER
  STORE -. "Shared Types & Solvers" .- Shared
  WF --> MOLD
  STORE -. "Parity Reference" .-> DDL
```

## Key Engineering Highlights

1. **12 Operational Views with Route LRU Keep-Alive**:
   - **Operations & Analytics**: Operations Grid (`/`), Executive Overview (`/home`), Rankings (`/analysis/rankings`), Delivery Tracking (`/workbench/delivery-tracking`), and Four-Country Replenishment (`/workbench/four-country-replenishment`).
   - **6-Stage Ordering & Injection Molding Workbench**: `/planning/replenishment-workflow` walks through demand cutoff, decision `.xlsx` round-trip, remark instructions, deterministic mold-slot solving (`110` pairs/mold/round, `>=4` sizes, `>=10` molds, multiple-of-20 rounding), budget/leader review, and archival.
   - **Master Config & Governance**: Monthly Targets (`/config/targets`), Style & Color Positioning (`/config/style-color-position`), Color & Size Curve Allocation (`/config/reorder-allocation`), Raw Data (`/data/raw`), Snapshot History (`/data/history`), and Admin/Approvals/Sync (`/admin`).
   - Interactive route switching caches up to `3` active route subtrees (`MAX_KEEP_ALIVE_ROUTES` in [route-keep-alive-lru.ts](./client/src/routes/route-keep-alive-lru.ts)) and freezes background queries (`useFrozenWhenInactive`) to avoid AG Grid teardown flicker.

2. **Real Pure-TypeScript Solvers (`shared/`)**:
   - Synthesized showcase dataset in [dataset.ts](./server/demo-engine/dataset.ts) models `32` footwear styles (`AST101..AST132`, ~`112` SKUs, including `22` `asT...` display-whitelist styles) across `5` Southeast Asian markets (`TH`, `PH`, `ID`, `MY`, `VN`).
   - Verified with `fast-check` property invariants in [inventory-invariants.spec.ts](./test/property/inventory-invariants.spec.ts): mass-balance conservation in `simulateV9Inventory`, largest-remainder waterfall pooling, transit monotonicity of ceiling reorders, size-curve tail absorption, and null-vs-zero ratio payload isolation.

3. **PG-First Outbox, 60s Echo Suppression, and `409` Snapshot Gate**:
   - [ADR-0001](./docs/adr/0001-outbox-batch-and-snapshot-gate.md) and reference SQL [0001_postgres_outbox_and_audit_trigger.sql](./docs/migrations/0001_postgres_outbox_and_audit_trigger.sql) specify `FOR UPDATE SKIP LOCKED` job claiming (`fn_opsgrid_claim_outbox_jobs`), `BEFORE` mirror guard suppression (`fn_opsgrid_guard_outbox_mirror`), `AFTER` `60`-second echo fingerprint dedupe (`fn_opsgrid_audit_echo_dedupe`), and `pg_advisory_xact_lock` snapshot gating (`fn_opsgrid_assert_snapshot_gate`).
   - Live interactive fault injection (`write_timeout`, `readback_mismatch`, `echo_conflict`) in the Admin console demonstrates `202` async Outbox queuing, `409 SNAPSHOT_BLOCKED` snapshot publish blocking, and `/retry` or `/reconcile` recovery ([demo-engine-contract.spec.ts](./test/unit/demo-engine-contract.spec.ts)).

4. **Multi-Theme Semantic Design System & ECharts Sync**:
   - [ADR-0002](./docs/adr/0002-multi-theme-semantic-design-system.md) details scoped CSS variables across `modern` (Memphis), `arc`, and `classic` (Morandi) themes in light/dark polarity plus an opt-in frosted glass layer (`html[data-glass-mode="on"]`), synchronized into ECharts via [use-dashboard-chart-theme.ts](./client/src/hooks/use-dashboard-chart-theme.ts).

5. **Two-Tier IndexedDB Thumbnail Cache & Isomorphic Binary Engine**:
   - [ADR-0003](./docs/adr/0003-client-indexeddb-image-cache.md) covers `daily_inventory_image_cache_v3` (zero-lock `readonly` queries, `10,000`-entry cap with `1,000`-key FIFO batch pruning, poisoned HTML/SVG Base64 rejection) paired with [png-shoe-generator.ts](./server/demo-engine/png-shoe-generator.ts) emitting crisp RGBA PNG thumbnails in both Node and browser static builds.

## Quick Start

```bash
# 1. Install dependencies (Node.js 20+ / 22 LTS recommended)
npm install

# 2. Start full-stack mode (Express 5 API on :3001 + Vite dev server on :5173)
npm run dev

# Or run the full static build + verification gate
npm run verify
```

### Verification Commands

| Command | Purpose |
| --- | --- |
| `npm run verify` | Runs all 5 CI gates sequentially ([verify.mjs](./scripts/verify.mjs)) |
| `npm run check:standards` | Enforces sanitization guard, banned `!important`/raw chart hex, and TypeScript hygiene |
| `npm run check:docs` | Validates documentation formatting, relative links, and zero AI-filler guard |
| `npm run typecheck` | Full-repo `tsc --noEmit` across `client/`, `server/`, `shared/`, and `test/` |
| `npm run test` | Executes Vitest unit, contract, and `fast-check` property suites |
| `npm run build` | Builds standalone static SPA (`dist/index.html` with `base: './'` + `HashRouter` fallback) |

## Repository Structure

```text
opsgrid-workbench/
  client/src/
    pages/DailyInventory/     # 12 workspace views, AG Grid workbooks, IDB v3 image pipeline
    components/               # Reusable business-ui & primitive Radix + Tailwind UI kit
    hooks/                    # Theme switcher, glass mode, ECharts palette sync, route freeze
    platform-kit/             # Isomorphic Axios adapter & standalone runtime shims
    routes/                   # Route table, retry lazy loaders, 3-slot LRU keep-alive
  server/
    index.ts                  # Express 5 server streaming JSON, PNG, SVG, and XLSX responses
    demo-engine/              # 99-route isomorphic router, stateful store, 6-stage workflow, PNG/XLSX
  shared/                     # Pure-TS domain math, V9/V10 simulation, molding solver, DTO contracts
  test/
    property/                 # fast-check property invariants over shared solvers
    unit/                     # Demo engine API contract, Outbox 409 gate, guardrail self-tests
  docs/
    adr/                      # Architecture Decision Records (ADR-0001..0003)
    migrations/               # Sanitized PostgreSQL Outbox, Trigger, and Advisory Lock DDL
  scripts/                    # Coding standards, doc quality, and CI gate runners
```

## Architecture Decision Records

- [ADR-0001: PG-First Maintenance Outbox, 60s Echo Suppression, and Snapshot Publish Gate](./docs/adr/0001-outbox-batch-and-snapshot-gate.md)
- [ADR-0002: Scoped Multi-Theme Semantic Design System and Chart Palette Synchronization](./docs/adr/0002-multi-theme-semantic-design-system.md)
- [ADR-0003: Client-Side IndexedDB Image Cache and Bounded Thumbnail Pipeline](./docs/adr/0003-client-indexeddb-image-cache.md)
