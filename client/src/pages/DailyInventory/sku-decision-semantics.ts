import {
  getActiveLocale,
  nfStatic,
  tdStatic,
  tfStatic,
  translateCountryScope,
  tStatic,
} from '@/i18n';
import {
  INVENTORY_FORMULA_NOTES,
  INVENTORY_SCOPE_FIELDS,
  getInventoryDecisionFields,
  type InventoryDecisionField,
  type InventoryScope,
} from '@shared/daily-inventory-fields';
import {
  explainFourCountryReplenishmentWideField,
  readFourCountryProductionAllocation,
  readFourCountryUnallocatedPool,
  resolveV9CellDecision,
} from '@shared/four-country-replenishment-wide-fields';
import {
  isReplenishmentV9Country,
  REPLENISHMENT_V9_COUNTRIES,
  type ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import {
  calculateSummaryReorderFromGaps,
  calculateTrend,
  calculateTurnoverDaysReorderGap,
  calculateWeightedDailySales,
  DEFAULT_NATIONAL_TURNOVER_DAYS,
  explainInventoryStatus,
  explainNearThreeMonthTarget,
  explainOrderJudgment,
  explainReorderQuantity,
  explainSafetyStock,
  explainSiteSummaryOrder,
  explainSummaryReorderFromGaps,
  explainTargetDifference,
  explainTrend,
  explainTurnoverDaysReorderGap,
  explainAvailableAndInboundStockoutDate,
  explainAvailableStockSalesRatio,
  explainProductionAllocation,
  explainStockoutDate,
  explainSummaryFourCountrySum,
  explainSummaryProductionTransit,
  explainTotalStockSalesRatio,
  type FormulaExplanation,
} from '@shared/daily-inventory-semantics';
import type {
  DecisionCountryCode,
  DecisionQualityStatusV2,
  DecisionRowV2,
  DecisionSourceKeyV2,
} from '@shared/daily-inventory-v2';

import type { Config, CountryScope, Item } from './types';

export type FormulaTooltip = {
  fullLabel: string;
  desc: string;
  formula: string;
  steps: string;
  titleText: string;
  source?: string;
  missingReason?: string;
  ruleVersion?: string;
};

export type SkuDecisionTrace = {
  model: 'v2' | 'legacy';
  contractVersion: string;
  ruleVersion: string;
  source: string;
  missingReasons: string[];
  qualityStatus?: DecisionQualityStatusV2;
};

export type SkuDecisionModel = {
  country?: { key: Exclude<CountryScope, 'summary'>; name: string };
  fields: InventoryDecisionField[];
  target: number;
  available: number;
  total: number;
  order: number;
  ratio: number;
  valueFor: (field: InventoryDecisionField) => unknown;
  formulaFor: (field: InventoryDecisionField) => FormulaTooltip;
  trace: SkuDecisionTrace;
};

type ModelInput = {
  item: Item;
  rows?: Item[];
  countryScope?: CountryScope;
  configs?: Config[];
  decisionRow?: DecisionRowV2;
};

const COUNTRY_SCOPES: Array<Exclude<InventoryScope, 'summary'>> = [
  'thai',
  'philippines',
  'indonesia',
  'malaysia',
  'vietnam',
];
// 汇总返单差距/下单量第一阶段仍仅面向泰/菲/印/马四个参与返单的国家
const ORDER_COUNTRY_SCOPES: Array<
  Exclude<InventoryScope, 'summary' | 'vietnam'>
> = ['thai', 'philippines', 'indonesia', 'malaysia'];

const COUNTRY_CODE_BY_SCOPE: Record<
  Exclude<CountryScope, 'summary'>,
  DecisionCountryCode
> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
  vietnam: 'VN',
};

const getSourceMetaLabel = (root: string): { label: string; versionKey?: DecisionSourceKeyV2 } | undefined => {
  switch (root) {
    case 'aggregation':
      return { label: tStatic('聚合表', 'Aggregation Table'), versionKey: 'aggregation' };
    case 'sku_return_allocation_ratio':
      return { label: tStatic('SKU 配比', 'SKU Ratio'), versionKey: 'allocation' };
    case 'target_monthly':
      return { label: tStatic('月度目标', 'Monthly Target'), versionKey: 'target' };
    case 'style_color_location':
      return { label: tStatic('款色定位', 'Style/Color Tier'), versionKey: 'location' };
    case 'daily_stock_sale_config':
      return { label: tStatic('计算配置', 'Calc Config'), versionKey: 'config' };
    case 'rule':
      return { label: tStatic('决策规则', 'Decision Rule') };
    default:
      return undefined;
  }
};

type V2FieldResolution = {
  value: unknown;
  formula?: FormulaExplanation;
  sourceFields: string[];
  missingReason?: string;
};

const uniqueText = (values: Array<string | null | undefined>) => [
  ...new Set(values.filter((value): value is string => Boolean(value))),
];

const divideOrNull = (numerator: number, denominator: number) =>
  denominator > 0 ? numerator / denominator : null;

const trendFromV2 = (sales7d: number, sales30d: number) =>
  calculateTrend(sales7d, sales30d);

const decisionCountryForScope = (
  decisionRow: DecisionRowV2,
  countryScope: Exclude<CountryScope, 'summary'>,
) =>
  decisionRow.countries.find(
    (country) => country.countryCode === COUNTRY_CODE_BY_SCOPE[countryScope],
  );

const formatSources = (
  decisionRow: DecisionRowV2,
  sourceFields: readonly string[],
) =>
  uniqueText(
    sourceFields.map((sourceField) => {
      const root = sourceField.split('.')[0];
      const meta = getSourceMetaLabel(root);
      const version = meta?.versionKey
        ? decisionRow.source.sourceVersions[meta.versionKey]
        : undefined;
      const label = meta?.label ?? root;
      return version
        ? tfStatic('{label}（{ver}）', '{label} ({ver})', { label, ver: version })
        : label;
    }),
  ).join(' · ');

const targetReasons = (
  decisionRow: DecisionRowV2,
  period: 'currentMonth' | 'nearTerm',
) =>
  uniqueText(
    decisionRow.countries
      .map((country) => tdStatic(country.target[period].reason)),
  ).join(tStatic('；', '; '));

const invalidSnapshotDateReason = (issues: DecisionRowV2['source']['issues']) => {
  const msg = issues.find((issue) => issue.code === 'invalid-snapshot-date')?.message;
  return msg
    ? tdStatic(msg)
    : tStatic('快照日期无效，断货日不计算。', 'Invalid snapshot date; stockout date skipped.');
};

