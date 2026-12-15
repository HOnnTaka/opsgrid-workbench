import { extractDateFromOrderNo } from './daily-inventory-v3-assembler';
import { cancelled, cancelledAliases } from './purchase-order-status.json';

/** PMC 生产阶段结束状态集合：仅用于多 PO 状态徽章优先级排序，不再用于剔除活跃在途池 */
export const ENDED_PURCHASE_STATUS_SET = new Set<string>([
  '完成',
  '已完成',
  '已完结',
  '生产完成',
  '完工',
  '已入库',
  '已交付',
  '已入库/已交付',
  ...cancelledAliases,
]);

export function isPurchaseOrderEnded(status?: string | null): boolean {
  const normalized = String(status ?? '').trim();
  return normalized.length > 0 && ENDED_PURCHASE_STATUS_SET.has(normalized);
}

/** 已取消采购状态集合：仅此类订单即使存在脏在途也不参与活跃待分配池，净待分配恒为 0 */
export const CANCELLED_PURCHASE_STATUS_SET = new Set<string>(cancelledAliases);

export function isPurchaseOrderCancelled(status?: string | null): boolean {
  const normalized = String(status ?? '').trim();
  return normalized.length > 0 && CANCELLED_PURCHASE_STATUS_SET.has(normalized);
}

export const PURCHASE_POOL_DEDUCTION_RULE_VERSION = 2;

export function isDeductionTraceCurrent(
  trace?: PurchasePoolDeductionTrace | null,
): boolean {
  return Boolean(
    trace && trace.ruleVersion === PURCHASE_POOL_DEDUCTION_RULE_VERSION,
  );
}

/** 判断原始标量是否真实存在（严格区分 null / undefined / 空串 与数字 0） */
export function hasExplicitRawQty(value: unknown): boolean {
  if (value === undefined || value === null || typeof value === 'boolean') {
    return false;
  }
  if (typeof value === 'bigint') {
    return Number.isFinite(Number(value));
  }
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }
  return typeof value === 'number' && Number.isFinite(value);
}

/** 严格解析可选数字：null / undefined / 空串 / 非法字符均返回 null，仅有效数字返回 finite number */
export function parseOptionalFiniteNumber(value: unknown): number | null {
  if (!hasExplicitRawQty(value)) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }
  const normalized = String(value).trim().replace(/,/g, '');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function pickFirstFiniteNumber(...candidates: unknown[]): number | null {
  for (const candidate of candidates) {
    const parsed = parseOptionalFiniteNumber(candidate);
    if (parsed !== null) return parsed;
  }
  return null;
}

