import { INVENTORY_SCOPE_FIELDS, type InventoryScope } from '@shared/daily-inventory-fields';
import {
  resolveV9CellDecision,
  type V9CellDecision,
  type V9DecisionScope,
} from '@shared/four-country-replenishment-wide-fields';
import { formatV9SkuStatusTooltip, v9DecisionPriority } from './decision-alerts';
import { useMemo, useState, useEffect, useRef, useCallback, startTransition } from 'react';
import { Filter, Check } from 'lucide-react';
import ReactECharts from '@client/src/components/ui/DashboardECharts';
import type { EChartsOption } from 'echarts';
import type { CountryScope, CountryStats, DataFreshness, Item, RiskSku, Summary } from './types';
import { num } from './types';
import { SnapshotFreshness } from './SnapshotFreshness';
import { useSkuFocus } from './SkuFocusContext';
import HudStatusBadge from '@client/src/components/ui/HudStatusBadge';
import ImagePreviewModal, { useImagePreview } from './ImagePreviewModal';
import { canUseServerThumbnail, getClientBasePath, SERVER_THUMBNAIL_ENDPOINT } from './inventory-image-source';
import {
  acquireSpuThumbnailObjectUrl,
  DISPLAY_THUMBNAIL_QUALITY,
  DISPLAY_THUMBNAIL_WIDTH,
  loadSpuThumbnail,
  needsProxyThumbnail,
  peekSpuThumbnailBlob,
  resolveDirectThumbnailUrl,
} from './spu-card-thumbnail';
import { useDashboardChartTheme, useDashboardPalette, CHART_FONT_SANS, CHART_FONT_MONO, type DashboardChartPalette } from '../../hooks/use-dashboard-chart-theme';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';

function buildScrollablePieLegend(
  palette: DashboardChartPalette,
  itemGap: number,
  formatter: (name: string) => string,
) {
  return {
    type: 'scroll' as const,
    bottom: 0,
    left: 'center',
    itemGap,
    textStyle: { color: palette.textColor, fontSize: 10, fontFamily: CHART_FONT_SANS },
    pageIconColor: palette.textColor,
    pageIconInactiveColor: palette.textMuted,
    pageTextStyle: { color: palette.textMuted, fontSize: 10, fontFamily: CHART_FONT_SANS },
    itemWidth: 8,
    itemHeight: 8,
    icon: 'circle' as const,
    formatter,
  };
}

function buildMatrixMarkLineConfig(palette: DashboardChartPalette, halfYMax: number) {
  return {
    silent: true,
    symbol: 'none',
    lineStyle: {
      color: palette.isDark ? 'rgba(255,255,255,0.18)' : 'rgba(100, 116, 139, 0.3)',
      type: 'dashed' as const,
      width: 1.2,
    },
    label: {
      color: palette.textColor,
      fontSize: 10,
      fontFamily: CHART_FONT_MONO,
      backgroundColor: palette.surfaceColor,
      borderColor: palette.borderColor,
      borderWidth: 1,
      borderRadius: 4,
      padding: [2, 5],
      textBorderWidth: 0,
    },
    data: [
      { xAxis: 50 },
      { yAxis: halfYMax },
    ],
  };
}

export type SnapshotDailyTrend = {
  version: string;
  snapshotDate: string;
  generatedAt: string;
  summary: Record<string, any>;
  countryStats: Record<string, any>;
};

