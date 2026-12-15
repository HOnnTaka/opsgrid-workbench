import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useNavigate, useSearchParams, type URLSearchParamsInit } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { getAppZoomFactor, getZoomedViewportSize, toZoomedCssPx } from '@/lib/viewport-zoom';
import {
  BarChart2,
  Layers,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Filter,
  Locate,
  PackageSearch,
  Percent,
  RotateCcw,
  Search,
  Tags,
  Target,
  Wrench,
  X,
} from 'lucide-react';
import type { EChartsOption } from 'echarts';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import { isReplenishmentV9Country } from '@shared/replenishment-v9';
import {
  formatSpuProductionMetric,
  readFourCountryProductionAllocation,
  readFourCountryUnallocatedPool,
  resolveScopeInventoryDisplayLabels,
  resolveV9CellDecision,
  wideGlobalKey,
  type V9CellDecision,
  type V9DecisionScope,
} from '@shared/four-country-replenishment-wide-fields';
import {
  formatV9SkuStatusTooltip,
  getSpuV9StatusFilterOptions,
  matchesSpuV9StatusFilter,
  pickStrongerV9StatusState,
  summarizeV9CountryStatus,
  toV9StatusState,
  type SpuV9StatusFilterKey,
  type V9StatusState,
} from './decision-alerts';
import {
  getActiveLocale,
  nfStatic,
  tdStatic,
  tfStatic,
  tStatic,
  translateCountryScope,
  useLocale,
} from '@/i18n';
import { INVENTORY_ROUTES } from '../../routes/inventory-routes';
import { normalizeDecisionCountry, type DecisionRowV2 } from '@shared/daily-inventory-v2';
import { toast } from 'sonner';
import { createOperationsQuerySync } from './operations-route-sync';
export { createOperationsQuerySync } from './operations-route-sync';

import {
  GenderFilterPopover,
  LeafCategoryFilterPopover,
  MoreFilterPopover,
  SortFilterPopover,
  SPU_SORT_OPTIONS,
  compareSpu,
  type SpuSortKey,
  type SortOrder,
  getStoredDefaultSpuSortKey,
  SPU_DEFAULT_SORT_STORAGE_KEY,
} from '../../components/business-ui/SpuFilterPopovers';
import { CopyableCode, isTextSelected } from '../../components/business-ui/CopyableCode';
import {
  BatchSearchPopover,
  type BatchSearchMatchMode,
  createBatchMatcher,
} from '@/components/business-ui/batch-search-popover';
import type { Config, CountryScope, Item } from './types';
import { useSetActiveExportItems } from './DailyInventoryProvider';
import { num } from './types';
import { useSkuFocus } from './SkuFocusContext';
import {
  ImageHoverPreviewCard,
  type ImageHoverPreview,
  useImagePreview,
} from './ImagePreviewModal';
import HudStatusBadge, { getStatusVariant } from '@client/src/components/ui/HudStatusBadge';
import { AnimatedNumber } from '@client/src/components/ui/HudStatCard';
import { OperationalEmptyState } from '../../components/business-ui/OperationalPage';
import {
  useDashboardChartTheme,
  useDashboardPalette,
  CHART_FONT_SANS,
  CHART_FONT_MONO,
} from '../../hooks/use-dashboard-chart-theme';
import './spu-hierarchy-page-new.css';
import {
  centerHorizontalItem,
  scheduleCenterSelectedInContainer,
} from '@/lib/horizontal-scroll';
import { createSpuScrollAlignment } from './spu-scroll-alignment';
import { SpuCardImage } from './SpuCardImage';
import { SpuCountryOverview } from './SpuCountryOverview';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import type { SkuDecisionDockTarget, SkuDecisionDockMode } from '@/components/business-ui/SkuDecisionDock/types';
import { reconcileDockTargetWithSpuGroups } from '@/components/business-ui/SkuDecisionDock/reconcile-dock-target';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@client/src/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@client/src/components/ui/popover';
import { Checkbox } from '@client/src/components/ui/checkbox';
import { normalizeProductPosition } from './sku-country-comparison-types';
import {
  MaintenanceContextMenu,
  type MaintenanceContextMenuTarget,
} from '../../components/business-ui/MaintenanceContextMenu';

// 懒加载重型子组件：置于所有静态 import 之后，杜绝 TDZ / 循环初始化异常
const ReactECharts = React.lazy(() => import('@client/src/components/ui/DashboardECharts'));
const SkuDecisionDock = React.lazy(() => import('../../components/business-ui/SkuDecisionDock'));
// SkuCountryComparisonDrawer consolidated into SkuDecisionDock
const ImagePreviewModal = React.lazy(() => import('./ImagePreviewModal'));

// 静默预加载决策分析坞与对比抽屉组件，利用空闲时间提前获取代码块，杜绝点击时的任何延迟
const preloadDecisionComponents = () => {
  import('../../components/business-ui/SkuDecisionDock');
  // SkuCountryComparisonDrawer retired
};

type QuickFilter = SpuV9StatusFilterKey;

type SkuDetail = {
  item: Item;
  skuCode: string;
  size: string;
  judgment: string;
  available: number;
  sales: number;
  salesYesterday: number;
  sales7d: number;
  sales90d: number;
  ratio: number;
  order: number;
  status: string;
  statusRank: number;
  statusTooltip: string;
  v9Warnings: string[];
  v9Ready: boolean;
  v9Supported: boolean;
  v9RiskStatus: string;
  v9CurrentStockout: boolean;
  stockoutDate: string;
  dataDate: string;
  allocatedInTransit: number;
  productionInTransit: number;
  poolProductionInTransit: number;
  unallocatedPool: number;
  productionAllocationReady: boolean;
  totalInventory: number;
  cost: number | null;
  price30d: number | null;
};

type ColorGroup = {
  key: string;
  name: string;
  image: string;
  available: number;
  sales: number;
  salesYesterday: number;
  sales7d: number;
  sales90d: number;
  order: number;
  judgment: string;
  status: string;
  statusRank: number;
  statusTooltip: string;
  v9Ready: boolean;
  v9Supported: boolean;
  v9RiskStatus: string;
  allocatedInTransit: number;
  productionInTransit: number;
  poolProductionInTransit: number;
  unallocatedPool: number;
  productionAllocationReady: boolean;
  skus: SkuDetail[];
};

const countryStatusScopes = [
  { scope: 'thai', label: '泰国', shortLabel: '泰' },
  { scope: 'philippines', label: '菲律宾', shortLabel: '菲' },
  { scope: 'indonesia', label: '印尼', shortLabel: '印' },
  { scope: 'malaysia', label: '马来西亚', shortLabel: '马' },
] as const;

type CountryStatusScope = (typeof countryStatusScopes)[number]['scope'];
type CountryPositionScope = CountryStatusScope | 'vietnam';

type SpuGroup = {
  key: string;
  code: string;
  category: string;
  gender: string;
  leafCategory: string;
  reorderTypes: string[];
  image: string;
  available: number;
  sales: number;
  salesYesterday: number;
  sales7d: number;
  sales90d: number;
  order: number;
  ratio: number | null;
  trend: number | null;
  judgment: string;
  status: string;
  statusRank: number;
  statusTooltip: string;
  v9Ready: boolean;
  v9Supported: boolean;
  v9RiskStatus: string;
  v9Warnings: ReadonlySet<string>;
  hasCurrentStockout: boolean;
  hasReviewOrSpecial: boolean;
  allocatedInTransit: number;
  productionInTransit: number;
  poolProductionInTransit: number;
  unallocatedPool: number;
  productionAllocationReady: boolean;
  totalInventory: number;
  thaiAvailable: number;
  philippinesAvailable: number;
  idAvailable: number;
  malaysiaAvailable: number;
  vietnamAvailable: number;
  countryStatuses: Record<CountryStatusScope, string>;
  countryStatusTooltips: Record<CountryStatusScope, string>;
  countryPositions: Record<CountryPositionScope, string>;
  currentPosition: string;
  firstOrderDate: string | null;
  colors: ColorGroup[];
};

const SPU_CARD_MIN_WIDTH = 240;
const SPU_CARD_COLUMN_GAP = 18;

const scopeFields: Record<
  CountryScope,
  {
    label: string;
    available: string;
    sales: string;
    salesYesterday?: string;
    sales7d: string;
    sales90d: string;
    ratio: string;
    trend: string;
    order: string;
    status: string;
    stockoutDate: string;
    allocatedInTransit: string;
    productionInTransit: string;
    totalInventory: string;
    price30d?: string;
  }> = Object.fromEntries(
  Object.entries(INVENTORY_SCOPE_FIELDS).map(([scope, fields]) => [
    scope,
    {
      label: fields.label,
      available: fields.available,
      sales: fields.sales30d,
      salesYesterday: fields.salesYesterday,
      sales7d: fields.sales7d,
      sales90d: fields.sales90d,
      ratio: fields.availableRatio,
      trend: fields.trend,
      order: fields.reorderQuantity,
      status: fields.inventoryStatus,
      stockoutDate: fields.stockoutDate,
      allocatedInTransit: fields.overseasTransit,
      productionInTransit: fields.productionTransit,
      totalInventory: fields.totalInventory,
      price30d: fields.price30d,
    },
  ]),
) as Record<
  CountryScope,
  {
    label: string;
    available: string;
    sales: string;
    salesYesterday?: string;
    sales7d: string;
    sales90d: string;
    ratio: string;
      trend: string;
    order: string;
    status: string;
    stockoutDate: string;
    allocatedInTransit: string;
    productionInTransit: string;
    totalInventory: string;
    price30d?: string;
  }>;

const numberValue = (item: Item, key?: string) =>
  key ? Number(item.cells[key] || 0) : 0;
const textValue = (item: Item, key: string) =>
  String(item.cells[key] || '').trim();

const fastCodeCompare = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

const formatPrice = (val: number | null | undefined): string => {
  if (val === null || val === undefined || isNaN(Number(val)) || Number(val) <= 0) return '—';
  const n = Number(val);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};

const roundV9OrderQty = (value: number) =>
  Math.round((value + Number.EPSILON) * 10000) / 10000;

const statusLabel = (status: string) => {
  if (status === '库存充足') return tStatic('充足', 'Adequate');
  if (status === '低于安全库存') return tStatic('低于安全', 'Below Safe');
  if (status === '库存预警') return tStatic('预警', 'Alert');
  if (status === '库存预警且需要补单') return tStatic('预警补单', 'Alert·Order');
  return status ? tdStatic(status) : tStatic('未标注', 'Unlabeled');
};

const statusBadgeTone = (status: string) => {
  const variant = getStatusVariant(status);
  return variant === 'order' ? 'warning' : variant;
};

const formatGroupV9StatusTooltip = (
  state: V9StatusState,
  order: number,
  warnings: ReadonlySet<string>,
  hasCurrentStockout: boolean,
): string => {
  if (!state.supported) {
    return tStatic('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations');
  }
  if (!state.ready) {
    return tStatic('四国补货快照未就绪，请刷新快照', '4-country replenishment snapshot not ready; please refresh');
  }
  const tokens = [
    hasCurrentStockout ? tStatic('当前缺货', 'Out of Stock') : '',
    ...Array.from(warnings).map((warning) => tdStatic(warning)),
  ].filter(Boolean);
  const parts = [tfStatic('状态: {status}', 'Status: {status}', { status: tdStatic(state.primaryStatus) })];
  if (tokens.length > 0) {
    const sep = getActiveLocale() === 'en' ? ', ' : '、';
    parts.push(tfStatic('命中预警: {tokens}', 'Alerts: {tokens}', { tokens: tokens.join(sep) }));
  }
  if (order > 0) {
    parts.push(tfStatic('建议下单: +{qty}', 'Order: +{qty}', { qty: nfStatic(order) }));
  }
  return parts.join(' · ');
};

const stockoutForecast = (
  stockoutDate: string,
  dataDate: string,
  v9Meta?: {
    supported: boolean;
    ready: boolean;
    currentStockout: boolean;
    shortStatus: string;
  },
) => {
  if (v9Meta && !v9Meta.supported) {
    return {
      label: tStatic('暂不参与', 'Excluded'),
      tone: 'neutral',
      title: tStatic('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations'),
    };
  }
  if (v9Meta && !v9Meta.ready) {
    return {
      label: tStatic('未就绪', 'Not Ready'),
      tone: 'neutral',
      title: tStatic('四国补货快照未就绪', '4-country replenishment snapshot not ready'),
    };
  }
  if (v9Meta?.currentStockout && !stockoutDate) {
    return {
      label: tStatic('当前缺货', 'Out of Stock'),
      tone: 'urgent',
      title: tStatic('当前已处于缺货状态', 'Currently out of stock'),
    };
  }
  if (!stockoutDate || stockoutDate === '-') {
    return { label: '-', tone: 'neutral', title: tStatic('暂无四国补货预计断货日', 'No estimated 4-country stockout date') };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stockoutDate)) {
    const displayText = stockoutDate === '近7天销量为0'
      ? tStatic('近7天无销量', 'No 7D Sales')
      : tdStatic(stockoutDate);
    return {
      label: displayText,
      tone: 'neutral',
      title: tdStatic(stockoutDate),
    };
  }
  const target = Date.parse(`${stockoutDate}T00:00:00Z`);
  const snapshot = Date.parse(`${dataDate}T00:00:00Z`);
  if (!Number.isFinite(target) || !Number.isFinite(snapshot)) {
    return {
      label: stockoutDate,
      tone: 'neutral',
      title: tfStatic('四国补货首次断货日：{date}', '4-Country 1st Stockout Date: {date}', { date: stockoutDate }),
    };
  }
  const days = Math.max(0, Math.round((target - snapshot) / 86_400_000));
  return {
    label: tfStatic('{days}天', '{days}d', { days }),
    tone: days <= 7 ? 'urgent' : days <= 20 ? 'warning' : 'safe',
    title: tfStatic('四国补货首次断货日：{date}（从数据快照 {snapshot} 起算）', '4-Country 1st Stockout Date: {date} (from snapshot {snapshot})', {
      date: stockoutDate,
      snapshot: dataDate,
    }),
  };
};

const computeTrend = (sales7d: number, sales30d: number): number | null => {
  if (sales7d < 10 || sales30d <= 0) return null;
  return (sales7d * 30) / 7 / sales30d - 1;
};

const formatTrend = (trend: number | null) => {
  if (trend === null || !Number.isFinite(trend)) {
    return {
      text: '—',
      className: 'text-muted-foreground',
      title: tStatic('近7天销量小于 10 或近30天销量为 0 时不计算', 'Not calculated when 7D sales < 10 or 30D sales = 0'),
    };
  }
  const absPct = Math.abs(trend * 100).toFixed(1);
  const isZero = absPct === '0.0';
  const text =
    isZero
      ? '0.0%'
      : trend > 0
        ? `↑ ${absPct}%`
        : `↓ ${absPct}%`;
  const className =
    isZero
      ? 'text-muted-foreground'
      : trend > 0
        ? 'text-success'
        : 'text-destructive';
  return {
    text,
    className,
    title: tfStatic('变化趋势: {text}（近7天销量 × 30 ÷ 7 ÷ 近30天销量 − 1）', 'Trend: {text} ((7D Sales × 30 ÷ 7) ÷ 30D Sales − 1)', { text }),
  };
};

type DistributionDatum = {
  key: string;
  label: string;
  available: number;
  sales: number;
};

const emptyDistributionData: DistributionDatum[] = [];

