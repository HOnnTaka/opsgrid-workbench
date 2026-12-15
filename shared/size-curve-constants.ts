import type { DecisionCountryName } from './daily-inventory-v2';

export type SizeCategoryType = '女鞋' | '男鞋' | '童鞋' | '通用';

export interface CountrySizeCurvePreset {
  id: string;
  name: string;
  country: DecisionCountryName;
  category: SizeCategoryType;
  isOfficial?: boolean;
  isOfficial817?: boolean;
  isModified?: boolean;
  isDefault?: boolean;
  ratios: Record<string, number>; // sizeName -> ratio (0.0 ~ 1.0)
  version?: number;
  baseRecordId?: string | null;
  recordId?: string | null;
  contentFingerprint?: string;
  updatedBy?: string | null;
  updatedAt?: string;
  sizeSegment?: string;
  onPlateSegments?: string[];
  isActive?: boolean;
  sourceRevision?: number;
  initialRatios?: Record<string, number>;
  kind?: 'segment' | 'legacy';
}

/**
 * 8.17 官方出厂标准尺码曲线
 * 男女鞋比例严格隔离；每个国家每种品类下具有唯一的出厂默认基准 (isDefault: true)。
 */
export const DEFAULT_OFFICIAL_SIZE_CURVES: CountrySizeCurvePreset[] = [
  // --- 泰国 ---
  {
    id: 'thai-women-817',
    name: '8.17 泰国女鞋标准曲线 (35-40码)',
    country: '泰国',
    category: '女鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '35码': 0.05, '36码': 0.12, '37码': 0.28, '38码': 0.32, '39码': 0.18, '40码': 0.05 },
  },
  {
    id: 'thai-men-817',
    name: '8.17 泰国男鞋标准曲线 (39-44码)',
    country: '泰国',
    category: '男鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '39码': 0.05, '40码': 0.20, '41码': 0.35, '42码': 0.25, '43码': 0.10, '44码': 0.05 },
  },
  {
    id: 'thai-unisex-817',
    name: '8.17 泰国通用鞋标准曲线 (36-43码)',
    country: '泰国',
    category: '通用',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: {
      '36码': 0.06,
      '37码': 0.14,
      '38码': 0.20,
      '39码': 0.24,
      '40码': 0.18,
      '41码': 0.10,
      '42码': 0.05,
      '43码': 0.03,
    },
  },

  // --- 菲律宾 ---
  {
    id: 'ph-women-817',
    name: '8.17 菲律宾女鞋偏小码曲线 (35-39码)',
    country: '菲律宾',
    category: '女鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '35码': 0.10, '36码': 0.25, '37码': 0.35, '38码': 0.20, '39码': 0.08, '40码': 0.02 },
  },
  {
    id: 'ph-men-817',
    name: '8.17 菲律宾男鞋标准曲线 (39-44码)',
    country: '菲律宾',
    category: '男鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '39码': 0.10, '40码': 0.30, '41码': 0.30, '42码': 0.20, '43码': 0.08, '44码': 0.02 },
  },
  {
    id: 'ph-unisex-817',
    name: '8.17 菲律宾通用鞋标准曲线 (36-43码)',
    country: '菲律宾',
    category: '通用',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: {
      '36码': 0.10,
      '37码': 0.20,
      '38码': 0.25,
      '39码': 0.20,
      '40码': 0.12,
      '41码': 0.08,
      '42码': 0.03,
      '43码': 0.02,
    },
  },

  // --- 印度尼西亚 ---
  {
    id: 'id-women-817',
    name: '8.17 印尼女鞋标准曲线 (35-40码)',
    country: '印度尼西亚',
    category: '女鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '35码': 0.08, '36码': 0.20, '37码': 0.32, '38码': 0.25, '39码': 0.12, '40码': 0.03 },
  },
  {
    id: 'id-men-817',
    name: '8.17 印尼男鞋标准曲线 (39-44码)',
    country: '印度尼西亚',
    category: '男鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '39码': 0.10, '40码': 0.25, '41码': 0.35, '42码': 0.20, '43码': 0.08, '44码': 0.02 },
  },
  {
    id: 'id-unisex-817',
    name: '8.17 印尼通用鞋标准曲线 (36-43码)',
    country: '印度尼西亚',
    category: '通用',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: {
      '36码': 0.08,
      '37码': 0.16,
      '38码': 0.24,
      '39码': 0.24,
      '40码': 0.15,
      '41码': 0.08,
      '42码': 0.03,
      '43码': 0.02,
    },
  },

  // --- 马来西亚 ---
  {
    id: 'my-women-817',
    name: '8.17 马来西亚女鞋标准曲线 (35-40码)',
    country: '马来西亚',
    category: '女鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '35码': 0.05, '36码': 0.15, '37码': 0.30, '38码': 0.30, '39码': 0.15, '40码': 0.05 },
  },
  {
    id: 'my-men-817',
    name: '8.17 马来西亚男鞋标准曲线 (39-44码)',
    country: '马来西亚',
    category: '男鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '39码': 0.05, '40码': 0.20, '41码': 0.35, '42码': 0.25, '43码': 0.10, '44码': 0.05 },
  },
  {
    id: 'my-unisex-817',
    name: '8.17 马来西亚通用鞋标准曲线 (36-43码)',
    country: '马来西亚',
    category: '通用',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: {
      '36码': 0.07,
      '37码': 0.15,
      '38码': 0.22,
      '39码': 0.22,
      '40码': 0.18,
      '41码': 0.09,
      '42码': 0.04,
      '43码': 0.03,
    },
  },

  // --- 越南 ---
  {
    id: 'vn-women-817',
    name: '8.17 越南女鞋标准曲线 (35-40码)',
    country: '越南',
    category: '女鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '35码': 0.05, '36码': 0.15, '37码': 0.30, '38码': 0.30, '39码': 0.15, '40码': 0.05 },
  },
  {
    id: 'vn-men-817',
    name: '8.17 越南男鞋标准曲线 (39-44码)',
    country: '越南',
    category: '男鞋',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: { '39码': 0.05, '40码': 0.20, '41码': 0.35, '42码': 0.25, '43码': 0.10, '44码': 0.05 },
  },
  {
    id: 'vn-unisex-817',
    name: '8.17 越南通用鞋标准曲线 (36-43码)',
    country: '越南',
    category: '通用',
    isOfficial817: true,
    isDefault: true,
    isModified: false,
    ratios: {
      '36码': 0.07,
      '37码': 0.15,
      '38码': 0.22,
      '39码': 0.22,
      '40码': 0.18,
      '41码': 0.09,
      '42码': 0.04,
      '43码': 0.03,
    },
  },
];
