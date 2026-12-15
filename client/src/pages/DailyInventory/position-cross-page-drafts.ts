import {
  clearSubmittedDraftFields,
  readPositionDraftSnapshot,
  readTargetPositionSnapshot,
  writeTargetPositionSnapshot,
  TARGET_POSITION_DRAFT_PREFIX,
  ALLOCATION_POSITION_SPU_DRAFT_KEY,
  ALLOCATION_POSITION_COLOR_DRAFT_KEY,
  writePositionDraftSnapshot,
} from './maintenance-draft-state';
import {
  COUNTRY_PROP_MAP,
  getColorStatusDraftSnapshot,
  getSpuPositionDraftSnapshot,
  getStylePositionDraftSnapshot,
  normalizeColorStatus,
  normalizePositionTier,
  positionReadbackMatches,
  saveColorStatusDrafts,
  saveSpuPositionDrafts,
  saveStylePositionDrafts,
  type ColorStatus,
  type ColorStatusDraftMap,
  type CountryName,
  type PositionCountryProp,
  type PositionTier,
  type SpuPositionDraftMap,
  type StyleColorPositionItem,
} from './style-position-service';

export interface CrossPageSpuPositionChange {
  kind: 'spu';
  spu: string;
  country: CountryName;
  oldTier: PositionTier;
  newTier: PositionTier;
}

export interface CrossPageColorPositionChange {
  kind: 'color';
  spu: string;
  color: string;
  country: CountryName;
  oldStatus: ColorStatus;
  newStatus: ColorStatus;
}

export type CrossPagePositionChange = CrossPageSpuPositionChange | CrossPageColorPositionChange;

const TARGET_POSITION_SCOPES = ['all', '泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南'] as const;

type AllocationSpuDraft = { country: CountryName; spu: string; tier: PositionTier; original: PositionTier };
type AllocationColorDraft = {
  country: CountryName;
  spu: string;
  color: string;
  status: ColorStatus;
  original: ColorStatus;
};

type CapturedFieldItem =
  | {
      kind: 'spu';
      change: CrossPageSpuPositionChange;
      countryProp: PositionCountryProp;
      spuFields: SpuPositionDraftMap;
      legacyFields: Record<string, Partial<StyleColorPositionItem>>;
    }
  | {
      kind: 'color';
      change: CrossPageColorPositionChange;
      countryProp: PositionCountryProp;
      colorFields: ColorStatusDraftMap;
      legacyFields: Record<string, Partial<StyleColorPositionItem>>;
    };

export function captureRelatedPositionDrafts() {
  const targets = new Map(TARGET_POSITION_SCOPES.map(scope => [
    scope, readTargetPositionSnapshot<PositionTier>(TARGET_POSITION_DRAFT_PREFIX + scope),
  ] as const));
  return {
    targets,
    spu: readPositionDraftSnapshot<AllocationSpuDraft>(ALLOCATION_POSITION_SPU_DRAFT_KEY),
    color: readPositionDraftSnapshot<AllocationColorDraft>(ALLOCATION_POSITION_COLOR_DRAFT_KEY),
  };
}

function sameAllocationDraft<T extends object>(
  key: string,
  before: ReturnType<typeof readPositionDraftSnapshot<T>>,
  current: ReturnType<typeof readPositionDraftSnapshot<T>>,
): boolean {
  return !!before.drafts[key] && JSON.stringify(before.drafts[key]) === JSON.stringify(current.drafts[key]) &&
    Object.keys(current.drafts[key] ?? {}).every(field => before.revisions[key]?.[field] === current.revisions[key]?.[field]);
}

export interface CapturedPositionPageDrafts {
  fields: CapturedFieldItem[];
  related: ReturnType<typeof captureRelatedPositionDrafts>;
  spu: ReturnType<typeof getSpuPositionDraftSnapshot>;
  color: ReturnType<typeof getColorStatusDraftSnapshot>;
  legacy: ReturnType<typeof getStylePositionDraftSnapshot>;
}

