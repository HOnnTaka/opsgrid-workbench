import { tStatic, type AppLocale } from '@/i18n';
import {
  normalizeProductPositionTier, normalizeSkuPositionStatus, type SpuAllocationGroup, type CountrySizeCurvePreset,
} from '@shared/daily-inventory-v2';
import {
  classifyColorPositioning,
  findMatchingSizeCurveTemplate,
  normalizeSizeWeights,
} from '@shared/daily-inventory-semantics';
import { normalizeAllocationSizeLabel, type SizeCurveTemplate } from '@shared/color-size-allocation';
import type { AllocationDiffItem, AllocationDraftValue, MaintainedColorRatio } from './allocation-config-service';

export const ALLOCATION_BALANCE_LABELS = {
  balanced: '已配平',
  unbalanced: '未配平',
  'not-required': '无需配平',
  discontinued: '已停售',
} as const;

export function getAllocationBalanceLabel(
  status: keyof typeof ALLOCATION_BALANCE_LABELS,
  locale?: AppLocale,
): string {
  switch (status) {
    case 'balanced':
      return tStatic('已配平', 'Balanced', locale);
    case 'unbalanced':
      return tStatic('未配平', 'Unbalanced', locale);
    case 'not-required':
      return tStatic('无需配平', 'Not Required', locale);
    case 'discontinued':
      return tStatic('已停售', 'Discontinued', locale);
  }
}

/** 款组的 isBalanced 同时涵盖配平和豁免；页面需要区分这两种状态。 */
export function getAllocationBalanceStatus(group: SpuAllocationGroup): keyof typeof ALLOCATION_BALANCE_LABELS {
  if (group.isAllObsolete || [group.spuPosition, group.productPosition].some((position) =>
    position === '不返单' || normalizeProductPositionTier(position) === '淘汰' || normalizeSkuPositionStatus(position) === '淘汰')) {
    return 'discontinued';
  }
  if (group.isUnpositioned) return 'not-required';
  const hasNoSkuPosition = group.totalFinalRatio <= 0.0005 && group.skus.length > 0 &&
    group.skus.every((sku) => sku.skuPosition === '无' || sku.productPosition === '无');
  if (hasNoSkuPosition) return 'not-required';
  return group.isBalanced && Math.abs(group.totalFinalRatio - 1) <= 0.0005 ? 'balanced' : 'unbalanced';
}

/**
 * 基于颜色级底表确认比例重算款组的配平状态（不篡改 SKU 派生 finalRatio）。
 * 当某国缺有效尺码模板导致 SKU 派生归零时，仍以在售色的底表确认比例之和（或草稿编辑和）
 * 判断款内是否已 100% 配平，避免将已配平款误判为「未配平」。
 */
export function reconcileMaintainedColorGroupBalance(
  group: SpuAllocationGroup,
  confirmedRatioMap: ReadonlyMap<string, number | null>,
): SpuAllocationGroup {
  if (!group.skus.length) return group;

  const colorMap = new Map<string, typeof group.skus>();
  for (const sku of group.skus) {
    const colorName = sku.color || '默认色';
    const list = colorMap.get(colorName);
    if (list) list.push(sku);
    else colorMap.set(colorName, [sku]);
  }

  let activeColorSum = 0;
  let obsoleteConfirmedSum = 0;
  const spuUpper = group.spu.trim().toUpperCase();

  for (const [colorName, colorSkus] of colorMap.entries()) {
    const isColorObsolete =
      colorSkus.length > 0 &&
      colorSkus.every(
        (s) =>
          Boolean(s.isObsolete) ||
          classifyColorPositioning({
            productPosition:
              s.skuPosition && s.skuPosition !== '未标注' && s.skuPosition !== '未找到'
                ? s.skuPosition
                : s.productPosition,
            spuPosition: s.spuPosition || group.spuPosition,
            isObsolete: s.isObsolete,
          }).status === 'eliminated',
      );
    const derivedColorSum = colorSkus.reduce((sum, s) => sum + (s.finalRatio || 0), 0);
    const hasColorDraft = colorSkus.some((s) => Boolean(s.isDraft));
    const maintained = confirmedRatioMap.get(`${group.country}__${spuUpper}__${colorName.trim()}`);

    if (isColorObsolete) {
      if (typeof maintained === 'number' && Number.isFinite(maintained) && maintained > 0) {
        obsoleteConfirmedSum += maintained;
      }
    } else {
      activeColorSum += resolveDisplayedColorRatio(maintained, derivedColorSum, hasColorDraft);
    }
  }

  const isAllNonePosition =
    group.skus.length > 0 &&
    group.skus.every((s) => s.skuPosition === '无' || s.productPosition === '无');
  const isNotAvailableInCountry = isAllNonePosition && activeColorSum <= 0.0005;
  const isExempt = group.isAllObsolete || group.isUnpositioned || isNotAvailableInCountry;

  const isActiveBalanced = Math.abs(activeColorSum - 1.0) <= 0.0005;
  const isObsoleteShareBalanced =
    !group.hasDraft &&
    obsoleteConfirmedSum > 0.0001 &&
    activeColorSum > 0.0001 &&
    Math.abs(activeColorSum + obsoleteConfirmedSum - 1.0) <= 0.0005;

  const effectiveTotal = isObsoleteShareBalanced ? 1 : Number(activeColorSum.toFixed(4));
  const isBalanced = isExempt || isActiveBalanced || isObsoleteShareBalanced;
  const diffRatio = isExempt || isBalanced ? 0 : Number((effectiveTotal - 1.0).toFixed(4));

  if (
    group.totalFinalRatio === effectiveTotal &&
    group.isBalanced === isBalanced &&
    group.diffRatio === diffRatio
  ) {
    return group;
  }

  return {
    ...group,
    totalFinalRatio: effectiveTotal,
    isBalanced,
    diffRatio,
  };
}

