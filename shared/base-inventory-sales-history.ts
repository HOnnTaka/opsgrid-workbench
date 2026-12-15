import type { Item } from './api.interface';
import { INVENTORY_SCOPE_FIELDS, type InventoryScope } from './daily-inventory-fields';

/** 基础库存与销量结构化历史表的协议版本号。 */
export const BASE_INVENTORY_HISTORY_SCHEMA_VERSION = 1 as const;

/** 支持的历史基础库销统计口径。 */
export const BASE_INVENTORY_SCOPES = [
  'summary',
  'thai',
  'philippines',
  'indonesia',
  'malaysia',
  'vietnam',
] as const;

export type BaseInventoryScope = (typeof BASE_INVENTORY_SCOPES)[number];

/** 口径中文名称映射，直接复用共享字段定义唯一真相源。 */
export const BASE_INVENTORY_SCOPE_LABELS: Record<BaseInventoryScope, string> = {
  summary: INVENTORY_SCOPE_FIELDS.summary.label,
  thai: INVENTORY_SCOPE_FIELDS.thai.label,
  philippines: INVENTORY_SCOPE_FIELDS.philippines.label,
  indonesia: INVENTORY_SCOPE_FIELDS.indonesia.label,
  malaysia: INVENTORY_SCOPE_FIELDS.malaysia.label,
  vietnam: INVENTORY_SCOPE_FIELDS.vietnam.label,
};

/** 允许用于服务端排序的字段白名单（严格防 SQL 注入）。 */
export const BASE_HISTORY_SORT_FIELDS = [
  'sku',
  'spu',
  'availableStock',
  'totalInventory',
  'salesYesterday',
  'sales7d',
  'sales30d',
  'sales90d',
  'price30d',
  'deltaAvailableStock',
  'deltaTotalInventory',
  'deltaSales7d',
  'deltaSales30d',
] as const;

export type BaseHistorySortField = (typeof BASE_HISTORY_SORT_FIELDS)[number];
export type BaseHistorySortDirection = 'asc' | 'desc';
export type HistoryBaseDateType = 'snapshot' | 'archive';
export type HistoryPresenceStatus = 'primary_only' | 'compare_only' | 'both';

/**
 * 规范化统计口径，支持 `'thailand'` 别名，非法口径返回 `null`。
 */
export function normalizeBaseInventoryScope(value?: string | null): BaseInventoryScope | null {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === 'thailand') return 'thai';
  return (BASE_INVENTORY_SCOPES as readonly string[]).includes(normalized)
    ? (normalized as BaseInventoryScope)
    : null;
}

/**
 * 规范化排序字段，仅接受白名单内的列名，否则回退为 `undefined`。
 */
export function normalizeBaseHistorySortField(value?: string | null): BaseHistorySortField | undefined {
  const trimmed = String(value ?? '').trim();
  return (BASE_HISTORY_SORT_FIELDS as readonly string[]).includes(trimmed)
    ? (trimmed as BaseHistorySortField)
    : undefined;
}

/** 抽取并落库到 `inventory_base_sales_inventory_rows` 的单条记录。 */
export interface BaseInventorySalesRowRecord {
  sku: string;
  scope: BaseInventoryScope;
  spu: string;
  color: string;
  size: string;
  category: string;
  image: string | null;
  cost: number | null;
  productStatus: string | null;
  enabledStatus: string | null;
  availableStock: number | null;
  overseasInTransit: number | null;
  productionInTransit: number | null;
  totalInventory: number | null;
  salesYesterday: number | null;
  sales7d: number | null;
  sales30d: number | null;
  sales90d: number | null;
  price30d: number | null;
}

export interface HistoryBaseSnapshotOption {
  storageVersion: string;
  manifestVersion: string;
  snapshotDate: string;
  archiveDate: string;
  generatedAt: string;
  skuCount: number;
  rowCount: number;
  hasBaseRows: boolean;
  isActive: boolean;
}

export interface HistoryBaseDatesResponse {
  dates: HistoryBaseSnapshotOption[];
  activeVersion: string | null;
}

export interface HistoryBaseSalesQuery {
  date?: string;
  version?: string;
  dateType?: HistoryBaseDateType;
  compareDate?: string;
  compareVersion?: string;
  scope: BaseInventoryScope;
  keyword?: string;
  spu?: string;
  sku?: string;
  sortBy?: BaseHistorySortField;
  sortDir?: BaseHistorySortDirection;
  offset?: number;
  limit?: number;
  export?: boolean;
}

export interface HistoryBaseSalesRowDto extends BaseInventorySalesRowRecord {
  compareAvailableStock: number | null;
  compareOverseasInTransit: number | null;
  compareProductionInTransit: number | null;
  compareTotalInventory: number | null;
  compareSalesYesterday: number | null;
  compareSales7d: number | null;
  compareSales30d: number | null;
  compareSales90d: number | null;
  comparePrice30d: number | null;
  deltaAvailableStock: number | null;
  deltaTotalInventory: number | null;
  deltaSalesYesterday: number | null;
  deltaSales7d: number | null;
  deltaSales30d: number | null;
  deltaSales90d: number | null;
  deltaPrice30d: number | null;
  presenceStatus: HistoryPresenceStatus;
}

