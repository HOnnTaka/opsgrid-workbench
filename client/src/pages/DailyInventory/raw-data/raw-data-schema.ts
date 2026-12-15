import { isLegacyHiddenInventoryField } from '@shared/daily-inventory-fields';
import { getActiveLocale, tdStatic, tStatic, type AppLocale } from '@/i18n';
import type { Column, CountryScope, Item } from '../types';

export type FieldScope =
  | 'summary'
  | 'thailand'
  | 'philippines'
  | 'indonesia'
  | 'malaysia'
  | 'vietnam'
  | 'all';

export type RawGroupTone =
  | 'identity'
  | 'summary'
  | 'q8'
  | 'th'
  | 'ph'
  | 'id'
  | 'my'
  | 'vn';

export type RawColumnKind =
  | 'image'
  | 'identifier'
  | 'warning'
  | 'riskStatus'
  | 'stockoutFlag'
  | 'status'
  | 'position'
  | 'date'
  | 'trend'
  | 'share'
  | 'ratio'
  | 'coverage'
  | 'daily'
  | 'currency'
  | 'order'
  | 'quantity'
  | 'text';

export interface RawScopeMeta {
  id: FieldScope;
  label: string;
  shortLabel: string;
  group?: string;
  countryCode?: 'TH' | 'PH' | 'ID' | 'MY' | 'VN';
}

export const RAW_DATA_SCOPES: ReadonlyArray<RawScopeMeta> = [
  {
    id: 'summary',
    get label() {
      return tStatic('经营总览', 'Overview');
    },
    get shortLabel() {
      return tStatic('总览', 'Overview');
    },
    group: '汇总数据',
  },
  {
    id: 'thailand',
    get label() {
      return tStatic('泰国', 'Thailand');
    },
    get shortLabel() {
      return tStatic('泰', 'TH');
    },
    group: '泰国',
    countryCode: 'TH',
  },
  {
    id: 'philippines',
    get label() {
      return tStatic('菲律宾', 'Philippines');
    },
    get shortLabel() {
      return tStatic('菲', 'PH');
    },
    group: '菲律宾',
    countryCode: 'PH',
  },
  {
    id: 'indonesia',
    get label() {
      return tStatic('印度尼西亚', 'Indonesia');
    },
    get shortLabel() {
      return tStatic('印尼', 'ID');
    },
    group: '印度尼西亚',
    countryCode: 'ID',
  },
  {
    id: 'malaysia',
    get label() {
      return tStatic('马来西亚', 'Malaysia');
    },
    get shortLabel() {
      return tStatic('马', 'MY');
    },
    group: '马来西亚',
    countryCode: 'MY',
  },
  {
    id: 'vietnam',
    get label() {
      return tStatic('越南', 'Vietnam');
    },
    get shortLabel() {
      return tStatic('越', 'VN');
    },
    group: '越南',
    countryCode: 'VN',
  },
  {
    id: 'all',
    get label() {
      return tStatic('全部字段', 'All Fields');
    },
    get shortLabel() {
      return tStatic('全字段', 'All');
    },
  },
];

export const BASE_IDENTITY_KEYS: readonly string[] = [
  'image',
  'skuCode',
  'color',
  'size',
  'appSpu',
  'category',
  'cost',
  'price30d',
  'appReorderTypePmcCategory',
  'firstOrderDate',
  'enabledStatus',
  'productStatus',
];

const BASE_IDENTITY_KEY_SET = new Set(BASE_IDENTITY_KEYS);

export const COUNTRY_IDENTITY_KEYS: readonly string[] = [
  'image',
  'skuCode',
  'color',
  'size',
  'appSpu',
  'category',
];

export const DEFAULT_PINNED_LEFT_KEYS: readonly string[] = [
  'image',
  'skuCode',
  'color',
  'size',
];

