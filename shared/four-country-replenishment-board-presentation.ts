import type { FourCountryReplenishmentResultRow, FourCountryReplenishmentSnapshot, ReplenishmentV9CountryCode, ReplenishmentV9Track } from './replenishment-v9';
import type { FourCountryReplenishmentBoardMetrics, FourCountryReplenishmentWarningFilter } from './four-country-replenishment-board';

export const FOUR_COUNTRY_REPLENISHMENT_TRACK_LABELS: Readonly<Record<ReplenishmentV9Track, string>> = {
  PLAN: '计划轨',
  TGT: '目标轨',
  TGTx80: '目标轨×80%',
  TGTx90: '目标轨×90%',
  TGT_OS: '断货启用目标轨',
  AVG: '均值轨',
  MAXx80: '取大×80%',
  REVIEW_REQUIRED: '待复核',
};

export function formatFourCountryReplenishmentTrackLabel(track: ReplenishmentV9Track | string | undefined | null): string {
  if (!track) return '—';
  return (FOUR_COUNTRY_REPLENISHMENT_TRACK_LABELS as Record<string, string>)[track] ?? String(track);
}

export function fourCountryReplenishmentJudgmentDate(snapshot: FourCountryReplenishmentSnapshot, country: ReplenishmentV9CountryCode): string {
  return snapshot.judgmentDates?.[country] ?? snapshot.cutDate;
}

/** 无销量和淘汰SKU不影响有销量SKU是否全部暂停动作的展示判断。 */
export function isFourCountryReplenishmentActionJudgmentPaused(rows: readonly FourCountryReplenishmentResultRow[], country: ReplenishmentV9CountryCode): boolean {
  const demandValues = rows.map((row) => row.countries[country])
    .filter((value) => value.risk.status !== 'ELIMINATED' && value.realDaily > 0);
  return demandValues.length > 0 && demandValues.every((value) => value.risk.status === 'HOLD');
}

export function fourCountryReplenishmentMatchesWarning(row: FourCountryReplenishmentResultRow, country: ReplenishmentV9CountryCode, warning: FourCountryReplenishmentWarningFilter): boolean {
  const value = row.countries[country];
  if (warning === '30天内断货') return value.risk.warnings.includes('SKU断货');
  if (warning === '断货(30天外·仅提示)') return Boolean(value.risk.farStockoutDate);
  if (warning === '特殊情况') return value.risk.status === 'HOLD';
  if (warning === '待复核') return value.risk.status === 'REVIEW_REQUIRED';
  return value.risk.warnings.includes(warning);
}

/** 解释已存风险证据，不在页面重新判断预警或推导库存公式。 */
export function fourCountryReplenishmentWarningAdvice(row: FourCountryReplenishmentResultRow, country: ReplenishmentV9CountryCode): string[] {
  const { risk, issues } = row.countries[country];
  if (risk.status === 'HOLD') return ['特殊情况：保留库存消耗及缺货证据，暂停自动分货、发货和下单'];
  if (risk.status === 'REVIEW_REQUIRED') return ['先复核颜色比例与尺码曲线，暂停自动分配', ...issues];
  const coverage = (days: number | null, capped: boolean) => days === null ? '不可判' : `${capped ? '≥' : ''}${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(days)}天`;
  const shipping = coverage(risk.shippingCoverageDays, risk.shippingCoverageCapped), full = coverage(risk.fullCoverageDays, risk.fullCoverageCapped);
  const actions: string[] = [];
  if (risk.warnings.includes('紧急发货')) actions.push(`立即发货：本地＋在途覆盖${shipping}，低于紧急线${risk.urgentLineDays}天（缓冲＋安全）；核实合格待分库存及交期`);
  else if (risk.warnings.includes('发货预警')) actions.push(`安排发货：本地＋在途覆盖${shipping}，低于发货线${risk.shippingLineDays}天；核实并安排该SKU合格待分库存`);
  if (risk.warnings.includes('紧急补货')) actions.push(`加急下单：全链路覆盖${full}，低于${risk.shippingLineDays}天（全周期扣除生产时间）；复核生产池和采购交期`);
  else if (risk.warnings.includes('补货预警')) actions.push(`纳入下单：全链路覆盖${full}，低于全周期${risk.cycleDays}天；生产池已分配的供给计入覆盖，核实剩余缺口`);
  if (risk.warnings.includes('SKU断货')) actions.push(`跟进缺码：${risk.firstStockoutDate || '预测30天内'}首次断货，按尺码与到仓批次核实恢复供给`);
  if (risk.farStockoutDate) actions.push(`${risk.farStockoutDate}预计断货，超过30天，仅提示跟踪`);
  return actions.length ? actions : ['跟进预计到仓与库存变化'];
}

