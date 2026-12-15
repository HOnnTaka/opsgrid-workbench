export interface CategoryStatItem {
  category: string;
  count: number;
}

export interface GenderStatItem {
  gender: string;
  label: string;
  count: number;
}

export interface StatusOptionItem {
  key: string;
  label: string;
  shortLabel: string;
  count?: number;
  badgeClass?: string;
}

export interface SortOptionItem {
  key: string;
  label: string;
  shortLabel?: string;
}

export interface PositionOptionItem {
  key: string;
  label: string;
  count?: number;
}

export interface GenderFilterPopoverProps {
  selectedGender?: string;
  selectedGenders?: string[];
  genderStats: GenderStatItem[];
  onSelect?: (gender: string) => void;
  onChange?: (genders: string[]) => void;
  className?: string;
}

export interface LeafCategoryFilterPopoverProps {
  selectedCategories: string[];
  categoryStats: CategoryStatItem[];
  totalCount: number;
  onChange: (categories: string[]) => void;
  title?: string;
  searchPlaceholder?: string;
  className?: string;
}

export interface PmcFilterPopoverProps {
  selectedPmcCategories: string[];
  pmcCategories: string[];
  onPmcChange: (types: string[]) => void;
  title?: string;
  className?: string;
}

export interface YearFilterPopoverProps {
  selectedYear: number;
  availableYears: number[];
  onSelect: (year: number) => void;
  className?: string;
}

export interface TargetStatusFilterPopoverProps {
  selectedStatus: string;
  onSelect: (status: string) => void;
  statusCounts?: {
    all?: number;
    has_target?: number;
    no_target?: number;
    has_draft?: number;
  };
  className?: string;
}

export interface StatusFilterPopoverProps {
  quickFilter?: string;
  selectedStatuses?: string[];
  statusOptions: StatusOptionItem[];
  onSelect?: (key: string) => void;
  onChange?: (statuses: string[]) => void;
  className?: string;
}

export type SortOrder = 'desc' | 'asc';

export type SpuSortKey =
  | 'order'
  | 'firstOrderDate'
  | 'trend'
  | 'salesYesterday'
  | 'sales'
  | 'sales7d'
  | 'available'
  | 'ratio'
  | 'overseas'
  | 'production'
  | 'totalInventory'
  | 'code';

export const SPU_SORT_OPTIONS: SortOptionItem[] = [
  { key: 'order', label: '建议下单', shortLabel: '建议下单' },
  { key: 'firstOrderDate', label: '首次下单顺序', shortLabel: '首次下单' },
  { key: 'trend', label: '变化趋势', shortLabel: '变化趋势' },
  { key: 'salesYesterday', label: '昨日销量', shortLabel: '昨日销量' },
  { key: 'sales', label: '30天销量', shortLabel: '30天销量' },
  { key: 'sales7d', label: '7天销量', shortLabel: '7天销量' },
  { key: 'available', label: '可用库存', shortLabel: '可用库存' },
  { key: 'ratio', label: '库销比', shortLabel: '库销比' },
  { key: 'overseas', label: '海外在途', shortLabel: '海外在途' },
  { key: 'production', label: '采购生产', shortLabel: '采购生产' },
  { key: 'totalInventory', label: '总库存', shortLabel: '总库存' },
  { key: 'code', label: '款号字典序', shortLabel: '款号字典序' },
];

export const DEFAULT_SPU_SORT_KEY: SpuSortKey = 'trend';
export const SPU_DEFAULT_SORT_STORAGE_KEY = 'spu_default_sort_key';

export const getStoredDefaultSpuSortKey = (): SpuSortKey => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(SPU_DEFAULT_SORT_STORAGE_KEY);
      if (stored && SPU_SORT_OPTIONS.some((opt) => opt.key === stored)) {
        return stored as SpuSortKey;
      }
    }
  } catch {
    // 忽略异常（如隐私模式或存储被禁用）
  }
  return DEFAULT_SPU_SORT_KEY;
};

export const setStoredDefaultSpuSortKey = (key: SpuSortKey): void => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SPU_DEFAULT_SORT_STORAGE_KEY, key);
    }
  } catch {
    // 忽略异常
  }
};

export interface SpuSortableItem {
  code: string;
  order: number;
  available: number;
  sales: number;
  salesYesterday: number;
  sales7d: number;
  productionInTransit: number;
  allocatedInTransit?: number;
  overseasInTransit?: number;
  totalInventory: number;
  ratio: number | null;
  trend: number | null;
  firstOrderDate?: string | null;
}

export const fastCodeCompare = (a?: string | null, b?: string | null): number => {
  const strA = String(a || '');
  const strB = String(b || '');
  return strA < strB ? -1 : strA > strB ? 1 : 0;
};

