import type { NotificationDestination } from './inventory-notifications';
import { calculateSalesChangeRatio, type SalesBatchComparisonItem } from './inventory-sales-batch';
import { normalizeProductPositionTier, type DecisionCountryCode } from './daily-inventory-v2';

export const COLOR_REVIEW_NOTIFICATION_ENDPOINT = '/api/inventory-push/color-review-notification';
export const DEFAULT_COLOR_REVIEW_TITLE = '颜色比例复核提醒';
export const DEFAULT_COLOR_REVIEW_TEMPLATE = `**{{country}} · {{cycle}}**
本周期比对 {{totalItems}} 个款色，30d 比例偏差超过告警阈值的异常款色 **{{anomalyCount}}** 项（涉及 **{{anomalySpuCount}}** 款），阈值：≤3色 ±{{thresholdFew}}pp / ≥4色 ±{{thresholdMany}}pp。

> 当前消息仅包含本国异常款色。实拍图按款号聚合、颜色横向展开，数量较多时自动接续。`;

export const COLOR_REVIEW_COUNTRIES: readonly { code: DecisionCountryCode; name: string }[] = [
  { code: 'TH', name: '泰国' },
  { code: 'PH', name: '菲律宾' },
  { code: 'ID', name: '印度尼西亚' },
  { code: 'MY', name: '马来西亚' },
  { code: 'VN', name: '越南' },
] as const;

export type ColorReviewCountryCode = DecisionCountryCode;
export type ColorReviewCountryDestinations = Partial<Record<DecisionCountryCode, NotificationDestination[]>>;

export const COLOR_REVIEW_TEMPLATE_VARIABLES = {
  country: '当前国家',
  countryCode: '当前国家代码',
  threshold: '偏离阈值（百分比，兼容旧模板）',
  thresholdFew: '≤3色款的偏离阈值（百分点）',
  thresholdMany: '≥4色款的偏离阈值（百分点）',
  scheduleDays: '每月复核日期',
  cycle: '复核周期',
  batchId: '销量批次',
  totalItems: '比对款色项数',
  anomalyCount: '异常款色项数',
  anomalySpuCount: '异常款数（SPU 去重）',
  countrySummary: '各国异常款数汇总',
  countryDetails: '各国异常款数及款色明细',
} as const;

export type ColorReviewTemplateContext = Record<keyof typeof COLOR_REVIEW_TEMPLATE_VARIABLES, string | number>;
export interface ColorReviewNotificationConfig {
  title?: string;
  template?: string;
  destinations?: NotificationDestination[];
  countryDestinations?: ColorReviewCountryDestinations;
  globalDestinations?: NotificationDestination[];
  scheduleDays?: number[];
  divergenceThreshold?: number;
  /** 单款 3 色及以内（≤3色）30d 比例偏差告警阈值（百分比），默认 10 */
  thresholdFewColors?: number;
  /** 单款 3 色以上（>3色）30d 比例偏差告警阈值（百分比），默认 5 */
  thresholdManyColors?: number;
}

export function normalizeCountryDestinations(input?: unknown): ColorReviewCountryDestinations {
  if (!input || typeof input !== 'object') return {};
  const result: ColorReviewCountryDestinations = {};
  const validCodes: readonly DecisionCountryCode[] = ['TH', 'PH', 'ID', 'MY', 'VN'];
  for (const code of validCodes) {
    const list = (input as Record<string, unknown>)[code];
    if (Array.isArray(list)) {
      const seen = new Set<string>();
      const validDests: NotificationDestination[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const type = (item as { type?: unknown }).type;
        const id = String((item as { id?: unknown }).id || '').trim();
        const name = (item as { name?: unknown }).name ? String((item as { name?: unknown }).name) : undefined;
        if ((type === 'user' || type === 'group') && id) {
          const key = `${type}:${id}`;
          if (!seen.has(key)) {
            seen.add(key);
            validDests.push({ type, id, ...(name ? { name } : {}) });
          }
        }
      }
      if (validDests.length) {
        result[code] = validDests;
      }
    }
  }
  return result;
}

