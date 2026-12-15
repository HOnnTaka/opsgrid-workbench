export function wideGlobalKey(
  base: 'Status' | 'Version' | 'BaseDate' | 'RuleVersion' | 'UnallocatedPool',
) {
  return `q8${base}`;
}

export function wideCountryKey(country: string, suffix: string) {
  return `q8${country}${suffix}`;
}
import { decisionCountryByCode } from './daily-inventory-v2';
import {
  REPLENISHMENT_V10_RULE_VERSION,
  REPLENISHMENT_V9_COUNTRIES,
  REPLENISHMENT_V9_PARAMETERS,
  REPLENISHMENT_V9_RULE_VERSION,
  type FourCountryReplenishmentCountryResult,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
  type ReplenishmentV9Warning,
} from './replenishment-v9';

export type FourCountryReplenishmentWideFieldType = 'Text' | 'Number';

/** 底表「计算过程」展示口径；公式实现以 shared/daily-inventory-semantics.ts 的 v9 函数为准，文案变更须同步核对，禁止前端另写推导。 */
export type FourCountryReplenishmentWideFieldExplanation = {
  description: string;
  formula: string;
  steps: string;
  source: string;
  ruleVersion?: string;
};

const textCell = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value).trim();

const quantityText = (value: unknown): string => {
  const text = textCell(value);
  if (!text) return '—';
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
    : '—';
};

const percentText = (value: unknown): string => {
  const text = textCell(value);
  if (!text) return '';
  const number = Number(value);
  return Number.isFinite(number) ? `${(number * 100).toFixed(2)}%` : '';
};

const coverageText = (value: unknown, label: string): string => {
  const text = textCell(value);
  const number = Number(value);
  if (!text || !Number.isFinite(number)) return `${label}暂无覆盖结果`;
  return `${label} ${quantityText(value)} 天`;
};

const toFiniteNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const roundPrecision = (value: number, digits = 6): number => {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
};

const readFirstFiniteNumber = (cells: Record<string, unknown>, keys: readonly string[]): number | null => {
  for (const key of keys) {
    const num = toFiniteNumber(cells[key]);
    if (num !== null) return num;
  }
  return null;
};

const COUNTRY_STOCK_CELL_KEYS: Record<ReplenishmentV9CountryCode, { available: readonly string[]; transit: readonly string[] }> = {
  TH: { available: ['thaiAvailableStock', 'thaiAvailable'], transit: ['thaiOverseasInTransit'] },
  PH: { available: ['philippinesAvailableStock', 'philippinesAvailable'], transit: ['philippinesOverseasInTransit'] },
  ID: { available: ['idAvailableStock', 'idAvailable'], transit: ['idnOverseasInTransit', 'idOverseasInTransit'] },
  MY: { available: ['malaysiaAvailableStock', 'malaysiaAvailable'], transit: ['malaysiaOverseasInTransit'] },
};

const isAggregatedGroupCells = (cells: Record<string, unknown>, country: ReplenishmentV9CountryCode): boolean => {
  if (/\d+\s*码汇总/.test(textCell(cells.size))) return true;
  return (['Warnings', 'CurrentStockout', 'PackageStatus'] as const).some((suffix) =>
    /\(\d+(?:\/\d+)?码\)/.test(textCell(cells[wideCountryKey(country, suffix)])),
  );
};

const SHIPPING_COVERAGE_WARNINGS = ['紧急发货', '发货预警'] as const;
const FULL_COVERAGE_WARNINGS = ['紧急补货', '补货预警'] as const;

export const V9_WARNING_PRIORITY_ORDER: readonly ReplenishmentV9Warning[] = [
  ...SHIPPING_COVERAGE_WARNINGS,
  ...FULL_COVERAGE_WARNINGS,
  'SKU断货',
] as const;

const V9_WARNING_SET = new Set<string>(V9_WARNING_PRIORITY_ORDER);

function parseWideWarnings(raw: unknown): ReplenishmentV9Warning[] {
  const text = textCell(raw);
  if (!text) return [];
  const hit = new Set<ReplenishmentV9Warning>();
  for (const token of text.split(/[、,，;；]+/)) {
    const cleaned = token.trim().replace(/[（(]\d+码[）)]$/, '').trim();
    if (V9_WARNING_SET.has(cleaned)) {
      hit.add(cleaned as ReplenishmentV9Warning);
    }
  }
  return V9_WARNING_PRIORITY_ORDER.filter((warning) => hit.has(warning));
}

const riskStatusLabels: Record<string, string> = {
  READY: '正常',
  REVIEW_REQUIRED: '待复核',
  ELIMINATED: '淘汰',
  NO_SALES: '无销量',
  HOLD: '封存',
  UNCLASSIFIED: '无定位',
};

