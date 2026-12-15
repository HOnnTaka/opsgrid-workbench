import React, { memo, useState, useMemo } from 'react';
import {
  Filter,
  ChevronDown,
  RotateCcw,
  Check,
  Tag,
  Layers,
  Sparkles,
  Info,
  Users,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../ui/popover';
import { matchesRetainedProductPosition } from '@shared/daily-inventory-fields';
import type { CountryScope, Item } from '../../pages/DailyInventory/types';
import { useLocale } from '@/i18n';
import './SpuFilterPopovers/spu-filter-popovers.css';

export type ProductStatusType = '在售' | '待上架' | '清货中' | '停售';
export const ALL_PRODUCT_STATUSES: readonly ProductStatusType[] = [
  '在售',
  '停售',
] as const;

export const DEFAULT_PRODUCT_STATUSES: readonly ProductStatusType[] = [
  '在售',
] as const;

export type PositionTierType = 'T0' | 'T1' | 'T2' | '新品' | '礼品' | '淘汰';
export const ALL_POSITION_TIERS: readonly PositionTierType[] = [
  'T0',
  'T1',
  'T2',
  '新品',
  '礼品',
  '淘汰',
] as const;

export type GenderType = '女鞋' | '男鞋' | '童鞋' | '其他';
export const ALL_GENDERS: readonly GenderType[] = [
  '女鞋',
  '男鞋',
  '童鞋',
  '其他',
] as const;

export function getItemGender(item: Item): GenderType {
  const cells = item.cells || {};
  const directGender = String(cells.gender || '').trim();
  if (directGender) {
    if (directGender.includes('女') || directGender.startsWith('女')) return '女鞋';
    if (directGender.includes('男') || directGender.startsWith('男')) return '男鞋';
    if (directGender.includes('童') || directGender.startsWith('童')) return '童鞋';
    if (ALL_GENDERS.includes(directGender as GenderType)) return directGender as GenderType;
  }
  const rawCat = String(cells.category || '').trim();
  if (!rawCat || rawCat === '未分类') return '其他';
  const first = rawCat.split('/')[0]?.trim() || '';
  if (first.includes('女')) return '女鞋';
  if (first.includes('男')) return '男鞋';
  if (first.includes('童')) return '童鞋';
  return '其他';
}

export interface GlobalFilterState {
  productStatuses: ProductStatusType[];
  positionTiers: PositionTierType[];
  gender: string;
  genders: GenderType[];
  leafCategories: string[];
  pmcCategories: string[];
  onlyActiveSku: boolean; // 只看产品定位为保留的 SKU
}

export const DEFAULT_GLOBAL_FILTER_STATE: GlobalFilterState = {
  productStatuses: [...DEFAULT_PRODUCT_STATUSES],
  positionTiers: [...ALL_POSITION_TIERS],
  gender: 'all',
  genders: [...ALL_GENDERS],
  leafCategories: [],
  pmcCategories: [],
  onlyActiveSku: true,
};

const GLOBAL_FILTER_STORAGE_KEY = 'daily_inventory_global_filter';
const GLOBAL_FILTER_STORAGE_VERSION = 4;

export function readGlobalFilter(storage?: Pick<Storage, 'getItem'>): GlobalFilterState {
  try {
    const saved = (storage ?? window.localStorage).getItem(GLOBAL_FILTER_STORAGE_KEY);
    if (saved) {
      const parsed: (Partial<GlobalFilterState> & { version?: number }) | null = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.productStatuses)) {
        // 旧版会随其他筛选保存默认的 false，升级后仅沿用新版的显式关闭选择。
        const { version, onlyActiveSku, ...preferences } = parsed;
        return {
          ...DEFAULT_GLOBAL_FILTER_STATE,
          ...preferences,
          genders: Array.isArray(parsed.genders)
            ? parsed.genders
            : (parsed.gender && parsed.gender !== 'all' ? [parsed.gender as GenderType] : [...ALL_GENDERS]),
          onlyActiveSku: version === GLOBAL_FILTER_STORAGE_VERSION && typeof onlyActiveSku === 'boolean'
            ? onlyActiveSku
            : DEFAULT_GLOBAL_FILTER_STATE.onlyActiveSku,
        };
      }
    }
  } catch { /* 存储不可用时采用默认筛选。 */ }
  return DEFAULT_GLOBAL_FILTER_STATE;
}