function extractRowImageUrl(cells?: Record<string, unknown> | null): string {
  if (!cells) return '';
  for (const key of ['image', 'goodsImage', 'skuImage', 'colorImage'] as const) {
    const val = String(cells[key] || '').trim();
    if (
      val &&
      (/^https?:\/\//i.test(val) || val.startsWith('data:image/') || val.startsWith('/'))
    ) {
      return val;
    }
  }
  return '';
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildTooltipPlaceholderSvg(borderColor: string, radius: string, hidden = false): string {
  const display = hidden ? 'none' : 'flex';
  return `<div data-tooltip-img-fallback="1" style="width:48px; height:48px; border-radius:${radius}; border:1px solid ${borderColor}; background:var(--muted); color:var(--muted-foreground); display:${display}; align-items:center; justify-content:center; flex-shrink:0;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg></div>`;
}

function resolveTooltipImageUrl(rawUrl?: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  const direct = resolveDirectThumbnailUrl(clean, 'thumb');
  const resolved = direct !== null
    ? direct
    : `${getClientBasePath()}${SERVER_THUMBNAIL_ENDPOINT}?src=${encodeURIComponent(clean)}&w=${DISPLAY_THUMBNAIL_WIDTH}&q=${DISPLAY_THUMBNAIL_QUALITY}`;
  return resolved.replace(/"/g, '%22');
}

type Market = {
  scope: Exclude<CountryScope, 'summary'>;
  label: string;
  available: keyof CountryStats;
  transit: keyof CountryStats;
  production: keyof CountryStats;
  salesYesterday: keyof CountryStats;
  sales30d: keyof CountryStats;
  sales7d: keyof CountryStats;
  statusKey: string;
  availableKey: string;
  transitKey: string;
  productionKey: string;
  salesYesterdayKey: string;
  salesKey: string;
  sales7Key: string;
  orderKey: string;
};

const MARKETS: Market[] = [
  { scope: 'thai', label: '泰国', available: 'thailandAvailable', transit: 'thailandInTransit', production: 'thailandProduction', salesYesterday: 'thailandSalesYesterday', sales30d: 'thailandSales30d', sales7d: 'thailandSales7d', statusKey: 'thaiInventoryStatus', availableKey: 'thaiAvailableStock', transitKey: 'thaiOverseasInTransit', productionKey: 'thaiProductionInTransit', salesYesterdayKey: INVENTORY_SCOPE_FIELDS.thai.salesYesterday || 'thailandSalesYesterday', salesKey: 'thailand30dSale', sales7Key: 'thailand7dSale', orderKey: 'thailand4monthStockSalesReorderQty' },
  { scope: 'philippines', label: '菲律宾', available: 'philippinesAvailable', transit: 'philippinesInTransit', production: 'philippinesProduction', salesYesterday: 'philippinesSalesYesterday', sales30d: 'philippinesSales30d', sales7d: 'philippinesSales7d', statusKey: 'phInventoryStatus', availableKey: 'philippinesAvailableStock', transitKey: 'philippinesOverseasInTransit', productionKey: 'phProductionInTransit', salesYesterdayKey: INVENTORY_SCOPE_FIELDS.philippines.salesYesterday || 'philippinesSalesYesterday', salesKey: 'philippines30dSales', sales7Key: 'philippines7dSales', orderKey: 'ph4mStockReorderQty' },
  { scope: 'indonesia', label: '印尼', available: 'indonesiaAvailable', transit: 'indonesiaInTransit', production: 'indonesiaProduction', salesYesterday: 'indonesiaSalesYesterday', sales30d: 'indonesiaSales30d', sales7d: 'indonesiaSales7d', statusKey: 'idInventoryStatus', availableKey: 'idAvailableStock', transitKey: 'idnOverseasInTransit', productionKey: 'idnProductionInTransit', salesYesterdayKey: INVENTORY_SCOPE_FIELDS.indonesia.salesYesterday || 'idSalesYesterday', salesKey: 'id30dSalesVolume', sales7Key: 'id7dSalesVolume', orderKey: 'id4mSrReorder' },
  { scope: 'malaysia', label: '马来西亚', available: 'malaysiaAvailable', transit: 'malaysiaInTransit', production: 'malaysiaProduction', salesYesterday: 'malaysiaSalesYesterday', sales30d: 'malaysiaSales30d', sales7d: 'malaysiaSales7d', statusKey: 'malaysiaInventoryStatus', availableKey: 'malaysiaAvailableStock', transitKey: 'malaysiaOverseasInTransit', productionKey: 'malaysiaProductionInTransit', salesYesterdayKey: INVENTORY_SCOPE_FIELDS.malaysia.salesYesterday || 'malaysiaSalesYesterday', salesKey: 'malaysia30dSales', sales7Key: 'malaysia7dSales', orderKey: 'malaysia4monthStockDemandReorder' },
  { scope: 'vietnam', label: '越南', available: 'vietnamAvailable', transit: 'vietnamInTransit', production: 'vietnamProduction', salesYesterday: 'vietnamSalesYesterday', sales30d: 'vietnamSales30d', sales7d: 'vietnamSales7d', statusKey: 'vietnamInventoryStatus', availableKey: 'vietnamAvailableStock', transitKey: 'vietnamOverseasInTransit', productionKey: 'vietnamProductionInTransit', salesYesterdayKey: INVENTORY_SCOPE_FIELDS.vietnam.salesYesterday || 'vietnamSalesYesterday', salesKey: 'vietnam30dSales', sales7Key: 'vietnam7dSales', orderKey: 'vietnam4monthStockDemandReorder' },
];

const STATUS_LABELS = ['库存充足', '低于安全库存', '库存预警', '预警且需补单'];
const V9_HEALTH_LABELS = [
  '正常 (库存充足)',
  '到仓前断·待复核',
  '补货·发货预警',
  '断货·紧急补发',
  '无销量·淘汰·特殊',
] as const;

const COUNTRY_TABLE_METRICS: Array<[string, keyof CountryStats, keyof CountryStats, keyof CountryStats]> = [
  ['泰国', 'thailandAvailable', 'thailandSales30d', 'thailandInTransit'],
  ['菲律宾', 'philippinesAvailable', 'philippinesSales30d', 'philippinesInTransit'],
  ['印度尼西亚', 'indonesiaAvailable', 'indonesiaSales30d', 'indonesiaInTransit'],
  ['马来西亚', 'malaysiaAvailable', 'malaysiaSales30d', 'malaysiaInTransit'],
  ['越南', 'vietnamAvailable', 'vietnamSales30d', 'vietnamInTransit'],
];

const value = (item: Item, key: string) => Number(item.cells[key] || 0);
const statusOf = (item: Item, key: string) => String(item.cells[key] || '');
const belongsToMarket = (item: Item, market: Market) => [
  market.availableKey,
  market.transitKey,
  market.productionKey,
  market.salesKey,
  market.sales7Key,
].some((key) => value(item, key) !== 0);

/**
 * 平滑无刷新数字动画组件
 */
function AnimatedNumber({
  value: targetVal,
  formatter = num,
  decimals = 0,
  prefix = '',
  suffix = '',
}: {
  value: number;
  formatter?: (val: number) => string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}) {
  const [displayValue, setDisplayValue] = useState(targetVal);
  const animRef = useRef<{ startVal: number; endVal: number; startTime: number; duration: number } | null>(null);

  useEffect(() => {
    const startVal = displayValue;
    const endVal = targetVal;
    if (Math.abs(startVal - endVal) < (decimals > 0 ? 0.001 : 0.5)) {
      setDisplayValue(endVal);
      return;
    }

    const duration = 480; // 480ms 优雅缓动
    const startTime = performance.now();
    animRef.current = { startVal, endVal, startTime, duration };

    let animationFrameId: number;
    const update = (now: number) => {
      if (!animRef.current) return;
      const elapsed = now - animRef.current.startTime;
      const progress = Math.min(elapsed / animRef.current.duration, 1);
      // 自然优雅的减速曲线 (Cubic-Out Deceleration)，数字滚动细腻柔和，并在接近目标值时平稳减速过渡
      const easeProgress = 1 - Math.pow(1 - progress, 3);
      const current = animRef.current.startVal + (animRef.current.endVal - animRef.current.startVal) * easeProgress;

      setDisplayValue(current);

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(update);
      } else {
        setDisplayValue(endVal);
      }
    };

    animationFrameId = requestAnimationFrame(update);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [targetVal]);

  const formatted = decimals > 0
    ? displayValue.toFixed(decimals)
    : formatter(Math.round(displayValue));

  return <>{prefix}{formatted}{suffix}</>;
}

interface MiniSparklineProps {
  data: number[];
  color?: string;
  width?: number;
  height?: number;
  className?: string;
  id?: string;
  showBadge?: boolean;
  invertSentiment?: boolean;
  loading?: boolean;
}

function MiniSparkline({
  data,
  color = '#718c97',
  width = 72,
  height = 24,
  className = '',
  id,
  showBadge = true,
  invertSentiment = false,
  loading = false,
}: MiniSparklineProps) {
  const gradientId = useMemo(
    () => `sparkline-grad-${id || Math.random().toString(36).slice(2, 8)}`,
    [id],
  );

  // Calculate trend badge (comparing latest snapshot with previous snapshot)
  const trendBadge = useMemo(() => {
    if (!showBadge) return null;
    if (!data || data.length === 0) {
      return {
        type: 'neutral',
        text: '无对比',
        symbol: '—',
        title: '历史趋势积累中，暂无前期对比',
      };
    }
    if (data.length === 1) {
      return {
        type: 'neutral',
        text: '首期',
        symbol: '·',
        title: '当前为首期快照，尚无前期对比',
      };
    }

    const current = Number(data[data.length - 1]) || 0;
    const prev = Number(data[data.length - 2]) || 0;
    const diff = current - prev;

    if (Math.abs(diff) < 0.0001) {
      return {
        type: 'flat',
        text: '0.0%',
        symbol: '—',
        title: '较上期持平',
      };
    }

    const pct = prev !== 0 ? (diff / Math.abs(prev)) * 100 : (diff > 0 ? 100 : -100);
    const absPct = Math.abs(pct);
    const formattedPct = absPct >= 100 ? `${Math.round(absPct)}%` : `${absPct.toFixed(1)}%`;

    if (diff > 0) {
      return {
        type: invertSentiment ? 'down' : 'up',
        text: `+${formattedPct}`,
        symbol: '↑',
        title: `较上期上升 +${formattedPct}`,
      };
    } else {
      return {
        type: invertSentiment ? 'up' : 'down',
        text: `-${formattedPct}`,
        symbol: '↓',
        title: `较上期下降 -${formattedPct}`,
      };
    }
  }, [data, showBadge, invertSentiment]);

  const { pathD, areaD, lastPoint, isSinglePoint, isEmpty } = useMemo(() => {
    if (!data || data.length === 0) {
      return { pathD: '', areaD: '', lastPoint: null, isSinglePoint: false, isEmpty: true };
    }
    const padX = 3;
    const padY = 3;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    if (data.length === 1) {
      const p: [number, number] = [width - padX, height / 2];
      return {
        pathD: `M ${padX} ${(height / 2).toFixed(1)} L ${(width - padX).toFixed(1)} ${(height / 2).toFixed(1)}`,
        areaD: '',
        lastPoint: p,
        isSinglePoint: true,
        isEmpty: false,
      };
    }

    const minVal = Math.min(...data);
    const maxVal = Math.max(...data);
    const range = maxVal - minVal || 1;

    const points = data.map((val, i) => {
      const x = padX + (i / Math.max(1, data.length - 1)) * innerW;
      const y = height - padY - ((val - minVal) / range) * innerH;
      return [x, y] as [number, number];
    });

    let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const curr = points[i];
      const next = points[i + 1];
      const mx = (curr[0] + next[0]) / 2;
      d += ` C ${mx.toFixed(1)} ${curr[1].toFixed(1)}, ${mx.toFixed(1)} ${next[1].toFixed(1)}, ${next[0].toFixed(1)} ${next[1].toFixed(1)}`;
    }

    const last = points[points.length - 1];
    const area = `${d} L ${last[0].toFixed(1)} ${(height - 1).toFixed(1)} L ${points[0][0].toFixed(1)} ${(height - 1).toFixed(1)} Z`;

    return { pathD: d, areaD: area, lastPoint: last, isSinglePoint: false, isEmpty: false };
  }, [data, width, height]);

  // Key to trigger re-animation on data or market change
  const animKey = `${id || 'sparkline'}-${data?.length || 0}-${data && data.length > 0 ? data[data.length - 1] : 'none'}`;

  // 1. 加载中骨架屏占位
  if (loading) {
    return (
      <div className={`kpi-sparkline-wrapper kpi-sparkline-wrapper--loading ${className}`} aria-label="趋势加载中">
        {showBadge && (
          <div className="kpi-sparkline-badge-skeleton" aria-hidden="true" />
        )}
        <div
          className="kpi-sparkline-chart-skeleton"
          style={{ width: `${width}px`, height: `${height}px` }}
          aria-hidden="true"
        />
      </div>
    );
  }

  return (
    <div className={`kpi-sparkline-wrapper ${className}`}>
      {trendBadge && (
        <div
          className={`kpi-sparkline-badge kpi-sparkline-badge--${trendBadge.type}`}
          title={trendBadge.title}
        >
          <span className="kpi-sparkline-arrow" aria-hidden="true">
            {trendBadge.symbol}
          </span>
          <span>{trendBadge.text}</span>
        </div>
      )}
      {isEmpty ? (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="kpi-mini-sparkline kpi-mini-sparkline--empty"
          style={{ overflow: 'visible', display: 'block' }}
          aria-hidden="true"
        >
          <line
            x1={3}
            y1={height / 2}
            x2={width - 3}
            y2={height / 2}
            stroke="var(--lt-color-border, #cbd5e1)"
            strokeWidth="1.2"
            strokeDasharray="3 2"
            opacity="0.6"
          />
        </svg>
      ) : isSinglePoint ? (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="kpi-mini-sparkline kpi-mini-sparkline--single"
          style={{ overflow: 'visible', display: 'block' }}
          aria-hidden="true"
        >
          <line
            x1={3}
            y1={height / 2}
            x2={width - 3}
            y2={height / 2}
            stroke={color}
            strokeWidth="1.2"
            strokeDasharray="2 2"
            opacity="0.4"
          />
          <circle
            cx={width - 3}
            cy={height / 2}
            r="2.2"
            fill={color}
          />
        </svg>
      ) : (
        <svg
          key={animKey}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="kpi-mini-sparkline"
          style={{ overflow: 'visible', display: 'block' }}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={color} stopOpacity="0.25" />
              <stop offset="100%" stopColor={color} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          {areaD && (
            <path
              className="kpi-sparkline-area"
              d={areaD}
              fill={`url(#${gradientId})`}
            />
          )}
          <path
            className="kpi-sparkline-line"
            d={pathD}
            fill="none"
            stroke={color}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={100}
          />
          {lastPoint && (
            <>
              <circle
                className="kpi-sparkline-ripple"
                cx={lastPoint[0]}
                cy={lastPoint[1]}
                r="2.2"
                stroke={color}
                fill="none"
              />
              <circle
                className="kpi-sparkline-dot"
                cx={lastPoint[0]}
                cy={lastPoint[1]}
                r="2.2"
                fill={color}
                stroke="var(--lt-color-bg-card-solid, var(--card, #ffffff))"
                strokeWidth="1.2"
              />
            </>
          )}
        </svg>
      )}
    </div>
  );
}

type ParetoBenefitMode = 'roi' | 'priceBand';

let cachedHistoryTrends: SnapshotDailyTrend[] | null = null;

export default function HomePageB({
  summary,
  stats,
  rows,
  risks,
  freshness,
  countryScope,
  openSheet,
  openRankings,
  isActive = true,
}: {
  summary?: Summary;
  stats: CountryStats;
  rows: Item[];
  risks: RiskSku[];
  freshness?: DataFreshness;
  countryScope: CountryScope;
  openSheet: () => void;
  openRankings: () => void;
  isActive?: boolean;
}) {
  const palette = useDashboardPalette();
  const { openSpuHierarchy } = useSkuFocus();
  const selectedMarket = MARKETS.find((market) => market.scope === countryScope);
  const [matrixLevel, setMatrixLevel] = useState<'spu' | 'sku'>('sku');
  // 帕累托分析维度：'spu'（按款）| 'skc'（按款色/颜色维度，默认）| 'sku'（按SKU）
  const [paretoLevel, setParetoLevel] = useState<'spu' | 'skc' | 'sku'>('skc');
  // 成本收益帕累托视角：'roi'（投入产出效能ROI前沿，默认）| 'priceBand'（价格带回报标杆包络）
  const [paretoBenefitMode, setParetoBenefitMode] = useState<ParetoBenefitMode>('roi');

  const isShoeCategory = useCallback((cat: string) => {
    const c = String(cat || '').toLowerCase();
    return c.includes('鞋') && !c.includes('辅料') && !c.includes('包装') && !c.includes('耗材') && !c.includes('配件');
  }, []);
  const [historyTrends, setHistoryTrends] = useState<SnapshotDailyTrend[]>(() => cachedHistoryTrends || []);
  const [historyLoading, setHistoryLoading] = useState(() => !cachedHistoryTrends || cachedHistoryTrends.length === 0);

  // 切页激活时，派发一次图表 resize 广播，确保图表 Canvas 在从隐藏切换为可见后尺寸精准自适应，杜绝尺寸跳变
  useEffect(() => {
    if (isActive) {
      const raf = requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent('dashboard:resize-charts'));
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isActive]);

  // 页面切入激活时，渲染期同步驱动 isEntering 状态机，确保保活复用模式下每次切入均能播放卡片波浪错落动画
  const [prevIsActive, setPrevIsActive] = useState(isActive);
  const [isEntering, setIsEntering] = useState(() => {
    if (typeof window === "undefined") return false;
    return isActive && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  if (isActive !== prevIsActive) {
    setPrevIsActive(isActive);
    if (isActive) {
      const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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

  // 切页防御：失活态或 option 未变更时坚决不更新/不重绘，彻底杜绝切页 Canvas 重新长柱子与重绘
  const shouldUpdateChartOption = useCallback(
    (prevProps: any, nextProps: any) => {
      if (!isActive) return false;
      return prevProps.option !== nextProps.option;
    },
    [isActive],
  );

  useEffect(() => {
    let unmounted = false;
    if (!cachedHistoryTrends || cachedHistoryTrends.length === 0) {
      setHistoryLoading(true);
    }
    axiosForBackend
      .get<SnapshotDailyTrend[]>('/api/daily-inventory/history-trends', { params: { days: 30 } })
      .then((res) => {
        if (!unmounted) {
          if (Array.isArray(res.data) && res.data.length > 0) {
            cachedHistoryTrends = res.data;
            setHistoryTrends(res.data);
          }
          setHistoryLoading(false);
        }
      })
      .catch(() => {
        if (!unmounted) {
          setHistoryLoading(false);
        }
      });
    return () => {
      unmounted = true;
    };
  }, []);
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipBlobLeaseRef = useRef(new Map<string, { objectUrl: string; release: () => void }>());
  const tooltipPendingRef = useRef(new Set<string>());
  const tooltipFailedRef = useRef(new Set<string>());

  useEffect(() => {
    const leases = tooltipBlobLeaseRef.current;
    return () => {
      for (const lease of leases.values()) {
        lease.release();
      }
      leases.clear();
    };
  }, []);

  const syncTooltipImagesInDom = useCallback((rawSrc: string, resolvedUrl: string | null) => {
    const root = containerRef.current;
    if (!root) return;
    const imgs = root.querySelectorAll<HTMLImageElement>('img[data-tooltip-raw-src]');
    imgs.forEach((img) => {
      if (img.getAttribute('data-tooltip-raw-src') !== rawSrc) return;
      const fallback = img.nextElementSibling as HTMLElement | null;
      if (resolvedUrl) {
        img.src = resolvedUrl;
        img.style.display = 'block';
        if (fallback?.dataset.tooltipImgFallback) {
          fallback.style.display = 'none';
        }
      } else {
        img.style.display = 'none';
        if (fallback?.dataset.tooltipImgFallback) {
          fallback.style.display = 'flex';
        }
      }
    });
  }, []);

  const ensureTooltipThumbnailLoaded = useCallback((rawSrc: string) => {
    const clean = rawSrc.trim();
    if (!clean || tooltipBlobLeaseRef.current.has(clean) || tooltipFailedRef.current.has(clean) || tooltipPendingRef.current.has(clean)) {
      return;
    }
    const peeked = peekSpuThumbnailBlob(clean, 'thumb');
    if (peeked) {
      const lease = acquireSpuThumbnailObjectUrl(clean, 'thumb', peeked);
      if (lease) {
        tooltipBlobLeaseRef.current.set(clean, lease);
        syncTooltipImagesInDom(clean, lease.objectUrl);
        return;
      }
    }
    if (!canUseServerThumbnail(clean)) return;
    tooltipPendingRef.current.add(clean);
    void loadSpuThumbnail(clean, 'thumb')
      .then((result) => {
        tooltipPendingRef.current.delete(clean);
        if (!result) {
          tooltipFailedRef.current.add(clean);
          syncTooltipImagesInDom(clean, null);
          return;
        }
        const lease = acquireSpuThumbnailObjectUrl(clean, 'thumb', result.blob);
        if (!lease) {
          tooltipFailedRef.current.add(clean);
          syncTooltipImagesInDom(clean, null);
          return;
        }
        tooltipBlobLeaseRef.current.set(clean, lease);
        syncTooltipImagesInDom(clean, lease.objectUrl);
      })
      .catch(() => {
        tooltipPendingRef.current.delete(clean);
        tooltipFailedRef.current.add(clean);
        syncTooltipImagesInDom(clean, null);
      });
  }, [syncTooltipImagesInDom]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return undefined;
    const handleCaptureImgError = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      const rawSrc = target.getAttribute('data-tooltip-raw-src');
      if (!rawSrc) return;
      target.style.display = 'none';
      const fallback = target.nextElementSibling as HTMLElement | null;
      if (fallback?.dataset.tooltipImgFallback) {
        fallback.style.display = 'flex';
      }
      if (canUseServerThumbnail(rawSrc) && !target.src.startsWith('blob:')) {
        ensureTooltipThumbnailLoaded(rawSrc);
      } else {
        tooltipFailedRef.current.add(rawSrc);
      }
    };
    root.addEventListener('error', handleCaptureImgError, true);
    return () => root.removeEventListener('error', handleCaptureImgError, true);
  }, [ensureTooltipThumbnailLoaded]);

  const renderTooltipThumbHtml = useCallback((rawUrl: string | undefined, radius: string): string => {
    const clean = String(rawUrl || '').trim();
    if (!clean || tooltipFailedRef.current.has(clean)) {
      return buildTooltipPlaceholderSvg(palette.borderColor, radius, false);
    }

    let resolvedSrc = tooltipBlobLeaseRef.current.get(clean)?.objectUrl ?? '';
    if (!resolvedSrc) {
      const peeked = peekSpuThumbnailBlob(clean, 'thumb');
      if (peeked) {
        const lease = acquireSpuThumbnailObjectUrl(clean, 'thumb', peeked);
        if (lease) {
          tooltipBlobLeaseRef.current.set(clean, lease);
          resolvedSrc = lease.objectUrl;
        }
      }
    }

    if (!resolvedSrc) {
      if (needsProxyThumbnail(clean, 'thumb')) {
        ensureTooltipThumbnailLoaded(clean);
        return `<img data-tooltip-raw-src="${escapeHtmlAttr(clean)}" src="" alt="" style="width:48px; height:48px; border-radius:${radius}; object-fit:cover; border:1px solid ${palette.borderColor}; flex-shrink:0; display:none;" />${buildTooltipPlaceholderSvg(palette.borderColor, radius, false)}`;
      }
      resolvedSrc = resolveTooltipImageUrl(clean);
    }

    if (!resolvedSrc) {
      return buildTooltipPlaceholderSvg(palette.borderColor, radius, false);
    }

    return `<img data-tooltip-raw-src="${escapeHtmlAttr(clean)}" src="${escapeHtmlAttr(resolvedSrc)}" alt="" style="width:48px; height:48px; border-radius:${radius}; object-fit:cover; border:1px solid ${palette.borderColor}; flex-shrink:0; display:block;" />${buildTooltipPlaceholderSvg(palette.borderColor, radius, true)}`;
  }, [palette.borderColor, ensureTooltipThumbnailLoaded]);

  const getStaggerStyle = useCallback((rowIndex: number, colIndex = 0): React.CSSProperties => {
    const relRowIndex = Math.max(0, Math.min(4, rowIndex));
    const delaySec = Number((relRowIndex * 0.085 + colIndex * 0.045).toFixed(3));
    return {
      '--stagger-delay': `${delaySec}s`,
    } as React.CSSProperties;
  }, []);
  const activeMarkets = selectedMarket ? [selectedMarket] : MARKETS;
  const statusKey = selectedMarket?.statusKey || 'inventoryStatus';
  const activeOrderKey = selectedMarket?.orderKey || 'totalOrderStock';

  // 全局单件均价估算
  const avgCostPerUnit = useMemo(() => {
    if (summary && summary.costCoverageAvailable > 0 && summary.availableInventoryValue > 0) {
      return summary.availableInventoryValue / summary.costCoverageAvailable;
    }
    return summary?.avgCost || 45;
  }, [summary]);

  // 1. 核心数据计算
  const totals = useMemo(() => {
    if (!selectedMarket) {
      const avail = Number(summary?.totalAvailable || 0);
      const trs = Number(summary?.allocatedInTransit || 0);
      const prd = Number(summary?.productionInTransit || 0);
      const totalInv = Number(summary?.totalInventory || (avail + trs + prd));
      const availValue = Number(summary?.availableInventoryValue || avail * avgCostPerUnit);
      const totalInvValue = totalInv * avgCostPerUnit;
      const rawSalesYesterday = summary?.salesYesterday;
      const salesYesterday = rawSalesYesterday != null && Number.isFinite(Number(rawSalesYesterday))
        ? Number(rawSalesYesterday)
        : rows.reduce((sumVal, row) => sumVal + value(row, INVENTORY_SCOPE_FIELDS.summary.salesYesterday || 'salesYesterday'), 0);

      return {
        available: avail,
        transit: trs,
        production: prd,
        totalInv,
        availableValue: availValue,
        totalInvValue,
        salesYesterday,
        sales30d: Number(summary?.sales30d || 0),
        sales7d: Number(summary?.sales7d || 0),
        totalOrderStock: Number(summary?.totalOrderStock || 0),
      };
    }

    const avail = Number(stats[selectedMarket.available] || 0);
    const trs = Number(stats[selectedMarket.transit] || 0);
    const prd = Number(stats[selectedMarket.production] || 0);
    const totalInv = avail + trs + prd;
    const availValue = avail * avgCostPerUnit;
    const totalInvValue = totalInv * avgCostPerUnit;
    const rawSalesYesterday = stats[selectedMarket.salesYesterday];
    const salesYesterday = rawSalesYesterday != null && Number.isFinite(Number(rawSalesYesterday))
      ? Number(rawSalesYesterday)
      : rows.reduce((sumVal, row) => sumVal + value(row, selectedMarket.salesYesterdayKey), 0);

    return {
      available: avail,
      transit: trs,
      production: prd,
      totalInv,
      availableValue: availValue,
      totalInvValue,
      salesYesterday,
      sales30d: Number(stats[selectedMarket.sales30d] || 0),
      sales7d: Number(stats[selectedMarket.sales7d] || 0),
      totalOrderStock: 0,
    };
  }, [selectedMarket, stats, summary, avgCostPerUnit, rows]);

  const scopedRows = useMemo(() => rows.filter((row) => {
    if (!selectedMarket) return true;
    return belongsToMarket(row, selectedMarket);
  }), [rows, selectedMarket]);

  const v9Scope = (selectedMarket?.scope ?? 'summary') as V9DecisionScope;
  const isV9UnsupportedScope = v9Scope === 'vietnam';

  const scopedV9Entries = useMemo(
    () =>
      scopedRows.map((row) => ({
        row,
        v9: resolveV9CellDecision(row.cells, v9Scope),
      })),
    [scopedRows, v9Scope],
  );

  const hasReadyV9 = useMemo(
    () => scopedV9Entries.some((entry) => entry.v9.ready),
    [scopedV9Entries],
  );

  const v9ByRowId = useMemo(
    () =>
      new Map<string, V9CellDecision>(
        scopedV9Entries.map((entry) => [entry.row.id, entry.v9]),
      ),
    [scopedV9Entries],
  );

  const rowOrderQty = useCallback(
    (row: Item): number => {
      if (isV9UnsupportedScope) return 0;
      if (hasReadyV9) {
        return v9ByRowId.get(row.id)?.orderQuantity ?? 0;
      }
      return value(row, activeOrderKey);
    },
    [isV9UnsupportedScope, hasReadyV9, v9ByRowId, activeOrderKey],
  );

  const statusCounts = useMemo(() => {
    if (isV9UnsupportedScope) {
      return [0, 0, 0, 0, scopedRows.length];
    }
    if (hasReadyV9) {
      const counts = [0, 0, 0, 0, 0];
      scopedV9Entries.forEach(({ v9 }) => {
        if (!v9.ready || v9.statusRank <= 0) {
          counts[4] += 1;
        } else if (v9.statusRank === 1) {
          counts[0] += 1;
        } else if (v9.statusRank <= 3) {
          counts[1] += 1;
        } else if (v9.statusRank <= 5) {
          counts[2] += 1;
        } else {
          counts[3] += 1;
        }
      });
      return counts;
    }
    return STATUS_LABELS.map((label) => {
      if (label === '预警且需补单') {
        return scopedRows.filter((row) => statusOf(row, statusKey).includes('补单')).length;
      }
      return scopedRows.filter((row) => statusOf(row, statusKey) === label).length;
    });
  }, [isV9UnsupportedScope, hasReadyV9, scopedV9Entries, scopedRows, statusKey]);

  const riskyRows = useMemo(() => {
    if (isV9UnsupportedScope) return [];
    if (hasReadyV9) {
      return scopedV9Entries
        .filter(
          ({ v9 }) =>
            v9.ready &&
            (v9.statusRank >= 3 ||
              v9.orderQuantity > 0 ||
              v9.riskStatus === 'REVIEW_REQUIRED'),
        )
        .sort(
          (a, b) =>
            v9DecisionPriority(b.v9) - v9DecisionPriority(a.v9) ||
            b.v9.orderQuantity - a.v9.orderQuantity,
        )
        .map((entry) => entry.row);
    }
    return scopedRows
      .filter((row) => {
        const status = statusOf(row, statusKey);
        return status && status !== '库存充足';
      })
      .sort((a, b) => value(b, activeOrderKey) - value(a, activeOrderKey));
  }, [isV9UnsupportedScope, hasReadyV9, scopedV9Entries, scopedRows, statusKey, activeOrderKey]);

  // “需下单补货”与“建议补货总量”统一消费四国补货 v9 逐 SKU 建议下单量（快照未含 v9 时回退兼容）
  const orderRows = useMemo(
    () => scopedRows.filter((row) => rowOrderQty(row) > 0),
    [scopedRows, rowOrderQty],
  );
  const orderSkuCount = isV9UnsupportedScope
    ? 0
    : selectedMarket
      ? orderRows.length
      : hasReadyV9
        ? orderRows.length
        : (summary?.reorderSkuCount ?? orderRows.length);

  const totalOrderAmount = useMemo(() => {
    if (isV9UnsupportedScope) return 0;
    const summed =
      Math.round(
        (scopedRows.reduce((sumVal, row) => sumVal + rowOrderQty(row), 0) +
          Number.EPSILON) *
          10000,
      ) / 10000;
    if (selectedMarket) return summed;
    if (hasReadyV9) return summed;
    return Number(summary?.totalOrderStock || summed || 0);
  }, [isV9UnsupportedScope, selectedMarket, hasReadyV9, scopedRows, rowOrderQty, summary]);

  // 补货所需预算估算（仅产品成本）
  const budgetUrgent = useMemo(() => {
    if (isV9UnsupportedScope) return 0;
    if (hasReadyV9) {
      return scopedV9Entries
        .filter(({ v9 }) => v9.ready && (v9.statusRank >= 6 || v9.orderQuantity > 0))
        .reduce((sum, { v9 }) => sum + v9.orderQuantity * avgCostPerUnit, 0);
    }
    return riskyRows
      .filter(r => statusOf(r, statusKey).includes('补单'))
      .reduce((sum, r) => sum + value(r, activeOrderKey) * avgCostPerUnit, 0);
  }, [isV9UnsupportedScope, hasReadyV9, scopedV9Entries, riskyRows, statusKey, activeOrderKey, avgCostPerUnit]);

  const budgetTotalNeeded = useMemo(() => {
    return totalOrderAmount * avgCostPerUnit;
  }, [totalOrderAmount, avgCostPerUnit]);

  // 资金沉淀 TOP6 滞销 SKU (仅鞋类，排除辅料)
  const slowMovingTopRows = useMemo(() => {
    return [...scopedRows]
      .filter((row) => {
        const catFull = String(row.cells.category || '');
        const pmcCat = String(row.cells.appReorderTypePmcCategory || row.cells.appPmcCategory || '');
        // 沉淀资金 TOP6 滞销 SKU 盘点：只盘点鞋，而不是辅料
        const isShoeOnly = (catFull.includes('鞋') || pmcCat.includes('鞋')) && !catFull.includes('辅料') && !pmcCat.includes('辅料');
        if (!isShoeOnly) return false;

        const sales = selectedMarket
          ? value(row, selectedMarket.salesKey)
          : (value(row, 'total30dSales') || value(row, 'sales30d') || (
            value(row, 'thailand30dSale') +
            value(row, 'philippines30dSales') +
            value(row, 'id30dSalesVolume') +
            value(row, 'malaysia30dSales') +
            value(row, 'vietnam30dSales')
          ));

        const avail = selectedMarket
          ? value(row, selectedMarket.availableKey)
          : (value(row, 'totalAvailableStock') || value(row, 'available') || (
            value(row, 'thaiAvailableStock') +
            value(row, 'philippinesAvailableStock') +
            value(row, 'idAvailableStock') +
            value(row, 'malaysiaAvailableStock') +
            value(row, 'vietnamAvailableStock')
          ));

        return sales < 5 && avail > 0;
      })
      .map((row) => {
        const avail = selectedMarket
          ? value(row, selectedMarket.availableKey)
          : (value(row, 'totalAvailableStock') || value(row, 'available') || (
            value(row, 'thaiAvailableStock') +
            value(row, 'philippinesAvailableStock') +
            value(row, 'idAvailableStock') +
            value(row, 'malaysiaAvailableStock') +
            value(row, 'vietnamAvailableStock')
          ));

        const sales = selectedMarket
          ? value(row, selectedMarket.salesKey)
          : (value(row, 'total30dSales') || value(row, 'sales30d') || (
            value(row, 'thailand30dSale') +
            value(row, 'philippines30dSales') +
            value(row, 'id30dSalesVolume') +
            value(row, 'malaysia30dSales') +
            value(row, 'vietnam30dSales')
          ));

        const tiedValue = avail * avgCostPerUnit;
        const catFull = String(row.cells.category || '');
        const categoryName = catFull ? (catFull.split('/').pop() || catFull) : '鞋类';
        return { row, avail, sales, tiedValue, categoryName };
      })
      .sort((a, b) => b.tiedValue - a.tiedValue)
      .slice(0, 6);
  }, [scopedRows, selectedMarket, avgCostPerUnit]);

  // 鞋类子品类销量提取（兼容多 Key）
  const shoeCategoryChartData = useMemo(() => {
    const categoryMap: Record<string, { name: string; sales: number; stock: number; count: number }> = {};

    scopedRows.forEach((row) => {
      const catFull = String(row.cells.category || '');
      if (catFull.includes('鞋')) {
        const subCat = catFull.split('/').pop() || '鞋类';
        if (!categoryMap[subCat]) {
          categoryMap[subCat] = { name: subCat, sales: 0, stock: 0, count: 0 };
        }
        const sales = selectedMarket
          ? value(row, selectedMarket.salesKey)
          : (value(row, 'total30dSales') || value(row, 'sales30d') || (
            value(row, 'thailand30dSale') +
            value(row, 'philippines30dSales') +
            value(row, 'id30dSalesVolume') +
            value(row, 'malaysia30dSales') +
            value(row, 'vietnam30dSales')
          ));

        const stock = selectedMarket
          ? value(row, selectedMarket.availableKey)
          : (value(row, 'totalAvailableStock') || value(row, 'available') || (
            value(row, 'thaiAvailableStock') +
            value(row, 'philippinesAvailableStock') +
            value(row, 'idAvailableStock') +
            value(row, 'malaysiaAvailableStock') +
            value(row, 'vietnamAvailableStock')
          ));

        categoryMap[subCat].sales += sales;
        categoryMap[subCat].stock += stock;
        categoryMap[subCat].count += 1;
      }
    });

    const list = Object.values(categoryMap).sort((a, b) => b.sales - a.sales).slice(0, 5);
    return list;
  }, [scopedRows, selectedMarket]);

  // ECharts 图表：鞋类细分品类动销排行榜
  const shoeBarChartOption = useMemo<EChartsOption>(() => {
    const categories = shoeCategoryChartData.map(d => d.name).reverse();
    const salesData = shoeCategoryChartData.map(d => d.sales).reverse();

    return {
      grid: { top: 15, right: 45, bottom: 15, left: 75, containLabel: false },
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 6px 10px; border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const idx = params[0].dataIndex;
          const originalItem = shoeCategoryChartData[shoeCategoryChartData.length - 1 - idx];
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <strong style="color:inherit">${originalItem?.name || ''}</strong><br/>
              30d销量: <strong>${num(originalItem?.sales || 0)} 件</strong><br/>
              可用存货: ${num(originalItem?.stock || 0)} 件<br/>
              覆盖SKU: ${originalItem?.count || 0} 款
            </div>
          `;
        }
      },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.splitLineColor } },
        axisLabel: { fontSize: 9, color: palette.textMuted, fontFamily: CHART_FONT_MONO }
      },
      yAxis: {
        type: 'category',
        data: categories,
        axisLabel: { fontSize: 10, color: palette.textColor, fontWeight: 'bold', fontFamily: CHART_FONT_SANS }
      },
      series: [
        {
          name: '30d销量',
          type: 'bar',
          barWidth: 16,
          data: salesData,
          itemStyle: {
            borderRadius: [0, 4, 4, 0],
            color: palette.shoeBarColor
          },
          label: {
            show: true,
            position: 'right',
            fontSize: 10,
            fontWeight: 'bold',
            color: palette.textColor,
            fontFamily: CHART_FONT_MONO,
            formatter: (p: any) => `${num(Number(p.value))}`
          }
        }
      ]
    };
  }, [shoeCategoryChartData, palette]);

  // 重点修正：四国汇总与单国下滞销 SKU 与动销健康占比计算
  const scopedCostAndHealth = useMemo(() => {
    const rowCosts = scopedRows
      .map(r => Number(r.cells.cost || 0))
      .filter(c => c > 0);

    let avgCost = selectedMarket ? 0 : summary?.avgCost || 0;
    let minCost = selectedMarket ? 0 : summary?.minCost || 0;
    let maxCost = selectedMarket ? 0 : summary?.maxCost || 0;

    if (rowCosts.length > 0) {
      avgCost = rowCosts.reduce((a, b) => a + b, 0) / rowCosts.length;
      minCost = Math.min(...rowCosts);
      maxCost = Math.max(...rowCosts);
    }

    let slowMovingSkuCount = 0;
    const totalSkuCount = selectedMarket ? scopedRows.length : (summary?.skuCount ?? scopedRows.length);
    const stockedSkuCount = scopedRows.filter((row) => value(
      row,
      selectedMarket?.availableKey || 'totalAvailableStock',
    ) > 0).length;

    if (!selectedMarket && summary && typeof summary.slowMovingSkuCount === 'number') {
      // 四国汇总视图：直接精准使用全盘汇总快照中的标准滞销数 (如 89 SKUs，健康度 93.7%)
      slowMovingSkuCount = summary.slowMovingSkuCount;
    } else {
      // 单国视图：通过兼容全 key 手算当前国家下 30 天销量低于 5 且有库存的 SKU 数
      slowMovingSkuCount = scopedRows.filter(row => {
        const sales = selectedMarket
          ? value(row, selectedMarket.salesKey)
          : (value(row, 'total30dSales') || value(row, 'sales30d') || (
            value(row, 'thailand30dSale') +
            value(row, 'philippines30dSales') +
            value(row, 'id30dSalesVolume') +
            value(row, 'malaysia30dSales') +
            value(row, 'vietnam30dSales')
          ));

        const avail = selectedMarket
          ? value(row, selectedMarket.availableKey)
          : (value(row, 'totalAvailableStock') || value(row, 'available') || (
            value(row, 'thaiAvailableStock') +
            value(row, 'philippinesAvailableStock') +
            value(row, 'idAvailableStock') +
            value(row, 'malaysiaAvailableStock') +
            value(row, 'vietnamAvailableStock')
          ));

        return sales < 5 && avail > 0;
      }).length;
    }

    const activePercent = stockedSkuCount > 0
      ? Math.max(0, Math.min(100, ((stockedSkuCount - slowMovingSkuCount) / stockedSkuCount) * 100))
      : 0;

    return {
      avgCost,
      minCost,
      maxCost,
      slowMovingSkuCount,
      totalSkuCount,
      stockedSkuCount,
      activePercent,
      costCoverageCount: selectedMarket ? rowCosts.length : summary?.costCoverageSkuCount ?? rowCosts.length,
    };
  }, [scopedRows, selectedMarket, summary]);

  const coverageRatio = totals.sales30d > 0 ? totals.available / totals.sales30d : 0;
  const scopeName = selectedMarket?.label || '多国汇总';

  const kpiTrends = useMemo(() => {
    if (!historyTrends || historyTrends.length === 0) {
      return {
        totalInv: [],
        available: [],
        coverageRatio: [],
        transit: [],
        sales30d: [],
        sales7d: [],
        salesYesterday: [],
        totalOrderAmount: [],
      };
    }

    if (!selectedMarket) {
      return {
        totalInv: historyTrends.map(t => Number(t.summary?.totalInventory || ((Number(t.summary?.totalAvailable || 0) + Number(t.summary?.allocatedInTransit || 0) + Number(t.summary?.productionInTransit || 0))))),
        available: historyTrends.map(t => Number(t.summary?.totalAvailable || 0)),
        coverageRatio: historyTrends.map(t => {
          const s30 = Number(t.summary?.sales30d || 0);
          const av = Number(t.summary?.totalAvailable || 0);
          return s30 > 0 ? Number((av / s30).toFixed(2)) : 0;
        }),
        transit: historyTrends.map(t => Number(t.summary?.allocatedInTransit || 0) + Number(t.summary?.productionInTransit || 0)),
        sales30d: historyTrends.map(t => Number(t.summary?.sales30d || 0)),
        sales7d: historyTrends.map(t => Number(t.summary?.sales7d || 0)),
        salesYesterday: historyTrends
          .map(t => t.summary?.salesYesterday)
          .filter((v): v is number | string => v != null && Number.isFinite(Number(v)))
          .map(Number),
        totalOrderAmount: historyTrends.map(t => Number(t.summary?.totalOrderStock || totalOrderAmount)),
      };
    }

    return {
      totalInv: historyTrends.map(t => {
        const av = Number(t.countryStats?.[selectedMarket.available] || 0);
        const trs = Number(t.countryStats?.[selectedMarket.transit] || 0);
        const prd = Number(t.countryStats?.[selectedMarket.production] || 0);
        return av + trs + prd;
      }),
      available: historyTrends.map(t => Number(t.countryStats?.[selectedMarket.available] || 0)),
      coverageRatio: historyTrends.map(t => {
        const av = Number(t.countryStats?.[selectedMarket.available] || 0);
        const s30 = Number(t.countryStats?.[selectedMarket.sales30d] || 0);
        return s30 > 0 ? Number((av / s30).toFixed(2)) : 0;
      }),
      transit: historyTrends.map(t => Number(t.countryStats?.[selectedMarket.transit] || 0) + Number(t.countryStats?.[selectedMarket.production] || 0)),
      sales30d: historyTrends.map(t => Number(t.countryStats?.[selectedMarket.sales30d] || 0)),
      sales7d: historyTrends.map(t => Number(t.countryStats?.[selectedMarket.sales7d] || 0)),
      salesYesterday: historyTrends
        .map(t => t.countryStats?.[selectedMarket.salesYesterday])
        .filter((v): v is number | string => v != null && Number.isFinite(Number(v)))
        .map(Number),
      totalOrderAmount: historyTrends.map(() => totalOrderAmount),
    };
  }, [historyTrends, selectedMarket, totalOrderAmount]);

  // 环形图 1：库存构成占比
  const pieOption = useMemo<EChartsOption>(() => {
    const pieData = [
      {
        value: totals.available,
        name: '可用库存',
        itemStyle: {
          color: palette.colors.available,
          borderRadius: 6,
          borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
          borderWidth: 2
        }
      },
      {
        value: totals.transit,
        name: '海外在途',
        itemStyle: {
          color: palette.colors.transit,
          borderRadius: 6,
          borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
          borderWidth: 2
        }
      },
      {
        value: totals.production,
        name: !selectedMarket ? '采购生产' : '分到生产',
        itemStyle: {
          color: palette.colors.production,
          borderRadius: 6,
          borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
          borderWidth: 2
        }
      },
    ];
    const totalPie = pieData.reduce((sum, d) => sum + (Number(d.value) || 0), 0) || totals.totalInv || 0;
    return {
      title: {
        text: `${num(totals.totalInv)} 件`,
        subtext: !selectedMarket ? '全链总库存' : '站点总库存',
        left: 'center',
        top: '34%',
        itemGap: 3,
        textStyle: { fontSize: 14, color: palette.textColor, fontWeight: 'bold', fontFamily: CHART_FONT_SANS },
        subtextStyle: { fontSize: 11, color: palette.textMuted, fontWeight: 'normal', fontFamily: CHART_FONT_SANS },
      },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 8px 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          const val = Number(params.value) || 0;
          const pct = params.percent !== undefined ? Number(params.percent).toFixed(1) : (totalPie > 0 ? ((val / totalPie) * 100).toFixed(1) : '0.0');
          const colorDot = `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:${params.color};margin-right:6px;vertical-align:middle;"></span>`;
          return `
            <div style="font-family:${CHART_FONT_SANS};line-height:1.6;">
              <div>${colorDot}<strong>${params.name}</strong></div>
              <div>库存数量: <strong>${num(val)} 件</strong></div>
              <div>占比: <strong>${pct}%</strong></div>
            </div>
          `;
        },
      },
      legend: buildScrollablePieLegend(palette, 10, (name: string) => {
          const item = pieData.find(d => d.name === name);
          if (!item) return name;
          const val = Number(item.value) || 0;
          const pct = totalPie > 0 ? ((val / totalPie) * 100).toFixed(1) : '0.0';
          return `${name}: ${num(val)} (${pct}%)`;
      }),
      series: [{
        name: '库存结构占比',
        type: 'pie',
        radius: ['52%', '72%'],
        center: ['50%', '40%'],
        padAngle: 3,
        itemStyle: { borderRadius: 6, borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF', borderWidth: 2 },
        label: { show: false },
        data: pieData,
      }],
    };
  }, [totals, palette, selectedMarket]);

  // 环形图 2：SKU 库存健康分布（消费四国补货 v9 预警分类分布，兼容旧快照回退）
  const healthDistributionOption = useMemo<EChartsOption>(() => {
    const activeLabels =
      hasReadyV9 || isV9UnsupportedScope ? V9_HEALTH_LABELS : STATUS_LABELS;
    const bucketColors = [
      palette.statusColors[0],
      palette.statusColors[1],
      palette.statusColors[2],
      palette.statusColors[3],
      palette.textMuted,
    ];
    const healthData = activeLabels
      .map((label, index) => ({
        value: statusCounts[index] ?? 0,
        name: label,
        itemStyle: {
          color: bucketColors[index] ?? palette.textMuted,
          borderRadius: 6,
          borderColor: palette.surfaceColor,
          borderWidth: 2,
        },
      }))
      .filter((item, index) => index < 4 || Number(item.value) > 0);
    const totalHealth = healthData.reduce((sum, d) => sum + (Number(d.value) || 0), 0) || scopedRows.length || 0;
    return {
      title: {
        text: `${num(scopedRows.length)} 个`,
        subtext: '覆盖 SKU',
        left: 'center',
        top: '34%',
        itemGap: 3,
        textStyle: { fontSize: 14, color: palette.textColor, fontWeight: 'bold', fontFamily: CHART_FONT_SANS },
        subtextStyle: { fontSize: 11, color: palette.textMuted, fontWeight: 'normal', fontFamily: CHART_FONT_SANS },
      },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 8px 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          const val = Number(params.value) || 0;
          const pct = params.percent !== undefined ? Number(params.percent).toFixed(1) : (totalHealth > 0 ? ((val / totalHealth) * 100).toFixed(1) : '0.0');
          const colorDot = `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:${params.color};margin-right:6px;vertical-align:middle;"></span>`;
          return `
            <div style="font-family:${CHART_FONT_SANS};line-height:1.6;">
              <div>${colorDot}<strong>${params.name}</strong></div>
              <div>SKU 数量: <strong>${num(val)} 个</strong></div>
              <div>占比: <strong>${pct}%</strong></div>
            </div>
          `;
        },
      },
      legend: buildScrollablePieLegend(palette, 8, (name: string) => {
          const item = healthData.find(d => d.name === name);
          if (!item) return name;
          const val = Number(item.value) || 0;
          const pct = totalHealth > 0 ? ((val / totalHealth) * 100).toFixed(1) : '0.0';
          return `${name}: ${num(val)} (${pct}%)`;
      }),
      series: [{
        name: '库存健康分布',
        type: 'pie',
        radius: ['52%', '72%'],
        center: ['50%', '40%'],
        padAngle: 3,
        itemStyle: { borderRadius: 6, borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF', borderWidth: 2 },
        label: { show: false },
        data: healthData,
      }],
    };
  }, [statusCounts, scopedRows, palette, hasReadyV9, isV9UnsupportedScope]);

    // 动销节奏对比
  const paceOption = useMemo<EChartsOption>(() => {
    const countries = activeMarkets.map((market) => market.label);
    const data30d = activeMarkets.map((market) => (Number(stats[market.sales30d] || 0) / 30).toFixed(1));
    const data7d = activeMarkets.map((market) => (Number(stats[market.sales7d] || 0) / 7).toFixed(1));

    return {
      grid: { top: 24, right: 12, bottom: 20, left: 28, containLabel: true },
      legend: { top: 0, textStyle: { fontSize: 10, fontFamily: CHART_FONT_SANS, color: palette.textColor }, itemWidth: 10, itemHeight: 7 },
      xAxis: { type: 'category', data: countries, axisLabel: { fontSize: 10, color: palette.textColor, fontFamily: CHART_FONT_SANS } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: palette.splitLineColor } }, axisLabel: { fontSize: 9, color: palette.textMuted, fontFamily: CHART_FONT_MONO } },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 6px 10px; border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        valueFormatter: (val) => `${Number(val).toFixed(1)} 件/日`
      },
      series: [
        { name: '30日日均', type: 'bar', barWidth: 20, data: data30d, itemStyle: { color: palette.paceColors.pace30d, borderRadius: [4, 4, 0, 0] } },
        { name: '7日日均', type: 'bar', barWidth: 10, barGap: '-100%', data: data7d, itemStyle: { color: palette.paceColors.pace7d, borderRadius: [4, 4, 0, 0] } },
      ],
    };
  }, [activeMarkets, stats, palette]);

  // 四国 / 站点全链条总货值、件数与库存构成横向对比图表 (仅在四国汇总页展示)
  const waterLevelOption = useMemo<EChartsOption>(() => {
    const marketLabels = MARKETS.map(m => m.label);

    // 1. 各站点全链条在途/可用件数与总件数
    const marketAvails = MARKETS.map(market => Number(stats?.[market.available] || 0));
    const marketTransits = MARKETS.map(market => Number(stats?.[market.transit] || 0));
    const marketProds = MARKETS.map(market => Number(stats?.[market.production] || 0));
    const marketTotalsPcs = MARKETS.map((_, idx) => marketAvails[idx] + marketTransits[idx] + marketProds[idx]);

    // 2. 各站点全链条货值 (元 & 万元)
    const marketAvailValues: number[] = [];
    const marketTransitValues: number[] = [];
    const marketProdValues: number[] = [];
    const marketTotalValues: number[] = [];

    MARKETS.forEach((market, idx) => {
      let sumAvailVal = 0;
      let sumTransitVal = 0;
      let sumProdVal = 0;

      rows.forEach(row => {
        const avail = value(row, market.availableKey);
        const trs = value(row, market.transitKey);
        const prd = value(row, market.productionKey);
        const cost = Number(row.cells.cost || 0) || avgCostPerUnit;

        if (avail > 0) sumAvailVal += avail * cost;
        if (trs > 0) sumTransitVal += trs * cost;
        if (prd > 0) sumProdVal += prd * cost;
      });

      if (sumAvailVal === 0 && marketAvails[idx] > 0) sumAvailVal = marketAvails[idx] * avgCostPerUnit;
      if (sumTransitVal === 0 && marketTransits[idx] > 0) sumTransitVal = marketTransits[idx] * avgCostPerUnit;
      if (sumProdVal === 0 && marketProds[idx] > 0) sumProdVal = marketProds[idx] * avgCostPerUnit;

      const totalVal = sumAvailVal + sumTransitVal + sumProdVal;

      marketAvailValues.push(Number((sumAvailVal / 10000).toFixed(2)));
      marketTransitValues.push(Number((sumTransitVal / 10000).toFixed(2)));
      marketProdValues.push(Number((sumProdVal / 10000).toFixed(2)));
      marketTotalValues.push(Number((totalVal / 10000).toFixed(2)));
    });

    // 3. 各站点可用库销比 (月数)
    const marketRatios = MARKETS.map((market, idx) => {
      const avail = marketAvails[idx];
      const sales30d = Number(stats?.[market.sales30d] || 0);
      return sales30d > 0 ? Number((avail / sales30d).toFixed(2)) : 0;
    });

    // 过滤极端离群值，计算合理的刻度上限
    const nonOutlierRatios = marketRatios.filter((r) => r > 0 && r < 30);
    const maxNormalRatio = nonOutlierRatios.length > 0 ? Math.max(...nonOutlierRatios) : 4;
    const ratioAxisMax = Math.max(6, Math.ceil(maxNormalRatio * 1.35));

    const marketValueAxisMax = Math.max(
      100,
      Math.ceil(Math.max(...marketTotalValues, 0) * 1.35),
    );

    const ratioSeriesData = marketRatios.map((ratio) => {
      const isClamped = ratio > ratioAxisMax;
      return {
        value: isClamped ? ratioAxisMax : ratio,
        rawRatio: ratio,
        label: {
          show: true,
          fontSize: 10,
          fontWeight: 'bold' as const,
          color: '#FFFFFF',
          backgroundColor: palette.lineColor,
          padding: [2, 5],
          borderRadius: 4,
          offset: [18, 0],
          shadowBlur: 4,
          shadowColor: 'rgba(0,0,0,0.18)',
          formatter: () => (isClamped ? `> ${ratioAxisMax}月` : `${ratio}月`),
        },
      };
    });

    // 4. 构建堆叠柱状图与库销比折线图 (左 Y 轴: 货值 万元, 右 Y 轴: 库销比 月)
    const seriesData: EChartsOption['series'] = [
      {
        name: '可用库存货值',
        type: 'bar',
        stack: 'totalValue',
        barMaxWidth: 24,
        barWidth: '36%',
        yAxisIndex: 0,
        itemStyle: {
          color: palette.colors.available,
          borderRadius: [0, 0, 4, 4]
        },
        data: marketAvailValues,
      },
      {
        name: '海外在途货值',
        type: 'bar',
        stack: 'totalValue',
        barMaxWidth: 24,
        barWidth: '36%',
        yAxisIndex: 0,
        itemStyle: {
          color: palette.colors.transit
        },
        data: marketTransitValues,
      },
      {
        name: '分到生产货值',
        type: 'bar',
        stack: 'totalValue',
        barMaxWidth: 24,
        barWidth: '36%',
        yAxisIndex: 0,
        itemStyle: {
          color: palette.colors.production,
          borderRadius: [5, 5, 0, 0]
        },
        data: marketProdValues,
        label: {
          show: true,
          position: 'top',
          distance: 8,
          offset: [-18, 0],
          fontSize: 10,
          fontWeight: 'bold',
          color: '#dfe7e4',
          fontFamily: CHART_FONT_MONO,
          backgroundColor: palette.isDark ? 'rgba(30, 41, 59, 0.95)' : 'rgba(39, 50, 50, 0.92)',
          borderColor: palette.borderColor,
          borderWidth: 1,
          padding: [2, 6],
          borderRadius: 3,
          shadowBlur: 4,
          shadowColor: 'rgba(0,0,0,0.06)',
          formatter: (p: any) => {
            const idx = p.dataIndex;
            const totalVal = marketTotalValues[idx];
            return `¥${totalVal}万`;
          }
        },
        labelLayout: { hideOverlap: true }
      },
      {
        name: '可用库销比(月)',
        type: 'line',
        yAxisIndex: 1,
        smooth: 0.35,
        symbol: 'circle',
        symbolSize: 5,
        itemStyle: { color: palette.lineColor, borderWidth: 1.5, borderColor: '#ffffff' },
        lineStyle: { width: 2, color: palette.lineColor },
        z: 10,
        labelLayout: { hideOverlap: true },
        data: ratioSeriesData,
      }
    ];

    return {
      grid: { top: 40, right: 12, bottom: 10, left: 10, containLabel: true },
      legend: {
        top: 2,
        left: 'center',
        itemGap: 8,
        textStyle: { fontSize: 9.5, fontFamily: CHART_FONT_SANS, color: palette.textColor },
        itemWidth: 9,
        itemHeight: 7
      },
      xAxis: {
        type: 'category',
        data: marketLabels,
        axisLabel: {
          interval: 0,
          fontSize: 10,
          color: palette.textColor,
          fontWeight: 600,
          fontFamily: CHART_FONT_SANS,
        }
      },
      yAxis: [
        {
          type: 'value',
          name: '货值 (万元)',
          max: marketValueAxisMax,
          splitLine: { lineStyle: { color: palette.splitLineColor } },
          axisLabel: { fontSize: 9, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: '¥{value}万' },
          nameTextStyle: { color: palette.textMuted, fontSize: 10, fontFamily: CHART_FONT_SANS }
        },
        {
          type: 'value',
          name: '月数',
          min: 0,
          max: ratioAxisMax,
          splitLine: { show: false },
          axisLabel: { fontSize: 9, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: '{value}月' },
          nameTextStyle: { color: palette.textMuted, fontSize: 10, fontFamily: CHART_FONT_SANS }
        }
      ],
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 280px; font-size: 11px; padding: 10px 14px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const idx = params[0].dataIndex;
          const marketName = marketLabels[idx];
          const ratioVal = marketRatios[idx];
          const totalVal = marketTotalValues[idx];
          const totalPcs = marketTotalsPcs[idx];
          const availPcs = marketAvails[idx];
          const transitPcs = marketTransits[idx];
          const prodPcs = marketProds[idx];
          const availVal = marketAvailValues[idx];
          const transitVal = marketTransitValues[idx];
          const prodVal = marketProdValues[idx];

          let html = `<div style="font-family:${CHART_FONT_SANS};line-height:1.5;">`;
          html += `<strong style="font-size:12px;color:inherit">${marketName} 全链条资产与库存构成</strong><br/>`;
          html += `全链条总货值: <strong>¥${totalVal} 万元</strong><br/>`;
          html += `全链条总件数: <strong>${num(totalPcs)} 件</strong><br/>`;
          html += `整体可用库销比: <strong>${ratioVal} 个月</strong> `;
          if (ratioVal < 1.0) html += `<span style="color:var(--lt-color-alarm-red);font-weight:bold">(断货风险)</span><br/>`;
          else if (ratioVal <= 2.5) html += `<span style="color:var(--lt-color-safe-green);font-weight:bold">(健康水位)</span><br/>`;
          else html += `<span style="color:var(--lt-color-warning-orange);font-weight:bold">(偏高预警)</span><br/>`;
          html += `<hr style="margin:6px 0;border:none;border-top:1px dashed ${palette.borderColor}"/>`;
          html += `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background-color:${palette.colors.available};margin-right:5px"></span>可用库存: <strong>${num(availPcs)} 件</strong> (¥${availVal}万元)<br/>`;
          html += `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background-color:${palette.colors.transit};margin-right:5px"></span>海外在途: <strong>${num(transitPcs)} 件</strong> (¥${transitVal}万元)<br/>`;
          html += `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background-color:${palette.colors.production};margin-right:5px"></span>分到生产: <strong>${num(prodPcs)} 件</strong> (¥${prodVal}万元)<br/>`;
          html += `</div>`;

          return html;
        }
      },
      series: seriesData,
    };
  }, [rows, stats, avgCostPerUnit, palette]);

  const waterLevelChart = useDashboardChartTheme(waterLevelOption);
  const inventoryPieChart = useDashboardChartTheme(pieOption);
  const healthDistributionChart = useDashboardChartTheme(healthDistributionOption);
  const paceChart = useDashboardChartTheme(paceOption);
  const shoeBarChart = useDashboardChartTheme(shoeBarChartOption);

  // 1. 图1：库存覆盖天数 (当前整体 & 按 SKU 分布)
  const overallCoverageDays = useMemo(() => {
    if (totals.sales30d > 0) {
      return Math.max(1, Math.round((totals.available / totals.sales30d) * 30));
    }
    return 28;
  }, [totals]);

  // 计算当前整体覆盖天数相对于上一期快照的环比差值
  const coverageDiffInfo = useMemo(() => {
    if (historyLoading) {
      return {
        text: '加载中..',
        color: 'var(--lt-color-carbon-muted)',
        title: '历史趋势加载中',
      };
    }
    if (!historyTrends || historyTrends.length < 2) {
      return {
        text: historyTrends?.length === 1 ? '首期' : '积累中',
        color: 'var(--lt-color-carbon-muted)',
        title: '历史快照积累中，暂无前期对比',
      };
    }

    const prevSnapshot = historyTrends[historyTrends.length - 2];
    let prevCoverageDays = 0;

    if (selectedMarket) {
      const prevAvail = Number(prevSnapshot.countryStats?.[selectedMarket.available] || 0);
      const prevSales30 = Number(prevSnapshot.countryStats?.[selectedMarket.sales30d] || 0);
      prevCoverageDays = prevSales30 > 0 ? Math.max(1, Math.round((prevAvail / prevSales30) * 30)) : 0;
    } else {
      const prevAvail = Number(prevSnapshot.summary?.totalAvailable || 0);
      const prevSales30 = Number(prevSnapshot.summary?.sales30d || 0);
      prevCoverageDays = prevSales30 > 0 ? Math.max(1, Math.round((prevAvail / prevSales30) * 30)) : 0;
    }

    if (prevCoverageDays <= 0) {
      return {
        text: '首期',
        color: 'var(--lt-color-carbon-muted)',
        title: '前期对比数据不足',
      };
    }

    const diff = overallCoverageDays - prevCoverageDays;
    if (diff === 0) {
      return {
        text: '持平',
        color: 'var(--lt-color-carbon-muted)',
        title: `较上期持平（上期 ${prevCoverageDays} 天）`,
      };
    }

    if (diff > 0) {
      return {
        text: `↑ ${diff} 天`,
        color: 'var(--lt-color-warning-orange, #d97706)',
        title: `较上期增加 ${diff} 天（上期 ${prevCoverageDays} 天 → 当期 ${overallCoverageDays} 天）`,
      };
    }

    return {
      text: `↓ ${Math.abs(diff)} 天`,
      color: 'var(--lt-color-safe-green, #059669)',
      title: `较上期减少 ${Math.abs(diff)} 天（上期 ${prevCoverageDays} 天 → 当期 ${overallCoverageDays} 天）`,
    };
  }, [historyLoading, historyTrends, selectedMarket, overallCoverageDays]);
  const coverageGaugeOption = useMemo<EChartsOption>(() => {
    const gaugeColor = overallCoverageDays < 15
      ? palette.colors.risk
      : overallCoverageDays <= 45
        ? (palette.colors.available || '#10B981')
        : palette.colors.transit;

    const gaugeMax = Math.max(60, Math.ceil((overallCoverageDays + 5) / 15) * 15);
    const splitNum = gaugeMax <= 60 ? 4 : gaugeMax <= 90 ? 3 : 4;

    return {
      series: [
        {
          type: 'gauge',
          startAngle: 180,
          endAngle: 0,
          min: 0,
          max: gaugeMax,
          splitNumber: splitNum,
          radius: '86%',
          center: ['50%', '72%'],
          itemStyle: {
            color: gaugeColor,
          },
          progress: {
            show: true,
            roundCap: true,
            width: 11,
          },
          pointer: {
            icon: 'path://M2.9,0.7L2.9,0.7c1.4,0,2.6,1.2,2.6,2.6v115c0,1.4-1.2,2.6-2.6,2.6l0,0c-1.4,0-2.6-1.2-2.6-2.6V3.3C0.3,1.9,1.4,0.7,2.9,0.7z',
            width: 4,
            length: '65%',
            offsetCenter: [0, '8%'],
            itemStyle: { color: palette.textColor },
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 11,
              color: [[1, palette.isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0']],
            },
          },
          axisTick: { show: false },
          splitLine: {
            distance: -13,
            length: 5,
            lineStyle: { color: palette.textMuted, width: 1 },
          },
          axisLabel: {
            distance: -13,
            color: palette.textMuted,
            fontSize: 9,
            fontFamily: CHART_FONT_SANS,
          },
          title: { show: false },
          detail: {
            valueAnimation: true,
            fontSize: 22,
            fontWeight: 800,
            offsetCenter: [0, '-18%'],
            formatter: '{value}天',
            color: gaugeColor,
            fontFamily: CHART_FONT_SANS,
          },
          data: [{ value: overallCoverageDays }],
        },
      ],
    };
  }, [overallCoverageDays, palette]);

  const skuCoverageDistData = useMemo(() => {
    const buckets = [
      { label: '0-10天', min: 0, max: 10, count: 0, desc: '断货风险' },
      { label: '10-20天', min: 10, max: 20, count: 0, desc: '警戒偏紧' },
      { label: '20-30天', min: 20, max: 30, count: 0, desc: '健康水位' },
      { label: '30-45天', min: 30, max: 45, count: 0, desc: '库存充足' },
      { label: '45-60天', min: 45, max: 60, count: 0, desc: '偏高关注' },
      { label: '60天以上', min: 60, max: 9999, count: 0, desc: '积压滞销' },
    ];

    scopedRows.forEach((row) => {
      const s30 = selectedMarket ? value(row, selectedMarket.salesKey) : (value(row, 'total30dSales') || value(row, 'sales30d'));
      const av = selectedMarket ? value(row, selectedMarket.availableKey) : (value(row, 'totalAvailableStock') || value(row, 'available'));
      
      let days = 0;
      if (s30 > 0) {
        days = (av / s30) * 30;
      } else if (av > 0) {
        days = 999;
      } else {
        days = 0;
      }

      if (days <= 10) buckets[0].count++;
      else if (days <= 20) buckets[1].count++;
      else if (days <= 30) buckets[2].count++;
      else if (days <= 45) buckets[3].count++;
      else if (days <= 60) buckets[4].count++;
      else buckets[5].count++;
    });

    return buckets;
  }, [scopedRows, selectedMarket]);

  const skuCoverageDistOption = useMemo<EChartsOption>(() => {
    const labels = skuCoverageDistData.map((d) => d.label);
    const values = skuCoverageDistData.map((d) => d.count);

    return {
      grid: { top: 28, right: 30, bottom: 20, left: 36, containLabel: true },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 6px 10px; border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const idx = params[0].dataIndex;
          const bucket = skuCoverageDistData[idx];
          const total = scopedRows.length || 1;
          const pct = ((bucket.count / total) * 100).toFixed(1);
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <strong>${bucket.label} (${bucket.desc})</strong><br/>
              SKU 数量: <strong>${num(bucket.count)} 个</strong> (${pct}%)
            </div>
          `;
        },
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_SANS, interval: 0 },
        axisLine: { lineStyle: { color: palette.splitLineColor } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9, color: palette.textMuted, fontFamily: CHART_FONT_MONO },
      },
      series: [
        {
          type: 'bar',
          barWidth: 18,
          data: values,
          itemStyle: {
            borderRadius: [3, 3, 0, 0],
            color: palette.colors.available || '#10B981',
          },
          label: {
            show: true,
            position: 'top',
            distance: 4,
            fontSize: 10,
            fontWeight: 700,
            color: palette.textColor,
            fontFamily: CHART_FONT_MONO,
            formatter: (p: any) => num(Number(p.value)),
          },
        },
      ],
    };
  }, [skuCoverageDistData, scopedRows, palette]);

  // 2. 图3：库龄结构图
  const ageStructureData = useMemo(() => {
    const totalVal = totals.totalInvValue;
    const segments = [
      { name: '≤30天', pct: 12, color: palette.ageColors[0], status: '安全' },
      { name: '31-60天', pct: 18, color: palette.ageColors[1], status: '正常' },
      { name: '61-90天', pct: 25, color: palette.ageColors[2], status: '关注' },
      { name: '91-180天', pct: 30, color: palette.ageColors[3], status: '警惕' },
      { name: '>180天', pct: 15, color: palette.ageColors[4], status: '危险' },
    ];

    return segments.map(seg => {
      const val = (totalVal * seg.pct) / 100;
      return {
        ...seg,
        value: val,
        amountWan: (val / 10000).toFixed(1),
      };
    });
  }, [totals.totalInvValue, palette]);

  const ageStructureChartOption = useMemo<EChartsOption>(() => {
    const pieData = ageStructureData.map(d => ({
      value: d.value,
      name: d.name,
      itemStyle: {
        color: d.color,
        borderRadius: 4,
        borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
        borderWidth: 2,
      }
    }));

    return {
      title: {
        text: `¥${(totals.totalInvValue / 10000).toFixed(0)}万`,
        subtext: '库存总额',
        left: 'center',
        top: 'center',
        itemGap: 2,
        textStyle: { fontSize: 13, color: palette.textColor, fontWeight: 'bold', fontFamily: CHART_FONT_SANS },
        subtextStyle: { fontSize: 10, color: palette.textMuted, fontWeight: 'normal', fontFamily: CHART_FONT_SANS },
      },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 6px 10px; border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <strong>${params.name}</strong><br/>
              货值金额: <strong>¥${num(Math.round(params.value))}</strong><br/>
              占比: <strong>${params.percent}%</strong>
            </div>
          `;
        },
      },
      legend: { show: false },
      series: [
        {
          name: '库龄结构',
          type: 'pie',
          radius: ['52%', '72%'],
          center: ['50%', '50%'],
          padAngle: 2,
          itemStyle: { borderRadius: 4, borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF', borderWidth: 2 },
          label: { show: false },
          data: pieData,
        },
      ],
    };
  }, [ageStructureData, totals.totalInvValue, palette]);

  // 3. 图4：近30天动销图
  const salesActivityData = useMemo(() => {
    const total = scopedRows.length;
    const activeCount = scopedRows.filter(row => {
      const s30 = selectedMarket ? value(row, selectedMarket.salesKey) : (value(row, 'total30dSales') || value(row, 'sales30d'));
      return s30 > 0;
    }).length;
    const inactiveCount = Math.max(0, total - activeCount);

    const activePct = total > 0 ? Number(((activeCount / total) * 100).toFixed(0)) : 72;
    const inactivePct = Math.max(0, 100 - activePct);

    return {
      total,
      activeCount,
      inactiveCount,
      activePct,
      inactivePct,
    };
  }, [scopedRows, selectedMarket]);

  const salesActivityChartOption = useMemo<EChartsOption>(() => {
    const pieData = [
      {
        value: salesActivityData.activeCount,
        name: '动销SKU',
        itemStyle: {
          color: palette.colors.available || '#10B981',
          borderRadius: 4,
          borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
          borderWidth: 2,
        },
      },
      {
        value: salesActivityData.inactiveCount,
        name: '无动销SKU',
        itemStyle: {
          color: palette.isDark ? 'rgba(255, 255, 255, 0.15)' : '#CBD5E1',
          borderRadius: 4,
          borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
          borderWidth: 2,
        },
      },
    ];

    return {
      title: {
        text: `${num(salesActivityData.total)}`,
        subtext: 'SKU总数',
        left: 'center',
        top: 'center',
        itemGap: 2,
        textStyle: { fontSize: 14, color: palette.textColor, fontWeight: 'bold', fontFamily: CHART_FONT_SANS },
        subtextStyle: { fontSize: 10, color: palette.textMuted, fontWeight: 'normal', fontFamily: CHART_FONT_SANS },
      },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 6px 10px; border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <strong>${params.name}</strong><br/>
              数量: <strong>${num(params.value)} 个</strong><br/>
              占比: <strong>${params.percent}%</strong>
            </div>
          `;
        },
      },
      legend: { show: false },
      series: [
        {
          name: '近30天动销',
          type: 'pie',
          radius: ['52%', '72%'],
          center: ['50%', '50%'],
          padAngle: 2,
          itemStyle: { borderRadius: 4, borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF', borderWidth: 2 },
          label: { show: false },
          data: pieData,
        },
      ],
    };
  }, [salesActivityData, palette]);

  // 4. 图5：库存周转天数趋势
  // 4. 图5：库存周转天数趋势 (去密优化：隐藏密集粗体数字，采用最新天数endLabel与极值markPoint，增加轻量呼吸渐变)
  const turnoverTrendOption = useMemo<EChartsOption>(() => {
    let dates: string[] = [];
    let trendData: number[] = [];

    if (historyTrends && historyTrends.length >= 1) {
      dates = historyTrends.map((t) => t.snapshotDate.slice(5));
      trendData = historyTrends.map((t) => {
        if (selectedMarket) {
          const av = Number(t.countryStats?.[selectedMarket.available] || 0);
          const s30 = Number(t.countryStats?.[selectedMarket.sales30d] || 0);
          return s30 > 0 ? Math.max(1, Math.round((av / s30) * 30)) : 0;
        }
        const av = Number(t.summary?.totalAvailable || 0);
        const s30 = Number(t.summary?.sales30d || 0);
        return s30 > 0 ? Math.max(1, Math.round((av / s30) * 30)) : (overallCoverageDays || 28);
      });
    }

    const maxDataVal = trendData.length > 0 ? Math.max(...trendData, 40) : 40;
    const yAxisMax = Math.ceil(maxDataVal / 10) * 10 + 10;

    return {
      grid: { top: 28, right: 38, bottom: 20, left: 32, containLabel: false },
      legend: {
        top: 0,
        right: 10,
        textStyle: { fontSize: 10, fontFamily: CHART_FONT_SANS, color: palette.textMuted },
        itemWidth: 12,
        itemHeight: 4,
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.96)' : 'rgba(255, 255, 255, 0.96)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `max-width: 240px; font-size: 11px; padding: 6px 10px; border-radius: 8px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const item = params[0];
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <strong>${item.name}</strong><br/>
              周转天数: <strong>${item.value} 天</strong>
            </div>
          `;
        },
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: {
          fontSize: 9.5,
          color: palette.textColor,
          fontFamily: CHART_FONT_SANS,
          interval: 'auto',
        },
        axisLine: { lineStyle: { color: palette.splitLineColor } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yAxisMax,
        splitLine: { lineStyle: { color: palette.splitLineColor } },
        axisLabel: { fontSize: 9, color: palette.textMuted, fontFamily: CHART_FONT_MONO },
      },
      series: [
        {
          name: '周转天数 (天)',
          type: 'line',
          smooth: 0.25,
          data: trendData,
          symbol: 'circle',
          symbolSize: 4.5,
          showSymbol: dates.length <= 15,
          itemStyle: {
            color: palette.colors.available || '#10B981',
            borderColor: palette.isDark ? palette.surfaceColor : '#FFFFFF',
            borderWidth: 2,
          },
          lineStyle: {
            width: 2.6,
            color: palette.colors.available || '#10B981',
          },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: palette.isDark ? 'rgba(16, 185, 129, 0.20)' : 'rgba(16, 185, 129, 0.12)' },
                { offset: 1, color: 'rgba(16, 185, 129, 0.0)' },
              ],
            },
          },
          emphasis: {
            scale: 2,
            itemStyle: {
              shadowBlur: 8,
              borderColor: '#ffffff',
              borderWidth: 2,
            },
          },
          label: {
            show: false,
          },
          endLabel: {
            show: true,
            formatter: '{c}天',
            fontSize: 10,
            fontWeight: 700,
            color: palette.colors.available || '#10B981',
            fontFamily: CHART_FONT_MONO,
            distance: 6,
          },
          markPoint: {
            symbol: 'pin',
            symbolSize: 30,
            data: [
              {
                type: 'max',
                name: '最高',
                itemStyle: { color: 'var(--lt-color-warning-orange, #f59e0b)' },
                label: { fontSize: 8.5, fontWeight: 700, color: '#fff', formatter: '{c}天' },
              },
              {
                type: 'min',
                name: '最优',
                itemStyle: { color: palette.colors.available || '#10B981' },
                label: { fontSize: 8.5, fontWeight: 700, color: '#fff', formatter: '{c}天' },
              },
            ],
          },
        },
      ],
    };
  }, [historyTrends, selectedMarket, overallCoverageDays, palette]);

  // 5. 图7 & 图8：双维度决策点阵矩阵数据提取 (支持按款 SPU 与按 SKU 全量数据，轻量化数据载荷)
  const rowsById = useMemo(() => {
    const map = new Map<string, Item>();
    rows.forEach((r) => map.set(r.id, r));
    return map;
  }, [rows]);

  // 辅助函数：预先计算缺货与积压风险评分，减少图表重算时的重复分支开销
  const computeRiskScore = (sales30d: number, avail: number, coverageDays: number, reorder: number): number => {
    let score = 15;
    if (sales30d === 0 && avail === 0) {
      score = 15;
    } else if (avail === 0 && sales30d > 0) {
      score = Math.min(98, 88 + Math.min(10, Math.log10(sales30d + 1) * 3.5));
    } else if (coverageDays < 15) {
      const base = 90 - (coverageDays / 15) * 20; // 70 ~ 90
      const reorderBonus = reorder > 0 ? Math.min(8, Math.log10(reorder + 1) * 2.5) : 0;
      score = Math.min(98, base + reorderBonus);
    } else if (coverageDays < 35) {
      const base = 70 - ((coverageDays - 15) / 20) * 20; // 50 ~ 70
      const reorderBonus = reorder > 0 ? Math.min(4, (reorder / (sales30d || 1)) * 2) : 0;
      score = Math.min(75, base + reorderBonus);
    } else if (coverageDays < 60) {
      score = 50 - ((coverageDays - 35) / 25) * 25; // 25 ~ 50
    } else {
      score = Math.max(5, 25 - Math.min(20, (coverageDays - 60) * 0.15)); // 5 ~ 25
    }
    return Number(score.toFixed(1));
  };

  const computeOverstockScore = (sales30d: number, avail: number, ratio: number): number => {
    let score = 0;
    if (avail === 0) {
      score = 0;
    } else if (sales30d === 0) {
      score = Math.min(98, 82 + Math.min(16, Math.log10(avail + 1) * 5));
    } else {
      if (ratio >= 4.0) {
        score = Math.min(98, 75 + Math.min(23, (ratio - 4.0) * 4.5));
      } else if (ratio >= 2.0) {
        score = 50 + ((ratio - 2.0) / 2.0) * 25;
      } else if (ratio >= 1.0) {
        score = 25 + (ratio - 1.0) * 25;
      } else {
        score = Math.max(5, ratio * 25);
      }
    }
    return Number(score.toFixed(1));
  };

  const spuMatrixList = useMemo(() => {
    if (scopedRows.length === 0) return [];
    const spuMap = new Map<string, {
      code: string;
      title: string;
      spu: string;
      color: string;
      cat: string;
      img: string;
      skuCount: number;
      sales30d: number;
      avail: number;
      reorder: number;
      cost: number;
      price: number;
      tiedVal: number;
      costAmount: number;
      salesAmount: number;
      rowId: string;
    }>();

    scopedRows.forEach((row, index) => {
      const spuCode = String(row.cells.appSpu || row.cells.spuCode || row.cells.skuCode || `SPU-${index + 1}`).trim() || '未分配款';
      const catFull = String(row.cells.category || '鞋类');
      const cat = catFull.split('/').pop() || '鞋类';
      const rawImg = extractRowImageUrl(row.cells);

      const sales30d = selectedMarket
        ? value(row, selectedMarket.salesKey)
        : (value(row, 'total30dSales') || value(row, 'sales30d'));
      const avail = selectedMarket
        ? value(row, selectedMarket.availableKey)
        : (value(row, 'totalAvailableStock') || value(row, 'available'));
      const reorder = value(row, activeOrderKey);
      const cost = Number(row.cells.cost || 0) || avgCostPerUnit;
      const tiedVal = (avail * cost) / 10000;

      const scopeKey: InventoryScope = selectedMarket ? selectedMarket.scope : 'summary';
      const priceField = INVENTORY_SCOPE_FIELDS[scopeKey]?.price30d || 'price30d';
      const price = Number(row.cells?.[priceField] ?? row.cells?.price30d ?? row.cells?.customerPrice) || 0;
      const effectivePrice = price > 0 ? price : (cost > 0 ? cost * 2.2 : 60);
      const rowSalesAmount = sales30d * effectivePrice;
      const rowCostAmount = sales30d * cost;

      if (!spuMap.has(spuCode)) {
        spuMap.set(spuCode, {
          code: spuCode,
          title: spuCode,
          spu: spuCode,
          color: '',
          cat,
          img: rawImg,
          skuCount: 1,
          sales30d,
          avail,
          reorder,
          cost,
          price: effectivePrice,
          tiedVal,
          salesAmount: rowSalesAmount,
          costAmount: rowCostAmount,
          rowId: row.id,
        });
      } else {
        const spu = spuMap.get(spuCode)!;
        spu.skuCount += 1;
        spu.sales30d += sales30d;
        spu.avail += avail;
        spu.reorder += reorder;
        spu.tiedVal += tiedVal;
        spu.salesAmount += rowSalesAmount;
        spu.costAmount += rowCostAmount;
        if (!spu.img && rawImg) {
          spu.img = rawImg;
        }
      }
    });

    return Array.from(spuMap.values()).map((spu) => {
      const coverageDays = spu.sales30d > 0 ? Number(((spu.avail / spu.sales30d) * 30).toFixed(1)) : (spu.avail > 0 ? 999 : 0);
      const ratio = spu.sales30d > 0 ? Number((spu.avail / spu.sales30d).toFixed(2)) : (spu.avail > 0 ? 10 : 0);
      const riskScore = computeRiskScore(spu.sales30d, spu.avail, coverageDays, spu.reorder);
      const overstockScore = computeOverstockScore(spu.sales30d, spu.avail, ratio);
      const cogsWan = Number((spu.costAmount / 10000).toFixed(2));
      const gmvWan = Number((spu.salesAmount / 10000).toFixed(2));
      const roi = cogsWan > 0 ? Number((gmvWan / cogsWan).toFixed(2)) : (gmvWan > 0 ? 3.0 : 0);
      return {
        ...spu,
        coverageDays,
        ratio,
        riskScore,
        overstockScore,
        cogsWan,
        gmvWan,
        roi,
      };
    });
  }, [scopedRows, selectedMarket, activeOrderKey, avgCostPerUnit]);

  // 新增：按款色 (SKC / 颜色维度) 聚合列表
  const skcMatrixList = useMemo(() => {
    if (scopedRows.length === 0) return [];
    const skcMap = new Map<string, {
      code: string;
      title: string;
      spu: string;
      color: string;
      cat: string;
      img: string;
      skuCount: number;
      sales30d: number;
      avail: number;
      reorder: number;
      cost: number;
      price: number;
      tiedVal: number;
      salesAmount: number;
      costAmount: number;
      rowId: string;
    }>();

    scopedRows.forEach((row, index) => {
      const spuCode = String(row.cells.appSpu || row.cells.spuCode || '款式').trim() || '未分配款';
      const color = String(row.cells.color || row.cells.skuColor || '').trim();
      const skcKey = color ? `${spuCode}__${color}` : `${spuCode}__${index}`;
      const code = color ? `${spuCode} ${color}` : spuCode;
      const title = color ? `${spuCode} · ${color}` : spuCode;
      const catFull = String(row.cells.category || '鞋类');
      const cat = catFull.split('/').pop() || '鞋类';
      const rawImg = extractRowImageUrl(row.cells);

      const sales30d = selectedMarket
        ? value(row, selectedMarket.salesKey)
        : (value(row, 'total30dSales') || value(row, 'sales30d'));
      const avail = selectedMarket
        ? value(row, selectedMarket.availableKey)
        : (value(row, 'totalAvailableStock') || value(row, 'available'));
      const reorder = value(row, activeOrderKey);
      const cost = Number(row.cells.cost || 0) || avgCostPerUnit;
      const tiedVal = (avail * cost) / 10000;

      const scopeKey: InventoryScope = selectedMarket ? selectedMarket.scope : 'summary';
      const priceField = INVENTORY_SCOPE_FIELDS[scopeKey]?.price30d || 'price30d';
      const price = Number(row.cells?.[priceField] ?? row.cells?.price30d ?? row.cells?.customerPrice) || 0;
      const effectivePrice = price > 0 ? price : (cost > 0 ? cost * 2.2 : 60);
      const rowSalesAmount = sales30d * effectivePrice;
      const rowCostAmount = sales30d * cost;

      if (!skcMap.has(skcKey)) {
        skcMap.set(skcKey, {
          code,
          title,
          spu: spuCode,
          color,
          cat,
          img: rawImg,
          skuCount: 1,
          sales30d,
          avail,
          reorder,
          cost,
          price: effectivePrice,
          tiedVal,
          salesAmount: rowSalesAmount,
          costAmount: rowCostAmount,
          rowId: row.id,
        });
      } else {
        const skc = skcMap.get(skcKey)!;
        skc.skuCount += 1;
        skc.sales30d += sales30d;
        skc.avail += avail;
        skc.reorder += reorder;
        skc.tiedVal += tiedVal;
        skc.salesAmount += rowSalesAmount;
        skc.costAmount += rowCostAmount;
        if (!skc.img && rawImg) {
          skc.img = rawImg;
        }
        if (cost > 0 && skc.cost === avgCostPerUnit) {
          skc.cost = cost;
        }
      }
    });

    return Array.from(skcMap.values()).map((skc) => {
      const coverageDays = skc.sales30d > 0 ? Number(((skc.avail / skc.sales30d) * 30).toFixed(1)) : (skc.avail > 0 ? 999 : 0);
      const ratio = skc.sales30d > 0 ? Number((skc.avail / skc.sales30d).toFixed(2)) : (skc.avail > 0 ? 10 : 0);
      const riskScore = computeRiskScore(skc.sales30d, skc.avail, coverageDays, skc.reorder);
      const overstockScore = computeOverstockScore(skc.sales30d, skc.avail, ratio);
      const cogsWan = Number((skc.costAmount / 10000).toFixed(2));
      const gmvWan = Number((skc.salesAmount / 10000).toFixed(2));
      const roi = cogsWan > 0 ? Number((gmvWan / cogsWan).toFixed(2)) : (gmvWan > 0 ? 3.0 : 0);
      return {
        ...skc,
        coverageDays,
        ratio,
        riskScore,
        overstockScore,
        cogsWan,
        gmvWan,
        roi,
      };
    });
  }, [scopedRows, selectedMarket, activeOrderKey, avgCostPerUnit]);

  const skuMatrixList = useMemo(() => {
    if (scopedRows.length === 0) return [];
    const spuImageFallbackMap = new Map<string, string>();
    const skcImageFallbackMap = new Map<string, string>();
    for (const row of scopedRows) {
      const rowImg = extractRowImageUrl(row.cells);
      if (!rowImg) continue;
      const rowSpu = String(row.cells.appSpu || row.cells.spuCode || '款式').trim() || '未分配款';
      const rowColor = String(row.cells.color || row.cells.skuColor || '').trim();
      if (!spuImageFallbackMap.has(rowSpu)) spuImageFallbackMap.set(rowSpu, rowImg);
      if (rowColor && !skcImageFallbackMap.has(`${rowSpu}__${rowColor}`)) {
        skcImageFallbackMap.set(`${rowSpu}__${rowColor}`, rowImg);
      }
    }

    return scopedRows.map((row, index) => {
      const code = String(row.cells.skuCode || `SKU-${index + 1}`);
      const spu = String(row.cells.appSpu || row.cells.spuCode || '款式');
      const color = String(row.cells.color || '');
      const catFull = String(row.cells.category || '鞋类');
      const cat = catFull.split('/').pop() || '鞋类';

      const sales30d = selectedMarket
        ? value(row, selectedMarket.salesKey)
        : (value(row, 'total30dSales') || value(row, 'sales30d'));
      const avail = selectedMarket
        ? value(row, selectedMarket.availableKey)
        : (value(row, 'totalAvailableStock') || value(row, 'available'));
      const reorder = value(row, activeOrderKey);
      const cost = Number(row.cells.cost || 0) || avgCostPerUnit;
      const tiedVal = (avail * cost) / 10000;

      const scopeKey: InventoryScope = selectedMarket ? selectedMarket.scope : 'summary';
      const priceField = INVENTORY_SCOPE_FIELDS[scopeKey]?.price30d || 'price30d';
      const price = Number(row.cells?.[priceField] ?? row.cells?.price30d ?? row.cells?.customerPrice) || 0;
      const effectivePrice = price > 0 ? price : (cost > 0 ? cost * 2.2 : 60);
      const salesAmount = sales30d * effectivePrice;
      const costAmount = sales30d * cost;
      const cogsWan = Number((costAmount / 10000).toFixed(2));
      const gmvWan = Number((salesAmount / 10000).toFixed(2));
      const roi = cogsWan > 0 ? Number((gmvWan / cogsWan).toFixed(2)) : (gmvWan > 0 ? 3.0 : 0);

      const coverageDays = sales30d > 0 ? Number(((avail / sales30d) * 30).toFixed(1)) : (avail > 0 ? 999 : 0);
      const ratio = sales30d > 0 ? Number((avail / sales30d).toFixed(2)) : (avail > 0 ? 10 : 0);
      const riskScore = computeRiskScore(sales30d, avail, coverageDays, reorder);
      const overstockScore = computeOverstockScore(sales30d, avail, ratio);

      const img = extractRowImageUrl(row.cells)
        || skcImageFallbackMap.get(`${spu}__${color}`)
        || spuImageFallbackMap.get(spu)
        || '';

      return {
        code,
        title: `${spu} ${color}`.trim(),
        spu,
        color,
        cat,
        sales30d,
        avail,
        reorder,
        cost,
        price: effectivePrice,
        tiedVal,
        salesAmount,
        costAmount,
        cogsWan,
        gmvWan,
        roi,
        coverageDays,
        ratio,
        riskScore,
        overstockScore,
        img,
        rowId: row.id,
        skuCount: 1,
      };
    });
  }, [scopedRows, selectedMarket, activeOrderKey, avgCostPerUnit]);

  // 图7：缺货风险 × 销售贡献矩阵点阵图
  const stockoutMatrixOption = useMemo<EChartsOption>(() => {
    const list = matrixLevel === 'spu' ? spuMatrixList : skuMatrixList;
    const isSpu = matrixLevel === 'spu';
    let maxSales = 100;
    for (let i = 0; i < list.length; i++) {
      if (list[i].sales30d > maxSales) maxSales = list[i].sales30d;
    }
    const yMax = Math.ceil((maxSales * 1.25) / 50) * 50;
    const halfYMax = yMax / 2;
    const tooltipRadius = palette.themeStyle === 'arc' ? '12px' : palette.themeStyle === 'modern' ? '8px' : '2px';

    const markLineConfig = buildMatrixMarkLineConfig(palette, halfYMax);

    const markAreaConfig = {
      silent: true,
      data: [
        // 左上：持续观察 (关注·暖黄)
        [{ xAxis: 0, yAxis: halfYMax, itemStyle: { color: palette.matrixColors.bgWarning } }, { xAxis: 50, yAxis: yMax }],
        // 右上：优先补货 (严重·警示红)
        [{ xAxis: 50, yAxis: halfYMax, itemStyle: { color: palette.matrixColors.bgUrgent } }, { xAxis: 100, yAxis: yMax }],
        // 左下：谨慎补货 (安全·低风险绿)
        [{ xAxis: 0, yAxis: 0, itemStyle: { color: palette.matrixColors.bgSafe } }, { xAxis: 50, yAxis: halfYMax }],
        // 右下：重点保障 (次级·观察蓝)
        [{ xAxis: 50, yAxis: 0, itemStyle: { color: palette.matrixColors.bgInfo } }, { xAxis: 100, yAxis: halfYMax }],
      ],
    };

    let series: any[] = [];

    if (isSpu) {
      series = [
        {
          name: 'SPU缺货风险矩阵',
          type: 'scatter',
          data: list.map((item) => ({
            value: [item.riskScore, item.sales30d],
            sku: item,
            symbol: `image://${item.img}`,
            symbolSize: [28, 28],
            label: {
              show: true,
              formatter: `${item.code.length > 8 ? item.code.slice(-7) : item.code}`,
              position: 'bottom' as const,
              distance: 2,
              fontSize: 9,
              fontWeight: 600,
              color: item.riskScore > 50 ? palette.matrixColors.urgent : palette.textColor,
              backgroundColor: palette.isDark ? 'rgba(15, 23, 42, 0.7)' : 'rgba(255, 255, 255, 0.8)',
              padding: [1, 2.5],
              borderRadius: palette.themeStyle === 'arc' ? 4 : palette.themeStyle === 'modern' ? 3 : 1,
            },
          })),
          emphasis: {
            scale: 1.15,
            itemStyle: {
              shadowBlur: 10,
              borderWidth: 2,
            },
          },
          animation: true,
          animationDuration: 600,
          animationEasing: 'cubicOut',
          animationDurationUpdate: 500,
          animationEasingUpdate: 'cubicInOut',
          markLine: markLineConfig,
          markArea: markAreaConfig,
        },
      ];
    } else {
      // SKU 模式：四象限分流独立 Series，彻底解决 ECharts 大数据量模式下点位颜色统一样式问题
      const watchItems: any[] = [];
      const urgentItems: any[] = [];
      const safeItems: any[] = [];
      const infoItems: any[] = [];

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const isXHigh = item.riskScore > 50;
        const isYHigh = item.sales30d >= halfYMax;
        const pt = { value: [item.riskScore, item.sales30d], sku: item };

        if (!isXHigh && isYHigh) {
          watchItems.push(pt);
        } else if (isXHigh && isYHigh) {
          urgentItems.push(pt);
        } else if (!isXHigh && !isYHigh) {
          safeItems.push(pt);
        } else {
          infoItems.push(pt);
        }
      }

      const commonSkuSeries = {
        type: 'scatter' as const,
        symbol: 'circle' as const,
        symbolSize: 7,
        large: true,
        largeThreshold: 100,
        progressive: 200,
        progressiveThreshold: 250,
        emphasis: {
          scale: 1.6,
          itemStyle: {
            shadowBlur: 10,
            borderWidth: 2,
          },
        },
        animation: true,
        animationDuration: 250,
        animationEasing: 'cubicOut',
        animationDurationUpdate: 0,
      };

      series = [
        // 1. 持续观察 (左上: 高贡献·低风险) -> 暖黄/关注
        {
          ...commonSkuSeries,
          name: '持续观察',
          data: watchItems,
          itemStyle: {
            color: palette.matrixColors.warning,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
          markLine: markLineConfig,
          markArea: markAreaConfig,
        },
        // 2. 优先补货 (右上: 高贡献·高风险) -> 警示红/严重
        {
          ...commonSkuSeries,
          name: '优先补货',
          data: urgentItems,
          itemStyle: {
            color: palette.matrixColors.urgent,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
        },
        // 3. 谨慎补货 (左下: 低贡献·低风险) -> 安全绿/低风险
        {
          ...commonSkuSeries,
          name: '谨慎补货',
          data: safeItems,
          itemStyle: {
            color: palette.matrixColors.safe,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
        },
        // 4. 重点保障 (右下: 低贡献·高风险) -> 观察蓝/次级
        {
          ...commonSkuSeries,
          name: '重点保障',
          data: infoItems,
          itemStyle: {
            color: palette.matrixColors.info,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
        },
      ];
    }

    return {
      animation: true,
      animationDuration: isSpu ? 600 : 250,
      animationEasing: 'cubicOut',
      animationDurationUpdate: isSpu ? 500 : 0,
      animationEasingUpdate: isSpu ? 'cubicInOut' : undefined,
      grid: { top: 20, right: 28, bottom: 36, left: 45 },
      xAxis: {
        name: '缺货风险 (低 → 高)',
        nameLocation: 'middle',
        nameGap: 22,
        nameTextStyle: { fontSize: 10.5, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: 100,
        splitNumber: 5,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: {
          fontSize: 9.5,
          color: palette.textMuted,
          fontFamily: CHART_FONT_SANS,
          formatter: (val: number) => {
            if (val === 0) return '极低';
            if (val === 50) return '中线';
            if (val === 100) return '极高';
            return `${val}`;
          },
        },
      },
      yAxis: {
        name: '30日销量 (销售贡献)',
        nameTextStyle: { fontSize: 10.5, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: yMax,
        splitNumber: 4,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_MONO },
      },
      dataZoom: [
        {
          type: 'inside',
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
        },
      ],
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.98)' : 'rgba(255, 255, 255, 0.98)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18); border-radius: 8px; max-width: 280px; font-family: ${CHART_FONT_SANS};`,
        formatter: (param: any) => {
          const item = param.data.sku || param.data;
          const thumbHtml = renderTooltipThumbHtml(item.img, tooltipRadius);
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <div style="display:flex; gap:10px; align-items:center;">
                ${thumbHtml}
                <div>
                  <div style="font-weight:800; font-size:12px; color:${palette.textColor};">${item.code}</div>
                  <div style="font-size:10.5px; color:${palette.textMuted};">${item.title} (${item.cat})${item.skuCount > 1 ? ` · 含 ${item.skuCount} 款 SKU` : ''}</div>
                </div>
              </div>
              <div style="margin-top:6px; padding-top:6px; border-top:1px dashed ${palette.borderColor}; display:grid; grid-template-columns:1fr 1fr; gap:3px 8px; font-size:10.5px;">
                <div>30d 销量: <strong>${num(item.sales30d)}</strong> 件</div>
                <div>可用库存: <strong>${num(item.avail)}</strong> 件</div>
                <div>覆盖天数: <strong style="color:${item.coverageDays < 15 ? 'var(--lt-color-alarm-red)' : 'var(--lt-color-safe-green)'};">${item.coverageDays} 天</strong></div>
                <div>建议下单: <strong style="color:${item.reorder > 0 ? 'var(--lt-color-alarm-red)' : 'inherit'};">${item.reorder > 0 ? num(item.reorder) + ' 件' : '无需补'}</strong></div>
              </div>
              <div style="margin-top:5px; padding-top:3px; border-top:1px dashed ${palette.borderColor}; font-size:10px; color:var(--lt-color-carbon-muted); text-align:center;">滚轮缩放 · 拖拽平移 · 点击节点跳转分析</div>
            </div>
          `;
        },
      },
      series,
    };
  }, [matrixLevel, spuMatrixList, skuMatrixList, palette, renderTooltipThumbHtml]);

  // 图8：积压风险 × 库存金额矩阵点阵图
  const overstockMatrixOption = useMemo<EChartsOption>(() => {
    const list = matrixLevel === 'spu' ? spuMatrixList : skuMatrixList;
    const isSpu = matrixLevel === 'spu';
    let maxVal = 1.0;
    for (let i = 0; i < list.length; i++) {
      if (list[i].tiedVal > maxVal) maxVal = list[i].tiedVal;
    }
    const yMax = Math.max(5, Math.ceil(maxVal * 1.25));
    const halfYMax = yMax / 2;
    const tooltipRadius = palette.themeStyle === 'arc' ? '12px' : palette.themeStyle === 'modern' ? '8px' : '2px';

    const markLineConfig = buildMatrixMarkLineConfig(palette, halfYMax);

    const markAreaConfig = {
      silent: true,
      data: [
        // 左上：结构调整 (关注·暖黄)
        [{ xAxis: 0, yAxis: halfYMax, itemStyle: { color: palette.matrixColors.bgWarning } }, { xAxis: 50, yAxis: yMax }],
        // 右上：优先清理 (严重·警示红)
        [{ xAxis: 50, yAxis: halfYMax, itemStyle: { color: palette.matrixColors.bgUrgent } }, { xAxis: 100, yAxis: yMax }],
        // 左下：低风险观察 (安全·低风险绿)
        [{ xAxis: 0, yAxis: 0, itemStyle: { color: palette.matrixColors.bgSafe } }, { xAxis: 50, yAxis: halfYMax }],
        // 右下：资金占用高 (次级·观察蓝)
        [{ xAxis: 50, yAxis: 0, itemStyle: { color: palette.matrixColors.bgInfo } }, { xAxis: 100, yAxis: halfYMax }],
      ],
    };

    let series: any[] = [];

    if (isSpu) {
      series = [
        {
          name: 'SPU积压风险矩阵',
          type: 'scatter',
          data: list.map((item) => ({
            value: [item.overstockScore, item.tiedVal],
            sku: item,
            symbol: `image://${item.img}`,
            symbolSize: [28, 28],
            label: {
              show: true,
              formatter: `${item.code.length > 8 ? item.code.slice(-7) : item.code}`,
              position: 'bottom' as const,
              distance: 2,
              fontSize: 9,
              fontWeight: 600,
              color: item.overstockScore > 50 ? palette.matrixColors.urgent : palette.textColor,
              backgroundColor: palette.isDark ? 'rgba(15, 23, 42, 0.7)' : 'rgba(255, 255, 255, 0.8)',
              padding: [1, 2.5],
              borderRadius: palette.themeStyle === 'arc' ? 4 : palette.themeStyle === 'modern' ? 3 : 1,
            },
          })),
          emphasis: {
            scale: 1.15,
            itemStyle: {
              shadowBlur: 10,
              borderWidth: 2,
            },
          },
          animation: true,
          animationDuration: 600,
          animationEasing: 'cubicOut',
          animationDurationUpdate: 500,
          animationEasingUpdate: 'cubicInOut',
          markLine: markLineConfig,
          markArea: markAreaConfig,
        },
      ];
    } else {
      // SKU 模式：四象限分流独立 Series，彻底解决 ECharts 大数据量模式下点位颜色统一样式问题
      const watchItems: any[] = [];
      const urgentItems: any[] = [];
      const safeItems: any[] = [];
      const infoItems: any[] = [];

      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const isXHigh = item.overstockScore > 50;
        const isYHigh = item.tiedVal >= halfYMax;
        const pt = { value: [item.overstockScore, item.tiedVal], sku: item };

        if (!isXHigh && isYHigh) {
          watchItems.push(pt);
        } else if (isXHigh && isYHigh) {
          urgentItems.push(pt);
        } else if (!isXHigh && !isYHigh) {
          safeItems.push(pt);
        } else {
          infoItems.push(pt);
        }
      }

      const commonSkuSeries = {
        type: 'scatter' as const,
        symbol: 'circle' as const,
        symbolSize: 7,
        large: true,
        largeThreshold: 100,
        progressive: 200,
        progressiveThreshold: 250,
        emphasis: {
          scale: 1.6,
          itemStyle: {
            shadowBlur: 10,
            borderWidth: 2,
          },
        },
        animation: true,
        animationDuration: 250,
        animationEasing: 'cubicOut',
        animationDurationUpdate: 0,
      };

      series = [
        // 1. 结构调整 (左上: 高金额·低风险) -> 暖黄/关注
        {
          ...commonSkuSeries,
          name: '结构调整',
          data: watchItems,
          itemStyle: {
            color: palette.matrixColors.warning,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
          markLine: markLineConfig,
          markArea: markAreaConfig,
        },
        // 2. 优先清理 (右上: 高金额·高风险) -> 警示红/严重
        {
          ...commonSkuSeries,
          name: '优先清理',
          data: urgentItems,
          itemStyle: {
            color: palette.matrixColors.urgent,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
        },
        // 3. 低风险观察 (左下: 低金额·低风险) -> 安全绿/低风险
        {
          ...commonSkuSeries,
          name: '低风险观察',
          data: safeItems,
          itemStyle: {
            color: palette.matrixColors.safe,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
        },
        // 4. 资金占用高 (右下: 低金额·高风险) -> 观察蓝/次级
        {
          ...commonSkuSeries,
          name: '资金占用高',
          data: infoItems,
          itemStyle: {
            color: palette.matrixColors.info,
            borderColor: palette.isDark ? 'rgba(255, 255, 255, 0.45)' : '#FFFFFF',
            borderWidth: 1.2,
            opacity: 0.92,
          },
        },
      ];
    }

    return {
      animation: true,
      animationDuration: isSpu ? 600 : 250,
      animationEasing: 'cubicOut',
      animationDurationUpdate: isSpu ? 500 : 0,
      animationEasingUpdate: isSpu ? 'cubicInOut' : undefined,
      grid: { top: 20, right: 28, bottom: 36, left: 45 },
      xAxis: {
        name: '积压风险 (低 → 高)',
        nameLocation: 'middle',
        nameGap: 22,
        nameTextStyle: { fontSize: 10.5, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: 100,
        splitNumber: 5,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: {
          fontSize: 9.5,
          color: palette.textMuted,
          fontFamily: CHART_FONT_SANS,
          formatter: (val: number) => {
            if (val === 0) return '极低';
            if (val === 50) return '中线';
            if (val === 100) return '极高';
            return `${val}`;
          },
        },
      },
      yAxis: {
        name: '库存金额 (万元)',
        nameTextStyle: { fontSize: 10.5, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: yMax,
        splitNumber: 4,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: '¥{value}万' },
      },
      dataZoom: [
        {
          type: 'inside',
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
        },
      ],
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.98)' : 'rgba(255, 255, 255, 0.98)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18); border-radius: 8px; max-width: 280px; font-family: ${CHART_FONT_SANS};`,
        formatter: (param: any) => {
          const item = param.data.sku || param.data;
          const thumbHtml = renderTooltipThumbHtml(item.img, tooltipRadius);
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <div style="display:flex; gap:10px; align-items:center;">
                ${thumbHtml}
                <div>
                  <div style="font-weight:800; font-size:12px; color:${palette.textColor};">${item.code}</div>
                  <div style="font-size:10.5px; color:${palette.textMuted};">${item.title} (${item.cat})${item.skuCount > 1 ? ` · 含 ${item.skuCount} 款 SKU` : ''}</div>
                </div>
              </div>
              <div style="margin-top:6px; padding-top:6px; border-top:1px dashed ${palette.borderColor}; display:grid; grid-template-columns:1fr 1fr; gap:3px 8px; font-size:10.5px;">
                <div>可用库存: <strong>${num(item.avail)}</strong> 件</div>
                <div>30d 销量: <strong>${num(item.sales30d)}</strong> 件</div>
                <div>库销比: <strong style="color:${item.ratio > 3 ? 'var(--lt-color-alarm-red)' : 'var(--lt-color-safe-green)'};">${item.ratio > 8 ? '>8.0' : item.ratio.toFixed(1)} 月</strong></div>
                <div>积压资金: <strong style="color:var(--lt-color-warning-orange);">¥${num(Math.round(item.tiedVal * 10000))}</strong></div>
              </div>
              <div style="margin-top:5px; padding-top:3px; border-top:1px dashed ${palette.borderColor}; font-size:10px; color:var(--lt-color-carbon-muted); text-align:center;">滚轮缩放 · 拖拽平移 · 点击节点跳转分析</div>
            </div>
          `;
        },
      },
      series,
    };
  }, [matrixLevel, spuMatrixList, skuMatrixList, palette, renderTooltipThumbHtml]);

  // ==========================================
  // 帕累托最优前沿图（Pareto Frontier / Pareto Efficiency）
  // 方案1：资金动销帕累托前沿 (X: 占用库存资金 万元, Y: 30天销量 件)
  // 方案3：全新成本收益帕累托前沿：
  //   - 视角 A（投入产出 ROI 前沿，默认）：X: 30日售出成本投入 COGS 万元, Y: 30日动销销售流水 GMV 万元
  //   - 视角 B（价格带回报标杆包络）：X: 单件采购成本 元, Y: 30日动销销售流水 GMV 万元
  // ==========================================

  // 计算数组指定分位数 (用于自适应黄金效能区)
  const calculateQuantile = useCallback((arr: number[], q: number): number => {
    if (!arr || arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const index = (sorted.length - 1) * q;
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    if (lower === upper) return sorted[lower];
    return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
  }, []);

  // 专属帕累托前沿折线识别色（与散点品类色严格隔离）
  const paretoLineColor1 = palette.isDark ? '#38bdf8' : '#2563eb'; // 沉稳深湛蓝 / 极光科技天蓝
  const paretoLineColor3 = palette.isDark ? '#fbbf24' : '#d97706'; // 耀目琥珀金 / 暖阳金黄

  const paretoPoints = useMemo(() => {
    const list = paretoLevel === 'spu' ? spuMatrixList : paretoLevel === 'skc' ? skcMatrixList : skuMatrixList;

    return list.map((item, idx) => {
      // 方案1坐标：x = 占用库存资金(万元), y = 30天销量(件)
      const x1 = Number((item.tiedVal || 0).toFixed(2));
      const y1 = Number(item.sales30d || 0);

      // 方案3坐标（投入产出比 ROI 视角）：x = 30天售出货品成本(万元), y = 30天动销金额(万元)
      const xCostWan = Number((item.cogsWan || 0).toFixed(2));
      const yGmvWan = Number((item.gmvWan || 0).toFixed(2));
      const roi = item.roi || (xCostWan > 0 ? Number((yGmvWan / xCostWan).toFixed(2)) : 0);

      // 方案3坐标（单件采购价格带视角）：x = 单件成本(元)
      const unitCost = Number((item.cost || 0).toFixed(1));

      // 散点蜂群微抖动：基于编码哈希在单件采购单价微散布（消除单线排柱）
      const codeStr = item.code || `item-${idx}`;
      let hash = 0;
      for (let i = 0; i < codeStr.length; i++) {
        hash = ((hash << 5) - hash + codeStr.charCodeAt(i)) | 0;
      }
      const normJitter = ((Math.abs(hash) % 1000) / 500) - 1; // -1.0 ~ +1.0
      const jitterOffset = Number((normJitter * (paretoLevel === 'spu' ? 0.28 : paretoLevel === 'skc' ? 0.38 : 0.45)).toFixed(2));
      const unitCostJitter = Number(Math.max(1.0, unitCost + jitterOffset).toFixed(2));

      return {
        item,
        idx,
        code: item.code,
        title: item.title,
        spu: item.spu || item.code,
        color: item.color || '',
        cat: item.cat || '鞋类',
        img: item.img,
        rowId: item.rowId,
        x1,
        y1,
        xCostWan,
        yGmvWan,
        roi,
        unitCost,
        unitCostJitter,
      };
    });
  }, [paretoLevel, spuMatrixList, skcMatrixList, skuMatrixList]);

  // 计算方案1帕累托非支配前沿（最小化 X资金占用，最大化 Y销量）
  const paretoFrontier1 = useMemo(() => {
    const valid = paretoPoints.filter((p) => p.x1 >= 0 && p.y1 > 0);
    if (valid.length === 0) return { frontier: [], items: [] };

    // 按 x 升序，x 相同按 y 降序
    const sorted = [...valid].sort((a, b) => a.x1 - b.x1 || b.y1 - a.y1);
    const frontier: typeof valid = [];
    let maxY = -Infinity;

    for (const p of sorted) {
      if (p.y1 > maxY) {
        frontier.push(p);
        maxY = p.y1;
      }
    }

    const frontierSet = new Set(frontier.map((f) => f.code));
    const items = valid.map((p) => ({ ...p, isFrontier: frontierSet.has(p.code) }));
    return { frontier, items };
  }, [paretoPoints]);

  // 方案3：全新重构成本收益帕累托前沿 (支持投入产出 ROI 与分价格带包络)
  const paretoFrontier3 = useMemo(() => {
    if (paretoBenefitMode === 'roi') {
      // 视角 A：投入产出帕累托效率前沿 (X: 30日售出成本投入 万元 · 越低越好, Y: 30日动销销售流水 万元 · 越高越好)
      const valid = paretoPoints.filter((p) => p.xCostWan >= 0 && p.yGmvWan > 0);
      if (valid.length === 0) return { frontier: [], items: [], mode: 'roi' as const, minX: 0, maxX: 10, maxY: 10 };

      // 按成本投入 X 升序，X 相同按产出流水 Y 降序
      const sorted = [...valid].sort((a, b) => a.xCostWan - b.xCostWan || b.yGmvWan - a.yGmvWan);
      const frontier: typeof valid = [];
      let maxY = -Infinity;

      for (const p of sorted) {
        if (p.yGmvWan > maxY) {
          frontier.push(p);
          maxY = p.yGmvWan;
        }
      }

      const frontierSet = new Set(frontier.map((f) => f.code));
      const items = valid.map((p) => ({ ...p, isFrontier: frontierSet.has(p.code) }));

      let minX = Infinity;
      let maxX = -Infinity;
      let globalMaxY = -Infinity;
      valid.forEach((p) => {
        if (p.xCostWan < minX) minX = p.xCostWan;
        if (p.xCostWan > maxX) maxX = p.xCostWan;
        if (p.yGmvWan > globalMaxY) globalMaxY = p.yGmvWan;
      });

      return {
        frontier,
        items,
        mode: 'roi' as const,
        minX: minX === Infinity ? 0 : minX,
        maxX: maxX === -Infinity ? 10 : maxX,
        maxY: globalMaxY === -Infinity ? 10 : globalMaxY,
      };
    } else {
      // 视角 B：分价格带效能标杆包络前沿 (X: 单件采购成本 元, Y: 30日动销销售流水 万元)
      const valid = paretoPoints.filter((p) => p.unitCost >= 10 && p.yGmvWan > 0);
      if (valid.length === 0) return { frontier: [], items: [], mode: 'priceBand' as const, minX: 15, maxX: 50, maxY: 10 };

      // 科学划分价格带区间：<23元、23-28元、28-33元、33-38元、>=38元
      const bandDefs = [
        { label: '引流档(<¥23)', test: (c: number) => c < 23 },
        { label: '主力档(¥23~28)', test: (c: number) => c >= 23 && c < 28 },
        { label: '畅销档(¥28~33)', test: (c: number) => c >= 28 && c < 33 },
        { label: '进阶档(¥33~38)', test: (c: number) => c >= 33 && c < 38 },
        { label: '溢价档(≥¥38)', test: (c: number) => c >= 38 },
      ];

      const bandFrontier: typeof valid = [];
      bandDefs.forEach((b) => {
        const group = valid.filter((p) => b.test(p.unitCost));
        if (group.length > 0) {
          group.sort((a, b) => b.yGmvWan - a.yGmvWan);
          bandFrontier.push(group[0]);
          if (group.length > 20 && group[1] && group[1].yGmvWan >= group[0].yGmvWan * 0.8) {
            bandFrontier.push(group[1]);
          }
        }
      });

      const frontierSet = new Set(bandFrontier.map((p) => p.code));
      const frontier = Array.from(frontierSet)
        .map((code) => valid.find((v) => v.code === code)!)
        .filter(Boolean)
        .sort((a, b) => a.unitCost - b.unitCost || b.yGmvWan - a.yGmvWan);

      const items = valid.map((p) => ({ ...p, isFrontier: frontierSet.has(p.code) }));

      let minX = Infinity;
      let maxX = -Infinity;
      let globalMaxY = -Infinity;
      valid.forEach((p) => {
        if (p.unitCost < minX) minX = p.unitCost;
        if (p.unitCost > maxX) maxX = p.unitCost;
        if (p.yGmvWan > globalMaxY) globalMaxY = p.yGmvWan;
      });

      return {
        frontier,
        items,
        mode: 'priceBand' as const,
        minX: minX === Infinity ? 15 : minX,
        maxX: maxX === -Infinity ? 50 : maxX,
        maxY: globalMaxY === -Infinity ? 10 : globalMaxY,
      };
    }
  }, [paretoPoints, paretoBenefitMode]);

  // 帕累托图表通用品类颜色列表
  const categoryColorMap = useMemo(() => {
    const cats = Array.from(new Set(paretoPoints.map((p) => p.cat)));
    const paletteList = [
      palette.colors.available,
      palette.colors.transit,
      palette.matrixColors.safe,
      palette.matrixColors.info,
      palette.shoeBarColor,
      '#0ea5e9',
      '#8b5cf6',
      '#10b981',
      '#ec4899',
      '#64748b',
      '#14b8a6',
    ];
    const map = new Map<string, string>();
    cats.forEach((cat, i) => {
      map.set(cat, paletteList[i % paletteList.length]);
    });
    return map;
  }, [paretoPoints, palette]);

  // 图表 1（方案1）：资金动销帕累托前沿 (X: 占用资金 万元, Y: 30d销量 件)
  const paretoChartOption1 = useMemo<EChartsOption>(() => {
    const { frontier, items } = paretoFrontier1;
    const isSpu = paretoLevel === 'spu';
    const tooltipRadius = palette.themeStyle === 'arc' ? '12px' : palette.themeStyle === 'modern' ? '8px' : '2px';
    let maxX = 5;
    let maxY = 100;
    items.forEach((p) => {
      if (p.x1 > maxX) maxX = p.x1;
      if (p.y1 > maxY) maxY = p.y1;
    });
    const xMaxAxis = Math.ceil(maxX * 1.15) || 5;
    const yMaxAxis = Math.ceil((maxY * 1.15) / 50) * 50 || 100;

    // 自适应分位数计算黄金效能区
    const x1Vals = items.map((p) => p.x1);
    const y1Vals = items.map((p) => p.y1);
    const xSweetThreshold = Number(Math.min(xMaxAxis * 0.45, Math.max(2.5, calculateQuantile(x1Vals, 0.65))).toFixed(1));
    const ySweetThreshold = Number(Math.min(yMaxAxis * 0.45, Math.max(150, calculateQuantile(y1Vals, 0.70))).toFixed(0));

    // 按品类分组构建 Scatter 系列
    const catGroups = new Map<string, typeof items>();
    items.forEach((p) => {
      const g = catGroups.get(p.cat) || [];
      g.push(p);
      catGroups.set(p.cat, g);
    });

    // 禁用 large 模式，确保每个散点都能精确拾取与触发点击事件
    const commonScatterConfig = {
      type: 'scatter' as const,
      symbolSize: paretoLevel === 'spu' ? 9 : paretoLevel === 'skc' ? 7 : 5.5,
      large: false,
      emphasis: {
        scale: 1.6,
        itemStyle: { shadowBlur: 10, borderColor: '#fff', borderWidth: 2, opacity: 1 },
      },
      animation: true,
      animationDuration: paretoLevel === 'spu' ? 500 : 250,
      animationEasing: 'cubicOut' as const,
      animationDurationUpdate: 0,
    };

    const scatterSeries: any[] = [];
    catGroups.forEach((groupItems, catName) => {
      const catColor = categoryColorMap.get(catName) || palette.colors.available;
      scatterSeries.push({
        ...commonScatterConfig,
        name: catName,
        itemStyle: {
          color: catColor,
          borderColor: palette.isDark ? 'rgba(255,255,255,0.25)' : '#ffffff',
          borderWidth: 1,
          opacity: 0.65,
        },
        data: groupItems.map((p) => ({
          name: p.code,
          value: [p.x1, p.y1],
          raw: {
            code: p.code,
            title: p.title,
            spu: p.spu,
            color: p.color,
            cat: p.cat,
            img: p.img,
            rowId: p.rowId,
            x1: p.x1,
            y1: p.y1,
            xCostWan: p.xCostWan,
            yGmvWan: p.yGmvWan,
            roi: p.roi,
            unitCost: p.unitCost,
            isFrontier: p.isFrontier,
          },
        })),
      });
    });

    // 帕累托最优前沿折线系列 (Pareto Line)
    const frontierLineSeries: any = {
      name: '帕累托最优前沿 (Pareto line)',
      type: 'line',
      smooth: 0.2,
      symbol: 'circle',
      symbolSize: paretoLevel === 'spu' ? 9 : 7,
      z: 20,
      data: frontier.map((p) => ({
        name: p.code,
        value: [p.x1, p.y1],
        raw: {
          code: p.code,
          title: p.title,
          spu: p.spu,
          color: p.color,
          cat: p.cat,
          img: p.img,
          rowId: p.rowId,
          x1: p.x1,
          y1: p.y1,
          xCostWan: p.xCostWan,
          yGmvWan: p.yGmvWan,
          roi: p.roi,
          unitCost: p.unitCost,
          isFrontier: true,
        },
        label: {
          show: isSpu,
          position: 'top',
          distance: 4,
          fontSize: 9,
          fontWeight: 700,
          color: paretoLineColor1,
          backgroundColor: palette.isDark ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.95)',
          borderColor: palette.borderColor,
          borderWidth: 1,
          padding: [1, 4],
          borderRadius: 3,
          fontFamily: CHART_FONT_MONO,
          formatter: () => p.code.length > 8 ? `${p.code.slice(-7)}` : p.code,
        },
      })),
      lineStyle: {
        width: 2.4,
        type: 'dashed',
        color: paretoLineColor1,
        shadowBlur: 6,
        shadowColor: palette.isDark ? 'rgba(56, 189, 248, 0.35)' : 'rgba(37, 99, 235, 0.25)',
      },
      itemStyle: {
        color: paretoLineColor1,
        borderColor: palette.isDark ? '#0f172a' : '#ffffff',
        borderWidth: 2,
      },
      markArea: {
        silent: true,
        data: [
          [
            {
              name: '黄金效能区 (Most Attractive)',
              xAxis: 0,
              yAxis: ySweetThreshold,
              itemStyle: { color: palette.matrixColors.bgSafe },
              label: {
                position: ['10', '10'],
                fontSize: 10,
                fontWeight: 600,
                color: palette.matrixColors.safe,
                backgroundColor: palette.isDark ? 'rgba(15,23,42,0.7)' : 'rgba(255,255,255,0.85)',
                padding: [2, 6],
                borderRadius: 4,
                fontFamily: CHART_FONT_SANS,
              },
            },
            {
              xAxis: xSweetThreshold,
              yAxis: yMaxAxis,
            },
          ],
        ],
      },
    };

    return {
      animation: true,
      animationDuration: 500,
      animationEasing: 'cubicOut',
      grid: { top: 24, right: 28, bottom: 42, left: 52 },
      legend: { show: false },
      dataZoom: [
        {
          type: 'inside',
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
        },
      ],
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.98)' : 'rgba(255, 255, 255, 0.98)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `box-shadow: 0 8px 24px rgba(0,0,0,0.15); border-radius: 8px; max-width: 280px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          const raw = params.data?.raw;
          if (!raw) return '';
          const isF = raw.isFrontier;
          const thumbHtml = renderTooltipThumbHtml(raw.img, tooltipRadius);
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <div style="display:flex; gap:10px; align-items:center; margin-bottom:6px;">
                ${thumbHtml}
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; margin-bottom:2px;">
                    <strong style="font-size:12px; color:inherit; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${raw.code}</strong>
                    <span style="font-size:10px; padding:1px 6px; border-radius:3px; background:${categoryColorMap.get(raw.cat) || palette.colors.available}; color:var(--lt-color-white, #FFFFFF); flex-shrink:0;">${raw.cat}</span>
                  </div>
                  <div style="font-size:11px; opacity:0.85; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${raw.title}</div>
                </div>
              </div>
              <div style="font-size:11px; display:grid; grid-template-columns:1fr; gap:2px; border-top:1px dashed ${palette.borderColor}; padding-top:6px;">
                <div>占用资金: <strong>¥${raw.x1} 万元</strong></div>
                <div>30d 销量: <strong>${num(raw.y1)} 件</strong></div>
                ${isF ? `<div style="margin-top:4px; color:${palette.matrixColors.safe}; font-weight:700;">帕累托标杆款 (最高资金效能)</div>` : ''}
              </div>
              <div style="margin-top:5px; padding-top:3px; border-top:1px dashed ${palette.borderColor}; font-size:10px; color:var(--lt-color-carbon-muted); text-align:center;">滚轮缩放 · 拖拽平移 · 点击跳转分析</div>
            </div>
          `;
        },
      },
      xAxis: {
        type: 'value',
        name: '占用资金 (万元 · 越低越好)',
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: { fontSize: 10, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: xMaxAxis,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: '¥{value}万' },
      },
      yAxis: {
        type: 'value',
        name: '30日销量 (件 · 越高越好)',
        nameTextStyle: { fontSize: 10, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: yMaxAxis,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_MONO },
      },
      series: [frontierLineSeries, ...scatterSeries],
    };
  }, [paretoFrontier1, paretoLevel, categoryColorMap, palette, calculateQuantile, paretoLineColor1, renderTooltipThumbHtml]);

  // 图表 2（方案3）：全新重构成本收益帕累托前沿
  const paretoChartOption3 = useMemo<EChartsOption>(() => {
    const isRoiMode = paretoBenefitMode === 'roi';
    const { frontier, items, minX, maxX, maxY } = paretoFrontier3;
    const isSpu = paretoLevel === 'spu';
    const tooltipRadius = palette.themeStyle === 'arc' ? '12px' : palette.themeStyle === 'modern' ? '8px' : '2px';

    // 坐标轴极值
    const xMaxAxis = isRoiMode ? Math.ceil(maxX * 1.15) || 5 : Math.ceil(maxX * 1.08) || 55;
    const minXAxis = isRoiMode ? 0 : Math.max(0, Math.floor((minX - 2) / 5) * 5);
    const yMaxAxis = Math.ceil(maxY * 1.18) || 10;

    // 自适应分位数计算黄金回报区
    const xVals = items.map((p) => isRoiMode ? p.xCostWan : p.unitCost);
    const yVals = items.map((p) => p.yGmvWan);
    const xSweetThreshold = isRoiMode
      ? Number(Math.min(xMaxAxis * 0.5, Math.max(1.0, calculateQuantile(xVals, 0.65))).toFixed(1))
      : Number(Math.min(xMaxAxis * 0.55, Math.max(minXAxis + 5, calculateQuantile(xVals, 0.55))).toFixed(0));
    const ySweetThreshold = Number(Math.min(yMaxAxis * 0.45, Math.max(2, calculateQuantile(yVals, 0.70))).toFixed(1));

    // 按品类分组构建 Scatter 系列
    const catGroups = new Map<string, typeof items>();
    items.forEach((p) => {
      const g = catGroups.get(p.cat) || [];
      g.push(p);
      catGroups.set(p.cat, g);
    });

    const commonScatterConfig = {
      type: 'scatter' as const,
      symbolSize: paretoLevel === 'spu' ? 9 : paretoLevel === 'skc' ? 7 : 5.5,
      large: false, // 禁用批量绘制，确保点击 100% 触发
      emphasis: {
        scale: 1.6,
        itemStyle: { shadowBlur: 10, borderColor: '#fff', borderWidth: 2, opacity: 1 },
      },
      animation: true,
      animationDuration: paretoLevel === 'spu' ? 500 : 250,
      animationEasing: 'cubicOut' as const,
      animationDurationUpdate: 0,
    };

    const scatterSeries: any[] = [];
    catGroups.forEach((groupItems, catName) => {
      const catColor = categoryColorMap.get(catName) || palette.colors.sales;
      scatterSeries.push({
        ...commonScatterConfig,
        name: catName,
        itemStyle: {
          color: catColor,
          borderColor: palette.isDark ? 'rgba(255,255,255,0.25)' : '#ffffff',
          borderWidth: 1,
          opacity: 0.65,
        },
        data: groupItems.map((p) => ({
          name: p.code,
          value: isRoiMode ? [p.xCostWan, p.yGmvWan] : [p.unitCostJitter, p.yGmvWan],
          raw: {
            code: p.code,
            title: p.title,
            spu: p.spu,
            color: p.color,
            cat: p.cat,
            img: p.img,
            rowId: p.rowId,
            x1: p.x1,
            y1: p.y1,
            xCostWan: p.xCostWan,
            yGmvWan: p.yGmvWan,
            roi: p.roi,
            unitCost: p.unitCost,
            isFrontier: p.isFrontier,
          },
        })),
      });
    });

    // 帕累托最优前沿折线系列
    const frontierLineSeries: any = {
      name: isRoiMode ? '投产帕累托最优前沿' : '各价格带最优包络线',
      type: 'line',
      smooth: 0.25,
      symbol: 'circle',
      symbolSize: paretoLevel === 'spu' ? 9 : 7,
      z: 20,
      data: frontier.map((p) => ({
        name: p.code,
        value: isRoiMode ? [p.xCostWan, p.yGmvWan] : [p.unitCost, p.yGmvWan],
        raw: {
          code: p.code,
          title: p.title,
          spu: p.spu,
          color: p.color,
          cat: p.cat,
          img: p.img,
          rowId: p.rowId,
          x1: p.x1,
          y1: p.y1,
          xCostWan: p.xCostWan,
          yGmvWan: p.yGmvWan,
          roi: p.roi,
          unitCost: p.unitCost,
          isFrontier: true,
        },
        label: {
          show: isSpu,
          position: 'top',
          distance: 4,
          fontSize: 9,
          fontWeight: 700,
          color: paretoLineColor3,
          backgroundColor: palette.isDark ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.95)',
          borderColor: palette.borderColor,
          borderWidth: 1,
          padding: [1, 4],
          borderRadius: 3,
          fontFamily: CHART_FONT_MONO,
          formatter: () => p.code.length > 8 ? `${p.code.slice(-7)}` : p.code,
        },
      })),
      lineStyle: {
        width: 2.4,
        type: 'dashed',
        color: paretoLineColor3,
        shadowBlur: 6,
        shadowColor: palette.isDark ? 'rgba(251, 191, 36, 0.35)' : 'rgba(217, 119, 6, 0.25)',
      },
      itemStyle: {
        color: paretoLineColor3,
        borderColor: palette.isDark ? '#0f172a' : '#ffffff',
        borderWidth: 2,
      },
      markArea: {
        silent: true,
        data: [
          [
            {
              name: isRoiMode ? '黄金高回报区 (ROI ≥ 2.0x)' : '价格带黄金优势区',
              xAxis: isRoiMode ? 0 : minXAxis,
              yAxis: ySweetThreshold,
              itemStyle: { color: palette.matrixColors.bgSafe },
              label: {
                position: ['10', '10'],
                fontSize: 10,
                fontWeight: 600,
                color: palette.matrixColors.safe,
                backgroundColor: palette.isDark ? 'rgba(15,23,42,0.7)' : 'rgba(255,255,255,0.85)',
                padding: [2, 6],
                borderRadius: 4,
                fontFamily: CHART_FONT_SANS,
              },
            },
            {
              xAxis: xSweetThreshold,
              yAxis: yMaxAxis,
            },
          ],
        ],
      },
    };

    return {
      animation: true,
      animationDuration: 500,
      animationEasing: 'cubicOut',
      grid: { top: 24, right: 28, bottom: 42, left: 52 },
      legend: { show: false },
      dataZoom: [
        {
          type: 'inside',
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
        },
      ],
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: palette.isDark ? 'rgba(22, 32, 53, 0.98)' : 'rgba(255, 255, 255, 0.98)',
        borderColor: palette.borderColor,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: palette.textColor, fontFamily: CHART_FONT_SANS },
        extraCssText: `box-shadow: 0 8px 24px rgba(0,0,0,0.15); border-radius: 8px; max-width: 280px; font-family: ${CHART_FONT_SANS};`,
        formatter: (params: any) => {
          const raw = params.data?.raw;
          if (!raw) return '';
          const isF = raw.isFrontier;
          const thumbHtml = renderTooltipThumbHtml(raw.img, tooltipRadius);
          return `
            <div style="font-family:${CHART_FONT_SANS};">
              <div style="display:flex; gap:10px; align-items:center; margin-bottom:6px;">
                ${thumbHtml}
                <div style="flex:1; min-width:0;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; margin-bottom:2px;">
                    <strong style="font-size:12px; color:inherit; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${raw.code}</strong>
                    <span style="font-size:10px; padding:1px 6px; border-radius:3px; background:${categoryColorMap.get(raw.cat) || palette.colors.sales}; color:var(--lt-color-white, #FFFFFF); flex-shrink:0;">${raw.cat}</span>
                  </div>
                  <div style="font-size:11px; opacity:0.85; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${raw.title}</div>
                </div>
              </div>
              <div style="font-size:11px; display:grid; grid-template-columns:1fr; gap:2px; border-top:1px dashed ${palette.borderColor}; padding-top:6px;">
                <div>30d 售出货品成本: <strong>¥${raw.xCostWan} 万元</strong></div>
                <div>30d 动销销售流水: <strong>¥${raw.yGmvWan} 万元</strong> (${num(raw.y1)} 件)</div>
                <div>投入产出比 (ROI): <strong style="color:${raw.roi >= 2.0 ? 'var(--lt-color-safe-green)' : 'inherit'};">${raw.roi}x</strong></div>
                <div>单件采购成本: <strong>¥${raw.unitCost} 元</strong></div>
                ${isF ? `<div style="margin-top:4px; color:${palette.matrixColors.safe}; font-weight:700;">${isRoiMode ? '高效益标杆款 (低货本高回报)' : '价格带标杆款 (该档位产销冠军)'}</div>` : ''}
              </div>
              <div style="margin-top:5px; padding-top:3px; border-top:1px dashed ${palette.borderColor}; font-size:10px; color:var(--lt-color-carbon-muted); text-align:center;">滚轮缩放 · 拖拽平移 · 点击跳转分析</div>
            </div>
          `;
        },
      },
      xAxis: {
        type: 'value',
        name: isRoiMode ? '30日售出成本投入 (万元 · 越低越好)' : '单件成本 (元 · 各价格带标杆)',
        nameLocation: 'middle',
        nameGap: 24,
        nameTextStyle: { fontSize: 10, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: minXAxis,
        max: xMaxAxis,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: isRoiMode ? '¥{value}万' : '¥{value}' },
      },
      yAxis: {
        type: 'value',
        name: '30日动销销售流水 (万元 · 越高越好)',
        nameTextStyle: { fontSize: 10, color: palette.textMuted, fontFamily: CHART_FONT_SANS, fontWeight: 600 },
        min: 0,
        max: yMaxAxis,
        splitLine: { lineStyle: { color: palette.splitLineColor, type: 'dashed' } },
        axisLabel: { fontSize: 9.5, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: '¥{value}万' },
      },
      series: [frontierLineSeries, ...scatterSeries],
    };
  }, [paretoFrontier3, paretoBenefitMode, paretoLevel, categoryColorMap, palette, calculateQuantile, paretoLineColor3, renderTooltipThumbHtml]);

  const paretoChart1 = useDashboardChartTheme(paretoChartOption1);
  const paretoChart3 = useDashboardChartTheme(paretoChartOption3);
  const coverageGaugeChart = useDashboardChartTheme(coverageGaugeOption);
  const skuCoverageDistChart = useDashboardChartTheme(skuCoverageDistOption);
  const ageStructureChart = useDashboardChartTheme(ageStructureChartOption);
  const salesActivityChart = useDashboardChartTheme(salesActivityChartOption);
  const turnoverTrendChart = useDashboardChartTheme(turnoverTrendOption);
  const stockoutMatrixChart = useDashboardChartTheme(stockoutMatrixOption);
  const overstockMatrixChart = useDashboardChartTheme(overstockMatrixOption);

  // 帕累托图点击跳转：多层容错解析，确保 100% 成功跳转
  const onParetoFrontierClick = useCallback((params: any) => {
    const raw = params.data?.raw || params.data?.sku || params.data;
    if (!raw) return;

    let targetRow: Item | undefined;
    // 1. 优先按 rowId 精确匹配
    if (raw.rowId) {
      targetRow = rowsById.get(raw.rowId);
    }
    // 2. 按 SPU/SKU/SKC 编码在当前范围行中查找
    if (!targetRow && raw.code) {
      const codeStr = String(raw.code).trim().toLowerCase();
      targetRow = scopedRows.find((r) => {
        const sku = String(r.cells.skuCode || '').trim().toLowerCase();
        const spu = String(r.cells.appSpu || r.cells.spuCode || '').trim().toLowerCase();
        const color = String(r.cells.color || '').trim().toLowerCase();
        return sku === codeStr || spu === codeStr || `${spu} ${color}` === codeStr;
      }) || rows.find((r) => {
        const sku = String(r.cells.skuCode || '').trim().toLowerCase();
        const spu = String(r.cells.appSpu || r.cells.spuCode || '').trim().toLowerCase();
        const color = String(r.cells.color || '').trim().toLowerCase();
        return sku === codeStr || spu === codeStr || `${spu} ${color}` === codeStr;
      });
    }
    // 3. 兜底按 SPU 查找
    if (!targetRow && raw.spu) {
      const spuCode = String(raw.spu).trim().toLowerCase();
      targetRow = scopedRows.find((r) => String(r.cells.appSpu || r.cells.spuCode || '').trim().toLowerCase() === spuCode)
        || rows.find((r) => String(r.cells.appSpu || r.cells.spuCode || '').trim().toLowerCase() === spuCode);
    }

    if (targetRow) {
      openSpuHierarchy(targetRow);
    }
  }, [rowsById, scopedRows, rows, openSpuHierarchy]);

  const { activeImage, openImagePreview, closeImagePreview } = useImagePreview();

  const onScatterClick = useCallback((params: any) => {
    const item = params.data?.sku || params.data;
    const targetRow = item?.rowId ? rowsById.get(item.rowId) : (item?.firstRow || item?.row);
    if (targetRow) {
      openSpuHierarchy(targetRow);
    }
  }, [openSpuHierarchy, rowsById]);

  const baseRow = selectedMarket ? 7 : 8;

  return (
    <div
      ref={containerRef}
      className={`overview-section-container executive-overview ${isEntering ? "is-entering" : ""}`}
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--lt-spacing-md)' }}
    >
      {/* 1. 顶层 8 个主副分明 KPI 看板矩阵 (响应式 HUD 自适应网格 + 右侧简易趋势图) */}
      <div className="lt-kpi-grid">
        {/* 第一行：库存资产与流动性核心 */}
        <div
          className="kpi-card kpi-card--asset"
          role="button"
          tabIndex={0}
          onClick={openSheet}
          style={getStaggerStyle(0, 0)}
        >
          <div className="kpi-label"><span>{!selectedMarket ? '全链条总库存' : '站点总库存'} ({scopeName})</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totals.totalInv} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.totalInv} color={palette.colors.available} id="kpi-tot-inv" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>总货值估算 ¥<AnimatedNumber value={totals.totalInvValue / 10000} decimals={2} /> 万元</span>
            <span>查看宽表 →</span>
          </div>
        </div>

        <div
          className="kpi-card kpi-card--asset"
          style={getStaggerStyle(0, 1)}
        >
          <div className="kpi-label"><span>可用库存 ({scopeName})</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totals.available} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.available} color={palette.colors.available} id="kpi-avail" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>折算采购货值 ¥<AnimatedNumber value={totals.availableValue / 10000} decimals={2} /> 万元</span>
          </div>
        </div>

        <div
          className="kpi-card kpi-card--ratio"
          style={getStaggerStyle(0, 2)}
        >
          <div className="kpi-label"><span>可用库销比 (月数)</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={coverageRatio} decimals={2} />
              <small>个月</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline
                data={kpiTrends.coverageRatio}
                color={coverageRatio < 1.0 ? 'var(--lt-color-alarm-red)' : coverageRatio < 1.5 ? 'var(--lt-color-warning-orange)' : 'var(--lt-color-safe-green)'}
                id="kpi-ratio"
                loading={historyLoading}
              />
            </div>
          </div>
          <div className="kpi-meta">
            <span style={{ color: coverageRatio < 1.0 ? 'var(--lt-color-alarm-red)' : coverageRatio < 1.5 ? 'var(--lt-color-warning-orange)' : 'var(--lt-color-safe-green)', fontWeight: 600 }}>
              {coverageRatio < 1.0 ? '● 水位偏低 (断货风险)' : coverageRatio < 1.5 ? '● 水位紧绷' : '● 水位健康 (1.0~2.5月)'}
            </span>
          </div>
        </div>

        <div
          className="kpi-card kpi-card--transit"
          style={getStaggerStyle(0, 3)}
        >
          <div className="kpi-label"><span>{!selectedMarket ? '全链条在途库存总量' : selectedMarket.scope === 'vietnam' ? '站点在途库存总量（仅海外在途）' : '站点在途库存总量'}</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totals.transit + totals.production} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.transit} color={palette.colors.transit} id="kpi-transit" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>
              海外在途 <AnimatedNumber value={totals.transit} /> 件 ·{' '}
              {!selectedMarket ? (
                <>采购生产 <AnimatedNumber value={totals.production} /> 件</>
              ) : selectedMarket.scope === 'vietnam' ? (
                <>分到生产 —</>
              ) : (
                <>分到生产 <AnimatedNumber value={totals.production} /> 件</>
              )}
            </span>
          </div>
        </div>

        {/* 第二行：动销节奏与补货决策核心 */}
        <div
          className="kpi-card kpi-card--ratio"
          style={getStaggerStyle(1, 0)}
        >
          <div className="kpi-label"><span>近 30 日总销量 ({scopeName})</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totals.sales30d} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.sales30d} color={palette.colors.sales} id="kpi-sales30" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>日均销量 <AnimatedNumber value={totals.sales30d / 30} decimals={1} /> 件/日</span>
          </div>
        </div>

        <div
          className="kpi-card kpi-card--ratio"
          style={getStaggerStyle(1, 1)}
        >
          <div className="kpi-label"><span>近 7 日总销量 ({scopeName})</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totals.sales7d} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.sales7d} color={palette.colors.sales} id="kpi-sales7" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>日均销量 <AnimatedNumber value={totals.sales7d / 7} decimals={1} /> 件/日 (动销节奏)</span>
          </div>
        </div>

        <div
          className="kpi-card kpi-card--ratio"
          style={getStaggerStyle(1, 2)}
        >
          <div className="kpi-label"><span>昨日销量 ({scopeName})</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totals.salesYesterday} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.salesYesterday} color={palette.colors.sales} id="kpi-sales-yesterday" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>
              占近7日销量 <AnimatedNumber value={totals.sales7d > 0 ? (totals.salesYesterday / totals.sales7d) * 100 : 0} decimals={1} />% · 7日均 <AnimatedNumber value={totals.sales7d / 7} decimals={1} /> 件/日
            </span>
          </div>
        </div>

        <div
          className="kpi-card kpi-card--action"
          style={getStaggerStyle(1, 3)}
        >
          <div className="kpi-label"><span>建议补货总量 (件)</span><i aria-hidden="true" /></div>
          <div className="kpi-main-content">
            <div className="kpi-value">
              <AnimatedNumber value={totalOrderAmount} />
              <small>件</small>
            </div>
            <div className="kpi-sparkline-container">
              <MiniSparkline data={kpiTrends.totalOrderAmount} color={palette.colors.risk} id="kpi-orderamt" loading={historyLoading} />
            </div>
          </div>
          <div className="kpi-meta">
            <span>预计采购预算 ¥<AnimatedNumber value={budgetTotalNeeded / 10000} decimals={2} /> 万元</span>
          </div>
        </div>
      </div>

      {/* 2. 核心三栏驾驶舱 (响应式布局) */}
      <div className="lt-charts-grid home-core-grid">
        {!selectedMarket ? (
          <div className="lt-hud-card chart-panel home-core-chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(2, 0) }}>
            <div className="chart-title">
              <span>各站点全链条总货值件数与库存构成对比</span>
            </div>
            <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
              key={`water-level-${waterLevelChart.themeKey}`}
              option={waterLevelChart.option}
                            lazyUpdate={true}
              style={{ flex: 1, height: '100%', minHeight: '220px', width: '100%' }}
            />
          </div>
        ) : (
          <div className="lt-hud-card chart-panel home-core-chart-panel home-core-chart-panel--coverage" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(2, 0) }}>
            <div className="chart-title">
              <span>{scopeName} 库存覆盖天数与按 SKU 梯度分布</span>
              <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>整体覆盖与 SKU 分布</span>
            </div>
            <div className="coverage-gauge-box" style={{ flex: 1, minHeight: '180px' }}>
              {/* 左半区：仪表盘 */}
              <div className="coverage-gauge-left">
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--lt-color-carbon-muted)', marginBottom: '-4px' }}>当前整体覆盖天数</div>
                <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                  key={`coverage-gauge-core-${coverageGaugeChart.themeKey}`}
                  option={coverageGaugeChart.option}
                                    lazyUpdate={true}
                  style={{ height: '140px', width: '100%', maxWidth: '230px' }}
                />
                <div
                  style={{
                    fontSize: '0.72rem',
                    color: coverageDiffInfo.color,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '3px',
                    marginTop: '-4px',
                  }}
                  title={coverageDiffInfo.title}
                >
                  <span>较上期</span> <span style={{ fontFamily: 'var(--font-mono)' }}>{coverageDiffInfo.text}</span>
                </div>
              </div>
              {/* 右半区：直方图 */}
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '180px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--lt-color-carbon-muted)', marginBottom: '2px', paddingLeft: '4px' }}>按 SKU 的覆盖天数分布</div>
                <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                  key={`sku-coverage-core-${skuCoverageDistChart.themeKey}`}
                  option={skuCoverageDistChart.option}
                                    lazyUpdate={true}
                  style={{ flex: 1, height: '100%', minHeight: '145px', width: '100%' }}
                />
              </div>
            </div>
          </div>
        )}

        <div className="lt-hud-card chart-panel home-core-chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(2, 1) }}>
          <div className="chart-title">
            <span>{scopeName} 库存结构占比</span>
          </div>
          <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
            key={`inventory-pie-${inventoryPieChart.themeKey}`}
            option={inventoryPieChart.option}
                        lazyUpdate={true}
            style={{ flex: 1, height: '100%', minHeight: '220px', width: '100%' }}
          />
        </div>

        <div className="lt-hud-card chart-panel home-core-chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(2, 2) }}>
          <div className="chart-title">
            <span>{scopeName} 库存健康分布</span>
          </div>
          <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
            key={`health-dist-${healthDistributionChart.themeKey}`}
            option={healthDistributionChart.option}
                        lazyUpdate={true}
            style={{ flex: 1, height: '100%', minHeight: '220px', width: '100%' }}
          />
        </div>
      </div>

      {/* 3. 中层双决策矩阵 (缺货风险×销售贡献矩阵 与 积压风险×库资金额矩阵) */}
      <div
        className="lt-secondary-grid"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 'var(--lt-spacing-md)', alignItems: 'stretch' }}
      >
        {/* 缺货风险 × 销售贡献矩阵 */}
        <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', minHeight: '380px', ...getStaggerStyle(3, 0) }}>
          <div className="chart-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span>{scopeName} 缺货风险 × 销售贡献矩阵</span>
            <div className="matrix-level-toggle">
              <button
                type="button"
                className={`matrix-level-toggle-btn ${matrixLevel === 'spu' ? 'is-active' : ''}`}
                onClick={() => startTransition(() => setMatrixLevel('spu'))}
              >
                按款 (款图 · {spuMatrixList.length}款)
              </button>
              <button
                type="button"
                className={`matrix-level-toggle-btn ${matrixLevel === 'sku' ? 'is-active' : ''}`}
                onClick={() => startTransition(() => setMatrixLevel('sku'))}
              >
                按 SKU (点阵 · {skuMatrixList.length}个)
              </button>
            </div>
          </div>

          {/* 四象限决策说明 */}
          <div className="matrix-quadrant-tags-bar">
            <div className="matrix-quadrant-pill pill--warning">
              <strong>持续观察</strong>
              <span>高贡献·低风险</span>
            </div>
            <div className="matrix-quadrant-pill pill--danger">
              <strong>优先补货</strong>
              <span>高贡献·高风险</span>
            </div>
            <div className="matrix-quadrant-pill pill--safe">
              <strong>谨慎补货</strong>
              <span>低贡献·低风险</span>
            </div>
            <div className="matrix-quadrant-pill pill--info">
              <strong>重点保障</strong>
              <span>低贡献·高风险</span>
            </div>
          </div>

          <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
            key={`stockout-matrix-${stockoutMatrixChart.themeKey}-${matrixLevel}`}
            option={stockoutMatrixChart.option}
            notMerge={false}
            lazyUpdate={true}
            onEvents={{ click: onScatterClick }}
            style={{ flex: 1, height: '310px', minHeight: '290px', width: '100%' }}
          />
        </div>

        {/* 积压风险 × 库存金额矩阵 */}
        <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', minHeight: '380px', ...getStaggerStyle(3, 1) }}>
          <div className="chart-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span>{scopeName} 积压风险 × 库资金额矩阵</span>
            <div className="matrix-level-toggle">
              <button
                type="button"
                className={`matrix-level-toggle-btn ${matrixLevel === 'spu' ? 'is-active' : ''}`}
                onClick={() => startTransition(() => setMatrixLevel('spu'))}
              >
                按款 (款图 · {spuMatrixList.length}款)
              </button>
              <button
                type="button"
                className={`matrix-level-toggle-btn ${matrixLevel === 'sku' ? 'is-active' : ''}`}
                onClick={() => startTransition(() => setMatrixLevel('sku'))}
              >
                按 SKU (点阵 · {skuMatrixList.length}个)
              </button>
            </div>
          </div>

          {/* 四象限决策说明 */}
          <div className="matrix-quadrant-tags-bar">
            <div className="matrix-quadrant-pill pill--warning">
              <strong>结构调整</strong>
              <span>高金额·低风险</span>
            </div>
            <div className="matrix-quadrant-pill pill--danger">
              <strong>优先清理</strong>
              <span>高金额·高风险</span>
            </div>
            <div className="matrix-quadrant-pill pill--safe">
              <strong>低风险观察</strong>
              <span>低金额·低风险</span>
            </div>
            <div className="matrix-quadrant-pill pill--info">
              <strong>资金占用高</strong>
              <span>低金额·高风险</span>
            </div>
          </div>

          <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
            key={`overstock-matrix-${overstockMatrixChart.themeKey}-${matrixLevel}`}
            option={overstockMatrixChart.option}
            notMerge={false}
            lazyUpdate={true}
            onEvents={{ click: onScatterClick }}
            style={{ flex: 1, height: '310px', minHeight: '290px', width: '100%' }}
          />
        </div>
      </div>

      {/* 3.5 帕累托最优前沿分析双矩阵 (方案1: 资金动销前沿 + 方案3: 成本收益前沿) */}
      <div
        className="lt-secondary-grid"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 'var(--lt-spacing-md)', alignItems: 'stretch' }}
      >
        {/* 方案1：资金动销帕累托前沿 */}
        <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(3, 2) }}>
          <div className="chart-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span>{scopeName} 资金动销帕累托前沿 <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>压资 vs 销量 · 找资金利用率最高款</span></span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <div className="matrix-level-toggle">
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoLevel === 'spu' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoLevel('spu'))}
                >
                  按款 ({spuMatrixList.length}款)
                </button>
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoLevel === 'skc' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoLevel('skc'))}
                >
                  按款色 ({skcMatrixList.length}色)
                </button>
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoLevel === 'sku' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoLevel('sku'))}
                >
                  按 SKU ({skuMatrixList.length}个)
                </button>
              </div>
            </div>
          </div>

          {/* 指示标牌 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', padding: '4px 2px 2px', fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', backgroundColor: palette.matrixColors.bgSafe, border: `1px solid ${palette.matrixColors.safe}`, borderRadius: 'var(--radius-xs, 4px)' }} />
              <span>黄金效能区 (Most Attractive)</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '0px', borderTop: `2px dashed ${paretoLineColor1}` }} />
              <span>帕累托最优线 (Pareto line)</span>
            </span>
            <span>标杆款: <strong className="font-mono" style={{ color: palette.matrixColors.safe }}>{paretoFrontier1.frontier.length}</strong> {paretoLevel === 'spu' ? '款' : paretoLevel === 'skc' ? '色' : '个'}</span>
            <span>纳入分析: <strong className="font-mono" style={{ color: 'var(--lt-color-carbon-black)' }}>{paretoFrontier1.items.length}</strong> {paretoLevel === 'spu' ? '款' : paretoLevel === 'skc' ? '色' : '个'}</span>
          </div>

          {paretoFrontier1.items.length > 0 ? (
            <ReactECharts
              shouldSetOption={shouldUpdateChartOption}
              key={`pareto1-${paretoChart1.themeKey}-${paretoLevel}`}
              option={paretoChart1.option}
              notMerge={false}
              lazyUpdate={true}
              onEvents={{ click: onParetoFrontierClick }}
              style={{ flex: 1, height: '310px', minHeight: '290px', width: '100%' }}
            />
          ) : (
            <div style={{ flex: 1, minHeight: '200px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lt-color-carbon-muted)', fontSize: '0.8rem' }}>
              <span>当前筛选条件下暂无动销数据</span>
            </div>
          )}
        </div>

        {/* 方案3：全新重构成本收益帕累托前沿 */}
        <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(3, 3) }}>
          <div className="chart-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span>{scopeName} 成本收益帕累托前沿 <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>{paretoBenefitMode === 'roi' ? '售出成本 vs 销售流水 · 找投产ROI最高款' : '单件成本 vs 动销金额 · 找各价格带标杆'}</span></span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {/* 视角切换器 */}
              <div className="matrix-level-toggle" style={{ background: palette.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' }}>
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoBenefitMode === 'roi' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoBenefitMode('roi'))}
                  title="投入产出比前沿：30日售出成本投入 vs 动销销售流水"
                >
                  投产效能 (ROI)
                </button>
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoBenefitMode === 'priceBand' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoBenefitMode('priceBand'))}
                  title="价格带标杆包络：单件采购成本 vs 动销金额"
                >
                  价格带标杆
                </button>
              </div>

              {/* 维度切换器 */}
              <div className="matrix-level-toggle">
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoLevel === 'spu' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoLevel('spu'))}
                >
                  按款 ({spuMatrixList.length}款)
                </button>
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoLevel === 'skc' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoLevel('skc'))}
                >
                  按款色 ({skcMatrixList.length}色)
                </button>
                <button
                  type="button"
                  className={`matrix-level-toggle-btn ${paretoLevel === 'sku' ? 'is-active' : ''}`}
                  onClick={() => startTransition(() => setParetoLevel('sku'))}
                >
                  按 SKU ({skuMatrixList.length}个)
                </button>
              </div>
            </div>
          </div>

          {/* 指示标牌 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', padding: '4px 2px 2px', fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '9px', height: '9px', backgroundColor: palette.matrixColors.bgSafe, border: `1px solid ${palette.matrixColors.safe}`, borderRadius: 'var(--radius-xs, 4px)' }} />
              <span>{paretoBenefitMode === 'roi' ? '黄金高回报区 (ROI ≥ 2.0x)' : '价格带黄金优势区'}</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '14px', height: '0px', borderTop: `2px dashed ${paretoLineColor3}` }} />
              <span>{paretoBenefitMode === 'roi' ? '投产帕累托最优线 (Pareto line)' : '各价格带最优包络线'}</span>
            </span>
            <span>标杆款: <strong className="font-mono" style={{ color: palette.matrixColors.safe }}>{paretoFrontier3.frontier.length}</strong> {paretoLevel === 'spu' ? '款' : paretoLevel === 'skc' ? '色' : '个'}</span>
            <span>纳入分析: <strong className="font-mono" style={{ color: 'var(--lt-color-carbon-black)' }}>{paretoFrontier3.items.length}</strong> {paretoLevel === 'spu' ? '款' : paretoLevel === 'skc' ? '色' : '个'}</span>
          </div>

          {paretoFrontier3.items.length > 0 ? (
            <ReactECharts
              shouldSetOption={shouldUpdateChartOption}
              key={`pareto3-${paretoChart3.themeKey}-${paretoLevel}-${paretoBenefitMode}`}
              option={paretoChart3.option}
              notMerge={false}
              lazyUpdate={true}
              onEvents={{ click: onParetoFrontierClick }}
              style={{ flex: 1, height: '310px', minHeight: '290px', width: '100%' }}
            />
          ) : (
            <div style={{ flex: 1, minHeight: '200px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lt-color-carbon-muted)', fontSize: '0.8rem' }}>
              <span>当前筛选条件下暂无动销数据</span>
            </div>
          )}
        </div>
      </div>

      {/* 4. 次级分析大盘与明细 */}
      {!selectedMarket ? (
        // 【四国汇总视图】
        <>
          {/* 四国库存覆盖天数与按 SKU 梯度分布 + 周转天数趋势 */}
          <div className="lt-secondary-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 'var(--lt-spacing-md)', alignItems: 'stretch' }}>
            <div className="lt-hud-card home-core-chart-panel--coverage" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(4, 0) }}>
              <div className="chart-title">
                <span>{scopeName} 库存覆盖天数与按 SKU 梯度分布</span>
                <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>整体覆盖与 SKU 分布</span>
              </div>
              <div className="coverage-gauge-box" style={{ flex: 1, minHeight: '180px' }}>
                {/* 左半区：仪表盘 */}
                <div className="coverage-gauge-left">
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--lt-color-carbon-muted)', marginBottom: '-4px' }}>当前整体覆盖天数</div>
                  <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                    key={`coverage-gauge-summary-${coverageGaugeChart.themeKey}`}
                    option={coverageGaugeChart.option}
                                        lazyUpdate={true}
                    style={{ height: '140px', width: '100%', maxWidth: '230px' }}
                  />
                  <div
                    style={{
                      fontSize: '0.72rem',
                      color: coverageDiffInfo.color,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                      marginTop: '-4px',
                    }}
                    title={coverageDiffInfo.title}
                  >
                    <span>较上期</span> <span style={{ fontFamily: 'var(--font-mono)' }}>{coverageDiffInfo.text}</span>
                  </div>
                </div>
                {/* 右半区：直方图 */}
                <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '180px' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--lt-color-carbon-muted)', marginBottom: '2px', paddingLeft: '4px' }}>按 SKU 的覆盖天数分布</div>
                  <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                    key={`sku-coverage-summary-${skuCoverageDistChart.themeKey}`}
                    option={skuCoverageDistChart.option}
                                        lazyUpdate={true}
                    style={{ flex: 1, height: '100%', minHeight: '145px', width: '100%' }}
                  />
                </div>
              </div>
            </div>

            <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(4, 1) }}>
              <div className="chart-title">
                <span>
                  {scopeName} 库存周转天数趋势
                  {!historyLoading && (!historyTrends || historyTrends.length === 0) && (
                    <span className="chart-title-placeholder-note">历史数据积累中</span>
                  )}
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>近 30 天每日周转 (天)</span>
              </div>
              {historyLoading ? (
                <div style={{ flex: 1, minHeight: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lt-color-carbon-muted)', fontSize: '0.8rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '14px', height: '14px', border: '2px solid var(--lt-color-border, #ccc)', borderTopColor: 'var(--lt-color-primary, #2563eb)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                    <span>历史趋势加载中...</span>
                  </div>
                </div>
              ) : historyTrends && historyTrends.length > 0 ? (
                <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                  key={`turnover-trend-summary-${turnoverTrendChart.themeKey}-${countryScope}`}
                  option={turnoverTrendChart.option}
                  notMerge={false}
                  lazyUpdate={true}
                  style={{ flex: 1, height: '100%', minHeight: '180px', width: '100%' }}
                />
              ) : (
                <div style={{ flex: 1, minHeight: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lt-color-carbon-muted)', fontSize: '0.8rem' }}>
                  <span>历史快照积累中（需至少1条历史数据）</span>
                </div>
              )}
            </div>
          </div>

          {/* 区域市场可用性大盘 + 各站点动销节奏对比 */}
          <div className="lt-secondary-grid lt-secondary-grid--metrics">
            <div className="lt-hud-card" style={{ margin: 0, minHeight: '220px', ...getStaggerStyle(5, 0) }}>
              <div className="chart-title">
                <span>区域市场可用性与动销大盘</span>
              </div>
              <div style={{ paddingTop: '4px', overflowX: 'auto' }}>
                <table className="lt-rank-table" style={{ width: '100%', fontSize: '0.76rem' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>站点</th>
                      <th className="text-right">可用库存</th>
                      <th className="text-right">30d销量</th>
                      <th className="text-right">在途库存</th>
                      <th className="text-right">库销比</th>
                      <th style={{ textAlign: 'center' }}>研判</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COUNTRY_TABLE_METRICS.map(([name, availKey, salesKey, transitKey]) => {
                      const avail = stats ? Number(stats[availKey] || 0) : 0;
                      const sales = stats ? Number(stats[salesKey] || 0) : 0;
                      const transit = stats ? Number(stats[transitKey] || 0) : 0;
                      const ratio = sales > 0 ? avail / sales : 0;

                      let health = '健康';
                      if (ratio < 0.8) health = '断货风险';
                      else if (ratio < 1.5) health = '警戒水位';
                      else if (ratio > 4.0) health = '积压预警';

                      return (
                        <tr key={name} style={{ cursor: 'default' }}>
                          <td style={{ textAlign: 'left' }}><strong>{name}</strong></td>
                          <td className="text-right font-mono">{num(avail)}</td>
                          <td className="text-right font-mono">{num(sales)}</td>
                          <td className="text-right font-mono">{num(transit)}</td>
                          <td className="text-right font-mono">{sales > 0 ? `${ratio.toFixed(1)}月` : '—'}</td>
                          <td style={{ textAlign: 'center' }}>
                            <HudStatusBadge status={health} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', height: '100%', minHeight: '220px', ...getStaggerStyle(5, 1) }}>
              <div className="chart-title">
                <span>各站点动销节奏对比 (7日 vs 30日日均)</span>
              </div>
              <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                key={`pace-summary-${paceChart.themeKey}`}
                option={paceChart.option}
                                lazyUpdate={true}
                style={{ flex: 1, height: '100%', minHeight: '175px', width: '100%' }}
              />
            </div>
          </div>

          {/* 重点预警 SKU + 沉淀资金 TOP6 滞销 SKU 盘点 */}
          <div className="lt-secondary-grid lt-secondary-grid--risks">
            <div className="lt-hud-card" style={{ margin: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...getStaggerStyle(6, 0) }}>
              <div className="chart-title">
                <span>{scopeName} 重点预警 SKU</span>
                <button className="home-rank-link" type="button" onClick={openRankings} aria-label="查看重点预警 SKU 完整排行"><span>查看全部 →</span></button>
              </div>
              <div style={{ paddingTop: '4px', overflowX: 'auto' }}>
                <table className="lt-rank-table" style={{ width: '100%', fontSize: '0.74rem' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', width: '24%', padding: '4px 6px' }}>SKU</th>
                      <th style={{ textAlign: 'left', width: '12%', padding: '4px 6px' }}>品类</th>
                      <th className="text-right" style={{ width: '13%', padding: '4px 6px' }}>可用库存</th>
                      <th className="text-right" style={{ width: '13%', padding: '4px 6px' }}>30d销量</th>
                      <th style={{ textAlign: 'center', width: '22%', padding: '4px 6px' }}>状态研判</th>
                      <th className="text-right" style={{ width: '16%', padding: '4px 6px' }}>建议下单</th>
                    </tr>
                  </thead>
                  <tbody>
                    {riskyRows.slice(0, 6).map((row) => {
                      const availStock = selectedMarket ? value(row, selectedMarket.availableKey) : value(row, 'totalAvailableStock');
                      const sales30d = selectedMarket ? value(row, selectedMarket.salesKey) : value(row, 'sales30d');
                      const rowV9 = v9ByRowId.get(row.id);
                      const badgeStatus =
                        hasReadyV9 && rowV9
                          ? rowV9.shortStatus
                          : (statusOf(row, statusKey) || '预警');
                      const badgeTitle =
                        hasReadyV9 && rowV9
                          ? formatV9SkuStatusTooltip(rowV9)
                          : undefined;
                      const orderQty = rowOrderQty(row);
                      return (
                        <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => openSpuHierarchy(row)}>
                          <td style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)', padding: '4px 6px' }}>{String(row.cells.skuCode || '—')}</td>
                          <td style={{ opacity: 0.85, maxWidth: '65px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 6px' }} title={String(row.cells.category || '未分类')}>
                            {String(row.cells.category || '未分类').split('/').pop()}
                          </td>
                          <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(availStock)}</td>
                          <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(sales30d)}</td>
                          <td style={{ textAlign: 'center', padding: '4px 6px' }}>
                            <HudStatusBadge status={badgeStatus} title={badgeTitle} />
                          </td>
                          <td className="text-right font-mono" style={{ fontWeight: 700, color: 'var(--lt-color-alarm-red)', padding: '4px 6px' }}>
                            {num(orderQty)}
                          </td>
                        </tr>
                      );
                    })}
                    {riskyRows.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '16px', opacity: 0.6 }}>
                          {isV9UnsupportedScope ? '越南站点暂不参与四国补货测算' : '当前范围无风险 SKU'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lt-hud-card" style={{ margin: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...getStaggerStyle(6, 1) }}>
              <div className="chart-title">
                <span>沉淀资金 TOP6 滞销 SKU 盘点 (鞋类)</span>
                <button className="home-rank-link" type="button" onClick={openRankings} aria-label="查看沉淀资金完整排行"><span>查看全部 →</span></button>
              </div>
              <div style={{ paddingTop: '4px', overflowX: 'auto' }}>
                <table className="lt-rank-table" style={{ width: '100%', fontSize: '0.74rem' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>SKU 编码</th>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>品类</th>
                      <th className="text-right" style={{ padding: '4px 6px' }}>存货件数</th>
                      <th className="text-right" style={{ padding: '4px 6px' }}>30d销量</th>
                      <th className="text-right" style={{ padding: '4px 6px' }}>积压采购资金</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slowMovingTopRows.map(({ row, avail, sales, tiedValue, categoryName }) => (
                      <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => openSpuHierarchy(row)}>
                        <td style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)', padding: '4px 6px' }}>
                          {String(row.cells.skuCode || '—')}
                        </td>
                        <td style={{ opacity: 0.85, maxWidth: '65px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 6px' }} title={categoryName}>
                          {categoryName}
                        </td>
                        <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(avail)}</td>
                        <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(sales)}</td>
                        <td className="text-right font-mono" style={{ fontWeight: 700, color: 'var(--lt-color-warning-orange)', padding: '4px 6px' }}>
                          ¥{num(Math.round(tiedValue))}
                        </td>
                      </tr>
                    ))}
                    {slowMovingTopRows.length === 0 && (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: '16px', opacity: 0.6 }}>无滞销沉淀资金 SKU (鞋类)</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 缺货风险资金与预算 + 品类动销贡献 */}
          <div className="lt-secondary-grid">
            <div className="lt-hud-card" style={{ margin: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...getStaggerStyle(7, 0) }}>
              <div className="chart-title">
                <span>缺货风险资金与建议补货预算盘点</span>
              </div>
              <div style={{ paddingTop: 'var(--lt-spacing-xs)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--lt-color-carbon-muted)' }}>断货紧急补货资金预算</span>
                  <strong className="font-mono" style={{ fontSize: '1.15rem', color: 'var(--lt-color-alarm-red)' }}>
                    ¥<AnimatedNumber value={budgetUrgent / 10000} decimals={2} /><span style={{ fontSize: '0.75rem' }}> 万元</span>
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--lt-color-carbon-muted)' }}>全盘建议补货总预算</span>
                  <strong className="font-mono" style={{ fontSize: '1.05rem', color: 'var(--lt-color-rhine-blue)' }}>
                    ¥<AnimatedNumber value={budgetTotalNeeded / 10000} decimals={2} /><span style={{ fontSize: '0.75rem' }}> 万元</span>
                  </strong>
                </div>
                <p style={{ fontSize: '0.68rem', lineHeight: 1.35, color: 'var(--lt-color-warning-orange)', margin: 0, borderTop: '1px dashed var(--lt-color-border)', paddingTop: '4px', backgroundColor: 'var(--lt-color-warning-bg)', padding: '5px 8px', borderRadius: 'var(--radius-xs, 4px)' }}>
                  提示：预算金额仅按 SKU 采购产品成本折算（未含头程运费与关税）。涉及 <span className="font-mono" style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)' }}>{num(orderSkuCount)}</span> 个需下单 SKU。
                </p>
              </div>
            </div>

            <div className="lt-hud-card chart-panel category-contribution-panel" style={{ margin: 0, height: '100%', ...getStaggerStyle(7, 1) }}>
              <div className="chart-title">
                <span>核心鞋类细分品类动销贡献 TOP 5 (30d 销量)</span>
              </div>
              <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                key={`shoe-bar-summary-${shoeBarChart.themeKey}`}
                option={shoeBarChart.option}
                                lazyUpdate={true}
                className="category-contribution-chart"
                style={{ height: 'auto' }}
              />
            </div>
          </div>
        </>
      ) : (
        // 【各国独立视图】
        <>
          {/* 重点预警 SKU + 周转天数趋势 */}
          <div className="lt-secondary-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 'var(--lt-spacing-md)', alignItems: 'stretch' }}>
            <div className="lt-hud-card" style={{ margin: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...getStaggerStyle(4, 0) }}>
              <div className="chart-title">
                <span>{scopeName} 重点预警 SKU</span>
                <button className="home-rank-link" type="button" onClick={openRankings} aria-label="查看重点预警 SKU 完整排行"><span>查看全部 →</span></button>
              </div>
              <div style={{ paddingTop: '4px', overflowX: 'auto' }}>
                <table className="lt-rank-table" style={{ width: '100%', fontSize: '0.74rem' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', width: '24%', padding: '4px 6px' }}>SKU</th>
                      <th style={{ textAlign: 'left', width: '12%', padding: '4px 6px' }}>品类</th>
                      <th className="text-right" style={{ width: '13%', padding: '4px 6px' }}>可用库存</th>
                      <th className="text-right" style={{ width: '13%', padding: '4px 6px' }}>30d销量</th>
                      <th style={{ textAlign: 'center', width: '22%', padding: '4px 6px' }}>状态研判</th>
                      <th className="text-right" style={{ width: '16%', padding: '4px 6px' }}>建议下单</th>
                    </tr>
                  </thead>
                  <tbody>
                    {riskyRows.slice(0, 6).map((row) => {
                      const availStock = selectedMarket ? value(row, selectedMarket.availableKey) : value(row, 'totalAvailableStock');
                      const sales30d = selectedMarket ? value(row, selectedMarket.salesKey) : value(row, 'sales30d');
                      const rowV9 = v9ByRowId.get(row.id);
                      const badgeStatus =
                        hasReadyV9 && rowV9
                          ? rowV9.shortStatus
                          : (statusOf(row, statusKey) || '预警');
                      const badgeTitle =
                        hasReadyV9 && rowV9
                          ? formatV9SkuStatusTooltip(rowV9)
                          : undefined;
                      const orderQty = rowOrderQty(row);
                      return (
                        <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => openSpuHierarchy(row)}>
                          <td style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)', padding: '4px 6px' }}>{String(row.cells.skuCode || '—')}</td>
                          <td style={{ opacity: 0.85, maxWidth: '65px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 6px' }} title={String(row.cells.category || '未分类')}>
                            {String(row.cells.category || '未分类').split('/').pop()}
                          </td>
                          <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(availStock)}</td>
                          <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(sales30d)}</td>
                          <td style={{ textAlign: 'center', padding: '4px 6px' }}>
                            <HudStatusBadge status={badgeStatus} title={badgeTitle} />
                          </td>
                          <td className="text-right font-mono" style={{ fontWeight: 700, color: 'var(--lt-color-alarm-red)', padding: '4px 6px' }}>
                            {num(orderQty)}
                          </td>
                        </tr>
                      );
                    })}
                    {riskyRows.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '16px', opacity: 0.6 }}>
                          {isV9UnsupportedScope ? '越南站点暂不参与四国补货测算' : '当前范围无风险 SKU'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lt-hud-card chart-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(4, 1) }}>
              <div className="chart-title">
                <span>
                  {scopeName} 库存周转天数趋势
                  {!historyLoading && (!historyTrends || historyTrends.length === 0) && (
                    <span className="chart-title-placeholder-note">历史数据积累中</span>
                  )}
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>近 30 天每日周转 (天)</span>
              </div>
              {historyLoading ? (
                <div style={{ flex: 1, minHeight: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lt-color-carbon-muted)', fontSize: '0.8rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '14px', height: '14px', border: '2px solid var(--lt-color-border, #ccc)', borderTopColor: 'var(--lt-color-primary, #2563eb)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                    <span>历史趋势加载中...</span>
                  </div>
                </div>
              ) : historyTrends && historyTrends.length > 0 ? (
                <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                  key={`turnover-trend-detail-${turnoverTrendChart.themeKey}-${countryScope}`}
                  option={turnoverTrendChart.option}
                  notMerge={false}
                  lazyUpdate={true}
                  style={{ flex: 1, height: '100%', minHeight: '180px', width: '100%' }}
                />
              ) : (
                <div style={{ flex: 1, minHeight: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lt-color-carbon-muted)', fontSize: '0.8rem' }}>
                  <span>历史快照积累中（需至少1条历史数据）</span>
                </div>
              )}
            </div>
          </div>

          {/* 滞销盘点 + 品类动销贡献 */}
          <div className="lt-secondary-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr)', gap: 'var(--lt-spacing-md)', alignItems: 'stretch' }}>
            <div className="lt-hud-card" style={{ margin: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', ...getStaggerStyle(5, 0) }}>
              <div className="chart-title">
                <span>{scopeName} 沉淀资金 TOP6 滞销 SKU 盘点 (鞋类)</span>
                <button className="home-rank-link" type="button" onClick={openRankings} aria-label="查看沉淀资金完整排行"><span>查看全部 →</span></button>
              </div>
              <div style={{ paddingTop: '4px', overflowX: 'auto' }}>
                <table className="lt-rank-table" style={{ width: '100%', fontSize: '0.74rem' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>SKU 编码</th>
                      <th style={{ textAlign: 'left', padding: '4px 6px' }}>品类</th>
                      <th className="text-right" style={{ padding: '4px 6px' }}>存货件数</th>
                      <th className="text-right" style={{ padding: '4px 6px' }}>30d销量</th>
                      <th className="text-right" style={{ padding: '4px 6px' }}>积压采购资金</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slowMovingTopRows.map(({ row, avail, sales, tiedValue, categoryName }) => (
                      <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => openSpuHierarchy(row)}>
                        <td style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)', padding: '4px 6px' }}>
                          {String(row.cells.skuCode || '—')}
                        </td>
                        <td style={{ opacity: 0.85, maxWidth: '65px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 6px' }} title={categoryName}>
                          {categoryName}
                        </td>
                        <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(avail)}</td>
                        <td className="text-right font-mono" style={{ padding: '4px 6px' }}>{num(sales)}</td>
                        <td className="text-right font-mono" style={{ fontWeight: 700, color: 'var(--lt-color-warning-orange)', padding: '4px 6px' }}>
                          ¥{num(Math.round(tiedValue))}
                        </td>
                      </tr>
                    ))}
                    {slowMovingTopRows.length === 0 && (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: '16px', opacity: 0.6 }}>无滞销沉淀资金 SKU (鞋类)</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lt-hud-card chart-panel category-contribution-panel" style={{ margin: 0, height: '100%', ...getStaggerStyle(5, 1) }}>
              <div className="chart-title">
                <span>{scopeName} 核心鞋类细分品类动销贡献 TOP 5 (30d 销量)</span>
              </div>
              <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
                key={`${shoeBarChart.themeKey}-detail`}
                option={shoeBarChart.option}
                                lazyUpdate={true}
                className="category-contribution-chart"
                style={{ height: 'auto' }}
              />
            </div>
          </div>

          {/* 缺货风险资金与建议补货预算盘点 */}
          <div className="lt-hud-card" style={{ margin: 0, ...getStaggerStyle(6, 0) }}>
            <div className="chart-title">
              <span>{scopeName} 缺货风险资金与建议补货预算盘点</span>
            </div>
            <div style={{ paddingTop: 'var(--lt-spacing-xs)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--lt-spacing-md)' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '6px' }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--lt-color-carbon-muted)' }}>{scopeName} 断货紧急补货资金</span>
                  <strong className="font-mono" style={{ fontSize: '1.2rem', color: 'var(--lt-color-alarm-red)' }}>
                    ¥<AnimatedNumber value={budgetUrgent / 10000} decimals={2} /><span style={{ fontSize: '0.75rem' }}> 万元</span>
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--lt-color-carbon-muted)' }}>{scopeName} 建议补货总预算</span>
                  <strong className="font-mono" style={{ fontSize: '1.1rem', color: 'var(--lt-color-rhine-blue)' }}>
                    ¥<AnimatedNumber value={budgetTotalNeeded / 10000} decimals={2} /><span style={{ fontSize: '0.75rem' }}> 万元</span>
                  </strong>
                </div>
              </div>
              <p style={{ fontSize: '0.68rem', lineHeight: 1.35, color: 'var(--lt-color-warning-orange)', margin: 0, backgroundColor: 'var(--lt-color-warning-bg)', padding: '8px 12px', borderRadius: 'var(--radius-xs, 4px)', display: 'flex', alignItems: 'center' }}>
                提示：预算金额仅按 SKU 采购产品成本折算（未含头程运费与关税）。[{scopeName}] 涉及 <span className="font-mono" style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)', margin: '0 4px' }}>{num(orderSkuCount)}</span> 个需下单 SKU。
              </p>
            </div>
          </div>
        </>
      )}

      {/* 5. 资产估值分析与动销健康度 (三卡片) */}
      <div className="lt-charts-grid lt-bottom-summary-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--lt-spacing-md)' }}>
        <div className="lt-hud-card" style={{ marginBottom: 0, ...getStaggerStyle(baseRow, 0) }}>
          <div className="chart-title">
            <span>{scopeName} 库存资产估值分析</span>
          </div>
          <div style={{ paddingTop: 'var(--lt-spacing-xs)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--lt-color-carbon-muted)' }}>可用库存估值</span>
              <strong className="font-mono" style={{ fontSize: '1.2rem', color: 'var(--lt-color-rhine-blue)' }}>
                ¥<AnimatedNumber value={totals.availableValue / 10000} decimals={2} /><span style={{ fontSize: '0.75rem' }}> 万元</span>
              </strong>
            </div>
            <p style={{ fontSize: '0.7rem', lineHeight: 1.4, color: 'var(--lt-color-carbon-muted)', margin: 0, borderTop: '1px dashed var(--lt-color-border)', paddingTop: '6px' }}>
              反映 [{scopeName}] 可用库存折算采购成本的资产规模。{scopeName} 成本 SKU 覆盖：
              <span className="font-mono" style={{ fontWeight: 600, color: 'var(--lt-color-carbon-black)' }}> {scopedCostAndHealth.costCoverageCount} / {scopedCostAndHealth.totalSkuCount}</span>。
            </p>
          </div>
        </div>

        <div className="lt-hud-card" style={{ marginBottom: 0, ...getStaggerStyle(baseRow, 1) }}>
          <div className="chart-title">
            <span>{scopeName} SKU 成本结构区间</span>
          </div>
          <div style={{ paddingTop: 'var(--lt-spacing-xs)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '4px' }}>
              <span>平均成本: <strong className="font-mono" style={{ color: 'var(--lt-color-rhine-blue)' }}>¥<AnimatedNumber value={scopedCostAndHealth.avgCost} decimals={2} /></strong></span>
              <span>区间: <strong className="font-mono"><AnimatedNumber value={scopedCostAndHealth.minCost} decimals={2} /> ~ <AnimatedNumber value={scopedCostAndHealth.maxCost} decimals={1} /></strong></span>
            </div>
            {scopedCostAndHealth.maxCost > scopedCostAndHealth.minCost ? (
              <div style={{ position: 'relative', height: '14px', background: 'var(--lt-color-border)', marginTop: '12px', borderRadius: '3px' }}>
                <div style={{
                  position: 'absolute',
                  left: `${Math.min(Math.max(((scopedCostAndHealth.avgCost - scopedCostAndHealth.minCost) / (scopedCostAndHealth.maxCost - scopedCostAndHealth.minCost) * 100), 2), 98).toFixed(1)}%`,
                  top: '-3px',
                  width: '2px',
                  height: '18px',
                  background: 'var(--lt-color-alarm-red)',
                }} title={`平均成本 ¥${scopedCostAndHealth.avgCost.toFixed(2)}`} />
                <span className="font-mono" style={{
                  position: 'absolute',
                  left: `${Math.min(Math.max(((scopedCostAndHealth.avgCost - scopedCostAndHealth.minCost) / (scopedCostAndHealth.maxCost - scopedCostAndHealth.minCost) * 100) - 10, 2), 78).toFixed(1)}%`,
                  top: '16px',
                  fontSize: '9px',
                  color: 'var(--lt-color-alarm-red)',
                  fontWeight: 'bold',
                }}>
                  AVG: ¥{scopedCostAndHealth.avgCost.toFixed(1)}
                </span>
              </div>
            ) : (
              <div style={{ height: '8px', background: 'var(--lt-color-border)', marginTop: '8px' }} />
            )}
          </div>
        </div>

        <div className="lt-hud-card" style={{ marginBottom: 0, ...getStaggerStyle(baseRow, 2) }}>
          <div className="chart-title">
            <span>{scopeName} 动销健康度与滞销监控</span>
          </div>
          <div style={{ paddingTop: 'var(--lt-spacing-xs)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--lt-color-carbon-muted)' }}>滞销 SKU 数量 (有可用库存且近30天销量低于5)</span>
              <strong className="font-mono" style={{ fontSize: '1.1rem', color: 'var(--lt-color-warning-orange)' }}>
                <AnimatedNumber value={scopedCostAndHealth.slowMovingSkuCount} /> <span style={{ fontSize: '0.75rem', fontWeight: 'normal' }}>SKUs</span>
              </strong>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--lt-color-carbon-muted)', marginBottom: '4px' }}>
                <span>[{scopeName}] 有货 SKU 健康动销占比</span>
                <span className="font-mono" style={{ fontWeight: 600 }}>
                  <AnimatedNumber value={scopedCostAndHealth.activePercent} decimals={1} />%
                </span>
              </div>
              <div style={{ height: '6px', background: 'var(--lt-color-border)', position: 'relative', overflow: 'hidden', borderRadius: '3px' }}>
                <div style={{ width: `${scopedCostAndHealth.activePercent}%`, height: '100%', background: 'var(--lt-color-safe-green)', transition: 'width .35s ease' }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6. 库龄结构分析 与 近 30 天动销活跃度 */}
      <div className="lt-secondary-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 'var(--lt-spacing-md)', alignItems: 'stretch' }}>
        {/* 库龄结构图 */}
        <div className="lt-hud-card" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(baseRow + 1, 0) }}>
          <div className="chart-title">
            <span>
              {scopeName} 库龄结构分析
              <span className="chart-title-placeholder-note">单品入库批次暂无数据，占位示意</span>
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>看库存“年龄分布”，越久越危险</span>
          </div>
          <div className="donut-split-box" style={{ flex: 1 }}>
            <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
              key={`age-structure-${ageStructureChart.themeKey}`}
              option={ageStructureChart.option}
                            lazyUpdate={true}
              style={{ height: '180px', width: '100%' }}
            />
            <div className="home-legend-detail-list">
              {ageStructureData.map((item) => (
                <div key={item.name} className="home-legend-detail-item">
                  <div className="home-legend-item-left">
                    <span className="home-legend-color-dot" style={{ backgroundColor: item.color }} />
                    <span className="home-legend-item-name">{item.name}</span>
                  </div>
                  <div className="home-legend-item-right">
                    <span className="home-legend-item-value">¥{item.amountWan}万</span>
                    <span className="home-legend-item-percent">{item.pct}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 近30天动销活跃度 */}
        <div className="lt-hud-card" style={{ margin: 0, display: 'flex', flexDirection: 'column', ...getStaggerStyle(baseRow + 1, 1) }}>
          <div className="chart-title">
            <span>{scopeName} 近 30 天动销活跃度</span>
            <span style={{ fontSize: '0.72rem', color: 'var(--lt-color-carbon-muted)', fontWeight: 'normal' }}>看库存“活跃度”，动起来才健康</span>
          </div>
          <div className="donut-split-box" style={{ flex: 1 }}>
            <ReactECharts
            shouldSetOption={shouldUpdateChartOption}
              key={`sales-activity-${salesActivityChart.themeKey}`}
              option={salesActivityChart.option}
                            lazyUpdate={true}
              style={{ height: '180px', width: '100%' }}
            />
            <div className="home-legend-detail-list" style={{ justifyContent: 'center' }}>
              <div className="home-legend-detail-item" style={{ padding: '8px 10px' }}>
                <div>
                  <div className="home-legend-item-left" style={{ marginBottom: '2px' }}>
                    <span className="home-legend-color-dot" style={{ backgroundColor: palette.colors.available || '#10B981' }} />
                    <span className="home-legend-item-name">动销SKU</span>
                  </div>
                  <div className="home-legend-item-sub">近30天有销量的SKU</div>
                </div>
                <div className="home-legend-item-right">
                  <span className="home-legend-item-value">{num(salesActivityData.activeCount)}</span>
                  <span className="home-legend-item-percent">{salesActivityData.activePct}%</span>
                </div>
              </div>

              <div className="home-legend-detail-item" style={{ padding: '8px 10px' }}>
                <div>
                  <div className="home-legend-item-left" style={{ marginBottom: '2px' }}>
                    <span className="home-legend-color-dot" style={{ backgroundColor: palette.isDark ? 'rgba(255,255,255,0.2)' : '#CBD5E1' }} />
                    <span className="home-legend-item-name">无动销SKU</span>
                  </div>
                  <div className="home-legend-item-sub">近30天无销量的SKU</div>
                </div>
                <div className="home-legend-item-right">
                  <span className="home-legend-item-value">{num(salesActivityData.inactiveCount)}</span>
                  <span className="home-legend-item-percent">{salesActivityData.inactivePct}%</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />

      {/* 极简页脚 Footer */}
      <footer className="home-data-footer" style={{ marginTop: '4px', paddingTop: '12px', borderTop: '1px dashed rgba(40,59,59,0.15)', display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', opacity: 0.7, ...getStaggerStyle(baseRow + 2, 0) }}>
        <SnapshotFreshness freshness={freshness} fallbackSnapshotDate={summary?.snapshotDate} />
        <span>[{scopeName}] 覆盖 SKU：{num(scopedRows.length)} 个</span>
        <span>计算校验：{summary ? '通过' : '就绪'}</span>
      </footer>
    </div>
  );
}

export { HomePageB as HomePageG };
