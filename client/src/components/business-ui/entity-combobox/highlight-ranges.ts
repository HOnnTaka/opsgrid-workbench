/**
 * 文本高亮区间计算（HighlightText 的纯函数内核）
 *
 * 支持：
 * 1. 单个/多个关键词，大小写不敏感；
 * 2. 重叠关键词合并（如「补货」与「四国补货」同时命中时整体高亮）；
 * 3. 纯数字关键词忽略千分位与空白：搜索 2283 可高亮展示值 2,283。
 */

export interface HighlightRange {
  start: number;
  end: number;
}

export interface HighlightPart {
  text: string;
  isMatch: boolean;
}

const DIGIT_TOKEN = /^\d+(?:\.\d+)?$/;
const COMPACT_SEPARATOR = /[\s,]/;
const COMPACT_SEPARATOR_GLOBAL = /[\s,]/g;

/** 归一化高亮关键词：去空白、去重、小写化 */
export function normalizeHighlightTokens(highlight?: string | string[]): string[] {
  const rawList = Array.isArray(highlight) ? highlight : highlight ? [highlight] : [];
  const normalized = rawList.map((token) => token?.trim()).filter(Boolean) as string[];
  return Array.from(new Set(normalized.map((token) => token.toLowerCase())));
}

function collectLiteralRanges(text: string, tokens: string[]): HighlightRange[] {
  const ranges: HighlightRange[] = [];
  const lowerText = text.toLowerCase();

  for (const token of tokens) {
    let from = 0;
    while (true) {
      const index = lowerText.indexOf(token, from);
      if (index === -1) break;
      ranges.push({ start: index, end: index + token.length });
      from = index + token.length;
    }
  }
  return ranges;
}

function collectCompactNumberRanges(text: string, tokens: string[]): HighlightRange[] {
  const compactTokens = tokens
    .map((token) => token.replace(COMPACT_SEPARATOR_GLOBAL, ''))
    .filter((token) => DIGIT_TOKEN.test(token));
  if (compactTokens.length === 0) return [];

  const chars: string[] = [];
  const indexMap: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (COMPACT_SEPARATOR.test(char)) continue;
    chars.push(char.toLowerCase());
    indexMap.push(index);
  }
  const compactText = chars.join('');
  if (!compactText) return [];

  const ranges: HighlightRange[] = [];
  for (const token of compactTokens) {
    let from = 0;
    while (true) {
      const index = compactText.indexOf(token, from);
      if (index === -1) break;
      ranges.push({
        start: indexMap[index],
        end: indexMap[index + token.length - 1] + 1,
      });
      from = index + token.length;
    }
  }
  return ranges;
}

function mergeRanges(ranges: HighlightRange[]): HighlightRange[] {
  if (ranges.length === 0) return [];

  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: HighlightRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** 计算文本中所有需要高亮的区间（含重叠合并与数字千分位容错） */
export function computeHighlightRanges(text: string, tokens: string[]): HighlightRange[] {
  if (!text || tokens.length === 0) return [];
  return mergeRanges([
    ...collectLiteralRanges(text, tokens),
    ...collectCompactNumberRanges(text, tokens),
  ]);
}

/** 按高亮区间把文本切分为普通片段与命中片段 */
export function splitHighlightParts(text: string, tokens: string[]): HighlightPart[] {
  const ranges = computeHighlightRanges(text, tokens);
  if (ranges.length === 0) {
    return text ? [{ text, isMatch: false }] : [];
  }

  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) {
      parts.push({ text: text.slice(cursor, range.start), isMatch: false });
    }
    parts.push({ text: text.slice(range.start, range.end), isMatch: true });
    cursor = range.end;
  }
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor), isMatch: false });
  }
  return parts;
}
