import { addV9Days } from '@shared/daily-inventory-semantics';
import {
  FOUR_COUNTRY_REPLENISHMENT_BOARD_VERSION,
  type FourCountryReplenishmentBoardGroup,
  type FourCountryReplenishmentBoardMetrics,
  type FourCountryReplenishmentInventoryBand,
  type FourCountryReplenishmentWarningFilter,
  FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS,
} from '@shared/four-country-replenishment-board';
import {
  countFourCountryReplenishmentActionWarnings,
  fourCountryReplenishmentMatchesWarning,
  isFourCountryReplenishmentActionJudgmentPaused,
  summarizeFourCountryReplenishmentBoardRows,
} from '@shared/four-country-replenishment-board-presentation';
import {
  reconstructFourCountryReplenishmentChart,
  type FourCountryReplenishmentChartData,
} from '@shared/four-country-replenishment-simulation';
import {
  REPLENISHMENT_V9_COUNTRIES,
  type FourCountryReplenishmentResultRow,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
  type ReplenishmentV9WaterfallResult,
} from '@shared/replenishment-v9';
import {
  compareReplenishmentSizesAsc,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
  normalizeStyleLookupKey,
} from '@shared/style-code-format';
import { getActiveLocale, tStatic } from '@/i18n';
import { isFourCountryWaterfallDanger } from '../../four-country-replenishment-display-status';
import type {
  FourCountryReplenishmentColorTableRow,
  FourCountryReplenishmentControlTowerKpis,
  FourCountryReplenishmentCountryView,
  FourCountryReplenishmentDeepLinkParams,
  FourCountryReplenishmentEntry,
  FourCountryReplenishmentFacetCounts,
  FourCountryReplenishmentGroupFilter,
  FourCountryReplenishmentPageFilters,
  FourCountryReplenishmentShortMode,
  FourCountryReplenishmentSort,
  FourCountryReplenishmentStatusFilter,
  FourCountryReplenishmentStyleTableRow,
  FourCountryReplenishmentStyleView,
  FourCountryReplenishmentTabCounts,
} from '../types';

export const FOUR_COUNTRY_TIERS = ['all', 'T0', 'T1', 'T2', '新品', '淘汰', '礼品', '未找到', '无'] as const;
export const FOUR_COUNTRY_CORE_TIERS = ['all', 'T0', 'T1', 'T2', '新品', '淘汰'] as const;
export const FOUR_COUNTRY_SECONDARY_TIERS = ['礼品', '未找到', '无'] as const;

export const FOUR_COUNTRY_GROUPS: ReadonlyArray<readonly [FourCountryReplenishmentGroupFilter, string]> = [
  ['all', '全部'],
  ['has', '本地有货'],
  ['none', '本地无货'],
  ['live', '有在售'],
  ['dead', '含有整款淘汰'],
];

export const FOUR_COUNTRY_STATUSES: ReadonlyArray<readonly [FourCountryReplenishmentStatusFilter, string]> = [
  ['all', '全部状态'],
  ['now', '当前已缺货'],
  ['soon', '30天内断货'],
  ['safe', '不断货'],
];

export const FOUR_COUNTRY_SORTS: ReadonlyArray<readonly [FourCountryReplenishmentSort, string]> = [
  ['lost', '丢单最多'],
  ['firstOrderDate', '首次下单顺序'],
  ['first', '断货最早'],
  ['production', '生产量最大'],
];

export const FOUR_COUNTRY_REPLENISHMENT_DEFAULT_FILTERS: FourCountryReplenishmentPageFilters = {
  search: '',
  tier: 'all',
  group: 'all',
  status: 'all',
  warning: 'all',
  sort: 'lost',
  targetTooLowOnly: false,
  waterfallDangerOnly: false,
  currentStockoutOnly: false,
};

export { formatBoardNumber } from '@/components/business-ui/DualTrackInventoryChart/format-board-number';

export const SUPPORTED_FOUR_COUNTRY_PROJECTION_VERSIONS = [
  FOUR_COUNTRY_REPLENISHMENT_BOARD_VERSION,
  'four-country-replenishment-projection-v3',
] as const;

