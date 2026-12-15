import { calculateSalesChangeRatio, type SalesBatchComparisonItem } from './inventory-sales-batch';
import {
  REPLENISHMENT_V9_COUNTRIES,
  REPLENISHMENT_V9_PARAMETERS,
} from './replenishment-v9';
import type {
  ReplenishmentV9AllocatedBatch,
  ReplenishmentV9Arrival,
  ReplenishmentV9Coverage,
  ReplenishmentV9CoverageInput,
  ReplenishmentV9Risk,
  ReplenishmentV9RiskInput,
  ReplenishmentV9RollingInput,
  ReplenishmentV9RollingResult,
  ReplenishmentV9StockoutSegment,
  ReplenishmentV9Demand,
  ReplenishmentV9ColorShares,
  ReplenishmentV9Gap,
  ReplenishmentV9GapInput,
  ReplenishmentV9Simulation,
  ReplenishmentV9SimulationInput,
  ReplenishmentV9Track,
  ReplenishmentV9TrackChoice,
  ReplenishmentV9TrackInput,
  ReplenishmentV9Vector,
  ReplenishmentV9WaterfallInput,
  ReplenishmentV9WaterfallResult,
  ReplenishmentV9RealDailyInput,
  ReplenishmentV9RealDailyResult,
  ReplenishmentV9GrowthCurve,
  ReplenishmentV9GrowthTail,
  ReplenishmentV9TargetSkuInput,
  ReplenishmentV9TargetShares,
  ReplenishmentV9TargetWindowInput,
  ReplenishmentV9TargetWindow,
  ReplenishmentV9OrderInput,
  ReplenishmentV10Rhythm,
  ReplenishmentV9OrderResult,
  ReplenishmentV9ProductionBatch,
  ReplenishmentV9CountryCode,
} from './replenishment-v9';
import type { FourCountryReplenishmentInventoryBand, FourCountryReplenishmentSkuBoardMetrics } from './four-country-replenishment-board';
import { classifyColorPositioning } from './color-size-allocation';

export type InventoryStatusLabel =
  | '库存充足'
  | '低于安全库存'
  | '库存预警'
  | '库存预警且需要补单';

export type FormulaExplanation = {
  description: string;
  formula: string;
  steps: string;
};

export type InventoryStatusInput = {
  availableAndTransit: number;
  totalInventory: number;
  dailySales7d: number;
  safetyStock: number;
};

export type ReorderQuantityInput = {
  controlRatio: number;
  totalRatio: number | null;
  weightedDailySales: number;
  productPosition?: string;
};

export type OrderJudgmentInput = {
  totalSku: number;
  orderedSku: number;
  siteOrder: number;
  unorderedThreshold: number;
  demandThreshold: number;
};

export type TargetJudgmentLabel = '正常' | '过高' | '过低' | '无目标';

export type TargetJudgmentInput = {
  actualSales: number;
  targetSales: number;
  monthProgress: number;
  tolerance?: number;
};

export type TurnoverDaysGapInput = {
  availableAndInbound: number;
  weightedDailySales: number;
  turnoverDays: number;
};

export const DEFAULT_NATIONAL_TURNOVER_DAYS: Record<string, number> = {
  TH: 110,
  PH: 105,
  ID: 120,
  MY: 110,
  VN: 110,
  thai: 110,
  philippines: 105,
  indonesia: 120,
  malaysia: 110,
  vietnam: 110,
};

export type TargetGapInput = {
  availableAndInbound: number;
  targetSales: number;
  skuRatio: number;
};

// trace 在压缩时逐条求值；复用 Intl，避免为整批公式中的每个小数重复构建格式化器。
const integerFormatter = new Intl.NumberFormat('zh-CN');
const fractionFormatters = new Map<number, Intl.NumberFormat>();
const format = (value: number, maximumFractionDigits = 2) => {
  if (Number.isInteger(value)) return integerFormatter.format(value);
  let formatter = fractionFormatters.get(maximumFractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits });
    fractionFormatters.set(maximumFractionDigits, formatter);
  }
  return formatter.format(value);
};

export const calculateWeightedDailySales = (
  sales30d: number,
  sales7d: number,
  w30 = 0.6,
  w7 = 0.4,
) => (
  (sales30d / 30) * w30 + (sales7d / 7) * w7
);

export const calculateTrend = (
  sales7d: number,
  sales30d: number,
): number | '-' => {
  if (
    !Number.isFinite(sales7d) ||
    !Number.isFinite(sales30d) ||
    sales7d < 10 ||
    sales30d <= 0
  ) {
    return '-';
  }
  const result = (sales7d * 30) / 7 / sales30d - 1;
  return Number.isFinite(result) ? result : '-';
};

export const explainTrend = (
  sales7d: number,
  sales30d: number,
  scopeLabel = '',
): FormulaExplanation => {
  const trend = calculateTrend(sales7d, sales30d);
  if (trend === '-') {
    return {
      description: `${scopeLabel}变化趋势按近7天折算月销量与近30天销量的比值判定。`,
      formula: '变化趋势 = IF(近7天销量 < 10, "-", (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1)',
      steps: `近7天销量 ${format(sales7d)}（${sales7d < 10 ? '< 10，销量过小不统计趋势' : '近30天销量为 0'}），显示为“-”。`,
    };
  }
  return {
    description: `${scopeLabel}变化趋势反映近期7天动销折算月销量相对于近30天整体动销的增长变化。`,
    formula: '变化趋势 = (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1',
    steps: `(${format(sales7d)} × 30 ÷ 7 = ${format((sales7d * 30) / 7)}) ÷ ${format(sales30d)} − 1 = ${(trend * 100).toFixed(1)}%。`,
  };
};

export const explainWeightedDailySales = (
  sales30d: number,
  sales7d: number,
  w30 = 0.6,
  w7 = 0.4,
  scopeLabel = '',
): FormulaExplanation => {
  const result = calculateWeightedDailySales(sales30d, sales7d, w30, w7);
  return {
    description: `${scopeLabel}加权日均销量按 30 天销量权重（${(w30 * 100).toFixed(0)}%）与 7 天销量权重（${(w7 * 100).toFixed(0)}%）综合加权折算。`,
    formula: `加权日均销量 = (近30天销量 ÷ 30) × ${(w30 * 100).toFixed(0)}% + (近7天销量 ÷ 7) × ${(w7 * 100).toFixed(0)}%`,
    steps: `(${format(sales30d)} ÷ 30) × ${w30} + (${format(sales7d)} ÷ 7) × ${w7} = ${format(result)} 件/天。`,
  };
};

export const calculateTurnoverDaysReorderGap = ({
  availableAndInbound,
  weightedDailySales,
  turnoverDays,
}: TurnoverDaysGapInput) => (
  availableAndInbound - weightedDailySales * turnoverDays
);

export const explainTurnoverDaysReorderGap = (
  input: TurnoverDaysGapInput,
  scopeLabel = '',
): FormulaExplanation => {
  const gap = calculateTurnoverDaysReorderGap(input);
  const isShortage = gap < 0;
  return {
    description: `${scopeLabel}销量返单缺口由“当前可用+海外在途”与“国家周转天数所需安全库存”之差计算。`,
    formula: `返单缺口 = (可用库存 + 海外在途) − 加权日均销量 × 国家周转天数`,
    steps: `(${format(input.availableAndInbound)}) − ${format(input.weightedDailySales)} × ${input.turnoverDays} = ${format(gap)}（${isShortage ? `缺口 ${format(Math.abs(gap))} 件` : '无缺口'}）。`,
  };
};

export const calculateTargetReorderGap = ({
  availableAndInbound,
  targetSales,
  skuRatio,
}: TargetGapInput) => (
  availableAndInbound - targetSales * skuRatio
);

export const evaluateTargetJudgment = ({
  actualSales,
  targetSales,
  monthProgress,
  tolerance = 0.3,
}: TargetJudgmentInput): {
  status: TargetJudgmentLabel;
  deviation: number | null;
  branch: 'normal' | 'too_high' | 'too_low' | 'no_target';
} => {
  if (!targetSales || targetSales <= 0 || !monthProgress || monthProgress <= 0) {
    return { status: '无目标', deviation: null, branch: 'no_target' };
  }
  const expectedSales = targetSales * monthProgress;
  const deviation = actualSales / expectedSales - 1;
  if (Math.abs(deviation) < tolerance) {
    return { status: '正常', deviation, branch: 'normal' };
  }
  if (deviation <= -tolerance) {
    // 实际销量严重落后于时间进度 -> 目标可能定得过高
    return { status: '过高', deviation, branch: 'too_high' };
  }
  // 实际销量大幅超出时间进度 -> 目标可能定得过低
  return { status: '过低', deviation, branch: 'too_low' };
};

export const explainTargetJudgment = (
  input: TargetJudgmentInput,
  scopeLabel = '',
): FormulaExplanation => {
  const evaluation = evaluateTargetJudgment(input);
  if (evaluation.branch === 'no_target') {
    return {
      description: `${scopeLabel}目标判断：当前款号未设置有效月度目标。`,
      formula: '目标判断 = 实际达成进度与时间进度的偏差比',
      steps: '未配置目标销量或当月进度不可用。',
    };
  }
  const expected = (input.targetSales * input.monthProgress);
  const devPercent = ((evaluation.deviation || 0) * 100).toFixed(1);
  return {
    description: `${scopeLabel}目标判断由累计销售达成进度与自然月时间进度的偏差率判定（基准容忍度 ±${((input.tolerance || 0.3) * 100).toFixed(0)}%）。`,
    formula: '偏差率 = 实际累计销量 ÷ (月度目标 × 月度时间进度) − 1；|偏差率| < 30% 为“正常”，≤ -30% 为“过高”（达成落后），≥ +30% 为“过低”（达成超前）。',
    steps: `累计销量 ${format(input.actualSales)} ÷ (目标 ${format(input.targetSales)} × 进度 ${(input.monthProgress * 100).toFixed(1)}% = 理论进度值 ${format(expected)}) − 1 = 偏差率 ${devPercent}%；判定结果为“${evaluation.status}”。`,
  };
};

export const calculateSafetyStock = (
  dailySales: number,
  serviceFactor: number,
  variabilityFactor: number,
  leadTimeDays: number,
  fixedFactor: number,
  coverageDays: number,
) => (
  serviceFactor * Math.sqrt((dailySales * variabilityFactor) ** 2 * leadTimeDays + fixedFactor * dailySales ** 2)
  + coverageDays * dailySales
);

export const explainSafetyStock = (
  dailySales: number,
  serviceFactor: number,
  variabilityFactor: number,
  leadTimeDays: number,
  fixedFactor: number,
  coverageDays: number,
): FormulaExplanation => {
  const result = calculateSafetyStock(
    dailySales,
    serviceFactor,
    variabilityFactor,
    leadTimeDays,
    fixedFactor,
    coverageDays,
  );
  return {
    description: '安全库存由服务水平、需求波动、补货提前期、固定系数和基础覆盖天数共同计算。',
    formula: '安全库存 = 服务系数 × √((日均销量 × 需求波动系数)² × 补货提前期 + 固定系数 × 日均销量²) + 基础覆盖天数 × 日均销量。',
    steps: `日均销量 ${format(dailySales)}；服务系数 ${format(serviceFactor)}、需求波动系数 ${format(variabilityFactor)}、补货提前期 ${format(leadTimeDays)} 天、固定系数 ${format(fixedFactor)}、基础覆盖 ${format(coverageDays)} 天；结果为 ${format(result)}。`,
  };
};

export const evaluateInventoryStatus = ({
  availableAndTransit,
  totalInventory,
  dailySales7d,
  safetyStock,
}: InventoryStatusInput): {
  status: InventoryStatusLabel;
  coverageDays: number | null;
  branch: 'enough' | 'no-sales' | 'warning-order' | 'warning' | 'below';
} => {
  if (availableAndTransit >= safetyStock) {
    return { status: '库存充足', coverageDays: null, branch: 'enough' };
  }
  if (dailySales7d <= 0) {
    return { status: '低于安全库存', coverageDays: null, branch: 'no-sales' };
  }
  const coverageDays = availableAndTransit / dailySales7d;
  if (!Number.isFinite(coverageDays)) {
    return { status: '低于安全库存', coverageDays: null, branch: 'below' };
  }
  if (coverageDays <= 60) {
    return totalInventory < safetyStock
      ? { status: '库存预警且需要补单', coverageDays, branch: 'warning-order' }
      : { status: '库存预警', coverageDays, branch: 'warning' };
  }
  return { status: '低于安全库存', coverageDays, branch: 'below' };
};

export const explainInventoryStatus = (
  input: InventoryStatusInput,
  scopeLabel: string,
): FormulaExplanation => {
  const evaluation = evaluateInventoryStatus(input);
  const formula = '按顺序判断：①可用+海外在途 ≥ 安全库存；②近7天日均销量 ≤ 0；③覆盖天数 ≤ 60 时再比较总库存与安全库存；④其余为低于安全库存。';
  const common = `${scopeLabel}可用+海外在途 ${format(input.availableAndTransit)}，总库存 ${format(input.totalInventory)}，近7天日均销量 ${format(input.dailySales7d)}，安全库存 ${format(input.safetyStock)}`;
  const reasons: Record<typeof evaluation.branch, string> = {
    enough: `${common}；可用+海外在途达到安全库存，结果为“库存充足”。`,
    'no-sales': `${common}；库存低于安全库存且近7天日均销量为 0，结果为“低于安全库存”。`,
    'warning-order': `${common}；覆盖 ${format(evaluation.coverageDays || 0)} 天（≤60），且总库存低于安全库存，结果为“库存预警且需要补单”。`,
    warning: `${common}；覆盖 ${format(evaluation.coverageDays || 0)} 天（≤60），但总库存达到安全库存，结果为“库存预警”。`,
    below: `${common}；仍可覆盖 ${format(evaluation.coverageDays || 0)} 天（>60），结果为“低于安全库存”。`,
  };
  return {
    description: '库存状态由库存水位、近7天销售覆盖天数和安全库存共同判定。',
    formula,
    steps: reasons[evaluation.branch],
  };
};

export const calculateReorderQuantity = ({
  controlRatio,
  totalRatio,
  weightedDailySales,
  productPosition,
}: ReorderQuantityInput) => {
  const blocked = totalRatio !== null
    && (totalRatio >= controlRatio || productPosition === '滞销款' || productPosition === '淘汰');
  return blocked ? 0 : Math.round((controlRatio - (totalRatio || 0)) * weightedDailySales * 30);
};

export const explainReorderQuantity = (
  input: ReorderQuantityInput,
  scopeLabel: string,
): FormulaExplanation => {
  const result = calculateReorderQuantity(input);
  const blocked = input.totalRatio !== null
    && (input.totalRatio >= input.controlRatio || input.productPosition === '滞销款' || input.productPosition === '淘汰');
  const positionRule = input.productPosition === undefined ? '' : '；产品定位为滞销款或淘汰时同样为 0';
  return {
    description: `${scopeLabel}建议下单量由库销控制值、当前总库销比和加权日均销量计算。`,
    formula: `总库销比达到控制值时为 0${positionRule}；否则 round((控制值 − 当前总库销比) × 加权日均销量 × 30)。`,
    steps: blocked
      ? `控制值 ${format(input.controlRatio)}，当前总库销比 ${format(input.totalRatio || 0)}${input.productPosition === undefined ? '' : `，产品定位“${input.productPosition || '-'}”`}；命中停止下单条件，结果为 ${format(result)}。`
      : `round((${format(input.controlRatio)} − ${input.totalRatio === null ? '0（总库销比未计算）' : format(input.totalRatio)}) × ${format(input.weightedDailySales)} × 30) = ${format(result)}。`,
  };
};

export const calculateCountryReorderFromGap = (gap: number) => (
  gap < 0 ? Math.round(Math.abs(gap)) : 0
);

export const calculateSummaryReorderFromGaps = (
  productionInTransit: number,
  countryGaps: readonly number[],
  multiple = 20,
) => {
  const netBalance = productionInTransit + countryGaps.reduce((sum, g) => sum + g, 0);
  if (netBalance >= 0) return 0;
  return Math.ceil(Math.abs(netBalance) / multiple) * multiple;
};

export const explainSummaryReorderFromGaps = (
  productionInTransit: number,
  countryGaps: readonly number[],
  multiple = 20,
): FormulaExplanation => {
  const result = calculateSummaryReorderFromGaps(productionInTransit, countryGaps, multiple);
  const net = productionInTransit + countryGaps.reduce((sum, g) => sum + g, 0);
  return {
    description: `汇总建议返单量由“生产在途”与“四站缺口之和”合并后，按 ${multiple} 件向上取整 (CEILING)。`,
    formula: `汇总返单量 = IF(生产在途 + Σ四站缺口 ≥ 0, 0, CEILING(|生产在途 + Σ四站缺口|, ${multiple}))`,
    steps: `生产在途 ${format(productionInTransit)} + 四站缺口 (${countryGaps.map((v) => format(v)).join(' + ')}) = 净结余 ${format(net)}；${net >= 0 ? '生产在途已覆盖缺口，无需返单。' : `净缺口 ${format(Math.abs(net))} 件，向上按 ${multiple} 取整后建议下单 ${format(result)} 件。`}`,
  };
};

export const calculateSiteSummaryOrder = (orders: readonly number[], multiple = 20) => (
  Math.ceil(orders.reduce((sum, value) => sum + value, 0) / multiple) * multiple
);

export const explainSiteSummaryOrder = (
  orders: readonly [number, number, number, number],
  multiple = 20,
): FormulaExplanation => {
  const result = calculateSiteSummaryOrder(orders, multiple);
  return {
    description: `站点汇总下单仅汇总泰国、菲律宾、印度尼西亚和马来西亚四站建议返单量，并按 ${multiple} 件向上取整。`,
    formula: `站点汇总下单 = CEILING(泰国 + 菲律宾 + 印度尼西亚 + 马来西亚, ${multiple})。`,
    steps: `(${orders.map((value) => format(value)).join(' + ')}) = ${format(orders.reduce((s, v) => s + v, 0))}；向上按 ${multiple} 取整后为 ${format(result)}。`,
  };
};