/** 宽表只保存摘要；批次、下单轮次和逐日轨迹仍由同版本四国补货快照承载。 */
const countryMetrics: Array<{
  suffix: string;
  label: string;
  type: FourCountryReplenishmentWideFieldType;
  value: (state: FourCountryReplenishmentCountryResult, row: FourCountryReplenishmentResultRow, country: ReplenishmentV9CountryCode) => unknown;
  /** 业务口径与计算公式，必须与 shared/daily-inventory-semantics.ts 的 v9 实现同步。 */
  description: string;
  formula: string;
  steps: (value: unknown, cells: Record<string, unknown>, countryName: string, country: ReplenishmentV9CountryCode) => string;
}> = [
  {
    suffix: 'RealDaily', label: '真实日均', type: 'Number', value: (state) => state.realDaily,
    description: '按近 7 / 30 / 90 天销量判定断货状态后取用的日均销量；四国补货的逐日需求 = 真实日均 × C 累计增长因子。',
    formula: '真实日均 = 0.5×90天日均 + 0.3×30天日均 + 0.2×7天日均（正常）；大促中 = 0.7×30天日均 + 0.3×7天日均；大促后回落 = 30天日均；断货时逐层重估：层 0 / 1（含同色封顶）/ 2（同色他码）/ 3（月度基准库）/ 5（低置信 90 天），层 4 未启用。',
    steps: (value, _cells, countryName) => `${countryName}当前真实日均 ${quantityText(value)} 双/天`,
  },
  {
    suffix: 'TargetShare', label: '目标份额', type: 'Number', value: (state) => state.skuShare,
    description: '该 SKU 在款号该颜色内的销量拆分比例，来源为 SKU 配比；缺失时暂停自动分货与下单。',
    formula: '目标份额 = 颜色比例 × 尺码曲线权重归一；淘汰码份额记 0；无比例或待复核时为空（不参与自动分配）。',
    steps: (value, _cells, countryName) => percentText(value)
      ? `${countryName}目标份额 ${percentText(value)}`
      : `${countryName}目标份额待确认，自动分配暂停`,
  },
  {
    suffix: 'PackageStatus', label: '原包主定性', type: 'Text', value: (state) => state.packageStatus,
    description: '原包主定性：按各国判断日（基准日 + 生产 40 天 + 该国物流天数）的覆盖情况给该 SKU 定性。',
    formula: '按 淘汰/异常 → 新品或无销量不可判 → 特殊情况 → 断货 → 断货预警 → 能卖过到仓日 依次判定。',
    steps: (value, _cells, countryName) => `${countryName}当前定性【${textCell(value) || '—'}】`,
  },
  {
    suffix: 'RiskStatus', label: '风险计算状态', type: 'Text', value: (state) => state.risk.status,
    description: '风险计算状态：决定库存风险、操作预警与自动下单是否可用。',
    formula: '按 淘汰 → 无销量 → 封存 → 配比待复核 → T0/T1/T2 定位 依次判定为 ELIMINATED / NO_SALES / HOLD / REVIEW_REQUIRED / READY；无有效定位为 UNCLASSIFIED。',
    steps: (value, _cells, countryName) => {
      const code = textCell(value);
      return `${countryName}当前风险状态【${code || '—'}${riskStatusLabels[code] ? `·${riskStatusLabels[code]}` : ''}】`;
    },
  },
  {
    suffix: 'CurrentStockout', label: '当前缺货', type: 'Text', value: (state) => state.currentStockout ? '是' : '否',
    description: 'V10 当前断货判定状态：本地库存不足或销量衰减至断货阈值时标记为缺货。',
    formula: '当前缺货 = 非淘汰且非特殊情况、且非（本地库存 <= 0 且真实日均 <= 0）时，满足 本地 <= 3 或（<= 8 且近30天均量 < 前60天均量 × 80%）；特殊情况（封存）不标记。',
    steps: (value, _cells, countryName) => {
      const text = textCell(value);
      if (!text) return `${countryName}当前缺货状态暂无结果`;
      if (text.startsWith('是')) {
        const detail = text.slice(1).trim().replace(/^[（(]|[）)]$/g, '');
        return detail ? `${countryName}当前已缺货（${detail}）` : `${countryName}当前已缺货`;
      }
      return `${countryName}当前未缺货`;
    },
  },
  {
    suffix: 'Warnings', label: '操作预警', type: 'Text', value: (state) => state.risk.warnings.join('、'),
    description: '动作类操作预警；仅 T0/T1/T2 定位生成，封存 SKU 不生成动作预警。',
    formula: `紧急发货：发货覆盖 < 紧急线（缓冲 ${REPLENISHMENT_V9_PARAMETERS.bufferDays} 天 + 安全天数）；发货预警：发货覆盖 < 发货线（全周期 − 生产 ${REPLENISHMENT_V9_PARAMETERS.productionDays} 天）；紧急补货：全供给覆盖 < 发货线；补货预警：全供给覆盖 < 全周期；SKU断货：首次缺货在 30 天内。全周期 = 生产 40 天 + 物流（泰/菲 ${REPLENISHMENT_V9_PARAMETERS.logisticsDays.TH} 天、印尼/马来 ${REPLENISHMENT_V9_PARAMETERS.logisticsDays.ID} 天）+ 缓冲 ${REPLENISHMENT_V9_PARAMETERS.bufferDays} 天 + 安全天数（按国家与 T0/T1/T2 定位取值）。`,
    steps: (value, _cells, countryName) => {
      const text = textCell(value);
      return text ? `${countryName}当前预警【${text}】` : `${countryName}当前无动作预警`;
    },
  },
  {
    suffix: 'FirstStockoutDate', label: '首次缺货日', type: 'Text', value: (state) => state.risk.firstStockoutDate,
    description: '风险推演窗口内第一次出现损失销量的日期。',
    formula: '首次缺货日 = 从基准日逐日推演「到仓加货 → 扣减需求（真实日均 × 增长曲线）」，首个 需求 > 可用库存 的日期。',
    steps: (value, _cells, countryName) => {
      const text = textCell(value);
      return text ? `${countryName}首次缺货日 ${text}` : `${countryName}推演窗口内不会断货`;
    },
  },
  {
    suffix: 'StockoutDays', label: '缺货天数', type: 'Number', value: (state) => state.risk.stockoutDays,
    description: '风险推演窗口内发生损失销量的天数合计。',
    formula: '缺货天数 = 推演窗口内 损失销量 > 0 的天数。',
    steps: (value, cells, countryName, country) => {
      if (isAggregatedGroupCells(cells, country) && toFiniteNumber(value) !== null) {
        const firstDate = textCell(cells[wideCountryKey(country, 'FirstStockoutDate')]);
        return `${countryName}组内单码最长缺货 ${quantityText(value)} 天${firstDate ? `（最早缺货日 ${firstDate}）` : ''}`;
      }
      return `${countryName}当前缺货 ${quantityText(value)} 天`;
    },
  },
  {
    suffix: 'LostSales', label: '损失销量', type: 'Number', value: (state) => state.risk.lostSales,
    description: '风险推演窗口内因缺货无法满足的销量合计。',
    formula: '损失销量 = Σ max(0, 当日需求 − 当日可用库存)，当日需求 = 真实日均 × 增长曲线。',
    steps: (value, _cells, countryName) => `${countryName}当前损失销量 ${quantityText(value)} 双`,
  },
  {
    suffix: 'ShippingCoverageDays', label: '发货覆盖天数', type: 'Number', value: (state) => state.risk.shippingCoverageDays,
    description: '只计入当前本地库存与在途（含已发货与按名义周期估算到仓的计划发货）时的可支撑天数。',
    formula: '发货覆盖天数 = 本地库存 + 在途（已发货 + 计划发货按名义周期估算到仓），按「真实日均 × 增长曲线」逐日推演到断货前的天数（上限 400 天）。',
    steps: (value, cells, countryName, country) => {
      if (toFiniteNumber(value) !== null && isAggregatedGroupCells(cells, country)) {
        const realDaily = toFiniteNumber(cells[wideCountryKey(country, 'RealDaily')]);
        const avail = readFirstFiniteNumber(cells, COUNTRY_STOCK_CELL_KEYS[country].available);
        const transit = readFirstFiniteNumber(cells, COUNTRY_STOCK_CELL_KEYS[country].transit);
        if (realDaily !== null && realDaily > 0 && (avail !== null || transit !== null)) {
          return `${countryName}组内等效发货覆盖 ${quantityText(value)} 天（(本地 ${quantityText(avail ?? 0)} + 在途 ${quantityText(transit ?? 0)}) ÷ 真实日均 ${quantityText(realDaily)}）`;
        }
      }
      return coverageText(value, `${countryName}当前发货覆盖`);
    },
  },
  {
    suffix: 'FullCoverageDays', label: '全供给覆盖天数', type: 'Number', value: (state) => state.risk.fullCoverageDays,
    description: '计入当前库存、全部在途与预测分货后的可支撑天数。',
    formula: '全供给覆盖天数 = 本地库存 + 全部在途 + 预测分货，按「真实日均 × 增长曲线」逐日推演到断货前的天数（上限 400 天）。',
    steps: (value, cells, countryName, country) => {
      if (toFiniteNumber(value) !== null && isAggregatedGroupCells(cells, country)) {
        const realDaily = toFiniteNumber(cells[wideCountryKey(country, 'RealDaily')]);
        const avail = readFirstFiniteNumber(cells, COUNTRY_STOCK_CELL_KEYS[country].available);
        const transit = readFirstFiniteNumber(cells, COUNTRY_STOCK_CELL_KEYS[country].transit);
        const alloc = toFiniteNumber(cells[wideCountryKey(country, 'PredictedAllocation')]);
        if (realDaily !== null && realDaily > 0 && (avail !== null || transit !== null)) {
          return `${countryName}组内等效全供给覆盖 ${quantityText(value)} 天（(本地 ${quantityText(avail ?? 0)} + 在途 ${quantityText(transit ?? 0)} + 预测分货 ${quantityText(alloc ?? 0)}) ÷ 真实日均 ${quantityText(realDaily)}）`;
        }
      }
      return coverageText(value, `${countryName}当前全供给覆盖`);
    },
  },
  {
    suffix: 'PredictedAllocation', label: '预测分货', type: 'Number', value: (_state, row, country) => row.production.allocated[country],
    description: '生产批次按四国需求 6 档瀑布与日期二分齐平分货后分到本国的数量；共享余池不计入任何国家。',
    formula: '预测分货 = 可分配量 >= 四国全周期缺口时按全周期缺口分；不足时构建逐日累计缺口 CDF 并二分最大齐平截止日 X，余量按未满国 nextDay(X) 日需求加权微推与最大余数取整，按实际覆盖反推 6 档瀑布 [90, 60, 50, 40, 30, 20]（<20 标 BELOW_20）；批次余量滚入下一批，最终留在共享余池。',
    steps: (value, cells, countryName) => {
      const pool = textCell(cells[wideGlobalKey('UnallocatedPool')]);
      return `${countryName}当前分到 ${quantityText(value)} 双${pool ? `；最终共享余池 ${quantityText(pool)} 双` : ''}`;
    },
  },
  {
    suffix: 'OrderQuantity', label: '建议下单总量', type: 'Number', value: (state) => state.orderPlan.orders.reduce((sum, order) => sum + order.quantity, 0),
    description: '按下单轮次（每月 10 / 25 日，25 日起含 25 日滚入次月两轮）推演得到的建议下单量合计（已扣共享余池抵扣）。',
    formula: '建议下单总量 = Σ 各轮次建议量；每轮建议量 = 取整(max(0, 到仓次日窗口缺口))（V9 按半偶取整至 20 倍数，V10 单国保留非负整数），缺口 = 到仓次日至覆盖末日需求(dd > A) − 到仓日末库存 stA − 后续其他到仓；共享余池按首轮建议量降序依国抵扣。',
    steps: (value, cells, countryName, country) => {
      const nextDate = textCell(cells[wideCountryKey(country, 'NextOrderDate')]);
      return `${countryName}建议下单总量 ${quantityText(value)} 双${nextDate ? `，首个建议下单日 ${nextDate}` : '，当前无建议下单轮次'}`;
    },
  },
  {
    suffix: 'NextOrderDate', label: '首个建议下单日', type: 'Text', value: (state) => state.orderPlan.orders.find((order) => order.quantity > 0)?.orderDate ?? null,
    description: '第一个建议量大于 0 的下单轮次日期（下单轮次为当期剩余的 10 / 25 日，最多两轮）。',
    formula: '首个建议下单日 = 各下单轮次中首个建议量 > 0 的 orderDate。',
    steps: (value, _cells, countryName) => {
      const text = textCell(value);
      return text ? `${countryName}首个建议下单日 ${text}` : `${countryName}当前无建议下单轮次`;
    },
  },
  {
    suffix: 'InputIssues', label: '输入提示', type: 'Text', value: (state) => state.issues.join('；'),
    description: '计算该 SKU 时使用的兜底或待核实输入提示；提示不影响已算结果，但需人工核实。',
    formula: '汇总输入侧异常：计划发货按名义周期、在途缺日期或日期已过、历史月销量缺失、配比复核原因等。',
    steps: (value, _cells, countryName) => {
      const text = textCell(value);
      return text ? `${countryName}输入提示：${text}` : `${countryName}当前无输入提示`;
    },
  },
];

