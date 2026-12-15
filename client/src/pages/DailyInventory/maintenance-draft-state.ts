export const ALLOCATION_POSITION_SPU_DRAFT_KEY = 'inventory-allocation-position-spu-drafts';
export const ALLOCATION_POSITION_COLOR_DRAFT_KEY = 'inventory-allocation-position-color-drafts';
export const TARGET_POSITION_DRAFT_PREFIX = 'daily_inventory_target_pos_drafts_v1_';

type TargetPositionSnapshot<T extends string> = {
  drafts: Record<string, T>;
  baselines: Record<string, T>;
  revisions?: Record<string, string>;
};

export function readTargetPositionSnapshot<T extends string>(key: string): TargetPositionSnapshot<T> {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      drafts: parsed?.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : {},
      baselines: parsed?.baselines && typeof parsed.baselines === 'object' ? parsed.baselines : {},
      revisions: parsed?.revisions && typeof parsed.revisions === 'object' ? parsed.revisions : {},
    };
  } catch {
    return { drafts: {}, baselines: {} };
  }
}

/** 目标页按款号和国家维护修订号，兼容没有修订号的旧草稿。 */
export function writeTargetPositionSnapshot<T extends string>(key: string, state: TargetPositionSnapshot<T>): void {
  const previous = readTargetPositionSnapshot<T>(key);
  const revision = crypto.randomUUID();
  const revisions: Record<string, string> = {};
  for (const [field, value] of Object.entries(state.drafts)) {
    const unchanged = previous.drafts[field] === value && previous.baselines[field] === state.baselines[field];
    const current = unchanged ? previous.revisions?.[field] : revision;
    if (current) revisions[field] = current;
  }
  localStorage.setItem(key, JSON.stringify({
    drafts: state.drafts, baselines: state.baselines,
    ...(Object.keys(revisions).length ? { revisions } : {}),
  }));
}

export function clearSubmittedDraftValues<Value>(current: Record<string, Value>, submitted: Record<string, Value>): Record<string, Value> {
  const next = { ...current };
  for (const [key, value] of Object.entries(submitted)) {
    if (JSON.stringify(next[key]) === JSON.stringify(value)) delete next[key];
  }
  return next;
}

/** 仅移除已提交且仍与提交内容一致的字段，保存期间的新编辑继续保留。 */
export function clearSubmittedDraftFields<Value extends object>(
  current: Record<string, Value>, submitted: Record<string, Value>,
  sameRevision: (key: string, field: string) => boolean = () => true,
): Record<string, Value> {
  const next = { ...current };
  for (const [key, saved] of Object.entries(submitted)) {
    if (!next[key]) continue;
    const remaining = { ...next[key] };
    for (const field of Object.keys(saved) as Array<keyof Value>) {
      if (sameRevision(key, String(field)) && JSON.stringify(remaining[field]) === JSON.stringify(saved[field])) delete remaining[field];
    }
    if (Object.keys(remaining).length) next[key] = remaining;
    else delete next[key];
  }
  return next;
}

export function readPositionDraftSnapshot<Value extends object>(key: string): {
  drafts: Record<string, Value>;
  revisions: Record<string, Record<string, string>>;
} {
  try {
    const raw = localStorage.getItem(key);
    const stored = raw ? JSON.parse(raw) : {};
    return stored?.format === 'position-drafts-v2'
      ? { drafts: stored.drafts ?? {}, revisions: stored.revisions ?? {} }
      : { drafts: stored || {}, revisions: {} };
  } catch {
    return { drafts: {}, revisions: {} };
  }
}

export function writePositionDraftSnapshot<Value extends object>(key: string, drafts: Record<string, Value>): void {
  const previous = readPositionDraftSnapshot<Value>(key);
  const revision = crypto.randomUUID();
  const revisions = Object.fromEntries(Object.entries(drafts).map(([row, fields]) => [
    row,
    Object.fromEntries(Object.entries(fields).map(([field, value]) => {
      const previousFields = previous.drafts[row] as Record<string, unknown> | undefined;
      const unchanged = previousFields && JSON.stringify(previousFields[field]) === JSON.stringify(value);
      return [field, unchanged ? previous.revisions[row]?.[field] : revision];
    })),
  ]));
  localStorage.setItem(key, JSON.stringify({ format: 'position-drafts-v2', drafts, revisions }));
}
