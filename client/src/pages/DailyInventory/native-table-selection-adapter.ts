import { toast } from 'sonner';
import { tfStatic } from '@/i18n';

import {
  createTableCellRange,
  normalizeTableCellRange,
  serializeSelectedTableCells,
} from './table-range-selection';

type NativeCell = { table: HTMLTableElement; row: number; column: number };

const getCell = (cell: HTMLTableCellElement): NativeCell | undefined => {
  const row = cell.parentElement as HTMLTableRowElement | null;
  const section = row?.parentElement;
  if (!row || !section || section.tagName === 'THEAD') return undefined;
  const table = section.parentElement as HTMLTableElement | null;
  return table
    ? { table, row: row.rowIndex, column: cell.cellIndex }
    : undefined;
};

/** Native-table adapter for the shared range, copy and drag-selection semantics. */
export function initNativeTableSelection() {
  let selecting = false;
  let start: NativeCell | undefined;
  let frame: number | undefined;

  const clear = (table?: HTMLTableElement) => {
    const elements = table
      ? table.querySelectorAll('td')
      : document.querySelectorAll('.selected-cell');
    elements.forEach((element) => element.classList.remove('selected-cell'));
  };

  const onMouseDown = (event: MouseEvent) => {
    const element = event.target as Element;
    const cell = element.closest('td, th') as HTMLTableCellElement | null;
    if (!cell) {
      if (!element.closest('.lt-table, .matrix-table')) clear();
      return;
    }
    if (cell.tagName === 'TH' || event.detail > 1) return;
    const table = cell.closest(
      '.lt-table, .matrix-table',
    ) as HTMLTableElement | null;
    const next = table ? getCell(cell) : undefined;
    if (!table || !next) return;
    selecting = true;
    start = next;
    if (!event.shiftKey) clear(table);
    cell.classList.add('selected-cell');
  };

  const onMouseOver = (event: MouseEvent) => {
    if (!selecting || !start) return;
    const cell = (event.target as Element).closest(
      'td, th',
    ) as HTMLTableCellElement | null;
    if (!cell || cell.tagName === 'TH') return;
    const current = getCell(cell);
    if (!current || current.table !== start.table) return;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      clear(start?.table);
      if (!start) return;
      const range = normalizeTableCellRange(
        createTableCellRange(
          start.row,
          start.column,
          current.row,
          current.column,
        ),
      );
      for (let row = range.minRow; row <= range.maxRow; row += 1) {
        for (
          let column = range.minColumn;
          column <= range.maxColumn;
          column += 1
        ) {
          start.table.rows[row]?.cells[column]?.classList.add('selected-cell');
        }
      }
      frame = undefined;
    });
  };

  const onMouseUp = () => {
    selecting = false;
  };
  const onCopy = (event: ClipboardEvent) => {
    if (event.defaultPrevented) return;
    const textSelection = window.getSelection();
    if (textSelection && !textSelection.isCollapsed && textSelection.toString())
      return;
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.isContentEditable)
    )
      return;
    const selected = [
      ...document.querySelectorAll<HTMLTableCellElement>('.selected-cell'),
    ].flatMap((cell) => {
      const position = getCell(cell);
      return position
        ? [{ row: position.row, column: position.column, text: cell.innerText }]
        : [];
    });
    if (!selected.length) return;
    event.preventDefault();
    event.clipboardData?.setData(
      'text/plain',
      serializeSelectedTableCells(selected),
    );
    toast.success(
      tfStatic(
        '成功复制选定区域 ({count}个单元格)，已整理为表格格式。',
        'Copied selected range ({count} cells) in table format.',
        { count: selected.length },
      ),
    );
  };

  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mouseover', onMouseOver);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('copy', onCopy);
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    document.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mouseover', onMouseOver);
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('copy', onCopy);
  };
}
