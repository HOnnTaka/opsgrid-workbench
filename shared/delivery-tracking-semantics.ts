import type { Table1SkuDetailItem, Table5BPurchaseDetailItem } from './daily-inventory-v3-assembler';
import {
  allocateSkuPurchasePoolFifo,
  aggregateDeductionTraces,
  isDeductionTraceCurrent,
  isPurchaseOrderCancelled,
  type AggregatedDeductionTraceSummary,
  type PurchasePoolDeductionTrace,
  type PurchasePoolSummaryInput,
} from './purchase-pool-deduction';

export const DEFAULT_DELIVERY_TRACKING_BUSINESS_DATE = '2026-11-03';
export const RECENT_ORDER_WINDOW_DAYS = 120;
const DAY_MS = 86_400_000;

export type DeliveryTrackingGroupCategory =
  | '新品采购'
  | '老品采购'
  | '直采'
  | '其他'
  | '待分类';

export type DeliveryTrackingPeriod = 'recent' | 'past' | 'anomaly';

export type DeliveryTrackingReceiveStatus =
  | '未收'
  | '部分收货'
  | '全部收货'
  | '超收待核'
  | '无法判断';

export type DeliveryTrackingMaterialStatus =
  | '齐料'
  | '缺料'
  | '未判断'
  | '未同步';

export type DeliveryTrackingThresholdHit = '承诺超' | '实际超' | '双超' | null;

export type DeliveryTrackingQtyField =
  | 'purchase'
  | 'passed'
  | 'received'
  | 'inTransit';

export type DeliveryTrackingQtyState = 'ok' | 'missing' | 'invalid' | 'negative';

export interface DeliveryTrackingParsedQty {
  value: number | null;
  state: DeliveryTrackingQtyState;
}

export type DeliveryTrackingDateField =
  | 'orderDate'
  | 'demandDate'
  | 'promiseStart'
  | 'promiseEnd'
  | 'actualStart'
  | 'actualEnd';

export type DeliveryTrackingDateKey =
  | 'order'
  | 'demand'
  | 'promiseStart'
  | 'promiseEnd'
  | 'actualStart'
  | 'actualEnd';

export interface DeliveryTrackingParsedDate {
  raw: unknown;
  valid: boolean;
  value: string | null;
  issue: string | null;
}

export interface DeliveryTrackingRawRow {
  id?: string | null;
  pr?: string | null;
  po?: string | null;
  sourceFactory?: string | null;
  style?: string | null;
  color?: string | null;
  size?: string | null;
  sku?: string | null;
  spuImageUrl?: string | null;
  colorImageUrl?: string | null;
  purchaseTypeRaw?: string | null;
  unit?: string | null;
  orderDate?: string | null;
  demandDate?: string | null;
  promiseStart?: string | null;
  promiseEnd?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  purchaseQty?: number | string | null;
  passedQty?: number | string | null;
  receivedQty?: number | string | null;
  inTransitQty?: number | string | null;
  prodStatusRaw?: string | null;
  pmcOverdueRaw?: string | null;
  materialRaw?: string | null;
  eventText?: string | null;
  pmcFeedback?: string | null;
  scenario?: string | null;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  baseRecordId?: string | null;
  postDeductedInProduction?: number | null;
  postDeductedPassedAwaiting?: number | null;
  postDeductedProductionAwaiting?: number | null;
  deductedOccupiedQty?: number | null;
  deductionTrace?: PurchasePoolDeductionTrace | null;
}

export interface DeliveryTrackingThresholdResult {
  promiseDays: number | null;
  actualDays: number | null;
  limit: number | null;
  hit: DeliveryTrackingThresholdHit;
  incomplete: boolean;
}

export interface DeliveryTrackingRowFlags {
  lateActual: boolean;
  overdueNoActual: boolean;
  promiseAfterDemand: boolean;
  threshold: boolean;
  dateIssue: boolean;
  quality: boolean;
}

export interface DeliveryTrackingNormalizedRow extends DeliveryTrackingRawRow {
  factory: string;
  group: DeliveryTrackingGroupCategory;
  period: DeliveryTrackingPeriod;
  unitOk: boolean;
  qty: Record<DeliveryTrackingQtyField, DeliveryTrackingParsedQty>;
  dates: Record<DeliveryTrackingDateKey, DeliveryTrackingParsedDate>;
  receiveStatus: DeliveryTrackingReceiveStatus;
  conflicts: string[];
  threshold: DeliveryTrackingThresholdResult;
  material: DeliveryTrackingMaterialStatus;
  flags: DeliveryTrackingRowFlags;
  /** 业务净值：生产中 = max(0, 采购 - 合格)，缺字段时 null */
  inProductionQty: number | null;
  /** 业务净值：合格待分配（已扣 SKU 占用库存，已取消/在途<=0 为 0，缺合格时 null） */
  passedAwaitingQty: number | null;
  /** 业务净值：生产待分配（已扣 SKU 占用库存，已取消/在途<=0 为 0，缺在途时 null） */
  productionAwaitingQty: number | null;
  /** 本单从扣减前在途扣除的占用库存 */
  deductedOccupiedQty: number;
  /** FIFO 扣减全量溯源（含扣减前原值、顺延明细、溢出/跨系统提示） */
  deductionTrace: PurchasePoolDeductionTrace;
}

export interface DeliveryTrackingFilters {
  period?: 'all' | DeliveryTrackingPeriod;
  factory?: string;
  group?: 'all' | DeliveryTrackingGroupCategory;
  receipt?: 'all' | DeliveryTrackingReceiveStatus;
  topic?:
    | 'all'
    | 'dateRisk'
    | 'promise'
    | 'threshold'
    | 'compare'
    | 'material'
    | 'events'
    | 'categories'
    | 'quality';
  search?: string;
}

export interface DeliveryTrackingQuantitySummary {
  sum: number | null;
  knownSum: number;
  missing: number;
  invalid: number;
  negative: number;
}

export interface DeliveryTrackingProgressSummary {
  ratio: number | null;
  reason: string | null;
  problemIds: Array<string | null | undefined>;
  over100: boolean;
}

export interface DeliveryTrackingReceiveProgressNetSummary
  extends DeliveryTrackingProgressSummary {
  /** 本批按 FIFO 扣减逻辑分摊到的待发货数合计（无缺失/异常行时有效，否则 null） */
  allocatedToShipQty: number | null;
  /** 已知有效 PMC 收货数合计 */
  receivedKnownSum: number;
  /** 已知分摊待发货数合计 */
  allocatedToShipKnownSum: number;
}

export interface DeliveryTrackingNetQuantitiesSummary {
  inProduction: DeliveryTrackingQuantitySummary;
  passedAwaiting: DeliveryTrackingQuantitySummary;
  productionAwaiting: DeliveryTrackingQuantitySummary;
  /** 在产占比 = 生产中 / 采购下单；存在缺失/异常/负数或下单总量 <= 0 时为 null */
  inProductionRatio: number | null;
  /** 合格待分配占比 = 合格待分配 / 采购下单；存在缺失/异常/负数或下单总量 <= 0 时为 null */
  passedAwaitingRatio: number | null;
  /** 生产待分配占比 = 生产待分配 / 采购下单；存在缺失/异常/负数或下单总量 <= 0 时为 null */
  productionAwaitingRatio: number | null;
  deductedOccupiedKnownSum: number;
  trace: AggregatedDeductionTraceSummary;
}

export interface DeliveryTrackingSummary {
  rowCount: number;
  prCount: number;
  styleCount: number;
  skuCount: number;
  noPrRows: number;
  noPoRows: number;
  unitUnknownRows: number;
  quantities: Record<DeliveryTrackingQtyField, DeliveryTrackingQuantitySummary>;
  netQuantities: DeliveryTrackingNetQuantitiesSummary;
  passProgress: DeliveryTrackingProgressSummary;
  receiveProgress: DeliveryTrackingProgressSummary;
  /** 新业务口径收货进度 = (PMC收货数 + FIFO分摊待发货数) / 下单数 */
  receiveProgressNet: DeliveryTrackingReceiveProgressNetSummary;
  isSelfAggregated: boolean;
  aggregatedUnit: string;
}

export type DeliveryTrackingGroupDimension =
  | 'factory'
  | 'pr'
  | 'style'
  | 'color'
  | 'sku';

