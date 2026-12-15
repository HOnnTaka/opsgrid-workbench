import type {
  FourCountryReplenishmentBoard,
  FourCountryReplenishmentPoolReason,
  FourCountryReplenishmentRhythmMetrics,
  FourCountryReplenishmentSkuBoardMetrics,
} from './four-country-replenishment-board';

/** 离线迁移契约。保留 V9 常量名向后兼容，并新增 V10 规则契约常量。 */
export const REPLENISHMENT_V9_RULE_VERSION = 'replenishment-v9-package-2026-10-10' as const;
export const REPLENISHMENT_V10_RULE_VERSION = 'replenishment-v10-package-2026-11-25' as const;
export const REPLENISHMENT_V10_DEAD_POOL_THRESHOLD = 40;
export const REPLENISHMENT_V9_COUNTRIES = ['TH', 'PH', 'ID', 'MY'] as const;
export type ReplenishmentV9CountryCode = (typeof REPLENISHMENT_V9_COUNTRIES)[number];
export const isReplenishmentV9Country = (code: unknown): code is ReplenishmentV9CountryCode =>
  typeof code === 'string' && (REPLENISHMENT_V9_COUNTRIES as readonly string[]).includes(code);
export type ReplenishmentV9Tier = 'T0' | 'T1' | 'T2';
export type ReplenishmentV9Track =
  | 'PLAN'
  | 'TGT'
  | 'TGTx80'
  | 'TGTx90'
  | 'TGT_OS'
  | 'AVG'
  | 'MAXx80'
  | 'REVIEW_REQUIRED';
export type ReplenishmentV9Vector = Record<ReplenishmentV9CountryCode, number>;

export const REPLENISHMENT_V9_PARAMETERS = {
  productionDays: 40,
  bufferDays: 15,
  logisticsDays: { TH: 25, PH: 25, ID: 30, MY: 30 },
  safetyDays: {
    TH: { T0: 54, T1: 36, T2: 25 },
    PH: { T0: 54, T1: 36, T2: 25 },
    ID: { T0: 54, T1: 51, T2: 25 },
    MY: { T0: 42, T1: 34, T2: 25 },
  },
  defaultSafetyDays: 30,
  waterfallDays: [90, 60, 50, 40, 30, 20],
  orderDays: [10, 25],
  colorReviewDays: [5, 20],
  snapshotRetentionDays: 90,
} as const;

export interface ReplenishmentV9TrackInput {
  country: ReplenishmentV9CountryCode;
  tier: string;
  planNeed: number;
  targetNeed: number | null;
  override?: 'PLAN' | 'TGT';
  /** 由颜色/曲线待复核状态传入；优先于人工选轨，阻止自动分配。 */
  ratioReviewRequired?: boolean;
  /** V10：当前是否处于缺货/断货状态（供 T2 选轨判断是否启用 TGT_OS）。 */
  currentStockout?: boolean;
}

export interface ReplenishmentV9TrackChoice {
  need: number;
  track: ReplenishmentV9Track;
  /** 分母为零时为 null，不能将 Infinity 写入快照 JSON。 */
  relativeDifference: number | null;
  /** V10：T0（泰/马）/T1 低于计划轨 90% 或 T2 断货且目标低于计划时触发的计划轨兜底标记。 */
  targetTooLow?: boolean;
}

export interface ReplenishmentV9ColorShares {
  status: 'ready' | 'missing' | 'all_zero';
  totalWeight: number;
  shares: Record<string, number | null>;
}

export interface ReplenishmentV9Arrival {
  date: string;
  quantity: number;
}

export type ReplenishmentV9Demand = (date: string) => number;

export interface ReplenishmentV9SimulationInput {
  baseDate: string;
  endDate: string;
  localStock: number;
  arrivals: readonly ReplenishmentV9Arrival[];
  demand: ReplenishmentV9Demand;
}

export interface ReplenishmentV9Day {
  date: string;
  openingStock: number;
  arrivalQuantity: number;
  demand: number;
  actualSales: number;
  lostSales: number;
  closingStock: number;
}

