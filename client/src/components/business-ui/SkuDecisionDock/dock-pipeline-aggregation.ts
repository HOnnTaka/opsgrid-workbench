import {
  type Table4InTransitItem,
  isPlannedInTransitBatch,
  getItemDisplayInTransitQty,
  getItemReceivedQty,
  hasConfirmedInTransitReceipt,
  resolveInTransitLogisticsStatus,
  compareInTransitBatches,
  extractDateFromOrderNo,
  resolveInTransitBatchEffectiveDate,
} from '@shared/daily-inventory-v3-assembler';
import {
  fromTable5BPurchaseDetailItem,
  normalizeDeliveryTrackingRow,
  type DeliveryTrackingNormalizedRow,
  type Table5BPurchaseDetailCompatItem,
} from '@shared/delivery-tracking-semantics';
import {
  allocateSkuPurchasePoolFifo,
  aggregateDeductionTraces,
  hasExplicitRawQty,
  isDeductionTraceCurrent,
  isPurchaseOrderEnded,
  parseOptionalFiniteNumber,
  type AggregatedDeductionTraceSummary,
  type PurchasePoolDeductionTrace,
  type PurchasePoolSummaryInput,
} from '@shared/purchase-pool-deduction';
import type { Item } from '@/pages/DailyInventory/types';
import type { SkuDecisionDockMode, SpuColorSummary } from './types';

export interface SkuDimensionMeta {
  sku: string;
  colorName: string;
  colorImage?: string;
  sizeName: string;
}

export function formatSizeLabel(raw?: unknown): string {
  if (raw === undefined || raw === null) return '—';
  const s = String(raw).trim();
  if (!s || s === '-' || s === '—') return '—';
  if (/^\d+(\.\d+)?$/.test(s)) {
    return `${s}码`;
  }
  return s;
}

export function compareSizeLabels(
  sizeA: string,
  sizeB: string,
  skuA = '',
  skuB = '',
): number {
  const cleanA = String(sizeA || '').trim();
  const cleanB = String(sizeB || '').trim();
  const numA = parseFloat(cleanA.replace(/[^0-9.]/g, ''));
  const numB = parseFloat(cleanB.replace(/[^0-9.]/g, ''));
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  if (cleanA !== cleanB) {
    return cleanA.localeCompare(cleanB, 'zh-CN', { numeric: true });
  }
  return String(skuA || '').localeCompare(String(skuB || ''), 'zh-CN', {
    numeric: true,
  });
}

export function buildSkuDimensionMetaMap(options?: {
  skuItems?: Item[];
  allSpuColors?: SpuColorSummary[];
  fallbackColorName?: string;
}): Map<string, SkuDimensionMeta> {
  const map = new Map<string, SkuDimensionMeta>();
  const fallbackColor = String(options?.fallbackColorName || '').trim();

  if (options?.allSpuColors) {
    for (const colorGroup of options.allSpuColors) {
      const groupColorName = String(colorGroup.name || colorGroup.key || fallbackColor || '默认颜色').trim();
      const groupImage = colorGroup.image ? String(colorGroup.image).trim() : undefined;
      for (const item of colorGroup.skus || []) {
        const sku = String(item?.cells?.skuCode || item?.cells?.sku || item?.id || '')
          .trim()
          .toUpperCase();
        if (!sku) continue;
        const itemColor = String(item?.cells?.color || groupColorName || '默认颜色').trim();
        const itemImage =
          groupImage || (item?.cells?.image ? String(item.cells.image).trim() : undefined);
        const sizeName = formatSizeLabel(item?.cells?.size);
        map.set(sku, {
          sku,
          colorName: itemColor || '默认颜色',
          colorImage: itemImage,
          sizeName,
        });
      }
    }
  }

  if (options?.skuItems) {
    for (const item of options.skuItems) {
      const sku = String(item?.cells?.skuCode || item?.cells?.sku || item?.id || '')
        .trim()
        .toUpperCase();
      if (!sku) continue;
      const existing = map.get(sku);
      const colorName =
        existing?.colorName ||
        String(item?.cells?.color || fallbackColor || '默认颜色').trim() ||
        '默认颜色';
      const colorImage =
        existing?.colorImage ||
        (item?.cells?.image ? String(item.cells.image).trim() : undefined);
      const sizeName =
        existing?.sizeName && existing.sizeName !== '—'
          ? existing.sizeName
          : formatSizeLabel(item?.cells?.size);
      map.set(sku, {
        sku,
        colorName,
        colorImage,
        sizeName,
      });
    }
  }

  return map;
}

