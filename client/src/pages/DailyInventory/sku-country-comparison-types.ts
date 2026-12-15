import { tStatic } from '@/i18n';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  aggregateFourCountryReplenishmentWideCells,
  readFourCountryProductionAllocation,
  readFourCountryUnallocatedPool,
  resolveV9CellDecision,
  type V9CellDecision,
} from '@shared/four-country-replenishment-wide-fields';
import { isReplenishmentV9Country } from '@shared/replenishment-v9';
import { normalizeDecisionCountry } from '@shared/daily-inventory-v2';
import type { CountryScope, Item } from './types';

export const COMPARISON_COUNTRIES = [
  { scope: 'summary' as CountryScope, label: '汇总', code: 'ALL', shortLabel: '总' },
  { scope: 'thai' as CountryScope, label: '泰国', code: 'TH', shortLabel: '泰' },
  { scope: 'philippines' as CountryScope, label: '菲律宾', code: 'PH', shortLabel: '菲' },
  { scope: 'indonesia' as CountryScope, label: '印尼', code: 'ID', shortLabel: '印' },
  { scope: 'malaysia' as CountryScope, label: '马来西亚', code: 'MY', shortLabel: '马' },
  { scope: 'vietnam' as CountryScope, label: '越南', code: 'VN', shortLabel: '越' },
] as const;

export type ComparisonCountryScope = (typeof COMPARISON_COUNTRIES)[number]['scope'];

/**
 * 标准化产品定位文本（如 保留、淘汰、无、T0、T1、T2、新品、礼品等）；若无数据来源则返回 '-'
 */
export function normalizeProductPosition(raw: unknown): string {
  if (raw === undefined || raw === null) return '-';
  const str = String(raw).trim();
  if (
    !str ||
    str === '-' ||
    str === 'NONE' ||
    str === 'null' ||
    str === 'undefined'
    || ['未找到', '未标注', '未定位', '无', '—'].includes(str)
  ) {
    return '-';
  }
  return str;
}

export type PositionTone = 'focus' | 'normal' | 'warning' | 'danger' | 'neutral' | 'none';

export type PositionTierKey =
  | 't0'
  | 't1'
  | 't2'
  | 'new'
  | 'gift'
  | 'eliminated'
  | 'mixed'
  | 'other'
  | 'none';

export function getPositionTierKey(pos: string): PositionTierKey {
  if (normalizeProductPosition(pos) === '-') return 'none';
  if (pos.includes('/')) return 'mixed';
  if (/^t0$/i.test(pos) || pos.includes('T0') || pos.includes('大爆款') || pos.includes('爆款') || pos.includes('核心')) return 't0';
  if (/^t1$/i.test(pos) || pos.includes('T1') || pos.includes('关键款') || pos.includes('畅销') || pos.includes('主推')) return 't1';
  if (/^t2$/i.test(pos) || pos.includes('T2') || pos.includes('保留款') || pos.includes('平销') || pos.includes('保留')) return 't2';
  if (pos.includes('新品') || pos.includes('测款')) return 'new';
  if (pos.includes('礼品') || pos.includes('赠品')) return 'gift';
  if (pos.includes('淘汰') || pos.includes('清仓') || pos.includes('停产') || pos.includes('下架')) return 'eliminated';
  return 'other';
}

export function getPositionTone(pos: string): PositionTone {
  if (normalizeProductPosition(pos) === '-') return 'none';
  if (
    pos.includes('主推') ||
    pos.includes('爆款') ||
    pos.includes('核心') ||
    pos.includes('畅销') ||
    pos.includes('T0') ||
    pos.includes('保留')
  ) {
    return 'focus';
  }
  if (
    pos.includes('淘汰') ||
    pos.includes('清仓') ||
    pos.includes('停产')
  ) {
    return 'danger';
  }
  if (
    pos.includes('滞销') ||
    pos.includes('预警') ||
    pos.includes('观察')
  ) {
    return 'warning';
  }
  if (
    pos.includes('普通') ||
    pos.includes('常规') ||
    pos.includes('平销') ||
    pos.includes('T1') ||
    pos.includes('新品') ||
    pos.includes('礼品')
  ) {
    return 'normal';
  }
  if (pos.includes('T2') || pos === '无') {
    return 'neutral';
  }
  return 'neutral';
}

