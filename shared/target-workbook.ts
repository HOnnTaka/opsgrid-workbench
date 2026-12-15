import type { Item } from './api.interface';
import { INVENTORY_SCOPE_FIELDS, type InventoryScope } from './daily-inventory-fields';
import { toShanghaiDateString } from './inventory-sales-batch';
import {
  computeRelativeTargetFactors,
  extendTargetFactorsWithMonthlyArchives,
  MONTHLY_SALES_SITE_CODE,
  type MonthlySales30dPayload,
} from './monthly-sales-archive';

export const TARGET_SITES = ['菲律宾', '印度尼西亚', '泰国', '马来西亚', '越南'] as const;
export type TargetSite = typeof TARGET_SITES[number];

// 四国月度增长率_最新_20261112.xlsx · ② 累计指数_基准2026-08（按当月相对指数归一化，越南初始基准指数为 1.0）
export const TARGET_FACTOR_VERSION = '2026-11-12-relative-v2';
const FACTOR_SOURCE = '五国月度增长率 2026-11-12 · 累计指数（基准 2026-08，越南初始 1.0）';
export const TARGET_SITE_SCOPE: Readonly<Record<TargetSite, InventoryScope>> = {
  菲律宾: 'philippines', 印度尼西亚: 'indonesia', 泰国: 'thai', 马来西亚: 'malaysia', 越南: 'vietnam',
};
const factorRows: [string, number, number, number, number][] = [
  // 月份、菲律宾、印尼、泰国、马来西亚
  ['2026-08', 1, 1, 1, 1],
  ['2026-09', 0.8603, 0.9836, 1.0468, 1.0202],
  ['2026-10', 0.909251, 0.939436, 1.096523, 1.036115],
  ['2026-11', 1.207849, 0.996084, 1.145976, 0.874688],
  ['2026-12', 2.639271, 1.035529, 1.564716, 0.889908],
  ['2027-01', 1.072336, 0.757179, 1.249269, 0.609765],
  ['2027-02', 0.638469, 0.759905, 1.130963, 0.548606],
  ['2027-03', 0.793744, 1.058396, 1.02895, 0.635121],
  ['2027-04', 0.746993, 0.978487, 0.875843, 0.588376],
  ['2027-05', 0.976768, 0.773298, 1.053288, 0.882564],
  ['2027-06', 0.966805, 1.111075, 1.051919, 0.615323],
  ['2027-07', 1.002093, 1.238737, 1.0414, 0.71476],
  ['2027-08', 0.809791, 1.282093, 0.978083, 0.771797],
];

export type TargetSalesPeriod = { sales7d: number | null; sales30d: number | null };
export type TargetWorkbookPreviousAggregate = {
  spu: string;
  country: TargetSite;
  sales7d: number | null;
  sales30d: number | null;
};
export type TargetWorkbookSalesRow = {
  spu: string;
  country: TargetSite;
  current: TargetSalesPeriod;
  previous: TargetSalesPeriod | null;
  forecast: Record<string, number | null>;
};
export type TargetWorkbookActualArchiveMeta = {
  snapshotDate: string;
  sourceSnapshotVersion: string;
};
export type TargetWorkbookSales = {
  snapshotVersion: string;
  snapshotDate: string | null;
  anchorMonth: string;
  actualArchives?: Record<string, TargetWorkbookActualArchiveMeta>;
  previousDate: string | null;
  previousStatus: 'ready' | 'missing' | 'unavailable';
  factorVersion: string;
  factorSource: string;
  factors: Record<string, Record<TargetSite, number>>;
  rows: TargetWorkbookSalesRow[];
};

export const targetWorkbookRowKey = (spu: string, country: string) => `${spu.trim().toUpperCase()}|${country}`;

export type TargetQuarter = { index: number; label: string; months: string[] };

export function targetQuarterIndex(month: string): number {
  const match = /^(\d{4})-(0[1-9]|1[0-2])(?:$|-)/.exec(month);
  return match ? Number(match[1]) * 4 + Math.floor((Number(match[2]) - 1) / 3) : NaN;
}

export function defaultTargetQuarterRange(now = new Date()): [number, number] {
  const current = targetQuarterIndex(toShanghaiDateString(now));
  return [current, current + 2];
}

export function targetQuarters(start: number, end: number): TargetQuarter[] {
  return Array.from({ length: end - start + 1 }, (_, offset) => {
    const index = start + offset;
    const year = Math.floor(index / 4);
    const quarter = index % 4;
    return {
      index,
      label: `${year} Q${quarter + 1}`,
      months: Array.from({ length: 3 }, (_, m) => `${year}-${String(quarter * 3 + m + 1).padStart(2, '0')}`),
    };
  });
}

