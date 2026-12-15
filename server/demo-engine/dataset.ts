/**
 * Pure TypeScript, Browser + Node Isomorphic Dataset Generator for AetherStep / OpsGrid.
 * Synthesizes 32 footwear styles (AST101..AST132, ~112 SKUs) across 5 SEA markets
 * (TH, PH, ID, MY, VN) and executes real @shared/* inventory, allocation, V9/V10
 * replenishment, delivery-tracking, and size-curve calculations.
 */

import type {
  CalculationAudit,
  CountryStats,
  DailyInventoryConfig,
  DailyInventoryDecisionSnapshotV2,
  DailyInventorySnapshot,
  DataFreshness,
  Item,
  PipelineDetailsDto,
  RiskSku,
  Sheet,
  SkuAllocationDto,
  SnapshotManifest,
  StyleColorLocationDto,
  Summary,
  TargetMonthlyDto,
} from '@shared/api.interface';
import {
  calculationConfigVersion,
  COLOR_REVIEW_CONFIG_DEFINITIONS,
  REQUIRED_CALCULATION_CONFIGS,
} from '@shared/calculation-config';
import type { ColorReviewNotificationConfig } from '@shared/color-review-notification';
import {
  DEFAULT_COLOR_REVIEW_TEMPLATE,
  DEFAULT_COLOR_REVIEW_TITLE,
} from '@shared/color-review-notification';
import {
  DAILY_INVENTORY_COLUMNS,
} from '@shared/daily-inventory-fields';
import {
  DEFAULT_NATIONAL_TURNOVER_DAYS,
  buildV9GrowthCurve,
  calculateFourCountryReplenishmentMonthlySales,
  calculateFourCountryReplenishmentSkuBoardMetrics,
  calculateSafetyStock,
  calculateTrend,
  calculateTurnoverDaysReorderGap,
  calculateV9OrderPlan,
  calculateV9RealDaily,
  calculateV9RollingAllocation,
  calculateWeightedDailySales,
  classifyFourCountryReplenishmentInventoryBand,
  createV10ReplenishmentRhythm,
  evaluateInventoryStatus,
  evaluateTargetJudgment,
  evaluateV9InventoryRiskWithSimulation,
  OFFICIAL_31_SIZE_CURVE_TEMPLATES,
  roundV9Decimal,
} from '@shared/daily-inventory-semantics';
import {
  DAILY_INVENTORY_COUNTRIES,
  DAILY_INVENTORY_DECISION_CONTRACT_VERSION,
  DAILY_INVENTORY_DECISION_RULE_VERSION,
  normalizeDecisionCountry,
  type DecisionAlertV2,
  type DecisionCountryCode,
  type DecisionCountryV2,
  type DecisionDataQualityAuditV2,
  type DecisionQualityStatusV2,
  type DecisionRowV2,
} from '@shared/daily-inventory-v2';
import {
  assembleDailyInventoryV3Inputs,
  type AssembledDailyInventoryInputRow,
  type Table1SkuDetailItem,
  type Table2LocalStockSalesItem,
  type Table4InTransitItem,
  type Table5APurchaseSummaryItem,
  type Table5BPurchaseDetailItem,
} from '@shared/daily-inventory-v3-assembler';
import {
  buildDeliveryTrackingFromTable5B,
  type DeliveryTrackingSnapshotProjection,
} from '@shared/delivery-tracking-source';
import {
  FOUR_COUNTRY_REPLENISHMENT_BOARD_VERSION,
  type FourCountryReplenishmentBoard,
  type FourCountryReplenishmentBoardArrival,
  type FourCountryReplenishmentBoardBatch,
  type FourCountryReplenishmentBoardCountry,
  type FourCountryReplenishmentBoardGroup,
  type FourCountryReplenishmentBoardMetrics,
  type FourCountryReplenishmentBoardStyle,
  type FourCountryReplenishmentInventoryBand,
  type FourCountryReplenishmentNewShipment,
} from '@shared/four-country-replenishment-board';
import { projectFourCountryReplenishmentWideCells } from '@shared/four-country-replenishment-wide-fields';
import {
  DEFAULT_MOLDING_FACTORIES,
  type MoldingFactoryStrategy,
} from '@shared/injection-molding';
import type { NewProductOrderInput } from '@shared/new-product-ratio';
import {
  FOUR_COUNTRY_REPLENISHMENT_CALCULATION_VERSION,
  FOUR_COUNTRY_REPLENISHMENT_PACKAGE_CUT_DATE,
  FOUR_COUNTRY_REPLENISHMENT_SNAPSHOT_CONTRACT_VERSION,
  REPLENISHMENT_V10_RULE_VERSION,
  REPLENISHMENT_V9_COUNTRIES,
  REPLENISHMENT_V9_PARAMETERS,
  type FourCountryReplenishmentCountryResult,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9Arrival,
  type ReplenishmentV9CountryCode,
  type ReplenishmentV9ProductionBatch,
  type ReplenishmentV9Risk,
  type ReplenishmentV9Warning,
} from '@shared/replenishment-v9';
import type { CountrySizeCurvePreset, SizeCategoryType } from '@shared/size-curve-constants';
import {
  formatDisplaySkuCode,
  formatDisplayStyleCode,
} from '@shared/style-code-format';
import {
  TARGET_SITES,
  buildTargetWorkbookSales,
  type TargetWorkbookSales,
} from '@shared/target-workbook';
import { DEFAULT_SYNC_SCHEDULE_CONFIG } from '@shared/api.interface';

export interface DemoMaintainedColorRatioRecord {
  id: string;
  baseRecordId: string;
  country: string;
  spu: string;
  color: string;
  confirmedRatio: number | null;
  suggestedRatio: number | null;
  suggestedRatio30d: number | null;
  suggestedRatio90d: number | null;
  version: string;
  updatedAt: string;
  syncStatus: 'synced' | 'base_saved';
  requestId?: string;
}

export interface DemoSnapshotTrendPoint {
  version: string;
  snapshotDate: string;
  generatedAt: string;
  summary: Summary;
  countryStats: CountryStats;
}