function normalizeFifoDate(value?: string | null): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!isoMatch) return null;
  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]);
  const day = Number(isoMatch[3]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface PurchasePoolSummaryInput {
  sku: string;
  inProduction?: number | null;
  passedAwaiting?: number | null;
  productionAwaiting?: number | null;
  factoryOccupied?: number | null;
  factoryUsable?: number | null;
  preDeductedPassed?: number | null;
  preDeductedInTransit?: number | null;
}

export interface PurchasePoolDetailInput {
  sku: string;
  purchaseOrderNo?: string | null;
  demandOrderNo?: string | null;
  orderDate?: string | null;
  demandDate?: string | null;
  estimatedShipmentDate?: string | null;
  promisedDate?: string | null;
  status?: string | null;
  preDeductedPassed?: number | null;
  preDeductedInTransit?: number | null;
  purchaseQtyRaw?: number | string | null;
  passedQtyRaw?: number | string | null;
  passedInspectionQtyRaw?: number | string | null;
  receivedQtyRaw?: number | string | null;
  receivedInvalid?: boolean;
  inTransitQtyRaw?: number | string | null;
  purchaseQty?: number | string | null;
  passedQty?: number | string | null;
  receivedQty?: number | string | null;
  inTransitQty?: number | string | null;
}

export interface PurchasePoolPriorOrderRef {
  purchaseOrderNo: string;
  demandOrderNo: string;
  orderDate: string | null;
  deductedInTransit: number;
  deductedPassed: number;
  fifoRank?: number | null;
}

export interface PurchasePoolDeductionTrace {
  sku: string;
  /** 表 5A SKU 级占用库存总量（待发货数）；缺失表 5A 对照记录或字段为空时为 null */
  skuOccupiedTotal: number | null;
  /** 扣减前采购下单数（null 表示源行缺失） */
  rawPurchase: number | null;
  /** 扣减前累计合格数 PMC（null 表示源行缺失） */
  rawPassed: number | null;
  /** PMC 已收货数（null 表示源行缺失） */
  rawReceived: number | null;
  /** 扣减前 PMC 未收在途数（null 表示源行缺失） */
  rawInTransit: number | null;
  /** 扣减前未发已合格数 = min(rawInTransit, max(0, rawPassed - (rawReceived ?? 0))) */
  rawUnshippedPassed: number | null;
  /** 本单从扣减前在途数中扣减的占用库存 */
  deductedFromInTransit: number;
  /** 本单从扣减前未发合格数中扣减的占用库存 */
  deductedFromPassed: number;
  /** 同 SKU 其他订单在本单相关扣减阶段已优先吸收的在途占用 */
  priorInTransitAbsorbed: number;
  /** 同 SKU 其他订单优先吸收量中的未发合格部分 */
  priorPassedAbsorbed: number;
  /** 同 SKU 其他订单的优先吸收明细，含合格池先扣时优先于本单在制池的较新订单 */
  priorOrdersSummary: PurchasePoolPriorOrderRef[];
  /** 当 SKU 占用库存超出同 SKU 全量活跃在途数之和时的未消化占用余量 */
  unabsorbedOccupiedOverflow: number;
  /** 当 SKU 占用库存超出同 SKU 全量活跃未发合格数之和时的未消化合格占用余量 */
  unabsorbedPassedOverflow: number;
  /** 表 5A 参考值：SKU 级合格待分配（TMS 工厂可用数） */
  table5aPassedAwaiting: number | null;
  /** 表 5A 参考值：SKU 级生产待分配 */
  table5aProductionAwaiting: number | null;
  /** 表 5A 参考值：SKU 级生产中 */
  table5aInProduction: number | null;
  /** 跨系统差异：SKU 级表 5A 合格待分配 - FIFO 净合格待分配之和（不可比或无表 5A 时为 null） */
  tmsCrossSystemDiff: number | null;
  /** 本行在同 SKU 活跃订单中的 FIFO 扣减次序（1-based；未参与扣减为 null） */
  fifoRank: number | null;
  /** 本行是否参与 FIFO 占用扣减（未取消且 rawInTransit > 0） */
  isEligible: boolean;
  /** 未参与 FIFO 扣减原因 */
  ineligibleReason: string | null;
  /** FIFO 排序实际采纳日期（YYYY-MM-DD 或 null） */
  fifoSortDate: string | null;
  /** 扣减口径版本号（用于自动识别并重算旧快照中持久化的过期 trace） */
  ruleVersion?: number;
}

export interface DeductedPurchaseMetrics {
  /** 扣减后生产待分配 = rawInTransit - deductedFromInTransit（缺失时 null，已取消或<=0为0） */
  postDeductedProductionAwaiting: number | null;
  /** 生产中 = max(0, rawPurchase - rawPassed)（任一缺失或负数为 null） */
  postDeductedInProduction: number | null;
  /** 扣减后合格待分配 = unshippedPassedRaw - deductedFromPassed（passed 缺失时 null，已取消或<=0为0） */
  postDeductedPassedAwaiting: number | null;
  /** 本单扣除的占用库存（即 deductedFromInTransit） */
  deductedOccupiedQty: number;
  deductionTrace: PurchasePoolDeductionTrace;
}

/**
 * 解析订单参与 SKU FIFO 扣减的规范排序日期（YYYY-MM-DD）：
 * orderDate -> extractDateFromOrderNo(purchaseOrderNo) -> extractDateFromOrderNo(demandOrderNo)
 * -> demandDate -> estimatedShipmentDate / promisedDate
 */
export function resolvePurchaseOrderFifoDate(item: {
  orderDate?: string | null;
  purchaseOrderNo?: string | null;
  demandOrderNo?: string | null;
  demandDate?: string | null;
  estimatedShipmentDate?: string | null;
  promisedDate?: string | null;
}): string | null {
  return (
    normalizeFifoDate(item.orderDate) ??
    normalizeFifoDate(extractDateFromOrderNo(item.purchaseOrderNo)) ??
    normalizeFifoDate(extractDateFromOrderNo(item.demandOrderNo)) ??
    normalizeFifoDate(item.demandDate) ??
    normalizeFifoDate(item.estimatedShipmentDate ?? item.promisedDate) ??
    null
  );
}

function compareNonEmptyTextAsc(a?: string | null, b?: string | null): number {
  const ta = String(a ?? '').trim();
  const tb = String(b ?? '').trim();
  if (!ta && !tb) return 0;
  if (!ta) return 1;
  if (!tb) return -1;
  return ta < tb ? -1 : ta > tb ? 1 : 0;
}

export interface FifoSortableOrder {
  fifoSortDate: string | null;
  purchaseOrderNo?: string | null;
  demandOrderNo?: string | null;
  inputIndex: number;
}

/**
 * FIFO 扣减排序比较器（最旧优先，无日期置末）：
 * 1. fifoSortDate 升序（有日期优先于 null）
 * 2. purchaseOrderNo 升序（空白置后）
 * 3. demandOrderNo 升序（空白置后）
 * 4. 原始输入序号升序
 */
export function compareFifoOrderAsc(
  a: FifoSortableOrder,
  b: FifoSortableOrder,
): number {
  if (a.fifoSortDate && b.fifoSortDate) {
    if (a.fifoSortDate !== b.fifoSortDate) {
      return a.fifoSortDate < b.fifoSortDate ? -1 : 1;
    }
  } else if (a.fifoSortDate && !b.fifoSortDate) {
    return -1;
  } else if (!a.fifoSortDate && b.fifoSortDate) {
    return 1;
  }

  const poCmp = compareNonEmptyTextAsc(a.purchaseOrderNo, b.purchaseOrderNo);
  if (poCmp !== 0) return poCmp;

  const prCmp = compareNonEmptyTextAsc(a.demandOrderNo, b.demandOrderNo);
  if (prCmp !== 0) return prCmp;

  return a.inputIndex - b.inputIndex;
}

export function checkFifoEligibility(input: {
  status?: string | null;
  rawInTransit: number | null;
}): { eligible: boolean; reason: string | null } {
  if (isPurchaseOrderCancelled(input.status)) {
    return { eligible: false, reason: cancelled };
  }
  if (input.rawInTransit === null) {
    return { eligible: false, reason: '在途数缺失' };
  }
  if (input.rawInTransit < 0) {
    return { eligible: false, reason: '在途数量为负数(异常)' };
  }
  if (input.rawInTransit === 0) {
    return { eligible: false, reason: '在途为0或无待发' };
  }
  return { eligible: true, reason: null };
}

interface InternalPreparedRow {
  inputIndex: number;
  skuNormalized: string;
  skuDisplay: string;
  purchaseOrderNo: string;
  demandOrderNo: string;
  fifoSortDate: string | null;
  eligible: boolean;
  ineligibleReason: string | null;
  rawPurchase: number | null;
  rawPassed: number | null;
  rawReceived: number | null;
  rawInTransit: number | null;
  rawUnshippedPassed: number | null;
  inProduction: number | null;
  productionAwaiting: number | null;
  passedAwaiting: number | null;
  phase1Deducted: number;
  phase2Deducted: number;
  deductedFromInTransit: number;
  deductedFromPassed: number;
  priorInTransitAbsorbed: number;
  priorPassedAbsorbed: number;
  priorOrdersSummary: PurchasePoolPriorOrderRef[];
  fifoRank: number | null;
}

/**
 * 基于完整活跃采购流水与表 5A SKU 级占用库存，按 SKU 最旧优先 FIFO 顺延扣减并生成每行净值与全量溯源 trace。
 * 注意：绝不覆写原表字段 `preDeductedInTransit` / `preDeductedPassed`。
 */
export function allocateSkuPurchasePoolFifo<T extends PurchasePoolDetailInput>(
  details: readonly T[],
  summaryList?: readonly PurchasePoolSummaryInput[] | null,
): {
  items: Array<T & DeductedPurchaseMetrics>;
  tracesByIndex: PurchasePoolDeductionTrace[];
} {
  const summaryBySku = new Map<string, PurchasePoolSummaryInput>();
  for (const sum of summaryList ?? []) {
    const key = String(sum?.sku ?? '').trim().toUpperCase();
    if (!key) continue;
    const prev = summaryBySku.get(key);
    if (!prev) {
      summaryBySku.set(key, sum);
    } else {
      // 同 SKU 罕见重复汇总行时保留非空有效值，避免后行 null 覆盖前值
      summaryBySku.set(key, {
        sku: prev.sku || sum.sku,
        inProduction: prev.inProduction ?? sum.inProduction,
        passedAwaiting: prev.passedAwaiting ?? sum.passedAwaiting,
        productionAwaiting: prev.productionAwaiting ?? sum.productionAwaiting,
        factoryOccupied: prev.factoryOccupied ?? sum.factoryOccupied,
        factoryUsable: prev.factoryUsable ?? sum.factoryUsable,
        preDeductedPassed: prev.preDeductedPassed ?? sum.preDeductedPassed,
        preDeductedInTransit: prev.preDeductedInTransit ?? sum.preDeductedInTransit,
      });
    }
  }

  const prepared: InternalPreparedRow[] = details.map((item, inputIndex) => {
    const skuDisplay = String(item.sku ?? '').trim();
    const skuNormalized = skuDisplay.toUpperCase();
    const isCancelled = isPurchaseOrderCancelled(item.status);
    const rawPurchase = pickFirstFiniteNumber(item.purchaseQtyRaw, item.purchaseQty);
    const rawPassed = pickFirstFiniteNumber(
      item.passedQtyRaw,
      item.passedInspectionQtyRaw,
      item.preDeductedPassed,
      item.passedQty,
    );
    const rawReceived = pickFirstFiniteNumber(item.receivedQtyRaw, item.receivedQty);
    const hasInvalidReceived =
      Boolean(item.receivedInvalid) ||
      [item.receivedQtyRaw, item.receivedQty].some(
        (candidate) =>
          hasExplicitRawQty(candidate) && parseOptionalFiniteNumber(candidate) === null,
      );
    const rawInTransit = pickFirstFiniteNumber(
      item.inTransitQtyRaw,
      item.preDeductedInTransit,
      item.inTransitQty,
    );
    const eligibility = checkFifoEligibility({
      status: item.status,
      rawInTransit,
    });
    const fifoSortDate = resolvePurchaseOrderFifoDate(item);

    const inProduction =
      rawPurchase !== null &&
      rawPurchase >= 0 &&
      rawPassed !== null &&
      rawPassed >= 0
        ? Math.max(0, rawPurchase - rawPassed)
        : null;

    const hasNegativeInTransit = rawInTransit !== null && rawInTransit < 0;

    let rawUnshippedPassed: number | null = null;
    if (hasNegativeInTransit) {
      rawUnshippedPassed = null;
    } else if (isCancelled || rawInTransit === 0) {
      rawUnshippedPassed = 0;
    } else if (
      rawInTransit !== null &&
      rawPassed !== null &&
      rawPassed >= 0 &&
      !hasInvalidReceived &&
      (rawReceived === null || rawReceived >= 0)
    ) {
      rawUnshippedPassed = Math.min(
        rawInTransit,
        Math.max(0, rawPassed - (rawReceived ?? 0)),
      );
    }

    const defaultProductionAwaiting = hasNegativeInTransit
      ? null
      : isCancelled || rawInTransit === 0
        ? 0
        : rawInTransit;

    return {
      inputIndex,
      skuNormalized,
      skuDisplay,
      purchaseOrderNo: String(item.purchaseOrderNo ?? '').trim(),
      demandOrderNo: String(item.demandOrderNo ?? '').trim(),
      fifoSortDate,
      eligible: eligibility.eligible,
      ineligibleReason: eligibility.reason,
      rawPurchase,
      rawPassed,
      rawReceived,
      rawInTransit,
      rawUnshippedPassed,
      inProduction,
      productionAwaiting: defaultProductionAwaiting,
      passedAwaiting: rawUnshippedPassed,
      phase1Deducted: 0,
      phase2Deducted: 0,
      deductedFromInTransit: 0,
      deductedFromPassed: 0,
      priorInTransitAbsorbed: 0,
      priorPassedAbsorbed: 0,
      priorOrdersSummary: [],
      fifoRank: null,
    };
  });

  const rowsBySku = new Map<string, InternalPreparedRow[]>();
  for (const row of prepared) {
    const bucketKey = row.skuNormalized || `__EMPTY_SKU_${row.inputIndex}`;
    const list = rowsBySku.get(bucketKey);
    if (list) {
      list.push(row);
    } else {
      rowsBySku.set(bucketKey, [row]);
    }
  }

  const tracesByIndex = new Array<PurchasePoolDeductionTrace>(details.length);

  for (const [skuKey, skuRows] of rowsBySku.entries()) {
    const summary = skuKey.startsWith('__EMPTY_SKU_')
      ? undefined
      : summaryBySku.get(skuKey);
    const skuOccupiedTotal = parseOptionalFiniteNumber(summary?.factoryOccupied);
    const effectiveOccupied =
      skuOccupiedTotal !== null ? Math.max(0, skuOccupiedTotal) : 0;
    const table5aPassedAwaiting = pickFirstFiniteNumber(
      summary?.passedAwaiting,
      summary?.factoryUsable,
    );
    const table5aProductionAwaiting = parseOptionalFiniteNumber(
      summary?.productionAwaiting,
    );
    const table5aInProduction = parseOptionalFiniteNumber(summary?.inProduction);

    const eligibleRows = skuRows
      .filter((r) => r.eligible)
      .sort(compareFifoOrderAsc);

    eligibleRows.forEach((row, idx) => {
      row.fifoRank = idx + 1;
    });

    // 阶段 1（合格待发优先扣减）：按最旧优先从各活跃单的未发合格池扣除占用
    let remainingOcc = effectiveOccupied;
    for (const row of eligibleRows) {
      if (row.rawUnshippedPassed !== null) {
        const d1 = Math.min(row.rawUnshippedPassed, remainingOcc);
        row.phase1Deducted = d1;
        row.deductedFromPassed = d1;
        row.passedAwaiting = row.rawUnshippedPassed - d1;
        remainingOcc -= d1;
      } else {
        row.phase1Deducted = 0;
        row.deductedFromPassed = 0;
        row.passedAwaiting = null;
      }
    }
    const remainingAfterPhase1 = remainingOcc;

    // 阶段 2（超额余量顺延扣减剩余在制）：仅当阶段 1 未消化完占用时，按最旧优先顺延扣减在制
    for (const row of eligibleRows) {
      const rowRawInTransit = Math.max(0, row.rawInTransit ?? 0);
      const remainingRowTransit = Math.max(0, rowRawInTransit - row.phase1Deducted);
      const d2 = remainingOcc > 0 ? Math.min(remainingRowTransit, remainingOcc) : 0;
      row.phase2Deducted = d2;
      row.deductedFromInTransit = row.phase1Deducted + d2;
      row.productionAwaiting = rowRawInTransit - row.deductedFromInTransit;
      remainingOcc -= d2;
    }
    const remainingAfterPhase2 = remainingOcc;

    // 前置吸收溯源（严格守恒、无双算）
    for (let i = 0; i < eligibleRows.length; i += 1) {
      const row = eligibleRows[i];
      const priorRefs: PurchasePoolPriorOrderRef[] = [];
      const rowRawInTransit = Math.max(0, row.rawInTransit ?? 0);
      const remainingRowTransit = Math.max(0, rowRawInTransit - row.phase1Deducted);
      // 仅当本行在阶段 1 已吸光自身全部在途（未进入阶段 2 排队）时，仅受阶段 1 更旧订单影响
      if (remainingRowTransit === 0 && row.phase1Deducted > 0) {
        for (let j = 0; j < i; j += 1) {
          const rj = eligibleRows[j];
          if (rj.phase1Deducted > 0) {
            priorRefs.push({
              purchaseOrderNo: rj.purchaseOrderNo,
              demandOrderNo: rj.demandOrderNo,
              orderDate: rj.fifoSortDate,
              deductedInTransit: rj.phase1Deducted,
              deductedPassed: rj.phase1Deducted,
              fifoRank: rj.fifoRank,
            });
          }
        }
      } else {
        for (let j = 0; j < eligibleRows.length; j += 1) {
          if (j === i) continue;
          const rj = eligibleRows[j];
          if (j < i && rj.deductedFromInTransit > 0) {
            priorRefs.push({
              purchaseOrderNo: rj.purchaseOrderNo,
              demandOrderNo: rj.demandOrderNo,
              orderDate: rj.fifoSortDate,
              deductedInTransit: rj.deductedFromInTransit,
              deductedPassed: rj.phase1Deducted,
              fifoRank: rj.fifoRank,
            });
          } else if (j > i && rj.phase1Deducted > 0) {
            priorRefs.push({
              purchaseOrderNo: rj.purchaseOrderNo,
              demandOrderNo: rj.demandOrderNo,
              orderDate: rj.fifoSortDate,
              deductedInTransit: rj.phase1Deducted,
              deductedPassed: rj.phase1Deducted,
              fifoRank: rj.fifoRank,
            });
          }
        }
      }
      row.priorOrdersSummary = priorRefs;
      row.priorInTransitAbsorbed = priorRefs.reduce(
        (acc, p) => acc + p.deductedInTransit,
        0,
      );
      row.priorPassedAbsorbed = priorRefs.reduce(
        (acc, p) => acc + p.deductedPassed,
        0,
      );
    }

    const unabsorbedOccupiedOverflow =
      skuOccupiedTotal !== null ? Math.max(0, remainingAfterPhase2) : 0;

    // 仅当存在至少一条有效 rawUnshippedPassed 且无缺失/负数异常时，才能精确衡量未消化合格占用余量
    const hasActiveUnknownPassed = eligibleRows.some(
      (r) => r.rawUnshippedPassed === null,
    );
    const hasNegativeInTransitInSku = skuRows.some(
      (r) => r.rawInTransit !== null && r.rawInTransit < 0,
    );
    const unabsorbedPassedOverflow =
      skuOccupiedTotal !== null && !hasActiveUnknownPassed && !hasNegativeInTransitInSku
        ? Math.max(0, remainingAfterPhase1)
        : 0;

    let tmsCrossSystemDiff: number | null = null;
    if (table5aPassedAwaiting !== null) {
      // 缺少任一采购单的 PMC 净值时，该 SKU 的全量差额不可比较。
      const { sum, missingCount } = sumNullable(skuRows.map((r) => r.passedAwaiting));
      if (sum !== null && missingCount === 0) {
        tmsCrossSystemDiff = table5aPassedAwaiting - sum;
      }
    }

    for (const row of skuRows) {
      tracesByIndex[row.inputIndex] = {
        sku: row.skuDisplay,
        skuOccupiedTotal,
        rawPurchase: row.rawPurchase,
        rawPassed: row.rawPassed,
        rawReceived: row.rawReceived,
        rawInTransit: row.rawInTransit,
        rawUnshippedPassed: row.rawUnshippedPassed,
        deductedFromInTransit: row.deductedFromInTransit,
        deductedFromPassed: row.deductedFromPassed,
        priorInTransitAbsorbed: row.priorInTransitAbsorbed,
        priorPassedAbsorbed: row.priorPassedAbsorbed,
        priorOrdersSummary: row.priorOrdersSummary,
        unabsorbedOccupiedOverflow,
        unabsorbedPassedOverflow,
        table5aPassedAwaiting,
        table5aProductionAwaiting,
        table5aInProduction,
        tmsCrossSystemDiff,
        fifoRank: row.fifoRank,
        isEligible: row.eligible,
        ineligibleReason: row.ineligibleReason,
        fifoSortDate: row.fifoSortDate,
        ruleVersion: PURCHASE_POOL_DEDUCTION_RULE_VERSION,
      };
    }
  }

  const items = details.map((detail, idx) => {
    const prep = prepared[idx];
    const trace = tracesByIndex[idx];
    return {
      ...detail,
      postDeductedProductionAwaiting: prep.productionAwaiting,
      postDeductedInProduction: prep.inProduction,
      postDeductedPassedAwaiting: prep.passedAwaiting,
      deductedOccupiedQty: prep.deductedFromInTransit,
      deductionTrace: trace,
    };
  });

  return { items, tracesByIndex };
}

export interface AggregatedDeductionTraceSummary {
  rowCount: number;
  skuCount: number;
  /** SKU 去重后的表 5A 占用库存合计（若全部缺失则为 null） */
  skuOccupiedTotal: number | null;
  /** 本组所有行扣除的在途占用库存累计 */
  deductedFromInTransit: number;
  /** 本组所有行扣除的未发合格占用累计 */
  deductedFromPassed: number;
  /** SKU 去重后的未消化占用余量累计（因占用超出活跃在途总和而截断） */
  unabsorbedOccupiedOverflow: number;
  /** 单行或当前聚合范围外，同 SKU 其他订单优先吸收的在途占用 */
  priorInTransitAbsorbed: number;
  rawPurchase: number | null;
  rawPassed: number | null;
  rawReceived: number | null;
  rawInTransit: number | null;
  rawUnshippedPassed: number | null;
  postDeductedInProduction: number | null;
  postDeductedPassedAwaiting: number | null;
  postDeductedProductionAwaiting: number | null;
  inProductionMissingCount: number;
  passedAwaitingMissingCount: number;
  productionAwaitingMissingCount: number;
  /** SKU 去重后的表 5A 合格待分配参考合计 */
  table5aPassedAwaiting: number | null;
  /** SKU 去重后的跨系统差额（仅当全部命中表 5A 且可比时提供，否则汇总已知 SKU 差额） */
  tmsCrossSystemDiff: number | null;
  /** 单行或同 SKU 聚合时，其他订单的优先扣减明细 */
  priorOrdersSummary: PurchasePoolPriorOrderRef[];
  hasOverflow: boolean;
  hasTmsDiff: boolean;
}

function sumNullable(values: Array<number | null | undefined>): {
  sum: number | null;
  missingCount: number;
} {
  let total = 0;
  let known = 0;
  let missingCount = 0;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) {
      missingCount += 1;
    } else {
      total += v;
      known += 1;
    }
  }
  return { sum: known > 0 ? total : null, missingCount };
}

