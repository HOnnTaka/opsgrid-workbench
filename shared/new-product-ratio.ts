/**
 * 新品下单计算颜色比例契约与纯算法模型 (New Product Order Color Ratio Allocation)
 *
 * 业务口径与不变量：
 * 1. 来源：多维表格《新品下单&品牌视觉协作》-《新品下单&运营定价》(tbl_demo_new_orders)
 * 2. 目标：多维表格《返单比例》(tbl_demo_allocations) / PostgreSQL 镜像表 sku_return_allocation_ratio
 * 3. 严格遵循 ADR-0007 运营确认权威：若目标表已存在该款色（分摊键），绝不覆盖，仅新增；
 * 4. 0 与 null 严格隔离：某国无下单或总量为 0 时比例为 null（不得输出 0，在写入 Bitable 时省略对应 Key）；
 * 5. 100.00% 尾差吸收：某国总下单量 > 0 时，有效颜色比例之后精确为 1.0000（四位小数，最后一个有效颜色吸收尾差）。
 */

export const SUPPORTED_RATIO_COUNTRIES = [
  { key: 'indonesia', name: '印尼', bitableField: '印尼确认比例', orderQtyField: '印尼下单数量' },
  { key: 'philippines', name: '菲律宾', bitableField: '菲律宾确认比例', orderQtyField: '菲律宾下单数量' },
  { key: 'thailand', name: '泰国', bitableField: '泰国确认比例', orderQtyField: '泰国下单数量' },
  { key: 'malaysia', name: '马来', bitableField: '马来确认比例', orderQtyField: '马来下单数量' },
] as const;

export type SupportedCountryKey = (typeof SUPPORTED_RATIO_COUNTRIES)[number]['key'];

export interface NewProductOrderInput {
  recordId?: string;
  orderNo?: string;
  spu: string;
  sku: string;
  color: string;
  /** 是否成功从主档解析出中文颜色；旧调用缺省视为 true */
  colorResolved?: boolean;
  /** 流转状态：如 待确认 / 运营确认中 / 审核通过 / 已下单 / 已流转品牌 / 已作废 */
  status?: string;
  /** 新品类型：新品 / 新加色 */
  newProductType?: string;
  /** 下单状态：待下单 / 已下单 */
  orderStatus?: string;
  /** 下单完成时间（ISO 或时间戳文本） */
  orderCompletedAt?: string | null;
  /** 记录创建时间（ISO 或时间戳文本） */
  createdAt?: string | null;
  quantities: {
    indonesia?: number | null;
    philippines?: number | null;
    thailand?: number | null;
    malaysia?: number | null;
  };
}

/**
 * 判断是否属于「新加色」类型（老款追加单色，不应混入首单新品比例测算或改写款式定位）
 */
export function isNewColorOrderType(newProductType?: string | null): boolean {
  return extractBitableText(newProductType) === '新加色';
}

/**
 * 从 SKU 编码提取色号段（兼容 2 段式 SPU-色号 与 3 段式 SPU-色号-尺码）
 * 例如：AST-101-275-36 -> 275；AST-102-Q01 -> Q01
 */
export function extractSkuColorCode(sku: string, explicitSpu?: string | null): string {
  const cleanSku = extractBitableText(sku).toUpperCase();
  if (!cleanSku) return '';
  const spu = extractSpuCode(cleanSku, explicitSpu);
  if (spu && cleanSku.startsWith(`${spu}-`)) {
    const rest = cleanSku.slice(spu.length + 1);
    const firstDash = rest.indexOf('-');
    return firstDash > 0 ? rest.slice(0, firstDash) : rest;
  }
  const parts = cleanSku.split('-').filter(Boolean);
  if (parts.length >= 2) {
    return parts[1];
  }
  return '';
}

export interface CalculatedColorRatioRecord {
  allocationKey: string;
  spu: string;
  color: string;
  indonesiaRatio: number | null;
  philippineRatio: number | null;
  thaiRatio: number | null;
  malayRatio: number | null;
  description: string;
}

export interface BitableAddRecordPayload {
  fields: Record<string, unknown>;
}

/**
 * 健壮的多维表格文本提取辅助函数
 * 兼容多维表格 Formula 包装对象 ({ bizType, value })、文本段落数组 ([{ type, text }])、
 * 单选/多选标签数组 (['已下单'])、普通字符串及其他嵌套形态，防范 "[object Object]" 污染。
 */
