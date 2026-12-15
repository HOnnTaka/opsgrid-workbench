import { resolveV9WideCoverageRisk } from '@shared/four-country-replenishment-wide-fields';
import { getActiveLocale, translateCountryScope, tStatic, type AppLocale } from '@/i18n';
import type { Column, Item } from '../types';
import {
  classifyRawColumn,
  isEmptyCellValue,
  isNumericColumnKind,
  parseFiniteNumber,
  type FieldScope,
  type RawColumnKind,
} from './raw-data-schema';

export type RawSortPresetId =
  | 'smart'
  | 'replenish'
  | 'hotSales'
  | 'stockoutRisk'
  | 'styleCatalog';

export type RawQuickFilterId = 'all' | 'needOrder' | 'hasRisk' | 'hasSales';

export interface RawSortRule {
  colId: string;
  sort: 'asc' | 'desc';
}

export interface RawSortPresetOption {
  id: RawSortPresetId;
  label: string;
  description: string;
}

export const RAW_SORT_PRESETS: ReadonlyArray<RawSortPresetOption> = [
  {
    id: 'smart',
    get label() {
      return tStatic('智能推荐', 'Smart Recommend');
    },
    get description() {
      return tStatic(
        '依据当前数据特征与视图切面自动匹配最佳排序',
        'Automatically match the best sort order for the current view',
      );
    },
  },
  {
    id: 'replenish',
    get label() {
      return tStatic('急需补货优先', 'Replenish Priority');
    },
    get description() {
      return tStatic(
        '建议下单量与动作预警优先置顶',
        'Pin suggested order quantities and action alerts to top',
      );
    },
  },
  {
    id: 'hotSales',
    get label() {
      return tStatic('热销排行优先', 'Top Sellers');
    },
    get description() {
      return tStatic(
        '按近 30 天销量及近 7 天销量降序',
        'Sort by 30D sales and 7D sales descending',
      );
    },
  },
  {
    id: 'stockoutRisk',
    get label() {
      return tStatic('断货风险优先', 'Stockout Risk');
    },
    get description() {
      return tStatic(
        '按当前缺货、操作预警与最近缺货日排序',
        'Sort by active stockouts, action alerts, and earliest stockout date',
      );
    },
  },
  {
    id: 'styleCatalog',
    get label() {
      return tStatic('款色码归类', 'Style Catalog');
    },
    get description() {
      return tStatic(
        '按 SPU → 颜色 → 尺码升序整理目录',
        'Group ascending by SPU -> Color -> Size',
      );
    },
  },
];

const SCOPE_FIELD_MAP: Record<
  FieldScope,
  {
    countryName: string;
    sales30d: string;
    sales7d: string;
    totalStock: string;
    availableStock: string;
    orderQty?: string;
    warnings?: string;
    stockout?: string;
    firstStockoutDate?: string;
    shippingCoverage?: string;
    realDaily?: string;
  }
