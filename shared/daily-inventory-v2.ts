import type {
  FormulaExplanation,
  InventoryStatusLabel,
} from './daily-inventory-semantics';

export const DAILY_INVENTORY_DECISION_CONTRACT_VERSION =
  'daily-inventory-decision-contract-v2' as const;

export const DAILY_INVENTORY_DECISION_RULE_VERSION =
  'daily-inventory-rules-2026-12-position-scope' as const;

export type DecisionCountryCode = 'TH' | 'PH' | 'ID' | 'MY' | 'VN';

export type DecisionCountryName =
  | '泰国'
  | '菲律宾'
  | '印度尼西亚'
  | '马来西亚'
  | '越南';

export type DecisionCountryDefinition = {
  code: DecisionCountryCode;
  name: DecisionCountryName;
  inputKey: 'thai' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam';
  participatesInProductionAllocation: boolean;
  participatesInReorder: boolean;
  aliases: readonly string[];
};

export const DAILY_INVENTORY_COUNTRIES: readonly DecisionCountryDefinition[] = [
  {
    code: 'TH',
    name: '泰国',
    inputKey: 'thai',
    participatesInProductionAllocation: true,
    participatesInReorder: true,
    aliases: ['泰国', '泰', 'th', 'thai', 'thailand'],
  },
  {
    code: 'PH',
    name: '菲律宾',
    inputKey: 'philippines',
    participatesInProductionAllocation: true,
    participatesInReorder: true,
    aliases: ['菲律宾', '菲律賓', '菲', 'ph', 'philippine', 'philippines'],
  },
  {
    code: 'ID',
    name: '印度尼西亚',
    inputKey: 'indonesia',
    participatesInProductionAllocation: true,
    participatesInReorder: true,
    aliases: ['印度尼西亚', '印度尼西亞', '印尼', 'id', 'idn', 'indonesia'],
  },
  {
    code: 'MY',
    name: '马来西亚',
    inputKey: 'malaysia',
    participatesInProductionAllocation: true,
    participatesInReorder: true,
    aliases: ['马来西亚', '馬來西亞', '马来', '馬來', 'my', 'mys', 'malaysia'],
  },
  {
    code: 'VN',
    name: '越南',
    inputKey: 'vietnam',
    participatesInProductionAllocation: false,
    participatesInReorder: false,
    aliases: ['越南', '越', 'vn', 'vnm', 'vietnam'],
  },
] as const;

const normalizeAlias = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/[\s_-]+/g, '');

const countryByAlias = new Map<string, DecisionCountryDefinition>();
for (const country of DAILY_INVENTORY_COUNTRIES) {
  countryByAlias.set(normalizeAlias(country.code), country);
  countryByAlias.set(normalizeAlias(country.name), country);
  countryByAlias.set(normalizeAlias(country.inputKey), country);
  for (const alias of country.aliases) {
    countryByAlias.set(normalizeAlias(alias), country);
  }
}

export const normalizeDecisionCountry = (
  value: unknown,
): DecisionCountryDefinition | null =>
  countryByAlias.get(normalizeAlias(value)) ?? null;

export const decisionCountryByCode = (
  code: DecisionCountryCode,
): DecisionCountryDefinition => {
  const country = DAILY_INVENTORY_COUNTRIES.find((item) => item.code === code);
  if (!country) throw new Error(`Unsupported decision country: ${code}`);
  return country;
};

export type DecisionSourceKeyV2 =
  | 't1_sku_detail'
  | 't2_stock_sales'
  | 't4_in_transit'
  | 't5a_purchase_summary'
  | 't5b_purchase_detail'
  | 'aggregation'
  | 'allocation'
  | 'target'
  | 'location'
  | 'config';

export type DecisionSourceVersionsV2 = Partial<
  Record<DecisionSourceKeyV2, string>
>;

export type DecisionQualityStatusV2 = 'pass' | 'warning' | 'error';
export type DecisionIssueSeverityV2 = 'info' | 'warning' | 'error';

