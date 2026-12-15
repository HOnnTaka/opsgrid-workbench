import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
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
import { getAppZoomFactor, getZoomedBoundingClientRect, getZoomedViewportSize } from '@/lib/viewport-zoom';
import {
  ColumnAutoSizeModule,
  TextEditorModule,
  type ColDef,
  type ColGroupDef,
  type GetRowIdParams,
  type ICellRendererParams,
  type RowClassParams,
} from 'ag-grid-community';
import { toast } from 'sonner';
import { AlertTriangle, Check, ExternalLink } from 'lucide-react';
import { useLocale } from '@/i18n';
import {
  SUMMARY_ALLOCATION_COUNTRIES,
  normalizeProductPositionTier,
  normalizeSkuPositionStatus,
  type DecisionCountryName,
  type SkuAllocationOverrideItem,
  type SpuAllocationGroup,
} from '@shared/daily-inventory-v2';
import { resolveDisplaySkcCode } from '@shared/style-code-format';
import type { SizeCurveTemplate } from '@shared/color-size-allocation';
import {
  COLOR_STATUSES,
  COLOR_STATUS_CONFIGS,
  POSITION_TIERS,
  POSITION_TIER_CONFIGS,
  type ColorStatus,
  type PositionTier,
} from './style-position-service';
import { parseColorRatioInput } from './allocation-maintenance';
import {
  EDITABLE_POSITION_TIERS,
  formatAllocationRatioDisplay,
  formatAllocationRatioEditValue,
  getColorStatusDesc,
  getPositionTierDesc,
  planAllocationGridPaste,
  resolveColorStatusBadgeStyle,
  type AllocationPasteTarget,
} from './allocation-workbook-helpers';
import { SpuCardImage } from './SpuCardImage';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import { AllocationReferenceActions } from './AllocationReferenceActions';
import { AllocationRatioDeviationCell } from './AllocationDifferenceCells';
import {
  useWorkbookSelection,
  workbookPosition,
  workbookRange,
  workbookTextEditor,
} from './target-workbook-selection';
import {
  getWorkbookClipboard,
  setWorkbookClipboard,
  workbookClipboardFormats,
  workbookClipboardRows,
  type WorkbookClipboard,
} from './workbook-clipboard';
import './allocation-workbook-grid.css';
import {
  WORKBOOK_GRID_SHARED_PROPS,
  createWorkbookDefaultColDef,
  createWorkbookGridTheme,
  isPlainPrimaryMouseClick,
  registerWorkbookGridModules,
  syncWorkbookFocusedCell,
} from './workbook/workbook-grid-shared';

registerWorkbookGridModules([ColumnAutoSizeModule, TextEditorModule]);

const EDITABLE_TIERS: readonly PositionTier[] = EDITABLE_POSITION_TIERS;

function getSpuColumnWidth(isNarrowViewport: boolean): number {
  return isNarrowViewport ? 108 : 148;
}

const theme = createWorkbookGridTheme({
  headerBackgroundColor: 'var(--aw-header)',
  headerTextColor: 'var(--aw-header-text)',
  spacing: 4,
});

