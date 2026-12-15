import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAppBuildReloadGuard } from '@/hooks/use-app-build-update';
import { useLocale } from '@/i18n';
import type { MoldingManualAdjustmentItem } from './workflow-api';

type Adjustments = MoldingManualAdjustmentItem[];

function adjustmentsChanged(drafts: readonly MoldingManualAdjustmentItem[], saved: readonly MoldingManualAdjustmentItem[]) {
  return drafts.length !== saved.length || drafts.some((item, index) => {
    const original = saved[index];
    return item.sku !== original.sku ||
      item.finalOrderQty20 !== original.finalOrderQty20 ||
      (item.reason ?? '') !== (original.reason ?? '');
  });
}

export function useMoldingReloadGuard(
  saving: boolean,
  drafts: readonly MoldingManualAdjustmentItem[],
  saved: readonly MoldingManualAdjustmentItem[] = [],
  hasConflicts = false,
  writeLock?: StageWriteLock,
  topupChanged = false,
) {
  const { t } = useLocale();
  const dirty = hasConflicts || adjustmentsChanged(drafts, saved);
  useStageDraftGuard(
    writeLock,
    dirty
      ? t(
          '阶段④有未保存的手工调整，请先保存二轮调整再刷新。',
          'Stage 4 has unsaved manual adjustments. Save Round-2 changes before refreshing.',
        )
      : topupChanged
        ? t(
            '阶段③勾选的补欠产批尚未重跑，请先重跑配码或还原勾选再刷新。',
            'Selected underproduction make-up SKUs in Stage 3 have not been re-run. Re-run molding or revert before refreshing.',
          )
        : undefined,
    saving
      ? t(
          '阶段④正在保存二轮调整，请等待保存完成后再刷新。',
          'Stage 4 is saving Round-2 adjustments. Please wait before refreshing.',
        )
      : undefined,
  );
}

// 服务端按整表替换。以最新回读为底，只重放人工增删和实际改过的字段。
type MoldingEdits = { batchId: string; base: Adjustments; items: Adjustments };
function mergeAdjustments(saved: Adjustments, edits: MoldingEdits) {
  const deletedEdits: Adjustments = [];
  const original = new Map(edits.base.map(item => [item.sku.toUpperCase(), item]));
  const result = new Map(saved.map(item => [item.sku.toUpperCase(), item]));
  for (const item of edits.items) {
    const key = item.sku.toUpperCase();
    const initial = original.get(key);
    original.delete(key);
    if (!initial) {
      result.set(key, item);
      continue;
    }
    const qtyChanged = item.finalOrderQty20 !== initial.finalOrderQty20;
    const reasonChanged = (item.reason ?? '') !== (initial.reason ?? '');
    if (!qtyChanged && !reasonChanged) continue;
    const latest = result.get(key);
    if (!latest) {
      // 回读已取消该调整。保留草稿供核对，禁止将原数量重新带入整表保存。
      deletedEdits.push(item);
      continue;
    }
    result.set(key, {
      ...latest,
      finalOrderQty20: qtyChanged ? item.finalOrderQty20 : latest.finalOrderQty20,
      reason: reasonChanged ? item.reason : latest.reason,
    });
  }
  for (const removed of original.keys()) result.delete(removed);
  return { drafts: [...result.values()], deletedEdits };
}

export function useMoldingDrafts(
  batchId: string,
  saved: Adjustments,
  busy: boolean,
  writeLock?: StageWriteLock,
  topupChanged = false,
) {
  const [local, setLocal] = useState<MoldingEdits | null>(null);
  const { drafts, deletedEdits } = local?.batchId === batchId
    ? mergeAdjustments(saved, local) : { drafts: saved, deletedEdits: [] };
  useMoldingReloadGuard(busy, drafts, saved, deletedEdits.length > 0, writeLock, topupChanged);
  useEffect(() => {
    setLocal(previous => {
      if (previous?.batchId !== batchId) return null;
      const merged = mergeAdjustments(saved, previous);
      return merged.deletedEdits.length || adjustmentsChanged(merged.drafts, saved) ? previous : null;
    });
  }, [batchId, saved]);
  const edit = useCallback((update: (items: Adjustments) => Adjustments) => {
    if (busy) return;
    setLocal(previous => {
      const merged = previous?.batchId === batchId ? mergeAdjustments(saved, previous) : null;
      if (merged?.deletedEdits.length) return previous;
      const items = update(merged?.drafts ?? saved);
      return adjustmentsChanged(items, saved) ? { batchId, base: saved, items } : null;
    });
  }, [batchId, busy, saved]);
  const adoptDeletions = () => {
    if (busy || !deletedEdits.length) return;
    setLocal(previous => {
      if (previous !== local) return previous;
      return adjustmentsChanged(drafts, saved) ? { batchId, base: saved, items: drafts } : null;
    });
  };
  const accept = () => setLocal(previous => previous === local ? null : previous);
  return { drafts, edit, accept, deletedEdits, adoptDeletions };
}