export interface DeliveryTrackingGroupItem {
  key: string;
  label: string;
  rows: DeliveryTrackingNormalizedRow[];
  summary: DeliveryTrackingSummary;
}

export type DeliveryTrackingRiskKind =
  | 'lateActual'
  | 'overdueNoActual'
  | 'promiseAfterDemand'
  | 'threshold';

export interface DeliveryTrackingRiskBucket {
  rows: DeliveryTrackingNormalizedRow[];
  rowCount: number;
  prCount: number;
  styleCount: number;
  skuCount: number;
  purchase: DeliveryTrackingQuantitySummary;
  inTransit: DeliveryTrackingQuantitySummary;
  earliest: string | null;
}

export type DeliveryTrackingRiskSummary = Record<
  DeliveryTrackingRiskKind,
  DeliveryTrackingRiskBucket
>;

export interface DeliveryTrackingCycleStats {
  median: number | null;
  n: number;
  missing: number;
}

export interface DeliveryTrackingOnTimeResult {
  num: number;
  den: number;
  ratio: number | null;
  excluded: number;
  excludedBreakdown: {
    unit: number;
    missingActual: number;
    missingPromise: number;
    invalidActual: number;
    invalidPromise: number;
  };
  unitExcluded: number;
  dateExcluded: number;
  overdueRows: number;
  promise: DeliveryTrackingCycleStats;
  actual: DeliveryTrackingCycleStats;
}

export interface DeliveryTrackingPromiseComparisonResult {
  num: number;
  den: number;
  incomparable: number;
  ratio: number | null;
}

export interface DeliveryTrackingMaterialSummary {
  ready: number;
  short: number;
  undetermined: number;
  unsynced: number;
  rate: number | null;
  coverage: number | null;
  total: number;
}

export interface DeliveryTrackingEventSummary {
  withEvent: number;
  total: number;
  coverage: number | null;
}

export interface DeliveryTrackingQualityBucket {
  key: string;
  label: string;
  rows: DeliveryTrackingNormalizedRow[];
}

export interface DeliveryTrackingSnapshotCandidate {
  manifest?: {
    ready?: boolean | null;
  } | null;
  rows?: unknown[] | null;
  sources?: {
    production?: string | null;
    tms?: string | null;
  } | null;
}

export interface DeliveryTrackingSnapshotResolution<
  T extends DeliveryTrackingSnapshotCandidate = DeliveryTrackingSnapshotCandidate,
> {
  status: 'ready' | 'fallback' | 'unavailable';
  snapshot: T | null;
  reason: string | null;
}

const GROUPS: Record<string, DeliveryTrackingGroupCategory> = {
  '成品-新款加工单': '新品采购',
  '成品-常规加工单': '老品采购',
  '成品-旧款加色加工单': '老品采购',
  '直采-成品采购单': '直采',
  '部件-赠品采购单': '其他',
  '部件-配件采购单': '其他',
};

const LIMITS: Partial<Record<DeliveryTrackingGroupCategory, number>> = {
  新品采购: 45,
  老品采购: 40,
  直采: 40,
};

const DATE_FIELDS: Record<DeliveryTrackingDateField, DeliveryTrackingDateKey> = {
  orderDate: 'order',
  demandDate: 'demand',
  promiseStart: 'promiseStart',
  promiseEnd: 'promiseEnd',
  actualStart: 'actualStart',
  actualEnd: 'actualEnd',
};

const QTY_FIELDS: Record<DeliveryTrackingQtyField, keyof DeliveryTrackingRawRow> = {
  purchase: 'purchaseQty',
  passed: 'passedQty',
  received: 'receivedQty',
  inTransit: 'inTransitQty',
};

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function empty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '')
  );
}

function unknownDimension(value: unknown): boolean {
  return (
    empty(value) ||
    ['未知', '未知颜色', '未知尺码', '待核', '未识别', '-', '--'].includes(
      text(value),
    )
  );
}

/**
 * 计算业务日 D 往前推 days 天的自然日（YYYY-MM-DD）。
 * 例如 D = 2026-11-03, days = 120 -> 2026-07-06（含首尾共 121 个自然日）。
 */
export function subtractShanghaiNaturalDays(
  businessDate: string,
  days: number = RECENT_ORDER_WINDOW_DAYS,
): string {
  const trimmed = text(businessDate).slice(0, 10);
  const ts = Date.parse(`${trimmed}T00:00:00Z`);
  if (!Number.isFinite(ts) || !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error(`无效业务日: ${businessDate}`);
  }
  return new Date(ts - days * DAY_MS).toISOString().slice(0, 10);
}

export function parseDeliveryTrackingQty(raw: unknown): DeliveryTrackingParsedQty {
  if (empty(raw)) return { value: null, state: 'missing' };
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { value: null, state: 'invalid' };
    return { value: raw, state: raw < 0 ? 'negative' : 'ok' };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(/,/g, '');
    if (!trimmed || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) {
      return { value: null, state: 'invalid' };
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value)) return { value: null, state: 'invalid' };
    return { value, state: value < 0 ? 'negative' : 'ok' };
  }
  return { value: null, state: 'invalid' };
}

export function parseDeliveryTrackingDate(
  raw: unknown,
  kind: DeliveryTrackingDateKey,
  businessDate: string = DEFAULT_DELIVERY_TRACKING_BUSINESS_DATE,
): DeliveryTrackingParsedDate {
  if (empty(raw)) return { raw, valid: false, value: null, issue: '缺失' };
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { raw, valid: false, value: null, issue: '日期格式无效' };
  }
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== value
  ) {
    return { raw, valid: false, value: null, issue: '日期不存在' };
  }
  if ((kind === 'actualStart' || kind === 'actualEnd') && value > businessDate) {
    return { raw, valid: false, value: null, issue: '实际日期晚于业务日' };
  }
  if (kind === 'order' && value > businessDate) {
    return { raw, valid: false, value: null, issue: '下单日期晚于业务日' };
  }
  return { raw, valid: true, value, issue: null };
}

function dayDiff(
  start: DeliveryTrackingParsedDate,
  end: DeliveryTrackingParsedDate,
): number | null {
  if (!start.valid || !end.valid || !start.value || !end.value) return null;
  const diff =
    (Date.parse(`${end.value}T00:00:00Z`) -
      Date.parse(`${start.value}T00:00:00Z`)) /
    DAY_MS;
  return diff >= 0 ? diff : null;
}

function invalidate(
  date: DeliveryTrackingParsedDate,
  issue: string,
): DeliveryTrackingParsedDate {
  return { raw: date.raw, valid: false, value: null, issue };
}

function receiveStatus(
  qty: Record<DeliveryTrackingQtyField, DeliveryTrackingParsedQty>,
): DeliveryTrackingReceiveStatus {
  const purchase = qty.purchase;
  const received = qty.received;
  if (
    purchase.state !== 'ok' ||
    purchase.value === null ||
    purchase.value <= 0 ||
    received.state !== 'ok' ||
    received.value === null
  ) {
    return '无法判断';
  }
  if (received.value === 0) return '未收';
  if (received.value < purchase.value) return '部分收货';
  if (received.value === purchase.value) return '全部收货';
  return '超收待核';
}

function conflictsFor(row: DeliveryTrackingNormalizedRow): string[] {
  const result: string[] = [];
  const status = text(row.prodStatusRaw);
  const ended = [
    '已完结',
    '已完成',
    '完成',
    '生产完成',
    '完工',
    '已入库',
    '已交付',
  ].includes(status);
  const unfinished = [
    '生产中',
    '进行中',
    '未开始',
    '未开工',
    '待生产',
    '未完结',
  ].includes(status);
  const purchase = row.qty.purchase;
  const passed = row.qty.passed;
  const received = row.qty.received;
  if (ended && !row.dates.actualEnd.valid) {
    result.push(
      empty(row.actualEnd)
        ? '生产状态已完结，但未填实际结束'
        : '生产状态已完结，但实际结束待核',
    );
  }
  if (unfinished && row.dates.actualEnd.valid) {
    result.push('已填有效实际结束，但生产状态未完结');
  }
  if (
    purchase.state === 'ok' &&
    purchase.value !== null &&
    purchase.value > 0 &&
    passed.state === 'ok' &&
    passed.value !== null
  ) {
    if ((ended || row.dates.actualEnd.valid) && passed.value < purchase.value) {
      result.push('已标生产结束，但合格数少于采购数');
    }
    if (unfinished && passed.value >= purchase.value) {
      result.push('合格数已达采购数，但生产状态未完结');
    }
  }
  if (
    passed.state === 'ok' &&
    passed.value !== null &&
    received.state === 'ok' &&
    received.value !== null &&
    received.value > passed.value
  ) {
    result.push('采购收货数大于累计合格数');
  }
  return result;
}