export type DecisionQualityIssueCodeV2 =
  | 'duplicate-input'
  | 'missing-cost'
  | 'missing-target'
  | 'invalid-target-value'
  | 'duplicate-target'
  | 'target-month-mismatch'
  | 'target-country-mismatch'
  | 'unknown-country'
  | 'missing-allocation'
  | 'zero-allocation'
  | 'invalid-allocation'
  | 'duplicate-allocation'
  | 'allocation-total-mismatch'
  | 'missing-product-position'
  | 'duplicate-product-position'
  | 'production-allocation-missing'
  | 'production-allocation-invalid'
  | 'production-allocation-total-mismatch'
  | 'invalid-snapshot-date'
  | 'style-sales-share-unconfirmed';

export type DecisionQualityIssueV2 = {
  code: DecisionQualityIssueCodeV2;
  severity: DecisionIssueSeverityV2;
  scope: 'global' | 'row' | 'country';
  message: string;
  rowKey?: string;
  legacyRowId?: string;
  countryCode?: DecisionCountryCode;
  source: DecisionSourceKeyV2 | 'rule';
  evidence: Record<string, string | number | boolean | null>;
};

export type DecisionFieldStatusV2 =
  | 'available'
  | 'missing'
  | 'zero'
  | 'invalid'
  | 'not-applicable'
  | 'pending-confirmation';

export type DecisionAllocationV2 = {
  automaticReorderPaused?: boolean;
  value: number | null;
  status: DecisionFieldStatusV2;
  method:
    | 'maintained-final'
    | 'calculated-sku'
    | 'color-size-fallback'
    | 'missing'
    | 'not-applicable';
  sourceRecordCount: number;
  groupTotal: number | null;
  reason: string | null;
};

export type DecisionTargetStatusV2 =
  | 'available'
  | 'invalid-date'
  | 'invalid-value'
  | 'duplicate-record'
  | 'missing-record'
  | 'month-mismatch'
  | 'country-mismatch'
  | 'allocation-missing'
  | 'allocation-zero'
  | 'allocation-invalid'
  | 'not-applicable';

export type DecisionTargetV2 = {
  currentMonth: {
    month: string | null;
    value: number | null;
    status: DecisionTargetStatusV2;
    sourceRecordCount: number;
    reason: string | null;
  };
  nearTerm: {
    months: readonly [
      string | null,
      string | null,
      string | null,
      string | null,
    ];
    styleTarget: number | null;
    allocatedTarget: number | null;
    status: DecisionTargetStatusV2;
    reason: string | null;
  };
  completionStatus: string;
  judgmentStatus: string;
};

export type DecisionProductPositionV2 = {
  value: string | null;
  status: DecisionFieldStatusV2;
  reason: string | null;
  spuPosition?: string | null;
  skuPosition?: string | null;
  isObsolete?: boolean;
};

export type DecisionCountryMetricsV2 = {
  sales90d: number;
  sales7d: number;
  sales30d: number;
  weightedDailySales: number;
  sales30dWeight?: number;
  sales7dWeight?: number;
  available: number;
  inbound: number;
  production: number;
  availableAndInbound: number;
  totalInventory: number;
  availableStockSalesRatio: number | null;
  totalStockSalesRatio: number | null;
  stockoutDate: string | null;
  availableAndInboundStockoutDate: string | null;
  turnoverDays?: number;
  safetyStock: number;
  inventoryStatus: InventoryStatusLabel;
};

export type DecisionCountrySuggestionsV2 = {
  safetyReplenishment: number;
  turnoverDaysReorderGap?: number;
  targetDifference: number | null;
  targetGap: number | null;
  targetDelivery: number | null;
  stockSalesReorder: number;
  reorderedStockSalesRatio: number | null;
  status: 'candidate-only';
};

export type DecisionCountryV2 = {
  countryCode: DecisionCountryCode;
  countryName: DecisionCountryName;
  metrics: DecisionCountryMetricsV2;
  target: DecisionTargetV2;
  allocation: DecisionAllocationV2;
  productPosition: DecisionProductPositionV2;
  suggestions: DecisionCountrySuggestionsV2;
  sourceStatus: {
    qualityStatus: DecisionQualityStatusV2;
    missingReasons: string[];
    issues: DecisionQualityIssueV2[];
  };
  trace: {
    sourceFields: string[];
    formulas: Record<string, FormulaExplanation>;
  };
};