// 详情请求必须仍属于当前批次，且发出后没有更新的回读或写入回执。
export function useBatchDetailReads(batchId: string | null) {
  const latest = useRef(0);
  const selected = useRef(batchId);
  useEffect(() => {
    selected.current = batchId;
    latest.current += 1;
    return () => { selected.current = null; };
  }, [batchId]);
  return useCallback((id: string) => {
    if (selected.current !== id) return null;
    const revision = ++latest.current;
    return () => selected.current === id && latest.current === revision;
  }, []);
}

export type StageWriteLock = {
  busy: boolean;
  acquire: () => boolean;
  release: () => void;
  status: () => 'writing' | 'dirty' | 'idle';
  registerDraft: () => () => void;
};

// 写入由工作台持有，草稿随编辑区挂载。手动切换时同步读取锁，覆盖同一帧内的连续点击。
export function useStageWriteLock(reason: string): StageWriteLock {
  const active = useRef(false);
  const dirty = useRef(false);
  const [busy, setBusy] = useState(false);
  useAppBuildReloadGuard(busy ? reason : undefined);
  const acquire = useCallback(() => {
    if (active.current) return false;
    active.current = true;
    setBusy(true);
    return true;
  }, []);
  const release = useCallback(() => {
    active.current = false;
    setBusy(false);
  }, []);
  const status = useCallback<StageWriteLock['status']>(
    () => active.current ? 'writing' : dirty.current ? 'dirty' : 'idle',
    [],
  );
  const registerDraft = useCallback(() => {
    dirty.current = true;
    return () => { dirty.current = false; };
  }, []);
  return useMemo(() => ({ busy, acquire, release, status, registerDraft }), [busy, acquire, release, status, registerDraft]);
}

export function useStageDraftGuard(writeLock: StageWriteLock | undefined, draftReason?: string, savingReason?: string) {
  // 写入期间只由工作台提示，草稿状态持续保留到收到保存回执。
  useAppBuildReloadGuard(writeLock?.busy ? undefined : savingReason ?? draftReason);
  useLayoutEffect(() => {
    if (draftReason) return writeLock?.registerDraft();
  }, [draftReason, writeLock]);
}

export function useLeaderWriteLock() {
  const { t } = useLocale();
  return useStageWriteLock(
    t(
      '阶段⑤正在写入审核配置或重试归档，请等待回读完成后再刷新。',
      'Stage 5 is saving review config or retrying archive. Please wait before refreshing.',
    ),
  );
}

export function leaderBudgetChanged(budgetInput: string, savedBudget: number | null) {
  return budgetInput.trim() === '' ? savedBudget !== null : Number(budgetInput) !== savedBudget;
}

export function useLeaderReviewReloadGuard(
  saving: boolean,
  hasUnsavedParamDrift: boolean,
  budgetInput: string,
  savedBudget: number | null,
  newColorInput: string,
  writeLock?: StageWriteLock,
) {
  const { t } = useLocale();
  const budgetChanged = leaderBudgetChanged(budgetInput, savedBudget);
  useStageDraftGuard(
    writeLock,
    newColorInput.trim()
      ? t(
          '阶段⑤还有待添加的款号，请先添加并保存配置，或清空输入后再刷新。',
          'Stage 5 has unadded style codes. Add and save config or clear the input before refreshing.',
        )
      : hasUnsavedParamDrift || budgetChanged
        ? t(
            '阶段⑤有未保存的审核参数，请先保存配置再刷新。',
            'Stage 5 has unsaved review parameters. Save config before refreshing.',
          )
        : undefined,
    saving
      ? t(
          '阶段⑤正在保存审核配置，请等待保存完成后再刷新。',
          'Stage 5 is saving review config. Please wait before refreshing.',
        )
      : undefined,
  );
}