export const SUMMARY_DEFAULT_KEYS: readonly string[] = [
  'image',
  'skuCode',
  'color',
  'size',
  'appSpu',
  'category',
  'salesYesterday',
  'sales7d',
  'sales30d',
  'sales90d',
  'trend',
  'totalAvailableStock',
  'allocatedInTransit',
  'productionInTransit',
  'totalInventory',
  'totalInventorySalesRatio',
  'q8Status',
  'q8UnallocatedPool',
  'q8THPackageStatus',
  'q8THWarnings',
  'q8THFirstStockoutDate',
  'q8THRealDaily',
  'q8THOrderQuantity',
  'q8PHPackageStatus',
  'q8PHWarnings',
  'q8PHFirstStockoutDate',
  'q8PHRealDaily',
  'q8PHOrderQuantity',
  'q8IDPackageStatus',
  'q8IDWarnings',
  'q8IDFirstStockoutDate',
  'q8IDRealDaily',
  'q8IDOrderQuantity',
  'q8MYPackageStatus',
  'q8MYWarnings',
  'q8MYFirstStockoutDate',
  'q8MYRealDaily',
  'q8MYOrderQuantity',
];

const RISK_STATUS_DISPLAY: Record<string, { zh: string; en: string }> = {
  READY: { zh: '正常', en: 'Normal' },
  REVIEW_REQUIRED: { zh: '待复核', en: 'Review Needed' },
  ELIMINATED: { zh: '淘汰', en: 'Obsolete' },
  NO_SALES: { zh: '无销量', en: 'No Sales' },
  HOLD: { zh: '封存', en: 'On Hold' },
  UNCLASSIFIED: { zh: '无定位', en: 'No Tier' },
};

const Q8_SUFFIX_SHORT_LABELS: Record<string, { zh: string; en: string }> = {
  RealDaily: { zh: '真实日均', en: 'True Daily Avg' },
  TargetShare: { zh: '目标份额', en: 'Target Share' },
  PackageStatus: { zh: '原包定性', en: 'Legacy Status' },
  RiskStatus: { zh: '风险状态', en: 'Risk Status' },
  CurrentStockout: { zh: '当前缺货', en: 'Stockout' },
  Warnings: { zh: '操作预警', en: 'Action Alert' },
  FirstStockoutDate: { zh: '首缺日', en: '1st Stockout' },
  StockoutDays: { zh: '缺货(天)', en: 'Stockout (d)' },
  LostSales: { zh: '损失销量', en: 'Lost Sales' },
  ShippingCoverageDays: { zh: '发货覆盖(天)', en: 'Ship Cover (d)' },
  FullCoverageDays: { zh: '全供给覆盖(天)', en: 'Supply Cover (d)' },
  PredictedAllocation: { zh: '预测分货', en: 'Proj Alloc' },
  OrderQuantity: { zh: '建议下单', en: 'Sugg Order' },
  NextOrderDate: { zh: '首单日', en: '1st Order Date' },
  InputIssues: { zh: '输入提示', en: 'Input Notice' },
};

const Q8_GLOBAL_SHORT_LABELS: Record<string, { zh: string; en: string }> = {
  q8Status: { zh: '补货状态', en: 'Replenish Status' },
  q8Version: { zh: '结果版本', en: 'Result Version' },
  q8BaseDate: { zh: '基准日', en: 'Base Date' },
  q8RuleVersion: { zh: '规则版本', en: 'Rule Version' },
  q8UnallocatedPool: { zh: '共享余池', en: 'Shared Pool' },
};

const COUNTRY_SHORT_PREFIX: Record<string, { zh: string; en: string }> = {
  TH: { zh: '泰', en: 'TH' },
  PH: { zh: '菲', en: 'PH' },
  ID: { zh: '印尼', en: 'ID' },
  MY: { zh: '马', en: 'MY' },
};

const WARNING_WEIGHTS: Record<string, number> = {
  紧急发货: 500,
  紧急补货: 400,
  发货预警: 300,
  补货预警: 200,
  SKU断货: 100,
};

function createLocaleFormatters(tag: 'zh-CN' | 'en-US') {
  return {
    intFormatter: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }),
    oneDecimalFormatter: new Intl.NumberFormat(tag, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
    twoDecimalFormatter: new Intl.NumberFormat(tag, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    flexDecimalFormatter: new Intl.NumberFormat(tag, {
      maximumFractionDigits: 2,
    }),
    collator: new Intl.Collator(tag, {
      numeric: true,
      sensitivity: 'base',
    }),
  };
}

const FORMATTERS_BY_LOCALE = {
  'zh-CN': createLocaleFormatters('zh-CN'),
  en: createLocaleFormatters('en-US'),
} as const;