export const FOUR_COUNTRY_REPLENISHMENT_WIDE_FIELDS: ReadonlyArray<{
  key: string; label: string; group: string; type: FourCountryReplenishmentWideFieldType;
}> = [
  { key: wideGlobalKey('Status'), label: '四国补货计算状态', group: '汇总数据', type: 'Text' },
  { key: wideGlobalKey('Version'), label: '四国补货结果版本', group: '汇总数据', type: 'Text' },
  { key: wideGlobalKey('BaseDate'), label: '四国补货库存基准日', group: '汇总数据', type: 'Text' },
  { key: wideGlobalKey('RuleVersion'), label: '四国补货规则版本', group: '汇总数据', type: 'Text' },
  { key: wideGlobalKey('UnallocatedPool'), label: '四国补货共享余池', group: '汇总数据', type: 'Number' },
  ...REPLENISHMENT_V9_COUNTRIES.flatMap((country) => countryMetrics.map((metric) => ({
    key: wideCountryKey(country, metric.suffix), label: `四国补货${decisionCountryByCode(country).name}${metric.label}`,
    group: decisionCountryByCode(country).name, type: metric.type,
  }))),
];

const countryShortNames: Record<ReplenishmentV9CountryCode, string> = {
  TH: '泰',
  PH: '菲',
  ID: '印尼',
  MY: '马',
};

const globalWideFieldExplanations: Record<
  string,
  (cells: Record<string, unknown>) => { description: string; formula: string; steps: string }
> = {
  [wideGlobalKey('Status')]: (cells) => {
    const status = textCell(cells[wideGlobalKey('Status')]);
    return {
      description: '四国补货快照的计算状态；只有 ready 的快照允许写回宽表并展示。',
      formula: '计算状态 = 快照管道执行结果（ready / failed），整行随同版本快照写入。',
      steps: `当前计算状态【${status || '—'}】${status === 'failed' ? '，本行四国补货字段不可用' : ''}`,
    };
  },
  [wideGlobalKey('Version')]: (cells) => ({
    description: '四国补货结果版本号；同批次 SKU 共享同一版本，消费端按版本对齐分货与下单结果。',
    formula: '结果版本 = 快照生成时写入的版本标识；不同版本的分货与下单结果不得混用。',
    steps: `当前结果版本 ${textCell(cells[wideGlobalKey('Version')]) || '—'}`,
  }),
  [wideGlobalKey('BaseDate')]: (cells) => ({
    description: '快照库存基准日；本地库存、在途到仓与逐日推演均从该日起算。',
    formula: '库存基准日 = 本次快照生成时的业务基准日。',
    steps: `当前库存基准日 ${textCell(cells[wideGlobalKey('BaseDate')]) || '—'}`,
  }),
  [wideGlobalKey('RuleVersion')]: (cells) => ({
    description: '四国补货规则版本：由 V10 规则包版本（兼容历史 V9）、增长曲线规则版本、计算实现版本三段拼接，任一段变更即整体推进。',
    formula: `规则版本 = V10 规则包版本 : 增长曲线规则版本 : 计算实现版本（V10 规则包当前为 ${REPLENISHMENT_V10_RULE_VERSION}，历史 V9 兼容段为 ${REPLENISHMENT_V9_RULE_VERSION}）。`,
    steps: `当前规则版本 ${textCell(cells[wideGlobalKey('RuleVersion')]) || '—'}`,
  }),
  [wideGlobalKey('UnallocatedPool')]: (cells) => {
    const pool = cells[wideGlobalKey('UnallocatedPool')];
    const ready = textCell(cells[wideGlobalKey('Status')]) === 'ready';
    const allocations = REPLENISHMENT_V9_COUNTRIES.map((country) => cells[wideCountryKey(country, 'PredictedAllocation')]);
    const complete = allocations.every((value) => textCell(value) !== '' && Number.isFinite(Number(value)));
    const breakdown = REPLENISHMENT_V9_COUNTRIES.map((country, index) =>
      `${countryShortNames[country]}(${quantityText(allocations[index])})`).join(' + ');
    const allocated = allocations.reduce<number>((sum, value) => sum + Number(value), 0);
    return {
      description: '生产池完成四国分货后剩余、尚未分配给任何国家的数量。',
      formula: '共享余池 = 生产池总量 − 四国预测分货合计。',
      steps: ready && complete
        ? `四国已分 ${breakdown} = ${quantityText(allocated)} 双，共享余池 ${quantityText(pool)} 双`
        : `当前共享余池 ${quantityText(pool)} 双`,
    };
  },
};

