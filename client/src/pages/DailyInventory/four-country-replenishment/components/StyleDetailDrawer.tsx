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
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import { PositionBadge } from './TierPositionBadge';
import {
  FOUR_COUNTRY_INDONESIA_HOLD_NOTE,
  FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION,
  FOUR_COUNTRY_TARGET_TOO_LOW_LABEL,
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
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
          <HudStatusBadge variant="order" status={`选轨：${fourCountryReplenishmentTrackLabel(rhythmTrack)}`} />
          {targetTooLow && (
            <HudStatusBadge
              variant="below"
              status={FOUR_COUNTRY_TARGET_TOO_LOW_LABEL}
              title={FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION}
            />
          )}
          {value.ratioPendingConfirmation && (
            <HudStatusBadge
              variant="warning"
              status="比例待确认"
              title="缺少确认颜色比例，已按在售色动销占比兜底测算"
            />
          )}
          <span className="four-country-replenishment-muted">
            日均依据：{value.dailySource} · 目标份额：
            {value.skuShare === null || value.skuShare === undefined
              ? '待确认'
              : `${formatBoardNumber(value.skuShare * 100, 1)}%`}
          </span>
        </div>

        <div className="fcr-inline-track-stats">
          <span>
            真实日均 <b>{formatBoardNumber(value.realDaily, 2)}</b>
          </span>
          <span>
            节奏日均{' '}
            <b>{formatBoardNumber(value.rhythmDaily ?? rhythmMetrics?.rhythmDaily ?? value.realDaily, 2)}</b>
          </span>
          <span>
            发货覆盖{' '}
            <b>
              {value.risk.shippingCoverageCapped ? '≥' : ''}
              {formatBoardNumber(value.risk.shippingCoverageDays, 1)} 天
            </b>
          </span>
          <span>
            全供给覆盖{' '}
            <b>
              {value.risk.fullCoverageCapped ? '≥' : ''}
              {formatBoardNumber(value.risk.fullCoverageDays, 1)} 天
            </b>
          </span>
        </div>
      </div>

      {value.risk.status === 'ELIMINATED' ? (
        <p className="four-country-replenishment-muted">该 SKU 已淘汰，不参与个体库存测算。</p>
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
          label={`${displaySku} 双轨模拟轨迹`}
        />
      ) : (
        <p className="four-country-replenishment-muted">暂无逐日库存模拟数据。</p>
      )}

      <div className="fcr-inline-track-details-grid">
        <div className="fcr-inline-detail-box">
          <h4>缺货段与恢复（真实动销 / 节奏轨）</h4>
          {stockoutSegments.length ? (
            <ul className="four-country-replenishment-segments">
              {stockoutSegments.map((segment) => (
                <li key={segment.startDate}>
                  <strong>{segment.startDate}</strong> → {segment.resumedDate || '预测期内未恢复'}{' '}
                  <span>
                    ({segment.days} 天 · 损失 {formatBoardNumber(segment.lostSales, 1)} 双)
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="four-country-replenishment-muted">
              {value.realDaily > 0 ? '动销预测期内没有缺货段' : '无有效销量，不能据此判定库存充足'}
            </p>
          )}
          {rhythmMetrics && rhythmMetrics.rhythmStockoutSegments.length > 0 && (
            <p className="fcr-rhythm-segment-line">
              节奏轨缺段：
              {rhythmMetrics.rhythmStockoutSegments
                .map((s) => `${s.startDate.slice(5)}→${s.resumedDate ? s.resumedDate.slice(5) : '未恢复'}(${s.days}天)`)
                .join('；')}
            </p>
          )}
        </div>

        <div className="fcr-inline-detail-box">
          <h4>下单测算与输入提示</h4>
          {value.orderPlan?.priority === '暂停' ? (
            <p className="four-country-replenishment-muted">
              建议暂停：{fourCountryReplenishmentPauseReason(value)}
            </p>
          ) : (
            <p className="four-country-replenishment-muted">
              {value.orderPlan?.priority || '无'} ·{' '}
              {fourCountryReplenishmentTrackLabel(value.orderPlan?.track)} · 顺延损失{' '}
              {formatBoardNumber(value.orderPlan?.delayLostSales, 1)} 双
            </p>
          )}
          {orders.length > 0 && (
            <div className="fcr-inline-orders-list">
              {orders.map((order) => (
                <div className="four-country-replenishment-order-card" key={order.orderDate}>
                  <strong>
                    {order.orderDate} 下单 · {formatBoardNumber(order.quantity, 0)} 双
                  </strong>
                  <span>
                    {order.arrivalDate} 到仓 · 覆盖至 {order.windowEndDate} · 余池抵扣{' '}
                    {formatBoardNumber(order.poolDeduction, 0)} 双
                  </span>
                </div>
              ))}
            </div>
          )}
          {value.issues.length > 0 && (
            <ul className="fcr-inline-issues-list">
              {value.issues.map((issue) => (
                <li key={issue}>{issue}</li>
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
  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => compareReplenishmentSizesAsc(a.size, b.size)),
    [rows],
  );

  if (!sortedRows.length) {
    return <p className="four-country-replenishment-muted">当前筛选条件下无匹配尺码。</p>;
  }

  return (
    <div
      className="four-country-replenishment-table-scroll fcr-sku-table-scroll"
      tabIndex={0}
      role="region"
      aria-label="尺码双轨明细表"
    >
      <table className="four-country-replenishment-table fcr-sku-table">
        <thead>
          <tr>
            <th className="fcr-sku-sticky-left">尺码</th>
            <th>SKU</th>
            <th>定性</th>
            <th>预警 / V10标签</th>
            <th className="text-right">本地</th>
            <th className="text-right">在途</th>
            <th className="text-right">{trackMode === 'rhythm' ? '节奏日均' : '真实日均'}</th>
            <th className="text-right">分到生产</th>
            <th>瀑布档位</th>
            <th className="text-right">建议下单</th>
            <th>{trackMode === 'rhythm' ? '节奏断货日' : '动销断货日'}</th>
            <th className="text-right">{trackMode === 'rhythm' ? '节奏缺天' : '缺货天数(≤到仓)'}</th>
            <th>{trackMode === 'rhythm' ? '节奏补货段' : '补货段（断→补）'}</th>
            <th>{trackMode === 'rhythm' ? '节奏卖到' : '货能卖到'}</th>
            <th className="text-right">期末库存</th>
            <th className="text-right">覆盖天数</th>
            <th>出货 → 到仓</th>
            <th className="text-center fcr-sku-sticky-right">双轨轨迹</th>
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
                    <b>{row.size || '未录尺码'}</b>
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
                      status={value.currentStockout ? '当前已缺货' : value.packageStatus}
                    />
                  </td>
                  <td>
                    <div className="four-country-replenishment-cell-badges">
                      {value.risk.status === 'REVIEW_REQUIRED' && (
                        <HudStatusBadge variant="below" status="待复核" />
                      )}
                      {value.risk.warnings.map((warn) => (
                        <HudStatusBadge
                          key={warn}
                          variant={
                            warn.includes('紧急') ? 'alarm' : warn.includes('预警') ? 'warning' : 'order'
                          }
                          status={warn}
                        />
                      ))}
                      {targetTooLow && (
                        <HudStatusBadge
                          variant="below"
                          status={FOUR_COUNTRY_TARGET_TOO_LOW_LABEL}
                          title={FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION}
                        />
                      )}
                      {value.ratioPendingConfirmation && (
                        <HudStatusBadge
                          variant="warning"
                          status="比例待确认"
                          title="缺少确认颜色比例，已按在售色动销占比兜底测算"
                        />
                      )}
                      <span className="fcr-mini-track-tag" title="V10 选轨口径">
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
                        ? `真实 ${formatBoardNumber(value.realDaily, 1)}`
                        : `节奏 ${formatBoardNumber(rhythm?.rhythmDaily ?? value.rhythmDaily ?? value.realDaily, 1)}`}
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
                            ? `拉平终点日：${waterfall.leveledEndDate}`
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
                    {value.currentStockout ? '已缺货' : displayStockoutDate ? displayStockoutDate.slice(5) : '不断货'}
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
                          .map(
                            (segment) =>
                              `${segment.startDate.slice(5)}断 → ${
                                segment.resumedDate ? `${segment.resumedDate.slice(5)}补` : '未恢复'
                              }`,
                          )
                          .join('；')
                      : '—'}
                  </td>
                  <td className="four-country-replenishment-sell-cell">
                    {displaySellCapped ? '≥' : ''}
                    {displaySellUntil
                      ? displaySellUntil.length >= 10
                        ? displaySellUntil.slice(2)
                        : displaySellUntil
                      : '不可判'}
                  </td>
                  <td className="text-right four-country-replenishment-muted-cell">
                    {formatBoardNumber(displayClosing, 1)}
                  </td>
                  <td className="text-right">
                    {formatBoardNumber(displayCoverage, 1)}
                    {displayOverCoverage && <HudStatusBadge variant="warning" status="偏多" className="ml-1" />}
                  </td>
                  <td className="four-country-replenishment-batch-arrival-cell">
                    {row.production.batches
                      .filter((batch) => batch.allocated[country] > 0)
                      .map(
                        (batch) =>
                          `${batch.arrivalDates[country] ? batch.arrivalDates[country].slice(5) : ''}（${formatBoardNumber(
                            batch.allocated[country],
                            1,
                          )}）`,
                      )
                      .join('；') || '—'}
                  </td>
                  <td className="text-center fcr-sku-sticky-right">
                    <button
                      type="button"
                      className="four-country-replenishment-track-btn fcr-btn-tier4"
                      data-active={isExpanded || undefined}
                      aria-expanded={isExpanded}
                      onClick={() => onToggleExpandSku(row.sku)}
                    >
                      {isExpanded ? '收起' : '轨迹'}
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
  const arrivalLabel = metric.mainArrivalDate ? `${metric.mainArrivalDate.slice(5)} 到仓` : '无到仓';
  const sellUntilText = metric.sellUntilDate
    ? metric.sellUntilDate.length > 5
      ? metric.sellUntilDate.slice(2)
      : metric.sellUntilDate
    : '期末后';
  const orderQty = metric.orderQuantity ?? 0;
  const p0Count = metric.p0OrderSkuCount ?? 0;

  return (
    <div className="four-country-replenishment-color-row" data-open={isEffectiveOpen || undefined}>
      <div className="four-country-replenishment-color-main">
        <div className="four-country-replenishment-color-top">
          <strong className="four-country-replenishment-color-title">{value.color || '未录颜色'}</strong>
          <span className="four-country-replenishment-pill-group">
            {isAllHold ? (
              <HudStatusBadge variant="neutral" status="特殊情况 · 暂停动作" />
            ) : colorRisk === '该色全淘汰' || metric.retainedSkuCount === 0 ? (
              <HudStatusBadge variant="neutral" status="该色全淘汰" />
            ) : colorRisk === '该色断货' ? (
              <HudStatusBadge
                variant="alarm"
                status={
                  metric.cannotReachCutCount > 0
                    ? `该色断货 (${metric.cannotReachCutCount}/${metric.retainedSkuCount}码全断)`
                    : '该色断货'
                }
              />
            ) : colorRisk === '该色断码' || metric.cannotReachCutCount > 0 ? (
              <HudStatusBadge
                variant="warning"
                status={
                  metric.cannotReachCutCount > 0
                    ? `该色断码 (${metric.cannotReachCutCount}/${metric.retainedSkuCount}码会断)`
                    : '该色断码'
                }
              />
            ) : metric.realDaily <= 0 ? (
              <HudStatusBadge variant="neutral" status="无销量不可判" />
            ) : (
              <HudStatusBadge variant="safe" status={`能卖过 ${cutDateLabel}`} />
            )}
            {orderQty > 0 && (
              <HudStatusBadge
                variant="order"
                status={`建议下单 +${formatBoardNumber(orderQty, 1)}${p0Count > 0 ? ` (P0×${p0Count})` : ''}`}
              />
            )}
            {metric.allocated > 0 && (
              <HudStatusBadge variant="safe" status={`分货 ${formatBoardNumber(metric.allocated, 1)}`} />
            )}
            {(metric.targetTooLowCount ?? 0) > 0 && (
              <HudStatusBadge variant="below" status={`${FOUR_COUNTRY_TARGET_TOO_LOW_LABEL} ${metric.targetTooLowCount}码`} />
            )}
            {(metric.ratioPendingCount ?? 0) > 0 && (
              <HudStatusBadge variant="warning" status="比例待确认" />
            )}
            {metric.cutStockoutDays > 0 && (
              <HudStatusBadge variant="alarm" status={`缺货 ${metric.cutStockoutDays} SKU·天`} />
            )}
            {metric.maxStockoutDays > 0 && (
              <HudStatusBadge variant="warning" status={`最多缺 ${metric.maxStockoutDays} 天`} />
            )}
            <HudStatusBadge variant={metric.mainArrivalDate ? 'order' : 'neutral'} status={arrivalLabel} />
            {metric.eliminatedSkuCount > 0 && (
              <HudStatusBadge variant="neutral" status={`${metric.eliminatedSkuCount} 码淘汰`} />
            )}
            {urgentShip > 0 && <HudStatusBadge variant="alarm" status={`紧急发货 ${urgentShip} 码`} />}
            {urgentReplenish > 0 && <HudStatusBadge variant="alarm" status={`紧急补货 ${urgentReplenish} 码`} />}
            {warnShip > 0 && <HudStatusBadge variant="warning" status={`发货预警 ${warnShip} 码`} />}
            {warnReplenish > 0 && <HudStatusBadge variant="warning" status={`补货预警 ${warnReplenish} 码`} />}
          </span>
        </div>

        <div className="four-country-replenishment-color-sub">
          <span className="four-country-replenishment-color-metrics">
            本地 <b>{formatBoardNumber(metric.localStock, 1)}</b> · 在途{' '}
            <b>{formatBoardNumber(metric.transitQuantity, 1)}</b> · 真实日均{' '}
            <b>{formatBoardNumber(metric.realDaily, 1)}</b>
            {metric.rhythmDaily !== undefined && (
              <>
                {' '}
                · 节奏日均 <b>{formatBoardNumber(metric.rhythmDaily, 1)}</b>
              </>
            )}{' '}
            · 分到 <b>{formatBoardNumber(metric.allocated, 1)}</b> · 下单{' '}
            <b>{formatBoardNumber(orderQty, 1)}</b>
          </span>
          <span className="four-country-replenishment-color-metrics">
            会断 <b>{metric.cannotReachCutCount}/{metric.retainedSkuCount}</b> 码 · 最晚卖到{' '}
            <b>{sellUntilText}</b>
          </span>
          <Button
            type="button"
            variant="outline"
            className="four-country-replenishment-color-toggle fcr-btn-tier4"
            onClick={() => setOpen((prev) => !prev)}
          >
            {isEffectiveOpen ? '收起明细' : '轨迹 / 明细'}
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
                label={`颜色双轨库存模拟 · ${value.color || '未录颜色'}`}
              />
            ) : (
              metric.retainedSkuCount === 0 && (
                <p className="four-country-replenishment-muted">该色全部淘汰，不参与单色库存测算。</p>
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
  const actionMetric = (content: string) => (allHold ? '特殊情况，暂停判断' : content);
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
      ? (focusedColorView?.projection?.colorRisk ?? '单色视图')
      : completeColors.length === value.colors.length
        ? `断码 ${missingColors}/${value.colors.length} 色 · 断货 ${brokenColors} 色`
        : '部分颜色筛选，见下方';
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
      ? '不可判'
      : `${shippingCapped ? '≥' : ''}${formatBoardNumber(metric.shippingCoverageDays, 1)} 天`;
  const fullCoverageText =
    metric.fullCoverageDays === null || metric.fullCoverageDays === undefined
      ? '不可判'
      : `${fullCapped ? '≥' : ''}${formatBoardNumber(metric.fullCoverageDays, 1)} 天`;
  const visibleColors = useMemo(
    () => (selectedColor !== 'all' ? value.colors.filter((color) => color.color === selectedColor) : value.colors),
    [value.colors, selectedColor],
  );
  const logisticsDays = REPLENISHMENT_V9_PARAMETERS.logisticsDays[country];
  const isEliminatedCountry = metric.retainedSkuCount === 0;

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
        aria-label={`${decisionCountryByCode(country).name}款号库存详情`}
      >
        <header className="four-country-replenishment-country-header">
          <div className="four-country-replenishment-country-header-main">
            <strong>{decisionCountryByCode(country).name}</strong>
            <PositionBadge tier={metric.tiers.join('/')} mini />
            <span>物流 {logisticsDays} 天</span>
            <HudStatusBadge
              variant="neutral"
              status={
                isScopedEliminatedColor
                  ? '聚焦色淘汰 · 不参与测算'
                  : `该站 ${eliminatedColorCount}/${eliminatedColorCount} 色淘汰 · 不参与测算`
              }
            />
            {selectedColor !== 'all' && <HudStatusBadge variant="order" status={`聚焦：${selectedColor}`} />}
          </div>
        </header>

        <dl className="fcr-eliminated-country-summary">
          <div>
            <dt>淘汰本地库存</dt>
            <dd>{formatBoardNumber(metric.eliminatedLocalStock, 1)}</dd>
          </div>
          <div>
            <dt>淘汰在途</dt>
            <dd>{formatBoardNumber(metric.eliminatedTransitQuantity, 1)}</dd>
          </div>
          <div>
            <dt>淘汰生产在途</dt>
            <dd>{formatBoardNumber(eliminatedProdQty, 1)}</dd>
          </div>
          <div>
            <dt>参与断货测算</dt>
            <dd>0 码</dd>
          </div>
        </dl>

        <details className="fcr-eliminated-colors-details">
          <summary>淘汰颜色明细（{visibleColors.length} 色 · 点击展开本地与在途）</summary>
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
                该国家暂无「{selectedColor}」颜色的尺码数据。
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
      aria-label={`${decisionCountryByCode(country).name}款号库存详情`}
    >
      <header className="four-country-replenishment-country-header">
        <div className="four-country-replenishment-country-header-main">
          <strong>{decisionCountryByCode(country).name}</strong>
          <PositionBadge tier={metric.tiers.join('/')} mini />
          <span>物流 {logisticsDays} 天</span>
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
                ? '特殊情况 · 暂停动作'
                : metric.currentStockoutCount > 0
                  ? '当前有尺码缺货'
                  : metric.realDaily <= 0
                    ? '无销量不可判'
                    : metric.firstStockoutDate
                      ? '预计会断码'
                      : '不断货'
            }
          />
          {selectedColor !== 'all' && <HudStatusBadge variant="order" status={`聚焦：${selectedColor}`} />}
          {(metric.targetTooLowCount ?? 0) > 0 && (
            <HudStatusBadge
              variant="below"
              status={`${FOUR_COUNTRY_TARGET_TOO_LOW_LABEL} ${metric.targetTooLowCount}码`}
              title={FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION}
            />
          )}
          {ratioPendingCount > 0 && (
            <HudStatusBadge
              variant="warning"
              status={`比例待确认 ${ratioPendingCount} 码`}
              title="缺少确认颜色比例，已按在售色动销占比兜底测算建议下单量"
            />
          )}
          {metric.eliminatedSkuCount > 0 && (
            <HudStatusBadge variant="neutral" status={`含 ${metric.eliminatedSkuCount} 淘汰码`} />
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
                  status={`${warn} ${count} 码`}
                />
              );
            })}
          </div>
        )}
      </header>

      <div className="four-country-replenishment-decision-cards">
        <div className="four-country-replenishment-decision-card">
          <h4>供给与双轨动销</h4>
          <dl className="four-country-replenishment-decision-dl">
            <div>
              <dt>本地保留</dt>
              <dd>{formatBoardNumber(metric.localStock, 1)}</dd>
            </div>
            <div>
              <dt>实际在途</dt>
              <dd>{formatBoardNumber(metric.transitQuantity, 1)}</dd>
            </div>
            <div>
              <dt>共享池分到</dt>
              <dd>
                {formatBoardNumber(metric.allocated, 1)}
                <small>{countryBatchDetails.length} 批</small>
              </dd>
            </div>
            <div>
              <dt>真实日均</dt>
              <dd>
                {formatBoardNumber(metric.realDaily, 1)}
                {metric.rhythmDaily !== undefined && (
                  <small>节奏 {formatBoardNumber(metric.rhythmDaily, 1)}</small>
                )}
              </dd>
            </div>
          </dl>
          <div className="fcr-decision-card-foot">
            折合月销 {formatBoardNumber(calculateFourCountryReplenishmentMonthlySales(metric.realDaily), 0)} 双
          </div>
        </div>

        <div
          className="four-country-replenishment-decision-card"
          data-tone={metric.cutLostSales > 0 ? 'danger' : undefined}
        >
          <h4>断码与丢单风险</h4>
          <dl className="four-country-replenishment-decision-dl">
            <div>
              <dt>到 {cutDateShort} 前会断货</dt>
              <dd>
                {actionMetric(`${preCutStockoutCount} / ${metric.retainedSkuCount} 码`)}
                {!allHold && <small>到仓日仍缺 {metric.cannotReachCutCount} 码</small>}
              </dd>
            </div>
            <div>
              <dt>首次缺货</dt>
              <dd>
                {metric.firstStockoutDate ? metric.firstStockoutDate.slice(2) : '—'}
                <small>节奏 {metric.rhythmStockoutDate ? metric.rhythmStockoutDate.slice(2) : '—'}</small>
              </dd>
            </div>
            <div>
              <dt>缺货 SKU·天</dt>
              <dd>
                {formatBoardNumber(metric.cutStockoutDays, 0)}
                <small>
                  ≤{cutDateShort} · 最长 {metric.maxStockoutDays} 天
                </small>
              </dd>
            </div>
            <div>
              <dt>到仓前丢单</dt>
              <dd className={metric.cutLostSales > 0 ? 'four-country-replenishment-cell-danger' : undefined}>
                {formatBoardNumber(metric.cutLostSales, 1)}
                <span className="fcr-kpi-unit"> 双</span>
                <small>
                  卖到 {metric.sellUntilCapped ? '≥' : ''}
                  {metric.sellUntilDate ? metric.sellUntilDate.slice(2) : '不可判'}
                </small>
              </dd>
            </div>
          </dl>
          <div className="fcr-decision-card-foot">
            {allHold ? '特殊情况 · 暂停动作判断' : colorSummaryText}
          </div>
        </div>

        <div
          className="four-country-replenishment-decision-card"
          data-tone={orderQuantity > 0 && !allHold ? 'primary' : undefined}
        >
          <h4>V10 建议下单行动</h4>
          <dl className="four-country-replenishment-decision-dl">
            <div>
              <dt>建议下单总量</dt>
              <dd className={orderQuantity > 0 && !allHold ? 'four-country-replenishment-hi' : undefined}>
                {allHold ? (
                  actionMetric(`${formatBoardNumber(orderQuantity, 1)} 双`)
                ) : (
                  <>
                    {formatBoardNumber(orderQuantity, 1)}
                    <span className="fcr-kpi-unit"> 双</span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>P0 必下码数</dt>
              <dd className={p0OrderSkuCount > 0 && !allHold ? 'four-country-replenishment-cell-danger' : undefined}>
                {actionMetric(`${p0OrderSkuCount} 码`)}
              </dd>
            </div>
            <div>
              <dt>首个下单日</dt>
              <dd>{allHold ? '—' : nextOrderDate || '无需下单'}</dd>
            </div>
            <div>
              <dt>发货 / 全供给</dt>
              <dd>
                {shippingCoverageText}
                <small>全供给 {fullCoverageText}</small>
              </dd>
            </div>
          </dl>
          <div className="fcr-decision-card-foot">
            {metric.mainArrivalDate ? `主力到仓 ${metric.mainArrivalDate.slice(5)}` : '暂无主力到仓'}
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
        label={selectedColor !== 'all' ? `颜色双轨库存模拟 · ${selectedColor}` : '款号双轨库存模拟'}
      />

      <div className="four-country-replenishment-batch-section">
        <div className="four-country-replenishment-batch-header">
          <h3>生产货 · 表5B 预计出货 → 到仓批次（共享池分到该国）</h3>
          {countryBatchDetails.length > 0 && (
            <small className="four-country-replenishment-muted">
              悬停或点击批次行可在上方双轨图联动高亮到仓节点
            </small>
          )}
        </div>
        {countryBatchDetails.length ? (
          <>
            <div
              className="four-country-replenishment-table-scroll fcr-batch-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="生产货到仓批次表"
            >
              <table className="four-country-replenishment-table four-country-replenishment-batch-table">
                <thead>
                  <tr>
                    <th>预计出货日（表5B）</th>
                    <th className="text-right">分到数量</th>
                    <th>到仓日</th>
                    <th>6 档瀑布档位</th>
                    <th>距基准</th>
                    <th>拉平终点日</th>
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
                          {dayDiff < 0 && <HudStatusBadge variant="safe" status="已出货" className="ml-1" />}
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
                          {dayDiff <= 0 ? `早 ${-dayDiff} 天` : `${dayDiff} 天后`}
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
              分到合计{' '}
              <strong>
                {formatBoardNumber(
                  countryBatchDetails.reduce((sum, item) => sum + item.quantity, 0),
                  1,
                )}
              </strong>{' '}
              双 · 到仓日 = 预计出货日 + {logisticsDays} 天物流
            </div>
          </>
        ) : (
          <p className="four-country-replenishment-muted">该款在该国暂无分到的生产批次。</p>
        )}
      </div>

      <div className="fcr-country-bottom-section">
        {metric.eliminatedSkuCount > 0 && (
          <p className="four-country-replenishment-input-notice">
            {metric.eliminatedSkuCount} 码淘汰；另有淘汰本地 {formatBoardNumber(metric.eliminatedLocalStock, 1)}、在途{' '}
            {formatBoardNumber(metric.eliminatedTransitQuantity, 1)} 双。保留 SKU 风险排除这些货；完整合并池图含淘汰供给。
          </p>
        )}
        {metric.holdSkuCount > 0 && (
          <p className="four-country-replenishment-input-notice">
            特殊情况 {metric.holdSkuCount} 码：{FOUR_COUNTRY_INDONESIA_HOLD_NOTE}。
          </p>
        )}
        {ratioPendingCount > 0 && (
          <p className="four-country-replenishment-input-notice">
            比例待确认 {ratioPendingCount} 码：缺少颜色确认比例，已按同款在售色动销占比兜底测算分货与下单建议，请到比例维护页核对确认。
          </p>
        )}
        {allocationIssues.length > 0 && (
          <details open className="four-country-replenishment-allocation-notice">
            <summary>自动分货暂停 · 配置待复核</summary>
            <ul>
              {allocationIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
            <Button asChild variant="outline" className="fcr-btn-tier2 mt-2">
              <Link to={INVENTORY_ROUTES.reorderAllocationConfig}>检查颜色比例与尺码曲线</Link>
            </Button>
          </details>
        )}

        <h3>颜色详情 · 展开查看尺码升序明细与原地双轨图</h3>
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
            该国家暂无「{selectedColor}」颜色的尺码数据。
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
                <span className="fcr-modal-subtitle">款号单层控制塔详情</span>
                {colorScope !== 'all' && <HudStatusBadge variant="order" status={`颜色：${colorScope}`} />}
              </div>
              <Dialog.Description id="four-country-replenishment-style-description">
                {style.category} · {scopedRows.length} SKU ·{' '}
                {style.countries
                  .map((value) => `${decisionCountryByCode(value.country).name} ${value.metrics.tiers.join('/')}`)
                  .join(' / ')}
              </Dialog.Description>
              <p className="fcr-modal-base-note">
                库存基准 {snapshot.baseDate} · 预测至 {snapshot.endDate} · 单层内展开 SKU 轨迹
              </p>
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="outline"
                className="fcr-btn-tier2 fcr-modal-close-btn"
                aria-label="关闭款号详情"
              >
                <X data-icon="inline-start" />
                <span className="fcr-modal-close-label">返回看板</span>
                <span className="fcr-modal-close-label-short">返回</span>
              </Button>
            </Dialog.Close>
          </header>

          <div className="fcr-modal-summary-band">
            <p className="fcr-modal-mobile-base-meta">
              基准 {snapshot.baseDate} → 预测至 {snapshot.endDate} · {scopedRows.length} SKU
            </p>
            <dl className="four-country-replenishment-modal-summary">
              <div className="four-country-replenishment-summary-kpi">
                <dt>本地保留库存</dt>
                <dd>{formatBoardNumber(sum('localStock'), 1)}</dd>
              </div>
              <div className="four-country-replenishment-summary-kpi">
                <dt>实际在途</dt>
                <dd>{formatBoardNumber(sum('transitQuantity'), 1)}</dd>
              </div>
              <div className="four-country-replenishment-summary-kpi">
                <dt>生产分货</dt>
                <dd>
                  {formatBoardNumber(sum('allocated'), 1)}
                  <small>余池 {formatBoardNumber(sharedUnallocatedPool, 1)}</small>
                </dd>
              </div>
              <div className="four-country-replenishment-summary-kpi">
                <dt>月销</dt>
                <dd>
                  {formatBoardNumber(calculateFourCountryReplenishmentMonthlySales(sum('realDaily')), 1)}
                  <small>日均 {formatBoardNumber(sum('realDaily'), 1)}</small>
                </dd>
              </div>
              <div className="four-country-replenishment-summary-kpi" data-tone="danger">
                <dt>到仓前总丢单</dt>
                <dd>{formatBoardNumber(sum('cutLostSales'), 1)}</dd>
              </div>
              <div className="four-country-replenishment-summary-kpi" data-tone="primary">
                <dt>建议下单总量</dt>
                <dd>
                  {formatBoardNumber(sum('orderQuantity'), 1)}
                  <small>P0必下 {sum('p0OrderSkuCount')} 码</small>
                </dd>
              </div>
            </dl>
          </div>

          <div className="four-country-replenishment-country-navigation" role="group" aria-label="详情国家范围">
            <div className="fcr-modal-nav-primary">
              <div ref={countryNavRef} className="four-country-replenishment-nav-countries">
                <Button
                  type="button"
                  className="fcr-btn-tier3"
                  variant={countryScope === 'all' ? 'secondary' : 'ghost'}
                  aria-pressed={countryScope === 'all'}
                  onClick={() => setSelectedCountry('all')}
                >
                  当前国家对比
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
                      {decisionCountryByCode(value.country).name}
                      <span className="four-country-replenishment-nav-meta">
                        {value.metrics.tiers.join('/')}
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
                aria-label="展开颜色与尺码筛选"
                onClick={() => setMobileControlsOpen((prev) => !prev)}
              >
                <SlidersHorizontal className="fcr-btn-icon" aria-hidden="true" />
                <span>筛选</span>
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
              <div ref={colorNavRef} className="four-country-replenishment-nav-colors" role="group" aria-label="颜色筛选胶囊">
                <button
                  type="button"
                  className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                  data-active={colorScope === 'all'}
                  aria-pressed={colorScope === 'all'}
                  onClick={() => setSelectedColor('all')}
                >
                  全部颜色 ({allColors.length})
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
                    {color || '未录颜色'}
                  </button>
                ))}
              </div>

              <div ref={sizeFilterNavRef} className="four-country-replenishment-nav-sizes" role="group" aria-label="尺码状态快筛">
                {(
                  [
                    ['all', '全部尺码'],
                    ['risk', '仅看断码/预警'],
                    ['order', '仅看需下单'],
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

              <div ref={trackModeNavRef} className="four-country-replenishment-nav-sizes" role="group" aria-label="尺码表展示口径">
                <button
                  type="button"
                  className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                  data-active={trackMode === 'rhythm'}
                  aria-pressed={trackMode === 'rhythm'}
                  onClick={() => setTrackMode('rhythm')}
                >
                  表内默认：补货节奏轨
                </button>
                <button
                  type="button"
                  className="four-country-replenishment-capsule-btn fcr-btn-tier3"
                  data-active={trackMode === 'real'}
                  aria-pressed={trackMode === 'real'}
                  onClick={() => setTrackMode('real')}
                >
                  表内对照：真实动销轨
                </button>
              </div>

              <span>沿用当前筛选 · {scopedRows.length} SKU</span>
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