export interface ReplenishmentV9Simulation {
  days: ReplenishmentV9Day[];
  theoreticalNeed: number;
  actualSales: number;
  lostSales: number;
  closingStock: number;
}

export interface ReplenishmentV9GapInput extends ReplenishmentV9SimulationInput {
  arrivalDate: string;
  targetDemand?: ReplenishmentV9Demand;
}

export interface ReplenishmentV9Gap {
  stockAtArrival: number;
  otherArrivals: number;
  planNeed: number;
  targetNeed: number | null;
  gap: number;
}

export interface ReplenishmentV9WaterfallInput {
  quantity: number;
  fullNeed: ReplenishmentV9Vector;
  needs90: ReplenishmentV9Vector;
  needs60: ReplenishmentV9Vector;
  needs50?: ReplenishmentV9Vector;
  needs40?: ReplenishmentV9Vector;
  needs30?: ReplenishmentV9Vector;
  needs20?: ReplenishmentV9Vector;
}

export interface ReplenishmentV9WaterfallResult {
  allocated: ReplenishmentV9Vector;
  unallocatedQuantity: number;
  /** 保留 Python 浮点余额，便于识别其取整与池守恒的差异。 */
  packageRawRemainder: number;
  level: 'FULL' | '90' | '60' | '50' | '40' | '30' | '20' | 'BELOW_20' | 'NO_NEED';
  /** V10 日期二分拉平得到的齐平截止日。 */
  leveledEndDate?: string | null;
}

/** 曲线比例已由统一码段解析器按真实尺码匹配；null 表示没有可用曲线，0 为有效值。 */
export interface ReplenishmentV9RealDailyInput {
  sku: string;
  country: ReplenishmentV9CountryCode;
  styleCode: string | null;
  color: string;
  sales7d: number;
  sales30d: number;
  sales90d: number;
  localStock: number;
  curveShare: number | null;
  historyByMonth?: Readonly<Record<string, number>>;
  /** 原真实日均脚本使用旧目标参考的2026年12月款日均封顶，不是新月目标。 */
  historicalTargetDaily?: number | null;
  /** 历史替代只乘2026年9月单月C因子，不乘累计增长。 */
  septemberGrowthFactor?: number;
}

export interface ReplenishmentV9RealDailyResult {
  sku: string;
  country: ReplenishmentV9CountryCode;
  dailyRate: number;
  daily7d: number;
  daily90d: number;
  supportDays: number;
  estimatedBrokenDays: number | null;
  judgment: '无销量' | '正常' | '大促中' | '大促后回落' | '真断货(刚断)' | '真断货(7~30天)' | '真断货(>30天)';
  source:
    | '—'
    | '90天日均'
    | '加权日均(0.5/0.3/0.2)'
    | '大促混合'
    | '大促混合(0.7/0.3)'
    | '不替代'
    | '回落30天'
    | '层0·90天'
    | '层1·去污染重算'
    | '层1+同色封顶'
    | '层2·同色他码'
    | '层3·月度基准库'
    | '层5·低置信90天';
}

export interface ReplenishmentV9GrowthCurve {
  cumulativeByMonth: Record<string, number>;
  lastMonth: string | null;
  lastFactor: number;
}

/** 明确保留原分货与下单的延伸规则差异，正式接入时不得依赖隐式默认。 */
export type ReplenishmentV9GrowthTail = 'monthly_only' | 'carry_next_month' | 'carry_last';

export interface ReplenishmentV9TargetSkuInput {
  sku: string;
  color: string;
  eligible: boolean;
  dailyRate: number;
  /** 同款国色的曲线原始权重；停用/无匹配时为null，明确缺码/淘汰码为0。 */
  curveWeight: number | null;
}

export interface ReplenishmentV9TargetShares {
  status: 'ready' | 'missing' | 'all_zero';
  shares: Record<string, number | null>;
  sizeSources: Record<string, 'curve' | 'ineligible' | 'zero_color' | 'missing'>;
}

