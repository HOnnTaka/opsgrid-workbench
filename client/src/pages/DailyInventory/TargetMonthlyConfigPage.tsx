import React, {
  memo,
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAppBuildReloadGuard } from '@/hooks/use-app-build-update';
import {
  ChevronDown,
  CloudDownload,
  ExternalLink,
  SlidersHorizontal,
} from 'lucide-react';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';
import { logger } from '@/platform-kit/logger';
import { toast } from 'sonner';
import {
  MaintenanceContextMenu,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import type { Item, CountryScope } from './types';
import {
  parseCategory,
  type TargetMatrixItem,
  getSavedTargets,
  readTargetDraftState,
  saveTargetDraftState,
  clearTargetDrafts,
  clearSubmittedTargetDrafts,
  readTargetPositionDraftState,
  saveTargetPositionDraftState,
  clearTargetPositionDrafts,
  clearSubmittedTargetPositionDrafts,
  fetchPersistedTargets,
  buildTargetMatrix,
  retainedTargetRowKeys,
  calculateTargetDiffs,
  calculateTargetPositionDiffs,
  buildTargetPositionLocationUpdates,
  persistTargetUpdates,
  persistTargetPositionUpdates,
  exportTargetsToExcel,
  getRollingFourMonthMeta,
  TARGET_SORT_OPTIONS,
  type TargetSortField,
  sortTargetMatrixRows,
  fetchTargetCloudAutoSyncConfig,
  updateTargetCloudAutoSyncConfig,
} from './target-monthly-service';
import {
  COUNTRY_PROP_MAP,
  fetchStylePositionsFromBackend,
  getSavedStylePositions,
  resolveSpuBaseTier,
  type PositionTier,
  type StyleColorPositionItem,
} from './style-position-service';
import type { SortOrder } from '../../components/business-ui/SpuFilterPopovers/types';
import { TargetDiffDrawer } from './TargetDiffDrawer';
import {
  describeWriteDenial,
  notifyWriteDenial,
  useInventoryAccess,
} from '@client/src/hooks/use-inventory-access';
import { ConfigChangePanel } from '@client/src/components/business-ui/config-change-panel';
import { submitInventoryConfigChange } from './config-change-service';
import { MAINTENANCE_SAVED_MESSAGE } from '@shared/maintenance-batch';
import ConfigAuditDrawer, { type EnrichedConfigAuditLogEntry } from './ConfigAuditDrawer';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from './ImagePreviewModal';
import {
  buildStyleImageIndexFromItems,
  resolveStyleImageFromIndex,
} from './style-position-service';
import { useSkuFocus, useKeepAliveFocusConsumer } from './SkuFocusContext';
import {
  LeafCategoryFilterPopover,
  PositionFilterPopover,
  SortFilterPopover,
} from '../../components/business-ui/SpuFilterPopovers';
import { Popover, PopoverContent, PopoverTrigger } from '@client/src/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { buildTargetSpreadsheetUrl } from '@shared/target-sheet-sync';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import { normalizeProductPositionTier } from '@shared/daily-inventory-v2';
import { MaintenanceToolbar, MaintenanceMoreMenu } from './MaintenanceToolbar';
import './config-placeholder-page.css';
import { DraftDock } from './DraftDock';
import { buildTargetWorkbookSales, defaultTargetQuarterRange, TARGET_SITE_SCOPE, targetQuarterIndex, targetQuarters, targetWorkbookRowKey } from '@shared/target-workbook';
import { TargetWorkbookGrid, type WorkbookCell, type TargetWorkbookEdit, type TargetWorkbookTierEdit } from './TargetWorkbookGrid';
import { TargetCellHistory } from './TargetCellHistory';
import { TargetCloudSyncDialog } from './TargetCloudSyncDialog';
import { useTargetWorkbookSales } from './use-target-workbook-sales';

interface TargetMonthlyConfigPageProps {
  items?: Item[];
  allSheetItems?: Item[];
  snapshotVersion?: string;
  isActive?: boolean;
  countryScope?: CountryScope;
  onlyActiveSku?: boolean;
}

const SCOPE_TO_TARGET_COUNTRY: Record<string, string> = {
  thai: '泰国',
  philippines: '菲律宾',
  indonesia: '印度尼西亚',
  malaysia: '马来西亚',
  vietnam: '越南',
  summary: 'all',
};

const SCOPE_TO_LABEL: Record<string, string> = {
  thai: '泰国',
  philippines: '菲律宾',
  indonesia: '印度尼西亚',
  malaysia: '马来西亚',
  vietnam: '越南',
  summary: '多国汇总',
};

const POSITION_FILTER_OPTIONS = [
  { key: 'all', label: '全部定位' },
  { key: 'T0', label: 'T0 (大爆款)' },
  { key: 'T1', label: 'T1 (关键款)' },
  { key: 'T2', label: 'T2 (普通款)' },
  { key: '新品', label: '新品' },
  { key: '礼品', label: '礼品' },
  { key: '淘汰', label: '淘汰' },
  { key: '未找到', label: '未定位' },
];

const EMPTY_TARGET_DRAFTS: Record<string, number | null> = {};
const EMPTY_POSITION_DRAFTS: Record<string, PositionTier> = {};

const TARGET_STATUS_OPTIONS = [
  { key: 'all', label: '全部款式' },
  { key: 'has_target', label: '仅看已配目标款' },
  { key: 'no_target', label: '仅看未配目标款' },
  { key: 'has_draft', label: '仅看待保存草稿' },
];

const formatPmcCategory = (
  pmc: string | null | undefined,
  craft: string | null | undefined,
): string => {
  const val = pmc || craft || '';
  if (!val) return '';
  const cleaned = val.replace(/^工艺[:：\s]*/i, '').trim();
  return cleaned;
};

export const TargetMonthlyConfigPage: React.FC<TargetMonthlyConfigPageProps> =
  memo(
    ({
      items = [],
      allSheetItems,
      snapshotVersion,
      isActive = true,
      countryScope = 'thai',
      onlyActiveSku = false,
    }) => {
      const isSummary = countryScope === 'summary';
      const selectedCountry = SCOPE_TO_TARGET_COUNTRY[countryScope] || 'all';
      const countryLabel = SCOPE_TO_LABEL[countryScope] || '泰国';

      // 权限控制：阅读者只读，运营提交审批，管理员直接生效
      const access = useInventoryAccess('target');
      const readOnly = access.isReadOnly;
      const [changeRefreshToken, setChangeRefreshToken] = useState(0);

      // 守卫函数身份保持稳定，通过 ref 读取最新权限，避免陈旧闭包放开写权限
      const writeGuardRef = useRef({
        readOnly,
        loading: access.loading,
      });
      useEffect(() => {
        writeGuardRef.current = { readOnly, loading: access.loading };
      }, [access.loading, readOnly]);

      const { openSpuHierarchy, clearFocus } = useSkuFocus();
      const [searchKeyword, setSearchKeyword] = useState('');
      const [searchParams] = useSearchParams();
      const [contextMenuTarget, setContextMenuTarget] =
        useState<MaintenanceContextMenuTarget | null>(null);

      const navigationKey: string = useLocation().key;
      const applySearchTarget = useCallback((target: string) => {
        if (!target) return;
        setSearchKeyword(target);
        setSelectedCategories([]);
        setSelectedPmcCategories([]);
        setSelectedPositionFilter('all');
        setSelectedStatus('all');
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
              '',
          ).trim();
          applySearchTarget(spuCode);
        }, [applySearchTarget]),
      });
      const [quarterRange, setQuarterRange] = useState(defaultTargetQuarterRange);
      const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
      const [selectedPmcCategories, setSelectedPmcCategories] = useState<string[]>([]);
      const [selectedStatus, setSelectedStatus] = useState<string>('all');
      const [sortBy, setSortBy] = useState<TargetSortField>('sales');
      const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

      const [savedTargets, setSavedTargets] = useState(() => getSavedTargets());
      const [savedPositions, setSavedPositions] = useState<Record<string, StyleColorPositionItem>>(() =>
        getSavedStylePositions(),
      );
      const [positionsReady, setPositionsReady] = useState(false);
      const savedByKey = useMemo(() => new Map(Object.entries(savedTargets).map(([key, entry]) => [key.toUpperCase(), { key, entry }])), [savedTargets]);
      const [draftState, setDraftState] = useState(() => ({ country: selectedCountry, ...readTargetDraftState(selectedCountry) }));
      const activeDraftState = useMemo(
        () => draftState.country === selectedCountry ? draftState : readTargetDraftState(selectedCountry),
        [draftState, selectedCountry],
      );
      const drafts = readOnly ? EMPTY_TARGET_DRAFTS : activeDraftState.drafts;
      const { baselines } = activeDraftState;
      const updateDraftState = useCallback((country: string, state: ReturnType<typeof readTargetDraftState>) => {
        saveTargetDraftState(state, country);
        setDraftState({ country, ...state });
      }, []);
      const [positionDraftState, setPositionDraftState] = useState(() => ({
        country: selectedCountry,
        ...readTargetPositionDraftState(selectedCountry),
      }));
      const activePositionDraftState = useMemo(
        () =>
          positionDraftState.country === selectedCountry
            ? positionDraftState
            : readTargetPositionDraftState(selectedCountry),
        [positionDraftState, selectedCountry],
      );
      const positionDrafts = readOnly ? EMPTY_POSITION_DRAFTS : activePositionDraftState.drafts;
      const positionBaselines = activePositionDraftState.baselines;
      const updatePositionDraftState = useCallback(
        (country: string, state: ReturnType<typeof readTargetPositionDraftState>) => {
          saveTargetPositionDraftState(state, country);
          setPositionDraftState({ country, ...state });
        },
        [],
      );

      const savedByKeyRef = useRef(savedByKey);
      useEffect(() => {
        savedByKeyRef.current = savedByKey;
      }, [savedByKey]);

      const selectedCountryRef = useRef(selectedCountry);
      useEffect(() => {
        selectedCountryRef.current = selectedCountry;
      }, [selectedCountry]);

      const [diffDrawerOpen, setDiffDrawerOpen] = useState(false);
      const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
      const [configChangeDrawerOpen, setConfigChangeDrawerOpen] = useState(false);
      const [cloudSyncDialogOpen, setCloudSyncDialogOpen] = useState(false);
      const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
      const [autoSyncStatus, setAutoSyncStatus] = useState<'unknown' | 'error' | 'ready'>('unknown');
      const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean | null>(null);
      const [autoSyncSourceUrl, setAutoSyncSourceUrl] = useState(() => buildTargetSpreadsheetUrl());
      const [autoSyncLoading, setAutoSyncLoading] = useState(false);
      const [autoSyncSaving, setAutoSyncSaving] = useState(false);
      const autoSyncVersionRef = useRef(0);
      const autoSyncMutatingRef = useRef(0);
      const [pendingChangeCount, setPendingChangeCount] = useState(0);
      const [moreFilterOpen, setMoreFilterOpen] = useState(false);
      const [selectedPositionFilter, setSelectedPositionFilter] = useState('all');
      const [saving, setSaving] = useState(false);
      const [saveError, setSaveError] = useState('');
      const [savingDomain, setSavingDomain] = useState<'style-location' | 'target' | null>(null);
      const [savingRequestId, setSavingRequestId] = useState<string>();
      const [loading, setLoading] = useState(false);
      const [positionsLoading, setPositionsLoading] = useState(false);
      const { activeImage, openImagePreview, closeImagePreview } =
        useImagePreview();
      const { hoveredImage, trackImageHover, clearImageHover } =
        useImageHoverPreview();
      const [historyCell, setHistoryCell] = useState<WorkbookCell | null>(null);
      const historyKey = historyCell ? `${historyCell.row.key}|${historyCell.month}` : '';
      const historyTargetId = savedByKey.get(historyKey.toUpperCase())?.key ?? historyKey;
      const [targetReady, setTargetReady] = useState(false);
      const baseDate = useMemo(() => {
        let latestDate = '';
        for (const item of items) {
          const d = String(item.cells?.dataDate || item.cells?.snapshotDate || '');
          if (d && d > latestDate) latestDate = d;
        }
        return latestDate || new Date().toISOString().slice(0, 10);
      }, [items]);

      const { sales: workbookSales, error: salesError, retry: retrySales } = useTargetWorkbookSales(snapshotVersion, isActive);
      const localWorkbookSales = useMemo(
        () =>
          buildTargetWorkbookSales(
            snapshotVersion || 'local',
            baseDate,
            allSheetItems?.length ? allSheetItems : items,
            null,
          ),
        [snapshotVersion, baseDate, allSheetItems, items],
      );
      const effectiveWorkbookSales = workbookSales ?? localWorkbookSales;
      const salesByKey = useMemo(
        () => new Map(effectiveWorkbookSales.rows.map((row) => [targetWorkbookRowKey(row.spu, row.country), row])),
        [effectiveWorkbookSales],
      );
      const getWorkbookSales30d = useCallback((row: TargetMatrixItem) => salesByKey.get(targetWorkbookRowKey(row.spu, row.country))?.current.sales30d ?? 0, [salesByKey]);

      useEffect(() => {
        if (!diffDrawerOpen) setSaveError('');
      }, [diffDrawerOpen]);

      useEffect(() => {
        if (!isActive) {
          setAuditDrawerOpen(false);
          setHistoryCell(null);
          setDiffDrawerOpen(false);
          setSyncPopoverOpen(false);
          setCloudSyncDialogOpen(false);
          closeImagePreview();
        }
      }, [isActive, closeImagePreview]);

      const [firstQuarter, lastQuarter] = quarterRange;
      const quarters = useMemo(() => targetQuarters(firstQuarter, lastQuarter), [firstQuarter, lastQuarter]);
      const targetMonths = useMemo(() => quarters.flatMap((quarter) => quarter.months), [quarters]);
      const quarterOptions = useMemo(() => {
        const indices = new Set<number>(quarterRange);
        const [current] = defaultTargetQuarterRange();
        for (let i = current - 8; i <= current + 8; i++) indices.add(i);
        for (const month of [
          ...Object.keys(effectiveWorkbookSales.factors || {}),
          ...Object.keys(effectiveWorkbookSales.actualArchives || {}),
          ...Object.values(savedTargets).map((row) => row.targetMonth),
        ]) {
          const index = targetQuarterIndex(month);
          if (Number.isFinite(index)) indices.add(index);
        }
        return [...indices].sort((a, b) => a - b).map((index) => targetQuarters(index, index)[0]);
      }, [quarterRange, effectiveWorkbookSales, savedTargets]);

      const loadData = useCallback(async () => {
        try {
          setLoading(true);
          const data = await fetchPersistedTargets();
          setSavedTargets(data);
          setTargetReady(true);
          return true;
        } catch (err) {
          logger.warn('Failed to load persisted targets', err);
          toast.error('目标加载失败，当前仍显示上次数据，请刷新重试。');
          return false;
        } finally {
          setLoading(false);
        }
      }, []);

      const loadPositions = useCallback(async () => {
        try {
          setPositionsLoading(true);
          const positions = await fetchStylePositionsFromBackend();
          setSavedPositions(positions);
          setPositionsReady(true);
          return true;
        } catch (err) {
          logger.warn('Failed to load persisted style positions', err);
          toast.error('款式定位加载失败，当前仍显示上次数据，请刷新重试。');
          return false;
        } finally {
          setPositionsLoading(false);
        }
      }, []);

      const loadAutoSyncConfig = useCallback(async () => {
        if (writeGuardRef.current.readOnly || autoSyncMutatingRef.current > 0) return;
        const version = ++autoSyncVersionRef.current;
        try {
          setAutoSyncLoading(true);
          const config = await fetchTargetCloudAutoSyncConfig();
          if (version !== autoSyncVersionRef.current || autoSyncMutatingRef.current > 0) return;
          setAutoSyncEnabled(Boolean(config.enabled));
          setAutoSyncStatus('ready');
          if (config.sourceUrl) setAutoSyncSourceUrl(config.sourceUrl);
        } catch (err) {
          if (version !== autoSyncVersionRef.current || autoSyncMutatingRef.current > 0) return;
          setAutoSyncStatus((prev) => (prev === 'ready' ? prev : 'error'));
          logger.warn('Failed to load target cloud auto-sync config', err);
        } finally {
          if (version === autoSyncVersionRef.current) setAutoSyncLoading(false);
        }
      }, []);

      const handleToggleAutoSync = useCallback(async (nextEnabled: boolean) => {
        if (!access.canApplyDirectly) {
          notifyWriteDenial(access);
          return;
        }
        if (autoSyncStatus !== 'ready' || autoSyncEnabled === null) return;
        const prev = autoSyncEnabled;
        setAutoSyncEnabled(nextEnabled);
        setAutoSyncSaving(true);
        autoSyncMutatingRef.current += 1;
        autoSyncVersionRef.current += 1;
        try {
          const updated = await updateTargetCloudAutoSyncConfig(nextEnabled);
          setAutoSyncEnabled(Boolean(updated.enabled));
          setAutoSyncStatus('ready');
          if (updated.sourceUrl) setAutoSyncSourceUrl(updated.sourceUrl);
          toast.success(updated.enabled ? '已开启云表自动同步' : '已关闭云表自动同步');
        } catch (err) {
          setAutoSyncEnabled(prev);
          logger.warn('Failed to update target cloud auto-sync config', err);
          toast.error('更新云表自动同步开关失败，请稍后重试。');
        } finally {
          autoSyncMutatingRef.current = Math.max(0, autoSyncMutatingRef.current - 1);
          autoSyncVersionRef.current += 1;
          setAutoSyncSaving(false);
          if (autoSyncMutatingRef.current === 0) {
            void loadAutoSyncConfig();
          }
        }
      }, [access, autoSyncStatus, autoSyncEnabled, loadAutoSyncConfig]);

      useEffect(() => {
        void loadData();
        void loadPositions();
      }, [loadData, loadPositions]);

      useEffect(() => {
        if (!readOnly) {
          void loadAutoSyncConfig();
        }
      }, [readOnly, loadAutoSyncConfig]);

      const wasActiveRef = useRef(isActive);
      useEffect(() => {
        if (!wasActiveRef.current && isActive) {
          setPositionDraftState({
            country: selectedCountryRef.current,
            ...readTargetPositionDraftState(selectedCountryRef.current),
          });
          void loadData();
          void loadPositions();
          if (!readOnly) {
            void loadAutoSyncConfig();
          }
        }
        wasActiveRef.current = isActive;
      }, [isActive, readOnly, loadData, loadPositions, loadAutoSyncConfig]);

      const rollingMeta = useMemo(() => {
        return getRollingFourMonthMeta(baseDate);
      }, [baseDate]);

      const rawMatrixRows = useMemo(() => {
        return buildTargetMatrix(
          items,
          savedTargets,
          drafts,
          selectedCountry,
          '',
          targetMonths,
          baseDate,
          onlyActiveSku ? retainedTargetRowKeys(items) : undefined,
        );
      }, [items, savedTargets, drafts, selectedCountry, targetMonths, baseDate, onlyActiveSku]);

      // 品类对齐款色码分析页第三级末尾品类统计（含计数）
      const leafCategoryStats = useMemo(() => {
        const map = new Map<string, number>();
        rawMatrixRows.forEach((r) => {
          const leaf =
            r.leafCategory ||
            (r.category ? parseCategory(r.category).leaf : '') ||
            '未分类';
          map.set(leaf, (map.get(leaf) || 0) + 1);
        });
        return Array.from(map.entries())
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count);
      }, [rawMatrixRows]);

      // 工艺对齐 PMC 分类（返单类型）
      const availableCrafts = useMemo(() => {
        const set = new Set<string>();
        rawMatrixRows.forEach((r) => {
          const pmc = formatPmcCategory(r.pmcCategory, r.craft);
          if (pmc) set.add(pmc);
        });
        return Array.from(set).sort();
      }, [rawMatrixRows]);

      // 目标配置状态统计计数
      const targetStatusCounts = useMemo(() => {
        let hasTarget = 0;
        let noTarget = 0;
        let hasDraft = 0;
        rawMatrixRows.forEach((r) => {
          const hasAnyTarget = targetMonths.some((m) => r.monthlyTargets[m] != null);
          if (hasAnyTarget) hasTarget++;
          else noTarget++;
          if (targetMonths.some((m) => `${r.spu}|${r.country}|${m}` in drafts)) {
            hasDraft++;
          }
        });
        return {
          all: rawMatrixRows.length,
          has_target: hasTarget,
          no_target: noTarget,
          has_draft: hasDraft,
        };
      }, [rawMatrixRows, targetMonths, drafts]);

      // 大小写不敏感的 SPU -> Item 映射，确保点击跳转、查看详情与定位筛选 100% 精确命中
      const spuToItemMap = useMemo(() => {
        const map = new Map<string, Item>();
        items.forEach((it) => {
          const spu = String(
            it.cells?.appSpu ||
              String(it.cells?.spuCode || '').split('-')[0] ||
              '',
          ).trim();
          if (spu) {
            const upper = spu.toUpperCase();
            if (!map.has(upper)) {
              map.set(upper, it);
            }
          }
        });
        return map;
      }, [items]);

      const getSavedTier = useCallback(
        (spu: string, country: TargetMatrixItem['country']): PositionTier => {
          if (positionsReady || Object.keys(savedPositions).length > 0) {
            return resolveSpuBaseTier(spu, COUNTRY_PROP_MAP[country], savedPositions);
          }
          const scope = TARGET_SITE_SCOPE[country];
          const field = INVENTORY_SCOPE_FIELDS[scope].spuPosition;
          return normalizeProductPositionTier(
            field ? spuToItemMap.get(spu.toUpperCase())?.cells?.[field] : null,
          ) as PositionTier;
        },
        [positionsReady, savedPositions, spuToItemMap],
      );

      const getTier = useCallback(
        (row: TargetMatrixItem): PositionTier => {
          const draftTier =
            positionDrafts[row.key] ??
            Object.entries(positionDrafts).find(
              ([k]) => k.toUpperCase() === row.key.toUpperCase(),
            )?.[1];
          if (draftTier) return draftTier;
          return getSavedTier(row.spu, row.country);
        },
        [positionDrafts, getSavedTier],
      );

      const filteredMatrixRows = useMemo(() => {
        let list = rawMatrixRows;

        if (searchKeyword && searchKeyword.trim()) {
          const kw = searchKeyword.trim().toLowerCase();
          const keywords = kw.split(/[,\s]+/).filter(Boolean);
          list = list.filter((r) =>
            keywords.some(
              (k) =>
                r.spu.toLowerCase().includes(k) ||
                r.country.toLowerCase().includes(k) ||
                (r.craft && r.craft.toLowerCase().includes(k)) ||
                (r.pmcCategory && r.pmcCategory.toLowerCase().includes(k)) ||
                (r.leafCategory && r.leafCategory.toLowerCase().includes(k)) ||
                (r.category && r.category.toLowerCase().includes(k)),
            ),
          );
        }

        // 第三级末尾品类筛选 (支持多选)
        if (selectedCategories.length > 0) {
          list = list.filter((r) => {
            const leaf =
              r.leafCategory ||
              (r.category ? parseCategory(r.category).leaf : '') ||
              '未分类';
            return selectedCategories.includes(leaf);
          });
        }

        // 定位筛选 (定位来自原始物料的 SPU 定位字段)
        if (selectedPositionFilter !== 'all') {
          const targets = selectedPositionFilter.split(',');
          list = list.filter((r) => {
            const tier = getTier(r);
            return targets.includes(tier);
          });
        }

        // PMC 分类筛选 (支持多选)
        if (selectedPmcCategories.length > 0) {
          list = list.filter((r) => {
            const pmc = formatPmcCategory(r.pmcCategory, r.craft);
            return selectedPmcCategories.includes(pmc);
          });
        }

        if (selectedStatus === 'has_target') {
          list = list.filter((r) => targetMonths.some((m) => r.monthlyTargets[m] != null));
        } else if (selectedStatus === 'no_target') {
          list = list.filter((r) => targetMonths.every((m) => r.monthlyTargets[m] == null));
        } else if (selectedStatus === 'has_draft') {
          list = list.filter((r) =>
            targetMonths.some((m) => `${r.spu}|${r.country}|${m}` in drafts),
          );
        }

        // 多维排序：汇总模式保持同一款号下各国连续，单国模式按行排序
        return sortTargetMatrixRows(
          list,
          sortBy,
          isSummary,
          rollingMeta.currentMonthKey,
          drafts,
          targetMonths,
          sortOrder,
          getWorkbookSales30d,
        );
      }, [
        rawMatrixRows,
        searchKeyword,
        selectedCategories,
        selectedPositionFilter,
        getTier,
        selectedPmcCategories,
        selectedStatus,
        targetMonths,
        drafts,
        sortBy,
        sortOrder,
        isSummary,
        rollingMeta.currentMonthKey,
        getWorkbookSales30d,
      ]);

      const hasActiveFilters =
        Boolean(searchKeyword.trim()) ||
        selectedCategories.length > 0 ||
        selectedPositionFilter !== 'all' ||
        selectedPmcCategories.length > 0 ||
        selectedStatus !== 'all' ||
        sortBy !== 'sales' ||
        sortOrder !== 'desc';

      const handleResetFilters = () => {
        setSearchKeyword('');
        setSelectedCategories([]);
        setSelectedPositionFilter('all');
        setSelectedPmcCategories([]);
        setSelectedStatus('all');
        setSortBy('sales');
        setSortOrder('desc');
      };

      const moreFilterActiveCount =
        (selectedStatus !== 'all' ? 1 : 0) + selectedPmcCategories.length;

      const handleHeaderSort = useCallback(
        (column: 'spu' | 'sales' | 'daily' | 'current_month' | 'target') => {
          if (sortBy === column) {
            setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
          } else {
            setSortBy(column);
            setSortOrder(column === 'spu' ? 'asc' : 'desc');
          }
        },
        [sortBy],
      );

      const handleJumpToSpuHierarchy = useCallback(
        (spu: string) => {
          const foundItem = spuToItemMap.get(spu.trim().toUpperCase());
          if (foundItem) {
            openSpuHierarchy(foundItem);
          } else {
            const virtualItem: Item = {
              id: spu,
              cells: { appSpu: spu, spuCode: spu },
            };
            openSpuHierarchy(virtualItem);
          }
        },
        [spuToItemMap, openSpuHierarchy],
      );

      const styleCount = useMemo(() => new Set(filteredMatrixRows.map((row) => row.spu)).size, [filteredMatrixRows]);

      const diffItems = useMemo(() => {
        return readOnly ? [] : calculateTargetDiffs(savedTargets, drafts, baselines);
      }, [savedTargets, drafts, baselines, readOnly]);

      const positionDiffs = useMemo(() => {
        return readOnly
          ? []
          : calculateTargetPositionDiffs(getSavedTier, positionDrafts, positionBaselines);
      }, [readOnly, getSavedTier, positionDrafts, positionBaselines]);

      const draftTierKeys = useMemo(
        () => new Set(positionDiffs.map((diff) => diff.key.toUpperCase())),
        [positionDiffs],
      );

      const totalDraftCount = diffItems.length + positionDiffs.length;
      useAppBuildReloadGuard(saving || autoSyncSaving ? '月度目标正在保存，请稍后再刷新。'
        : isActive && totalDraftCount > 0 ? '月度目标有未保存的修改，请先保存或撤销。' : undefined);

      const spuImageMap = useMemo(() => {
        const map: Record<string, string | null> = {};
        rawMatrixRows.forEach((row) => {
          const key = row.spu.toUpperCase();
          if (!map[key] && row.image) map[key] = row.image;
        });
        for (const item of allSheetItems?.length ? allSheetItems : items) {
          const spu = String(
            item.cells?.appSpu || String(item.cells?.spuCode || '').split('-')[0] || '',
          ).trim().toUpperCase();
          const img = typeof item.cells?.image === 'string' ? item.cells.image.trim() : '';
          if (spu && img && !map[spu]) map[spu] = img;
        }
        return map;
      }, [rawMatrixRows, allSheetItems, items]);

      const auditStyleImageIndex = useMemo(
        () => buildStyleImageIndexFromItems(allSheetItems?.length ? allSheetItems : items, spuImageMap),
        [allSheetItems, items, spuImageMap],
      );
      const resolveAuditStyleImage = useCallback(
        (log: EnrichedConfigAuditLogEntry) =>
          resolveStyleImageFromIndex(auditStyleImageIndex, {
            spu: log.spu,
            sku: log.sku,
          }),
        [auditStyleImageIndex],
      );

      const handleRevertDiffItem = useCallback(
        (key: string) => {
          if (writeGuardRef.current.readOnly) {
            notifyWriteDenial(writeGuardRef.current);
            return;
          }
          const country = selectedCountryRef.current;
          const state = readTargetDraftState(country);
          delete state.drafts[key];
          delete state.baselines[key];
          updateDraftState(country, state);
        },
        [updateDraftState],
      );

      const handleReviewDiffItem = useCallback((key: string, reviewedValue: number | null) => {
        if (writeGuardRef.current.readOnly || writeGuardRef.current.loading) return;
        const country = selectedCountryRef.current;
        const state = readTargetDraftState(country);
        if (!Object.prototype.hasOwnProperty.call(state.drafts, key)) return;
        state.baselines[key] = reviewedValue;
        updateDraftState(country, state);
      }, [updateDraftState]);

      const handleRevertPositionDiffItem = useCallback(
        (key: string) => {
          if (writeGuardRef.current.readOnly) {
            notifyWriteDenial(writeGuardRef.current);
            return;
          }
          const country = selectedCountryRef.current;
          const state = readTargetPositionDraftState(country);
          delete state.drafts[key];
          delete state.baselines[key];
          updatePositionDraftState(country, state);
        },
        [updatePositionDraftState],
      );

      const handleReviewPositionDiffItem = useCallback(
        (key: string, reviewedTier: PositionTier) => {
          if (writeGuardRef.current.readOnly || writeGuardRef.current.loading) return;
          const country = selectedCountryRef.current;
          const state = readTargetPositionDraftState(country);
          if (!Object.prototype.hasOwnProperty.call(state.drafts, key)) return;
          state.baselines[key] = reviewedTier;
          updatePositionDraftState(country, state);
        },
        [updatePositionDraftState],
      );

      const handleEditTier = useCallback(
        ({ row, tier }: TargetWorkbookTierEdit) => {
          if (writeGuardRef.current.readOnly || writeGuardRef.current.loading) {
            notifyWriteDenial(writeGuardRef.current);
            return;
          }
          if (!positionsReady) {
            toast.error('款式定位数据尚未加载，请刷新后重试。');
            return;
          }
          const country = selectedCountryRef.current;
          const state = readTargetPositionDraftState(country);
          const currentSaved = getSavedTier(row.spu, row.country);
          if (tier === currentSaved) {
            delete state.drafts[row.key];
            delete state.baselines[row.key];
          } else {
            if (!Object.prototype.hasOwnProperty.call(state.drafts, row.key)) {
              state.baselines[row.key] = currentSaved;
            }
            state.drafts[row.key] = tier;
          }
          updatePositionDraftState(country, state);
        },
        [positionsReady, getSavedTier, updatePositionDraftState],
      );

      const handleRevertTier = useCallback(
        (row: TargetMatrixItem) => {
          handleRevertPositionDiffItem(row.key);
        },
        [handleRevertPositionDiffItem],
      );

      const handleGridEdits = useCallback((updates: TargetWorkbookEdit[]) => {
        if (writeGuardRef.current.readOnly || writeGuardRef.current.loading) {
          notifyWriteDenial(writeGuardRef.current);
          return;
        }
        if (!targetReady) {
          toast.error('目标数据尚未加载，请刷新后重试。');
          return;
        }
        const savedByKey = savedByKeyRef.current;
        const country = selectedCountryRef.current;
        const state = readTargetDraftState(country);
        for (const { row, month, value, original } of updates) {
          const rowKey = `${row.key}|${month}`;
          const saved = savedByKey.get(rowKey.toUpperCase());
          const key = saved?.key ?? rowKey;
          const current = saved?.entry.targetSales ?? null;
          if (value === current) {
            delete state.drafts[key];
            delete state.baselines[key];
          } else {
            if (!Object.prototype.hasOwnProperty.call(state.drafts, key)) state.baselines[key] = original === undefined ? current : original;
            state.drafts[key] = value;
          }
        }
        updateDraftState(country, state);
      }, [targetReady, updateDraftState]);

      const handleRevertAllDrafts = () => {
        if (writeGuardRef.current.readOnly) {
          notifyWriteDenial(writeGuardRef.current);
          return;
        }
        clearTargetDrafts(selectedCountry);
        clearTargetPositionDrafts(selectedCountry);
        setDraftState({ country: selectedCountry, ...readTargetDraftState(selectedCountry) });
        setPositionDraftState({
          country: selectedCountry,
          ...readTargetPositionDraftState(selectedCountry),
        });
        toast.info('已撤销全部未保存草稿');
      };

      const buildTargetUpdates = (remark: string) =>
        diffItems.map((d) => ({
          spu: d.spu,
          country: d.country,
          month: d.month,
          targetSales: d.newSales,
          remark: remark || d.remark || '维护页手动修改',
          oldTargetSales: d.oldSales,
        }));

      const handleConfirmSave = async (
        operator: string,
        batchRemark: string,
      ) => {
        const hasPendingReview =
          diffItems.some((diff) => diff.needsReview) ||
          positionDiffs.some((diff) => diff.needsReview);
        if ((diffItems.length === 0 && positionDiffs.length === 0) || hasPendingReview) return;
        if (readOnly) {
          setDiffDrawerOpen(false);
          toast.error(describeWriteDenial(access));
          return;
        }
        try {
          setSaving(true);
          setSaveError('');
          const country = selectedCountryRef.current;
          if (!access.canApplyDirectly) {
            // 运营角色：按业务域分别转为变更申请，已提交成功的域立即清理草稿
            if (positionDiffs.length > 0) {
              await submitInventoryConfigChange({
                domain: 'style-location',
                updates: buildTargetPositionLocationUpdates(positionDiffs, batchRemark),
                remark: batchRemark,
              });
              clearSubmittedTargetPositionDrafts(positionDiffs);
              setPositionDraftState({ country, ...readTargetPositionDraftState(country) });
            }
            if (diffItems.length > 0) {
              await submitInventoryConfigChange({
                domain: 'target',
                updates: buildTargetUpdates(batchRemark),
                remark: batchRemark,
              });
              clearSubmittedTargetDrafts(diffItems);
              setDraftState({ country, ...readTargetDraftState(country) });
            }
            const parts: string[] = [];
            if (positionDiffs.length > 0) parts.push(`${positionDiffs.length} 项款式定位`);
            if (diffItems.length > 0) parts.push(`${diffItems.length} 项月度目标`);
            toast.success(`已提交 ${parts.join('与 ')}变更申请，待管理员审批通过后生效。`);
            setDiffDrawerOpen(false);
            setChangeRefreshToken((token) => token + 1);
            return;
          }
          if (positionDiffs.length > 0) {
            setSavingDomain('style-location');
            const posResult = await persistTargetPositionUpdates(positionDiffs, batchRemark, setSavingRequestId);
            setSavedPositions(posResult.positions);
            setPositionsReady(true);
            setPositionDraftState({ country, ...readTargetPositionDraftState(country) });
          }
          if (diffItems.length > 0) {
            setSavingDomain('target');
            const result = await persistTargetUpdates(diffItems, batchRemark, operator, setSavingRequestId);
            setSavedTargets(result.targets);
            setTargetReady(true);
            setDraftState({ country, ...readTargetDraftState(country) });
          }
          toast.success(MAINTENANCE_SAVED_MESSAGE);
          setDiffDrawerOpen(false);
          setChangeRefreshToken((token) => token + 1);
        } catch (err: any) {
          const message = err?.message || '网络异常，请稍后重试';
          setSaveError(message);
          toast.error(`保存失败：${message}`);
        } finally {
          setSavingDomain(null);
          setSavingRequestId(undefined);
          setSaving(false);
        }
      };

      const handleExportExcel = async () => {
        try {
          await exportTargetsToExcel(filteredMatrixRows, targetMonths);
          toast.success('已导出当前月度目标表格！');
        } catch (err: any) {
          toast.error(`导出失败：${err.message}`);
        }
      };

      return (
        <div className="config-placeholder-page target-config-page">
          {/* 0. 权限提示与配置变更记录 (阅读者只读 / 运营提交审批 / 管理员直接生效) */}
          <ConfigChangePanel
            domain="target"
            access={access}
            refreshToken={changeRefreshToken}
            onRefreshData={loadData}
            hideBar
            drawerOpen={configChangeDrawerOpen}
            onDrawerOpenChange={setConfigChangeDrawerOpen}
            onPendingCountChange={setPendingChangeCount}
          />

          {/* 1. 统一工具栏 (搜索 + 定位/品类/更多 + 排序 + 小统计 | 年份 + 更多操作) */}
          <div className="target-config-toolbar sticky top-0 z-30">
            <MaintenanceToolbar
              searchValue={searchKeyword}
              onSearchChange={(value: string) => {
                setSearchKeyword(value);
                if (!value.trim()) clearFocus();
              }}
              searchPlaceholder="搜索款号 / 品类 / PMC..."
              hasActiveFilters={hasActiveFilters}
              onResetFilters={handleResetFilters}
              filters={
                <>
                  <PositionFilterPopover
                    value={selectedPositionFilter}
                    options={POSITION_FILTER_OPTIONS}
                    onChange={setSelectedPositionFilter}
                  />

                  <LeafCategoryFilterPopover
                    selectedCategories={selectedCategories}
                    categoryStats={leafCategoryStats}
                    totalCount={rawMatrixRows.length}
                    onChange={setSelectedCategories}
                  />

                  <Popover open={moreFilterOpen} onOpenChange={setMoreFilterOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={`spu-popover-trigger ${moreFilterActiveCount > 0 ? 'active' : ''}`}
                        aria-label="更多筛选"
                      >
                        <SlidersHorizontal size={12} className="trigger-icon opacity-75" />
                        <span className="trigger-label">更多筛选</span>
                        {moreFilterActiveCount > 0 && (
                          <span className="trigger-badge font-mono">{moreFilterActiveCount}</span>
                        )}
                        <ChevronDown size={12} className="trigger-chevron" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="frosted-popover w-72 p-3 border shadow-xl rounded-lg space-y-3"
                    >
                      <div className="flex items-center justify-between border-b pb-2">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <SlidersHorizontal size={13} className="text-primary" />
                          高级筛选
                        </span>
                        {moreFilterActiveCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStatus('all');
                              setSelectedPmcCategories([]);
                            }}
                            className="text-[11px] text-primary hover:underline cursor-pointer"
                          >
                            清空高级筛选
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-medium text-muted-foreground block">
                          目标配置状态
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {TARGET_STATUS_OPTIONS.map((option) => {
                            const active = selectedStatus === option.key;
                            const count = (targetStatusCounts as Record<string, number>)[option.key];
                            return (
                              <button
                                key={option.key}
                                type="button"
                                onClick={() => setSelectedStatus(option.key)}
                                className={`px-2 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-primary/15 text-primary border-primary/30 font-semibold'
                                    : 'bg-foreground/5 text-muted-foreground border-border/70 hover:bg-foreground/10'
                                }`}
                              >
                                {option.label}
                                {typeof count === 'number' ? ` (${count})` : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] font-medium text-muted-foreground block">
                          工艺 / PMC 分类
                        </span>
                        <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                          {availableCrafts.map((pmc) => {
                            const active = selectedPmcCategories.includes(pmc);
                            return (
                              <button
                                key={pmc}
                                type="button"
                                onClick={() =>
                                  setSelectedPmcCategories((prev) =>
                                    prev.includes(pmc)
                                      ? prev.filter((item) => item !== pmc)
                                      : [...prev, pmc],
                                  )
                                }
                                className={`px-2 py-0.5 rounded text-[11px] border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-primary/15 text-primary border-primary/30 font-semibold'
                                    : 'bg-foreground/5 text-muted-foreground border-border/70 hover:bg-foreground/10'
                                }`}
                              >
                                {pmc}
                              </button>
                            );
                          })}
                        </div>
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
                  options={TARGET_SORT_OPTIONS.filter(
                    (opt) => !opt.key.endsWith('_desc') && !opt.key.endsWith('_asc'),
                  )}
                  onChange={(val) => setSortBy(val as TargetSortField)}
                />
              }
              stats={
                <>
                  <span>{countryLabel}</span>
                  <span>
                    {isSummary ? (
                      <>
                        共 <b>{styleCount}</b> 款 / <b>{filteredMatrixRows.length}</b> 行
                      </>
                    ) : (
                      <>
                        共 <b>{filteredMatrixRows.length}</b> 款目标
                      </>
                    )}
                  </span>
                </>
              }
              actions={
                <>
                  <div className="target-workbook-range">
                    <Select
                      value={String(firstQuarter)}
                      onValueChange={(value) => {
                        const start = Number(value);
                        setQuarterRange([start, Math.max(start, lastQuarter)]);
                      }}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="起始季度"
                        className="target-workbook-range-trigger"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="frosted-popover target-workbook-range-content" align="start">
                        {quarterOptions.map((quarter) => (
                          <SelectItem key={quarter.index} value={String(quarter.index)}>
                            {quarter.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <span className="target-workbook-range-separator">至</span>
                    <Select
                      value={String(lastQuarter)}
                      onValueChange={(value) => {
                        const end = Number(value);
                        setQuarterRange([Math.min(firstQuarter, end), end]);
                      }}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="结束季度"
                        className="target-workbook-range-trigger"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="frosted-popover target-workbook-range-content" align="end">
                        {quarterOptions.map((quarter) => (
                          <SelectItem key={quarter.index} value={String(quarter.index)}>
                            {quarter.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {!readOnly && (
                    <Popover
                      open={syncPopoverOpen}
                      onOpenChange={(open) => {
                        setSyncPopoverOpen(open);
                        if (open && !autoSyncSaving) {
                          void loadAutoSyncConfig();
                        }
                      }}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="gap-1.5 text-xs px-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                          title={
                            autoSyncStatus === 'ready'
                              ? autoSyncEnabled
                                ? '云表同步（已开启自动同步）'
                                : '云表同步（自动同步未开启）'
                              : autoSyncStatus === 'error'
                                ? '云表同步（自动同步状态读取失败）'
                                : '云表同步（正在读取自动同步状态…）'
                          }
                        >
                          <CloudDownload className="w-3.5 h-3.5 text-primary" />
                          <span>云表同步</span>
                          {autoSyncStatus === 'ready' && autoSyncEnabled === true && (
                            <span
                              className="target-cloud-sync-status-dot"
                              aria-label="已开启自动同步"
                            />
                          )}
                          <ChevronDown className="w-3 h-3 opacity-70" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="end"
                        className="frosted-popover target-cloud-sync-popover"
                      >
                        <UniversalLink
                          to={autoSyncSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setSyncPopoverOpen(false)}
                          className="target-cloud-sync-popover-link"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span className="target-cloud-sync-popover-link-label">跳转云表</span>
                          <span className="target-cloud-sync-popover-link-meta">四国目标表</span>
                        </UniversalLink>
                        <div className="target-cloud-sync-popover-divider" />
                        <div className="target-cloud-sync-popover-sync-row">
                          <label
                            className={`target-cloud-sync-popover-enable ${
                              !access.canApplyDirectly || autoSyncSaving || autoSyncLoading || autoSyncStatus !== 'ready'
                                ? 'is-disabled'
                                : ''
                            }`}
                            title={
                              access.canApplyDirectly
                                ? '开启后将在定时周期及每日快照生成前自动拉取云表目标'
                                : '仅管理员或维护角色可修改自动同步开关'
                            }
                          >
                            <Checkbox
                              checked={autoSyncStatus === 'ready' && Boolean(autoSyncEnabled)}
                              disabled={!access.canApplyDirectly || autoSyncSaving || autoSyncLoading || autoSyncStatus !== 'ready'}
                              onCheckedChange={(checked) => {
                                void handleToggleAutoSync(Boolean(checked));
                              }}
                              aria-label="启用自动同步"
                            />
                            <span>启用</span>
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setSyncPopoverOpen(false);
                              setCloudSyncDialogOpen(true);
                            }}
                            className="target-cloud-sync-popover-btn"
                          >
                            <CloudDownload className="w-3.5 h-3.5 text-primary" />
                            <span>从云表同步</span>
                          </Button>
                        </div>
                        <p className="target-cloud-sync-popover-hint">
                          {autoSyncStatus === 'error'
                            ? '读取自动同步配置失败：请打开弹窗或点击刷新重试'
                            : autoSyncStatus !== 'ready'
                              ? '正在读取云表自动同步配置…'
                              : autoSyncEnabled
                                ? '已开启自动同步：每 15 分钟及快照更新前自动对齐云表目标'
                                : '未开启自动同步：仅在手动点击「从云表同步」后拉取云表目标'}
                        </p>
                      </PopoverContent>
                    </Popover>
                  )}
                  <MaintenanceMoreMenu
                    onOpenAuditHistory={() => setAuditDrawerOpen(true)}
                    onExport={handleExportExcel}
                    onOpenChangeRecords={() => setConfigChangeDrawerOpen(true)}
                    pendingCount={pendingChangeCount}
                  />
                </>
              }
              onRefresh={() => {
                void loadData();
                void loadPositions();
                if (!readOnly) {
                  void loadAutoSyncConfig();
                }
              }}
              refreshing={loading || positionsLoading}
            />
          </div>


          {salesError && (
            <div role="status" className="target-workbook-notice">
              上期销量对比与历史月实际销量暂不可用，当前仅显示实时销量与当月/未来月预计销量。
              <button type="button" onClick={retrySales}>重试</button>
            </div>
          )}
          <TargetWorkbookGrid
            rows={filteredMatrixRows}
            quarters={quarters}
            sales={effectiveWorkbookSales}
            loading={loading}
            editable={!readOnly && !access.loading && !saving && targetReady}
            rowDividers={isSummary}
            drafts={drafts}
            draftTierKeys={draftTierKeys}
            getTier={getTier}
            onEdit={handleGridEdits}
            onEditTier={handleEditTier}
            onRevertTier={handleRevertTier}
            onHistory={setHistoryCell}
            onImage={openImagePreview}
            onStyle={handleJumpToSpuHierarchy}
            onOnlyStyle={applySearchTarget}
            onOpenContextMenu={setContextMenuTarget}
            onSort={handleHeaderSort}
          />
          {historyCell && <TargetCellHistory key={historyTargetId} cell={historyCell} targetId={historyTargetId} onClose={() => setHistoryCell(null)} />}

          {/* 3. 底部悬浮草稿控制胶囊 (Floating Draft Action Dock) */}
          {!readOnly && totalDraftCount > 0 && (
            <DraftDock
              message={
                diffItems.length > 0 && positionDiffs.length > 0 ? (
                  <>已修改 {diffItems.length} 项月度目标与 {positionDiffs.length} 项款式定位（未保存）</>
                ) : positionDiffs.length > 0 ? (
                  <>已修改 {positionDiffs.length} 项款式定位草稿（未保存）</>
                ) : (
                  <>已修改 {diffItems.length} 项月度目标草稿（未保存）</>
                )
              }
              discardLabel="撤销全部"
              onDiscard={handleRevertAllDrafts}
              commitLabel={`去核对并保存 (${totalDraftCount})`}
              onCommit={() => setDiffDrawerOpen(true)}
              saving={saving}
            />
          )}

          {/* 4. 抽屉与浮层 */}
          <TargetDiffDrawer
            open={diffDrawerOpen}
            onClose={() => setDiffDrawerOpen(false)}
            diffs={diffItems}
            positionDiffs={positionDiffs}
            countryFilter={countryLabel}
            spuImages={spuImageMap}
            onRevertItem={handleRevertDiffItem}
            onReviewItem={handleReviewDiffItem}
            onRevertPositionItem={handleRevertPositionDiffItem}
            onReviewPositionItem={handleReviewPositionDiffItem}
            onConfirmSave={handleConfirmSave}
            saving={saving}
            error={saveError}
            savingDomain={savingDomain}
            savingRequestId={savingRequestId}
            requiresApproval={!access.canApplyDirectly}
          />

          <ConfigAuditDrawer
            open={auditDrawerOpen}
            onClose={() => setAuditDrawerOpen(false)}
            defaultDomain="target-monthly"
            title="销售目标配置变更日志"
            resolveStyleImage={resolveAuditStyleImage}
            onPreviewImage={openImagePreview}
            onImageHover={trackImageHover}
            onImageHoverEnd={clearImageHover}
          />

          <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
          <ImageHoverPreviewCard image={hoveredImage} />

          <TargetCloudSyncDialog
            open={cloudSyncDialogOpen}
            onClose={() => setCloudSyncDialogOpen(false)}
            canExecute={access.canApplyDirectly}
            unsavedDraftCount={diffItems.length}
            onSynced={() => {
              void loadData();
            }}
          />

          <MaintenanceContextMenu
            target={contextMenuTarget}
            onClose={() => setContextMenuTarget(null)}
            currentPage="targetMonthlyConfig"
          />
        </div>
      );
    },
  );

export default TargetMonthlyConfigPage;
