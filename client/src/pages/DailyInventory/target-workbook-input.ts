import type { TargetMatrixItem } from './target-monthly-service';
import { workbookClipboardRows } from './workbook-clipboard';

export function parseTargetQuantity(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim();
  if (!text) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return undefined;
  const number = Number(text.replace(/,/g, ''));
  return Number.isFinite(number) && number <= Number.MAX_SAFE_INTEGER ? number : undefined;
}

export type TargetClipboardSelectionShape = {
  rows: number;
  cols: number;
};

export function clipboardColumnCount(text: string): number {
  return Math.max(0, ...workbookClipboardRows(text).map((cells) => cells.length));
}

export function parseTargetClipboard(
  text: string,
  {
    rowAt,
    monthAt,
    targetMonthAt,
    selectionShape,
    skipReadOnlyColumns = false,
    sourceColumns,
  }: {
    rowAt: (offset: number) => TargetMatrixItem | undefined;
    monthAt: (offset: number) => string | null;
    targetMonthAt?: (targetOffset: number) => string | null;
    selectionShape?: TargetClipboardSelectionShape;
    skipReadOnlyColumns?: boolean;
    sourceColumns?: string;
  },
) {
  const parsedRows = workbookClipboardRows(text);
  if (!parsedRows.length) return [];
  if (sourceColumns && parsedRows.some((cells) => cells.length !== sourceColumns.length)) return null;

  const srcRows = parsedRows.length;
  const srcCols = Math.max(1, ...parsedRows.map((cells) => cells.length));
  const hasMultiSelection =
    Boolean(selectionShape) &&
    ((selectionShape?.rows ?? 0) > 1 || (selectionShape?.cols ?? 0) > 1);

  let targetRows = srcRows;
  let targetCols = srcCols;
  if (hasMultiSelection && selectionShape) {
    if (srcRows === 1 && srcCols === 1) {
      targetRows = Math.max(1, selectionShape.rows);
      targetCols = Math.max(1, selectionShape.cols);
    } else if (srcRows === 1) {
      targetRows = Math.max(1, selectionShape.rows);
    } else if (srcCols === 1) {
      targetCols = Math.max(1, selectionShape.cols);
    }
  }

  const resolveMonth = (colOffset: number) =>
    skipReadOnlyColumns && targetMonthAt ? targetMonthAt(colOffset) : monthAt(colOffset);

  const updates: { row: TargetMatrixItem; month: string; value: number | null }[] = [];
  for (let rowOffset = 0; rowOffset < targetRows; rowOffset++) {
    const row = rowAt(rowOffset);
    if (!row) break;
    const sourceRow = parsedRows[rowOffset % srcRows] ?? [''];
    for (let colOffset = 0; colOffset < targetCols; colOffset++) {
      const month = resolveMonth(colOffset);
      if (!month) continue;
      const sourceOffset = colOffset % sourceRow.length;
      if (sourceColumns && sourceColumns[sourceOffset] !== '1') continue;
      const cell = sourceRow[sourceOffset] ?? '';
      const value = parseTargetQuantity(cell);
      if (value === undefined) return null;
      updates.push({ row, month, value });
    }
  }
  return updates;
}