export function mergeCountryDestinations(
  countryDestinations?: ColorReviewCountryDestinations | null,
  fallbackDestinations?: NotificationDestination[] | null,
): NotificationDestination[] {
  const seen = new Set<string>();
  const merged: NotificationDestination[] = [];
  if (countryDestinations) {
    for (const list of Object.values(countryDestinations)) {
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item?.id) continue;
          const key = `${item.type}:${item.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(item);
          }
        }
      }
    }
  }
  if (Array.isArray(fallbackDestinations)) {
    for (const item of fallbackDestinations) {
      if (!item?.id) continue;
      const key = `${item.type}:${item.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }
  return merged;
}

/**
 * 解析指定国家异常卡片的最终投递目标：
 * - 若配置了国别专属目标与全局抄送目标（`globalDestinations`），二者叠加并按 `type:id` 去重；
 * - 未配置全局抄送且已存在国别专属目标时，其余国家保持空列表（不泄露至历史 `destinations`）。
 */
export function getCountryDestinationsFor(
  countryCode: DecisionCountryCode,
  config?: ColorReviewNotificationConfig | null,
): NotificationDestination[] {
  if (!config) return [];
  const countryList = config.countryDestinations?.[countryCode];
  const globalList = config.globalDestinations;
  const merged = mergeCountryDestinations(
    Array.isArray(countryList) && countryList.length > 0 ? { [countryCode]: countryList } : null,
    Array.isArray(globalList) && globalList.length > 0 ? globalList : null,
  );
  if (merged.length > 0) {
    return merged;
  }
  const hasCountryOverrides = Object.values(config.countryDestinations || {})
    .some((destinations) => Array.isArray(destinations) && destinations.length > 0);
  return hasCountryOverrides ? [] : (config.destinations || []);
}

export interface ColorReviewAnomalyImageItem {
  country: string;
  countryCode?: DecisionCountryCode;
  spu: string;
  color: string;
  imageUrl?: string | null;
  positioning?: string | null;
  /** 款式定位 (SPU 级定位：T0 / T1 / T2 / 新品 / 礼品 / 未找到 等) */
  spuPosition?: string | null;
  currentSales30d: number;
  baselineSales30d: number | null;
  deltaRatio: number | null;
  suggestedRatio?: number | null;
  suggestedRatio90d?: number | null;
  confirmedRatio?: number | null;
  /** 30d 比例偏差 = 当前确认比例 − 30d 参考比例 */
  divergence30d?: number | null;
  /** 单款颜色数 */
  colorCount?: number;
  /** 款色适用的偏差预警阈值（%） */
  thresholdPercent?: number;
  status?: string;
  needsReview?: boolean;
  isAnomaly?: boolean;
  variation?: SalesBatchComparisonItem | null;
}

export interface ColorReviewImageData {
  page?: { number: number; total: number; countryCode: DecisionCountryCode };
  cycle: string;
  batchId: string;
  generatedAt?: string;
  divergenceThreshold: number;
  /** >3 色款的偏差告警阈值（百分比）；历史冻结数据缺省，渲染时按同档处理 */
  divergenceThresholdMany?: number;
  /** 未维护确认比例（留空）的款色数，图上提示覆盖缺口 */
  unconfirmedCount?: number;
  totalItems: number;
  anomalyCount: number;
  anomalySpuCount: number;
  countryStats: Array<{
    country: string;
    countryCode?: DecisionCountryCode;
    spuCount: number;
    itemCount: number;
    sourceItemCount?: number;
    sourceSpuCount?: number;
    /** 该国未维护确认比例的款色数；历史冻结数据缺省时回退到顶层计数 */
    unconfirmedCount?: number;
    maxDivergenceRatio?: number | null;
  }>;
  items: ColorReviewAnomalyImageItem[];
}

/** 周期提案和实时复核共用的款色字段。 */
export interface ColorReviewImageSource {
  cycle: string;
  batchId: string;
  generatedAt?: string;
  items: Array<{
    country: string; spu: string; color: string; sales30d: number;
    positioning?: string | null;
    spuPosition?: string | null;
    reviewStatus?: string | null;
    status?: string | null;
    notes?: string | null;
    reason?: string | null;
    isObsolete?: boolean;
    divergence30d?: number | null;
    currentSales30d?: number | null;
    isAnomaly?: boolean;
    suggestedRatio?: number | null; suggestedRatio90d?: number | null; confirmedRatio?: number | null;
    variation?: SalesBatchComparisonItem | null;
  }>;
}

/** 款式定位等级排序权重：T0(0) > T1(1) > T2(2) > 新品(3) > 礼品(4) > 定位款(4.5) > 淘汰(5) > 未定位/未找到(6) */
export function getColorReviewTierRank(rawTier: unknown): number {
  const s = String(rawTier ?? '').trim();
  if (!s || s === '-' || s === '/' || s === '未找到' || s === '未标注' || s === 'NONE' || s === 'null' || s === 'undefined') {
    return 6;
  }
  const norm = normalizeProductPositionTier(s);
  if (norm === 'T0') return 0;
  if (norm === 'T1') return 1;
  if (norm === 'T2') return 2;
  if (norm === '新品') return 3;
  if (norm === '礼品') return 4;
  if (s.includes('定位') && !s.includes('未定位')) return 4.5;
  if (norm === '淘汰') return 5;
  return 6;
}

/** 判定是否为已分级定位款（T0/T1/T2/新品/礼品/定位款等，非未找到/未定位） */
export function isPositionedStyle(rawTier: unknown): boolean {
  return getColorReviewTierRank(rawTier) < 6;
}

/** 规范化款式定位展示标签 */
export function formatPositionTierLabel(rawTier: unknown): string {
  const rank = getColorReviewTierRank(rawTier);
  if (rank === 0) return 'T0';
  if (rank === 1) return 'T1';
  if (rank === 2) return 'T2';
  if (rank === 3) return '新品';
  if (rank === 4) return '礼品';
  if (rank === 4.5) return '定位款';
  if (rank === 5) return '淘汰';
  return '未定位';
}

export interface ColorReviewImagePreview {
  images: string[];
  context: ColorReviewTemplateContext;
  cycle: string;
  batchId: string;
  anomalyCount: number;
  countries: Array<{
    country: string;
    countryCode: DecisionCountryCode;
    spuCount: number;
    itemCount: number;
    images: string[];
    context: ColorReviewTemplateContext;
  }>;
}

/** 从四国合集中抽取一个国家的数据，确保每条通知只携带本国款色。 */
export function filterColorReviewImageDataByCountry(
  data: ColorReviewImageData,
  countryCode: DecisionCountryCode,
): ColorReviewImageData {
  const { page: _page, ...rest } = data;
  const items = data.items.filter((item) => item.countryCode === countryCode);
  const stats = data.countryStats.find((entry) => entry.countryCode === countryCode);
  return {
    ...rest,
    // 缺口提示按国家收口，单国图片不能显示其他国家的未维护数量。
    unconfirmedCount: stats?.unconfirmedCount ?? data.unconfirmedCount,
    totalItems: stats?.sourceItemCount ?? items.length,
    anomalyCount: items.length,
    anomalySpuCount: new Set(items.map((item) => item.spu.trim().toUpperCase())).size,
    countryStats: stats ? [{ ...stats, itemCount: items.length }] : [],
    items,
  };
}

export interface ColorReviewRule {
  scheduleDays: number[];
  divergenceThreshold: number;
  /** 单款 3 色及以内（≤3色）30d 比例偏差告警阈值（百分比），默认 10 */
  thresholdFewColors?: number;
  /** 单款 3 色以上（>3色）30d 比例偏差告警阈值（百分比），默认 5 */
  thresholdManyColors?: number;
}

export function resolveColorReviewRule(config?: Partial<ColorReviewRule> | null): ColorReviewRule {
  const few = config?.thresholdFewColors ?? (typeof config?.divergenceThreshold === 'number' && config.divergenceThreshold !== 20 ? config.divergenceThreshold : 10);
  const many = config?.thresholdManyColors ?? (typeof config?.divergenceThreshold === 'number' && config.divergenceThreshold !== 20 ? Math.min(config.divergenceThreshold, 5) : 5);
  return {
    scheduleDays: [...new Set(config?.scheduleDays ?? [5, 20])].sort((a, b) => a - b),
    divergenceThreshold: config?.divergenceThreshold ?? (config?.thresholdFewColors ?? 20),
    thresholdFewColors: few,
    thresholdManyColors: many,
  };
}

export function validateColorReviewRule(rule: ColorReviewRule): string | null {
  if (!Array.isArray(rule.scheduleDays) || !rule.scheduleDays.length || rule.scheduleDays.length > 31 ||
    rule.scheduleDays.some((day) => !Number.isInteger(day) || day < 1 || day > 31)) return '请填写每月 1 至 31 日，可用逗号分隔多个日期。';
  if (!Number.isInteger(rule.divergenceThreshold) || rule.divergenceThreshold < 1 || rule.divergenceThreshold > 100) return '偏离阈值必须为 1 至 100 的整数百分比。';
  if (rule.thresholdFewColors !== undefined && (!Number.isInteger(rule.thresholdFewColors) || rule.thresholdFewColors < 1 || rule.thresholdFewColors > 100)) {
    return '≤3色偏离阈值必须为 1 至 100 的整数百分比。';
  }
  if (rule.thresholdManyColors !== undefined && (!Number.isInteger(rule.thresholdManyColors) || rule.thresholdManyColors < 1 || rule.thresholdManyColors > 100)) {
    return '>3色偏离阈值必须为 1 至 100 的整数百分比。';
  }
  return null;
}

export function validateColorReviewTemplate(title: string, template: string): string | null {
  if (typeof title !== 'string' || !title.trim() || title.length > 50) return '通知标题不能为空，且不能超过 50 字。';
  if (typeof template !== 'string' || !template.trim() || template.length > 4000) return '通知正文不能为空，且不能超过 4000 字。';
  const unknown = [...template.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)]
    .map((match) => match[1].trim())
    .filter((key) => !Object.prototype.hasOwnProperty.call(COLOR_REVIEW_TEMPLATE_VARIABLES, key));
  if (unknown.length) return `不支持的文案变量：${[...new Set(unknown)].join('、')}`;
  if (/\{\{|\}\}/.test(template.replace(/\{\{\s*[^{}]+?\s*\}\}/g, ''))) return '文案变量格式错误，请使用 {{变量名}}。';
  return null;
}