function overProgress(row: DeliveryTrackingNormalizedRow): boolean {
  if (!row.unitOk || row.qty.purchase.state !== 'ok' || row.qty.purchase.value === null) {
    return false;
  }
  const purchase = row.qty.purchase.value;
  return (['passed', 'received'] as const).some((field) => {
    const q = row.qty[field];
    return q.state === 'ok' && q.value !== null && q.value > purchase;
  });
}

const QUALITY_RULES: ReadonlyArray<
  readonly [string, string, (row: DeliveryTrackingNormalizedRow) => boolean]
> = [
  [
    'unknownColorSize',
    '颜色或尺码未知',
    (row) => unknownDimension(row.color) || unknownDimension(row.size),
  ],
  ['unknownProduct', '款号或SKU缺失', (row) => empty(row.style) || empty(row.sku)],
  ['missingPrPo', '需求单号或采购单号缺失', (row) => empty(row.pr) || empty(row.po)],
  ['unclassified', '采购类型待分类', (row) => row.group === '待分类'],
  ['unit', '单位待核', (row) => !row.unitOk],
  [
    'quantityMissing',
    '数量缺失',
    (row) => Object.values(row.qty).some((q) => q.state === 'missing'),
  ],
  [
    'quantityInvalid',
    '数量无效',
    (row) => Object.values(row.qty).some((q) => q.state === 'invalid'),
  ],
  [
    'quantityNegative',
    '数量为负数',
    (row) => Object.values(row.qty).some((q) => q.state === 'negative'),
  ],
  [
    'zeroDenominator',
    '采购数量为零',
    (row) =>
      row.unitOk &&
      row.qty.purchase.state === 'ok' &&
      row.qty.purchase.value === 0,
  ],
  ['overProgress', '进度超量', overProgress],
  ['statusConflict', '状态冲突待核', (row) => row.conflicts.length > 0],
  ['dateIssue', '日期缺失或异常', (row) => row.flags.dateIssue],
];

export type Table5BPurchaseDetailCompatItem = Table5BPurchaseDetailItem & {
  passedInspectionQtyRaw?: number | string | null;
  inTransitQty?: number | string | null;
  styleCode?: string | null;
  color?: string | null;
  size?: string | null;
};

/**
 * 将表 5B（Table5BPurchaseDetailItem）单行转换为货期跟踪原始输入行，
 * 保留全部缺失/无效/负数原始值，不在转换层将 null/undefined 静默转 0。
 */
export function fromTable5BPurchaseDetailItem(
  item: Table5BPurchaseDetailCompatItem,
  index = 0,
  skuLookup?: ReadonlyMap<
    string,
    Pick<Table1SkuDetailItem, 'spu' | 'color' | 'size' | 'image' | 'category'>
  >,
): DeliveryTrackingRawRow {
  const rawSku = text(item.sku);
  const lookup = rawSku ? skuLookup?.get(rawSku.toUpperCase()) : undefined;
  const derivedStyle =
    item.styleNo ??
    item.styleCode ??
    lookup?.spu ??
    (rawSku.includes('-') ? rawSku.slice(0, rawSku.indexOf('-')) : rawSku || null);
  const inTransitRaw =
    item.inTransitQtyRaw !== undefined && item.inTransitQtyRaw !== null
      ? item.inTransitQtyRaw
      : item.preDeductedInTransit !== undefined && item.preDeductedInTransit !== null
        ? item.preDeductedInTransit
        : item.inTransitQty !== undefined && item.inTransitQty !== null
          ? item.inTransitQty
          : null;
  const passedRaw =
    item.passedQtyRaw !== undefined && item.passedQtyRaw !== null
      ? item.passedQtyRaw
      : item.passedInspectionQtyRaw !== undefined && item.passedInspectionQtyRaw !== null
        ? item.passedInspectionQtyRaw
        : item.preDeductedPassed !== undefined && item.preDeductedPassed !== null
          ? item.preDeductedPassed
          : null;
  const promiseEnd =
    item.promisedEndDateRaw ?? item.promisedDate ?? item.estimatedShipmentDate ?? null;
  const actualEnd =
    item.actualEndDateRaw ??
    item.actualShipmentDate ??
    item.actualShipmentTime ??
    item.actualArrivalDate ??
    null;
  const rowId =
    text(item.baseRecordId) ||
    [
      text(item.demandOrderNo) || 'NO_PR',
      text(item.purchaseOrderNo) || 'NO_PO',
      rawSku || 'NO_SKU',
      String(index + 1),
    ].join('::');

  return {
    id: rowId,
    pr: item.demandOrderNo ?? null,
    po: item.purchaseOrderNo ?? null,
    sourceFactory: item.supplier ?? null,
    style: derivedStyle || null,
    color: item.colorName ?? item.color ?? lookup?.color ?? null,
    size: item.sizeName ?? item.size ?? lookup?.size ?? null,
    sku: item.sku === null || item.sku === undefined || text(item.sku) === '' ? null : item.sku,
    spuImageUrl: item.spuImageUrl ?? lookup?.image ?? null,
    colorImageUrl: item.colorImageUrl ?? item.spuImageUrl ?? lookup?.image ?? null,
    purchaseTypeRaw: item.purchaseTypeRaw ?? null,
    unit: item.unitRaw !== undefined ? item.unitRaw : '双',
    orderDate: item.orderDate ?? null,
    demandDate: item.demandDate ?? null,
    promiseStart: item.promisedStartDateRaw ?? null,
    promiseEnd,
    actualStart: item.actualStartDateRaw ?? null,
    actualEnd,
    purchaseQty: item.purchaseQtyRaw !== undefined ? item.purchaseQtyRaw : null,
    passedQty: passedRaw,
    receivedQty: item.receivedQtyRaw !== undefined ? item.receivedQtyRaw : null,
    inTransitQty: inTransitRaw,
    prodStatusRaw: item.status ?? null,
    pmcOverdueRaw: item.overdueJudgment ?? null,
    materialRaw: item.materialStatusRaw !== undefined ? item.materialStatusRaw : null,
    eventText: item.eventRecord ?? '',
    pmcFeedback: item.weeklyFeedback ?? '',
    snapshotDate: item.snapshotDate ?? null,
    sourceSnapshotAt: item.sourceSnapshotAt ?? null,
    baseRecordId: item.baseRecordId ?? null,
    postDeductedInProduction: item.postDeductedInProduction ?? null,
    postDeductedPassedAwaiting: item.postDeductedPassedAwaiting ?? null,
    postDeductedProductionAwaiting: item.postDeductedProductionAwaiting ?? null,
    deductedOccupiedQty: item.deductedOccupiedQty ?? null,
    deductionTrace: item.deductionTrace ?? null,
  };
}

export interface NormalizeDeliveryTrackingOptions {
  /** 批量调用场景下后续紧跟 applyDeliveryTrackingFifoDeduction 时传 true，跳过逐行单条 FIFO 预计算 */
  skipFifo?: boolean;
}

function createDeferredDeductionTrace(
  raw: DeliveryTrackingRawRow,
  qty: Record<DeliveryTrackingQtyField, DeliveryTrackingParsedQty>,
): PurchasePoolDeductionTrace {
  const numOrNull = (q: DeliveryTrackingParsedQty): number | null =>
    q.state === 'ok' || q.state === 'negative' ? q.value : null;
  return {
    sku: text(raw.sku),
    skuOccupiedTotal: null,
    rawPurchase: numOrNull(qty.purchase),
    rawPassed: numOrNull(qty.passed),
    rawReceived: numOrNull(qty.received),
    rawInTransit: numOrNull(qty.inTransit),
    rawUnshippedPassed: null,
    deductedFromInTransit: 0,
    deductedFromPassed: 0,
    priorInTransitAbsorbed: 0,
    priorPassedAbsorbed: 0,
    priorOrdersSummary: [],
    unabsorbedOccupiedOverflow: 0,
    unabsorbedPassedOverflow: 0,
    table5aPassedAwaiting: null,
    table5aProductionAwaiting: null,
    table5aInProduction: null,
    tmsCrossSystemDiff: null,
    fifoRank: null,
    isEligible: false,
    ineligibleReason: '待批量FIFO重算',
    fifoSortDate: null,
  };
}