export const calculateWeightedFourMonthTarget = (
  monthTargets: readonly [number, number, number, number],
  currentMonthRemainingRatio: number,
) => (
  currentMonthRemainingRatio * monthTargets[0]
  + monthTargets[1]
  + monthTargets[2]
  + (1 - currentMonthRemainingRatio) * monthTargets[3]
);

export const calculateFourCountryTotal = (values: readonly number[]) => (
  values.reduce((sum, value) => sum + value, 0)
);

export const explainNearThreeMonthTarget = (
  countryTargets: readonly [number, number, number, number],
): FormulaExplanation => {
  const result = calculateFourCountryTotal(countryTargets);
  return {
    description: '近三月目标由四个下单站点各自的四个月折算目标汇总。',
    formula: '单站近三月目标 = 当月剩余比例 × 当月目标 + 后两个月目标 + 当月已过比例 × 第四个月目标；汇总值为泰、菲、印尼、马来四站之和。',
    steps: `四站折算目标 ${countryTargets.map((value) => format(value)).join(' + ')} = ${format(result)}。`,
  };
};

export const calculateTargetDifference = (currentInventory: number, targetInventory: number) => (
  currentInventory - targetInventory
);

export const explainTargetDifference = (
  countryDifferences: readonly [number, number, number, number],
): FormulaExplanation => {
  const result = calculateFourCountryTotal(countryDifferences);
  return {
    description: '目标库存差值按四个下单站点分别计算“当前总库存 − 近三月目标”后汇总。',
    formula: '目标库存差值 = Σ四站（当前总库存 − 近三月目标）。正数表示库存高于目标，负数表示库存低于目标。',
    steps: `四站差值 ${countryDifferences.map((value) => format(value)).join(' + ')} = ${format(result)}。`,
  };
};

export const evaluateOrderJudgment = ({
  totalSku,
  orderedSku,
  siteOrder,
  unorderedThreshold,
  demandThreshold,
}: OrderJudgmentInput) => {
  const unorderedSku = totalSku - orderedSku;
  const blockedByUnordered = unorderedSku > unorderedThreshold;
  const blockedByDemand = siteOrder < demandThreshold;
  return {
    result: blockedByUnordered || blockedByDemand ? '' : '下单',
    unorderedSku,
    blockedByUnordered,
    blockedByDemand,
  } as const;
};

export const explainOrderJudgment = (
  input: OrderJudgmentInput,
  style: string,
  color: string,
): FormulaExplanation => {
  const evaluation = evaluateOrderJudgment(input);
  const thresholdChecks = [
    `未需下单 SKU ${format(evaluation.unorderedSku)} ${evaluation.blockedByUnordered ? '>' : '≤'} 阈值 ${format(input.unorderedThreshold)}`,
    `四站建议下单累计 ${format(input.siteOrder)} ${evaluation.blockedByDemand ? '<' : '≥'} 阈值 ${format(input.demandThreshold)}`,
  ].join('；');
  return {
    description: '下单判断按“款号 + 颜色”汇总 SKU 后，同时检查未需下单 SKU 数和四站建议下单累计。',
    formula: '若未需下单 SKU 数 > 阈值，或四站建议下单累计 < 阈值，则不下单；否则下单。',
    steps: `${style || '—'} / ${color || '—'} 共 ${format(input.totalSku)} 个 SKU，其中需下单 ${format(input.orderedSku)} 个、未需下单 ${format(evaluation.unorderedSku)} 个；${thresholdChecks}；结果为“${evaluation.result || '不下单'}”。`,
  };
};

export const formatFormulaExplanation = ({ formula, steps }: FormulaExplanation) => (
  `公式：${formula}\n当前代入：${steps}`
);

/**
 * 颜色比例参考口径（比例维护页专用）
 *
 * 业务前提：运营在「比例维护」页维护并确认颜色比例，30d / 90d 颜色比例由销量推导，
 * 只作为确认时的参考值与预警依据，不进入生效比例取值链，也不自动覆盖运营维护值。
 */
export interface AllocationSalesDifference {
  deltaRatio: number | null;
  isOverThreshold: boolean;
  status: 'unavailable' | 'first_seen' | 'baseline_zero' | 'compared';
  currentSales30d: number | null;
  baselineSales30d: number | null;
  baselineDate?: string | null;
}

export const calculateAllocationSalesDifference = (
  currentSales30d: number,
  comparison?: Partial<Pick<SalesBatchComparisonItem, 'currentSales30d' | 'baselineSales30d' | 'isAnomaly' | 'baselineDate'>> | null,
  thresholdPercent = 20,
  baselineDateOverride?: string | null,
): AllocationSalesDifference => {
  const baselineDate = baselineDateOverride ?? comparison?.baselineDate ?? null;
  const unavailable: AllocationSalesDifference = { deltaRatio: null, isOverThreshold: false, status: 'unavailable', currentSales30d: null, baselineSales30d: null, baselineDate };
  if (!comparison || !Number.isFinite(currentSales30d) || currentSales30d < 0 ||
    typeof comparison.currentSales30d !== 'number' || !Number.isFinite(comparison.currentSales30d) ||
    Math.abs(currentSales30d - comparison.currentSales30d) > 1e-6) return unavailable;
  const baseline = comparison.baselineSales30d;
  if (baseline === undefined) return { ...unavailable, baselineDate };
  if (baseline === null) return { ...unavailable, status: 'first_seen', currentSales30d, baselineDate };
  if (!Number.isFinite(baseline) || baseline < 0) return unavailable;
  if (baseline === 0) return { ...unavailable, status: 'baseline_zero', currentSales30d, baselineSales30d: 0, baselineDate };
  const deltaRatio = calculateSalesChangeRatio(currentSales30d, baseline);
  const threshold = Number.isFinite(thresholdPercent) && thresholdPercent > 0 ? thresholdPercent / 100 : 0.2;
  // 服务端已按当前复核规则判定时直接消费，兼容旧数据才使用本地阈值。
  const isOverThreshold = typeof comparison.isAnomaly === 'boolean'
    ? comparison.isAnomaly : deltaRatio !== null && Math.abs(deltaRatio) > threshold;
  return { deltaRatio, isOverThreshold,
    status: 'compared', currentSales30d, baselineSales30d: baseline, baselineDate };
};

export const COLOR_RATIO_REFERENCE_PERIODS = ['7d', '30d', '90d'] as const;

export type ColorRatioReferencePeriod = (typeof COLOR_RATIO_REFERENCE_PERIODS)[number];

/** 30d 与 90d 颜色比例背离预警阈值（百分点）：命中即提示运营复核。 */
export const COLOR_RATIO_DIVERGENCE_WARNING_PP = 3;

/**
 * 款内颜色 30d 比例偏差分阶阈值规则：
 * - 单款3色及以内（≤3色）：默认 10%
 * - 单款3色以上（>3色）：默认 5%
 */
export interface ColorRatioDivergenceThresholdRule {
  thresholdFewColors: number; // default 10 (%)
  thresholdManyColors: number; // default 5 (%)
}

export const DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS: ColorRatioDivergenceThresholdRule = {
  thresholdFewColors: 10,
  thresholdManyColors: 5,
};

/**
 * 根据款内颜色数动态获取 30d 比例偏差告警阈值（百分比 0~100）
 * - colorCount <= 3 => thresholdFewColors (默认 10)
 * - colorCount > 3  => thresholdManyColors (默认 5)
 */
export function getColorRatioDivergenceThreshold(
  colorCount: number,
  rule?: Partial<ColorRatioDivergenceThresholdRule> | null,
): number {
  const few = rule?.thresholdFewColors ?? DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdFewColors;
  const many = rule?.thresholdManyColors ?? DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdManyColors;
  return colorCount <= 3 ? few : many;
}

/**
 * 校验单颜色 30d 比例偏差是否超过阈值
 * 偏差口径：确认比例 - 30d参考比例 (confirmedRatio - colorRatio30d)
 */
export function isColorRatio30dOverThreshold(
  confirmedRatio: number,
  colorRatio30d: number,
  thresholdPercent: number,
  options?: { hasReference30d?: boolean; isObsolete?: boolean },
): boolean {
  if (options?.isObsolete) return false;
  if (options?.hasReference30d === false) return false;
  const divergence = confirmedRatio - colorRatio30d;
  const thresholdRatio = Math.max(0.0001, thresholdPercent / 100);
  return Math.abs(divergence) >= thresholdRatio - 1e-6;
}

export type ColorRatioReferenceColorInput = {
  colorName: string;
  colorSales7d?: number;
  colorSales30d: number;
  colorSales90d: number;
  isObsolete?: boolean;
};

export type ColorRatioReferenceItem = {
  colorName: string;
  colorSales7d: number;
  colorSales30d: number;
  colorSales90d: number;
  /** 0 ~ 1，款内非淘汰色销量归一化后的 7d 参考比例 */
  colorRatio7d: number;
  /** 0 ~ 1，款内非淘汰色销量归一化后的 30d 参考比例 */
  colorRatio30d: number;
  /** 0 ~ 1，款内非淘汰色销量归一化后的 90d 参考比例 */
  colorRatio90d: number;
  /** 30d 与 90d 参考比例的背离度（百分点） */
  divergencePp: number;
  /** 背离度 ≥ COLOR_RATIO_DIVERGENCE_WARNING_PP 时提示复核 */
  needsReview: boolean;
  /** 该颜色是否命中销量参考口径（归一化基数大于 0） */
  hasReferenceData: boolean;
  hasReference7d: boolean;
  hasReference30d: boolean;
  hasReference90d: boolean;
};

export const evaluateColorRatioDivergence = (
  colorRatio30d: number,
  colorRatio90d: number,
) => {
  const divergencePp = Number(
    (Math.abs(colorRatio30d - colorRatio90d) * 100).toFixed(2),
  );
  return {
    divergencePp,
    needsReview: divergencePp >= COLOR_RATIO_DIVERGENCE_WARNING_PP,
  } as const;
};

/**
 * 按款内（款号 × 国家）销量推导颜色比例参考值。
 * 归一化只统计非淘汰颜色，保证淘汰清 0 与在售配平互不干扰；
 * 参考口径缺失（归一化基数为 0）时比例记 0，页面按无参考值展示为 -。
 */
export const calculateColorRatioReferences = (
  colors: readonly ColorRatioReferenceColorInput[],
): ColorRatioReferenceItem[] => {
  const referenceColors = colors.filter((color) => !color.isObsolete);
  const base7d = referenceColors.reduce(
    (sum, color) => sum + Math.max(0, color.colorSales7d || 0),
    0,
  );
  const base30d = referenceColors.reduce(
    (sum, color) => sum + Math.max(0, color.colorSales30d),
    0,
  );
  const base90d = referenceColors.reduce(
    (sum, color) => sum + Math.max(0, color.colorSales90d),
    0,
  );

  return colors.map((color) => {
    const hasReferenceData = !color.isObsolete && (base7d > 0 || base30d > 0 || base90d > 0);
    const colorSales7d = color.colorSales7d ?? 0;
    const colorRatio7d =
      hasReferenceData && base7d > 0 ? Math.max(0, colorSales7d) / base7d : 0;
    const colorRatio30d =
      hasReferenceData && base30d > 0 ? Math.max(0, color.colorSales30d) / base30d : 0;
    const colorRatio90d =
      hasReferenceData && base90d > 0 ? Math.max(0, color.colorSales90d) / base90d : 0;
    const { divergencePp, needsReview } = evaluateColorRatioDivergence(
      colorRatio30d,
      colorRatio90d,
    );
    return {
      colorName: color.colorName,
      colorSales7d,
      colorSales30d: color.colorSales30d,
      colorSales90d: color.colorSales90d,
      colorRatio7d,
      colorRatio30d,
      colorRatio90d,
      divergencePp,
      needsReview: hasReferenceData && needsReview,
      hasReferenceData,
      hasReference7d: !color.isObsolete && base7d > 0,
      hasReference30d: !color.isObsolete && base30d > 0,
      hasReference90d: !color.isObsolete && base90d > 0,
    };
  });
};

export type SpuColorMetricItem = {
  colorName: string;
  /** 加权日销（件/天），用于分摊与排序 */
  colorSales: number;
  /** 近 30 天销量合计（件），页面主展示口径 */
  colorSales30d: number;
  colorAvailableStock: number;
  colorInTransitStock: number;
  confirmedRatio: number;
  suggestedRatio: number;
  divergence: number;
  lastPeriodRatio: number;
  lastPeriodDivergence: number;
  lastPeriodDivergence7d?: number;
  lastPeriodDivergence30d?: number;
  lastPeriodDivergence90d?: number;
  colorRatio7d: number;
  colorRatio30d: number;
  colorRatio90d: number;
  hasReferenceData: boolean;
  hasReference7d: boolean;
  hasReference30d: boolean;
  hasReference90d: boolean;
  isOverDivergenceThreshold: boolean;
  isOverDivergenceThreshold30d?: boolean;
  threshold30dPercent?: number;
  isObsolete: boolean;
  hasDraft: boolean;
};

/**
 * 款内颜色聚合指标与销量偏离度（唯一真相源）
 * - 淘汰色不参与动销份额与偏离预警；
 * - 销量差值 = 确认比例 - 建议比例；
 * - 上期参考差异 = 确认比例 - 90d参考比例（无 90d 时以建议比例兜底）。
 */
export const calculateSpuColorMetrics = (
  colorGroups: ReadonlyArray<{
    colorName: string;
    maintainedConfirmedRatio?: number | null;
    skus: ReadonlyArray<{
      weightedDailySales?: number;
      availableStock?: number;
      inTransitStock?: number;
      finalRatio?: number;
      sales7d?: number;
      sales30d?: number;
      sales90d?: number;
      isObsolete?: boolean;
      skuPosition?: string;
      productPosition?: string;
      spuPosition?: string;
      isDraft?: boolean;
    }>;
  }>,
  totalWeightedSales: number,
  divergenceThresholdPercent: number = COLOR_RATIO_DIVERGENCE_WARNING_PP,
  divergenceRule?: Partial<ColorRatioDivergenceThresholdRule> | null,
): SpuColorMetricItem[] => {
  const thresholdRatio = Math.max(0.01, (divergenceThresholdPercent || COLOR_RATIO_DIVERGENCE_WARNING_PP) / 100);
  const isSkuObsolete = (s: {
    isObsolete?: boolean;
    skuPosition?: string;
    productPosition?: string;
    spuPosition?: string;
  }) =>
    classifyColorPositioning({
      productPosition:
        s.skuPosition && s.skuPosition !== '未标注' && s.skuPosition !== '未找到'
          ? s.skuPosition
          : s.productPosition,
      spuPosition: s.spuPosition,
      isObsolete: s.isObsolete,
    }).status === 'eliminated';

  const refInputs = colorGroups.map((group) => {
    const isObsolete = group.skus.length > 0 && group.skus.every((s) => isSkuObsolete(s));
    const colorSales7d = group.skus.reduce((sum, s) => sum + Math.max(0, s.sales7d || 0), 0);
    const colorSales30d = group.skus.reduce((sum, s) => sum + Math.max(0, s.sales30d || 0), 0);
    const colorSales90d = group.skus.reduce((sum, s) => sum + Math.max(0, s.sales90d || 0), 0);
    return {
      colorName: group.colorName,
      isObsolete,
      colorSales7d,
      colorSales30d,
      colorSales90d,
    };
  });
  const references = calculateColorRatioReferences(refInputs);
  const refMap = new Map(references.map((r) => [r.colorName, r]));

  const nonObsoleteTotalSales = colorGroups.reduce((sum, group) => {
    const isObsolete = group.skus.length > 0 && group.skus.every((s) => isSkuObsolete(s));
    if (isObsolete) return sum;
    return sum + group.skus.reduce((sSum, s) => sSum + (s.weightedDailySales || 0), 0);
  }, 0);
  const effectiveTotalSales = nonObsoleteTotalSales > 0 ? nonObsoleteTotalSales : totalWeightedSales;
  // 分阶阈值只按在售色计款内颜色数；淘汰色不参与比例判断，也不应把款推入更宽的阈值档。
  const activeColorCount = colorGroups.reduce((count, group) => {
    const isObsolete = group.skus.length > 0 && group.skus.every((s) => isSkuObsolete(s));
    return count + (isObsolete ? 0 : 1);
  }, 0);

  return colorGroups.map((group) => {
    let colorSales = 0;
    let colorAvailableStock = 0;
    let colorInTransitStock = 0;
    let confirmedRatio = 0;
    let hasDraft = false;
    let allObsolete = group.skus.length > 0;

    for (const sku of group.skus) {
      colorSales += sku.weightedDailySales || 0;
      colorAvailableStock += sku.availableStock || 0;
      colorInTransitStock += sku.inTransitStock || 0;
      confirmedRatio += sku.finalRatio || 0;
      if (sku.isDraft) hasDraft = true;
      if (!isSkuObsolete(sku)) allObsolete = false;
    }

    if (
      !allObsolete &&
      !hasDraft &&
      typeof group.maintainedConfirmedRatio === 'number' &&
      Number.isFinite(group.maintainedConfirmedRatio)
    ) {
      confirmedRatio = group.maintainedConfirmedRatio;
    }

    const ref = refMap.get(group.colorName);
    const suggestedRatio = !allObsolete && effectiveTotalSales > 0 ? colorSales / effectiveTotalSales : 0;
    const divergence = confirmedRatio - suggestedRatio;
    const lastPeriodRatio = ref?.colorRatio90d ?? 0;
    const lastPeriodDivergence = ref?.hasReference90d ? confirmedRatio - lastPeriodRatio : 0;
    const lastPeriodDivergence7d = ref?.hasReference7d ? confirmedRatio - (ref?.colorRatio7d ?? 0) : 0;
    const lastPeriodDivergence30d = ref?.hasReference30d ? confirmedRatio - (ref?.colorRatio30d ?? 0) : 0;
    const lastPeriodDivergence90d = lastPeriodDivergence;
    const isOverDivergenceThreshold =
      Boolean(ref?.hasReference90d) &&
      !allObsolete && Math.abs(lastPeriodDivergence) >= thresholdRatio;

    const colorCount = activeColorCount;
    const threshold30dPercent = getColorRatioDivergenceThreshold(colorCount, divergenceRule);
    const isOverDivergenceThreshold30d = isColorRatio30dOverThreshold(
      confirmedRatio,
      ref?.colorRatio30d ?? 0,
      threshold30dPercent,
      {
        hasReference30d: Boolean(ref?.hasReference30d),
        isObsolete: allObsolete,
      },
    );

    return {
      colorName: group.colorName,
      colorSales: Number(colorSales.toFixed(1)),
      colorSales30d: Math.round(ref?.colorSales30d ?? 0),
      colorAvailableStock,
      colorInTransitStock,
      confirmedRatio,
      suggestedRatio,
      divergence,
      lastPeriodRatio,
      lastPeriodDivergence,
      lastPeriodDivergence7d,
      lastPeriodDivergence30d,
      lastPeriodDivergence90d,
      colorRatio7d: ref?.colorRatio7d ?? 0,
      colorRatio30d: ref?.colorRatio30d ?? 0,
      colorRatio90d: ref?.colorRatio90d ?? lastPeriodRatio,
      hasReferenceData: Boolean(ref?.hasReferenceData),
      hasReference7d: Boolean(ref?.hasReference7d),
      hasReference30d: Boolean(ref?.hasReference30d),
      hasReference90d: Boolean(ref?.hasReference90d),
      isOverDivergenceThreshold,
      isOverDivergenceThreshold30d,
      threshold30dPercent,
      isObsolete: allObsolete,
      hasDraft,
    };
  });
};

