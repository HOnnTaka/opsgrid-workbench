import {
  calculateDeliveryTrackingDateRange,
  countDeliveryTrackingGroups,
  groupDeliveryTrackingRows,
  resolveDeliveryTrackingGroupKeyAndLabel,
  selectDeliveryTrackingRows,
  summarizeDeliveryTrackingEvents,
  summarizeDeliveryTrackingMaterials,
  summarizeDeliveryTrackingRows,
  type DeliveryTrackingFilters,
  type DeliveryTrackingGroupCategory,
  type DeliveryTrackingGroupItem,
  type DeliveryTrackingNormalizedRow,
} from './delivery-tracking-semantics';
import type { Table5APurchaseSummaryItem } from './daily-inventory-v3-assembler';

export type DeliveryTrackingViewKey = 'factory' | 'pr' | 'style';
export type DeliveryTrackingSortKey = 'risk' | 'inTransit' | 'purchase' | 'passed' | 'lead';

export interface DeliveryTrackingQuery {
  filters: DeliveryTrackingFilters;
  view: DeliveryTrackingViewKey;
  sort: DeliveryTrackingSortKey;
  prScope?: string | null;
  styleScope?: string | null;
}

export function isSameDeliveryTrackingScope(
  a: DeliveryTrackingQuery,
  b: DeliveryTrackingQuery,
): boolean {
  return (
    (a.prScope ?? null) === (b.prScope ?? null) &&
    (a.styleScope ?? null) === (b.styleScope ?? null) &&
    a.filters.period === b.filters.period &&
    a.filters.factory === b.filters.factory &&
    a.filters.group === b.filters.group &&
    a.filters.receipt === b.filters.receipt &&
    a.filters.topic === b.filters.topic &&
    a.filters.search === b.filters.search
  );
}

export const DELIVERY_TRACKING_GROUP_PAGE_SIZE = 30;

export function getGroupRiskCount(rows: readonly DeliveryTrackingNormalizedRow[]) {
  let overdue = 0;
  let lateActual = 0;
  let promiseAfterDemand = 0;
  let threshold = 0;
  let quality = 0;
  let overReceived = 0;
  for (const row of rows) {
    if (row.flags.overdueNoActual) overdue += 1;
    if (row.flags.lateActual) lateActual += 1;
    if (row.flags.promiseAfterDemand) promiseAfterDemand += 1;
    if (row.flags.threshold) threshold += 1;
    if (row.flags.quality) quality += 1;
    if (row.receiveStatus === '超收待核') overReceived += 1;
  }
  return { overdue, lateActual, promiseAfterDemand, threshold, quality, overReceived };
}

export function getGroupMaxLeadDays(
  rows: readonly DeliveryTrackingNormalizedRow[],
  field: 'promiseDays' | 'actualDays',
): number | null {
  let max: number | null = null;
  for (const row of rows) {
    const days = row.threshold[field];
    if (days !== null && Number.isFinite(days) && (max === null || days > max)) max = days;
  }
  return max;
}

export function sortDeliveryTrackingGroups(
  groups: readonly DeliveryTrackingGroupItem[],
  sort: DeliveryTrackingSortKey,
): DeliveryTrackingGroupItem[] {
  const scores = groups.map((group) => {
    const { quantities, netQuantities } = group.summary;
    if (sort === 'inTransit') return { group, primary: netQuantities.productionAwaiting.knownSum ?? 0, secondary: quantities.inTransit.knownSum ?? 0 };
    if (sort === 'purchase') return { group, primary: quantities.purchase.knownSum ?? 0, secondary: 0 };
    if (sort === 'passed') return { group, primary: netQuantities.passedAwaiting.knownSum ?? 0, secondary: quantities.passed.knownSum ?? 0 };
    if (sort === 'lead') return { group, primary: getGroupMaxLeadDays(group.rows, 'actualDays') ?? -1, secondary: 0 };
    const risk = getGroupRiskCount(group.rows);
    const primary = risk.overdue * 100 + risk.lateActual * 60 + risk.threshold * 40 +
      risk.promiseAfterDemand * 15 + risk.quality * 10 + (netQuantities.productionAwaiting.knownSum ?? 0) / 1000;
    return { group, primary, secondary: 0 };
  });
  return scores.sort((left, right) => right.primary - left.primary || right.secondary - left.secondary)
    .map(({ group }) => group);
}

export function selectDeliveryTrackingScope(
  rows: readonly DeliveryTrackingNormalizedRow[],
  query: DeliveryTrackingQuery,
  base = false,
) {
  let selected = selectDeliveryTrackingRows(rows, base ? { ...query.filters, topic: 'all' } : query.filters);
  for (const dimension of ['pr', 'style'] as const) {
    const scope = dimension === 'pr' ? query.prScope : query.styleScope;
    if (!scope) continue;
    selected = selected.filter((row, index) => {
      const { key, label } = resolveDeliveryTrackingGroupKeyAndLabel(row, index, dimension);
      return key === scope || label === scope;
    });
  }
  return selected;
}

export function summarizeDeliveryTrackingPopulation(rows: readonly DeliveryTrackingNormalizedRow[]) {
  const factoryOptions = new Map<string, { label: string; count: number }>();
  const categoryCounts: Record<DeliveryTrackingGroupCategory, number> = {
    新品采购: 0, 老品采购: 0, 直采: 0, 其他: 0, 待分类: 0,
  };
  const periodCounts = { recent: 0, past: 0, anomaly: 0, total: rows.length };
  for (const row of rows) {
    const factory = factoryOptions.get(row.factory) ?? { label: row.factory, count: 0 };
    factory.count += 1;
    factoryOptions.set(row.factory, factory);
    categoryCounts[row.group] += 1;
    periodCounts[row.period] += 1;
  }
  return { factoryOptions: [...factoryOptions.values()], categoryCounts, periodCounts };
}

