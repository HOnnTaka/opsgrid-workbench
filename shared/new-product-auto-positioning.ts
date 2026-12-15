import {
  calculateCountryRatiosForColors,
  extractSpuCode,
  isNewColorOrderType,
  type NewProductOrderInput,
  type SupportedCountryKey,
} from './new-product-ratio';

export const EFFECTIVE_AUTO_POSITION_FLOW_STATUS = '已流转品牌';
export const AUTO_POSITION_STYLE_TIER = '新品';
export const AUTO_POSITION_COLOR_STATUS = '保留';
export const AUTO_POSITION_OPERATOR = '系统自动同步（新品定位）';

export const AUTO_POSITION_COUNTRY_META = [
  {
    key: 'indonesia' as const,
    countryName: '印度尼西亚',
    shortName: '印尼',
    styleCol: 'indonesiaStylePos' as const,
    productCol: 'indonesiaProductPositioning' as const,
    ratioCol: 'indonesiaConfirmedRatio' as const,
    styleField: '印尼-款式定位',
    productField: '印尼-产品定位',
    ratioField: '印尼确认比例',
    oldSpuKey: 'indonesiaSpu' as const,
    oldSkuKey: 'indonesiaSku' as const,
  },
  {
    key: 'philippines' as const,
    countryName: '菲律宾',
    shortName: '菲律宾',
    styleCol: 'philippineStylePos' as const,
    productCol: 'philippineProductPos' as const,
    ratioCol: 'philippineConfirmedRatio' as const,
    styleField: '菲律宾-款式定位',
    productField: '菲律宾-产品定位',
    ratioField: '菲律宾确认比例',
    oldSpuKey: 'philippinesSpu' as const,
    oldSkuKey: 'philippinesSku' as const,
  },
  {
    key: 'thailand' as const,
    countryName: '泰国',
    shortName: '泰国',
    styleCol: 'thaiStylePos' as const,
    productCol: 'thaiProductPos' as const,
    ratioCol: 'thaiConfirmedRatio' as const,
    styleField: '泰国-款式定位',
    productField: '泰国-产品定位',
    ratioField: '泰国确认比例',
    oldSpuKey: 'thailandSpu' as const,
    oldSkuKey: 'thailandSku' as const,
  },
  {
    key: 'malaysia' as const,
    countryName: '马来西亚',
    shortName: '马来',
    styleCol: 'malayStylePositioning' as const,
    productCol: 'malayProductPositioning' as const,
    ratioCol: 'malayConfirmedRatio' as const,
    styleField: '马来-款式定位',
    productField: '马来-产品定位',
    ratioField: '马来确认比例',
    oldSpuKey: 'malaysiaSpu' as const,
    oldSkuKey: 'malaysiaSku' as const,
  },
] as const;

export type CountryMeta = (typeof AUTO_POSITION_COUNTRY_META)[number];
export type StyleColKey = CountryMeta['styleCol'];
export type ProductColKey = CountryMeta['productCol'];
export type RatioColKey = CountryMeta['ratioCol'];

const MISSING_POSITION_VALUES = new Set(['', '-', '/', '未找到', '未标注', '无']);

export function isMissingPositionValue(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  return MISSING_POSITION_VALUES.has(String(val).trim());
}

export function normalizeEffectivePositionValue(val: unknown): string | null {
  if (isMissingPositionValue(val)) return null;
  return String(val).trim();
}

