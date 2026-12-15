import type {
  FourCountryReplenishmentBoardArrival,
  FourCountryReplenishmentInventoryBand,
} from '@shared/four-country-replenishment-board';

export type FourCountryReplenishmentTrackMode = 'dual' | 'real' | 'rhythm';

export interface DualTrackInventoryChartProps {
  baseDate: string;
  stock: number[];
  bands: FourCountryReplenishmentInventoryBand[];
  rhythmStock?: number[];
  rhythmBands?: FourCountryReplenishmentInventoryBand[];
  hasDualTrack?: boolean;
  rhythmTrackLabel?: string;
  targetTooLow?: boolean;
  arrivals: FourCountryReplenishmentBoardArrival[];
  firstStockoutDate: string | null;
  rhythmStockoutDate?: string | null;
  /** V10 图控内联展示的日均消耗参考 */
  realDaily?: number;
  rhythmDaily?: number;
  /** 当补货节奏轨与真实动销轨完全重合时收起多余切换按钮 */
  rhythmIdentical?: boolean;
  pooled: boolean;
  includesEliminated?: boolean;
  active?: boolean;
  label: string;
  highlightedArrivalDate?: string | null;
  compact?: boolean;
  defaultMode?: FourCountryReplenishmentTrackMode;
  mode?: FourCountryReplenishmentTrackMode;
  onModeChange?: (mode: FourCountryReplenishmentTrackMode) => void;
  height?: number;
  className?: string;
}
