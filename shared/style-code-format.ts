/**
 * V10 款号/SKU 展示大小写契约与补货通用排序工具（I1 / I2）。
 *
 * 规则真相源：
 * - 内部查表、join、排序键一律使用 `normalizeStyleLookupKey`（全大写去首尾空白）；
 * - 仅在最终展示输出层将指定白名单款式转换为 `asT...`（前 2 位小写，第 3 位 T 大写）。
 */

/** 指定必须展示 `asT...`（前 2 小写 + 第 3 位 T 大写）的 22 个虚构示例款号全集。 */
export const LOWERCASE_DISPLAY_STYLE_SET: ReadonlySet<string> = new Set([
  'AST101',
  'AST102',
  'AST103',
  'AST104',
  'AST105',
  'AST106',
  'AST107',
  'AST108',
  'AST109',
  'AST110',
  'AST111',
  'AST112',
  'AST113',
  'AST114',
  'AST115',
  'AST116',
  'AST117',
  'AST118',
  'AST119',
  'AST120',
  'AST121',
  'AST122',
]);

const WHITELIST_UPPERCASE_SPU_PATTERN =
  /(?<![A-Za-z0-9])(AST1(?:0[1-9]|1[0-9]|2[0-2]))(?![0-9])/g;

/** 标准化用于内部查表、join 与分组的款号键（全大写去空白）。 */
export function normalizeStyleLookupKey(spu: unknown): string {
  return String(spu ?? '')
    .trim()
    .toUpperCase();
}

/**
 * 展示层款号格式化：命中白名单返回 `asT` + 后缀（第 3 位 T 保持大写），
 * 非白名单返回标准化大写去空值。
 */
export function formatDisplayStyleCode(styleCode: unknown): string {
  const upper = normalizeStyleLookupKey(styleCode);
  if (!upper) return '';
  if (LOWERCASE_DISPLAY_STYLE_SET.has(upper)) {
    return `asT${upper.slice(3)}`;
  }
  return upper;
}

/**
 * 展示层 SKU 格式化：拆分款号前缀（首个 `-` 之前），
 * 若款号前缀命中白名单则前 2 位小写 + 第 3 位 `T` 大写并保留后续后缀；
 * 非白名单返回全大写去空值。
 */
export function formatDisplaySkuCode(sku: unknown): string {
  const trimmed = String(sku ?? '').trim();
  if (!trimmed) return '';
  const dashIdx = trimmed.indexOf('-');
  if (dashIdx >= 0) {
    const rawStyle = trimmed.slice(0, dashIdx);
    const suffix = trimmed.slice(dashIdx);
    const styleUpper = rawStyle.trim().toUpperCase();
    if (LOWERCASE_DISPLAY_STYLE_SET.has(styleUpper)) {
      return `asT${styleUpper.slice(3)}${suffix.toUpperCase()}`;
    }
    return trimmed.toUpperCase();
  }
  const upper = trimmed.toUpperCase();
  if (LOWERCASE_DISPLAY_STYLE_SET.has(upper)) {
    return `asT${upper.slice(3)}`;
  }
  return upper;
}

/**
 * 扫描展示文本或导出表格字符串中是否残留白名单款号的大写 `AST1xx` 形态，
 * 返回按出现顺序去重的违规大写款号列表（正常 `asT...` 不会命中）。
 */
export function assertNoUppercaseWhitelistSpu(text: string): string[] {
  const source = String(text ?? '');
  if (!source) return [];
  const hits: string[] = [];
  const seen = new Set<string>();
  const regex = new RegExp(WHITELIST_UPPERCASE_SPU_PATTERN.source, 'g');
  let match: RegExpExecArray | null = regex.exec(source);
  while (match !== null) {
    const code = match[1];
    if (!seen.has(code)) {
      seen.add(code);
      hits.push(code);
    }
    match = regex.exec(source);
  }
  return hits;
}

function extractLeadingSizeInteger(size: unknown): number | null {
  const text = String(size ?? '').trim();
  if (!text) return null;
  const match = text.match(/(\d+)/);
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) ? value : null;
}

/**
 * V10 尺码升序比较器：优先提取首个整数按数值升序（35 < 36 < ... < 45），
 * 数字相同或均无数字时回落 `localeCompare`。
 */
