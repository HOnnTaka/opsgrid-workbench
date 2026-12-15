export type TargetWorkbookLayoutTier = 'wide' | 'medium' | 'narrow';

export interface TargetWorkbookPinConfig {
  tier: TargetWorkbookLayoutTier;
  /** 宽/中屏固定款号与站点，窄屏（<640px）全部取消左侧固定列以便顺滑横滑 */
  pinIdentifierCols: boolean;
  /** 仅宽屏（>=960px）固定图片/类型/工艺/客价等附属信息列 */
  pinMetaCols: boolean;
  /** 仅宽屏启用跨行单元格合并，避免窄屏跨行图遮挡或高度错位 */
  enableCellSpan: boolean;
  /** 窄屏站点使用单字简称避免“印度.../马来...”截断 */
  compactCountryLabel: boolean;
  /** 窄屏隐藏类型/工艺/客价等附属列，首屏直接展示目标数字 */
  hideAuxiliaryMeta: boolean;
  imageWidth: number;
  styleWidth: number;
  countryWidth: number;
}

const DEFAULT_FALLBACK_WIDTH = 1280;

export function resolveTargetWorkbookLayoutTier(width: number): TargetWorkbookLayoutTier {
  if (!Number.isFinite(width) || width <= 0) return 'wide';
  if (width < 640) return 'narrow';
  if (width < 960) return 'medium';
  return 'wide';
}

export function resolveInitialTargetWorkbookLayoutTier(): TargetWorkbookLayoutTier {
  if (typeof window === 'undefined') return 'wide';
  return resolveTargetWorkbookLayoutTier(window.innerWidth || DEFAULT_FALLBACK_WIDTH);
}

export function resolveTargetWorkbookPinConfig(tier: TargetWorkbookLayoutTier): TargetWorkbookPinConfig {
  if (tier === 'narrow') {
    return {
      tier,
      pinIdentifierCols: false,
      pinMetaCols: false,
      enableCellSpan: false,
      compactCountryLabel: true,
      hideAuxiliaryMeta: true,
      imageWidth: 44,
      styleWidth: 94,
      countryWidth: 42,
    };
  }
  if (tier === 'medium') {
    return {
      tier,
      pinIdentifierCols: true,
      pinMetaCols: false,
      enableCellSpan: false,
      compactCountryLabel: false,
      hideAuxiliaryMeta: false,
      imageWidth: 96,
      styleWidth: 120,
      countryWidth: 80,
    };
  }
  return {
    tier,
    pinIdentifierCols: true,
    pinMetaCols: true,
    enableCellSpan: true,
    compactCountryLabel: false,
    hideAuxiliaryMeta: false,
    imageWidth: 132,
    styleWidth: 130,
    countryWidth: 90,
  };
}
