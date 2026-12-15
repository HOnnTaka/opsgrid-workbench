import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import type { Column, GridApi } from 'ag-grid-community';
import { useLocale } from '@/i18n';

export type WorkbookPosition = { rowIndex: number; colId: string };
export type WorkbookSelection = { anchor: WorkbookPosition; end: WorkbookPosition };
type Point = { x: number; y: number };
type Drag = { pointerId: number; anchor: WorkbookPosition; origin: Point; point: Point; active: boolean };
type ColumnId = Pick<Column, 'getColId'>;

export function workbookRange(columns: readonly ColumnId[], { anchor, end }: WorkbookSelection) {
  const first = columns.findIndex((column) => column.getColId() === anchor.colId);
  const last = columns.findIndex((column) => column.getColId() === end.colId);
  if (first < 0 || last < 0) return null;
  return {
    top: Math.min(anchor.rowIndex, end.rowIndex),
    bottom: Math.max(anchor.rowIndex, end.rowIndex),
    left: Math.min(first, last),
    right: Math.max(first, last),
  };
}

export function workbookContains(columns: readonly ColumnId[], selection: WorkbookSelection, cell: WorkbookPosition) {
  const range = workbookRange(columns, selection);
  const columnIndex = columns.findIndex((column) => column.getColId() === cell.colId);
  return !!range && columnIndex >= range.left && columnIndex <= range.right
    && cell.rowIndex >= range.top && cell.rowIndex <= range.bottom;
}

export function workbookClipboard<T, C extends ColumnId>(
  columns: readonly C[],
  selection: WorkbookSelection,
  rowAt: (index: number) => T | undefined,
  valueAt: (row: T, column: C) => string | number | null | undefined,
): string | null {
  const range = workbookRange(columns, selection);
  if (!range) return null;
  const lines: string[] = [];
  for (let i = range.top; i <= range.bottom; i++) {
    const row = rowAt(i);
    if (row === undefined) break;
    const cells: string[] = [];
    for (let j = range.left; j <= range.right; j++) {
      const value = String(valueAt(row, columns[j]) ?? '');
      cells.push(/[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
    }
    lines.push(cells.join('\t'));
  }
  if (!lines.length) return null;
  // Keep a final blank row when Excel (or our paste parser) treats a final newline as a terminator.
  if (!lines.at(-1)) lines[lines.length - 1] = '""';
  return lines.join('\n');
}

export function workbookTextEditor(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
}

function cellAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('.ag-cell[col-id]') : null;
}

function bodyParts(wrapper: HTMLElement) {
  // AG Grid 36 uses a single scroll viewport for both axes; the pinned top section also contains its headers.
  const viewport = wrapper.querySelector<HTMLElement>('.ag-grid-viewport');
  const rows = viewport?.querySelector<HTMLElement>('.ag-grid-scrolling-rows');
  const header = viewport?.querySelector<HTMLElement>('.ag-grid-pinned-top-rows');
  if (!viewport || !rows || !header) return null;
  const bounds = viewport.getBoundingClientRect();
  return {
    viewport, rowOrigin: rows.getBoundingClientRect().top,
    left: bounds.left, right: bounds.left + viewport.clientWidth,
    top: header.getBoundingClientRect().bottom, bottom: bounds.top + viewport.clientHeight,
  };
}

function rowAtPoint<T>(api: GridApi<T>, y: number) {
  let lo = 0;
  let hi = api.getDisplayedRowCount() - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const middle = (lo + hi + 1) >>> 1;
    if ((api.getDisplayedRowAtIndex(middle)?.rowTop ?? Infinity) <= y) lo = middle;
    else hi = middle - 1;
  }
  return lo;
}

export function workbookPosition<T>(wrapper: HTMLElement, api: GridApi<T>, target: EventTarget | null, clientY: number): WorkbookPosition | null {
  const cell = cellAt(target);
  const colId = cell?.getAttribute('col-id');
  if (!cell || !colId || !wrapper.contains(cell)) return null;
  // A thumbnail can span several logical rows. The pointer belongs to the row beneath it.
  const parts = cell.classList.contains('ag-spanned-cell') ? bodyParts(wrapper) : null;
  const index = cell.closest('[row-index]')?.getAttribute('row-index');
  const rowIndex = parts ? rowAtPoint(api, clientY - parts.rowOrigin) : index == null ? null : Number(index);
  return rowIndex != null && Number.isInteger(rowIndex) && rowIndex >= 0 && rowIndex < api.getDisplayedRowCount()
    ? { rowIndex, colId } : null;
}

