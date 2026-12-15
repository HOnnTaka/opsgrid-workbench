import { type FC, useEffect, useMemo, useState } from 'react';
import { useLocale } from '@/i18n';
import {
  Ship,
  Calendar,
  Clock,
  CheckCircle2,
  Package,
  AlertCircle,
  Truck,
  Anchor,
  Box,
  Layers,
} from 'lucide-react';
import {
  type Table4InTransitItem,
  isPlannedInTransitBatch,
  getItemDisplayInTransitQty,
  isVisibleInTransitBatch,
  resolveInTransitLogisticsStatus,
  compareInTransitBatches,
} from '@shared/daily-inventory-v3-assembler';
import type { CountryScope, Item } from '@/pages/DailyInventory/types';
import type { SkuDecisionDockMode, SpuColorSummary } from './types';
import {
  aggregateInTransitBatches,
  buildSkuDimensionMetaMap,
} from './dock-pipeline-aggregation';
import {
  DockLeftHoverPortal,
  InTransitBatchHoverContent,
  useDockLeftHoverController,
} from './DockLeftHoverPopover';

export interface SkuInTransitTabProps {
  skuCode: string;
  inTransitItems: Table4InTransitItem[];
  countryScope?: CountryScope;
  loading?: boolean;
  toShippedQty?: number | null;
  table2OverseasInTransit?: number | null;
  mode?: SkuDecisionDockMode;
  skuItems?: Item[];
  allSpuColors?: SpuColorSummary[];
  fallbackColorName?: string;
}

export const IN_TRANSIT_COUNTRY_NAME_MAP: Record<CountryScope, string> = {
  summary: '全部汇总',
  thai: '泰国',
  philippines: '菲律宾',
  indonesia: '印度尼西亚',
  malaysia: '马来西亚',
  vietnam: '越南',
};

/**
 * 权威过滤：按国家和有效性过滤海外在途批次明细（抽屉 Tab 徽标与面板全部批次唯一样式/口径真相源）
 */
export function filterInTransitItems(
  items: Table4InTransitItem[],
  countryScope: CountryScope = 'summary',
): Table4InTransitItem[] {
  let list = items;
  if (countryScope !== 'summary') {
    const targetName = IN_TRANSIT_COUNTRY_NAME_MAP[countryScope];
    if (targetName) {
      list = items.filter((item) => {
        const c = Array.isArray(item.country) ? item.country.join(',') : String(item.country || '');
        return (
          c.includes(targetName) ||
          (targetName === '印度尼西亚' && c.includes('印尼')) ||
          (targetName === '越南' && /\bVN\b|VIETNAM/i.test(c))
        );
      });
    }
  }

  return list.filter(isVisibleInTransitBatch);
}

const statusBadgeColor = (status?: string | null) => {
  switch (status) {
    case '已到货':
      return 'bg-success/15 text-success border-success/30';
    case '运输中':
      return 'bg-primary/15 text-primary border-primary/30';
    case '已装柜':
      return 'bg-info/15 text-info border-info/30';
    case '待发货':
    default:
      return 'bg-warning/15 text-warning border-warning/30';
  }
};

const formatDate = (val?: string | null) => {
  if (!val) return '—';
  return String(val).slice(0, 10);
};