export function extractBitableText(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') {
    const s = val.trim();
    return s.startsWith('[object ') ? '' : s;
  }
  if (typeof val === 'number') return String(val).trim();
  if (Array.isArray(val)) {
    return val
      .map((item) => extractBitableText(item))
      .filter(Boolean)
      .join('')
      .trim();
  }
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if ('value' in rec) {
      return extractBitableText(rec.value);
    }
    if ('text' in rec) {
      return extractBitableText(rec.text);
    }
    if ('name' in rec) {
      return extractBitableText(rec.name);
    }
  }
  return '';
}

/**
 * 健壮的多维表格数值解析辅助函数
 * 支持解包数字对象、数字数组、数值字符串，无效或空值安全回退为 null。
 */
export function parseBitableNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const s = val.trim();
    if (s === '') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  if (Array.isArray(val) && val.length > 0) {
    return parseBitableNumber(val[0]);
  }
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if ('value' in rec) {
      return parseBitableNumber(rec.value);
    }
  }
  return null;
}

/**
 * 款号提取辅助函数（优先取显式款号，缺省时从 SKU-前缀切割）
 */
export function extractSpuCode(sku: string, explicitSpu?: string | null): string {
  const cleanExplicit = extractBitableText(explicitSpu);
  if (cleanExplicit && !cleanExplicit.toUpperCase().startsWith('[OBJECT')) {
    return cleanExplicit.toUpperCase();
  }
  const cleanSku = extractBitableText(sku).toUpperCase();
  const dashIndex = cleanSku.indexOf('-');
  return dashIndex > 0 ? cleanSku.slice(0, dashIndex) : cleanSku;
}

/**
 * 格式化数值，保留 4 位小数，避免浮点数精度抖动
 */
export function roundTo4Decimals(value: number): number {
  return Number(Math.round(Number(`${value}e+4`)) + 'e-4');
}

/**
 * 为单个国家的某款各个颜色计算下单占比并吸收尾差
 * - 若总量 <= 0，返回所有颜色对应比例均为 null
 * - 若总量 > 0，有效颜色比例之和严格调平至 1.0000
 */
export function calculateCountryRatiosForColors(
  colorQuantities: Array<{ color: string; quantity: number | null | undefined }>,
): Map<string, number | null> {
  const result = new Map<string, number | null>();
  if (!colorQuantities.length) return result;

  // 1. 统计总数并标记有效颜色
  let totalQty = 0;
  const validColors: Array<{ color: string; qty: number }> = [];

  for (const item of colorQuantities) {
    const qty = typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity >= 0
      ? item.quantity
      : 0;
    if (qty > 0) {
      totalQty += qty;
      validColors.push({ color: item.color, qty });
    }
  }

  // 2. 若总量为 0，所有颜色在该国均设为 null（未下单，不产生初始比例）
  if (totalQty <= 0) {
    for (const item of colorQuantities) {
      result.set(item.color, null);
    }
    return result;
  }

  // 3. 有下单量的情况：无下单的颜色设为 0，有下单的按比例分配并吸收尾差
  const zeroColors = colorQuantities.filter((item) => {
    const qty = typeof item.quantity === 'number' ? item.quantity : 0;
    return qty <= 0;
  });
  for (const item of zeroColors) {
    result.set(item.color, 0);
  }

  // 按颜色名称排序保证确定性
  validColors.sort((a, b) => a.color.localeCompare(b.color, 'zh-CN'));

  let accumulated = 0;
  for (let i = 0; i < validColors.length; i++) {
    const isLast = i === validColors.length - 1;
    if (isLast) {
      // 最后一个有效颜色吸收浮点尾差，确保总和精确为 1.0000
      const lastRatio = roundTo4Decimals(Math.max(0, 1.0 - accumulated));
      result.set(validColors[i].color, lastRatio);
    } else {
      const rawRatio = validColors[i].qty / totalQty;
      const ratio = roundTo4Decimals(rawRatio);
      accumulated = roundTo4Decimals(accumulated + ratio);
      result.set(validColors[i].color, ratio);
    }
  }

  return result;
}

/**
 * 核心聚合计算函数：按款号分组，计算各颜色在四国的下单比例
 */