const summaryFieldFromV2 = (
  decisionRow: DecisionRowV2,
  field: InventoryDecisionField,
): V2FieldResolution | undefined => {
  const { summary, suggestions } = decisionRow;
  let value: unknown;
  let formulaKey: string | undefined;
  let missingReason: string | undefined;

  switch (field.key) {
    case 'cost':
      value = decisionRow.identity.cost;
      missingReason =
        value === null
          ? tdStatic(decisionRow.source.issues.find(
              (issue) => issue.code === 'missing-cost',
            )?.message)
          : undefined;
      break;
    case 'appReorderTypePmcCategory':
      value = decisionRow.identity.pmcCategory || '冷粘';
      break;
    case 'appOrderJudgment':
      value = suggestions.legacyOrderJudgment;
      break;
    case 'dailySalesSafetyStock':
      value = summary.weightedDailySales;
      formulaKey = 'weightedDailySales';
      break;
    case 'sales30d':
      value = summary.sales30d;
      break;
    case 'sales7d':
      value = summary.sales7d;
      break;
    case 'appStyleSalesShare':
      value = '待确认';
      missingReason = tdStatic(summary.styleSalesShare.reason);
      break;
    case 'trend':
      value = trendFromV2(summary.sales7d, summary.sales30d);
      break;
    case 'totalAvailableStock':
      value = summary.available;
      break;
    case 'availableStockSaleRatioMonthly':
      value = summary.availableStockSalesRatio;
      missingReason =
        value === null
          ? tStatic('近30天销量为 0，可用库销比不计算。', '30D sales = 0; available ratio skipped.')
          : undefined;
      break;
    case 'siteStockOutDay':
      value = summary.stockoutDate;
      missingReason =
        value === null
          ? summary.sales7d <= 0
            ? tStatic('近7天销量为 0，断货日不计算。', '7D sales = 0; stockout date skipped.')
            : invalidSnapshotDateReason(decisionRow.source.issues)
          : undefined;
      break;
    case 'allocatedInTransit':
      value = summary.inbound;
      break;
    case 'siteInTransitStockPossibleOutDay':
      value = summary.availableAndInboundStockoutDate;
      missingReason =
        value === null
          ? summary.sales7d <= 0
            ? tStatic('近7天销量为 0，含在途断货日不计算。', '7D sales = 0; inbound stockout date skipped.')
            : invalidSnapshotDateReason(decisionRow.source.issues)
          : undefined;
      break;
    case 'productionInTransit':
      value = summary.production;
      break;
    case 'totalInventory':
      value = summary.totalInventory;
      formulaKey = 'totalInventory';
      break;
    case 'totalInventorySalesRatio':
      value = summary.totalStockSalesRatio;
      missingReason =
        value === null
          ? tStatic('近30天销量为 0，总库销比不计算。', '30D sales = 0; total ratio skipped.')
          : undefined;
      break;
    case 'currentMonthStyleTarget':
      value = summary.currentMonthTarget;
      missingReason =
        value === null ? targetReasons(decisionRow, 'currentMonth') : undefined;
      break;
    case 'targetCompletionStatus':
      value = summary.targetCompletionStatus;
      missingReason = targetReasons(decisionRow, 'currentMonth') || undefined;
      break;
    case 'targetJudgment':
      value = summary.targetJudgmentStatus;
      missingReason = targetReasons(decisionRow, 'currentMonth') || undefined;
      break;
    case 'appNearThreeMonthTarget':
      value = summary.nearTermTarget;
      missingReason =
        value === null ? targetReasons(decisionRow, 'nearTerm') : undefined;
      break;
    case 'targetInventoryDifference':
      value = summary.targetDifference;
      missingReason =
        value === null ? targetReasons(decisionRow, 'nearTerm') : undefined;
      break;
    case 'safetyStock':
      value = summary.safetyStock;
      formulaKey = 'safetyStock';
      break;
    case 'inventoryStatus':
      value = summary.inventoryStatus;
      formulaKey = 'inventoryStatus';
      break;
    case 'safetyStockReorderQty':
      value = suggestions.safetyReplenishment;
      break;
    case 'totalOrderStock':
      value = suggestions.stockSalesReorder;
      formulaKey = 'stockSalesReorder';
      break;
    case 'totalOrderStockSaleRatio':
      value = divideOrNull(
        summary.totalInventory + suggestions.stockSalesReorder,
        summary.weightedDailySales * 30,
      );
      break;
    case 'siteSummaryOrder':
      value = suggestions.siteSummaryOrder;
      formulaKey = 'siteSummaryOrder';
      break;
    case 'orderStockSaleRatioEstDaily':
      value = divideOrNull(
        summary.totalInventory + suggestions.siteSummaryOrder,
        summary.weightedDailySales * 30,
      );
      break;
    case 'orderStockSaleRatio30d':
      value = divideOrNull(
        summary.totalInventory + suggestions.siteSummaryOrder,
        summary.sales30d,
      );
      break;
    default:
      return undefined;
  }

  return {
    value,
    formula: formulaKey ? summary.trace.formulas[formulaKey] : undefined,
    sourceFields: summary.trace.sourceFields,
    missingReason:
      missingReason ||
      (value === null
        ? decisionRow.quality.missingReasons.map((r) => tdStatic(r)).join(tStatic('；', '; '))
        : undefined),
  };
};

const countryFieldFromV2 = (
  decisionRow: DecisionRowV2,
  countryScope: Exclude<CountryScope, 'summary'>,
  field: InventoryDecisionField,
): V2FieldResolution | undefined => {
  const country = decisionCountryForScope(decisionRow, countryScope);
  if (!country) return undefined;
  const scope = INVENTORY_SCOPE_FIELDS[countryScope];
  let value: unknown;
  let formulaKey: string | undefined;
  let missingReason: string | undefined;

  if (field.key === scope.available) value = country.metrics.available;
  else if (field.key === scope.availableRatio) {
    value = country.metrics.availableStockSalesRatio;
    missingReason =
      value === null
        ? tStatic('近30天销量为 0，可用库销比不计算。', '30D sales = 0; available ratio skipped.')
        : undefined;
  } else if (field.key === scope.overseasTransit)
    value = country.metrics.inbound;
  else if (field.key === scope.productionTransit)
    value = country.metrics.production;
  else if (field.key === scope.totalInventory) {
    value = country.metrics.totalInventory;
    formulaKey = 'totalInventory';
  } else if (field.key === scope.totalRatio) {
    value = country.metrics.totalStockSalesRatio;
    missingReason =
      value === null
        ? tStatic('近30天销量为 0，总库销比不计算。', '30D sales = 0; total ratio skipped.')
        : undefined;
  } else if (field.key === scope.sales30d) value = country.metrics.sales30d;
  else if (field.key === scope.sales7d) value = country.metrics.sales7d;
  else if (field.key === scope.dailySales) {
    value = country.metrics.weightedDailySales;
    formulaKey = 'weightedDailySales';
  } else if (field.key === scope.productPosition) {
    value = country.productPosition.value;
    missingReason = tdStatic(country.productPosition.reason) || undefined;
  } else if (field.key === scope.trend)
    value = trendFromV2(country.metrics.sales7d, country.metrics.sales30d);
  else if (field.key === scope.stockoutDate) {
    value = country.metrics.stockoutDate;
    missingReason =
      value === null
        ? country.metrics.sales7d <= 0
          ? tStatic('近7天销量为 0，断货日不计算。', '7D sales = 0; stockout date skipped.')
          : invalidSnapshotDateReason(country.sourceStatus.issues)
        : undefined;
  } else if (field.key === scope.transitStockoutDate) {
    value = country.metrics.availableAndInboundStockoutDate;
    missingReason =
      value === null
        ? country.metrics.sales7d <= 0
          ? tStatic('近7天销量为 0，含在途断货日不计算。', '7D sales = 0; inbound stockout date skipped.')
          : invalidSnapshotDateReason(country.sourceStatus.issues)
        : undefined;
  } else if (field.key === scope.safetyStock) {
    value = country.metrics.safetyStock;
    formulaKey = 'safetyStock';
  } else if (field.key === scope.inventoryStatus) {
    value = country.metrics.inventoryStatus;
    formulaKey = 'inventoryStatus';
  } else if (
    field.key === scope.safetyReorder ||
    field.key === scope.safetyReplenish
  )
    value = country.suggestions.safetyReplenishment;
  else if (field.key === scope.reorderQuantity) {
    value = country.suggestions.stockSalesReorder;
    formulaKey = 'stockSalesReorder';
  } else if (field.key === scope.reorderedRatio) {
    value = country.suggestions.reorderedStockSalesRatio;
    missingReason =
      value === null
        ? tStatic('加权日均销量为 0，返单后库销比不计算。', 'Weighted daily sales = 0; post-reorder ratio skipped.')
        : undefined;
  } else return undefined;

  return {
    value,
    formula: formulaKey ? country.trace.formulas[formulaKey] : undefined,
    sourceFields: country.trace.sourceFields,
    missingReason:
      missingReason ||
      (value === null
        ? country.sourceStatus.missingReasons.map((r) => tdStatic(r)).join(tStatic('；', '; '))
        : undefined),
  };
};

const fieldFromV2 = (
  decisionRow: DecisionRowV2,
  countryScope: CountryScope,
  field: InventoryDecisionField,
) =>
  countryScope === 'summary'
    ? summaryFieldFromV2(decisionRow, field)
    : countryFieldFromV2(decisionRow, countryScope, field);

const formulaTooltip = (
  fullLabel: string,
  explanation: FormulaExplanation,
): FormulaTooltip => {
  const displayLabel = tdStatic(fullLabel);
  const desc = tdStatic(explanation.description);
  const formula = tdStatic(explanation.formula);
  const steps = tdStatic(explanation.steps);
  return {
    fullLabel: displayLabel,
    desc,
    formula,
    steps,
    titleText: tfStatic(
      '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}',
      '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}',
      { label: displayLabel, desc, formula, steps },
    ),
  };
};

const rawCellValue = (cells: Item['cells'], field: InventoryDecisionField) => {
  const value = cells[field.key];
  if (value === undefined || value === null || value === '') return '—';
  const number = Number(value);
  if (field.type === 'currency' && Number.isFinite(number))
    return `¥${number.toFixed(2)}`;
  if (field.type === 'percentage' && Number.isFinite(number))
    return `${(number * 100).toFixed(2)}%`;
  if (field.type === 'percentage_change' && Number.isFinite(number))
    return `${number >= 0 ? '+' : ''}${(number * 100).toFixed(1)}%`;
  if (field.type === 'number' && Number.isFinite(number))
    return Number.isInteger(number)
      ? nfStatic(number)
      : number.toFixed(2);
  return String(value);
};