function StackedDistributionChart({
  data,
  orientation = 'vertical',
  onSelect,
  className = '',
  visible = true,
  showShareLabels = false,
}: {
  data: DistributionDatum[];
  orientation?: 'vertical' | 'horizontal';
  onSelect?: (key: string) => void;
  className?: string;
  visible?: boolean;
  showShareLabels?: boolean;
}) {
  const { locale, t, tf, nf } = useLocale();
  const [chartReady, setChartReady] = useState(false);
  const palette = useDashboardPalette();

  useEffect(() => {
    if (!visible) {
      setChartReady(false);
      return undefined;
    }
    // 展开过渡动画进行中（~280ms）展示轻量骨架，待容器尺寸稳定后再挂载 ECharts 渲染 Canvas，彻底避免重绘卡顿与布局抖动
    const timer = window.setTimeout(() => {
      setChartReady(true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [visible]);

  const option = useMemo<EChartsOption>(() => {
    const categories = data.map((entry) => entry.label);
    const grandTotal = data.reduce(
      (sum, entry) => sum + entry.available + entry.sales,
      0,
    );
    const shareLabels = data.map((entry) =>
      grandTotal > 0
        ? `${(((entry.available + entry.sales) / grandTotal) * 100).toFixed(1)}%`
        : '0%',
    );

    const categoryAxis = {
      type: 'category' as const,
      data: categories,
      inverse: orientation === 'horizontal',
      axisTick: { show: false },
      axisLine: { lineStyle: { color: palette.splitLineColor } },
      axisLabel: {
        color: palette.textColor,
        fontSize: 9,
        interval: 0,
        margin: 5,
        fontFamily: CHART_FONT_SANS,
        formatter: (label: string) =>
          label.length > 6 ? `${label.slice(0, 6)}…` : label,
      },
    };
    const valueAxis = {
      type: 'value' as const,
      minInterval: 1,
      axisLabel: { color: palette.textMuted, fontSize: 8, fontFamily: CHART_FONT_MONO },
      splitLine: { lineStyle: { color: palette.splitLineColor } },
    };
    const dataZoom =
      orientation === 'vertical' && data.length > 8
        ? [
            {
              type: 'inside' as const,
              startValue: 0,
              endValue: 7,
              xAxisIndex: 0,
            },
            {
              type: 'slider' as const,
              startValue: 0,
              endValue: 7,
              xAxisIndex: 0,
              height: 10,
              bottom: 2,
              borderColor: palette.borderColor,
              fillerColor: palette.isDark
                ? 'rgba(255,255,255,0.1)'
                : 'rgba(0,0,0,0.06)',
              handleSize: 0,
              showDetail: false,
            },
          ]
        : undefined;

    return {
      animationDuration: 240,
      animationDurationUpdate: 240,
      animationEasing: 'quadraticOut',
      animationEasingUpdate: 'quadraticOut',
      grid:
        orientation === 'vertical'
          ? {
              left: 34,
              right: 6,
              top: showShareLabels ? 16 : 6,
              bottom: dataZoom ? 36 : 28,
            }
          : { left: 36, right: 18, top: 6, bottom: 14 },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: palette.isDark
          ? 'rgba(19, 27, 46, 0.96)'
          : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        axisPointer: { type: 'shadow' },
        valueFormatter: (value) => tf('{val} 件', '{val} pcs', { val: nf(Number(value)) }),
        extraCssText: `font-size: 11px; padding: 6px 9px; font-family: ${CHART_FONT_SANS};`,
      },
      xAxis: orientation === 'vertical' ? categoryAxis : valueAxis,
      yAxis: orientation === 'vertical' ? valueAxis : categoryAxis,
      dataZoom,
      series: [
        {
          name: t('可用库存', 'Available Stock'),
          type: 'bar',
          stack: 'inventory-sales',
          barMaxWidth: orientation === 'vertical' ? 14 : 12,
          data: data.map((entry, index) => ({
            value: entry.available,
            label: {
              show: showShareLabels && entry.sales <= 0,
              position: 'top',
              distance: 3,
              color: palette.textColor,
              fontSize: 9,
              fontWeight: 700,
              formatter: shareLabels[index],
            },
          })),
          itemStyle: {
            color: palette.colors.available,
            borderRadius:
              orientation === 'vertical' ? [2, 2, 0, 0] : [0, 2, 2, 0],
          },
        },
        {
          name: t('30天销量', '30D Sales'),
          type: 'bar',
          stack: 'inventory-sales',
          barMaxWidth: orientation === 'vertical' ? 14 : 12,
          data: data.map((entry, index) => ({
            value: entry.sales,
            label: {
              show: showShareLabels && entry.sales > 0,
              position: 'top',
              distance: 3,
              color: palette.textColor,
              fontSize: 9,
              fontWeight: 700,
              formatter: shareLabels[index],
            },
          })),
          itemStyle: {
            color: palette.colors.production,
            borderRadius:
              orientation === 'vertical' ? [2, 2, 0, 0] : [0, 2, 2, 0],
          },
        },
      ],
    };
  }, [data, orientation, showShareLabels, palette, locale, t, tf, nf]);
  const chart = useDashboardChartTheme(option);
  const onEvents = useMemo(
    () =>
      onSelect
        ? {
            click: (params: { dataIndex?: number }) => {
              if (typeof params.dataIndex !== 'number') return;
              const target = data[params.dataIndex];
              if (target) onSelect(target.key);
            },
          }
        : undefined,
    [data, onSelect],
  );

  const hasData = useMemo(
    () => data.some((entry) => entry.available > 0 || entry.sales > 0),
    [data],
  );

  if (!visible || !chartReady) {
    return (
      <div
        className={`chart-mount-placeholder ${className} chart-skeleton-loading`}
        aria-hidden
      >
        <div className="chart-skeleton-bars">
          <div className="skeleton-bar" style={{ height: '55%' }} />
          <div className="skeleton-bar" style={{ height: '80%' }} />
          <div className="skeleton-bar" style={{ height: '40%' }} />
          <div className="skeleton-bar" style={{ height: '65%' }} />
          <div className="skeleton-bar" style={{ height: '50%' }} />
        </div>
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className={`chart-empty-placeholder ${className}`}>
        <span className="text-muted font-mono text-xs">{t('暂无分布数据', 'No distribution data')}</span>
      </div>
    );
  }

    return (
    <React.Suspense
      fallback={
        <div
          className={`chart-mount-placeholder ${className} chart-skeleton-loading`}
          aria-hidden
        >
          <div className="chart-skeleton-bars">
            <div className="skeleton-bar" style={{ height: '55%' }} />
            <div className="skeleton-bar" style={{ height: '80%' }} />
            <div className="skeleton-bar" style={{ height: '40%' }} />
            <div className="skeleton-bar" style={{ height: '65%' }} />
            <div className="skeleton-bar" style={{ height: '50%' }} />
          </div>
        </div>
      }
    >
      <ReactECharts
        key={`${chart.themeKey}-${locale}-${orientation}`}
        option={chart.option}
        onEvents={onEvents}
        shouldSetOption={(prevProps, nextProps) => prevProps.option !== nextProps.option}
        notMerge
        lazyUpdate
        style={{ height: '100%', width: '100%' }}
        className={className}
      />
    </React.Suspense>
  );
}

export function parseCategory(rawCat: string): {
  gender: string;
  leaf: string;
} {
  const normalized = (rawCat || '').trim();
  if (!normalized || normalized === '未分类') {
    return { gender: '其他', leaf: '未分类' };
  }
  const parts = normalized
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  let gender = '其他';
  const first = parts[0] || '';
  if (first.includes('女') || first.startsWith('女')) {
    gender = '女鞋';
  } else if (first.includes('男') || first.startsWith('男')) {
    gender = '男鞋';
  } else if (first.includes('童') || first.startsWith('童')) {
    gender = '童鞋';
  } else {
    gender = '其他';
  }

  const leaf = parts.length > 0 ? parts[parts.length - 1] : '未分类';
  return { gender, leaf };
}

const buildSpuGroups = (
  rows: Item[],
  countryScope: CountryScope,
): SpuGroup[] => {
  const scopeConfig = scopeFields[countryScope] || scopeFields.summary;
  const v9Scope = countryScope as V9DecisionScope;
  const map = new Map<string, SpuGroup>();
  const colorMaps = new Map<string, Map<string, ColorGroup>>();
  const spuStatusStateMap = new Map<string, V9StatusState>();
  const colorStatusStateMap = new Map<string, V9StatusState>();
  const spuWarningSetMap = new Map<string, Set<string>>();
  const colorWarningSetMap = new Map<string, Set<string>>();
  const spuStockoutMap = new Map<string, boolean>();
  const colorStockoutMap = new Map<string, boolean>();
  const spuCountryDecisionMap = new Map<
    string,
    Record<CountryStatusScope, V9CellDecision[]>
  >();

  rows.forEach((item) => {
    const spuCode =
      textValue(item, 'appSpu') || textValue(item, 'spuCode') || '未分配款';
    const colorName = textValue(item, 'color') || '默认色';
    const sizeName = textValue(item, 'size') || '均码';
    const skuCode = textValue(item, 'skuCode') || item.id;
    const category = textValue(item, 'category') || '未分类';
    const { gender, leaf: leafCategory } = parseCategory(category);
    const reorderType =
      textValue(item, 'appReorderTypePmcCategory') ||
      textValue(item, 'appPmcCategory');
    const rawFirstOrder = textValue(item, 'firstOrderDate');
    const image = textValue(item, 'image');
    const available = numberValue(item, scopeConfig.available);
    const sales = numberValue(item, scopeConfig.sales);
    const salesYesterday = numberValue(item, scopeConfig.salesYesterday);
    const sales7d = numberValue(item, scopeConfig.sales7d);
    const sales90d = numberValue(item, scopeConfig.sales90d);
    const v9 = resolveV9CellDecision(item.cells, v9Scope);
    const order = v9.supported && v9.ready ? v9.orderQuantity : 0;
    const status = v9.shortStatus;
    const statusTooltip = formatV9SkuStatusTooltip(v9);
    const stockoutDate = v9.ready ? v9.firstStockoutDate : '';
    const dataDate = textValue(item, 'dataDate');
    const judgment =
      v9.supported && v9.ready && order > 0 ? '下单' : '观察';
    const allocatedInTransit = numberValue(
      item,
      scopeConfig.allocatedInTransit,
    );
    const scopeCountryCode = normalizeDecisionCountry(countryScope)?.code;
    const isV9Country = Boolean(
      scopeCountryCode && isReplenishmentV9Country(scopeCountryCode),
    );
    const v9CountryAlloc =
      scopeCountryCode && isReplenishmentV9Country(scopeCountryCode)
        ? readFourCountryProductionAllocation(item.cells, scopeCountryCode)
        : null;
    const rawUnallocatedPool = readFourCountryUnallocatedPool(item.cells);
    const poolProductionInTransit = numberValue(item, 'productionInTransit');
    const productionInTransit =
      countryScope === 'summary'
        ? poolProductionInTransit
        : countryScope === 'vietnam'
          ? 0
          : (v9CountryAlloc ?? 0);
    const unallocatedPool = rawUnallocatedPool ?? 0;
    const skuAllocationReady =
      countryScope === 'summary'
        ? readFourCountryProductionAllocation(item.cells) !== null
        : isV9Country
          ? v9CountryAlloc !== null
          : false;
    const totalInventory = numberValue(item, scopeConfig.totalInventory);
    const thaiAvailable = numberValue(item, 'thaiAvailableStock');
    const philippinesAvailable = numberValue(item, 'philippinesAvailableStock');
    const idAvailable = numberValue(item, 'idAvailableStock');
    const malaysiaAvailable = numberValue(item, 'malaysiaAvailableStock');
    const vietnamAvailable = numberValue(item, 'vietnamAvailableStock');
    const rawRatio = numberValue(item, scopeConfig.ratio);
    const ratio = rawRatio > 0 ? rawRatio : (sales > 0 ? available / sales : 0);
    const rawCost = item.cells?.cost ?? item.cells?.costPrice;
    const cost =
      rawCost !== undefined && rawCost !== null && rawCost !== '' && !isNaN(Number(rawCost)) && Number(rawCost) > 0
        ? Number(rawCost)
        : null;
    const priceKey = scopeConfig.price30d || 'price30d';
    const rawPrice = item.cells?.[priceKey] ?? item.cells?.price30d ?? item.cells?.customerPrice;
    const numPrice = Number(rawPrice);
    const price30d = !isNaN(numPrice) && numPrice > 0 ? numPrice : null;
    const skuDetail: SkuDetail = {
      item,
      skuCode,
      size: sizeName,
      judgment,
      available,
      sales,
      salesYesterday,
      sales7d,
      sales90d,
      ratio,
      order,
      status,
      statusRank: v9.statusRank,
      statusTooltip,
      v9Warnings: v9.warnings,
      v9Ready: v9.ready,
      v9Supported: v9.supported,
      v9RiskStatus: v9.riskStatus,
      v9CurrentStockout: v9.currentStockout,
      stockoutDate,
      dataDate,
      allocatedInTransit,
      productionInTransit,
      poolProductionInTransit,
      unallocatedPool,
      productionAllocationReady: skuAllocationReady,
      totalInventory,
      cost,
      price30d,
    };

    if (!map.has(spuCode)) {
      const spuWarnings = new Set<string>();
      spuWarningSetMap.set(spuCode, spuWarnings);
      spuCountryDecisionMap.set(spuCode, {
        thai: [],
        philippines: [],
        indonesia: [],
        malaysia: [],
      });
      map.set(spuCode, {
        key: spuCode,
        code: spuCode,
        category,
        gender,
        leafCategory,
        reorderTypes: [],
        image,
        available: 0,
        sales: 0,
        salesYesterday: 0,
        sales7d: 0,
        sales90d: 0,
        order: 0,
        ratio: null,
        trend: null,
        judgment: '观察',
        status: v9.supported ? '未就绪' : '暂不参与',
        statusRank: 0,
        statusTooltip: v9.supported
          ? tStatic('四国补货快照未就绪，请刷新快照', '4-country replenishment snapshot not ready; please refresh')
          : tStatic('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations'),
        v9Ready: false,
        v9Supported: v9.supported,
        v9RiskStatus: '',
        v9Warnings: spuWarnings,
        hasCurrentStockout: false,
        hasReviewOrSpecial: false,
        allocatedInTransit: 0,
        productionInTransit: 0,
        poolProductionInTransit: 0,
        unallocatedPool: 0,
        productionAllocationReady: true,
        totalInventory: 0,
        thaiAvailable: 0,
        philippinesAvailable: 0,
        idAvailable: 0,
        malaysiaAvailable: 0,
        vietnamAvailable: 0,
        countryStatuses: {
          thai: '未就绪',
          philippines: '未就绪',
          indonesia: '未就绪',
          malaysia: '未就绪',
        },
        countryStatusTooltips: {
          thai: tfStatic('{country}：四国补货快照未就绪', '{country}: 4-country snapshot not ready', { country: translateCountryScope('thai') }),
          philippines: tfStatic('{country}：四国补货快照未就绪', '{country}: 4-country snapshot not ready', { country: translateCountryScope('philippines') }),
          indonesia: tfStatic('{country}：四国补货快照未就绪', '{country}: 4-country snapshot not ready', { country: translateCountryScope('indonesia') }),
          malaysia: tfStatic('{country}：四国补货快照未就绪', '{country}: 4-country snapshot not ready', { country: translateCountryScope('malaysia') }),
        },
        countryPositions: {
          thai: '-',
          philippines: '-',
          indonesia: '-',
          malaysia: '-',
          vietnam: '-',
        },
        currentPosition: '-',
        firstOrderDate: null,
        colors: [],
      });
      colorMaps.set(spuCode, new Map());
    }

    const spu = map.get(spuCode)!;
    if (rawFirstOrder) {
      const norm = rawFirstOrder.trim();
      if (norm && norm !== '-' && norm !== '—' && norm !== '未标注') {
        if (!spu.firstOrderDate) {
          spu.firstOrderDate = norm;
        } else {
          const tsNew = Date.parse(norm.replace(/[./]/g, '-'));
          const tsOld = Date.parse(spu.firstOrderDate.replace(/[./]/g, '-'));
          if (!isNaN(tsNew) && (!isNaN(tsOld) ? tsNew < tsOld : true)) {
            spu.firstOrderDate = norm;
          }
        }
      }
    }
    if (reorderType && !spu.reorderTypes.includes(reorderType)) {
      spu.reorderTypes.push(reorderType);
    }
    spu.available += available;
    spu.sales += sales;
    spu.salesYesterday += salesYesterday;
    spu.sales7d += sales7d;
    spu.sales90d += sales90d;
    spu.order = roundV9OrderQty(spu.order + order);
    spu.allocatedInTransit += allocatedInTransit;
    spu.productionInTransit += productionInTransit;
    spu.poolProductionInTransit += poolProductionInTransit;
    spu.unallocatedPool += unallocatedPool;
    if (!skuAllocationReady) spu.productionAllocationReady = false;
    spu.totalInventory += totalInventory;
    spu.thaiAvailable += thaiAvailable;
    spu.philippinesAvailable += philippinesAvailable;
    spu.idAvailable += idAvailable;
    spu.malaysiaAvailable += malaysiaAvailable;
    spu.vietnamAvailable += vietnamAvailable;

    const spuCountryDecisions = spuCountryDecisionMap.get(spuCode)!;
    countryStatusScopes.forEach(({ scope }) => {
      spuCountryDecisions[scope].push(
        scope === countryScope
          ? v9
          : resolveV9CellDecision(item.cells, scope as V9DecisionScope),
      );
    });

    const thaiSpu = textValue(item, 'thaiSpuPosition') || textValue(item, 'thailandSpu') || textValue(item, 'thaiProductPosition');
    const phSpu = textValue(item, 'philippinesSpuPosition') || textValue(item, 'philippinesSpu') || textValue(item, 'philippinesProductPosition');
    const idSpu = textValue(item, 'idSpuPosition') || textValue(item, 'indonesiaSpu') || textValue(item, 'idProductPosition');
    const mySpu = textValue(item, 'malaysiaSpuPosition') || textValue(item, 'malaysiaSpu') || textValue(item, 'malaysiaProductPosition');
    const vnSpu = textValue(item, 'vietnamSpuPosition') || textValue(item, 'vietnamSpu') || textValue(item, 'vietnamProductPosition');

    if (thaiSpu && spu.countryPositions.thai === '-') spu.countryPositions.thai = normalizeProductPosition(thaiSpu);
    if (phSpu && spu.countryPositions.philippines === '-') spu.countryPositions.philippines = normalizeProductPosition(phSpu);
    if (idSpu && spu.countryPositions.indonesia === '-') spu.countryPositions.indonesia = normalizeProductPosition(idSpu);
    if (mySpu && spu.countryPositions.malaysia === '-') spu.countryPositions.malaysia = normalizeProductPosition(mySpu);
    if (vnSpu && spu.countryPositions.vietnam === '-') spu.countryPositions.vietnam = normalizeProductPosition(vnSpu);

    const activePos = countryScope === 'thai' ? spu.countryPositions.thai
      : countryScope === 'philippines' ? spu.countryPositions.philippines
      : countryScope === 'indonesia' ? spu.countryPositions.indonesia
      : countryScope === 'malaysia' ? spu.countryPositions.malaysia
      : countryScope === 'vietnam' ? spu.countryPositions.vietnam
      : (spu.countryPositions.thai !== '-' ? spu.countryPositions.thai : (spu.countryPositions.philippines !== '-' ? spu.countryPositions.philippines : (spu.countryPositions.malaysia !== '-' ? spu.countryPositions.malaysia : spu.countryPositions.vietnam)));
    spu.currentPosition = activePos || '-';

    if (image && !spu.image) spu.image = image;
    const skuV9State = toV9StatusState(v9);
    const nextSpuState = pickStrongerV9StatusState(
      spuStatusStateMap.get(spuCode) ?? null,
      skuV9State,
    );
    spuStatusStateMap.set(spuCode, nextSpuState);
    if (v9.ready) {
      spu.v9Ready = true;
      if (v9.riskStatus !== 'ELIMINATED' && v9.riskStatus !== 'HOLD') {
        const spuWarnings = spuWarningSetMap.get(spuCode)!;
        v9.warnings.forEach((warning) => spuWarnings.add(warning));
        if (v9.currentStockout) {
          spu.hasCurrentStockout = true;
          spuStockoutMap.set(spuCode, true);
        }
      }
      if (
        v9.statusRank === 2 ||
        v9.statusRank === 3 ||
        v9.riskStatus === 'REVIEW_REQUIRED' ||
        v9.riskStatus === 'HOLD' ||
        v9.riskStatus === 'UNCLASSIFIED' ||
        v9.riskStatus === 'NO_SALES' ||
        v9.riskStatus === 'ELIMINATED'
      ) {
        spu.hasReviewOrSpecial = true;
      }
    }
    if (judgment === '下单') spu.judgment = '下单';

    const colorMap = colorMaps.get(spuCode)!;
    let colorGroup = colorMap.get(colorName);
    if (!colorGroup) {
      const colorKey = `${spuCode}_${colorName}`;
      colorWarningSetMap.set(colorKey, new Set<string>());
      colorGroup = {
        key: colorKey,
        name: colorName,
        image,
        available: 0,
        sales: 0,
        salesYesterday: 0,
        sales7d: 0,
        sales90d: 0,
        order: 0,
        judgment: '观察',
        status: v9.supported ? '未就绪' : '暂不参与',
        statusRank: 0,
        statusTooltip: v9.supported
          ? tStatic('四国补货快照未就绪，请刷新快照', '4-country replenishment snapshot not ready; please refresh')
          : tStatic('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations'),
        v9Ready: false,
        v9Supported: v9.supported,
        v9RiskStatus: '',
        allocatedInTransit: 0,
        productionInTransit: 0,
        poolProductionInTransit: 0,
        unallocatedPool: 0,
        productionAllocationReady: true,
        skus: [],
      };
      colorMap.set(colorName, colorGroup);
      spu.colors.push(colorGroup);
    }
    colorGroup.available += available;
    colorGroup.sales += sales;
    colorGroup.salesYesterday += salesYesterday;
    colorGroup.sales7d += sales7d;
    colorGroup.sales90d += sales90d;
    colorGroup.order = roundV9OrderQty(colorGroup.order + order);
    colorGroup.allocatedInTransit += allocatedInTransit;
    colorGroup.productionInTransit += productionInTransit;
    colorGroup.poolProductionInTransit += poolProductionInTransit;
    colorGroup.unallocatedPool += unallocatedPool;
    if (!skuAllocationReady) colorGroup.productionAllocationReady = false;
    if (image && !colorGroup.image) colorGroup.image = image;
    const nextColorState = pickStrongerV9StatusState(
      colorStatusStateMap.get(colorGroup.key) ?? null,
      skuV9State,
    );
    colorStatusStateMap.set(colorGroup.key, nextColorState);
    if (v9.ready) {
      colorGroup.v9Ready = true;
      if (v9.riskStatus !== 'ELIMINATED' && v9.riskStatus !== 'HOLD') {
        const colorWarnings = colorWarningSetMap.get(colorGroup.key)!;
        v9.warnings.forEach((warning) => colorWarnings.add(warning));
        if (v9.currentStockout) {
          colorStockoutMap.set(colorGroup.key, true);
        }
      }
    }
    if (judgment === '下单') colorGroup.judgment = '下单';
    colorGroup.skus.push(skuDetail);
  });

  map.forEach((spu, spuCode) => {
    const spuState = spuStatusStateMap.get(spuCode);
    if (spuState) {
      spu.status = spuState.status;
      spu.statusRank = spuState.statusRank;
      spu.v9Ready = spuState.ready;
      spu.v9Supported = spuState.supported;
      spu.v9RiskStatus = spuState.riskStatus;
      spu.statusTooltip = formatGroupV9StatusTooltip(
        spuState,
        spu.order,
        spuWarningSetMap.get(spuCode) ?? new Set<string>(),
        spuStockoutMap.get(spuCode) ?? false,
      );
    }

    const spuCountryDecisions = spuCountryDecisionMap.get(spuCode);
    if (spuCountryDecisions) {
      countryStatusScopes.forEach(({ scope, label }) => {
        const summary = summarizeV9CountryStatus(
          spuCountryDecisions[scope],
          label,
          spu.countryPositions[scope],
        );
        spu.countryStatuses[scope] = summary.shortStatus;
        spu.countryStatusTooltips[scope] = summary.tooltip;
      });
    }

    spu.colors.forEach((color) => {
      const colorState = colorStatusStateMap.get(color.key);
      if (colorState) {
        color.status = colorState.status;
        color.statusRank = colorState.statusRank;
        color.v9Ready = colorState.ready;
        color.v9Supported = colorState.supported;
        color.v9RiskStatus = colorState.riskStatus;
        color.statusTooltip = formatGroupV9StatusTooltip(
          colorState,
          color.order,
          colorWarningSetMap.get(color.key) ?? new Set<string>(),
          colorStockoutMap.get(color.key) ?? false,
        );
      }
    });

    spu.ratio = spu.sales > 0 ? Number((spu.available / spu.sales).toFixed(2)) : null;
    spu.trend = spu.sales7d >= 10 && spu.sales > 0
      ? Number(((spu.sales7d * 30 / 7) / spu.sales - 1).toFixed(4))
      : null;
  });

  return Array.from(map.values());
};

// ==========================================
// 展开详情内容区域
// ==========================================
interface SpuExpandedDetailSectionProps {
  onToggleSpu?: (spuKey: string) => void;
  spu: SpuGroup;
  activeColorGroup: ColorGroup | null;
  colorDistributionData: DistributionDatum[];
  sizeDistributionData: DistributionDatum[];
  selectedColorKey: string | null;
  selectedSkuCode: string | null;
  locatingSkuCode?: string | null;
  expandedDetailsOpen: boolean;
  onSelectColorByKey: (colorKey: string, forceMode?: SkuDecisionDockMode) => void;
  onSelectSkuByCode: (skuCode: string) => void;
  onSelectSku: (sku: SkuDetail) => void;
  onOpenDecisionDetail: (sku: SkuDetail) => void;
  onOpenReplenishment: (item: Item, opts?: { locate?: boolean }) => void;
  onOpenImagePreview: (url: string, title: string) => void;
  onTrackImageHover: (
    e: ReactMouseEvent<HTMLElement>,
    url: string,
    title: string,
  ) => void;
  onClearImageHover: () => void;
  countryScope?: CountryScope;
  onOpenDockTarget?: (target: SkuDecisionDockTarget) => void;
  onOpenTargetMonthly?: (spu: SpuGroup) => void;
  onOpenReorderAllocation?: (spu: SpuGroup) => void;
  onOpenStyleColorPosition?: (spu: SpuGroup) => void;
}

const SpuExpandedDetailSection = React.memo(function SpuExpandedDetailSection({
  spu,
  activeColorGroup,
  colorDistributionData,
  sizeDistributionData,
  selectedColorKey,
  selectedSkuCode,
  locatingSkuCode,
  expandedDetailsOpen,
  onSelectColorByKey,
  onSelectSkuByCode,
  onSelectSku,
  onOpenDecisionDetail,
  onOpenReplenishment,
  onOpenImagePreview,
  onTrackImageHover,
  onClearImageHover,
  countryScope = 'summary',
  onToggleSpu,
  onOpenDockTarget,
  onOpenTargetMonthly,
  onOpenReorderAllocation,
  onOpenStyleColorPosition,
}: SpuExpandedDetailSectionProps) {
  const { isEn, t, tf, td, tc, nf } = useLocale();
  const [contentReady, setContentReady] = useState(false);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      setContentReady(true);
    });
    return () => cancelAnimationFrame(rafId);
  }, [spu.key]);

  const colorGridRef = useRef<HTMLDivElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);

  // 选中颜色变化时，平滑滚动至对应卡片容器中间
  useEffect(() => {
    if (!contentReady || !selectedColorKey) return;
    return scheduleCenterSelectedInContainer(
      colorGridRef.current,
      '.color-sub-card.is-selected',
      'smooth',
    );
  }, [contentReady, selectedColorKey]);

  // 选中 SKU 变化或主动定位时，平滑滚动目标行至表格可视区域
  useEffect(() => {
    if (!contentReady || !selectedSkuCode || !tableScrollRef.current) return;
    const timer = window.setTimeout(() => {
      const row = tableScrollRef.current?.querySelector<HTMLTableRowElement>(
        `tr[data-sku-code="${selectedSkuCode}"]`,
      );
      if (row) {
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [contentReady, selectedSkuCode, activeColorGroup]);
  if (!contentReady) {
    return (
      <div
        className="card-self-expanded-body font-sans spu-expanded-loading-placeholder"
        style={{ minHeight: 220, padding: '14px 16px' }}
      >
        <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
          <div
            style={{
              width: 140,
              height: 64,
              background: 'var(--lt-color-bg-paper, rgba(255,255,255,0.05))',
              borderRadius: 4,
            }}
          />
          <div
            style={{
              width: 140,
              height: 64,
              background: 'var(--lt-color-bg-paper, rgba(255,255,255,0.05))',
              borderRadius: 4,
            }}
          />
        </div>
        <div
          style={{
            width: '100%',
            height: 140,
            background: 'var(--lt-color-bg-paper, rgba(255,255,255,0.05))',
            borderRadius: 4,
          }}
        />
      </div>
    );
  }

  return (
    <div className="card-self-expanded-body font-sans">
      <div className="spu-expanded-layout">
        {/* 左栏：上颜色卡，下码列表 */}
        <div className="spu-expanded-left">
          {/* 上：颜色卡 */}
          <div className="spu-color-cards-container">
            <div ref={colorGridRef} className="color-cards-grid">
              {spu.colors.map((color) => {
                const isSelected = selectedColorKey === color.key;
                const displayColorName = color.name === '默认色' ? t('默认色', 'Default') : td(color.name);
                return (
                  <div
                    key={color.key}
                    className={`color-sub-card ${isSelected ? 'is-selected' : ''}`}
                    onClick={(e) => {
                      if (isTextSelected()) return;
                      centerHorizontalItem(colorGridRef.current, e.currentTarget, 'smooth');
                      onSelectColorByKey(color.key, 'color');
                    }}
                  >
                    <div className="color-card-header-split">
                      <div className="color-card-thumb-col">
                        {color.image ? (
                          <button
                            type="button"
                            className="color-image-preview-trigger"
                            onMouseEnter={(event) =>
                              onTrackImageHover(
                                event,
                                color.image,
                                `${spu.code} · ${displayColorName}`,
                              )
                            }
                            onMouseLeave={onClearImageHover}
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenImagePreview(
                                color.image,
                                `${spu.code} · ${displayColorName}`,
                              );
                            }}
                            title={t('悬浮预览，点击查看大图', 'Hover to preview, click for full image')}
                          >
                            <SpuCardImage
                              src={color.image}
                              alt={displayColorName}
                              size="thumb"
                            />
                          </button>
                        ) : (
                          <div className="color-img-placeholder">
                            {displayColorName.slice(0, 2)}
                          </div>
                        )}
                      </div>

                      <div className="color-card-info-col">
                        <div
                          className="color-name-text font-bold"
                          title={displayColorName}
                        >
                          <span>{displayColorName}</span>
                          {(() => {
                            const posSet = new Set<string>();
                            const posField =
                              INVENTORY_SCOPE_FIELDS[countryScope]
                                ?.productPosition;
                            const skuPosField =
                              countryScope === 'thai'
                                ? 'thaiSkuPosition'
                                : countryScope === 'philippines'
                                  ? 'philippinesSkuPosition'
                                  : countryScope === 'indonesia'
                                    ? 'idSkuPosition'
                                    : countryScope === 'malaysia'
                                      ? 'malaysiaSkuPosition'
                                      : null;
                            const spuPosField =
                              countryScope === 'thai'
                                ? 'thaiSpuPosition'
                                : countryScope === 'philippines'
                                  ? 'philippinesSpuPosition'
                                  : countryScope === 'indonesia'
                                    ? 'idSpuPosition'
                                    : countryScope === 'malaysia'
                                      ? 'malaysiaSpuPosition'
                                      : null;

                            color.skus.forEach((s) => {
                              const raw =
                                (skuPosField ? textValue(s.item, skuPosField) : null) ||
                                (posField ? s.item.cells[posField] : null) ||
                                s.item.cells.productPosition ||
                                (spuPosField ? textValue(s.item, spuPosField) : null);
                              const p = normalizeProductPosition(raw);
                              if (p !== '-') posSet.add(p);
                            });
                            const posList = Array.from(posSet);
                            if (posList.length === 0) {
                              if (spu.currentPosition && spu.currentPosition !== '-') {
                                return (
                                  <PositionBadge
                                    tier={spu.currentPosition}
                                    mini
                                    className="color-header-pos-badge"
                                    title={tf('款定位: {pos}', 'Style Tier: {pos}', { pos: td(spu.currentPosition) })}
                                  />
                                );
                              }
                              return null;
                            }
                            return (
                              <PositionBadge
                                tier={posList.join('/')}
                                mini
                                className="color-header-pos-badge"
                              />
                            );
                          })()}
                          {(() => {
                            if (countryScope === 'vietnam') return null;
                            const isCountry = countryScope !== 'summary';
                            if (isCountry && !color.productionAllocationReady) return null;
                            if (color.productionInTransit <= 0) return null;
                            const rawCountryLabel = isCountry ? scopeFields[countryScope]?.label || '当前国家' : '';
                            const displayCountryLabel = isCountry ? tc(rawCountryLabel) : '';
                            const prodBadgeTitle = isCountry
                              ? `${tf('{country}分到生产: {qty} 件', '{country} Allocated Prod: {qty} pcs', {
                                  country: displayCountryLabel,
                                  qty: nf(color.productionInTransit),
                                })}${
                                  color.poolProductionInTransit > 0
                                    ? `${tf(' · 全池 {qty} 件', ' · Pool {qty} pcs', { qty: nf(color.poolProductionInTransit) })}${
                                        color.productionAllocationReady && color.unallocatedPool > 0
                                          ? tf('（共享余池 {qty} 件）', ' (Shared Pool {qty} pcs)', { qty: nf(color.unallocatedPool) })
                                          : ''
                                      }`
                                    : ''
                                }`
                              : `${tf('采购生产(全池): {qty} 件', 'Production Pool (Full Pool): {qty} pcs', { qty: nf(color.productionInTransit) })}${
                                  color.productionAllocationReady && color.unallocatedPool > 0
                                    ? tf('（含共享余池 {qty} 件）', ' (Incl. Shared Pool {qty} pcs)', { qty: nf(color.unallocatedPool) })
                                    : ''
                                }`;
                            return (
                              <span
                                className="color-header-prod-badge"
                                title={prodBadgeTitle}
                              >
                                {t('产', 'Prod')}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="color-card-badges">
                          {color.status !== '未标注' && color.status !== '' && (
                            <HudStatusBadge
                              status={color.status}
                              title={color.statusTooltip}
                              className="color-status-badge"
                            >
                              {statusLabel(color.status)}
                            </HudStatusBadge>
                          )}
                          {color.order > 0 && (
                            <span className="color-order-badge font-mono">
                              {tf('下单+{qty}', 'Ord +{qty}', { qty: nf(color.order) })}
                            </span>
                          )}
                          <button
                            type="button"
                            className="color-card-compare-icon-btn"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelectColorByKey(color.key, 'color');
                              onOpenDockTarget?.({
                                mode: 'color',
                                colorKey: color.key,
                                colorName: color.name,
                                colorImage: color.image,
                                spuCode: spu.code,
                                spuName: spu.category,
                                spuImage: spu.image,
                                colorSkus: color.skus.map((s) => s.item),
                                spuSkus: spu.colors.flatMap((c) => c.skus.map((s) => s.item)),
                                allSpuColors: spu.colors.map((c) => ({
                                  key: c.key,
                                  name: c.name,
                                  image: c.image,
                                  skus: c.skus.map((s) => s.item),
                                })),
                              });
                            }}
                            title={tf('查看【{color}】颜色侧边明细', 'View [{color}] dock details', { color: displayColorName })}
                            aria-label={tf('查看【{color}】颜色侧边明细', 'View [{color}] dock details', { color: displayColorName })}
                          >
                            <BarChart2 size={11} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="color-card-stats font-mono">
                      <div>
                        <span className="lbl">{t('可用', 'Avail')}</span>
                        <strong>{nf(color.available)}</strong>
                      </div>
                      <div>
                        <span className="lbl">{t('30天销', '30D')}</span>
                        <strong>{nf(color.sales)}</strong>
                      </div>
                      <div>
                        <span className="lbl">{t('7天销', '7D')}</span>
                        <strong>{nf(color.sales7d)}</strong>
                      </div>
                      <div>
                        <span className="lbl">SKU</span>
                        <strong>{nf(color.skus.length)}</strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 下：码列表 */}
          {activeColorGroup && (
            <div className="deep-table-section">
              <div
                ref={tableScrollRef}
                className="table-responsive-wrapper"
                tabIndex={0}
                role="region"
                aria-label={tf('{code} SKU 明细表', '{code} SKU Breakdown Table', {
                  code: spu.code === '未分配款' ? t('未分配款', 'Unassigned') : spu.code,
                })}
              >
                {(() => {
                  const inventoryLabels = resolveScopeInventoryDisplayLabels(countryScope);
                  const transitProdHeader = isEn
                    ? (inventoryLabels.isSummary ? 'Overseas/Prod Pool' : 'Overseas/Alloc Prod')
                    : inventoryLabels.skuTransitProductionHeader;
                  const transitProdTitle = isEn
                    ? (inventoryLabels.isSummary
                        ? 'Overseas Transit / Production Pool (4-Country Alloc + Shared Pool); together with Available = Chain Total'
                        : inventoryLabels.isVietnam
                          ? 'Overseas Transit / Allocated Prod (Vietnam excluded from 4-country production pool)'
                          : 'Overseas Transit / Same-Snapshot 4-Country Allocated Prod (prs); together with Available = Site Total (excl. Shared Pool)')
                    : inventoryLabels.skuTransitProductionHeaderTitle;
                  const totalInvHeader = isEn
                    ? (inventoryLabels.isSummary ? 'Chain Total' : 'Site Total')
                    : inventoryLabels.totalInventoryLabel;
                  const totalInvTitle = isEn
                    ? (inventoryLabels.isSummary
                        ? 'Full-Chain Total = Available + Overseas Transit + Production Pool (incl. Shared Pool)'
                        : inventoryLabels.isVietnam
                          ? 'Site Total = Available + Overseas Transit (Vietnam excluded from 4-country production pool)'
                          : 'Site Total = Available + Overseas Transit + Allocated Prod (excl. Shared Pool)')
                    : inventoryLabels.totalInventoryHeaderTitle;
                  return (
                <table className="spu-v2-detail-table">
                  <thead>
                    <tr>
                      <th className="whitespace-nowrap">{t('SKU编码', 'SKU')}</th>
                      <th className="whitespace-nowrap">{t('尺码', 'Size')}</th>
                      <th className="whitespace-nowrap">{t('定位', 'Tier')}</th>
                      <th className="whitespace-nowrap" title={t('采购成本 / 近30天销售客单价 (元)', 'Cost / 30D Avg Price (CNY)')}>{t('成本/30d客单价', 'Cost/30D Price')}</th>
                      <th className="whitespace-nowrap">{t('可用库存', 'Available')}</th>
                      <th className="whitespace-nowrap" title={transitProdTitle}>{transitProdHeader}</th>
                      <th className="whitespace-nowrap" title={totalInvTitle}>{totalInvHeader}</th>
                      <th className="whitespace-nowrap" title={t('可用库销比 = 可用库存 ÷ 近30天销量 (按月)', 'Available Ratio = Available / 30D Sales (months)')}>
                        {t('可用库销比', 'Avail Ratio')}
                      </th>
                      <th className="whitespace-nowrap text-center" title={t('昨日销量 / 近7天销量 / 近30天销量', 'Yesterday / 7D Sales / 30D Sales')}>
                        {t('昨/7d/30d', 'Yest/7d/30d')}
                      </th>
                      <th className="whitespace-nowrap text-center" title={t('近90天销量', '90D Sales')}>
                        90d
                      </th>
                      <th className="whitespace-nowrap text-center" title={t('变化趋势 = (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1；近7天销量小于 10 或近30天销量为 0 时不计算', 'Trend = (7D Sales × 30 ÷ 7) ÷ 30D Sales − 1; omitted if 7D < 10 or 30D = 0')}>
                        {t('变化趋势', 'Trend')}
                      </th>
                      <th className="whitespace-nowrap" title={t('消费四国补货首次断货日（当前缺货直接标红提示）', '4-Country 1st stockout date (highlighted red if currently out of stock)')}>
                        {t('断货预警', 'Stockout Risk')}
                      </th>
                      <th className="whitespace-nowrap">{t('库存状态', 'Status')}</th>
                      <th className="whitespace-nowrap">{t('操作', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeColorGroup.skus.map((sku) => {
                      const isSummaryScope = countryScope === 'summary';
                      const isVietnamScope = countryScope === 'vietnam';
                      const scopeCode = normalizeDecisionCountry(countryScope)?.code;
                      const productionAllocation = scopeCode
                        ? isReplenishmentV9Country(scopeCode)
                          ? readFourCountryProductionAllocation(sku.item.cells, scopeCode)
                          : null
                        : readFourCountryProductionAllocation(sku.item.cells, undefined);
                      const rawUnallocatedPool = readFourCountryUnallocatedPool(sku.item.cells);
                      const summaryUnallocated = isSummaryScope
                        ? (rawUnallocatedPool !== null
                            ? rawUnallocatedPool
                            : productionAllocation !== null
                              ? Math.max(0, sku.productionInTransit - productionAllocation)
                              : 0)
                        : 0;
                      const productionDisplayText = isSummaryScope
                        ? nf(sku.productionInTransit)
                        : isVietnamScope || productionAllocation === null
                          ? '—'
                          : nf(productionAllocation);
                      const productionCellTitle = isSummaryScope
                        ? `${tf('海外在途: {overseas} · 采购生产(全池): {prod}', 'Overseas: {overseas} · Prod Pool: {prod}', {
                            overseas: nf(sku.allocatedInTransit),
                            prod: nf(sku.productionInTransit),
                          })}${
                            productionAllocation !== null
                              ? tf('（四国已分 {alloc} + 共享余池 {pool}）', ' (4-Site {alloc} + Shared Pool {pool})', {
                                  alloc: nf(productionAllocation),
                                  pool: nf(summaryUnallocated),
                                })
                              : summaryUnallocated > 0
                                ? tf('（含共享余池 {pool}）', ' (Incl. Shared Pool {pool})', { pool: nf(summaryUnallocated) })
                                : ''
                          }`
                        : isVietnamScope
                          ? tf('海外在途: {overseas} · 分到生产: —（越南暂不参与四国生产池分配）', 'Overseas: {overseas} · Alloc Prod: — (Vietnam excluded from 4-country pool)', {
                              overseas: nf(sku.allocatedInTransit),
                            })
                          : `${tf('海外在途: {overseas} · 分到生产: {alloc}', 'Overseas: {overseas} · Alloc Prod: {alloc}', {
                              overseas: nf(sku.allocatedInTransit),
                              alloc: productionDisplayText,
                            })}${
                              productionAllocation === null
                                ? t('（四国补货快照未就绪或缺少分配结果）', ' (4-country snapshot not ready or allocation missing)')
                                : sku.poolProductionInTransit > 0
                                  ? `${tf(' · 全池采购生产: {pool}', ' · Full Pool: {pool}', { pool: nf(sku.poolProductionInTransit) })}${
                                      sku.unallocatedPool > 0
                                        ? tf('（共享余池 {shared}）', ' (Shared Pool {shared})', { shared: nf(sku.unallocatedPool) })
                                        : ''
                                    }`
                                  : ''
                            }`;
                      const isAlarm = sku.order > 0 || sku.statusRank >= 6;
                      const isSelected = selectedSkuCode === sku.skuCode;
                      const isLocating = locatingSkuCode === sku.skuCode;
                      const forecast = stockoutForecast(
                        sku.stockoutDate,
                        sku.dataDate,
                        {
                          supported: sku.v9Supported,
                          ready: sku.v9Ready,
                          currentStockout: sku.v9CurrentStockout,
                          shortStatus: sku.status,
                        },
                      );
                      const skuTrend = computeTrend(sku.sales7d, sku.sales);
                      const skuTrendInfo = formatTrend(skuTrend);

                      return (
                        <tr
                          key={sku.skuCode}
                          data-sku-code={sku.skuCode}
                          className={`${isAlarm ? 'row-alarm' : ''} ${isSelected ? 'is-sku-selected' : ''} ${isLocating ? 'is-locating-pulse' : ''}`}
                          onClick={() => {
                            if (isTextSelected()) return;
                            onOpenDecisionDetail(sku);
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          <td
                            className="font-mono font-bold text-main whitespace-nowrap"
                            onClick={(event) => event.stopPropagation()}
                            onMouseDown={(event) => event.stopPropagation()}
                          >
                            <CopyableCode
                              code={sku.skuCode}
                              label="SKU"
                              className="sku-code-copy-btn"
                              textClassName="spu-v2-sku-code"
                              iconSize={11}
                            />
                          </td>
                          <td className="whitespace-nowrap">
                            <span className="size-badge">{sku.size === '均码' ? t('均码', 'OS') : td(sku.size)}</span>
                          </td>
                          <td className="text-center whitespace-nowrap">
                            {(() => {
                              const posField =
                                INVENTORY_SCOPE_FIELDS[countryScope]
                                  ?.productPosition;
                              const skuPosField =
                                countryScope === 'thai'
                                  ? 'thaiSkuPosition'
                                  : countryScope === 'philippines'
                                    ? 'philippinesSkuPosition'
                                    : countryScope === 'indonesia'
                                      ? 'idSkuPosition'
                                      : countryScope === 'malaysia'
                                        ? 'malaysiaSkuPosition'
                                        : null;
                              const spuPosField =
                                countryScope === 'thai'
                                  ? 'thaiSpuPosition'
                                  : countryScope === 'philippines'
                                    ? 'philippinesSpuPosition'
                                    : countryScope === 'indonesia'
                                      ? 'idSpuPosition'
                                      : countryScope === 'malaysia'
                                        ? 'malaysiaSpuPosition'
                                        : null;

                              const skuPosRaw = skuPosField
                                ? textValue(sku.item, skuPosField)
                                : null;
                              const spuPosRaw = spuPosField
                                ? textValue(sku.item, spuPosField)
                                : null;
                              const legacyPos =
                                (posField ? sku.item.cells[posField] : null) ||
                                sku.item.cells.productPosition;

                              let displayPos = skuPosRaw || legacyPos;
                              if (
                                (!displayPos || displayPos === '-') &&
                                countryScope === 'summary'
                              ) {
                                const allCountrySkuPos = [
                                  textValue(sku.item, 'thaiSkuPosition'),
                                  textValue(sku.item, 'philippinesSkuPosition'),
                                  textValue(sku.item, 'idSkuPosition'),
                                  textValue(sku.item, 'malaysiaSkuPosition'),
                                ].filter(
                                  (v) => v && v !== '-' && v !== '未标注',
                                );
                                if (allCountrySkuPos.length > 0) {
                                  displayPos = Array.from(
                                    new Set(allCountrySkuPos),
                                  ).join('/');
                                }
                              }
                              if (!displayPos || displayPos === '-') {
                                displayPos = spuPosRaw || '-';
                              }

                              const tooltip = [
                                spuPosRaw
                                  ? tf('款定位: {pos}', 'Style Tier: {pos}', { pos: td(spuPosRaw) })
                                  : spu.currentPosition !== '-'
                                    ? tf('款定位: {pos}', 'Style Tier: {pos}', { pos: td(spu.currentPosition) })
                                    : '',
                                skuPosRaw ? tf('SKU定位: {pos}', 'SKU Tier: {pos}', { pos: td(skuPosRaw) }) : '',
                              ]
                                .filter(Boolean)
                                .join(' · ');

                              return (
                                <div
                                  className="sku-pos-cell-wrap"
                                  title={tooltip || tf('定位: {pos}', 'Tier: {pos}', { pos: td(String(displayPos)) })}
                                >
                                  <PositionBadge
                                    tier={String(displayPos)}
                                    mini
                                  />
                                  {spuPosRaw &&
                                    spuPosRaw !== displayPos &&
                                    displayPos !== '-' && (
                                      <span
                                        className="sku-spu-pos-sub"
                                        title={tf('款定位: {pos}', 'Style Tier: {pos}', { pos: td(spuPosRaw) })}
                                      >
                                        {td(spuPosRaw)}
                                      </span>
                                    )}
                                </div>
                              );
                            })()}
                          </td>
                          <td
                            className="font-mono text-center text-xs whitespace-nowrap"
                            title={tf('成本: {cost} · 30d客单价: {price}', 'Cost: {cost} · 30D Price: {price}', {
                              cost: sku.cost !== null ? `¥${sku.cost}` : '—',
                              price: sku.price30d !== null ? `¥${sku.price30d}` : '—',
                            })}
                          >
                            <span className="font-medium text-foreground">
                              {sku.cost !== null ? `¥${formatPrice(sku.cost)}` : '—'}
                            </span>
                            <span className="text-muted-foreground/60 mx-1">/</span>
                            <span className="text-muted-foreground">
                              {sku.price30d !== null ? `¥${formatPrice(sku.price30d)}` : '—'}
                            </span>
                          </td>
                          <td className="font-mono font-bold font-large text-primary whitespace-nowrap">
                            {nf(sku.available)}
                          </td>
                          <td
                            className="font-mono text-center text-xs whitespace-nowrap"
                            title={productionCellTitle}
                          >
                            <span className="font-medium text-muted">
                              {nf(sku.allocatedInTransit)}
                            </span>
                            <span className="text-muted-foreground/60 mx-1">/</span>
                            <span className="text-muted">
                              {productionDisplayText}
                            </span>
                            {isSummaryScope && summaryUnallocated > 0 && (
                              <span className="sku-pool-hint-tag">{tf('余{qty}', 'Pool {qty}', { qty: nf(summaryUnallocated) })}</span>
                            )}
                          </td>
                          <td
                            className="font-mono whitespace-nowrap"
                            title={
                              isSummaryScope
                                ? tf('全链总库存 = 可用 {avail} + 海外在途 {overseas} + 采购生产(全池) {prod}', 'Chain Total = Avail {avail} + Overseas {overseas} + Prod Pool {prod}', {
                                    avail: nf(sku.available),
                                    overseas: nf(sku.allocatedInTransit),
                                    prod: nf(sku.productionInTransit),
                                  })
                                : isVietnamScope
                                  ? tf('站点总库存 = 可用 {avail} + 海外在途 {overseas}', 'Site Total = Avail {avail} + Overseas {overseas}', {
                                      avail: nf(sku.available),
                                      overseas: nf(sku.allocatedInTransit),
                                    })
                                  : productionAllocation === null
                                    ? tf('站点总库存 = 可用 {avail} + 海外在途 {overseas}（分到生产未就绪）', 'Site Total = Avail {avail} + Overseas {overseas} (Alloc Prod not ready)', {
                                        avail: nf(sku.available),
                                        overseas: nf(sku.allocatedInTransit),
                                      })
                                    : tf('站点总库存 = 可用 {avail} + 海外在途 {overseas} + 分到生产 {alloc}（不含共享余池）', 'Site Total = Avail {avail} + Overseas {overseas} + Alloc Prod {alloc} (excl. Shared Pool)', {
                                        avail: nf(sku.available),
                                        overseas: nf(sku.allocatedInTransit),
                                        alloc: nf(productionAllocation),
                                      })
                            }
                          >
                            {nf(sku.totalInventory)}
                          </td>
                          <td
                            className="font-mono whitespace-nowrap"
                            title={sku.ratio > 0 ? tf('可用库销比: {val}月', 'Avail Ratio: {val}mo', { val: sku.ratio.toFixed(2) }) : t('可用库销比: —', 'Avail Ratio: —')}
                          >
                            {sku.ratio > 0 ? sku.ratio.toFixed(2) : '—'}
                          </td>
                          <td
                            className="font-mono text-center text-xs whitespace-nowrap"
                            title={tf('昨日销量: {y} · 7天销量: {s7} · 30天销量: {s30}', 'Yesterday: {y} · 7D: {s7} · 30D: {s30}', {
                              y: nf(sku.salesYesterday),
                              s7: nf(sku.sales7d),
                              s30: nf(sku.sales),
                            })}
                          >
                            <span className="font-medium text-foreground">
                              {nf(sku.salesYesterday)}
                            </span>
                            <span className="text-muted-foreground/60 mx-1">/</span>
                            <span className="text-muted-foreground">
                              {nf(sku.sales7d)}
                            </span>
                            <span className="text-muted-foreground/60 mx-1">/</span>
                            <span className="text-muted-foreground">
                              {nf(sku.sales)}
                            </span>
                          </td>
                          <td
                            className="font-mono text-center text-xs whitespace-nowrap"
                            title={tf('近90天销量: {s90}', '90D Sales: {s90}', { s90: nf(sku.sales90d) })}
                          >
                            {nf(sku.sales90d)}
                          </td>
                          <td
                            className="font-mono text-center text-xs whitespace-nowrap"
                            title={skuTrendInfo.title}
                          >
                            <span className={`font-semibold ${skuTrendInfo.className}`}>
                              {skuTrendInfo.text}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            <span
                              className={`days-pill ${forecast.tone} whitespace-nowrap`}
                              title={forecast.title}
                            >
                              {forecast.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            <HudStatusBadge
                              status={sku.status}
                              title={sku.statusTooltip}
                            >
                              {td(sku.status)}
                            </HudStatusBadge>
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="spu-v2-table-action-group">
                              <button
                                type="button"
                                className="spu-v2-detail-trigger"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onOpenDecisionDetail(sku);
                                }}
                              >
                                {t('查看', 'View')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* 右栏：双图表（颜色分布与尺码分布） */}
        <div className="spu-expanded-right">
          <div className="color-distribution-card">
            <div className="distribution-chart-frame">
              <StackedDistributionChart
                data={colorDistributionData}
                onSelect={onSelectColorByKey}
                className="color-distribution-chart"
                visible={expandedDetailsOpen}
                showShareLabels
              />
            </div>
          </div>

          <div className="side-chart-card">
            <div className="distribution-chart-frame">
              <StackedDistributionChart
                data={sizeDistributionData}
                orientation="horizontal"
                onSelect={onSelectSkuByCode}
                className="size-distribution-chart"
                visible={expandedDetailsOpen}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

// ==========================================
// SPU 配置维护下拉菜单（收起 目标/定位/返单 为可展开按钮）
// ==========================================
interface SpuMaintenanceMenuProps {
  spu: SpuGroup;
  onOpenTargetMonthly?: (spu: SpuGroup) => void;
  onOpenStyleColorPosition?: (spu: SpuGroup) => void;
  onOpenReorderAllocation?: (spu: SpuGroup) => void;
}

const SpuMaintenanceMenu = React.memo(function SpuMaintenanceMenu({
  spu,
  onOpenTargetMonthly,
  onOpenStyleColorPosition,
  onOpenReorderAllocation,
}: SpuMaintenanceMenuProps) {
  const { t, tf } = useLocale();
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`spu-maintenance-btn font-mono ${
            open ? 'is-active' : ''
          }`}
          onClick={(event) => {
            event.stopPropagation();
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.stopPropagation();
            }
          }}
          title={tf('展开【{code}】维护菜单（目标 / 定位 / 返单）', 'Open [{code}] maintenance menu (Targets / Tiers / Reorder)', { code: spu.code })}
          aria-label={tf('【{code}】维护菜单', '[{code}] maintenance menu', { code: spu.code })}
        >
          <span>{t('维护', 'Maintain')}</span>
          <ChevronDown
            size={11}
            className={`spu-maintenance-chevron shrink-0 transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>
      </DropdownMenuTrigger>
      {open && (
        <DropdownMenuContent
        align="start"
        sideOffset={5}
        className="spu-maintenance-dropdown-content frosted-popover w-44 p-1 font-sans shadow-xl border border-border/70 rounded-md"
        onClick={(event) => {
          event.stopPropagation();
        }}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
      >
        <DropdownMenuLabel className="spu-maintenance-dropdown-label text-[11px] font-medium text-muted-foreground px-2 py-1 select-none">
          {tf('【{code}】配置维护', '[{code}] Settings', { code: spu.code })}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="my-1 -mx-1 border-t border-border/50" />
        <DropdownMenuItem
          className="spu-maintenance-menu-item cursor-pointer flex items-center gap-2 px-2 py-1.5 text-xs rounded-sm transition-colors hover:bg-accent focus:bg-accent hover:text-accent-foreground select-none"
          onClick={(event) => {
            event.stopPropagation();
            setOpen(false);
            onOpenTargetMonthly?.(spu);
          }}
          title={tf('前往【{code}】目标月度维护', 'Go to [{code}] monthly targets', { code: spu.code })}
        >
          <Target size={13} className="shrink-0 text-amber-500" />
          <div className="flex flex-col flex-1 min-w-0">
            <span className="font-medium text-foreground text-xs leading-tight">
              {t('目标月度维护', 'Monthly Targets')}
            </span>
            <span className="text-[10px] text-muted-foreground leading-tight">
              {t('月度目标与进度', 'Monthly targets & progress')}
            </span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="spu-maintenance-menu-item cursor-pointer flex items-center gap-2 px-2 py-1.5 text-xs rounded-sm transition-colors hover:bg-accent focus:bg-accent hover:text-accent-foreground select-none"
          onClick={(event) => {
            event.stopPropagation();
            setOpen(false);
            onOpenStyleColorPosition?.(spu);
          }}
          title={tf('前往【{code}】款号颜色定位维护', 'Go to [{code}] style & color tiers', { code: spu.code })}
        >
          <Tags size={13} className="shrink-0 text-sky-500" />
          <div className="flex flex-col flex-1 min-w-0">
            <span className="font-medium text-foreground text-xs leading-tight">
              {t('款色定位维护', 'Style & Color Tier')}
            </span>
            <span className="text-[10px] text-muted-foreground leading-tight">
              {t('款与颜色货盘定位', 'Style & color tier settings')}
            </span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="spu-maintenance-menu-item cursor-pointer flex items-center gap-2 px-2 py-1.5 text-xs rounded-sm transition-colors hover:bg-accent focus:bg-accent hover:text-accent-foreground select-none"
          onClick={(event) => {
            event.stopPropagation();
            setOpen(false);
            onOpenReorderAllocation?.(spu);
          }}
          title={tf('前往【{code}】返单比例维护', 'Go to [{code}] reorder ratios', { code: spu.code })}
        >
          <Percent size={13} className="shrink-0 text-emerald-500" />
          <div className="flex flex-col flex-1 min-w-0">
            <span className="font-medium text-foreground text-xs leading-tight">
              {t('返单比例维护', 'Reorder Ratio')}
            </span>
            <span className="text-[10px] text-muted-foreground leading-tight">
              {t('建议返单配比规则', 'Reorder allocation rules')}
            </span>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
});

// ==========================================
// 单张常规 SPU 卡片
// ==========================================
interface SpuCardItemProps {
  spu: SpuGroup;
  index: number;
  isSelected: boolean;
  staggerDelay?: string;
  onToggleSpu: (spuKey: string) => void;
  setSpuCardRef: (key: string, el: HTMLDivElement | null) => void;
  countryScope?: CountryScope;
  onOpenTargetMonthly?: (spu: SpuGroup) => void;
  onOpenReorderAllocation?: (spu: SpuGroup) => void;
  onOpenStyleColorPosition?: (spu: SpuGroup) => void;
  onContextMenu?: (e: React.MouseEvent, spu: SpuGroup) => void;
}

const SpuCardItem = React.memo(function SpuCardItem({
  spu,
  index,
  isSelected,
  staggerDelay = '0s',
  onToggleSpu,
  setSpuCardRef,
  countryScope = 'summary',
  onOpenTargetMonthly,
  onOpenReorderAllocation,
  onOpenStyleColorPosition,
  onContextMenu,
}: SpuCardItemProps) {
  const { isEn, t, tf, td, tc, nf } = useLocale();
  const spuTrend = computeTrend(spu.sales7d, spu.sales);
  const spuTrendInfo = formatTrend(spuTrend);
  const isCountry = countryScope !== 'summary';
  const rawCountryLabel = isCountry ? scopeFields[countryScope]?.label || '当前国家' : '';
  const displayCountryLabel = isCountry ? tc(rawCountryLabel) : '';
  const rawProdMetric = formatSpuProductionMetric({
    countryScope,
    productionInTransit: spu.productionInTransit,
    poolProductionInTransit: spu.poolProductionInTransit,
    unallocatedPool: spu.unallocatedPool,
    countryLabel: rawCountryLabel,
    isReady:
      countryScope === 'summary' || countryScope === 'vietnam'
        ? true
        : spu.productionAllocationReady,
  });
  const productionLabel = td(rawProdMetric.label);
  const productionUnavailable = rawProdMetric.isUnavailable;
  const productionDisplayValue = productionUnavailable ? rawProdMetric.displayValue : nf(spu.productionInTransit);
  const productionTooltip = !isEn
    ? rawProdMetric.tooltip
    : countryScope === 'vietnam'
      ? `Vietnam excluded from 4-country production pool (counted as 0)${
          spu.poolProductionInTransit > 0 ? ` · 4-Country Pool: ${nf(spu.poolProductionInTransit)} pcs` : ''
        }`
      : isCountry && !spu.productionAllocationReady
        ? `${displayCountryLabel} Allocated Prod: — (4-country snapshot not ready)${
            spu.poolProductionInTransit > 0 ? ` · Full Pool Prod: ${nf(spu.poolProductionInTransit)} pcs` : ''
          }`
        : isCountry
          ? `${displayCountryLabel} Allocated Prod: ${nf(spu.productionInTransit)} pcs${
              spu.poolProductionInTransit > 0
                ? ` · Full Pool Prod: ${nf(spu.poolProductionInTransit)} pcs${
                    spu.productionAllocationReady && spu.unallocatedPool > 0
                      ? ` (Shared Pool: ${nf(spu.unallocatedPool)} pcs)`
                      : ''
                  }`
                : ''
            }`
          : `Production Pool (Full Pool): ${nf(spu.productionInTransit)} pcs${
              spu.unallocatedPool > 0 ? ` (Incl. Shared Pool: ${nf(spu.unallocatedPool)} pcs)` : ''
            }`;
  const totalInventoryTitle =
    countryScope === 'summary'
      ? tf('全链总库存 = 可用 {avail} + 海外在途 {overseas} + 采购生产(全池) {prod}', 'Chain Total = Avail {avail} + Overseas {overseas} + Prod Pool {prod}', {
          avail: nf(spu.available),
          overseas: nf(spu.allocatedInTransit),
          prod: nf(spu.productionInTransit),
        })
      : countryScope === 'vietnam'
        ? tf('越南站点总库存 = 可用 {avail} + 海外在途 {overseas}', 'Vietnam Site Total = Avail {avail} + Overseas {overseas}', {
            avail: nf(spu.available),
            overseas: nf(spu.allocatedInTransit),
          })
        : !spu.productionAllocationReady
          ? tf('{country}站点总库存 = 可用 {avail} + 海外在途 {overseas}（分到生产未就绪）', '{country} Site Total = Avail {avail} + Overseas {overseas} (Alloc Prod not ready)', {
              country: displayCountryLabel,
              avail: nf(spu.available),
              overseas: nf(spu.allocatedInTransit),
            })
          : tf('{country}站点总库存 = 可用 {avail} + 海外在途 {overseas} + 分到生产 {prod}（不含共享余池）', '{country} Site Total = Avail {avail} + Overseas {overseas} + Alloc Prod {prod} (excl. Shared Pool)', {
              country: displayCountryLabel,
              avail: nf(spu.available),
              overseas: nf(spu.allocatedInTransit),
              prod: nf(spu.productionInTransit),
            });
  const displayCategory = spu.category === '未分类' ? t('未分类', 'Uncategorized') : td(spu.category);

  return (
    <div
      data-spu-key={spu.key}
      ref={(element) => setSpuCardRef(spu.key, element)}
      className={`spu-v2-card ${isSelected ? 'is-selected' : ''}`}
      onContextMenu={(e) => onContextMenu?.(e, spu)}
      style={
        {
          '--stagger-delay': staggerDelay,
        } as React.CSSProperties
      }
    >
      <div
        className="spu-card-header-stage"
        onClick={() => {
          if (isTextSelected()) return;
          onToggleSpu(spu.key);
        }}
      >
        <div className="spu-card-header-flex">
          <div
            className="spu-v2-card-poster"
            onClick={(event) => {
              if (isTextSelected()) return;
              event.stopPropagation();
              onToggleSpu(spu.key);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              onToggleSpu(spu.key);
            }}
            role="button"
            tabIndex={0}
            title={t('点击展开该款', 'Click to expand style')}
            aria-label={tf('展开 {code}', 'Expand {code}', { code: spu.code })}
          >
            {spu.image ? (
              <SpuCardImage
                src={spu.image}
                alt={spu.code}
                size="card"
              />
            ) : (
              <div className="no-image-placeholder">
                <span>{displayCategory || t('样品', 'Sample')}</span>
              </div>
            )}

            <span className="poster-category-tag" title={displayCategory}>
              {displayCategory}
            </span>

            <div className="poster-badges">
              <span
                className={`badge-status badge-${statusBadgeTone(spu.status)}${statusBadgeTone(spu.status) === 'neutral' ? ' hud-badge--neutral' : ''}`}
                title={spu.statusTooltip}
              >
                {statusLabel(spu.status)}
              </span>
              {countryScope !== 'summary' &&
                spu.currentPosition &&
                spu.currentPosition !== '-' && (
                  <PositionBadge
                    tier={spu.currentPosition}
                    className="spu-main-pos-badge"
                    title={tf('当前站点款定位: {pos}', 'Site Style Tier: {pos}', { pos: td(spu.currentPosition) })}
                  />
                )}
            </div>

            <div
              className="poster-bottom-bar"
              onClick={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <CopyableCode
                code={spu.code}
                label={t('款号', 'Style')}
                className="spu-code-copy-btn"
                textClassName="spu-code-title font-mono"
                iconSize={12}
              />
            </div>
          </div>

          <div className="spu-v2-card-body">
            <div className="kpi-metric-row">
              <div className="kpi-item">
                <span className="kpi-label">{t('可用库存', 'Available')}</span>
                <span className="kpi-value font-mono">
                  {nf(spu.available)}
                </span>
                <span className="kpi-sub font-mono">
                  {tf('30天销 {val}', '30D {val}', { val: nf(spu.sales) })}
                </span>
              </div>

              <div className={`kpi-item ${spu.order > 0 ? 'alarm' : ''}`}>
                <span className="kpi-label">{t('建议下单量', 'Rec. Order')}</span>
                <span
                  className="kpi-value font-mono"
                  title={
                    !spu.v9Supported
                      ? t('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations')
                      : !spu.v9Ready
                        ? t('四国补货快照未就绪', '4-country replenishment snapshot not ready')
                        : undefined
                  }
                >
                  {spu.v9Supported && spu.v9Ready ? (
                    <>
                      {spu.order > 0 && '+'}
                      {nf(spu.order)}
                    </>
                  ) : (
                    '—'
                  )}
                </span>
                <span className="kpi-sub font-mono">
                  {tf('7天销 {val}', '7D {val}', { val: nf(spu.sales7d) })}
                </span>
              </div>
            </div>

            <div
              className="spu-card-secondary-metrics font-mono"
              aria-label={t('款号库存构成', 'Style inventory breakdown')}
            >
              <span>
                <small>{t('海外在途', 'Overseas')}</small>
                <b>{nf(spu.allocatedInTransit)}</b>
              </span>
              <span title={productionTooltip}>
                <small>{productionLabel}</small>
                <b className={productionUnavailable ? 'text-muted-foreground' : undefined}>{productionDisplayValue}</b>
              </span>
              <span title={totalInventoryTitle}>
                <small>{t('总库存', 'Total')}</small>
                <b>{nf(spu.totalInventory)}</b>
              </span>
            </div>

            <SpuCountryOverview spu={spu} variant="compact" />

            <div className="spu-expand-footer">
              <span
                className={`spu-footer-trend font-mono font-semibold ${spuTrendInfo.className}`}
                title={spuTrendInfo.title}
                aria-label={tf('变化趋势 {text}', 'Trend {text}', { text: spuTrendInfo.text })}
              >
                {spuTrendInfo.text}
              </span>
              <div className="spu-expand-footer-actions">
              <div className="spu-quick-nav-group">
                <SpuMaintenanceMenu
                  spu={spu}
                  onOpenTargetMonthly={onOpenTargetMonthly}
                  onOpenStyleColorPosition={onOpenStyleColorPosition}
                  onOpenReorderAllocation={onOpenReorderAllocation}
                />
              </div>
              <button
                type="button"
                className="expand-trigger-btn font-mono"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleSpu(spu.key);
                }}
                aria-label={isSelected ? t('收起卡片', 'Collapse card') : t('展开颜色维度', 'Expand color variants')}
              >
                {isSelected ? t('收起 ▲', 'Collapse ▲') : tf('展开 {count} 色 ▼', '{count} Colors ▼', { count: spu.colors.length })}
              </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

// ==========================================
// 全宽展开态大卡片
// ==========================================
interface SpuExpandedCardProps {
  spu: SpuGroup;
  activeColorGroup: ColorGroup | null;
  colorDistributionData: DistributionDatum[];
  sizeDistributionData: DistributionDatum[];
  selectedColorKey: string | null;
  selectedSkuCode: string | null;
  locatingSkuCode?: string | null;
  isLocatingPulse?: boolean;
  expandedDetailsOpen: boolean;
  onToggleSpu: (spuKey: string) => void;
  onSelectColorByKey: (colorKey: string, forceMode?: SkuDecisionDockMode) => void;
  onSelectSkuByCode: (skuCode: string) => void;
  onSelectSku: (sku: SkuDetail) => void;
  onOpenDecisionDetail: (sku: SkuDetail) => void;
  onOpenReplenishment: (item: Item, opts?: { locate?: boolean }) => void;
  onOpenImagePreview: (url: string, title: string) => void;
  onTrackImageHover: (
    e: ReactMouseEvent<HTMLElement>,
    url: string,
    title: string,
  ) => void;
  onClearImageHover: () => void;
  setExpandedCardRef: (key: string, el: HTMLDivElement | null) => void;
  countryScope?: CountryScope;
  onOpenDockTarget?: (target: SkuDecisionDockTarget) => void;
  onOpenTargetMonthly?: (spu: SpuGroup) => void;
  onOpenReorderAllocation?: (spu: SpuGroup) => void;
  onOpenStyleColorPosition?: (spu: SpuGroup) => void;
  onContextMenu?: (e: React.MouseEvent, spu: SpuGroup, colorName?: string) => void;
}

const SpuExpandedCard = React.memo(function SpuExpandedCard({
  spu,
  activeColorGroup,
  colorDistributionData,
  sizeDistributionData,
  selectedColorKey,
  selectedSkuCode,
  locatingSkuCode,
  isLocatingPulse = false,
  expandedDetailsOpen,
  onToggleSpu,
  onSelectColorByKey,
  onSelectSkuByCode,
  onSelectSku,
  onOpenDecisionDetail,
  onOpenReplenishment,
  onOpenImagePreview,
  onTrackImageHover,
  onClearImageHover,
  setExpandedCardRef,
  countryScope = 'summary',
  onOpenDockTarget,
  onOpenTargetMonthly,
  onOpenReorderAllocation,
  onOpenStyleColorPosition,
  onContextMenu,
}: SpuExpandedCardProps) {
  const { isEn, t, tf, td, tc, nf } = useLocale();
  const bannerImage = activeColorGroup?.image || spu.image;
  const displayActiveColorName = activeColorGroup
    ? (activeColorGroup.name === '默认色' ? t('默认色', 'Default') : activeColorGroup.name)
    : '';
  const bannerPreviewTitle = activeColorGroup
    ? `${spu.code} · ${displayActiveColorName}`
    : tf('款号 {code}', 'Style {code}', { code: spu.code });
  const spuTrend = computeTrend(spu.sales7d, spu.sales);
  const spuTrendInfo = formatTrend(spuTrend);
  const isCountry = countryScope !== 'summary';
  const rawCountryLabel = isCountry ? scopeFields[countryScope]?.label || '当前国家' : '';
  const displayCountryLabel = isCountry ? tc(rawCountryLabel) : '';
  const rawProdMetric = formatSpuProductionMetric({
    countryScope,
    productionInTransit: spu.productionInTransit,
    poolProductionInTransit: spu.poolProductionInTransit,
    unallocatedPool: spu.unallocatedPool,
    countryLabel: rawCountryLabel,
    isReady:
      countryScope === 'summary' || countryScope === 'vietnam'
        ? true
        : spu.productionAllocationReady,
  });
  const productionLabel = td(rawProdMetric.label);
  const productionUnavailable = rawProdMetric.isUnavailable;
  const productionDisplayValue = productionUnavailable ? rawProdMetric.displayValue : nf(spu.productionInTransit);
  const productionPoolHint =
    rawProdMetric.poolHint && spu.unallocatedPool > 0
      ? tf('余池 {val}', 'Pool {val}', { val: nf(spu.unallocatedPool) })
      : undefined;
  const productionTooltip = !isEn
    ? rawProdMetric.tooltip
    : countryScope === 'vietnam'
      ? `Vietnam excluded from 4-country production pool (counted as 0)${
          spu.poolProductionInTransit > 0 ? ` · 4-Country Pool: ${nf(spu.poolProductionInTransit)} pcs` : ''
        }`
      : isCountry && !spu.productionAllocationReady
        ? `${displayCountryLabel} Allocated Prod: — (4-country snapshot not ready)${
            spu.poolProductionInTransit > 0 ? ` · Full Pool Prod: ${nf(spu.poolProductionInTransit)} pcs` : ''
          }`
        : isCountry
          ? `${displayCountryLabel} Allocated Prod: ${nf(spu.productionInTransit)} pcs${
              spu.poolProductionInTransit > 0
                ? ` · Full Pool Prod: ${nf(spu.poolProductionInTransit)} pcs${
                    spu.productionAllocationReady && spu.unallocatedPool > 0
                      ? ` (Shared Pool: ${nf(spu.unallocatedPool)} pcs)`
                      : ''
                  }`
                : ''
            }`
          : `Production Pool (Full Pool): ${nf(spu.productionInTransit)} pcs${
              spu.unallocatedPool > 0 ? ` (Incl. Shared Pool: ${nf(spu.unallocatedPool)} pcs)` : ''
            }`;
  const totalInventoryTitle =
    countryScope === 'summary'
      ? tf('全链总库存 = 可用 {avail} + 海外在途 {overseas} + 采购生产(全池) {prod}', 'Chain Total = Avail {avail} + Overseas {overseas} + Prod Pool {prod}', {
          avail: nf(spu.available),
          overseas: nf(spu.allocatedInTransit),
          prod: nf(spu.productionInTransit),
        })
      : countryScope === 'vietnam'
        ? tf('越南站点总库存 = 可用 {avail} + 海外在途 {overseas}', 'Vietnam Site Total = Avail {avail} + Overseas {overseas}', {
            avail: nf(spu.available),
            overseas: nf(spu.allocatedInTransit),
          })
        : !spu.productionAllocationReady
          ? tf('{country}站点总库存 = 可用 {avail} + 海外在途 {overseas}（分到生产未就绪）', '{country} Site Total = Avail {avail} + Overseas {overseas} (Alloc Prod not ready)', {
              country: displayCountryLabel,
              avail: nf(spu.available),
              overseas: nf(spu.allocatedInTransit),
            })
          : tf('{country}站点总库存 = 可用 {avail} + 海外在途 {overseas} + 分到生产 {prod}（不含共享余池）', '{country} Site Total = Avail {avail} + Overseas {overseas} + Alloc Prod {prod} (excl. Shared Pool)', {
              country: displayCountryLabel,
              avail: nf(spu.available),
              overseas: nf(spu.allocatedInTransit),
              prod: nf(spu.productionInTransit),
            });
  const displayCategory = spu.category === '未分类' ? t('未分类', 'Uncategorized') : td(spu.category);

  return (
    <div
      data-spu-key={spu.key}
      onContextMenu={(e) => onContextMenu?.(e, spu, activeColorGroup?.name)}
      ref={(element) => setExpandedCardRef(spu.key, element)}
      className={`spu-v2-card is-expanded ${isLocatingPulse ? 'is-locating-pulse' : ''}`}
    >
      {/* 展开态卡片头部 Banner */}
      <div className="spu-card-header-stage">
        <div className="spu-card-header-flex">
          <div
            className="spu-v2-card-poster"
            onClick={(event) => {
              if (isTextSelected()) return;
              event.stopPropagation();
              if (bannerImage) {
                onOpenImagePreview(bannerImage, bannerPreviewTitle);
              }
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              if (bannerImage) {
                onOpenImagePreview(bannerImage, bannerPreviewTitle);
              }
            }}
            role={bannerImage ? 'button' : undefined}
            tabIndex={bannerImage ? 0 : -1}
            style={{
              cursor: bannerImage ? 'zoom-in' : 'default',
            }}
            title={bannerImage ? t('点击查看大图', 'Click for full image') : undefined}
            aria-label={bannerImage ? tf('查看 {code} 图片', 'View {code} image', { code: spu.code }) : undefined}
          >
            {bannerImage ? (
              <SpuCardImage
                src={bannerImage}
                alt={spu.code}
                size="card"
                eager
              />
            ) : (
              <div className="no-image-placeholder">
                <span>{displayCategory || t('样品', 'Sample')}</span>
              </div>
            )}

            <span className="poster-category-tag" title={displayCategory}>
              {displayCategory}
            </span>

            <div className="poster-badges">
              {spu.v9Supported && spu.v9Ready && spu.order > 0 && (
                <span className="badge-order font-mono">
                  {tf('需下单 +{qty}', 'Order +{qty}', { qty: nf(spu.order) })}
                </span>
              )}
              <span
                className={`badge-status badge-${statusBadgeTone(spu.status)}${statusBadgeTone(spu.status) === 'neutral' ? ' hud-badge--neutral' : ''}`}
                title={spu.statusTooltip}
              >
                {statusLabel(spu.status)}
              </span>
              {countryScope !== 'summary' &&
                spu.currentPosition &&
                spu.currentPosition !== '-' && (
                  <PositionBadge
                    tier={spu.currentPosition}
                    className="spu-main-pos-badge"
                    title={tf('当前站点款定位: {pos}', 'Site Style Tier: {pos}', { pos: td(spu.currentPosition) })}
                  />
                )}
            </div>

            <div
              className="poster-bottom-bar"
              onClick={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <CopyableCode
                code={spu.code}
                label={t('款号', 'Style')}
                className="spu-code-copy-btn"
                textClassName="spu-code-title font-mono"
                iconSize={12}
              />
            </div>
          </div>

          <div className="spu-v2-card-body">
            <div className="kpi-metric-row">
              <div className="kpi-item">
                <span className="kpi-label">{t('可用库存', 'Available')}</span>
                <span className="kpi-value font-mono">
                  {nf(spu.available)}
                </span>
                <span className="kpi-sub font-mono">
                  {tf('30天销 {val}', '30D {val}', { val: nf(spu.sales) })}
                </span>
              </div>

              <div className={`kpi-item ${spu.order > 0 ? 'alarm' : ''}`}>
                <span className="kpi-label">{t('建议下单量', 'Rec. Order')}</span>
                <span
                  className="kpi-value font-mono"
                  title={
                    !spu.v9Supported
                      ? t('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations')
                      : !spu.v9Ready
                        ? t('四国补货快照未就绪', '4-country replenishment snapshot not ready')
                        : undefined
                  }
                >
                  {spu.v9Supported && spu.v9Ready ? (
                    <>
                      {spu.order > 0 && '+'}
                      {nf(spu.order)}
                    </>
                  ) : (
                    '—'
                  )}
                </span>
                <span className="kpi-sub font-mono">
                  {tf('7天销 {val}', '7D {val}', { val: nf(spu.sales7d) })}
                </span>
              </div>
            </div>

            <div
              className="spu-card-secondary-metrics font-mono"
              aria-label={t('款号库存构成', 'Style inventory breakdown')}
            >
              <span>
                <small>{t('海外在途', 'Overseas')}</small>
                <b>{nf(spu.allocatedInTransit)}</b>
              </span>
              <span title={productionTooltip}>
                <small>{productionLabel}</small>
                <b className={productionUnavailable ? 'text-muted-foreground' : undefined}>{productionDisplayValue}</b>
                {!productionUnavailable && productionPoolHint && (
                  <small className="spu-metric-sub">{productionPoolHint}</small>
                )}
              </span>
              <span title={totalInventoryTitle}>
                <small>{t('总库存', 'Total')}</small>
                <b>{nf(spu.totalInventory)}</b>
              </span>
            </div>

            <div
              className="spu-expanded-top-trend font-mono"
              title={spuTrendInfo.title}
              aria-label={t('动销变化趋势', 'Sales velocity trend')}
            >
              <small>{t('变化趋势', 'Trend')}</small>
              <b className={spuTrendInfo.className}>{spuTrendInfo.text}</b>
            </div>

            <SpuCountryOverview spu={spu} variant="expanded" statusLabel={statusLabel} />

            <div className="spu-expand-footer">
              <button
                type="button"
                className="spu-view-style-detail-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenDockTarget?.({
                    mode: 'spu',
                    spuCode: spu.code,
                    spuName: spu.category,
                    spuImage: spu.image,
                    spuSkus: spu.colors.flatMap((c) => c.skus.map((s) => s.item)),
                    allSpuColors: spu.colors.map((c) => ({
                      key: c.key,
                      name: c.name,
                      image: c.image,
                      skus: c.skus.map((s) => s.item),
                    })),
                  });
                }}
                title={tf('查看【{code}】全款汇总侧边明细', 'View [{code}] full style dock', { code: spu.code })}
                aria-label={tf('【{code}】款明细查看', '[{code}] style dock', { code: spu.code })}
              >
                <Layers size={13} className="shrink-0" />
                <span>{t('款明细查看', 'Style Details')}</span>
              </button>
              <div className="spu-expand-footer-actions">
                <div className="spu-quick-nav-group">
                  <SpuMaintenanceMenu
                    spu={spu}
                    onOpenTargetMonthly={onOpenTargetMonthly}
                    onOpenStyleColorPosition={onOpenStyleColorPosition}
                    onOpenReorderAllocation={onOpenReorderAllocation}
                  />
                </div>
                <button
                  type="button"
                  className="expand-trigger-btn font-mono"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleSpu(spu.key);
                  }}
                  aria-label={t('收起卡片', 'Collapse card')}
                >
                  {t('收起 ▲', 'Collapse ▲')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 展开明细：颜色卡/SKU表格/图表 */}
      <SpuExpandedDetailSection
        spu={spu}
        activeColorGroup={activeColorGroup}
        colorDistributionData={colorDistributionData}
        sizeDistributionData={sizeDistributionData}
        selectedColorKey={selectedColorKey}
        selectedSkuCode={selectedSkuCode}
        locatingSkuCode={locatingSkuCode}
        expandedDetailsOpen={expandedDetailsOpen}
        onSelectColorByKey={onSelectColorByKey}
        onSelectSkuByCode={onSelectSkuByCode}
        onSelectSku={onSelectSku}
        onOpenDecisionDetail={onOpenDecisionDetail}
        onOpenReplenishment={onOpenReplenishment}
        onOpenImagePreview={onOpenImagePreview}
        onTrackImageHover={onTrackImageHover}
        onClearImageHover={onClearImageHover}
        countryScope={countryScope}
        onOpenDockTarget={onOpenDockTarget}
        onOpenTargetMonthly={onOpenTargetMonthly}
        onOpenReorderAllocation={onOpenReorderAllocation}
        onOpenStyleColorPosition={onOpenStyleColorPosition}
      />
    </div>
  );
});

// ==========================================
// 状态筛选 Popover
// ==========================================
interface StatusFilterPopoverProps {
  quickFilter?: QuickFilter;
  selectedStatuses?: QuickFilter[];
  filterStats: Record<QuickFilter, number>;
  onSelect?: (val: QuickFilter) => void;
  onChange?: (vals: QuickFilter[]) => void;
}

const StatusFilterPopover = React.memo(function StatusFilterPopover({
  quickFilter,
  selectedStatuses = [],
  filterStats,
  onSelect,
  onChange,
}: StatusFilterPopoverProps) {
  const { locale, isEn, t, tf } = useLocale();
  const [open, setOpen] = useState(false);

  const activeStatuses = useMemo<QuickFilter[]>(() => {
    if (selectedStatuses && selectedStatuses.length > 0) {
      return selectedStatuses.filter((s): s is QuickFilter => s !== 'all');
    }
    if (quickFilter && quickFilter !== 'all') {
      return [quickFilter];
    }
    return [];
  }, [selectedStatuses, quickFilter]);

  const statusOptions: Array<{
    key: QuickFilter;
    label: string;
    shortLabel: string;
    count: number;
    badgeClass: string;
  }> = useMemo(
    () =>
      getSpuV9StatusFilterOptions(locale).map((opt) => ({
        ...opt,
        count: filterStats[opt.key] ?? 0,
      })),
    [filterStats, locale],
  );

  const triggerValue = useMemo(() => {
    if (activeStatuses.length === 0) return t('全部', 'All');
    if (activeStatuses.length === 1) {
      const opt = statusOptions.find((o) => o.key === activeStatuses[0]);
      return opt?.shortLabel || activeStatuses[0];
    }
    if (activeStatuses.length === 2) {
      const names = activeStatuses.map((k) => {
        const opt = statusOptions.find((o) => o.key === k);
        return opt?.shortLabel || k;
      });
      return names.join(isEn ? ', ' : '、');
    }
    return tf('已选 ({count})', 'Selected ({count})', { count: activeStatuses.length });
  }, [activeStatuses, isEn, statusOptions, t, tf]);

  const allOption = statusOptions.find((o) => o.key === 'all') || statusOptions[0];
  const singleOption = activeStatuses.length === 1 ? statusOptions.find((o) => o.key === activeStatuses[0]) : null;
  const triggerCount = activeStatuses.length === 0 ? allOption?.count : (singleOption ? singleOption.count : null);

  const toggleStatus = (key: QuickFilter) => {
    const next = activeStatuses.includes(key)
      ? activeStatuses.filter((s) => s !== key)
      : [...activeStatuses, key];
    onChange?.(next);
    onSelect?.(next.length === 1 ? next[0] : (next.length === 0 ? 'all' : (next[0] as QuickFilter)));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={'spu-popover-trigger ' + (activeStatuses.length > 0 ? 'active' : '')}
          aria-label={t('状态筛选', 'Status filter')}
        >
          <span className="trigger-label">{t('状态:', 'Status:')}</span>
          <span className="trigger-value">{triggerValue}</span>
          {triggerCount !== null && triggerCount !== undefined && (
            <span className="trigger-count font-mono">
              ({triggerCount})
            </span>
          )}
          {activeStatuses.length > 1 && (
            <span className="trigger-badge font-mono">{activeStatuses.length}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="spu-filter-popover-content status-popover-content"
      >
        <div className="spu-popover-header">
          <span className="popover-title">{t('库存与下单状态', 'Inventory & Order Status')}</span>
          {activeStatuses.length > 0 && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={() => {
                onChange?.([]);
                onSelect?.('all');
              }}
            >
              {t('重置', 'Reset')}
            </button>
          )}
        </div>
        <div className="spu-status-option-list">
          {statusOptions.map((opt) => {
            if (opt.key === 'all') {
              const isAll = activeStatuses.length === 0;
              return (
                <div
                  key={opt.key}
                  role="button"
                  tabIndex={0}
                  className={'spu-status-option-item ' + (isAll ? 'selected' : '')}
                  onClick={() => {
                    onChange?.([]);
                    onSelect?.('all');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChange?.([]);
                      onSelect?.('all');
                    }
                  }}
                >
                  <div className="status-item-left">
                    <span className="status-indicator-dot" />
                    <span className="status-item-label">{opt.label}</span>
                  </div>
                  <span className="status-item-badge font-mono">{opt.count}</span>
                </div>
              );
            }
            const isChecked = activeStatuses.includes(opt.key);
            return (
              <div
                key={opt.key}
                role="button"
                tabIndex={0}
                className={'spu-status-option-item ' + opt.badgeClass + ' ' + (isChecked ? 'selected' : '')}
                onClick={() => toggleStatus(opt.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleStatus(opt.key);
                  }
                }}
              >
                <div className="status-item-left">
                  <Checkbox
                    checked={isChecked}
                    className="mr-1 h-3.5 w-3.5 pointer-events-none"
                    tabIndex={-1}
                  />
                  <span className="status-indicator-dot" />
                  <span className="status-item-label">{opt.label}</span>
                </div>
                <span className="status-item-badge font-mono">{opt.count}</span>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});

export default function SpuOperationsPage({
  rows,
  countryScope = 'summary',
  isActive = true,
  configs = [],
  decisionRowsByLegacyId,
  allSheetItems,
  onlyActiveSku = false,
  onShowAllSkus,
}: {
  rows: Item[];
  countryScope?: CountryScope;
  isActive?: boolean;
  configs?: Config[];
  decisionRowsByLegacyId?: ReadonlyMap<string, DecisionRowV2>;
  allSheetItems?: Item[];
  onlyActiveSku?: boolean;
  onShowAllSkus?: () => void;
}) {
  const { locale, t, tf, td } = useLocale();
  const setActiveExportItems = useSetActiveExportItems();
  const {
    focusedSku,
    focusToken,
    focusSource,
    focusSku,
    clearFocus,
    openReplenishment,
    openTargetMonthly,
    openReorderAllocation,
    openStyleColorPosition,
  } = useSkuFocus();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  // 显式绑定库销看板绝对路径同步 searchParams，消除相对路径 navigate("?" + ...) 在切页过渡时漂移至前序维护页的隐患
  const syncQueryToOperationsRoute = useCallback(
    createOperationsQuerySync(navigate, searchParams, () => isActiveRef.current),
    [navigate, searchParams],
  );

  const querySku = searchParams.get('sku')?.trim() || '';
  const querySpu = searchParams.get('spu')?.trim() || '';
  const queryColor = searchParams.get('color')?.trim() || '';
  const [contextMenuTarget, setContextMenuTarget] =
    useState<MaintenanceContextMenuTarget | null>(null);
  const alignTimersRef = useRef<number[]>([]);
  const [keyword, setKeyword] = useState('');
  const deferredKeyword = useDeferredValue(keyword);
  const [batchSearchTokens, setBatchSearchTokens] = useState<string[]>([]);
  const [batchSearchMode, setBatchSearchMode] = useState<BatchSearchMatchMode>('exact');
  const deferredBatchTokens = useDeferredValue(batchSearchTokens);
  const [selectedStatuses, setSelectedStatuses] = useState<QuickFilter[]>([]);
  const [selectedGenders, setSelectedGenders] = useState<string[]>([]);
  const [selectedPositions, setSelectedPositions] = useState<string[]>([]);
  const [orderJudgmentFilter, setOrderJudgmentFilter] = useState<string>('all');
  const [inTransitTypes, setInTransitTypes] = useState<string[]>([]);

  const quickFilter = selectedStatuses[0] || 'all';
  const selectedGender = selectedGenders[0] || 'all';
  const [selectedLeafCategories, setSelectedLeafCategories] = useState<
    string[]
  >([]);
  const [selectedPmcCategories, setSelectedPmcCategories] = useState<string[]>(
    [],
  );
  const [sales30dMin, setSales30dMin] = useState<string>('');
  const [sales30dMax, setSales30dMax] = useState<string>('');
  const [availableMin, setAvailableMin] = useState<string>('');
  const [availableMax, setAvailableMax] = useState<string>('');
  const [sortBy, setSortBy] = useState<SpuSortKey>(() => getStoredDefaultSpuSortKey());
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [cardColumns, setCardColumns] = useState(() => {
    if (typeof window === 'undefined') return 4;
    if (window.innerWidth <= 768) return 2;
    return Math.max(
      1,
      Math.min(
        5,
        Math.floor(
          (window.innerWidth + SPU_CARD_COLUMN_GAP) /
            (SPU_CARD_MIN_WIDTH + SPU_CARD_COLUMN_GAP),
        ),
      ),
    );
  });
  const [layoutReady, setLayoutReady] = useState(() => typeof window !== 'undefined');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [isMobileScreen, setIsMobileScreen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(max-width: 768px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mql = window.matchMedia('(max-width: 768px)');
    const handler = (e: MediaQueryListEvent) => setIsMobileScreen(e.matches);
    if (mql.addEventListener) {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    } else {
      mql.addListener(handler);
      return () => mql.removeListener(handler);
    }
  }, []);

  const isMobile = isMobileScreen || cardColumns === 1;

  // 卡片视口错落进入动画控制：渲染期同步捕获 active 跃迁，首帧即生效目标动画类名，并尊重 prefers-reduced-motion
  const [prevIsActive, setPrevIsActive] = useState(isActive);
  const [isEntering, setIsEntering] = useState(() => {
    if (typeof window === 'undefined') return false;
    return isActive && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  if (isActive !== prevIsActive) {
    setPrevIsActive(isActive);
    if (isActive) {
      const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setIsEntering(!reduced);
    } else {
      setIsEntering(false);
    }
  }

  useEffect(() => {
    if (isEntering) {
      const timer = window.setTimeout(() => setIsEntering(false), 650);
      return () => window.clearTimeout(timer);
    }
  }, [isEntering]);

  // 当前展开的目标款 Key 与 DOM 中正在渲染的展开款 Key
  const [expandedSpuKey, setExpandedSpuKey] = useState<string | null>(null);
  const [renderedExpandedKey, setRenderedExpandedKey] = useState<string | null>(
    null,
  );
  const [expandedDetailsOpen, setExpandedDetailsOpen] = useState(false);
  const [selectedColorKey, setSelectedColorKey] = useState<string | null>(null);
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(null);
  const [locatingSpuKey, setLocatingSpuKey] = useState<string | null>(null);
  const [locatingSkuCode, setLocatingSkuCode] = useState<string | null>(null);
  const locateHighlightTimerRef = useRef<number | null>(null);
  const locateTimersRef = useRef<number[]>([]);
  const clearLocateTimers = useCallback(() => {
    if (locateTimersRef.current.length > 0) {
      locateTimersRef.current.forEach((t) => window.clearTimeout(t));
      locateTimersRef.current = [];
    }
  }, []);
  const [activeDockTarget, setActiveDockTarget] = useState<SkuDecisionDockTarget | null>(null);
  const [drawerClosing, setDrawerClosing] = useState(false);
  const drawerCloseTimerRef = useRef<number | null>(null);
  const cancelPendingDrawerClose = useCallback(() => {
    if (drawerCloseTimerRef.current !== null) {
      window.clearTimeout(drawerCloseTimerRef.current);
      drawerCloseTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => cancelPendingDrawerClose(), [cancelPendingDrawerClose]);

  const [hoveredImage, setHoveredImage] = useState<ImageHoverPreview>();
  const { activeImage, openImagePreview, closeImagePreview } =
    useImagePreview();

  const pageRef = useRef<HTMLDivElement | null>(null);
  const flowListRef = useRef<HTMLDivElement | null>(null);
  const stickyBarRef = useRef<HTMLDivElement | null>(null);
  const [isTargetInViewport, setIsTargetInViewport] = useState(true);
  const isTargetInViewportRef = useRef(true);

  const spuCardRefs = useRef(new Map<string, HTMLDivElement>());
  const expandedCardRefs = useRef(new Map<string, HTMLDivElement>());
  const visibleSpuKeyRef = useRef<string | null>(null);
  const expandedIndexRef = useRef<number | null>(null);
  const lastSortConfigRef = useRef<{ sortBy: SpuSortKey; sortOrder: SortOrder }>({ sortBy, sortOrder });
  const pendingScrollRef = useRef<{
    key: string;
    behavior: ScrollBehavior;
    preferExpanded?: boolean;
  } | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const detailsAnimationFrameRef = useRef<number | null>(null);
  const hoveredImageFrameRef = useRef<number | null>(null);
  const pendingHoveredImageRef = useRef<ImageHoverPreview | undefined>(
    undefined,
  );
  // 空闲时段预热抽屉代码块
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const handle = win.requestIdleCallback(
        () => {
          preloadDecisionComponents();
        },
        { timeout: 2500 },
      );
      return () => {
        if (typeof win.cancelIdleCallback === 'function') {
          win.cancelIdleCallback(handle);
        }
      };
    }
    const timer = setTimeout(preloadDecisionComponents, 1200);
    return () => clearTimeout(timer);
  }, []);

  const handledFocusTokenRef = useRef(0);
  const expandedSpuKeyRef = useRef<string | null>(expandedSpuKey);
  const renderedExpandedKeyRef = useRef<string | null>(renderedExpandedKey);
  const previousIsActiveRef = useRef(isActive);
  const focusTokenAtDeactivateRef = useRef(focusToken);
  // 外部跳转/主动定位过渡保护锁与手动收起状态
  const isExternalNavigatingRef = useRef(false);
  const userCollapsedRef = useRef(false);
  const prevFiltersRef = useRef({
    keyword,
    batchSearchTokens,
    batchSearchMode,
    selectedStatuses,
    selectedGenders,
    selectedPositions,
    orderJudgmentFilter,
    inTransitTypes,
    selectedLeafCategories,
    selectedPmcCategories,
    sales30dMin,
    sales30dMax,
    availableMin,
    availableMax,
  });

  // 用户主动调整任何筛选条件时，重置手动收起状态
  useEffect(() => {
    const prev = prevFiltersRef.current;
    if (
      prev.keyword !== keyword ||
      prev.selectedStatuses !== selectedStatuses ||
      prev.selectedGenders !== selectedGenders ||
      prev.selectedPositions !== selectedPositions ||
      prev.orderJudgmentFilter !== orderJudgmentFilter ||
      prev.inTransitTypes !== inTransitTypes ||
      prev.selectedLeafCategories !== selectedLeafCategories ||
      prev.selectedPmcCategories !== selectedPmcCategories ||
      prev.sales30dMin !== sales30dMin ||
      prev.sales30dMax !== sales30dMax ||
      prev.availableMin !== availableMin ||
      prev.availableMax !== availableMax
    ) {
      userCollapsedRef.current = false;
      prevFiltersRef.current = {
        keyword,
        batchSearchTokens,
        batchSearchMode,
        selectedStatuses,
        selectedGenders,
        selectedPositions,
        orderJudgmentFilter,
        inTransitTypes,
        selectedLeafCategories,
        selectedPmcCategories,
        sales30dMin,
        sales30dMax,
        availableMin,
        availableMax,
      };
    }
  }, [
    keyword,
    batchSearchTokens,
    batchSearchMode,
    selectedStatuses,
    selectedGenders,
    selectedPositions,
    orderJudgmentFilter,
    inTransitTypes,
    selectedLeafCategories,
    selectedPmcCategories,
    sales30dMin,
    sales30dMax,
    availableMin,
    availableMax,
  ]);

  expandedSpuKeyRef.current = expandedSpuKey;
  renderedExpandedKeyRef.current = renderedExpandedKey;

  const setSpuCardRef = useCallback(
    (key: string, element: HTMLDivElement | null) => {
      if (element) {
        spuCardRefs.current.set(key, element);
      } else {
        spuCardRefs.current.delete(key);
      }
    },
    [],
  );

  const setExpandedCardRef = useCallback(
    (key: string, element: HTMLDivElement | null) => {
      if (element) {
        expandedCardRefs.current.set(key, element);
      } else {
        expandedCardRefs.current.delete(key);
      }
    },
    [],
  );

  const trackImageHover = useCallback(
    (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => {
      const zoom = getAppZoomFactor();
      const { width: vw, height: vh } = getZoomedViewportSize(zoom);
      pendingHoveredImageRef.current = {
        src,
        title,
        x: Math.min(toZoomedCssPx(event.clientX, zoom) + 16, vw - 244),
        y: Math.min(toZoomedCssPx(event.clientY, zoom) + 16, vh - 244),
      };
      if (hoveredImageFrameRef.current !== null) return;
      hoveredImageFrameRef.current = requestAnimationFrame(() => {
        hoveredImageFrameRef.current = null;
        setHoveredImage(pendingHoveredImageRef.current);
      });
    },
    [],
  );

  const clearImageHover = useCallback(() => {
    pendingHoveredImageRef.current = undefined;
    if (hoveredImageFrameRef.current !== null) {
      cancelAnimationFrame(hoveredImageFrameRef.current);
      hoveredImageFrameRef.current = null;
    }
    setHoveredImage(undefined);
  }, []);

  const spuGroups = useMemo(() => buildSpuGroups(rows, countryScope), [rows, countryScope, locale]);

  // 国家或全局筛选范围变化后，就地刷新侧边栏数据；仅在整款已被当前筛选移除时收起
  useLayoutEffect(() => {
    cancelPendingDrawerClose();
    setActiveDockTarget((current) => reconcileDockTargetWithSpuGroups(current, spuGroups));
    setDrawerClosing(false);
  }, [spuGroups, cancelPendingDrawerClose]);

  // 批量搜索匹配器
  const batchMatcher = useMemo(() => {
    return createBatchMatcher(deferredBatchTokens, batchSearchMode);
  }, [deferredBatchTokens, batchSearchMode]);

  // 2. 多维筛选与排序
  const filteredSpus = useMemo(() => {
    const kw = deferredKeyword.trim().toLowerCase();
    const catSet =
      selectedLeafCategories.length > 0
        ? new Set(selectedLeafCategories)
        : null;
    const pmcSet =
      selectedPmcCategories.length > 0 ? new Set(selectedPmcCategories) : null;
    const minSales =
      sales30dMin !== '' && !isNaN(Number(sales30dMin))
        ? Number(sales30dMin)
        : null;
    const maxSales =
      sales30dMax !== '' && !isNaN(Number(sales30dMax))
        ? Number(sales30dMax)
        : null;
    const minAvail =
      availableMin !== '' && !isNaN(Number(availableMin))
        ? Number(availableMin)
        : null;
    const maxAvail =
      availableMax !== '' && !isNaN(Number(availableMax))
        ? Number(availableMax)
        : null;

    const sortedSpus = spuGroups
      .filter((spu) => {
        // 1. 批量搜索优先 (如果存在批量 tokens)
        if (deferredBatchTokens.length > 0) {
          const matchesBatch = batchMatcher({
            code: spu.code,
            category: spu.category,
            colorNames: spu.colors.map((c) => c.name),
            skuCodes: spu.colors.flatMap((c) => c.skus.map((s) => s.skuCode)),
          });
          if (!matchesBatch) return false;
        } else if (kw) {
          const matchCode = spu.code.toLowerCase().includes(kw);
          const matchCat = spu.category.toLowerCase().includes(kw);
          const matchColor = spu.colors.some((c) =>
            c.name.toLowerCase().includes(kw),
          );
          const matchSku = spu.colors.some((c) =>
            c.skus.some((s) => s.skuCode.toLowerCase().includes(kw)),
          );
          if (!matchCode && !matchCat && !matchColor && !matchSku) return false;
        }

        // 2. 状态多选 (OR 关系，按子 SKU 的 v9 warnings 集合与状态匹配)
        if (selectedStatuses.length > 0 && !selectedStatuses.includes('all')) {
          const matchAny = selectedStatuses.some((st) =>
            matchesSpuV9StatusFilter(spu, st),
          );
          if (!matchAny) return false;
        }

        // 3. 性别多选 (女鞋/男鞋/童鞋/其他)
        if (selectedGenders.length > 0 && !selectedGenders.includes('all')) {
          if (!selectedGenders.includes(spu.gender)) {
            return false;
          }
        }

        // 3.5 款式定位多选 (T0/T1/T2/新品/礼品/淘汰)
        if (selectedPositions.length > 0 && !selectedPositions.includes('all')) {
          if (!selectedPositions.includes(spu.currentPosition)) {
            return false;
          }
        }

        // 3.6 下单判断建议
        if (orderJudgmentFilter === 'order') {
          if (spu.judgment !== '下单' && spu.order <= 0) return false;
        } else if (orderJudgmentFilter === 'observe') {
          if (spu.judgment === '下单' || spu.order > 0) return false;
        }

        // 3.7 在途状态
        if (inTransitTypes.length > 0) {
          if (inTransitTypes.includes('allocated') && spu.allocatedInTransit <= 0) {
            return false;
          }
          if (inTransitTypes.includes('production') && spu.productionInTransit <= 0) {
            return false;
          }
        }

        // 4. 末尾品类多选
        if (catSet && !catSet.has(spu.leafCategory)) {
          return false;
        }

        // 4. 返单类型多选 (SPU 包含任一选中的返单类型即匹配)
        if (pmcSet) {
          const matchesPmc = spu.reorderTypes?.some((type) => pmcSet.has(type));
          if (!matchesPmc) return false;
        }

        // 5. 30天销量区间
        if (minSales !== null && spu.sales < minSales) return false;
        if (maxSales !== null && spu.sales > maxSales) return false;

        // 6. 可用库存区间
        if (minAvail !== null && spu.available < minAvail) return false;
        if (maxAvail !== null && spu.available > maxAvail) return false;

        return true;
      })
      .sort((a, b) => compareSpu(a, b, sortBy, sortOrder));

    // 国家切换会改变排序字段，但展开中的款留在原来的槽位；若用户主动切换排序规则，则自然更新槽位记录
    const currentExpanded = expandedSpuKeyRef.current;
    const isSortChanged =
      lastSortConfigRef.current.sortBy !== sortBy ||
      lastSortConfigRef.current.sortOrder !== sortOrder;
    lastSortConfigRef.current = { sortBy, sortOrder };

    if (currentExpanded) {
      const currentIndex = sortedSpus.findIndex(
        (spu) => spu.key === currentExpanded,
      );
      if (isSortChanged) {
        // 用户主动切换排序字段或方向时，更新展开款槽位为新排序位置，确保列表严格按新规则呈现
        if (currentIndex >= 0) {
          expandedIndexRef.current = currentIndex;
        }
      } else if (expandedIndexRef.current !== null) {
        // 国家或筛选切换时，展开中的款留在原来的槽位（通过 ref 读取，解耦 expandedSpuKey 避免点击展开时全页无谓重算）
        if (currentIndex >= 0 && currentIndex !== expandedIndexRef.current) {
          const [expandedSpu] = sortedSpus.splice(currentIndex, 1);
          const targetIndex = Math.min(
            expandedIndexRef.current,
            sortedSpus.length,
          );
          sortedSpus.splice(targetIndex, 0, expandedSpu);
        }
      }
    }

    return sortedSpus;
  }, [
    spuGroups,
    deferredKeyword,
    deferredBatchTokens,
    batchMatcher,
    selectedStatuses,
    selectedGenders,
    selectedPositions,
    orderJudgmentFilter,
    inTransitTypes,
    selectedLeafCategories,
    selectedPmcCategories,
    sales30dMin,
    sales30dMax,
    availableMin,
    availableMax,
    sortBy,
    sortOrder,
  ]);

  const focusTarget = useMemo(() => {
    // 1. URL 深链接优先：若 URL 显式指定 sku 或 spu，优先依 URL 参数解析定位目标
    if (querySku) {
      for (const spu of spuGroups) {
        for (const color of spu.colors) {
          const matchedSku = color.skus.find((s) => s.skuCode === querySku);
          if (matchedSku) {
            return {
              spuKey: spu.key,
              colorKey: color.key,
              skuCode: matchedSku.skuCode,
            };
          }
        }
      }
    }
    if (querySpu) {
      const matchedSpu = spuGroups.find(
        (s) => s.key === querySpu || s.code === querySpu,
      );
      if (matchedSpu) {
        const targetColorName =
          queryColor || (focusedSku ? textValue(focusedSku, 'color') : '');
        const matchedColor = targetColorName
          ? matchedSpu.colors.find(
              (c) =>
                c.name === targetColorName ||
                c.key === targetColorName ||
                c.key === `${querySpu}_${targetColorName}`,
            )
          : undefined;
        return {
          spuKey: matchedSpu.key,
          colorKey: matchedColor?.key || matchedSpu.colors[0]?.key,
          skuCode:
            matchedColor?.skus[0]?.skuCode ||
            matchedSpu.colors[0]?.skus[0]?.skuCode,
        };
      }
    }

    // 2. 内存态焦点兜底：仅在 URL 未显式声明目标参数时回退至内存中的 focusedSku
    if (focusedSku) {
      const spuKey =
        textValue(focusedSku, 'appSpu') || textValue(focusedSku, 'spuCode');
      if (spuKey) {
        return {
          spuKey,
          colorKey: textValue(focusedSku, 'color'),
          skuCode: textValue(focusedSku, 'skuCode'),
        };
      }
    }

    return undefined;
  }, [focusedSku, querySku, querySpu, spuGroups]);

  const focusedSkuExcluded = Boolean(
    focusTarget && !filteredSpus.some((spu) => spu.key === focusTarget.spuKey),
  );

  // 3. 全局指标汇总
  const summaryMetrics = useMemo(() => {
    let totalAvailable = 0;
    let totalOrder = 0;
    let totalSales = 0;
    let totalColors = 0;
    let totalSkus = 0;
    let hasReadyV9 = false;

    filteredSpus.forEach((spu) => {
      totalAvailable += spu.available;
      totalOrder += spu.order;
      totalSales += spu.sales;
      if (spu.v9Ready) hasReadyV9 = true;
      totalColors += spu.colors.length;
      spu.colors.forEach((c) => {
        totalSkus += c.skus.length;
      });
    });

    return {
      spuCount: filteredSpus.length,
      totalColors,
      totalSkus,
      totalAvailable,
      totalOrder: roundV9OrderQty(totalOrder),
      totalSales,
      hasReadyV9,
    };
  }, [filteredSpus]);

  // 提取当前筛选/搜索出的真实展示 SKU 列表（对应右上角统计与实际渲染内容）
  const currentDisplayItems = useMemo(() => {
    const list: Item[] = [];
    for (const spu of filteredSpus) {
      for (const color of spu.colors) {
        for (const sku of color.skus) {
          if (sku.item) {
            list.push(sku.item);
          }
        }
      }
    }
    return list;
  }, [filteredSpus]);

  // 将当前真实展示的 SKU 列表同步至全局数据总线，确保顶栏与弹窗导出时完全一致
  useEffect(() => {
    if (isActive) {
      setActiveExportItems(currentDisplayItems);
    }
    return () => {
      if (isActive) {
        setActiveExportItems(undefined);
      }
    };
  }, [isActive, currentDisplayItems, setActiveExportItems]);

  const flowRows = useMemo(
    () =>
      Array.from(
        { length: Math.ceil(filteredSpus.length / cardColumns) },
        (_, rowIndex) =>
          filteredSpus.slice(
            rowIndex * cardColumns,
            (rowIndex + 1) * cardColumns,
          ),
      ),
    [cardColumns, filteredSpus],
  );

  const flowRowsRef = useRef(flowRows);
  flowRowsRef.current = flowRows;

  // 虚拟化滚动核心控制器：以独立滚动容器为宿主，支持动态行高自适应测量
  const rowVirtualizer = useVirtualizer({
    count: flowRows.length,
    getScrollElement: () => pageRef.current,
    getItemKey: useCallback(
      (index: number) => {
        const row = flowRows[index];
        if (!row || row.length === 0) return index;
        return row.map((s) => s.key).join('__');
      },
      [flowRows],
    ),
    estimateSize: useCallback(
      (index: number) => {
        const row = flowRows[index];
        const currentKey = renderedExpandedKey || expandedSpuKey;
        const hasExpanded = row?.some((s) => s.key === currentKey);
        if (hasExpanded) {
          const isSingleSpuRow = row && row.length === 1;
          const isCardInPlaceReplaced = cardColumns === 1 || isSingleSpuRow;
          return isCardInPlaceReplaced ? 620 : 920;
        }
        return 334;
      },
      [flowRows, renderedExpandedKey, expandedSpuKey, cardColumns],
    ),
    overscan: 3,
    gap: 14,
  });
  // 展开提交时先停止自动行高补偿，滚动由定位控制器统一接管。
  if (pendingScrollRef.current) {
    rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
  }

  const scrollAlignmentRef = useRef<ReturnType<typeof createSpuScrollAlignment> | null>(null);

  // 每帧跟踪虚拟行的真实坐标，行高补偿不会再打断原生 smooth 留下偏差。
  const scrollToSpu = useCallback(
    (
      spuKey: string,
      behavior: ScrollBehavior = 'smooth',
      preferExpanded = true,
    ) => {
      scrollAlignmentRef.current?.cancel();
      rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined;
      const rowIndex = flowRows.findIndex((row) =>
        row.some((s) => s.key === spuKey || s.code === spuKey),
      );
      if (rowIndex < 0) return false;
      const targetKey = flowRows[rowIndex].find((s) => s.key === spuKey || s.code === spuKey)!.key;

      const viewportElement = pageRef.current;
      if (!viewportElement) return false;

      rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
      let revealed = false;
      const alignment = createSpuScrollAlignment({
        read: () => {
          if (!isActiveRef.current || !viewportElement.isConnected) return null;
          if (rowIndex === 0 && !preferExpanded) {
            return { current: viewportElement.scrollTop, target: 0 };
          }
          const rowEl = flowListRef.current?.querySelector<HTMLDivElement>(
            `.spu-v2-row-group[data-index="${rowIndex}"]`,
          );
          if (!rowEl) {
            if (!revealed) {
              revealed = true;
              rowVirtualizer.scrollToIndex(rowIndex, { align: 'start', behavior: 'auto' });
              const offset = rowVirtualizer.getOffsetForIndex(rowIndex, 'start');
              if (offset) viewportElement.scrollTop = offset[0];
            }
            return null;
          }
          let target = preferExpanded
            ? expandedCardRefs.current.get(targetKey) || rowEl.querySelector<HTMLDivElement>('.spu-v2-card.is-expanded')
            : spuCardRefs.current.get(targetKey) || rowEl;
          if (!target?.isConnected) {
            target = spuCardRefs.current.get(targetKey) || rowEl;
          }
          if (!target?.isConnected) return null;
          if (preferExpanded && target.dataset.spuKey && target.dataset.spuKey !== targetKey) return null;
          const top = viewportElement.scrollTop + target.getBoundingClientRect().top -
            viewportElement.getBoundingClientRect().top - viewportElement.clientTop -
            (stickyBarRef.current?.offsetHeight || 0) - 10;
          return {
            current: viewportElement.scrollTop,
            target: Math.max(0, Math.min(
              Math.round(top), viewportElement.scrollHeight - viewportElement.clientHeight,
            )),
          };
        },
        write: (top) => { viewportElement.scrollTop = top; },
        requestFrame: (callback) => requestAnimationFrame(callback),
        cancelFrame: (id) => cancelAnimationFrame(id),
        onStop: () => {
          rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined;
        },
      });
      scrollAlignmentRef.current = alignment;
      alignment.start(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : behavior);
      return true;
    },
    [flowRows, rowVirtualizer],
  );

  const cancelScheduledScroll = useCallback(() => {
    scrollAlignmentRef.current?.cancel();
    rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined;
    alignTimersRef.current.forEach((t) => window.clearTimeout(t));
    alignTimersRef.current = [];
    if (detailsAnimationFrameRef.current !== null) {
      cancelAnimationFrame(detailsAnimationFrameRef.current);
      detailsAnimationFrameRef.current = null;
    }
  }, [rowVirtualizer]);
  useLayoutEffect(() => {
    // 筛选、排序和列数变化后，旧任务中的行索引已经失效。
    cancelScheduledScroll();
  }, [flowRows, cancelScheduledScroll]);
  useEffect(() => {
    if (!isActive) {
      pendingScrollRef.current = null;
      cancelScheduledScroll();
    }
  }, [isActive, cancelScheduledScroll]);

  useLayoutEffect(() => {
    const viewportElement = pageRef.current;
    if (!viewportElement) return undefined;
    // 失活时不重新计算，但绝不将已就绪的 layoutReady 重置为 false，
    // 确保先前展开的大卡片在切回页面时第一帧立即可见，无需等待异步重测
    if (!isActive) return undefined;

    const measureActiveViewport = () => {
      // 视口元素为主工作区独立滚动容器，在并排模式下 clientWidth 已为挤压后的真实可用宽度
      const isMobile =
        typeof window !== 'undefined'
          ? window.innerWidth <= 768
          : viewportElement.clientWidth <= 768;
      if (isMobile) {
        setCardColumns((current) => (current === 2 ? current : 2));
        setLayoutReady(true);
        return;
      }

      const nextWidth = Math.max(300, viewportElement.clientWidth);
      if (nextWidth < SPU_CARD_MIN_WIDTH) {
        return;
      }
      const nextColumns = Math.max(
        1,
        Math.min(
          5,
          Math.floor(
            (nextWidth + SPU_CARD_COLUMN_GAP) /
              (SPU_CARD_MIN_WIDTH + SPU_CARD_COLUMN_GAP),
          ),
        ),
      );
      setCardColumns((current) =>
        current === nextColumns ? current : nextColumns,
      );
      setLayoutReady(true);
    };

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        measureActiveViewport();
      });
    };

    measureActiveViewport();
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(viewportElement);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [isActive, activeDockTarget]);

  const updateVisibleSpuKey = useCallback(() => {
    const viewportElement = pageRef.current;
    if (!viewportElement || typeof document === 'undefined') return;
    const viewportRect = viewportElement.getBoundingClientRect();
    const stickyHeight = stickyBarRef.current?.offsetHeight || 48;
    const y = Math.min(
      viewportRect.bottom - 1,
      viewportRect.top + stickyHeight + 18,
    );
    const xOffsets = [24, Math.min(160, viewportRect.width / 2)];
    for (const xOffset of xOffsets) {
      const element = document.elementFromPoint(viewportRect.left + xOffset, y);
      const card = element?.closest<HTMLElement>('[data-spu-key]');
      const key = card?.dataset.spuKey;
      if (key && viewportElement.contains(card)) {
        visibleSpuKeyRef.current = key;
        return;
      }
    }
  }, []);

  const checkTargetInViewport = useCallback(() => {
    if (!focusTarget?.spuKey || !pageRef.current) {
      if (!isTargetInViewportRef.current) {
        isTargetInViewportRef.current = true;
        setIsTargetInViewport(true);
      }
      return;
    }
    const element =
      expandedCardRefs.current.get(focusTarget.spuKey) ||
      spuCardRefs.current.get(focusTarget.spuKey);
    if (!element) {
      if (isTargetInViewportRef.current) {
        isTargetInViewportRef.current = false;
        setIsTargetInViewport(false);
      }
      return;
    }
    const viewportRect = pageRef.current.getBoundingClientRect();
    const elementRect = element.getBoundingClientRect();
    const stickyHeight = stickyBarRef.current?.offsetHeight || 48;
    const visibleTop = viewportRect.top + stickyHeight;
    const visibleBottom = viewportRect.bottom;

    const inView =
      elementRect.bottom > visibleTop + 20 &&
      elementRect.top < visibleBottom - 20;

    if (isTargetInViewportRef.current !== inView) {
      isTargetInViewportRef.current = inView;
      setIsTargetInViewport(inView);
    }
  }, [focusTarget]);

  const scrollIdleTimerRef = useRef<number | null>(null);

  const handleFlowScroll = useCallback(() => {
    if (scrollIdleTimerRef.current !== null) {
      window.clearTimeout(scrollIdleTimerRef.current);
    }
    scrollIdleTimerRef.current = window.setTimeout(() => {
      scrollIdleTimerRef.current = null;
      updateVisibleSpuKey();
      checkTargetInViewport();
    }, 120);
  }, [checkTargetInViewport, updateVisibleSpuKey]);

  const handleUserInteractingScroll = useCallback(() => {
    pendingScrollRef.current = null;
    cancelScheduledScroll();
  }, [cancelScheduledScroll]);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null)
        cancelAnimationFrame(scrollFrameRef.current);
      if (scrollIdleTimerRef.current !== null)
        window.clearTimeout(scrollIdleTimerRef.current);
      cancelScheduledScroll();
      clearLocateTimers();
      if (locateHighlightTimerRef.current !== null) {
        window.clearTimeout(locateHighlightTimerRef.current);
        locateHighlightTimerRef.current = null;
      }
      if (hoveredImageFrameRef.current !== null)
        cancelAnimationFrame(hoveredImageFrameRef.current);
    },
    [cancelScheduledScroll, clearLocateTimers],
  );

  // 展开时直接对齐展开后的全宽大卡片
  useLayoutEffect(() => {
    const pendingScroll = pendingScrollRef.current;
    if (
      !isActive ||
      !layoutReady ||
      !pendingScroll ||
      (pendingScroll.preferExpanded !== false && expandedSpuKey !== pendingScroll.key)
    )
      return;
    pendingScrollRef.current = null;
    cancelScheduledScroll();

    const preferExpanded = pendingScroll.preferExpanded !== false;
    if (preferExpanded) {
      setExpandedDetailsOpen(true);
    }
    scrollToSpu(pendingScroll.key, pendingScroll.behavior, preferExpanded);
  }, [
    cancelScheduledScroll,
    countryScope,
    expandedSpuKey,
    flowRows,
    isActive,
    layoutReady,
    scrollToSpu,
  ]);

  // 侧边栏挤压重排/列数变化时，自动重新平滑对齐视口到当前目标款大卡片
  const lastCardColumnsRef = useRef(cardColumns);
  const lastDrawerOpenRef = useRef(Boolean(activeDockTarget));
  useLayoutEffect(() => {
    if (!isActive || !layoutReady) return;

    const columnsChanged = lastCardColumnsRef.current !== cardColumns;
    const drawerJustOpened =
      !lastDrawerOpenRef.current && Boolean(activeDockTarget);
    lastCardColumnsRef.current = cardColumns;
    lastDrawerOpenRef.current = Boolean(activeDockTarget);

    if (columnsChanged || drawerJustOpened) {
      const anchorKey =
        activeDockTarget?.spuCode ||
        renderedExpandedKey ||
        expandedSpuKey;

      if (anchorKey) {
        const preferExp = Boolean(renderedExpandedKey || expandedSpuKey);
        cancelScheduledScroll();
        detailsAnimationFrameRef.current = requestAnimationFrame(() => {
          detailsAnimationFrameRef.current = requestAnimationFrame(() => {
            detailsAnimationFrameRef.current = null;
            scrollToSpu(anchorKey, 'auto', preferExp);
          });
        });
      }
    }
  }, [
    cancelScheduledScroll,
    cardColumns,
    activeDockTarget,
    expandedSpuKey,
    isActive,
    layoutReady,
    renderedExpandedKey,
    scrollToSpu,
  ]);

  useEffect(() => {
    if (!isActive || !layoutReady) return;
    checkTargetInViewport();
  }, [checkTargetInViewport, isActive, layoutReady]);

  // 页面重新激活时避免重复闪动
  useEffect(() => {
    if (previousIsActiveRef.current && !isActive) {
      focusTokenAtDeactivateRef.current = focusToken;
    } else if (
      !previousIsActiveRef.current &&
      isActive &&
      focusToken === focusTokenAtDeactivateRef.current
    ) {
      handledFocusTokenRef.current = focusToken;
      pendingScrollRef.current = null;
    }
    previousIsActiveRef.current = isActive;
  }, [focusToken, isActive]);

  const resetAllFilters = useCallback(() => {
    userCollapsedRef.current = false;
    isExternalNavigatingRef.current = false;
    setSelectedStatuses([]);
    setSelectedGenders([]);
    setSelectedPositions([]);
    setOrderJudgmentFilter('all');
    setInTransitTypes([]);
    setSelectedLeafCategories([]);
    setSelectedPmcCategories([]);
    setSales30dMin('');
    setSales30dMax('');
    setAvailableMin('');
    setAvailableMax('');
    setKeyword('');
    setBatchSearchTokens([]);
    setBatchSearchMode('exact');
  }, []);

  // 外部焦点或 URL Query 参数变更时展开并直接对齐展开卡片（首帧绘制前同步展开，消除延迟跳现）
  const handledUrlQuerySkuRef = useRef('');
  const handledUrlQuerySpuRef = useRef('');
  const isInternalUrlSyncRef = useRef(false);

  // 页面失活（切出看板）时重置已处理的 URL Query 记录，确保再次由外部携带相同参数切回时必定触发自动定位
  useEffect(() => {
    if (!isActive) {
      handledUrlQuerySkuRef.current = '';
      handledUrlQuerySpuRef.current = '';
    }
  }, [isActive]);

  useLayoutEffect(() => {
    // 内部同步保护：如果当前 URL 与刚刚处理的内部 SKU/SPU 一致，绝不重复走外部导航逻辑
    if (
      (querySku && querySku === handledUrlQuerySkuRef.current) &&
      (!querySpu || querySpu === handledUrlQuerySpuRef.current)
    ) {
      isInternalUrlSyncRef.current = false;
      return;
    }

    if (isInternalUrlSyncRef.current) {
      isInternalUrlSyncRef.current = false;
      if (querySku) handledUrlQuerySkuRef.current = querySku;
      if (querySpu) handledUrlQuerySpuRef.current = querySpu;
      return;
    }

    const hasUrlFocus = Boolean(
      (querySku && querySku !== handledUrlQuerySkuRef.current) ||
      (querySpu && querySpu !== handledUrlQuerySpuRef.current)
    );
    const hasMemoryFocus = Boolean(focusTarget && focusToken !== 0 && handledFocusTokenRef.current !== focusToken && focusSource !== 'spuOperations' && focusSource !== 'spuHierarchyNew');
    if (!isActive || !layoutReady || !focusTarget || (!hasUrlFocus && !hasMemoryFocus)) {
      return;
    }
    isExternalNavigatingRef.current = true;
    userCollapsedRef.current = false;
    handledUrlQuerySkuRef.current = querySku;
    handledUrlQuerySpuRef.current = querySpu;
    // 仅在明确由外部深链接或跨页跳转且目标被筛选隐藏时才重置筛选，页内交互绝不误重置
    if (focusedSkuExcluded && focusSource === 'external' && (hasUrlFocus || hasMemoryFocus)) {
      resetAllFilters();
      isExternalNavigatingRef.current = true;
      expandedIndexRef.current = null;
    }
    setExpandedDetailsOpen(true);
    setRenderedExpandedKey(focusTarget.spuKey);
    setExpandedSpuKey(focusTarget.spuKey);

    const targetSpu = spuGroups.find(
      (s) => s.key === focusTarget.spuKey || s.code === focusTarget.spuKey,
    );
    const matchedColor = targetSpu?.colors.find(
      (c) =>
        c.name === focusTarget.colorKey ||
        c.key === focusTarget.colorKey ||
        c.key === `${focusTarget.spuKey}_${focusTarget.colorKey}`,
    );
    if (matchedColor) {
      setSelectedColorKey(matchedColor.key);
    } else if (focusTarget.colorKey) {
      setSelectedColorKey(`${focusTarget.spuKey}_${focusTarget.colorKey}`);
    } else if (targetSpu?.colors[0]) {
      setSelectedColorKey(targetSpu.colors[0].key);
    }
    if (focusTarget.skuCode) {
      setSelectedSkuCode(focusTarget.skuCode);
    }

    cancelScheduledScroll();
    pendingScrollRef.current = {
      key: focusTarget.spuKey,
      behavior: 'smooth',
    };
    const targetSpuKey = focusTarget.spuKey;
    const tryScroll = (attempts = 15) => {
      const ok = scrollToSpu(targetSpuKey, 'smooth', true);
      if (!ok && attempts > 0) {
        detailsAnimationFrameRef.current = requestAnimationFrame(() => {
          tryScroll(attempts - 1);
        });
      }
    };
    tryScroll();

    // 首次跨页跳转可能遭遇 PagePanel 进场动画 (260ms~650ms) 以及展开行高度撑开位移，
    // 在 350ms 和 700ms 关键渲染节点追加二次与三次核验对齐，彻底消除“首次点击未能滚动到位”偏差
    const timer1 = window.setTimeout(() => {
      if (isActiveRef.current && targetSpuKey) {
        scrollToSpu(targetSpuKey, 'smooth', true);
      }
    }, 350);
    const timer2 = window.setTimeout(() => {
      if (isActiveRef.current && targetSpuKey) {
        scrollToSpu(targetSpuKey, 'smooth', true);
      }
    }, 700);
    alignTimersRef.current.push(timer1, timer2);

    handledFocusTokenRef.current = focusToken;
  }, [
    expandedSpuKey,
    filteredSpus,
    focusSource,
    focusTarget,
    focusToken,
    focusedSkuExcluded,
    isActive,
    layoutReady,
    resetAllFilters,
    scrollToSpu,
    spuGroups,
  ]);

  const handleSearchChange = useCallback((value: string) => {
    setKeyword(value);
    if (!value.trim()) clearFocus();
  }, [clearFocus]);

  useEffect(() => {
    if (focusedSku || !focusToken || querySku || querySpu) return;
    pendingScrollRef.current = null;
    cancelScheduledScroll();
    isExternalNavigatingRef.current = false;
    handledFocusTokenRef.current = focusToken;
    setSelectedSkuCode(null);
  }, [focusedSku, focusToken, querySku, querySpu, cancelScheduledScroll]);

  const selectSku = useCallback(
    (sku: SkuDetail) => {
      if (!isActiveRef.current) return;
      setSelectedSkuCode(sku.skuCode);
      focusSku(sku.item, { source: 'spuOperations' });
      handledUrlQuerySkuRef.current = sku.skuCode;
      handledUrlQuerySpuRef.current = '';
      isInternalUrlSyncRef.current = true;

      // URL 同步：将选中的 SKU 写回 searchParams（replace 模式），支持复制即分享
      syncQueryToOperationsRoute(
        (prev) => {
          if (prev.get('sku') === sku.skuCode && !prev.has('spu')) return prev;
          const next = new URLSearchParams(prev);
          next.set('sku', sku.skuCode);
          next.delete('spu');
          return next;
        },
        { replace: true },
      );
      // 双向同步：若侧边坞已处于打开状态且为 sku 模式，实时同步更新为当前选中的 SKU
      setActiveDockTarget((current) => {
        if (!current || current.mode !== 'sku') return current;
        const spuCode = String(
          sku.item.cells.appSpu || sku.item.cells.spuCode || '未分配款',
        );
        const spu = spuGroups.find(
          (s) => s.code === spuCode || s.key === spuCode,
        );
        const colorName = String(sku.item.cells.color || '默认色');
        const color = spu?.colors.find((c) => c.name === colorName);
        const allColorSkus = color ? color.skus.map((s) => s.item) : [sku.item];
        return {
          ...current,
          item: sku.item,
          spuCode: spu?.code || spuCode,
          spuName: String(spu?.category || sku.item.cells.category || ''),
          spuImage: String(spu?.image || sku.item.cells.goodsImage || ''),
          colorKey: color?.key || colorName,
          colorName: color?.name || colorName,
          colorImage: color?.image,
          colorSkus: allColorSkus,
          spuSkus: spu?.colors.flatMap((c) => c.skus.map((s) => s.item)),
          allSpuColors: spu?.colors.map((c) => ({
            key: c.key,
            name: c.name,
            image: c.image,
            skus: c.skus.map((s) => s.item),
          })),
        };
      });
    },
    [focusSku, spuGroups],
  );

  const openTargetMonthlyRef = useRef(openTargetMonthly);
  openTargetMonthlyRef.current = openTargetMonthly;
  const openReorderAllocationRef = useRef(openReorderAllocation);
  openReorderAllocationRef.current = openReorderAllocation;
  const openStyleColorPositionRef = useRef(openStyleColorPosition);
  openStyleColorPositionRef.current = openStyleColorPosition;

  const handleOpenTargetMonthly = useCallback(
    (spu: SpuGroup) => {
      const representativeItem = spu.colors[0]?.skus[0]?.item;
      if (representativeItem) {
        openTargetMonthlyRef.current(representativeItem);
      } else {
        const virtualItem: Item = {
          id: spu.code,
          cells: { appSpu: spu.code, spuCode: spu.code },
        };
        openTargetMonthlyRef.current(virtualItem);
      }
    },
    [],
  );

  const handleOpenReorderAllocation = useCallback(
    (spu: SpuGroup) => {
      const representativeItem = spu.colors[0]?.skus[0]?.item;
      if (representativeItem) {
        openReorderAllocationRef.current(representativeItem);
      } else {
        const virtualItem: Item = {
          id: spu.code,
          cells: { appSpu: spu.code, spuCode: spu.code },
        };
        openReorderAllocationRef.current(virtualItem);
      }
    },
    [],
  );

  const handleOpenStyleColorPosition = useCallback(
    (spu: SpuGroup) => {
      const representativeItem = spu.colors[0]?.skus[0]?.item;
      if (representativeItem) {
        openStyleColorPositionRef.current(representativeItem);
      } else {
        const virtualItem: Item = {
          id: spu.code,
          cells: { appSpu: spu.code, spuCode: spu.code },
        };
        openStyleColorPositionRef.current(virtualItem);
      }
    },
    [],
  );

  const openDecisionDetail = useCallback(
    (sku: SkuDetail) => {
      cancelPendingDrawerClose();
      selectSku(sku);
      setDrawerClosing(false);
      const spuCode = String(
        sku.item.cells.appSpu || sku.item.cells.spuCode || '未分配款',
      );
      const spu = spuGroups.find(
        (s) => s.code === spuCode || s.key === spuCode,
      );
      const colorName = String(sku.item.cells.color || '默认色');
      const color = spu?.colors.find((c) => c.name === colorName) || spu?.colors[0];
      if (color) {
        setSelectedColorKey(color.key);
      }
      const allColorSkus = color ? color.skus.map((s) => s.item) : [sku.item];

      setActiveDockTarget({
        mode: 'sku',
        item: sku.item,
        spuCode: spu?.code || spuCode,
        spuName: String(spu?.category || sku.item.cells.category || ''),
        spuImage: String(spu?.image || sku.item.cells.goodsImage || ''),
        colorKey: color?.key || colorName,
        colorName: color?.name || colorName,
        colorImage: color?.image,
        colorSkus: allColorSkus,
        spuSkus: spu?.colors.flatMap((c) => c.skus.map((s) => s.item)),
        allSpuColors: spu?.colors.map((c) => ({
          key: c.key,
          name: c.name,
          image: c.image,
          skus: c.skus.map((s) => s.item),
        })),
      });
    },
    [selectSku, spuGroups],
  );

  const closeDecisionDetail = useCallback(() => {
    cancelPendingDrawerClose();
    setDrawerClosing(true);
    drawerCloseTimerRef.current = window.setTimeout(() => {
      drawerCloseTimerRef.current = null;
      setActiveDockTarget(null);
      setDrawerClosing(false);
    }, 200);
  }, [cancelPendingDrawerClose]);

  const finishCollapse = useCallback((spuKey: string) => {
    if (
      expandedSpuKeyRef.current !== spuKey &&
      renderedExpandedKeyRef.current !== spuKey
    )
      return;
    expandedSpuKeyRef.current = null;
    renderedExpandedKeyRef.current = null;
    setExpandedSpuKey(null);
    setRenderedExpandedKey(null);
    expandedIndexRef.current = null;
    setSelectedColorKey(null);
    setSelectedSkuCode(null);
    handledUrlQuerySkuRef.current = '';
    handledUrlQuerySpuRef.current = '';
    isInternalUrlSyncRef.current = true;
    syncQueryToOperationsRoute(
      (prev) => {
        if (!prev.has('sku') && !prev.has('spu')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('sku');
        next.delete('spu');
        return next;
      },
      { replace: true },
    );
    // 保留其它虚拟行的测量缓存，当前行由 ResizeObserver 自动更新。
  }, [syncQueryToOperationsRoute]);

  const expandedDetailsOpenRef = useRef(expandedDetailsOpen);
  expandedDetailsOpenRef.current = expandedDetailsOpen;
  const selectedSkuCodeRef = useRef(selectedSkuCode);
  selectedSkuCodeRef.current = selectedSkuCode;
  const spuGroupsRef = useRef(spuGroups);
  spuGroupsRef.current = spuGroups;
  const filteredSpusRef = useRef(filteredSpus);
  filteredSpusRef.current = filteredSpus;
  const finishCollapseRef = useRef(finishCollapse);
  finishCollapseRef.current = finishCollapse;
  const focusSkuRef = useRef(focusSku);
  focusSkuRef.current = focusSku;
  const syncQueryToOperationsRouteRef = useRef(syncQueryToOperationsRoute);
  syncQueryToOperationsRouteRef.current = syncQueryToOperationsRoute;
  const cancelScheduledScrollRef = useRef(cancelScheduledScroll);
  cancelScheduledScrollRef.current = cancelScheduledScroll;

  // 原位切换展开款卡片（保持静态函数引用，确保 154 张普通卡片 100% 命中 React.memo）
  const handleToggleSpu = useCallback(
    (spuKey: string) => {
      if (isTextSelected()) return;
      cancelScheduledScrollRef.current();
      const currentExpanded = expandedSpuKeyRef.current;
      const isOpen = expandedDetailsOpenRef.current;

      if (currentExpanded === spuKey) {
        if (!isOpen) {
          expandedDetailsOpenRef.current = true;
          setExpandedDetailsOpen(true);
          const currentSku = selectedSkuCodeRef.current;
          if (currentSku) {
            handledUrlQuerySkuRef.current = currentSku;
            handledUrlQuerySpuRef.current = '';
            isInternalUrlSyncRef.current = true;
            syncQueryToOperationsRouteRef.current(
              (prev) => {
                if (prev.get('sku') === currentSku && !prev.has('spu')) return prev;
                const next = new URLSearchParams(prev);
                next.set('sku', currentSku);
                return next;
              },
              { replace: true },
            );
          }
          return;
        }
        pendingScrollRef.current = null;
        // 获取当前行及普通卡片的真实位置
        const rowIndex = flowRowsRef.current.findIndex((row) =>
          row.some((s) => s.key === spuKey || s.code === spuKey),
        );
        const rowEl = flowListRef.current?.querySelector<HTMLDivElement>(
          `.spu-v2-row-group[data-index="${rowIndex}"]`,
        );
        const cardEl = spuCardRefs.current.get(spuKey);
        const viewportEl = pageRef.current;
        if (viewportEl && (cardEl || rowEl)) {
          const targetEl = (cardEl && cardEl.isConnected) ? cardEl : rowEl!;
          const cardRect = targetEl.getBoundingClientRect();
          const vpRect = viewportEl.getBoundingClientRect();
          const stickyH = stickyBarRef.current?.offsetHeight || 48;
          const targetDockTop = stickyH + 10;
          const currentTop = cardRect.top - vpRect.top;

          // 仅当普通卡片被卷入吸顶栏上方或部分不可见时（currentTop < targetDockTop - 4），执行平滑归位至吸顶栏下方；
          // 若普通卡片原本就在吸顶栏下方的可视区域内，则保持原位折叠，消除任何上下晃动
          if (currentTop < targetDockTop - 4) {
            pendingScrollRef.current = { key: spuKey, behavior: 'smooth', preferExpanded: false };
          }
        }
        expandedDetailsOpenRef.current = false;
        setExpandedDetailsOpen(false);
        handledUrlQuerySkuRef.current = '';
        handledUrlQuerySpuRef.current = '';
        isInternalUrlSyncRef.current = true;
        userCollapsedRef.current = true;
        syncQueryToOperationsRouteRef.current(
          (prev) => {
            if (!prev.has('sku') && !prev.has('spu')) return prev;
            const next = new URLSearchParams(prev);
            next.delete('sku');
            next.delete('spu');
            return next;
          },
          { replace: true },
        );
        finishCollapseRef.current(spuKey);
      } else {
        userCollapsedRef.current = false;
        const currentGroups = spuGroupsRef.current;
        const currentFiltered = filteredSpusRef.current;
        const spu = currentGroups.find((group) => group.key === spuKey);
        const firstColor = spu?.colors[0];
        expandedIndexRef.current = Math.max(
          0,
          currentFiltered.findIndex((group) => group.key === spuKey),
        );
        pendingScrollRef.current = { key: spuKey, behavior: 'smooth' };
        expandedSpuKeyRef.current = spuKey;
        renderedExpandedKeyRef.current = spuKey;
        expandedDetailsOpenRef.current = true;
        setExpandedDetailsOpen(true);
        setRenderedExpandedKey(spuKey);
        setExpandedSpuKey(spuKey);
        if (firstColor) {
          setSelectedColorKey(firstColor.key);
          const firstSku = firstColor.skus[0];
          if (firstSku) {
            setSelectedSkuCode(firstSku.skuCode);
            setActiveDockTarget((current) => {
              if (!current || current.mode !== 'sku' || !spu) return current;
              return {
                ...current,
                item: firstSku.item,
                spuCode: spu.code,
                spuName: String(spu.category || ''),
                spuImage: String(spu.image || ''),
                colorKey: firstColor.key,
                colorName: firstColor.name,
                colorImage: firstColor.image,
                colorSkus: firstColor.skus.map((s) => s.item),
                spuSkus: spu.colors.flatMap((c) => c.skus.map((s) => s.item)),
                allSpuColors: spu.colors.map((c) => ({
                  key: c.key,
                  name: c.name,
                  image: c.image,
                  skus: c.skus.map((s) => s.item),
                })),
              };
            });
            handledUrlQuerySkuRef.current = firstSku.skuCode;
            handledUrlQuerySpuRef.current = '';
            isInternalUrlSyncRef.current = true;
            syncQueryToOperationsRouteRef.current(
              (prev) => {
                if (prev.get('sku') === firstSku.skuCode && !prev.has('spu')) return prev;
                const next = new URLSearchParams(prev);
                next.set('sku', firstSku.skuCode);
                next.delete('spu');
                return next;
              },
              { replace: true },
            );
            focusSkuRef.current(firstSku.item, { source: 'spuOperations' });
          } else {
            setSelectedSkuCode(null);
          }
        } else {
          setSelectedColorKey(null);
          setSelectedSkuCode(null);
        }

        setActiveDockTarget((current) => {
          if (!current || !spu) return current;
          if (current.mode === 'spu') {
            return {
              mode: 'spu',
              spuCode: spu.code,
              spuName: String(spu.category || ''),
              spuImage: String(spu.image || ''),
              spuSkus: spu.colors.flatMap((c) => c.skus.map((s) => s.item)),
              allSpuColors: spu.colors.map((c) => ({
                key: c.key,
                name: c.name,
                image: c.image,
                skus: c.skus.map((s) => s.item),
              })),
            };
          }
          if (current.mode === 'color' && firstColor) {
            return {
              mode: 'color',
              colorKey: firstColor.key,
              colorName: firstColor.name,
              colorImage: firstColor.image,
              spuCode: spu.code,
              spuName: String(spu.category || ''),
              spuImage: String(spu.image || ''),
              colorSkus: firstColor.skus.map((s) => s.item),
              spuSkus: spu.colors.flatMap((c) => c.skus.map((s) => s.item)),
              allSpuColors: spu.colors.map((c) => ({
                key: c.key,
                name: c.name,
                image: c.image,
                skus: c.skus.map((s) => s.item),
              })),
            };
          }
          return current;
        });
      }
    },
    [],
  );

  const activeExpandedSpu = useMemo(() => {
    return (
      spuGroups.find(
        (s) => s.key === (renderedExpandedKey || expandedSpuKey),
      ) || null
    );
  }, [spuGroups, renderedExpandedKey, expandedSpuKey]);



  const filterStats = useMemo(() => {
    const counts: Record<QuickFilter, number> = {
      all: spuGroups.length,
      order: 0,
      stockout: 0,
      urgentReplenish: 0,
      urgentShip: 0,
      warnReplenish: 0,
      warnShip: 0,
      reviewOrSpecial: 0,
      safe: 0,
    };

    spuGroups.forEach((spu) => {
      if (matchesSpuV9StatusFilter(spu, 'order')) counts.order += 1;
      if (matchesSpuV9StatusFilter(spu, 'stockout')) counts.stockout += 1;
      if (matchesSpuV9StatusFilter(spu, 'urgentReplenish')) counts.urgentReplenish += 1;
      if (matchesSpuV9StatusFilter(spu, 'urgentShip')) counts.urgentShip += 1;
      if (matchesSpuV9StatusFilter(spu, 'warnReplenish')) counts.warnReplenish += 1;
      if (matchesSpuV9StatusFilter(spu, 'warnShip')) counts.warnShip += 1;
      if (matchesSpuV9StatusFilter(spu, 'reviewOrSpecial')) counts.reviewOrSpecial += 1;
      if (matchesSpuV9StatusFilter(spu, 'safe')) counts.safe += 1;
    });

    return counts;
  }, [spuGroups]);

  const genderStats = useMemo(() => {
    let female = 0;
    let male = 0;
    let kids = 0;
    let others = 0;

    spuGroups.forEach((spu) => {
      if (spu.gender === '女鞋') female++;
      else if (spu.gender === '男鞋') male++;
      else if (spu.gender === '童鞋') kids++;
      else others++;
    });

    const list: Array<{ gender: string; label: string; count: number }> = [
      { gender: 'all', label: t('全部', 'All'), count: spuGroups.length },
    ];
    if (female > 0) list.push({ gender: '女鞋', label: t('女鞋', "Women's"), count: female });
    if (male > 0) list.push({ gender: '男鞋', label: t('男鞋', "Men's"), count: male });
    if (kids > 0) list.push({ gender: '童鞋', label: t('童鞋', 'Kids'), count: kids });
    if (others > 0) list.push({ gender: '其他', label: t('其他', 'Other'), count: others });

    return list;
  }, [spuGroups, t]);

  const leafCategoryStats = useMemo(() => {
    const map = new Map<string, number>();
    const genderFilterActive =
      selectedGenders.length > 0 && !selectedGenders.includes('all');
    spuGroups.forEach((spu) => {
      if (genderFilterActive && !selectedGenders.includes(spu.gender)) {
        return;
      }
      const leaf = spu.leafCategory || '未分类';
      map.set(leaf, (map.get(leaf) || 0) + 1);
    });

    return Array.from(map.entries())
      .map(([category, count]) => ({ category, count }))
      .sort(
        (a, b) =>
          b.count - a.count || a.category.localeCompare(b.category, locale),
      );
  }, [spuGroups, selectedGenders, locale]);

  const pmcCategories = useMemo(() => {
    const set = new Set<string>();
    spuGroups.forEach((spu) => {
      spu.reorderTypes?.forEach((type) => {
        if (type) set.add(type);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, locale));
  }, [spuGroups, locale]);

  const hasActiveFilters = useMemo(() => {
    return (
      (selectedStatuses.length > 0 && !selectedStatuses.includes('all')) ||
      (selectedGenders.length > 0 && !selectedGenders.includes('all')) ||
      (selectedPositions.length > 0 && !selectedPositions.includes('all')) ||
      orderJudgmentFilter !== 'all' ||
      inTransitTypes.length > 0 ||
      selectedLeafCategories.length > 0 ||
      selectedPmcCategories.length > 0 ||
      sales30dMin !== '' ||
      sales30dMax !== '' ||
      availableMin !== '' ||
      availableMax !== '' ||
      keyword.trim() !== '' || batchSearchTokens.length > 0
    );
  }, [
    selectedStatuses,
    selectedGenders,
    selectedPositions,
    orderJudgmentFilter,
    inTransitTypes,
    selectedLeafCategories,
    selectedPmcCategories,
    sales30dMin,
    sales30dMax,
    availableMin,
    availableMax,
    keyword,
    batchSearchTokens,
  ]);

  // 激活的筛选条件计数（不包含关键词搜索，专门用于移动端折叠按钮展示）
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedStatuses.length > 0 && !selectedStatuses.includes('all')) count++;
    if (selectedGenders.length > 0 && !selectedGenders.includes('all')) count++;
    if (selectedLeafCategories.length > 0) count++;
    if (selectedPmcCategories.length > 0) count++;
    if (selectedPositions.length > 0 && !selectedPositions.includes('all')) count++;
    if (orderJudgmentFilter !== 'all') count++;
    if (inTransitTypes.length > 0) count++;
    if (sales30dMin !== '' || sales30dMax !== '') count++;
    if (availableMin !== '' || availableMax !== '') count++;
    return count;
  }, [
    selectedStatuses,
    selectedGenders,
    selectedLeafCategories,
    selectedPmcCategories,
    selectedPositions,
    orderJudgmentFilter,
    inTransitTypes,
    sales30dMin,
    sales30dMax,
    availableMin,
    availableMax,
  ]);

  const handleLocateTarget = useCallback(() => {
    if (!focusTarget || !focusTarget.spuKey) {
      toast.warning(t('当前暂无需要定位的目标 SKU', 'No target SKU to locate'));
      return;
    }
    const targetSpuKey = focusTarget.spuKey;
    isExternalNavigatingRef.current = true;
    userCollapsedRef.current = false;

    // 关键修复 1：设置 pendingScrollRef，确保即使 resetAllFilters() 触发重新渲染，
    // useLayoutEffect 也能在生成的新 flowRows 中执行可靠滚动定位
    pendingScrollRef.current = {
      key: targetSpuKey,
      behavior: 'smooth',
      preferExpanded: true,
    };

    resetAllFilters();
    setRenderedExpandedKey(targetSpuKey);
    setExpandedSpuKey(targetSpuKey);
    setExpandedDetailsOpen(true);

    const targetSpu = spuGroups.find(
      (s) => s.key === targetSpuKey || s.code === targetSpuKey,
    );
    const matchedColor = targetSpu?.colors.find(
      (c) =>
        c.name === focusTarget.colorKey ||
        c.key === focusTarget.colorKey ||
        c.key === `${targetSpuKey}_${focusTarget.colorKey}`,
    );
    if (matchedColor) {
      setSelectedColorKey(matchedColor.key);
    } else if (focusTarget.colorKey) {
      setSelectedColorKey(`${targetSpuKey}_${focusTarget.colorKey}`);
    } else if (targetSpu?.colors[0]) {
      setSelectedColorKey(targetSpu.colors[0].key);
    }

    if (focusTarget.skuCode) {
      setSelectedSkuCode(focusTarget.skuCode);
      handledUrlQuerySkuRef.current = focusTarget.skuCode;
      handledUrlQuerySpuRef.current = '';
      isInternalUrlSyncRef.current = true;
      syncQueryToOperationsRoute(
        (prev) => {
          if (prev.get('sku') === focusTarget.skuCode && !prev.has('spu')) return prev;
          const next = new URLSearchParams(prev);
          next.set('sku', focusTarget.skuCode);
          next.delete('spu');
          return next;
        },
        { replace: true },
      );
    }

    // 关键修复 2：激活全局聚焦上下文并触发脉冲高亮视觉反馈
    const matchedSku =
      matchedColor?.skus.find((s) => s.skuCode === focusTarget.skuCode) ||
      targetSpu?.colors.flatMap((c) => c.skus).find((s) => s.skuCode === focusTarget.skuCode);
    if (matchedSku?.item) {
      focusSku(matchedSku.item, { source: 'spuOperations' });
    }

    setLocatingSpuKey(targetSpuKey);
    setLocatingSkuCode(focusTarget.skuCode || null);
    if (locateHighlightTimerRef.current !== null) {
      window.clearTimeout(locateHighlightTimerRef.current);
    }
    locateHighlightTimerRef.current = window.setTimeout(() => {
      setLocatingSpuKey(null);
      setLocatingSkuCode(null);
      locateHighlightTimerRef.current = null;
    }, 2200);

    // 关键修复 3：弹出明确通知反馈
    const spuCodeDisplay = targetSpu?.code || targetSpuKey;
    const colorNameDisplay = matchedColor?.name
      ? ` · ${matchedColor.name === '默认色' ? t('默认色', 'Default') : matchedColor.name}`
      : '';
    const skuCodeDisplay = focusTarget.skuCode ? ` · SKU: ${focusTarget.skuCode}` : '';
    toast.success(tf('已定位当前 SKU ({detail})', 'Located SKU ({detail})', {
      detail: `${spuCodeDisplay}${colorNameDisplay}${skuCodeDisplay}`,
    }));

    // 关键修复 4：独立调度多轮对齐重试，不受 cancelScheduledScroll 误伤
    clearLocateTimers();
    const tryScroll = (attempts = 15) => {
      const ok = scrollToSpu(targetSpuKey, 'smooth', true);
      if (!ok && attempts > 0) {
        requestAnimationFrame(() => {
          tryScroll(attempts - 1);
        });
      }
    };
    tryScroll();

    const lt1 = window.setTimeout(() => {
      if (isActiveRef.current && targetSpuKey) {
        scrollToSpu(targetSpuKey, 'smooth', true);
      }
    }, 200);
    const lt2 = window.setTimeout(() => {
      if (isActiveRef.current && targetSpuKey) {
        scrollToSpu(targetSpuKey, 'smooth', true);
      }
    }, 450);
    const lt3 = window.setTimeout(() => {
      if (isActiveRef.current && targetSpuKey) {
        scrollToSpu(targetSpuKey, 'smooth', true);
      }
    }, 800);
    locateTimersRef.current.push(lt1, lt2, lt3);
  }, [
    clearLocateTimers,
    focusSku,
    focusTarget,
    resetAllFilters,
    scrollToSpu,
    spuGroups,
    syncQueryToOperationsRoute,
    t,
    tf,
  ]);

  // 筛选仅收起失配的展开款，不把列表加载或筛选当成用户选款。
  useEffect(() => {
    if (!isActive || !expandedSpuKey) return;
    if (filteredSpus.length > 0) {
      // 外部跳转或主动定位过程，等待筛选重置生效期间，阻断被第一款覆盖
      if (
        isExternalNavigatingRef.current &&
        focusTarget?.spuKey &&
        (expandedSpuKey === focusTarget.spuKey ||
          spuGroups.some(
            (s) =>
              (s.key === focusTarget.spuKey || s.code === focusTarget.spuKey) &&
              (s.key === expandedSpuKey || s.code === expandedSpuKey),
          ))
      ) {
        if (
          filteredSpus.some(
            (s) =>
              s.key === focusTarget.spuKey || s.code === focusTarget.spuKey,
          )
        ) {
          isExternalNavigatingRef.current = false;
        }
        return;
      }
      isExternalNavigatingRef.current = false;

      // 如果当前展开款仍在新筛选结果中，保持其展开状态
      if (expandedSpuKey && filteredSpus.some((s) => s.key === expandedSpuKey)) {
        return;
      }

      // 若用户显式点击卡片收起且未发生筛选条件变动，则尊重用户意图保持收起态
      if (userCollapsedRef.current) {
        return;
      }

      setRenderedExpandedKey(null);
      setExpandedSpuKey(null);
      setExpandedDetailsOpen(false);
      setSelectedColorKey(null);
      setSelectedSkuCode(null);
    } else {
      // 筛选结果为 0 时平滑收起展开卡片
      if (isExternalNavigatingRef.current) return;
      if (expandedSpuKey) {
        setExpandedSpuKey(null);
        setRenderedExpandedKey(null);
        setExpandedDetailsOpen(false);
      }
    }
  }, [isActive, filteredSpus, expandedSpuKey, focusTarget, spuGroups]);

  const activeColorGroup = useMemo(() => {
    if (!activeExpandedSpu) return null;
    return (
      activeExpandedSpu.colors.find(
        (c) =>
          c.key === selectedColorKey ||
          c.name === selectedColorKey ||
          (selectedColorKey && c.key.endsWith(`_${selectedColorKey}`)),
      ) ||
      activeExpandedSpu.colors[0] ||
      null
    );
  }, [activeExpandedSpu, selectedColorKey]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, spu: SpuGroup, colorName?: string) => {
      e.preventDefault();
      const isExpanded = expandedSpuKey === spu.key;
      const resolvedColor =
        colorName || (spu.key === expandedSpuKey ? activeColorGroup?.name : undefined);
      setContextMenuTarget({
        spu: spu.code,
        color: resolvedColor,
        x: e.clientX,
        y: e.clientY,
        customActions: [
          {
            key: 'toggle-spu-detail',
            label: isExpanded
              ? t('收起款色码明细', 'Collapse Style Breakdown')
              : t('展开款色码明细', 'Expand Style Breakdown'),
            icon: Layers,
            iconColor: 'text-primary',
            onSelect: () => handleToggleSpu(spu.key),
          },
          {
            key: 'only-spu',
            label: tf('筛选仅看此款 ({code})', 'Filter This Style ({code})', { code: spu.code }),
            icon: Search,
            iconColor: 'text-indigo-500',
            onSelect: () => setKeyword(spu.code),
          },
          ...(spu.image
            ? [
                {
                  key: 'preview-image',
                  label: t('预览商品大图', 'Preview Product Image'),
                  icon: Eye,
                  iconColor: 'text-blue-500',
                  onSelect: () => openImagePreview(spu.image!, spu.code),
                },
              ]
            : []),
        ],
      });
    },
    [activeColorGroup, expandedSpuKey, handleToggleSpu, openImagePreview, t, tf],
  );

  const colorDistributionData = useMemo<DistributionDatum[]>(
    () =>
      (activeExpandedSpu?.colors || []).map((color) => ({
        key: color.key,
        label: color.name === '默认色' ? t('默认色', 'Default') : td(color.name),
        available: color.available,
        sales: color.sales,
      })),
    [activeExpandedSpu, t, td],
  );

  const sizeDistributionData = useMemo<DistributionDatum[]>(
    () =>
      (activeColorGroup?.skus || []).map((sku) => ({
        key: sku.skuCode,
        label: sku.size === '均码' ? t('均码', 'OS') : td(sku.size),
        available: sku.available,
        sales: sku.sales,
      })),
    [activeColorGroup, t, td],
  );

  const selectColorByKey = useCallback(
    (colorKey: string, forceMode?: SkuDecisionDockMode) => {
      const color = activeExpandedSpu?.colors.find(
        (entry) => entry.key === colorKey,
      );
      if (!color || !activeExpandedSpu) return;
      setSelectedColorKey(color.key);

      // 切换颜色时：优先匹配当前相同尺码的 SKU，若无同尺码则回退至该颜色第 1 个 SKU
      const currentSku = activeExpandedSpu.colors
        .flatMap((c) => c.skus)
        .find((s) => s.skuCode === selectedSkuCode);
      const currentSize = currentSku?.size;
      const targetSku =
        (currentSize ? color.skus.find((s) => s.size === currentSize) : undefined) ||
        color.skus[0];

      if (targetSku) {
        selectSku(targetSku);
      }

      // 双向同步：若侧边坞已处于 SKU 维度，再次点击当前颜色时升格切换至该颜色全尺码汇总维度；若点击不同颜色则切换至对应尺码
      setActiveDockTarget((current) => {
        if (!current) return null;

        const isCurrentColor =
          current.colorKey === color.key ||
          current.colorName === color.name ||
          (current.colorKey && color.key.endsWith(`_${current.colorKey}`));

        const shouldPromoteToColor =
          forceMode === 'color' || (current.mode === 'sku' && isCurrentColor);

        if (shouldPromoteToColor) {
          return {
            mode: 'color',
            spuCode: activeExpandedSpu.code,
            spuName: activeExpandedSpu.category,
            spuImage: activeExpandedSpu.image,
            colorKey: color.key,
            colorName: color.name,
            colorImage: color.image,
            colorSkus: color.skus.map((s) => s.item),
            spuSkus: activeExpandedSpu.colors.flatMap((c) => c.skus.map((s) => s.item)),
            allSpuColors: activeExpandedSpu.colors.map((c) => ({
              key: c.key,
              name: c.name,
              image: c.image,
              skus: c.skus.map((s) => s.item),
            })),
          };
        }

        if (current.mode === 'sku') {
          if (!targetSku) return current;
          const spu = activeExpandedSpu;
          const allColorSkus = color.skus.map((s) => s.item);
          return {
            mode: 'sku',
            item: targetSku.item,
            spuCode: spu.code,
            spuName: String(spu.category || targetSku.item.cells?.category || ''),
            spuImage: String(spu.image || targetSku.item.cells?.goodsImage || ''),
            colorKey: color.key,
            colorName: color.name,
            colorImage: color.image,
            colorSkus: allColorSkus,
            spuSkus: spu.colors.flatMap((c) => c.skus.map((s) => s.item)),
            allSpuColors: spu.colors.map((c) => ({
              key: c.key,
              name: c.name,
              image: c.image,
              skus: c.skus.map((s) => s.item),
            })),
          };
        }
        if (current.mode !== 'color' && current.mode !== 'spu') return current;
        return {
          mode: 'color',
          colorKey: color.key,
          colorName: color.name,
          colorImage: color.image,
          spuCode: activeExpandedSpu.code,
          spuName: activeExpandedSpu.category,
          spuImage: String(activeExpandedSpu.image || ''),
          colorSkus: color.skus.map((s) => s.item),
          spuSkus: activeExpandedSpu.colors.flatMap((c) => c.skus.map((s) => s.item)),
          allSpuColors: activeExpandedSpu.colors.map((c) => ({
            key: c.key,
            name: c.name,
            image: c.image,
            skus: c.skus.map((s) => s.item),
          })),
        };
      });
    },
    [activeExpandedSpu, selectSku, selectedSkuCode],
  );

  const selectSkuByCode = useCallback(
    (skuCode: string) => {
      const sku = activeColorGroup?.skus.find(
        (entry) => entry.skuCode === skuCode,
      );
      if (sku) selectSku(sku);
    },
    [activeColorGroup, selectSku],
  );

    const handleNavigateSku = useCallback(
    (direction: 1 | -1) => {
      if (!activeDockTarget) return;
      let skuPool: SkuDetail[] = [];
      if (activeColorGroup && activeColorGroup.skus.length > 0) {
        skuPool = activeColorGroup.skus;
      } else if (activeExpandedSpu) {
        skuPool = activeExpandedSpu.colors.flatMap((c) => c.skus);
      }
      if (skuPool.length === 0) return;
      const currentItem = activeDockTarget.item;
      const currentIndex = currentItem
        ? skuPool.findIndex(
            (s) =>
              s.item.id === currentItem.id ||
              s.skuCode === currentItem.cells.skuCode,
          )
        : -1;
      let nextIndex = currentIndex + direction;
      if (nextIndex < 0) nextIndex = skuPool.length - 1;
      if (nextIndex >= skuPool.length) nextIndex = 0;
      const nextSku = skuPool[nextIndex];
      if (nextSku) {
        selectSku(nextSku);
        setActiveDockTarget((prev) =>
          prev
            ? {
                ...prev,
                item: nextSku.item,
              }
            : null,
        );
      }
    },
    [activeDockTarget, activeColorGroup, activeExpandedSpu, selectSku],
  );

  const handleDockSelectSpuMode = useCallback(() => {
    if (!activeExpandedSpu) return;
    setActiveDockTarget({
      mode: 'spu',
      spuCode: activeExpandedSpu.code,
      spuName: String(activeExpandedSpu.category || ''),
      spuImage: String(activeExpandedSpu.image || ''),
      spuSkus: activeExpandedSpu.colors.flatMap((c) => c.skus.map((s) => s.item)),
      allSpuColors: activeExpandedSpu.colors.map((c) => ({
        key: c.key,
        name: c.name,
        image: c.image,
        skus: c.skus.map((s) => s.item),
      })),
    });
  }, [activeExpandedSpu]);

  const handleOpenDockTarget = useCallback(
    (target: SkuDecisionDockTarget) => {
      cancelPendingDrawerClose();
      setDrawerClosing(false);
      setActiveDockTarget(target);
      const spuCode = target.spuCode;
      const spu = spuGroups.find(
        (s) => s.code === spuCode || s.key === spuCode,
      );
      if (spu && expandedSpuKey !== spu.key) {
        setRenderedExpandedKey(spu.key);
        setExpandedSpuKey(spu.key);
        setExpandedDetailsOpen(true);
      }
      requestAnimationFrame(() => {
        scrollToSpu(spuCode, 'smooth', true);
      });
    },
    [expandedSpuKey, scrollToSpu, spuGroups],
  );

  return (
    <div
      className={`spu-hierarchy-page-new spu-operations-page ${
        isEntering ? 'is-entering' : ''
      } ${
        activeDockTarget ? 'has-decision-dock' : ''
      }`}
    >
      {/* 主工作区独立滚动容器：承载吸顶筛选栏与卡片列表，独立纵向滚动，右边缘滚动条绝不被侧边栏遮盖 */}
      <div
        ref={pageRef}
        className="spu-hierarchy-main-scroll"
        onScroll={handleFlowScroll}
        onWheel={handleUserInteractingScroll}
        onTouchMove={handleUserInteractingScroll}
        onPointerDownCapture={handleUserInteractingScroll}
        onKeyDownCapture={(event) => {
          if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
            handleUserInteractingScroll();
          }
        }}
      >
        {/* 1. 吸顶固定集成控台 */}
      <div ref={stickyBarRef} className="spu-v2-sticky-bar">
        <div className="spu-v2-toolbar-inner">
          {/* 移动端主行（聚合搜索框、移动端筛选折叠按钮、排序与定位按钮） */}
          <div
            className="spu-v2-mobile-primary-row"
            style={
              isMobile
                ? {
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    width: '100%',
                    flexWrap: 'wrap',
                  }
                : {
                    display: 'contents',
                  }
            }
          >
            {/* 1. 搜索框与批量搜索 */}
            <div
              className={`spu-v2-search ${batchSearchTokens.length > 0 ? 'has-batch-search' : ''}`}
              style={!isMobile ? { order: 1 } : { flex: '1 1 100%', width: '100%', maxWidth: 'none', minWidth: 0 }}
            >
              <Search size={13} className="search-icon" />
              <input
                type="text"
                placeholder={
                  batchSearchTokens.length > 0
                    ? tf('已批量筛选 {count} 项 (点击右侧管理)', 'Batch filtered: {count} items (manage on right)', { count: batchSearchTokens.length })
                    : t('搜索款号/品类/颜色/SKU...', 'Search style/category/color/SKU...')
                }
                value={keyword}
                onChange={(e) => {
                  handleSearchChange(e.target.value);
                  if (batchSearchTokens.length > 0) {
                    setBatchSearchTokens([]);
                  }
                }}
              />
              {(keyword || batchSearchTokens.length > 0) && (
                <button
                  type="button"
                  className="clear-btn"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={() => {
                    handleSearchChange('');
                    setBatchSearchTokens([]);
                  }}
                  aria-label={t('清空搜索', 'Clear search')}
                  title={t('清空搜索', 'Clear search')}
                >
                  <X size={12} />
                </button>
              )}
              <BatchSearchPopover
                tokens={batchSearchTokens}
                mode={batchSearchMode}
                singleKeyword={keyword}
                onChange={(res) => {
                  setBatchSearchTokens(res.tokens);
                  setBatchSearchMode(res.mode);
                  if (res.tokens.length === 1) {
                    setKeyword(res.tokens[0]);
                  } else if (res.tokens.length > 1) {
                    setKeyword('');
                  }
                }}
              />
            </div>

            {/* 移动端筛选折叠按钮 */}
            <button
              type="button"
              className={`spu-v2-mobile-filter-toggle font-mono ${mobileFilterOpen ? 'is-active' : ''} ${activeFilterCount > 0 ? 'has-filters' : ''}`}
              onClick={() => setMobileFilterOpen((prev) => !prev)}
              aria-expanded={mobileFilterOpen}
              style={
                isMobile
                  ? {
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      height: '28px',
                      padding: '0 9px',
                      fontSize: '11.5px',
                      borderRadius: 'var(--lt-radius-sm, 4px)',
                      border:
                        activeFilterCount > 0
                          ? '1px solid var(--primary)'
                          : '1px solid var(--border)',
                      background:
                        activeFilterCount > 0
                          ? 'var(--primary-subtle, var(--lt-color-rhine-blue-glow, rgba(0, 147, 175, 0.08)))'
                          : 'var(--card)',
                      color:
                        activeFilterCount > 0
                          ? 'var(--primary)'
                          : 'var(--foreground)',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }
                  : { display: 'none' }
              }
            >
              <Filter size={12} />
              <span>{t('筛选', 'Filters')}</span>
              {activeFilterCount > 0 && (
                <span
                  className="spu-v2-mobile-filter-badge spu-v2-filter-badge font-mono"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: '16px',
                    height: '16px',
                    padding: '0 4px',
                    fontSize: '10px',
                    fontWeight: 600,
                    borderRadius: '9999px',
                    background: 'var(--primary)',
                    color: 'var(--primary-foreground, #ffffff)',
                    lineHeight: 1,
                  }}
                >
                  {activeFilterCount}
                </span>
              )}
              {mobileFilterOpen ? (
                <ChevronUp size={12} />
              ) : (
                <ChevronDown size={12} />
              )}
            </button>

            {/* 3. 排序与定位 */}
            <div
              className="spu-v2-inline-tools"
              style={!isMobile ? { order: 3 } : { flexShrink: 0, marginLeft: 'auto', width: 'auto' }}
            >
              <SortFilterPopover
                value={sortBy}
                sortOrder={sortOrder}
                onSortOrderChange={setSortOrder}
                options={SPU_SORT_OPTIONS}
                onChange={(val) => setSortBy(val as SpuSortKey)}
                storageKey={SPU_DEFAULT_SORT_STORAGE_KEY}
              />

              {focusTarget && (
                <button
                  type="button"
                  className="spu-v2-locate-target-btn font-mono"
                  onClick={handleLocateTarget}
                  title={t('清除筛选并直接展开定位当前目标 SKU', 'Clear filters and scroll to target SKU')}
                >
                  <Locate size={12} className="locate-icon" />
                  <span>{t('定位当前 SKU', 'Locate SKU')}</span>
                </button>
              )}
            </div>
          </div>

          {/* 2. 筛选 Popover 组 */}
          <div
            className={`spu-v2-filter-cluster ${mobileFilterOpen ? 'is-open' : 'is-collapsed'}`}
            style={
              isMobile
                ? {
                    maxHeight: mobileFilterOpen ? '200px' : '0px',
                    opacity: mobileFilterOpen ? 1 : 0,
                    overflowX: mobileFilterOpen ? 'auto' : 'hidden',
                    overflowY: 'hidden',
                    transition:
                      'max-height 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease',
                    pointerEvents: mobileFilterOpen ? 'auto' : 'none',
                    display:
                      !mobileFilterOpen &&
                      typeof window !== 'undefined' &&
                      !window.matchMedia('(prefers-reduced-motion: reduce)')
                        .matches
                        ? 'flex'
                        : mobileFilterOpen
                          ? 'flex'
                          : 'none',
                    width: '100%',
                    flexWrap: 'nowrap',
                    gap: '6px',
                    paddingBottom: mobileFilterOpen ? '2px' : '0px',
                  }
                : { order: 2 }
            }
          >
            {/* 状态快捷多选 Popover */}
            <StatusFilterPopover
              selectedStatuses={selectedStatuses}
              filterStats={filterStats}
              onChange={setSelectedStatuses}
            />

            {/* 性别多选 Popover */}
            <GenderFilterPopover
              selectedGenders={selectedGenders}
              genderStats={genderStats}
              onChange={setSelectedGenders}
            />

            {/* 末尾品类多选 Popover */}
            <LeafCategoryFilterPopover
              selectedCategories={selectedLeafCategories}
              categoryStats={leafCategoryStats}
              totalCount={
                selectedGenders.length === 0 || selectedGenders.includes('all')
                  ? spuGroups.length
                  : spuGroups.filter((s) => selectedGenders.includes(s.gender)).length
              }
              onChange={setSelectedLeafCategories}
            />

            {/* 更多筛选 Popover */}
            <MoreFilterPopover
              selectedPmcCategories={selectedPmcCategories}
              pmcCategories={pmcCategories}
              onPmcChange={setSelectedPmcCategories}
              selectedPositions={selectedPositions}
              onPositionChange={setSelectedPositions}
              orderJudgment={orderJudgmentFilter}
              onOrderJudgmentChange={setOrderJudgmentFilter}
              inTransitTypes={inTransitTypes}
              onInTransitChange={setInTransitTypes}
              sales30dMin={sales30dMin}
              setSales30dMin={setSales30dMin}
              sales30dMax={sales30dMax}
              setSales30dMax={setSales30dMax}
              availableMin={availableMin}
              setAvailableMin={setAvailableMin}
              availableMax={availableMax}
              setAvailableMax={setAvailableMax}
              onResetMore={() => {
                setSelectedPmcCategories([]);
                setSelectedPositions([]);
                setOrderJudgmentFilter('all');
                setInTransitTypes([]);
                setSales30dMin('');
                setSales30dMax('');
                setAvailableMin('');
                setAvailableMax('');
              }}
            />

            {/* 一键清空所有筛选 */}
            {hasActiveFilters && (
              <button
                type="button"
                className="spu-v2-reset-filters-btn font-mono"
                onClick={resetAllFilters}
                title={t('清空所有已选筛选条件', 'Clear all active filters')}
              >
                <RotateCcw size={12} />
                <span>{t('重置', 'Reset')}</span>
              </button>
            )}
          </div>

          {/* 控台右侧遥测数据 */}
          <div
            className="telemetry-summary-compact font-mono"
            style={!isMobile ? { order: 4 } : undefined}
          >
            <span>
              {t('款', 'Styles')}{' '}
              <b>
                <AnimatedNumber value={summaryMetrics.spuCount} />
              </b>
            </span>
            <span>
              {t('色', 'Colors')}{' '}
              <b>
                <AnimatedNumber value={summaryMetrics.totalColors} />
              </b>
            </span>
            <span>
              SKU{' '}
              <b>
                <AnimatedNumber value={summaryMetrics.totalSkus} />
              </b>
            </span>
            <span>
              {t('总可用', 'Avail')}{' '}
              <b>
                <AnimatedNumber value={summaryMetrics.totalAvailable} />
              </b>
            </span>
            {countryScope === 'vietnam' ? (
              <span title={t('越南站点暂不参与四国补货测算', 'Vietnam is excluded from 4-country replenishment calculations')}>
                {t('需下单', 'Order')} <b>{t('暂不参与', 'Excluded')}</b>
              </span>
            ) : filteredSpus.length > 0 && !summaryMetrics.hasReadyV9 ? (
              <span title={t('当前快照暂无四国补货数据', 'No 4-country replenishment data in current snapshot')}>
                {t('需下单', 'Order')} <b>{t('未就绪', 'Not Ready')}</b>
              </span>
            ) : (
              <span className="alarm-text">
                {t('需下单', 'Order')}{' '}
                <b>
                  +<AnimatedNumber value={summaryMetrics.totalOrder} />
                </b>
              </span>
            )}
          </div>
        </div>
        {focusedSkuExcluded && (
          <span className="spu-v2-focus-filter-notice" role="status">
            {t('该 SKU 不符合当前筛选', 'Target SKU is hidden by current filters')}
          </span>
        )}
      </div>

      {/* 2. 虚拟滚动卡片网格：高效按需渲染 */}
      <div ref={flowListRef} className="spu-v2-flow-list">
        <div
          className="spu-virtual-list-inner"
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const rowIndex = virtualRow.index;
            const rowSpus = flowRows[rowIndex];
            if (!rowSpus) return null;

            const currentExpandedKey = renderedExpandedKey || expandedSpuKey;
            const expandedSpuInThisRow = rowSpus.find(
              (spu) => spu.key === currentExpandedKey,
            );
            const isExpandedInThisRow = Boolean(
              expandedSpuInThisRow &&
                expandedDetailsOpen &&
                (expandedSpuKey === expandedSpuInThisRow.key ||
                  renderedExpandedKey === expandedSpuInThisRow.key),
            );
            const isSingleSpuInRow = rowSpus.length === 1;
            // 当单列（移动端或极窄屏）或当前行仅 1 款且处于展开态时，执行 100% 原位替换展开（仅渲染 SpuExpandedCard，不渲染 SpuCardItem）
            const shouldReplaceInPlace =
              isExpandedInThisRow &&
              (cardColumns === 1 || isSingleSpuInRow);

            return (
              <div
                className="spu-v2-row-group"
                key={virtualRow.key}
                data-index={rowIndex}
                ref={rowVirtualizer.measureElement}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start}px)`,
                }}
              >
                {!shouldReplaceInPlace && (
                  <div
                    className="spu-v2-flow-row"
                    style={{
                      gridTemplateColumns: `repeat(${cardColumns}, minmax(0, 1fr))`,
                    }}
                  >
                    {rowSpus.map((spu, colIndex) => {
                      const globalIndex = rowIndex * cardColumns + colIndex;
                      const isSelected =
                        (expandedSpuKey === spu.key ||
                          renderedExpandedKey === spu.key) &&
                        expandedDetailsOpen;

                      const staggerDelay = `${Number((Math.min(rowIndex, 3) * 0.08 + colIndex * 0.05).toFixed(3))}s`;

                      return (
                        <SpuCardItem
                          key={spu.key}
                          spu={spu}
                          index={globalIndex}
                          isSelected={isSelected}
                          staggerDelay={staggerDelay}
                          onToggleSpu={handleToggleSpu}
                          setSpuCardRef={setSpuCardRef}
                          countryScope={countryScope}
                          onOpenTargetMonthly={handleOpenTargetMonthly}
                          onOpenStyleColorPosition={
                            handleOpenStyleColorPosition
                          }
                          onOpenReorderAllocation={handleOpenReorderAllocation}
                          onContextMenu={handleContextMenu}
                        />
                      );
                    })}
                  </div>
                )}

                {/* 展开面板：作为独立全宽块级容器展开 */}
                {expandedSpuInThisRow && (
                  <div
                    className={`spu-expanded-row-block ${
                      expandedDetailsOpen &&
                      expandedSpuKey === expandedSpuInThisRow.key
                        ? 'is-open'
                        : 'is-closing'
                    }`}
                  >
                    <div className="spu-expanded-block-inner">
                      <SpuExpandedCard
                        spu={expandedSpuInThisRow}
                        activeColorGroup={activeColorGroup}
                        colorDistributionData={colorDistributionData}
                        sizeDistributionData={sizeDistributionData}
                        selectedColorKey={selectedColorKey}
                        selectedSkuCode={selectedSkuCode}
                        locatingSkuCode={locatingSkuCode}
                        isLocatingPulse={locatingSpuKey === expandedSpuInThisRow.key}
                        expandedDetailsOpen={expandedDetailsOpen}
                        onToggleSpu={handleToggleSpu}
                        onSelectColorByKey={selectColorByKey}
                        onSelectSkuByCode={selectSkuByCode}
                        onSelectSku={selectSku}
                        onOpenDecisionDetail={openDecisionDetail}
                        onOpenReplenishment={openReplenishment}
                        onOpenImagePreview={openImagePreview}
                        onTrackImageHover={trackImageHover}
                        onClearImageHover={clearImageHover}
                        setExpandedCardRef={setExpandedCardRef}
                        countryScope={countryScope}
                        onOpenDockTarget={handleOpenDockTarget}
                        onOpenTargetMonthly={handleOpenTargetMonthly}
                        onOpenStyleColorPosition={handleOpenStyleColorPosition}
                        onOpenReorderAllocation={handleOpenReorderAllocation}
                        onContextMenu={handleContextMenu}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {filteredSpus.length === 0 && (() => {
        const vietnamCandidateCount =
          countryScope === 'vietnam' && !hasActiveFilters && onlyActiveSku
            ? (allSheetItems ?? []).filter((item) =>
                Number(item.cells?.vietnamAvailableStock || 0) > 0 ||
                Number(item.cells?.vietnamOverseasInTransit || 0) > 0 ||
                Number(item.cells?.vietnam30dSales || 0) > 0,
              ).length
            : 0;
        if (countryScope === 'vietnam' && !hasActiveFilters && onlyActiveSku && vietnamCandidateCount > 0) {
          return (
            <OperationalEmptyState className="spu-v2-empty">
              <PackageSearch
                size={36}
                style={{ opacity: 0.4, marginBottom: '8px' }}
              />
              <p>
                {t('当前全局已开启「仅看保留 SKU」，越南站点共有 ', '"Keep Only Retained SKUs" is active globally; Vietnam has ')}
                <strong>{vietnamCandidateCount}</strong>
                {t(' 条有库存/在途/销量的 SKU 尚未维护「保留」产品定位', ' SKUs with stock/transit/sales not yet set to "Retain" product tier')}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {onShowAllSkus && (
                  <button
                    type="button"
                    className="spu-v2-reset-empty-btn font-mono"
                    onClick={onShowAllSkus}
                  >
                    <span>{t('临时显示全部 SKU', 'Show All SKUs Temporarily')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="spu-v2-reset-empty-btn font-mono"
                  onClick={() => navigate(INVENTORY_ROUTES.styleColorPositionConfig)}
                >
                  <span>{t('前往定位维护', 'Go to Tier Settings')}</span>
                </button>
              </div>
            </OperationalEmptyState>
          );
        }
        return (
          <OperationalEmptyState className="spu-v2-empty">
            <PackageSearch
              size={36}
              style={{ opacity: 0.4, marginBottom: '8px' }}
            />
            <p>{t('未找到符合当前多维筛选条件的款项', 'No styles match current multi-dimensional filters')}</p>
            {hasActiveFilters && (
              <button
                type="button"
                className="spu-v2-reset-empty-btn font-mono"
                onClick={resetAllFilters}
              >
                <RotateCcw size={12} />
                <span>{t('清空所有筛选条件', 'Clear All Filters')}</span>
              </button>
            )}
          </OperationalEmptyState>
        );
      })()}
      </div>

      <ImageHoverPreviewCard image={hoveredImage} />
      {activeDockTarget && (
        <aside
          className={`spu-decision-dock-drawer ${drawerClosing ? 'is-closing' : ''}`}
          aria-label={t('SKU决策分析坞', 'SKU Decision Dock')}
        >
          <React.Suspense
            fallback={
              <div
                className="spu-decision-dock-loading-skeleton"
                style={{
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                  height: '100%',
                  boxSizing: 'border-box',
                  background: 'var(--lt-color-bg-card, #ffffff)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ height: '28px', width: '180px', background: 'var(--lt-color-fill-secondary, rgba(0,0,0,0.06))', borderRadius: '4px' }} />
                  <div style={{ height: '24px', width: '60px', background: 'var(--lt-color-fill-secondary, rgba(0,0,0,0.06))', borderRadius: '4px' }} />
                </div>
                <div style={{ height: '80px', width: '100%', background: 'var(--lt-color-fill-secondary, rgba(0,0,0,0.06))', borderRadius: '8px' }} />
                <div style={{ height: '140px', width: '100%', background: 'var(--lt-color-fill-secondary, rgba(0,0,0,0.06))', borderRadius: '8px' }} />
                <div style={{ flex: 1, width: '100%', background: 'var(--lt-color-fill-secondary, rgba(0,0,0,0.04))', borderRadius: '8px' }} />
              </div>
            }
          >
            <SkuDecisionDock
              target={activeDockTarget}
              item={activeDockTarget.item || undefined}
              rows={rows}
              countryScope={countryScope}
              configs={configs}
              decisionRow={
                activeDockTarget.item
                  ? decisionRowsByLegacyId?.get(activeDockTarget.item.id)
                  : undefined
              }
              onNavigateSku={handleNavigateSku}
              onClose={closeDecisionDetail}
              onSelectColorKey={selectColorByKey}
              onSelectSpuMode={handleDockSelectSpuMode}
              className="spu-v2-decision-drawer-inner"
            />
          </React.Suspense>
        </aside>
      )}
      <React.Suspense fallback={null}><ImagePreviewModal image={activeImage} onClose={closeImagePreview} /></React.Suspense>

      <MaintenanceContextMenu
        target={contextMenuTarget}
        onClose={() => setContextMenuTarget(null)}
        currentPage="spuOperations"
      />
    </div>
  );
}
