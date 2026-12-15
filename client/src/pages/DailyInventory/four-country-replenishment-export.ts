import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import type { FourCountryReplenishmentSnapshot, FourCountryReplenishmentResultRow, ReplenishmentV9CountryCode } from '@shared/replenishment-v9';
import type { FourCountryReplenishmentNewShipment } from '@shared/four-country-replenishment-board';
import { buildFourCountryReplenishmentStyleViews, hasCompatibleFourCountryReplenishmentBoard, selectFourCountryReplenishmentChartData } from './four-country-replenishment-board-view';
import { addV9Days, calculateFourCountryReplenishmentMonthlySales } from '@shared/daily-inventory-semantics';
import { fourCountryReplenishmentTrackLabel } from './four-country-replenishment-display-status';
import { fourCountryReplenishmentJudgmentDate, fourCountryReplenishmentWarningAdvice } from '@shared/four-country-replenishment-board-presentation';

/** 只导出已经安装的同版本结果，不在浏览器重算补货。 */
export async function buildFourCountryReplenishmentWorkbook(snapshot: FourCountryReplenishmentSnapshot, entries: readonly { row: FourCountryReplenishmentResultRow; country: ReplenishmentV9CountryCode }[], options: { shipments?: readonly FourCountryReplenishmentNewShipment[]; countries?: readonly ReplenishmentV9CountryCode[] } = {}) {
  const XLSX = await import('xlsx');
  const risks: Record<string, unknown>[] = [], batches: Record<string, unknown>[] = [], orders: Record<string, unknown>[] = [];
  for (const { row, country } of entries) {
    const value = row.countries[country];
    const identity = { SKU: row.sku, 款号: row.styleCode, 颜色: row.color, 尺码: row.size,
      国家: decisionCountryByCode(country).name, 快照日: snapshot.baseDate, 结果版本: snapshot.version };
    risks.push({ ...identity, 定位: value.tier, 本地库存: value.localStock, 海外在途: value.transitQuantity,
      真实日均: value.realDaily, 日均依据: value.dailySource, 目标份额: value.skuShare,
      当前缺货: value.currentStockout ? '是' : '否', 原包主定性: value.packageStatus, 判断日: fourCountryReplenishmentJudgmentDate(snapshot, country),
      首次缺货日: value.risk.firstStockoutDate, 缺货天数: value.risk.stockoutDays, 损失销量: value.risk.lostSales,
      发货覆盖天数: value.risk.shippingCoverageDays, 全供给覆盖天数: value.risk.fullCoverageDays,
      覆盖达到上限: value.risk.fullCoverageCapped ? '是' : '否', 操作预警: value.risk.warnings.join('、'),
      处理建议: fourCountryReplenishmentWarningAdvice(row, country).join('；'), 输入提示: value.issues.join('；') });
    Object.assign(risks.at(-1)!, { 判断日前缺货天数: value.boardMetrics?.cutStockoutDays ?? null,
      判断日前损失销量: value.boardMetrics?.cutLostSales ?? null, 预计清空日: value.boardMetrics?.sellUntilDate ?? null });
    Object.assign(risks.at(-1)!, { 清空日已封顶: value.boardMetrics?.sellUntilCapped ? '是' : '否', 原包静态覆盖天数: value.boardMetrics?.coverageDays ?? null,
      分货偏多: value.boardMetrics?.overCoverage ? '是' : '否' });
    for (const batch of row.production.batches) batches.push({ ...identity, 预计出货日: batch.shipmentDate,
      预计到仓日: batch.arrivalDates[country], 本批加入数量: batch.quantityAdded, 可分配池: batch.availableQuantity,
      预测分货: batch.allocated[country], 批次余池: batch.unallocatedQuantity, 需求依据: fourCountryReplenishmentTrackLabel(batch.tracks[country]),
      来源批次: batch.sourceBatchIds.join('、') });
    for (const order of value.orderPlan.orders) orders.push({ ...identity, 下单轮次: order.orderDate,
      预计到仓日: order.arrivalDate, 需求窗口终点: order.windowEndDate, 建议量: order.quantity,
      余池抵扣: order.poolDeduction, 分级: value.orderPlan.priority, 顺延损失: value.orderPlan.delayLostSales,
      需求依据: fourCountryReplenishmentTrackLabel(value.orderPlan.track), 人工选择: '', 自填数量: '', 执行备注: '' });
  }
  const workbook = XLSX.utils.book_new();
  const countryScope = options.countries ?? [...new Set(entries.map((entry) => entry.country))];
  const styleRows: Record<string, unknown>[] = [], colorRows: Record<string, unknown>[] = [], simulationRows: Record<string, unknown>[] = [];
  const compatibleBoard = hasCompatibleFourCountryReplenishmentBoard(snapshot);
  for (const style of compatibleBoard ? buildFourCountryReplenishmentStyleViews(snapshot, entries) : []) for (const value of style.countries) {
    const identity = { 款号: style.styleCode, 国家: decisionCountryByCode(value.country).name, 快照日: snapshot.baseDate, 结果版本: snapshot.version };
    const summary = (metric: typeof value.metrics) => ({ SKU数: metric.skuCount, 保留SKU数: metric.retainedSkuCount, 定位: metric.tiers.join('/'),
      本地库存: metric.localStock, 在途: metric.transitQuantity, 真实日均: metric.realDaily, 月销: calculateFourCountryReplenishmentMonthlySales(metric.realDaily), 近30天实际销量: metric.sales30d, 预测分货: metric.allocated,
      当前缺货码数: metric.currentStockoutCount, 撑不到判断日码数: metric.cannotReachCutCount, 判断日前缺货SKU天: metric.cutStockoutDays,
      最多缺货天数: metric.maxStockoutDays, 判断日前丢单: metric.cutLostSales, 首次缺货: metric.firstStockoutDate,
      预测全期丢单: metric.lostSales,
      最晚卖到: metric.sellUntilDate, 清空日已封顶: metric.sellUntilCapped ? '是' : '否', 主力到仓: metric.mainArrivalDate, 淘汰库存: metric.eliminatedLocalStock, 淘汰在途: metric.eliminatedTransitQuantity });
    styleRows.push({ ...identity, ...summary(value.metrics) });
    for (const color of value.colors) colorRows.push({ ...identity, 颜色: color.color, ...summary(color.metrics) });
    if (snapshot.board) for (const group of [{ color: '整款', rows: value.rows, projection: value.projection }, ...value.colors]) {
      const chart = selectFourCountryReplenishmentChartData(snapshot, group.rows, value.country, group.projection);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      chart.stock.forEach((stock, index) => {
        const day = addV9Days(snapshot.baseDate, index), arrivals = chart.arrivals.filter((event) => event.date === day);
        simulationRows.push({ ...identity, 颜色层级: group.color, 日期: day, 库存: stock, 状态: chart.bands[index],
          模拟口径: chart.pooled ? '合并库存池（可调剂）' : '当前筛选逐SKU合计（不调剂）',
          海外在途到仓: arrivals.filter((event) => event.source === 'transit').reduce((sum, event) => sum + event.quantity, 0),
          生产分货到仓: arrivals.filter((event) => event.source === 'production').reduce((sum, event) => sum + event.quantity, 0) });
      });
    }
  }
  const selectedSkus = new Set(entries.map((entry) => entry.row.sku));
  const shipments = options.shipments ?? (compatibleBoard ? snapshot.board!.newShipments.filter((row) => selectedSkus.has(row.sku)) : []);
  const newRows = shipments.map((row) => ({ SKU: row.sku, 款号: row.styleCode, 颜色: row.color, 尺码: row.size, 来源: row.source,
    出货日: row.shipmentDate, 交期估算: row.estimatedDate ? '是' : '否', 数量: row.quantity, 工厂: row.supplier, 状态: row.status,
    逾期: row.overdue ? '逾期出货' : '', ...Object.fromEntries(countryScope.map((country) => [`预计到仓${decisionCountryByCode(country).name}`, row.arrivals[country]])),
    快照日: snapshot.baseDate, 结果版本: snapshot.version }));
  const poolRows = [...new Map(entries.map((entry) => [entry.row.sku, entry.row])).values()].filter((row) => !row.newProduct && row.production.totalQuantity > 0).map((row) => ({
    SKU: row.sku, 款号: row.styleCode, 颜色: row.color, 尺码: row.size, 池量: row.production.totalQuantity,
    ...Object.fromEntries(Object.entries(row.production.allocated).map(([country, quantity]) => [`分到${decisionCountryByCode(country as ReplenishmentV9CountryCode).name}`, quantity])),
    已分合计: Object.values(row.production.allocated).reduce((sum, quantity) => sum + quantity, 0), 留池: row.production.unallocatedQuantity,
    留池原因: row.poolReason ?? '旧快照无归因', 快照日: snapshot.baseDate, 结果版本: snapshot.version }));
  const meta = [{ 项目: '快照日', 内容: snapshot.baseDate }, { 项目: '结果版本', 内容: snapshot.version },
    { 项目: '规则版本', 内容: snapshot.ruleVersion }, { 项目: '下单轮次', 内容: snapshot.orderDates.join('、') },
    { 项目: '库存轨迹终点', 内容: snapshot.endDate }, { 项目: '覆盖判断日', 内容: countryScope.map((country) => `${decisionCountryByCode(country).name} ${fourCountryReplenishmentJudgmentDate(snapshot, country)}`).join('、') },
    { 项目: '国家范围', 内容: countryScope.map((country) => decisionCountryByCode(country).name).join('、') },
    { 项目: '模拟说明', 内容: '完整款/色使用合并池；部分SKU筛选使用同快照逐SKU模拟合计。余池为四国共池。' },
    { 项目: '执行说明', 内容: '人工选择填写：下单、不下单、按50%下单、自填；清单交由业务执行。' },
    { 项目: '输入提示', 内容: snapshot.issues.join('；') }];
  for (const [name, data] of [['版本与口径', meta], ['款号卡片', styleRows], ['颜色明细', colorRows],
    ['库存风险', risks], ['库存模拟', simulationRows], ['新品待出货', newRows], ['生产池余量', poolRows], ['预测分货', batches], ['待确认下单清单', orders]] as const) {
    const sheet = XLSX.utils.json_to_sheet(data);
    if (sheet['!ref']) sheet['!autofilter'] = { ref: sheet['!ref'] };
    sheet['!cols'] = Object.keys(data[0] ?? {}).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  return workbook;
}

export async function exportFourCountryReplenishmentWorkbook(snapshot: FourCountryReplenishmentSnapshot, entries: readonly { row: FourCountryReplenishmentResultRow; country: ReplenishmentV9CountryCode }[], options: { shipments?: readonly FourCountryReplenishmentNewShipment[]; countries?: readonly ReplenishmentV9CountryCode[] } = {}) {
  const XLSX = await import('xlsx');
  XLSX.writeFile(await buildFourCountryReplenishmentWorkbook(snapshot, entries, options), `四国补货_${snapshot.baseDate}.xlsx`);
}
