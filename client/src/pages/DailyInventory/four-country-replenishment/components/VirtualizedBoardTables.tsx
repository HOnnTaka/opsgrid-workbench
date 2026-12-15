import { useMemo, useRef, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import {
  FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS,
  type FourCountryReplenishmentNewShipment,
} from '@shared/four-country-replenishment-board';
import {
  fourCountryReplenishmentJudgmentDate,
  fourCountryReplenishmentMatchesWarning,
  fourCountryReplenishmentWarningAdvice,
} from '@shared/four-country-replenishment-board-presentation';
import {
  REPLENISHMENT_V9_COUNTRIES,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import {
  compareReplenishmentRowsV10,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
} from '@shared/style-code-format';
import { HudStatusBadge } from '@/components/ui/HudStatusBadge';
import { useLocale } from '@/i18n';
import { PositionBadge } from './TierPositionBadge';
import {
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
  getFourCountryTargetTooLowLabel,
  isFourCountryWaterfallDanger,
} from '../../four-country-replenishment-display-status';
import type {
  FourCountryReplenishmentColorTableRow,
  FourCountryReplenishmentEntry,
  FourCountryReplenishmentPlanSubView,
  FourCountryReplenishmentStyleTableRow,
  FourCountryReplenishmentTableGranularity,
} from '../types';
import {
  formatBoardNumber,
  getEntryPrimaryWaterfall,
  isEntryTargetTooLow,
} from '../utils/board-selectors';

export const fourCountryReplenishmentEntryKey = (entry: FourCountryReplenishmentEntry) =>
  `${entry.row.sku}|${entry.country}`;

const SSR_FALLBACK_ROW_LIMIT = 50;

function useVirtualTableRows<T>(items: readonly T[], estimateSize: number, getKey: (item: T, idx: number) => string) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateSize,
    overscan: 10,
    getItemKey: (index) => getKey(items[index], index),
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const isMeasured = Boolean(scrollRef.current) && virtualItems.length > 0;
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = isMeasured ? virtualItems[0].start : 0;
  const paddingBottom = isMeasured
    ? Math.max(0, totalSize - virtualItems[virtualItems.length - 1].end)
    : 0;
  const visibleRows = isMeasured
    ? virtualItems.map((item) => ({ item: items[item.index], index: item.index, key: String(item.key) }))
    : items.slice(0, SSR_FALLBACK_ROW_LIMIT).map((item, index) => ({
        item,
        index,
        key: getKey(item, index),
      }));

  return { scrollRef, visibleRows, paddingTop, paddingBottom };
}

function renderSpacerRow(height: number, colSpan: number, position: 'top' | 'bottom') {
  if (height <= 0) return null;
  return (
    <tr key={`__spacer_${position}`} aria-hidden="true" className="fcr-virtual-spacer-row">
      <td colSpan={colSpan} style={{ height }} />
    </tr>
  );
}

export const FOUR_COUNTRY_REPLENISHMENT_GRANULARITY_OPTIONS: ReadonlyArray<{
  key: FourCountryReplenishmentTableGranularity;
  label: string;
}> = [
  { key: 'style', label: '按款汇总' },
  { key: 'color', label: '按色汇总' },
  { key: 'sku', label: '按码明细' },
];

export function GranularitySwitch({
  value,
  onChange,
  counts,
}: {
  value: FourCountryReplenishmentTableGranularity;
  onChange: (next: FourCountryReplenishmentTableGranularity) => void;
  counts?: Partial<Record<FourCountryReplenishmentTableGranularity, number>>;
}) {
  const { t } = useLocale();
  const granularityLabel = (key: FourCountryReplenishmentTableGranularity, fallback: string) => {
    switch (key) {
      case 'style':
        return t('按款汇总', 'By Style');
      case 'color':
        return t('按色汇总', 'By Color');
      case 'sku':
        return t('按码明细', 'By SKU');
      default:
        return fallback;
    }
  };
  return (
    <div
      className="four-country-replenishment-granularity-switch"
      role="group"
      aria-label={t('表格汇总粒度切换', 'Table Granularity')}
    >
      {FOUR_COUNTRY_REPLENISHMENT_GRANULARITY_OPTIONS.map((option) => {
        const active = value === option.key;
        const count = counts?.[option.key];
        return (
          <button
            key={option.key}
            type="button"
            className="four-country-replenishment-granularity-btn"
            data-active={active}
            aria-pressed={active}
            onClick={() => onChange(option.key)}
          >
            <span>{granularityLabel(option.key, option.label)}</span>
            {typeof count === 'number' && <small>{count}</small>}
          </button>
        );
      })}
    </div>
  );
}

function renderAggregatedWarningPills(
  metrics: FourCountryReplenishmentStyleTableRow['metrics'],
  warningSkuCount: number,
  allHold: boolean,
  t: (zh: string, en: string) => string,
  tf: (zh: string, en: string, vars: Record<string, string | number>) => string,
  td: (text: string) => string,
) {
  if (allHold) {
    return <HudStatusBadge variant="neutral" status={t('特殊情况 · 暂停动作', 'Special Case · Paused')} />;
  }
  const warningItems = (['紧急发货', '紧急补货', '发货预警', '补货预警', 'SKU断货'] as const)
    .map((warn) => ({ warn, count: metrics.warnings?.[warn] ?? 0 }))
    .filter((item) => item.count > 0);
  if (!warningItems.length && warningSkuCount === 0) {
    return <span className="four-country-replenishment-muted">—</span>;
  }
  return (
    <div className="four-country-replenishment-cell-badges">
      {warningItems.map(({ warn, count }) => (
        <HudStatusBadge
          key={warn}
          variant={warn.includes('紧急') ? 'alarm' : warn.includes('预警') ? 'warning' : 'order'}
          status={tf('{warn} {count}码', '{warn} ({count})', { warn: td(warn), count })}
        />
      ))}
      <small>{tf('{count} 码触发', '{count} SKUs triggered', { count: warningSkuCount })}</small>
    </div>
  );
}

export function VirtualizedStyleSummaryTable({
  rows,
  onSelectStyle,
}: {
  rows: FourCountryReplenishmentStyleTableRow[];
  onSelectStyle: (
    styleCode: string,
    country: ReplenishmentV9CountryCode,
    trigger: HTMLButtonElement | null,
  ) => void;
}) {
  const { t, tf, td, tc } = useLocale();
  const { scrollRef, visibleRows, paddingTop, paddingBottom } = useVirtualTableRows(
    rows,
    46,
    (item) => item.key,
  );
  return (
    <div ref={scrollRef} className="four-country-replenishment-table-scroll fcr-virtual-scroll">
      <table className="four-country-replenishment-table">
        <thead>
          <tr>
            <th>{t('款号 / 品类', 'Style / Category')}</th>
            <th>{t('国家 / 定位', 'Site / Tier')}</th>
            <th>{t('颜色 / SKU数', 'Colors / SKUs')}</th>
            <th className="text-right">{t('本地保留', 'Local Stock')}</th>
            <th className="text-right">{t('实际在途', 'In Transit')}</th>
            <th className="text-right">{t('预测分货', 'Forecast Alloc')}</th>
            <th className="text-right">{t('真实 / 节奏日均', 'Real / Rhythm Daily')}</th>
            <th>{t('首次缺货日', 'First Stockout')}</th>
            <th className="text-right">{t('到仓前丢单', 'Pre-Arrival Lost')}</th>
            <th className="text-right">{t('建议下单总量', 'Rec. Order Qty')}</th>
            <th>{t('首个下单日', 'First Order Date')}</th>
            <th>{t('预警码数', 'Alerts')}</th>
          </tr>
        </thead>
        <tbody>
          {renderSpacerRow(paddingTop, 12, 'top')}
          {visibleRows.map(({ item, key }) => {
            const { metrics } = item;
            const orderQty = metrics.orderQuantity ?? 0;
            const p0Count = metrics.p0OrderSkuCount ?? 0;
            const displayStyle = formatDisplayStyleCode(item.styleCode);
            return (
              <tr
                key={key}
                className="four-country-replenishment-clickable-row"
                onClick={(event) => {
                  const btn = event.currentTarget.querySelector('button');
                  onSelectStyle(item.styleCode, item.country, btn);
                }}
              >
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开款号补货详情', 'Click to expand style replenishment details')}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectStyle(item.styleCode, item.country, event.currentTarget);
                    }}
                  >
                    {displayStyle}
                  </button>
                  <small>{item.category ? td(item.category) : t('未分类', 'Uncategorized')}</small>
                </td>
                <td>
                  <div className="fcr-inline-cell-stack">
                    <span>{tc(decisionCountryByCode(item.country).name)}</span>
                    <PositionBadge tier={item.tiers.join('/')} mini />
                  </div>
                </td>
                <td>
                  {tf('{colors} 色 / {skus} 码', '{colors} colors / {skus} SKUs', {
                    colors: item.colorCount,
                    skus: item.retainedSkuCount,
                  })}
                  {metrics.cannotReachCutCount > 0 && (
                    <small className="four-country-replenishment-cell-danger">
                      {tf('会断 {count} 码', '{count} pre-arrival out', { count: metrics.cannotReachCutCount })}
                    </small>
                  )}
                </td>
                <td className="text-right">{formatBoardNumber(metrics.localStock, 1)}</td>
                <td className="text-right">{formatBoardNumber(metrics.transitQuantity, 1)}</td>
                <td className="text-right">
                  {formatBoardNumber(metrics.allocated, 1)}
                  {item.batchCount > 0 && (
                    <small>{tf('{count} 批', '{count} batches', { count: item.batchCount })}</small>
                  )}
                </td>
                <td className="text-right">
                  {formatBoardNumber(metrics.realDaily, 1)}
                  {metrics.rhythmDaily !== undefined && (
                    <small>{tf('节奏 {val}', 'Rhythm {val}', { val: formatBoardNumber(metrics.rhythmDaily, 1) })}</small>
                  )}
                </td>
                <td
                  className={
                    metrics.currentStockoutCount > 0
                      ? 'four-country-replenishment-cell-danger'
                      : metrics.firstStockoutDate
                        ? 'four-country-replenishment-cell-warning'
                        : 'four-country-replenishment-cell-ok'
                  }
                >
                  {metrics.firstStockoutDate || t('不断货', 'In Stock')}
                  {metrics.currentStockoutCount > 0 && (
                    <small>{tf('当前缺 {count} 码', 'Now out {count}', { count: metrics.currentStockoutCount })}</small>
                  )}
                </td>
                <td
                  className={`text-right ${
                    metrics.cutLostSales > 0
                      ? 'four-country-replenishment-cell-danger'
                      : 'four-country-replenishment-muted-cell'
                  }`}
                >
                  {formatBoardNumber(metrics.cutLostSales, 1)}
                </td>
                <td
                  className={`text-right ${
                    orderQty > 0 ? 'four-country-replenishment-hi' : 'four-country-replenishment-muted-cell'
                  }`}
                >
                  {formatBoardNumber(orderQty, 1)}
                  {p0Count > 0 && (
                    <small>{tf('P0必下 {count} 码', 'P0 Must {count}', { count: p0Count })}</small>
                  )}
                </td>
                <td>{metrics.nextOrderDate || '—'}</td>
                <td>
                  <div className="four-country-replenishment-cell-badges">
                    {renderAggregatedWarningPills(metrics, item.warningSkuCount, item.allHold, t, tf, td)}
                    {item.targetTooLowCount > 0 && (
                      <HudStatusBadge
                        variant="below"
                        status={`${getFourCountryTargetTooLowLabel()} ${item.targetTooLowCount}`}
                      />
                    )}
                    {(metrics.ratioPendingCount ?? 0) > 0 && (
                      <HudStatusBadge
                        variant="warning"
                        status={tf('比例待确认 {count}码', 'Ratio Pending ({count})', {
                          count: metrics.ratioPendingCount ?? 0,
                        })}
                      />
                    )}
                    {item.waterfallDangerCount > 0 && (
                      <HudStatusBadge
                        variant="alarm"
                        status={tf('6档高危 {count}码', 'Critical ({count})', { count: item.waterfallDangerCount })}
                      />
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          {renderSpacerRow(paddingBottom, 12, 'bottom')}
        </tbody>
      </table>
    </div>
  );
}

export function VirtualizedColorSummaryTable({
  rows,
  onSelectColor,
}: {
  rows: FourCountryReplenishmentColorTableRow[];
  onSelectColor: (
    styleCode: string,
    color: string,
    country: ReplenishmentV9CountryCode,
    trigger: HTMLButtonElement | null,
  ) => void;
}) {
  const { t, tf, td, tc } = useLocale();
  const { scrollRef, visibleRows, paddingTop, paddingBottom } = useVirtualTableRows(
    rows,
    46,
    (item) => item.key,
  );
  return (
    <div ref={scrollRef} className="four-country-replenishment-table-scroll fcr-virtual-scroll">
      <table className="four-country-replenishment-table">
        <thead>
          <tr>
            <th>{t('款号 / 颜色', 'Style / Color')}</th>
            <th>{t('国家 / 定位', 'Site / Tier')}</th>
            <th>{t('色级定性', 'Color Risk')}</th>
            <th>{t('尺码数', 'Sizes')}</th>
            <th className="text-right">{t('本地保留', 'Local Stock')}</th>
            <th className="text-right">{t('实际在途', 'In Transit')}</th>
            <th className="text-right">{t('预测分货', 'Forecast Alloc')}</th>
            <th className="text-right">{t('真实 / 节奏日均', 'Real / Rhythm Daily')}</th>
            <th>{t('首次缺货日', 'First Stockout')}</th>
            <th className="text-right">{t('到仓前丢单', 'Pre-Arrival Lost')}</th>
            <th className="text-right">{t('建议下单总量', 'Rec. Order Qty')}</th>
            <th>{t('预警码数', 'Alerts')}</th>
          </tr>
        </thead>
        <tbody>
          {renderSpacerRow(paddingTop, 12, 'top')}
          {visibleRows.map(({ item, key }) => {
            const { metrics } = item;
            const orderQty = metrics.orderQuantity ?? 0;
            const p0Count = metrics.p0OrderSkuCount ?? 0;
            const displayStyle = formatDisplayStyleCode(item.styleCode);
            const colorVariant =
              item.colorRisk === '该色断货'
                ? 'alarm'
                : item.colorRisk === '该色断码'
                  ? 'warning'
                  : item.colorRisk === '未预计断码'
                    ? 'safe'
                    : 'neutral';
            return (
              <tr
                key={key}
                className="four-country-replenishment-clickable-row"
                onClick={(event) => {
                  const btn = event.currentTarget.querySelector('button');
                  onSelectColor(item.styleCode, item.color, item.country, btn);
                }}
              >
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开该款并聚焦此颜色', 'Click to expand style & focus color')}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectColor(item.styleCode, item.color, item.country, event.currentTarget);
                    }}
                  >
                    {displayStyle} · {item.color ? td(item.color) : t('未录颜色', 'Unrecorded Color')}
                  </button>
                  <small>{item.category ? td(item.category) : t('未分类', 'Uncategorized')}</small>
                </td>
                <td>
                  <div className="fcr-inline-cell-stack">
                    <span>{tc(decisionCountryByCode(item.country).name)}</span>
                    <PositionBadge tier={item.tiers.join('/')} mini />
                  </div>
                </td>
                <td>
                  <HudStatusBadge variant={colorVariant} status={td(item.colorRisk)} />
                </td>
                <td>
                  {tf('{count} 码', '{count} sizes', { count: item.retainedSkuCount })}
                  {metrics.cannotReachCutCount > 0 && (
                    <small className="four-country-replenishment-cell-danger">
                      {tf('会断 {out}/{total} 码', '{out}/{total} pre-arrival out', {
                        out: metrics.cannotReachCutCount,
                        total: item.retainedSkuCount,
                      })}
                    </small>
                  )}
                </td>
                <td className="text-right">{formatBoardNumber(metrics.localStock, 1)}</td>
                <td className="text-right">{formatBoardNumber(metrics.transitQuantity, 1)}</td>
                <td className="text-right">{formatBoardNumber(metrics.allocated, 1)}</td>
                <td className="text-right">
                  {formatBoardNumber(metrics.realDaily, 1)}
                  {metrics.rhythmDaily !== undefined && (
                    <small>{tf('节奏 {val}', 'Rhythm {val}', { val: formatBoardNumber(metrics.rhythmDaily, 1) })}</small>
                  )}
                </td>
                <td
                  className={
                    metrics.currentStockoutCount > 0
                      ? 'four-country-replenishment-cell-danger'
                      : metrics.firstStockoutDate
                        ? 'four-country-replenishment-cell-warning'
                        : 'four-country-replenishment-cell-ok'
                  }
                >
                  {metrics.firstStockoutDate || t('不断货', 'In Stock')}
                </td>
                <td
                  className={`text-right ${
                    metrics.cutLostSales > 0
                      ? 'four-country-replenishment-cell-danger'
                      : 'four-country-replenishment-muted-cell'
                  }`}
                >
                  {formatBoardNumber(metrics.cutLostSales, 1)}
                </td>
                <td
                  className={`text-right ${
                    orderQty > 0 ? 'four-country-replenishment-hi' : 'four-country-replenishment-muted-cell'
                  }`}
                >
                  {formatBoardNumber(orderQty, 1)}
                  {(p0Count > 0 || metrics.nextOrderDate) && (
                    <small>
                      {p0Count > 0 ? `P0×${p0Count}` : ''}
                      {p0Count > 0 && metrics.nextOrderDate ? ' · ' : ''}
                      {metrics.nextOrderDate ? metrics.nextOrderDate.slice(5) : ''}
                    </small>
                  )}
                </td>
                <td>
                  <div className="four-country-replenishment-cell-badges">
                    {renderAggregatedWarningPills(metrics, item.warningSkuCount, item.allHold, t, tf, td)}
                    {item.targetTooLowCount > 0 && (
                      <HudStatusBadge
                        variant="below"
                        status={`${getFourCountryTargetTooLowLabel()} ${item.targetTooLowCount}`}
                      />
                    )}
                    {(metrics.ratioPendingCount ?? 0) > 0 && (
                      <HudStatusBadge
                        variant="warning"
                        status={tf('比例待确认 {count}码', 'Ratio Pending ({count})', {
                          count: metrics.ratioPendingCount ?? 0,
                        })}
                      />
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          {renderSpacerRow(paddingBottom, 12, 'bottom')}
        </tbody>
      </table>
    </div>
  );
}

export function VirtualizedWarningTable({
  entries,
  snapshot,
  onSelectEntry,
}: {
  entries: FourCountryReplenishmentEntry[];
  snapshot: FourCountryReplenishmentSnapshot;
  onSelectEntry: (entry: FourCountryReplenishmentEntry, trigger?: HTMLButtonElement | null) => void;
}) {
  const { t, tf, td, tc } = useLocale();
  const { scrollRef, visibleRows, paddingTop, paddingBottom } = useVirtualTableRows(
    entries,
    60,
    (entry) => fourCountryReplenishmentEntryKey(entry),
  );
  return (
    <div ref={scrollRef} className="four-country-replenishment-table-scroll fcr-virtual-scroll">
      <table className="four-country-replenishment-table four-country-replenishment-warning-table">
        <thead>
          <tr>
            <th>{t('SKU / 款色码', 'SKU / Style-Color-Size')}</th>
            <th>{t('国家 / 定位', 'Site / Tier')}</th>
            <th>{t('预警与 V10 口径标签', 'Alerts & V10 Tags')}</th>
            <th>{t('本地 / 在途 / 分货', 'Local / Transit / Alloc')}</th>
            <th>{t('真实 / 节奏日均', 'Real / Rhythm Daily')}</th>
            <th>{t('发货 / 全供给覆盖', 'Shipped / Full Coverage')}</th>
            <th>{t('发货线 / 紧急线 / 全周期', 'Ship / Urgent / Cycle Days')}</th>
            <th>{t('首次断货 / 缺货天数', 'First Out / Out Days')}</th>
            <th>{t('处理建议与触发依据', 'Actions & Triggers')}</th>
          </tr>
        </thead>
        <tbody>
          {renderSpacerRow(paddingTop, 9, 'top')}
          {visibleRows.map(({ item: entry, key }) => {
            const { row, country } = entry;
            const value = row.countries[country];
            const warnings = FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS.filter((warning) =>
              fourCountryReplenishmentMatchesWarning(row, country, warning),
            );
            const targetTooLow = isEntryTargetTooLow(row, country);
            const waterfall = getEntryPrimaryWaterfall(row, country);
            const displaySku = formatDisplaySkuCode(row.sku);
            const displayStyle = formatDisplayStyleCode(row.styleCode);

            return (
              <tr key={key}>
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开详情与双轨轨迹', 'Click to open details & dual-track chart')}
                    onClick={(event) => onSelectEntry(entry, event.currentTarget)}
                  >
                    {displaySku}
                  </button>
                  <small>
                    {displayStyle} · {td(row.color)} · {row.size}
                  </small>
                </td>
                <td>
                  <div className="fcr-inline-cell-stack">
                    <span>{tc(decisionCountryByCode(country).name)}</span>
                    <PositionBadge tier={value.tier} mini />
                  </div>
                </td>
                <td>
                  <div className="four-country-replenishment-cell-badges">
                    {warnings.map((w) => (
                      <HudStatusBadge
                        key={w}
                        variant={
                          w.includes('紧急')
                            ? 'alarm'
                            : w.includes('预警')
                              ? 'warning'
                              : w === '特殊情况' || w === '待复核'
                                ? 'neutral'
                                : 'order'
                        }
                        status={td(w)}
                      />
                    ))}
                    {targetTooLow && (
                      <HudStatusBadge variant="below" status={getFourCountryTargetTooLowLabel()} />
                    )}
                    {value.ratioPendingConfirmation && (
                      <HudStatusBadge variant="warning" status={t('比例待确认', 'Ratio Pending')} />
                    )}
                    {waterfall && isFourCountryWaterfallDanger(waterfall.level) && (
                      <HudStatusBadge
                        variant="alarm"
                        status={fourCountryReplenishmentWaterfallLabel(waterfall.level, { short: true })}
                      />
                    )}
                  </div>
                </td>
                <td>
                  {formatBoardNumber(value.localStock, 1)} / {formatBoardNumber(value.transitQuantity, 1)} /{' '}
                  {formatBoardNumber(row.production.allocated[country], 1)}
                </td>
                <td>
                  {formatBoardNumber(value.realDaily, 1)}
                  {(value.rhythmDaily !== undefined || value.rhythmMetrics) && (
                    <small>
                      {tf('节奏 {val}', 'Rhythm {val}', {
                        val: formatBoardNumber(value.rhythmDaily ?? value.rhythmMetrics?.rhythmDaily, 1),
                      })}{' '}
                      · {fourCountryReplenishmentTrackLabel(value.rhythmTrack ?? value.orderPlan.track)}
                    </small>
                  )}
                </td>
                <td>
                  {value.risk.shippingCoverageCapped ? '≥' : ''}
                  {formatBoardNumber(value.risk.shippingCoverageDays, 1)} /{' '}
                  {value.risk.fullCoverageCapped ? '≥' : ''}
                  {tf('{days} 天', '{days}d', {
                    days: formatBoardNumber(value.risk.fullCoverageDays, 1),
                  })}
                </td>
                <td>
                  {tf('{ship} / {urgent} / {cycle} 天', '{ship} / {urgent} / {cycle}d', {
                    ship: value.risk.shippingLineDays,
                    urgent: value.risk.urgentLineDays,
                    cycle: value.risk.cycleDays,
                  })}
                </td>
                <td>
                  {value.risk.firstStockoutDate || '—'}
                  <small>
                    {tf('{days} 天（{scope} {date}）', '{days}d ({scope} {date})', {
                      days: value.boardMetrics?.cutStockoutDays ?? 0,
                      scope: snapshot.judgmentDates ? t('到仓日前', 'Pre-Arrival') : t('判断日前', 'Pre-Cutoff'),
                      date: fourCountryReplenishmentJudgmentDate(snapshot, country),
                    })}
                  </small>
                </td>
                <td className="four-country-replenishment-advice-cell">
                  <ul>
                    {fourCountryReplenishmentWarningAdvice(row, country).map((advice) => (
                      <li key={advice}>{td(advice)}</li>
                    ))}
                  </ul>
                </td>
              </tr>
            );
          })}
          {renderSpacerRow(paddingBottom, 9, 'bottom')}
        </tbody>
      </table>
    </div>
  );
}

export function VirtualizedPoolTable({
  rows,
  onStyle,
}: {
  rows: FourCountryReplenishmentResultRow[];
  onStyle: (styleCode: string, trigger: HTMLButtonElement) => void;
}) {
  const { isEn, t, tf, td, tc } = useLocale();
  const sortedRows = useMemo(() => {
    const base = [...rows];
    base.sort((a, b) => {
      const remDiff = b.production.unallocatedQuantity - a.production.unallocatedQuantity;
      if (remDiff !== 0) return remDiff;
      return compareReplenishmentRowsV10(a, b);
    });
    return base;
  }, [rows]);

  const { scrollRef, visibleRows, paddingTop, paddingBottom } = useVirtualTableRows(
    sortedRows,
    44,
    (row) => row.sku,
  );

  return (
    <div ref={scrollRef} className="four-country-replenishment-table-scroll fcr-virtual-scroll">
      <table className="four-country-replenishment-table">
        <thead>
          <tr>
            <th>{t('款号 / SKU', 'Style / SKU')}</th>
            <th>{t('颜色 / 尺码', 'Color / Size')}</th>
            <th className="text-right">{t('池量', 'Pool Qty')}</th>
            {REPLENISHMENT_V9_COUNTRIES.map((country) => (
              <th key={country} className="text-right">
                {tf('分到{country}', 'Alloc ({country})', {
                  country: tc(decisionCountryByCode(country).name, isEn),
                })}
              </th>
            ))}
            <th className="text-right">{t('已分合计', 'Total Alloc')}</th>
            <th className="text-right">{t('留池剩余', 'Pool Left')}</th>
            <th className="text-right">{t('留池占比', 'Pool Share')}</th>
            <th>{t('留池原因', 'Pool Reason')}</th>
          </tr>
        </thead>
        <tbody>
          {renderSpacerRow(paddingTop, 11, 'top')}
          {visibleRows.map(({ item: row, key }) => {
            const allocatedTotal = Object.values(row.production.allocated).reduce(
              (sum, value) => sum + value,
              0,
            );
            const displayStyle = formatDisplayStyleCode(row.styleCode);
            const displaySku = formatDisplaySkuCode(row.sku);
            return (
              <tr key={key}>
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击查看款号详情', 'Click to view style details')}
                    onClick={(event) => onStyle(row.styleCode, event.currentTarget)}
                  >
                    {displayStyle}
                  </button>
                  <small>{displaySku}</small>
                </td>
                <td>
                  {row.color ? td(row.color) : ''} / {row.size}
                </td>
                <td className="text-right">{formatBoardNumber(row.production.totalQuantity, 1)}</td>
                {REPLENISHMENT_V9_COUNTRIES.map((country) => (
                  <td key={country} className="text-right">
                    {formatBoardNumber(row.production.allocated[country], 1)}
                  </td>
                ))}
                <td className="text-right">{formatBoardNumber(allocatedTotal, 1)}</td>
                <td className="text-right">{formatBoardNumber(row.production.unallocatedQuantity, 1)}</td>
                <td className="text-right">
                  {formatBoardNumber(
                    row.production.totalQuantity
                      ? (row.production.unallocatedQuantity / row.production.totalQuantity) * 100
                      : null,
                    1,
                  )}
                  %
                </td>
                <td>{row.poolReason ? td(row.poolReason) : '—'}</td>
              </tr>
            );
          })}
          {renderSpacerRow(paddingBottom, 11, 'bottom')}
        </tbody>
      </table>
    </div>
  );
}

export function VirtualizedNewShipmentTable({
  rows,
  countries,
}: {
  rows: FourCountryReplenishmentNewShipment[];
  countries: ReplenishmentV9CountryCode[];
}) {
  const { t, tf, td, tc } = useLocale();
  const sortedRows = useMemo(() => [...rows].sort(compareReplenishmentRowsV10), [rows]);
  const { scrollRef, visibleRows, paddingTop, paddingBottom } = useVirtualTableRows(
    sortedRows,
    46,
    (row, idx) => `${row.sku}:${row.shipmentDate}:${idx}`,
  );
  const colSpan = 6 + countries.length;

  return (
    <div ref={scrollRef} className="four-country-replenishment-table-scroll fcr-virtual-scroll">
      <table className="four-country-replenishment-table">
        <thead>
          <tr>
            <th>{t('款号 / SKU', 'Style / SKU')}</th>
            <th>{t('来源', 'Source')}</th>
            <th>{t('出货日（表5B口径）', 'Ship Date (Table 5B)')}</th>
            <th className="text-right">{t('数量', 'Qty')}</th>
            <th>{t('工厂 / 状态', 'Factory / Status')}</th>
            <th>{t('逾期', 'Overdue')}</th>
            {countries.map((country) => (
              <th key={country}>
                {tf('预计到仓 · {country}', 'Est. Arrival · {country}', {
                  country: tc(decisionCountryByCode(country).name),
                })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {renderSpacerRow(paddingTop, colSpan, 'top')}
          {visibleRows.map(({ item: row, key }) => {
            const displayStyle = formatDisplayStyleCode(row.styleCode);
            const displaySku = formatDisplaySkuCode(row.sku);
            return (
              <tr key={key}>
                <td>
                  {displayStyle || t('未建档', 'Unlisted')}
                  <small>
                    {displaySku} · {td(row.color)} · {row.size}
                  </small>
                </td>
                <td>
                  <HudStatusBadge
                    variant={row.source === '池外新品' ? 'below' : 'neutral'}
                    status={td(row.source)}
                  />
                </td>
                <td>
                  {row.shipmentDate}
                  <small>
                    {row.estimatedDate
                      ? t('缺出货日，按基准或下单日+40推算', 'No ship date; est. base/order date + 40d')
                      : ''}
                  </small>
                </td>
                <td className="text-right">{formatBoardNumber(row.quantity, 1)}</td>
                <td>
                  {row.supplier || '—'}
                  <small>{row.status ? td(row.status) : t('未维护', 'Unspecified')}</small>
                </td>
                <td>
                  {row.overdue ? (
                    <HudStatusBadge variant="alarm" status={t('逾期出货', 'Overdue Shipment')} />
                  ) : (
                    '—'
                  )}
                </td>
                {countries.map((country) => (
                  <td key={country}>{row.arrivals[country]}</td>
                ))}
              </tr>
            );
          })}
          {renderSpacerRow(paddingBottom, colSpan, 'bottom')}
        </tbody>
      </table>
    </div>
  );
}

interface FlattenedPlanRow {
  key: string;
  entry: FourCountryReplenishmentEntry;
  content: ReactNode;
}

export function VirtualizedPlanTable({
  entries,
  view,
  onSelectEntry,
}: {
  entries: FourCountryReplenishmentEntry[];
  view: FourCountryReplenishmentPlanSubView;
  onSelectEntry: (entry: FourCountryReplenishmentEntry, trigger?: HTMLButtonElement | null) => void;
}) {
  const { t, tf, td, tc } = useLocale();
  const flatRows = useMemo<FlattenedPlanRow[]>(() => {
    const countryOrder: Record<ReplenishmentV9CountryCode, number> = { TH: 0, PH: 1, ID: 2, MY: 3 };
    const sorted = [...entries].sort(
      (a, b) => compareReplenishmentRowsV10(a.row, b.row) || countryOrder[a.country] - countryOrder[b.country],
    );

    const output: FlattenedPlanRow[] = [];
    for (const entry of sorted) {
      const { row, country } = entry;
      const value = row.countries[country];
      const displaySku = formatDisplaySkuCode(row.sku);
      const displayStyle = formatDisplayStyleCode(row.styleCode);
      const baseKey = fourCountryReplenishmentEntryKey(entry);

      if (view === 'allocation') {
        const records = row.production.batches;
        if (!records.length) {
          output.push({
            key: baseKey,
            entry,
            content: (
              <>
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开详情与双轨轨迹', 'Click to open details & dual-track chart')}
                    onClick={(event) => onSelectEntry(entry, event.currentTarget)}
                  >
                    {displaySku}
                  </button>
                  <small>
                    {displayStyle} · {td(row.color)} · {row.size}
                  </small>
                </td>
                <td>{tc(decisionCountryByCode(country).name)}</td>
                <td colSpan={7} className="four-country-replenishment-muted">
                  {t('没有待分配批次', 'No batches to allocate')}
                </td>
              </>
            ),
          });
          continue;
        }
        records.forEach((batch, index) => {
          const batchTargetTooLow = Boolean(batch.targetTooLowByCountry?.[country]);
          const wfDanger = isFourCountryWaterfallDanger(batch.level);
          output.push({
            key: `${baseKey}:${index}`,
            entry,
            content: (
              <>
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开详情与双轨轨迹', 'Click to open details & dual-track chart')}
                    onClick={(event) => onSelectEntry(entry, event.currentTarget)}
                  >
                    {displaySku}
                  </button>
                  <small>
                    {displayStyle} · {td(row.color)} · {row.size}
                  </small>
                </td>
                <td>{tc(decisionCountryByCode(country).name)}</td>
                <td>{batch.shipmentDate}</td>
                <td>{batch.arrivalDates[country]}</td>
                <td className="text-right">{formatBoardNumber(batch.availableQuantity, 1)}</td>
                <td className="text-right">{formatBoardNumber(batch.allocated[country], 1)}</td>
                <td>
                  <div className="four-country-replenishment-cell-badges">
                    <span>{fourCountryReplenishmentTrackLabel(batch.tracks[country])}</span>
                    {batchTargetTooLow && (
                      <HudStatusBadge variant="below" status={getFourCountryTargetTooLowLabel()} />
                    )}
                  </div>
                </td>
                <td>
                  <div className="four-country-replenishment-cell-badges">
                    <HudStatusBadge
                      variant={wfDanger ? 'alarm' : batch.level === 'FULL' ? 'safe' : 'neutral'}
                      status={fourCountryReplenishmentWaterfallLabel(batch.level, { short: true })}
                    />
                    {batch.leveledEndDate && (
                      <small>{tf('拉平至 {date}', 'Leveled to {date}', { date: batch.leveledEndDate.slice(5) })}</small>
                    )}
                  </div>
                </td>
                <td className="text-right">{formatBoardNumber(batch.unallocatedQuantity, 1)}</td>
              </>
            ),
          });
        });
      } else {
        const records = value.orderPlan.orders;
        const targetTooLow = isEntryTargetTooLow(row, country);
        if (!records.length) {
          output.push({
            key: baseKey,
            entry,
            content: (
              <>
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开详情与双轨轨迹', 'Click to open details & dual-track chart')}
                    onClick={(event) => onSelectEntry(entry, event.currentTarget)}
                  >
                    {displaySku}
                  </button>
                  <small>
                    {displayStyle} · {td(row.color)} · {row.size}
                  </small>
                </td>
                <td>{tc(decisionCountryByCode(country).name)}</td>
                <td colSpan={7} className="four-country-replenishment-muted">
                  {value.orderPlan.priority === '暂停'
                    ? tf('暂停：{reason}', 'Paused: {reason}', { reason: fourCountryReplenishmentPauseReason(value) })
                    : t('本轮无下单建议', 'No order recommended in this wave')}
                </td>
              </>
            ),
          });
          continue;
        }
        records.forEach((order, index) => {
          output.push({
            key: `${baseKey}:${index}`,
            entry,
            content: (
              <>
                <td>
                  <button
                    type="button"
                    className="four-country-replenishment-sku-btn fcr-btn-tier4"
                    title={t('点击展开详情与双轨轨迹', 'Click to open details & dual-track chart')}
                    onClick={(event) => onSelectEntry(entry, event.currentTarget)}
                  >
                    {displaySku}
                  </button>
                  <small>
                    {displayStyle} · {td(row.color)} · {row.size}
                  </small>
                </td>
                <td>{tc(decisionCountryByCode(country).name)}</td>
                <td>{order.orderDate}</td>
                <td>{order.arrivalDate}</td>
                <td>{order.windowEndDate}</td>
                <td className="text-right four-country-replenishment-hi">
                  {formatBoardNumber(order.quantity, 1)}
                </td>
                <td>
                  <div className="four-country-replenishment-cell-badges">
                    <span>{fourCountryReplenishmentTrackLabel(value.orderPlan.track)}</span>
                    {targetTooLow && (
                      <HudStatusBadge variant="below" status={getFourCountryTargetTooLowLabel()} />
                    )}
                  </div>
                </td>
                <td>
                  <HudStatusBadge
                    variant={
                      value.orderPlan.priority === 'P0必下'
                        ? 'alarm'
                        : value.orderPlan.priority === '暂停'
                          ? 'neutral'
                          : 'order'
                    }
                    status={td(value.orderPlan.priority)}
                  />
                  <small>
                    {tf('顺延损失 {qty} 双', 'Delay loss {qty} prs', {
                      qty: formatBoardNumber(value.orderPlan.delayLostSales, 1),
                    })}
                  </small>
                </td>
                <td className="text-right">{formatBoardNumber(order.poolDeduction, 1)}</td>
              </>
            ),
          });
        });
      }
    }
    return output;
  }, [entries, view, onSelectEntry, t, tf, td, tc]);

  const { scrollRef, visibleRows, paddingTop, paddingBottom } = useVirtualTableRows(
    flatRows,
    46,
    (item) => item.key,
  );

  return (
    <div ref={scrollRef} className="four-country-replenishment-table-scroll fcr-virtual-scroll">
      <table className="four-country-replenishment-table">
        <thead>
          <tr>
            <th>{t('SKU / 款色码', 'SKU / Style-Color-Size')}</th>
            <th>{t('国家', 'Site')}</th>
            {view === 'allocation' ? (
              <>
                <th>{t('预计出货', 'Est. Ship')}</th>
                <th>{t('预计到仓', 'Est. Arrival')}</th>
                <th className="text-right">{t('可分配池', 'Alloc Pool')}</th>
                <th className="text-right">{t('预测分货', 'Forecast Alloc')}</th>
                <th>{t('取数轨', 'Track')}</th>
                <th>{t('瀑布档位 / 拉平终点', 'Waterfall / Leveled To')}</th>
                <th className="text-right">{t('批次余池', 'Batch Pool Left')}</th>
              </>
            ) : (
              <>
                <th>{t('下单日', 'Order Date')}</th>
                <th>{t('预计到仓', 'Est. Arrival')}</th>
                <th>{t('覆盖至', 'Cover Until')}</th>
                <th className="text-right">{t('建议量', 'Order Qty')}</th>
                <th>{t('需求依据', 'Demand Track')}</th>
                <th>{t('分级 / 顺延损失', 'Priority / Delay Loss')}</th>
                <th className="text-right">{t('余池抵扣', 'Pool Offset')}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {renderSpacerRow(paddingTop, 9, 'top')}
          {visibleRows.map(({ item, key }) => (
            <tr key={key}>{item.content}</tr>
          ))}
          {renderSpacerRow(paddingBottom, 9, 'bottom')}
        </tbody>
      </table>
    </div>
  );
}
