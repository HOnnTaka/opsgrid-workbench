import type { Item } from './api.interface';
import { INVENTORY_SCOPE_FIELDS, type InventoryScope } from './daily-inventory-fields';

export const MONTHLY_SALES_30D_RECORD_KIND = 'monthly_sales_30d' as const;
export const MONTHLY_SALES_30D_VERSION_PREFIX = 'monthly-sales:' as const;

export const CORE_MONTHLY_SALES_SITES = ['菲律宾', '印度尼西亚', '泰国', '马来西亚'] as const;
export const MONTHLY_SALES_SITES = ['菲律宾', '印度尼西亚', '泰国', '马来西亚', '越南'] as const;
export type MonthlySalesSite = typeof MONTHLY_SALES_SITES[number];
export type MonthlySalesSiteCode = 'PH' | 'ID' | 'TH' | 'MY' | 'VN';

export const MONTHLY_SALES_SITE_CODE: Readonly<Record<MonthlySalesSite, MonthlySalesSiteCode>> = {
  菲律宾: 'PH',
  印度尼西亚: 'ID',
  泰国: 'TH',
  马来西亚: 'MY',
  越南: 'VN',
};

const MONTHLY_SALES_SITE_SCOPE: Readonly<Record<MonthlySalesSite, InventoryScope>> = {
  菲律宾: 'philippines',
  印度尼西亚: 'indonesia',
  泰国: 'thai',
  马来西亚: 'malaysia',
  越南: 'vietnam',
};

export interface MonthlySales30dItem {
  sku: string;
  spu: string;
  factoryStock: number;
  sales30d: Record<MonthlySalesSiteCode, number | null>;
}

export interface MonthlySales30dPayload {
  schemaVersion: 1;
  month: string; // YYYY-MM
  snapshotDate: string; // YYYY-MM-DD
  sourceSnapshotVersion: string;
  sourceGeneratedAt: string;
  skuCount: number;
  spuCount: number;
  siteTotals30d: Record<MonthlySalesSite, number>;
  items: MonthlySales30dItem[];
}

export interface MonthlySales30dSummary {
  version: string;
  schemaVersion: 1;
  month: string;
  snapshotDate: string;
  sourceSnapshotVersion: string;
  sourceGeneratedAt: string;
  skuCount: number;
  spuCount: number;
  siteTotals30d: Record<MonthlySalesSite, number>;
  sealed?: boolean;
}

export interface MonthlyCcaliberSiteMom {
  pairedSkuCount: number;
  prevTotal: number;
  currTotal: number;
  momRate: number | null;
}

export interface MonthlyCcaliberMomResult {
  prevMonth: string;
  currMonth: string;
  prevSnapshotDate: string;
  currSnapshotDate: string;
  sites: Record<MonthlySalesSite, MonthlyCcaliberSiteMom>;
}

export interface MonthlySalesArchiveOverview {
  recordKind: typeof MONTHLY_SALES_30D_RECORD_KIND;
  retentionPolicy: 'permanent';
  months: MonthlySales30dSummary[];
  momPairs: MonthlyCcaliberMomResult[];
}

export interface ExtendedTargetFactorsResult {
  factors: Record<string, Record<MonthlySalesSite, number>>;
  extendedMonths: string[];
  derivedMomByMonth: Record<string, MonthlyCcaliberMomResult>;
}

const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function normalizeYearMonth(value: string): string {
  const trimmed = String(value || '').trim().slice(0, 7);
  if (!YEAR_MONTH_RE.test(trimmed)) {
    throw new Error(`无效的归档月份格式：${value}（预期 YYYY-MM）`);
  }
  return trimmed;
}

export function normalizeArchiveDate(value: string): string {
  const trimmed = String(value || '').trim().slice(0, 10);
  if (!DATE_RE.test(trimmed)) {
    throw new Error(`无效的快照业务日期格式：${value}（预期 YYYY-MM-DD）`);
  }
  return trimmed;
}

export function monthlySalesArchiveVersion(month: string): string {
  return `${MONTHLY_SALES_30D_VERSION_PREFIX}${normalizeYearMonth(month)}`;
}