export interface ReplenishmentV9TargetWindowInput {
  country: ReplenishmentV9CountryCode;
  startDate: string;
  endDate: string;
  monthlyTargets: Readonly<Record<string, number | null>>;
  skuShare: number | null;
  planDemand: ReplenishmentV9Demand;
  eliminatedStyleStock: number;
}

export interface ReplenishmentV9TargetWindow {
  need: number | null;
  grossNeed: number;
  eliminatedStockDeduction: number;
  targetDays: number;
  planFallbackDays: number;
}

export type ReplenishmentV9Warning = '紧急发货' | '发货预警' | '紧急补货' | '补货预警' | 'SKU断货';

export interface ReplenishmentV9CoverageInput {
  baseDate: string;
  localStock: number;
  arrivals: readonly ReplenishmentV9Arrival[];
  demand: ReplenishmentV9Demand;
  /** 原包覆盖推演上限400天；达到上限时不能宣称永久充足。 */
  capDays?: number;
}

export interface ReplenishmentV9Coverage {
  days: number;
  capped: boolean;
}

export interface ReplenishmentV9StockoutSegment {
  startDate: string;
  /** 恢复到货日，不包含在前一缺货段；该日供给不足可开启新缺货段。 */
  resumedDate: string | null;
  days: number;
  lostSales: number;
}

export interface ReplenishmentV9RiskInput {
  country: ReplenishmentV9CountryCode;
  tier: string;
  baseDate: string;
  endDate: string;
  localStock: number;
  realDaily: number;
  transitArrivals: readonly ReplenishmentV9Arrival[];
  productionArrivals: readonly ReplenishmentV9Arrival[];
  /** 风险独立使用真实日均计划轨，不能由较低的目标轨压低预警。 */
  demand: ReplenishmentV9Demand;
  eliminated?: boolean;
  ratioReviewRequired?: boolean;
  holdReason?: string;
  capDays?: number;
}

export interface ReplenishmentV9Risk {
  status: 'READY' | 'REVIEW_REQUIRED' | 'ELIMINATED' | 'NO_SALES' | 'HOLD' | 'UNCLASSIFIED';
  cycleDays: number;
  safetyDays: number;
  shippingLineDays: number;
  urgentLineDays: number;
  shippingCoverageDays: number | null;
  fullCoverageDays: number | null;
  shippingCoverageCapped: boolean;
  fullCoverageCapped: boolean;
  firstStockoutDate: string | null;
  farStockoutDate: string | null;
  stockoutDays: number;
  lostSales: number;
  warnings: ReplenishmentV9Warning[];
  stockoutSegments: ReplenishmentV9StockoutSegment[];
}

export interface ReplenishmentV9ProductionBatch {
  id: string;
  shipmentDate: string;
  quantity: number;
}

export interface ReplenishmentV10Rhythm {
  plan: ReplenishmentV9Demand;
  demand: ReplenishmentV9Demand;
  choice: ReplenishmentV9TrackChoice;
  rate: number;
  daily: number;
}

export interface ReplenishmentV9AllocationCountryInput {
  replenishmentRhythm?: ReplenishmentV10Rhythm;
  tier: string;
  realDaily: number;
  localStock: number;
  transitArrivals: readonly ReplenishmentV9Arrival[];
  planDemand: ReplenishmentV9Demand;
  /** 目标窗口需求（不扣减淘汰库存）；不存在有效目标返回 null。 */
  targetWindow?: (startDate: string, endDate: string) => number | null;
  /** V10 可选月目标与 SKU 比例，用于生成保留月度形态的节奏需求轨。 */
  monthlyTargets?: Readonly<Record<string, number | null>>;
  skuShare?: number | null;
  eliminatedStyleStock?: number;
  override?: 'PLAN' | 'TGT';
  eliminated?: boolean;
  ratioReviewRequired?: boolean;
  /** 明确零份额等已确认状态，不与淘汰或缺确认混用。 */
  allocationDisabled?: boolean;
  holdReason?: string;
  /** V10 断货判定信号，用于 T2 TGT_OS 与分货选轨。 */
  currentStockout?: boolean;
  /** V10 默认不推迟首单直接补齐周期；传 false 可兼容历史 A/B 拆单回放。 */
  noSplit?: boolean;
}

