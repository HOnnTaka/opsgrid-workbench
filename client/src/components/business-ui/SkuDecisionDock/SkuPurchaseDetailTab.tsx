import { type FC, useEffect, useMemo, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { nfStatic, tdStatic, tfStatic, tStatic, useLocale } from '@/i18n';
import {
  Factory,
  Clock,
  Building2,
  FileText,
  AlertCircle,
  ArrowUpRight,
  Layers,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import {
  type Table5BPurchaseDetailCompatItem,
} from '@shared/delivery-tracking-semantics';
import { parseOptionalFiniteNumber } from '@shared/purchase-pool-deduction';
import type { Table5APurchaseSummaryItem } from '@/pages/DailyInventory/pipeline-details-service';
import type { Item } from '@/pages/DailyInventory/types';
import type { SkuDecisionDockMode, SpuColorSummary } from './types';
import {
  aggregatePurchaseDetailBatches,
  buildSkuDimensionMetaMap,
  type AggregatedPurchaseBatch,
} from './dock-pipeline-aggregation';
import {
  DockLeftHoverPortal,
  PurchaseBatchHoverContent,
  useDockLeftHoverController,
} from './DockLeftHoverPopover';

export type PurchaseOrderFilterDimension = 'pr' | 'po';

export interface PurchaseOrderFilterOption {
  value: string;
  label: string;
  count: number;
  factories: string[];
  text: string;
}

const EMPTY_PR_FILTER_KEY = '__EMPTY_PR__';
const EMPTY_PO_FILTER_KEY = '__EMPTY_PO__';

function resolvePurchaseEntryFilterKey(
  batch: AggregatedPurchaseBatch,
  dimension: PurchaseOrderFilterDimension,
): { key: string; label: string } {
  if (dimension === 'pr') {
    const raw = String(batch.representativeItem.demandOrderNo || '').trim();
    return raw
      ? { key: raw.toUpperCase(), label: raw }
      : { key: EMPTY_PR_FILTER_KEY, label: tStatic('无需求单号', 'No PR No.') };
  }
  const raw = String(batch.representativeItem.purchaseOrderNo || '').trim();
  return raw
    ? { key: raw.toUpperCase(), label: raw }
    : { key: EMPTY_PO_FILTER_KEY, label: tStatic('无采购单号', 'No PO No.') };
}

/**
 * 构建采购流水按 PR 或采购单维度的下拉选项列表（保留原排序顺序，含空单号兜底分组）。
 */
export function buildPurchaseFilterOptions(
  entries: AggregatedPurchaseBatch[],
  dimension: PurchaseOrderFilterDimension,
): PurchaseOrderFilterOption[] {
  const map = new Map<
    string,
    {
      label: string;
      rawRowCount: number;
      poSet: Set<string>;
      factories: string[];
      factorySet: Set<string>;
    }
  >();
  for (const entry of entries) {
    const { key, label } = resolvePurchaseEntryFilterKey(entry, dimension);
    const entryFactories =
      entry.factories && entry.factories.length > 0
        ? entry.factories
        : entry.representativeNorm.factory
          ? [entry.representativeNorm.factory]
          : [];
    const entryPos =
      entry.purchaseOrderNos && entry.purchaseOrderNos.length > 0
        ? entry.purchaseOrderNos
        : entry.representativeItem.purchaseOrderNo
          ? [entry.representativeItem.purchaseOrderNo]
          : [];
    const entryRowCount = entry.rawRowCount || 1;
    let group = map.get(key);
    if (!group) {
      group = {
        label,
        rawRowCount: 0,
        poSet: new Set(),
        factories: [],
        factorySet: new Set(),
      };
      map.set(key, group);
    }
    group.rawRowCount += entryRowCount;
    for (const rawPo of entryPos) {
      const poNorm = String(rawPo || '').trim().toUpperCase();
      if (poNorm) group.poSet.add(poNorm);
    }
    for (const rawFactory of entryFactories) {
      const factory = String(rawFactory || '').trim();
      if (factory && !group.factorySet.has(factory)) {
        group.factorySet.add(factory);
        group.factories.push(factory);
      }
    }
  }
  const options: PurchaseOrderFilterOption[] = [];
  for (const [value, group] of map.entries()) {
    const factoryText =
      group.factories.length > 2
        ? tfStatic('{names}等', '{names} et al.', {
            names: group.factories.slice(0, 2).map((f) => tdStatic(f)).join('/'),
          })
        : group.factories.map((f) => tdStatic(f)).join('/') || tStatic('未知工厂', 'Unknown Factory');
    const count =
      dimension === 'pr'
        ? group.poSet.size > 0
          ? group.poSet.size
          : group.rawRowCount
        : group.rawRowCount;
    const text =
      dimension === 'pr'
        ? group.poSet.size > 1
          ? tfStatic('{label} ({count}单·{factory})', '{label} ({count} POs · {factory})', {
              label: group.label,
              count: group.poSet.size,
              factory: factoryText,
            })
          : group.rawRowCount > 1
            ? tfStatic('{label} ({count}行·{factory})', '{label} ({count} rows · {factory})', {
                label: group.label,
                count: group.rawRowCount,
                factory: factoryText,
              })
            : `${group.label} · ${factoryText}`
        : group.rawRowCount > 1
          ? tfStatic('{label} ({count}行·{factory})', '{label} ({count} rows · {factory})', {
              label: group.label,
              count: group.rawRowCount,
              factory: factoryText,
            })
          : `${group.label} · ${factoryText}`;
    options.push({
      value,
      label: group.label,
      count,
      factories: group.factories,
      text,
    });
  }
  return options;
}

/**
 * 按 PR 或采购单维度过滤聚合采购批次列表；当选中 'all' 或无匹配项时返回全集。
 */
export function filterPurchaseEntriesByDimension(
  entries: AggregatedPurchaseBatch[],
  dimension: PurchaseOrderFilterDimension,
  selectedValue: string,
): AggregatedPurchaseBatch[] {
  if (!selectedValue || selectedValue === 'all') return entries;
  const matched = entries.filter(
    (entry) => resolvePurchaseEntryFilterKey(entry, dimension).key === selectedValue,
  );
  return matched.length > 0 ? matched : entries;
}

export interface SkuPurchaseDetailTabProps {
  skuCode: string;
  purchaseSummary?: Table5APurchaseSummaryItem | null;
  purchaseSummaryList?: Table5APurchaseSummaryItem[];
  purchaseDetails: Table5BPurchaseDetailCompatItem[];
  loading?: boolean;
  deliveryTrackingHref?: string;
  mode?: SkuDecisionDockMode;
  skuItems?: Item[];
  allSpuColors?: SpuColorSummary[];
  fallbackColorName?: string;
}

const formatBatchQty = (value: number | null | undefined): string => {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return tStatic('待核', 'Pending');
  }
  return nfStatic(value);
};

const statusBadgeColor = (status?: string | null) => {
  switch (status) {
    case '完成':
    case '已入库':
      return 'bg-success/15 text-success border-success/30';
    case '超期':
    case '逾期':
      return 'bg-destructive/15 text-destructive border-destructive/30 font-semibold';
    case '进行中':
    case '生产中':
    default:
      return 'bg-primary/15 text-primary border-primary/30';
  }
};

const overdueBadgeColor = (judgment?: string | null) => {
  if (!judgment) return 'text-muted-foreground bg-muted/60';
  if (judgment.includes('需求货期内') || judgment === '正常') {
    return 'bg-success/15 text-success border-success/30';
  }
  if (judgment.includes('超需求') || judgment.includes('逾期') || judgment.includes('超期')) {
    return 'bg-warning/15 text-warning border-warning/30 font-medium';
  }
  return 'bg-muted text-muted-foreground';
};

const materialBadgeColor = (material?: string | null) => {
  if (material === '缺料') {
    return 'bg-destructive/15 text-destructive border-destructive/30';
  }
  if (material === '齐料') {
    return 'bg-success/15 text-success border-success/30';
  }
  return 'bg-muted text-muted-foreground';
};

const formatDate = (val?: string | null) => {
  if (!val) return '—';
  return String(val).slice(0, 10);
};

export const SkuPurchaseDetailTab: FC<SkuPurchaseDetailTabProps> = ({
  skuCode,
  purchaseSummary,
  purchaseSummaryList,
  purchaseDetails,
  loading = false,
  deliveryTrackingHref,
  mode = 'sku',
  skuItems,
  allSpuColors,
  fallbackColorName,
}) => {
  const { locale, t, tf, td, nf } = useLocale();
  const inRouter = useInRouterContext();
  const [filterDimension, setFilterDimension] = useState<PurchaseOrderFilterDimension>('pr');
  const [selectedFilterValue, setSelectedFilterValue] = useState<string>('all');

  const resolvedDeliveryTrackingHref = useMemo(() => {
    if (deliveryTrackingHref) return deliveryTrackingHref;
    if (!skuCode) return INVENTORY_ROUTES.deliveryTracking;
    const params = new URLSearchParams();
    params.set('search', skuCode.trim());
    return `${INVENTORY_ROUTES.deliveryTracking}?${params.toString()}`;
  }, [deliveryTrackingHref, skuCode]);

  useEffect(() => {
    setFilterDimension('pr');
    setSelectedFilterValue('all');
  }, [skuCode]);

  useEffect(() => {
    setSelectedFilterValue('all');
  }, [mode]);

  // 采购流水明细按下单日期 (orderDate) 倒序排列（最新订单在最前），缺失时按需求/预计出货倒序
  const sortedPurchaseDetails = useMemo(() => {
    return [...purchaseDetails].sort((a, b) => {
      const da = a.orderDate || a.demandDate || a.estimatedShipmentDate || a.promisedDate || '';
      const db = b.orderDate || b.demandDate || b.estimatedShipmentDate || b.promisedDate || '';
      if (da !== db) return db.localeCompare(da);
      return String(b.purchaseOrderNo || '').localeCompare(String(a.purchaseOrderNo || ''));
    });
  }, [purchaseDetails]);

  const skuMetaMap = useMemo(
    () =>
      buildSkuDimensionMetaMap({
        skuItems,
        allSpuColors,
        fallbackColorName,
      }),
    [skuItems, allSpuColors, fallbackColorName],
  );

  const effectiveSummaryList = useMemo(() => {
    if (purchaseSummaryList && purchaseSummaryList.length > 0) {
      return purchaseSummaryList;
    }
    return purchaseSummary ? [purchaseSummary] : [];
  }, [purchaseSummaryList, purchaseSummary]);

  const normalizedEntries = useMemo(() => {
    return aggregatePurchaseDetailBatches(
      sortedPurchaseDetails,
      mode,
      skuMetaMap,
      fallbackColorName,
      effectiveSummaryList,
      filterDimension,
    );
  }, [
    sortedPurchaseDetails,
    mode,
    skuMetaMap,
    fallbackColorName,
    effectiveSummaryList,
    filterDimension,
  ]);

  const filterOptions = useMemo(
    () => buildPurchaseFilterOptions(normalizedEntries, filterDimension),
    [normalizedEntries, filterDimension, locale],
  );

  const visibleEntries = useMemo(
    () => filterPurchaseEntriesByDimension(normalizedEntries, filterDimension, selectedFilterValue),
    [normalizedEntries, filterDimension, selectedFilterValue],
  );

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
  }, [mode, filterDimension, selectedFilterValue, skuCode, closeImmediately]);

  const activeHoveredBatch = useMemo(
    () =>
      hoveredBatchKey
        ? visibleEntries.find((b) => b.key === hoveredBatchKey) || null
        : null,
    [visibleEntries, hoveredBatchKey],
  );

  if (loading) {
    return (
      <div className="p-8 text-center text-muted-foreground text-xs font-mono">
        <Clock size={16} className="inline-block animate-spin mr-2" />
        {t('正在加载工厂采购与生产明细...', 'Loading purchase & production details...')}
      </div>
    );
  }

  const inProd = parseOptionalFiniteNumber(purchaseSummary?.inProduction);
  const prodAwaiting = parseOptionalFiniteNumber(purchaseSummary?.productionAwaiting);
  const passedAwaiting =
    parseOptionalFiniteNumber(purchaseSummary?.passedAwaiting) ??
    parseOptionalFiniteNumber(purchaseSummary?.factoryUsable);
  const occupied = parseOptionalFiniteNumber(purchaseSummary?.factoryOccupied);

  const nonEmptyPrCount = normalizedEntries.filter((e) =>
    Boolean(String(e.representativeItem.demandOrderNo || '').trim()),
  ).length;
  const emptyPrCount = normalizedEntries.length - nonEmptyPrCount;
  const nonEmptyPrOptionCount = filterOptions.filter(
    (o) => o.value !== EMPTY_PR_FILTER_KEY,
  ).length;
  const hasEmptyPrOption = filterOptions.length > nonEmptyPrOptionCount;
  const prSummaryCompactText =
    emptyPrCount === 0
      ? tf('({batches}PR·{rows}行)', '({batches} PR · {rows} rows)', {
          batches: normalizedEntries.length,
          rows: sortedPurchaseDetails.length,
        })
      : nonEmptyPrCount > 0
        ? tf('({pr}PR+{noPr}无PR·{rows}行)', '({pr} PR + {noPr} No PR · {rows} rows)', {
            pr: nonEmptyPrCount,
            noPr: emptyPrCount,
            rows: sortedPurchaseDetails.length,
          })
        : tf('({noPr}无PR·{rows}行)', '({noPr} No PR · {rows} rows)', {
            noPr: emptyPrCount,
            rows: sortedPurchaseDetails.length,
          });
  const prSummaryFullTitle =
    emptyPrCount === 0
      ? tf('原始采购订单流水（按 PR 聚合为 {batches} 笔 · 含 {rows} 条明细）', 'Raw purchase order ledger ({batches} PR batches · {rows} lines)', {
          batches: normalizedEntries.length,
          rows: sortedPurchaseDetails.length,
        })
      : nonEmptyPrCount > 0
        ? tf('原始采购订单流水（{pr} 笔 PR + {noPr} 笔无需求单号 · 含 {rows} 条明细）', 'Raw purchase order ledger ({pr} PR + {noPr} No PR · {rows} lines)', {
            pr: nonEmptyPrCount,
            noPr: emptyPrCount,
            rows: sortedPurchaseDetails.length,
          })
        : tf('原始采购订单流水（{noPr} 笔无需求单号 · 含 {rows} 条明细）', 'Raw purchase order ledger ({noPr} No PR · {rows} lines)', {
            noPr: emptyPrCount,
            rows: sortedPurchaseDetails.length,
          });
  const allPrOptionLabel = hasEmptyPrOption
    ? tf('全部 ({count}PR+无PR)', 'All ({count} PR + No PR)', { count: nonEmptyPrOptionCount })
    : tf('全部 PR ({count})', 'All PR ({count})', { count: filterOptions.length });

  return (
    <div className="sku-purchase-tab-content flex flex-col gap-2 p-0.5">
      {/* 1. 表 5A 生产待分配与占用汇总卡片 */}
      <div className="bg-card border border-border/70 rounded-lg p-2 shadow-xs">
        <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-border/40 text-xs font-bold text-foreground">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Factory size={14} className="text-primary shrink-0" />
            <span>{t('原始采购生产池（表5A · 四国共享）', 'Purchase Production Pool (T5A · 4-Site Shared)')}</span>
          </div>
          <Button asChild variant="outline" size="sm" className="shrink-0 gap-1 text-primary h-6 px-2 text-[11px]">
            {inRouter ? (
              <Link to={resolvedDeliveryTrackingHref} title={t('在货期跟踪页查看采购生产与交付进度', 'View purchase production & delivery progress on Delivery Tracking')}>
                {t('货期跟踪', 'Lead-Time')}
                <ArrowUpRight data-icon="inline-end" />
              </Link>
            ) : (
              <a href={resolvedDeliveryTrackingHref} title={t('在货期跟踪页查看采购生产与交付进度', 'View purchase production & delivery progress on Delivery Tracking')}>
                {t('货期跟踪', 'Lead-Time')}
                <ArrowUpRight data-icon="inline-end" />
              </a>
            )}
          </Button>
        </div>

        <div className="grid grid-cols-4 gap-1 text-center">
          <div className="bg-muted/40 rounded px-1.5 py-1 border border-border/30">
            <span className="text-[10px] text-muted-foreground block whitespace-nowrap">{t('生产待分配', 'Prod Awaiting')}</span>
            <strong className="text-xs font-bold font-mono text-primary block select-all">
              {formatBatchQty(prodAwaiting)}
            </strong>
          </div>
          <div className="bg-muted/40 rounded px-1.5 py-1 border border-border/30">
            <span className="text-[10px] text-muted-foreground block whitespace-nowrap">{t('生产中', 'In Production')}</span>
            <strong className="text-xs font-bold font-mono text-foreground block select-all">
              {formatBatchQty(inProd)}
            </strong>
          </div>
          <div className="bg-muted/40 rounded px-1.5 py-1 border border-border/30">
            <span className="text-[10px] text-muted-foreground block whitespace-nowrap">{t('合格待分配', 'Passed Awaiting')}</span>
            <strong className="text-xs font-bold font-mono text-foreground block select-all">
              {formatBatchQty(passedAwaiting)}
            </strong>
          </div>
          <div className="bg-muted/40 rounded px-1.5 py-1 border border-border/30">
            <span className="text-[10px] text-muted-foreground block whitespace-nowrap">{t('工厂待发占用', 'Factory Occupied')}</span>
            <strong className="text-xs font-bold font-mono text-muted-foreground block select-all">
              {formatBatchQty(occupied)}
            </strong>
          </div>
        </div>
      </div>

      {/* 2. 表 5B 采购明细列表（支持 PR / 采购单联动聚合与筛选） */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5 flex-nowrap">
          <span
            className="text-xs font-bold text-foreground flex items-center gap-1 min-w-0 whitespace-nowrap overflow-hidden"
            title={
              mode === 'sku'
                ? tf('原始采购订单流水（共 {count} 笔）', 'Raw purchase order ledger ({count} records)', { count: sortedPurchaseDetails.length })
                : filterDimension === 'pr'
                  ? prSummaryFullTitle
                  : tf('原始采购订单流水（按采购单聚合为 {batches} 笔 · 含 {rows} 条明细）', 'Raw purchase order ledger ({batches} PO batches · {rows} lines)', {
                      batches: normalizedEntries.length,
                      rows: sortedPurchaseDetails.length,
                    })
            }
          >
            <FileText size={13} className="text-primary shrink-0" />
            <span className="truncate">{t('采购流水', 'Purchase Ledger')}</span>
            <span className="font-mono text-[11px] text-muted-foreground font-normal shrink-0">
              {mode === 'sku'
                ? tf('({count}笔)', '({count})', { count: sortedPurchaseDetails.length })
                : filterDimension === 'pr'
                  ? prSummaryCompactText
                  : tf('({batches}单·{rows}行)', '({batches} POs · {rows} rows)', {
                      batches: normalizedEntries.length,
                      rows: sortedPurchaseDetails.length,
                    })}
            </span>
          </span>
          {sortedPurchaseDetails.length > 1 && (
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <div
                role="tablist"
                aria-label={t('采购流水筛选维度', 'Purchase ledger filter dimension')}
                className="inline-flex items-center p-0.5 bg-muted/45 rounded-md border border-border/50 text-[10px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterDimension === 'pr'}
                  className={`px-1.5 py-0.5 rounded font-medium transition-all whitespace-nowrap cursor-pointer ${
                    filterDimension === 'pr'
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  onClick={() => {
                    setFilterDimension('pr');
                    setSelectedFilterValue('all');
                  }}
                >
                  PR
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterDimension === 'po'}
                  className={`px-1.5 py-0.5 rounded font-medium transition-all whitespace-nowrap cursor-pointer ${
                    filterDimension === 'po'
                      ? 'bg-card text-foreground shadow-2xs font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  onClick={() => {
                    setFilterDimension('po');
                    setSelectedFilterValue('all');
                  }}
                >
                  {t('采购单', 'PO')}
                </button>
              </div>
              <Select
                value={selectedFilterValue}
                onValueChange={setSelectedFilterValue}
              >
                <SelectTrigger
                  size="xs"
                  aria-label={filterDimension === 'pr' ? t('按 PR 筛选采购订单', 'Filter purchase orders by PR') : t('按采购单筛选采购订单', 'Filter purchase orders by PO')}
                  className="text-[11px] bg-card border-border/70 min-w-0 max-w-[136px] sm:max-w-[165px]"
                >
                  <SelectValue>
                    {selectedFilterValue === 'all'
                      ? filterDimension === 'pr'
                        ? allPrOptionLabel
                        : tf('全部采购单 ({count})', 'All POs ({count})', { count: filterOptions.length })
                      : (filterOptions.find((opt) => opt.value === selectedFilterValue)?.text ??
                        selectedFilterValue)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="frosted-popover">
                  <SelectItem value="all">
                    {filterDimension === 'pr'
                      ? allPrOptionLabel
                      : tf('全部采购单 ({count})', 'All POs ({count})', { count: filterOptions.length })}
                  </SelectItem>
                  {filterOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.text}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {visibleEntries.length === 0 ? (
          <div className="p-6 text-center text-muted-foreground bg-muted/20 rounded-lg border border-dashed border-border/60 text-xs">
            <Factory size={28} className="mx-auto mb-1.5 opacity-30 text-primary" />
            <p className="font-semibold text-foreground/80 mb-0.5">{t('暂无工厂采购明细', 'No factory purchase orders')}</p>
            <p className="text-[11px] text-muted-foreground">
              {t('SKU ', 'SKU ')}
              <span className="font-mono font-medium text-foreground select-all">{skuCode}</span>
              {t(' 暂未匹配到在单的采购生产订单。', ' has no open purchase/production orders matched.')}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {visibleEntries.map((batch) => {
              const { key, representativeItem: item, representativeNorm: norm } = batch;
              const status = item.status || '进行中';
              const demandText = String(item.demandOrderNo || '').trim();
              const hasExtendedQty = batch.hasExtendedQty;
              const showNetGrid = hasExtendedQty || batch.totalProductionAwaitingQty !== null;
              const trace = batch.traceSummary;
              const isHovered = hoveredBatchKey === key;
              const singleEntry = batch.entries[0];

              return (
                <div
                  key={key}
                  onMouseEnter={(e) => openHover(key, e.currentTarget)}
                  onMouseLeave={scheduleClose}
                  onClick={(e) => {
                    if (
                      typeof window !== 'undefined' &&
                      typeof window.matchMedia === 'function' &&
                      window.matchMedia('(max-width: 768px)').matches &&
                      !(e.target as HTMLElement).closest('button, a, select, input')
                    ) {
                      openHover(key, e.currentTarget, undefined, true);
                    }
                  }}
                  className={`purchase-order-batch-card bg-card border rounded-lg p-2 transition-colors shadow-2xs text-[11px] ${
                    isHovered
                      ? 'border-primary ring-1 ring-primary/25'
                      : 'border-border/70 hover:border-primary/40'
                  }`}
                >
                  {/* 单号与状态：第一行需求单号与采购单号左右对位，第二行状态标签与色码胶囊各自成行防挤断 */}
                  <div className="pb-1.5 mb-1.5 border-b border-border/40 space-y-1">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-[10px] text-muted-foreground font-mono shrink-0">{t('需求单:', 'PR:')}</span>
                        <strong
                          className="font-mono text-foreground select-all text-xs truncate"
                          title={demandText ? tf('需求单号: {no}', 'PR No.: {no}', { no: demandText }) : t('无需求单号', 'No PR No.')}
                        >
                          {demandText || t('无需求单号', 'No PR No.')}
                        </strong>
                      </div>
                      {batch.purchaseOrderNos.length > 1 ? (
                        <span
                          className="text-[10px] text-muted-foreground font-mono shrink-0 whitespace-nowrap"
                          title={tf('采购单号: {nos}', 'PO Nos.: {nos}', { nos: batch.purchaseOrderNos.join(t('、', ', ')) })}
                        >
                          {t('采购单:', 'PO:')}{' '}
                          <strong className="font-mono text-primary font-semibold">
                            {tf('含 {count} 张采购单', '{count} POs', { count: batch.purchaseOrderNos.length })}
                          </strong>
                        </span>
                      ) : (batch.purchaseOrderNos[0] || item.purchaseOrderNo) ? (
                        <span className="text-[10px] text-muted-foreground font-mono shrink-0 whitespace-nowrap">
                          {t('采购单:', 'PO:')}{' '}
                          <strong
                            className="font-mono text-foreground/85 font-medium select-all"
                            title={tf('采购单号: {no}', 'PO No.: {no}', { no: batch.purchaseOrderNos[0] || item.purchaseOrderNo })}
                          >
                            {batch.purchaseOrderNos[0] || item.purchaseOrderNo}
                          </strong>
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <div className="flex items-center gap-1 flex-wrap min-w-0">
                        <span className={`text-[10px] px-1.5 py-0.2 rounded border shrink-0 ${statusBadgeColor(status)}`}>
                          {td(status)}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded border shrink-0 bg-muted/60 text-foreground/80">
                          {td(norm.group)}
                        </span>
                        {norm.material !== '未同步' && (
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded border shrink-0 ${materialBadgeColor(
                              norm.material,
                            )}`}
                          >
                            {td(norm.material)}
                          </span>
                        )}
                        {item.overdueJudgment && (
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded border shrink-0 ${overdueBadgeColor(
                              item.overdueJudgment,
                            )}`}
                          >
                            {td(item.overdueJudgment)}
                          </span>
                        )}
                      </div>
                      {mode === 'spu' ? (
                        <span
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.2 rounded bg-primary/10 text-primary border border-primary/20 font-mono shrink-0 whitespace-nowrap"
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
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.2 rounded bg-primary/10 text-primary border border-primary/20 font-mono shrink-0 whitespace-nowrap"
                          title={t('鼠标悬浮在左侧查看按尺码聚合明细', 'Hover to view breakdown by size on the left')}
                        >
                          <Layers size={10} />
                          {tf('{sizes}码', '{sizes} sizes', { sizes: batch.skuCount })}
                        </span>
                      ) : singleEntry && singleEntry.sizeName !== '—' ? (
                        <span className="text-[10px] text-muted-foreground bg-muted/70 px-1.5 py-0.2 rounded font-mono shrink-0 whitespace-nowrap">
                          {td(singleEntry.sizeName)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* 四项净业务数量（采购下单 / 生产中 / 合格待分配 / 生产待分配） */}
                  {showNetGrid ? (
                    <div className="mb-1.5 space-y-1">
                      <div className="grid grid-cols-4 gap-1 bg-muted/25 px-2 py-1 rounded border border-border/40 text-[10px]">
                        <div>
                          <span className="text-muted-foreground block whitespace-nowrap">{t('采购下单', 'Ordered')}</span>
                          <strong className="font-mono text-foreground font-semibold text-xs">
                            {formatBatchQty(batch.totalPurchaseQty)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block whitespace-nowrap">{t('生产中', 'In Production')}</span>
                          <strong className="font-mono text-foreground font-semibold text-xs">
                            {formatBatchQty(batch.totalInProductionQty)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block whitespace-nowrap">{t('合格待分配', 'Passed Awaiting')}</span>
                          <strong className="font-mono text-foreground font-semibold text-xs">
                            {formatBatchQty(batch.totalPassedAwaitingQty)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block whitespace-nowrap">{t('生产待分配', 'Prod Awaiting')}</span>
                          <strong className="font-mono text-primary font-bold text-xs select-all">
                            {formatBatchQty(batch.totalProductionAwaitingQty)}
                          </strong>
                        </div>
                      </div>
                      {(batch.totalDeductedOccupiedQty > 0 ||
                        trace.hasOverflow ||
                        trace.priorOrdersSummary.length > 0 ||
                        trace.rawInTransit !== null ||
                        trace.rawPassed !== null ||
                        trace.rawReceived !== null) && (
                        <div className="flex items-center justify-between gap-1.5 flex-wrap px-1.5 py-0.5 rounded bg-muted/15 border border-border/30 text-[10px] text-muted-foreground font-mono">
                          <span className="truncate">
                            <span className="hidden md:inline">{t('悬停查看扣前原值与顺延明细', 'Hover for raw values & FIFO trace')}</span>
                            <span className="md:hidden">{t('点击查看扣前原值与顺延明细', 'Tap for raw values & FIFO trace')}</span>
                            {trace.priorOrdersSummary.length > 0 && (
                              <>{tf(' · 其他订单先扣 {qty}', ' · Prior orders deducted {qty}', { qty: nf(trace.priorInTransitAbsorbed) })}</>
                            )}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {batch.totalDeductedOccupiedQty > 0 && (
                              <span className="px-1 py-0.2 rounded bg-warning/10 border border-warning/30 text-warning font-semibold">
                                {tf('已扣占用 {qty}', 'Deducted {qty}', { qty: nf(batch.totalDeductedOccupiedQty) })}
                              </span>
                            )}
                            {trace.hasOverflow && (
                              <span className="px-1 py-0.2 rounded bg-warning/10 border border-warning/30 text-warning font-semibold">
                                {tf('占用溢出 {qty}', 'Overflow {qty}', { qty: nf(trace.unabsorbedOccupiedOverflow) })}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between bg-muted/25 px-2 py-1 rounded border border-border/40 mb-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-muted-foreground text-[10px]">{t('生产待分配:', 'Prod Awaiting:')}</span>
                        <strong className="font-mono text-muted-foreground font-semibold text-xs select-all">
                          {t('待核', 'Pending')}
                        </strong>
                      </div>
                    </div>
                  )}

                  {/* 供应商（展示归并后工厂与原厂名） */}
                  <div className="flex items-center justify-between gap-2 text-muted-foreground text-[11px] mb-1.5 flex-wrap">
                    <div className="flex items-center gap-1">
                      <Building2 size={11} />
                      <span>{t('供应商:', 'Supplier:')}</span>
                      {batch.factories.length > 1 ? (
                        <strong
                          className="text-foreground font-medium select-all"
                          title={batch.factories.map((f) => td(f)).join(' / ')}
                        >
                          {batch.factories.map((f) => td(f)).join(' / ')}
                        </strong>
                      ) : (
                        <>
                          <strong className="text-foreground font-medium select-all">
                            {td(batch.factories[0] || norm.factory)}
                          </strong>
                          {item.supplier &&
                            item.supplier !== (batch.factories[0] || norm.factory) && (
                              <span className="text-[10px] text-muted-foreground">
                                {tf('(原厂名: {name})', '(Original: {name})', { name: item.supplier })}
                              </span>
                            )}
                        </>
                      )}
                    </div>
                    {norm.threshold.hit && (
                      <span className="text-[10px] text-warning font-medium">
                        {tf('货期{status} (阈值 {limit} 天)', 'Lead-time {status} (limit {limit}d)', {
                          status: td(norm.threshold.hit),
                          limit: norm.threshold.limit,
                        })}
                      </span>
                    )}
                  </div>

                  {/* 六个交期节点 (下单日、需求交期、承诺开始~结束、实际开始~结束) */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 md:gap-2 bg-muted/30 rounded px-2 py-1.5 text-[10px] border border-border/30">
                    <div className="flex items-center justify-between gap-2 md:block min-w-0">
                      <span className="text-muted-foreground shrink-0 md:block">{t('下单 / 需求日', 'Order / Req Date')}</span>
                      <span className="font-mono text-foreground font-medium text-[11px] block select-all whitespace-nowrap">
                        {formatDate(item.orderDate)} / {formatDate(item.demandDate)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 md:block min-w-0">
                      <span className="text-muted-foreground shrink-0 md:block">{t('承诺交期 (起~止)', 'Promised (Start~End)')}</span>
                      <span className="font-mono text-foreground font-medium text-[11px] block select-all whitespace-nowrap">
                        {formatDate(item.promisedStartDateRaw)} ~{' '}
                        {formatDate(
                          item.promisedEndDateRaw ?? item.promisedDate ?? item.estimatedShipmentDate,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 md:block min-w-0">
                      <span className="text-muted-foreground shrink-0 md:block">{t('实际交期 (起~止)', 'Actual (Start~End)')}</span>
                      <span className="font-mono text-success font-medium text-[11px] block select-all whitespace-nowrap">
                        {formatDate(item.actualStartDateRaw)} ~{' '}
                        {formatDate(
                          item.actualEndDateRaw ??
                            item.actualShipmentDate ??
                            item.actualShipmentTime ??
                            item.actualArrivalDate,
                        )}
                      </span>
                    </div>
                  </div>

                  {/* 状态冲突说明 */}
                  {batch.conflicts.length > 0 && (
                    <div className="mt-1 px-2 py-0.5 rounded bg-warning/10 border border-warning/30 text-[10px] text-warning">
                      {tf('状态核对：{items}', 'Status Check: {items}', {
                        items: batch.conflicts.map((c) => td(c)).join(t('；', '; ')),
                      })}
                    </div>
                  )}

                  {/* 本周生产进度反馈与事件记录 */}
                  <div className="mt-1.5 pt-1.5 border-t border-border/40 flex flex-col gap-1 text-[10px]">
                    <div className="flex items-start gap-1.5">
                      <span className="text-muted-foreground shrink-0 flex items-center gap-1">
                        <Clock size={11} className="text-primary" />
                        {t('本周生产进度反馈:', 'Weekly Progress:')}
                      </span>
                      <span
                        className={`break-words select-all ${
                          item.weeklyFeedback
                            ? 'text-foreground font-medium'
                            : 'text-muted-foreground/60'
                        }`}
                      >
                        {item.weeklyFeedback || '—'}
                      </span>
                    </div>
                    <div className="flex items-start gap-1.5">
                      <span className="text-muted-foreground shrink-0 flex items-center gap-1">
                        <AlertCircle size={11} className="text-warning" />
                        {t('事件记录:', 'Event Log:')}
                      </span>
                      <span
                        className={`break-words select-all ${
                          item.eventRecord
                            ? 'text-foreground font-medium'
                            : 'text-muted-foreground/60'
                        }`}
                      >
                        {item.eventRecord || '—'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {activeHoveredBatch && (
        <DockLeftHoverPortal
          coords={hoverCoords}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          onClose={closeImmediately}
          ariaLabel={t('采购订单聚合批次悬浮详情', 'Purchase Order Batch Details')}
        >
          <PurchaseBatchHoverContent batch={activeHoveredBatch} mode={mode} />
        </DockLeftHoverPortal>
      )}
    </div>
  );
};

export default SkuPurchaseDetailTab;