export function mapCountryScopeToFieldScope(
  countryScope: CountryScope,
): FieldScope {
  switch (countryScope) {
    case 'thai':
      return 'thailand';
    case 'philippines':
      return 'philippines';
    case 'indonesia':
      return 'indonesia';
    case 'malaysia':
      return 'malaysia';
    case 'vietnam':
      return 'vietnam';
    default:
      return 'summary';
  }
}

/** 彻底剔除 62 个已被四国补货 v9/v10 替换的旧版推导字段。 */
export function filterActiveRawColumns(columns: readonly Column[]): Column[] {
  return columns.filter((column) => !isLegacyHiddenInventoryField(column.key));
}

export function defaultVisibleKeysForScope(
  scope: FieldScope,
  activeColumns: readonly Column[],
): string[] {
  const activeKeySet = new Set(activeColumns.map((column) => column.key));
  if (scope === 'summary') {
    const picked = SUMMARY_DEFAULT_KEYS.filter((key) => activeKeySet.has(key));
    return picked.length > 0
      ? picked
      : activeColumns.slice(0, 24).map((column) => column.key);
  }
  if (scope === 'all') {
    const pinnedFirst = COUNTRY_IDENTITY_KEYS.filter((key) =>
      activeKeySet.has(key),
    );
    const seen = new Set(pinnedFirst);
    const rest = activeColumns
      .map((column) => column.key)
      .filter((key) => !seen.has(key));
    return [...pinnedFirst, ...rest];
  }
  const meta = RAW_DATA_SCOPES.find((item) => item.id === scope);
  const pinnedFirst = COUNTRY_IDENTITY_KEYS.filter((key) =>
    activeKeySet.has(key),
  );
  const seen = new Set(pinnedFirst);
  const countryKeys = activeColumns
    .filter((column) => column.group === meta?.group && !seen.has(column.key))
    .map((column) => column.key);
  return [...pinnedFirst, ...countryKeys];
}

export function resolveRawColumnGroup(
  column: Column,
  locale: AppLocale = getActiveLocale(),
): {
  id: string;
  label: string;
  tone: RawGroupTone;
} {
  if (BASE_IDENTITY_KEY_SET.has(column.key)) {
    return {
      id: 'identity',
      label: tStatic('基础信息', 'Basic Info', locale),
      tone: 'identity',
    };
  }
  if (column.key.startsWith('q8') && column.group === '汇总数据') {
    return {
      id: 'q8',
      label: tStatic('四国补货总控', '4-Site Replenish', locale),
      tone: 'q8',
    };
  }
  if (column.group === '汇总数据') {
    return {
      id: 'summary',
      label: tStatic('汇总库销', 'Summary Stock & Sales', locale),
      tone: 'summary',
    };
  }
  switch (column.group) {
    case '泰国':
      return { id: 'th', label: tStatic('泰国', 'Thailand', locale), tone: 'th' };
    case '菲律宾':
      return { id: 'ph', label: tStatic('菲律宾', 'Philippines', locale), tone: 'ph' };
    case '印度尼西亚':
      return { id: 'id', label: tStatic('印度尼西亚', 'Indonesia', locale), tone: 'id' };
    case '马来西亚':
      return { id: 'my', label: tStatic('马来西亚', 'Malaysia', locale), tone: 'my' };
    case '越南':
      return { id: 'vn', label: tStatic('越南', 'Vietnam', locale), tone: 'vn' };
    default:
      return {
        id: `group:${column.group || 'other'}`,
        label: column.group
          ? (locale === 'en' ? tdStatic(column.group, locale) : column.group)
          : tStatic('其他字段', 'Other Fields', locale),
        tone: 'summary',
      };
  }
}

export function normalizeColumnLabel(rawLabel: string): string {
  return String(rawLabel || '')
    .trim()
    .replace(/^\d+月/, '当月');
}

