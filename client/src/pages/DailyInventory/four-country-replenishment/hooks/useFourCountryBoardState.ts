import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useLocale } from '@/i18n';
import {
  REPLENISHMENT_V9_COUNTRIES,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import type { SortOrder } from '@/components/business-ui/SpuFilterPopovers/types';
import { useKeepAliveFocusConsumer } from '../../SkuFocusContext';
import type { CountryScope, Item } from '../../types';
import type {
  FourCountryReplenishmentBoardTab,
  FourCountryReplenishmentEntry,
  FourCountryReplenishmentPageFilters,
  FourCountryReplenishmentPlanSubView,
  FourCountryReplenishmentShortMode,
  FourCountryReplenishmentTableGranularity,
  FourCountryReplenishmentV10CountryScope,
} from '../types';
import {
  FOUR_COUNTRY_REPLENISHMENT_DEFAULT_FILTERS,
  FOUR_COUNTRY_SECONDARY_TIERS,
  buildFourCountryReplenishmentColorTableRows,
  buildFourCountryReplenishmentShortViews,
  buildFourCountryReplenishmentStyleTableRows,
  buildFourCountryReplenishmentStyleViews,
  computeControlTowerKpis,
  computeFacetCounts,
  countFourCountryReplenishmentTabs,
  fourCountryReplenishmentIsShortEntry,
  parseFourCountryReplenishmentDeepLinkParams,
  resolveFourCountryReplenishmentDeepLink,
  selectFourCountryReplenishmentEntries,
  sortFourCountryReplenishmentStyles,
} from '../utils/board-selectors';
import { exportFourCountryReplenishmentWorkbook } from '../utils/export-workbook';
import { FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS } from '@shared/four-country-replenishment-board';
import { countFourCountryReplenishmentActionWarnings } from '@shared/four-country-replenishment-board-presentation';

export const COUNTRY_FOR_SCOPE: Record<FourCountryReplenishmentV10CountryScope, ReplenishmentV9CountryCode> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
};

export const CARD_BATCH_SIZE = 48;
export const SHORT_BATCH_SIZE = 30;
export const FIRST_FOLD_DEFER_THRESHOLD = 8;

export const entryKeyOf = (entry: FourCountryReplenishmentEntry) => `${entry.row.sku}|${entry.country}`;

