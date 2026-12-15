import { useMemo } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { EChartsOption } from 'echarts';
import { X } from 'lucide-react';
import { addV9Days } from '@shared/daily-inventory-semantics';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import type { FourCountryReplenishmentSnapshot, FourCountryReplenishmentResultRow, ReplenishmentV9CountryCode } from '@shared/replenishment-v9';
import { fourCountryReplenishmentJudgmentDate } from '@shared/four-country-replenishment-board-presentation';
import { useDashboardChartTheme, useDashboardPalette } from '@/hooks/use-dashboard-chart-theme';
import { DashboardECharts } from '@/components/ui/DashboardECharts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import * as Dialog from '@radix-ui/react-dialog';
import { formatDisplaySkuCode, formatDisplayStyleCode } from '@shared/style-code-format';
import {
  FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION,
  FOUR_COUNTRY_TARGET_TOO_LOW_LABEL,
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
} from './four-country-replenishment-display-status';
import { DualTrackInventoryChart } from './four-country-replenishment/components/DualTrackInventoryChart';
import {
  formatBoardNumber,
  getEntryPrimaryWaterfall,
  isEntryTargetTooLow,
  selectFourCountryReplenishmentChartData,
} from './four-country-replenishment/utils/board-selectors';
import './four-country-replenishment-detail.css';

const format = (value: number | null | undefined) => formatBoardNumber(value ?? null, 2);

export function buildFourCountryReplenishmentTrajectorySeries(
  trajectory?: ReadonlyArray<[number, number, number, number] | number[]>,
): {
  closingStock: number[];
  demand: number[];
  arrival: number[];
} {
  if (!trajectory || !trajectory.length) {
    return { closingStock: [], demand: [], arrival: [] };
  }
  return {
    closingStock: trajectory.map((day) => Number(day[0]) || 0),
    demand: trajectory.map((day) => Number(day[1]) || 0),
    arrival: trajectory.map((day) => Number(day[2]) || 0),
  };
}