> = {
  summary: {
    countryName: '全站',
    sales30d: 'sales30d',
    sales7d: 'sales7d',
    totalStock: 'totalInventory',
    availableStock: 'totalAvailableStock',
    orderQty: 'q8THOrderQuantity',
    warnings: 'q8THWarnings',
    stockout: 'q8THCurrentStockout',
    firstStockoutDate: 'q8THFirstStockoutDate',
    shippingCoverage: 'q8THShippingCoverageDays',
    realDaily: 'q8THRealDaily',
  },
  all: {
    countryName: '全站',
    sales30d: 'sales30d',
    sales7d: 'sales7d',
    totalStock: 'totalInventory',
    availableStock: 'totalAvailableStock',
    orderQty: 'q8THOrderQuantity',
    warnings: 'q8THWarnings',
    stockout: 'q8THCurrentStockout',
    firstStockoutDate: 'q8THFirstStockoutDate',
    shippingCoverage: 'q8THShippingCoverageDays',
    realDaily: 'q8THRealDaily',
  },
  thailand: {
    countryName: '泰国',
    sales30d: 'thailand30dSale',
    sales7d: 'thailand7dSale',
    totalStock: 'thaiTotalStock',
    availableStock: 'thaiAvailableStock',
    orderQty: 'q8THOrderQuantity',
    warnings: 'q8THWarnings',
    stockout: 'q8THCurrentStockout',
    firstStockoutDate: 'q8THFirstStockoutDate',
    shippingCoverage: 'q8THShippingCoverageDays',
    realDaily: 'q8THRealDaily',
  },
  philippines: {
    countryName: '菲律宾',
    sales30d: 'philippines30dSales',
    sales7d: 'philippines7dSales',
    totalStock: 'phTotalStock',
    availableStock: 'philippinesAvailableStock',
    orderQty: 'q8PHOrderQuantity',
    warnings: 'q8PHWarnings',
    stockout: 'q8PHCurrentStockout',
    firstStockoutDate: 'q8PHFirstStockoutDate',
    shippingCoverage: 'q8PHShippingCoverageDays',
    realDaily: 'q8PHRealDaily',
  },
  indonesia: {
    countryName: '印尼',
    sales30d: 'id30dSalesVolume',
    sales7d: 'id7dSalesVolume',
    totalStock: 'idnTotalStock',
    availableStock: 'idAvailableStock',
    orderQty: 'q8IDOrderQuantity',
    warnings: 'q8IDWarnings',
    stockout: 'q8IDCurrentStockout',
    firstStockoutDate: 'q8IDFirstStockoutDate',
    shippingCoverage: 'q8IDShippingCoverageDays',
    realDaily: 'q8IDRealDaily',
  },
  malaysia: {
    countryName: '马来',
    sales30d: 'malaysia30dSales',
    sales7d: 'malaysia7dSales',
    totalStock: 'malaysiaTotalInventory',
    availableStock: 'malaysiaAvailableStock',
    orderQty: 'q8MYOrderQuantity',
    warnings: 'q8MYWarnings',
    stockout: 'q8MYCurrentStockout',
    firstStockoutDate: 'q8MYFirstStockoutDate',
    shippingCoverage: 'q8MYShippingCoverageDays',
    realDaily: 'q8MYRealDaily',
  },
  vietnam: {
    countryName: '越南',
    sales30d: 'vietnam30dSales',
    sales7d: 'vietnam7dSales',
    totalStock: 'vietnamTotalInventory',
    availableStock: 'vietnamAvailableStock',
  },
};

const ALL_FOUR_COUNTRY_ORDER_KEYS = [
  'q8THOrderQuantity',
  'q8PHOrderQuantity',
  'q8IDOrderQuantity',
  'q8MYOrderQuantity',
] as const;

const ALL_FOUR_COUNTRY_WARNING_KEYS = [
  'q8THWarnings',
  'q8PHWarnings',
  'q8IDWarnings',
  'q8MYWarnings',
] as const;

const ALL_FOUR_COUNTRY_STOCKOUT_KEYS = [
  'q8THCurrentStockout',
  'q8PHCurrentStockout',
  'q8IDCurrentStockout',
  'q8MYCurrentStockout',
] as const;

const ALL_FOUR_COUNTRY_PKG_STATUS_KEYS = [
  'q8THPackageStatus',
  'q8PHPackageStatus',
  'q8IDPackageStatus',
  'q8MYPackageStatus',
] as const;

function hasPositiveValue(item: Item, key: string): boolean {
  const num = parseFiniteNumber(item.cells?.[key]);
  return num !== null && num > 0;
}

function hasWarningOrStockout(item: Item, scope: FieldScope): boolean {
  const cells = item.cells || {};
  const meta = SCOPE_FIELD_MAP[scope];
  if (scope !== 'summary' && scope !== 'all') {
    if (meta.warnings && !isEmptyCellValue(cells[meta.warnings])) return true;
    if (
      meta.stockout &&
      String(cells[meta.stockout] || '').trim().startsWith('是')
    ) {
      return true;
    }
    return false;
  }
  for (const key of ALL_FOUR_COUNTRY_WARNING_KEYS) {
    if (!isEmptyCellValue(cells[key])) return true;
  }
  for (const key of ALL_FOUR_COUNTRY_STOCKOUT_KEYS) {
    if (String(cells[key] || '').trim().startsWith('是')) return true;
  }
  for (const key of ALL_FOUR_COUNTRY_PKG_STATUS_KEYS) {
    const pkg = String(cells[key] || '').trim();
    if (pkg.includes('断货')) return true;
  }
  return false;
}

