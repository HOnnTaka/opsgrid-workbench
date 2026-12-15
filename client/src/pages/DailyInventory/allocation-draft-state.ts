import type { AllocationDraftValue, MaintainedColorRatio } from './allocation-config-service';
import type { SpuAllocationGroup } from '@shared/daily-inventory-v2';

export type AllocationCountryDrafts = Record<string, Record<string, AllocationDraftValue>>;

/** 首次编辑时冻结款色版本；继续编辑、刷新和恢复草稿均不能偷偷换成新版本。 */
export function captureAllocationDraftBaselines(
  previous: AllocationCountryDrafts, next: AllocationCountryDrafts,
  groups: readonly SpuAllocationGroup[], colors: readonly MaintainedColorRatio[],
): AllocationCountryDrafts {
  const identity = (country: string, spu: string, color: string) => JSON.stringify([country, spu.trim().toLowerCase(), color.trim()]);
  const records = new Map<string, MaintainedColorRatio | undefined>();
  for (const row of colors) {
    const key = identity(row.country, row.spu, row.color);
    records.set(key, records.has(key) ? undefined : row);
  }
  const bySku = new Map<string, MaintainedColorRatio | undefined>();
  const discontinuedSkus = new Set<string>();
  for (const group of groups) {
    for (const sku of group.skus) {
      const skuKey = JSON.stringify([group.country, sku.sku]);
      bySku.set(skuKey, records.get(identity(group.country, group.spu, sku.color || '默认色')));
      if (sku.isDiscontinued) discontinuedSkus.add(skuKey);
    }
  }
  for (const record of colors) bySku.set(JSON.stringify([record.country, `${record.spu.trim().toUpperCase()}-${record.color.trim()}-DEFAULT`]), records.get(identity(record.country, record.spu, record.color)));
  const result = { ...next };
  for (const [country, drafts] of Object.entries(next)) {
    if (drafts === previous[country]) continue;
    result[country] = Object.fromEntries(Object.entries(drafts).flatMap(([sku, draft]) => {
      const prior = previous[country]?.[sku];
      const skuKey = JSON.stringify([country, sku]);
      const record = bySku.get(skuKey);
      if (discontinuedSkus.has(skuKey) && draft.overrideRatio === 0) {
        const withoutVersion = !record && !prior?.colorBaseline?.version;
        const automaticBlank = draft.isCustomManual === false && record?.confirmedRatio == null;
        if (withoutVersion || automaticBlank) {
          return prior && (prior.overrideRatio !== 0 || prior.colorBaseline?.version) ? [[sku, prior] as const] : [];
        }
      }
      const colorBaseline = prior ? prior.colorBaseline : record?.version && record.syncStatus !== 'pending_mirror'
        ? { version: String(record.version), confirmedRatio: record.confirmedRatio } : undefined;
      return [[sku, { ...draft, colorBaseline }] as const];
    }));
  }
  return result;
}

export function clearSubmittedAllocationDrafts(current: AllocationCountryDrafts, submitted: AllocationCountryDrafts): AllocationCountryDrafts {
  const next = { ...current };
  for (const [country, drafts] of Object.entries(submitted)) {
    next[country] = { ...current[country] };
    for (const [sku, draft] of Object.entries(drafts)) {
      if (JSON.stringify(next[country][sku]) === JSON.stringify(draft)) delete next[country][sku];
    }
  }
  return next;
}
