import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  resolveV9CellDecision,
  type V9DecisionScope,
} from '@shared/four-country-replenishment-wide-fields';
import {
  SPU_V9_STATUS_FILTER_OPTIONS,
  matchesSpuV9StatusFilter,
  type SpuV9FilterMatchTarget,
  type SpuV9StatusFilterKey,
} from '../decision-alerts';
import { normalizeProductPosition } from '../sku-country-comparison-types';
import {
  compareSpu,
  fastCodeCompare,
  type GenderStatItem,
  type CategoryStatItem,
  type SortOrder,
  type SpuSortKey,
  type SpuSortableItem,
  type StatusOptionItem,
} from '@/components/business-ui/SpuFilterPopovers/types';
import type { CountryScope, Item } from '../types';
import type { FieldScope } from './raw-data-schema';

export interface RawHomepageFilterState {
  selectedStatuses: SpuV9StatusFilterKey[];
  selectedGenders: string[];
  selectedLeafCategories: string[];
  selectedPmcCategories: string[];
  selectedPositions: string[];
  orderJudgmentFilter: string;
  inTransitTypes: string[];
  sales30dMin: string;
  sales30dMax: string;
  availableMin: string;
  availableMax: string;
}

export const INITIAL_RAW_HOMEPAGE_FILTERS: RawHomepageFilterState = {
  selectedStatuses: [],
  selectedGenders: [],
  selectedLeafCategories: [],
  selectedPmcCategories: [],
  selectedPositions: [],
  orderJudgmentFilter: 'all',
  inTransitTypes: [],
  sales30dMin: '',
  sales30dMax: '',
  availableMin: '',
  availableMax: '',
};

export interface RawRowHomepageSnapshot
  extends SpuSortableItem,
    SpuV9FilterMatchTarget {
  id: string;
  skuCode: string;
  color: string;
  category: string;
  gender: string;
  leafCategory: string;
  reorderType: string;
  currentPosition: string;
  judgment: '下单' | '观察';
  v9Warnings: Set<string>;
}

const SUMMARY_DECISION_SCOPES: ReadonlyArray<Exclude<CountryScope, 'summary' | 'vietnam'>> = [
  'thai',
  'philippines',
  'indonesia',
  'malaysia',
];

export function mapFieldScopeToCountryScope(scope: FieldScope): CountryScope {
  switch (scope) {
    case 'thailand':
      return 'thai';
    case 'philippines':
      return 'philippines';
    case 'indonesia':
      return 'indonesia';
    case 'malaysia':
      return 'malaysia';
    case 'vietnam':
      return 'vietnam';
    case 'summary':
    case 'all':
    default:
      return 'summary';
  }
}

function parseCategoryParts(rawCat: string): { gender: string; leaf: string } {
  const normalized = (rawCat || '').trim();
  if (!normalized || normalized === '未分类') {
    return { gender: '其他', leaf: '未分类' };
  }
  const parts = normalized
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  const first = parts[0] || '';
  let gender = '其他';
  if (first.includes('女')) gender = '女鞋';
  else if (first.includes('男')) gender = '男鞋';
  else if (first.includes('童')) gender = '童鞋';
  const leaf = parts.length > 0 ? parts[parts.length - 1] : '未分类';
  return { gender, leaf };
}

