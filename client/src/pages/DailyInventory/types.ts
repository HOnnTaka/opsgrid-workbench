import { getActiveLocale } from '@/i18n';
import { INVENTORY_SCOPE_FIELDS, inventoryFieldDisplayLabel } from '@shared/daily-inventory-fields';
import {
  DAILY_INVENTORY_DECISION_CONTRACT_VERSION,
  type DecisionDataQualityAuditV2,
  type DecisionRowV2,
} from '@shared/daily-inventory-v2';
export type {
  Column,
  Item,
  Sheet,
  Draft,
  Summary,
  DailyInventoryConfig,
  Config,
  ConfigUpdate,
  RiskSku,
  CountryStats,
  CalculationAudit,
  DataFreshness,
  DailyInventoryDecisionSnapshotV2,
  SnapshotManifest,
  DailyInventorySnapshot,
} from '@shared/api.interface';
import type {
  DailyInventorySnapshot,
  SnapshotManifest,
} from '@shared/api.interface';
import { projectFourCountryReplenishmentWideCells } from '@shared/four-country-replenishment-wide-fields';
import {
  decodeReplenishment,
  SUPPORTED_FOUR_COUNTRY_CONTRACT_VERSIONS,
} from './four-country-replenishment-compatibility';

const REQUIRED_CLIENT_SNAPSHOT_COLUMNS = [
  INVENTORY_SCOPE_FIELDS.vietnam.available,
  INVENTORY_SCOPE_FIELDS.vietnam.overseasTransit,
] as const;

/**
 * 校验本地缓存快照是否具备当前客户端所需的列契约及匹配的服务端 schemaVersion；
 * 仅在携带完整列数组（sheet.columns 非空）时核查必需列，保留对精简测试桩的兼容。
 */
export const isSnapshotCompatibleWithClientSchema = (
  snapshot: DailyInventorySnapshot | undefined | null,
  expectedManifest?: Pick<SnapshotManifest, 'schemaVersion'> | null,
): boolean => {
  if (!snapshot?.manifest) return false;
  if (
    expectedManifest?.schemaVersion &&
    snapshot.manifest.schemaVersion &&
    snapshot.manifest.schemaVersion !== expectedManifest.schemaVersion
  ) {
    return false;
  }
  const cols = snapshot.sheet?.columns;
  if (Array.isArray(cols) && cols.length > 0) {
    const keys = new Set(cols.map((col) => col?.key).filter(Boolean));
    if (!REQUIRED_CLIENT_SNAPSHOT_COLUMNS.every((key) => keys.has(key))) {
      return false;
    }
  }
  return true;
};

export const normalizeDailyInventorySnapshot = (
  snapshot: DailyInventorySnapshot,
): DailyInventorySnapshot => {
  const decisions = snapshot.decisionsV2;
  const compatible =
    Boolean(decisions) &&
    decisions?.contractVersion === DAILY_INVENTORY_DECISION_CONTRACT_VERSION &&
    decisions?.version === snapshot.manifest.version &&
    decisions?.snapshotDate === snapshot.manifest.snapshotDate &&
    Array.isArray(decisions?.rows) &&
    decisions?.total === decisions?.rows.length;
  const fourCountryReplenishment = snapshot.fourCountryReplenishment;
  const fourCountryReplenishmentCompatible = !fourCountryReplenishment || (
    SUPPORTED_FOUR_COUNTRY_CONTRACT_VERSIONS.includes(fourCountryReplenishment.contractVersion)
    && fourCountryReplenishment.version === snapshot.manifest.version && fourCountryReplenishment.baseDate === snapshot.manifest.snapshotDate
    && Array.isArray(fourCountryReplenishment.rows) && Array.isArray(fourCountryReplenishment.orderDates));
  // 旧混批制品曾只更新顶层版本，遗漏行内摘要。仅从本载荷已校验的完整结果重建，绝不放宽跨版本校验。
  const mixedSuffix = ':forced-mixed-v1';
  const mixedReplenishment = snapshot.manifest.ready && snapshot.manifest.forcedMixedBatches
    && snapshot.manifest.version.endsWith(mixedSuffix) && snapshot.sheet?.version === snapshot.manifest.version
    ? decodeReplenishment(fourCountryReplenishment, snapshot.manifest)
    : undefined;
  if (mixedReplenishment?.status === 'ready') {
    const sourceVersion = snapshot.manifest.version.slice(0, -mixedSuffix.length);
    const rows = new Map(mixedReplenishment.rows.map(row => [row.sku.trim().toUpperCase(), row]));
    let changed = false;
    const items = snapshot.sheet.items.map(item => {
      if (item.cells.q8Version !== sourceVersion || item.cells.q8Status !== 'ready') return item;
      const row = rows.get(String(item.cells.skuCode ?? '').trim().toUpperCase());
      if (!row) return item;
      const cells = { ...item.cells };
      for (const [key, value] of Object.entries(projectFourCountryReplenishmentWideCells(mixedReplenishment, row))) {
        // 与服务端 sheet 序列化一致：空摘要为字符串；异常结构继续交给版本守卫拒绝显示。
        if (typeof value === 'number' || typeof value === 'string') cells[key] = value;
        else if (value === null) cells[key] = '';
        else return item;
      }
      changed = true;
      return { ...item, cells };
    });
    if (changed) snapshot = { ...snapshot, sheet: { ...snapshot.sheet, items } };
  }
  return (compatible || !decisions) && fourCountryReplenishmentCompatible ? snapshot
    : { ...snapshot, decisionsV2: compatible ? decisions : undefined, fourCountryReplenishment: fourCountryReplenishmentCompatible ? fourCountryReplenishment : undefined };
};

