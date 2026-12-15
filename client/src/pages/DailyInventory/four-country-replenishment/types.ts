import type {
  FourCountryReplenishmentBoardGroup,
  FourCountryReplenishmentBoardMetrics,
  FourCountryReplenishmentNewShipment,
  FourCountryReplenishmentWarningFilter,
} from '@shared/four-country-replenishment-board';
import type {
  FourCountryReplenishmentResultRow,
  FourCountryReplenishmentSnapshot,
  ReplenishmentV9CountryCode,
  ReplenishmentV9WaterfallResult,
} from '@shared/replenishment-v9';
import type { SortOrder } from '@/components/business-ui/SpuFilterPopovers/types';
import type { CountryScope, Item } from '../types';

export type FourCountryReplenishmentBoardTab = 'cards' | 'warnings' | 'short' | 'new' | 'pool' | 'plan';
export type FourCountryReplenishmentPlanSubView = 'allocation' | 'orders';
export type FourCountryReplenishmentShortMode = 'peak' | 'now' | 'all';
export type FourCountryReplenishmentGroupFilter = 'all' | 'has' | 'none' | 'live' | 'dead';
export type FourCountryReplenishmentStatusFilter = 'all' | 'now' | 'soon' | 'safe';
export type FourCountryReplenishmentSort = 'lost' | 'first' | 'production' | 'firstOrderDate';
export type FourCountryReplenishmentTableGranularity = 'style' | 'color' | 'sku';

export type FourCountryReplenishmentV10CountryScope = Exclude<CountryScope, 'summary' | 'vietnam'>;

export interface FourCountryReplenishmentEntry {
  row: FourCountryReplenishmentResultRow;
  country: ReplenishmentV9CountryCode;
}

export interface FourCountryReplenishmentPageFilters {
  search: string;
  tier: string;
  group: FourCountryReplenishmentGroupFilter;
  status: FourCountryReplenishmentStatusFilter;
  warning: FourCountryReplenishmentWarningFilter | 'all';
  sort: FourCountryReplenishmentSort;
  targetTooLowOnly?: boolean;
  waterfallDangerOnly?: boolean;
  currentStockoutOnly?: boolean;
}

export interface FourCountryReplenishmentFacetCounts {
  tiers: Map<string, number>;
  groups: Map<string, number>;
  statuses: Map<string, number>;
  warnings: Map<string, number>;
  targetTooLow: number;
  waterfallDanger: number;
  currentStockout: number;
}

export interface FourCountryReplenishmentCountryView {
  country: ReplenishmentV9CountryCode;
  rows: FourCountryReplenishmentResultRow[];
  metrics: FourCountryReplenishmentBoardMetrics;
  projection?: FourCountryReplenishmentBoardGroup;
  colors: Array<{
    color: string;
    rows: FourCountryReplenishmentResultRow[];
    metrics: FourCountryReplenishmentBoardMetrics;
    projection?: FourCountryReplenishmentBoardGroup;
  }>;
}

export interface FourCountryReplenishmentStyleView {
  styleCode: string;
  category: string;
  image: string;
  countries: FourCountryReplenishmentCountryView[];
  rows: FourCountryReplenishmentResultRow[];
}

export interface FourCountryReplenishmentStyleTableRow {
  key: string;
  styleCode: string;
  category: string;
  image: string;
  country: ReplenishmentV9CountryCode;
  colorCount: number;
  skuCount: number;
  retainedSkuCount: number;
  tiers: string[];
  metrics: FourCountryReplenishmentBoardMetrics;
  warningSkuCount: number;
  actionWarningCount: number;
  batchCount: number;
  allHold: boolean;
  targetTooLowCount: number;
  waterfallDangerCount: number;
}

export interface FourCountryReplenishmentColorTableRow {
  key: string;
  styleCode: string;
  category: string;
  image: string;
  color: string;
  country: ReplenishmentV9CountryCode;
  skuCount: number;
  retainedSkuCount: number;
  tiers: string[];
  colorRisk: FourCountryReplenishmentBoardGroup['colorRisk'];
  metrics: FourCountryReplenishmentBoardMetrics;
  warningSkuCount: number;
  actionWarningCount: number;
  batchCount: number;
  allHold: boolean;
  targetTooLowCount: number;
  waterfallDangerCount: number;
}

export interface FourCountryReplenishmentDeepLinkParams {
  sku?: string;
  style?: string;
  spu?: string;
  color?: string;
  country?: ReplenishmentV9CountryCode;
  search?: string;
  open?: string;
  openDetail: boolean;
}

export interface FourCountryReplenishmentTabCounts {
  cards: number;
  warnings: number;
  short: number;
  new: number;
  pool: number;
  plan: number;
  allocation: number;
  orders: number;
}

export interface FourCountryReplenishmentControlTowerKpis {
  styleCount: number;
  skuCount: number;
  entryCount: number;
  currentStockoutCount: number;
  cannotReachCutCount: number;
  allocatedTotal: number;
  unallocatedPoolTotal: number;
  orderQuantityTotal: number;
  p0OrderSkuCount: number;
  targetTooLowEntryCount: number;
  waterfallDangerEntryCount: number;
  waterfallWorstLevel: ReplenishmentV9WaterfallResult['level'] | null;
}

export interface FourCountryReplenishmentExportOptions {
  shipments?: readonly FourCountryReplenishmentNewShipment[];
  countries?: readonly ReplenishmentV9CountryCode[];
  includeSimulation?: boolean;
  onProgress?: (progress: { stage: string; percent: number }) => void;
}

export interface FourCountryBoardProps {
  snapshot?: FourCountryReplenishmentSnapshot;
  items: readonly Item[];
  countryScope: CountryScope;
  isActive?: boolean;
  onSelectSummary?: () => void;
}

export interface FourCountryBoardFilterProps {
  filters: FourCountryReplenishmentPageFilters;
  sortOrder: SortOrder;
  onSortOrderChange: (next: SortOrder) => void;
}
