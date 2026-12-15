import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import type { FourCountryReplenishmentSnapshot } from '@shared/replenishment-v9';
import type { Config, CountryScope, Item } from '@/pages/DailyInventory/types';
import type { ComparisonCountryScope } from '@/pages/DailyInventory/sku-country-comparison-types';

export type SkuDecisionTab =
  | 'analysis'
  | 'compare'
  | 'in_transit'
  | 'purchase'
  | 'replenishment'
  | 'raw';
export type SkuDecisionViewMode = 'single' | 'matrix';

export type SkuDecisionDockMode = 'spu' | 'color' | 'sku';

export interface SpuColorSummary {
  key: string;
  name: string;
  hex?: string;
  image?: string;
  skus: Item[];
}

export interface SkuDecisionDockTarget {
  mode: SkuDecisionDockMode;
  item?: Item | null;
  spuCode: string;
  spuName?: string;
  spuImage?: string;
  colorKey?: string;
  colorName?: string;
  colorImage?: string;
  colorSkus?: Item[];
  spuSkus?: Item[];
  allSpuColors?: SpuColorSummary[];
}

export interface SkuDecisionDockProps {
  /** 决策多维目标 (SPU / 颜色 / SKU 模式)；若存在则优先使用 */
  target?: SkuDecisionDockTarget;
  /** 选中的 SKU Item (向下兼容) */
  item?: Item | null;
  /** 全部数据行（用于计算汇总或相关统计） */
  rows?: Item[];
  /** 当前主看板国家（默认作为微胶囊初始选中国家） */
  countryScope?: CountryScope;
  /** 配置列表 */
  configs?: Config[];
  /** V2 决策行 */
  decisionRow?: DecisionRowV2;
  /** 四国补货 v9 快照（未传时优先读取 DailyInventoryProvider 上下文） */
  fourCountryReplenishment?: FourCountryReplenishmentSnapshot;
  /** 关闭回调 */
  onClose?: () => void;
  /** 上一个 / 下一个 SKU 导航回调（用于键盘 ↑/↓ 或 J/K 切换主表焦点） */
  onNavigateSku?: (direction: 1 | -1) => void;
  /** 容器额外 className */
  className?: string;
  /** 是否作为内嵌抽屉/侧边栏渲染（为 true 时宽度占满容器，隐藏独立拖拽条） */
  isEmbedded?: boolean;
  /** 是否隐藏决策分析 Tab（运营专属模式：仅看在途/采购/底表） */
  hideDecisionTab?: boolean;
  /** 可选的款号/颜色组上下文（用于 5 国矩阵对比颜色组） */
  colorContext?: {
    colorKey?: string;
    colorName?: string;
    spuCode?: string;
    spuName?: string;
    allSpuColors?: SpuColorSummary[];
    allColorSkus?: Item[];
  };
  /** 在侧边坞中切换颜色组时的回调，支持显式传递目标聚合维度 (如 'color') */
  onSelectColorKey?: (colorKey: string, forceMode?: SkuDecisionDockMode) => void;
  /** 在侧边坞中切换回 SPU 全款汇总时的回调 */
  onSelectSpuMode?: () => void;
}

export type ContextualCardKind = 'math' | 'breakdown' | 'fact';

export interface BreakdownItem {
  countryName: string;
  countryCode: string;
  value: number;
  unit?: string;
  percentage?: number;
}

export interface FormulaPopoverState {
  fieldKey: string;
  fullLabel: string;
  cardKind?: ContextualCardKind;
  breakdownLabel?: string;
  breakdownBadge?: string;
  breakdownUnit?: string;
  desc?: string;
  formula?: string;
  steps?: string;
  resultBadge?: string;
  breakdownItems?: BreakdownItem[];
  breakdownTotal?: number;
  factValue?: string;
  source?: string;
  missingReason?: string;
  ruleVersion?: string;
  isPinned?: boolean;
  x?: number;
  y?: number;
}