export interface DemoMoldingRuleSeed {
  id: string;
  sku: string;
  spu: string;
  displaySpu: string;
  color: string;
  size: string;
  supplierName: string;
  factoryCaps: Partial<Record<string, number>>;
  ruleText: string;
  mergeGroupKey: string;
  factoryMode: MoldingFactoryStrategy;
  sheetCraftType: string;
  forceCraft: '注塑' | '冷粘' | null;
  fixedMoldRange: [number, number] | null;
  shoeCategory: string;
  sourceChannel: 'feishu' | 'upload' | 'manual';
  sourceRef: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface DemoBaseDataset {
  baseDate: string;
  initialVersion: string;
  snapshot: DailyInventorySnapshot;
  pipeline: PipelineDetailsDto;
  deliveryTracking: DeliveryTrackingSnapshotProjection;
  fourCountryReplenishment: FourCountryReplenishmentSnapshot;
  allocations: SkuAllocationDto[];
  configs: DailyInventoryConfig[];
  styleLocations: StyleColorLocationDto[];
  targets: TargetMonthlyDto[];
  targetWorkbookSales: TargetWorkbookSales;
  sizeCurves: CountrySizeCurvePreset[];
  colorRatios: DemoMaintainedColorRatioRecord[];
  newProductOrders: NewProductOrderInput[];
  moldingRules: DemoMoldingRuleSeed[];
  historyTrends: DemoSnapshotTrendPoint[];
  table1Sku: Table1SkuDetailItem[];
  table2StockSales: Table2LocalStockSalesItem[];
  table4InTransit: Table4InTransitItem[];
  table5aPurchaseSummary: Table5APurchaseSummaryItem[];
  table5bPurchaseDetails: Table5BPurchaseDetailItem[];
  colorReviewConfig: ColorReviewNotificationConfig;
}

const SNAPSHOT_DATE = '2026-12-14';
const GENERATED_AT = '2026-12-14T08:30:00.000Z';
const SCHEMA_VERSION = 'v3.2026.12.14';
const FORECAST_MONTHS = ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'] as const;

const COUNTRY_NAME_BY_CODE: Record<DecisionCountryCode, string> = {
  TH: '泰国',
  PH: '菲律宾',
  ID: '印度尼西亚',
  MY: '马来西亚',
  VN: '越南',
};

const GROWTH_PERCENTAGES_BY_COUNTRY: Record<ReplenishmentV9CountryCode, Record<string, number>> = {
  TH: { '2026-12': 6, '2027-01': 8, '2027-02': 4, '2027-03': 5 },
  PH: { '2026-12': 8, '2027-01': 10, '2027-02': 3, '2027-03': 6 },
  ID: { '2026-12': 4, '2027-01': 5, '2027-02': 2, '2027-03': 4 },
  MY: { '2026-12': 5, '2027-01': 6, '2027-02': 3, '2027-03': 4 },
};

const COLOR_SPECS: ReadonlyArray<{ code: string; name: string }> = [
  { code: '01', name: '经典黑' },
  { code: '06', name: '米白' },
  { code: '12', name: '深灰蓝' },
  { code: '18', name: '橄榄绿' },
  { code: '24', name: '砂岩棕' },
  { code: '31', name: '赤焰红' },
];

const HOLD_STYLE_INDEX_SET = new Set([109, 110, 111, 112, 113, 114]);

function seededUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function addIsoDays(baseIso: string, days: number): string {
  const ts = Date.parse(`${baseIso}T00:00:00.000Z`) + days * 86400000;
  return new Date(ts).toISOString().slice(0, 10);
}

function buildEndDateIso(baseIso: string, spanDays = 140): string {
  return addIsoDays(baseIso, spanDays);
}

export function shoeImageUrl(spu: string, colorName: string): string {
  const cleanSpu = spu.trim().toUpperCase();
  const colorCode = COLOR_SPECS.find((c) => colorName.includes(c.name))?.code ?? '01';
  if (!cleanSpu || !colorCode) return '';
  return `https://assets.opsgrid.invalid/shoes/${cleanSpu}/${colorCode}.png`;
}

interface StyleSeedSpec {
  indexNum: number;
  spu: string;
  category: SizeCategoryType;
  craft: '注塑' | '冷粘';
  tierTH: string;
  tierPH: string;
  tierID: string;
  tierMY: string;
  tierVN: string;
  colors: ReadonlyArray<{ code: string; name: string }>;
  sizes: readonly string[];
  cost: number;
  price: number;
  demandScale: number;
  stockScale: number;
  firstOrderDate: string;
  enabledStatus: string;
  productStatus: string;
  factory: string;
  newProduct?: boolean;
}

function build32StyleSpecs(): StyleSeedSpec[] {
  const specs: StyleSeedSpec[] = [];
  for (let i = 0; i < 32; i += 1) {
    const indexNum = 101 + i;
    const spu = `AST${indexNum}`;
    const catMod = i % 5;
    const category: SizeCategoryType =
      catMod === 0 || catMod === 3 ? '女鞋' : catMod === 1 || catMod === 2 ? '男鞋' : '童鞋';
    const sizes =
      category === '女鞋'
        ? ['36', '37', '38', '39']
        : category === '男鞋'
          ? ['40', '41', '42', '43']
          : ['28', '30', '32', '34'];
    const craft: '注塑' | '冷粘' = i % 3 === 0 ? '冷粘' : '注塑';
    const colorCount = i % 4 === 0 ? 3 : 2;
    const colors: Array<{ code: string; name: string }> = [];
    for (let c = 0; c < colorCount; c += 1) {
      colors.push(COLOR_SPECS[(i + c) % COLOR_SPECS.length]);
    }

    const isNew = indexNum >= 125 && indexNum <= 128;
    const isEliminated = indexNum >= 129;
    const baseTier = isEliminated
      ? '淘汰'
      : isNew
        ? '新品'
        : indexNum <= 106
          ? 'T0'
          : indexNum <= 116
            ? 'T1'
            : 'T2';

    const demandScale = isEliminated
      ? 0.25
      : baseTier === 'T0'
        ? 1.9
        : baseTier === 'T1'
          ? 1.25
          : isNew
            ? 0.75
            : 0.9;

    // Create intentional stockout risks on a subset (e.g. AST102, AST104, AST107, AST118) for realistic risk cards & alerts
    const riskTight = indexNum % 5 === 1 || indexNum % 7 === 0;
    const stockScale = riskTight ? 0.35 : isEliminated ? 2.4 : 1.15;

    const firstOrderDate = isNew
      ? addIsoDays(SNAPSHOT_DATE, -18 - (i % 7))
      : addIsoDays(SNAPSHOT_DATE, -120 - i * 4);

    specs.push({
      indexNum,
      spu,
      category,
      craft,
      tierTH: baseTier,
      tierPH: baseTier === 'T0' && i % 2 === 1 ? 'T1' : baseTier,
      tierID: HOLD_STYLE_INDEX_SET.has(indexNum) ? 'T1' : baseTier,
      tierMY: baseTier === 'T1' && i % 3 === 0 ? 'T2' : baseTier,
      tierVN: baseTier === '新品' ? '新品' : 'T2',
      colors,
      sizes: sizes.slice(0, indexNum % 3 === 0 ? 4 : 3),
      cost: Math.round((32 + seededUnit(indexNum * 3) * 34) * 10) / 10,
      price: Math.round((95 + seededUnit(indexNum * 5) * 90) * 10) / 10,
      demandScale,
      stockScale,
      firstOrderDate,
      enabledStatus: isEliminated ? '停用' : '启用',
      productStatus: isEliminated ? '清货中' : isNew ? '待上架' : '在售',
      factory: DEFAULT_MOLDING_FACTORIES[i % DEFAULT_MOLDING_FACTORIES.length],
      newProduct: isNew,
    });
  }
  return specs;
}

function normalizeWeightsToRatios(weights: Record<string, number>, sizes: readonly string[]): Record<string, number> {
  const raw: number[] = sizes.map((size) => {
    const clean = size.replace(/码$/, '').trim();
    return weights[clean] ?? weights[`${clean}码`] ?? 1;
  });
  const total = raw.reduce((sum, n) => sum + n, 0) || 1;
  const out: Record<string, number> = {};
  sizes.forEach((size, idx) => {
    out[size] = Number((raw[idx] / total).toFixed(4));
  });
  return out;
}

function buildOfficialSizeCurves(): CountrySizeCurvePreset[] {
  return OFFICIAL_31_SIZE_CURVE_TEMPLATES.map((tpl, idx) => {
    const countryName = normalizeDecisionCountry(tpl.country)?.name ?? '泰国';
    const categoryName: SizeCategoryType =
      tpl.category === '男鞋' || tpl.category === '女鞋' || tpl.category === '童鞋'
        ? tpl.category
        : '通用';
    return {
      id: tpl.id,
      name: `${countryName}${categoryName}标准码段 (${tpl.sizeSegment})`,
      country: countryName,
      category: categoryName,
      isOfficial: true,
      isOfficial817: false,
      isModified: false,
      isDefault: idx < 5,
      ratios: normalizeWeightsToRatios(tpl.weights, Object.keys(tpl.weights)),
      version: 1,
      baseRecordId: `curve_${tpl.id}`,
      recordId: `curve_${tpl.id}`,
      contentFingerprint: `fp_${tpl.id}_v1`,
      updatedBy: 'Alex Chen',
      updatedAt: GENERATED_AT,
      sizeSegment: tpl.sizeSegment,
      onPlateSegments: [...tpl.onPlateSegments],
      isActive: tpl.isActive,
      sourceRevision: 1,
      kind: 'segment',
    };
  });
}

function computePoolRiskLabel(
  skus: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
  metrics: FourCountryReplenishmentBoardMetrics,
): FourCountryReplenishmentBoardGroup['colorRisk'] {
  if (skus.length > 0 && metrics.eliminatedSkuCount === skus.length) {
    return '该色全淘汰';
  }
  if (metrics.holdSkuCount > 0 && metrics.retainedSkuCount === 0) {
    return '特殊情况';
  }
  if (metrics.realDaily <= 0) {
    return '无销量不可判';
  }
  if (metrics.currentStockoutCount > 0 || metrics.cannotReachCutCount > 0) {
    return '该色断货';
  }
  if (metrics.stockoutCount > 0 || metrics.stockoutWarningCount > 0) {
    return '该色断码';
  }
  if (country && metrics.cutStockoutDays > 0) {
    return '该色断货';
  }
  return '未预计断码';
}

function summarizeGroupRows(
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
  baseDate: string,
  endDate: string,
  cutDate: string,
): {
  metrics: FourCountryReplenishmentBoardMetrics;
  arrivals: FourCountryReplenishmentBoardArrival[];
  batches: FourCountryReplenishmentBoardBatch[];
  poolStock: number[];
  poolBands: FourCountryReplenishmentInventoryBand[];
  poolIncludesEliminated: boolean;
} {
  let retainedSkuCount = 0;
  let eliminatedSkuCount = 0;
  let holdSkuCount = 0;
  let localStock = 0;
  let transitQuantity = 0;
  let eliminatedLocalStock = 0;
  let eliminatedTransitQuantity = 0;
  let realDaily = 0;
  let sales30d = 0;
  let allocated = 0;
  let orderQuantity = 0;
  let p0OrderSkuCount = 0;
  let nextOrderDate: string | null = null;
  let unallocatedPool = 0;
  let currentStockoutCount = 0;
  let cannotReachCutCount = 0;
  let stockoutCount = 0;
  let stockoutWarningCount = 0;
  let firstStockoutDate: string | null = null;
  let lostSales = 0;
  let shippingCoverageDays: number | null = null;
  let fullCoverageDays: number | null = null;
  let shippingCoverageCapped = false;
  let fullCoverageCapped = false;
  let rhythmDaily = 0;
  let targetTooLowCount = 0;
  let ratioPendingCount = 0;
  const warnings: Partial<Record<ReplenishmentV9Warning, number>> = {};
  const tiers = new Set<string>();
  const arrivalEvents: FourCountryReplenishmentBoardArrival[] = [];
  const batches: FourCountryReplenishmentBoardBatch[] = [];
  const trajLength = rows[0]?.countries[country].trajectory?.length ?? 60;
  const poolStock = new Array<number>(trajLength).fill(0);
  const dailyDemand = new Array<number>(trajLength).fill(0);

  for (const row of rows) {
    const c = row.countries[country];
    tiers.add(c.tier);
    const isEliminated = c.risk.status === 'ELIMINATED';
    const isHold = c.risk.status === 'HOLD';
    if (isEliminated) {
      eliminatedSkuCount += 1;
      eliminatedLocalStock += c.localStock;
      eliminatedTransitQuantity += c.transitQuantity;
    } else if (isHold) {
      holdSkuCount += 1;
      localStock += c.localStock;
      transitQuantity += c.transitQuantity;
    } else {
      retainedSkuCount += 1;
      localStock += c.localStock;
      transitQuantity += c.transitQuantity;
    }

    realDaily += c.realDaily;
    sales30d += c.boardMetrics?.sales30d ?? calculateFourCountryReplenishmentMonthlySales(c.realDaily);
    allocated += row.production.allocated[country];
    unallocatedPool += row.production.unallocatedQuantity;
    rhythmDaily += c.rhythmDaily ?? c.realDaily;
    if (c.targetTooLow) targetTooLowCount += 1;
    if (c.ratioPendingConfirmation) ratioPendingCount += 1;
    if (c.currentStockout) currentStockoutCount += 1;
    if (c.boardMetrics?.cannotReachCut) cannotReachCutCount += 1;
    if (c.risk.stockoutDays > 0) stockoutCount += 1;
    if (c.risk.warnings.length > 0) stockoutWarningCount += 1;
    lostSales += c.risk.lostSales;
    if (c.risk.firstStockoutDate && (!firstStockoutDate || c.risk.firstStockoutDate < firstStockoutDate)) {
      firstStockoutDate = c.risk.firstStockoutDate;
    }
    if (c.risk.shippingCoverageDays !== null) {
      shippingCoverageDays =
        shippingCoverageDays === null
          ? c.risk.shippingCoverageDays
          : Math.min(shippingCoverageDays, c.risk.shippingCoverageDays);
    }
    if (c.risk.fullCoverageDays !== null) {
      fullCoverageDays =
        fullCoverageDays === null
          ? c.risk.fullCoverageDays
          : Math.min(fullCoverageDays, c.risk.fullCoverageDays);
    }
    if (c.risk.shippingCoverageCapped) shippingCoverageCapped = true;
    if (c.risk.fullCoverageCapped) fullCoverageCapped = true;
    for (const w of c.risk.warnings) {
      warnings[w] = (warnings[w] ?? 0) + 1;
    }

    const rowOrderSum = c.orderPlan.orders.reduce((s, o) => s + o.quantity, 0);
    orderQuantity += rowOrderSum;
    if (c.orderPlan.priority === 'P0必下') p0OrderSkuCount += 1;
    for (const o of c.orderPlan.orders) {
      if (o.quantity > 0 && (!nextOrderDate || o.orderDate < nextOrderDate)) {
        nextOrderDate = o.orderDate;
      }
    }

    for (const tr of c.transitArrivals ?? []) {
      arrivalEvents.push({ date: tr.date, quantity: tr.quantity, source: 'transit' });
    }
    for (const pr of row.production.arrivals[country]) {
      arrivalEvents.push({ date: pr.date, quantity: pr.quantity, source: 'production' });
    }
    for (const b of row.production.batches) {
      if (b.allocated[country] > 0) {
        batches.push({
          shipmentDate: b.shipmentDate,
          arrivalDate: b.arrivalDates[country],
          quantity: b.allocated[country],
        });
      }
    }

    if (c.trajectory) {
      for (let idx = 0; idx < trajLength && idx < c.trajectory.length; idx += 1) {
        poolStock[idx] += c.trajectory[idx][0];
        dailyDemand[idx] += c.trajectory[idx][1];
      }
    }
  }

  const cutIdx = Math.min(
    trajLength - 1,
    Math.max(0, Math.round((Date.parse(`${cutDate}T00:00:00Z`) - Date.parse(`${baseDate}T00:00:00Z`)) / 86400000)),
  );
  let cutStockoutDays = 0;
  let cutLostSales = 0;
  for (let i = 0; i <= cutIdx; i += 1) {
    if (poolStock[i] <= 0 && dailyDemand[i] > 0) {
      cutStockoutDays += 1;
      cutLostSales += dailyDemand[i];
    }
  }

  const enabledPool = realDaily > 0 && retainedSkuCount > 0;
  const poolBands = poolStock.map((st) =>
    classifyFourCountryReplenishmentInventoryBand(st, realDaily, enabledPool),
  );
  const lastStock = poolStock[poolStock.length - 1] ?? 0;
  const clearDays = realDaily > 0 ? Math.min(334, Math.round(lastStock / realDaily)) : 0;
  const sellUntilDate = enabledPool && lastStock > 0 ? addIsoDays(endDate, clearDays) : firstStockoutDate;
  const mainArrivalDate = arrivalEvents.reduce<string | null>(
    (acc, e) => (e.quantity > 0 && (!acc || e.date > acc) ? e.date : acc),
    null,
  );

  const metrics: FourCountryReplenishmentBoardMetrics = {
    skuCount: rows.length,
    retainedSkuCount,
    eliminatedSkuCount,
    holdSkuCount,
    localStock,
    transitQuantity,
    eliminatedLocalStock,
    eliminatedTransitQuantity,
    realDaily: roundV9Decimal(realDaily, 3),
    sales30d,
    allocated,
    orderQuantity,
    p0OrderSkuCount,
    nextOrderDate,
    shippingCoverageDays,
    fullCoverageDays,
    unallocatedPool,
    currentStockoutCount,
    cannotReachCutCount,
    stockoutCount,
    stockoutWarningCount,
    cutStockoutDays,
    maxStockoutDays: cutStockoutDays,
    cutLostSales: Math.round(cutLostSales),
    firstStockoutDate,
    lostSales: Math.round(lostSales),
    sellUntilDate,
    sellUntilCapped: realDaily > 0 && lastStock / Math.max(0.01, realDaily) > 334,
    mainArrivalDate,
    warnings,
    tiers: [...tiers],
    rhythmDaily: roundV9Decimal(rhythmDaily, 3),
    rhythmStockoutDate: firstStockoutDate,
    targetTooLowCount,
    preCutStockoutCount: rows.filter((r) => (r.countries[country].boardMetrics?.cutStockoutDays ?? 0) > 0).length,
    shippingCoverageCapped,
    fullCoverageCapped,
    ratioPendingCount,
  };

  return {
    metrics,
    arrivals: arrivalEvents,
    batches,
    poolStock: poolStock.map((v) => Math.round(v)),
    poolBands,
    poolIncludesEliminated: eliminatedSkuCount > 0,
  };
}

export function buildDemoBaseDataset(): DemoBaseDataset {
  const specs = build32StyleSpecs();
  const baseVersion = `opsgrid-${SNAPSHOT_DATE}-v1@seed`;
  const endDate = buildEndDateIso(SNAPSHOT_DATE, 140);
  const cutDate = FOUR_COUNTRY_REPLENISHMENT_PACKAGE_CUT_DATE;
  const orderDates = [addIsoDays(SNAPSHOT_DATE, 2), addIsoDays(SNAPSHOT_DATE, 17)];

  const configs: DailyInventoryConfig[] = [...REQUIRED_CALCULATION_CONFIGS, ...COLOR_REVIEW_CONFIG_DEFINITIONS].map(
    (def, idx) => {
      const cfg: DailyInventoryConfig = {
        id: `cfg_${idx + 1}`,
        baseRecordId: `cfg_base_${idx + 1}`,
        domain: def.domain,
        country: def.country,
        code: def.code,
        name: def.name,
        value: def.value,
        textValue: String(def.value),
        unit: def.unit,
        source: 'system_default',
        enabled: true,
        remark: `${def.country} · ${def.name}默认口径`,
        updatedAt: GENERATED_AT,
        syncStatus: 'synced',
      };
      cfg.version = calculationConfigVersion(cfg);
      return cfg;
    },
  );

  const table1Sku: Table1SkuDetailItem[] = [];
  const table2StockSales: Table2LocalStockSalesItem[] = [];
  const table4InTransit: Table4InTransitItem[] = [];
  const table5aPurchaseSummary: Table5APurchaseSummaryItem[] = [];
  const table5bPurchaseDetails: Table5BPurchaseDetailItem[] = [];
  const styleLocations: StyleColorLocationDto[] = [];
  const allocations: SkuAllocationDto[] = [];
  const targets: TargetMonthlyDto[] = [];
  const colorRatios: DemoMaintainedColorRatioRecord[] = [];
  const newProductOrders: NewProductOrderInput[] = [];
  const moldingRules: DemoMoldingRuleSeed[] = [];
  const sizeCurves = buildOfficialSizeCurves();

  // Map auxiliary metadata by SPU / SKU
  const specBySpu = new Map<string, StyleSeedSpec>();
  const colorShareBySpuColorCountry = new Map<string, number>();
  const curveWeightBySku = new Map<string, number>();
  const productionBatchesBySku = new Map<string, ReplenishmentV9ProductionBatch[]>();
  const transitArrivalsBySkuCountry = new Map<string, ReplenishmentV9Arrival[]>();
  const skuTierMap = new Map<string, Record<DecisionCountryCode, { spu: string; sku: string; effective: string }>>();

  // Generate configs per style
  for (const spec of specs) {
    specBySpu.set(spec.spu, spec);

    // Targets per style x 5 sites x forecast months
    for (const site of TARGET_SITES) {
      const code = DAILY_INVENTORY_COUNTRIES.find((c) => c.name === site)?.code ?? 'TH';
      const marketFactor =
        code === 'TH' ? 1.2 : code === 'PH' ? 1.05 : code === 'ID' ? 0.95 : code === 'MY' ? 0.72 : 0.45;
      FORECAST_MONTHS.forEach((month, mIdx) => {
        const val = Math.round(spec.demandScale * 380 * marketFactor * (1 + mIdx * 0.04));
        targets.push({
          id: `tgt_${spec.spu}_${code}_${month}`,
          baseRecordId: `tgt_base_${spec.spu}_${code}_${month}`,
          appTargetKey: `${spec.spu}|${site}|${month}`,
          appStyleNo: spec.spu,
          country: site,
          targetMonth: `${month}-01`,
          targetMonthKey: month,
          targetSales: val,
          customerPrice: spec.price,
          remark: `${spec.spu} ${site} 月度规划`,
          sourceWorksheet: '月度销售目标表',
          syncBatch: baseVersion,
          syncTime: GENERATED_AT,
          updatedAt: GENERATED_AT,
        });
      });
    }

    // Color ratios per style x color x 4 allocation countries
    const totalColorWeights = spec.colors.map((_, ci) => spec.colors.length - ci + 1);
    const weightSum = totalColorWeights.reduce((a, b) => a + b, 0);
    spec.colors.forEach((col, ci) => {
      const baseRatio = Number((totalColorWeights[ci] / weightSum).toFixed(4));
      for (const country of ['泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南'] as const) {
        const jitter = (seededUnit(spec.indexNum * 13 + ci * 7 + country.length) - 0.5) * 0.14;
        const suggested = Math.max(0.05, Math.min(0.9, Number((baseRatio + jitter).toFixed(4))));
        const createDivergence = spec.indexNum % 6 === 2 && ci === 0 && country !== '越南';
        const confirmed =
          spec.newProduct && ci === 0
            ? null
            : createDivergence
              ? Number(Math.max(0.08, Math.min(0.88, suggested + 0.16)).toFixed(4))
              : Number(Math.max(0.05, Math.min(0.92, suggested + (ci % 2 === 0 ? 0.02 : -0.02))).toFixed(4));
        const crId = `cr_${spec.spu}_${col.code}_${country}`;
        colorRatios.push({
          id: crId,
          baseRecordId: `cr_base_${crId}`,
          country,
          spu: spec.spu,
          color: col.name,
          confirmedRatio: confirmed,
          suggestedRatio: suggested,
          suggestedRatio30d: suggested,
          suggestedRatio90d: Number((suggested * 0.96).toFixed(4)),
          version: 'color-ratio-v1',
          updatedAt: GENERATED_AT,
          syncStatus: 'synced',
        });
        colorShareBySpuColorCountry.set(`${spec.spu}|${col.name}|${country}`, confirmed ?? suggested);
      }
    });

    // Build SKUs inside each style
    spec.colors.forEach((col, cIdx) => {
      const imgUrl = shoeImageUrl(spec.spu, col.name);
      const sizeWeights = spec.sizes.map((_, sIdx) => (sIdx === 1 || sIdx === 2 ? 0.32 : 0.18));
      const sizeWeightTotal = sizeWeights.reduce((a, b) => a + b, 0);

      spec.sizes.forEach((sz, sIdx) => {
        const sku = `${spec.spu}-${col.code}-${sz}`;
        const curveShare = Number((sizeWeights[sIdx] / sizeWeightTotal).toFixed(4));
        curveWeightBySku.set(sku, curveShare);

        table1Sku.push({
          sku,
          spu: spec.spu,
          color: col.name,
          size: `${sz}码`,
          category: spec.category,
          craftPmc: spec.craft,
          cost: spec.cost,
          image: imgUrl,
          firstOrderDate: spec.firstOrderDate,
          enabledStatus: spec.enabledStatus,
          productStatus: spec.productStatus,
          snapshotDate: SNAPSHOT_DATE,
          sourceSnapshotAt: GENERATED_AT,
          baseRecordId: `t1_${sku}`,
          updatedAt: GENERATED_AT,
        });

        const isEliminatedSku = spec.enabledStatus === '停用' || (spec.indexNum % 8 === 0 && sIdx === 0);
        const skuPosValue = isEliminatedSku ? '淘汰' : '保留';
        styleLocations.push({
          id: `loc_${sku}`,
          baseRecordId: `loc_base_${sku}`,
          sku,
          spu: spec.spu,
          newProductModel: spec.newProduct ? '新品首单' : null,
          color: col.name,
          size: `${sz}码`,
          category: spec.category,
          productStatus: spec.productStatus,
          thailand: skuPosValue,
          philippines: skuPosValue,
          indonesia: HOLD_STYLE_INDEX_SET.has(spec.indexNum) ? '保留' : skuPosValue,
          malaysia: skuPosValue,
          vietnam: skuPosValue,
          thailandSpu: spec.tierTH,
          philippinesSpu: spec.tierPH,
          indonesiaSpu: spec.tierID,
          malaysiaSpu: spec.tierMY,
          vietnamSpu: spec.tierVN,
          thailandSku: skuPosValue,
          philippinesSku: skuPosValue,
          indonesiaSku: skuPosValue,
          malaysiaSku: skuPosValue,
          vietnamSku: skuPosValue,
          image: imgUrl,
          updatedAt: GENERATED_AT,
        });

        skuTierMap.set(sku, {
          TH: { spu: spec.tierTH, sku: skuPosValue, effective: isEliminatedSku ? '淘汰' : spec.tierTH },
          PH: { spu: spec.tierPH, sku: skuPosValue, effective: isEliminatedSku ? '淘汰' : spec.tierPH },
          ID: { spu: spec.tierID, sku: skuPosValue, effective: isEliminatedSku ? '淘汰' : spec.tierID },
          MY: { spu: spec.tierMY, sku: skuPosValue, effective: isEliminatedSku ? '淘汰' : spec.tierMY },
          VN: { spu: spec.tierVN, sku: skuPosValue, effective: isEliminatedSku ? '淘汰' : spec.tierVN },
        });

        const seedBase = spec.indexNum * 97 + cIdx * 31 + sIdx * 13;
        for (const cDef of DAILY_INVENTORY_COUNTRIES) {
          const marketMul =
            cDef.code === 'TH' ? 1.35 : cDef.code === 'PH' ? 1.1 : cDef.code === 'ID' ? 0.95 : cDef.code === 'MY' ? 0.7 : 0.4;
          const colorShare = colorShareBySpuColorCountry.get(`${spec.spu}|${col.name}|${cDef.name}`) ?? 0.5;
          const allocRatio = Number((colorShare * curveShare).toFixed(4));
          allocations.push({
            id: `alloc_${sku}_${cDef.code}`,
            baseRecordId: `alloc_base_${sku}_${cDef.code}`,
            appAllocationKey: `${spec.spu}|${col.name}`,
            skuCode: sku,
            spu: spec.spu,
            country: cDef.name,
            skuReorderAllocationRatio: isEliminatedSku ? 0 : allocRatio,
            source: 'maintained',
            updatedAt: GENERATED_AT,
          });

          const rawDaily = Math.max(
            isEliminatedSku ? 0 : 0.4,
            spec.demandScale * marketMul * (1.2 - cIdx * 0.22) * (0.85 + seededUnit(seedBase + cDef.code.charCodeAt(0)) * 0.5),
          );
          const sales30d = isEliminatedSku ? Math.round(seededUnit(seedBase) * 4) : Math.max(4, Math.round(rawDaily * 30));
          const sales7d = isEliminatedSku ? 0 : Math.max(1, Math.round(rawDaily * 7 * (0.85 + seededUnit(seedBase + 2) * 0.35)));
          const sales90d = isEliminatedSku ? sales30d * 2 : Math.max(sales30d, Math.round(sales30d * 2.85));
          const salesYesterday = isEliminatedSku ? 0 : Math.max(0, Math.round(sales7d / 7));
          const localStock = isEliminatedSku
            ? Math.round(12 + seededUnit(seedBase + 5) * 18)
            : spec.indexNum % 6 === 1 && sIdx === 0 && cDef.code === 'TH'
              ? 2
              : Math.max(4, Math.round(rawDaily * 24 * spec.stockScale));

          const hasTransit = !isEliminatedSku && (spec.indexNum + cIdx + sIdx) % 2 === 0;
          const transitQty = hasTransit ? Math.round(15 + seededUnit(seedBase + 11) * 45) : 0;
          const plannedQty = !isEliminatedSku && cDef.code === 'PH' && sIdx === 1 ? 20 : 0;
          const totalInTransit = transitQty + plannedQty;

          table2StockSales.push({
            sku,
            country: cDef.name,
            spu: spec.spu,
            localStock,
            overseasInTransit: totalInTransit,
            salesYesterday,
            sales7d,
            sales30d,
            sales90d,
            price30d: Number((spec.price * (cDef.code === 'MY' ? 1.06 : 1)).toFixed(2)),
            snapshotDate: SNAPSHOT_DATE,
            sourceSnapshotAt: GENERATED_AT,
            baseRecordId: `t2_${sku}_${cDef.code}`,
            updatedAt: GENERATED_AT,
          });

          if (hasTransit || plannedQty > 0) {
            const shipDaysAgo = -((spec.indexNum % 14) + 3);
            const etaDaysAhead = 8 + ((spec.indexNum + cIdx * 3) % 18);
            const etaDate = addIsoDays(SNAPSHOT_DATE, etaDaysAhead);
            const isArrived = spec.indexNum % 9 === 0 && cIdx === 0;
            table4InTransit.push({
              sku,
              country: cDef.name,
              inTransitQty: transitQty,
              tmsInTransit: transitQty,
              receivedQty: isArrived ? transitQty : 0,
              plannedShipmentQty: plannedQty > 0 ? plannedQty : null,
              orderNo: plannedQty > 0 ? `XQ-${spec.indexNum}-${cDef.code}` : `FHD-${spec.indexNum}-${cDef.code}${cIdx}`,
              cabinetNo: `CAB-${26120 + spec.indexNum}`,
              shippingMethod: cDef.code === 'PH' ? '海运快船' : '陆运干线',
              shipDate: addIsoDays(SNAPSHOT_DATE, shipDaysAgo),
              zhuangGuiDate: addIsoDays(SNAPSHOT_DATE, shipDaysAgo + 1),
              chuYunDate: addIsoDays(SNAPSHOT_DATE, shipDaysAgo + 2),
              portArrivalDate: isArrived ? addIsoDays(SNAPSHOT_DATE, -1) : null,
              actualArrivalDate: isArrived ? addIsoDays(SNAPSHOT_DATE, -1) : null,
              estimatedArrivalDate: etaDate,
              outboundStatus: plannedQty > 0 ? '待发货' : '已出库',
              receiveStatus: isArrived ? '已收货' : '未收货',
              status: plannedQty > 0 ? '待发货' : isArrived ? '已到货' : '运输中',
              forwarderTrackingStatus: plannedQty > 0 ? '排期装箱中' : isArrived ? '海外仓签收完成' : '干线清关中',
              logisticsRemark: `${cDef.name}常规补货发运`,
              snapshotDate: SNAPSHOT_DATE,
              sourceSnapshotAt: GENERATED_AT,
              baseRecordId: `t4_${sku}_${cDef.code}`,
              updatedAt: GENERATED_AT,
            });
            if (cDef.code !== 'VN' && !isArrived) {
              const key = `${sku}|${cDef.code}`;
              const list = transitArrivalsBySkuCountry.get(key) ?? [];
              list.push({ date: etaDate, quantity: Math.max(1, transitQty + plannedQty) });
              transitArrivalsBySkuCountry.set(key, list);
            }
          }
        }

        // Purchase production orders (Table 5A & Table 5B) for subset of active SKUs
        const hasProd = !isEliminatedSku && (spec.indexNum + sIdx) % 2 === 0;
        const purchaseQty = hasProd ? 80 + ((spec.indexNum * 20 + cIdx * 40) % 160) : 0;
        const passedQty = hasProd ? (spec.indexNum % 4 === 0 ? Math.round(purchaseQty * 0.4) : 0) : 0;
        const awaitingQty = Math.max(0, purchaseQty - passedQty);
        const shipOffset = 5 + ((spec.indexNum + cIdx * 4 + sIdx * 2) % 22);
        const shipmentDate = addIsoDays(SNAPSHOT_DATE, shipOffset);

        if (hasProd) {
          table5aPurchaseSummary.push({
            sku,
            spu: spec.spu,
            inProduction: awaitingQty,
            passedAwaiting: passedQty,
            productionAwaiting: awaitingQty,
            factoryOccupied: 0,
            factoryUsable: awaitingQty,
            preDeductedPassed: passedQty,
            preDeductedInTransit: awaitingQty,
            snapshotDate: SNAPSHOT_DATE,
            sourceSnapshotAt: GENERATED_AT,
            baseRecordId: `t5a_${sku}`,
            updatedAt: GENERATED_AT,
          });
          productionBatchesBySku.set(sku, [
            { id: `PB-${sku}-01`, shipmentDate, quantity: purchaseQty },
          ]);

          const isOverdue = spec.indexNum % 7 === 2 && sIdx === 0;
          const isMaterialShort = spec.indexNum % 6 === 3 && cIdx === 0;
          const orderDateStr = addIsoDays(SNAPSHOT_DATE, -24);
          const promisedDateStr = isOverdue ? addIsoDays(SNAPSHOT_DATE, -3) : shipmentDate;
          table5bPurchaseDetails.push({
            sku,
            styleNo: spec.spu,
            colorName: col.name,
            sizeName: `${sz}码`,
            spuImageUrl: imgUrl,
            colorImageUrl: imgUrl,
            demandOrderNo: `PR-2612-${spec.indexNum}`,
            purchaseOrderNo: `PO-${spec.indexNum}-${col.code}`,
            orderDate: orderDateStr,
            demandDate: addIsoDays(SNAPSHOT_DATE, 10),
            purchaseTypeRaw: spec.newProduct ? '成品-新款加工单' : '成品-常规加工单',
            supplier: spec.factory,
            purchaseQtyRaw: purchaseQty,
            passedQtyRaw: passedQty,
            receivedQtyRaw: 0,
            inTransitQtyRaw: awaitingQty,
            estimatedShipmentDate: promisedDateStr,
            promisedDate: promisedDateStr,
            promisedStartDateRaw: addIsoDays(orderDateStr, 15),
            promisedEndDateRaw: promisedDateStr,
            actualShipmentDate: passedQty > 0 ? addIsoDays(SNAPSHOT_DATE, -1) : null,
            actualEndDateRaw: passedQty > 0 ? addIsoDays(SNAPSHOT_DATE, -1) : null,
            status: passedQty === purchaseQty ? '已完结' : '生产中',
            materialStatusRaw: isMaterialShort ? '大底原料延期3天' : '主辅料齐备',
            snapshotDate: SNAPSHOT_DATE,
            sourceSnapshotAt: GENERATED_AT,
            baseRecordId: `t5b_${sku}`,
            updatedAt: GENERATED_AT,
          });
        }

        // Molding rule entry per SKU
        moldingRules.push({
          id: `rule_${sku}`,
          sku,
          spu: spec.spu,
          displaySpu: formatDisplayStyleCode(spec.spu),
          color: col.name,
          size: `${sz}码`,
          supplierName: spec.factory,
          factoryCaps:
            spec.craft === '注塑'
              ? { 'Apex Mold Works': 3 + (sIdx % 3), 'Meridian Craft': 2 + (cIdx % 2) }
              : {},
          ruleText:
            spec.craft === '注塑'
              ? spec.indexNum % 3 === 1
                ? '同款可通用配比'
                : '单色独立起模'
              : '冷粘工艺按20双配单',
          mergeGroupKey: `${spec.spu}|${col.name}`,
          factoryMode: 'auto_single',
          sheetCraftType: spec.craft,
          forceCraft: null,
          fixedMoldRange: null,
          shoeCategory: spec.category,
          sourceChannel: 'feishu',
          sourceRef: `https://example.invalid/sheets/molding-rules/${spec.spu}`,
          updatedBy: 'Alex Chen',
          updatedAt: GENERATED_AT,
        });

        // New product auto positioning sample order rows
        if (spec.newProduct && sIdx === 0) {
          newProductOrders.push({
            recordId: `np_${spec.spu}_${col.code}`,
            orderNo: `PR-NP-${spec.indexNum}-${col.code}`,
            spu: spec.spu,
            sku,
            color: col.name,
            colorResolved: true,
            status: '已流转品牌',
            newProductType: cIdx === 0 ? '新品' : '新加色',
            orderStatus: '已下单',
            quantities: {
              thailand: 180 + cIdx * 60,
              philippines: 140,
              indonesia: 100,
              malaysia: 80,
            },
          });
        }
      });
    });
  }

  // Execute unified V3 input assembly
  const assembledRows: AssembledDailyInventoryInputRow[] = assembleDailyInventoryV3Inputs({
    table1Sku,
    table2StockSales,
    table4InTransit,
    table5aPurchaseSummary,
    snapshotDate: SNAPSHOT_DATE,
  });

  // Delivery tracking projection directly via shared Table5B builder
  const dtRaw = buildDeliveryTrackingFromTable5B({
    purchaseDetails: table5bPurchaseDetails,
    purchaseSummary: table5aPurchaseSummary,
    today: SNAPSHOT_DATE,
  });
  const deliveryTracking: DeliveryTrackingSnapshotProjection = {
    ...dtRaw,
    version: baseVersion,
    snapshotDate: SNAPSHOT_DATE,
    purchaseSummary: table5aPurchaseSummary,
    ruleVersion: 'dt-v1',
  };

  // Precompute V9 growth curves and monthly target map per SPU|Country
  const growthByCountry = {
    TH: buildV9GrowthCurve(GROWTH_PERCENTAGES_BY_COUNTRY.TH),
    PH: buildV9GrowthCurve(GROWTH_PERCENTAGES_BY_COUNTRY.PH),
    ID: buildV9GrowthCurve(GROWTH_PERCENTAGES_BY_COUNTRY.ID),
    MY: buildV9GrowthCurve(GROWTH_PERCENTAGES_BY_COUNTRY.MY),
  };

  const monthlyTargetsBySpuCountry = new Map<string, Record<string, number | null>>();
  const effectiveTargetsByStyleCountry: Record<string, Record<string, number>> = {};
  for (const t of targets) {
    const cDef = DAILY_INVENTORY_COUNTRIES.find((c) => c.name === t.country);
    if (!cDef || !t.appStyleNo || !t.targetMonthKey) continue;
    const mapKey = `${t.appStyleNo}|${cDef.code}`;
    const rec = monthlyTargetsBySpuCountry.get(mapKey) ?? {};
    rec[t.targetMonthKey] = t.targetSales ?? null;
    monthlyTargetsBySpuCountry.set(mapKey, rec);
    if (cDef.code !== 'VN' && typeof t.targetSales === 'number') {
      effectiveTargetsByStyleCountry[mapKey] ??= {};
      effectiveTargetsByStyleCountry[mapKey][t.targetMonthKey] = t.targetSales;
    }
  }

  // Real daily engine execution per V9
  const realDailyInputs = assembledRows.flatMap((row) =>
    REPLENISHMENT_V9_COUNTRIES.map((country) => {
      const localStock =
        country === 'TH'
          ? row.thaiAvailableStock
          : country === 'PH'
            ? row.philippinesAvailableStock
            : country === 'ID'
              ? row.indonesiaAvailableStock
              : row.malaysiaAvailableStock;
      const sales7d =
        country === 'TH'
          ? row.thaiSales7d
          : country === 'PH'
            ? row.philippinesSales7d
            : country === 'ID'
              ? row.indonesiaSales7d
              : row.malaysiaSales7d;
      const sales30d =
        country === 'TH'
          ? row.thaiSales30d
          : country === 'PH'
            ? row.philippinesSales30d
            : country === 'ID'
              ? row.indonesiaSales30d
              : row.malaysiaSales30d;
      const sales90d =
        country === 'TH'
          ? row.thaiSales90d
          : country === 'PH'
            ? row.philippinesSales90d
            : country === 'ID'
              ? row.indonesiaSales90d
              : row.malaysiaSales90d;
      return {
        sku: row.skuCode,
        country,
        styleCode: row.appSpu,
        color: row.color ?? '经典黑',
        sales7d,
        sales30d,
        sales90d,
        localStock,
        curveShare: curveWeightBySku.get(row.skuCode) ?? 0.25,
      };
    }),
  );
  const realDailyResults = calculateV9RealDaily(realDailyInputs);
  const realDailyMap = new Map<string, (typeof realDailyResults)[number]>();
  for (const r of realDailyResults) {
    realDailyMap.set(`${r.sku}|${r.country}`, r);
  }

  // Build FourCountryReplenishmentResultRow[], DecisionRowV2[], Sheet Items, Summary, RiskSkus
  const fcrRows: FourCountryReplenishmentResultRow[] = [];
  const decisionRows: DecisionRowV2[] = [];
  const sheetItems: Item[] = [];
  const riskSkus: RiskSku[] = [];

  const spuSales30dSum = new Map<string, number>();
  for (const row of assembledRows) {
    const s30 =
      row.thaiSales30d +
      row.philippinesSales30d +
      row.indonesiaSales30d +
      row.malaysiaSales30d +
      row.vietnamSales30d;
    spuSales30dSum.set(row.appSpu, (spuSales30dSum.get(row.appSpu) ?? 0) + s30);
  }

  let totalAvailable = 0;
  let totalOverseas = 0;
  let totalProduction = 0;
  let totalSalesYesterday = 0;
  let totalSales7d = 0;
  let totalSales30d = 0;
  let totalCostSum = 0;
  let costCount = 0;
  let maxCost = 0;
  let minCost = Number.POSITIVE_INFINITY;
  let availableValue = 0;
  let slowMovingCount = 0;
  let totalOrderStockSum = 0;
  let reorderSkuCount = 0;

  const countryAgg = {
    thailandAvailable: 0,
    thailandInTransit: 0,
    thailandProduction: 0,
    thailandSalesYesterday: 0,
    thailandSales30d: 0,
    thailandSales7d: 0,
    philippinesAvailable: 0,
    philippinesInTransit: 0,
    philippinesProduction: 0,
    philippinesSalesYesterday: 0,
    philippinesSales30d: 0,
    philippinesSales7d: 0,
    indonesiaAvailable: 0,
    indonesiaInTransit: 0,
    indonesiaProduction: 0,
    indonesiaSalesYesterday: 0,
    indonesiaSales30d: 0,
    indonesiaSales7d: 0,
    malaysiaAvailable: 0,
    malaysiaInTransit: 0,
    malaysiaProduction: 0,
    malaysiaSalesYesterday: 0,
    malaysiaSales30d: 0,
    malaysiaSales7d: 0,
    vietnamAvailable: 0,
    vietnamInTransit: 0,
    vietnamProduction: 0,
    vietnamSalesYesterday: 0,
    vietnamSales30d: 0,
    vietnamSales7d: 0,
  };

  for (let rowIndex = 0; rowIndex < assembledRows.length; rowIndex += 1) {
    const row = assembledRows[rowIndex];
    const spec = specBySpu.get(row.appSpu);
    const tierInfo = skuTierMap.get(row.skuCode);
    const prodBatches = productionBatchesBySku.get(row.skuCode) ?? [];

    // Prepare Four-Country Rolling Allocation input
    const rollingInputCountries = {} as Record<
      ReplenishmentV9CountryCode,
      Parameters<typeof calculateV9RollingAllocation>[0]['countries']['TH']
    >;
    const shareByCountry = {} as Record<ReplenishmentV9CountryCode, number>;
    const targetsByCountry = {} as Record<ReplenishmentV9CountryCode, Record<string, number | null>>;

    for (const cc of REPLENISHMENT_V9_COUNTRIES) {
      const cname = COUNTRY_NAME_BY_CODE[cc];
      const localStock =
        cc === 'TH'
          ? row.thaiAvailableStock
          : cc === 'PH'
            ? row.philippinesAvailableStock
            : cc === 'ID'
              ? row.indonesiaAvailableStock
              : row.malaysiaAvailableStock;
      const realDaily = realDailyMap.get(`${row.skuCode}|${cc}`)?.dailyRate ?? 0;
      const tier = tierInfo?.[cc].effective ?? 'T1';
      const eliminated = tier === '淘汰';
      const numSuffix = Number(row.appSpu.replace(/[^0-9]/g, ''));
      const holdReason = cc === 'ID' && HOLD_STYLE_INDEX_SET.has(numSuffix) ? '印尼区域暂缓补货' : undefined;
      const colorShare = colorShareBySpuColorCountry.get(`${row.appSpu}|${row.color ?? '经典黑'}|${cname}`) ?? 0.5;
      const sizeShare = curveWeightBySku.get(row.skuCode) ?? 0.25;
      const skuShare = Number((colorShare * sizeShare).toFixed(4));
      shareByCountry[cc] = skuShare;
      const mTargets = monthlyTargetsBySpuCountry.get(`${row.appSpu}|${cc}`) ?? {};
      targetsByCountry[cc] = mTargets;
      const transitArrivals = transitArrivalsBySkuCountry.get(`${row.skuCode}|${cc}`) ?? [];

      const rhythm = createV10ReplenishmentRhythm(SNAPSHOT_DATE, cc, {
        tier,
        realDaily,
        growthCurve: growthByCountry[cc],
        growthTail: 'carry_last',
        monthlyTargets: mTargets,
        skuShare,
        eliminatedStyleStock: 0,
        eliminated,
        holdReason,
        currentStockout: localStock <= 2 && realDaily > 0,
      });

      rollingInputCountries[cc] = {
        replenishmentRhythm: rhythm,
        tier,
        realDaily,
        localStock,
        transitArrivals,
        planDemand: rhythm.plan,
        monthlyTargets: mTargets,
        skuShare,
        eliminatedStyleStock: 0,
        eliminated,
        holdReason,
        currentStockout: localStock <= 2 && realDaily > 0,
        noSplit: true,
      };
    }

    const productionResult = calculateV9RollingAllocation({
      baseDate: SNAPSHOT_DATE,
      batches: prodBatches,
      countries: rollingInputCountries,
    });

    const fcrCountries = {} as Record<ReplenishmentV9CountryCode, FourCountryReplenishmentCountryResult>;
    for (const cc of REPLENISHMENT_V9_COUNTRIES) {
      const state = rollingInputCountries[cc];
      const rdEntry = realDailyMap.get(`${row.skuCode}|${cc}`);
      const prodArrivals = productionResult.arrivals[cc] ?? [];
      const riskSim = evaluateV9InventoryRiskWithSimulation({
        country: cc,
        tier: state.tier,
        baseDate: SNAPSHOT_DATE,
        endDate,
        localStock: state.localStock,
        realDaily: state.realDaily,
        transitArrivals: state.transitArrivals,
        productionArrivals: prodArrivals,
        demand: state.planDemand,
        eliminated: state.eliminated,
        holdReason: state.holdReason,
        capDays: 400,
      });
      const orderPlan = calculateV9OrderPlan({
        country: cc,
        baseDate: SNAPSHOT_DATE,
        orderDates,
        productionArrivals: prodArrivals,
        tier: state.tier,
        realDaily: state.realDaily,
        localStock: state.localStock,
        transitArrivals: state.transitArrivals,
        growthCurve: growthByCountry[cc],
        growthTail: 'carry_last',
        monthlyTargets: targetsByCountry[cc],
        skuShare: shareByCountry[cc],
        eliminatedStyleStock: 0,
        eliminated: state.eliminated,
        holdReason: state.holdReason,
        currentStockout: state.currentStockout,
        noSplit: true,
      });
      const trajectory: Array<[number, number, number, number]> =
        riskSim.simulation?.days.slice(0, 90).map((d) => [
          roundV9Decimal(d.closingStock, 1),
          roundV9Decimal(d.demand, 2),
          roundV9Decimal(d.arrivalQuantity, 0),
          roundV9Decimal(d.lostSales, 2),
        ]) ?? [];
      const boardMetrics = calculateFourCountryReplenishmentSkuBoardMetrics({
        baseDate: SNAPSHOT_DATE,
        endDate: trajectory.length > 0 ? addIsoDays(SNAPSHOT_DATE, trajectory.length - 1) : SNAPSHOT_DATE,
        cutDate,
        sales30d:
          cc === 'TH'
            ? row.thaiSales30d
            : cc === 'PH'
              ? row.philippinesSales30d
              : cc === 'ID'
                ? row.indonesiaSales30d
                : row.malaysiaSales30d,
        realDaily: state.realDaily,
        enabled: !state.eliminated && !state.holdReason && state.realDaily > 0,
        trajectory,
        arrivals: [...state.transitArrivals, ...prodArrivals],
        stockoutSegments: riskSim.risk.stockoutSegments,
        totalSupply:
          state.localStock +
          state.transitArrivals.reduce((s, a) => s + a.quantity, 0) +
          prodArrivals.reduce((s, a) => s + a.quantity, 0),
      });

      const transitQuantity = state.transitArrivals.reduce((s, a) => s + a.quantity, 0);
      fcrCountries[cc] = {
        tier: state.tier,
        localStock: state.localStock,
        transitQuantity,
        realDaily: state.realDaily,
        dailySource: rdEntry?.source ?? '—',
        skuShare: shareByCountry[cc],
        currentStockout: Boolean(state.currentStockout),
        packageStatus: state.eliminated ? '已淘汰' : state.holdReason ? '冻结暂缓' : '正常在售',
        risk: riskSim.risk,
        orderPlan,
        trajectory,
        issues: [],
        boardMetrics,
        transitArrivals: [...state.transitArrivals],
        rhythmTrack: state.replenishmentRhythm?.choice.track,
        targetTooLow: state.replenishmentRhythm?.choice.targetTooLow,
        rhythmDaily: state.replenishmentRhythm?.daily,
        rhythmRate: state.replenishmentRhythm?.rate,
        ratioPendingConfirmation: spec?.newProduct === true,
      };
    }

    const fcrRow: FourCountryReplenishmentResultRow = {
      sku: row.skuCode,
      styleCode: row.appSpu,
      color: row.color ?? '经典黑',
      size: row.size ?? '38码',
      category: row.category ?? '运动鞋',
      production: productionResult,
      countries: fcrCountries,
      newProduct: spec?.newProduct,
      newProductSource: spec?.newProduct ? '池内新品' : undefined,
    };
    fcrRows.push(fcrRow);

    // Build V2 country metrics across all 5 SEA markets
    const decisionCountries: DecisionCountryV2[] = DAILY_INVENTORY_COUNTRIES.map((cDef) => {
      const code = cDef.code;
      const available =
        code === 'TH'
          ? row.thaiAvailableStock
          : code === 'PH'
            ? row.philippinesAvailableStock
            : code === 'ID'
              ? row.indonesiaAvailableStock
              : code === 'MY'
                ? row.malaysiaAvailableStock
                : row.vietnamAvailableStock;
      const inbound =
        code === 'TH'
          ? row.thaiOverseasInTransit
          : code === 'PH'
            ? row.philippinesOverseasInTransit
            : code === 'ID'
              ? row.indonesiaOverseasInTransit
              : code === 'MY'
                ? row.malaysiaOverseasInTransit
                : row.vietnamOverseasInTransit;
      const production =
        code === 'VN'
          ? 0
          : productionResult.allocated[code] ?? 0;
      const sales7d =
        code === 'TH'
          ? row.thaiSales7d
          : code === 'PH'
            ? row.philippinesSales7d
            : code === 'ID'
              ? row.indonesiaSales7d
              : code === 'MY'
                ? row.malaysiaSales7d
                : row.vietnamSales7d;
      const sales30d =
        code === 'TH'
          ? row.thaiSales30d
          : code === 'PH'
            ? row.philippinesSales30d
            : code === 'ID'
              ? row.indonesiaSales30d
              : code === 'MY'
                ? row.malaysiaSales30d
                : row.vietnamSales30d;
      const sales90d =
        code === 'TH'
          ? row.thaiSales90d
          : code === 'PH'
            ? row.philippinesSales90d
            : code === 'ID'
              ? row.indonesiaSales90d
              : code === 'MY'
                ? row.malaysiaSales90d
                : row.vietnamSales90d;

      const availableAndInbound = available + inbound;
      const totalInv = availableAndInbound + production;
      const weightedDaily = calculateWeightedDailySales(sales30d, sales7d, 0.6, 0.4);
      const turnoverDays = DEFAULT_NATIONAL_TURNOVER_DAYS[code] ?? 110;
      const safetyStock = Math.round(calculateSafetyStock(weightedDaily, 1.65, 0.25, 45, 1.2, 15));
      const invStatus = evaluateInventoryStatus({
        availableAndTransit: availableAndInbound,
        totalInventory: totalInv,
        dailySales7d: sales7d / 7,
        safetyStock,
      }).status;
      const availableRatio = sales30d > 0 ? Number((available / sales30d).toFixed(2)) : null;
      const totalRatio = sales30d > 0 ? Number((totalInv / sales30d).toFixed(2)) : null;
      const fcrCountry = code === 'VN' ? null : fcrCountries[code];
      const stockoutDate =
        fcrCountry?.risk.firstStockoutDate ??
        (weightedDaily > 0 ? addIsoDays(SNAPSHOT_DATE, Math.min(200, Math.round(available / weightedDaily))) : null);
      const tGap = Math.max(
        0,
        Math.round(calculateTurnoverDaysReorderGap({ availableAndInbound, weightedDailySales: weightedDaily, turnoverDays })),
      );
      const orderQty =
        code === 'VN'
          ? 0
          : fcrCountry?.orderPlan.orders.reduce((s, o) => s + o.quantity, 0) ?? 0;

      const mTarget = monthlyTargetsBySpuCountry.get(`${row.appSpu}|${code}`)?.['2026-12'] ?? 320;
      const share =
        (colorShareBySpuColorCountry.get(`${row.appSpu}|${row.color ?? '经典黑'}|${cDef.name}`) ?? 0.5) *
        (curveWeightBySku.get(row.skuCode) ?? 0.25);
      const allocatedTarget = Math.round(mTarget * share);
      const targetEval = evaluateTargetJudgment({
        actualSales: sales30d,
        targetSales: Math.max(1, allocatedTarget),
        monthProgress: 0.45,
      }).status;

      const tiers = tierInfo?.[code] ?? { spu: 'T1', sku: '保留', effective: 'T1' };
      return {
        countryCode: code,
        countryName: cDef.name,
        metrics: {
          sales90d,
          sales7d,
          sales30d,
          weightedDailySales: Number(weightedDaily.toFixed(2)),
          sales30dWeight: 0.6,
          sales7dWeight: 0.4,
          available,
          inbound,
          production,
          availableAndInbound,
          totalInventory: totalInv,
          availableStockSalesRatio: availableRatio,
          totalStockSalesRatio: totalRatio,
          stockoutDate,
          availableAndInboundStockoutDate: stockoutDate,
          turnoverDays,
          safetyStock,
          inventoryStatus: invStatus,
        },
        target: {
          currentMonth: {
            month: '2026-12',
            value: mTarget,
            status: 'available',
            sourceRecordCount: 1,
            reason: null,
          },
          nearTerm: {
            months: ['2026-12', '2027-01', '2027-02', null],
            styleTarget: mTarget * 3,
            allocatedTarget: allocatedTarget * 3,
            status: 'available',
            reason: null,
          },
          completionStatus: allocatedTarget > 0 ? `${Math.round((sales30d / allocatedTarget) * 100)}%` : '—',
          judgmentStatus: targetEval,
        },
        allocation: {
          value: Number(share.toFixed(4)),
          status: tiers.sku === '淘汰' ? 'not-applicable' : 'available',
          method: 'maintained-final',
          sourceRecordCount: 1,
          groupTotal: 1,
          reason: null,
        },
        productPosition: {
          value: tiers.sku,
          status: 'available',
          reason: null,
          spuPosition: tiers.spu,
          skuPosition: tiers.sku,
          isObsolete: tiers.effective === '淘汰',
        },
        suggestions: {
          safetyReplenishment: Math.max(0, safetyStock - totalInv),
          turnoverDaysReorderGap: tGap,
          targetDifference: allocatedTarget - availableAndInbound,
          targetGap: Math.max(0, allocatedTarget - totalInv),
          targetDelivery: Math.max(0, allocatedTarget - available),
          stockSalesReorder: orderQty,
          reorderedStockSalesRatio: sales30d > 0 ? Number(((totalInv + orderQty) / sales30d).toFixed(2)) : null,
          status: 'candidate-only',
        },
        sourceStatus: {
          qualityStatus: 'pass',
          missingReasons: [],
          issues: [],
        },
        trace: {
          sourceFields: ['localStock', 'sales30d', 'sales7d'],
          formulas: {
            weightedDailySales: {
              description: `${cDef.name}加权日均销量`,
              formula: '(30日销量/30)*0.6 + (7日销量/7)*0.4',
              steps: `${weightedDaily.toFixed(2)} 双/天`,
            },
          },
        },
      };
    });

    const thC = decisionCountries[0];
    const phC = decisionCountries[1];
    const idC = decisionCountries[2];
    const myC = decisionCountries[3];
    const vnC = decisionCountries[4];

    const skuAvail = decisionCountries.reduce((s, c) => s + c.metrics.available, 0);
    const skuInbound = decisionCountries.reduce((s, c) => s + c.metrics.inbound, 0);
    const skuProd = row.totalProductionInTransit;
    const skuTotalInv = skuAvail + skuInbound + skuProd;
    const skuSales7d = decisionCountries.reduce((s, c) => s + c.metrics.sales7d, 0);
    const skuSales30d = decisionCountries.reduce((s, c) => s + c.metrics.sales30d, 0);
    const skuSales90d = decisionCountries.reduce((s, c) => s + c.metrics.sales90d, 0);
    const skuWeightedDaily = calculateWeightedDailySales(skuSales30d, skuSales7d, 0.6, 0.4);
    const skuSafetyStock = Math.round(calculateSafetyStock(skuWeightedDaily, 1.65, 0.25, 45, 1.2, 15));
    const skuInvStatus = evaluateInventoryStatus({
      availableAndTransit: skuAvail + skuInbound,
      totalInventory: skuTotalInv,
      dailySales7d: skuSales7d / 7,
      safetyStock: skuSafetyStock,
    }).status;
    const skuTotalOrder = decisionCountries.reduce((s, c) => s + c.suggestions.stockSalesReorder, 0);
    const skuTrend = calculateTrend(skuSales7d, skuSales30d);
    const skuShareInSpu =
      (spuSales30dSum.get(row.appSpu) ?? 0) > 0
        ? Number((skuSales30d / (spuSales30dSum.get(row.appSpu) ?? 1)).toFixed(4))
        : 0;

    // Accumulate global KPIs
    totalAvailable += skuAvail;
    totalOverseas += skuInbound;
    totalProduction += skuProd;
    totalSalesYesterday += row.salesYesterday;
    totalSales7d += skuSales7d;
    totalSales30d += skuSales30d;
    totalOrderStockSum += skuTotalOrder;
    if (skuTotalOrder > 0) reorderSkuCount += 1;
    if (skuInvStatus === '库存充足' && skuSales30d <= 6) slowMovingCount += 1;
    if (typeof row.cost === 'number' && row.cost > 0) {
      totalCostSum += row.cost;
      costCount += 1;
      maxCost = Math.max(maxCost, row.cost);
      minCost = Math.min(minCost, row.cost);
      availableValue += skuAvail * row.cost;
    }

    countryAgg.thailandAvailable += thC.metrics.available;
    countryAgg.thailandInTransit += thC.metrics.inbound;
    countryAgg.thailandProduction += thC.metrics.production;
    countryAgg.thailandSalesYesterday += row.thaiSalesYesterday;
    countryAgg.thailandSales30d += thC.metrics.sales30d;
    countryAgg.thailandSales7d += thC.metrics.sales7d;

    countryAgg.philippinesAvailable += phC.metrics.available;
    countryAgg.philippinesInTransit += phC.metrics.inbound;
    countryAgg.philippinesProduction += phC.metrics.production;
    countryAgg.philippinesSalesYesterday += row.philippinesSalesYesterday;
    countryAgg.philippinesSales30d += phC.metrics.sales30d;
    countryAgg.philippinesSales7d += phC.metrics.sales7d;

    countryAgg.indonesiaAvailable += idC.metrics.available;
    countryAgg.indonesiaInTransit += idC.metrics.inbound;
    countryAgg.indonesiaProduction += idC.metrics.production;
    countryAgg.indonesiaSalesYesterday += row.indonesiaSalesYesterday;
    countryAgg.indonesiaSales30d += idC.metrics.sales30d;
    countryAgg.indonesiaSales7d += idC.metrics.sales7d;

    countryAgg.malaysiaAvailable += myC.metrics.available;
    countryAgg.malaysiaInTransit += myC.metrics.inbound;
    countryAgg.malaysiaProduction += myC.metrics.production;
    countryAgg.malaysiaSalesYesterday += row.malaysiaSalesYesterday;
    countryAgg.malaysiaSales30d += myC.metrics.sales30d;
    countryAgg.malaysiaSales7d += myC.metrics.sales7d;

    countryAgg.vietnamAvailable += vnC.metrics.available;
    countryAgg.vietnamInTransit += vnC.metrics.inbound;
    countryAgg.vietnamProduction += vnC.metrics.production;
    countryAgg.vietnamSalesYesterday += row.vietnamSalesYesterday;
    countryAgg.vietnamSales30d += vnC.metrics.sales30d;
    countryAgg.vietnamSales7d += vnC.metrics.sales7d;

    const alerts: DecisionAlertV2[] = [];
    if (skuInvStatus === '库存预警且需要补单') {
      alerts.push({
        category: 'inventory-risk',
        code: 'RISK_REORDER',
        severity: 'high',
        countryCode: 'TH',
        reason: `${formatDisplaySkuCode(row.skuCode)} 低于安全阈值，建议下单 ${skuTotalOrder} 双`,
        evidence: { available: skuAvail, safetyStock: skuSafetyStock },
      });
    }

    const rowKey = `${SNAPSHOT_DATE}|${row.skuCode}`;
    const legacyRowId = `row_${rowIndex + 1}`;
    decisionRows.push({
      contractVersion: DAILY_INVENTORY_DECISION_CONTRACT_VERSION,
      legacyRowId,
      rowKey,
      identity: {
        sourceId: row.sourceId,
        sku: row.skuCode,
        spu: row.appSpu,
        color: row.color,
        size: row.size,
        category: row.category,
        imageUrl: row.image,
        cost: row.cost,
        pmcCategory: row.pmcCategory,
        firstOrderDate: row.firstOrderDate,
        enabledStatus: row.enabledStatus,
        productStatus: row.productStatus,
      },
      source: {
        snapshotDate: SNAPSHOT_DATE,
        ruleVersion: DAILY_INVENTORY_DECISION_RULE_VERSION,
        sourceVersions: { t1_sku_detail: baseVersion, t2_stock_sales: baseVersion },
        qualityStatus: 'pass',
        missingReasons: [],
        issues: [],
      },
      summary: {
        sales90d: skuSales90d,
        sales7d: skuSales7d,
        sales30d: skuSales30d,
        weightedDailySales: Number(skuWeightedDaily.toFixed(2)),
        available: skuAvail,
        inbound: skuInbound,
        production: skuProd,
        totalInventory: skuTotalInv,
        availableStockSalesRatio: skuSales30d > 0 ? Number((skuAvail / skuSales30d).toFixed(2)) : null,
        totalStockSalesRatio: skuSales30d > 0 ? Number((skuTotalInv / skuSales30d).toFixed(2)) : null,
        stockoutDate: thC.metrics.stockoutDate,
        availableAndInboundStockoutDate: thC.metrics.availableAndInboundStockoutDate,
        safetyStock: skuSafetyStock,
        inventoryStatus: skuInvStatus,
        currentMonthTarget: thC.target.currentMonth.value,
        nearTermTarget: thC.target.nearTerm.styleTarget,
        targetDifference: thC.suggestions.targetDifference,
        targetCompletionStatus: thC.target.completionStatus,
        targetJudgmentStatus: thC.target.judgmentStatus,
        styleSalesShare: {
          value: null,
          status: 'pending-confirmation',
          reason: '以款号多维分配比例为准',
        },
        trace: {
          sourceFields: ['totalAvailableStock', 'allocatedInTransit', 'productionInTransit'],
          formulas: {
            totalInventory: {
              description: '五站点总库存',
              formula: '本地库存 + 已分配在途 + 生产在途',
              steps: `${skuAvail} + ${skuInbound} + ${skuProd} = ${skuTotalInv}`,
            },
          },
        },
      },
      countries: decisionCountries,
      suggestions: {
        safetyReplenishment: Math.max(0, skuSafetyStock - skuTotalInv),
        targetGap: Math.max(0, (thC.target.nearTerm.allocatedTarget ?? 0) - skuTotalInv),
        stockSalesReorder: skuTotalOrder,
        siteSummaryOrder: skuTotalOrder,
        legacyOrderJudgment: skuTotalOrder > 0 ? '建议下单' : '暂不下单',
        status: 'candidate-only',
        reason: skuTotalOrder > 0 ? 'V10 四国补货推演产生建议下单量' : '当前供给覆盖安全周期',
      },
      alerts,
      quality: { status: 'pass', missingReasons: [], issues: [] },
    });

    if (skuInvStatus === '库存预警且需要补单' || skuInvStatus === '库存预警') {
      riskSkus.push({
        id: legacyRowId,
        skuCode: row.skuCode,
        appSpu: row.appSpu,
        color: row.color,
        size: row.size,
        category: row.category,
        inventoryStatus: skuInvStatus,
        totalAvailableStock: String(skuAvail),
        totalOrderStock: String(skuTotalOrder),
        sales7d: String(skuSales7d),
        sales30d: String(skuSales30d),
        thaiAvailableStock: String(thC.metrics.available),
        thaiAvailableStockRatio: String(thC.metrics.availableStockSalesRatio ?? 0),
        philippinesAvailableStock: String(phC.metrics.available),
        philippinesStockSalesRatio: String(phC.metrics.availableStockSalesRatio ?? 0),
        idAvailableStock: String(idC.metrics.available),
        idnAvailableStockRatio: String(idC.metrics.availableStockSalesRatio ?? 0),
        malaysiaAvailableStock: String(myC.metrics.available),
        malaysiaAvailableStockRatio: String(myC.metrics.availableStockSalesRatio ?? 0),
        vietnamAvailableStock: String(vnC.metrics.available),
        vietnamAvailableStockRatio: String(vnC.metrics.availableStockSalesRatio ?? 0),
        riskLevel: skuAvail <= 6 ? 'stockout' : skuInvStatus === '库存预警且需要补单' ? 'urgent' : 'warning',
      });
    }

    // Wide cells will be projected right after building the full fourCountryReplenishment snapshot below
    const cells: Record<string, string | number> = {
      image: row.image ?? '',
      appSpu: row.appSpu,
      skuCode: row.skuCode,
      size: row.size ?? '',
      color: row.color ?? '',
      category: row.category ?? '',
      cost: row.cost ?? 0,
      price30d: row.price30d ?? spec?.price ?? 0,
      appReorderTypePmcCategory: row.pmcCategory ?? '注塑',
      firstOrderDate: row.firstOrderDate ?? '',
      enabledStatus: row.enabledStatus ?? '启用',
      productStatus: row.productStatus ?? '在售',
      appOrderJudgment: skuTotalOrder > 0 ? '建议下单' : '暂不下单',
      dailySalesSafetyStock: Number(skuWeightedDaily.toFixed(2)),
      salesYesterday: row.salesYesterday,
      sales90d: skuSales90d,
      sales30d: skuSales30d,
      sales7d: skuSales7d,
      appStyleSalesShare: skuShareInSpu,
      trend: skuTrend === '-' ? '-' : Number(skuTrend.toFixed(3)),
      totalAvailableStock: skuAvail,
      availableStockSaleRatioMonthly: skuSales30d > 0 ? Number((skuAvail / skuSales30d).toFixed(2)) : 0,
      siteStockOutDay: thC.metrics.stockoutDate ?? '',
      allocatedInTransit: skuInbound,
      siteInTransitStockPossibleOutDay: thC.metrics.availableAndInboundStockoutDate ?? '',
      productionInTransit: skuProd,
      totalInventory: skuTotalInv,
      totalInventorySalesRatio: skuSales30d > 0 ? Number((skuTotalInv / skuSales30d).toFixed(2)) : 0,
      currentMonthStyleTarget: thC.target.currentMonth.value ?? 0,
      targetCompletionStatus: thC.target.completionStatus,
      targetJudgment: thC.target.judgmentStatus,
      appNearThreeMonthTarget: thC.target.nearTerm.styleTarget ?? 0,
      targetInventoryDifference: thC.suggestions.targetDifference ?? 0,
      safetyStock: skuSafetyStock,
      inventoryStatus: skuInvStatus,
      safetyStockReorderQty: Math.max(0, skuSafetyStock - skuTotalInv),
      totalOrderStock: skuTotalOrder,
      totalOrderStockSaleRatio: skuSales30d > 0 ? Number(((skuTotalInv + skuTotalOrder) / skuSales30d).toFixed(2)) : 0,
      siteSummaryOrder: skuTotalOrder,
      orderStockSaleRatioEstDaily: skuWeightedDaily > 0 ? Number(((skuTotalInv + skuTotalOrder) / (skuWeightedDaily * 30)).toFixed(2)) : 0,
      orderStockSaleRatio30d: skuSales30d > 0 ? Number(((skuTotalInv + skuTotalOrder) / skuSales30d).toFixed(2)) : 0,

      // Thailand
      overseasTotalStock: thC.metrics.available + thC.metrics.inbound,
      thailandDailySaleSafetyStock: thC.metrics.weightedDailySales,
      thailandSalesYesterday: row.thaiSalesYesterday,
      thailand90dSale: thC.metrics.sales90d,
      thailand30dSale: thC.metrics.sales30d,
      thailand7dSale: thC.metrics.sales7d,
      thaiPrice30d: row.thaiPrice30d ?? spec?.price ?? 0,
      thaiProductPosition: thC.productPosition.value ?? '保留',
      thaiSpuPosition: thC.productPosition.spuPosition ?? 'T1',
      thaiReorderType: row.pmcCategory ?? '注塑',
      thaiTrendChange: String(calculateTrend(thC.metrics.sales7d, thC.metrics.sales30d)),
      thaiAvailableStock: thC.metrics.available,
      thaiAvailableStockRatio: thC.metrics.availableStockSalesRatio ?? 0,
      thaiSiteStockOutDate: thC.metrics.stockoutDate ?? '',
      thaiOverseasInTransit: thC.metrics.inbound,
      thaiSiteInTransitStockOutDate: thC.metrics.availableAndInboundStockoutDate ?? '',
      thaiProductionInTransit: thC.metrics.production,
      thaiTotalStock: thC.metrics.totalInventory,
      thailandTotalStockSalesRatio: thC.metrics.totalStockSalesRatio ?? 0,
      thailandCurrentMonthStyleTarget: thC.target.currentMonth.value ?? 0,
      thailandTargetCompletion: thC.target.completionStatus,
      thailandTargetJudgment: thC.target.judgmentStatus,
      thailandNearThreeMonthTarget: thC.target.nearTerm.styleTarget ?? 0,
      thailandStockTargetDiffReorder: thC.suggestions.targetDifference ?? 0,
      thailandTargetDelivery: thC.suggestions.targetDelivery ?? 0,
      thaiSafetyStock: thC.metrics.safetyStock,
      thaiInventoryStatus: thC.metrics.inventoryStatus,
      thaiSafetyStockReorder: thC.suggestions.safetyReplenishment,
      thaiSafetyStockReplenish: thC.suggestions.safetyReplenishment,
      thailand4monthStockSalesReorderQty: thC.suggestions.stockSalesReorder,
      thailandReorderedStockSalesRatio: thC.suggestions.reorderedStockSalesRatio ?? 0,

      // Philippines
      philippinesOverseasTotalStock: phC.metrics.available + phC.metrics.inbound,
      philippinesDailySalesSafetyStock: phC.metrics.weightedDailySales,
      philippinesSalesYesterday: row.philippinesSalesYesterday,
      philippines90dSales: phC.metrics.sales90d,
      philippines30dSales: phC.metrics.sales30d,
      philippines7dSales: phC.metrics.sales7d,
      philippinesPrice30d: row.philippinesPrice30d ?? spec?.price ?? 0,
      philippinesProductPosition: phC.productPosition.value ?? '保留',
      philippinesSpuPosition: phC.productPosition.spuPosition ?? 'T1',
      philippinesReorderType: row.pmcCategory ?? '注塑',
      philippinesTrend: String(calculateTrend(phC.metrics.sales7d, phC.metrics.sales30d)),
      philippinesAvailableStock: phC.metrics.available,
      philippinesStockSalesRatio: phC.metrics.availableStockSalesRatio ?? 0,
      philippinesStockOutDay: phC.metrics.stockoutDate ?? '',
      philippinesOverseasInTransit: phC.metrics.inbound,
      phSiteInTransitStockRiskDay: phC.metrics.availableAndInboundStockoutDate ?? '',
      phProductionInTransit: phC.metrics.production,
      phTotalStock: phC.metrics.totalInventory,
      phTotalStockSalesRatio: phC.metrics.totalStockSalesRatio ?? 0,
      phMonthlyStyleTarget: phC.target.currentMonth.value ?? 0,
      phTargetCompletion: phC.target.completionStatus,
      phTargetJudgment: phC.target.judgmentStatus,
      philippinesNearThreeMonthTarget: phC.target.nearTerm.styleTarget ?? 0,
      phTargetStockDiffReorder: phC.suggestions.targetDifference ?? 0,
      phTargetDelivery: phC.suggestions.targetDelivery ?? 0,
      phSafetyStock: phC.metrics.safetyStock,
      phInventoryStatus: phC.metrics.inventoryStatus,
      phSafetyStockReorder: phC.suggestions.safetyReplenishment,
      phSafetyStockReplenish: phC.suggestions.safetyReplenishment,
      ph4mStockReorderQty: phC.suggestions.stockSalesReorder,
      phReorderStockRatio: phC.suggestions.reorderedStockSalesRatio ?? 0,

      // Indonesia
      idOverseaTotalStock: idC.metrics.available + idC.metrics.inbound,
      idDailySalesSafetyStock: idC.metrics.weightedDailySales,
      idSalesYesterday: row.indonesiaSalesYesterday,
      id90dSalesVolume: idC.metrics.sales90d,
      id30dSalesVolume: idC.metrics.sales30d,
      id7dSalesVolume: idC.metrics.sales7d,
      idPrice30d: row.indonesiaPrice30d ?? spec?.price ?? 0,
      idProductPosition: idC.productPosition.value ?? '保留',
      idSpuPosition: idC.productPosition.spuPosition ?? 'T1',
      idReorderType: row.pmcCategory ?? '注塑',
      idTrendChange: String(calculateTrend(idC.metrics.sales7d, idC.metrics.sales30d)),
      idAvailableStock: idC.metrics.available,
      idnAvailableStockRatio: idC.metrics.availableStockSalesRatio ?? 0,
      idnSiteStockOutDay: idC.metrics.stockoutDate ?? '',
      idnOverseasInTransit: idC.metrics.inbound,
      idnSiteInTransitStockOutDay: idC.metrics.availableAndInboundStockoutDate ?? '',
      idnProductionInTransit: idC.metrics.production,
      idnTotalStock: idC.metrics.totalInventory,
      idnTotalStockRatio: idC.metrics.totalStockSalesRatio ?? 0,
      idnMonthlyStyleTarget: idC.target.currentMonth.value ?? 0,
      idnTargetCompletion: idC.target.completionStatus,
      idnTargetJudgment: idC.target.judgmentStatus,
      idNearThreeMonthTarget: idC.target.nearTerm.styleTarget ?? 0,
      idTargetInventoryDiffReorder: idC.suggestions.targetDifference ?? 0,
      idTargetDelivery: idC.suggestions.targetDelivery ?? 0,
      idSafetyStock: idC.metrics.safetyStock,
      idInventoryStatus: idC.metrics.inventoryStatus,
      idSafetyStockReorder: idC.suggestions.safetyReplenishment,
      idSafetyStockReplenish: idC.suggestions.safetyReplenishment,
      id4mSrReorder: idC.suggestions.stockSalesReorder,
      idReorderSr: idC.suggestions.reorderedStockSalesRatio ?? 0,

      // Malaysia
      myOverseasTotalStock: myC.metrics.available + myC.metrics.inbound,
      malaysiaDailySalesSafetyStock: myC.metrics.weightedDailySales,
      malaysiaSalesYesterday: row.malaysiaSalesYesterday,
      malaysia90dSales: myC.metrics.sales90d,
      malaysia30dSales: myC.metrics.sales30d,
      malaysia7dSales: myC.metrics.sales7d,
      myPrice30d: row.malaysiaPrice30d ?? spec?.price ?? 0,
      malaysiaProductPosition: myC.productPosition.value ?? '保留',
      malaysiaSpuPosition: myC.productPosition.spuPosition ?? 'T1',
      malaysiaReorderType: row.pmcCategory ?? '注塑',
      malaysiaTrendChange: String(calculateTrend(myC.metrics.sales7d, myC.metrics.sales30d)),
      malaysiaAvailableStock: myC.metrics.available,
      malaysiaAvailableStockRatio: myC.metrics.availableStockSalesRatio ?? 0,
      malaysiaSiteStockOutDay: myC.metrics.stockoutDate ?? '',
      malaysiaOverseasInTransit: myC.metrics.inbound,
      malaysiaSiteInTransitStockPossibleOutOfStockDay: myC.metrics.availableAndInboundStockoutDate ?? '',
      malaysiaProductionInTransit: myC.metrics.production,
      malaysiaTotalInventory: myC.metrics.totalInventory,
      malaysiaTotalInventorySalesRatio: myC.metrics.totalStockSalesRatio ?? 0,
      malaysiaCurrentMonthStyleTarget: myC.target.currentMonth.value ?? 0,
      malaysiaTargetCompletionStatus: myC.target.completionStatus,
      malaysiaTargetJudgment: myC.target.judgmentStatus,
      malaysiaNearThreeMonthTarget: myC.target.nearTerm.styleTarget ?? 0,
      malaysiaTargetInventoryDifferenceReorder: myC.suggestions.targetDifference ?? 0,
      malaysiaTargetDelivery: myC.suggestions.targetDelivery ?? 0,
      malaysiaSafetyStock: myC.metrics.safetyStock,
      malaysiaInventoryStatus: myC.metrics.inventoryStatus,
      malaysiaSafetyStockReplenish: myC.suggestions.safetyReplenishment,
      malaysiaSafetyStockReplenish137: myC.suggestions.safetyReplenishment,
      malaysia4monthStockDemandReorder: myC.suggestions.stockSalesReorder,
      malaysiaReorderStockRatio: myC.suggestions.reorderedStockSalesRatio ?? 0,

      // Vietnam (Required for client snapshot schema verification!)
      vietnamOverseasTotalStock: vnC.metrics.available + vnC.metrics.inbound,
      vietnamDailySalesSafetyStock: vnC.metrics.weightedDailySales,
      vietnamSalesYesterday: row.vietnamSalesYesterday,
      vietnam90dSales: vnC.metrics.sales90d,
      vietnam30dSales: vnC.metrics.sales30d,
      vietnam7dSales: vnC.metrics.sales7d,
      vnPrice30d: row.vietnamPrice30d ?? spec?.price ?? 0,
      vietnamProductPosition: vnC.productPosition.value ?? '保留',
      vietnamSpuPosition: vnC.productPosition.spuPosition ?? 'T2',
      vietnamReorderType: row.pmcCategory ?? '注塑',
      vietnamTrendChange: String(calculateTrend(vnC.metrics.sales7d, vnC.metrics.sales30d)),
      vietnamAvailableStock: vnC.metrics.available,
      vietnamAvailableStockRatio: vnC.metrics.availableStockSalesRatio ?? 0,
      vietnamSiteStockOutDay: vnC.metrics.stockoutDate ?? '',
      vietnamOverseasInTransit: vnC.metrics.inbound,
      vietnamSiteInTransitStockPossibleOutOfStockDay: vnC.metrics.availableAndInboundStockoutDate ?? '',
      vietnamProductionInTransit: vnC.metrics.production,
      vietnamTotalInventory: vnC.metrics.totalInventory,
      vietnamTotalInventorySalesRatio: vnC.metrics.totalStockSalesRatio ?? 0,
      vietnamCurrentMonthStyleTarget: vnC.target.currentMonth.value ?? 0,
      vietnamTargetCompletionStatus: vnC.target.completionStatus,
      vietnamTargetJudgment: vnC.target.judgmentStatus,
      vietnamNearThreeMonthTarget: vnC.target.nearTerm.styleTarget ?? 0,
      vietnamTargetInventoryDifferenceReorder: vnC.suggestions.targetDifference ?? 0,
      vietnamTargetDelivery: vnC.suggestions.targetDelivery ?? 0,
      vietnamSafetyStock: vnC.metrics.safetyStock,
      vietnamInventoryStatus: vnC.metrics.inventoryStatus,
      vietnamSafetyStockReplenish: vnC.suggestions.safetyReplenishment,
      vietnamSafetyStockReplenish137: vnC.suggestions.safetyReplenishment,
      vietnam4monthStockDemandReorder: vnC.suggestions.stockSalesReorder,
      vietnamReorderStockRatio: vnC.suggestions.reorderedStockSalesRatio ?? 0,
    };

    sheetItems.push({ id: legacyRowId, cells });
  }

  // Group FCR rows into FourCountryReplenishmentBoard
  const rowsByStyle = new Map<string, FourCountryReplenishmentResultRow[]>();
  for (const r of fcrRows) {
    const list = rowsByStyle.get(r.styleCode) ?? [];
    list.push(r);
    rowsByStyle.set(r.styleCode, list);
  }
  const boardStyles: FourCountryReplenishmentBoardStyle[] = [...rowsByStyle.entries()].map(([styleCode, styleRows]) => {
    const countries = {} as Record<ReplenishmentV9CountryCode, FourCountryReplenishmentBoardCountry>;
    const byColor = new Map<string, FourCountryReplenishmentResultRow[]>();
    for (const sr of styleRows) {
      const list = byColor.get(sr.color) ?? [];
      list.push(sr);
      byColor.set(sr.color, list);
    }
    for (const cc of REPLENISHMENT_V9_COUNTRIES) {
      const styleAgg = summarizeGroupRows(styleRows, cc, SNAPSHOT_DATE, endDate, cutDate);
      const colors = [...byColor.entries()].map(([color, colorRows]) => {
        const colAgg = summarizeGroupRows(colorRows, cc, SNAPSHOT_DATE, endDate, cutDate);
        return {
          color,
          skus: colorRows.map((x) => x.sku),
          metrics: colAgg.metrics,
          poolStock: colAgg.poolStock,
          poolBands: colAgg.poolBands,
          poolIncludesEliminated: colAgg.poolIncludesEliminated,
          arrivals: colAgg.arrivals,
          batches: colAgg.batches,
          colorRisk: computePoolRiskLabel(colorRows, cc, colAgg.metrics),
        };
      });
      countries[cc] = {
        skus: styleRows.map((x) => x.sku),
        metrics: styleAgg.metrics,
        poolStock: styleAgg.poolStock,
        poolBands: styleAgg.poolBands,
        poolIncludesEliminated: styleAgg.poolIncludesEliminated,
        arrivals: styleAgg.arrivals,
        batches: styleAgg.batches,
        colorRisk: computePoolRiskLabel(styleRows, cc, styleAgg.metrics),
        colors,
      };
    }
    return {
      styleCode,
      category: styleRows[0]?.category ?? '女鞋',
      image: shoeImageUrl(styleCode, styleRows[0]?.color ?? '经典黑'),
      countries,
    };
  });

  const boardNewShipments: FourCountryReplenishmentNewShipment[] = fcrRows
    .filter((r) => r.newProduct && r.production.batches.length > 0)
    .map((r) => {
      const b = r.production.batches[0];
      return {
        sku: r.sku,
        styleCode: r.styleCode,
        color: r.color,
        size: r.size,
        source: r.newProductSource ?? '池内新品',
        shipmentDate: b?.shipmentDate ?? addIsoDays(SNAPSHOT_DATE, 10),
        estimatedDate: false,
        quantity: r.production.totalQuantity,
        supplier: specBySpu.get(r.styleCode)?.factory ?? DEFAULT_MOLDING_FACTORIES[0],
        status: '排产中',
        overdue: false,
        arrivals: {
          TH: addIsoDays(SNAPSHOT_DATE, 35),
          PH: addIsoDays(SNAPSHOT_DATE, 35),
          ID: addIsoDays(SNAPSHOT_DATE, 40),
          MY: addIsoDays(SNAPSHOT_DATE, 40),
        },
      };
    });

  const board: FourCountryReplenishmentBoard = {
    projectionVersion: FOUR_COUNTRY_REPLENISHMENT_BOARD_VERSION,
    styles: boardStyles,
    newShipments: boardNewShipments,
  };

  const fourCountryReplenishment: FourCountryReplenishmentSnapshot = {
    status: 'ready',
    contractVersion: FOUR_COUNTRY_REPLENISHMENT_SNAPSHOT_CONTRACT_VERSION,
    simulation: {
      growthByCountry,
      growthTail: 'carry_last',
      mode: 'v10_dual_track',
      effectiveTargetsByStyleCountry,
    },
    ruleVersion: REPLENISHMENT_V10_RULE_VERSION,
    version: baseVersion,
    baseDate: SNAPSHOT_DATE,
    endDate,
    cutDate,
    judgmentDates: {
      TH: addIsoDays(SNAPSHOT_DATE, REPLENISHMENT_V9_PARAMETERS.logisticsDays.TH),
      PH: addIsoDays(SNAPSHOT_DATE, REPLENISHMENT_V9_PARAMETERS.logisticsDays.PH),
      ID: addIsoDays(SNAPSHOT_DATE, REPLENISHMENT_V9_PARAMETERS.logisticsDays.ID),
      MY: addIsoDays(SNAPSHOT_DATE, REPLENISHMENT_V9_PARAMETERS.logisticsDays.MY),
    },
    orderDates,
    rows: fcrRows,
    issues: [],
    board,
  };

  for (let i = 0; i < fcrRows.length && i < sheetItems.length; i += 1) {
    const wideCells = projectFourCountryReplenishmentWideCells(fourCountryReplenishment, fcrRows[i]);
    const targetCells = sheetItems[i].cells;
    for (const [k, v] of Object.entries(wideCells)) {
      if (typeof v === 'string' || typeof v === 'number') {
        targetCells[k] = v;
      } else if (v === null) {
        targetCells[k] = '';
      }
    }
  }

  const summary: Summary = {
    snapshotDate: SNAPSHOT_DATE,
    skuCount: sheetItems.length,
    totalAvailable,
    overseasStock: totalAvailable + totalOverseas,
    allocatedInTransit: totalOverseas,
    productionInTransit: totalProduction,
    totalInventory: totalAvailable + totalOverseas + totalProduction,
    totalOrderStock: totalOrderStockSum,
    siteSummaryOrder: totalOrderStockSum,
    availableStockSalesRatio: totalSales30d > 0 ? Number((totalAvailable / totalSales30d).toFixed(2)) : 0,
    salesYesterday: totalSalesYesterday,
    sales7d: totalSales7d,
    sales30d: totalSales30d,
    riskSkuCount: riskSkus.length,
    reorderSkuCount,
    totalCost: Number(totalCostSum.toFixed(2)),
    avgCost: costCount > 0 ? Number((totalCostSum / costCount).toFixed(2)) : 0,
    maxCost,
    minCost: Number.isFinite(minCost) ? minCost : 0,
    availableInventoryValue: Math.round(availableValue),
    costCoverageSkuCount: costCount,
    costCoverageAvailable: totalAvailable,
    slowMovingSkuCount: slowMovingCount,
    thai: {
      available: countryAgg.thailandAvailable,
      inTransit: countryAgg.thailandInTransit,
      overseas: countryAgg.thailandAvailable + countryAgg.thailandInTransit,
    },
  };

  const countryStats: CountryStats = countryAgg;

  const qualityAudit: DecisionDataQualityAuditV2 = {
    contractVersion: DAILY_INVENTORY_DECISION_CONTRACT_VERSION,
    ruleVersion: DAILY_INVENTORY_DECISION_RULE_VERSION,
    status: 'pass' as DecisionQualityStatusV2,
    totalRows: decisionRows.length,
    validRows: decisionRows.length,
    totalCountryRows: decisionRows.length * 5,
    coverage: {
      cost: { covered: costCount, total: decisionRows.length, rate: 1 },
      target: { covered: decisionRows.length, total: decisionRows.length, rate: 1 },
      allocation: { covered: decisionRows.length, total: decisionRows.length, rate: 1 },
      productPosition: { covered: decisionRows.length, total: decisionRows.length, rate: 1 },
    },
    issueCounts: {},
    issueCount: 0,
    issueSamples: [],
    duplicateInputGroups: [],
    allocationTotalMismatches: [],
    productionAllocation: {
      poolTotal: totalProduction,
      allocatedTotal: totalProduction,
      unallocatedTotal: 0,
      missingSkuCount: 0,
      missingPoolTotal: 0,
      status: 'pass',
    },
  };

  const decisionsV2: DailyInventoryDecisionSnapshotV2 = {
    contractVersion: DAILY_INVENTORY_DECISION_CONTRACT_VERSION,
    version: baseVersion,
    snapshotDate: SNAPSHOT_DATE,
    total: decisionRows.length,
    quality: qualityAudit,
    rows: decisionRows,
  };

  const sheet: Sheet = {
    source: 'opsgrid-demo-engine',
    loadedAt: GENERATED_AT,
    version: baseVersion,
    total: sheetItems.length,
    columns: DAILY_INVENTORY_COLUMNS.map(({ key, label, group, type }) => ({
      key,
      label,
      group,
      type,
    })),
    items: sheetItems,
  };

  const dataFreshness: DataFreshness = {
    snapshotDate: SNAPSHOT_DATE,
    sourceSnapshotAt: GENERATED_AT,
    generatedAt: GENERATED_AT,
    latestSourceSyncAt: GENERATED_AT,
    degradedSources: [],
    sources: [
      { name: '表1·SKU档案与成本', recordCount: table1Sku.length, dataDate: SNAPSHOT_DATE, syncedAt: GENERATED_AT, version: baseVersion },
      { name: '表2·五站库存与销量', recordCount: table2StockSales.length, dataDate: SNAPSHOT_DATE, syncedAt: GENERATED_AT, version: baseVersion },
      { name: '表4·海外在途明细', recordCount: table4InTransit.length, dataDate: SNAPSHOT_DATE, syncedAt: GENERATED_AT, version: baseVersion },
      { name: '表5A·生产在途汇总', recordCount: table5aPurchaseSummary.length, dataDate: SNAPSHOT_DATE, syncedAt: GENERATED_AT, version: baseVersion },
      { name: '表5B·采购质检履约', recordCount: table5bPurchaseDetails.length, dataDate: SNAPSHOT_DATE, syncedAt: GENERATED_AT, version: baseVersion },
    ],
  };

  const manifest: SnapshotManifest = {
    maintenanceFingerprint: 'mnt-fp-0001',
    sourceMirrorFingerprint: 'src-fp-0001',
    forcedMixedBatches: false,
    schemaVersion: SCHEMA_VERSION,
    decisionRuleVersion: DAILY_INVENTORY_DECISION_RULE_VERSION,
    fourCountryReplenishmentStatus: 'ready',
    fourCountryReplenishmentCalculationVersion: FOUR_COUNTRY_REPLENISHMENT_CALCULATION_VERSION,
    version: baseVersion,
    snapshotDate: SNAPSHOT_DATE,
    sourceSnapshotAt: GENERATED_AT,
    generatedAt: GENERATED_AT,
    ready: true,
    readyAt: GENERATED_AT,
    activeVersion: baseVersion,
    activeVersionUpdatedAt: GENERATED_AT,
    latestVersion: baseVersion,
    styleLocationVersion: 'loc-v1',
    isRefreshing: false,
    nextSyncAt: addIsoDays(SNAPSHOT_DATE, 1) + 'T00:05:30.000Z',
    scheduleConfig: { ...DEFAULT_SYNC_SCHEDULE_CONFIG, updatedAt: GENERATED_AT, updatedBy: 'Alex Chen' },
    degradedSources: [],
    sources: dataFreshness.sources.map((s) => ({
      name: s.name,
      version: baseVersion,
      recordCount: s.recordCount,
      dataDate: s.dataDate,
      syncedAt: s.syncedAt,
    })),
  };

  const pipeline: PipelineDetailsDto = {
    version: baseVersion,
    snapshotDate: SNAPSHOT_DATE,
    inTransit: table4InTransit,
    purchaseSummary: table5aPurchaseSummary,
    purchaseDetails: table5bPurchaseDetails,
  };

  const calculationAudit: CalculationAudit = {
    storedAvailable: totalAvailable,
    computedAvailable: totalAvailable,
    storedInTransit: totalOverseas,
    computedInTransit: totalOverseas,
    storedProduction: totalProduction,
    computedProduction: totalProduction,
    differences: { available: 0, inTransit: 0, production: 0 },
    matches: true,
  };

  const snapshot: DailyInventorySnapshot = {
    manifest,
    sheet,
    summary,
    countryStats,
    riskSkus,
    configs,
    calculationAudit,
    dataFreshness,
    decisionsV2,
    fourCountryReplenishment,
  };

  // Build 14 historical snapshot trend days for charts & historical comparison
  const historyTrends: DemoSnapshotTrendPoint[] = [];
  for (let d = 13; d >= 0; d -= 1) {
    const dt = addIsoDays(SNAPSHOT_DATE, -d);
    const wave = 1 - d * 0.012 + Math.sin(d * 0.7) * 0.025;
    const trendVersion = d === 0 ? baseVersion : `opsgrid-${dt}-v1@seed`;
    historyTrends.push({
      version: trendVersion,
      snapshotDate: dt,
      generatedAt: `${dt}T08:30:00.000Z`,
      summary: {
        ...summary,
        snapshotDate: dt,
        totalAvailable: Math.round(summary.totalAvailable * wave),
        totalInventory: Math.round(summary.totalInventory * wave),
        sales7d: Math.round(summary.sales7d * (0.94 + Math.cos(d * 0.6) * 0.08)),
        sales30d: Math.round(summary.sales30d * wave),
      },
      countryStats: {
        ...countryStats,
        thailandAvailable: Math.round(countryStats.thailandAvailable * wave),
        philippinesAvailable: Math.round(countryStats.philippinesAvailable * wave),
        indonesiaAvailable: Math.round(countryStats.indonesiaAvailable * wave),
        malaysiaAvailable: Math.round(countryStats.malaysiaAvailable * wave),
        vietnamAvailable: Math.round((countryStats.vietnamAvailable ?? 0) * wave),
      },
    });
  }

  const targetWorkbookSales = buildTargetWorkbookSales(
    baseVersion,
    SNAPSHOT_DATE,
    sheetItems,
    null,
  );

  const colorReviewConfig: ColorReviewNotificationConfig = {
    title: DEFAULT_COLOR_REVIEW_TITLE,
    template: DEFAULT_COLOR_REVIEW_TEMPLATE,
    destinations: [{ type: 'group', id: 'bot:default', name: '每日库销群机器人' }],
    countryDestinations: {
      TH: [{ type: 'group', id: 'bot:th-ops', name: '泰国运营推送机器人' }],
    },
    globalDestinations: [{ type: 'group', id: 'bot:default', name: '每日库销群机器人' }],
    scheduleDays: [5, 20],
    divergenceThreshold: 10,
    thresholdFewColors: 10,
    thresholdManyColors: 5,
  };

  return {
    baseDate: SNAPSHOT_DATE,
    initialVersion: baseVersion,
    snapshot,
    pipeline,
    deliveryTracking,
    fourCountryReplenishment,
    allocations,
    configs,
    styleLocations,
    targets,
    targetWorkbookSales,
    sizeCurves,
    colorRatios,
    newProductOrders,
    moldingRules,
    historyTrends,
    table1Sku,
    table2StockSales,
    table4InTransit,
    table5aPurchaseSummary,
    table5bPurchaseDetails,
    colorReviewConfig,
  };
}
