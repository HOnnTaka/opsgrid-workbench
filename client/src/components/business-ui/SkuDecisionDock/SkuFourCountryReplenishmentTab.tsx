import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getInstanceByDom } from 'echarts';
import { tdStatic, tfStatic, tStatic, useLocale } from '@/i18n';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  Layers,
  PackageCheck,
} from 'lucide-react';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import {
  addV9Days,
  calculateFourCountryReplenishmentMonthlySales,
} from '@shared/daily-inventory-semantics';
import type {
  FourCountryReplenishmentBoardBatch,
  FourCountryReplenishmentBoardGroup,
  FourCountryReplenishmentBoardMetrics,
  FourCountryReplenishmentBoardStyle,
} from '@shared/four-country-replenishment-board';
import {
  fourCountryReplenishmentJudgmentDate,
  fourCountryReplenishmentWarningAdvice,
  isFourCountryReplenishmentActionJudgmentPaused,
  summarizeFourCountryReplenishmentBoardRows,
} from '@shared/four-country-replenishment-board-presentation';
import {
  V9_WARNING_PRIORITY_ORDER,
  resolveV9CellDecision,
} from '@shared/four-country-replenishment-wide-fields';
import {
  REPLENISHMENT_V9_COUNTRIES,
  REPLENISHMENT_V9_PARAMETERS,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
  type ReplenishmentV9Track,
  type ReplenishmentV9WaterfallResult,
} from '@shared/replenishment-v9';
import {
  compareReplenishmentSizesAsc,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
} from '@shared/style-code-format';
import { Button } from '@/components/ui/button';
import { HudStatusBadge, type StatusVariant } from '@/components/ui/HudStatusBadge';
import { PositionBadge } from '@/pages/DailyInventory/SkuCountryComparisonDrawer';
import {
  FOUR_COUNTRY_INDONESIA_HOLD_NOTE,
  FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION,
  FOUR_COUNTRY_TARGET_TOO_LOW_LABEL,
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
  isFourCountryWaterfallDanger,
} from '@/pages/DailyInventory/four-country-replenishment-display-status';
import {
  DualTrackInventoryChart,
  InventoryBandStrip,
} from '@/components/business-ui/DualTrackInventoryChart';
import {
  formatBoardNumber,
  fourCountryReplenishmentIsCompleteGroup,
  getEntryPrimaryWaterfall,
  isEntryTargetTooLow,
  resolveSnapshotV10MetaSummary,
  selectFourCountryReplenishmentChartData,
} from '@/pages/DailyInventory/four-country-replenishment/utils/board-selectors';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import type { CountryScope, Item } from '@/pages/DailyInventory/types';
import { SkuProductionAllocationCard } from './SkuProductionAllocationCard';
import {
  ContextualFormulaCard,
  formatFormulaClipboardText,
} from './ContextualFormulaCard';
import {
  buildFcrFallbackKpiFormula,
  buildFcrKpiFormula,
  type FcrKpiKey,
} from './fcr-kpi-formula';
import type { SkuDecisionDockMode } from './types';

interface SnapshotLookupIndex {
  rowsByStyle: Map<string, FourCountryReplenishmentResultRow[]>;
  rowBySku: Map<string, FourCountryReplenishmentResultRow>;
  boardStyleByCode: Map<string, FourCountryReplenishmentBoardStyle>;
}

const SNAPSHOT_INDEX_CACHE = new WeakMap<
  FourCountryReplenishmentSnapshot,
  SnapshotLookupIndex
>();

function getSnapshotIndex(snapshot: FourCountryReplenishmentSnapshot): SnapshotLookupIndex {
  const cached = SNAPSHOT_INDEX_CACHE.get(snapshot);
  if (cached) return cached;

  const rowsByStyle = new Map<string, FourCountryReplenishmentResultRow[]>();
  const rowBySku = new Map<string, FourCountryReplenishmentResultRow>();
  for (const row of snapshot.rows ?? []) {
    const skuKey = row.sku.trim().toUpperCase();
    if (skuKey) rowBySku.set(skuKey, row);
    const styleKey = row.styleCode.trim().toUpperCase();
    if (styleKey) {
      const list = rowsByStyle.get(styleKey);
      if (list) list.push(row);
      else rowsByStyle.set(styleKey, [row]);
    }
  }

  const boardStyleByCode = new Map<string, FourCountryReplenishmentBoardStyle>();
  for (const style of snapshot.board?.styles ?? []) {
    const styleKey = style.styleCode.trim().toUpperCase();
    if (styleKey) boardStyleByCode.set(styleKey, style);
  }

  const index = { rowsByStyle, rowBySku, boardStyleByCode };
  SNAPSHOT_INDEX_CACHE.set(snapshot, index);
  return index;
}

const V9_COUNTRY_BY_SCOPE: Partial<Record<CountryScope, ReplenishmentV9CountryCode>> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
};

const SCOPE_BY_V9_COUNTRY: Record<ReplenishmentV9CountryCode, CountryScope> = {
  TH: 'thai',
  PH: 'philippines',
  ID: 'indonesia',
  MY: 'malaysia',
};

const COUNTRY_SHORT_LABEL: Record<ReplenishmentV9CountryCode, string> = {
  TH: '泰',
  PH: '菲',
  ID: '印',
  MY: '马',
};

const WATERFALL_LEVEL_PRIORITY: readonly ReplenishmentV9WaterfallResult['level'][] = [
  'BELOW_20',
  '20',
  '30',
  '40',
  '50',
  '60',
  '90',
  'FULL',
  'NO_NEED',
];

const formatInt = (val: number | null | undefined): string => formatBoardNumber(val, 1);

const formatDaily = (val: number | null | undefined): string => formatBoardNumber(val, 2);

const formatDays = (val: number | null | undefined): string =>
  val === null || val === undefined || !Number.isFinite(val)
    ? '—'
    : tfStatic('{val}天', '{val}d', { val: val >= 400 ? '≥400' : formatInt(val) });

const warningToneClass = (warning: string): string => {
  if (warning === '紧急发货' || warning === '紧急补货') return 'is-urgent';
  if (warning === 'SKU断货') return 'is-stockout';
  return 'is-warning';
};

const rankToVariant = (rank: number): StatusVariant => {
  if (rank >= 6) return 'alarm';
  if (rank >= 4) return 'warning';
  if (rank >= 2) return 'below';
  if (rank === 1) return 'safe';
  return 'neutral';
};

function resolveGroupRhythmTrack(
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
): { track?: ReplenishmentV9Track; label?: string } {
  const tracks: ReplenishmentV9Track[] = [];
  const seen = new Set<ReplenishmentV9Track>();
  for (const row of rows) {
    const state = row.countries[country];
    if (!state || state.risk.status === 'ELIMINATED') continue;
    const track = state.rhythmTrack ?? state.rhythmMetrics?.rhythmTrack ?? state.orderPlan?.track;
    if (track && !seen.has(track)) {
      seen.add(track);
      tracks.push(track);
    }
  }
  if (tracks.length === 0) return {};
  if (tracks.length === 1) {
    return {
      track: tracks[0],
      label: tdStatic(fourCountryReplenishmentTrackLabel(tracks[0])),
    };
  }
  return {
    track: tracks[0],
    label: tfStatic('多轨（{tracks}）', 'Multi ({tracks})', {
      tracks: tracks.slice(0, 2).map((itemTrack) => tdStatic(fourCountryReplenishmentTrackLabel(itemTrack))).join('/'),
    }),
  };
}

function resolveGroupPrimaryWaterfall(
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
): { level: ReplenishmentV9WaterfallResult['level']; leveledEndDate: string | null } | null {
  let best: { level: ReplenishmentV9WaterfallResult['level']; leveledEndDate: string | null } | null = null;
  const rankOf = (level: string): number => {
    const idx = WATERFALL_LEVEL_PRIORITY.indexOf(
      String(level).toUpperCase() as ReplenishmentV9WaterfallResult['level'],
    );
    return idx >= 0 ? idx : WATERFALL_LEVEL_PRIORITY.length;
  };
  for (const row of rows) {
    const wf = getEntryPrimaryWaterfall(row, country);
    if (!wf || wf.level === 'NO_NEED') continue;
    if (!best || rankOf(wf.level) < rankOf(best.level)) {
      best = wf;
    }
  }
  return best;
}

function aggregateCountryBatches(
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
): FourCountryReplenishmentBoardBatch[] {
  const map = new Map<string, FourCountryReplenishmentBoardBatch>();
  for (const row of rows) {
    for (const batch of row.production.batches) {
      const qty = batch.allocated[country] ?? 0;
      if (qty <= 0) continue;
      const arrivalDate = batch.arrivalDates[country] || '';
      const key = `${batch.shipmentDate}|${arrivalDate}`;
      const existing = map.get(key);
      if (existing) {
        existing.quantity += qty;
      } else {
        map.set(key, {
          shipmentDate: batch.shipmentDate,
          arrivalDate,
          quantity: qty,
        });
      }
    }
  }
  return [...map.values()].sort(
    (a, b) =>
      a.arrivalDate.localeCompare(b.arrivalDate) ||
      a.shipmentDate.localeCompare(b.shipmentDate),
  );
}