export function targetQuarterTotals(targets: (number | null)[], forecasts: (number | null)[], price: number | null) {
  const sum = (values: (number | null)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);
  const target = targets.some((value) => value !== null) ? sum(targets) : null;
  const covered = forecasts.filter((value) => value !== null).length;
  const forecast = covered === 3 ? sum(forecasts) : null;
  return {
    target, forecast, covered,
    ratio: target !== null && forecast !== null && forecast > 0 ? target / forecast : null,
    gmv: target !== null && price !== null ? target * price : null,
  };
}

export function targetDeviation(value: number | null, forecast: number | null, tier: string, country: TargetSite) {
  if (value === null || forecast === null) return null;
  const tolerance = tier === 'T1' ? 15 : tier === 'T0' ? (TARGET_SITES.slice(0, 2).some((site) => site === country) ? 25 : 20) : 10;
  if (value * 100 > forecast * (100 + tolerance)) return 'above';
  if (value * 100 < forecast * (100 - tolerance)) return 'below';
  return null;
}

export function targetSalesDeviation(current: number | null, previous: number | null) {
  if (current === null || previous === null || previous <= 0) return null;
  return current * 100 >= previous * 120 ? 'above' : current * 100 <= previous * 80 ? 'below' : null;
}

const factors: TargetWorkbookSales['factors'] = {};
for (const [month, ph, id, th, my] of factorRows) {
  factors[month] = { 菲律宾: ph, 印度尼西亚: id, 泰国: th, 马来西亚: my, 越南: 1 };
}