export function getRawColumnDisplayLabel(
  column: Column,
  scope: FieldScope,
  locale: AppLocale = getActiveLocale(),
): string {
  const normalized = normalizeColumnLabel(column.label);
  const globalEntry = Q8_GLOBAL_SHORT_LABELS[column.key];
  if (globalEntry) {
    return locale === 'en' ? globalEntry.en : globalEntry.zh;
  }
  const q8Match = /^q8(TH|PH|ID|MY)(.+)$/.exec(column.key);
  if (q8Match) {
    const [, countryCode, suffix] = q8Match;
    const suffixEntry = Q8_SUFFIX_SHORT_LABELS[suffix];
    const shortMetric = suffixEntry
      ? (locale === 'en' ? suffixEntry.en : suffixEntry.zh)
      : (locale === 'en' ? tdStatic(normalized, locale) : normalized);
    if (scope === 'summary') {
      const prefixEntry = COUNTRY_SHORT_PREFIX[countryCode];
      const prefix = prefixEntry
        ? (locale === 'en' ? prefixEntry.en : prefixEntry.zh)
        : countryCode;
      return locale === 'en' ? `${prefix} · ${shortMetric}` : `${prefix}·${shortMetric}`;
    }
    return shortMetric;
  }
  if (column.key === 'availableStockSaleRatioMonthly') {
    return tStatic('可用库销比', 'Avail Ratio', locale);
  }
  if (column.key === 'appReorderTypePmcCategory') {
    return tStatic('工艺', 'Craft', locale);
  }
  if (column.key === 'appStyleSalesShare') {
    return tStatic('款号销量占比', 'Style Share', locale);
  }
  if (column.key === 'appNearThreeMonthTarget') {
    return tStatic('近三月目标', '3M Target', locale);
  }
  if (column.key === 'targetInventoryDifference') {
    return tStatic('目标库存差', 'Target Diff', locale);
  }
  if (
    column.key.endsWith('StockTargetDiffReorder') ||
    column.key.endsWith('TargetStockDiffReorder') ||
    column.key.endsWith('TargetInventoryDiffReorder') ||
    column.key.endsWith('TargetInventoryDifferenceReorder')
  ) {
    return tStatic('库存目标差', 'Target Gap', locale);
  }
  const translated = locale === 'en' ? tdStatic(normalized, locale) : normalized;
  return translated || column.key;
}

export function getRawColumnFullLabel(
  column: Column,
  locale: AppLocale = getActiveLocale(),
): string {
  const normalized = normalizeColumnLabel(column.label);
  const group = resolveRawColumnGroup(column, locale);
  if (locale === 'en') {
    const globalEntry = Q8_GLOBAL_SHORT_LABELS[column.key];
    if (globalEntry) {
      return `${group.label} · ${globalEntry.en}`;
    }
    const q8Match = /^q8(TH|PH|ID|MY)(.+)$/.exec(column.key);
    if (q8Match) {
      const suffixEntry = Q8_SUFFIX_SHORT_LABELS[q8Match[2]];
      if (suffixEntry) {
        return `${group.label} · ${suffixEntry.en}`;
      }
    }
    return `${group.label} · ${tdStatic(normalized, locale)}`;
  }
  if (normalized.startsWith('四国补货')) return normalized;
  return `${group.label} · ${normalized}`;
}

export function getRawColumnStandaloneLabel(
  column: Column,
  scope: FieldScope,
  locale: AppLocale = getActiveLocale(),
): string {
  return scope === 'all'
    ? getRawColumnFullLabel(column, locale)
    : getRawColumnDisplayLabel(column, scope, locale);
}

