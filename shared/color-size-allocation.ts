/**
 * 颜色确认比例与尺码曲线推导模型 (Color Ratio & Size Curve Allocation)
 *
 * 权威业务口径：
 * 1. 维护粒度回到“国家 × 款号 × 颜色”，云表 revision 1424 只首次导入，后续以 Base 为权威；
 * 2. 淘汰对象不分配；SKU 淘汰后，按剩余可用尺码匹配曲线并将剩余权重归一；
 * 3. 中间码淘汰后保持剩余权重比例（如 20/30/50 剔除 30 后为 28.57%/71.43%），不采用等额均摊；
 * 4. 模板停用、无法匹配码段、剩余权重合计为零时标记待复核 (REVIEW_REQUIRED) 并暂停自动分配；
 * 5. 国家×款色近 30 天销量相比上次成功批次严格超过 ±20% 特别标记；0->正数单独标示；配置保存不推进基线；
 * 6. 每月 5、20 日生成复核建议并提醒，人工确认后生效，建议不自动覆盖确认值。
 * 7. 颜色确认宽表按国家展开，null（未确认）与 0（明确为零）严格区分，不互相转换；
 * 8. 定位先于确认值判断：淘汰为 0，无定位单列，新品待确认，保留色缺值才触发待复核。
 */

export interface SizeCurveTemplate {
  id: string;
  country: string;
  category: string;
  sizeSegment: string;
  onPlateSegments: string[];
  sourceCategory?: string;
  fetchMethod?: string;
  supplementarySize?: string;
  remark?: string;
  weights: Record<string, number>;
  totalWeight: number;
  isActive: boolean;
}

export interface ConfirmedColorRatioRecord {
  country: string;
  spu: string;
  color: string;
  /** 0 ~ 1 小数，明确 0 为 0，null/undefined 表示空确认 */
  confirmedRatio: number | null;
  /** 近 30 天保留色份额建议（0 ~ 1 小数，null 表示不出建议） */
  suggestedRatio?: number | null;
  /** 近 90 天保留色份额建议（0 ~ 1 小数，参考值） */
  suggestedRatio90d?: number | null;
  /** 新品首单测算比例（0 ~ 1 小数，null 表示未下单或无测算，仅用于看板参考展示） */
  newProductRatio?: number | null;
  sourceCell?: string;
  sourceRevision?: number;
  isObsolete?: boolean;
  reviewStatus?: string;
  notes?: string;
  /** 原始确认值文本，保留证据并支持格式异常追溯 */
  rawText?: string | null;
  /** 镜像或权威行的 Base record_id */
  baseRecordId?: string;
  /** 权威行版本号，用于并发校验与同步核验 */
  version?: number | string;
  /** 镜像同步状态 */
  syncStatus?: ColorRatioSyncStatus;
  /** 近 30 天销量（保留色建议分母来源） */
  sales30d?: number | null;
  /** 近 90 天销量（参考） */
  sales90d?: number | null;
  /** 颜色定位分类（款与精确 SKU 两层合并后的结果） */
  positioning?: ColorPositioningStatus;
}
export interface SkuAllocationInput {
  sku: string;
  spu: string;
  color: string;
  size: string;
  country: string;
  category?: string;
  /** SKU 定位是否为淘汰或不返单 */
  isObsolete?: boolean;
}

export interface SkuAllocationOutput {
  sku: string;
  spu: string;
  color: string;
  size: string;
  country: string;
  /** 颜色确认比例 0 ~ 1 */
  colorRatio: number;
  /** 色内尺码归一比例 0 ~ 1 */
  sizeRatio: number;
  /** 最终生效 SKU 比例 = colorRatio * sizeRatio */
  skuRatio: number;
  status: 'normal' | 'obsolete' | 'review_required' | 'zero_weight';
  reviewReason?: string;
  matchedTemplateId?: string;
}

export interface NormalizedSizeWeightResult {
  status: 'SUCCESS' | 'REVIEW_REQUIRED';
  reason?: string;
  /** 尺码键对应的归一化比例 (0 ~ 1) */
  weights: Record<string, number>;
  matchedTemplate?: SizeCurveTemplate;
}

export interface SalesBatchVariationResult {
  currentSales: number;
  baselineSales: number | null;
  changeRatio: number | null;
  isFlagged: boolean;
  status:
    | 'normal'
    | 'significant_change'
    | 'missing_baseline'
    | 'new_from_zero'
    | 'both_zero';
  description: string;
}

/** 国家名称标准化映射 */
export function normalizeCountryName(country: string): string {
  const c = String(country || '').trim();
  if (c === '印度尼西亚' || c === '印尼' || c.toUpperCase() === 'ID')
    return '印度尼西亚';
  if (c === '泰国' || c.toUpperCase() === 'TH') return '泰国';
  if (c === '菲律宾' || c.toUpperCase() === 'PH') return '菲律宾';
  if (c === '马来西亚' || c === '马来' || c.toUpperCase() === 'MY')
    return '马来西亚';
  if (c === '越南' || c === '越' || ['VN', 'VNM', 'VIETNAM'].includes(c.toUpperCase()))
    return '越南';
  return c;
}

export function colorAllocationKey(country: string, spu: string, color: string): string {
  return JSON.stringify([normalizeCountryName(country), spu.trim().toUpperCase(), color.trim()]);
}

export function indexColorAllocations<Row extends Pick<SkuAllocationInput, 'country' | 'spu' | 'color'>>(rows: readonly Row[]): Map<string, Row> {
  const result = new Map<string, Row>();
  for (const row of rows) {
    const identity = colorAllocationKey(row.country, row.spu, row.color);
    if (result.has(identity)) throw new Error(`颜色比例存在重复记录：${row.country} ${row.spu} ${row.color}`);
    result.set(identity, row);
  }
  return result;
}

/** 规范化大类名称 */
export function normalizeCategoryName(cat: string): string {
  const c = String(cat || '').trim();
  if (c.includes('女')) return '女鞋';
  if (c.includes('男')) return '男鞋';
  if (c.includes('童')) return '童鞋';
  return c || '女鞋';
}

/** 原包将40码W、颜色前缀视为数字鞋码；保留非鞋码标签，避免把包装尺寸当鞋码。 */
export function normalizeAllocationSizeLabel(size: string): string {
  const label = String(size ?? '').trim();
  const numeric = /^[\p{Script=Han}]*?(\d{2})(?:码)?[Ww]?$/u.exec(label);
  return numeric ? String(Number(numeric[1])) : label.replace(/码$/, '');
}

/**
 * 官方 31 条尺码曲线模板（权威来源：云表子表 YFourCountryReplenishmenta2W revision 1364，A1:AF200）。
 *
 * 2026-10-11 依源逐字段对账修正：旧常量在 31 条中有 25 条存在权重偏差（159 处数值、
 * 10 处备注/来源/补码、1 处合计），显式在盘码段映射无差异；修正后与
 * test/fixtures/size-curve-source-rev1364.json 全字段一致，回归由 reconcileSizeCurveTemplates 守护。
 */