export function parseNullableRatio(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const s = String(val).trim();
  if (!s || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * 判断是否为正式两段款色分摊键（SPU|颜色），严格排除历史三段 SKU 迁移行
 */
export function isTwoSegmentAllocationKey(rawKey?: string | null): boolean {
  if (!rawKey) return false;
  const parts = String(rawKey).trim().split('|');
  return parts.length === 2 && Boolean(parts[0].trim()) && Boolean(parts[1].trim());
}

export interface ExistingStylePositionSnapshot {
  id: string;
  baseRecordId?: string | null;
  styleCode: string;
  color?: string | null;
  appSku?: string | null;
  size?: string | null;
  category?: string | null;
  productStatus?: string | null;
  thaiStylePos?: string | null;
  thaiProductPos?: string | null;
  philippineStylePos?: string | null;
  philippineProductPos?: string | null;
  indonesiaStylePos?: string | null;
  indonesiaProductPositioning?: string | null;
  malayStylePositioning?: string | null;
  malayProductPositioning?: string | null;
}

export interface ExistingAllocationRatioSnapshot {
  id: string;
  baseRecordId?: string | null;
  appAllocationKey?: string | null;
  spu: string;
  color: string;
  thaiConfirmedRatio?: number | string | null;
  philippineConfirmedRatio?: number | string | null;
  indonesiaConfirmedRatio?: number | string | null;
  malayConfirmedRatio?: number | string | null;
  description?: string | null;
}

export type AutoPositionSkipReason =
  | 'VOIDED'
  | 'FLOW_STATUS_NOT_READY'
  | 'UNRESOLVED_COLOR'
  | 'NO_ORDER_QTY'
  | 'NEW_COLOR_STYLE_AND_RATIO_EXCLUDED'
  | 'ALREADY_STYLE_POSITIONED'
  | 'ALREADY_COLOR_POSITIONED'
  | 'ALREADY_CONFIRMED_RATIO';

export interface AutoPositionSkippedItem {
  spu: string;
  color?: string;
  sku?: string;
  country?: string;
  orderNo?: string;
  orderType?: string;
  reason: AutoPositionSkipReason;
  message: string;
}

export interface StylePositionActionItem {
  spu: string;
  countryKey: SupportedCountryKey;
  countryName: string;
  before: string | null;
  after: typeof AUTO_POSITION_STYLE_TIER;
  mode: 'update' | 'create';
  totalOrderQty: number;
}

export interface ColorRetentionActionItem {
  spu: string;
  color: string;
  countryKey: SupportedCountryKey;
  countryName: string;
  orderType: '新品' | '新加色';
  orderQty: number;
  before: string | null;
  after: typeof AUTO_POSITION_COLOR_STATUS;
  mode: 'update' | 'create';
}

export interface AllocationRatioActionItem {
  spu: string;
  color: string;
  countryKey: SupportedCountryKey;
  countryName: string;
  orderQty: number;
  ratio: number;
  mode: 'update' | 'create';
}

export interface StyleRowMutationPlan {
  mode: 'update' | 'create';
  id?: string;
  baseRecordId?: string | null;
  styleCode: string;
  color: string;
  appSku: string | null;
  category?: string | null;
  /** 仅变更或创建所需写入的业务字段（数据库列名） */
  dbPatch: Partial<Record<StyleColKey | ProductColKey, string>>;
  /** 飞书多维表对应写入字段 */
  bitableFields: Record<string, string>;
}

export interface AllocationRowMutationPlan {
  mode: 'update' | 'create';
  id?: string;
  baseRecordId?: string | null;
  allocationKey: string;
  spu: string;
  color: string;
  dbPatch: Partial<Record<RatioColKey, string>>;
  bitableFields: Record<string, unknown>;
}

export interface StylePositionAuditDraft {
  action: 'insert_style_location' | 'update_style_location';
  targetType: 'style_color_location';
  targetId: string;
  spu: string;
  color: string;
  type: 'spu' | 'color';
  oldPositions: Record<string, string | null>;
  newPositions: Record<string, string | null>;
  remark: string;
}

export interface AllocationRatioAuditDraft {
  action: 'color_ratio.updated';
  targetType: 'color_ratio';
  targetId: string;
  country: string;
  spu: string;
  color: string;
  before: null;
  after: number;
  remark: string;
}

export interface NewProductAutoPositionPlan {
  summary: {
    totalSourceOrders: number;
    eligibleNewProductOrders: number;
    eligibleNewColorOrders: number;
    stylePositionCount: number;
    colorRetentionCount: number;
    allocationRatioCount: number;
    styleRowMutationCount: number;
    allocationRowMutationCount: number;
    skippedCount: number;
    unresolvedColorCount: number;
  };
  stylePositionActions: StylePositionActionItem[];
  colorRetentionActions: ColorRetentionActionItem[];
  allocationRatioActions: AllocationRatioActionItem[];
  styleRowMutations: StyleRowMutationPlan[];
  allocationRowMutations: AllocationRowMutationPlan[];
  styleAuditDrafts: StylePositionAuditDraft[];
  allocationAuditDrafts: AllocationRatioAuditDraft[];
  skipped: AutoPositionSkippedItem[];
  unresolvedColorSkus: string[];
}

export interface PlanNewProductAutoPositionInput {
  orders: NewProductOrderInput[];
  existingStylePositions: ExistingStylePositionSnapshot[];
  existingAllocations: ExistingAllocationRatioSnapshot[];
  /** 可选 SPU -> 品类映射，新建定位行时自动补齐分类 */
  spuCategoryMap?: ReadonlyMap<string, string>;
}

/**
 * 纯函数规划器：根据飞书《新品下单&运营定价》源表与当前定位表、返单比例表存量，
 * 生成严格遵循「只补空、绝不覆盖人工值、仅已流转品牌生效、新加色仅设保留」的写入计划。
 */
export function planNewProductAutoPositioning(
  input: PlanNewProductAutoPositionInput,
): NewProductAutoPositionPlan {
  const skipped: AutoPositionSkippedItem[] = [];
  const unresolvedSkuSet = new Set<string>();

  // 1. 建立现有定位表索引；款级兜底只使用无颜色的款行，避免串用别的颜色定位。
  const posBySpu = new Map<string, ExistingStylePositionSnapshot[]>();
  const posBySpuColor = new Map<string, ExistingStylePositionSnapshot[]>();
  const styleLevelBySpu = new Map<string, ExistingStylePositionSnapshot[]>();
  for (const row of input.existingStylePositions) {
    const spu = (row.styleCode || '').trim().toUpperCase();
    if (!spu) continue;
    const list = posBySpu.get(spu) || [];
    list.push(row);
    posBySpu.set(spu, list);

    const color = (row.color || '').trim();
    if (color) {
      const scKey = `${spu}|${color}`;
      const scList = posBySpuColor.get(scKey) || [];
      scList.push(row);
      posBySpuColor.set(scKey, scList);
    } else {
      const styleList = styleLevelBySpu.get(spu) || [];
      styleList.push(row);
      styleLevelBySpu.set(spu, styleList);
    }
  }

  // 2. 建立现有返单比例表索引（仅纳入正式两段颜色键 SPU|颜色，排除历史三段 SKU 迁移行）
  const allocBySpuColor = new Map<string, ExistingAllocationRatioSnapshot>();
  const allocBySpu = new Map<string, ExistingAllocationRatioSnapshot[]>();
  for (const row of input.existingAllocations) {
    if (row.appAllocationKey !== undefined && row.appAllocationKey !== null && !isTwoSegmentAllocationKey(row.appAllocationKey)) {
      continue;
    }
    const spu = (row.spu || '').trim().toUpperCase();
    const color = (row.color || '').trim();
    if (!spu || !color) continue;
    allocBySpuColor.set(`${spu}|${color}`, row);
    const list = allocBySpu.get(spu) || [];
    list.push(row);
    allocBySpu.set(spu, list);
  }

  // 3. 过滤流转状态，拆分「新品」与「新加色」
  const eligibleNewOrders: Array<NewProductOrderInput & { spuUpper: string; cleanColor: string }> = [];
  const eligibleNewColorOrders: Array<NewProductOrderInput & { spuUpper: string; cleanColor: string }> = [];
  const unresolvedNewProductSpuCountries = new Set<string>();

  for (const order of input.orders) {
    const spuUpper = extractSpuCode(order.sku, order.spu);
    if (!spuUpper) continue;
    const status = (order.status || '').trim();
    const isNewColor = isNewColorOrderType(order.newProductType);
    const orderTypeLabel: '新品' | '新加色' = isNewColor ? '新加色' : '新品';

    if (status.includes('已作废')) {
      skipped.push({
        spu: spuUpper,
        sku: order.sku,
        color: order.color || undefined,
        orderNo: order.orderNo,
        orderType: orderTypeLabel,
        reason: 'VOIDED',
        message: '源表记录已作废，跳过',
      });
      continue;
    }

    if (status !== EFFECTIVE_AUTO_POSITION_FLOW_STATUS) {
      skipped.push({
        spu: spuUpper,
        sku: order.sku,
        color: order.color || undefined,
        orderNo: order.orderNo,
        orderType: orderTypeLabel,
        reason: 'FLOW_STATUS_NOT_READY',
        message: `流转状态为「${status || '空'}」，未达「${EFFECTIVE_AUTO_POSITION_FLOW_STATUS}」，暂不触发`,
      });
      continue;
    }

    const hasAnyQty = AUTO_POSITION_COUNTRY_META.some(
      (c) => (order.quantities[c.key] ?? 0) > 0,
    );
    if (!hasAnyQty) {
      skipped.push({
        spu: spuUpper,
        sku: order.sku,
        color: order.color || undefined,
        orderNo: order.orderNo,
        orderType: orderTypeLabel,
        reason: 'NO_ORDER_QTY',
        message: '四国下单数量均为空或 0，跳过',
      });
      continue;
    }

    const cleanColor = (order.color || '').trim();
    if (order.colorResolved === false || !cleanColor) {
      if (order.sku) unresolvedSkuSet.add(order.sku);
      skipped.push({
        spu: spuUpper,
        sku: order.sku,
        orderNo: order.orderNo,
        orderType: orderTypeLabel,
        reason: 'UNRESOLVED_COLOR',
        message: '主档暂未建档无法解析中文颜色，待主档同步后自动补齐',
      });
      if (!isNewColor) {
        for (const c of AUTO_POSITION_COUNTRY_META) {
          if ((order.quantities[c.key] ?? 0) > 0) {
            unresolvedNewProductSpuCountries.add(`${spuUpper}|${c.key}`);
          }
        }
      }
      continue;
    }

    const enriched = { ...order, spuUpper, cleanColor };
    if (isNewColor) {
      eligibleNewColorOrders.push(enriched);
    } else {
      eligibleNewOrders.push(enriched);
    }
  }

  // 4. 聚合「新品」维度：按 (SPU, countryKey) -> Map<color, totalQty>
  const newProductQtyBySpuCountry = new Map<string, Map<string, number>>();
  for (const order of eligibleNewOrders) {
    for (const c of AUTO_POSITION_COUNTRY_META) {
      const qty = order.quantities[c.key] ?? 0;
      if (qty <= 0) continue;
      const key = `${order.spuUpper}|${c.key}`;
      if (unresolvedNewProductSpuCountries.has(key)) continue;
      let colorMap = newProductQtyBySpuCountry.get(key);
      if (!colorMap) {
        colorMap = new Map<string, number>();
        newProductQtyBySpuCountry.set(key, colorMap);
      }
      colorMap.set(order.cleanColor, (colorMap.get(order.cleanColor) || 0) + qty);
    }
  }

  // 聚合「新加色」维度：按 (SPU, color, countryKey) -> totalQty
  const newColorQtyBySpuColorCountry = new Map<string, number>();
  for (const order of eligibleNewColorOrders) {
    for (const c of AUTO_POSITION_COUNTRY_META) {
      const qty = order.quantities[c.key] ?? 0;
      if (qty <= 0) continue;
      const key = `${order.spuUpper}|${order.cleanColor}|${c.key}`;
      newColorQtyBySpuColorCountry.set(key, (newColorQtyBySpuColorCountry.get(key) || 0) + qty);
    }
  }

  // 辅助读取某 SPU 在某国已有的有效款式定位
  const getExistingSpuStyleTier = (spu: string, meta: CountryMeta): string | null => {
    const rows = posBySpu.get(spu) || [];
    for (const r of rows) {
      const val = normalizeEffectivePositionValue(r[meta.styleCol]);
      if (val) return val;
    }
    return null;
  };

  // 辅助读取某 (SPU, color) 在某国已有的有效产品定位（仅颜色级）
  const getExistingColorProductPos = (spu: string, color: string, meta: CountryMeta): string | null => {
    const rows = posBySpuColor.get(`${spu}|${color}`) || [];
    for (const r of rows) {
      const val = normalizeEffectivePositionValue(r[meta.productCol]);
      if (val) return val;
    }
    return null;
  };
  // 颜色级优先、款级兜底，用于识别继承下来的淘汰定位，避免在颜色级再写「保留」覆盖。
  const getEffectiveColorPosition = (
    spu: string,
    color: string,
    meta: CountryMeta,
    column: CountryMeta['productCol'] | CountryMeta['styleCol'],
  ): string | null => {
    for (const r of posBySpuColor.get(`${spu}|${color}`) || []) {
      const val = normalizeEffectivePositionValue(r[column]);
      if (val) return val;
    }
    for (const r of styleLevelBySpu.get(spu) || []) {
      const val = normalizeEffectivePositionValue(r[column]);
      if (val) return val;
    }
    return null;
  };
  const isColorObsoleteInCountry = (spu: string, color: string, meta: CountryMeta): boolean => {
    const stylePos = getEffectiveColorPosition(spu, color, meta, meta.styleCol);
    const productPos = getEffectiveColorPosition(spu, color, meta, meta.productCol);
    return /淘汰|不返单/.test(`${stylePos ?? ''} ${productPos ?? ''}`);
  };

  // 辅助检查某 (SPU, country) 在返单比例表是否已有任何已确认比例
  const hasAnyConfirmedRatio = (spu: string, meta: CountryMeta): boolean => {
    const rows = allocBySpu.get(spu) || [];
    return rows.some((r) => parseNullableRatio(r[meta.ratioCol]) !== null);
  };

  // 5. 规划动作集合
  const stylePositionActions: StylePositionActionItem[] = [];
  const colorRetentionActions: ColorRetentionActionItem[] = [];
  const allocationRatioActions: AllocationRatioActionItem[] = [];

  // 记录需要设置款式定位为「新品」的 SPU -> Set<CountryMeta>
  const plannedNewStyleCountries = new Map<string, Set<CountryMeta>>();
  // 记录需要设置颜色产品定位为「保留」的 (SPU|color) -> Map<CountryMeta, { orderType, orderQty }>
  const plannedColorRetentions = new Map<
    string,
    { spu: string; color: string; countries: Map<CountryMeta, { orderType: '新品' | '新加色'; orderQty: number }> }
  >();
  // 记录需要写入返单比例的 (SPU|color) -> Map<CountryMeta, { ratio, orderQty }>
  const plannedAllocations = new Map<
    string,
    { spu: string; color: string; countries: Map<CountryMeta, { ratio: number; orderQty: number }> }
  >();

  // 5.1 处理「新品」：款式定位=新品、颜色=保留、返单比例=首单计算比例
  const sortedSpuCountries = Array.from(newProductQtyBySpuCountry.keys()).sort();
  for (const spuCountryKey of sortedSpuCountries) {
    const [spu, countryKey] = spuCountryKey.split('|') as [string, SupportedCountryKey];
    const meta = AUTO_POSITION_COUNTRY_META.find((c) => c.key === countryKey)!;
    const colorQtyMap = newProductQtyBySpuCountry.get(spuCountryKey)!;
    const sortedColors = Array.from(colorQtyMap.keys()).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const totalOrderQty = sortedColors.reduce((sum, col) => sum + (colorQtyMap.get(col) || 0), 0);

    // (a) 款式定位：仅补空，绝不覆盖已有有效定位
    const existingStyleTier = getExistingSpuStyleTier(spu, meta);
    if (existingStyleTier) {
      skipped.push({
        spu,
        country: meta.countryName,
        orderType: '新品',
        reason: 'ALREADY_STYLE_POSITIONED',
        message: `该款在${meta.countryName}已有款式定位「${existingStyleTier}」，保持不变`,
      });
    } else {
      const spuExistsInPos = (posBySpu.get(spu)?.length || 0) > 0;
      let countrySet = plannedNewStyleCountries.get(spu);
      if (!countrySet) {
        countrySet = new Set();
        plannedNewStyleCountries.set(spu, countrySet);
      }
      countrySet.add(meta);
      stylePositionActions.push({
        spu,
        countryKey: meta.key,
        countryName: meta.countryName,
        before: null,
        after: AUTO_POSITION_STYLE_TIER,
        mode: spuExistsInPos ? 'update' : 'create',
        totalOrderQty,
      });
    }

    // (b) 颜色产品定位：有下单数量的颜色仅补空设为「保留」
    for (const color of sortedColors) {
      const orderQty = colorQtyMap.get(color) || 0;
      const existingProductPos = getExistingColorProductPos(spu, color, meta);
      // 款级已淘汰时不能在颜色级补写「保留」；已有定位一律保持不变。
      const inheritedObsoletePos = existingProductPos ? null :
        isColorObsoleteInCountry(spu, color, meta)
          ? getEffectiveColorPosition(spu, color, meta, meta.productCol) ?? '淘汰'
          : null;
      if (existingProductPos || inheritedObsoletePos) {
        skipped.push({
          spu,
          color,
          country: meta.countryName,
          orderType: '新品',
          reason: 'ALREADY_COLOR_POSITIONED',
          message: `该款色在${meta.countryName}已有产品定位「${existingProductPos || inheritedObsoletePos}」，保持不变`,
        });
      } else {
        const scKey = `${spu}|${color}`;
        const colorExistsInPos = (posBySpuColor.get(scKey)?.length || 0) > 0;
        let entry = plannedColorRetentions.get(scKey);
        if (!entry) {
          entry = { spu, color, countries: new Map() };
          plannedColorRetentions.set(scKey, entry);
        }
        entry.countries.set(meta, { orderType: '新品', orderQty });
        colorRetentionActions.push({
          spu,
          color,
          countryKey: meta.key,
          countryName: meta.countryName,
          orderType: '新品',
          orderQty,
          before: null,
          after: AUTO_POSITION_COLOR_STATUS,
          mode: colorExistsInPos ? 'update' : 'create',
        });
      }
    }

    // (c) 返单比例：仅当该款在该国尚无任何确认比例时，整组写入有下单保留色（合计 100.00%）
    if (hasAnyConfirmedRatio(spu, meta)) {
      skipped.push({
        spu,
        country: meta.countryName,
        orderType: '新品',
        reason: 'ALREADY_CONFIRMED_RATIO',
        message: `该款在${meta.countryName}已存在人工确认比例，绝不覆盖`,
      });
    } else {
      // 首单比例只分配给在售色；淘汰色既不参与分母也不写入比例。
      const ratioColors = sortedColors.filter((color) => !isColorObsoleteInCountry(spu, color, meta));
      const ratioMap = calculateCountryRatiosForColors(
        ratioColors.map((color) => ({ color, quantity: colorQtyMap.get(color) || 0 })),
      );
      for (const color of ratioColors) {
        const ratio = ratioMap.get(color);
        if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) continue;
        const scKey = `${spu}|${color}`;
        const existsInAlloc = allocBySpuColor.has(scKey);
        let entry = plannedAllocations.get(scKey);
        if (!entry) {
          entry = { spu, color, countries: new Map() };
          plannedAllocations.set(scKey, entry);
        }
        entry.countries.set(meta, { ratio, orderQty: colorQtyMap.get(color) || 0 });
        allocationRatioActions.push({
          spu,
          color,
          countryKey: meta.key,
          countryName: meta.countryName,
          orderQty: colorQtyMap.get(color) || 0,
          ratio,
          mode: existsInAlloc ? 'update' : 'create',
        });
      }
    }
  }

  // 5.2 处理「新加色」（Q1 确认：仅把有下单数量的对应颜色设为保留，不动款式定位和返单比例）
  const sortedNewColorKeys = Array.from(newColorQtyBySpuColorCountry.keys()).sort();
  for (const key of sortedNewColorKeys) {
    const [spu, color, countryKey] = key.split('|') as [string, string, SupportedCountryKey];
    const meta = AUTO_POSITION_COUNTRY_META.find((c) => c.key === countryKey)!;
    const orderQty = newColorQtyBySpuColorCountry.get(key) || 0;
    const scKey = `${spu}|${color}`;

    skipped.push({
      spu,
      color,
      country: meta.countryName,
      orderType: '新加色',
      reason: 'NEW_COLOR_STYLE_AND_RATIO_EXCLUDED',
      message: '新加色不改写款式定位、不自动写入返单比例，仅检查颜色保留状态',
    });

    // 若同批「新品」已规划该 (SPU, color, country)，跳过重复
    if (plannedColorRetentions.get(scKey)?.countries.has(meta)) continue;

    const existingProductPos = getExistingColorProductPos(spu, color, meta);
    const inheritedObsoletePos = existingProductPos ? null :
      isColorObsoleteInCountry(spu, color, meta)
        ? getEffectiveColorPosition(spu, color, meta, meta.productCol) ?? '淘汰'
        : null;
    if (existingProductPos || inheritedObsoletePos) {
      skipped.push({
        spu,
        color,
        country: meta.countryName,
        orderType: '新加色',
        reason: 'ALREADY_COLOR_POSITIONED',
        message: `新加色在${meta.countryName}已有产品定位「${existingProductPos || inheritedObsoletePos}」，保持不变`,
      });
    } else {
      const colorExistsInPos = (posBySpuColor.get(scKey)?.length || 0) > 0;
      let entry = plannedColorRetentions.get(scKey);
      if (!entry) {
        entry = { spu, color, countries: new Map() };
        plannedColorRetentions.set(scKey, entry);
      }
      entry.countries.set(meta, { orderType: '新加色', orderQty });
      colorRetentionActions.push({
        spu,
        color,
        countryKey: meta.key,
        countryName: meta.countryName,
        orderType: '新加色',
        orderQty,
        before: null,
        after: AUTO_POSITION_COLOR_STATUS,
        mode: colorExistsInPos ? 'update' : 'create',
      });
    }
  }

  // 6. 生成定位表物理行变更计划（合并同 ID 的更新，避免对同一行重复写入）
  const updateRowMap = new Map<string, StyleRowMutationPlan>();
  const createRowMap = new Map<string, StyleRowMutationPlan>();

  const ensureUpdateRow = (row: ExistingStylePositionSnapshot): StyleRowMutationPlan => {
    let plan = updateRowMap.get(row.id);
    if (!plan) {
      plan = {
        mode: 'update',
        id: row.id,
        baseRecordId: row.baseRecordId ?? null,
        styleCode: row.styleCode,
        color: row.color || '',
        appSku: row.appSku ?? null,
        category: row.category ?? null,
        dbPatch: {},
        bitableFields: {},
      };
      updateRowMap.set(row.id, plan);
    }
    return plan;
  };

  // 6.1 已有定位行传播款式定位 = 新品
  for (const [spu, countrySet] of plannedNewStyleCountries.entries()) {
    const existingRows = posBySpu.get(spu) || [];
    for (const row of existingRows) {
      for (const meta of countrySet) {
        if (isMissingPositionValue(row[meta.styleCol])) {
          const plan = ensureUpdateRow(row);
          plan.dbPatch[meta.styleCol] = AUTO_POSITION_STYLE_TIER;
          plan.bitableFields[meta.styleField] = AUTO_POSITION_STYLE_TIER;
        }
      }
    }
  }

  // 6.2 款色级保留：已有款色行原地更新；无款色行则新建一条 (SPU, color, appSku=null) 款色级行
  for (const [scKey, entry] of plannedColorRetentions.entries()) {
    const existingColorRows = posBySpuColor.get(scKey) || [];
    if (existingColorRows.length > 0) {
      for (const row of existingColorRows) {
        for (const meta of entry.countries.keys()) {
          if (isMissingPositionValue(row[meta.productCol])) {
            const plan = ensureUpdateRow(row);
            plan.dbPatch[meta.productCol] = AUTO_POSITION_COLOR_STATUS;
            plan.bitableFields[meta.productField] = AUTO_POSITION_COLOR_STATUS;
          }
        }
      }
    } else {
      const dbPatch: Partial<Record<StyleColKey | ProductColKey, string>> = {};
      const bitableFields: Record<string, string> = {
        款号: entry.spu,
        颜色: entry.color,
      };
      const spuCategory =
        posBySpu.get(entry.spu)?.find((r) => r.category)?.category ||
        input.spuCategoryMap?.get(entry.spu) ||
        null;
      if (spuCategory) {
        bitableFields['分类'] = spuCategory;
      }

      const spuNewCountries = plannedNewStyleCountries.get(entry.spu);
      for (const meta of AUTO_POSITION_COUNTRY_META) {
        // 款式定位：新加色绝不写入「新品」，仅继承已有款级有效定位；未维护国家留空(null/省略)，绝不写 "-" 避免截断跨层继承
        const resolvedStylePos = spuNewCountries?.has(meta)
          ? AUTO_POSITION_STYLE_TIER
          : getExistingSpuStyleTier(entry.spu, meta);
        const resolvedProductPos = entry.countries.has(meta)
          ? AUTO_POSITION_COLOR_STATUS
          : null;
        if (resolvedStylePos) {
          dbPatch[meta.styleCol] = resolvedStylePos;
          bitableFields[meta.styleField] = resolvedStylePos;
        }
        if (resolvedProductPos) {
          dbPatch[meta.productCol] = resolvedProductPos;
          bitableFields[meta.productField] = resolvedProductPos;
        }
      }

      createRowMap.set(scKey, {
        mode: 'create',
        styleCode: entry.spu,
        color: entry.color,
        appSku: null,
        category: spuCategory,
        dbPatch,
        bitableFields,
      });
    }
  }

  // 6.3 兜底：若某 SPU 需要设为新品，但该 SPU 既无已有定位行、也无新建款色行（例如全部颜色已跳过），创建款级行
  for (const [spu, countrySet] of plannedNewStyleCountries.entries()) {
    const hasAnyRow =
      (posBySpu.get(spu)?.length || 0) > 0 ||
      Array.from(createRowMap.values()).some((r) => r.styleCode === spu);
    if (!hasAnyRow) {
      const dbPatch: Partial<Record<StyleColKey | ProductColKey, string>> = {};
      const bitableFields: Record<string, string> = { 款号: spu };
      const spuCategory = input.spuCategoryMap?.get(spu) || null;
      if (spuCategory) bitableFields['分类'] = spuCategory;
      for (const meta of AUTO_POSITION_COUNTRY_META) {
        if (countrySet.has(meta)) {
          dbPatch[meta.styleCol] = AUTO_POSITION_STYLE_TIER;
          bitableFields[meta.styleField] = AUTO_POSITION_STYLE_TIER;
        }
      }
      createRowMap.set(`${spu}|`, {
        mode: 'create',
        styleCode: spu,
        color: '',
        appSku: null,
        category: spuCategory,
        dbPatch,
        bitableFields,
      });
    }
  }

  const styleRowMutations = [...updateRowMap.values(), ...createRowMap.values()];

  // 7. 生成返单比例表物理行变更计划
  const allocationRowMutations: AllocationRowMutationPlan[] = [];
  for (const [scKey, entry] of plannedAllocations.entries()) {
    const existing = allocBySpuColor.get(scKey);
    const dbPatch: Partial<Record<RatioColKey, string>> = {};
    const bitableFields: Record<string, unknown> = existing
      ? {}
      : {
          分摊键: scKey,
          SPU: entry.spu,
          颜色: entry.color,
          说明: '新品自动同步首单比例',
        };
    for (const [meta, info] of entry.countries.entries()) {
      dbPatch[meta.ratioCol] = String(info.ratio);
      bitableFields[meta.ratioField] = info.ratio;
    }
    allocationRowMutations.push({
      mode: existing ? 'update' : 'create',
      id: existing?.id,
      baseRecordId: existing?.baseRecordId ?? null,
      allocationKey: scKey,
      spu: entry.spu,
      color: entry.color,
      dbPatch,
      bitableFields,
    });
  }

  // 8. 生成维护页历史可识别的标准审计草稿
  const styleAuditDrafts: StylePositionAuditDraft[] = [];
  for (const [spu, countrySet] of plannedNewStyleCountries.entries()) {
    const spuExists = (posBySpu.get(spu)?.length || 0) > 0;
    const oldPositions: Record<string, string | null> = {};
    const newPositions: Record<string, string | null> = {};
    const changedCountryNames: string[] = [];
    for (const meta of AUTO_POSITION_COUNTRY_META) {
      const oldTier = getExistingSpuStyleTier(spu, meta);
      const newTier = countrySet.has(meta) ? AUTO_POSITION_STYLE_TIER : oldTier;
      oldPositions[meta.oldSpuKey] = oldTier;
      newPositions[meta.oldSpuKey] = newTier;
      if (countrySet.has(meta)) changedCountryNames.push(meta.shortName);
    }
    styleAuditDrafts.push({
      action: spuExists ? 'update_style_location' : 'insert_style_location',
      targetType: 'style_color_location',
      targetId: spu,
      spu,
      color: '',
      type: 'spu',
      oldPositions,
      newPositions,
      remark: `新品自动定位：已流转品牌且有下单数量（${changedCountryNames.join('/')}），自动设为新品`,
    });
  }

  for (const [scKey, entry] of plannedColorRetentions.entries()) {
    const colorExists = (posBySpuColor.get(scKey)?.length || 0) > 0;
    const oldPositions: Record<string, string | null> = {};
    const newPositions: Record<string, string | null> = {};
    const changedCountryNames: string[] = [];
    let hasNewColor = false;
    let hasNewProduct = false;
    for (const meta of AUTO_POSITION_COUNTRY_META) {
      const oldStatus = getExistingColorProductPos(entry.spu, entry.color, meta);
      const planned = entry.countries.get(meta);
      const newStatus = planned ? AUTO_POSITION_COLOR_STATUS : oldStatus;
      oldPositions[meta.oldSkuKey] = oldStatus;
      newPositions[meta.oldSkuKey] = newStatus;
      if (planned) {
        changedCountryNames.push(meta.shortName);
        if (planned.orderType === '新加色') hasNewColor = true;
        else hasNewProduct = true;
      }
    }
    const sourceTag = hasNewColor && !hasNewProduct ? '新加色' : hasNewColor ? '新品/新加色' : '新品';
    styleAuditDrafts.push({
      action: colorExists ? 'update_style_location' : 'insert_style_location',
      targetType: 'style_color_location',
      targetId: scKey,
      spu: entry.spu,
      color: entry.color,
      type: 'color',
      oldPositions,
      newPositions,
      remark: `新品自动定位（${sourceTag}）：已流转品牌且有下单数量（${changedCountryNames.join('/')}），自动设为保留`,
    });
  }

  const allocationAuditDrafts: AllocationRatioAuditDraft[] = allocationRatioActions.map((item) => ({
    action: 'color_ratio.updated',
    targetType: 'color_ratio',
    targetId: `${item.countryName}|${item.spu}|${item.color}`,
    country: item.countryName,
    spu: item.spu,
    color: item.color,
    before: null,
    after: item.ratio,
    remark: `新品自动定位：已流转品牌首单数量 ${item.orderQty}，自动填入新品比例`,
  }));

  return {
    summary: {
      totalSourceOrders: input.orders.length,
      eligibleNewProductOrders: eligibleNewOrders.length,
      eligibleNewColorOrders: eligibleNewColorOrders.length,
      stylePositionCount: stylePositionActions.length,
      colorRetentionCount: colorRetentionActions.length,
      allocationRatioCount: allocationRatioActions.length,
      styleRowMutationCount: styleRowMutations.length,
      allocationRowMutationCount: allocationRowMutations.length,
      skippedCount: skipped.length,
      unresolvedColorCount: unresolvedSkuSet.size,
    },
    stylePositionActions,
    colorRetentionActions,
    allocationRatioActions,
    styleRowMutations,
    allocationRowMutations,
    styleAuditDrafts,
    allocationAuditDrafts,
    skipped,
    unresolvedColorSkus: Array.from(unresolvedSkuSet).sort(),
  };
}