export function classifyRawColumn(column: Column): RawColumnKind {
  const key = column.key;
  const lowerKey = key.toLowerCase();
  const label = column.label || '';

  if (key === 'image') return 'image';
  if (
    key === 'skuCode' ||
    key === 'appSpu' ||
    key === 'color' ||
    key === 'size' ||
    key === 'category' ||
    key === 'appReorderTypePmcCategory' ||
    key === 'enabledStatus' ||
    key === 'productStatus' ||
    key === 'q8Version' ||
    key === 'q8RuleVersion'
  ) {
    return 'identifier';
  }
  if (key.endsWith('Warnings')) return 'warning';
  if (key.endsWith('RiskStatus') || key === 'q8Status') return 'riskStatus';
  if (key.endsWith('CurrentStockout')) return 'stockoutFlag';
  if (
    key.endsWith('PackageStatus') ||
    key.endsWith('TargetCompletion') ||
    key.endsWith('TargetCompletionStatus') ||
    key.endsWith('TargetJudgment') ||
    key === 'targetCompletionStatus' ||
    key === 'targetJudgment' ||
    lowerKey.includes('status')
  ) {
    return 'status';
  }
  if (key.includes('Position')) return 'position';
  if (
    lowerKey.includes('date') ||
    column.type === 'Date' ||
    key === 'q8BaseDate'
  ) {
    return 'date';
  }
  if (lowerKey.includes('trend') || label.includes('趋势')) return 'trend';
  if (
    lowerKey.includes('share') ||
    label.includes('占比') ||
    label.includes('份额')
  ) {
    return 'share';
  }
  if (
    lowerKey.includes('ratio') ||
    lowerKey.includes('sr') ||
    label.includes('库销比')
  ) {
    return 'ratio';
  }
  if (key.endsWith('CoverageDays') || label.includes('覆盖天数')) {
    return 'coverage';
  }
  if (
    key.endsWith('RealDaily') ||
    lowerKey.includes('daily') ||
    label.includes('日均')
  ) {
    return 'daily';
  }
  if (
    lowerKey.includes('cost') ||
    lowerKey.includes('price') ||
    label.includes('成本') ||
    label.includes('客单价')
  ) {
    return 'currency';
  }
  if (key.endsWith('OrderQuantity') || label.includes('建议下单')) {
    return 'order';
  }
  if (column.type === 'Number') return 'quantity';
  return 'text';
}

export function isNumericColumnKind(kind: RawColumnKind): boolean {
  return (
    kind === 'trend' ||
    kind === 'share' ||
    kind === 'ratio' ||
    kind === 'coverage' ||
    kind === 'daily' ||
    kind === 'currency' ||
    kind === 'order' ||
    kind === 'quantity'
  );
}