export function compareReplenishmentSizesAsc(a: unknown, b: unknown): number {
  const numA = extractLeadingSizeInteger(a);
  const numB = extractLeadingSizeInteger(b);
  if (numA !== null && numB !== null) {
    if (numA !== numB) return numA - numB;
  } else if (numA !== null || numB !== null) {
    return numA !== null ? -1 : 1;
  }
  return String(a ?? '').trim().localeCompare(String(b ?? '').trim(), 'zh-CN');
}

export interface ReplenishmentSortableRowV10 {
  /** 可选：款级最小紧急度（较小优先）；两侧均未提供时跳过此层直接按款号排序。 */
  styleMinUrgency?: number | null;
  styleCode?: string | null;
  spu?: string | null;
  color?: string | null;
  size?: string | number | null;
  sku?: string | null;
}

/**
 * V10 补货行标准比较器：
 * `[款级最小紧急度(可选)] -> styleCode(upper) -> color -> size(asc) -> sku(upper)`
 */
export function compareReplenishmentRowsV10(
  a: ReplenishmentSortableRowV10,
  b: ReplenishmentSortableRowV10,
): number {
  const urgA =
    a.styleMinUrgency !== undefined && a.styleMinUrgency !== null && Number.isFinite(a.styleMinUrgency)
      ? a.styleMinUrgency
      : null;
  const urgB =
    b.styleMinUrgency !== undefined && b.styleMinUrgency !== null && Number.isFinite(b.styleMinUrgency)
      ? b.styleMinUrgency
      : null;
  if (urgA !== null || urgB !== null) {
    const valA = urgA ?? Number.POSITIVE_INFINITY;
    const valB = urgB ?? Number.POSITIVE_INFINITY;
    if (valA !== valB) return valA - valB;
  }

  const styleA = normalizeStyleLookupKey(a.styleCode ?? a.spu);
  const styleB = normalizeStyleLookupKey(b.styleCode ?? b.spu);
  if (styleA !== styleB) {
    return styleA.localeCompare(styleB, 'en');
  }

  const colorA = String(a.color ?? '').trim();
  const colorB = String(b.color ?? '').trim();
  if (colorA !== colorB) {
    return colorA.localeCompare(colorB, 'zh-CN');
  }

  const sizeCmp = compareReplenishmentSizesAsc(a.size, b.size);
  if (sizeCmp !== 0) {
    return sizeCmp;
  }

  const skuA = normalizeStyleLookupKey(a.sku);
  const skuB = normalizeStyleLookupKey(b.sku);
  return skuA.localeCompare(skuB, 'en');
}

/** 按 V10 标准顺序返回新数组，不修改原数组。 */
export function sortReplenishmentRowsV10<T extends ReplenishmentSortableRowV10>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(compareReplenishmentRowsV10);
}

const TWO_SEGMENT_NON_COLOR_SUFFIX_REGEX =
  /^(?:\d{1,2}W?|XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|FREE|均码)$/i;

/**
 * 从 SKU 编码提取款色编码中的色号段（例如 `AST123-A01-36` -> `A01`）。
 * 旧品两段式无色码（如 `AST124-43`、`AST125-01`）或后缀与尺码一致时返回 `null`。
 */
export function extractSkuColorCodeIfPresent(
  sku: unknown,
  options?: { spu?: unknown; size?: unknown },
): string | null {
  const skuUpper = normalizeStyleLookupKey(sku);
  if (!skuUpper) return null;

  const spuUpper = normalizeStyleLookupKey(options?.spu);
  let restParts: string[];
  if (spuUpper && skuUpper.startsWith(`${spuUpper}-`)) {
    restParts = skuUpper
      .slice(spuUpper.length + 1)
      .split('-')
      .map((part) => part.trim())
      .filter(Boolean);
  } else {
    const parts = skuUpper
      .split('-')
      .map((part) => part.trim())
      .filter(Boolean);
    restParts = parts.slice(1);
  }

  if (restParts.length === 0) return null;

  const rawSizeUpper = normalizeStyleLookupKey(options?.size).replace(/码$/, '');
  if (restParts.length >= 2) {
    if (rawSizeUpper && restParts.join('-') === rawSizeUpper) return null;
    return restParts[0] || null;
  }

  const candidate = restParts[0];
  if (!candidate) return null;
  const candidateNorm = candidate.replace(/码$/, '');
  if (
    rawSizeUpper &&
    (candidate === rawSizeUpper ||
      candidateNorm === rawSizeUpper ||
      candidateNorm.replace(/W$/, '') === rawSizeUpper.replace(/W$/, ''))
  ) {
    return null;
  }
  if (TWO_SEGMENT_NON_COLOR_SUFFIX_REGEX.test(candidateNorm)) {
    return null;
  }
  return candidate;
}

