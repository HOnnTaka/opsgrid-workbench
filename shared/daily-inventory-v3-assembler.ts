import {
  DAILY_INVENTORY_COUNTRIES,
  normalizeDecisionCountry,
  resolveSkuColor,
  type DecisionCountryCode,
} from './daily-inventory-v2';
import type { PurchasePoolDeductionTrace } from './purchase-pool-deduction';

export type Table1SkuDetailItem = {
  sku: string;
  spu?: string | null;
  color?: string | null;
  size?: string | null;
  category?: string | null;
  craftPmc?: string | null;
  cost?: number | null;
  image?: string | null;
  firstOrderDate?: string | null;
  enabledStatus?: string | null;
  productStatus?: string | null;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  baseRecordId?: string | null;
  updatedAt?: string | null;
};

export type Table2LocalStockSalesItem = {
  sku: string;
  country: string | string[];
  spu?: string | null;
  localStock?: number | null;
  overseasInTransit?: number | null;
  salesYesterday?: number | null;
  sales7d?: number | null;
  sales30d?: number | null;
  sales90d?: number | null;
  price30d?: number | null;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  baseRecordId?: string | null;
  updatedAt?: string | null;
};

export type Table4InTransitItem = {
  sku: string;
  country: string | string[];
  inTransitQty?: number | null;
  tmsInTransit?: number | null;
  receivedQty?: number | null;
  plannedShipmentQty?: number | null; // 已计划发货数量 (原待发货占用数)
  orderNo?: string | null;
  cabinetNo?: string | null;
  shippingMethod?: string | null;
  shipDate?: string | null;
  zhuangGuiDate?: string | null;
  chuYunDate?: string | null;
  portArrivalDate?: string | null;
  actualArrivalDate?: string | null;
  estimatedArrivalDate?: string | null;
  outboundStatus?: string | null;
  receiveStatus?: string | null;
  status?: string | null;
  // 货代物流状态：按发货单号 join TMS 物流轨迹列表 lastTrackingNode（仅货代已回传轨迹的发货单有值，不触发轨迹同步）
  forwarderTrackingStatus?: string | null;
  // 物流备注：SKU 维度导出「物流备注」列优先，缺失时回退 TMS 物流轨迹列表 remark；未出库的计划发货批次通常为空
  logisticsRemark?: string | null;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  baseRecordId?: string | null;
  updatedAt?: string | null;
};

/**
 * 权威判断：表4单据是否为「已计划发货」批次 (未出库待发状态，涵盖 FHD制单 与 XQ需求单)
 */
export function isPlannedInTransitBatch(item: Table4InTransitItem): boolean {
  const status = String(item.status || '').trim();
  const orderNo = String(item.orderNo || '').trim().toUpperCase();
  const plannedQty = Number(item.plannedShipmentQty) || 0;
  return status === '待发货' || orderNo.startsWith('XQ') || plannedQty > 0;
}

/**
 * 权威读取：表4单据对应的在途或计划发货数量
 */
export function getItemDisplayInTransitQty(item: Table4InTransitItem): number {
  if (item.plannedShipmentQty !== undefined && item.plannedShipmentQty !== null && Number(item.plannedShipmentQty) > 0) {
    return Number(item.plannedShipmentQty);
  }
  return Number(item.tmsInTransit) || Number(item.inTransitQty) || 0;
}

/** 表4原始在途件数，兼容旧快照的 inTransitQty 字段。 */
export function getItemTmsInTransitQty(item: Table4InTransitItem): number | null {
  const tms = item.tmsInTransit;
  if (typeof tms === 'number' && Number.isFinite(tms) && tms !== 0) return tms;
  // 部分旧快照在合并重复行后仅更新了 inTransitQty。
  const legacy = item.inTransitQty;
  if (typeof legacy === 'number' && Number.isFinite(legacy)) return legacy;
  return tms === 0 ? 0 : null;
}