export type SingleCountryMetrics = {
  scope: CountryScope;
  label: string;
  code: string;
  shortLabel: string;
  position: string;
  positionRaw: string;
  spuPosition?: string;
  skuPosition?: string;
  available: number;
  overseasTransit: number;
  productionTransit: number;
  allocatedProduction: number | null;
  unallocatedPool: number | null;
  totalInventory: number;
  salesYesterday: number;
  sales30d: number;
  sales7d: number;
  dailySales: number;
  availableRatio: number;
  stockoutDate: string;
  order: number;
  status: string;
  v9Ready?: boolean;
  v9ShortStatus?: string;
  v9StatusRank?: number;
  v9Warnings?: string[];
  v9ShippingCoverageDays?: number | null;
  v9FullCoverageDays?: number | null;
};

const formatV9StockoutDate = (v9: V9CellDecision): string => {
  if (v9.currentStockout) return tStatic('已缺货', 'Out of Stock');
  if (v9.firstStockoutDate) return v9.firstStockoutDate;
  if (v9.riskStatus === 'ELIMINATED') return tStatic('已淘汰', 'Discontinued');
  if (v9.riskStatus === 'HOLD') return tStatic('特殊封存', 'Special Hold');
  if (v9.riskStatus === 'NO_SALES') return tStatic('无销量', 'No Sales');
  if (v9.riskStatus === 'UNCLASSIFIED') return tStatic('无定位', 'Unclassified');
  return tStatic('不断货', 'No Stockout');
};

const num = (item: Item, key?: string): number => {
  if (!key) return 0;
  const v = Number(item.cells[key]);
  return Number.isFinite(v) ? v : 0;
};

const str = (item: Item, key?: string): string => {
  if (!key) return '';
  return String(item.cells[key] || '').trim();
};

const sumStrictOptionalNumbers = (values: readonly (number | null)[]): number | null => {
  if (values.length === 0) return null;
  let total = 0;
  for (const val of values) {
    if (val === null || !Number.isFinite(val)) return null;
    total += val;
  }
  return total;
};

/**
 * 提取单 SKU 的 5 国 + 汇总完整指标
 */