export interface DisplaySkcCodeResult {
  /** 优先返回 `SPU-色码`（如 `AST123-A01`），无色码旧品回退为格式化后的款号 */
  displayCode: string;
  /** 格式化后的纯款号（含 asT 白名单转换） */
  displaySpu: string;
  /** 提取到的去重色码列表 */
  colorCodes: string[];
  /** 拼接后的去重 SKC 编码列表（如 `['AST123-A01']`） */
  skcCodes: string[];
  /** 是否成功提取到色码 */
  hasColorCode: boolean;
}

/**
 * 解析款色展示编码（SKC）：
 * - 当 SKU 含色号段时返回 `SPU-色号`（如 `AST123-A01`，白名单保留 `asT...`）
 * - 旧品无色号或无明细 SKU 时回退为纯款号 `displaySpu`
 */
export function resolveDisplaySkcCode(input: {
  spu: unknown;
  skus?: ReadonlyArray<{ sku?: unknown; size?: unknown } | string>;
}): DisplaySkcCodeResult {
  const displaySpu = formatDisplayStyleCode(input.spu);
  const colorCodes: string[] = [];
  const seenCodes = new Set<string>();

  for (const item of input.skus ?? []) {
    const skuVal = typeof item === 'string' ? item : item?.sku;
    const sizeVal = typeof item === 'string' ? undefined : item?.size;
    const code = extractSkuColorCodeIfPresent(skuVal, {
      spu: input.spu,
      size: sizeVal,
    });
    if (code && !seenCodes.has(code)) {
      seenCodes.add(code);
      colorCodes.push(code);
    }
  }

  if (!displaySpu) {
    return {
      displayCode: '',
      displaySpu: '',
      colorCodes,
      skcCodes: [],
      hasColorCode: false,
    };
  }

  if (colorCodes.length === 0) {
    return {
      displayCode: displaySpu,
      displaySpu,
      colorCodes: [],
      skcCodes: [],
      hasColorCode: false,
    };
  }

  const skcCodes = colorCodes.map((code) => `${displaySpu}-${code}`);
  return {
    displayCode: skcCodes.length === 1 ? skcCodes[0] : `${displaySpu}-${colorCodes.join('/')}`,
    displaySpu,
    colorCodes,
    skcCodes,
    hasColorCode: true,
  };
}

/**
 * 统一匹配款号 / 款色编码（SKC，如 `AST123-A01`）/ 色号（如 `A01`）/ SKU / 中文颜色搜索词。
 */
export function matchesColorSearchQuery(
  query: string,
  input: {
    spu?: unknown;
    color?: unknown;
    skus?: ReadonlyArray<{ sku?: unknown; size?: unknown } | string>;
  },
): boolean {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;

  const spuStr = String(input.spu ?? '');
  if (
    spuStr.toLowerCase().includes(q) ||
    formatDisplayStyleCode(spuStr).toLowerCase().includes(q)
  ) {
    return true;
  }

  if (String(input.color ?? '').toLowerCase().includes(q)) {
    return true;
  }

  const skus = input.skus ?? [];
  for (const item of skus) {
    const skuText = String(typeof item === 'string' ? item : item?.sku ?? '');
    if (
      skuText.toLowerCase().includes(q) ||
      formatDisplaySkuCode(skuText).toLowerCase().includes(q)
    ) {
      return true;
    }
  }

  const skc = resolveDisplaySkcCode({ spu: input.spu, skus });
  return (
    skc.displayCode.toLowerCase().includes(q) ||
    skc.skcCodes.some((code) => code.toLowerCase().includes(q)) ||
    skc.colorCodes.some((code) => code.toLowerCase().includes(q))
  );
}