/** 表4已接收件数。空值表示来源未提供，0 表示来源明确上报 0 件。 */
export function getItemReceivedQty(item: Table4InTransitItem): number | null {
  const value = item.receivedQty;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** 批次需要逐行确认在途为 0 且接收数已知。 */
export function hasConfirmedInTransitReceipt(item: Table4InTransitItem): boolean {
  return !isPlannedInTransitBatch(item) &&
    getItemTmsInTransitQty(item) === 0 &&
    getItemDisplayInTransitQty(item) === 0 &&
    getItemReceivedQty(item) !== null;
}

export const IN_TRANSIT_LOGISTICS_STATUSES = ['待发货', '已装柜', '运输中', '已到货'] as const;

export type InTransitLogisticsStatus = (typeof IN_TRANSIT_LOGISTICS_STATUSES)[number];

export function isInTransitLogisticsStatus(value: unknown): value is InTransitLogisticsStatus {
  return (IN_TRANSIT_LOGISTICS_STATUSES as readonly string[]).includes(String(value ?? '').trim());
}

/**
 * 后端动态推导海外在途物流轨迹状态
 * 选项：待发货 / 已装柜 / 运输中 / 已到货
 */
export function deriveInTransitStatus(item: {
  actualArrivalDate?: string | null;
  receiveStatus?: string | null;
  outboundStatus?: string | null;
  shipDate?: string | null;
  zhuangGuiDate?: string | null;
  chuYunDate?: string | null;
  portArrivalDate?: string | null;
}): InTransitLogisticsStatus {
  const actualArrival = String(item.actualArrivalDate || '').trim();
  const receiveStatus = String(item.receiveStatus || '').trim();
  const outboundStatus = String(item.outboundStatus || '').trim();
  const shipDate = String(item.shipDate || '').trim();
  const zhuangGuiDate = String(item.zhuangGuiDate || '').trim();
  const chuYunDate = String(item.chuYunDate || '').trim();
  const portArrivalDate = String(item.portArrivalDate || '').trim();

  // 1. 已到货 (终态)
  if (actualArrival || receiveStatus === '全部接收') {
    return '已到货';
  }

  // 2. 待发货 (起点判定)
  if (outboundStatus === '未出库' && !zhuangGuiDate && !shipDate) {
    return '待发货';
  }

  // 3. 运输中 (在途流转中：出运、到港、发运出库、部分接收)
  if (
    chuYunDate ||
    portArrivalDate ||
    shipDate ||
    outboundStatus === '已出库' ||
    receiveStatus === '部分接收'
  ) {
    return '运输中';
  }

  // 4. 已装柜 (已装柜但尚未出库发运)
  if (zhuangGuiDate) {
    return '已装柜';
  }

  return '待发货';
}

/**
 * 权威解析：优先采用已落库的物流状态，非法值回退到计划发货与节点日期推导。
 */
export function resolveInTransitLogisticsStatus(item: Table4InTransitItem): InTransitLogisticsStatus {
  const status = String(item.status ?? '').trim();
  if (isInTransitLogisticsStatus(status)) return status;
  return isPlannedInTransitBatch(item) ? '待发货' : deriveInTransitStatus(item);
}

/**
 * 权威过滤：排除数量为 0 的待发货/未出库幽灵批次。
 */
export function isVisibleInTransitBatch(item: Table4InTransitItem): boolean {
  return !(isPlannedInTransitBatch(item) && getItemDisplayInTransitQty(item) <= 0);
}

/**
 * 从单号中解析出日期字符串 (YYYY-MM-DD)
 * 覆盖：
 * - 8 位连续数字：如 XQ20261102000735 -> 2026-11-02, FHD2026101900025 -> 2026-10-19
 * - 6 位连续数字（20xx年）：如 HJ2411120080 -> 2024-11-12
 */
export function extractDateFromOrderNo(orderNo?: string | null): string {
  if (!orderNo) return '';
  const s = String(orderNo).trim();
  const m8 = s.match(/(20[2-3]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  if (m8) {
    return `${m8[1]}-${m8[2]}-${m8[3]}`;
  }
  const m6 = s.match(/(?:^|[A-Za-z_-])([2-3]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
  if (m6) {
    return `20${m6[1]}-${m6[2]}-${m6[3]}`;
  }
  return '';
}

/**
 * 权威读取：在途批次的最初业务日期 (YYYY-MM-DD)，还原 TMS 最原始单据发生顺序
 * 精简代码：优先只用单号中的最初制单/业务发生日期 (extractDateFromOrderNo)；
 * 仅当单号无日期时，才回退取发运/装柜/出运/预计到货/实际到货等辅助日期。
 */
export function resolveInTransitBatchEffectiveDate(item: Table4InTransitItem): string {
  // 1. 最初业务日期：直接从单号中提取建单/业务初始日期 (YYYY-MM-DD)
  const orderDate = extractDateFromOrderNo(item.orderNo);
  if (orderDate) return orderDate;

  // 2. 兜底：单号无日期时，取发运/出运/装柜/预计到货/到港/实际到货日期
  const fallback =
    item.shipDate ||
    item.chuYunDate ||
    item.zhuangGuiDate ||
    item.estimatedArrivalDate ||
    item.portArrivalDate ||
    item.actualArrivalDate;

  return fallback ? String(fallback).trim().slice(0, 10) : '';
}

/**
 * 权威排序：海外在途批次全量直接按有效业务发生时间倒序排列（最新在最前）
 * 打通所有状态与柜号界限：不后置已到货、不后置待装柜/待发货，纯粹统一按时间流倒序排列
 * 1. 业务发生日期倒序 (DESC: shipDate / chuYunDate / zhuangGuiDate / 单号解析日期)
 *    有日期者绝对排在无有效日期者之前
 * 2. 时间相同时，按单号倒序 (DESC)
 * 3. 单号相同时，按柜号倒序 (DESC)
 */
export function compareInTransitBatches(a: Table4InTransitItem, b: Table4InTransitItem): number {
  const dateA = resolveInTransitBatchEffectiveDate(a);
  const dateB = resolveInTransitBatchEffectiveDate(b);
  if (dateA !== dateB) {
    if (!dateA && dateB) return 1;
    if (dateA && !dateB) return -1;
    return dateB.localeCompare(dateA);
  }

  const orderA = String(a.orderNo || '').trim();
  const orderB = String(b.orderNo || '').trim();
  if (orderA !== orderB) {
    return orderB.localeCompare(orderA);
  }

  const cabA = String(a.cabinetNo || '').trim();
  const cabB = String(b.cabinetNo || '').trim();
  return cabB.localeCompare(cabA);
}

/**
 * 预计到货时间：到站|港时间 + 4天
 */
export function deriveEstimatedArrivalDate(portArrivalDate: string | null | undefined): string | null {
  if (!portArrivalDate) return null;
  const d = new Date(String(portArrivalDate).slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + 4);
  return d.toISOString().slice(0, 10);
}

/**
 * 规范化鞋类生产工艺分类：精准匹配「冷粘」与「注塑」
 */
export function normalizeCraft(
  craftPmc: string | null | undefined,
  category: string | null | undefined,
  spu: string | null | undefined,
): string | null {
  const raw = String(craftPmc || '').trim();
  const cat = String(category || '').trim();
  const s = String(spu || '').trim();

  if (raw === '注塑' || raw === '冷粘') return raw;
  if (raw.includes('注塑') || cat.includes('注塑') || s.startsWith('AST-12')) {
    return '注塑';
  }
  if (raw.includes('冷粘') || cat.includes('冷粘')) {
    return '冷粘';
  }
  if (['赠品', '包材', '配件', '贺卡', '防盗扣'].some((k) => cat.includes(k))) {
    return null;
  }
  if (['德训', '板鞋', '玛丽珍', '阿甘', '老爹', '飞织', '女鞋', '男鞋', '童鞋', '鞋类'].some((k) => cat.includes(k))) {
    return '冷粘';
  }
  return cat.includes('鞋') ? '冷粘' : (raw || null);
}

export type Table5APurchaseSummaryItem = {
  sku: string;
  spu?: string | null;
  inProduction?: number | null;
  passedAwaiting?: number | null;
  productionAwaiting?: number | null;
  factoryOccupied?: number | null;
  factoryUsable?: number | null;
  preDeductedPassed?: number | null;
  preDeductedInTransit?: number | null;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  baseRecordId?: string | null;
  updatedAt?: string | null;
};

export type Table5BPurchaseDetailItem = {
  sku: string;
  purchaseOrderNo?: string | null;
  demandOrderNo?: string | null;
  supplier?: string | null;
  orderDate?: string | null;
  /** 预计出货日期（序号12：承诺货期开始至结束的中间值，字段改名去歧义） */
  estimatedShipmentDate?: string | null;
  /** 兼容别名：承诺交期/原预计到货时间 */
  promisedDate?: string | null;
  demandDate?: string | null;
  /** 实际出货日期（序号13：实际货期-结束，字段改名去歧义） */
  actualShipmentDate?: string | null;
  /** 兼容别名：实际出货时间（旧口径） */
  actualShipmentTime?: string | null;
  /** 兼容别名：原实际到货时间（避免与表4海外到货混淆） */
  actualArrivalDate?: string | null;
  status?: string | null;
  overdueJudgment?: string | null;
  weeklyFeedback?: string | null;
  eventRecord?: string | null;
  preDeductedPassed?: number | null;
  preDeductedInTransit?: number | null;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  baseRecordId?: string | null;
  updatedAt?: string | null;
  /** 货期跟踪表5B原位扩充字段（保留原始值/缺失/无效/负数状态，不静默转0） */
  styleNo?: string | null;
  colorName?: string | null;
  sizeName?: string | null;
  spuImageUrl?: string | null;
  colorImageUrl?: string | null;
  purchaseTypeRaw?: string | null;
  unitRaw?: string | null;
  purchaseQtyRaw?: number | string | null;
  passedQtyRaw?: number | string | null;
  receivedQtyRaw?: number | string | null;
  inTransitQtyRaw?: number | string | null;
  promisedStartDateRaw?: string | null;
  promisedEndDateRaw?: string | null;
  actualStartDateRaw?: string | null;
  actualEndDateRaw?: string | null;
  materialStatusRaw?: string | null;
  /** 扣减后净值：生产中（仅作下游只读展示，禁止覆写 preDeductedInTransit / preDeductedPassed） */
  postDeductedInProduction?: number | null;
  /** 扣减后净值：合格待分配（按 SKU FIFO 扣减占用后） */
  postDeductedPassedAwaiting?: number | null;
  /** 扣减后净值：生产待分配（按 SKU FIFO 扣减占用后） */
  postDeductedProductionAwaiting?: number | null;
  /** 本单扣除的占用库存 */
  deductedOccupiedQty?: number | null;
  /** 本单 FIFO 扣减全量溯源详情（供悬浮窗展示扣前原值与顺延明细） */
  deductionTrace?: PurchasePoolDeductionTrace | null;
};

/**
 * 表5b业务口径唯一真相源：承诺货期开始至结束的中间值（预计出货日期）
 * - 若 start 与 end 均存在且合法，计算二者中位数日期 (YYYY-MM-DD)
 * - 若仅存在一个，直接返回该日期
 * - 均不存在返回 undefined
 */
export function derivePromisedDateMiddle(startRaw?: string | null, endRaw?: string | null): string | undefined {
  const normalize = (v?: string | null) => {
    if (!v) return undefined;
    const s = String(v).trim();
    if (!s || s.startsWith('1899') || s.startsWith('1900')) return undefined;
    const m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (!m) return undefined;
    const [, y, mo, d] = m;
    return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  };

  const dStart = normalize(startRaw);
  const dEnd = normalize(endRaw);

  if (dStart && dEnd) {
    const tStart = new Date(dStart + 'T00:00:00Z').getTime();
    const tEnd = new Date(dEnd + 'T00:00:00Z').getTime();
    if (!isNaN(tStart) && !isNaN(tEnd)) {
      const midTime = Math.round((tStart + tEnd) / 2);
      const midDate = new Date(midTime);
      return midDate.toISOString().slice(0, 10);
    }
    return dEnd || dStart;
  }
  return dEnd || dStart || undefined;
}

export type V3SourceTablesPayload = {
  table1Sku: Table1SkuDetailItem[];
  table2StockSales: Table2LocalStockSalesItem[];
  table4InTransit: Table4InTransitItem[];
  table5aPurchaseSummary: Table5APurchaseSummaryItem[];
  table5bPurchaseDetail?: Table5BPurchaseDetailItem[];
  stylePositioning?: Array<{
    appSku?: string | null;
    sku?: string | null;
    productStatus?: string | null;
  }> | Map<string, string | null>;
  snapshotDate?: string | null;
  sourceSnapshotAt?: string | null;
  isUniform?: boolean;
  uniformityReason?: string | null;
  degradedSources?: Array<{ name: string; dataDate: string }>;
};

export type AssembledDailyInventoryInputRow = {
  sourceId: string;
  skuCode: string;
  appSpu: string;
  color: string | null;
  size: string | null;
  category: string | null;
  pmcCategory: string | null;
  cost: number | null;
  image: string | null;
  firstOrderDate: string | null;
  enabledStatus: string | null;
  productStatus: string | null;
  snapshotDate: string | null;

  // 昨日销量汇总
  salesYesterday: number;
  // 近90天销量汇总
  sales90d: number;

  // 泰国 TH
  thaiSalesYesterday: number;
  thaiSales7d: number;
  thaiSales30d: number;
  thaiSales90d: number;
  thaiAvailableStock: number;
  thaiOverseasInTransit: number;
  thaiTmsInTransit: number;
  thaiPlannedShipmentQty: number;

  // 菲律宾 PH
  philippinesSalesYesterday: number;
  philippinesSales7d: number;
  philippinesSales30d: number;
  philippinesSales90d: number;
  philippinesAvailableStock: number;
  philippinesOverseasInTransit: number;
  philippinesTmsInTransit: number;
  philippinesPlannedShipmentQty: number;

  // 印度尼西亚 ID
  indonesiaSalesYesterday: number;
  indonesiaSales7d: number;
  indonesiaSales30d: number;
  indonesiaSales90d: number;
  indonesiaAvailableStock: number;
  indonesiaOverseasInTransit: number;
  indonesiaTmsInTransit: number;
  indonesiaPlannedShipmentQty: number;

  // 马来西亚 MY
  malaysiaSalesYesterday: number;
  malaysiaSales7d: number;
  malaysiaSales30d: number;
  malaysiaSales90d: number;
  malaysiaAvailableStock: number;
  malaysiaOverseasInTransit: number;
  malaysiaTmsInTransit: number;
  malaysiaPlannedShipmentQty: number;

  // 越南 VN
  vietnamSalesYesterday: number;
  vietnamSales7d: number;
  vietnamSales30d: number;
  vietnamSales90d: number;
  vietnamAvailableStock: number;
  vietnamOverseasInTransit: number;
  vietnamTmsInTransit: number;
  vietnamPlannedShipmentQty: number;

  // 生产在途总量
  totalProductionInTransit: number;

  // 近30天客单价
  price30d?: number | null;
  thaiPrice30d?: number | null;
  philippinesPrice30d?: number | null;
  indonesiaPrice30d?: number | null;
  malaysiaPrice30d?: number | null;
  vietnamPrice30d?: number | null;
};

const normalizeSku = (sku: unknown): string =>
  String(sku || '').trim().toUpperCase();

const numeric = (val: unknown): number => {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
};

const extractCountryCode = (country: unknown): DecisionCountryCode | null => {
  if (!country) return null;
  if (Array.isArray(country)) {
    for (const item of country) {
      const match = normalizeDecisionCountry(item);
      if (match) return match.code;
    }
    return null;
  }
  const match = normalizeDecisionCountry(country);
  return match?.code ?? null;
};

const deriveSpu = (sku: string): string => {
  const idx = sku.indexOf('-');
  return idx > 0 ? sku.substring(0, idx) : sku;
};

export function assembleDailyInventoryV3Inputs(
  payload: V3SourceTablesPayload,
): AssembledDailyInventoryInputRow[] {
  const {
    table1Sku = [],
    table2StockSales = [],
    table4InTransit = [],
    table5aPurchaseSummary = [],
    stylePositioning,
    snapshotDate = null,
  } = payload;

  // 1. 索引 表2: 本地库存销量 (SKU -> CountryCode -> { localStock, sales7d, sales30d, sales90d })
  type StockSalesBucket = {
    localStock: number;
    overseasInTransit: number;
    salesYesterday: number;
    sales7d: number;
    sales30d: number;
    sales90d: number;
    price30d: number;
  };
  const stockSalesMap = new Map<string, Map<DecisionCountryCode, StockSalesBucket>>();

  for (const item of table2StockSales) {
    const sku = normalizeSku(item.sku);
    if (!sku) continue;
    const countryCode = extractCountryCode(item.country);
    if (!countryCode) continue;

    let countryMap = stockSalesMap.get(sku);
    if (!countryMap) {
      countryMap = new Map();
      stockSalesMap.set(sku, countryMap);
    }

    const current: StockSalesBucket = countryMap.get(countryCode) || {
      localStock: 0,
      overseasInTransit: 0,
      salesYesterday: 0,
      sales7d: 0,
      sales30d: 0,
      sales90d: 0,
      price30d: 0,
    };

    current.localStock += numeric(item.localStock);
    current.overseasInTransit += numeric(item.overseasInTransit);
    current.salesYesterday += numeric(item.salesYesterday);
    current.sales7d += numeric(item.sales7d);
    current.sales30d += numeric(item.sales30d);
    current.sales90d += numeric(item.sales90d);
    const p30 = numeric(item.price30d);
    if (p30 > 0) {
      current.price30d = p30;
    }
    countryMap.set(countryCode, current);
  }

  // 2. 索引 表4: 海外在途明细汇总 (SKU -> CountryCode -> { tmsInTransit, plannedShipmentQty })
  // 业务公式：总海外在途 = tms在途 + 已计划发货
  const inTransitMap = new Map<string, Map<DecisionCountryCode, { tmsInTransit: number; plannedShipmentQty: number }>>();

  for (const item of table4InTransit) {
    const sku = normalizeSku(item.sku);
    if (!sku) continue;
    const countryCode = extractCountryCode(item.country);
    if (!countryCode) continue;

    let countryMap = inTransitMap.get(sku);
    if (!countryMap) {
      countryMap = new Map();
      inTransitMap.set(sku, countryMap);
    }

    const current = countryMap.get(countryCode) || { tmsInTransit: 0, plannedShipmentQty: 0 };
    // tms在途优先取显式 tmsInTransit，如为空则取 inTransitQty
    const tmsQty = item.tmsInTransit !== undefined && item.tmsInTransit !== null
      ? numeric(item.tmsInTransit)
      : numeric(item.inTransitQty);
    const plannedQty = numeric(item.plannedShipmentQty);

    countryMap.set(countryCode, {
      tmsInTransit: current.tmsInTransit + tmsQty,
      plannedShipmentQty: current.plannedShipmentQty + plannedQty,
    });
  }

  // 3. 索引 表5A: 采购生产在途 (SKU -> totalProductionInTransit)
  // 遵循用户拍板决策：先用「生产待分配数」（productionAwaiting）
  const productionMap = new Map<string, number>();

  for (const item of table5aPurchaseSummary) {
    const sku = normalizeSku(item.sku);
    if (!sku) continue;

    const current = productionMap.get(sku) || 0;
    // 优先取 productionAwaiting；若为空则兜底 passedAwaiting 或 inProduction
    const awaitingQty = item.productionAwaiting !== undefined && item.productionAwaiting !== null
      ? numeric(item.productionAwaiting)
      : (numeric(item.passedAwaiting) + numeric(item.inProduction));

    productionMap.set(sku, current + awaitingQty);
  }

  // 业务解耦与真相源收敛：建立款式定位表 SKU -> productStatus 映射（商品状态以款式定位表为唯一真相源）
  const hasStylePositioning = stylePositioning !== undefined && stylePositioning !== null;
  const locationStatusMap = new Map<string, string | null>();
  if (hasStylePositioning) {
    if (stylePositioning instanceof Map) {
      for (const [k, v] of stylePositioning.entries()) {
        const s = normalizeSku(k);
        if (s) {
          const raw = String(v || '').trim();
          locationStatusMap.set(s, raw === '停售' ? '停售' : null);
        }
      }
    } else if (Array.isArray(stylePositioning)) {
      for (const loc of stylePositioning) {
        const rawSku = loc.appSku ?? loc.sku ?? '';
        const s = normalizeSku(rawSku);
        if (s) {
          const raw = String(loc.productStatus || '').trim();
          locationStatusMap.set(s, raw === '停售' ? '停售' : null);
        }
      }
    }
  }

  const resolveProductStatus = (sku: string, fallbackStatus?: string | null): string | null => {
    if (hasStylePositioning) {
      const normalized = normalizeSku(sku);
      return locationStatusMap.get(normalized) ?? null;
    }
    return fallbackStatus ?? null;
  };

  // 4. 以表1为主档构建 SKU Universe (全量覆盖)
  const skuUniverse = new Map<string, Table1SkuDetailItem>();

  for (const item of table1Sku) {
    const sku = normalizeSku(item.sku);
    if (!sku) continue;
    if (!skuUniverse.has(sku)) {
      skuUniverse.set(sku, {
        ...item,
        productStatus: resolveProductStatus(sku, item.productStatus),
      });
    }
  }

  // 兜底：若表2/4/5A 出现表1未收录的 SKU，自动补充进 Universe
  const ensureSku = (sku: string) => {
    if (!skuUniverse.has(sku)) {
      const spu = deriveSpu(sku);
      const isLaunchStyle = /^AST-12/i.test(spu) || /^AST-12/i.test(sku);
      const derivedColor = resolveSkuColor(null, sku, spu);
      skuUniverse.set(sku, {
        sku,
        spu,
        color: derivedColor !== '默认色' ? derivedColor : null,
        size: null,
        category: null,
        craftPmc: null,
        cost: null,
        image: null,
        firstOrderDate: null,
        // 非 OpsGrid 原生主档 SKU：启用状态保持为 null
        enabledStatus: isLaunchStyle ? '启用' : null,
        // 商品状态：以款式定位表为唯一真相源，仅保留停售，在售严格留空
        productStatus: resolveProductStatus(sku, null),
        snapshotDate,
        baseRecordId: null,
      });
    }
  };

  for (const sku of stockSalesMap.keys()) ensureSku(sku);
  for (const sku of inTransitMap.keys()) ensureSku(sku);
  for (const sku of productionMap.keys()) ensureSku(sku);

  // 5. 组装宽行 AssembledDailyInventoryInputRow
  const assembledRows: AssembledDailyInventoryInputRow[] = [];

  for (const [sku, baseInfo] of skuUniverse.entries()) {
    const countrySales = stockSalesMap.get(sku);
    const countryInTransit = inTransitMap.get(sku);

    const getCountryMetrics = (code: DecisionCountryCode) => {
      const sales = countrySales?.get(code);
      const inTransitSummary = countryInTransit?.get(code) || { tmsInTransit: 0, plannedShipmentQty: 0 };
      // 海外在途公式：总海外在途 = tms在途 (干线物流) + 已计划发货 (待出库)
      const computedOverseasInTransit = inTransitSummary.tmsInTransit + inTransitSummary.plannedShipmentQty;
      // 表4聚合为第一真相源；若表4完全无记录但表2有历史值，保底引用表2
      const finalOverseasInTransit = computedOverseasInTransit > 0
        ? computedOverseasInTransit
        : numeric(sales?.overseasInTransit);

      return {
        available: sales?.localStock || 0,
        salesYesterday: sales?.salesYesterday || 0,
        sales7d: sales?.sales7d || 0,
        sales30d: sales?.sales30d || 0,
        sales90d: sales?.sales90d || 0,
        price30d: sales?.price30d || 0,
        inTransit: finalOverseasInTransit,
        tmsInTransit: inTransitSummary.tmsInTransit,
        plannedShipmentQty: inTransitSummary.plannedShipmentQty,
      };
    };

    const th = getCountryMetrics('TH');
    const ph = getCountryMetrics('PH');
    const id = getCountryMetrics('ID');
    const my = getCountryMetrics('MY');
    const vn = getCountryMetrics('VN');

    const totalSalesYesterday = th.salesYesterday + ph.salesYesterday + id.salesYesterday + my.salesYesterday + vn.salesYesterday;
    const totalSales90d = th.sales90d + ph.sales90d + id.sales90d + my.sales90d + vn.sales90d;
    const totalSales30d = th.sales30d + ph.sales30d + id.sales30d + my.sales30d + vn.sales30d;
    let totalPrice30d = 0;
    if (totalSales30d > 0) {
      const totalAmt =
        th.sales30d * th.price30d +
        ph.sales30d * ph.price30d +
        id.sales30d * id.price30d +
        my.sales30d * my.price30d +
        vn.sales30d * vn.price30d;
      totalPrice30d = Number((totalAmt / totalSales30d).toFixed(2));
    } else {
      const activePrices = [th.price30d, ph.price30d, id.price30d, my.price30d, vn.price30d].filter((p) => p > 0);
      if (activePrices.length > 0) {
        totalPrice30d = Number((activePrices.reduce((a, b) => a + b, 0) / activePrices.length).toFixed(2));
      }
    }
    const totalProduction = productionMap.get(sku) || 0;

    const resolvedColor = resolveSkuColor(baseInfo.color, baseInfo.sku, baseInfo.spu);
    assembledRows.push({
      sourceId: baseInfo.baseRecordId || sku,
      skuCode: baseInfo.sku,
      appSpu: baseInfo.spu || deriveSpu(baseInfo.sku),
      color: resolvedColor !== '默认色' ? resolvedColor : (baseInfo.color ?? null),
      size: baseInfo.size ?? null,
      category: baseInfo.category ?? null,
      pmcCategory: normalizeCraft(baseInfo.craftPmc, baseInfo.category, baseInfo.spu),
      cost: baseInfo.cost !== undefined && baseInfo.cost !== null ? numeric(baseInfo.cost) : null,
      image: baseInfo.image ?? null,
      firstOrderDate: baseInfo.firstOrderDate ?? null,
      enabledStatus: baseInfo.enabledStatus ?? null,
      productStatus: baseInfo.productStatus ?? null,
      snapshotDate: baseInfo.snapshotDate || snapshotDate || null,

      salesYesterday: totalSalesYesterday,
      sales90d: totalSales90d,

      thaiSalesYesterday: th.salesYesterday,
      thaiSales7d: th.sales7d,
      thaiSales30d: th.sales30d,
      thaiSales90d: th.sales90d,
      thaiAvailableStock: th.available,
      thaiOverseasInTransit: th.inTransit,
      thaiTmsInTransit: th.tmsInTransit,
      thaiPlannedShipmentQty: th.plannedShipmentQty,

      philippinesSalesYesterday: ph.salesYesterday,
      philippinesSales7d: ph.sales7d,
      philippinesSales30d: ph.sales30d,
      philippinesSales90d: ph.sales90d,
      philippinesAvailableStock: ph.available,
      philippinesOverseasInTransit: ph.inTransit,
      philippinesTmsInTransit: ph.tmsInTransit,
      philippinesPlannedShipmentQty: ph.plannedShipmentQty,

      indonesiaSalesYesterday: id.salesYesterday,
      indonesiaSales7d: id.sales7d,
      indonesiaSales30d: id.sales30d,
      indonesiaSales90d: id.sales90d,
      indonesiaAvailableStock: id.available,
      indonesiaOverseasInTransit: id.inTransit,
      indonesiaTmsInTransit: id.tmsInTransit,
      indonesiaPlannedShipmentQty: id.plannedShipmentQty,

      malaysiaSalesYesterday: my.salesYesterday,
      malaysiaSales7d: my.sales7d,
      malaysiaSales30d: my.sales30d,
      malaysiaSales90d: my.sales90d,
      malaysiaAvailableStock: my.available,
      malaysiaOverseasInTransit: my.inTransit,
      malaysiaTmsInTransit: my.tmsInTransit,
      malaysiaPlannedShipmentQty: my.plannedShipmentQty,

      vietnamSalesYesterday: vn.salesYesterday,
      vietnamSales7d: vn.sales7d,
      vietnamSales30d: vn.sales30d,
      vietnamSales90d: vn.sales90d,
      vietnamAvailableStock: vn.available,
      vietnamOverseasInTransit: vn.inTransit,
      vietnamTmsInTransit: vn.tmsInTransit,
      vietnamPlannedShipmentQty: vn.plannedShipmentQty,

      totalProductionInTransit: totalProduction,
      price30d: totalPrice30d > 0 ? totalPrice30d : null,
      thaiPrice30d: th.price30d > 0 ? th.price30d : null,
      philippinesPrice30d: ph.price30d > 0 ? ph.price30d : null,
      indonesiaPrice30d: id.price30d > 0 ? id.price30d : null,
      malaysiaPrice30d: my.price30d > 0 ? my.price30d : null,
      vietnamPrice30d: vn.price30d > 0 ? vn.price30d : null,
    });
  }

  // 按 SKU 升序排序
  assembledRows.sort((a, b) => a.skuCode.localeCompare(b.skuCode));

  return assembledRows;
}