export function resolveSkuMeta(
  rawSku: string,
  metaMap?: Map<string, SkuDimensionMeta>,
  rowHint?: {
    colorName?: string | null;
    sizeName?: string | null;
    colorImageUrl?: string | null;
    fallbackColorName?: string;
  },
): SkuDimensionMeta {
  const skuKey = String(rawSku || '').trim().toUpperCase();
  const hit = metaMap?.get(skuKey);
  const colorName =
    (rowHint?.colorName && String(rowHint.colorName).trim()) ||
    hit?.colorName ||
    (rowHint?.fallbackColorName && String(rowHint.fallbackColorName).trim()) ||
    '默认颜色';
  const colorImage =
    (rowHint?.colorImageUrl && String(rowHint.colorImageUrl).trim()) ||
    hit?.colorImage;
  const rawHintSize = rowHint?.sizeName ? formatSizeLabel(rowHint.sizeName) : '—';
  const sizeName =
    rawHintSize !== '—' ? rawHintSize : hit?.sizeName || '—';

  return {
    sku: String(rawSku || '').trim() || skuKey || '—',
    colorName,
    colorImage,
    sizeName,
  };
}

export interface InTransitSkuEntry {
  sku: string;
  colorName: string;
  colorImage?: string;
  sizeName: string;
  qty: number;
  receivedQty: number;
  isPlanned: boolean;
  rawItem: Table4InTransitItem;
}

export interface InTransitColorGroup {
  colorName: string;
  colorImage?: string;
  totalQty: number;
  totalReceivedQty: number;
  entries: InTransitSkuEntry[];
}

export interface AggregatedInTransitBatch {
  batchKey: string;
  representative: Table4InTransitItem;
  countryStr: string;
  isPlanned: boolean;
  isReceivedCompleted: boolean;
  status: string;
  orderNo: string;
  cabinetNo: string;
  shippingMethod: string;
  totalQty: number;
  totalReceivedQty: number;
  rawRowCount: number;
  skuCount: number;
  colorCount: number;
  entries: InTransitSkuEntry[];
  colorGroups: InTransitColorGroup[];
}

export function buildInTransitBatchKey(
  item: Table4InTransitItem,
  mode: SkuDecisionDockMode,
  index: number,
): string {
  const countryStr = Array.isArray(item.country)
    ? item.country.join('/')
    : String(item.country || '未分配').trim();
  const isPlanned = isPlannedInTransitBatch(item);
  const orderNoNorm = String(item.orderNo || '').trim().toUpperCase();
  const cabinetNoNorm = String(item.cabinetNo || '').trim().toUpperCase();
  const status = resolveInTransitLogisticsStatus(item);

  if (mode === 'sku') {
    return `SKU__${item.baseRecordId || `${orderNoNorm}_${cabinetNoNorm}_${index}`}`;
  }

  if (orderNoNorm || cabinetNoNorm) {
    return `${countryStr}__${isPlanned ? 'PLANNED' : 'TMS'}__${orderNoNorm || '-'}__${cabinetNoNorm || '-'}`;
  }

  const shipD = String(item.shipDate || item.chuYunDate || '').slice(0, 10);
  const etaD = String(item.estimatedArrivalDate || '').slice(0, 10);
  return `${countryStr}__${isPlanned ? 'PLANNED' : 'TMS'}__NO_DOC__${status}__${shipD}__${etaD}__${index}`;
}

function pickLatestDate(
  a?: string | null,
  b?: string | null,
): string | null | undefined {
  const cleanA = a ? String(a).trim().slice(0, 10) : '';
  const cleanB = b ? String(b).trim().slice(0, 10) : '';
  const validA = /^\d{4}-\d{2}-\d{2}$/.test(cleanA);
  const validB = /^\d{4}-\d{2}-\d{2}$/.test(cleanB);
  if (validA && validB) {
    return cleanB > cleanA ? b : a;
  }
  if (validB) return b;
  if (validA) return a;
  return a || b;
}

function getInTransitStatusRank(status?: string | null): number {
  const s = String(status || '').trim();
  if (s === '运输中') return 1;
  if (s === '已装柜') return 2;
  if (s === '待发货') return 3;
  if (s === '已到货') return 4;
  return 5;
}

