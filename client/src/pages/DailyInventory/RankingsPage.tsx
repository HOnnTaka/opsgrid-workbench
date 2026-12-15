import {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ClipboardCheck } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  normalizeProductPositionTier,
  type DecisionRowV2,
} from '@shared/daily-inventory-v2';
import {
  OperationalPage,
  OperationalPageHeader,
  OperationalPanel,
} from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import type { SkuDecisionDockTarget } from '@/components/business-ui/SkuDecisionDock/types';
import {
  createBatchMatcher,
  type BatchSearchMatchMode,
  type BatchSearchValue,
} from '@/components/business-ui/batch-search-popover';
import type {
  CategoryStatItem,
  PositionOptionItem,
  SimpleSelectOptionItem,
  SortOptionItem,
  SortOrder,
} from '@/components/business-ui/SpuFilterPopovers';
import {
  resolveV9CellDecision,
  type V9CellDecision,
  type V9DecisionScope,
} from '@shared/four-country-replenishment-wide-fields';
import {
  decisionAlertPriority,
  decisionAlertsForScope,
  decisionCountryCodeForScope,
  isV9DecisionRiskEntry,
  v9DecisionPriority,
} from './decision-alerts';
import { normalizeProductPosition } from './sku-country-comparison-types';
import { SnapshotFreshness } from './SnapshotFreshness';
import { useSkuFocus } from './SkuFocusContext';
import type { CountryScope, DataFreshness, Item, Summary } from './types';
import { useLocale } from '@/i18n';
import { RankingsKpiStrip } from './rankings/RankingsKpiStrip';
import {
  RankingsToolbar,
  type RankingsAlertFilter,
  type RankingsSortKey,
  type RankingsTab,
} from './rankings/RankingsToolbar';
import {
  MaintenanceContextMenu,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import {
  RankingsVirtualTable,
  type RankingsRiskEntry,
  type RankingsRowContextMenuPayload,
  type RankingsTiedEntry,
} from './rankings/RankingsVirtualTable';
import { buildRankingsContextMenuTarget } from './rankings/rankings-context-menu';
import './rankings-page.css';

const REPLENISHMENT_WORKFLOW_ROUTE = '/planning/replenishment-workflow';

const LazySkuDecisionDock = lazy(
  () => import('../../components/business-ui/SkuDecisionDock'),
);

const POSITION_ORDER = ['T0', 'T1', 'T2', '新品', '礼品', '淘汰'] as const;

const numVal = (item: Item, key?: string): number => {
  if (!key) return 0;
  const parsed = Number(item.cells[key] || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const textVal = (item: Item, key?: string): string => {
  if (!key) return '';
  const raw = item.cells[key];
  return raw === undefined || raw === null ? '' : String(raw).trim();
};

const cleanDateText = (raw: string | null | undefined): string => {
  const text = String(raw || '').trim();
  if (!text || text === '-' || text === '—' || text === '未标注') return '';
  return text;
};

function resolveItemImageUrl(item: Item): string {
  const candidates = [
    'image',
    'colorImage',
    'skuImage',
    'imageUrl',
    'spuImage',
    'img',
  ];
  for (const key of candidates) {
    const raw = item.cells ? item.cells[key] : (item as unknown as Record<string, unknown>)?.[key];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (
      raw &&
      typeof raw === 'object' &&
      typeof (raw as { url?: unknown }).url === 'string' &&
      String((raw as { url: string }).url).trim()
    ) {
      return String((raw as { url: string }).url).trim();
    }
  }
  return '';
}

function buildItemImageLookup(items: Item[]): {
  spuImageMap: Map<string, string>;
  spuColorImageMap: Map<string, string>;
} {
  const spuImageMap = new Map<string, string>();
  const spuColorImageMap = new Map<string, string>();

  for (const item of items) {
    const img = resolveItemImageUrl(item);
    if (!img) continue;
    const spu = (
      textVal(item, 'appSpu') ||
      textVal(item, 'spuCode') ||
      textVal(item, 'spu')
    ).toUpperCase();
    const color = textVal(item, 'color').toUpperCase();
    if (spu && !spuImageMap.has(spu)) {
      spuImageMap.set(spu, img);
    }
    if (spu && color) {
      const spuColorKey = `${spu}|${color}`;
      if (!spuColorImageMap.has(spuColorKey)) {
        spuColorImageMap.set(spuColorKey, img);
      }
    }
  }

  return { spuImageMap, spuColorImageMap };
}

function resolveEntrySpuPosition(
  row: Item,
  countryScope: CountryScope,
  decisionRow?: DecisionRowV2,
): string {
  const scopeFields = INVENTORY_SCOPE_FIELDS[countryScope];
  if (countryScope !== 'summary') {
    const countryCode = decisionCountryCodeForScope(countryScope);
    const decisionPos = countryCode
      ? decisionRow?.countries.find((c) => c.countryCode === countryCode)
          ?.productPosition?.spuPosition
      : undefined;
    const raw =
      textVal(row, scopeFields.spuPosition) ||
      decisionPos ||
      textVal(row, scopeFields.productPosition);
    return normalizeProductPosition(raw);
  }

  const orderedScopes: Exclude<CountryScope, 'summary'>[] = [
    'thai',
    'philippines',
    'indonesia',
    'malaysia',
    'vietnam',
  ];
  for (const sc of orderedScopes) {
    const fields = INVENTORY_SCOPE_FIELDS[sc];
    const candidate = normalizeProductPosition(
      textVal(row, fields.spuPosition) || textVal(row, fields.productPosition),
    );
    if (candidate !== '-') return candidate;
  }
  if (decisionRow) {
    for (const country of decisionRow.countries) {
      const candidate = normalizeProductPosition(
        country.productPosition?.spuPosition || country.productPosition?.value,
      );
      if (candidate !== '-') return candidate;
    }
  }
  return '-';
}

function matchesPositionFilter(position: string, selected: readonly string[]): boolean {
  if (selected.length === 0) return true;
  if (selected.includes(position)) return true;
  if (position === '-') return selected.includes('-');
  const tier = normalizeProductPositionTier(position);
  return selected.includes(tier);
}

export type RankingsPageProps = {
  rows: Item[];
  summary?: Summary;
  freshness?: DataFreshness | null;
  countryScope: CountryScope;
  decisionRowsByLegacyId?: ReadonlyMap<string, DecisionRowV2>;
  isActive?: boolean;
};

export default function RankingsPage({
  rows,
  summary,
  freshness,
  countryScope,
  decisionRowsByLegacyId,
  isActive = true,
}: RankingsPageProps) {
  const { locale, t, tf, td, tc, nf } = useLocale();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { openSpuHierarchy } = useSkuFocus();

  const activeTab: RankingsTab =
    searchParams.get('tab') === 'tied' ? 'tied' : 'risk';

  const handleTabChange = useCallback(
    (nextTab: string) => {
      const normalized: RankingsTab = nextTab === 'tied' ? 'tied' : 'risk';
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', normalized);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const [activeBatchCount, setActiveBatchCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    axiosForBackend
      .get('/api/replenishment-workflow/batches', {
        params: { limit: 5 },
        signal: controller.signal,
        timeout: 5000,
      })
      .then((response) => {
        if (controller.signal.aborted) return;
        const payload = response.data as unknown;
        const list = Array.isArray(payload)
          ? payload
          : Array.isArray((payload as { items?: unknown[] })?.items)
            ? (payload as { items: unknown[] }).items
            : Array.isArray((payload as { data?: unknown[] })?.data)
              ? (payload as { data: unknown[] }).data
              : Array.isArray((payload as { batches?: unknown[] })?.batches)
                ? (payload as { batches: unknown[] }).batches
                : [];
        const count = list.filter(
          (entry) =>
            entry &&
            typeof entry === 'object' &&
            (entry as { status?: string }).status !== 'archived',
        ).length;
        setActiveBatchCount(count);
      })
      .catch(() => {
        // 静默忽略未部署或请求异常
      });
    return () => controller.abort();
  }, []);

  const [keyword, setKeyword] = useState('');
  const [batchTokens, setBatchTokens] = useState<string[]>([]);
  const [batchMode, setBatchMode] = useState<BatchSearchMatchMode>('exact');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedPositions, setSelectedPositions] = useState<string[]>([]);
  const [alertFilter, setAlertFilter] = useState<RankingsAlertFilter>('all');
  const [riskSortKey, setRiskSortKey] = useState<RankingsSortKey>('priority');
  const [riskSortOrder, setRiskSortOrder] = useState<SortOrder>('desc');
  const [tiedSortKey, setTiedSortKey] = useState<RankingsSortKey>('tiedValue');
  const [tiedSortOrder, setTiedSortOrder] = useState<SortOrder>('desc');
  const [dockItem, setDockItem] = useState<Item | null>(null);
  const [contextMenuState, setContextMenuState] = useState<{
    rowId: string;
    mode: RankingsTab;
    x: number;
    y: number;
    previewTitle: string;
    openImagePreview: (src: string, title?: string) => void;
  } | null>(null);

  useEffect(() => {
    if (!isActive) {
      setContextMenuState(null);
    }
  }, [isActive]);

  useEffect(() => {
    setContextMenuState(null);
  }, [activeTab, countryScope]);

  const deferredKeyword = useDeferredValue(keyword);
  const deferredBatchTokens = useDeferredValue(batchTokens);

  const scopeFields = INVENTORY_SCOPE_FIELDS[countryScope];
  const isCountryScoped = countryScope !== 'summary';
  const countryCode = decisionCountryCodeForScope(countryScope);

  const imageLookup = useMemo(() => buildItemImageLookup(rows), [rows]);

  const resolveImageForRow = useCallback(
    (row: Item, decisionRow?: DecisionRowV2): string => {
      const direct = resolveItemImageUrl(row);
      if (direct) return direct;
      const decisionUrl = String(decisionRow?.identity.imageUrl || '').trim();
      if (decisionUrl) return decisionUrl;
      const spu = (
        textVal(row, 'appSpu') ||
        textVal(row, 'spuCode') ||
        textVal(row, 'spu')
      ).toUpperCase();
      const color = textVal(row, 'color').toUpperCase();
      if (spu && color) {
        const spuColorHit = imageLookup.spuColorImageMap.get(`${spu}|${color}`);
        if (spuColorHit) return spuColorHit;
      }
      if (spu) {
        const spuHit = imageLookup.spuImageMap.get(spu);
        if (spuHit) return spuHit;
      }
      return '';
    },
    [imageLookup],
  );

  const v9Scope = countryScope as V9DecisionScope;

  const scopedRows = useMemo(
    () =>
      rows.filter((row) => {
        if (!isCountryScoped) return true;
        const v9 = resolveV9CellDecision(row.cells, v9Scope);
        if (v9.ready && v9.orderQuantity > 0) return true;
        return [
          scopeFields.available,
          scopeFields.sales30d,
          scopeFields.reorderQuantity,
        ].some((key) => numVal(row, key) !== 0);
      }),
    [rows, isCountryScoped, scopeFields, v9Scope],
  );

  type RankingsV9RiskEntry = RankingsRiskEntry & {
    v9Decision?: V9CellDecision;
    hasDataQualityIssue?: boolean;
  };

  const riskRows = useMemo<RankingsV9RiskEntry[]>(() => {
    if (countryScope === 'vietnam') return [];
    return rows
      .flatMap((row): RankingsV9RiskEntry[] => {
        const decisionRow = decisionRowsByLegacyId?.get(row.id);
        const spuCode =
          textVal(row, 'appSpu') ||
          textVal(row, 'spuCode') ||
          textVal(row, 'spu') ||
          String(decisionRow?.identity.spu || '');
        const skuCode =
          textVal(row, 'skuCode') ||
          textVal(row, 'sku') ||
          String(decisionRow?.identity.sku || '');
        const color = textVal(row, 'color') || String(decisionRow?.identity.color || '');
        const size = textVal(row, 'size') || String(decisionRow?.identity.size || '');
        const category =
          textVal(row, 'category') ||
          String(decisionRow?.identity.category || '未分类');
        const leafCategory = category.split('/').pop()?.trim() || '未分类';
        const position = resolveEntrySpuPosition(row, countryScope, decisionRow);
        const imageUrl = resolveImageForRow(row, decisionRow);

        const v9 = resolveV9CellDecision(row.cells, v9Scope);
        if (v9.ready) {
          if (!isV9DecisionRiskEntry(v9)) return [];
          const warningTokens = [
            v9.currentStockout ? '当前缺货' : '',
            ...v9.warnings,
          ].filter(Boolean);
          const inventoryStatus =
            warningTokens.length > 1
              ? warningTokens.slice(0, 2).join(' · ')
              : v9.shortStatus;
          const scopedDecisionAlerts = decisionRow
            ? decisionAlertsForScope(decisionRow.alerts, countryScope)
            : [];
          const hasDataQualityIssue =
            v9.riskStatus === 'REVIEW_REQUIRED' ||
            scopedDecisionAlerts.some((alert) => alert.category === 'data-quality');

          return [
            {
              row,
              skuCode,
              spuCode,
              color,
              size,
              category,
              leafCategory,
              position,
              imageUrl,
              alerts: [],
              order: v9.orderQuantity,
              rank: v9DecisionPriority(v9),
              available: numVal(row, scopeFields.available),
              overseasTransit: numVal(row, scopeFields.overseasTransit),
              productionTransit: numVal(row, scopeFields.productionTransit),
              sales30d: numVal(row, scopeFields.sales30d),
              inventoryStatus,
              stockoutDate: cleanDateText(v9.firstStockoutDate),
              v9Decision: v9,
              hasDataQualityIssue,
            },
          ];
        }

        if (decisionRow) {
          const alerts = decisionAlertsForScope(decisionRow.alerts, countryScope);
          if (alerts.length === 0) return [];
          const scopedCountry = countryCode
            ? decisionRow.countries.find((country) => country.countryCode === countryCode)
            : undefined;
          const order =
            scopedCountry?.suggestions.stockSalesReorder ??
            decisionRow.suggestions.stockSalesReorder;
          const stockoutDate = cleanDateText(
            (countryScope === 'summary'
              ? decisionRow.summary.stockoutDate
              : scopedCountry?.metrics.stockoutDate) ||
              textVal(row, scopeFields.stockoutDate),
          );
          const inventoryStatus =
            (countryScope === 'summary'
              ? decisionRow.summary.inventoryStatus
              : scopedCountry?.metrics.inventoryStatus) ||
            textVal(row, scopeFields.inventoryStatus) ||
            '预警';

          return [
            {
              row,
              skuCode,
              spuCode,
              color,
              size,
              category,
              leafCategory,
              position,
              imageUrl,
              alerts,
              order,
              rank: decisionAlertPriority(alerts),
              available: numVal(row, scopeFields.available),
              overseasTransit: numVal(row, scopeFields.overseasTransit),
              productionTransit: numVal(row, scopeFields.productionTransit),
              sales30d: numVal(row, scopeFields.sales30d),
              inventoryStatus,
              stockoutDate,
            },
          ];
        }

        const inLegacyScope =
          !isCountryScoped ||
          [
            scopeFields.available,
            scopeFields.sales30d,
            scopeFields.reorderQuantity,
          ].some((key) => numVal(row, key) !== 0);
        const status = textVal(row, scopeFields.inventoryStatus);
        if (!inLegacyScope || !status || status === '库存充足') return [];

        return [
          {
            row,
            skuCode,
            spuCode,
            color,
            size,
            category,
            leafCategory,
            position,
            imageUrl,
            alerts: [],
            order: numVal(row, scopeFields.reorderQuantity),
            rank: 0,
            available: numVal(row, scopeFields.available),
            overseasTransit: numVal(row, scopeFields.overseasTransit),
            productionTransit: numVal(row, scopeFields.productionTransit),
            sales30d: numVal(row, scopeFields.sales30d),
            inventoryStatus: status,
            stockoutDate: cleanDateText(textVal(row, scopeFields.stockoutDate)),
          },
        ];
      })
      .sort((a, b) => b.rank - a.rank || b.order - a.order);
  }, [
    rows,
    decisionRowsByLegacyId,
    countryScope,
    v9Scope,
    countryCode,
    scopeFields,
    isCountryScoped,
    resolveImageForRow,
  ]);

  const tiedUpRows = useMemo<RankingsTiedEntry[]>(() => {
    const fallbackAvgCost =
      summary &&
      summary.costCoverageAvailable > 0 &&
      summary.availableInventoryValue > 0
        ? summary.availableInventoryValue / summary.costCoverageAvailable
        : summary?.avgCost || 45;

    return scopedRows
      .map((row): RankingsTiedEntry & { isShoe: boolean } => {
        const decisionRow = decisionRowsByLegacyId?.get(row.id);
        const category =
          textVal(row, 'category') ||
          String(decisionRow?.identity.category || '未分类');
        const pmcCategory =
          textVal(row, 'appReorderTypePmcCategory') || textVal(row, 'appPmcCategory');
        const isShoe =
          (category.includes('鞋') || pmcCategory.includes('鞋')) &&
          !category.includes('辅料') &&
          !pmcCategory.includes('辅料');

        const available = numVal(row, scopeFields.available);
        const sales = numVal(row, scopeFields.sales30d);
        const cost =
          numVal(row, 'purchasePrice') ||
          numVal(row, 'cost') ||
          (decisionRow?.identity.cost ?? 0) ||
          fallbackAvgCost;

        return {
          row,
          skuCode:
            textVal(row, 'skuCode') ||
            textVal(row, 'sku') ||
            String(decisionRow?.identity.sku || ''),
          spuCode:
            textVal(row, 'appSpu') ||
            textVal(row, 'spuCode') ||
            textVal(row, 'spu') ||
            String(decisionRow?.identity.spu || ''),
          color: textVal(row, 'color') || String(decisionRow?.identity.color || ''),
          size: textVal(row, 'size') || String(decisionRow?.identity.size || ''),
          category,
          leafCategory: category.split('/').pop()?.trim() || '未分类',
          position: resolveEntrySpuPosition(row, countryScope, decisionRow),
          imageUrl: resolveImageForRow(row, decisionRow),
          available,
          sales,
          cost,
          tiedValue: available * cost,
          isShoe,
        };
      })
      .filter((entry) => entry.isShoe && entry.available > 0 && entry.sales < 5)
      .sort((a, b) => b.tiedValue - a.tiedValue);
  }, [scopedRows, summary, decisionRowsByLegacyId, scopeFields, countryScope, resolveImageForRow]);

  const kpiStats = useMemo(() => {
    let orderableRiskCount = 0;
    let totalOrderQty = 0;
    for (const entry of riskRows) {
      if (entry.order > 0) {
        orderableRiskCount += 1;
        totalOrderQty += entry.order;
      }
    }
    let totalTiedStock = 0;
    let totalTiedValue = 0;
    for (const entry of tiedUpRows) {
      totalTiedStock += entry.available;
      totalTiedValue += entry.tiedValue;
    }
    return {
      riskCount: riskRows.length,
      orderableRiskCount,
      totalOrderQty,
      tiedCount: tiedUpRows.length,
      totalTiedStock,
      totalTiedValue,
    };
  }, [riskRows, tiedUpRows]);

  const activeBaseRows = activeTab === 'risk' ? riskRows : tiedUpRows;

  const categoryStats = useMemo<CategoryStatItem[]>(() => {
    const counts = new Map<string, number>();
    for (const entry of activeBaseRows) {
      counts.set(entry.leafCategory, (counts.get(entry.leafCategory) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
  }, [activeBaseRows]);

  const positionLabels = useMemo<Record<string, string>>(
    () => ({
      T0: t('T0 (大爆款)', 'T0 (Hero)'),
      T1: t('T1 (关键款)', 'T1 (Key)'),
      T2: t('T2 (保留款)', 'T2 (Keep)'),
      新品: t('新品', 'New Arrival'),
      礼品: t('礼品', 'Gift'),
      淘汰: t('淘汰', 'Obsolete'),
      '-': t('未定位', 'Unassigned'),
    }),
    [t],
  );

  const riskSortOptions = useMemo<SortOptionItem[]>(
    () => [
      { key: 'priority', label: t('优先级 + 建议下单', 'Priority + Order'), shortLabel: t('优先级+补单', 'Priority+Order') },
      { key: 'available', label: t('可用库存', 'Available Stock'), shortLabel: t('可用库存', 'Available') },
      { key: 'sales30d', label: t('30d 销量', '30D Sales'), shortLabel: t('30d销量', '30D Sales') },
      { key: 'order', label: t('建议下单', 'Suggested Order'), shortLabel: t('建议下单', 'Order') },
    ],
    [t],
  );

  const tiedSortOptions = useMemo<SortOptionItem[]>(
    () => [
      { key: 'tiedValue', label: t('积压采购资金', 'Tied Capital'), shortLabel: t('积压资金', 'Tied Cap') },
      { key: 'available', label: t('存货件数', 'On-Hand Qty'), shortLabel: t('存货件数', 'On-Hand') },
      { key: 'sales30d', label: t('30d 销量', '30D Sales'), shortLabel: t('30d销量', '30D Sales') },
    ],
    [t],
  );

  const positionOptions = useMemo<PositionOptionItem[]>(() => {
    const counts = new Map<string, number>();
    for (const entry of activeBaseRows) {
      const key =
        entry.position === '-' ? '-' : normalizeProductPositionTier(entry.position);
      const bucket = key === '未找到' ? '-' : key;
      counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    }
    const items: PositionOptionItem[] = [
      { key: 'all', label: t('全部定位', 'All Tiers'), count: activeBaseRows.length },
    ];
    for (const tier of POSITION_ORDER) {
      const count = counts.get(tier) ?? 0;
      if (count > 0 || selectedPositions.includes(tier)) {
        items.push({ key: tier, label: positionLabels[tier] || td(tier), count });
      }
    }
    const unknownCount = counts.get('-') ?? 0;
    if (unknownCount > 0 || selectedPositions.includes('-')) {
      items.push({ key: '-', label: t('未定位', 'Unassigned'), count: unknownCount });
    }
    return items;
  }, [activeBaseRows, selectedPositions, positionLabels, t, td]);

  const alertOptions = useMemo<SimpleSelectOptionItem[]>(() => {
    let riskCatCount = 0;
    let replCatCount = 0;
    let qualityCatCount = 0;
    for (const entry of riskRows) {
      if (entry.v9Decision) {
        if (entry.v9Decision.statusRank >= 3) riskCatCount += 1;
        if (entry.order > 0) replCatCount += 1;
        if (entry.hasDataQualityIssue) qualityCatCount += 1;
        continue;
      }
      if (entry.alerts.length === 0) {
        riskCatCount += 1;
        if (entry.order > 0) replCatCount += 1;
        continue;
      }
      const cats = new Set(entry.alerts.map((a) => a.category));
      if (cats.has('inventory-risk')) riskCatCount += 1;
      if (cats.has('replenishment-suggestion')) replCatCount += 1;
      if (cats.has('data-quality')) qualityCatCount += 1;
    }
    return [
      { key: 'all', label: t('全部预警', 'All Alerts'), shortLabel: t('全部', 'All'), count: riskRows.length },
      {
        key: 'inventory-risk',
        label: t('库存风险', 'Stock Risk'),
        shortLabel: t('库存风险', 'Stock Risk'),
        count: riskCatCount,
        badgeClass: 'chip-alarm',
      },
      {
        key: 'replenishment-suggestion',
        label: t('补货建议', 'Reorder Adv.'),
        shortLabel: t('补货建议', 'Reorder Adv.'),
        count: replCatCount,
        badgeClass: 'chip-order',
      },
      {
        key: 'data-quality',
        label: t('数据异常', 'Data Issue'),
        shortLabel: t('数据异常', 'Data Issue'),
        count: qualityCatCount,
        badgeClass: 'chip-below',
      },
    ];
  }, [riskRows, t]);

  const batchMatcher = useMemo(
    () => createBatchMatcher(deferredBatchTokens, batchMode),
    [deferredBatchTokens, batchMode],
  );

  const matchesSearch = useCallback(
    (entry: RankingsRiskEntry | RankingsTiedEntry): boolean => {
      if (deferredBatchTokens.length > 0) {
        return batchMatcher({
          code: entry.spuCode,
          category: entry.category,
          colorNames: entry.color ? [entry.color] : [],
          skuCodes: entry.skuCode ? [entry.skuCode] : [],
        });
      }
      const kw = deferredKeyword.trim().toLowerCase();
      if (!kw) return true;
      return (
        entry.skuCode.toLowerCase().includes(kw) ||
        entry.spuCode.toLowerCase().includes(kw) ||
        entry.color.toLowerCase().includes(kw) ||
        entry.size.toLowerCase().includes(kw) ||
        entry.category.toLowerCase().includes(kw)
      );
    },
    [deferredBatchTokens, deferredKeyword, batchMatcher],
  );

  const filteredRiskRows = useMemo(() => {
    const dir = riskSortOrder === 'asc' ? 1 : -1;
    return riskRows
      .filter((entry) => {
        if (!matchesSearch(entry)) return false;
        if (
          selectedCategories.length > 0 &&
          !selectedCategories.includes(entry.leafCategory)
        ) {
          return false;
        }
        if (!matchesPositionFilter(entry.position, selectedPositions)) {
          return false;
        }
        if (alertFilter !== 'all') {
          if (entry.v9Decision) {
            if (
              alertFilter === 'inventory-risk' &&
              entry.v9Decision.statusRank < 3
            ) {
              return false;
            }
            if (
              alertFilter === 'replenishment-suggestion' &&
              entry.order <= 0
            ) {
              return false;
            }
            if (alertFilter === 'data-quality' && !entry.hasDataQualityIssue) {
              return false;
            }
          } else if (entry.alerts.length === 0) {
            if (alertFilter === 'data-quality') return false;
            if (alertFilter === 'replenishment-suggestion' && entry.order <= 0) {
              return false;
            }
          } else if (!entry.alerts.some((alert) => alert.category === alertFilter)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (riskSortKey === 'available') {
          return (
            (a.available - b.available) * dir ||
            b.rank - a.rank ||
            b.order - a.order
          );
        }
        if (riskSortKey === 'sales30d') {
          return (
            (a.sales30d - b.sales30d) * dir ||
            b.rank - a.rank ||
            b.order - a.order
          );
        }
        if (riskSortKey === 'order') {
          return (a.order - b.order) * dir || b.rank - a.rank;
        }
        return (
          (a.rank - b.rank) * dir ||
          (a.order - b.order) * dir ||
          a.skuCode.localeCompare(b.skuCode)
        );
      });
  }, [
    riskRows,
    matchesSearch,
    selectedCategories,
    selectedPositions,
    alertFilter,
    riskSortKey,
    riskSortOrder,
  ]);

  const filteredTiedRows = useMemo(() => {
    const dir = tiedSortOrder === 'asc' ? 1 : -1;
    return tiedUpRows
      .filter((entry) => {
        if (!matchesSearch(entry)) return false;
        if (
          selectedCategories.length > 0 &&
          !selectedCategories.includes(entry.leafCategory)
        ) {
          return false;
        }
        if (!matchesPositionFilter(entry.position, selectedPositions)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (tiedSortKey === 'available') {
          return (
            (a.available - b.available) * dir || b.tiedValue - a.tiedValue
          );
        }
        if (tiedSortKey === 'sales30d') {
          return (a.sales - b.sales) * dir || b.tiedValue - a.tiedValue;
        }
        return (
          (a.tiedValue - b.tiedValue) * dir ||
          a.skuCode.localeCompare(b.skuCode)
        );
      });
  }, [
    tiedUpRows,
    matchesSearch,
    selectedCategories,
    selectedPositions,
    tiedSortKey,
    tiedSortOrder,
  ]);

  const activeSortKey = activeTab === 'risk' ? riskSortKey : tiedSortKey;
  const activeSortOrder = activeTab === 'risk' ? riskSortOrder : tiedSortOrder;
  const defaultSortKey: RankingsSortKey =
    activeTab === 'risk' ? 'priority' : 'tiedValue';

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (keyword.trim() || batchTokens.length > 0) count += 1;
    if (selectedCategories.length > 0) count += 1;
    if (selectedPositions.length > 0) count += 1;
    if (activeTab === 'risk' && alertFilter !== 'all') count += 1;
    if (activeSortKey !== defaultSortKey || activeSortOrder !== 'desc') {
      count += 1;
    }
    return count;
  }, [
    keyword,
    batchTokens.length,
    selectedCategories.length,
    selectedPositions.length,
    activeTab,
    alertFilter,
    activeSortKey,
    defaultSortKey,
    activeSortOrder,
  ]);

  const handleKeywordChange = useCallback(
    (nextKeyword: string) => {
      setKeyword(nextKeyword);
      if (batchTokens.length > 0) {
        setBatchTokens([]);
      }
    },
    [batchTokens.length],
  );

  const handleBatchChange = useCallback((value: BatchSearchValue) => {
    setBatchTokens(value.tokens);
    setBatchMode(value.mode);
    if (value.tokens.length === 1) {
      setKeyword(value.tokens[0]);
    } else if (value.tokens.length > 1) {
      setKeyword('');
    }
  }, []);

  const handleSortKeyChange = useCallback(
    (nextKey: RankingsSortKey) => {
      if (activeTab === 'risk') {
        setRiskSortKey(nextKey);
      } else {
        setTiedSortKey(nextKey);
      }
    },
    [activeTab],
  );

  const handleSortOrderChange = useCallback(
    (nextOrder: SortOrder) => {
      if (activeTab === 'risk') {
        setRiskSortOrder(nextOrder);
      } else {
        setTiedSortOrder(nextOrder);
      }
    },
    [activeTab],
  );

  const handleResetFilters = useCallback(() => {
    setKeyword('');
    setBatchTokens([]);
    setBatchMode('exact');
    setSelectedCategories([]);
    setSelectedPositions([]);
    setAlertFilter('all');
    setRiskSortKey('priority');
    setRiskSortOrder('desc');
    setTiedSortKey('tiedValue');
    setTiedSortOrder('desc');
  }, []);

  const closeContextMenu = useCallback(() => {
    setContextMenuState(null);
  }, []);

  const handleOpenRowContextMenu = useCallback(
    (payload: RankingsRowContextMenuPayload) => {
      setContextMenuState({
        rowId: payload.entry.row.id,
        mode: payload.mode,
        x: payload.x,
        y: payload.y,
        previewTitle: payload.previewTitle,
        openImagePreview: payload.openImagePreview,
      });
    },
    [],
  );

  const activeContextMenuTarget = useMemo<MaintenanceContextMenuTarget | null>(() => {
    if (!contextMenuState) return null;
    const entries =
      contextMenuState.mode === 'risk' ? filteredRiskRows : filteredTiedRows;
    const liveEntry = entries.find((item) => item.row.id === contextMenuState.rowId);
    if (!liveEntry) return null;
    return buildRankingsContextMenuTarget(
      {
        entry: liveEntry,
        mode: contextMenuState.mode,
        x: contextMenuState.x,
        y: contextMenuState.y,
        previewTitle: contextMenuState.previewTitle,
        openImagePreview: contextMenuState.openImagePreview,
      },
      {
        keyword,
        batchTokensCount: batchTokens.length,
        selectedCategories,
        selectedPositions,
      },
      {
        onOpenDetail: (row) => setDockItem(row),
        onFilterBySpu: (spu) => handleKeywordChange(spu),
        onClearSearch: () => handleKeywordChange(''),
        onFilterByCategory: (category) => setSelectedCategories([category]),
        onClearCategories: () => setSelectedCategories([]),
        onFilterByPosition: (position) => setSelectedPositions([position]),
        onClearPositions: () => setSelectedPositions([]),
        onNavigateWorkflow: () => navigate(REPLENISHMENT_WORKFLOW_ROUTE),
      },
    );
  }, [
    contextMenuState,
    filteredRiskRows,
    filteredTiedRows,
    keyword,
    batchTokens.length,
    selectedCategories,
    selectedPositions,
    handleKeywordChange,
    navigate,
    locale,
  ]);

  useEffect(() => {
    if (contextMenuState && !activeContextMenuTarget) {
      setContextMenuState(null);
    }
  }, [contextMenuState, activeContextMenuTarget]);

  const dockTarget = useMemo<SkuDecisionDockTarget | undefined>(() => {
    if (!dockItem) return undefined;
    const spuCode =
      textVal(dockItem, 'appSpu') ||
      textVal(dockItem, 'spuCode') ||
      textVal(dockItem, 'spu');
    const colorName = textVal(dockItem, 'color') || '默认色';
    const spuSkus = spuCode
      ? rows.filter(
          (candidate) =>
            (textVal(candidate, 'appSpu') ||
              textVal(candidate, 'spuCode') ||
              textVal(candidate, 'spu')) === spuCode,
        )
      : [dockItem];

    const colorMap = new Map<string, Item[]>();
    for (const skuRow of spuSkus) {
      const cName = textVal(skuRow, 'color') || '默认色';
      const bucket = colorMap.get(cName);
      if (bucket) bucket.push(skuRow);
      else colorMap.set(cName, [skuRow]);
    }

    const allSpuColors = Array.from(colorMap.entries()).map(([name, skus]) => ({
      key: `${spuCode}_${name}`,
      name,
      image: resolveImageForRow(skus[0], decisionRowsByLegacyId?.get(skus[0].id)),
      skus,
    }));

    return {
      mode: 'sku',
      item: dockItem,
      spuCode,
      spuName: textVal(dockItem, 'category'),
      spuImage: resolveImageForRow(
        dockItem,
        decisionRowsByLegacyId?.get(dockItem.id),
      ),
      colorKey: `${spuCode}_${colorName}`,
      colorName,
      colorImage: resolveImageForRow(
        dockItem,
        decisionRowsByLegacyId?.get(dockItem.id),
      ),
      colorSkus: colorMap.get(colorName) || [dockItem],
      spuSkus,
      allSpuColors,
    };
  }, [dockItem, rows, decisionRowsByLegacyId, resolveImageForRow]);

  const handleNavigateDockSku = useCallback(
    (direction: 1 | -1) => {
      if (!dockItem) return;
      const activeList =
        activeTab === 'risk' ? filteredRiskRows : filteredTiedRows;
      if (activeList.length === 0) return;
      const idx = activeList.findIndex((entry) => entry.row.id === dockItem.id);
      if (idx < 0) return;
      const nextIdx = (idx + direction + activeList.length) % activeList.length;
      setDockItem(activeList[nextIdx].row);
    },
    [dockItem, activeTab, filteredRiskRows, filteredTiedRows],
  );

  const currentTabCount =
    activeTab === 'risk' ? filteredRiskRows.length : filteredTiedRows.length;
  const scopeDisplayLabel = tc(scopeFields.label);

  return (
    <OperationalPage className="rankings-page">
      <OperationalPageHeader
        eyebrow={`SKU_RANKINGS · ${scopeDisplayLabel}`}
        title={tf('SKU 风险与滞销排行（{scope}）', 'SKU Risk & Slow-Mover Rankings ({scope})', {
          scope: scopeDisplayLabel,
        })}
        description={
          countryScope === 'vietnam'
            ? t(
                '越南站点暂不参与四国补货测算，当前仅展示滞销库存积压盘点。',
                'Vietnam is excluded from 4-site replenishment calculations; showing tied-capital slow movers only.',
              )
            : t(
                '按四国补货预警等级（当前缺货 / SKU断货 / 紧急补货 / 紧急发货 / 补货预警 / 发货预警 / 到仓前断）与建议下单量动态排序；可进入补货下单流程人工确认。',
                'Dynamically ranked by 4-site alert tier (Current Stockout / SKU Stockout / Urgent Reorder / Urgent Dispatch / Reorder Alert / Dispatch Alert / Pre-Arrival Out) and suggested order qty; confirm orders in Replenishment Workflow.',
              )
        }
        aside={
          <div className="rankings-header-actions">
            {activeBatchCount > 0 && (
              <span
                className="rankings-workflow-batch-badge font-mono"
                title={t('当前进行中的补货下单批次数量', 'Active replenishment workflow batches')}
              >
                {tf('{count} 批次进行中', '{count} Active Batches', { count: activeBatchCount })}
              </span>
            )}
            <Button
              type="button"
              className="rankings-workflow-btn"
              onClick={() => navigate(REPLENISHMENT_WORKFLOW_ROUTE)}
            >
              <ClipboardCheck size={14} aria-hidden="true" />
              <span>{t('补货下单流程', 'Replenishment Workflow')}</span>
            </Button>
          </div>
        }
      />

      <RankingsKpiStrip
        scopeLabel={scopeDisplayLabel}
        activeTab={activeTab}
        riskCount={kpiStats.riskCount}
        orderableRiskCount={kpiStats.orderableRiskCount}
        totalOrderQty={kpiStats.totalOrderQty}
        tiedCount={kpiStats.tiedCount}
        totalTiedStock={kpiStats.totalTiedStock}
        totalTiedValue={kpiStats.totalTiedValue}
        onSelectTab={handleTabChange}
      />

      <Tabs.Root
        value={activeTab}
        onValueChange={handleTabChange}
        className="rankings-tabs-root"
      >
        <RankingsToolbar
          activeTab={activeTab}
          riskFilteredCount={filteredRiskRows.length}
          riskTotalCount={riskRows.length}
          tiedFilteredCount={filteredTiedRows.length}
          tiedTotalCount={tiedUpRows.length}
          keyword={keyword}
          onKeywordChange={handleKeywordChange}
          batchTokens={batchTokens}
          batchMode={batchMode}
          onBatchChange={handleBatchChange}
          selectedCategories={selectedCategories}
          categoryStats={categoryStats}
          categoryTotalCount={activeBaseRows.length}
          onCategoriesChange={setSelectedCategories}
          selectedPositions={selectedPositions}
          positionOptions={positionOptions}
          onPositionsChange={setSelectedPositions}
          alertFilter={alertFilter}
          alertOptions={alertOptions}
          onAlertFilterChange={setAlertFilter}
          sortKey={activeSortKey}
          sortOrder={activeSortOrder}
          sortOptions={activeTab === 'risk' ? riskSortOptions : tiedSortOptions}
          onSortKeyChange={handleSortKeyChange}
          onSortOrderChange={handleSortOrderChange}
          activeFilterCount={activeFilterCount}
          onReset={handleResetFilters}
        />

        <Tabs.Content value="risk" className="rankings-tab-content">
          <OperationalPanel className="rankings-table-panel">
            <div className="rankings-panel__note">
              {countryScope === 'vietnam'
                ? t(
                    '越南站点暂不参与四国补货测算；请切换至汇总或泰/菲/印/马查看断货预警与紧急补单。',
                    'Vietnam is excluded from 4-site calculations; switch to All Sites or TH/PH/ID/MY for stockout risks & urgent orders.',
                  )
                : t(
                    '断货预警 & 紧急补单：统一消费四国补货建议下单量、首次断货日与包状态定性；点击图片可悬停/放大预览，点击「详情」查看全链决策。',
                    'Stockout Risk & Urgent Reorder: uses 4-site suggested order qty, first stockout date & status; hover/click image to zoom, click Details for full-chain view.',
                  )}
            </div>
            <RankingsVirtualTable
              mode="risk"
              riskEntries={filteredRiskRows}
              tiedEntries={filteredTiedRows}
              hasActiveFilters={activeFilterCount > 0}
              activeContextRowId={contextMenuState?.rowId ?? null}
              onOpenHierarchy={openSpuHierarchy}
              onOpenDetail={setDockItem}
              onOpenRowContextMenu={handleOpenRowContextMenu}
              onResetFilters={handleResetFilters}
            />
          </OperationalPanel>
        </Tabs.Content>

        <Tabs.Content value="tied" className="rankings-tab-content">
          <OperationalPanel className="rankings-table-panel">
            <div className="rankings-panel__note">
              {t(
                '沉淀资金滞销 SKU：仅统计鞋类，且 30 日销量 < 5 件并存在可用库存，按积压采购资金由高到低排列。',
                'Capital-Tied Slow SKUs: footwear only, 30D sales < 5 prs with available stock, sorted by tied capital descending.',
              )}
            </div>
            <RankingsVirtualTable
              mode="tied"
              riskEntries={filteredRiskRows}
              tiedEntries={filteredTiedRows}
              hasActiveFilters={activeFilterCount > 0}
              activeContextRowId={contextMenuState?.rowId ?? null}
              onOpenHierarchy={openSpuHierarchy}
              onOpenDetail={setDockItem}
              onOpenRowContextMenu={handleOpenRowContextMenu}
              onResetFilters={handleResetFilters}
            />
          </OperationalPanel>
        </Tabs.Content>
      </Tabs.Root>

      <footer className="rankings-footer">
        <SnapshotFreshness
          freshness={freshness}
          fallbackSnapshotDate={summary?.snapshotDate}
        />
        <div className="rankings-footer-meta font-mono">
          <span>{tf('当前视图 SKU：{count} 个', 'Visible SKUs: {count}', { count: nf(currentTabCount) })}</span>
          <span>
            {t('计算校验：', 'Validation: ')}
            {summary ? t('通过', 'Pass') : t('就绪', 'Ready')}
          </span>
        </div>
      </footer>

      {dockTarget && dockItem && (
        <div
          className="rankings-dock-layer"
          role="presentation"
          onClick={() => setDockItem(null)}
        >
          <div
            className="rankings-dock-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={tf('{sku} 决策详情', '{sku} Decision Details', {
              sku: textVal(dockItem, 'skuCode') || 'SKU',
            })}
            onClick={(event) => event.stopPropagation()}
          >
            <Suspense
              fallback={
                <div className="rankings-dock-skeleton">
                  <div className="rankings-dock-skeleton-row">
                    <div className="rankings-dock-skeleton-block rankings-dock-skeleton-block--title" />
                    <div className="rankings-dock-skeleton-block rankings-dock-skeleton-block--chip" />
                  </div>
                  <div className="rankings-dock-skeleton-block rankings-dock-skeleton-block--card" />
                  <div className="rankings-dock-skeleton-block rankings-dock-skeleton-block--body" />
                </div>
              }
            >
              <LazySkuDecisionDock
                target={dockTarget}
                item={dockItem}
                rows={rows}
                countryScope={countryScope}
                decisionRow={decisionRowsByLegacyId?.get(dockItem.id)}
                isEmbedded
                onNavigateSku={handleNavigateDockSku}
                onClose={() => setDockItem(null)}
              />
            </Suspense>
          </div>
        </div>
      )}
      {isActive && contextMenuState && activeContextMenuTarget && (
        <MaintenanceContextMenu
          target={activeContextMenuTarget}
          onClose={closeContextMenu}
          currentPage="rankings"
        />
      )}
    </OperationalPage>
  );
}
