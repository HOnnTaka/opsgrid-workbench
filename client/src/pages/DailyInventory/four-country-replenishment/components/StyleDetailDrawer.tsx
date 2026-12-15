import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { scheduleCenterSelectedInContainer } from '@/lib/horizontal-scroll';
import { ChevronDown, ChevronUp, SlidersHorizontal, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { calculateFourCountryReplenishmentMonthlySales } from '@shared/daily-inventory-semantics';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import {
  countFourCountryReplenishmentActionWarnings,
  fourCountryReplenishmentJudgmentDate,
  isFourCountryReplenishmentActionJudgmentPaused,
  summarizeFourCountryReplenishmentBoardRows,
} from '@shared/four-country-replenishment-board-presentation';
import {
  REPLENISHMENT_V9_PARAMETERS,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import {
  compareReplenishmentSizesAsc,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
} from '@shared/style-code-format';
import { DualTrackInventoryChart } from '@/components/business-ui/DualTrackInventoryChart';
import { Button } from '@/components/ui/button';
import { HudStatusBadge } from '@/components/ui/HudStatusBadge';
import { useLocale } from '@/i18n';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import { PositionBadge } from './TierPositionBadge';
import {
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
  getFourCountryIndonesiaHoldNote,
  getFourCountryTargetTooLowDescription,
  getFourCountryTargetTooLowLabel,
  isFourCountryWaterfallDanger,
} from '../../four-country-replenishment-display-status';
import type { FourCountryReplenishmentCountryView, FourCountryReplenishmentStyleView } from '../types';
import {
  formatBoardNumber,
  fourCountryReplenishmentIsCompleteGroup,
  getEntryPrimaryWaterfall,
  isEntryTargetTooLow,
  selectFourCountryReplenishmentChartData,
} from '../utils/board-selectors';
import { StyleHomeLink, StyleProductThumb } from './StyleCardGrid';

export type SizeQuickFilter = 'all' | 'risk' | 'order';
export type SkuTableTrackMode = 'rhythm' | 'real';

export function matchesSizeQuickFilter(
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
  filter: SizeQuickFilter,
): boolean {
  if (filter === 'all') return true;
  const value = row.countries[country];
  if (!value) return false;
  if (filter === 'order') {
    return (value.orderPlan?.orders ?? []).some((order) => order.quantity > 0);
  }
  return Boolean(
    value.currentStockout ||
      value.risk.firstStockoutDate ||
      value.risk.warnings.length > 0 ||
      value.boardMetrics?.cannotReachCut ||
      ['HOLD', 'REVIEW_REQUIRED'].includes(value.risk.status),
  );
}

/**
 * 表内原地展开的 SKU 轻量双轨详情行：替代旧第二层 Dialog，彻底消除双层 Modal 嵌套。
 */
function InlineSkuDualTrackPanel({
  snapshot,
  row,
  country,
  active,
}: {
  snapshot: FourCountryReplenishmentSnapshot;
  row: FourCountryReplenishmentResultRow;
  country: ReplenishmentV9CountryCode;
  active: boolean;
}) {
  const { isEn, t, tf, td } = useLocale();
  const value = row.countries[country];
  const displaySku = formatDisplaySkuCode(row.sku);
  const simulation = useMemo(
    () =>
      active && value?.boardMetrics
        ? selectFourCountryReplenishmentChartData(snapshot, [row], country)
        : undefined,
    [snapshot, row, country, value?.boardMetrics, active],
  );
  const rhythmMetrics = value.rhythmMetrics;
  const rhythmTrack = value.rhythmTrack ?? rhythmMetrics?.rhythmTrack ?? value.orderPlan.track;
  const targetTooLow = isEntryTargetTooLow(row, country);
  const stockoutSegments = value.risk?.stockoutSegments ?? [];
  const orders = value.orderPlan?.orders ?? [];

  return (
    <div className="fcr-inline-track-panel">
      <div className="fcr-inline-track-meta">
        <div className="fcr-inline-track-meta-badges">
          <strong>{displaySku}</strong>
          <HudStatusBadge
            variant="order"
            status={tf('选轨：{track}', 'Track: {track}', {
              track: fourCountryReplenishmentTrackLabel(rhythmTrack),
            })}
          />
          {targetTooLow && (
            <HudStatusBadge
              variant="below"
              status={getFourCountryTargetTooLowLabel()}
              title={getFourCountryTargetTooLowDescription()}
            />
          )}
          {value.ratioPendingConfirmation && (
            <HudStatusBadge
              variant="warning"
              status={t('比例待确认', 'Ratio Pending')}
              title={t(
                '缺少确认颜色比例，已按在售色动销占比兜底测算',
                'Confirmed color ratio missing; fallback to active color sales mix',
              )}
            />
          )}
          <span className="four-country-replenishment-muted">
            {tf('日均依据：{source} · 目标份额：{share}', 'Sales Basis: {source} · Target Share: {share}', {
              source: td(value.dailySource),
              share:
                value.skuShare === null || value.skuShare === undefined
                  ? t('待确认', 'Pending')
                  : `${formatBoardNumber(value.skuShare * 100, 1)}%`,
            })}
          </span>
        </div>

        <div className="fcr-inline-track-stats">
          <span>
            {t('真实日均', 'Real Daily')} <b>{formatBoardNumber(value.realDaily, 2)}</b>
          </span>
          <span>
            {t('节奏日均', 'Rhythm Daily')}{' '}
            <b>{formatBoardNumber(value.rhythmDaily ?? rhythmMetrics?.rhythmDaily ?? value.realDaily, 2)}</b>
          </span>
          <span>
            {t('发货覆盖', 'Shipped Cov.')}{' '}
            <b>
              {value.risk.shippingCoverageCapped ? '≥' : ''}
              {tf('{days} 天', '{days}d', { days: formatBoardNumber(value.risk.shippingCoverageDays, 1) })}
            </b>
          </span>
          <span>
            {t('全供给覆盖', 'Full Cov.')}{' '}
            <b>
              {value.risk.fullCoverageCapped ? '≥' : ''}
              {tf('{days} 天', '{days}d', { days: formatBoardNumber(value.risk.fullCoverageDays, 1) })}
            </b>
          </span>
        </div>
      </div>

      {value.risk.status === 'ELIMINATED' ? (
        <p className="four-country-replenishment-muted">
          {t('该 SKU 已淘汰，不参与个体库存测算。', 'This SKU is eliminated and excluded from simulation.')}
        </p>
      ) : simulation ? (
        <DualTrackInventoryChart
          {...simulation}
          baseDate={snapshot.baseDate}
          firstStockoutDate={value.risk?.firstStockoutDate}
          rhythmStockoutDate={rhythmMetrics?.rhythmStockoutDate ?? null}
          realDaily={value.realDaily}
          rhythmDaily={value.rhythmDaily ?? rhythmMetrics?.rhythmDaily ?? value.realDaily}
          rhythmTrackLabel={fourCountryReplenishmentTrackLabel(rhythmTrack)}
          targetTooLow={targetTooLow}
          active={active}
          compact
          height={132}
          label={tf('{sku} 双轨模拟轨迹', '{sku} Dual-Track Simulation', { sku: displaySku })}
        />
      ) : (
        <p className="four-country-replenishment-muted">
          {t('暂无逐日库存模拟数据。', 'No daily inventory simulation available.')}
        </p>
      )}

      <div className="fcr-inline-track-details-grid">
        <div className="fcr-inline-detail-box">
          <h4>{t('缺货段与恢复（真实动销 / 节奏轨）', 'Stockout Segments & Recovery (Real / Rhythm)')}</h4>
          {stockoutSegments.length ? (
            <ul className="four-country-replenishment-segments">
              {stockoutSegments.map((segment) => (
                <li key={segment.startDate}>
                  <strong>{segment.startDate}</strong> →{' '}
                  {segment.resumedDate || t('预测期内未恢复', 'No recovery in horizon')}{' '}
                  <span>
                    ({tf('{days} 天 · 损失 {loss} 双', '{days}d · Lost {loss} prs', {
                      days: segment.days,
                      loss: formatBoardNumber(segment.lostSales, 1),
                    })})
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="four-country-replenishment-muted">
              {value.realDaily > 0
                ? t('动销预测期内没有缺货段', 'No stockouts within real sales horizon')
                : t('无有效销量，不能据此判定库存充足', 'No active sales; cannot verify sufficiency')}
            </p>
          )}
          {rhythmMetrics && rhythmMetrics.rhythmStockoutSegments.length > 0 && (
            <p className="fcr-rhythm-segment-line">
              {t('节奏轨缺段：', 'Rhythm Stockouts: ')}
              {rhythmMetrics.rhythmStockoutSegments
                .map(
                  (s) =>
                    `${s.startDate.slice(5)}→${s.resumedDate ? s.resumedDate.slice(5) : t('未恢复', 'Unrecovered')}(${s.days}${isEn ? 'd' : '天'})`,
                )
                .join(isEn ? '; ' : '；')}
            </p>
          )}
        </div>

        <div className="fcr-inline-detail-box">
          <h4>{t('下单测算与输入提示', 'Order Calculation & Notes')}</h4>
          {value.orderPlan?.priority === '暂停' ? (
            <p className="four-country-replenishment-muted">
              {tf('建议暂停：{reason}', 'Paused: {reason}', {
                reason: fourCountryReplenishmentPauseReason(value),
              })}
            </p>
          ) : (
            <p className="four-country-replenishment-muted">
              {value.orderPlan?.priority ? td(value.orderPlan.priority) : t('无', 'None')} ·{' '}
              {fourCountryReplenishmentTrackLabel(value.orderPlan?.track)} ·{' '}
              {tf('顺延损失 {qty} 双', 'Delay loss {qty} prs', {
                qty: formatBoardNumber(value.orderPlan?.delayLostSales, 1),
              })}
            </p>
          )}
          {orders.length > 0 && (
            <div className="fcr-inline-orders-list">
              {orders.map((order) => (
                <div className="four-country-replenishment-order-card" key={order.orderDate}>
                  <strong>
                    {tf('{date} 下单 · {qty} 双', 'Order {date} · {qty} prs', {
                      date: order.orderDate,
                      qty: formatBoardNumber(order.quantity, 0),
                    })}
                  </strong>
                  <span>
                    {tf('{arr} 到仓 · 覆盖至 {end} · 余池抵扣 {pool} 双', 'Arrive {arr} · Cover {end} · Pool Offset {pool} prs', {
                      arr: order.arrivalDate,
                      end: order.windowEndDate,
                      pool: formatBoardNumber(order.poolDeduction, 0),
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
          {value.issues.length > 0 && (
            <ul className="fcr-inline-issues-list">
              {value.issues.map((issue) => (
                <li key={issue}>{td(issue)}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export function StyleDetailSkuTable({
  rows,
  country,
  snapshot,
  active,
  trackMode,
  expandedSku,
  onToggleExpandSku,
}: {
  rows: FourCountryReplenishmentResultRow[];
  country: ReplenishmentV9CountryCode;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  trackMode: SkuTableTrackMode;
  expandedSku: string | null;
  onToggleExpandSku: (sku: string) => void;
}) {
  const { isEn, t, tf, td } = useLocale();
  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => compareReplenishmentSizesAsc(a.size, b.size)),
    [rows],
  );

  if (!sortedRows.length) {
    return (
      <p className="four-country-replenishment-muted">
        {t('当前筛选条件下无匹配尺码。', 'No sizes match current filters.')}
      </p>
    );
  }

  return (
    <div
      className="four-country-replenishment-table-scroll fcr-sku-table-scroll"
      tabIndex={0}
      role="region"
      aria-label={t('尺码双轨明细表', 'Size Dual-Track Table')}
    >
      <table className="four-country-replenishment-table fcr-sku-table">
        <thead>
          <tr>
            <th className="fcr-sku-sticky-left">{t('尺码', 'Size')}</th>
            <th>SKU</th>
            <th>{t('定性', 'Status')}</th>
            <th>{t('预警 / V10标签', 'Alerts / V10 Tags')}</th>
            <th className="text-right">{t('本地', 'Local')}</th>
            <th className="text-right">{t('在途', 'Transit')}</th>
            <th className="text-right">
              {trackMode === 'rhythm' ? t('节奏日均', 'Rhythm Daily') : t('真实日均', 'Real Daily')}
            </th>
            <th className="text-right">{t('分到生产', 'Prod Alloc')}</th>
            <th>{t('瀑布档位', 'Waterfall')}</th>
            <th className="text-right">{t('建议下单', 'Rec. Order')}</th>
            <th>{trackMode === 'rhythm' ? t('节奏断货日', 'Rhythm Out Date') : t('动销断货日', 'Real Out Date')}</th>
            <th className="text-right">
              {trackMode === 'rhythm' ? t('节奏缺天', 'Rhythm Out Days') : t('缺货天数(≤到仓)', 'Out Days (≤Arr)')}
            </th>
            <th>
              {trackMode === 'rhythm' ? t('节奏补货段', 'Rhythm Recovery') : t('补货段（断→补）', 'Stockout → Restock')}
            </th>
            <th>{trackMode === 'rhythm' ? t('节奏卖到', 'Rhythm Sell-Until') : t('货能卖到', 'Sell-Until')}</th>
            <th className="text-right">{t('期末库存', 'Closing Stock')}</th>
            <th className="text-right">{t('覆盖天数', 'Coverage Days')}</th>
            <th>{t('出货 → 到仓', 'Ship → Arrival')}</th>
            <th className="text-center fcr-sku-sticky-right">{t('双轨轨迹', 'Dual Track')}</th>
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => {
            const value = row.countries[country];
            const metric = value.boardMetrics;
            const rhythm = value.rhythmMetrics;
            const useRhythm = trackMode === 'rhythm' && Boolean(rhythm);

            const displayDaily = useRhythm
              ? (rhythm?.rhythmDaily ?? value.rhythmDaily ?? value.realDaily)
              : value.realDaily;
            const displayStockoutDate = useRhythm ? rhythm!.rhythmStockoutDate : value.risk.firstStockoutDate;
            const displayStockoutDays = useRhythm ? rhythm!.rhythmStockoutDays : (metric?.cutStockoutDays ?? 0);
            const displaySegments = useRhythm ? rhythm!.rhythmStockoutSegments : value.risk.stockoutSegments;
            const displaySellUntil = useRhythm ? rhythm!.rhythmSellUntilDate : metric?.sellUntilDate;
            const displaySellCapped = useRhythm ? rhythm!.rhythmSellUntilCapped : Boolean(metric?.sellUntilCapped);
            const displayClosing = useRhythm ? rhythm!.rhythmClosingStock : metric?.closingStock;
            const displayCoverage = useRhythm ? rhythm!.rhythmCoverageDays : metric?.coverageDays;
            const displayOverCoverage = useRhythm ? rhythm!.rhythmOverCoverage : Boolean(metric?.overCoverage);

            const skuOrderQty = (value.orderPlan?.orders ?? []).reduce((sum, item) => sum + item.quantity, 0);
            const isP0 = value.orderPlan?.priority === 'P0必下' && skuOrderQty > 0;
            const targetTooLow = isEntryTargetTooLow(row, country);
            const waterfall = getEntryPrimaryWaterfall(row, country);
            const rhythmTrack = value.rhythmTrack ?? rhythm?.rhythmTrack ?? value.orderPlan.track;
            const isExpanded = expandedSku === row.sku;
            const displaySku = formatDisplaySkuCode(row.sku);

            return (
              <Fragment key={row.sku}>
                <tr data-selected={isExpanded || undefined}>
                  <td className="fcr-sku-sticky-left">
                    <b>{row.size || t('未录尺码', 'Unrecorded')}</b>
                  </td>
                  <td className="four-country-replenishment-sku-code font-mono">{displaySku}</td>
                  <td>
                    <HudStatusBadge
                      variant={
                        value.currentStockout
                          ? 'alarm'
                          : value.risk.status === 'HOLD'
                            ? 'neutral'
                            : 'safe'
                      }
                      status={value.currentStockout ? t('当前已缺货', 'Currently Out') : td(value.packageStatus)}
                    />
                  </td>
                  <td>
                    <div className="four-country-replenishment-cell-badges">
                      {value.risk.status === 'REVIEW_REQUIRED' && (
                        <HudStatusBadge variant="below" status={t('待复核', 'Review Required')} />
                      )}
                      {value.risk.warnings.map((warn) => (
                        <HudStatusBadge
                          key={warn}
                          variant={
                            warn.includes('紧急') ? 'alarm' : warn.includes('预警') ? 'warning' : 'order'
                          }
                          status={td(warn)}
                        />
                      ))}
                      {targetTooLow && (
                        <HudStatusBadge
                          variant="below"
                          status={getFourCountryTargetTooLowLabel()}
                          title={getFourCountryTargetTooLowDescription()}
                        />
                      )}
                      {value.ratioPendingConfirmation && (
                        <HudStatusBadge
                          variant="warning"
                          status={t('比例待确认', 'Ratio Pending')}
                          title={t(
                            '缺少确认颜色比例，已按在售色动销占比兜底测算',
                            'Confirmed color ratio missing; fallback to active color sales mix',
                          )}
                        />
                      )}
                      <span className="fcr-mini-track-tag" title={t('V10 选轨口径', 'V10 Selected Track')}>
                        {fourCountryReplenishmentTrackLabel(rhythmTrack)}
                      </span>
                    </div>
                  </td>
                  <td className="text-right">{formatBoardNumber(value.localStock, 1)}</td>
                  <td className="text-right">{formatBoardNumber(value.transitQuantity, 1)}</td>
                  <td className="text-right">
                    {formatBoardNumber(displayDaily, 1)}
                    <small>
                      {useRhythm
                        ? tf('真实 {val}', 'Real {val}', { val: formatBoardNumber(value.realDaily, 1) })
                        : tf('节奏 {val}', 'Rhythm {val}', {
                            val: formatBoardNumber(rhythm?.rhythmDaily ?? value.rhythmDaily ?? value.realDaily, 1),
                          })}
                    </small>
                  </td>
                  <td className="text-right">{formatBoardNumber(row.production.allocated[country], 1)}</td>
                  <td>
                    {waterfall ? (
                      <HudStatusBadge
                        variant={isFourCountryWaterfallDanger(waterfall.level) ? 'alarm' : 'neutral'}
                        status={fourCountryReplenishmentWaterfallLabel(waterfall.level, { short: true })}
                        title={
                          waterfall.leveledEndDate
                            ? tf('拉平终点日：{date}', 'Leveled End: {date}', { date: waterfall.leveledEndDate })
                            : undefined
                        }
                      />
                    ) : (
                      <span className="four-country-replenishment-muted">—</span>
                    )}
                  </td>
                  <td
                    className={`text-right ${
                      skuOrderQty > 0 ? 'four-country-replenishment-hi' : 'four-country-replenishment-muted-cell'
                    }`}
                  >
                    {skuOrderQty > 0 ? `+${formatBoardNumber(skuOrderQty, 1)}` : '0'}
                    {isP0 && <HudStatusBadge variant="alarm" status="P0" className="ml-1" />}
                  </td>
                  <td
                    className={
                      value.currentStockout
                        ? 'four-country-replenishment-cell-danger'
                        : displayStockoutDate
                          ? 'four-country-replenishment-cell-warning'
                          : 'four-country-replenishment-cell-ok'
                    }
                  >
                    {value.currentStockout
                      ? t('已缺货', 'Out')
                      : displayStockoutDate
                        ? displayStockoutDate.slice(5)
                        : t('不断货', 'In Stock')}
                  </td>
                  <td
                    className={`text-right ${
                      displayStockoutDays > 0
                        ? 'four-country-replenishment-cell-danger'
                        : 'four-country-replenishment-muted-cell'
                    }`}
                  >
                    {formatBoardNumber(displayStockoutDays, 0)}
                  </td>
                  <td className="four-country-replenishment-segment-cell">
                    {displaySegments.length
                      ? displaySegments
                          .map((segment) =>
                            isEn
                              ? `${segment.startDate.slice(5)} Out → ${
                                  segment.resumedDate ? `${segment.resumedDate.slice(5)} In` : 'Unrec.'
                                }`
                              : `${segment.startDate.slice(5)}断 → ${
                                  segment.resumedDate ? `${segment.resumedDate.slice(5)}补` : '未恢复'
                                }`,
                          )
                          .join(isEn ? '; ' : '；')
                      : '—'}
                  </td>
                  <td className="four-country-replenishment-sell-cell">
                    {displaySellCapped ? '≥' : ''}
                    {displaySellUntil
                      ? displaySellUntil.length >= 10
                        ? displaySellUntil.slice(2)
                        : displaySellUntil
                      : t('不可判', 'N/A')}
                  </td>
                  <td className="text-right four-country-replenishment-muted-cell">
                    {formatBoardNumber(displayClosing, 1)}
                  </td>
                  <td className="text-right">
                    {formatBoardNumber(displayCoverage, 1)}
                    {displayOverCoverage && (
                      <HudStatusBadge variant="warning" status={t('偏多', 'Excess')} className="ml-1" />
                    )}
                  </td>
                  <td className="four-country-replenishment-batch-arrival-cell">
                    {row.production.batches
                      .filter((batch) => batch.allocated[country] > 0)
                      .map((batch) => {
                        const dateStr = batch.arrivalDates[country] ? batch.arrivalDates[country].slice(5) : '';
                        const qtyStr = formatBoardNumber(batch.allocated[country], 1);
                        return isEn ? `${dateStr} (${qtyStr})` : `${dateStr}（${qtyStr}）`;
                      })
                      .join(isEn ? '; ' : '；') || '—'}
                  </td>
                  <td className="text-center fcr-sku-sticky-right">
                    <button
                      type="button"
                      className="four-country-replenishment-track-btn fcr-btn-tier4"
                      data-active={isExpanded || undefined}
                      aria-expanded={isExpanded}
                      onClick={() => onToggleExpandSku(row.sku)}
                    >
                      {isExpanded ? t('收起', 'Hide') : t('轨迹', 'Track')}
                    </button>
                  </td>
                </tr>
                {isExpanded && (
                  <tr className="fcr-inline-track-row">
                    <td colSpan={18}>
                      <div className="fcr-inline-track-sticky-wrap">
                        <InlineSkuDualTrackPanel
                          snapshot={snapshot}
                          row={row}
                          country={country}
                          active={active}
                        />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StyleDetailColorSection({
  value,
  country,
  snapshot,
  active,
  forceOpen = false,
  hideInlineChart = false,
  sizeFilter = 'all',
  trackMode,
  expandedSku,
  onToggleExpandSku,
}: {
  value: FourCountryReplenishmentCountryView['colors'][number];
  country: ReplenishmentV9CountryCode;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  forceOpen?: boolean;
  hideInlineChart?: boolean;
  sizeFilter?: SizeQuickFilter;
  trackMode: SkuTableTrackMode;
  expandedSku: string | null;
  onToggleExpandSku: (sku: string) => void;
}) {
  const { t, tf, td } = useLocale();
  const [open, setOpen] = useState(forceOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  const filteredRows = useMemo(
    () => value.rows.filter((row) => matchesSizeQuickFilter(row, country, sizeFilter)),
    [value.rows, country, sizeFilter],
  );
  const containsExpandedSku = Boolean(expandedSku && value.rows.some((row) => row.sku === expandedSku));
  const isEffectiveOpen =
    open || forceOpen || containsExpandedSku || (sizeFilter !== 'all' && filteredRows.length > 0);
  const metric = value.metrics;
  const isAllHold = isFourCountryReplenishmentActionJudgmentPaused(value.rows, country);
  const colorRisk = fourCountryReplenishmentIsCompleteGroup(value.rows, value.projection)
    ? value.projection?.colorRisk
    : undefined;
  const chart = useMemo(
    () =>
      active && isEffectiveOpen && !hideInlineChart
        ? selectFourCountryReplenishmentChartData(snapshot, value.rows, country, value.projection)
        : undefined,
    [snapshot, value, country, active, isEffectiveOpen, hideInlineChart],
  );

  const urgentShip = metric.warnings?.['紧急发货'] ?? 0;
  const urgentReplenish = metric.warnings?.['紧急补货'] ?? 0;
  const warnShip = metric.warnings?.['发货预警'] ?? 0;
  const warnReplenish = metric.warnings?.['补货预警'] ?? 0;
  const cutDateLabel = fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5);
  const arrivalLabel = metric.mainArrivalDate
    ? tf('{date} 到仓', 'Arr {date}', { date: metric.mainArrivalDate.slice(5) })
    : t('无到仓', 'No Arrival');
  const sellUntilText = metric.sellUntilDate
    ? metric.sellUntilDate.length > 5
      ? metric.sellUntilDate.slice(2)
      : metric.sellUntilDate
    : t('期末后', 'Beyond Horizon');
  const orderQty = metric.orderQuantity ?? 0;
  const p0Count = metric.p0OrderSkuCount ?? 0;
  const colorDisplay = value.color ? td(value.color) : t('未录颜色', 'Unrecorded Color');

  return (
    <div className="four-country-replenishment-color-row" data-open={isEffectiveOpen || undefined}>
      <div className="four-country-replenishment-color-main">
        <div className="four-country-replenishment-color-top">
          <strong className="four-country-replenishment-color-title">{colorDisplay}</strong>
          <span className="four-country-replenishment-pill-group">
            {isAllHold ? (
              <HudStatusBadge variant="neutral" status={t('特殊情况 · 暂停动作', 'Special Case · Paused')} />
            ) : colorRisk === '该色全淘汰' || metric.retainedSkuCount === 0 ? (
              <HudStatusBadge variant="neutral" status={t('该色全淘汰', 'Color Eliminated')} />
            ) : colorRisk === '该色断货' ? (
              <HudStatusBadge
                variant="alarm"
                status={
                  metric.cannotReachCutCount > 0
                    ? tf('该色断货 ({out}/{total}码全断)', 'Color Out ({out}/{total} sizes)', {
                        out: metric.cannotReachCutCount,
                        total: metric.retainedSkuCount,
                      })
                    : t('该色断货', 'Color Out')
                }
              />
            ) : colorRisk === '该色断码' || metric.cannotReachCutCount > 0 ? (
              <HudStatusBadge
                variant="warning"
                status={
                  metric.cannotReachCutCount > 0
                    ? tf('该色断码 ({out}/{total}码会断)', 'Size Break ({out}/{total} sizes)', {
                        out: metric.cannotReachCutCount,
                        total: metric.retainedSkuCount,
                      })
                    : t('该色断码', 'Size Break')
                }
              />
            ) : metric.realDaily <= 0 ? (
              <HudStatusBadge variant="neutral" status={t('无销量不可判', 'No Sales')} />
            ) : (
              <HudStatusBadge variant="safe" status={tf('能卖过 {date}', 'Covers {date}', { date: cutDateLabel })} />
            )}
            {orderQty > 0 && (
              <HudStatusBadge
                variant="order"
                status={`${tf('建议下单 +{qty}', 'Order +{qty}', { qty: formatBoardNumber(orderQty, 1) })}${p0Count > 0 ? ` (P0×${p0Count})` : ''}`}
              />
            )}
            {metric.allocated > 0 && (
              <HudStatusBadge
                variant="safe"
                status={tf('分货 {qty}', 'Alloc {qty}', { qty: formatBoardNumber(metric.allocated, 1) })}
              />
            )}
            {(metric.targetTooLowCount ?? 0) > 0 && (
              <HudStatusBadge
                variant="below"
                status={`${getFourCountryTargetTooLowLabel()} ${metric.targetTooLowCount}`}
              />
            )}
            {(metric.ratioPendingCount ?? 0) > 0 && (
              <HudStatusBadge variant="warning" status={t('比例待确认', 'Ratio Pending')} />
            )}
            {metric.cutStockoutDays > 0 && (
              <HudStatusBadge
                variant="alarm"
                status={tf('缺货 {days} SKU·天', 'Out {days} SKU-d', { days: metric.cutStockoutDays })}
              />
            )}
            {metric.maxStockoutDays > 0 && (
              <HudStatusBadge
                variant="warning"
                status={tf('最多缺 {days} 天', 'Max {days}d Out', { days: metric.maxStockoutDays })}
              />
            )}
            <HudStatusBadge variant={metric.mainArrivalDate ? 'order' : 'neutral'} status={arrivalLabel} />
            {metric.eliminatedSkuCount > 0 && (
              <HudStatusBadge
                variant="neutral"
                status={tf('{count} 码淘汰', '{count} elim', { count: metric.eliminatedSkuCount })}
              />
            )}
            {urgentShip > 0 && (
              <HudStatusBadge
                variant="alarm"
                status={tf('{label} {count} 码', '{label} ({count})', {
                  label: td('紧急发货'),
                  count: urgentShip,
                })}
              />
            )}
            {urgentReplenish > 0 && (
              <HudStatusBadge
                variant="alarm"
                status={tf('{label} {count} 码', '{label} ({count})', {
                  label: td('紧急补货'),
                  count: urgentReplenish,
                })}
              />
            )}
            {warnShip > 0 && (
              <HudStatusBadge
                variant="warning"
                status={tf('{label} {count} 码', '{label} ({count})', {
                  label: td('发货预警'),
                  count: warnShip,
                })}
              />
            )}
            {warnReplenish > 0 && (
              <HudStatusBadge
                variant="warning"
                status={tf('{label} {count} 码', '{label} ({count})', {
                  label: td('补货预警'),
                  count: warnReplenish,
                })}
              />
            )}
          </span>
        </div>

        <div className="four-country-replenishment-color-sub">
          <span className="four-country-replenishment-color-metrics">
            {t('本地', 'Local')} <b>{formatBoardNumber(metric.localStock, 1)}</b> · {t('在途', 'Transit')}{' '}
            <b>{formatBoardNumber(metric.transitQuantity, 1)}</b> · {t('真实日均', 'Real Daily')}{' '}
            <b>{formatBoardNumber(metric.realDaily, 1)}</b>
            {metric.rhythmDaily !== undefined && (
              <>
                {' '}
                · {t('节奏日均', 'Rhythm Daily')} <b>{formatBoardNumber(metric.rhythmDaily, 1)}</b>
              </>
            )}{' '}
            · {t('分到', 'Alloc')} <b>{formatBoardNumber(metric.allocated, 1)}</b> · {t('下单', 'Order')}{' '}
            <b>{formatBoardNumber(orderQty, 1)}</b>
          </span>
          <span className="four-country-replenishment-color-metrics">
            {t('会断', 'Out')} <b>{metric.cannotReachCutCount}/{metric.retainedSkuCount}</b> {t('码', 'sz')} ·{' '}
            {t('最晚卖到', 'Sell-Until')} <b>{sellUntilText}</b>
          </span>
          <Button
            type="button"
            variant="outline"
            className="four-country-replenishment-color-toggle fcr-btn-tier4"
            onClick={() => setOpen((prev) => !prev)}
          >
            {isEffectiveOpen ? t('收起明细', 'Hide Details') : t('轨迹 / 明细', 'Track / Details')}
          </Button>
        </div>
      </div>

      {isEffectiveOpen && (
        <div className="four-country-replenishment-color-body">
          {!hideInlineChart &&
            (metric.retainedSkuCount > 0 && chart ? (
              <DualTrackInventoryChart
                {...chart}
                baseDate={snapshot.baseDate}
                firstStockoutDate={metric.firstStockoutDate}
                rhythmStockoutDate={metric.rhythmStockoutDate ?? null}
                realDaily={metric.realDaily}
                rhythmDaily={metric.rhythmDaily}
                active={active}
                height={152}
                label={tf('颜色双轨库存模拟 · {color}', 'Color Dual-Track Simulation · {color}', {
                  color: colorDisplay,
                })}
              />
            ) : (
              metric.retainedSkuCount === 0 && (
                <p className="four-country-replenishment-muted">
                  {t('该色全部淘汰，不参与单色库存测算。', 'All sizes in this color are eliminated.')}
                </p>
              )
            ))}
          <StyleDetailSkuTable
            rows={filteredRows}
            country={country}
            snapshot={snapshot}
            active={active}
            trackMode={trackMode}
            expandedSku={expandedSku}
            onToggleExpandSku={onToggleExpandSku}
          />
        </div>
      )}
    </div>
  );
}

export function StyleDetailCountryPanel({
  value,
  snapshot,
  active,
  selectedColor = 'all',
  sizeFilter = 'all',
  trackMode = 'rhythm',
  initialSku,
}: {
  value: FourCountryReplenishmentCountryView;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  selectedColor?: string;
  sizeFilter?: SizeQuickFilter;
  trackMode?: SkuTableTrackMode;
  initialSku?: string;
}) {
  const { isEn, t, tf, td, tc } = useLocale();
  const [expandedSku, setExpandedSku] = useState<string | null>(() => initialSku ?? null);
  const [highlightedArrivalDate, setHighlightedArrivalDate] = useState<string | null>(null);
  const country = value.country;

  useEffect(() => {
    if (initialSku) setExpandedSku(initialSku);
  }, [initialSku]);

  const focusedColorView = useMemo(
    () => (selectedColor !== 'all' ? value.colors.find((item) => item.color === selectedColor) : undefined),
    [value.colors, selectedColor],
  );
  const activeRows = useMemo(
    () => (selectedColor !== 'all' ? (focusedColorView?.rows ?? []) : value.rows),
    [selectedColor, focusedColorView, value.rows],
  );
  const activeProjection = selectedColor !== 'all' ? focusedColorView?.projection : value.projection;
  const metric = useMemo(
    () =>
      selectedColor !== 'all'
        ? (focusedColorView?.metrics ?? summarizeFourCountryReplenishmentBoardRows([], country))
        : value.metrics,
    [selectedColor, focusedColorView, value.metrics, country],
  );

  const allHold = isFourCountryReplenishmentActionJudgmentPaused(activeRows, country);
  const actionMetric = (content: string) =>
    allHold ? t('特殊情况，暂停判断', 'Special Case · Paused') : content;
  const allocationIssues = [
    ...new Set(activeRows.flatMap((row) => row.countries[country].issues.filter((issue) => issue.includes('暂停自动分配')))),
  ];

  const chart = useMemo(
    () =>
      active
        ? selectFourCountryReplenishmentChartData(snapshot, activeRows, country, activeProjection)
        : {
            stock: [],
            bands: [],
            arrivals: [],
            batches: activeProjection?.batches ?? [],
            pooled: false,
            includesEliminated: false,
          },
    [snapshot, activeRows, activeProjection, country, active],
  );

  // 合并该国生产批的 6 档瀑布与拉平终点摘要
  const countryBatchDetails = useMemo(() => {
    const map = new Map<
      string,
      {
        shipmentDate: string;
        arrivalDate: string;
        quantity: number;
        levels: Set<string>;
        leveledEndDates: Set<string>;
      }
    >();
    for (const row of activeRows) {
      for (const batch of row.production.batches) {
        const qty = batch.allocated[country];
        if (qty <= 0) continue;
        const arrivalDate = batch.arrivalDates[country];
        const key = `${batch.shipmentDate}:${arrivalDate}`;
        let entry = map.get(key);
        if (!entry) {
          entry = {
            shipmentDate: batch.shipmentDate,
            arrivalDate,
            quantity: 0,
            levels: new Set(),
            leveledEndDates: new Set(),
          };
          map.set(key, entry);
        }
        entry.quantity += qty;
        entry.levels.add(batch.level);
        if (batch.leveledEndDate) entry.leveledEndDates.add(batch.leveledEndDate);
      }
    }
    return [...map.values()].sort((a, b) => a.shipmentDate.localeCompare(b.shipmentDate));
  }, [activeRows, country]);

  const completeColors = value.colors.filter((color) =>
    fourCountryReplenishmentIsCompleteGroup(color.rows, color.projection),
  );
  const brokenColors = completeColors.filter((color) => color.projection?.colorRisk === '该色断货').length;
  const missingColors = completeColors.filter((color) =>
    ['该色断码', '该色断货'].includes(color.projection?.colorRisk ?? ''),
  ).length;
  const cutDateShort = fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5);
  const colorSummaryText =
    selectedColor !== 'all'
      ? focusedColorView?.projection?.colorRisk
        ? td(focusedColorView.projection.colorRisk)
        : t('单色视图', 'Color View')
      : completeColors.length === value.colors.length
        ? tf('断码 {missing}/{total} 色 · 断货 {broken} 色', 'Size Break {missing}/{total} · Out {broken} colors', {
            missing: missingColors,
            total: value.colors.length,
            broken: brokenColors,
          })
        : t('部分颜色筛选，见下方', 'Partial color filter; see below');
  const orderQuantity = metric.orderQuantity ?? 0;
  const p0OrderSkuCount = metric.p0OrderSkuCount ?? 0;
  const nextOrderDate = metric.nextOrderDate ?? null;
  const preCutStockoutCount = metric.preCutStockoutCount ?? metric.cannotReachCutCount;
  const ratioPendingCount = metric.ratioPendingCount ?? 0;
  const shippingCapped =
    metric.shippingCoverageCapped ??
    (metric.shippingCoverageDays !== null &&
      metric.shippingCoverageDays !== undefined &&
      metric.shippingCoverageDays >= 400);
  const fullCapped =
    metric.fullCoverageCapped ??
    (metric.fullCoverageDays !== null &&
      metric.fullCoverageDays !== undefined &&
      metric.fullCoverageDays >= 400);
  const shippingCoverageText =
    metric.shippingCoverageDays === null || metric.shippingCoverageDays === undefined
      ? t('不可判', 'N/A')
      : `${shippingCapped ? '≥' : ''}${tf('{days} 天', '{days}d', { days: formatBoardNumber(metric.shippingCoverageDays, 1) })}`;
  const fullCoverageText =
    metric.fullCoverageDays === null || metric.fullCoverageDays === undefined
      ? t('不可判', 'N/A')
      : `${fullCapped ? '≥' : ''}${tf('{days} 天', '{days}d', { days: formatBoardNumber(metric.fullCoverageDays, 1) })}`;
  const visibleColors = useMemo(
    () => (selectedColor !== 'all' ? value.colors.filter((color) => color.color === selectedColor) : value.colors),
    [value.colors, selectedColor],
  );
  const logisticsDays = REPLENISHMENT_V9_PARAMETERS.logisticsDays[country];
  const isEliminatedCountry = metric.retainedSkuCount === 0;
  const countryName = tc(decisionCountryByCode(country).name);

  if (isEliminatedCountry) {
    const eliminatedColorCount = value.colors.length;
    const isScopedEliminatedColor = selectedColor !== 'all' && value.metrics.retainedSkuCount > 0;
    const eliminatedProdQty = isScopedEliminatedColor
      ? 0
      : activeRows.reduce((sum, row) => sum + row.production.totalQuantity, 0);
    return (
      <section
        className="four-country-replenishment-country-panel is-eliminated-country"
        data-eliminated-country="true"
        aria-label={tf('{country}款号库存详情', '{country} Style Inventory Details', { country: countryName })}
      >
        <header className="four-country-replenishment-country-header">
          <div className="four-country-replenishment-country-header-main">
            <strong>{countryName}</strong>
            <PositionBadge tier={metric.tiers.join('/')} mini />
            <span>{tf('物流 {days} 天', 'Transit {days}d', { days: logisticsDays })}</span>
            <HudStatusBadge
              variant="neutral"
              status={
                isScopedEliminatedColor
                  ? t('聚焦色淘汰 · 不参与测算', 'Focused Color Eliminated · Excluded')
                  : tf('该站 {count}/{total} 色淘汰 · 不参与测算', '{count}/{total} Colors Eliminated · Excluded', {
                      count: eliminatedColorCount,
                      total: eliminatedColorCount,
                    })
              }
            />
            {selectedColor !== 'all' && (
              <HudStatusBadge
                variant="order"
                status={tf('聚焦：{color}', 'Focus: {color}', { color: td(selectedColor) })}
              />
            )}
          </div>
        </header>

        <dl className="fcr-eliminated-country-summary">
          <div>
            <dt>{t('淘汰本地库存', 'Eliminated Local')}</dt>
            <dd>{formatBoardNumber(metric.eliminatedLocalStock, 1)}</dd>
          </div>
          <div>
            <dt>{t('淘汰在途', 'Eliminated Transit')}</dt>
            <dd>{formatBoardNumber(metric.eliminatedTransitQuantity, 1)}</dd>
          </div>
          <div>
            <dt>{t('淘汰生产在途', 'Eliminated Prod.')}</dt>
            <dd>{formatBoardNumber(eliminatedProdQty, 1)}</dd>
          </div>
          <div>
            <dt>{t('参与断货测算', 'Risk Scope')}</dt>
            <dd>{tf('{count} 码', '{count} sizes', { count: 0 })}</dd>
          </div>
        </dl>

        <details className="fcr-eliminated-colors-details">
          <summary>
            {tf('淘汰颜色明细（{count} 色 · 点击展开本地与在途）', 'Eliminated Color Details ({count} colors · click to expand)', {
              count: visibleColors.length,
            })}
          </summary>
          <div className="fcr-eliminated-colors-body">
            {visibleColors.length > 0 ? (
              visibleColors.map((color) => (
                <StyleDetailColorSection
                  key={color.color}
                  value={color}
                  country={country}
                  snapshot={snapshot}
                  active={active}
                  forceOpen={selectedColor !== 'all'}
                  hideInlineChart
                  sizeFilter={sizeFilter}
                  trackMode={trackMode}
                  expandedSku={expandedSku}
                  onToggleExpandSku={(sku) => setExpandedSku((prev) => (prev === sku ? null : sku))}
                />
              ))
            ) : (
              <p className="four-country-replenishment-muted">
                {tf('该国家暂无「{color}」颜色的尺码数据。', 'No size data for color "{color}" at this site.', {
                  color: td(selectedColor),
                })}
              </p>
            )}
          </div>
        </details>
      </section>
    );
  }

  return (
    <section
      className="four-country-replenishment-country-panel"
      aria-label={tf('{country}款号库存详情', '{country} Style Inventory Details', { country: countryName })}
    >
      <header className="four-country-replenishment-country-header">
        <div className="four-country-replenishment-country-header-main">
          <strong>{countryName}</strong>
          <PositionBadge tier={metric.tiers.join('/')} mini />
          <span>{tf('物流 {days} 天', 'Transit {days}d', { days: logisticsDays })}</span>
          <HudStatusBadge
            variant={
              allHold
                ? 'neutral'
                : metric.currentStockoutCount > 0
                  ? 'alarm'
                  : metric.realDaily <= 0
                    ? 'neutral'
                    : metric.firstStockoutDate
                      ? 'warning'
                      : 'safe'
            }
            status={
              allHold
                ? t('特殊情况 · 暂停动作', 'Special Case · Paused')
                : metric.currentStockoutCount > 0
                  ? t('当前有尺码缺货', 'Size Stockout')
                  : metric.realDaily <= 0
                    ? t('无销量不可判', 'No Sales')
                    : metric.firstStockoutDate
                      ? t('预计会断码', 'Projected Size Break')
                      : t('不断货', 'In Stock')
            }
          />
          {selectedColor !== 'all' && (
            <HudStatusBadge
              variant="order"
              status={tf('聚焦：{color}', 'Focus: {color}', { color: td(selectedColor) })}
            />
          )}
          {(metric.targetTooLowCount ?? 0) > 0 && (
            <HudStatusBadge
              variant="below"
              status={`${getFourCountryTargetTooLowLabel()} ${metric.targetTooLowCount}`}
              title={getFourCountryTargetTooLowDescription()}
            />
          )}
          {ratioPendingCount > 0 && (
            <HudStatusBadge
              variant="warning"
              status={tf('比例待确认 {count} 码', 'Ratio Pending ({count})', { count: ratioPendingCount })}
              title={t(
                '缺少确认颜色比例，已按在售色动销占比兜底测算建议下单量',
                'Confirmed color ratio missing; recommended orders fallback to active color sales mix',
              )}
            />
          )}
          {metric.eliminatedSkuCount > 0 && (
            <HudStatusBadge
              variant="neutral"
              status={tf('含 {count} 淘汰码', '{count} Elim. Sizes', { count: metric.eliminatedSkuCount })}
            />
          )}
        </div>

        {!allHold && (
          <div className="four-country-replenishment-country-warning-pills">
            {(['紧急发货', '紧急补货', '发货预警', '补货预警', 'SKU断货'] as const).map((warn) => {
              const count = metric.warnings?.[warn] ?? 0;
              if (count <= 0) return null;
              return (
                <HudStatusBadge
                  key={warn}
                  variant={warn.includes('紧急') ? 'alarm' : warn.includes('预警') ? 'warning' : 'order'}
                  status={tf('{warn} {count} 码', '{warn} ({count})', { warn: td(warn), count })}
                />
              );
            })}
          </div>
        )}
      </header>

      <div className="four-country-replenishment-decision-cards">
        <div className="four-country-replenishment-decision-card">
          <h4>{t('供给与双轨动销', 'Supply & Dual-Track Sales')}</h4>
          <dl className="four-country-replenishment-decision-dl">
            <div>
              <dt>{t('本地保留', 'Local Stock')}</dt>
              <dd>{formatBoardNumber(metric.localStock, 1)}</dd>
            </div>
            <div>
              <dt>{t('实际在途', 'In Transit')}</dt>
              <dd>{formatBoardNumber(metric.transitQuantity, 1)}</dd>
            </div>
            <div>
              <dt>{t('共享池分到', 'Pool Alloc')}</dt>
              <dd>
                {formatBoardNumber(metric.allocated, 1)}
                <small>{tf('{count} 批', '{count} batches', { count: countryBatchDetails.length })}</small>
              </dd>
            </div>
            <div>
              <dt>{t('真实日均', 'Real Daily')}</dt>
              <dd>
                {formatBoardNumber(metric.realDaily, 1)}
                {metric.rhythmDaily !== undefined && (
                  <small>
                    {tf('节奏 {val}', 'Rhythm {val}', { val: formatBoardNumber(metric.rhythmDaily, 1) })}
                  </small>
                )}
              </dd>
            </div>
          </dl>
          <div className="fcr-decision-card-foot">
            {tf('折合月销 {qty} 双', 'Eq. Monthly Sales {qty} prs', {
              qty: formatBoardNumber(calculateFourCountryReplenishmentMonthlySales(metric.realDaily), 0),
            })}
          </div>
        </div>

        <div
          className="four-country-replenishment-decision-card"
          data-tone={metric.cutLostSales > 0 ? 'danger' : undefined}
        >
          <h4>{t('断码与丢单风险', 'Stockout & Lost Sales Risk')}</h4>
          <dl className="four-country-replenishment-decision-dl">
            <div>
              <dt>{tf('到 {date} 前会断货', 'Out Before {date}', { date: cutDateShort })}</dt>
              <dd>
                {actionMetric(
                  tf('{out} / {total} 码', '{out} / {total} sz', {
                    out: preCutStockoutCount,
                    total: metric.retainedSkuCount,
                  }),
                )}
                {!allHold && (
                  <small>
                    {tf('到仓日仍缺 {count} 码', 'Out on Arrival {count} sz', {
                      count: metric.cannotReachCutCount,
                    })}
                  </small>
                )}
              </dd>
            </div>
            <div>
              <dt>{t('首次缺货', 'First Stockout')}</dt>
              <dd>
                {metric.firstStockoutDate ? metric.firstStockoutDate.slice(2) : '—'}
                <small>
                  {tf('节奏 {date}', 'Rhythm {date}', {
                    date: metric.rhythmStockoutDate ? metric.rhythmStockoutDate.slice(2) : '—',
                  })}
                </small>
              </dd>
            </div>
            <div>
              <dt>{t('缺货 SKU·天', 'Out SKU-Days')}</dt>
              <dd>
                {formatBoardNumber(metric.cutStockoutDays, 0)}
                <small>
                  {tf('≤{date} · 最长 {days} 天', '<={date} · Max {days}d', {
                    date: cutDateShort,
                    days: metric.maxStockoutDays,
                  })}
                </small>
              </dd>
            </div>
            <div>
              <dt>{t('到仓前丢单', 'Pre-Arrival Lost')}</dt>
              <dd className={metric.cutLostSales > 0 ? 'four-country-replenishment-cell-danger' : undefined}>
                {formatBoardNumber(metric.cutLostSales, 1)}
                <span className="fcr-kpi-unit">{isEn ? ' prs' : ' 双'}</span>
                <small>
                  {t('卖到', 'Until')} {metric.sellUntilCapped ? '≥' : ''}
                  {metric.sellUntilDate ? metric.sellUntilDate.slice(2) : t('不可判', 'N/A')}
                </small>
              </dd>
            </div>
          </dl>
          <div className="fcr-decision-card-foot">
            {allHold ? t('特殊情况 · 暂停动作判断', 'Special Case · Paused') : colorSummaryText}
          </div>
        </div>

        <div
          className="four-country-replenishment-decision-card"
          data-tone={orderQuantity > 0 && !allHold ? 'primary' : undefined}
        >
          <h4>{t('V10 建议下单行动', 'V10 Recommended Action')}</h4>
          <dl className="four-country-replenishment-decision-dl">
            <div>
              <dt>{t('建议下单总量', 'Rec. Order Qty')}</dt>
              <dd className={orderQuantity > 0 && !allHold ? 'four-country-replenishment-hi' : undefined}>
                {allHold ? (
                  actionMetric(tf('{qty} 双', '{qty} prs', { qty: formatBoardNumber(orderQuantity, 1) }))
                ) : (
                  <>
                    {formatBoardNumber(orderQuantity, 1)}
                    <span className="fcr-kpi-unit">{isEn ? ' prs' : ' 双'}</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>{t('P0 必下码数', 'P0 Must-Order Sizes')}</dt>
              <dd className={p0OrderSkuCount > 0 && !allHold ? 'four-country-replenishment-cell-danger' : undefined}>
                {actionMetric(tf('{count} 码', '{count} sz', { count: p0OrderSkuCount }))}
              </dd>
            </div>
            <div>
              <dt>{t('首个下单日', 'First Order Date')}</dt>
              <dd>{allHold ? '—' : nextOrderDate || t('无需下单', 'No Order Needed')}</dd>
            </div>
            <div>
              <dt>{t('发货 / 全供给', 'Ship / Full Cov.')}</dt>
              <dd>
                {shippingCoverageText}
                <small>{tf('全供给 {cov}', 'Full {cov}', { cov: fullCoverageText })}</small>
              </dd>
            </div>
          </dl>
          <div className="fcr-decision-card-foot">
            {metric.mainArrivalDate
              ? tf('主力到仓 {date}', 'Main Arrival {date}', { date: metric.mainArrivalDate.slice(5) })
              : t('暂无主力到仓', 'No Main Arrival')}
          </div>
        </div>
      </div>

      <DualTrackInventoryChart
        {...chart}
        baseDate={snapshot.baseDate}
        firstStockoutDate={metric.firstStockoutDate}
        rhythmStockoutDate={metric.rhythmStockoutDate ?? null}
        realDaily={metric.realDaily}
        rhythmDaily={metric.rhythmDaily}
        targetTooLow={Boolean((metric.targetTooLowCount ?? 0) > 0)}
        active={active}
        highlightedArrivalDate={highlightedArrivalDate}
        label={
          selectedColor !== 'all'
            ? tf('颜色双轨库存模拟 · {color}', 'Color Dual-Track Simulation · {color}', {
                color: td(selectedColor),
              })
            : t('款号双轨库存模拟', 'Style Dual-Track Simulation')
        }
      />

      <div className="four-country-replenishment-batch-section">
        <div className="four-country-replenishment-batch-header">
          <h3>{t('生产货 · 表5B 预计出货 → 到仓批次（共享池分到该国）', 'Production · Table 5B Ship -> Arrival Batches (Pool Alloc)')}</h3>
          {countryBatchDetails.length > 0 && (
            <small className="four-country-replenishment-muted">
              {t('悬停或点击批次行可在上方双轨图联动高亮到仓节点', 'Hover or click a batch row to highlight its arrival node on the chart')}
            </small>
          )}
        </div>
        {countryBatchDetails.length ? (
          <>
            <div
              className="four-country-replenishment-table-scroll fcr-batch-table-scroll"
              tabIndex={0}
              role="region"
              aria-label={t('生产货到仓批次表', 'Production Arrival Batches Table')}
            >
              <table className="four-country-replenishment-table four-country-replenishment-batch-table">
                <thead>
                  <tr>
                    <th>{t('预计出货日（表5B）', 'Est. Ship Date (T5B)')}</th>
                    <th className="text-right">{t('分到数量', 'Alloc Qty')}</th>
                    <th>{t('到仓日', 'Arrival Date')}</th>
                    <th>{t('6 档瀑布档位', 'Waterfall Tier')}</th>
                    <th>{t('距基准', 'Offset')}</th>
                    <th>{t('拉平终点日', 'Leveled End Date')}</th>
                  </tr>
                </thead>
                <tbody>
                  {countryBatchDetails.map((batch) => {
                    const dayDiff = Math.round(
                      (Date.parse(batch.shipmentDate) - Date.parse(snapshot.baseDate)) / 86400000,
                    );
                    const isHighlighted = highlightedArrivalDate === batch.arrivalDate;
                    const levels = [...batch.levels] as Array<
                      Parameters<typeof fourCountryReplenishmentWaterfallLabel>[0]
                    >;
                    const endDates = [...batch.leveledEndDates].sort();
                    return (
                      <tr
                        key={`${batch.shipmentDate}:${batch.arrivalDate}`}
                        data-highlighted={isHighlighted || undefined}
                        onMouseEnter={() => setHighlightedArrivalDate(batch.arrivalDate)}
                        onMouseLeave={() =>
                          setHighlightedArrivalDate((current) =>
                            current === batch.arrivalDate ? null : current,
                          )
                        }
                        onClick={() =>
                          setHighlightedArrivalDate((current) =>
                            current === batch.arrivalDate ? null : batch.arrivalDate,
                          )
                        }
                      >
                        <td>
                          <strong>{batch.shipmentDate}</strong>
                          {dayDiff < 0 && (
                            <HudStatusBadge variant="safe" status={t('已出货', 'Shipped')} className="ml-1" />
                          )}
                        </td>
                        <td className="text-right four-country-replenishment-hi">
                          {formatBoardNumber(batch.quantity, 1)}
                        </td>
                        <td className="four-country-replenishment-hi">{batch.arrivalDate}</td>
                        <td>
                          <div className="four-country-replenishment-cell-badges">
                            {levels.map((lvl) => (
                              <HudStatusBadge
                                key={String(lvl)}
                                variant={isFourCountryWaterfallDanger(lvl) ? 'alarm' : 'neutral'}
                                status={fourCountryReplenishmentWaterfallLabel(lvl, { short: true })}
                              />
                            ))}
                          </div>
                        </td>
                        <td className="four-country-replenishment-muted-cell">
                          {dayDiff <= 0
                            ? tf('早 {days} 天', '{days}d ago', { days: -dayDiff })
                            : tf('{days} 天后', 'in {days}d', { days: dayDiff })}
                        </td>
                        <td className="fcr-batch-end-dates-cell">
                          {endDates.length ? endDates.join(' ~ ') : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="four-country-replenishment-batch-footer">
              {t('分到合计', 'Total Allocated')}{' '}
              <strong>
                {formatBoardNumber(
                  countryBatchDetails.reduce((sum, item) => sum + item.quantity, 0),
                  1,
                )}
              </strong>{' '}
              {tf('双 · 到仓日 = 预计出货日 + {days} 天物流', 'prs · Arrival = Est. Ship Date + {days}d Transit', {
                days: logisticsDays,
              })}
            </div>
          </>
        ) : (
          <p className="four-country-replenishment-muted">
            {t('该款在该国暂无分到的生产批次。', 'No production batches allocated to this style at this site.')}
          </p>
        )}
      </div>

      <div className="fcr-country-bottom-section">
        {metric.eliminatedSkuCount > 0 && (
          <p className="four-country-replenishment-input-notice">
            {tf(
              '{count} 码淘汰；另有淘汰本地 {local}、在途 {transit} 双。保留 SKU 风险排除这些货；完整合并池图含淘汰供给。',
              '{count} sizes eliminated; eliminated local {local}, transit {transit} prs. Retained SKU risk excludes these; full pooled chart includes eliminated supply.',
              {
                count: metric.eliminatedSkuCount,
                local: formatBoardNumber(metric.eliminatedLocalStock, 1),
                transit: formatBoardNumber(metric.eliminatedTransitQuantity, 1),
              },
            )}
          </p>
        )}
        {metric.holdSkuCount > 0 && (
          <p className="four-country-replenishment-input-notice">
            {tf('特殊情况 {count} 码：{note}。', 'Special Case {count} sz: {note}.', {
              count: metric.holdSkuCount,
              note: getFourCountryIndonesiaHoldNote(),
            })}
          </p>
        )}
        {ratioPendingCount > 0 && (
          <p className="four-country-replenishment-input-notice">
            {tf(
              '比例待确认 {count} 码：缺少颜色确认比例，已按同款在售色动销占比兜底测算分货与下单建议，请到比例维护页核对确认。',
              'Ratio Pending ({count} sz): missing confirmed color ratio; allocation and orders use active color sales mix fallback. Please verify in Ratio Maintenance.',
              { count: ratioPendingCount },
            )}
          </p>
        )}
        {allocationIssues.length > 0 && (
          <details open className="four-country-replenishment-allocation-notice">
            <summary>{t('自动分货暂停 · 配置待复核', 'Auto-Allocation Paused · Config Review Required')}</summary>
            <ul>
              {allocationIssues.map((issue) => (
                <li key={issue}>{td(issue)}</li>
              ))}
            </ul>
            <Button asChild variant="outline" className="fcr-btn-tier2 mt-2">
              <Link to={INVENTORY_ROUTES.reorderAllocationConfig}>
                {t('检查颜色比例与尺码曲线', 'Check Color Ratio & Size Curve')}
              </Link>
            </Button>
          </details>
        )}

        <h3>{t('颜色详情 · 展开查看尺码升序明细与原地双轨图', 'Color Breakdown · Expand for Size Details & Inline Chart')}</h3>
        {visibleColors.length > 0 ? (
          visibleColors.map((color) => (
            <StyleDetailColorSection
              key={color.color}
              value={color}
              country={country}
              snapshot={snapshot}
              active={active}
              forceOpen={selectedColor !== 'all'}
              hideInlineChart={selectedColor !== 'all'}
              sizeFilter={sizeFilter}
              trackMode={trackMode}
              expandedSku={expandedSku}
              onToggleExpandSku={(sku) => setExpandedSku((prev) => (prev === sku ? null : sku))}
            />
          ))
        ) : (
          <p className="four-country-replenishment-muted">
            {tf('该国家暂无「{color}」颜色的尺码数据。', 'No size data for color "{color}" at this site.', {
              color: td(selectedColor),
            })}
          </p>
        )}
      </div>
    </section>
  );
}

export function StyleDetailDrawer({
  style,
  snapshot,
  active,
  onClose,
  returnFocusTo,
  initialCountry = 'all',
  initialColor = null,
  initialSku,
}: {
  style: FourCountryReplenishmentStyleView;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  onClose: () => void;
  returnFocusTo?: HTMLButtonElement | null;
  initialCountry?: ReplenishmentV9CountryCode | 'all';
  initialColor?: string | null;
  initialSku?: string;
}) {
  const { t, tf, td, tc } = useLocale();
  const displayStyle = formatDisplayStyleCode(style.styleCode);
  const allColors = useMemo(() => [...new Set(style.rows.map((row) => row.color))], [style.rows]);
  const [selectedCountry, setSelectedCountry] = useState<ReplenishmentV9CountryCode | 'all'>(() => {
    if (initialCountry === 'all') return 'all';
    if (initialCountry && style.countries.some((value) => value.country === initialCountry)) {
      return initialCountry;
    }
    return 'all';
  });
  const [selectedColor, setSelectedColor] = useState<string>(() => {
    if (initialColor && allColors.includes(initialColor)) {
      return initialColor;
    }
    return 'all';
  });
  const [sizeFilter, setSizeFilter] = useState<SizeQuickFilter>('all');
  const [trackMode, setTrackMode] = useState<SkuTableTrackMode>('rhythm');
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const countryNavRef = useRef<HTMLDivElement>(null);
  const colorNavRef = useRef<HTMLDivElement>(null);
  const sizeFilterNavRef = useRef<HTMLDivElement>(null);
  const trackModeNavRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialColor && allColors.includes(initialColor)) {
      setSelectedColor(initialColor);
    } else if (initialColor === null) {
      setSelectedColor('all');
    }
  }, [initialColor, allColors]);

  const countryScope =
    selectedCountry === 'all' || !style.countries.some((value) => value.country === selectedCountry)
      ? 'all'
      : selectedCountry;
  const colorScope = selectedColor === 'all' || !allColors.includes(selectedColor) ? 'all' : selectedColor;

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      countryNavRef.current,
      '[aria-pressed="true"]',
      'smooth',
    );
  }, [countryScope]);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      colorNavRef.current,
      '[data-active="true"]',
      'smooth',
    );
  }, [colorScope, mobileControlsOpen]);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      sizeFilterNavRef.current,
      '[data-active="true"]',
      'smooth',
    );
  }, [sizeFilter, mobileControlsOpen]);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      trackModeNavRef.current,
      '[data-active="true"]',
      'smooth',
    );
  }, [trackMode, mobileControlsOpen]);
  const visibleCountries =
    countryScope === 'all'
      ? style.countries
      : style.countries.filter((value) => value.country === countryScope);

  const resolveScopedMetrics = (countryView: FourCountryReplenishmentCountryView) => {
    if (colorScope === 'all') return countryView.metrics;
    const colorView = countryView.colors.find((item) => item.color === colorScope);
    return colorView ? colorView.metrics : summarizeFourCountryReplenishmentBoardRows([], countryView.country);
  };

  const sum = (
    field:
      | 'localStock'
      | 'transitQuantity'
      | 'allocated'
      | 'sales30d'
      | 'realDaily'
      | 'cutLostSales'
      | 'orderQuantity'
      | 'p0OrderSkuCount',
  ) => visibleCountries.reduce((total, value) => total + (resolveScopedMetrics(value)[field] ?? 0), 0);

  const scopedRows = useMemo(() => {
    const baseRows = [
      ...new Map(visibleCountries.flatMap((value) => value.rows).map((row) => [row.sku, row])).values(),
    ];
    return colorScope === 'all' ? baseRows : baseRows.filter((row) => row.color === colorScope);
  }, [visibleCountries, colorScope]);

  const sharedUnallocatedPool = useMemo(
    () => scopedRows.reduce((total, row) => total + row.production.unallocatedQuantity, 0),
    [scopedRows],
  );

  const mobileSecondaryControlCount =
    (colorScope !== 'all' ? 1 : 0) +
    (sizeFilter !== 'all' ? 1 : 0) +
    (trackMode !== 'rhythm' ? 1 : 0);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="four-country-replenishment-modal-overlay" />
        <Dialog.Content
          className="four-country-replenishment-style-modal"
          aria-describedby="four-country-replenishment-style-description"
          onCloseAutoFocus={(event) => {
            if (returnFocusTo?.isConnected) {
              event.preventDefault();
              returnFocusTo.focus({ preventScroll: true });
            }
          }}
        >
          <header className="four-country-replenishment-modal-header">
            <StyleProductThumb src={style.image} styleCode={style.styleCode} />
            <div className="fcr-modal-header-info">
              <div className="four-country-replenishment-detail-title">
                <Dialog.Title>{displayStyle}</Dialog.Title>
                <StyleHomeLink styleCode={style.styleCode} />
                <span className="fcr-modal-subtitle">{t('款号单层控制塔详情', 'Style Control Tower Details')}</span>
                {colorScope !== 'all' && (
                  <HudStatusBadge variant="order" status={tf('颜色：{color}', 'Color: {color}', { color: td(colorScope) })} />
                )}
              </div>
              <Dialog.Description id="four-country-replenishment-style-description">
                {style.category ? td(style.category) : t('未分类', 'Uncategorized')} · {scopedRows.length} SKU ·{' '}
                {style.countries
                  .map(
                    (value) =>
                      `${tc(decisionCountryByCode(value.country).name)} ${value.metrics.tiers.map((item) => td(item)).join('/')}`,
                  )
                  .join(' / ')}
              </Dialog.Description>
              <p className="fcr-modal-base-note">
                {tf(
                  '库存基准 {baseDate} · 预测至 {endDate} · 单层内展开 SKU 轨迹',
                  'Base {baseDate} · Horizon {endDate} · Expand SKU tracks inline',
                  { baseDate: snapshot.baseDate, endDate: snapshot.endDate },
                )}
              </p>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="outline"
                className="fcr-btn-tier2 fcr-modal-close-btn"
                aria-label={t('关闭款号详情', 'Close style details')}
              >
                <X data-icon="inline-start" />
                <span className="fcr-modal-close-label">{t('返回看板', 'Back to Board')}</span>
                <span className="fcr-modal-close-label-short">{t('返回', 'Back')}</span>
              </Button>
            </Dialog.Close>
          </header>

          <div className="fcr-modal-summary-band">
            <p className="fcr-modal-mobile-base-meta">
              {tf('基准 {baseDate} → 预测至 {endDate} · {skus} SKU', 'Base {baseDate} -> {endDate} · {skus} SKUs', {
                baseDate: snapshot.baseDate,
                endDate: snapshot.endDate,
                skus: scopedRows.length,
              })}
            </p>
            <dl className="four-country-replenishment-modal-summary">
              <div className="four-country-replenishment-summary-kpi">
                <dt>{t('本地保留库存', 'Local Stock')}</dt>
                <dd>{formatBoardNumber(sum('localStock'), 1)}</dd>
              </div>
              <div className="four-country-replenishment-summary-kpi">
                <dt>{t('实际在途', 'In Transit')}</dt>
                <dd>{formatBoardNumber(sum('transitQuantity'), 1)}</dd>
              </div>
              <div className="four-country-replenishment-summary-kpi">
                <dt>{t('生产分货', 'Prod. Alloc')}</dt>
                <dd>
                  {formatBoardNumber(sum('allocated'), 1)}
                  <small>{tf('余池 {qty}', 'Pool {qty}', { qty: formatBoardNumber(sharedUnallocatedPool, 1) })}</small>
                </dd>
              </div>
              <div className="four-country-replenishment-summary-kpi">
                <dt>{t('月销', 'Mo. Sales')}</dt>
                <dd>
                  {formatBoardNumber(calculateFourCountryReplenishmentMonthlySales(sum('realDaily')), 1)}
                  <small>{tf('日均 {qty}', 'Daily {qty}', { qty: formatBoardNumber(sum('realDaily'), 1) })}</small>
                </dd>
              </div>
              <div className="four-country-replenishment-summary-kpi" data-tone="danger">
                <dt>{t('到仓前总丢单', 'Pre-Arrival Lost')}</dt>
                <dd>{formatBoardNumber(sum('cutLostSales'), 1)}</dd>
              </div>
              <div className="four-country-replenishment-summary-kpi" data-tone="primary">
                <dt>{t('建议下单总量', 'Rec. Order Qty')}</dt>
                <dd>
                  {formatBoardNumber(sum('orderQuantity'), 1)}
                  <small>{tf('P0必下 {count} 码', 'P0 Must {count} sz', { count: sum('p0OrderSkuCount') })}</small>
                </dd>
              </div>
            </dl>
          </div>

          <div
            className="four-country-replenishment-country-navigation"
            role="group"
            aria-label={t('详情国家范围', 'Detail Site Scope')}
          >
            <div className="fcr-modal-nav-primary">
              <div ref={countryNavRef} className="four-country-replenishment-nav-countries">
                <Button
                  type="button"
                  className="fcr-btn-tier3"
                  variant={countryScope === 'all' ? 'secondary' : 'ghost'}
                  aria-pressed={countryScope === 'all'}
                  onClick={() => setSelectedCountry('all')}
                >
                  {t('当前国家对比', 'Compare All Sites')}
                </Button>
                {style.countries.map((value) => {
                  const warnCount = value.rows.reduce(
                    (acc, row) => acc + countFourCountryReplenishmentActionWarnings(row, value.country),
                    0,
                  );
                  return (
                    <Button
                      key={value.country}
                      type="button"
                      className="fcr-btn-tier3"
                      variant={countryScope === value.country ? 'secondary' : 'ghost'}
                      aria-pressed={countryScope === value.country}
                      onClick={() => setSelectedCountry(value.country)}
                    >
                      {tc(decisionCountryByCode(value.country).name)}
                      <span className="four-country-replenishment-nav-meta">
                        {value.metrics.tiers.map((item) => td(item)).join('/')}
                        {warnCount > 0 ? ` · ${warnCount}` : ''}
                      </span>
                    </Button>
                  );
                })}
              </div>
              <button
                type="button"
                className={`fcr-modal-mobile-filter-toggle fcr-tier3-pill ${
                  mobileControlsOpen || mobileSecondaryControlCount > 0 ? 'is-active' : ''
                }`}
                aria-expanded={mobileControlsOpen}
                aria-label={t('展开颜色与尺码筛选', 'Toggle color & size filters')}
                onClick={() => setMobileControlsOpen((prev) => !prev)}
              >
                <SlidersHorizontal className="fcr-btn-icon" aria-hidden="true" />
                <span>{t('筛选', 'Filters')}</span>
                {mobileSecondaryControlCount > 0 && (
                  <span className="four-country-replenishment-count-pill">{mobileSecondaryControlCount}</span>
                )}
                {mobileControlsOpen ? (
                  <ChevronUp className="fcr-btn-icon" aria-hidden="true" />
                ) : (
                  <ChevronDown className="fcr-btn-icon" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className={`fcr-modal-secondary-filters ${mobileControlsOpen ? 'is-mobile-open' : ''}`}>
              <div
                ref={colorNavRef}
                className="four-country-replenishment-nav-colors"
                role="group"
                aria-label={t('颜色筛选胶囊', 'Color filter pills')}
              >
                <button
                  type="button"
                  className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                  data-active={colorScope === 'all'}
                  aria-pressed={colorScope === 'all'}
                  onClick={() => setSelectedColor('all')}
                >
                  {tf('全部颜色 ({count})', 'All Colors ({count})', { count: allColors.length })}
                </button>
                {allColors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                    data-active={colorScope === color}
                    aria-pressed={colorScope === color}
                    onClick={() => setSelectedColor(colorScope === color ? 'all' : color)}
                  >
                    {color ? td(color) : t('未录颜色', 'Unrecorded Color')}
                  </button>
                ))}
              </div>

              <div
                ref={sizeFilterNavRef}
                className="four-country-replenishment-nav-sizes"
                role="group"
                aria-label={t('尺码状态快筛', 'Size quick filter')}
              >
                {(
                  [
                    ['all', t('全部尺码', 'All Sizes')],
                    ['risk', t('仅看断码/预警', 'Break / Alert Only')],
                    ['order', t('仅看需下单', 'Order Needed Only')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                    data-active={sizeFilter === key}
                    aria-pressed={sizeFilter === key}
                    onClick={() => setSizeFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                ref={trackModeNavRef}
                className="four-country-replenishment-nav-sizes"
                role="group"
                aria-label={t('尺码表展示口径', 'Size table track mode')}
              >
                <button
                  type="button"
                  className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                  data-active={trackMode === 'rhythm'}
                  aria-pressed={trackMode === 'rhythm'}
                  onClick={() => setTrackMode('rhythm')}
                >
                  {t('表内默认：补货节奏轨', 'Table: Replenishment Track')}
                </button>
                <button
                  type="button"
                  className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                  data-active={trackMode === 'real'}
                  aria-pressed={trackMode === 'real'}
                  onClick={() => setTrackMode('real')}
                >
                  {t('表内对照：真实动销轨', 'Table: Real Sales Track')}
                </button>
              </div>

              <span>
                {tf('沿用当前筛选 · {count} SKU', 'Current filters · {count} SKUs', { count: scopedRows.length })}
              </span>
            </div>
          </div>

          <div className="four-country-replenishment-modal-body" key={`${countryScope}:${colorScope}`}>
            {(() => {
              const activeCountries = visibleCountries.filter(
                (value) => resolveScopedMetrics(value).retainedSkuCount > 0,
              );
              const eliminatedCountries = visibleCountries.filter(
                (value) => resolveScopedMetrics(value).retainedSkuCount === 0,
              );
              const primaryCountries = activeCountries.length > 0 ? activeCountries : eliminatedCountries;
              const secondaryEliminated = activeCountries.length > 0 ? eliminatedCountries : [];
              return (
                <>
                  <div
                    className="four-country-replenishment-country-grid"
                    data-single={visibleCountries.length === 1}
                    data-active-count={activeCountries.length}
                  >
                    {primaryCountries.map((value) => (
                      <StyleDetailCountryPanel
                        key={value.country}
                        value={value}
                        snapshot={snapshot}
                        active={active}
                        selectedColor={colorScope}
                        sizeFilter={sizeFilter}
                        trackMode={trackMode}
                        initialSku={initialSku}
                      />
                    ))}
                  </div>
                  {secondaryEliminated.length > 0 && (
                    <div className="fcr-eliminated-country-grid">
                      {secondaryEliminated.map((value) => (
                        <StyleDetailCountryPanel
                          key={value.country}
                          value={value}
                          snapshot={snapshot}
                          active={active}
                          selectedColor={colorScope}
                          sizeFilter={sizeFilter}
                          trackMode={trackMode}
                          initialSku={initialSku}
                        />
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
