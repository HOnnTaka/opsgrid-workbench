import { AgGridReact } from 'ag-grid-react';
import { scheduleCenterSelectedInContainer } from '@/lib/horizontal-scroll';
import {
  CellStyleModule,
  ClientSideRowModelApiModule,
  ClientSideRowModelModule,
  ColumnApiModule,
  ColumnAutoSizeModule,
  LocaleModule,
  ModuleRegistry,
  NumberFilterModule,
  QuickFilterModule,
  RenderApiModule,
  RowApiModule,
  RowStyleModule,
  ScrollApiModule,
  TextFilterModule,
  TooltipModule,
  ValidationModule,
  iconSetQuartzRegular,
  themeQuartz,
  type CellDoubleClickedEvent,
  type ColDef,
  type ColGroupDef,
  type ColumnMovedEvent,
  type ColumnPinnedEvent,
  type ColumnResizedEvent,
  type GetRowIdParams,
  type GridReadyEvent,
  type ICellRendererParams,
  type ModelUpdatedEvent,
  type SortChangedEvent,
} from 'ag-grid-community';
import {
  Search,
  X,
  Download,
  FileSpreadsheet,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { toast } from 'sonner';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import {
  GenderFilterPopover,
  LeafCategoryFilterPopover,
  MoreFilterPopover,
  SortFilterPopover,
  StatusFilterPopover,
} from '@/components/business-ui/SpuFilterPopovers/SpuFilterPopovers';
import {
  SPU_SORT_OPTIONS,
  type SortOrder,
  type SpuSortKey,
} from '@/components/business-ui/SpuFilterPopovers/types';
import type { SpuV9StatusFilterKey } from './decision-alerts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import SkuDecisionDock from '@/components/business-ui/SkuDecisionDock';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from './ImagePreviewModal';
import { SpuCardImage } from './SpuCardImage';
import type { Column, Config, CountryScope, Item, Sheet } from './types';
import { num, show } from './types';
import { RawColumnManagerPopover } from './raw-data/RawColumnManagerPopover';
import {
  RawGridContextMenu,
  type ContextMenuState,
} from './raw-data/RawGridContextMenu';
import { RawStyleSettingsPopover } from './raw-data/RawStyleSettingsPopover';
import {
  exportRawViewToCsv,
  exportRawViewToExcel,
} from './raw-data/raw-data-export';
import {
  DENSITY_METRICS,
  getDefaultScopePreference,
  getDefaultWorkbookPreferences,
  hasCustomScopeLayout,
  loadWorkbookPreferences,
  saveWorkbookPreferences,
  type RawAppearancePreference,
  type RawDataWorkbookPreferences,
  type RawScopePreference,
} from './raw-data/raw-data-preferences';
import {
  RAW_BADGE_COLUMN_KINDS,
  computeRawCellBarPercent,
  computeRawColumnScales,
  resolveRawCellStyleMeta,
  resolveRawCellTextClass,
} from './raw-data/raw-data-presets';
import {
  INITIAL_RAW_HOMEPAGE_FILTERS,
  buildRawHomepageFilterFacets,
  buildRawHomepageSnapshotMap,
  filterAndSortRawRows,
  hasActiveRawHomepageFilters,
  type RawHomepageFilterState,
} from './raw-data/raw-data-homepage-filters';
import {
  DEFAULT_PINNED_LEFT_KEYS,
  RAW_DATA_SCOPES,
  classifyRawColumn,
  compareRawCellValues,
  defaultVisibleKeysForScope,
  estimateRawColumnWidths,
  filterActiveRawColumns,
  formatRawCellValue,
  getRawColumnDisplayLabel,
  getRawColumnFullLabel,
  getRawColumnStandaloneLabel,
  isNumericColumnKind,
  mapCountryScopeToFieldScope,
  parseFiniteNumber,
  resolveRawColumnGroup,
  type FieldScope,
} from './raw-data/raw-data-schema';
import {
  computeRawSelectionStats,
  serializeRawSelectionTsv,
  useRawGridSelection,
} from './raw-data/raw-data-selection';
import './raw-data-page.css';

ModuleRegistry.registerModules([
  ClientSideRowModelModule,
  ClientSideRowModelApiModule,
  ColumnApiModule,
  ColumnAutoSizeModule,
  LocaleModule,
  NumberFilterModule,
  QuickFilterModule,
  RenderApiModule,
  RowApiModule,
  RowStyleModule,
  ScrollApiModule,
  TextFilterModule,
  TooltipModule,
  CellStyleModule,
]);

if (import.meta.env.DEV) {
  ModuleRegistry.registerModules([ValidationModule]);
}

type GridRow = Item;

const RAW_DATA_DEFAULT_SORT_STORAGE_KEY = 'raw_data_default_sort_key';

function getStoredRawDefaultSortKey(): SpuSortKey {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(RAW_DATA_DEFAULT_SORT_STORAGE_KEY);
      if (stored && SPU_SORT_OPTIONS.some((opt) => opt.key === stored)) {
        return stored as SpuSortKey;
      }
    }
  } catch {
    // 忽略本地存储受限异常
  }
  return 'trend';
}

const CHINESE_GRID_LOCALE = {
  applyFilter: '应用',
  clearFilter: '清除',
  resetFilter: '重置',
  cancelFilter: '取消',
  textFilter: '文本筛选',
  numberFilter: '数字筛选',
  dateFilter: '日期筛选',
  filterOoo: '筛选…',
  empty: '请选择',
  equals: '等于',
  notEqual: '不等于',
  lessThan: '小于',
  greaterThan: '大于',
  inRange: '介于',
  lessThanOrEqual: '小于或等于',
  greaterThanOrEqual: '大于或等于',
  contains: '包含',
  notContains: '不包含',
  startsWith: '开头是',
  endsWith: '结尾是',
  blank: '为空',
  notBlank: '不为空',
  noRowsToShow: '暂无匹配数据',
  loadingOoo: '正在载入快照…',
  searchOoo: '搜索…',
  selectAll: '全选',
  blanks: '(空)',
  columns: '列',
  filters: '筛选',
  sortAscending: '升序',
  sortDescending: '降序',
  pinColumn: '固定列',
  autosizeThisColumn: '自动调整此列宽度',
  autosizeAllColumns: '自动调整所有列宽度',
  resetColumns: '重置列',
  copy: '复制',
  ctrlC: 'Ctrl+C',
  paste: '粘贴',
};

const EMPTY_ROWS: GridRow[] = [];

const getRawDataRowId = (params: GetRowIdParams<GridRow>) => params.data.id;
const RawDataNoRowsOverlay = () => (
  <span className="raw-wb-no-rows">当前筛选条件下没有匹配记录</span>
);

const statNumberFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 2,
});

function formatStatNumber(value: number): string {
  return Number.isFinite(value) ? statNumberFormatter.format(value) : '0';
}

const ThumbnailCell = memo(function ThumbnailCell({
  src,
  skuCode,
  onHover,
  onMove,
  onLeave,
  onOpen,
}: {
  src: string;
  skuCode: string;
  onHover: (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => void;
  onMove: (event: ReactMouseEvent<HTMLElement>) => void;
  onLeave: () => void;
  onOpen: (src: string, title: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <span className="raw-wb-img-placeholder">IMG</span>;
  }

  const title = `${skuCode || 'SKU'} 图片`;
  return (
    <button
      type="button"
      tabIndex={-1}
      className="raw-wb-img-btn"
      onMouseDown={(event) => event.stopPropagation()}
      onMouseEnter={(event) => onHover(event, src, title)}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(src, title);
      }}
      title="悬浮预览，点击查看大图"
      aria-label={`预览 ${title}`}
    >
      <SpuCardImage
        src={src}
        alt={title}
        size="thumb"
        className="raw-grid-image"
        onAllFailed={() => setFailed(true)}
      />
    </button>
  );
});

