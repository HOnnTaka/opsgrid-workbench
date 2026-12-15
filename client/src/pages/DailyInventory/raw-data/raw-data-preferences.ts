import { isLegacyHiddenInventoryField } from '@shared/daily-inventory-fields';
import { tStatic } from '@/i18n';
import type { RawSortPresetId, RawSortRule } from './raw-data-presets';
import type { FieldScope } from './raw-data-schema';

export type RawDensity = 'compact' | 'standard' | 'comfortable';
export type RawGridLinesMode = 'both' | 'horizontal';

export interface RawAppearancePreference {
  density: RawDensity;
  gridLines: RawGridLinesMode;
  conditionalFormatting: boolean;
  dataBars: boolean;
  wrapHeader: boolean;
}

export interface RawScopePreference {
  columnWidths: Record<string, number>;
  columnOrder: string[];
  visibleKeys: string[] | null;
  pinnedLeftKeys: string[] | null;
  sortPresetId: RawSortPresetId;
  customSortModel: RawSortRule[] | null;
}

export interface RawDataWorkbookPreferences {
  version: 2;
  appearance: RawAppearancePreference;
  scopes: Partial<Record<FieldScope, RawScopePreference>>;
}

export interface RawStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const RAW_DATA_PREFS_STORAGE_KEY = 'daily_inventory_raw_data_workbook_v2';

export const DENSITY_METRICS: Record<
  RawDensity,
  {
    label: string;
    rowHeight: number;
    headerHeight: number;
    groupHeaderHeight: number;
    fontSize: number;
    spacing: number;
  }
> = {
  compact: {
    get label() {
      return tStatic('紧凑', 'Compact');
    },
    rowHeight: 28,
    headerHeight: 28,
    groupHeaderHeight: 24,
    fontSize: 11,
    spacing: 4,
  },
  standard: {
    get label() {
      return tStatic('标准', 'Standard');
    },
    rowHeight: 34,
    headerHeight: 32,
    groupHeaderHeight: 26,
    fontSize: 12,
    spacing: 5,
  },
  comfortable: {
    get label() {
      return tStatic('舒展', 'Comfortable');
    },
    rowHeight: 40,
    headerHeight: 36,
    groupHeaderHeight: 28,
    fontSize: 12.5,
    spacing: 6,
  },
};

const VALID_SCOPES: ReadonlySet<string> = new Set<FieldScope>([
  'summary',
  'thailand',
  'philippines',
  'indonesia',
  'malaysia',
  'vietnam',
  'all',
]);

const VALID_PRESETS: ReadonlySet<string> = new Set<RawSortPresetId>([
  'smart',
  'replenish',
  'hotSales',
  'stockoutRisk',
  'styleCatalog',
]);

const LEGACY_PRESET_MAP: Record<string, RawSortPresetId> = {
  hot_sales: 'hotSales',
  stockout_risk: 'stockoutRisk',
  style_catalog: 'styleCatalog',
};

export function getDefaultAppearancePreference(): RawAppearancePreference {
  return {
    density: 'standard',
    gridLines: 'both',
    conditionalFormatting: true,
    dataBars: true,
    wrapHeader: false,
  };
}

export function getDefaultScopePreference(): RawScopePreference {
  return {
    columnWidths: {},
    columnOrder: [],
    visibleKeys: null,
    pinnedLeftKeys: null,
    sortPresetId: 'smart',
    customSortModel: null,
  };
}

export function getDefaultWorkbookPreferences(): RawDataWorkbookPreferences {
  return {
    version: 2,
    appearance: getDefaultAppearancePreference(),
    scopes: {},
  };
}

function clampColumnWidth(width: unknown): number | null {
  if (typeof width !== 'number' || !Number.isFinite(width)) return null;
  return Math.min(600, Math.max(48, Math.round(width)));
}

function cleanKeyList(
  rawList: unknown,
  validKeySet?: ReadonlySet<string>,
): string[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'string' || !entry) continue;
    if (isLegacyHiddenInventoryField(entry)) continue;
    if (validKeySet && !validKeySet.has(entry)) continue;
    if (seen.has(entry)) continue;
    seen.add(entry);
    result.push(entry);
  }
  return result;
}

