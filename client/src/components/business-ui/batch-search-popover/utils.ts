import type { BatchSearchMatchMode } from './types';

/**
 * 清除常见不可见/特殊控制字符
 * - \u200B: Zero Width Space
 * - \u200C: Zero Width Non-Joiner
 * - \u200D: Zero Width Joiner
 * - \uFEFF: Byte Order Mark (BOM)
 * - \u00A0: Non-Breaking Space
 */
export function sanitizeRawText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u00A0]/g, ' ');
}

/**
 * 去除从 Excel/表格复制整块多行文本时外层包裹的成对双引号
 */
function stripOuterQuotes(str: string): string {
  const trimmed = str.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  return trimmed;
}

/**
 * 将任意分隔符（换行、制表符、中英文逗号、顿号、分号、空格等）的字符串
 * 智能解析为去重且去除非法字符后的 token 列表
 */
export function parseBatchSearchTokens(raw: string, maxCount = 1000): string[] {
  if (!raw) return [];
  const cleaned = sanitizeRawText(raw);
  const unquoted = stripOuterQuotes(cleaned);

  // 分隔符：换行(\r?\n)、Tab(\t)、英文逗号(,)、中文逗号(，)、顿号(、)、中英文分号(;；)、连续空白(\s+)
  const rawParts = unquoted.split(/[\r\n,\t，、;；\s]+/);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of rawParts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    // 忽略首尾遗留的单双引号
    const cleanItem = trimmed.replace(/^["']+|["']+$/g, '').trim();
    if (!cleanItem) continue;

    const lower = cleanItem.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(cleanItem);
      if (result.length >= maxCount) {
        break;
      }
    }
  }

  return result;
}

/**
 * 将 token 数组格式化为标准换行多行文本
 */
export function formatTokensToMultiline(tokens: string[]): string {
  return tokens.join('\n');
}

/**
 * 一键将原始混乱文本转换为标准换行文本
 */
export function normalizeBatchText(raw: string, maxCount = 1000): string {
  const tokens = parseBatchSearchTokens(raw, maxCount);
  return formatTokensToMultiline(tokens);
}

/**
 * 批量搜索匹配器
 * 针对款号、品类、颜色、SKU 进行精准 (Set.has) 或包含匹配
 */
export function createBatchMatcher(tokens: string[], mode: BatchSearchMatchMode = 'exact') {
  if (!tokens || tokens.length === 0) {
    return () => true;
  }

  const normalizedTokens = tokens.map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (normalizedTokens.length === 0) {
    return () => true;
  }

  if (mode === 'exact') {
    const tokenSet = new Set(normalizedTokens);
    return (candidate: {
      code?: string;
      category?: string;
      colorNames?: string[];
      skuCodes?: string[];
    }): boolean => {
      if (candidate.code && tokenSet.has(candidate.code.toLowerCase())) {
        return true;
      }
      if (
        candidate.skuCodes &&
        candidate.skuCodes.some((s) => s && tokenSet.has(s.toLowerCase()))
      ) {
        return true;
      }
      if (
        candidate.colorNames &&
        candidate.colorNames.some((c) => c && tokenSet.has(c.toLowerCase()))
      ) {
        return true;
      }
      if (candidate.category && tokenSet.has(candidate.category.toLowerCase())) {
        return true;
      }
      return false;
    };
  }

  // mode === 'includes' 包含匹配
  return (candidate: {
    code?: string;
    category?: string;
    colorNames?: string[];
    skuCodes?: string[];
  }): boolean => {
    const code = candidate.code?.toLowerCase() || '';
    const cat = candidate.category?.toLowerCase() || '';
    const colors = candidate.colorNames?.map((c) => c.toLowerCase()) || [];
    const skus = candidate.skuCodes?.map((s) => s.toLowerCase()) || [];

    return normalizedTokens.some((token) => {
      if (code && code.includes(token)) return true;
      if (cat && cat.includes(token)) return true;
      if (colors.some((c) => c.includes(token))) return true;
      if (skus.some((s) => s.includes(token))) return true;
      return false;
    });
  };
}