export function hasCompatibleFourCountryReplenishmentBoard(
  snapshot: FourCountryReplenishmentSnapshot,
): boolean {
  const object = (value: unknown): value is Record<string, unknown> =>
    Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const numbers = (value: unknown): value is number[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isFinite(item));
  const strings = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');
  const bands = (value: unknown) =>
    strings(value) && value.every((item) => ['safe', 'warning', 'out', 'unknown'].includes(item));
  const light = Boolean(
    snapshot.simulation &&
      ['monthly_only', 'carry_next_month', 'carry_last'].includes(snapshot.simulation.growthTail) &&
      ['TH', 'PH', 'ID', 'MY'].every((country) => {
        const curve = snapshot.simulation!.growthByCountry[country as ReplenishmentV9CountryCode];
        return (
          curve &&
          object(curve.cumulativeByMonth) &&
          Object.values(curve.cumulativeByMonth).every(
            (value) => typeof value === 'number' && Number.isFinite(value),
          ) &&
          Number.isFinite(curve.lastFactor)
        );
      }),
  );
  const days = Math.round((Date.parse(snapshot.endDate) - Date.parse(snapshot.baseDate)) / 86400000) + 1;
  const metrics = (value: unknown) =>
    object(value) &&
    [
      'skuCount',
      'retainedSkuCount',
      'eliminatedSkuCount',
      'holdSkuCount',
      'localStock',
      'transitQuantity',
      'realDaily',
      'sales30d',
      'allocated',
      'currentStockoutCount',
      'cannotReachCutCount',
      'stockoutCount',
      'stockoutWarningCount',
      'cutStockoutDays',
      'maxStockoutDays',
      'cutLostSales',
      'lostSales',
      'eliminatedLocalStock',
      'eliminatedTransitQuantity',
    ].every((key) => typeof value[key] === 'number' && Number.isFinite(value[key])) &&
    ['firstStockoutDate', 'sellUntilDate', 'mainArrivalDate'].every(
      (key) => value[key] === null || typeof value[key] === 'string',
    ) &&
    typeof value.sellUntilCapped === 'boolean' &&
    strings(value.tiers) &&
    object(value.warnings);
  const group = (value: unknown) =>
    object(value) &&
    strings(value.skus) &&
    metrics(value.metrics) &&
    (light ||
      (numbers(value.poolStock) &&
        value.poolStock.length === days &&
        bands(value.poolBands) &&
        (value.poolBands as string[]).length === days)) &&
    typeof value.poolIncludesEliminated === 'boolean' &&
    typeof value.colorRisk === 'string' &&
    Array.isArray(value.arrivals) &&
    value.arrivals.every(
      (item) =>
        object(item) &&
        typeof item.date === 'string' &&
        typeof item.quantity === 'number' &&
        ['transit', 'production'].includes(String(item.source)),
    ) &&
    Array.isArray(value.batches) &&
    value.batches.every(
      (item) =>
        object(item) &&
        typeof item.shipmentDate === 'string' &&
        typeof item.arrivalDate === 'string' &&
        typeof item.quantity === 'number',
    );
  return (
    (SUPPORTED_FOUR_COUNTRY_PROJECTION_VERSIONS as readonly string[]).includes(
      snapshot.board?.projectionVersion ?? '',
    ) &&
    Array.isArray(snapshot.board?.styles) &&
    Number.isFinite(days) &&
    days > 0 &&
    snapshot.board!.styles.every(
      (style) =>
        object(style) &&
        typeof style.styleCode === 'string' &&
        typeof style.image === 'string' &&
        object(style.countries) &&
        ['TH', 'PH', 'ID', 'MY'].every((country) => {
          const value = style.countries[country as ReplenishmentV9CountryCode];
          return (
            group(value) &&
            Array.isArray(value.colors) &&
            value.colors.every((color) => group(color) && typeof color.color === 'string')
          );
        }),
    ) &&
    Array.isArray(snapshot.board?.newShipments) &&
    snapshot.board!.newShipments.every(
      (value) =>
        object(value) &&
        ['sku', 'styleCode', 'color', 'size', 'shipmentDate', 'supplier', 'status'].every(
          (key) => typeof value[key] === 'string',
        ) &&
        ['池内新品', '池外新品'].includes(value.source) &&
        typeof value.quantity === 'number' &&
        object(value.arrivals) &&
        ['TH', 'PH', 'ID', 'MY'].every(
          (country) => typeof value.arrivals[country as ReplenishmentV9CountryCode] === 'string',
        ),
    ) &&
    Array.isArray(snapshot.rows) &&
    snapshot.rows.every(
      (row) =>
        object(row) &&
        object(row.countries) &&
        Object.values(row.countries).length === 4 &&
        ['TH', 'PH', 'ID', 'MY'].every((country) => {
          const value = row.countries[country as ReplenishmentV9CountryCode]?.boardMetrics;
          const state = row.countries[country as ReplenishmentV9CountryCode];
          return (
            object(value) &&
            (light ||
              (bands(value.dailyBands) &&
                (value.dailyBands as string[]).length === days &&
                Array.isArray(state.trajectory) &&
                state.trajectory.length === days &&
                state.trajectory.every((tuple) => numbers(tuple) && tuple.length === 4))) &&
            ['sales30d', 'cutStockoutDays', 'cutLostSales', 'maxStockoutDays', 'closingStock'].every(
              (key) => typeof value[key] === 'number' && Number.isFinite(value[key]),
            ) &&
            ['cannotReachCut', 'sellUntilCapped'].every((key) => typeof value[key] === 'boolean') &&
            Array.isArray(state.transitArrivals) &&
            typeof value.overCoverage === 'boolean' &&
            (value.coverageDays === null || typeof value.coverageDays === 'number')
          );
        }),
    )
  );
}

export function fourCountryReplenishmentIsCompleteGroup(
  rows: readonly FourCountryReplenishmentResultRow[],
  projection?: FourCountryReplenishmentBoardGroup,
): boolean {
  if (!projection || projection.skus.length !== rows.length) return false;
  const selected = new Set(rows.map((row) => row.sku));
  return projection.skus.every((sku) => selected.has(sku));
}

function enrichSummaryMetrics(
  base: FourCountryReplenishmentBoardMetrics,
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
): FourCountryReplenishmentBoardMetrics {
  const active = rows
    .map((row) => row.countries[country])
    .filter((value) => value.risk.status !== 'ELIMINATED');
  const rhythmDaily =
    base.rhythmDaily ??
    active.reduce(
      (sum, value) => sum + (value.rhythmDaily ?? value.rhythmMetrics?.rhythmDaily ?? value.realDaily),
      0,
    );
  const rhythmDates = active
    .map((value) => value.rhythmMetrics?.rhythmStockoutDate)
    .filter((date): date is string => Boolean(date))
    .sort();
  const rhythmStockoutDate = base.rhythmStockoutDate ?? rhythmDates[0] ?? null;
  const targetTooLowCount =
    base.targetTooLowCount ??
    active.filter((value) =>
      Boolean(value.targetTooLow || value.rhythmMetrics?.targetTooLow || value.orderPlan?.targetTooLow),
    ).length;

  return {
    ...base,
    rhythmDaily,
    rhythmStockoutDate,
    targetTooLowCount,
  };
}

function groupMetrics(
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
  projection?: FourCountryReplenishmentBoardGroup,
): FourCountryReplenishmentBoardMetrics {
  if (fourCountryReplenishmentIsCompleteGroup(rows, projection) && projection) {
    if (typeof projection.metrics.orderQuantity === 'number') {
      return enrichSummaryMetrics(projection.metrics, rows, country);
    }
    return enrichSummaryMetrics(
      {
        ...summarizeFourCountryReplenishmentBoardRows(rows, country),
        ...projection.metrics,
      },
      rows,
      country,
    );
  }
  return enrichSummaryMetrics(summarizeFourCountryReplenishmentBoardRows(rows, country), rows, country);
}

/** 按 I1 规则比较同组行顺序（color -> size 数字升序 -> sku）。 */
export function sortStyleGroupRowsAsc(
  rows: readonly FourCountryReplenishmentResultRow[],
): FourCountryReplenishmentResultRow[] {
  const sortLocale = getActiveLocale() === 'en' ? 'en' : 'zh-CN';
  return [...rows].sort((a, b) => {
    const colorCmp = String(a.color ?? '').localeCompare(String(b.color ?? ''), sortLocale);
    if (colorCmp !== 0) return colorCmp;
    const sizeCmp = compareReplenishmentSizesAsc(a.size, b.size);
    if (sizeCmp !== 0) return sizeCmp;
    return normalizeStyleLookupKey(a.sku).localeCompare(normalizeStyleLookupKey(b.sku), 'en');
  });
}