export function aggregateInTransitBatches(
  items: Table4InTransitItem[],
  mode: SkuDecisionDockMode = 'sku',
  metaMap?: Map<string, SkuDimensionMeta>,
  fallbackColorName?: string,
): AggregatedInTransitBatch[] {
  const batchMap = new Map<
    string,
    {
      batchKey: string;
      representative: Table4InTransitItem;
      countryStr: string;
      isPlanned: boolean;
      status: string;
      orderNo: string;
      cabinetNo: string;
      shippingMethod: string;
      totalQty: number;
      totalReceivedQty: number;
      allReceiptsConfirmed: boolean;
      rawRowCount: number;
      skuEntryMap: Map<string, InTransitSkuEntry>;
    }
  >();

  items.forEach((item, index) => {
    const batchKey = buildInTransitBatchKey(item, mode, index);
    const countryStr = Array.isArray(item.country)
      ? item.country.join('/')
      : String(item.country || '未分配').trim();
    const isPlanned = isPlannedInTransitBatch(item);
    const qty = getItemDisplayInTransitQty(item);
    const receivedQty = getItemReceivedQty(item) ?? 0;
    const status = resolveInTransitLogisticsStatus(item);
    const meta = resolveSkuMeta(item.sku, metaMap, { fallbackColorName });

    let group = batchMap.get(batchKey);
    if (!group) {
      group = {
        batchKey,
        representative: { ...item },
        countryStr,
        isPlanned,
        status,
        orderNo: String(item.orderNo || '').trim(),
        cabinetNo: String(item.cabinetNo || '').trim(),
        shippingMethod: String(item.shippingMethod || '').trim(),
        totalQty: 0,
        totalReceivedQty: 0,
        allReceiptsConfirmed: true,
        rawRowCount: 0,
        skuEntryMap: new Map(),
      };
      batchMap.set(batchKey, group);
    } else {
      // 补齐并取同批次各行中最新/最高优先级的业务状态、日期与轨迹备注
      const rep = group.representative;
      if (getInTransitStatusRank(status) < getInTransitStatusRank(group.status)) {
        group.status = status;
        rep.status = status;
      }
      if (!rep.forwarderTrackingStatus && item.forwarderTrackingStatus) {
        rep.forwarderTrackingStatus = item.forwarderTrackingStatus;
      }
      if (!rep.logisticsRemark && item.logisticsRemark) {
        rep.logisticsRemark = item.logisticsRemark;
      }
      rep.zhuangGuiDate = pickLatestDate(rep.zhuangGuiDate, item.zhuangGuiDate);
      rep.shipDate = pickLatestDate(rep.shipDate, item.shipDate);
      rep.chuYunDate = pickLatestDate(rep.chuYunDate, item.chuYunDate);
      rep.portArrivalDate = pickLatestDate(rep.portArrivalDate, item.portArrivalDate);
      rep.estimatedArrivalDate = pickLatestDate(
        rep.estimatedArrivalDate,
        item.estimatedArrivalDate,
      );
      rep.actualArrivalDate = pickLatestDate(rep.actualArrivalDate, item.actualArrivalDate);
      if (!rep.shippingMethod && item.shippingMethod) {
        rep.shippingMethod = item.shippingMethod;
        group.shippingMethod = String(item.shippingMethod).trim();
      }
    }

    group.totalQty += qty;
    group.totalReceivedQty += receivedQty;
    group.allReceiptsConfirmed &&= hasConfirmedInTransitReceipt(item);
    group.rawRowCount += 1;

    const skuKey = mode === 'sku' ? `${meta.sku}__${index}` : meta.sku.toUpperCase();
    const existingEntry = group.skuEntryMap.get(skuKey);
    if (existingEntry) {
      existingEntry.qty += qty;
      existingEntry.receivedQty += receivedQty;
    } else {
      group.skuEntryMap.set(skuKey, {
        sku: meta.sku,
        colorName: meta.colorName,
        colorImage: meta.colorImage,
        sizeName: meta.sizeName,
        qty,
        receivedQty,
        isPlanned,
        rawItem: item,
      });
    }
  });

  const result: AggregatedInTransitBatch[] = [];
  for (const group of batchMap.values()) {
    group.representative.status = group.status;
    if (!group.representative.orderNo && group.orderNo) {
      group.representative.orderNo = group.orderNo;
    }
    if (!group.representative.cabinetNo && group.cabinetNo) {
      group.representative.cabinetNo = group.cabinetNo;
    }
    if (!group.representative.shippingMethod && group.shippingMethod) {
      group.representative.shippingMethod = group.shippingMethod;
    }
    if (group.isPlanned) {
      group.representative.plannedShipmentQty = group.totalQty;
    } else {
      group.representative.inTransitQty = group.totalQty;
      group.representative.tmsInTransit = group.totalQty;
      group.representative.receivedQty = group.allReceiptsConfirmed ? group.totalReceivedQty : null;
    }

    const isReceivedCompleted = group.allReceiptsConfirmed && group.totalReceivedQty > 0;

    const entries = Array.from(group.skuEntryMap.values()).sort((a, b) => {
      if (a.colorName !== b.colorName) {
        return a.colorName.localeCompare(b.colorName, 'zh-CN');
      }
      return compareSizeLabels(a.sizeName, b.sizeName, a.sku, b.sku);
    });

    const colorGroupMap = new Map<string, InTransitColorGroup>();
    for (const entry of entries) {
      let cg = colorGroupMap.get(entry.colorName);
      if (!cg) {
        cg = {
          colorName: entry.colorName,
          colorImage: entry.colorImage,
          totalQty: 0,
          totalReceivedQty: 0,
          entries: [],
        };
        colorGroupMap.set(entry.colorName, cg);
      } else if (!cg.colorImage && entry.colorImage) {
        cg.colorImage = entry.colorImage;
      }
      cg.totalQty += entry.qty;
      cg.totalReceivedQty += entry.receivedQty;
      cg.entries.push(entry);
    }

    const colorGroups = Array.from(colorGroupMap.values()).sort(
      (a, b) =>
        b.totalQty - a.totalQty ||
        b.totalReceivedQty - a.totalReceivedQty ||
        a.colorName.localeCompare(b.colorName, 'zh-CN'),
    );

    result.push({
      batchKey: group.batchKey,
      representative: group.representative,
      countryStr: group.countryStr,
      isPlanned: group.isPlanned,
      isReceivedCompleted,
      status: group.status,
      orderNo: group.orderNo,
      cabinetNo: group.cabinetNo,
      shippingMethod: group.shippingMethod,
      totalQty: group.totalQty,
      totalReceivedQty: group.totalReceivedQty,
      rawRowCount: group.rawRowCount,
      skuCount: entries.length,
      colorCount: colorGroups.length,
      entries,
      colorGroups,
    });
  }

  return result.sort(compareAggregatedInTransitBatches);
}

