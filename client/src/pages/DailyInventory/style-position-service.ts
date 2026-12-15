import { logger } from '@/platform-kit/logger';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { tStatic, tdStatic, tfStatic, type AppLocale } from '@/i18n';
import { saveMaintenanceBatch } from './maintenance-batch-service';
import { readPositionDraftSnapshot, writePositionDraftSnapshot } from './maintenance-draft-state';
import { loadXlsx } from './load-xlsx';
import type {
  StyleColorLocationDto,
  StyleColorLocationUpdateItem,
  UpdateStyleColorLocationsInput,
  ProductStatus,
} from '@shared/api.interface';
import { PRODUCT_STATUSES, STYLE_LOCATION_READ_STARTED_AT_HEADER } from '@shared/api.interface';
export type { ProductStatus };
export { PRODUCT_STATUSES };
import type { Item, CountryScope } from './types';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  resolveDisplaySkcCode,
  type DisplaySkcCodeResult,
} from '@shared/style-code-format';
import { buildExcelImageFormula } from './inventory-image-source';

const LEGACY_STYLE_POSITION_STORAGE_KEY = 'daily_inventory_style_position_v6';
export const STYLE_POSITION_STORAGE_KEY = 'inventory-style-positions:v2';
export const STYLE_POSITIONS_UPDATED_EVENT = 'inventory-style-positions-updated';
export const STYLE_POSITION_DRAFT_STORAGE_KEY = 'daily_inventory_style_position_drafts_v6';
export const STYLE_POSITION_SPU_DRAFT_KEY = 'daily_inventory_spu_drafts_v6';
export const STYLE_POSITION_COLOR_DRAFT_KEY = 'daily_inventory_color_drafts_v6';
export const STYLE_POSITION_PRODUCT_STATUS_DRAFT_KEY = 'daily_inventory_product_status_drafts_v6';


export const PRODUCT_STATUS_CONFIGS: Record<string, { label: string; desc: string; color: string; bg: string; border: string; badgeClass: string; dotClass: string }> = {
  在售: {
    label: '在售',
    desc: '正常在售商品',
    color: 'var(--success)',
    bg: 'var(--success-bg, rgba(16, 185, 129, 0.12))',
    border: 'var(--success-border, rgba(16, 185, 129, 0.3))',
    badgeClass: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-medium',
    dotClass: 'bg-emerald-500',
  },
  停售: {
    label: '停售',
    desc: '已停止销售与补货',
    color: 'var(--destructive)',
    bg: 'var(--destructive-bg, rgba(239, 68, 68, 0.12))',
    border: 'var(--destructive-border, rgba(239, 68, 68, 0.3))',
    badgeClass: 'bg-rose-500/15 text-rose-800 dark:text-rose-300 font-semibold',
    dotClass: 'bg-rose-500',
  },
  待上架: {
    label: '待上架',
    desc: '打样筹备中新品',
    color: 'var(--primary)',
    bg: 'var(--primary-bg, rgba(59, 130, 246, 0.12))',
    border: 'var(--primary-border, rgba(59, 130, 246, 0.3))',
    badgeClass: 'bg-blue-500/15 text-blue-800 dark:text-blue-300',
    dotClass: 'bg-blue-500',
  },
  清货中: {
    label: '清货中',
    desc: '库存消化清货中',
    color: 'var(--warning)',
    bg: 'var(--warning-bg, rgba(245, 158, 11, 0.12))',
    border: 'var(--warning-border, rgba(245, 158, 11, 0.3))',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    dotClass: 'bg-amber-500',
  },
  淘汰: {
    label: '淘汰',
    desc: '全站彻底淘汰',
    color: 'var(--muted-foreground)',
    bg: 'var(--muted)',
    border: 'var(--border)',
    badgeClass: 'bg-muted text-muted-foreground',
    dotClass: 'bg-muted-foreground',
  },
};

export type PositionTier = 'T0' | 'T1' | 'T2' | '新品' | '礼品' | '淘汰' | '未找到';
export type ColorStatus = '保留' | '淘汰' | '无';

export const POSITION_TIERS: readonly PositionTier[] = [
  'T0',
  'T1',
  'T2',
  '新品',
  '礼品',
  '淘汰',
  '未找到',
] as const;

export const COLOR_STATUSES: readonly ColorStatus[] = ['保留', '淘汰', '无'] as const;

export const COUNTRIES = ['泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南'] as const;
export type CountryName = (typeof COUNTRIES)[number];
export type PositionCountryProp =
  | 'thailand'
  | 'philippines'
  | 'indonesia'
  | 'malaysia'
  | 'vietnam';

export const COUNTRY_PROP_MAP: Record<
  CountryName,
  PositionCountryProp
> = {
  泰国: 'thailand',
  菲律宾: 'philippines',
  印度尼西亚: 'indonesia',
  马来西亚: 'malaysia',
  越南: 'vietnam',
};

export const SCOPE_TO_COUNTRY_PROP: Record<
  string,
  PositionCountryProp | 'all'
> = {
  thai: 'thailand',
  philippines: 'philippines',
  indonesia: 'indonesia',
  malaysia: 'malaysia',
  vietnam: 'vietnam',
  summary: 'all',
};

export const SCOPE_TO_COUNTRY_NAME: Record<string, string> = {
  thai: '泰国',
  philippines: '菲律宾',
  indonesia: '印度尼西亚',
  malaysia: '马来西亚',
  vietnam: '越南',
  summary: '多国汇总',
};

export const COUNTRY_FLAG_MAP: Record<string, string> = {
  thailand: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
  vietnam: 'VN',
  泰国: 'TH',
  菲律宾: 'PH',
  印度尼西亚: 'ID',
  马来西亚: 'MY',
  越南: 'VN',
};

