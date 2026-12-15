import type {
  ReplenishmentV9CountryCode,
  ReplenishmentV9StockoutSegment,
  ReplenishmentV9Track,
  ReplenishmentV9Warning,
} from './replenishment-v9';

export type FourCountryReplenishmentInventoryBand = 'safe' | 'warning' | 'out' | 'unknown';
export type FourCountryReplenishmentPoolReason = '四国全淘汰' | '四国都不缺' | '部分分完剩余' | '待复核或暂停' | '新品待出货' | '已分完';
export const FOUR_COUNTRY_REPLENISHMENT_BOARD_VERSION = 'four-country-replenishment-projection-v4' as const;
export const FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS = ['紧急发货', '发货预警', '紧急补货', '补货预警', 'SKU断货', '30天内断货', '断货(30天外·仅提示)', '特殊情况', '待复核'] as const;
export type FourCountryReplenishmentWarningFilter = typeof FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS[number];

/** V10 节奏预期轨模拟指标，独立于真实动销风险轨，供看板双轨展示与切换。 */
export interface FourCountryReplenishmentRhythmMetrics {
  rhythmDaily: number;
  rhythmTrack: ReplenishmentV9Track;
  targetTooLow: boolean;
  rhythmStockoutDate: string | null;
  rhythmFarStockout: string | null;
  rhythmStockoutDays: number;
  rhythmSellUntilDate: string | null;
  rhythmSellUntilCapped: boolean;
  rhythmClosingStock: number;
  rhythmCoverageDays: number | null;
  rhythmOverCoverage: boolean;
  rhythmStockoutSegments: ReplenishmentV9StockoutSegment[];
}

/** 服务端按原包窗口计算，前端只做快照结果合计及展示。 */
export interface FourCountryReplenishmentSkuBoardMetrics {
  sales30d: number;
  cutStockoutDays: number;
  cutLostSales: number;
  maxStockoutDays: number;
  cannotReachCut: boolean;
  closingStock: number;
  sellUntilDate: string | null;
  sellUntilCapped: boolean;
  mainArrivalDate: string | null;
  dailyBands?: FourCountryReplenishmentInventoryBand[];
  coverageDays: number | null;
  overCoverage: boolean;
}

export interface FourCountryReplenishmentBoardMetrics {
  skuCount: number;
  retainedSkuCount: number;
  eliminatedSkuCount: number;
  holdSkuCount: number;
  localStock: number;
  transitQuantity: number;
  eliminatedLocalStock: number;
  eliminatedTransitQuantity: number;
  realDaily: number;
  sales30d: number;
  allocated: number;
  orderQuantity: number;
  p0OrderSkuCount: number;
  nextOrderDate: string | null;
  shippingCoverageDays: number | null;
  fullCoverageDays: number | null;
  unallocatedPool: number;
  currentStockoutCount: number;
  cannotReachCutCount: number;
  stockoutCount: number;
  stockoutWarningCount: number;
  cutStockoutDays: number;
  maxStockoutDays: number;
  cutLostSales: number;
  firstStockoutDate: string | null;
  lostSales: number;
  sellUntilDate: string | null;
  sellUntilCapped: boolean;
  mainArrivalDate: string | null;
  warnings: Partial<Record<ReplenishmentV9Warning, number>>;
  tiers: string[];
  rhythmDaily?: number;
  rhythmStockoutDate?: string | null;
  targetTooLowCount?: number;
  /** judgmentDate 前会出现断货的保留码数（cutStockoutDays > 0） */
  preCutStockoutCount?: number;
  /** 发货覆盖天数被截断到 400 天 */
  shippingCoverageCapped?: boolean;
  /** 全供给覆盖天数被截断到 400 天 */
  fullCoverageCapped?: boolean;
  /** 缺失确认比例、按在售色动销占比兜底测算的保留码数 */
  ratioPendingCount?: number;
}

export interface FourCountryReplenishmentBoardArrival {
  date: string;
  quantity: number;
  source: 'transit' | 'production';
}
export interface FourCountryReplenishmentBoardBatch {
  shipmentDate: string;
  arrivalDate: string;
  quantity: number;
}
export interface FourCountryReplenishmentBoardGroup {
  /** 精确成员用于全局SKU筛选后判断能否沿用整组池化图。 */
  skus: string[];
  metrics: FourCountryReplenishmentBoardMetrics;
  /** 合并库存池模拟，允许该组SKU间调剂；与逐SKU风险有意区分。 */
  poolStock?: number[];
  poolBands?: FourCountryReplenishmentInventoryBand[];
  poolIncludesEliminated: boolean;
  arrivals: FourCountryReplenishmentBoardArrival[];
  batches: FourCountryReplenishmentBoardBatch[];
  /** 色级断码/断货由服务端按原包阈值计算；部分SKU范围不沿用整色定性。 */
  colorRisk: '该色全淘汰' | '特殊情况' | '该色断货' | '该色断码' | '无销量不可判' | '未预计断码';
}
export interface FourCountryReplenishmentBoardCountry extends FourCountryReplenishmentBoardGroup {
  colors: Array<FourCountryReplenishmentBoardGroup & { color: string }>;
}
export interface FourCountryReplenishmentBoardStyle {
  styleCode: string;
  category: string;
  image: string;
  countries: Record<ReplenishmentV9CountryCode, FourCountryReplenishmentBoardCountry>;
}
export interface FourCountryReplenishmentNewShipment {
  sku: string;
  styleCode: string;
  color: string;
  size: string;
  source: '池内新品' | '池外新品';
  shipmentDate: string;
  estimatedDate: boolean;
  quantity: number;
  supplier: string;
  status: string;
  overdue: boolean;
  arrivals: Record<ReplenishmentV9CountryCode, string>;
}
export interface FourCountryReplenishmentBoard {
  projectionVersion:
    | typeof FOUR_COUNTRY_REPLENISHMENT_BOARD_VERSION
    | 'four-country-replenishment-projection-v3';
  styles: FourCountryReplenishmentBoardStyle[];
  newShipments: FourCountryReplenishmentNewShipment[];
}