export function isEntryTargetTooLow(
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
): boolean {
  const state = row.countries[country];
  if (!state) return false;
  return Boolean(
    state.targetTooLow ||
      state.rhythmMetrics?.targetTooLow ||
      state.orderPlan?.targetTooLow ||
      row.production.batches.some((batch) => Boolean(batch.targetTooLowByCountry?.[country])),
  );
}

export function isEntryWaterfallDanger(
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
): boolean {
  return row.production.batches.some(
    (batch) => batch.allocated[country] > 0 && isFourCountryWaterfallDanger(batch.level),
  );
}

export function getEntryPrimaryWaterfall(
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
): { level: ReplenishmentV9WaterfallResult['level']; leveledEndDate: string | null } | null {
  const allocatedBatches = row.production.batches.filter((batch) => batch.allocated[country] > 0);
  const candidates = allocatedBatches.length > 0 ? allocatedBatches : row.production.batches;
  if (!candidates.length) return null;
  const order: ReplenishmentV9WaterfallResult['level'][] = [
    'BELOW_20',
    '20',
    '30',
    '40',
    '50',
    '60',
    '90',
    'FULL',
    'NO_NEED',
  ];
  let worst = candidates[0];
  for (const batch of candidates) {
    if (order.indexOf(batch.level) < order.indexOf(worst.level)) {
      worst = batch;
    }
  }
  return {
    level: worst.level,
    leveledEndDate: worst.leveledEndDate ?? null,
  };
}

export function fourCountryReplenishmentIsShortEntry(
  { row, country }: FourCountryReplenishmentEntry,
  mode: FourCountryReplenishmentShortMode = 'peak',
): boolean {
  const value = row.countries[country];
  if (!value || ['ELIMINATED', 'HOLD', 'NO_SALES', 'REVIEW_REQUIRED'].includes(value.risk.status)) {
    return false;
  }
  if (mode === 'now') return value.currentStockout;
  if (mode === 'peak') return ['断货', '断货预警'].includes(value.packageStatus ?? '');
  return true;
}

/** Tab角标仅受全局SKU与国家范围影响，各页内筛选不能串到其他Tab。 */
export function countFourCountryReplenishmentTabs(
  snapshot: FourCountryReplenishmentSnapshot,
  rows: readonly FourCountryReplenishmentResultRow[],
  countries: readonly ReplenishmentV9CountryCode[],
): FourCountryReplenishmentTabCounts {
  const mainRows: FourCountryReplenishmentResultRow[] = [];
  const styleSet = new Set<string>();
  const allowedSkus = new Set<string>();
  let poolCount = 0;

  for (const row of rows) {
    allowedSkus.add(row.sku);
    if (row.newProductSource === '池外新品') continue;
    mainRows.push(row);
    styleSet.add(row.styleCode);
    if (!row.newProduct && row.production.totalQuantity > 0 && row.production.unallocatedQuantity > 0) {
      poolCount += 1;
    }
  }

  let warningCount = 0;
  let shortCount = 0;
  const entryCount = mainRows.length * countries.length;

  for (const row of mainRows) {
    for (const country of countries) {
      warningCount += countFourCountryReplenishmentActionWarnings(row, country);
      if (fourCountryReplenishmentIsShortEntry({ row, country })) {
        shortCount += 1;
      }
    }
  }

  const newSkuSet = new Set<string>();
  for (const shipment of snapshot.board?.newShipments ?? []) {
    if (allowedSkus.has(shipment.sku)) {
      newSkuSet.add(shipment.sku);
    }
  }

  return {
    cards: styleSet.size,
    warnings: warningCount,
    short: shortCount,
    new: newSkuSet.size,
    pool: poolCount,
    plan: entryCount,
    allocation: entryCount,
    orders: entryCount,
  };
}

export function buildFourCountryReplenishmentStyleViews(
  snapshot: FourCountryReplenishmentSnapshot,
  entries: readonly FourCountryReplenishmentEntry[],
): FourCountryReplenishmentStyleView[] {
  const projections = new Map(snapshot.board?.styles.map((style) => [style.styleCode, style]));
  const styles = new Map<string, Map<ReplenishmentV9CountryCode, FourCountryReplenishmentResultRow[]>>();

  for (const entry of entries) {
    let countries = styles.get(entry.row.styleCode);
    if (!countries) {
      countries = new Map<ReplenishmentV9CountryCode, FourCountryReplenishmentResultRow[]>();
      styles.set(entry.row.styleCode, countries);
    }
    let countryRows = countries.get(entry.country);
    if (!countryRows) {
      countryRows = [];
      countries.set(entry.country, countryRows);
    }
    countryRows.push(entry.row);
  }

  return [...styles].map(([styleCode, countries]) => {
    const projection = projections.get(styleCode);
    const uniqueRowsMap = new Map<string, FourCountryReplenishmentResultRow>();
    for (const countryRows of countries.values()) {
      for (const row of countryRows) {
        if (!uniqueRowsMap.has(row.sku)) {
          uniqueRowsMap.set(row.sku, row);
        }
      }
    }
    const allRows = sortStyleGroupRowsAsc([...uniqueRowsMap.values()]);

    return {
      styleCode,
      category: allRows[0]?.category ?? '',
      image: projection?.image ?? '',
      rows: allRows,
      countries: [...countries].map(([country, rawCountryRows]) => {
        const countryRows = sortStyleGroupRowsAsc(rawCountryRows);
        const colorGroups = new Map<string, FourCountryReplenishmentResultRow[]>();
        for (const row of countryRows) {
          let list = colorGroups.get(row.color);
          if (!list) {
            list = [];
            colorGroups.set(row.color, list);
          }
          list.push(row);
        }
        return {
          country,
          rows: countryRows,
          metrics: groupMetrics(countryRows, country, projection?.countries[country]),
          projection: projection?.countries[country],
          colors: [...colorGroups.entries()].map(([color, colorRows]) => {
            const colorProjection = projection?.countries[country].colors.find(
              (group) => group.color === color,
            );
            return {
              color,
              rows: colorRows,
              metrics: groupMetrics(colorRows, country, colorProjection),
              projection: colorProjection,
            };
          }),
        };
      }),
    };
  });
}