export function extractSkuComparisonMetrics(item: Item): Record<CountryScope, SingleCountryMetrics> {
  const result = {} as Record<CountryScope, SingleCountryMetrics>;

  COMPARISON_COUNTRIES.forEach(({ scope, label, code, shortLabel }) => {
    const fields = INVENTORY_SCOPE_FIELDS[scope];
    const available = num(item, fields?.available);
    const overseasTransit = num(item, fields?.overseasTransit);
    const productionTransit = num(item, fields?.productionTransit);
    const totalInventory = num(item, fields?.totalInventory);
    const countrySalesYesterdayAliases =
      scope === 'thai' ? ['thaiSalesYesterday', 'thailandSalesYesterday']
      : scope === 'philippines' ? ['philippinesSalesYesterday', 'phSalesYesterday']
      : scope === 'indonesia' ? ['idSalesYesterday', 'indonesiaSalesYesterday']
      : scope === 'malaysia' ? ['malaysiaSalesYesterday', 'mySalesYesterday']
      : scope === 'vietnam' ? ['vietnamSalesYesterday', 'vnSalesYesterday']
      : [];
    const salesYesterday = num(item, fields?.salesYesterday) || countrySalesYesterdayAliases.reduce((acc, k) => acc || num(item, k), 0);
    const sales30d = num(item, fields?.sales30d);
    const sales7d = num(item, fields?.sales7d);
    const v9 = resolveV9CellDecision(item.cells, scope);
    const useV9 = v9.supported && v9.ready;
    const dailySales = useV9 ? v9.realDaily : num(item, fields?.dailySales);
    const availableRatio = sales30d > 0 ? +(available / sales30d).toFixed(2) : 0;
    const stockoutDate = useV9
      ? formatV9StockoutDate(v9)
      : str(item, fields?.stockoutDate) || '-';
    const order = useV9 ? v9.orderQuantity : num(item, fields?.reorderQuantity);
    const status = useV9 ? v9.primaryStatus : str(item, fields?.inventoryStatus) || '未标注';

    const spuPositionKey =
      scope === 'thai'
        ? 'thaiSpuPosition'
        : scope === 'philippines'
          ? 'philippinesSpuPosition'
          : scope === 'indonesia'
            ? 'idSpuPosition'
            : scope === 'malaysia'
              ? 'malaysiaSpuPosition'
              : scope === 'vietnam'
                ? 'vietnamSpuPosition'
                : undefined;
    const skuPositionKey =
      scope === 'thai'
        ? 'thaiSkuPosition'
        : scope === 'philippines'
          ? 'philippinesSkuPosition'
          : scope === 'indonesia'
            ? 'idSkuPosition'
            : scope === 'malaysia'
              ? 'malaysiaSkuPosition'
              : scope === 'vietnam'
                ? 'vietnamSkuPosition'
                : undefined;

    const spuPosition = spuPositionKey ? str(item, spuPositionKey) : '';
    const skuPosition = skuPositionKey ? str(item, skuPositionKey) : '';
    const positionRaw =
      str(item, fields?.productPosition) || skuPosition || spuPosition;
    const position = normalizeProductPosition(
      skuPosition || positionRaw || spuPosition,
    );

    const countryCode = normalizeDecisionCountry(scope)?.code;
    const v9Alloc =
      countryCode && isReplenishmentV9Country(countryCode)
        ? readFourCountryProductionAllocation(item.cells, countryCode)
        : null;
    const allocatedProduction: number | null =
      scope === 'vietnam' || scope === 'summary' ? null : v9Alloc;

    result[scope] = {
      scope,
      label,
      code,
      shortLabel,
      position,
      positionRaw,
      spuPosition,
      skuPosition,
      available,
      overseasTransit,
      productionTransit,
      allocatedProduction,
      unallocatedPool: null,
      totalInventory,
      salesYesterday,
      sales30d,
      sales7d,
      dailySales,
      availableRatio,
      stockoutDate,
      order,
      status,
      v9Ready: useV9,
      v9ShortStatus: useV9 ? v9.shortStatus : undefined,
      v9StatusRank: useV9 ? v9.statusRank : undefined,
      v9Warnings: useV9 ? v9.warnings : undefined,
      v9ShippingCoverageDays: useV9 ? v9.shippingCoverageDays : undefined,
      v9FullCoverageDays: useV9 ? v9.fullCoverageDays : undefined,
    };
  });

  if (result.summary) {
    const fourCountrySum = readFourCountryProductionAllocation(item.cells);
    const rawPool = readFourCountryUnallocatedPool(item.cells);
    result.summary.allocatedProduction = fourCountrySum;
    result.summary.unallocatedPool =
      rawPool !== null
        ? rawPool
        : fourCountrySum !== null
          ? Math.max(0, result.summary.productionTransit - fourCountrySum)
          : null;
  }

  return result;
}

export type ColorCountryMetrics = {
  scope: CountryScope;
  label: string;
  code: string;
  shortLabel: string;
  position: string;
  available: number;
  overseasTransit: number;
  productionTransit: number;
  allocatedProduction: number | null;
  unallocatedPool: number | null;
  totalInventory: number;
  salesYesterday: number;
  sales30d: number;
  sales7d: number;
  dailySales: number;
  availableRatio: number;
  stockoutDate?: string;
  order: number;
  statusSummary: string;
  v9Ready?: boolean;
  v9ShortStatus?: string;
  v9StatusRank?: number;
  v9Warnings?: string[];
  v9ShippingCoverageDays?: number | null;
  v9FullCoverageDays?: number | null;
};

/**
 * 提取颜色组 (ColorGroup) 的 5 国聚合指标
 */