export function renderColorReviewTemplate(template: string, context: ColorReviewTemplateContext): string {
  return template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, key: string) =>
    Object.prototype.hasOwnProperty.call(context, key.trim()) ? String(context[key.trim() as keyof ColorReviewTemplateContext]) : '',
  );
}

export interface ColorReviewNotificationItem {
  country?: string;
  countryCode?: DecisionCountryCode;
  spu?: string;
  color?: string;
  colorCount?: number;
  positioning?: string | null;
  reviewStatus?: string | null;
  status?: string | null;
  notes?: string | null;
  reason?: string | null;
  isObsolete?: boolean;
  confirmedRatio?: number | null;
  suggestedRatio?: number | null;
  suggestedRatio90d?: number | null;
  divergence30d?: number | null;
  sales30d?: number | null;
  isAnomaly?: boolean;
  deltaRatio?: number | null;
  variation?: {
    isAnomaly?: boolean;
    deltaRatio?: number | null;
    changeRatio?: number | null;
    currentSales30d?: number | null;
    baselineSales30d?: number | null;
  } | null;
}

/** 识别款色是否为淘汰或不返单款（定位维护页已淘汰的款色不参与比例复核与预警通知） */
export function isColorReviewItemEliminated(item: {
  positioning?: string | null;
  reviewStatus?: string | null;
  status?: string | null;
  notes?: string | null;
  reason?: string | null;
  isObsolete?: boolean;
}): boolean {
  if (item.isObsolete === true) return true;
  const pos = String(item.positioning || '').trim().toLowerCase();
  const rev = String(item.reviewStatus || item.status || '').trim().toLowerCase();
  const notes = String(item.notes || item.reason || '').trim().toLowerCase();
  // 「停售」是商品状态而非经营定位淘汰，不得据此跳过比例复核与预警。
  const eliminatedKeywords = ['eliminated', 'obsolete', '淘汰', '不返单'];
  return eliminatedKeywords.some((keyword) =>
    pos.includes(keyword) || rev.includes(keyword) || notes.includes(keyword)
  );
}