function resolveColorRiskForGroup(
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
  metrics: FourCountryReplenishmentBoardMetrics,
  projection?: FourCountryReplenishmentBoardGroup,
): FourCountryReplenishmentBoardGroup['colorRisk'] {
  if (fourCountryReplenishmentIsCompleteGroup(rows, projection) && projection?.colorRisk) {
    return projection.colorRisk;
  }
  if (isFourCountryReplenishmentActionJudgmentPaused(rows, country)) return '特殊情况';
  if (metrics.retainedSkuCount === 0) return '该色全淘汰';
  if (metrics.realDaily <= 0) return '无销量不可判';
  if (metrics.cannotReachCutCount >= metrics.retainedSkuCount && metrics.retainedSkuCount > 0) {
    return '该色断货';
  }
  if (metrics.cannotReachCutCount > 0) return '该色断码';
  return '未预计断码';
}

export function buildFourCountryReplenishmentStyleTableRows(
  snapshot: FourCountryReplenishmentSnapshot,
  entries: readonly FourCountryReplenishmentEntry[],
): FourCountryReplenishmentStyleTableRow[] {
  const styles = buildFourCountryReplenishmentStyleViews(snapshot, entries);
  return styles.flatMap((style) =>
    style.countries.map((countryView) => {
      const country = countryView.country;
      let warningSkuCount = 0;
      let actionWarningCount = 0;
      let targetTooLowCount = 0;
      let waterfallDangerCount = 0;
      const batchKeys = new Set<string>();

      for (const row of countryView.rows) {
        const state = row.countries[country];
        if (state.risk.warnings.length > 0 || ['HOLD', 'REVIEW_REQUIRED'].includes(state.risk.status)) {
          warningSkuCount += 1;
        }
        actionWarningCount += countFourCountryReplenishmentActionWarnings(row, country);
        if (isEntryTargetTooLow(row, country)) targetTooLowCount += 1;
        if (isEntryWaterfallDanger(row, country)) waterfallDangerCount += 1;
        if (!countryView.projection) {
          for (const batch of row.production.batches) {
            if (batch.allocated[country] > 0) {
              batchKeys.add(`${batch.shipmentDate}:${batch.arrivalDates[country]}`);
            }
          }
        }
      }

      return {
        key: `${style.styleCode}|${country}`,
        styleCode: style.styleCode,
        category: style.category,
        image: style.image,
        country,
        colorCount: countryView.colors.length,
        skuCount: countryView.metrics.skuCount,
        retainedSkuCount: countryView.metrics.retainedSkuCount,
        tiers: countryView.metrics.tiers,
        metrics: countryView.metrics,
        warningSkuCount,
        actionWarningCount,
        batchCount: countryView.projection?.batches.length ?? batchKeys.size,
        allHold: isFourCountryReplenishmentActionJudgmentPaused(countryView.rows, country),
        targetTooLowCount,
        waterfallDangerCount,
      };
    }),
  );
}

export function buildFourCountryReplenishmentColorTableRows(
  snapshot: FourCountryReplenishmentSnapshot,
  entries: readonly FourCountryReplenishmentEntry[],
): FourCountryReplenishmentColorTableRow[] {
  const styles = buildFourCountryReplenishmentStyleViews(snapshot, entries);
  return styles.flatMap((style) =>
    style.countries.flatMap((countryView) => {
      const country = countryView.country;
      return countryView.colors.map((colorView) => {
        let warningSkuCount = 0;
        let actionWarningCount = 0;
        let targetTooLowCount = 0;
        let waterfallDangerCount = 0;
        const batchKeys = new Set<string>();

        for (const row of colorView.rows) {
          const state = row.countries[country];
          if (state.risk.warnings.length > 0 || ['HOLD', 'REVIEW_REQUIRED'].includes(state.risk.status)) {
            warningSkuCount += 1;
          }
          actionWarningCount += countFourCountryReplenishmentActionWarnings(row, country);
          if (isEntryTargetTooLow(row, country)) targetTooLowCount += 1;
          if (isEntryWaterfallDanger(row, country)) waterfallDangerCount += 1;
          if (!colorView.projection) {
            for (const batch of row.production.batches) {
              if (batch.allocated[country] > 0) {
                batchKeys.add(`${batch.shipmentDate}:${batch.arrivalDates[country]}`);
              }
            }
          }
        }

        return {
          key: `${style.styleCode}|${colorView.color}|${country}`,
          styleCode: style.styleCode,
          category: style.category,
          image: style.image,
          color: colorView.color,
          country,
          skuCount: colorView.metrics.skuCount,
          retainedSkuCount: colorView.metrics.retainedSkuCount,
          tiers: colorView.metrics.tiers,
          colorRisk: resolveColorRiskForGroup(
            colorView.rows,
            country,
            colorView.metrics,
            colorView.projection,
          ),
          metrics: colorView.metrics,
          warningSkuCount,
          actionWarningCount,
          batchCount: colorView.projection?.batches.length ?? batchKeys.size,
          allHold: isFourCountryReplenishmentActionJudgmentPaused(colorView.rows, country),
          targetTooLowCount,
          waterfallDangerCount,
        };
      });
    }),
  );
}

const COUNTRY_PARAM_ALIASES: Record<string, ReplenishmentV9CountryCode> = {
  TH: 'TH',
  THAI: 'TH',
  PH: 'PH',
  PHILIPPINES: 'PH',
  ID: 'ID',
  INDONESIA: 'ID',
  MY: 'MY',
  MALAYSIA: 'MY',
};

export function normalizeFourCountryReplenishmentCountryParam(
  raw?: string | null,
): ReplenishmentV9CountryCode | undefined {
  if (!raw) return undefined;
  return COUNTRY_PARAM_ALIASES[raw.trim().toUpperCase()];
}