function layout<T>(wrapper: HTMLElement, api: GridApi<T>) {
  const body = bodyParts(wrapper);
  if (!body) return null;
  const columns = api.getAllDisplayedColumns();
  const leftWidth = api.getDisplayedLeftColumns().reduce((width, column) => width + column.getActualWidth(), 0);
  const rightWidth = api.getDisplayedRightColumns().reduce((width, column) => width + column.getActualWidth(), 0);
  const centerLeft = Math.min(body.left + leftWidth, body.right);
  const centerRight = Math.max(body.right - rightWidth, centerLeft);
  const panes = [
    { left: body.left, right: centerLeft, origin: body.left },
    { left: centerLeft, right: centerRight, origin: centerLeft - body.viewport.scrollLeft },
    { left: centerRight, right: body.right, origin: centerRight },
  ];
  const boxes = columns.map((column) => {
    const pane = column.getPinned() === 'left' ? 0 : column.getPinned() === 'right' ? 2 : 1;
    const left = panes[pane].origin + (column.getLeft() ?? 0);
    return { pane, left, right: left + column.getActualWidth() };
  });
  return { ...body, columns, boxes, panes };
}

type Layout = NonNullable<ReturnType<typeof layout>>;

function positionAtPoint<T>(api: GridApi<T>, view: Layout, point: Point): WorkbookPosition | null {
  const y = Math.max(view.top, Math.min(view.bottom - 1, point.y));
  const rowIndex = rowAtPoint(api, y - view.rowOrigin);
  if (rowIndex == null) return null;
  let colId: string | undefined;
  let nearest = Infinity;
  for (const [index, box] of view.boxes.entries()) {
    const pane = view.panes[box.pane];
    const left = Math.max(box.left, pane.left);
    const right = Math.min(box.right, pane.right);
    if (right <= left) continue;
    if (point.x >= left && point.x < right) return { rowIndex, colId: view.columns[index].getColId() };
    const distance = Math.max(left - point.x, point.x - right);
    if (distance < nearest) {
      nearest = distance;
      colId = view.columns[index].getColId();
    }
  }
  return colId ? { rowIndex, colId } : null;
}

