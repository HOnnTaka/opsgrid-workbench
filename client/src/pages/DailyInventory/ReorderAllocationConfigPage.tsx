import React, {
  memo,
  useState,
  useMemo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useTransition,
  useDeferredValue,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Percent,
  PackageSearch,
  Sparkles,
  Layers,
  Loader2,
  ExternalLink,
  Table2,
  LayoutGrid,
  Check,
  AlertTriangle,
  BellRing,
  Settings2,
  SlidersHorizontal,
  RotateCcw,
  ChevronRight,
  CheckCircle2,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { toast } from 'sonner';
import { tStatic, useLocale } from '@/i18n';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  type DecisionCountryName,
  type ProductPositionTier,
  type SpuAllocationGroup,
  type SkuAllocationOverrideItem,
  type DecisionRowV2,
  SUMMARY_ALLOCATION_COUNTRIES,
  normalizeProductPositionTier,
  normalizeSkuPositionStatus,
} from '@shared/daily-inventory-v2';
import type { SizeCurveTemplate } from '@shared/color-size-allocation';
import {
  formatDisplayStyleCode,
  matchesColorSearchQuery,
} from '@shared/style-code-format';
import {
  calculateSpuColorMetrics,
  getColorRatioDivergenceThreshold,
} from '@shared/daily-inventory-semantics';
import type { Item, Config, CountryScope } from './types';
import {
  ALLOCATION_COUNTRIES,
  COUNTRY_NAME_TO_SCOPE,
  SCOPE_TO_COUNTRY_NAME,
  buildSpuAllocationGroups,
  getCountryDrafts,
  saveCountryDrafts,
  clearCountryDrafts,
  calculateAllocationDiffs,
  persistColorRatioOverrides,
  prepareColorRatioUpdates,
  applyColorLevelRatio,
  applyColorRatioTargets,
  autoBalanceSpuGroup,
  useColorReviewRule,
  inferCategoryFromSpuOrSizes,
  type AllocationDraftValue,
  type MaintainedColorRatio,
} from './allocation-config-service';
import { submitInventoryConfigChange } from './config-change-service';
import { saveMaintenanceBatch } from './maintenance-batch-service';
import {
  ALLOCATION_POSITION_COLOR_DRAFT_KEY,
  ALLOCATION_POSITION_SPU_DRAFT_KEY,
  clearSubmittedDraftValues,
  readPositionDraftSnapshot,
  writePositionDraftSnapshot,
} from './maintenance-draft-state';
import {
  captureSupersededPositionPageDrafts,
  clearCapturedPositionPageDrafts,
  clearSupersededTargetAndAllocationPositionDrafts,
  type CrossPagePositionChange,
} from './position-cross-page-drafts';
import { buildMaintenanceAllocationOverrides } from './maintenance-allocation-read';
import { useAllocationMaintenanceData } from './use-allocation-maintenance-data';
import { captureAllocationDraftBaselines, clearSubmittedAllocationDrafts, type AllocationCountryDrafts } from './allocation-draft-state';
import { buildAllocationProductStatusResolver, buildRetainedAllocationSkusByCountry, filterAllocationMaintenanceItems, visibleAllocationSkus, type AllocationMaintenanceData } from './allocation-maintenance-data';
import { DEFAULT_GLOBAL_FILTER_STATE, type GlobalFilterState } from '@/components/business-ui/GlobalFilterPopover';
import { OfflineState, PageChunkLoadingState } from './DailyInventoryStates';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ALLOCATION_SAVED_MESSAGE } from '@shared/maintenance-batch';
import { useInventoryAccess } from '@/hooks/use-inventory-access';
import { useAppBuildReloadGuard } from '@/hooks/use-app-build-update';
import { ConfigChangePanel } from '@/components/business-ui/config-change-panel';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import ConfigAuditDrawer, { type EnrichedConfigAuditLogEntry } from './ConfigAuditDrawer';
import { NewProductAutoPositionDialog } from './NewProductAutoPositionDialog';
import {
  buildStyleColorSkcIndexFromItems,
  buildStylePositionMapFromRows,
  buildStyleImageIndexFromItems,
  COUNTRY_PROP_MAP,
  normalizeColorStatus,
  normalizePositionTier,
  resolveStyleImageFromIndex,
  resolveStyleSkcFromIndex,
  type ColorStatus,
  type PositionTier,
} from './style-position-service';
import type { StyleColorLocationUpdateItem } from '@shared/api.interface';
import SkuDecisionDetail from '../../components/business-ui/SkuDecisionDetail';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import {
  getAllocationBalanceLabel, aggregateColorAllocationDiffs, buildMaintainedColorDraftKey,
  createMaintainedSizeCurveMatcher, getAllocationBalanceStatus,
  keepStyleRowsTogether, normalizeAllocationSize, normalizeMaintainedSizeWeights as normalizeSizeWeights,
  parseColorRatioInput, reconcileMaintainedColorGroupBalance, resolveColorRatioCellInitialText,
  resolveDisplayedColorRatio, resolveMaintainedColorPlaceholder, resolveSummaryDivergentSpus,
  resolveSummaryUnbalancedSpus,
} from './allocation-maintenance';
import {
  formatAllocationRatioDisplay,
  resolveBaseColorStatusFromSkus,
} from './allocation-workbook-helpers';
import ImagePreviewModal, {
  useImagePreview,
  ImageHoverPreviewCard,
  useImageHoverPreview,
} from './ImagePreviewModal';
import { ColorRatioThresholdDialog } from './ColorRatioThresholdDialog';
import { handleKeepAliveFocus, useSkuFocus } from './SkuFocusContext';
import {
  SortFilterPopover,
  AllocationStatusFilterPopover,
  MoreFilterPopover,
} from '../../components/business-ui/SpuFilterPopovers';
import type { SortOrder } from '../../components/business-ui/SpuFilterPopovers/types';
import { MaintenanceToolbar, MaintenanceMoreMenu } from './MaintenanceToolbar';
import { OperationalEmptyState } from '../../components/business-ui/OperationalPage';
import { SpuAllocationVisualCard } from './SpuAllocationVisualCard';
import { SizeCurveDrawer } from './SizeCurveDrawer';
import { AllocationDiffDrawer, type AllocationPositionDiffItem } from './AllocationDiffDrawer';
import { DraftDock } from './DraftDock';
import { exportReorderAllocationExcel } from './inventory-excel-export-service';
import {
  MaintenanceContextMenu,
  type MaintenanceContextMenuAction,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import './config-placeholder-page.css';
import { SpuCardImage } from './SpuCardImage';
import {
  AllocationWorkbookGrid,
  type AllocationSingleColorRow,
  type AllocationSummaryColorRow,
  type AllocationWorkbookGridHandle,
} from './AllocationWorkbookGrid';

const SUMMARY_TABLE_COUNTRIES = SUMMARY_ALLOCATION_COUNTRIES;
const EMPTY_SUMMARY_ALLOCATION_ROWS: AllocationSummaryColorRow[] = [];
const EMPTY_SINGLE_ALLOCATION_ROWS: AllocationSingleColorRow[] = [];

// 比例维护不使用工艺筛选：给 MoreFilterPopover 传稳定引用，避免每次渲染重置其内部状态
const EMPTY_FILTER_LIST: string[] = [];
const noopFilterChange = () => {};

function extractSpuCodeFromFocus(focusedSku: Item | null | undefined): string {
  if (!focusedSku) return '';
  const appSpu: string = String(focusedSku.cells.appSpu || '').trim();
  if (appSpu) return appSpu;
  const rawSpu = String(
    focusedSku.cells.spuCode ||
      focusedSku.cells.spu ||
      focusedSku.id ||
      '',
  ).trim();
  return rawSpu.includes('-') ? rawSpu.split('-')[0] : rawSpu;
}

interface ColorRatioTableCellProps {
  initialRatio: number | null | undefined;
  hasDraft: boolean;
  readOnly: boolean;
  /** 底表为“未确认”：无草稿时留空，输入 0 也算显式确认（ADR-0007）。 */
  unconfirmed?: boolean;
  onCommit: (ratio: number, nextFocus: EventTarget | null) => void;
}

type AllocationEditView = 'card' | 'table' | 'summary';

interface AllocationRatioFocusTarget {
  key: string;
  column: string;
  input: HTMLInputElement;
}

interface AllocationEditAnchor {
  key: string;
  index: number;
  view: AllocationEditView;
  scope: CountryScope;
  country: DecisionCountryName;
  previousDrafts: AllocationCountryDrafts[string] | undefined;
  nextCell?: AllocationRatioFocusTarget;
}

function getAllocationEditRow(container: HTMLElement, key: string): HTMLElement | undefined {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-allocation-edit-key]'))
    .find((row) => row.dataset.allocationEditKey === key);
}

export function buildAllocationPositionLocationUpdates(
  diffs: ReadonlyArray<AllocationPositionDiffItem>,
  remark?: string,
): StyleColorLocationUpdateItem[] {
  const spuGrouped = new Map<string, StyleColorLocationUpdateItem>();
  const colorGrouped = new Map<string, StyleColorLocationUpdateItem>();

  for (const diff of diffs) {
    const prop = COUNTRY_PROP_MAP[diff.country];
    if (!prop) continue;
    const spu = diff.spu.trim();
    const spuUpper = spu.toUpperCase();
    if (diff.kind === 'spu') {
      let entry = spuGrouped.get(spuUpper);
      if (!entry) {
        entry = {
          spu,
          color: null,
          type: 'spu',
          oldPositions: {},
          remark: remark?.trim() || tStatic('比例维护页修改款式定位', 'Update style positioning in Allocation Maintenance'),
        };
        spuGrouped.set(spuUpper, entry);
      }
      const spuField = `${prop}Spu` as const;
      entry[spuField] = diff.newValue;
      entry.oldPositions![spuField] = diff.oldValue === '未找到' ? '-' : diff.oldValue;
    } else {
      const color = (diff.color || '').trim();
      if (!color) continue;
      const key = `${spuUpper}|${color}`;
      let entry = colorGrouped.get(key);
      if (!entry) {
        entry = {
          spu,
          color,
          type: 'color',
          oldPositions: {},
          remark: remark?.trim() || tStatic('比例维护页修改颜色定位', 'Update color positioning in Allocation Maintenance'),
        };
        colorGrouped.set(key, entry);
      }
      const skuField = `${prop}Sku` as const;
      entry[skuField] = diff.newValue;
      entry.oldPositions![skuField] = diff.oldValue;
    }
  }

  return [...spuGrouped.values(), ...colorGrouped.values()];
}

function getAllocationRatioFocusTarget(container: HTMLElement, target: EventTarget | null | undefined): AllocationRatioFocusTarget | undefined {
  if (!(target instanceof HTMLInputElement) || !container.contains(target)) return undefined;
  const key = target.closest<HTMLElement>('[data-allocation-edit-key]')?.dataset.allocationEditKey;
  const column = target.closest<HTMLElement>('[data-allocation-column]')?.dataset.allocationColumn;
  if (key && column !== undefined) return { key, column, input: target };
}

function focusAllocationRatioCell(row: HTMLElement, column: string) {
  const input = Array.from(row.querySelectorAll<HTMLElement>('[data-allocation-column]'))
    .find((cell) => cell.dataset.allocationColumn === column)
    ?.querySelector<HTMLInputElement>('input');
  if (input && document.activeElement !== input) input.focus({ preventScroll: true });
}

function canRestoreAllocationRatioFocus(target: AllocationRatioFocusTarget) {
  // React 移动或卸载原行时，浏览器可能将焦点退回 body。不要抢其他控件的焦点。
  return document.activeElement === target.input || document.activeElement === document.body;
}

function centerAllocationRow(container: HTMLDivElement, row: HTMLElement, behavior: ScrollBehavior) {
  const containerRect = container.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  const top = rowRect.top - containerRect.top + container.scrollTop;
  container.scrollTo({ top: Math.max(0, top - (container.clientHeight - rowRect.height) / 2), behavior });
}

interface SummarySkuDetailTarget {
  skuCode: string;
  spuCode: string;
  color: string;
  size: string;
  category: string;
  image?: string;
}

const groupSkusByColor = (skus: ReadonlyArray<SkuAllocationOverrideItem>) => {
  const colorMap = new Map<string, SkuAllocationOverrideItem[]>();
  for (const sku of skus) {
    const color = sku.color || '默认色';
    if (!colorMap.has(color)) colorMap.set(color, []);
    colorMap.get(color)!.push(sku);
  }
  return Array.from(colorMap.entries()).map(([colorName, colorSkus]) => ({
    colorName,
    skus: colorSkus,
  }));
};

const isPositionObsolete = (pos?: string | null): boolean => {
  if (!pos) return false;
  const s = String(pos).trim();
  return (
    s === '不返单' ||
    normalizeProductPositionTier(s) === '淘汰' ||
    normalizeSkuPositionStatus(s) === '淘汰'
  );
};