export function matchesRawQuickFilter(
  item: Item,
  filterId: RawQuickFilterId,
  scope: FieldScope,
): boolean {
  if (filterId === 'all') return true;
  const meta = SCOPE_FIELD_MAP[scope];
  if (filterId === 'needOrder') {
    if (scope === 'vietnam') return false;
    if (scope !== 'summary' && scope !== 'all') {
      return Boolean(meta.orderQty && hasPositiveValue(item, meta.orderQty));
    }
    return ALL_FOUR_COUNTRY_ORDER_KEYS.some((key) => hasPositiveValue(item, key));
  }
  if (filterId === 'hasRisk') {
    return hasWarningOrStockout(item, scope);
  }
  if (filterId === 'hasSales') {
    return (
      hasPositiveValue(item, meta.sales30d) ||
      hasPositiveValue(item, meta.sales7d)
    );
  }
  return true;
}

export function countRawQuickFilters(
  rows: readonly Item[],
  scope: FieldScope,
): Record<RawQuickFilterId, number> {
  let needOrder = 0;
  let hasRisk = 0;
  let hasSales = 0;
  for (const row of rows) {
    if (matchesRawQuickFilter(row, 'needOrder', scope)) needOrder += 1;
    if (matchesRawQuickFilter(row, 'hasRisk', scope)) hasRisk += 1;
    if (matchesRawQuickFilter(row, 'hasSales', scope)) hasSales += 1;
  }
  return {
    all: rows.length,
    needOrder,
    hasRisk,
    hasSales,
  };
}

function pickPrimarySummaryOrderKey(
  rows: readonly Item[],
  availableKeySet: ReadonlySet<string>,
): { key: string | null; count: number } {
  let bestKey: string | null = null;
  let bestCount = 0;
  for (const key of ALL_FOUR_COUNTRY_ORDER_KEYS) {
    if (!availableKeySet.has(key)) continue;
    let count = 0;
    for (const row of rows) {
      if (hasPositiveValue(row, key)) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      bestKey = key;
    }
  }
  return { key: bestKey, count: bestCount };
}

function buildRulesForPreset(
  preset: Exclude<RawSortPresetId, 'smart'>,
  scope: FieldScope,
  rows: readonly Item[],
  availableKeySet: ReadonlySet<string>,
): RawSortRule[] {
  const meta = SCOPE_FIELD_MAP[scope];
  const filterValid = (rules: RawSortRule[]): RawSortRule[] =>
    rules.filter((rule) => availableKeySet.has(rule.colId));

  if (preset === 'styleCatalog') {
    const catalogRules = filterValid([
      { colId: 'appSpu', sort: 'asc' },
      { colId: 'color', sort: 'asc' },
      { colId: 'size', sort: 'asc' },
    ]);
    return catalogRules.length > 0
      ? catalogRules
      : filterValid([{ colId: 'skuCode', sort: 'asc' }]);
  }

  if (preset === 'hotSales') {
    const rules = filterValid([
      { colId: meta.sales30d, sort: 'desc' },
      { colId: meta.sales7d, sort: 'desc' },
      { colId: meta.totalStock, sort: 'desc' },
    ]);
    return rules.length > 0
      ? rules
      : filterValid([{ colId: 'skuCode', sort: 'asc' }]);
  }

  if (preset === 'replenish') {
    if (scope === 'summary' || scope === 'all') {
      const primary = pickPrimarySummaryOrderKey(rows, availableKeySet);
      const rules = filterValid([
        ...(primary.key ? [{ colId: primary.key, sort: 'desc' as const }] : []),
        { colId: meta.sales30d, sort: 'desc' },
      ]);
      return rules.length > 0
        ? rules
        : filterValid([{ colId: 'skuCode', sort: 'asc' }]);
    }
    if (scope === 'vietnam') {
      return filterValid([
        { colId: meta.sales30d, sort: 'desc' },
        { colId: meta.availableStock, sort: 'asc' },
      ]);
    }
    const rules = filterValid([
      ...(meta.orderQty ? [{ colId: meta.orderQty, sort: 'desc' as const }] : []),
      ...(meta.warnings ? [{ colId: meta.warnings, sort: 'desc' as const }] : []),
      { colId: meta.sales30d, sort: 'desc' },
    ]);
    return rules.length > 0
      ? rules
      : filterValid([{ colId: meta.sales30d, sort: 'desc' }]);
  }

  // stockoutRisk
  if (scope === 'vietnam') {
    return filterValid([
      { colId: meta.availableStock, sort: 'asc' },
      { colId: meta.sales30d, sort: 'desc' },
    ]);
  }
  if (scope === 'summary' || scope === 'all') {
    const riskOrder: RawSortRule[] = [];
    for (const key of ALL_FOUR_COUNTRY_WARNING_KEYS) {
      if (
        availableKeySet.has(key) &&
        rows.some((row) => !isEmptyCellValue(row.cells?.[key]))
      ) {
        riskOrder.push({ colId: key, sort: 'desc' });
        break;
      }
    }
    const rules = filterValid([
      ...riskOrder,
      { colId: meta.sales30d, sort: 'desc' },
    ]);
    return rules.length > 0
      ? rules
      : filterValid([{ colId: 'skuCode', sort: 'asc' }]);
  }
  const riskRules = filterValid([
    ...(meta.warnings ? [{ colId: meta.warnings, sort: 'desc' as const }] : []),
    ...(meta.stockout ? [{ colId: meta.stockout, sort: 'desc' as const }] : []),
    ...(meta.shippingCoverage
      ? [{ colId: meta.shippingCoverage, sort: 'asc' as const }]
      : []),
    { colId: meta.sales30d, sort: 'desc' },
  ]);
  return riskRules.length > 0
    ? riskRules
    : filterValid([{ colId: 'skuCode', sort: 'asc' }]);
}