export interface ReplenishmentV9RollingInput {
  baseDate: string;
  batches: readonly ReplenishmentV9ProductionBatch[];
  countries: Record<ReplenishmentV9CountryCode, ReplenishmentV9AllocationCountryInput>;
}

export interface ReplenishmentV9AllocatedBatch {
  shipmentDate: string;
  sourceBatchIds: string[];
  quantityAdded: number;
  availableQuantity: number;
  fullNeed: ReplenishmentV9Vector;
  needs90: ReplenishmentV9Vector;
  needs60: ReplenishmentV9Vector;
  needs50?: ReplenishmentV9Vector;
  needs40?: ReplenishmentV9Vector;
  needs30?: ReplenishmentV9Vector;
  needs20?: ReplenishmentV9Vector;
  tracks: Record<ReplenishmentV9CountryCode, ReplenishmentV9Track>;
  arrivalDates: Record<ReplenishmentV9CountryCode, string>;
  allocated: ReplenishmentV9Vector;
  unallocatedQuantity: number;
  level: ReplenishmentV9WaterfallResult['level'];
  leveledEndDate?: string | null;
  targetTooLowByCountry?: Partial<Record<ReplenishmentV9CountryCode, boolean>>;
}

export interface ReplenishmentV9RollingResult {
  batches: ReplenishmentV9AllocatedBatch[];
  arrivals: Record<ReplenishmentV9CountryCode, ReplenishmentV9Arrival[]>;
  allocated: ReplenishmentV9Vector;
  totalQuantity: number;
  unallocatedQuantity: number;
}

/** 准备阶段独立结果；未通过消费者迁移验收前不得安装为正式ready快照。 */
export interface ReplenishmentV9Preview {
  ruleVersion: typeof REPLENISHMENT_V9_RULE_VERSION;
  baseDate: string;
  endDate: string;
  rows: Array<{
    sku: string;
    production: ReplenishmentV9RollingResult;
    countries: Record<ReplenishmentV9CountryCode, {
      risk: ReplenishmentV9Risk;
      trajectory: ReplenishmentV9Simulation;
    }>;
  }>;
}

export interface ReplenishmentV9PreviewCountryInput extends Omit<ReplenishmentV9AllocationCountryInput, 'planDemand' | 'targetWindow'> {
  growthCurve: ReplenishmentV9GrowthCurve;
  /** 分货与风险沿用原分货脚本延伸规则，调用者须明确传入。 */
  growthTail: ReplenishmentV9GrowthTail;
  monthlyTargets: Readonly<Record<string, number | null>>;
  skuShare: number | null;
  eliminatedStyleStock: number;
}

export interface ReplenishmentV9PreviewInput {
  baseDate: string;
  endDate: string;
  rows: readonly {
    sku: string;
    batches: readonly ReplenishmentV9ProductionBatch[];
    countries: Record<ReplenishmentV9CountryCode, ReplenishmentV9PreviewCountryInput>;
  }[];
}

export const FOUR_COUNTRY_REPLENISHMENT_SNAPSHOT_CONTRACT_VERSION = 'four-country-replenishment-v3' as const;
/** 实现口径变更须推进此版本，避免旧计算缓存与新结果同名。 */
export const FOUR_COUNTRY_REPLENISHMENT_CALCULATION_VERSION = 'four-country-replenishment-calculation-v10.8' as const;
export const FOUR_COUNTRY_REPLENISHMENT_PACKAGE_CUT_DATE = '2026-12-15';
/** 印尼冻结款号清单（保留库存消耗与缺货证据，暂停自动分货、发货与下单）。 */
export const FOUR_COUNTRY_REPLENISHMENT_INDONESIA_HOLD_STYLE_LIST = [
  'AST-109',
  'AST-110',
  'AST-111',
  'AST-112',
  'AST-113',
  'AST-114',
  'AST-115',
  'AST-116',
] as const;