const wideFieldKeys = new Set(FOUR_COUNTRY_REPLENISHMENT_WIDE_FIELDS.map((field) => field.key));

/** 四国补货宽表字段的计算过程解释；键不属于宽表时返回 undefined，由调用方回退。 */
export function explainFourCountryReplenishmentWideField(
  cells: Record<string, unknown>,
  key: string,
): FourCountryReplenishmentWideFieldExplanation | undefined {
  if (!wideFieldKeys.has(key)) return undefined;
  const ruleVersion = textCell(cells[wideGlobalKey('RuleVersion')]) || undefined;
  const status = textCell(cells[wideGlobalKey('Status')]);
  const source = '四国补货快照宽表（q8 字段，同快照版本）';
  const globalExplanation = globalWideFieldExplanations[key];
  if (globalExplanation) return { ...globalExplanation(cells), source, ruleVersion };
  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    const countryName = decisionCountryByCode(country).name;
    for (const metric of countryMetrics) {
      if (key !== wideCountryKey(country, metric.suffix)) continue;
      return {
        description: metric.description,
        formula: metric.formula,
        steps: status !== 'ready'
          ? `${countryName}四国补货快照未就绪或缺少计算状态（${status || '无状态'}），该字段暂无结果`
          : metric.steps(cells[key], cells, countryName, country),
        source,
        ruleVersion,
      };
    }
  }
  return undefined;
}

export function projectFourCountryReplenishmentWideCells(snapshot: FourCountryReplenishmentSnapshot, row?: FourCountryReplenishmentResultRow): Record<string, unknown> {
  const cells: Record<string, unknown> = Object.fromEntries(FOUR_COUNTRY_REPLENISHMENT_WIDE_FIELDS.map(({ key }) => [key, null]));
  Object.assign(cells, { q8Status: snapshot.status, q8Version: snapshot.version,
    q8BaseDate: snapshot.baseDate, q8RuleVersion: snapshot.ruleVersion });
  if (snapshot.status !== 'ready' || !row) return cells;
  cells.q8UnallocatedPool = row.production.unallocatedQuantity;
  for (const country of REPLENISHMENT_V9_COUNTRIES) for (const metric of countryMetrics) {
    cells[wideCountryKey(country, metric.suffix)] = metric.value(row.countries[country], row, country);
  }
  return cells;
}

function sumProductionQuantities(values: readonly unknown[]): number | null {
  if (values.some((value) => {
    if (typeof value !== 'number' && typeof value !== 'string') return true;
    if (typeof value === 'string' && !value.trim()) return true;
    return !Number.isFinite(Number(value)) || Number(value) < 0;
  })) return null;
  return values.reduce<number>((total, value) => total + Number(value), 0);
}

export function readFourCountryProductionAllocation(cells: Record<string, unknown>, country?: ReplenishmentV9CountryCode): number | null {
  if (cells[wideGlobalKey('Status')] !== 'ready') return null;
  return sumProductionQuantities((country ? [country] : REPLENISHMENT_V9_COUNTRIES).map((code) => cells[wideCountryKey(code, 'PredictedAllocation')]));
}

export function readFourCountryUnallocatedPool(cells: Record<string, unknown>): number | null {
  if (cells[wideGlobalKey('Status')] !== 'ready') return null;
  return sumProductionQuantities([cells[wideGlobalKey('UnallocatedPool')]]);
}

export function summarizeFourCountryProductionAllocation(rows: readonly Record<string, unknown>[], expectedVersion?: string): {
  countries: Record<ReplenishmentV9CountryCode, number | null>; total: number | null; unallocated: number | null;
} {
  const versionKey = wideGlobalKey('Version');
  const version = rows[0]?.[versionKey];
  const ready = typeof version === 'string' && Boolean(version.trim()) && (expectedVersion === undefined || version === expectedVersion) && rows.every((cells) =>
    cells[wideGlobalKey('Status')] === 'ready' && cells[versionKey] === version);
  const countries = Object.fromEntries(REPLENISHMENT_V9_COUNTRIES.map((country) => [country,
    ready ? sumProductionQuantities(rows.map((cells) => readFourCountryProductionAllocation(cells, country))) : null,
  ])) as Record<ReplenishmentV9CountryCode, number | null>;
  return {
    countries,
    total: ready ? sumProductionQuantities(Object.values(countries)) : null,
    unallocated: ready ? sumProductionQuantities(rows.map((cells) => cells[wideGlobalKey('UnallocatedPool')])) : null,
  };
}

/** 数字字段的空字符串按无值写入，避免飞书 Number 字段转换失败；0 与非法文本保持原样。 */
function numberCellValue(value: unknown): unknown {
  if (typeof value === 'string' && !value.trim()) return null;
  return value ?? null;
}

export function fourCountryReplenishmentWideCellsToBitableFields(
  cells: Record<string, unknown>,
  fieldNames?: Set<string> | Map<string, unknown> | Record<string, string>,
): Record<string, unknown> {
  return Object.fromEntries(FOUR_COUNTRY_REPLENISHMENT_WIDE_FIELDS.map(({ key, label, type }) => {
    const targetLabel =
      fieldNames &&
      typeof (fieldNames as Set<string> | Map<string, unknown>).has !== 'function' &&
      typeof fieldNames === 'object'
        ? ((fieldNames as Record<string, string>)[label] ?? label)
        : label;
    return [targetLabel, type === 'Number' ? numberCellValue(cells[key]) : (cells[key] ?? null)];
  }));
}

export interface ScopeInventoryDisplayLabels {
  isSummary: boolean;
  isVietnam: boolean;
  productionLabel: string;
  totalInventoryLabel: string;
  skuTransitProductionHeader: string;
  skuTransitProductionHeaderTitle: string;
  totalInventoryHeaderTitle: string;
}