export const explainColorRatioReference = (): FormulaExplanation => ({
  description:
    '30d / 90d 颜色比例由该颜色本期销量除以款内非淘汰色销量合计得到，仅作运营确认颜色比例时的参考，不参与下单分摊。',
  formula: `颜色参考比例 = 该颜色当期销量 ÷ 款内非淘汰色当期销量合计（分别按 30d、90d 各算一次）；背离度 = |30d 参考比例 − 90d 参考比例| × 100，≥ ${COLOR_RATIO_DIVERGENCE_WARNING_PP}pp 提示复核。`,
  steps: `生效比例仍按取值链取自运营确认值：淘汰清 0 → 运营确认 → 90d 归一化 → 30d 归一化。参考比例只做展示与预警，不写回生效比例。`,
});

export const explainProductionAllocation = (
  allocated: number,
  poolTotal: number,
  countryName: string,
): FormulaExplanation => ({
  description: countryName + '生产在途取四国补货分货结果，只计入实际分到本国的生产数量，共享余池不计入任何国家。',
  formula: '站点生产在途 = 该 SKU 四国补货快照中分到本国的生产数量',
  steps: '该 SKU 生产池 ' + format(poolTotal) + ' 件，分到' + countryName + ' ' + format(allocated) + ' 件，其余为共享余池及其他国家已分。',
});

export const explainSummaryProductionTransit = (
  countryProductions: readonly { countryName: string; value: number }[],
  total: number,
): FormulaExplanation => ({
  description: '汇总生产在途展示采购生产池总量，包含已分到四国的生产与尚未分配的共享余池，不等于各国生产在途加总。',
  formula: '汇总生产在途 = 四国已分生产 + 共享余池',
  steps: '四国已分 ' + countryProductions.map((c) => c.countryName + '(' + format(c.value) + ')').join(' + ') + '，汇总按生产池 ' + format(total) + ' 件展示。',
});

export const explainAvailableStockSalesRatio = (
  available: number,
  sales30d: number,
  scopeLabel = '',
): FormulaExplanation => {
  if (sales30d <= 0) {
    return {
      description: scopeLabel + '可用库销比反映当前本地可用库存能够支撑的历史动销月数。',
      formula: '可用库销比 = 站点可用库存 ÷ 近30天销量',
      steps: '可用库存 ' + format(available) + '，近30天销量为 0，可用库销比跳过计算。',
    };
  }
  const ratio = available / sales30d;
  return {
    description: scopeLabel + '可用库销比反映当前本地可用库存能够支撑的历史动销月数。',
    formula: '可用库销比 = 站点可用库存 ÷ 近30天销量',
    steps: '(可用库存 ' + format(available) + ' ÷ 近30天销量 ' + format(sales30d) + ') = ' + ratio.toFixed(2) + ' 月。',
  };
};

export const explainTotalStockSalesRatio = (
  totalInventory: number,
  sales30d: number,
  scopeLabel = '',
): FormulaExplanation => {
  if (sales30d <= 0) {
    return {
      description: scopeLabel + '总库销比反映全链总库存（含本地与在途）能够支撑的历史动销月数。',
      formula: '总库销比 = 总库存 ÷ 近30天销量',
      steps: '总库存 ' + format(totalInventory) + '，近30天销量为 0，总库销比跳过计算。',
    };
  }
  const ratio = totalInventory / sales30d;
  return {
    description: scopeLabel + '总库销比反映全链总库存（含本地与在途）能够支撑的历史动销月数。',
    formula: '总库销比 = 总库存 ÷ 近30天销量',
    steps: '(总库存 ' + format(totalInventory) + ' ÷ 近30天销量 ' + format(sales30d) + ') = ' + ratio.toFixed(2) + ' 月。',
  };
};

export const explainStockoutDate = (
  available: number,
  sales7d: number,
  snapshotDate: string | null,
  stockoutDate: string | null,
  scopeLabel = '',
): FormulaExplanation => {
  if (sales7d <= 0) {
    return {
      description: scopeLabel + '站点库存断货日预估本地可用库存消耗完毕的自然日期。',
      formula: '站点库存断货日 = 快照日期 + 可用库存 × 7 ÷ 近7天销量',
      steps: '近7天销量为 0，断货日不计算。',
    };
  }
  const days = (available * 7) / sales7d;
  return {
    description: scopeLabel + '站点库存断货日预估本地可用库存消耗完毕的自然日期。',
    formula: '站点库存断货日 = 快照日期 + 可用库存 × 7 ÷ 近7天销量',
    steps: '快照日期(' + (snapshotDate || '—') + ') + 可用库存(' + format(available) + ') × 7 ÷ 近7天销量(' + format(sales7d) + ')（折合约 ' + days.toFixed(1) + ' 天）= 预估断货日 ' + (stockoutDate || '—') + '。',
  };
};

export const explainAvailableAndInboundStockoutDate = (
  availableAndInbound: number,
  sales7d: number,
  snapshotDate: string | null,
  stockoutDate: string | null,
  scopeLabel = '',
): FormulaExplanation => {
  if (sales7d <= 0) {
    return {
      description: scopeLabel + '含在途库存可能断货日预估本地与海外在途库存整体消耗完毕的自然日期。',
      formula: '含在途库存断货日 = 快照日期 + (可用库存 + 海外在途) × 7 ÷ 近7天销量',
      steps: '近7天销量为 0，含在途断货日不计算。',
    };
  }
  const days = (availableAndInbound * 7) / sales7d;
  return {
    description: scopeLabel + '含在途库存可能断货日预估本地与海外在途库存整体消耗完毕的自然日期。',
    formula: '含在途库存断货日 = 快照日期 + (可用库存 + 海外在途) × 7 ÷ 近7天销量',
    steps: '快照日期(' + (snapshotDate || '—') + ') + (可用+在途 ' + format(availableAndInbound) + ') × 7 ÷ 近7天销量(' + format(sales7d) + ')（折合约 ' + days.toFixed(1) + ' 天）= 预估断货日 ' + (stockoutDate || '—') + '。',
  };
};

export const explainSummaryFourCountrySum = (
  roleLabel: string,
  countryValues: readonly { countryName: string; value: number }[],
  total: number,
): FormulaExplanation => ({
  description: '汇总「' + roleLabel + '」为各站点（' + countryValues.map((c) => c.countryName).join('、') + '）' + roleLabel + '之和。',
  formula: '汇总' + roleLabel + ' = ' + countryValues.map((c) => c.countryName).join(' + ') + ' ' + roleLabel + '加总',
  steps: countryValues.map((c) => c.countryName + '(' + format(c.value) + ')').join(' + ') + ' = ' + format(total) + ' 件。',
});

// v9 离线迁移核心。现有快照、审批、导出和页面暂不调用以下公式。
const V9_ONE_DAY_MS = 86_400_000;
// 仅复用不可变的 UTC 日历转换；各表/国家计算共用同一日历，容量固定有界。
const V9_DATE_CACHE_LIMIT = 4096;
const v9DateNumbers = new Map<string, number>();
const v9DateStrings = new Map<number, string>();
const v9MonthKeyByMs = new Map<number, string>();
const v9MonthDaysCache = new Map<string, number>();
const v9NextMonthCurveCache = new WeakMap<ReplenishmentV9GrowthCurve, string | null>();
const ROUND_BUF = new ArrayBuffer(8);
const ROUND_VIEW = new DataView(ROUND_BUF);
const POW10_BIGINT = [1n, 10n, 100n, 1000n, 10000n, 100000n, 1000000n] as const;

const V9_MONTH_DEMAND = Symbol('v9MonthDemand');
type V9FastDemand = ReplenishmentV9Demand & { [V9_MONTH_DEMAND]?: (monthKey: string) => number };
interface V9CalendarWindow {
  ms: Float64Array;
  dateStr: string[];
  monthKey: string[];
}
const V9_CALENDAR_CACHE_LIMIT = 128;
const v9CalendarCache = new Map<string, V9CalendarWindow>();
const BISECTION_CDF_SCRATCH = [
  new Float64Array(512),
  new Float64Array(512),
  new Float64Array(512),
  new Float64Array(512),
];

const cacheV9Date = (date: string, value: number) => {
  if (v9DateNumbers.size >= V9_DATE_CACHE_LIMIT) {
    v9DateNumbers.clear();
    v9DateStrings.clear();
    v9MonthKeyByMs.clear();
  }
  v9DateNumbers.set(date, value);
  v9DateStrings.set(value, date);
  v9MonthKeyByMs.set(value, date.slice(0, 7));
};

const getV9CalendarWindow = (baseMs: number, dayCount: number): V9CalendarWindow => {
  if (dayCount <= 0) {
    return { ms: new Float64Array(0), dateStr: [], monthKey: [] };
  }
  const canCache = dayCount <= 512 && Number.isInteger(baseMs);
  const cacheKey = canCache ? `${baseMs}:${dayCount}` : '';
  if (canCache) {
    const cached = v9CalendarCache.get(cacheKey);
    if (cached) return cached;
  }
  const ms = new Float64Array(dayCount);
  const dateStr = new Array<string>(dayCount);
  const monthKey = new Array<string>(dayCount);
  for (let i = 0; i < dayCount; i += 1) {
    const d = baseMs + i * V9_ONE_DAY_MS;
    ms[i] = d;
    const s = v9DateString(d);
    dateStr[i] = s;
    let m = v9MonthKeyByMs.get(d);
    if (m === undefined) {
      m = s.slice(0, 7);
      if (d % V9_ONE_DAY_MS === 0 && v9MonthKeyByMs.size < V9_DATE_CACHE_LIMIT) {
        v9MonthKeyByMs.set(d, m);
      }
    }
    monthKey[i] = m;
  }
  const win: V9CalendarWindow = { ms, dateStr, monthKey };
  if (canCache) {
    if (v9CalendarCache.size >= V9_CALENDAR_CACHE_LIMIT) v9CalendarCache.clear();
    v9CalendarCache.set(cacheKey, win);
  }
  return win;
};

type V9CompiledArrivals =
  | { kind: 'empty'; lastMs: number }
  | { kind: 'single'; ms: number; qty: number; lastMs: number }
  | { kind: 'map'; map: Map<number, number>; lastMs: number };

const v9CompileArrivals = (arrivals: ReplenishmentV9SimulationInput['arrivals'], baseMs = -Infinity): V9CompiledArrivals => {
  if (arrivals.length === 0) return { kind: 'empty', lastMs: baseMs - V9_ONE_DAY_MS };
  if (arrivals.length === 1) {
    const ms = v9DateNumber(arrivals[0].date);
    const qty = v9Nonnegative(arrivals[0].quantity, '到仓数量');
    return { kind: 'single', ms, qty, lastMs: ms >= baseMs && qty > 0 ? ms : baseMs - V9_ONE_DAY_MS };
  }
  const map = v9ArrivalMap(arrivals);
  let lastMs = baseMs - V9_ONE_DAY_MS;
  for (const [date, qty] of map) {
    if (date >= baseMs && qty > 0 && date > lastMs) lastMs = date;
  }
  return { kind: 'map', map, lastMs };
};

const v9ValidateArrivals = (arrivals: ReplenishmentV9SimulationInput['arrivals']): void => {
  for (let i = 0; i < arrivals.length; i += 1) {
    v9DateNumber(arrivals[i].date);
    v9Nonnegative(arrivals[i].quantity, '到仓数量');
  }
};

const v9SumOtherArrivals = (
  compiled: V9CompiledArrivals,
  arrivalMs: number,
  endMs: number,
): number => {
  if (compiled.kind === 'empty') return 0;
  if (compiled.kind === 'single') {
    return compiled.ms > arrivalMs && compiled.ms <= endMs ? compiled.qty : 0;
  }
  let sum = 0;
  for (const [date, qty] of compiled.map) {
    if (date > arrivalMs && date <= endMs) sum += qty;
  }
  return sum;
};

const v9CompiledArrivalAt = (compiled: V9CompiledArrivals, dateMs: number): number => {
  if (compiled.kind === 'empty') return 0;
  if (compiled.kind === 'single') return dateMs === compiled.ms ? compiled.qty : 0;
  return compiled.map.get(dateMs) ?? 0;
};

const v9DateNumber = (date: string): number => {
  const cached = v9DateNumbers.get(date);
  if (cached !== undefined) return cached;
  const value = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(value)
    || new Date(value).toISOString().slice(0, 10) !== date) {
    throw new Error(`v9 日期无效：${date}`);
  }
  cacheV9Date(date, value);
  return value;
};

const v9DateString = (value: number): string => {
  const cached = v9DateStrings.get(value);
  if (cached !== undefined) return cached;
  const date = new Date(value).toISOString().slice(0, 10);
  // 小数日/扩展年份保持原行为，但不能污染规范 YYYY-MM-DD 的双向映射。
  if (value % V9_ONE_DAY_MS === 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    cacheV9Date(date, value);
  }
  return date;
};
const v9Nonnegative = (value: number, name: string): number => {
  if (!Number.isFinite(value) || value < 0) throw new Error(`v9 ${name}必须是非负有限数`);
  return value;
};

const v9ArrivalMap = (arrivals: ReplenishmentV9SimulationInput['arrivals']) => {
  const result = new Map<number, number>();
  for (const arrival of arrivals) {
    const date = v9DateNumber(arrival.date);
    const quantity = v9Nonnegative(arrival.quantity, '到仓数量');
    result.set(date, (result.get(date) ?? 0) + quantity);
  }
  return result;
};

const v9DemandAt = (demand: ReplenishmentV9Demand, date: number) =>
  v9Nonnegative(demand(v9DateString(date)), '逐日需求');

export const addV9Days = (date: string, days: number): string =>
  v9DateString(v9DateNumber(date) + days * V9_ONE_DAY_MS);

/** 从基准日所在月起覆盖六个自然月，末节点取第六个月最后一天。 */
export function calculateFourCountryReplenishmentEndDate(baseDate: string): string {
  const date = new Date(v9DateNumber(baseDate));
  return v9DateString(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 6, 0));
}

/** 来源值保持原样，正权重款国归一；有效全零不均摊、不补正。 */
export const normalizeV9ColorRatios = (
  weights: Readonly<Record<string, number | null>>,
): ReplenishmentV9ColorShares => {
  const entries = Object.entries(weights);
  let totalWeight = 0;
  for (const [, weight] of entries) {
    if (weight === null) continue;
    v9Nonnegative(weight, '颜色比例');
    if (weight > 1) throw new Error('v9 单个颜色比例不得超过100%');
    totalWeight += weight;
  }
  if (!entries.length || entries.some(([, weight]) => weight === null)) {
    return { status: 'missing', totalWeight, shares: Object.fromEntries(entries.map(([color, weight]) => [color, weight === 0 ? 0 : null])) };
  }
  return {
    status: totalWeight > 0 ? 'ready' : 'all_zero',
    totalWeight,
    shares: Object.fromEntries(entries.map(([color, weight]) => [color, totalWeight > 0 ? (weight ?? 0) / totalWeight : 0])),
  };
};

export const calculateV9CycleDays = (country: ReplenishmentV9CountryCode, tier: string): number => {
  const parameters = REPLENISHMENT_V9_PARAMETERS;
  const safety = parameters.safetyDays[country];
  const days = tier === 'T0' || tier === 'T1' || tier === 'T2'
    ? safety[tier] : parameters.defaultSafetyDays;
  return parameters.productionDays + parameters.logisticsDays[country] + parameters.bufferDays + days;
};

