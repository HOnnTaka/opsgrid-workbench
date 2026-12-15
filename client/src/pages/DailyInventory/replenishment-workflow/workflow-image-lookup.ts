import {
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  normalizeStyleLookupKey,
  type ReplenishmentDecisionRowDto,
  type WorkflowCraftType,
} from '@shared/replenishment-workflow';

export interface WorkflowSkuMeta {
  imageUrl: string;
  spu: string;
  displaySpu: string;
  color: string;
  size: string;
  demand: number;
  craftType: WorkflowCraftType;
}

export interface WorkflowImageResolver {
  bySku: Map<string, WorkflowSkuMeta>;
  resolveImageUrl: (sku?: string, spu?: string, color?: string) => string;
}

export interface WorkflowCatalogImageSource {
  sku?: string;
  spu?: string;
  color?: string;
  imageUrl?: string | null;
  cells?: Record<string, unknown>;
}

export interface SkuPickerCandidate {
  sku: string;
  spu: string;
  displaySpu: string;
  color: string;
  size: string;
  orderQty20: number;
  craftType: WorkflowCraftType;
  imageUrl: string;
  fromMolding: boolean;
}

export type SkuPickerFilterMode = 'all' | 'matched' | 'selected';

function normalizeColorKey(color: unknown): string {
  return String(color ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function buildColorLookupKeys(color: unknown): string[] {
  const full = normalizeColorKey(color);
  if (!full) return [];
  const keys = [full];
  if (full.length > 1 && full.endsWith('色')) {
    keys.push(full.slice(0, -1));
  }
  return keys;
}

function extractCatalogImageUrl(item: WorkflowCatalogImageSource): string {
  if (item.imageUrl) {
    const direct = String(item.imageUrl).trim();
    if (direct) return direct;
  }
  const cells = item.cells;
  if (!cells) return '';
  for (const key of ['image', 'goodsImage', 'skuImage', 'colorImage'] as const) {
    const val = String(cells[key] ?? '').trim();
    if (val) return val;
  }
  return '';
}

function collectStyleKeys(spu: unknown): string[] {
  const keys = new Set<string>();
  const rawKey = normalizeStyleLookupKey(spu);
  if (rawKey) keys.add(rawKey);
  const displayKey = normalizeStyleLookupKey(formatDisplayStyleCode(spu));
  if (displayKey) keys.add(displayKey);
  return Array.from(keys);
}

/**
 * 构建三层画像兜底解析器：
 * 1) 精确 SKU 匹配；
 * 2) 同款号 + 同颜色（兼容并组色串与 AST 大小写写法）；
 * 3) 同款号主图兜底，最大化“尽量带图”辨识率。
 */
export function createWorkflowImageResolver(
  rows: readonly ReplenishmentDecisionRowDto[],
  catalogItems: readonly WorkflowCatalogImageSource[] = [],
): WorkflowImageResolver {
  const bySku = new Map<string, WorkflowSkuMeta>();
  const bySpuColor = new Map<string, string>();
  const bySpu = new Map<string, string>();

  const registerFallbackIndex = (spu: unknown, color: unknown, img: string) => {
    if (!img) return;
    const colorKeys = buildColorLookupKeys(color);
    for (const styleKey of collectStyleKeys(spu)) {
      if (!bySpu.has(styleKey)) {
        bySpu.set(styleKey, img);
      }
      for (const colorKey of colorKeys) {
        const scKey = `${styleKey}__${colorKey}`;
        if (!bySpuColor.has(scKey)) {
          bySpuColor.set(scKey, img);
        }
      }
    }
  };

  for (const row of rows) {
    const skuUpper = String(row.sku || '').trim().toUpperCase();
    const img = String(row.imageUrl || row.skuImage || '').trim();
    const displaySpu = formatDisplayStyleCode(row.spu);

    if (skuUpper) {
      const prev = bySku.get(skuUpper);
      if (!prev) {
        bySku.set(skuUpper, {
          imageUrl: img,
          spu: row.spu,
          displaySpu,
          color: row.color,
          size: row.size,
          demand: row.finalQty,
          craftType: row.craftType,
        });
      } else {
        prev.demand += row.finalQty;
        if (!prev.imageUrl && img) prev.imageUrl = img;
      }
    }

    registerFallbackIndex(row.spu, row.color, img);
  }

  for (const item of catalogItems) {
    const img = extractCatalogImageUrl(item);
    if (!img) continue;
    const cells = item.cells;
    const rawSku = String(item.sku ?? cells?.skuCode ?? cells?.sku ?? '').trim();
    const skuUpper = rawSku.toUpperCase();
    const rawSpu = String(item.spu ?? cells?.appSpu ?? cells?.spuCode ?? '').trim();
    const rawColor = String(item.color ?? cells?.color ?? cells?.skuColor ?? '').trim();
    const rawSize = String(cells?.size ?? '').trim();

    if (skuUpper) {
      const existing = bySku.get(skuUpper);
      if (existing) {
        if (!existing.imageUrl) existing.imageUrl = img;
      } else {
        bySku.set(skuUpper, {
          imageUrl: img,
          spu: rawSpu,
          displaySpu: formatDisplayStyleCode(rawSpu),
          color: rawColor,
          size: rawSize,
          demand: 0,
          craftType: '待补',
        });
      }
    }

    registerFallbackIndex(rawSpu, rawColor, img);
  }

  const resolveImageUrl = (sku?: string, spu?: string, color?: string): string => {
    const skuUpper = String(sku || '').trim().toUpperCase();
    if (skuUpper) {
      const exact = bySku.get(skuUpper);
      if (exact?.imageUrl) return exact.imageUrl;
    }

    const effectiveSpu = spu || (skuUpper ? bySku.get(skuUpper)?.spu : '') || '';
    const effectiveColor =
      color || (skuUpper ? bySku.get(skuUpper)?.color : '') || '';
    const styleKeys = collectStyleKeys(effectiveSpu);

    if (styleKeys.length === 0) return '';

    const rawColor = String(effectiveColor || '').trim();
    if (rawColor) {
      const colorTokens = [
        rawColor,
        ...rawColor.split(/[+、,/／]+/g).map((part) => part.trim()),
      ].filter(Boolean);

      for (const styleKey of styleKeys) {
        for (const token of colorTokens) {
          for (const colorKey of buildColorLookupKeys(token)) {
            const hit = bySpuColor.get(`${styleKey}__${colorKey}`);
            if (hit) return hit;
          }
        }
      }
    }

    for (const styleKey of styleKeys) {
      const fallback = bySpu.get(styleKey);
      if (fallback) return fallback;
    }

    return '';
  };

  return { bySku, resolveImageUrl };
}

/** 支持空格多关键词 AND 过滤与状态页签筛选 */
export function filterSkuPickerCandidates(
  candidates: readonly SkuPickerCandidate[],
  keyword: string,
  filterMode: SkuPickerFilterMode,
  selectedSkus: ReadonlySet<string>,
): SkuPickerCandidate[] {
  const tokens = keyword
    .trim()
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);

  return candidates.filter((item) => {
    const skuUpper = item.sku.toUpperCase();
    if (filterMode === 'matched' && !item.fromMolding) return false;
    if (filterMode === 'selected' && !selectedSkus.has(skuUpper)) return false;

    if (tokens.length === 0) return true;
    const sizeLabel = formatWorkflowSizeLabel(item.size).toUpperCase();
    const sizeWithSuffix =
      sizeLabel && !sizeLabel.endsWith('码') ? `${sizeLabel}码` : sizeLabel;
    const haystack = [
      skuUpper,
      item.spu.toUpperCase(),
      item.displaySpu.toUpperCase(),
      item.color.toUpperCase(),
      String(item.size || '').toUpperCase(),
      sizeLabel,
      sizeWithSuffix,
      item.craftType.toUpperCase(),
    ].join(' ');

    return tokens.every((token) => haystack.includes(token));
  });
}