export function resolveScopeInventoryDisplayLabels(countryScope?: string): ScopeInventoryDisplayLabels {
  const isSummary = !countryScope || countryScope === 'summary';
  const isVietnam = countryScope === 'vietnam';
  return {
    isSummary,
    isVietnam,
    productionLabel: isSummary ? '采购生产' : '分到生产',
    totalInventoryLabel: isSummary ? '全链总库存' : '站点总库存',
    skuTransitProductionHeader: isSummary ? '海外在途/采购生产' : '海外在途/分到生产',
    skuTransitProductionHeaderTitle: isSummary
      ? '海外在途 / 采购生产（全池总量 = 四国已分 + 共享余池），与可用库存三项相加等于总库存'
      : isVietnam
        ? '海外在途 / 分到生产（越南站点暂不参与四国生产池分配）'
        : '海外在途 / 同快照四国补货分到生产数量（双），与可用库存三项相加等于站点总库存；不含共享余池',
    totalInventoryHeaderTitle: isSummary
      ? '全链总库存 = 可用库存 + 海外在途 + 采购生产（全池，含共享余池）'
      : isVietnam
        ? '站点总库存 = 可用库存 + 海外在途（越南暂不参与四国生产池分配）'
        : '站点总库存 = 可用库存 + 海外在途 + 分到生产（不含共享余池）',
  };
}

export function formatSpuProductionMetric({
  countryScope,
  productionInTransit,
  poolProductionInTransit,
  unallocatedPool,
  countryLabel,
  isReady = true,
}: {
  countryScope?: string;
  productionInTransit: number;
  poolProductionInTransit?: number;
  unallocatedPool?: number;
  countryLabel?: string;
  isReady?: boolean;
}): { label: string; tooltip: string; displayValue: string; isUnavailable: boolean; poolHint?: string } {
  const isCountry = Boolean(countryScope && countryScope !== 'summary');
  const isVietnam = countryScope === 'vietnam';
  const label = isCountry ? '分到生产' : '采购生产';
  const resolvedCountryLabel = countryLabel || '当前国家';
  const format = (n: number) => n.toLocaleString('zh-CN');

  if (isVietnam) {
    let tooltip = '越南站点暂不参与四国生产池分配（生产库存按 0 计）';
    if (poolProductionInTransit !== undefined && poolProductionInTransit > 0) {
      tooltip += ` · 四国采购生产池: ${format(poolProductionInTransit)} 件`;
    }
    return {
      label,
      tooltip,
      displayValue: '—',
      isUnavailable: true,
    };
  }

  if (isCountry && !isReady) {
    let tooltip = `${resolvedCountryLabel}分到生产: —（四国补货快照未就绪）`;
    if (poolProductionInTransit !== undefined && poolProductionInTransit > 0) {
      tooltip += ` · 全池采购生产: ${format(poolProductionInTransit)} 件`;
    }
    return {
      label,
      tooltip,
      displayValue: '—',
      isUnavailable: true,
    };
  }

  const poolHint =
    isReady && unallocatedPool !== undefined && unallocatedPool > 0
      ? `余池 ${format(unallocatedPool)}`
      : undefined;

  if (isCountry) {
    let tooltip = `${resolvedCountryLabel}分到生产: ${format(productionInTransit)} 件`;
    if (poolProductionInTransit !== undefined && poolProductionInTransit > 0) {
      tooltip += ` · 全池采购生产: ${format(poolProductionInTransit)} 件`;
      if (isReady && unallocatedPool !== undefined && unallocatedPool > 0) {
        tooltip += ` (共享余池: ${format(unallocatedPool)} 件)`;
      }
    }
    return { label, tooltip, displayValue: format(productionInTransit), isUnavailable: false, poolHint };
  }

  let tooltip = `采购生产 (全池总量): ${format(productionInTransit)} 件`;
  if (isReady && unallocatedPool !== undefined && unallocatedPool > 0) {
    tooltip += ` (含共享余池: ${format(unallocatedPool)} 件)`;
  }
  return { label, tooltip, displayValue: format(productionInTransit), isUnavailable: false, poolHint };
}

export type V9DecisionScope =
  | 'summary'
  | 'thai'
  | 'philippines'
  | 'indonesia'
  | 'malaysia'
  | 'vietnam';

export type V9CellDecision = {
  supported: boolean;
  ready: boolean;
  orderQuantity: number;
  primaryStatus: string;
  shortStatus: string;
  statusRank: number;
  warnings: string[];
  packageStatus: string;
  riskStatus: string;
  currentStockout: boolean;
  firstStockoutDate: string;
  nextOrderDate: string;
  realDaily: number;
  shippingCoverageDays: number | null;
  fullCoverageDays: number | null;
  predictedAllocation: number;
  unallocatedPool: number;
};

const SCOPE_TO_V9_COUNTRY: Partial<Record<V9DecisionScope, ReplenishmentV9CountryCode>> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
};

const RISK_STATUS_PRIORITY: Record<string, number> = {
  REVIEW_REQUIRED: 6,
  READY: 5,
  HOLD: 4,
  NO_SALES: 3,
  UNCLASSIFIED: 2,
  ELIMINATED: 1,
};

const DOWNGRADED_STATUS_PRIORITY: Record<string, number> = {
  HOLD: 4,
  NO_SALES: 3,
  UNCLASSIFIED: 2,
  ELIMINATED: 1,
};

const isIsoDateText = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());

const firstNonEmptyText = (rows: readonly Record<string, unknown>[], key: string): string => {
  for (const row of rows) {
    const val = textCell(row[key]);
    if (val) return val;
  }
  return '';
};

const sumFiniteCellNumbers = (
  rows: readonly Record<string, unknown>[],
  key: string,
  digits = 4,
): number | '' => {
  let sum = 0;
  let hasFinite = false;
  for (const row of rows) {
    const num = toFiniteNumber(row[key]);
    if (num !== null) {
      sum += num;
      hasFinite = true;
    }
  }
  return hasFinite ? roundPrecision(sum, digits) : '';
};

const pickEarliestIsoDate = (dates: readonly unknown[]): string => {
  const valid = dates
    .map((value) => textCell(value))
    .filter((text) => isIsoDateText(text))
    .sort();
  return valid[0] ?? '';
};

const aggregateCountryPackageStatus = (
  active: readonly Record<string, unknown>[],
  totalCountryRows: number,
  country: ReplenishmentV9CountryCode,
): string => {
  if (active.length === 0) return '淘汰/异常';
  const pkgKey = wideCountryKey(country, 'PackageStatus');
  let stockoutCount = 0;
  let warningCount = 0;
  let canSellCount = 0;
  let holdCount = 0;
  let noSalesCount = 0;
  let fallback = '';
  for (const row of active) {
    const status = textCell(row[pkgKey]);
    if (!status) continue;
    if (!fallback) fallback = status;
    if (status === '断货' || status.startsWith('断货 (')) stockoutCount += 1;
    else if (status === '断货预警' || status.startsWith('断货预警 (')) warningCount += 1;
    else if (status === '能卖过到仓日') canSellCount += 1;
    else if (status === '特殊情况') holdCount += 1;
    else if (status === '新品或无销量不可判') noSalesCount += 1;
  }
  if (stockoutCount > 0) {
    return totalCountryRows === 1 ? '断货' : `断货 (${stockoutCount}/${active.length}码)`;
  }
  if (warningCount > 0) {
    return totalCountryRows === 1 ? '断货预警' : `断货预警 (${warningCount}/${active.length}码)`;
  }
  if (canSellCount > 0) return '能卖过到仓日';
  if (holdCount > 0) return '特殊情况';
  if (noSalesCount > 0) return '新品或无销量不可判';
  return fallback;
};

