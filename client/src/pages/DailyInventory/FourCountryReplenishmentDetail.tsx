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
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
  getFourCountryTargetTooLowDescription,
  getFourCountryTargetTooLowLabel,
} from './four-country-replenishment-display-status';
import { useLocale } from '@/i18n';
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
  const { locale, t, tf, td, tc } = useLocale();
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
      { name: t('期末库存', 'Closing Stock'), type: 'line', showSymbol: false, data: seriesData.closingStock },
      { name: t('逐日需求', 'Daily Demand'), type: 'line', showSymbol: false, data: seriesData.demand },
      { name: t('预计到仓', 'Est. Arrival'), type: 'bar', data: seriesData.arrival },
    ],
  }), [palette, trajectory, hasTrajectory, seriesData, snapshot.baseDate, reducedMotion, t]);
  const chartTheme = useDashboardChartTheme(option);
  const simulation = useMemo(() => active && value?.boardMetrics ? selectFourCountryReplenishmentChartData(snapshot, [row], country) : undefined, [snapshot, row, country, value?.boardMetrics, active]);
  const countryMeta = decisionCountryByCode(country);
  const countryName = tc(countryMeta.name);

  if (!value) {
    return (
      <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="four-country-replenishment-drawer-overlay" />
          <Dialog.Content className="four-country-replenishment-drawer-content" aria-describedby="four-country-replenishment-sku-description">
            <header className="four-country-replenishment-drawer-header">
              <div className="four-country-replenishment-drawer-title-group">
                <span className="four-country-replenishment-drawer-country">{countryName}</span>
                <Dialog.Title className="four-country-replenishment-drawer-title">{displaySku}</Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label={t('关闭详情', 'Close details')} onClick={onClose}><X data-icon="inline-start" /></Button>
              </Dialog.Close>
            </header>
            <div className="four-country-replenishment-detail-body">
              <Dialog.Description id="four-country-replenishment-sku-description" className="four-country-replenishment-muted">
                {tf('暂无 {sku} 在{country}的补货明细数据。', 'No replenishment details for {sku} in {country}.', {
                  sku: displaySku,
                  country: countryName,
                })}
              </Dialog.Description>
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
              <span className="four-country-replenishment-drawer-country">{countryName}</span>
              <Dialog.Title className="four-country-replenishment-drawer-title">{displaySku}</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('关闭详情', 'Close details')} onClick={onClose}><X data-icon="inline-start" /></Button>
            </Dialog.Close>
          </header>
          <div className="four-country-replenishment-detail-body">
            <Dialog.Description id="four-country-replenishment-sku-description" className="four-country-replenishment-sku-meta">
              <strong>{displayStyle}</strong> · {td(row.color)} · {row.size} · <Badge variant="outline" className="text-xs">{td(value.tier)}</Badge>
            </Dialog.Description>
            {value.risk?.status === 'HOLD' && (
              <p className="four-country-replenishment-input-notice">
                {t(
                  '特殊情况：保留库存消耗及缺货统计，暂停自动分货、发货和下单；下方缺货证据仅供查看。',
                  'Special Case Hold: stock burn & stockout tracking retained; auto-allocation, dispatch & ordering paused.',
                )}
              </p>
            )}
            <div className="four-country-replenishment-badges">
              <Badge variant={value.currentStockout ? 'destructive' : 'secondary'}>
                {value.currentStockout
                  ? t('当前缺货', 'Stockout Now')
                  : value.localStock > 0
                    ? t('当前有货', 'In Stock')
                    : t('当前无本地库存', 'No Local Stock')}
              </Badge>
              <Badge variant="outline">
                {value.risk?.status === 'REVIEW_REQUIRED'
                  ? t('待比例/曲线复核', 'Pending Ratio / Curve Review')
                  : td(value.packageStatus)}
              </Badge>
              {rhythmTrack && (
                <Badge variant="outline">
                  {tf('选轨：{track}', 'Track: {track}', { track: fourCountryReplenishmentTrackLabel(rhythmTrack) })}
                </Badge>
              )}
              {targetTooLow && (
                <Badge variant="destructive" title={getFourCountryTargetTooLowDescription()}>{getFourCountryTargetTooLowLabel()}</Badge>
              )}
              {primaryWaterfall && (
                <Badge variant="outline">
                  {fourCountryReplenishmentWaterfallLabel(primaryWaterfall.level)}
                  {primaryWaterfall.leveledEndDate
                    ? tf(' · 拉平至 {date}', ' · Leveled to {date}', { date: primaryWaterfall.leveledEndDate })
                    : ''}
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
                  {tf('切换到同款抽屉（{style}）', 'Open Style Drawer ({style})', { style: displayStyle })}
                </Button>
              )}
            </div>
            <dl className="four-country-replenishment-metrics-grid">
              <div><dt>{t('真实日均', 'True Daily Avg')}</dt><dd>{format(value.realDaily)}</dd></div>
              <div><dt>{t('本地库存', 'Local Stock')}</dt><dd>{format(value.localStock)}</dd></div>
              <div><dt>{t('发货覆盖', 'Ship Coverage')}</dt><dd>{format(value.risk?.shippingCoverageDays)} {t('天', 'd')}</dd></div>
              <div><dt>{t('全供给覆盖', 'Full Coverage')}</dt><dd>{value.risk?.fullCoverageCapped ? '≥' : ''}{format(value.risk?.fullCoverageDays)} {t('天', 'd')}</dd></div>
            </dl>
            <p className="four-country-replenishment-muted">
              {tf('日均依据：{source}；目标份额：{share}。', 'Daily Avg Source: {source}; Target Share: {share}.', {
                source: td(value.dailySource),
                share:
                  value.skuShare === null || value.skuShare === undefined
                    ? t('待确认', 'Pending')
                    : `${format(value.skuShare * 100)}%`,
              })}
            </p>
            <h3>{t('库存轨迹', 'Stock Trajectory')}</h3>
            {value.risk?.status === 'ELIMINATED' ? (
              <p className="four-country-replenishment-muted">
                {t('该SKU已淘汰，不参与个体库存测算。', 'This SKU is obsolete and excluded from individual projections.')}
              </p>
            ) : simulation ? (
              <DualTrackInventoryChart
                {...simulation}
                baseDate={snapshot.baseDate}
                firstStockoutDate={value.risk?.firstStockoutDate ?? null}
                rhythmTrackLabel={fourCountryReplenishmentTrackLabel(rhythmTrack)}
                targetTooLow={targetTooLow}
                active={active}
                label={tf('{sku}库存模拟', '{sku} Stock Simulation', { sku: displaySku })}
              />
            ) : hasTrajectory ? (
              <div className="four-country-replenishment-trajectory">{active && <DashboardECharts key={`${chartTheme.themeKey}-${locale}`} option={chartTheme.option} notMerge lazyUpdate />}</div>
            ) : (
              <p className="four-country-replenishment-muted">
                {t('暂无该SKU逐日库存轨迹数据。', 'No daily stock trajectory data for this SKU.')}
              </p>
            )}
            <p className="four-country-replenishment-muted">
              {tf(
                '基础预测包含实际在途和预测分货，尚未计入本轮新下单。{dateLabel}：{date}。',
                'Base forecast includes actual in-transit and allocated production (excludes new orders). {dateLabel}: {date}.',
                {
                  dateLabel: snapshot.judgmentDates ? t('最早到仓日', 'Earliest Arrival') : t('覆盖判断日', 'Coverage Cutoff'),
                  date: fourCountryReplenishmentJudgmentDate(snapshot, country),
                },
              )}
            </p>
            <h3>{t('缺货与恢复', 'Stockout & Recovery')}</h3>
            {stockoutSegments.length ? (
              <ul className="four-country-replenishment-segments">
                {stockoutSegments.map((segment) => (
                  <li key={segment.startDate}>
                    <strong>{segment.startDate}</strong> → {segment.resumedDate || t('预测期内未恢复', 'Unrecovered in horizon')}
                    <span>
                      {tf('{days} 天 · 损失 {lost} 双', '{days}d · Lost {lost} prs', {
                        days: segment.days,
                        lost: format(segment.lostSales),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="four-country-replenishment-muted">
                {value.realDaily > 0
                  ? t('预测期内没有缺货段', 'No stockout segments in horizon')
                  : t('无有效销量，不能据此判定库存充足', 'No valid sales; stock adequacy cannot be confirmed')}
              </p>
            )}
            <h3>{t('下单测算', 'Order Calculation')}</h3>
            {value.orderPlan?.priority === '暂停' && (
              <p>{tf('建议暂停：{reason}', 'Paused: {reason}', { reason: fourCountryReplenishmentPauseReason(value) })}</p>
            )}
            <p>
              {value.orderPlan?.priority ? td(value.orderPlan.priority) : t('无', 'None')} ·{' '}
              {fourCountryReplenishmentTrackLabel(value.orderPlan?.track)} ·{' '}
              {tf('顺延损失 {lost} 双', 'Deferred Loss {lost} prs', {
                lost: format(value.orderPlan?.delayLostSales),
              })}
            </p>
            {orders.map((order) => (
              <div className="four-country-replenishment-order-card" key={order.orderDate}>
                <strong>
                  {tf('{date} 下单 · {qty} 双', 'Order {date} · {qty} prs', {
                    date: order.orderDate,
                    qty: format(order.quantity),
                  })}
                </strong>
                <span>
                  {tf('{arrival} 预计到仓，覆盖至 {end}', 'ETA {arrival}, covers to {end}', {
                    arrival: order.arrivalDate,
                    end: order.windowEndDate,
                  })}
                </span>
                <span>
                  {tf('共享余池抵扣 {qty} 双', 'Shared Pool Offset: {qty} prs', {
                    qty: format(order.poolDeduction),
                  })}
                </span>
              </div>
            ))}
            {issues.length > 0 && (
              <div className="four-country-replenishment-input-notice" role="note">
                <h3>{t('输入与估算提示', 'Input & Estimation Notices')}</h3>
                <ul>{issues.map((issue) => <li key={issue}>{td(issue)}</li>)}</ul>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