/**
 * 底表有记录但当前货盘没有对应 SKU 的款色（例如被"已过滤停售"筛掉）需要合成占位行。
 * 占位行只能复用底表定位，未知时保持未定位，严禁臆造"新品"，否则停售色会被误标为新品。
 */
export function resolveSyntheticColorPosition(record: Pick<MaintainedColorRatio, 'positioning' | 'isObsolete'>) {
  if (record.positioning === 'eliminated' || record.isObsolete) {
    return { spuPosition: '淘汰', productPosition: '淘汰', isObsoleteColor: true };
  }
  if (record.positioning === 'new_product') {
    return { spuPosition: '新品', productPosition: '新品', isObsoleteColor: false };
  }
  return { spuPosition: undefined, productPosition: undefined, isObsoleteColor: false };
}

/**
 * 全局过滤停售时，底表只补回已明确维护比例的款色；0% 是有效确认值，空值不补回。
 */
export function shouldShowFilteredMaintenanceColor(
  includeDiscontinued: boolean,
  confirmedRatio: number | null | undefined,
): boolean {
  return includeDiscontinued || (typeof confirmedRatio === 'number' && Number.isFinite(confirmedRatio));
}

export function buildMaintainedColorDraftKey(spu: string, color: string): string {
  return `${spu.trim().toUpperCase()}-${color.trim()}-DEFAULT`;
}

export function findMaintainedColorDraft(
  drafts: Readonly<Record<string, AllocationDraftValue>>,
  spu: string,
  color: string,
): AllocationDraftValue | undefined {
  const canonicalKey = buildMaintainedColorDraftKey(spu, color);
  const rawKey = `${spu.trim()}-${color.trim()}-DEFAULT`;
  return drafts[canonicalKey]
    ?? drafts[rawKey]
    ?? Object.entries(drafts).find(([key]) => key.toUpperCase() === canonicalKey.toUpperCase())?.[1];
}

export function resolveMaintainedColorPlaceholder(
  record: MaintainedColorRatio,
  drafts: Readonly<Record<string, AllocationDraftValue>>,
  includeDiscontinued: boolean,
  isDiscontinued: boolean,
) {
  // 淘汰色只读：不读取历史草稿，直接展示底表确认比例，避免旧草稿看起来仍可保存。
  const isObsolete = record.positioning === 'eliminated' || Boolean(record.isObsolete);
  const draft = isObsolete ? undefined : findMaintainedColorDraft(drafts, record.spu, record.color);
  const isStaleZero = isDiscontinued && record.confirmedRatio === null &&
    draft?.overrideRatio === 0 && !draft.colorBaseline?.version;
  const hasDraft = draft !== undefined && !isStaleZero;
  const effectiveRatio = hasDraft ? draft.overrideRatio : record.confirmedRatio;
  if (!shouldShowFilteredMaintenanceColor(includeDiscontinued, effectiveRatio)) return null;
  return { effectiveRatio, hasDraft, isDiscontinued, ...resolveSyntheticColorPosition(record) };
}

export function normalizeAllocationSize(size: string): string {
  return normalizeAllocationSizeLabel(size);
}

export function normalizeMaintainedSizeWeights(sizes: readonly string[], template: SizeCurveTemplate | null | undefined) {
  return normalizeSizeWeights([...new Set(sizes)], template);
}

/** 款级基准跨颜色汇总，同一鞋码的不同显示标签只计一次权重。 */
export function normalizeStyleBenchmarkSizeWeights(sizes: readonly string[], template: SizeCurveTemplate | null | undefined) {
  const normalized = normalizeSizeWeights([...new Set(sizes.map(normalizeAllocationSize))], template);
  if (normalized.status !== 'SUCCESS') return normalized;
  return { ...normalized, weights: Object.fromEntries(sizes.map((size) => [size, normalized.weights[normalizeAllocationSize(size)]])) };
}