const countryFieldFormula = (
  field: InventoryDecisionField,
  countryName: string,
) => {
  const isEn = getActiveLocale() === 'en';
  const displayCountry = translateCountryScope(countryName);
  const displayField = tdStatic(field.label);
  if (!isEn && INVENTORY_FORMULA_NOTES[field.key])
    return INVENTORY_FORMULA_NOTES[field.key];
  if (
    ['可用库存', '海外在途', '近30天销量', '近7天销量', '产品定位'].includes(
      field.label,
    )
  ) {
    return tfStatic(
      '来源：{country}站点「{field}」。',
      'Source: {country} site "{field}".',
      { country: displayCountry, field: displayField },
    );
  }
  if (field.label === '可用库销比')
    return tStatic(
      '站点可用库销比 = 该站可用库存 ÷ 该站近30天销量；近30天销量为 0 时不计算。',
      'Avail Ratio = Site Avail Stock / 30D Sales (skipped if 30D Sales = 0).',
    );
  if (field.label === '总库存')
    return tStatic(
      '站点总库存 = 站点可用库存 + 海外在途 + 分配至该站的生产在途。',
      'Site Total Stock = Site Avail + Overseas Transit + Site Allocated Prod.',
    );
  if (field.label === '总库销比')
    return tStatic(
      '站点总库销比 = 站点总库存 ÷ 该站近30天销量；近30天销量为 0 时不计算。',
      'Total Ratio = Site Total Stock / 30D Sales (skipped if 30D Sales = 0).',
    );
  if (field.label === '生产在途' || field.label === '采购生产' || field.label === '分到生产')
    return tStatic(
      '站点分到生产 = 同快照四国补货按缺口预测分配至该站的生产数量；共享余池不计入单国。',
      'Site Allocated Prod = Quantity allocated to this site by 4-site replenishment gap forecast; Shared Pool excluded.',
    );
  if (field.label === '变化趋势')
    return tStatic(
      '变化趋势 = 近7天销量 × 30 ÷ 7 ÷ 近30天销量 − 1；近7天销量小于 10 或近30天销量为 0 时不计算。',
      'Trend = (7D Sales * 30 / 7 / 30D Sales) - 1 (skipped if 7D < 10 or 30D = 0).',
    );
  if (field.label === '站点库存断货日')
    return tStatic(
      '站点库存断货日 = 快照日期 + 可用库存 × 7 ÷ 近7天销量；近7天销量为 0 时显示“近7天销量为0”。',
      'Site Stockout Date = Snapshot Date + Avail * 7 / 7D Sales (shows "7D Sales = 0" if zero).',
    );
  if (field.label === '站点+在途库存可能断货日')
    return tStatic(
      '站点+在途库存可能断货日 = 快照日期 +（可用库存 + 海外在途）× 7 ÷ 近7天销量；近7天销量为 0 时不计算。',
      'Avail+Transit Stockout Date = Snapshot Date + (Avail + Transit) * 7 / 7D Sales (skipped if 7D = 0).',
    );
  if (field.label === '安全库存')
    return tStatic(
      '安全库存由服务系数、需求波动、补货提前期、固定系数及基础覆盖天数计算；参数来自库销配置。',
      'Safety Stock is derived from service factor, demand variability, lead time, fixed factor, and base coverage days from config.',
    );
  if (field.label === '库存情况')
    return tStatic(
      '库存情况按可用库存+海外在途、安全库存、近7天日均销量和总库存依次判断。',
      'Inventory status is evaluated from Avail + Transit, Safety Stock, 7D Daily Sales, and Total Inventory.',
    );
  if (field.label.startsWith('安全库存补充数'))
    return tStatic(
      '安全库存补充数 = max(0, 安全库存 − 可用库存 − 海外在途)。',
      'Safety Stock Replenish = max(0, Safety Stock - Avail - Overseas Transit).',
    );
  if (
    field.label.includes('库销需返单') ||
    field.label.includes('销量返单') ||
    field.label.includes('销量缺口')
  )
    return tStatic(
      '销量返单缺口 = (可用库存 + 海外在途) − 加权日均销量 × 国家周转天数；为负时表示存在缺口。',
      'Sales Reorder Gap = (Avail + Transit) - Weighted Daily * Site Turnover Days (negative indicates shortage).',
    );
  if (field.label === '返单后库销比')
    return tStatic(
      '返单后库销比 =（站点总库存 + 建议返单量）÷（预估日均销量 × 30）。',
      'Post-Reorder Ratio = (Site Total Stock + Suggested Reorder) / (Est. Daily Sales * 30).',
    );
  if (INVENTORY_FORMULA_NOTES[field.key]) {
    return tdStatic(INVENTORY_FORMULA_NOTES[field.key]);
  }
  return tfStatic(
    '来源：{country}站点「{field}」。',
    'Source: {country} site "{field}".',
    { country: displayCountry, field: displayField },
  );
};

