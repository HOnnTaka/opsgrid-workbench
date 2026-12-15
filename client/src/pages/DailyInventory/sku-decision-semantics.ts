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

const SOURCE_META: Record<
  string,
  { label: string; versionKey?: DecisionSourceKeyV2 }
> = {
  aggregation: { label: '聚合表', versionKey: 'aggregation' },
  sku_return_allocation_ratio: { label: 'SKU 配比', versionKey: 'allocation' },
  target_monthly: { label: '月度目标', versionKey: 'target' },
  style_color_location: { label: '款色定位', versionKey: 'location' },
  daily_stock_sale_config: { label: '计算配置', versionKey: 'config' },
  rule: { label: '决策规则' },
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
      const meta = SOURCE_META[root];
      const version = meta?.versionKey
        ? decisionRow.source.sourceVersions[meta.versionKey]
        : undefined;
      const label = meta?.label ?? root;
      return version ? `${label}（${version}）` : label;
    }),
  ).join(' · ');

const targetReasons = (
  decisionRow: DecisionRowV2,
  period: 'currentMonth' | 'nearTerm',
) =>
  uniqueText(
    decisionRow.countries
      .map((country) => country.target[period].reason),
  ).join('；');

const invalidSnapshotDateReason = (issues: DecisionRowV2['source']['issues']) =>
  issues.find((issue) => issue.code === 'invalid-snapshot-date')?.message ??
  '快照日期无效，断货日不计算。';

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
          ? decisionRow.source.issues.find(
              (issue) => issue.code === 'missing-cost',
            )?.message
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
      missingReason = summary.styleSalesShare.reason;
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
        value === null ? '近30天销量为 0，可用库销比不计算。' : undefined;
      break;
    case 'siteStockOutDay':
      value = summary.stockoutDate;
      missingReason =
        value === null
          ? summary.sales7d <= 0
            ? '近7天销量为 0，断货日不计算。'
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
            ? '近7天销量为 0，含在途断货日不计算。'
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
        value === null ? '近30天销量为 0，总库销比不计算。' : undefined;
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
        ? decisionRow.quality.missingReasons.join('；')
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
      value === null ? '近30天销量为 0，可用库销比不计算。' : undefined;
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
      value === null ? '近30天销量为 0，总库销比不计算。' : undefined;
  } else if (field.key === scope.sales30d) value = country.metrics.sales30d;
  else if (field.key === scope.sales7d) value = country.metrics.sales7d;
  else if (field.key === scope.dailySales) {
    value = country.metrics.weightedDailySales;
    formulaKey = 'weightedDailySales';
  } else if (field.key === scope.productPosition) {
    value = country.productPosition.value;
    missingReason = country.productPosition.reason ?? undefined;
  } else if (field.key === scope.trend)
    value = trendFromV2(country.metrics.sales7d, country.metrics.sales30d);
  else if (field.key === scope.stockoutDate) {
    value = country.metrics.stockoutDate;
    missingReason =
      value === null
        ? country.metrics.sales7d <= 0
          ? '近7天销量为 0，断货日不计算。'
          : invalidSnapshotDateReason(country.sourceStatus.issues)
        : undefined;
  } else if (field.key === scope.transitStockoutDate) {
    value = country.metrics.availableAndInboundStockoutDate;
    missingReason =
      value === null
        ? country.metrics.sales7d <= 0
          ? '近7天销量为 0，含在途断货日不计算。'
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
      value === null ? '加权日均销量为 0，返单后库销比不计算。' : undefined;
  } else return undefined;

  return {
    value,
    formula: formulaKey ? country.trace.formulas[formulaKey] : undefined,
    sourceFields: country.trace.sourceFields,
    missingReason:
      missingReason ||
      (value === null
        ? country.sourceStatus.missingReasons.join('；')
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
): FormulaTooltip => ({
  fullLabel,
  desc: explanation.description,
  formula: explanation.formula,
  steps: explanation.steps,
  titleText: `${fullLabel}: ${explanation.description}\n\n【判断与计算逻辑】\n${explanation.formula}\n\n【当前数据演算】\n${explanation.steps}`,
});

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
      ? number.toLocaleString('zh-CN')
      : number.toFixed(2);
  return String(value);
};