function resolveCountryStatusBadge(
  rows: readonly FourCountryReplenishmentResultRow[],
  metrics: FourCountryReplenishmentBoardMetrics,
  country: ReplenishmentV9CountryCode,
  projection?: FourCountryReplenishmentBoardGroup,
): { rawLabel: string; label: string; variant: StatusVariant } {
  if (rows.length === 1) {
    const state = rows[0].countries[country];
    if (state.risk.status === 'ELIMINATED') return { rawLabel: '已淘汰', label: tStatic('已淘汰', 'Discontinued'), variant: 'neutral' };
    if (state.risk.status === 'HOLD') return { rawLabel: '特殊封存', label: tStatic('特殊封存', 'Special Hold'), variant: 'neutral' };
    if (state.risk.status === 'NO_SALES') return { rawLabel: '无销量', label: tStatic('无销量', 'No Sales'), variant: 'neutral' };
    if (state.risk.status === 'UNCLASSIFIED') return { rawLabel: '无定位', label: tStatic('无定位', 'Unclassified'), variant: 'neutral' };
    if (state.currentStockout) return { rawLabel: '当前缺货', label: tStatic('当前缺货', 'Out of Stock'), variant: 'alarm' };
    if (state.risk.warnings.includes('SKU断货')) return { rawLabel: 'SKU断货', label: tdStatic('SKU断货'), variant: 'alarm' };
    if (state.risk.warnings.includes('紧急补货')) return { rawLabel: '紧急补货', label: tdStatic('紧急补货'), variant: 'alarm' };
    if (state.risk.warnings.includes('紧急发货')) return { rawLabel: '紧急发货', label: tdStatic('紧急发货'), variant: 'alarm' };
    if (state.risk.warnings.includes('补货预警')) return { rawLabel: '补货预警', label: tdStatic('补货预警'), variant: 'warning' };
    if (state.risk.warnings.includes('发货预警')) return { rawLabel: '发货预警', label: tdStatic('发货预警'), variant: 'warning' };
    if (state.risk.status === 'REVIEW_REQUIRED') return { rawLabel: '待复核', label: tdStatic('待复核'), variant: 'below' };
    if (state.packageStatus === '断货' || state.packageStatus === '断货预警') {
      return { rawLabel: state.packageStatus, label: tdStatic(state.packageStatus), variant: 'below' };
    }
    const rawPkg = state.packageStatus || '库存充足';
    return { rawLabel: rawPkg, label: tdStatic(rawPkg), variant: 'safe' };
  }

  const allHold = isFourCountryReplenishmentActionJudgmentPaused(rows, country);
  if (allHold) return { rawLabel: '特殊封存', label: tStatic('特殊封存', 'Special Hold'), variant: 'neutral' };
  if (metrics.retainedSkuCount === 0) return { rawLabel: '全部淘汰', label: tStatic('全部淘汰', 'All Discontinued'), variant: 'neutral' };
  if (metrics.realDaily <= 0) return { rawLabel: '无销量', label: tStatic('无销量', 'No Sales'), variant: 'neutral' };
  if (metrics.currentStockoutCount > 0) {
    return {
      rawLabel: `当前缺货(${metrics.currentStockoutCount}码)`,
      label: tfStatic('当前缺货({count}码)', 'Out ({count} sizes)', { count: metrics.currentStockoutCount }),
      variant: 'alarm',
    };
  }
  const complete = fourCountryReplenishmentIsCompleteGroup(rows, projection);
  if (complete && projection?.colorRisk) {
    if (projection.colorRisk === '该色断货') return { rawLabel: '该色断货', label: tdStatic('该色断货'), variant: 'alarm' };
    if (projection.colorRisk === '该色断码') return { rawLabel: '该色断码', label: tdStatic('该色断码'), variant: 'warning' };
  }
  if ((metrics.warnings['紧急补货'] ?? 0) > 0 || (metrics.warnings['紧急发货'] ?? 0) > 0) {
    return { rawLabel: '紧急预警', label: tStatic('紧急预警', 'Urgent Alert'), variant: 'alarm' };
  }
  if ((metrics.warnings['补货预警'] ?? 0) > 0 || (metrics.warnings['发货预警'] ?? 0) > 0) {
    return { rawLabel: '补货预警', label: tdStatic('补货预警'), variant: 'warning' };
  }
  if (metrics.cannotReachCutCount > 0) {
    return {
      rawLabel: `到仓前断(${metrics.cannotReachCutCount}码)`,
      label: tfStatic('到仓前断({count}码)', 'Pre-Arrival Out ({count})', { count: metrics.cannotReachCutCount }),
      variant: 'below',
    };
  }
  if (rows.some((r) => r.countries[country].risk.status === 'REVIEW_REQUIRED')) {
    return { rawLabel: '含待复核', label: tStatic('含待复核', 'Has Review'), variant: 'below' };
  }
  return { rawLabel: '能卖过到仓日', label: tdStatic('能卖过到仓日'), variant: 'safe' };
}

export interface SkuFourCountryReplenishmentTabProps {
  snapshot?: FourCountryReplenishmentSnapshot;
  mode: SkuDecisionDockMode;
  activeCountry: CountryScope;
  spuCode: string;
  colorName?: string;
  skuCode?: string;
  targetItems: readonly Item[];
  effectiveCells?: Record<string, unknown>;
  snapshotVersion: string;
  replenishmentHref?: string;
  onSelectCountry: (scope: CountryScope) => void;
  onSelectColor?: (colorName: string) => void;
  onSelectSku?: (skuCode: string) => void;
}