export function useFourCountryBoardState({
  snapshot,
  items,
  countryScope,
  isActive = true,
}: {
  snapshot: FourCountryReplenishmentSnapshot;
  items: readonly Item[];
  countryScope: Exclude<CountryScope, 'vietnam'>;
  isActive?: boolean;
}) {
  const { t } = useLocale();
  const [view, setView] = useState<FourCountryReplenishmentBoardTab>('cards');
  const [planSubView, setPlanSubView] = useState<FourCountryReplenishmentPlanSubView>('allocation');
  const [filters, setFilters] = useState<FourCountryReplenishmentPageFilters>(
    FOUR_COUNTRY_REPLENISHMENT_DEFAULT_FILTERS,
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  // 跨 Tab 持久的 4 国快捷胶囊状态（仅当顶栏处于「汇总」模式时生效）
  const [localCountry, setLocalCountry] = useState<ReplenishmentV9CountryCode | 'all'>('all');
  const deferredSearch = useDeferredValue(filters.search);

  const [selectedStyle, setSelectedStyle] = useState<string>();
  const [selectedInitialColor, setSelectedInitialColor] = useState<string | null>(null);
  const [selectedInitialCountry, setSelectedInitialCountry] = useState<
    ReplenishmentV9CountryCode | 'all'
  >();
  const [selectedInitialSku, setSelectedInitialSku] = useState<string>();
  const [selectedSku, setSelectedSku] = useState<string>();
  const [tableGranularity, setTableGranularity] =
    useState<FourCountryReplenishmentTableGranularity>('sku');
  const styleTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [shortMode, setShortMode] = useState<FourCountryReplenishmentShortMode>('peak');
  const [poolMode, setPoolMode] = useState('left');
  const [newMode, setNewMode] = useState('all');
  const [visibleCardCount, setVisibleCardCount] = useState(CARD_BATCH_SIZE);
  const [visibleShortCount, setVisibleShortCount] = useState(SHORT_BATCH_SIZE);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [includeSimulationExport, setIncludeSimulationExport] = useState(false);

  const openStyleDetail = useCallback(
    (
      styleCode: string,
      options?: {
        country?: ReplenishmentV9CountryCode | 'all';
        color?: string | null;
        sku?: string;
        trigger?: HTMLButtonElement | null;
      },
    ) => {
      if (options?.trigger !== undefined) {
        styleTriggerRef.current = options.trigger;
      }
      setSelectedStyle(styleCode);
      setSelectedInitialColor(options?.color ?? null);
      setSelectedInitialCountry(options?.country);
      setSelectedInitialSku(options?.sku);
      setSelectedSku(undefined);
    },
    [],
  );

  const countries = useMemo(
    () =>
      countryScope === 'summary'
        ? localCountry === 'all'
          ? [...REPLENISHMENT_V9_COUNTRIES]
          : [localCountry]
        : [COUNTRY_FOR_SCOPE[countryScope]],
    [countryScope, localCountry],
  );

  const globalRows = useMemo(() => {
    const allowed = new Set(items.map((item) => String(item.cells.skuCode ?? '').trim().toUpperCase()));
    return (snapshot?.rows ?? []).filter((row) => allowed.has(row.sku));
  }, [items, snapshot]);

  const rows = useMemo(
    () => globalRows.filter((row) => row.newProductSource !== '池外新品'),
    [globalRows],
  );

  // 修复 short Tab 置回默认筛选 Bug，同时在 warnings 等全部 Tab 保留搜索、定位、V10 快筛能力
  const effectiveFilters = useMemo<FourCountryReplenishmentPageFilters>(
    () => ({
      ...filters,
      search: deferredSearch,
      warning: view === 'warnings' ? filters.warning : 'all',
    }),
    [filters, deferredSearch, view],
  );

  const entries = useMemo(
    () => (snapshot ? selectFourCountryReplenishmentEntries(snapshot, rows, countries, effectiveFilters) : []),
    [snapshot, rows, countries, effectiveFilters],
  );

  const firstOrderBySku = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      const sku = String(item.cells.skuCode ?? '').trim().toUpperCase();
      const raw = item.cells.firstOrderDate;
      if (!sku || raw === undefined || raw === null) continue;
      const norm = String(raw).trim();
      if (!norm || norm === '-' || norm === '—' || norm === '未标注') continue;
      const existing = map.get(sku);
      if (!existing) {
        map.set(sku, norm);
      } else {
        const tsNew = Date.parse(norm.replace(/[./]/g, '-'));
        const tsOld = Date.parse(existing.replace(/[./]/g, '-'));
        if (!Number.isNaN(tsNew) && (!Number.isNaN(tsOld) ? tsNew < tsOld : true)) {
          map.set(sku, norm);
        }
      }
    }
    return map;
  }, [items]);

  const styles = useMemo(
    () =>
      snapshot
        ? sortFourCountryReplenishmentStyles(
            buildFourCountryReplenishmentStyleViews(snapshot, entries),
            filters.sort,
            sortOrder,
            firstOrderBySku,
          )
        : [],
    [snapshot, entries, filters.sort, sortOrder, firstOrderBySku],
  );

  const uniqueRows = useMemo(
    () => [...new Map(entries.map(({ row }) => [row.sku, row])).values()],
    [entries],
  );

  // 性能优化 #1：单遍 O(N) 刻面计数
  const facetCounts = useMemo(
    () =>
      snapshot
        ? computeFacetCounts(snapshot, rows, countries, effectiveFilters, countries)
        : {
            tiers: new Map<string, number>(),
            groups: new Map<string, number>(),
            statuses: new Map<string, number>(),
            warnings: new Map<string, number>(),
            targetTooLow: 0,
            waterfallDanger: 0,
            currentStockout: 0,
          },
    [snapshot, rows, countries, effectiveFilters],
  );

  const controlTowerKpis = useMemo(
    () => computeControlTowerKpis(styles, uniqueRows, entries),
    [styles, uniqueRows, entries],
  );

  // 性能优化 #3：非活跃 Tab 惰性计算
  const warningEntries = useMemo(() => {
    if (view !== 'warnings') return [];
    const warningRankMap = new Map<string, number>();
    const rankOf = (entry: FourCountryReplenishmentEntry) => {
      const k = entryKeyOf(entry);
      const cached = warningRankMap.get(k);
      if (cached !== undefined) return cached;
      let minIdx = 20;
      for (let i = 0; i < FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS.length; i += 1) {
        const wf = FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS[i];
        const state = entry.row.countries[entry.country];
        if (
          (wf === '30天内断货' && state.risk.warnings.includes('SKU断货')) ||
          (wf === '断货(30天外·仅提示)' && Boolean(state.risk.farStockoutDate)) ||
          (wf === '特殊情况' && state.risk.status === 'HOLD') ||
          (wf === '待复核' && state.risk.status === 'REVIEW_REQUIRED') ||
          state.risk.warnings.includes(wf as never)
        ) {
          minIdx = i;
          break;
        }
      }
      warningRankMap.set(k, minIdx);
      return minIdx;
    };

    return entries
      .filter(({ row, country }) => {
        const state = row.countries[country];
        return (
          state.risk.warnings.length > 0 ||
          Boolean(state.risk.farStockoutDate) ||
          state.risk.status === 'HOLD' ||
          state.risk.status === 'REVIEW_REQUIRED'
        );
      })
      .sort(
        (a, b) =>
          rankOf(a) - rankOf(b) ||
          (a.row.countries[a.country].risk.firstStockoutDate ?? '9999').localeCompare(
            b.row.countries[b.country].risk.firstStockoutDate ?? '9999',
          ),
      );
  }, [entries, view]);

  const warningActionCount = useMemo(
    () =>
      view === 'warnings'
        ? warningEntries.reduce(
            (sum, { row, country }) => sum + countFourCountryReplenishmentActionWarnings(row, country),
            0,
          )
        : 0,
    [view, warningEntries],
  );

  const shortEntries = useMemo(
    () => (view === 'short' ? entries.filter((entry) => fourCountryReplenishmentIsShortEntry(entry, shortMode)) : []),
    [entries, shortMode, view],
  );

  const shortStyles = useMemo(
    () => (view === 'short' ? buildFourCountryReplenishmentShortViews(snapshot, shortEntries) : []),
    [snapshot, shortEntries, view],
  );

  const poolRows = useMemo(() => {
    if (view !== 'pool') return [];
    return uniqueRows
      .filter(
        (row) =>
          !row.newProduct &&
          row.production.totalQuantity > 0 &&
          (poolMode === 'all' ||
            (poolMode === 'left' ? row.production.unallocatedQuantity > 0 : row.poolReason === poolMode)),
      )
      .sort((a, b) => b.production.unallocatedQuantity - a.production.unallocatedQuantity);
  }, [uniqueRows, poolMode, view]);

  const shipments = useMemo(() => {
    if (view !== 'new') return [];
    const newEntries = selectFourCountryReplenishmentEntries(snapshot, globalRows, countries, effectiveFilters);
    const allowed = new Set(newEntries.map(({ row }) => row.sku));
    return (snapshot?.board?.newShipments ?? []).filter(
      (row) =>
        allowed.has(row.sku) &&
        (newMode === 'all' || (newMode === 'overdue' ? row.overdue : row.source === newMode)),
    );
  }, [snapshot, globalRows, countries, effectiveFilters, newMode, view]);

  // 性能优化 #3：用 Set 替代 .some()，彻底消除 O(N*M) 嵌套扫描
  const displayedEntries = useMemo(() => {
    if (view === 'warnings') return warningEntries;
    if (view === 'short') return shortEntries;
    if (view === 'pool') {
      const poolSkuSet = new Set(poolRows.map((row) => row.sku));
      return entries.filter((entry) => poolSkuSet.has(entry.row.sku));
    }
    if (view === 'new') {
      const newEntries = selectFourCountryReplenishmentEntries(snapshot, globalRows, countries, effectiveFilters);
      const shipmentSkuSet = new Set(shipments.map((row) => row.sku));
      return newEntries.filter((entry) => shipmentSkuSet.has(entry.row.sku));
    }
    return entries;
  }, [view, warningEntries, shortEntries, poolRows, entries, snapshot, globalRows, countries, effectiveFilters, shipments]);

  const countByTab = useMemo(
    () =>
      countFourCountryReplenishmentTabs(
        snapshot,
        globalRows,
        countryScope === 'summary' ? REPLENISHMENT_V9_COUNTRIES : [COUNTRY_FOR_SCOPE[countryScope]],
      ),
    [snapshot, globalRows, countryScope],
  );

  const activeTableEntries = view === 'warnings' ? warningEntries : entries;
  const isGranularTableView = view === 'warnings' || view === 'plan';

  const granularityCounts = useMemo(() => {
    if (!isGranularTableView) return { style: 0, color: 0, sku: 0 };
    const styleCountrySet = new Set<string>();
    const colorCountrySet = new Set<string>();
    for (const { row, country } of activeTableEntries) {
      styleCountrySet.add(`${row.styleCode}|${country}`);
      colorCountrySet.add(`${row.styleCode}|${row.color}|${country}`);
    }
    return {
      style: styleCountrySet.size,
      color: colorCountrySet.size,
      sku: activeTableEntries.length,
    };
  }, [isGranularTableView, activeTableEntries]);

  const styleTableRows = useMemo(
    () =>
      isGranularTableView && tableGranularity === 'style'
        ? buildFourCountryReplenishmentStyleTableRows(snapshot, activeTableEntries)
        : [],
    [isGranularTableView, tableGranularity, snapshot, activeTableEntries],
  );

  const colorTableRows = useMemo(
    () =>
      isGranularTableView && tableGranularity === 'color'
        ? buildFourCountryReplenishmentColorTableRows(snapshot, activeTableEntries)
        : [],
    [isGranularTableView, tableGranularity, snapshot, activeTableEntries],
  );

  useEffect(() => {
    setVisibleCardCount(CARD_BATCH_SIZE);
  }, [
    snapshot.version,
    countryScope,
    localCountry,
    filters.tier,
    filters.group,
    filters.status,
    filters.targetTooLowOnly,
    filters.waterfallDangerOnly,
    filters.currentStockoutOnly,
    deferredSearch,
    filters.sort,
    sortOrder,
  ]);

  useEffect(() => {
    setVisibleShortCount(SHORT_BATCH_SIZE);
  }, [snapshot.version, countryScope, localCountry, shortMode, view, deferredSearch, filters.tier]);

  const renderedCardStyles = useMemo(
    () => styles.slice(0, visibleCardCount),
    [styles, visibleCardCount],
  );

  const renderedShortStyles = useMemo(
    () => shortStyles.slice(0, visibleShortCount),
    [shortStyles, visibleShortCount],
  );

  const recordCount =
    view === 'new'
      ? shipments.length
      : view === 'short'
        ? shortStyles.length
        : view === 'cards'
          ? styles.length
          : view === 'pool'
            ? poolRows.length
            : isGranularTableView
              ? tableGranularity === 'style'
                ? granularityCounts.style
                : tableGranularity === 'color'
                  ? granularityCounts.color
                  : granularityCounts.sku
              : entries.length;

  const changeFilter = useCallback(
    <K extends keyof FourCountryReplenishmentPageFilters>(
      key: K,
      value: FourCountryReplenishmentPageFilters[K],
    ) => {
      setFilters((previous) => ({ ...previous, [key]: value }));
      setSelectedSku(undefined);
      setSelectedStyle(undefined);
      setSelectedInitialColor(null);
      setSelectedInitialCountry(undefined);
      setSelectedInitialSku(undefined);
    },
    [],
  );

  const toggleBooleanFilter = useCallback(
    (key: 'targetTooLowOnly' | 'waterfallDangerOnly' | 'currentStockoutOnly') => {
      setFilters((previous) => ({ ...previous, [key]: !previous[key] }));
    },
    [],
  );

  const [searchParams] = useSearchParams();
  const deepLinkParams = useMemo(() => parseFourCountryReplenishmentDeepLinkParams(searchParams), [searchParams]);
  const queryTarget =
    deepLinkParams.style ||
    deepLinkParams.spu ||
    deepLinkParams.sku ||
    deepLinkParams.search ||
    '';
  const navigationKey: string = useLocation().key;

  const applySearchTarget = useCallback((target: string) => {
    if (!target) return;
    setFilters({
      ...FOUR_COUNTRY_REPLENISHMENT_DEFAULT_FILTERS,
      search: target,
    });
    setSelectedSku(undefined);
    setSelectedStyle(undefined);
    setSelectedInitialColor(null);
    setSelectedInitialCountry(undefined);
    setSelectedInitialSku(undefined);
    setView('cards');
  }, []);

  const lastHandledDeepLinkRef = useRef<string>('');
  useEffect(() => {
    const rawSearch = searchParams.toString();
    if (!rawSearch) return;
    const signature = `${navigationKey}:${rawSearch}:${snapshot.version}`;
    if (lastHandledDeepLinkRef.current === signature) return;
    lastHandledDeepLinkRef.current = signature;

    if (queryTarget) {
      setFilters({
        ...FOUR_COUNTRY_REPLENISHMENT_DEFAULT_FILTERS,
        search: queryTarget,
      });
      setView('cards');
    }

    if (deepLinkParams.openDetail) {
      const resolved = resolveFourCountryReplenishmentDeepLink(snapshot, deepLinkParams);
      if (resolved) {
        if ('styleCode' in resolved) {
          setSelectedStyle(resolved.styleCode);
          setSelectedInitialColor(resolved.color ?? null);
          setSelectedInitialCountry(resolved.country);
          setSelectedInitialSku(undefined);
          setSelectedSku(undefined);
          return;
        }
        if ('row' in resolved) {
          setSelectedSku(`${resolved.row.sku}|${resolved.country}`);
          setSelectedStyle(undefined);
          setSelectedInitialColor(null);
          setSelectedInitialCountry(undefined);
          setSelectedInitialSku(undefined);
          return;
        }
      }
    }
  }, [searchParams, navigationKey, snapshot, queryTarget, deepLinkParams]);

  useKeepAliveFocusConsumer({
    isActive,
    navigation: {
      key: navigationKey,
      target: deepLinkParams.openDetail ? '' : queryTarget,
      onTarget: applySearchTarget,
    },
    onFocus: useCallback(
      (focusedSku: Item) => {
        const target: string = String(
          focusedSku.cells?.appSpu ||
            String(focusedSku.cells?.spuCode || '').split('-')[0] ||
            focusedSku.cells?.spuCode ||
            focusedSku.cells?.skuCode ||
            focusedSku.id ||
            '',
        ).trim();
        applySearchTarget(target);
      },
      [applySearchTarget],
    ),
  });

  const deepStyleView = useMemo(() => {
    if (!selectedStyle || styles.some((style) => style.styleCode === selectedStyle)) return undefined;
    const styleRows = (snapshot.rows ?? []).filter((row) => row.styleCode === selectedStyle);
    if (!styleRows.length) return undefined;
    return buildFourCountryReplenishmentStyleViews(
      snapshot,
      styleRows.flatMap((row) =>
        REPLENISHMENT_V9_COUNTRIES.filter((country) => row.countries[country]).map((country) => ({
          row,
          country,
        })),
      ),
    )[0];
  }, [snapshot, selectedStyle, styles]);

  const selectedStyleView = styles.find((style) => style.styleCode === selectedStyle) ?? deepStyleView;

  const skuDetail = useMemo(() => {
    if (!selectedSku) return undefined;
    const matched = displayedEntries.find((entry) => entryKeyOf(entry) === selectedSku);
    if (matched) return matched;
    const [sku, country] = selectedSku.split('|');
    const row = (snapshot.rows ?? []).find((item) => item.sku === sku);
    return row && country && row.countries[country as ReplenishmentV9CountryCode]
      ? { row, country: country as ReplenishmentV9CountryCode }
      : undefined;
  }, [displayedEntries, selectedSku, snapshot]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.search.trim()) count += 1;
    if (filters.tier !== 'all') count += 1;
    if (filters.group !== 'all') count += 1;
    if (filters.status !== 'all') count += 1;
    if (filters.warning !== 'all' && view === 'warnings') count += 1;
    if (localCountry !== 'all') count += 1;
    if (filters.sort !== 'lost') count += 1;
    if (filters.targetTooLowOnly) count += 1;
    if (filters.waterfallDangerOnly) count += 1;
    if (filters.currentStockoutOnly) count += 1;
    if (view === 'new' && newMode !== 'all') count += 1;
    if (view === 'pool' && poolMode !== 'left') count += 1;
    if (view === 'short' && shortMode !== 'peak') count += 1;
    return count;
  }, [filters, localCountry, view, newMode, poolMode, shortMode]);

  const hasAdvancedActive = useMemo(
    () =>
      filters.group !== 'all' ||
      (FOUR_COUNTRY_SECONDARY_TIERS as readonly string[]).includes(filters.tier) ||
      Boolean(filters.targetTooLowOnly || filters.waterfallDangerOnly),
    [filters.group, filters.tier, filters.targetTooLowOnly, filters.waterfallDangerOnly],
  );

  const resetFilters = useCallback(() => {
    setFilters(FOUR_COUNTRY_REPLENISHMENT_DEFAULT_FILTERS);
    setLocalCountry('all');
    setSelectedStyle(undefined);
    setSelectedSku(undefined);
    setSelectedInitialColor(null);
    setSelectedInitialCountry(undefined);
    setSelectedInitialSku(undefined);
    setPoolMode('left');
    setNewMode('all');
    setShortMode('peak');
  }, []);

  const exportData = useCallback(
    async (overrideIncludeSim?: boolean) => {
      if (!snapshot) return;
      const includeSim = overrideIncludeSim ?? includeSimulationExport;
      setExporting(true);
      try {
        await exportFourCountryReplenishmentWorkbook(snapshot, displayedEntries, {
          shipments: view === 'new' ? shipments : undefined,
          countries,
          includeSimulation: includeSim,
        });
        toast.success(
          includeSim
            ? t('已按当前筛选导出完整 9 页签（含逐日库存模拟）', 'Exported full 9-sheet workbook (with daily simulation)')
            : t('已按当前筛选导出 V10 补货结果（8 页签，快速模式）', 'Exported V10 replenishment results (8 sheets, fast mode)'),
        );
      } catch {
        toast.error(t('补货结果导出失败，请重试', 'Failed to export replenishment workbook. Please retry.'));
      } finally {
        setExporting(false);
      }
    },
    [snapshot, includeSimulationExport, displayedEntries, view, shipments, countries, t],
  );

  return {
    view,
    setView,
    planSubView,
    setPlanSubView,
    filters,
    changeFilter,
    toggleBooleanFilter,
    sortOrder,
    setSortOrder,
    localCountry,
    setLocalCountry,
    countries,
    globalRows,
    rows,
    entries,
    styles,
    uniqueRows,
    facetCounts,
    controlTowerKpis,
    warningEntries,
    warningActionCount,
    shortEntries,
    shortStyles,
    poolRows,
    shipments,
    displayedEntries,
    countByTab,
    activeTableEntries,
    granularityCounts,
    styleTableRows,
    colorTableRows,
    tableGranularity,
    setTableGranularity,
    shortMode,
    setShortMode,
    poolMode,
    setPoolMode,
    newMode,
    setNewMode,
    visibleCardCount,
    setVisibleCardCount,
    visibleShortCount,
    setVisibleShortCount,
    renderedCardStyles,
    renderedShortStyles,
    recordCount,
    advancedOpen,
    setAdvancedOpen,
    activeFilterCount,
    hasAdvancedActive,
    resetFilters,
    exporting,
    includeSimulationExport,
    setIncludeSimulationExport,
    exportData,
    selectedStyleView,
    selectedInitialColor,
    selectedInitialCountry,
    selectedInitialSku,
    styleTriggerRef,
    openStyleDetail,
    closeStyleDetail: useCallback(() => {
      setSelectedStyle(undefined);
      setSelectedInitialColor(null);
      setSelectedInitialCountry(undefined);
      setSelectedInitialSku(undefined);
    }, []),
    skuDetail,
    setSelectedSku,
  };
}