export function calculateNewProductColorRatios(
  orders: NewProductOrderInput[],
): CalculatedColorRatioRecord[] {
  // 1. 过滤已作废、新加色及未解析出中文颜色的数据，推导款号与颜色
  const validOrders = orders.filter((o) => {
    const isCanceled = o.status?.includes('已作废');
    const isNewColor = isNewColorOrderType(o.newProductType);
    const spu = extractSpuCode(o.sku, o.spu);
    return !isCanceled && !isNewColor && o.colorResolved !== false && Boolean(spu) && Boolean(o.color?.trim());
  });

  // 2. 按 SPU 分组
  const spuGroupMap = new Map<string, Map<string, { indonesia: number; philippines: number; thailand: number; malaysia: number }>>();

  for (const order of validOrders) {
    const spu = extractSpuCode(order.sku, order.spu);
    const color = order.color.trim();
    if (!spuGroupMap.has(spu)) {
      spuGroupMap.set(spu, new Map());
    }
    const colorMap = spuGroupMap.get(spu)!;
    const current = colorMap.get(color) || { indonesia: 0, philippines: 0, thailand: 0, malaysia: 0 };

    current.indonesia += Math.max(0, order.quantities.indonesia || 0);
    current.philippines += Math.max(0, order.quantities.philippines || 0);
    current.thailand += Math.max(0, order.quantities.thailand || 0);
    current.malaysia += Math.max(0, order.quantities.malaysia || 0);

    colorMap.set(color, current);
  }

  // 3. 对每个 SPU 下的各个国家分别计算比例
  const results: CalculatedColorRatioRecord[] = [];

  for (const [spu, colorMap] of spuGroupMap.entries()) {
    const colors = Array.from(colorMap.keys()).sort((a, b) => a.localeCompare(b, 'zh-CN'));

    const indoList = colors.map((c) => ({ color: c, quantity: colorMap.get(c)!.indonesia }));
    const philList = colors.map((c) => ({ color: c, quantity: colorMap.get(c)!.philippines }));
    const thaiList = colors.map((c) => ({ color: c, quantity: colorMap.get(c)!.thailand }));
    const myList = colors.map((c) => ({ color: c, quantity: colorMap.get(c)!.malaysia }));

    const indoRatios = calculateCountryRatiosForColors(indoList);
    const philRatios = calculateCountryRatiosForColors(philList);
    const thaiRatios = calculateCountryRatiosForColors(thaiList);
    const myRatios = calculateCountryRatiosForColors(myList);

    for (const color of colors) {
      results.push({
        allocationKey: `${spu}|${color}`,
        spu,
        color,
        indonesiaRatio: indoRatios.get(color) ?? null,
        philippineRatio: philRatios.get(color) ?? null,
        thaiRatio: thaiRatios.get(color) ?? null,
        malayRatio: myRatios.get(color) ?? null,
        description: '首次新品比例',
      });
    }
  }

  return results;
}

/**
 * 组装外部多维表格 batchAddRecords Payload
 * 核心不变量：若某国比例为 null，绝对不在 fields 中放入该 Key，确保多维表格中保持为空且不触发清空报错
 */
export function buildBitableAddRecordsPayload(
  records: CalculatedColorRatioRecord[],
): BitableAddRecordPayload[] {
  return records.map((record) => {
    const fields: Record<string, unknown> = {
      分摊键: record.allocationKey,
      SPU: record.spu,
      颜色: record.color,
      说明: record.description,
    };

    if (typeof record.indonesiaRatio === 'number') {
      fields['印尼确认比例'] = record.indonesiaRatio;
    }
    if (typeof record.philippineRatio === 'number') {
      fields['菲律宾确认比例'] = record.philippineRatio;
    }
    if (typeof record.thaiRatio === 'number') {
      fields['泰国确认比例'] = record.thaiRatio;
    }
    if (typeof record.malayRatio === 'number') {
      fields['马来确认比例'] = record.malayRatio;
    }

    return { fields };
  });
}

/**
 * 国家名称标准化辅助函数，适配看板全称与多维表简称
 */
export function normalizeCountryName(country: string): string {
  const trimmed = (country || '').trim();
  if (/泰|thailand|th/i.test(trimmed)) return '泰国';
  if (/菲|philippines|ph/i.test(trimmed)) return '菲律宾';
  if (/印尼|indonesia|id/i.test(trimmed)) return '印度尼西亚';
  if (/马|malaysia|my/i.test(trimmed)) return '马来西亚';
  return trimmed;
}

/**
 * 根据国家名称从测算记录中安全提取对应国家的新品比例
 */
export function getCalculatedRatioForCountry(
  record: CalculatedColorRatioRecord,
  country: string,
): number | null {
  const c = normalizeCountryName(country);
  switch (c) {
    case '泰国':
      return typeof record.thaiRatio === 'number' ? record.thaiRatio : null;
    case '菲律宾':
      return typeof record.philippineRatio === 'number' ? record.philippineRatio : null;
    case '印度尼西亚':
      return typeof record.indonesiaRatio === 'number' ? record.indonesiaRatio : null;
    case '马来西亚':
      return typeof record.malayRatio === 'number' ? record.malayRatio : null;
    default:
      return null;
  }
}