export const indexDecisionRowsByLegacyId = (
  rows: readonly DecisionRowV2[],
): ReadonlyMap<string, DecisionRowV2> =>
  new Map(rows.map((row) => [row.legacyRowId, row]));
export type Page =
  | 'spuOperations'
  | 'homeG'
  | 'overview'
  | 'workbench'
  | 'workbenchB'
  | 'rankings'
  | 'spuHierarchy'
  | 'spuHierarchyNew'
  | 'sku'
  | 'sheet'
  | 'admin'
  | 'config'
  | 'targetMonthlyConfig'
  | 'reorderAllocationConfig'
  | 'styleColorPositionConfig'
  | 'turnoverDaysConfig';
export type CountryScope =
  | 'summary'
  | 'thai'
  | 'philippines'
  | 'indonesia'
  | 'malaysia'
  | 'vietnam';
export type Range = {
  row: number;
  col: number;
  endRow: number;
  endCol: number;
};
export type SkuScheme =
  | 'matrix'
  | 'drawer'
  | 'country'
  | 'kanban'
  | 'chart'
  | 'priority'
  | 'compare';

export const GROUPS = [
  '汇总数据',
  '泰国',
  '菲律宾',
  '印度尼西亚',
  '马来西亚',
  '越南',
];
export const STATION_FIELDS: Array<[string, string, string, string, string]> = [
  [
    '泰国',
    'thaiAvailableStock',
    'thaiAvailableStockRatio',
    'thaiOverseasInTransit',
    'thaiTotalStock',
  ],
  [
    '菲律宾',
    'philippinesAvailableStock',
    'philippinesStockSalesRatio',
    'philippinesOverseasInTransit',
    'phTotalStock',
  ],
  [
    '印度尼西亚',
    'idAvailableStock',
    'idnAvailableStockRatio',
    'idnOverseasInTransit',
    'idnTotalStock',
  ],
  [
    '马来西亚',
    'malaysiaAvailableStock',
    'malaysiaAvailableStockRatio',
    'malaysiaOverseasInTransit',
    'malaysiaTotalInventory',
  ],
  [
    '越南',
    'vietnamAvailableStock',
    'vietnamAvailableStockRatio',
    'vietnamOverseasInTransit',
    'vietnamTotalInventory',
  ],
];
export const COUNTRIES = [
  '泰国',
  '菲律宾',
  '印度尼西亚',
  '马来西亚',
  '越南',
] as const;

export const num = (value?: number) =>
  new Intl.NumberFormat(getActiveLocale() === 'en' ? 'en-US' : 'zh-CN', {
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
export const show = (value: unknown) =>
  value === null || value === undefined || value === ''
    ? '—'
    : typeof value === 'number'
      ? new Intl.NumberFormat(getActiveLocale() === 'en' ? 'en-US' : 'zh-CN', {
          maximumFractionDigits: 2,
        }).format(value)
      : String(value);

export const formatDataSyncTime = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(getActiveLocale() === 'en' ? 'en-US' : 'zh-CN', {
        hour12: false,
      });
};

export const translateField = inventoryFieldDisplayLabel;
