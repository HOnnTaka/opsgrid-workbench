import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import { calculateFourCountryReplenishmentMonthlySales } from '@shared/daily-inventory-semantics';
import type { FourCountryReplenishmentBoardMetrics } from '@shared/four-country-replenishment-board';
import {
  explainFourCountryReplenishmentWideField,
  wideCountryKey,
  wideGlobalKey,
} from '@shared/four-country-replenishment-wide-fields';
import {
  REPLENISHMENT_V9_COUNTRIES,
  type FourCountryReplenishmentCountryResult,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
  type ReplenishmentV9WaterfallResult,
} from '@shared/replenishment-v9';
import {
  fourCountryReplenishmentPauseReason,
  fourCountryReplenishmentTrackLabel,
  fourCountryReplenishmentWaterfallLabel,
} from '@/pages/DailyInventory/four-country-replenishment-display-status';
import type { BreakdownItem, FormulaPopoverState } from './types';

export type FcrKpiKey =
  | 'localStock'
  | 'transitQty'
  | 'allocated'
  | 'dailySales'
  | 'coverageOrLost'
  | 'orderQuantity';

export interface FcrKpiSummarySnapshot {
  localStock: number;
  eliminatedLocal: number;
  transitQty: number;
  eliminatedTransit: number;
  allocated: number;
  unallocatedPool: number;
  realDaily: number;
  rhythmDaily?: number;
  rhythmStockoutDate: string | null;
  dailySource?: string;
  fifthLabel: string;
  fifthValue: string;
  fifthSub: string;
  orderQuantity: number;
  p0Count: number;
  nextOrderDate: string | null;
  isPaused: boolean;
  singlePriority?: 'P0必下' | '常规' | '暂停';
}

export interface FcrCountrySummaryEntry {
  cc: ReplenishmentV9CountryCode;
  metrics: FourCountryReplenishmentBoardMetrics;
  rhythmTrackInfo?: { label?: string };
  primaryWaterfall?: {
    level: ReplenishmentV9WaterfallResult['level'];
    leveledEndDate?: string;
  } | null;
}

export interface BuildFcrKpiFormulaInput {
  key: FcrKpiKey;
  kpiData: FcrKpiSummarySnapshot;
  v9Country: ReplenishmentV9CountryCode | null;
  snapshot: FourCountryReplenishmentSnapshot;
  matchedRows: readonly FourCountryReplenishmentResultRow[];
  countrySummaries: readonly FcrCountrySummaryEntry[];
  activeSummary: FcrCountrySummaryEntry | null;
  singleSkuCountryState?: FourCountryReplenishmentCountryResult;
  batchCount?: number;
}

export interface BuildFcrFallbackFormulaInput {
  key: Extract<FcrKpiKey, 'dailySales' | 'coverageOrLost' | 'orderQuantity'>;
  v9Country: ReplenishmentV9CountryCode | null;
  realDaily: number;
  shippingCoverageDays: number | null;
  fullCoverageDays: number | null;
  firstStockoutDate: string | null;
  orderQuantity: number;
  nextOrderDate: string | null;
  ruleVersion?: string;
}

const formatInt = (val: number | null | undefined): string =>
  val === null || val === undefined || !Number.isFinite(val)
    ? '—'
    : Math.round(val).toLocaleString('zh-CN');

const formatDaily = (val: number | null | undefined): string =>
  val === null || val === undefined || !Number.isFinite(val)
    ? '—'
    : val.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDays = (val: number | null | undefined): string =>
  val === null || val === undefined || !Number.isFinite(val)
    ? '—'
    : `${val >= 400 ? '≥400' : formatInt(val)}天`;

/** 从共享宽表解释器获取权威业务口径与公式文本，避免前端重复硬编码。 */
function getWideAuthority(
  fieldKey: string,
  ruleVersion?: string,
): { description?: string; formula?: string; source?: string } {
  const dummyCells: Record<string, unknown> = {
    [wideGlobalKey('Status')]: 'ready',
    ...(ruleVersion
      ? { [wideGlobalKey('RuleVersion')]: ruleVersion }
      : {}),
  };
  const exp = explainFourCountryReplenishmentWideField(dummyCells, fieldKey);
  return {
    description: exp?.description,
    formula: exp?.formula,
    source: exp?.source,
  };
}