export const SkuFourCountryReplenishmentTab: React.FC<SkuFourCountryReplenishmentTabProps> = ({
  snapshot,
  mode,
  activeCountry,
  spuCode,
  colorName,
  skuCode,
  targetItems,
  effectiveCells,
  snapshotVersion,
  replenishmentHref,
  onSelectCountry,
  onSelectColor,
  onSelectSku,
}) => {
  const { isEn, locale, t, tf, td, tc } = useLocale();
  const [hoveredArrivalDate, setHoveredArrivalDate] = useState<string | null>(null);
  const [activeKpiKey, setActiveKpiKey] = useState<FcrKpiKey | null>(null);
  const [copiedFormula, setCopiedFormula] = useState(false);
  const simBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveKpiKey(null);
    setCopiedFormula(false);
  }, [activeCountry, mode, spuCode, colorName, skuCode]);

  const v9Country = V9_COUNTRY_BY_SCOPE[activeCountry] ?? null;
  const displaySpu = formatDisplayStyleCode(spuCode) || spuCode;
  const displaySkuProp = formatDisplaySkuCode(skuCode) || skuCode;
  const displayColorName = colorName ? td(colorName) : '—';
  const dimensionLabel =
    mode === 'spu'
      ? tf('全款汇总 · {code}', 'Style · {code}', { code: displaySpu || '—' })
      : mode === 'color'
        ? tf('颜色组：{color}', 'Color: {color}', { color: displayColorName })
        : tf('单码：{sku}', 'SKU: {sku}', { sku: displaySkuProp || '—' });

  const wideDecision = useMemo(
    () => resolveV9CellDecision(effectiveCells, activeCountry),
    [effectiveCells, activeCountry],
  );

  // 索引与匹配（所有 Hooks 无条件置于早返回之前，严守 React Hooks 规则）
  const resolved = useMemo(() => {
    if (activeCountry === 'vietnam' || !snapshot || snapshot.status !== 'ready') {
      return null;
    }
    const index = getSnapshotIndex(snapshot);
    const spuKey = spuCode.trim().toUpperCase();
    const skuKey = (skuCode || '').trim().toUpperCase();
    const normalizedColor = (colorName || '').trim();

    let matchedRows: FourCountryReplenishmentResultRow[] = [];
    if (mode === 'sku') {
      const hit = skuKey ? index.rowBySku.get(skuKey) : undefined;
      if (hit) matchedRows = [hit];
    } else {
      const seen = new Set<string>();
      const fromTarget: FourCountryReplenishmentResultRow[] = [];
      for (const item of targetItems) {
        const key = String(item.cells?.skuCode || item.id || '').trim().toUpperCase();
        if (!key) continue;
        const row = index.rowBySku.get(key);
        if (row && !seen.has(row.sku)) {
          seen.add(row.sku);
          fromTarget.push(row);
        }
      }
      if (fromTarget.length > 0) {
        const mainOnly = fromTarget.filter((r) => r.newProductSource !== '池外新品');
        matchedRows = mainOnly.length > 0 ? mainOnly : fromTarget;
      } else if (spuKey) {
        const styleRows = index.rowsByStyle.get(spuKey) ?? [];
        const scoped =
          mode === 'color' && normalizedColor
            ? styleRows.filter((r) => r.color.trim() === normalizedColor)
            : styleRows;
        const mainOnly = scoped.filter((r) => r.newProductSource !== '池外新品');
        matchedRows = mainOnly.length > 0 ? mainOnly : scoped;
      }
    }

    if (matchedRows.length === 0) {
      return { matchedRows: [] as FourCountryReplenishmentResultRow[], boardStyle: undefined };
    }

    const effectiveSpuKey = (matchedRows[0]?.styleCode || spuCode).trim().toUpperCase();
    const boardStyle = index.boardStyleByCode.get(effectiveSpuKey);
    return { matchedRows, boardStyle };
  }, [activeCountry, snapshot, mode, spuCode, colorName, skuCode, targetItems]);

  const matchedRows = resolved?.matchedRows ?? [];
  const boardStyle = resolved?.boardStyle;
  const activeColorName = colorName || matchedRows[0]?.color || '';
  const hasReadyMatch = Boolean(
    activeCountry !== 'vietnam' &&
      snapshot?.status === 'ready' &&
      matchedRows.length > 0,
  );

  const v10Meta = useMemo(
    () => (snapshot ? resolveSnapshotV10MetaSummary(snapshot) : null),
    [snapshot],
  );

  const countrySummaries = useMemo(() => {
    if (!hasReadyMatch) return [];
    return REPLENISHMENT_V9_COUNTRIES.map((cc) => {
      const projection: FourCountryReplenishmentBoardGroup | undefined =
        !boardStyle || mode === 'sku'
          ? undefined
          : mode === 'spu'
            ? boardStyle.countries[cc]
            : boardStyle.countries[cc]?.colors.find(
                (group) => group.color.trim() === activeColorName.trim(),
              );
      const isComplete = fourCountryReplenishmentIsCompleteGroup(matchedRows, projection);
      const metrics =
        isComplete && projection
          ? projection.metrics
          : summarizeFourCountryReplenishmentBoardRows(matchedRows, cc);
      const statusBadge = resolveCountryStatusBadge(
        matchedRows,
        metrics,
        cc,
        projection,
      );
      const targetTooLow = matchedRows.some((r) => isEntryTargetTooLow(r, cc));
      const rhythmTrackInfo = resolveGroupRhythmTrack(matchedRows, cc);
      const primaryWaterfall = resolveGroupPrimaryWaterfall(matchedRows, cc);
      return {
        cc,
        projection,
        isComplete,
        metrics,
        statusBadge,
        targetTooLow,
        rhythmTrackInfo,
        primaryWaterfall,
      };
    });
  }, [hasReadyMatch, matchedRows, boardStyle, mode, activeColorName, locale]);

  const activeSummary = useMemo(
    () => (v9Country ? countrySummaries.find((entry) => entry.cc === v9Country) ?? null : null),
    [v9Country, countrySummaries],
  );

  const kpiData = useMemo(() => {
    if (!hasReadyMatch) return null;
    if (activeSummary) {
      const { cc, metrics } = activeSummary;
      const singleState = matchedRows.length === 1 ? matchedRows[0].countries[cc] : undefined;
      const isPaused = singleState
        ? singleState.orderPlan.priority === '暂停'
        : isFourCountryReplenishmentActionJudgmentPaused(matchedRows, cc);
      const rhythmDaily =
        singleState?.rhythmDaily ??
        singleState?.rhythmMetrics?.rhythmDaily ??
        metrics.rhythmDaily;
      const rhythmStockoutDate =
        singleState?.rhythmMetrics?.rhythmStockoutDate ??
        metrics.rhythmStockoutDate ??
        null;
      return {
        localStock: metrics.localStock,
        eliminatedLocal: metrics.eliminatedLocalStock,
        transitQty: metrics.transitQuantity,
        eliminatedTransit: metrics.eliminatedTransitQuantity,
        allocated: metrics.allocated,
        unallocatedPool: metrics.unallocatedPool,
        realDaily: metrics.realDaily,
        rhythmDaily,
        rhythmStockoutDate,
        dailySource: singleState?.dailySource,
        fifthLabel: t('覆盖天数', 'Coverage Days'),
        fifthValue: `${formatDays(metrics.shippingCoverageDays)} / ${formatDays(metrics.fullCoverageDays)}`,
        fifthSub: tf('{out} · 丢单 {lost}', '{out} · Lost {lost}', {
          out: metrics.firstStockoutDate
            ? tf('首缺 {d}', '1st Out {d}', { d: metrics.firstStockoutDate.slice(5) })
            : t('不断货', 'No Stockout'),
          lost: formatInt(metrics.cutLostSales),
        }),
        orderQuantity: metrics.orderQuantity,
        p0Count: metrics.p0OrderSkuCount,
        nextOrderDate: metrics.nextOrderDate,
        isPaused,
        singlePriority: singleState?.orderPlan.priority,
      };
    }

    const sumMetric = (pick: (m: FourCountryReplenishmentBoardMetrics) => number) =>
      countrySummaries.reduce((total, entry) => total + pick(entry.metrics), 0);

    const firstDates = countrySummaries
      .map((entry) => entry.metrics.firstStockoutDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    const rhythmDates = countrySummaries
      .map((entry) => entry.metrics.rhythmStockoutDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    const nextOrderDates = countrySummaries
      .map((entry) => entry.metrics.nextOrderDate)
      .filter((d): d is string => Boolean(d))
      .sort();

    const unallocatedPool = matchedRows.reduce(
      (sum, row) => sum + row.production.unallocatedQuantity,
      0,
    );

    return {
      localStock: sumMetric((m) => m.localStock),
      eliminatedLocal: sumMetric((m) => m.eliminatedLocalStock),
      transitQty: sumMetric((m) => m.transitQuantity),
      eliminatedTransit: sumMetric((m) => m.eliminatedTransitQuantity),
      allocated: sumMetric((m) => m.allocated),
      unallocatedPool,
      realDaily: sumMetric((m) => m.realDaily),
      rhythmDaily: sumMetric((m) => m.rhythmDaily ?? m.realDaily),
      rhythmStockoutDate: rhythmDates[0] ?? null,
      dailySource: undefined,
      fifthLabel: t('到仓前总丢单', 'Pre-Arrival Lost Sales'),
      fifthValue: tf('{qty} 双', '{qty} prs', { qty: formatInt(sumMetric((m) => m.cutLostSales)) }),
      fifthSub: tf('{out} · 断码 {cut}/{retained}', '{out} · Out {cut}/{retained}', {
        out: firstDates[0]
          ? tf('首缺 {d}', '1st Out {d}', { d: firstDates[0].slice(5) })
          : t('窗口不断货', 'No Stockout'),
        cut: sumMetric((m) => m.cannotReachCutCount),
        retained: sumMetric((m) => m.retainedSkuCount),
      }),
      orderQuantity: sumMetric((m) => m.orderQuantity),
      p0Count: sumMetric((m) => m.p0OrderSkuCount),
      nextOrderDate: nextOrderDates[0] ?? null,
      isPaused: false,
      singlePriority: undefined,
    };
  }, [hasReadyMatch, activeSummary, countrySummaries, matchedRows, t, tf]);

  const headerWarnings = useMemo(() => {
    if (!hasReadyMatch) return [];
    if (activeSummary) {
      return V9_WARNING_PRIORITY_ORDER.flatMap((warning) => {
        const count = activeSummary.metrics.warnings[warning] ?? 0;
        if (count <= 0) return [];
        const dispWarn = td(warning);
        return [{
          warning,
          count,
          label: matchedRows.length === 1
            ? dispWarn
            : tf('{warn} {count}码', '{warn} {count} sz', { warn: dispWarn, count }),
        }];
      });
    }
    return V9_WARNING_PRIORITY_ORDER.flatMap((warning) => {
      const count = countrySummaries.reduce(
        (sum, entry) => sum + (entry.metrics.warnings[warning] ?? 0),
        0,
      );
      if (count <= 0) return [];
      const dispWarn = td(warning);
      return [{
        warning,
        count,
        label: matchedRows.length === 1
          ? dispWarn
          : tf('{warn} {count}项', '{warn} {count}', { warn: dispWarn, count }),
      }];
    });
  }, [hasReadyMatch, activeSummary, countrySummaries, matchedRows.length, td, tf]);

  const summaryStripCharts = useMemo(() => {
    if (!hasReadyMatch || !snapshot || v9Country !== null) return null;
    return countrySummaries.map((entry) => ({
      ...entry,
      chart: selectFourCountryReplenishmentChartData(
        snapshot,
        matchedRows,
        entry.cc,
        entry.projection,
      ),
    }));
  }, [hasReadyMatch, v9Country, countrySummaries, snapshot, matchedRows]);

  const singleChart = useMemo(() => {
    if (!hasReadyMatch || !snapshot || !v9Country || !activeSummary) return null;
    return selectFourCountryReplenishmentChartData(
      snapshot,
      matchedRows,
      v9Country,
      activeSummary.projection,
    );
  }, [hasReadyMatch, v9Country, activeSummary, snapshot, matchedRows]);

  const singleChartDates = useMemo(() => {
    if (!singleChart || !snapshot) return [];
    return singleChart.stock.map((_, idx) => addV9Days(snapshot.baseDate, idx));
  }, [singleChart, snapshot]);

  const colorGroups = useMemo(() => {
    if (!hasReadyMatch || mode !== 'spu') return [];
    const grouped = new Map<string, FourCountryReplenishmentResultRow[]>();
    for (const row of matchedRows) {
      const key = row.color || '未录颜色';
      const list = grouped.get(key);
      if (list) list.push(row);
      else grouped.set(key, [row]);
    }
    return [...grouped.entries()].map(([cName, cRows]) => {
      const sortedRows = [...cRows].sort((a, b) =>
        compareReplenishmentSizesAsc(a.size || a.sku, b.size || b.sku),
      );
      return {
        colorName: cName,
        rows: sortedRows,
        perCountry: REPLENISHMENT_V9_COUNTRIES.map((cc) => {
          const proj = boardStyle?.countries[cc]?.colors.find(
            (g) => g.color.trim() === cName.trim(),
          );
          const complete = fourCountryReplenishmentIsCompleteGroup(sortedRows, proj);
          const metrics =
            complete && proj
              ? proj.metrics
              : summarizeFourCountryReplenishmentBoardRows(sortedRows, cc);
          const status = resolveCountryStatusBadge(sortedRows, metrics, cc, proj);
          const targetTooLow = sortedRows.some((r) => isEntryTargetTooLow(r, cc));
          const waterfall = resolveGroupPrimaryWaterfall(sortedRows, cc);
          return { cc, metrics, status, targetTooLow, waterfall };
        }),
      };
    });
  }, [hasReadyMatch, mode, matchedRows, boardStyle, locale]);

  const sortedColorRows = useMemo(() => {
    if (!hasReadyMatch || mode !== 'color') return [];
    return [...matchedRows].sort((a, b) =>
      compareReplenishmentSizesAsc(a.size || a.sku, b.size || b.sku),
    );
  }, [hasReadyMatch, mode, matchedRows]);

  const singleCountryBatches = useMemo(() => {
    if (!hasReadyMatch || !v9Country || !activeSummary) return [];
    if (activeSummary.isComplete && activeSummary.projection?.batches) {
      return activeSummary.projection.batches;
    }
    return aggregateCountryBatches(matchedRows, v9Country);
  }, [hasReadyMatch, v9Country, activeSummary, matchedRows]);

  const singleSkuRow = mode === 'sku' ? matchedRows[0] : undefined;
  const singleSkuCountryState =
    singleSkuRow && v9Country ? singleSkuRow.countries[v9Country] : undefined;

  const activeKpiFormula = useMemo(() => {
    if (!activeKpiKey) return null;
    if (hasReadyMatch && snapshot && kpiData) {
      return buildFcrKpiFormula({
        key: activeKpiKey,
        kpiData,
        v9Country,
        snapshot,
        matchedRows,
        countrySummaries,
        activeSummary,
        singleSkuCountryState,
        batchCount: singleCountryBatches.length,
      });
    }
    if (
      wideDecision.ready &&
      (activeKpiKey === 'dailySales' ||
        activeKpiKey === 'coverageOrLost' ||
        activeKpiKey === 'orderQuantity')
    ) {
      return buildFcrFallbackKpiFormula({
        key: activeKpiKey,
        v9Country,
        realDaily: wideDecision.realDaily,
        shippingCoverageDays: wideDecision.shippingCoverageDays,
        fullCoverageDays: wideDecision.fullCoverageDays,
        firstStockoutDate: wideDecision.firstStockoutDate,
        orderQuantity: wideDecision.orderQuantity,
        nextOrderDate: wideDecision.nextOrderDate,
        ruleVersion:
          snapshot?.ruleVersion ??
          (typeof effectiveCells?.q8RuleVersion === 'string' && effectiveCells.q8RuleVersion.trim()
            ? effectiveCells.q8RuleVersion
            : undefined),
      });
    }
    return null;
  }, [
    activeKpiKey,
    hasReadyMatch,
    snapshot,
    kpiData,
    v9Country,
    matchedRows,
    countrySummaries,
    activeSummary,
    singleSkuCountryState,
    singleCountryBatches.length,
    wideDecision,
    effectiveCells,
    locale,
  ]);

  const handleToggleKpi = (key: FcrKpiKey) => {
    setCopiedFormula(false);
    setActiveKpiKey((prev) => (prev === key ? null : key));
  };

  const handleCopyFormula = () => {
    if (!activeKpiFormula) return;
    const text = formatFormulaClipboardText(activeKpiFormula);
    navigator.clipboard?.writeText?.(text);
    setCopiedFormula(true);
    setTimeout(() => setCopiedFormula(false), 1500);
  };

  const singleCountryMeta = useMemo(() => {
    if (!hasReadyMatch || !snapshot || !v9Country || !activeSummary) return null;
    const countryInfo = decisionCountryByCode(v9Country);
    const logisticsDays = REPLENISHMENT_V9_PARAMETERS.logisticsDays[v9Country];
    const sampleState = matchedRows[0]?.countries[v9Country];
    const safetyDays = sampleState?.risk.safetyDays;
    const cycleDays = sampleState?.risk.cycleDays;
    const judgmentDate = fourCountryReplenishmentJudgmentDate(snapshot, v9Country);
    const hasHold = matchedRows.some((r) => r.countries[v9Country]?.risk.status === 'HOLD');
    return {
      name: tc(countryInfo.name),
      tiers: activeSummary.metrics.tiers,
      logisticsDays,
      safetyDays,
      cycleDays,
      judgmentDate,
      hasHold,
    };
  }, [hasReadyMatch, v9Country, activeSummary, matchedRows, snapshot, tc]);

  const renderHeaderLinks = () => (
    <div className="sku-fcr-inline-badges">
      {replenishmentHref && (
        <Link
          to={replenishmentHref}
          className="sku-fcr-expand-link"
          title={t('前往四国补货控制塔查看完整详情', 'View full details in 4-Site Replenishment Control Tower')}
        >
          <span>{t('展开完整补货页', 'Open Full Page')}</span>
          <ArrowUpRight size={12} />
        </Link>
      )}
      <Link
        to={INVENTORY_ROUTES.replenishmentWorkflow}
        className="sku-fcr-expand-link"
        title={t('前往补货下单全流程工作台', 'Go to Replenishment Order Workflow')}
      >
        <span>{t('补货下单', 'Order Flow')}</span>
        <ArrowUpRight size={12} />
      </Link>
    </div>
  );

  // 1. 越南视角拦截卡
  if (activeCountry === 'vietnam') {
    return (
      <div className="sku-fcr-tab">
        <div className="sku-fcr-header-card">
          <div className="sku-fcr-header-top">
            <div className="sku-fcr-title-group">
              <span className="sku-fcr-dim-pill">{dimensionLabel}</span>
              <span className="sku-fcr-country-pill">{t('越南站', 'Vietnam')}</span>
            </div>
            {renderHeaderLinks()}
          </div>
        </div>

        <div className="sku-fcr-empty-card" role="status">
          <AlertCircle size={18} className="text-muted-foreground shrink-0" />
          <div className="sku-fcr-empty-body">
            <strong>{t('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-Site Replenishment')}</strong>
            <p>
              {t(
                '当前阶段四国补货引擎（生产池 6 档瀑布分货、全周期不拆单下单与双轨库存模拟）仅覆盖泰国、菲律宾、印度尼西亚与马来西亚四国。',
                'In the current phase, the 4-site replenishment engine (6-tier production pool waterfall, full-horizon ordering, and dual-track simulation) covers Thailand, Philippines, Indonesia, and Malaysia only.',
              )}
            </p>
            <div className="sku-fcr-empty-actions">
              <Button
                type="button"
                size="sm"
                onClick={() => onSelectCountry('summary')}
              >
                {t('切换回汇总视图', 'Switch to Summary')}
              </Button>
            </div>
          </div>
        </div>

        <SkuProductionAllocationCard
          items={targetItems}
          countryScope={activeCountry}
          snapshotVersion={snapshotVersion || snapshot?.version || ''}
          replenishmentHref={replenishmentHref}
        />
      </div>
    );
  }

  // 2. 无完整快照或未匹配到行时的降级视图
  if (!hasReadyMatch || !snapshot || !kpiData) {
    const emptyTitle = !snapshot
      ? t('四国补货逐日快照加载中或未挂载', '4-site replenishment daily snapshot loading or unmounted')
      : snapshot.status !== 'ready'
        ? t('四国补货快照计算未就绪', '4-site replenishment snapshot calculation not ready')
        : t('当前维度暂无四国补货明细行', 'No 4-site replenishment rows for current selection');
    const emptyDesc =
      snapshot?.status === 'failed' && snapshot.issues.length > 0
        ? snapshot.issues.map((itemIssue) => td(itemIssue)).join(t('；', '; '))
        : t(
            '以下展示宽表摘要与生产池分货结果；完整双轨模拟曲线与补货计划需在快照就绪且包含该 SKU 时展示。',
            'Showing wide-table summary and production allocation below; full dual-track simulation and order plan display once snapshot includes this SKU.',
          );

    return (
      <div className="sku-fcr-tab">
        <div className="sku-fcr-header-card">
          <div className="sku-fcr-header-top">
            <div className="sku-fcr-title-group">
              <span className="sku-fcr-dim-pill">{dimensionLabel}</span>
              <span className="sku-fcr-country-pill">
                {v9Country ? tc(decisionCountryByCode(v9Country).name) : t('四国汇总', '4-Site Summary')}
              </span>
              {wideDecision.ready && (
                <HudStatusBadge
                  status={wideDecision.primaryStatus}
                  variant={rankToVariant(wideDecision.statusRank)}
                >
                  {td(wideDecision.primaryStatus)}
                </HudStatusBadge>
              )}
            </div>
            {renderHeaderLinks()}
          </div>
          {wideDecision.ready && (
            <>
              <div className="sku-fcr-kpi-grid">
                <button
                  type="button"
                  className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'dailySales' ? 'is-selected' : ''}`}
                  onClick={() => handleToggleKpi('dailySales')}
                  aria-expanded={activeKpiKey === 'dailySales'}
                  title={t('点击查看真实日均计算过程', 'Click to view True Daily Sales calculation')}
                >
                  <span className="sku-fcr-kpi-head">
                    <span>{t('真实日均', 'True Daily')}</span>
                    <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
                  </span>
                  <strong>{formatDaily(wideDecision.realDaily)}</strong>
                  <small>
                    {t('月销', 'Monthly')}{' '}
                    {formatInt(
                      calculateFourCountryReplenishmentMonthlySales(
                        wideDecision.realDaily,
                      ),
                    )}
                  </small>
                </button>
                <button
                  type="button"
                  className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'coverageOrLost' ? 'is-selected' : ''}`}
                  onClick={() => handleToggleKpi('coverageOrLost')}
                  aria-expanded={activeKpiKey === 'coverageOrLost'}
                  title={t('点击查看覆盖天数计算过程', 'Click to view coverage days calculation')}
                >
                  <span className="sku-fcr-kpi-head">
                    <span>{t('覆盖天数', 'Coverage Days')}</span>
                    <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
                  </span>
                  <strong>
                    {formatDays(
                      wideDecision.fullCoverageDays ??
                        wideDecision.shippingCoverageDays,
                    )}
                  </strong>
                  <small>
                    {wideDecision.firstStockoutDate
                      ? tf('首缺 {d}', '1st Out {d}', { d: wideDecision.firstStockoutDate.slice(5) })
                      : t('暂不断货', 'No Stockout')}
                  </small>
                </button>
                <button
                  type="button"
                  className={`sku-fcr-kpi-cell is-highlight is-interactive ${activeKpiKey === 'orderQuantity' ? 'is-selected' : ''}`}
                  onClick={() => handleToggleKpi('orderQuantity')}
                  aria-expanded={activeKpiKey === 'orderQuantity'}
                  title={t('点击查看建议下单总量计算过程', 'Click to view suggested order calculation')}
                >
                  <span className="sku-fcr-kpi-head">
                    <span>{t('建议下单总量', 'Suggested Order')}</span>
                    <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
                  </span>
                  <strong>
                    {wideDecision.orderQuantity > 0
                      ? `+${formatInt(wideDecision.orderQuantity)}`
                      : '0'}
                  </strong>
                  <small>
                    {wideDecision.nextOrderDate
                      ? tf('首单 {d}', '1st {d}', { d: wideDecision.nextOrderDate.slice(5) })
                      : t('无需下单', 'No Order')}
                  </small>
                </button>
              </div>
              {activeKpiFormula && (
                <ContextualFormulaCard
                  formula={activeKpiFormula}
                  onClose={() => setActiveKpiKey(null)}
                  onCopy={handleCopyFormula}
                  copied={copiedFormula}
                />
              )}
            </>
          )}
        </div>

        <div className="sku-fcr-empty-card" role="note">
          <AlertCircle size={16} className="text-muted-foreground shrink-0" />
          <div className="sku-fcr-empty-body">
            <strong>{emptyTitle}</strong>
            <p>{emptyDesc}</p>
          </div>
        </div>

        <SkuProductionAllocationCard
          items={targetItems}
          countryScope={activeCountry}
          snapshotVersion={snapshotVersion || snapshot?.version || ''}
          replenishmentHref={replenishmentHref}
        />
      </div>
    );
  }

  const handleBatchHover = (arrivalDate: string | null) => {
    setHoveredArrivalDate(arrivalDate);
    if (typeof document === 'undefined' || !simBoxRef.current) return;
    const chartEl = simBoxRef.current.querySelector<HTMLElement>('.echarts-for-react');
    if (!chartEl) return;
    const instance = getInstanceByDom(chartEl);
    if (!instance || instance.isDisposed?.()) return;
    if (!arrivalDate) {
      instance.dispatchAction({ type: 'hideTip' });
      return;
    }
    const idx = singleChartDates.indexOf(arrivalDate);
    if (idx >= 0) {
      instance.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: idx });
    }
  };

  const primaryBadge = activeSummary
    ? activeSummary.statusBadge
    : {
        rawLabel: wideDecision.ready ? wideDecision.primaryStatus : '已就绪',
        label: wideDecision.ready ? td(wideDecision.primaryStatus) : t('已就绪', 'Ready'),
        variant: rankToVariant(wideDecision.statusRank),
      };

  const anyTargetTooLow = activeSummary
    ? activeSummary.targetTooLow
    : countrySummaries.some((entry) => entry.targetTooLow);

  const singleSkuRhythmTrack = singleSkuCountryState
    ? singleSkuCountryState.rhythmTrack ??
      singleSkuCountryState.rhythmMetrics?.rhythmTrack ??
      singleSkuCountryState.orderPlan.track
    : undefined;

  const canRenderSingleSimulation = Boolean(
    v9Country &&
      singleChart &&
      singleChart.stock.length > 0 &&
      singleChart.bands.length > 0 &&
      (mode === 'sku'
        ? singleSkuCountryState?.risk.status !== 'ELIMINATED'
        : (activeSummary?.metrics.retainedSkuCount ?? 0) > 0),
  );

  const hoveredArrivalIdx = hoveredArrivalDate
    ? singleChartDates.indexOf(hoveredArrivalDate)
    : -1;

  const anchorNoteDisplay = v10Meta?.shipmentAnchorNote
    ? (isEn && v10Meta.shipmentAnchorNote.includes('缺省下单日+40')
        ? 'T5B Ship = Est. Ship (Order + 40d fallback)'
        : td(v10Meta.shipmentAnchorNote))
    : '';
  const indonesiaHoldNoteDisplay =
    isEn && FOUR_COUNTRY_INDONESIA_HOLD_NOTE.includes('印尼')
      ? 'Indonesia site is currently on Special Hold; replenishment ordering is paused.'
      : td(FOUR_COUNTRY_INDONESIA_HOLD_NOTE);

  return (
    <div className="sku-fcr-tab">
      {/* 1. 顶部决策头 */}
      <div className="sku-fcr-header-card">
        <div className="sku-fcr-header-top">
          <div className="sku-fcr-title-group">
            <span className="sku-fcr-dim-pill">{dimensionLabel}</span>
            {singleCountryMeta ? (
              <>
                <span className="sku-fcr-country-pill">{singleCountryMeta.name}</span>
                {singleCountryMeta.tiers.map((tier) => (
                  <PositionBadge key={tier} tier={tier} mini />
                ))}
              </>
            ) : (
              <span className="sku-fcr-country-pill">{t('四国汇总', '4-Site Summary')}</span>
            )}
            <HudStatusBadge status={primaryBadge.rawLabel} variant={primaryBadge.variant}>
              {primaryBadge.label}
            </HudStatusBadge>
            {anyTargetTooLow && (
              <HudStatusBadge
                variant="below"
                status={FOUR_COUNTRY_TARGET_TOO_LOW_LABEL}
                title={td(FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION)}
              >
                {td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}
              </HudStatusBadge>
            )}
            {activeSummary?.primaryWaterfall && (
              <HudStatusBadge
                variant={
                  isFourCountryWaterfallDanger(activeSummary.primaryWaterfall.level)
                    ? 'alarm'
                    : 'neutral'
                }
                status={fourCountryReplenishmentWaterfallLabel(
                  activeSummary.primaryWaterfall.level,
                  { short: true },
                )}
                title={
                  activeSummary.primaryWaterfall.leveledEndDate
                    ? tf('瀑布档位：{tier} · 拉平终点 {d}', 'Waterfall: {tier} · Leveled to {d}', {
                        tier: td(fourCountryReplenishmentWaterfallLabel(activeSummary.primaryWaterfall.level)),
                        d: activeSummary.primaryWaterfall.leveledEndDate,
                      })
                    : tf('瀑布档位：{tier}', 'Waterfall: {tier}', {
                        tier: td(fourCountryReplenishmentWaterfallLabel(activeSummary.primaryWaterfall.level)),
                      })
                }
              >
                {td(fourCountryReplenishmentWaterfallLabel(
                  activeSummary.primaryWaterfall.level,
                  { short: true },
                ))}
              </HudStatusBadge>
            )}
          </div>
          {renderHeaderLinks()}
        </div>

        <div className="sku-fcr-meta-line">
          {singleCountryMeta ? (
            <span className="font-mono">
              {tf('生产 {p}天 · 物流 {l}天', 'Prod {p}d · Transit {l}d', {
                p: REPLENISHMENT_V9_PARAMETERS.productionDays,
                l: singleCountryMeta.logisticsDays,
              })}
              {singleCountryMeta.safetyDays !== undefined
                ? tf(' · 安全 {d}天', ' · Safety {d}d', { d: singleCountryMeta.safetyDays })
                : ''}
              {singleCountryMeta.cycleDays !== undefined
                ? tf(' · 全周期 {d}天', ' · Cycle {d}d', { d: singleCountryMeta.cycleDays })
                : ''}
              {tf(' · 判断日 {d}', ' · Cutoff {d}', { d: singleCountryMeta.judgmentDate.slice(5) })}
              {activeSummary?.rhythmTrackInfo.label
                ? tf(' · 节奏轨 {track}', ' · Track {track}', { track: activeSummary.rhythmTrackInfo.label })
                : ''}
            </span>
          ) : (
            <span className="font-mono">
              {countrySummaries
                .map(
                  (entry) =>
                    `${tc(COUNTRY_SHORT_LABEL[entry.cc], true)} ${entry.metrics.tiers.map((tier) => td(tier)).join('/')}`,
                )
                .join(' · ')}{' '}
              | {tf('基准 {start} ~ {end}', 'Window {start} ~ {end}', { start: snapshot.baseDate, end: snapshot.endDate })}
            </span>
          )}
          {v10Meta && (
            <span className="font-mono">
              {v10Meta.isV10DualTrack ? t('V10 双轨引擎', 'V10 Dual-Track') : t('历史单轨兼容', 'Legacy Single-Track')} ·{' '}
              {anchorNoteDisplay}
            </span>
          )}
        </div>

        {singleCountryMeta?.hasHold && v9Country === 'ID' && (
          <div className="sku-fcr-note-strip">{indonesiaHoldNoteDisplay}</div>
        )}

        {headerWarnings.length > 0 && (
          <div className="sku-fcr-warning-row" aria-label={t('非零操作预警', 'Active Action Alerts')}>
            {headerWarnings.map((item) => (
              <span
                key={item.warning}
                className={`sku-fcr-warn-pill ${warningToneClass(item.warning)}`}
              >
                {item.label}
              </span>
            ))}
          </div>
        )}

        {/* 2. 2×3 核心 KPI 卡 */}
        <div className="sku-fcr-kpi-grid">
          <button
            type="button"
            className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'localStock' ? 'is-selected' : ''}`}
            onClick={() => handleToggleKpi('localStock')}
            aria-expanded={activeKpiKey === 'localStock'}
            title={t('点击查看本地保留口径与构成', 'Click to view Local Reserve breakdown')}
          >
            <span className="sku-fcr-kpi-head">
              <span>{t('本地保留', 'Local Reserve')}</span>
              <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
            </span>
            <strong>{formatInt(kpiData.localStock)}</strong>
            <small>
              {kpiData.eliminatedLocal > 0
                ? tf('另含淘汰 {qty}', 'Incl. Disc {qty}', { qty: formatInt(kpiData.eliminatedLocal) })
                : t('可售保留库存', 'Sellable Local Stock')}
            </small>
          </button>
          <button
            type="button"
            className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'transitQty' ? 'is-selected' : ''}`}
            onClick={() => handleToggleKpi('transitQty')}
            aria-expanded={activeKpiKey === 'transitQty'}
            title={t('点击查看海外在途口径与明细', 'Click to view Overseas Transit details')}
          >
            <span className="sku-fcr-kpi-head">
              <span>{t('海外在途', 'Overseas Transit')}</span>
              <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
            </span>
            <strong>{formatInt(kpiData.transitQty)}</strong>
            <small>
              {kpiData.eliminatedTransit > 0
                ? tf('另含淘汰 {qty}', 'Incl. Disc {qty}', { qty: formatInt(kpiData.eliminatedTransit) })
                : t('已发货+待发占用', 'Shipped + Pending')}
            </small>
          </button>
          <button
            type="button"
            className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'allocated' ? 'is-selected' : ''}`}
            onClick={() => handleToggleKpi('allocated')}
            aria-expanded={activeKpiKey === 'allocated'}
            title={t('点击查看分到生产瀑布分配计算过程', 'Click to view Allocated Prod waterfall')}
          >
            <span className="sku-fcr-kpi-head">
              <span>{t('分到生产', 'Allocated Prod')}</span>
              <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
            </span>
            <strong>{formatInt(kpiData.allocated)}</strong>
            <small>{tf('共享余池 {qty}', 'Pool {qty}', { qty: formatInt(kpiData.unallocatedPool) })}</small>
          </button>
          <button
            type="button"
            className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'dailySales' ? 'is-selected' : ''}`}
            onClick={() => handleToggleKpi('dailySales')}
            aria-expanded={activeKpiKey === 'dailySales'}
            title={t('点击查看真实日均与节奏日均计算过程', 'Click to view True & Rhythm Daily formula')}
          >
            <span className="sku-fcr-kpi-head">
              <span>{t('真实日均 / 节奏日均', 'True / Rhythm Daily')}</span>
              <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
            </span>
            <strong>
              {formatDaily(kpiData.realDaily)}
              {kpiData.rhythmDaily !== undefined &&
              Math.abs(kpiData.rhythmDaily - kpiData.realDaily) > 0.05
                ? ` / ${formatDaily(kpiData.rhythmDaily)}`
                : ''}
            </strong>
            <small>
              {t('月销', 'Mo')}{' '}
              {formatInt(
                calculateFourCountryReplenishmentMonthlySales(kpiData.realDaily),
              )}
              {kpiData.dailySource && kpiData.dailySource !== '—'
                ? ` · ${td(kpiData.dailySource)}`
                : ''}
            </small>
          </button>
          <button
            type="button"
            className={`sku-fcr-kpi-cell is-interactive ${activeKpiKey === 'coverageOrLost' ? 'is-selected' : ''}`}
            onClick={() => handleToggleKpi('coverageOrLost')}
            aria-expanded={activeKpiKey === 'coverageOrLost'}
            title={tf('点击查看{label}计算过程', 'Click to view {label} formula', { label: kpiData.fifthLabel })}
          >
            <span className="sku-fcr-kpi-head">
              <span>{kpiData.fifthLabel}</span>
              <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
            </span>
            <strong>{kpiData.fifthValue}</strong>
            <small>
              {kpiData.fifthSub}
              {kpiData.rhythmStockoutDate
                ? tf(' · 节奏断 {d}', ' · Rhythm {d}', { d: kpiData.rhythmStockoutDate.slice(5) })
                : ''}
            </small>
          </button>
          <button
            type="button"
            className={`sku-fcr-kpi-cell is-highlight is-interactive ${activeKpiKey === 'orderQuantity' ? 'is-selected' : ''}`}
            onClick={() => handleToggleKpi('orderQuantity')}
            aria-expanded={activeKpiKey === 'orderQuantity'}
            title={t('点击查看建议下单总量推演过程', 'Click to view Suggested Order derivation')}
          >
            <span className="sku-fcr-kpi-head">
              <span>{t('建议下单总量', 'Suggested Order')}</span>
              <span className="sku-fcr-kpi-fx" aria-hidden="true">fx</span>
            </span>
            <strong>
              {kpiData.orderQuantity > 0
                ? `+${formatInt(kpiData.orderQuantity)}`
                : '0'}
            </strong>
            <small>
              {kpiData.singlePriority === 'P0必下'
                ? t('P0必下', 'P0 Must Order')
                : kpiData.p0Count > 0
                  ? tf('P0必下 {count}码', 'P0 {count} sizes', { count: kpiData.p0Count })
                  : kpiData.isPaused
                    ? t('暂停下单', 'Paused')
                    : kpiData.orderQuantity > 0
                      ? t('按期下单', 'Scheduled')
                      : t('当前无需下单', 'No Order Needed')}
              {kpiData.nextOrderDate
                ? tf(' · 首单 {d}', ' · 1st {d}', { d: kpiData.nextOrderDate.slice(5) })
                : ''}
            </small>
          </button>
        </div>

        {activeKpiFormula && (
          <ContextualFormulaCard
            formula={activeKpiFormula}
            onClose={() => setActiveKpiKey(null)}
            onCopy={handleCopyFormula}
            copied={copiedFormula}
          />
        )}
      </div>

      {/* 3. 双轨模拟曲线 / 四国时间带区 */}
      <section className="sku-fcr-section-card">
        {v9Country === null && summaryStripCharts ? (
          <>
            <div className="sku-fcr-section-head">
              <strong>{t('四国库存时间带矩阵', '4-Site Stock Timeline Matrix')}</strong>
              <span>{t('点击任意国家切入单国双轨模拟', 'Click a site to view dual-track simulation')}</span>
            </div>
            <div className="sku-fcr-strip-matrix">
              {summaryStripCharts.map((entry) => {
                const {
                  cc,
                  metrics,
                  statusBadge,
                  chart,
                  targetTooLow,
                  rhythmTrackInfo,
                  primaryWaterfall,
                } = entry;
                const countryMeta = decisionCountryByCode(cc);
                const countryDisplay = tc(countryMeta.name);
                return (
                  <button
                    key={cc}
                    type="button"
                    className="sku-fcr-country-strip-row"
                    onClick={() => onSelectCountry(SCOPE_BY_V9_COUNTRY[cc])}
                    title={tf('点击切换至{country}视图并查看双轨模拟曲线', 'Switch to {country} dual-track simulation', { country: countryDisplay })}
                  >
                    <div className="sku-fcr-strip-country">
                      <strong>{tc(COUNTRY_SHORT_LABEL[cc], true)}</strong>
                      <span className="sku-fcr-tier-mini">
                        {metrics.tiers.map((tier) => td(tier)).join('/')}
                      </span>
                    </div>
                    <div className="sku-fcr-strip-bar">
                      <InventoryBandStrip
                        bands={chart.bands}
                        baseDate={snapshot.baseDate}
                        compact
                      />
                    </div>
                    <div className="sku-fcr-strip-risk">
                      <span className="sku-fcr-strip-status">
                        {statusBadge.label}
                        {targetTooLow ? ` · ${td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}` : ''}
                      </span>
                      <small className="font-mono">
                        {metrics.firstStockoutDate
                          ? tf('首缺 {d}', '1st Out {d}', { d: metrics.firstStockoutDate.slice(5) })
                          : metrics.retainedSkuCount > 0 && metrics.realDaily > 0
                            ? tf('{cut}/{ret}码', '{cut}/{ret} sz', { cut: metrics.cannotReachCutCount, ret: metrics.retainedSkuCount })
                            : '—'}
                        {primaryWaterfall
                          ? ` · ${td(fourCountryReplenishmentWaterfallLabel(primaryWaterfall.level, { short: true }))}`
                          : ''}
                        {rhythmTrackInfo.label ? ` · ${rhythmTrackInfo.label}` : ''}
                      </small>
                    </div>
                    <div
                      className={`sku-fcr-strip-order font-mono ${metrics.orderQuantity > 0 ? 'is-order' : ''}`}
                    >
                      {metrics.orderQuantity > 0
                        ? `+${formatInt(metrics.orderQuantity)}`
                        : '0'}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="sku-fcr-simulation-box" ref={simBoxRef}>
            {hoveredArrivalDate && hoveredArrivalIdx >= 0 && singleChart && (
              <div className="sku-fcr-hover-banner font-mono">
                {tf('到仓日 {d} · 日末库存 {qty} 双', 'Arrival {d} · EOD Stock {qty} prs', {
                  d: hoveredArrivalDate,
                  qty: formatInt(singleChart.stock[hoveredArrivalIdx]),
                })}
              </div>
            )}
            {canRenderSingleSimulation && singleChart && activeSummary ? (
              <DualTrackInventoryChart
                {...singleChart}
                baseDate={snapshot.baseDate}
                firstStockoutDate={activeSummary.metrics.firstStockoutDate}
                rhythmStockoutDate={
                  singleChart.rhythmStockoutDate ??
                  activeSummary.metrics.rhythmStockoutDate ??
                  null
                }
                rhythmTrackLabel={activeSummary.rhythmTrackInfo.label}
                targetTooLow={activeSummary.targetTooLow}
                active
                compact
                highlightedArrivalDate={hoveredArrivalDate}
                label={tf('{country} · {dim} 双轨库存模拟', '{country} · {dim} Dual-Track Sim', {
                  country: tc(decisionCountryByCode(v9Country!).name),
                  dim: dimensionLabel,
                })}
              />
            ) : (
              <div className="sku-fcr-muted-box">
                {t('当前选中范围全为淘汰或不参与个体库存模拟测算。', 'All items in selection are discontinued or excluded from simulation.')}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. 维度专属下钻矩阵 */}
      {mode === 'spu' && v9Country === null && (
        <section className="sku-fcr-section-card">
          <div className="sku-fcr-section-head">
            <strong>{t('颜色 × 四国风险与建议下单矩阵', 'Color × 4-Site Risk & Order Matrix')}</strong>
            <span>{t('点击任意颜色切换至颜色维度', 'Click any color to drill down')}</span>
          </div>
          <div className="sku-fcr-table-scroll">
            <table className="sku-fcr-table">
              <thead>
                <tr>
                  <th>{t('颜色', 'Color')}</th>
                  {REPLENISHMENT_V9_COUNTRIES.map((cc) => (
                    <th key={cc} className="text-right">
                      {tc(COUNTRY_SHORT_LABEL[cc], true)}
                    </th>
                  ))}
                  <th className="text-right">{t('合计下单', 'Total')}</th>
                </tr>
              </thead>
              <tbody>
                {colorGroups.map((group) => {
                  const totalColorOrder = group.perCountry.reduce(
                    (sum, item) => sum + item.metrics.orderQuantity,
                    0,
                  );
                  const cLabel =
                    group.colorName === '未录颜色' ? t('未录颜色', 'Unrecorded') : td(group.colorName);
                  return (
                    <tr
                      key={group.colorName}
                      className={onSelectColor ? 'is-clickable' : undefined}
                      onClick={() => onSelectColor?.(group.colorName)}
                      title={tf('点击切换至颜色【{color}】', 'Switch to color [{color}]', { color: cLabel })}
                    >
                      <td>
                        <div className="sku-fcr-color-cell">
                          <strong>{cLabel}</strong>
                          <small>{tf('{count} 码', '{count} sz', { count: group.rows.length })}</small>
                        </div>
                      </td>
                      {group.perCountry.map(({ cc, metrics, status, targetTooLow, waterfall }) => (
                        <td key={cc} className="text-right">
                          <div className="sku-fcr-matrix-cell">
                            <span className={`sku-fcr-mini-tone tone-${status.variant}`}>
                              {status.label}
                            </span>
                            <small className="font-mono">
                              {metrics.orderQuantity > 0
                                ? `+${formatInt(metrics.orderQuantity)}`
                                : metrics.allocated > 0
                                  ? tf('分{qty}', 'Alloc {qty}', { qty: formatInt(metrics.allocated) })
                                  : '0'}
                              {waterfall
                                ? ` · ${td(fourCountryReplenishmentWaterfallLabel(waterfall.level, { short: true }))}`
                                : ''}
                              {targetTooLow ? ` · ${td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}` : ''}
                            </small>
                          </div>
                        </td>
                      ))}
                      <td
                        className={`text-right font-mono font-semibold ${totalColorOrder > 0 ? 'text-primary' : 'text-muted-foreground'}`}
                      >
                        {totalColorOrder > 0 ? `+${formatInt(totalColorOrder)}` : '0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mode === 'spu' && v9Country !== null && (
        <section className="sku-fcr-section-card">
          <div className="sku-fcr-section-head">
            <strong>
              {tf('{country} · 各颜色补货与断码一览', '{country} · Color Replenishment & Stockout', {
                country: tc(decisionCountryByCode(v9Country).name),
              })}
            </strong>
            <span>{t('点击任意颜色下钻查看尺码', 'Click color to view sizes')}</span>
          </div>
          <div className="sku-fcr-table-scroll">
            <table className="sku-fcr-table">
              <thead>
                <tr>
                  <th>{t('颜色', 'Color')}</th>
                  <th>{t('定性 / 档位', 'Status / Tier')}</th>
                  <th className="text-right">{t('本地/在途/分到', 'Loc/Trn/Alc')}</th>
                  <th className="text-right">{t('会断码', 'At Risk')}</th>
                  <th className="text-right">{t('建议下单', 'Order')}</th>
                </tr>
              </thead>
              <tbody>
                {colorGroups.map((group) => {
                  const entry = group.perCountry.find((c) => c.cc === v9Country)!;
                  const m = entry.metrics;
                  const cLabel =
                    group.colorName === '未录颜色' ? t('未录颜色', 'Unrecorded') : td(group.colorName);
                  return (
                    <tr
                      key={group.colorName}
                      className={onSelectColor ? 'is-clickable' : undefined}
                      onClick={() => onSelectColor?.(group.colorName)}
                      title={tf('点击切换至颜色【{color}】', 'Switch to color [{color}]', { color: cLabel })}
                    >
                      <td>
                        <strong>{cLabel}</strong>
                      </td>
                      <td>
                        <div className="sku-fcr-inline-badges">
                          <span className={`sku-fcr-mini-tone tone-${entry.status.variant}`}>
                            {entry.status.label}
                          </span>
                          {entry.waterfall && (
                            <span
                              className={`sku-fcr-mini-tone ${
                                isFourCountryWaterfallDanger(entry.waterfall.level)
                                  ? 'tone-danger'
                                  : 'tone-neutral'
                              }`}
                              title={
                                entry.waterfall.leveledEndDate
                                  ? tf('拉平终点 {d}', 'Leveled to {d}', { d: entry.waterfall.leveledEndDate })
                                  : undefined
                              }
                            >
                              {td(fourCountryReplenishmentWaterfallLabel(entry.waterfall.level, {
                                short: true,
                              }))}
                            </span>
                          )}
                          {entry.targetTooLow && (
                            <span className="sku-fcr-mini-tone tone-below">
                              {td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-right font-mono">
                        {formatInt(m.localStock)}/{formatInt(m.transitQuantity)}/
                        {formatInt(m.allocated)}
                      </td>
                      <td className="text-right font-mono">
                        {m.cannotReachCutCount}/{m.retainedSkuCount}
                      </td>
                      <td
                        className={`text-right font-mono font-semibold ${m.orderQuantity > 0 ? 'text-primary' : 'text-muted-foreground'}`}
                      >
                        {m.orderQuantity > 0 ? `+${formatInt(m.orderQuantity)}` : '0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mode === 'color' && v9Country === null && (
        <section className="sku-fcr-section-card">
          <div className="sku-fcr-section-head">
            <strong>{tf('{color} · 尺码 × 四国状态矩阵', '{color} · Size × 4-Site Status Matrix', { color: td(activeColorName) })}</strong>
            <span>{t('点击任意尺码切换至单 SKU 详情', 'Click any size for SKU details')}</span>
          </div>
          <div className="sku-fcr-table-scroll">
            <table className="sku-fcr-table">
              <thead>
                <tr>
                  <th>{t('尺码', 'Size')}</th>
                  {REPLENISHMENT_V9_COUNTRIES.map((cc) => (
                    <th key={cc} className="text-right">
                      {tc(COUNTRY_SHORT_LABEL[cc], true)}
                    </th>
                  ))}
                  <th className="text-right">{t('合计下单', 'Total')}</th>
                </tr>
              </thead>
              <tbody>
                {sortedColorRows.map((row) => {
                  const displaySku = formatDisplaySkuCode(row.sku);
                  const totalOrder = REPLENISHMENT_V9_COUNTRIES.reduce(
                    (sum, cc) =>
                      sum +
                      (row.countries[cc]?.orderPlan?.orders ?? []).reduce(
                        (s, o) => s + o.quantity,
                        0,
                      ),
                    0,
                  );
                  return (
                    <tr
                      key={row.sku}
                      className={onSelectSku ? 'is-clickable' : undefined}
                      onClick={() => onSelectSku?.(row.sku)}
                      title={tf('点击切换至单码 {sku}', 'Switch to SKU {sku}', { sku: displaySku })}
                    >
                      <td>
                        <div className="sku-fcr-color-cell">
                          <strong>{row.size ? td(row.size) : displaySku}</strong>
                          <small className="font-mono">{displaySku}</small>
                        </div>
                      </td>
                      {REPLENISHMENT_V9_COUNTRIES.map((cc) => {
                        const state = row.countries[cc];
                        const orderQty = (state?.orderPlan?.orders ?? []).reduce(
                          (s, o) => s + o.quantity,
                          0,
                        );
                        const metrics = summarizeFourCountryReplenishmentBoardRows([row], cc);
                        const status = resolveCountryStatusBadge([row], metrics, cc);
                        const targetTooLow = isEntryTargetTooLow(row, cc);
                        return (
                          <td key={cc} className="text-right">
                            <div className="sku-fcr-matrix-cell">
                              <span className={`sku-fcr-mini-tone tone-${status.variant}`}>
                                {status.label}
                              </span>
                              <small className="font-mono">
                                {orderQty > 0 ? `+${formatInt(orderQty)}` : '0'}
                                {targetTooLow ? ` · ${td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}` : ''}
                              </small>
                            </div>
                          </td>
                        );
                      })}
                      <td
                        className={`text-right font-mono font-semibold ${totalOrder > 0 ? 'text-primary' : 'text-muted-foreground'}`}
                      >
                        {totalOrder > 0 ? `+${formatInt(totalOrder)}` : '0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mode === 'color' && v9Country !== null && (
        <section className="sku-fcr-section-card">
          <div className="sku-fcr-section-head">
            <strong>
              {tf('{country} · {color} 尺码明细', '{country} · {color} Size Breakdown', {
                country: tc(decisionCountryByCode(v9Country).name),
                color: td(activeColorName),
              })}
            </strong>
            <span>{t('点击尺码行查看单 SKU 补货计划', 'Click row for SKU order plan')}</span>
          </div>
          <div className="sku-fcr-table-scroll">
            <table className="sku-fcr-table">
              <thead>
                <tr>
                  <th>{t('尺码', 'Size')}</th>
                  <th>{t('定性 / V10标签', 'Status / V10')}</th>
                  <th className="text-right">{t('本地', 'Loc')}</th>
                  <th className="text-right">{t('在途', 'Trn')}</th>
                  <th className="text-right">{t('分到 / 瀑布', 'Alloc / Tier')}</th>
                  <th className="text-right">{t('日均', 'Daily')}</th>
                  <th>{t('首缺日', '1st Out')}</th>
                  <th className="text-right">{t('下单', 'Order')}</th>
                </tr>
              </thead>
              <tbody>
                {sortedColorRows.map((row) => {
                  const displaySku = formatDisplaySkuCode(row.sku);
                  const state = row.countries[v9Country];
                  const orderQty = (state?.orderPlan?.orders ?? []).reduce(
                    (s, o) => s + o.quantity,
                    0,
                  );
                  const metrics = summarizeFourCountryReplenishmentBoardRows(
                    [row],
                    v9Country,
                  );
                  const status = resolveCountryStatusBadge([row], metrics, v9Country);
                  const targetTooLow = isEntryTargetTooLow(row, v9Country);
                  const wf = getEntryPrimaryWaterfall(row, v9Country);
                  const rowRhythmTrack =
                    state.rhythmTrack ?? state.rhythmMetrics?.rhythmTrack ?? state.orderPlan.track;
                  return (
                    <tr
                      key={row.sku}
                      className={onSelectSku ? 'is-clickable' : undefined}
                      onClick={() => onSelectSku?.(row.sku)}
                      title={tf('点击切换至单码 {sku}', 'Switch to SKU {sku}', { sku: displaySku })}
                    >
                      <td>
                        <div className="sku-fcr-color-cell">
                          <strong>{row.size ? td(row.size) : displaySku}</strong>
                          <small className="font-mono">{displaySku}</small>
                        </div>
                      </td>
                      <td>
                        <div className="sku-fcr-cell-stack">
                          <div className="sku-fcr-inline-badges">
                            <span className={`sku-fcr-mini-tone tone-${status.variant}`}>
                              {status.label}
                            </span>
                            {targetTooLow && (
                              <span
                                className="sku-fcr-mini-tone tone-below"
                                title={td(FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION)}
                              >
                                {td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}
                              </span>
                            )}
                          </div>
                          <small>
                            {td(fourCountryReplenishmentTrackLabel(rowRhythmTrack))}
                            {state.risk.warnings.length > 0
                              ? ` · ${state.risk.warnings.map((w) => td(w)).join(t('、', ', '))}`
                              : ''}
                          </small>
                        </div>
                      </td>
                      <td className="text-right font-mono">{formatInt(state.localStock)}</td>
                      <td className="text-right font-mono">{formatInt(state.transitQuantity)}</td>
                      <td className="text-right font-mono">
                        {formatInt(row.production.allocated[v9Country])}
                        {wf && wf.level !== 'NO_NEED' && (
                          <small
                            title={wf.leveledEndDate ? tf('拉平终点 {d}', 'Leveled to {d}', { d: wf.leveledEndDate }) : undefined}
                          >
                            {td(fourCountryReplenishmentWaterfallLabel(wf.level, { short: true }))}
                          </small>
                        )}
                      </td>
                      <td className="text-right font-mono">{formatDaily(state.realDaily)}</td>
                      <td className="font-mono">
                        {state.currentStockout
                          ? t('已缺货', 'Out')
                          : state.risk.firstStockoutDate
                            ? state.risk.firstStockoutDate.slice(5)
                            : t('不断货', 'None')}
                      </td>
                      <td
                        className={`text-right font-mono font-semibold ${orderQty > 0 ? 'text-primary' : 'text-muted-foreground'}`}
                      >
                        {orderQty > 0 ? `+${formatInt(orderQty)}` : '0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mode === 'sku' && v9Country === null && singleSkuRow && (
        <section className="sku-fcr-section-card">
          <div className="sku-fcr-section-head">
            <strong>{t('单 SKU 四国横向补货对比', 'SKU 4-Site Replenishment Matrix')}</strong>
            <span>{t('点击国家行切入单国补货计划与双轨曲线', 'Click a site for plan & dual-track curve')}</span>
          </div>
          <div className="sku-fcr-table-scroll">
            <table className="sku-fcr-table">
              <thead>
                <tr>
                  <th>{t('国家', 'Site')}</th>
                  <th>{t('定位 / V10状态', 'Tier / V10')}</th>
                  <th className="text-right">{t('本地/在途/分货', 'Loc/Trn/Alc')}</th>
                  <th className="text-right">{t('日均', 'Daily')}</th>
                  <th>{t('首缺 / 覆盖', 'Out / Cover')}</th>
                  <th className="text-right">{t('下单', 'Order')}</th>
                </tr>
              </thead>
              <tbody>
                {countrySummaries.map(
                  ({ cc, metrics, statusBadge, targetTooLow, rhythmTrackInfo, primaryWaterfall }) => {
                    const state = singleSkuRow.countries[cc];
                    const priority = state?.orderPlan?.priority;
                    const siteDisplay = tc(decisionCountryByCode(cc).name);
                    return (
                      <tr
                        key={cc}
                        className="is-clickable"
                        onClick={() => onSelectCountry(SCOPE_BY_V9_COUNTRY[cc])}
                        title={tf('点击切换至{country}详情', 'Switch to {country} details', { country: siteDisplay })}
                      >
                        <td>
                          <strong>{siteDisplay}</strong>
                        </td>
                        <td>
                          <div className="sku-fcr-cell-stack">
                            <div className="sku-fcr-inline-badges">
                              <PositionBadge tier={state.tier || '—'} mini />
                              <span className={`sku-fcr-mini-tone tone-${statusBadge.variant}`}>
                                {statusBadge.label}
                              </span>
                              {targetTooLow && (
                                <span
                                  className="sku-fcr-mini-tone tone-below"
                                  title={td(FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION)}
                                >
                                  {td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}
                                </span>
                              )}
                              {primaryWaterfall && (
                                <span
                                  className={`sku-fcr-mini-tone ${
                                    isFourCountryWaterfallDanger(primaryWaterfall.level)
                                      ? 'tone-danger'
                                      : 'tone-neutral'
                                  }`}
                                >
                                  {td(fourCountryReplenishmentWaterfallLabel(primaryWaterfall.level, {
                                    short: true,
                                  }))}
                                </span>
                              )}
                            </div>
                            {(state.risk.warnings.length > 0 || rhythmTrackInfo.label) && (
                              <small>
                                {[
                                  rhythmTrackInfo.label,
                                  state.risk.warnings.map((w) => td(w)).join(t('、', ', ')),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </small>
                            )}
                          </div>
                        </td>
                        <td className="text-right font-mono">
                          {formatInt(metrics.localStock)}/{formatInt(metrics.transitQuantity)}/
                          {formatInt(metrics.allocated)}
                        </td>
                        <td className="text-right font-mono">{formatDaily(metrics.realDaily)}</td>
                        <td className="font-mono">
                          {state.currentStockout
                            ? t('已缺货', 'Out')
                            : metrics.firstStockoutDate
                              ? metrics.firstStockoutDate.slice(5)
                              : t('不断货', 'None')}
                          <small>
                            {formatDays(metrics.shippingCoverageDays)}/
                            {formatDays(metrics.fullCoverageDays)}
                          </small>
                        </td>
                        <td className="text-right">
                          <div className="sku-fcr-cell-stack is-right">
                            <strong
                              className={`font-mono ${metrics.orderQuantity > 0 ? 'text-primary' : 'text-muted-foreground'}`}
                            >
                              {metrics.orderQuantity > 0
                                ? `+${formatInt(metrics.orderQuantity)}`
                                : '0'}
                            </strong>
                            {priority && <small>{td(priority)}</small>}
                          </div>
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mode === 'sku' && v9Country !== null && singleSkuRow && singleSkuCountryState && (
        <>
          {/* 补货下单计划卡 */}
          <section className="sku-fcr-section-card">
            <div className="sku-fcr-section-head">
              <strong>
                <CalendarClock size={12} className="inline mr-1" />
                {t('补货下单计划', 'Replenishment Order Plan')}
              </strong>
              <span className="font-mono">
                {td(singleSkuCountryState.orderPlan.priority)} ·{' '}
                {td(fourCountryReplenishmentTrackLabel(singleSkuRhythmTrack))}
                {isEntryTargetTooLow(singleSkuRow, v9Country)
                  ? ` · ${td(FOUR_COUNTRY_TARGET_TOO_LOW_LABEL)}`
                  : ''}
              </span>
            </div>
            {singleSkuCountryState.orderPlan.priority === '暂停' && (
              <div className="sku-fcr-note-strip is-warning">
                {tf('建议暂停下单：{reason}', 'Order Paused: {reason}', {
                  reason: td(fourCountryReplenishmentPauseReason(singleSkuCountryState)),
                })}
              </div>
            )}
            <div className="sku-fcr-plan-meta font-mono">
              <span>
                {tf('顺延损失：{qty} 双', 'Delay Lost: {qty} prs', { qty: formatInt(singleSkuCountryState.orderPlan.delayLostSales) })}
              </span>
              <span>
                {t('目标份额：', 'Target Share: ')}
                {singleSkuCountryState.skuShare === null ||
                singleSkuCountryState.skuShare === undefined
                  ? t('待确认', 'Pending')
                  : `${formatInt(singleSkuCountryState.skuShare * 100)}%`}
              </span>
              {singleSkuCountryState.rhythmMetrics?.rhythmStockoutDate && (
                <span>
                  {tf('节奏首断：{d}', 'Rhythm Out: {d}', { d: singleSkuCountryState.rhythmMetrics.rhythmStockoutDate })}
                </span>
              )}
            </div>
            {singleSkuCountryState.orderPlan.orders.length > 0 ? (
              <div className="sku-fcr-order-list">
                {singleSkuCountryState.orderPlan.orders.map((order) => (
                  <div className="sku-fcr-order-card" key={order.orderDate}>
                    <div className="sku-fcr-order-card-head">
                      <div className="sku-fcr-order-card-main font-mono">
                        <strong>{tf('{d} 下单', 'Order {d}', { d: order.orderDate })}</strong>
                        <span
                          className={`sku-fcr-order-qty-pill ${order.quantity > 0 ? 'is-positive' : 'is-zero'}`}
                        >
                          {tf('+{qty} 双', '+{qty} prs', { qty: formatInt(order.quantity) })}
                        </span>
                      </div>
                      <span className="sku-fcr-order-pool-pill font-mono">
                        {tf('余池抵扣 {qty} 双', 'Pool -{qty} prs', { qty: formatInt(order.poolDeduction) })}
                      </span>
                    </div>
                    <div className="sku-fcr-order-card-dates font-mono">
                      <span>{tf('预计 {d} 到仓', 'ETA {d}', { d: order.arrivalDate })}</span>
                      <span className="sku-fcr-order-date-sep" aria-hidden="true">·</span>
                      <span>{tf('覆盖至 {d}', 'Covers -> {d}', { d: order.windowEndDate })}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="sku-fcr-muted-box">{t('当前排期窗口无建议下单计划', 'No suggested orders in planning window')}</div>
            )}
          </section>

          {/* 缺货段 + 操作建议 */}
          <section className="sku-fcr-section-card">
            <div className="sku-fcr-section-head">
              <strong>
                <PackageCheck size={12} className="inline mr-1" />
                {t('缺货与恢复段 · 操作建议', 'Stockout Segments & Action Advice')}
              </strong>
            </div>
            {singleSkuCountryState.risk.stockoutSegments.length > 0 ? (
              <ul className="sku-fcr-segments-list font-mono">
                {singleSkuCountryState.risk.stockoutSegments.map((seg) => (
                  <li key={seg.startDate}>
                    <strong>{seg.startDate}</strong> → {seg.resumedDate || t('预测期内未恢复', 'Unrecovered in horizon')}
                    <span>
                      {tf('{days} 天 · 损失 {lost} 双', '{days}d · Lost {lost} prs', {
                        days: seg.days,
                        lost: formatInt(seg.lostSales),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sku-fcr-muted-line">
                {singleSkuCountryState.realDaily > 0
                  ? t('预测期内没有缺货段', 'No stockout segments in forecast horizon')
                  : t('无有效销量，不能据此判定库存充足', 'No valid demand; cannot confirm sufficient stock')}
              </p>
            )}
            {singleSkuCountryState.rhythmMetrics &&
              singleSkuCountryState.rhythmMetrics.rhythmStockoutSegments.length > 0 && (
                <p className="fcr-rhythm-segment-line font-mono">
                  {t('节奏轨缺段：', 'Rhythm Stockouts: ')}
                  {singleSkuCountryState.rhythmMetrics.rhythmStockoutSegments
                    .map(
                      (s) =>
                        `${s.startDate.slice(5)}→${s.resumedDate ? s.resumedDate.slice(5) : t('未恢复', 'Unrec')}(${s.days}${t('天', 'd')})`,
                    )
                    .join(t('；', '; '))}
                </p>
              )}
            <ul className="sku-fcr-advice-list">
              {fourCountryReplenishmentWarningAdvice(singleSkuRow, v9Country).map(
                (advice) => (
                  <li key={advice}>{td(advice)}</li>
                ),
              )}
            </ul>
            {singleSkuCountryState.issues.length > 0 && (
              <div className="sku-fcr-note-strip">
                <strong>{t('输入与估算提示：', 'Input & Estimation Notes: ')}</strong>
                {singleSkuCountryState.issues.map((issue) => td(issue)).join(t('；', '; '))}
              </div>
            )}
          </section>
        </>
      )}

      {/* 5. 底部：汇总整合 SkuProductionAllocationCard；单国展示出货→到仓批次表（悬停高亮曲线） */}
      {v9Country === null ? (
        <SkuProductionAllocationCard
          items={targetItems}
          countryScope={activeCountry}
          snapshotVersion={snapshotVersion || snapshot.version}
          replenishmentHref={replenishmentHref}
        />
      ) : (
        <section className="sku-fcr-section-card">
          <div className="sku-fcr-section-head">
            <strong>
              <Layers size={12} className="inline mr-1" />
              {t('生产分货批次 · 出货日 → 到仓日', 'Allocated Prod Batches · Ship → Arrival')}
            </strong>
            <span>{t('悬停批次高亮上方曲线', 'Hover row to highlight curve')}</span>
          </div>
          {singleCountryBatches.length > 0 ? (
            <div className="sku-fcr-table-scroll">
              <table className="sku-fcr-table">
                <thead>
                  <tr>
                    <th>{t('出货日', 'Ship Date')}</th>
                    <th>{t('到仓日', 'Arrival Date')}</th>
                    <th className="text-right">{t('分到数量', 'Allocated')}</th>
                    <th className="text-right">{t('距基准', 'vs Base')}</th>
                  </tr>
                </thead>
                <tbody>
                  {singleCountryBatches.map((batch) => {
                    const dayDiff = Math.round(
                      (Date.parse(batch.shipmentDate) - Date.parse(snapshot.baseDate)) /
                        86400000,
                    );
                    const isHovered = hoveredArrivalDate === batch.arrivalDate;
                    return (
                      <tr
                        key={`${batch.shipmentDate}:${batch.arrivalDate}`}
                        className={isHovered ? 'is-hovered-batch' : undefined}
                        onMouseEnter={() => handleBatchHover(batch.arrivalDate)}
                        onMouseLeave={() => handleBatchHover(null)}
                        onFocus={() => handleBatchHover(batch.arrivalDate)}
                        onBlur={() => handleBatchHover(null)}
                        tabIndex={0}
                      >
                        <td className="font-mono">
                          <strong>{batch.shipmentDate}</strong>
                          {dayDiff < 0 && (
                            <span className="sku-fcr-shipped-tag">{t('已出货', 'Shipped')}</span>
                          )}
                        </td>
                        <td className="font-mono text-primary font-semibold">
                          {batch.arrivalDate || '—'}
                        </td>
                        <td className="text-right font-mono font-semibold">
                          {formatInt(batch.quantity)}
                        </td>
                        <td className="text-right font-mono text-muted-foreground">
                          {Number.isFinite(dayDiff)
                            ? dayDiff <= 0
                              ? tf('早 {d}天', '{d}d early', { d: -dayDiff })
                              : tf('{d}天后', '+{d}d', { d: dayDiff })
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="sku-fcr-muted-box">{t('该维度在当前国家暂无分到的生产批次', 'No allocated production batches for this selection')}</div>
          )}
        </section>
      )}
    </div>
  );
};

export default SkuFourCountryReplenishmentTab;