const ColorRatioTableCell: React.FC<ColorRatioTableCellProps> = ({
  initialRatio,
  hasDraft,
  readOnly,
  unconfirmed = false,
  onCommit,
}) => {
  const { t } = useLocale();
  const showUnconfirmedBlank = unconfirmed && !hasDraft;
  const initialText = resolveColorRatioCellInitialText(initialRatio, unconfirmed, hasDraft);

  // 仅在本次编辑中保留输入文本；退出编辑后直接使用最新草稿/确认值。
  const [editingText, setEditingText] = useState<string | null>(null);

  if (readOnly) {
    return (
      <span className="font-mono font-semibold text-foreground text-xs">
        {initialText === '' ? '-' : `${initialText}%`}
      </span>
    );
  }

  return (
    <div className="flex items-center justify-center gap-0.5 w-full">
      <Input
        aria-label={t('颜色确认比例', 'Confirmed color ratio')}
        inputMode="decimal"
        value={editingText ?? initialText}
        placeholder={showUnconfirmedBlank ? t('未确认', 'Unconfirmed') : '-'}
        onChange={(e) => setEditingText(e.currentTarget.value)}
        onBlur={(e) => {
          const text = e.currentTarget.value.trim();
          setEditingText(null);
          if (!text) return;
          const ratio = parseColorRatioInput(text);
          if (ratio === null) {
            toast.error(t('请输入 0 到 100 之间的有效比例', 'Please enter a valid ratio between 0 and 100'));
            return;
          }
          // 等值的写法不重算草稿；未确认的空值与显式 0 始终不同。
          if (ratio !== parseColorRatioInput(initialText)) onCommit(ratio, e.relatedTarget);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        className={`h-6 w-14 text-xs px-1 py-0 font-mono text-right ${
          hasDraft ? 'border-primary bg-primary/10' : ''
        }`}
      />
      <span className="text-[10px] text-muted-foreground shrink-0">%</span>
      {hasDraft && (
        <span
          className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
          title={t('有待提交生效的草稿修改', 'Pending draft changes to submit')}
        />
      )}
    </div>
  );
};

interface ReorderAllocationConfigPageProps {
  items?: Item[];
  configs?: Config[];
  isActive?: boolean;
  countryScope?: CountryScope;
  decisionRowsByLegacyId?:
    | ReadonlyMap<string, DecisionRowV2>
    | Map<string, DecisionRowV2>
    | Record<string, DecisionRowV2>;
  globalFilter?: GlobalFilterState;
}

export const ReorderAllocationConfigPage: React.FC<ReorderAllocationConfigPageProps> =
  memo(({ globalFilter = DEFAULT_GLOBAL_FILTER_STATE, ...props }) => {
    const { t, tf, td } = useLocale();
    const { data, error, loading, reload, acceptSavedColors } = useAllocationMaintenanceData(props.isActive ?? true);
    const { items, countryScope = 'thai' } = props;
    const positions = data?.positions;
    const resolveProductStatus = useMemo(
      () => positions && buildAllocationProductStatusResolver(positions),
      [positions],
    );
    const maintenanceItems = useMemo(
      () => resolveProductStatus && filterAllocationMaintenanceItems(items, resolveProductStatus, globalFilter, countryScope),
      [items, resolveProductStatus, globalFilter, countryScope],
    );
    const retainedSkusByCountry = useMemo(
      () => globalFilter.onlyActiveSku ? buildRetainedAllocationSkusByCountry(maintenanceItems) : undefined,
      [globalFilter.onlyActiveSku, maintenanceItems],
    );
    if (!data || !resolveProductStatus) {
      return error
        ? <OfflineState error={error} reload={() => reload().catch(() => undefined)} />
        : <PageChunkLoadingState pageName={t('比例维护数据', 'Allocation Maintenance Data')} />;
    }
    return <>
      {error && <Alert variant="destructive"><AlertDescription>{tf('维护数据刷新失败：{error}，当前保留上次成功读取的内容。', 'Failed to refresh maintenance data: {error}. Keeping previously loaded data.', { error: td(error) })}</AlertDescription></Alert>}
      <ReorderAllocationWorkbench
        {...props}
        items={maintenanceItems}
        retainedSkusByCountry={retainedSkusByCountry}
        includeDiscontinued={globalFilter.productStatuses.includes('停售')}
        resolveProductStatus={resolveProductStatus}
        maintenanceData={data}
        maintenanceLoading={loading}
        reloadMaintenanceData={reload}
        acceptSavedColors={acceptSavedColors}
      />
    </>;
  });

type ReorderAllocationWorkbenchProps = Omit<ReorderAllocationConfigPageProps, 'globalFilter'> & {
  includeDiscontinued: boolean;
  retainedSkusByCountry?: ReadonlyMap<DecisionCountryName, ReadonlySet<string>>;
  resolveProductStatus: ReturnType<typeof buildAllocationProductStatusResolver>;
  maintenanceData: AllocationMaintenanceData;
  maintenanceLoading: boolean;
  reloadMaintenanceData: () => Promise<AllocationMaintenanceData | false>;
  acceptSavedColors: (receipts: MaintainedColorRatio[]) => void;
};

const ReorderAllocationWorkbench = memo(({ items, configs, countryScope = 'thai', decisionRowsByLegacyId, isActive = true, includeDiscontinued, retainedSkusByCountry, resolveProductStatus, maintenanceData, maintenanceLoading, reloadMaintenanceData, acceptSavedColors }: ReorderAllocationWorkbenchProps) => {
    const { locale, t, tf, td, tc: translateCountry, nf } = useLocale();
    const {
      focusedSku,
      focusToken,
      focusSource,
      openSpuHierarchy,
      focusSku,
      clearFocus,
      openStyleColorPosition,
    } = useSkuFocus();
    const { activeImage, openImagePreview, closeImagePreview } =
      useImagePreview();
    const {
      hoveredImage,
      trackImageHover,
      clearImageHover,
      handleImageMouseEnter,
      handleImageMouseMove,
      handleImageMouseLeave,
    } = useImageHoverPreview();
    const auditStyleImageIndex = useMemo(
      () => buildStyleImageIndexFromItems(items || []),
      [items],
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
    const resolveDrawerStyleImage = useCallback(
      (params: { spu: string; color?: string }) =>
        resolveStyleImageFromIndex(auditStyleImageIndex, params),
      [auditStyleImageIndex],
    );
    const auditStyleSkcIndex = useMemo(
      () => buildStyleColorSkcIndexFromItems(items || []),
      [items],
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

    const defaultCountry =
      SCOPE_TO_COUNTRY_NAME[
        countryScope as keyof typeof SCOPE_TO_COUNTRY_NAME
      ] || '泰国';
    const resolvePlaceholder = useCallback((
      record: MaintainedColorRatio,
      drafts: Readonly<Record<string, AllocationDraftValue>>,
    ) => resolveMaintainedColorPlaceholder(
      record, drafts, includeDiscontinued, resolveProductStatus(null, record.spu, record.color) === '停售',
    ), [includeDiscontinued, resolveProductStatus]);
    const [selectedCountry, setSelectedCountry] =
      useState<DecisionCountryName>(defaultCountry);
    const savedOverrides = useMemo(() => buildMaintenanceAllocationOverrides(
      items || [], maintenanceData.curves, maintenanceData.colors, decisionRowsByLegacyId,
    ), [items, maintenanceData.curves, maintenanceData.colors, decisionRowsByLegacyId, locale]);
    const newProductRatioMap = useMemo(() => {
      const map = new Map<string, number | null>();
      if (maintenanceData?.colors) {
        for (const c of maintenanceData.colors) {
          const spu = c.spu?.trim().toUpperCase();
          const color = c.color?.trim();
          if (spu && color) {
            const key = `${c.country}__${spu}__${color}`;
            const ratio = typeof c.newProductRatio === 'number'
              ? c.newProductRatio
              : (c.newProductRatio !== null && c.newProductRatio !== undefined && String(c.newProductRatio).trim() !== '' && Number.isFinite(Number(c.newProductRatio))
                ? Number(c.newProductRatio)
                : null);
            map.set(key, ratio);
          }
        }
      }
      return map;
    }, [maintenanceData?.colors]);
    const confirmedRatioMap = useMemo(() => {
      const map = new Map<string, number | null>();
      if (maintenanceData?.colors) {
        for (const c of maintenanceData.colors) {
          const spu = c.spu?.trim().toUpperCase();
          const color = c.color?.trim();
          if (spu && color) {
            map.set(`${c.country}__${spu}__${color}`, typeof c.confirmedRatio === 'number' ? c.confirmedRatio : null);
          }
        }
      }
      return map;
    }, [maintenanceData?.colors]);
    // 维护即维护：无草稿时直接展示底表确认值，不由 SKU 派生结果反推。
    // 派生仅服务于下单分摊；缺少尺码曲线等派生暂停场景不应吞掉运营已确认的比例。
    const resolveDisplayedConfirmedRatio = useCallback(
      (country: DecisionCountryName, spu: string, color: string, derivedRatio: number, hasDraft: boolean) =>
        resolveDisplayedColorRatio(confirmedRatioMap.get(`${country}__${spu.trim().toUpperCase()}__${color.trim()}`), derivedRatio, hasDraft),
      [confirmedRatioMap],
    );
    // 底表确认值口径：严格区分“未确认（null/缺失）”与“确认 0%”，供表格编辑入口决定空态与提交语义。
    const isMaintainedColorUnconfirmed = useCallback(
      (country: DecisionCountryName, spu: string, color: string) =>
        typeof confirmedRatioMap.get(`${country}__${spu.trim().toUpperCase()}__${color.trim()}`) !== 'number',
      [confirmedRatioMap],
    );
    // 权限控制：阅读者只读；运营提交审批；管理员直接生效
    const access = useInventoryAccess('allocation');
    const [isPending, startTransition] = useTransition();
    const deferredCountryScope = useDeferredValue(countryScope);
    const maintainedCurves = maintenanceData.curves;
    const findMatchingSizeCurveTemplate = useMemo(() => createMaintainedSizeCurveMatcher(maintainedCurves), [maintainedCurves]);

    const isSummaryMode = deferredCountryScope === 'summary';
    const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
    const [sizeDetailTarget, setSizeDetailTarget] = useState<{
      mode: 'summary' | 'single';
      rowKey: string;
    } | null>(null);
    const [sizeCurveDrawerOpen, setSizeCurveDrawerOpen] = useState(false);
    const [diffDrawerOpen, setDiffDrawerOpen] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [savingDomain, setSavingDomain] = useState<'style-location' | 'allocation' | null>(null);
    const [savingRequestId, setSavingRequestId] = useState<string>();
    const [isExporting, setIsExporting] = useState(false);
    useEffect(() => { if (!diffDrawerOpen) setSaveError(''); }, [diffDrawerOpen]);
    const [thresholdDialogOpen, setThresholdDialogOpen] = useState(false);
    const [autoPositionDialogOpen, setAutoPositionDialogOpen] = useState(false);

    // 读取与修改偏离告警阈值规则（用于单元格标红高亮与30d偏离款过滤，支持弹窗修改）
    const [reviewRule, updateReviewRule] = useColorReviewRule(configs);

    // 同一款组的颜色指标由统计、排序和表格共用。规则变化时重新计算。
    const getGroupColorDetails = useMemo(() => {
      const details = new WeakMap<SpuAllocationGroup, {
        colorGroups: ReturnType<typeof groupSkusByColor>;
        colorMetrics: ReturnType<typeof calculateSpuColorMetrics>;
      }>();
      return (group: SpuAllocationGroup) => {
        const cached = details.get(group);
        if (cached) return cached;
        const spuUpper = group.spu.trim().toUpperCase();
        const colorGroups = groupSkusByColor(group.skus).map((cg) => ({
          ...cg,
          maintainedConfirmedRatio:
            confirmedRatioMap.get(`${group.country}__${spuUpper}__${cg.colorName.trim()}`) ?? null,
        }));
        const colorMetrics = calculateSpuColorMetrics(
          colorGroups, group.totalWeightedDailySales || 0, reviewRule.divergenceThreshold, reviewRule,
        );
        const result = { colorGroups, colorMetrics };
        details.set(group, result);
        return result;
      };
    }, [reviewRule, confirmedRatioMap]);

    const handleExportExcel = useCallback(async () => {
      setIsExporting(true);
      try {
        await exportReorderAllocationExcel(items || [], {
          country: isSummaryMode ? 'summary' : selectedCountry,
        });
        const targetLabel = isSummaryMode ? t('多国汇总', 'Multi-Country Summary') : translateCountry(selectedCountry);
        toast.success(tf('已导出{target}分货比例维护表！', 'Exported {target} allocation ratio sheet!', { target: targetLabel }));
      } catch (err: unknown) {
        const message = err instanceof Error && err.message ? td(err.message) : t('未知错误', 'Unknown error');
        toast.error(tf('导出失败：{message}', 'Export failed: {message}', { message }));
      } finally {
        setIsExporting(false);
      }
    }, [items, isSummaryMode, selectedCountry, t, tf, td, translateCountry]);
    const refreshMaintenanceData = useCallback(async (onLoaded?: (data: AllocationMaintenanceData) => void) => {
      try {
        const next = await reloadMaintenanceData();
        if (!next) return false;
        onLoaded?.(next);
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? td(error.message) : t('维护数据读取失败', 'Failed to load maintenance data'));
        return false;
      }
    }, [reloadMaintenanceData, t, td]);

    // 每国草稿管理
    const [countryDrafts, setCountryDraftsState] = useState<Record<string, Record<string, AllocationDraftValue>>>(() => {
      const initial: Record<string, Record<string, AllocationDraftValue>> = {};
      ALLOCATION_COUNTRIES.forEach((c) => {
        initial[c] = getCountryDrafts(c);
      });
      return initial;
    });

    const draftContextRef = useRef<{ groups: SpuAllocationGroup[]; colors: MaintainedColorRatio[] }>({ groups: [], colors: [] });
    const countryDraftsRef = useRef(countryDrafts);
    const setCountryDrafts = useCallback((action: React.SetStateAction<AllocationCountryDrafts>) => {
      const previous = countryDraftsRef.current;
      const context = draftContextRef.current;
      const next = typeof action === 'function' ? action(previous) : action;
      const captured = captureAllocationDraftBaselines(previous, next, context.groups, context.colors);
      countryDraftsRef.current = captured;
      setCountryDraftsState(captured);
      ALLOCATION_COUNTRIES.forEach((country) => {
        if (captured[country] !== previous[country]) saveCountryDrafts(country, captured[country] || {});
      });
    }, []);

    const currentDrafts = useMemo(
      () => countryDrafts[selectedCountry] || {},
      [countryDrafts, selectedCountry],
    );

    const { spuSavedTierMap, colorSavedStatusMap } = useMemo(() => {
      const spuMap = new Map<string, PositionTier>();
      const colorMap = new Map<string, ColorStatus>();
      for (const row of maintenanceData.positions || []) {
        const spuRaw = (row.newProductModel || row.spu || '').trim();
        if (!spuRaw) continue;
        const spuUpper = spuRaw.toUpperCase();
        const color = (row.color || '').trim();
        for (const country of ALLOCATION_COUNTRIES) {
          const prop = COUNTRY_PROP_MAP[country];
          const spuField = `${prop}Spu` as const;
          const skuField = `${prop}Sku` as const;
          const rawSpuVal = row[spuField] ?? (row[prop] !== row[skuField] ? row[prop] : null);
          const tier = normalizePositionTier(rawSpuVal);
          const spuKey = `${country}|${spuUpper}`;
          if (tier !== '未找到' && (!spuMap.has(spuKey) || spuMap.get(spuKey) === '未找到')) {
            spuMap.set(spuKey, tier);
          }
          if (color) {
            const rawColorVal = row[skuField] ?? row[prop];
            if (rawColorVal !== undefined && rawColorVal !== null && String(rawColorVal).trim() !== '') {
              const colorStatus = normalizeColorStatus(rawColorVal);
              const colorKey = `${country}|${spuUpper}|${color}`;
              const existing = colorMap.get(colorKey);
              if (!existing || (existing === '无' && colorStatus !== '无') || (existing === '淘汰' && colorStatus === '保留')) {
                colorMap.set(colorKey, colorStatus);
              }
            }
          }
        }
      }
      return { spuSavedTierMap: spuMap, colorSavedStatusMap: colorMap };
    }, [maintenanceData.positions]);

    type SpuTierDraft = { country: DecisionCountryName; spu: string; tier: PositionTier; original: PositionTier };
    type ColorStatusDraft = { country: DecisionCountryName; spu: string; color: string; status: ColorStatus; original: ColorStatus };
    const spuDraftKey = ALLOCATION_POSITION_SPU_DRAFT_KEY;
    const colorDraftKey = ALLOCATION_POSITION_COLOR_DRAFT_KEY;
    const [spuTierDrafts, setSpuTierDrafts] = useState(() => readPositionDraftSnapshot<SpuTierDraft>(spuDraftKey).drafts);
    const [colorStatusDrafts, setColorStatusDrafts] = useState(() => readPositionDraftSnapshot<ColorStatusDraft>(colorDraftKey).drafts);
    const wasActivePositionDraftsRef = useRef(isActive);
    useEffect(() => {
      if (!wasActivePositionDraftsRef.current && isActive) {
        const latestSpu = readPositionDraftSnapshot<SpuTierDraft>(spuDraftKey).drafts;
        const latestColor = readPositionDraftSnapshot<ColorStatusDraft>(colorDraftKey).drafts;
        setSpuTierDrafts((prev) => (JSON.stringify(prev) === JSON.stringify(latestSpu) ? prev : latestSpu));
        setColorStatusDrafts((prev) => (JSON.stringify(prev) === JSON.stringify(latestColor) ? prev : latestColor));
      }
      wasActivePositionDraftsRef.current = isActive;
    }, [isActive, spuDraftKey, colorDraftKey]);
    useEffect(() => {
      try {
        writePositionDraftSnapshot(spuDraftKey, spuTierDrafts);
        writePositionDraftSnapshot(colorDraftKey, colorStatusDrafts);
      } catch {
        toast.error(tStatic('浏览器无法保留定位草稿。请在离开页面前保存。', 'Browser storage cannot preserve positioning drafts. Please save before leaving.'));
      }
    }, [spuTierDrafts, colorStatusDrafts]);

    const handleEditSpuTier = useCallback(
      ({
        country,
        spu,
        tier,
        original,
      }: {
        country: DecisionCountryName;
        spu: string;
        tier: PositionTier;
        original: PositionTier;
      }) => {
        if (access.isReadOnly) {
          toast.info(t('当前角色仅可查看，不可编辑', 'Current role is view-only and cannot edit'));
          return;
        }
        const spuUpper = spu.trim().toUpperCase();
        const key = `${country}|${spuUpper}`;
        const baseline = spuSavedTierMap.get(key) ?? original;
        setSpuTierDrafts((prev) => {
          const next = { ...prev };
          if (tier === baseline) {
            delete next[key];
          } else {
            next[key] = { country, spu: spu.trim(), tier, original: prev[key]?.original ?? baseline };
          }
          return next;
        });
      },
      [access.isReadOnly, spuSavedTierMap, t],
    );

    const handleRevertSpuTier = useCallback(
      ({ country, spu }: { country: DecisionCountryName; spu: string }) => {
        const key = `${country}|${spu.trim().toUpperCase()}`;
        setSpuTierDrafts((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
      [],
    );

    const handleEditColorStatus = useCallback(
      ({
        country,
        spu,
        color,
        status,
        original,
      }: {
        country: DecisionCountryName;
        spu: string;
        color: string;
        status: ColorStatus;
        original: ColorStatus;
      }) => {
        if (access.isReadOnly) {
          toast.info(t('当前角色仅可查看，不可编辑', 'Current role is view-only and cannot edit'));
          return;
        }
        const spuUpper = spu.trim().toUpperCase();
        const colorTrimmed = color.trim();
        const key = `${country}|${spuUpper}|${colorTrimmed}`;
        const baseline = colorSavedStatusMap.get(key) ?? original;
        setColorStatusDrafts((prev) => {
          const next = { ...prev };
          if (status === baseline) {
            delete next[key];
          } else {
            next[key] = {
              country,
              spu: spu.trim(),
              color: colorTrimmed,
              status,
              original: prev[key]?.original ?? baseline,
            };
          }
          return next;
        });
      },
      [access.isReadOnly, colorSavedStatusMap, t],
    );

    const handleRevertColorStatus = useCallback(
      ({ country, spu, color }: { country: DecisionCountryName; spu: string; color: string }) => {
        const key = `${country}|${spu.trim().toUpperCase()}|${color.trim()}`;
        setColorStatusDrafts((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
      [],
    );

    const hasLoadedPositions = (maintenanceData.positions?.length ?? 0) > 0;
    const positionDiffs = useMemo<AllocationPositionDiffItem[]>(() => {
      const result: AllocationPositionDiffItem[] = [];
      for (const [key, item] of Object.entries(spuTierDrafts)) {
        if (!isSummaryMode && item.country !== selectedCountry) continue;
        const current = spuSavedTierMap.get(key) ?? (hasLoadedPositions ? '未找到' : item.original);
        if (item.tier === current) continue;
        const needsReview = item.original !== current;
        result.push({
          key: `spu:${key}`,
          kind: 'spu',
          country: item.country,
          spu: item.spu,
          oldValue: needsReview ? current : item.original,
          newValue: item.tier,
          needsReview,
        });
      }
      for (const [key, item] of Object.entries(colorStatusDrafts)) {
        if (!isSummaryMode && item.country !== selectedCountry) continue;
        const current = colorSavedStatusMap.get(key) ?? (hasLoadedPositions ? '无' : item.original);
        if (item.status === current) continue;
        const needsReview = item.original !== current;
        result.push({
          key: `color:${key}`,
          kind: 'color',
          country: item.country,
          spu: item.spu,
          color: item.color,
          oldValue: needsReview ? current : item.original,
          newValue: item.status,
          needsReview,
        });
      }
      return result;
    }, [spuTierDrafts, colorStatusDrafts, isSummaryMode, selectedCountry, spuSavedTierMap, colorSavedStatusMap, hasLoadedPositions]);

    const handleReviewPositionDiffItem = useCallback(
      (item: AllocationPositionDiffItem) => {
        if (item.kind === 'spu') {
          const key = `${item.country}|${item.spu.trim().toUpperCase()}`;
          setSpuTierDrafts((prev) => {
            const current = prev[key];
            if (!current) return prev;
            return { ...prev, [key]: { ...current, original: item.oldValue as PositionTier } };
          });
          return;
        }
        if (item.color) {
          const key = `${item.country}|${item.spu.trim().toUpperCase()}|${item.color.trim()}`;
          setColorStatusDrafts((prev) => {
            const current = prev[key];
            if (!current) return prev;
            return { ...prev, [key]: { ...current, original: item.oldValue as ColorStatus } };
          });
        }
      },
      [],
    );

    const handleRevertPositionDiffItem = useCallback(
      (item: AllocationPositionDiffItem) => {
        if (item.kind === 'spu') {
          handleRevertSpuTier({ country: item.country, spu: item.spu });
        } else if (item.color) {
          handleRevertColorStatus({ country: item.country, spu: item.spu, color: item.color });
        }
      },
      [handleRevertSpuTier, handleRevertColorStatus],
    );

    const retainedSkus = retainedSkusByCountry?.get(selectedCountry);
    const hiddenSkusNotice = t(
      '此操作会修改隐藏颜色或尺码，请先取消「只看保留」',
      'This action affects hidden colors or sizes. Please uncheck "Retained Only" first.',
    );
    const handleBatchRatioChange = useCallback(
      (updates: Record<string, AllocationDraftValue>) => {
        if (retainedSkus && Object.keys(updates).some((sku) => !retainedSkus.has(sku))) {
          toast.info(hiddenSkusNotice);
          return false;
        }
        setCountryDrafts((prev) => {
          const cDrafts = { ...(prev[selectedCountry] || {}) };
          Object.entries(updates).forEach(([sku, val]) => {
            cDrafts[sku] = val;
          });
          return { ...prev, [selectedCountry]: cDrafts };
        });
        return true;
      },
      [selectedCountry, retainedSkus, hiddenSkusNotice],
    );

    const handleSingleRatioChange = useCallback(
      (sku: string, inputStr: string, currentRemark?: string) => {
        const parsed = parseFloat(inputStr);
        const ratio = isNaN(parsed) ? null : Math.max(0, Math.min(1, parsed / 100));
        setCountryDrafts((prev) => {
          const cDrafts = { ...(prev[selectedCountry] || {}) };
          if (ratio === null) {
            delete cDrafts[sku];
          } else {
            cDrafts[sku] = { overrideRatio: ratio, remark: currentRemark };
          }
          return { ...prev, [selectedCountry]: cDrafts };
        });
      },
      [selectedCountry],
    );

    const handleColorRatioInlineChange = useCallback(
      (group: SpuAllocationGroup, color: string, nextRatioPercent: number) => {
        const targetRatio = Math.max(0, Math.min(1, nextRatioPercent / 100));
        const updates = applyColorLevelRatio(group, selectedCountry, color, targetRatio, undefined, undefined, {
          confirmedRatioLookup: confirmedRatioMap,
        });
        if (updates) {
          handleBatchRatioChange(updates);
        }
      },
      [selectedCountry, confirmedRatioMap, handleBatchRatioChange],
    );

    const handleDiscardDrafts = useCallback(() => {
      if (isSummaryMode) {
        ALLOCATION_COUNTRIES.forEach((country) => clearCountryDrafts(country));
        setCountryDrafts({
          泰国: {},
          菲律宾: {},
          印度尼西亚: {},
          马来西亚: {},
          越南: {},
        });
        setSpuTierDrafts({});
        setColorStatusDrafts({});
        toast.info(t('已放弃【多国汇总】未保存的全部草稿', 'Discarded all unsaved drafts for [Multi-Country Summary]'));
        return;
      }
      clearCountryDrafts(selectedCountry);
      setCountryDrafts((prev) => ({ ...prev, [selectedCountry]: {} }));
      setSpuTierDrafts((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([, item]) => item.country !== selectedCountry)),
      );
      setColorStatusDrafts((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([, item]) => item.country !== selectedCountry)),
      );
      toast.info(tf('已放弃【{country}】未保存的全部草稿', 'Discarded all unsaved drafts for [{country}]', { country: translateCountry(selectedCountry) }));
    }, [isSummaryMode, selectedCountry, setCountryDrafts, t, tf, translateCountry]);

    const [searchParams] = useSearchParams();
    const navigationKey: string = useLocation().key;
    const querySpu: string = searchParams.get('spu')?.trim() || searchParams.get('style')?.trim() || '';
    const querySku: string = searchParams.get('sku')?.trim() || '';
    const queryColor: string = searchParams.get('color')?.trim() || '';
    const [searchTerm, setSearchTerm] = useState(() =>
      isActive ? querySpu || querySku || extractSpuCodeFromFocus(focusedSku) : '',
    );
    const deferredSearchTerm = useDeferredValue(searchTerm);
    const summaryContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (summaryContainerRef.current) {
        summaryContainerRef.current.scrollTop = 0;
      }
    }, [deferredSearchTerm]);
    const [statusFilter, setStatusFilter] = useState<
      'all' | 'override' | 'auto' | 'unbalanced' | 'hasDraft' | 'divergent'
    >('all');
    const [selectedPositions, setSelectedPositions] = useState<string[]>([]);
    // 默认按 30d 比例偏差降序：与「颜色比例复核预警」大图同序，便于两页逐条对照。
    const [sortBy, setSortBy] = useState<
      'sales' | 'firstOrderDate' | 'divergence' | 'spu' | 'unbalanced_first' | 'override_first'
    >('divergence');
    const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
    const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
    const [configChangeDrawerOpen, setConfigChangeDrawerOpen] = useState(false);
    const [pendingChangeCount, setPendingChangeCount] = useState(0);
    const [sales30dMin, setSales30dMin] = useState('');
    const [sales30dMax, setSales30dMax] = useState('');
    const [availableMin, setAvailableMin] = useState('');
    const [availableMax, setAvailableMax] = useState('');
    const handleResetMoreFilters = useCallback(() => {
      setSales30dMin('');
      setSales30dMax('');
      setAvailableMin('');
      setAvailableMax('');
      setSelectedPositions([]);
    }, []);
    const moreRangeFilter = useMemo(() => {
      const parse = (value: string) => {
        if (value.trim() === '') return null;
        const num = Number(value);
        return Number.isFinite(num) ? num : null;
      };
      return {
        sales30dMin: parse(sales30dMin),
        sales30dMax: parse(sales30dMax),
        availableMin: parse(availableMin),
        availableMax: parse(availableMax),
      };
    }, [sales30dMin, sales30dMax, availableMin, availableMax]);
    const hasMoreRangeFilter =
      moreRangeFilter.sales30dMin !== null ||
      moreRangeFilter.sales30dMax !== null ||
      moreRangeFilter.availableMin !== null ||
      moreRangeFilter.availableMax !== null;
    const matchesMoreRange = useCallback(
      (sales30d: number, available: number) => {
        if (moreRangeFilter.sales30dMin !== null && sales30d < moreRangeFilter.sales30dMin) return false;
        if (moreRangeFilter.sales30dMax !== null && sales30d > moreRangeFilter.sales30dMax) return false;
        if (moreRangeFilter.availableMin !== null && available < moreRangeFilter.availableMin) return false;
        if (moreRangeFilter.availableMax !== null && available > moreRangeFilter.availableMax) return false;
        return true;
      },
      [moreRangeFilter],
    );

    useEffect(() => {
      if (!isActive) {
        setAuditDrawerOpen(false);
        setSizeCurveDrawerOpen(false);
        setDiffDrawerOpen(false);
        setSelectedDetailItem(null);
        setSizeDetailTarget(null);
      }
    }, [isActive]);

    useEffect(() => {
      if (!sizeDetailTarget) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setSizeDetailTarget(null);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [sizeDetailTarget]);
    const [selectedDetailItem, setSelectedDetailItem] = useState<Item | null>(
      null,
    );
    const [detailDrawerClosing, setDetailDrawerClosing] = useState(false);
    const [selectedSpuCode, setSelectedSpuCode] = useState<string | null>(null);
    const handledFocusTokenRef = useRef(0);
    const handledNavigationRef = useRef<string | undefined>(undefined);

    // 右键上下文菜单与行高亮定位状态
    const [contextMenuTarget, setContextMenuTarget] =
      useState<MaintenanceContextMenuTarget | null>(null);
    const [highlightedRowKey, setHighlightedRowKey] = useState<string | null>(null);
    const [locateTarget, setLocateTarget] = useState<{
      spu: string;
      color?: string;
      token: number;
    } | null>(null);
    const tableScrollContainerRef = useRef<HTMLDivElement | null>(null);

    const locateRequestRef = useRef(0);
    const handledLocateRequestRef = useRef(0);
    const cardListContainerRef = useRef<HTMLDivElement | null>(null);
    const pendingEditAnchorRef = useRef<AllocationEditAnchor | null>(null);
    const allocationGridRef = useRef<AllocationWorkbookGridHandle>(null);

    // 新 URL 与新选款分别消费；旧参数不能覆盖后来的选款，同款新导航也需重新定位。
    useEffect(() => {
      const applyTarget = (target: string, color: string): void => {
        if (!target) return;
        setSelectedSpuCode(target);
        setStatusFilter('all');
        handleResetMoreFilters();
        setSearchTerm(target);
        setLocateTarget({ spu: target, color, token: ++locateRequestRef.current });
        setHighlightedRowKey(color ? `${target}__${color}` : target);
      };
      handleKeepAliveFocus({
        isActive,
        focusToken,
        focusedSku,
        handledFocusTokenRef,
        onFocus: (item: Item) => {
          if (focusSource === 'reorderAllocationConfig') return;
          applyTarget(extractSpuCodeFromFocus(item), String(item.cells.color || '').trim());
        },
        navigation: {
          key: JSON.stringify([navigationKey, queryColor]),
          target: querySpu || querySku,
          handledRequestRef: handledNavigationRef,
          onTarget: (target: string) => applyTarget(target, queryColor),
        },
      });
    }, [isActive, focusToken, focusedSku, focusSource, navigationKey,
      querySpu, querySku, queryColor, handleResetMoreFilters]);

    // 高亮定时收敛（3 秒后平滑褪去）
    useEffect(() => {
      if (!highlightedRowKey) return;
      const timer = window.setTimeout(() => {
        setHighlightedRowKey(null);
      }, 3000);
      return () => window.clearTimeout(timer);
    }, [highlightedRowKey]);

    const handleSelectSpu = useCallback(
      (spuCode: string, group?: SpuAllocationGroup) => {
        setSelectedSpuCode(spuCode);
        const sampleSku = group?.skus[0];
        focusSku(
          {
            id: sampleSku?.sku || spuCode,
            cells: {
              appSpu: spuCode,
              spuCode,
              skuCode: sampleSku?.sku || spuCode,
              color: sampleSku?.color || '',
            },
          },
          { source: 'reorderAllocationConfig' },
        );
      },
      [focusSku],
    );

    useEffect(() => {
      if (!deferredCountryScope) return;
      let targetCountry: DecisionCountryName = '泰国';
      if (deferredCountryScope === 'summary') {
        targetCountry = selectedCountry || '泰国';
      } else {
        const mapped =
          SCOPE_TO_COUNTRY_NAME[
            deferredCountryScope as keyof typeof SCOPE_TO_COUNTRY_NAME
          ];
        if (mapped) targetCountry = mapped;
      }
      if (targetCountry !== selectedCountry) {
        startTransition(() => {
          setSelectedCountry(targetCountry);
        });
      }
    }, [deferredCountryScope, selectedCountry]);

    const summaryCountryGroups = useMemo(() => {
      if (!isSummaryMode) return null;
      return Object.fromEntries(ALLOCATION_COUNTRIES.map((country) => [
        country,
        buildSpuAllocationGroups(items, country, savedOverrides, countryDrafts[country] || {}, decisionRowsByLegacyId)
          .map((group) => reconcileMaintainedColorGroupBalance(group, confirmedRatioMap)),
      ])) as Record<DecisionCountryName, SpuAllocationGroup[]>;
    }, [isSummaryMode, items, savedOverrides, countryDrafts, decisionRowsByLegacyId, confirmedRatioMap]);

    const spuGroups = useMemo(() => {
      const baseGroups = summaryCountryGroups?.[selectedCountry] || buildSpuAllocationGroups(
        items, selectedCountry, savedOverrides, currentDrafts, decisionRowsByLegacyId,
      );
      const groupMap = new Map(baseGroups.map((group) => [group.spu.trim().toUpperCase(), group]));

      if (maintenanceData.colors.length) {
        for (const mc of maintenanceData.colors) {
          if (mc.country !== selectedCountry) continue;
          const spu = mc.spu?.trim().toUpperCase();
          const color = mc.color?.trim();
          if (!spu || !color) continue;

          let group = groupMap.get(spu);
          if (group?.skus.some((sku) => (sku.color || '默认色') === color)) continue;
          const position = resolvePlaceholder(mc, currentDrafts);
          if (!position) continue;
          const { effectiveRatio, hasDraft, isDiscontinued } = position;
          const isObsolete = position.isObsoleteColor || isDiscontinued;
          if (!group) {
            group = {
              spu,
              category: '',
              totalWeightedDailySales: 0,
              totalFinalRatio: typeof effectiveRatio === 'number' ? effectiveRatio : 0,
              isBalanced: true,
              diffRatio: 0,
              isAllObsolete: isObsolete,
              isUnpositioned: !position.spuPosition && !position.productPosition,
              hasOverride: false,
              hasDraft: false,
              skus: [],
              country: selectedCountry,
              productPosition: position.productPosition,
              spuPosition: position.spuPosition,
            };
          }

          const fakeSku: SkuAllocationOverrideItem = {
            key: `${spu}-${color}-DEFAULT|${selectedCountry}`,
            sku: buildMaintainedColorDraftKey(spu, color),
            spu,
            color,
            size: '均码',
            country: selectedCountry,
            sales7d: 0,
            sales30d: 0,
            sales90d: 0,
            weightedDailySales: 0,
            autoRatio: 0,
            overrideRatio: effectiveRatio,
            finalRatio: effectiveRatio ?? 0,
            source: 'manual-override',
            productPosition: position.productPosition,
            spuPosition: position.spuPosition,
            skuPosition: position.productPosition,
            isObsolete,
            isDiscontinued,
            isDraft: hasDraft && !isObsolete,
          };
          groupMap.set(spu, {
            ...group,
            hasDraft: group.hasDraft || (hasDraft && !isObsolete),
            skus: [...group.skus, fakeSku],
          });
        }
      }

      return Array.from(groupMap.values()).map((group) =>
        reconcileMaintainedColorGroupBalance(group, confirmedRatioMap),
      );
    }, [summaryCountryGroups, items, selectedCountry, resolvePlaceholder, savedOverrides, currentDrafts, decisionRowsByLegacyId, maintenanceData.colors, confirmedRatioMap]);

    draftContextRef.current = {
      groups: isSummaryMode && summaryCountryGroups ? ALLOCATION_COUNTRIES.flatMap((country) => summaryCountryGroups[country] || []) : spuGroups,
      colors: maintenanceData.colors,
    };

    const currentDiffs = useMemo(() => {
      if (isSummaryMode && summaryCountryGroups) {
        return ALLOCATION_COUNTRIES.flatMap((country) =>
          calculateAllocationDiffs(
            summaryCountryGroups[country] || [],
            country,
            savedOverrides,
            countryDrafts[country] || {},
          ),
        );
      }
      return calculateAllocationDiffs(spuGroups, selectedCountry, savedOverrides, currentDrafts);
    }, [isSummaryMode, summaryCountryGroups, spuGroups, selectedCountry, savedOverrides, countryDrafts, currentDrafts]);

    const currentColorDiffs = useMemo(() => {
      const activeGroups = isSummaryMode && summaryCountryGroups
        ? ALLOCATION_COUNTRIES.flatMap((country) => summaryCountryGroups[country] || [])
        : spuGroups;
      return aggregateColorAllocationDiffs(currentDiffs, activeGroups);
    }, [currentDiffs, isSummaryMode, summaryCountryGroups, spuGroups]);

    const hiddenDraftsNotice = useMemo(() => {
      const hasHiddenDrafts = currentDiffs.some(({ country, sku }) =>
        retainedSkusByCountry?.get(country)?.has(sku) === false,
      );
      return hasHiddenDrafts
        ? t('草稿包含隐藏颜色或尺码，请取消「只看保留」后核对再提交。', 'Drafts affect hidden colors or sizes. Uncheck "Retained Only" to review before submitting.')
        : undefined;
    }, [currentDiffs, retainedSkusByCountry, t]);

    useAppBuildReloadGuard(isSaving
      ? t('比例维护正在保存，请稍后再刷新。', 'Allocation maintenance is saving. Please refresh later.')
      : isActive && (currentDiffs.length || positionDiffs.length)
        ? t('比例维护有未保存的修改，请先保存或撤销。', 'Unsaved changes exist in allocation maintenance. Please save or discard first.')
        : undefined);

    const handleRevertColorDraft = useCallback(
      (item: { country: string; spu: string; color: string }) => {
        const country = item.country as DecisionCountryName;
        const group = (isSummaryMode && summaryCountryGroups
          ? summaryCountryGroups[country] || []
          : spuGroups
        ).find((g) => g.spu === item.spu && g.country === country);
        if (!group) return;
        const pureColor = item.color || '默认色';
        const skuCodes = group.skus
          .filter((sku) => (sku.color || '默认色') === pureColor)
          .map((sku) => sku.sku);
        if (skuCodes.length === 0) return;
        const retained = retainedSkusByCountry?.get(country);
        const drafts = countryDrafts[country] || {};
        if (retained && skuCodes.some((sku) => !retained.has(sku) && drafts[sku] !== undefined)) {
          toast.info(hiddenSkusNotice);
          return;
        }
        setCountryDrafts((prev) => {
          const cDrafts = { ...(prev[country] || {}) };
          skuCodes.forEach((sku) => { delete cDrafts[sku]; });
          return { ...prev, [country]: cDrafts };
        });
        toast.info(tf('已撤销 {country} {spu} {color} 的比例修改', 'Reverted ratio change for {country} {spu} {color}', {
          country: translateCountry(country),
          spu: item.spu,
          color: pureColor === '默认色' ? t('默认色', 'Default Color') : td(pureColor),
        }));
      },
      [isSummaryMode, summaryCountryGroups, spuGroups, retainedSkusByCountry, countryDrafts, hiddenSkusNotice, t, tf, td, translateCountry],
    );

    const handleConfirmSave = useCallback(
      async (operator: string, batchRemark: string) => {
        const hasPendingPositionReview = positionDiffs.some((item) => item.needsReview);
        if ((currentColorDiffs.length === 0 && positionDiffs.length === 0) || hiddenDraftsNotice || hasPendingPositionReview) return;
        const submittedDrafts: AllocationCountryDrafts = {};
        currentDiffs.forEach((diff) => {
          const draft = countryDrafts[diff.country]?.[diff.sku];
          if (draft) (submittedDrafts[diff.country] ??= {})[diff.sku] = draft;
        });
        const targetLabel = isSummaryMode ? t('多国汇总', 'Multi-Country Summary') : translateCountry(selectedCountry);
        let positionsSaved = false;
        let captured: ReturnType<typeof captureSupersededPositionPageDrafts> | undefined;
        const refreshAfterSave = async () => {
          if (!positionsSaved || !access.canApplyDirectly) return;
          // 定位、比例串行保存后统一刷新一次。旧请求或回读失败时保留其他页面的草稿。
          await refreshMaintenanceData(({ positions }) => {
            if (!captured) return;
            const verified = clearCapturedPositionPageDrafts(captured, buildStylePositionMapFromRows(positions));
            clearSupersededTargetAndAllocationPositionDrafts(verified, captured.related, { skipAllocation: true });
          });
        };
        try {
          setIsSaving(true);
          setSaveError('');
          if (positionDiffs.length > 0) {
            const locationUpdates = buildAllocationPositionLocationUpdates(positionDiffs, batchRemark);
            const crossPageChanges: CrossPagePositionChange[] = positionDiffs.flatMap((diff): CrossPagePositionChange[] => {
              if (diff.kind === 'spu') {
                return [{
                  kind: 'spu',
                  spu: diff.spu,
                  country: diff.country,
                  oldTier: normalizePositionTier(diff.oldValue),
                  newTier: normalizePositionTier(diff.newValue),
                }];
              }
              if (!diff.color) return [];
              return [{
                kind: 'color',
                spu: diff.spu,
                color: diff.color,
                country: diff.country,
                oldStatus: normalizeColorStatus(diff.oldValue),
                newStatus: normalizeColorStatus(diff.newValue),
              }];
            });
            if (access.canApplyDirectly) {
              setSavingDomain?.('style-location');
              captured = captureSupersededPositionPageDrafts(crossPageChanges);
              await saveMaintenanceBatch({
                domain: 'style-location',
                updates: locationUpdates,
                remark: batchRemark || t('比例维护页修改款色定位', 'Update style/color positioning in Allocation Maintenance'),
              }, setSavingRequestId);
            } else {
              await submitInventoryConfigChange({
                domain: 'style-location',
                updates: locationUpdates,
                remark: batchRemark || t('运营在比例页申请调整定位', 'Ops requested positioning update in Allocation Maintenance'),
              });
            }
            positionsSaved = true;
            const submittedKeys = new Set(positionDiffs.map(({ key }) => key));
            const submittedSpuDrafts = Object.fromEntries(
              Object.entries(spuTierDrafts).filter(([key]) => submittedKeys.has(`spu:${key}`)),
            );
            const submittedColorDrafts = Object.fromEntries(
              Object.entries(colorStatusDrafts).filter(([key]) => submittedKeys.has(`color:${key}`)),
            );
            setSpuTierDrafts((prev) => clearSubmittedDraftValues(prev, submittedSpuDrafts));
            setColorStatusDrafts((prev) => clearSubmittedDraftValues(prev, submittedColorDrafts));
          }

          if (currentColorDiffs.length > 0) {
            setSavingDomain?.('allocation');
            setSavingRequestId?.(undefined);
            if (access.canApplyDirectly) {
              const saved = await persistColorRatioOverrides({ colorDiffs: currentColorDiffs, skuDiffs: currentDiffs, operator, batchRemark });
              acceptSavedColors(saved.receipts);
              setCountryDrafts((prev) => clearSubmittedAllocationDrafts(prev, submittedDrafts));
            } else {
              await submitInventoryConfigChange({
                domain: 'allocation',
                updates: await prepareColorRatioUpdates(currentColorDiffs, batchRemark),
                remark: batchRemark || t('运营调整分摊比例申请', 'Ops allocation ratio adjustment request'),
              });
              setCountryDrafts((prev) => clearSubmittedAllocationDrafts(prev, submittedDrafts));
            }
          }

          await refreshAfterSave();

          setDiffDrawerOpen(false);
          if (access.canApplyDirectly) {
            toast.success(
              positionDiffs.length > 0 && currentColorDiffs.length === 0
                ? t('款色定位已保存到两端！', 'Style/color positioning saved to both ends!')
                : td(ALLOCATION_SAVED_MESSAGE),
            );
          } else {
            toast.success(tf('【{target}】变更已提交审批单，待管理员复核后生效', '[{target}] changes submitted for admin approval', { target: targetLabel }));
          }
        } catch (err) {
          await refreshAfterSave();
          const rawReason = (err as Error)?.message;
          const reason = rawReason ? td(rawReason) : t('保存失败，请稍后重试', 'Save failed, please try again later');
          const message = positionsSaved
            ? tf('{posStatus}，比例保存未完成。 {reason}', '{posStatus}, but ratio save failed. {reason}', {
                posStatus: access.canApplyDirectly ? t('定位已保存', 'Positioning saved') : t('定位已提交审批', 'Positioning submitted for approval'),
                reason,
              })
            : reason;
          setSaveError(message);
          toast.error(message);
        } finally {
          setSavingDomain?.(null);
          setSavingRequestId?.(undefined);
          setIsSaving(false);
        }
      },
      [currentDiffs, currentColorDiffs, positionDiffs, countryDrafts, spuTierDrafts, colorStatusDrafts, access.canApplyDirectly, isSummaryMode, selectedCountry, acceptSavedColors, setCountryDrafts, hiddenDraftsNotice, refreshMaintenanceData, t, tf, td, translateCountry],
    );

    const metrics = useMemo(() => {
      let totalSkus = 0;
      let overrideSkus = 0;
      let autoSkus = 0;
      let balancedSpus = 0;
      let unbalancedSpus = 0;
      let divergentSpus = 0;
      let activeSpus = 0;
      let draftSpus = 0;

      if (isSummaryMode && summaryCountryGroups) {
        const spuMap = new Map<string, { hasDivergence: boolean; isBalanced: boolean; hasDraft: boolean }>();
        ALLOCATION_COUNTRIES.forEach((c) => {
          const cGroups = summaryCountryGroups[c] || [];
          cGroups.forEach((g) => {
            const isObsolete =
              g.isAllObsolete ||
              isPositionObsolete(g.spuPosition) ||
              isPositionObsolete(g.productPosition) ||
              normalizeProductPositionTier(g.spuPosition) === '淘汰';
            if (isObsolete) return;
            totalSkus += g.skus.length;
            for (const sku of g.skus) {
              if (sku.source === 'manual-override') overrideSkus += 1;
              else autoSkus += 1;
            }
            const isDivergent = getGroupColorDetails(g).colorMetrics.some((item) => item.isOverDivergenceThreshold30d);
            const entry = spuMap.get(g.spu) || { hasDivergence: false, isBalanced: true, hasDraft: false };
            entry.hasDivergence = entry.hasDivergence || isDivergent;
            entry.isBalanced = entry.isBalanced && g.isBalanced;
            entry.hasDraft = entry.hasDraft || g.hasDraft;
            spuMap.set(g.spu, entry);
          });
        });
        activeSpus = spuMap.size;
        spuMap.forEach((entry) => {
          if (entry.isBalanced) balancedSpus += 1;
          else unbalancedSpus += 1;
          if (entry.hasDivergence) divergentSpus += 1;
          if (entry.hasDraft) draftSpus += 1;
        });
      } else {
      for (const group of spuGroups) {
        const isObsolete =
          group.isAllObsolete ||
          isPositionObsolete(group.spuPosition) ||
          isPositionObsolete(group.productPosition) ||
          normalizeProductPositionTier(group.spuPosition) === '淘汰';
        if (isObsolete) continue;
        activeSpus += 1;
        totalSkus += group.skus.length;
        const balanceStatus = getAllocationBalanceStatus(group);
        if (balanceStatus === 'balanced') {
          balancedSpus += 1;
        } else if (balanceStatus === 'unbalanced') {
          unbalancedSpus += 1;
        }
        if (group.hasDraft) {
          draftSpus += 1;
        }
        const isDivergent = getGroupColorDetails(group).colorMetrics.some((item) => item.isOverDivergenceThreshold30d);
        if (isDivergent) {
          divergentSpus += 1;
        }
        for (const sku of group.skus) {
          if (sku.source === 'manual-override') overrideSkus += 1;
          else autoSkus += 1;
        }
      }
      }

      return {
        totalSpus: activeSpus,
        totalSkus,
        overrideSkus,
        autoSkus,
        overridePercent:
          totalSkus > 0 ? ((overrideSkus / totalSkus) * 100).toFixed(1) : '0.0',
        balancedSpus,
        unbalancedSpus,
        divergentSpus,
        draftSpus,
      };
    }, [
      isSummaryMode,
      summaryCountryGroups,
      spuGroups,
      getGroupColorDetails,
    ]);

    const summaryGroupsBySpu = useMemo(() => {
      const groupsBySpu = new Map<DecisionCountryName, Map<string, SpuAllocationGroup>>();
      if (summaryCountryGroups) {
        for (const country of ALLOCATION_COUNTRIES) {
          groupsBySpu.set(country, new Map(summaryCountryGroups[country].map((group) => [group.spu, group])));
        }
      }
      return groupsBySpu;
    }, [summaryCountryGroups]);

    const getGroupMaxSalesDifference = useCallback(
      (group: SpuAllocationGroup) => {
        const maxDifference = (item: SpuAllocationGroup) => getGroupColorDetails(item).colorMetrics.reduce(
          (max, metric) => metric.hasReference30d ? Math.max(max, Math.abs(metric.lastPeriodDivergence30d)) : max,
          0,
        );
        if (!isSummaryMode) return maxDifference(group);
        return ALLOCATION_COUNTRIES.reduce((max, country) =>
          Math.max(max, maxDifference(summaryGroupsBySpu.get(country)?.get(group.spu) || group)), 0);
      },
      [isSummaryMode, summaryGroupsBySpu, getGroupColorDetails],
    );

    const selectedPositionSet = useMemo(() => {
      if (!selectedPositions || selectedPositions.length === 0) return null;
      return new Set(selectedPositions);
    }, [selectedPositions]);

    const isGroupSalesDivergent = useCallback(
      (group: SpuAllocationGroup) => {
        const checkDivergent = (item: SpuAllocationGroup) =>
          getGroupColorDetails(item).colorMetrics.some((metric) => metric.isOverDivergenceThreshold30d);
        if (!isSummaryMode) return checkDivergent(group);
        return ALLOCATION_COUNTRIES.some((country) => {
          const countryGroup = summaryGroupsBySpu.get(country)?.get(group.spu);
          return countryGroup ? checkDivergent(countryGroup) : false;
        });
      },
      [isSummaryMode, summaryGroupsBySpu, getGroupColorDetails],
    );

    const divergentSpuSet = useMemo(() => {
      const set = new Set<string>();
      spuGroups.forEach((group) => {
        if (isGroupSalesDivergent(group)) {
          set.add(group.spu);
        }
      });
      return set;
    }, [spuGroups, isGroupSalesDivergent]);

    const filteredAndSortedGroups = useMemo(() => {
      const term = deferredSearchTerm.trim().toLowerCase();
      const filtered = spuGroups.filter((group) => {
        const visibleSkus = visibleAllocationSkus(group.skus, retainedSkus);
        if (retainedSkus && !visibleSkus.length) return false;
        // 停售款处理：跟随顶部全局筛选（未勾选停售且未在页内筛选淘汰时隐藏全停售款）
        if (
          group.isAllObsolete &&
          !includeDiscontinued &&
          !selectedPositionSet?.has('淘汰')
        )
          return false;
        if (statusFilter === 'override' && !group.hasOverride) return false;
        if (statusFilter === 'auto' && group.hasOverride) return false;
        if (statusFilter === 'unbalanced' && getAllocationBalanceStatus(group) !== 'unbalanced')
          return false;
        if (statusFilter === 'hasDraft' && !group.hasDraft) return false;
        if (statusFilter === 'divergent') {
          if (!divergentSpuSet.has(group.spu)) return false;
        }
        if (selectedPositionSet) {
          const groupTier = normalizeProductPositionTier(group.spuPosition);
          const matchesPos =
            selectedPositionSet.has(groupTier) ||
            group.skus.some(
              (s) =>
                selectedPositionSet.has(
                  normalizeProductPositionTier(s.productPosition),
                ) ||
                selectedPositionSet.has(
                  normalizeProductPositionTier(s.skuPosition),
                ),
            );
          if (!matchesPos) return false;
        }
        if (hasMoreRangeFilter) {
          const groupSales30d = group.skus.reduce(
            (sum, sku) => sum + (sku.sales30d || 0),
            0,
          );
          const groupAvailable = group.skus.reduce(
            (sum, sku) => sum + (sku.availableStock || 0),
            0,
          );
          if (!matchesMoreRange(groupSales30d, groupAvailable)) return false;
        }
        if (term) {
          const matchesGroup =
            matchesColorSearchQuery(term, {
              spu: group.spu,
              skus: visibleSkus.map((s) => ({ sku: s.sku, size: s.size })),
            }) || visibleSkus.some((s) => s.color.toLowerCase().includes(term));
          if (!matchesGroup) return false;
        }
        return true;
      });

      const salesCompare = (x: number, y: number) => {
        const diff = x - y;
        return sortOrder === 'asc' ? diff : -diff;
      };
      const dateCompare = (x?: string | null, y?: string | null) => {
        const nx = x?.trim();
        const ny = y?.trim();
        const inval = (v?: string) => !v || v === '-' || v === '—' || v === '未标注';
        if (inval(nx) && inval(ny)) return 0;
        if (inval(nx)) return 1;
        if (inval(ny)) return -1;
        const tx = Date.parse(nx!.replace(/[./]/g, '-'));
        const ty = Date.parse(ny!.replace(/[./]/g, '-'));
        if (isNaN(tx) && isNaN(ty)) return 0;
        if (isNaN(tx)) return 1;
        if (isNaN(ty)) return -1;
        const diff = tx - ty;
        return sortOrder === 'asc' ? diff : -diff;
      };
      const divergenceByGroup = sortBy === 'divergence'
        ? new Map(filtered.map((group) => [group, getGroupMaxSalesDifference(group)]))
        : undefined;
      const unbalancedGroups = sortBy === 'unbalanced_first'
        ? new Set(filtered.filter((group) => getAllocationBalanceStatus(group) === 'unbalanced'))
        : undefined;
      return filtered.sort((a, b) => {
        if (divergenceByGroup) {
          const diffA = divergenceByGroup.get(a)!;
          const diffB = divergenceByGroup.get(b)!;
          if (Math.abs(diffB - diffA) > 0.0001) return salesCompare(diffA, diffB);
          return salesCompare(a.totalWeightedDailySales, b.totalWeightedDailySales);
        }
        if (sortBy === 'sales') {
          // 排序口径与列展示一致：按近 30 天销量合计，而不是加权日销。
          const sales30dA = a.skus.reduce((sum, sku) => sum + (sku.sales30d || 0), 0);
          const sales30dB = b.skus.reduce((sum, sku) => sum + (sku.sales30d || 0), 0);
          return salesCompare(sales30dA, sales30dB) || a.spu.localeCompare(b.spu);
        }
        if (sortBy === 'firstOrderDate') {
          return dateCompare(a.firstOrderDate, b.firstOrderDate) || a.spu.localeCompare(b.spu);
        }
        if (sortBy === 'spu') {
          return sortOrder === 'desc' ? b.spu.localeCompare(a.spu) : a.spu.localeCompare(b.spu);
        }
        if (unbalancedGroups) {
          const isAUnbalanced = unbalancedGroups.has(a);
          const isBUnbalanced = unbalancedGroups.has(b);
          if (isAUnbalanced !== isBUnbalanced) {
            return sortOrder === 'asc'
              ? (isAUnbalanced ? 1 : -1)
              : (isAUnbalanced ? -1 : 1);
          }
          return salesCompare(a.totalWeightedDailySales, b.totalWeightedDailySales);
        }
        if (sortBy === 'override_first') {
          if (a.hasOverride !== b.hasOverride) {
            return sortOrder === 'asc'
              ? (a.hasOverride ? 1 : -1)
              : (a.hasOverride ? -1 : 1);
          }
          return salesCompare(a.totalWeightedDailySales, b.totalWeightedDailySales);
        }
        return a.spu.localeCompare(b.spu);
      });
    }, [
      spuGroups,
      retainedSkus,
      deferredSearchTerm,
      statusFilter,
      selectedPositionSet,
      sortBy,
      sortOrder,
      getGroupMaxSalesDifference,
      includeDiscontinued,
      hasMoreRangeFilter,
      matchesMoreRange,
      divergentSpuSet,
    ]);

    // 默认高亮/选中第一个款号
    useEffect(() => {
      if (!isActive) return;
      if (filteredAndSortedGroups.length > 0) {
        if (
          !selectedSpuCode ||
          !filteredAndSortedGroups.some((g) => g.spu === selectedSpuCode)
        ) {
          const focusedSpuCode = extractSpuCodeFromFocus(focusedSku);
          const matchedFocused = focusedSpuCode
            ? filteredAndSortedGroups.find((g) => g.spu === focusedSpuCode)
            : undefined;
          setSelectedSpuCode(
            matchedFocused ? matchedFocused.spu : filteredAndSortedGroups[0].spu,
          );
        }
      }
    }, [isActive, filteredAndSortedGroups, selectedSpuCode, focusedSku]);

    // 单国列表视图（Excel 模式）数据源：按【款号 + 颜色】为主行，支持展开尺码明细
    const singleCountryColorRows = useMemo(() => {
      if (isSummaryMode || viewMode !== 'table') return [];
      const rows: Array<{
        key: string;
        group: SpuAllocationGroup;
        spu: string;
        image: string;
        category: string;
        color: string;
        colorKey: string;
        spuPosition?: string;
        skuPosition?: string;
        productPosition?: string;
        isSpuPositionDraft?: boolean;
        isColorPositionDraft?: boolean;
        colorAvailableStock: number;
        colorInTransitStock: number;
        colorSales: number;
        /** 近 30 天销量合计，列表主展示口径 */
        colorSales30d: number;
        sales90d: number;
        colorRatio7d: number;
        colorRatio30d: number;
        colorRatio90d: number;
        lastPeriodRatio: number;
        hasReferenceData: boolean;
        hasReference7d: boolean;
        hasReference30d: boolean;
        hasReference90d: boolean;
        suggestedRatio: number;
        confirmedRatio: number;
        /** 底表确认值是否为“未确认”，用于区分空态与确认 0%（ADR-0007） */
        isUnconfirmed?: boolean;
        newProductRatio?: number | null;
        lastPeriodDivergence: number;
        lastPeriodDivergence7d: number;
        lastPeriodDivergence30d: number;
        isOverThreshold30d?: boolean;
        threshold30dPercent?: number;
        skus: SkuAllocationOverrideItem[];
        hitTemplate?: SizeCurveTemplate | null;
        normWeights?: Record<string, number> | null;
        hasDraft: boolean;
        isObsoleteColor?: boolean;
      }> = [];

      const singleSearchTerm = deferredSearchTerm.trim().toLowerCase();
      for (const group of filteredAndSortedGroups) {
        const matchesGroupSpu = singleSearchTerm
          ? group.spu.toLowerCase().includes(singleSearchTerm) ||
            formatDisplayStyleCode(group.spu).toLowerCase().includes(singleSearchTerm)
          : true;
        const { colorGroups, colorMetrics } = getGroupColorDetails(group);
        for (let idx = 0; idx < colorGroups.length; idx += 1) {
          const { colorName: color, skus: allColorSkus } = colorGroups[idx];
          if (
            singleSearchTerm &&
            !matchesGroupSpu &&
            !matchesColorSearchQuery(singleSearchTerm, {
              spu: group.spu,
              color,
              skus: allColorSkus,
            })
          ) {
            continue;
          }
          const colorSkus = visibleAllocationSkus(allColorSkus, retainedSkus);
          if (!colorSkus.length) continue;
          const metric = colorMetrics[idx];
          const sizes = allColorSkus.filter((sku) => !sku.isObsolete).map((sku) => sku.size || '均码');
          const hitTemplate = sizes.length ? findMatchingSizeCurveTemplate(selectedCountry, group.category, null, sizes) : null;
          const normWeights = hitTemplate
            ? normalizeSizeWeights(sizes, hitTemplate).weights
            : null;
          const sales90d = allColorSkus.reduce(
            (acc, s) => acc + (s.sales90d || 0),
            0,
          );
          const colorPos = normalizeProductPositionTier(
            colorSkus[0]?.skuPosition && colorSkus[0]?.skuPosition !== '未标注'
              ? colorSkus[0]?.skuPosition
              : colorSkus[0]?.productPosition || group.spuPosition,
          );
          const spuUpper = group.spu.trim().toUpperCase();
          const spuDraft = spuTierDrafts[`${selectedCountry}|${spuUpper}`];
          const colorDraft = colorStatusDrafts[`${selectedCountry}|${spuUpper}|${color.trim()}`];
          const spuPos =
            spuDraft?.tier ||
            spuSavedTierMap.get(`${selectedCountry}|${spuUpper}`) ||
            group.spuPosition ||
            colorSkus[0]?.spuPosition ||
            '-';
          const baseProdPos =
            colorSavedStatusMap.get(`${selectedCountry}|${spuUpper}|${color.trim()}`) ||
            colorSkus.find((s) => s.skuPosition && s.skuPosition !== '-' && s.skuPosition !== '未标注')?.skuPosition ||
            colorSkus.find((s) => s.productPosition && s.productPosition !== '-' && s.productPosition !== '未标注' && !['T0', 'T1', 'T2', '新品', '礼品'].includes(s.productPosition))?.productPosition ||
            colorSkus[0]?.productPosition ||
            colorSkus[0]?.skuPosition ||
            '-';
          const prodPos = colorDraft?.status || baseProdPos;

          rows.push({
            key: `${group.spu}__${color}`,
            group,
            spu: group.spu,
            image: colorSkus.find((sku) => sku.colorImage)?.colorImage || group.image || '',
            category: group.category,
            color,
            colorKey: `${group.spu}__${color}`,
            spuPosition: spuPos,
            skuPosition: colorSkus[0]?.skuPosition,
            productPosition: prodPos,
            isSpuPositionDraft: Boolean(spuDraft),
            isColorPositionDraft: Boolean(colorDraft),
            colorAvailableStock: metric.colorAvailableStock,
            colorInTransitStock: metric.colorInTransitStock,
            colorSales: metric.colorSales,
            colorSales30d: metric.colorSales30d,
            sales90d,
            colorRatio7d: metric.colorRatio7d,
            colorRatio30d: metric.colorRatio30d,
            colorRatio90d: metric.colorRatio90d,
            lastPeriodRatio: metric.lastPeriodRatio,
            hasReferenceData: metric.hasReferenceData,
            hasReference7d: metric.hasReference7d,
            hasReference30d: metric.hasReference30d,
            hasReference90d: metric.hasReference90d,
            suggestedRatio: metric.suggestedRatio,
            confirmedRatio: resolveDisplayedConfirmedRatio(selectedCountry, group.spu, color, metric.confirmedRatio, metric.hasDraft),
            isUnconfirmed: isMaintainedColorUnconfirmed(selectedCountry, group.spu, color),
            newProductRatio: newProductRatioMap.get(`${selectedCountry}__${group.spu.trim().toUpperCase()}__${color.trim()}`) ?? null,
            lastPeriodDivergence: metric.lastPeriodDivergence,
            lastPeriodDivergence7d: metric.lastPeriodDivergence7d ?? 0,
            lastPeriodDivergence30d: metric.lastPeriodDivergence30d ?? 0,
            isOverThreshold30d: metric.isOverDivergenceThreshold30d,
            threshold30dPercent: metric.threshold30dPercent,
            skus: colorSkus,
            hitTemplate,
            normWeights,
            hasDraft: metric.hasDraft,
            isObsoleteColor:
              metric.isObsolete ||
              group.isAllObsolete ||
              isPositionObsolete(spuPos) ||
              isPositionObsolete(prodPos) ||
              isPositionObsolete(colorPos) ||
              colorSkus.some((s) => isPositionObsolete(s.productPosition) || isPositionObsolete(s.skuPosition) || s.isObsolete),
          });
        }
      }
      if (!retainedSkus && maintenanceData?.colors) {
        // 去重按大小写不敏感，展示保留源数据字面量：款号大小写不一致不另起一行。
        const existingKeys = new Set(rows.map((r) => r.key.toUpperCase()));
        const term = deferredSearchTerm.trim().toLowerCase();
        for (const mc of maintenanceData.colors) {
          if (mc.country !== selectedCountry) continue;
          const spu = mc.spu?.trim();
          const color = mc.color?.trim();
          if (!spu || !color) continue;
          const rowKey = `${spu}__${color}`;
          // 已在真实货盘里（含大小写不同）的款色不再补占位行。
          if (existingKeys.has(rowKey.toUpperCase())) continue;
          if (term) {
            const skcMatch = auditStyleSkcIndex.get(
              `${spu.toUpperCase()}::${color.toUpperCase()}`,
            );
            const matchedPlaceholder =
              spu.toLowerCase().includes(term) ||
              formatDisplayStyleCode(spu).toLowerCase().includes(term) ||
              color.toLowerCase().includes(term) ||
              Boolean(
                skcMatch &&
                  (skcMatch.displayCode.toLowerCase().includes(term) ||
                    skcMatch.colorCodes.some((code) => code.toLowerCase().includes(term))),
              );
            if (!matchedPlaceholder) continue;
          }
          const fakeSkuKey = buildMaintainedColorDraftKey(spu, color);
          const position = resolvePlaceholder(mc, currentDrafts);
          if (!position) continue;
          const { hasDraft, effectiveRatio } = position;
          if (statusFilter === 'hasDraft' && !hasDraft) continue;
          existingKeys.add(rowKey.toUpperCase());
          rows.push({
            key: rowKey,
            group: {
              spu,
              category: '',
              totalWeightedDailySales: 0,
              totalFinalRatio: 0,
              isBalanced: true,
              diffRatio: 0,
              isAllObsolete: position.isObsoleteColor || position.isDiscontinued,
              isUnpositioned: !position.spuPosition && !position.productPosition,
              hasOverride: false,
              hasDraft,
              skus: [],
              country: selectedCountry,
              productPosition: position.productPosition,
              spuPosition: position.spuPosition,
            },
            spu,
            image: '',
            category: '',
            color,
            colorKey: rowKey,
            spuPosition: position.spuPosition,
            skuPosition: position.productPosition,
            productPosition: position.productPosition,
            colorAvailableStock: 0,
            colorInTransitStock: 0,
            colorSales: 0,
            colorSales30d: 0,
            sales90d: 0,
            colorRatio7d: 0,
            colorRatio30d: 0,
            colorRatio90d: 0,
            lastPeriodRatio: 0,
            hasReferenceData: false,
            hasReference7d: false,
            hasReference30d: false,
            hasReference90d: false,
            suggestedRatio: 0,
            confirmedRatio: effectiveRatio ?? null,
            isUnconfirmed: typeof effectiveRatio !== 'number',
            newProductRatio: mc.newProductRatio ?? null,
            lastPeriodDivergence: 0,
            lastPeriodDivergence7d: 0,
            lastPeriodDivergence30d: 0,
            isOverThreshold30d: false,
            threshold30dPercent: 10,
            skus: [],
            hitTemplate: null,
            normWeights: null,
            hasDraft,
            isObsoleteColor: position.isObsoleteColor || position.isDiscontinued,
          });
        }
      }
      const dir = sortOrder === 'asc' ? 1 : -1;
      if (sortBy === 'divergence') {
        rows.sort(
          (a, b) =>
            (Math.abs(a.lastPeriodDivergence30d) - Math.abs(b.lastPeriodDivergence30d)) * dir ||
            (a.colorSales30d - b.colorSales30d) * dir,
        );
      } else if (sortBy === 'sales') {
        // 列表主展示口径为近 30 天销量，排序与展示保持一致。
        rows.sort((a, b) => (a.colorSales30d - b.colorSales30d) * dir);
      }
      const resultRows = statusFilter === 'hasDraft' ? rows.filter((r) => r.hasDraft || r.isSpuPositionDraft || r.isColorPositionDraft) : rows;
      return keepStyleRowsTogether(resultRows);
    }, [
      isSummaryMode,
      viewMode,
      filteredAndSortedGroups,
      selectedCountry,
      retainedSkus,
      getGroupColorDetails,
      sortBy,
      sortOrder,
      findMatchingSizeCurveTemplate,
      newProductRatioMap,
      maintenanceData?.colors,
      deferredSearchTerm,
      statusFilter,
      currentDrafts,
      resolvePlaceholder,
      resolveDisplayedConfirmedRatio,
      isMaintainedColorUnconfirmed,
      spuTierDrafts,
      colorStatusDrafts,
      spuSavedTierMap,
      colorSavedStatusMap,
      auditStyleSkcIndex,
    ]);

    // 当前活跃款号命中的尺码模板 ID（传给 SizeCurveDrawer 置顶与高亮）
    const currentMatchingTemplateId = useMemo(() => {
      const activeGroup =
        filteredAndSortedGroups.find((g) => g.spu === selectedSpuCode) ||
        filteredAndSortedGroups[0];
      if (!activeGroup || !activeGroup.skus.length) return undefined;
      const sizes = activeGroup.skus.filter((sku) => !sku.isObsolete).map((sku) => sku.size || '均码');
      if (!sizes.length) return undefined;
      const inferredCat = inferCategoryFromSpuOrSizes(
        activeGroup.category,
        sizes,
        activeGroup.spu,
      );
      const hit = findMatchingSizeCurveTemplate(
        selectedCountry,
        inferredCat,
        null,
        sizes,
      );
      return hit?.id;
    }, [filteredAndSortedGroups, selectedSpuCode, selectedCountry, findMatchingSizeCurveTemplate]);

    // 汇总模式下的全量四国【款号 + 颜色】主行列表（以颜色为维度，支持展开尺码明细）
    const summaryAllColorRows = useMemo(() => {
      if (!isSummaryMode || !summaryCountryGroups) return [];
      const emptyCountryCell = (spu?: string, color?: string, country?: DecisionCountryName) => ({
        group: null as SpuAllocationGroup | null,
        availableStock: 0,
        inTransitStock: 0,
        sales: 0,
        sales30d: 0,
        sales90d: 0,
        confirmedRatio: 0,
        isUnconfirmed: false,
        suggestedRatio: 0,
        newProductRatio: (!retainedSkusByCountry && spu && color && country) ? (newProductRatioMap.get(`${country}__${spu}__${color}`) ?? null) : null,
        colorRatio7d: 0,
        colorRatio30d: 0,
        colorRatio90d: 0,
        lastPeriodRatio: 0,
        lastPeriodDivergence: 0,
        lastPeriodDivergence7d: 0,
        lastPeriodDivergence30d: 0,
        isOverThreshold30d: false,
        threshold30dPercent: 10,
        hasReferenceData: false,
        hasReference7d: false,
        hasReference30d: false,
        hasReference90d: false,
        hasRatio: false,
        hasDraft: false,
        hasOverride: false,
        isBalanced: true,
        isAllObsolete: true,
        position: '未找到',
        spuPosition: '-',
        productPosition: '-',
        hitTemplate: null as SizeCurveTemplate | null,
      });
      const rowsMap = new Map<
        string,
        {
          key: string;
          spu: string;
          image: string;
          category: string;
          color: string;
          spuPosition?: string;
          skuPosition?: string;
          firstOrderDate?: string | null;
          countryData: Record<
            DecisionCountryName,
            {
              group: SpuAllocationGroup | null;
              availableStock: number;
              inTransitStock: number;
              /** 加权日销（件/天），悬浮提示展示 */
              sales: number;
              /** 近 30 天销量合计，列表主展示口径 */
              sales30d: number;
              sales90d: number;
              confirmedRatio: number;
              /** 底表确认值是否为“未确认”，用于区分空态与确认 0%（ADR-0007） */
              isUnconfirmed?: boolean;
              suggestedRatio: number;
              newProductRatio?: number | null;
              colorRatio7d: number;
              colorRatio30d: number;
              colorRatio90d: number;
              lastPeriodRatio: number;
              lastPeriodDivergence: number;
              lastPeriodDivergence7d: number;
              lastPeriodDivergence30d: number;
              isOverThreshold30d?: boolean;
              threshold30dPercent?: number;
              hasReferenceData: boolean;
              hasReference7d: boolean;
              hasReference30d: boolean;
              hasReference90d: boolean;
              hasRatio: boolean;
              hasDraft: boolean;
              hasOverride: boolean;
              isBalanced: boolean;
              isAllObsolete: boolean;
              isObsoleteColor?: boolean;
              position: string;
              spuPosition?: string;
              productPosition?: string;
              isSpuPositionDraft?: boolean;
              isColorPositionDraft?: boolean;
              hitTemplate: SizeCurveTemplate | null;
            }
          >;
          skusByCountry: Record<DecisionCountryName, SkuAllocationOverrideItem[]>;
        }
      >();

      // 检查特定 SPU 是否在所有四个国家全部为停售/淘汰
      const isSpuAllObsoleteEverywhere = (spu: string) => {
        return ALLOCATION_COUNTRIES.every((country) => {
          const cg = summaryGroupsBySpu.get(country)?.get(spu);
          return !cg || cg.isAllObsolete;
        });
      };

      ALLOCATION_COUNTRIES.forEach((c) => {
        const groups = summaryCountryGroups[c] || [];
        for (const g of groups) {
          // 仅当一个款在四国全部淘汰，且开启过滤停售、且未单独筛选淘汰时，才全局跳过该款
          if (
            g.isAllObsolete &&
            !includeDiscontinued &&
            !selectedPositionSet?.has('淘汰') &&
            isSpuAllObsoleteEverywhere(g.spu)
          )
            continue;
          const { colorGroups, colorMetrics } = getGroupColorDetails(g);

          for (let idx = 0; idx < colorGroups.length; idx += 1) {
            const { colorName: col, skus: allColorSkus } = colorGroups[idx];
            const colSkus = visibleAllocationSkus(allColorSkus, retainedSkusByCountry?.get(c));
            if (!colSkus.length) continue;
            const metric = colorMetrics[idx];
            const rowKey = `${g.spu}__${col}`;
            if (!rowsMap.has(rowKey)) {
              rowsMap.set(rowKey, {
                key: rowKey,
                spu: g.spu,
                image: colSkus.find((sku) => sku.colorImage)?.colorImage || g.image || '',
                category: g.category,
                color: col,
                spuPosition: g.spuPosition,
                skuPosition: colSkus[0]?.skuPosition,
                firstOrderDate: g.firstOrderDate || null,
                countryData: {
                  泰国: emptyCountryCell(g.spu, col, '泰国'),
                  菲律宾: emptyCountryCell(g.spu, col, '菲律宾'),
                  印度尼西亚: emptyCountryCell(g.spu, col, '印度尼西亚'),
                  马来西亚: emptyCountryCell(g.spu, col, '马来西亚'),
                  越南: emptyCountryCell(g.spu, col, '越南'),
                },
                skusByCountry: {
                  泰国: [],
                  菲律宾: [],
                  印度尼西亚: [],
                  马来西亚: [],
                  越南: [],
                },
              });
            }
            const row = rowsMap.get(rowKey)!;
            if (!row.image) {
              const colorImg = colSkus.find((sku) => sku.colorImage)?.colorImage || g.image || '';
              if (colorImg) row.image = colorImg;
            }
            if (!row.skuPosition && colSkus[0]?.skuPosition) {
              row.skuPosition = colSkus[0].skuPosition;
            }
            const colSizes = allColorSkus.filter((sku) => !sku.isObsolete).map((sku) => sku.size || '均码');
            const hitTpl = colSizes.length ? findMatchingSizeCurveTemplate(c, g.category, null, colSizes) : null;
            const sales90d = allColorSkus.reduce(
              (acc, s) => acc + (s.sales90d || 0),
              0,
            );
            const firstSku = colSkus[0];
            const spuUpper = g.spu.trim().toUpperCase();
            const spuDraft = spuTierDrafts[`${c}|${spuUpper}`];
            const colorDraft = colorStatusDrafts[`${c}|${spuUpper}|${col.trim()}`];
            const baseSpuPos =
              spuSavedTierMap.get(`${c}|${spuUpper}`) ||
              g.spuPosition ||
              colSkus.find((s) => s.spuPosition && s.spuPosition !== '-' && s.spuPosition !== '未找到')?.spuPosition ||
              firstSku?.spuPosition ||
              '-';
            const spuPos = spuDraft?.tier || baseSpuPos;
            const baseProdPos =
              colorSavedStatusMap.get(`${c}|${spuUpper}|${col.trim()}`) ||
              colSkus.find((s) => s.skuPosition && s.skuPosition !== '-' && s.skuPosition !== '未标注')?.skuPosition ||
              colSkus.find((s) => s.productPosition && s.productPosition !== '-' && s.productPosition !== '未标注' && !['T0', 'T1', 'T2', '新品', '礼品'].includes(s.productPosition))?.productPosition ||
              firstSku?.productPosition ||
              firstSku?.skuPosition ||
              '-';
            const prodPos = colorDraft?.status || baseProdPos;
            const pos = normalizeProductPositionTier(
              prodPos !== '-' && ['淘汰'].includes(prodPos) ? prodPos : spuPos
            );

            const isCountryObsolete =
              g.isAllObsolete ||
              isPositionObsolete(baseSpuPos) ||
              isPositionObsolete(g.spuPosition) ||
              normalizeProductPositionTier(baseSpuPos) === '淘汰' ||
              normalizeProductPositionTier(g.spuPosition) === '淘汰';
            row.countryData[c] = {
              group: g,
              availableStock: metric.colorAvailableStock,
              inTransitStock: metric.colorInTransitStock,
              sales: metric.colorSales,
              sales30d: metric.colorSales30d,
              sales90d,
              confirmedRatio: resolveDisplayedConfirmedRatio(c, g.spu, col, metric.confirmedRatio, metric.hasDraft),
              isUnconfirmed: isMaintainedColorUnconfirmed(c, g.spu, col),
              suggestedRatio: metric.suggestedRatio,
              newProductRatio: newProductRatioMap.get(`${c}__${g.spu.trim().toUpperCase()}__${col.trim()}`) ?? null,
              colorRatio7d: metric.colorRatio7d,
              colorRatio30d: metric.colorRatio30d,
              colorRatio90d: metric.colorRatio90d,
              lastPeriodRatio: metric.lastPeriodRatio,
              lastPeriodDivergence: metric.lastPeriodDivergence,
              lastPeriodDivergence7d: metric.lastPeriodDivergence7d ?? 0,
              lastPeriodDivergence30d: metric.lastPeriodDivergence30d ?? 0,
              isOverThreshold30d: metric.isOverDivergenceThreshold30d,
              threshold30dPercent: metric.threshold30dPercent,
              hasReferenceData: metric.hasReferenceData,
              hasReference7d: metric.hasReference7d,
              hasReference30d: metric.hasReference30d,
              hasReference90d: metric.hasReference90d,
              hasRatio: metric.confirmedRatio > 0 || metric.colorSales > 0,
              hasDraft: metric.hasDraft,
              hasOverride: g.hasOverride,
              isBalanced: isCountryObsolete ? true : g.isBalanced,
              isAllObsolete: isCountryObsolete,
              isObsoleteColor:
                metric.isObsolete ||
                isCountryObsolete ||
                isPositionObsolete(baseSpuPos) ||
                isPositionObsolete(baseProdPos) ||
                isPositionObsolete(pos) ||
                colSkus.some((s) => isPositionObsolete(s.productPosition) || isPositionObsolete(s.skuPosition) || s.isObsolete),
              position: pos,
              spuPosition: spuPos,
              productPosition: prodPos,
              isSpuPositionDraft: Boolean(spuDraft),
              isColorPositionDraft: Boolean(colorDraft),
              hitTemplate: hitTpl,
            };
            row.skusByCountry[c] = colSkus;
          }
        }
      });

      if (!retainedSkusByCountry && maintenanceData?.colors) {
        // 去重按大小写不敏感，展示保留源数据字面量：款号大小写不一致不另起一行。
        const rowKeyUpper = new Map<string, string>();
        for (const key of rowsMap.keys()) rowKeyUpper.set(key.toUpperCase(), key);
        for (const mc of maintenanceData.colors) {
          const spu = mc.spu?.trim();
          const color = mc.color?.trim();
          if (!spu || !color) continue;
          const countryName = mc.country as DecisionCountryName;
          const fakeSkuKey = buildMaintainedColorDraftKey(spu, color);
          const position = resolvePlaceholder(mc, countryDrafts[countryName] || {});
          if (!position) continue;
          const { effectiveRatio, hasDraft } = position;
          const rowKey = `${spu}__${color}`;
          // 底表占位行只承载没有真实货盘 SKU 的款色：定位为淘汰、或全局已开启「已过滤停售」时应隐藏，
          // 否则停售色会绕过顶部开关凭空出现在汇总表里。
          if (!includeDiscontinued && position.isObsoleteColor) continue;
          const existingKey = rowKeyUpper.get(rowKey.toUpperCase());
          if (!existingKey) {
            rowsMap.set(rowKey, {
              key: rowKey,
              spu,
              image: '',
              category: '',
              color,
              spuPosition: position.spuPosition,
              skuPosition: position.productPosition,
              countryData: {
                泰国: emptyCountryCell(spu, color, '泰国'),
                菲律宾: emptyCountryCell(spu, color, '菲律宾'),
                印度尼西亚: emptyCountryCell(spu, color, '印度尼西亚'),
                马来西亚: emptyCountryCell(spu, color, '马来西亚'),
                越南: emptyCountryCell(spu, color, '越南'),
              },
              skusByCountry: {
                泰国: [],
                菲律宾: [],
                印度尼西亚: [],
                马来西亚: [],
                越南: [],
              },
            });
            rowKeyUpper.set(rowKey.toUpperCase(), rowKey);
          }
          const row = rowsMap.get(existingKey ?? rowKey)!;
          if (ALLOCATION_COUNTRIES.includes(countryName)) {
            const cell = row.countryData[countryName];
            if (!cell.group) {
              cell.confirmedRatio = effectiveRatio;
              cell.isUnconfirmed = typeof effectiveRatio !== 'number';
              cell.newProductRatio = mc.newProductRatio ?? (newProductRatioMap.get(`${countryName}__${spu}__${color}`) ?? null);
              cell.hasRatio = (typeof effectiveRatio === 'number' && effectiveRatio > 0) || (typeof cell.newProductRatio === 'number' && cell.newProductRatio > 0);
              cell.position = position.spuPosition || position.productPosition || '未找到';
              cell.spuPosition = position.spuPosition;
              cell.productPosition = position.productPosition;
              cell.isObsoleteColor = position.isObsoleteColor || position.isDiscontinued;
              cell.isAllObsolete = cell.isObsoleteColor;
              if (hasDraft) {
                cell.hasDraft = true;
              }
            } else if (cell.newProductRatio === null || cell.newProductRatio === undefined) {
              cell.newProductRatio = mc.newProductRatio ?? (newProductRatioMap.get(`${countryName}__${spu}__${color}`) ?? null);
            }
          }
        }
      }

      return Array.from(rowsMap.values())
        // 停售/淘汰色跟随顶部「已过滤停售」开关：四国均无在售定位的款色不进入汇总表，
        // 避免已停售的色仍占据一行并显示解析不出的定位。
        .filter(
          (row) =>
            includeDiscontinued ||
            !ALLOCATION_COUNTRIES.every((c) => row.countryData[c].isAllObsolete),
        )
        .sort(
          (a, b) => a.spu.localeCompare(b.spu) || a.color.localeCompare(b.color),
        );
    }, [
      isSummaryMode,
      summaryCountryGroups,
      summaryGroupsBySpu,
      retainedSkusByCountry,
      getGroupColorDetails,
      includeDiscontinued,
      selectedPositionSet,
      findMatchingSizeCurveTemplate,
      newProductRatioMap,
      maintenanceData?.colors,
      countryDrafts,
      resolvePlaceholder,
      resolveDisplayedConfirmedRatio,
      isMaintainedColorUnconfirmed,
      spuTierDrafts,
      colorStatusDrafts,
      spuSavedTierMap,
      colorSavedStatusMap,
    ]);

    const summaryDivergentSpuSet = useMemo(() => {
      if (!isSummaryMode || !summaryAllColorRows.length) return new Set<string>();
      return resolveSummaryDivergentSpus(summaryAllColorRows, ALLOCATION_COUNTRIES);
    }, [isSummaryMode, summaryAllColorRows]);

    /** 单色单国是否待配平（已排除淘汰/未定位/无定位空比例等无需配平的情况）。 */
    const isSummaryCountryCellUnbalanced = useCallback(
      (c: (typeof summaryAllColorRows)[number]['countryData'][DecisionCountryName] | undefined) => {
        if (!c) return false;
        if (
          c.isBalanced ||
          c.isAllObsolete ||
          c.group?.isAllObsolete ||
          isPositionObsolete(c.spuPosition) ||
          isPositionObsolete(c.group?.spuPosition) ||
          isPositionObsolete(c.position) ||
          normalizeProductPositionTier(c.spuPosition || c.position || c.group?.spuPosition) === '淘汰'
        ) {
          return false;
        }
        if (c.group?.isUnpositioned && (c.group?.totalFinalRatio ?? 0) <= 0.0005) {
          return false;
        }
        const pos = normalizeProductPositionTier(c.spuPosition || c.position || c.group?.spuPosition);
        const hasActiveSku = c.group?.skus.some((s) => {
          const skuStatus = normalizeSkuPositionStatus(s.skuPosition || s.productPosition);
          const spuTier = normalizeProductPositionTier(s.spuPosition);
          return spuTier !== '未找到' || skuStatus === '保留';
        });
        if ((pos === '未找到' || !pos) && !hasActiveSku && (c.group?.totalFinalRatio ?? 0) <= 0.0005) {
          return false;
        }
        const isNonePosition = c.productPosition === '无' || c.group?.skus.every((s) => s.skuPosition === '无' || s.productPosition === '无');
        if (isNonePosition && ((c.group?.totalFinalRatio ?? 0) <= 0.0005 || c.confirmedRatio <= 0)) {
          return false;
        }
        return true;
      },
      [],
    );

    const summaryUnbalancedSpuSet = useMemo(() => {
      if (!isSummaryMode || !summaryAllColorRows.length) return new Set<string>();
      const marked = summaryAllColorRows.map((r) => ({
        spu: r.spu,
        countryData: Object.fromEntries(
          ALLOCATION_COUNTRIES.map((c) => [c, { isUnbalanced: isSummaryCountryCellUnbalanced(r.countryData[c]) }]),
        ),
      }));
      return resolveSummaryUnbalancedSpus(marked, ALLOCATION_COUNTRIES);
    }, [isSummaryMode, summaryAllColorRows, isSummaryCountryCellUnbalanced]);

    const summaryFilteredColorRows = useMemo(() => {
      if (!summaryAllColorRows.length) return [];
      const term = deferredSearchTerm.trim().toLowerCase();
      const filtered = summaryAllColorRows.filter((r) => {
        const countryCells = ALLOCATION_COUNTRIES.map((c) => r.countryData[c]);
        if (statusFilter === 'override' && !countryCells.some((c) => c.hasOverride))
          return false;
        if (statusFilter === 'auto' && countryCells.some((c) => c.hasOverride))
          return false;
        if (
          statusFilter === 'unbalanced' &&
          !summaryUnbalancedSpuSet.has(r.spu.trim().toUpperCase())
        )
          return false;
        if (statusFilter === 'hasDraft' && !countryCells.some((c) => c.hasDraft || c.isSpuPositionDraft || c.isColorPositionDraft))
          return false;
        if (
          statusFilter === 'divergent' &&
          !summaryDivergentSpuSet.has(r.spu.trim().toUpperCase())
        )
          return false;
        if (selectedPositionSet) {
          const spuTier = normalizeProductPositionTier(r.spuPosition);
          const skuTier = normalizeProductPositionTier(r.skuPosition);
          const hasPos =
            selectedPositionSet.has(spuTier) ||
            selectedPositionSet.has(skuTier) ||
            countryCells.some((c) =>
              selectedPositionSet.has(normalizeProductPositionTier(c.position)),
            );
          if (!hasPos) return false;
        }
        if (hasMoreRangeFilter) {
          const rowSales30d = countryCells.reduce((sum, c) => sum + (c.sales || 0), 0);
          const rowAvailable = countryCells.reduce(
            (sum, c) => sum + (c.availableStock || 0),
            0,
          );
          if (!matchesMoreRange(rowSales30d, rowAvailable)) return false;
        }
        if (!term) return true;
        return matchesColorSearchQuery(term, {
          spu: r.spu,
          color: r.color,
          skus: ALLOCATION_COUNTRIES.flatMap((c) => r.skusByCountry[c] || []),
        });
      });

      return keepStyleRowsTogether([...filtered].sort((a, b) => {
        const maxDivA = Math.max(
          ...ALLOCATION_COUNTRIES.map((c) => Math.abs(a.countryData[c].lastPeriodDivergence30d || 0)),
        );
        const maxDivB = Math.max(
          ...ALLOCATION_COUNTRIES.map((c) => Math.abs(b.countryData[c].lastPeriodDivergence30d || 0)),
        );
        const sumSalesA = ALLOCATION_COUNTRIES.reduce(
          (acc, c) => acc + a.countryData[c].sales30d,
          0,
        );
        const sumSalesB = ALLOCATION_COUNTRIES.reduce(
          (acc, c) => acc + b.countryData[c].sales30d,
          0,
        );
        const dir = sortOrder === 'asc' ? 1 : -1;
        if (sortBy === 'divergence') {
          if (Math.abs(maxDivB - maxDivA) > 0.0001) return (maxDivA - maxDivB) * dir;
          return (sumSalesA - sumSalesB) * dir;
        }
        if (sortBy === 'sales') {
          if (Math.abs(sumSalesB - sumSalesA) > 0.01) return (sumSalesA - sumSalesB) * dir;
          return a.spu.localeCompare(b.spu);
        }
        if (sortBy === 'firstOrderDate') {
          const valA = a.firstOrderDate?.trim();
          const valB = b.firstOrderDate?.trim();
          const inval = (v?: string) => !v || v === '-' || v === '—' || v === '未标注';
          if (inval(valA) && inval(valB)) return a.spu.localeCompare(b.spu);
          if (inval(valA)) return 1;
          if (inval(valB)) return -1;
          const tsA = Date.parse(valA!.replace(/[./]/g, '-'));
          const tsB = Date.parse(valB!.replace(/[./]/g, '-'));
          if (isNaN(tsA) && isNaN(tsB)) return a.spu.localeCompare(b.spu);
          if (isNaN(tsA)) return 1;
          if (isNaN(tsB)) return -1;
          if (tsA !== tsB) return (tsA - tsB) * dir;
          return a.spu.localeCompare(b.spu) || a.color.localeCompare(b.color);
        }
        if (sortBy === 'spu') {
          return sortOrder === 'desc'
            ? b.spu.localeCompare(a.spu) || b.color.localeCompare(a.color)
            : a.spu.localeCompare(b.spu) || a.color.localeCompare(b.color);
        }
        if (sortBy === 'unbalanced_first') {
          const isCellUnbalanced = (cell: (typeof a.countryData)[DecisionCountryName]) => {
            if (
              cell.isBalanced ||
              cell.isAllObsolete ||
              cell.group?.isAllObsolete ||
              isPositionObsolete(cell.spuPosition) ||
              isPositionObsolete(cell.group?.spuPosition) ||
              isPositionObsolete(cell.position) ||
              normalizeProductPositionTier(cell.spuPosition || cell.position || cell.group?.spuPosition) === '淘汰'
            ) {
              return false;
            }
            if (cell.group?.isUnpositioned && (cell.group?.totalFinalRatio ?? 0) <= 0.0005) {
              return false;
            }
            const pos = normalizeProductPositionTier(cell.spuPosition || cell.position || cell.group?.spuPosition);
            const hasActiveSku = cell.group?.skus.some((s) => {
              const skuStatus = normalizeSkuPositionStatus(s.skuPosition || s.productPosition);
              const spuTier = normalizeProductPositionTier(s.spuPosition);
              return spuTier !== '未找到' || skuStatus === '保留';
            });
            if ((pos === '未找到' || !pos) && !hasActiveSku && (cell.group?.totalFinalRatio ?? 0) <= 0.0005) {
              return false;
            }
            const isNonePosition = cell.productPosition === '无' || cell.group?.skus.every((s) => s.skuPosition === '无' || s.productPosition === '无');
            if (isNonePosition && ((cell.group?.totalFinalRatio ?? 0) <= 0.0005 || cell.confirmedRatio <= 0)) {
              return false;
            }
            return true;
          };
          const unbalA = ALLOCATION_COUNTRIES.some((c) => isCellUnbalanced(a.countryData[c]));
          const unbalB = ALLOCATION_COUNTRIES.some((c) => isCellUnbalanced(b.countryData[c]));
          if (unbalA !== unbalB) {
            return sortOrder === 'asc' ? (unbalA ? 1 : -1) : (unbalA ? -1 : 1);
          }
          return (sumSalesA - sumSalesB) * dir;
        }
        if (sortBy === 'override_first') {
          const ovrA = ALLOCATION_COUNTRIES.some((c) => a.countryData[c].hasOverride);
          const ovrB = ALLOCATION_COUNTRIES.some((c) => b.countryData[c].hasOverride);
          if (ovrA !== ovrB) {
            return sortOrder === 'asc' ? (ovrA ? 1 : -1) : (ovrA ? -1 : 1);
          }
          return (sumSalesA - sumSalesB) * dir;
        }
        return a.spu.localeCompare(b.spu) || a.color.localeCompare(b.color);
      }));
    }, [
      summaryAllColorRows,
      summaryDivergentSpuSet,
      summaryUnbalancedSpuSet,
      deferredSearchTerm,
      statusFilter,
      selectedPositionSet,
      sortBy,
      sortOrder,
      hasMoreRangeFilter,
      matchesMoreRange,
    ]);

    // 汇总的首色可能在某国未保留；整款操作放在该国第一个实际可见的色行。
    const firstCountryStyleRows = useMemo(() => {
      if (!retainedSkusByCountry) return undefined;
      const firstRows = new Map<DecisionCountryName, Map<string, number>>();
      for (const country of ALLOCATION_COUNTRIES) {
        const styles = new Map<string, number>();
        summaryFilteredColorRows.forEach((row, index) => {
          if (row.countryData[country].group && !styles.has(row.spu)) styles.set(row.spu, index);
        });
        firstRows.set(country, styles);
      }
      return firstRows;
    }, [retainedSkusByCountry, summaryFilteredColorRows]);

    const sizeDetailContext = useMemo(() => {
      if (!sizeDetailTarget) return null;
      if (sizeDetailTarget.mode === 'summary') {
        const row = summaryFilteredColorRows.find((r) => r.key === sizeDetailTarget.rowKey);
        return row ? { mode: 'summary' as const, row } : null;
      }
      const row = singleCountryColorRows.find((r) => r.key === sizeDetailTarget.rowKey);
      return row ? { mode: 'single' as const, row } : null;
    }, [singleCountryColorRows, sizeDetailTarget, summaryFilteredColorRows]);

    const editView: AllocationEditView = isSummaryMode ? 'summary' : viewMode;
    const editContainerRef = isSummaryMode ? summaryContainerRef : viewMode === 'table' ? tableScrollContainerRef : cardListContainerRef;
    const rememberEditAnchor = (key: string, index: number, country: DecisionCountryName, nextFocus?: EventTarget | null) => {
      const container = editContainerRef.current;
      if (!container || index < 0) return;
      const nextCell = getAllocationRatioFocusTarget(container, nextFocus);
      // 接续编辑优先保留目标单元格；转到其他控件时不滚动。
      if (nextFocus && nextFocus !== container && !nextCell) return;
      pendingEditAnchorRef.current = {
        key, index, view: editView, scope: deferredCountryScope, country,
        previousDrafts: countryDrafts[country], nextCell,
      };
    };

    useLayoutEffect(() => {
      const anchor = pendingEditAnchorRef.current;
      if (!anchor) return;
      const container = editContainerRef.current;
      if (!container || !isActive || anchor.view !== editView || anchor.scope !== countryScope ||
          (editView !== 'summary' && anchor.country !== selectedCountry)) {
        pendingEditAnchorRef.current = null;
        return;
      }
      // 等这次草稿真正进入已提交的排序结果，再消费锚点。
      if (countryDrafts[anchor.country] === anchor.previousDrafts) return;
      pendingEditAnchorRef.current = null;

      const nextCell = anchor.nextCell;
      if (nextCell && !canRestoreAllocationRatioFocus(nextCell)) return;
      const key = nextCell?.key ?? anchor.key;
      if (nextCell) {
        const row = getAllocationEditRow(container, key);
        if (row) {
          const rect = row.getBoundingClientRect();
          const viewport = container.getBoundingClientRect();
          if (rect.top < viewport.top || rect.bottom > viewport.bottom) centerAllocationRow(container, row, 'instant');
          focusAllocationRatioCell(row, nextCell.column);
          return;
        }
      }
      if (editView === 'summary') {
        const index = summaryFilteredColorRows.findIndex((item) => item.key === key && (nextCell || item.countryData[anchor.country].group));
        if (index >= 0 && (nextCell || index !== anchor.index)) {
          allocationGridRef.current?.scrollToRowIndex(index);
        }
        return;
      }
      if (editView === 'table') {
        const index = singleCountryColorRows.findIndex((item) => item.key === key);
        if (index >= 0 && (nextCell || index !== anchor.index)) {
          allocationGridRef.current?.scrollToRowIndex(index);
        }
        return;
      }
      const index = filteredAndSortedGroups.findIndex((group) => group.spu === key);
      if (index < 0 || index === anchor.index) return;
      const row = getAllocationEditRow(container, key);
      if (row) centerAllocationRow(container, row, 'instant');
    }, [isActive, editView, countryScope, selectedCountry, editContainerRef, countryDrafts,
      summaryFilteredColorRows, singleCountryColorRows, filteredAndSortedGroups]);

    // 目标款色自动精准滚动定位 (解决跨页跳转首次点击未滚动到位的问题)
    const performScrollToTarget = useCallback((spu: string, color?: string) => {
      const targetSpuUpper: string = spu.trim().toUpperCase();
      const targetColorTrim: string = color ? color.trim() : '';
      const container: HTMLDivElement | null = viewMode === 'card'
        ? cardListContainerRef.current
        : tableScrollContainerRef.current;
      if (!container) return false;
      // 对照属性值，避免将业务款号/颜色直接拼入 CSS selector。
      const candidates: NodeListOf<HTMLElement> = container.querySelectorAll<HTMLElement>('[data-spu]');
      const rows: HTMLElement[] = Array.from(candidates).filter(
        (element: HTMLElement) => element.dataset.spu?.trim().toUpperCase() === targetSpuUpper,
      );
      const rowEl: HTMLElement | undefined = rows.find(
        (element: HTMLElement) => targetColorTrim && element.dataset.color?.trim() === targetColorTrim,
      ) || rows[0];
      if (rowEl) {
        centerAllocationRow(container, rowEl, 'smooth');
        return true;
      }
      if (viewMode === 'table') {
        let index = -1;
        if (targetColorTrim) {
          index = singleCountryColorRows.findIndex(
            (r) =>
              r.spu.trim().toUpperCase() === targetSpuUpper &&
              r.color.trim() === targetColorTrim,
          );
        }
        if (index < 0) {
          index = singleCountryColorRows.findIndex(
            (r) => r.spu.trim().toUpperCase() === targetSpuUpper,
          );
        }
        if (index >= 0) {
          allocationGridRef.current?.scrollToRowIndex(index);
          return true;
        }
      }
      return false;
    }, [viewMode, singleCountryColorRows]);

    const performSummaryScrollToTarget = useCallback(
      (spu: string, color?: string) => {
        if (!summaryContainerRef.current) return false;
        const container = summaryContainerRef.current;
        const targetSpuUpper = spu.trim().toUpperCase();
        const targetColorTrim = color ? color.trim() : '';
        const candidates = container.querySelectorAll<HTMLElement>('[data-spu]');
        const rows = Array.from(candidates).filter(
          (element) => element.dataset.spu?.trim().toUpperCase() === targetSpuUpper,
        );
        const rowEl =
          rows.find((el) => targetColorTrim && el.dataset.color?.trim() === targetColorTrim) ||
          rows[0];
        if (rowEl) {
          centerAllocationRow(container, rowEl, 'smooth');
          return true;
        }
        let index = -1;
        if (targetColorTrim) {
          index = summaryFilteredColorRows.findIndex(
            (r) =>
              r.spu.trim().toUpperCase() === targetSpuUpper &&
              r.color.trim() === targetColorTrim,
          );
        }
        if (index < 0) {
          index = summaryFilteredColorRows.findIndex(
            (r) => r.spu.trim().toUpperCase() === targetSpuUpper,
          );
        }
        if (index >= 0) {
          allocationGridRef.current?.scrollToRowIndex(index);
          return true;
        }
        return false;
      },
      [summaryFilteredColorRows],
    );

    useEffect(() => {
      if (!isActive || !locateTarget || maintenanceLoading) return;
      if (handledLocateRequestRef.current === locateTarget.token) return;
      // 输入先回填；延迟搜索与新目标一致、结果已提交后，才允许滚动。
      if (deferredSearchTerm !== searchTerm || searchTerm.trim() !== locateTarget.spu) return;
      const targetUpper: string = locateTarget.spu.trim().toUpperCase();
      const targetItem: Item | undefined = items?.find((item: Item) =>
        String(item.cells.skuCode || item.cells.sku || item.id).trim().toUpperCase() === targetUpper,
      );
      const targetSpu: string = extractSpuCodeFromFocus(targetItem) || locateTarget.spu;
      const hasTarget: boolean = isSummaryMode
        ? summaryFilteredColorRows.some((row) => row.spu.toUpperCase() === targetSpu.toUpperCase())
        : filteredAndSortedGroups.some((group) => group.spu.toUpperCase() === targetSpu.toUpperCase());
      if (!hasTarget) return; // 数据迟到时保留待定位请求，由真实结果变化重试。
      const frame: number = requestAnimationFrame(() => {
        const located: boolean = isSummaryMode
          ? performSummaryScrollToTarget(targetSpu, locateTarget.color)
          : performScrollToTarget(targetSpu, locateTarget.color);
        if (located) handledLocateRequestRef.current = locateTarget.token;
      });
      return () => cancelAnimationFrame(frame);
    }, [
      isActive,
      locateTarget,
      maintenanceLoading,
      deferredSearchTerm,
      searchTerm,
      items,
      filteredAndSortedGroups,
      summaryFilteredColorRows,
      isSummaryMode,
      performScrollToTarget,
      performSummaryScrollToTarget,
    ]);

    const handleOpenSummarySkuDetail = useCallback(
      (target: SummarySkuDetailTarget) => {
        const { skuCode, spuCode, color, size, category, image } = target;
        let targetItem = (items || []).find(
          (it) =>
            it.cells.skuCode === skuCode ||
            it.cells.sku === skuCode ||
            it.id === skuCode,
        );
        if (!targetItem) {
          targetItem = {
            id: skuCode,
            cells: {
              skuCode,
              appSpu: spuCode,
              color,
              size,
              category,
              image,
            },
          };
        }
        setSelectedDetailItem(targetItem);
      },
      [items],
    );

    const handleColorRatioEdit = useCallback(
      (group: SpuAllocationGroup, colorName: string, ratio: number) => {
        const updates = applyColorLevelRatio(
          group,
          selectedCountry,
          colorName,
          ratio,
          undefined,
          undefined,
          { autoBalanceOthers: false, confirmedRatioLookup: confirmedRatioMap },
        );
        if (!updates || !handleBatchRatioChange(updates)) return false;
        toast.success(
          tf('已更新 {spu} - {color} 颜色比例为 {pct}%（待保存生效）', 'Updated color ratio for {spu} - {color} to {pct}% (pending save)', {
            spu: group.spu,
            color: colorName === '默认色' ? t('默认色', 'Default Color') : td(colorName),
            pct: (ratio * 100).toFixed(2),
          }),
        );
        return true;
      },
      [selectedCountry, confirmedRatioMap, handleBatchRatioChange, t, tf, td],
    );

    const handleCountryColorRatioEdit = useCallback(
      (
        country: DecisionCountryName,
        group: SpuAllocationGroup | null,
        colorName: string,
        ratio: number,
      ) => {
        if (!group) return false;
        const updates = applyColorLevelRatio(
          group,
          country,
          colorName,
          ratio,
          undefined,
          undefined,
          { autoBalanceOthers: false, confirmedRatioLookup: confirmedRatioMap },
        );
        if (!updates) return false;
        const retained = retainedSkusByCountry?.get(country);
        if (retained && Object.keys(updates).some((sku) => !retained.has(sku))) {
          toast.info(hiddenSkusNotice);
          return false;
        }
        setCountryDrafts((prev) => ({ ...prev, [country]: { ...prev[country], ...updates } }));
        toast.success(
          tf('已更新【{country}】{spu} - {color} 颜色比例为 {pct}%（待保存生效）', 'Updated color ratio for [{country}] {spu} - {color} to {pct}% (pending save)', {
            country: translateCountry(country),
            spu: group.spu,
            color: colorName === '默认色' ? t('默认色', 'Default Color') : td(colorName),
            pct: (ratio * 100).toFixed(2),
          }),
        );
        return true;
      },
      [confirmedRatioMap, retainedSkusByCountry, setCountryDrafts, hiddenSkusNotice, t, tf, td, translateCountry],
    );

    const touchesHiddenSkus = (updates: Record<string, AllocationDraftValue>, country: DecisionCountryName) => {
      const retained = retainedSkusByCountry?.get(country);
      return Boolean(retained && Object.keys(updates).some((sku) => !retained.has(sku)));
    };

    const stageColorTargets = (requests: Array<{ group: SpuAllocationGroup; country: DecisionCountryName; targets: Map<string, number> }>) => {
      if (access.isReadOnly) throw new Error(t('当前账号无编辑权限', 'Current account has no edit permission'));
      const updatesByCountry = new Map<DecisionCountryName, Record<string, AllocationDraftValue>>();
      requests.forEach(({ group, country, targets }) => {
        const updates = applyColorRatioTargets(group, country, targets, confirmedRatioMap);
        if (touchesHiddenSkus(updates, country)) throw new Error(hiddenSkusNotice);
        updatesByCountry.set(country, { ...updatesByCountry.get(country), ...updates });
      });
      setCountryDrafts((prev) => {
        const next = { ...prev };
        updatesByCountry.forEach((updates, country) => {
          next[country] = { ...prev[country], ...updates };
        });
        return next;
      });
      toast.success(t('已应用比例并配平，待保存或提交审批', 'Applied ratios and balanced, pending save or approval'));
    };

    const applyStyleReference = (group: SpuAllocationGroup, country: DecisionCountryName, period: '7d' | '30d' | '90d') => {
      const colorGroups = groupSkusByColor(group.skus);
      const metrics = calculateSpuColorMetrics(colorGroups, group.totalWeightedDailySales, reviewRule.divergenceThreshold);
      const sales = colorGroups.filter((_, index) => !metrics[index].isObsolete).reduce((sum, item) =>
        sum + item.skus.reduce((total, sku) => total + (period === '7d' ? sku.sales7d || 0 : period === '30d' ? sku.sales30d || 0 : sku.sales90d || 0), 0), 0);
      if (sales <= 0) { toast.info(t('该周期没有在售颜色销量，无法应用参考', 'No active color sales in this period to apply as reference')); return; }
      try {
        stageColorTargets([{ group, country, targets: new Map(metrics.filter((metric) => !metric.isObsolete)
          .map((metric) => [metric.colorName, period === '7d' ? metric.colorRatio7d : period === '30d' ? metric.colorRatio30d : metric.colorRatio90d])) }]);
      } catch (error) { toast.error(td((error as Error).message)); }
    };

    const jumpToPosition = (group: SpuAllocationGroup, color?: string) => {
      handleSelectSpu(group.spu, group);
      const targetSku = (color ? group.skus.find((s) => s.color === color) : null) || group.skus[0];
      const targetItem: Item = {
        id: targetSku?.sku || group.spu,
        cells: {
          appSpu: group.spu,
          spuCode: group.spu,
          color: color || '',
          skuCode: targetSku?.sku || '',
        },
      };
      openStyleColorPosition(targetItem);
    };

    const handleAutoBalanceCountrySpu = useCallback(
      (group: SpuAllocationGroup, country: DecisionCountryName) => {
        const updates = autoBalanceSpuGroup(group, confirmedRatioMap);
        if (touchesHiddenSkus(updates, country)) {
          toast.info(hiddenSkusNotice);
          return;
        }
        setCountryDrafts((prev) => {
          const cDrafts = { ...(prev[country] || {}) };
          Object.entries(updates).forEach(([sku, val]) => {
            cDrafts[sku] = val;
          });
          return { ...prev, [country]: cDrafts };
        });
        toast.success(tf('已为【{country}】{spu} 自动配平至 100.00%', 'Auto-balanced [{country}] {spu} to 100.00%', { country: translateCountry(country), spu: group.spu }));
      },
      [confirmedRatioMap, retainedSkusByCountry, setCountryDrafts, hiddenSkusNotice, tf, translateCountry],
    );

    const openAllocationContextMenu = ({
      x,
      y,
      spu,
      color,
      rowKey,
      group,
      country,
    }: {
      x: number;
      y: number;
      spu: string;
      color?: string;
      rowKey?: string;
      group?: SpuAllocationGroup | null;
      country?: DecisionCountryName;
    }) => {
      const targetCountry = country || selectedCountry;
      const targetGroup =
        group ||
        (isSummaryMode
          ? summaryCountryGroups?.[targetCountry]?.find((item) => item.spu === spu)
          : spuGroups.find((item) => item.spu === spu)) ||
        null;
      const customActions: MaintenanceContextMenuAction[] = [
        {
          key: 'only-spu',
          label: tf('筛选仅看此款 ({spu})', 'Filter to this style only ({spu})', { spu }),
          icon: Search,
          iconColor: 'text-primary',
          onSelect: () => {
            setSearchTerm(spu);
            setLocateTarget(null);
            setHighlightedRowKey(null);
          },
        },
      ];
      if (!access.isReadOnly && targetGroup && !targetGroup.isAllObsolete) {
        const countryLabel = translateCountry(targetCountry);
        customActions.push(
          {
            key: 'apply-30d',
            label: isSummaryMode
              ? tf('{country}整款应用 30d 参考', 'Apply 30D Ref to {country} Style', { country: countryLabel })
              : t('整款应用 30d 参考', 'Apply 30D Ref to Style'),
            icon: Sparkles,
            iconColor: 'text-primary',
            onSelect: () => applyStyleReference(targetGroup, targetCountry, '30d'),
          },
          {
            key: 'apply-7d',
            label: isSummaryMode
              ? tf('{country}整款应用 7d 参考', 'Apply 7D Ref to {country} Style', { country: countryLabel })
              : t('整款应用 7d 参考', 'Apply 7D Ref to Style'),
            icon: Sparkles,
            iconColor: 'text-blue-500',
            onSelect: () => applyStyleReference(targetGroup, targetCountry, '7d'),
          },
          {
            key: 'apply-90d',
            label: isSummaryMode
              ? tf('{country}整款应用 90d 参考', 'Apply 90D Ref to {country} Style', { country: countryLabel })
              : t('整款应用 90d 参考', 'Apply 90D Ref to Style'),
            icon: Sparkles,
            iconColor: 'text-emerald-500',
            onSelect: () => applyStyleReference(targetGroup, targetCountry, '90d'),
          },
          {
            key: 'auto-balance',
            label: isSummaryMode
              ? tf('{country}整款自动配平至 100%', 'Auto-balance {country} Style to 100%', { country: countryLabel })
              : t('整款自动配平至 100%', 'Auto-balance Style to 100%'),
            icon: Percent,
            iconColor: 'text-amber-600',
            disabled: targetGroup.isBalanced,
            onSelect: () => handleAutoBalanceCountrySpu(targetGroup, targetCountry),
          },
        );
      }
      if (rowKey && (isSummaryMode || viewMode === 'table')) {
        customActions.push({
          key: 'toggle-sizes',
          label: t('查看尺码派生明细', 'View Size Allocation Breakdown'),
          icon: ChevronRight,
          iconColor: 'text-muted-foreground',
          onSelect: () =>
            setSizeDetailTarget({
              mode: isSummaryMode ? 'summary' : 'single',
              rowKey,
            }),
        });
      }
      customActions.push({
        key: 'open-curves',
        label: t('查看尺码模板库', 'View Size Curve Templates'),
        icon: Layers,
        iconColor: 'text-indigo-500',
        onSelect: () => {
          handleSelectSpu(spu, targetGroup || undefined);
          setSizeCurveDrawerOpen(true);
        },
      });
      setContextMenuTarget({
        spu,
        color,
        x,
        y,
        customActions,
      });
    };

    const handleCountryChange = useCallback(
      (country: DecisionCountryName) => {
        startTransition(() => {
          setSelectedCountry(country);
        });
      },
      [startTransition],
    );

    const handleOpenSpuHierarchy = useCallback(
      (skuItem: SkuAllocationOverrideItem, group: SpuAllocationGroup) => {
        openSpuHierarchy({
          id: group.spu,
          cells: {
            appSpu: group.spu,
            skuCode: skuItem.sku,
            color: skuItem.color,
            size: skuItem.size,
          },
        });
      },
      [openSpuHierarchy],
    );

    const handleGridJumpToSpuHierarchy = useCallback(
      (spu: string, color?: string) => {
        handleSelectSpu(spu);
        openSpuHierarchy({ id: spu, cells: { appSpu: spu, color } });
      },
      [handleSelectSpu, openSpuHierarchy],
    );

    const handleSummaryOpenSizeCurve = useCallback(
      (spu: string, country: DecisionCountryName, group?: SpuAllocationGroup | null) => {
        setSelectedCountry(country);
        handleSelectSpu(spu, group || undefined);
        setSizeCurveDrawerOpen(true);
      },
      [handleSelectSpu],
    );

    const handleSingleOpenSizeCurve = useCallback(
      (spu: string, _country: DecisionCountryName, group?: SpuAllocationGroup | null) => {
        handleSelectSpu(spu, group || undefined);
        setSizeCurveDrawerOpen(true);
      },
      [handleSelectSpu],
    );

    const handleOpenSizeDrawer = useCallback((mode: 'summary' | 'single', rowKey: string) => {
      setSizeDetailTarget({ mode, rowKey });
    }, []);

    const handleOpenSkuDetail = useCallback(
      (skuItem: SkuAllocationOverrideItem, group: SpuAllocationGroup) => {
        let targetItem = (items || []).find(
          (it) =>
            it.cells.skuCode === skuItem.sku ||
            it.cells.sku === skuItem.sku ||
            it.id === skuItem.sku,
        );
        if (!targetItem) {
          targetItem = {
            id: skuItem.sku,
            cells: {
              skuCode: skuItem.sku,
              appSpu: skuItem.spu,
              color: skuItem.color,
              size: skuItem.size,
              category: group.category,
              image: group.image,
              productPosition: skuItem.productPosition,
              thaiSales7d: skuItem.sales7d,
              thaiSales30d: skuItem.sales30d,
              thaiDailySales: skuItem.weightedDailySales,
              thaiProductPosition: skuItem.productPosition,
            },
          };
        }
        setSelectedDetailItem(targetItem);
      },
      [items],
    );

    const closeDecisionDetail = useCallback(() => {
      setDetailDrawerClosing(true);
      setTimeout(() => {
        setDetailDrawerClosing(false);
        setSelectedDetailItem(null);
      }, 220);
    }, []);

    const activeCountryScopeCode =
      COUNTRY_NAME_TO_SCOPE[selectedCountry] || 'thai';
    const resolvedDecisionRow = useMemo(() => {
      if (!selectedDetailItem || !decisionRowsByLegacyId) return undefined;
      const skuCode = String(
        selectedDetailItem.cells.skuCode ||
          selectedDetailItem.cells.sku ||
          selectedDetailItem.id,
      );
      if (decisionRowsByLegacyId instanceof Map || 'get' in decisionRowsByLegacyId) {
        const decisionMap = decisionRowsByLegacyId as ReadonlyMap<string, DecisionRowV2>;
        return decisionMap.get(selectedDetailItem.id) || decisionMap.get(skuCode);
      }
      return (
        (decisionRowsByLegacyId as Record<string, DecisionRowV2>)[
          selectedDetailItem.id
        ] || (decisionRowsByLegacyId as Record<string, DecisionRowV2>)[skuCode]
      );
    }, [selectedDetailItem, decisionRowsByLegacyId]);

    return (
      <div className="config-placeholder-page allocation-config-page">
        {/* 0. 权限提示与配置变更记录 (阅读者只读 / 运营提交审批 / 管理员直接生效) */}
        <ConfigChangePanel
          domain="allocation"
          access={access}
          onRefreshData={refreshMaintenanceData}
          hideBar
          drawerOpen={configChangeDrawerOpen}
          onDrawerOpenChange={setConfigChangeDrawerOpen}
          onPendingCountChange={setPendingChangeCount}
        />
        {/* 1. 统一维护页工具栏：搜索 / 状态 / 更多(含定位) / 排序 / 小统计 + 右侧操作 */}
        <div className="allocation-config-toolbar shrink-0 sticky top-0 z-30">
          <MaintenanceToolbar
            searchValue={searchTerm}
            onSearchChange={(value) => {
              setSearchTerm(value);
              setLocateTarget(null);
              setHighlightedRowKey(null);
              if (!value.trim()) {
                clearFocus();
                setSelectedSpuCode(null);
                if (summaryContainerRef.current) summaryContainerRef.current.scrollTop = 0;
              }
            }}
            searchPlaceholder={t('搜索款号 / SKC / SKU / 颜色...', 'Search Style / SKC / SKU / Color...')}
            filters={
              <>
                <AllocationStatusFilterPopover
                  statusFilter={statusFilter}
                  onSelect={(val) =>
                    setStatusFilter(
                      val as 'all' | 'override' | 'auto' | 'unbalanced' | 'hasDraft' | 'divergent',
                    )
                  }
                  unbalancedCount={metrics.unbalancedSpus}
                  overrideCount={metrics.overrideSkus}
                  totalSpuCount={metrics.totalSpus}
                  divergentCount={metrics.divergentSpus}
                  draftCount={currentColorDiffs.length + positionDiffs.length || metrics.draftSpus}
                />
                <MoreFilterPopover
                  selectedPmcCategories={EMPTY_FILTER_LIST}
                  pmcCategories={EMPTY_FILTER_LIST}
                  onPmcChange={noopFilterChange}
                  selectedPositions={selectedPositions}
                  onPositionChange={setSelectedPositions}
                  sales30dMin={sales30dMin}
                  setSales30dMin={setSales30dMin}
                  sales30dMax={sales30dMax}
                  setSales30dMax={setSales30dMax}
                  availableMin={availableMin}
                  setAvailableMin={setAvailableMin}
                  availableMax={availableMax}
                  setAvailableMax={setAvailableMax}
                  onResetMore={handleResetMoreFilters}
                />
              </>
            }
            sort={
              <SortFilterPopover
                value={sortBy}
                sortOrder={sortOrder}
                onSortOrderChange={setSortOrder}
                options={[
                  { key: 'sales', label: t('30d销量', '30D Sales'), shortLabel: t('30d销量', '30D Sales') },
                  { key: 'firstOrderDate', label: t('首次下单顺序', 'First Order Sequence'), shortLabel: t('首次下单', 'First Order') },
                  { key: 'divergence', label: t('30d比例偏差', '30D Ratio Deviation'), shortLabel: t('30d偏差', '30D Dev.') },
                  { key: 'unbalanced_first', label: t('未配平款优先', 'Unbalanced First'), shortLabel: t('未配平优先', 'Unbalanced') },
                  { key: 'override_first', label: t('人工覆盖优先', 'Manual Override First'), shortLabel: t('人工覆盖优先', 'Overrides') },
                  { key: 'spu', label: t('款号字典序', 'Style Code A-Z'), shortLabel: t('款号字典序', 'Style A-Z') },
                ]}
                onChange={(val) => setSortBy(val as typeof sortBy)}
              />
            }
            stats={
              <>
                <span title={tf('货盘款式: {spus}款, SKU总数: {skus}', 'Styles: {spus}, Total SKUs: {skus}', { spus: nf(metrics.totalSpus), skus: nf(metrics.totalSkus) })}>
                  {t('款', 'Styles')} <b>{nf(metrics.totalSpus)}</b>
                </span>
                <span>
                  SKU <b>{nf(metrics.totalSkus)}</b>
                </span>
                <span className="alarm-text">
                  {t('未配平', 'Unbalanced')} <b>{nf(metrics.unbalancedSpus)}</b>
                </span>
                {isPending && (
                  <span role="status" className="inline-flex gap-1 items-center text-primary">
                    <Loader2 className="w-3 h-3 animate-spin" />{t('重算中', 'Recalculating')}
                  </span>
                )}
              </>
            }
            actions={
              <>
                {/* 单国模式：卡片视图 vs 表格视图（汇总模式固定展示完整列） */}
                {!isSummaryMode && (
                  <div className="flex items-center border border-border rounded-md p-0.5 bg-muted/40 shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewMode('card')}
                      className={`px-2 py-1 rounded text-xs flex items-center gap-1 transition-colors cursor-pointer ${
                        viewMode === 'card'
                          ? 'bg-background shadow-xs text-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                      title={t('卡片视图：款号选择 + 拖拽占比横条与拟合图', 'Card View: Style list + interactive ratio bar & fitting chart')}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>{t('卡片视图', 'Card View')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      className={`px-2 py-1 rounded text-xs flex items-center gap-1 transition-colors cursor-pointer ${
                        viewMode === 'table'
                          ? 'bg-background shadow-xs text-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                      title={t('表格视图（列表视图）：AG Grid 高密批量维护（款色维度）', 'Table View: AG Grid high-density bulk editing (Style & Color)')}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                      <span>{t('表格视图', 'Table View')}</span>
                    </button>
                  </div>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setThresholdDialogOpen(true)}
                  className="gap-1.5 text-xs px-3 text-foreground rounded-md transition-colors"
                  title={t('设置30d比例偏差告警阈值（≤3色 10%，>3色 5%）', 'Configure 30D ratio deviation alert thresholds (<=3 colors 10%, >3 colors 5%)')}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                  {t('偏离阈值', 'Deviation Thresholds')}
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSizeCurveDrawerOpen(true)}
                  className="gap-1.5 text-xs px-3 text-foreground rounded-md transition-colors"
                >
                  <Layers className="w-3.5 h-3.5 text-primary" />
                  {t('尺码模板', 'Size Curves')}
                </Button>

                <MaintenanceMoreMenu
                  onOpenAuditHistory={() => setAuditDrawerOpen(true)}
                  onExport={handleExportExcel}
                  exportLabel={isExporting ? t('正在导出...', 'Exporting...') : t('导出 Excel', 'Export Excel')}
                  exportDisabled={isExporting}
                  onOpenChangeRecords={() => setConfigChangeDrawerOpen(true)}
                  pendingCount={pendingChangeCount}
                  extraItems={
                    !access.isReadOnly ? (
                      <DropdownMenuItem
                        onClick={() => setAutoPositionDialogOpen(true)}
                        className="gap-2 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                        <span>{t('新品自动定位同步', 'New Product Auto-Positioning Sync')}</span>
                      </DropdownMenuItem>
                    ) : undefined
                  }
                />
              </>
            }
            onRefresh={() => void refreshMaintenanceData()}
            refreshing={maintenanceLoading}
          />
        </div>

        {/* 2. 主体工作区内容渲染 */}
        <div
          className={`allocation-config-content transition-opacity duration-200 ${
            isPending ? 'opacity-70 pointer-events-none' : 'opacity-100'
          }`}
        >
          {isSummaryMode ? (
            /* 2.1 汇总模式：AG Grid 紧凑五国对比 / 完整列工作簿 */
            <div className="border border-border rounded-lg bg-card overflow-hidden shadow-2xs flex-1 flex flex-col min-h-0">
              <div
                className="overflow-auto flex-1 min-h-0 flex flex-col"
                tabIndex={0}
                role="region"
                aria-label={t('颜色比例维护表', 'Color Ratio Maintenance Table')}
                ref={summaryContainerRef}
              >
                <AllocationWorkbookGrid
                  ref={allocationGridRef}
                  mode="summary"
                  selectedCountry={selectedCountry}
                  readOnly={access.isReadOnly}
                  loading={maintenanceLoading}
                  summaryRows={summaryFilteredColorRows}
                  singleRows={EMPTY_SINGLE_ALLOCATION_ROWS}
                  firstCountryStyleRows={firstCountryStyleRows}
                  highlightedRowKey={highlightedRowKey}
                  locateTargetSpu={locateTarget?.spu}
                  locateTargetColor={locateTarget?.color}
                  retainedSkusByCountry={retainedSkusByCountry}
                  onCommitSingleRatio={handleColorRatioEdit}
                  onCommitSummaryRatio={handleCountryColorRatioEdit}
                  onBatchPasteRatios={stageColorTargets}
                  onApplyStyleReference={applyStyleReference}
                  onAutoBalanceSpu={handleAutoBalanceCountrySpu}
                  onJumpToPosition={jumpToPosition}
                  onJumpToSpuHierarchy={handleGridJumpToSpuHierarchy}
                  onOpenSizeCurve={handleSummaryOpenSizeCurve}
                  onOpenSizeDrawer={handleOpenSizeDrawer}
                  onImagePreview={openImagePreview}
                  onImageHover={handleImageMouseEnter}
                  onImageHoverMove={handleImageMouseMove}
                  onImageHoverEnd={handleImageMouseLeave}
                  onEditSpuTier={handleEditSpuTier}
                  onRevertSpuTier={handleRevertSpuTier}
                  onEditColorStatus={handleEditColorStatus}
                  onRevertColorStatus={handleRevertColorStatus}
                  onOpenContextMenu={openAllocationContextMenu}
                />
              </div>
            </div>
         ) : filteredAndSortedGroups.length === 0 ? (
           <OperationalEmptyState className="spu-v2-empty">
             <PackageSearch
               size={32}
               style={{ opacity: 0.4, marginBottom: '6px' }}
             />
             <p className="text-xs">
               {t('未找到符合条件的款号，请调整搜索关键字或筛选条件。', 'No matching styles found. Try adjusting search keywords or filters.')}
             </p>
           </OperationalEmptyState>
          ) : viewMode === 'table' ? (
            /* 2.2 单国模式：AG Grid 高密批量维护表格视图 */
            <div className="border border-border rounded-lg bg-card overflow-hidden shadow-2xs flex-1 flex flex-col min-h-0">
              <div className="px-3 py-1 text-[11px] text-muted-foreground border-b border-border shrink-0">
                {t('单击比例格直接输入修改颜色比例，单击定位标签可调整款级/颜色定位；支持框选复制/粘贴，点击「N码」查看尺码派生明细。', 'Click ratio cells to edit color ratios, click position tags to adjust style/color positioning; supports range copy/paste, click "N sizes" to view size breakdown.')}
              </div>
              <div
                ref={tableScrollContainerRef}
                className="overflow-auto flex-1 min-h-0 flex flex-col"
                tabIndex={0}
                role="region"
                aria-label={t('颜色比例维护表', 'Color Ratio Maintenance Table')}
              >
                <AllocationWorkbookGrid
                  ref={allocationGridRef}
                  mode="single"
                  selectedCountry={selectedCountry}
                  readOnly={access.isReadOnly}
                  loading={maintenanceLoading}
                  summaryRows={EMPTY_SUMMARY_ALLOCATION_ROWS}
                  singleRows={singleCountryColorRows}
                  highlightedRowKey={highlightedRowKey}
                  locateTargetSpu={locateTarget?.spu}
                  locateTargetColor={locateTarget?.color}
                  retainedSkusByCountry={retainedSkusByCountry}
                  onCommitSingleRatio={handleColorRatioEdit}
                  onCommitSummaryRatio={handleCountryColorRatioEdit}
                  onBatchPasteRatios={stageColorTargets}
                  onApplyStyleReference={applyStyleReference}
                  onAutoBalanceSpu={handleAutoBalanceCountrySpu}
                  onJumpToPosition={jumpToPosition}
                  onJumpToSpuHierarchy={handleGridJumpToSpuHierarchy}
                  onOpenSizeCurve={handleSingleOpenSizeCurve}
                  onOpenSizeDrawer={handleOpenSizeDrawer}
                  onImagePreview={openImagePreview}
                  onImageHover={handleImageMouseEnter}
                  onImageHoverMove={handleImageMouseMove}
                  onImageHoverEnd={handleImageMouseLeave}
                  onEditSpuTier={handleEditSpuTier}
                  onRevertSpuTier={handleRevertSpuTier}
                  onEditColorStatus={handleEditColorStatus}
                  onRevertColorStatus={handleRevertColorStatus}
                  onOpenContextMenu={openAllocationContextMenu}
                />
              </div>
            </div>
          ) : (
            /* 2.3 图表透视模式：左右分栏独立滚动工作台 (参考图 9) */
            <div className="flex flex-col lg:grid lg:grid-cols-[minmax(276px,308px)_minmax(0,1fr)] xl:grid-cols-[minmax(300px,336px)_minmax(0,1fr)] gap-3 items-stretch flex-1 min-h-0">
              {/* 左侧款号列表 (Master SPU List) */}
              <div className="max-h-[248px] lg:max-h-none lg:h-full flex flex-col bg-card border border-border rounded-lg p-3 gap-2 overflow-hidden shadow-2xs">
                <div className="flex items-center justify-between pb-1 border-b border-border/50 shrink-0">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground font-semibold">
                    {t('SKU LIST 选择维护对象', 'STYLE LIST · SELECT TARGET')}
                  </span>
                  <span className="text-[10.5px] font-mono text-muted-foreground">
                    {tf('{count}款', '{count} styles', { count: nf(filteredAndSortedGroups.length) })}
                  </span>
                </div>

                <div ref={cardListContainerRef} className="overflow-y-auto flex-1 min-h-0 flex flex-col gap-1.5 pr-1">
                  {filteredAndSortedGroups.map((group) => {
                    const isSelected = selectedSpuCode === group.spu;
                    const effectivePct = (group.totalFinalRatio * 100).toFixed(
                      1,
                    );
                    const hasSalesAnomaly = divergentSpuSet.has(group.spu);
                    const balanceStatus = getAllocationBalanceStatus(group);

                    return (
                      <div
                        key={group.spu}
                        data-spu={group.spu}
                        data-allocation-edit-key={group.spu}
                        onClick={() => handleSelectSpu(group.spu, group)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          openAllocationContextMenu({
                            spu: group.spu,
                            group,
                            x: e.clientX,
                            y: e.clientY,
                          });
                        }}
                        className={`p-2 rounded-lg border transition-all cursor-pointer flex items-center gap-2 min-w-0 ${
                          isSelected
                            ? 'bg-primary/10 border-primary/40 shadow-xs ring-1 ring-primary/20'
                            : 'bg-card border-border/70 hover:bg-muted/40 hover:border-border'
                        }`}
                      >
                        {group.image ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openImagePreview(group.image!, group.spu);
                            }}
                            onMouseEnter={(e) =>
                              handleImageMouseEnter(e, group.image!, group.spu)
                            }
                            onMouseMove={handleImageMouseMove}
                            onMouseLeave={handleImageMouseLeave}
                            className="block w-8 h-8 rounded border border-border shrink-0 overflow-hidden p-0 bg-transparent cursor-zoom-in hover:scale-105 transition-transform"
                            title={t('点击查看大图', 'Click to preview')}
                          >
                            <SpuCardImage
                              src={group.image}
                              alt={group.spu}
                              size="thumb"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="w-8 h-8 rounded bg-muted border border-border flex items-center justify-center text-[10px] text-muted-foreground font-mono shrink-0">
                            -
                          </div>
                        )}
                        <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className="font-mono font-bold text-xs text-foreground truncate min-w-0"
                                title={group.spu}
                              >
                                {group.spu}
                              </span>
                              <div className="shrink-0 flex items-center">
                                <PositionBadge
                                  tier={
                                    group.spuPosition ||
                                    group.skus.find((s) => s.spuPosition && s.spuPosition !== '未找到' && s.spuPosition !== '-')?.spuPosition ||
                                    '未找到'
                                  }
                                  mini
                                />
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openSpuHierarchy({
                                    id: group.spu,
                                    cells: {
                                      appSpu: group.spu,
                                      skuCode: group.skus[0]?.sku,
                                      category: group.category,
                                    },
                                  });
                                }}
                                className="p-0.5 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors shrink-0"
                                title={tf('前往库销看板展开【{spu}】款色码分析', 'Open [{spu}] color-size breakdown in Inventory & Sales', { spu: group.spu })}
                              >
                                <ExternalLink className="w-3 h-3 text-primary" />
                              </button>
                            </div>
                            <span
                              className={`text-xs font-bold font-mono shrink-0 ${isSelected ? 'text-primary' : 'text-foreground'}`}
                            >
                              {effectivePct}%
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1.5 min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[10px] text-muted-foreground truncate min-w-0">
                                {td(group.category)} ·{' '}
                                {tf('{sales}件/天', '{sales} pcs/d', { sales: nf(Number(group.totalWeightedDailySales.toFixed(0))) })}
                              </span>
                              {hasSalesAnomaly && (
                                <span
                                  className="inline-flex items-center justify-center h-3.5 px-1.5 rounded text-[9px] font-sans font-semibold shrink-0 bg-destructive/14 text-destructive leading-none whitespace-nowrap"
                                  title={t('该款存在颜色30d比例偏差超阈值', 'This style has colors exceeding 30D ratio deviation threshold')}
                                >
                                  {t('30d偏离', '30D Dev.')}
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-sans font-medium shrink-0 whitespace-nowrap ${
                                balanceStatus === 'balanced'
                                  ? 'text-primary bg-primary/12'
                                  : balanceStatus === 'unbalanced'
                                    ? 'text-destructive bg-destructive/14'
                                    : 'text-muted-foreground bg-muted'
                              }`}
                            >
                              {getAllocationBalanceLabel(balanceStatus, locale)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 右侧工作区 (Detail Workbench) */}
              <div className="h-auto overflow-visible lg:h-full lg:min-h-0 flex flex-col gap-3 min-w-0 lg:overflow-hidden pr-0 lg:pr-1">
                {(() => {
                  const activeGroup =
                    filteredAndSortedGroups.find(
                      (g) => g.spu === selectedSpuCode,
                    ) || filteredAndSortedGroups[0];
                  if (!activeGroup) return null;
                  return (
                    <SpuAllocationVisualCard
                      key={activeGroup.spu}
                      group={activeGroup}
                      retainedSkuCodes={retainedSkus}
                      selectedCountry={selectedCountry}
                      divergenceThreshold={reviewRule.divergenceThreshold}
                      divergenceRule={reviewRule}
                      getNewProductRatio={(color) => newProductRatioMap.get(`${selectedCountry}__${activeGroup.spu.trim().toUpperCase()}__${color.trim()}`) ?? null}
                      getConfirmedRatio={(color) => confirmedRatioMap.get(`${selectedCountry}__${activeGroup.spu.trim().toUpperCase()}__${color.trim()}`) ?? null}
                      spuTierOverride={
                        spuTierDrafts[`${selectedCountry}|${activeGroup.spu.trim().toUpperCase()}`]?.tier ||
                        spuSavedTierMap.get(`${selectedCountry}|${activeGroup.spu.trim().toUpperCase()}`) ||
                        null
                      }
                      isSpuPositionDraft={Boolean(
                        spuTierDrafts[`${selectedCountry}|${activeGroup.spu.trim().toUpperCase()}`],
                      )}
                      getColorStatusState={(colorName) => {
                        const spuUpper = activeGroup.spu.trim().toUpperCase();
                        const colorTrimmed = colorName.trim();
                        const colorDraft = colorStatusDrafts[`${selectedCountry}|${spuUpper}|${colorTrimmed}`];
                        const colorSkus = activeGroup.skus.filter(
                          (s) => (s.color || '默认色') === colorName,
                        );
                        const baseStatus = resolveBaseColorStatusFromSkus(
                          colorSavedStatusMap.get(`${selectedCountry}|${spuUpper}|${colorTrimmed}`),
                          colorSkus,
                        );
                        return {
                          status: colorDraft?.status || baseStatus,
                          isDraft: Boolean(colorDraft),
                        };
                      }}
                      onEditSpuTier={handleEditSpuTier}
                      onRevertSpuTier={handleRevertSpuTier}
                      onEditColorStatus={handleEditColorStatus}
                      onRevertColorStatus={handleRevertColorStatus}
                      isExpanded={true}
                      onToggleExpand={() => {}}
                      className="h-auto lg:h-full flex flex-col lg:min-h-0"
                      readOnly={access.isReadOnly}
                      onApplyReference={(period) => applyStyleReference(activeGroup, selectedCountry, period)}
                      findSizeCurveTemplate={findMatchingSizeCurveTemplate}
                      onOpenPosition={(color) => jumpToPosition(activeGroup, color)}
                      onRatioChange={handleSingleRatioChange}
                      onBatchRatioChange={(updates, nextFocus) => {
                        if (handleBatchRatioChange(updates)) {
                          const index = filteredAndSortedGroups.findIndex((group) => group.spu === activeGroup.spu);
                          rememberEditAnchor(activeGroup.spu, index, selectedCountry, nextFocus);
                        }
                      }}
                      onAutoBalanceSpu={() => handleBatchRatioChange(autoBalanceSpuGroup(activeGroup, confirmedRatioMap))}
                      onRevertSpuDrafts={() => {
                        if (retainedSkus && activeGroup.skus.some(({ sku }) => !retainedSkus.has(sku) && currentDrafts[sku])) {
                          toast.info(hiddenSkusNotice);
                          return;
                        }
                        setCountryDrafts((prev) => {
                          const cDrafts = { ...(prev[selectedCountry] || {}) };
                          activeGroup.skus.forEach((s) => {
                            delete cDrafts[s.sku];
                          });
                          return { ...prev, [selectedCountry]: cDrafts };
                        });
                      }}
                      onOpenSkuDetail={handleOpenSkuDetail}
                      onOpenSpuHierarchy={handleOpenSpuHierarchy}
                      onImageClick={openImagePreview}
                    />
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* 表格点击「N码」或右键打开的轻量尺码派生明细弹窗（Portal 到 body 避免受页面卡片规则污染） */}
        {sizeDetailContext &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[1200] bg-black/45 flex items-center justify-center p-4 glass-modal-backdrop"
              onClick={() => setSizeDetailTarget(null)}
            >
              <div
                className="glass-modal-panel aw-size-detail-modal w-full max-w-6xl max-h-[84vh] bg-card border border-border rounded-lg shadow-xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={tf('{spu} {color} 尺码派生比例明细', '{spu} {color} size allocation breakdown', {
                  spu: sizeDetailContext.row.spu,
                  color: sizeDetailContext.row.color === '默认色' ? t('默认色', 'Default Color') : td(sizeDetailContext.row.color),
                })}
              >
                <div className="glass-modal-header flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30 shrink-0">
                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <span className="font-mono font-semibold text-sm text-foreground">
                      {sizeDetailContext.row.spu}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-muted font-medium">
                      {sizeDetailContext.row.color === '默认色' ? t('默认色', 'Default Color') : td(sizeDetailContext.row.color)}
                    </span>
                    {sizeDetailContext.mode === 'single' && (
                      <>
                        <span className="px-2 py-0.5 rounded border border-border bg-background/70 font-mono text-[11px]">
                          {translateCountry(selectedCountry)} · {t('颜色', 'Color')}{' '}
                          {formatAllocationRatioDisplay(
                            sizeDetailContext.row.confirmedRatio,
                            Boolean(sizeDetailContext.row.isUnconfirmed),
                            sizeDetailContext.row.hasDraft,
                            access.isReadOnly || Boolean(sizeDetailContext.row.isObsoleteColor),
                          )}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                            sizeDetailContext.row.hitTemplate
                              ? 'border-primary/30 bg-primary/10 text-primary'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {sizeDetailContext.row.hitTemplate
                            ? tf('命中模板: {segment}', 'Matched Curve: {segment}', { segment: td(sizeDetailContext.row.hitTemplate.sizeSegment) })
                            : t('无有效模板 · 暂停派生', 'No valid curve · Derivation paused')}
                        </span>
                      </>
                    )}
                    <span className="text-muted-foreground">
                      {t('尺码派生比例明细（颜色确认比例 × 生效尺码曲线）', 'Size Allocation Breakdown (Confirmed Color Ratio × Active Size Curve)')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSizeDetailTarget(null)}
                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label={t('关闭尺码派生明细', 'Close size allocation breakdown')}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="overflow-auto flex-1 min-h-0 p-3">
                  {sizeDetailContext.mode === 'summary' ? (() => {
                    const r = sizeDetailContext.row;
                    const allSizes = Array.from(
                      new Set(
                        ALLOCATION_COUNTRIES.flatMap((c) =>
                          (r.skusByCountry[c] || []).map((s) => s.size || '均码'),
                        ),
                      ),
                    ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
                    const countrySummaryMeta = SUMMARY_TABLE_COUNTRIES.map((countryItem) => {
                      const c = countryItem.country;
                      const cd = r.countryData[c];
                      const countrySkus = r.skusByCountry[c] || [];
                      const countryTpl = cd?.hitTemplate ?? null;
                      const countrySizes = (
                        retainedSkusByCountry
                          ? cd?.group?.skus.filter((item) => (item.color || '默认色') === r.color) ?? countrySkus
                          : countrySkus
                      )
                        .filter((it) => !it.isObsolete)
                        .map((it) => it.size || '均码');
                      const normTplWeights = countryTpl
                        ? normalizeSizeWeights(countrySizes, countryTpl).weights
                        : null;
                      const ratioText =
                        !cd || !cd.group
                          ? '-'
                          : formatAllocationRatioDisplay(
                              cd.confirmedRatio,
                              Boolean(cd.isUnconfirmed),
                              cd.hasDraft,
                              access.isReadOnly || cd.isAllObsolete,
                            );
                      return {
                        country: c,
                        label: translateCountry(c),
                        cd,
                        countrySkus,
                        countryTpl,
                        hasValidTemplate: Boolean(countryTpl),
                        normTplWeights,
                        ratioText,
                      };
                    });
                    return (
                      <table className="min-w-max w-full text-[11px] text-left border-collapse">
                        <thead>
                          <tr className="border-b border-border/60 text-muted-foreground">
                            <th className="py-2 px-3 sticky left-0 top-0 z-30 min-w-[74px] whitespace-nowrap aw-size-sticky-col">
                              {t('尺码', 'Size')}
                            </th>
                            {countrySummaryMeta.map((meta) => (
                              <th
                                key={meta.country}
                                className="py-2 px-3 sticky top-0 z-20 min-w-[216px] whitespace-nowrap border-l border-border/50 text-center"
                              >
                                <div className="flex items-center justify-center gap-1.5 text-foreground font-semibold">
                                  <span>{meta.label}</span>
                                  <span className="px-1.5 py-0.5 rounded border border-border/70 bg-background/60 font-mono text-[10px] font-medium text-muted-foreground">
                                    {!meta.cd || !meta.cd.group || (meta.cd.isUnconfirmed && !meta.cd.hasDraft)
                                      ? meta.ratioText
                                      : tf('颜色 {ratio}', 'Color {ratio}', { ratio: meta.ratioText })}
                                  </span>
                                </div>
                                {(!retainedSkusByCountry || meta.countrySkus.length > 0) && (
                                  <div
                                    className={`text-[10px] font-mono font-normal mt-0.5 ${
                                      meta.countryTpl
                                        ? 'text-primary/85'
                                        : 'text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {meta.countryTpl
                                      ? tf('命中模板: {segment}', 'Matched Curve: {segment}', { segment: td(meta.countryTpl.sizeSegment) })
                                      : t('无有效模板 · 暂停派生', 'No valid curve · Derivation paused')}
                                  </div>
                                )}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40 font-mono">
                          {allSizes.map((sz) => (
                            <tr key={sz} className="hover:bg-muted/20">
                              <td className="py-2 px-3 font-bold font-sans sticky left-0 z-10 min-w-[74px] whitespace-nowrap aw-size-sticky-col">
                                {sz === '均码' ? t('均码', 'One Size') : td(sz)}
                              </td>
                              {countrySummaryMeta.map((meta) => {
                                const sku = meta.countrySkus.find((s) => (s.size || '均码') === sz);
                                if (!sku) {
                                  return (
                                    <td
                                      key={meta.country}
                                      className="py-2 px-3 border-l border-border/50 text-center text-muted-foreground/50 whitespace-nowrap"
                                    >
                                      -
                                    </td>
                                  );
                                }
                                const tplWeight =
                                  meta.normTplWeights?.[sz] !== undefined
                                    ? meta.normTplWeights[sz] * 100
                                    : meta.countryTpl?.weights[normalizeAllocationSize(sz)];
                                const isPausedZero =
                                  !meta.hasValidTemplate &&
                                  sku.finalRatio <= 0.00001 &&
                                  !sku.isObsolete &&
                                  Boolean(meta.cd && !meta.cd.isUnconfirmed && meta.cd.confirmedRatio > 0);
                                return (
                                  <td
                                    key={meta.country}
                                    className="py-2 px-3 border-l border-border/50 whitespace-nowrap tabular-nums"
                                  >
                                    <div className="flex flex-col gap-0.5">
                                      <div className="flex items-center justify-between gap-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenSummarySkuDetail({
                                              skuCode: sku.sku,
                                              spuCode: r.spu,
                                              color: r.color,
                                              size: sz,
                                              category: r.category,
                                              image: r.image,
                                            })
                                          }
                                          className="text-primary hover:underline font-mono text-[10.5px] cursor-pointer whitespace-nowrap"
                                          title={t('点击查看 SKU 决策抽屉', 'Click to view SKU decision drawer')}
                                        >
                                          {sku.sku}
                                        </button>
                                        <span
                                          className={
                                            isPausedZero
                                              ? 'text-[11px] font-medium text-muted-foreground'
                                              : 'text-[11px] font-bold text-foreground'
                                          }
                                          title={isPausedZero ? t('缺少有效尺码曲线模板，暂不自动派生至 SKU', 'Missing valid size curve template; auto-derivation to SKU paused') : undefined}
                                        >
                                          {(sku.finalRatio * 100).toFixed(2)}%
                                          {isPausedZero && (
                                            <span className="ml-1 text-[9.5px] font-sans font-normal text-amber-600 dark:text-amber-400">
                                              {t('暂停', 'Paused')}
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                                        <span className="text-primary/80">
                                          {tf('模板 {weight}', 'Curve {weight}', { weight: tplWeight !== undefined ? `${Number(tplWeight).toFixed(1)}%` : '-' })}
                                        </span>
                                        <span>{tf('参考 {ratio}%', 'Ref {ratio}%', { ratio: (sku.autoRatio * 100).toFixed(2) })}</span>
                                      </div>
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    );
                  })() : (() => {
                    const row = sizeDetailContext.row;
                    return (
                      <table className="min-w-max w-full text-[11px] text-left border-collapse">
                        <thead>
                          <tr className="border-b border-border/60 text-muted-foreground">
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap">{t('尺码', 'Size')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap">{t('本地SKU', 'Local SKU')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-right font-mono">{t('可用库存', 'Available Stock')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-right font-mono">{t('在途库存', 'In-Transit Stock')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-right font-mono">{t('日销参考', 'Daily Sales Ref')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-right font-mono">{t('命中模板比例', 'Matched Curve %')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-right font-mono">{t('派生比例', 'Derived Ratio')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-right font-mono">{t('曲线建议比例', 'Curve Suggested %')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-center">{t('定位', 'Positioning')}</th>
                            <th className="py-2 px-2.5 sticky top-0 z-20 whitespace-nowrap text-center">{t('操作', 'Action')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40 font-mono">
                          {row.skus.map((sku) => (
                            <tr key={sku.sku} className="hover:bg-muted/20">
                              <td className="py-1.5 px-2.5 font-bold font-sans whitespace-nowrap">
                                {sku.size ? (sku.size === '均码' ? t('均码', 'One Size') : td(sku.size)) : t('均码', 'One Size')}
                              </td>
                              <td className="py-1.5 px-2.5 whitespace-nowrap">{sku.sku}</td>
                              <td className="py-1.5 px-2.5 text-right text-muted-foreground whitespace-nowrap">{nf(sku.availableStock)}</td>
                              <td className="py-1.5 px-2.5 text-right text-muted-foreground whitespace-nowrap">{nf(sku.inTransitStock)}</td>
                              <td className="py-1.5 px-2.5 text-right text-foreground/90 whitespace-nowrap">{nf(sku.weightedDailySales)}</td>
                              <td className="py-1.5 px-2.5 text-right text-primary font-semibold whitespace-nowrap">
                                {row.normWeights?.[sku.size || '均码'] !== undefined
                                  ? `${(row.normWeights[sku.size || '均码'] * 100).toFixed(2)}%`
                                  : row.hitTemplate?.weights[normalizeAllocationSize(sku.size || '均码')] !== undefined
                                    ? `${Number(row.hitTemplate.weights[normalizeAllocationSize(sku.size || '均码')]).toFixed(2)}%`
                                    : '-'}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-bold text-foreground whitespace-nowrap">
                                {(sku.finalRatio * 100).toFixed(2)}%
                              </td>
                              <td className="py-1.5 px-2.5 text-right text-muted-foreground whitespace-nowrap">
                                {(sku.autoRatio * 100).toFixed(2)}%
                              </td>
                              <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                                <PositionBadge tier={sku.productPosition || '-'} />
                              </td>
                              <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 px-2 text-[10px] text-primary"
                                  onClick={() => handleOpenSkuDetail(sku, row.group)}
                                >
                                  {t('决策抽屉', 'Decision')}
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    );
                  })()}
                </div>
              </div>
            </div>,
            document.body,
          )}

        <SizeCurveDrawer
          open={sizeCurveDrawerOpen}
          selectedCountry={selectedCountry}
          currentTemplateId={currentMatchingTemplateId}
          onClose={() => { setSizeCurveDrawerOpen(false); refreshMaintenanceData(); }}
        />

        <AllocationDiffDrawer
          open={diffDrawerOpen}
          onClose={() => setDiffDrawerOpen(false)}
          diffs={currentDiffs}
          positionDiffs={positionDiffs}
          country={isSummaryMode ? '多国汇总' : selectedCountry}
          groups={isSummaryMode && summaryCountryGroups ? ALLOCATION_COUNTRIES.flatMap((country) => summaryCountryGroups[country]) : spuGroups}
          resolveImage={resolveDrawerStyleImage}
          saving={isSaving}
          error={saveError}
          savingDomain={savingDomain}
          savingRequestId={savingRequestId}
          blockedReason={hiddenDraftsNotice}
          requiresApproval={!access.canApplyDirectly}
          onConfirmSave={handleConfirmSave}
          onRevertItem={handleRevertColorDraft}
          onRevertPositionItem={handleRevertPositionDiffItem}
          onReviewPositionItem={handleReviewPositionDiffItem}
        />

        <ConfigAuditDrawer
          open={auditDrawerOpen}
          defaultDomain="reorder-allocation"
          defaultCountry={isSummaryMode ? 'all' : selectedCountry}
          title={t('款色确认比例变更历史审计', 'Color Confirmed Ratio Audit History')}
          onClose={() => setAuditDrawerOpen(false)}
          resolveStyleImage={resolveAuditStyleImage}
          resolveSkcCode={resolveAuditSkcCode}
          onPreviewImage={openImagePreview}
          onImageHover={trackImageHover}
          onImageHoverEnd={clearImageHover}
        />

        <NewProductAutoPositionDialog
          open={autoPositionDialogOpen}
          onClose={() => setAutoPositionDialogOpen(false)}
          canExecute={access.canApplyDirectly}
          onSynced={() => void refreshMaintenanceData()}
        />

        {selectedDetailItem && (
          <SkuDecisionDetail
            item={selectedDetailItem}
            rows={items}
            countryScope={activeCountryScopeCode as CountryScope}
            configs={configs}
            decisionRow={resolvedDecisionRow}
            onClose={closeDecisionDetail}
            className={detailDrawerClosing ? 'is-closing' : ''}
          />
        )}

        {(currentDiffs.length > 0 || positionDiffs.length > 0) && (
          <DraftDock
            message={
              currentColorDiffs.length > 0 && positionDiffs.length > 0 ? (
                <>
                  {tf('待保存修改 {colors} 款色比例、{positions} 项定位', 'Pending: {colors} color ratios, {positions} positioning items', {
                    colors: nf(currentColorDiffs.length),
                    positions: nf(positionDiffs.length),
                  })}
                </>
              ) : positionDiffs.length > 0 ? (
                <>
                  {tf('待保存修改 {positions} 项定位', 'Pending: {positions} positioning items', {
                    positions: nf(positionDiffs.length),
                  })}
                </>
              ) : (
                <>
                  {tf('待保存修改 {colors} 款色', 'Pending: {colors} color ratios', {
                    colors: nf(currentColorDiffs.length),
                  })}
                </>
              )
            }
            hint={
              currentDiffs.length !== currentColorDiffs.length
                ? tf('（折合 {skus} SKU）', ' ({skus} SKUs)', { skus: nf(currentDiffs.length) })
                : undefined
            }
            discardLabel={t('放弃', 'Discard')}
            onDiscard={handleDiscardDrafts}
            commitLabel={access.canApplyDirectly ? t('保存生效 (管理员)', 'Save Changes (Admin)') : t('提交审批 (运营)', 'Submit for Approval (Ops)')}
            onCommit={() => setDiffDrawerOpen(true)}
          />
        )}

        <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
        <ImageHoverPreviewCard image={hoveredImage} />

        <ColorRatioThresholdDialog
          open={thresholdDialogOpen}
          onClose={() => setThresholdDialogOpen(false)}
          rule={reviewRule}
          onSave={updateReviewRule}
        />

        <MaintenanceContextMenu
          target={contextMenuTarget}
          onClose={() => setContextMenuTarget(null)}
          currentPage="reorderAllocationConfig"
        />
      </div>
    );
  });

export default ReorderAllocationConfigPage;