export const createSkuDecisionModel = ({
  item,
  rows = [],
  countryScope = 'summary',
  configs = [],
  decisionRow,
}: ModelInput): SkuDecisionModel => {
  const scope = INVENTORY_SCOPE_FIELDS[countryScope];
  const isCountry = countryScope !== 'summary';
  const country = isCountry
    ? { key: countryScope, name: scope.label }
    : undefined;
  const fields = getInventoryDecisionFields(countryScope);
  const cells = item.cells;
  const v9Decision = resolveV9CellDecision(cells, countryScope);
  const useV9Decision = v9Decision.supported && v9Decision.ready;
  const isAggregatedGroup =
    item.id.startsWith('SPU-') ||
    item.id.startsWith('COLOR-') ||
    /\d+\s*码汇总/.test(String(cells.size ?? ''));
  const compatibleDecisionRow =
    decisionRow?.legacyRowId === item.id ? decisionRow : undefined;
  const scopedDecisionCountry =
    compatibleDecisionRow && countryScope !== 'summary'
      ? decisionCountryForScope(compatibleDecisionRow, countryScope)
      : undefined;
  const numberAt = (key: string) => Number(cells[key] || 0);
  const configNumber = (
    configCountry: string,
    code: string,
    fallback: number,
  ) => {
    const config = configs.find(
      (entry) =>
        entry.country === configCountry &&
        entry.code === code &&
        entry.enabled !== false,
    );
    const candidate = Number(config?.value ?? config?.textValue);
    return Number.isFinite(candidate) ? candidate : fallback;
  };
  const target = configNumber(
    '全局',
    'order_inventory_sales_ratio_control',
    3.8,
  );

  const semanticFormulaFor = (
    field: InventoryDecisionField,
  ): FormulaTooltip | undefined => {
    const availableValue = numberAt(scope.available);
    const transitValue = numberAt(scope.overseasTransit);
    const totalValue = numberAt(scope.totalInventory);
    const sales30Value = numberAt(scope.sales30d);
    const sales7Value = numberAt(scope.sales7d);
    const safetyValue = numberAt(scope.safetyStock);
    const totalRatioValue =
      cells[scope.totalRatio] === null ||
      cells[scope.totalRatio] === undefined ||
      sales30Value <= 0
        ? null
        : numberAt(scope.totalRatio);

    if (field.label === '库存情况') {
      return formulaTooltip(
        field.label,
        explainInventoryStatus(
          {
            availableAndTransit: availableValue + transitValue,
            totalInventory: totalValue,
            dailySales7d: sales7Value / 7,
            safetyStock: safetyValue,
          },
          country ? `${country.name}站` : '汇总',
        ),
      );
    }
    if (field.key === 'appOrderJudgment') {
      const style = String(cells.appSpu || '');
      const color = String(cells.color || '');
      const groupRows = (rows.length ? rows : [item]).filter(
        (row) =>
          String(row.cells.appSpu || '') === style &&
          String(row.cells.color || '') === color,
      );
      const orderedSku = groupRows.filter(
        (row) => Number(row.cells.totalOrderStock || 0) > 0,
      ).length;
      const siteOrder = groupRows.reduce(
        (sum, row) => sum + Number(row.cells.siteSummaryOrder || 0),
        0,
      );
      return formulaTooltip(
        field.label,
        explainOrderJudgment(
          {
            totalSku: groupRows.length,
            orderedSku,
            siteOrder,
            unorderedThreshold: configNumber(
              '全局',
              'unordered_sku_threshold',
              4,
            ),
            demandThreshold: configNumber(
              '全局',
              'site_demand_threshold',
              1100,
            ),
          },
          style,
          color,
        ),
      );
    }
    if (field.key === 'siteSummaryOrder')
      return formulaTooltip(
        field.label,
        explainSiteSummaryOrder(
          ORDER_COUNTRY_SCOPES.map((entry) =>
            numberAt(INVENTORY_SCOPE_FIELDS[entry].reorderQuantity),
          ) as [number, number, number, number],
        ),
      );
    if (field.key === 'totalOrderStock') {
      const productionInTransit = numberAt(scope.productionTransit);
      const countryGaps = ORDER_COUNTRY_SCOPES.map((entry) => {
        const entryScope = INVENTORY_SCOPE_FIELDS[entry];
        const availInbound =
          numberAt(entryScope.available) +
          numberAt(entryScope.overseasTransit);
        const w30 = configNumber(entryScope.label, 'sales_30d_weight', 0.6);
        const w7 = configNumber(entryScope.label, 'sales_7d_weight', 0.4);
        const s30 = numberAt(entryScope.sales30d);
        const s7 = numberAt(entryScope.sales7d);
        const daily = calculateWeightedDailySales(s30, s7, w30, w7);
        const turnoverDays = configNumber(
          entryScope.label,
          'turnover_days',
          DEFAULT_NATIONAL_TURNOVER_DAYS[entry] ?? 110,
        );
        return calculateTurnoverDaysReorderGap({
          availableAndInbound: availInbound,
          weightedDailySales: daily,
          turnoverDays,
        });
      });
      return formulaTooltip(
        field.label,
        explainSummaryReorderFromGaps(productionInTransit, countryGaps, 20),
      );
    }
    if (field.key === 'appNearThreeMonthTarget')
      return formulaTooltip(
        field.label,
        explainNearThreeMonthTarget(
          ORDER_COUNTRY_SCOPES.map((entry) =>
            numberAt(INVENTORY_SCOPE_FIELDS[entry].nearThreeTarget),
          ) as [number, number, number, number],
        ),
      );
    if (field.key === 'targetInventoryDifference')
      return formulaTooltip(
        field.label,
        explainTargetDifference(
          ORDER_COUNTRY_SCOPES.map((entry) =>
            numberAt(INVENTORY_SCOPE_FIELDS[entry].targetDifference),
          ) as [number, number, number, number],
        ),
      );
    if (field.label === '安全库存') {
      return formulaTooltip(
        field.label,
        explainSafetyStock(
          country ? sales7Value / 7 : numberAt(scope.dailySales),
          configNumber('全局', 'safety_service_factor', 2.33),
          configNumber('全局', 'demand_variability_factor', 0.5),
          configNumber('全局', 'replenishment_lead_time', 60),
          configNumber('全局', 'safety_fixed_factor', 4),
          configNumber('全局', 'base_coverage_days', 70),
        ),
      );
    }
    if (country && (field.key === scope.productionTransit || field.label === '生产在途' || field.label === '采购生产')) {
      const prodInTransit = numberAt(scope.productionTransit);
      const totalProd = numberAt(INVENTORY_SCOPE_FIELDS.summary.productionTransit) || Number(cells.productionInTransit || 0);
      return formulaTooltip(
        field.label,
        explainProductionAllocation(prodInTransit, totalProd, country.name),
      );
    }
    if (field.key === scope.availableRatio) {
      return formulaTooltip(
        field.label,
        explainAvailableStockSalesRatio(availableValue, sales30Value, country ? `${country.name}站` : '汇总'),
      );
    }
    if (field.key === scope.totalRatio) {
      return formulaTooltip(
        field.label,
        explainTotalStockSalesRatio(totalValue, sales30Value, country ? `${country.name}站` : '汇总'),
      );
    }
    if (field.key === scope.trend) {
      return formulaTooltip(
        field.label,
        explainTrend(sales7Value, sales30Value, country ? `${country.name}站` : '汇总'),
      );
    }
    if (field.key === scope.stockoutDate) {
      const snapshotDate = String(cells.dataDate || item.cells?.dataDate || '');
      const stockoutDate = String(cells[scope.stockoutDate] || '');
      return formulaTooltip(
        field.label,
        explainStockoutDate(availableValue, sales7Value, snapshotDate, stockoutDate, country ? `${country.name}站` : '汇总'),
      );
    }
    if (field.key === scope.transitStockoutDate) {
      const snapshotDate = String(cells.dataDate || item.cells?.dataDate || '');
      const stockoutDate = String(cells[scope.transitStockoutDate] || '');
      return formulaTooltip(
        field.label,
        explainAvailableAndInboundStockoutDate(availableValue + transitValue, sales7Value, snapshotDate, stockoutDate, country ? `${country.name}站` : '汇总'),
      );
    }
    if (country && field.key === scope.reorderQuantity) {
      const w30 = configNumber(country.name, 'sales_30d_weight', 0.6);
      const w7 = configNumber(country.name, 'sales_7d_weight', 0.4);
      const weightedDailySales = calculateWeightedDailySales(
        sales30Value,
        sales7Value,
        w30,
        w7,
      );
      const turnoverDays = configNumber(
        country.name,
        'turnover_days',
        DEFAULT_NATIONAL_TURNOVER_DAYS[countryScope] ?? 110,
      );
      const availInbound = availableValue + transitValue;
      return formulaTooltip(
        field.label,
        explainTurnoverDaysReorderGap(
          { availableAndInbound: availInbound, weightedDailySales, turnoverDays },
          `${country.name}站`,
        ),
      );
    }
    return undefined;
  };

  const legacyFormulaFor = (field: InventoryDecisionField): FormulaTooltip => {
    const semanticFormula = semanticFormulaFor(field);
    if (semanticFormula) return semanticFormula;
    const isEn = getActiveLocale() === 'en';
    const fullLabel = tdStatic(field.label);
    const rawDescription = country
      ? countryFieldFormula(field, country.name)
      : INVENTORY_FORMULA_NOTES[field.key]
        ? tdStatic(INVENTORY_FORMULA_NOTES[field.key])
        : tfStatic('来源：汇总「{field}」。', 'Source: Summary "{field}".', { field: fullLabel });
    const desc = rawDescription.replace(/^计算逻辑：|^Formula:\s*/, '');
    const value = rawCellValue(cells, field);
    const displayValue = tdStatic(value);
    const sumCountryRole = (
      role:
        | 'available'
        | 'overseasTransit'
        | 'productionTransit'
        | 'sales30d'
        | 'sales7d',
    ) =>
      COUNTRY_SCOPES.map((entry) =>
        numberAt(INVENTORY_SCOPE_FIELDS[entry][role]),
      );
    let formula = '';
    let steps = '';

    if (field.key === scope.availableRatio) {
      const available = numberAt(scope.available);
      const sales30d = numberAt(scope.sales30d);
      formula = tStatic(
        '可用库销比 = 站点可用库存 ÷ 近30天销量',
        'Avail Ratio = Site Avail Stock / 30D Sales',
      );
      steps =
        sales30d > 0
          ? tfStatic(
              '(可用库存{avail} ÷ 近30天销量{sales}) = {ratio} 月',
              '(Avail {avail} / 30D Sales {sales}) = {ratio} mo',
              { avail: nfStatic(available), sales: nfStatic(sales30d), ratio: (available / sales30d).toFixed(2) },
            )
          : tStatic('近30天销量为 0，可用库销比跳过计算', '30D sales = 0; available ratio skipped');
    } else if (field.key === scope.totalInventory) {
      const available = numberAt(scope.available);
      const transit = numberAt(scope.overseasTransit);
      const production = numberAt(scope.productionTransit);
      if (countryScope === 'vietnam') {
        formula = tStatic(
          '站点总库存 = 站点可用库存 + 海外在途（越南暂不参与四国生产池分配）',
          'Site Total Stock = Site Avail + Overseas Transit (Vietnam excluded from 4-site production pool)',
        );
        steps = tfStatic(
          '可用库存({avail}) + 海外在途({transit}) = {total}',
          'Avail ({avail}) + Overseas Transit ({transit}) = {total}',
          { avail: nfStatic(available), transit: nfStatic(transit), total: (available + transit).toFixed(1) },
        );
      } else if (country) {
        formula = tStatic(
          '站点总库存 = 站点可用库存 + 海外在途 + 分到生产（不含共享余池）',
          'Site Total Stock = Site Avail + Overseas Transit + Allocated Prod (excl. Shared Pool)',
        );
        steps = tfStatic(
          '可用库存({avail}) + 海外在途({transit}) + 分到生产({prod}) = {total}',
          'Avail ({avail}) + Transit ({transit}) + Allocated Prod ({prod}) = {total}',
          {
            avail: nfStatic(available),
            transit: nfStatic(transit),
            prod: nfStatic(production),
            total: (available + transit + production).toFixed(1),
          },
        );
      } else {
        formula = tStatic(
          '全链总库存 = 站点可用库存 + 海外在途 + 采购生产（全池）',
          'Total Inventory = Site Avail + Overseas Transit + Purchase Pool (Total)',
        );
        steps = tfStatic(
          '可用库存({avail}) + 海外在途({transit}) + 采购生产({prod}) = {total}',
          'Avail ({avail}) + Transit ({transit}) + Purchase Pool ({prod}) = {total}',
          {
            avail: nfStatic(available),
            transit: nfStatic(transit),
            prod: nfStatic(production),
            total: (available + transit + production).toFixed(1),
          },
        );
      }
    } else if (field.key === scope.totalRatio) {
      const total = numberAt(scope.totalInventory);
      const sales30d = numberAt(scope.sales30d);
      formula = tStatic(
        '总库销比 = 总库存 ÷ 近30天销量',
        'Total Ratio = Total Inventory / 30D Sales',
      );
      steps =
        sales30d > 0
          ? tfStatic(
              '(总库存{total} ÷ 近30天销量{sales}) = {ratio} 月',
              '(Total {total} / 30D Sales {sales}) = {ratio} mo',
              { total: total.toFixed(1), sales: nfStatic(sales30d), ratio: (total / sales30d).toFixed(2) },
            )
          : tStatic('近30天销量为 0，总库销比跳过计算', '30D sales = 0; total ratio skipped');
    } else if (!country && field.key === scope.available) {
      const entries = COUNTRY_SCOPES.map((entry) => ({
        name: translateCountryScope(INVENTORY_SCOPE_FIELDS[entry].label),
        value: numberAt(INVENTORY_SCOPE_FIELDS[entry].available),
      }));
      const totalAvailable = entries.reduce((sum, entry) => sum + entry.value, 0);
      formula = tfStatic(
        '本地库存 = {names} 各国可用库存加总',
        'Local Stock = Sum of Available Stock ({names})',
        { names: entries.map((e) => e.name).join(' + ') },
      );
      steps = tfStatic(
        '{parts} = {total} 件',
        '{parts} = {total} pcs',
        { parts: entries.map((e) => `${e.name}(${nfStatic(e.value)})`).join(' + '), total: nfStatic(totalAvailable) },
      );
    } else if (!country && field.key === 'productionInTransit') {
      const production = numberAt(scope.productionTransit);
      const isReady = readFourCountryProductionAllocation(cells) !== null;
      if (isReady) {
        const entries = ORDER_COUNTRY_SCOPES.map((entry) => {
          const rawCode = COUNTRY_CODE_BY_SCOPE[entry];
          const allocatedVal = isReplenishmentV9Country(rawCode)
            ? (readFourCountryProductionAllocation(cells, rawCode) ?? 0)
            : 0;
          return {
            name: translateCountryScope(INVENTORY_SCOPE_FIELDS[entry].label),
            value: allocatedVal,
          };
        });
        const allocated = entries.reduce((sum, entry) => sum + entry.value, 0);
        const sharedPool =
          readFourCountryUnallocatedPool(cells) ?? Math.max(0, production - allocated);
        formula = tStatic(
          '采购生产（全池） = 四国已分生产 + 共享余池',
          'Purchase Pool (Total) = 4-Site Allocated Prod + Shared Pool',
        );
        steps = tfStatic(
          '四国已分 {parts} = {alloc} 件，共享余池 {pool} 件，合计 {total} 件',
          '4-Site Allocated {parts} = {alloc} pcs + Shared Pool {pool} pcs = {total} pcs',
          {
            parts: entries.map((e) => `${e.name}(${nfStatic(e.value)})`).join(' + '),
            alloc: nfStatic(allocated),
            pool: nfStatic(sharedPool),
            total: nfStatic(production),
          },
        );
      } else {
        formula = tStatic(
          '采购生产（全池） = 表5A采购生产总量',
          'Purchase Pool (Total) = T5A Purchase Production Total',
        );
        steps = tfStatic(
          '当前四国补货分货未就绪，采购生产全池 {total} 件',
          '4-site allocation not ready; total purchase pool = {total} pcs',
          { total: nfStatic(production) },
        );
      }
    } else if (
      !country &&
      [
        'allocatedInTransit',
        'sales30d',
        'sales7d',
      ].includes(field.key)
    ) {
      const role =
        field.key === 'allocatedInTransit'
          ? 'overseasTransit'
          : (field.key as 'sales30d' | 'sales7d');
      const entries = COUNTRY_SCOPES.map((entry) => ({
        name: translateCountryScope(INVENTORY_SCOPE_FIELDS[entry].label),
        value: numberAt(INVENTORY_SCOPE_FIELDS[entry][role]),
      }));
      const totalRole = entries.reduce((sum, entry) => sum + entry.value, 0);
      formula = tfStatic(
        '{label} = {names} 各国{label}加总',
        '{label} = Sum across {names}',
        { label: fullLabel, names: entries.map((e) => e.name).join(' + ') },
      );
      steps = tfStatic(
        '{parts} = {total} 件',
        '{parts} = {total} pcs',
        { parts: entries.map((e) => `${e.name}(${nfStatic(e.value)})`).join(' + '), total: nfStatic(totalRole) },
      );
    } else if (field.key === scope.trend) {
      const sales7d = numberAt(scope.sales7d);
      const sales30d = numberAt(scope.sales30d);
      formula = tStatic(
        '变化趋势 = IF(近7天销量 < 10, "-", (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1)',
        'Trend = IF(7D < 10, "-", (7D Sales * 30 / 7) / 30D Sales - 1)',
      );
      steps =
        sales7d >= 10 && sales30d > 0
          ? tfStatic(
              '(近7天销量{s7} × 30 ÷ 7 = {proj}) ÷ 近30日销{s30} − 1 = {pct}%',
              '(7D {s7} * 30 / 7 = {proj}) / 30D {s30} - 1 = {pct}%',
              {
                s7: sales7d,
                proj: ((sales7d * 30) / 7).toFixed(1),
                s30: sales30d,
                pct: ((((sales7d * 30) / 7) / sales30d - 1) * 100).toFixed(1),
              },
            )
          : tfStatic(
              '近7天销量({s7}) < 10 或 近30天销量({s30}) = 0，不满足趋势计算门槛',
              '7D sales ({s7}) < 10 or 30D sales ({s30}) = 0; below trend threshold',
              { s7: sales7d, s30: sales30d },
            );
    } else if (
      field.key === scope.stockoutDate ||
      field.key === scope.transitStockoutDate
    ) {
      const includeTransit = field.key === scope.transitStockoutDate;
      const available = numberAt(scope.available);
      const transit = includeTransit ? numberAt(scope.overseasTransit) : 0;
      const sales7d = numberAt(scope.sales7d);
      formula = includeTransit
        ? tStatic(
            '包含在途断货日 = 当前日期 + (可用库存 + 海外在途 ÷ 近7日日均销量) 天',
            'Inbound Stockout Date = Snapshot + ((Avail + Transit) / 7D Daily Avg) days',
          )
        : tStatic(
            '断货预估日 = 当前日期 + (可用库存 ÷ 近7日日均销量) 天',
            'Est. Stockout Date = Snapshot + (Avail / 7D Daily Avg) days',
          );
      steps =
        sales7d > 0
          ? tfStatic(
              '{numer} ÷ 近7日日均销({daily}件/天) = 可支撑{days}天 ➔ 预估支撑至 {date}',
              '{numer} / 7D Daily Avg ({daily} pcs/d) = {days}d coverage -> Est. until {date}',
              {
                numer: includeTransit
                  ? tfStatic('(可用{a} + 在途{t})', '(Avail {a} + Transit {t})', { a: available, t: transit })
                  : tfStatic('可用库存({a})', 'Avail ({a})', { a: available }),
                daily: (sales7d / 7).toFixed(2),
                days: Math.round((available + transit) / (sales7d / 7)),
                date: displayValue,
              },
            )
          : tStatic('近7天销量为 0，暂无消耗风险', '7D sales = 0; no depletion forecast');
    } else if (
      field.label.includes('目标判断') ||
      field.label.includes('目标完成情况')
    ) {
      const targetValue =
        numberAt('currentMonthStyleTarget') ||
        numberAt('appNearThreeMonthTarget');
      const sales30d = numberAt('sales30d');
      formula = tStatic(
        '目标完成率 = 近30天销量 ÷ 月度目标销量 (≥100% 超额, ≥80% 正常推进, <80% 进度滞后)',
        'Target Attainment = 30D Sales / Monthly Target (>=100% Exceeded, >=80% On Track, <80% Behind)',
      );
      steps =
        targetValue > 0
          ? tfStatic(
              '近30天销量({sales}) ÷ 月度目标({target}) = {pct}% ➔ 进度判定为【{status}】',
              '30D Sales ({sales}) / Target ({target}) = {pct}% -> [{status}]',
              { sales: sales30d, target: targetValue, pct: ((sales30d / targetValue) * 100).toFixed(1), status: displayValue },
            )
          : tStatic('月度销售目标未设定 ➔ 默认判定为【无目标】', 'Monthly target unset -> [No Target]');
    } else if (
      field.key === scope.safetyReorder ||
      field.key === scope.safetyReplenish
    ) {
      const safety = numberAt(scope.safetyStock);
      const available = numberAt(scope.available);
      const transit = numberAt(scope.overseasTransit);
      formula = tfStatic(
        '{label} = max(0, 安全库存 − 站点可用库存 − 在途库存)',
        '{label} = max(0, Safety Stock - Avail - Overseas Transit)',
        { label: fullLabel },
      );
      steps = tfStatic(
        'max(0, 安全库存{s} − 可用{a} − 在途{t}) = {res} 件',
        'max(0, Safety {s} - Avail {a} - Transit {t}) = {res} pcs',
        { s: safety.toFixed(1), a: available, t: transit, res: Math.max(0, safety - available - transit).toFixed(0) },
      );
    } else if (
      field.key === scope.reorderedRatio ||
      field.key === 'orderStockSaleRatioEstDaily' ||
      field.key === 'orderStockSaleRatio30d'
    ) {
      const total = numberAt(scope.totalInventory);
      const order = numberAt(scope.reorderQuantity);
      const sales30d = numberAt(scope.sales30d);
      const daily =
        numberAt(scope.dailySales) || (sales30d > 0 ? sales30d / 30 : 0);
      formula = country
        ? tStatic('返单后库销比 = (当前总库存 + 建议返单量) ÷ (预估日均销量 × 30)', 'Post-Reorder Ratio = (Total + Suggested Reorder) / (Est. Daily * 30)')
        : tStatic('下单后库销比 = (当前总库存 + 建议下单量) ÷ (预估日均销量 × 30)', 'Post-Order Ratio = (Total + Suggested Order) / (Est. Daily * 30)');
      steps =
        daily > 0
          ? tfStatic(
              '(当前总库存{total} + 建议量{order}) ÷ (预估日均销{daily} × 30) = {ratio} 月',
              '(Total {total} + Order {order}) / (Est. Daily {daily} * 30) = {ratio} mo',
              { total: total.toFixed(1), order, daily: daily.toFixed(2), ratio: ((total + order) / (daily * 30)).toFixed(2) },
            )
          : tfStatic('当前结果 ➔ {val}', 'Result -> {val}', { val: displayValue });
    } else if (field.key === 'appReorderTypePmcCategory') {
      formula = tStatic('工艺分类：鞋类生产工艺（冷粘 / 注塑）', 'Construction Category: Footwear Process (Cemented / Injected)');
      steps = tfStatic(
        '根据品类与生产主档工艺识别 ➔ 工艺归属为【{val}】',
        'Matched from product master data -> [{val}]',
        { val: tdStatic(value === '—' ? '冷粘' : value) },
      );
    } else if (field.key === 'cost') {
      formula = tStatic('核算逻辑：系统录入的单 SKU 采购单价', 'Cost Logic: Unit purchase price per SKU');
      steps = tfStatic('基础维度数据直取 ➔ 单价: {val}', 'Direct from master field -> Unit Price: {val}', { val: displayValue });
    } else if (field.key === 'dailySalesSafetyStock') {
      formula = tStatic('日均销量 = 近30日加权日均销 + 近7日加权日均销', 'Daily Avg Sales = Weighted 30D Daily + Weighted 7D Daily');
      steps = tfStatic(
        '(近30日销{s30} ÷ 30 × 权重) + (近7日销{s7} ÷ 7 × 权重) = {val} 件/天',
        '(30D {s30} / 30 * W30) + (7D {s7} / 7 * W7) = {val} pcs/d',
        { s30: numberAt('sales30d'), s7: numberAt('sales7d'), val: displayValue },
      );
    } else if (field.label.includes('销量')) {
      formula = tStatic('统计逻辑：全站点前台实际交易出库单据在指定周期内的数量加总', 'Sales Logic: Sum of outbound fulfilled order quantities across active sites within period');
      steps = tfStatic('指定统计周期内交易单据累计 ➔ 总销 {qty} 件', 'Period outbound sales cumulative -> {qty} pcs', { qty: nfStatic(numberAt(field.key)) });
    } else if (field.key === 'appStyleSalesShare') {
      formula = tStatic(
        '占比公式 = 单 SKU 近30日销量 ÷ 所属款号(SPU)下所有 SKU 近30日总销量',
        'Share = Single SKU 30D Sales / Style (SPU) Total 30D Sales',
      );
      steps = tfStatic('单SKU销量 ÷ 所属SPU全码总销量 = {val}', 'SKU Sales / SPU Total Sales = {val}', { val: displayValue });
    } else if (field.key === 'currentMonthStyleTarget') {
      formula = tStatic('当月款号目标 = 算法根据月度总目标分摊给当前款号的配额', 'Monthly Style Target = Allocated monthly quota for this style');
      steps = tfStatic('月度目标分摊 ➔ 当月目标量: {qty} 件', 'Monthly target quota -> {qty} pcs', { qty: numberAt(field.key).toFixed(2) });
    } else if (field.label.includes('定位')) {
      formula = tStatic(
        '定位判定：根据近30天动销速度与生命周期排名划分（主推款/常规款/畅销款/淘汰款）',
        'Tier Rule: Classified by 30D velocity & lifecycle rank (Hero / Core / Normal / Discontinued)',
      );
      steps = tfStatic('算法规则匹配 ➔ 动态定位归属【{val}】', 'Matched tier -> [{val}]', { val: displayValue });
    } else {
      formula = isEn ? `Logic: ${fullLabel} = ${desc}` : `规则逻辑：${fullLabel} = ${desc}`;
      steps = isEn ? `Evaluated -> ${displayValue}` : `${fullLabel}当前代入算得 ➔ ${displayValue}`;
    }
    return {
      fullLabel,
      desc,
      formula,
      steps,
      titleText: tfStatic(
        '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}',
        '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}',
        { label: fullLabel, desc, formula, steps },
      ),
    };
  };

  const valueFor = (field: InventoryDecisionField) => {
    if (!compatibleDecisionRow) {
      if (cells[field.key] !== undefined) return cells[field.key];
      if (field.key === scope.trend) {
        return calculateTrend(numberAt(scope.sales7d), numberAt(scope.sales30d));
      }
      return cells[field.key];
    }
    const resolution = fieldFromV2(compatibleDecisionRow, countryScope, field);
    if (resolution) return resolution.value;
    if (cells[field.key] !== undefined) return cells[field.key];
    if (field.key === scope.trend) {
      return calculateTrend(numberAt(scope.sales7d), numberAt(scope.sales30d));
    }
    return cells[field.key];
  };

  const formulaFor = (field: InventoryDecisionField): FormulaTooltip => {
    const isEn = getActiveLocale() === 'en';
    const wideFieldExplanation = explainFourCountryReplenishmentWideField(cells, field.key);
    if (wideFieldExplanation) {
      let steps = wideFieldExplanation.steps;
      if (isAggregatedGroup) {
        const isColorGroup =
          item.id.startsWith('COLOR-') ||
          (Boolean(cells.color) && !item.id.startsWith('SPU-'));
        const groupKindLabel = isColorGroup
          ? tStatic('色级聚合', 'Color Agg')
          : tStatic('款级聚合', 'Style Agg');
        const targetSpu = String(cells.appSpu || '').trim();
        const targetColor = String(cells.color || '').trim();
        const groupRows = rows.filter((row) => {
          if (row.id.startsWith('SPU-') || row.id.startsWith('COLOR-')) return false;
          if (targetSpu && String(row.cells?.appSpu || '').trim() !== targetSpu) return false;
          if (isColorGroup && targetColor && String(row.cells?.color || '').trim() !== targetColor) {
            return false;
          }
          return true;
        });
        const readyGroupRows = groupRows.filter((row) => row.cells?.q8Status === 'ready');
        const countryMatch = /^q8(TH|PH|ID|MY)(.+)$/.exec(field.key);
        const fmt = (val: unknown) => {
          const parsed = Number(val);
          return Number.isFinite(parsed)
            ? nfStatic(parsed, { maximumFractionDigits: 2 })
            : '—';
        };
        if (countryMatch && readyGroupRows.length > 1) {
          const [, cc, suffix] = countryMatch;
          const countryNames: Record<string, string> = {
            TH: '泰国',
            PH: '菲律宾',
            ID: '印度尼西亚',
            MY: '马来西亚',
          };
          const cName = translateCountryScope(countryNames[cc] || cc);
          const riskKey = `q8${cc}RiskStatus`;
          const activeRows = readyGroupRows.filter((r) => r.cells?.[riskKey] !== 'ELIMINATED');
          const elimCount = readyGroupRows.length - activeRows.length;
          if (suffix === 'RealDaily') {
            steps = tfStatic(
              '[{kind} · {total}码] {country}保留 {active} 码真实日均累加（已排除 {elim} 码淘汰）= {val} 双/天',
              '[{kind} · {total} sizes] {country} active {active}-size daily sum ({elim} discontinued excluded) = {val} prs/d',
              { kind: groupKindLabel, total: readyGroupRows.length, country: cName, active: activeRows.length, elim: elimCount, val: fmt(cells[field.key]) },
            );
          } else if (suffix === 'TargetShare') {
            const pct = Number.isFinite(Number(cells[field.key]))
              ? `${(Number(cells[field.key]) * 100).toFixed(2)}%`
              : '—';
            steps = tfStatic(
              '[{kind} · {total}码] {country}保留 {active} 码目标份额累加 = {pct}',
              '[{kind} · {total} sizes] {country} active {active}-size target share sum = {pct}',
              { kind: groupKindLabel, total: readyGroupRows.length, country: cName, active: activeRows.length, pct },
            );
          } else if (suffix === 'PredictedAllocation') {
            const poolText = fmt(cells.q8UnallocatedPool);
            steps = tfStatic(
              '[{kind} · {total}码] {country}组内各码预测分货累加 = {val} 双；组内共享余池合计 {pool} 双',
              '[{kind} · {total} sizes] {country} allocated prod sum = {val} prs; Shared Pool = {pool} prs',
              { kind: groupKindLabel, total: readyGroupRows.length, country: cName, val: fmt(cells[field.key]), pool: poolText },
            );
          } else if (suffix === 'OrderQuantity') {
            const orderingSkus = readyGroupRows.filter(
              (r) => Number(r.cells?.[field.key] || 0) > 0,
            ).length;
            const nextDate = String(cells[`q8${cc}NextOrderDate`] || '').trim();
            steps = tfStatic(
              '[{kind} · {total}码] {country}组内 {ordering} 码需下单，建议下单累加 = {val} 双{datePart}',
              '[{kind} · {total} sizes] {country} {ordering} sizes to order, total = {val} prs{datePart}',
              {
                kind: groupKindLabel,
                total: readyGroupRows.length,
                country: cName,
                ordering: orderingSkus,
                val: fmt(cells[field.key]),
                datePart: nextDate
                  ? tfStatic('（最早下单日 {d}）', ' (earliest order {d})', { d: nextDate })
                  : '',
              },
            );
          } else if (suffix === 'LostSales') {
            steps = tfStatic(
              '[{kind} · {total}码] {country}保留 {active} 码损失销量累加 = {val} 双',
              '[{kind} · {total} sizes] {country} active {active}-size lost sales sum = {val} prs',
              { kind: groupKindLabel, total: readyGroupRows.length, country: cName, active: activeRows.length, val: fmt(cells[field.key]) },
            );
          } else if (suffix === 'StockoutDays') {
            const totalSkuDays = activeRows.reduce(
              (sum, r) => sum + (Number(r.cells?.[field.key]) || 0),
              0,
            );
            steps = tfStatic(
              '[{kind} · {total}码] {base}（组内累计 {skuDays} SKU·天）',
              '[{kind} · {total} sizes] {base} (total {skuDays} SKU-days)',
              { kind: groupKindLabel, total: readyGroupRows.length, base: tdStatic(wideFieldExplanation.steps), skuDays: fmt(totalSkuDays) },
            );
          } else if (suffix === 'FirstStockoutDate') {
            const val = String(cells[field.key] || '').trim();
            steps = tfStatic(
              '[{kind} · {total}码] {country}保留非封存码最早缺货日：{date}',
              '[{kind} · {total} sizes] {country} earliest non-held stockout date: {date}',
              {
                kind: groupKindLabel,
                total: readyGroupRows.length,
                country: cName,
                date: val || tStatic('推演窗口内不会断货', 'No stockout within forecast window'),
              },
            );
          } else if (suffix === 'NextOrderDate') {
            const val = String(cells[field.key] || '').trim();
            steps = tfStatic(
              '[{kind} · {total}码] {country}组内需下单码最早下单日：{date}',
              '[{kind} · {total} sizes] {country} earliest suggested order date: {date}',
              {
                kind: groupKindLabel,
                total: readyGroupRows.length,
                country: cName,
                date: val || tStatic('当前无建议下单轮次', 'No suggested order round'),
              },
            );
          } else {
            steps = `[${groupKindLabel} · ${tfStatic('{total}码', '{total} sizes', { total: readyGroupRows.length })}] ${tdStatic(wideFieldExplanation.steps)}`;
          }
        } else if (field.key === 'q8UnallocatedPool' && readyGroupRows.length > 1) {
          steps = `[${groupKindLabel} · ${tfStatic('{total}码', '{total} sizes', { total: readyGroupRows.length })}] ${tdStatic(wideFieldExplanation.steps)}`;
        } else {
          const countLabel = tdStatic(String(cells.size || '').trim());
          const tag = countLabel ? `${groupKindLabel} · ${countLabel}` : groupKindLabel;
          steps = `[${tag}] ${tdStatic(wideFieldExplanation.steps)}`;
        }
      } else {
        steps = tdStatic(steps);
      }
      const displayLabel = tdStatic(field.label);
      const displayDesc = tdStatic(wideFieldExplanation.description);
      const displayFormula = tdStatic(wideFieldExplanation.formula);
      const displaySource = tdStatic(wideFieldExplanation.source);
      return {
        fullLabel: displayLabel,
        desc: displayDesc,
        formula: displayFormula,
        steps,
        titleText: tfStatic(
          '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}\n\n【来源】\n{source}{verPart}',
          '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}\n\n[Source]\n{source}{verPart}',
          {
            label: displayLabel,
            desc: displayDesc,
            formula: displayFormula,
            steps,
            source: displaySource,
            verPart: wideFieldExplanation.ruleVersion
              ? tfStatic('\n\n【规则版本】\n{ver}', '\n\n[Rule Version]\n{ver}', { ver: wideFieldExplanation.ruleVersion })
              : '',
          },
        ),
        source: displaySource,
        ruleVersion: wideFieldExplanation.ruleVersion,
      };
    }

    if (useV9Decision) {
      const cc = country ? (COUNTRY_CODE_BY_SCOPE[country.key] as ReplenishmentV9CountryCode | undefined) : undefined;
      if (field.key === 'totalOrderStock' || field.key === 'siteSummaryOrder') {
        const parts = REPLENISHMENT_V9_COUNTRIES.map((code) => {
          const val = Number(cells[`q8${code}OrderQuantity`] || 0);
          const zhShort = code === 'TH' ? '泰' : code === 'PH' ? '菲' : code === 'ID' ? '印尼' : '马';
          return `${translateCountryScope(zhShort, getActiveLocale(), true)}(${nfStatic(val)})`;
        });
        const fullLabel = tStatic('建议下单总量 (四国补货)', 'Suggested Order Total (4-Site Plan)');
        const formula = tStatic(
          '建议下单总量 (四国补货) = 泰 + 菲 + 印尼 + 马 四国 10/25 轮次建议下单量之和（已扣共享余池）',
          'Suggested Order Total = TH + PH + ID + MY 10/25-round suggested orders (net of Shared Pool)',
        );
        const steps = tfStatic(
          '{parts} = {qty} 双',
          '{parts} = {qty} prs',
          { parts: parts.join(' + '), qty: nfStatic(v9Decision.orderQuantity) },
        );
        const desc = tStatic(
          '按四国补货 10/25 下单轮次推演与共享余池抵扣后的四国净建议下单总量。',
          'Net 4-site suggested order total across 10th/25th ordering rounds after deducting Shared Pool.',
        );
        return {
          fullLabel,
          desc,
          formula,
          steps,
          titleText: tfStatic(
            '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}',
            '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}',
            { label: fullLabel, desc, formula, steps },
          ),
          source: tStatic('四国补货快照宽表', '4-Site Replenishment Snapshot'),
          ruleVersion: String(cells.q8RuleVersion || '') || undefined,
        };
      }
      if (cc && field.key === scope.reorderQuantity) {
        const v9OrderExp = explainFourCountryReplenishmentWideField(cells, `q8${cc}OrderQuantity`);
        if (v9OrderExp) {
          const fullLabel = tfStatic(
            '{country}建议下单总量 (四国补货)',
            '{country} Suggested Order Total (4-Site)',
            { country: country ? translateCountryScope(country.name) : '' },
          );
          const desc = tdStatic(v9OrderExp.description);
          const formula = tdStatic(v9OrderExp.formula);
          const steps = tdStatic(v9OrderExp.steps);
          return {
            fullLabel,
            desc,
            formula,
            steps,
            titleText: tfStatic(
              '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}',
              '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}',
              { label: fullLabel, desc, formula, steps },
            ),
            source: tdStatic(v9OrderExp.source),
            ruleVersion: v9OrderExp.ruleVersion,
          };
        }
      }
      if (field.key === scope.inventoryStatus) {
        const fullLabel = tfStatic(
          '{country}库存状态 (四国补货)',
          '{country}Stock Status (4-Site Plan)',
          { country: country ? `${translateCountryScope(country.name)} ` : '' },
        );
        const desc = tStatic(
          '按四国补货严重度优先级取态：当前缺货 / SKU断货 > 紧急补货 > 紧急发货 > 补货预警 > 发货预警 > 到仓前断 > 待复核 > 库存充足（无销量/封存/淘汰单独隔离，绝不误标充足）。',
          'Resolved by 4-site severity priority: Out of Stock / SKU Stockout > Urgent Reorder > Urgent Dispatch > Reorder Alert > Dispatch Alert > Out Before Arrival > Review Required > Sufficient (No Sales / Hold / Discontinued isolated).',
        );
        const formula = tStatic(
          '主状态 = maxRank(当前缺货/30天断货, 紧急补货, 紧急发货, 补货预警, 发货预警, 到仓前断, 待复核, 库存充足)',
          'Primary Status = maxRank(Stockout, Urgent Reorder, Urgent Dispatch, Reorder Alert, Dispatch Alert, Pre-Arrival Out, Review, Sufficient)',
        );
        const steps = tfStatic(
          '当前主定性【{primary}】{warnPart}{pkgPart}',
          'Primary: [{primary}]{warnPart}{pkgPart}',
          {
            primary: tdStatic(v9Decision.primaryStatus),
            warnPart: v9Decision.warnings.length > 0
              ? tfStatic(' · 预警：{items}', ' · Alerts: {items}', { items: v9Decision.warnings.map((w) => tdStatic(w)).join(tStatic('、', ', ')) })
              : '',
            pkgPart: v9Decision.packageStatus
              ? tfStatic(' · 原包：{pkg}', ' · Package: {pkg}', { pkg: tdStatic(v9Decision.packageStatus) })
              : '',
          },
        );
        return {
          fullLabel,
          desc,
          formula,
          steps,
          titleText: tfStatic(
            '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}',
            '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}',
            { label: fullLabel, desc, formula, steps },
          ),
          source: tStatic('四国补货风险决策引擎', '4-Site Replenishment Risk Engine'),
          ruleVersion: String(cells.q8RuleVersion || '') || undefined,
        };
      }
    }

    const legacy = legacyFormulaFor(field);
    if (!compatibleDecisionRow) return legacy;

    const resolution = fieldFromV2(compatibleDecisionRow, countryScope, field);
    const fallbackSourceFields =
      scopedDecisionCountry?.trace.sourceFields ??
      compatibleDecisionRow.summary.trace.sourceFields;
    const source = formatSources(
      compatibleDecisionRow,
      resolution?.sourceFields ?? fallbackSourceFields,
    );
    const desc = resolution?.formula?.description ? tdStatic(resolution.formula.description) : legacy.desc;
    const formula = resolution?.formula?.formula ? tdStatic(resolution.formula.formula) : legacy.formula;
    const missingReason = resolution?.missingReason;
    const steps =
      resolution?.formula?.steps
        ? tdStatic(resolution.formula.steps)
        : (missingReason
            ? tfStatic('未计算：{reason}', 'Not calculated: {reason}', { reason: missingReason })
            : legacy.steps);
    const ruleVersion = compatibleDecisionRow.source.ruleVersion;
    const displayLabel = isEn ? legacy.fullLabel : field.label;

    return {
      ...legacy,
      desc,
      formula,
      steps,
      source,
      missingReason,
      ruleVersion,
      titleText: tfStatic(
        '{label}: {desc}\n\n【判断与计算逻辑】\n{formula}\n\n【当前数据演算】\n{steps}\n\n【来源】\n{source}\n\n【规则版本】\n{ver}{missPart}',
        '{label}: {desc}\n\n[Logic]\n{formula}\n\n[Evaluation]\n{steps}\n\n[Source]\n{source}\n\n[Rule Version]\n{ver}{missPart}',
        {
          label: displayLabel,
          desc,
          formula,
          steps,
          source,
          ver: ruleVersion,
          missPart: missingReason
            ? tfStatic('\n\n【缺失原因】\n{reason}', '\n\n[Missing Reason]\n{reason}', { reason: missingReason })
            : '',
        },
      ),
    };
  };

  const traceSourceFields =
    scopedDecisionCountry?.trace.sourceFields ??
    compatibleDecisionRow?.summary.trace.sourceFields ??
    [];
  const traceMissingReasons = compatibleDecisionRow
    ? (scopedDecisionCountry?.sourceStatus.missingReasons ??
      compatibleDecisionRow.quality.missingReasons)
    : [];
  const trace: SkuDecisionTrace = compatibleDecisionRow
    ? {
        model: 'v2',
        contractVersion: compatibleDecisionRow.contractVersion,
        ruleVersion: compatibleDecisionRow.source.ruleVersion,
        source: formatSources(compatibleDecisionRow, traceSourceFields),
        missingReasons: uniqueText(traceMissingReasons.map((r) => tdStatic(r))),
        qualityStatus:
          scopedDecisionCountry?.sourceStatus.qualityStatus ??
          compatibleDecisionRow.quality.status,
      }
    : {
        model: 'legacy',
        contractVersion: 'legacy-cells',
        ruleVersion: 'legacy',
        source: tStatic('兼容宽表 cells（历史快照回退）', 'Legacy wide cells (snapshot fallback)'),
        missingReasons: [],
      };

  const available = scopedDecisionCountry
    ? scopedDecisionCountry.metrics.available
    : compatibleDecisionRow
      ? compatibleDecisionRow.summary.available
      : numberAt(scope.available);
  const total = scopedDecisionCountry
    ? scopedDecisionCountry.metrics.totalInventory
    : compatibleDecisionRow
      ? compatibleDecisionRow.summary.totalInventory
      : numberAt(scope.totalInventory);
  const order = useV9Decision
    ? v9Decision.orderQuantity
    : scopedDecisionCountry
      ? scopedDecisionCountry.suggestions.stockSalesReorder
      : compatibleDecisionRow
        ? compatibleDecisionRow.suggestions.stockSalesReorder
        : numberAt(scope.reorderQuantity);
  const ratio = scopedDecisionCountry
    ? (scopedDecisionCountry.metrics.availableStockSalesRatio ?? 0)
    : compatibleDecisionRow
      ? (compatibleDecisionRow.summary.availableStockSalesRatio ?? 0)
      : numberAt(scope.availableRatio);

  return {
    country,
    fields,
    target,
    available,
    total,
    order,
    ratio,
    valueFor,
    formulaFor,
    trace,
  };
};