export function normalizeDeliveryTrackingRow(
  raw: DeliveryTrackingRawRow,
  businessDate: string = DEFAULT_DELIVERY_TRACKING_BUSINESS_DATE,
  options?: NormalizeDeliveryTrackingOptions,
): DeliveryTrackingNormalizedRow {
  const recentStart = subtractShanghaiNaturalDays(
    businessDate,
    RECENT_ORDER_WINDOW_DAYS,
  );
  const source = text(raw.sourceFactory);
  const type = text(raw.purchaseTypeRaw);
  const qty = {} as Record<DeliveryTrackingQtyField, DeliveryTrackingParsedQty>;
  (Object.keys(QTY_FIELDS) as DeliveryTrackingQtyField[]).forEach((key) => {
    qty[key] = parseDeliveryTrackingQty(raw[QTY_FIELDS[key]]);
  });

  const dates = {} as Record<DeliveryTrackingDateKey, DeliveryTrackingParsedDate>;
  (Object.keys(DATE_FIELDS) as DeliveryTrackingDateField[]).forEach((field) => {
    const key = DATE_FIELDS[field];
    dates[key] = parseDeliveryTrackingDate(raw[field], key, businessDate);
  });

  (
    [
      ['promiseStart', 'promiseEnd'],
      ['actualStart', 'actualEnd'],
    ] as const
  ).forEach(([startKey, endKey]) => {
    const start = dates[startKey];
    const end = dates[endKey];
    if (
      start.valid &&
      end.valid &&
      start.value !== null &&
      end.value !== null &&
      end.value < start.value
    ) {
      dates[endKey] = invalidate(end, '结束早于开始');
    }
  });

  (['promiseEnd', 'actualEnd'] as const).forEach((endKey) => {
    const end = dates[endKey];
    if (
      dates.order.valid &&
      dates.order.value !== null &&
      end.valid &&
      end.value !== null &&
      end.value < dates.order.value
    ) {
      dates[endKey] = invalidate(end, '交期早于下单日');
    }
  });

  const group: DeliveryTrackingGroupCategory = Object.prototype.hasOwnProperty.call(
    GROUPS,
    type,
  )
    ? GROUPS[type]
    : '待分类';
  const period: DeliveryTrackingPeriod = !dates.order.valid || !dates.order.value
    ? 'anomaly'
    : dates.order.value < recentStart
      ? 'past'
      : 'recent';
  const limit = Object.prototype.hasOwnProperty.call(LIMITS, group)
    ? (LIMITS[group] ?? null)
    : null;
  const promiseDays = dayDiff(dates.order, dates.promiseEnd);
  const actualDays = dayDiff(dates.order, dates.actualEnd);
  const promiseHit = limit !== null && promiseDays !== null && promiseDays > limit;
  const actualHit = limit !== null && actualDays !== null && actualDays > limit;
  let hit: DeliveryTrackingThresholdHit = null;
  if (promiseHit && actualHit) {
    hit = '双超';
  } else if (promiseHit) {
    hit = '承诺超';
  } else if (actualHit) {
    hit = '实际超';
  }
  const materialRaw = text(raw.materialRaw);
  const material: DeliveryTrackingMaterialStatus =
    raw.materialRaw === null || raw.materialRaw === undefined
      ? '未同步'
      : materialRaw === '齐料'
        ? '齐料'
        : materialRaw === '缺料'
          ? '缺料'
          : '未判断';

  const fallbackNet =
    isDeductionTraceCurrent(raw.deductionTrace) && raw.deductionTrace
      ? {
          inProductionQty: raw.postDeductedInProduction ?? null,
          passedAwaitingQty: raw.postDeductedPassedAwaiting ?? null,
          productionAwaitingQty: raw.postDeductedProductionAwaiting ?? null,
          deductedOccupiedQty:
            raw.deductedOccupiedQty ?? raw.deductionTrace.deductedFromInTransit ?? 0,
          deductionTrace: raw.deductionTrace,
        }
      : options?.skipFifo
      ? {
          inProductionQty: null,
          passedAwaitingQty: null,
          productionAwaitingQty: null,
          deductedOccupiedQty: raw.deductedOccupiedQty ?? 0,
          deductionTrace: createDeferredDeductionTrace(raw, qty),
        }
      : (() => {
        const res = allocateSkuPurchasePoolFifo(
          [
            {
              sku: raw.sku ?? '',
              purchaseOrderNo: raw.po,
              demandOrderNo: raw.pr,
              orderDate: dates.order.value ?? raw.orderDate ?? null,
              demandDate: dates.demand.value ?? raw.demandDate ?? null,
              estimatedShipmentDate: dates.promiseEnd.value ?? raw.promiseEnd ?? null,
              status: raw.prodStatusRaw,
              purchaseQtyRaw:
                qty.purchase.state === 'ok' || qty.purchase.state === 'negative'
                  ? qty.purchase.value
                  : null,
              passedQtyRaw:
                qty.passed.state === 'ok' || qty.passed.state === 'negative'
                  ? qty.passed.value
                  : null,
              receivedQtyRaw:
                qty.received.state === 'ok' || qty.received.state === 'negative'
                  ? qty.received.value
                  : null,
              receivedInvalid: qty.received.state === 'invalid',
              inTransitQtyRaw:
                qty.inTransit.state === 'ok' || qty.inTransit.state === 'negative'
                  ? qty.inTransit.value
                  : null,
            },
          ],
          null,
        );
        const first = res.items[0];
        return {
          inProductionQty: first.postDeductedInProduction,
          passedAwaitingQty: first.postDeductedPassedAwaiting,
          productionAwaitingQty: first.postDeductedProductionAwaiting,
          deductedOccupiedQty: first.deductedOccupiedQty,
          deductionTrace: first.deductionTrace,
        };
      })();

  const row: DeliveryTrackingNormalizedRow = {
    ...raw,
    factory: ['Meridian Craft East', 'Meridian Craft North'].includes(source)
      ? 'Meridian Craft'
      : source || '未归属工厂',
    group,
    period,
    unitOk: raw.unit === '双' && !type.startsWith('部件'),
    qty,
    dates,
    receiveStatus: receiveStatus(qty),
    conflicts: [],
    threshold: {
      promiseDays,
      actualDays,
      limit,
      hit,
      incomplete: limit === null || promiseDays === null || actualDays === null,
    },
    material,
    flags: {
      lateActual:
        dates.actualEnd.valid &&
        dates.promiseEnd.valid &&
        dates.actualEnd.value !== null &&
        dates.promiseEnd.value !== null &&
        dates.actualEnd.value > dates.promiseEnd.value,
      overdueNoActual:
        dates.promiseEnd.valid &&
        dates.promiseEnd.value !== null &&
        dates.promiseEnd.value < businessDate &&
        empty(raw.actualEnd),
      promiseAfterDemand:
        dates.promiseEnd.valid &&
        dates.demand.valid &&
        dates.promiseEnd.value !== null &&
        dates.demand.value !== null &&
        dates.promiseEnd.value > dates.demand.value,
      threshold: hit !== null,
      dateIssue:
        (['order', 'demand', 'promiseEnd'] as const).some(
          (key) => !dates[key].valid,
        ) ||
        Object.values(dates).some((date) => !empty(date.raw) && !date.valid),
      quality: false,
    },
    ...fallbackNet,
  };

  row.conflicts = conflictsFor(row);
  row.flags.quality = QUALITY_RULES.some((rule) => rule[2](row));
  return row;
}

/**
 * 全量先算后筛：基于未筛选的完整活跃货期行与表 5A SKU 级占用库存执行 FIFO 扣减，
 * 再允许下游筛选（近期/往期、工厂、分类、专题、颜色）及分组统计消费结果。
 */