/**
 * 权威读取聚合批次的最初业务发生时间 (YYYY-MM-DD)，还原 TMS 原始制单发生顺序
 * 精简代码：只用最初日期
 * 1. 优先直接从聚合批次单号提取最初制单日期 (extractDateFromOrderNo)
 * 2. 其次从 representative 解析最初日期
 * 3. 兜底从 entries 各明细解析最初日期
 */
export function resolveAggregatedBatchEffectiveDate(batch: AggregatedInTransitBatch): string {
  const orderDate = extractDateFromOrderNo(batch.orderNo || batch.representative?.orderNo);
  if (orderDate) return orderDate;

  const repDate = resolveInTransitBatchEffectiveDate(batch.representative);
  if (repDate) return repDate;

  for (const entry of batch.entries) {
    if (entry.rawItem) {
      const d = resolveInTransitBatchEffectiveDate(entry.rawItem);
      if (d) return d;
    }
  }

  return '';
}

/**
 * 权威比较：聚合批次排序规则（海外在途 Tab 卡片绝对真相源，还原 TMS 原始顺序）
 * 1. 最初业务日期倒序 (DESC: 最新在最前，11-10 > 11-05 > 10-30 > 10-26 > 10-16)
 *    有业务日期者绝对优先于无日期者
 * 2. 时间相同时，按单号倒序 (DESC)
 * 3. 单号相同时，按柜号倒序 (DESC)
 * 4. 柜号相同时，按批次总件数倒序 (DESC)
 */
export function compareAggregatedInTransitBatches(
  a: AggregatedInTransitBatch,
  b: AggregatedInTransitBatch,
): number {
  const dateA = resolveAggregatedBatchEffectiveDate(a);
  const dateB = resolveAggregatedBatchEffectiveDate(b);
  if (dateA !== dateB) {
    if (!dateA && dateB) return 1;
    if (dateA && !dateB) return -1;
    return dateB.localeCompare(dateA);
  }

  const orderA = String(a.orderNo || a.representative?.orderNo || '').trim();
  const orderB = String(b.orderNo || b.representative?.orderNo || '').trim();
  if (orderA !== orderB) {
    return orderB.localeCompare(orderA);
  }

  const cabA = String(a.cabinetNo || a.representative?.cabinetNo || '').trim();
  const cabB = String(b.cabinetNo || b.representative?.cabinetNo || '').trim();
  if (cabA !== cabB) {
    return cabB.localeCompare(cabA);
  }

  return b.totalQty - a.totalQty || b.totalReceivedQty - a.totalReceivedQty;
}

export interface PurchaseSkuEntry {
  sku: string;
  colorName: string;
  colorImage?: string;
  sizeName: string;
  purchaseQty: number | null;
  passedQty: number | null;
  receivedQty: number | null;
  inTransitQty: number;
  inProductionQty: number | null;
  passedAwaitingQty: number | null;
  productionAwaitingQty: number | null;
  deductedOccupiedQty: number;
  deductionTrace?: PurchasePoolDeductionTrace | null;
  traceSummary?: AggregatedDeductionTraceSummary;
  mergedRowCount?: number;
  status: string;
  rawItem: Table5BPurchaseDetailCompatItem;
  norm: DeliveryTrackingNormalizedRow;
}

export interface PurchaseColorGroup {
  colorName: string;
  colorImage?: string;
  skuCount: number;
  totalPurchaseQty: number | null;
  totalPassedQty: number | null;
  totalReceivedQty: number | null;
  totalInTransitQty: number;
  totalInProductionQty: number | null;
  totalPassedAwaitingQty: number | null;
  totalProductionAwaitingQty: number | null;
  totalDeductedOccupiedQty: number;
  traceSummary: AggregatedDeductionTraceSummary;
  entries: PurchaseSkuEntry[];
}

export type PurchaseAggregationDimension = 'pr' | 'po';

export interface AggregatedPurchaseBatch {
  key: string;
  groupBy: PurchaseAggregationDimension;
  purchaseOrderNos: string[];
  factories: string[];
  representativeItem: Table5BPurchaseDetailCompatItem;
  representativeNorm: DeliveryTrackingNormalizedRow;
  hasExtendedQty: boolean;
  totalPurchaseQty: number | null;
  totalPassedQty: number | null;
  totalReceivedQty: number | null;
  totalInTransitQty: number;
  totalInProductionQty: number | null;
  totalPassedAwaitingQty: number | null;
  totalProductionAwaitingQty: number | null;
  totalDeductedOccupiedQty: number;
  traceSummary: AggregatedDeductionTraceSummary;
  conflicts: string[];
  rawRowCount: number;
  skuCount: number;
  colorCount: number;
  entries: PurchaseSkuEntry[];
  colorGroups: PurchaseColorGroup[];
}