export const chooseV9DemandTrack = (input: ReplenishmentV9TrackInput): ReplenishmentV9TrackChoice => {
  const p = v9Nonnegative(input.planNeed, '计划轨需求');
  const t = input.targetNeed === null ? null : v9Nonnegative(input.targetNeed, '目标轨需求');
  const lo = t === null ? 0 : Math.min(p, t);
  const hi = t === null ? p : Math.max(p, t);
  const relativeDifference = lo <= 1e-9 ? null : (hi - lo) / lo;
  const rel = relativeDifference ?? Infinity;
  const plan: ReplenishmentV9TrackChoice = { need: p, track: 'PLAN', relativeDifference };
  if (input.ratioReviewRequired) return { need: 0, track: 'REVIEW_REQUIRED', relativeDifference };
  if (input.override === 'PLAN') return plan;
  if (input.override === 'TGT' && t !== null) return { need: t, track: 'TGT', relativeDifference };
  if (input.tier === 'T2') {
    if (input.currentStockout && t !== null && t > 0) {
      if (t > p) return { need: t, track: 'TGT_OS', relativeDifference };
      return p > t ? { need: p, track: 'PLAN', relativeDifference, targetTooLow: true } : plan;
    }
    return plan;
  }
  if (t === null || t <= 0) return plan;
  if (input.tier !== 'T0' && input.tier !== 'T1') return plan;
  let track: ReplenishmentV9TrackChoice['track'];
  let need: number;
  if (input.tier === 'T0') {
    if (input.country === 'PH' || input.country === 'ID') {
      // 对齐原包 track_pick.py：T0 菲/印以目标为主轴、永不回落计划轨（<2P 取完整目标轨，≥2P 按 0.8/0.9/1.0 阶梯兜底）。
      if (t < 2 * p) {
        return { need: t, track: 'TGT', relativeDifference };
      }
      if (0.8 * t >= p) {
        return { need: 0.8 * t, track: 'TGTx80', relativeDifference };
      }
      if (0.9 * t >= p) {
        return { need: 0.9 * t, track: 'TGTx90', relativeDifference };
      }
      return { need: t, track: 'TGT', relativeDifference };
    }
    track = rel >= 0.5 ? 'TGTx80' : 'TGT';
    need = track === 'TGTx80' ? t * 0.8 : t;
  } else {
    track = rel < 0.2 ? 'TGT' : rel < 0.5 ? 'AVG' : 'MAXx80';
    need = track === 'AVG' ? (p + t) / 2
      : track === 'MAXx80' ? hi * 0.8
        : t;
  }
  // 统一兜底（仅 T0 泰/马 与 T1）：保留 90% 门槛缓冲，仅当计算需求低于计划轨 90% 时回落计划轨并标目标过低。
  return p > 0 && need < p * 0.9
    ? { ...plan, targetTooLow: true }
    : { need, track, relativeDifference };
};

export interface ReplenishmentV10StockoutEvalInput {
  localStock: number;
  realDaily: number;
  sales30d: number;
  sales90d: number;
  eliminated?: boolean;
  holdReason?: string | null;
}

/**
 * V10 当前断货判据（G1）：
 * - 淘汰/特殊挂起/无库存且无日均销量 -> false；
 * - 本地库存 <= 3 -> true；
 * - 否则 localStock <= 8 且前 60 天日均 a60 > 0 且近 30 天日均 a30 < a60 * 0.8 -> true。
 */
export const evaluateV10CurrentStockout = (input: ReplenishmentV10StockoutEvalInput): boolean => {
  if (input.eliminated || input.holdReason) return false;
  if (!Number.isFinite(input.localStock)) throw new Error('v10 本地库存必须是有限数');
  const realDaily = v9Nonnegative(input.realDaily, '真实日均');
  const localStock = input.localStock;
  if (localStock <= 0 && realDaily <= 0) return false;
  if (localStock <= 3) return true;
  if (localStock > 8) return false;
  const sales30d = v9Nonnegative(input.sales30d, '30天销量');
  const sales90d = v9Nonnegative(input.sales90d, '90天销量');
  const a30 = sales30d / 30;
  const a60 = Math.max(0, sales90d - sales30d) / 60;
  return a60 > 0 && a30 < a60 * 0.8;
};

export interface ReplenishmentV10RhythmDemandInput {
  monthlyTargets: Readonly<Record<string, number | null>>;
  skuShare: number | null;
  planDemand: ReplenishmentV9Demand;
  choice: Pick<ReplenishmentV9TrackChoice, 'track' | 'need'>;
  startDate: string;
  endDate: string;
  /** 目标轨需求；传入时优先用于校准非 AVG 轨系数。 */
  targetNeed?: number | null;
  /** 直接指定缩放系数（例如全窗口复用周期校准后的 rhythmRate）。 */
  rateOverride?: number;
}

export interface ReplenishmentV10RhythmDemandResult {
  demand: ReplenishmentV9Demand;
  rate: number;
}

const getUtcDaysInMonth = (yearMonth: string): number => {
  const cached = v9MonthDaysCache.get(yearMonth);
  if (cached !== undefined) return cached;
  const [yearStr, monthStr] = yearMonth.split('-');
  const year = Number.parseInt(yearStr ?? '', 10);
  const month = Number.parseInt(monthStr ?? '', 10);
  const days = !Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12
    ? 30
    : new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (v9MonthDaysCache.size < 256) v9MonthDaysCache.set(yearMonth, days);
  return days;
};

/**
 * V10 节奏需求生成器（C2）：
 * - PLAN / REVIEW_REQUIRED / 无有效份额 直接复用 planDemand（rate = 1）；
 * - 有月目标则按 target[ym] * skuShare / daysInMonth(ym) 构造月度形态，无目标月回落 planDemand；
 * - AVG 取 (planDemand + rawTarget) / 2 后与其它目标轨统一按 rate = choice.need / sumRaw 缩放，消除 AVG 双重缩放。
 */
export const createV10RhythmDemand = (
  input: ReplenishmentV10RhythmDemandInput,
): ReplenishmentV10RhythmDemandResult => {
  if (
    input.choice.track === 'PLAN' ||
    input.choice.track === 'REVIEW_REQUIRED' ||
    input.skuShare === null ||
    input.skuShare <= 0
  ) {
    return { demand: input.planDemand, rate: 1 };
  }
  v9Nonnegative(input.skuShare, 'SKU拆分比例');
  const start = v9DateNumber(input.startDate);
  const end = v9DateNumber(input.endDate);
  if (end < start) {
    return { demand: input.planDemand, rate: 1 };
  }

  const fastPlan = (input.planDemand as V9FastDemand)[V9_MONTH_DEMAND];
  const rawShapeByMonth = (month: string): number => {
    const target = input.monthlyTargets[month];
    const planVal = fastPlan ? fastPlan(month) : v9Nonnegative(input.planDemand(`${month}-01`), '计划逐日需求');
    const targetDaily =
      target !== null && target !== undefined && target > 0
        ? (target * (input.skuShare as number)) / getUtcDaysInMonth(month)
        : planVal;
    if (input.choice.track === 'AVG') {
      return (planVal + targetDaily) / 2;
    }
    return targetDaily;
  };
  const rawShape = (date: string): number => {
    if (fastPlan) return rawShapeByMonth(date.slice(0, 7));
    const month = date.slice(0, 7);
    const target = input.monthlyTargets[month];
    const targetDaily =
      target !== null && target !== undefined && target > 0
        ? (target * (input.skuShare as number)) / getUtcDaysInMonth(month)
        : v9Nonnegative(input.planDemand(date), '计划逐日需求');
    if (input.choice.track === 'AVG') {
      return (v9Nonnegative(input.planDemand(date), '计划逐日需求') + targetDaily) / 2;
    }
    return targetDaily;
  };

  let rate = 1;
  if (input.rateOverride !== undefined && Number.isFinite(input.rateOverride)) {
    rate = input.rateOverride;
  } else if (
    input.choice.track !== 'AVG' &&
    input.targetNeed !== null &&
    input.targetNeed !== undefined &&
    input.targetNeed > 1e-9
  ) {
    rate = Math.max(0.05, Math.min(1, input.choice.need / input.targetNeed));
  } else {
    let sumRaw = 0;
    const dayCount = Math.floor((end - start) / V9_ONE_DAY_MS) + 1;
    const cal = getV9CalendarWindow(start, dayCount);
    if (fastPlan) {
      let prevMonth = '';
      let prevRaw = 0;
      for (let i = 0; i < dayCount; i += 1) {
        const m = cal.monthKey[i];
        if (m !== prevMonth) {
          prevMonth = m;
          prevRaw = rawShapeByMonth(m);
        }
        sumRaw += prevRaw;
      }
    } else {
      for (let i = 0; i < dayCount; i += 1) {
        sumRaw += rawShape(cal.dateStr[i]);
      }
    }
    rate = sumRaw > 1e-9 ? input.choice.need / sumRaw : 1;
  }
  let monthCache: Record<string, number> | null = null;
  let lastMonth = '';
  let lastMonthVal = 0;
  const demandByMonth = (month: string): number => {
    if (month === lastMonth) return lastMonthVal;
    let value = monthCache?.[month];
    if (value === undefined) {
      value = rawShapeByMonth(month) * rate;
      if (!monthCache) monthCache = Object.create(null) as Record<string, number>;
      monthCache[month] = value;
    }
    lastMonth = month;
    lastMonthVal = value;
    return value;
  };
  let dateCache: Record<string, number> | null = null;
  const demand: V9FastDemand = (date: string) => {
    if (fastPlan) return demandByMonth(date.slice(0, 7));
    let value = dateCache?.[date];
    if (value === undefined) {
      value = rawShape(date) * rate;
      if (!dateCache) dateCache = Object.create(null) as Record<string, number>;
      dateCache[date] = value;
    }
    return value;
  };
  if (fastPlan) demand[V9_MONTH_DEMAND] = demandByMonth;
  return { demand, rate };
};

/** 库存不足时归零，实际销售加死区损失等于理论需求。 */
export const simulateV9Inventory = (input: ReplenishmentV9SimulationInput): ReplenishmentV9Simulation => {
  const base = v9DateNumber(input.baseDate);
  const end = v9DateNumber(input.endDate);
  if (end < base) throw new Error('v9 推演终点不得早于业务基准日');
  const arrivals = v9CompileArrivals(input.arrivals, base);
  let stock = v9Nonnegative(input.localStock, '本地库存');
  const dayCount = Math.floor((end - base) / V9_ONE_DAY_MS) + 1;
  const cal = getV9CalendarWindow(base, dayCount);
  const days = new Array<ReplenishmentV9Simulation['days'][number]>(dayCount);
  const fastDemand = (input.demand as V9FastDemand)[V9_MONTH_DEMAND];
  let theoreticalNeed = 0;
  let actualSales = 0;
  let lostSales = 0;
  let prevMonth = '';
  let prevDem = 0;
  for (let i = 0; i < dayCount; i += 1) {
    const d = cal.ms[i];
    const openingStock = stock;
    const arrivalQuantity = v9CompiledArrivalAt(arrivals, d);
    stock += arrivalQuantity;
    let demand: number;
    if (fastDemand) {
      const m = cal.monthKey[i];
      if (m !== prevMonth) {
        prevMonth = m;
        prevDem = fastDemand(m);
      }
      demand = prevDem;
    } else {
      demand = v9Nonnegative(input.demand(cal.dateStr[i]), '逐日需求');
    }
    const sold = Math.min(stock, demand);
    const lost = demand - sold;
    stock -= sold;
    days[i] = { date: cal.dateStr[i], openingStock, arrivalQuantity, demand, actualSales: sold, lostSales: lost, closingStock: stock };
    theoreticalNeed += demand;
    actualSales += sold;
    lostSales += lost;
  }
  return { days, theoreticalNeed, actualSales, lostSales, closingStock: stock };
};

/** 原包图例固定按基准真实日均的30天量分段；无销量/淘汰/封存不标库存充足。 */
export function classifyFourCountryReplenishmentInventoryBand(stock: number, realDaily: number, enabled = true): FourCountryReplenishmentInventoryBand {
  if (!enabled || realDaily <= 0) return 'unknown';
  return stock <= 0 ? 'out' : stock < Math.max(realDaily * 30, 1) ? 'warning' : 'safe';
}

/** V9展示月销取真实日均的30天量，与原始近30天实际销量分别保留。 */
export function calculateFourCountryReplenishmentMonthlySales(realDaily: number): number {
  return Math.round(realDaily * 30);
}

export function calculateFourCountryReplenishmentSkuBoardMetrics(input: {
  baseDate: string; endDate: string; cutDate: string; sales30d: number; realDaily: number; enabled: boolean;
  judgmentDate?: string;
  trajectory: readonly [number, number, number, number][];
  arrivals: readonly { date: string; quantity: number }[];
  stockoutSegments: readonly ReplenishmentV9StockoutSegment[];
  totalSupply?: number;
}): FourCountryReplenishmentSkuBoardMetrics {
  const len = input.trajectory.length;
  const baseMs = v9DateNumber(input.baseDate);
  const cal = getV9CalendarWindow(baseMs, len);
  const boundary = input.judgmentDate ?? addV9Days(input.cutDate, 1);
  const cutExclusive = v9DateNumber(boundary);
  const judgeOrCut = input.judgmentDate ?? input.cutDate;
  let cutStockoutDays = 0;
  let cutLostSales = 0;
  let judgeHasLostSales = false;
  const dailyBands = new Array<FourCountryReplenishmentInventoryBand>(len);
  for (let i = 0; i < len; i += 1) {
    const values = input.trajectory[i];
    if (input.enabled && cal.ms[i] < cutExclusive && values[3] > 0) {
      cutStockoutDays += 1;
      cutLostSales += values[3];
    }
    if (cal.dateStr[i] === judgeOrCut && values[3] > 0) {
      judgeHasLostSales = true;
    }
    dailyBands[i] = classifyFourCountryReplenishmentInventoryBand(values[0], input.realDaily, input.enabled);
  }
  let longest = 0;
  if (input.enabled) {
    const endNextMs = v9DateNumber(addV9Days(input.endDate, 1));
    for (const segment of input.stockoutSegments) {
      const segEnd = Math.min(segment.resumedDate ? v9DateNumber(segment.resumedDate) : endNextMs, cutExclusive);
      const span = (segEnd - v9DateNumber(segment.startDate)) / V9_ONE_DAY_MS;
      if (span > longest) longest = span;
    }
  }
  const lastValues = len > 0 ? input.trajectory[len - 1] : undefined;
  const finalStock = lastValues ? lastValues[0] : 0;
  const lastStockoutStart = input.enabled ? input.stockoutSegments.at(-1)?.startDate ?? null : null;
  let lastArrival: string | null = null;
  for (const event of input.arrivals) {
    if (event.quantity > 0 && (lastArrival === null || event.date > lastArrival)) {
      lastArrival = event.date;
    }
  }
  // mk_board_v6.clear_of：按基准真实日均外推，Python round，最多334天。
  const clearDays = input.realDaily > 0 ? roundV9Decimal(finalStock / input.realDaily, 0) : 0;
  const coverageDays = input.realDaily > 0 && input.totalSupply !== undefined ? roundV9Decimal(input.totalSupply / input.realDaily, 0) : null;
  return {
    sales30d: input.sales30d,
    cutStockoutDays,
    cutLostSales,
    maxStockoutDays: longest,
    cannotReachCut: input.enabled && (!input.judgmentDate || cutStockoutDays > 0) && judgeHasLostSales,
    closingStock: input.enabled ? finalStock : input.totalSupply ?? finalStock,
    sellUntilDate: !input.enabled || input.realDaily <= 0 ? null : finalStock > 0
      ? addV9Days(input.endDate, Math.min(clearDays, 334)) : lastStockoutStart,
    sellUntilCapped: input.enabled && clearDays > 334,
    mainArrivalDate: lastArrival,
    dailyBands,
    coverageDays, overCoverage: coverageDays !== null && coverageDays > 150,
  };
}

/** track_sim.py 的到仓日起算口径：到仓日先加货，该日需求在窗口内计算一次。 */
export const calculateV9ArrivalGap = (input: ReplenishmentV9GapInput): ReplenishmentV9Gap => {
  const base = v9DateNumber(input.baseDate);
  const arrival = Math.max(base, v9DateNumber(input.arrivalDate));
  const end = v9DateNumber(input.endDate);
  if (end < arrival) {
    return { stockAtArrival: 0, otherArrivals: 0, planNeed: 0, targetNeed: input.targetDemand ? 0 : null, gap: 0 };
  }
  const arrivals = v9CompileArrivals(input.arrivals, base);
  const totalDays = Math.floor((end - base) / V9_ONE_DAY_MS) + 1;
  const arrivalIdx = Math.floor((arrival - base) / V9_ONE_DAY_MS);
  const cal = getV9CalendarWindow(base, totalDays);
  const fastPlan = (input.demand as V9FastDemand)[V9_MONTH_DEMAND];
  const fastTarget = input.targetDemand ? (input.targetDemand as V9FastDemand)[V9_MONTH_DEMAND] : undefined;

  let stockAtArrival = v9Nonnegative(input.localStock, '本地库存');
  let prevPlanMonth = '';
  let prevPlanDem = 0;
  for (let i = 0; i < arrivalIdx; i += 1) {
    const d = cal.ms[i];
    let dem: number;
    if (fastPlan) {
      const m = cal.monthKey[i];
      if (m !== prevPlanMonth) {
        prevPlanMonth = m;
        prevPlanDem = fastPlan(m);
      }
      dem = prevPlanDem;
    } else {
      dem = v9Nonnegative(input.demand(cal.dateStr[i]), '逐日需求');
    }
    stockAtArrival = Math.max(0, stockAtArrival + v9CompiledArrivalAt(arrivals, d) - dem);
  }
  stockAtArrival += v9CompiledArrivalAt(arrivals, arrival);

  let planNeed = 0;
  let targetNeed: number | null = input.targetDemand ? 0 : null;
  let otherArrivals = 0;
  let prevTargetMonth = '';
  let prevTargetDem = 0;
  for (let i = arrivalIdx; i < totalDays; i += 1) {
    const d = cal.ms[i];
    if (fastPlan) {
      const m = cal.monthKey[i];
      if (m !== prevPlanMonth) {
        prevPlanMonth = m;
        prevPlanDem = fastPlan(m);
      }
      planNeed += prevPlanDem;
    } else {
      planNeed += v9Nonnegative(input.demand(cal.dateStr[i]), '逐日需求');
    }
    if (input.targetDemand) {
      if (fastTarget) {
        const m = cal.monthKey[i];
        if (m !== prevTargetMonth) {
          prevTargetMonth = m;
          prevTargetDem = fastTarget(m);
        }
        targetNeed = (targetNeed ?? 0) + prevTargetDem;
      } else {
        targetNeed = (targetNeed ?? 0) + v9Nonnegative(input.targetDemand(cal.dateStr[i]), '逐日需求');
      }
    }
    if (i > arrivalIdx) otherArrivals += v9CompiledArrivalAt(arrivals, d);
  }
  return { stockAtArrival, otherArrivals, planNeed, targetNeed, gap: Math.max(0, planNeed - stockAtArrival - otherArrivals) };
};