function paint<T>(overlay: HTMLElement, api: GridApi<T>, view: Layout, selection: WorkbookSelection) {
  const range = workbookRange(view.columns, selection);
  const firstRow = range && api.getDisplayedRowAtIndex(range.top);
  const lastRow = range && api.getDisplayedRowAtIndex(range.bottom);
  if (!range || firstRow?.rowTop == null || lastRow?.rowTop == null || lastRow.rowHeight == null) {
    overlay.hidden = true;
    return;
  }
  const offset = overlay.getBoundingClientRect();
  const startY = view.rowOrigin + firstRow.rowTop;
  const endY = view.rowOrigin + lastRow.rowTop + lastRow.rowHeight;
  const top = Math.max(startY, view.top);
  const bottom = Math.min(endY, view.bottom);
  for (const [paneIndex, pane] of view.panes.entries()) {
    const part = overlay.children[paneIndex] as HTMLElement;
    let start = Infinity;
    let end = -Infinity;
    for (let i = range.left; i <= range.right; i++) {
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
    part.style.borderLeftWidth = view.boxes[range.left].pane === paneIndex && start >= pane.left ? '2px' : '0';
    part.style.borderRightWidth = view.boxes[range.right].pane === paneIndex && end <= pane.right ? '2px' : '0';
  }
}

function edgeSpeed(point: number, start: number, end: number) {
  const margin = Math.min(24, (end - start) / 2);
  if (point < start + margin) return -Math.min(28, Math.ceil((start + margin - point) / 2));
  if (point > end - margin) return Math.min(28, Math.ceil((point - end + margin) / 2));
  return 0;
}

export function useWorkbookSelection<T>(
  wrapperRef: RefObject<HTMLDivElement | null>,
  gridRef: RefObject<{ api: GridApi<T> } | null>,
) {
  const { tf } = useLocale();
  const overlayRef = useRef<HTMLDivElement>(null);
  const announcementRef = useRef<HTMLSpanElement>(null);
  const selection = useRef<WorkbookSelection | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const frame = useRef<number | null>(null);

  const clear = useCallback(() => {
    const hadSelection = !!selection.current || !!drag.current?.active;
    selection.current = null;
    drag.current = null;
    if (overlayRef.current) overlayRef.current.hidden = true;
    if (announcementRef.current) announcementRef.current.textContent = '';
    return hadSelection;
  }, []);

  function retainAt(columns: readonly ColumnId[], cell: WorkbookPosition) {
    if (!drag.current?.active && selection.current && !workbookContains(columns, selection.current, cell)) clear();
  }

  const refresh = useCallback(function schedule() {
    if (frame.current != null || (!selection.current && !drag.current?.active)) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = null;
      const wrapper = wrapperRef.current;
      const overlay = overlayRef.current;
      const api = gridRef.current?.api;
      if (!wrapper || !overlay || !api || api.isDestroyed() || (!selection.current && !drag.current?.active)) return;
      const view = layout(wrapper, api);
      if (!view) return;
      const active = drag.current;
      if (active?.active) {
        const end = positionAtPoint(api, view, active.point);
        if (end) selection.current = { anchor: active.anchor, end };
        const { left, right } = view.panes[1];
        const { x, y } = active.point;
        // Allow dragging across pinned cells without forcing the center pane to scroll.
        const dx = (x >= left && x < right) || x < view.left || x >= view.right ? edgeSpeed(x, left, right) : 0;
        const dy = edgeSpeed(y, view.top, view.bottom);
        const { scrollLeft, scrollTop } = view.viewport;
        if (dx) view.viewport.scrollLeft += dx;
        if (dy) view.viewport.scrollTop += dy;
        if (scrollLeft !== view.viewport.scrollLeft || scrollTop !== view.viewport.scrollTop) {
          schedule();
        }
      }
      if (selection.current) {
        overlay.hidden = false;
        paint(overlay, api, view, selection.current);
      }
    });
  }, [gridRef, wrapperRef]);

  const announce = useCallback((columns: readonly ColumnId[]) => {
    if (!selection.current || !announcementRef.current) return;
    const range = workbookRange(columns, selection.current);
    if (range) {
      announcementRef.current.textContent = tf(
        '已选中 {rows} 行、{cols} 列',
        'Selected {rows} rows, {cols} columns',
        { rows: range.bottom - range.top + 1, cols: range.right - range.left + 1 },
      );
    }
  }, [tf]);

  function extend(api: GridApi<T>, cell: WorkbookPosition, key: string) {
    const columns = api.getAllDisplayedColumns();
    const end = selection.current?.end ?? cell;
    const columnIndex = columns.findIndex((column) => column.getColId() === end.colId);
    if (columnIndex < 0) return;
    const nextColumn = columnIndex + (key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0);
    const rowIndex = end.rowIndex + (key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0);
    const colId = columns[nextColumn]?.getColId();
    if (!colId || rowIndex < 0 || rowIndex >= api.getDisplayedRowCount()) return;
    selection.current = { anchor: selection.current?.anchor ?? cell, end: { rowIndex, colId } };
    api.ensureIndexVisible(rowIndex);
    api.ensureColumnVisible(colId);
    api.setFocusedCell(rowIndex, colId);
    announce(columns);
    refresh();
  }

  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId || !(event.buttons & 1)) return;
      active.point = { x: event.clientX, y: event.clientY };
      if (!active.active && Math.hypot(active.point.x - active.origin.x, active.point.y - active.origin.y) < 4) return;
      active.active = true;
      suppressClick.current = true;
      refresh();
    };
    const finish = (event: globalThis.PointerEvent) => {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId) return;
      if (active.active && event.type === 'pointerup') {
        const wrapper = wrapperRef.current;
        const api = gridRef.current?.api;
        const view = wrapper && api && !api.isDestroyed() ? layout(wrapper, api) : null;
        const end = api && view && positionAtPoint(api, view, { x: event.clientX, y: event.clientY });
        if (end && api && view) {
          selection.current = { anchor: active.anchor, end };
          announce(view.columns);
          const range = workbookRange(view.columns, selection.current);
          const anchorColId = range ? view.columns[range.left]?.getColId() : undefined;
          if (range && anchorColId) {
            api.setFocusedCell(range.top, anchorColId);
          }
        }
      }
      drag.current = null;
      refresh();
    };
    const cancel = () => { drag.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', cancel);
      if (frame.current != null) {
        window.cancelAnimationFrame(frame.current);
        frame.current = null;
      }
      cancel();
    };
  }, [announce, gridRef, refresh, wrapperRef]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.pointerType !== 'mouse' || !event.currentTarget.contains(event.target as Node)) return;
    suppressClick.current = false;
    clear();
    const api = gridRef.current?.api;
    if (!api || workbookTextEditor(event.target)) return;
    const anchor = workbookPosition(event.currentTarget, api, event.target, event.clientY);
    if (anchor) {
      const point = { x: event.clientX, y: event.clientY };
      drag.current = { pointerId: event.pointerId, anchor, origin: point, point, active: false };
    }
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (!suppressClick.current || !event.detail || !cellAt(event.target)) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  return { overlayRef, announcementRef, selection, clear, refresh, retainAt, extend, onPointerDown, onClick };
}