export type DecisionSummaryV2 = {
  sales90d: number;
  sales7d: number;
  sales30d: number;
  weightedDailySales: number;
  available: number;
  inbound: number;
  production: number;
  totalInventory: number;
  availableStockSalesRatio: number | null;
  totalStockSalesRatio: number | null;
  stockoutDate: string | null;
  availableAndInboundStockoutDate: string | null;
  safetyStock: number;
  inventoryStatus: InventoryStatusLabel;
  currentMonthTarget: number | null;
  nearTermTarget: number | null;
  targetDifference: number | null;
  targetCompletionStatus: string;
  targetJudgmentStatus: string;
  styleSalesShare: {
    value: null;
    status: 'pending-confirmation';
    reason: string;
  };
  trace: {
    sourceFields: string[];
    formulas: Record<string, FormulaExplanation>;
  };
};

export type DecisionSuggestionsV2 = {
  safetyReplenishment: number;
  targetGap: number | null;
  stockSalesReorder: number;
  siteSummaryOrder: number;
  legacyOrderJudgment: string;
  status: 'candidate-only';
  reason: string;
};

export type DecisionAlertCategoryV2 =
  | 'data-quality'
  | 'inventory-risk'
  | 'replenishment-suggestion';

export type DecisionAlertSeverityV2 = 'info' | 'warning' | 'high' | 'critical';

export type DecisionAlertV2 = {
  category: DecisionAlertCategoryV2;
  code: string;
  severity: DecisionAlertSeverityV2;
  countryCode?: DecisionCountryCode;
  reason: string;
  evidence: Record<string, string | number | boolean | null>;
};

export type DecisionIdentityV2 = {
  sourceId: string;
  sku: string;
  spu: string;
  color: string | null;
  size: string | null;
  category: string | null;
  imageUrl: string | null;
  cost: number | null;
  pmcCategory: string | null;
  firstOrderDate?: string | null; // YYYY-MM-DD
  enabledStatus?: string | null;  // 启用/停用/淘汰
  productStatus?: string | null;  // 待上架/在售/清货中/停售
};

export type DecisionRowV2 = {
  contractVersion: typeof DAILY_INVENTORY_DECISION_CONTRACT_VERSION;
  legacyRowId: string;
  rowKey: string;
  identity: DecisionIdentityV2;
  source: {
    snapshotDate: string | null;
    ruleVersion: typeof DAILY_INVENTORY_DECISION_RULE_VERSION;
    sourceVersions: DecisionSourceVersionsV2;
    qualityStatus: DecisionQualityStatusV2;
    missingReasons: string[];
    issues: DecisionQualityIssueV2[];
  };
  summary: DecisionSummaryV2;
  countries: DecisionCountryV2[];
  suggestions: DecisionSuggestionsV2;
  alerts: DecisionAlertV2[];
  quality: {
    status: DecisionQualityStatusV2;
    missingReasons: string[];
    issues: DecisionQualityIssueV2[];
  };
};

export type DecisionCoverageMetricV2 = {
  covered: number;
  total: number;
  rate: number;
};

export type DecisionDataQualityAuditV2 = {
  contractVersion: typeof DAILY_INVENTORY_DECISION_CONTRACT_VERSION;
  ruleVersion: typeof DAILY_INVENTORY_DECISION_RULE_VERSION;
  status: DecisionQualityStatusV2;
  totalRows: number;
  validRows: number;
  totalCountryRows: number;
  coverage: {
    cost: DecisionCoverageMetricV2;
    target: DecisionCoverageMetricV2;
    allocation: DecisionCoverageMetricV2;
    productPosition: DecisionCoverageMetricV2;
  };
  issueCounts: Partial<Record<DecisionQualityIssueCodeV2, number>>;
  issueCount: number;
  issueSamples: DecisionQualityIssueV2[];
  duplicateInputGroups: Array<{
    snapshotDate: string | null;
    sku: string;
    count: number;
    legacyRowIds: string[];
  }>;
  allocationTotalMismatches: Array<{
    spu: string;
    countryCode: DecisionCountryCode;
    total: number;
  }>;
  productionAllocation: {
    poolTotal: number;
    allocatedTotal: number;
    unallocatedTotal: number;
    missingSkuCount: number;
    missingPoolTotal: number;
    status: DecisionQualityStatusV2;
  };
};

