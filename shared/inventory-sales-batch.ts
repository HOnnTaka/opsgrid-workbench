/**
 * 每日库销决策引擎 - 销量批次与跨期比较共享契约
 * 统一收敛上海自然日计算、国家×款色销量模型、±20% 基线比较算法及幂等批次结果结构。
 */

export type SalesBatchPositioning = 'retained' | 'new' | 'none' | 'obsolete';

export interface SalesBatchItem {
  country: string;
  spu: string;
  color: string;
  sales30d: number;
  sales90d?: number | null;
  positioning?: SalesBatchPositioning | null;
}

export type SalesComparisonStatus =
  | 'first_seen'      // 首次出现（历史无基线或当前款色首次动销）
  | 'baseline_zero'   // 上次基线为 0，本次动销
  | 'normal'          // 变动在 ±20% 容忍度以内
  | 'anomaly_up'      // 严格超过 +20% 激增
  | 'anomaly_down';   // 严格超过 -20% 骤降

export interface SalesBatchComparisonItem {
  country: string;
  spu: string;
  color: string;
  currentSales30d: number;
  currentSales90d?: number | null;
  positioning?: SalesBatchPositioning | null;
  baselineSales30d: number | null;
  baselineSales90d?: number | null;
  deltaRatio: number | null; // (current - baseline) / baseline
  baselineDate?: string | null; // 上次对比基准日期（形如 YYYY-MM-DD）
  isAnomaly: boolean;        // 严格超过 ±20%
  status: SalesComparisonStatus;
  needsReview: boolean;      // 需人工复核（异动、首次或基线0）
}

export interface RecordSuccessfulSalesBatchInput {
  batchId: string;
  businessDate: string; // YYYY-MM-DD (业务数据日期)
  completedAt?: Date | string;
  items: SalesBatchItem[];
  actorId?: string | null;
}

export interface SalesBatchRecordPayload {
  isOutdatedBatch?: boolean;
  batchId: string;
  businessDate: string;
  archiveDate: string; // YYYY-MM-DD (Asia/Shanghai 自然日)
  completedAt: string;
  previousBatchId: string | null;
  items: SalesBatchItem[];
  comparison: SalesBatchComparisonItem[];
  totalItems: number;
  anomalyCount: number;
  firstSeenCount: number;
}

export interface RecordSuccessfulSalesBatchResult {
  businessDate?: string;
  isOutdatedBatch?: boolean;
  batchId: string;
  archiveDate: string;
  previousBatchId: string | null;
  isReplay: boolean;
  comparison: SalesBatchComparisonItem[];
  anomalyCount: number;
  firstSeenCount: number;
  totalItems: number;
}

/**
 * 获取 Asia/Shanghai 时区的自然日日期字符串 (YYYY-MM-DD)
 */