/**
 * 数据感知预设排序引擎：检视当前数据的补货分布、预警密度和销量体量，
 * 在用户未手动指定自定义排序时自动选择最有信息量的排序策略。
 */
export function resolvePresetSortModel(
  presetId: RawSortPresetId,
  scope: FieldScope,
  rows: readonly Item[],
  availableKeySet: ReadonlySet<string>,
  locale: AppLocale = getActiveLocale(),
): {
  sortModel: RawSortRule[];
  reason: string;
  resolvedPreset: Exclude<RawSortPresetId, 'smart'>;
} {
  const meta = SCOPE_FIELD_MAP[scope];
  const enCountry = translateCountryScope(meta.countryName, 'en');

  if (presetId !== 'smart') {
    const sortModel = buildRulesForPreset(presetId, scope, rows, availableKeySet);
    const label =
      RAW_SORT_PRESETS.find((item) => item.id === presetId)?.label ||
      tStatic('预设排序', 'Preset Sort', locale);
    return { sortModel, reason: label, resolvedPreset: presetId };
  }

  if (rows.length === 0) {
    return {
      sortModel: buildRulesForPreset('styleCatalog', scope, rows, availableKeySet),
      reason: tStatic('款色码默认序', 'Default Style Catalog', locale),
      resolvedPreset: 'styleCatalog',
    };
  }

  const salesCount = rows.filter((row) =>
    hasPositiveValue(row, meta.sales30d),
  ).length;

  // 单国四站（泰/菲/印尼/马）：若有建议下单量且当前列可用，优先以补货量降序
  if (
    scope !== 'summary' &&
    scope !== 'all' &&
    scope !== 'vietnam' &&
    meta.orderQty &&
    availableKeySet.has(meta.orderQty)
  ) {
    const orderCount = rows.filter((row) =>
      hasPositiveValue(row, meta.orderQty!),
    ).length;
    if (orderCount > 0) {
      return {
        sortModel: buildRulesForPreset('replenish', scope, rows, availableKeySet),
        reason: tStatic(
          `智能排序 · ${meta.countryName}建议下单↓`,
          `Smart Sort · ${enCountry} Suggested Order ↓`,
          locale,
        ),
        resolvedPreset: 'replenish',
      };
    }
    const warningCount =
      meta.warnings && availableKeySet.has(meta.warnings)
        ? rows.filter((row) => !isEmptyCellValue(row.cells?.[meta.warnings!]))
            .length
        : 0;
    if (warningCount > 0) {
      return {
        sortModel: buildRulesForPreset(
          'stockoutRisk',
          scope,
          rows,
          availableKeySet,
        ),
        reason: tStatic(
          `智能排序 · ${meta.countryName}断货预警优先`,
          `Smart Sort · ${enCountry} Stockout Risk`,
          locale,
        ),
        resolvedPreset: 'stockoutRisk',
      };
    }
  }

  // 汇总/全字段视图：若当前结果中需补货 SKU 占比高（>=45%），优先以主补货国建议下单降序；否则优先热销排行
  if (scope === 'summary' || scope === 'all') {
    const needOrderTotal = rows.filter((row) =>
      ALL_FOUR_COUNTRY_ORDER_KEYS.some((key) => hasPositiveValue(row, key)),
    ).length;
    const primary = pickPrimarySummaryOrderKey(rows, availableKeySet);
    if (primary.key && needOrderTotal / rows.length >= 0.45) {
      return {
        sortModel: buildRulesForPreset('replenish', scope, rows, availableKeySet),
        reason: tStatic('智能排序 · 急需补货优先', 'Smart Sort · Replenish Priority', locale),
        resolvedPreset: 'replenish',
      };
    }
  }

  if (salesCount > 0 && availableKeySet.has(meta.sales30d)) {
    return {
      sortModel: buildRulesForPreset('hotSales', scope, rows, availableKeySet),
      reason: tStatic(
        `智能排序 · ${meta.countryName}30天销量↓`,
        `Smart Sort · ${enCountry} 30D Sales ↓`,
        locale,
      ),
      resolvedPreset: 'hotSales',
    };
  }

  return {
    sortModel: buildRulesForPreset('styleCatalog', scope, rows, availableKeySet),
    reason: tStatic('智能排序 · 款色码归类', 'Smart Sort · Style Catalog', locale),
    resolvedPreset: 'styleCatalog',
  };
}