export function writeGlobalFilter(filter: GlobalFilterState, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? window.localStorage).setItem(
      GLOBAL_FILTER_STORAGE_KEY,
      JSON.stringify({ ...filter, version: GLOBAL_FILTER_STORAGE_VERSION }),
    );
  } catch { /* 存储不可用时仍允许本次会话筛选。 */ }
}

const ALL_PRODUCT_STATUS_SET = new Set<ProductStatusType>(ALL_PRODUCT_STATUSES);
const ALL_POSITION_TIER_SET = new Set<PositionTierType>(ALL_POSITION_TIERS);

const SPU_POSITION_FIELD_MAP: Record<CountryScope, string> = {
  summary: 'thaiSpuPosition',
  thai: 'thaiSpuPosition',
  philippines: 'philippinesSpuPosition',
  indonesia: 'idSpuPosition',
  malaysia: 'malaysiaSpuPosition',
  vietnam: 'vietnamSpuPosition',
};

const PRODUCT_POSITION_FIELD_MAP: Record<Exclude<CountryScope, 'summary'>, string> = {
  thai: 'thaiProductPosition',
  philippines: 'philippinesProductPosition',
  indonesia: 'idProductPosition',
  malaysia: 'malaysiaProductPosition',
  vietnam: 'vietnamProductPosition',
};

interface CompiledGlobalFilter {
  productStatusSet: Set<ProductStatusType>;
  checkPositionTier: boolean;
  positionTierSet: Set<PositionTierType>;
  spuFieldKey: string;
  productFallbackKey: string;
  onlyActiveSku: boolean;
  useGenderArray: boolean;
  emptyGenders: boolean;
  checkGenderArray: boolean;
  genderSet: Set<GenderType>;
  singleGender: string | null;
  leafCategories: readonly string[];
  pmcCategorySet: Set<string> | null;
}

function compileGlobalFilter(
  filter: GlobalFilterState,
  countryScope: CountryScope,
): CompiledGlobalFilter {
  const useGenderArray = Array.isArray(filter.genders);
  const emptyGenders = useGenderArray && filter.genders.length === 0;
  const checkGenderArray = useGenderArray && !emptyGenders && filter.genders.length < ALL_GENDERS.length;
  return {
    productStatusSet: new Set(filter.productStatuses),
    checkPositionTier: filter.positionTiers.length > 0 && filter.positionTiers.length < ALL_POSITION_TIERS.length,
    positionTierSet: new Set(filter.positionTiers),
    spuFieldKey: SPU_POSITION_FIELD_MAP[countryScope] || 'thaiProductPosition',
    productFallbackKey: countryScope === 'summary' ? '' : (PRODUCT_POSITION_FIELD_MAP[countryScope] || 'vietnamProductPosition'),
    onlyActiveSku: Boolean(filter.onlyActiveSku),
    useGenderArray,
    emptyGenders,
    checkGenderArray,
    genderSet: new Set(checkGenderArray ? filter.genders : []),
    singleGender: !useGenderArray && filter.gender && filter.gender !== 'all' ? filter.gender : null,
    leafCategories: filter.leafCategories,
    pmcCategorySet: filter.pmcCategories.length > 0 ? new Set(filter.pmcCategories) : null,
  };
}