export type DailyInventoryDecisionResultV2 = {
  contractVersion: typeof DAILY_INVENTORY_DECISION_CONTRACT_VERSION;
  rows: DecisionRowV2[];
  quality: DecisionDataQualityAuditV2;
};

export type SummaryTableCountryItem = {
  country: DecisionCountryName;
  code: DecisionCountryCode;
  label: string;
  isPrimary?: boolean;
};

export const SUMMARY_ALLOCATION_COUNTRIES: readonly SummaryTableCountryItem[] = [
  { country: '泰国', code: 'TH', label: '泰国', isPrimary: true },
  { country: '菲律宾', code: 'PH', label: '菲律宾' },
  { country: '印度尼西亚', code: 'ID', label: '印尼' },
  { country: '马来西亚', code: 'MY', label: '马来' },
  { country: '越南', code: 'VN', label: '越南' },
] as const;

/**
 * 0903 标准货盘分级与 SPU 款式定位枚举
 */
export type ProductPositionTier = 'T0' | 'T1' | 'T2' | '新品' | '礼品' | '淘汰' | '未找到';
export type SpuPositionTier = ProductPositionTier;

/**
 * 0903 标准 SKU 产品状态定位枚举
 */
export type SkuPositionStatus = '保留' | '淘汰' | '无' | '未标注';

/**
 * 规范化 SPU 款式定位标签 (0903 标准六级 + 未找到)
 */
export function normalizeProductPositionTier(raw: unknown): ProductPositionTier {
  const s = String(raw ?? '').trim();
  if (
    !s ||
    s === '-' ||
    s === '/' ||
    s === '未找到' ||
    s === '未标注' ||
    s === 'NONE' ||
    s === 'null' ||
    s === 'undefined'
  ) {
    return '未找到';
  }
  const upper = s.toUpperCase();
  if (upper === 'T0' || upper.includes('T0')) return 'T0';
  if (upper === 'T1' || upper.includes('T1')) return 'T1';
  if (upper === 'T2' || upper.includes('T2') || s.includes('保留') || s.includes('普通')) return 'T2';
  if (s.includes('新')) return '新品';
  if (s.includes('礼') || s.includes('赠')) return '礼品';
  // 「停售」是商品状态，没有经营分级可比，归未找到而非淘汰，避免停售色被误标成淘汰。
  if (s.includes('停售')) return '未找到';
  if (s.includes('淘') || s.includes('停') || s.includes('下架') || s.includes('死')) return '淘汰';
  return '未找到';
}

export const normalizeSpuPositionTier = normalizeProductPositionTier;

/**
 * 规范化 SKU 产品定位状态 (保留 / 淘汰 / 无 / 未标注)
 */
/**
 * 安全解析 SKU 颜色名称：
 * 1. 若原始颜色存在且有效（非空、非占位符），严格使用原颜色，确保 100% 不影响正常 SKU；
 * 2. 仅当原始颜色缺失时，从 SKU 编码中智能提取后缀款色标识（如 AST-125-02 识别为 '02色'）；
 * 3. 严格排除纯鞋码（如 28~48 码）与常见尺码词（均码、S/M/L/XL 等），避免将尺码误判为颜色；
 * 4. 若无法推导，保底返回 '默认色'。
 */