export function shiftYearMonth(month: string, deltaMonths: number): string {
  const match = YEAR_MONTH_RE.exec(normalizeYearMonth(month));
  if (!match) throw new Error(`无效的月份：${month}`);
  const total = Number(match[1]) * 12 + (Number(match[2]) - 1) + deltaMonths;
  const year = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function mergeSalesValue(prev: number | null, next: number | null): number | null {
  if (prev === null) return next;
  if (next === null) return prev;
  return prev + next;
}

/**
 * 从快照 sheet.items 提取轻量化 SKU×站点 月度 30D 销量归档载荷。
 * 按 SKU 稳定排序并去重，确保同输入生成确定性校验和。
 */
export function extractMonthlySales30dPayload(
  items: readonly Item[],
  meta: {
    snapshotDate: string;
    sourceSnapshotVersion: string;
    sourceGeneratedAt: string;
  },
): MonthlySales30dPayload {
  const snapshotDate = normalizeArchiveDate(meta.snapshotDate);
  const month = snapshotDate.slice(0, 7);
  const bySku = new Map<string, MonthlySales30dItem>();

  for (const item of items) {
    const cells = item?.cells;
    if (!cells || typeof cells !== 'object') continue;
    const rawSku = String(cells.skuCode || '').trim();
    if (!rawSku) continue;
    const skuKey = rawSku.toUpperCase();
    const rawSpu = String(
      cells.appSpu || String(cells.spuCode || '').split('-')[0] || rawSku.split('-')[0] || '',
    ).trim();
    const factoryStock = parseNonNegativeNumber(cells.productionInTransit) ?? 0;

    let entry = bySku.get(skuKey);
    if (!entry) {
      entry = {
        sku: rawSku,
        spu: rawSpu,
        factoryStock,
        sales30d: { PH: null, ID: null, TH: null, MY: null, VN: null },
      };
      bySku.set(skuKey, entry);
    } else {
      entry.factoryStock += factoryStock;
      if (!entry.spu && rawSpu) entry.spu = rawSpu;
    }

    for (const site of MONTHLY_SALES_SITES) {
      const code = MONTHLY_SALES_SITE_CODE[site];
      const field = INVENTORY_SCOPE_FIELDS[MONTHLY_SALES_SITE_SCOPE[site]].sales30d;
      const value = parseNonNegativeNumber(cells[field]);
      entry.sales30d[code] = mergeSalesValue(entry.sales30d[code], value);
    }
  }

  const sortedItems = Array.from(bySku.values()).sort((a, b) => {
    const ka = a.sku.toUpperCase();
    const kb = b.sku.toUpperCase();
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const spuSet = new Set<string>();
  const siteTotals30d: Record<MonthlySalesSite, number> = {
    菲律宾: 0,
    印度尼西亚: 0,
    泰国: 0,
    马来西亚: 0,
    越南: 0,
  };

  for (const row of sortedItems) {
    if (row.spu) spuSet.add(row.spu.toUpperCase());
    for (const site of MONTHLY_SALES_SITES) {
      const val = row.sales30d[MONTHLY_SALES_SITE_CODE[site]];
      if (val !== null && val !== undefined) siteTotals30d[site] += val;
    }
  }

  return {
    schemaVersion: 1,
    month,
    snapshotDate,
    sourceSnapshotVersion: String(meta.sourceSnapshotVersion || '').trim(),
    sourceGeneratedAt: String(meta.sourceGeneratedAt || '').trim(),
    skuCount: sortedItems.length,
    spuCount: spuSet.size,
    siteTotals30d,
    items: sortedItems,
  };
}

export function hasValidMonthlySales30d(payload: MonthlySales30dPayload | null | undefined): boolean {
  if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) return false;
  return MONTHLY_SALES_SITES.some((site) => Number(payload.siteTotals30d?.[site] ?? 0) > 0);
}

export function toMonthlySales30dSummary(
  payload: MonthlySales30dPayload,
  sealedBeforeMonth?: string,
): MonthlySales30dSummary {
  const siteTotals30d: Record<MonthlySalesSite, number> = {
    菲律宾: Number(payload.siteTotals30d?.['菲律宾'] ?? 0),
    印度尼西亚: Number(payload.siteTotals30d?.['印度尼西亚'] ?? 0),
    泰国: Number(payload.siteTotals30d?.['泰国'] ?? 0),
    马来西亚: Number(payload.siteTotals30d?.['马来西亚'] ?? 0),
    越南: Number(payload.siteTotals30d?.['越南'] ?? 0),
  };
  const summary: MonthlySales30dSummary = {
    version: monthlySalesArchiveVersion(payload.month),
    schemaVersion: payload.schemaVersion,
    month: payload.month,
    snapshotDate: payload.snapshotDate,
    sourceSnapshotVersion: payload.sourceSnapshotVersion,
    sourceGeneratedAt: payload.sourceGeneratedAt,
    skuCount: payload.skuCount,
    spuCount: payload.spuCount,
    siteTotals30d,
  };
  if (sealedBeforeMonth) {
    summary.sealed = payload.month < normalizeYearMonth(sealedBeforeMonth);
  }
  return summary;
}

/**
 * C 同口径 LFL 月环比：
 * 只取相邻两月在该站点 30d 销量均 > 0 的同一批 SKU，计算 Σ本月销量 ÷ Σ上月销量 − 1。
 */
export function computeMonthlyCcaliberMom(
  prev: MonthlySales30dPayload,
  curr: MonthlySales30dPayload,
  options?: { eligibleSpus?: ReadonlySet<string> },
): MonthlyCcaliberMomResult {
  const eligible = options?.eligibleSpus
    ? new Set(Array.from(options.eligibleSpus, (spu) => spu.trim().toUpperCase()).filter(Boolean))
    : null;

  const prevBySku = new Map<string, MonthlySales30dItem>();
  for (const row of prev.items) {
    if (eligible && !eligible.has(row.spu.trim().toUpperCase())) continue;
    prevBySku.set(row.sku.trim().toUpperCase(), row);
  }

  const sites = {} as Record<MonthlySalesSite, MonthlyCcaliberSiteMom>;
  for (const site of MONTHLY_SALES_SITES) {
    sites[site] = { pairedSkuCount: 0, prevTotal: 0, currTotal: 0, momRate: null };
  }

  for (const currRow of curr.items) {
    if (eligible && !eligible.has(currRow.spu.trim().toUpperCase())) continue;
    const prevRow = prevBySku.get(currRow.sku.trim().toUpperCase());
    if (!prevRow) continue;

    for (const site of MONTHLY_SALES_SITES) {
      const code = MONTHLY_SALES_SITE_CODE[site];
      const prevSales = prevRow.sales30d?.[code] ?? null;
      const currSales = currRow.sales30d?.[code] ?? null;
      if (prevSales !== null && currSales !== null && prevSales > 0 && currSales > 0) {
        const bucket = sites[site];
        bucket.pairedSkuCount += 1;
        bucket.prevTotal += prevSales;
        bucket.currTotal += currSales;
      }
    }
  }

  for (const site of MONTHLY_SALES_SITES) {
    const bucket = sites[site];
    bucket.momRate =
      bucket.pairedSkuCount > 0 && bucket.prevTotal > 0
        ? Number((bucket.currTotal / bucket.prevTotal - 1).toFixed(6))
        : null;
  }

  return {
    prevMonth: prev.month,
    currMonth: curr.month,
    prevSnapshotDate: prev.snapshotDate,
    currSnapshotDate: curr.snapshotDate,
    sites,
  };
}

/**
 * 基于已归档的月度 30D 销量，从内置累计指数最后一个月往后逐月衔接去年同月 C 口径月环比。
 * 规则：
 * - 若传入 sealedBeforeMonth（如当前自然月 '2026-11'），仅采用已跨月封存的归档（month < sealedBeforeMonth），
 *   避免未封存的当月滚动快照提前外推导致明年同月系数抖动；
 * - 目标月 M 的月环比取去年相邻两月 (M - 13) -> (M - 12) 的 C 口径结果；
 * - 任一站点缺失配对数据或连乘下溢归零时停止向后外推，避免虚构增长系数。
 */
export function extendTargetFactorsWithMonthlyArchives(
  baseFactors: Readonly<Record<string, Readonly<Record<MonthlySalesSite, number>>>>,
  archives: readonly MonthlySales30dPayload[],
  options?: { eligibleSpus?: ReadonlySet<string>; maxMonths?: number; sealedBeforeMonth?: string },
): ExtendedTargetFactorsResult {
  const factors: Record<string, Record<MonthlySalesSite, number>> = {};
  for (const [month, siteMap] of Object.entries(baseFactors)) {
    factors[month] = { ...siteMap };
  }

  const extendedMonths: string[] = [];
  const derivedMomByMonth: Record<string, MonthlyCcaliberMomResult> = {};
  const existingMonths = Object.keys(factors).sort();
  if (!existingMonths.length || !archives.length) {
    return { factors, extendedMonths, derivedMomByMonth };
  }

  const sealedCutoff = options?.sealedBeforeMonth
    ? normalizeYearMonth(options.sealedBeforeMonth)
    : null;
  const archiveByMonth = new Map<string, MonthlySales30dPayload>();
  for (const archive of archives) {
    if (!archive?.month || !Array.isArray(archive.items)) continue;
    if (sealedCutoff && archive.month >= sealedCutoff) continue;
    const prev = archiveByMonth.get(archive.month);
    if (!prev || archive.snapshotDate >= prev.snapshotDate) {
      archiveByMonth.set(archive.month, archive);
    }
  }

  const maxMonths = Math.max(0, options?.maxMonths ?? 24);
  let cursor = existingMonths[existingMonths.length - 1];

  for (let step = 0; step < maxMonths; step += 1) {
    const targetMonth = shiftYearMonth(cursor, 1);
    const lyPrev = archiveByMonth.get(shiftYearMonth(targetMonth, -13));
    const lyCurr = archiveByMonth.get(shiftYearMonth(targetMonth, -12));
    if (!lyPrev || !lyCurr) break;

    const mom = computeMonthlyCcaliberMom(lyPrev, lyCurr, options);
    const coreSitesReady = CORE_MONTHLY_SALES_SITES.every((site) => {
      const rate = mom.sites[site].momRate;
      return rate !== null && Number.isFinite(rate) && rate > -1;
    });
    if (!coreSitesReady) break;

    const prevFactorRow = factors[cursor];
    const nextFactorRow = {} as Record<MonthlySalesSite, number>;
    let positiveAll = true;
    for (const site of MONTHLY_SALES_SITES) {
      const prevFactor = Number.isFinite(prevFactorRow[site]) && prevFactorRow[site] > 0 ? prevFactorRow[site] : 1;
      const rate = mom.sites[site].momRate;
      const nextVal = rate !== null && Number.isFinite(rate) && rate > -1
        ? Number((prevFactor * (1 + rate)).toFixed(6))
        : (site === '越南' ? prevFactor : NaN);
      if (!Number.isFinite(nextVal) || nextVal <= 0) {
        positiveAll = false;
        break;
      }
      nextFactorRow[site] = nextVal;
    }
    if (!positiveAll) break;

    factors[targetMonth] = nextFactorRow;
    extendedMonths.push(targetMonth);
    derivedMomByMonth[targetMonth] = mom;
    cursor = targetMonth;
  }

  return { factors, extendedMonths, derivedMomByMonth };
}

/**
 * 方式 A 相对指数折算工具：以指定基准月为 1.0，返回各目标月相对该基准月的倍率。
 */
export function computeRelativeTargetFactors(
  factors: Readonly<Record<string, Readonly<Record<MonthlySalesSite, number>>>>,
  baseMonth: string,
): Record<string, Record<MonthlySalesSite, number>> | null {
  const base = factors[normalizeYearMonth(baseMonth)];
  if (!base) return null;
  if (CORE_MONTHLY_SALES_SITES.some((site) => !Number.isFinite(base[site]) || base[site] <= 0)) {
    return null;
  }
  const result: Record<string, Record<MonthlySalesSite, number>> = {};
  for (const [month, row] of Object.entries(factors)) {
    const relative = {} as Record<MonthlySalesSite, number>;
    for (const site of MONTHLY_SALES_SITES) {
      const baseVal = Number.isFinite(base[site]) && base[site] > 0 ? base[site] : 1;
      const rowVal = Number.isFinite(row[site]) && row[site] > 0 ? row[site] : 1;
      relative[site] = Number((rowVal / baseVal).toFixed(6));
    }
    result[month] = relative;
  }
  return result;
}