function makeFourCountryBreakdown(
  countrySummaries: readonly FcrCountrySummaryEntry[],
  pick: (m: FourCountryReplenishmentBoardMetrics) => number,
  unit = '双',
): { items: BreakdownItem[]; totalSum: number } {
  const raw = countrySummaries.map((entry) => ({
    cc: entry.cc,
    countryName: decisionCountryByCode(entry.cc).name,
    value: pick(entry.metrics),
  }));
  const totalSum = raw.reduce((s, x) => s + x.value, 0);
  const items: BreakdownItem[] = raw.map((x) => ({
    countryCode: x.cc,
    countryName: x.countryName,
    value: x.value,
    unit,
    percentage: totalSum > 0 ? (x.value / totalSum) * 100 : 0,
  }));
  return { items, totalSum };
}

/**
 * 为四国补货 Tab 顶部 2×3 KPI 卡构造就地计算过程面板状态。
 */
export function buildFcrKpiFormula({
  key,
  kpiData,
  v9Country,
  snapshot,
  matchedRows,
  countrySummaries,
  activeSummary,
  singleSkuCountryState,
  batchCount = 0,
}: BuildFcrKpiFormulaInput): FormulaPopoverState {
  const ruleVersion = snapshot.ruleVersion;
  const countryName = v9Country ? decisionCountryByCode(v9Country).name : '四国汇总';
  const wideCountry: ReplenishmentV9CountryCode = v9Country ?? 'TH';

  if (key === 'localStock') {
    const elimNote =
      kpiData.eliminatedLocal > 0
        ? `（另含已淘汰保留 ${formatInt(kpiData.eliminatedLocal)} 双，不参与补货分货测算）`
        : '';
    if (!v9Country) {
      const { items } = makeFourCountryBreakdown(countrySummaries, (m) => m.localStock, '双');
      return {
        fieldKey: 'localStock',
        fullLabel: '本地保留 (四国汇总)',
        cardKind: 'breakdown',
        breakdownBadge: '四国聚合拆解',
        breakdownLabel: '【四国可售本地保留拆解】',
        breakdownUnit: '双',
        desc: `各站海外仓剔除淘汰 SKU 后的可售保留实物库存合计${elimNote}。`,
        breakdownItems: items,
        breakdownTotal: kpiData.localStock,
        source: '表1本地库存 × 四国补货快照',
        ruleVersion,
        isPinned: true,
      };
    }
    return {
      fieldKey: 'localStock',
      fullLabel: `${countryName} · 本地保留`,
      cardKind: 'fact',
      desc: `${countryName}站点剔除淘汰 SKU 后的海外仓可售本地库存，是逐日库销推演的期初库存起点${elimNote}。`,
      factValue: `${formatInt(kpiData.localStock)} 双`,
      source: '表1本地库存 × 四国补货快照',
      ruleVersion,
      isPinned: true,
    };
  }

  if (key === 'transitQty') {
    const elimNote =
      kpiData.eliminatedTransit > 0
        ? `；另含已淘汰在途 ${formatInt(kpiData.eliminatedTransit)} 双`
        : '';
    if (!v9Country) {
      const { items } = makeFourCountryBreakdown(
        countrySummaries,
        (m) => m.transitQuantity,
        '双',
      );
      return {
        fieldKey: 'transitQty',
        fullLabel: '海外在途 (四国汇总)',
        cardKind: 'breakdown',
        breakdownBadge: '四国聚合拆解',
        breakdownLabel: '【四国海外在途拆解】',
        breakdownUnit: '双',
        desc: `TMS 已发船在途与待发货占用数量之和（剔除淘汰码）${elimNote}。`,
        breakdownItems: items,
        breakdownTotal: kpiData.transitQty,
        source: '表2海外在途 × 四国补货快照',
        ruleVersion,
        isPinned: true,
      };
    }
    const arrivals = [...(singleSkuCountryState?.transitArrivals ?? [])]
      .filter((a) => a.quantity > 0 && Boolean(a.date))
      .sort((a, b) => a.date.localeCompare(b.date));
    const arrivalNote =
      arrivals.length > 0
        ? `；共 ${arrivals.length} 批在途，预计到仓 ${arrivals[0].date} ~ ${arrivals[arrivals.length - 1].date}`
        : '';
    return {
      fieldKey: 'transitQty',
      fullLabel: `${countryName} · 海外在途`,
      cardKind: 'fact',
      desc: `${countryName}站点已发船物流在途与待发货占用总双数${arrivalNote}${elimNote}。`,
      factValue: `${formatInt(kpiData.transitQty)} 双`,
      source: '表2海外在途 × 四国补货快照',
      ruleVersion,
      isPinned: true,
    };
  }

  if (key === 'allocated') {
    const allocAuth = getWideAuthority(
      wideCountryKey(wideCountry, 'PredictedAllocation'),
      ruleVersion,
    );
    if (!v9Country) {
      const { items } = makeFourCountryBreakdown(countrySummaries, (m) => m.allocated, '双');
      const breakdownItems: BreakdownItem[] = [
        ...items,
        ...(kpiData.unallocatedPool > 0
          ? [
              {
                countryName: '共享余池',
                countryCode: 'POOL',
                value: kpiData.unallocatedPool,
                unit: '双',
                percentage:
                  kpiData.allocated + kpiData.unallocatedPool > 0
                    ? (kpiData.unallocatedPool /
                        (kpiData.allocated + kpiData.unallocatedPool)) *
                      100
                    : 0,
              },
            ]
          : []),
      ];
      return {
        fieldKey: wideGlobalKey('UnallocatedPool'),
        fullLabel: '分到生产 (四国已分 + 共享余池)',
        cardKind: 'breakdown',
        breakdownBadge: '四国已分 + 共享余池',
        breakdownLabel: '【生产池分货与余池分布】',
        breakdownUnit: '双',
        desc:
          allocAuth.description ||
          '生产批次按四国需求 6 档瀑布与日期二分齐平分货后分到各国的数量，未分配部分留在共享余池。',
        breakdownItems,
        breakdownTotal: kpiData.allocated + kpiData.unallocatedPool,
        source: '表5A采购生产 × 四国补货分货快照',
        ruleVersion,
        isPinned: true,
      };
    }

    const wf = activeSummary?.primaryWaterfall;
    const wfText = wf
      ? `瀑布档位：${fourCountryReplenishmentWaterfallLabel(wf.level)}${wf.leveledEndDate ? `（齐平至 ${wf.leveledEndDate}）` : ''}`
      : '';
    const batchText = batchCount > 0 ? `共 ${batchCount} 批排产到仓` : '暂无排产批次分配';
    const stepsParts = [
      `${countryName}累计分得 ${formatInt(kpiData.allocated)} 双`,
      batchText,
      wfText,
      `剩余共享余池 ${formatInt(kpiData.unallocatedPool)} 双`,
    ].filter(Boolean);

    return {
      fieldKey: wideCountryKey(v9Country, 'PredictedAllocation'),
      fullLabel: `${countryName} · 分到生产`,
      cardKind: 'math',
      desc: allocAuth.description,
      formula: allocAuth.formula,
      steps: stepsParts.join(' · '),
      resultBadge: `${formatInt(kpiData.allocated)} 双`,
      source: '表5A采购生产 × 四国补货分货快照',
      ruleVersion,
      isPinned: true,
    };
  }

  if (key === 'dailySales') {
    const dailyAuth = getWideAuthority(
      wideCountryKey(wideCountry, 'RealDaily'),
      ruleVersion,
    );
    const monthlySales = calculateFourCountryReplenishmentMonthlySales(kpiData.realDaily);
    const hasRhythmDiff =
      kpiData.rhythmDaily !== undefined &&
      Math.abs(kpiData.rhythmDaily - kpiData.realDaily) > 0.05;

    if (!v9Country) {
      const countryParts = countrySummaries.map(
        (entry) =>
          `${decisionCountryByCode(entry.cc).name} ${formatDaily(entry.metrics.realDaily)}`,
      );
      const steps = [
        `${countryParts.join(' + ')} = ${formatDaily(kpiData.realDaily)} 双/天`,
        `折算月销 ${formatInt(monthlySales)} 双`,
        hasRhythmDiff && kpiData.rhythmDaily !== undefined
          ? `V10 节奏日均合计 ${formatDaily(kpiData.rhythmDaily)} 双/天`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        fieldKey: 'RealDaily',
        fullLabel: '真实日均 / 节奏日均 (四国汇总)',
        cardKind: 'math',
        desc: dailyAuth.description,
        formula: dailyAuth.formula,
        steps,
        resultBadge: hasRhythmDiff
          ? `真实 ${formatDaily(kpiData.realDaily)} / 节奏 ${formatDaily(kpiData.rhythmDaily)}`
          : `${formatDaily(kpiData.realDaily)} 双/天`,
        source: '四国补货快照（7/30/90 天加权 + V10 节奏双轨）',
        ruleVersion,
        isPinned: true,
      };
    }

    const trackLabel = singleSkuCountryState?.rhythmTrack
      ? fourCountryReplenishmentTrackLabel(singleSkuCountryState.rhythmTrack)
      : activeSummary?.rhythmTrackInfo?.label;
    const shareText =
      singleSkuCountryState && singleSkuCountryState.skuShare !== null && singleSkuCountryState.skuShare !== undefined
        ? `目标份额 ${(singleSkuCountryState.skuShare * 100).toFixed(1)}%`
        : '';

    const steps = [
      `真实日均 ${formatDaily(kpiData.realDaily)} 双/天（折算月销 ${formatInt(monthlySales)} 双）`,
      kpiData.dailySource && kpiData.dailySource !== '—'
        ? `取数依据：${kpiData.dailySource}`
        : '',
      hasRhythmDiff && kpiData.rhythmDaily !== undefined
        ? `节奏日均 ${formatDaily(kpiData.rhythmDaily)} 双/天${trackLabel ? `（${trackLabel}）` : ''}`
        : trackLabel
          ? `节奏轨：${trackLabel}`
          : '',
      shareText,
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      fieldKey: wideCountryKey(v9Country, 'RealDaily'),
      fullLabel: `${countryName} · 真实日均 / 节奏日均`,
      cardKind: 'math',
      desc: dailyAuth.description,
      formula: dailyAuth.formula,
      steps,
      resultBadge: hasRhythmDiff
        ? `真实 ${formatDaily(kpiData.realDaily)} / 节奏 ${formatDaily(kpiData.rhythmDaily)}`
        : `${formatDaily(kpiData.realDaily)} 双/天`,
      source: '四国补货快照（7/30/90 天加权 + V10 节奏双轨）',
      ruleVersion,
      isPinned: true,
    };
  }

  if (key === 'coverageOrLost') {
    if (!v9Country) {
      const { items, totalSum } = makeFourCountryBreakdown(
        countrySummaries,
        (m) => m.cutLostSales,
        '双',
      );
      const lostAuth = getWideAuthority(wideCountryKey('TH', 'LostSales'), ruleVersion);
      return {
        fieldKey: 'cutLostSales',
        fullLabel: '到仓前总丢单 (四国汇总)',
        cardKind: 'breakdown',
        breakdownBadge: '四国到仓前丢单拆解',
        breakdownLabel: '【各站判断日前缺货丢单明细】',
        breakdownUnit: '双',
        desc: `${lostAuth.description || '风险推演窗口内因库存不足无法满足的销量合计'}；此处统计各国在「生产+物流判断日」前发生的不可挽回缺货丢单（${kpiData.fifthSub}）。`,
        breakdownItems: items,
        breakdownTotal: totalSum,
        source: '四国补货逐日推演引擎',
        ruleVersion,
        isPinned: true,
      };
    }

    const shipAuth = getWideAuthority(
      wideCountryKey(v9Country, 'ShippingCoverageDays'),
      ruleVersion,
    );
    const fullAuth = getWideAuthority(
      wideCountryKey(v9Country, 'FullCoverageDays'),
      ruleVersion,
    );
    const metrics = activeSummary?.metrics;
    const risk = singleSkuCountryState?.risk;
    const thresholdText = risk
      ? `全周期 ${risk.cycleDays}天 · 发货线 ${risk.shippingLineDays}天 · 紧急线 ${risk.urgentLineDays}天`
      : '';
    const stepsParts = [
      `发货覆盖 ${formatDays(metrics?.shippingCoverageDays)}（本地 ${formatInt(kpiData.localStock)} + 在途 ${formatInt(kpiData.transitQty)}）`,
      `全供给覆盖 ${formatDays(metrics?.fullCoverageDays)}（含分到生产 ${formatInt(kpiData.allocated)}）`,
      kpiData.fifthSub,
      kpiData.rhythmStockoutDate ? `节奏首断 ${kpiData.rhythmStockoutDate}` : '',
      thresholdText,
    ].filter(Boolean);

    return {
      fieldKey: wideCountryKey(v9Country, 'FullCoverageDays'),
      fullLabel: `${countryName} · 发货覆盖 / 全供给覆盖`,
      cardKind: 'math',
      desc: `${shipAuth.description || ''} ${fullAuth.description || ''}`.trim(),
      formula: [shipAuth.formula, fullAuth.formula].filter(Boolean).join('；'),
      steps: stepsParts.join(' · '),
      resultBadge: kpiData.fifthValue,
      source: '四国补货逐日推演引擎',
      ruleVersion,
      isPinned: true,
    };
  }

  // key === 'orderQuantity'
  const orderAuth = getWideAuthority(
    wideCountryKey(wideCountry, 'OrderQuantity'),
    ruleVersion,
  );

  if (!v9Country) {
    const { items } = makeFourCountryBreakdown(countrySummaries, (m) => m.orderQuantity, '双');
    const summaryNote = [
      kpiData.p0Count > 0 ? `P0必下 ${kpiData.p0Count} 码` : '',
      kpiData.nextOrderDate ? `最早首单 ${kpiData.nextOrderDate}` : '当前窗口无需下单',
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      fieldKey: 'OrderQuantity',
      fullLabel: '建议下单总量 (四国汇总)',
      cardKind: 'breakdown',
      breakdownBadge: '四国建议下单拆解',
      breakdownLabel: `【四国净建议下单明细${summaryNote ? ` · ${summaryNote}` : ''}】`,
      breakdownUnit: '双',
      desc: orderAuth.description,
      breakdownItems: items,
      breakdownTotal: kpiData.orderQuantity,
      source: '四国补货 10/25 轮次推演引擎',
      ruleVersion,
      isPinned: true,
    };
  }

  const orderPlan = singleSkuCountryState?.orderPlan;
  let steps: string;
  if (orderPlan) {
    const roundLines =
      orderPlan.orders.length > 0
        ? orderPlan.orders
            .map(
              (o) =>
                `${o.orderDate.slice(5)}轮次: +${formatInt(o.quantity)}双（余池抵扣 ${formatInt(o.poolDeduction)}双，${o.arrivalDate.slice(5)}到仓覆盖至${o.windowEndDate.slice(5)}）`,
            )
            .join('；')
        : '当前排期窗口无建议下单轮次';
    const pauseNote =
      orderPlan.priority === '暂停' && singleSkuCountryState
        ? `暂停原因：${fourCountryReplenishmentPauseReason(singleSkuCountryState)}`
        : '';
    steps = [
      `优先级：${orderPlan.priority} · 轨：${fourCountryReplenishmentTrackLabel(singleSkuCountryState?.rhythmTrack ?? orderPlan.track)}`,
      roundLines,
      orderPlan.delayLostSales > 0 ? `顺延损失 ${formatInt(orderPlan.delayLostSales)} 双` : '',
      pauseNote,
    ]
      .filter(Boolean)
      .join(' · ');
  } else {
    const activeOrderRows = matchedRows.filter(
      (r) => r.countries[v9Country].orderPlan.orders.reduce((s, o) => s + o.quantity, 0) > 0,
    ).length;
    steps = [
      `${countryName}共 ${matchedRows.length} 个 SKU（其中建议下单 ${activeOrderRows} 码）`,
      kpiData.p0Count > 0 ? `P0必下 ${kpiData.p0Count} 码` : '',
      kpiData.isPaused ? '当前组内全部处于暂停/封存状态' : '',
      kpiData.nextOrderDate ? `首个建议下单日 ${kpiData.nextOrderDate}` : '当前窗口无需下单',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return {
    fieldKey: wideCountryKey(v9Country, 'OrderQuantity'),
    fullLabel: `${countryName} · 建议下单总量`,
    cardKind: 'math',
    desc: orderAuth.description,
    formula: orderAuth.formula,
    steps,
    resultBadge: kpiData.orderQuantity > 0 ? `+${formatInt(kpiData.orderQuantity)} 双` : '0 双',
    source: '四国补货 10/25 轮次推演引擎',
    ruleVersion,
    isPinned: true,
  };
}

/**
 * 逐日快照未就绪时的宽表摘要降级视图 KPI 公式构造器。
 */
export function buildFcrFallbackKpiFormula({
  key,
  v9Country,
  realDaily,
  shippingCoverageDays,
  fullCoverageDays,
  firstStockoutDate,
  orderQuantity,
  nextOrderDate,
  ruleVersion,
}: BuildFcrFallbackFormulaInput): FormulaPopoverState {
  const countryName = v9Country ? decisionCountryByCode(v9Country).name : '四国汇总';
  const wideCountry: ReplenishmentV9CountryCode = v9Country ?? REPLENISHMENT_V9_COUNTRIES[0];

  if (key === 'dailySales') {
    const auth = getWideAuthority(wideCountryKey(wideCountry, 'RealDaily'), ruleVersion);
    const monthly = calculateFourCountryReplenishmentMonthlySales(realDaily);
    return {
      fieldKey: wideCountryKey(wideCountry, 'RealDaily'),
      fullLabel: `${countryName} · 真实日均（宽表摘要）`,
      cardKind: 'math',
      desc: auth.description,
      formula: auth.formula,
      steps: `宽表实时读取真实日均 ${formatDaily(realDaily)} 双/天 · 折算月销 ${formatInt(monthly)} 双`,
      resultBadge: `${formatDaily(realDaily)} 双/天`,
      source: auth.source || '四国补货快照宽表',
      ruleVersion,
      missingReason: '完整逐日快照尚未挂载，当前基于宽表摘要字段展示',
      isPinned: true,
    };
  }

  if (key === 'coverageOrLost') {
    const auth = getWideAuthority(
      wideCountryKey(wideCountry, 'FullCoverageDays'),
      ruleVersion,
    );
    const displayDays = fullCoverageDays ?? shippingCoverageDays;
    return {
      fieldKey: wideCountryKey(wideCountry, 'FullCoverageDays'),
      fullLabel: `${countryName} · 覆盖天数（宽表摘要）`,
      cardKind: 'math',
      desc: auth.description,
      formula: auth.formula,
      steps: `发货覆盖 ${formatDays(shippingCoverageDays)} · 全供给覆盖 ${formatDays(fullCoverageDays)} · ${firstStockoutDate ? `首缺日 ${firstStockoutDate}` : '推演窗口暂不断货'}`,
      resultBadge: formatDays(displayDays),
      source: auth.source || '四国补货快照宽表',
      ruleVersion,
      missingReason: '完整逐日快照尚未挂载，当前基于宽表摘要字段展示',
      isPinned: true,
    };
  }

  const auth = getWideAuthority(
    wideCountryKey(wideCountry, 'OrderQuantity'),
    ruleVersion,
  );
  return {
    fieldKey: wideCountryKey(wideCountry, 'OrderQuantity'),
    fullLabel: `${countryName} · 建议下单总量（宽表摘要）`,
    cardKind: 'math',
    desc: auth.description,
    formula: auth.formula,
    steps: `${nextOrderDate ? `首个建议下单日 ${nextOrderDate}` : '当前窗口无需下单'} · 合计建议下单 ${formatInt(orderQuantity)} 双`,
    resultBadge: orderQuantity > 0 ? `+${formatInt(orderQuantity)} 双` : '0 双',
    source: auth.source || '四国补货快照宽表',
    ruleVersion,
    missingReason: '完整逐日快照尚未挂载，当前基于宽表摘要字段展示',
    isPinned: true,
  };
}