export function summarizeDeliveryTrackingScope(
  scopedRows: readonly DeliveryTrackingNormalizedRow[],
  baseRows: readonly DeliveryTrackingNormalizedRow[],
) {
  const viewTabCounts = {
    factory: countDeliveryTrackingGroups(scopedRows, 'factory'),
    pr: countDeliveryTrackingGroups(scopedRows, 'pr'),
    style: countDeliveryTrackingGroups(scopedRows, 'style'),
  };
  const risk = getGroupRiskCount(baseRows);
  const topicCounts = {
    all: baseRows.length,
    dateRisk: baseRows.filter((row) => row.flags.overdueNoActual || row.flags.lateActual).length,
    promise: risk.promiseAfterDemand,
    threshold: risk.threshold,
    compare: countDeliveryTrackingGroups(baseRows, 'factory'),
    material: summarizeDeliveryTrackingMaterials(baseRows).short,
    events: summarizeDeliveryTrackingEvents(baseRows).withEvent,
    quality: risk.quality,
  };
  return { scopedSummary: summarizeDeliveryTrackingRows(scopedRows), viewTabCounts, topicCounts };
}

function distinctText(values: readonly (string | null | undefined)[]) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function resolveGroupFallbackImage(rows: readonly DeliveryTrackingNormalizedRow[]): string | null {
  let fallbackColorImg: string | null = null;
  for (const row of rows) {
    const spuImg = typeof row.spuImageUrl === 'string' ? row.spuImageUrl.trim() : '';
    if (spuImg) return spuImg;
    if (!fallbackColorImg) {
      const colorImg = typeof row.colorImageUrl === 'string' ? row.colorImageUrl.trim() : '';
      if (colorImg) fallbackColorImg = colorImg;
    }
  }
  return fallbackColorImg;
}

export function summarizeDeliveryTrackingGroup(group: DeliveryTrackingGroupItem, view: DeliveryTrackingViewKey) {
  const { rows, ...header } = group;
  const poDistMap = new Map<string, { po: string; purchase: number; rows: number }>();
  const statusCount = new Map<string, number>();
  for (const row of rows) {
    const status = row.prodStatusRaw || '未标状态';
    if (view === 'pr') statusCount.set(status, (statusCount.get(status) ?? 0) + 1);
    const po = row.po?.trim();
    if (!po || view !== 'pr') continue;
    const item = poDistMap.get(po) ?? { po, purchase: 0, rows: 0 };
    item.purchase += row.qty.purchase.value ?? 0;
    item.rows += 1;
    poDistMap.set(po, item);
  }
  return {
    ...header,
    image: resolveGroupFallbackImage(rows),
    pos: distinctText(rows.map((row) => row.po?.trim())),
    allPos: distinctText(rows.map((row) => row.po)),
    styles: distinctText(rows.map((row) => row.style)),
    prs: distinctText(rows.map((row) => row.pr)),
    colors: distinctText(rows.map((row) => row.color)),
    colorLabels: view === 'style' ? [...new Map(rows.map((row, index) => {
      const { key, label } = resolveDeliveryTrackingGroupKeyAndLabel(row, index, 'color');
      return [key, label] as const;
    })).values()] : [],
    tableColors: distinctText(rows.map((row) => row.color || '未知颜色')),
    factories: distinctText(rows.map((row) => row.factory)),
    sourceFactories: distinctText(rows.map((row) => row.sourceFactory || '未填')),
    categories: [...new Set(rows.map((row) => row.group))],
    mat: summarizeDeliveryTrackingMaterials(rows),
    evt: summarizeDeliveryTrackingEvents(rows),
    prFactoryDist: view === 'pr'
      ? groupDeliveryTrackingRows(rows, 'factory').map(({ key, label, summary }) => ({ key, label, summary }))
      : [],
    prStatusDist: [...statusCount],
    poDist: [...poDistMap.values()].sort((left, right) => right.purchase - left.purchase),
    orderRange: calculateDeliveryTrackingDateRange(rows, 'orderDate'),
    demandRange: calculateDeliveryTrackingDateRange(rows, 'demandDate'),
    promiseEndRange: calculateDeliveryTrackingDateRange(rows, 'promiseEnd'),
    actualEndRange: calculateDeliveryTrackingDateRange(rows, 'actualEnd'),
    maxPromiseLeadDays: getGroupMaxLeadDays(rows, 'promiseDays'),
    maxActualLeadDays: getGroupMaxLeadDays(rows, 'actualDays'),
    risk: getGroupRiskCount(rows),
    allReceived: rows.every((row) => row.receiveStatus === '全部收货'),
  };
}

export type DeliveryTrackingGroupHeader = ReturnType<typeof summarizeDeliveryTrackingGroup>;

export interface DeliveryTrackingPageDto {
  version: string;
  totalGroups: number;
  groups: Array<{
    header: DeliveryTrackingGroupHeader;
    baseHeader?: DeliveryTrackingGroupHeader;
  }>;
  population: ReturnType<typeof summarizeDeliveryTrackingPopulation>;
  scope: ReturnType<typeof summarizeDeliveryTrackingScope>;
}

export type DeliveryTrackingRowsSelection =
  | { kind: 'group'; key: string }
  | { kind: 'sku'; sku: string }
  | { kind: 'scope'; base?: boolean; includeSummary?: boolean };

export interface DeliveryTrackingRowsDto {
  version: string;
  rows: DeliveryTrackingNormalizedRow[];
  purchaseSummary?: Table5APurchaseSummaryItem[];
}
