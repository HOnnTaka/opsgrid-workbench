import { OFFICIAL_31_SIZE_CURVE_TEMPLATES, normalizeCountryName } from './color-size-allocation';
import type { DecisionCountryName } from './daily-inventory-v2';
import type {
  SizeCurveHistoryActionType,
  SizeCurveHistorySource,
  SizeCurveRatioDiffItem,
} from './api.interface';
import type { CountrySizeCurvePreset, SizeCategoryType } from './size-curve-constants';

export const SIZE_CURVE_NUMERIC_SIZES = [
  26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45,
] as const;

export type SizeCurveNumericSize = (typeof SIZE_CURVE_NUMERIC_SIZES)[number];
export type SizeCurveSizeColumnKey = `size${SizeCurveNumericSize}`;
export type SizeCurveSizeSnakeKey = `size_${SizeCurveNumericSize}`;

export interface SyncedSizeCurveRowLike {
  id?: string | null;
  baseRecordId?: string | null;
  base_record_id?: string | null;
  templateId?: string | null;
  template_id?: string | null;
  name?: string | null;
  country?: string | null;
  category?: string | null;
  sizeSegment?: string | null;
  size_segment?: string | null;
  status?: string | null;
  version?: number | string | null;
  sizeRatioJson?: string | Record<string, unknown> | null;
  size_ratio_json?: string | Record<string, unknown> | null;
  updateTime?: string | null;
  update_time?: string | null;
  updatedAt?: Date | string | null;
  _updated_at?: Date | string | null;
  updatedBy?: string | null;
  isActive?: boolean | null;
  ratios?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface OfficialSizeCurveMeta {
  isOfficial: boolean;
  isOfficial817: boolean;
  sourceRevision: number | null;
  initialRatios: Record<string, number> | null;
  initialIsActive: boolean | null;
  onPlateSegments: string[];
  sourceDetails: Record<string, unknown> | null;
}

export interface SizeCurveAuditSnapshot {
  id: string;
  templateId: string;
  recordId: string | null;
  baseRecordId: string | null;
  name: string;
  country: string;
  category: string;
  sizeSegment: string;
  status: string;
  isActive: boolean;
  version: number;
  ratios: Record<string, number>;
}

export function cleanSizeKey(size: string | number): string {
  return String(size ?? '').replace(/码$/, '').trim();
}

export function sizeColumnKey(size: number): SizeCurveSizeColumnKey {
  return `size${size}` as SizeCurveSizeColumnKey;
}

export function sizeSnakeColumnKey(size: number): SizeCurveSizeSnakeKey {
  return `size_${size}` as SizeCurveSizeSnakeKey;
}

export function sizeBitableField(size: number): string {
  return `${size}码`;
}

export function parseSyncedNumeric(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeScaleRatioEntries(
  entries: Array<[string, number]>,
): Record<string, number> {
  if (entries.length === 0) return {};
  const sum = entries.reduce((acc, [, v]) => acc + v, 0);
  const scale = sum > 1.5 ? 100 : 1;
  const out: Record<string, number> = {};
  for (const [rawKey, rawVal] of entries.sort((a, b) => Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0]))) {
    const key = cleanSizeKey(rawKey);
    if (!key) continue;
    out[key] = Number((rawVal / scale).toFixed(6));
  }
  return out;
}

/**
 * 从同步表行或历史快照中提取 0~1 比例字典：
 * - 只要 `size26`..`size45`（或 `size_26`..`size_45`）存在任一非空数值列，严格以其为主权威（忽略过时的 size_ratio_json）；
 * - 若 20 个数值列全为空，依次兜底解析 `sizeRatioJson` / `size_ratio_json` 或 `ratios`。
 */
