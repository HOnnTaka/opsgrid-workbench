export type TableCellRange = {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
};

export type NormalizedTableCellRange = {
  minRow: number;
  maxRow: number;
  minColumn: number;
  maxColumn: number;
};

export const createTableCellRange = (
  startRow: number,
  startColumn: number,
  endRow: number,
  endColumn: number,
): TableCellRange => ({ startRow, startColumn, endRow, endColumn });

export const normalizeTableCellRange = (
  range: TableCellRange,
): NormalizedTableCellRange => ({
  minRow: Math.min(range.startRow, range.endRow),
  maxRow: Math.max(range.startRow, range.endRow),
  minColumn: Math.min(range.startColumn, range.endColumn),
  maxColumn: Math.max(range.startColumn, range.endColumn),
});

export const sameTableCellRange = (
  left: TableCellRange | undefined,
  right: TableCellRange,
): boolean =>
  Boolean(
    left &&
    left.startRow === right.startRow &&
    left.endRow === right.endRow &&
    left.startColumn === right.startColumn &&
    left.endColumn === right.endColumn,
  );

export const tableCellRangeClasses = (
  range: TableCellRange | undefined,
  row: number,
  column: number,
): string => {
  if (!range) return '';
  const normalized = normalizeTableCellRange(range);
  if (
    row < normalized.minRow ||
    row > normalized.maxRow ||
    column < normalized.minColumn ||
    column > normalized.maxColumn
  )
    return '';
  return [
    'raw-cell-range-selected',
    row === normalized.minRow ? 'raw-cell-range-top' : '',
    row === normalized.maxRow ? 'raw-cell-range-bottom' : '',
    column === normalized.minColumn ? 'raw-cell-range-left' : '',
    column === normalized.maxColumn ? 'raw-cell-range-right' : '',
  ]
    .filter(Boolean)
    .join(' ');
};

export const tableAutoScrollSpeed = (
  distance: number,
  {
    min = 4,
    max = 20,
    divisor = 3,
  }: { min?: number; max?: number; divisor?: number } = {},
): number =>
  Math.min(max, Math.max(min, Math.ceil(Math.max(0, distance) / divisor)));

export type SelectedTableCell = { row: number; column: number; text: string };

export const serializeSelectedTableCells = (
  cells: SelectedTableCell[],
): string => {
  const ordered = [...cells].sort((left, right) =>
    left.row !== right.row ? left.row - right.row : left.column - right.column,
  );
  const rows = new Map<number, SelectedTableCell[]>();
  ordered.forEach((cell) =>
    rows.set(cell.row, [...(rows.get(cell.row) || []), cell]),
  );
  return (
    [...rows.values()]
      .map((row) =>
        row.map((cell) => (cell.text === '—' ? '' : cell.text)).join('\t'),
      )
      .join('\n') + (rows.size ? '\n' : '')
  );
};

export const shouldClearTableRangeOnMouseDown = (
  hasAllocationRowCell: boolean,
  isShiftKey: boolean,
): boolean => !hasAllocationRowCell && !isShiftKey;

export const canPerformTableRangeCopy = ({
  range,
  hasTextSelection,
  isInsideInput,
}: {
  range: TableCellRange | undefined;
  hasTextSelection: boolean;
  isInsideInput: boolean;
}): boolean => {
  if (!range) return false;
  if (hasTextSelection) return false;
  if (isInsideInput) return false;
  return true;
};

export const canPerformTableRangePaste = ({
  hasTargetCell,
  range,
  isInsideExternalInput,
}: {
  hasTargetCell: boolean;
  range: TableCellRange | undefined;
  isInsideExternalInput: boolean;
}): boolean => {
  if (isInsideExternalInput) return false;
  return Boolean(hasTargetCell || range);
};
