import { useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { EChartsOption, TooltipComponentFormatterCallbackParams } from 'echarts';
import { addV9Days } from '@shared/daily-inventory-semantics';
import type {
  FourCountryReplenishmentBoardArrival,
  FourCountryReplenishmentInventoryBand,
} from '@shared/four-country-replenishment-board';
import { DashboardECharts } from '@/components/ui/DashboardECharts';
import { useDashboardChartTheme, useDashboardPalette } from '@/hooks/use-dashboard-chart-theme';
import { formatBoardNumber } from './format-board-number';
import type { DualTrackInventoryChartProps, FourCountryReplenishmentTrackMode } from './types';

export type { DualTrackInventoryChartProps } from './types';

const BAND_NAMES: Record<FourCountryReplenishmentInventoryBand, string> = {
  safe: '库存充足',
  warning: '告急（不足30天）',
  out: '断货',
  unknown: '不参与 / 无销量不可判',
};

export function fourCountryReplenishmentInventoryTooltip(
  date: string,
  quantity: number,
  band: FourCountryReplenishmentInventoryBand,
  arrivals: FourCountryReplenishmentBoardArrival[],
  rhythm?: { quantity?: number; band?: FourCountryReplenishmentInventoryBand },
): string {
  const supply = arrivals
    .filter((event) => event.date === date)
    .map(
      (event) =>
        `${event.source === 'transit' ? '在途到仓' : '生产分货到仓'}：+${formatBoardNumber(event.quantity, 1)} 双`,
    );
  const lines = [
    date,
    `真实动销日末库存：${formatBoardNumber(quantity, 1)} 双（${BAND_NAMES[band]}）`,
  ];
  if (rhythm && rhythm.quantity !== undefined && Number.isFinite(rhythm.quantity)) {
    const rBand = rhythm.band ? `（${BAND_NAMES[rhythm.band]}）` : '';
    lines.push(`补货节奏日末库存：${formatBoardNumber(rhythm.quantity, 1)} 双${rBand}`);
  }
  return [...lines, ...supply].join('<br/>');
}

export function fourCountryReplenishmentBandSegments(
  bands: readonly FourCountryReplenishmentInventoryBand[],
): Array<{ band: FourCountryReplenishmentInventoryBand; start: number; end: number }> {
  const segments: Array<{ band: FourCountryReplenishmentInventoryBand; start: number; end: number }> = [];
  bands.forEach((band, index) => {
    const previous = segments.at(-1);
    if (previous?.band === band) previous.end = index;
    else segments.push({ band, start: index, end: index });
  });
  return segments;
}

export function InventoryBandStrip({
  bands,
  baseDate,
  compact = false,
}: {
  bands: readonly FourCountryReplenishmentInventoryBand[];
  baseDate: string;
  compact?: boolean;
}) {
  const segments = useMemo(() => fourCountryReplenishmentBandSegments(bands), [bands]);
  return (
    <div className="four-country-replenishment-strip-wrap">
      <div className="four-country-replenishment-strip" aria-label="库存时间状态条">
        {segments.map((segment) => (
          <span
            key={segment.start}
            data-band={segment.band}
            style={{ flexGrow: segment.end - segment.start + 1 }}
            title={`${addV9Days(baseDate, segment.start)} 至 ${addV9Days(baseDate, segment.end)} · ${BAND_NAMES[segment.band]}`}
          />
        ))}
      </div>
      {!compact && (
        <div className="four-country-replenishment-strip-labels">
          <span>{baseDate}</span>
          <span>
            {bands.every((band) => band === 'unknown')
              ? '无有效消耗，不判库存充足'
              : `池内断货 ${bands.filter((band) => band === 'out').length} 天`}
          </span>
          <span>{addV9Days(baseDate, Math.max(0, bands.length - 1))}</span>
        </div>
      )}
    </div>
  );
}

const TRACK_MODES: ReadonlyArray<readonly [FourCountryReplenishmentTrackMode, string]> = [
  ['dual', '双轨对照'],
  ['real', '仅真实动销'],
  ['rhythm', '仅补货节奏'],
];

/**
 * V10 双轨库存模拟图（导出共享，供主看板与 Wave 3 SKU 决策坞统一复用）。
 * - 真实动销轨（实线 + 安全/告急/断货分段染色 + 断货底影）
 * - 补货节奏轨（虚线，消费 useDashboardPalette().rhythmTrack 语义色槽）
 * - 历史单轨快照（hasDualTrack=false）自动降级为单轨并展示温和说明
 */
export function DualTrackInventoryChart({
  baseDate,
  stock,
  bands,
  rhythmStock,
  rhythmBands,
  hasDualTrack = false,
  rhythmTrackLabel,
  targetTooLow = false,
  arrivals,
  firstStockoutDate,
  rhythmStockoutDate = null,
  realDaily,
  rhythmDaily,
  rhythmIdentical = false,
  pooled,
  includesEliminated = false,
  active = true,
  label,
  highlightedArrivalDate = null,
  compact = false,
  defaultMode,
  mode: controlledMode,
  onModeChange,
  height,
  className,
}: DualTrackInventoryChartProps) {
  const palette = useDashboardPalette();
  const reducedMotion = useReducedMotion();
  const canShowDual = Boolean(hasDualTrack && rhythmStock && rhythmStock.length > 0);
  const tracksIdentical = useMemo(() => {
    if (!canShowDual || !rhythmStock) return false;
    if (rhythmIdentical) return true;
    if (rhythmStock.length !== stock.length) return false;
    const stocksMatch = stock.every((val, idx) => Math.abs(val - (rhythmStock[idx] ?? 0)) < 0.5);
    const dailiesMatch =
      realDaily === undefined ||
      rhythmDaily === undefined ||
      Math.abs(realDaily - rhythmDaily) < 0.01;
    return stocksMatch && dailiesMatch;
  }, [canShowDual, rhythmStock, rhythmIdentical, stock, realDaily, rhythmDaily]);
  const hasDistinctDual = canShowDual && !tracksIdentical;
  const [uncontrolledMode, setUncontrolledMode] = useState<FourCountryReplenishmentTrackMode>(
    () => defaultMode ?? (hasDistinctDual ? 'dual' : 'real'),
  );

  const requestedMode = controlledMode ?? uncontrolledMode;
  const activeMode: FourCountryReplenishmentTrackMode =
    !hasDistinctDual && requestedMode !== 'real' ? 'real' : requestedMode;

  const setMode = (next: FourCountryReplenishmentTrackMode) => {
    if (!hasDistinctDual && next !== 'real') return;
    if (controlledMode === undefined) setUncontrolledMode(next);
    onModeChange?.(next);
  };

  const zoomRange = useRef({ start: 0, end: 100 });
  const [zoomRevision, setZoomRevision] = useState(0);
  const onDataZoom = (event: { start?: number; end?: number; batch?: Array<{ start?: number; end?: number }> }) => {
    const range = event.batch?.[0] ?? event;
    if (typeof range.start === 'number' && typeof range.end === 'number') {
      zoomRange.current = { start: range.start, end: range.end };
    }
  };
  const onDoubleClick = () => {
    zoomRange.current = { start: 0, end: 100 };
    setZoomRevision((value) => value + 1);
  };

  const dates = useMemo(() => stock.map((_, index) => addV9Days(baseDate, index)), [stock, baseDate]);
  const showReal = activeMode === 'dual' || activeMode === 'real';
  const showRhythm = hasDistinctDual && (activeMode === 'dual' || activeMode === 'rhythm');

  const option = useMemo<EChartsOption>(() => {
    const bandColorMap: Record<FourCountryReplenishmentInventoryBand, string> = {
      safe: palette.matrixColors.safe,
      warning: palette.matrixColors.warning,
      out: palette.matrixColors.urgent,
      unknown: palette.textMuted,
    };

    const realSegments = fourCountryReplenishmentBandSegments(bands);
    const visualPieces = realSegments.map((segment) => ({
      gte: segment.start,
      lte: segment.end,
      color: bandColorMap[segment.band],
    }));

    const activeOutSegments = showReal
      ? realSegments
      : fourCountryReplenishmentBandSegments(rhythmBands ?? []);
    const outMarkAreas = activeOutSegments
      .filter((segment) => segment.band === 'out' && Boolean(dates[segment.start]) && Boolean(dates[segment.end]))
      .map((segment): [{ xAxis: string }, { xAxis: string }] => [
        { xAxis: dates[segment.start] },
        { xAxis: dates[segment.end] },
      ]);

    const dateIndexMap = new Map(dates.map((d, idx) => [d, idx]));
    const hasHighlightedInArrivals = Boolean(
      highlightedArrivalDate &&
        arrivals.some((event) => event.date === highlightedArrivalDate && dateIndexMap.has(event.date)),
    );
    const arrivalLines = arrivals
      .filter((event) => dateIndexMap.has(event.date))
      .map((event) => {
        const isHighlighted = Boolean(highlightedArrivalDate && event.date === highlightedArrivalDate);
        return {
          xAxis: event.date,
          label: isHighlighted
            ? { show: true, formatter: `${event.date.slice(5)} 到仓`, color: palette.textColor, fontSize: 10 }
            : { show: false },
          lineStyle: {
            color: event.source === 'transit' ? palette.colors.transit : palette.colors.production,
            type: isHighlighted ? ('solid' as const) : ('dotted' as const),
            width: isHighlighted ? 2.5 : 1,
          },
        };
      });

    const extraHighlightedLine =
      highlightedArrivalDate && !hasHighlightedInArrivals && dateIndexMap.has(highlightedArrivalDate)
        ? [
            {
              xAxis: highlightedArrivalDate,
              label: {
                show: true,
                formatter: `${highlightedArrivalDate.slice(5)} 到仓`,
                color: palette.textColor,
                fontSize: 10,
              },
              lineStyle: { color: palette.colors.production, type: 'solid' as const, width: 2.5 },
            },
          ]
        : [];

    const markLineData = [
      ...arrivalLines,
      ...extraHighlightedLine,
      ...(showReal && firstStockoutDate && dateIndexMap.has(firstStockoutDate)
        ? [
            {
              xAxis: firstStockoutDate,
              name: '动销首断',
              lineStyle: { color: palette.matrixColors.urgent, type: 'dashed' as const, width: 1.5 },
              label: { show: false },
            },
          ]
        : []),
      ...(showRhythm && rhythmStockoutDate && dateIndexMap.has(rhythmStockoutDate)
        ? [
            {
              xAxis: rhythmStockoutDate,
              name: '节奏首断',
              lineStyle: { color: palette.rhythmTrack, type: 'dashed' as const, width: 1.5 },
              label: { show: false },
            },
          ]
        : []),
    ];

    const primarySeriesStock = showReal ? stock : (rhythmStock ?? stock);
    const seriesList: EChartsOption['series'] = [];

    if (showReal) {
      seriesList.push({
        name: pooled ? '真实动销轨（合并池）' : '真实动销轨（筛选合计）',
        type: 'line',
        showSymbol: false,
        data: stock.map((quantity, index) => [index, quantity]),
        areaStyle: { opacity: 0.22 },
        lineStyle: { width: 2 },
        markArea:
          outMarkAreas.length > 0
            ? {
                silent: true,
                itemStyle: { color: palette.matrixColors.bgUrgent },
                data: outMarkAreas,
              }
            : undefined,
        markLine: {
          symbol: ['none', 'none'],
          data: markLineData,
        },
      });
    }

    if (showRhythm && rhythmStock) {
      seriesList.push({
        name: rhythmTrackLabel ? `补货节奏轨（${rhythmTrackLabel}）` : '补货节奏轨',
        type: 'line',
        showSymbol: false,
        data: rhythmStock.map((quantity, index) => [index, quantity]),
        itemStyle: { color: palette.rhythmTrack },
        lineStyle: { color: palette.rhythmTrack, width: 2, type: 'dashed' },
        areaStyle: !showReal ? { color: palette.rhythmTrack, opacity: 0.14 } : undefined,
        markArea:
          !showReal && outMarkAreas.length > 0
            ? {
                silent: true,
                itemStyle: { color: palette.matrixColors.bgUrgent },
                data: outMarkAreas,
              }
            : undefined,
        markLine: !showReal
          ? {
              symbol: ['none', 'none'],
              data: markLineData,
            }
          : undefined,
      });
    }

    for (const source of ['transit', 'production'] as const) {
      seriesList.push({
        name: source === 'transit' ? '海外在途到仓' : '生产分货到仓',
        type: 'scatter' as const,
        symbol: 'triangle',
        symbolSize: compact ? 7 : 9,
        itemStyle: {
          color: source === 'transit' ? palette.colors.transit : palette.colors.production,
        },
        label: {
          show: true,
          position: 'top' as const,
          formatter: (params: { data?: unknown }) => {
            const item = params.data as { quantity?: number };
            return `+${formatBoardNumber(item.quantity ?? 0, 0)}`;
          },
          color: palette.textMuted,
          fontSize: 10,
        },
        labelLayout: { hideOverlap: true },
        data: arrivals
          .filter((event) => event.source === source && dateIndexMap.has(event.date))
          .map((event) => {
            const idx = dateIndexMap.get(event.date) ?? 0;
            const isHighlighted = Boolean(highlightedArrivalDate && event.date === highlightedArrivalDate);
            return {
              value: [event.date, primarySeriesStock[idx] ?? 0],
              quantity: event.quantity,
              symbolSize: isHighlighted ? 14 : compact ? 7 : 9,
              itemStyle: isHighlighted
                ? {
                    color: source === 'transit' ? palette.colors.transit : palette.colors.production,
                    borderColor: palette.textColor,
                    borderWidth: 1.5,
                  }
                : undefined,
            };
          }),
      });
    }

    return {
      animation: !reducedMotion,
      animationDuration: 240,
      tooltip: {
        trigger: 'axis',
        confine: true,
        formatter: (params: TooltipComponentFormatterCallbackParams) => {
          const itemsList = Array.isArray(params) ? params : [params];
          const point = itemsList.find((item) => typeof item.dataIndex === 'number');
          const index = point?.dataIndex;
          if (index === undefined || !dates[index]) return '';
          return fourCountryReplenishmentInventoryTooltip(
            dates[index],
            stock[index] ?? 0,
            bands[index] ?? 'unknown',
            arrivals,
            canShowDual && rhythmStock
              ? {
                  quantity: rhythmStock[index],
                  band: rhythmBands?.[index],
                }
              : undefined,
          );
        },
      },
      grid: compact
        ? { left: 46, right: 14, top: 22, bottom: 24 }
        : { left: 56, right: 20, top: 30, bottom: 30 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates,
        axisLabel: {
          formatter: (date: string) => date.slice(5),
          color: palette.textMuted,
          hideOverlap: true,
        },
      },
      yAxis: {
        type: 'value',
        name: '双',
        axisLabel: { color: palette.textMuted },
        splitLine: { lineStyle: { color: palette.splitLineColor } },
      },
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: 0,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
          preventDefaultMouseMove: true,
          ...zoomRange.current,
        },
      ],
      visualMap:
        showReal && bands.length > 0 && visualPieces.length > 0
          ? {
              show: false,
              dimension: 0,
              seriesIndex: 0,
              pieces: visualPieces,
              outOfRange: { color: palette.textMuted },
            }
          : undefined,
      series: seriesList,
    };
  }, [
    palette,
    bands,
    rhythmBands,
    showReal,
    showRhythm,
    dates,
    highlightedArrivalDate,
    arrivals,
    firstStockoutDate,
    rhythmStockoutDate,
    stock,
    rhythmStock,
    pooled,
    rhythmTrackLabel,
    compact,
    reducedMotion,
    zoomRevision,
    canShowDual,
  ]);

  const chartTheme = useDashboardChartTheme(option);
  const stripBands = activeMode === 'rhythm' && rhythmBands?.length ? rhythmBands : bands;

  return (
    <figure
      className={`four-country-replenishment-simulation fcr-dual-chart ${className ?? ''}`.trim()}
      data-compact={compact || undefined}
      data-dual-track={canShowDual ? 'true' : 'false'}
      data-tracks-identical={tracksIdentical || undefined}
      aria-label={label}
    >
      <figcaption className="fcr-dual-chart-head">
        <div>
          <strong>{label}</strong>
          {!compact && (
            <span>
              {pooled
                ? `合并库存池：允许同组 SKU 间调剂${includesEliminated ? '（含淘汰供给）' : ''}`
                : '当前筛选范围：保留 SKU 库存合计'}
            </span>
          )}
        </div>
        {tracksIdentical ? (
          <span className="fcr-track-coincident-pill" title="补货节奏轨与真实动销轨重合">
            {rhythmTrackLabel ? `双轨重合（${rhythmTrackLabel}）` : '双轨重合（计划轨）'}
          </span>
        ) : (
          <div className="fcr-track-switcher" role="group" aria-label="双轨显示切换">
            {TRACK_MODES.map(([modeKey, modeLabel]) => {
              const disabled = !canShowDual && modeKey !== 'real';
              return (
                <button
                  key={modeKey}
                  type="button"
                  className="fcr-track-switch-btn"
                  data-active={activeMode === modeKey}
                  aria-pressed={activeMode === modeKey}
                  disabled={disabled}
                  title={disabled ? '历史快照为单轨口径，无补货节奏轨' : modeLabel}
                  onClick={() => setMode(modeKey)}
                >
                  {modeLabel}
                </button>
              );
            })}
          </div>
        )}
      </figcaption>

      <div className="four-country-replenishment-chart-controls">
        <span className="fcr-dual-chart-status">
          <span>
            {firstStockoutDate
              ? `动销首断：${firstStockoutDate}`
              : bands.every((band) => band === 'unknown')
                ? '当前范围不判缺货'
                : '动销窗口无缺货'}
          </span>
          {hasDistinctDual && (
            <span className="fcr-rhythm-inline-note">
              {rhythmStockoutDate ? ` · 节奏首断：${rhythmStockoutDate}` : ' · 节奏窗口无缺货'}
              {rhythmTrackLabel ? `（${rhythmTrackLabel}${targetTooLow ? ' · 目标过低兜底' : ''}）` : ''}
            </span>
          )}
          {!canShowDual && (
            <span className="fcr-legacy-track-note">
              {' '}
              · 历史单轨快照，自动降级单轨展示
            </span>
          )}
        </span>
        {(realDaily !== undefined || (hasDistinctDual && rhythmDaily !== undefined)) && (
          <span className="fcr-chart-rate-legend">
            {realDaily !== undefined && (
              <span className="fcr-chart-rate-real">
                — 真实动销 {formatBoardNumber(realDaily, 1)}/天
              </span>
            )}
            {hasDistinctDual && rhythmDaily !== undefined && (
              <span className="fcr-chart-rate-rhythm">
                --- 补货节奏 {formatBoardNumber(rhythmDaily, 1)}/天
              </span>
            )}
          </span>
        )}
        {highlightedArrivalDate && (
          <span className="four-country-replenishment-chart-highlight-tag">
            高亮到仓日：{highlightedArrivalDate}
          </span>
        )}
      </div>

      <div
        className="four-country-replenishment-simulation-chart"
        style={height ? { height } : undefined}
      >
        {active && (
          <DashboardECharts
            key={chartTheme.themeKey}
            option={chartTheme.option}
            onEvents={{ datazoom: onDataZoom, dblclick: onDoubleClick }}
            notMerge
            lazyUpdate
          />
        )}
      </div>

      <InventoryBandStrip bands={stripBands} baseDate={baseDate} compact={compact} />

      {!compact && (
        <p className="four-country-replenishment-chart-tip">
          实线为真实动销轨（绿充足/黄告急/红断货）{hasDistinctDual ? ' · 虚线为补货节奏轨' : ''} · 三角为到仓 · 滚轮缩放/双击复位
        </p>
      )}
    </figure>
  );
}