export interface AllocationSummaryCountryCell {
  group: SpuAllocationGroup | null;
  availableStock: number;
  inTransitStock: number;
  sales: number;
  sales30d: number;
  sales90d: number;
  confirmedRatio: number;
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

export interface AllocationSummaryColorRow {
  key: string;
  spu: string;
  image: string;
  category: string;
  color: string;
  spuPosition?: string;
  skuPosition?: string;
  firstOrderDate?: string | null;
  countryData: Record<DecisionCountryName, AllocationSummaryCountryCell>;
  skusByCountry: Record<DecisionCountryName, SkuAllocationOverrideItem[]>;
}

export interface AllocationSingleColorRow {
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
  colorSales30d: number;
  sales90d: number;
  colorRatio7d: number;
  colorRatio30d: number;
  colorRatio90d: number;
  lastPeriodRatio: number;
  hasReferenceData: boolean;
  hasReference7d: boolean;
  hasReference30d: boolean;
  hasReference90d: number | boolean;
  suggestedRatio: number;
  confirmedRatio: number;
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
}

export interface AllocationWorkbookGridHandle {
  scrollToRowIndex: (index: number) => void;
}

export interface AllocationWorkbookGridProps {
  mode: 'summary' | 'single';
  selectedCountry: DecisionCountryName;
  readOnly: boolean;
  loading?: boolean;
  summaryRows: AllocationSummaryColorRow[];
  singleRows: AllocationSingleColorRow[];
  firstCountryStyleRows?: ReadonlyMap<DecisionCountryName, ReadonlyMap<string, number>>;
  highlightedRowKey?: string | null;
  locateTargetSpu?: string;
  locateTargetColor?: string;
  retainedSkusByCountry?: ReadonlyMap<DecisionCountryName, ReadonlySet<string>>;
  onCommitSingleRatio: (group: SpuAllocationGroup, color: string, ratio: number) => boolean;
  onCommitSummaryRatio: (
    country: DecisionCountryName,
    group: SpuAllocationGroup | null,
    color: string,
    ratio: number,
  ) => boolean;
  onBatchPasteRatios: (
    requests: Array<{
      group: SpuAllocationGroup;
      country: DecisionCountryName;
      targets: Map<string, number>;
    }>,
  ) => void;
  onApplyStyleReference: (
    group: SpuAllocationGroup,
    country: DecisionCountryName,
    period: '7d' | '30d' | '90d',
  ) => void;
  onAutoBalanceSpu: (group: SpuAllocationGroup, country: DecisionCountryName) => void;
  onJumpToPosition: (group: SpuAllocationGroup, color?: string) => void;
  onJumpToSpuHierarchy: (spu: string, color?: string) => void;
  onOpenSizeCurve: (spu: string, country: DecisionCountryName, group?: SpuAllocationGroup | null) => void;
  onOpenSizeDrawer: (mode: 'summary' | 'single', rowKey: string) => void;
  onImagePreview: (src: string, title: string) => void;
  onImageHover?: (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => void;
  onImageHoverMove?: (event: ReactMouseEvent<HTMLElement>) => void;
  onImageHoverEnd?: () => void;
  onEditSpuTier?: (payload: {
    country: DecisionCountryName;
    spu: string;
    tier: PositionTier;
    original: PositionTier;
  }) => void;
  onRevertSpuTier?: (payload: { country: DecisionCountryName; spu: string }) => void;
  onEditColorStatus?: (payload: {
    country: DecisionCountryName;
    spu: string;
    color: string;
    status: ColorStatus;
    original: ColorStatus;
  }) => void;
  onRevertColorStatus?: (payload: {
    country: DecisionCountryName;
    spu: string;
    color: string;
  }) => void;
  onOpenContextMenu: (payload: {
    x: number;
    y: number;
    spu: string;
    color?: string;
    rowKey?: string;
    group?: SpuAllocationGroup | null;
    country?: DecisionCountryName;
  }) => void;
}

interface AllocationGridRow {
  id: string;
  spu: string;
  color: string;
  image: string;
  category: string;
  styleKey: string;
  firstOfStyle: boolean;
  firstCountryStyleMap: Partial<Record<DecisionCountryName, boolean>>;
  summaryRow?: AllocationSummaryColorRow;
  singleRow?: AllocationSingleColorRow;
}

const isPositionObsolete = (pos?: string | null): boolean => {
  if (!pos) return false;
  const s = String(pos).trim();
  return (
    s === '不返单' ||
    normalizeProductPositionTier(s) === '淘汰' ||
    normalizeSkuPositionStatus(s) === '淘汰'
  );
};

function isSummaryCellUnbalanced(cd: AllocationSummaryCountryCell): boolean {
  if (!cd || !cd.group) return false;
  if (
    cd.isAllObsolete ||
    cd.group.isAllObsolete ||
    isPositionObsolete(cd.spuPosition) ||
    isPositionObsolete(cd.group.spuPosition) ||
    isPositionObsolete(cd.position) ||
    normalizeProductPositionTier(cd.spuPosition || cd.position || cd.group.spuPosition) === '淘汰'
  ) {
    return false;
  }
  const group = cd.group;
  if (group.isUnpositioned && (group.totalFinalRatio ?? 0) <= 0.0005) return false;
  const isNonePosition =
    cd.productPosition === '无' ||
    group.skus.every((s) => s.skuPosition === '无' || s.productPosition === '无');
  if (isNonePosition && (group.totalFinalRatio <= 0.0005 || cd.confirmedRatio <= 0)) return false;
  const pos = normalizeProductPositionTier(cd.spuPosition || cd.position || group.spuPosition);
  const totalRatio = group.totalFinalRatio ?? 0;
  const hasActiveSku = group.skus.some((s) => {
    const skuStatus = normalizeSkuPositionStatus(s.skuPosition || s.productPosition);
    const spuTier = normalizeProductPositionTier(s.spuPosition);
    return spuTier !== '未找到' || skuStatus === '保留';
  });
  if ((pos === '未找到' || !pos) && !hasActiveSku && totalRatio <= 0.0005) return false;
  return !cd.isBalanced;
}

function isSingleRowUnbalanced(row: AllocationSingleColorRow): boolean {
  const pos = normalizeProductPositionTier(row.spuPosition || row.group.spuPosition);
  const hasActiveSku = row.group.skus.some((s) => {
    const skuStatus = normalizeSkuPositionStatus(s.skuPosition || s.productPosition);
    const spuTier = normalizeProductPositionTier(s.spuPosition);
    return spuTier !== '未找到' || skuStatus === '保留';
  });
  const isAllNone =
    row.group.skus.length > 0 &&
    row.group.skus.every((s) => s.skuPosition === '无' || s.productPosition === '无');
  const isUnpositioned =
    row.group.isUnpositioned ||
    ((((pos === '未找到' || !pos) && !hasActiveSku) || isAllNone) &&
      row.group.totalFinalRatio <= 0.0005);
  const isNotAvailable = isAllNone && row.group.totalFinalRatio <= 0.0005;
  const isGroupObsolete =
    row.group.isAllObsolete ||
    isPositionObsolete(row.group.spuPosition) ||
    isPositionObsolete(row.spuPosition) ||
    pos === '淘汰';
  return !row.group.isBalanced && !isGroupObsolete && !isUnpositioned && !isNotAvailable;
}

function parseCountryFromColId(colId: string): DecisionCountryName | undefined {
  const idx = colId.indexOf(':');
  if (idx < 0) return undefined;
  const suffix = colId.slice(idx + 1) as DecisionCountryName;
  return SUMMARY_ALLOCATION_COUNTRIES.some((c) => c.country === suffix) ? suffix : undefined;
}

const getRowId = ({ data }: GetRowIdParams<AllocationGridRow>) => data.id;
const defaultColDef = createWorkbookDefaultColDef<AllocationGridRow>({ minWidth: 56 });

const WorkbookThumb = memo(function WorkbookThumb({
  src,
  spu,
  title,
  onPreview,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
}: {
  src: string;
  spu: string;
  title: string;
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
      className="allocation-workbook-image"
      onClick={() => {
        onHoverLeave?.();
        onPreview(src, title);
      }}
      onMouseEnter={(e) => onHoverEnter?.(e, src, title)}
      onMouseMove={(e) => onHoverMove?.(e)}
      onMouseLeave={() => onHoverLeave?.()}
      aria-label={tf('查看 {spu} 图片', 'View {spu} image', { spu })}
    >
      {failed ? (
        t('查看', 'View')
      ) : (
        <SpuCardImage
          src={src}
          alt={spu}
          size="thumb"
          className="bg-none"
          onAllFailed={() => setFailed(true)}
        />
      )}
    </button>
  );
});

export const AllocationWorkbookGrid = memo(
  forwardRef<AllocationWorkbookGridHandle, AllocationWorkbookGridProps>(
    (
      {
        mode,
        selectedCountry,
        readOnly,
        loading = false,
        summaryRows,
        singleRows,
        firstCountryStyleRows,
        highlightedRowKey,
        locateTargetSpu,
        locateTargetColor,
        onCommitSingleRatio,
        onCommitSummaryRatio,
        onBatchPasteRatios,
        onApplyStyleReference,
        onAutoBalanceSpu,
        onJumpToPosition,
        onJumpToSpuHierarchy,
        onOpenSizeCurve,
        onOpenSizeDrawer,
        onImagePreview,
        onImageHover,
        onImageHoverMove,
        onImageHoverEnd,
        onEditSpuTier,
        onRevertSpuTier,
        onEditColorStatus,
        onRevertColorStatus,
        onOpenContextMenu,
      },
      ref,
    ) => {
      const { locale, t, tf, td, tc, nf, agGridLocale } = useLocale();
      const gridRef = useRef<AgGridReact<AllocationGridRow>>(null);
      const wrapperRef = useRef<HTMLDivElement>(null);
      const posPopupRef = useRef<HTMLDivElement>(null);
      const [posPopup, setPosPopup] = useState<
        | {
            kind: 'tier';
            country: DecisionCountryName;
            spu: string;
            currentTier: string;
            isDraft: boolean;
            x: number;
            y: number;
            width: number;
          }
        | {
            kind: 'colorStatus';
            country: DecisionCountryName;
            spu: string;
            color: string;
            currentStatus: string;
            isDraft: boolean;
            x: number;
            y: number;
            width: number;
          }
        | null
      >(null);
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
      const callbacksRef = useRef({
        onCommitSingleRatio,
        onCommitSummaryRatio,
        onApplyStyleReference,
        onAutoBalanceSpu,
        onJumpToPosition,
        onJumpToSpuHierarchy,
        onOpenSizeCurve,
        onOpenSizeDrawer,
        onImagePreview,
        onImageHover,
        onImageHoverMove,
        onImageHoverEnd,
        onEditSpuTier,
        onRevertSpuTier,
        onEditColorStatus,
        onRevertColorStatus,
      });
      callbacksRef.current = {
        onCommitSingleRatio,
        onCommitSummaryRatio,
        onApplyStyleReference,
        onAutoBalanceSpu,
        onJumpToPosition,
        onJumpToSpuHierarchy,
        onOpenSizeCurve,
        onOpenSizeDrawer,
        onImagePreview,
        onImageHover,
        onImageHoverMove,
        onImageHoverEnd,
        onEditSpuTier,
        onRevertSpuTier,
        onEditColorStatus,
        onRevertColorStatus,
      };
      const handleImagePreview = useCallback((src: string, title: string) => {
        callbacksRef.current.onImagePreview(src, title);
      }, []);
      const handleImageHoverEnter = useCallback(
        (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => {
          callbacksRef.current.onImageHover?.(event, src, title);
        },
        [],
      );
      const handleImageHoverMove = useCallback((event: ReactMouseEvent<HTMLElement>) => {
        callbacksRef.current.onImageHoverMove?.(event);
      }, []);
      const handleImageHoverLeave = useCallback(() => {
        callbacksRef.current.onImageHoverEnd?.();
      }, []);

      useLayoutEffect(() => {
        if (!posPopup) return;
        const el = posPopupRef.current;
        if (!el) return;
        const inset = 6;
        const { width: vw, height: vh } = getZoomedViewportSize();
        el.style.minWidth = `${Math.min(200, Math.max(144, posPopup.width))}px`;
        el.style.left = `${Math.max(inset, Math.min(posPopup.x, vw - el.offsetWidth - inset))}px`;
        el.style.top = `${Math.max(inset, Math.min(posPopup.y, vh - el.offsetHeight - inset))}px`;
      }, [posPopup]);

      useEffect(() => {
        if (!posPopup) return;
        const onDown = (event: PointerEvent) => {
          if (!(event.target instanceof Node) || !posPopupRef.current?.contains(event.target)) {
            setPosPopup(null);
          }
        };
        const onEsc = (event: KeyboardEvent) => {
          if (event.key === 'Escape') setPosPopup(null);
        };
        const onResize = () => setPosPopup(null);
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
      }, [posPopup]);

      const openPositionPopup = useCallback(
        (
          next:
            | {
                kind: 'tier';
                country: DecisionCountryName;
                spu: string;
                currentTier: string;
                isDraft: boolean;
              }
            | {
                kind: 'colorStatus';
                country: DecisionCountryName;
                spu: string;
                color: string;
                currentStatus: string;
                isDraft: boolean;
              },
          targetEl?: Element | null,
        ) => {
          if (readOnly) {
            toast.info(t('当前角色仅可查看，不可编辑', 'View-only role cannot edit'));
            return;
          }
          const cellEl = targetEl?.closest('.ag-cell') ?? targetEl;
          const rect = cellEl ? getZoomedBoundingClientRect(cellEl, getAppZoomFactor()) : undefined;
          setPosPopup({
            ...next,
            x: rect?.left ?? 80,
            y: (rect?.bottom ?? 120) + 2,
            width: rect?.width ?? 136,
          });
        },
        [readOnly, t],
      );

      useImperativeHandle(ref, () => ({
        scrollToRowIndex: (index: number) => {
          if (index >= 0) {
            gridRef.current?.api?.ensureIndexVisible(index, 'middle');
          }
        },
      }));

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

      const rowData = useMemo((): AllocationGridRow[] => {
        if (mode === 'summary') {
          const seenSpus = new Set<string>();
          const seenCountrySpus: Record<DecisionCountryName, Set<string>> = {
            泰国: new Set(),
            菲律宾: new Set(),
            印度尼西亚: new Set(),
            马来西亚: new Set(),
            越南: new Set(),
          };
          return summaryRows.map((row, rowIndex) => {
            const spuUpper = row.spu.trim().toUpperCase();
            const firstOfStyle = !seenSpus.has(spuUpper);
            seenSpus.add(spuUpper);
            const firstCountryStyleMap: Partial<Record<DecisionCountryName, boolean>> = {};
            SUMMARY_ALLOCATION_COUNTRIES.forEach(({ country }) => {
              const cd = row.countryData[country];
              if (firstCountryStyleRows) {
                if (firstCountryStyleRows.get(country)?.get(row.spu) === rowIndex) {
                  firstCountryStyleMap[country] = true;
                }
              } else if (cd?.group && !seenCountrySpus[country].has(spuUpper)) {
                seenCountrySpus[country].add(spuUpper);
                firstCountryStyleMap[country] = true;
              }
            });
            return {
              id: row.key,
              spu: row.spu,
              color: row.color,
              image: row.image,
              category: row.category,
              styleKey: spuUpper,
              firstOfStyle,
              firstCountryStyleMap,
              summaryRow: row,
            };
          });
        }
        const seenSingleSpus = new Set<string>();
        return singleRows.map((row) => {
          const spuUpper = row.spu.trim().toUpperCase();
          const firstOfStyle = !seenSingleSpus.has(spuUpper);
          seenSingleSpus.add(spuUpper);
          return {
            id: row.key,
            spu: row.spu,
            color: row.color,
            image: row.image,
            category: row.category,
            styleKey: spuUpper,
            firstOfStyle,
            firstCountryStyleMap: {},
            singleRow: row,
          };
        });
      }, [firstCountryStyleRows, mode, singleRows, summaryRows]);

      useEffect(() => {
        clearSelection();
        setPosPopup(null);
      }, [rowData, mode, selectedCountry, clearSelection]);

      const getRowClass = useCallback(
        ({ data }: RowClassParams<AllocationGridRow>) => {
          if (!data) return undefined;
          const classes: string[] = [];
          if (data.firstOfStyle) classes.push('aw-style-start');
          if (
            highlightedRowKey &&
            (data.id === highlightedRowKey || (!locateTargetColor && data.spu === locateTargetSpu))
          ) {
            classes.push('aw-row-highlighted');
          }
          return classes.length > 0 ? classes.join(' ') : undefined;
        },
        [highlightedRowKey, locateTargetColor, locateTargetSpu],
      );

      const isSummaryCellObsolete = useCallback((cd: AllocationSummaryCountryCell) => {
        return (
          cd.isAllObsolete ||
          Boolean(cd.isObsoleteColor) ||
          isPositionObsolete(cd.spuPosition) ||
          isPositionObsolete(cd.productPosition) ||
          isPositionObsolete(cd.position)
        );
      }, []);

      const isSingleRowObsolete = useCallback((row: AllocationSingleColorRow) => {
        return (
          Boolean(row.isObsoleteColor) ||
          row.group.isAllObsolete ||
          isPositionObsolete(row.spuPosition) ||
          isPositionObsolete(row.productPosition) ||
          isPositionObsolete(row.skuPosition)
        );
      }, []);

      const columnDefs = useMemo((): (
        | ColDef<AllocationGridRow>
        | ColGroupDef<AllocationGridRow>
      )[] => {
        const leftPin = isNarrowViewport ? null : ('left' as const);
        const leftCols: ColDef<AllocationGridRow>[] = [
          {
            colId: 'image',
            headerName: t('图片', 'Image'),
            pinned: leftPin,
            lockPinned: !isNarrowViewport,
            initialWidth: isNarrowViewport ? 42 : 50,
            minWidth: isNarrowViewport ? 40 : 46,
            valueGetter: ({ data }) => data?.image ?? '',
            cellClass: 'aw-image-cell',
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              if (!data) return null;
              return data.image ? (
                <WorkbookThumb
                  key={data.image}
                  src={data.image}
                  spu={data.spu}
                  title={`${data.spu} - ${data.color}`}
                  onPreview={handleImagePreview}
                  onHoverEnter={handleImageHoverEnter}
                  onHoverMove={handleImageHoverMove}
                  onHoverLeave={handleImageHoverLeave}
                />
              ) : (
                <span className="text-[10px] text-muted-foreground">-</span>
              );
            },
          },
          {
            colId: 'spu',
            headerName: t('款号', 'Style'),
            pinned: leftPin,
            lockPinned: !isNarrowViewport,
            initialWidth: getSpuColumnWidth(isNarrowViewport),
            minWidth: isNarrowViewport ? 90 : 112,
            valueGetter: ({ data }) => {
              if (!data) return '';
              const skus = data.summaryRow
                ? Object.values(data.summaryRow.skusByCountry).flat()
                : (data.singleRow?.skus ?? []);
              return resolveDisplaySkcCode({ spu: data.spu, skus }).displayCode;
            },
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              if (!data) return null;
              const skus = data.summaryRow
                ? Object.values(data.summaryRow.skusByCountry).flat()
                : (data.singleRow?.skus ?? []);
              const displayCode = resolveDisplaySkcCode({ spu: data.spu, skus }).displayCode;
              let unbalancedTitle = '';
              if (mode === 'summary' && data.summaryRow) {
                const bad = SUMMARY_ALLOCATION_COUNTRIES.filter(({ country }) =>
                  isSummaryCellUnbalanced(data.summaryRow!.countryData[country]),
                );
                if (bad.length > 0) {
                  unbalancedTitle = bad
                    .map(
                      ({ country }) =>
                        tf('{country}款内未配平：{pct}%', '{country} style unbalanced: {pct}%', {
                          country: tc(country),
                          pct: ((data.summaryRow!.countryData[country].group?.totalFinalRatio || 0) * 100).toFixed(2),
                        }),
                    )
                    .join(t('；', '; '));
                }
              } else if (mode === 'single' && data.singleRow && isSingleRowUnbalanced(data.singleRow)) {
                unbalancedTitle = tf('款内未配平：{pct}%', 'Style unbalanced: {pct}%', {
                  pct: (data.singleRow.group.totalFinalRatio * 100).toFixed(2),
                });
              }
              return (
                <div className="flex items-center gap-1 min-w-0 w-full">
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => callbacksRef.current.onJumpToSpuHierarchy(data.spu, data.color)}
                    className="font-mono font-bold text-xs text-primary hover:underline truncate text-left cursor-pointer"
                    title={tf('{code}（左键前往库销看板，右键打开操作菜单）', '{code} (Left-click for Inventory Board, right-click for actions)', { code: displayCode })}
                  >
                    {displayCode}
                  </button>
                  {unbalancedTitle && (
                    <span className="text-destructive shrink-0" title={unbalancedTitle}>
                      <AlertTriangle className="w-3 h-3" />
                    </span>
                  )}
                </div>
              );
            },
          },
          {
            colId: 'color',
            headerName: t('颜色', 'Color'),
            pinned: leftPin,
            lockPinned: !isNarrowViewport,
            initialWidth: isNarrowViewport ? 104 : 134,
            minWidth: isNarrowViewport ? 90 : 104,
            valueGetter: ({ data }) => data?.color ?? '',
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              if (!data) return null;
              const skuCount =
                mode === 'summary' && data.summaryRow
                  ? new Set(
                      SUMMARY_ALLOCATION_COUNTRIES.flatMap(({ country }) =>
                        (data.summaryRow!.skusByCountry[country] || []).map((s) => s.size || '均码'),
                      ),
                    ).size
                  : data.singleRow?.skus.length ?? 0;
              return (
                <div className="flex items-center justify-between gap-1 min-w-0 w-full">
                  <span className="text-xs font-medium text-foreground truncate" title={data.color}>
                    {data.color}
                  </span>
                  {skuCount > 0 && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        callbacksRef.current.onOpenSizeDrawer(mode, data.id);
                      }}
                      className="aw-size-trigger font-mono bg-muted/70 text-muted-foreground hover:bg-primary/12 hover:text-primary shrink-0"
                      title={t('点击查看尺码派生比例明细', 'Click to view derived size breakdown')}
                    >
                      {tf('{count}码', '{count} sz', { count: skuCount })}
                    </button>
                  )}
                </div>
              );
            },
          },
          {
            colId: 'category',
            headerName: t('品类', 'Category'),
            pinned: leftPin,
            lockPinned: !isNarrowViewport,
            hide: isNarrowViewport,
            initialWidth: 112,
            minWidth: 72,
            valueGetter: ({ data }) => data?.category || '-',
            tooltipValueGetter: ({ data }) => (data?.category ? td(data.category) : '-'),
            cellRenderer: ({ value }: ICellRendererParams<AllocationGridRow>) => (
              <span className="text-[11px] text-muted-foreground truncate w-full">
                {value && value !== '-' ? td(String(value)) : '-'}
              </span>
            ),
          },
        ];

