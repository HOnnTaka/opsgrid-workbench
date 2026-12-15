import {
  nfStatic,
  tdStatic,
  tfStatic,
  translateCountryScope,
  tStatic,
} from '@/i18n';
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
    : nfStatic(Math.round(val));

const formatDaily = (val: number | null | undefined): string =>
  val === null || val === undefined || !Number.isFinite(val)
    ? '—'
    : nfStatic(val, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDays = (val: number | null | undefined): string =>
  val === null || val === undefined || !Number.isFinite(val)
    ? '—'
    : tfStatic('{val}天', '{val}d', { val: val >= 400 ? '≥400' : formatInt(val) });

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
    description: exp?.description ? tdStatic(exp.description) : undefined,
    formula: exp?.formula ? tdStatic(exp.formula) : undefined,
    source: exp?.source ? tdStatic(exp.source) : undefined,
  };
}

function makeFourCountryBreakdown(
  countrySummaries: readonly FcrCountrySummaryEntry[],
  pick: (m: FourCountryReplenishmentBoardMetrics) => number,
  unit = tStatic('双', 'prs'),
): { items: BreakdownItem[]; totalSum: number } {
  const raw = countrySummaries.map((entry) => ({
    cc: entry.cc,
    countryName: translateCountryScope(decisionCountryByCode(entry.cc).name),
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
  const countryName = v9Country
    ? translateCountryScope(decisionCountryByCode(v9Country).name)
    : tStatic('四国汇总', '4-Site Summary');
  const wideCountry: ReplenishmentV9CountryCode = v9Country ?? 'TH';
  const unitPairs = tStatic('双', 'prs');

  if (key === 'localStock') {
    const elimNote =
      kpiData.eliminatedLocal > 0
        ? tfStatic(
            '（另含已淘汰保留 {qty} 双，不参与补货分货测算）',
            ' (plus {qty} prs discontinued reserve excluded from forecast)',
            { qty: formatInt(kpiData.eliminatedLocal) },
          )
        : '';
    if (!v9Country) {
      const { items } = makeFourCountryBreakdown(countrySummaries, (m) => m.localStock, unitPairs);
      return {
        fieldKey: 'localStock',
        fullLabel: tStatic('本地保留 (四国汇总)', 'Local Reserve (4-Site Summary)'),
        cardKind: 'breakdown',
        breakdownBadge: tStatic('四国聚合拆解', '4-Site Breakdown'),
        breakdownLabel: tStatic('【四国可售本地保留拆解】', '[4-Site Sellable Local Reserve Breakdown]'),
        breakdownUnit: unitPairs,
        desc: tfStatic(
          '各站海外仓剔除淘汰 SKU 后的可售保留实物库存合计{elimNote}。',
          'Total sellable physical stock across 4 overseas warehouses excluding discontinued SKUs{elimNote}.',
          { elimNote },
        ),
        breakdownItems: items,
        breakdownTotal: kpiData.localStock,
        source: tStatic('表1本地库存 × 四国补货快照', 'T1 Local Stock x 4-Site Snapshot'),
        ruleVersion,
        isPinned: true,
      };
    }
    return {
      fieldKey: 'localStock',
      fullLabel: tfStatic('{country} · 本地保留', '{country} · Local Reserve', { country: countryName }),
      cardKind: 'fact',
      desc: tfStatic(
        '{country}站点剔除淘汰 SKU 后的海外仓可售本地库存，是逐日库销推演的期初库存起点{elimNote}。',
        '{country} sellable overseas warehouse stock (excl. discontinued SKUs), serving as Day-0 opening balance{elimNote}.',
        { country: countryName, elimNote },
      ),
      factValue: tfStatic('{qty} 双', '{qty} prs', { qty: formatInt(kpiData.localStock) }),
      source: tStatic('表1本地库存 × 四国补货快照', 'T1 Local Stock x 4-Site Snapshot'),
      ruleVersion,
      isPinned: true,
    };
  }

  if (key === 'transitQty') {
    const elimNote =
      kpiData.eliminatedTransit > 0
        ? tfStatic('；另含已淘汰在途 {qty} 双', '; plus {qty} prs discontinued in transit', { qty: formatInt(kpiData.eliminatedTransit) })
        : '';
    if (!v9Country) {
      const { items } = makeFourCountryBreakdown(
        countrySummaries,
        (m) => m.transitQuantity,
        unitPairs,
      );
      return {
        fieldKey: 'transitQty',
        fullLabel: tStatic('海外在途 (四国汇总)', 'Overseas Transit (4-Site Summary)'),
        cardKind: 'breakdown',
        breakdownBadge: tStatic('四国聚合拆解', '4-Site Breakdown'),
        breakdownLabel: tStatic('【四国海外在途拆解】', '[4-Site Overseas Transit Breakdown]'),
        breakdownUnit: unitPairs,
        desc: tfStatic(
          'TMS 已发船在途与待发货占用数量之和（剔除淘汰码）{elimNote}。',
          'Sum of TMS shipped transit & pending dispatch quantities (excl. discontinued){elimNote}.',
          { elimNote },
        ),
        breakdownItems: items,
        breakdownTotal: kpiData.transitQty,
        source: tStatic('表2海外在途 × 四国补货快照', 'T2 Overseas Transit x 4-Site Snapshot'),
        ruleVersion,
        isPinned: true,
      };
    }
    const arrivals = [...(singleSkuCountryState?.transitArrivals ?? [])]
      .filter((a) => a.quantity > 0 && Boolean(a.date))
      .sort((a, b) => a.date.localeCompare(b.date));
    const arrivalNote =
      arrivals.length > 0
        ? tfStatic(
            '；共 {count} 批在途，预计到仓 {start} ~ {end}',
            '; {count} batches in transit, ETA {start} ~ {end}',
            { count: arrivals.length, start: arrivals[0].date, end: arrivals[arrivals.length - 1].date },
          )
        : '';
    return {
      fieldKey: 'transitQty',
      fullLabel: tfStatic('{country} · 海外在途', '{country} · Overseas Transit', { country: countryName }),
      cardKind: 'fact',
      desc: tfStatic(
        '{country}站点已发船物流在途与待发货占用总双数{arrivalNote}{elimNote}。',
        '{country} total shipped transit and pending shipment quantities{arrivalNote}{elimNote}.',
        { country: countryName, arrivalNote, elimNote },
      ),
      factValue: tfStatic('{qty} 双', '{qty} prs', { qty: formatInt(kpiData.transitQty) }),
      source: tStatic('表2海外在途 × 四国补货快照', 'T2 Overseas Transit x 4-Site Snapshot'),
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
      const { items } = makeFourCountryBreakdown(countrySummaries, (m) => m.allocated, unitPairs);
      const breakdownItems: BreakdownItem[] = [
        ...items,
        ...(kpiData.unallocatedPool > 0
          ? [
              {
                countryName: tStatic('共享余池', 'Shared Pool'),
                countryCode: 'POOL',
                value: kpiData.unallocatedPool,
                unit: unitPairs,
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
        fullLabel: tStatic('分到生产 (四国已分 + 共享余池)', 'Allocated Prod (4-Site + Shared Pool)'),
        cardKind: 'breakdown',
        breakdownBadge: tStatic('四国已分 + 共享余池', '4-Site + Shared Pool'),
        breakdownLabel: tStatic('【生产池分货与余池分布】', '[Production Pool Allocation & Remainder]'),
        breakdownUnit: unitPairs,
        desc:
          allocAuth.description ||
          tStatic(
            '生产批次按四国需求 6 档瀑布与日期二分齐平分货后分到各国的数量，未分配部分留在共享余池。',
            'Production allocated via 6-tier demand waterfall and date-level equalization across 4 sites; remainder stays in Shared Pool.',
          ),
        breakdownItems,
        breakdownTotal: kpiData.allocated + kpiData.unallocatedPool,
        source: tStatic('表5A采购生产 × 四国补货分货快照', 'T5A Purchase Pool x 4-Site Allocation'),
        ruleVersion,
        isPinned: true,
      };
    }

    const wf = activeSummary?.primaryWaterfall;
    const wfText = wf
      ? tfStatic(
          '瀑布档位：{tier}{datePart}',
          'Waterfall: {tier}{datePart}',
          {
            tier: tdStatic(fourCountryReplenishmentWaterfallLabel(wf.level)),
            datePart: wf.leveledEndDate
              ? tfStatic('（齐平至 {d}）', ' (leveled to {d})', { d: wf.leveledEndDate })
              : '',
          },
        )
      : '';
    const batchText =
      batchCount > 0
        ? tfStatic('共 {count} 批排产到仓', '{count} scheduled batches', { count: batchCount })
        : tStatic('暂无排产批次分配', 'No scheduled batch allocated');
    const stepsParts = [
      tfStatic('{country}累计分得 {qty} 双', '{country} allocated {qty} prs', { country: countryName, qty: formatInt(kpiData.allocated) }),
      batchText,
      wfText,
      tfStatic('剩余共享余池 {qty} 双', 'Remaining Shared Pool {qty} prs', { qty: formatInt(kpiData.unallocatedPool) }),
    ].filter(Boolean);

    return {
      fieldKey: wideCountryKey(v9Country, 'PredictedAllocation'),
      fullLabel: tfStatic('{country} · 分到生产', '{country} · Allocated Prod', { country: countryName }),
      cardKind: 'math',
      desc: allocAuth.description,
      formula: allocAuth.formula,
      steps: stepsParts.join(' · '),
      resultBadge: tfStatic('{qty} 双', '{qty} prs', { qty: formatInt(kpiData.allocated) }),
      source: tStatic('表5A采购生产 × 四国补货分货快照', 'T5A Purchase Pool x 4-Site Allocation'),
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
          `${translateCountryScope(decisionCountryByCode(entry.cc).name)} ${formatDaily(entry.metrics.realDaily)}`,
      );
      const steps = [
        tfStatic('{parts} = {total} 双/天', '{parts} = {total} prs/d', {
          parts: countryParts.join(' + '),
          total: formatDaily(kpiData.realDaily),
        }),
        tfStatic('折算月销 {qty} 双', 'Monthly equiv. {qty} prs', { qty: formatInt(monthlySales) }),
        hasRhythmDiff && kpiData.rhythmDaily !== undefined
          ? tfStatic('V10 节奏日均合计 {val} 双/天', 'V10 Rhythm Daily Total {val} prs/d', { val: formatDaily(kpiData.rhythmDaily) })
          : '',
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        fieldKey: 'RealDaily',
        fullLabel: tStatic('真实日均 / 节奏日均 (四国汇总)', 'True Daily / Rhythm Daily (4-Site Summary)'),
        cardKind: 'math',
        desc: dailyAuth.description,
        formula: dailyAuth.formula,
        steps,
        resultBadge: hasRhythmDiff
          ? tfStatic('真实 {real} / 节奏 {rhythm}', 'True {real} / Rhythm {rhythm}', {
              real: formatDaily(kpiData.realDaily),
              rhythm: formatDaily(kpiData.rhythmDaily),
            })
          : tfStatic('{val} 双/天', '{val} prs/d', { val: formatDaily(kpiData.realDaily) }),
        source: tStatic('四国补货快照（7/30/90 天加权 + V10 节奏双轨）', '4-Site Snapshot (7/30/90D Weighted + V10 Rhythm)'),
        ruleVersion,
        isPinned: true,
      };
    }

    const trackLabel = singleSkuCountryState?.rhythmTrack
      ? tdStatic(fourCountryReplenishmentTrackLabel(singleSkuCountryState.rhythmTrack))
      : activeSummary?.rhythmTrackInfo?.label
        ? tdStatic(activeSummary.rhythmTrackInfo.label)
        : '';
    const shareText =
      singleSkuCountryState && singleSkuCountryState.skuShare !== null && singleSkuCountryState.skuShare !== undefined
        ? tfStatic('目标份额 {pct}%', 'Target Share {pct}%', { pct: (singleSkuCountryState.skuShare * 100).toFixed(1) })
        : '';

    const steps = [
      tfStatic('真实日均 {daily} 双/天（折算月销 {monthly} 双）', 'True Daily {daily} prs/d (Monthly {monthly} prs)', {
        daily: formatDaily(kpiData.realDaily),
        monthly: formatInt(monthlySales),
      }),
      kpiData.dailySource && kpiData.dailySource !== '—'
        ? tfStatic('取数依据：{src}', 'Basis: {src}', { src: tdStatic(kpiData.dailySource) })
        : '',
      hasRhythmDiff && kpiData.rhythmDaily !== undefined
        ? tfStatic('节奏日均 {val} 双/天{track}', 'Rhythm Daily {val} prs/d{track}', {
            val: formatDaily(kpiData.rhythmDaily),
            track: trackLabel ? ` (${trackLabel})` : '',
          })
        : trackLabel
          ? tfStatic('节奏轨：{track}', 'Rhythm Track: {track}', { track: trackLabel })
          : '',
      shareText,
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      fieldKey: wideCountryKey(v9Country, 'RealDaily'),
      fullLabel: tfStatic('{country} · 真实日均 / 节奏日均', '{country} · True / Rhythm Daily', { country: countryName }),
      cardKind: 'math',
      desc: dailyAuth.description,
      formula: dailyAuth.formula,
      steps,
      resultBadge: hasRhythmDiff
        ? tfStatic('真实 {real} / 节奏 {rhythm}', 'True {real} / Rhythm {rhythm}', {
            real: formatDaily(kpiData.realDaily),
            rhythm: formatDaily(kpiData.rhythmDaily),
          })
        : tfStatic('{val} 双/天', '{val} prs/d', { val: formatDaily(kpiData.realDaily) }),
      source: tStatic('四国补货快照（7/30/90 天加权 + V10 节奏双轨）', '4-Site Snapshot (7/30/90D Weighted + V10 Rhythm)'),
      ruleVersion,
      isPinned: true,
    };
  }

  if (key === 'coverageOrLost') {
    if (!v9Country) {
      const { items, totalSum } = makeFourCountryBreakdown(
        countrySummaries,
        (m) => m.cutLostSales,
        unitPairs,
      );
      const lostAuth = getWideAuthority(wideCountryKey('TH', 'LostSales'), ruleVersion);
      return {
        fieldKey: 'cutLostSales',
        fullLabel: tStatic('到仓前总丢单 (四国汇总)', 'Pre-Arrival Lost Sales (4-Site Summary)'),
        cardKind: 'breakdown',
        breakdownBadge: tStatic('四国到仓前丢单拆解', 'Pre-Arrival Lost Breakdown'),
        breakdownLabel: tStatic('【各站判断日前缺货丢单明细】', '[Site Lost Sales Before Decision Cutoff]'),
        breakdownUnit: unitPairs,
        desc: tfStatic(
          '{base}；此处统计各国在「生产+物流判断日」前发生的不可挽回缺货丢单（{sub}）。',
          '{base}; covers unrecoverable stockout lost sales before production + logistics cutoff ({sub}).',
          {
            base: lostAuth.description || tStatic('风险推演窗口内因库存不足无法满足的销量合计', 'Unmet demand within risk forecast window due to stockout'),
            sub: kpiData.fifthSub,
          },
        ),
        breakdownItems: items,
        breakdownTotal: totalSum,
        source: tStatic('四国补货逐日推演引擎', '4-Site Daily Simulation Engine'),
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
      ? tfStatic('全周期 {cycle}天 · 发货线 {ship}天 · 紧急线 {urg}天', 'Cycle {cycle}d · Ship Line {ship}d · Urgent {urg}d', {
          cycle: risk.cycleDays,
          ship: risk.shippingLineDays,
          urg: risk.urgentLineDays,
        })
      : '';
    const stepsParts = [
      tfStatic('发货覆盖 {days}（本地 {loc} + 在途 {trn}）', 'Ship Cov {days} (Local {loc} + Transit {trn})', {
        days: formatDays(metrics?.shippingCoverageDays),
        loc: formatInt(kpiData.localStock),
        trn: formatInt(kpiData.transitQty),
      }),
      tfStatic('全供给覆盖 {days}（含分到生产 {alloc}）', 'Full Cov {days} (incl. Alloc {alloc})', {
        days: formatDays(metrics?.fullCoverageDays),
        alloc: formatInt(kpiData.allocated),
      }),
      kpiData.fifthSub,
      kpiData.rhythmStockoutDate
        ? tfStatic('节奏首断 {d}', 'Rhythm Out {d}', { d: kpiData.rhythmStockoutDate })
        : '',
      thresholdText,
    ].filter(Boolean);

    return {
      fieldKey: wideCountryKey(v9Country, 'FullCoverageDays'),
      fullLabel: tfStatic('{country} · 发货覆盖 / 全供给覆盖', '{country} · Ship / Full Supply Coverage', { country: countryName }),
      cardKind: 'math',
      desc: `${shipAuth.description || ''} ${fullAuth.description || ''}`.trim(),
      formula: [shipAuth.formula, fullAuth.formula].filter(Boolean).join(tStatic('；', '; ')),
      steps: stepsParts.join(' · '),
      resultBadge: kpiData.fifthValue,
      source: tStatic('四国补货逐日推演引擎', '4-Site Daily Simulation Engine'),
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
    const { items } = makeFourCountryBreakdown(countrySummaries, (m) => m.orderQuantity, unitPairs);
    const summaryNote = [
      kpiData.p0Count > 0 ? tfStatic('P0必下 {count} 码', 'P0 Must Order {count} sizes', { count: kpiData.p0Count }) : '',
      kpiData.nextOrderDate
        ? tfStatic('最早首单 {d}', 'Earliest Order {d}', { d: kpiData.nextOrderDate })
        : tStatic('当前窗口无需下单', 'No order needed in window'),
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      fieldKey: 'OrderQuantity',
      fullLabel: tStatic('建议下单总量 (四国汇总)', 'Suggested Order Total (4-Site Summary)'),
      cardKind: 'breakdown',
      breakdownBadge: tStatic('四国建议下单拆解', '4-Site Suggested Order Breakdown'),
      breakdownLabel: tfStatic('【四国净建议下单明细{note}】', '[4-Site Net Suggested Order{note}]', {
        note: summaryNote ? ` · ${summaryNote}` : '',
      }),
      breakdownUnit: unitPairs,
      desc: orderAuth.description,
      breakdownItems: items,
      breakdownTotal: kpiData.orderQuantity,
      source: tStatic('四国补货 10/25 轮次推演引擎', '4-Site 10th/25th Ordering Engine'),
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
                tfStatic(
                  '{date}轮次: +{qty}双（余池抵扣 {pool}双，{arr}到仓覆盖至{end}）',
                  '{date} Round: +{qty} prs (Pool -{pool} prs, Arr {arr} covers -> {end})',
                  {
                    date: o.orderDate.slice(5),
                    qty: formatInt(o.quantity),
                    pool: formatInt(o.poolDeduction),
                    arr: o.arrivalDate.slice(5),
                    end: o.windowEndDate.slice(5),
                  },
                ),
            )
            .join(tStatic('；', '; '))
        : tStatic('当前排期窗口无建议下单轮次', 'No suggested order round in horizon');
    const pauseNote =
      orderPlan.priority === '暂停' && singleSkuCountryState
        ? tfStatic('暂停原因：{reason}', 'Pause Reason: {reason}', {
            reason: tdStatic(fourCountryReplenishmentPauseReason(singleSkuCountryState)),
          })
        : '';
    steps = [
      tfStatic('优先级：{prio} · 轨：{track}', 'Priority: {prio} · Track: {track}', {
        prio: tdStatic(orderPlan.priority),
        track: tdStatic(fourCountryReplenishmentTrackLabel(singleSkuCountryState?.rhythmTrack ?? orderPlan.track)),
      }),
      roundLines,
      orderPlan.delayLostSales > 0
        ? tfStatic('顺延损失 {qty} 双', 'Delay Lost {qty} prs', { qty: formatInt(orderPlan.delayLostSales) })
        : '',
      pauseNote,
    ]
      .filter(Boolean)
      .join(' · ');
  } else {
    const activeOrderRows = matchedRows.filter(
      (r) => r.countries[v9Country].orderPlan.orders.reduce((s, o) => s + o.quantity, 0) > 0,
    ).length;
    steps = [
      tfStatic('{country}共 {total} 个 SKU（其中建议下单 {active} 码）', '{country}: {total} SKUs ({active} sizes to order)', {
        country: countryName,
        total: matchedRows.length,
        active: activeOrderRows,
      }),
      kpiData.p0Count > 0 ? tfStatic('P0必下 {count} 码', 'P0 Must Order {count} sizes', { count: kpiData.p0Count }) : '',
      kpiData.isPaused ? tStatic('当前组内全部处于暂停/封存状态', 'All items paused or held') : '',
      kpiData.nextOrderDate
        ? tfStatic('首个建议下单日 {d}', 'First Suggested Order {d}', { d: kpiData.nextOrderDate })
        : tStatic('当前窗口无需下单', 'No order needed in window'),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  return {
    fieldKey: wideCountryKey(v9Country, 'OrderQuantity'),
    fullLabel: tfStatic('{country} · 建议下单总量', '{country} · Suggested Order Total', { country: countryName }),
    cardKind: 'math',
    desc: orderAuth.description,
    formula: orderAuth.formula,
    steps,
    resultBadge: kpiData.orderQuantity > 0
      ? tfStatic('+{qty} 双', '+{qty} prs', { qty: formatInt(kpiData.orderQuantity) })
      : tStatic('0 双', '0 prs'),
    source: tStatic('四国补货 10/25 轮次推演引擎', '4-Site 10th/25th Ordering Engine'),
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
  const countryName = v9Country
    ? translateCountryScope(decisionCountryByCode(v9Country).name)
    : tStatic('四国汇总', '4-Site Summary');
  const wideCountry: ReplenishmentV9CountryCode = v9Country ?? REPLENISHMENT_V9_COUNTRIES[0];
  const missingMsg = tStatic(
    '完整逐日快照尚未挂载，当前基于宽表摘要字段展示',
    'Full daily simulation snapshot unavailable; displaying wide-table summary fields',
  );
  const fallbackSource = tStatic('四国补货快照宽表', '4-Site Wide-Table Snapshot');

  if (key === 'dailySales') {
    const auth = getWideAuthority(wideCountryKey(wideCountry, 'RealDaily'), ruleVersion);
    const monthly = calculateFourCountryReplenishmentMonthlySales(realDaily);
    return {
      fieldKey: wideCountryKey(wideCountry, 'RealDaily'),
      fullLabel: tfStatic('{country} · 真实日均（宽表摘要）', '{country} · True Daily (Wide Summary)', { country: countryName }),
      cardKind: 'math',
      desc: auth.description,
      formula: auth.formula,
      steps: tfStatic(
        '宽表实时读取真实日均 {daily} 双/天 · 折算月销 {monthly} 双',
        'Wide-table true daily {daily} prs/d · Monthly equiv. {monthly} prs',
        { daily: formatDaily(realDaily), monthly: formatInt(monthly) },
      ),
      resultBadge: tfStatic('{daily} 双/天', '{daily} prs/d', { daily: formatDaily(realDaily) }),
      source: auth.source || fallbackSource,
      ruleVersion,
      missingReason: missingMsg,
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
      fullLabel: tfStatic('{country} · 覆盖天数（宽表摘要）', '{country} · Coverage Days (Wide Summary)', { country: countryName }),
      cardKind: 'math',
      desc: auth.description,
      formula: auth.formula,
      steps: tfStatic(
        '发货覆盖 {ship} · 全供给覆盖 {full} · {out}',
        'Ship Cov {ship} · Full Cov {full} · {out}',
        {
          ship: formatDays(shippingCoverageDays),
          full: formatDays(fullCoverageDays),
          out: firstStockoutDate
            ? tfStatic('首缺日 {d}', 'First Out {d}', { d: firstStockoutDate })
            : tStatic('推演窗口暂不断货', 'No stockout in window'),
        },
      ),
      resultBadge: formatDays(displayDays),
      source: auth.source || fallbackSource,
      ruleVersion,
      missingReason: missingMsg,
      isPinned: true,
    };
  }

  const auth = getWideAuthority(
    wideCountryKey(wideCountry, 'OrderQuantity'),
    ruleVersion,
  );
  return {
    fieldKey: wideCountryKey(wideCountry, 'OrderQuantity'),
    fullLabel: tfStatic('{country} · 建议下单总量（宽表摘要）', '{country} · Suggested Order (Wide Summary)', { country: countryName }),
    cardKind: 'math',
    desc: auth.description,
    formula: auth.formula,
    steps: tfStatic(
      '{datePart} · 合计建议下单 {qty} 双',
      '{datePart} · Total Suggested Order {qty} prs',
      {
        datePart: nextOrderDate
          ? tfStatic('首个建议下单日 {d}', 'First Suggested Order {d}', { d: nextOrderDate })
          : tStatic('当前窗口无需下单', 'No order needed in window'),
        qty: formatInt(orderQuantity),
      },
    ),
    resultBadge: orderQuantity > 0
      ? tfStatic('+{qty} 双', '+{qty} prs', { qty: formatInt(orderQuantity) })
      : tStatic('0 双', '0 prs'),
    source: auth.source || fallbackSource,
    ruleVersion,
    missingReason: missingMsg,
    isPinned: true,
  };
}
