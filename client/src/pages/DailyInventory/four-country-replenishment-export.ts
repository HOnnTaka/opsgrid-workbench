import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import type { FourCountryReplenishmentSnapshot, FourCountryReplenishmentResultRow, ReplenishmentV9CountryCode } from '@shared/replenishment-v9';
import type { FourCountryReplenishmentNewShipment } from '@shared/four-country-replenishment-board';
import { buildFourCountryReplenishmentStyleViews, hasCompatibleFourCountryReplenishmentBoard, selectFourCountryReplenishmentChartData } from './four-country-replenishment-board-view';
import { addV9Days, calculateFourCountryReplenishmentMonthlySales } from '@shared/daily-inventory-semantics';
import { fourCountryReplenishmentTrackLabel } from './four-country-replenishment-display-status';
import { fourCountryReplenishmentJudgmentDate, fourCountryReplenishmentWarningAdvice } from '@shared/four-country-replenishment-board-presentation';
import { getActiveLocale, tStatic, tdStatic, tfStatic, translateCountryScope } from '@/i18n';

/** 只导出已经安装的同版本结果，不在浏览器重算补货。 */
export async function buildFourCountryReplenishmentWorkbook(snapshot: FourCountryReplenishmentSnapshot, entries: readonly { row: FourCountryReplenishmentResultRow; country: ReplenishmentV9CountryCode }[], options: { shipments?: readonly FourCountryReplenishmentNewShipment[]; countries?: readonly ReplenishmentV9CountryCode[] } = {}) {
  const XLSX = await import('xlsx');
  const locale = getActiveLocale();
  const k = (zh: string, en: string) => tStatic(zh, en, locale);
  const yesText = k('是', 'Yes');
  const noText = k('否', 'No');
  const joiner = locale === 'en' ? ', ' : '、';
  const semiJoiner = locale === 'en' ? '; ' : '；';
  const risks: Record<string, unknown>[] = [], batches: Record<string, unknown>[] = [], orders: Record<string, unknown>[] = [];
  for (const { row, country } of entries) {
    const value = row.countries[country];
    const identity = {
      SKU: row.sku,
      [k('款号', 'Style')]: row.styleCode,
      [k('颜色', 'Color')]: locale === 'en' ? tdStatic(row.color, locale) : row.color,
      [k('尺码', 'Size')]: row.size,
      [k('国家', 'Site')]: translateCountryScope(decisionCountryByCode(country).name, locale),
      [k('快照日', 'Snapshot Date')]: snapshot.baseDate,
      [k('结果版本', 'Result Version')]: snapshot.version,
    };
    risks.push({
      ...identity,
      [k('定位', 'Tier')]: tdStatic(value.tier, locale),
      [k('本地库存', 'Local Stock')]: value.localStock,
      [k('海外在途', 'In Transit')]: value.transitQuantity,
      [k('真实日均', 'Daily Sales')]: value.realDaily,
      [k('日均依据', 'Daily Sales Basis')]: tdStatic(value.dailySource, locale),
      [k('目标份额', 'Target Share')]: value.skuShare,
      [k('当前缺货', 'Currently Out')]: value.currentStockout ? yesText : noText,
      [k('原包主定性', 'Primary Status')]: tdStatic(value.packageStatus, locale),
      [k('判断日', 'Cutoff Date')]: fourCountryReplenishmentJudgmentDate(snapshot, country),
      [k('首次缺货日', 'First Stockout Date')]: value.risk.firstStockoutDate,
      [k('缺货天数', 'Stockout Days')]: value.risk.stockoutDays,
      [k('损失销量', 'Lost Sales')]: value.risk.lostSales,
      [k('发货覆盖天数', 'Shipped Coverage Days')]: value.risk.shippingCoverageDays,
      [k('全供给覆盖天数', 'Full Supply Coverage Days')]: value.risk.fullCoverageDays,
      [k('覆盖达到上限', 'Coverage Capped')]: value.risk.fullCoverageCapped ? yesText : noText,
      [k('操作预警', 'Alerts')]: value.risk.warnings.map((w) => tdStatic(w, locale)).join(joiner),
      [k('处理建议', 'Recommended Action')]: fourCountryReplenishmentWarningAdvice(row, country)
        .map((advice) => tdStatic(advice, locale))
        .join(semiJoiner),
      [k('输入提示', 'Input Notes')]: value.issues.map((issue) => tdStatic(issue, locale)).join(semiJoiner),
    });
    Object.assign(risks.at(-1)!, {
      [k('判断日前缺货天数', 'Pre-Cutoff Stockout Days')]: value.boardMetrics?.cutStockoutDays ?? null,
      [k('判断日前损失销量', 'Pre-Cutoff Lost Sales')]: value.boardMetrics?.cutLostSales ?? null,
      [k('预计清空日', 'Est. Sell-Out Date')]: value.boardMetrics?.sellUntilDate ?? null,
    });
    Object.assign(risks.at(-1)!, {
      [k('清空日已封顶', 'Sell-Out Capped')]: value.boardMetrics?.sellUntilCapped ? yesText : noText,
      [k('原包静态覆盖天数', 'Static Coverage Days')]: value.boardMetrics?.coverageDays ?? null,
      [k('分货偏多', 'Over-Allocated')]: value.boardMetrics?.overCoverage ? yesText : noText,
    });
    for (const batch of row.production.batches)
      batches.push({
        ...identity,
        [k('预计出货日', 'Est. Ship Date')]: batch.shipmentDate,
        [k('预计到仓日', 'Est. Arrival Date')]: batch.arrivalDates[country],
        [k('本批加入数量', 'Batch Added Qty')]: batch.quantityAdded,
        [k('可分配池', 'Allocatable Pool')]: batch.availableQuantity,
        [k('预测分货', 'Forecast Alloc')]: batch.allocated[country],
        [k('批次余池', 'Batch Remaining Pool')]: batch.unallocatedQuantity,
        [k('需求依据', 'Demand Basis')]: fourCountryReplenishmentTrackLabel(batch.tracks[country]),
        [k('来源批次', 'Source Batches')]: batch.sourceBatchIds.join(joiner),
      });
    for (const order of value.orderPlan.orders)
      orders.push({
        ...identity,
        [k('下单轮次', 'Order Wave')]: order.orderDate,
        [k('预计到仓日', 'Est. Arrival Date')]: order.arrivalDate,
        [k('需求窗口终点', 'Demand Window End')]: order.windowEndDate,
        [k('建议量', 'Order Qty')]: order.quantity,
        [k('余池抵扣', 'Pool Deduction')]: order.poolDeduction,
        [k('分级', 'Priority')]: tdStatic(value.orderPlan.priority, locale),
        [k('顺延损失', 'Delay Lost Sales')]: value.orderPlan.delayLostSales,
        [k('需求依据', 'Demand Basis')]: fourCountryReplenishmentTrackLabel(value.orderPlan.track),
        [k('人工选择', 'Manual Decision')]: '',
        [k('自填数量', 'Custom Qty')]: '',
        [k('执行备注', 'Execution Note')]: '',
      });
  }
  const workbook = XLSX.utils.book_new();
  const countryScope = options.countries ?? [...new Set(entries.map((entry) => entry.country))];
  const styleRows: Record<string, unknown>[] = [], colorRows: Record<string, unknown>[] = [], simulationRows: Record<string, unknown>[] = [];
  const compatibleBoard = hasCompatibleFourCountryReplenishmentBoard(snapshot);
  const allColorsLabel = k('整款', 'All Colors');
  for (const style of compatibleBoard ? buildFourCountryReplenishmentStyleViews(snapshot, entries) : []) for (const value of style.countries) {
    const identity = {
      [k('款号', 'Style')]: style.styleCode,
      [k('国家', 'Site')]: translateCountryScope(decisionCountryByCode(value.country).name, locale),
      [k('快照日', 'Snapshot Date')]: snapshot.baseDate,
      [k('结果版本', 'Result Version')]: snapshot.version,
    };
    const summary = (metric: typeof value.metrics) => ({
      [k('SKU数', 'SKUs')]: metric.skuCount,
      [k('保留SKU数', 'Retained SKUs')]: metric.retainedSkuCount,
      [k('定位', 'Tiers')]: metric.tiers.map((item) => tdStatic(item, locale)).join('/'),
      [k('本地库存', 'Local Stock')]: metric.localStock,
      [k('在途', 'In Transit')]: metric.transitQuantity,
      [k('真实日均', 'Daily Sales')]: metric.realDaily,
      [k('月销', 'Monthly Sales')]: calculateFourCountryReplenishmentMonthlySales(metric.realDaily),
      [k('近30天实际销量', '30d Actual Sales')]: metric.sales30d,
      [k('预测分货', 'Forecast Alloc')]: metric.allocated,
      [k('当前缺货码数', 'Current Out Sizes')]: metric.currentStockoutCount,
      [k('撑不到判断日码数', 'Pre-Cutoff Out Sizes')]: metric.cannotReachCutCount,
      [k('判断日前缺货SKU天', 'Pre-Cutoff Out SKU-Days')]: metric.cutStockoutDays,
      [k('最多缺货天数', 'Max Stockout Days')]: metric.maxStockoutDays,
      [k('判断日前丢单', 'Pre-Cutoff Lost Sales')]: metric.cutLostSales,
      [k('首次缺货', 'First Stockout')]: metric.firstStockoutDate,
      [k('预测全期丢单', 'Total Lost Sales')]: metric.lostSales,
      [k('最晚卖到', 'Latest Sell-Until')]: metric.sellUntilDate,
      [k('清空日已封顶', 'Sell-Out Capped')]: metric.sellUntilCapped ? yesText : noText,
      [k('主力到仓', 'Main Arrival')]: metric.mainArrivalDate,
      [k('淘汰库存', 'Eliminated Stock')]: metric.eliminatedLocalStock,
      [k('淘汰在途', 'Eliminated Transit')]: metric.eliminatedTransitQuantity,
    });
    styleRows.push({ ...identity, ...summary(value.metrics) });
    for (const color of value.colors)
      colorRows.push({
        ...identity,
        [k('颜色', 'Color')]: locale === 'en' ? tdStatic(color.color, locale) : color.color,
        ...summary(color.metrics),
      });
    if (snapshot.board) for (const group of [{ color: allColorsLabel, rows: value.rows, projection: value.projection }, ...value.colors]) {
      const chart = selectFourCountryReplenishmentChartData(snapshot, group.rows, value.country, group.projection);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      chart.stock.forEach((stock, index) => {
        const day = addV9Days(snapshot.baseDate, index), arrivals = chart.arrivals.filter((event) => event.date === day);
        simulationRows.push({
          ...identity,
          [k('颜色层级', 'Color Level')]: group.color === allColorsLabel ? group.color : (locale === 'en' ? tdStatic(group.color, locale) : group.color),
          [k('日期', 'Date')]: day,
          [k('库存', 'Inventory')]: stock,
          [k('状态', 'Band')]: tdStatic(chart.bands[index], locale),
          [k('模拟口径', 'Simulation Scope')]: chart.pooled
            ? k('合并库存池（可调剂）', 'Pooled Inventory (Transferable)')
            : k('当前筛选逐SKU合计（不调剂）', 'Filtered Per-SKU Sum (Non-Transferable)'),
          [k('海外在途到仓', 'Transit Arrivals')]: arrivals.filter((event) => event.source === 'transit').reduce((sum, event) => sum + event.quantity, 0),
          [k('生产分货到仓', 'Production Arrivals')]: arrivals.filter((event) => event.source === 'production').reduce((sum, event) => sum + event.quantity, 0),
        });
      });
    }
  }
  const selectedSkus = new Set(entries.map((entry) => entry.row.sku));
  const shipments = options.shipments ?? (compatibleBoard ? snapshot.board!.newShipments.filter((row) => selectedSkus.has(row.sku)) : []);
  const newRows = shipments.map((row) => ({
    SKU: row.sku,
    [k('款号', 'Style')]: row.styleCode,
    [k('颜色', 'Color')]: locale === 'en' ? tdStatic(row.color, locale) : row.color,
    [k('尺码', 'Size')]: row.size,
    [k('来源', 'Source')]: tdStatic(row.source, locale),
    [k('出货日', 'Ship Date')]: row.shipmentDate,
    [k('交期估算', 'Est. Lead Time')]: row.estimatedDate ? yesText : noText,
    [k('数量', 'Qty')]: row.quantity,
    [k('工厂', 'Factory')]: row.supplier,
    [k('状态', 'Status')]: tdStatic(row.status, locale),
    [k('逾期', 'Overdue')]: row.overdue ? k('逾期出货', 'Overdue Shipment') : '',
    ...Object.fromEntries(countryScope.map((country) => [tfStatic('预计到仓{country}', 'Est. Arrival ({country})', { country: translateCountryScope(decisionCountryByCode(country).name, locale, locale === 'en') }, locale), row.arrivals[country]])),
    [k('快照日', 'Snapshot Date')]: snapshot.baseDate,
    [k('结果版本', 'Result Version')]: snapshot.version,
  }));
  const poolRows = [...new Map(entries.map((entry) => [entry.row.sku, entry.row])).values()].filter((row) => !row.newProduct && row.production.totalQuantity > 0).map((row) => ({
    SKU: row.sku,
    [k('款号', 'Style')]: row.styleCode,
    [k('颜色', 'Color')]: locale === 'en' ? tdStatic(row.color, locale) : row.color,
    [k('尺码', 'Size')]: row.size,
    [k('池量', 'Pool Qty')]: row.production.totalQuantity,
    ...Object.fromEntries(Object.entries(row.production.allocated).map(([country, quantity]) => [tfStatic('分到{country}', 'Alloc ({country})', { country: translateCountryScope(decisionCountryByCode(country as ReplenishmentV9CountryCode).name, locale, locale === 'en') }, locale), quantity])),
    [k('已分合计', 'Total Allocated')]: Object.values(row.production.allocated).reduce((sum, quantity) => sum + quantity, 0),
    [k('留池', 'Remaining Pool')]: row.production.unallocatedQuantity,
    [k('留池原因', 'Pool Reason')]: row.poolReason ? tdStatic(row.poolReason, locale) : k('旧快照无归因', 'No Reason (Legacy Snapshot)'),
    [k('快照日', 'Snapshot Date')]: snapshot.baseDate,
    [k('结果版本', 'Result Version')]: snapshot.version,
  }));
  const itemCol = k('项目', 'Item');
  const valCol = k('内容', 'Value');
  const meta = [
    { [itemCol]: k('快照日', 'Snapshot Date'), [valCol]: snapshot.baseDate },
    { [itemCol]: k('结果版本', 'Result Version'), [valCol]: snapshot.version },
    { [itemCol]: k('规则版本', 'Rule Version'), [valCol]: snapshot.ruleVersion },
    { [itemCol]: k('下单轮次', 'Order Waves'), [valCol]: snapshot.orderDates.join(joiner) },
    { [itemCol]: k('库存轨迹终点', 'Horizon End Date'), [valCol]: snapshot.endDate },
    { [itemCol]: k('覆盖判断日', 'Cutoff Dates'), [valCol]: countryScope.map((country) => `${translateCountryScope(decisionCountryByCode(country).name, locale)} ${fourCountryReplenishmentJudgmentDate(snapshot, country)}`).join(joiner) },
    { [itemCol]: k('国家范围', 'Sites'), [valCol]: countryScope.map((country) => translateCountryScope(decisionCountryByCode(country).name, locale)).join(joiner) },
    { [itemCol]: k('模拟说明', 'Simulation Notes'), [valCol]: k('完整款/色使用合并池；部分SKU筛选使用同快照逐SKU模拟合计。余池为四国共池。', 'Full styles/colors use pooled inventory; partial SKU filters sum per-SKU simulations. Remaining pool is shared across 4 sites.') },
    { [itemCol]: k('执行说明', 'Execution Notes'), [valCol]: k('人工选择填写：下单、不下单、按50%下单、自填；清单交由业务执行。', 'Fill Manual Decision with: Order, Skip, 50% Order, or Custom Qty; submit sheet for execution.') },
    { [itemCol]: k('输入提示', 'Input Notes'), [valCol]: snapshot.issues.map((issue) => tdStatic(issue, locale)).join(semiJoiner) },
  ];
  for (const [name, data] of [
    [k('版本与口径', 'Version & Rules'), meta],
    [k('款号卡片', 'Style Summary'), styleRows],
    [k('颜色明细', 'Color Breakdown'), colorRows],
    [k('库存风险', 'Inventory Risk'), risks],
    [k('库存模拟', 'Inventory Simulation'), simulationRows],
    [k('新品待出货', 'New Shipments'), newRows],
    [k('生产池余量', 'Production Pool'), poolRows],
    [k('预测分货', 'Allocated Batches'), batches],
    [k('待确认下单清单', 'Pending Order Plan'), orders],
  ] as const) {
    const sheet = XLSX.utils.json_to_sheet(data);
    if (sheet['!ref']) sheet['!autofilter'] = { ref: sheet['!ref'] };
    sheet['!cols'] = Object.keys(data[0] ?? {}).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  return workbook;
}

export async function exportFourCountryReplenishmentWorkbook(snapshot: FourCountryReplenishmentSnapshot, entries: readonly { row: FourCountryReplenishmentResultRow; country: ReplenishmentV9CountryCode }[], options: { shipments?: readonly FourCountryReplenishmentNewShipment[]; countries?: readonly ReplenishmentV9CountryCode[] } = {}) {
  const XLSX = await import('xlsx');
  const locale = getActiveLocale();
  const fileName = locale === 'en' ? `4-Site-Replenishment_${snapshot.baseDate}.xlsx` : `四国补货_${snapshot.baseDate}.xlsx`;
  XLSX.writeFile(await buildFourCountryReplenishmentWorkbook(snapshot, entries, options), fileName);
}