export function FourCountryReplenishmentDetail({ snapshot, row, country, active, open = true, onClose, onOpenStyleDetail }: {
  snapshot: FourCountryReplenishmentSnapshot; row: FourCountryReplenishmentResultRow; country: ReplenishmentV9CountryCode; active: boolean; open?: boolean; onClose: () => void;
  /** 一键切换到同款 StyleDetailDrawer（单层抽屉，含四国对比与双轨大图）。 */
  onOpenStyleDetail?: (styleCode: string, options: { country: ReplenishmentV9CountryCode; color: string; sku: string }) => void;
}) {
  const value = row?.countries?.[country];
  const displaySku = formatDisplaySkuCode(row?.sku ?? '');
  const displayStyle = formatDisplayStyleCode(row?.styleCode ?? '');
  const targetTooLow = Boolean(value && row && isEntryTargetTooLow(row, country));
  const rhythmTrack = value?.rhythmTrack ?? value?.rhythmMetrics?.rhythmTrack ?? value?.orderPlan?.track;
  const primaryWaterfall = row ? getEntryPrimaryWaterfall(row, country) : null;
  const palette = useDashboardPalette();
  const reducedMotion = useReducedMotion();
  const trajectory = value?.trajectory ?? [];
  const hasTrajectory = trajectory.length > 0;
  const seriesData = useMemo(() => buildFourCountryReplenishmentTrajectorySeries(trajectory), [trajectory]);
  const option = useMemo<EChartsOption>(() => ({
    animation: !reducedMotion,
    animationDuration: 240,
    color: [palette.colors.available, palette.colors.sales, palette.colors.transit],
    tooltip: { trigger: 'axis', confine: true },
    legend: { bottom: 0, textStyle: { color: palette.textMuted } },
    grid: { left: 48, right: 16, top: 18, bottom: 68 },
    xAxis: { type: 'category', boundaryGap: false,
      data: hasTrajectory ? trajectory.map((_, index) => addV9Days(snapshot.baseDate, index)) : [],
      axisLabel: { color: palette.textMuted }, axisLine: { lineStyle: { color: palette.borderColor } } },
    yAxis: { type: 'value', axisLabel: { color: palette.textMuted }, splitLine: { lineStyle: { color: palette.splitLineColor } } },
    dataZoom: [{ type: 'inside' }],
    series: [
      { name: '期末库存', type: 'line', showSymbol: false, data: seriesData.closingStock },
      { name: '逐日需求', type: 'line', showSymbol: false, data: seriesData.demand },
      { name: '预计到仓', type: 'bar', data: seriesData.arrival },
    ],
  }), [palette, trajectory, hasTrajectory, seriesData, snapshot.baseDate, reducedMotion]);
  const chartTheme = useDashboardChartTheme(option);
  const simulation = useMemo(() => active && value?.boardMetrics ? selectFourCountryReplenishmentChartData(snapshot, [row], country) : undefined, [snapshot, row, country, value?.boardMetrics, active]);
  const countryMeta = decisionCountryByCode(country);

  if (!value) {
    return (
      <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="four-country-replenishment-drawer-overlay" />
          <Dialog.Content className="four-country-replenishment-drawer-content" aria-describedby="four-country-replenishment-sku-description">
            <header className="four-country-replenishment-drawer-header">
              <div className="four-country-replenishment-drawer-title-group">
                <span className="four-country-replenishment-drawer-country">{countryMeta.name}</span>
                <Dialog.Title className="four-country-replenishment-drawer-title">{displaySku}</Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="关闭详情" onClick={onClose}><X data-icon="inline-start" /></Button>
              </Dialog.Close>
            </header>
            <div className="four-country-replenishment-detail-body">
              <Dialog.Description id="four-country-replenishment-sku-description" className="four-country-replenishment-muted">暂无 {displaySku} 在{countryMeta.name}的补货明细数据。</Dialog.Description>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  const stockoutSegments = value.risk?.stockoutSegments ?? [];
  const orders = value.orderPlan?.orders ?? [];
  const issues = value.issues ?? [];

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="four-country-replenishment-drawer-overlay" />
        <Dialog.Content className="four-country-replenishment-drawer-content" aria-describedby="four-country-replenishment-sku-description">
          <header className="four-country-replenishment-drawer-header">
            <div className="four-country-replenishment-drawer-title-group">
              <span className="four-country-replenishment-drawer-country">{countryMeta.name}</span>
              <Dialog.Title className="four-country-replenishment-drawer-title">{displaySku}</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭详情" onClick={onClose}><X data-icon="inline-start" /></Button>
            </Dialog.Close>
          </header>
          <div className="four-country-replenishment-detail-body">
            <Dialog.Description id="four-country-replenishment-sku-description" className="four-country-replenishment-sku-meta">
              <strong>{displayStyle}</strong> · {row.color} · {row.size} · <Badge variant="outline" className="text-xs">{value.tier}</Badge>
            </Dialog.Description>
            {value.risk?.status === 'HOLD' && (
              <p className="four-country-replenishment-input-notice">特殊情况：保留库存消耗及缺货统计，暂停自动分货、发货和下单；下方缺货证据仅供查看。</p>
            )}
            <div className="four-country-replenishment-badges">
              <Badge variant={value.currentStockout ? 'destructive' : 'secondary'}>
                {value.currentStockout ? '当前缺货' : value.localStock > 0 ? '当前有货' : '当前无本地库存'}
              </Badge>
              <Badge variant="outline">{value.risk?.status === 'REVIEW_REQUIRED' ? '待比例/曲线复核' : value.packageStatus}</Badge>
              {rhythmTrack && <Badge variant="outline">选轨：{fourCountryReplenishmentTrackLabel(rhythmTrack)}</Badge>}
              {targetTooLow && (
                <Badge variant="destructive" title={FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION}>{FOUR_COUNTRY_TARGET_TOO_LOW_LABEL}</Badge>
              )}
              {primaryWaterfall && (
                <Badge variant="outline">
                  {fourCountryReplenishmentWaterfallLabel(primaryWaterfall.level)}
                  {primaryWaterfall.leveledEndDate ? ` · 拉平至 ${primaryWaterfall.leveledEndDate}` : ''}
                </Badge>
              )}
              {onOpenStyleDetail && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-[30px]"
                  onClick={() => onOpenStyleDetail(row.styleCode, { country, color: row.color, sku: row.sku })}
                >
                  切换到同款抽屉（{displayStyle}）
                </Button>
              )}
            </div>
            <dl className="four-country-replenishment-metrics-grid">
              <div><dt>真实日均</dt><dd>{format(value.realDaily)}</dd></div>
              <div><dt>本地库存</dt><dd>{format(value.localStock)}</dd></div>
              <div><dt>发货覆盖</dt><dd>{format(value.risk?.shippingCoverageDays)} 天</dd></div>
              <div><dt>全供给覆盖</dt><dd>{value.risk?.fullCoverageCapped ? '≥' : ''}{format(value.risk?.fullCoverageDays)} 天</dd></div>
            </dl>
            <p className="four-country-replenishment-muted">日均依据：{value.dailySource}；目标份额：{value.skuShare === null || value.skuShare === undefined ? '待确认' : `${format(value.skuShare * 100)}%`}。</p>
            <h3>库存轨迹</h3>
            {value.risk?.status === 'ELIMINATED' ? (
              <p className="four-country-replenishment-muted">该SKU已淘汰，不参与个体库存测算。</p>
            ) : simulation ? (
              <DualTrackInventoryChart
                {...simulation}
                baseDate={snapshot.baseDate}
                firstStockoutDate={value.risk?.firstStockoutDate ?? null}
                rhythmTrackLabel={fourCountryReplenishmentTrackLabel(rhythmTrack)}
                targetTooLow={targetTooLow}
                active={active}
                label={`${displaySku}库存模拟`}
              />
            ) : hasTrajectory ? (
              <div className="four-country-replenishment-trajectory">{active && <DashboardECharts key={chartTheme.themeKey} option={chartTheme.option} notMerge lazyUpdate />}</div>
            ) : (
              <p className="four-country-replenishment-muted">暂无该SKU逐日库存轨迹数据。</p>
            )}
            <p className="four-country-replenishment-muted">基础预测包含实际在途和预测分货，尚未计入本轮新下单。{snapshot.judgmentDates ? '最早到仓日' : '覆盖判断日'}：{fourCountryReplenishmentJudgmentDate(snapshot, country)}。</p>
            <h3>缺货与恢复</h3>
            {stockoutSegments.length ? (
              <ul className="four-country-replenishment-segments">
                {stockoutSegments.map((segment) => (
                  <li key={segment.startDate}><strong>{segment.startDate}</strong> → {segment.resumedDate || '预测期内未恢复'}
                    <span>{segment.days} 天 · 损失 {format(segment.lostSales)} 双</span></li>
                ))}
              </ul>
            ) : (
              <p className="four-country-replenishment-muted">{value.realDaily > 0 ? '预测期内没有缺货段' : '无有效销量，不能据此判定库存充足'}</p>
            )}
            <h3>下单测算</h3>
            {value.orderPlan?.priority === '暂停' && <p>建议暂停：{fourCountryReplenishmentPauseReason(value)}</p>}
            <p>{value.orderPlan?.priority || '无'} · {fourCountryReplenishmentTrackLabel(value.orderPlan?.track)} · 顺延损失 {format(value.orderPlan?.delayLostSales)} 双</p>
            {orders.map((order) => (
              <div className="four-country-replenishment-order-card" key={order.orderDate}>
                <strong>{order.orderDate} 下单 · {format(order.quantity)} 双</strong>
                <span>{order.arrivalDate} 预计到仓，覆盖至 {order.windowEndDate}</span>
                <span>共享余池抵扣 {format(order.poolDeduction)} 双</span>
              </div>
            ))}
            {issues.length > 0 && (
              <div className="four-country-replenishment-input-notice" role="note">
                <h3>输入与估算提示</h3>
                <ul>{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