export function parseFourCountryReplenishmentDeepLinkParams(
  input: URLSearchParams | string,
): FourCountryReplenishmentDeepLinkParams {
  const params = typeof input === 'string' ? new URLSearchParams(input) : input;
  const sku = params.get('sku')?.trim() || undefined;
  const style = params.get('style')?.trim() || undefined;
  const spu = params.get('spu')?.trim() || undefined;
  const color = params.get('color')?.trim() || undefined;
  const country = normalizeFourCountryReplenishmentCountryParam(params.get('country'));
  const search = params.get('search')?.trim() || undefined;
  const open = params.get('open')?.trim() || undefined;
  const openDetail =
    open === 'detail' || open === '1' || open === 'true' || Boolean(style || sku || color);
  return {
    ...(sku ? { sku } : {}),
    ...(style ? { style } : {}),
    ...(spu ? { spu } : {}),
    ...(color ? { color } : {}),
    ...(country ? { country } : {}),
    ...(search ? { search } : {}),
    ...(open ? { open } : {}),
    openDetail,
  };
}

/** 决策坞深链解析：支持按款/色/码+国家定位。 */
export function resolveFourCountryReplenishmentDeepLink(
  snapshot: FourCountryReplenishmentSnapshot,
  target: {
    sku?: string | null;
    style?: string | null;
    spu?: string | null;
    color?: string | null;
    country?: ReplenishmentV9CountryCode | string | null;
    open?: string | boolean | null;
  },
):
  | { row: FourCountryReplenishmentResultRow; country: ReplenishmentV9CountryCode; openDetail?: boolean }
  | { styleCode: string; color?: string; country?: ReplenishmentV9CountryCode; openDetail?: boolean }
  | undefined {
  const sku = (target.sku ?? '').trim().toUpperCase();
  const row = sku
    ? (snapshot.rows ?? []).find((item) => item.sku.trim().toUpperCase() === sku)
    : undefined;
  const explicitCountry = normalizeFourCountryReplenishmentCountryParam(target.country);
  const country =
    explicitCountry ??
    (row ? REPLENISHMENT_V9_COUNTRIES.find((code) => row.countries[code]) : undefined);
  const color = (target.color ?? '').trim() || undefined;
  const openDetail =
    target.open === 'detail' || target.open === true || target.open === '1' || target.open === 'true'
      ? true
      : undefined;
  const styleCode = (target.style ?? target.spu ?? row?.styleCode ?? '').trim();

  if (color && styleCode) {
    return {
      styleCode,
      color,
      ...(explicitCountry ? { country: explicitCountry } : {}),
      ...(openDetail ? { openDetail } : {}),
    };
  }
  if (row && country) {
    return {
      row,
      country,
      ...(openDetail ? { openDetail } : {}),
    };
  }
  if (!styleCode) return undefined;
  return {
    styleCode,
    ...(explicitCountry ? { country: explicitCountry } : {}),
    ...(openDetail ? { openDetail } : {}),
  };
}

export function fourCountryReplenishmentMatchesGroup(
  style: Pick<FourCountryReplenishmentStyleView, 'countries'>,
  group: FourCountryReplenishmentGroupFilter,
): boolean {
  if (group === 'all') return true;
  if (group === 'has' || group === 'none') {
    const local = style.countries.reduce((sum, value) => sum + value.metrics.localStock, 0);
    return group === 'has' ? local > 0 : local <= 0;
  }
  if (group === 'live') return style.countries.some((value) => value.metrics.retainedSkuCount > 0);
  if (group === 'dead') return style.countries.some((value) => value.metrics.retainedSkuCount === 0);
  return true;
}

export function fourCountryReplenishmentMatchesStatus(
  style: Pick<FourCountryReplenishmentStyleView, 'countries'>,
  status: FourCountryReplenishmentStatusFilter,
  baseDate: string,
): boolean {
  if (status === 'all') return true;
  if (status === 'now') return style.countries.some((value) => value.metrics.currentStockoutCount > 0);
  if (status === 'soon') {
    const baseMs = Date.parse(baseDate);
    return style.countries.some((value) =>
      value.rows.some((row) => {
        const risk = row.countries[value.country].risk;
        return (
          risk.status !== 'HOLD' &&
          Boolean(risk.firstStockoutDate) &&
          Date.parse(risk.firstStockoutDate!) - baseMs <= 30 * 86400000
        );
      }),
    );
  }
  if (status === 'safe') {
    return (
      style.countries.some(
        (value) =>
          value.metrics.realDaily > 0 && value.metrics.holdSkuCount < value.metrics.retainedSkuCount,
      ) && style.countries.every((value) => !value.metrics.firstStockoutDate)
    );
  }
  return true;
}

function matchesSearchTerm(row: FourCountryReplenishmentResultRow, termUpper: string): boolean {
  if (!termUpper) return true;
  const dispStyle = formatDisplayStyleCode(row.styleCode).toUpperCase();
  const dispSku = formatDisplaySkuCode(row.sku).toUpperCase();
  return (
    row.sku.toUpperCase().includes(termUpper) ||
    dispSku.includes(termUpper) ||
    row.styleCode.toUpperCase().includes(termUpper) ||
    dispStyle.includes(termUpper) ||
    row.color.toUpperCase().includes(termUpper) ||
    row.category.toUpperCase().includes(termUpper)
  );
}

function matchesEntryNonStyleFilters(
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
  filters: FourCountryReplenishmentPageFilters,
  termUpper: string,
): boolean {
  if (!matchesSearchTerm(row, termUpper)) return false;
  const state = row.countries[country];
  if (!state) return false;
  if (filters.tier !== 'all' && state.tier !== filters.tier) return false;
  if (filters.warning !== 'all' && !fourCountryReplenishmentMatchesWarning(row, country, filters.warning)) {
    return false;
  }
  if (filters.targetTooLowOnly && !isEntryTargetTooLow(row, country)) return false;
  if (filters.waterfallDangerOnly && !isEntryWaterfallDanger(row, country)) return false;
  if (filters.currentStockoutOnly && !state.currentStockout) return false;
  return true;
}