export const OFFICIAL_31_SIZE_CURVE_TEMPLATES: readonly SizeCurveTemplate[] = [
  // 印度尼西亚 (6 条)
  {
    id: 'tpl_id_women_36_41',
    country: '印度尼西亚',
    category: '女鞋',
    sizeSegment: '36-41',
    onPlateSegments: ['36-39', '36-41', '37-37', '37-39', '37-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '36': 9.41,
      '37': 16.67,
      '38': 22.85,
      '39': 23.37,
      '40': 18.2,
      '41': 9.49,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_id_women_36_40',
    country: '印度尼西亚',
    category: '女鞋',
    sizeSegment: '36-40',
    onPlateSegments: ['36-36', '36-37', '36-38', '36-39', '36-40', '38-40'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: { '36': 10.4, '37': 18.42, '38': 25.25, '39': 25.82, '40': 20.11 },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_id_women_35_41',
    country: '印度尼西亚',
    category: '女鞋',
    sizeSegment: '35-41',
    onPlateSegments: ['35-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    supplementarySize: '35',
    weights: {
      '36': 9.41,
      '37': 16.67,
      '38': 22.85,
      '39': 23.37,
      '40': 18.2,
      '41': 9.49,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_id_men_40_44',
    country: '印度尼西亚',
    category: '男鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '40': 16.52,
      '41': 18.54,
      '42': 29.07,
      '43': 21.59,
      '44': 14.27,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_id_men_40_45',
    country: '印度尼西亚',
    category: '男鞋',
    sizeSegment: '40-45',
    onPlateSegments: ['40-45'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '40': 16.42,
      '41': 18.42,
      '42': 28.88,
      '43': 21.45,
      '44': 14.18,
      '45': 0.65,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_id_kids_26_35',
    country: '印度尼西亚',
    category: '童鞋',
    sizeSegment: '26-35',
    onPlateSegments: ['26-35'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '26': 8.26,
      '27': 8.57,
      '28': 9.04,
      '29': 9.95,
      '30': 9.95,
      '31': 6.85,
      '32': 10.84,
      '33': 10.46,
      '34': 10.84,
      '35': 15.24,
    },
    totalWeight: 100,
    isActive: true,
  },
  // 泰国 (9 条)
  {
    id: 'tpl_th_women_36_41',
    country: '泰国',
    category: '女鞋',
    sizeSegment: '36-41',
    onPlateSegments: ['36-38', '36-39', '36-40', '36-41', '38-39', '38-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '36': 6.89,
      '37': 13.67,
      '38': 19.81,
      '39': 23.95,
      '40': 20.29,
      '41': 15.39,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_th_women_35_41',
    country: '泰国',
    category: '女鞋',
    sizeSegment: '35-41',
    onPlateSegments: ['35-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '35': 0.41,
      '36': 6.86,
      '37': 13.61,
      '38': 19.73,
      '39': 23.85,
      '40': 20.21,
      '41': 15.33,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_th_women_36_40',
    country: '泰国',
    category: '女鞋',
    sizeSegment: '36-40',
    onPlateSegments: ['36-38', '36-40', '37-38', '37-39', '39-39'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: { '36': 8.14, '37': 16.16, '38': 23.41, '39': 28.3, '40': 23.99 },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_th_women_40_44',
    country: '泰国',
    category: '女鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '借其它大类（本大类基准不含该码段）',
    weights: { '40': 12.37, '41': 15.38, '42': 29.83, '43': 23.4, '44': 19.02 },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_th_men_40_44',
    country: '泰国',
    category: '男鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: { '40': 12.37, '41': 15.38, '42': 29.83, '43': 23.4, '44': 19.02 },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_th_men_40_45',
    country: '泰国',
    category: '男鞋',
    sizeSegment: '40-45',
    onPlateSegments: ['40-45', '41-45'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '40': 12.24,
      '41': 15.22,
      '42': 29.51,
      '43': 23.15,
      '44': 18.81,
      '45': 1.06,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_th_kids_30_35',
    country: '泰国',
    category: '童鞋',
    sizeSegment: '30-35',
    onPlateSegments: ['30-35'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '30': 4.18,
      '31': 26.4,
      '32': 28.66,
      '33': 11.14,
      '34': 12.24,
      '35': 17.39,
    },
    totalWeight: 100.01,
    isActive: true,
  },
  {
    id: 'tpl_th_kids_26_35',
    country: '泰国',
    category: '童鞋',
    sizeSegment: '26-35',
    onPlateSegments: ['26-35'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '26': 7.54,
      '27': 2.28,
      '28': 0.8,
      '29': 6.23,
      '30': 3.47,
      '31': 21.95,
      '32': 23.83,
      '33': 9.26,
      '34': 10.18,
      '35': 14.46,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_th_kids_30_37',
    country: '泰国',
    category: '童鞋',
    sizeSegment: '30-37',
    onPlateSegments: ['30-37'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    supplementarySize: '36,37',
    remark: '待定（该码段暂不使用）',
    weights: {
      '30': 4.18,
      '31': 26.4,
      '32': 28.66,
      '33': 11.14,
      '34': 12.24,
      '35': 17.39,
    },
    totalWeight: 100.01,
    isActive: false,
  },
  // 菲律宾 (9 条)
  {
    id: 'tpl_ph_women_36_41',
    country: '菲律宾',
    category: '女鞋',
    sizeSegment: '36-41',
    onPlateSegments: ['36-39', '36-40', '36-41', '39-39'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '36': 14.94,
      '37': 21.54,
      '38': 23.09,
      '39': 18.37,
      '40': 13.65,
      '41': 8.4,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_ph_women_36_40',
    country: '菲律宾',
    category: '女鞋',
    sizeSegment: '36-40',
    onPlateSegments: ['36-40', '40-40'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '36': 16.31,
      '37': 23.51,
      '38': 25.21,
      '39': 20.05,
      '40': 14.91,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_ph_women_35_41',
    country: '菲律宾',
    category: '女鞋',
    sizeSegment: '35-41',
    onPlateSegments: ['35-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '35': 1.14,
      '36': 14.77,
      '37': 21.29,
      '38': 22.83,
      '39': 18.16,
      '40': 13.5,
      '41': 8.31,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_ph_women_40_44',
    country: '菲律宾',
    category: '女鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '借其它大类（本大类基准不含该码段）',
    weights: { '40': 9.01, '41': 16.05, '42': 30.15, '43': 24.05, '44': 20.73 },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_ph_men_40_44',
    country: '菲律宾',
    category: '男鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: { '40': 9.01, '41': 16.05, '42': 30.15, '43': 24.05, '44': 20.73 },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_ph_men_40_45',
    country: '菲律宾',
    category: '男鞋',
    sizeSegment: '40-45',
    onPlateSegments: ['40-45'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '40': 8.88,
      '41': 15.82,
      '42': 29.73,
      '43': 23.71,
      '44': 20.44,
      '45': 1.42,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_ph_kids_30_35',
    country: '菲律宾',
    category: '童鞋',
    sizeSegment: '30-35',
    onPlateSegments: ['30-35'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '30': 13.38,
      '31': 13.55,
      '32': 16.78,
      '33': 16.33,
      '34': 15.6,
      '35': 24.36,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_ph_kids_30_37',
    country: '菲律宾',
    category: '童鞋',
    sizeSegment: '30-37',
    onPlateSegments: ['30-37'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '30': 13.2,
      '31': 13.37,
      '32': 16.56,
      '33': 16.11,
      '34': 15.39,
      '35': 24.04,
      '36': 0.71,
      '37': 0.63,
    },
    totalWeight: 100.01,
    isActive: true,
  },
  {
    id: 'tpl_ph_kids_26_35',
    country: '菲律宾',
    category: '童鞋',
    sizeSegment: '26-35',
    onPlateSegments: ['26-35'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '26': 8.82,
      '27': 1.41,
      '28': 4.65,
      '29': 3.45,
      '30': 10.93,
      '31': 11.07,
      '32': 13.71,
      '33': 13.34,
      '34': 12.74,
      '35': 19.9,
    },
    totalWeight: 100.02,
    isActive: true,
  },
  // 马来西亚 (7 条)
  {
    id: 'tpl_my_women_36_41',
    country: '马来西亚',
    category: '女鞋',
    sizeSegment: '36-41',
    onPlateSegments: ['36-39', '36-40', '36-41', '39-39', '39-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '36': 10.26,
      '37': 16.28,
      '38': 19.03,
      '39': 21.51,
      '40': 17.58,
      '41': 15.35,
    },
    totalWeight: 100.01,
    isActive: true,
  },
  {
    id: 'tpl_my_women_35_41',
    country: '马来西亚',
    category: '女鞋',
    sizeSegment: '35-41',
    onPlateSegments: ['35-41'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '35': 0.03,
      '36': 10.25,
      '37': 16.27,
      '38': 19.02,
      '39': 21.5,
      '40': 17.57,
      '41': 15.35,
    },
    totalWeight: 99.99,
    isActive: true,
  },
  {
    id: 'tpl_my_women_40_44',
    country: '马来西亚',
    category: '女鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '借其它大类（本大类基准不含该码段）',
    weights: {
      '40': 11.27,
      '41': 15.84,
      '42': 32.24,
      '43': 22.06,
      '44': 18.59,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_my_women_36_40',
    country: '马来西亚',
    category: '女鞋',
    sizeSegment: '36-40',
    onPlateSegments: ['39-39'],
    sourceCategory: '女鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '36': 12.12,
      '37': 19.23,
      '38': 22.48,
      '39': 25.41,
      '40': 20.77,
    },
    totalWeight: 100.01,
    isActive: true,
  },
  {
    id: 'tpl_my_men_40_44',
    country: '马来西亚',
    category: '男鞋',
    sizeSegment: '40-44',
    onPlateSegments: ['40-44'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '40': 11.27,
      '41': 15.84,
      '42': 32.24,
      '43': 22.06,
      '44': 18.59,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_my_men_40_45',
    country: '马来西亚',
    category: '男鞋',
    sizeSegment: '40-45',
    onPlateSegments: ['40-45'],
    sourceCategory: '男鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '40': 11.06,
      '41': 15.54,
      '42': 31.64,
      '43': 21.65,
      '44': 18.25,
      '45': 1.86,
    },
    totalWeight: 100,
    isActive: true,
  },
  {
    id: 'tpl_my_kids_26_35',
    country: '马来西亚',
    category: '童鞋',
    sizeSegment: '26-35',
    onPlateSegments: ['26-35'],
    sourceCategory: '童鞋',
    fetchMethod: '本大类基准裁剪',
    weights: {
      '26': 11.71,
      '27': 9.56,
      '28': 11.73,
      '29': 9.26,
      '30': 7.98,
      '31': 9.56,
      '32': 8.87,
      '33': 8.37,
      '34': 8.48,
      '35': 14.48,
    },
    totalWeight: 100,
    isActive: true,
  },
];

/**
 * 查找匹配的尺码曲线模板
 * 匹配优先级：
 * 1. 国家（标准化） + 大类（标准化）必须一致；
 * 2. 显式码段精确匹配 (sizeSegment === targetSegment)；
 * 3. 在盘码段列表精确包含 (onPlateSegments 包含 targetSegment)；
 * 4. 若传入实际尺码集合，且前两者未命中，尝试由实际可用码的最小值-最大值段匹配。
 */
export function inferShoeCategoryBySpuOrSizes(
  category?: string,
  sizes?: readonly string[],
  spu?: string,
): '女鞋' | '男鞋' | '童鞋' | '通用' {
  const cat = String(category || '').trim().toLowerCase();
  if (cat.includes('童') || cat.includes('kid') || cat.includes('child')) {
    return '童鞋';
  }
  if (cat.includes('女') || cat.includes('women') || cat.includes('lady') || cat.includes('female')) {
    return '女鞋';
  }
  if (cat.includes('男') || cat.includes('men') || cat.includes('male')) {
    return '男鞋';
  }
  if (cat.includes('通用') || cat.includes('中性') || cat.includes('unisex')) {
    return '通用';
  }

  if (sizes && sizes.length > 0) {
    const numericSizes = sizes
      .map((s) => parseInt(String(s).replace(/\D/g, ''), 10))
      .filter((n) => !isNaN(n) && n > 0);

    if (numericSizes.length > 0) {
      const minSize = Math.min(...numericSizes);
      const maxSize = Math.max(...numericSizes);
      if (maxSize <= 35 && minSize >= 20) return '童鞋';
      if (minSize <= 37 && maxSize >= 41) return '通用';
      if (maxSize <= 40 && minSize <= 37) return '女鞋';
      if (minSize >= 38 && maxSize >= 41) return '男鞋';
      if (maxSize >= 42 && minSize >= 38) return '男鞋';
    }
  }

  const spuStr = String(spu || '').trim().toUpperCase();
  if (
    /^(?:ASTK|ASTZ)\d/i.test(spuStr) ||
    /(?:^|[-_\/])(?:KIDS?|CHILD|CHILDREN|K)(?:[-_\/\d]|$)/i.test(spuStr)
  ) {
    return '童鞋';
  }
  if (
    /(?:^|[-_\/])(?:WOMEN|LADY|FEMALE|WOMAN|W)(?:[-_\/\d]|$)/i.test(spuStr) ||
    /^[A-Z0-9]+[-_]W\d*$/i.test(spuStr)
  ) {
    return '女鞋';
  }
  if (
    /(?:^|[-_\/])(?:MEN|MAN|MALE|M)(?:[-_\/\d]|$)/i.test(spuStr) ||
    /^[A-Z0-9]+[-_]M\d*$/i.test(spuStr)
  ) {
    return '男鞋';
  }
  if (/(?:^|[-_\/])(?:UNISEX|ALL|U)(?:[-_\/\d]|$)/i.test(spuStr)) {
    return '通用';
  }

  return '通用';
}

function findBestSubsetTemplate(
  templates: readonly SizeCurveTemplate[],
  targetSizes: readonly string[],
): SizeCurveTemplate | null {
  if (targetSizes.length === 0) return null;
  const subsetMatches = templates
    .filter(
      (t) =>
        t.isActive &&
        targetSizes.every((sz) => (t.weights[sz] ?? 0) > 0),
    )
    .sort(
      (a, b) =>
        Object.keys(a.weights).length - Object.keys(b.weights).length,
    );
  return subsetMatches[0] ?? null;
}

export function findMatchingSizeCurveTemplate(
  country: string,
  category: string,
  sizeSegment?: string | null,
  actualSizes?: string[],
  customTemplates: readonly SizeCurveTemplate[] = OFFICIAL_31_SIZE_CURVE_TEMPLATES,
): SizeCurveTemplate | null {
  const normCountry = normalizeCountryName(country);
  let normCat = normalizeCategoryName(category);
  const knownCategories = new Set(['女鞋', '男鞋', '童鞋']);
  if (!knownCategories.has(normCat)) {
    const inferredSizes: string[] = [];
    if (sizeSegment) {
      for (const part of String(sizeSegment).split(/[-~]/)) {
        if (part.trim()) inferredSizes.push(part.trim());
      }
    }
    if (actualSizes && actualSizes.length > 0) {
      for (const s of actualSizes) {
        inferredSizes.push(normalizeAllocationSizeLabel(s));
      }
    }
    const inferred = inferShoeCategoryBySpuOrSizes(
      normCat === '通用' ? undefined : category,
      inferredSizes,
    );
    normCat = inferred === '通用' ? '女鞋' : inferred;
  }

  let countryTemplates = customTemplates.filter(
    (t) =>
      normalizeCountryName(t.country) === normCountry &&
      normalizeCategoryName(t.category) === normCat,
  );
  if (!countryTemplates.length) {
    countryTemplates = customTemplates.filter(
      (t) => normalizeCountryName(t.country) === normCountry,
    );
  }
  if (!countryTemplates.length) return null;

  const targetSegment = String(sizeSegment || '').trim();

  // 1. 码段精确匹配
  if (targetSegment) {
    const directMatch = countryTemplates.find(
      (t) => t.sizeSegment === targetSegment,
    );
    if (directMatch) return directMatch;

    // 2. 在盘码段匹配
    const onPlateMatch = countryTemplates.find((t) =>
      t.onPlateSegments.includes(targetSegment),
    );
    if (onPlateMatch) return onPlateMatch;
  }

  // 3. 实际尺码推导码段匹配
  if (actualSizes && actualSizes.length > 0) {
    const numericSizes = actualSizes
      .map((s) => Number(normalizeAllocationSizeLabel(s)))
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    if (numericSizes.length > 0) {
      const derivedSegment = `${numericSizes[0]}-${numericSizes[numericSizes.length - 1]}`;
      const derivedDirect = countryTemplates.find(
        (t) => t.sizeSegment === derivedSegment,
      );
      if (derivedDirect) return derivedDirect;

      const derivedOnPlate = countryTemplates.find((t) =>
        t.onPlateSegments.includes(derivedSegment),
      );
      if (derivedOnPlate) return derivedOnPlate;

      // 3.1 子集码段包含匹配：若所有实际尺码均包含在某启用模板的有效权重尺码中，选取尺码跨度最接近的模板
      const normalizedActualSizes = numericSizes.map((n) => String(n));
      const subsetMatch = findBestSubsetTemplate(countryTemplates, normalizedActualSizes);
      if (subsetMatch) {
        return subsetMatch;
      }
    }
  }

  // 3.2 若仅传入了码段范围（如 "30-35"）且未传 actualSizes，展开码段尝试子集匹配
  if (targetSegment && (!actualSizes || actualSizes.length === 0)) {
    const segMatch = /^(\d{2})\s*[-~]\s*(\d{2})$/.exec(targetSegment);
    if (segMatch) {
      const startSz = parseInt(segMatch[1], 10);
      const endSz = parseInt(segMatch[2], 10);
      if (startSz <= endSz && endSz - startSz <= 15) {
        const expandedSizes: string[] = [];
        for (let s = startSz; s <= endSz; s++) expandedSizes.push(String(s));
        const subsetMatch = findBestSubsetTemplate(countryTemplates, expandedSizes);
        if (subsetMatch) {
          return subsetMatch;
        }
      }
    }
  }

  // 4. 若目标仍为无指定，但在该国大类下仅有 1 个模板，返回该模板
  if (!targetSegment && !actualSizes?.length && countryTemplates.length === 1) {
    return countryTemplates[0];
  }

  return null;
}

/**
 * 核心尺码归一算法：
 * 1. 模板停用或无法匹配时，返回 REVIEW_REQUIRED 并暂停分配；
 * 2. 提取可用尺码的点值权重；
 * 3. 淘汰码/零权重码不分配；
 * 4. 中间码或边缘码剔除后，按剩余可用码的权重归一；
 *    例如：20/30/50 剔除中码 30 后，两码分别为 20/70 ≈ 28.57% 与 50/70 ≈ 71.43%；
 * 5. 剩余有效权重为 0 时，返回 REVIEW_REQUIRED；
 * 6. 最终归一结果通过尾差调平至 1.0 (100.00%)。
 */
export function normalizeSizeWeights(
  availableSizes: readonly string[],
  template: SizeCurveTemplate | null | undefined,
): NormalizedSizeWeightResult {
  if (!template) {
    return {
      status: 'REVIEW_REQUIRED',
      reason: '未找到匹配的尺码曲线模板',
      weights: {},
    };
  }

  if (!template.isActive) {
    return {
      status: 'REVIEW_REQUIRED',
      reason: `尺码模板 [${template.id}] 已停用或待定 (${template.remark || '暂不使用'})`,
      weights: {},
      matchedTemplate: template,
    };
  }

  const rawWeights: Record<string, number> = {};
  let totalRemaining = 0;
  const sizeKeys = availableSizes.map(normalizeAllocationSizeLabel);
  const uniqueKeys = [...new Set(sizeKeys)];

  if (uniqueKeys.length !== new Set(availableSizes).size) {
    return { status: 'REVIEW_REQUIRED', reason: '多个尺码标签映射同一鞋码，需复核SKU', weights: {}, matchedTemplate: template };
  }
  const missingSizes = uniqueKeys.filter((size) => !Object.prototype.hasOwnProperty.call(template.weights, size));
  if (missingSizes.length) {
    return { status: 'REVIEW_REQUIRED', reason: `可用尺码缺少模板权重：${missingSizes.join('、')}（模板 ${template.id}，码段 ${template.sizeSegment}），需复核码段`, weights: {}, matchedTemplate: template };
  }

  for (const size of uniqueKeys) {
    const rawVal = template.weights[size] ?? 0;
    if (rawVal > 0) {
      rawWeights[size] = rawVal;
      totalRemaining += rawVal;
    } else {
      rawWeights[size] = 0;
    }
  }

  if (totalRemaining <= 0) {
    return {
      status: 'REVIEW_REQUIRED',
      reason: '剩余可用尺码在模板中权重合计为零',
      weights: rawWeights,
      matchedTemplate: template,
    };
  }

  // 执行归一化推导
  const normalized: Record<string, number> = {};
  const validSizes = Object.keys(rawWeights).filter((s) => rawWeights[s] > 0);

  let accumulated = 0;
  for (let i = 0; i < validSizes.length; i++) {
    const size = validSizes[i];
    if (i === validSizes.length - 1) {
      // 最后一个有效码吸收尾差，保证总和精确为 1.0000
      const lastWeight = Number((1.0 - accumulated).toFixed(4));
      normalized[size] = Math.max(0, lastWeight);
    } else {
      const share = Number((rawWeights[size] / totalRemaining).toFixed(4));
      normalized[size] = share;
      accumulated += share;
    }
  }

  // 权重为 0 的尺码保持 0
  for (const size of uniqueKeys) {
    if (normalized[size] === undefined) {
      normalized[size] = 0;
    }
  }

  return {
    status: 'SUCCESS',
    weights: Object.fromEntries(availableSizes.map((size, index) => [size, normalized[sizeKeys[index]]])),
    matchedTemplate: template,
  };
}

/**
 * 款色层 SKU 生效比例推导器：
 * SKU 生效比例 = 颜色确认比例 × 色内尺码归一比例
 *
 * 严格保障：
 * - 颜色确认 0 或淘汰色：全部 SKU 恒为 0；
 * - 单个 SKU 淘汰：该 SKU 比例为 0，不参与尺码归一分配；
 * - 尺码停用或无权重：标记 review_required，比例为 0；
 * - 均码/非鞋类单尺码商品无鞋码曲线模板时，该尺码直接承接颜色比例；
 * - 精确按尺码键映射，杜绝数组索引错位。
 */
export function deriveSkuAllocations(
  skus: readonly SkuAllocationInput[],
  confirmedColorRatio: number | null | undefined,
  template: SizeCurveTemplate | null | undefined,
  isColorObsolete = false,
): SkuAllocationOutput[] {
  if (!skus || skus.length === 0) return [];

  // 1. 若颜色淘汰，所有 SKU 恒为 0
  if (isColorObsolete) {
    return skus.map((s) => ({
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: 0,
      sizeRatio: 0,
      skuRatio: 0,
      status: 'obsolete',
      reviewReason: '颜色定位为淘汰',
      matchedTemplateId: template?.id,
    }));
  }

  // 2. 颜色确认值为明确 0
  if (confirmedColorRatio === 0) {
    return skus.map((s) => ({
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: 0,
      sizeRatio: 0,
      skuRatio: 0,
      status: s.isObsolete ? 'obsolete' : 'zero_weight',
      reviewReason: s.isObsolete ? 'SKU 定位为淘汰' : '颜色确认比例为 0.00%',
      matchedTemplateId: template?.id,
    }));
  }

  // 3. 颜色确认值为空（未确认）
  if (confirmedColorRatio === null || confirmedColorRatio === undefined) {
    return skus.map((s) => ({
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: 0,
      sizeRatio: 0,
      skuRatio: 0,
      status: s.isObsolete ? 'obsolete' : 'review_required',
      reviewReason: s.isObsolete ? 'SKU 定位为淘汰' : '颜色确认比例缺失，暂停自动分配',
      matchedTemplateId: template?.id,
    }));
  }

  // 4. 筛选可用（非淘汰）SKU 与尺码集合
  const availableSkus = skus.filter((s) => !s.isObsolete);
  const availableSizes = Array.from(new Set(availableSkus.map((s) => s.size)));

  if (availableSizes.length === 0) {
    return skus.map((s) => ({
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: confirmedColorRatio,
      sizeRatio: 0,
      skuRatio: 0,
      status: 'obsolete',
      reviewReason: '色内所有 SKU 均已淘汰',
      matchedTemplateId: template?.id,
    }));
  }

  // 5. 均码/非鞋类单尺码商品（袜子、鞋套、配件、赠品等）不适用鞋码曲线：
  //    唯一在售尺码承接全部颜色比例，不因缺少鞋类曲线模板而整体归零。
  if (!template && availableSkus.length === 1 && canAllocateWithoutSizeCurve(availableSkus[0])) {
    return skus.map((s) => ({
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: confirmedColorRatio,
      sizeRatio: s.isObsolete ? 0 : 1,
      skuRatio: s.isObsolete ? 0 : confirmedColorRatio,
      status: s.isObsolete ? 'obsolete' : 'normal',
      reviewReason: s.isObsolete ? 'SKU 定位为淘汰' : undefined,
      matchedTemplateId: undefined,
    }));
  }

  // 6. 尺码归一化计算
  const normResult = normalizeSizeWeights(availableSizes, template);

  if (normResult.status === 'REVIEW_REQUIRED') {
    return skus.map((s) => ({
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: confirmedColorRatio,
      sizeRatio: 0,
      skuRatio: 0,
      status: s.isObsolete ? 'obsolete' : 'review_required',
      reviewReason: s.isObsolete ? 'SKU 定位为淘汰' : normResult.reason,
      matchedTemplateId: template?.id,
    }));
  }

  // 7. 按尺码映射输出
  return skus.map((s) => {
    if (s.isObsolete) {
      return {
        sku: s.sku,
        spu: s.spu,
        color: s.color,
        size: s.size,
        country: s.country,
        colorRatio: confirmedColorRatio,
        sizeRatio: 0,
        skuRatio: 0,
        status: 'obsolete',
        reviewReason: 'SKU 定位为淘汰',
        matchedTemplateId: template?.id,
      };
    }

    const sizeRatio = normResult.weights[s.size] ?? 0;
    const skuRatio = Number((confirmedColorRatio * sizeRatio).toFixed(6));

    return {
      sku: s.sku,
      spu: s.spu,
      color: s.color,
      size: s.size,
      country: s.country,
      colorRatio: confirmedColorRatio,
      sizeRatio,
      skuRatio,
      status: sizeRatio > 0 ? 'normal' : 'zero_weight',
      reviewReason: sizeRatio === 0 ? '尺码在曲线模板中权重为零' : undefined,
      matchedTemplateId: template?.id,
    };
  });
}

function canAllocateWithoutSizeCurve(sku: SkuAllocationInput): boolean {
  const category = sku.category?.trim() || '';
  if (/袜|鞋套|配件|赠品|礼品/.test(category)) return true;
  // 非鞋饰品类目（配饰/饰品/挂件/挂饰）不适用鞋码曲线；含“鞋”的包袋/鞋配类目仍按鞋类处理。
  if (/配饰|饰品|挂件|挂饰/.test(category) && !/鞋|footwear|shoe/i.test(category)) return true;
  if (/鞋|footwear|shoe/i.test(category)) return false;
  return /^(F|FREE|ONE SIZE|均码)$/i.test(sku.size.trim());
}

/**
 * 跨批次近 30 天销量变化率对比与打标（Q3 规则）：
 * - 国家×款色近 30 天销量，与上次成功销量数据批次比较；
 * - 当基线为正时：changeRatio = (本次 - 上次) / 上次；
 * - 严格超过 ±20%（即 > 0.20 或 < -0.20）时标记为 significant_change (isFlagged: true)；
 * - 基线缺失、0 -> 正数单独标示，不能伪造百分比；
 * - 重复销量批次、配置保存不推进基线。
 */
export function compareSalesBatchVariations(
  currentSales: number,
  baselineSales: number | null | undefined,
): SalesBatchVariationResult {
  const current = Math.max(0, Number(currentSales || 0));

  if (baselineSales === null || baselineSales === undefined) {
    return {
      currentSales: current,
      baselineSales: null,
      changeRatio: null,
      isFlagged: false,
      status: 'missing_baseline',
      description: '缺少历史成功批次销量基线',
    };
  }

  const baseline = Math.max(0, Number(baselineSales));

  if (baseline === 0) {
    if (current > 0) {
      return {
        currentSales: current,
        baselineSales: 0,
        changeRatio: null,
        isFlagged: true,
        status: 'new_from_zero',
        description: `销量由 0 增长至 ${current}（新起量，不伪造百分比）`,
      };
    }
    return {
      currentSales: 0,
      baselineSales: 0,
      changeRatio: 0,
      isFlagged: false,
      status: 'both_zero',
      description: '当前批次与基线批次销量均为 0',
    };
  }

  const ratio = (current - baseline) / baseline;
  const isFlagged = ratio > 0.2 || ratio < -0.2; // 严格超过 ±20%

  return {
    currentSales: current,
    baselineSales: baseline,
    changeRatio: Number(ratio.toFixed(4)),
    isFlagged,
    status: isFlagged ? 'significant_change' : 'normal',
    description: isFlagged
      ? `销量变动率 ${(ratio * 100).toFixed(1)}% 严格超过 ±20% 阈值`
      : `销量变动率 ${(ratio * 100).toFixed(1)}% 处于正常区间`,
  };
}

/**
 * 校验是否为每月 5 日或 20 日（颜色复核提醒日期）
 */
export function isColorReviewDay(dateStrOrDate: string | Date): boolean {
  const d =
    typeof dateStrOrDate === 'string' ? new Date(dateStrOrDate) : dateStrOrDate;
  if (isNaN(d.getTime())) return false;
  const day = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', day: '2-digit' }).format(d));
  return day === 5 || day === 20;
}

// ---------------------------------------------------------------------------
// P0 契约扩展：宽表颜色确认展开、定位分类、销量建议与分配决策
//
// 单位与空值约定（P1/P2/P4 共用）：
// 1. 所有比例一律为 0 ~ 1 小数；对外序列化与页面展示保留 4 位小数（0.0001）；
// 2. null 表示未确认或缺失，0 表示明确为 0，两者不得互相转换或以旧销量兜底；
//    比例内部精度为 6 位小数（0.000001），跨层传输与页面展示统一按 4 位小数（0.0001）序列化；
// 3. 定位先于确认值判断：淘汰为 0；无定位单列，不冒充保留色缺值；新品单列待确认。
// ---------------------------------------------------------------------------

/** 颜色确认值的镜像/落库同步状态 */
export type ColorRatioSyncStatus =
  | 'base_saved'
  | 'synced' | 'pending_mirror' | 'sync_incomplete' | 'conflict' | 'local_only';

/** 颜色定位分类（款定位与精确 SKU 定位合并后的结果） */
export type ColorPositioningStatus =
  'retained' | 'eliminated' | 'not_found' | 'new_product' | 'gift' | 'unknown';

/** 数字型确认值的单位语义 */
export type ColorRatioNumericUnit = 'ratio' | 'percent';

/** 单个确认值的解析结果，rawText 保留原始证据 */
export interface ColorRatioParseResult {
  ratio: number | null;
  rawText: string | null;
  status: 'ok' | 'blank' | 'invalid';
  reason?: string;
}

/** 视为未确认的占位文本，一律解析为 null，不解析为 0 */
const COLOR_RATIO_BLANK_TOKENS: readonly string[] = [
  '-',
  '--',
  '/',
  '无',
  '未填',
  '未确认',
  '未维护',
  '暂无',
  'null',
  'undefined',
  'n/a',
  'na',
];

const COLOR_RATIO_SYNC_STATUSES: readonly ColorRatioSyncStatus[] = [
  'base_saved',
  'synced',
  'pending_mirror',
  'sync_incomplete',
  'conflict',
  'local_only',
];

const COLOR_POSITIONING_STATUSES: readonly ColorPositioningStatus[] = [
  'retained',
  'eliminated',
  'not_found',
  'new_product',
  'gift',
  'unknown',
];

/**
 * 定位关键词表；淘汰优先判定，'不返单' 命中淘汰而非保留。
 * '停售' 是商品状态（表格里的「商品状态」列），不是款式/产品定位，严禁并入淘汰：
 * 停售色只是停止销售，经营分级仍可能是 T0/T1/T2，混入淘汰会把整款错判为已淘汰。
 */
const COLOR_POSITIONING_RULES: readonly {
  status: ColorPositioningStatus;
  keywords: readonly string[];
}[] = [
  { status: 'eliminated', keywords: ['淘汰', '不返单'] },
  { status: 'new_product', keywords: ['新品', '新款', '新上市', '新开发'] },
  { status: 'gift', keywords: ['赠品', '赠送', '礼品', '样品'] },
  { status: 'retained', keywords: ['保留', '返单'] },
];

/** 明确表示“无定位”的文本，归入 not_found 而不是待复核 */
const COLOR_POSITIONING_BLANK_TOKENS: readonly string[] = [
  '无',
  '未标注',
  '未找到',
  '无定位',
  '未定义',
  '空',
  '暂无',
  '/',
  '-',
  '--',
];

/** 模板备注命中即视为停用（与 31 条初始导入口径一致） */
const SIZE_TEMPLATE_INACTIVE_REMARK_PATTERN = /待定|暂不使用|停用/;

/**
 * 解析单个颜色确认值。
 * - null / undefined / 空串 / 占位符 -> ratio: null, status: 'blank'（未确认）
 * - 数字默认按 0 ~ 1 小数解释（云表四国确认列实测为 0 ~ 1）；numericUnit 传 'percent' 时按百分数除以 100
 * - 文本以 % 结尾时一律按百分数解释，例如 '44.44%' -> 0.4444（换算后按 6 位小数收敛尾差）
 * - 超出 0 ~ 1 或无法解析 -> ratio: null, status: 'invalid'，由调用方标记待复核，不静默补 0
 */
export function parseColorRatioValue(
  raw: unknown,
  numericUnit: ColorRatioNumericUnit = 'ratio',
): ColorRatioParseResult {
  if (raw === null || raw === undefined) {
    return { ratio: null, rawText: null, status: 'blank' };
  }
  if (typeof raw === 'boolean') {
    return {
      ratio: null,
      rawText: String(raw),
      status: 'invalid',
      reason: '布尔值不是有效的确认比例',
    };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return {
        ratio: null,
        rawText: String(raw),
        status: 'invalid',
        reason: `确认比例不是有效数字: ${raw}`,
      };
    }
    return scaleColorRatio(raw, numericUnit, String(raw));
  }
  const text = String(raw).trim();
  if (text === '' || COLOR_RATIO_BLANK_TOKENS.includes(text.toLowerCase())) {
    return { ratio: null, rawText: text || null, status: 'blank' };
  }
  const isPercentText = /[%％]\s*$/.test(text);
  const numeric = Number(text.replace(/[%％,，\s]/g, ''));
  if (!Number.isFinite(numeric)) {
    return {
      ratio: null,
      rawText: text,
      status: 'invalid',
      reason: `无法解析确认比例文本: ${text}`,
    };
  }
  return scaleColorRatio(
    numeric,
    isPercentText ? 'percent' : numericUnit,
    text,
  );
}

function scaleColorRatio(
  value: number,
  unit: ColorRatioNumericUnit,
  rawText: string,
): ColorRatioParseResult {
  const ratio = unit === 'percent' ? value / 100 : value;
  if (ratio < 0 || ratio > 1) {
    return {
      ratio: null,
      rawText,
      status: 'invalid',
      reason: `确认比例 ${rawText} 超出 0 ~ 1 允许范围`,
    };
  }
  // 消除百分数换算的二进制尾差，内部精度固定 6 位小数（对外展示与序列化保留 4 位）
  return { ratio: Number(ratio.toFixed(6)), rawText, status: 'ok' };
}

/** 宽表一行款色中的单国确认列映射 */
export interface WideColorRatioColumnMapping {
  /** 国家名或别名，输出前经 normalizeCountryName 标准化 */
  country: string;
  /** 确认比例字段名 */
  ratioField: string;
  /** 备注字段名（可选） */
  noteField?: string;
  /** 复核状态字段名（可选） */
  reviewStatusField?: string;
}

/** 宽表展开选项；columns 缺省时使用四国镜像列 */
export interface WideColorRatioExpandOptions {
  columns?: readonly WideColorRatioColumnMapping[];
  spuField?: string;
  colorField?: string;
  recordIdField?: string;
  versionField?: string;
  sourceRevision?: number;
  numericUnit?: ColorRatioNumericUnit;
  /** 空确认值的复核状态文案，默认 '未确认' */
  blankReviewStatus?: string;
}

/** 计划中的四国镜像列（P1 平台字段映射；越南列保留历史，不进入生效映射） */
export const MIRROR_COLOR_RATIO_COLUMNS: readonly WideColorRatioColumnMapping[] =
  [
    { country: '印度尼西亚', ratioField: 'indonesia_confirmed_ratio' },
    { country: '泰国', ratioField: 'thai_confirmed_ratio' },
    { country: '菲律宾', ratioField: 'philippine_confirmed_ratio' },
    { country: '马来西亚', ratioField: 'malay_confirmed_ratio' },
  ];

/**
 * 将 Base/镜像宽表的一行“款色 × 多国确认列”展开为国家 × 款色记录。
 * - 每个国家一条记录，null 与 0 严格区分；
 * - 款号或颜色为空时返回空数组（不臆造身份）；
 * - 非法格式写入 reviewStatus='确认值格式异常'，空确认写入 blankReviewStatus，两者都保留 rawText；
 * - 越南等未列入 columns 的列不参与展开。
 */
export function expandWideColorRatioRow(
  row: Record<string, unknown> | null | undefined,
  options: WideColorRatioExpandOptions = {},
): ConfirmedColorRatioRecord[] {
  if (!row) return [];

  const columns = options.columns ?? MIRROR_COLOR_RATIO_COLUMNS;
  const spu = readRowText(
    row,
    options.spuField ? [options.spuField] : ['spu', 'SPU'],
  );
  const color = readRowText(
    row,
    options.colorField ? [options.colorField] : ['color', '颜色'],
  );
  if (!spu || !color) return [];

  const baseRecordId =
    readRowText(
      row,
      options.recordIdField
        ? [options.recordIdField]
        : ['record_id', 'baseRecordId'],
    ) ?? undefined;
  const versionRaw = options.versionField
    ? row[options.versionField]
    : row.version;
  const version =
    typeof versionRaw === 'number' && Number.isFinite(versionRaw)
      ? versionRaw
      : undefined;
  const syncStatusRaw = row.sync_status;
  const syncStatus =
    typeof syncStatusRaw === 'string' &&
    COLOR_RATIO_SYNC_STATUSES.includes(syncStatusRaw as ColorRatioSyncStatus)
      ? (syncStatusRaw as ColorRatioSyncStatus)
      : undefined;
  const positioning = resolveRowPositioning(row);
  const sales30d = readRowNumber(row, 'sales30d');
  const sales90d = readRowNumber(row, 'sales90d');
  const suggestedRatio90d = readRowNumber(row, 'suggestedRatio90d');

  return columns.map((column) => {
    const parsed = parseColorRatioValue(
      row[column.ratioField],
      options.numericUnit ?? 'ratio',
    );
    const noteText = column.noteField
      ? readRowText(row, [column.noteField])
      : null;
    const explicitReviewStatus = column.reviewStatusField
      ? readRowText(row, [column.reviewStatusField])
      : null;
    const reviewStatus =
      explicitReviewStatus ??
      (parsed.status === 'invalid'
        ? '确认值格式异常'
        : parsed.status === 'blank'
          ? (options.blankReviewStatus ?? '未确认')
          : undefined);

    const record: ConfirmedColorRatioRecord = {
      country: normalizeCountryName(column.country),
      spu,
      color,
      confirmedRatio: parsed.ratio,
      suggestedRatio: null,
      sourceCell: baseRecordId
        ? `${baseRecordId}!${column.ratioField}`
        : column.ratioField,
      isObsolete: positioning === 'eliminated' ? true : undefined,
      rawText: parsed.rawText,
    };
    if (options.sourceRevision !== undefined)
      record.sourceRevision = options.sourceRevision;
    if (reviewStatus) record.reviewStatus = reviewStatus;
    if (noteText) record.notes = noteText;
    if (baseRecordId) record.baseRecordId = baseRecordId;
    if (version !== undefined) record.version = version;
    if (syncStatus) record.syncStatus = syncStatus;
    if (sales30d !== undefined) record.sales30d = sales30d;
    if (sales90d !== undefined) record.sales90d = sales90d;
    if (suggestedRatio90d !== undefined)
      record.suggestedRatio90d = suggestedRatio90d;
    if (positioning) record.positioning = positioning;
    return record;
  });
}

function readRowText(
  row: Record<string, unknown>,
  fields: readonly string[],
): string | null {
  for (const field of fields) {
    const value = row[field];
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text !== '') return text;
  }
  return null;
}

function readRowNumber(
  row: Record<string, unknown>,
  field: string,
): number | null | undefined {
  if (!(field in row)) return undefined;
  const value = row[field];
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function resolveRowPositioning(
  row: Record<string, unknown>,
): ColorPositioningStatus | undefined {
  const explicit = row.positioning;
  if (
    typeof explicit === 'string' &&
    COLOR_POSITIONING_STATUSES.includes(explicit as ColorPositioningStatus)
  ) {
    return explicit as ColorPositioningStatus;
  }
  const hasPositioningInput =
    'productPosition' in row ||
    'spuPosition' in row ||
    'isObsolete' in row ||
    'product_position' in row ||
    'spu_position' in row;
  if (!hasPositioningInput) return undefined;
  return classifyColorPositioning({
    productPosition: (row.productPosition ?? row.product_position ?? null) as
      string | null,
    spuPosition: (row.spuPosition ?? row.spu_position ?? null) as string | null,
    isObsolete: row.isObsolete === true || row.is_obsolete === true,
  }).status;
}

/** 定位分类入参：款定位、精确 SKU 定位与淘汰标记 */
export interface ColorPositioningInput {
  productPosition?: string | null;
  spuPosition?: string | null;
  isObsolete?: boolean;
}

/** 定位分类结果，source 标明结论来自哪一层 */
export interface ColorPositioningResult {
  status: ColorPositioningStatus;
  source: 'sku' | 'product' | 'obsolete_flag' | 'none';
  reason: string;
}

/** 仅解析单段定位文本；空文本或“无”类文本归入 not_found，无法识别归入 unknown */
export function parseColorPositioningText(
  text?: string | null,
): ColorPositioningStatus {
  const value = String(text ?? '').trim();
  if (value === '') return 'not_found';
  if (
    COLOR_POSITIONING_BLANK_TOKENS.includes(value) ||
    COLOR_POSITIONING_BLANK_TOKENS.includes(value.toLowerCase())
  ) {
    return 'not_found';
  }
  for (const rule of COLOR_POSITIONING_RULES) {
    if (rule.keywords.some((keyword) => value.includes(keyword)))
      return rule.status;
  }
  return 'unknown';
}

/**
 * 合并款定位与精确 SKU 定位：
 * - isObsolete 为真或任一层命中淘汰/不返单 -> eliminated（淘汰优先，避免误分配）；
 * - 否则精确 SKU 定位优先于款定位；
 * - 两层都未标注 -> not_found（无定位，不按保留色缺值处理）；
 * - 文本无法识别 -> unknown。
 */
export function classifyColorPositioning(
  input: ColorPositioningInput,
): ColorPositioningResult {
  if (input.isObsolete) {
    return {
      status: 'eliminated',
      source: 'obsolete_flag',
      reason: '淘汰标记为真',
    };
  }
  const skuStatus = parseColorPositioningText(input.spuPosition);
  const productStatus = parseColorPositioningText(input.productPosition);

  if (skuStatus === 'eliminated') {
    return {
      status: 'eliminated',
      source: 'sku',
      reason: `精确 SKU 定位为淘汰: ${input.spuPosition}`,
    };
  }
  if (productStatus === 'eliminated') {
    return {
      status: 'eliminated',
      source: 'product',
      reason: `款定位为淘汰: ${input.productPosition}`,
    };
  }
  if (skuStatus !== 'not_found' && skuStatus !== 'unknown') {
    return {
      status: skuStatus,
      source: 'sku',
      reason: `精确 SKU 定位: ${input.spuPosition}`,
    };
  }
  if (productStatus !== 'not_found' && productStatus !== 'unknown') {
    return {
      status: productStatus,
      source: 'product',
      reason: `款定位: ${input.productPosition}`,
    };
  }
  if (skuStatus === 'unknown' || productStatus === 'unknown') {
    return {
      status: 'unknown',
      source: skuStatus === 'unknown' ? 'sku' : 'product',
      reason: '定位文本无法识别',
    };
  }
  return {
    status: 'not_found',
    source: 'none',
    reason: '款与精确 SKU 均未标注定位',
  };
}

/** 是否参与颜色分配（仅保留色参与） */
export function isColorAllocationParticipant(
  status: ColorPositioningStatus,
): boolean {
  return status === 'retained';
}

/** 款色销量建议入参（国家 × 款号 × 颜色） */
export interface ColorSalesShareInput {
  country: string;
  spu: string;
  color: string;
  positioning?: ColorPositioningStatus | null;
  productPosition?: string | null;
  spuPosition?: string | null;
  isObsolete?: boolean;
  sales30d?: number | null;
  sales90d?: number | null;
}

/** 款色销量建议结果 */
export interface ColorSalesShareSuggestion {
  country: string;
  spu: string;
  color: string;
  positioning: ColorPositioningStatus;
  participates: boolean;
  /** 近 30 天保留色份额（主建议），0 ~ 1，保留 4 位小数 */
  suggestedRatio30d: number | null;
  /** 近 90 天保留色份额（参考），0 ~ 1，保留 4 位小数 */
  suggestedRatio90d: number | null;
  /** 同款同国保留色近 30 天总销量（分母） */
  groupSales30d: number;
  /** 同款同国保留色近 90 天总销量（参考分母） */
  groupSales90d: number;
  status:
    | 'suggested'
    | 'eliminated'
    | 'no_sales'
    | 'not_found'
    | 'new_product'
    | 'gift'
    | 'unknown';
  reviewRequired: boolean;
  reason: string;
}

/**
 * 计算国家 × 款号 × 颜色的销量份额建议：
 * - 仅保留色参与分母，30 天份额为主建议、90 天为参考；
 * - 淘汰建议 0；同款保留色无销量时不出建议（null），不均摊；
 * - 无定位、新品、赠品、无法识别分别给出显式状态，不自动补比例；
 * - 组内尾差调平，保留色份额合计精确为 1.0000。
 */
export function calculateColorSalesShareSuggestions(
  items: readonly ColorSalesShareInput[],
): ColorSalesShareSuggestion[] {
  const resolved = (items ?? []).map((item) => {
    const positioning =
      item.positioning ??
      classifyColorPositioning({
        productPosition: item.productPosition,
        spuPosition: item.spuPosition,
        isObsolete: item.isObsolete,
      }).status;
    return {
      item,
      positioning,
      participates: isColorAllocationParticipant(positioning),
    };
  });

  const groupSales = new Map<string, { sales30d: number; sales90d: number }>();
  for (const entry of resolved) {
    if (!entry.participates) continue;
    const key = `${normalizeCountryName(entry.item.country)}|${entry.item.spu}`;
    const bucket = groupSales.get(key) ?? { sales30d: 0, sales90d: 0 };
    bucket.sales30d += toNonNegativeNumber(entry.item.sales30d);
    bucket.sales90d += toNonNegativeNumber(entry.item.sales90d);
    groupSales.set(key, bucket);
  }

  const suggested30d = new Map<string, number | null>();
  const suggested90d = new Map<string, number | null>();
  for (const [key, bucket] of groupSales) {
    const participants = resolved.filter(
      (entry) =>
        entry.participates &&
        `${normalizeCountryName(entry.item.country)}|${entry.item.spu}` === key,
    );
    const s30 = distributeShare(
      participants.map((entry) => toNonNegativeNumber(entry.item.sales30d)),
      bucket.sales30d,
    );
    const s90 = distributeShare(
      participants.map((entry) => toNonNegativeNumber(entry.item.sales90d)),
      bucket.sales90d,
    );
    participants.forEach((entry, index) => {
      const id = salesShareItemKey(entry.item);
      suggested30d.set(id, s30[index]);
      suggested90d.set(id, s90[index]);
    });
  }

  return resolved.map((entry) => {
    const key = salesShareItemKey(entry.item);
    const groupKey = `${normalizeCountryName(entry.item.country)}|${entry.item.spu}`;
    const bucket = groupSales.get(groupKey) ?? { sales30d: 0, sales90d: 0 };
    const base = {
      country: normalizeCountryName(entry.item.country),
      spu: entry.item.spu,
      color: entry.item.color,
      positioning: entry.positioning,
      participates: entry.participates,
      groupSales30d: Number(bucket.sales30d.toFixed(4)),
      groupSales90d: Number(bucket.sales90d.toFixed(4)),
    };

    if (entry.positioning === 'eliminated') {
      return {
        ...base,
        suggestedRatio30d: 0,
        suggestedRatio90d: 0,
        status: 'eliminated' as const,
        reviewRequired: false,
        reason: '定位为淘汰或不返单，建议 0',
      };
    }
    if (entry.positioning === 'not_found') {
      return {
        ...base,
        suggestedRatio30d: null,
        suggestedRatio90d: null,
        status: 'not_found' as const,
        reviewRequired: false,
        reason: '未找到定位，不按保留色缺值处理，也不出建议',
      };
    }
    if (entry.positioning === 'new_product') {
      return {
        ...base,
        suggestedRatio30d: null,
        suggestedRatio90d: null,
        status: 'new_product' as const,
        reviewRequired: true,
        reason: '新品待确认，不自动补比例',
      };
    }
    if (entry.positioning === 'gift') {
      return {
        ...base,
        suggestedRatio30d: null,
        suggestedRatio90d: null,
        status: 'gift' as const,
        reviewRequired: false,
        reason: '赠品不参与颜色份额分配',
      };
    }
    if (entry.positioning === 'unknown') {
      return {
        ...base,
        suggestedRatio30d: null,
        suggestedRatio90d: null,
        status: 'unknown' as const,
        reviewRequired: true,
        reason: '定位文本无法识别，需人工确认',
      };
    }
    if (bucket.sales30d <= 0) {
      return {
        ...base,
        suggestedRatio30d: null,
        suggestedRatio90d: null,
        status: 'no_sales' as const,
        reviewRequired: false,
        reason: '同款保留色近 30 天无销量，不出建议也不均摊',
      };
    }
    return {
      ...base,
      suggestedRatio30d: suggested30d.get(key) ?? null,
      suggestedRatio90d:
        bucket.sales90d > 0 ? (suggested90d.get(key) ?? null) : null,
      status: 'suggested' as const,
      reviewRequired: false,
      reason: '近 30 天保留色份额建议，人工确认后生效',
    };
  });
}

function toNonNegativeNumber(value: number | null | undefined): number {
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

/** 组内尾差调平：最后一个参与者吸收尾差，保证合计精确为 1 */
function distributeShare(
  sales: readonly number[],
  total: number,
): (number | null)[] {
  if (total <= 0) return sales.map(() => null);
  const shares: (number | null)[] = [];
  let accumulated = 0;
  sales.forEach((value, index) => {
    if (index === sales.length - 1) {
      shares.push(Math.max(0, Number((1 - accumulated).toFixed(4))));
      return;
    }
    const share = Number((value / total).toFixed(4));
    shares.push(share);
    accumulated += share;
  });
  return shares;
}

function salesShareItemKey(item: {
  country: string;
  spu: string;
  color: string;
}): string {
  return `${normalizeCountryName(item.country)}|${item.spu}|${item.color}`;
}

/** 颜色分配决策入参 */
export interface ColorAllocationDecisionInput {
  country: string;
  spu: string;
  color: string;
  /** 生效的确认比例；null 表示未确认，0 表示明确为 0 */
  confirmedRatio?: number | null;
  positioning?: ColorPositioningStatus | null;
  productPosition?: string | null;
  spuPosition?: string | null;
  isObsolete?: boolean;
}

/** 颜色分配决策结果 */
export interface ColorAllocationDecisionResult {
  country: string;
  spu: string;
  color: string;
  positioning: ColorPositioningStatus;
  status:
    | 'allocate'
    | 'zero_confirmed'
    | 'eliminated'
    | 'review_required'
    | 'not_found'
    | 'new_product_pending'
    | 'gift_excluded'
    | 'unknown_positioning';
  effectiveRatio: number | null;
  reviewRequired: boolean;
  reviewStatus?: string;
  reason: string;
}

/**
 * 合成颜色分配决策：
 * - 淘汰/不返单 -> 0，不需要复核；
 * - 明确 0 保持 0（zero_confirmed），不当作缺值；
 * - 保留色确认值缺失 -> review_required 并暂停自动分配，不落旧 SKU 销量兜底；
 * - 无定位、新品、赠品、无法识别分别显式返回，不冒充保留色缺值。
 */
export function evaluateColorAllocationDecision(
  input: ColorAllocationDecisionInput,
): ColorAllocationDecisionResult {
  const positioning =
    input.positioning ??
    classifyColorPositioning({
      productPosition: input.productPosition,
      spuPosition: input.spuPosition,
      isObsolete: input.isObsolete,
    }).status;

  const base = {
    country: normalizeCountryName(input.country),
    spu: input.spu,
    color: input.color,
    positioning,
  };

  if (positioning === 'eliminated') {
    return {
      ...base,
      status: 'eliminated',
      effectiveRatio: 0,
      reviewRequired: false,
      reason: '定位为淘汰或不返单，比例恒为 0',
    };
  }
  if (positioning === 'not_found') {
    return {
      ...base,
      status: 'not_found',
      effectiveRatio: null,
      reviewRequired: false,
      reason: '未找到定位，单列为无，不按保留色缺值处理',
    };
  }
  if (positioning === 'new_product') {
    return {
      ...base,
      status: 'new_product_pending',
      effectiveRatio: null,
      reviewRequired: true,
      reviewStatus: '新品待确认',
      reason: '新品待确认，不自动补比例',
    };
  }
  if (positioning === 'gift') {
    return {
      ...base,
      status: 'gift_excluded',
      effectiveRatio: null,
      reviewRequired: false,
      reason: '赠品不参与分配',
    };
  }
  if (positioning === 'unknown') {
    return {
      ...base,
      status: 'unknown_positioning',
      effectiveRatio: null,
      reviewRequired: true,
      reviewStatus: '定位待复核',
      reason: '定位文本无法识别，需人工确认后再分配',
    };
  }

  const ratio = input.confirmedRatio;
  if (ratio === null || ratio === undefined) {
    return {
      ...base,
      status: 'review_required',
      effectiveRatio: null,
      reviewRequired: true,
      reviewStatus: '保留色确认值缺失',
      reason: '保留色确认比例缺失，暂停自动分配，不使用旧 SKU 销量兜底',
    };
  }
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
    return {
      ...base,
      status: 'review_required',
      effectiveRatio: null,
      reviewRequired: true,
      reviewStatus: '确认值超出范围',
      reason: `确认比例 ${ratio} 超出 0 ~ 1 允许范围，暂停自动分配`,
    };
  }
  if (ratio === 0) {
    return {
      ...base,
      status: 'zero_confirmed',
      effectiveRatio: 0,
      reviewRequired: false,
      reason: '确认比例明确为 0，保持 0',
    };
  }
  return {
    ...base,
    status: 'allocate',
    effectiveRatio: ratio,
    reviewRequired: false,
    reason: '保留色确认值有效，按确认比例分配',
  };
}

/** 模板对账入参：id 与 isActive 可选，缺省时按备注推导停用 */
export interface SizeCurveTemplateSnapshot {
  id?: string;
  country: string;
  category: string;
  sizeSegment: string;
  onPlateSegments?: readonly string[];
  sourceCategory?: string;
  fetchMethod?: string;
  supplementarySize?: string;
  remark?: string;
  weights?: Record<string, number>;
  totalWeight?: number;
  isActive?: boolean;
}

export type SizeCurveDiffKind =
  'weight' | 'mapping' | 'note_or_source' | 'total_weight' | 'is_active';

/** 单条差异明细，codeValue 为现有常量、authorityValue 为权威源 */
export interface SizeCurveReconcileDiff {
  id?: string;
  country: string;
  category: string;
  sizeSegment: string;
  kind: SizeCurveDiffKind;
  field: string;
  codeValue: string | number | boolean | null;
  authorityValue: string | number | boolean | null;
}

/** 对账统计，字段名与 OMP 执行检查报告保持一致 */
export interface SizeCurveReconcileResult {
  diffs: SizeCurveReconcileDiff[];
  missingInCode: string[];
  extraInCode: string[];
  stats: {
    templatesWithAnyDiff: number;
    templatesWithWeightDiff: number;
    numericWeightDiffCount: number;
    mappingDiffCount: number;
    noteOrSourceDiffCount: number;
    totalWeightDiffCount: number;
    isActiveDiffCount: number;
    totalDiffCount: number;
  };
}

/**
 * 31 条尺码曲线模板逐字段对账（身份 = 国家 + 大类 + 码段）：
 * 比对在盘码段映射、来源大类、取用方式、补码、备注、逐码权重、合计与启用状态。
 * 用于固定夹具回归与首次导入校验，不依赖运行时数据。
 */
export function reconcileSizeCurveTemplates(
  authority: readonly SizeCurveTemplateSnapshot[],
  code: readonly SizeCurveTemplateSnapshot[],
): SizeCurveReconcileResult {
  const diffs: SizeCurveReconcileDiff[] = [];
  const missingInCode: string[] = [];
  const extraInCode: string[] = [];
  let templatesWithAnyDiff = 0;
  let templatesWithWeightDiff = 0;
  let numericWeightDiffCount = 0;
  let mappingDiffCount = 0;
  let noteOrSourceDiffCount = 0;
  let totalWeightDiffCount = 0;
  let isActiveDiffCount = 0;
  const matched = new Set<string>();

  for (const codeTemplate of code ?? []) {
    const identity = sizeCurveIdentity(codeTemplate);
    const authorityTemplate = (authority ?? []).find(
      (row) => sizeCurveIdentity(row) === identity,
    );
    if (!authorityTemplate) {
      extraInCode.push(identity);
      continue;
    }
    matched.add(identity);

    const before = diffs.length;
    const sizes = new Set<string>([
      ...Object.keys(codeTemplate.weights ?? {}),
      ...Object.keys(authorityTemplate.weights ?? {}),
    ]);
    let weightDiffs = 0;
    for (const size of Array.from(sizes).sort(
      (a, b) => Number(a) - Number(b),
    )) {
      const codeValue = Number(codeTemplate.weights?.[size] ?? 0);
      const authorityValue = Number(authorityTemplate.weights?.[size] ?? 0);
      if (codeValue === authorityValue) continue;
      weightDiffs += 1;
      numericWeightDiffCount += 1;
      diffs.push({
        id: codeTemplate.id,
        country: codeTemplate.country,
        category: codeTemplate.category,
        sizeSegment: codeTemplate.sizeSegment,
        kind: 'weight',
        field: size,
        codeValue,
        authorityValue,
      });
    }

    if (
      joinSegments(codeTemplate.onPlateSegments) !==
      joinSegments(authorityTemplate.onPlateSegments)
    ) {
      mappingDiffCount += 1;
      diffs.push({
        id: codeTemplate.id,
        country: codeTemplate.country,
        category: codeTemplate.category,
        sizeSegment: codeTemplate.sizeSegment,
        kind: 'mapping',
        field: 'onPlateSegments',
        codeValue: joinSegments(codeTemplate.onPlateSegments),
        authorityValue: joinSegments(authorityTemplate.onPlateSegments),
      });
    }

    for (const field of [
      'sourceCategory',
      'fetchMethod',
      'supplementarySize',
      'remark',
    ] as const) {
      const codeValue = String(codeTemplate[field] ?? '');
      const authorityValue = String(authorityTemplate[field] ?? '');
      if (codeValue === authorityValue) continue;
      noteOrSourceDiffCount += 1;
      diffs.push({
        id: codeTemplate.id,
        country: codeTemplate.country,
        category: codeTemplate.category,
        sizeSegment: codeTemplate.sizeSegment,
        kind: 'note_or_source',
        field,
        codeValue,
        authorityValue,
      });
    }

    const codeTotal = Number(codeTemplate.totalWeight ?? 0);
    const authorityTotal = Number(authorityTemplate.totalWeight ?? 0);
    if (codeTotal !== authorityTotal) {
      totalWeightDiffCount += 1;
      diffs.push({
        id: codeTemplate.id,
        country: codeTemplate.country,
        category: codeTemplate.category,
        sizeSegment: codeTemplate.sizeSegment,
        kind: 'total_weight',
        field: 'totalWeight',
        codeValue: codeTotal,
        authorityValue: authorityTotal,
      });
    }

    const codeActive = isSizeCurveSnapshotActive(codeTemplate);
    const authorityActive = isSizeCurveSnapshotActive(authorityTemplate);
    if (codeActive !== authorityActive) {
      isActiveDiffCount += 1;
      diffs.push({
        id: codeTemplate.id,
        country: codeTemplate.country,
        category: codeTemplate.category,
        sizeSegment: codeTemplate.sizeSegment,
        kind: 'is_active',
        field: 'isActive',
        codeValue: codeActive,
        authorityValue: authorityActive,
      });
    }

    if (diffs.length > before) {
      templatesWithAnyDiff += 1;
      if (weightDiffs > 0) templatesWithWeightDiff += 1;
    }
  }

  for (const authorityTemplate of authority ?? []) {
    const identity = sizeCurveIdentity(authorityTemplate);
    if (!matched.has(identity)) missingInCode.push(identity);
  }

  return {
    diffs,
    missingInCode,
    extraInCode,
    stats: {
      templatesWithAnyDiff,
      templatesWithWeightDiff,
      numericWeightDiffCount,
      mappingDiffCount,
      noteOrSourceDiffCount,
      totalWeightDiffCount,
      isActiveDiffCount,
      totalDiffCount:
        numericWeightDiffCount +
        mappingDiffCount +
        noteOrSourceDiffCount +
        totalWeightDiffCount +
        isActiveDiffCount,
    },
  };
}

function sizeCurveIdentity(template: SizeCurveTemplateSnapshot): string {
  return `${normalizeCountryName(template.country)}|${normalizeCategoryName(template.category)}|${String(
    template.sizeSegment ?? '',
  ).trim()}`;
}

function joinSegments(segments?: readonly string[]): string {
  return (segments ?? []).map((segment) => String(segment).trim()).join('/');
}

function isSizeCurveSnapshotActive(
  template: SizeCurveTemplateSnapshot,
): boolean {
  if (typeof template.isActive === 'boolean') return template.isActive;
  return !SIZE_TEMPLATE_INACTIVE_REMARK_PATTERN.test(template.remark ?? '');
}