export interface NormalizedSizeCategory {
  /** 归一后的唯一鞋码键（如 36） */
  sizeKey: string;
  /** 展示用尺码标签（数字鞋码统一为 36码） */
  label: string;
  /** 归并到该尺码的原始标签（如 36码 / 黑白色36 / 黑色36码） */
  rawSizes: string[];
}

const NUMERIC_SIZE_KEY = /^\d+$/;

/** 全款拟合图按唯一鞋码归并标签，避免同码异标签（36 / 36码 / 黑白色36）被拆成多个横轴分类。 */
export function buildNormalizedSizeCategories(sizes: readonly string[]): NormalizedSizeCategory[] {
  const groups = new Map<string, NormalizedSizeCategory>();
  for (const raw of sizes) {
    const label = String(raw ?? '').trim();
    if (!label) continue;
    const sizeKey = normalizeAllocationSize(label);
    if (!sizeKey) continue;
    const existing = groups.get(sizeKey);
    if (existing) {
      if (!existing.rawSizes.includes(label)) existing.rawSizes.push(label);
      continue;
    }
    groups.set(sizeKey, {
      sizeKey,
      // 数字鞋码统一展示为 36码；均码等非鞋码保留原始标签（normalizeAllocationSize 会去掉尾部“码”）
      label: NUMERIC_SIZE_KEY.test(sizeKey) ? `${sizeKey}码` : label,
      rawSizes: [label],
    });
  }
  return [...groups.values()].sort((a, b) => {
    const aNumeric = NUMERIC_SIZE_KEY.test(a.sizeKey);
    const bNumeric = NUMERIC_SIZE_KEY.test(b.sizeKey);
    if (aNumeric && bNumeric) return Number(a.sizeKey) - Number(b.sizeKey);
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a.sizeKey.localeCompare(b.sizeKey, 'zh-Hans-CN');
  });
}

/**
 * 拟合曲线按唯一鞋码归一，返回以归一码为键的模板权重。
 * 模板缺失、停用或可用尺码缺权重时保持 REVIEW_REQUIRED，调用方按空值展示。
 */
export function resolveSizeBenchmarkWeights(
  sizes: readonly string[],
  template: SizeCurveTemplate | null | undefined,
) {
  return normalizeSizeWeights([...new Set(sizes.map(normalizeAllocationSize))], template);
}

/** 拟合图 tooltip 的百分比展示：缺少模板权重时明确显示“—”，不能把 null 拼成 undefined%。 */
export function formatSizeFittingPercent(value: unknown): string {
  if (value === null || value === undefined || value === '' || value === '-') return '—';
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? `${numeric}%` : '—';
}

export function createMaintenanceTemplateResolver(curves: readonly CountrySizeCurvePreset[]) {
  const templates: SizeCurveTemplate[] = curves.filter((curve) => curve.kind === 'segment').map((curve) => {
    const weights = Object.fromEntries(Object.entries(curve.ratios).map(([size, ratio]) => [normalizeAllocationSize(size), ratio * 100]));
    return {
      id: curve.id, country: curve.country, category: curve.category,
      sizeSegment: curve.sizeSegment || '', onPlateSegments: curve.onPlateSegments || [],
      isActive: curve.isActive !== false, weights, totalWeight: Object.values(weights).reduce((sum, weight) => sum + weight, 0),
    };
  });
  return (country: string, category: string, segment?: string | null, sizes?: string[]) =>
    findMatchingSizeCurveTemplate(country, category, segment, sizes, templates);
}

export function createMaintainedSizeCurveMatcher(curves: readonly CountrySizeCurvePreset[]) {
  const resolve = createMaintenanceTemplateResolver(curves);
  return (...args: Parameters<typeof resolve>) => {
    const template = resolve(...args);
    return template?.isActive ? template : null;
  };
}

export type ColorAllocationDiff = {
  key: string;
  country: string;
  spu: string;
  color: string;
  oldRatio: number;
  newRatio: number;
  diffRatio: number;
  remark: string;
  colorBaseline?: AllocationDiffItem['colorBaseline'];
};