export const SkuInTransitTab: FC<SkuInTransitTabProps> = ({
  skuCode,
  inTransitItems,
  countryScope = 'summary',
  loading = false,
  toShippedQty = 0,
  table2OverseasInTransit = null,
  mode = 'sku',
  skuItems,
  allSpuColors,
  fallbackColorName,
}) => {
  const { t, tf, td, tc, nf } = useLocale();
  // 国家过滤（若在单国模式下）与有效性过滤，全量按单据最新时间倒序排列（最新提单/发运排在最前）
  const validFilteredItems = useMemo(() => {
    const list = filterInTransitItems(inTransitItems, countryScope);
    return [...list].sort(compareInTransitBatches);
  }, [inTransitItems, countryScope]);

  const filteredItems = validFilteredItems;

  const skuMetaMap = useMemo(
    () =>
      buildSkuDimensionMetaMap({
        skuItems,
        allSpuColors,
        fallbackColorName,
      }),
    [skuItems, allSpuColors, fallbackColorName],
  );

  // 按当前查看维度（SPU款 / Color色 / 单SKU）聚合为批次卡片
  const aggregatedBatches = useMemo(
    () =>
      aggregateInTransitBatches(
        validFilteredItems,
        mode,
        skuMetaMap,
        fallbackColorName,
      ),
    [validFilteredItems, mode, skuMetaMap, fallbackColorName],
  );

  // 计算 TMS 在途与已计划发货数量（直接消费权威 shared 语义函数）
  const { totalTmsQty, totalPlannedQty } = useMemo(() => {
    let tms = 0;
    let planned = 0;
    for (const item of validFilteredItems) {
      const q = getItemDisplayInTransitQty(item);
      if (isPlannedInTransitBatch(item)) {
        planned += q;
      } else {
        tms += q;
      }
    }
    return { totalTmsQty: tms, totalPlannedQty: planned };
  }, [validFilteredItems]);

  const effectivePlannedQty = totalPlannedQty;

  // 海外在途权威公式：总的海外在途 = tms在途 + 已计划发货
  const dynamicSum = totalTmsQty + effectivePlannedQty;
  const totalOverseasInTransit = useMemo(() => {
    if (dynamicSum > 0 || validFilteredItems.length > 0) {
      return dynamicSum;
    }
    if (typeof table2OverseasInTransit === 'number' && !Number.isNaN(table2OverseasInTransit)) {
      return Number(table2OverseasInTransit);
    }
    return dynamicSum;
  }, [dynamicSum, validFilteredItems.length, table2OverseasInTransit]);

  // 分段过滤器状态: 'all' | 'tms' | 'planned'
  const [filterMode, setFilterMode] = useState<'all' | 'tms' | 'planned'>('all');

  // 根据选中的分段展示聚合批次条目
  const displayedBatches = useMemo(() => {
    if (filterMode === 'all') return aggregatedBatches;
    if (filterMode === 'planned') return aggregatedBatches.filter((b) => b.isPlanned);
    return aggregatedBatches.filter((b) => !b.isPlanned);
  }, [aggregatedBatches, filterMode]);

  const {
    activeKey: hoveredBatchKey,
    coords: hoverCoords,
    openHover,
    scheduleClose,
    cancelClose,
    closeImmediately,
  } = useDockLeftHoverController<string>();

  useEffect(() => {
    closeImmediately();
  }, [mode, countryScope, filterMode, skuCode, closeImmediately]);

  const activeHoveredBatch = useMemo(
    () =>
      hoveredBatchKey
        ? displayedBatches.find((b) => b.batchKey === hoveredBatchKey) || null
        : null,
    [displayedBatches, hoveredBatchKey],
  );

  if (loading) {
    return (
      <div className="p-8 text-center text-muted-foreground text-xs font-mono">
        <Clock size={16} className="inline-block animate-spin mr-2" />
        {t('正在加载海外在途明细...', 'Loading overseas transit details...')}
      </div>
    );
  }

  return (
    <div className="sku-in-transit-tab-content flex flex-col gap-2 p-0.5">
      {/* 顶部统计摘要条（严禁换行，紧凑单行数值展示） */}
      <div className="in-transit-summary-strip bg-card border border-border/70 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 shadow-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-6 h-6 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Ship size={13} />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-foreground flex items-center gap-1.5 whitespace-nowrap">
              <span>{t('海外在途总览', 'Overseas Transit Overview')}</span>
              <span className="text-[10px] font-normal text-muted-foreground bg-muted/60 px-1 py-0.2 rounded border border-border/40">
                {t('近3个月', 'Last 3M')}
              </span>
            </div>
            <div
              className="text-[10px] text-muted-foreground truncate whitespace-nowrap"
              title={
                mode === 'sku'
                  ? tf('共 {count} 个明细批次（展示活跃在途及近90天到货）', '{count} batch lines (active transit & arrivals within 90d)', { count: filteredItems.length })
                  : tf('共 {batches} 个聚合批次（含 {rows} 条SKU明细 · 悬浮卡片左侧看拆解）', '{batches} batches ({rows} SKU lines · hover card left for breakdown)', { batches: aggregatedBatches.length, rows: filteredItems.length })
              }
            >
              {mode === 'sku' ? (
                <>
                  {t('共 ', '')}
                  <strong className="text-foreground font-mono select-all">{filteredItems.length}</strong>
                  {t(' 个批次（活跃在途及近90天到货）', ' batches (active transit & arrivals in 90d)')}
                </>
              ) : (
                <>
                  {t('共 ', '')}
                  <strong className="text-foreground font-mono select-all">{aggregatedBatches.length}</strong>
                  {t(' 批 (', ' batches (')}
                  <span className="font-mono">{filteredItems.length}</span>
                  {t(' 条明细) · 悬浮看拆解', ' lines) · Hover for breakdown')}
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-right shrink-0 whitespace-nowrap">
          <div
            className="cursor-pointer hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
            onClick={() => setFilterMode('all')}
            title={tf('总的海外在途 = tms在途 ({tms}) + 已计划发货 ({planned})', 'Total Overseas Transit = TMS Transit ({tms}) + Planned Ship ({planned})', {
              tms: nf(totalTmsQty),
              planned: nf(effectivePlannedQty),
            })}
          >
            <div className="text-[10px] font-semibold text-primary whitespace-nowrap">{t('海外在途', 'Overseas Transit')}</div>
            <div className="text-sm font-bold font-mono text-primary whitespace-nowrap leading-tight">
              <span className="select-all">{nf(totalOverseasInTransit)}</span>
              <span className="text-[10px] font-normal ml-0.5">{t('件', 'pcs')}</span>
            </div>
          </div>
          <div className="w-px h-5 bg-border/60 shrink-0" />
          <div
            className="cursor-pointer hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
            onClick={() => setFilterMode('tms')}
            title={t('点击仅看干线已装柜/运输中批次', 'Click to filter loaded / in-transit TMS batches')}
          >
            <div className="text-[10px] text-muted-foreground whitespace-nowrap">{t('tms在途', 'TMS Transit')}</div>
            <div className="text-xs font-bold font-mono text-foreground whitespace-nowrap leading-tight">
              <span className="select-all">{nf(totalTmsQty)}</span>
              <span className="text-[10px] font-normal ml-0.5">{t('件', 'pcs')}</span>
            </div>
          </div>
          <div className="w-px h-5 bg-border/60 shrink-0" />
          <div
            className="cursor-pointer hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
            onClick={() => setFilterMode('planned')}
            title={t('点击仅看已计划发货批次 (FHD发货单 / XQ需求单)', 'Click to filter planned shipments (FHD / XQ)')}
          >
            <div className="text-[10px] text-muted-foreground whitespace-nowrap">{t('已计划发货', 'Planned Ship')}</div>
            <div className="text-xs font-bold font-mono text-foreground whitespace-nowrap leading-tight">
              <span className="select-all">{nf(effectivePlannedQty)}</span>
              <span className="text-[10px] font-normal ml-0.5">{t('件', 'pcs')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 分段过滤切换器 */}
      <div className="flex items-center gap-1 p-0.5 bg-muted/40 rounded-md border border-border/40 text-[11px]">
        <button
          type="button"
          className={`flex-1 py-0.5 px-1.5 rounded font-medium transition-all text-center whitespace-nowrap ${filterMode === 'all'
              ? 'bg-card text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
            }`}
          onClick={() => setFilterMode('all')}
        >
          {tf('全部批次 ({count})', 'All ({count})', { count: aggregatedBatches.length })}
        </button>
        <button
          type="button"
          className={`flex-1 py-0.5 px-1.5 rounded font-medium transition-all text-center whitespace-nowrap ${filterMode === 'tms'
              ? 'bg-card text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
            }`}
          onClick={() => setFilterMode('tms')}
        >
          {tf('tms在途 ({count})', 'TMS ({count})', { count: aggregatedBatches.filter((b) => !b.isPlanned).length })}
        </button>
        <button
          type="button"
          className={`flex-1 py-0.5 px-1.5 rounded font-medium transition-all text-center whitespace-nowrap ${filterMode === 'planned'
              ? 'bg-card text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
            }`}
          onClick={() => setFilterMode('planned')}
        >
          {tf('已计划发货 ({count})', 'Planned ({count})', { count: aggregatedBatches.filter((b) => b.isPlanned).length })}
        </button>
      </div>

      {displayedBatches.length === 0 ? (
        <div className="p-6 text-center text-muted-foreground text-xs">
          <Ship size={28} className="mx-auto mb-1.5 opacity-30 text-primary" />
          <p className="font-semibold text-foreground/80 mb-0.5">{t('当前分类暂无明细', 'No batches in this category')}</p>
          <p className="text-[11px] text-muted-foreground">
            {filterMode === 'planned'
              ? t('当前筛选条件下暂无已计划发货（待出库）批次。', 'No planned shipment (pending dispatch) batches under current filters.')
              : filterMode === 'tms'
                ? t('当前筛选条件下暂无干线在途批次。', 'No TMS in-transit batches under current filters.')
                : tf('SKU {sku} 当前在对应站点无在途或计划发货批次。', 'No active transit or planned shipment batches for SKU {sku} at this site.', { sku: skuCode })}
          </p>
        </div>
      ) : (
        /* 批次卡片列表 */
        <div className="in-transit-batches-list flex flex-col gap-2">
          {displayedBatches.map((batch) => {
            const item = batch.representative;
            const countryStr =
              batch.countryStr === '未分配'
                ? t('未分配', 'Unassigned')
                : batch.countryStr
                    .split('/')
                    .map((part) => tc(part.trim()))
                    .join('/');
            const isPlanned = batch.isPlanned;
            const qty = batch.totalQty;
            const showReceived = batch.isReceivedCompleted;
            const displayQty = showReceived ? batch.totalReceivedQty : qty;
            const orderNoUpper = String(batch.orderNo || '').trim().toUpperCase();
            const isXq = orderNoUpper.startsWith('XQ');
            const isFhd = orderNoUpper.startsWith('FHD');
            const status = batch.status;
            const isHovered = hoveredBatchKey === batch.batchKey;
            const singleEntry = batch.entries[0];

            return (
              <div
                key={batch.batchKey}
                onMouseEnter={(e) => openHover(batch.batchKey, e.currentTarget)}
                onMouseLeave={scheduleClose}
                onClick={(e) => {
                  if (
                    typeof window !== 'undefined' &&
                    typeof window.matchMedia === 'function' &&
                    window.matchMedia('(max-width: 768px)').matches &&
                    !(e.target as HTMLElement).closest('button, a, select, input')
                  ) {
                    openHover(batch.batchKey, e.currentTarget, undefined, true);
                  }
                }}
                className={`in-transit-batch-card bg-card border rounded-lg p-2 transition-colors shadow-2xs ${
                  isHovered
                    ? 'border-primary ring-1 ring-primary/25'
                    : 'border-border/70 hover:border-primary/40'
                }`}
              >
                {/* 卡片头部：国家、单号分类、状态、维度聚合标识、数量 */}
                <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-border/40">
                  <div className="flex items-center gap-1 flex-wrap min-w-0">
                    <span className="bg-primary/10 text-primary text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0">
                      {countryStr}
                    </span>
                    {isXq ? (
                      <span className="bg-info/15 text-info border border-info/30 text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0">
                        {t('需求单 XQ', 'Req XQ')}
                      </span>
                    ) : isFhd ? (
                      <span className="bg-primary/15 text-primary border border-primary/30 text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0">
                        {t('发货单 FHD', 'Ship FHD')}
                      </span>
                    ) : null}
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${statusBadgeColor(status)}`}
                    >
                      {td(status)}
                    </span>
                    {item.shippingMethod && (
                      <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded font-mono select-all shrink-0">
                        {td(item.shippingMethod)}
                      </span>
                    )}
                    {mode === 'spu' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-mono shrink-0"
                        title={t('鼠标悬浮在左侧查看按色/按码聚合明细', 'Hover to view breakdown by color and size on the left')}
                      >
                        <Layers size={10} />
                        {tf('{colors}色 · {sizes}码', '{colors} colors · {sizes} sizes', {
                          colors: batch.colorCount,
                          sizes: batch.skuCount,
                        })}
                      </span>
                    ) : mode === 'color' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-mono shrink-0"
                        title={t('鼠标悬浮在左侧查看按尺码聚合明细', 'Hover to view breakdown by size on the left')}
                      >
                        <Layers size={10} />
                        {tf('{sizes}码', '{sizes} sizes', { sizes: batch.skuCount })}
                      </span>
                    ) : singleEntry ? (
                      <span className="text-[10px] text-muted-foreground bg-muted/70 px-1.5 py-0.5 rounded font-mono shrink-0">
                        {singleEntry.sizeName !== '—' ? `${td(singleEntry.sizeName)} · ` : ''}
                        {singleEntry.sku}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-right whitespace-nowrap shrink-0">
                    <span className="text-[10px] text-muted-foreground mr-1">
                      {isPlanned ? t('已计划发货', 'Planned Ship') : showReceived ? t('已接收', 'Received') : t('tms在途', 'TMS Transit')}
                    </span>
                    <strong
                      className={`text-xs font-bold font-mono ${
                        showReceived ? 'text-success' : 'text-primary'
                      }`}
                    >
                      +<span className="select-all">{nf(displayQty)}</span>
                    </strong>
                    <span className="text-[10px] text-muted-foreground ml-0.5">{t('件', 'pcs')}</span>
                  </div>
                </div>

                {/* 单号与柜号信息：单行紧凑排列，节约垂直高度 */}
                <div className="grid grid-cols-2 gap-2 text-[11px] mb-1.5">
                  <div className="flex items-baseline gap-1 min-w-0 truncate">
                    <span className="text-muted-foreground text-[10px] shrink-0">
                      {isPlanned ? t('暂定柜号:', 'Est. Container:') : t('柜号:', 'Container:')}
                    </span>
                    <strong className="font-mono text-foreground font-medium select-all truncate">
                      {item.cabinetNo || (isPlanned ? t('待装柜', 'Pending Load') : '—')}
                    </strong>
                  </div>
                  <div className="flex items-baseline gap-1 min-w-0 truncate">
                    <span className="text-muted-foreground text-[10px] shrink-0">
                      {isXq ? t('关联需求单号:', 'Req Order No.:') : t('发货单号:', 'Shipment No.:')}
                    </span>
                    <span className="font-mono text-foreground/80 select-all truncate">
                      {item.orderNo || '—'}
                    </span>
                  </div>
                </div>

                {/* 物流轨迹 / 计划时间轴 */}
                {isPlanned ? (
                  /* 待发货 / 已计划发货专属时间块 */
                  <div className="timeline-strip bg-muted/30 rounded-md px-2 py-1.5 border border-border/30 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex flex-col min-w-0">
                      <span className="text-muted-foreground flex items-center gap-0.5 text-[10px] whitespace-nowrap">
                        <Clock size={10} className="shrink-0" /> {t('计划发货日', 'Planned Ship Date')}
                      </span>
                      <span className="font-mono font-medium text-foreground text-xs select-all whitespace-nowrap">
                        {formatDate(item.shipDate)}
                      </span>
                    </div>
                    <div className="flex flex-col min-w-0 bg-primary/10 rounded px-2 py-0.5 border border-primary/20 text-right">
                      <span className="text-primary font-semibold flex items-center justify-end gap-0.5 text-[9px] whitespace-nowrap">
                        <Calendar size={9} className="shrink-0" /> {t('预计到货日', 'Est. Arrival')}
                      </span>
                      <strong className="font-mono text-primary text-xs select-all whitespace-nowrap">
                        {formatDate(item.estimatedArrivalDate)}
                      </strong>
                    </div>
                  </div>
                ) : (
                  /* 干线在途 4 节点轨迹时间轴（小屏/抽屉下 2x2 网格，宽屏 4 列，确保日期文字绝不横向重叠） */
                  <div className="timeline-strip bg-muted/30 rounded-md px-2 py-1.5 border border-border/30">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[10px]">
                      <div className="flex flex-col min-w-0">
                        <span className="text-muted-foreground flex items-center gap-0.5 whitespace-nowrap">
                          <Box size={10} className="shrink-0" /> {t('装柜', 'Loaded')}
                        </span>
                        <span className="font-mono font-medium text-foreground text-xs select-all whitespace-nowrap">
                          {formatDate(item.zhuangGuiDate)}
                        </span>
                      </div>

                      <div className="flex flex-col min-w-0">
                        <span className="text-muted-foreground flex items-center gap-0.5 whitespace-nowrap">
                          <Truck size={10} className="shrink-0" /> {t('发货/出运', 'Shipped')}
                        </span>
                        <span className="font-mono font-medium text-foreground text-xs select-all whitespace-nowrap">
                          {formatDate(item.shipDate || item.chuYunDate)}
                        </span>
                      </div>

                      <div className="flex flex-col min-w-0">
                        <span className="text-muted-foreground flex items-center gap-0.5 whitespace-nowrap">
                          <Anchor size={10} className="shrink-0" /> {t('到港/站', 'Arrived Port')}
                        </span>
                        <span className="font-mono font-medium text-foreground text-xs select-all whitespace-nowrap">
                          {formatDate(item.portArrivalDate)}
                        </span>
                      </div>

                      <div className="flex flex-col min-w-0 bg-primary/10 rounded px-1.5 py-0.5 border border-primary/20">
                        <span className="text-primary font-semibold flex items-center gap-0.5 text-[9px] whitespace-nowrap">
                          <Calendar size={9} className="shrink-0" /> {t('预计到货 (+4天)', 'Est. Arrival (+4d)')}
                        </span>
                        <strong className="font-mono text-primary text-xs select-all whitespace-nowrap">
                          {formatDate(item.estimatedArrivalDate)}
                        </strong>
                      </div>
                    </div>

                    {item.actualArrivalDate && (
                      <div className="mt-1 pt-1 border-t border-border/30 flex items-center gap-2 text-[10px] text-success font-medium">
                        <span className="flex items-center gap-1">
                          <CheckCircle2 size={11} /> {t('实际入库到货时间:', 'Actual Inbound Date:')}
                        </span>
                        <span className="font-mono text-xs select-all whitespace-nowrap">{formatDate(item.actualArrivalDate)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* 货代物流状态 / 物流备注：TMS 轨迹信息，无值不渲染 */}
                {(item.forwarderTrackingStatus || item.logisticsRemark) && (
                  <div className="mt-1.5 pt-1.5 border-t border-border/40 flex flex-col gap-1">
                    {item.forwarderTrackingStatus && (
                      <div className="flex items-start gap-1.5 min-w-0">
                        <span className="text-muted-foreground text-[10px] whitespace-nowrap shrink-0">
                          {t('货代物流状态:', 'Forwarder Status:')}
                        </span>
                        <span
                          className="flex-1 min-w-0 text-foreground/80 text-[10px] truncate"
                          title={td(item.forwarderTrackingStatus)}
                        >
                          {td(item.forwarderTrackingStatus)}
                        </span>
                      </div>
                    )}
                    {item.logisticsRemark && (
                      <div className="flex items-start gap-1.5 min-w-0">
                        <span className="text-muted-foreground text-[10px] whitespace-nowrap shrink-0">
                          {t('物流备注:', 'Logistics Note:')}
                        </span>
                        <span
                          className="flex-1 min-w-0 text-foreground/80 text-[10px] line-clamp-2 break-words"
                          title={td(item.logisticsRemark)}
                        >
                          {td(item.logisticsRemark)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {activeHoveredBatch && (
        <DockLeftHoverPortal
          coords={hoverCoords}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          onClose={closeImmediately}
          ariaLabel={t('海外在途批次悬浮详情', 'Overseas Transit Batch Details')}
        >
          <InTransitBatchHoverContent batch={activeHoveredBatch} mode={mode} spuCode={skuCode} />
        </DockLeftHoverPortal>
      )}
    </div>
  );
};

export default SkuInTransitTab;