export function extractRatiosFromSyncedRow(
  row: Partial<SyncedSizeCurveRowLike> | null | undefined,
): Record<string, number> {
  if (!row || typeof row !== 'object') return {};

  const numericEntries: Array<[string, number]> = [];
  for (const size of SIZE_CURVE_NUMERIC_SIZES) {
    const raw = row[sizeColumnKey(size)] ?? row[sizeSnakeColumnKey(size)];
    const parsed = parseSyncedNumeric(raw);
    if (parsed !== null && parsed >= 0) {
      numericEntries.push([String(size), parsed]);
    }
  }
  if (numericEntries.length > 0) {
    return normalizeScaleRatioEntries(numericEntries);
  }

  const rawJson = row.sizeRatioJson ?? row.size_ratio_json ?? row.ratios;
  if (rawJson !== undefined && rawJson !== null && rawJson !== '') {
    let parsedObj: unknown = rawJson;
    if (typeof rawJson === 'string') {
      try {
        parsedObj = JSON.parse(rawJson);
      } catch {
        parsedObj = null;
      }
    }
    if (parsedObj && typeof parsedObj === 'object' && !Array.isArray(parsedObj)) {
      const jsonEntries: Array<[string, number]> = [];
      for (const [k, v] of Object.entries(parsedObj as Record<string, unknown>)) {
        const clean = cleanSizeKey(k);
        const num = parseSyncedNumeric(v);
        if (clean && num !== null && num >= 0) {
          jsonEntries.push([clean, num]);
        }
      }
      if (jsonEntries.length > 0) {
        return normalizeScaleRatioEntries(jsonEntries);
      }
    }
  }

  return {};
}

export function extractStatusIsActive(
  row: { status?: unknown; isActive?: unknown } | null | undefined,
): boolean {
  if (!row || typeof row !== 'object') return true;
  if (typeof row.status === 'string' && row.status.trim()) {
    return row.status.trim() === '启用';
  }
  if (typeof row.isActive === 'boolean') {
    return row.isActive;
  }
  return true;
}