export function applyDeliveryTrackingFifoDeduction(
  rows: readonly DeliveryTrackingNormalizedRow[],
  summaryList?: readonly PurchasePoolSummaryInput[] | null,
): DeliveryTrackingNormalizedRow[] {
  if (rows.length === 0) return [];

  const mergedSummaryBySku = new Map<string, PurchasePoolSummaryInput>();
  for (const row of rows) {
    const skuKey = String(row.sku ?? '').trim().toUpperCase();
    const tr = row.deductionTrace;
    if (
      skuKey &&
      tr &&
      !mergedSummaryBySku.has(skuKey) &&
      (tr.skuOccupiedTotal !== null ||
        tr.table5aPassedAwaiting !== null ||
        tr.table5aProductionAwaiting !== null ||
        tr.table5aInProduction !== null)
    ) {
      mergedSummaryBySku.set(skuKey, {
        sku: row.sku ?? skuKey,
        factoryOccupied: tr.skuOccupiedTotal,
        passedAwaiting: tr.table5aPassedAwaiting,
        productionAwaiting: tr.table5aProductionAwaiting,
        inProduction: tr.table5aInProduction,
      });
    }
  }
  for (const sum of summaryList ?? []) {
    const skuKey = String(sum?.sku ?? '').trim().toUpperCase();
    if (skuKey) {
      mergedSummaryBySku.set(skuKey, sum);
    }
  }

  const inputs = rows.map((row) => ({
    sku: row.sku ?? '',
    purchaseOrderNo: row.po,
    demandOrderNo: row.pr,
    orderDate: row.dates.order.value ?? (row.orderDate ?? null),
    demandDate: row.dates.demand.value ?? (row.demandDate ?? null),
    estimatedShipmentDate: row.dates.promiseEnd.value ?? (row.promiseEnd ?? null),
    status: row.prodStatusRaw,
    purchaseQtyRaw:
      row.qty.purchase.state === 'ok' || row.qty.purchase.state === 'negative'
        ? row.qty.purchase.value
        : null,
    passedQtyRaw:
      row.qty.passed.state === 'ok' || row.qty.passed.state === 'negative'
        ? row.qty.passed.value
        : null,
    receivedQtyRaw:
      row.qty.received.state === 'ok' || row.qty.received.state === 'negative'
        ? row.qty.received.value
        : null,
    receivedInvalid: row.qty.received.state === 'invalid',
    inTransitQtyRaw:
      row.qty.inTransit.state === 'ok' || row.qty.inTransit.state === 'negative'
        ? row.qty.inTransit.value
        : null,
  }));

  const { items } = allocateSkuPurchasePoolFifo(
    inputs,
    Array.from(mergedSummaryBySku.values()),
  );

  return rows.map((row, idx) => {
    const deducted = items[idx];
    return {
      ...row,
      inProductionQty: deducted.postDeductedInProduction,
      passedAwaitingQty: deducted.postDeductedPassedAwaiting,
      productionAwaitingQty: deducted.postDeductedProductionAwaiting,
      deductedOccupiedQty: deducted.deductedOccupiedQty,
      deductionTrace: deducted.deductionTrace,
    };
  });
}

export function selectDeliveryTrackingRows(
  rows: readonly DeliveryTrackingNormalizedRow[],
  filters?: DeliveryTrackingFilters,
): DeliveryTrackingNormalizedRow[] {
  const f = filters || {};
  const words = text(f.search)
    .toLocaleLowerCase('zh-CN')
    .split(/\s+/)
    .filter(Boolean);
  return rows.filter((row) => {
    if (f.period && f.period !== 'all' && row.period !== f.period) return false;
    if (f.factory && f.factory !== 'all' && row.factory !== f.factory) {
      return false;
    }
    if (f.group && f.group !== 'all' && row.group !== f.group) return false;
    if (f.receipt && f.receipt !== 'all' && row.receiveStatus !== f.receipt) {
      return false;
    }
    if (
      f.topic === 'dateRisk' &&
      !row.flags.lateActual &&
      !row.flags.overdueNoActual
    ) {
      return false;
    }
    if (f.topic === 'promise' && !row.flags.promiseAfterDemand) return false;
    if (f.topic === 'threshold' && !row.flags.threshold) return false;
    if (f.topic === 'quality' && !row.flags.quality) return false;
    if (words.length === 0) return true;
    const haystack =
      Object.values(row)
        .filter(
          (value): value is string | number =>
            typeof value === 'string' || typeof value === 'number',
        )
        .join(' ') +
      ' ' +
      row.conflicts.join(' ');
    const lower = haystack.toLocaleLowerCase('zh-CN');
    return words.every((word) => lower.includes(word));
  });
}

function identityCount(
  rows: readonly DeliveryTrackingNormalizedRow[],
  field: 'pr' | 'style' | 'sku',
): number {
  return new Set(rows.map((row) => text(row[field])).filter(Boolean)).size;
}

function quantity(
  rows: readonly DeliveryTrackingNormalizedRow[],
  field: DeliveryTrackingQtyField,
): DeliveryTrackingQuantitySummary {
  let knownSum = 0;
  let missing = 0;
  let invalid = 0;
  let negative = 0;
  rows.forEach((row) => {
    const q = row.qty[field];
    if (q.state === 'missing') missing += 1;
    else if (q.state === 'invalid') invalid += 1;
    else if (q.value !== null) {
      knownSum += q.value;
      if (q.state === 'negative') negative += 1;
    }
  });
  return {
    sum: rows.length > 0 && missing === 0 && invalid === 0 ? knownSum : null,
    knownSum,
    missing,
    invalid,
    negative,
  };
}

function progress(
  rows: readonly DeliveryTrackingNormalizedRow[],
  field: 'passed' | 'received',
  quantities: Record<DeliveryTrackingQtyField, DeliveryTrackingQuantitySummary>,
): DeliveryTrackingProgressSummary {
  if (rows.length === 0) {
    return {
      ratio: null,
      reason: '无可汇总的明细行',
      problemIds: [],
      over100: false,
    };
  }
  const labels: Record<'purchase' | 'passed' | 'received', string> = {
    purchase: '采购数',
    passed: '累计合格数',
    received: '采购收货数',
  };
  const problems = rows.filter(
    (row) => row.qty.purchase.state !== 'ok' || row.qty[field].state !== 'ok',
  );
  const reasons: string[] = [];
  (['purchase', field] as const).forEach((key) => {
    const q = quantities[key];
    if (q.missing) reasons.push(`${labels[key]}缺失${q.missing}行`);
    if (q.invalid) reasons.push(`${labels[key]}无效${q.invalid}行`);
    if (q.negative) reasons.push(`${labels[key]}为负数${q.negative}行`);
  });
  if (reasons.length > 0) {
    return {
      ratio: null,
      reason: reasons.join('；'),
      problemIds: Array.from(new Set(problems.map((row) => row.id))),
      over100: false,
    };
  }
  const denominator = quantities.purchase.sum;
  const numerator = quantities[field].sum;
  if (denominator === null || denominator <= 0 || numerator === null) {
    return {
      ratio: null,
      reason: '采购总数不大于零',
      problemIds: rows.map((row) => row.id),
      over100: false,
    };
  }
  const ratio = numerator / denominator;
  return {
    ratio,
    reason: null,
    over100: ratio > 1,
    problemIds: rows
      .filter(
        (row) =>
          row.qty[field].value !== null &&
          row.qty.purchase.value !== null &&
          row.qty[field].value > row.qty.purchase.value,
      )
      .map((row) => row.id),
  };
}