export interface HistoryBaseSalesSummaryDto {
  matchedSkus: number;
  primaryMatchedSkus: number;
  compareMatchedSkus: number;
  availableStock: number;
  overseasInTransit: number;
  productionInTransit: number;
  totalInventory: number;
  salesYesterday: number;
  sales7d: number;
  sales30d: number;
  sales90d: number;
  compareAvailableStock: number | null;
  compareTotalInventory: number | null;
  compareSalesYesterday: number | null;
  compareSales7d: number | null;
  compareSales30d: number | null;
  deltaAvailableStock: number | null;
  deltaTotalInventory: number | null;
  deltaSalesYesterday: number | null;
  deltaSales7d: number | null;
  deltaSales30d: number | null;
}

export interface HistoryBaseSalesResponse {
  snapshot: HistoryBaseSnapshotOption;
  compareSnapshot: HistoryBaseSnapshotOption | null;
  source: 'base_table' | 'sheet_fallback';
  scope: BaseInventoryScope;
  scopeLabel: string;
  summary: HistoryBaseSalesSummaryDto;
  items: HistoryBaseSalesRowDto[];
  totalMatched: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface BackfillBaseInventoryHistoryItemResult {
  storageVersion: string;
  snapshotDate: string;
  skuCount: number;
  rowCount: number;
  status: 'backfilled' | 'skipped' | 'failed';
  error?: string;
}

export interface BackfillBaseInventoryHistoryResult {
  scannedSnapshots: number;
  backfilledSnapshots: number;
  skippedSnapshots: number;
  failedSnapshots: number;
  remainingSnapshots: number;
  processed: BackfillBaseInventoryHistoryItemResult[];
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toTrimmedString(value: unknown): string {
  return String(value ?? '').trim();
}

function toNullableText(value: unknown): string | null {
  const trimmed = String(value ?? '').trim();
  return trimmed || null;
}

function extractImageValue(value: unknown): string | null {
  if (typeof value === 'string') return toNullableText(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const resolved = extractImageValue(entry);
      if (resolved) return resolved;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return toNullableText(record.url ?? record.src ?? record.imageUrl ?? record.thumbUrl);
  }
  return null;
}

/**
 * 从快照 `sheet.items` 抽取按 `(sku, scope)` 规范化后的基础库存与销量行。
 *
 * `summary` 行直接读取 `INVENTORY_SCOPE_FIELDS.summary`（保留按 30D 销量加权的 `price30d`）；
 * 重复 `(sku, scope)` 保留最后一条有效记录以确保幂等写入不触发主键冲突。
 */
export function extractBaseInventorySalesRows(items: readonly Item[]): {
  rows: BaseInventorySalesRowRecord[];
  skuCount: number;
} {
  const deduped = new Map<string, BaseInventorySalesRowRecord>();
  const skus = new Set<string>();

  for (const item of items) {
    const cells = item?.cells;
    if (!cells || typeof cells !== 'object') continue;
    const sku = toTrimmedString(cells.skuCode);
    if (!sku) continue;
    skus.add(sku);

    const spu = toTrimmedString(cells.appSpu || toTrimmedString(cells.spuCode).split('-')[0] || '');
    const color = toTrimmedString(cells.color);
    const size = toTrimmedString(cells.size);
    const category = toTrimmedString(cells.category);
    const image = extractImageValue(cells.image ?? cells.spuImageUrl);
    const cost = toNullableNumber(cells.cost);
    const productStatus = toNullableText(cells.productStatus);
    const enabledStatus = toNullableText(cells.enabledStatus);

    for (const scope of BASE_INVENTORY_SCOPES) {
      const fields = INVENTORY_SCOPE_FIELDS[scope as InventoryScope];
      const row: BaseInventorySalesRowRecord = {
        sku,
        scope,
        spu,
        color,
        size,
        category,
        image,
        cost,
        productStatus,
        enabledStatus,
        availableStock: toNullableNumber(cells[fields.available]),
        overseasInTransit: toNullableNumber(cells[fields.overseasTransit]),
        productionInTransit: toNullableNumber(cells[fields.productionTransit]),
        totalInventory: toNullableNumber(cells[fields.totalInventory]),
        salesYesterday: fields.salesYesterday ? toNullableNumber(cells[fields.salesYesterday]) : null,
        sales7d: toNullableNumber(cells[fields.sales7d]),
        sales30d: toNullableNumber(cells[fields.sales30d]),
        sales90d: toNullableNumber(cells[fields.sales90d]),
        price30d: fields.price30d ? toNullableNumber(cells[fields.price30d]) : null,
      };
      deduped.set(`${sku}\0${scope}`, row);
    }
  }

  return {
    rows: Array.from(deduped.values()),
    skuCount: skus.size,
  };
}