const computeAggregatedCoverage = (
  active: readonly Record<string, unknown>[],
  totalCountryRows: number,
  country: ReplenishmentV9CountryCode,
  totalRealDaily: number,
  includeAllocation: boolean,
): number | '' => {
  if (active.length === 0) return '';
  const suffix = includeAllocation ? 'FullCoverageDays' : 'ShippingCoverageDays';
  const covKey = wideCountryKey(country, suffix);
  if (totalCountryRows === 1) {
    return toFiniteNumber(active[0][covKey]) ?? '';
  }

  if (totalRealDaily > 0) {
    const stockKeys = COUNTRY_STOCK_CELL_KEYS[country];
    let hasStockFields = false;
    let totalStock = 0;
    for (const row of active) {
      const avail = readFirstFiniteNumber(row, stockKeys.available);
      const transit = readFirstFiniteNumber(row, stockKeys.transit);
      if (avail !== null || transit !== null) {
        hasStockFields = true;
        totalStock += (avail ?? 0) + (transit ?? 0);
      }
      if (includeAllocation) {
        const alloc = toFiniteNumber(row[wideCountryKey(country, 'PredictedAllocation')]);
        if (alloc !== null) totalStock += alloc;
      }
    }
    if (hasStockFields) {
      return Math.min(400, roundPrecision(totalStock / totalRealDaily, 1));
    }

    const dailyKey = wideCountryKey(country, 'RealDaily');
    let weightedSum = 0;
    let weightTotal = 0;
    for (const row of active) {
      const daily = toFiniteNumber(row[dailyKey]) ?? 0;
      const cov = toFiniteNumber(row[covKey]);
      if (daily > 0 && cov !== null) {
        weightedSum += daily * cov;
        weightTotal += daily;
      }
    }
    if (weightTotal > 0) {
      return Math.min(400, roundPrecision(weightedSum / weightTotal, 1));
    }
  }

  const finiteValues = active
    .map((row) => toFiniteNumber(row[covKey]))
    .filter((value): value is number => value !== null);
  return finiteValues.length > 0 ? Math.min(...finiteValues) : '';
};

const COUNTRY_WIDE_SUFFIXES = countryMetrics.map((metric) => metric.suffix);

/** 将一组 SKU 的 65 个四国补货宽表字段聚合成款级/色级合成宽表字段。 */
export function aggregateFourCountryReplenishmentWideCells(
  rowCellsList: ReadonlyArray<Record<string, unknown>>,
): Record<string, string | number> {
  if (!Array.isArray(rowCellsList) || rowCellsList.length === 0) return {};
  const rows = rowCellsList.filter((item): item is Record<string, unknown> =>
    Boolean(item && typeof item === 'object'),
  );
  if (rows.length === 0) return {};

  const hasAnyWideKey = rows.some((row) =>
    Object.keys(row).some((key) => wideFieldKeys.has(key)),
  );
  if (!hasAnyWideKey) return {};

  const statusKey = wideGlobalKey('Status');
  const versionKey = wideGlobalKey('Version');
  const baseDateKey = wideGlobalKey('BaseDate');
  const ruleVersionKey = wideGlobalKey('RuleVersion');
  const poolKey = wideGlobalKey('UnallocatedPool');

  const readyRows = rows.filter((row) => textCell(row[statusKey]) === 'ready');
  const result: Record<string, string | number> = {};

  if (readyRows.length === 0) {
    const hasFailed = rows.some((row) => textCell(row[statusKey]) === 'failed');
    result[statusKey] = hasFailed ? 'failed' : (firstNonEmptyText(rows, statusKey) || '—');
    result[versionKey] = firstNonEmptyText(rows, versionKey);
    result[baseDateKey] = firstNonEmptyText(rows, baseDateKey);
    result[ruleVersionKey] = firstNonEmptyText(rows, ruleVersionKey);
    result[poolKey] = '';
    for (const country of REPLENISHMENT_V9_COUNTRIES) {
      for (const suffix of COUNTRY_WIDE_SUFFIXES) {
        result[wideCountryKey(country, suffix)] = '';
      }
    }
    return result;
  }

  result[statusKey] = 'ready';
  result[versionKey] = firstNonEmptyText(readyRows, versionKey);
  result[baseDateKey] = firstNonEmptyText(readyRows, baseDateKey);
  result[ruleVersionKey] = firstNonEmptyText(readyRows, ruleVersionKey);
  result[poolKey] = sumFiniteCellNumbers(readyRows, poolKey, 4);

  for (const country of REPLENISHMENT_V9_COUNTRIES) {
    const countryRows = readyRows.filter((row) =>
      COUNTRY_WIDE_SUFFIXES.some((suffix) => {
        const val = row[wideCountryKey(country, suffix)];
        return val !== null && val !== undefined && textCell(val) !== '';
      }),
    );

    if (countryRows.length === 0) {
      for (const suffix of COUNTRY_WIDE_SUFFIXES) {
        result[wideCountryKey(country, suffix)] = '';
      }
      continue;
    }

    const riskKey = wideCountryKey(country, 'RiskStatus');
    const active = countryRows.filter((row) => textCell(row[riskKey]) !== 'ELIMINATED');

    const realDailyVal = active.length === 0
      ? 0
      : sumFiniteCellNumbers(active, wideCountryKey(country, 'RealDaily'), 6);
    result[wideCountryKey(country, 'RealDaily')] = realDailyVal;

    result[wideCountryKey(country, 'TargetShare')] = active.length === 0
      ? sumFiniteCellNumbers(countryRows, wideCountryKey(country, 'TargetShare'), 6)
      : sumFiniteCellNumbers(active, wideCountryKey(country, 'TargetShare'), 6);

    let bestRiskStatus = '';
    let bestRiskScore = -1;
    for (const row of countryRows) {
      const code = textCell(row[riskKey]);
      if (!code) continue;
      const score = RISK_STATUS_PRIORITY[code] ?? 0;
      if (score > bestRiskScore || (!bestRiskStatus && code)) {
        bestRiskScore = score;
        bestRiskStatus = code;
      }
    }
    result[riskKey] = bestRiskStatus;

    result[wideCountryKey(country, 'PackageStatus')] = aggregateCountryPackageStatus(
      active,
      countryRows.length,
      country,
    );

    const stockoutKey = wideCountryKey(country, 'CurrentStockout');
    const stockoutCount = active.filter((row) => textCell(row[stockoutKey]).startsWith('是')).length;
    result[stockoutKey] = stockoutCount > 0
      ? (countryRows.length === 1 ? '是' : `是 (${stockoutCount}/${active.length}码)`)
      : '否';

    const warningsKey = wideCountryKey(country, 'Warnings');
    const warningCounts = new Map<ReplenishmentV9Warning, number>();
    for (const row of active) {
      for (const warning of parseWideWarnings(row[warningsKey])) {
        warningCounts.set(warning, (warningCounts.get(warning) ?? 0) + 1);
      }
    }
    const sortedWarnings = V9_WARNING_PRIORITY_ORDER.filter((warning) => (warningCounts.get(warning) ?? 0) > 0);
    result[warningsKey] = sortedWarnings.length === 0
      ? ''
      : countryRows.length === 1
        ? sortedWarnings.join('、')
        : sortedWarnings.map((warning) => `${warning}(${warningCounts.get(warning)}码)`).join('、');

    const firstStockoutKey = wideCountryKey(country, 'FirstStockoutDate');
    result[firstStockoutKey] = pickEarliestIsoDate(
      active
        .filter((row) => textCell(row[riskKey]) !== 'HOLD')
        .map((row) => row[firstStockoutKey]),
    );

    const orderQtyKey = wideCountryKey(country, 'OrderQuantity');
    const nextOrderKey = wideCountryKey(country, 'NextOrderDate');
    result[nextOrderKey] = pickEarliestIsoDate(
      countryRows
        .filter((row) => (toFiniteNumber(row[orderQtyKey]) ?? 0) > 0)
        .map((row) => row[nextOrderKey]),
    );

    const stockoutDaysKey = wideCountryKey(country, 'StockoutDays');
    const activeStockoutDays = active
      .map((row) => toFiniteNumber(row[stockoutDaysKey]))
      .filter((value): value is number => value !== null);
    result[stockoutDaysKey] = active.length === 0
      ? 0
      : activeStockoutDays.length > 0
        ? Math.max(0, ...activeStockoutDays)
        : '';

    result[wideCountryKey(country, 'LostSales')] = active.length === 0
      ? 0
      : sumFiniteCellNumbers(active, wideCountryKey(country, 'LostSales'), 4);

    const numericRealDaily = typeof realDailyVal === 'number' ? realDailyVal : 0;
    result[wideCountryKey(country, 'ShippingCoverageDays')] = computeAggregatedCoverage(
      active,
      countryRows.length,
      country,
      numericRealDaily,
      false,
    );
    result[wideCountryKey(country, 'FullCoverageDays')] = computeAggregatedCoverage(
      active,
      countryRows.length,
      country,
      numericRealDaily,
      true,
    );

    result[wideCountryKey(country, 'PredictedAllocation')] = sumFiniteCellNumbers(
      countryRows,
      wideCountryKey(country, 'PredictedAllocation'),
      4,
    );
    result[orderQtyKey] = sumFiniteCellNumbers(countryRows, orderQtyKey, 4);

    const issuesKey = wideCountryKey(country, 'InputIssues');
    const issueSet = new Set<string>();
    for (const row of countryRows) {
      const raw = textCell(row[issuesKey]);
      if (!raw) continue;
      for (const token of raw.split(/[；;]+/)) {
        const trimmed = token.trim();
        if (trimmed) issueSet.add(trimmed);
      }
    }
    result[issuesKey] = [...issueSet].join('；');
  }

  return result;
}