/** 捕获定位维护页中即将被本次跨页保存覆盖的旧草稿及版本戳，便于保存后仅清理未继续编辑的字段。 */
export function captureSupersededPositionPageDrafts(
  changes: readonly CrossPagePositionChange[],
): CapturedPositionPageDrafts {
  const spu = getSpuPositionDraftSnapshot();
  const color = getColorStatusDraftSnapshot();
  const legacy = getStylePositionDraftSnapshot();

  const fields: CapturedFieldItem[] = changes.map((change) => {
    const countryProp = COUNTRY_PROP_MAP[change.country];
    const normalizedSpu = change.spu.trim().toUpperCase();

    if (change.kind === 'spu') {
      const spuField = `${countryProp}Spu` as const;
      const superseded = (value: string | null | undefined) =>
        value !== undefined &&
        (normalizePositionTier(value) === change.oldTier || normalizePositionTier(value) === change.newTier);

      const spuFields: SpuPositionDraftMap = {};
      const legacyFields: Record<string, Partial<StyleColorPositionItem>> = {};
      for (const [key, draft] of Object.entries(spu.drafts)) {
        if (key.trim().toUpperCase() === normalizedSpu && superseded(draft[countryProp])) {
          spuFields[key] = { [countryProp]: draft[countryProp] };
        }
      }
      for (const [key, draft] of Object.entries(legacy.drafts)) {
        if (!key.startsWith('spu:') || key.slice(4).trim().toUpperCase() !== normalizedSpu) continue;
        if (superseded(draft[spuField])) legacyFields[key] = { [spuField]: draft[spuField] };
        if (superseded(draft[countryProp])) {
          legacyFields[key] = { ...legacyFields[key], [countryProp]: draft[countryProp] };
        }
      }
      return { kind: 'spu', change, countryProp, spuFields, legacyFields };
    }

    const skuField = `${countryProp}Sku` as const;
    const targetColor = change.color.trim();
    const supersededColor = (value: string | null | undefined) =>
      value !== undefined &&
      (normalizeColorStatus(value) === change.oldStatus || normalizeColorStatus(value) === change.newStatus);

    const colorFields: ColorStatusDraftMap = {};
    const legacyFields: Record<string, Partial<StyleColorPositionItem>> = {};
    for (const [key, draft] of Object.entries(color.drafts)) {
      const sep = key.lastIndexOf('|');
      if (sep <= 0) continue;
      if (key.slice(0, sep).trim().toUpperCase() !== normalizedSpu) continue;
      if (key.slice(sep + 1).trim() !== targetColor) continue;
      if (supersededColor(draft[countryProp])) {
        colorFields[key] = { [countryProp]: draft[countryProp] };
      }
    }
    for (const [key, draft] of Object.entries(legacy.drafts)) {
      if (key.startsWith('spu:')) continue;
      const sep = key.lastIndexOf('|');
      if (sep <= 0) continue;
      if (key.slice(0, sep).trim().toUpperCase() !== normalizedSpu) continue;
      if (key.slice(sep + 1).trim() !== targetColor) continue;
      if (supersededColor(draft[skuField])) legacyFields[key] = { [skuField]: draft[skuField] };
      if (supersededColor(draft[countryProp])) {
        legacyFields[key] = { ...legacyFields[key], [countryProp]: draft[countryProp] };
      }
    }
    return { kind: 'color', change, countryProp, colorFields, legacyFields };
  });

  return { fields, spu, color, legacy, related: captureRelatedPositionDrafts() };
}

export function verifiedPositionChanges(
  changes: readonly CrossPagePositionChange[],
  positions: Record<string, StyleColorPositionItem>,
): CrossPagePositionChange[] {
  if (!changes.length) return [];
  const matches = positionReadbackMatches(positions);
  return changes.filter(change => change.kind === 'spu'
    ? matches.spu(change.spu, COUNTRY_PROP_MAP[change.country], change.newTier)
    : matches.color(change.spu, change.color, COUNTRY_PROP_MAP[change.country], change.newStatus));
}

/** 只移除回读一致且修订号未变化的定位草稿，其他工作台复用同一批已核实的变更。 */
export function clearCapturedPositionPageDrafts(
  captured: CapturedPositionPageDrafts,
  positions: Record<string, StyleColorPositionItem>,
): CrossPagePositionChange[] {
  const verified = verifiedPositionChanges(captured.fields.map(item => item.change), positions);
  if (!verified.length) return [];
  const confirmed = new Set(verified);
  const currentSpu = getSpuPositionDraftSnapshot();
  const currentColor = getColorStatusDraftSnapshot();
  const currentLegacy = getStylePositionDraftSnapshot();

  let spuDrafts = currentSpu.drafts;
  let colorDrafts = currentColor.drafts;
  let legacyDrafts = currentLegacy.drafts;

  for (const item of captured.fields) {
    if (!confirmed.has(item.change)) continue;
    if (item.kind === 'spu') {
      if (Object.keys(item.spuFields).length) {
        spuDrafts = clearSubmittedDraftFields(
          spuDrafts,
          item.spuFields,
          (key, field) => currentSpu.revisions[key]?.[field] === captured.spu.revisions[key]?.[field],
        );
      }
      if (Object.keys(item.legacyFields).length) {
        legacyDrafts = clearSubmittedDraftFields(
          legacyDrafts,
          item.legacyFields,
          (key, field) => currentLegacy.revisions[key]?.[field] === captured.legacy.revisions[key]?.[field],
        );
      }
      continue;
    }

    if (Object.keys(item.colorFields).length) {
      colorDrafts = clearSubmittedDraftFields(
        colorDrafts,
        item.colorFields,
        (key, field) => currentColor.revisions[key]?.[field] === captured.color.revisions[key]?.[field],
      );
    }
    if (Object.keys(item.legacyFields).length) {
      legacyDrafts = clearSubmittedDraftFields(
        legacyDrafts,
        item.legacyFields,
        (key, field) => currentLegacy.revisions[key]?.[field] === captured.legacy.revisions[key]?.[field],
      );
    }
  }

  if (spuDrafts !== currentSpu.drafts) saveSpuPositionDrafts(spuDrafts);
  if (colorDrafts !== currentColor.drafts) saveColorStatusDrafts(colorDrafts);
  if (legacyDrafts !== currentLegacy.drafts) saveStylePositionDrafts(legacyDrafts);
  return verified;
}