export function selectFourCountryReplenishmentEntries(
  snapshot: FourCountryReplenishmentSnapshot,
  rows: readonly FourCountryReplenishmentResultRow[],
  countries: readonly ReplenishmentV9CountryCode[],
  filters: FourCountryReplenishmentPageFilters,
): FourCountryReplenishmentEntry[] {
  const termUpper = filters.search.trim().toUpperCase();
  const entries: FourCountryReplenishmentEntry[] = [];
  for (const row of rows) {
    for (const country of countries) {
      if (matchesEntryNonStyleFilters(row, country, filters, termUpper)) {
        entries.push({ row, country });
      }
    }
  }
  if (filters.group === 'all' && filters.status === 'all') {
    return entries;
  }
  const allowedStyles = new Set(
    buildFourCountryReplenishmentStyleViews(snapshot, entries)
      .filter(
        (style) =>
          fourCountryReplenishmentMatchesGroup(style, filters.group) &&
          fourCountryReplenishmentMatchesStatus(style, filters.status, snapshot.baseDate),
      )
      .map((style) => style.styleCode),
  );
  return entries.filter((entry) => allowedStyles.has(entry.row.styleCode));
}

/**
 * 性能优化 #1：单遍 O(N) 计算全部刻面计数，取代原 19 次重复全量聚合。
 */
export function computeFacetCounts(
  snapshot: FourCountryReplenishmentSnapshot,
  rows: readonly FourCountryReplenishmentResultRow[],
  countries: readonly ReplenishmentV9CountryCode[],
  filters: FourCountryReplenishmentPageFilters,
  warningCountries: readonly ReplenishmentV9CountryCode[] = countries,
): FourCountryReplenishmentFacetCounts {
  const tiers = new Map<string, number>(FOUR_COUNTRY_TIERS.map((tier) => [tier, 0]));
  const groups = new Map<string, number>(FOUR_COUNTRY_GROUPS.map(([group]) => [group, 0]));
  const statuses = new Map<string, number>(FOUR_COUNTRY_STATUSES.map(([status]) => [status, 0]));
  const warnings = new Map<string, number>(
    FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS.map((warning) => [warning, 0]),
  );

  let targetTooLow = 0;
  let waterfallDanger = 0;
  let currentStockout = 0;

  const termUpper = filters.search.trim().toUpperCase();
  const baseMs = Date.parse(snapshot.baseDate);
  const styleProjectionMap = new Map(
    (snapshot.board?.styles ?? []).map((style) => [style.styleCode, style]),
  );

  interface CountryAccum {
    country: ReplenishmentV9CountryCode;
    rows: FourCountryReplenishmentResultRow[];
    localStock: number;
    retainedSkuCount: number;
    holdSkuCount: number;
    realDaily: number;
    currentStockoutCount: number;
    hasFirstStockout: boolean;
    hasSoonStockout: boolean;
  }

  const createCountryAccum = (country: ReplenishmentV9CountryCode): CountryAccum => ({
    country,
    rows: [],
    localStock: 0,
    retainedSkuCount: 0,
    holdSkuCount: 0,
    realDaily: 0,
    currentStockoutCount: 0,
    hasFirstStockout: false,
    hasSoonStockout: false,
  });

  const evalStyleFlags = (accums: readonly CountryAccum[], styleCode: string) => {
    const styleProj = styleProjectionMap.get(styleCode);
    let totalLocal = 0;
    let anyRetained = false;
    let anyZeroRetained = false;
    let anyCurrentOut = false;
    let anySoonOut = false;
    let anyNonHoldSales = false;
    let anyFirstOut = false;

    for (const acc of accums) {
      const projGroup = styleProj?.countries[acc.country];
      if (projGroup && fourCountryReplenishmentIsCompleteGroup(acc.rows, projGroup)) {
        const m = projGroup.metrics;
        totalLocal += m.localStock;
        if (m.retainedSkuCount > 0) anyRetained = true;
        else anyZeroRetained = true;
        if (m.currentStockoutCount > 0) anyCurrentOut = true;
        if (m.realDaily > 0 && m.holdSkuCount < m.retainedSkuCount) anyNonHoldSales = true;
        if (m.firstStockoutDate) anyFirstOut = true;
      } else {
        totalLocal += acc.localStock;
        if (acc.retainedSkuCount > 0) anyRetained = true;
        else anyZeroRetained = true;
        if (acc.currentStockoutCount > 0) anyCurrentOut = true;
        if (acc.realDaily > 0 && acc.holdSkuCount < acc.retainedSkuCount) anyNonHoldSales = true;
        if (acc.hasFirstStockout) anyFirstOut = true;
      }
      if (acc.hasSoonStockout) anySoonOut = true;
    }

    const groupMatch: Record<FourCountryReplenishmentGroupFilter, boolean> = {
      all: true,
      has: totalLocal > 0,
      none: totalLocal <= 0,
      live: anyRetained,
      dead: anyZeroRetained,
    };
    const statusMatch: Record<FourCountryReplenishmentStatusFilter, boolean> = {
      all: true,
      now: anyCurrentOut,
      soon: anySoonOut,
      safe: anyNonHoldSales && !anyFirstOut,
    };
    return { groupMatch, statusMatch };
  };

  // 按 styleCode 单遍聚类
  const byStyle = new Map<string, FourCountryReplenishmentResultRow[]>();
  for (const row of rows) {
    let list = byStyle.get(row.styleCode);
    if (!list) {
      list = [];
      byStyle.set(row.styleCode, list);
    }
    list.push(row);

    // 预警计数（使用 warningCountries 与默认筛选口径，一次遍历同时完成）
    for (const wc of warningCountries) {
      for (const wf of FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS) {
        if (fourCountryReplenishmentMatchesWarning(row, wc, wf)) {
          warnings.set(wf, (warnings.get(wf) ?? 0) + 1);
        }
      }
    }
  }

  for (const [styleCode, styleRows] of byStyle) {
    // all-tier 聚合并按 tier 分桶
    const byTier = new Map<string, Map<ReplenishmentV9CountryCode, CountryAccum>>();
    const allTierCountries = new Map<ReplenishmentV9CountryCode, CountryAccum>();

    let styleHasTargetTooLow = false;
    let styleHasWaterfallDanger = false;
    let styleHasCurrentStockout = false;

    for (const row of styleRows) {
      if (!matchesSearchTerm(row, termUpper)) continue;
      for (const country of countries) {
        const state = row.countries[country];
        if (!state) continue;
        if (filters.warning !== 'all' && !fourCountryReplenishmentMatchesWarning(row, country, filters.warning)) {
          continue;
        }
        // V10 快筛计数：先记下命中这些条件前该款是否达标
        const passTooLow = !filters.targetTooLowOnly || isEntryTargetTooLow(row, country);
        const passWf = !filters.waterfallDangerOnly || isEntryWaterfallDanger(row, country);
        const passNow = !filters.currentStockoutOnly || Boolean(state.currentStockout);

        const matchesCurrentFlags = passTooLow && passWf && passNow;
        if (matchesCurrentFlags) {
          if (isEntryTargetTooLow(row, country)) styleHasTargetTooLow = true;
          if (isEntryWaterfallDanger(row, country)) styleHasWaterfallDanger = true;
          if (state.currentStockout) styleHasCurrentStockout = true;
        }

        if (!matchesCurrentFlags) continue;

        const isElim = state.risk.status === 'ELIMINATED';
        const isHold = state.risk.status === 'HOLD';
        const soon =
          !isHold &&
          Boolean(state.risk.firstStockoutDate) &&
          Date.parse(state.risk.firstStockoutDate!) - baseMs <= 30 * 86400000;

        const pushToMap = (targetMap: Map<ReplenishmentV9CountryCode, CountryAccum>) => {
          let acc = targetMap.get(country);
          if (!acc) {
            acc = createCountryAccum(country);
            targetMap.set(country, acc);
          }
          acc.rows.push(row);
          if (!isElim) {
            acc.retainedSkuCount += 1;
            acc.localStock += state.localStock;
            acc.realDaily += state.realDaily;
            if (isHold) acc.holdSkuCount += 1;
            if (state.currentStockout) acc.currentStockoutCount += 1;
            if (state.risk.firstStockoutDate) acc.hasFirstStockout = true;
          }
          if (soon) acc.hasSoonStockout = true;
        };

        pushToMap(allTierCountries);

        let tierMap = byTier.get(state.tier);
        if (!tierMap) {
          tierMap = new Map<ReplenishmentV9CountryCode, CountryAccum>();
          byTier.set(state.tier, tierMap);
        }
        pushToMap(tierMap);
      }
    }

    // 计算 'all' 定位及当前激活定位的 group / status 计数
    if (allTierCountries.size > 0) {
      const allFlags = evalStyleFlags([...allTierCountries.values()], styleCode);
      if (allFlags.groupMatch[filters.group] && allFlags.statusMatch[filters.status]) {
        tiers.set('all', (tiers.get('all') ?? 0) + 1);
      }
      const activeCountries =
        filters.tier === 'all' ? [...allTierCountries.values()] : [...(byTier.get(filters.tier)?.values() ?? [])];
      if (activeCountries.length > 0) {
        const activeFlags =
          filters.tier === 'all' ? allFlags : evalStyleFlags(activeCountries, styleCode);
        if (activeFlags.statusMatch[filters.status]) {
          for (const [g] of FOUR_COUNTRY_GROUPS) {
            if (activeFlags.groupMatch[g]) groups.set(g, (groups.get(g) ?? 0) + 1);
          }
        }
        if (activeFlags.groupMatch[filters.group]) {
          for (const [st] of FOUR_COUNTRY_STATUSES) {
            if (activeFlags.statusMatch[st]) statuses.set(st, (statuses.get(st) ?? 0) + 1);
          }
        }
        if (activeFlags.groupMatch[filters.group] && activeFlags.statusMatch[filters.status]) {
          if (styleHasTargetTooLow) targetTooLow += 1;
          if (styleHasWaterfallDanger) waterfallDanger += 1;
          if (styleHasCurrentStockout) currentStockout += 1;
        }
      }
    }

    for (const [tier, tierMap] of byTier) {
      if (!tiers.has(tier)) tiers.set(tier, 0);
      if (tier === 'all') continue;
      const tierFlags = evalStyleFlags([...tierMap.values()], styleCode);
      if (tierFlags.groupMatch[filters.group] && tierFlags.statusMatch[filters.status]) {
        tiers.set(tier, (tiers.get(tier) ?? 0) + 1);
      }
    }
  }

  return {
    tiers,
    groups,
    statuses,
    warnings,
    targetTooLow,
    waterfallDanger,
    currentStockout,
  };
}