const NOT_READY_DECISION = (supported: boolean): V9CellDecision => ({
  supported,
  ready: false,
  orderQuantity: 0,
  primaryStatus: supported ? '未就绪' : '暂不支持',
  shortStatus: supported ? '未就绪' : '暂不参与',
  statusRank: 0,
  warnings: [],
  packageStatus: '',
  riskStatus: '',
  currentStockout: false,
  firstStockoutDate: '',
  nextOrderDate: '',
  realDaily: 0,
  shippingCoverageDays: null,
  fullCoverageDays: null,
  predictedAllocation: 0,
  unallocatedPool: 0,
});

function resolveCountryStatusMeta(
  riskStatus: string,
  packageStatus: string,
  currentStockout: boolean,
  warnings: readonly string[],
): { statusRank: number; primaryStatus: string; shortStatus: string } {
  if (riskStatus === 'ELIMINATED') return { statusRank: 0, primaryStatus: '淘汰', shortStatus: '淘汰' };
  if (riskStatus === 'NO_SALES') return { statusRank: 0, primaryStatus: '无销量', shortStatus: '无销量' };
  if (riskStatus === 'HOLD') return { statusRank: 0, primaryStatus: '特殊封存', shortStatus: '封存' };
  if (riskStatus === 'UNCLASSIFIED') return { statusRank: 0, primaryStatus: '无定位', shortStatus: '无定位' };

  if (currentStockout) return { statusRank: 8, primaryStatus: '当前缺货', shortStatus: '当前缺货' };
  if (warnings.includes('SKU断货')) return { statusRank: 8, primaryStatus: 'SKU断货', shortStatus: 'SKU断货' };
  if (warnings.includes('紧急补货')) return { statusRank: 7, primaryStatus: '紧急补货', shortStatus: '紧急补货' };
  if (warnings.includes('紧急发货')) return { statusRank: 6, primaryStatus: '紧急发货', shortStatus: '紧急发货' };
  if (warnings.includes('补货预警')) return { statusRank: 5, primaryStatus: '补货预警', shortStatus: '补货预警' };
  if (warnings.includes('发货预警')) return { statusRank: 4, primaryStatus: '发货预警', shortStatus: '发货预警' };
  if (
    packageStatus === '断货' ||
    packageStatus.startsWith('断货 (') ||
    packageStatus === '断货预警' ||
    packageStatus.startsWith('断货预警 (')
  ) {
    return { statusRank: 3, primaryStatus: '到仓前断', shortStatus: '到仓前断' };
  }
  if (riskStatus === 'REVIEW_REQUIRED') return { statusRank: 2, primaryStatus: '待复核', shortStatus: '待复核' };
  if (riskStatus === 'READY') return { statusRank: 1, primaryStatus: '库存充足', shortStatus: '充足' };
  return { statusRank: 0, primaryStatus: '未就绪', shortStatus: '未就绪' };
}

function resolveCountryV9Decision(
  cells: Record<string, unknown>,
  country: ReplenishmentV9CountryCode,
): V9CellDecision {
  const q8Status = textCell(cells[wideGlobalKey('Status')]);
  if (q8Status !== 'ready') return NOT_READY_DECISION(true);

  const riskStatus = textCell(cells[wideCountryKey(country, 'RiskStatus')]);
  const packageStatus = textCell(cells[wideCountryKey(country, 'PackageStatus')]);
  const orderVal = toFiniteNumber(cells[wideCountryKey(country, 'OrderQuantity')]);
  const allocVal = toFiniteNumber(cells[wideCountryKey(country, 'PredictedAllocation')]);
  const dailyVal = toFiniteNumber(cells[wideCountryKey(country, 'RealDaily')]);

  if (!riskStatus && !packageStatus && orderVal === null && allocVal === null && dailyVal === null) {
    return NOT_READY_DECISION(true);
  }

  const warnings = parseWideWarnings(cells[wideCountryKey(country, 'Warnings')]);
  const currentStockout =
    riskStatus !== 'ELIMINATED' &&
    riskStatus !== 'HOLD' &&
    riskStatus !== 'NO_SALES' &&
    textCell(cells[wideCountryKey(country, 'CurrentStockout')]).startsWith('是');
  const firstStockoutDate = textCell(cells[wideCountryKey(country, 'FirstStockoutDate')]);
  const nextOrderDate = textCell(cells[wideCountryKey(country, 'NextOrderDate')]);
  const shippingCoverageDays = toFiniteNumber(cells[wideCountryKey(country, 'ShippingCoverageDays')]);
  const fullCoverageDays = toFiniteNumber(cells[wideCountryKey(country, 'FullCoverageDays')]);
  const unallocatedPool = toFiniteNumber(cells[wideGlobalKey('UnallocatedPool')]) ?? 0;

  const meta = resolveCountryStatusMeta(riskStatus, packageStatus, currentStockout, warnings);

  return {
    supported: true,
    ready: true,
    orderQuantity: orderVal ?? 0,
    ...meta,
    warnings,
    packageStatus,
    riskStatus,
    currentStockout,
    firstStockoutDate: isIsoDateText(firstStockoutDate) ? firstStockoutDate : '',
    nextOrderDate: isIsoDateText(nextOrderDate) ? nextOrderDate : '',
    realDaily: dailyVal ?? 0,
    shippingCoverageDays,
    fullCoverageDays,
    predictedAllocation: allocVal ?? 0,
    unallocatedPool,
  };
}