/** 清理目标维护页与返单比例页中已与最新保存值一致的冗余草稿；保留改成了其他值的草稿供原页复核。 */
export function clearSupersededTargetAndAllocationPositionDrafts(
  changes: readonly CrossPagePositionChange[],
  captured: ReturnType<typeof captureRelatedPositionDrafts>,
  options?: { skipTarget?: boolean; skipAllocation?: boolean },
): void {
  if (typeof localStorage === 'undefined' || !changes.length) return;

  const spuChanges = changes.filter((item): item is CrossPageSpuPositionChange => item.kind === 'spu');
  const colorChanges = changes.filter((item): item is CrossPageColorPositionChange => item.kind === 'color');

  if (!options?.skipTarget && spuChanges.length > 0) {
    const spuLookup = new Map<string, PositionTier>();
    for (const change of spuChanges) {
      spuLookup.set(`${change.spu.trim().toUpperCase()}|${change.country}`, change.newTier);
    }
    for (const scope of TARGET_POSITION_SCOPES) {
      const storageKey = `${TARGET_POSITION_DRAFT_PREFIX}${scope}`;
      try {
        const prior = captured.targets.get(scope);
        if (!prior || !Object.keys(prior.drafts).length) continue;
        const { drafts: nextDrafts, baselines: nextBaselines, revisions } = readTargetPositionSnapshot<PositionTier>(storageKey);
        let changed = false;
        for (const [key, draftTier] of Object.entries(nextDrafts)) {
          if (prior.drafts[key] !== draftTier || prior.baselines[key] !== nextBaselines[key] ||
            prior.revisions?.[key] !== revisions?.[key]) continue;
          const sep = key.lastIndexOf('|');
          if (sep <= 0) continue;
          const lookupKey = `${key.slice(0, sep).trim().toUpperCase()}|${key.slice(sep + 1)}`;
          const newTier = spuLookup.get(lookupKey);
          if (newTier && normalizePositionTier(draftTier) === newTier) {
            delete nextDrafts[key];
            delete nextBaselines[key];
            changed = true;
          }
        }
        if (changed) {
          writeTargetPositionSnapshot(storageKey, { drafts: nextDrafts, baselines: nextBaselines });
        }
      } catch {
        // 目标页本地草稿损坏时不影响当前保存主流程。
      }
    }
  }

  if (!options?.skipAllocation) {
    if (spuChanges.length > 0) {
      const spuLookup = new Map<string, PositionTier>();
      for (const change of spuChanges) {
        spuLookup.set(`${change.country}|${change.spu.trim().toUpperCase()}`, change.newTier);
      }
      try {
        const snapshot = readPositionDraftSnapshot<AllocationSpuDraft>(ALLOCATION_POSITION_SPU_DRAFT_KEY);
        const nextDrafts = { ...snapshot.drafts };
        let changed = false;
        for (const [key, draft] of Object.entries(nextDrafts)) {
          if (!sameAllocationDraft(key, captured.spu, snapshot)) continue;
          const newTier = spuLookup.get(key);
          if (newTier && draft && normalizePositionTier(draft.tier) === newTier) {
            delete nextDrafts[key];
            changed = true;
          }
        }
        if (changed) {
          writePositionDraftSnapshot(ALLOCATION_POSITION_SPU_DRAFT_KEY, nextDrafts);
        }
      } catch {
        // 比例页本地草稿存储异常时跳过清理，留待比例页刷新后按最新值重算。
      }
    }

    if (colorChanges.length > 0) {
      const colorLookup = new Map<string, ColorStatus>();
      for (const change of colorChanges) {
        colorLookup.set(
          `${change.country}|${change.spu.trim().toUpperCase()}|${change.color.trim()}`,
          change.newStatus,
        );
      }
      try {
        const snapshot = readPositionDraftSnapshot<AllocationColorDraft>(ALLOCATION_POSITION_COLOR_DRAFT_KEY);
        const nextDrafts = { ...snapshot.drafts };
        let changed = false;
        for (const [key, draft] of Object.entries(nextDrafts)) {
          if (!sameAllocationDraft(key, captured.color, snapshot)) continue;
          const newStatus = colorLookup.get(key);
          if (newStatus && draft && normalizeColorStatus(draft.status) === newStatus) {
            delete nextDrafts[key];
            changed = true;
          }
        }
        if (changed) {
          writePositionDraftSnapshot(ALLOCATION_POSITION_COLOR_DRAFT_KEY, nextDrafts);
        }
      } catch {
        // 比例页本地草稿存储异常时跳过清理，留待比例页刷新后按最新值重算。
      }
    }
  }
}