export function isColorReviewAnomaly(
  item: ColorReviewNotificationItem,
  threshold?: number | Partial<ColorReviewRule> | null,
): boolean {
  // 1. 淘汰款色绝对不属于异常，不予预警
  if (isColorReviewItemEliminated(item)) return false;

  let thresholdPercent = 10;
  if (typeof threshold === 'number' && Number.isFinite(threshold)) {
    thresholdPercent = threshold;
  } else if (threshold && typeof threshold === 'object') {
    const count = item.colorCount ?? 1;
    const few = threshold.thresholdFewColors ?? threshold.divergenceThreshold ?? 10;
    const many = threshold.thresholdManyColors ?? 5;
    thresholdPercent = count <= 3 ? few : many;
  } else {
    const count = item.colorCount ?? 1;
    thresholdPercent = count <= 3 ? 10 : 5;
  }

  const thresholdRatio = Math.max(0.0001, thresholdPercent / 100);

  // 2. 比例偏差直接判定（若已显式提供 divergence30d）
  if (typeof item.divergence30d === 'number' && Number.isFinite(item.divergence30d)) {
    return Math.abs(item.divergence30d) >= thresholdRatio - 1e-6;
  }

  // 3. 严格按 30d 比例偏差判定 (确认比例 - 建议比例)
  if (item.confirmedRatio !== undefined && item.confirmedRatio !== null &&
      item.suggestedRatio !== undefined && item.suggestedRatio !== null) {
    const divergence = item.confirmedRatio - item.suggestedRatio;
    return Math.abs(divergence) >= thresholdRatio - 1e-6;
  }

  // 4. 无 30d 销量参考口径（例如同款近 30 天无销量 sales30d<=0 且 suggestedRatio 为空，如 CO50235301）
  // 此时对齐比例维护页口径（hasReference30d 为 false），无参考基准，绝不判定为 30d 比例偏差异常
  const sales30d = item.sales30d ?? item.variation?.currentSales30d;
  if ((sales30d === 0 || sales30d === null) && item.suggestedRatio === null) {
    return false;
  }

  // 5. 兼容历史销量波动或仅传递 variation 的结构（当未维护确认比例或为历史用例时）
  const variation = item.variation;
  const flag = variation?.isAnomaly ?? item.isAnomaly;
  if (threshold === undefined && typeof flag === 'boolean') return flag;
  const delta = typeof variation?.currentSales30d === 'number' && typeof variation.baselineSales30d === 'number'
    ? calculateSalesChangeRatio(variation.currentSales30d, variation.baselineSales30d)
    : variation?.deltaRatio ?? variation?.changeRatio ?? item.deltaRatio;
  const legacyThreshold = typeof threshold === 'number'
    ? threshold
    : (threshold && typeof threshold === 'object' && typeof threshold.divergenceThreshold === 'number'
        ? threshold.divergenceThreshold
        : 20);
  if (typeof delta === 'number' && Number.isFinite(delta)) return Math.abs(delta) > legacyThreshold / 100;
  return (threshold === undefined || legacyThreshold === 20 || legacyThreshold === 10) && flag === true && item.confirmedRatio === undefined;
}