export function formatShanghaiTimestampString(date = new Date()): string {
  return new Date(date.getTime() + 8 * 3600 * 1000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
}

/**
 * 构造可直接写入双向同步表 `inventory_size_curves` 的标准列对象。
 * 注意 Drizzle 的 `numeric` 列使用字符串形式（如 `'9.41'`、`'1'`）以保证精度与类型兼容。
 */
export function buildSyncedSizeCurveColumns(input: {
  templateId: string;
  name: string;
  country: string;
  category: string;
  sizeSegment: string;
  isActive: boolean;
  version: number;
  ratios: Record<string, number>;
  updateTime?: string;
}): Record<string, unknown> {
  const normalizedEntries: Array<[string, number]> = [];
  for (const [rawSize, rawVal] of Object.entries(input.ratios ?? {})) {
    const clean = cleanSizeKey(rawSize);
    const num = parseSyncedNumeric(rawVal);
    if (clean && num !== null && num >= 0) {
      normalizedEntries.push([clean, num]);
    }
  }
  const normalizedRatios = normalizeScaleRatioEntries(normalizedEntries);
  const pctMap: Record<string, number> = {};
  for (const [size, ratio] of Object.entries(normalizedRatios)) {
    pctMap[size] = Number((ratio * 100).toFixed(4));
  }

  const columns: Record<string, unknown> = {
    templateId: input.templateId,
    name: input.name,
    country: input.country,
    category: input.category,
    sizeSegment: input.sizeSegment,
    status: input.isActive ? '启用' : '停用',
    version: String(Math.max(1, Math.round(Number(input.version) || 1))),
    sizeRatioJson: JSON.stringify(pctMap),
    updateTime: input.updateTime ?? formatShanghaiTimestampString(),
  };

  for (const size of SIZE_CURVE_NUMERIC_SIZES) {
    const pct = pctMap[String(size)];
    columns[sizeColumnKey(size)] = pct !== undefined ? String(pct) : null;
  }

  return columns;
}

export function resolveOfficialSizeCurveMeta(
  templateId: string,
  sizeSegment?: string | null,
): OfficialSizeCurveMeta {
  const tpl = OFFICIAL_31_SIZE_CURVE_TEMPLATES.find((item) => item.id === templateId);
  if (!tpl) {
    const seg = String(sizeSegment ?? '').trim();
    return {
      isOfficial: false,
      isOfficial817: false,
      sourceRevision: null,
      initialRatios: null,
      initialIsActive: null,
      onPlateSegments: seg ? [seg] : [],
      sourceDetails: null,
    };
  }

  const initialRatios: Record<string, number> = {};
  for (const [size, weight] of Object.entries(tpl.weights)) {
    initialRatios[cleanSizeKey(size)] = Number((Number(weight) / 100).toFixed(6));
  }

  return {
    isOfficial: true,
    isOfficial817: true,
    sourceRevision: 1364,
    initialRatios,
    initialIsActive: tpl.isActive,
    onPlateSegments: [...tpl.onPlateSegments],
    sourceDetails: {
      sourceCategory: tpl.sourceCategory,
      fetchMethod: tpl.fetchMethod,
      supplementarySize: tpl.supplementarySize,
      remark: tpl.remark,
      initialIsActive: tpl.isActive,
    },
  };
}

export function computeSizeCurveIsModified(
  ratios: Record<string, number>,
  isActive: boolean,
  officialMeta: OfficialSizeCurveMeta,
): boolean {
  if (!officialMeta.isOfficial || !officialMeta.initialRatios) {
    return false;
  }
  if (officialMeta.initialIsActive !== null && Boolean(isActive) !== Boolean(officialMeta.initialIsActive)) {
    return true;
  }
  const cleanCurrent: Record<string, number> = {};
  for (const [k, v] of Object.entries(ratios ?? {})) {
    cleanCurrent[cleanSizeKey(k)] = Number(v) || 0;
  }
  const currentKeys = Object.keys(cleanCurrent).sort();
  const initialKeys = Object.keys(officialMeta.initialRatios).sort();
  if (currentKeys.length !== initialKeys.length) return true;
  for (let i = 0; i < currentKeys.length; i += 1) {
    if (currentKeys[i] !== initialKeys[i]) return true;
    if (Math.abs((cleanCurrent[currentKeys[i]] ?? 0) - (officialMeta.initialRatios[initialKeys[i]] ?? 0)) > 0.0005) {
      return true;
    }
  }
  return false;
}

export function buildSizeCurveContentFingerprint(payload: {
  templateId: string;
  name?: string | null;
  country: string;
  category: string;
  sizeSegment?: string | null;
  isActive: boolean;
  ratios: Record<string, number>;
}): string {
  const ratioPairs = Object.entries(payload.ratios ?? {})
    .map(([size, val]) => [cleanSizeKey(size), Number((Number(val) || 0).toFixed(4))] as const)
    .filter(([size]) => size !== '')
    .sort((a, b) => Number(a[0]) - Number(b[0]) || a[0].localeCompare(b[0]));

  return JSON.stringify({
    templateId: String(payload.templateId ?? '').trim(),
    name: String(payload.name ?? '').trim(),
    country: normalizeCountryName(payload.country),
    category: String(payload.category ?? '').trim(),
    sizeSegment: String(payload.sizeSegment ?? '').trim(),
    isActive: Boolean(payload.isActive),
    ratios: ratioPairs,
  });
}

export function mapSyncedRowToPreset(row: SyncedSizeCurveRowLike): CountrySizeCurvePreset {
  const templateId = String(row.templateId ?? row.template_id ?? row.id ?? '').trim();
  const sizeSegment = String(row.sizeSegment ?? row.size_segment ?? '').trim();
  const officialMeta = resolveOfficialSizeCurveMeta(templateId, sizeSegment);
  const ratios = extractRatiosFromSyncedRow(row);
  const isActive = extractStatusIsActive(row);
  const versionNum = parseSyncedNumeric(row.version);
  const version = versionNum !== null && versionNum >= 1 ? Math.round(versionNum) : 1;
  const rawCountry = String(row.country ?? '').trim();
  const country = (normalizeCountryName(rawCountry) || '泰国') as DecisionCountryName;
  const category = (String(row.category ?? '通用').trim() || '通用') as SizeCategoryType;
  const name = String(row.name ?? templateId).trim() || templateId;
  const baseRecordId = (row.baseRecordId ?? row.base_record_id ?? null) as string | null;
  const recordId = row.id ? String(row.id) : null;
  const isModified = computeSizeCurveIsModified(ratios, isActive, officialMeta);

  const rawUpdatedAt = row.updatedAt ?? row._updated_at;
  const updatedAt = rawUpdatedAt instanceof Date
    ? rawUpdatedAt.toISOString()
    : typeof rawUpdatedAt === 'string' && rawUpdatedAt.trim()
      ? rawUpdatedAt
      : typeof row.updateTime === 'string' && row.updateTime.trim()
        ? row.updateTime
        : typeof row.update_time === 'string' && row.update_time.trim()
          ? row.update_time
          : undefined;

  return {
    id: templateId,
    name,
    country,
    category,
    ratios,
    sizeSegment,
    onPlateSegments: officialMeta.onPlateSegments,
    isOfficial: officialMeta.isOfficial,
    isOfficial817: officialMeta.isOfficial817,
    isModified,
    isDefault: false,
    isActive,
    kind: 'segment',
    sourceRevision: officialMeta.sourceRevision ?? undefined,
    initialRatios: officialMeta.initialRatios ?? undefined,
    version,
    baseRecordId,
    recordId,
    contentFingerprint: buildSizeCurveContentFingerprint({
      templateId,
      name,
      country,
      category,
      sizeSegment,
      isActive,
      ratios,
    }),
    updatedBy: typeof row.updatedBy === 'string' ? row.updatedBy : null,
    updatedAt,
  };
}

export function computeSizeCurveRatioDiffs(
  oldRatios: Record<string, number> | null | undefined,
  newRatios: Record<string, number> | null | undefined,
): SizeCurveRatioDiffItem[] {
  const oldClean = new Map<string, number>();
  for (const [k, v] of Object.entries(oldRatios ?? {})) {
    const clean = cleanSizeKey(k);
    const num = parseSyncedNumeric(v);
    if (clean && num !== null) oldClean.set(clean, num);
  }
  const newClean = new Map<string, number>();
  for (const [k, v] of Object.entries(newRatios ?? {})) {
    const clean = cleanSizeKey(k);
    const num = parseSyncedNumeric(v);
    if (clean && num !== null) newClean.set(clean, num);
  }

  const allSizes = [...new Set([...oldClean.keys(), ...newClean.keys()])].sort(
    (a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b),
  );

  const diffs: SizeCurveRatioDiffItem[] = [];
  for (const size of allSizes) {
    const oldRatio = oldClean.has(size) ? Number(oldClean.get(size)!.toFixed(6)) : null;
    const newRatio = newClean.has(size) ? Number(newClean.get(size)!.toFixed(6)) : null;
    const deltaPp = Number((((newRatio ?? 0) - (oldRatio ?? 0)) * 100).toFixed(2));
    if (oldRatio === null || newRatio === null || Math.abs(deltaPp) >= 0.005) {
      diffs.push({ size, oldRatio, newRatio, deltaPp });
    }
  }
  return diffs;
}

export function resolveSizeCurveSourceLabel(source: SizeCurveHistorySource): string {
  switch (source) {
    case 'approval':
      return '审批生效';
    case 'bitable_sync':
      return '多维表同步';
    case 'baseline':
      return '初始基准';
    case 'web':
    default:
      return '看板维护';
  }
}

export function classifySizeCurveAuditAction(params: {
  rawAction: string;
  oldActive: boolean | null;
  newActive: boolean | null;
  ratioDiffs: SizeCurveRatioDiffItem[];
  hasMetaChange: boolean;
  isReset?: boolean;
  isRestore?: boolean;
  isDelete?: boolean;
  isCreate?: boolean;
  isBaseline?: boolean;
}): { actionType: SizeCurveHistoryActionType; actionLabel: string } {
  const raw = String(params.rawAction ?? '').toLowerCase();
  if (params.isBaseline || raw === 'baseline' || raw === 'size_curve.baseline') {
    return { actionType: 'baseline', actionLabel: '初始基准' };
  }
  if (params.isCreate || raw === 'create' || raw === 'size_curve.create' || raw === 'size_curve.bitable_create') {
    return { actionType: 'create', actionLabel: '新建模板' };
  }
  if (params.isDelete || raw === 'delete' || raw === 'size_curve.delete' || raw === 'size_curve.bitable_delete') {
    return { actionType: 'delete', actionLabel: '删除模板' };
  }
  if (params.isReset || raw === 'reset' || raw === 'size_curve.reset') {
    return { actionType: 'reset', actionLabel: '重置基准' };
  }
  if (params.isRestore || raw === 'restore' || raw === 'size_curve.restore') {
    return { actionType: 'restore', actionLabel: '版本回退' };
  }
  if (raw === 'enable' || raw === 'size_curve.enable' || raw === 'size_curve.bitable_enable') {
    return { actionType: 'enable', actionLabel: '启用模板' };
  }
  if (raw === 'disable' || raw === 'size_curve.disable' || raw === 'size_curve.bitable_disable') {
    return { actionType: 'disable', actionLabel: '停用模板' };
  }

  if (
    params.oldActive !== null &&
    params.newActive !== null &&
    params.oldActive !== params.newActive &&
    params.ratioDiffs.length === 0 &&
    !params.hasMetaChange
  ) {
    return params.newActive
      ? { actionType: 'enable', actionLabel: '启用模板' }
      : { actionType: 'disable', actionLabel: '停用模板' };
  }

  return { actionType: 'update', actionLabel: '修改比例' };
}

export function hasSizeCurveMetaChange(
  oldSnap: Pick<SizeCurveAuditSnapshot, 'name' | 'category' | 'sizeSegment'> | null | undefined,
  newSnap: Pick<SizeCurveAuditSnapshot, 'name' | 'category' | 'sizeSegment'> | null | undefined,
): boolean {
  if (!oldSnap || !newSnap) return false;
  return (
    oldSnap.name !== newSnap.name ||
    oldSnap.category !== newSnap.category ||
    oldSnap.sizeSegment !== newSnap.sizeSegment
  );
}

export function inferSizeCurveAuditSource(
  rawAction: string | null | undefined,
  details?: Record<string, unknown> | null,
  actorId?: string | null,
): SizeCurveHistorySource {
  const action = String(rawAction ?? '').trim().toLowerCase();
  const detailSource = details?.source;
  const isBaseline = action === 'baseline' || action.endsWith('.baseline');
  if (detailSource === 'bitable_sync' || action.includes('bitable_') || actorId === '多维表同步') {
    return 'bitable_sync';
  }
  if (detailSource === 'baseline' || isBaseline) {
    return 'baseline';
  }
  if (detailSource === 'approval' || String(actorId ?? '').includes('审批')) {
    return 'approval';
  }
  return 'web';
}

export function buildSizeCurveAuditSnapshot(
  raw: Record<string, unknown> | null | undefined,
): SizeCurveAuditSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as SyncedSizeCurveRowLike;
  const templateId = String(row.templateId ?? row.template_id ?? row.id ?? '').trim();
  if (!templateId) return null;

  const isActive = extractStatusIsActive(row);
  const ratios = extractRatiosFromSyncedRow(row);
  const versionNum = parseSyncedNumeric(row.version);
  const version = versionNum !== null && versionNum >= 1 ? Math.round(versionNum) : 1;
  const sizeSegment = String(row.sizeSegment ?? row.size_segment ?? '').trim();
  const baseRecordId = (row.baseRecordId ?? row.base_record_id ?? null) as string | null;
  const recordId =
    row.recordId && typeof row.recordId === 'string'
      ? row.recordId
      : row.id && String(row.id) !== templateId
        ? String(row.id)
        : null;

  return {
    id: templateId,
    templateId,
    recordId,
    baseRecordId,
    name: String(row.name ?? templateId).trim() || templateId,
    country: normalizeCountryName(String(row.country ?? '')) || String(row.country ?? ''),
    category: String(row.category ?? '通用').trim() || '通用',
    sizeSegment,
    status: isActive ? '启用' : '停用',
    isActive,
    version,
    ratios,
  };
}