export function extractColorComparisonMetrics(
  colorSkus: Item[],
): Record<CountryScope, ColorCountryMetrics> {
  const result = {} as Record<CountryScope, ColorCountryMetrics>;
  const aggregatedWideCells = aggregateFourCountryReplenishmentWideCells(
    colorSkus.map((item) => item.cells ?? {}),
  );

  COMPARISON_COUNTRIES.forEach(({ scope, label, code, shortLabel }) => {
    const fields = INVENTORY_SCOPE_FIELDS[scope];
    let available = 0;
    let overseasTransit = 0;
    let productionTransit = 0;
    let totalInventory = 0;
    let salesYesterday = 0;
    let sales30d = 0;
    let sales7d = 0;
    let dailySales = 0;
    let order = 0;
    const posSet = new Set<string>();

    colorSkus.forEach((item) => {
      const countrySalesYesterdayAliases =
        scope === 'thai' ? ['thaiSalesYesterday', 'thailandSalesYesterday']
        : scope === 'philippines' ? ['philippinesSalesYesterday', 'phSalesYesterday']
        : scope === 'indonesia' ? ['idSalesYesterday', 'indonesiaSalesYesterday']
        : scope === 'malaysia' ? ['malaysiaSalesYesterday', 'mySalesYesterday']
        : scope === 'vietnam' ? ['vietnamSalesYesterday', 'vnSalesYesterday']
        : [];
      available += num(item, fields?.available);
      overseasTransit += num(item, fields?.overseasTransit);
      productionTransit += num(item, fields?.productionTransit);
      totalInventory += num(item, fields?.totalInventory);
      salesYesterday += num(item, fields?.salesYesterday) || countrySalesYesterdayAliases.reduce((acc, k) => acc || num(item, k), 0);
      sales30d += num(item, fields?.sales30d);
      sales7d += num(item, fields?.sales7d);
      dailySales += num(item, fields?.dailySales);
      order += num(item, fields?.reorderQuantity);

      const pos = normalizeProductPosition(str(item, fields?.productPosition));
      if (pos !== '-') {
        posSet.add(pos);
      }
    });

    const posList = Array.from(posSet);
    const position = posList.length === 0 ? '-' : posList.join('/');
    const availableRatio = sales30d > 0 ? +(available / sales30d).toFixed(2) : 0;
    const v9 = resolveV9CellDecision(aggregatedWideCells, scope);
    const useV9 = v9.supported && v9.ready;

    const countryCode = normalizeDecisionCountry(scope)?.code;
    const allocatedProduction: number | null =
      scope === 'vietnam' || scope === 'summary' || !countryCode || !isReplenishmentV9Country(countryCode)
        ? null
        : sumStrictOptionalNumbers(
            colorSkus.map((it) => readFourCountryProductionAllocation(it.cells, countryCode)),
          );

    result[scope] = {
      scope,
      label,
      code,
      shortLabel,
      position,
      available,
      overseasTransit,
      productionTransit,
      allocatedProduction,
      unallocatedPool: null,
      totalInventory,
      salesYesterday,
      sales30d,
      sales7d,
      dailySales: useV9 ? v9.realDaily : dailySales,
      availableRatio,
      stockoutDate: useV9 ? formatV9StockoutDate(v9) : undefined,
      order: useV9 ? v9.orderQuantity : order,
      statusSummary: useV9 ? v9.shortStatus : (order > 0 ? '需返单' : '平稳'),
      v9Ready: useV9,
      v9ShortStatus: useV9 ? v9.shortStatus : undefined,
      v9StatusRank: useV9 ? v9.statusRank : undefined,
      v9Warnings: useV9 ? v9.warnings : undefined,
      v9ShippingCoverageDays: useV9 ? v9.shippingCoverageDays : undefined,
      v9FullCoverageDays: useV9 ? v9.fullCoverageDays : undefined,
    };
  });

  if (result.summary) {
    const fourCountrySum = sumStrictOptionalNumbers([
      result.thai?.allocatedProduction ?? null,
      result.philippines?.allocatedProduction ?? null,
      result.indonesia?.allocatedProduction ?? null,
      result.malaysia?.allocatedProduction ?? null,
    ]);
    const rawAggPool = sumStrictOptionalNumbers(
      colorSkus.map((it) => readFourCountryUnallocatedPool(it.cells)),
    );
    result.summary.allocatedProduction = fourCountrySum;
    result.summary.unallocatedPool =
      rawAggPool !== null
        ? rawAggPool
        : fourCountrySum !== null
          ? Math.max(0, result.summary.productionTransit - fourCountrySum)
          : null;
  }

  return result;
}