export function computeControlTowerKpis(
  styles: readonly FourCountryReplenishmentStyleView[],
  uniqueRows: readonly FourCountryReplenishmentResultRow[],
  entries: readonly FourCountryReplenishmentEntry[],
): FourCountryReplenishmentControlTowerKpis {
  let currentStockoutCount = 0;
  let cannotReachCutCount = 0;
  let allocatedTotal = 0;
  let orderQuantityTotal = 0;
  let p0OrderSkuCount = 0;
  let targetTooLowEntryCount = 0;
  let waterfallDangerEntryCount = 0;
  let worstLevel: ReplenishmentV9WaterfallResult['level'] | null = null;
  const levelRank: Record<ReplenishmentV9WaterfallResult['level'], number> = {
    BELOW_20: 0,
    '20': 1,
    '30': 2,
    '40': 3,
    '50': 4,
    '60': 5,
    '90': 6,
    FULL: 7,
    NO_NEED: 8,
  };

  for (const { row, country } of entries) {
    const state = row.countries[country];
    if (!state) continue;
    if (state.currentStockout) currentStockoutCount += 1;
    if (state.risk.status !== 'HOLD' && state.boardMetrics?.cannotReachCut) {
      cannotReachCutCount += 1;
    }
    allocatedTotal += row.production.allocated[country] ?? 0;
    const skuOrders = state.orderPlan?.orders ?? [];
    let skuOrderSum = 0;
    for (const order of skuOrders) skuOrderSum += order.quantity;
    orderQuantityTotal += skuOrderSum;
    if (state.orderPlan?.priority === 'P0必下' && skuOrderSum > 0) {
      p0OrderSkuCount += 1;
    }
    if (isEntryTargetTooLow(row, country)) targetTooLowEntryCount += 1;
    if (isEntryWaterfallDanger(row, country)) waterfallDangerEntryCount += 1;
    const wf = getEntryPrimaryWaterfall(row, country);
    if (wf && wf.level !== 'NO_NEED') {
      if (!worstLevel || levelRank[wf.level] < levelRank[worstLevel]) {
        worstLevel = wf.level;
      }
    }
  }

  let unallocatedPoolTotal = 0;
  for (const row of uniqueRows) {
    unallocatedPoolTotal += row.production.unallocatedQuantity ?? 0;
  }

  return {
    styleCount: styles.length,
    skuCount: uniqueRows.length,
    entryCount: entries.length,
    currentStockoutCount,
    cannotReachCutCount,
    allocatedTotal,
    unallocatedPoolTotal,
    orderQuantityTotal,
    p0OrderSkuCount,
    targetTooLowEntryCount,
    waterfallDangerEntryCount,
    waterfallWorstLevel: worstLevel,
  };
}