export function aggregateColorAllocationDiffs(
  diffs: readonly AllocationDiffItem[],
  groups: readonly SpuAllocationGroup[],
): ColorAllocationDiff[] {
  const changed = new Map<string, ColorAllocationDiff>();
  for (const diff of diffs) {
    const color = diff.color || '默认色';
    const key = JSON.stringify([diff.country, diff.spu, color]);
    if (!changed.has(key)) {
      const group = groups.find((item) => item.country === diff.country && item.spu === diff.spu);
      const newRatio = group?.skus
        .filter((sku) => (sku.color || '默认色') === color)
        .reduce((sum, sku) => sum + sku.finalRatio, 0) ?? 0;
      changed.set(key, { key, country: diff.country, spu: diff.spu, color, oldRatio: newRatio, newRatio, diffRatio: 0, remark: diff.remark, colorBaseline: diff.colorBaseline });
    }
    const row = changed.get(key)!;
    if (row.colorBaseline?.version !== diff.colorBaseline?.version || row.colorBaseline?.confirmedRatio !== diff.colorBaseline?.confirmedRatio) row.colorBaseline = undefined;
    row.oldRatio -= diff.newRatio - diff.oldRatio;
    row.diffRatio += diff.newRatio - diff.oldRatio;
  }
  for (const row of changed.values()) {
    if (row.colorBaseline) {
      row.oldRatio = row.colorBaseline.confirmedRatio ?? 0;
      row.diffRatio = row.newRatio - row.oldRatio;
    }
  }
  return [...changed.values()].sort((left, right) =>
    left.country.localeCompare(right.country) || left.spu.localeCompare(right.spu) || left.color.localeCompare(right.color),
  );
}

/** 无草稿时展示底表确认值，不从可能暂停的 SKU 派生值反推。 */
export function resolveDisplayedColorRatio(
  confirmedRatio: number | null | undefined,
  derivedRatio: number,
  hasDraft: boolean,
): number {
  return !hasDraft && typeof confirmedRatio === 'number' ? confirmedRatio : derivedRatio;
}

/** 未确认且无草稿时留空，严格区别于已确认 0.00%（ADR-0007）。 */
export function resolveColorRatioCellInitialText(
  ratio: number | null | undefined,
  unconfirmed: boolean,
  hasDraft: boolean,
): string {
  if (unconfirmed && !hasDraft) return '';
  return typeof ratio === 'number' && Number.isFinite(ratio) ? (ratio * 100).toFixed(2) : '';
}

/** 手工输入与草稿使用相同精度，空白和非法值都不能成为确认比例。 */
export function parseColorRatioInput(text: string): number | null {
  const value = text.trim();
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)\s*%?$/.test(value)) return null;
  const percent = Number(value.replace('%', ''));
  return Number.isFinite(percent) && percent <= 100 ? Number((percent / 100).toFixed(4)) : null;
}

export function parseRatioClipboard(text: string): number[] {
  const lines = text.trim().split(/\r?\n/);
  if (!text.trim()) throw new Error(tStatic('剪贴板没有比例数据', 'Clipboard contains no ratio data'));
  return lines.map((line) => {
    const value = line.trim();
    if (!/^\d+(?:\.\d+)?\s*%?$/.test(value)) {
      throw new Error(tStatic('请复制单列比例数值，例如 25.8%，不要包含表头或两列参考', 'Copy a single column of ratio values (e.g. 25.8%) without headers or reference columns'));
    }
    const ratio = Number(value.replace('%', '').trim()) / 100;
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
      throw new Error(tStatic('比例必须在 0% 到 100% 之间', 'Ratios must be between 0% and 100%'));
    }
    return ratio;
  });
}

export function keepStyleRowsTogether<Row extends { spu: string }>(rows: readonly Row[]): Row[] {
  const groups = new Map<string, Row[]>();
  rows.forEach((row) => groups.set(row.spu, [...(groups.get(row.spu) || []), row]));
  return [...groups.values()].flat();
}

/**
 * 汇总模式下按款收集待配平款式集合。
 * 待配平按款判定：只要任一颜色在任一国家未配平，整款即为待配平款，筛选时保留该款全部颜色用于配平；
 * 单色配平状态与款级存在偏差时正是需要同款其它颜色作为参照，逐色保留反而让配平失去对照。
 */
export function resolveSummaryUnbalancedSpus<
  Row extends { spu: string; countryData: Record<string, { isUnbalanced?: boolean }> }
>(rows: readonly Row[], countries: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (const r of rows) {
    if (countries.some((c) => Boolean(r.countryData[c]?.isUnbalanced))) {
      set.add(r.spu.trim().toUpperCase());
    }
  }
  return set;
}

/**
 * 汇总模式下按款收集 30d 偏离款式集合。
 * 只要任一颜色在任一国家触发 30d 偏离阈值，整款即标记为偏离款，以便后续筛选时保留该款全部颜色用于配平。
 */
export function resolveSummaryDivergentSpus<
  Row extends { spu: string; countryData: Record<string, { isOverThreshold30d?: boolean }> }
>(rows: readonly Row[], countries: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (const r of rows) {
    if (countries.some((c) => Boolean(r.countryData[c]?.isOverThreshold30d))) {
      set.add(r.spu.trim().toUpperCase());
    }
  }
  return set;
}