/** 仅用于资料包分货对账。保留 _stock_at() 先扣到仓日需求的实际行为，不能用于正式选轨。 */
export const calculateV9PackageAllocationGap = (input: ReplenishmentV9GapInput): ReplenishmentV9Gap => {
  if (v9DateNumber(input.arrivalDate) > v9DateNumber(input.endDate)) {
    return { stockAtArrival: 0, otherArrivals: 0, planNeed: 0, targetNeed: null, gap: 0 };
  }
  const result = calculateV9ArrivalGap(input);
  result.stockAtArrival = Math.max(0, result.stockAtArrival - input.demand(input.arrivalDate));
  result.gap = Math.max(0, result.planNeed - result.stockAtArrival - result.otherArrivals);
  return result;
};

export const calculateV9TrackGap = (need: number, stockAtArrival: number, otherArrivals: number): number =>
  Math.max(0, v9Nonnegative(need, '所选需求') - v9Nonnegative(stockAtArrival, '到仓库存') - v9Nonnegative(otherArrivals, '后续供给'));

/** Python round() 的整数半偶取整，避免 JS Math.round() 在 x.5 时漂移。 */
export const roundV9Quantity = (value: number): number => {
  v9Nonnegative(value, '取整数量');
  const lower = Math.floor(value);
  const fraction = value - lower;
  return fraction === 0.5 ? lower + lower % 2 : Math.round(value);
};

const v9VectorSum = (values: ReplenishmentV9Vector) =>
  REPLENISHMENT_V9_COUNTRIES.reduce((sum, country) => sum + values[country], 0);

export const levelV9Allocation = (
  initial: ReplenishmentV9Vector,
  fullNeed: ReplenishmentV9Vector,
  remainder: number,
): ReplenishmentV9Vector => {
  const allocated = { ...initial };
  let rest = v9Nonnegative(remainder, '待分余额');
  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    v9Nonnegative(fullNeed[country], '全周期缺口');
    v9Nonnegative(initial[country], '保底已分');
    if (initial[country] > fullNeed[country]) throw new Error('v9 保底已分不得超过全周期缺口');
  }
  for (let step = 0; step < 24 && rest > 1e-9; step += 1) {
    const active = REPLENISHMENT_V9_COUNTRIES.filter((country) => fullNeed[country] - allocated[country] > 1e-9);
    if (!active.length) break;
    const total = active.reduce((sum, country) => sum + fullNeed[country] - allocated[country], 0);
    if (rest >= total) {
      for (const country of active) allocated[country] = fullNeed[country];
      break;
    }
    const coverage = (country: ReplenishmentV9CountryCode) => allocated[country] / fullNeed[country];
    const low = Math.min(...active.map(coverage));
    const same = active.filter((country) => coverage(country) <= low + 1e-9);
    const higher = active.filter((country) => coverage(country) > low + 1e-9);
    if (!higher.length) {
      for (const country of active) allocated[country] += rest * (fullNeed[country] - allocated[country]) / total;
      break;
    }
    const next = Math.min(...higher.map(coverage));
    const raise = same.reduce((sum, country) => sum + Math.max(0, next * fullNeed[country] - allocated[country]), 0);
    if (raise <= rest) {
      for (const country of same) allocated[country] = Math.max(allocated[country], next * fullNeed[country]);
      rest -= raise;
    } else {
      const denominator = same.reduce((sum, country) => sum + fullNeed[country], 0);
      for (const country of same) allocated[country] += rest * fullNeed[country] / denominator;
      break;
    }
  }
  return allocated;
};

const roundAllocatedByLargestRemainder = (
  raw: ReplenishmentV9Vector,
  fullNeed: ReplenishmentV9Vector,
  quantity: number,
  packageRawRemainder: number,
): ReplenishmentV9Vector => {
  const allocated: ReplenishmentV9Vector = { TH: 0, PH: 0, ID: 0, MY: 0 };
  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    const floored = Math.floor(raw[country] + 1e-12);
    allocated[country] = Math.min(Math.ceil(fullNeed[country]), floored);
  }
  const targetTotal = Math.max(0, quantity - packageRawRemainder);
  let remaining = roundV9Quantity(Math.max(0, targetTotal - v9VectorSum(allocated)));
  const order = [...REPLENISHMENT_V9_COUNTRIES].sort((a, b) => (raw[b] - allocated[b]) - (raw[a] - allocated[a]));
  for (const country of order) {
    if (remaining <= 0) break;
    if (allocated[country] < Math.ceil(fullNeed[country])) {
      allocated[country] += 1;
      remaining -= 1;
    }
  }
  return allocated;
};

export interface ReplenishmentV10DateBisectionCountryInput {
  active: boolean;
  baseDate: string;
  arrivalDate: string;
  fullEndDate: string;
  localStock: number;
  arrivals: readonly ReplenishmentV9Arrival[];
  demand: ReplenishmentV9Demand;
  fullGap: number;
}

export interface ReplenishmentV10DateBisectionInput {
  quantity: number;
  countries: Record<ReplenishmentV9CountryCode, ReplenishmentV10DateBisectionCountryInput>;
}

export interface ReplenishmentV10DateBisectionResult extends ReplenishmentV9WaterfallResult {
  countryEndDates: Partial<Record<ReplenishmentV9CountryCode, string | null>>;
}

interface CountryBisectionContext {
  country: ReplenishmentV9CountryCode;
  baseMs: number;
  arrivalMs: number;
  endMs: number;
  fullGap: number;
  stockAtArrival: number;
  lastPositivePreArrivalMs: number | null;
  arrivals: V9CompiledArrivals;
  demand: ReplenishmentV9Demand;
  cdfByDayOffset: Float64Array;
}

const buildCountryBisectionContext = (
  country: ReplenishmentV9CountryCode,
  state: ReplenishmentV10DateBisectionCountryInput,
): CountryBisectionContext | null => {
  if (!state.active) return null;
  const fullGap = v9Nonnegative(state.fullGap, '全周期缺口');
  if (fullGap <= 0) return null;
  const baseMs = v9DateNumber(state.baseDate);
  const arrivalMs = Math.max(baseMs, v9DateNumber(state.arrivalDate));
  const endMs = v9DateNumber(state.fullEndDate);
  if (endMs < arrivalMs) return null;

  const arrivals = v9CompileArrivals(state.arrivals, baseMs);
  const totalDays = Math.floor((endMs - baseMs) / V9_ONE_DAY_MS) + 1;
  const arrivalOffset = Math.floor((arrivalMs - baseMs) / V9_ONE_DAY_MS);
  const cal = getV9CalendarWindow(baseMs, totalDays);
  const fastDemand = (state.demand as V9FastDemand)[V9_MONTH_DEMAND];
  let stock = v9Nonnegative(state.localStock, '本地库存');
  let lastPositivePreArrivalMs: number | null = null;
  let prevMonth = '';
  let prevDem = 0;
  for (let i = 0; i < arrivalOffset; i += 1) {
    const d = cal.ms[i];
    stock += v9CompiledArrivalAt(arrivals, d);
    let dem: number;
    if (fastDemand) {
      const m = cal.monthKey[i];
      if (m !== prevMonth) {
        prevMonth = m;
        prevDem = fastDemand(m);
      }
      dem = prevDem;
    } else {
      dem = v9Nonnegative(state.demand(cal.dateStr[i]), '逐日需求');
    }
    if ((dem > 0 && stock >= dem - 1e-9) || (dem <= 0 && stock > 0)) {
      lastPositivePreArrivalMs = d;
    }
    stock = Math.max(0, stock - dem);
  }
  const stockAtArrival = stock + v9CompiledArrivalAt(arrivals, arrivalMs);

  const cdfLen = totalDays - arrivalOffset;
  const cdfByDayOffset = new Float64Array(cdfLen);
  let simStock = stockAtArrival;
  let cumShortfall = 0;
  for (let j = 0; j < cdfLen; j += 1) {
    const idx = arrivalOffset + j;
    if (j > 0) simStock += v9CompiledArrivalAt(arrivals, cal.ms[idx]);
    let dem: number;
    if (fastDemand) {
      const m = cal.monthKey[idx];
      if (m !== prevMonth) {
        prevMonth = m;
        prevDem = fastDemand(m);
      }
      dem = prevDem;
    } else {
      dem = v9Nonnegative(state.demand(cal.dateStr[idx]), '逐日需求');
    }
    const shortfall = Math.max(0, dem - simStock);
    simStock = Math.max(0, simStock - dem);
    cumShortfall = Math.min(fullGap, cumShortfall + shortfall);
    cdfByDayOffset[j] = cumShortfall;
  }
  return {
    country,
    baseMs,
    arrivalMs,
    endMs,
    fullGap,
    stockAtArrival,
    lastPositivePreArrivalMs,
    arrivals,
    demand: state.demand,
    cdfByDayOffset,
  };
};

const countryNeedAtDate = (ctx: CountryBisectionContext, dateMs: number): number => {
  if (dateMs < ctx.arrivalMs) return 0;
  if (dateMs >= ctx.endMs) return ctx.fullGap;
  const idx = Math.floor((dateMs - ctx.arrivalMs) / V9_ONE_DAY_MS);
  return idx >= 0 && idx < ctx.cdfByDayOffset.length ? ctx.cdfByDayOffset[idx] : 0;
};

const simulateCountryEndAfterAllocation = (
  ctx: CountryBisectionContext,
  allocatedQty: number,
): { coverDays: number; endDateMs: number } => {
  let stock = ctx.stockAtArrival + allocatedQty;
  let coveredMs: number | null = null;
  const dayCount = Math.floor((ctx.endMs - ctx.arrivalMs) / V9_ONE_DAY_MS) + 1;
  const cal = getV9CalendarWindow(ctx.arrivalMs, dayCount);
  const fastDemand = (ctx.demand as V9FastDemand)[V9_MONTH_DEMAND];
  let prevMonth = '';
  let prevDem = 0;
  for (let i = 0; i < dayCount; i += 1) {
    const d = cal.ms[i];
    if (i > 0) stock += v9CompiledArrivalAt(ctx.arrivals, d);
    let dem: number;
    if (fastDemand) {
      const m = cal.monthKey[i];
      if (m !== prevMonth) {
        prevMonth = m;
        prevDem = fastDemand(m);
      }
      dem = prevDem;
    } else {
      dem = v9Nonnegative(ctx.demand(cal.dateStr[i]), '逐日需求');
    }
    if (stock >= dem - 1e-9) {
      stock = Math.max(0, stock - dem);
      coveredMs = d;
    } else {
      break;
    }
  }
  if (coveredMs !== null) {
    return {
      coverDays: Math.max(0, (coveredMs - ctx.baseMs) / V9_ONE_DAY_MS),
      endDateMs: coveredMs,
    };
  }
  if (ctx.lastPositivePreArrivalMs !== null) {
    return {
      coverDays: Math.max(0, (ctx.lastPositivePreArrivalMs - ctx.baseMs) / V9_ONE_DAY_MS),
      endDateMs: ctx.lastPositivePreArrivalMs,
    };
  }
  return { coverDays: 0, endDateMs: ctx.baseMs };
};

const allocateV10ByDateBisectionWithContexts = (
  rawQuantity: number,
  contexts: Partial<Record<ReplenishmentV9CountryCode, CountryBisectionContext>>,
): ReplenishmentV10DateBisectionResult => {
  const quantity = v9Nonnegative(rawQuantity, '生产池数量');
  if (!Number.isSafeInteger(quantity)) throw new Error('v9 生产池数量必须为安全整数');
  const zero = (): ReplenishmentV9Vector => ({ TH: 0, PH: 0, ID: 0, MY: 0 });
  const fullNeed = zero();
  const activeContexts: CountryBisectionContext[] = [];
  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    const ctx = contexts[country];
    if (ctx) {
      fullNeed[country] = ctx.fullGap;
      activeContexts.push(ctx);
    }
  }
  const totalFullGap = v9VectorSum(fullNeed);

  if (totalFullGap <= 0 || activeContexts.length === 0) {
    return {
      allocated: zero(),
      unallocatedQuantity: quantity,
      packageRawRemainder: quantity,
      level: 'NO_NEED',
      leveledEndDate: null,
      countryEndDates: {},
    };
  }

  const raw = zero();
  let packageRawRemainder = 0;

  if (quantity >= totalFullGap) {
    for (const ctx of activeContexts) {
      raw[ctx.country] = ctx.fullGap;
    }
    packageRawRemainder = quantity - totalFullGap;
  } else {
    let minArrivalMs = activeContexts[0].arrivalMs;
    let maxEndMs = activeContexts[0].endMs;
    for (let i = 1; i < activeContexts.length; i += 1) {
      if (activeContexts[i].arrivalMs < minArrivalMs) minArrivalMs = activeContexts[i].arrivalMs;
      if (activeContexts[i].endMs > maxEndMs) maxEndMs = activeContexts[i].endMs;
    }
    const timelineStart = minArrivalMs - V9_ONE_DAY_MS;
    const timelineLen = Math.floor((maxEndMs - timelineStart) / V9_ONE_DAY_MS) + 1;

    let lo = 0;
    let hi = timelineLen - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const midMs = timelineStart + mid * V9_ONE_DAY_MS;
      let sumAtMid = 0;
      for (const ctx of activeContexts) {
        sumAtMid += countryNeedAtDate(ctx, midMs);
      }
      if (sumAtMid <= quantity + 1e-9) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }

    const xMs = timelineStart + lo * V9_ONE_DAY_MS;
    const nextDayMs = Math.min(maxEndMs, xMs + V9_ONE_DAY_MS);
    for (const ctx of activeContexts) {
      raw[ctx.country] = countryNeedAtDate(ctx, xMs);
    }

    let rest = Math.max(0, quantity - v9VectorSum(raw));
    for (let step = 0; step < 16 && rest > 1e-9; step += 1) {
      const unfilled = activeContexts.filter((ctx) => ctx.fullGap - raw[ctx.country] > 1e-9);
      if (unfilled.length === 0) break;
      const totalRoom = unfilled.reduce((sum, ctx) => sum + (ctx.fullGap - raw[ctx.country]), 0);
      if (rest >= totalRoom - 1e-9) {
        for (const ctx of unfilled) raw[ctx.country] = ctx.fullGap;
        rest = 0;
        break;
      }

      const weights = new Map<ReplenishmentV9CountryCode, number>();
      let weightSum = 0;
      for (const ctx of unfilled) {
        let w = 0;
        if (nextDayMs >= ctx.arrivalMs && nextDayMs <= ctx.endMs) {
          const fastDemand = (ctx.demand as V9FastDemand)[V9_MONTH_DEMAND];
          const dayDem = fastDemand
            ? fastDemand(v9MonthKeyByMs.get(nextDayMs) ?? v9DateString(nextDayMs).slice(0, 7))
            : ctx.demand(v9DateString(nextDayMs));
          w = v9Nonnegative(dayDem, '末端日需求');
        }
        weights.set(ctx.country, w);
        weightSum += w;
      }
      if (weightSum <= 1e-9) {
        weightSum = 0;
        for (const ctx of unfilled) {
          const w = ctx.fullGap - raw[ctx.country];
          weights.set(ctx.country, w);
          weightSum += w;
        }
      }
      if (weightSum <= 1e-9) break;

      let pushed = 0;
      for (const ctx of unfilled) {
        const room = ctx.fullGap - raw[ctx.country];
        const w = weights.get(ctx.country) ?? 0;
        const delta = Math.min(room, (rest * w) / weightSum);
        raw[ctx.country] += delta;
        pushed += delta;
      }
      rest -= pushed;
      if (pushed <= 1e-9) break;
    }
  }

  const allocated = roundAllocatedByLargestRemainder(raw, fullNeed, quantity, packageRawRemainder);
  const countryEndDates: Partial<Record<ReplenishmentV9CountryCode, string | null>> = {};
  let minCoverDays = Infinity;
  let minEndMs = Infinity;

  for (const ctx of activeContexts) {
    const sim = simulateCountryEndAfterAllocation(ctx, allocated[ctx.country]);
    countryEndDates[ctx.country] = v9DateString(sim.endDateMs);
    if (sim.coverDays < minCoverDays) minCoverDays = sim.coverDays;
    if (sim.endDateMs < minEndMs) minEndMs = sim.endDateMs;
  }

  let level: ReplenishmentV9WaterfallResult['level'];
  if (quantity >= totalFullGap) {
    level = 'FULL';
  } else {
    let matchedTier: number | null = null;
    for (const days of REPLENISHMENT_V9_PARAMETERS.waterfallDays) {
      if (minCoverDays >= days) {
        matchedTier = days;
        break;
      }
    }
    level = matchedTier !== null ? (String(matchedTier) as ReplenishmentV9WaterfallResult['level']) : 'BELOW_20';
  }

  return {
    allocated,
    unallocatedQuantity: quantity - v9VectorSum(allocated),
    packageRawRemainder,
    level,
    leveledEndDate: Number.isFinite(minEndMs) ? v9DateString(minEndMs) : null,
    countryEndDates,
  };
};

/**
 * V10 日期二分拉平分货（E1）：
 * 1) 池量 >= 总缺口：直接补齐全周期，余量退回共享池；
 * 2) 池量 < 总缺口：对各国 arrivalDate -> fullEndDate 逐日累计缺口 CDF（受全周期缺口封顶），
 *    二分最大齐平日期 X 使 Σneed(c, X) <= quantity，余量按未满国 nextDay(X) 日需求加权微推，
 *    再按最大余数法取整保证守恒；
 * 3) 按实际分得量模拟每国新末端日，以最小覆盖天数反推 6 档 [90, 60, 50, 40, 30, 20]（<20 标 BELOW_20）。
 */
