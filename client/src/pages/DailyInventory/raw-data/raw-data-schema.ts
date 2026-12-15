import { isLegacyHiddenInventoryField } from '@shared/daily-inventory-fields';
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
  { id: 'summary', label: '经营总览', shortLabel: '总览', group: '汇总数据' },
  { id: 'thailand', label: '泰国', shortLabel: '泰', group: '泰国', countryCode: 'TH' },
  { id: 'philippines', label: '菲律宾', shortLabel: '菲', group: '菲律宾', countryCode: 'PH' },
  { id: 'indonesia', label: '印度尼西亚', shortLabel: '印尼', group: '印度尼西亚', countryCode: 'ID' },
  { id: 'malaysia', label: '马来西亚', shortLabel: '马', group: '马来西亚', countryCode: 'MY' },
  { id: 'vietnam', label: '越南', shortLabel: '越', group: '越南', countryCode: 'VN' },
  { id: 'all', label: '全部字段', shortLabel: '全字段' },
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

const RISK_STATUS_DISPLAY: Record<string, string> = {
  READY: '正常',
  REVIEW_REQUIRED: '待复核',
  ELIMINATED: '淘汰',
  NO_SALES: '无销量',
  HOLD: '封存',
  UNCLASSIFIED: '无定位',
};

const Q8_SUFFIX_SHORT_LABELS: Record<string, string> = {
  RealDaily: '真实日均',
  TargetShare: '目标份额',
  PackageStatus: '原包定性',
  RiskStatus: '风险状态',
  CurrentStockout: '当前缺货',
  Warnings: '操作预警',
  FirstStockoutDate: '首缺日',
  StockoutDays: '缺货(天)',
  LostSales: '损失销量',
  ShippingCoverageDays: '发货覆盖(天)',
  FullCoverageDays: '全供给覆盖(天)',
  PredictedAllocation: '预测分货',
  OrderQuantity: '建议下单',
  NextOrderDate: '首单日',
  InputIssues: '输入提示',
};

const Q8_GLOBAL_SHORT_LABELS: Record<string, string> = {
  q8Status: '补货状态',
  q8Version: '结果版本',
  q8BaseDate: '基准日',
  q8RuleVersion: '规则版本',
  q8UnallocatedPool: '共享余池',
};

const COUNTRY_SHORT_PREFIX: Record<string, string> = {
  TH: '泰',
  PH: '菲',
  ID: '印尼',
  MY: '马',
};

const WARNING_WEIGHTS: Record<string, number> = {
  紧急发货: 500,
  紧急补货: 400,
  发货预警: 300,
  补货预警: 200,
  SKU断货: 100,
};

const intFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 0,
});
const oneDecimalFormatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const twoDecimalFormatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const flexDecimalFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 2,
});
const zhCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});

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

export function resolveRawColumnGroup(column: Column): {
  id: string;
  label: string;
  tone: RawGroupTone;
} {
  if (BASE_IDENTITY_KEY_SET.has(column.key)) {
    return { id: 'identity', label: '基础信息', tone: 'identity' };
  }
  if (column.key.startsWith('q8') && column.group === '汇总数据') {
    return { id: 'q8', label: '四国补货总控', tone: 'q8' };
  }
  if (column.group === '汇总数据') {
    return { id: 'summary', label: '汇总库销', tone: 'summary' };
  }
  switch (column.group) {
    case '泰国':
      return { id: 'th', label: '泰国', tone: 'th' };
    case '菲律宾':
      return { id: 'ph', label: '菲律宾', tone: 'ph' };
    case '印度尼西亚':
      return { id: 'id', label: '印度尼西亚', tone: 'id' };
    case '马来西亚':
      return { id: 'my', label: '马来西亚', tone: 'my' };
    case '越南':
      return { id: 'vn', label: '越南', tone: 'vn' };
    default:
      return {
        id: `group:${column.group || 'other'}`,
        label: column.group || '其他字段',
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
): string {
  const normalized = normalizeColumnLabel(column.label);
  if (Q8_GLOBAL_SHORT_LABELS[column.key]) {
    return Q8_GLOBAL_SHORT_LABELS[column.key];
  }
  const q8Match = /^q8(TH|PH|ID|MY)(.+)$/.exec(column.key);
  if (q8Match) {
    const [, countryCode, suffix] = q8Match;
    const shortMetric = Q8_SUFFIX_SHORT_LABELS[suffix] || normalized;
    if (scope === 'summary') {
      return `${COUNTRY_SHORT_PREFIX[countryCode]}·${shortMetric}`;
    }
    return shortMetric;
  }
  if (column.key === 'availableStockSaleRatioMonthly') return '可用库销比';
  if (column.key === 'appReorderTypePmcCategory') return '工艺';
  if (column.key === 'appStyleSalesShare') return '款号销量占比';
  if (column.key === 'appNearThreeMonthTarget') return '近三月目标';
  if (column.key === 'targetInventoryDifference') return '目标库存差';
  if (column.key.endsWith('StockTargetDiffReorder') || column.key.endsWith('TargetStockDiffReorder') || column.key.endsWith('TargetInventoryDiffReorder') || column.key.endsWith('TargetInventoryDifferenceReorder')) {
    return '库存目标差';
  }
  return normalized || column.key;
}

export function getRawColumnFullLabel(column: Column): string {
  const normalized = normalizeColumnLabel(column.label);
  const group = resolveRawColumnGroup(column);
  if (normalized.startsWith('四国补货')) return normalized;
  return `${group.label} · ${normalized}`;
}

export function getRawColumnStandaloneLabel(column: Column, scope: FieldScope): string {
  return scope === 'all'
    ? getRawColumnFullLabel(column)
    : getRawColumnDisplayLabel(column, scope);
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

export function formatRawCellValue(column: Column, value: unknown): string {
  if (isEmptyCellValue(value)) return '—';
  const kind = classifyRawColumn(column);

  if (kind === 'riskStatus') {
    const raw = String(value).trim();
    return RISK_STATUS_DISPLAY[raw] ?? raw;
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
        return twoDecimalFormatter.format(numericValue);
      case 'coverage':
        return Number.isInteger(numericValue)
          ? intFormatter.format(numericValue)
          : oneDecimalFormatter.format(numericValue);
      default:
        return Number.isInteger(numericValue)
          ? intFormatter.format(numericValue)
          : flexDecimalFormatter.format(numericValue);
    }
  }

  return String(value).trim();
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

  return zhCollator.compare(String(valueA).trim(), String(valueB).trim());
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
): Record<string, number> {
  const sampleRows = rows.slice(0, 120);
  const widths: Record<string, number> = {};

  for (const column of columns) {
    if (FIXED_WIDTH_PRESETS[column.key] !== undefined) {
      widths[column.key] = FIXED_WIDTH_PRESETS[column.key];
      continue;
    }

    const kind = classifyRawColumn(column);
    const displayHeader = getRawColumnDisplayLabel(column, scope);
    const headerNeededPx = Math.ceil(estimateTextVisualPx(displayHeader) + 34);

    let contentP90Px = 0;
    if (sampleRows.length > 0) {
      const sampleWidths: number[] = [];
      for (const row of sampleRows) {
        const formatted = formatRawCellValue(column, row.cells?.[column.key]);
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