const countryFieldFormula = (
  field: InventoryDecisionField,
  countryName: string,
) => {
  if (INVENTORY_FORMULA_NOTES[field.key])
    return INVENTORY_FORMULA_NOTES[field.key];
  if (
    ['可用库存', '海外在途', '近30天销量', '近7天销量', '产品定位'].includes(
      field.label,
    )
  )
    return `来源：${countryName}站点「${field.label}」。`;
  if (field.label === '可用库销比')
    return '站点可用库销比 = 该站可用库存 ÷ 该站近30天销量；近30天销量为 0 时不计算。';
  if (field.label === '总库存')
    return '站点总库存 = 站点可用库存 + 海外在途 + 分配至该站的生产在途。';
  if (field.label === '总库销比')
    return '站点总库销比 = 站点总库存 ÷ 该站近30天销量；近30天销量为 0 时不计算。';
  if (field.label === '生产在途' || field.label === '采购生产' || field.label === '分到生产')
    return '站点分到生产 = 同快照四国补货按缺口预测分配至该站的生产数量；共享余池不计入单国。';
  if (field.label === '变化趋势')
    return '变化趋势 = 近7天销量 × 30 ÷ 7 ÷ 近30天销量 − 1；近7天销量小于 10 或近30天销量为 0 时不计算。';
  if (field.label === '站点库存断货日')
    return '站点库存断货日 = 快照日期 + 可用库存 × 7 ÷ 近7天销量；近7天销量为 0 时显示“近7天销量为0”。';
  if (field.label === '站点+在途库存可能断货日')
    return '站点+在途库存可能断货日 = 快照日期 +（可用库存 + 海外在途）× 7 ÷ 近7天销量；近7天销量为 0 时不计算。';
  if (field.label === '安全库存')
    return '安全库存由服务系数、需求波动、补货提前期、固定系数及基础覆盖天数计算；参数来自库销配置。';
  if (field.label === '库存情况')
    return '库存情况按可用库存+海外在途、安全库存、近7天日均销量和总库存依次判断。';
  if (field.label.startsWith('安全库存补充数'))
    return '安全库存补充数 = max(0, 安全库存 − 可用库存 − 海外在途)。';
  if (
    field.label.includes('库销需返单') ||
    field.label.includes('销量返单') ||
    field.label.includes('销量缺口')
  )
    return '销量返单缺口 = (可用库存 + 海外在途) − 加权日均销量 × 国家周转天数；为负时表示存在缺口。';
  if (field.label === '返单后库销比')
    return '返单后库销比 =（站点总库存 + 建议返单量）÷（预估日均销量 × 30）。';
  return `来源：${countryName}站点「${field.label}」。`;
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
    const fullLabel = field.label;
    const rawDescription = country
      ? countryFieldFormula(field, country.name)
      : INVENTORY_FORMULA_NOTES[field.key] || `来源：汇总「${field.label}」。`;
    const desc = rawDescription.replace(/^计算逻辑：/, '');
    const value = rawCellValue(cells, field);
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
      formula = '可用库销比 = 站点可用库存 ÷ 近30天销量';
      steps =
        sales30d > 0
          ? `(可用库存${available.toLocaleString('zh-CN')} ÷ 近30天销量${sales30d.toLocaleString('zh-CN')}) = ${(available / sales30d).toFixed(2)} 月`
          : '近30天销量为 0，可用库销比跳过计算';
    } else if (field.key === scope.totalInventory) {
      const available = numberAt(scope.available);
      const transit = numberAt(scope.overseasTransit);
      const production = numberAt(scope.productionTransit);
      if (countryScope === 'vietnam') {
        formula = '站点总库存 = 站点可用库存 + 海外在途（越南暂不参与四国生产池分配）';
        steps = `可用库存(${available.toLocaleString('zh-CN')}) + 海外在途(${transit.toLocaleString('zh-CN')}) = ${(available + transit).toFixed(1)}`;
      } else if (country) {
        formula = '站点总库存 = 站点可用库存 + 海外在途 + 分到生产（不含共享余池）';
        steps = `可用库存(${available.toLocaleString('zh-CN')}) + 海外在途(${transit.toLocaleString('zh-CN')}) + 分到生产(${production.toLocaleString('zh-CN')}) = ${(available + transit + production).toFixed(1)}`;
      } else {
        formula = '全链总库存 = 站点可用库存 + 海外在途 + 采购生产（全池）';
        steps = `可用库存(${available.toLocaleString('zh-CN')}) + 海外在途(${transit.toLocaleString('zh-CN')}) + 采购生产(${production.toLocaleString('zh-CN')}) = ${(available + transit + production).toFixed(1)}`;
      }
    } else if (field.key === scope.totalRatio) {
      const total = numberAt(scope.totalInventory);
      const sales30d = numberAt(scope.sales30d);
      formula = '总库销比 = 总库存 ÷ 近30天销量';
      steps =
        sales30d > 0
          ? `(总库存${total.toFixed(1)} ÷ 近30天销量${sales30d.toLocaleString('zh-CN')}) = ${(total / sales30d).toFixed(2)} 月`
          : '近30天销量为 0，总库销比跳过计算';
    } else if (!country && field.key === scope.available) {
      const entries = COUNTRY_SCOPES.map((entry) => ({
        name: INVENTORY_SCOPE_FIELDS[entry].label,
        value: numberAt(INVENTORY_SCOPE_FIELDS[entry].available),
      }));
      const totalAvailable = entries.reduce((sum, entry) => sum + entry.value, 0);
      formula = `本地库存 = ${entries.map((e) => e.name).join(' + ')} 各国可用库存加总`;
      steps = `${entries.map((e) => `${e.name}(${e.value})`).join(' + ')} = ${totalAvailable} 件`;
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
            name: INVENTORY_SCOPE_FIELDS[entry].label,
            value: allocatedVal,
          };
        });
        const allocated = entries.reduce((sum, entry) => sum + entry.value, 0);
        const sharedPool =
          readFourCountryUnallocatedPool(cells) ?? Math.max(0, production - allocated);
        formula = '采购生产（全池） = 四国已分生产 + 共享余池';
        steps = `四国已分 ${entries.map((e) => `${e.name}(${e.value})`).join(' + ')} = ${allocated.toLocaleString('zh-CN')} 件，共享余池 ${sharedPool.toLocaleString('zh-CN')} 件，合计 ${production.toLocaleString('zh-CN')} 件`;
      } else {
        formula = '采购生产（全池） = 表5A采购生产总量';
        steps = `当前四国补货分货未就绪，采购生产全池 ${production.toLocaleString('zh-CN')} 件`;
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
        name: INVENTORY_SCOPE_FIELDS[entry].label,
        value: numberAt(INVENTORY_SCOPE_FIELDS[entry][role]),
      }));
      const totalRole = entries.reduce((sum, entry) => sum + entry.value, 0);
      formula = `${field.label} = ${entries.map((e) => e.name).join(' + ')} 各国${field.label}加总`;
      steps = `${entries.map((e) => `${e.name}(${e.value})`).join(' + ')} = ${totalRole.toLocaleString('zh-CN')} 件`;
    } else if (field.key === scope.trend) {
      const sales7d = numberAt(scope.sales7d);
      const sales30d = numberAt(scope.sales30d);
      formula = '变化趋势 = IF(近7天销量 < 10, "-", (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1)';
      steps =
        sales7d >= 10 && sales30d > 0
          ? `(近7天销量${sales7d} × 30 ÷ 7 = ${((sales7d * 30) / 7).toFixed(1)}) ÷ 近30日销${sales30d} − 1 = ${((((sales7d * 30) / 7) / sales30d - 1) * 100).toFixed(1)}%`
          : `近7天销量(${sales7d}) < 10 或 近30天销量(${sales30d}) = 0，不满足趋势计算门槛`;
    } else if (
      field.key === scope.stockoutDate ||
      field.key === scope.transitStockoutDate
    ) {
      const includeTransit = field.key === scope.transitStockoutDate;
      const available = numberAt(scope.available);
      const transit = includeTransit ? numberAt(scope.overseasTransit) : 0;
      const sales7d = numberAt(scope.sales7d);
      formula = `${includeTransit ? '包含在途断货日' : '断货预估日'} = 当前日期 + (${includeTransit ? '可用库存 + 海外在途' : '可用库存'} ÷ 近7日日均销量) 天`;
      steps =
        sales7d > 0
          ? `${includeTransit ? `(可用${available} + 在途${transit})` : `可用库存(${available})`} ÷ 近7日日均销(${(sales7d / 7).toFixed(2)}件/天) = 可支撑${Math.round((available + transit) / (sales7d / 7))}天 ➔ 预估支撑至 ${value}`
          : '近7天销量为 0，暂无消耗风险';
    } else if (
      field.label.includes('目标判断') ||
      field.label.includes('目标完成情况')
    ) {
      const targetValue =
        numberAt('currentMonthStyleTarget') ||
        numberAt('appNearThreeMonthTarget');
      const sales30d = numberAt('sales30d');
      formula =
        '目标完成率 = 近30天销量 ÷ 月度目标销量 (≥100% 超额, ≥80% 正常推进, <80% 进度滞后)';
      steps =
        targetValue > 0
          ? `近30天销量(${sales30d}) ÷ 月度目标(${targetValue}) = ${((sales30d / targetValue) * 100).toFixed(1)}% ➔ 进度判定为【${value}】`
          : '月度销售目标未设定 ➔ 默认判定为【无目标】';
    } else if (
      field.key === scope.safetyReorder ||
      field.key === scope.safetyReplenish
    ) {
      const safety = numberAt(scope.safetyStock);
      const available = numberAt(scope.available);
      const transit = numberAt(scope.overseasTransit);
      formula = `${field.label} = max(0, 安全库存 − 站点可用库存 − 在途库存)`;
      steps = `max(0, 安全库存${safety.toFixed(1)} − 可用${available} − 在途${transit}) = ${Math.max(0, safety - available - transit).toFixed(0)} 件`;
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
      formula = `${country ? '返单' : '下单'}后库销比 = (当前总库存 + 建议${country ? '返单' : '下单'}量) ÷ (预估日均销量 × 30)`;
      steps =
        daily > 0
          ? `(当前总库存${total.toFixed(1)} + 建议量${order}) ÷ (预估日均销${daily.toFixed(2)} × 30) = ${((total + order) / (daily * 30)).toFixed(2)} 月`
          : `当前结果 ➔ ${value}`;
    } else if (field.key === 'appReorderTypePmcCategory') {
      formula = '工艺分类：鞋类生产工艺（冷粘 / 注塑）';
      steps = `根据品类与生产主档工艺识别 ➔ 工艺归属为【${value || '冷粘'}】`;
    } else if (field.key === 'cost') {
      formula = '核算逻辑：系统录入的单 SKU 采购单价';
      steps = `基础维度数据直取 ➔ 单价: ${value}`;
    } else if (field.key === 'dailySalesSafetyStock') {
      formula = '日均销量 = 近30日加权日均销 + 近7日加权日均销';
      steps = `(近30日销${numberAt('sales30d')} ÷ 30 × 权重) + (近7日销${numberAt('sales7d')} ÷ 7 × 权重) = ${value} 件/天`;
    } else if (field.label.includes('销量')) {
      formula = '统计逻辑：全站点前台实际交易出库单据在指定周期内的数量加总';
      steps = `指定统计周期内交易单据累计 ➔ 总销 ${numberAt(field.key).toLocaleString('zh-CN')} 件`;
    } else if (field.key === 'appStyleSalesShare') {
      formula =
        '占比公式 = 单 SKU 近30日销量 ÷ 所属款号(SPU)下所有 SKU 近30日总销量';
      steps = `单SKU销量 ÷ 所属SPU全码总销量 = ${value}`;
    } else if (field.key === 'currentMonthStyleTarget') {
      formula = '当月款号目标 = 算法根据月度总目标分摊给当前款号的配额';
      steps = `月度目标分摊 ➔ 当月目标量: ${numberAt(field.key).toFixed(2)} 件`;
    } else if (field.label.includes('定位')) {
      formula =
        '定位判定：根据近30天动销速度与生命周期排名划分（主推款/常规款/畅销款/淘汰款）';
      steps = `算法规则匹配 ➔ 动态定位归属【${value}】`;
    } else {
      formula = `规则逻辑：${fullLabel} = ${desc}`;
      steps = `${fullLabel}当前代入算得 ➔ ${value}`;
    }
    return {
      fullLabel,
      desc,
      formula,
      steps,
      titleText: `${fullLabel}: ${desc}\n\n【判断与计算逻辑】\n${formula}\n\n【当前数据演算】\n${steps}`,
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
    const wideFieldExplanation = explainFourCountryReplenishmentWideField(cells, field.key);
    if (wideFieldExplanation) {
      let steps = wideFieldExplanation.steps;
      if (isAggregatedGroup) {
        const isColorGroup =
          item.id.startsWith('COLOR-') ||
          (Boolean(cells.color) && !item.id.startsWith('SPU-'));
        const groupKindLabel = isColorGroup ? '色级聚合' : '款级聚合';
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
            ? parsed.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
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
          const cName = countryNames[cc] || cc;
          const riskKey = `q8${cc}RiskStatus`;
          const activeRows = readyGroupRows.filter((r) => r.cells?.[riskKey] !== 'ELIMINATED');
          const elimCount = readyGroupRows.length - activeRows.length;
          if (suffix === 'RealDaily') {
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}保留 ${activeRows.length} 码真实日均累加（已排除 ${elimCount} 码淘汰）= ${fmt(cells[field.key])} 双/天`;
          } else if (suffix === 'TargetShare') {
            const pct = Number.isFinite(Number(cells[field.key]))
              ? `${(Number(cells[field.key]) * 100).toFixed(2)}%`
              : '—';
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}保留 ${activeRows.length} 码目标份额累加 = ${pct}`;
          } else if (suffix === 'PredictedAllocation') {
            const poolText = fmt(cells.q8UnallocatedPool);
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}组内各码预测分货累加 = ${fmt(cells[field.key])} 双；组内共享余池合计 ${poolText} 双`;
          } else if (suffix === 'OrderQuantity') {
            const orderingSkus = readyGroupRows.filter(
              (r) => Number(r.cells?.[field.key] || 0) > 0,
            ).length;
            const nextDate = String(cells[`q8${cc}NextOrderDate`] || '').trim();
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}组内 ${orderingSkus} 码需下单，建议下单累加 = ${fmt(cells[field.key])} 双${nextDate ? `（最早下单日 ${nextDate}）` : ''}`;
          } else if (suffix === 'LostSales') {
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}保留 ${activeRows.length} 码损失销量累加 = ${fmt(cells[field.key])} 双`;
          } else if (suffix === 'StockoutDays') {
            const totalSkuDays = activeRows.reduce(
              (sum, r) => sum + (Number(r.cells?.[field.key]) || 0),
              0,
            );
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${wideFieldExplanation.steps}（组内累计 ${fmt(totalSkuDays)} SKU·天）`;
          } else if (suffix === 'FirstStockoutDate') {
            const val = String(cells[field.key] || '').trim();
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}保留非封存码最早缺货日：${val || '推演窗口内不会断货'}`;
          } else if (suffix === 'NextOrderDate') {
            const val = String(cells[field.key] || '').trim();
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${cName}组内需下单码最早下单日：${val || '当前无建议下单轮次'}`;
          } else {
            steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${wideFieldExplanation.steps}`;
          }
        } else if (field.key === 'q8UnallocatedPool' && readyGroupRows.length > 1) {
          steps = `[${groupKindLabel} · ${readyGroupRows.length}码] ${wideFieldExplanation.steps}`;
        } else {
          const countLabel = String(cells.size || '').trim();
          const tag = countLabel ? `${groupKindLabel} · ${countLabel}` : groupKindLabel;
          steps = `[${tag}] ${wideFieldExplanation.steps}`;
        }
      }
      return {
        fullLabel: field.label,
        desc: wideFieldExplanation.description,
        formula: wideFieldExplanation.formula,
        steps,
        titleText: `${field.label}: ${wideFieldExplanation.description}\n\n【判断与计算逻辑】\n${wideFieldExplanation.formula}\n\n【当前数据演算】\n${steps}\n\n【来源】\n${wideFieldExplanation.source}${wideFieldExplanation.ruleVersion ? `\n\n【规则版本】\n${wideFieldExplanation.ruleVersion}` : ''}`,
        source: wideFieldExplanation.source,
        ruleVersion: wideFieldExplanation.ruleVersion,
      };
    }

    if (useV9Decision) {
      const cc = country ? (COUNTRY_CODE_BY_SCOPE[country.key] as ReplenishmentV9CountryCode | undefined) : undefined;
      if (field.key === 'totalOrderStock' || field.key === 'siteSummaryOrder') {
        const parts = REPLENISHMENT_V9_COUNTRIES.map((code) => {
          const val = Number(cells[`q8${code}OrderQuantity`] || 0);
          const name = code === 'TH' ? '泰' : code === 'PH' ? '菲' : code === 'ID' ? '印尼' : '马';
          return `${name}(${val.toLocaleString('zh-CN')})`;
        });
        const formula = '建议下单总量 (四国补货) = 泰 + 菲 + 印尼 + 马 四国 10/25 轮次建议下单量之和（已扣共享余池）';
        const steps = `${parts.join(' + ')} = ${v9Decision.orderQuantity.toLocaleString('zh-CN')} 双`;
        const desc = '按四国补货 10/25 下单轮次推演与共享余池抵扣后的四国净建议下单总量。';
        return {
          fullLabel: '建议下单总量 (四国补货)',
          desc,
          formula,
          steps,
          titleText: `建议下单总量 (四国补货): ${desc}\n\n【判断与计算逻辑】\n${formula}\n\n【当前数据演算】\n${steps}`,
          source: '四国补货快照宽表',
          ruleVersion: String(cells.q8RuleVersion || '') || undefined,
        };
      }
      if (cc && field.key === scope.reorderQuantity) {
        const v9OrderExp = explainFourCountryReplenishmentWideField(cells, `q8${cc}OrderQuantity`);
        if (v9OrderExp) {
          return {
            fullLabel: `${country?.name || ''}建议下单总量 (四国补货)`,
            desc: v9OrderExp.description,
            formula: v9OrderExp.formula,
            steps: v9OrderExp.steps,
            titleText: `${country?.name || ''}建议下单总量 (四国补货): ${v9OrderExp.description}\n\n【判断与计算逻辑】\n${v9OrderExp.formula}\n\n【当前数据演算】\n${v9OrderExp.steps}`,
            source: v9OrderExp.source,
            ruleVersion: v9OrderExp.ruleVersion,
          };
        }
      }
      if (field.key === scope.inventoryStatus) {
        const desc = '按四国补货严重度优先级取态：当前缺货 / SKU断货 > 紧急补货 > 紧急发货 > 补货预警 > 发货预警 > 到仓前断 > 待复核 > 库存充足（无销量/封存/淘汰单独隔离，绝不误标充足）。';
        const formula = '主状态 = maxRank(当前缺货/30天断货, 紧急补货, 紧急发货, 补货预警, 发货预警, 到仓前断, 待复核, 库存充足)';
        const steps = `当前主定性【${v9Decision.primaryStatus}】${v9Decision.warnings.length > 0 ? ` · 预警：${v9Decision.warnings.join('、')}` : ''}${v9Decision.packageStatus ? ` · 原包：${v9Decision.packageStatus}` : ''}`;
        return {
          fullLabel: `${country ? `${country.name} ` : ''}库存状态 (四国补货)`,
          desc,
          formula,
          steps,
          titleText: `库存状态 (四国补货): ${desc}\n\n【判断与计算逻辑】\n${formula}\n\n【当前数据演算】\n${steps}`,
          source: '四国补货风险决策引擎',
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
    const desc = resolution?.formula?.description ?? legacy.desc;
    const formula = resolution?.formula?.formula ?? legacy.formula;
    const missingReason = resolution?.missingReason;
    const steps =
      resolution?.formula?.steps ??
      (missingReason ? `未计算：${missingReason}` : legacy.steps);
    const ruleVersion = compatibleDecisionRow.source.ruleVersion;

    return {
      ...legacy,
      desc,
      formula,
      steps,
      source,
      missingReason,
      ruleVersion,
      titleText: `${field.label}: ${desc}\n\n【判断与计算逻辑】\n${formula}\n\n【当前数据演算】\n${steps}\n\n【来源】\n${source}\n\n【规则版本】\n${ruleVersion}${missingReason ? `\n\n【缺失原因】\n${missingReason}` : ''}`,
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
        missingReasons: uniqueText(traceMissingReasons),
        qualityStatus:
          scopedDecisionCountry?.sourceStatus.qualityStatus ??
          compatibleDecisionRow.quality.status,
      }
    : {
        model: 'legacy',
        contractVersion: 'legacy-cells',
        ruleVersion: 'legacy',
        source: '兼容宽表 cells（历史快照回退）',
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