/**
 * 聚合多条采购订单的扣减净值与溯源信息。
 * 严格按 SKU 去重累加 `skuOccupiedTotal`、`unabsorbedOccupiedOverflow`、`table5aPassedAwaiting` 与 `tmsCrossSystemDiff`，避免同 SKU 多 PO 重复放大。
 */
export function aggregateDeductionTraces(
  rows: ReadonlyArray<{
    postDeductedInProduction?: number | null;
    postDeductedPassedAwaiting?: number | null;
    postDeductedProductionAwaiting?: number | null;
    deductionTrace?: PurchasePoolDeductionTrace | null;
  }>,
): AggregatedDeductionTraceSummary {
  const traces = rows
    .map((r) => r.deductionTrace)
    .filter((t): t is PurchasePoolDeductionTrace => Boolean(t));

  const skuSeen = new Map<string, PurchasePoolDeductionTrace>();
  for (const t of traces) {
    const key = t.sku.trim().toUpperCase();
    if (!key || skuSeen.has(key)) continue;
    skuSeen.set(key, t);
  }

  const skuUniqueTraces = Array.from(skuSeen.values());
  const occSum = sumNullable(skuUniqueTraces.map((t) => t.skuOccupiedTotal));
  const t5aPassedSum = sumNullable(
    skuUniqueTraces.map((t) => t.table5aPassedAwaiting),
  );
  const tmsDiffSum = sumNullable(
    skuUniqueTraces.map((t) => t.tmsCrossSystemDiff),
  );

  const unabsorbedOccupiedOverflow = skuUniqueTraces.reduce(
    (acc, t) => acc + t.unabsorbedOccupiedOverflow,
    0,
  );

  const includedRankKeys = new Set<string>();
  for (const t of traces) {
    if (t.fifoRank !== null && t.fifoRank !== undefined) {
      includedRankKeys.add(`${t.sku.trim().toUpperCase()}::RANK::${t.fifoRank}`);
    }
  }

  const priorOrderMap = new Map<string, PurchasePoolPriorOrderRef>();
  for (const t of traces) {
    const skuUpper = t.sku.trim().toUpperCase();
    for (const p of t.priorOrdersSummary) {
      const hasRank = p.fifoRank !== null && p.fifoRank !== undefined;
      const rankKey = hasRank ? `${skuUpper}::RANK::${p.fifoRank}` : null;
      if (rankKey && includedRankKeys.has(rankKey)) {
        // 已在本组 traces 内的前置订单直接计入 deductedFromInTransit，避免组内重复计为“前置外部吸收”
        continue;
      }
      const refKey =
        rankKey ??
        `${skuUpper}::${p.purchaseOrderNo}::${p.demandOrderNo}::${p.orderDate ?? ''}`;
      const prevPrior = priorOrderMap.get(refKey);
      if (!prevPrior || p.deductedInTransit > prevPrior.deductedInTransit) {
        priorOrderMap.set(refKey, p);
      }
    }
  }

  const filteredPriorOrders = Array.from(priorOrderMap.values());
  // 多行聚合只累计组外订单的优先吸收，避免与组内扣减量重复计算
  const priorInTransitAbsorbed =
    traces.length === 1
      ? traces[0].priorInTransitAbsorbed
      : filteredPriorOrders.reduce((acc, p) => acc + p.deductedInTransit, 0);

  const inProdStat = sumNullable(rows.map((r) => r.postDeductedInProduction));
  const passedAwaitStat = sumNullable(
    rows.map((r) => r.postDeductedPassedAwaiting),
  );
  const prodAwaitStat = sumNullable(
    rows.map((r) => r.postDeductedProductionAwaiting),
  );

  return {
    rowCount: rows.length,
    skuCount: skuUniqueTraces.length,
    skuOccupiedTotal: occSum.sum,
    deductedFromInTransit: traces.reduce(
      (acc, t) => acc + t.deductedFromInTransit,
      0,
    ),
    deductedFromPassed: traces.reduce(
      (acc, t) => acc + t.deductedFromPassed,
      0,
    ),
    unabsorbedOccupiedOverflow,
    priorInTransitAbsorbed,
    rawPurchase: sumNullable(traces.map((t) => t.rawPurchase)).sum,
    rawPassed: sumNullable(traces.map((t) => t.rawPassed)).sum,
    rawReceived: sumNullable(traces.map((t) => t.rawReceived)).sum,
    rawInTransit: sumNullable(traces.map((t) => t.rawInTransit)).sum,
    rawUnshippedPassed: sumNullable(traces.map((t) => t.rawUnshippedPassed)).sum,
    postDeductedInProduction: inProdStat.sum,
    postDeductedPassedAwaiting: passedAwaitStat.sum,
    postDeductedProductionAwaiting: prodAwaitStat.sum,
    inProductionMissingCount: inProdStat.missingCount,
    passedAwaitingMissingCount: passedAwaitStat.missingCount,
    productionAwaitingMissingCount: prodAwaitStat.missingCount,
    table5aPassedAwaiting: t5aPassedSum.sum,
    tmsCrossSystemDiff: tmsDiffSum.sum,
    priorOrdersSummary: Array.from(priorOrderMap.values()),
    hasOverflow: unabsorbedOccupiedOverflow > 0,
    hasTmsDiff:
      tmsDiffSum.sum !== null && Math.abs(tmsDiffSum.sum) > 0,
  };
}