        if (mode === 'summary') {
          const countryGroups: ColGroupDef<AllocationGridRow>[] = SUMMARY_ALLOCATION_COUNTRIES.map(
            (countryItem) => {
              const c = countryItem.country;
              const countryDisplay = tc(c);
              const isThai = c === '泰国';

              const ratioCol: ColDef<AllocationGridRow> = {
                colId: `ratio:${c}`,
                headerName: t('颜色比例', 'Color Ratio'),
                initialWidth: 88,
                minWidth: 72,
                editable: ({ data }) => {
                  if (readOnly || !data?.summaryRow) return false;
                  const cd = data.summaryRow.countryData[c];
                  if (!cd?.group) return false;
                  return !isSummaryCellObsolete(cd);
                },
                cellEditor: 'agTextCellEditor',
                valueGetter: ({ data }) => {
                  const cd = data?.summaryRow?.countryData[c];
                  if (!cd || !cd.group) return '';
                  return formatAllocationRatioEditValue(
                    cd.confirmedRatio,
                    Boolean(cd.isUnconfirmed),
                    cd.hasDraft,
                  );
                },
                valueFormatter: ({ data }) => {
                  const cd = data?.summaryRow?.countryData[c];
                  if (!cd || !cd.group) return '-';
                  const cellReadOnly = readOnly || isSummaryCellObsolete(cd);
                  return formatAllocationRatioDisplay(
                    cd.confirmedRatio,
                    Boolean(cd.isUnconfirmed),
                    cd.hasDraft,
                    cellReadOnly,
                  );
                },
                valueSetter: ({ data, newValue }) => {
                  const sRow = data?.summaryRow;
                  const cd = sRow?.countryData[c];
                  if (!sRow || !cd?.group) return false;
                  const text = String(newValue ?? '').trim();
                  const initialText = formatAllocationRatioEditValue(
                    cd.confirmedRatio,
                    Boolean(cd.isUnconfirmed),
                    cd.hasDraft,
                  );
                  if (!text) return false;
                  const ratio = parseColorRatioInput(text);
                  if (ratio === null) {
                    toast.error(t('请输入 0 到 100 之间的有效比例', 'Enter a valid ratio between 0 and 100'));
                    return false;
                  }
                  if (ratio !== parseColorRatioInput(initialText)) {
                    callbacksRef.current.onCommitSummaryRatio(c, cd.group, sRow.color, ratio);
                  }
                  return false;
                },
                tooltipValueGetter: ({ data }) => {
                  const cd = data?.summaryRow?.countryData[c];
                  if (!cd || !cd.group) return tf('{country}: 无在售数据', '{country}: No active sales data', { country: countryDisplay });
                  const r7 = cd.hasReference7d ? `${(cd.colorRatio7d * 100).toFixed(1)}%` : '-';
                  const r30 = cd.hasReference30d ? `${(cd.colorRatio30d * 100).toFixed(1)}%` : '-';
                  const r90 = cd.hasReference90d ? `${(cd.colorRatio90d * 100).toFixed(1)}%` : '-';
                  const tpl = cd.hitTemplate ? cd.hitTemplate.sizeSegment : t('无模板', 'No template');
                  return tf('{country} | 7/30/90d参考: {r7}/{r30}/{r90} | 30d销量: {sales} | 库存: {stock} | 定位: {pos} | 模板: {tpl}', '{country} | 7/30/90D Ref: {r7}/{r30}/{r90} | 30D Sales: {sales} | Stock: {stock} | Tier: {pos} | Curve: {tpl}', {
                    country: countryDisplay,
                    r7,
                    r30,
                    r90,
                    sales: cd.sales30d,
                    stock: cd.availableStock,
                    pos: cd.spuPosition ? td(cd.spuPosition) : '-',
                    tpl,
                  });
                },
                cellClass: ({ data }) => {
                  const classes = ['aw-ratio-cell', 'font-mono', 'text-xs'];
                  if (isThai) classes.push('aw-thai-col');
                  const cd = data?.summaryRow?.countryData[c];
                  if (!cd || !cd.group || readOnly || isSummaryCellObsolete(cd)) {
                    classes.push('aw-readonly-cell');
                  } else if (cd.isUnconfirmed && !cd.hasDraft) {
                    classes.push('aw-unconfirmed-cell');
                  }
                  return classes.join(' ');
                },
                cellClassRules: {
                  'aw-draft-cell': ({ data }) => Boolean(data?.summaryRow?.countryData[c]?.hasDraft),
                },
              };

              const countryChildren: ColDef<AllocationGridRow>[] = [
                ratioCol,
                {
                  colId: `newRatio:${c}`,
                  headerName: t('新品比例', 'New Ratio'),
                  initialWidth: 78,
                  minWidth: 68,
                  cellClass: isThai ? 'aw-thai-col font-mono text-[11px]' : 'font-mono text-[11px]',
                  valueGetter: ({ data }) => {
                    const v = data?.summaryRow?.countryData[c]?.newProductRatio;
                    return typeof v === 'number' && Number.isFinite(v)
                      ? `${(v * 100).toFixed(2)}%`
                      : '-';
                  },
                },
                {
                  colId: `ref:${c}`,
                  headerName: t('7d / 30d / 90d 参考', '7D / 30D / 90D Ref'),
                  initialWidth: 168,
                  minWidth: 148,
                  cellClass: isThai ? 'aw-thai-col' : undefined,
                  cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
                    const cd = data?.summaryRow?.countryData[c];
                    if (!cd || !cd.group) return <span className="text-muted-foreground">-</span>;
                    return (
                      <AllocationReferenceActions
                        ratio7d={cd.hasReference7d ? cd.colorRatio7d : undefined}
                        ratio30d={cd.hasReference30d ? cd.colorRatio30d : undefined}
                        ratio90d={cd.hasReference90d ? cd.colorRatio90d : undefined}
                        disabled={readOnly || isSummaryCellObsolete(cd)}
                        onApply={(ratio) =>
                          callbacksRef.current.onCommitSummaryRatio(
                            c,
                            cd.group,
                            data.summaryRow!.color,
                            ratio,
                          )
                        }
                      />
                    );
                  },
                },
                {
                  colId: `dev:${c}`,
                  headerName: t('比例偏差', 'Ratio Divergence'),
                  initialWidth: 228,
                  minWidth: 212,
                  cellClass: isThai ? 'aw-thai-col' : undefined,
                  cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
                    const cd = data?.summaryRow?.countryData[c];
                    if (!cd || !cd.group) return <span className="text-muted-foreground">-</span>;
                    return (
                      <AllocationRatioDeviationCell
                        ratio7d={cd.lastPeriodDivergence7d}
                        ratio30d={cd.lastPeriodDivergence30d}
                        ratio90d={cd.lastPeriodDivergence}
                        hasReference7d={cd.hasReference7d}
                        hasReference30d={cd.hasReference30d}
                        hasReference90d={cd.hasReference90d}
                        isOverThreshold30d={cd.isOverThreshold30d}
                        threshold30dPercent={cd.threshold30dPercent}
                      />
                    );
                  },
                },
                {
                  colId: `sales30d:${c}`,
                  headerName: t('30d销量', '30D Sales'),
                  initialWidth: 78,
                  minWidth: 64,
                  cellClass: `${isThai ? 'aw-thai-col ' : ''}font-mono text-[11px] justify-end`,
                  valueGetter: ({ data }) => {
                    const cd = data?.summaryRow?.countryData[c];
                    if (!cd || !cd.group) return '-';
                    return cd.sales30d > 0 || cd.sales > 0 || cd.sales90d > 0
                      ? nf(cd.sales30d)
                      : '-';
                  },
                },
                {
                  colId: `stock:${c}`,
                  headerName: t('可用库存', 'Avail Stock'),
                  initialWidth: 74,
                  minWidth: 64,
                  cellClass: `${isThai ? 'aw-thai-col ' : ''}font-mono text-[11px] text-muted-foreground justify-end`,
                  valueGetter: ({ data }) =>
                    data?.summaryRow?.countryData[c]?.group
                      ? data.summaryRow.countryData[c].availableStock
                      : '-',
                },
                {
                  colId: `pos:${c}`,
                  headerName: t('定位', 'Positioning'),
                  initialWidth: 136,
                  minWidth: 120,
                  cellClass: isThai ? 'aw-thai-col' : undefined,
                  cellClassRules: {
                    'aw-draft-cell': ({ data }) =>
                      Boolean(
                        data?.summaryRow?.countryData[c]?.isSpuPositionDraft ||
                          data?.summaryRow?.countryData[c]?.isColorPositionDraft,
                      ),
                  },
                  cellRenderer: ({ data, eGridCell }: ICellRendererParams<AllocationGridRow>) => {
                    const cd = data?.summaryRow?.countryData[c];
                    if (!data || !cd || !cd.group) return null;
                    const canEditTier = !readOnly && Boolean(callbacksRef.current.onEditSpuTier);
                    const canEditColor = !readOnly && Boolean(callbacksRef.current.onEditColorStatus);
                    const colorStatus = resolveColorStatusBadgeStyle(cd.productPosition);
                    const spuTierVal =
                      cd.spuPosition && cd.spuPosition !== '未找到' && cd.spuPosition !== '-'
                        ? cd.spuPosition
                        : '未找到';
                    return (
                      <div className="flex items-center justify-center gap-1 w-full">
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={!canEditTier}
                          onClick={(e) => {
                            e.stopPropagation();
                            openPositionPopup(
                              {
                                kind: 'tier',
                                country: c,
                                spu: data.spu,
                                currentTier: spuTierVal,
                                isDraft: Boolean(cd.isSpuPositionDraft),
                              },
                              e.currentTarget ?? eGridCell,
                            );
                          }}
                          className="aw-pos-trigger aw-tier-trigger"
                          title={canEditTier ? tf('点击修改 {country} 款式定位', 'Click to edit {country} style tier', { country: countryDisplay }) : tf('款式定位: {tier}', 'Style tier: {tier}', { tier: td(spuTierVal) })}
                        >
                          <PositionBadge tier={spuTierVal} block />
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={!canEditColor}
                          onClick={(e) => {
                            e.stopPropagation();
                            openPositionPopup(
                              {
                                kind: 'colorStatus',
                                country: c,
                                spu: data.spu,
                                color: data.color,
                                currentStatus: colorStatus.normalized,
                                isDraft: Boolean(cd.isColorPositionDraft),
                              },
                              e.currentTarget ?? eGridCell,
                            );
                          }}
                          className={`aw-pos-trigger ${colorStatus.toneClass}`}
                          title={canEditColor ? tf('点击修改 {country} {color} 颜色定位', 'Click to edit {country} {color} status', { country: countryDisplay, color: data.color }) : tf('颜色定位: {status}', 'Color status: {status}', { status: td(colorStatus.label) })}
                        >
                          <span>{td(colorStatus.label)}</span>
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => callbacksRef.current.onJumpToPosition(cd.group!, data.color)}
                          className="text-muted-foreground hover:text-primary p-0.5 cursor-pointer shrink-0"
                          title={tf('前往【{spu}】{color}定位维护', 'Go to [{spu}] {color} positioning', { spu: cd.group.spu, color: data.color })}
                        >
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  },
                },
                {
                  colId: `tpl:${c}`,
                  headerName: t('命中', 'Curve'),
                  initialWidth: 78,
                  minWidth: 64,
                  cellClass: isThai ? 'aw-thai-col' : undefined,
                  cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
                    const cd = data?.summaryRow?.countryData[c];
                    if (!cd?.hitTemplate) {
                      return <span className="text-muted-foreground text-[10.5px]">-</span>;
                    }
                    return (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => callbacksRef.current.onOpenSizeCurve(data.spu, c, cd.group)}
                        className="text-primary hover:underline text-[10.5px] font-mono truncate cursor-pointer"
                        title={tf('命中模板: {seg}', 'Matched curve: {seg}', { seg: cd.hitTemplate.sizeSegment })}
                      >
                        {cd.hitTemplate.sizeSegment}
                      </button>
                    );
                  },
                },
                {
                  colId: `act:${c}`,
                  headerName: t('操作', 'Actions'),
                  initialWidth: locale === 'en' ? 272 : 256,
                  minWidth: locale === 'en' ? 250 : 236,
                  cellClass: isThai ? 'aw-thai-col' : undefined,
                  cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
                    if (!data?.summaryRow || !data.firstCountryStyleMap[c]) return null;
                    const cd = data.summaryRow.countryData[c];
                    const targetGroup = cd?.group;
                    if (!targetGroup || targetGroup.isAllObsolete) {
                      return <span className="text-muted-foreground text-[10px]">-</span>;
                    }
                    return (
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        {(['7d', '30d', '90d'] as const).map((period) => (
                          <button
                            key={period}
                            type="button"
                            tabIndex={-1}
                            disabled={readOnly}
                            onClick={() =>
                              callbacksRef.current.onApplyStyleReference(targetGroup, c, period)
                            }
                            className="aw-action-btn text-primary hover:bg-primary/15 border border-primary/20 disabled:opacity-40"
                          >
                            {tf('应用{period}', 'Use {period}', { period })}
                          </button>
                        ))}
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={readOnly || targetGroup.isBalanced}
                          onClick={() => callbacksRef.current.onAutoBalanceSpu(targetGroup, c)}
                          className="aw-action-btn aw-action-btn--balance border border-primary/30 text-primary hover:bg-primary/15 disabled:opacity-40"
                        >
                          {t('配平', 'Balance')}
                        </button>
                      </div>
                    );
                  },
                },
              ];

              return {
                headerName: countryDisplay,
                groupId: `country:${c}`,
                marryChildren: true,
                children: countryChildren,
              };
            },
          );

          return [...leftCols, ...countryGroups];
        }

        // 单国列表视图
        const selectedCountryDisplay = tc(selectedCountry);
        const singleCols: ColDef<AllocationGridRow>[] = [
          {
            colId: `ratio:${selectedCountry}`,
            headerName: readOnly ? t('颜色比例(只读)', 'Color Ratio (Read-only)') : t('颜色比例(可编辑)', 'Color Ratio (Editable)'),
            initialWidth: 102,
            minWidth: 76,
            editable: ({ data }) =>
              !readOnly && Boolean(data?.singleRow) && !isSingleRowObsolete(data!.singleRow!),
            cellEditor: 'agTextCellEditor',
            valueGetter: ({ data }) => {
              const r = data?.singleRow;
              if (!r) return '';
              return formatAllocationRatioEditValue(
                r.confirmedRatio,
                Boolean(r.isUnconfirmed),
                r.hasDraft,
              );
            },
            valueFormatter: ({ data }) => {
              const r = data?.singleRow;
              if (!r) return '-';
              const cellReadOnly = readOnly || isSingleRowObsolete(r);
              return formatAllocationRatioDisplay(
                r.confirmedRatio,
                Boolean(r.isUnconfirmed),
                r.hasDraft,
                cellReadOnly,
              );
            },
            valueSetter: ({ data, newValue }) => {
              const r = data?.singleRow;
              if (!r) return false;
              const text = String(newValue ?? '').trim();
              const initialText = formatAllocationRatioEditValue(
                r.confirmedRatio,
                Boolean(r.isUnconfirmed),
                r.hasDraft,
              );
              if (!text) return false;
              const ratio = parseColorRatioInput(text);
              if (ratio === null) {
                toast.error(t('请输入 0 到 100 之间的有效比例', 'Enter a valid ratio between 0 and 100'));
                return false;
              }
              if (ratio !== parseColorRatioInput(initialText)) {
                callbacksRef.current.onCommitSingleRatio(r.group, r.color, ratio);
              }
              return false;
            },
            cellClass: ({ data }) => {
              const classes = ['aw-ratio-cell', 'font-mono', 'text-xs'];
              const r = data?.singleRow;
              if (!r || readOnly || isSingleRowObsolete(r)) {
                classes.push('aw-readonly-cell');
              } else if (r.isUnconfirmed && !r.hasDraft) {
                classes.push('aw-unconfirmed-cell');
              }
              return classes.join(' ');
            },
            cellClassRules: {
              'aw-draft-cell': ({ data }) => Boolean(data?.singleRow?.hasDraft),
            },
          },
          {
            colId: `newRatio:${selectedCountry}`,
            headerName: t('新品比例', 'New Ratio'),
            initialWidth: 84,
            minWidth: 68,
            cellClass: 'font-mono text-[11px] justify-end',
            valueGetter: ({ data }) => {
              const v = data?.singleRow?.newProductRatio;
              return typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : '-';
            },
          },
          {
            colId: `ref:${selectedCountry}`,
            headerName: t('7d / 30d / 90d 参考', '7D / 30D / 90D Ref'),
            initialWidth: 168,
            minWidth: 148,
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              const r = data?.singleRow;
              if (!r) return null;
              return (
                <AllocationReferenceActions
                  ratio7d={r.hasReference7d ? r.colorRatio7d : undefined}
                  ratio30d={r.hasReference30d ? r.colorRatio30d : undefined}
                  ratio90d={r.hasReference90d ? r.colorRatio90d : undefined}
                  disabled={readOnly || isSingleRowObsolete(r)}
                  onApply={(ratio) =>
                    callbacksRef.current.onCommitSingleRatio(r.group, r.color, ratio)
                  }
                />
              );
            },
          },
          {
            colId: `dev:${selectedCountry}`,
            headerName: t('比例偏差', 'Ratio Divergence'),
            initialWidth: 228,
            minWidth: 212,
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              const r = data?.singleRow;
              if (!r) return null;
              return (
                <AllocationRatioDeviationCell
                  ratio7d={r.lastPeriodDivergence7d}
                  ratio30d={r.lastPeriodDivergence30d}
                  ratio90d={r.lastPeriodDivergence}
                  hasReference7d={Boolean(r.hasReference7d)}
                  hasReference30d={Boolean(r.hasReference30d)}
                  hasReference90d={Boolean(r.hasReference90d)}
                  isOverThreshold30d={r.isOverThreshold30d}
                  threshold30dPercent={r.threshold30dPercent}
                />
              );
            },
          },
          {
            colId: `sales30d:${selectedCountry}`,
            headerName: t('30d销量', '30D Sales'),
            initialWidth: 84,
            minWidth: 64,
            cellClass: 'font-mono text-[11px] justify-end',
            valueGetter: ({ data }) =>
              data?.singleRow ? nf(data.singleRow.colorSales30d) : '-',
          },
          {
            colId: `stock:${selectedCountry}`,
            headerName: t('可用库存', 'Avail Stock'),
            initialWidth: 78,
            minWidth: 64,
            cellClass: 'font-mono text-[11px] text-muted-foreground justify-end',
            valueGetter: ({ data }) => data?.singleRow?.colorAvailableStock ?? '-',
          },
          {
            colId: `pos:${selectedCountry}`,
            headerName: t('定位', 'Positioning'),
            initialWidth: 142,
            minWidth: 124,
            cellClassRules: {
              'aw-draft-cell': ({ data }) =>
                Boolean(
                  data?.singleRow?.isSpuPositionDraft || data?.singleRow?.isColorPositionDraft,
                ),
            },
            cellRenderer: ({ data, eGridCell }: ICellRendererParams<AllocationGridRow>) => {
              const r = data?.singleRow;
              if (!data || !r) return null;
              const canEditTier = !readOnly && Boolean(callbacksRef.current.onEditSpuTier);
              const canEditColor = !readOnly && Boolean(callbacksRef.current.onEditColorStatus);
              const colorStatus = resolveColorStatusBadgeStyle(r.productPosition);
              const spuTierVal =
                r.spuPosition && r.spuPosition !== '未找到' && r.spuPosition !== '-'
                  ? r.spuPosition
                  : '未找到';
              return (
                <div className="flex items-center justify-center gap-1 w-full">
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={!canEditTier}
                    onClick={(e) => {
                      e.stopPropagation();
                      openPositionPopup(
                        {
                          kind: 'tier',
                          country: selectedCountry,
                          spu: r.spu,
                          currentTier: spuTierVal,
                          isDraft: Boolean(r.isSpuPositionDraft),
                        },
                        e.currentTarget ?? eGridCell,
                      );
                    }}
                    className="aw-pos-trigger aw-tier-trigger"
                    title={canEditTier ? tf('点击修改 {country} 款式定位', 'Click to edit {country} style tier', { country: selectedCountryDisplay }) : tf('款式定位: {tier}', 'Style tier: {tier}', { tier: td(spuTierVal) })}
                  >
                    <PositionBadge tier={spuTierVal} block />
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={!canEditColor}
                    onClick={(e) => {
                      e.stopPropagation();
                      openPositionPopup(
                        {
                          kind: 'colorStatus',
                          country: selectedCountry,
                          spu: r.spu,
                          color: r.color,
                          currentStatus: colorStatus.normalized,
                          isDraft: Boolean(r.isColorPositionDraft),
                        },
                        e.currentTarget ?? eGridCell,
                      );
                    }}
                    className={`aw-pos-trigger ${colorStatus.toneClass}`}
                    title={canEditColor ? tf('点击修改 {country} {color} 颜色定位', 'Click to edit {country} {color} status', { country: selectedCountryDisplay, color: r.color }) : tf('颜色定位: {status}', 'Color status: {status}', { status: td(colorStatus.label) })}
                  >
                    <span>{td(colorStatus.label)}</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => callbacksRef.current.onJumpToPosition(r.group, r.color)}
                    className="text-muted-foreground hover:text-primary p-0.5 cursor-pointer shrink-0"
                    title={tf('前往【{spu}】{color}定位维护', 'Go to [{spu}] {color} positioning', { spu: r.spu, color: r.color })}
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              );
            },
          },
          {
            colId: `tpl:${selectedCountry}`,
            headerName: t('命中模板', 'Matched Curve'),
            initialWidth: 120,
            minWidth: 72,
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              const r = data?.singleRow;
              if (!r?.hitTemplate) {
                return <span className="text-muted-foreground text-[10.5px]">-</span>;
              }
              return (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() =>
                    callbacksRef.current.onOpenSizeCurve(r.spu, selectedCountry, r.group)
                  }
                  className="text-primary hover:underline text-[10.5px] font-mono truncate cursor-pointer"
                  title={tf('命中模板: {seg}', 'Matched curve: {seg}', { seg: r.hitTemplate.sizeSegment })}
                >
                  {r.hitTemplate.sizeSegment}
                </button>
              );
            },
          },
          {
            colId: `act:${selectedCountry}`,
            headerName: t('款内操作', 'Style Actions'),
            initialWidth: 274,
            minWidth: 252,
            cellRenderer: ({ data }: ICellRendererParams<AllocationGridRow>) => {
              const r = data?.singleRow;
              if (!r || !data.firstOfStyle) return null;
              if (
                r.group.isAllObsolete ||
                isPositionObsolete(r.group.spuPosition) ||
                normalizeProductPositionTier(r.group.spuPosition) === '淘汰'
              ) {
                return <span className="text-muted-foreground text-[10px]">{t('淘汰款', 'Obsolete')}</span>;
              }
              return (
                <div className="flex items-center gap-1 whitespace-nowrap">
                  {(['7d', '30d', '90d'] as const).map((period) => (
                    <button
                      key={period}
                      type="button"
                      tabIndex={-1}
                      disabled={readOnly}
                      onClick={() =>
                        callbacksRef.current.onApplyStyleReference(
                          r.group,
                          selectedCountry,
                          period,
                        )
                      }
                      className="aw-action-btn text-primary hover:bg-primary/15 border border-primary/20 disabled:opacity-40"
                    >
                      {tf('应用{period}', 'Use {period}', { period })}
                    </button>
                  ))}
                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={readOnly || r.group.isBalanced}
                    onClick={() =>
                      callbacksRef.current.onAutoBalanceSpu(r.group, selectedCountry)
                    }
                    className="aw-action-btn border border-primary/30 text-primary hover:bg-primary/15 disabled:opacity-40"
                  >
                    {t('自动配平', 'Auto-Balance')}
                  </button>
                </div>
              );
            },
          },
        ];

        return [...leftCols, ...singleCols];
      }, [
        handleImagePreview,
        isNarrowViewport,
        isSingleRowObsolete,
        isSummaryCellObsolete,
        locale,
        mode,
        nf,
        openPositionPopup,
        readOnly,
        selectedCountry,
        t,
        tc,
        td,
        tf,
      ]);

      useEffect(() => {
        const api = gridRef.current?.api;
        if (!api) return;
        api.refreshHeader?.();
        api.refreshCells?.({ force: true });
      }, [locale]);

      useEffect(() => {
        const api = gridRef.current?.api;
        if (!api || typeof api.setColumnWidths !== 'function') return;
        api.setColumnWidths([
          { key: 'image', newWidth: isNarrowViewport ? 42 : 50 },
          { key: 'spu', newWidth: getSpuColumnWidth(isNarrowViewport) },
          { key: 'color', newWidth: isNarrowViewport ? 104 : 134 },
        ]);
      }, [isNarrowViewport]);

      const applyPaste = useCallback(
        ({ text, sourceColumns }: WorkbookClipboard) => {
          const api = gridRef.current?.api;
          if (readOnly || !api) return false;
          const columns = api.getAllDisplayedColumns();
          const activeRange = selection.current ? workbookRange(columns, selection.current) : null;
          if (selection.current && !activeRange) return false;
          const focused = api.getFocusedCell();
          const anchor = focused && !focused.rowPinned
            ? { rowIndex: focused.rowIndex, colId: focused.column.getColId() }
            : null;
          const startRow = activeRange ? activeRange.top : anchor?.rowIndex;
          const endRow = activeRange ? activeRange.bottom : anchor?.rowIndex;
          const startCol = activeRange
            ? activeRange.left
            : anchor
              ? columns.findIndex((c) => c.getColId() === anchor.colId)
              : -1;
          const endCol = activeRange ? activeRange.right : startCol;
          if (startRow == null || startRow < 0 || startCol < 0 || endRow == null || endCol < 0) {
            return false;
          }

          const matrix = workbookClipboardRows(text);
          const srcCols = Math.max(1, ...matrix.map((row) => row.length));
          const preserveColumnOffsets = Boolean(sourceColumns && sourceColumns.length > 1);

          const selectedRatioCols: number[] = [];
          for (let c = startCol; c <= endCol; c++) {
            const colId = columns[c]?.getColId() || '';
            if (colId.startsWith('ratio:')) {
              selectedRatioCols.push(c);
            }
          }
          if (selectedRatioCols.length === 0) return false;

          const isSingleCellSelection =
            !activeRange || (activeRange.top === activeRange.bottom && activeRange.left === activeRange.right);
          const consecutiveRatioCols: number[] = [];
          if (isSingleCellSelection && srcCols > 1) {
            const limit = preserveColumnOffsets ? Math.min(startCol + srcCols, columns.length) : columns.length;
            for (let c = startCol; c < limit && consecutiveRatioCols.length < srcCols; c++) {
              const colId = columns[c]?.getColId() || '';
              if (colId.startsWith('ratio:')) consecutiveRatioCols.push(c);
            }
          }
          const pasteColIndices =
            isSingleCellSelection && srcCols > 1
              ? consecutiveRatioCols
              : selectedRatioCols;

          const isSingleRowSelection = !activeRange || activeRange.top === activeRange.bottom;
          const rowSpan =
            isSingleRowSelection && matrix.length > 1 ? matrix.length : endRow - startRow + 1;

          const targets: AllocationPasteTarget[] = [];
          const groupLookup = new Map<string, SpuAllocationGroup>();

          for (let rOff = 0; rOff < rowSpan; rOff++) {
            const rData = api.getDisplayedRowAtIndex(startRow + rOff)?.data;
            if (!rData) break;
            pasteColIndices.forEach((colIdx, cOff) => {
              const colId = columns[colIdx]?.getColId() || '';
              const country = parseCountryFromColId(colId);
              if (!country) return;
              const colOffset = preserveColumnOffsets ? colIdx - startCol : cOff;
              if (rData.summaryRow) {
                const cd = rData.summaryRow.countryData[country];
                const editable = Boolean(cd?.group && !isSummaryCellObsolete(cd));
                if (cd?.group) groupLookup.set(`${rData.spu}__${country}`, cd.group);
                targets.push({
                  spu: rData.spu,
                  color: rData.color,
                  country,
                  editable,
                  rowOffset: rOff,
                  colOffset,
                });
              } else if (rData.singleRow) {
                const editable = !isSingleRowObsolete(rData.singleRow);
                groupLookup.set(`${rData.spu}__${country}`, rData.singleRow.group);
                targets.push({
                  spu: rData.spu,
                  color: rData.color,
                  country,
                  editable,
                  rowOffset: rOff,
                  colOffset,
                });
              }
            });
          }

          try {
            const planned = planAllocationGridPaste(text, targets, sourceColumns);
            const requestMap = new Map<
              string,
              { group: SpuAllocationGroup; country: DecisionCountryName; targets: Map<string, number> }
            >();
            planned.forEach((item) => {
              const reqKey = `${item.spu}__${item.country}`;
              const group = groupLookup.get(reqKey);
              if (!group) return;
              const existing = requestMap.get(reqKey) || {
                group,
                country: item.country,
                targets: new Map<string, number>(),
              };
              existing.targets.set(item.color, item.ratio);
              requestMap.set(reqKey, existing);
            });
            const requests = [...requestMap.values()];
            if (requests.length > 0) {
              onBatchPasteRatios(requests);
              return true;
            }
          } catch (error) {
            toast.error((error as Error).message || t('粘贴比例失败', 'Failed to paste ratios'));
            return true;
          }
          return false;
        },
        [isSingleRowObsolete, isSummaryCellObsolete, onBatchPasteRatios, readOnly, selection],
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
          const formats = workbookClipboardFormats(
            'allocation',
            api.getAllDisplayedColumns(),
            selection.current ?? { anchor: cell, end: cell },
            (index) => api.getDisplayedRowAtIndex(index),
            (row, column) => api.getCellValue<string | number>({ rowNode: row, colKey: column }),
          );
          if (!formats) return;
          event.preventDefault();
          setWorkbookClipboard(event.clipboardData, formats);
        },
        [selection],
      );

      const handlePaste = useCallback(
        (event: ClipboardEvent<HTMLDivElement>) => {
          if (readOnly || workbookTextEditor(event.target)) return;
          const clipboard = getWorkbookClipboard(event.clipboardData, 'allocation');
          if (clipboard && applyPaste(clipboard)) {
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
        [clearSelection, extendSelection],
      );

      const handleContextMenu = useCallback(
        (event: ReactMouseEvent<HTMLDivElement>) => {
          if (workbookTextEditor(event.target)) return;
          const api = gridRef.current?.api;
          const cell = api && workbookPosition(event.currentTarget, api, event.target, event.clientY);
          if (!api || !cell) return;
          event.preventDefault();
          retainSelectionAt(api.getAllDisplayedColumns(), cell);
          const row = api.getDisplayedRowAtIndex(cell.rowIndex)?.data;
          if (!row) return;
          const colCountry = parseCountryFromColId(cell.colId);
          const country = colCountry || selectedCountry;
          const group = row.summaryRow
            ? row.summaryRow.countryData[country]?.group
            : row.singleRow?.group;
          onOpenContextMenu({
            x: event.clientX,
            y: event.clientY,
            spu: row.spu,
            color: row.color,
            rowKey: row.id,
            group,
            country,
          });
        },
        [onOpenContextMenu, retainSelectionAt, selectedCountry],
      );

      return (
        <div
          ref={wrapperRef}
          className="allocation-workbook-grid"
          role="region"
          aria-label={t('颜色比例工作簿表格', 'Color ratio workbook grid')}
          tabIndex={-1}
          onCopyCapture={handleCopy}
          onPasteCapture={handlePaste}
          onKeyDownCapture={handleKeyDown}
          onContextMenuCapture={handleContextMenu}
          onPointerDownCapture={onPointerDown}
          onClickCapture={onSelectionClick}
        >
          <AgGridReact<AllocationGridRow>
            key={mode === 'summary' ? 'summary' : `single:${selectedCountry}`}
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
            rowHeight={38}
            rowBuffer={6}
            loading={loading && rowData.length === 0}
            overlayNoRowsTemplate={t('未找到符合条件的款色比例记录', 'No matching style-color ratio records found')}
            overlayLoadingTemplate={t('正在加载比例数据...', 'Loading ratio data...')}
            stopEditingWhenCellsLoseFocus
            enterNavigatesVerticallyAfterEdit
            onCellClicked={({ api, data, column, rowIndex, node, event }) => {
              if (readOnly || !data || rowIndex == null || !isPlainPrimaryMouseClick(event)) return;
              const colId = column.getColId();
              if (
                colId.startsWith('ratio:') &&
                column.isCellEditable(node) &&
                api.getEditingCells().length === 0
              ) {
                api.startEditingCell({ rowIndex, colKey: colId });
              }
            }}
            onCellFocused={(params) => syncWorkbookFocusedCell(params, retainSelectionAt)}
            onBodyScroll={refreshSelection}
            onGridSizeChanged={refreshSelection}
            onColumnResized={refreshSelection}
          />
          <div className="allocation-workbook-selection" ref={overlayRef} aria-hidden="true" hidden>
            <span />
            <span />
            <span />
          </div>
          {posPopup && !readOnly &&
            createPortal(
              <div ref={posPopupRef} className="aw-popover-menu frosted-popover" role="listbox">
                {posPopup.kind === 'tier' && (
                  <>
                    <div className="aw-popover-section-label">
                      {posPopup.spu} · {tf('{country}款式定位', '{country} Style Tier', { country: tc(posPopup.country) })}
                    </div>
                    {EDITABLE_TIERS.map((tier) => {
                      const selected = posPopup.currentTier === tier;
                      return (
                        <button
                          key={tier}
                          type="button"
                          className={selected ? 'is-selected' : ''}
                          title={getPositionTierDesc(tier, locale)}
                          onClick={() => {
                            const orig =
                              posPopup.currentTier &&
                              POSITION_TIERS.includes(posPopup.currentTier as PositionTier)
                                ? (posPopup.currentTier as PositionTier)
                                : '未找到';
                            callbacksRef.current.onEditSpuTier?.({
                              country: posPopup.country,
                              spu: posPopup.spu,
                              tier,
                              original: orig,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <PositionBadge tier={tier} block />
                          {selected && <Check className="w-3 h-3" />}
                        </button>
                      );
                    })}
                    {posPopup.isDraft && callbacksRef.current.onRevertSpuTier && (
                      <>
                        <div className="aw-popover-divider" />
                        <button
                          type="button"
                          onClick={() => {
                            callbacksRef.current.onRevertSpuTier?.({
                              country: posPopup.country,
                              spu: posPopup.spu,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <span className="text-muted-foreground">{t('撤销本次修改', 'Revert change')}</span>
                        </button>
                      </>
                    )}
                  </>
                )}
                {posPopup.kind === 'colorStatus' && (
                  <>
                    <div className="aw-popover-section-label">
                      {posPopup.color} · {tf('{country}颜色定位', '{country} Color Status', { country: tc(posPopup.country) })}
                    </div>
                    {COLOR_STATUSES.map((status) => {
                      const selected = posPopup.currentStatus === status;
                      const badgeTone = resolveColorStatusBadgeStyle(status).toneClass;
                      return (
                        <button
                          key={status}
                          type="button"
                          className={selected ? 'is-selected' : ''}
                          title={getColorStatusDesc(status, locale)}
                          onClick={() => {
                            const orig = COLOR_STATUSES.includes(
                              posPopup.currentStatus as ColorStatus,
                            )
                              ? (posPopup.currentStatus as ColorStatus)
                              : '无';
                            callbacksRef.current.onEditColorStatus?.({
                              country: posPopup.country,
                              spu: posPopup.spu,
                              color: posPopup.color,
                              status,
                              original: orig,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <span className={`aw-menu-badge ${badgeTone}`}>
                            {td(COLOR_STATUS_CONFIGS[status].label)}
                          </span>
                          {selected && <Check className="w-3 h-3" />}
                        </button>
                      );
                    })}
                    {posPopup.isDraft && callbacksRef.current.onRevertColorStatus && (
                      <>
                        <div className="aw-popover-divider" />
                        <button
                          type="button"
                          onClick={() => {
                            callbacksRef.current.onRevertColorStatus?.({
                              country: posPopup.country,
                              spu: posPopup.spu,
                              color: posPopup.color,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <span className="text-muted-foreground">{t('撤销本次修改', 'Revert change')}</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>,
              document.body,
            )}
          <span className="sr-only" ref={announcementRef} role="status" />
        </div>
      );
    },
  ),
);

AllocationWorkbookGrid.displayName = 'AllocationWorkbookGrid';