function numCell(cells: Record<string, unknown>, key?: string): number {
  if (!key) return 0;
  const parsed = Number(cells[key]);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNumCell(
  cells: Record<string, unknown>,
  key?: string,
): number | null {
  if (!key) return null;
  const raw = cells[key];
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function textCell(cells: Record<string, unknown>, key: string): string {
  return String(cells[key] || '').trim();
}

function resolveRowPosition(
  cells: Record<string, unknown>,
  countryScope: CountryScope,
): string {
  const thai = normalizeProductPosition(
    textCell(cells, 'thaiSpuPosition') ||
      textCell(cells, 'thailandSpu') ||
      textCell(cells, 'thaiProductPosition'),
  );
  const ph = normalizeProductPosition(
    textCell(cells, 'philippinesSpuPosition') ||
      textCell(cells, 'philippinesSpu') ||
      textCell(cells, 'philippinesProductPosition'),
  );
  const id = normalizeProductPosition(
    textCell(cells, 'idSpuPosition') ||
      textCell(cells, 'indonesiaSpu') ||
      textCell(cells, 'idProductPosition'),
  );
  const my = normalizeProductPosition(
    textCell(cells, 'malaysiaSpuPosition') ||
      textCell(cells, 'malaysiaSpu') ||
      textCell(cells, 'malaysiaProductPosition'),
  );
  const vn = normalizeProductPosition(
    textCell(cells, 'vietnamSpuPosition') ||
      textCell(cells, 'vietnamSpu') ||
      textCell(cells, 'vietnamProductPosition'),
  );

  if (countryScope === 'thai') return thai;
  if (countryScope === 'philippines') return ph;
  if (countryScope === 'indonesia') return id;
  if (countryScope === 'malaysia') return my;
  if (countryScope === 'vietnam') return vn;

  if (thai !== '-') return thai;
  if (ph !== '-') return ph;
  if (id !== '-') return id;
  if (my !== '-') return my;
  return vn;
}

function isSpecialOrReviewDecision(
  riskStatus: string,
  statusRank: number,
): boolean {
  return (
    statusRank === 2 ||
    statusRank === 3 ||
    riskStatus === 'REVIEW_REQUIRED' ||
    riskStatus === 'HOLD' ||
    riskStatus === 'UNCLASSIFIED' ||
    riskStatus === 'NO_SALES' ||
    riskStatus === 'ELIMINATED'
  );
}

export function buildRawRowHomepageSnapshot(
  item: Item,
  scope: FieldScope,
): RawRowHomepageSnapshot {
  const cells = item.cells || {};
  const countryScope = mapFieldScopeToCountryScope(scope);
  const fields = INVENTORY_SCOPE_FIELDS[countryScope] || INVENTORY_SCOPE_FIELDS.summary;

  const code =
    textCell(cells, 'appSpu') ||
    textCell(cells, 'spuCode') ||
    textCell(cells, 'skuCode') ||
    item.id;
  const skuCode = textCell(cells, 'skuCode') || item.id;
  const color = textCell(cells, 'color');
  const category = textCell(cells, 'category') || '未分类';
  const { gender, leaf } = parseCategoryParts(category);
  const reorderType =
    textCell(cells, 'appReorderTypePmcCategory') ||
    textCell(cells, 'appPmcCategory');

  const available = numCell(cells, fields.available);
  const sales = numCell(cells, fields.sales30d);
  const salesYesterday = numCell(cells, fields.salesYesterday);
  const sales7d = numCell(cells, fields.sales7d);
  const allocatedInTransit = numCell(cells, fields.overseasTransit);
  const productionInTransit = numCell(cells, fields.productionTransit);
  const totalInventory = numCell(cells, fields.totalInventory);
  const ratio = nullableNumCell(cells, fields.availableRatio);
  const trend = nullableNumCell(cells, fields.trend);
  const firstOrderDate = textCell(cells, 'firstOrderDate') || null;
  const currentPosition = resolveRowPosition(cells, countryScope);

  let order = 0;
  let statusRank = 0;
  let hasCurrentStockout = false;
  let hasReviewOrSpecial = false;
  const v9Warnings = new Set<string>();

  if (countryScope === 'summary') {
    const summaryDec = resolveV9CellDecision(cells, 'summary');
    order = summaryDec.supported && summaryDec.ready ? summaryDec.orderQuantity : 0;
    statusRank = summaryDec.statusRank;
    hasCurrentStockout = summaryDec.ready && summaryDec.currentStockout;
    if (summaryDec.ready) {
      for (const warning of summaryDec.warnings) v9Warnings.add(warning);
    }
    for (const cScope of SUMMARY_DECISION_SCOPES) {
      const dec = resolveV9CellDecision(cells, cScope as V9DecisionScope);
      if (dec.ready && isSpecialOrReviewDecision(dec.riskStatus, dec.statusRank)) {
        hasReviewOrSpecial = true;
        break;
      }
    }
  } else {
    const dec = resolveV9CellDecision(cells, countryScope as V9DecisionScope);
    order = dec.supported && dec.ready ? dec.orderQuantity : 0;
    statusRank = dec.statusRank;
    if (dec.ready && dec.riskStatus !== 'ELIMINATED' && dec.riskStatus !== 'HOLD') {
      for (const warning of dec.warnings) v9Warnings.add(warning);
      hasCurrentStockout = dec.currentStockout;
    }
    if (dec.ready && isSpecialOrReviewDecision(dec.riskStatus, dec.statusRank)) {
      hasReviewOrSpecial = true;
    }
  }

  order = Math.round((order + Number.EPSILON) * 10000) / 10000;

  return {
    id: item.id,
    skuCode,
    color,
    code,
    category,
    gender,
    leafCategory: leaf,
    reorderType,
    currentPosition,
    available,
    sales,
    salesYesterday,
    sales7d,
    productionInTransit,
    allocatedInTransit,
    overseasInTransit: allocatedInTransit,
    totalInventory,
    ratio,
    trend,
    firstOrderDate,
    order,
    judgment: order > 0 ? '下单' : '观察',
    statusRank,
    v9Warnings,
    hasCurrentStockout,
    hasReviewOrSpecial,
  };
}

export function buildRawHomepageSnapshotMap(
  rows: readonly Item[],
  scope: FieldScope,
): Map<string, RawRowHomepageSnapshot> {
  const map = new Map<string, RawRowHomepageSnapshot>();
  for (const row of rows) {
    map.set(row.id, buildRawRowHomepageSnapshot(row, scope));
  }
  return map;
}

export function buildRawHomepageFilterFacets(
  rows: readonly Item[],
  snapshotMap: ReadonlyMap<string, RawRowHomepageSnapshot>,
  selectedGenders: readonly string[],
): {
  statusOptions: StatusOptionItem[];
  genderStats: GenderStatItem[];
  leafCategoryStats: CategoryStatItem[];
  leafTotalCount: number;
  pmcCategories: string[];
} {
  const counts: Record<SpuV9StatusFilterKey, number> = {
    all: rows.length,
    order: 0,
    stockout: 0,
    urgentReplenish: 0,
    urgentShip: 0,
    warnReplenish: 0,
    warnShip: 0,
    reviewOrSpecial: 0,
    safe: 0,
  };

  let female = 0;
  let male = 0;
  let kids = 0;
  let others = 0;

  const genderFilterActive =
    selectedGenders.length > 0 && !selectedGenders.includes('all');
  const genderSet = genderFilterActive ? new Set(selectedGenders) : null;
  const leafMap = new Map<string, number>();
  let leafTotalCount = 0;
  const pmcSet = new Set<string>();

  for (const row of rows) {
    const snap = snapshotMap.get(row.id);
    if (!snap) continue;

    if (matchesSpuV9StatusFilter(snap, 'order')) counts.order += 1;
    if (matchesSpuV9StatusFilter(snap, 'stockout')) counts.stockout += 1;
    if (matchesSpuV9StatusFilter(snap, 'urgentReplenish')) counts.urgentReplenish += 1;
    if (matchesSpuV9StatusFilter(snap, 'urgentShip')) counts.urgentShip += 1;
    if (matchesSpuV9StatusFilter(snap, 'warnReplenish')) counts.warnReplenish += 1;
    if (matchesSpuV9StatusFilter(snap, 'warnShip')) counts.warnShip += 1;
    if (matchesSpuV9StatusFilter(snap, 'reviewOrSpecial')) counts.reviewOrSpecial += 1;
    if (matchesSpuV9StatusFilter(snap, 'safe')) counts.safe += 1;

    if (snap.gender === '女鞋') female += 1;
    else if (snap.gender === '男鞋') male += 1;
    else if (snap.gender === '童鞋') kids += 1;
    else others += 1;

    if (!genderSet || genderSet.has(snap.gender)) {
      leafTotalCount += 1;
      const leafKey = snap.leafCategory || '未分类';
      leafMap.set(leafKey, (leafMap.get(leafKey) || 0) + 1);
    }

    if (snap.reorderType) {
      pmcSet.add(snap.reorderType);
    }
  }

  const statusOptions: StatusOptionItem[] = SPU_V9_STATUS_FILTER_OPTIONS.map((opt) => ({
    ...opt,
    count: counts[opt.key] ?? 0,
  }));

  const genderStats: GenderStatItem[] = [
    { gender: 'all', label: '全部', count: rows.length },
  ];
  if (female > 0) genderStats.push({ gender: '女鞋', label: '女鞋', count: female });
  if (male > 0) genderStats.push({ gender: '男鞋', label: '男鞋', count: male });
  if (kids > 0) genderStats.push({ gender: '童鞋', label: '童鞋', count: kids });
  if (others > 0) genderStats.push({ gender: '其他', label: '其他', count: others });

  const leafCategoryStats: CategoryStatItem[] = Array.from(leafMap.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'zh-CN'));

  const pmcCategories = Array.from(pmcSet).sort((a, b) =>
    a.localeCompare(b, 'zh-CN'),
  );

  return {
    statusOptions,
    genderStats,
    leafCategoryStats,
    leafTotalCount,
    pmcCategories,
  };
}

export function hasActiveRawHomepageFilters(
  state: RawHomepageFilterState,
): boolean {
  return (
    (state.selectedStatuses.length > 0 &&
      !state.selectedStatuses.includes('all')) ||
    (state.selectedGenders.length > 0 &&
      !state.selectedGenders.includes('all')) ||
    state.selectedLeafCategories.length > 0 ||
    state.selectedPmcCategories.length > 0 ||
    (state.selectedPositions.length > 0 &&
      !state.selectedPositions.includes('all')) ||
    state.orderJudgmentFilter !== 'all' ||
    state.inTransitTypes.length > 0 ||
    state.sales30dMin.trim() !== '' ||
    state.sales30dMax.trim() !== '' ||
    state.availableMin.trim() !== '' ||
    state.availableMax.trim() !== ''
  );
}

export function matchesRawHomepageFilters(
  snap: RawRowHomepageSnapshot,
  state: RawHomepageFilterState,
): boolean {
  if (
    state.selectedStatuses.length > 0 &&
    !state.selectedStatuses.includes('all')
  ) {
    const matched = state.selectedStatuses.some((key) =>
      matchesSpuV9StatusFilter(snap, key),
    );
    if (!matched) return false;
  }

  if (
    state.selectedGenders.length > 0 &&
    !state.selectedGenders.includes('all') &&
    !state.selectedGenders.includes(snap.gender)
  ) {
    return false;
  }

  if (
    state.selectedPositions.length > 0 &&
    !state.selectedPositions.includes('all') &&
    !state.selectedPositions.includes(snap.currentPosition)
  ) {
    return false;
  }

  if (state.orderJudgmentFilter === 'order') {
    if (snap.order <= 0) return false;
  } else if (state.orderJudgmentFilter === 'observe') {
    if (snap.order > 0) return false;
  }

  if (state.inTransitTypes.length > 0) {
    if (
      state.inTransitTypes.includes('allocated') &&
      snap.allocatedInTransit <= 0
    ) {
      return false;
    }
    if (
      state.inTransitTypes.includes('production') &&
      snap.productionInTransit <= 0
    ) {
      return false;
    }
  }

  if (
    state.selectedLeafCategories.length > 0 &&
    !state.selectedLeafCategories.includes(snap.leafCategory)
  ) {
    return false;
  }

  if (
    state.selectedPmcCategories.length > 0 &&
    !state.selectedPmcCategories.includes(snap.reorderType)
  ) {
    return false;
  }

  const minSales =
    state.sales30dMin.trim() !== '' && !Number.isNaN(Number(state.sales30dMin))
      ? Number(state.sales30dMin)
      : null;
  const maxSales =
    state.sales30dMax.trim() !== '' && !Number.isNaN(Number(state.sales30dMax))
      ? Number(state.sales30dMax)
      : null;
  const minAvail =
    state.availableMin.trim() !== '' && !Number.isNaN(Number(state.availableMin))
      ? Number(state.availableMin)
      : null;
  const maxAvail =
    state.availableMax.trim() !== '' && !Number.isNaN(Number(state.availableMax))
      ? Number(state.availableMax)
      : null;

  if (minSales !== null && snap.sales < minSales) return false;
  if (maxSales !== null && snap.sales > maxSales) return false;
  if (minAvail !== null && snap.available < minAvail) return false;
  if (maxAvail !== null && snap.available > maxAvail) return false;

  return true;
}

export function filterAndSortRawRows(
  rows: readonly Item[],
  snapshotMap: ReadonlyMap<string, RawRowHomepageSnapshot>,
  filterState: RawHomepageFilterState,
  sortBy: SpuSortKey,
  sortOrder: SortOrder,
): Item[] {
  const filtered = rows.filter((row) => {
    const snap = snapshotMap.get(row.id);
    if (!snap) return true;
    return matchesRawHomepageFilters(snap, filterState);
  });

  return [...filtered].sort((rowA, rowB) => {
    const snapA = snapshotMap.get(rowA.id);
    const snapB = snapshotMap.get(rowB.id);
    if (!snapA && !snapB) return 0;
    if (!snapA) return 1;
    if (!snapB) return -1;
    const primary = compareSpu(snapA, snapB, sortBy, sortOrder);
    if (primary !== 0) return primary;
    return fastCodeCompare(snapA.skuCode, snapB.skuCode);
  });
}