/** 原包主Tab累加五类预警，同一SKU×国家可计多项；特殊情况与远期提示另列。 */
export function countFourCountryReplenishmentActionWarnings(row: FourCountryReplenishmentResultRow, country: ReplenishmentV9CountryCode): number {
  const warnings = row.countries[country].risk.warnings;
  return (['紧急发货', '发货预警', '紧急补货', '补货预警', 'SKU断货'] as const)
    .filter((warning) => warnings.includes(warning)).length;
}

/** 仅合计已计算的快照指标，不在消费者重算库存/补货公式。 */
export function summarizeFourCountryReplenishmentBoardRows(rows: readonly FourCountryReplenishmentResultRow[], country: ReplenishmentV9CountryCode): FourCountryReplenishmentBoardMetrics {
  const values = rows.map((row) => row.countries[country]);
  const active = values.filter((value) => value.risk.status !== 'ELIMINATED');
  const firstDates = active.flatMap((value) => value.risk.firstStockoutDate ? [value.risk.firstStockoutDate] : []).sort();
  const rhythmDates = active.flatMap((value) => value.rhythmMetrics?.rhythmStockoutDate ? [value.rhythmMetrics.rhythmStockoutDate] : []).sort();
  const sellDates = active.flatMap((value) => value.boardMetrics?.sellUntilDate ? [value.boardMetrics.sellUntilDate] : []).sort();
  const mainDates = active.flatMap((value) => value.boardMetrics?.mainArrivalDate ? [value.boardMetrics.mainArrivalDate] : []).sort();
  const nextOrderDates = active.flatMap((value) =>
    (value.orderPlan?.orders ?? [])
      .filter((order) => order.quantity > 0 && order.orderDate)
      .map((order) => order.orderDate),
  ).sort();
  const warnings: FourCountryReplenishmentBoardMetrics['warnings'] = {};
  for (const value of active) for (const warning of value.risk.warnings) warnings[warning] = (warnings[warning] ?? 0) + 1;
  const localStock = active.reduce((sum, value) => sum + value.localStock, 0);
  const transitQuantity = active.reduce((sum, value) => sum + value.transitQuantity, 0);
  const realDaily = active.reduce((sum, value) => sum + value.realDaily, 0);
  const rhythmDaily = active.reduce(
    (sum, value) => sum + (value.rhythmDaily ?? value.rhythmMetrics?.rhythmDaily ?? value.realDaily),
    0,
  );
  const targetTooLowCount = active.filter(
    (value) => Boolean(value.targetTooLow ?? value.rhythmMetrics?.targetTooLow ?? value.orderPlan?.targetTooLow),
  ).length;
  const preCutStockoutCount = active.filter(
    (value) => value.risk.status !== 'HOLD' && (value.boardMetrics?.cutStockoutDays ?? 0) > 0,
  ).length;
  const ratioPendingCount = active.filter((value) => Boolean(value.ratioPendingConfirmation)).length;
  const allocated = rows.reduce((sum, row) => sum + row.production.allocated[country], 0);
  const orderQuantity = rows.reduce(
    (sum, row) => sum + (row.countries[country].orderPlan?.orders ?? []).reduce((total, order) => total + order.quantity, 0),
    0,
  );
  const p0OrderSkuCount = active.filter(
    (value) => value.orderPlan?.priority === 'P0必下' && value.orderPlan.orders.some((order) => order.quantity > 0),
  ).length;
  const unallocatedPool = rows.reduce((sum, row) => sum + row.production.unallocatedQuantity, 0);
  let shippingCoverageDays: number | null = null;
  let fullCoverageDays: number | null = null;
  let shippingCoverageCapped = false;
  let fullCoverageCapped = false;
  if (active.length === 1) {
    shippingCoverageDays = active[0].risk.shippingCoverageDays;
    fullCoverageDays = active[0].risk.fullCoverageDays;
    shippingCoverageCapped = Boolean(active[0].risk.shippingCoverageCapped);
    fullCoverageCapped = Boolean(active[0].risk.fullCoverageCapped);
  } else if (realDaily > 0) {
    const rawShippingCoverage = (localStock + transitQuantity) / realDaily;
    const rawFullCoverage = (localStock + transitQuantity + allocated) / realDaily;
    shippingCoverageCapped = rawShippingCoverage > 400;
    fullCoverageCapped = rawFullCoverage > 400;
    shippingCoverageDays = Math.min(400, Math.round(rawShippingCoverage * 10) / 10);
    fullCoverageDays = Math.min(400, Math.round(rawFullCoverage * 10) / 10);
  }
  return {
    skuCount: rows.length, retainedSkuCount: active.length,
    eliminatedSkuCount: values.length - active.length, holdSkuCount: active.filter((v) => v.risk.status === 'HOLD').length,
    localStock,
    transitQuantity,
    eliminatedLocalStock: values.filter((v) => v.risk.status === 'ELIMINATED').reduce((sum, v) => sum + v.localStock, 0),
    eliminatedTransitQuantity: values.filter((v) => v.risk.status === 'ELIMINATED').reduce((sum, v) => sum + v.transitQuantity, 0),
    realDaily,
    sales30d: active.reduce((sum, value) => sum + (value.boardMetrics?.sales30d ?? 0), 0),
    allocated,
    orderQuantity,
    p0OrderSkuCount,
    nextOrderDate: nextOrderDates[0] ?? null,
    shippingCoverageDays,
    fullCoverageDays,
    shippingCoverageCapped,
    fullCoverageCapped,
    unallocatedPool,
    currentStockoutCount: active.filter((value) => value.currentStockout).length,
    cannotReachCutCount: active.filter((value) => value.risk.status !== 'HOLD' && value.boardMetrics?.cannotReachCut).length,
    preCutStockoutCount,
    stockoutCount: active.filter((value) => value.packageStatus === '断货').length,
    stockoutWarningCount: active.filter((value) => value.packageStatus === '断货预警').length,
    cutStockoutDays: active.reduce((sum, value) => sum + (value.boardMetrics?.cutStockoutDays ?? 0), 0),
    maxStockoutDays: Math.max(0, ...active.map((value) => value.boardMetrics?.maxStockoutDays ?? 0)),
    cutLostSales: active.reduce((sum, value) => sum + (value.boardMetrics?.cutLostSales ?? 0), 0),
    lostSales: active.reduce((sum, value) => sum + value.risk.lostSales, 0),
    firstStockoutDate: firstDates[0] ?? null, sellUntilDate: sellDates.at(-1) ?? null,
    sellUntilCapped: active.some((value) => Boolean(value.boardMetrics && value.boardMetrics.sellUntilDate === sellDates.at(-1) && value.boardMetrics.sellUntilCapped)),
    mainArrivalDate: mainDates.at(-1) ?? null, warnings, tiers: [...new Set(values.map((value) => value.tier || '未找到'))],
    rhythmDaily,
    rhythmStockoutDate: rhythmDates[0] ?? null,
    targetTooLowCount,
    ratioPendingCount,
  };
}