export function sortFourCountryReplenishmentStyles(
  styles: FourCountryReplenishmentStyleView[],
  sort: FourCountryReplenishmentSort,
  sortOrder: 'asc' | 'desc' = 'desc',
  firstOrderBySku?: ReadonlyMap<string, string>,
): FourCountryReplenishmentStyleView[] {
  const score = (style: FourCountryReplenishmentStyleView) =>
    style.countries.reduce(
      (sum, value) => sum + (sort === 'production' ? value.metrics.allocated : value.metrics.cutLostSales),
      0,
    );
  const first = (style: FourCountryReplenishmentStyleView) =>
    style.countries.map((value) => value.metrics.firstStockoutDate ?? '9999').sort()[0];
  const firstOrder = (style: FourCountryReplenishmentStyleView) => {
    const dates = style.rows
      .map((row) => firstOrderBySku?.get(row.sku.trim().toUpperCase()))
      .filter((value): value is string => Boolean(value));
    return dates.sort()[0] ?? '9999';
  };
  const dir = sortOrder === 'desc' ? 1 : -1;
  return [...styles].sort((a, b) => {
    if (sort === 'firstOrderDate') {
      return dir * firstOrder(b).localeCompare(firstOrder(a)) || a.styleCode.localeCompare(b.styleCode);
    }
    if (sort === 'first') {
      return dir * first(a).localeCompare(first(b)) || a.styleCode.localeCompare(b.styleCode);
    }
    return dir * (score(b) - score(a)) || a.styleCode.localeCompare(b.styleCode);
  });
}

/** 原页的断货列表按款号×国家展开，排序指标为单码累计缺货天数。 */
export function buildFourCountryReplenishmentShortViews(
  snapshot: FourCountryReplenishmentSnapshot,
  entries: readonly FourCountryReplenishmentEntry[],
): FourCountryReplenishmentStyleView[] {
  const maximum = (style: FourCountryReplenishmentStyleView) =>
    Math.max(
      0,
      ...style.countries.flatMap((value) =>
        value.rows.map((row) => row.countries[value.country].boardMetrics?.cutStockoutDays ?? 0),
      ),
    );
  return buildFourCountryReplenishmentStyleViews(snapshot, entries)
    .flatMap((style) =>
      style.countries.map((country) => ({ ...style, countries: [country], rows: country.rows })),
    )
    .sort((a, b) => maximum(b) - maximum(a) || a.styleCode.localeCompare(b.styleCode));
}

/**
 * 性能优化 #4：将图表 LRU 缓存容量从 32 扩展到 256，防止首屏多卡 × 4 国缓存抖动。
 */
export const FOUR_COUNTRY_CHART_CACHE_LIMIT = 256;
const chartCache = new Map<string, FourCountryReplenishmentChartData>();
let chartCacheVersion: string | undefined;

export function clearFourCountryReplenishmentChartCache() {
  chartCache.clear();
  chartCacheVersion = undefined;
}

export function getFourCountryChartCacheSize(): number {
  return chartCache.size;
}

export function selectFourCountryReplenishmentChartData(
  snapshot: FourCountryReplenishmentSnapshot | string,
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
  projection?: FourCountryReplenishmentBoardGroup,
): FourCountryReplenishmentChartData {
  const context =
    typeof snapshot === 'string'
      ? {
          baseDate: snapshot,
          endDate: addV9Days(
            snapshot,
            Math.max(0, (rows[0]?.countries[country].trajectory?.length ?? 1) - 1),
          ),
        }
      : snapshot;
  const version = typeof snapshot === 'string' ? undefined : snapshot.version;
  if (chartCacheVersion !== version) {
    chartCache.clear();
    chartCacheVersion = version;
  }
  const complete = fourCountryReplenishmentIsCompleteGroup(rows, projection);
  const key = version
    ? `${version}|${context.baseDate}|${country}|${complete ? '1' : '0'}|${rows.map((row) => row.sku).join(',')}`
    : '';

  if (version && chartCache.has(key)) {
    const value = chartCache.get(key)!;
    chartCache.delete(key);
    chartCache.set(key, value);
    return value;
  }

  const value = reconstructFourCountryReplenishmentChart(context, rows, country, projection);
  if (version) {
    chartCache.set(key, value);
    if (chartCache.size > FOUR_COUNTRY_CHART_CACHE_LIMIT) {
      chartCache.delete(chartCache.keys().next().value!);
    }
  }
  return value;
}

/** 从快照读取表 5B 预计出货日及生效目标补齐统计等 V10 口径元信息。 */
export function resolveSnapshotV10MetaSummary(snapshot: FourCountryReplenishmentSnapshot) {
  const isV10DualTrack =
    snapshot.contractVersion === 'four-country-replenishment-v3' &&
    snapshot.simulation?.mode === 'v10_dual_track';
  const filledMonthsMap = snapshot.simulation?.targetForecastFilledMonths ?? {};
  const filledMonthsTotal = Object.values(filledMonthsMap).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const latestBatchShipment = snapshot.rows
    .flatMap((row) => row.production.batches.map((b) => b.shipmentDate))
    .filter(Boolean)
    .sort()
    .at(-1);

  return {
    isV10DualTrack,
    filledMonthsTotal,
    latestBatchShipment: latestBatchShipment ?? null,
    shipmentAnchorNote: tStatic(
      '表5B出货日=预计出货日期(缺省下单日+40)',
      'T5B Ship Date = Est. Ship Date (default Order + 40d)',
    ),
  };
}
