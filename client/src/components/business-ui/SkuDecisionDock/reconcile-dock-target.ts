import type { SkuDecisionDockTarget, SpuColorSummary } from './types';
import type { Item } from '@/pages/DailyInventory/types';

export interface DockReconcileSku {
  skuCode: string;
  item: Item;
}

export interface DockReconcileColor {
  key: string;
  name: string;
  image?: string;
  skus: readonly DockReconcileSku[];
}

export interface DockReconcileSpuGroup {
  key: string;
  code: string;
  category: string;
  image: string;
  colors: readonly DockReconcileColor[];
}

function findMatchingColor(
  colors: readonly DockReconcileColor[],
  colorKey?: string,
  colorName?: string,
): DockReconcileColor | undefined {
  if (colorKey) {
    const exactKey = colors.find((c) => c.key === colorKey);
    if (exactKey) return exactKey;
    const suffixKey = colors.find((c) => c.key.endsWith(`_${colorKey}`));
    if (suffixKey) return suffixKey;
  }
  if (colorName) {
    const exactName = colors.find((c) => c.name === colorName);
    if (exactName) return exactName;
  }
  if (colorKey) {
    return colors.find((c) => c.name === colorKey);
  }
  return undefined;
}

/**
 * 国家或全局筛选范围变化后，就地把侧边栏目标重新对齐到最新 spuGroups；
 * 仅当整款已不存在于当前结果集时返回 null 自动收起，否则保留并按需降级至 color/spu。
 */
export function reconcileDockTargetWithSpuGroups(
  current: SkuDecisionDockTarget | null,
  spuGroups: readonly DockReconcileSpuGroup[],
): SkuDecisionDockTarget | null {
  if (!current) return null;

  const spu = spuGroups.find(
    (group) => group.code === current.spuCode || group.key === current.spuCode,
  );
  if (!spu) return null;

  const spuSkus = spu.colors.flatMap((c) => c.skus.map((s) => s.item));
  if (spuSkus.length === 0) return null;

  const allSpuColors: SpuColorSummary[] = spu.colors.map((c) => ({
    key: c.key,
    name: c.name,
    image: c.image,
    skus: c.skus.map((s) => s.item),
  }));

  const buildSpuTarget = (): SkuDecisionDockTarget => ({
    mode: 'spu',
    spuCode: spu.code,
    spuName: spu.category,
    spuImage: spu.image,
    spuSkus,
    allSpuColors,
  });

  const buildColorTarget = (color: DockReconcileColor): SkuDecisionDockTarget => ({
    mode: 'color',
    spuCode: spu.code,
    spuName: spu.category,
    spuImage: spu.image,
    colorKey: color.key,
    colorName: color.name,
    colorImage: color.image,
    colorSkus: color.skus.map((s) => s.item),
    spuSkus,
    allSpuColors,
  });

  if (current.mode === 'spu') {
    return buildSpuTarget();
  }

  if (current.mode === 'color') {
    const matchedColor = findMatchingColor(spu.colors, current.colorKey, current.colorName);
    if (matchedColor && matchedColor.skus.length > 0) {
      return buildColorTarget(matchedColor);
    }
    return buildSpuTarget();
  }

  const currentSkuCode = String(current.item?.cells?.skuCode || current.item?.id || '').trim();
  const currentItemId = current.item?.id;
  for (const color of spu.colors) {
    const matchedSku = color.skus.find(
      (s) =>
        (Boolean(currentSkuCode) && s.skuCode === currentSkuCode) ||
        (Boolean(currentItemId) && s.item.id === currentItemId),
    );
    if (matchedSku) {
      return {
        mode: 'sku',
        item: matchedSku.item,
        spuCode: spu.code,
        spuName: spu.category,
        spuImage: spu.image,
        colorKey: color.key,
        colorName: color.name,
        colorImage: color.image,
        colorSkus: color.skus.map((s) => s.item),
        spuSkus,
        allSpuColors,
      };
    }
  }

  const fallbackColorName =
    current.colorName || String(current.item?.cells?.color || '').trim();
  const fallbackColor = findMatchingColor(spu.colors, current.colorKey, fallbackColorName);
  if (fallbackColor && fallbackColor.skus.length > 0) {
    return buildColorTarget(fallbackColor);
  }
  return buildSpuTarget();
}