export function toShanghaiDateString(date: Date | string | number = new Date()): string {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * 国家标准化与键生成：确保国家、款号、颜色大小写与空格规整
 */
export function canonicalSalesBatchKey(country: string, spu: string, color: string): string {
  const normCountry = String(country || '').trim().toUpperCase();
  const normSpu = String(spu || '').trim().toUpperCase();
  const normColor = String(color || '').trim();
  return `${normCountry}:${normSpu}:${normColor}`;
}

export function calculateSalesChangeRatio(currentSales: number, baselineSales: number): number | null {
  if (!Number.isFinite(currentSales) || currentSales < 0 || !Number.isFinite(baselineSales) || baselineSales <= 0) return null;
  return (currentSales - baselineSales) / baselineSales;
}

/**
 * 严格按照 Q3 业务口径执行跨批次销量比较：
 * 1. 国家×款色聚合近 30 天销量，并附带 90 天销量与定位信息；
 * 2. 对比上次成功销量数据批次基线；
 * 3. 基线缺失或为 0 时：不用虚构百分比，标出首次/新增动销并标记待复核；
 * 4. 基线为正时：严格超过 ±20%（|delta| > 0.2）才标记为异动；正好 ±20% 属于正常边界不标记；
 * 5. 稳定排序返回，确保输出幂等一致。
 */
export function compareSalesBatchWithBaseline(
  currentItems: SalesBatchItem[],
  baselineItems: SalesBatchItem[] | null | undefined,
): {
  comparison: SalesBatchComparisonItem[];
  anomalyCount: number;
  firstSeenCount: number;
} {
  const baselineMap = new Map<string, SalesBatchItem>();
  if (Array.isArray(baselineItems)) {
    for (const item of baselineItems) {
      if (!item) continue;
      const key = canonicalSalesBatchKey(item.country, item.spu, item.color);
      baselineMap.set(key, item);
    }
  }

  const hasBaselineHistory = Boolean(Array.isArray(baselineItems) && baselineItems.length > 0);
  const comparison: SalesBatchComparisonItem[] = [];
  let anomalyCount = 0;
  let firstSeenCount = 0;

  for (const item of currentItems) {
    if (!item) continue;
    const country = String(item.country || '').trim();
    const spu = String(item.spu || '').trim();
    const color = String(item.color || '').trim();
    const currentSales = Number(item.sales30d);
    const validCurrent = isNaN(currentSales) ? 0 : currentSales;
    const currentSales90d = item.sales90d != null && !isNaN(Number(item.sales90d)) ? Number(item.sales90d) : null;
    const positioning = item.positioning || null;

    const key = canonicalSalesBatchKey(country, spu, color);
    const hasRecordInBaseline = baselineMap.has(key);
    const baselineItem = hasRecordInBaseline ? baselineMap.get(key)! : null;
    const baselineVal = baselineItem ? Number(baselineItem.sales30d) : null;
    const baselineSales90d = baselineItem?.sales90d != null ? Number(baselineItem.sales90d) : null;

    if (!hasBaselineHistory || !hasRecordInBaseline) {
      // 首次出现
      firstSeenCount += 1;
      comparison.push({
        country,
        spu,
        color,
        currentSales30d: validCurrent,
        currentSales90d,
        positioning,
        baselineSales30d: null,
        baselineSales90d: null,
        deltaRatio: null,
        isAnomaly: false,
        status: 'first_seen',
        needsReview: true,
      });
      continue;
    }

    if (baselineVal === 0 || baselineVal === null) {
      // 基线为 0
      comparison.push({
        country,
        spu,
        color,
        currentSales30d: validCurrent,
        currentSales90d,
        positioning,
        baselineSales30d: 0,
        baselineSales90d,
        deltaRatio: null,
        isAnomaly: false,
        status: 'baseline_zero',
        needsReview: validCurrent > 0,
      });
      continue;
    }

    // 基线 > 0，计算相对比例 (本次 - 上次) / 上次
    const rawDelta = calculateSalesChangeRatio(validCurrent, baselineVal) ?? 0;

    // 严格使用未舍入的原始 rawDelta 进行 ±20% 异动判断，严防四舍五入丢弃微小越界 (如 20.00001%)
    let isAnomaly = false;
    let status: SalesComparisonStatus = 'normal';
    let needsReview = false;

    // 严格超过 ±20% (即 rawDelta > 0.2 或 rawDelta < -0.2；恰好 0.2 或 -0.2 属于容忍度边界不算超过)
    if (rawDelta > 0.2) {
      isAnomaly = true;
      status = 'anomaly_up';
      needsReview = true;
      anomalyCount += 1;
    } else if (rawDelta < -0.2) {
      isAnomaly = true;
      status = 'anomaly_down';
      needsReview = true;
      anomalyCount += 1;
    }

    // 仅用于展示与外部契约存储时进行舍入
    const deltaRatio = Math.round(rawDelta * 1000000) / 1000000;

    comparison.push({
      country,
      spu,
      color,
      currentSales30d: validCurrent,
      currentSales90d,
      positioning,
      baselineSales30d: baselineVal,
      baselineSales90d,
      deltaRatio,
      isAnomaly,
      status,
      needsReview,
    });
  }

  // 稳定排序：按国家、款号、颜色字典序升序
  comparison.sort((a, b) => {
    const cDiff = a.country.localeCompare(b.country, 'zh-CN');
    if (cDiff !== 0) return cDiff;
    const sDiff = a.spu.localeCompare(b.spu, 'zh-CN');
    if (sDiff !== 0) return sDiff;
    return a.color.localeCompare(b.color, 'zh-CN');
  });

  return {
    comparison,
    anomalyCount,
    firstSeenCount,
  };
}