export type RawColumnScales = ReadonlyMap<string, number>;

/** 计算数值列（销量、建议下单）的 P95 基准最大值，防止单条极端爆款压缩其余行数据条。 */
export function computeRawColumnScales(
  rows: readonly Item[],
  columns: readonly Column[],
): RawColumnScales {
  const scales = new Map<string, number>();
  if (rows.length === 0) return scales;

  for (const column of columns) {
    const kind = classifyRawColumn(column);
    if (kind !== 'order' && kind !== 'quantity') continue;
    const lowerKey = column.key.toLowerCase();
    const isSalesMetric =
      kind === 'order' ||
      lowerKey.includes('sale') ||
      lowerKey.includes('inventory') ||
      lowerKey.includes('stock');
    if (!isSalesMetric) continue;

    const positives: number[] = [];
    for (const row of rows) {
      const val = parseFiniteNumber(row.cells?.[column.key]);
      if (val !== null && val > 0) positives.push(val);
    }
    if (positives.length === 0) continue;
    positives.sort((a, b) => a - b);
    const p95Idx = Math.min(
      positives.length - 1,
      Math.floor(positives.length * 0.95),
    );
    const p95 = positives[p95Idx];
    if (p95 > 0) scales.set(column.key, p95);
  }
  return scales;
}

export interface RawCellStyleMeta {
  classes: string[];
  barPercent?: number;
  barVariant?: 'primary' | 'info';
}

export const RAW_BADGE_COLUMN_KINDS: ReadonlySet<RawColumnKind> = new Set([
  'warning',
  'riskStatus',
  'stockoutFlag',
  'status',
  'position',
]);