async function writeTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export default function RawDataPage({
  sheet,
  loading,
  countryScope,
  configs,
  decisionRowsByLegacyId,
}: {
  sheet?: Sheet;
  loading: boolean;
  countryScope: CountryScope;
  configs: Config[];
  decisionRowsByLegacyId?: ReadonlyMap<string, DecisionRowV2>;
}) {
  const gridRegionId = useId();
  const gridRef = useRef<AgGridReact<GridRow>>(null);
  const gridWrapperRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scopeTabListRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [scope, setScope] = useState<FieldScope>(() =>
    mapCountryScopeToFieldScope(countryScope),
  );
  const prevCountryScopeRef = useRef<CountryScope>(countryScope);
  useEffect(() => {
    if (prevCountryScopeRef.current !== countryScope) {
      prevCountryScopeRef.current = countryScope;
      setScope(mapCountryScopeToFieldScope(countryScope));
    }
  }, [countryScope]);

  const [preferences, setPreferences] = useState<RawDataWorkbookPreferences>(() =>
    loadWorkbookPreferences(),
  );
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const saveTimerRef = useRef<number | null>(null);
  const hasPendingSaveRef = useRef(false);
  const hasMountedPrefsRef = useRef(false);

  const flushPreferencesSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (hasPendingSaveRef.current) {
      hasPendingSaveRef.current = false;
      saveWorkbookPreferences(preferencesRef.current);
    }
  }, []);

  useEffect(() => {
    if (!hasMountedPrefsRef.current) {
      hasMountedPrefsRef.current = true;
      return;
    }
    hasPendingSaveRef.current = true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      hasPendingSaveRef.current = false;
      saveWorkbookPreferences(preferencesRef.current);
    }, 180);
  }, [preferences]);

  useEffect(() => {
    window.addEventListener('pagehide', flushPreferencesSave);
    return () => {
      window.removeEventListener('pagehide', flushPreferencesSave);
      flushPreferencesSave();
    };
  }, [flushPreferencesSave]);

  const [query, setQuery] = useState('');
  const [homepageFilters, setHomepageFilters] = useState<RawHomepageFilterState>(
    INITIAL_RAW_HOMEPAGE_FILTERS,
  );
  const [sortBy, setSortBy] = useState<SpuSortKey>(getStoredRawDefaultSortKey);
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const updateHomepageFilter = useCallback(
    <K extends keyof RawHomepageFilterState>(
      key: K,
      value: RawHomepageFilterState[K],
    ) => {
      setHomepageFilters((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const resetMoreFilters = useCallback(() => {
    setHomepageFilters((prev) => ({
      ...prev,
      selectedPmcCategories: [],
      selectedPositions: [],
      orderJudgmentFilter: 'all',
      inTransitTypes: [],
      sales30dMin: '',
      sales30dMax: '',
      availableMin: '',
      availableMax: '',
    }));
  }, []);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      scopeTabListRef.current,
      '[aria-selected="true"]',
      'smooth',
    );
  }, [scope]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<Item>();
  const [checkedRowIds, setCheckedRowIds] = useState<Set<string>>(
    () => new Set(),
  );
  const checkedRowIdsRef = useRef(checkedRowIds);
  checkedRowIdsRef.current = checkedRowIds;

  const [gridReadyVersion, setGridReadyVersion] = useState(0);
  const [gridViewRevision, setGridViewRevision] = useState(0);
  const [displayedRowCount, setDisplayedRowCount] = useState(0);
  const [activeHeaderFilterCount, setActiveHeaderFilterCount] = useState(0);
  const [gridFilteredRows, setGridFilteredRows] = useState<GridRow[] | null>(null);
  const displayedRowsRef = useRef<GridRow[]>(EMPTY_ROWS);
  const [statusMessage, setStatusMessage] = useState('');
  const [exportingExcel, setExportingExcel] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const openDetailDrawer = useCallback((item: Item) => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setSelectedItem(item);
    setDrawerOpen(true);
  }, []);

  const closeDetailDrawer = useCallback(() => {
    setDrawerOpen(false);
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev && prev.isConnected) {
      requestAnimationFrame(() => prev.focus({ preventScroll: true }));
    }
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    requestAnimationFrame(() => {
      const container = drawerRef.current;
      if (!container) return;
      const focusable = container.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      (focusable ?? container).focus({ preventScroll: true });
    });
  }, [drawerOpen]);

  const {
    hoveredImage,
    trackImageHover,
    handleImageMouseMove,
    clearImageHover,
  } = useImageHoverPreview();
  const { activeImage, openImagePreview, closeImagePreview } = useImagePreview();

  const {
    overlayRef,
    selectionSnapshot,
    selectionRef,
    clearSelection,
    refreshSelection,
    selectRange,
    extendSelection,
    onPointerDownCapture,
    onClickCapture,
    consumeDoubleClickSuppressed,
  } = useRawGridSelection(gridWrapperRef, gridRef);

  useEffect(() => {
    clearSelection();
    setContextMenu(null);
  }, [clearSelection, scope]);

  const allRows = sheet?.items || EMPTY_ROWS;
  const allRowsRef = useRef(allRows);
  allRowsRef.current = allRows;

  // 彻底过滤 62 个旧版推导字段
  const availableColumns = useMemo(
    () => filterActiveRawColumns(sheet?.columns || []),
    [sheet?.columns],
  );
  const columnsByKey = useMemo(
    () => new Map(availableColumns.map((column) => [column.key, column])),
    [availableColumns],
  );
  const availableKeySet = useMemo(
    () => new Set(availableColumns.map((column) => column.key)),
    [availableColumns],
  );

  const scopePref: RawScopePreference = useMemo(
    () => preferences.scopes[scope] || getDefaultScopePreference(),
    [preferences.scopes, scope],
  );

  const updateAppearance = useCallback(
    (patch: Partial<RawAppearancePreference>) => {
      setPreferences((prev) => ({
        ...prev,
        appearance: { ...prev.appearance, ...patch },
      }));
    },
    [],
  );

  const updateScopePref = useCallback(
    (
      targetScope: FieldScope,
      updater: (current: RawScopePreference) => RawScopePreference,
    ) => {
      setPreferences((prev) => {
        const current = prev.scopes[targetScope] || getDefaultScopePreference();
        return {
          ...prev,
          scopes: {
            ...prev.scopes,
            [targetScope]: updater(current),
          },
        };
      });
    },
    [],
  );

  const defaultVisibleKeys = useMemo(
    () => defaultVisibleKeysForScope(scope, availableColumns),
    [scope, availableColumns],
  );

  const visibleKeys = useMemo(() => {
    if (scopePref.visibleKeys !== null) {
      const valid = scopePref.visibleKeys.filter((key) =>
        availableKeySet.has(key),
      );
      if (valid.length > 0) return valid;
    }
    return defaultVisibleKeys;
  }, [availableKeySet, defaultVisibleKeys, scopePref.visibleKeys]);

  const visibleKeySet = useMemo(() => new Set(visibleKeys), [visibleKeys]);

  const pinnedLeftKeys = useMemo(() => {
    const rawPinned =
      scopePref.pinnedLeftKeys !== null
        ? scopePref.pinnedLeftKeys
        : DEFAULT_PINNED_LEFT_KEYS;
    return rawPinned.filter((key) => visibleKeySet.has(key));
  }, [scopePref.pinnedLeftKeys, visibleKeySet]);

  const pinnedLeftKeySet = useMemo(
    () => new Set(pinnedLeftKeys),
    [pinnedLeftKeys],
  );

  const selectedColumns = useMemo(() => {
    const orderRank = new Map(scopePref.columnOrder.map((key, index) => [key, index]));
    const compareOrder = (left: Column, right: Column) =>
      (orderRank.get(left.key) ?? orderRank.size) -
      (orderRank.get(right.key) ?? orderRank.size);

    const pinnedCols = pinnedLeftKeys
      .map((key) => columnsByKey.get(key))
      .filter((col): col is Column => Boolean(col));

    const unpinnedKeys = visibleKeys.filter((key) => !pinnedLeftKeySet.has(key));
    const unpinnedCols = unpinnedKeys
      .map((key) => columnsByKey.get(key))
      .filter((col): col is Column => Boolean(col));

    if (orderRank.size > 0) {
      pinnedCols.sort(compareOrder);
      unpinnedCols.sort(compareOrder);
    }

    return [...pinnedCols, ...unpinnedCols];
  }, [
    columnsByKey,
    pinnedLeftKeySet,
    pinnedLeftKeys,
    scopePref.columnOrder,
    visibleKeys,
  ]);

  // 与首页同款筛选统计与多维排序（按当前视图切面实时投影）
  const homepageSnapshotMap = useMemo(
    () => buildRawHomepageSnapshotMap(allRows, scope),
    [allRows, scope],
  );

  const homepageFacets = useMemo(
    () =>
      buildRawHomepageFilterFacets(
        allRows,
        homepageSnapshotMap,
        homepageFilters.selectedGenders,
      ),
    [allRows, homepageFilters.selectedGenders, homepageSnapshotMap],
  );

  const quickFilteredRows = useMemo(
    () =>
      filterAndSortRawRows(
        allRows,
        homepageSnapshotMap,
        homepageFilters,
        sortBy,
        sortOrder,
      ),
    [allRows, homepageFilters, homepageSnapshotMap, sortBy, sortOrder],
  );
  const filteredRows = gridFilteredRows ?? quickFilteredRows;

  // 智能初始列宽估算（依据当前样本数据与表头宽度）
  const estimatedWidths = useMemo(
    () => estimateRawColumnWidths(availableColumns, allRows, scope),
    [allRows, availableColumns, scope],
  );

  const effectiveWidths = useMemo(() => {
    const merged: Record<string, number> = { ...estimatedWidths };
    for (const [key, width] of Object.entries(scopePref.columnWidths)) {
      if (availableKeySet.has(key)) {
        merged[key] = width;
      }
    }
    return merged;
  }, [availableKeySet, estimatedWidths, scopePref.columnWidths]);

  // 排序模型：支持表头自定义列排序，否则遵循首页同款 SortFilterPopover 排序
  const activeSortLabel =
    SPU_SORT_OPTIONS.find((opt) => opt.key === sortBy)?.label || '变化趋势';
  const resolvedSort = useMemo(() => {
    if (scopePref.customSortModel && scopePref.customSortModel.length > 0) {
      const validCustom = scopePref.customSortModel.filter((rule) =>
        visibleKeySet.has(rule.colId),
      );
      if (validCustom.length > 0) {
        return {
          sortModel: validCustom,
          reason: '自定义列排序',
          isCustom: true,
        };
      }
    }
    return {
      sortModel: [],
      reason: `${activeSortLabel} (${sortOrder === 'desc' ? '降序' : '升序'})`,
      isCustom: false,
    };
  }, [
    activeSortLabel,
    scopePref.customSortModel,
    sortOrder,
    visibleKeySet,
  ]);

  const handleSelectHomepageSortBy = useCallback(
    (nextKey: string) => {
      setSortBy(nextKey as SpuSortKey);
      if (scopePref.customSortModel?.length) {
        updateScopePref(scope, (current) => ({
          ...current,
          customSortModel: null,
        }));
      }
    },
    [scope, scopePref.customSortModel, updateScopePref],
  );

  const handleSelectHomepageSortOrder = useCallback(
    (nextOrder: SortOrder) => {
      setSortOrder(nextOrder);
      if (scopePref.customSortModel?.length) {
        updateScopePref(scope, (current) => ({
          ...current,
          customSortModel: null,
        }));
      }
    },
    [scope, scopePref.customSortModel, updateScopePref],
  );

  // P95 数值列缩放基准（数据条）
  const columnScales = useMemo(
    () => computeRawColumnScales(filteredRows, selectedColumns),
    [filteredRows, selectedColumns],
  );
  const columnScalesRef = useRef(columnScales);
  columnScalesRef.current = columnScales;

  useEffect(() => {
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed()) api.refreshCells({ force: true });
  }, [columnScales]);

  const densityMetrics = DENSITY_METRICS[preferences.appearance.density];

  const gridTheme = useMemo(
    () =>
      themeQuartz.withPart(iconSetQuartzRegular).withParams({
        backgroundColor: 'var(--glass-ag-bg, var(--card))',
        foregroundColor: 'var(--foreground)',
        borderColor: 'var(--glass-border-color, var(--border))',
        headerBackgroundColor: 'var(--raw-header-bg)',
        headerTextColor: 'var(--raw-header-fg)',
        rowHoverColor: 'var(--raw-row-hover-bg)',
        selectedRowBackgroundColor: 'var(--raw-row-selected-bg)',
        accentColor: 'var(--primary)',
        fontFamily: 'var(--font-sans)',
        fontSize: densityMetrics.fontSize,
        spacing: densityMetrics.spacing,
        columnBorder: preferences.appearance.gridLines === 'both',
        rowBorder: true,
        wrapperBorder: false,
        wrapperBorderRadius: 0,
      }),
    [
      densityMetrics.fontSize,
      densityMetrics.spacing,
      preferences.appearance.gridLines,
    ],
  );

  const toggleRowChecked = useCallback((id: string) => {
    setCheckedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllVisibleChecked = useCallback((checked: boolean) => {
    const api = gridRef.current?.api;
    const targetIds: string[] = [];
    if (api && !api.isDestroyed()) {
      api.forEachNodeAfterFilter((node) => {
        if (node.data?.id) targetIds.push(node.data.id);
      });
    } else {
      for (const row of allRowsRef.current) {
        targetIds.push(row.id);
      }
    }

    setCheckedRowIds((prev) => {
      const next = new Set(prev);
      for (const id of targetIds) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed()) return;
    api.refreshCells({ columns: ['__selection'], force: true });
    api.refreshHeader();
  }, [checkedRowIds]);

  const selectionColumn = useMemo<ColDef<GridRow>>(
    () => ({
      colId: '__selection',
      headerName: '序号',
      pinned: 'left',
      lockPinned: true,
      lockPosition: 'left',
      width: 68,
      minWidth: 68,
      maxWidth: 68,
      resizable: false,
      sortable: false,
      filter: false,
      suppressHeaderMenuButton: true,
      suppressMovable: true,
      suppressNavigable: true,
      headerComponent: () => {
        const api = gridRef.current?.api;
        let displayedTotal = 0;
        let checkedInDisplayed = 0;
        if (api && !api.isDestroyed()) {
          api.forEachNodeAfterFilter((node) => {
            if (!node.data?.id) return;
            displayedTotal += 1;
            if (checkedRowIdsRef.current.has(node.data.id)) {
              checkedInDisplayed += 1;
            }
          });
        } else {
          displayedTotal = allRowsRef.current.length;
          for (const row of allRowsRef.current) {
            if (checkedRowIdsRef.current.has(row.id)) checkedInDisplayed += 1;
          }
        }
        const allSelected =
          displayedTotal > 0 && checkedInDisplayed === displayedTotal;
        const isIndeterminate =
          checkedInDisplayed > 0 && checkedInDisplayed < displayedTotal;

        return (
          <label
            className="raw-wb-row-selector raw-wb-row-selector--header"
            title="全选或取消全选当前列表记录"
          >
            <input
              ref={(el) => {
                if (el) el.indeterminate = isIndeterminate;
              }}
              type="checkbox"
              aria-label="全选当前列表记录"
              checked={allSelected}
              onChange={(event) => toggleAllVisibleChecked(event.target.checked)}
            />
            <span>#</span>
          </label>
        );
      },
      cellRenderer: (params: ICellRendererParams<GridRow>) => {
        const rowId = params.data?.id;
        const rowNumber = (params.node.rowIndex ?? 0) + 1;
        return (
          <label className="raw-wb-row-selector">
            <input
              type="checkbox"
              aria-label={`选择第 ${rowNumber} 行`}
              checked={Boolean(rowId && checkedRowIdsRef.current.has(rowId))}
              onClick={(event) => event.stopPropagation()}
              onChange={() => rowId && toggleRowChecked(rowId)}
            />
            <span>{rowNumber}</span>
          </label>
        );
      },
    }),
    [toggleAllVisibleChecked, toggleRowChecked],
  );

  const defaultColDef = useMemo<ColDef<GridRow>>(
    () => ({
      sortable: true,
      filter: true,
      resizable: true,
      minWidth: 52,
      maxWidth: 560,
      wrapHeaderText: preferences.appearance.wrapHeader,
      autoHeaderHeight: preferences.appearance.wrapHeader,
      suppressHeaderMenuButton: true,
    }),
    [preferences.appearance.wrapHeader],
  );

  const columnDefs = useMemo<Array<ColDef<GridRow> | ColGroupDef<GridRow>>>(() => {
    const condFmt = preferences.appearance.conditionalFormatting;
    const dataBars = preferences.appearance.dataBars;

    const buildLeafColDef = (column: Column): ColDef<GridRow> => {
      const kind = classifyRawColumn(column);
      const isNum = isNumericColumnKind(kind);
      const displayLabel = getRawColumnDisplayLabel(column, scope);
      const fullLabel = getRawColumnFullLabel(column);
      const isPinnedLeft = pinnedLeftKeySet.has(column.key);
      const width = effectiveWidths[column.key] ?? 100;
      const hasTextStyle = kind === 'coverage' || RAW_BADGE_COLUMN_KINDS.has(kind);

      return {
        colId: column.key,
        headerName: displayLabel,
        headerTooltip: `${fullLabel} (${column.key})`,
        pinned: isPinnedLeft ? 'left' : null,
        width,
        minWidth: column.key === 'image' ? 50 : 54,
        maxWidth: column.key === 'image' ? 68 : 560,
        resizable: column.key !== 'image',
        sortable: column.key !== 'image',
        filter:
          column.key === 'image'
            ? false
            : isNum
              ? 'agNumberColumnFilter'
              : 'agTextColumnFilter',
        type: isNum ? 'numericColumn' : undefined,
        valueGetter: (params) => params.data?.cells?.[column.key],
        valueFormatter: (params) => formatRawCellValue(column, params.value),
        comparator: (valueA, valueB, _nodeA, _nodeB, isDescending) =>
          compareRawCellValues(column, valueA, valueB, isDescending),
        cellClass: (params) => {
          const meta = resolveRawCellStyleMeta(
            column,
            params.value,
            columnScalesRef.current,
            { conditionalFormatting: condFmt, dataBars },
          );
          if (column.key === 'skuCode' || column.key === 'appSpu') {
            meta.classes.push('raw-cell--code');
          }
          return meta.classes.join(' ');
        },
        cellStyle: (params) => {
          const barPercent = dataBars
            ? computeRawCellBarPercent(column, params.value, columnScalesRef.current)
            : undefined;
          return {
            '--raw-bar-pct': `${barPercent ?? 0}%`,
          } as Record<string, string>;
        },
        cellRenderer:
          column.key === 'image'
            ? (params: ICellRendererParams<GridRow>) => (
                <ThumbnailCell
                  src={String(params.value || '').trim()}
                  skuCode={String(params.data?.cells?.skuCode || '')}
                  onHover={trackImageHover}
                  onMove={handleImageMouseMove}
                  onLeave={clearImageHover}
                  onOpen={openImagePreview}
                />
              )
            : condFmt && hasTextStyle
              ? (params: ICellRendererParams<GridRow>) => (
                  <span
                    className={resolveRawCellTextClass(
                      column,
                      kind,
                      params.value,
                      params.data?.cells,
                    )}
                  >
                    {params.valueFormatted}
                  </span>
                )
              : undefined,
      };
    };

    const pinnedCols = selectedColumns.filter((col) =>
      pinnedLeftKeySet.has(col.key),
    );
    const centerCols = selectedColumns.filter(
      (col) => !pinnedLeftKeySet.has(col.key),
    );

    if (scope !== 'all') {
      return [
        selectionColumn,
        ...pinnedCols.map(buildLeafColDef),
        ...centerCols.map(buildLeafColDef),
      ];
    }

    // 「全部字段」视图：冻结列单独成组，未冻结列按真实语义组聚合，彻底消除“双汇总数据组头分裂”
    const pinnedGroup: ColGroupDef<GridRow>[] =
      pinnedCols.length > 0
        ? [
            {
              headerName: '冻结列',
              groupId: 'frozen',
              headerClass: 'raw-col-group raw-col-group--identity',
              marryChildren: false,
              children: pinnedCols.map(buildLeafColDef),
            },
          ]
        : [];

    const hasSavedOrder = scopePref.columnOrder.length > 0;
    const groupsById = new Map<string, ColGroupDef<GridRow>>();
    const centerGroups: ColGroupDef<GridRow>[] = [];
    let previousGroupId: string | undefined;
    for (const column of centerCols) {
      const group = resolveRawColumnGroup(column);
      const leaf = buildLeafColDef(column);
      const existing = hasSavedOrder
        ? (previousGroupId === group.id ? centerGroups.at(-1) : undefined)
        : groupsById.get(group.id);
      if (existing) {
        existing.children.push(leaf);
      } else {
        const definition: ColGroupDef<GridRow> = {
          groupId: hasSavedOrder ? `${group.id}:${column.key}` : group.id,
          headerName: group.label,
          headerClass: `raw-col-group raw-col-group--${group.tone}`,
          children: [leaf],
        };
        centerGroups.push(definition);
        groupsById.set(group.id, definition);
      }
      previousGroupId = group.id;
    }

    return [selectionColumn, ...pinnedGroup, ...centerGroups];
  }, [
    clearImageHover,
    effectiveWidths,
    handleImageMouseMove,
    openImagePreview,
    pinnedLeftKeySet,
    preferences.appearance.conditionalFormatting,
    preferences.appearance.dataBars,
    scope,
    scopePref.columnOrder.length,
    selectedColumns,
    selectionColumn,
    trackImageHover,
  ]);

  // 同步程序化列排序状态（不触发自定义排序覆盖）
  useEffect(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed() || gridReadyVersion === 0) return;

    const currentSortCols = api
      .getColumnState()
      .filter((col) => col.sort)
      .sort((left, right) => (left.sortIndex ?? 0) - (right.sortIndex ?? 0))
      .map((col) => `${col.colId}:${col.sort}`)
      .join('|');
    const targetSortCols = resolvedSort.sortModel
      .map((rule) => `${rule.colId}:${rule.sort}`)
      .join('|');

    if (currentSortCols === targetSortCols) return;

    api.applyColumnState({
      state: resolvedSort.sortModel.map((rule, index) => ({
        colId: rule.colId,
        sort: rule.sort,
        sortIndex: index,
      })),
      defaultState: { sort: null },
    });
  }, [gridReadyVersion, resolvedSort.sortModel]);

  const handleGridReady = useCallback((event: GridReadyEvent<GridRow>) => {
    setGridReadyVersion((v) => v + 1);
    setDisplayedRowCount(event.api.getDisplayedRowCount());
  }, []);

  const handleModelUpdated = useCallback(({ api }: ModelUpdatedEvent<GridRow>) => {
    if (api.isDestroyed()) return;
    const rows: GridRow[] = [];
    api.forEachNodeAfterFilterAndSort(({ data }) => {
      if (data) rows.push(data);
    });
    const previousRows = displayedRowsRef.current;
    if (previousRows.length !== rows.length || rows.some((row, index) => row !== previousRows[index])) {
      displayedRowsRef.current = rows;
      clearSelection();
      setContextMenu((current) => current?.kind === 'cell' ? null : current);
    } else {
      refreshSelection();
    }

    const headerFilterCount = Object.keys(api.getFilterModel()).length;
    const hasGridFilter = headerFilterCount > 0 || api.isQuickFilterPresent();
    setGridFilteredRows(hasGridFilter ? displayedRowsRef.current : null);
    setDisplayedRowCount(api.getDisplayedRowCount());
    setActiveHeaderFilterCount(headerFilterCount);
    api.refreshHeader();
  }, [clearSelection, refreshSelection]);

  const onColumnResized = useCallback(
    (event: ColumnResizedEvent<GridRow>) => {
      if (
        !event.finished ||
        (event.source !== 'uiColumnResized' && event.source !== 'autosizeColumns')
      ) {
        return;
      }
      const cols = event.columns || (event.column ? [event.column] : []);
      if (cols.length === 0) return;

      const updates: Record<string, number> = {};
      for (const col of cols) {
        const colId = col.getColId();
        if (!colId || colId === '__selection') continue;
        updates[colId] = Math.round(col.getActualWidth());
      }
      if (Object.keys(updates).length === 0) return;

      updateScopePref(scope, (current) => ({
        ...current,
        columnWidths: { ...current.columnWidths, ...updates },
      }));
      setGridViewRevision((v) => v + 1);
      refreshSelection();
    },
    [refreshSelection, scope, updateScopePref],
  );

  const onColumnMoved = useCallback(
    (event: ColumnMovedEvent<GridRow>) => {
      if (!event.finished || event.source !== 'uiColumnMoved') {
        return;
      }
      const order = event.api
        .getAllDisplayedColumns()
        .map((col) => col.getColId())
        .filter((colId) => colId !== '__selection');
      updateScopePref(scope, (current) => ({
        ...current,
        columnOrder: order,
      }));
      setGridViewRevision((v) => v + 1);
      refreshSelection();
    },
    [refreshSelection, scope, updateScopePref],
  );

  const onColumnPinned = useCallback(
    (event: ColumnPinnedEvent<GridRow>) => {
      if (event.source !== 'uiColumnDragged') {
        return;
      }
      const pinned = event.api
        .getDisplayedLeftColumns()
        .map((col) => col.getColId())
        .filter((colId) => colId !== '__selection');
      updateScopePref(scope, (current) => ({
        ...current,
        pinnedLeftKeys: pinned,
      }));
      setGridViewRevision((v) => v + 1);
      refreshSelection();
    },
    [refreshSelection, scope, updateScopePref],
  );

  const onSortChanged = useCallback(
    (event: SortChangedEvent<GridRow>) => {
      if (event.source !== 'uiColumnSorted') {
        return;
      }
      const sortModel = event.api
        .getColumnState()
        .filter((col) => col.sort && col.colId !== '__selection')
        .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
        .map((col) => ({
          colId: col.colId,
          sort: col.sort as 'asc' | 'desc',
        }));
      updateScopePref(scope, (current) => ({
        ...current,
        customSortModel: sortModel.length > 0 ? sortModel : null,
      }));
      setGridViewRevision((v) => v + 1);
      refreshSelection();
    },
    [refreshSelection, scope, updateScopePref],
  );

  const handleToggleColumn = useCallback(
    (key: string) => {
      updateScopePref(scope, (current) => {
        const base =
          current.visibleKeys !== null ? current.visibleKeys : visibleKeys;
        const next = base.includes(key)
          ? base.filter((item) => item !== key)
          : [...base, key];
        return {
          ...current,
          visibleKeys: next.length > 0 ? next : base,
        };
      });
    },
    [scope, updateScopePref, visibleKeys],
  );

  const handleToggleGroup = useCallback(
    (keys: readonly string[], showAll: boolean) => {
      updateScopePref(scope, (current) => {
        const base = new Set(
          current.visibleKeys !== null ? current.visibleKeys : visibleKeys,
        );
        for (const key of keys) {
          if (showAll) base.add(key);
          else if (!pinnedLeftKeySet.has(key)) base.delete(key);
        }
        return { ...current, visibleKeys: [...base] };
      });
    },
    [pinnedLeftKeySet, scope, updateScopePref, visibleKeys],
  );

  const handleTogglePin = useCallback(
    (key: string) => {
      updateScopePref(scope, (current) => {
        const basePinned =
          current.pinnedLeftKeys !== null
            ? current.pinnedLeftKeys
            : pinnedLeftKeys;
        const isPinned = basePinned.includes(key);
        const nextPinned = isPinned
          ? basePinned.filter((item) => item !== key)
          : [...basePinned, key];
        const baseVisible =
          current.visibleKeys !== null ? current.visibleKeys : visibleKeys;
        const nextVisible =
          !isPinned && !baseVisible.includes(key)
            ? [key, ...baseVisible]
            : baseVisible;
        return {
          ...current,
          pinnedLeftKeys: nextPinned,
          visibleKeys:
            current.visibleKeys === null && nextVisible === baseVisible
              ? null
              : nextVisible,
        };
      });
    },
    [pinnedLeftKeys, scope, updateScopePref, visibleKeys],
  );

  const handleSelectAllColumns = useCallback(() => {
    updateScopePref(scope, (current) => ({
      ...current,
      visibleKeys: availableColumns.map((col) => col.key),
    }));
  }, [availableColumns, scope, updateScopePref]);

  const handleResetDefaultColumns = useCallback(() => {
    updateScopePref(scope, (current) => ({
      ...current,
      visibleKeys: null,
      pinnedLeftKeys: null,
      columnOrder: [],
    }));
  }, [scope, updateScopePref]);

  const handleClearNonPinned = useCallback(() => {
    updateScopePref(scope, (current) => ({
      ...current,
      visibleKeys:
        pinnedLeftKeys.length > 0
          ? [...pinnedLeftKeys]
          : DEFAULT_PINNED_LEFT_KEYS.filter((key) => availableKeySet.has(key)),
    }));
  }, [availableKeySet, pinnedLeftKeys, scope, updateScopePref]);

  const handleAutoSizeAllColumns = useCallback(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed()) return;
    api.autoSizeAllColumns(false);
    setStatusMessage('已自动适配所有列宽');
    toast.success('已自动适配并记住全部列宽');
  }, []);

  const handleResetCurrentScopeLayout = useCallback(() => {
    updateScopePref(scope, () => getDefaultScopePreference());
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed()) {
      api.setFilterModel(null);
    }
    setQuery('');
    setHomepageFilters(INITIAL_RAW_HOMEPAGE_FILTERS);
    setSortBy(getStoredRawDefaultSortKey());
    setSortOrder('desc');
    clearSelection();
    setStatusMessage('已恢复当前视图默认列宽与排序');
    toast.success('已恢复当前切面默认列宽与排序');
  }, [clearSelection, scope, updateScopePref]);

  const handleResetAllPreferences = useCallback(() => {
    setPreferences(getDefaultWorkbookPreferences());
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed()) {
      api.setFilterModel(null);
    }
    setQuery('');
    setHomepageFilters(INITIAL_RAW_HOMEPAGE_FILTERS);
    setSortBy('trend');
    setSortOrder('desc');
    clearSelection();
    setStatusMessage('已重置全部工作表偏好');
    toast.success('已清空所有记住的列宽、排序与视图设置');
  }, [clearSelection]);

  // 收集当前表格中经排序与过滤后的行，用于导出或统计
  const collectDisplayedRows = useCallback(
    (onlyChecked = false): Item[] => {
      const api = gridRef.current?.api;
      const result: Item[] = [];
      if (api && !api.isDestroyed()) {
        api.forEachNodeAfterFilterAndSort((node) => {
          if (!node.data) return;
          if (onlyChecked && !checkedRowIdsRef.current.has(node.data.id)) {
            return;
          }
          result.push(node.data);
        });
        return result;
      }
      return onlyChecked
        ? quickFilteredRows.filter((row) => checkedRowIdsRef.current.has(row.id))
        : [...quickFilteredRows];
    },
    [quickFilteredRows],
  );

  const collectDisplayedLayout = useCallback(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed()) {
      return {
        columns: selectedColumns.filter((column) => column.key !== 'image'),
        columnWidths: effectiveWidths,
        pinnedLeftKeys,
      };
    }

    const columns: Column[] = [];
    const columnWidths: Record<string, number> = {};
    const displayedPinnedKeys: string[] = [];
    for (const gridColumn of api.getAllDisplayedColumns()) {
      const column = columnsByKey.get(gridColumn.getColId());
      if (!column || column.key === 'image') continue;
      columns.push(column);
      columnWidths[column.key] = gridColumn.getActualWidth();
      if (gridColumn.isPinnedLeft()) displayedPinnedKeys.push(column.key);
    }
    return { columns, columnWidths, pinnedLeftKeys: displayedPinnedKeys };
  }, [columnsByKey, effectiveWidths, pinnedLeftKeys, selectedColumns]);

  const handleExportExcel = useCallback(
    async (onlyChecked = false) => {
      if (exportingExcel) return;
      const rowsToExport = collectDisplayedRows(onlyChecked);
      if (rowsToExport.length === 0) {
        toast.info(onlyChecked ? '请先勾选要导出的行' : '当前视图没有可导出数据');
        return;
      }
      const layout = collectDisplayedLayout();
      if (layout.columns.length === 0) {
        toast.info('当前视图没有可导出的字段');
        return;
      }
      setExportingExcel(true);
      try {
        const scopeLabel =
          RAW_DATA_SCOPES.find((item) => item.id === scope)?.label || scope;
        const suffix = onlyChecked ? '-已勾选' : '';
        await exportRawViewToExcel({
          rows: rowsToExport,
          ...layout,
          scope,
          scopeLabel,
          fileName: `每日库销原始数据-${scopeLabel}${suffix}.xlsx`,
        });
        setStatusMessage(`已导出 ${rowsToExport.length} 条记录到 Excel`);
        toast.success(`已导出 ${num(rowsToExport.length)} 条记录 (.xlsx)`);
      } catch {
        toast.error('Excel 导出失败，请尝试导出 CSV');
      } finally {
        setExportingExcel(false);
      }
    },
    [
      collectDisplayedLayout,
      collectDisplayedRows,
      exportingExcel,
      scope,
    ],
  );

  const handleExportCsv = useCallback(() => {
    const rowsToExport = collectDisplayedRows(false);
    if (rowsToExport.length === 0) {
      toast.info('当前视图没有可导出数据');
      return;
    }
    const { columns } = collectDisplayedLayout();
    if (columns.length === 0) {
      toast.info('当前视图没有可导出的字段');
      return;
    }
    const scopeLabel =
      RAW_DATA_SCOPES.find((item) => item.id === scope)?.label || scope;
    exportRawViewToCsv({
      rows: rowsToExport,
      columns,
      scope,
      fileName: `每日库销原始数据-${scopeLabel}.csv`,
    });
    setStatusMessage(`已导出 ${rowsToExport.length} 条记录到 CSV`);
    toast.success(`已导出 ${num(rowsToExport.length)} 条记录 (.csv)`);
  }, [collectDisplayedLayout, collectDisplayedRows, scope]);

  const copySelectionToClipboard = useCallback(
    async (includeHeaders = false) => {
      const api = gridRef.current?.api;
      const selection = selectionRef.current;
      if (!api || api.isDestroyed() || !selection) return false;
      const tsv = serializeRawSelectionTsv(
        api.getAllDisplayedColumns(),
        selection,
        (index) => api.getDisplayedRowAtIndex(index)?.data,
        columnsByKey,
        (colId) => {
          const col = columnsByKey.get(colId);
          return col ? getRawColumnStandaloneLabel(col, scope) : colId;
        },
        includeHeaders,
      );
      if (!tsv) return false;
      const ok = await writeTextToClipboard(tsv);
      if (ok) {
        const stats = computeRawSelectionStats(
          api.getAllDisplayedColumns(),
          selection,
          (index) => api.getDisplayedRowAtIndex(index)?.data,
        );
        const desc = stats
          ? `已复制 ${stats.rowCount} 行 × ${stats.colCount} 列`
          : '已复制选区';
        setStatusMessage(desc);
        toast.success(desc);
      } else {
        toast.error('浏览器未授予剪贴板写入权限');
      }
      return ok;
    },
    [columnsByKey, scope, selectionRef],
  );

  // 实时选区统计（Excel 状态栏）
  const selectionStats = useMemo(() => {
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed() || !selectionSnapshot) return null;
    return computeRawSelectionStats(
      api.getAllDisplayedColumns(),
      selectionSnapshot,
      (index) => api.getDisplayedRowAtIndex(index)?.data,
    );
  }, [gridViewRevision, selectionSnapshot]);

  // 快捷键处理（Ctrl+C 复制选区 / Shift+方向键扩选 / / 搜索 / Esc 关闭）
  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const insideInput =
        activeEl instanceof HTMLElement &&
        Boolean(
          activeEl.closest('input, textarea, [contenteditable="true"]'),
        );

      if (event.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (selectionSnapshot) {
          clearSelection();
          return;
        }
        if (drawerOpen) {
          closeDetailDrawer();
        }
        return;
      }

      if (event.key === '/' && !insideInput && !drawerOpen) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'c' &&
        !insideInput &&
        selectionSnapshot
      ) {
        const nativeSelection = window.getSelection()?.toString() || '';
        if (nativeSelection.length > 0) return;
        event.preventDefault();
        void copySelectionToClipboard(false);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [
    clearSelection,
    closeDetailDrawer,
    contextMenu,
    copySelectionToClipboard,
    drawerOpen,
    selectionSnapshot,
  ]);

  const handleGridKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (
        event.shiftKey &&
        (event.key === 'ArrowUp' ||
          event.key === 'ArrowDown' ||
          event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight')
      ) {
        const api = gridRef.current?.api;
        if (!api || api.isDestroyed()) return;
        const focused = api.getFocusedCell();
        const fallback = selectionSnapshot?.end ??
          (focused
            ? {
                rowIndex: focused.rowIndex,
                colId: focused.column.getColId(),
              }
            : null);
        if (!fallback || fallback.colId === '__selection') return;
        event.preventDefault();
        extendSelection(api, fallback, event.key);
      }
    },
    [extendSelection, selectionSnapshot],
  );

  const handleGridContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const headerEl = target.closest<HTMLElement>('.ag-header-cell[col-id]');
      if (headerEl) {
        const colId = headerEl.getAttribute('col-id');
        if (!colId || colId === '__selection') return;
        event.preventDefault();
        const col = columnsByKey.get(colId);
        setContextMenu({
          kind: 'header',
          x: event.clientX,
          y: event.clientY,
          colId,
          column: col,
          displayLabel: col ? getRawColumnDisplayLabel(col, scope) : colId,
        });
        return;
      }

      const cellEl = target.closest<HTMLElement>('.ag-cell[col-id]');
      const rowEl = cellEl?.closest<HTMLElement>('[row-index]');
      const colId = cellEl?.getAttribute('col-id');
      const rowIndexStr = rowEl?.getAttribute('row-index');
      if (!cellEl || !colId || colId === '__selection' || rowIndexStr == null) {
        return;
      }
      const rowIndex = Number(rowIndexStr);
      const api = gridRef.current?.api;
      const row = api?.getDisplayedRowAtIndex(rowIndex)?.data;
      if (!row) return;

      event.preventDefault();
      // 如果右键落在当前选区之外，则将选区收敛到当前单元格
      const currentSel = selectionSnapshot;
      if (!currentSel) {
        selectRange({ rowIndex, colId });
      } else if (api) {
        const cols = api.getAllDisplayedColumns();
        const anchorColIdx = cols.findIndex(
          (c) => c.getColId() === currentSel.anchor.colId,
        );
        const endColIdx = cols.findIndex(
          (c) => c.getColId() === currentSel.end.colId,
        );
        const clickColIdx = cols.findIndex((c) => c.getColId() === colId);
        const inside =
          rowIndex >=
            Math.min(currentSel.anchor.rowIndex, currentSel.end.rowIndex) &&
          rowIndex <=
            Math.max(currentSel.anchor.rowIndex, currentSel.end.rowIndex) &&
          clickColIdx >= Math.min(anchorColIdx, endColIdx) &&
          clickColIdx <= Math.max(anchorColIdx, endColIdx);
        if (!inside) selectRange({ rowIndex, colId });
      }

      const col = columnsByKey.get(colId);
      const rawValue = row.cells?.[colId];
      const displayText = col
        ? formatRawCellValue(col, rawValue)
        : rawValue == null
          ? '—'
          : String(rawValue);

      setContextMenu({
        kind: 'cell',
        x: event.clientX,
        y: event.clientY,
        rowIndex,
        colId,
        row,
        column: col,
        displayText,
        rawValue,
      });
    },
    [columnsByKey, scope, selectRange, selectionSnapshot],
  );

  const onRowDoubleClicked = useCallback(
    (event: CellDoubleClickedEvent<GridRow>) => {
      if (consumeDoubleClickSuppressed()) return;
      if (!event.data) return;
      openDetailDrawer(event.data);
    },
    [consumeDoubleClickSuppressed, openDetailDrawer],
  );

  const clearAllFilters = useCallback(() => {
    setQuery('');
    setHomepageFilters(INITIAL_RAW_HOMEPAGE_FILTERS);
    const api = gridRef.current?.api;
    if (api && !api.isDestroyed()) {
      api.setFilterModel(null);
    }
    setStatusMessage('已清除全部筛选条件');
  }, []);

  const hasAnyFilter =
    Boolean(query.trim()) ||
    hasActiveRawHomepageFilters(homepageFilters) ||
    activeHeaderFilterCount > 0;
  const hasCustomLayout = hasCustomScopeLayout(scopePref);

  const activeScopeMeta = RAW_DATA_SCOPES.find((item) => item.id === scope);

  return (
    <section
      className={`raw-data-page raw-wb-density-${preferences.appearance.density}`}
    >
      <div className="raw-data-workspace raw-wb-workspace">
        {/* 第 1 层：紧凑工作区工具栏 */}
        <header
          className="raw-wb-toolbar"
          role="toolbar"
          aria-label="原始数据工作表操作栏"
          aria-controls={gridRegionId}
        >
          <div className="raw-wb-toolbar-left" role="group" aria-label="检索与聚焦">
            <div className="raw-search raw-wb-search">
              <Search size={14} className="shrink-0" aria-hidden="true" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜 SKU / 款号 / 颜色 / 状态（按 / 聚焦）"
                aria-label="搜索全部字段"
              />
              {query && (
                <button
                  type="button"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  title="清空搜索"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>

            <span
              className="raw-wb-sep"
              role="separator"
              aria-orientation="vertical"
            />

            <StatusFilterPopover
              selectedStatuses={homepageFilters.selectedStatuses}
              statusOptions={homepageFacets.statusOptions}
              onChange={(vals) =>
                updateHomepageFilter(
                  'selectedStatuses',
                  vals as SpuV9StatusFilterKey[],
                )
              }
            />

            <GenderFilterPopover
              selectedGenders={homepageFilters.selectedGenders}
              genderStats={homepageFacets.genderStats}
              onChange={(vals) => updateHomepageFilter('selectedGenders', vals)}
            />

            <LeafCategoryFilterPopover
              selectedCategories={homepageFilters.selectedLeafCategories}
              categoryStats={homepageFacets.leafCategoryStats}
              totalCount={homepageFacets.leafTotalCount}
              onChange={(vals) =>
                updateHomepageFilter('selectedLeafCategories', vals)
              }
            />

            <MoreFilterPopover
              selectedPmcCategories={homepageFilters.selectedPmcCategories}
              pmcCategories={homepageFacets.pmcCategories}
              onPmcChange={(vals) =>
                updateHomepageFilter('selectedPmcCategories', vals)
              }
              selectedPositions={homepageFilters.selectedPositions}
              onPositionChange={(vals) =>
                updateHomepageFilter('selectedPositions', vals)
              }
              orderJudgment={homepageFilters.orderJudgmentFilter}
              onOrderJudgmentChange={(val) =>
                updateHomepageFilter('orderJudgmentFilter', val)
              }
              inTransitTypes={homepageFilters.inTransitTypes}
              onInTransitChange={(vals) =>
                updateHomepageFilter('inTransitTypes', vals)
              }
              sales30dMin={homepageFilters.sales30dMin}
              setSales30dMin={(val) => updateHomepageFilter('sales30dMin', val)}
              sales30dMax={homepageFilters.sales30dMax}
              setSales30dMax={(val) => updateHomepageFilter('sales30dMax', val)}
              availableMin={homepageFilters.availableMin}
              setAvailableMin={(val) =>
                updateHomepageFilter('availableMin', val)
              }
              availableMax={homepageFilters.availableMax}
              setAvailableMax={(val) =>
                updateHomepageFilter('availableMax', val)
              }
              onResetMore={resetMoreFilters}
            />

            <SortFilterPopover
              value={sortBy}
              sortOrder={sortOrder}
              onSortOrderChange={handleSelectHomepageSortOrder}
              options={SPU_SORT_OPTIONS}
              onChange={handleSelectHomepageSortBy}
              storageKey={RAW_DATA_DEFAULT_SORT_STORAGE_KEY}
              fallbackDefaultKey="trend"
            />

            {hasAnyFilter && (
              <button
                type="button"
                className="spu-v2-reset-filters-btn font-mono"
                onClick={clearAllFilters}
                title="清空搜索与全部筛选条件"
              >
                <RotateCcw size={12} />
                <span>重置</span>
              </button>
            )}
          </div>

          <div className="raw-wb-toolbar-right" role="group" aria-label="字段、样式与导出">
            <RawColumnManagerPopover
              scope={scope}
              availableColumns={availableColumns}
              visibleKeySet={visibleKeySet}
              pinnedLeftKeySet={pinnedLeftKeySet}
              columnWidths={scopePref.columnWidths}
              estimatedWidths={estimatedWidths}
              onToggleColumn={handleToggleColumn}
              onToggleGroup={handleToggleGroup}
              onTogglePin={handleTogglePin}
              onSelectAll={handleSelectAllColumns}
              onResetDefaultColumns={handleResetDefaultColumns}
              onClearNonPinned={handleClearNonPinned}
            />

            <RawStyleSettingsPopover
              appearance={preferences.appearance}
              hasCustomLayout={hasCustomLayout}
              onUpdateAppearance={updateAppearance}
              onAutoSizeAllColumns={handleAutoSizeAllColumns}
              onResetCurrentScopeLayout={handleResetCurrentScopeLayout}
              onResetAllPreferences={handleResetAllPreferences}
            />

            <div className="raw-wb-export-group">
              <button
                type="button"
                className="raw-wb-export-main"
                onClick={() => void handleExportExcel(false)}
                disabled={exportingExcel}
                title="按当前视图列序、列宽与筛选排序导出带样式的 Excel (.xlsx)"
              >
                <FileSpreadsheet size={14} aria-hidden="true" />
                <span>{exportingExcel ? '导出中…' : '导出 Excel'}</span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="raw-wb-export-more"
                    aria-label="更多导出选项"
                    title="更多导出格式"
                  >
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void handleExportExcel(false)}>
                    <FileSpreadsheet size={14} aria-hidden="true" />
                    <span>导出当前视图 (.xlsx)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={checkedRowIds.size === 0}
                    onClick={() => void handleExportExcel(true)}
                  >
                    <FileSpreadsheet size={14} aria-hidden="true" />
                    <span>仅导出已勾选行 ({checkedRowIds.size} 行)</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleExportCsv}>
                    <Download size={14} aria-hidden="true" />
                    <span>导出 CSV (UTF-8 BOM)</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {/* 第 2 层：视图切面条 + 当前规则指示 */}
        <div className="raw-wb-scope-bar">
          <div
            ref={scopeTabListRef}
            className="raw-wb-scope-tabs"
            role="tablist"
            aria-label="数据视图切面"
          >
            {RAW_DATA_SCOPES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                className="raw-wb-scope-tab"
                aria-selected={scope === item.id}
                onClick={() => {
                  clearSelection();
                  setScope(item.id);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="raw-wb-scope-meta">
            <span
              className="raw-wb-sort-badge"
              title="当前生效排序规则（点击列头可随时切换自定义排序）"
            >
              {resolvedSort.reason}
            </span>
            {hasCustomLayout && (
              <button
                type="button"
                className="raw-wb-reset-pill"
                onClick={handleResetCurrentScopeLayout}
                title="已记住本切面的列宽/排序/字段设置，点击恢复默认"
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>重置本页布局</span>
              </button>
            )}
          </div>
        </div>

        {/* 主体：Excel 风格工作表网格 */}
        <div
          id={gridRegionId}
          ref={gridWrapperRef}
          className={`raw-wb-grid-wrap ${preferences.appearance.gridLines === 'both' ? 'is-full-grid' : 'is-horizontal-grid'}`}
          role="region"
          aria-label={`${activeScopeMeta?.label || '原始'}数据工作表`}
          onPointerDownCapture={onPointerDownCapture}
          onClickCapture={onClickCapture}
          onKeyDownCapture={handleGridKeyDown}
          onContextMenu={handleGridContextMenu}
          onDragStartCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest('.ag-cell[col-id]')
            ) {
              event.preventDefault();
            }
          }}
        >
          <AgGridReact<GridRow>
            ref={gridRef}
            theme={gridTheme}
            rowData={quickFilteredRows}
            columnDefs={columnDefs}
            defaultColDef={defaultColDef}
            tooltipShowDelay={240}
            localeText={CHINESE_GRID_LOCALE}
            quickFilterText={query}
            pagination={false}
            animateRows={false}
            suppressContextMenu
            rowHeight={densityMetrics.rowHeight}
            headerHeight={densityMetrics.headerHeight}
            groupHeaderHeight={
              scope === 'all' ? densityMetrics.groupHeaderHeight : undefined
            }
            rowBuffer={6}
            getRowId={getRawDataRowId}
            onGridReady={handleGridReady}
            onModelUpdated={handleModelUpdated}
            onBodyScroll={refreshSelection}
            onGridSizeChanged={refreshSelection}
            onColumnResized={onColumnResized}
            onColumnMoved={onColumnMoved}
            onColumnPinned={onColumnPinned}
            onSortChanged={onSortChanged}
            onCellDoubleClicked={onRowDoubleClicked}
            loading={loading}
            noRowsOverlayComponent={RawDataNoRowsOverlay}
          />
          <div
            ref={overlayRef}
            className="raw-wb-selection-overlay"
            aria-hidden="true"
            hidden
          >
            <span />
            <span />
            <span />
          </div>
        </div>

        {/* 底部：Excel 实时汇总状态栏 */}
        <footer className="raw-wb-statusbar">
          <div className="raw-wb-status-left">
            <span>
              {loading
                ? '正在同步快照…'
                : displayedRowCount === allRows.length
                  ? `共 ${num(allRows.length)} 行`
                  : `显示 ${num(displayedRowCount)} / ${num(allRows.length)} 行`}
            </span>
            <span className="raw-wb-status-dot" aria-hidden="true">
              ·
            </span>
            <span>
              {selectedColumns.length} 列（冻结 {pinnedLeftKeys.length} 列）
            </span>
            {checkedRowIds.size > 0 && (
              <>
                <span className="raw-wb-status-dot" aria-hidden="true">
                  ·
                </span>
                <span className="raw-wb-status-highlight">
                  已勾选 {num(checkedRowIds.size)} 行
                </span>
                <button
                  type="button"
                  className="raw-wb-status-link"
                  onClick={() => setCheckedRowIds(new Set())}
                >
                  清空勾选
                </button>
              </>
            )}
          </div>

          <div className="raw-wb-status-right">
            {selectionStats ? (
              <div className="raw-wb-calc-strip" aria-label="框选区域实时汇总">
                <span>
                  选区{' '}
                  <strong>
                    {selectionStats.rowCount}×{selectionStats.colCount}
                  </strong>
                </span>
                {selectionStats.numericCount > 0 && (
                  <>
                    <span>
                      计数 <strong>{num(selectionStats.numericCount)}</strong>
                    </span>
                    <button
                      type="button"
                      className="raw-wb-calc-copy"
                      title="点击复制求和结果"
                      onClick={() => {
                        void writeTextToClipboard(
                          String(selectionStats.sum),
                        ).then((ok) => {
                          if (ok) {
                            toast.success(
                              `已复制求和值：${formatStatNumber(selectionStats.sum)}`,
                            );
                          }
                        });
                      }}
                    >
                      求和{' '}
                      <strong>{formatStatNumber(selectionStats.sum)}</strong>
                    </button>
                    <span>
                      均值 <strong>{formatStatNumber(selectionStats.avg)}</strong>
                    </span>
                    <span>
                      最小 <strong>{formatStatNumber(selectionStats.min)}</strong>
                    </span>
                    <span>
                      最大 <strong>{formatStatNumber(selectionStats.max)}</strong>
                    </span>
                  </>
                )}
              </div>
            ) : (
              <span className="raw-wb-status-hint">
                左键拖选可实时统计并 Ctrl+C 复制 · 右键查看更多操作 · 双击行打开决策详情
              </span>
            )}
          </div>
        </footer>
      </div>

      {/* 屏幕阅读器状态播报（位于 toolbar 外部，符合无障碍规范） */}
      <p className="sr-only" role="status">
        {statusMessage}
      </p>

      <RawGridContextMenu
        contextMenu={contextMenu}
        hasMultiCellSelection={Boolean(
          selectionSnapshot &&
            (selectionSnapshot.anchor.rowIndex !==
              selectionSnapshot.end.rowIndex ||
              selectionSnapshot.anchor.colId !== selectionSnapshot.end.colId),
        )}
        pinnedLeftKeySet={pinnedLeftKeySet}
        canHideColumn={visibleKeys.length > 1}
        onClose={() => setContextMenu(null)}
        onCopySelection={(includeHeaders) => {
          void copySelectionToClipboard(includeHeaders);
        }}
        onCopyText={(text, message) => {
          void writeTextToClipboard(text).then((ok) => {
            if (ok) toast.success(message);
          });
        }}
        onOpenDetail={openDetailDrawer}
        onFilterBySpu={(spu) => setQuery(spu)}
        onFilterEquals={(colId, column, displayText, rawValue) => {
          const api = gridRef.current?.api;
          if (!api || api.isDestroyed()) return;
          const rawText =
            rawValue != null && String(rawValue).trim() !== ''
              ? String(rawValue).trim()
              : displayText;
          const isNum =
            Boolean(column) && isNumericColumnKind(classifyRawColumn(column!));
          const numericVal = isNum
            ? parseFiniteNumber(rawValue) ?? parseFiniteNumber(rawText)
            : null;
          void api
            .setColumnFilterModel(
              colId,
              isNum && numericVal !== null
                ? {
                    filterType: 'number',
                    type: 'equals',
                    filter: numericVal,
                  }
                : {
                    filterType: 'text',
                    type: 'equals',
                    filter: rawText,
                  },
            )
            .then(() => {
              if (!api.isDestroyed()) api.onFilterChanged();
            });
        }}
        onTogglePin={handleTogglePin}
        onAutoSizeColumn={(colId) => {
          gridRef.current?.api?.autoSizeColumns([colId], false);
        }}
        onAutoSizeAllColumns={handleAutoSizeAllColumns}
        onSortColumn={(colId, direction) => {
          updateScopePref(scope, (current) => ({
            ...current,
            customSortModel: [{ colId, sort: direction }],
          }));
        }}
        onHideColumn={handleToggleColumn}
      />

      <ImageHoverPreviewCard image={hoveredImage} />

      {drawerOpen && selectedItem && (
        <aside
          className="raw-detail-layer"
          aria-label={`${show(selectedItem.cells.skuCode)} SKU 决策分析坞`}
        >
          <div
            ref={drawerRef}
            tabIndex={-1}
            className="raw-detail-drawer"
          >
            <SkuDecisionDock
              item={selectedItem}
              rows={allRows}
              countryScope={countryScope}
              configs={configs}
              decisionRow={decisionRowsByLegacyId?.get(selectedItem.id)}
              onNavigateSku={(direction) => {
                if (allRows.length === 0 || !selectedItem) return;
                const currentIndex = allRows.findIndex(
                  (it) => it.id === selectedItem.id,
                );
                if (currentIndex >= 0) {
                  let nextIndex = currentIndex + direction;
                  if (nextIndex < 0) nextIndex = allRows.length - 1;
                  if (nextIndex >= allRows.length) nextIndex = 0;
                  setSelectedItem(allRows[nextIndex]);
                }
              }}
              onClose={closeDetailDrawer}
              className="raw-unified-detail"
            />
          </div>
        </aside>
      )}

      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
    </section>
  );
}