const COVERAGE_METRICS = [
  { suffix: 'ShippingCoverageDays', warnings: SHIPPING_COVERAGE_WARNINGS },
  { suffix: 'FullCoverageDays', warnings: FULL_COVERAGE_WARNINGS },
] as const;

const COVERAGE_METRICS_BY_KEY = new Map(
  REPLENISHMENT_V9_COUNTRIES.flatMap((country) =>
    COVERAGE_METRICS.map((metric) => [
      wideCountryKey(country, metric.suffix),
      { country, warnings: metric.warnings },
    ] as const),
  ),
);

export function resolveV9WideCoverageRisk(
  cells: Record<string, unknown> | undefined,
  fieldKey: string,
): 'urgent' | 'warning' | 'normal' | undefined {
  const metric = COVERAGE_METRICS_BY_KEY.get(fieldKey);
  if (!metric || !cells || toFiniteNumber(cells[fieldKey]) === null) return undefined;

  const decision = resolveCountryV9Decision(cells, metric.country);
  if (!decision.ready) return undefined;
  const [urgentWarning, warning] = metric.warnings;
  if (decision.warnings.includes(urgentWarning)) return 'urgent';
  if (decision.warnings.includes(warning)) return 'warning';
  return decision.riskStatus === 'READY' ? 'normal' : undefined;
}

/**
 * 消费四国补货 v9 宽表字段的唯一真相源解析器：
 * 统一输出各作用域（汇总 / 泰 / 菲 / 印 / 马 / 越）的建议下单量、状态优先级与预警列表。
 */
export function resolveV9CellDecision(
  cells: Record<string, unknown> | undefined | null,
  scope: V9DecisionScope,
): V9CellDecision {
  if (scope === 'vietnam') return NOT_READY_DECISION(false);
  if (!cells || typeof cells !== 'object') return NOT_READY_DECISION(true);

  const countryCode = SCOPE_TO_V9_COUNTRY[scope];
  if (countryCode) {
    return resolveCountryV9Decision(cells, countryCode);
  }

  const q8Status = textCell(cells[wideGlobalKey('Status')]);
  if (q8Status !== 'ready') return NOT_READY_DECISION(true);

  const countryDecisions = REPLENISHMENT_V9_COUNTRIES.map((code) =>
    resolveCountryV9Decision(cells, code),
  );
  const readyCountries = countryDecisions.filter((decision) => decision.ready);
  if (readyCountries.length === 0) return NOT_READY_DECISION(true);

  // summary 视角保留 SKU 优先：高 severity 必胜；仅四国全降级（rank=0）时再按 HOLD > NO_SALES > UNCLASSIFIED > ELIMINATED 取最清晰态
  const strictest = [...readyCountries].sort((left, right) => {
    const rankDiff = right.statusRank - left.statusRank;
    if (rankDiff !== 0) return rankDiff;
    return (DOWNGRADED_STATUS_PRIORITY[right.riskStatus] ?? 0) - (DOWNGRADED_STATUS_PRIORITY[left.riskStatus] ?? 0);
  })[0];

  const warningSet = new Set<ReplenishmentV9Warning>();
  for (const decision of readyCountries) {
    if (decision.riskStatus === 'ELIMINATED' || decision.riskStatus === 'HOLD') continue;
    for (const warning of decision.warnings) {
      if (V9_WARNING_SET.has(warning)) warningSet.add(warning as ReplenishmentV9Warning);
    }
  }
  const warnings = V9_WARNING_PRIORITY_ORDER.filter((warning) => warningSet.has(warning));

  let bestRiskStatus = '';
  let bestRiskScore = -1;
  for (const decision of readyCountries) {
    if (!decision.riskStatus) continue;
    const score = RISK_STATUS_PRIORITY[decision.riskStatus] ?? 0;
    if (score > bestRiskScore) {
      bestRiskScore = score;
      bestRiskStatus = decision.riskStatus;
    }
  }

  const activeCountries = readyCountries.filter((decision) => decision.riskStatus !== 'ELIMINATED');
  const packageStatus = (() => {
    if (activeCountries.length === 0) return '淘汰/异常';
    const statuses = activeCountries.map((decision) => decision.packageStatus).filter(Boolean);
    if (statuses.some((status) => status === '断货' || status.startsWith('断货 ('))) return '断货';
    if (statuses.some((status) => status === '断货预警' || status.startsWith('断货预警 ('))) return '断货预警';
    if (statuses.some((status) => status === '能卖过到仓日')) return '能卖过到仓日';
    if (statuses.some((status) => status === '特殊情况')) return '特殊情况';
    if (statuses.some((status) => status === '新品或无销量不可判')) return '新品或无销量不可判';
    return statuses[0] ?? '';
  })();

  const sellingShippingCov = activeCountries
    .filter((decision) => decision.realDaily > 0 && decision.shippingCoverageDays !== null)
    .map((decision) => decision.shippingCoverageDays as number);
  const sellingFullCov = activeCountries
    .filter((decision) => decision.realDaily > 0 && decision.fullCoverageDays !== null)
    .map((decision) => decision.fullCoverageDays as number);

  return {
    supported: true,
    ready: true,
    orderQuantity: roundPrecision(
      readyCountries.reduce((sum, decision) => sum + decision.orderQuantity, 0),
      4,
    ),
    primaryStatus: strictest.primaryStatus,
    shortStatus: strictest.shortStatus,
    statusRank: strictest.statusRank,
    warnings,
    packageStatus,
    riskStatus: bestRiskStatus,
    currentStockout: activeCountries.some((decision) => decision.currentStockout),
    firstStockoutDate: pickEarliestIsoDate(
      activeCountries
        .filter((decision) => decision.riskStatus !== 'HOLD')
        .map((decision) => decision.firstStockoutDate),
    ),
    nextOrderDate: pickEarliestIsoDate(
      readyCountries
        .filter((decision) => decision.orderQuantity > 0)
        .map((decision) => decision.nextOrderDate),
    ),
    realDaily: roundPrecision(
      activeCountries.reduce((sum, decision) => sum + decision.realDaily, 0),
      6,
    ),
    shippingCoverageDays: sellingShippingCov.length > 0 ? Math.min(...sellingShippingCov) : null,
    fullCoverageDays: sellingFullCov.length > 0 ? Math.min(...sellingFullCov) : null,
    predictedAllocation: roundPrecision(
      readyCountries.reduce((sum, decision) => sum + decision.predictedAllocation, 0),
      4,
    ),
    unallocatedPool: toFiniteNumber(cells[wideGlobalKey('UnallocatedPool')]) ?? 0,
  };
}
