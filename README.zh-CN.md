# OpsGrid Workbench (区域库存运营与智能补货工作台)

[English](./README.md) | [简体中文](./README.zh-CN.md)

**OpsGrid Workbench** 是一个面向跨境多区域鞋服运营的实时库销分析、四站滚动补货与注塑配码工作台，技术栈涵盖 **React 19**、**TypeScript**、**AG Grid**、**ECharts**、**Express 5** 与确定性纯 TypeScript 求解引擎。

项目采用**双端同构演示架构**：完整的 12 页面业务工作台通过 [axiosForBackend.ts](./client/src/platform-kit/utils/getAxiosForBackend.ts) 无缝对接 [server/demo-engine/](./server/demo-engine/router.ts) 的 `99` 个同构 `/api/*` 路由；在本地开发时由 Express 5 提供后端服务，构建为纯静态产物部署至 GitHub Pages 时，同一套业务引擎直接在浏览器内存中运行，支持在线全量交互与真实 `.xlsx` / `.png` 二进制生成。

- **在线演示站点**：<https://honntaka.github.io/opsgrid-workbench/>
- **工程门禁 (`npm run verify`)**：源码脱敏与规范守卫、文档质量守卫、全仓 TypeScript 类型校验、Vitest 契约与 `fast-check` 属性测试、Vite 静态产物构建。

---

## 总体架构

```mermaid
flowchart LR
  subgraph Client["React 19 + TypeScript 前端工作台 (12 个核心视图)"]
    UI["库销看板 / 总览 / 排行 / 货期跟踪 / 四国补货 / 补货下单 / 维护与管理"]
    IDB["IndexedDB v3 缩略图二进制缓存与并发节流管道"]
    THEMES["作用域化主题令牌 (Modern / Arc / Classic x 明暗 + 毛玻璃)"]
    AXIOS["platform-kit/axiosForBackend 同构适配器"]
    UI --> AXIOS
    UI --> IDB
    UI --> THEMES
  end

  subgraph Shared["纯 TypeScript 核心算法层 (shared/)"]
    KPI["库销计算口径与 V9/V10 逐日库存瀑布流"]
    MOLD["确定性注塑配码求解器 (runInjectionMolding)"]
    CURVE["31 套官方尺码曲线归一化与款色分摊"]
  end

  subgraph Backend["Express 5 服务端 / 浏览器静态同构回退层"]
    EXPRESS["Express 5 (/api/* 二进制与 JSON 响应流)"]
    ROUTER["同构路由调度器 (99 个 API 路径)"]
    STORE["DemoEngineStore (域级咨询锁 + Outbox 202 + 409 发布门禁)"]
    WF["6 阶段补货工作流引擎"]
    PNG["纯 TS PNG 鞋图光栅化与 XLSX 工作簿生成器"]
    EXPRESS --> ROUTER
    ROUTER --> STORE
    ROUTER --> WF
    ROUTER --> PNG
  end

  subgraph Postgres["生产级参考迁移脚本 (docs/migrations/)"]
    DDL["0001_postgres_outbox_and_audit_trigger.sql"]
  end

  AXIOS -- "本地全栈开发模式" --> EXPRESS
  AXIOS -- "GitHub Pages / 静态模式" --> ROUTER
  STORE -. "共享类型与计算口径" .- Shared
  WF --> MOLD
  STORE -. "事务与触发器对齐参考" .-> DDL
```

## 核心工程特性

1. **12 个高密度业务视图与 3 槽位路由 LRU 保活**
   - **运营看板与预测分析**：库销看板（`/`）、总览（`/home`）、排行（`/analysis/rankings`）、货期跟踪（`/workbench/delivery-tracking`）、四国补货（`/workbench/four-country-replenishment`）。
   - **6 阶段补货下单与注塑配码工作流**（`/planning/replenishment-workflow`）：覆盖需求截断、决策表 Excel 导出与回传校验、备注指令解析、确定性注塑模位排产求解（单模单轮 `110` 双、成组 `>=4` 码与 `10~12` 模门槛、`20` 整数倍取整）、预算试算与归档。
   - **多维配置治理与审计台账**：目标维护（`/config/targets`）、定位维护（`/config/style-color-position`）、比例维护（`/config/reorder-allocation`）、原始数据（`/data/raw`）、历史快照（`/data/history`）、系统管理/审批/同步调度（`/admin`）。
   - 通过 [route-keep-alive-lru.ts](./client/src/routes/route-keep-alive-lru.ts) 维持最近 3 个路由状态（`MAX_KEEP_ALIVE_ROUTES = 3`），并配合 `useFrozenWhenInactive` 冻结后台失活页面的数据广播，避免 AG Grid 重挂载卡顿。

2. **共享领域模型与基于性质的不变量测试（`shared/`）**
   - [dataset.ts](./server/demo-engine/dataset.ts) 基于真实共享口径合成 `32` 个鞋款（`AST101..AST132`，约 `112` 个 SKU，包含 `22` 个 `asT...` 白名单展示款号），覆盖 `TH`、`PH`、`ID`、`MY`、`VN` 五个东南亚站点。
   - [inventory-invariants.spec.ts](./test/property/inventory-invariants.spec.ts) 使用 `fast-check` 验证逐日销量推演质量守恒、瀑布池分配守恒、在途增加时的返单量单调不增、`20` 双步进取整、新品颜色比例 `null` 与 `0` 严格隔离以及尺码权重 `100%` 尾差吸收。