function matchCompiledGlobalFilter(
  item: Item,
  compiled: CompiledGlobalFilter,
  countryScope: CountryScope,
): boolean {
  const cells = item.cells || {};

  // 1. 商品状态过滤 (独立于启用状态；默认剔除「停售」)
  // 遵循业务规范：商品状态（在售/待上架/清货中/停售）与启用状态（启用/禁用）严格分离；启用状态目前全量展示，不参与停售过滤。
  const rawProductStatus = String(cells.productStatus || '').trim() as ProductStatusType;
  const isDiscontinued =
    rawProductStatus === '停售' ||
    (rawProductStatus as string) === '淘汰';
  const effectiveProductStatus: ProductStatusType = isDiscontinued
    ? '停售'
    : (rawProductStatus && ALL_PRODUCT_STATUS_SET.has(rawProductStatus)
      ? rawProductStatus
      : '在售');

  if (!compiled.productStatusSet.has(effectiveProductStatus)) {
    return false;
  }

  // 2. 款式定位过滤 (分站点 SPU 动态分级)
  if (compiled.checkPositionTier) {
    const itemPosition = String(
      countryScope === 'summary'
        ? cells[compiled.spuFieldKey] ||
          cells.thaiSpuPosition ||
          cells.philippinesSpuPosition ||
          cells.idSpuPosition ||
          cells.malaysiaSpuPosition ||
          cells.vietnamSpuPosition ||
          cells.thaiProductPosition ||
          cells.philippinesProductPosition ||
          cells.idProductPosition ||
          cells.malaysiaProductPosition ||
          cells.vietnamProductPosition ||
          ''
        : cells[compiled.spuFieldKey] || cells[compiled.productFallbackKey] || '',
    ).trim() as PositionTierType;

    if (itemPosition && ALL_POSITION_TIER_SET.has(itemPosition) && !compiled.positionTierSet.has(itemPosition)) {
      return false;
    }
  }

  // 2.5 产品定位独立于款式分级：仅接受明确的「保留」。
  if (compiled.onlyActiveSku && !matchesRetainedProductPosition(cells, countryScope)) return false;

  // 3. 性别多选过滤 (优先 genders，向后兼容单选 gender)
  if (compiled.useGenderArray) {
    if (compiled.emptyGenders) {
      return false;
    }
    if (compiled.checkGenderArray) {
      const itemGender = getItemGender(item);
      if (!compiled.genderSet.has(itemGender)) {
        return false;
      }
    }
  } else if (compiled.singleGender) {
    const itemGender = getItemGender(item);
    if (itemGender !== compiled.singleGender) {
      return false;
    }
  }

  // 4. 品类过滤
  if (compiled.leafCategories.length > 0) {
    const itemCategory = String(cells.category || '').trim();
    let isMatched = false;
    for (let i = 0; i < compiled.leafCategories.length; i += 1) {
      const cat = compiled.leafCategories[i];
      if (itemCategory === cat || itemCategory.endsWith(`-${cat}`) || itemCategory.includes(cat)) {
        isMatched = true;
        break;
      }
    }
    if (!isMatched) return false;
  }

  // 5. 工艺分类过滤 (冷粘 / 注塑)
  if (compiled.pmcCategorySet) {
    const itemCraft = String(cells.appReorderTypePmcCategory || cells.pmcCategory || '').trim();
    if (itemCraft && !compiled.pmcCategorySet.has(itemCraft)) {
      return false;
    }
  }

  return true;
}

export function matchGlobalFilter(
  item: Item,
  filter: GlobalFilterState,
  countryScope: CountryScope = 'summary',
): boolean {
  return matchCompiledGlobalFilter(item, compileGlobalFilter(filter, countryScope), countryScope);
}

export function filterInventoryItems(items: readonly Item[], filter: GlobalFilterState, scope: CountryScope) {
  const compiledBase = compileGlobalFilter({ ...filter, onlyActiveSku: false }, scope);
  const itemsBeforeRetention: Item[] = [];
  const filteredItems: Item[] = [];
  const onlyActiveSku = Boolean(filter.onlyActiveSku);

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!matchCompiledGlobalFilter(item, compiledBase, scope)) continue;
    itemsBeforeRetention.push(item);
    if (onlyActiveSku && matchesRetainedProductPosition(item.cells, scope)) {
      filteredItems.push(item);
    }
  }

  return {
    filteredItems: onlyActiveSku ? filteredItems : itemsBeforeRetention,
    itemsBeforeRetention,
  };
}

export interface GlobalFilterPopoverProps {
  filter: GlobalFilterState;
  onChange: (next: GlobalFilterState) => void;
  totalSkuCount?: number;
  filteredSkuCount?: number;
  className?: string;
}