function resolveSemanticBadgeClasses(
  kind: RawColumnKind,
  rawText: string,
): readonly string[] | null {
  if (kind === 'warning') {
    if (rawText.includes('紧急')) return ['raw-pill', 'raw-pill--danger'];
    if (rawText.includes('预警') || rawText.includes('断货')) {
      return ['raw-pill', 'raw-pill--warning'];
    }
    return ['raw-pill', 'raw-pill--muted'];
  }
  if (kind === 'riskStatus') {
    if (rawText === 'READY' || rawText === 'ready' || rawText === '正常') {
      return ['raw-pill', 'raw-pill--safe'];
    }
    if (rawText === 'REVIEW_REQUIRED' || rawText === '待复核') {
      return ['raw-pill', 'raw-pill--warning'];
    }
    if (rawText === 'HOLD' || rawText === '封存') {
      return ['raw-pill', 'raw-pill--primary'];
    }
    return ['raw-pill', 'raw-pill--muted'];
  }
  if (kind === 'stockoutFlag') {
    return rawText.startsWith('是')
      ? ['raw-pill', 'raw-pill--danger']
      : ['raw-pill', 'raw-pill--muted'];
  }
  if (kind === 'status') {
    if (
      rawText.includes('能卖过到仓日') ||
      rawText.includes('充足') ||
      rawText.includes('达标') ||
      rawText === '已完成'
    ) {
      return ['raw-pill', 'raw-pill--safe'];
    }
    if (
      rawText.includes('断货预警') ||
      rawText.includes('低于') ||
      rawText.includes('偏慢')
    ) {
      return ['raw-pill', 'raw-pill--warning'];
    }
    if (
      rawText.includes('断货') ||
      rawText.includes('缺货') ||
      rawText.includes('紧急')
    ) {
      return ['raw-pill', 'raw-pill--danger'];
    }
    if (rawText.includes('特殊')) return ['raw-pill', 'raw-pill--primary'];
    return ['raw-pill', 'raw-pill--muted'];
  }
  if (kind === 'position') {
    if (rawText.includes('T0')) return ['raw-pill', 'raw-pill--primary'];
    if (rawText.includes('T1')) return ['raw-pill', 'raw-pill--safe'];
    if (rawText.includes('淘汰')) return ['raw-pill', 'raw-pill--danger'];
    return ['raw-pill', 'raw-pill--muted'];
  }
  return null;
}

const COVERAGE_RISK_CLASSES = {
  urgent: 'raw-val--danger',
  warning: 'raw-val--warning',
  normal: 'raw-val--safe',
} as const;

export function resolveRawCellTextClass(
  column: Column,
  kind: RawColumnKind,
  value: unknown,
  cells: Item['cells'] | undefined,
): string | undefined {
  if (isEmptyCellValue(value)) return undefined;
  if (kind !== 'coverage') {
    return resolveSemanticBadgeClasses(kind, String(value).trim())?.join(' ');
  }

  const risk = resolveV9WideCoverageRisk(cells, column.key);
  return risk ? COVERAGE_RISK_CLASSES[risk] : undefined;
}

/** 计算单元格 P95 数据条百分比（无匹配缩放基准或非正数时返回 undefined）。 */
export function computeRawCellBarPercent(
  column: Column,
  value: unknown,
  scales: RawColumnScales,
): number | undefined {
  const num = parseFiniteNumber(value);
  if (num === null || num <= 0) return undefined;
  const scaleMax = scales.get(column.key);
  if (!scaleMax || scaleMax <= 0) return undefined;
  return Math.min(100, Math.max(6, Math.round((num / scaleMax) * 100)));
}

export function resolveRawCellStyleMeta(
  column: Column,
  value: unknown,
  scales: RawColumnScales,
  options: { conditionalFormatting: boolean; dataBars: boolean },
): RawCellStyleMeta {
  const kind = classifyRawColumn(column);
  const classes: string[] = [];

  if (isNumericColumnKind(kind)) classes.push('raw-cell--numeric');

  if (isEmptyCellValue(value)) {
    classes.push('raw-cell--empty');
    return { classes };
  }

  const num = parseFiniteNumber(value);
  if (num !== null && num === 0 && kind !== 'trend' && kind !== 'coverage') {
    classes.push('raw-cell--zero');
  }

  if (options.conditionalFormatting) {
    if (kind === 'trend' && num !== null) {
      if (num >= 0.05) classes.push('raw-val--up');
      else if (num <= -0.05) classes.push('raw-val--down');
    } else if (kind === 'order' && num !== null && num > 0) {
      classes.push('raw-val--order');
    } else if (kind === 'ratio' && num !== null && num > 0) {
      if (num < 1.2) classes.push('raw-val--warning');
      else if (num > 6) classes.push('raw-val--primary');
    }
  }

  let barPercent: number | undefined;
  let barVariant: 'primary' | 'info' | undefined;
  if (options.dataBars) {
    barPercent = computeRawCellBarPercent(column, value, scales);
    if (barPercent !== undefined) {
      barVariant = kind === 'order' ? 'primary' : 'info';
      classes.push(
        barVariant === 'primary' ? 'raw-cell--bar-primary' : 'raw-cell--bar-info',
      );
    }
  }

  return { classes, barPercent, barVariant };
}
