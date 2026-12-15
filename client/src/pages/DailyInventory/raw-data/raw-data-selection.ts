import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { Column as AgColumn, GridApi } from 'ag-grid-community';
import type { Column, Item } from '../types';
import { formatRawCellValue, parseFiniteNumber } from './raw-data-schema';

export interface RawCellCoord {
  rowIndex: number;
  colId: string;
}

export interface RawCellSelection {
  anchor: RawCellCoord;
  end: RawCellCoord;
}

export interface NormalizedRawSelection {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface RawSelectionStats {
  rowCount: number;
  colCount: number;
  cellCount: number;
  numericCount: number;
  sum: number;
  avg: number;
  min: number;
  max: number;
}

type ColumnIdLike = Pick<AgColumn, 'getColId'>;
type DragState = {
  pointerId: number;
  anchor: RawCellCoord;
  origin: { x: number; y: number };
  point: { x: number; y: number };
  active: boolean;
};

export function normalizeRawSelection(
  columns: readonly ColumnIdLike[],
  selection: RawCellSelection | null,
): NormalizedRawSelection | null {
  if (!selection) return null;
  const first = columns.findIndex(
    (col) => col.getColId() === selection.anchor.colId,
  );
  const last = columns.findIndex(
    (col) => col.getColId() === selection.end.colId,
  );
  if (first < 0 || last < 0) return null;
  return {
    top: Math.min(selection.anchor.rowIndex, selection.end.rowIndex),
    bottom: Math.max(selection.anchor.rowIndex, selection.end.rowIndex),
    left: Math.min(first, last),
    right: Math.max(first, last),
  };
}

export function computeRawSelectionStats(
  columns: readonly ColumnIdLike[],
  selection: RawCellSelection | null,
  rowAt: (rowIndex: number) => Item | undefined,
): RawSelectionStats | null {
  const range = normalizeRawSelection(columns, selection);
  if (!range) return null;

  let numericCount = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  for (let rowIndex = range.top; rowIndex <= range.bottom; rowIndex += 1) {
    const row = rowAt(rowIndex);
    if (!row) continue;
    for (let colIndex = range.left; colIndex <= range.right; colIndex += 1) {
      const colId = columns[colIndex]?.getColId();
      if (!colId || colId === '__selection') continue;
      const numeric = parseFiniteNumber(row.cells?.[colId]);
      if (numeric !== null) {
        numericCount += 1;
        sum += numeric;
        if (numeric < min) min = numeric;
        if (numeric > max) max = numeric;
      }
    }
  }

  const rowCount = range.bottom - range.top + 1;
  const colCount = range.right - range.left + 1;
  return {
    rowCount,
    colCount,
    cellCount: rowCount * colCount,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : 0,
    min: numericCount > 0 ? min : 0,
    max: numericCount > 0 ? max : 0,
  };
}

function escapeTsvCell(value: string): string {
  return /[\t\r\n"]/.test(value)
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

export function serializeRawSelectionTsv(
  columns: readonly ColumnIdLike[],
  selection: RawCellSelection,
  rowAt: (rowIndex: number) => Item | undefined,
  columnSchemaMap: ReadonlyMap<string, Column>,
  headerLabelAt?: (colId: string) => string,
  includeHeaders = false,
): string | null {
  const range = normalizeRawSelection(columns, selection);
  if (!range) return null;

  const activeColIds: string[] = [];
  for (let colIndex = range.left; colIndex <= range.right; colIndex += 1) {
    const colId = columns[colIndex]?.getColId();
    if (colId && colId !== '__selection') activeColIds.push(colId);
  }
  if (activeColIds.length === 0) return null;

  const lines: string[] = [];
  if (includeHeaders && headerLabelAt) {
    lines.push(
      activeColIds.map((colId) => escapeTsvCell(headerLabelAt(colId))).join('\t'),
    );
  }

  for (let rowIndex = range.top; rowIndex <= range.bottom; rowIndex += 1) {
    const row = rowAt(rowIndex);
    if (!row) break;
    const cells = activeColIds.map((colId) => {
      const colSchema = columnSchemaMap.get(colId);
      const rawValue = row.cells?.[colId];
      if (colSchema) {
        const formatted = formatRawCellValue(colSchema, rawValue);
        return escapeTsvCell(formatted === '—' ? '' : formatted);
      }
      return escapeTsvCell(rawValue == null ? '' : String(rawValue));
    });
    lines.push(cells.join('\t'));
  }

  if (lines.length === 0) return null;
  return lines.join('\n');
}

function findCellElement(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>('.ag-cell[col-id]')
    : null;
}

function readViewportParts<T>(wrapper: HTMLElement, api: GridApi<T>) {
  const viewport = wrapper.querySelector<HTMLElement>(
    '.ag-grid-viewport, .ag-body-viewport',
  );
  if (!viewport) return null;
  const rowsContainer = viewport.querySelector<HTMLElement>(
    '.ag-grid-scrolling-rows, .ag-center-cols-container',
  );
  const pinnedTop = viewport.querySelector<HTMLElement>(
    '.ag-grid-pinned-top-rows, .ag-header',
  );
  if (!rowsContainer) return null;

  const bounds = viewport.getBoundingClientRect();
  const headerBottom = pinnedTop
    ? pinnedTop.getBoundingClientRect().bottom
    : bounds.top;

  const columns = api.getAllDisplayedColumns();
  const leftWidth = api
    .getDisplayedLeftColumns()
    .reduce((sum, col) => sum + col.getActualWidth(), 0);
  const rightWidth = api
    .getDisplayedRightColumns()
    .reduce((sum, col) => sum + col.getActualWidth(), 0);

  const right = bounds.left + viewport.clientWidth;
  const centerLeft = Math.min(bounds.left + leftWidth, right);
  const centerRight = Math.max(right - rightWidth, centerLeft);

  const panes = [
    { left: bounds.left, right: centerLeft, origin: bounds.left },
    {
      left: centerLeft,
      right: centerRight,
      origin: centerLeft - viewport.scrollLeft,
    },
    { left: centerRight, right, origin: centerRight },
  ];

  const boxes = columns.map((col) => {
    const pane =
      col.getPinned() === 'left' ? 0 : col.getPinned() === 'right' ? 2 : 1;
    const left = panes[pane].origin + (col.getLeft() ?? 0);
    return { pane, left, right: left + col.getActualWidth() };
  });

  return {
    viewport,
    rowOrigin: rowsContainer.getBoundingClientRect().top,
    left: bounds.left,
    right,
    top: Math.max(bounds.top, headerBottom),
    bottom: bounds.top + viewport.clientHeight,
    columns,
    panes,
    boxes,
  };
}

function rowIndexAtY<T>(api: GridApi<T>, relativeY: number): number | null {
  let lo = 0;
  let hi = api.getDisplayedRowCount() - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    const rowTop = api.getDisplayedRowAtIndex(mid)?.rowTop ?? Infinity;
    if (rowTop <= relativeY) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function coordAtPoint<T>(
  api: GridApi<T>,
  view: NonNullable<ReturnType<typeof readViewportParts<T>>>,
  point: { x: number; y: number },
): RawCellCoord | null {
  const clampedY = Math.max(view.top, Math.min(view.bottom - 1, point.y));
  const rowIndex = rowIndexAtY(api, clampedY - view.rowOrigin);
  if (rowIndex === null) return null;

  let colId: string | undefined;
  let nearest = Infinity;
  for (let index = 0; index < view.boxes.length; index += 1) {
    const box = view.boxes[index];
    const id = view.columns[index]?.getColId();
    if (!id || id === '__selection') continue;
    const pane = view.panes[box.pane];
    const left = Math.max(box.left, pane.left);
    const right = Math.min(box.right, pane.right);
    if (right <= left) continue;
    if (point.x >= left && point.x < right) {
      return { rowIndex, colId: id };
    }
    const distance = Math.max(left - point.x, point.x - right);
    if (distance < nearest) {
      nearest = distance;
      colId = id;
    }
  }
  return colId ? { rowIndex, colId } : null;
}

function paintOverlay<T>(
  overlay: HTMLElement,
  api: GridApi<T>,
  view: NonNullable<ReturnType<typeof readViewportParts<T>>>,
  selection: RawCellSelection,
) {
  const range = normalizeRawSelection(view.columns, selection);
  const firstRow = range ? api.getDisplayedRowAtIndex(range.top) : undefined;
  const lastRow = range ? api.getDisplayedRowAtIndex(range.bottom) : undefined;
  if (
    !range ||
    firstRow?.rowTop == null ||
    lastRow?.rowTop == null ||
    lastRow.rowHeight == null
  ) {
    overlay.hidden = true;
    return;
  }

  const offset = overlay.getBoundingClientRect();
  const startY = view.rowOrigin + firstRow.rowTop;
  const endY = view.rowOrigin + lastRow.rowTop + lastRow.rowHeight;
  const top = Math.max(startY, view.top);
  const bottom = Math.min(endY, view.bottom);

  for (let paneIndex = 0; paneIndex < view.panes.length; paneIndex += 1) {
    const pane = view.panes[paneIndex];
    const part = overlay.children[paneIndex] as HTMLElement | undefined;
    if (!part) continue;

    let start = Infinity;
    let end = -Infinity;
    for (let i = range.left; i <= range.right; i += 1) {
      const box = view.boxes[i];
      if (box.pane !== paneIndex) continue;
      start = Math.min(start, box.left);
      end = Math.max(end, box.right);
    }

    const left = Math.max(start, pane.left);
    const right = Math.min(end, pane.right);
    part.hidden = right <= left || bottom <= top;
    if (part.hidden) continue;

    part.style.left = `${left - offset.left}px`;
    part.style.top = `${top - offset.top}px`;
    part.style.width = `${right - left}px`;
    part.style.height = `${bottom - top}px`;
    part.style.borderTopWidth = startY >= view.top ? '2px' : '0';
    part.style.borderBottomWidth = endY <= view.bottom ? '2px' : '0';
    part.style.borderLeftWidth =
      view.boxes[range.left]?.pane === paneIndex && start >= pane.left
        ? '2px'
        : '0';
    part.style.borderRightWidth =
      view.boxes[range.right]?.pane === paneIndex && end <= pane.right
        ? '2px'
        : '0';
  }
}

function edgeAutoScrollSpeed(point: number, start: number, end: number): number {
  const margin = Math.min(26, (end - start) / 2);
  if (point < start + margin) {
    return -Math.min(28, Math.ceil((start + margin - point) / 2));
  }
  if (point > end - margin) {
    return Math.min(28, Math.ceil((point - end + margin) / 2));
  }
  return 0;
}

export function useRawGridSelection(
  wrapperRef: RefObject<HTMLDivElement | null>,
  gridRef: RefObject<{ api: GridApi<Item> } | null>,
) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<RawCellSelection | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressDoubleClickRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const [selectionSnapshot, setSelectionSnapshot] =
    useState<RawCellSelection | null>(null);

  const commitSelection = useCallback((next: RawCellSelection | null) => {
    const prev = selectionRef.current;
    const unchanged =
      prev === next ||
      (prev !== null &&
        next !== null &&
        prev.anchor.rowIndex === next.anchor.rowIndex &&
        prev.anchor.colId === next.anchor.colId &&
        prev.end.rowIndex === next.end.rowIndex &&
        prev.end.colId === next.end.colId);
    selectionRef.current = next;
    if (!unchanged) {
      setSelectionSnapshot(next);
    }
  }, []);

  const clearSelection = useCallback(() => {
    const hadSelection = Boolean(selectionRef.current || dragRef.current?.active);
    dragRef.current = null;
    if (overlayRef.current) overlayRef.current.hidden = true;
    commitSelection(null);
    return hadSelection;
  }, [commitSelection]);

  const refreshSelection = useCallback(
    function schedule() {
      if (
        frameRef.current !== null ||
        (!selectionRef.current && !dragRef.current?.active)
      ) {
        return;
      }
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        const wrapper = wrapperRef.current;
        const overlay = overlayRef.current;
        const api = gridRef.current?.api;
        if (!wrapper || !overlay || !api || api.isDestroyed()) return;
        const view = readViewportParts(wrapper, api);
        if (!view) return;

        const drag = dragRef.current;
        if (drag?.active) {
          const end = coordAtPoint(api, view, drag.point);
          if (end) {
            commitSelection({ anchor: drag.anchor, end });
          }
          const { left, right } = view.panes[1];
          const { x, y } = drag.point;
          const dx =
            (x >= left && x < right) || x < view.left || x >= view.right
              ? edgeAutoScrollSpeed(x, left, right)
              : 0;
          const dy = edgeAutoScrollSpeed(y, view.top, view.bottom);
          const prevLeft = view.viewport.scrollLeft;
          const prevTop = view.viewport.scrollTop;
          if (dx) view.viewport.scrollLeft += dx;
          if (dy) view.viewport.scrollTop += dy;
          if (
            prevLeft !== view.viewport.scrollLeft ||
            prevTop !== view.viewport.scrollTop
          ) {
            schedule();
          }
        }

        if (selectionRef.current) {
          overlay.hidden = false;
          paintOverlay(overlay, api, view, selectionRef.current);
        } else {
          overlay.hidden = true;
        }
      });
    },
    [commitSelection, gridRef, wrapperRef],
  );

  const selectRange = useCallback(
    (anchor: RawCellCoord, end: RawCellCoord = anchor) => {
      commitSelection({ anchor, end });
      refreshSelection();
    },
    [commitSelection, refreshSelection],
  );

  const extendSelection = useCallback(
    (api: GridApi<Item>, fallbackCell: RawCellCoord, key: string) => {
      const columns = api
        .getAllDisplayedColumns()
        .filter((col) => col.getColId() !== '__selection');
      const current = selectionRef.current;
      const anchor = current?.anchor ?? fallbackCell;
      const end = current?.end ?? fallbackCell;
      const colIdx = columns.findIndex((col) => col.getColId() === end.colId);
      if (colIdx < 0) return;

      const nextColIdx =
        colIdx + (key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0);
      const nextRowIdx =
        end.rowIndex + (key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0);
      const nextColId = columns[nextColIdx]?.getColId();
      if (
        !nextColId ||
        nextRowIdx < 0 ||
        nextRowIdx >= api.getDisplayedRowCount()
      ) {
        return;
      }

      commitSelection({ anchor, end: { rowIndex: nextRowIdx, colId: nextColId } });
      api.ensureIndexVisible(nextRowIdx);
      api.ensureColumnVisible(nextColId);
      api.setFocusedCell(nextRowIdx, nextColId);
      refreshSelection();
    },
    [commitSelection, refreshSelection],
  );

  useEffect(() => {
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || !(event.buttons & 1)) {
        return;
      }
      drag.point = { x: event.clientX, y: event.clientY };
      if (
        !drag.active &&
        Math.hypot(drag.point.x - drag.origin.x, drag.point.y - drag.origin.y) <
          4
      ) {
        return;
      }
      drag.active = true;
      suppressDoubleClickRef.current = true;
      refreshSelection();
    };

    const onPointerFinish = (event: globalThis.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (drag.active && event.type === 'pointerup') {
        const wrapper = wrapperRef.current;
        const api = gridRef.current?.api;
        const view =
          wrapper && api && !api.isDestroyed()
            ? readViewportParts(wrapper, api)
            : null;
        const end =
          api && view
            ? coordAtPoint(api, view, { x: event.clientX, y: event.clientY })
            : null;
        if (end) {
          commitSelection({ anchor: drag.anchor, end });
        }
      }
      dragRef.current = null;
      refreshSelection();
    };

    const onBlur = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerFinish);
    window.addEventListener('pointercancel', onPointerFinish);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerFinish);
      window.removeEventListener('pointercancel', onPointerFinish);
      window.removeEventListener('blur', onBlur);
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [commitSelection, gridRef, refreshSelection, wrapperRef]);

  const onPointerDownCapture = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('button, input, a, [role="menuitem"]')
      ) {
        return;
      }
      const cellEl = findCellElement(target);
      const colId = cellEl?.getAttribute('col-id');
      const rowIndexStr = cellEl
        ?.closest('[row-index]')
        ?.getAttribute('row-index');
      if (!cellEl || !colId || colId === '__selection' || rowIndexStr == null) {
        return;
      }
      const rowIndex = Number(rowIndexStr);
      if (!Number.isInteger(rowIndex) || rowIndex < 0) return;

      suppressDoubleClickRef.current = false;
      const coord: RawCellCoord = { rowIndex, colId };
      if (event.shiftKey && selectionRef.current) {
        commitSelection({ anchor: selectionRef.current.anchor, end: coord });
        refreshSelection();
        return;
      }

      commitSelection({ anchor: coord, end: coord });
      refreshSelection();
      dragRef.current = {
        pointerId: event.pointerId,
        anchor: coord,
        origin: { x: event.clientX, y: event.clientY },
        point: { x: event.clientX, y: event.clientY },
        active: false,
      };
    },
    [commitSelection, refreshSelection],
  );

  const onClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (!suppressDoubleClickRef.current || !findCellElement(event.target)) return;
    suppressDoubleClickRef.current = false;
  }, []);

  const consumeDoubleClickSuppressed = useCallback(() => {
    if (!suppressDoubleClickRef.current) return false;
    suppressDoubleClickRef.current = false;
    return true;
  }, []);

  return {
    overlayRef,
    selectionRef,
    selectionSnapshot,
    clearSelection,
    refreshSelection,
    selectRange,
    extendSelection,
    onPointerDownCapture,
    onClickCapture,
    consumeDoubleClickSuppressed,
  };
}
