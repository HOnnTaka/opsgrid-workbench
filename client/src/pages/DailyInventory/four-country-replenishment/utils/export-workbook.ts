import { addV9Days, calculateFourCountryReplenishmentMonthlySales } from '@shared/daily-inventory-semantics';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import {
  fourCountryReplenishmentJudgmentDate,
  fourCountryReplenishmentWarningAdvice,
} from '@shared/four-country-replenishment-board-presentation';
import type {
  FourCountryReplenishmentSnapshot,
  ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import {
  assertNoUppercaseWhitelistSpu,
  compareReplenishmentRowsV10,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
} from '@shared/style-code-format';
import {
  FOUR_COUNTRY_INDONESIA_HOLD_NOTE,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
} from '../../four-country-replenishment-display-status';
import type {
  FourCountryReplenishmentEntry,
  FourCountryReplenishmentExportOptions,
} from '../types';
import {
  buildFourCountryReplenishmentStyleViews,
  getEntryPrimaryWaterfall,
  hasCompatibleFourCountryReplenishmentBoard,
  isEntryTargetTooLow,
  resolveSnapshotV10MetaSummary,
  selectFourCountryReplenishmentChartData,
} from './board-selectors';

function formatWhitelistText(text: string): string {
  const hits = assertNoUppercaseWhitelistSpu(text);
  if (!hits.length) return text;
  let result = text;
  for (const hit of hits) {
    result = result.split(hit).join(formatDisplayStyleCode(hit));
  }
  return result;
}

const YIELD_CHUNK_SIZE = 120;

async function yieldToMainThread(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function sortEntriesV10(
  entries: readonly FourCountryReplenishmentEntry[],
): FourCountryReplenishmentEntry[] {
  const countryOrder: Record<ReplenishmentV9CountryCode, number> = {
    TH: 0,
    PH: 1,
    ID: 2,
    MY: 3,
  };
  return [...entries].sort((a, b) => {
    const rowCmp = compareReplenishmentRowsV10(a.row, b.row);
    if (rowCmp !== 0) return rowCmp;
    return countryOrder[a.country] - countryOrder[b.country];
  });
}

/**
 * 导出同版本 V10 四国补货工作簿。
 * 默认输出 8 张核心分析 Sheet（关闭逐日「库存模拟」明细以避免数十万行卡顿）；
 * 勾选 `includeSimulation: true` 时分块让出主线程生成第 9 张「库存模拟」Sheet。
 * 全表遵循 I1（尺码从小到大升序）与 I2（22 款白名单 `asT...` 小写展示）。
 */
export async function buildFourCountryReplenishmentWorkbook(
  snapshot: FourCountryReplenishmentSnapshot,
  entries: readonly FourCountryReplenishmentEntry[],
  options: FourCountryReplenishmentExportOptions = {},
) {
  const XLSX = await import('xlsx');
  const includeSimulation = Boolean(options.includeSimulation);
  const onProgress = options.onProgress;

  onProgress?.({ stage: '整理 V10 排序与款色码展示口径', percent: 10 });
  const sortedEntries = sortEntriesV10(entries);

  const risks: Record<string, unknown>[] = [];
  const batches: Record<string, unknown>[] = [];
  const orders: Record<string, unknown>[] = [];

  for (let idx = 0; idx < sortedEntries.length; idx += 1) {
    const { row, country } = sortedEntries[idx];
    const value = row.countries[country];
    const displaySku = formatDisplaySkuCode(row.sku);
    const displayStyle = formatDisplayStyleCode(row.styleCode);
    const countryName = decisionCountryByCode(country).name;
    const identity = {
      SKU: displaySku,
      款号: displayStyle,
      颜色: row.color,
      尺码: row.size,
      国家: countryName,
      快照日: snapshot.baseDate,
      结果版本: snapshot.version,
    };

    const waterfall = getEntryPrimaryWaterfall(row, country);
    const targetTooLow = isEntryTargetTooLow(row, country);
    const rhythmMetrics = value.rhythmMetrics;
    const rhythmTrack = value.rhythmTrack ?? rhythmMetrics?.rhythmTrack ?? value.orderPlan.track;

    risks.push({
      ...identity,
      定位: value.tier,
      本地库存: value.localStock,
      海外在途: value.transitQuantity,
      真实日均: value.realDaily,
      日均依据: value.dailySource,
      目标份额: value.skuShare,
      当前缺货: value.currentStockout ? '是' : '否',
      主定性: value.packageStatus,
      判断日: fourCountryReplenishmentJudgmentDate(snapshot, country),
      首次缺货日: value.risk.firstStockoutDate,
      缺货天数: value.risk.stockoutDays,
      损失销量: value.risk.lostSales,
      发货覆盖天数: value.risk.shippingCoverageDays,
      全供给覆盖天数: value.risk.fullCoverageDays,
      覆盖达到上限: value.risk.fullCoverageCapped ? '是' : '否',
      操作预警: value.risk.warnings.join('、'),
      处理建议: formatWhitelistText(fourCountryReplenishmentWarningAdvice(row, country).join('；')),
      判断日前缺货天数: value.boardMetrics?.cutStockoutDays ?? null,
      判断日前损失销量: value.boardMetrics?.cutLostSales ?? null,
      预计清空日: value.boardMetrics?.sellUntilDate ?? null,
      清空日已封顶: value.boardMetrics?.sellUntilCapped ? '是' : '否',
      静态覆盖天数: value.boardMetrics?.coverageDays ?? null,
      分货偏多: value.boardMetrics?.overCoverage ? '是' : '否',
      补货节奏轨: fourCountryReplenishmentTrackLabel(rhythmTrack),
      目标过低: targetTooLow ? '是' : '否',
      节奏日均: value.rhythmDaily ?? rhythmMetrics?.rhythmDaily ?? null,
      节奏断货日: rhythmMetrics?.rhythmStockoutDate ?? null,
      节奏缺货天数: rhythmMetrics?.rhythmStockoutDays ?? null,
      节奏售罄日: rhythmMetrics?.rhythmSellUntilDate ?? null,
      节奏覆盖天数: rhythmMetrics?.rhythmCoverageDays ?? null,
      瀑布档位: waterfall ? fourCountryReplenishmentWaterfallLabel(waterfall.level) : '—',
      拉平终点日: waterfall?.leveledEndDate ?? null,
      输入提示: formatWhitelistText(value.issues.join('；')),
    });

    for (const batch of row.production.batches) {
      const batchTargetTooLow = Boolean(batch.targetTooLowByCountry?.[country]);
      batches.push({
        ...identity,
        预计出货日: batch.shipmentDate,
        预计到仓日: batch.arrivalDates[country],
        本批加入数量: batch.quantityAdded,
        可分配池: batch.availableQuantity,
        预测分货: batch.allocated[country],
        批次余池: batch.unallocatedQuantity,
        需求依据: fourCountryReplenishmentTrackLabel(batch.tracks[country]),
        目标过低: batchTargetTooLow ? '是' : '否',
        瀑布档位: fourCountryReplenishmentWaterfallLabel(batch.level),
        拉平终点日: batch.leveledEndDate ?? null,
        来源批次: formatWhitelistText(batch.sourceBatchIds.join('、')),
      });
    }

    for (const order of value.orderPlan.orders) {
      orders.push({
        ...identity,
        下单轮次: order.orderDate,
        预计到仓日: order.arrivalDate,
        需求窗口终点: order.windowEndDate,
        建议量: order.quantity,
        余池抵扣: order.poolDeduction,
        分级: value.orderPlan.priority,
        顺延损失: value.orderPlan.delayLostSales,
        需求依据: fourCountryReplenishmentTrackLabel(value.orderPlan.track),
        目标过低: targetTooLow ? '是' : '否',
        人工选择: '',
        自填数量: '',
        执行备注: '',
      });
    }

    if ((idx + 1) % YIELD_CHUNK_SIZE === 0) {
      await yieldToMainThread();
    }
  }

  onProgress?.({ stage: '生成款号与颜色汇总视图', percent: 40 });
  const workbook = XLSX.utils.book_new();
  const countryScope = options.countries ?? [...new Set(sortedEntries.map((entry) => entry.country))];
  const styleRows: Record<string, unknown>[] = [];
  const colorRows: Record<string, unknown>[] = [];
  const simulationRows: Record<string, unknown>[] = [];
  const compatibleBoard = hasCompatibleFourCountryReplenishmentBoard(snapshot);
  const styleViews = compatibleBoard
    ? buildFourCountryReplenishmentStyleViews(snapshot, sortedEntries)
    : [];

  for (let sIdx = 0; sIdx < styleViews.length; sIdx += 1) {
    const style = styleViews[sIdx];
    const displayStyle = formatDisplayStyleCode(style.styleCode);

    for (const value of style.countries) {
      const identity = {
        款号: displayStyle,
        国家: decisionCountryByCode(value.country).name,
        快照日: snapshot.baseDate,
        结果版本: snapshot.version,
      };
      const summary = (metric: typeof value.metrics) => ({
        SKU数: metric.skuCount,
        保留SKU数: metric.retainedSkuCount,
        定位: metric.tiers.join('/'),
        本地库存: metric.localStock,
        在途: metric.transitQuantity,
        真实日均: metric.realDaily,
        节奏日均: metric.rhythmDaily ?? null,
        月销: calculateFourCountryReplenishmentMonthlySales(metric.realDaily),
        近30天实际销量: metric.sales30d,
        预测分货: metric.allocated,
        目标过低SKU数: metric.targetTooLowCount ?? 0,
        当前缺货码数: metric.currentStockoutCount,
        撑不到判断日码数: metric.cannotReachCutCount,
        判断日前缺货SKU天: metric.cutStockoutDays,
        最多缺货天数: metric.maxStockoutDays,
        判断日前丢单: metric.cutLostSales,
        首次缺货: metric.firstStockoutDate,
        节奏首断日: metric.rhythmStockoutDate ?? null,
        预测全期丢单: metric.lostSales,
        最晚卖到: metric.sellUntilDate,
        清空日已封顶: metric.sellUntilCapped ? '是' : '否',
        主力到仓: metric.mainArrivalDate,
        淘汰库存: metric.eliminatedLocalStock,
        淘汰在途: metric.eliminatedTransitQuantity,
      });

      styleRows.push({ ...identity, ...summary(value.metrics) });
      for (const color of value.colors) {
        colorRows.push({ ...identity, 颜色: color.color, ...summary(color.metrics) });
      }

      if (includeSimulation && snapshot.board) {
        onProgress?.({
          stage: `生成逐日库存模拟 (${sIdx + 1}/${styleViews.length})`,
          percent: Math.min(85, 45 + Math.round(((sIdx + 1) / Math.max(1, styleViews.length)) * 40)),
        });
        const groups = [
          { color: '整款', rows: value.rows, projection: value.projection },
          ...value.colors,
        ];
        for (const group of groups) {
          const chart = selectFourCountryReplenishmentChartData(
            snapshot,
            group.rows,
            value.country,
            group.projection,
          );
          await yieldToMainThread();
          for (let index = 0; index < chart.stock.length; index += 1) {
            const stock = chart.stock[index];
            const day = addV9Days(snapshot.baseDate, index);
            const dayArrivals = chart.arrivals.filter((event) => event.date === day);
            simulationRows.push({
              ...identity,
              颜色层级: group.color,
              日期: day,
              真实动销库存: stock,
              真实动销状态: chart.bands[index],
              补货节奏库存: chart.rhythmStock?.[index] ?? null,
              补货节奏状态: chart.rhythmBands?.[index] ?? null,
              模拟口径: chart.pooled ? '合并库存池（可调剂）' : '当前筛选逐SKU合计（不调剂）',
              海外在途到仓: dayArrivals
                .filter((event) => event.source === 'transit')
                .reduce((sum, event) => sum + event.quantity, 0),
              生产分货到仓: dayArrivals
                .filter((event) => event.source === 'production')
                .reduce((sum, event) => sum + event.quantity, 0),
            });
          }
        }
      }
    }
  }

  onProgress?.({ stage: '组装新品、余池与口径页签', percent: 88 });
  const selectedSkus = new Set(sortedEntries.map((entry) => entry.row.sku));
  const rawShipments =
    options.shipments ??
    (compatibleBoard
      ? snapshot.board!.newShipments.filter((row) => selectedSkus.has(row.sku))
      : []);
  const shipments = [...rawShipments].sort(compareReplenishmentRowsV10);

  const newRows = shipments.map((row) => ({
    SKU: formatDisplaySkuCode(row.sku),
    款号: formatDisplayStyleCode(row.styleCode),
    颜色: row.color,
    尺码: row.size,
    来源: row.source,
    出货日: row.shipmentDate,
    交期估算: row.estimatedDate ? '是' : '否',
    数量: row.quantity,
    工厂: row.supplier,
    状态: row.status,
    逾期: row.overdue ? '逾期出货' : '',
    ...Object.fromEntries(
      countryScope.map((country) => [`预计到仓${decisionCountryByCode(country).name}`, row.arrivals[country]]),
    ),
    快照日: snapshot.baseDate,
    结果版本: snapshot.version,
  }));

  const uniquePoolCandidates = [
    ...new Map(sortedEntries.map((entry) => [entry.row.sku, entry.row])).values(),
  ]
    .filter((row) => !row.newProduct && row.production.totalQuantity > 0)
    .sort(compareReplenishmentRowsV10);

  const poolRows = uniquePoolCandidates.map((row) => ({
    SKU: formatDisplaySkuCode(row.sku),
    款号: formatDisplayStyleCode(row.styleCode),
    颜色: row.color,
    尺码: row.size,
    池量: row.production.totalQuantity,
    ...Object.fromEntries(
      Object.entries(row.production.allocated).map(([country, quantity]) => [
        `分到${decisionCountryByCode(country as ReplenishmentV9CountryCode).name}`,
        quantity,
      ]),
    ),
    已分合计: Object.values(row.production.allocated).reduce((sum, quantity) => sum + quantity, 0),
    留池: row.production.unallocatedQuantity,
    留池原因: row.poolReason ?? '无归因',
    快照日: snapshot.baseDate,
    结果版本: snapshot.version,
  }));

  const v10Meta = resolveSnapshotV10MetaSummary(snapshot);
  const meta = [
    { 项目: '快照日', 内容: snapshot.baseDate },
    { 项目: '结果版本', 内容: snapshot.version },
    { 项目: '规则版本', 内容: snapshot.ruleVersion },
    { 项目: '轨线模式', 内容: v10Meta.isV10DualTrack ? 'V10 双轨（真实动销轨 + 补货节奏轨）' : '历史单轨兼容' },
    { 项目: '表5B出货日口径', 内容: v10Meta.shipmentAnchorNote },
    { 项目: '印尼冻结例外', 内容: FOUR_COUNTRY_INDONESIA_HOLD_NOTE },
    { 项目: '目标空缺销量兜底月数', 内容: v10Meta.filledMonthsTotal },
    { 项目: '下单日期', 内容: snapshot.orderDates.join('、') },
    { 项目: '库存轨迹终点', 内容: snapshot.endDate },
    {
      项目: '覆盖判断日',
      内容: countryScope
        .map((country) => `${decisionCountryByCode(country).name} ${fourCountryReplenishmentJudgmentDate(snapshot, country)}`)
        .join('、'),
    },
    { 项目: '国家范围', 内容: countryScope.map((country) => decisionCountryByCode(country).name).join('、') },
    { 项目: '模拟说明', 内容: '完整款/色使用合并池；部分SKU筛选使用同快照逐SKU模拟合计。余池为四国共池。' },
    { 项目: '执行说明', 内容: '人工选择填写：下单、不下单、按50%下单、自填；建议前往「补货下单」工作流创建批次并同步多维表。' },
    { 项目: '输入提示', 内容: formatWhitelistText(snapshot.issues.join('；')) },
  ];

  const sheets: Array<readonly [string, Record<string, unknown>[]]> = [
    ['版本与口径', meta],
    ['款号卡片', styleRows],
    ['颜色明细', colorRows],
    ['库存风险', risks],
    ...(includeSimulation ? ([['库存模拟', simulationRows]] as const) : []),
    ['新品待出货', newRows],
    ['生产池余量', poolRows],
    ['预测分货', batches],
    ['待确认下单清单', orders],
  ];

  onProgress?.({ stage: '写入 Excel Sheet', percent: 94 });
  for (const [name, data] of sheets) {
    const sheet = XLSX.utils.json_to_sheet(data);
    if (sheet['!ref']) sheet['!autofilter'] = { ref: sheet['!ref'] };
    sheet['!cols'] = Object.keys(data[0] ?? {}).map(() => ({ wch: 20 }));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  onProgress?.({ stage: '完成导出', percent: 100 });
  return workbook;
}

export async function exportFourCountryReplenishmentWorkbook(
  snapshot: FourCountryReplenishmentSnapshot,
  entries: readonly FourCountryReplenishmentEntry[],
  options: FourCountryReplenishmentExportOptions = {},
) {
  const XLSX = await import('xlsx');
  const workbook = await buildFourCountryReplenishmentWorkbook(snapshot, entries, options);
  XLSX.writeFile(workbook, `四国补货_${snapshot.baseDate}.xlsx`);
}