export const allocateV10ByDateBisection = (
  input: ReplenishmentV10DateBisectionInput,
): ReplenishmentV10DateBisectionResult => {
  const contexts: Partial<Record<ReplenishmentV9CountryCode, CountryBisectionContext>> = {};
  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    const ctx = buildCountryBisectionContext(country, input.countries[country]);
    if (ctx) contexts[country] = ctx;
  }
  return allocateV10ByDateBisectionWithContexts(input.quantity, contexts);
};

export const calculateV9WaterfallAllocation = (input: ReplenishmentV9WaterfallInput): ReplenishmentV9WaterfallResult => {
  const quantity = v9Nonnegative(input.quantity, '生产池数量');
  if (!Number.isSafeInteger(quantity)) throw new Error('v9 生产池数量必须为安全整数');
  const scale60 = (days: number): ReplenishmentV9Vector => ({
    TH: (input.needs60.TH * days) / 60,
    PH: (input.needs60.PH * days) / 60,
    ID: (input.needs60.ID * days) / 60,
    MY: (input.needs60.MY * days) / 60,
  });
  const needs50 = input.needs50 ?? scale60(50);
  const needs40 = input.needs40 ?? scale60(40);
  const needs30 = input.needs30 ?? scale60(30);
  const needs20 = input.needs20 ?? scale60(20);
  for (const vector of [input.fullNeed, input.needs90, input.needs60, needs50, needs40, needs30, needs20]) {
    for (const country of REPLENISHMENT_V9_COUNTRIES) v9Nonnegative(vector[country], '瀑布缺口');
  }
  const total = v9VectorSum(input.fullNeed);
  let raw: ReplenishmentV9Vector = { TH: 0, PH: 0, ID: 0, MY: 0 };
  let packageRawRemainder = 0;
  let level: ReplenishmentV9WaterfallResult['level'] = 'NO_NEED';
  if (total <= 0) {
    return { allocated: raw, unallocatedQuantity: quantity, packageRawRemainder: quantity, level };
  }
  if (quantity >= total) {
    raw = { ...input.fullNeed };
    packageRawRemainder = quantity - total;
    level = 'FULL';
  } else {
    let found = false;
    const tiers = [
      ['90', input.needs90],
      ['60', input.needs60],
      ['50', needs50],
      ['40', needs40],
      ['30', needs30],
      ['20', needs20],
    ] as const;
    for (const [days, needs] of tiers) {
      const floor: ReplenishmentV9Vector = { TH: 0, PH: 0, ID: 0, MY: 0 };
      for (const country of REPLENISHMENT_V9_COUNTRIES) floor[country] = Math.min(input.fullNeed[country], needs[country]);
      const floorTotal = v9VectorSum(floor);
      if (floorTotal <= quantity) {
        raw = levelV9Allocation(floor, input.fullNeed, quantity - floorTotal);
        level = days;
        found = true;
        break;
      }
    }
    if (!found) {
      const baseFloor = needs20;
      const floorTotal = v9VectorSum(baseFloor);
      for (const country of REPLENISHMENT_V9_COUNTRIES) raw[country] = floorTotal > 0
        ? quantity * baseFloor[country] / floorTotal : quantity / 4;
      level = 'BELOW_20';
    }
  }
  const allocated = roundAllocatedByLargestRemainder(raw, input.fullNeed, quantity, packageRawRemainder);
  return { allocated, unallocatedQuantity: quantity - v9VectorSum(allocated), packageRawRemainder, level };
};

/**
 * V10 下单窗口日期规则（对齐原包 v9_order_plan.py）：当月两个下单日到达 25 日后滚到次月。
 * - day <= 10 -> [本月10日, 本月25日]
 * - 10 < day < 25 -> [baseDate, 本月25日]
 * - day >= 25 -> [下月10日, 下月25日]
 */
export const getV9OrderDates = (today: string): string[] => {
  const date = new Date(v9DateNumber(today));
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const fmt = (y: number, m: number, d: number) => v9DateString(Date.UTC(y, m, d));
  if (day <= 10) return [fmt(year, month, 10), fmt(year, month, 25)];
  if (day < 25) return [today, fmt(year, month, 25)];
  return [fmt(year, month + 1, 10), fmt(year, month + 1, 25)];
};

/** 按IEEE754真实值执行Python小数半偶取整，避免先乘1000造成二次舍入。 */
export const roundV9Decimal = (value: number, digits: number): number => {
  if (!Number.isFinite(value) || !Number.isInteger(digits) || digits < 0 || digits > 6) {
    throw new Error('v9 小数取整参数无效');
  }
  if (value === 0) return 0;
  ROUND_VIEW.setFloat64(0, Math.abs(value));
  const bits = ROUND_VIEW.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const mantissa = (bits & ((1n << 52n) - 1n)) | (exponent === 0 ? 0n : 1n << 52n);
  const power = (exponent === 0 ? -1022 : exponent - 1023) - 52;
  let numerator = mantissa * POW10_BIGINT[digits];
  const denominator = power < 0 ? 1n << BigInt(-power) : 1n;
  if (power >= 0) numerator <<= BigInt(power);
  let rounded = numerator / denominator;
  const twiceRemainder = (numerator % denominator) * 2n;
  if (twiceRemainder > denominator || (twiceRemainder === denominator && rounded % 2n !== 0n)) rounded += 1n;
  return Math.sign(value) * Number(rounded) / 10 ** digits;
};

/** v9_real_daily.py实际金字塔：不启用层4，不读取8月旧权重。 */
export const calculateV9RealDaily = (
  inputs: readonly ReplenishmentV9RealDailyInput[],
): ReplenishmentV9RealDailyResult[] => {
  const groups = new Map<string, ReplenishmentV9RealDailyInput[]>();
  const keys = new Set<string>();
  const groupKey = (row: ReplenishmentV9RealDailyInput) => JSON.stringify([row.country, row.styleCode, row.color]);
  for (const row of inputs) {
    const key = JSON.stringify([row.sku, row.country]);
    if (keys.has(key)) throw new Error(`v9 真实日均主键重复：${row.sku}.${row.country}`);
    keys.add(key);
    for (const value of [row.sales7d, row.sales30d, row.sales90d]) v9Nonnegative(value, '历史销量');
    if (!Number.isFinite(row.localStock)) throw new Error('v9 本地库存必须是有限数');
    if (row.curveShare !== null) v9Nonnegative(row.curveShare, '尺码比例');
    if (row.historicalTargetDaily != null) v9Nonnegative(row.historicalTargetDaily, '旧目标参考');
    v9Nonnegative(row.septemberGrowthFactor ?? 1, '9月增长因子');
    for (const value of Object.values(row.historyByMonth ?? {})) v9Nonnegative(value, '历史月销量');
    if (row.styleCode) {
      const gk = groupKey(row);
      let list = groups.get(gk);
      if (!list) {
        list = [];
        groups.set(gk, list);
      }
      list.push(row);
    }
  }
  return inputs.map((row) => {
    const d7 = row.sales7d / 7;
    const d30 = row.sales30d / 30;
    const d90 = row.sales90d / 90;
    const support = d90 > 0 ? row.localStock / d90 : 0;
    let brokenDays: number | null = null;
    const result = (dailyRate: number, judgment: ReplenishmentV9RealDailyResult['judgment'], source: ReplenishmentV9RealDailyResult['source']): ReplenishmentV9RealDailyResult => ({
      sku: row.sku, country: row.country, dailyRate: roundV9Decimal(dailyRate, 3),
      daily7d: roundV9Decimal(d7, 3), daily90d: roundV9Decimal(d90, 3), supportDays: roundV9Decimal(support, 1),
      estimatedBrokenDays: brokenDays, judgment, source,
    });
    if (d90 <= 0) return result(0, '无销量', '—');
    const broken = (row.localStock < 5 || support < 3) && (d7 < d90 * .5 || support < 3);
    if (!broken) {
      if (d7 > d90 * 2 && support > 15) return result(.7 * d30 + .3 * d7, '大促中', '大促混合(0.7/0.3)');
      if (d7 < d90 * .5 && d30 >= d90 * .8) return result(d30, '大促后回落', '回落30天');
      return result(.5 * d90 + .3 * d30 + .2 * d7, '正常', '加权日均(0.5/0.3/0.2)');
    }
    brokenDays = Math.min(30, Math.max(0, 30 * (1 - d30 / d90)));
    if (brokenDays < 7) return result(d90, '真断货(刚断)', '层0·90天');
    const peers = row.styleCode ? groups.get(groupKey(row)) ?? [] : [];
    if (row.sales30d > 0) {
      const estimate = Math.max(d90, row.sales90d / Math.max(30, 90 - brokenDays));
      const caps = peers.filter((peer) => peer.localStock > 5 && peer.sales90d > 0 && peer.localStock / (peer.sales90d / 90) >= 3)
        .map((peer) => peer.sales30d / 30);
      const cap = caps.length ? Math.max(...caps, d30) : null;
      return cap !== null && estimate > cap
        ? result(cap, '真断货(7~30天)', '层1+同色封顶')
        : result(estimate, '真断货(7~30天)', '层1·去污染重算');
    }
    if (row.curveShare !== null) {
      const healthy = peers.filter((peer) => peer.localStock > 5 && peer.sales90d / 90 > .3 && peer.sales7d / 7 >= peer.sales90d / 90 * .5);
      const denominator = healthy.reduce((sum, peer) => sum + (peer.curveShare ?? 0), 0);
      const estimate = denominator > .05 ? healthy.reduce((sum, peer) => sum + peer.sales90d / 90, 0) / denominator * row.curveShare : 0;
      if (estimate > 0) return result(estimate, '真断货(>30天)', '层2·同色他码');
    }
    for (const month of ['2026-06', '2026-05', '2026-04', '2026-03']) {
      const quantity = row.historyByMonth?.[month] ?? 0;
      if (quantity <= 30) continue;
      const days = month.endsWith('06') || month.endsWith('04') ? 30 : 31;
      let estimate = quantity / days * (row.septemberGrowthFactor ?? 1);
      if ((row.historicalTargetDaily ?? 0) > 0) {
        const share = row.curveShare ?? (peers.length ? 1 / peers.length : 1);
        estimate = Math.min(estimate, (row.historicalTargetDaily ?? 0) * share);
      }
      if (estimate > 0) return result(estimate, '真断货(>30天)', '层3·月度基准库');
      break;
    }
    return result(d90, '真断货(>30天)', '层5·低置信90天');
  });
};

export const buildV9GrowthCurve = (monthlyPercentages: Readonly<Record<string, number>>): ReplenishmentV9GrowthCurve => {
  const cumulativeByMonth: Record<string, number> = {};
  let lastFactor = 1;
  let lastMonth: string | null = null;
  for (const month of Object.keys(monthlyPercentages).sort()) {
    v9DateNumber(`${month}-01`);
    const rate = monthlyPercentages[month];
    if (!Number.isFinite(rate) || rate < -100) throw new Error('v9 C增长率不得低于-100%或为非有限数');
    lastFactor *= 1 + rate / 100;
    v9Nonnegative(lastFactor, '累计C增长因子');
    cumulativeByMonth[month] = lastFactor;
    lastMonth = month;
  }
  return { cumulativeByMonth, lastMonth, lastFactor };
};

export const getV9GrowthFactor = (curve: ReplenishmentV9GrowthCurve, date: string, tail: ReplenishmentV9GrowthTail): number => {
  v9DateNumber(date);
  return getV9GrowthFactorByMonth(curve, date.slice(0, 7), tail);
};

const getV9GrowthFactorByMonth = (
  curve: ReplenishmentV9GrowthCurve,
  month: string,
  tail: ReplenishmentV9GrowthTail,
): number => {
  const known = curve.cumulativeByMonth[month];
  if (known !== undefined) return known;
  if (tail === 'carry_last') return curve.lastFactor;
  if (tail === 'carry_next_month' && curve.lastMonth) {
    let next = v9NextMonthCurveCache.get(curve);
    if (next === undefined) {
      const last = new Date(v9DateNumber(`${curve.lastMonth}-01`));
      next = v9DateString(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 1)).slice(0, 7);
      v9NextMonthCurveCache.set(curve, next);
    }
    if (month === next) return curve.lastFactor;
  }
  return 1;
};

/** 计划轨只用真实日均×C累计因子，不用运营目标、颜色比例或8月旧权重。 */
export const createV9PlanDemand = (
  dailyRate: number, curve: ReplenishmentV9GrowthCurve, tail: ReplenishmentV9GrowthTail,
): ReplenishmentV9Demand => {
  v9Nonnegative(dailyRate, '真实日均');
  let monthCache: Record<string, number> | null = null;
  let lastMonth = '';
  let lastMonthVal = 0;
  const demandByMonth = (month: string): number => {
    if (month === lastMonth) return lastMonthVal;
    let value = monthCache?.[month];
    if (value === undefined) {
      value = v9Nonnegative(dailyRate * getV9GrowthFactorByMonth(curve, month, tail), '计划轨逐日需求');
      if (!monthCache) monthCache = Object.create(null) as Record<string, number>;
      monthCache[month] = value;
    }
    lastMonth = month;
    lastMonthVal = value;
    return value;
  };
  const demand: V9FastDemand = (date) => {
    v9DateNumber(date);
    return demandByMonth(date.slice(0, 7));
  };
  demand[V9_MONTH_DEMAND] = demandByMonth;
  return demand;
};

/** 单款国拆分：淘汰码清0，曲线按保留码归一；无匹配/停用/零权重暂停，不用日均兜底。 */
export const calculateV9TargetShares = (
  rows: readonly ReplenishmentV9TargetSkuInput[],
  colorRatios: Readonly<Record<string, number | null>>,
): ReplenishmentV9TargetShares => {
  const shares: Record<string, number | null> = {};
  const sizeSources: ReplenishmentV9TargetShares['sizeSources'] = {};
  const colors = new Map<string, ReplenishmentV9TargetSkuInput[]>();
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(shares, row.sku)) throw new Error(`v9 目标拆分SKU重复：${row.sku}`);
    v9Nonnegative(row.dailyRate, '真实日均');
    if (row.curveWeight !== null) v9Nonnegative(row.curveWeight, '曲线权重');
    shares[row.sku] = row.eligible ? null : 0;
    sizeSources[row.sku] = row.eligible ? 'missing' : 'ineligible';
    if (row.eligible) {
      let list = colors.get(row.color);
      if (!list) {
        list = [];
        colors.set(row.color, list);
      }
      list.push(row);
    }
  }
  const normalized = normalizeV9ColorRatios(Object.fromEntries([...colors.keys()].map((color) => [color, colorRatios[color] ?? null])));
  let missing = normalized.status === 'missing';
  for (const [color, members] of colors) {
    const colorShare = normalized.shares[color];
    if (colorShare === 0) {
      for (const row of members) { shares[row.sku] = 0; sizeSources[row.sku] = 'zero_color'; }
      continue;
    }
    if (colorShare === null) continue;
    if (members.some((row) => row.curveWeight === null)) { missing = true; continue; }
    const total = members.reduce((sum, row) => sum + (row.curveWeight ?? 0), 0);
    if (total <= 0) { missing = true; continue; }
    for (const row of members) {
      shares[row.sku] = colorShare * ((row.curveWeight ?? 0) / total);
      sizeSources[row.sku] = 'curve';
    }
  }
  if (missing) {
    for (const sku of Object.keys(shares)) if (shares[sku] !== 0) shares[sku] = null;
  }
  return { status: missing ? 'missing' : normalized.status, shares, sizeSources };
};

export const validateV9TargetWindowInput = (
  input: Pick<ReplenishmentV9TargetWindowInput, 'monthlyTargets' | 'skuShare' | 'eliminatedStyleStock'>,
): void => {
  v9Nonnegative(input.eliminatedStyleStock, '淘汰款色库存');
  for (const key in input.monthlyTargets) {
    if (!Object.prototype.hasOwnProperty.call(input.monthlyTargets, key)) continue;
    const value = input.monthlyTargets[key];
    if (value !== null) v9Nonnegative(value, '月目标');
  }
  if (input.skuShare === null) return;
  v9Nonnegative(input.skuShare, 'SKU拆分比例');
  if (input.skuShare > 1) throw new Error('v9 SKU拆分比例不得超过100%');
};

/** 对应_tgt_need_v9：目标不乘增长，目标轨需求不扣减同款淘汰色剩余库存。 */
export const calculateV9TargetWindow = (input: ReplenishmentV9TargetWindowInput): ReplenishmentV9TargetWindow => {
  const start = v9DateNumber(input.startDate);
  const end = v9DateNumber(input.endDate);
  const empty: ReplenishmentV9TargetWindow = { need: null, grossNeed: 0, eliminatedStockDeduction: 0, targetDays: 0, planFallbackDays: 0 };
  validateV9TargetWindowInput(input);
  if (input.skuShare === null || end < start) return empty;
  if (input.skuShare === 0) return empty;
  const dayCount = Math.floor((end - start) / V9_ONE_DAY_MS) + 1;
  const cal = getV9CalendarWindow(start, dayCount);
  const fastPlan = (input.planDemand as V9FastDemand)[V9_MONTH_DEMAND];
  const result = { ...empty };
  let prevMonth = '';
  let prevTarget = 0;
  let prevTargetDaily = 0;
  let prevPlanDem = 0;
  for (let i = 0; i < dayCount; i += 1) {
    const month = cal.monthKey[i];
    if (month !== prevMonth) {
      prevMonth = month;
      prevTarget = input.monthlyTargets[month] ?? 0;
      if (prevTarget > 0) {
        prevTargetDaily = prevTarget * input.skuShare / getUtcDaysInMonth(month);
      } else if (fastPlan) {
        prevPlanDem = fastPlan(month);
      }
    }
    if (prevTarget > 0) {
      result.grossNeed += prevTargetDaily;
      result.targetDays += 1;
    } else {
      result.grossNeed += fastPlan ? prevPlanDem : v9Nonnegative(input.planDemand(cal.dateStr[i]), '逐日需求');
      result.planFallbackDays += 1;
    }
  }
  if (result.targetDays > 0) {
    // V10 口径变更：目标轨需求不再扣减同款淘汰颜色剩余库存，防止误扣。
    result.eliminatedStockDeduction = 0;
    result.need = result.grossNeed;
  }
  return result;
};