export function applyColorReviewThreshold(row: SalesBatchComparisonItem, threshold: number): SalesBatchComparisonItem {
  if (row.status === 'first_seen' || row.status === 'baseline_zero') return row;
  const isAnomaly = isColorReviewAnomaly({ variation: row }, threshold);
  return { ...row, isAnomaly, needsReview: isAnomaly,
    status: isAnomaly ? (row.deltaRatio !== null && row.deltaRatio < 0 ? 'anomaly_down' : 'anomaly_up') : 'normal' };
}

export function buildColorReviewTemplateContext(
  cycle: string,
  batchId: string,
  items: ColorReviewNotificationItem[],
  rule?: ColorReviewRule,
): ColorReviewTemplateContext {
  const anomalies = items.filter((item) => isColorReviewAnomaly(item, rule ?? rule?.divergenceThreshold));
  const countries = new Map<string, { spus: Set<string>; count: number }>();
  const spus = new Set<string>();
  for (const item of anomalies) {
    const country = item.country?.trim() || '全局';
    const spu = item.spu?.trim().toUpperCase();
    const stat = countries.get(country) || { spus: new Set<string>(), count: 0 };
    if (spu) { stat.spus.add(spu); spus.add(spu); }
    stat.count += 1;
    countries.set(country, stat);
  }
  const stats = [...countries].sort((a, b) => b[1].spus.size - a[1].spus.size || b[1].count - a[1].count || a[0].localeCompare(b[0]));
  const anomalyCountries = new Set(anomalies.map((item) => item.country?.trim()).filter(Boolean));
  const scopedCountry = anomalyCountries.size === 1
    ? [...anomalyCountries][0] || ''
    : anomalyCountries.size > 1
      ? (anomalyCountries.has('越南') ? '多国汇总' : '四国汇总')
      : '本期';
  const scopedCountryCode = anomalies.find((item) => item.countryCode)?.countryCode || '';
  // 正文与图片共用同一组分档阈值：旧 {{threshold}} 变量保留为 ≤3色 档，避免自定义模板显示 20% 的旧默认值。
  const fewThreshold = rule?.thresholdFewColors ?? rule?.divergenceThreshold ?? 10;
  const manyThreshold = rule?.thresholdManyColors ?? 5;
  return {
    country: scopedCountry,
    countryCode: scopedCountryCode,
    threshold: fewThreshold,
    thresholdFew: fewThreshold,
    thresholdMany: manyThreshold,
    scheduleDays: (rule?.scheduleDays ?? [5, 20]).join('/'),
    cycle, batchId, totalItems: items.length, anomalyCount: anomalies.length, anomalySpuCount: spus.size,
    countrySummary: stats.map(([country, stat]) => `${country} ${stat.spus.size}款`).join('、') || '暂无异常',
    countryDetails: stats.map(([country, stat]) => `${country}：${stat.spus.size} 款比例偏差异常（共 ${stat.count} 项款色）`).join('\n') || '暂无国家比例偏差异常',
  };
}