export const GlobalFilterPopover = memo<GlobalFilterPopoverProps>(function GlobalFilterPopover({
  filter,
  onChange,
  totalSkuCount,
  filteredSkuCount,
  className = '',
}) {
  const { t, td } = useLocale();
  const [open, setOpen] = useState(false);

  // 默认只看保留品，并过滤停售商品。
  const isDefault = useMemo(() => {
    const statusIsDefault =
      filter.productStatuses.length === DEFAULT_PRODUCT_STATUSES.length &&
      DEFAULT_PRODUCT_STATUSES.every((s) => filter.productStatuses.includes(s));
    const positionIsDefault = filter.positionTiers.length === ALL_POSITION_TIERS.length;
    const genderIsDefault =
      !filter.genders ||
      (filter.genders.length === ALL_GENDERS.length &&
        ALL_GENDERS.every((g) => filter.genders.includes(g)));
    const otherIsDefault =
      filter.gender === 'all' &&
      filter.leafCategories.length === 0 &&
      filter.pmcCategories.length === 0 &&
      filter.onlyActiveSku === DEFAULT_GLOBAL_FILTER_STATE.onlyActiveSku;
    return statusIsDefault && positionIsDefault && genderIsDefault && otherIsDefault;
  }, [filter]);

  // 判断是否为完全不过滤状态（全部商品状态勾选）
  const isShowAll = useMemo(() => {
    return (
      filter.productStatuses.length === ALL_PRODUCT_STATUSES.length &&
      filter.positionTiers.length === ALL_POSITION_TIERS.length &&
      (!filter.genders || filter.genders.length === ALL_GENDERS.length) &&
      filter.gender === 'all' &&
      filter.leafCategories.length === 0 &&
      filter.pmcCategories.length === 0 &&
      !filter.onlyActiveSku
    );
  }, [filter]);

  // 自定义生效过滤条件数
  const activeCustomFilterCount = useMemo(() => {
    let count = 0;
    if (filter.productStatuses.length !== DEFAULT_PRODUCT_STATUSES.length) count++;
    if (filter.positionTiers.length < ALL_POSITION_TIERS.length) count++;
    if (filter.genders && filter.genders.length < ALL_GENDERS.length) count++;
    else if (!filter.genders && filter.gender !== 'all') count++;
    if (filter.leafCategories.length > 0) count += filter.leafCategories.length;
    if (filter.pmcCategories.length > 0) count += filter.pmcCategories.length;
    if (filter.onlyActiveSku !== DEFAULT_GLOBAL_FILTER_STATE.onlyActiveSku) count++;
    return count;
  }, [filter]);

  const toggleProductStatus = (status: ProductStatusType) => {
    const next = filter.productStatuses.includes(status)
      ? filter.productStatuses.filter((s) => s !== status)
      : [...filter.productStatuses, status];
    onChange({ ...filter, productStatuses: next });
  };

  const togglePositionTier = (tier: PositionTierType) => {
    const next = filter.positionTiers.includes(tier)
      ? filter.positionTiers.filter((t) => t !== tier)
      : [...filter.positionTiers, tier];
    onChange({ ...filter, positionTiers: next });
  };

  const handleResetToDefault = () => {
    onChange({
      ...DEFAULT_GLOBAL_FILTER_STATE,
    });
  };

  const toggleGender = (g: GenderType) => {
    const currentGenders = filter.genders || [...ALL_GENDERS];
    const next = currentGenders.includes(g)
      ? currentGenders.filter((item) => item !== g)
      : [...currentGenders, g];
    onChange({
      ...filter,
      genders: next,
      gender:
        next.length === 1
          ? next[0]
          : next.length === ALL_GENDERS.length
          ? 'all'
          : next.join(','),
    });
  };

  const handleShowAll = () => {
    onChange({
      productStatuses: [...ALL_PRODUCT_STATUSES],
      positionTiers: [...ALL_POSITION_TIERS],
      gender: 'all',
      genders: [...ALL_GENDERS],
      leafCategories: [],
      pmcCategories: [],
      onlyActiveSku: false,
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`global-filter-trigger spu-popover-trigger ${!isDefault ? 'active' : ''} ${className}`}
          aria-label={t('全局商品状态与多维筛选', 'Global product & multi-dimension filters')}
        >
          <Filter size={13} className="trigger-icon" />
          <span className="trigger-label">{t('全局筛选', 'Global Filter')}</span>
          {isDefault && (
            <span
              className="trigger-default-badge font-mono"
              title={t('只看保留，已过滤停售', 'Retained only, discontinued excluded')}
            >
              {t('只看保留', 'Retained')}
            </span>
          )}
          {isShowAll && (
            <span className="trigger-count font-mono">{t('(全量)', '(All)')}</span>
          )}
          {!isDefault && !isShowAll && (
            <span className="trigger-badge font-mono">+{activeCustomFilterCount}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={6}
        className="global-filter-popover-content spu-filter-popover-content"
        style={{ width: 360, padding: 14 }}
      >
        {/* 标题与操作栏 */}
        <div className="global-filter-header flex items-center justify-between pb-2 mb-3 border-b border-border/50">
          <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
            <Filter size={14} className="text-primary" />
            <span>{t('全局数据筛选', 'Global Data Filter')}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              onClick={handleShowAll}
              title={t('展示所有商品状态与定位（包含停售）', 'Show all product statuses and tiers (incl. discontinued)')}
            >
              {t('全选显示', 'Show All')}
            </button>
            <span className="text-border">|</span>
            <button
              type="button"
              className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium"
              onClick={handleResetToDefault}
              title={t('恢复只看保留，并过滤停售商品', 'Reset to retained only & active')}
            >
              <RotateCcw size={10} />
              {t('恢复默认', 'Reset')}
            </button>
          </div>
        </div>

        {/* 1. 商品状态多选 */}
        <div className="global-filter-section mb-3.5">
          <div className="section-title-row flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-foreground/80 flex items-center gap-1">
              <Tag size={12} className="text-primary/70" />
              {t('商品状态', 'Product Status')}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {filter.productStatuses.includes('停售')
                ? t('已包含停售商品', 'Includes discontinued')
                : t('默认已剔除停售', 'Discontinued hidden')}
            </span>
          </div>
          <div className="chip-grid grid grid-cols-2 gap-1.5">
            {ALL_PRODUCT_STATUSES.map((st) => {
              const selected = filter.productStatuses.includes(st);
              const isDiscontinued = st === '停售';
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => toggleProductStatus(st)}
                  className={`chip-btn text-xs py-1 px-2 rounded border transition-all text-center ${
                    selected
                      ? isDiscontinued
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400 font-semibold'
                        : 'bg-primary/15 border-primary/40 text-primary font-semibold'
                      : 'bg-muted/40 border-transparent text-muted-foreground hover:bg-muted/70'
                  }`}
                >
                  {td(st)}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1.5 适用性别多选 (小标注：全局筛选大于页内) */}
        <div className="global-filter-section mb-3.5">
          <div className="section-title-row flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-foreground/80 flex items-center gap-1">
              <Users size={12} className="text-purple-500/80" />
              {t('适用性别', 'Gender Segment')}
            </span>
            <span className="text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/40 font-normal">
              {t('全局筛选大于页内', 'Global overrides page')}
            </span>
          </div>
          <div className="chip-grid grid grid-cols-4 gap-1.5">
            {ALL_GENDERS.map((g) => {
              const currentGenders = filter.genders || [...ALL_GENDERS];
              const selected = currentGenders.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => toggleGender(g)}
                  className={`chip-btn text-xs py-1 px-2 rounded border transition-all text-center ${
                    selected
                      ? 'bg-primary/15 border-primary/40 text-primary font-semibold'
                      : 'bg-muted/40 border-transparent text-muted-foreground hover:bg-muted/70'
                  }`}
                >
                  {td(g)}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. 款色定位多选 */}
        <div className="global-filter-section mb-3.5">
          <div className="section-title-row flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-foreground/80 flex items-center gap-1">
              <Sparkles size={12} className="text-amber-500/70" />
              {t('货盘定位', 'Style & Color Tier')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={`text-[10px] px-1.5 py-0.5 rounded transition-colors cursor-pointer border ${
                  filter.onlyActiveSku
                    ? 'bg-primary/20 text-primary border-primary/40 font-semibold'
                    : 'text-muted-foreground border-transparent hover:text-foreground hover:bg-muted/60'
                }`}
                onClick={() => onChange({ ...filter, onlyActiveSku: !filter.onlyActiveSku })}
                aria-pressed={Boolean(filter.onlyActiveSku)}
                title={t(
                  '只显示产品定位为保留的 SKU；定位维护不受此项限制',
                  'Only show retained SKUs; positioning page is unaffected',
                )}
              >
                {filter.onlyActiveSku && <span aria-hidden="true">✓ </span>}
                {t('只看保留', 'Retained Only')}
              </button>
              <button
                type="button"
                className="text-[10px] text-primary/80 hover:underline cursor-pointer"
                onClick={() => {
                  const isOnlyCore =
                    filter.positionTiers.length === 2 &&
                    filter.positionTiers.includes('T0') &&
                    filter.positionTiers.includes('T1');
                  onChange({
                    ...filter,
                    positionTiers: isOnlyCore ? [...ALL_POSITION_TIERS] : ['T0', 'T1'],
                  });
                }}
              >
                {filter.positionTiers.length === 2 &&
                filter.positionTiers.includes('T0') &&
                filter.positionTiers.includes('T1')
                  ? t('全选定位', 'All Tiers')
                  : t('仅看T0/T1主力', 'T0/T1 Core')}
              </button>
            </div>
          </div>
          <div className="chip-grid grid grid-cols-3 gap-1.5">
            {ALL_POSITION_TIERS.map((tier) => {
              const selected = filter.positionTiers.includes(tier);
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => togglePositionTier(tier)}
                  className={`chip-btn text-xs py-1 px-2 rounded border transition-all text-center ${
                    selected
                      ? 'bg-primary/15 border-primary/40 text-primary font-semibold'
                      : 'bg-muted/40 border-transparent text-muted-foreground hover:bg-muted/70'
                  }`}
                >
                  {td(tier)}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. 工艺分类 (冷粘 / 注塑) */}
        <div className="global-filter-section mb-3">
          <div className="section-title-row flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold text-foreground/80 flex items-center gap-1">
              <Layers size={12} className="text-blue-500/70" />
              {t('工艺', 'Craft')}
            </span>
            {filter.pmcCategories.length > 0 && (
              <button
                type="button"
                className="text-[10px] text-destructive hover:underline"
                onClick={() => onChange({ ...filter, pmcCategories: [] })}
              >
                {t('清除', 'Clear')}
              </button>
            )}
          </div>
          <div className="chip-grid grid grid-cols-2 gap-1.5">
            {['冷粘', '注塑'].map((craft) => {
              const selected = filter.pmcCategories.includes(craft);
              return (
                <button
                  key={craft}
                  type="button"
                  onClick={() => {
                    const next = selected
                      ? filter.pmcCategories.filter((p) => p !== craft)
                      : [...filter.pmcCategories, craft];
                    onChange({ ...filter, pmcCategories: next });
                  }}
                  className={`chip-btn text-xs py-1 px-2 rounded border transition-all text-center ${
                    selected
                      ? 'bg-primary/15 border-primary/40 text-primary font-semibold'
                      : 'bg-muted/40 border-transparent text-muted-foreground hover:bg-muted/70'
                  }`}
                >
                  {td(craft)}
                </button>
              );
            })}
          </div>
        </div>

        {/* 底部统计信息 */}
        {totalSkuCount !== undefined && (
          <div className="footer-status-row flex items-center justify-between pt-2 border-t border-border/50 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-1 font-mono">
              <Info size={11} />
              <span>
                {t('匹配:', 'Matched:')} <strong className="text-foreground">{filteredSkuCount ?? totalSkuCount}</strong> / {totalSkuCount} SKUs
              </span>
            </div>
            <button
              type="button"
              className="text-primary font-medium hover:underline"
              onClick={() => setOpen(false)}
            >
              {t('完成', 'Done')}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
});