/** 原包下单A/B滚动模拟。输入只有真实供给与预测分货；新下单只在本次模拟内生效。 */
export const createV10OrderRhythm = (input: Pick<ReplenishmentV9OrderInput,
  'baseDate' | 'country' | 'tier' | 'realDaily' | 'growthCurve' | 'monthlyTargets' |
  'skuShare' | 'override' | 'ratioReviewRequired' | 'currentStockout'
>) => {
  // 同一次同步模拟中输入固定；正常/延迟方案和各到仓窗口共享每日需求。
  // 缓存仅活到本次下单计算结束，不跨 SKU、国家或计算批次复用。
  const planDemand = createV9PlanDemand(input.realDaily, input.growthCurve, 'carry_last');
  const planByDate = new Map<string, number>();
  const plan: ReplenishmentV9Demand = (date) => {
    const cached = planByDate.get(date);
    if (cached !== undefined) return cached;
    const value = planDemand(date);
    planByDate.set(date, value);
    return value;
  };
  const blendEnd = addV9Days(input.baseDate, 159);
  const target = calculateV9TargetWindow({ ...input, startDate: input.baseDate, endDate: blendEnd,
    planDemand: plan, eliminatedStyleStock: 0 });
  const planNeed = simulateV9Inventory({ baseDate: input.baseDate, endDate: blendEnd,
    localStock: 0, arrivals: [], demand: plan }).theoreticalNeed;
  const choice = chooseV9DemandTrack({
    ...input,
    planNeed,
    targetNeed: target.need,
    currentStockout: input.currentStockout,
  });
  const { demand } = createV10RhythmDemand({
    monthlyTargets: input.monthlyTargets,
    skuShare: input.skuShare,
    planDemand: plan,
    choice,
    startDate: input.baseDate,
    endDate: blendEnd,
  });
  return { choice, demand, plan };
};

/** 同一 SKU×国家以基准日出货的到仓窗口选轨；后续分货和下单按同一逐日需求累计各自窗口。 */
export const createV10ReplenishmentRhythm = (
  baseDate: string,
  country: ReplenishmentV9CountryCode,
  state: Pick<ReplenishmentV9OrderInput,
    'tier' | 'realDaily' | 'growthCurve' | 'growthTail' | 'monthlyTargets' | 'skuShare' |
    'eliminatedStyleStock' | 'override' | 'ratioReviewRequired' | 'currentStockout' | 'eliminated' |
    'allocationDisabled' | 'holdReason'>,
): ReplenishmentV10Rhythm => {
  const plan = createV9PlanDemand(state.realDaily, state.growthCurve, state.growthTail);
  if (state.eliminated || state.holdReason || state.ratioReviewRequired || state.allocationDisabled
    || state.skuShare === null || state.skuShare === 0 || !['T0', 'T1', 'T2'].includes(state.tier) || state.realDaily <= 0) {
    const choice: ReplenishmentV9TrackChoice = { need: 0, track: 'REVIEW_REQUIRED', relativeDifference: null };
    return { plan, demand: plan, choice, rate: 1, daily: state.eliminated ? 0 : roundV9Decimal(state.realDaily, 3) };
  }
  const startDate = addV9Days(baseDate, REPLENISHMENT_V9_PARAMETERS.logisticsDays[country]);
  const endDate = addV9Days(baseDate, calculateV9CycleDays(country, state.tier));
  const planNeed = calculateV9ArrivalGap({
    baseDate: startDate, arrivalDate: startDate, endDate, localStock: 0, arrivals: [], demand: plan,
  }).planNeed;
  const target = calculateV9TargetWindow({ ...state, country, startDate, endDate, planDemand: plan });
  const choice = chooseV9DemandTrack({ ...state, country, planNeed, targetNeed: target.need });
  // 缩放逐日曲线后，各供给窗口直接累计需求。
  const { demand, rate } = createV10RhythmDemand({
    monthlyTargets: state.monthlyTargets, skuShare: state.skuShare, planDemand: plan, choice, startDate, endDate,
  });
  const daily = demand === plan || planNeed === 0 ? state.realDaily : state.realDaily * choice.need / planNeed;
  return { plan, demand, choice, rate, daily: roundV9Decimal(daily, 3) };
};

export const calculateV9OrderPlan = (input: ReplenishmentV9OrderInput): ReplenishmentV9OrderResult => {
  const base = v9DateNumber(input.baseDate);
  const dates = [...input.orderDates];
  if (dates.some((date, index) => v9DateNumber(date) < base || (index > 0 && date <= dates[index - 1]))) {
    throw new Error('v9 下单日期必须从业务基准日起严格递增');
  }
  const paused = input.eliminated || input.holdReason || input.ratioReviewRequired
    || input.allocationDisabled || input.skuShare === null || input.skuShare === 0
    || !['T0', 'T1', 'T2'].includes(input.tier) || input.realDaily <= 0;
  const empty: ReplenishmentV9OrderResult = {
    track: paused ? 'REVIEW_REQUIRED' : 'PLAN', priority: paused ? '暂停' : '常规', delayLostSales: 0, orders: [],
  };
  if (paused || !dates.length) return empty;
  const { choice, demand: rhythmDemand, plan } = input.replenishmentRhythm ?? createV10OrderRhythm(input);
  const demandByDate = new Map<string, number>();
  const demand: ReplenishmentV9Demand = (date) => {
    const cached = demandByDate.get(date);
    if (cached !== undefined) return cached;
    const value = rhythmDemand(date);
    demandByDate.set(date, value);
    return value;
  };
  const arrivals = [...input.transitArrivals, ...input.productionArrivals];
  const originalArrivals = v9ArrivalMap(arrivals);
  const cycle = calculateV9CycleDays(input.country, input.tier);
  const lead = REPLENISHMENT_V9_PARAMETERS.productionDays + REPLENISHMENT_V9_PARAMETERS.logisticsDays[input.country];
  const simulationEnd = Math.max(v9DateNumber('2027-03-15'), v9DateNumber(addV9Days(dates[dates.length - 1], 145)));
  if ((simulationEnd - base) / V9_ONE_DAY_MS > 400) throw new Error('v9 下单模拟超过400天');
  const simulate = (orderDates: readonly string[]) => {
    const eventMap = new Map(originalArrivals);
    const orders: ReplenishmentV9OrderResult['orders'] = [];
    let stock = v9Nonnegative(input.localStock, '本地库存');
    let lostSales = 0;
    for (let day = base; day <= simulationEnd; day += V9_ONE_DAY_MS) {
      const date = v9DateString(day);
      stock += eventMap.get(day) ?? 0;
      const need = v9DemandAt(demand, day);
      lostSales += Math.max(0, need - stock);
      stock = Math.max(0, stock - need);
      if (!orderDates.includes(date)) continue;
      const arrivalDate = addV9Days(date, lead);
      const windowEndDate = addV9Days(date, cycle);
      const future = [...eventMap].filter(([eventDate]) => eventDate > day)
        .map(([eventDate, quantity]) => ({ date: v9DateString(eventDate), quantity }));
      // 对齐原包 v9_order_plan.py 12/01 定稿修复（dd > A）：
      // stock 已扣下单日需求，推演至到仓日 A 当天日末得 stA（A 当天断货缺口视作死区不补），
      // 缺口需求 demAH 与后续在途 arrAH 均从到仓日次日（A+1）起算至全周期终点。
      const gap = calculateV9ArrivalGap({
        baseDate: addV9Days(date, 1),
        endDate: windowEndDate,
        localStock: stock,
        arrivals: future,
        arrivalDate: addV9Days(arrivalDate, 1),
        demand,
      });
      // V10 口径变更：需求不再扣减同款淘汰颜色剩余库存。
      const quantity = roundV9Quantity(Math.max(0, gap.gap));
      if (quantity > 0) {
        orders.push({ orderDate: date, arrivalDate, windowEndDate, quantity, poolDeduction: 0 });
        const arrivalNumber = v9DateNumber(arrivalDate);
        eventMap.set(arrivalNumber, (eventMap.get(arrivalNumber) ?? 0) + quantity);
      }
    }
    return { lostSales, orders };
  };
  const noSplit = input.noSplit ?? true;
  const normal = simulate(dates);
  const delayed = normal.orders.some((order) => order.orderDate === dates[0]) ? simulate(dates.slice(1)) : normal;
  const delayLostSales = Math.floor(Math.max(0, delayed.lostSales - normal.lostSales));
  const result: ReplenishmentV9OrderResult = {
    track: choice.track,
    priority: delayLostSales > 0 ? 'P0必下' : '常规',
    delayLostSales,
    orders: noSplit ? normal.orders : (delayLostSales > 0 ? normal.orders : delayed.orders),
  };
  if (choice.targetTooLow) result.targetTooLow = true;
  return result;
};

/** 原包共享余池依首轮建议量降序、各国最早轮次抵扣；不修改输入。 */
export const deductV9SharedOrderPool = (
  plans: Readonly<Record<ReplenishmentV9CountryCode, ReplenishmentV9OrderResult>>, pool: number, firstOrderDate?: string,
): { plans: Record<ReplenishmentV9CountryCode, ReplenishmentV9OrderResult>; remainder: number } => {
  let remainder = Math.floor(v9Nonnegative(pool, '共享余池'));
  const result = Object.fromEntries(REPLENISHMENT_V9_COUNTRIES.map((country) =>
    [country, { ...plans[country], orders: plans[country].orders.map((order) => ({ ...order })) }])) as Record<ReplenishmentV9CountryCode, ReplenishmentV9OrderResult>;
  const sorted = [...REPLENISHMENT_V9_COUNTRIES].sort((a, b) =>
    (result[b].orders.find((order) => order.orderDate === firstOrderDate)?.quantity ?? 0)
    - (result[a].orders.find((order) => order.orderDate === firstOrderDate)?.quantity ?? 0));
  for (const country of sorted) {
    if (result[country].priority === '暂停') continue;
    for (const order of result[country].orders) {
      const deduction = Math.min(remainder, order.quantity);
      order.poolDeduction = deduction; order.quantity -= deduction; remainder -= deduction;
    }
  }
  return { plans: result, remainder };
};

/** 表5A净池按表5B有效需求交期权重拆分；零权重均分，取整余量归最早批次。 */
export const scheduleV9ProductionPool = (quantity: number,
  details: readonly { id: string; shipmentDate: string; weight: number }[],
): ReplenishmentV9ProductionBatch[] => {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('v9 净生产池必须为安全非负整数');
  const sorted = [...details].sort((a, b) => a.shipmentDate.localeCompare(b.shipmentDate));
  for (const batch of sorted) { v9DateNumber(batch.shipmentDate); v9Nonnegative(batch.weight, '交期权重'); }
  if (!sorted.length) return [];
  const totalWeight = sorted.reduce((sum, batch) => sum + batch.weight, 0);
  const batches = sorted.map((batch) => ({ id: batch.id, shipmentDate: batch.shipmentDate,
    quantity: Math.floor(quantity * (totalWeight > 0 ? batch.weight / totalWeight : 1 / sorted.length)) }));
  batches[0].quantity += quantity - batches.reduce((sum, batch) => sum + batch.quantity, 0);
  return batches;
};

/** 中途缺货但还有后续到仓时继续推演，与原包_cover_days同源。 */
export const calculateV9Coverage = (input: ReplenishmentV9CoverageInput): ReplenishmentV9Coverage => {
  const base = v9DateNumber(input.baseDate);
  const cap = input.capDays ?? 400;
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > 4000) throw new Error('v9 覆盖上限须为1至4000天整数');
  const arrivals = v9CompileArrivals(input.arrivals, base);
  const lastArrival = arrivals.lastMs;
  let stock = v9Nonnegative(input.localStock, '本地库存');
  let last = -1;
  const fastDemand = (input.demand as V9FastDemand)[V9_MONTH_DEMAND];
  if (cap <= 512) {
    const cal = getV9CalendarWindow(base, cap);
    let prevMonth = '';
    let prevDem = 0;
    for (let day = 0; day < cap; day += 1) {
      const date = cal.ms[day];
      stock += v9CompiledArrivalAt(arrivals, date);
      let demand: number;
      if (fastDemand) {
        const m = cal.monthKey[day];
        if (m !== prevMonth) {
          prevMonth = m;
          prevDem = fastDemand(m);
        }
        demand = prevDem;
      } else {
        demand = v9Nonnegative(input.demand(cal.dateStr[day]), '逐日需求');
      }
      if (stock > 0) {
        stock = Math.max(0, stock - demand);
        last = day;
      }
      if (stock <= 0 && lastArrival <= date) return { days: Math.max(0, last + 1), capped: false };
    }
  } else {
    let prevMonth = '';
    let prevDem = 0;
    for (let day = 0; day < cap; day += 1) {
      const date = base + day * V9_ONE_DAY_MS;
      stock += v9CompiledArrivalAt(arrivals, date);
      let demand: number;
      if (fastDemand) {
        const m = v9MonthKeyByMs.get(date) ?? v9DateString(date).slice(0, 7);
        if (m !== prevMonth) {
          prevMonth = m;
          prevDem = fastDemand(m);
        }
        demand = prevDem;
      } else {
        demand = v9DemandAt(input.demand, date);
      }
      if (stock > 0) {
        stock = Math.max(0, stock - demand);
        last = day;
      }
      if (stock <= 0 && lastArrival <= date) return { days: Math.max(0, last + 1), capped: false };
    }
  }
  return { days: Math.max(0, last + 1), capped: true };
};

export const buildV9StockoutSegments = (
  days: readonly ReplenishmentV9Simulation['days'][number][],
): ReplenishmentV9StockoutSegment[] => {
  const segments: ReplenishmentV9StockoutSegment[] = [];
  let current: ReplenishmentV9StockoutSegment | null = null;
  for (const day of days) {
    if (current && day.arrivalQuantity > 0) {
      current.resumedDate = day.date;
      segments.push(current);
      current = null;
    }
    if (day.lostSales > 0) {
      current ??= { startDate: day.date, resumedDate: null, days: 0, lostSales: 0 };
      current.days += 1;
      current.lostSales += day.lostSales;
    }
  }
  if (current) segments.push(current);
  return segments;
};

export const evaluateV9InventoryRiskWithSimulation = (
  input: ReplenishmentV9RiskInput,
): { risk: ReplenishmentV9Risk; simulation: ReplenishmentV9Simulation | null } => {
  const base = v9DateNumber(input.baseDate);
  if (v9DateNumber(input.endDate) < base) throw new Error('v9 风险终点不得早于基准日');
  v9Nonnegative(input.realDaily, '真实日均');
  v9Nonnegative(input.localStock, '本地库存');
  v9ValidateArrivals(input.transitArrivals);
  v9ValidateArrivals(input.productionArrivals);
  const cycleDays = calculateV9CycleDays(input.country, input.tier);
  if (input.capDays !== undefined && input.capDays < cycleDays) throw new Error('v9 风险覆盖上限不得小于全周期');
  const safetyDays = cycleDays - REPLENISHMENT_V9_PARAMETERS.productionDays
    - REPLENISHMENT_V9_PARAMETERS.logisticsDays[input.country] - REPLENISHMENT_V9_PARAMETERS.bufferDays;
  const result: ReplenishmentV9Risk = {
    status: input.eliminated ? 'ELIMINATED' : input.realDaily <= 0 ? 'NO_SALES'
      : input.holdReason ? 'HOLD' : input.ratioReviewRequired ? 'REVIEW_REQUIRED'
        : ['T0', 'T1', 'T2'].includes(input.tier) ? 'READY' : 'UNCLASSIFIED',
    cycleDays, safetyDays,
    shippingLineDays: cycleDays - REPLENISHMENT_V9_PARAMETERS.productionDays,
    urgentLineDays: REPLENISHMENT_V9_PARAMETERS.bufferDays + safetyDays,
    shippingCoverageDays: null, fullCoverageDays: null,
    shippingCoverageCapped: false, fullCoverageCapped: false,
    firstStockoutDate: null, farStockoutDate: null, stockoutDays: 0, lostSales: 0,
    warnings: [], stockoutSegments: [],
  };
  if (input.eliminated || input.realDaily <= 0) return { risk: result, simulation: null };
  // 待复核只暂停自动分配，仍显示真实库存风险，不能把缺比例显示为库存充足。
  const arrivals = input.productionArrivals.length === 0
    ? input.transitArrivals
    : [...input.transitArrivals, ...input.productionArrivals];
  const common = { baseDate: input.baseDate, localStock: input.localStock, demand: input.demand, capDays: input.capDays };
  const shipping = calculateV9Coverage({ ...common, arrivals: input.transitArrivals });
  const full = input.productionArrivals.length === 0
    ? shipping
    : calculateV9Coverage({ ...common, arrivals });
  result.shippingCoverageDays = shipping.days;
  result.fullCoverageDays = full.days;
  result.shippingCoverageCapped = shipping.capped;
  result.fullCoverageCapped = full.capped;
  const simulation = simulateV9Inventory({ ...common, endDate: input.endDate, arrivals });
  result.stockoutSegments = buildV9StockoutSegments(simulation.days);
  result.firstStockoutDate = result.stockoutSegments[0]?.startDate ?? null;
  let stockoutDays = 0;
  for (const day of simulation.days) {
    if (day.lostSales > 0) stockoutDays += 1;
  }
  result.stockoutDays = stockoutDays;
  result.lostSales = simulation.lostSales;
  // 原包特殊情况保留消耗、覆盖和缺货证据，但不生成动作或判断类预警。
  if (input.holdReason) return { risk: result, simulation };
  // 原包仅对明确T0/T1/T2出决策预警；无定位仍保留可核查的轨迹证据。
  if (!['T0', 'T1', 'T2'].includes(input.tier)) return { risk: result, simulation };
  if (shipping.days < result.urgentLineDays) result.warnings.push('紧急发货');
  else if (shipping.days < result.shippingLineDays) result.warnings.push('发货预警');
  if (full.days < result.shippingLineDays) result.warnings.push('紧急补货');
  else if (full.days < cycleDays) result.warnings.push('补货预警');
  if (result.firstStockoutDate) {
    if (v9DateNumber(result.firstStockoutDate) - base <= 30 * V9_ONE_DAY_MS) result.warnings.push('SKU断货');
    else result.farStockoutDate = result.firstStockoutDate;
  }
  return { risk: result, simulation };
};

