import { sanitizeRawText } from '@/components/business-ui/batch-search-popover/utils';

/**
 * 底表原数据搜索（SkuRawDataInspector）
 *
 * 语义约定：
 * 1. 空格分词，多个关键词之间为 AND 关系（“补货 泰国”要求两项同时命中）；
 * 2. 每个关键词在字段名称、英文 Key、字段分组、真实值（展示值与原始值）中查找；
 * 3. 做 NFKC 归一化（全角字母/数字/空格转半角）并小写化，全半角混输也能命中；
 * 4. 数字匹配忽略空白与中英文逗号：搜 “2283” 可命中展示值 “2,283”，反之亦然。
 */

export interface RawDataSearchRow {
  key: string;
  label: string;
  group: string;
  displayValue: string;
  rawValue?: unknown;
}

export interface RawDataSearchMatch {
  /** 所有关键词是否都命中（AND） */
  matched: boolean;
  /** 是否所有关键词都落在字段名称/Key/分组上（用于把字段名命中排前） */
  metadataHit: boolean;
}

export interface RawDataSearchMatcher {
  /** 归一化后的关键词列表（供高亮复用） */
  tokens: string[];
  (row: RawDataSearchRow): RawDataSearchMatch;
}

const RAW_SEARCH_SEPARATORS = /[\s,，]/g;

/** 归一化搜索文本：清理不可见字符 → NFKC（全角转半角）→ 小写 */
export function normalizeRawSearchText(input: unknown): string {
  if (input === undefined || input === null) return '';
  return sanitizeRawText(String(input)).normalize('NFKC').toLowerCase();
}

/**
 * 搜索词预处理：除空格外，中文逗号/顿号/分号以及“两侧非数字”的英文逗号也视为分隔符；
 * 夹在数字之间的英文逗号保留（如 2,283 仍是一个词）。
 */
function normalizeSearchTokenSource(input: string): string {
  const sanitized = sanitizeRawText(String(input ?? ''));
  const splitPunctuation = sanitized
    .replace(/[，、；;]/g, ' ')
    .replace(/,/g, (match, offset: number, source: string) => {
      const prev = source[offset - 1] ?? '';
      const next = source[offset + 1] ?? '';
      return /\d/.test(prev) && /\d/.test(next) ? match : ' ';
    });
  return splitPunctuation.normalize('NFKC').toLowerCase();
}

/** 空格（及常见中英文分隔符）分词，自动去重，保留输入顺序 */
export function parseRawDataSearchTokens(input: string): string[] {
  const normalized = normalizeSearchTokenSource(input);
  if (!normalized.trim()) return [];

  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of normalized.split(/\s+/)) {
    if (!part || seen.has(part)) continue;
    seen.add(part);
    tokens.push(part);
  }
  return tokens;
}

/** 去掉空白与中英文逗号，让带千分位的数字与纯数字互相命中 */
export function compactRawSearchText(input: string): string {
  return input.replace(RAW_SEARCH_SEPARATORS, '');
}

interface PreparedToken {
  token: string;
  compact: string;
}

function fieldHit(field: string, prepared: PreparedToken): boolean {
  if (field.includes(prepared.token)) return true;
  return prepared.compact.length > 0 && compactRawSearchText(field).includes(prepared.compact);
}

/**
 * 构造底表搜索匹配器。
 * 空查询返回全量匹配，且 metadataHit=false（不参与相关性排序）。
 */
export function createRawDataSearchMatcher(input: string): RawDataSearchMatcher {
  const tokens = parseRawDataSearchTokens(input);
  const prepared: PreparedToken[] = tokens.map((token) => ({
    token,
    compact: compactRawSearchText(token),
  }));

  const matcher = (row: RawDataSearchRow): RawDataSearchMatch => {
    if (prepared.length === 0) return { matched: true, metadataHit: false };

    const metadataFields = [row.label, row.key, row.group].map(normalizeRawSearchText);
    const valueFields = [row.displayValue, row.rawValue]
      .filter((value) => value !== undefined && value !== null)
      .map(normalizeRawSearchText);

    let metadataHit = true;

    for (const part of prepared) {
      const inMetadata = metadataFields.some((field) => fieldHit(field, part));
      if (inMetadata) continue;

      metadataHit = false;
      const inValue = valueFields.some((field) => fieldHit(field, part));
      if (!inValue) return { matched: false, metadataHit: false };
    }

    return { matched: true, metadataHit };
  };

  return Object.assign(matcher, { tokens });
}

/**
 * 一次完成“分组过滤 + 关键词过滤 + 相关性排序”的端到端入口。
 * group 传 "all" 表示不限制分组；空查询保留原字段顺序。
 */
export function searchRawDataRows<T extends RawDataSearchRow>(
  rows: readonly T[],
  query: string,
  group = 'all',
): T[] {
  const matcher = createRawDataSearchMatcher(query);
  const matchedRows = rows.filter(
    (row) => (group === 'all' || row.group === group) && matcher(row).matched,
  );
  return rankRawDataSearchRows(matchedRows, matcher);
}

/**
 * 相关性排序：字段名/Key/分组全部命中的行优先，其余保持既有字段顺序。
 * 空查询不做排序，保持原有顺序。
 */
export function rankRawDataSearchRows<T extends RawDataSearchRow>(
  rows: readonly T[],
  matcher: RawDataSearchMatcher,
): T[] {
  if (matcher.tokens.length === 0) return [...rows];

  return rows
    .map((row, index) => ({ row, index, metadataHit: matcher(row).metadataHit }))
    .sort((a, b) => Number(b.metadataHit) - Number(a.metadataHit) || a.index - b.index)
    .map((entry) => entry.row);
}
