import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AgGridReact } from 'ag-grid-react';
import {
  type ColDef,
  type ColGroupDef,
  type GetRowIdParams,
  type GridApi,
  type ICellRendererParams,
  type RowClassParams,
} from 'ag-grid-community';
import { toast } from 'sonner';
import { Check, ChevronRight, Layers, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import { getAppZoomFactor, getZoomedBoundingClientRect, getZoomedViewportSize } from '@/lib/viewport-zoom';
import { useLocale } from '@/i18n';
import type { MaintenanceContextMenuAction } from '@/components/business-ui/MaintenanceContextMenu';
import { copyToClipboard } from '@/components/business-ui/CopyableCode';
import { resolveDisplaySkcCode } from '@shared/style-code-format';
import { SpuCardImage } from './SpuCardImage';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import {
  COLOR_STATUSES,
  POSITION_TIERS,
  PRODUCT_STATUS_CONFIGS,
  getColorStatusLabel,
  getPositionTierLabel,
  getProductStatusLabel,
  type ColorPositionRow,
  type ColorStatus,
  type PositionCountryProp,
  type PositionTier,
  type SpuPositionGroup,
} from './style-position-service';
import {
  useWorkbookSelection,
  workbookClipboard,
  workbookPosition,
  workbookRange,
  workbookTextEditor,
  type WorkbookPosition,
} from './target-workbook-selection';
import {
  flattenPositionGroupsToRows,
  parseClipboardMatrix,
  parseColorStatusToken,
  parsePositionTierToken,
  parseProductStatusToken,
  type PositionWorkbookRow,
} from './position-workbook-helpers';
export {
  flattenPositionGroupsToRows,
  parseColorStatusToken,
  parsePositionTierToken,
  parseProductStatusToken,
  type PositionWorkbookRow,
};
import './position-workbook-grid.css';
import {
  WORKBOOK_GRID_SHARED_PROPS,
  createWorkbookDefaultColDef,
  createWorkbookGridTheme,
  registerWorkbookGridModules,
  syncWorkbookFocusedCell,
} from './workbook/workbook-grid-shared';

registerWorkbookGridModules();

const INTERNAL_POSITION_MIME = 'application/x-position-workbook-grid';

const theme = createWorkbookGridTheme({
  headerBackgroundColor: 'var(--pw-header)',
  headerTextColor: 'var(--pw-header-text)',
  spacing: 4,
});

const COUNTRY_COLUMNS: ReadonlyArray<{
  prop: PositionCountryProp;
  label: string;
  shortCode: string;
}> = [
  { prop: 'thailand', label: '泰国', shortCode: 'TH' },
  { prop: 'philippines', label: '菲律宾', shortCode: 'PH' },
  { prop: 'indonesia', label: '印尼', shortCode: 'ID' },
  { prop: 'malaysia', label: '马来', shortCode: 'MY' },
  { prop: 'vietnam', label: '越南', shortCode: 'VN' },
];

const EDITABLE_TIERS: readonly PositionTier[] = POSITION_TIERS.filter((t) => t !== '未找到');

function resolvePositionRowSkcDisplay(data: PositionWorkbookRow): string {
  const skus = data.colorRow?.skus?.length
    ? data.colorRow.skus
    : (data.colorRow?.skuCodes ?? []);
  return resolveDisplaySkcCode({ spu: data.group.spu, skus }).displayCode;
}

export interface PositionGridContextMenuPayload {
  x: number;
  y: number;
  group: SpuPositionGroup;
  colorRow?: ColorPositionRow;
  customActions: MaintenanceContextMenuAction[];
}

export interface PositionWorkbookGridProps {
  groups: SpuPositionGroup[];
  viewScope: string;
  activeSingleProp?: PositionCountryProp;
  activeCountryLabel: string;
  loading: boolean;
  readOnly: boolean;
  selectedKeys: Set<string>;
  onToggleSelectRow: (key: string) => void;
  onToggleSelectSpu: (group: SpuPositionGroup) => void;
  onToggleSelectAll: () => void;
  isAllSelected: boolean;
  isSomeSelected: boolean;
  onSpuTierChange: (spu: string, country: PositionCountryProp, tier: PositionTier) => void;
  onColorStatusChange: (
    spu: string,
    color: string,
    country: PositionCountryProp,
    status: ColorStatus,
  ) => void;
  onBatchCellColorUpdates: (
    updates: Array<{ spu: string; color: string; country: PositionCountryProp; status: ColorStatus }>,
  ) => void;
  onBatchSpuTierUpdates: (
    updates: Array<{ spu: string; country: PositionCountryProp; tier: PositionTier }>,
  ) => void;
  onBatchProductStatusUpdates: (
    updates: Array<{ spu: string; color?: string; status: string | null }>,
  ) => void;
  onSpuCountryColorsBatchStatus: (
    group: SpuPositionGroup,
    country: PositionCountryProp | 'all',
    status: ColorStatus,
  ) => void;
  onSetRowStatus: (colorRow: ColorPositionRow, status: ColorStatus) => void;
  onColorProductStatusChange: (spu: string, color: string, status: string | null) => void;
  onSpuProductStatusChange: (spu: string, status: string | null) => void;
  onResetRowDraft: (key: string) => void;
  onSpuRevert: (group: SpuPositionGroup) => void;
  onOpenSkuModal: (group: SpuPositionGroup, colorRow: ColorPositionRow) => void;
  onJumpToSpu: (spu: string) => void;
  onOnlyStyle: (spu: string) => void;
  onImagePreview: (src: string, title: string) => void;
  onImageHover?: (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => void;
  onImageHoverMove?: (event: ReactMouseEvent<HTMLElement>) => void;
  onImageHoverEnd?: () => void;
  onOpenContextMenu: (payload: PositionGridContextMenuPayload) => void;
}

type CellEditorPopup =
  | {
      kind: 'tier';
      rowIndex: number;
      rowId: string;
      country: PositionCountryProp;
      countryLabel: string;
      x: number;
      y: number;
      width: number;
    }
  | {
      kind: 'colorStatus';
      rowIndex: number;
      rowId: string;
      country: PositionCountryProp;
      countryLabel: string;
      x: number;
      y: number;
      width: number;
    }
  | {
      kind: 'productStatus';
      rowIndex: number;
      rowId: string;
      x: number;
      y: number;
      width: number;
    };

function parseColMeta(colId: string): {
  kind: 'tier' | 'colorStatus' | 'productStatus' | 'other';
  country?: PositionCountryProp;
} {
  if (colId.startsWith('tier:')) {
    return { kind: 'tier', country: colId.slice(5) as PositionCountryProp };
  }
  if (colId.startsWith('colorStatus:')) {
    return { kind: 'colorStatus', country: colId.slice(12) as PositionCountryProp };
  }
  if (colId === 'productStatus') {
    return { kind: 'productStatus' };
  }
  return { kind: 'other' };
}

const getRowId = ({ data }: GetRowIdParams<PositionWorkbookRow>) => data.id;
const defaultColDef = createWorkbookDefaultColDef<PositionWorkbookRow>();

const WorkbookThumb = memo(function WorkbookThumb({
  src,
  spu,
  onPreview,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
}: {
  src: string;
  spu: string;
  onPreview: (src: string, title: string) => void;
  onHoverEnter?: (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => void;
  onHoverMove?: (event: ReactMouseEvent<HTMLElement>) => void;
  onHoverLeave?: () => void;
}) {
  const { t, tf } = useLocale();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  return (
    <button
      type="button"
      tabIndex={-1}
      className="position-workbook-image"
      onClick={() => {
        onHoverLeave?.();
        onPreview(src, spu);
      }}
      onMouseEnter={(e) => onHoverEnter?.(e, src, spu)}
      onMouseMove={(e) => onHoverMove?.(e)}
      onMouseLeave={() => onHoverLeave?.()}
      aria-label={tf('查看 {spu} 图片', 'View image for {spu}', { spu })}
    >
      {failed ? (
        t('查看', 'View')
      ) : (
        <SpuCardImage
          src={src}
          alt=""
          size="thumb"
          className="bg-none"
          onAllFailed={() => setFailed(true)}
        />
      )}
    </button>
  );
});

export const PositionWorkbookGrid: React.FC<PositionWorkbookGridProps> = memo(
  ({
    groups,
    viewScope,
    activeSingleProp,
    activeCountryLabel,
    loading,
    readOnly,
    selectedKeys,
    onToggleSelectRow,
    onToggleSelectSpu,
    onToggleSelectAll,
    isAllSelected,
    isSomeSelected,
    onSpuTierChange,
    onColorStatusChange,
    onBatchCellColorUpdates,
    onBatchSpuTierUpdates,
    onBatchProductStatusUpdates,
    onSpuCountryColorsBatchStatus,
    onSetRowStatus,
    onColorProductStatusChange,
    onSpuProductStatusChange,
    onResetRowDraft,
    onSpuRevert,
    onOpenSkuModal,
    onJumpToSpu,
    onOnlyStyle,
    onImagePreview,
    onImageHover,
    onImageHoverMove,
    onImageHoverEnd,
    onOpenContextMenu,
  }) => {
    const { locale, isEn, t, tf, td, tc, nf, agGridLocale } = useLocale();
    const hoverCallbacksRef = useRef({ onImageHover, onImageHoverMove, onImageHoverEnd });
    hoverCallbacksRef.current = { onImageHover, onImageHoverMove, onImageHoverEnd };
    const actionCallbacksRef = useRef({
      onImagePreview,
      onJumpToSpu,
      onOpenSkuModal,
      onToggleSelectRow,
      onToggleSelectSpu,
      onToggleSelectAll,
    });
    actionCallbacksRef.current = {
      onImagePreview,
      onJumpToSpu,
      onOpenSkuModal,
      onToggleSelectRow,
      onToggleSelectSpu,
      onToggleSelectAll,
    };
    const selectionStateRef = useRef({
      selectedKeys,
      isAllSelected,
      isSomeSelected,
    });
    selectionStateRef.current = {
      selectedKeys,
      isAllSelected,
      isSomeSelected,
    };
    const handleThumbPreview = useCallback((src: string, title: string) => {
      actionCallbacksRef.current.onImagePreview(src, title);
    }, []);
    const handleJumpToSpuStable = useCallback((spu: string) => {
      actionCallbacksRef.current.onJumpToSpu(spu);
    }, []);
    const handleOpenSkuModalStable = useCallback(
      (group: SpuPositionGroup, colorRow: ColorPositionRow) => {
        actionCallbacksRef.current.onOpenSkuModal(group, colorRow);
      },
      [],
    );
    const handleToggleSelectAllStable = useCallback(() => {
      actionCallbacksRef.current.onToggleSelectAll();
    }, []);
    const handleToggleSelectSpuStable = useCallback((group: SpuPositionGroup) => {
      actionCallbacksRef.current.onToggleSelectSpu(group);
    }, []);
    const handleToggleSelectRowStable = useCallback((key: string) => {
      actionCallbacksRef.current.onToggleSelectRow(key);
    }, []);
    const handleThumbHoverEnter = useCallback(
      (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => {
        hoverCallbacksRef.current.onImageHover?.(event, src, title);
      },
      [],
    );
    const handleThumbHoverMove = useCallback((event: ReactMouseEvent<HTMLElement>) => {
      hoverCallbacksRef.current.onImageHoverMove?.(event);
    }, []);
    const handleThumbHoverLeave = useCallback(() => {
      hoverCallbacksRef.current.onImageHoverEnd?.();
    }, []);
    const gridRef = useRef<AgGridReact<PositionWorkbookRow>>(null);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const [popup, setPopup] = useState<CellEditorPopup | null>(null);
    const [isNarrowViewport, setIsNarrowViewport] = useState(() =>
      typeof window !== 'undefined' ? window.innerWidth < 768 : false,
    );

    useEffect(() => {
      const element = wrapperRef.current;
      if (!element) return;
      const syncNarrow = (width: number) => {
        const next = (width || window.innerWidth) < 768;
        setIsNarrowViewport((prev) => (prev === next ? prev : next));
      };
      syncNarrow(element.clientWidth);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) =>
        syncNarrow(entry.contentRect.width || element.clientWidth),
      );
      observer.observe(element);
      return () => observer.disconnect();
    }, []);

    const {
      overlayRef,
      announcementRef,
      selection,
      clear: clearSelection,
      refresh: refreshSelection,
      retainAt: retainSelectionAt,
      extend: extendSelection,
      onPointerDown,
      onClick: onSelectionClick,
    } = useWorkbookSelection(wrapperRef, gridRef);

    const rowData = useMemo(() => flattenPositionGroupsToRows(groups), [groups]);

    useEffect(() => {
      clearSelection();
      setPopup(null);
    }, [rowData, viewScope, clearSelection]);

    useLayoutEffect(() => {
      if (!popup) return;
      const el = popupRef.current;
      if (!el) return;
      const inset = 6;
      const { width: vw, height: vh } = getZoomedViewportSize();
      el.style.minWidth = `${Math.min(200, Math.max(148, popup.width))}px`;
      el.style.left = `${Math.max(inset, Math.min(popup.x, vw - el.offsetWidth - inset))}px`;
      el.style.top = `${Math.max(inset, Math.min(popup.y, vh - el.offsetHeight - inset))}px`;
    }, [popup]);

    useEffect(() => {
      if (!popup) return;
      const onDown = (event: PointerEvent) => {
        if (!(event.target instanceof Node) || !popupRef.current?.contains(event.target)) {
          setPopup(null);
        }
      };
      const onEsc = (event: KeyboardEvent) => {
        if (event.key === 'Escape') setPopup(null);
      };
      const onResize = () => setPopup(null);
      window.addEventListener('pointerdown', onDown);
      window.addEventListener('keydown', onEsc);
      window.addEventListener('resize', onResize);
      window.addEventListener('scroll', onResize, true);
      return () => {
        window.removeEventListener('pointerdown', onDown);
        window.removeEventListener('keydown', onEsc);
        window.removeEventListener('resize', onResize);
        window.removeEventListener('scroll', onResize, true);
      };
    }, [popup]);

    type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

    const openPopupForCell = useCallback(
      (
        next: DistributiveOmit<CellEditorPopup, 'x' | 'y' | 'width'>,
        targetEl?: Element | null,
      ) => {
        if (readOnly) {
          toast.info(t('当前角色仅可查看，不可编辑', 'Current role is read-only and cannot edit'));
          return;
        }
        const cellEl =
          targetEl?.closest('.ag-cell') ||
          wrapperRef.current?.querySelector(`[row-index="${next.rowIndex}"] .ag-cell`);
        const rect = cellEl ? getZoomedBoundingClientRect(cellEl, getAppZoomFactor()) : undefined;
        setPopup({
          ...next,
          x: rect?.left ?? 80,
          y: (rect?.bottom ?? 120) + 2,
          width: rect?.width ?? 132,
        } as CellEditorPopup);
      },
      [readOnly, t],
    );

    const getRowClass = useCallback(
      ({ data }: RowClassParams<PositionWorkbookRow>) => {
        if (!data) return undefined;
        const classes: string[] = [];
        if (data.firstOfStyle) classes.push('pw-style-start');
        if (data.colorRow && selectedKeys.has(data.colorRow.key)) classes.push('pw-row-selected');
        return classes.join(' ');
      },
      [selectedKeys],
    );

    useEffect(() => {
      const api = gridRef.current?.api;
      if (!api || api.isDestroyed()) return;
      api.refreshCells({ columns: ['select'], force: true });
      api.refreshHeader();
    }, [selectedKeys, isAllSelected, isSomeSelected]);

    const columnDefs = useMemo((): (ColDef<PositionWorkbookRow> | ColGroupDef<PositionWorkbookRow>)[] => {
      const selectHeader = () => {
        const { isAllSelected: allSelected, isSomeSelected: someSelected } = selectionStateRef.current;
        return (
          <input
            type="checkbox"
            checked={allSelected}
            ref={(el) => {
              if (el) el.indeterminate = someSelected;
            }}
            onChange={handleToggleSelectAllStable}
            className="cursor-pointer"
            title={t('全选/取消全选当前列表款色', 'Select / deselect all visible style-colors')}
          />
        );
      };

      const leftPin = isNarrowViewport ? null : ('left' as const);
      const leftCols: ColDef<PositionWorkbookRow>[] = [
        {
          colId: 'select',
          pinned: leftPin,
          lockPinned: !isNarrowViewport,
          width: isNarrowViewport ? 30 : 38,
          minWidth: isNarrowViewport ? 30 : 38,
          headerComponent: selectHeader,
          cellRenderer: ({ data }: ICellRendererParams<PositionWorkbookRow>) => {
            if (!data) return null;
            const { selectedKeys: keys } = selectionStateRef.current;
            if (data.colorRow) {
              const checked = keys.has(data.colorRow.key);
              return (
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleSelectRowStable(data.colorRow!.key)}
                  className="cursor-pointer"
                />
              );
            }
            const spuSelected =
              data.group.colors.length > 0 &&
              data.group.colors.every((c) => keys.has(c.key));
            return (
              <input
                type="checkbox"
                checked={spuSelected}
                onChange={() => handleToggleSelectSpuStable(data.group)}
                className="cursor-pointer"
              />
            );
          },
        },
        {
          colId: 'image',
          headerName: t('图片', 'Image'),
          pinned: leftPin,
          lockPinned: !isNarrowViewport,
          width: isNarrowViewport ? 42 : 58,
          valueGetter: ({ data }) => data?.styleImage ?? '',
          cellClass: 'pw-image-cell',
          cellRenderer: ({ data }: ICellRendererParams<PositionWorkbookRow>) => {
            if (!data) return null;
            const previewTitle = data.colorRow
              ? `${data.group.spu} - ${td(data.colorRow.color)}`
              : data.group.spu;
            return data.styleImage ? (
              <WorkbookThumb
                key={data.styleImage}
                src={data.styleImage}
                spu={previewTitle}
                onPreview={handleThumbPreview}
                onHoverEnter={handleThumbHoverEnter}
                onHoverMove={handleThumbHoverMove}
                onHoverLeave={handleThumbHoverLeave}
              />
            ) : (
              <span className="text-[10px] text-muted-foreground">—</span>
            );
          },
        },
        {
          colId: 'spu',
          headerName: t('款号', 'Style'),
          pinned: leftPin,
          lockPinned: !isNarrowViewport,
          width: isNarrowViewport ? 108 : 148,
          valueGetter: ({ data }) => (data ? resolvePositionRowSkcDisplay(data) : ''),
          cellRenderer: ({ data }: ICellRendererParams<PositionWorkbookRow>) => {
            if (!data) return null;
            const { group } = data;
            const displayCode = resolvePositionRowSkcDisplay(data);
            return (
              <div className="flex items-center gap-1 min-w-0 w-full">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => handleJumpToSpuStable(group.spu)}
                  className="font-mono font-bold text-xs text-primary hover:underline truncate text-left cursor-pointer"
                  title={tf('{code}（点击前往库销看板）', '{code} (click to open inventory board)', { code: displayCode })}
                >
                  {displayCode}
                </button>
                {group.isDraft && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                    title={t('含待保存草稿', 'Has unsaved draft')}
                  />
                )}
              </div>
            );
          },
        },
        {
          colId: 'color',
          headerName: t('颜色 (SKC)', 'Color (SKC)'),
          pinned: leftPin,
          lockPinned: !isNarrowViewport,
          width: isNarrowViewport ? 108 : 158,
          valueGetter: ({ data }) => (data?.colorRow?.color ? td(data.colorRow.color) : t('款级', 'Style-level')),
          cellRenderer: ({ data }: ICellRendererParams<PositionWorkbookRow>) => {
            if (!data) return null;
            const { group, colorRow } = data;
            if (!colorRow) {
              return <span className="text-[11px] text-muted-foreground">{t('款级 (暂无颜色)', 'Style-level (no colors)')}</span>;
            }
            const colorLabel = td(colorRow.color);
            return (
              <div className="flex items-center justify-between gap-1.5 min-w-0 w-full">
                <span className="text-xs font-medium text-foreground truncate" title={colorLabel}>
                  {colorLabel}
                </span>
                {colorRow.skus.length > 0 && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenSkuModalStable(group, colorRow);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 cursor-pointer transition-colors ${
                      colorRow.skuEliminatedCount > 0
                        ? 'bg-destructive/14 text-destructive font-semibold'
                        : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                    title={t('点击查看/调整各尺码 SKU 保留状态', 'Click to view/edit size-level SKU retention status')}
                  >
                    {tf('{count}码', '{count} sz', { count: colorRow.skus.length })}
                  </button>
                )}
              </div>
            );
          },
        },
        {
          colId: 'productStatus',
          headerName: t('商品状态', 'Status'),
          pinned: leftPin,
          lockPinned: !isNarrowViewport,
          width: isNarrowViewport ? 58 : 78,
          valueGetter: ({ data }) =>
            data?.colorRow?.productStatus || data?.group.productStatus || '在售',
          cellClass: 'pw-badge-cell',
          cellClassRules: {
            'pw-draft-cell': ({ data }) =>
              Boolean(
                data?.colorRow?.isProductStatusDraft || data?.group.isProductStatusDraft,
              ),
          },
          cellRenderer: ({
            data,
            node,
            eGridCell,
          }: ICellRendererParams<PositionWorkbookRow>) => {
            if (!data) return null;
            const status = data.colorRow?.productStatus || data.group.productStatus || '在售';
            const cfg = PRODUCT_STATUS_CONFIGS[status] || PRODUCT_STATUS_CONFIGS['在售'];
            const statusLabel = getProductStatusLabel(status, locale);
            return (
              <button
                type="button"
                tabIndex={-1}
                disabled={readOnly}
                onClick={(e) => {
                  e.stopPropagation();
                  if (node.rowIndex == null) return;
                  openPopupForCell(
                    {
                      kind: 'productStatus',
                      rowIndex: node.rowIndex,
                      rowId: data.id,
                    },
                    eGridCell,
                  );
                }}
                className={`pw-cell-trigger ${cfg.badgeClass}`}
                title={readOnly ? statusLabel : t('点击切换商品状态', 'Click to toggle product status')}
              >
                <span className="truncate">{statusLabel}</span>
              </button>
            );
          },
        },
      ];

      const metricCols: ColDef<PositionWorkbookRow>[] = [
        {
          colId: 'sales',
          headerName: '7d / 30d / 90d',
          width: 158,
          valueGetter: ({ data }) => {
            const target = data?.colorRow ?? data?.group;
            return target ? `${target.sales7d}/${target.sales30d}/${target.sales90d}` : '';
          },
          cellRenderer: ({ data }: ICellRendererParams<PositionWorkbookRow>) => {
            const target = data?.colorRow ?? data?.group;
            if (!target) return null;
            return (
              <span className="grid grid-cols-3 gap-1 w-full font-mono text-[11px] tabular-nums text-right text-foreground/90">
                <span className="truncate">{target.sales7d}</span>
                <strong className="text-foreground truncate">{target.sales30d}</strong>
                <span className="text-muted-foreground truncate">{target.sales90d}</span>
              </span>
            );
          },
        },
        {
          colId: 'stock',
          headerName: t('可用库存', 'Avail Stock'),
          width: 78,
          valueGetter: ({ data }) => (data?.colorRow ?? data?.group)?.availableStock ?? 0,
          cellRenderer: ({ value }: ICellRendererParams<PositionWorkbookRow>) => (
            <span className="font-mono text-[11px] tabular-nums w-full text-right">
              {nf(Number(value ?? 0))}
            </span>
          ),
        },
      ];

      const buildTierCol = (
        prop: PositionCountryProp,
        label: string,
        width: number,
      ): ColDef<PositionWorkbookRow> => ({
        colId: `tier:${prop}`,
        headerName: t('款级', 'Tier'),
        width,
        valueGetter: ({ data }) => data?.group.spuPositions[prop] ?? '未找到',
        cellClass: 'pw-badge-cell',
        cellClassRules: {
          'pw-draft-cell': ({ data }) => Boolean(data?.group.spuDraftCountries.includes(prop)),
        },
        tooltipValueGetter: ({ data }) => {
          const tier = data?.group.spuPositions[prop] ?? '未找到';
          const tierLabel = getPositionTierLabel(tier, false, locale);
          return tf('{country}款式定位：{tier}（点击修改或按国批量设置颜色）', '{country} Style Tier: {tier} (click to edit or batch-set colors)', {
            country: tc(label),
            tier: tierLabel,
          });
        },
        cellRenderer: ({
          data,
          node,
          eGridCell,
        }: ICellRendererParams<PositionWorkbookRow>) => {
          if (!data) return null;
          if (!data.firstOfStyle && viewScope === 'summary') {
            return <span className="text-[10px] text-muted-foreground/45 w-full text-center">{t('同款', 'Same')}</span>;
          }
          const tier = data.group.spuPositions[prop];
          return (
            <button
              type="button"
              tabIndex={-1}
              disabled={readOnly}
              onClick={(e) => {
                e.stopPropagation();
                if (node.rowIndex == null) return;
                openPopupForCell(
                  {
                    kind: 'tier',
                    rowIndex: node.rowIndex,
                    rowId: data.id,
                    country: prop,
                    countryLabel: label,
                  },
                  eGridCell,
                );
              }}
              className="pw-cell-trigger pw-tier-trigger"
            >
              <PositionBadge
                tier={tier}
                block
                title={tf('定位: {tier}', 'Tier: {tier}', { tier: getPositionTierLabel(tier, false, locale) })}
              />
            </button>
          );
        },
      });

      const buildColorStatusCol = (
        prop: PositionCountryProp,
        label: string,
        width: number,
      ): ColDef<PositionWorkbookRow> => ({
        colId: `colorStatus:${prop}`,
        headerName: t('颜色定位', 'Color Pos'),
        width,
        valueGetter: ({ data }) => data?.colorRow?.[`${prop}Status`] ?? '—',
        cellClass: 'pw-badge-cell',
        cellClassRules: {
          'pw-draft-cell': ({ data }) => Boolean(data?.colorRow?.colorDraftCountries.includes(prop)),
        },
        tooltipValueGetter: ({ data }) => {
          if (!data?.colorRow) return t('该款暂无颜色明细', 'No color details for this style');
          const status = data.colorRow[`${prop}Status`];
          return tf(
            '{country} {color}：{status}（点击修改，支持框选批量粘贴）',
            '{country} {color}: {status} (click to edit; drag-select & paste supported)',
            {
              country: tc(label),
              color: td(data.colorRow.color),
              status: getColorStatusLabel(status, false, locale),
            },
          );
        },
        cellRenderer: ({
          data,
          node,
          eGridCell,
        }: ICellRendererParams<PositionWorkbookRow>) => {
          if (!data?.colorRow) {
            return <span className="text-[10px] text-muted-foreground w-full text-center">—</span>;
          }
          const status = data.colorRow[`${prop}Status`];
          const toneClass =
            status === '淘汰'
              ? 'pw-status-elim'
              : status === '无'
                ? 'pw-status-none'
                : 'pw-status-keep';
          return (
            <button
              type="button"
              tabIndex={-1}
              disabled={readOnly}
              onClick={(e) => {
                e.stopPropagation();
                if (node.rowIndex == null) return;
                openPopupForCell(
                  {
                    kind: 'colorStatus',
                    rowIndex: node.rowIndex,
                    rowId: data.id,
                    country: prop,
                    countryLabel: label,
                  },
                  eGridCell,
                );
              }}
              className={`pw-cell-trigger ${toneClass}`}
            >
              <span>{getColorStatusLabel(status, false, locale)}</span>
            </button>
          );
        },
      });

      if (viewScope === 'summary') {
        const countryGroups: ColGroupDef<PositionWorkbookRow>[] = COUNTRY_COLUMNS.map((col) => ({
          headerName: tc(col.label),
          groupId: `country:${col.prop}`,
          marryChildren: true,
          children: [
            buildTierCol(col.prop, col.label, 72),
            buildColorStatusCol(col.prop, col.label, 74),
          ],
        }));
        return [...leftCols, ...metricCols, ...countryGroups];
      }

      const targetProp = activeSingleProp || 'thailand';
      const singleCountryCols: (ColDef<PositionWorkbookRow> | ColGroupDef<PositionWorkbookRow>)[] = [
        {
          headerName: tc(activeCountryLabel),
          groupId: `single:${targetProp}`,
          marryChildren: true,
          children: [
            buildTierCol(targetProp, activeCountryLabel, 86),
            buildColorStatusCol(targetProp, activeCountryLabel, 92),
          ],
        },
        {
          colId: 'otherCountries',
          headerName: t('其他国参考', 'Other Markets'),
          width: 220,
          valueGetter: ({ data }) =>
            data?.colorRow
              ? COUNTRY_COLUMNS.filter((c) => c.prop !== targetProp)
                  .map((c) => {
                    const st = data.colorRow![`${c.prop}Status`];
                    return isEn
                      ? `${c.shortCode}:${getColorStatusLabel(st, true, locale)}`
                      : `${c.shortCode}${st.slice(0, 1)}`;
                  })
                  .join(' ')
              : '',
          cellRenderer: ({ data }: ICellRendererParams<PositionWorkbookRow>) => {
            if (!data?.colorRow) return null;
            return (
              <div className="flex items-center gap-1 whitespace-nowrap text-[10px] font-mono">
                {COUNTRY_COLUMNS.filter((c) => c.prop !== targetProp).map((c) => {
                  const st = data.colorRow![`${c.prop}Status`];
                  const shortText = isEn ? getColorStatusLabel(st, true, locale) : st.slice(0, 1);
                  return (
                    <span
                      key={c.prop}
                      className={`px-1.5 py-0.5 rounded ${
                        st === '淘汰'
                          ? 'text-destructive bg-destructive/12 font-semibold'
                          : st === '无'
                            ? 'text-muted-foreground bg-muted/60'
                            : 'text-primary bg-primary/12'
                      }`}
                      title={`${tc(c.label)}: ${getColorStatusLabel(st, false, locale)}`}
                    >
                      {c.shortCode}:{shortText}
                    </span>
                  );
                })}
              </div>
            );
          },
        },
      ];
      return [...leftCols, ...metricCols, ...singleCountryCols];
    }, [
      activeCountryLabel,
      activeSingleProp,
      handleJumpToSpuStable,
      handleOpenSkuModalStable,
      handleThumbHoverEnter,
      handleThumbHoverLeave,
      handleThumbHoverMove,
      handleThumbPreview,
      handleToggleSelectAllStable,
      handleToggleSelectRowStable,
      handleToggleSelectSpuStable,
      isEn,
      isNarrowViewport,
      locale,
      nf,
      openPopupForCell,
      readOnly,
      t,
      tc,
      td,
      tf,
      viewScope,
    ]);

    const applyPaste = useCallback(
      (
        clipboardText: string,
        isInternalGrid = false,
        fallbackCell?: WorkbookPosition | null,
      ) => {
        const api = gridRef.current?.api;
        if (readOnly || !api) return false;
        const columns = api.getAllDisplayedColumns();
        const activeRange = selection.current ? workbookRange(columns, selection.current) : null;
        const focused = api.getFocusedCell();
        const anchor =
          fallbackCell ??
          (focused && !focused.rowPinned
            ? { rowIndex: focused.rowIndex, colId: focused.column.getColId() }
            : null);
        const startRow = activeRange ? activeRange.top : anchor?.rowIndex;
        const startColIdx = activeRange
          ? activeRange.left
          : anchor
            ? columns.findIndex((c) => c.getColId() === anchor.colId)
            : -1;
        if (startRow == null || startRow < 0 || startColIdx < 0) return false;

        const matrix = parseClipboardMatrix(clipboardText);
        if (!matrix.length) return false;
        const srcRows = matrix.length;
        const srcCols = Math.max(1, ...matrix.map((r) => r.length));
        const hasRange = Boolean(
          activeRange && (activeRange.bottom > activeRange.top || activeRange.right > activeRange.left),
        );
        const targetRows =
          hasRange && activeRange
            ? srcRows === 1
              ? activeRange.bottom - activeRange.top + 1
              : activeRange.top === activeRange.bottom
                ? srcRows
                : Math.min(srcRows, activeRange.bottom - activeRange.top + 1)
            : srcRows;

        const useLogicalCols = !isInternalGrid || srcCols === 1;
        const editableCols: Array<{ colIdx: number; colId: string }> = [];
        const colLimit = hasRange && activeRange ? activeRange.right : columns.length - 1;
        for (let c = startColIdx; c <= colLimit; c += 1) {
          const colId = columns[c]?.getColId() || '';
          const meta = parseColMeta(colId);
          if (meta.kind !== 'other') {
            editableCols.push({ colIdx: c, colId });
          }
        }
        if (useLogicalCols && editableCols.length === 0) return false;

        const targetCols = useLogicalCols
          ? hasRange && activeRange
            ? srcCols === 1
              ? editableCols.length
              : Math.min(srcCols, editableCols.length)
            : Math.min(srcCols, editableCols.length)
          : hasRange && activeRange
            ? srcCols === 1
              ? activeRange.right - activeRange.left + 1
              : srcCols
            : srcCols;

        const colorUpdates: Array<{
          spu: string;
          color: string;
          country: PositionCountryProp;
          status: ColorStatus;
        }> = [];
        const tierUpdates = new Map<string, { spu: string; country: PositionCountryProp; tier: PositionTier }>();
        const productUpdates: Array<{
          spu: string;
          color?: string;
          status: string | null;
        }> = [];

        for (let rOff = 0; rOff < targetRows; rOff++) {
          const row = api.getDisplayedRowAtIndex(startRow + rOff)?.data;
          if (!row) break;
          const srcRow = matrix[rOff % srcRows] ?? [''];
          for (let cOff = 0; cOff < targetCols; cOff++) {
            const colId = useLogicalCols
              ? editableCols[cOff]?.colId || ''
              : columns[startColIdx + cOff]?.getColId() || '';
            const meta = parseColMeta(colId);
            if (meta.kind === 'other') continue;
            const cellText = srcRow[cOff % srcRow.length] ?? '';
            if (meta.kind === 'colorStatus' && meta.country && row.colorRow) {
              const status = parseColorStatusToken(cellText);
              if (!status) {
                toast.error(tf('「{text}」不是有效的颜色定位（保留 / 淘汰 / 无）', '"{text}" is not a valid color status (Retain / Obsolete / None)', { text: cellText }));
                return true;
              }
              colorUpdates.push({
                spu: row.group.spu,
                color: row.colorRow.color,
                country: meta.country,
                status,
              });
            } else if (meta.kind === 'tier' && meta.country) {
              const trimmed = cellText.trim();
              const lower = trimmed.toLowerCase();
              if (trimmed === '未找到' || trimmed === '未定位' || lower === 'unassigned' || lower === 'unset') continue;
              const tier = parsePositionTierToken(cellText);
              if (!tier) {
                toast.error(tf('「{text}」不是有效的款式定位（T0 / T1 / T2 / 新品 / 礼品 / 淘汰）', '"{text}" is not a valid style tier (T0 / T1 / T2 / New Arrival / Gift / Obsolete)', { text: cellText }));
                return true;
              }
              tierUpdates.set(`${row.group.spu}|${meta.country}`, {
                spu: row.group.spu,
                country: meta.country,
                tier,
              });
            } else if (meta.kind === 'productStatus') {
              const parsed = parseProductStatusToken(cellText);
              if (parsed === undefined) {
                toast.error(tf('「{text}」不是有效的商品状态（在售 / 停售）', '"{text}" is not a valid product status (On Sale / Discontinued)', { text: cellText }));
                return true;
              }
              productUpdates.push({
                spu: row.group.spu,
                color: row.colorRow?.color,
                status: parsed,
              });
            }
          }
        }

        let applied = 0;
        if (colorUpdates.length > 0) {
          onBatchCellColorUpdates(colorUpdates);
          applied += colorUpdates.length;
        }
        const batchTiers = Array.from(tierUpdates.values());
        if (batchTiers.length > 0) {
          onBatchSpuTierUpdates(batchTiers);
          applied += batchTiers.length;
        }
        if (productUpdates.length > 0) {
          onBatchProductStatusUpdates(productUpdates);
          applied += productUpdates.length;
        }
        if (applied > 0) {
          toast.success(tf('已批量粘贴更新 {count} 项定位设置', 'Pasted and updated {count} positioning item(s)', { count: applied }));
          return true;
        }
        return false;
      },
      [
        onBatchCellColorUpdates,
        onBatchProductStatusUpdates,
        onBatchSpuTierUpdates,
        readOnly,
        selection,
        tf,
      ],
    );

    const handleCopy = useCallback(
      (event: ClipboardEvent<HTMLDivElement>) => {
        if (workbookTextEditor(event.target)) return;
        const api = gridRef.current?.api;
        if (!api) return;
        const focused = api.getFocusedCell();
        const cell =
          selection.current?.anchor ??
          (focused && !focused.rowPinned
            ? { rowIndex: focused.rowIndex, colId: focused.column.getColId() }
            : null);
        if (!cell) return;
        const text = workbookClipboard(
          api.getAllDisplayedColumns(),
          selection.current ?? { anchor: cell, end: cell },
          (index) => api.getDisplayedRowAtIndex(index),
          (row, column) => {
            const colId = column.getColId();
            if (colId === 'image') return row.data?.styleImage ?? '';
            return api.getCellValue<string | number>({ rowNode: row, colKey: column });
          },
        );
        if (text == null) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', text);
        event.clipboardData.setData(INTERNAL_POSITION_MIME, '1');
      },
      [selection],
    );

    const handlePaste = useCallback(
      (event: ClipboardEvent<HTMLDivElement>) => {
        if (readOnly || workbookTextEditor(event.target)) return;
        const text = event.clipboardData.getData('text/plain');
        if (!text && !event.clipboardData.types.includes('text/plain')) return;
        const isInternalGrid = event.clipboardData.types.includes(INTERNAL_POSITION_MIME);
        if (applyPaste(text, isInternalGrid)) {
          event.preventDefault();
        }
      },
      [applyPaste, readOnly],
    );

    const handleKeyDown = useCallback(
      (event: ReactKeyboardEvent<HTMLDivElement>) => {
        const api = gridRef.current?.api;
        if (!api || workbookTextEditor(event.target)) return;
        if (event.key === 'Escape' && clearSelection()) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === 'c' &&
          selection.current
        ) {
          const text = workbookClipboard(
            api.getAllDisplayedColumns(),
            selection.current,
            (index) => api.getDisplayedRowAtIndex(index),
            (row, column) => api.getCellValue<string | number>({ rowNode: row, colKey: column }),
          );
          if (text != null) {
            event.preventDefault();
            event.stopPropagation();
            void copyToClipboard(text).then((ok) => {
              if (ok) toast.success(t('已复制选区', 'Copied selection'));
            });
          }
          return;
        }
        const extend =
          event.shiftKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key);
        if (extend) {
          const focused = api.getFocusedCell();
          if (focused && !focused.rowPinned) {
            event.preventDefault();
            event.stopPropagation();
            extendSelection(
              api,
              { rowIndex: focused.rowIndex, colId: focused.column.getColId() },
              event.key,
            );
          }
        }
      },
      [clearSelection, extendSelection, selection, t],
    );

    const handleContextMenu = useCallback(
      (event: ReactMouseEvent<HTMLDivElement>) => {
        if (workbookTextEditor(event.target)) return;
        const api = gridRef.current?.api;
        const cell = api && workbookPosition(event.currentTarget, api, event.target, event.clientY);
        if (!api || !cell) return;
        event.preventDefault();
        const columns = api.getAllDisplayedColumns();
        retainSelectionAt(columns, cell);
        const row = api.getDisplayedRowAtIndex(cell.rowIndex)?.data;
        if (!row) return;

        const meta = parseColMeta(cell.colId);
        const targetCountryProp =
          meta.country ?? activeSingleProp ?? 'all';
        const targetCountryName =
          targetCountryProp === 'all'
            ? t('全站', 'All Markets')
            : tc(COUNTRY_COLUMNS.find((c) => c.prop === targetCountryProp)?.label ?? t('该国', 'Market'));

        const activeRange = selection.current ? workbookRange(columns, selection.current) : null;
        const selectedColorTargets: Array<{
          spu: string;
          color: string;
          country: PositionCountryProp;
        }> = [];
        if (activeRange) {
          for (let r = activeRange.top; r <= activeRange.bottom; r++) {
            const rData = api.getDisplayedRowAtIndex(r)?.data;
            if (!rData?.colorRow) continue;
            for (let c = activeRange.left; c <= activeRange.right; c++) {
              const colMeta = parseColMeta(columns[c]?.getColId() || '');
              if (colMeta.kind === 'colorStatus' && colMeta.country) {
                selectedColorTargets.push({
                  spu: rData.group.spu,
                  color: rData.colorRow.color,
                  country: colMeta.country,
                });
              }
            }
          }
        }

        const customActions: MaintenanceContextMenuAction[] = [];

        if (!readOnly && selectedColorTargets.length > 1) {
          customActions.push(
            {
              key: 'range-keep',
              label: tf('选区全部设为保留 ({count} 格)', 'Set Selection to Retain ({count})', { count: selectedColorTargets.length }),
              icon: Check,
              iconColor: 'text-primary',
              onSelect: () =>
                onBatchCellColorUpdates(
                  selectedColorTargets.map((item) => ({ ...item, status: '保留' })),
                ),
            },
            {
              key: 'range-elim',
              label: tf('选区全部设为淘汰 ({count} 格)', 'Set Selection to Obsolete ({count})', { count: selectedColorTargets.length }),
              icon: ShieldAlert,
              variant: 'destructive',
              onSelect: () =>
                onBatchCellColorUpdates(
                  selectedColorTargets.map((item) => ({ ...item, status: '淘汰' })),
                ),
            },
            {
              key: 'range-none',
              label: tf('选区全部设为无 ({count} 格)', 'Set Selection to None ({count})', { count: selectedColorTargets.length }),
              onSelect: () =>
                onBatchCellColorUpdates(
                  selectedColorTargets.map((item) => ({ ...item, status: '无' })),
                ),
            },
          );
        }

        if (!readOnly && row.group.colors.length > 0) {
          customActions.push(
            {
              key: 'spu-country-keep',
              label: tf('本款{country}全色保留', 'Retain All Colors ({country})', { country: targetCountryName }),
              icon: Check,
              iconColor: 'text-emerald-600',
              onSelect: () =>
                onSpuCountryColorsBatchStatus(row.group, targetCountryProp, '保留'),
            },
            {
              key: 'spu-country-elim',
              label: tf('本款{country}全色淘汰', 'Mark All Colors Obsolete ({country})', { country: targetCountryName }),
              icon: ShieldAlert,
              variant: 'destructive',
              onSelect: () =>
                onSpuCountryColorsBatchStatus(row.group, targetCountryProp, '淘汰'),
            },
            {
              key: 'spu-country-none',
              label: tf('本款{country}全色设为无', 'Set All Colors to None ({country})', { country: targetCountryName }),
              onSelect: () =>
                onSpuCountryColorsBatchStatus(row.group, targetCountryProp, '无'),
            },
          );
        }

        if (!readOnly && row.colorRow) {
          customActions.push(
            {
              key: 'color-keep-all',
              label: tf('本色全站保留 ({color})', 'Retain Color Everywhere ({color})', { color: td(row.colorRow.color) }),
              icon: Check,
              iconColor: 'text-primary',
              onSelect: () => onSetRowStatus(row.colorRow!, '保留'),
            },
            {
              key: 'color-elim-all',
              label: tf('本色全站淘汰 ({color})', 'Mark Color Obsolete Everywhere ({color})', { color: td(row.colorRow.color) }),
              icon: ShieldAlert,
              variant: 'destructive',
              onSelect: () => onSetRowStatus(row.colorRow!, '淘汰'),
            },
          );
        }

        customActions.push({
          key: 'only-spu',
          label: tf('筛选仅看此款 ({spu})', 'Filter to Style ({spu})', { spu: row.group.spu }),
          icon: Search,
          iconColor: 'text-primary',
          onSelect: () => onOnlyStyle(row.group.spu),
        });

        if (row.colorRow && row.colorRow.skus.length > 0) {
          customActions.push({
            key: 'manage-sku-sizes',
            label: tf('管理尺码定位 ({count} 码)', 'Manage Size Status ({count} sizes)', { count: row.colorRow.skus.length }),
            icon: Layers,
            iconColor: 'text-indigo-500',
            onSelect: () => onOpenSkuModal(row.group, row.colorRow!),
          });
        }

        if (row.colorRow?.isDraft) {
          customActions.push({
            key: 'revert-row',
            label: t('撤销本行草稿', 'Revert Row Draft'),
            icon: RotateCcw,
            iconColor: 'text-amber-600',
            onSelect: () => onResetRowDraft(row.colorRow!.key),
          });
        } else if (row.group.isDraft) {
          customActions.push({
            key: 'revert-spu',
            label: t('撤销本款修改', 'Revert Style Drafts'),
            icon: RotateCcw,
            iconColor: 'text-amber-600',
            onSelect: () => onSpuRevert(row.group),
          });
        }

        onOpenContextMenu({
          x: event.clientX,
          y: event.clientY,
          group: row.group,
          colorRow: row.colorRow,
          customActions,
        });
      },
      [
        activeSingleProp,
        onBatchCellColorUpdates,
        onOnlyStyle,
        onOpenContextMenu,
        onOpenSkuModal,
        onResetRowDraft,
        onSetRowStatus,
        onSpuCountryColorsBatchStatus,
        onSpuRevert,
        readOnly,
        retainSelectionAt,
        selection,
        t,
        tc,
        td,
        tf,
      ],
    );

    const popupRow = popup && rowData[popup.rowIndex]?.id === popup.rowId ? rowData[popup.rowIndex] : null;

    return (
      <div
        ref={wrapperRef}
        className="position-workbook-grid"
        role="region"
        aria-label={t('款色定位工作簿表格', 'Style-Color Positioning Workbook')}
        tabIndex={-1}
        onCopyCapture={handleCopy}
        onPasteCapture={handlePaste}
        onKeyDownCapture={handleKeyDown}
        onContextMenuCapture={handleContextMenu}
        onPointerDownCapture={onPointerDown}
        onClickCapture={onSelectionClick}
      >
        <AgGridReact<PositionWorkbookRow>
          ref={gridRef}
          theme={theme}
          localeText={agGridLocale}
          rowData={rowData}
          columnDefs={columnDefs}
          defaultColDef={defaultColDef}
          getRowId={getRowId}
          getRowClass={getRowClass}
          {...WORKBOOK_GRID_SHARED_PROPS}
          groupHeaderHeight={26}
          rowHeight={36}
          rowBuffer={6}
          loading={loading && rowData.length === 0}
          overlayNoRowsTemplate={t('未找到符合条件的款色定位记录', 'No matching style-color positioning records')}
          overlayLoadingTemplate={t('正在加载定位数据...', 'Loading positioning data...')}
          onCellFocused={(params) => syncWorkbookFocusedCell(params, retainSelectionAt)}
          onBodyScroll={refreshSelection}
          onGridSizeChanged={refreshSelection}
          onColumnResized={refreshSelection}
        />
        <div className="position-workbook-selection" ref={overlayRef} aria-hidden="true" hidden>
          <span />
          <span />
          <span />
        </div>
        <span className="sr-only" ref={announcementRef} role="status" />

        {popup && popupRow && !readOnly &&
          createPortal(
            <div ref={popupRef} className="pw-popover-menu frosted-popover" role="listbox">
              {popup.kind === 'tier' && (
                <>
                  <div className="pw-popover-section-label">
                    {tf('{spu} · {country}款式定位', '{spu} · {country} Style Tier', {
                      spu: popupRow.group.spu,
                      country: tc(popup.countryLabel),
                    })}
                  </div>
                  {EDITABLE_TIERS.map((tier) => {
                    const selected = popupRow.group.spuPositions[popup.country] === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        className={selected ? 'is-selected' : ''}
                        onClick={() => {
                          onSpuTierChange(popupRow.group.spu, popup.country, tier);
                          setPopup(null);
                        }}
                      >
                        <PositionBadge
                          tier={tier}
                          block
                          title={tf('定位: {tier}', 'Tier: {tier}', { tier: getPositionTierLabel(tier, false, locale) })}
                        />
                        {selected && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                  {popupRow.group.colors.length > 0 && (
                    <>
                      <div className="pw-popover-divider" />
                      <div className="pw-popover-section-label">
                        {tf('本款{country}颜色快捷', '{country} Color Quick Actions', { country: tc(popup.countryLabel) })}
                      </div>
                      {COLOR_STATUSES.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            onSpuCountryColorsBatchStatus(popupRow.group, popup.country, st);
                            setPopup(null);
                          }}
                        >
                          <span>
                            {tf('全色设为「{status}」', 'Set All Colors to "{status}"', {
                              status: getColorStatusLabel(st, false, locale),
                            })}
                          </span>
                          <ChevronRight className="w-3 h-3 opacity-50" />
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}

              {popup.kind === 'colorStatus' && popupRow.colorRow && (
                <>
                  <div className="pw-popover-section-label">
                    {td(popupRow.colorRow.color)} · {tc(popup.countryLabel)}
                  </div>
                  {COLOR_STATUSES.map((status) => {
                    const selected = popupRow.colorRow![`${popup.country}Status`] === status;
                    const toneClass =
                      status === '淘汰'
                        ? 'pw-status-elim'
                        : status === '无'
                          ? 'pw-status-none'
                          : 'pw-status-keep';
                    return (
                      <button
                        key={status}
                        type="button"
                        className={selected ? 'is-selected' : ''}
                        onClick={() => {
                          onColorStatusChange(
                            popupRow.group.spu,
                            popupRow.colorRow!.color,
                            popup.country,
                            status,
                          );
                          setPopup(null);
                        }}
                      >
                        <span className={`pw-menu-badge ${toneClass}`}>
                          {getColorStatusLabel(status, false, locale)}
                        </span>
                        {selected && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </>
              )}

              {popup.kind === 'productStatus' && (
                <>
                  <div className="pw-popover-section-label">
                    {popupRow.colorRow
                      ? tf('{name} 商品状态', '{name} Product Status', { name: td(popupRow.colorRow.color) })
                      : tf('{name} 商品状态', '{name} Product Status', { name: popupRow.group.spu })}
                  </div>
                  {(['在售', '停售'] as const).map((st) => {
                    const cur =
                      popupRow.colorRow?.productStatus || popupRow.group.productStatus || '在售';
                    const selected = cur === st;
                    const badgeClass = (PRODUCT_STATUS_CONFIGS[st] || PRODUCT_STATUS_CONFIGS['在售']).badgeClass;
                    return (
                      <button
                        key={st}
                        type="button"
                        className={selected ? 'is-selected' : ''}
                        onClick={() => {
                          if (popupRow.colorRow) {
                            onColorProductStatusChange(
                              popupRow.group.spu,
                              popupRow.colorRow.color,
                              st === '在售' ? null : st,
                            );
                          } else {
                            onSpuProductStatusChange(popupRow.group.spu, st === '在售' ? null : st);
                          }
                          setPopup(null);
                        }}
                      >
                        <span className={`pw-menu-badge ${badgeClass}`}>{getProductStatusLabel(st, locale)}</span>
                        {selected && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </>
              )}
            </div>,
            document.body,
          )}
      </div>
    );
  },
);

PositionWorkbookGrid.displayName = 'PositionWorkbookGrid';
