# ADR-0002: Scoped Multi-Theme Semantic Design System and Chart Palette Synchronization

- Status: Accepted
- Date: 2026-12-14
- Owners: Frontend Architecture & Design Systems
- Related: [index.css](../../client/src/index.css), [theme.css](../../client/src/theme.css), [theme-modern.css](../../client/src/theme-modern.css), [theme-arc.css](../../client/src/theme-arc.css), [theme-glass.css](../../client/src/theme-glass.css), [use-theme-style.ts](../../client/src/hooks/use-theme-style.ts), [use-dashboard-chart-theme.ts](../../client/src/hooks/use-dashboard-chart-theme.ts), [check-coding-standards.mjs](../../scripts/check-coding-standards.mjs)

## Context

OpsGrid renders high-density AG Grid tables, ECharts dual-track inventory visualizations, approval modals, and operational workbenches across 12 workspace views. Early styling suffered from three failure modes:

1. Global `:root` CSS variable overrides leaked across theme switches because later stylesheets clobbered earlier tokens.
2. ECharts canvas and tooltip components could not read Tailwind utility classes directly, causing series colors, axis labels, and tooltips to diverge from CSS light/dark surfaces.
3. Unscoped `!important` overrides and literal hex values inside business TSX components repeatedly broke hover/focus states and dark-mode contrast.

## Decision

Adopt a strictly scoped, semantic token architecture with runtime synchronization across CSS surfaces, glassmorphism overlays, and ECharts option objects:

1. **Scoped Stylesheet Layering (`3` Theme Styles x `light/dark` + Opt-In Glass Layer)**
   - [theme.css](../../client/src/theme.css): Classic Morandi palette (default `:root` baseline).
   - [theme-arc.css](../../client/src/theme-arc.css): Arc terminal palette scoped to `:root[data-theme-style="arc"]`, `body.theme-arc`, `.hud-app.theme-arc`.
   - [theme-modern.css](../../client/src/theme-modern.css): Modern SaaS Memphis palette scoped to `:root[data-theme-style="modern"]` (default active style on load) with `.hud-app.theme-modern` and `body.theme-modern`.
   - [theme-glass.css](../../client/src/theme-glass.css): Translucent frosted-glass surface layer scoped exclusively under `html[data-glass-mode="on"]`, mixing semantic borders via `color-mix(in oklab, ...)` rather than solid opaque overlays or gradient cards.

2. **Pre-Mount Synchronous Theme Application**
   - [use-theme-style.ts](../../client/src/hooks/use-theme-style.ts) reads `inventory-dashboard-theme-style` and `inventory-dashboard-glass-mode` from `localStorage` at module evaluation time and calls `applyThemeClasses` / `applyGlassModeAttribute` before React mounts, eliminating first-paint theme flash.
   - Multi-tab changes synchronize cleanly via `window` custom events and `storage` listeners.

3. **Centralized ECharts Theme Synchronization**
   - [use-dashboard-chart-theme.ts](../../client/src/hooks/use-dashboard-chart-theme.ts) acts as the single palette authority via `useDashboardPalette`, `applyChartThemeDefaults`, and `useDashboardChartTheme`.
   - Every ECharts instance inherits theme-aware `colors` (`available`, `transit`, `production`, `sales`, `risk`, plus `rhythmTrack`), tooltip surface/border colors, and `--font-sans` typography so canvas rendering never falls back to serif fonts or stale colors.

4. **Static Guardrail Enforcement**
   - [check-coding-standards.mjs](../../scripts/check-coding-standards.mjs) blocks new `!important` declarations, hardcoded `2px` border radii, and raw hex colors inside chart consumer TSX files outside `client/src/hooks/use-dashboard-chart-theme.ts`.

## Consequences

- Switching between `modern`, `arc`, `classic`, `light`/`dark`, and `glass` mode requires zero page reload and preserves readable text, tooltip, and grid contrast across all 12 views.
- Automated style linting catches accidental inline hex colors in business components before code lands on `main`.