export const compareSpu = <T extends SpuSortableItem>(
  a: T,
  b: T,
  sortBy: SpuSortKey,
  sortOrder: SortOrder,
): number => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  if (sortBy === 'code') {
    return sortOrder === 'desc'
      ? fastCodeCompare(b.code, a.code)
      : fastCodeCompare(a.code, b.code);
  }

  if (sortBy === 'firstOrderDate') {
    const valA = a.firstOrderDate?.trim();
    const valB = b.firstOrderDate?.trim();
    const isInvalidA = !valA || valA === '-' || valA === '—' || valA === '未标注';
    const isInvalidB = !valB || valB === '-' || valB === '—' || valB === '未标注';

    if (isInvalidA && isInvalidB) return fastCodeCompare(a.code, b.code);
    if (isInvalidA) return 1;
    if (isInvalidB) return -1;

    const tsA = Date.parse(valA!.replace(/[./]/g, '-'));
    const tsB = Date.parse(valB!.replace(/[./]/g, '-'));
    const validTsA = !isNaN(tsA);
    const validTsB = !isNaN(tsB);

    if (!validTsA && !validTsB) return fastCodeCompare(a.code, b.code);
    if (!validTsA) return 1;
    if (!validTsB) return -1;

    const diff = tsA - tsB;
    if (diff !== 0) {
      return sortOrder === 'asc' ? diff : -diff;
    }
    return fastCodeCompare(a.code, b.code);
  }

  let rawKey: string = sortBy;
  if (sortBy === 'production') {
    rawKey = 'productionInTransit';
  } else if (
    sortBy === 'overseas' ||
    (sortBy as string) === 'allocated' ||
    (sortBy as string) === 'overseasInTransit' ||
    (sortBy as string) === 'allocatedInTransit'
  ) {
    rawKey = 'allocatedInTransit';
  }

  let valA = a[rawKey as keyof SpuSortableItem];
  let valB = b[rawKey as keyof SpuSortableItem];

  if (rawKey === 'allocatedInTransit') {
    if (valA === undefined && a.overseasInTransit !== undefined) {
      valA = a.overseasInTransit;
    }
    if (valB === undefined && b.overseasInTransit !== undefined) {
      valB = b.overseasInTransit;
    }
  }

  const isInvalidA = valA === null || valA === undefined || !Number.isFinite(valA as number);
  const isInvalidB = valB === null || valB === undefined || !Number.isFinite(valB as number);

  if (isInvalidA && isInvalidB) return fastCodeCompare(a.code, b.code);
  if (isInvalidA) return 1;
  if (isInvalidB) return -1;

  const numA = valA as number;
  const numB = valB as number;
  // 变化趋势按绝对值参与排序：无论增长还是下滑，波动幅度越大越靠前（默认降序），
  // 避免大幅下滑款被排到列表末尾而漏看动销异动。
  const comparableA = sortBy === 'trend' ? Math.abs(numA) : numA;
  const comparableB = sortBy === 'trend' ? Math.abs(numB) : numB;
  const diff = comparableA - comparableB;
  if (diff !== 0) {
    return sortOrder === 'asc' ? diff : -diff;
  }
  return fastCodeCompare(a.code, b.code);
};

export interface SortFilterPopoverProps {
  value: string;
  options: SortOptionItem[];
  onChange: (val: string) => void;
  sortOrder?: SortOrder;
  onSortOrderChange?: (order: SortOrder) => void;
  label?: string;
  title?: string;
  className?: string;
  /** 是否开启“设为默认”功能（可选，若未指定且 storageKey / onSetDefaultKey / defaultKey 存在则自动开启） */
  enableDefaultSetting?: boolean;
  /** 前端持久化 localStorage key（例如 'spu_default_sort_key'） */
  storageKey?: string;
  /** 当前默认 key（受控或初始值） */
  defaultKey?: string;
  /** 兜底默认 key（若 localStorage 和 defaultKey 均为空时），默认为 'trend' 或 options[0]?.key */
  fallbackDefaultKey?: string;
  /** 用户点击设为默认时的回调 */
  onSetDefaultKey?: (key: string) => void;
}

export interface PositionFilterPopoverProps {
  value?: string;
  selectedPositions?: string[];
  options?: PositionOptionItem[];
  onChange?: (val: string) => void;
  onPositionsChange?: (vals: string[]) => void;
  className?: string;
}

export interface CountryOptionItem {
  key: string;
  label: string;
  count?: number;
}

export interface CountryFilterPopoverProps {
  value: string;
  options?: CountryOptionItem[];
  onChange: (val: string) => void;
  label?: string;
  title?: string;
  showIcon?: boolean;
  allKey?: string;
  className?: string;
  portalContainer?: HTMLElement | null;
}

export interface AllocationStatusFilterPopoverProps {
  statusFilter: string;
  onSelect: (status: string) => void;
  unbalancedCount?: number;
  overrideCount?: number;
  totalSpuCount?: number;
  draftCount?: number;
  divergentCount?: number;
  className?: string;
}

export interface SimpleSelectOptionItem {
  key: string;
  label: string;
  shortLabel?: string;
  count?: number;
  badgeClass?: string;
}

export interface SimpleSelectFilterPopoverProps {
  label: string;
  value: string;
  options: SimpleSelectOptionItem[];
  onChange: (val: string) => void;
  title: string;
  icon?: React.ReactNode;
  allKey?: string;
  className?: string;
  portalContainer?: HTMLElement | null;
}

export interface MoreFilterPopoverProps {
  selectedPmcCategories: string[];
  pmcCategories: string[];
  onPmcChange: (types: string[]) => void;
  sales30dMin: string;
  setSales30dMin: (v: string) => void;
  sales30dMax: string;
  setSales30dMax: (v: string) => void;
  availableMin: string;
  setAvailableMin: (v: string) => void;
  availableMax: string;
  setAvailableMax: (v: string) => void;
  onResetMore: () => void;
  // 更多筛选扩展选项
  selectedPositions?: string[];
  positionOptions?: string[];
  onPositionChange?: (positions: string[]) => void;
  orderJudgment?: string;
  onOrderJudgmentChange?: (val: string) => void;
  inTransitTypes?: string[];
  onInTransitChange?: (types: string[]) => void;
  className?: string;
}