export function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const cleaned = trimmed.replace(/,/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function isEmptyCellValue(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

export function formatRawCellValue(
  column: Column,
  value: unknown,
  locale: AppLocale = getActiveLocale(),
): string {
  if (isEmptyCellValue(value)) return '—';
  const kind = classifyRawColumn(column);
  const fmt = FORMATTERS_BY_LOCALE[locale === 'en' ? 'en' : 'zh-CN'];

  if (kind === 'riskStatus') {
    const raw = String(value).trim();
    const mapped = RISK_STATUS_DISPLAY[raw];
    if (mapped) return locale === 'en' ? mapped.en : mapped.zh;
    return locale === 'en' ? tdStatic(raw, locale) : raw;
  }

  const numericValue = parseFiniteNumber(value);
  if (numericValue !== null && (isNumericColumnKind(kind) || typeof value === 'number')) {
    switch (kind) {
      case 'trend': {
        const pct = (numericValue * 100).toFixed(1);
        return numericValue > 0 ? `+${pct}%` : `${pct}%`;
      }
      case 'share':
        return `${(numericValue * 100).toFixed(2)}%`;
      case 'ratio':
        return numericValue.toFixed(2);
      case 'daily':
      case 'currency':
        return fmt.twoDecimalFormatter.format(numericValue);
      case 'coverage':
        return Number.isInteger(numericValue)
          ? fmt.intFormatter.format(numericValue)
          : fmt.oneDecimalFormatter.format(numericValue);
      default:
        return Number.isInteger(numericValue)
          ? fmt.intFormatter.format(numericValue)
          : fmt.flexDecimalFormatter.format(numericValue);
    }
  }

  const rawText = String(value).trim();
  if (
    locale === 'en' &&
    kind !== 'image' &&
    kind !== 'date' &&
    column.key !== 'skuCode' &&
    column.key !== 'appSpu' &&
    column.key !== 'q8Version' &&
    column.key !== 'q8RuleVersion' &&
    /[\u4e00-\u9fff]/.test(rawText)
  ) {
    return tdStatic(rawText, locale).replace(/、/g, ', ');
  }
  return rawText;
}

function warningSeverityScore(value: unknown): number {
  const text = String(value || '').trim();
  if (!text) return 0;
  let score = 0;
  for (const [token, weight] of Object.entries(WARNING_WEIGHTS)) {
    if (text.includes(token)) score += weight;
  }
  return score || 10;
}

function packageStatusScore(value: unknown): number {
  const text = String(value || '').trim();
  if (!text) return 0;
  if (text.startsWith('断货预警')) return 400;
  if (text.startsWith('断货')) return 500;
  if (text === '特殊情况') return 300;
  if (text === '能卖过到仓日') return 100;
  return 200;
}

export function compareRawCellValues(
  column: Column,
  valueA: unknown,
  valueB: unknown,
  isDescending = false,
  locale: AppLocale = getActiveLocale(),
): number {
  const emptyA = isEmptyCellValue(valueA);
  const emptyB = isEmptyCellValue(valueB);
  if (emptyA && emptyB) return 0;
  if (emptyA) return isDescending ? -1 : 1;
  if (emptyB) return isDescending ? 1 : -1;

  const kind = classifyRawColumn(column);
  if (kind === 'warning') {
    const diff = warningSeverityScore(valueA) - warningSeverityScore(valueB);
    if (diff !== 0) return diff;
  }
  if (column.key.endsWith('PackageStatus')) {
    const diff = packageStatusScore(valueA) - packageStatusScore(valueB);
    if (diff !== 0) return diff;
  }
  if (kind === 'stockoutFlag') {
    const aYes = String(valueA).trim().startsWith('是') ? 1 : 0;
    const bYes = String(valueB).trim().startsWith('是') ? 1 : 0;
    if (aYes !== bYes) return aYes - bYes;
  }

  if (isNumericColumnKind(kind)) {
    const numA = parseFiniteNumber(valueA);
    const numB = parseFiniteNumber(valueB);
    if (numA !== null && numB !== null) {
      return numA - numB;
    }
  }

  const { collator } = FORMATTERS_BY_LOCALE[locale === 'en' ? 'en' : 'zh-CN'];
  return collator.compare(String(valueA).trim(), String(valueB).trim());
}

function estimateTextVisualPx(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 255 ? 12.2 : 7.1;
  }
  return width;
}

const FIXED_WIDTH_PRESETS: Record<string, number> = {
  image: 54,
  size: 62,
  color: 78,
  skuCode: 146,
  appSpu: 112,
  category: 100,
  enabledStatus: 76,
  productStatus: 82,
  q8Status: 82,
};

/** 结合表头视觉宽度与前 120 行内容 P90 估算更合理的初始列宽，避免过宽或截断。 */
export function estimateRawColumnWidths(
  columns: readonly Column[],
  rows: readonly Item[],
  scope: FieldScope,
  locale: AppLocale = getActiveLocale(),
): Record<string, number> {
  const sampleRows = rows.slice(0, 120);
  const widths: Record<string, number> = {};

  for (const column of columns) {
    if (FIXED_WIDTH_PRESETS[column.key] !== undefined) {
      widths[column.key] = FIXED_WIDTH_PRESETS[column.key];
      continue;
    }

    const kind = classifyRawColumn(column);
    const displayHeader = getRawColumnDisplayLabel(column, scope, locale);
    const headerNeededPx = Math.ceil(estimateTextVisualPx(displayHeader) + 34);

    let contentP90Px = 0;
    if (sampleRows.length > 0) {
      const sampleWidths: number[] = [];
      for (const row of sampleRows) {
        const formatted = formatRawCellValue(column, row.cells?.[column.key], locale);
        if (formatted && formatted !== '—') {
          sampleWidths.push(Math.ceil(estimateTextVisualPx(formatted) + 22));
        }
      }
      if (sampleWidths.length > 0) {
        sampleWidths.sort((a, b) => a - b);
        const p90Idx = Math.min(
          sampleWidths.length - 1,
          Math.floor(sampleWidths.length * 0.9),
        );
        contentP90Px = sampleWidths[p90Idx];
      }
    }

    const [minBound, maxBound] =
      kind === 'warning' || column.key.endsWith('InputIssues')
        ? [112, 220]
        : kind === 'date'
          ? [98, 132]
          : kind === 'stockoutFlag'
            ? [72, 96]
            : isNumericColumnKind(kind)
              ? [76, 126]
              : [82, 168];

    widths[column.key] = Math.min(
      maxBound,
      Math.max(minBound, headerNeededPx, contentP90Px),
    );
  }

  return widths;
}