function netQuantitySummary(
  rows: readonly DeliveryTrackingNormalizedRow[],
  metric: 'inProduction' | 'passedAwaiting' | 'productionAwaiting',
): DeliveryTrackingQuantitySummary {
  let knownSum = 0;
  let missing = 0;
  let invalid = 0;
  let negative = 0;
  rows.forEach((row) => {
    const val =
      metric === 'inProduction'
        ? row.inProductionQty
        : metric === 'passedAwaiting'
          ? row.passedAwaitingQty
          : row.productionAwaitingQty;
    if (val !== null && val !== undefined && Number.isFinite(val)) {
      knownSum += val;
    } else if (
      (metric === 'inProduction' &&
        (row.qty.purchase.state === 'invalid' ||
          row.qty.passed.state === 'invalid')) ||
      (metric === 'passedAwaiting' &&
        (row.qty.passed.state === 'invalid' ||
          row.qty.received.state === 'invalid' ||
          row.qty.inTransit.state === 'invalid')) ||
      (metric === 'productionAwaiting' && row.qty.inTransit.state === 'invalid')
    ) {
      invalid += 1;
    } else if (
      (metric === 'inProduction' &&
        (row.qty.purchase.state === 'negative' ||
          row.qty.passed.state === 'negative')) ||
      (metric === 'passedAwaiting' &&
        (row.qty.passed.state === 'negative' ||
          row.qty.received.state === 'negative' ||
          row.qty.inTransit.state === 'negative')) ||
      (metric === 'productionAwaiting' && row.qty.inTransit.state === 'negative')
    ) {
      negative += 1;
    } else {
      missing += 1;
    }
  });
  return {
    sum:
      rows.length > 0 && missing === 0 && invalid === 0 && negative === 0
        ? knownSum
        : null,
    knownSum,
    missing,
    invalid,
    negative,
  };
}

/**
 * 纯函数：计算基于净口径数量与采购下单总数的占比（在产占比 / 合格待分配占比 / 生产待分配占比）。
 * 任一汇总存在缺失、无效或负数异常，或下单总数 <= 0 时返回 null（前端显示“待核”或“无法计算”）。
 */
export function calculateDeliveryTrackingNetRatio(
  target: DeliveryTrackingQuantitySummary,
  purchase: DeliveryTrackingQuantitySummary,
): number | null {
  if (
    target.sum === null ||
    purchase.sum === null ||
    target.missing > 0 ||
    target.invalid > 0 ||
    target.negative > 0 ||
    purchase.missing > 0 ||
    purchase.invalid > 0 ||
    purchase.negative > 0 ||
    purchase.sum <= 0
  ) {
    return null;
  }
  const ratio = target.sum / purchase.sum;
  return Number.isFinite(ratio) ? ratio : null;
}

/**
 * 纯函数：统一判别单行是否属于“收货进度（收+分摊待发 / 下单）”待核明细。
 * 与 calculateDeliveryTrackingReceiveProgressNet 的 problemIds 及抽屉待核列表共享同一规则：
 * 1) 采购数或收货数存在缺失/无效/负数；
 * 2) 采购数 <= 0（分母非正）；
 * 3) 单行收货数 + 本单分摊待发 > 采购数（超 100%）。
 */
export function classifyDeliveryTrackingReceiveProgressIssue(
  row: DeliveryTrackingNormalizedRow,
): {
  hasIssue: boolean;
  purchaseState: DeliveryTrackingParsedQty['state'];
  receivedState: DeliveryTrackingParsedQty['state'];
  nonPositivePurchase: boolean;
  overAllocated: boolean;
} {
  const purchaseState = row.qty.purchase.state;
  const receivedState = row.qty.received.state;
  const purchaseVal = row.qty.purchase.value ?? 0;
  const nonPositivePurchase = purchaseState === 'ok' && purchaseVal <= 0;
  const rowAlloc = Number.isFinite(row.deductedOccupiedQty)
    ? row.deductedOccupiedQty
    : 0;
  const overAllocated =
    purchaseState === 'ok' &&
    receivedState === 'ok' &&
    purchaseVal > 0 &&
    (row.qty.received.value ?? 0) + rowAlloc > purchaseVal;
  return {
    hasIssue:
      purchaseState !== 'ok' ||
      receivedState !== 'ok' ||
      nonPositivePurchase ||
      overAllocated,
    purchaseState,
    receivedState,
    nonPositivePurchase,
    overAllocated,
  };
}

/**
 * 纯函数：计算新版收货进度 = (PMC 收货数 + FIFO 分摊待发货数) / 采购下单数。
 * 任一采购数或收货数存在缺失/无效/负数或采购总数 <= 0 时返回 ratio: null（前端展示“待核”）。
 */
export function calculateDeliveryTrackingReceiveProgressNet(
  rows: readonly DeliveryTrackingNormalizedRow[],
  precomputedQuantities?: Pick<
    Record<DeliveryTrackingQtyField, DeliveryTrackingQuantitySummary>,
    'purchase' | 'received'
  >,
): DeliveryTrackingReceiveProgressNetSummary {
  if (rows.length === 0) {
    return {
      ratio: null,
      reason: '无可汇总的明细行',
      problemIds: [],
      over100: false,
      allocatedToShipQty: null,
      receivedKnownSum: 0,
      allocatedToShipKnownSum: 0,
    };
  }
  const purchaseQty = precomputedQuantities?.purchase ?? quantity(rows, 'purchase');
  const receivedQty = precomputedQuantities?.received ?? quantity(rows, 'received');
  const allocatedToShipKnownSum = rows.reduce(
    (acc, r) =>
      acc + (Number.isFinite(r.deductedOccupiedQty) ? r.deductedOccupiedQty : 0),
    0,
  );
  const problemIds = Array.from(
    new Set(
      rows
        .filter((row) => classifyDeliveryTrackingReceiveProgressIssue(row).hasIssue)
        .map((row) => row.id),
    ),
  );
  const reasons: string[] = [];
  (
    [
      ['采购数', purchaseQty],
      ['采购收货数', receivedQty],
    ] as const
  ).forEach(([label, q]) => {
    if (q.missing) reasons.push(`${label}缺失${q.missing}行`);
    if (q.invalid) reasons.push(`${label}无效${q.invalid}行`);
    if (q.negative) reasons.push(`${label}为负数${q.negative}行`);
  });
  if (reasons.length > 0) {
    return {
      ratio: null,
      reason: reasons.join('；'),
      problemIds,
      over100: false,
      allocatedToShipQty: null,
      receivedKnownSum: receivedQty.knownSum,
      allocatedToShipKnownSum,
    };
  }
  const denominator = purchaseQty.sum;
  const receivedSum = receivedQty.sum;
  if (denominator === null || denominator <= 0 || receivedSum === null) {
    return {
      ratio: null,
      reason: '采购总数不大于零',
      problemIds: problemIds.length > 0 ? problemIds : rows.map((row) => row.id),
      over100: false,
      allocatedToShipQty: allocatedToShipKnownSum,
      receivedKnownSum: receivedQty.knownSum,
      allocatedToShipKnownSum,
    };
  }
  const numerator = receivedSum + allocatedToShipKnownSum;
  const ratio = numerator / denominator;
  return {
    ratio: Number.isFinite(ratio) ? ratio : null,
    reason: null,
    over100: Number.isFinite(ratio) && ratio > 1,
    problemIds,
    allocatedToShipQty: allocatedToShipKnownSum,
    receivedKnownSum: receivedQty.knownSum,
    allocatedToShipKnownSum,
  };
}