function getPurchaseStatusPriority(status?: string | null): number {
  const s = String(status || '').trim();
  if (!s) return 4;
  if (s === '超期' || s === '逾期') return 1;
  if (isPurchaseOrderEnded(s)) return 3;
  return 2;
}

function addNullableQty(acc: number | null, val: number | null): number | null {
  if (val === null || val === undefined || Number.isNaN(val)) return acc;
  return (acc ?? 0) + val;
}

export function aggregatePurchaseDetailBatches(
  sortedPurchaseDetails: Table5BPurchaseDetailCompatItem[],
  mode: SkuDecisionDockMode = 'sku',
  metaMap?: Map<string, SkuDimensionMeta>,
  fallbackColorName?: string,
  purchaseSummaryList?: readonly PurchasePoolSummaryInput[] | null,
  groupBy: PurchaseAggregationDimension = 'pr',
): AggregatedPurchaseBatch[] {
  const allHavePrecomputedTrace =
    sortedPurchaseDetails.length > 0 &&
    sortedPurchaseDetails.every((item) => isDeductionTraceCurrent(item.deductionTrace));
  const hasExplicitSummaryList =
    Array.isArray(purchaseSummaryList) && purchaseSummaryList.length > 0;

  let deductedDetails: Array<
    Table5BPurchaseDetailCompatItem & {
      postDeductedInProduction?: number | null;
      postDeductedPassedAwaiting?: number | null;
      postDeductedProductionAwaiting?: number | null;
      deductedOccupiedQty?: number;
      deductionTrace?: PurchasePoolDeductionTrace;
    }
  >;

  if (allHavePrecomputedTrace && !hasExplicitSummaryList) {
    deductedDetails = sortedPurchaseDetails;
  } else {
    const mergedSummaryMap = new Map<string, PurchasePoolSummaryInput>();
    for (const item of sortedPurchaseDetails) {
      const tr = item.deductionTrace;
      if (!tr) continue;
      const skuKey = String(tr.sku || item.sku || '')
        .trim()
        .toUpperCase();
      if (!skuKey || mergedSummaryMap.has(skuKey)) continue;
      mergedSummaryMap.set(skuKey, {
        sku: skuKey,
        factoryOccupied: tr.skuOccupiedTotal,
        passedAwaiting: tr.table5aPassedAwaiting,
        productionAwaiting: tr.table5aProductionAwaiting,
        inProduction: tr.table5aInProduction,
      });
    }
    if (hasExplicitSummaryList) {
      for (const sum of purchaseSummaryList!) {
        const skuKey = String(sum?.sku || '')
          .trim()
          .toUpperCase();
        if (!skuKey) continue;
        mergedSummaryMap.set(skuKey, { ...sum, sku: skuKey });
      }
    }
    deductedDetails = allocateSkuPurchasePoolFifo(
      sortedPurchaseDetails,
      Array.from(mergedSummaryMap.values()),
    ).items;
  }

  const batchMap = new Map<
    string,
    {
      key: string;
      poNoSet: Set<string>;
      purchaseOrderNos: string[];
      factorySet: Set<string>;
      factories: string[];
      representativeItem: Table5BPurchaseDetailCompatItem;
      representativeNorm: DeliveryTrackingNormalizedRow;
      hasExtendedQty: boolean;
      totalPurchaseQty: number | null;
      totalPassedQty: number | null;
      totalReceivedQty: number | null;
      totalInTransitQty: number;
      totalInProductionQty: number | null;
      totalPassedAwaitingQty: number | null;
      totalProductionAwaitingQty: number | null;
      totalDeductedOccupiedQty: number;
      deductedItems: typeof deductedDetails;
      colorDeductedItemsMap: Map<string, typeof deductedDetails>;
      skuDeductedItemsMap: Map<string, typeof deductedDetails>;
      conflictSet: Set<string>;
      rawRowCount: number;
      skuEntryMap: Map<string, PurchaseSkuEntry>;
    }
  >();

  deductedDetails.forEach((item, idx) => {
    const raw = fromTable5BPurchaseDetailItem(item, idx);
    const norm = normalizeDeliveryTrackingRow(raw, item.snapshotDate || undefined);
    const singleKey = String(norm.id || `${item.purchaseOrderNo || 'PO'}_${idx}`);

    const poRaw = String(item.purchaseOrderNo || '').trim();
    const prRaw = String(item.demandOrderNo || '').trim();
    const poNorm = poRaw.toUpperCase();
    const prNorm = prRaw.toUpperCase();
    const factoryNorm = String(norm.factory || item.supplier || '').trim();

    const batchKey =
      mode === 'sku'
        ? singleKey
        : groupBy === 'pr'
          ? prNorm
            ? `PR_BATCH__${prNorm}`
            : poNorm
              ? `PO_BATCH__${poNorm}__-__${factoryNorm}`
              : `PO_SINGLE__${singleKey}`
          : poNorm
            ? `PO_BATCH__${poNorm}__${prNorm || '-'}__${factoryNorm}`
            : `PO_SINGLE__${singleKey}`;

    const meta = resolveSkuMeta(item.sku, metaMap, {
      colorName: item.colorName,
      sizeName: item.sizeName,
      colorImageUrl: item.colorImageUrl || item.spuImageUrl,
      fallbackColorName,
    });

    const itemHasExtendedQty =
      hasExplicitRawQty(item.purchaseQtyRaw) ||
      hasExplicitRawQty(item.passedQtyRaw) ||
      hasExplicitRawQty(item.passedInspectionQtyRaw) ||
      hasExplicitRawQty(item.receivedQtyRaw);

    const purchaseQty = norm.qty.purchase.value;
    const passedQty = norm.qty.passed.value;
    const receivedQty = norm.qty.received.value;
    const fallbackInTransit =
      parseOptionalFiniteNumber(item.preDeductedInTransit) ??
      parseOptionalFiniteNumber(item.inTransitQtyRaw) ??
      parseOptionalFiniteNumber(item.inTransitQty) ??
      0;
    const inTransitQty =
      norm.qty.inTransit.value !== null ? norm.qty.inTransit.value : fallbackInTransit;
    const inProductionQty = item.postDeductedInProduction ?? norm.inProductionQty ?? null;
    const passedAwaitingQty = item.postDeductedPassedAwaiting ?? norm.passedAwaitingQty ?? null;
    const productionAwaitingQty =
      item.postDeductedProductionAwaiting ?? norm.productionAwaitingQty ?? null;
    const deductedOccupiedQty = item.deductedOccupiedQty ?? norm.deductedOccupiedQty ?? 0;
    const deductionTrace = item.deductionTrace ?? norm.deductionTrace ?? null;

    let group = batchMap.get(batchKey);
    if (!group) {
      group = {
        key: batchKey,
        poNoSet: new Set<string>(),
        purchaseOrderNos: [],
        factorySet: new Set<string>(),
        factories: [],
        representativeItem: { ...item },
        representativeNorm: { ...norm },
        hasExtendedQty: itemHasExtendedQty,
        totalPurchaseQty: null,
        totalPassedQty: null,
        totalReceivedQty: null,
        totalInTransitQty: 0,
        totalInProductionQty: null,
        totalPassedAwaitingQty: null,
        totalProductionAwaitingQty: null,
        totalDeductedOccupiedQty: 0,
        deductedItems: [],
        colorDeductedItemsMap: new Map(),
        skuDeductedItemsMap: new Map(),
        conflictSet: new Set<string>(),
        rawRowCount: 0,
        skuEntryMap: new Map(),
      };
      batchMap.set(batchKey, group);
    } else {
      group.hasExtendedQty = group.hasExtendedQty || itemHasExtendedQty;
      const rep = group.representativeItem;
      const repNorm = group.representativeNorm;
      if (
        norm.material === '缺料' ||
        (repNorm.material === '未同步' && norm.material !== '未同步')
      ) {
        repNorm.material = norm.material;
      }
      if (!repNorm.threshold.hit && norm.threshold.hit) {
        repNorm.threshold = norm.threshold;
      }
      if (!rep.demandOrderNo && prRaw) {
        rep.demandOrderNo = prRaw;
      }
      if (!rep.purchaseOrderNo && poRaw) {
        rep.purchaseOrderNo = poRaw;
      }
      if (!rep.weeklyFeedback && item.weeklyFeedback) {
        rep.weeklyFeedback = item.weeklyFeedback;
      }
      if (!rep.eventRecord && item.eventRecord) {
        rep.eventRecord = item.eventRecord;
      }
      if (!rep.overdueJudgment && item.overdueJudgment) {
        rep.overdueJudgment = item.overdueJudgment;
      }
      rep.orderDate = pickLatestDate(rep.orderDate, item.orderDate);
      rep.demandDate = pickLatestDate(rep.demandDate, item.demandDate);
      rep.promisedStartDateRaw = pickLatestDate(
        rep.promisedStartDateRaw,
        item.promisedStartDateRaw,
      );
      rep.promisedEndDateRaw = pickLatestDate(rep.promisedEndDateRaw, item.promisedEndDateRaw);
      rep.promisedDate = pickLatestDate(rep.promisedDate, item.promisedDate);
      rep.estimatedShipmentDate = pickLatestDate(
        rep.estimatedShipmentDate,
        item.estimatedShipmentDate,
      );
      rep.actualStartDateRaw = pickLatestDate(rep.actualStartDateRaw, item.actualStartDateRaw);
      rep.actualEndDateRaw = pickLatestDate(rep.actualEndDateRaw, item.actualEndDateRaw);
      rep.actualShipmentDate = pickLatestDate(rep.actualShipmentDate, item.actualShipmentDate);
      if (
        item.status &&
        getPurchaseStatusPriority(item.status) < getPurchaseStatusPriority(rep.status)
      ) {
        rep.status = item.status;
      }
    }

    if (poRaw && !group.poNoSet.has(poNorm)) {
      group.poNoSet.add(poNorm);
      group.purchaseOrderNos.push(poRaw);
    }
    const factoryDisplay = String(norm.factory || '').trim();
    if (factoryDisplay && !group.factorySet.has(factoryDisplay)) {
      group.factorySet.add(factoryDisplay);
      group.factories.push(factoryDisplay);
    }

    group.totalPurchaseQty = addNullableQty(group.totalPurchaseQty, purchaseQty);
    group.totalPassedQty = addNullableQty(group.totalPassedQty, passedQty);
    group.totalReceivedQty = addNullableQty(group.totalReceivedQty, receivedQty);
    group.totalInTransitQty += inTransitQty;
    group.totalInProductionQty = addNullableQty(
      group.totalInProductionQty,
      inProductionQty,
    );
    group.totalPassedAwaitingQty = addNullableQty(
      group.totalPassedAwaitingQty,
      passedAwaitingQty,
    );
    group.totalProductionAwaitingQty = addNullableQty(
      group.totalProductionAwaitingQty,
      productionAwaitingQty,
    );
    group.totalDeductedOccupiedQty += deductedOccupiedQty;
    group.deductedItems.push(item);
    const existingColorItems = group.colorDeductedItemsMap.get(meta.colorName);
    if (existingColorItems) {
      existingColorItems.push(item);
    } else {
      group.colorDeductedItemsMap.set(meta.colorName, [item]);
    }
    group.rawRowCount += 1;
    for (const c of norm.conflicts) {
      group.conflictSet.add(c);
    }

    const skuKey =
      mode === 'sku'
        ? `${meta.sku}__${idx}`
        : groupBy === 'pr'
          ? `${meta.sku.toUpperCase()}__${poNorm || idx}`
          : meta.sku.toUpperCase();
    const existingSkuItems = group.skuDeductedItemsMap.get(skuKey);
    if (existingSkuItems) {
      existingSkuItems.push(item);
    } else {
      group.skuDeductedItemsMap.set(skuKey, [item]);
    }
    const existing = group.skuEntryMap.get(skuKey);
    if (existing) {
      existing.purchaseQty = addNullableQty(existing.purchaseQty, purchaseQty);
      existing.passedQty = addNullableQty(existing.passedQty, passedQty);
      existing.receivedQty = addNullableQty(existing.receivedQty, receivedQty);
      existing.inTransitQty += inTransitQty;
      existing.inProductionQty = addNullableQty(existing.inProductionQty, inProductionQty);
      existing.passedAwaitingQty = addNullableQty(
        existing.passedAwaitingQty,
        passedAwaitingQty,
      );
      existing.productionAwaitingQty = addNullableQty(
        existing.productionAwaitingQty,
        productionAwaitingQty,
      );
      existing.deductedOccupiedQty += deductedOccupiedQty;
    } else {
      group.skuEntryMap.set(skuKey, {
        sku: meta.sku,
        colorName: meta.colorName,
        colorImage: meta.colorImage,
        sizeName: meta.sizeName,
        purchaseQty,
        passedQty,
        receivedQty,
        inTransitQty,
        inProductionQty,
        passedAwaitingQty,
        productionAwaitingQty,
        deductedOccupiedQty,
        deductionTrace,
        status: item.status || '进行中',
        rawItem: item,
        norm,
      });
    }
  });

  const result: AggregatedPurchaseBatch[] = [];
  for (const group of batchMap.values()) {
    for (const [skuKey, entry] of group.skuEntryMap.entries()) {
      const skuItems = group.skuDeductedItemsMap.get(skuKey) || [];
      if (skuItems.length > 1) {
        entry.mergedRowCount = skuItems.length;
        entry.traceSummary = aggregateDeductionTraces(skuItems);
        entry.deductionTrace = null;
      }
    }
    const entries = Array.from(group.skuEntryMap.values()).sort((a, b) => {
      if (a.colorName !== b.colorName) {
        return a.colorName.localeCompare(b.colorName, 'zh-CN');
      }
      const sizeCmp = compareSizeLabels(a.sizeName, b.sizeName, a.sku, b.sku);
      if (sizeCmp !== 0) return sizeCmp;
      const poA = String(a.rawItem.purchaseOrderNo || '').trim();
      const poB = String(b.rawItem.purchaseOrderNo || '').trim();
      return poB.localeCompare(poA);
    });
    const uniqueSkuCount = new Set(entries.map((e) => e.sku.toUpperCase())).size;

    const colorGroupMap = new Map<string, PurchaseColorGroup>();
    for (const entry of entries) {
      let cg = colorGroupMap.get(entry.colorName);
      if (!cg) {
        const colorItems = group.colorDeductedItemsMap.get(entry.colorName) || [];
        cg = {
          colorName: entry.colorName,
          colorImage: entry.colorImage,
          skuCount: 0,
          totalPurchaseQty: null,
          totalPassedQty: null,
          totalReceivedQty: null,
          totalInTransitQty: 0,
          totalInProductionQty: null,
          totalPassedAwaitingQty: null,
          totalProductionAwaitingQty: null,
          totalDeductedOccupiedQty: 0,
          traceSummary: aggregateDeductionTraces(colorItems),
          entries: [],
        };
        colorGroupMap.set(entry.colorName, cg);
      } else if (!cg.colorImage && entry.colorImage) {
        cg.colorImage = entry.colorImage;
      }
      cg.totalPurchaseQty = addNullableQty(cg.totalPurchaseQty, entry.purchaseQty);
      cg.totalPassedQty = addNullableQty(cg.totalPassedQty, entry.passedQty);
      cg.totalReceivedQty = addNullableQty(cg.totalReceivedQty, entry.receivedQty);
      cg.totalInTransitQty += entry.inTransitQty;
      cg.totalInProductionQty = addNullableQty(
        cg.totalInProductionQty,
        entry.inProductionQty,
      );
      cg.totalPassedAwaitingQty = addNullableQty(
        cg.totalPassedAwaitingQty,
        entry.passedAwaitingQty,
      );
      cg.totalProductionAwaitingQty = addNullableQty(
        cg.totalProductionAwaitingQty,
        entry.productionAwaitingQty,
      );
      cg.totalDeductedOccupiedQty += entry.deductedOccupiedQty;
      cg.entries.push(entry);
    }

    for (const cg of colorGroupMap.values()) {
      cg.skuCount = new Set(cg.entries.map((e) => e.sku.toUpperCase())).size;
    }

    const colorGroups = Array.from(colorGroupMap.values()).sort(
      (a, b) =>
        (b.totalProductionAwaitingQty ?? b.totalInTransitQty) -
          (a.totalProductionAwaitingQty ?? a.totalInTransitQty) ||
        b.totalInTransitQty - a.totalInTransitQty ||
        (b.totalPurchaseQty ?? 0) - (a.totalPurchaseQty ?? 0) ||
        a.colorName.localeCompare(b.colorName, 'zh-CN'),
    );

    result.push({
      key: group.key,
      groupBy,
      purchaseOrderNos: group.purchaseOrderNos,
      factories: group.factories,
      representativeItem: group.representativeItem,
      representativeNorm: group.representativeNorm,
      hasExtendedQty: group.hasExtendedQty,
      totalPurchaseQty: group.totalPurchaseQty,
      totalPassedQty: group.totalPassedQty,
      totalReceivedQty: group.totalReceivedQty,
      totalInTransitQty: group.totalInTransitQty,
      totalInProductionQty: group.totalInProductionQty,
      totalPassedAwaitingQty: group.totalPassedAwaitingQty,
      totalProductionAwaitingQty: group.totalProductionAwaitingQty,
      totalDeductedOccupiedQty: group.totalDeductedOccupiedQty,
      traceSummary: aggregateDeductionTraces(group.deductedItems),
      conflicts: Array.from(group.conflictSet),
      rawRowCount: group.rawRowCount,
      skuCount: uniqueSkuCount,
      colorCount: colorGroups.length,
      entries,
      colorGroups,
    });
  }

  const resolvePurchaseEffectiveDate = (it: Table5BPurchaseDetailCompatItem): string => {
    const raw =
      it.orderDate ||
      extractDateFromOrderNo(it.purchaseOrderNo) ||
      extractDateFromOrderNo(it.demandOrderNo) ||
      it.demandDate ||
      it.estimatedShipmentDate ||
      it.promisedDate ||
      '';
    return String(raw).trim().slice(0, 10);
  };

  return result.sort((a, b) => {
    const da = resolvePurchaseEffectiveDate(a.representativeItem);
    const db = resolvePurchaseEffectiveDate(b.representativeItem);
    if (da !== db) return db.localeCompare(da);
    const poA = String(a.representativeItem.purchaseOrderNo || '').trim();
    const poB = String(b.representativeItem.purchaseOrderNo || '').trim();
    const prA = String(a.representativeItem.demandOrderNo || '').trim();
    const prB = String(b.representativeItem.demandOrderNo || '').trim();
    if (groupBy === 'pr') {
      if (prA !== prB) return prB.localeCompare(prA);
      if (poA !== poB) return poB.localeCompare(poA);
    } else {
      if (poA !== poB) return poB.localeCompare(poA);
      if (prA !== prB) return prB.localeCompare(prA);
    }
    return (
      (b.totalProductionAwaitingQty ?? b.totalInTransitQty) -
        (a.totalProductionAwaitingQty ?? a.totalInTransitQty) ||
      b.totalInTransitQty - a.totalInTransitQty
    );
  });
}