function salesValue(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function sumComplete(total: number | null, value: number | null) {
  return total === null || value === null ? null : total + value;
}

function aggregateTargetSales(items: readonly Item[]) {
  const map = new Map<string, { spu: string; country: TargetSite; sales: TargetSalesPeriod }>();
  for (const item of items) {
    const cells = item?.cells;
    if (!cells) continue;
    const spu = String(cells.appSpu || String(cells.spuCode || '').split('-')[0] || '').trim();
    if (!spu) continue;
    for (const country of TARGET_SITES) {
      const fields = INVENTORY_SCOPE_FIELDS[TARGET_SITE_SCOPE[country]];
      const key = targetWorkbookRowKey(spu, country);
      let row = map.get(key);
      if (!row) {
        row = { spu, country, sales: { sales7d: 0, sales30d: 0 } };
        map.set(key, row);
      }
      row.sales.sales7d = sumComplete(row.sales.sales7d, salesValue(cells[fields.sales7d]));
      row.sales.sales30d = sumComplete(row.sales.sales30d, salesValue(cells[fields.sales30d]));
    }
  }
  return map;
}

const ARCHIVE_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function aggregatePastMonthArchives(
  monthlyArchives: readonly MonthlySales30dPayload[] | undefined,
  anchorMonth: string,
): {
  actualArchives: Record<string, TargetWorkbookActualArchiveMeta>;
  actualSalesByMonth: Map<string, Map<string, number>>;
  actualRowMeta: Map<string, { spu: string; country: TargetSite }>;
} {
  const actualArchives: Record<string, TargetWorkbookActualArchiveMeta> = {};
  const actualSalesByMonth = new Map<string, Map<string, number>>();
  const actualRowMeta = new Map<string, { spu: string; country: TargetSite }>();
  if (!monthlyArchives?.length) {
    return { actualArchives, actualSalesByMonth, actualRowMeta };
  }

  const selectedByMonth = new Map<string, MonthlySales30dPayload>();
  for (const archive of monthlyArchives) {
    if (!archive || !ARCHIVE_MONTH_RE.test(archive.month) || !Array.isArray(archive.items)) continue;
    if (archive.month >= anchorMonth) continue;
    const prev = selectedByMonth.get(archive.month);
    if (
      !prev ||
      archive.snapshotDate > prev.snapshotDate ||
      (archive.snapshotDate === prev.snapshotDate &&
        String(archive.sourceGeneratedAt || '') >= String(prev.sourceGeneratedAt || ''))
    ) {
      selectedByMonth.set(archive.month, archive);
    }
  }

  for (const [month, archive] of selectedByMonth) {
    actualArchives[month] = {
      snapshotDate: archive.snapshotDate,
      sourceSnapshotVersion: archive.sourceSnapshotVersion,
    };
    const monthMap = new Map<string, number>();
    for (const item of archive.items) {
      const spu = String(item?.spu || String(item?.sku || '').split('-')[0] || '').trim();
      if (!spu) continue;
      for (const country of TARGET_SITES) {
        const code = MONTHLY_SALES_SITE_CODE[country];
        const value = salesValue(item.sales30d?.[code]);
        if (value === null) continue;
        const key = targetWorkbookRowKey(spu, country);
        if (!actualRowMeta.has(key)) {
          actualRowMeta.set(key, { spu, country });
        }
        monthMap.set(key, (monthMap.get(key) ?? 0) + value);
      }
    }
    for (const [key, total] of monthMap) {
      monthMap.set(key, Math.round(total));
    }
    actualSalesByMonth.set(month, monthMap);
  }

  return { actualArchives, actualSalesByMonth, actualRowMeta };
}

/** 按当前快照物品与上期对比数据构建四国目标工作表销量与预测读模型。 */
export function buildTargetWorkbookSales(
  snapshotVersion: string,
  snapshotDate: string | null,
  currentItems: readonly Item[],
  previous:
    | { date: string; items: readonly Item[] }
    | { date: string; aggregates: readonly TargetWorkbookPreviousAggregate[] }
    | 'unavailable'
    | null,
  monthlyArchives?: readonly MonthlySales30dPayload[],
): TargetWorkbookSales {
  const previousRows =
    previous && previous !== 'unavailable'
      ? 'aggregates' in previous
        ? new Map(
            previous.aggregates.map((entry) => [
              targetWorkbookRowKey(entry.spu, entry.country),
              {
                spu: entry.spu,
                country: entry.country,
                sales: { sales7d: entry.sales7d, sales30d: entry.sales30d },
              },
            ]),
          )
        : aggregateTargetSales(previous.items)
      : null;
  const anchorMonth =
    snapshotDate &&
    /^\d{4}-(0[1-9]|1[0-2])/.test(snapshotDate) &&
    snapshotDate.slice(0, 10) > '1970-01-01'
      ? snapshotDate.slice(0, 7)
      : toShanghaiDateString().slice(0, 7);
  const extended = monthlyArchives?.length
    ? extendTargetFactorsWithMonthlyArchives(factors, monthlyArchives, { sealedBeforeMonth: anchorMonth })
    : null;
  const baseResolvedFactors = extended && extended.extendedMonths.length > 0 ? extended.factors : factors;
  const relativeFactors = computeRelativeTargetFactors(baseResolvedFactors, anchorMonth);
  const resolvedFactors = relativeFactors ?? baseResolvedFactors;
  const resolvedMonths = Object.keys(resolvedFactors).sort();
  const { actualArchives, actualSalesByMonth, actualRowMeta } = aggregatePastMonthArchives(monthlyArchives, anchorMonth);
  const allMonths = Array.from(new Set([...resolvedMonths, ...Object.keys(actualArchives)])).sort();
  const lastExtendedMonth = extended?.extendedMonths[extended.extendedMonths.length - 1];
  const baseSource = relativeFactors
    ? `五国月度增长率 2026-11-12 · 当月相对指数（基准 ${anchorMonth} = 1.0，由 2026-08 累计指数归一化，越南初始 1.0）`
    : FACTOR_SOURCE;
  const resolvedSource = lastExtendedMonth
    ? `${baseSource}（已按月度30D自动延续至 ${lastExtendedMonth}）`
    : baseSource;
  const mergedRows = aggregateTargetSales(currentItems);
  for (const [key, meta] of actualRowMeta) {
    if (!mergedRows.has(key)) {
      mergedRows.set(key, {
        spu: meta.spu,
        country: meta.country,
        sales: { sales7d: null, sales30d: null },
      });
    }
  }
  return {
    snapshotVersion,
    snapshotDate,
    anchorMonth,
    actualArchives,
    factors: resolvedFactors,
    previousDate: previous && previous !== 'unavailable' ? previous.date : null,
    previousStatus: previous === 'unavailable' ? 'unavailable' : previous ? 'ready' : 'missing',
    factorVersion: TARGET_FACTOR_VERSION,
    factorSource: resolvedSource,
    rows: Array.from(mergedRows, ([key, { spu, country, sales }]) => ({
      spu,
      country,
      current: sales,
      previous: previousRows?.get(key)?.sales ?? null,
      forecast: Object.fromEntries(allMonths.map((month) => {
        if (month < anchorMonth) {
          return [month, actualSalesByMonth.get(month)?.get(key) ?? null];
        }
        const factor = resolvedFactors[month]?.[country];
        return [
          month,
          sales.sales30d === null || factor === undefined ? null : Math.round(sales.sales30d * factor),
        ];
      })),
    })),
  };
}