export function sanitizeScopePreference(
  raw: Partial<RawScopePreference> | undefined | null,
  validKeySet?: ReadonlySet<string>,
): RawScopePreference {
  const defaults = getDefaultScopePreference();
  if (!raw || typeof raw !== 'object') return defaults;

  const columnWidths: Record<string, number> = {};
  if (raw.columnWidths && typeof raw.columnWidths === 'object') {
    for (const [key, value] of Object.entries(raw.columnWidths)) {
      if (isLegacyHiddenInventoryField(key)) continue;
      if (validKeySet && !validKeySet.has(key)) continue;
      const clamped = clampColumnWidth(value);
      if (clamped !== null) columnWidths[key] = clamped;
    }
  }

  const columnOrder = cleanKeyList(raw.columnOrder, validKeySet);
  const visibleKeys =
    raw.visibleKeys === null || raw.visibleKeys === undefined
      ? null
      : cleanKeyList(raw.visibleKeys, validKeySet);
  const pinnedLeftKeys =
    raw.pinnedLeftKeys === null || raw.pinnedLeftKeys === undefined
      ? null
      : cleanKeyList(raw.pinnedLeftKeys, validKeySet);

  const rawPreset = typeof raw.sortPresetId === 'string' ? raw.sortPresetId : '';
  const mappedPreset = LEGACY_PRESET_MAP[rawPreset] ?? rawPreset;
  const sortPresetId = VALID_PRESETS.has(mappedPreset)
    ? (mappedPreset as RawSortPresetId)
    : 'smart';

  let customSortModel: RawSortRule[] | null = null;
  if (Array.isArray(raw.customSortModel)) {
    const cleanedSort: RawSortRule[] = [];
    for (const rule of raw.customSortModel) {
      if (!rule || typeof rule !== 'object') continue;
      const colId = typeof rule.colId === 'string' ? rule.colId : '';
      const sort = rule.sort === 'asc' || rule.sort === 'desc' ? rule.sort : null;
      if (!colId || !sort || isLegacyHiddenInventoryField(colId)) continue;
      if (validKeySet && !validKeySet.has(colId)) continue;
      cleanedSort.push({ colId, sort });
    }
    if (cleanedSort.length > 0) customSortModel = cleanedSort;
  }

  return {
    columnWidths,
    columnOrder,
    visibleKeys,
    pinnedLeftKeys,
    sortPresetId,
    customSortModel,
  };
}

export function hasCustomScopeLayout(pref: RawScopePreference | undefined): boolean {
  if (!pref) return false;
  return (
    Object.keys(pref.columnWidths).length > 0 ||
    pref.columnOrder.length > 0 ||
    pref.visibleKeys !== null ||
    pref.pinnedLeftKeys !== null ||
    pref.customSortModel !== null ||
    pref.sortPresetId !== 'smart'
  );
}

function resolveDefaultStorage(): RawStorageAdapter | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadWorkbookPreferences(
  storage: RawStorageAdapter | null = resolveDefaultStorage(),
): RawDataWorkbookPreferences {
  const defaults = getDefaultWorkbookPreferences();
  if (!storage) return defaults;
  try {
    const rawText = storage.getItem(RAW_DATA_PREFS_STORAGE_KEY);
    if (!rawText) return defaults;
    const parsed = JSON.parse(rawText) as Partial<RawDataWorkbookPreferences>;
    if (!parsed || parsed.version !== 2) return defaults;

    const rawApp = parsed.appearance;
    const appearance: RawAppearancePreference = {
      density:
        rawApp?.density === 'compact' ||
        rawApp?.density === 'standard' ||
        rawApp?.density === 'comfortable'
          ? rawApp.density
          : defaults.appearance.density,
      gridLines:
        rawApp?.gridLines === 'both' || rawApp?.gridLines === 'horizontal'
          ? rawApp.gridLines
          : defaults.appearance.gridLines,
      conditionalFormatting:
        typeof rawApp?.conditionalFormatting === 'boolean'
          ? rawApp.conditionalFormatting
          : defaults.appearance.conditionalFormatting,
      dataBars:
        typeof rawApp?.dataBars === 'boolean'
          ? rawApp.dataBars
          : defaults.appearance.dataBars,
      wrapHeader:
        typeof rawApp?.wrapHeader === 'boolean'
          ? rawApp.wrapHeader
          : defaults.appearance.wrapHeader,
    };

    const scopes: Partial<Record<FieldScope, RawScopePreference>> = {};
    if (parsed.scopes && typeof parsed.scopes === 'object') {
      for (const [scopeKey, scopeValue] of Object.entries(parsed.scopes)) {
        if (!VALID_SCOPES.has(scopeKey)) continue;
        scopes[scopeKey as FieldScope] = sanitizeScopePreference(scopeValue);
      }
    }

    return { version: 2, appearance, scopes };
  } catch {
    return defaults;
  }
}

export function saveWorkbookPreferences(
  prefs: RawDataWorkbookPreferences,
  storage: RawStorageAdapter | null = resolveDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(RAW_DATA_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 忽略隐私模式或配额超限错误
  }
}