export function resolveSkuColor(
  existingColor: unknown,
  skuCode?: string | null,
  spuCode?: string | null,
): string {
  if (typeof existingColor === 'string') {
    const trimmed = existingColor.trim();
    if (
      trimmed &&
      trimmed !== '-' &&
      trimmed !== '—' &&
      trimmed !== '未标注' &&
      trimmed !== '默认色' &&
      trimmed !== '未标注颜色' &&
      trimmed !== 'null' &&
      trimmed !== 'undefined'
    ) {
      return trimmed;
    }
  }

  if (skuCode && typeof skuCode === 'string') {
    const cleanSku = skuCode.trim();
    if (cleanSku) {
      const spuPrefix = (spuCode || '').trim();
      let remainder = '';

      if (spuPrefix && cleanSku.toUpperCase().startsWith(spuPrefix.toUpperCase())) {
        remainder = cleanSku.slice(spuPrefix.length).replace(/^[-_]/, '');
      } else if (cleanSku.includes('-')) {
        remainder = cleanSku.substring(cleanSku.indexOf('-') + 1);
      }

      if (remainder) {
        const parts = remainder.split(/[-_]/).filter(Boolean);
        const candidate = parts[0];
        if (candidate) {
          const isShoeSize = /^(?:[234]\d)$/.test(candidate) && Number(candidate) >= 28 && Number(candidate) <= 48;
          const isCommonSize = /^(?:均码|[SMLX|XL|XXL|2XL|3XL|4XL|5XL]+)$/i.test(candidate);
          if (!isShoeSize && !isCommonSize) {
            return candidate.endsWith('色') ? candidate : `${candidate}色`;
          }
        }
      }
    }
  }

  return '默认色';
}

export function normalizeSkuPositionStatus(raw: unknown): SkuPositionStatus {
  const s = String(raw ?? '').trim();
  if (!s || s === '-' || s === '/' || s === '未标注' || s === 'null' || s === 'undefined') {
    return '未标注';
  }
  if (s === '无' || s === '未在售' || s === '未上架') return '无';
  // '停售' 属于商品状态，不是定位；先于宽泛的 includes('停') 拦下，避免把停售色误判为淘汰。
  if (s.includes('停售')) return '未标注';
  if (s.includes('淘') || s.includes('停') || s.includes('死') || s.includes('下架')) return '淘汰';
  if (s.includes('保') || s.includes('留') || s.includes('正') || s.includes('常')) return '保留';
  return '未标注';
}

/**
 * 单条 SKU 返单分摊覆盖记录契约（对应输入表 B 配置表 2）
 */
export type SkuAllocationOverrideItem = {
  key: string;
  sku: string;
  spu: string;
  color: string;
  size: string;
  category?: string;
  productPosition?: string;
  spuPosition?: string;
  skuPosition?: string;
  isObsolete?: boolean;
  isDiscontinued?: boolean;
  country: DecisionCountryName;
  sales7d: number;
  sales30d: number;
  sales90d: number;
  weightedDailySales: number;
  autoRatio: number;
  overrideRatio: number | null;
  finalRatio: number;
  source: 'manual-override' | 'auto-sales';
  remark?: string;
  updatedAt?: string;
  operator?: string;
  isDraft?: boolean;
  isLocked?: boolean;
  colorImage?: string;
  availableStock?: number;
  inTransitStock?: number;
  firstOrderDate?: string | null;
};

/**
 * 款号维度分摊聚合组（用于 SPU -> SKC -> SKU 树形卡片展示与 100% 配平校验）
 */
export type SpuAllocationGroup = {
  spu: string;
  country: DecisionCountryName;
  productPosition?: string;
  spuPosition?: string;
  category?: string;
  image?: string;
  totalWeightedDailySales: number;
  totalFinalRatio: number;
  isBalanced: boolean;
  diffRatio: number;
  hasOverride: boolean;
  hasDraft: boolean;
  skus: SkuAllocationOverrideItem[];
  hasZeroSalesWarning?: boolean;
  isAllObsolete?: boolean;
  isUnpositioned?: boolean;
  firstOrderDate?: string | null;
};

/**
 * 全局通用配置审计日志记录（支持分摊、目标、定位、周转天数各配置页）
 */
export type ConfigAuditLogEntry = {
  id: string;
  timestamp: string;
  operator: string;
  domain:
    | 'reorder-allocation'
    | 'target-monthly'
    | 'style-position'
    | 'turnover-days'
    | 'algorithm-params'
    | 'size-curve';
  domainName: string;
  country?: string;
  spu?: string;
  sku?: string;
  fieldName: string;
  oldValue: string | number | null;
  newValue: string | number | null;
  changeType:
    | 'create'
    | 'update'
    | 'delete'
    | 'auto-balance'
    | 'batch-reset';
  remark: string;
};

export * from './size-curve-constants';