export function summarizeDeliveryTrackingRows(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingSummary {
  const shoes = rows.filter((row) => row.unitOk);
  // 当存在成鞋明细（shoes.length > 0）时，统计成鞋，防止非鞋部件混入污染成鞋“双”总数；
  // 当全部为非鞋/部件明细（shoes.length === 0 && rows.length > 0）时，回退支持对当前非鞋明细自身进行自洽汇总
  const isSelfAggregated = shoes.length === 0 && rows.length > 0;
  const targetRows = isSelfAggregated ? rows : shoes;

  const targetUnits = Array.from(
    new Set(
      targetRows
        .map((r) => r.unit)
        .filter((u): u is string => Boolean(u && typeof u === 'string' && u.trim())),
    ),
  );
  const aggregatedUnit = !isSelfAggregated
    ? '双'
    : targetUnits.length === 1
      ? targetUnits[0]
      : '件';

  const quantities = {} as Record<
    DeliveryTrackingQtyField,
    DeliveryTrackingQuantitySummary
  >;
  (Object.keys(QTY_FIELDS) as DeliveryTrackingQtyField[]).forEach((field) => {
    quantities[field] = quantity(targetRows, field);
  });
  const inProduction = netQuantitySummary(targetRows, 'inProduction');
  const passedAwaiting = netQuantitySummary(targetRows, 'passedAwaiting');
  const productionAwaiting = netQuantitySummary(targetRows, 'productionAwaiting');
  const netQuantities: DeliveryTrackingNetQuantitiesSummary = {
    inProduction,
    passedAwaiting,
    productionAwaiting,
    inProductionRatio: calculateDeliveryTrackingNetRatio(
      inProduction,
      quantities.purchase,
    ),
    passedAwaitingRatio: calculateDeliveryTrackingNetRatio(
      passedAwaiting,
      quantities.purchase,
    ),
    productionAwaitingRatio: calculateDeliveryTrackingNetRatio(
      productionAwaiting,
      quantities.purchase,
    ),
    deductedOccupiedKnownSum: targetRows.reduce(
      (acc, r) =>
        acc + (Number.isFinite(r.deductedOccupiedQty) ? r.deductedOccupiedQty : 0),
      0,
    ),
    trace: aggregateDeductionTraces(
      targetRows.map((r) => ({
        postDeductedInProduction: r.inProductionQty,
        postDeductedPassedAwaiting: r.passedAwaitingQty,
        postDeductedProductionAwaiting: r.productionAwaitingQty,
        deductionTrace: r.deductionTrace,
      })),
    ),
  };
  return {
    rowCount: rows.length,
    prCount: identityCount(rows, 'pr'),
    styleCount: identityCount(rows, 'style'),
    skuCount: identityCount(rows, 'sku'),
    noPrRows: rows.filter((row) => empty(row.pr)).length,
    noPoRows: rows.filter((row) => empty(row.po)).length,
    unitUnknownRows: rows.length - shoes.length,
    quantities,
    netQuantities,
    passProgress: progress(targetRows, 'passed', quantities),
    receiveProgress: progress(targetRows, 'received', quantities),
    receiveProgressNet: calculateDeliveryTrackingReceiveProgressNet(
      targetRows,
      quantities,
    ),
    isSelfAggregated,
    aggregatedUnit,
  };
}

const DIMENSION_LABELS: Record<'style' | 'color' | 'sku', string> = {
  style: '款号',
  color: '颜色',
  sku: 'SKU',
};

export function resolveDeliveryTrackingGroupKeyAndLabel(
  row: DeliveryTrackingNormalizedRow,
  index: number,
  kind: DeliveryTrackingGroupDimension,
): { key: string; label: string } {
  let key = text(row[kind]);
  let label = key;
  const rowId = empty(row.id) ? `当前第${index + 1}行` : text(row.id);
  if (kind === 'pr' && empty(row.pr)) {
    if (!empty(row.po)) {
      key = `无需求单号::采购单号::${text(row.po)}`;
      label = `${text(row.po)}（无需求单号）`;
    } else {
      key = `未归属::行::${rowId}`;
      label = `未归属明细（${rowId}，无需求单号/采购单号）`;
    }
  } else if (
    kind !== 'pr' &&
    kind !== 'factory' &&
    (empty(row[kind]) || (kind === 'color' && unknownDimension(row.color)))
  ) {
    key = `${kind}::未知::${rowId}`;
    label = `未知${DIMENSION_LABELS[kind]}（${rowId}）`;
  }
  return { key, label };
}

/** 轻量计算指定分组维度的去重分组数量（仅按分组键去重，不执行各组全量汇总，大幅降低惰性视图渲染耗时） */
export function countDeliveryTrackingGroups(
  rows: readonly DeliveryTrackingNormalizedRow[],
  kind: DeliveryTrackingGroupDimension,
): number {
  if (!['factory', 'pr', 'style', 'color', 'sku'].includes(kind)) {
    throw new TypeError(`不支持的分组维度：${String(kind)}`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < rows.length; i += 1) {
    seen.add(resolveDeliveryTrackingGroupKeyAndLabel(rows[i], i, kind).key);
  }
  return seen.size;
}

export function groupDeliveryTrackingRows(
  rows: readonly DeliveryTrackingNormalizedRow[],
  kind: DeliveryTrackingGroupDimension,
): DeliveryTrackingGroupItem[] {
  if (!['factory', 'pr', 'style', 'color', 'sku'].includes(kind)) {
    throw new TypeError(`不支持的分组维度：${String(kind)}`);
  }
  const groups = new Map<
    string,
    { key: string; label: string; rows: DeliveryTrackingNormalizedRow[] }
  >();
  rows.forEach((row, index) => {
    const { key, label } = resolveDeliveryTrackingGroupKeyAndLabel(row, index, kind);
    if (!groups.has(key)) groups.set(key, { key, label, rows: [] });
    groups.get(key)!.rows.push(row);
  });
  return Array.from(groups.values()).map((entry) => ({
    ...entry,
    summary: summarizeDeliveryTrackingRows(entry.rows),
  }));
}

export function calculateDeliveryTrackingDateRange(
  rows: readonly DeliveryTrackingNormalizedRow[],
  field: DeliveryTrackingDateField,
): { min: string | null; max: string | null; count: number; missing: number } {
  const key = DATE_FIELDS[field];
  if (!key) throw new TypeError(`不支持的日期字段：${String(field)}`);
  const values = rows
    .filter((row) => row.dates[key].valid && row.dates[key].value !== null)
    .map((row) => row.dates[key].value!)
    .sort();
  return {
    min: values.length ? values[0] : null,
    max: values.length ? values[values.length - 1] : null,
    count: values.length,
    missing: rows.length - values.length,
  };
}

export function summarizeDeliveryTrackingRisks(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingRiskSummary {
  const result = {} as DeliveryTrackingRiskSummary;
  (
    [
      'lateActual',
      'overdueNoActual',
      'promiseAfterDemand',
      'threshold',
    ] as const
  ).forEach((kind) => {
    const hits = rows.filter((row) => row.flags[kind]);
    const summary = summarizeDeliveryTrackingRows(hits);
    const nodes: string[] = [];
    hits.forEach((row) => {
      if (kind === 'promiseAfterDemand') {
        if (row.dates.demand.value) nodes.push(row.dates.demand.value);
      } else if (kind !== 'threshold') {
        if (row.dates.promiseEnd.value) nodes.push(row.dates.promiseEnd.value);
      } else {
        if (
          (row.threshold.hit === '承诺超' || row.threshold.hit === '双超') &&
          row.dates.promiseEnd.value
        ) {
          nodes.push(row.dates.promiseEnd.value);
        }
        if (
          (row.threshold.hit === '实际超' || row.threshold.hit === '双超') &&
          row.dates.actualEnd.value
        ) {
          nodes.push(row.dates.actualEnd.value);
        }
      }
    });
    nodes.sort();
    result[kind] = {
      rows: hits,
      rowCount: hits.length,
      prCount: summary.prCount,
      styleCount: summary.styleCount,
      skuCount: summary.skuCount,
      purchase: summary.quantities.purchase,
      inTransit: summary.quantities.inTransit,
      earliest: nodes.length ? nodes[0] : null,
    };
  });
  return result;
}

export function calculateDeliveryTrackingPromiseComparison(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingPromiseComparisonResult {
  const comparable = rows.filter(
    (row) => row.dates.promiseEnd.valid && row.dates.demand.valid,
  );
  const num = comparable.filter((row) => row.flags.promiseAfterDemand).length;
  const den = comparable.length;
  return {
    num,
    den,
    incomparable: rows.length - den,
    ratio: den > 0 ? num / den : null,
  };
}

function cycleStats(
  rows: readonly DeliveryTrackingNormalizedRow[],
  endKey: 'promiseEnd' | 'actualEnd',
): DeliveryTrackingCycleStats {
  const values = rows
    .map((row) => dayDiff(row.dates.order, row.dates[endKey]))
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  const n = values.length;
  const middle = Math.floor(n / 2);
  const median =
    n === 0
      ? null
      : n % 2 === 1
        ? values[middle]
        : (values[middle - 1] + values[middle]) / 2;
  return { median, n, missing: rows.length - n };
}

export function calculateDeliveryTrackingOnTime(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingOnTimeResult {
  const shoes = rows.filter((row) => row.unitOk);
  const isSelfAggregated = shoes.length === 0 && rows.length > 0;
  const targetRows = isSelfAggregated ? rows : shoes;
  const comparable = targetRows.filter(
    (row) => row.dates.promiseEnd.valid && row.dates.actualEnd.valid,
  );
  const num = comparable.filter(
    (row) =>
      row.dates.actualEnd.value !== null &&
      row.dates.promiseEnd.value !== null &&
      row.dates.actualEnd.value <= row.dates.promiseEnd.value,
  ).length;
  const den = comparable.length;
  const excludedBreakdown = {
    unit: rows.length - targetRows.length,
    missingActual: 0,
    missingPromise: 0,
    invalidActual: 0,
    invalidPromise: 0,
  };
  targetRows.forEach((row) => {
    if (empty(row.actualEnd)) excludedBreakdown.missingActual += 1;
    else if (!row.dates.actualEnd.valid) excludedBreakdown.invalidActual += 1;
    if (empty(row.promiseEnd)) excludedBreakdown.missingPromise += 1;
    else if (!row.dates.promiseEnd.valid) excludedBreakdown.invalidPromise += 1;
  });
  return {
    num,
    den,
    ratio: den > 0 ? num / den : null,
    excluded: rows.length - den,
    excludedBreakdown,
    unitExcluded: rows.length - targetRows.length,
    dateExcluded: targetRows.length - den,
    overdueRows: targetRows.filter((row) => row.flags.overdueNoActual).length,
    promise: cycleStats(targetRows, 'promiseEnd'),
    actual: cycleStats(targetRows, 'actualEnd'),
  };
}

export function summarizeDeliveryTrackingMaterials(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingMaterialSummary {
  const counts = { ready: 0, short: 0, undetermined: 0, unsynced: 0 };
  const keys: Record<
    DeliveryTrackingMaterialStatus,
    keyof typeof counts
  > = {
    齐料: 'ready',
    缺料: 'short',
    未判断: 'undetermined',
    未同步: 'unsynced',
  };
  rows.forEach((row) => {
    counts[keys[row.material]] += 1;
  });
  const judged = counts.ready + counts.short;
  return {
    ...counts,
    rate: judged > 0 ? counts.ready / judged : null,
    coverage: rows.length > 0 ? judged / rows.length : null,
    total: rows.length,
  };
}

export function summarizeDeliveryTrackingEvents(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingEventSummary {
  const withEvent = rows.filter((row) => !empty(row.eventText)).length;
  return {
    withEvent,
    total: rows.length,
    coverage: rows.length > 0 ? withEvent / rows.length : null,
  };
}

export function collectDeliveryTrackingQualityBuckets(
  rows: readonly DeliveryTrackingNormalizedRow[],
): DeliveryTrackingQualityBucket[] {
  return QUALITY_RULES.map(([key, label, predicate]) => ({
    key,
    label,
    rows: rows.filter(predicate),
  }));
}

const integerFormat = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const percentFormat = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatDeliveryTrackingInt(
  value: number | null | undefined,
): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? integerFormat.format(value)
    : '无法计算';
}

export function formatDeliveryTrackingPct(
  ratio: number | null | undefined,
): string {
  return typeof ratio === 'number' && Number.isFinite(ratio)
    ? percentFormat.format(ratio)
    : '无法计算';
}

export function formatDeliveryTrackingReceiveProgressPct(
  ratio: number | null | undefined,
): string {
  return typeof ratio === 'number' && Number.isFinite(ratio)
    ? percentFormat.format(ratio)
    : '待核';
}

export function resolveDeliveryTrackingSnapshot<
  T extends DeliveryTrackingSnapshotCandidate,
>(
  previous: T | null | undefined,
  candidate: T | null | undefined,
): DeliveryTrackingSnapshotResolution<T> {
  const usable = (snapshot: T | null | undefined): snapshot is T =>
    snapshot !== null &&
    snapshot !== undefined &&
    snapshot.manifest !== null &&
    snapshot.manifest !== undefined &&
    snapshot.manifest.ready === true &&
    Array.isArray(snapshot.rows) &&
    snapshot.sources !== null &&
    snapshot.sources !== undefined &&
    !empty(snapshot.sources.production);

  if (usable(candidate)) {
    return { status: 'ready', snapshot: candidate, reason: null };
  }
  if (usable(previous)) {
    return {
      status: 'fallback',
      snapshot: previous,
      reason: '候选批次未完整可用，继续使用上次完整批次',
    };
  }
  return {
    status: 'unavailable',
    snapshot: null,
    reason: '没有可用的完整生产批次',
  };
}

export function summarizeDeliveryTrackingProductionStates(
  rows: readonly DeliveryTrackingNormalizedRow[],
): Array<{ label: string; count: number }> {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const label = empty(row.prodStatusRaw)
      ? '未提供生产状态'
      : String(row.prodStatusRaw);
    counts.set(label, (counts.get(label) || 0) + 1);
  });
  return Array.from(counts, ([label, count]) => ({ label, count }));
}

function isExpandedZeroInTransitBatch(batch: Table5BPurchaseDetailItem): boolean {
  return (
    batch.inTransitQtyRaw !== undefined ||
    batch.purchaseQtyRaw !== undefined ||
    batch.receivedQtyRaw !== undefined ||
    batch.passedQtyRaw !== undefined ||
    batch.actualEndDateRaw !== undefined ||
    Boolean(batch.actualShipmentDate) ||
    Boolean(batch.actualShipmentTime) ||
    Boolean(batch.actualArrivalDate)
  );
}

/**
 * 表 5A 与四国补货 v9 排产消费表 5B 时的零漂移守卫：
 * 1. 剔除 status === '完成' 的批次；
 * 2. 放开表 5B "在途 > 0" 过滤后，已完结/全部收货/在途 <= 0 的货期跟踪记录进入表 5B 时必须过滤，
 *    防止其混入 scheduleV9ProductionPool 改变批次行数、零权重均分或首批次余量；
 * 3. 兼容旧单测纯零权重占位的最小夹具（整组无正数在途且未携带扩列完结字段时保留）。
 */
export function filterReplenishmentTable5BDetails(
  batches: readonly Table5BPurchaseDetailItem[],
): Table5BPurchaseDetailItem[] {
  const active = batches.filter(
    (batch) => text(batch.status) !== '完成' && !isPurchaseOrderCancelled(batch.status),
  );
  const hasPositiveInTransit = active.some(
    (batch) => Number(batch.preDeductedInTransit) > 0,
  );
  return active.filter((batch) => {
    const inTransit = Number(batch.preDeductedInTransit ?? 0);
    if (Number.isFinite(inTransit) && inTransit > 0) return true;
    if (hasPositiveInTransit || isExpandedZeroInTransitBatch(batch)) {
      return false;
    }
    return true;
  });
}

/**
 * 从表 5B 明细派生表 5A SKU 级未收在途合计时，显式只汇总在途 > 0 且未完成的明细行。
 */
export function deriveTable5AInTransitFromTable5B(
  batches: readonly Table5BPurchaseDetailItem[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const batch of batches) {
    if (text(batch.status) === '完成' || isPurchaseOrderCancelled(batch.status)) continue;
    const sku = text(batch.sku).toUpperCase();
    if (!sku) continue;
    const inTransit = Number(
      batch.preDeductedInTransit ?? batch.inTransitQtyRaw ?? 0,
    );
    if (!Number.isFinite(inTransit) || inTransit <= 0) continue;
    totals.set(sku, (totals.get(sku) ?? 0) + inTransit);
  }
  return totals;
}

export const deliveryTrackingModel = {
  normalize: normalizeDeliveryTrackingRow,
  select: selectDeliveryTrackingRows,
  summarize: summarizeDeliveryTrackingRows,
  group: groupDeliveryTrackingRows,
  riskSummary: summarizeDeliveryTrackingRisks,
  onTime: calculateDeliveryTrackingOnTime,
  promiseComparison: calculateDeliveryTrackingPromiseComparison,
  materials: summarizeDeliveryTrackingMaterials,
  events: summarizeDeliveryTrackingEvents,
  productionStates: summarizeDeliveryTrackingProductionStates,
  quality: collectDeliveryTrackingQualityBuckets,
  dateRange: calculateDeliveryTrackingDateRange,
  fmtInt: formatDeliveryTrackingInt,
  fmtPct: formatDeliveryTrackingPct,
  resolveSnapshot: resolveDeliveryTrackingSnapshot,
  fromTable5B: fromTable5BPurchaseDetailItem,
  receiveProgressNet: calculateDeliveryTrackingReceiveProgressNet,
  filterReplenishmentTable5BDetails,
  deriveTable5AInTransitFromTable5B,
};