export function formatPurchasePoolPriorOrderPhases(
  prior: PurchasePoolPriorOrderRef,
  formatQty: (quantity: number) => string = String,
): string {
  const productionDeduction = prior.deductedInTransit - prior.deductedPassed;
  const phases: string[] = [];
  if (prior.deductedPassed > 0) phases.push(`合格阶段 ${formatQty(prior.deductedPassed)}`);
  if (productionDeduction > 0) phases.push(`在制阶段 ${formatQty(productionDeduction)}`);
  return phases.join(' / ');
}

/** 单行 FIFO 占用扣减说明，供 CSV 与 Excel 共用。 */
export function formatPurchasePoolDeductionNote(
  trace?: PurchasePoolDeductionTrace | null,
  options?: {
    occupiedLabel?: string;
    emptyFallback?: string;
  },
): string {
  const emptyFallback = options?.emptyFallback ?? '—';
  const occupiedLabel = options?.occupiedLabel ?? 'SKU占用';
  if (!trace) return emptyFallback;
  if (!trace.isEligible && trace.ineligibleReason) {
    const isZeroNet =
      trace.ineligibleReason === cancelled ||
      trace.ineligibleReason === '已完结' ||
      trace.ineligibleReason === '在途为0或无待发';
    return `${trace.ineligibleReason}${isZeroNet ? '（净待分配=0）' : '（保留待核，不默计为0）'}`;
  }
  const parts: string[] = [];
  if (trace.skuOccupiedTotal !== null && trace.skuOccupiedTotal > 0) {
    parts.push(`${occupiedLabel} ${trace.skuOccupiedTotal}`);
  }
  if (trace.priorOrdersSummary.length > 0) {
    const priorText = trace.priorOrdersSummary
      .map((prior) => `${prior.purchaseOrderNo || prior.demandOrderNo || '无单号'} ${formatPurchasePoolPriorOrderPhases(prior)}`)
      .join('、');
    parts.push(`其他订单先扣 [${priorText}]`);
  }
  if (trace.deductedFromInTransit > 0) {
    parts.push(`本单扣占用 ${trace.deductedFromInTransit}`);
  }
  if (trace.unabsorbedOccupiedOverflow > 0) {
    parts.push(`溢出余量 ${trace.unabsorbedOccupiedOverflow}`);
  }
  if (trace.tmsCrossSystemDiff !== null && trace.tmsCrossSystemDiff !== 0) {
    parts.push(
      `TMS差额 ${trace.tmsCrossSystemDiff > 0 ? '+' : ''}${trace.tmsCrossSystemDiff}`,
    );
  }
  return parts.length > 0 ? parts.join('；') : emptyFallback;
}