export const evaluateV9InventoryRisk = (input: ReplenishmentV9RiskInput): ReplenishmentV9Risk =>
  evaluateV9InventoryRiskWithSimulation(input).risk;

/** 按实际出货日合并批次，既有分货进入下一批的逐日推演，余额留在SKU共享池。 */
export const calculateV9RollingAllocation = (input: ReplenishmentV9RollingInput): ReplenishmentV9RollingResult => {
  const base = v9DateNumber(input.baseDate);
  const zero = (): ReplenishmentV9Vector => ({ TH: 0, PH: 0, ID: 0, MY: 0 });
  const result: ReplenishmentV9RollingResult = {
    batches: [], arrivals: { TH: [], PH: [], ID: [], MY: [] }, allocated: zero(), totalQuantity: 0, unallocatedQuantity: 0,
  };
  let orderedBatches: Array<[number, { quantity: number; ids: string[] }]>;
  if (input.batches.length === 0) {
    orderedBatches = [];
  } else if (input.batches.length === 1) {
    const batch = input.batches[0];
    const id = batch.id.trim();
    if (!id) throw new Error('v9 生产批次标识为空或重复');
    v9Nonnegative(batch.quantity, '生产批次数量');
    if (!Number.isSafeInteger(batch.quantity)) throw new Error('v9 生产批次数量必须为安全整数');
    const shipment = Math.max(base, v9DateNumber(batch.shipmentDate));
    result.totalQuantity = batch.quantity;
    orderedBatches = [[shipment, { quantity: batch.quantity, ids: [id] }]];
  } else {
    const batches = new Map<number, { quantity: number; ids: string[] }>();
    const ids = new Set<string>();
    for (const batch of input.batches) {
      const id = batch.id.trim();
      if (!id || ids.has(id)) throw new Error('v9 生产批次标识为空或重复');
      ids.add(id);
      v9Nonnegative(batch.quantity, '生产批次数量');
      if (!Number.isSafeInteger(batch.quantity)) throw new Error('v9 生产批次数量必须为安全整数');
      const shipment = Math.max(base, v9DateNumber(batch.shipmentDate));
      const group = batches.get(shipment) ?? { quantity: 0, ids: [] };
      group.quantity += batch.quantity;
      group.ids.push(id);
      batches.set(shipment, group);
      result.totalQuantity += batch.quantity;
      if (!Number.isSafeInteger(result.totalQuantity)) throw new Error('v9 生产池总量超过安全整数');
    }
    orderedBatches = [...batches].sort(([a], [b]) => a - b);
  }
  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    const state = input.countries[country];
    if (!state) throw new Error(`v9 缺少${country}分货输入`);
    v9Nonnegative(state.realDaily, '真实日均');
    v9Nonnegative(state.localStock, '本地库存');
    v9ValidateArrivals(state.transitArrivals);
  }
  for (const [shipment, group] of orderedBatches) {
    if (group.quantity === 0) continue;
    const detail: ReplenishmentV9AllocatedBatch = {
      shipmentDate: v9DateString(shipment), sourceBatchIds: group.ids.length > 1 ? group.ids.sort() : group.ids,
      quantityAdded: group.quantity, availableQuantity: group.quantity + result.unallocatedQuantity,
      fullNeed: zero(), needs90: zero(), needs60: zero(),
      needs50: zero(), needs40: zero(), needs30: zero(), needs20: zero(),
      tracks: { TH: 'PLAN', PH: 'PLAN', ID: 'PLAN', MY: 'PLAN' },
      arrivalDates: { TH: '', PH: '', ID: '', MY: '' },
      allocated: zero(), unallocatedQuantity: 0, level: 'NO_NEED',
      leveledEndDate: null,
    };
    const bisectionContexts: Partial<Record<ReplenishmentV9CountryCode, CountryBisectionContext>> = {};
    for (let cIdx = 0; cIdx < REPLENISHMENT_V9_COUNTRIES.length; cIdx += 1) {
      const country = REPLENISHMENT_V9_COUNTRIES[cIdx];
      const state = input.countries[country];
      const cycleDays = calculateV9CycleDays(country, state.tier);
      const arrival = v9DateString(shipment + REPLENISHMENT_V9_PARAMETERS.logisticsDays[country] * V9_ONE_DAY_MS);
      const fullEndDate = v9DateString(base + cycleDays * V9_ONE_DAY_MS);
      detail.arrivalDates[country] = arrival;
      const sharedRhythm = state.replenishmentRhythm;
      detail.tracks[country] = sharedRhythm?.choice.track ?? (state.ratioReviewRequired ? 'REVIEW_REQUIRED' : 'PLAN');
      if (sharedRhythm?.choice.track === 'REVIEW_REQUIRED') continue;
      if (state.eliminated || state.holdReason || state.ratioReviewRequired || state.allocationDisabled || state.realDaily <= 0) continue;
      if (arrival > fullEndDate) continue;

      const arrivals = result.arrivals[country].length === 0
        ? state.transitArrivals
        : [...state.transitArrivals, ...result.arrivals[country]];
      const compiledArrivals = v9CompileArrivals(arrivals, base);

      let planGap: ReplenishmentV9Gap | undefined;
      let targetNeed: number | null = null;
      if (!sharedRhythm && !state.targetWindow && state.monthlyTargets && state.skuShare !== undefined) {
        validateV9TargetWindowInput({
          monthlyTargets: state.monthlyTargets,
          skuShare: state.skuShare,
          eliminatedStyleStock: state.eliminatedStyleStock ?? 0,
        });
        const arrivalMs = v9DateNumber(arrival);
        const endMs = v9DateNumber(fullEndDate);
        if (endMs < arrivalMs) {
          planGap = { stockAtArrival: 0, otherArrivals: 0, planNeed: 0, targetNeed: null, gap: 0 };
        } else {
          const totalDays = Math.floor((endMs - base) / V9_ONE_DAY_MS) + 1;
          const arrivalIdx = Math.floor((arrivalMs - base) / V9_ONE_DAY_MS);
          const cal = getV9CalendarWindow(base, totalDays);
          const fastPlan = (state.planDemand as V9FastDemand)[V9_MONTH_DEMAND];
          let stockAtArrival = v9Nonnegative(state.localStock, '本地库存');
          let prevMonth = '';
          let prevPlanDem = 0;
          for (let i = 0; i < arrivalIdx; i += 1) {
            let dem: number;
            if (fastPlan) {
              const m = cal.monthKey[i];
              if (m !== prevMonth) { prevMonth = m; prevPlanDem = fastPlan(m); }
              dem = prevPlanDem;
            } else {
              dem = v9Nonnegative(state.planDemand(cal.dateStr[i]), '逐日需求');
            }
            stockAtArrival = Math.max(0, stockAtArrival + v9CompiledArrivalAt(compiledArrivals, cal.ms[i]) - dem);
          }
          stockAtArrival += v9CompiledArrivalAt(compiledArrivals, arrivalMs);

          const hasShare = state.skuShare !== null && state.skuShare !== 0;
          if (hasShare) {
            v9Nonnegative(state.skuShare as number, 'SKU拆分比例');
          }
          let planNeed = 0;
          let otherArrivals = 0;
          let grossTargetNeed = 0;
          let targetDays = 0;
          let prevTarget = 0;
          let prevTargetDaily = 0;
          prevMonth = '';
          for (let i = arrivalIdx; i < totalDays; i += 1) {
            const m = cal.monthKey[i];
            if (m !== prevMonth) {
              prevMonth = m;
              if (fastPlan) prevPlanDem = fastPlan(m);
              if (hasShare) {
                prevTarget = state.monthlyTargets[m] ?? 0;
                if (prevTarget > 0) prevTargetDaily = prevTarget * (state.skuShare as number) / getUtcDaysInMonth(m);
              }
            }
            const pDem = fastPlan ? prevPlanDem : v9Nonnegative(state.planDemand(cal.dateStr[i]), '逐日需求');
            planNeed += pDem;
            if (hasShare) {
              if (prevTarget > 0) {
                grossTargetNeed += prevTargetDaily;
                targetDays += 1;
              } else {
                grossTargetNeed += pDem;
              }
            }
            if (i > arrivalIdx) otherArrivals += v9CompiledArrivalAt(compiledArrivals, cal.ms[i]);
          }
          if (targetDays > 0) targetNeed = grossTargetNeed;
          planGap = { stockAtArrival, otherArrivals, planNeed, targetNeed: null, gap: Math.max(0, planNeed - stockAtArrival - otherArrivals) };
        }
      } else {
        planGap = sharedRhythm ? undefined : calculateV9ArrivalGap({
          baseDate: input.baseDate,
          endDate: fullEndDate,
          arrivalDate: arrival,
          localStock: state.localStock,
          arrivals,
          demand: state.planDemand,
        });
        targetNeed = sharedRhythm ? null : state.targetWindow
          ? state.targetWindow(arrival, fullEndDate)
          : state.monthlyTargets && state.skuShare !== undefined
            ? calculateV9TargetWindow({
                country,
                startDate: arrival,
                endDate: fullEndDate,
                monthlyTargets: state.monthlyTargets,
                skuShare: state.skuShare,
                planDemand: state.planDemand,
                eliminatedStyleStock: state.eliminatedStyleStock ?? 0,
              }).need
            : null;
      }
      const choice = sharedRhythm?.choice ?? chooseV9DemandTrack({
        country,
        tier: state.tier,
        planNeed: planGap?.planNeed ?? 0,
        targetNeed,
        override: state.override,
        ratioReviewRequired: state.ratioReviewRequired,
        currentStockout: state.currentStockout,
      });
      detail.tracks[country] = choice.track;
      if (choice.targetTooLow) {
        detail.targetTooLowByCountry ??= {};
        detail.targetTooLowByCountry[country] = true;
      }

      let rhythmDemand: ReplenishmentV9Demand;
      if (sharedRhythm) {
        rhythmDemand = sharedRhythm.demand;
      } else if (state.monthlyTargets && state.skuShare !== undefined) {
        rhythmDemand = createV10RhythmDemand({
          monthlyTargets: state.monthlyTargets,
          skuShare: state.skuShare,
          planDemand: state.planDemand,
          choice,
          startDate: arrival,
          endDate: fullEndDate,
        }).demand;
      } else if (choice.track === 'PLAN' || choice.track === 'REVIEW_REQUIRED') {
        rhythmDemand = state.planDemand;
      } else {
        const arrivalMs = v9DateNumber(arrival);
        const endMs = v9DateNumber(fullEndDate);
        const daysCount = Math.max(1, Math.round((endMs - arrivalMs) / V9_ONE_DAY_MS) + 1);
        const uniformDailyTarget = targetNeed !== null ? targetNeed / daysCount : 0;
        let sumRaw = 0;
        const fastPlan = (state.planDemand as V9FastDemand)[V9_MONTH_DEMAND];
        if (fastPlan) {
          const cal = getV9CalendarWindow(arrivalMs, daysCount);
          let prevM = '';
          let prevP = 0;
          for (let i = 0; i < daysCount; i += 1) {
            const m = cal.monthKey[i];
            if (m !== prevM) {
              prevM = m;
              prevP = fastPlan(m);
            }
            sumRaw += choice.track === 'AVG' ? (prevP + uniformDailyTarget) / 2 : uniformDailyTarget;
          }
          const rate = sumRaw > 1e-9 ? choice.need / sumRaw : 1;
          const fn: V9FastDemand = (date: string) => {
            const raw = choice.track === 'AVG' ? (state.planDemand(date) + uniformDailyTarget) / 2 : uniformDailyTarget;
            return raw * rate;
          };
          fn[V9_MONTH_DEMAND] = (month: string) => {
            const raw = choice.track === 'AVG' ? (fastPlan(month) + uniformDailyTarget) / 2 : uniformDailyTarget;
            return raw * rate;
          };
          rhythmDemand = fn;
        } else {
          for (let d = arrivalMs; d <= endMs; d += V9_ONE_DAY_MS) {
            const p = v9DemandAt(state.planDemand, d);
            sumRaw += choice.track === 'AVG' ? (p + uniformDailyTarget) / 2 : uniformDailyTarget;
          }
          const rate = sumRaw > 1e-9 ? choice.need / sumRaw : 1;
          rhythmDemand = (date: string) => {
            const raw = choice.track === 'AVG' ? (state.planDemand(date) + uniformDailyTarget) / 2 : uniformDailyTarget;
            return raw * rate;
          };
        }
      }

      const arrivalMs = Math.max(base, v9DateNumber(arrival));
      const fullEndMs = v9DateNumber(fullEndDate);
      let fullGap = 0;
      let ctx: CountryBisectionContext | null = null;
      if (fullEndMs >= arrivalMs) {
        const totalDays = Math.floor((fullEndMs - base) / V9_ONE_DAY_MS) + 1;
        const arrivalOffset = Math.floor((arrivalMs - base) / V9_ONE_DAY_MS);
        const cal = getV9CalendarWindow(base, totalDays);
        const fastRhythm = (rhythmDemand as V9FastDemand)[V9_MONTH_DEMAND];
        let stock = v9Nonnegative(state.localStock, '本地库存');
        let lastPositivePreArrivalMs: number | null = null;
        let prevM = '';
        let prevD = 0;
        for (let i = 0; i < arrivalOffset; i += 1) {
          const d = cal.ms[i];
          stock += v9CompiledArrivalAt(compiledArrivals, d);
          let dem: number;
          if (fastRhythm) {
            const m = cal.monthKey[i];
            if (m !== prevM) { prevM = m; prevD = fastRhythm(m); }
            dem = prevD;
          } else {
            dem = v9Nonnegative(rhythmDemand(cal.dateStr[i]), '逐日需求');
          }
          if ((dem > 0 && stock >= dem - 1e-9) || (dem <= 0 && stock > 0)) {
            lastPositivePreArrivalMs = d;
          }
          stock = Math.max(0, stock - dem);
        }
        const stockAtArrival = stock + v9CompiledArrivalAt(compiledArrivals, arrivalMs);
        const otherArrivals = v9SumOtherArrivals(compiledArrivals, arrivalMs, fullEndMs);

        if (sharedRhythm) {
          // sharedRhythm 时全周期需求须与 calculateV9ArrivalGap 一致地逐日累计。
          let rhythmWindowNeed = 0;
          for (let i = arrivalOffset; i < totalDays; i += 1) {
            let dem: number;
            if (fastRhythm) {
              const m = cal.monthKey[i];
              if (m !== prevM) { prevM = m; prevD = fastRhythm(m); }
              dem = prevD;
            } else {
              dem = v9Nonnegative(rhythmDemand(cal.dateStr[i]), '逐日需求');
            }
            rhythmWindowNeed += dem;
          }
          fullGap = Math.max(0, rhythmWindowNeed - stockAtArrival - otherArrivals);
        } else {
          fullGap = calculateV9TrackGap(choice.need, stockAtArrival, otherArrivals);
        }

        if (fullGap > 0) {
          const cdfLen = totalDays - arrivalOffset;
          const cdfByDayOffset = cdfLen <= 512
            ? BISECTION_CDF_SCRATCH[cIdx].subarray(0, cdfLen)
            : new Float64Array(cdfLen);
          let simStock = stockAtArrival;
          let cumShortfall = 0;
          for (let j = 0; j < cdfLen; j += 1) {
            const idx = arrivalOffset + j;
            if (j > 0) simStock += v9CompiledArrivalAt(compiledArrivals, cal.ms[idx]);
            let dem: number;
            if (fastRhythm) {
              const m = cal.monthKey[idx];
              if (m !== prevM) { prevM = m; prevD = fastRhythm(m); }
              dem = prevD;
            } else {
              dem = v9Nonnegative(rhythmDemand(cal.dateStr[idx]), '逐日需求');
            }
            const shortfall = Math.max(0, dem - simStock);
            simStock = Math.max(0, simStock - dem);
            cumShortfall = Math.min(fullGap, cumShortfall + shortfall);
            cdfByDayOffset[j] = cumShortfall;
          }
          ctx = {
            country,
            baseMs: base,
            arrivalMs,
            endMs: fullEndMs,
            fullGap,
            stockAtArrival,
            lastPositivePreArrivalMs,
            arrivals: compiledArrivals,
            demand: rhythmDemand,
            cdfByDayOffset,
          };
        }
      }
      detail.fullNeed[country] = fullGap;
      if (ctx) {
        bisectionContexts[country] = ctx;
        for (const [vector, days] of [
          [detail.needs90, Math.min(90, cycleDays)],
          [detail.needs60, Math.min(60, cycleDays)],
          [detail.needs50!, Math.min(50, cycleDays)],
          [detail.needs40!, Math.min(40, cycleDays)],
          [detail.needs30!, Math.min(30, cycleDays)],
          [detail.needs20!, Math.min(20, cycleDays)],
        ] as const) {
          vector[country] = countryNeedAtDate(ctx, base + days * V9_ONE_DAY_MS);
        }
      }
    }
    const allocation = allocateV10ByDateBisectionWithContexts(detail.availableQuantity, bisectionContexts);
    detail.allocated = allocation.allocated;
    detail.unallocatedQuantity = allocation.unallocatedQuantity;
    detail.level = allocation.level;
    detail.leveledEndDate = allocation.leveledEndDate ?? null;
    result.unallocatedQuantity = allocation.unallocatedQuantity;
    for (const country of REPLENISHMENT_V9_COUNTRIES) {
      const quantity = allocation.allocated[country];
      result.allocated[country] += quantity;
      if (quantity > 0) result.arrivals[country].push({ date: detail.arrivalDates[country], quantity });
    }
    result.batches.push(detail);
  }
  return result;
};

/**
 * 颜色确认比例、31条尺码模板与 SKU 比例推导核心导出
 */
export * from './color-size-allocation';