3. **PG-First Outbox 异步提交、60 秒回显指纹去重与 `409` 快照发布门禁**
   - 参考迁移脚本文档 [0001_postgres_outbox_and_audit_trigger.sql](./docs/migrations/0001_postgres_outbox_and_audit_trigger.sql) 与 [ADR-0001](./docs/adr/0001-outbox-batch-and-snapshot-gate.md) 阐述了 `FOR UPDATE SKIP LOCKED` 任务认领、`BEFORE` 镜像防污触发器（`fn_opsgrid_guard_outbox_mirror`）、`60` 秒重复回显去重（`fn_opsgrid_audit_echo_dedupe`）及 `pg_advisory_xact_lock` 快照阻断校验（`fn_opsgrid_assert_snapshot_gate`）。
   - 前端管理页与演示后端支持按 `write_timeout`、`readback_mismatch`、`echo_conflict` 注入故障，完整演练 `202` 异步受理 -> `409 SNAPSHOT_BLOCKED` 阻断发布 -> `/retry` / `/reconcile` 人工核对平账并放行快照生成。

4. **多套作用域化语义主题与 ECharts 联动**
   - [ADR-0002](./docs/adr/0002-multi-theme-semantic-design-system.md) 说明了 `modern`（孟菲斯）、`arc`、`classic`（莫兰迪）三套主题配合明暗模式及可选毛玻璃层（`html[data-glass-mode="on"]`）的作用域隔离方案，挂载前即同步读取本地偏好消除闪烁，并通过 [use-dashboard-chart-theme.ts](./client/src/hooks/use-dashboard-chart-theme.ts) 自动同步至所有 ECharts 实例。

5. **IndexedDB v3 零锁读缓存与纯 TS PNG 缩略图管线**
   - [ADR-0003](./docs/adr/0003-client-indexeddb-image-cache.md) 记录了 `daily_inventory_image_cache_v3` 的只读查询防锁、容量超 `10,000` 条时的 `1,000` 条 FIFO 批量剪枝、Base64 毒丸过滤（拦截 HTML / SVG 错误响应），以及 [png-shoe-generator.ts](./server/demo-engine/png-shoe-generator.ts) 在浏览器与 Node 环境同构输出标准 RGBA PNG 缩略图的实现。

## 快速开始

```bash
# 1. 安装依赖（推荐 Node.js 20+ 或 22 LTS）
npm install

# 2. 启动本地前后端联调环境（Express :3001 + Vite :5173）
npm run dev

# 3. 执行完整五项校验门禁（含脱敏、文档规范、TS、Vitest 与 Vite 构建）
npm run verify
```

### 常用校验指令

| 指令 | 作用 |
| --- | --- |
| `npm run verify` | 顺序执行全部 5 项工程门禁（[verify.mjs](./scripts/verify.mjs)） |
| `npm run check:standards` | 全仓库扫描脱敏红线、CSS `!important` / 图表硬编码色值与 TS 规范 |
| `npm run check:docs` | 校验文档中英文排版规范、相对路径链接有效性及反 AI 套话规则 |
| `npm run typecheck` | 全仓执行 `tsc --noEmit` 静态类型检查 |
| `npm run test` | 运行 Vitest 单元测试、接口契约测试与 `fast-check` 属性测试 |
| `npm run build` | 生成可离线或托管于子路径的静态构建产物（`dist/`） |

## 目录结构

```text
opsgrid-workbench/
  client/src/
    pages/DailyInventory/     # 12 个核心工作台页面、AG Grid 表格及 IndexedDB 图片管道
    components/               # 业务复合组件 (business-ui) 与基础语义控件 (ui)
    hooks/                    # 多主题与毛玻璃切换、图表调色板同步、路由失活冻结
    platform-kit/             # 同构 Axios 适配器与独立容器适配层
    routes/                   # 路由常量表、带重试的动态加载器与 3 槽位 LRU 保活
  server/
    index.ts                  # Express 5 本地开发服务，流式返回 JSON / PNG / SVG / XLSX
    demo-engine/              # 99 路由同构处理器、状态仓储、6 阶段工作流与二进制生成器
  shared/                     # 纯 TypeScript 领域口径、V9/V10 推演、注塑求解与 DTO 契约
  test/
    property/                 # 基于 fast-check 的算法不变量与质量守恒测试
    unit/                     # 同构路由契约、Outbox 409 门禁与守卫脚本自检测试
  docs/
    adr/                      # 架构决策记录 (ADR-0001 ~ ADR-0003)
    migrations/               # 脱敏 PostgreSQL Outbox、触发器与咨询锁参考 SQL
  scripts/                    # 编码规范、文档质量与 CI 门禁执行脚本
```

## 架构决策记录 (ADR)

- [ADR-0001：PG-First Outbox、60 秒回显抑制与快照发布门禁](./docs/adr/0001-outbox-batch-and-snapshot-gate.md)
- [ADR-0002：作用域化多主题语义设计系统与图表配色联动](./docs/adr/0002-multi-theme-semantic-design-system.md)
- [ADR-0003：客户端 IndexedDB v3 图片缓存与有界缩略图管道](./docs/adr/0003-client-indexeddb-image-cache.md)