export const POSITION_TIER_CONFIGS: Record<
  PositionTier,
  {
    label: string;
    shortLabel: string;
    desc: string;
    color: string;
    bg: string;
    border: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  T0: {
    label: 'T0',
    shortLabel: 'T0',
    desc: '月销百万级核心爆款，保不断货，安全库存建议45–60天',
    color: '#b45309',
    bg: '#fef3c7',
    border: '#fde68a',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold',
    dotClass: 'bg-amber-500',
  },
  T1: {
    label: 'T1',
    shortLabel: 'T1',
    desc: '业绩关键款与潜力增长款，安全库存建议30–45天',
    color: '#1d4ed8',
    bg: '#dbeafe',
    border: '#bfdbfe',
    badgeClass: 'bg-blue-500/15 text-blue-800 dark:text-blue-300 font-medium',
    dotClass: 'bg-blue-500',
  },
  T2: {
    label: 'T2',
    shortLabel: 'T2',
    desc: '腰部日常平销款，只需日常关注，安全库存15–30天',
    color: '#047857',
    bg: '#d1fae5',
    border: '#a7f3d0',
    badgeClass: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  新品: {
    label: '新品',
    shortLabel: '新品',
    desc: '14天观察、28天确认测款期，跑通后升级T1/T0',
    color: '#6d28d9',
    bg: '#ede9fe',
    border: '#ddd6fe',
    badgeClass: 'bg-purple-500/15 text-purple-800 dark:text-purple-300',
    dotClass: 'bg-purple-500',
  },
  礼品: {
    label: '礼品',
    shortLabel: '礼品',
    desc: '赠品配件独立维持安全库存 (保持不低于500~800份)',
    color: '#0e7490',
    bg: '#cffafe',
    border: '#a5f3fc',
    badgeClass: 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300',
    dotClass: 'bg-cyan-500',
  },
  淘汰: {
    label: '淘汰',
    shortLabel: '淘汰',
    desc: '低动销/清仓款，不可继续发货，强制触发返单清零并在配比中置0',
    color: '#be123c',
    bg: '#ffe4e6',
    border: '#fecdd3',
    badgeClass: 'bg-rose-500/15 text-rose-800 dark:text-rose-300 font-semibold',
    dotClass: 'bg-rose-500',
  },
  未找到: {
    label: '未定位',
    shortLabel: '未定位',
    desc: '该站点暂未配置款式定位 (可直接在右侧下拉选择并保存)',
    color: '#64748b',
    bg: '#f1f5f9',
    border: '#e2e8f0',
    badgeClass: 'bg-muted text-muted-foreground',
    dotClass: 'bg-muted-foreground/60',
  },
};

export const COLOR_STATUS_CONFIGS: Record<
  ColorStatus,
  {
    label: string;
    shortLabel: string;
    desc: string;
    color: string;
    bg: string;
    border: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  保留: {
    label: '保留',
    shortLabel: '保留',
    desc: '保留参与返单补货与配平',
    color: '#047857',
    bg: '#d1fae5',
    border: '#a7f3d0',
    badgeClass: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  淘汰: {
    label: '淘汰',
    shortLabel: '淘汰',
    desc: '淘汰清仓，返单建议强制清0',
    color: '#be123c',
    bg: '#ffe4e6',
    border: '#fecdd3',
    badgeClass: 'bg-rose-500/15 text-rose-800 dark:text-rose-300 font-semibold',
    dotClass: 'bg-rose-500',
  },
  无: {
    label: '无',
    shortLabel: '无',
    desc: '该站点未引入此颜色或SKU',
    color: '#64748b',
    bg: '#f1f5f9',
    border: '#e2e8f0',
    badgeClass: 'bg-muted text-muted-foreground',
    dotClass: 'bg-muted-foreground/60',
  },
};

export function getPositionTierLabel(
  tier: PositionTier,
  compact = false,
  locale?: AppLocale,
): string {
  switch (tier) {
    case 'T0':
    case 'T1':
    case 'T2':
      return tier;
    case '新品':
      return compact ? tStatic('新品', 'New', locale) : tStatic('新品', 'New Arrival', locale);
    case '礼品':
      return tStatic('礼品', 'Gift', locale);
    case '淘汰':
      return compact ? tStatic('淘汰', 'Obs.', locale) : tStatic('淘汰', 'Obsolete', locale);
    case '未找到':
    default:
      return compact ? tStatic('未定位', 'Unset', locale) : tStatic('未定位', 'Unassigned', locale);
  }
}

export function getPositionTierDesc(tier: PositionTier, locale?: AppLocale): string {
  switch (tier) {
    case 'T0':
      return tStatic('月销百万级核心爆款，保不断货，安全库存建议45–60天', 'Top hero style; keep in stock with 45–60d safety stock', locale);
    case 'T1':
      return tStatic('业绩关键款与潜力增长款，安全库存建议30–45天', 'Key growth style; 30–45d safety stock recommended', locale);
    case 'T2':
      return tStatic('腰部日常平销款，只需日常关注，安全库存15–30天', 'Regular steady seller; 15–30d safety stock', locale);
    case '新品':
      return tStatic('14天观察、28天确认测款期，跑通后升级T1/T0', '14d initial / 28d final trial; promote to T1/T0 if validated', locale);
    case '礼品':
      return tStatic('赠品配件独立维持安全库存 (保持不低于500~800份)', 'Gift/accessory; keep independent 500–800+ pcs buffer', locale);
    case '淘汰':
      return tStatic('低动销/清仓款，不可继续发货，强制触发返单清零并在配比中置0', 'Obsolete/clearance; block dispatches & zero out reorder/ratios', locale);
    case '未找到':
    default:
      return tStatic('该站点暂未配置款式定位 (可直接在右侧下拉选择并保存)', 'No style tier configured for this market yet', locale);
  }
}

export function getColorStatusLabel(
  status: ColorStatus,
  compact = false,
  locale?: AppLocale,
): string {
  switch (status) {
    case '保留':
      return compact ? tStatic('保留', 'Keep', locale) : tStatic('保留', 'Retain', locale);
    case '淘汰':
      return compact ? tStatic('淘汰', 'Obs.', locale) : tStatic('淘汰', 'Obsolete', locale);
    case '无':
    default:
      return tStatic('无', 'None', locale);
  }
}

export function getColorStatusDesc(status: ColorStatus, locale?: AppLocale): string {
  switch (status) {
    case '保留':
      return tStatic('保留参与返单补货与配平', 'Retain for replenishment & allocation', locale);
    case '淘汰':
      return tStatic('淘汰清仓，返单建议强制清0', 'Obsolete clearance; force reorder qty to 0', locale);
    case '无':
    default:
      return tStatic('该站点未引入此颜色或SKU', 'Color/SKU not carried in this market', locale);
  }
}

export function getProductStatusLabel(
  status: string | null | undefined,
  locale?: AppLocale,
): string {
  const norm = (status || '').trim();
  switch (norm) {
    case '':
    case '在售':
      return tStatic('在售', 'On Sale', locale);
    case '停售':
      return tStatic('停售', 'Discontinued', locale);
    case '待上架':
      return tStatic('待上架', 'Pending Launch', locale);
    case '清货中':
      return tStatic('清货中', 'Clearance', locale);
    case '淘汰':
      return tStatic('淘汰', 'Obsolete', locale);
    default:
      return tdStatic(norm, locale);
  }
}

export function getProductStatusDesc(
  status: string | null | undefined,
  locale?: AppLocale,
): string {
  const norm = (status || '').trim();
  switch (norm) {
    case '停售':
      return tStatic('已停止销售与补货', 'Sales & replenishment stopped', locale);
    case '待上架':
      return tStatic('打样筹备中新品', 'Pre-launch sample preparation', locale);
    case '清货中':
      return tStatic('库存消化清货中', 'Clearing remaining inventory', locale);
    case '淘汰':
      return tStatic('全站彻底淘汰', 'Discontinued across all markets', locale);
    case '':
    case '在售':
    default:
      return tStatic('正常在售商品', 'Active product on sale', locale);
  }
}

export type SpuPositionDraftMap = Record<
  string,
  Partial<Record<PositionCountryProp, PositionTier>>
>;

export type ColorStatusDraftMap = Record<
  string,
  Partial<Record<PositionCountryProp, ColorStatus>>
>;

export type ProductStatusDraftMap = Record<string, string | null>;

export interface StyleColorPositionItem {
  key: string; // spu|color or sku
  id?: string;
  baseRecordId?: string | null;
  sku?: string | null;
  spu: string;
  color: string;
  size?: string | null;
  category?: string | null;
  productStatus?: string | null;
  thailand: string | null;
  philippines: string | null;
  indonesia: string | null;
  malaysia: string | null;
  vietnam?: string | null;
  thailandSpu?: string | null;
  philippinesSpu?: string | null;
  indonesiaSpu?: string | null;
  malaysiaSpu?: string | null;
  vietnamSpu?: string | null;
  thailandSku?: string | null;
  philippinesSku?: string | null;
  indonesiaSku?: string | null;
  malaysiaSku?: string | null;
  vietnamSku?: string | null;
  image?: string | null;
  updatedAt?: string | null;
  isDraft?: boolean;
}

export interface SkuPositionRow {
  key: string; // sku
  sku: string;
  spu: string;
  color: string;
  size: string;
  productStatus: string;
  savedProductStatus: string;
  isProductStatusDraft: boolean;
  sales30d: number;
  sales7d: number;
  sales90d: number;
  availableStock: number;
  thailandStatus: ColorStatus;
  philippinesStatus: ColorStatus;
  indonesiaStatus: ColorStatus;
  malaysiaStatus: ColorStatus;
  vietnamStatus: ColorStatus;
  savedStatuses: {
    thailand: ColorStatus;
    philippines: ColorStatus;
    indonesia: ColorStatus;
    malaysia: ColorStatus;
    vietnam: ColorStatus;
  };
  skuDraftCountries: Array<PositionCountryProp>;
  isDraft: boolean;
  hasEliminated: boolean;
}

export interface ColorPositionRow {
  key: string; // spu|color
  id?: string;
  baseRecordId?: string | null;
  spu: string;
  color: string;
  colorImage?: string | null;
  productStatus: string;
  savedProductStatus: string;
  isProductStatusDraft: boolean;
  skuCodes: string[];
  sales30d: number;
  sales7d: number;
  sales90d: number;
  availableStock: number;
  // 色级在售状态 (保留 | 淘汰 | 无)
  thailandStatus: ColorStatus;
  philippinesStatus: ColorStatus;
  indonesiaStatus: ColorStatus;
  malaysiaStatus: ColorStatus;
  vietnamStatus: ColorStatus;
  savedStatuses: {
    thailand: ColorStatus;
    philippines: ColorStatus;
    indonesia: ColorStatus;
    malaysia: ColorStatus;
    vietnam: ColorStatus;
  };
  colorDraftCountries: Array<PositionCountryProp>;
  // 综合有效定位 (根据 0903 体系：在售保留时继承 SPU 款式定位，淘汰时为淘汰，无时为未找到)
  thailand: PositionTier;
  philippines: PositionTier;
  indonesia: PositionTier;
  malaysia: PositionTier;
  vietnam: PositionTier;
  savedPositions: {
    thailand: PositionTier | null;
    philippines: PositionTier | null;
    indonesia: PositionTier | null;
    malaysia: PositionTier | null;
    vietnam: PositionTier | null;
  };
  thailandSpu?: string | null;
  philippinesSpu?: string | null;
  indonesiaSpu?: string | null;
  malaysiaSpu?: string | null;
  vietnamSpu?: string | null;
  isDraft: boolean;
  hasEliminated: boolean;
  draftCountries: Array<PositionCountryProp>;
  skus: SkuPositionRow[];
  hasCustomSkuStatus?: boolean;
  skuEliminatedCount?: number;
  updatedAt?: string | null;
}

export interface SpuPositionGroup {
  spu: string;
  image?: string | null;
  category: string;
  leafCategory: string;
  gender: string;
  pmc: string;
  productStatus: string;
  savedProductStatus: string;
  isProductStatusDraft: boolean;
  sales30d: number;
  sales7d: number;
  sales90d: number;
  availableStock: number;
  colorCount: number;
  skuCount: number;
  colors: ColorPositionRow[];
  isDraft: boolean;
  hasEliminated: boolean;
  spuPositions: {
    thailand: PositionTier;
    philippines: PositionTier;
    indonesia: PositionTier;
    malaysia: PositionTier;
    vietnam: PositionTier;
  };
  savedSpuPositions: {
    thailand: PositionTier;
    philippines: PositionTier;
    indonesia: PositionTier;
    malaysia: PositionTier;
    vietnam: PositionTier;
  };
  spuDraftCountries: Array<PositionCountryProp>;
  activeTiersSummary: {
    thailand: Set<PositionTier>;
    philippines: Set<PositionTier>;
    indonesia: Set<PositionTier>;
    malaysia: Set<PositionTier>;
    vietnam: Set<PositionTier>;
  };
  firstOrderDate: string | null;
}

export interface StylePositionDiffItem {
  key: string;
  id?: string;
  sku?: string | null;
  spu: string;
  color: string;
  type?: 'spu' | 'color' | 'sku';
  size?: string | null;
  skuCount?: number;
  skuCodes?: string[];

  productStatus?: { old: string | null; current: string | null; changed: boolean };
  image?: string | null;
  category?: string;
  thailand: { old: string | null; current: string | null; changed: boolean };
  philippines: { old: string | null; current: string | null; changed: boolean };
  indonesia: { old: string | null; current: string | null; changed: boolean };
  malaysia: { old: string | null; current: string | null; changed: boolean };
  vietnam?: { old: string | null; current: string | null; changed: boolean };
  thailandSpu?: string | null;
  philippinesSpu?: string | null;
  indonesiaSpu?: string | null;
  malaysiaSpu?: string | null;
  vietnamSpu?: string | null;
  thailandSku?: string | null;
  philippinesSku?: string | null;
  indonesiaSku?: string | null;
  malaysiaSku?: string | null;
  vietnamSku?: string | null;
  hasEliminated: boolean;
  remark?: string;
}

/**
 * 规范化定位值到标准 6 级或未找到
 */
export function normalizePositionTier(val: string | null | undefined): PositionTier {
  if (!val) return '未找到';
  const s = val.trim();
  if (!s || s === '-' || s === '/' || s === '未找到') return '未找到';
  if (/^t0$/i.test(s)) return 'T0';
  if (/^t1$/i.test(s)) return 'T1';
  if (/^t2$/i.test(s)) return 'T2';
  if (/^new(\s+arrival)?$/i.test(s) || s.includes('新')) return '新品';
  if (/^gift$/i.test(s) || s.includes('礼') || s.includes('赠')) return '礼品';
  // 「停售」是商品状态而非款式定位，归未找到，避免停售款被误标成淘汰。
  if (/^discontinued$/i.test(s) || s.includes('停售')) return '未找到';
  if (/^obsolete$/i.test(s) || s.includes('淘') || s.includes('停') || s.includes('下架') || s.includes('死')) return '淘汰';
  if (POSITION_TIERS.includes(s as PositionTier)) return s as PositionTier;
  return '未找到';
}

/**
 * 规范化产品在售状态 (保留 | 淘汰 | 无)
 * 空值与无法识别的值一律如实归为「无」，不兜底成「保留」：
 * 未维护定位的款色必须显示未定位，否则停售款色会被误显示为正常保留。
 */
export function normalizeColorStatus(val: string | null | undefined): ColorStatus {
  if (!val) return '无';
  const s = val.trim();
  if (!s) return '无';
  // 「停售」是商品状态，不是产品定位淘汰；先拦下，避免停售色被标成淘汰。
  if (s.includes('停售')) return '无';
  if (s === '淘汰' || s.includes('淘') || s.includes('停') || s.includes('下架')) return '淘汰';
  if (s === '无' || s === '未找到' || s === '-') return '无';
  if (s === '保留' || s.includes('在售') || s.includes('留')) return '保留';
  return '无';
}

/**
 * 根据 0903 SPU 款式定位与 SKU 产品定位综合解析出有效定位分级
 */
export function resolveTierFromSeed(
  skuStatus: string | null | undefined,
  spuTier: string | null | undefined,
): PositionTier {
  if (skuStatus === '淘汰' || spuTier === '淘汰') return '淘汰';
  if (skuStatus === '无') return '未找到';
  if (spuTier && spuTier !== '未找到' && spuTier !== '无') return normalizePositionTier(spuTier);
  if (skuStatus && skuStatus !== '未找到' && skuStatus !== '保留' && skuStatus !== '无')
    return normalizePositionTier(skuStatus);
  if (skuStatus === '保留' && (!spuTier || spuTier === '未找到')) return 'T2';
  return '未找到';
}

interface SavedPositionIndex {
  itemCount: number;
  byUpperSpu: Map<string, StyleColorPositionItem[]>;
  directSpuByUpperSpu: Map<string, StyleColorPositionItem>;
  firstByUpperSpuColor: Map<string, StyleColorPositionItem>;
  colorsByUpperSpu: Map<string, Set<string>>;
  skusByUpperSpuColor: Map<string, StyleColorPositionItem[]>;
  firstByUpperSku: Map<string, StyleColorPositionItem>;
  skuToUpperSpu: Map<string, string>;
  canonicalSpuByUpper: Map<string, string>;
  baseTierCache: Map<string, PositionTier>;
}

const savedPositionIndexCache = new WeakMap<
  Record<string, StyleColorPositionItem>,
  SavedPositionIndex
>();

function getSavedPositionIndex(
  savedPositions: Record<string, StyleColorPositionItem>,
): SavedPositionIndex {
  const values = Object.values(savedPositions);
  const cached = savedPositionIndexCache.get(savedPositions);
  if (cached && cached.itemCount === values.length) {
    return cached;
  }

  const byUpperSpu = new Map<string, StyleColorPositionItem[]>();
  const directSpuByUpperSpu = new Map<string, StyleColorPositionItem>();
  const firstByUpperSpuColor = new Map<string, StyleColorPositionItem>();
  const colorsByUpperSpu = new Map<string, Set<string>>();
  const skusByUpperSpuColor = new Map<string, StyleColorPositionItem[]>();
  const firstByUpperSku = new Map<string, StyleColorPositionItem>();
  const skuToUpperSpu = new Map<string, string>();
  const canonicalSpuByUpper = new Map<string, string>();

  for (const item of values) {
    const rawSpu = (item.spu || '').trim();
    const upperSpu = rawSpu ? rawSpu.toUpperCase() : '';
    if (upperSpu) {
      if (!canonicalSpuByUpper.has(upperSpu)) {
        canonicalSpuByUpper.set(upperSpu, rawSpu);
      }
      let spuList = byUpperSpu.get(upperSpu);
      if (!spuList) {
        spuList = [];
        byUpperSpu.set(upperSpu, spuList);
      }
      spuList.push(item);

      if (!directSpuByUpperSpu.has(upperSpu) && (!item.color || item.key === `spu:${item.spu}`)) {
        directSpuByUpperSpu.set(upperSpu, item);
      }

      if (item.color) {
        const trimmedColor = item.color.trim();
        if (trimmedColor) {
          let colorSet = colorsByUpperSpu.get(upperSpu);
          if (!colorSet) {
            colorSet = new Set<string>();
            colorsByUpperSpu.set(upperSpu, colorSet);
          }
          colorSet.add(trimmedColor);
        }
        const spuColorKey = `${upperSpu}|${item.color}`;
        if (!firstByUpperSpuColor.has(spuColorKey)) {
          firstByUpperSpuColor.set(spuColorKey, item);
        }
        if (item.sku) {
          let skuList = skusByUpperSpuColor.get(spuColorKey);
          if (!skuList) {
            skuList = [];
            skusByUpperSpuColor.set(spuColorKey, skuList);
          }
          skuList.push(item);
        }
      }
    }

    if (item.sku) {
      const upperSku = item.sku.trim().toUpperCase();
      if (upperSku) {
        if (!firstByUpperSku.has(upperSku)) {
          firstByUpperSku.set(upperSku, item);
        }
        if (upperSpu && !skuToUpperSpu.has(upperSku)) {
          skuToUpperSpu.set(upperSku, upperSpu);
        }
      }
    }
  }

  const index: SavedPositionIndex = {
    itemCount: values.length,
    byUpperSpu,
    directSpuByUpperSpu,
    firstByUpperSpuColor,
    colorsByUpperSpu,
    skusByUpperSpuColor,
    firstByUpperSku,
    skuToUpperSpu,
    canonicalSpuByUpper,
    baseTierCache: new Map<string, PositionTier>(),
  };
  savedPositionIndexCache.set(savedPositions, index);
  return index;
}

function computeSpuBaseTierFromItems(
  spuItems: ReadonlyArray<StyleColorPositionItem>,
  country: PositionCountryProp,
  spuField: keyof StyleColorPositionItem,
): PositionTier {
  // 1. 优先扫描在售（非停售）款色中的显式 SPU 款级定位（T0/T1/T2/新品/礼品/淘汰）
  for (const item of spuItems) {
    if (item.productStatus?.trim() !== '停售') {
      const rawSpuVal = item[spuField];
      if (rawSpuVal) {
        const tier = normalizePositionTier(rawSpuVal as string);
        if (tier !== '未找到') return tier;
      }
    }
  }

  // 若在售颜色均未维护或全款停售，兜底扫描全部款色
  for (const item of spuItems) {
    const rawSpuVal = item[spuField];
    if (rawSpuVal) {
      const tier = normalizePositionTier(rawSpuVal as string);
      if (tier !== '未找到') return tier;
    }
  }

  // 2. 若全款所有颜色均未显式维护款级定位，再尝试兼容历史复合字段回退：
  // 优先寻找非淘汰的具体分级（T0/T1/T2/新品/礼品），杜绝因个别颜色包含“淘汰”在售状态而抢先污染整体款级定位
  let hasEliminatedFallback = false;
  for (const item of spuItems) {
    if (item.productStatus?.trim() !== '停售') {
      const rawCountryVal = item[country];
      if (rawCountryVal && !['保留', '无', '未找到', '-', '/', '淘汰'].includes(rawCountryVal)) {
        const tier = normalizePositionTier(rawCountryVal);
        if (tier !== '未找到' && tier !== '淘汰') return tier;
      } else if (rawCountryVal === '淘汰') {
        hasEliminatedFallback = true;
      }
    }
  }
  if (hasEliminatedFallback) return '淘汰';

  // 兜底停售款色历史复合字段
  for (const item of spuItems) {
    const rawCountryVal = item[country];
    if (rawCountryVal && !['保留', '无', '未找到', '-', '/', '淘汰'].includes(rawCountryVal)) {
      const tier = normalizePositionTier(rawCountryVal);
      if (tier !== '未找到' && tier !== '淘汰') return tier;
    } else if (rawCountryVal === '淘汰') {
      hasEliminatedFallback = true;
    }
  }
  if (hasEliminatedFallback) return '淘汰';

  return '未找到';
}

function resolveSpuBaseTierWithIndex(
  spu: string,
  country: PositionCountryProp,
  savedIndex: SavedPositionIndex,
  directVal?: string | null,
): PositionTier {
  if (directVal) {
    const directTier = normalizePositionTier(directVal);
    if (directTier !== '未找到') return directTier;
  }

  const upperSpu = spu.trim().toUpperCase();
  const cacheKey = `${upperSpu}|${country}`;
  const cached = savedIndex.baseTierCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const spuField = `${country}Spu` as keyof StyleColorPositionItem;
  const spuItems = savedIndex.byUpperSpu.get(upperSpu) ?? [];
  const resolved = computeSpuBaseTierFromItems(spuItems, country, spuField);
  savedIndex.baseTierCache.set(cacheKey, resolved);
  return resolved;
}

/**
 * 提取款号（SPU）在指定站点的基准款式定位
 * 优先扫描该款下所有款色记录中的显式 SPU 款级定位（T0/T1/T2/新品/礼品/淘汰），
 * 杜绝因个别颜色未维护（“-”）而漏判其他颜色已明确填写的款级定位，
 * 也杜绝因个别颜色存在“淘汰”在售状态而错误污染整体款级定位。
 */
export function resolveSpuBaseTier(
  spu: string,
  country: PositionCountryProp,
  savedPositions: Record<string, StyleColorPositionItem>,
  directVal?: string | null,
): PositionTier {
  if (directVal) {
    const directTier = normalizePositionTier(directVal);
    if (directTier !== '未找到') return directTier;
  }
  return resolveSpuBaseTierWithIndex(
    spu,
    country,
    getSavedPositionIndex(savedPositions),
    directVal,
  );
}

/** 一次回读只建一次索引。缺行与明确回读到空定位分开处理。 */
export function positionReadbackMatches(positions: Record<string, StyleColorPositionItem>) {
  const index = getSavedPositionIndex(positions);
  return {
    spu(spu: string, country: PositionCountryProp, tier: PositionTier) {
      const rows = index.byUpperSpu.get(spu.trim().toUpperCase());
      if (!rows?.length) return false;
      // 展示可用 SKU 在售状态推导 T2，保存核验只接受款级字段。
      const values = rows.map(item => item[`${country}Spu`]).filter(value => value !== undefined);
      const explicit = values.map(value => normalizePositionTier(value)).filter(value => value !== '未找到');
      if (tier === '未找到') return values.length > 0 && !explicit.length;
      return explicit.length > 0 && explicit.every(value => value === tier);
    },
    color(spu: string, color: string, country: PositionCountryProp, status: ColorStatus) {
      const rows = index.byUpperSpu.get(spu.trim().toUpperCase()) ?? [];
      const colorRows = rows.filter(item => item.color?.trim() === color.trim());
      return colorRows.length > 0 && colorRows.every(item => {
        const value = item[`${country}Sku`];
        return value !== undefined && normalizeColorStatus(value) === status;
      });
    },
  };
}

export interface StylePositionCacheMeta {
  version: string;
  count: number;
  updatedAt: string | null;
  updatedAtMs: number;
  requestSeq?: number;
  sessionId?: string;
  serverReadStartedAtMs?: number;
  requestedAt?: number;
}

export interface SavedStylePositionSnapshot {
  rows: readonly StyleColorLocationDto[];
  positions: Record<string, StyleColorPositionItem>;
  meta: StylePositionCacheMeta;
}

type PersistedStylePositionSnapshot = Pick<SavedStylePositionSnapshot, 'rows' | 'meta'>;

export const STYLE_POSITION_SESSION_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

let latestRequestSeq = 0;
let latestPositionSnapshot: SavedStylePositionSnapshot | null = null;

function nextPositionRequestSeq(): number {
  latestRequestSeq += 1;
  return latestRequestSeq;
}

/**
 * 比较两条定位缓存元信息的新旧；仅在同页会话内比较 requestSeq，跨页仅比较服务端可排序时间。
 */
export function isStylePositionMetaOlderThan(
  incoming: StylePositionCacheMeta,
  existing: StylePositionCacheMeta | null | undefined,
): boolean {
  if (!existing) return false;
  if (
    existing.sessionId &&
    incoming.sessionId &&
    existing.sessionId === incoming.sessionId &&
    typeof existing.requestSeq === 'number' &&
    typeof incoming.requestSeq === 'number'
  ) {
    return existing.requestSeq >= incoming.requestSeq;
  }
  if (
    typeof existing.serverReadStartedAtMs === 'number' &&
    typeof incoming.serverReadStartedAtMs === 'number'
  ) {
    if (existing.serverReadStartedAtMs !== incoming.serverReadStartedAtMs) {
      return existing.serverReadStartedAtMs > incoming.serverReadStartedAtMs;
    }
    if (existing.updatedAtMs !== incoming.updatedAtMs) {
      return existing.updatedAtMs > incoming.updatedAtMs;
    }
  }
  return false;
}

function isPersistedSnapshotNewer(
  persisted: StylePositionCacheMeta,
  current: StylePositionCacheMeta | null | undefined,
): boolean {
  if (!current) return true;
  if (
    persisted.sessionId === STYLE_POSITION_SESSION_ID &&
    current.sessionId === STYLE_POSITION_SESSION_ID &&
    typeof persisted.requestSeq === 'number' &&
    typeof current.requestSeq === 'number'
  ) {
    return persisted.requestSeq > current.requestSeq;
  }
  if (
    typeof persisted.serverReadStartedAtMs === 'number' &&
    typeof current.serverReadStartedAtMs === 'number'
  ) {
    if (persisted.serverReadStartedAtMs !== current.serverReadStartedAtMs) {
      return persisted.serverReadStartedAtMs > current.serverReadStartedAtMs;
    }
    return persisted.updatedAtMs > current.updatedAtMs;
  }
  if (persisted.sessionId !== current.sessionId && persisted.updatedAtMs !== current.updatedAtMs) {
    return persisted.updatedAtMs > current.updatedAtMs;
  }
  return false;
}

function readPersistedPositionSnapshot(): PersistedStylePositionSnapshot | null {
  try {
    const raw = localStorage.getItem(STYLE_POSITION_STORAGE_KEY);
    if (!raw) return null;
    const snapshot = JSON.parse(raw) as PersistedStylePositionSnapshot | null;
    if (
      !Array.isArray(snapshot?.rows) ||
      typeof snapshot.meta?.version !== 'string'
    ) return null;
    return snapshot;
  } catch {
    return null;
  }
}

export function getSavedStylePositionSnapshot(): SavedStylePositionSnapshot | null {
  const persisted = readPersistedPositionSnapshot();
  if (persisted && isPersistedSnapshotNewer(persisted.meta, latestPositionSnapshot?.meta)) {
    latestPositionSnapshot = { ...persisted, positions: buildStylePositionMapFromRows(persisted.rows) };
  }
  return latestPositionSnapshot;
}

export function getSavedStylePositions(): Record<string, StyleColorPositionItem> {
  const snapshot = getSavedStylePositionSnapshot();
  if (snapshot) return snapshot.positions;
  try {
    const raw = localStorage.getItem(LEGACY_STYLE_POSITION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function computeStyleLocationVersionFromRows(
  rows: readonly Pick<StyleColorLocationDto, 'updatedAt'>[],
): StylePositionCacheMeta {
  let maxMs = -1;
  for (const row of rows) {
    if (!row?.updatedAt) continue;
    const ms = Date.parse(String(row.updatedAt));
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
    }
  }
  const updatedAt = maxMs >= 0 ? new Date(maxMs).toISOString() : null;
  const count = rows.length;
  return {
    version: `${count}:${updatedAt || 'none'}`,
    count,
    updatedAt,
    updatedAtMs: maxMs >= 0 ? maxMs : 0,
  };
}

/**
 * 获取待保存的草稿修改项 (兼容旧版单个 draft 结构)
 */
export function getStylePositionDrafts(): Record<string, Partial<StyleColorPositionItem>> {
  return getStylePositionDraftSnapshot().drafts;
}

export function getStylePositionDraftSnapshot() {
  return readPositionDraftSnapshot<Partial<StyleColorPositionItem>>(STYLE_POSITION_DRAFT_STORAGE_KEY);
}

export function saveStylePositionDrafts(drafts: Record<string, Partial<StyleColorPositionItem>>): void {
  try {
    writePositionDraftSnapshot(STYLE_POSITION_DRAFT_STORAGE_KEY, drafts);
  } catch (err) {
    logger.warn('Failed to save style position drafts: ' + String(err));
  }
}

export function clearStylePositionDrafts(): void {
  try {
    localStorage.removeItem(STYLE_POSITION_DRAFT_STORAGE_KEY);
    localStorage.removeItem(STYLE_POSITION_PRODUCT_STATUS_DRAFT_KEY);
  } catch (err) {
    logger.warn('Failed to clear style position drafts: ' + String(err));
  }
}

/**
 * 获取 SPU 款级定位草稿
 */
export function getSpuPositionDrafts(): SpuPositionDraftMap {
  return getSpuPositionDraftSnapshot().drafts;
}

export function getSpuPositionDraftSnapshot() {
  return readPositionDraftSnapshot<SpuPositionDraftMap[string]>(STYLE_POSITION_SPU_DRAFT_KEY);
}

export function saveSpuPositionDrafts(drafts: SpuPositionDraftMap): void {
  try {
    writePositionDraftSnapshot(STYLE_POSITION_SPU_DRAFT_KEY, drafts);
  } catch (err) {
    logger.warn('Failed to save SPU drafts: ' + String(err));
  }
}

/**
 * 获取 Color 色级在售状态草稿
 */
export function getColorStatusDrafts(): ColorStatusDraftMap {
  return getColorStatusDraftSnapshot().drafts;
}

export function getColorStatusDraftSnapshot() {
  return readPositionDraftSnapshot<ColorStatusDraftMap[string]>(STYLE_POSITION_COLOR_DRAFT_KEY);
}

export function saveColorStatusDrafts(drafts: ColorStatusDraftMap): void {
  try {
    writePositionDraftSnapshot(STYLE_POSITION_COLOR_DRAFT_KEY, drafts);
  } catch (err) {
    logger.warn('Failed to save color status drafts: ' + String(err));
  }
}

/**
 * 一键清除所有类型的草稿 (SPU草稿、颜色草稿及旧版草稿)
 */
export function getProductStatusDrafts(): ProductStatusDraftMap {
  try {
    const raw = localStorage.getItem(STYLE_POSITION_PRODUCT_STATUS_DRAFT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveProductStatusDrafts(drafts: ProductStatusDraftMap): void {
  try {
    localStorage.setItem(STYLE_POSITION_PRODUCT_STATUS_DRAFT_KEY, JSON.stringify(drafts));
  } catch (err) {
    logger.warn('Failed to save product status drafts: ' + String(err));
  }
}

export function clearAllPositionDrafts(): void {
  try {
    localStorage.removeItem(STYLE_POSITION_SPU_DRAFT_KEY);
    localStorage.removeItem(STYLE_POSITION_COLOR_DRAFT_KEY);
    localStorage.removeItem(STYLE_POSITION_PRODUCT_STATUS_DRAFT_KEY);
    localStorage.removeItem(STYLE_POSITION_DRAFT_STORAGE_KEY);
  } catch (err) {
    logger.warn('Failed to clear all drafts: ' + String(err));
  }
}

function readServerStartMs(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const raw = (headers as { get?: (name: string) => string | null }).get?.(STYLE_LOCATION_READ_STARTED_AT_HEADER)
    ?? (headers as Record<string, unknown>)[STYLE_LOCATION_READ_STARTED_AT_HEADER];
  if (typeof raw !== 'string') return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : undefined;
}

async function fetchStyleLocationSnapshot() {
  const requestSeq = nextPositionRequestSeq();
  const response = await axiosForBackend.get<StyleColorLocationDto[]>('/api/daily-inventory/style-locations');
  if (!Array.isArray(response.data)) throw new Error(tStatic('定位接口返回格式异常，请重试。', 'Unexpected positioning API response format. Please try again.'));
  return cacheAndBroadcastStyleLocationRows(response.data, {
    requestSeq,
    serverReadStartedAtMs: readServerStartMs(response.headers),
  });
}

export async function fetchStyleLocationRows(): Promise<StyleColorLocationDto[]> {
  return [...(await fetchStyleLocationSnapshot()).rows];
}

export function buildStylePositionMapFromRows(
  list: readonly StyleColorLocationDto[],
): Record<string, StyleColorPositionItem> {
  const map: Record<string, StyleColorPositionItem> = {};

  // 旧接口只有合并定位时才拆分；现有接口的 null 表示明确留空。
  const styleTier = (value?: string | null, legacy?: string | null) =>
    value === undefined ? (legacy && !['保留', '无'].includes(legacy) ? legacy : null) : value;
  const productTier = (value?: string | null, legacy?: string | null) =>
    value === undefined ? (legacy === '淘汰' ? '淘汰' : legacy === '未找到' ? '无' : null) : value;

  list.forEach((item) => {
    const spu = (item.newProductModel || item.spu || '').trim();
    const color = (item.color || '').trim();
    const sku = (item.sku || '').trim();
    if (!sku && !spu) return;

    const key = sku ? sku : (spu && color ? `${spu}|${color}` : `spu:${spu}`);

    const thaiSpu = styleTier(item.thailandSpu, item.thailand);
    const phSpu = styleTier(item.philippinesSpu, item.philippines);
    const idnSpu = styleTier(item.indonesiaSpu, item.indonesia);
    const mySpu = styleTier(item.malaysiaSpu, item.malaysia);
    const vnSpu = styleTier(item.vietnamSpu, item.vietnam);

    const thaiSku = productTier(item.thailandSku, item.thailand);
    const phSku = productTier(item.philippinesSku, item.philippines);
    const idnSku = productTier(item.indonesiaSku, item.indonesia);
    const mySku = productTier(item.malaysiaSku, item.malaysia);
    const vnSku = productTier(item.vietnamSku, item.vietnam);

    const entry: StyleColorPositionItem = {
      key,
      id: item.id,
      baseRecordId: item.baseRecordId,
      sku: item.sku ?? null,
      spu,
      color,
      size: item.size ?? null,
      category: item.category ?? null,
      productStatus: item.productStatus ?? null,
      thailand: resolveTierFromSeed(thaiSku, thaiSpu),
      philippines: resolveTierFromSeed(phSku, phSpu),
      indonesia: resolveTierFromSeed(idnSku, idnSpu),
      malaysia: resolveTierFromSeed(mySku, mySpu),
      vietnam: resolveTierFromSeed(vnSku, vnSpu),
      thailandSpu: thaiSpu,
      philippinesSpu: phSpu,
      indonesiaSpu: idnSpu,
      malaysiaSpu: mySpu,
      vietnamSpu: vnSpu,
      thailandSku: thaiSku,
      philippinesSku: phSku,
      indonesiaSku: idnSku,
      malaysiaSku: mySku,
      vietnamSku: vnSku,
      image: item.image,
      updatedAt: item.updatedAt,
    };
    map[key] = entry;

    if (spu && !color && sku) {
      map[`spu:${spu}`] ??= entry;
    }

    if (spu && color && sku) {
      const spuColorKey = `${spu}|${color}`;
      const existing = map[spuColorKey];
      if (!existing) {
        map[spuColorKey] = { ...entry, productStatus: null };
      } else if (existing.sku) {
        const mergeTier = (curr: string | null | undefined, next: string | null | undefined): string | null => {
          const c = normalizePositionTier(curr);
          const n = normalizePositionTier(next);
          if (c === '未找到') return n;
          if (n === '淘汰' || c === '淘汰') return '淘汰';
          return c;
        };
        existing.thailand = mergeTier(existing.thailand, entry.thailand);
        existing.philippines = mergeTier(existing.philippines, entry.philippines);
        existing.indonesia = mergeTier(existing.indonesia, entry.indonesia);
        existing.malaysia = mergeTier(existing.malaysia, entry.malaysia);
        existing.vietnam = mergeTier(existing.vietnam, entry.vietnam);
        const isSpecificSpuTier = (t: string | null | undefined): boolean => normalizePositionTier(t) !== '未找到';
        if (!isSpecificSpuTier(existing.thailandSpu) && isSpecificSpuTier(entry.thailandSpu)) existing.thailandSpu = entry.thailandSpu;
        if (!isSpecificSpuTier(existing.philippinesSpu) && isSpecificSpuTier(entry.philippinesSpu)) existing.philippinesSpu = entry.philippinesSpu;
        if (!isSpecificSpuTier(existing.indonesiaSpu) && isSpecificSpuTier(entry.indonesiaSpu)) existing.indonesiaSpu = entry.indonesiaSpu;
        if (!isSpecificSpuTier(existing.malaysiaSpu) && isSpecificSpuTier(entry.malaysiaSpu)) existing.malaysiaSpu = entry.malaysiaSpu;
        if (!isSpecificSpuTier(existing.vietnamSpu) && isSpecificSpuTier(entry.vietnamSpu)) existing.vietnamSpu = entry.vietnamSpu;
        if (!existing.thailandSku && entry.thailandSku) existing.thailandSku = entry.thailandSku;
        if (!existing.philippinesSku && entry.philippinesSku) existing.philippinesSku = entry.philippinesSku;
        if (!existing.indonesiaSku && entry.indonesiaSku) existing.indonesiaSku = entry.indonesiaSku;
        if (!existing.malaysiaSku && entry.malaysiaSku) existing.malaysiaSku = entry.malaysiaSku;
        if (!existing.vietnamSku && entry.vietnamSku) existing.vietnamSku = entry.vietnamSku;
      }
    }
  });

  return map;
}

export async function cacheAndBroadcastStyleLocationRows(
  list: readonly StyleColorLocationDto[],
  requestContext?: number | { requestSeq?: number; serverReadStartedAtMs?: number; requestedAt?: number },
): Promise<SavedStylePositionSnapshot> {
  const opts = typeof requestContext === 'number' ? { requestedAt: requestContext } : requestContext;
  const requestSeq = opts?.requestSeq ?? nextPositionRequestSeq();
  const requestedAt = opts?.requestedAt ?? Date.now();
  const baseMeta = computeStyleLocationVersionFromRows(list);
  const meta: StylePositionCacheMeta = {
    ...baseMeta,
    requestSeq,
    sessionId: STYLE_POSITION_SESSION_ID,
    ...(opts?.serverReadStartedAtMs !== undefined ? { serverReadStartedAtMs: opts.serverReadStartedAtMs } : {}),
    requestedAt,
  };

  const publish = () => {
    const current = getSavedStylePositionSnapshot();
    if (current && isStylePositionMetaOlderThan(meta, current.meta)) return current;

    const snapshot = { rows: list, positions: buildStylePositionMapFromRows(list), meta };
    latestPositionSnapshot = snapshot;
    try {
      if (typeof localStorage !== 'undefined') {
        const serialized = JSON.stringify({ rows: list, meta } satisfies PersistedStylePositionSnapshot);
        // 迁移可重新获取的旧缓存，避免两个版本的完整定位占满存储配额。
        localStorage.removeItem(LEGACY_STYLE_POSITION_STORAGE_KEY);
        localStorage.setItem(STYLE_POSITION_STORAGE_KEY, serialized);
      }
    } catch (error) {
      logger.warn('Failed to persist style position cache: ' + String(error));
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(STYLE_POSITIONS_UPDATED_EVENT, { detail: snapshot }));
    }
    return snapshot;
  };

  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (locks) {
    try {
      return await locks.request(STYLE_POSITION_STORAGE_KEY, publish);
    } catch (error) {
      logger.warn('Failed to lock style position cache: ' + String(error));
    }
  }
  return publish();
}

/**
 * 从后端拉取最新款色定位数据 (严格保留双层定位字段，防止单字符串坍塌)
 */
export async function fetchStylePositionsFromBackend(): Promise<Record<string, StyleColorPositionItem>> {
  try {
    return (await fetchStyleLocationSnapshot()).positions;
  } catch (err) {
    logger.warn('Failed to fetch style positions from backend: ' + String(err));
    throw err;
  }
}

/**
 * 提交款色定位批量更新至后端
 */
export async function saveStylePositionsToBackend(
  updates: StyleColorLocationUpdateItem[],
  remark?: string,
  onRequestId?: (id: string) => void,
): Promise<Record<string, StyleColorPositionItem>> {
  const input = { domain: 'style-location' as const, updates, remark };
  await (onRequestId ? saveMaintenanceBatch(input, onRequestId) : saveMaintenanceBatch(input));
  return fetchStylePositionsFromBackend();
}

function readScopedItemMetric(
  cells: Record<string, unknown> | undefined,
  primaryKey: string,
  fallbackKey?: string,
): number {
  if (!cells) return 0;
  for (const key of fallbackKey ? [primaryKey, fallbackKey] : [primaryKey]) {
    const raw = cells[key];
    if (raw !== undefined && raw !== null && raw !== '') {
      const val = Number(raw);
      if (Number.isFinite(val)) return val;
    }
  }
  return 0;
}

interface SkuDetailMeta {
  size: string;
  sales30d: number;
  sales7d: number;
  sales90d: number;
  availableStock: number;
}

interface ColorMetaEntry {
  colorImage?: string | null;
  skuCodes: Set<string>;
  skuDetails: Map<string, SkuDetailMeta>;
  sales30d: number;
  sales7d: number;
  sales90d: number;
  availableStock: number;
  discontinuedSkuCount: number;
  totalSkuCount: number;
}

interface SpuMetaEntry {
  image?: string | null;
  category: string;
  leafCategory: string;
  gender: string;
  pmc: string;
  firstOrderDate?: string | null;
  sales30d: number;
  sales7d: number;
  sales90d: number;
  availableStock: number;
  colorMap: Map<string, ColorMetaEntry>;
}

interface BasePositionModel {
  itemsLength: number;
  savedKeyCount: number;
  savedIndex: SavedPositionIndex;
  canonicalSpuMap: Map<string, string>;
  spuMetaMap: Map<string, SpuMetaEntry>;
  skuToUpperSpu: Map<string, string>;
  baseGroupsByUpperSpu: Map<string, SpuPositionGroup>;
  baseOrderedUpperSpus: string[];
  baseGroupsArray: SpuPositionGroup[];
}

const EMPTY_ITEMS_KEY: readonly Item[] = [];
const EMPTY_SPU_DRAFTS: SpuPositionDraftMap = {};
const EMPTY_COLOR_DRAFTS: ColorStatusDraftMap = {};
const EMPTY_PRODUCT_STATUS_DRAFTS: ProductStatusDraftMap = {};
const EMPTY_LEGACY_DRAFTS: Record<string, Partial<StyleColorPositionItem>> = {};

const basePositionModelCache = new WeakMap<
  readonly Item[],
  WeakMap<Record<string, StyleColorPositionItem>, Map<CountryScope, BasePositionModel>>
>();

function hasOwnEntries(record: Record<string, unknown> | undefined): boolean {
  if (!record) return false;
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) return true;
  }
  return false;
}

function buildSingleSpuPositionGroup(params: {
  upperSpu: string;
  spu: string;
  spuMeta: SpuMetaEntry | undefined;
  savedPositions: Record<string, StyleColorPositionItem>;
  savedIndex: SavedPositionIndex;
  drafts: Record<string, Partial<StyleColorPositionItem>>;
  spuDrafts: SpuPositionDraftMap;
  colorDrafts: ColorStatusDraftMap;
  productStatusDrafts: ProductStatusDraftMap;
  extraColors?: Set<string>;
  rawSpuDraftOverride?: Partial<Record<PositionCountryProp, PositionTier>>;
  rawLegacyDraftOverride?: Partial<StyleColorPositionItem>;
}): SpuPositionGroup {
  const {
    upperSpu,
    spu,
    spuMeta,
    savedPositions,
    savedIndex,
    drafts,
    colorDrafts,
    productStatusDrafts,
    extraColors,
    rawSpuDraftOverride,
    rawLegacyDraftOverride,
  } = params;

  // 收集该 SPU 下的所有颜色
  const colorNames = new Set<string>();
  if (spuMeta) {
    spuMeta.colorMap.forEach((_, col) => colorNames.add(col));
  }
  const savedColors = savedIndex.colorsByUpperSpu.get(upperSpu);
  if (savedColors) {
    savedColors.forEach((col) => colorNames.add(col));
  }
  if (extraColors) {
    extraColors.forEach((col) => colorNames.add(col));
  }

  // 1. 预先解析该 SPU 下每个颜色的基准商品状态 (按 SKU 聚合或显式色级记录，避免跨颜色污染)
  const colorBaseStatusMap = new Map<string, string>();
  colorNames.forEach((color) => {
    const base = savedPositions[`${spu}|${color}`]
      || savedPositions[`${upperSpu}|${color}`]
      || savedIndex.firstByUpperSpuColor.get(`${upperSpu}|${color}`);
    const skusOfColor: StyleColorPositionItem[] = [];
    const colorMeta = spuMeta?.colorMap.get(color);
    if (colorMeta && colorMeta.skuDetails) {
      colorMeta.skuDetails.forEach((_, skuCode) => {
        const skuMatched = savedPositions[skuCode] || savedPositions[skuCode.toUpperCase()];
        if (skuMatched) skusOfColor.push(skuMatched);
      });
    }
    if (skusOfColor.length === 0) {
      const fallbackSkus = savedIndex.skusByUpperSpuColor.get(`${upperSpu}|${color}`);
      if (fallbackSkus) skusOfColor.push(...fallbackSkus);
    }

    let resolvedColorStatus = '';
    if (base?.productStatus) {
      resolvedColorStatus = base.productStatus.trim() === '停售' ? '停售' : '';
    } else if (skusOfColor.length > 0 && skusOfColor.every((p) => p.productStatus?.trim() === '停售')) {
      resolvedColorStatus = '停售';
    } else if (
      colorMeta &&
      colorMeta.totalSkuCount > 0 &&
      colorMeta.discontinuedSkuCount === colorMeta.totalSkuCount
    ) {
      resolvedColorStatus = '停售';
    }
    colorBaseStatusMap.set(color, resolvedColorStatus);
  });

  // 确定 SPU 级别的基准定位与当前定位
  const directSpuRecord = savedPositions[`spu:${spu}`]
    || savedPositions[`spu:${upperSpu}`]
    || savedIndex.directSpuByUpperSpu.get(upperSpu);
  // 确定 SPU 级别的商品状态：只有显式全款停售，或该款下所有有效颜色全部为停售时，整款才判定为停售
  let baseSpuProductStatus = directSpuRecord?.productStatus?.trim() === '停售' ? '停售' : '';
  if (!baseSpuProductStatus && colorNames.size > 0) {
    const allColorsDiscontinued = Array.from(colorNames).every(
      (col) => colorBaseStatusMap.get(col) === '停售',
    );
    if (allColorsDiscontinued) {
      baseSpuProductStatus = '停售';
    }
  }
  const spuStatusDraft = productStatusDrafts[`spu:${spu}`] !== undefined
    ? productStatusDrafts[`spu:${spu}`]
    : productStatusDrafts[`spu:${upperSpu}`];
  const currSpuProductStatus = spuStatusDraft !== undefined ? (spuStatusDraft || '') : baseSpuProductStatus;
  const isSpuProductStatusDraft = spuStatusDraft !== undefined && spuStatusDraft !== baseSpuProductStatus;
  const baseThaiSpu: PositionTier = resolveSpuBaseTierWithIndex(spu, 'thailand', savedIndex, directSpuRecord?.thailandSpu);
  const basePhSpu: PositionTier = resolveSpuBaseTierWithIndex(spu, 'philippines', savedIndex, directSpuRecord?.philippinesSpu);
  const baseIdnSpu: PositionTier = resolveSpuBaseTierWithIndex(spu, 'indonesia', savedIndex, directSpuRecord?.indonesiaSpu);
  const baseMySpu: PositionTier = resolveSpuBaseTierWithIndex(spu, 'malaysia', savedIndex, directSpuRecord?.malaysiaSpu);
  const baseVnSpu: PositionTier = resolveSpuBaseTierWithIndex(spu, 'vietnam', savedIndex, directSpuRecord?.vietnamSpu);

  const rawSpuDraft = params.spuDrafts[spu]
    || params.spuDrafts[upperSpu]
    || rawSpuDraftOverride;
  const rawLegacyDraft = drafts[`spu:${spu}`]
    || drafts[`spu:${upperSpu}`]
    || rawLegacyDraftOverride;

  const legacyTier = (country: keyof SpuPositionDraftMap[string]) => {
    const value = rawLegacyDraft?.[`${country}Spu`] ?? rawLegacyDraft?.[country];
    return value === undefined ? undefined : normalizePositionTier(value);
  };
  const spuDraft = rawSpuDraft || {
    thailand: legacyTier('thailand'),
    philippines: legacyTier('philippines'),
    indonesia: legacyTier('indonesia'),
    malaysia: legacyTier('malaysia'),
    vietnam: legacyTier('vietnam'),
  };

  const currThaiSpu = spuDraft?.thailand !== undefined ? normalizePositionTier(spuDraft.thailand) : baseThaiSpu;
  const currPhSpu = spuDraft?.philippines !== undefined ? normalizePositionTier(spuDraft.philippines) : basePhSpu;
  const currIdnSpu = spuDraft?.indonesia !== undefined ? normalizePositionTier(spuDraft.indonesia) : baseIdnSpu;
  const currMySpu = spuDraft?.malaysia !== undefined ? normalizePositionTier(spuDraft.malaysia) : baseMySpu;
  const currVnSpu = spuDraft?.vietnam !== undefined ? normalizePositionTier(spuDraft.vietnam) : baseVnSpu;

  const spuDraftCountries: Array<PositionCountryProp> = [];
  if (currThaiSpu !== baseThaiSpu) spuDraftCountries.push('thailand');
  if (currPhSpu !== basePhSpu) spuDraftCountries.push('philippines');
  if (currIdnSpu !== baseIdnSpu) spuDraftCountries.push('indonesia');
  if (currMySpu !== baseMySpu) spuDraftCountries.push('malaysia');
  if (currVnSpu !== baseVnSpu) spuDraftCountries.push('vietnam');

  // 构建颜色行
  const colorRows: ColorPositionRow[] = [];
  let spuImage = spuMeta?.image || null;

  colorNames.forEach((color) => {
    const key = `${spu}|${color}`;
    const base = savedPositions[key]
      || savedPositions[`${upperSpu}|${color}`]
      || savedIndex.firstByUpperSpuColor.get(`${upperSpu}|${color}`);
    const colorMeta = spuMeta?.colorMap.get(color);

    if (!spuImage && (base?.image || colorMeta?.colorImage)) {
      spuImage = base?.image || colorMeta?.colorImage || null;
    }

    // Color 级别商品状态：优先使用颜色自身基准状态，绝不盲目继承款级状态，杜绝跨颜色株连污染
    const baseColProductStatus = colorBaseStatusMap.get(color) || (directSpuRecord?.productStatus?.trim() === '停售' ? '停售' : '');
    const colStatusDraft = (productStatusDrafts[key] !== undefined ? productStatusDrafts[key] : productStatusDrafts[`${upperSpu}|${color}`]) !== undefined
      ? (productStatusDrafts[key] !== undefined ? productStatusDrafts[key] : productStatusDrafts[`${upperSpu}|${color}`])
      : (spuStatusDraft !== undefined ? spuStatusDraft : undefined);
    const currColProductStatus = colStatusDraft !== undefined ? (colStatusDraft || '') : baseColProductStatus;
    const isColProductStatusDraft = colStatusDraft !== undefined && colStatusDraft !== baseColProductStatus;

    // 确定 Color 级别的基准状态；未维护定位即「无」，不兜底成「保留」
    const savedThaiStatus = normalizeColorStatus(
      base?.thailandSku || (base?.thailand === '淘汰' ? '淘汰' : (base?.thailand === '未找到' ? '无' : null)),
    );
    const savedPhStatus = normalizeColorStatus(
      base?.philippinesSku || (base?.philippines === '淘汰' ? '淘汰' : (base?.philippines === '未找到' ? '无' : null)),
    );
    const savedIdnStatus = normalizeColorStatus(
      base?.indonesiaSku || (base?.indonesia === '淘汰' ? '淘汰' : (base?.indonesia === '未找到' ? '无' : null)),
    );
    const savedMyStatus = normalizeColorStatus(
      base?.malaysiaSku || (base?.malaysia === '淘汰' ? '淘汰' : (base?.malaysia === '未找到' ? '无' : null)),
    );
    const savedVnStatus = normalizeColorStatus(
      base?.vietnamSku || (base?.vietnam === '淘汰' ? '淘汰' : (base?.vietnam === '未找到' ? '无' : null)),
    );

    // Color 级别草稿
    const colDraft = colorDrafts[key] || colorDrafts[`${upperSpu}|${color}`] || {};
    const legacyDraft = drafts[key] || drafts[`${upperSpu}|${color}`] || {};

    let currThaiStatus = savedThaiStatus;
    if (colDraft.thailand !== undefined) {
      currThaiStatus = colDraft.thailand;
    } else if (legacyDraft.thailandSku !== undefined) {
      currThaiStatus = normalizeColorStatus(legacyDraft.thailandSku);
    } else if (legacyDraft.thailand !== undefined && ['保留', '淘汰', '无'].includes(legacyDraft.thailand)) {
      currThaiStatus = normalizeColorStatus(legacyDraft.thailand);
    }

    let currPhStatus = savedPhStatus;
    if (colDraft.philippines !== undefined) {
      currPhStatus = colDraft.philippines;
    } else if (legacyDraft.philippinesSku !== undefined) {
      currPhStatus = normalizeColorStatus(legacyDraft.philippinesSku);
    } else if (legacyDraft.philippines !== undefined && ['保留', '淘汰', '无'].includes(legacyDraft.philippines)) {
      currPhStatus = normalizeColorStatus(legacyDraft.philippines);
    }

    let currIdnStatus = savedIdnStatus;
    if (colDraft.indonesia !== undefined) {
      currIdnStatus = colDraft.indonesia;
    } else if (legacyDraft.indonesiaSku !== undefined) {
      currIdnStatus = normalizeColorStatus(legacyDraft.indonesiaSku);
    } else if (legacyDraft.indonesia !== undefined && ['保留', '淘汰', '无'].includes(legacyDraft.indonesia)) {
      currIdnStatus = normalizeColorStatus(legacyDraft.indonesia);
    }

    let currMyStatus = savedMyStatus;
    if (colDraft.malaysia !== undefined) {
      currMyStatus = colDraft.malaysia;
    } else if (legacyDraft.malaysiaSku !== undefined) {
      currMyStatus = normalizeColorStatus(legacyDraft.malaysiaSku);
    } else if (legacyDraft.malaysia !== undefined && ['保留', '淘汰', '无'].includes(legacyDraft.malaysia)) {
      currMyStatus = normalizeColorStatus(legacyDraft.malaysia);
    }

    let currVnStatus = savedVnStatus;
    if (colDraft.vietnam !== undefined) {
      currVnStatus = colDraft.vietnam;
    } else if (legacyDraft.vietnamSku !== undefined) {
      currVnStatus = normalizeColorStatus(legacyDraft.vietnamSku);
    } else if (legacyDraft.vietnam !== undefined && ['保留', '淘汰', '无'].includes(legacyDraft.vietnam)) {
      currVnStatus = normalizeColorStatus(legacyDraft.vietnam);
    }

    const colorDraftCountries: Array<PositionCountryProp> = [];
    if (currThaiStatus !== savedThaiStatus) colorDraftCountries.push('thailand');
    if (currPhStatus !== savedPhStatus) colorDraftCountries.push('philippines');
    if (currIdnStatus !== savedIdnStatus) colorDraftCountries.push('indonesia');
    if (currMyStatus !== savedMyStatus) colorDraftCountries.push('malaysia');
    if (currVnStatus !== savedVnStatus) colorDraftCountries.push('vietnam');

    // 综合有效定位：保留继承 SPU，淘汰为淘汰，无为未找到
    const effectiveThai = resolveTierFromSeed(currThaiStatus, currThaiSpu);
    const effectivePh = resolveTierFromSeed(currPhStatus, currPhSpu);
    const effectiveIdn = resolveTierFromSeed(currIdnStatus, currIdnSpu);
    const effectiveMy = resolveTierFromSeed(currMyStatus, currMySpu);
    const effectiveVn = resolveTierFromSeed(currVnStatus, currVnSpu);

    const savedEffectiveThai = resolveTierFromSeed(savedThaiStatus, baseThaiSpu);
    const savedEffectivePh = resolveTierFromSeed(savedPhStatus, basePhSpu);
    const savedEffectiveIdn = resolveTierFromSeed(savedIdnStatus, baseIdnSpu);
    const savedEffectiveMy = resolveTierFromSeed(savedMyStatus, baseMySpu);
    const savedEffectiveVn = resolveTierFromSeed(savedVnStatus, baseVnSpu);

    const draftCountries: Array<PositionCountryProp> = [];
    if (effectiveThai !== savedEffectiveThai || colorDraftCountries.includes('thailand') || spuDraftCountries.includes('thailand')) {
      draftCountries.push('thailand');
    }
    if (effectivePh !== savedEffectivePh || colorDraftCountries.includes('philippines') || spuDraftCountries.includes('philippines')) {
      draftCountries.push('philippines');
    }
    if (effectiveIdn !== savedEffectiveIdn || colorDraftCountries.includes('indonesia') || spuDraftCountries.includes('indonesia')) {
      draftCountries.push('indonesia');
    }
    if (effectiveMy !== savedEffectiveMy || colorDraftCountries.includes('malaysia') || spuDraftCountries.includes('malaysia')) {
      draftCountries.push('malaysia');
    }
    if (effectiveVn !== savedEffectiveVn || colorDraftCountries.includes('vietnam') || spuDraftCountries.includes('vietnam')) {
      draftCountries.push('vietnam');
    }

    // 构建该颜色下的单 SKU 列表
    const skuRows: SkuPositionRow[] = [];
    let skuEliminatedCount = 0;
    let hasCustomSkuStatus = false;

    if (colorMeta && colorMeta.skuDetails && colorMeta.skuDetails.size > 0) {
      colorMeta.skuDetails.forEach((detail, sku) => {
        const skuUpper = sku.toUpperCase();
        const skuBase = savedPositions[sku]
          || savedPositions[skuUpper]
          || savedIndex.firstByUpperSku.get(skuUpper);
        // 单 SKU 商品状态：以自身记录为准，未停售时保持在售（空），不从其他颜色继承
        const baseSkuProductStatus = skuBase?.productStatus?.trim() === '停售' ? '停售' : (baseColProductStatus === '停售' ? '停售' : '');
        const skuStatusDraft = (productStatusDrafts[sku] !== undefined ? productStatusDrafts[sku] : productStatusDrafts[skuUpper]) !== undefined
          ? (productStatusDrafts[sku] !== undefined ? productStatusDrafts[sku] : productStatusDrafts[skuUpper])
          : (colStatusDraft !== undefined ? colStatusDraft : undefined);
        const currSkuProductStatus = skuStatusDraft !== undefined ? (skuStatusDraft || '') : baseSkuProductStatus;
        const isSkuProductStatusDraft = skuStatusDraft !== undefined && skuStatusDraft !== baseSkuProductStatus;

        const skuSavedThai = normalizeColorStatus(
          skuBase?.thailandSku || (skuBase?.thailand === '淘汰' ? '淘汰' : (skuBase?.thailand === '未找到' ? '无' : savedThaiStatus)),
        );
        const skuSavedPh = normalizeColorStatus(
          skuBase?.philippinesSku || (skuBase?.philippines === '淘汰' ? '淘汰' : (skuBase?.philippines === '未找到' ? '无' : savedPhStatus)),
        );
        const skuSavedIdn = normalizeColorStatus(
          skuBase?.indonesiaSku || (skuBase?.indonesia === '淘汰' ? '淘汰' : (skuBase?.indonesia === '未找到' ? '无' : savedIdnStatus)),
        );
        const skuSavedMy = normalizeColorStatus(
          skuBase?.malaysiaSku || (skuBase?.malaysia === '淘汰' ? '淘汰' : (skuBase?.malaysia === '未找到' ? '无' : savedMyStatus)),
        );
        const skuSavedVn = normalizeColorStatus(
          skuBase?.vietnamSku || (skuBase?.vietnam === '淘汰' ? '淘汰' : (skuBase?.vietnam === '未找到' ? '无' : savedVnStatus)),
        );

        const rawSkuColorDraft = colorDrafts[sku] || colorDrafts[skuUpper];
        const rawSkuLegacyDraft = drafts[sku] || drafts[skuUpper];
        const skuDraft = rawSkuColorDraft || (rawSkuLegacyDraft ? {
          thailand: rawSkuLegacyDraft.thailandSku ? normalizeColorStatus(rawSkuLegacyDraft.thailandSku) : undefined,
          philippines: rawSkuLegacyDraft.philippinesSku ? normalizeColorStatus(rawSkuLegacyDraft.philippinesSku) : undefined,
          indonesia: rawSkuLegacyDraft.indonesiaSku ? normalizeColorStatus(rawSkuLegacyDraft.indonesiaSku) : undefined,
          malaysia: rawSkuLegacyDraft.malaysiaSku ? normalizeColorStatus(rawSkuLegacyDraft.malaysiaSku) : undefined,
          vietnam: rawSkuLegacyDraft.vietnamSku ? normalizeColorStatus(rawSkuLegacyDraft.vietnamSku) : undefined,
        } : {});

        const resolveSkuCurrentStatus = (
          skuDraftVal: ColorStatus | undefined,
          skuSavedVal: ColorStatus,
          colorSavedVal: ColorStatus,
          colorCurrVal: ColorStatus,
          hasColorDraft: boolean,
        ): { current: ColorStatus; isDraft: boolean } => {
          if (skuDraftVal !== undefined) {
            return {
              current: skuDraftVal,
              isDraft: skuDraftVal !== skuSavedVal,
            };
          }
          if (hasColorDraft && skuSavedVal === colorSavedVal) {
            return {
              current: colorCurrVal,
              isDraft: false,
            };
          }
          return {
            current: skuSavedVal,
            isDraft: false,
          };
        };

        const thaiRes = resolveSkuCurrentStatus(
          skuDraft.thailand,
          skuSavedThai,
          savedThaiStatus,
          currThaiStatus,
          colorDraftCountries.includes('thailand'),
        );
        const phRes = resolveSkuCurrentStatus(
          skuDraft.philippines,
          skuSavedPh,
          savedPhStatus,
          currPhStatus,
          colorDraftCountries.includes('philippines'),
        );
        const idnRes = resolveSkuCurrentStatus(
          skuDraft.indonesia,
          skuSavedIdn,
          savedIdnStatus,
          currIdnStatus,
          colorDraftCountries.includes('indonesia'),
        );
        const myRes = resolveSkuCurrentStatus(
          skuDraft.malaysia,
          skuSavedMy,
          savedMyStatus,
          currMyStatus,
          colorDraftCountries.includes('malaysia'),
        );
        const vnRes = resolveSkuCurrentStatus(
          skuDraft.vietnam,
          skuSavedVn,
          savedVnStatus,
          currVnStatus,
          colorDraftCountries.includes('vietnam'),
        );

        const currSkuThai = thaiRes.current;
        const currSkuPh = phRes.current;
        const currSkuIdn = idnRes.current;
        const currSkuMy = myRes.current;
        const currSkuVn = vnRes.current;

        const skuDraftCountries: Array<PositionCountryProp> = [];
        if (thaiRes.isDraft) skuDraftCountries.push('thailand');
        if (phRes.isDraft) skuDraftCountries.push('philippines');
        if (idnRes.isDraft) skuDraftCountries.push('indonesia');
        if (myRes.isDraft) skuDraftCountries.push('malaysia');
        if (vnRes.isDraft) skuDraftCountries.push('vietnam');

        const skuHasEliminated = [currSkuThai, currSkuPh, currSkuIdn, currSkuMy, currSkuVn].includes('淘汰');
        if (skuHasEliminated) skuEliminatedCount++;

        if (
          currSkuThai !== currThaiStatus ||
          currSkuPh !== currPhStatus ||
          currSkuIdn !== currIdnStatus ||
          currSkuMy !== currMyStatus ||
          currSkuVn !== currVnStatus
        ) {
          hasCustomSkuStatus = true;
        }

        skuRows.push({
          key: sku,
          sku,
          spu,
          color,
          size: detail.size,
          sales30d: detail.sales30d,
          sales7d: detail.sales7d,
          sales90d: detail.sales90d || 0,
          availableStock: detail.availableStock,
          productStatus: currSkuProductStatus,
          savedProductStatus: baseSkuProductStatus,
          isProductStatusDraft: isSkuProductStatusDraft,
          thailandStatus: currSkuThai,
          philippinesStatus: currSkuPh,
          indonesiaStatus: currSkuIdn,
          malaysiaStatus: currSkuMy,
          vietnamStatus: currSkuVn,
          savedStatuses: {
            thailand: skuSavedThai,
            philippines: skuSavedPh,
            indonesia: skuSavedIdn,
            malaysia: skuSavedMy,
            vietnam: skuSavedVn,
          },
          skuDraftCountries,
          isDraft: skuDraftCountries.length > 0 || isSkuProductStatusDraft,
          hasEliminated: skuHasEliminated,
        });
      });

      skuRows.sort((a, b) => {
        const numA = parseFloat(a.size.replace(/[^0-9.]/g, ''));
        const numB = parseFloat(b.size.replace(/[^0-9.]/g, ''));
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
        return a.size.localeCompare(b.size);
      });
    }

    const hasEliminated =
      [effectiveThai, effectivePh, effectiveIdn, effectiveMy, effectiveVn, currThaiStatus, currPhStatus, currIdnStatus, currMyStatus, currVnStatus].includes('淘汰');

    colorRows.push({
      key,
      id: base?.id,
      baseRecordId: base?.baseRecordId,
      spu,
      color,
      colorImage: base?.image || colorMeta?.colorImage || null,
      productStatus: currColProductStatus,
      savedProductStatus: baseColProductStatus,
      isProductStatusDraft: isColProductStatusDraft,
      skuCodes: colorMeta ? Array.from(colorMeta.skuCodes) : [],
      sales30d: colorMeta?.sales30d || 0,
      sales7d: colorMeta?.sales7d || 0,
      sales90d: colorMeta?.sales90d || 0,
      availableStock: colorMeta?.availableStock || 0,
      thailandStatus: currThaiStatus,
      philippinesStatus: currPhStatus,
      indonesiaStatus: currIdnStatus,
      malaysiaStatus: currMyStatus,
      vietnamStatus: currVnStatus,
      savedStatuses: {
        thailand: savedThaiStatus,
        philippines: savedPhStatus,
        indonesia: savedIdnStatus,
        malaysia: savedMyStatus,
        vietnam: savedVnStatus,
      },
      colorDraftCountries,
      thailand: effectiveThai,
      philippines: effectivePh,
      indonesia: effectiveIdn,
      malaysia: effectiveMy,
      vietnam: effectiveVn,
      thailandSpu: currThaiSpu,
      philippinesSpu: currPhSpu,
      indonesiaSpu: currIdnSpu,
      malaysiaSpu: currMySpu,
      vietnamSpu: currVnSpu,
      savedPositions: {
        thailand: savedEffectiveThai,
        philippines: savedEffectivePh,
        indonesia: savedEffectiveIdn,
        malaysia: savedEffectiveMy,
        vietnam: savedEffectiveVn,
      },
      isDraft: colorDraftCountries.length > 0 || (legacyDraft && Object.keys(legacyDraft).length > 0),
      hasEliminated,
      draftCountries,
      updatedAt: base?.updatedAt,
      skus: skuRows,
      hasCustomSkuStatus,
      skuEliminatedCount,
    });
  });

  // 颜色按销量降序
  colorRows.sort((a, b) => {
    if (b.sales30d !== a.sales30d) return b.sales30d - a.sales30d;
    return a.color.localeCompare(b.color);
  });

  const isSpuDraft = spuDraftCountries.length > 0 || colorRows.some((c) => c.isDraft);
  const hasSpuEliminated = [currThaiSpu, currPhSpu, currIdnSpu, currMySpu, currVnSpu].includes('淘汰') || colorRows.some((c) => c.hasEliminated);

  return {
    spu,
    image: spuImage,
    category: spuMeta?.category || '未分类',
    leafCategory: spuMeta?.leafCategory || '未分类',
    gender: spuMeta?.gender || '通用',
    pmc: spuMeta?.pmc || '常规品',
    productStatus: currSpuProductStatus,
    savedProductStatus: baseSpuProductStatus,
    isProductStatusDraft: isSpuProductStatusDraft,
    sales30d: spuMeta?.sales30d || 0,
    sales7d: spuMeta?.sales7d || 0,
    sales90d: spuMeta?.sales90d || 0,
    availableStock: spuMeta?.availableStock || 0,
    colorCount: colorRows.length,
    skuCount: colorRows.reduce((acc, c) => acc + c.skuCodes.length, 0),
    colors: colorRows,
    isDraft: isSpuDraft,
    hasEliminated: hasSpuEliminated,
    spuPositions: {
      thailand: currThaiSpu,
      philippines: currPhSpu,
      indonesia: currIdnSpu,
      malaysia: currMySpu,
      vietnam: currVnSpu,
    },
    savedSpuPositions: {
      thailand: baseThaiSpu,
      philippines: basePhSpu,
      indonesia: baseIdnSpu,
      malaysia: baseMySpu,
      vietnam: baseVnSpu,
    },
    spuDraftCountries,
    activeTiersSummary: {
      thailand: new Set([currThaiSpu, ...colorRows.map((c) => c.thailand)]),
      philippines: new Set([currPhSpu, ...colorRows.map((c) => c.philippines)]),
      indonesia: new Set([currIdnSpu, ...colorRows.map((c) => c.indonesia)]),
      malaysia: new Set([currMySpu, ...colorRows.map((c) => c.malaysia)]),
      vietnam: new Set([currVnSpu, ...colorRows.map((c) => c.vietnam)]),
    },
    firstOrderDate: spuMeta?.firstOrderDate || null,
  };
}

function getOrBuildBasePositionModel(
  metaSourceItems: Item[] | undefined,
  savedPositions: Record<string, StyleColorPositionItem>,
  activeScope: CountryScope,
): BasePositionModel {
  const itemsKey: readonly Item[] =
    Array.isArray(metaSourceItems) && metaSourceItems.length > 0 ? metaSourceItems : EMPTY_ITEMS_KEY;
  const itemsLength = Array.isArray(metaSourceItems) ? metaSourceItems.length : 0;
  const savedIndex = getSavedPositionIndex(savedPositions);

  let bySaved = basePositionModelCache.get(itemsKey);
  if (bySaved) {
    const byScope = bySaved.get(savedPositions);
    const cached = byScope?.get(activeScope);
    if (cached && cached.itemsLength === itemsLength && cached.savedKeyCount === savedIndex.itemCount) {
      return cached;
    }
  }

  const scopeFields = INVENTORY_SCOPE_FIELDS[activeScope];
  const availableFallbackKey = activeScope === 'summary' ? 'availableStock' : undefined;

  // 0. 构建权威 SPU 规范化字典 (大小写不敏感聚合，以货盘真实主档字面量为最高优先级)
  const canonicalSpuMap = new Map<string, string>(); // upperSpu -> canonicalSpu
  if (Array.isArray(metaSourceItems)) {
    metaSourceItems.forEach((item) => {
      const raw = String(item.cells.appSpu || item.cells.spu || '').trim();
      if (!raw) return;
      const upper = raw.toUpperCase();
      if (!canonicalSpuMap.has(upper)) {
        canonicalSpuMap.set(upper, raw);
      } else {
        const cur = canonicalSpuMap.get(upper)!;
        if (/[a-z]/.test(raw) && !/[a-z]/.test(cur)) {
          canonicalSpuMap.set(upper, raw);
        }
      }
    });
  }
  savedIndex.canonicalSpuByUpper.forEach((raw, upper) => {
    if (!canonicalSpuMap.has(upper)) {
      canonicalSpuMap.set(upper, raw);
    }
  });

  // 1. 索引货盘 item 中的 SPU/Color 元数据与指标
  const spuMetaMap = new Map<string, SpuMetaEntry>();
  const skuToUpperSpu = new Map<string, string>();

  if (Array.isArray(metaSourceItems)) {
    metaSourceItems.forEach((item) => {
      const spu = String(item.cells.appSpu || item.cells.spu || '').trim();
      if (!spu) return;
      const upperSpu = spu.toUpperCase();
      const canonicalSpu = canonicalSpuMap.get(upperSpu) || spu;

      const color = String(item.cells.color || item.cells.skuColor || '').trim();
      const image = item.cells.image ? String(item.cells.image) : null;
      const category = String(item.cells.category || '未分类');
      const leafCategory = String(item.cells.leafCategory || item.cells.category || '未分类');
      const gender = String(item.cells.gender || '通用');
      const pmc = String(item.cells.appReorderTypePmcCategory || item.cells.pmcCategory || '常规品');
      const sales30d = readScopedItemMetric(item.cells, scopeFields.sales30d);
      const sales7d = readScopedItemMetric(item.cells, scopeFields.sales7d);
      const sales90d = readScopedItemMetric(item.cells, scopeFields.sales90d);
      const availableStock = readScopedItemMetric(
        item.cells,
        scopeFields.available,
        availableFallbackKey,
      );
      const skuCode = String(item.cells.skuCode || item.cells.sku || '').trim();
      if (skuCode) {
        const upperSku = skuCode.toUpperCase();
        if (!skuToUpperSpu.has(upperSku)) {
          skuToUpperSpu.set(upperSku, upperSpu);
        }
      }
      const rawFirstOrder = item.cells?.firstOrderDate ? String(item.cells.firstOrderDate).trim() : null;
      const rawProductStatus = String(item.cells.productStatus || item.cells.status || '').trim();
      const isItemDiscontinued =
        rawProductStatus === '停售' ||
        String(item.cells.isDiscontinued ?? '').toLowerCase() === 'true';

      let spuEntry = spuMetaMap.get(canonicalSpu);
      if (!spuEntry) {
        spuEntry = {
          image,
          category,
          leafCategory,
          gender,
          pmc,
          firstOrderDate: null,
          sales30d: 0,
          sales7d: 0,
          sales90d: 0,
          availableStock: 0,
          colorMap: new Map(),
        };
        spuMetaMap.set(canonicalSpu, spuEntry);
      } else {
        if (!spuEntry.image && image) spuEntry.image = image;
      }

      if (rawFirstOrder && rawFirstOrder !== '-' && rawFirstOrder !== '—' && rawFirstOrder !== '未标注') {
        if (!spuEntry.firstOrderDate) {
          spuEntry.firstOrderDate = rawFirstOrder;
        } else {
          const tsNew = Date.parse(rawFirstOrder.replace(/[./]/g, '-'));
          const tsOld = Date.parse(spuEntry.firstOrderDate.replace(/[./]/g, '-'));
          if (!isNaN(tsNew) && (!isNaN(tsOld) ? tsNew < tsOld : true)) {
            spuEntry.firstOrderDate = rawFirstOrder;
          }
        }
      }

      spuEntry.sales30d += sales30d;
      spuEntry.sales7d += sales7d;
      spuEntry.sales90d += sales90d;
      spuEntry.availableStock += availableStock;

      if (color) {
        let colorEntry = spuEntry.colorMap.get(color);
        if (!colorEntry) {
          colorEntry = {
            colorImage: image,
            skuCodes: new Set(),
            skuDetails: new Map(),
            sales30d: 0,
            sales7d: 0,
            sales90d: 0,
            availableStock: 0,
            discontinuedSkuCount: 0,
            totalSkuCount: 0,
          };
          spuEntry.colorMap.set(color, colorEntry);
        }
        colorEntry.totalSkuCount += 1;
        if (isItemDiscontinued) {
          colorEntry.discontinuedSkuCount += 1;
        }
        if (skuCode) {
          colorEntry.skuCodes.add(skuCode);
          const size = String(item.cells.size || item.cells.skuSize || item.cells.sizeName || '').trim() || '均码';
          const existingSku = colorEntry.skuDetails.get(skuCode);
          if (!existingSku) {
            colorEntry.skuDetails.set(skuCode, {
              size,
              sales30d,
              sales7d,
              sales90d,
              availableStock,
            });
          } else {
            existingSku.sales30d += sales30d;
            existingSku.sales7d += sales7d;
            existingSku.sales90d += sales90d;
            existingSku.availableStock += availableStock;
          }
        }
        colorEntry.sales30d += sales30d;
        colorEntry.sales7d += sales7d;
        colorEntry.sales90d += sales90d;
        colorEntry.availableStock += availableStock;
      }
    });
  }

  savedIndex.skuToUpperSpu.forEach((upperSpu, upperSku) => {
    if (!skuToUpperSpu.has(upperSku)) {
      skuToUpperSpu.set(upperSku, upperSpu);
    }
  });

  // 2. 构建无草稿底座 SPU 分组并排序
  const baseGroupsByUpperSpu = new Map<string, SpuPositionGroup>();
  const baseGroupsArray: SpuPositionGroup[] = [];

  canonicalSpuMap.forEach((spu, upperSpu) => {
    const group = buildSingleSpuPositionGroup({
      upperSpu,
      spu,
      spuMeta: spuMetaMap.get(spu),
      savedPositions,
      savedIndex,
      drafts: EMPTY_LEGACY_DRAFTS,
      spuDrafts: EMPTY_SPU_DRAFTS,
      colorDrafts: EMPTY_COLOR_DRAFTS,
      productStatusDrafts: EMPTY_PRODUCT_STATUS_DRAFTS,
    });
    baseGroupsByUpperSpu.set(upperSpu, group);
    baseGroupsArray.push(group);
  });

  // SPU 列表按 30天销量降序排序
  baseGroupsArray.sort((a, b) => {
    if (b.sales30d !== a.sales30d) return b.sales30d - a.sales30d;
    return a.spu.localeCompare(b.spu);
  });
  const baseOrderedUpperSpus = baseGroupsArray.map((g) => g.spu.trim().toUpperCase());

  const model: BasePositionModel = {
    itemsLength,
    savedKeyCount: savedIndex.itemCount,
    savedIndex,
    canonicalSpuMap,
    spuMetaMap,
    skuToUpperSpu,
    baseGroupsByUpperSpu,
    baseOrderedUpperSpus,
    baseGroupsArray,
  };

  if (!bySaved) {
    bySaved = new WeakMap();
    basePositionModelCache.set(itemsKey, bySaved);
  }
  let byScope = bySaved.get(savedPositions);
  if (!byScope) {
    byScope = new Map();
    bySaved.set(savedPositions, byScope);
  }
  byScope.set(activeScope, model);
  return model;
}

/**
 * 核心构建 SPU 聚合层级模型 (SPU Position Groups)
 * 具备双层架构：SPU款级定位 + Color色级在售状态
 * 采用「底座缓存 + 按受影响 SPU 增量重建」保证单格/批量修改零卡顿并保留未改动款引用。
 */
export function buildSpuPositionGroups(
  items: Item[] | undefined,
  savedPositions: Record<string, StyleColorPositionItem>,
  drafts: Record<string, Partial<StyleColorPositionItem>> = {},
  spuDrafts: SpuPositionDraftMap = {},
  colorDrafts: ColorStatusDraftMap = {},
  productStatusDrafts: ProductStatusDraftMap = {},
  allSheetItems?: Item[] | undefined,
  countryScope: CountryScope = 'summary',
): SpuPositionGroup[] {
  const activeScope: CountryScope =
    countryScope && countryScope in INVENTORY_SCOPE_FIELDS ? countryScope : 'summary';
  // 全量元数据源：优先使用未经过滤的底表全量货盘 allSheetItems，保证停售款、跨状态款图片和品类永不丢失
  const metaSourceItems =
    Array.isArray(allSheetItems) && allSheetItems.length > 0 ? allSheetItems : items;

  const base = getOrBuildBasePositionModel(metaSourceItems, savedPositions, activeScope);

  if (
    !hasOwnEntries(spuDrafts) &&
    !hasOwnEntries(colorDrafts) &&
    !hasOwnEntries(productStatusDrafts) &&
    !hasOwnEntries(drafts)
  ) {
    return base.baseGroupsArray;
  }

  // 解析草稿增量索引：仅找出受影响的 SPU 与新增款号/颜色
  const dirtyUpperSpus = new Set<string>();
  const extraCanonicalSpu = new Map<string, string>();
  const extraColorsByUpperSpu = new Map<string, Set<string>>();
  const spuDraftByUpperSpu = new Map<string, Partial<Record<PositionCountryProp, PositionTier>>>();
  const legacySpuDraftByUpperSpu = new Map<string, Partial<StyleColorPositionItem>>();

  const addExtraColor = (upperSpu: string, color: string) => {
    if (!color) return;
    let set = extraColorsByUpperSpu.get(upperSpu);
    if (!set) {
      set = new Set<string>();
      extraColorsByUpperSpu.set(upperSpu, set);
    }
    set.add(color);
  };

  for (const [rawSpu, value] of Object.entries(spuDrafts)) {
    const raw = rawSpu.trim();
    if (!raw) continue;
    const upper = raw.toUpperCase();
    dirtyUpperSpus.add(upper);
    if (!base.canonicalSpuMap.has(upper) && !extraCanonicalSpu.has(upper)) {
      extraCanonicalSpu.set(upper, raw);
    }
    if (!spuDraftByUpperSpu.has(upper)) {
      spuDraftByUpperSpu.set(upper, value);
    }
  }

  for (const [key, value] of Object.entries(drafts)) {
    if (key.startsWith('spu:')) {
      const raw = key.slice(4).trim();
      if (!raw) continue;
      const upper = raw.toUpperCase();
      dirtyUpperSpus.add(upper);
      if (!base.canonicalSpuMap.has(upper) && !extraCanonicalSpu.has(upper)) {
        extraCanonicalSpu.set(upper, raw);
      }
      if (!legacySpuDraftByUpperSpu.has(upper)) {
        legacySpuDraftByUpperSpu.set(upper, value);
      }
      continue;
    }
    const pipeIdx = key.indexOf('|');
    if (pipeIdx !== -1) {
      const rawSpu = key.slice(0, pipeIdx).trim();
      const col = key.slice(pipeIdx + 1).trim();
      if (!rawSpu) continue;
      const upper = rawSpu.toUpperCase();
      dirtyUpperSpus.add(upper);
      if (!base.canonicalSpuMap.has(upper) && !extraCanonicalSpu.has(upper)) {
        extraCanonicalSpu.set(upper, rawSpu);
      }
      addExtraColor(upper, col);
      continue;
    }
    const raw = key.trim();
    if (!raw) continue;
    const upper = raw.toUpperCase();
    const ownerUpperSpu = base.skuToUpperSpu.get(upper);
    if (ownerUpperSpu) {
      dirtyUpperSpus.add(ownerUpperSpu);
    } else {
      dirtyUpperSpus.add(upper);
      if (!base.canonicalSpuMap.has(upper) && !extraCanonicalSpu.has(upper)) {
        extraCanonicalSpu.set(upper, raw);
      }
    }
  }

  for (const key of Object.keys(colorDrafts)) {
    const pipeIdx = key.indexOf('|');
    if (pipeIdx !== -1) {
      const rawSpu = key.slice(0, pipeIdx).trim();
      const col = key.slice(pipeIdx + 1).trim();
      if (!rawSpu) continue;
      const upper = rawSpu.toUpperCase();
      dirtyUpperSpus.add(upper);
      addExtraColor(upper, col);
      continue;
    }
    const skuUpper = key.trim().toUpperCase();
    if (!skuUpper) continue;
    const ownerUpperSpu = base.skuToUpperSpu.get(skuUpper);
    if (ownerUpperSpu) {
      dirtyUpperSpus.add(ownerUpperSpu);
    }
  }

  for (const key of Object.keys(productStatusDrafts)) {
    if (key.startsWith('spu:')) {
      const upper = key.slice(4).trim().toUpperCase();
      if (upper) dirtyUpperSpus.add(upper);
      continue;
    }
    const pipeIdx = key.indexOf('|');
    if (pipeIdx !== -1) {
      const upper = key.slice(0, pipeIdx).trim().toUpperCase();
      if (upper) dirtyUpperSpus.add(upper);
      continue;
    }
    const skuUpper = key.trim().toUpperCase();
    if (!skuUpper) continue;
    const ownerUpperSpu = base.skuToUpperSpu.get(skuUpper);
    if (ownerUpperSpu) {
      dirtyUpperSpus.add(ownerUpperSpu);
    } else if (base.canonicalSpuMap.has(skuUpper)) {
      dirtyUpperSpus.add(skuUpper);
    }
  }

  if (dirtyUpperSpus.size === 0 && extraCanonicalSpu.size === 0) {
    return base.baseGroupsArray;
  }

  const result: SpuPositionGroup[] = new Array(base.baseOrderedUpperSpus.length);
  for (let i = 0; i < base.baseOrderedUpperSpus.length; i += 1) {
    const upperSpu = base.baseOrderedUpperSpus[i];
    if (!dirtyUpperSpus.has(upperSpu)) {
      result[i] = base.baseGroupsByUpperSpu.get(upperSpu)!;
    } else {
      const spu = base.canonicalSpuMap.get(upperSpu) || upperSpu;
      result[i] = buildSingleSpuPositionGroup({
        upperSpu,
        spu,
        spuMeta: base.spuMetaMap.get(spu),
        savedPositions,
        savedIndex: base.savedIndex,
        drafts,
        spuDrafts,
        colorDrafts,
        productStatusDrafts,
        extraColors: extraColorsByUpperSpu.get(upperSpu),
        rawSpuDraftOverride: spuDraftByUpperSpu.get(upperSpu),
        rawLegacyDraftOverride: legacySpuDraftByUpperSpu.get(upperSpu),
      });
    }
  }

  if (extraCanonicalSpu.size > 0) {
    extraCanonicalSpu.forEach((spu, upperSpu) => {
      result.push(
        buildSingleSpuPositionGroup({
          upperSpu,
          spu,
          spuMeta: base.spuMetaMap.get(spu),
          savedPositions,
          savedIndex: base.savedIndex,
          drafts,
          spuDrafts,
          colorDrafts,
          productStatusDrafts,
          extraColors: extraColorsByUpperSpu.get(upperSpu),
          rawSpuDraftOverride: spuDraftByUpperSpu.get(upperSpu),
          rawLegacyDraftOverride: legacySpuDraftByUpperSpu.get(upperSpu),
        }),
      );
    });
    // 仅存在货盘/保存档外新增款号时重排，日常编辑现有款号销量和款号不变天然有序
    result.sort((a, b) => {
      if (b.sales30d !== a.sales30d) return b.sales30d - a.sales30d;
      return a.spu.localeCompare(b.spu);
    });
  }

  return result;
}

export interface StyleImageIndex {
  /** 款号（大写）→ 款级鞋图 */
  spuImages: Map<string, string>;
  /** 款号（大写）::颜色（大写）→ 色级鞋图 */
  colorImages: Map<string, string>;
  /** 任意有图的款号键（含仅有色图的款），用于 SKU 前缀反查款号 */
  knownSpuKeys: Set<string>;
}

/**
 * 从全量主档聚合出的 SPU 分组构建鞋图索引，供审计历史等旁路视图复用。
 * 主档聚合（allSheetItems）已覆盖停售与跨状态款，避免历史记录因当前筛选而丢图。
 */
export function buildStyleImageIndex(groups: SpuPositionGroup[]): StyleImageIndex {
  const spuImages = new Map<string, string>();
  const colorImages = new Map<string, string>();
  const knownSpuKeys = new Set<string>();
  for (const group of groups) {
    const spuKey = String(group.spu || '').trim().toUpperCase();
    if (!spuKey) continue;
    let hasAnyImage = false;
    const spuImage = String(group.image || '').trim();
    if (spuImage) {
      spuImages.set(spuKey, spuImage);
      hasAnyImage = true;
    }
    for (const colorRow of group.colors || []) {
      const colorKey = String(colorRow.color || '').trim().toUpperCase();
      const colorImage = String(colorRow.colorImage || '').trim();
      if (colorKey && colorImage) {
        colorImages.set(`${spuKey}::${colorKey}`, colorImage);
        hasAnyImage = true;
      }
    }
    if (hasAnyImage) knownSpuKeys.add(spuKey);
  }
  return { spuImages, colorImages, knownSpuKeys };
}

/**
 * 从全量快照主档 Item[] 构建款级与款色级鞋图索引，供月度目标与返单比例维护页的历史侧边栏复用。
 */
export function buildStyleImageIndexFromItems(
  items: ReadonlyArray<Item>,
  spuFallback?: Record<string, string | null>,
): StyleImageIndex {
  const spuImages = new Map<string, string>();
  const colorImages = new Map<string, string>();
  const knownSpuKeys = new Set<string>();
  for (const item of items) {
    const cells = item?.cells;
    if (!cells) continue;
    const spuKey = String(cells.appSpu || cells.spu || '').trim().toUpperCase();
    const image = String(cells.image || '').trim();
    if (!spuKey || !image) continue;
    if (!spuImages.has(spuKey)) {
      spuImages.set(spuKey, image);
    }
    const colorKey = String(cells.color || cells.skuColor || '').trim().toUpperCase();
    if (colorKey && !colorImages.has(`${spuKey}::${colorKey}`)) {
      colorImages.set(`${spuKey}::${colorKey}`, image);
    }
    knownSpuKeys.add(spuKey);
  }
  if (spuFallback) {
    for (const [rawSpu, rawImg] of Object.entries(spuFallback)) {
      const spuKey = String(rawSpu || '').trim().toUpperCase();
      const img = String(rawImg || '').trim();
      if (!spuKey || !img) continue;
      if (!spuImages.has(spuKey)) spuImages.set(spuKey, img);
      knownSpuKeys.add(spuKey);
    }
  }
  return { spuImages, colorImages, knownSpuKeys };
}

/**
 * 按审计记录的款号/SKU/颜色解析鞋图：款色图优先，其次款号图。
 * SKU 形如“款号-序号”且款号自身可能含连字符（如 AST-M-01），
 * 因此按从长到短的前缀候选匹配已知款号，避免误截断款号。
 */
export function resolveStyleImageFromIndex(
  index: StyleImageIndex,
  identity: { spu?: string | null; sku?: string | null; color?: string | null },
): string | null {
  if (index.knownSpuKeys.size === 0) return null;
  const spuKey = matchKnownSpuKey(index, identity.spu, identity.sku);
  if (!spuKey) return null;
  const colorKey = String(identity.color || '').trim().toUpperCase();
  if (colorKey) {
    const byColor = index.colorImages.get(`${spuKey}::${colorKey}`);
    if (byColor) return byColor;
  }
  return index.spuImages.get(spuKey) || null;
}

function matchKnownSpuKey(
  index: StyleImageIndex,
  spuRaw?: string | null,
  skuRaw?: string | null,
): string | null {
  for (const raw of [spuRaw, skuRaw]) {
    const candidate = String(raw || '').trim().toUpperCase();
    if (!candidate) continue;
    if (index.knownSpuKeys.has(candidate)) return candidate;
    const parts = candidate.split('-');
    for (let i = parts.length - 1; i >= 1; i -= 1) {
      const prefix = parts.slice(0, i).join('-');
      if (index.knownSpuKeys.has(prefix)) return prefix;
    }
  }
  return null;
}

export type StyleColorSkcIndex = ReadonlyMap<string, DisplaySkcCodeResult>;

export const EMPTY_STYLE_COLOR_SKC_INDEX: StyleColorSkcIndex = new Map();

/**
 * 从定位工作台 SPU 分组构建 `(SPU::颜色) -> 款色编码(SKC)` 索引，供审计抽屉等历史查询复用。
 */
export function buildStyleColorSkcIndex(
  groups: ReadonlyArray<SpuPositionGroup>,
): StyleColorSkcIndex {
  const map = new Map<string, DisplaySkcCodeResult>();
  for (const group of groups) {
    const spuKey = String(group.spu || '').trim().toUpperCase();
    if (!spuKey) continue;
    for (const colorRow of group.colors || []) {
      const colorKey = String(colorRow.color || '').trim().toUpperCase();
      if (!colorKey) continue;
      const skus = colorRow.skus?.length ? colorRow.skus : colorRow.skuCodes;
      const skc = resolveDisplaySkcCode({ spu: group.spu, skus });
      if (skc.hasColorCode) {
        map.set(`${spuKey}::${colorKey}`, skc);
      }
    }
  }
  return map;
}

/**
 * 从主档明细 `Item[]` 构建 `(SPU::颜色) -> 款色编码(SKC)` 索引。
 */
export function buildStyleColorSkcIndexFromItems(
  items: ReadonlyArray<Item>,
): StyleColorSkcIndex {
  const grouped = new Map<
    string,
    { spu: string; skus: Array<{ sku: string; size: string }> }
  >();
  for (const item of items) {
    const cells = item?.cells;
    if (!cells) continue;
    const spuRaw = String(cells.appSpu || cells.spu || '').trim();
    const colorRaw = String(cells.color || cells.skuColor || '').trim();
    const skuRaw = String(cells.skuCode || cells.sku || item.id || '').trim();
    if (!spuRaw || !colorRaw || !skuRaw) continue;
    const key = `${spuRaw.toUpperCase()}::${colorRaw.toUpperCase()}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { spu: spuRaw, skus: [] };
      grouped.set(key, entry);
    }
    entry.skus.push({
      sku: skuRaw,
      size: String(cells.size || cells.skuSize || '').trim(),
    });
  }
  const map = new Map<string, DisplaySkcCodeResult>();
  grouped.forEach((entry, key) => {
    const skc = resolveDisplaySkcCode({ spu: entry.spu, skus: entry.skus });
    if (skc.hasColorCode) {
      map.set(key, skc);
    }
  });
  return map;
}

/**
 * 解析历史记录对应的款色编码（SKC）：优先从款色索引取，其次尝试从记录自身的 `sku` 提取。
 */
export function resolveStyleSkcFromIndex(
  index: StyleColorSkcIndex,
  identity: { spu?: string | null; sku?: string | null; color?: string | null },
): DisplaySkcCodeResult | null {
  const spuKey = String(identity.spu || '').trim().toUpperCase();
  const colorKey = String(identity.color || '').trim().toUpperCase();
  if (spuKey && colorKey) {
    const hit = index.get(`${spuKey}::${colorKey}`);
    if (hit) return hit;
  }
  const skuRaw = String(identity.sku || '').trim();
  if (skuRaw) {
    const derivedSpu = spuKey || skuRaw.split('-')[0] || '';
    const skc = resolveDisplaySkcCode({ spu: derivedSpu, skus: [skuRaw] });
    if (skc.hasColorCode) return skc;
  }
  return null;
}

/**
 * 判断 SPU 款是否为全款停售（款级明确为停售，或该款下所有有效颜色均为停售）
 */
export function isSpuGroupDiscontinued(group: SpuPositionGroup): boolean {
  if (group.productStatus === '停售') return true;
  if (group.colors.length > 0 && group.colors.every((col) => col.productStatus === '停售')) {
    return true;
  }
  return false;
}

function applySpuTierDraftInPlace(
  spu: string,
  country: PositionCountryProp,
  tier: PositionTier,
  savedIndex: SavedPositionIndex,
  targetDrafts: SpuPositionDraftMap,
): void {
  const currentSpu = targetDrafts[spu] ? { ...targetDrafts[spu] } : {};
  // 获取保存的初始 SPU 定位
  const baseTier = resolveSpuBaseTierWithIndex(spu, country, savedIndex);

  if (tier === baseTier) {
    delete currentSpu[country];
  } else {
    currentSpu[country] = tier;
  }

  if (Object.keys(currentSpu).length === 0) {
    delete targetDrafts[spu];
  } else {
    targetDrafts[spu] = currentSpu;
  }
}

function applySkuStatusDraftInPlace(
  spu: string,
  color: string,
  sku: string,
  country: PositionCountryProp,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  savedIndex: SavedPositionIndex,
  targetDrafts: ColorStatusDraftMap,
): void {
  const currentDraft = targetDrafts[sku] ? { ...targetDrafts[sku] } : {};

  const upperSpu = spu.trim().toUpperCase();
  const upperSku = sku.trim().toUpperCase();
  const base = savedPositions[sku]
    || savedPositions[upperSku]
    || savedPositions[`${spu}|${color}`]
    || savedPositions[`${upperSpu}|${color}`]
    || savedIndex.firstByUpperSku.get(upperSku);
  const skuField = `${country}Sku` as keyof StyleColorPositionItem;
  const skuVal = base ? (base[skuField] as string | null | undefined) : undefined;
  const countryVal = base ? (base[country] as string | null | undefined) : undefined;
  const baseStatus = normalizeColorStatus(
    skuVal || (countryVal === '淘汰' ? '淘汰' : (countryVal === '未找到' ? '无' : null)),
  );

  if (status === baseStatus) {
    delete currentDraft[country];
  } else {
    currentDraft[country] = status;
  }

  if (Object.keys(currentDraft).length === 0) {
    delete targetDrafts[sku];
  } else {
    targetDrafts[sku] = currentDraft;
  }
}

function applyColorStatusDraftInPlace(
  spu: string,
  color: string,
  country: PositionCountryProp,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  savedIndex: SavedPositionIndex,
  targetDrafts: ColorStatusDraftMap,
): void {
  const key = `${spu}|${color}`;
  const currentDraft = targetDrafts[key] ? { ...targetDrafts[key] } : {};

  const upperSpu = spu.trim().toUpperCase();
  const base = savedPositions[key]
    || savedPositions[`${upperSpu}|${color}`]
    || savedIndex.firstByUpperSpuColor.get(`${upperSpu}|${color}`);
  const skuField = `${country}Sku` as keyof StyleColorPositionItem;
  const skuVal = base ? (base[skuField] as string | null | undefined) : undefined;
  const countryVal = base ? (base[country] as string | null | undefined) : undefined;
  const baseStatus = normalizeColorStatus(
    skuVal || (countryVal === '淘汰' ? '淘汰' : (countryVal === '未找到' ? '无' : null)),
  );

  if (status === baseStatus) {
    delete currentDraft[country];
  } else {
    currentDraft[country] = status;
  }

  if (Object.keys(currentDraft).length === 0) {
    delete targetDrafts[key];
  } else {
    targetDrafts[key] = currentDraft;
  }
}

/**
 * 更新单个 SPU 款级定位草稿
 */
export function updateSpuTierDraft(
  spu: string,
  country: PositionCountryProp,
  tier: PositionTier,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: SpuPositionDraftMap,
): SpuPositionDraftMap {
  const next = { ...currentDrafts };
  applySpuTierDraftInPlace(spu, country, tier, getSavedPositionIndex(savedPositions), next);
  return next;
}

/**
 * 更新单个 Color 色级在售状态草稿
 */

/**
 * 更新单 SKU 级别的保留状态草稿
 */
export function updateSkuStatusDraft(
  spu: string,
  color: string,
  sku: string,
  country: PositionCountryProp,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: ColorStatusDraftMap,
): ColorStatusDraftMap {
  const next = { ...currentDrafts };
  applySkuStatusDraftInPlace(
    spu,
    color,
    sku,
    country,
    status,
    savedPositions,
    getSavedPositionIndex(savedPositions),
    next,
  );
  return next;
}

export function updateColorStatusDraft(
  spu: string,
  color: string,
  country: PositionCountryProp,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: ColorStatusDraftMap,
): ColorStatusDraftMap {
  const next = { ...currentDrafts };
  applyColorStatusDraftInPlace(
    spu,
    color,
    country,
    status,
    savedPositions,
    getSavedPositionIndex(savedPositions),
    next,
  );
  return next;
}

export function batchApplyColorStatusUpdates(
  updates: ReadonlyArray<{
    spu: string;
    color: string;
    country: PositionCountryProp;
    status: ColorStatus;
  }>,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: ColorStatusDraftMap = {},
): ColorStatusDraftMap {
  const next = { ...currentDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);
  for (const u of updates) {
    applyColorStatusDraftInPlace(
      u.spu,
      u.color,
      u.country,
      u.status,
      savedPositions,
      savedIndex,
      next,
    );
  }
  return next;
}

export function batchApplySpuTierUpdates(
  updates: ReadonlyArray<{
    spu: string;
    country: PositionCountryProp;
    tier: PositionTier;
  }>,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: SpuPositionDraftMap = {},
): SpuPositionDraftMap {
  const next = { ...currentDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);
  for (const u of updates) {
    applySpuTierDraftInPlace(u.spu, u.country, u.tier, savedIndex, next);
  }
  return next;
}

export function batchSetSkuStatusForCountries(
  spu: string,
  color: string,
  sku: string,
  countries: ReadonlyArray<PositionCountryProp>,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: ColorStatusDraftMap = {},
): ColorStatusDraftMap {
  const next = { ...currentDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);
  for (const country of countries) {
    applySkuStatusDraftInPlace(
      spu,
      color,
      sku,
      country,
      status,
      savedPositions,
      savedIndex,
      next,
    );
  }
  return next;
}

/**
 * 批量更新单 SPU 的款式定位 (支持同步更新各颜色)
 */
export function batchUpdateSpuPositions(
  spu: string,
  colors: ColorPositionRow[],
  targetCountry: 'all' | PositionCountryProp,
  tier: PositionTier,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: Record<string, Partial<StyleColorPositionItem>> = {},
  currentSpuDrafts: SpuPositionDraftMap = {},
  currentColorDrafts: ColorStatusDraftMap = {},
): {
  spuDrafts: SpuPositionDraftMap;
  colorDrafts: ColorStatusDraftMap;
  legacyDrafts: Record<string, Partial<StyleColorPositionItem>>;
} {
  const nextSpu = { ...currentSpuDrafts };
  const nextColor = { ...currentColorDrafts };
  const nextLegacy = { ...currentDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);

  const countries: Array<PositionCountryProp> =
    targetCountry === 'all'
      ? ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam']
      : [targetCountry];

  countries.forEach((c) => {
    applySpuTierDraftInPlace(spu, c, tier, savedIndex, nextSpu);

    // 如果设为淘汰，则单款下所有颜色同步变更为淘汰状态
    if (tier === '淘汰') {
      colors.forEach((col) => {
        applyColorStatusDraftInPlace(spu, col.color, c, '淘汰', savedPositions, savedIndex, nextColor);
      });
    }
  });

  return { spuDrafts: nextSpu, colorDrafts: nextColor, legacyDrafts: nextLegacy };
}

/**
 * 一键将单 SPU 设为全站淘汰
 */
export function batchEliminateSpu(
  spu: string,
  colors: ColorPositionRow[],
  savedPositions: Record<string, StyleColorPositionItem>,
  currentDrafts: Record<string, Partial<StyleColorPositionItem>> = {},
  currentSpuDrafts: SpuPositionDraftMap = {},
  currentColorDrafts: ColorStatusDraftMap = {},
): {
  spuDrafts: SpuPositionDraftMap;
  colorDrafts: ColorStatusDraftMap;
  legacyDrafts: Record<string, Partial<StyleColorPositionItem>>;
} {
  return batchUpdateSpuPositions(
    spu,
    colors,
    'all',
    '淘汰',
    savedPositions,
    currentDrafts,
    currentSpuDrafts,
    currentColorDrafts,
  );
}

/**
 * 跨国站点复制定位 (如将泰国定位同步给菲律宾/印尼/马来/越南)
 */
export function batchCopyCountryPositions(
  sourceCountry: PositionCountryProp,
  targetCountries: Array<PositionCountryProp>,
  spuGroup: SpuPositionGroup,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentSpuDrafts: SpuPositionDraftMap = {},
  currentColorDrafts: ColorStatusDraftMap = {},
): { spuDrafts: SpuPositionDraftMap; colorDrafts: ColorStatusDraftMap } {
  const nextSpu = { ...currentSpuDrafts };
  const nextColor = { ...currentColorDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);

  const sourceSpuTier = spuGroup.spuPositions[sourceCountry];
  targetCountries.forEach((targetCountry) => {
    applySpuTierDraftInPlace(spuGroup.spu, targetCountry, sourceSpuTier, savedIndex, nextSpu);
  });

  spuGroup.colors.forEach((colorRow) => {
    const sourceStatus = colorRow[`${sourceCountry}Status` as keyof ColorPositionRow] as ColorStatus;
    targetCountries.forEach((targetCountry) => {
      applyColorStatusDraftInPlace(
        spuGroup.spu,
        colorRow.color,
        targetCountry,
        sourceStatus,
        savedPositions,
        savedIndex,
        nextColor,
      );
    });
  });

  return { spuDrafts: nextSpu, colorDrafts: nextColor };
}

/**
 * 批量设置单个颜色在指定国家集合下的产品定位状态（保留 / 淘汰 / 无）
 */
export function batchSetColorStatusForCountries(
  spu: string,
  color: string,
  countries: ReadonlyArray<PositionCountryProp>,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentColorDrafts: ColorStatusDraftMap = {},
): ColorStatusDraftMap {
  const nextColor = { ...currentColorDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);
  countries.forEach((country) => {
    applyColorStatusDraftInPlace(
      spu,
      color,
      country,
      status,
      savedPositions,
      savedIndex,
      nextColor,
    );
  });
  return nextColor;
}

/**
 * 批量设置单个 SPU 下全部颜色在指定国家集合下的产品定位状态（如本款泰国全保留 / 全淘汰 / 全无）
 */
export function batchUpdateSpuCountryColorStatus(
  group: Pick<SpuPositionGroup, 'spu' | 'colors'>,
  countries: ReadonlyArray<PositionCountryProp>,
  status: ColorStatus,
  savedPositions: Record<string, StyleColorPositionItem>,
  currentColorDrafts: ColorStatusDraftMap = {},
): ColorStatusDraftMap {
  const nextColor = { ...currentColorDrafts };
  const savedIndex = getSavedPositionIndex(savedPositions);
  group.colors.forEach((colorRow) => {
    countries.forEach((country) => {
      applyColorStatusDraftInPlace(
        group.spu,
        colorRow.color,
        country,
        status,
        savedPositions,
        savedIndex,
        nextColor,
      );
    });
  });
  return nextColor;
}

/**
 * 计算草稿变更差异（Diff）
 * 包含 SPU 款级定位与 Color 色级状态两类差异
 */
export function computeStylePositionDiffs(
  baseMap: Record<string, StyleColorPositionItem>,
  draftMap: Record<string, Partial<StyleColorPositionItem>> = {},
  spuGroups?: SpuPositionGroup[],
  spuDrafts: SpuPositionDraftMap = {},
  colorDrafts: ColorStatusDraftMap = {},
  productStatusDrafts: ProductStatusDraftMap = {},
): StylePositionDiffItem[] {
  if (
    !hasOwnEntries(draftMap) &&
    !hasOwnEntries(spuDrafts) &&
    !hasOwnEntries(colorDrafts) &&
    !hasOwnEntries(productStatusDrafts)
  ) {
    return [];
  }

  const hasSkuDraftKey = (map: Record<string, unknown>, checkNonEmptyObject: boolean) => {
    for (const [key, value] of Object.entries(map)) {
      if (!key.includes('|') && !key.startsWith('spu:')) {
        if (!checkNonEmptyObject) {
          if (value !== undefined) return true;
        } else if (value && typeof value === 'object' && hasOwnEntries(value as Record<string, unknown>)) {
          return true;
        }
      }
    }
    return false;
  };
  const hasAnySkuLevelDraft =
    hasSkuDraftKey(colorDrafts, true) ||
    hasSkuDraftKey(draftMap, true) ||
    hasSkuDraftKey(productStatusDrafts, false);

  const diffs: StylePositionDiffItem[] = [];
  const handledKeys = new Set<string>();

  if (spuGroups && spuGroups.length > 0) {
    spuGroups.forEach((group) => {
      // 1. SPU 级变更
      if (group.spuDraftCountries.length > 0 || group.isProductStatusDraft) {
        const thaiChanged = group.spuPositions.thailand !== group.savedSpuPositions.thailand;
        const phChanged = group.spuPositions.philippines !== group.savedSpuPositions.philippines;
        const idnChanged = group.spuPositions.indonesia !== group.savedSpuPositions.indonesia;
        const myChanged = group.spuPositions.malaysia !== group.savedSpuPositions.malaysia;
        const vnChanged = group.spuPositions.vietnam !== group.savedSpuPositions.vietnam;

        diffs.push({
          key: `spu:${group.spu}`,
          spu: group.spu,
          color: '款式定位 (全款)',
          type: 'spu',
          image: group.image || null,
          category: `${group.category} · ${group.leafCategory}`,
          productStatus: {
            old: group.savedProductStatus || null,
            current: group.productStatus || null,
            changed: group.isProductStatusDraft,
          },
          thailand: {
            old: group.savedSpuPositions.thailand,
            current: group.spuPositions.thailand,
            changed: thaiChanged,
          },
          philippines: {
            old: group.savedSpuPositions.philippines,
            current: group.spuPositions.philippines,
            changed: phChanged,
          },
          indonesia: {
            old: group.savedSpuPositions.indonesia,
            current: group.spuPositions.indonesia,
            changed: idnChanged,
          },
          malaysia: {
            old: group.savedSpuPositions.malaysia,
            current: group.spuPositions.malaysia,
            changed: myChanged,
          },
          vietnam: {
            old: group.savedSpuPositions.vietnam,
            current: group.spuPositions.vietnam,
            changed: vnChanged,
          },
          thailandSpu: group.spuPositions.thailand,
          philippinesSpu: group.spuPositions.philippines,
          indonesiaSpu: group.spuPositions.indonesia,
          malaysiaSpu: group.spuPositions.malaysia,
          vietnamSpu: group.spuPositions.vietnam,
          hasEliminated: [
            group.spuPositions.thailand,
            group.spuPositions.philippines,
            group.spuPositions.indonesia,
            group.spuPositions.malaysia,
            group.spuPositions.vietnam,
          ].includes('淘汰'),
        });
        handledKeys.add(`spu:${group.spu}`);
        handledKeys.add(`spu:${group.spu.toUpperCase()}`);
      }

      // 2. Color 级在售状态/商品状态变更
      group.colors.forEach((col) => {
        if (col.colorDraftCountries.length > 0 || col.isProductStatusDraft) {
          const thaiChanged = col.thailandStatus !== col.savedStatuses.thailand;
          const phChanged = col.philippinesStatus !== col.savedStatuses.philippines;
          const idnChanged = col.indonesiaStatus !== col.savedStatuses.indonesia;
          const myChanged = col.malaysiaStatus !== col.savedStatuses.malaysia;
          const vnChanged = col.vietnamStatus !== col.savedStatuses.vietnam;

          diffs.push({
            key: col.key,
            id: col.id,
            sku: null,
            spu: col.spu,
            color: col.color,
            type: 'color',
            skuCount: col.skuCodes.length,
            skuCodes: col.skuCodes,
            image: col.colorImage || group.image || null,
            category: `${group.category} · ${group.leafCategory}`,
            productStatus: {
              old: col.savedProductStatus || null,
              current: col.productStatus || null,
              changed: col.isProductStatusDraft,
            },
            thailand: {
              old: col.savedStatuses.thailand,
              current: col.thailandStatus,
              changed: thaiChanged,
            },
            philippines: {
              old: col.savedStatuses.philippines,
              current: col.philippinesStatus,
              changed: phChanged,
            },
            indonesia: {
              old: col.savedStatuses.indonesia,
              current: col.indonesiaStatus,
              changed: idnChanged,
            },
            malaysia: {
              old: col.savedStatuses.malaysia,
              current: col.malaysiaStatus,
              changed: myChanged,
            },
            vietnam: {
              old: col.savedStatuses.vietnam,
              current: col.vietnamStatus,
              changed: vnChanged,
            },
            thailandSku: col.thailandStatus,
            philippinesSku: col.philippinesStatus,
            indonesiaSku: col.indonesiaStatus,
            malaysiaSku: col.malaysiaStatus,
            vietnamSku: col.vietnamStatus,
            hasEliminated: [
              col.thailandStatus,
              col.philippinesStatus,
              col.indonesiaStatus,
              col.malaysiaStatus,
              col.vietnamStatus,
            ].includes('淘汰'),
          });
          handledKeys.add(col.key);
          handledKeys.add(col.key.toUpperCase());
          handledKeys.add(`${col.spu.toUpperCase()}|${col.color}`);
        }

        // 2.1 单 SKU 尺码级别的保留状态/商品状态变更
        if (hasAnySkuLevelDraft && col.skus && col.skus.length > 0) {
          col.skus.forEach((skuItem) => {
            const skuUpper = skuItem.sku.toUpperCase();
            const skuColorDraft = colorDrafts[skuItem.sku] || colorDrafts[skuUpper];
            const skuLegacyDraft = draftMap[skuItem.sku] || draftMap[skuUpper];
            const hasSkuDraft =
              Boolean(skuColorDraft && Object.keys(skuColorDraft).length > 0) ||
              Boolean(skuLegacyDraft && Object.keys(skuLegacyDraft).length > 0);

            const thaiChanged = skuItem.thailandStatus !== skuItem.savedStatuses.thailand;
            const phChanged = skuItem.philippinesStatus !== skuItem.savedStatuses.philippines;
            const idnChanged = skuItem.indonesiaStatus !== skuItem.savedStatuses.indonesia;
            const myChanged = skuItem.malaysiaStatus !== skuItem.savedStatuses.malaysia;
            const vnChanged = skuItem.vietnamStatus !== skuItem.savedStatuses.vietnam;
            const statusChanged = hasSkuDraft && (thaiChanged || phChanged || idnChanged || myChanged || vnChanged);

            const skuProductStatusDraft =
              productStatusDrafts[skuItem.sku] !== undefined
                ? productStatusDrafts[skuItem.sku]
                : productStatusDrafts[skuUpper];
            const hasSkuProductStatusDraft = skuProductStatusDraft !== undefined;
            const productStatusChanged =
              hasSkuProductStatusDraft &&
              (skuItem.isProductStatusDraft || (skuProductStatusDraft || '') !== (col.productStatus || ''));

            if (statusChanged || productStatusChanged) {
              diffs.push({
                key: skuItem.sku,
                sku: skuItem.sku,
                spu: skuItem.spu,
                color: skuItem.color,
                type: 'sku',
                size: skuItem.size,
                image: col.colorImage || group.image || null,
                category: `${group.category} · ${group.leafCategory}`,
                productStatus: {
                  old: skuItem.savedProductStatus || null,
                  current: skuItem.productStatus || null,
                  changed: productStatusChanged,
                },
                thailand: {
                    old: skuItem.savedStatuses.thailand,
                    current: skuItem.thailandStatus,
                    changed: thaiChanged,
                  },
                  philippines: {
                    old: skuItem.savedStatuses.philippines,
                    current: skuItem.philippinesStatus,
                    changed: phChanged,
                  },
                  indonesia: {
                    old: skuItem.savedStatuses.indonesia,
                    current: skuItem.indonesiaStatus,
                    changed: idnChanged,
                  },
                  malaysia: {
                    old: skuItem.savedStatuses.malaysia,
                    current: skuItem.malaysiaStatus,
                    changed: myChanged,
                  },
                  vietnam: {
                    old: skuItem.savedStatuses.vietnam,
                    current: skuItem.vietnamStatus,
                    changed: vnChanged,
                  },
                  thailandSku: skuItem.thailandStatus,
                  philippinesSku: skuItem.philippinesStatus,
                  indonesiaSku: skuItem.indonesiaStatus,
                  malaysiaSku: skuItem.malaysiaStatus,
                  vietnamSku: skuItem.vietnamStatus,
                  hasEliminated: [
                    skuItem.thailandStatus,
                    skuItem.philippinesStatus,
                    skuItem.indonesiaStatus,
                    skuItem.malaysiaStatus,
                    skuItem.vietnamStatus,
                  ].includes('淘汰'),
                });
                handledKeys.add(skuItem.sku);
                handledKeys.add(skuItem.sku.toUpperCase());
              }
          });
        }
      });
    });
  }

  // 3. 兜底处理旧版 draftMap 中尚未处理的项
  Object.entries(draftMap).forEach(([key, draft]) => {
    if (handledKeys.has(key) || handledKeys.has(key.toUpperCase())) return;
    const base = baseMap[key];
    const spu = draft.spu || base?.spu || key.split('|')[0] || '';
    const color = draft.color || base?.color || key.split('|')[1] || '';
    const sku = draft.sku !== undefined ? draft.sku : base?.sku ?? null;
    const size = draft.size !== undefined ? draft.size : base?.size ?? null;
    const id = base?.id || draft.id;

    const thaiOld = base?.thailand ?? null;
    const thaiNew = draft.thailand !== undefined ? draft.thailand : thaiOld;
    const thaiChanged = thaiOld !== thaiNew;

    const phOld = base?.philippines ?? null;
    const phNew = draft.philippines !== undefined ? draft.philippines : phOld;
    const phChanged = phOld !== phNew;

    const idnOld = base?.indonesia ?? null;
    const idnNew = draft.indonesia !== undefined ? draft.indonesia : idnOld;
    const idnChanged = idnOld !== idnNew;

    const myOld = base?.malaysia ?? null;
    const myNew = draft.malaysia !== undefined ? draft.malaysia : myOld;
    const myChanged = myOld !== myNew;

    const vnOld = base?.vietnam ?? null;
    const vnNew = draft.vietnam !== undefined ? draft.vietnam : vnOld;
    const vnChanged = vnOld !== vnNew;

    const statusOld = base?.productStatus ?? null;
    const statusNew = draft.productStatus !== undefined
      ? draft.productStatus
      : (productStatusDrafts[key] !== undefined ? productStatusDrafts[key] : statusOld);
    const statusChanged = (draft.productStatus !== undefined || productStatusDrafts[key] !== undefined) && (statusOld !== statusNew);

    if (thaiChanged || phChanged || idnChanged || myChanged || vnChanged || statusChanged) {
      diffs.push({
        key,
        id,
        sku,
        spu,
        color,
        type: key.startsWith('spu:') || !color ? 'spu' : 'color',
        size,
        image: base?.image || null,
        category: draft.category || base?.category || '服饰',
        productStatus: {
          old: statusOld,
          current: statusNew,
          changed: statusChanged,
        },
        thailand: { old: thaiOld, current: thaiNew, changed: thaiChanged },
        philippines: { old: phOld, current: phNew, changed: phChanged },
        indonesia: { old: idnOld, current: idnNew, changed: idnChanged },
        malaysia: { old: myOld, current: myNew, changed: myChanged },
        vietnam: { old: vnOld, current: vnNew, changed: vnChanged },
        hasEliminated: [thaiNew, phNew, idnNew, myNew, vnNew].includes('淘汰'),
      });
    }
  });

  return diffs;
}

/**
 * 导出定位矩阵为 Excel 文件
 */
export async function exportStylePositionsToExcel(
  spuGroups: SpuPositionGroup[],
  fileName = tStatic('各站点款式定位矩阵.xlsx', 'Style_Color_Positioning_Matrix.xlsx'),
): Promise<void> {
  const XLSX = await loadXlsx();
  const headers = [
    tStatic('新商品款号 (SPU)', 'Style Code (SPU)'),
    tStatic('款式品类', 'Category'),
    tStatic('商品状态', 'Product Status'),
    tStatic('SPU款级定位(泰/菲/印/马/越)', 'Style Tier (TH/PH/ID/MY/VN)'),
    tStatic('颜色 (SKC)', 'Color (SKC)'),
    tStatic('商品图', 'Image'),
    tStatic('泰国产品定位', 'TH Color Status'),
    tStatic('菲律宾产品定位', 'PH Color Status'),
    tStatic('印尼产品定位', 'ID Color Status'),
    tStatic('马来产品定位', 'MY Color Status'),
    tStatic('越南产品定位', 'VN Color Status'),
    tStatic('有效泰国定位', 'TH Effective Tier'),
    tStatic('有效菲律宾定位', 'PH Effective Tier'),
    tStatic('有效印尼定位', 'ID Effective Tier'),
    tStatic('有效马来定位', 'MY Effective Tier'),
    tStatic('有效越南定位', 'VN Effective Tier'),
    tStatic('近30天销量(件)', '30D Sales (pcs)'),
    tStatic('是否包含淘汰', 'Has Obsolete'),
    tStatic('修改草稿标记', 'Draft Status'),
  ];

  const rows: unknown[][] = [];

  spuGroups.forEach((group) => {
    const spuTiers = [
      group.spuPositions.thailand,
      group.spuPositions.philippines,
      group.spuPositions.indonesia,
      group.spuPositions.malaysia,
      group.spuPositions.vietnam,
    ]
      .map((tier) => tdStatic(tier))
      .join('/');
    group.colors.forEach((colorRow) => {
      const formula = buildExcelImageFormula(colorRow.colorImage || group.image);
      rows.push([
        group.spu,
        `${tdStatic(group.category)} / ${tdStatic(group.leafCategory)}`,
        getProductStatusLabel(colorRow.productStatus || group.productStatus || '在售'),
        spuTiers,
        tdStatic(colorRow.color),
        formula ? { t: 's', f: formula } : '',
        tdStatic(colorRow.thailandStatus),
        tdStatic(colorRow.philippinesStatus),
        tdStatic(colorRow.indonesiaStatus),
        tdStatic(colorRow.malaysiaStatus),
        tdStatic(colorRow.vietnamStatus),
        tdStatic(colorRow.thailand),
        tdStatic(colorRow.philippines),
        tdStatic(colorRow.indonesia),
        tdStatic(colorRow.malaysia),
        tdStatic(colorRow.vietnam),
        colorRow.sales30d,
        colorRow.hasEliminated ? tStatic('是 (淘汰拦截)', 'Yes (Obsolete Block)') : tStatic('否', 'No'),
        colorRow.isDraft || group.isDraft ? tStatic('待保存修改', 'Unsaved Draft') : tStatic('已持久化', 'Saved'),
      ]);
    });
  });

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, tStatic('款到色定位汇总', 'Positioning Matrix'));
  XLSX.writeFile(workbook, fileName);
}

/**
 * 解析用户上传的款式定位 Excel 表格
 */
export async function parseStylePositionsFromExcel(file: File): Promise<{
  successCount: number;
  items: StyleColorPositionItem[];
  errors: string[];
}> {
  const XLSX = await loadXlsx();
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error(tStatic('Excel 文件中没有工作表。', 'No worksheets found in Excel file.'));
  }

  let targetSheetName = workbook.SheetNames.find(
    (name) =>
      name.includes('款到色') ||
      name.includes('款色') ||
      name.includes('款式定位') ||
      name.includes('Positioning'),
  );

  if (!targetSheetName) {
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { defval: '', header: 1 });
      const firstRow = Array.isArray(rows[0]) ? rows[0] : [];
      if (firstRow.some((col) => {
        const text = String(col);
        return text.includes('款号') || text.includes('SPU') || text.includes('Style');
      })) {
        targetSheetName = name;
        break;
      }
    }
  }

  if (!targetSheetName) {
    targetSheetName = workbook.SheetNames[0];
  }

  const worksheet = workbook.Sheets[targetSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });

  const items: StyleColorPositionItem[] = [];
  const errors: string[] = [];

  rawRows.forEach((row, idx) => {
    const spu = String(
      row['新商品款号'] || row['新商品款号 (SPU)'] || row['款号'] || row['Style Code (SPU)'] || row['Style'] || row['SPU'] || row['spu'] || '',
    ).trim();
    const color = String(row['颜色'] || row['颜色 (SKC)'] || row['Color (SKC)'] || row['Color'] || row['color'] || '').trim();

    if (!spu || !color) {
      if (spu || color) {
        errors.push(tfStatic('第 {row} 行数据缺少款号或颜色，已跳过。', 'Row {row} skipped: missing style code or color.', { row: idx + 2 }));
      }
      return;
    }

    const productStatus = String(row['商品状态'] || row['Product Status'] || row['状态'] || row['productStatus'] || '').trim() || undefined;
    const thailand = normalizePositionTier(String(row['泰国'] || row['泰'] || row['TH'] || row['Thailand'] || ''));
    const philippines = normalizePositionTier(String(row['菲律宾'] || row['菲'] || row['PH'] || row['Philippines'] || ''));
    const indonesia = normalizePositionTier(String(row['印尼'] || row['印度尼西亚'] || row['ID'] || row['Indonesia'] || ''));
    const malaysia = normalizePositionTier(String(row['马来'] || row['马来西亚'] || row['MY'] || row['Malaysia'] || ''));
    const vietnam = normalizePositionTier(String(row['越南'] || row['越'] || row['VN'] || row['Vietnam'] || ''));

    items.push({
      id: `imported-${idx + 1}`,
      key: `${spu}|${color}`,
      spu,
      color,
      productStatus,
      thailand,
      philippines,
      indonesia,
      malaysia,
      vietnam,
    });
  });

  return {
    successCount: items.length,
    items,
    errors,
  };
}

export type PositionCountryFilterProp =
  | PositionCountryProp
  | 'all';

export interface StylePositionStatistics {
  totalSpu: number;
  totalSkc: number;
  t0Count: number;
  t1Count: number;
  t2Count: number;
  newCount: number;
  giftCount: number;
  eliminatedCount: number;
  unassignedCount: number;
}

const COUNTRY_POSITION_KEYS: readonly PositionCountryProp[] = [
  'thailand',
  'philippines',
  'indonesia',
  'malaysia',
  'vietnam',
];

// 第一阶段汇总未定位口径仍以泰/菲/印/马核心四角为准；单切越南站点时单独核查越南未定位
const CORE_UNASSIGNED_COUNTRY_KEYS: readonly PositionCountryProp[] = [
  'thailand',
  'philippines',
  'indonesia',
  'malaysia',
];

/**
 * 统计当前范围下的 SPU/SKC 定位分布。
 * 「未定位」严格对应 SPU 款式定位未维护（spuPositions === '未找到'），
 * 避免将单色单国「无（未引入）」或停售色误计为未定位。
 */
export function computeStylePositionStatistics(
  groups: ReadonlyArray<SpuPositionGroup>,
  countryProp: PositionCountryFilterProp,
): StylePositionStatistics {
  const targetCountries =
    countryProp === 'all' ? COUNTRY_POSITION_KEYS : ([countryProp] as const);
  const unassignedCountries =
    countryProp === 'all' ? CORE_UNASSIGNED_COUNTRY_KEYS : ([countryProp] as const);

  let totalSkc = 0;
  let t0Count = 0;
  let t1Count = 0;
  let t2Count = 0;
  let newCount = 0;
  let giftCount = 0;
  let eliminatedCount = 0;
  let unassignedCount = 0;

  for (const group of groups) {
    totalSkc += group.colors.length;
    const isSpuUnassigned = unassignedCountries.some(
      (k) => group.spuPositions[k] === '未找到',
    );
    if (isSpuUnassigned) {
      unassignedCount += group.colors.length;
    }

    for (const c of group.colors) {
      const positions = targetCountries.map((k) => c[k]);
      const isEliminated =
        positions.includes('淘汰') ||
        (countryProp === 'all'
          ? c.hasEliminated
          : c[`${countryProp}Status`] === '淘汰');

      if (positions.includes('T0')) t0Count += 1;
      if (positions.includes('T1')) t1Count += 1;
      if (positions.includes('T2')) t2Count += 1;
      if (positions.includes('新品')) newCount += 1;
      if (positions.includes('礼品')) giftCount += 1;
      if (isEliminated) eliminatedCount += 1;
    }
  }

  return {
    totalSpu: groups.length,
    totalSkc,
    t0Count,
    t1Count,
    t2Count,
    newCount,
    giftCount,
    eliminatedCount,
    unassignedCount,
  };
}

/**
 * 判定 SPU 分组是否命中定位筛选条件（支持多选）。
 * 「未定位（未找到）」仅匹配款式定位本身为未定位的 SPU，
 * 不把已完整定位款式下某颜色某国标为「无（未引入）」的情况误判为未定位。
 */
export function matchesSpuPositionFilter(
  group: SpuPositionGroup,
  selectedPositionFilter: string,
  countryProp: PositionCountryFilterProp,
): boolean {
  if (!selectedPositionFilter || selectedPositionFilter === 'all') {
    return true;
  }
  const selectedTiers = selectedPositionFilter
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'all');
  if (selectedTiers.length === 0) {
    return true;
  }

  return selectedTiers.some((tier) => {
    if (tier === '未找到') {
      return countryProp === 'all'
        ? CORE_UNASSIGNED_COUNTRY_KEYS.some((k) => group.spuPositions[k] === '未找到')
        : group.spuPositions[countryProp] === '未找到';
    }
    return countryProp === 'all'
      ? COUNTRY_POSITION_KEYS.some((k) => group.spuPositions[k] === tier) ||
          group.colors.some((col) =>
            COUNTRY_POSITION_KEYS.some((k) => col[k] === tier),
          )
      : group.spuPositions[countryProp] === tier ||
          group.colors.some((col) => col[countryProp] === tier);
  });
}
