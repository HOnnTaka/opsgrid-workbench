import React, {
  memo,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useDeferredValue,
} from 'react';
import { createPortal } from 'react-dom';
import { useAppBuildReloadGuard } from '@/hooks/use-app-build-update';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Tags,
  ShieldAlert,
  Upload,
  RotateCcw,
  Sparkles,
  Layers,
  Check,
  X,
  FileCheck2,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  ExternalLink,
  Percent,
  Search,
  Eye,
  Table2,
  LayoutGrid,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@client/src/components/ui/popover';
import { Button } from '@client/src/components/ui/button';
import { Input } from '@client/src/components/ui/input';
import { toast } from 'sonner';
import { useLocale, tStatic } from '@/i18n';
import {
  MaintenanceContextMenu,
  type MaintenanceContextMenuAction,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@client/src/components/ui/dropdown-menu';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import { formatDisplayStyleCode, matchesColorSearchQuery } from '@shared/style-code-format';
import { buildStylePositionUpdates } from './style-position-updates';
import { clearSubmittedDraftFields, clearSubmittedDraftValues } from './maintenance-draft-state';
import {
  captureRelatedPositionDrafts,
  clearSupersededTargetAndAllocationPositionDrafts,
  verifiedPositionChanges,
  type CrossPagePositionChange,
} from './position-cross-page-drafts';
import type { Item, Config, CountryScope } from './types';
import {
  COUNTRIES,
  COUNTRY_PROP_MAP,
  SCOPE_TO_COUNTRY_PROP,
  SCOPE_TO_COUNTRY_NAME,
  POSITION_TIERS,
  COLOR_STATUSES,
  type CountryName,
  type PositionCountryProp,
  type PositionTier,
  type ColorStatus,
  type StyleColorPositionItem,
  type StylePositionDiffItem,
  type ColorPositionRow,
  type SkuPositionRow,
  type SpuPositionGroup,
  type SpuPositionDraftMap,
  type ColorStatusDraftMap,
  type ProductStatusDraftMap,
  PRODUCT_STATUSES,
  PRODUCT_STATUS_CONFIGS,
  getProductStatusDrafts,
  saveProductStatusDrafts as persistProductStatusDrafts,
  fetchStylePositionsFromBackend,
  saveStylePositionsToBackend,
  getSavedStylePositions,
  getStylePositionDrafts,
  saveStylePositionDrafts as persistStylePositionDrafts,
  clearStylePositionDrafts,
  getSpuPositionDrafts,
  saveSpuPositionDrafts as persistSpuPositionDrafts,
  getColorStatusDrafts,
  saveColorStatusDrafts as persistColorStatusDrafts,
  clearAllPositionDrafts,
  buildSpuPositionGroups,
  buildStyleColorSkcIndex,
  buildStyleImageIndex,
  EMPTY_STYLE_COLOR_SKC_INDEX,
  resolveStyleImageFromIndex,
  resolveStyleSkcFromIndex,
  updateSpuTierDraft,
  updateColorStatusDraft,
  updateSkuStatusDraft,
  batchApplyColorStatusUpdates,
  batchApplySpuTierUpdates,
  batchSetSkuStatusForCountries,
  batchUpdateSpuPositions,
  batchEliminateSpu,
  batchCopyCountryPositions,
  batchSetColorStatusForCountries,
  batchUpdateSpuCountryColorStatus,
  computeStylePositionDiffs,
  exportStylePositionsToExcel,
  parseStylePositionsFromExcel,
  normalizePositionTier,
  normalizeColorStatus,
  resolveTierFromSeed,
  isSpuGroupDiscontinued,
  computeStylePositionStatistics,
  matchesSpuPositionFilter,
  getColorStatusLabel,
  getPositionTierLabel,
  getProductStatusLabel,
  type StyleImageIndex,
} from './style-position-service';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import PositionTierSelector from './PositionTierSelector';
import ProductStatusSelector from './ProductStatusSelector';
import ColorStatusSelector from './ColorStatusSelector';
import TierGuidelinesModal from './TierGuidelinesModal';
import StylePositionDiffDrawer from './StylePositionDiffDrawer';
import { DraftDock } from './DraftDock';
import {
  describeWriteAction,
  describeWriteDenial,
  notifyWriteDenial,
  useInventoryAccess,
} from '@client/src/hooks/use-inventory-access';
import { ConfigChangePanel } from '@client/src/components/business-ui/config-change-panel';
import { MAINTENANCE_SAVED_MESSAGE } from '@shared/maintenance-batch';
import {
  CONFIG_CHANGE_SUBMIT_CHUNK_SIZE,
  submitInventoryConfigChange,
} from './config-change-service';
import ConfigAuditDrawer, { type EnrichedConfigAuditLogEntry } from './ConfigAuditDrawer';
import { NewProductAutoPositionDialog } from './NewProductAutoPositionDialog';
import ImagePreviewModal, { ImageHoverPreviewCard, useImageHoverPreview, useImagePreview } from './ImagePreviewModal';
import { useSkuFocus, useKeepAliveFocusConsumer } from './SkuFocusContext';
import {
  LeafCategoryFilterPopover,
  PmcFilterPopover,
  SortFilterPopover,
  PositionFilterPopover,
} from '../../components/business-ui/SpuFilterPopovers/SpuFilterPopovers';
import type { SortOrder, SortOptionItem } from '../../components/business-ui/SpuFilterPopovers/types';
import { MaintenanceToolbar, MaintenanceMoreMenu } from './MaintenanceToolbar';
import { OperationalEmptyState } from '../../components/business-ui/OperationalPage';
import './style-position-config-page.css';
import './config-placeholder-page.css';
import { SpuCardImage } from './SpuCardImage';
import {
  PositionWorkbookGrid,
  type PositionGridContextMenuPayload,
} from './PositionWorkbookGrid';

export interface StyleColorPositionConfigPageProps {
  items?: Item[];
  allSheetItems?: Item[];
  configs?: Config[];
  isActive?: boolean;
  countryScope?: CountryScope;
  decisionRowsByLegacyId?:
    | ReadonlyMap<string, DecisionRowV2>
    | Map<string, DecisionRowV2>
    | Record<string, DecisionRowV2>;
  includeDiscontinued?: boolean;
}


const PROP_TO_COUNTRY_NAME: Record<
  'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
  string
> = {
  thailand: '泰国',
  philippines: '菲律宾',
  indonesia: '印度尼西亚',
  malaysia: '马来西亚',
  vietnam: '越南',
};

export type PositionSortKey =
  | 'sales'
  | 'firstOrderDate'
  | 'spu'
  | 'draft_first'
  | 'eliminated_first';

const POSITION_VIEW_MODE_STORAGE_KEY = 'daily_inventory_position_view_mode';

function readStoredPositionViewMode(): 'table' | 'card' {
  if (typeof window === 'undefined') return 'table';
  try {
    return window.localStorage.getItem(POSITION_VIEW_MODE_STORAGE_KEY) === 'card'
      ? 'card'
      : 'table';
  } catch {
    return 'table';
  }
}

const EMPTY_STYLE_IMAGE_INDEX: StyleImageIndex = {
  spuImages: new Map(),
  colorImages: new Map(),
  knownSpuKeys: new Set(),
};

const EMPTY_STRING_SET = new Set<string>();

function buildColorKeySignature(
  colors: ReadonlyArray<ColorPositionRow>,
  activeSet: ReadonlySet<string>,
): string {
  if (activeSet.size === 0 || colors.length === 0) return '';
  const matched: string[] = [];
  for (let i = 0; i < colors.length; i += 1) {
    const k = colors[i].key;
    if (activeSet.has(k)) matched.push(k);
  }
  return matched.length > 0 ? matched.join('\0') : '';
}

interface SpuPositionCardProps {
  group: SpuPositionGroup;
  isExpanded: boolean;
  selectedColorKeysSig: string;
  expandedColorKeysSig: string;
  viewScope: CountryScope;
  activeSingleProp?: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam';
  activeCountryLabel: string;
  readOnly: boolean;
  onToggleExpand: (spu: string) => void;
  onToggleSelectSpu: (group: SpuPositionGroup) => void;
  onToggleSelectRow: (key: string) => void;
  onToggleColorExpand: (colorKey: string) => void;
  onSpuProductStatusChange: (spu: string, status: string | null) => void;
  onColorProductStatusChange: (spu: string, color: string, status: string | null) => void;
  onSkuProductStatusChange: (sku: string, status: string | null) => void;
  onSpuTierChange: (
    spu: string,
    country: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
    tier: PositionTier,
  ) => void;
  onColorStatusChange: (
    spu: string,
    color: string,
    country: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
    status: ColorStatus,
  ) => void;
  onSkuStatusChange: (
    spu: string,
    color: string,
    sku: string,
    country: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
    status: ColorStatus,
  ) => void;
  onSpuBatchSet: (group: SpuPositionGroup, tier: PositionTier) => void;
  onSpuEliminate: (group: SpuPositionGroup) => void;
  onSpuRevert: (group: SpuPositionGroup) => void;
  onSpuCopyThaiToOthers: (group: SpuPositionGroup) => void;
  onSpuCountryColorsBatchStatus: (
    group: SpuPositionGroup,
    country: PositionCountryProp | 'all',
    status: ColorStatus,
  ) => void;
  onSetRowEliminated: (colorRow: ColorPositionRow) => void;
  onSetSkuEliminated: (skuItem: SkuPositionRow) => void;
  onResetRowDraft: (key: string) => void;
  onJumpToSpuHierarchy: (spu: string) => void;
  onJumpToReorderAllocation: (spu: string) => void;
  onOpenContextMenu: (params: {
    x: number;
    y: number;
    group: SpuPositionGroup;
    colorRow?: ColorPositionRow;
    skuItem?: SkuPositionRow;
    countryProp?: PositionCountryProp;
  }) => void;
  onOpenImagePreview: (src: string, title: string) => void;
  onTrackImageHover: (event: React.MouseEvent<HTMLElement>, src?: string, title?: string) => void;
  onClearImageHover: () => void;
}

const SpuPositionCard = memo(
  ({
    group,
    isExpanded,
    selectedColorKeysSig,
    expandedColorKeysSig,
    viewScope,
    activeSingleProp,
    activeCountryLabel,
    readOnly,
    onToggleExpand,
    onToggleSelectSpu,
    onToggleSelectRow,
    onToggleColorExpand,
    onSpuProductStatusChange,
    onColorProductStatusChange,
    onSkuProductStatusChange,
    onSpuTierChange,
    onColorStatusChange,
    onSkuStatusChange,
    onSpuBatchSet,
    onSpuEliminate,
    onSpuRevert,
    onSpuCopyThaiToOthers,
    onSpuCountryColorsBatchStatus,
    onSetRowEliminated,
    onSetSkuEliminated,
    onResetRowDraft,
    onJumpToSpuHierarchy,
    onJumpToReorderAllocation,
    onOpenContextMenu,
    onOpenImagePreview,
    onTrackImageHover,
    onClearImageHover,
  }: SpuPositionCardProps) => {
    const { locale, isEn, t, tf, td, tc, nf } = useLocale();
    const selectedColorKeySet = useMemo(
      () => (selectedColorKeysSig ? new Set(selectedColorKeysSig.split('\0')) : EMPTY_STRING_SET),
      [selectedColorKeysSig],
    );
    const expandedColorKeySet = useMemo(
      () => (expandedColorKeysSig ? new Set(expandedColorKeysSig.split('\0')) : EMPTY_STRING_SET),
      [expandedColorKeysSig],
    );

    const isSpuSelected =
      group.colors.length > 0 && group.colors.every((c) => selectedColorKeySet.has(c.key));
    const isSpuPartiallySelected =
      !isSpuSelected && group.colors.some((c) => selectedColorKeySet.has(c.key));

    return (
      <div
        className={`sp-spu-card ${
          group.isDraft ? 'is-draft' : ''
        } ${group.hasEliminated ? 'has-eliminated' : ''}`}
      >
        {/* SPU 卡片头部 */}
        <div
          className="sp-spu-card-header"
          onContextMenu={(e) => {
            e.preventDefault();
            onOpenContextMenu({
              x: e.clientX,
              y: e.clientY,
              group,
            });
          }}
        >
          {/* 左侧：折叠展开 + 勾选 + 缩略图 + 款号与标签 */}
          <div className="sp-spu-header-left">
            <button
              type="button"
              onClick={() => onToggleExpand(group.spu)}
              className="sp-spu-expand-btn"
              title={isExpanded ? t('收起颜色明细', 'Collapse color details') : t('展开颜色明细', 'Expand color details')}
            >
              <ChevronRight
                className={`w-4 h-4 transition-transform duration-150 ${
                  isExpanded ? 'rotate-90' : ''
                }`}
              />
            </button>

            <input
              type="checkbox"
              checked={isSpuSelected}
              ref={(el) => {
                if (el) el.indeterminate = isSpuPartiallySelected;
              }}
              onChange={() => onToggleSelectSpu(group)}
              className="cursor-pointer shrink-0"
              title={
                isSpuSelected
                  ? t('取消全选本款颜色', 'Deselect all colors in style')
                  : t('全选本款所有颜色', 'Select all colors in style')
              }
            />

            {/* SPU 款级商品状态快捷维护 */}
            <div className="flex items-center gap-1 bg-muted/40 px-1.5 py-0.5 rounded border border-border/50 shrink-0">
              <span className="text-[10px] font-semibold text-muted-foreground">{t('状态:', 'Status:')}</span>
              <ProductStatusSelector
                value={group.productStatus}
                originalValue={group.savedProductStatus}
                isDraft={group.isProductStatusDraft}
                onChange={(st) => onSpuProductStatusChange(group.spu, st)}
                titlePrefix={t('款级商品状态', 'Style Product Status')}
                mini
              />
            </div>

            {/* SPU 海报缩略图 */}
            <div
              className="sp-spu-poster-wrap"
              onClick={() => {
                if (group.image) onOpenImagePreview(group.image, group.spu);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  group,
                });
              }}
              onMouseEnter={(e) => onTrackImageHover(e, group.image || undefined, group.spu)}
              onMouseMove={(e) => onTrackImageHover(e, group.image || undefined, group.spu)}
              onMouseLeave={onClearImageHover}
            >
              {group.image ? (
                <SpuCardImage
                  src={group.image}
                  alt={group.spu}
                  size="thumb"
                  className="sp-spu-poster-img"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[10px] font-mono text-muted-foreground">
                  SPU
                </div>
              )}
            </div>

            {/* 款号与标签 */}
            <div className="sp-spu-title-meta">
              <div className="flex items-center gap-1.5">
                <span
                  className="sp-spu-code hover:text-primary cursor-pointer transition-colors"
                  onClick={() => onJumpToSpuHierarchy(group.spu)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      group,
                    });
                  }}
                  title={t('前往库销看板展开款色码分析（右键跳转其他维护页）', 'Open style/color/size analysis (right-click for other maintenance pages)')}
                >
                  {group.spu}
                </span>
                {group.isDraft && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                    title={t('本款包含待提交草稿', 'This style has unsaved drafts')}
                  />
                )}
                {(activeSingleProp
                  ? group.spuPositions[activeSingleProp] === '淘汰' ||
                    group.colors.some(
                      (c) =>
                        c[activeSingleProp] === '淘汰' ||
                        c[`${activeSingleProp}Status`] === '淘汰',
                    )
                  : group.hasEliminated) && (
                  <span className="sp-badge-obsolete">
                    <ShieldAlert className="w-3 h-3 inline mr-0.5" />{t('包含淘汰', 'Has Obsolete')}
                  </span>
                )}
              </div>
              <div className="sp-spu-tags">
                <span className="sp-tag-pill">
                  {td(group.leafCategory || group.category)}
                </span>
                <span className="sp-tag-pill">{td(group.pmc)}</span>
                <span className="sp-tag-pill font-mono text-[10px]">
                  {tf('{colorCount} 色 / {skuCount} SKU', '{colorCount} colors / {skuCount} SKUs', {
                    colorCount: nf(group.colorCount),
                    skuCount: nf(group.skuCount),
                  })}
                </span>
              </div>
            </div>
          </div>

          {/* 中间：销量与库存概要指标 */}
          <div className="sp-spu-header-stats">
            <div className="sp-stat-metric">
              <span className="sp-stat-metric-label">7d/30d/90d</span>
              <span className="sp-stat-metric-val inline-grid grid-cols-[36px_10px_42px_10px_46px] items-center justify-end font-mono tabular-nums">
                <span className="text-right">{nf(group.sales7d)}</span>
                <span className="text-center text-muted-foreground/30 select-none">/</span>
                <span className="text-right">{nf(group.sales30d)}</span>
                <span className="text-center text-muted-foreground/30 select-none">/</span>
                <span className="text-right">{nf(group.sales90d)}</span>
              </span>
            </div>
            <div className="sp-stat-metric">
              <span className="sp-stat-metric-label">{t('可用库存', 'Avail. Stock')}</span>
              <span className="sp-stat-metric-val">
                {nf(group.availableStock)}
              </span>
            </div>
          </div>

          {/* 右侧：当前站点 SPU 款级定位选择器 + 其他国芯片 + 操作 */}
          <div className="sp-spu-header-controls">
            {/* 单国聚焦模式下的 SPU 款级定位选择器 */}
            {viewScope !== 'summary' && activeSingleProp && (
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-primary">
                  {tf('{country}款级:', '{country} Tier:', { country: tc(activeCountryLabel) })}
                </span>
                <PositionTierSelector
                  value={group.spuPositions[activeSingleProp]}
                  originalValue={
                    group.savedSpuPositions[activeSingleProp]
                  }
                  isDraft={group.spuDraftCountries.includes(
                    activeSingleProp,
                  )}
                  onChange={(tier) =>
                    onSpuTierChange(
                      group.spu,
                      activeSingleProp,
                      tier,
                    )
                  }
                  countryName={activeCountryLabel}
                />
              </div>
            )}

            {/* 其他国家 SPU 款式定位芯片 */}
            <div className="sp-other-countries-chips">
              {(
                [
                  'thailand',
                  'philippines',
                  'indonesia',
                  'malaysia',
                  'vietnam',
                ] as const
              ).map((cKey) => {
                if (
                  viewScope !== 'summary' &&
                  cKey === activeSingleProp
                )
                  return null;
                const label =
                  cKey === 'thailand'
                    ? t('泰', 'TH')
                    : cKey === 'philippines'
                      ? t('菲', 'PH')
                      : cKey === 'indonesia'
                        ? t('印', 'ID')
                        : cKey === 'malaysia'
                          ? t('马', 'MY')
                          : t('越', 'VN');
                const fullCountry =
                  cKey === 'thailand'
                    ? '泰国'
                    : cKey === 'philippines'
                      ? '菲律宾'
                      : cKey === 'indonesia'
                        ? '印度尼西亚'
                        : cKey === 'malaysia'
                          ? '马来西亚'
                          : '越南';
                const tier = group.spuPositions[cKey];
                const isDraft =
                  group.spuDraftCountries.includes(cKey);
                return (
                  <div
                    key={cKey}
                    className={`sp-country-chip ${
                      isDraft ? 'is-draft' : ''
                    }`}
                  >
                    <span className="sp-country-chip-label">
                      {label}
                    </span>
                    <PositionTierSelector
                      value={tier}
                      originalValue={
                        group.savedSpuPositions[cKey]
                      }
                      isDraft={isDraft}
                      onChange={(newTier) =>
                        onSpuTierChange(
                          group.spu,
                          cKey,
                          newTier,
                        )
                      }
                      countryName={fullCountry}
                      mini
                    />
                  </div>
                );
              })}
            </div>

            {/* 独立操作按钮与下拉 */}
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onJumpToSpuHierarchy(group.spu)}
                className="h-7 px-2 text-[11px] gap-1 text-primary border-primary/30 hover:bg-primary/10 hover:border-primary cursor-pointer font-medium"
                title={t('前往库销看板展开款色码分析', 'Open style/color/size analysis')}
              >
                <ExternalLink size={11} />
                {t('分析', 'Analyze')}
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <ChevronDown size={13} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="frosted-popover w-56 text-xs"
                >
                  <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                    {tf('【{spu}】全款快捷设置', '[{spu}] Style Quick Actions', { spu: group.spu })}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => onSpuBatchSet(group, 'T0')}
                    className="cursor-pointer gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    {t('款级设为 T0', 'Set Tier: T0')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onSpuBatchSet(group, 'T1')}
                    className="cursor-pointer gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                    {t('款级设为 T1', 'Set Tier: T1')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onSpuBatchSet(group, 'T2')}
                    className="cursor-pointer gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    {t('款级设为 T2', 'Set Tier: T2')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onSpuBatchSet(group, '新品')}
                    className="cursor-pointer gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-purple-500" />
                    {t('款级设为 新品', 'Set Tier: New Arrival')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={readOnly || group.colors.length === 0}
                    onClick={() =>
                      onSpuCountryColorsBatchStatus(
                        group,
                        activeSingleProp || 'all',
                        '保留',
                      )
                    }
                    className="cursor-pointer text-emerald-600"
                  >
                    {tf('本款{country}全色保留', 'Keep All Colors ({country})', {
                      country: activeSingleProp ? tc(activeCountryLabel) : t('全站', 'All Markets'),
                    })}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={readOnly || group.colors.length === 0}
                    onClick={() =>
                      onSpuCountryColorsBatchStatus(
                        group,
                        activeSingleProp || 'all',
                        '淘汰',
                      )
                    }
                    className="cursor-pointer text-destructive"
                  >
                    {tf('本款{country}全色淘汰', 'Obsolete All Colors ({country})', {
                      country: activeSingleProp ? tc(activeCountryLabel) : t('全站', 'All Markets'),
                    })}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => onSpuCopyThaiToOthers(group)}
                    className="cursor-pointer text-primary"
                  >
                    {t('一键复制泰国定位至其他国', 'Copy TH Positions to Other Markets')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onJumpToReorderAllocation(group.spu)}
                    className="cursor-pointer gap-2"
                  >
                    <Percent size={13} className="text-primary" />
                    {t('前往返单比例维护', 'Go to Reorder Ratio Maintenance')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onSpuEliminate(group)}
                    className="cursor-pointer text-destructive font-semibold"
                  >
                    {t('一键全款全站淘汰', 'Obsolete Entire Style Globally')}
                  </DropdownMenuItem>
                  {group.isDraft && (
                    <DropdownMenuItem
                      onClick={() => onSpuRevert(group)}
                      className="cursor-pointer text-amber-600"
                    >
                      {t('撤销本款全部修改', 'Revert All Changes for Style')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {/* 折叠展开的颜色明细子表格 */}
        {isExpanded && (
          <div
            className="sp-color-detail-wrapper"
            tabIndex={0}
            role="region"
            aria-label={t('款色明细列表', 'Style Color Detail List')}
          >
            {group.colors.length === 0 ? (
              <div className="py-3 text-center text-xs text-muted-foreground bg-muted/20 border-t">
                {t(
                  '该款暂无颜色明细数据 (可通过右上角全款快捷设置配置款级定位)',
                  'No color details for this style (use quick actions at top right to set style tier)',
                )}
              </div>
            ) : (
              <table className="sp-color-detail-table">
                <thead>
                <tr>
                  <th className="w-8 text-center"></th>
                  <th className="w-60 min-w-[240px]">{t('颜色 (SKC)', 'Color (SKC)')}</th>
                  <th
                    className="w-28 text-right font-mono"
                    title={t('近7天 / 近30天 / 近90天销量', 'Sales: 7d / 30d / 90d')}
                  >
                    7d/30d/90d
                  </th>
                  <th className="w-20 text-right">{t('可用库存', 'Avail. Stock')}</th>
                  <th className="w-24 text-center">{t('商品状态', 'Product Status')}</th>

                  {viewScope === 'summary' ? (
                    <>
                      {(
                        [
                          { prop: 'thailand', label: '泰国', fullCountry: '泰国' },
                          { prop: 'philippines', label: '菲律宾', fullCountry: '菲律宾' },
                          { prop: 'indonesia', label: '印尼', fullCountry: '印度尼西亚' },
                          { prop: 'malaysia', label: '马来', fullCountry: '马来西亚' },
                          { prop: 'vietnam', label: '越南', fullCountry: '越南' },
                        ] as const
                      ).map(({ prop, label, fullCountry }) => (
                        <th key={prop} className="w-44 text-center">
                          <div className="inline-flex items-center justify-center gap-1">
                            <span>
                              {isEn ? `${tc(fullCountry)} Status` : `${label}产品定位`}
                            </span>
                            {!readOnly && group.colors.length > 0 && (
                              <>
                                {(
                                  [
                                    ['保留', t('全保', 'All Keep')],
                                    ['淘汰', t('全淘', 'All Obs.')],
                                    ['无', t('全无', 'All None')],
                                  ] as const
                                ).map(([status, caption]) => (
                                  <button
                                    key={status}
                                    type="button"
                                    className="sp-header-quick-btn"
                                    title={tf(
                                      '将本款{country}全部颜色设为{status}',
                                      'Set all colors in {country} for this style to {status}',
                                      {
                                        country: isEn ? tc(fullCountry) : label,
                                        status: getColorStatusLabel(status, true, locale),
                                      },
                                    )}
                                    onClick={() =>
                                      onSpuCountryColorsBatchStatus(group, prop, status)
                                    }
                                  >
                                    {caption}
                                  </button>
                                ))}
                              </>
                            )}
                          </div>
                        </th>
                      ))}
                    </>
                  ) : (
                    <>
                      <th className="w-56 text-center font-bold text-primary">
                        <div className="inline-flex items-center justify-center gap-1">
                          <span>
                            {tf('{country}产品定位', '{country} Status', {
                              country: tc(activeCountryLabel),
                            })}
                          </span>
                          {!readOnly && activeSingleProp && group.colors.length > 0 && (
                            <>
                              {(
                                [
                                  ['保留', t('全保', 'All Keep')],
                                  ['淘汰', t('全淘', 'All Obs.')],
                                  ['无', t('全无', 'All None')],
                                ] as const
                              ).map(([status, caption]) => (
                                <button
                                  key={status}
                                  type="button"
                                  className="sp-header-quick-btn"
                                  title={tf(
                                    '将本款{country}全部颜色设为{status}',
                                    'Set all colors in {country} for this style to {status}',
                                    {
                                      country: tc(activeCountryLabel),
                                      status: getColorStatusLabel(status, true, locale),
                                    },
                                  )}
                                  onClick={() =>
                                    onSpuCountryColorsBatchStatus(
                                      group,
                                      activeSingleProp,
                                      status,
                                    )
                                  }
                                >
                                  {caption}
                                </button>
                              ))}
                            </>
                          )}
                        </div>
                      </th>
                      <th className="w-40 text-center">
                        {t('其他国产品定位参考', 'Other Markets')}
                      </th>
                    </>
                  )}

                  <th className="w-24 text-center">{t('操作', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {group.colors.map((colorRow) => {
                  const isRowSelected = selectedColorKeySet.has(colorRow.key);
                  const isColorExpanded = expandedColorKeySet.has(colorRow.key);
                  return (
                    <React.Fragment key={colorRow.key}>
                      <tr
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onOpenContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            group,
                            colorRow,
                          });
                        }}
                        className={`sp-color-tr ${
                          isRowSelected ? 'is-selected' : ''
                        } ${colorRow.isDraft ? 'is-draft' : ''}`}
                      >
                        {/* 单行复选框 */}
                        <td className="text-center">
                          <input
                            type="checkbox"
                            checked={isRowSelected}
                            onChange={() => onToggleSelectRow(colorRow.key)}
                            className="cursor-pointer"
                          />
                        </td>

                        {/* 颜色与缩略图 */}
                        <td>
                          <div className="flex items-center gap-1.5 flex-nowrap whitespace-nowrap">
                            {colorRow.colorImage && (
                              <button
                                type="button"
                                className="w-5 h-5 rounded border shrink-0 overflow-hidden cursor-zoom-in p-0 bg-transparent inline-block"
                                onClick={() =>
                                  onOpenImagePreview(
                                    colorRow.colorImage!,
                                    `${colorRow.spu} ${colorRow.color}`,
                                  )
                                }
                                onMouseEnter={(e) =>
                                  onTrackImageHover(
                                    e,
                                    colorRow.colorImage || undefined,
                                    `${colorRow.spu} ${colorRow.color}`,
                                  )
                                }
                                onMouseMove={(e) =>
                                  onTrackImageHover(
                                    e,
                                    colorRow.colorImage || undefined,
                                    `${colorRow.spu} ${colorRow.color}`,
                                  )
                                }
                                onMouseLeave={onClearImageHover}
                                aria-label={tf('查看 {spu} {color} 图片', 'View {spu} {color} image', {
                                  spu: colorRow.spu,
                                  color: colorRow.color,
                                })}
                              >
                                <SpuCardImage
                                  src={colorRow.colorImage}
                                  alt={colorRow.color}
                                  size="thumb"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            )}
                            <span
                              className="text-xs px-2 py-0.5 rounded bg-muted font-medium text-foreground cursor-context-menu"
                              title={tf('{color}（右键跳转其他维护页）', '{color} (right-click for other maintenance pages)', {
                                color: colorRow.color,
                              })}
                            >
                              {colorRow.color}
                            </span>

                            {/* SKU 细分展开按钮 */}
                            {colorRow.skus && colorRow.skus.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleColorExpand(colorRow.key);
                                }}
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                                  isColorExpanded
                                    ? 'bg-primary/10 text-primary border-primary/30 font-semibold'
                                    : 'bg-background text-muted-foreground hover:text-foreground hover:bg-muted border-border'
                                }`}
                                title={t('展开/收起该颜色下各尺码单 SKU 保留状态', 'Expand/collapse per-size SKU status')}
                              >
                                {isColorExpanded ? (
                                  <ChevronDown className="w-3 h-3" />
                                ) : (
                                  <ChevronRight className="w-3 h-3" />
                                )}
                                <span>
                                  {tf('{count} SKU', '{count} SKUs', { count: nf(colorRow.skus.length) })}
                                </span>
                              </button>
                            )}

                            {/* 尺码独立配置提示徽章 */}
                            {colorRow.skuEliminatedCount ? (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-600 border border-rose-500/20 font-medium">
                                {tf('{count} 尺码淘汰', '{count} size(s) obs.', {
                                  count: nf(colorRow.skuEliminatedCount),
                                })}
                              </span>
                            ) : colorRow.hasCustomSkuStatus ? (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                                {t('尺码独立配置', 'Custom Sizes')}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        {/* 销量 7d/30d/90d */}
                        <td className="text-right font-mono text-xs whitespace-nowrap">
                          <span className="inline-grid grid-cols-[34px_8px_40px_8px_44px] items-center justify-end font-mono tabular-nums">
                            <span className="text-right">{nf(colorRow.sales7d)}</span>
                            <span className="text-center text-muted-foreground/30 select-none">/</span>
                            <span className="text-right">{nf(colorRow.sales30d)}</span>
                            <span className="text-center text-muted-foreground/30 select-none">/</span>
                            <span className="text-right">{nf(colorRow.sales90d)}</span>
                          </span>
                        </td>

                        {/* 可用库存 */}
                        <td className="text-right font-mono text-xs">
                          {nf(colorRow.availableStock)}
                        </td>

                        {/* 商品状态维护 */}
                        <td className="text-center py-2 px-2">
                          <ProductStatusSelector
                            value={colorRow.productStatus}
                            originalValue={colorRow.savedProductStatus}
                            isDraft={colorRow.isProductStatusDraft}
                            onChange={(st) =>
                              onColorProductStatusChange(
                                group.spu,
                                colorRow.color,
                                st,
                              )
                            }
                            titlePrefix={t('颜色商品状态', 'Color Product Status')}
                          />
                        </td>

                        {/* 汇总视图: 5国 ColorStatusSelector */}
                        {viewScope === 'summary' ? (
                          (
                            [
                              'thailand',
                              'philippines',
                              'indonesia',
                              'malaysia',
                              'vietnam',
                            ] as const
                          ).map((cKey) => (
                            <td
                              key={cKey}
                              className="text-center p-1"
                              onContextMenu={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                onOpenContextMenu({
                                  x: event.clientX,
                                  y: event.clientY,
                                  group,
                                  colorRow,
                                  countryProp: cKey,
                                });
                              }}
                            >
                              <ColorStatusSelector
                                value={colorRow[`${cKey}Status`]}
                                originalValue={
                                  colorRow.savedStatuses[cKey]
                                }
                                isDraft={colorRow.colorDraftCountries.includes(
                                  cKey,
                                )}
                                onChange={(status) =>
                                  onColorStatusChange(
                                    colorRow.spu,
                                    colorRow.color,
                                    cKey,
                                    status,
                                  )
                                }
                                mini
                              />
                            </td>
                          ))
                        ) : (
                          /* 单国聚焦视图: active country status + effective badge + other countries */
                          <>
                            <td className="text-center p-1">
                              {activeSingleProp && (
                                <ColorStatusSelector
                                  value={
                                    colorRow[
                                      `${activeSingleProp}Status`
                                    ]
                                  }
                                  originalValue={
                                    colorRow.savedStatuses[
                                      activeSingleProp
                                    ]
                                  }
                                  isDraft={colorRow.colorDraftCountries.includes(
                                    activeSingleProp,
                                  )}
                                  onChange={(status) =>
                                    onColorStatusChange(
                                      colorRow.spu,
                                      colorRow.color,
                                      activeSingleProp,
                                      status,
                                    )
                                  }
                                />
                              )}
                            </td>

                            <td className="text-center p-1">
                              <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground flex-nowrap whitespace-nowrap">
                                {(
                                  [
                                    'thailand',
                                    'philippines',
                                    'indonesia',
                                    'malaysia',
                                    'vietnam',
                                  ] as const
                                )
                                  .filter(
                                    (c) => c !== activeSingleProp,
                                  )
                                  .map((otherC) => {
                                    const status =
                                      colorRow[`${otherC}Status`];
                                    const code =
                                      otherC === 'thailand'
                                        ? 'TH'
                                        : otherC === 'philippines'
                                          ? 'PH'
                                          : otherC === 'indonesia'
                                            ? 'ID'
                                            : otherC === 'malaysia'
                                              ? 'MY'
                                              : 'VN';
                                    return (
                                      <div
                                        key={otherC}
                                        className="flex items-center gap-1 bg-muted/40 px-1.5 py-0.5 rounded border border-border/40 shrink-0 whitespace-nowrap"
                                        title={tf('{country}保留状态: {status}', '{country} status: {status}', {
                                          country: tc(PROP_TO_COUNTRY_NAME[otherC]),
                                          status: getColorStatusLabel(status, true, locale),
                                        })}
                                      >
                                        <span className="text-[10px] text-muted-foreground font-mono">
                                          {code}
                                        </span>
                                        <span
                                          className={`text-[10px] font-medium ${
                                            status === '淘汰'
                                              ? 'text-destructive font-semibold'
                                              : status === '无'
                                                ? 'text-muted-foreground'
                                                : 'text-emerald-600 dark:text-emerald-400'
                                          }`}
                                        >
                                          {getColorStatusLabel(status, true, locale)}
                                        </span>
                                      </div>
                                    );
                                  })}
                              </div>
                            </td>
                          </>
                        )}

                        {/* 行操作 */}
                        <td className="text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1 flex-nowrap">
                            <button
                              type="button"
                              onClick={() => onSetRowEliminated(colorRow)}
                              className="px-1.5 py-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-rose-500/10 text-[11px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              title={t('一键将该颜色设为全站淘汰', 'Obsolete this color across all markets')}
                            >
                              {t('全站淘汰', 'Obs. All')}
                            </button>
                            {colorRow.isDraft && (
                              <button
                                type="button"
                                onClick={() => onResetRowDraft(colorRow.key)}
                                className="px-1.5 py-0.5 rounded text-amber-600 hover:text-amber-700 hover:bg-amber-500/10 text-[11px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                title={t('撤销该行修改', 'Revert row changes')}
                              >
                                {t('撤销', 'Revert')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* 单 SKU 尺码展开维护子表格 */}
                      {isColorExpanded && colorRow.skus && colorRow.skus.length > 0 && (
                        <tr className="bg-muted/15 border-b border-border/80">
                          <td colSpan={viewScope === 'summary' ? 11 : 8} className="p-2.5 pl-8 sm:pl-12">
                            <div className="rounded-lg border border-border bg-card shadow-2xs overflow-hidden">
                              <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b text-[11px]">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-foreground">
                                    {tf(
                                      '{color} · 尺码细分维护 (单 SKU 保留/淘汰)',
                                      '{color} · Size-Level Maintenance (Per-SKU Status)',
                                      { color: colorRow.color },
                                    )}
                                  </span>
                                  <span className="text-muted-foreground">
                                    {tf(
                                      '共 {count} 个尺码，可独立执行单尺码淘汰清0与保留',
                                      '{count} size(s); retain or obsolete individual SKUs independently',
                                      { count: nf(colorRow.skus.length) },
                                    )}
                                  </span>
                                </div>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs border-collapse">
                                  <thead>
                                    <tr className="bg-muted/30 border-b text-[11px] text-muted-foreground">
                                      <th className="py-1 px-2.5 text-left font-medium">{t('SKU 编码', 'SKU Code')}</th>
                                      <th className="py-1 px-2.5 text-center font-medium">{t('尺码', 'Size')}</th>
                                      <th
                                        className="py-1 px-2 text-right font-medium font-mono"
                                        title={t('近7天 / 近30天 / 近90天销量', 'Sales: 7d / 30d / 90d')}
                                      >
                                        7d/30d/90d
                                      </th>
                                      <th className="py-1 px-2 text-right font-medium">{t('可用库存', 'Avail. Stock')}</th>
                                      <th className="py-1 px-2 text-center font-medium">{t('商品状态', 'Product Status')}</th>
                                      {viewScope === 'summary' ? (
                                        <>
                                          <th className="py-1 px-2 text-center font-medium">{t('泰国产品定位', 'TH Status')}</th>
                                          <th className="py-1 px-2 text-center font-medium">{t('菲律宾产品定位', 'PH Status')}</th>
                                          <th className="py-1 px-2 text-center font-medium">{t('印尼产品定位', 'ID Status')}</th>
                                          <th className="py-1 px-2 text-center font-medium">{t('马来产品定位', 'MY Status')}</th>
                                          <th className="py-1 px-2 text-center font-medium">{t('越南产品定位', 'VN Status')}</th>
                                        </>
                                      ) : (
                                        <>
                                          <th className="py-1 px-2 text-center font-medium">
                                            {tf('{country}产品定位', '{country} Status', {
                                              country: tc(activeCountryLabel),
                                            })}
                                          </th>
                                          <th className="py-1 px-2 text-center font-medium">{t('其他站点产品定位', 'Other Markets')}</th>
                                        </>
                                      )}
                                      <th className="py-1 px-2 text-center font-medium">{t('操作', 'Actions')}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border/40">
                                    {colorRow.skus.map((skuItem) => (
                                      <tr
                                        key={skuItem.key}
                                        onContextMenu={(e) => {
                                          e.preventDefault();
                                          onOpenContextMenu({
                                            x: e.clientX,
                                            y: e.clientY,
                                            group,
                                            colorRow,
                                            skuItem,
                                          });
                                        }}
                                        className={`hover:bg-muted/30 transition-colors ${
                                          skuItem.isDraft ? 'bg-amber-500/5' : ''
                                        }`}
                                      >
                                        <td
                                          className="py-1.5 px-2.5 font-mono text-[11px] text-foreground font-medium"
                                          title={tf('{sku}（右键跳转其他维护页）', '{sku} (right-click for other maintenance pages)', {
                                            sku: skuItem.sku,
                                          })}
                                        >
                                          {skuItem.sku}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-center font-mono font-semibold text-foreground">
                                          {td(skuItem.size)}
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                                          <span className="inline-grid grid-cols-[32px_8px_38px_8px_42px] items-center justify-end font-mono tabular-nums">
                                            <span className="text-right">{nf(skuItem.sales7d)}</span>
                                            <span className="text-center text-muted-foreground/30 select-none">/</span>
                                            <span className="text-right">{nf(skuItem.sales30d)}</span>
                                            <span className="text-center text-muted-foreground/30 select-none">/</span>
                                            <span className="text-right">{nf(skuItem.sales90d)}</span>
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-mono text-[11px] text-muted-foreground">
                                          {nf(skuItem.availableStock)}
                                        </td>

                                        {/* 单 SKU 商品状态维护 */}
                                        <td className="py-1.5 px-2 text-center">
                                          <ProductStatusSelector
                                            value={skuItem.productStatus}
                                            originalValue={skuItem.savedProductStatus}
                                            isDraft={skuItem.isProductStatusDraft}
                                            onChange={(st) =>
                                              onSkuProductStatusChange(
                                                skuItem.sku,
                                                st,
                                              )
                                            }
                                            titlePrefix={t('SKU商品状态', 'SKU Product Status')}
                                            mini
                                          />
                                        </td>

                                        {/* 各站点保留状态选择器 */}
                                        {viewScope === 'summary' ? (
                                          (['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam'] as const).map((cKey) => (
                                            <td key={cKey} className="py-1.5 px-2 text-center">
                                              <ColorStatusSelector
                                                value={skuItem[`${cKey}Status`]}
                                                originalValue={skuItem.savedStatuses[cKey]}
                                                isDraft={skuItem.skuDraftCountries.includes(cKey)}
                                                onChange={(status) =>
                                                  onSkuStatusChange(
                                                    skuItem.spu,
                                                    skuItem.color,
                                                    skuItem.sku,
                                                    cKey,
                                                    status,
                                                  )
                                                }
                                                mini
                                              />
                                            </td>
                                          ))
                                        ) : (
                                          <>
                                            <td className="py-1.5 px-2 text-center">
                                              {activeSingleProp && (
                                                <ColorStatusSelector
                                                  value={skuItem[`${activeSingleProp}Status`]}
                                                  originalValue={skuItem.savedStatuses[activeSingleProp]}
                                                  isDraft={skuItem.skuDraftCountries.includes(activeSingleProp)}
                                                  onChange={(status) =>
                                                    onSkuStatusChange(
                                                      skuItem.spu,
                                                      skuItem.color,
                                                      skuItem.sku,
                                                      activeSingleProp,
                                                      status,
                                                    )
                                                  }
                                                />
                                              )}
                                            </td>
                                            <td className="py-1.5 px-2 text-center">
                                              <div className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground flex-nowrap whitespace-nowrap">
                                                {(
                                                  [
                                                    'thailand',
                                                    'philippines',
                                                    'indonesia',
                                                    'malaysia',
                                                    'vietnam',
                                                  ] as const
                                                )
                                                  .filter((c) => c !== activeSingleProp)
                                                  .map((otherC) => {
                                                    const status = skuItem[`${otherC}Status`];
                                                    const code =
                                                      otherC === 'thailand'
                                                        ? 'TH'
                                                        : otherC === 'philippines'
                                                          ? 'PH'
                                                          : otherC === 'indonesia'
                                                            ? 'ID'
                                                            : otherC === 'malaysia'
                                                              ? 'MY'
                                                              : 'VN';
                                                    return (
                                                      <div
                                                        key={otherC}
                                                        className="flex items-center gap-0.5 bg-muted/40 px-1 py-0.2 rounded border border-border/40 font-mono shrink-0 whitespace-nowrap"
                                                      >
                                                          <span>{code}:</span>
                                                          <span
                                                            className={
                                                              status === '淘汰'
                                                                ? 'text-destructive font-semibold'
                                                                : status === '无'
                                                                  ? 'text-muted-foreground'
                                                                  : 'text-emerald-600 dark:text-emerald-400'
                                                            }
                                                          >
                                                            {getColorStatusLabel(status, true, locale)}
                                                          </span>
                                                      </div>
                                                    );
                                                  })}
                                              </div>
                                            </td>
                                          </>
                                        )}

                                        {/* 行操作 */}
                                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                          <div className="flex items-center justify-center gap-1 flex-nowrap">
                                            <button
                                              type="button"
                                              onClick={() => onSetSkuEliminated(skuItem)}
                                              className="px-1.5 py-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-rose-500/10 text-[10px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                              title={t('一键将该 SKU 设为全站淘汰', 'Obsolete this SKU across all markets')}
                                            >
                                              {t('全站淘汰', 'Obs. All')}
                                            </button>
                                            {skuItem.isDraft && (
                                              <button
                                                type="button"
                                                onClick={() => onResetRowDraft(skuItem.sku)}
                                                className="px-1.5 py-0.5 rounded text-amber-600 hover:text-amber-700 hover:bg-amber-500/10 text-[10px] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                                title={t('撤销该 SKU 修改', 'Revert SKU changes')}
                                              >
                                                {t('撤销', 'Revert')}
                                              </button>
                                            )}
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    );
  },
);
SpuPositionCard.displayName = 'SpuPositionCard';

export const StyleColorPositionConfigPage = memo(
  ({
    items,
    allSheetItems,
    countryScope = 'summary',
    isActive = true,
    includeDiscontinued = false,
  }: StyleColorPositionConfigPageProps = {}) => {
    const { locale, isEn, t, tf, td, tc, nf } = useLocale();
    const positionFilterOptions = useMemo(
      () => [
        { key: 'all', label: t('全部定位', 'All Tiers') },
        { key: 'T0', label: t('T0 (大爆款)', 'T0 (Hero)') },
        { key: 'T1', label: t('T1 (关键款)', 'T1 (Key)') },
        { key: 'T2', label: t('T2 (普通款)', 'T2 (Core)') },
        { key: '新品', label: t('新品', 'New') },
        { key: '礼品', label: t('礼品', 'Gift') },
        { key: '淘汰', label: t('淘汰', 'Obsolete') },
        { key: '未找到', label: t('未定位', 'Unassigned') },
      ],
      [t],
    );
    const sortOptions: SortOptionItem[] = useMemo(
      () => [
        { key: 'sales', label: t('近30天动销', '30D Sales'), shortLabel: t('30d动销', '30D Sales') },
        { key: 'firstOrderDate', label: t('首次下单顺序', 'First Order Date'), shortLabel: t('首次下单', '1st Order') },
        { key: 'spu', label: t('款号代码字典序', 'SPU Alphabetical'), shortLabel: t('款号字典序', 'SPU A-Z') },
        { key: 'draft_first', label: t('待存草稿优先', 'Drafts First'), shortLabel: t('草稿优先', 'Drafts') },
        { key: 'eliminated_first', label: t('淘汰款优先', 'Obsolete First'), shortLabel: t('淘汰款优先', 'Obsolete') },
      ],
      [t],
    );
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [savingRequestId, setSavingRequestId] = useState<string>();
    const [savedPositions, setSavedPositions] = useState<
      Record<string, StyleColorPositionItem>
    >(() => getSavedStylePositions());
    const [loading, setLoading] = useState(
      () => Object.keys(savedPositions).length === 0,
    );
    const [spuDrafts, setSpuDraftsState] = useState<SpuPositionDraftMap>(() =>
      getSpuPositionDrafts(),
    );
    const [colorDrafts, setColorDraftsState] = useState<ColorStatusDraftMap>(() =>
      getColorStatusDrafts(),
    );
    const [drafts, setDraftsState] = useState<
      Record<string, Partial<StyleColorPositionItem>>
    >(() => getStylePositionDrafts());
    const [productStatusDrafts, setProductStatusDraftsState] = useState<ProductStatusDraftMap>(() =>
      getProductStatusDrafts(),
    );

    const savedPositionsRef = useRef(savedPositions);
    savedPositionsRef.current = savedPositions;
    const spuDraftsRef = useRef(spuDrafts);
    spuDraftsRef.current = spuDrafts;
    const colorDraftsRef = useRef(colorDrafts);
    colorDraftsRef.current = colorDrafts;
    const draftsRef = useRef(drafts);
    draftsRef.current = drafts;
    const productStatusDraftsRef = useRef(productStatusDrafts);
    productStatusDraftsRef.current = productStatusDrafts;
    const allSpuGroupsRef = useRef<SpuPositionGroup[]>([]);

    // 权限控制：阅读者只读；运营提交审批；管理员直接生效
    const access = useInventoryAccess('style-location');
    const readOnly = access.isReadOnly;
    const [changeRefreshToken, setChangeRefreshToken] = useState(0);
    const [autoPositionDialogOpen, setAutoPositionDialogOpen] = useState(false);

    // 守卫函数身份保持稳定，通过 ref 读取最新权限，避免陈旧闭包放开写权限
    const writeGuardRef = useRef({
      readOnly,
      loading: access.loading,
    });
    useEffect(() => {
      writeGuardRef.current = { readOnly, loading: access.loading };
    }, [access.loading, readOnly]);

    // 只读守卫：所有写操作在 handler 入口统一拦下，
    // 避免“写入被拦、成功提示却照常弹出”造成的弹窗错序
    const blockDraftWrite = useCallback(() => {
      if (!writeGuardRef.current.readOnly) return false;
      notifyWriteDenial(writeGuardRef.current);
      return true;
    }, []);

    const setSpuDrafts = useCallback(
      (value: React.SetStateAction<SpuPositionDraftMap>) => {
        if (blockDraftWrite()) return;
        setSpuDraftsState(value);
      },
      [blockDraftWrite],
    );

    const setColorDrafts = useCallback(
      (value: React.SetStateAction<ColorStatusDraftMap>) => {
        if (blockDraftWrite()) return;
        setColorDraftsState(value);
      },
      [blockDraftWrite],
    );

    const setDrafts = useCallback(
      (value: React.SetStateAction<Record<string, Partial<StyleColorPositionItem>>>) => {
        if (blockDraftWrite()) return;
        setDraftsState(value);
      },
      [blockDraftWrite],
    );

    const setProductStatusDrafts = useCallback(
      (value: React.SetStateAction<ProductStatusDraftMap>) => {
        if (blockDraftWrite()) return;
        setProductStatusDraftsState(value);
      },
      [blockDraftWrite],
    );

    // 草稿落盘同样受权限守卫，避免只读角色在本地留下“影子草稿”
    const saveSpuPositionDrafts = useCallback(
      (value: SpuPositionDraftMap) => {
        if (writeGuardRef.current.readOnly) return;
        persistSpuPositionDrafts(value);
      },
      [],
    );

    const saveColorStatusDrafts = useCallback(
      (value: ColorStatusDraftMap) => {
        if (writeGuardRef.current.readOnly) return;
        persistColorStatusDrafts(value);
      },
      [],
    );

    const saveStylePositionDrafts = useCallback(
      (value: Record<string, Partial<StyleColorPositionItem>>) => {
        if (writeGuardRef.current.readOnly) return;
        persistStylePositionDrafts(value);
      },
      [],
    );

    const saveProductStatusDrafts = useCallback(
      (value: ProductStatusDraftMap) => {
        if (writeGuardRef.current.readOnly) return;
        persistProductStatusDrafts(value);
      },
      [],
    );

    // 全局站点 scope
    const viewScope = countryScope || 'summary';
    const activeSingleProp = SCOPE_TO_COUNTRY_PROP[viewScope] as
      | 'thailand'
      | 'philippines'
      | 'indonesia'
      | 'malaysia'
      | 'vietnam'
      | undefined;
    const activeCountryLabel = SCOPE_TO_COUNTRY_NAME[viewScope] || '多国汇总';

    // 展开/收起状态
    const [expandedSpus, setExpandedSpus] = useState<Set<string>>(() => new Set());
    const [expandedColors, setExpandedColors] = useState<Set<string>>(() => new Set());
    const [isInitialExpandedSet, setIsInitialExpandedSet] = useState(false);

    // 搜索与筛选
    const [searchQuery, setSearchQuery] = useState('');
    const deferredSearchQuery = useDeferredValue(searchQuery);
    const [selectedGenders, setSelectedGenders] = useState<string[]>([]);
    const [selectedLeafCategories, setSelectedLeafCategories] = useState<string[]>([]);
    const [moreFilterOpen, setMoreFilterOpen] = useState(false);
    const [addModalOpen, setAddModalOpen] = useState(false);
    const [newSpuCode, setNewSpuCode] = useState('');
    const [newSpuThai, setNewSpuThai] = useState<PositionTier>('新品');
    const [newSpuPh, setNewSpuPh] = useState<PositionTier>('新品');
    const [newSpuIdn, setNewSpuIdn] = useState<PositionTier>('新品');
    const [newSpuMy, setNewSpuMy] = useState<PositionTier>('新品');
    const [newSpuVn, setNewSpuVn] = useState<PositionTier>('新品');
    const [isSpuDropdownOpen, setIsSpuDropdownOpen] = useState(false);
    const [spuDropdownFilterMode, setSpuDropdownFilterMode] = useState<'all' | 'unassigned'>('all');
    const spuDropdownRef = useRef<HTMLDivElement>(null);
    const [selectedPmcs, setSelectedPmcs] = useState<string[]>([]);
    const [selectedPositionFilter, setSelectedPositionFilter] = useState<string>('all');
    const selectedPositionTierSet = useMemo(() => {
      if (!selectedPositionFilter || selectedPositionFilter === 'all') {
        return new Set<string>();
      }
      return new Set(
        selectedPositionFilter
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s && s !== 'all'),
      );
    }, [selectedPositionFilter]);
    const handleTogglePositionTierStat = useCallback((tier: string) => {
      setSelectedPositionFilter((prev) => {
        const current =
          !prev || prev === 'all'
            ? []
            : prev
                .split(',')
                .map((s) => s.trim())
                .filter((s) => s && s !== 'all');
        const next = current.includes(tier)
          ? current.filter((item) => item !== tier)
          : [...current, tier];
        return next.length === 0 ? 'all' : next.join(',');
      });
      setOnlyDrafts(false);
      setOnlyEliminated(false);
    }, []);
    const [sortBy, setSortBy] = useState<PositionSortKey>('sales');
    const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
    const [onlyDrafts, setOnlyDrafts] = useState(false);
    const [onlyEliminated, setOnlyEliminated] = useState(false);

    // 选中的多选行 Keys (spu|color)
    const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
    const selectedKeysRef = useRef(selectedKeys);
    selectedKeysRef.current = selectedKeys;
    const expandedSpusRef = useRef(expandedSpus);
    expandedSpusRef.current = expandedSpus;
    const expandedColorsRef = useRef(expandedColors);
    expandedColorsRef.current = expandedColors;

    // 批量操作参数
    const [batchCountry, setBatchCountry] = useState<string>('all');
    const [batchTier, setBatchTier] = useState<PositionTier>('T1');
    const [batchProductStatus, setBatchProductStatus] = useState<string>('停售');
    const [batchStatus, setBatchStatus] = useState<ColorStatus>('保留');

    // 弹窗与抽屉状态
    const [positionViewMode, setPositionViewMode] = useState<'table' | 'card'>(
      readStoredPositionViewMode,
    );
    const [skuModalTarget, setSkuModalTarget] = useState<{ spu: string; color: string } | null>(
      null,
    );
    const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
    const [configChangeDrawerOpen, setConfigChangeDrawerOpen] = useState(false);
    const [pendingChangeCount, setPendingChangeCount] = useState(0);
    const [diffDrawerOpen, setDiffDrawerOpen] = useState(false);
    const [guidelinesModalOpen, setGuidelinesModalOpen] = useState(false);

    useEffect(() => {
      try {
        window.localStorage.setItem(POSITION_VIEW_MODE_STORAGE_KEY, positionViewMode);
      } catch {
        // 忽略隐私模式存储异常
      }
    }, [positionViewMode]);

    useEffect(() => {
      if (!diffDrawerOpen) setSaveError('');
    }, [diffDrawerOpen]);

    useEffect(() => {
      if (!isActive) {
        setAuditDrawerOpen(false);
        setDiffDrawerOpen(false);
        setGuidelinesModalOpen(false);
        setSkuModalTarget(null);
      }
    }, [isActive]);

    useEffect(() => {
      if (!skuModalTarget) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setSkuModalTarget(null);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [skuModalTarget]);

    // 动态同步批量操作默认适用国家范围
    useEffect(() => {
      if (viewScope !== 'summary' && activeSingleProp) {
        setBatchCountry(activeSingleProp);
      } else {
        setBatchCountry('all');
      }
    }, [viewScope, activeSingleProp]);

    // 虚拟滚动容器
    const containerRef = useRef<HTMLDivElement>(null);
    const headerCheckboxRef = useRef<HTMLInputElement>(null);

    // 大图预览 Lightbox
    const { activeImage, openImagePreview, closeImagePreview } = useImagePreview();
    const {
      hoveredImage,
      trackImageHover,
      clearImageHover,
      handleImageMouseEnter,
      handleImageMouseMove,
      handleImageMouseLeave,
    } = useImageHoverPreview();
    const { openSpuHierarchy, openReorderAllocation, clearFocus } = useSkuFocus();
    const [searchParams] = useSearchParams();
    const [contextMenuTarget, setContextMenuTarget] =
      useState<MaintenanceContextMenuTarget | null>(null);

    const navigationKey: string = useLocation().key;
    const applySearchTarget = useCallback((target: string) => {
      if (!target) return;
      setSearchQuery(target);
      setSelectedLeafCategories([]);
      setSelectedPmcs([]);
      setSelectedPositionFilter('all');
      setOnlyDrafts(false);
      setOnlyEliminated(false);
    }, []);
    useKeepAliveFocusConsumer({
      isActive,
      navigation: {
        key: navigationKey,
        target: searchParams.get('spu')?.trim() || searchParams.get('sku')?.trim() || '',
        onTarget: applySearchTarget,
      },
      onFocus: useCallback((focusedSku: Item) => {
        const spuCode: string = String(
          focusedSku.cells?.appSpu ||
            String(focusedSku.cells?.spuCode || '').split('-')[0] ||
            focusedSku.cells?.spuCode ||
            focusedSku.id ||
            '',
        ).trim();
        applySearchTarget(spuCode);
      }, [applySearchTarget]),
    });

    const fileInputRef = useRef<HTMLInputElement>(null);

    // 1. 初始化拉取数据
    const loadData = useCallback(async () => {
      if (Object.keys(savedPositionsRef.current).length === 0) {
        setLoading(true);
      }
      try {
        const data = await fetchStylePositionsFromBackend();
        setSavedPositions(data);
        // 初始化注水使用原始 setter：权限尚未核验完成时也必须还原本地草稿
        setSpuDraftsState(getSpuPositionDrafts());
        setColorDraftsState(getColorStatusDrafts());
        setDraftsState(getStylePositionDrafts());
        setProductStatusDraftsState(getProductStatusDrafts());
        return true;
      } catch (err) {
        toast.error(
          tStatic(
            '拉取款色定位失败，已加载本地缓存兜底。',
            'Failed to load style/color positions; showing locally cached fallback.',
          ),
        );
        const fallback = getSavedStylePositions();
        setSavedPositions(fallback);
        return false;
      } finally {
        setLoading(false);
      }
    }, []);

    useEffect(() => {
      loadData();
    }, [loadData]);

    const wasActiveRef = useRef(isActive);
    useEffect(() => {
      if (!wasActiveRef.current && isActive) {
        if (!writeGuardRef.current.readOnly) {
          const latestSpu = getSpuPositionDrafts();
          const latestColor = getColorStatusDrafts();
          const latestLegacy = getStylePositionDrafts();
          const latestStatus = getProductStatusDrafts();
          spuDraftsRef.current = latestSpu;
          colorDraftsRef.current = latestColor;
          draftsRef.current = latestLegacy;
          productStatusDraftsRef.current = latestStatus;
          setSpuDraftsState(latestSpu);
          setColorDraftsState(latestColor);
          setDraftsState(latestLegacy);
          setProductStatusDraftsState(latestStatus);
        }
        void loadData();
      }
      wasActiveRef.current = isActive;
    }, [isActive, loadData]);

    // 权限核验完成后，只读角色不保留任何本地草稿，避免被误解为可提交状态
    useEffect(() => {
      if (access.loading || !access.isReadOnly) return;
      setSpuDraftsState({});
      setColorDraftsState({});
      setDraftsState({});
      setProductStatusDraftsState({});
    }, [access.loading, access.isReadOnly]);

    // 2. 深度聚合 SPU 分组
    const allSpuGroups = useMemo<SpuPositionGroup[]>(() => {
      return buildSpuPositionGroups(
        items,
        savedPositions,
        drafts,
        spuDrafts,
        colorDrafts,
        productStatusDrafts,
        allSheetItems,
        viewScope,
      );
    }, [items, savedPositions, drafts, spuDrafts, colorDrafts, productStatusDrafts, allSheetItems, viewScope]);
    allSpuGroupsRef.current = allSpuGroups;

    // 2.1 修改历史鞋图索引：复用全量主档聚合结果，仅在审计抽屉打开时构建避免日常编辑卡顿
    const auditStyleImageIndex = useMemo(
      () => (auditDrawerOpen ? buildStyleImageIndex(allSpuGroups) : EMPTY_STYLE_IMAGE_INDEX),
      [auditDrawerOpen, allSpuGroups],
    );

    const resolveAuditStyleImage = useCallback(
      (log: EnrichedConfigAuditLogEntry) =>
        resolveStyleImageFromIndex(auditStyleImageIndex, {
          spu: log.spu,
          sku: log.sku,
          color: log.color,
        }),
      [auditStyleImageIndex],
    );

    const auditStyleSkcIndex = useMemo(
      () => (auditDrawerOpen ? buildStyleColorSkcIndex(allSpuGroups) : EMPTY_STYLE_COLOR_SKC_INDEX),
      [auditDrawerOpen, allSpuGroups],
    );

    const resolveAuditSkcCode = useCallback(
      (log: EnrichedConfigAuditLogEntry) =>
        resolveStyleSkcFromIndex(auditStyleSkcIndex, {
          spu: log.spu,
          sku: log.sku,
          color: log.color,
        }),
      [auditStyleSkcIndex],
    );

    // 默认根据全局筛选剔除停售款（全款停售）
    const scopedSpuGroups = useMemo(() => {
      if (includeDiscontinued) return allSpuGroups;
      return allSpuGroups.filter((g) => !isSpuGroupDiscontinued(g));
    }, [allSpuGroups, includeDiscontinued]);

    // 初始展开全部 SPU
    useEffect(() => {
      if (allSpuGroups.length > 0 && !isInitialExpandedSet) {
        setExpandedSpus(new Set(allSpuGroups.map((g) => g.spu)));
        setIsInitialExpandedSet(true);
      }
    }, [allSpuGroups, isInitialExpandedSet]);

    // 3. 计算差异 Diff 列表
    const diffs = useMemo<StylePositionDiffItem[]>(() => {
      return computeStylePositionDiffs(
        savedPositions,
        drafts,
        allSpuGroups,
        spuDrafts,
        colorDrafts,
        productStatusDrafts,
      );
    }, [savedPositions, drafts, allSpuGroups, spuDrafts, colorDrafts, productStatusDrafts]);

    const dirtyCount = diffs.length;
    useAppBuildReloadGuard(
      saving
        ? t('款色定位正在保存，请稍后再刷新。', 'Positions are being saved. Please wait before refreshing.')
        : isActive && dirtyCount > 0
          ? t('款色定位有未保存的修改，请先保存或撤销。', 'You have unsaved position changes. Please save or discard them first.')
          : undefined,
    );

    // 4. 站点级动态概览统计 (8项核心指标，跟随全局筛选范围)
    const statistics = useMemo(() => {
      const currentCountryProp = SCOPE_TO_COUNTRY_PROP[viewScope] || 'all';
      return computeStylePositionStatistics(scopedSpuGroups, currentCountryProp);
    }, [scopedSpuGroups, viewScope]);

    // 5. 提取筛选元数据 (跟随当前范围)
    const categoryStats = useMemo(() => {
      const counts = new Map<string, number>();
      scopedSpuGroups.forEach((g) => {
        const cat = g.leafCategory || g.category || '未分类';
        counts.set(cat, (counts.get(cat) || 0) + 1);
      });
      return Array.from(counts.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count);
    }, [scopedSpuGroups]);


    const genderStats = useMemo(() => {
      const counts = new Map<string, number>();
      scopedSpuGroups.forEach((g) => {
        const gen = g.gender || '通用';
        counts.set(gen, (counts.get(gen) || 0) + 1);
      });
      return Array.from(counts.entries())
        .map(([gender, count]) => ({ gender, label: gender, count }))
        .sort((a, b) => b.count - a.count);
    }, [scopedSpuGroups]);

    const availablePmcs = useMemo(() => {
      const set = new Set<string>();
      scopedSpuGroups.forEach((g) => {
        if (g.pmc) set.add(g.pmc);
      });
      return Array.from(set);
    }, [scopedSpuGroups]);

    const positionOptions = useMemo(() => {
      return POSITION_TIERS.map((tier) => ({
        key: tier,
        label: getPositionTierLabel(tier, false, locale),
      }));
    }, [locale]);

    // 6. 多维过滤与排序
    const filteredSpuGroups = useMemo(() => {
      const q = deferredSearchQuery.trim().toLowerCase();
      const currentCountryProp = SCOPE_TO_COUNTRY_PROP[viewScope] || 'all';

      return allSpuGroups
        .map((group) => {
          // 停售款处理：当全局筛选处于「已过滤停售」（未勾选停售）时，默认隐藏全款停售的款式
          // 但若用户主动搜索款号、主动筛选淘汰、或该款有待存草稿，则保留展示
          if (!includeDiscontinued) {
            const isDiscontinued = isSpuGroupDiscontinued(group);
            if (isDiscontinued) {
              const isExplicitlySearched = Boolean(q);
              const isExplicitlyFilteredEliminated =
                onlyEliminated ||
                (selectedPositionFilter !== 'all' &&
                  selectedPositionFilter
                    .split(',')
                    .map((s) => s.trim())
                    .includes('淘汰'));
              const hasDraft = group.isDraft;
              if (!isExplicitlySearched && !isExplicitlyFilteredEliminated && !hasDraft) {
                return null;
              }
            }
          }

          if (selectedGenders.length > 0 && !selectedGenders.includes('all')) {
            const gen = group.gender || '通用';
            if (!selectedGenders.includes(gen)) return null;
          }

          if (selectedLeafCategories.length > 0) {
            const cat = group.leafCategory || group.category;
            if (!selectedLeafCategories.includes(cat)) return null;
          }

          if (selectedPmcs.length > 0) {
            if (!selectedPmcs.includes(group.pmc)) return null;
          }

          if (onlyDrafts && !group.isDraft) return null;
          if (onlyEliminated) {
            const hasElimInScope =
              currentCountryProp === 'all'
                ? group.hasEliminated
                : group.spuPositions[currentCountryProp as 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'] === '淘汰' ||
                  group.colors.some(
                    (col) =>
                      col[currentCountryProp as 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'] === '淘汰' ||
                      col[`${currentCountryProp}Status` as 'thailandStatus' | 'philippinesStatus' | 'indonesiaStatus' | 'malaysiaStatus' | 'vietnamStatus'] === '淘汰',
                  );
            if (!hasElimInScope) return null;
          }

          

          if (!matchesSpuPositionFilter(group, selectedPositionFilter, currentCountryProp)) {
            return null;
          }

          if (q) {
            const matchSpu =
              group.spu.toLowerCase().includes(q) ||
              formatDisplayStyleCode(group.spu).toLowerCase().includes(q);
            const matchCategory =
              group.category.toLowerCase().includes(q) ||
              group.leafCategory.toLowerCase().includes(q) ||
              td(group.category).toLowerCase().includes(q) ||
              td(group.leafCategory).toLowerCase().includes(q);
            if (!matchSpu && !matchCategory) {
              const matchedColors = group.colors.filter((c) =>
                matchesColorSearchQuery(q, {
                  spu: group.spu,
                  color: c.color,
                  skus: c.skus.length > 0 ? c.skus : c.skuCodes,
                }),
              );
              if (matchedColors.length === 0) return null;
              return { ...group, colors: matchedColors };
            }
          }

          return group;
        })
        .filter((g): g is SpuPositionGroup => g !== null)
        .sort((a, b) => {
          if (sortBy === 'sales') {
            const diff = a.sales30d - b.sales30d;
            if (diff !== 0) return sortOrder === 'asc' ? diff : -diff;
            return a.spu.localeCompare(b.spu);
          }
          if (sortBy === 'firstOrderDate') {
            const valA = a.firstOrderDate?.trim();
            const valB = b.firstOrderDate?.trim();
            const isInvalidA = !valA || valA === '-' || valA === '—' || valA === '未标注';
            const isInvalidB = !valB || valB === '-' || valB === '—' || valB === '未标注';
            if (isInvalidA && isInvalidB) return a.spu.localeCompare(b.spu);
            if (isInvalidA) return 1;
            if (isInvalidB) return -1;
            const tsA = Date.parse(valA!.replace(/[./]/g, '-'));
            const tsB = Date.parse(valB!.replace(/[./]/g, '-'));
            const validTsA = !isNaN(tsA);
            const validTsB = !isNaN(tsB);
            if (!validTsA && !validTsB) return a.spu.localeCompare(b.spu);
            if (!validTsA) return 1;
            if (!validTsB) return -1;
            const diff = tsA - tsB;
            if (diff !== 0) return sortOrder === 'asc' ? diff : -diff;
            return a.spu.localeCompare(b.spu);
          }
          if (sortBy === 'spu') {
            return sortOrder === 'desc'
              ? b.spu.localeCompare(a.spu)
              : a.spu.localeCompare(b.spu);
          }
          if (sortBy === 'draft_first') {
            if (a.isDraft !== b.isDraft) {
              return sortOrder === 'asc'
                ? (a.isDraft ? 1 : -1)
                : (a.isDraft ? -1 : 1);
            }
            const diff = a.sales30d - b.sales30d;
            return (sortOrder === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
          }
          if (sortBy === 'eliminated_first') {
            if (a.hasEliminated !== b.hasEliminated) {
              return sortOrder === 'asc'
                ? (a.hasEliminated ? 1 : -1)
                : (a.hasEliminated ? -1 : 1);
            }
            const diff = a.sales30d - b.sales30d;
            return (sortOrder === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
          }
          const diff = a.sales30d - b.sales30d;
          return (sortOrder === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
        });
    }, [
      allSpuGroups,
      includeDiscontinued,
      deferredSearchQuery,
      selectedLeafCategories,
      selectedPmcs,
      selectedPositionFilter,
      sortBy,
      sortOrder,
      selectedGenders,
      onlyDrafts,
      onlyEliminated,
      viewScope,
      td,
    ]);

    const totalFilteredSpus = filteredSpuGroups.length;
    const totalFilteredColors = useMemo(() => {
      return filteredSpuGroups.reduce((acc, g) => acc + g.colors.length, 0);
    }, [filteredSpuGroups]);

    // 展开 / 折叠控制
    const toggleSpuExpand = useCallback((spu: string) => {
      setExpandedSpus((prev) => {
        const next = new Set(prev);
        if (next.has(spu)) next.delete(spu);
        else next.add(spu);
        return next;
      });
    }, []);

    const isAllExpanded = useMemo(() => {
      return (
        filteredSpuGroups.length > 0 &&
        filteredSpuGroups.every((g) => expandedSpus.has(g.spu))
      );
    }, [filteredSpuGroups, expandedSpus]);

    const handleToggleExpandAll = useCallback(() => {
      if (isAllExpanded) {
        setExpandedSpus(new Set());
      } else {
        setExpandedSpus(new Set(filteredSpuGroups.map((g) => g.spu)));
      }
    }, [isAllExpanded, filteredSpuGroups]);

    // 当用户输入关键词搜索特定颜色或 SKU 时，自动展开匹配到的 SPU
    useEffect(() => {
      const q = deferredSearchQuery.trim().toLowerCase();
      if (!q) return;
      const matchingSpus = filteredSpuGroups
        .filter((g) =>
          g.colors.some(
            (c) =>
              c.color.toLowerCase().includes(q) ||
              c.skuCodes.some((sku) => sku.toLowerCase().includes(q)),
          ),
        )
        .map((g) => g.spu);
      if (matchingSpus.length > 0) {
        setExpandedSpus((prev) => {
          const next = new Set(prev);
          matchingSpus.forEach((spu) => next.add(spu));
          return next;
        });
      }
    }, [deferredSearchQuery, filteredSpuGroups]);

    // 7. 虚拟滚动核心控制器 (支持动态行高自适应测量，彻底杜绝内容折行/展开遮挡与截断)
    const rowVirtualizer = useVirtualizer({
      count: filteredSpuGroups.length,
      getScrollElement: () => containerRef.current,
      estimateSize: useCallback(
        (index: number) => {
          const group = filteredSpuGroups[index];
          if (!group) return 60;
          const isExpanded = expandedSpus.has(group.spu);
          if (!isExpanded) return 60;
          if (group.colors.length === 0) return 60 + 42;
          let height = 60 + 34 + group.colors.length * 44;
          for (const color of group.colors) {
            if (expandedColors.has(color.key) && color.skus?.length) {
              height += 36 + color.skus.length * 34 + 16;
            }
          }
          return height;
        },
        [filteredSpuGroups, expandedSpus, expandedColors],
      ),
      overscan: 2,
      gap: 8,
    });

    const handleToggleColorExpand = useCallback((colorKey: string) => {
      setExpandedColors((prev) => {
        const next = new Set(prev);
        if (next.has(colorKey)) {
          next.delete(colorKey);
        } else {
          next.add(colorKey);
        }
        return next;
      });
    }, []);

    const handleCloseDiffDrawer = useCallback(() => setDiffDrawerOpen(false), []);

    // 通用商品状态草稿变更辅助函数 (消除重复逻辑并统一级联提示)
    const applyProductStatusDraftChange = useCallback(
      (key: string, newStatus: string | null, baseStatus: string, label: string) => {
        if (blockDraftWrite()) return;
        const next = { ...productStatusDraftsRef.current };
        if ((newStatus || '') === baseStatus) {
          delete next[key];
        } else {
          next[key] = newStatus;
        }
        productStatusDraftsRef.current = next;
        setProductStatusDrafts(next);
        saveProductStatusDrafts(next);
        toast.success(
          tf('已将【{label}】商品状态设为【{status}】', 'Set [{label}] product status to [{status}]', {
            label,
            status: newStatus ? getProductStatusLabel(newStatus, locale) : t('未设置', 'Unset'),
          }),
        );
      },
      [blockDraftWrite, setProductStatusDrafts, saveProductStatusDrafts, locale, t, tf],
    );

    const handleSpuProductStatusChange = useCallback(
      (spu: string, newStatus: string | null) => {
        const group = allSpuGroupsRef.current.find((g) => g.spu === spu);
        const baseStatus = group?.savedProductStatus || '';
        applyProductStatusDraftChange(
          `spu:${spu}`,
          newStatus,
          baseStatus,
          tf('款式 {spu}（全款级联）', 'Style {spu} (Cascade)', { spu }),
        );
      },
      [applyProductStatusDraftChange, tf],
    );

    const handleColorProductStatusChange = useCallback(
      (spu: string, color: string, newStatus: string | null) => {
        const group = allSpuGroupsRef.current.find((g) => g.spu === spu);
        const col = group?.colors.find((c) => c.color === color);
        const baseStatus = col?.savedProductStatus || '';
        applyProductStatusDraftChange(`${spu}|${color}`, newStatus, baseStatus, `${spu} · ${color}`);
      },
      [applyProductStatusDraftChange],
    );

    const handleSkuProductStatusChange = useCallback(
      (sku: string, newStatus: string | null) => {
        let baseStatus = '';
        for (const g of allSpuGroupsRef.current) {
          for (const c of g.colors) {
            const s = c.skus.find((it) => it.sku === sku);
            if (s) {
              baseStatus = s.savedProductStatus || '';
              break;
            }
          }
        }
        applyProductStatusDraftChange(sku, newStatus, baseStatus, `SKU ${sku}`);
      },
      [applyProductStatusDraftChange],
    );

    const handleApplyBatchProductStatus = useCallback(
      (status: string | null) => {
        if (blockDraftWrite()) return;
        const keysSnapshot = selectedKeysRef.current;
        if (keysSnapshot.size === 0) return;
        const next = { ...productStatusDraftsRef.current };
        keysSnapshot.forEach((key) => {
          next[key] = status;
        });
        productStatusDraftsRef.current = next;
        setProductStatusDrafts(next);
        saveProductStatusDrafts(next);
        toast.success(
          tf('已批量将 {count} 项款色的商品状态设为【{status}】', 'Batch set product status for {count} item(s) to [{status}]', {
            count: nf(keysSnapshot.size),
            status: status ? getProductStatusLabel(status, locale) : t('未设置', 'Unset'),
          }),
        );
        setSelectedKeys(new Set());
      },
      [blockDraftWrite, setProductStatusDrafts, saveProductStatusDrafts, locale, t, tf, nf],
    );

    // 8. 定位修改交互 (SPU 款级定位 & Color 色级在售状态)
    const handleSpuTierChange = useCallback(
      (
        spu: string,
        country: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
        tier: PositionTier,
      ) => {
        if (blockDraftWrite()) return;
        const next = updateSpuTierDraft(
          spu,
          country,
          tier,
          savedPositionsRef.current,
          spuDraftsRef.current,
        );
        spuDraftsRef.current = next;
        setSpuDrafts(next);
        saveSpuPositionDrafts(next);
      },
      [blockDraftWrite, saveSpuPositionDrafts, setSpuDrafts],
    );

    const handleColorStatusChange = useCallback(
      (
        spu: string,
        color: string,
        country: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
        status: ColorStatus,
      ) => {
        if (blockDraftWrite()) return;
        const next = updateColorStatusDraft(
          spu,
          color,
          country,
          status,
          savedPositionsRef.current,
          colorDraftsRef.current,
        );
        colorDraftsRef.current = next;
        setColorDrafts(next);
        saveColorStatusDrafts(next);
      },
      [blockDraftWrite, saveColorStatusDrafts, setColorDrafts],
    );

    const handleSkuStatusChange = useCallback(
      (
        spu: string,
        color: string,
        sku: string,
        country: 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam',
        status: ColorStatus,
      ) => {
        if (blockDraftWrite()) return;
        const next = updateSkuStatusDraft(
          spu,
          color,
          sku,
          country,
          status,
          savedPositionsRef.current,
          colorDraftsRef.current,
        );
        colorDraftsRef.current = next;
        setColorDrafts(next);
        saveColorStatusDrafts(next);
      },
      [blockDraftWrite, saveColorStatusDrafts, setColorDrafts],
    );

    const handleSetSkuStatus = useCallback(
      (skuItem: SkuPositionRow, status: ColorStatus) => {
        if (blockDraftWrite()) return;
        const next = batchSetSkuStatusForCountries(
          skuItem.spu,
          skuItem.color,
          skuItem.sku,
          ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam'],
          status,
          savedPositionsRef.current,
          colorDraftsRef.current,
        );
        colorDraftsRef.current = next;
        setColorDrafts(next);
        saveColorStatusDrafts(next);
        if (status === '淘汰') {
          toast.warning(
            tf('已将 SKU {sku} ({size}码) 设为全站淘汰', 'Set SKU {sku} (size {size}) to Obsolete globally', {
              sku: skuItem.sku,
              size: td(skuItem.size),
            }),
          );
        } else {
          toast.success(
            tf('已将 SKU {sku} ({size}码) 设为全站{status}', 'Set SKU {sku} (size {size}) to {status} globally', {
              sku: skuItem.sku,
              size: td(skuItem.size),
              status: getColorStatusLabel(status, true, locale),
            }),
          );
        }
      },
      [blockDraftWrite, saveColorStatusDrafts, setColorDrafts, locale, td, tf],
    );

    const handleSetSkuEliminated = useCallback(
      (skuItem: SkuPositionRow) => handleSetSkuStatus(skuItem, '淘汰'),
      [handleSetSkuStatus],
    );

    // 9. SPU 级别一键快捷操作
    const handleSpuBatchSet = useCallback(
      (group: SpuPositionGroup, tier: PositionTier) => {
        if (blockDraftWrite()) return;
        const targetCountry =
          viewScope === 'summary'
            ? 'all'
            : SCOPE_TO_COUNTRY_PROP[viewScope] || 'all';
        const next = batchUpdateSpuPositions(
          group.spu,
          group.colors,
          targetCountry,
          tier,
          savedPositionsRef.current,
          draftsRef.current,
          spuDraftsRef.current,
          colorDraftsRef.current,
        );
        spuDraftsRef.current = next.spuDrafts;
        colorDraftsRef.current = next.colorDrafts;
        setSpuDrafts(next.spuDrafts);
        saveSpuPositionDrafts(next.spuDrafts);
        setColorDrafts(next.colorDrafts);
        saveColorStatusDrafts(next.colorDrafts);
        toast.success(
          tf('已将款式【{spu}】款式定位设为【{tier}】', 'Set style tier for [{spu}] to [{tier}]', {
            spu: group.spu,
            tier: getPositionTierLabel(tier, false, locale),
          }),
        );
      },
      [
        blockDraftWrite,
        viewScope,
        saveColorStatusDrafts,
        saveSpuPositionDrafts,
        setColorDrafts,
        setSpuDrafts,
        locale,
        tf,
      ],
    );

    const handleSpuEliminate = useCallback(
      (group: SpuPositionGroup) => {
        if (blockDraftWrite()) return;
        const next = batchEliminateSpu(
          group.spu,
          group.colors,
          savedPositionsRef.current,
          draftsRef.current,
          spuDraftsRef.current,
          colorDraftsRef.current,
        );
        spuDraftsRef.current = next.spuDrafts;
        colorDraftsRef.current = next.colorDrafts;
        setSpuDrafts(next.spuDrafts);
        saveSpuPositionDrafts(next.spuDrafts);
        setColorDrafts(next.colorDrafts);
        saveColorStatusDrafts(next.colorDrafts);
        toast.warning(
          tf('已将款式【{spu}】设为全站淘汰（已触发返单清0拦截）', 'Set style [{spu}] to Obsolete globally (reorder blocked & zeroed out)', {
            spu: group.spu,
          }),
        );
      },
      [
        blockDraftWrite,
        saveColorStatusDrafts,
        saveSpuPositionDrafts,
        setColorDrafts,
        setSpuDrafts,
        tf,
      ],
    );

    const handleSpuRevert = useCallback(
      (group: SpuPositionGroup) => {
        if (blockDraftWrite()) return;
        const nextSpu = { ...spuDraftsRef.current };
        delete nextSpu[group.spu];
        spuDraftsRef.current = nextSpu;
        setSpuDrafts(nextSpu);
        saveSpuPositionDrafts(nextSpu);

        const nextColor = { ...colorDraftsRef.current };
        group.colors.forEach((c) => {
          delete nextColor[c.key];
        });
        colorDraftsRef.current = nextColor;
        setColorDrafts(nextColor);
        saveColorStatusDrafts(nextColor);

        const nextLegacy = { ...draftsRef.current };
        delete nextLegacy[`spu:${group.spu}`];
        group.colors.forEach((c) => {
          delete nextLegacy[c.key];
        });
        draftsRef.current = nextLegacy;
        setDrafts(nextLegacy);
        saveStylePositionDrafts(nextLegacy);

        toast.info(
          tf('已撤销款式【{spu}】的所有修改', 'Reverted all changes for style [{spu}]', {
            spu: group.spu,
          }),
        );
      },
      [
        blockDraftWrite,
        saveColorStatusDrafts,
        saveSpuPositionDrafts,
        saveStylePositionDrafts,
        setColorDrafts,
        setDrafts,
        setSpuDrafts,
        tf,
      ],
    );

    const handleSpuCopyThaiToOthers = useCallback(
      (group: SpuPositionGroup) => {
        if (blockDraftWrite()) return;
        const next = batchCopyCountryPositions(
          'thailand',
          ['philippines', 'indonesia', 'malaysia', 'vietnam'],
          group,
          savedPositionsRef.current,
          spuDraftsRef.current,
          colorDraftsRef.current,
        );
        spuDraftsRef.current = next.spuDrafts;
        colorDraftsRef.current = next.colorDrafts;
        setSpuDrafts(next.spuDrafts);
        saveSpuPositionDrafts(next.spuDrafts);
        setColorDrafts(next.colorDrafts);
        saveColorStatusDrafts(next.colorDrafts);
        toast.success(
          tf(
            '已将款式【{spu}】的泰国定位一键同步给菲律宾/印尼/马来/越南',
            'Copied TH positions of [{spu}] to PH / ID / MY / VN',
            { spu: group.spu },
          ),
        );
      },
      [
        blockDraftWrite,
        saveColorStatusDrafts,
        saveSpuPositionDrafts,
        setColorDrafts,
        setSpuDrafts,
        tf,
      ],
    );

    // 10. 单行与款内按国快捷操作
    const handleSetRowStatus = useCallback(
      (colorRow: ColorPositionRow, status: ColorStatus) => {
        if (blockDraftWrite()) return;
        const nextColor = batchSetColorStatusForCountries(
          colorRow.spu,
          colorRow.color,
          ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam'],
          status,
          savedPositionsRef.current,
          colorDraftsRef.current,
        );
        colorDraftsRef.current = nextColor;
        setColorDrafts(nextColor);
        saveColorStatusDrafts(nextColor);
        if (status === '淘汰') {
          toast.warning(
            tf('已将 {spu} - {color} 设为全站淘汰', 'Set {spu} - {color} to Obsolete globally', {
              spu: colorRow.spu,
              color: colorRow.color,
            }),
          );
        } else {
          toast.success(
            tf('已将 {spu} - {color} 设为全站{status}', 'Set {spu} - {color} to {status} globally', {
              spu: colorRow.spu,
              color: colorRow.color,
              status: getColorStatusLabel(status, true, locale),
            }),
          );
        }
      },
      [blockDraftWrite, saveColorStatusDrafts, setColorDrafts, locale, tf],
    );

    const handleSetRowEliminated = useCallback(
      (colorRow: ColorPositionRow) => handleSetRowStatus(colorRow, '淘汰'),
      [handleSetRowStatus],
    );

    const handleSpuCountryColorsBatchStatus = useCallback(
      (
        group: SpuPositionGroup,
        country: PositionCountryProp | 'all',
        status: ColorStatus,
      ) => {
        if (blockDraftWrite()) return;
        const countries: PositionCountryProp[] =
          country === 'all'
            ? ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam']
            : [country];
        const nextColor = batchUpdateSpuCountryColorStatus(
          group,
          countries,
          status,
          savedPositionsRef.current,
          colorDraftsRef.current,
        );
        colorDraftsRef.current = nextColor;
        setColorDrafts(nextColor);
        saveColorStatusDrafts(nextColor);
        const scopeText =
          country === 'all'
            ? t('全站', 'All Markets')
            : isEn
              ? tc(PROP_TO_COUNTRY_NAME[country])
              : country === 'thailand'
                ? '泰国'
                : country === 'philippines'
                  ? '菲律宾'
                  : country === 'indonesia'
                    ? '印尼'
                    : country === 'malaysia'
                      ? '马来'
                      : '越南';
        toast.success(
          tf('已将款式【{spu}】{scope}所有颜色设为【{status}】', 'Set all colors of [{spu}] in {scope} to [{status}]', {
            spu: group.spu,
            scope: scopeText,
            status: getColorStatusLabel(status, true, locale),
          }),
        );
      },
      [blockDraftWrite, saveColorStatusDrafts, setColorDrafts, isEn, locale, t, tc, tf],
    );

    const handleBatchCellColorUpdates = useCallback(
      (
        updates: Array<{
          spu: string;
          color: string;
          country: PositionCountryProp;
          status: ColorStatus;
        }>,
      ) => {
        if (blockDraftWrite() || updates.length === 0) return;
        const nextColor = batchApplyColorStatusUpdates(
          updates,
          savedPositionsRef.current,
          colorDraftsRef.current,
        );
        colorDraftsRef.current = nextColor;
        setColorDrafts(nextColor);
        saveColorStatusDrafts(nextColor);
      },
      [blockDraftWrite, saveColorStatusDrafts, setColorDrafts],
    );

    const handleBatchSpuTierUpdates = useCallback(
      (
        updates: Array<{
          spu: string;
          country: PositionCountryProp;
          tier: PositionTier;
        }>,
      ) => {
        if (blockDraftWrite() || updates.length === 0) return;
        const nextSpu = batchApplySpuTierUpdates(
          updates,
          savedPositionsRef.current,
          spuDraftsRef.current,
        );
        spuDraftsRef.current = nextSpu;
        setSpuDrafts(nextSpu);
        saveSpuPositionDrafts(nextSpu);
      },
      [blockDraftWrite, saveSpuPositionDrafts, setSpuDrafts],
    );

    const handleBatchProductStatusUpdates = useCallback(
      (
        updates: Array<{
          spu: string;
          color?: string;
          status: string | null;
        }>,
      ) => {
        if (blockDraftWrite() || updates.length === 0) return;
        const spuMap = new Map(allSpuGroupsRef.current.map((g) => [g.spu, g]));
        const next = { ...productStatusDraftsRef.current };
        updates.forEach(({ spu, color, status }) => {
          const group = spuMap.get(spu);
          if (color) {
            const col = group?.colors.find((c) => c.color === color);
            const baseStatus = col?.savedProductStatus || '';
            const key = `${spu}|${color}`;
            if ((status || '') === baseStatus) {
              delete next[key];
            } else {
              next[key] = status;
            }
          } else {
            const baseStatus = group?.savedProductStatus || '';
            const key = `spu:${spu}`;
            if ((status || '') === baseStatus) {
              delete next[key];
            } else {
              next[key] = status;
            }
          }
        });
        productStatusDraftsRef.current = next;
        setProductStatusDrafts(next);
        saveProductStatusDrafts(next);
      },
      [blockDraftWrite, saveProductStatusDrafts, setProductStatusDrafts],
    );

    const handleOpenGridContextMenu = useCallback(
      (payload: PositionGridContextMenuPayload) => {
        setContextMenuTarget({
          type: 'spu',
          spu: payload.group.spu,
          color: payload.colorRow?.color,
          x: payload.x,
          y: payload.y,
          customActions: payload.customActions,
        });
      },
      [],
    );

    const skuModalContext = useMemo(() => {
      if (!skuModalTarget) return null;
      const group = allSpuGroups.find((g) => g.spu === skuModalTarget.spu);
      const colorRow = group?.colors.find((c) => c.color === skuModalTarget.color);
      return group && colorRow ? { group, colorRow } : null;
    }, [allSpuGroups, skuModalTarget]);

    const handleResetRowDraft = useCallback(
      (key: string) => {
        if (blockDraftWrite()) return;
        const omitCaseVariants = <T extends Record<string, unknown>>(
          prev: T,
          targets: ReadonlyArray<string>,
        ): T => {
          const next = { ...prev };
          targets.forEach((k) => {
            delete next[k];
            delete next[k.toUpperCase()];
            delete next[k.toLowerCase()];
          });
          return next;
        };

        if (key.startsWith('spu:')) {
          const spu = key.replace('spu:', '');
          const nextSpu = omitCaseVariants(spuDraftsRef.current, [spu]);
          spuDraftsRef.current = nextSpu;
          setSpuDraftsState(nextSpu);
          saveSpuPositionDrafts(nextSpu);

          const nextProductStatus = omitCaseVariants(productStatusDraftsRef.current, [
            `spu:${spu}`,
            key,
          ]);
          productStatusDraftsRef.current = nextProductStatus;
          setProductStatusDraftsState(nextProductStatus);
          saveProductStatusDrafts(nextProductStatus);

          const nextDrafts = omitCaseVariants(draftsRef.current, [key, spu]);
          draftsRef.current = nextDrafts;
          setDraftsState(nextDrafts);
          saveStylePositionDrafts(nextDrafts);
        } else {
          const nextColor = omitCaseVariants(colorDraftsRef.current, [key]);
          colorDraftsRef.current = nextColor;
          setColorDraftsState(nextColor);
          saveColorStatusDrafts(nextColor);

          const nextProductStatus = omitCaseVariants(productStatusDraftsRef.current, [key]);
          productStatusDraftsRef.current = nextProductStatus;
          setProductStatusDraftsState(nextProductStatus);
          saveProductStatusDrafts(nextProductStatus);

          const nextDrafts = omitCaseVariants(draftsRef.current, [key]);
          draftsRef.current = nextDrafts;
          setDraftsState(nextDrafts);
          saveStylePositionDrafts(nextDrafts);
        }
        toast.info(t('已撤销该项草稿修改', 'Reverted draft change'));
      },
      [
        blockDraftWrite,
        saveColorStatusDrafts,
        saveProductStatusDrafts,
        saveSpuPositionDrafts,
        saveStylePositionDrafts,
        t,
      ],
    );

    const openPositionContextMenu = useCallback(
      ({
        x,
        y,
        group,
        colorRow,
        skuItem,
        countryProp,
      }: {
        x: number;
        y: number;
        group: SpuPositionGroup;
        colorRow?: ColorPositionRow;
        skuItem?: SkuPositionRow;
        countryProp?: PositionCountryProp;
      }) => {
        const targetCountryProp = countryProp ?? activeSingleProp ?? 'all';
        const targetCountryLabel =
          targetCountryProp === 'all'
            ? t('全站', 'All Markets')
            : isEn
              ? tc(PROP_TO_COUNTRY_NAME[targetCountryProp])
              : targetCountryProp === 'thailand'
                ? '泰国'
                : targetCountryProp === 'philippines'
                  ? '菲律宾'
                  : targetCountryProp === 'indonesia'
                    ? '印尼'
                    : targetCountryProp === 'malaysia'
                      ? '马来'
                      : '越南';
        const customActions: MaintenanceContextMenuAction[] = [];
        const setCountryColorsToNone: MaintenanceContextMenuAction = {
          key: 'spu-country-none',
          label: tf('本款{country}全无', 'Set All Colors in {country} to None', {
            country: targetCountryLabel,
          }),
          disabled: readOnly || group.colors.length === 0,
          onSelect: () => handleSpuCountryColorsBatchStatus(group, targetCountryProp, '无'),
        };

        if (skuItem) {
          customActions.push(
            {
              key: 'sku-keep-all',
              label: tf('该尺码全站保留 ({size})', 'Retain Size Globally ({size})', {
                size: td(skuItem.size),
              }),
              icon: Check,
              iconColor: 'text-emerald-600',
              disabled: readOnly,
              onSelect: () => handleSetSkuStatus(skuItem, '保留'),
            },
            {
              key: 'sku-elim-all',
              label: tf('该尺码全站淘汰 ({size})', 'Obsolete Size Globally ({size})', {
                size: td(skuItem.size),
              }),
              icon: ShieldAlert,
              variant: 'destructive',
              disabled: readOnly,
              onSelect: () => handleSetSkuStatus(skuItem, '淘汰'),
            },
          );
          if (skuItem.isDraft) {
            customActions.push({
              key: 'sku-revert',
              label: t('撤销该 SKU 草稿', 'Revert SKU Draft'),
              icon: RotateCcw,
              iconColor: 'text-amber-600',
              onSelect: () => handleResetRowDraft(skuItem.sku),
            });
          }
        } else if (colorRow) {
          customActions.push(
            {
              key: 'color-keep-all',
              label: tf('本色全站保留 ({color})', 'Retain Color Globally ({color})', {
                color: colorRow.color,
              }),
              icon: Check,
              iconColor: 'text-emerald-600',
              disabled: readOnly,
              onSelect: () => handleSetRowStatus(colorRow, '保留'),
            },
            {
              key: 'color-elim-all',
              label: tf('本色全站淘汰 ({color})', 'Obsolete Color Globally ({color})', {
                color: colorRow.color,
              }),
              icon: ShieldAlert,
              variant: 'destructive',
              disabled: readOnly,
              onSelect: () => handleSetRowStatus(colorRow, '淘汰'),
            },
            {
              key: 'spu-country-keep',
              label: tf('本款{country}全色保留', 'Keep All Colors ({country})', {
                country: targetCountryLabel,
              }),
              icon: Check,
              iconColor: 'text-primary',
              disabled: readOnly || group.colors.length === 0,
              onSelect: () =>
                handleSpuCountryColorsBatchStatus(group, targetCountryProp, '保留'),
            },
            {
              key: 'spu-country-elim',
              label: tf('本款{country}全色淘汰', 'Obsolete All Colors ({country})', {
                country: targetCountryLabel,
              }),
              icon: ShieldAlert,
              variant: 'destructive',
              disabled: readOnly || group.colors.length === 0,
              onSelect: () =>
                handleSpuCountryColorsBatchStatus(group, targetCountryProp, '淘汰'),
            },
            setCountryColorsToNone,
          );
          if (colorRow.skus && colorRow.skus.length > 0) {
            const isColorOpen = expandedColorsRef.current.has(colorRow.key);
            customActions.push({
              key: 'toggle-color-skus',
              label: isColorOpen
                ? tf('收起 SKU 尺码 ({count})', 'Collapse SKU Sizes ({count})', {
                    count: colorRow.skus.length,
                  })
                : tf('展开 SKU 尺码 ({count})', 'Expand SKU Sizes ({count})', {
                    count: colorRow.skus.length,
                  }),
              icon: ChevronRight,
              iconColor: 'text-muted-foreground',
              onSelect: () => {
                handleToggleColorExpand(colorRow.key);
              },
            });
          }
          if (colorRow.isDraft) {
            customActions.push({
              key: 'color-revert',
              label: t('撤销本行草稿', 'Revert Row Draft'),
              icon: RotateCcw,
              iconColor: 'text-amber-600',
              onSelect: () => handleResetRowDraft(colorRow.key),
            });
          }
        } else {
          const isSpuOpen = expandedSpusRef.current.has(group.spu);
          customActions.push(
            {
              key: 'only-spu',
              label: tf('筛选仅看此款 ({spu})', 'Filter Only This Style ({spu})', {
                spu: group.spu,
              }),
              icon: Search,
              iconColor: 'text-primary',
              onSelect: () => applySearchTarget(group.spu),
            },
            {
              key: 'toggle-spu',
              label: isSpuOpen
                ? t('收起本款颜色明细', 'Collapse Color Details')
                : tf('展开本款颜色 ({count})', 'Expand Colors ({count})', {
                    count: group.colors.length,
                  }),
              icon: ChevronRight,
              iconColor: 'text-muted-foreground',
              onSelect: () => toggleSpuExpand(group.spu),
            },
            {
              key: 'spu-country-keep',
              label: tf('本款{country}全色保留', 'Keep All Colors ({country})', {
                country: targetCountryLabel,
              }),
              icon: Check,
              iconColor: 'text-emerald-600',
              disabled: readOnly || group.colors.length === 0,
              onSelect: () =>
                handleSpuCountryColorsBatchStatus(group, targetCountryProp, '保留'),
            },
            {
              key: 'spu-country-elim',
              label: tf('本款{country}全色淘汰', 'Obsolete All Colors ({country})', {
                country: targetCountryLabel,
              }),
              icon: ShieldAlert,
              variant: 'destructive',
              disabled: readOnly || group.colors.length === 0,
              onSelect: () =>
                handleSpuCountryColorsBatchStatus(group, targetCountryProp, '淘汰'),
            },
            setCountryColorsToNone,
          );
          if (group.image) {
            customActions.push({
              key: 'preview-image',
              label: t('预览商品大图', 'Preview Large Image'),
              icon: Eye,
              iconColor: 'text-blue-500',
              onSelect: () => openImagePreview(group.image!, group.spu),
            });
          }
          if (group.isDraft) {
            customActions.push({
              key: 'spu-revert',
              label: t('撤销本款全部修改', 'Revert All Changes for Style'),
              icon: RotateCcw,
              iconColor: 'text-amber-600',
              onSelect: () => handleSpuRevert(group),
            });
          }
        }

        setContextMenuTarget({
          type: skuItem ? 'sku' : 'spu',
          spu: group.spu,
          color: colorRow?.color,
          sku: skuItem?.sku,
          size: skuItem?.size,
          x,
          y,
          customActions,
        });
      },
      [
        activeSingleProp,
        applySearchTarget,
        handleResetRowDraft,
        handleSetRowStatus,
        handleSetSkuStatus,
        handleSpuCountryColorsBatchStatus,
        handleSpuRevert,
        handleToggleColorExpand,
        openImagePreview,
        readOnly,
        toggleSpuExpand,
        isEn,
        t,
        tc,
        td,
        tf,
      ],
    );

    // 11. 勾选多选操作与全选
    const allFilteredColorKeys = useMemo(() => {
      const keys: string[] = [];
      filteredSpuGroups.forEach((g) => {
        g.colors.forEach((c) => keys.push(c.key));
      });
      return keys;
    }, [filteredSpuGroups]);

    const isAllSelected =
      allFilteredColorKeys.length > 0 &&
      allFilteredColorKeys.every((k) => selectedKeys.has(k));

    const isSomeSelected =
      !isAllSelected && allFilteredColorKeys.some((k) => selectedKeys.has(k));

    useEffect(() => {
      if (headerCheckboxRef.current) {
        headerCheckboxRef.current.indeterminate = isSomeSelected;
      }
    }, [isSomeSelected]);

    const handleToggleSelectAll = useCallback(() => {
      if (isAllSelected) {
        setSelectedKeys(new Set());
      } else {
        setSelectedKeys(new Set(allFilteredColorKeys));
      }
    }, [isAllSelected, allFilteredColorKeys]);

    const handleToggleSelectSpu = useCallback((group: SpuPositionGroup) => {
      const spuColorKeys = group.colors.map((c) => c.key);
      setSelectedKeys((prev) => {
        const allSelected = spuColorKeys.every((k) => prev.has(k));
        const next = new Set(prev);
        if (allSelected) {
          spuColorKeys.forEach((k) => next.delete(k));
        } else {
          spuColorKeys.forEach((k) => next.add(k));
        }
        return next;
      });
    }, []);

    const handleToggleSelectRow = useCallback((key: string) => {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    }, []);

    // 批量设置在售状态
    const handleApplyBatchStatus = useCallback(() => {
      if (blockDraftWrite()) return;
      const keysSnapshot = selectedKeysRef.current;
      if (keysSnapshot.size === 0) {
        toast.warning(t('请先勾选需要批量修改的款色', 'Please select styles/colors to update first'));
        return;
      }

      const countries: Array<'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'> =
        batchCountry === 'all'
          ? ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam']
          : [batchCountry as 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'];

      const updates: Array<{
        spu: string;
        color: string;
        country: PositionCountryProp;
        status: ColorStatus;
      }> = [];
      keysSnapshot.forEach((key) => {
        const [spu, color] = key.split('|');
        if (spu && color) {
          countries.forEach((c) => {
            updates.push({ spu, color, country: c, status: batchStatus });
          });
        }
      });

      const nextColor = batchApplyColorStatusUpdates(
        updates,
        savedPositionsRef.current,
        colorDraftsRef.current,
      );
      colorDraftsRef.current = nextColor;
      setColorDrafts(nextColor);
      saveColorStatusDrafts(nextColor);
      toast.success(
        tf('已批量修改 {count} 项款色产品定位为【{status}】', 'Batch updated {count} item(s) product status to [{status}]', {
          count: nf(keysSnapshot.size),
          status: getColorStatusLabel(batchStatus, true, locale),
        }),
      );
      setSelectedKeys(new Set());
    }, [
      blockDraftWrite,
      batchCountry,
      batchStatus,
      saveColorStatusDrafts,
      setColorDrafts,
      locale,
      tf,
      nf,
    ]);

    // 批量设置款式定位
    const handleApplyBatchTier = useCallback(() => {
      if (blockDraftWrite()) return;
      const keysSnapshot = selectedKeysRef.current;
      if (keysSnapshot.size === 0) {
        toast.warning(t('请先勾选需要批量修改的款色', 'Please select styles/colors to update first'));
        return;
      }

      const spuSet = new Set<string>();
      keysSnapshot.forEach((key) => {
        const spu = key.split('|')[0];
        if (spu) spuSet.add(spu);
      });

      const countries: Array<'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'> =
        batchCountry === 'all'
          ? ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam']
          : [batchCountry as 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'];

      const updates: Array<{
        spu: string;
        country: PositionCountryProp;
        tier: PositionTier;
      }> = [];
      spuSet.forEach((spu) => {
        countries.forEach((c) => {
          updates.push({ spu, country: c, tier: batchTier });
        });
      });

      const nextSpu = batchApplySpuTierUpdates(
        updates,
        savedPositionsRef.current,
        spuDraftsRef.current,
      );
      spuDraftsRef.current = nextSpu;
      setSpuDrafts(nextSpu);
      saveSpuPositionDrafts(nextSpu);
      toast.success(
        tf('已批量修改 {count} 款 SPU 款式定位为【{tier}】', 'Batch updated {count} SPU style tier(s) to [{tier}]', {
          count: nf(spuSet.size),
          tier: getPositionTierLabel(batchTier, false, locale),
        }),
      );
      setSelectedKeys(new Set());
    }, [
      blockDraftWrite,
      batchCountry,
      batchTier,
      saveSpuPositionDrafts,
      setSpuDrafts,
      locale,
      tf,
      nf,
    ]);

    // 批量全站淘汰所选项
    const handleBatchEliminateSelected = useCallback(() => {
      if (blockDraftWrite()) return;
      const keysSnapshot = selectedKeysRef.current;
      if (keysSnapshot.size === 0) {
        toast.warning(t('请先勾选需要淘汰的款色', 'Please select styles/colors to mark as obsolete'));
        return;
      }

      const countries: Array<'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'> = [
        'thailand',
        'philippines',
        'indonesia',
        'malaysia',
        'vietnam',
      ];

      const updates: Array<{
        spu: string;
        color: string;
        country: PositionCountryProp;
        status: ColorStatus;
      }> = [];
      keysSnapshot.forEach((key) => {
        const [spu, color] = key.split('|');
        if (spu && color) {
          countries.forEach((c) => {
            updates.push({ spu, color, country: c, status: '淘汰' });
          });
        }
      });

      const nextColor = batchApplyColorStatusUpdates(
        updates,
        savedPositionsRef.current,
        colorDraftsRef.current,
      );
      colorDraftsRef.current = nextColor;
      setColorDrafts(nextColor);
      saveColorStatusDrafts(nextColor);
      toast.warning(
        tf('已将勾选的 {count} 项款色设为全站淘汰', 'Set {count} selected item(s) to Obsolete globally', {
          count: nf(keysSnapshot.size),
        }),
      );
      setSelectedKeys(new Set());
    }, [blockDraftWrite, saveColorStatusDrafts, setColorDrafts, tf, nf]);

    // 12. 清空全部草稿
    const handleClearAllDrafts = useCallback(() => {
      draftsRef.current = {};
      spuDraftsRef.current = {};
      colorDraftsRef.current = {};
      productStatusDraftsRef.current = {};
      setDraftsState({});
      setSpuDraftsState({});
      setColorDraftsState({});
      setProductStatusDraftsState({});
      clearAllPositionDrafts();
      setSelectedKeys(new Set());
      toast.info(t('已清除全部草稿修改', 'Cleared all draft changes'));
    }, [t]);

    // 13. 载入 0903 初始规范
    const handleSync0903Standard = useCallback(async () => {
      try {
        const positionsMap = await fetchStylePositionsFromBackend();
        savedPositionsRef.current = positionsMap;
        draftsRef.current = {};
        spuDraftsRef.current = {};
        colorDraftsRef.current = {};
        productStatusDraftsRef.current = {};
        setSavedPositions(positionsMap);
        clearAllPositionDrafts();
        setDrafts({});
        setSpuDrafts({});
        setColorDrafts({});
        setProductStatusDrafts({});
        setProductStatusDraftsState({});
        toast.success(t('已同步载入最新 0903 款式与产品定位标准！', 'Reloaded latest 0903 style & color position standards!'));
        await loadData();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : t('未知错误', 'Unknown error');
        toast.error(tf('载入定位标准失败: {message}', 'Failed to load position standards: {message}', { message }));
      }
    }, [loadData, setColorDrafts, setDrafts, setProductStatusDrafts, setSpuDrafts, t, tf]);

    // 14. Excel 导入与导出
    const handleImportExcel = useCallback(
      async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (blockDraftWrite()) {
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        try {
          const result = await parseStylePositionsFromExcel(file);
          if (result.successCount === 0) {
            toast.error(t('未从 Excel 中解析到有效款色定位数据', 'No valid position data parsed from Excel file'));
            return;
          }

          const countries: Array<'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'> = [
            'thailand',
            'philippines',
            'indonesia',
            'malaysia',
            'vietnam',
          ];

          const colorUpdates: Array<{
            spu: string;
            color: string;
            country: PositionCountryProp;
            status: ColorStatus;
          }> = [];
          const tierUpdates: Array<{
            spu: string;
            country: PositionCountryProp;
            tier: PositionTier;
          }> = [];

          result.items.forEach((item) => {
            countries.forEach((c) => {
              if (item[c]) {
                const tier = item[c] as string;
                if (['保留', '淘汰', '无'].includes(tier)) {
                  colorUpdates.push({
                    spu: item.spu,
                    color: item.color,
                    country: c,
                    status: tier as ColorStatus,
                  });
                } else {
                  tierUpdates.push({
                    spu: item.spu,
                    country: c,
                    tier: normalizePositionTier(tier),
                  });
                }
              }
            });
          });

          const nextColorDrafts = batchApplyColorStatusUpdates(
            colorUpdates,
            savedPositionsRef.current,
            colorDraftsRef.current,
          );
          const nextSpuDrafts = batchApplySpuTierUpdates(
            tierUpdates,
            savedPositionsRef.current,
            spuDraftsRef.current,
          );

          colorDraftsRef.current = nextColorDrafts;
          spuDraftsRef.current = nextSpuDrafts;
          setColorDrafts(nextColorDrafts);
          saveColorStatusDrafts(nextColorDrafts);
          setSpuDrafts(nextSpuDrafts);
          saveSpuPositionDrafts(nextSpuDrafts);

          toast.success(
            tf('成功导入 {count} 项款色定位至草稿区！', 'Imported {count} position row(s) into drafts!', {
              count: nf(result.successCount),
            }),
          );
        } catch (err) {
          toast.error(
            tf('Excel 导入解析失败: {error}', 'Excel import failed: {error}', {
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        } finally {
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      },
      [
        blockDraftWrite,
        saveColorStatusDrafts,
        saveSpuPositionDrafts,
        setColorDrafts,
        setSpuDrafts,
        nf,
        t,
        tf,
      ],
    );

    // 15. 提交保存至后端 API
    const handleConfirmSave = useCallback(
      async (operator: string, batchRemark: string) => {
        if (diffs.length === 0) {
          toast.info(t('当前没有需要保存的修改', 'No changes to save'));
          return;
        }
        if (readOnly) {
          setDiffDrawerOpen(false);
          toast.error(describeWriteDenial(access));
          return;
        }

        setSaving(true);
        setSaveError('');
        try {
          const updates = buildStylePositionUpdates(diffs, batchRemark);
          const submittedKeys = new Set(diffs.flatMap((diff) => [diff.key, ...(diff.type === 'spu' ? [diff.spu] : [])]).map((key) => key.toUpperCase()));
          const pickSubmitted = <Value,>(values: Record<string, Value>) => Object.fromEntries(Object.entries(values).filter(([key]) => submittedKeys.has(key.toUpperCase())));
          const submitted = { legacy: pickSubmitted(drafts), spu: pickSubmitted(spuDrafts), color: pickSubmitted(colorDrafts), status: pickSubmitted(productStatusDrafts) };
          const clearSavedDrafts = () => {
            const next = {
              legacy: clearSubmittedDraftFields(getStylePositionDrafts(), submitted.legacy),
              spu: clearSubmittedDraftFields(getSpuPositionDrafts(), submitted.spu),
              color: clearSubmittedDraftFields(getColorStatusDrafts(), submitted.color),
              status: clearSubmittedDraftValues(getProductStatusDrafts(), submitted.status),
            };
            persistStylePositionDrafts(next.legacy);
            persistSpuPositionDrafts(next.spu);
            persistColorStatusDrafts(next.color);
            persistProductStatusDrafts(next.status);
            setDraftsState(next.legacy);
            setSpuDraftsState(next.spu);
            setColorDraftsState(next.color);
            setProductStatusDraftsState(next.status);
          };

          if (!access.canApplyDirectly) {
            // 运营角色：提交变更申请，管理员审批通过后由服务端自动落库生效
            await submitInventoryConfigChange(
              {
                domain: 'style-location',
                updates,
                remark: batchRemark,
              },
              { chunkSize: CONFIG_CHANGE_SUBMIT_CHUNK_SIZE },
            );
            toast.success(
              tf(
                '已提交 {count} 项款色定位变更申请，待管理员审批通过后生效。',
                'Submitted approval request for {count} position change(s); pending admin approval.',
                { count: nf(updates.length) },
              ),
            );
            clearSavedDrafts();
            setDiffDrawerOpen(false);
            setChangeRefreshToken((token) => token + 1);
            return;
          }

          const related = captureRelatedPositionDrafts();
          const positions = await saveStylePositionsToBackend(updates, batchRemark, setSavingRequestId);
          setSavedPositions(positions);
          const crossPageChanges: CrossPagePositionChange[] = [];
          for (const diff of diffs) {
            if (diff.type !== 'spu' && diff.type !== 'color') continue;
            for (const countryName of COUNTRIES) {
              const prop = COUNTRY_PROP_MAP[countryName];
              const entry = diff[prop];
              if (!entry?.changed) continue;
              if (diff.type === 'spu') {
                crossPageChanges.push({
                  kind: 'spu',
                  spu: diff.spu,
                  country: countryName,
                  oldTier: normalizePositionTier(entry.old),
                  newTier: normalizePositionTier(entry.current),
                });
              } else if (diff.color) {
                crossPageChanges.push({
                  kind: 'color',
                  spu: diff.spu,
                  color: diff.color,
                  country: countryName,
                  oldStatus: normalizeColorStatus(entry.old),
                  newStatus: normalizeColorStatus(entry.current),
                });
              }
            }
          }
          if (crossPageChanges.length) {
            clearSupersededTargetAndAllocationPositionDrafts(verifiedPositionChanges(crossPageChanges, positions), related);
          }
          toast.success(
            td(MAINTENANCE_SAVED_MESSAGE),
          );

          clearSavedDrafts();
          setDiffDrawerOpen(false);
          setChangeRefreshToken((token) => token + 1);
        } catch (err) {
          const message =
            (err instanceof Error ? err.message : String(err || '')).trim() ||
            t('保存失败，请稍后重试。', 'Save failed, please try again later.');
          setSaveError(message);
          toast.error(tf('保存失败：{message}', 'Save failed: {message}', { message }));
        } finally {
          setSavingRequestId(undefined);
          setSaving(false);
        }
      },
      [access, diffs, drafts, spuDrafts, colorDrafts, productStatusDrafts, readOnly, nf, t, td, tf],
    );

    // 16. 跳转至 SPU 深度分析页
    const handleJumpToSpuHierarchy = useCallback(
      (spu: string) => {
        const matchItem = items?.find(
          (it) => it.cells.appSpu === spu || it.cells.spu === spu,
        );
        if (matchItem) {
          openSpuHierarchy(matchItem);
        } else {
          openSpuHierarchy({ id: `temp-${spu}`, cells: { appSpu: spu, spu } });
        }
      },
      [items, openSpuHierarchy],
    );

    // 16.5 跳转至返单比例维护页
    const handleOpenSkuModal = useCallback(
      (group: SpuPositionGroup, colorRow: ColorPositionRow) => {
        setSkuModalTarget({ spu: group.spu, color: colorRow.color });
      },
      [],
    );

    const handleJumpToReorderAllocation = useCallback(
      (spu: string) => {
        const matchItem = items?.find(
          (it) => it.cells.appSpu === spu || it.cells.spu === spu,
        );
        if (matchItem) {
          openReorderAllocation(matchItem);
        } else {
          openReorderAllocation({ id: `temp-${spu}`, cells: { appSpu: spu, spu } });
        }
      },
      [items, openReorderAllocation],
    );
    
    // 录入新定位弹窗相关候选与联动逻辑 (支持款号输入选择框，品类与性别由货盘自动关联，无需填写)
    const availableSpuOptions = useMemo(() => {
      if (!addModalOpen) return [];
      return allSpuGroups
        .map((g) => {
          const isUnassigned = Object.values(g.spuPositions).some((p) => p === '未找到');
          return {
            spu: g.spu,
            category: g.category || '未分类',
            leafCategory: g.leafCategory || g.category || '未分类',
            gender: g.gender || '通用',
            image: g.image || null,
            sales7d: g.sales7d || 0,
            sales30d: g.sales30d || 0,
            availableStock: g.availableStock || 0,
            isUnassigned,
            positions: g.spuPositions,
          };
        })
        .sort((a, b) => {
          if (a.isUnassigned !== b.isUnassigned) {
            return a.isUnassigned ? -1 : 1;
          }
          return b.sales7d - a.sales7d;
        });
    }, [addModalOpen, allSpuGroups]);

    const affectedDraftSpuCount = useMemo(
      () => new Set(diffs.map((d) => d.spu)).size,
      [diffs],
    );

    const unassignedSpuCount = useMemo(
      () => availableSpuOptions.filter((opt) => opt.isUnassigned).length,
      [availableSpuOptions],
    );

    const matchedSpuOption = useMemo(() => {
      const code = newSpuCode.trim().toUpperCase();
      if (!code) return null;
      return availableSpuOptions.find((opt) => opt.spu.toUpperCase() === code) || null;
    }, [newSpuCode, availableSpuOptions]);

    const filteredSpuOptions = useMemo(() => {
      let list = availableSpuOptions;
      if (spuDropdownFilterMode === 'unassigned') {
        list = list.filter((opt) => opt.isUnassigned);
      }
      const q = newSpuCode.trim().toLowerCase();
      if (!q) {
        return list.slice(0, 80);
      }
      return list
        .filter(
          (opt) =>
            opt.spu.toLowerCase().includes(q) ||
            opt.leafCategory.toLowerCase().includes(q) ||
            opt.category.toLowerCase().includes(q) ||
            opt.gender.toLowerCase().includes(q),
        )
        .slice(0, 80);
    }, [availableSpuOptions, spuDropdownFilterMode, newSpuCode]);

    // 点击外部自动收起款号输入选择下拉面板
    useEffect(() => {
      if (!isSpuDropdownOpen) return;
      const handleClickOutside = (e: MouseEvent | TouchEvent) => {
        if (spuDropdownRef.current && !spuDropdownRef.current.contains(e.target as Node)) {
          setIsSpuDropdownOpen(false);
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }, [isSpuDropdownOpen]);

    const handleSelectSpuOption = useCallback((opt: (typeof availableSpuOptions)[0]) => {
      setNewSpuCode(opt.spu);
      setNewSpuThai(opt.positions.thailand !== '未找到' ? opt.positions.thailand : '新品');
      setNewSpuPh(opt.positions.philippines !== '未找到' ? opt.positions.philippines : '新品');
      setNewSpuIdn(opt.positions.indonesia !== '未找到' ? opt.positions.indonesia : '新品');
      setNewSpuMy(opt.positions.malaysia !== '未找到' ? opt.positions.malaysia : '新品');
      setNewSpuVn(opt.positions.vietnam !== '未找到' ? opt.positions.vietnam : '新品');
      setIsSpuDropdownOpen(false);
    }, []);

    const handleCloseAddModal = useCallback(() => {
      setAddModalOpen(false);
      setNewSpuCode('');
      setIsSpuDropdownOpen(false);
      setSpuDropdownFilterMode('all');
      setNewSpuThai('新品');
      setNewSpuPh('新品');
      setNewSpuIdn('新品');
      setNewSpuMy('新品');
      setNewSpuVn('新品');
    }, []);

    const handleSetAllNewSpuTier = useCallback((tier: PositionTier) => {
      setNewSpuThai(tier);
      setNewSpuPh(tier);
      setNewSpuIdn(tier);
      setNewSpuMy(tier);
      setNewSpuVn(tier);
    }, []);

    useEffect(() => {
      if (!addModalOpen) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          handleCloseAddModal();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [addModalOpen, handleCloseAddModal]);

    const handleAddNewSpu = useCallback(() => {
      if (blockDraftWrite()) return;
      const rawInput = newSpuCode.trim();
      if (!rawInput) {
        toast.error(t('请输入或选择有效款号 (SPU)', 'Please enter or select a valid style (SPU)'));
        return;
      }
      // 权威款号优先：如果候选中或货盘中已存在该款（大小写不敏感匹配），优先复用已有权威款号的原始字面量，杜绝分裂
      const spu = matchedSpuOption?.spu || rawInput;

      setSpuDrafts((prev) => {
        const next: SpuPositionDraftMap = {
          ...prev,
          [spu]: {
            thailand: newSpuThai,
            philippines: newSpuPh,
            indonesia: newSpuIdn,
            malaysia: newSpuMy,
            vietnam: newSpuVn,
          },
        };
        saveSpuPositionDrafts(next);
        return next;
      });

      const autoCategory =
        matchedSpuOption?.leafCategory || matchedSpuOption?.category || '未分类';

      setSavedPositions((prev) => {
        if (prev[`spu:${spu}`]) return prev;
        return {
          ...prev,
          [`spu:${spu}`]: {
            key: `spu:${spu}`,
            spu,
            color: '',
            thailand: '未找到',
            philippines: '未找到',
            indonesia: '未找到',
            malaysia: '未找到',
            vietnam: '未找到',
            thailandSpu: '未找到',
            philippinesSpu: '未找到',
            indonesiaSpu: '未找到',
            malaysiaSpu: '未找到',
            vietnamSpu: '未找到',
            category: autoCategory,
          },
        };
      });

      handleCloseAddModal();
      setSearchQuery(spu);
      setSelectedPositionFilter('all');
      toast.success(
        tf(
          '已为款号【{spu}】录入款式定位草稿，点击右上角【对比并提交】即可保存。',
          'Added style tier draft for [{spu}]; click [Review & Submit] to save.',
          { spu },
        ),
      );
    }, [
      blockDraftWrite,
      newSpuCode,
      newSpuThai,
      newSpuPh,
      newSpuIdn,
      newSpuMy,
      newSpuVn,
      matchedSpuOption,
      saveSpuPositionDrafts,
      setSpuDrafts,
      handleCloseAddModal,
      tf,
    ]);

    const moreFilterActiveCount =
      (selectedPmcs.length > 0 ? 1 : 0) +
      (sortBy !== 'sales' || sortOrder !== 'desc' ? 1 : 0) +
      (onlyDrafts ? 1 : 0) +
      (onlyEliminated ? 1 : 0);

    const hasActiveFilters =
      selectedPositionFilter !== 'all' ||
      selectedGenders.length > 0 ||
      selectedLeafCategories.length > 0 ||
      selectedPmcs.length > 0 ||
      searchQuery !== '' ||
      onlyDrafts ||
      onlyEliminated;

    const handleResetAllFilters = useCallback(() => {
      setSelectedPositionFilter('all');
      setSelectedGenders([]);
      setSelectedLeafCategories([]);
      setSelectedPmcs([]);
      setSearchQuery('');
      setOnlyDrafts(false);
      setOnlyEliminated(false);
      setSortBy('sales');
      setSortOrder('desc');
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
    }, []);

    return (
      <div className="style-position-page">
        {/* 0. 权限提示与配置变更记录 (阅读者只读 / 运营提交审批 / 管理员直接生效) */}
        <ConfigChangePanel
          domain="style-location"
          access={access}
          refreshToken={changeRefreshToken}
          onRefreshData={loadData}
          hideBar
          drawerOpen={configChangeDrawerOpen}
          onDrawerOpenChange={setConfigChangeDrawerOpen}
          onPendingCountChange={setPendingChangeCount}
        />

        {/* 1. 统一维护页工具栏：搜索 / 定位 / 品类 / 更多 / 排序 / 小统计 + 右侧操作 */}
        <div className="style-position-toolbar sticky top-0 z-30">
          <MaintenanceToolbar
            searchValue={searchQuery}
            onSearchChange={(value: string) => {
              setSearchQuery(value);
              if (!value.trim()) clearFocus();
            }}
            searchPlaceholder={t('搜索款号 SPU / SKC / 颜色 / SKU...', 'Search SPU / SKC / Color / SKU...')}
            filters={
              <>
                {/* 定位筛选器 (与点击卡片 100% 保持双向同步选中) */}
                <PositionFilterPopover
                  value={selectedPositionFilter}
                  options={positionFilterOptions}
                  onChange={setSelectedPositionFilter}
                />

                {/* 品类筛选器 (单级别参考首页并复用) */}
                <LeafCategoryFilterPopover
                  selectedCategories={selectedLeafCategories}
                  categoryStats={categoryStats}
                  totalCount={scopedSpuGroups.length}
                  onChange={setSelectedLeafCategories}
                />

                {/* 更多筛选 Popover (收纳工艺/PMC、性别、仅草稿、仅淘汰、全部展开/折叠) */}
                <Popover open={moreFilterOpen} onOpenChange={setMoreFilterOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={`spu-popover-trigger ${moreFilterActiveCount > 0 ? 'active' : ''}`}
                      aria-label={t('更多筛选', 'More Filters')}
                    >
                      <SlidersHorizontal size={12} className="trigger-icon opacity-75" />
                      <span className="trigger-label">{t('更多筛选', 'More Filters')}</span>
                      {moreFilterActiveCount > 0 && (
                        <span className="trigger-badge font-mono">{moreFilterActiveCount}</span>
                      )}
                      <ChevronDown size={12} className="trigger-chevron" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="frosted-popover w-80 p-3 border shadow-xl rounded-lg space-y-3"
                  >
                    <div className="flex items-center justify-between border-b pb-2">
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <SlidersHorizontal size={13} className="text-primary" />
                        {t('高级筛选与视图设置', 'Advanced Filters & View')}
                      </span>
                      {moreFilterActiveCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPmcs([]);
                            setOnlyDrafts(false);
                            setOnlyEliminated(false);
                          }}
                          className="text-[11px] text-primary hover:underline cursor-pointer"
                        >
                          {t('清空高级筛选', 'Clear Filters')}
                        </button>
                      )}
                    </div>

                    {/* 性别筛选 (男女童其他，参考首页并复用) */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground block">
                        {t('适用性别', 'Gender')}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {genderStats.map((item) => {
                          const active = selectedGenders.includes(item.gender);
                          return (
                            <button
                              key={item.gender}
                              type="button"
                              onClick={() => {
                                if (item.gender === 'all') {
                                  setSelectedGenders([]);
                                  return;
                                }
                                setSelectedGenders((prev) =>
                                  prev.includes(item.gender)
                                    ? prev.filter((g) => g !== item.gender)
                                    : [...prev, item.gender],
                                );
                              }}
                              className={`px-2 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-primary/15 text-primary border-primary/30 font-semibold'
                                  : 'bg-foreground/5 text-muted-foreground border-border/70 hover:bg-foreground/10'
                              }`}
                            >
                              {item.gender === 'all' ? t('全部', 'All') : td(item.gender)}
                              {typeof item.count === 'number' ? ` (${nf(item.count)})` : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* PMC / 工艺筛选 */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground block">
                        {t('工艺 / PMC 分类', 'Craft / PMC Category')}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {availablePmcs.map((pmc) => {
                          const isSelected = selectedPmcs.includes(pmc);
                          return (
                            <button
                              key={pmc}
                              type="button"
                              onClick={() => {
                                setSelectedPmcs((prev) =>
                                  prev.includes(pmc)
                                    ? prev.filter((p) => p !== pmc)
                                    : [...prev, pmc],
                                );
                              }}
                              className={`px-2 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-primary/15 text-primary border-primary/30 font-semibold'
                                  : 'bg-foreground/5 text-muted-foreground border-border/70 hover:bg-foreground/10'
                              }`}
                            >
                              {td(pmc)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 快捷开关 */}
                    <div className="pt-2 border-t space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-foreground">
                          {tf('仅看待存草稿 ({count})', 'Drafts Only ({count})', { count: nf(dirtyCount) })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOnlyDrafts(!onlyDrafts)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
                            onlyDrafts ? 'bg-primary' : 'bg-muted'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                              onlyDrafts ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-foreground">{t('仅看淘汰款', 'Obsolete Styles Only')}</span>
                        <button
                          type="button"
                          onClick={() => setOnlyEliminated(!onlyEliminated)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
                            onlyEliminated ? 'bg-primary' : 'bg-muted'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                              onlyEliminated ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* 全部展开 / 收起 */}
                    <div className="pt-2 border-t">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleToggleExpandAll}
                        className="h-7 text-xs w-full gap-1 cursor-pointer"
                      >
                        {isAllExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        {isAllExpanded
                          ? t('收起全部款号卡片', 'Collapse All Style Cards')
                          : t('展开全部款号卡片', 'Expand All Style Cards')}
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              </>
            }
            sort={
              <SortFilterPopover
                value={sortBy}
                sortOrder={sortOrder}
                onSortOrderChange={setSortOrder}
                options={sortOptions}
                onChange={(val) => setSortBy(val as PositionSortKey)}
              />
            }
            hasActiveFilters={hasActiveFilters}
            onResetFilters={handleResetAllFilters}
            stats={
              <>
                <span>
                  {isEn ? (
                    <>
                      <b>{nf(totalFilteredSpus)}</b> styles / <b>{nf(totalFilteredColors)}</b> SKCs
                    </>
                  ) : (
                    <>
                      共 <b>{nf(totalFilteredSpus)}</b> 款 / <b>{nf(totalFilteredColors)}</b> 项款色
                    </>
                  )}
                </span>
                <span>
                  {isEn ? (
                    <>
                      Drafts <b>{nf(dirtyCount)}</b>
                    </>
                  ) : (
                    <>
                      待存 <b>{nf(dirtyCount)}</b>
                    </>
                  )}
                </span>
              </>
            }
            actions={
              <>
                <div className="inline-flex items-center rounded-md border border-border/80 bg-muted/40 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPositionViewMode('table')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs cursor-pointer transition-colors ${
                      positionViewMode === 'table'
                        ? 'bg-background text-primary font-semibold shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                    title={t('纯表格视图：AG Grid 高密度矩阵编辑、框选粘贴', 'Table View: High-density AG Grid matrix editing & paste')}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>{t('表格视图', 'Table')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPositionViewMode('card')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs cursor-pointer transition-colors ${
                      positionViewMode === 'card'
                        ? 'bg-background text-primary font-semibold shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                    title={t('卡片视图：按款折叠展开颜色与尺码', 'Card View: Expandable style cards with colors & sizes')}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{t('卡片视图', 'Cards')}</span>
                  </button>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAddModalOpen(true);
                    setNewSpuCode('');
                    setIsSpuDropdownOpen(false);
                    setSpuDropdownFilterMode('all');
                    setNewSpuThai('新品');
                    setNewSpuPh('新品');
                    setNewSpuIdn('新品');
                    setNewSpuMy('新品');
                  }}
                  disabled={readOnly}
                  className="gap-1.5 text-xs cursor-pointer border-dashed border-primary/40 hover:bg-primary/10 text-primary font-medium"
                  title={
                    readOnly
                      ? t('当前角色仅可查看，无法录入定位', 'Read-only role: cannot add style positions')
                      : t('给原本没定位的款或新品款号录入定位', 'Add tiers for unassigned or new-arrival styles')
                  }
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('录入新定位', 'Add Style Tier')}
                </Button>

                <MaintenanceMoreMenu
                  onOpenAuditHistory={() => setAuditDrawerOpen(true)}
                  onExport={() => {
                    void exportStylePositionsToExcel(allSpuGroups).catch((err: unknown) => {
                      const msg = err instanceof Error ? err.message : t('未知错误', 'Unknown error');
                      toast.error(tf('导出失败：{message}', 'Export failed: {message}', { message: msg }));
                    });
                  }}
                  onOpenChangeRecords={() => setConfigChangeDrawerOpen(true)}
                  pendingCount={pendingChangeCount}
                  extraItems={
                    <>
                      {!readOnly && (
                        <DropdownMenuItem
                          onClick={() => setAutoPositionDialogOpen(true)}
                          className="gap-2 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-primary" />
                          <span>{t('新品自动定位同步', 'New-Product Auto-Position')}</span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onClick={() => setGuidelinesModalOpen(true)}
                        className="gap-2 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>{t('规范指南', 'Tier Guidelines')}</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={handleSync0903Standard}
                        className="gap-2 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>{t('载入标准定位', 'Reload Standard Tiers')}</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => fileInputRef.current?.click()}
                        disabled={readOnly}
                        className="gap-2 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>{t('导入 Excel', 'Import Excel')}</span>
                      </DropdownMenuItem>
                      {dirtyCount > 0 && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={handleClearAllDrafts}
                            className="gap-2 text-destructive cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{tf('清空所有草稿 ({count})', 'Clear All Drafts ({count})', { count: nf(dirtyCount) })}</span>
                          </DropdownMenuItem>
                        </>
                      )}
                    </>
                  }
                />

                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={handleImportExcel}
                />
              </>
            }
            onRefresh={() => void loadData()}
            refreshing={loading}
          />
        </div>

        {/* 2. 紧凑统计筛选条 (与顶栏定位筛选器 100% 双向同步) */}
        <div className="sp-stat-strip">
          <button
            type="button"
            onClick={() => {
              setSelectedPositionFilter('all');
              setOnlyDrafts(false);
              setOnlyEliminated(false);
            }}
            className={`sp-stat-pill ${
              selectedPositionFilter === 'all' && !onlyDrafts && !onlyEliminated
                ? 'is-active'
                : ''
            }`}
          >
            <span className="sp-stat-pill-label">{t('总款数', 'Styles')}</span>
            <span className="sp-stat-pill-val">{nf(statistics.totalSpu)}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedPositionFilter('all');
              setOnlyDrafts(false);
              setOnlyEliminated(false);
            }}
            className="sp-stat-pill"
          >
            <span className="sp-stat-pill-label">{t('总款色', 'SKCs')}</span>
            <span className="sp-stat-pill-val">{nf(statistics.totalSkc)}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('T0');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('T0') ? 'is-active' : ''}`}
            title={`T0 (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span className="sp-stat-pill-label">T0</span>
            <span className="sp-stat-pill-val text-amber-600 dark:text-amber-400">
              {nf(statistics.t0Count)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('T1');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('T1') ? 'is-active' : ''}`}
            title={`T1 (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
            <span className="sp-stat-pill-label">T1</span>
            <span className="sp-stat-pill-val text-blue-600 dark:text-blue-400">
              {nf(statistics.t1Count)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('T2');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('T2') ? 'is-active' : ''}`}
            title={`T2 (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="sp-stat-pill-label">T2</span>
            <span className="sp-stat-pill-val text-emerald-600 dark:text-emerald-400">
              {nf(statistics.t2Count)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('新品');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('新品') ? 'is-active' : ''}`}
            title={`${getPositionTierLabel('新品', true, locale)} (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
            <span className="sp-stat-pill-label">{getPositionTierLabel('新品', true, locale)}</span>
            <span className="sp-stat-pill-val text-purple-600 dark:text-purple-400">
              {nf(statistics.newCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('礼品');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('礼品') ? 'is-active' : ''}`}
            title={`${getPositionTierLabel('礼品', true, locale)} (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />
            <span className="sp-stat-pill-label">{getPositionTierLabel('礼品', true, locale)}</span>
            <span className="sp-stat-pill-val text-cyan-600 dark:text-cyan-400">
              {nf(statistics.giftCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('淘汰');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('淘汰') ? 'is-active' : ''}`}
            title={`${getPositionTierLabel('淘汰', false, locale)} (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
            <span className="sp-stat-pill-label">{getPositionTierLabel('淘汰', false, locale)}</span>
            <span className="sp-stat-pill-val text-rose-600 dark:text-rose-400">
              {nf(statistics.eliminatedCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleTogglePositionTierStat('未找到');
            }}
            className={`sp-stat-pill ${selectedPositionTierSet.has('未找到') ? 'is-active' : ''}`}
            title={`${getPositionTierLabel('未找到', false, locale)} (${tc(activeCountryLabel)})`}
          >
            <span className="w-2 h-2 rounded-full bg-muted-foreground/60 shrink-0" />
            <span className="sp-stat-pill-label">{getPositionTierLabel('未找到', false, locale)}</span>
            <span className="sp-stat-pill-val text-muted-foreground font-mono">
              {nf(statistics.unassignedCount)}
            </span>
          </button>
        </div>

        {/* 4. 批量操作工具条 (双层支持：SPU 款式定位 + Color 在售状态) */}
        {selectedKeys.size > 0 && (
          <div className="sp-batch-toolbar">
            <div className="flex items-center gap-3 text-xs flex-wrap">
              <span className="font-bold text-primary">
                {tf('已勾选 {count} 项款色', 'Selected {count} SKC(s)', { count: nf(selectedKeys.size) })}
              </span>
              <span className="text-muted-foreground">|</span>

              {/* 适用站点选择 */}
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground">{t('适用范围:', 'Scope:')}</span>
                <Select value={batchCountry} onValueChange={setBatchCountry}>
                  <SelectTrigger size="xs" className="min-w-[116px] bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    <SelectItem value="all">{t('适用全部五国', 'All 5 Markets')}</SelectItem>
                    <SelectItem value="thailand">{t('仅泰国', 'Thailand Only')}</SelectItem>
                    <SelectItem value="philippines">{t('仅菲律宾', 'Philippines Only')}</SelectItem>
                    <SelectItem value="indonesia">{t('仅印尼', 'Indonesia Only')}</SelectItem>
                    <SelectItem value="malaysia">{t('仅马来', 'Malaysia Only')}</SelectItem>
                    <SelectItem value="vietnam">{t('仅越南', 'Vietnam Only')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* 批量设置色级在售状态 */}
              <div className="flex items-center gap-1.5 border-l pl-3 border-border/70">
                <span className="text-muted-foreground">{t('产品定位:', 'Color Status:')}</span>
                <Select value={batchStatus} onValueChange={(v) => setBatchStatus(v as ColorStatus)}>
                  <SelectTrigger size="xs" className="min-w-[88px] bg-background font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    {COLOR_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {getColorStatusLabel(s, true, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  onClick={handleApplyBatchStatus}
                  disabled={readOnly}
                  className="h-7 text-xs px-2.5 cursor-pointer"
                >
                  {t('应用产品定位', 'Apply Status')}
                </Button>
              </div>

              {/* 批量设置 SPU 款式定位 */}
              <div className="flex items-center gap-1.5 border-l pl-3 border-border/70">
                <span className="text-muted-foreground">{t('款式定位:', 'Style Tier:')}</span>
                <Select value={batchTier} onValueChange={(v) => setBatchTier(v as PositionTier)}>
                  <SelectTrigger size="xs" className="min-w-[88px] bg-background font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    {POSITION_TIERS.filter((tierOpt) => tierOpt !== '未找到').map((tierOpt) => (
                      <SelectItem key={tierOpt} value={tierOpt}>
                        {getPositionTierLabel(tierOpt, false, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleApplyBatchTier}
                  disabled={readOnly}
                  className="h-7 text-xs px-2.5 cursor-pointer"
                >
                  {t('应用款式定位', 'Apply Tier')}
                </Button>
              </div>

              {/* 批量设置商品状态 */}
              <div className="flex items-center gap-1.5 border-l pl-3 border-border/70">
                <span className="text-muted-foreground">{t('商品状态:', 'Product Status:')}</span>
                <Select value={batchProductStatus} onValueChange={setBatchProductStatus}>
                  <SelectTrigger size="xs" className="min-w-[144px] bg-background font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    <SelectItem value="停售">{t('停售', 'Discontinued')}</SelectItem>
                    <SelectItem value="">{t('设为在售 (清除停售)', 'On Sale (Clear Discontinued)')}</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleApplyBatchProductStatus(batchProductStatus || null)}
                  disabled={readOnly}
                  className="h-7 text-xs px-2.5 cursor-pointer"
                >
                  {t('应用商品状态', 'Apply')}
                </Button>
              </div>

              {/* 一键全站淘汰 */}
              <Button
                size="sm"
                variant="destructive"
                onClick={handleBatchEliminateSelected}
                disabled={readOnly}
                className="h-7 text-xs px-2.5 cursor-pointer gap-1"
              >
                <ShieldAlert size={12} />
                {t('一键全站淘汰', 'Obsolete Globally')}
              </Button>
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedKeys(new Set())}
              className="h-7 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {t('取消勾选', 'Clear Selection')}
            </Button>
          </div>
        )}

        {/* 5. Master-Detail SPU 工作台：表格视图 (AG Grid) / 卡片视图 */}
        {positionViewMode === 'table' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <PositionWorkbookGrid
              groups={filteredSpuGroups}
              viewScope={viewScope}
              activeSingleProp={activeSingleProp}
              activeCountryLabel={activeCountryLabel}
              loading={loading}
              readOnly={readOnly}
              selectedKeys={selectedKeys}
              onToggleSelectRow={handleToggleSelectRow}
              onToggleSelectSpu={handleToggleSelectSpu}
              onToggleSelectAll={handleToggleSelectAll}
              isAllSelected={isAllSelected}
              isSomeSelected={isSomeSelected}
              onSpuTierChange={handleSpuTierChange}
              onColorStatusChange={handleColorStatusChange}
              onBatchCellColorUpdates={handleBatchCellColorUpdates}
              onBatchSpuTierUpdates={handleBatchSpuTierUpdates}
              onBatchProductStatusUpdates={handleBatchProductStatusUpdates}
              onSpuCountryColorsBatchStatus={handleSpuCountryColorsBatchStatus}
              onSetRowStatus={handleSetRowStatus}
              onColorProductStatusChange={handleColorProductStatusChange}
              onSpuProductStatusChange={handleSpuProductStatusChange}
              onResetRowDraft={handleResetRowDraft}
              onSpuRevert={handleSpuRevert}
              onOpenSkuModal={handleOpenSkuModal}
              onJumpToSpu={handleJumpToSpuHierarchy}
              onOnlyStyle={applySearchTarget}
              onImagePreview={openImagePreview}
              onImageHover={handleImageMouseEnter}
              onImageHoverMove={handleImageMouseMove}
              onImageHoverEnd={handleImageMouseLeave}
              onOpenContextMenu={handleOpenGridContextMenu}
            />
          </div>
        ) : (
        <div
          className="sp-cards-container"
          ref={containerRef}
        >
          {loading ? (
            <div className="py-16 text-center text-muted-foreground text-xs">
              <div className="flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                {t('正在加载定位数据...', 'Loading position data...')}
              </div>
            </div>
          ) : filteredSpuGroups.length === 0 ? (
            <OperationalEmptyState>
              <div className="flex flex-col items-center justify-center gap-1.5 py-6">
                <span className="text-sm font-semibold text-foreground">
                  {t('未找到符合条件的款色定位记录', 'No matching style/color position records found')}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('请调整上方搜索关键词、品类筛选或指标过滤条件', 'Adjust your search keywords, category filters, or tier filters above')}
                </span>
              </div>
            </OperationalEmptyState>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                position: 'relative',
                width: '100%',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const group = filteredSpuGroups[virtualRow.index];
                if (!group) return null;

                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <SpuPositionCard
                      group={group}
                      isExpanded={expandedSpus.has(group.spu)}
                      selectedColorKeysSig={buildColorKeySignature(group.colors, selectedKeys)}
                      expandedColorKeysSig={buildColorKeySignature(group.colors, expandedColors)}
                      viewScope={viewScope}
                      activeSingleProp={activeSingleProp}
                      activeCountryLabel={activeCountryLabel}
                      readOnly={readOnly}
                      onToggleExpand={toggleSpuExpand}
                      onToggleSelectSpu={handleToggleSelectSpu}
                      onToggleSelectRow={handleToggleSelectRow}
                      onToggleColorExpand={handleToggleColorExpand}
                      onSpuProductStatusChange={handleSpuProductStatusChange}
                      onColorProductStatusChange={handleColorProductStatusChange}
                      onSkuProductStatusChange={handleSkuProductStatusChange}
                      onSpuTierChange={handleSpuTierChange}
                      onColorStatusChange={handleColorStatusChange}
                      onSkuStatusChange={handleSkuStatusChange}
                      onSpuBatchSet={handleSpuBatchSet}
                      onSpuEliminate={handleSpuEliminate}
                      onSpuRevert={handleSpuRevert}
                      onSpuCopyThaiToOthers={handleSpuCopyThaiToOthers}
                      onSpuCountryColorsBatchStatus={handleSpuCountryColorsBatchStatus}
                      onSetRowEliminated={handleSetRowEliminated}
                      onSetSkuEliminated={handleSetSkuEliminated}
                      onResetRowDraft={handleResetRowDraft}
                      onJumpToSpuHierarchy={handleJumpToSpuHierarchy}
                      onJumpToReorderAllocation={handleJumpToReorderAllocation}
                      onOpenContextMenu={openPositionContextMenu}
                      onOpenImagePreview={openImagePreview}
                      onTrackImageHover={trackImageHover}
                      onClearImageHover={clearImageHover}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
        )}

        {/* 6. 底部浮动草稿操作坞 */}
        {!readOnly && dirtyCount > 0 && (
          <DraftDock
            message={
              <>
                {tf('当前有 {count} 项定位修改待提交', '{count} position change(s) pending submission', {
                  count: nf(dirtyCount),
                })}
              </>
            }
            hint={tf('(涉及 {count} 款 SPU)', '(across {count} style(s))', {
              count: nf(affectedDraftSpuCount),
            })}
            discardLabel={t('清空草稿', 'Clear Drafts')}
            onDiscard={handleClearAllDrafts}
            commitLabel={tf('对比并提交 ({count})', 'Review & Submit ({count})', {
              count: nf(dirtyCount),
            })}
            onCommit={() => setDiffDrawerOpen(true)}
          />
        )}

        {/* 7. 修改差异抽屉 */}
        <StylePositionDiffDrawer
          open={diffDrawerOpen}
          onClose={handleCloseDiffDrawer}
          diffs={diffs}
          onConfirmSave={handleConfirmSave}
          onRevertItem={handleResetRowDraft}
          onClearAllDrafts={handleClearAllDrafts}
          saving={saving}
          error={saveError}
          savingRequestId={savingRequestId}
          requiresApproval={!access.canApplyDirectly}
        />

        {/* 8. 审计历史抽屉 */}
        <ConfigAuditDrawer
          open={auditDrawerOpen}
          onClose={() => setAuditDrawerOpen(false)}
          defaultDomain="style-position"
          title={t('款号颜色定位配置变更审计与修改历史', 'Style & Color Position Audit Log')}
          resolveStyleImage={resolveAuditStyleImage}
          resolveSkcCode={resolveAuditSkcCode}
          onPreviewImage={openImagePreview}
          onImageHover={trackImageHover}
          onImageHoverEnd={clearImageHover}
        />

        {/* 8.5 新品自动定位同步弹窗 */}
        <NewProductAutoPositionDialog
          open={autoPositionDialogOpen}
          onClose={() => setAutoPositionDialogOpen(false)}
          canExecute={access.canApplyDirectly}
          onSynced={() => void loadData()}
        />

        {/* 9. 规范指南弹窗 */}
        <TierGuidelinesModal
          open={guidelinesModalOpen}
          onClose={() => setGuidelinesModalOpen(false)}
        />

        {/* 10. 图片 Lightbox 放大预览 Modal */}
        
        {/* 录入新定位款号弹窗 */}
        {addModalOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="glass-modal-backdrop fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
              onClick={handleCloseAddModal}
            >
              <div
                className="glass-modal-panel w-full max-w-2xl bg-card border border-border/80 shadow-2xl rounded-2xl p-6 space-y-5 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
              <div className="glass-modal-header flex items-center justify-between border-b pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold">
                    <Plus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground">
                      {t('录入款号定位配置', 'Add Style Tier Configuration')}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t('为原本未定位的款号或新品补充维护各站点款式定位', 'Configure market style tiers for unassigned or new-arrival styles')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCloseAddModal}
                  className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title={t('关闭', 'Close')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-4 text-xs">
                {/* 1. 款号输入选择框 (支持输入搜索、下拉选择、清空与展开) */}
                <div className="relative" ref={spuDropdownRef}>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      {t('款号 (SPU)', 'Style (SPU)')} <span className="text-destructive">*</span>
                    </label>
                    <span className="text-xs text-muted-foreground">
                      {t('支持输入搜索已有款，或直接输入新货号录入', 'Search an existing style or enter a new SPU directly')}
                    </span>
                  </div>
                  <div className="relative">
                    <Input
                      value={newSpuCode}
                      onChange={(e) => {
                        setNewSpuCode(e.target.value);
                        setIsSpuDropdownOpen(true);
                      }}
                      onFocus={() => setIsSpuDropdownOpen(true)}
                      placeholder={t('搜索或选择货盘款号，也可输入新品款号...', 'Search or select SPU, or enter a new style...')}
                      className="h-10 pr-20 text-sm font-mono bg-background rounded-lg shadow-2xs"
                      autoFocus
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 text-muted-foreground">
                      {newSpuCode && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewSpuCode('');
                            setIsSpuDropdownOpen(true);
                          }}
                          className="hover:text-foreground cursor-pointer p-1.5 rounded-md hover:bg-muted transition-colors"
                          title={t('清空', 'Clear')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsSpuDropdownOpen((prev) => !prev)}
                        className="hover:text-foreground cursor-pointer p-1.5 rounded-md hover:bg-muted transition-colors"
                        title={isSpuDropdownOpen ? t('收起候选列表', 'Collapse candidates') : t('展开候选列表', 'Expand candidates')}
                      >
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-150 ${
                            isSpuDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* 下拉浮层面板 */}
                  {isSpuDropdownOpen && (
                    <div className="glass-modal-nested-popover absolute left-0 right-0 top-full mt-1.5 z-50 frosted-popover text-popover-foreground border border-border shadow-2xl rounded-xl overflow-hidden animate-in fade-in-50 zoom-in-95">
                      <div className="px-3 py-2 bg-muted/40 border-b border-border flex items-center justify-between text-xs">
                        <span className="text-muted-foreground font-medium">
                          {tf('候选款号 ({count})', 'Candidates ({count})', { count: nf(filteredSpuOptions.length) })}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSpuDropdownFilterMode('all')}
                            className={`px-2 py-0.5 rounded text-xs cursor-pointer transition-colors ${
                              spuDropdownFilterMode === 'all'
                                ? 'bg-primary text-primary-foreground font-medium shadow-2xs'
                                : 'text-muted-foreground hover:bg-muted'
                            }`}
                          >
                            {tf('全部 ({count})', 'All ({count})', { count: nf(availableSpuOptions.length) })}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpuDropdownFilterMode('unassigned')}
                            className={`px-2 py-0.5 rounded text-xs cursor-pointer transition-colors ${
                              spuDropdownFilterMode === 'unassigned'
                                ? 'bg-primary text-primary-foreground font-medium shadow-2xs'
                                : 'text-muted-foreground hover:bg-muted'
                            }`}
                          >
                            {tf('未定位 ({count})', 'Unassigned ({count})', { count: nf(unassignedSpuCount) })}
                          </button>
                        </div>
                      </div>

                      <div className="max-h-72 overflow-y-auto divide-y divide-border/40">
                        {filteredSpuOptions.length > 0 ? (
                          filteredSpuOptions.map((opt) => {
                            const isSelected =
                              newSpuCode.trim().toUpperCase() === opt.spu.toUpperCase();
                            return (
                              <div
                                key={opt.spu}
                                onClick={() => handleSelectSpuOption(opt)}
                                className={`px-3 py-2.5 flex items-center gap-3 hover:bg-muted/60 cursor-pointer transition-colors ${
                                  isSelected ? 'bg-primary/10' : ''
                                }`}
                              >
                                <div className="w-10 h-10 rounded-lg bg-muted/40 overflow-hidden shrink-0 flex items-center justify-center border border-border/50 text-[10px] text-muted-foreground font-mono">
                                  {opt.image ? (
                                    <SpuCardImage
                                      src={opt.image}
                                      alt={opt.spu}
                                      size="thumb"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <span>{t('款', 'SPU')}</span>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-foreground text-sm">
                                      {opt.spu}
                                    </span>
                                    {opt.isUnassigned ? (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-semibold shrink-0">
                                        {t('未定位', 'Unassigned')}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium shrink-0">
                                        {t('已配置', 'Configured')}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground truncate mt-1">
                                    <span>{td(opt.leafCategory || opt.category)}</span>
                                    <span>·</span>
                                    <span>{td(opt.gender)}</span>
                                    {opt.sales7d > 0 && (
                                      <>
                                        <span>·</span>
                                        <span>{tf('7日销 {count}', '7D Sales {count}', { count: nf(opt.sales7d) })}</span>
                                      </>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-4 h-4 text-primary shrink-0" />
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div className="p-4 text-center text-xs text-muted-foreground space-y-2">
                            <div>{t('未在货盘中检索到匹配款号', 'No matching style found in catalog')}</div>
                            {newSpuCode.trim() && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-8 text-xs cursor-pointer"
                                onClick={() => setIsSpuDropdownOpen(false)}
                              >
                                {tf('直接录入新品款号【{spu}】', 'Add New Style [{spu}] Directly', {
                                  spu: newSpuCode.trim(),
                                })}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. 品类与性别自动识别回显（无需手动填写，满足“品类和性别不应填”要求） */}
                {matchedSpuOption ? (
                  <div className="p-3.5 rounded-xl border border-border/80 bg-muted/20 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{t('货盘属性自动识别', 'Auto-Matched Catalog Info')}</span>
                        <span className="px-2 py-0.5 rounded-sm text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          {t('已关联货盘', 'Catalog Linked')}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {t('款号：', 'SPU: ')}<span className="font-mono font-bold text-foreground">{matchedSpuOption.spu}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      <div className="px-2.5 py-1.5 rounded-lg bg-card border border-border/50 flex flex-col">
                        <span className="text-[10px] text-muted-foreground">{t('品类', 'Category')}</span>
                        <span className="font-medium text-xs text-foreground truncate" title={td(matchedSpuOption.leafCategory || matchedSpuOption.category)}>
                          {td(matchedSpuOption.leafCategory || matchedSpuOption.category || '未分类')}
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-card border border-border/50 flex flex-col">
                        <span className="text-[10px] text-muted-foreground">{t('适用性别', 'Gender')}</span>
                        <span className="font-medium text-xs text-foreground">
                          {td(matchedSpuOption.gender || '通用')}
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-card border border-border/50 flex flex-col">
                        <span className="text-[10px] text-muted-foreground">{t('7日销 / 30日销', '7D / 30D Sales')}</span>
                        <span className="font-medium text-xs text-foreground">
                          {nf(matchedSpuOption.sales7d)} / {nf(matchedSpuOption.sales30d)} {t('件', 'prs')}
                        </span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-card border border-border/50 flex flex-col">
                        <span className="text-[10px] text-muted-foreground">{t('可用库存', 'Avail. Stock')}</span>
                        <span className="font-medium text-xs text-foreground">
                          {nf(matchedSpuOption.availableStock)} {t('件', 'prs')}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : newSpuCode.trim() ? (
                  <div className="p-3.5 rounded-xl border border-dashed border-sky-500/40 bg-sky-500/5 space-y-1.5 text-muted-foreground">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{t('新品款号识别', 'New Style Detected')}</span>
                        <span className="px-2 py-0.5 rounded-sm text-[10px] font-semibold bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                          {t('货盘未关联（新录入）', 'Not in Catalog (Manual Entry)')}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {t('待录入：', 'SPU: ')}<span className="font-bold text-foreground">{newSpuCode.trim()}</span>
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {t(
                        '该款号当前货盘暂无记录，系统将作为新品款式定位录入，品类默认标记为未分类，无需手动填写品类与性别。',
                        'No catalog record found for this SPU. It will be added as a new style with category Unclassified; no manual category/gender input is required.',
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl border border-dashed border-border/70 bg-muted/10 text-center text-xs text-muted-foreground">
                    {t(
                      '请在上方输入或选择款号，系统将自动关联品类与性别，无需手动填写',
                      'Enter or select an SPU above; category and gender will be linked automatically.',
                    )}
                  </div>
                )}

                {/* 3. 各站点初始款式定位等级 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-foreground block">
                        {t('各站点初始款式定位等级', 'Initial Market Style Tiers')}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {t('默认选中新品，也可针对单个国家自定义或一键同步', 'Defaults to New Arrival; customize per market or apply to all')}
                      </span>
                    </div>

                    {/* 快捷一键设置全站定位按钮组 */}
                    <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border/60">
                      <span className="text-[10px] text-muted-foreground px-1.5 font-medium">
                        {t('一键设置:', 'Apply All:')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSetAllNewSpuTier('新品')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                          newSpuThai === '新品' && newSpuPh === '新品' && newSpuIdn === '新品' && newSpuMy === '新品' && newSpuVn === '新品'
                            ? 'bg-purple-600 text-white shadow-2xs'
                            : 'bg-card hover:bg-muted text-foreground border border-border/40'
                        }`}
                        title={t('将全部站点定位设为新品', 'Set all markets to New Arrival')}
                      >
                        {getPositionTierLabel('新品', true, locale)}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllNewSpuTier('T0')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                          newSpuThai === 'T0' && newSpuPh === 'T0' && newSpuIdn === 'T0' && newSpuMy === 'T0' && newSpuVn === 'T0'
                            ? 'bg-amber-600 text-white shadow-2xs'
                            : 'bg-card hover:bg-muted text-foreground border border-border/40'
                        }`}
                        title={t('将全部站点定位设为T0', 'Set all markets to T0')}
                      >
                        T0
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllNewSpuTier('T1')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                          newSpuThai === 'T1' && newSpuPh === 'T1' && newSpuIdn === 'T1' && newSpuMy === 'T1' && newSpuVn === 'T1'
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'bg-card hover:bg-muted text-foreground border border-border/40'
                        }`}
                        title={t('将全部站点定位设为T1', 'Set all markets to T1')}
                      >
                        T1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllNewSpuTier('T2')}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                          newSpuThai === 'T2' && newSpuPh === 'T2' && newSpuIdn === 'T2' && newSpuMy === 'T2' && newSpuVn === 'T2'
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'bg-card hover:bg-muted text-foreground border border-border/40'
                        }`}
                        title={t('将全部站点定位设为T2', 'Set all markets to T2')}
                      >
                        T2
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="p-3 rounded-xl border border-border/80 bg-card/80 hover:border-border transition-colors flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground">
                            TH
                          </span>
                          {t('泰国', 'Thailand')}
                        </span>
                      </div>
                      <PositionTierSelector
                        value={newSpuThai}
                        onChange={setNewSpuThai}
                        countryName="泰国"
                        hideNotFound
                        className="w-full justify-between h-8.5 text-xs bg-background shadow-2xs"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-border/80 bg-card/80 hover:border-border transition-colors flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground">
                            PH
                          </span>
                          {t('菲律宾', 'Philippines')}
                        </span>
                      </div>
                      <PositionTierSelector
                        value={newSpuPh}
                        onChange={setNewSpuPh}
                        countryName="菲律宾"
                        hideNotFound
                        className="w-full justify-between h-8.5 text-xs bg-background shadow-2xs"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-border/80 bg-card/80 hover:border-border transition-colors flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground">
                            ID
                          </span>
                          {t('印尼', 'Indonesia')}
                        </span>
                      </div>
                      <PositionTierSelector
                        value={newSpuIdn}
                        onChange={setNewSpuIdn}
                        countryName="印尼"
                        hideNotFound
                        className="w-full justify-between h-8.5 text-xs bg-background shadow-2xs"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-border/80 bg-card/80 hover:border-border transition-colors flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground">
                            MY
                          </span>
                          {t('马来', 'Malaysia')}
                        </span>
                      </div>
                      <PositionTierSelector
                        value={newSpuMy}
                        onChange={setNewSpuMy}
                        countryName="马来"
                        hideNotFound
                        className="w-full justify-between h-8.5 text-xs bg-background shadow-2xs"
                      />
                    </div>

                    <div className="p-3 rounded-xl border border-border/80 bg-card/80 hover:border-border transition-colors flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground">
                            VN
                          </span>
                          {t('越南', 'Vietnam')}
                        </span>
                      </div>
                      <PositionTierSelector
                        value={newSpuVn}
                        onChange={setNewSpuVn}
                        countryName="越南"
                        hideNotFound
                        className="w-full justify-between h-8.5 text-xs bg-background shadow-2xs"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
                <Button
                  variant="outline"
                  onClick={handleCloseAddModal}
                  className="h-9 px-4 text-xs font-medium cursor-pointer"
                >
                  {t('取消', 'Cancel')}
                </Button>
                <Button
                  onClick={handleAddNewSpu}
                  className="h-9 px-5 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm cursor-pointer"
                >
                  {t('确认录入草稿', 'Add to Drafts')}
                </Button>
              </div>
            </div>
          </div>,
            document.body,
          )}

        {/* 表格视图点击 N码 打开的轻量 SKU 尺码细分维护弹窗 */}
        {skuModalContext &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="glass-modal-backdrop fixed inset-0 z-[1200] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setSkuModalTarget(null)}
            >
              <div
                className="glass-modal-panel w-full max-w-[1180px] max-h-[82vh] bg-card border border-border rounded-lg shadow-xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="glass-modal-header flex items-center justify-between px-4 py-3 border-b bg-muted/30">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-sm text-foreground">
                    {skuModalContext.group.spu}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-muted font-medium">
                    {skuModalContext.colorRow.color}
                  </span>
                  <span className="text-muted-foreground">
                    {tf('尺码细分维护 · 共 {count} 个尺码', 'Size Maintenance · {count} size(s)', {
                      count: nf(skuModalContext.colorRow.skus.length),
                    })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSkuModalTarget(null)}
                  className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={t('关闭尺码细分弹窗', 'Close size maintenance dialog')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-auto p-3">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-muted/30 border-b text-[11px] text-muted-foreground">
                      <th className="py-1.5 px-2.5 text-left font-medium whitespace-nowrap">{t('SKU 编码', 'SKU Code')}</th>
                      <th className="py-1.5 px-2.5 text-center font-medium whitespace-nowrap">{t('尺码', 'Size')}</th>
                      <th className="py-1.5 px-2 text-right font-medium font-mono whitespace-nowrap">7d / 30d / 90d</th>
                      <th className="py-1.5 px-2 text-right font-medium whitespace-nowrap">{t('可用库存', 'Avail. Stock')}</th>
                      <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('商品状态', 'Product Status')}</th>
                      {viewScope === 'summary' ? (
                        <>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('泰国', 'TH')}</th>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('菲律宾', 'PH')}</th>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('印尼', 'ID')}</th>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('马来', 'MY')}</th>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('越南', 'VN')}</th>
                        </>
                      ) : (
                        <>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{tc(activeCountryLabel)}</th>
                          <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('其他国参考', 'Other Markets')}</th>
                        </>
                      )}
                      <th className="py-1.5 px-2 text-center font-medium whitespace-nowrap">{t('操作', 'Actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {skuModalContext.colorRow.skus.map((skuItem) => (
                      <tr
                        key={skuItem.key}
                        className={skuItem.isDraft ? 'bg-amber-500/5' : 'hover:bg-muted/20'}
                      >
                        <td className="py-1.5 px-2.5 font-mono text-[11px] font-medium whitespace-nowrap">
                          {skuItem.sku}
                        </td>
                        <td className="py-1.5 px-2.5 text-center font-mono font-semibold whitespace-nowrap">
                          {td(skuItem.size)}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <span className="grid grid-cols-3 gap-1.5 min-w-[116px] text-right tabular-nums">
                            <span>{nf(skuItem.sales7d)}</span>
                            <strong className="text-foreground">{nf(skuItem.sales30d)}</strong>
                            <span>{nf(skuItem.sales90d)}</span>
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {nf(skuItem.availableStock)}
                        </td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          <ProductStatusSelector
                            value={skuItem.productStatus}
                            originalValue={skuItem.savedProductStatus}
                            isDraft={skuItem.isProductStatusDraft}
                            onChange={(st) => handleSkuProductStatusChange(skuItem.sku, st)}
                            titlePrefix={t('SKU商品状态', 'SKU Product Status')}
                            disabled={readOnly}
                            mini
                          />
                        </td>
                        {viewScope === 'summary' ? (
                          (['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam'] as const).map(
                            (cKey) => (
                              <td key={cKey} className="py-1.5 px-1.5 text-center whitespace-nowrap">
                                <ColorStatusSelector
                                  value={skuItem[`${cKey}Status`]}
                                  originalValue={skuItem.savedStatuses[cKey]}
                                  isDraft={skuItem.skuDraftCountries.includes(cKey)}
                                  onChange={(status) =>
                                    handleSkuStatusChange(
                                      skuItem.spu,
                                      skuItem.color,
                                      skuItem.sku,
                                      cKey,
                                      status,
                                    )
                                  }
                                  disabled={readOnly}
                                  mini
                                />
                              </td>
                            ),
                          )
                        ) : (
                          <>
                            <td className="py-1.5 px-2 text-center whitespace-nowrap">
                              {activeSingleProp && (
                                <ColorStatusSelector
                                  value={skuItem[`${activeSingleProp}Status`]}
                                  originalValue={skuItem.savedStatuses[activeSingleProp]}
                                  isDraft={skuItem.skuDraftCountries.includes(activeSingleProp)}
                                  onChange={(status) =>
                                    handleSkuStatusChange(
                                      skuItem.spu,
                                      skuItem.color,
                                      skuItem.sku,
                                      activeSingleProp,
                                      status,
                                    )
                                  }
                                  disabled={readOnly}
                                />
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-center text-[10px] font-mono text-muted-foreground whitespace-nowrap">
                              {(['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam'] as const)
                                .filter((c) => c !== activeSingleProp)
                                .map((otherC) => {
                                  const code =
                                    otherC === 'thailand'
                                      ? 'TH'
                                      : otherC === 'philippines'
                                        ? 'PH'
                                        : otherC === 'indonesia'
                                          ? 'ID'
                                          : otherC === 'malaysia'
                                            ? 'MY'
                                            : 'VN';
                                  return `${code}:${getColorStatusLabel(skuItem[`${otherC}Status`], true, locale)}`;
                                })
                                .join(' · ')}
                            </td>
                          </>
                        )}
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => handleSetSkuStatus(skuItem, '保留')}
                              className="px-1.5 py-0.5 rounded text-[10px] text-emerald-600 hover:bg-emerald-500/10 cursor-pointer disabled:opacity-40"
                            >
                              {t('全站保留', 'Keep All')}
                            </button>
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => handleSetSkuStatus(skuItem, '淘汰')}
                              className="px-1.5 py-0.5 rounded text-[10px] text-destructive hover:bg-rose-500/10 cursor-pointer disabled:opacity-40"
                            >
                              {t('全站淘汰', 'Obs. All')}
                            </button>
                            {skuItem.isDraft && (
                              <button
                                type="button"
                                onClick={() => handleResetRowDraft(skuItem.sku)}
                                className="px-1.5 py-0.5 rounded text-[10px] text-amber-600 hover:bg-amber-500/10 cursor-pointer"
                              >
                                {t('撤销', 'Revert')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>,
            document.body,
          )}

        <ImagePreviewModal
          image={activeImage}
          onClose={closeImagePreview}
        />
        <ImageHoverPreviewCard image={hoveredImage} />

        <MaintenanceContextMenu
          target={contextMenuTarget}
          onClose={() => setContextMenuTarget(null)}
          currentPage="styleColorPositionConfig"
        />
      </div>
    );
  },
);

StyleColorPositionConfigPage.displayName = 'StyleColorPositionConfigPage';
export default StyleColorPositionConfigPage;