export interface ReplenishmentV9Order {
  orderDate: string;
  arrivalDate: string;
  windowEndDate: string;
  quantity: number;
  poolDeduction: number;
}

export interface ReplenishmentV9OrderResult {
  track: ReplenishmentV9Track;
  priority: 'P0必下' | '常规' | '暂停';
  delayLostSales: number;
  orders: ReplenishmentV9Order[];
  targetTooLow?: boolean;
}

export interface ReplenishmentV9OrderInput extends ReplenishmentV9PreviewCountryInput {
  country: ReplenishmentV9CountryCode;
  baseDate: string;
  orderDates: readonly string[];
  productionArrivals: readonly ReplenishmentV9Arrival[];
  currentStockout?: boolean;
  /** V10 默认 true（不推迟首单）；传 false 走历史 A/B 推迟比对。 */
  noSplit?: boolean;
}

export interface FourCountryReplenishmentCountryResult {
  tier: string;
  localStock: number;
  transitQuantity: number;
  realDaily: number;
  dailySource: string;
  skuShare: number | null;
  currentStockout: boolean;
  packageStatus: string;
  risk: ReplenishmentV9Risk;
  orderPlan: ReplenishmentV9OrderResult;
  /** 与baseDate起逐日对应：[期末库存, 当日需求, 当日到仓, 损失销量]。仅存储展示投影，公式仍在共享模块。 */
  trajectory?: Array<[number, number, number, number]>;
  issues: string[];
  /** 老快照无此投影时显示需刷新，不能把缺失结果当0。 */
  boardMetrics?: FourCountryReplenishmentSkuBoardMetrics;
  /** 完整在途批次用于页面标记；库存轨迹仍只覆盖预测窗口。 */
  transitArrivals?: ReplenishmentV9Arrival[];
  /** V10 双轨模拟补充字段与节奏预期指标。 */
  rhythmMetrics?: FourCountryReplenishmentRhythmMetrics;
  rhythmTrack?: ReplenishmentV9Track;
  targetTooLow?: boolean;
  rhythmDaily?: number;
  rhythmRate?: number;
  /** 缺颜色确认比例，已按在售色动销占比兜底测算；页面需标示「比例待确认」。 */
  ratioPendingConfirmation?: boolean;
}

export interface FourCountryReplenishmentResultRow {
  sku: string;
  styleCode: string;
  color: string;
  size: string;
  category: string;
  production: ReplenishmentV9RollingResult;
  countries: Record<ReplenishmentV9CountryCode, FourCountryReplenishmentCountryResult>;
  poolReason?: FourCountryReplenishmentPoolReason;
  newProduct?: boolean;
  newProductSource?: '池内新品' | '池外新品';
}

export interface FourCountryReplenishmentSnapshot {
  status: 'ready' | 'failed';
  contractVersion:
    | typeof FOUR_COUNTRY_REPLENISHMENT_SNAPSHOT_CONTRACT_VERSION
    | 'four-country-replenishment-v2';
  /** 冻结展示输入，历史回放不得读取当前配置。 */
  simulation?: {
    growthByCountry: Record<ReplenishmentV9CountryCode, ReplenishmentV9GrowthCurve>;
    growthTail: ReplenishmentV9GrowthTail;
    mode?: 'v10_dual_track' | 'v9_plan_only';
    /** 冻结的款×国月度目标，key 为 `${styleCode}|${country}`（严禁按 SKU 重复存储防膨胀）。 */
    effectiveTargetsByStyleCountry?: Record<string, Record<string, number>>;
    /** 记录被末月线性预测/补全的月份数量。 */
    targetForecastFilledMonths?: Record<string, number>;
  };
  ruleVersion: string;
  version: string;
  baseDate: string;
  endDate: string;
  cutDate: string;
  /** 当前V9按各国最早到仓日判断；历史快照缺此字段时沿用cutDate。 */
  judgmentDates?: Record<ReplenishmentV9CountryCode, string>;
  orderDates: string[];
  rows: FourCountryReplenishmentResultRow[];
  issues: string[];
  board?: FourCountryReplenishmentBoard;
}
