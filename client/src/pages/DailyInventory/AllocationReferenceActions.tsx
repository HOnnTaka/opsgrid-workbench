import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { tStatic, tfStatic, useLocale } from '@/i18n';
import {
  createTableCellRange,
  normalizeTableCellRange,
  shouldClearTableRangeOnMouseDown,
  canPerformTableRangeCopy,
  canPerformTableRangePaste,
  type TableCellRange,
} from './table-range-selection';

export function AllocationReferenceActions(props: {
  ratio7d?: number;
  ratio30d?: number;
  ratio90d?: number;
  disabled?: boolean;
  onApply?: (ratio: number) => void;
  cellProps?: (column: number) => React.HTMLAttributes<HTMLSpanElement>;
}) {
  const { ratio7d, ratio30d, ratio90d, cellProps } = props;
  const { tf } = useLocale();
  const periods = [
    { label: '7d', ratio: ratio7d },
    { label: '30d', ratio: ratio30d },
    { label: '90d', ratio: ratio90d },
  ];

  return (
    <span className="grid grid-cols-3 items-center w-full min-w-[132px] gap-1 whitespace-nowrap tabular-nums font-mono text-[10.5px]">
      {periods.map(({ label, ratio }, index) => (
        <span
          key={label}
          {...cellProps?.(index)}
          className={`block text-right truncate px-0.5 py-0.5 rounded-sm select-text ${cellProps?.(index)?.className || ''}`}
          title={
            ratio !== undefined
              ? tf('{label}销量参考比例: {pct}%', '{label} sales ref ratio: {pct}%', { label, pct: (ratio * 100).toFixed(2) })
              : tf('{label}: 无参考', '{label}: No ref', { label })
          }
        >
          {ratio !== undefined ? (
            <span className="text-primary/90 font-medium">
              {(ratio * 100).toFixed(1)}%
            </span>
          ) : (
            <span className="text-muted-foreground/60">-</span>
          )}
        </span>
      ))}
    </span>
  );
}

export function useAllocationTableSelection({ rowKeys, values, onPaste }: {
  rowKeys: string[];
  values: (row: number, column: number) => string;
  onPaste: (text: string, row: number, column: number, count: number) => void;
}) {
  const [range, setRange] = useState<TableCellRange>();
  const dragging = useRef(false);
  const didDrag = useRef(false);
  const dragOrigin = useRef<{ row: number; column: number } | undefined>(undefined);
  const rowIdentity = JSON.stringify(rowKeys);
  useEffect(() => { setRange(undefined); dragging.current = false; }, [rowIdentity]);
  useEffect(() => {
    const handleMouseUp = () => { dragging.current = false; };
    const handleGlobalMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const hasAllocationRow = Boolean(target?.closest('[data-allocation-row]'));
      if (shouldClearTableRangeOnMouseDown(hasAllocationRow, event.shiftKey)) {
        setRange(undefined);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setRange(undefined);
      }
    };
    window.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('mousedown', handleGlobalMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('mousedown', handleGlobalMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
  const cellProps = (row: number, column: number): React.HTMLAttributes<HTMLElement> & { 'data-allocation-row': number; 'data-allocation-column': number } => {
    const normalized = range ? normalizeTableCellRange(range) : undefined;
    const selected = normalized && row >= normalized.minRow && row <= normalized.maxRow && column >= normalized.minColumn && column <= normalized.maxColumn;
    return {
      'data-allocation-row': row,
      'data-allocation-column': column,
      className: selected ? 'bg-primary/15 ring-1 ring-inset ring-primary/50' : '',
      onMouseDown: (event) => {
        if (event.button !== 0) return;
        const interactive = (event.target as HTMLElement).closest('input');
        if (interactive && !event.shiftKey) {
          setRange(createTableCellRange(row, column, row, column));
          return;
        }
        event.preventDefault();
        event.currentTarget.closest<HTMLElement>('[data-allocation-grid]')?.focus();
        dragging.current = true;
        didDrag.current = false;
        dragOrigin.current = { row, column };
        setRange((prev) => event.shiftKey && prev
          ? { ...prev, endRow: row, endColumn: column }
          : createTableCellRange(row, column, row, column));
      },
      onMouseEnter: () => {
        if (dragging.current) {
          if (dragOrigin.current?.row !== row || dragOrigin.current?.column !== column) didDrag.current = true;
          setRange((prev) => prev ? { ...prev, endRow: row, endColumn: column } : prev);
        }
      },
    };
  };
  return {
    cellProps,
    gridProps: {
      'data-allocation-grid': true,
      tabIndex: 0,
      onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
        if (didDrag.current || event.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
        }
        didDrag.current = false;
      },
      onCopy: (event: React.ClipboardEvent<HTMLElement>) => {
        const textSelection = window.getSelection();
        const hasTextSelection = Boolean(
          textSelection && !textSelection.isCollapsed && textSelection.toString().length > 0,
        );
        const target = event.target as HTMLElement | null;
        const active = document.activeElement as HTMLElement | null;
        const isInsideInput = Boolean(
          target?.closest('input, textarea') ||
          (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)),
        );
        if (!canPerformTableRangeCopy({ range, hasTextSelection, isInsideInput })) return;
        const bounds = normalizeTableCellRange(range!);
        const lines: string[] = [];
        for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
          const cells: string[] = [];
          for (let column = bounds.minColumn; column <= bounds.maxColumn; column += 1) cells.push(values(row, column));
          lines.push(cells.join('\t'));
        }
        if (lines.length === 0) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', lines.join('\n'));
        toast.success(tfStatic('已复制 {count} 行比例', 'Copied {count} ratio row(s)', { count: lines.length }));
      },
      onPasteCapture: (event: React.ClipboardEvent<HTMLElement>) => {
        const target = event.target as HTMLElement | null;
        const active = document.activeElement as HTMLElement | null;
        const cell = target?.closest<HTMLElement>('[data-allocation-row]');
        const isInsideExternalInput = Boolean(
          !cell && (target?.closest('input, textarea') || (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'))),
        );
        if (!canPerformTableRangePaste({ hasTargetCell: Boolean(cell), range, isInsideExternalInput })) return;
        const bounds = range ? normalizeTableCellRange(range) : undefined;
        const row = cell ? Number(cell.dataset.allocationRow) : bounds?.minRow;
        const column = cell ? Number(cell.dataset.allocationColumn) : bounds?.minColumn;
        if (row === undefined || column === undefined || Number.isNaN(row) || Number.isNaN(column)) return;
        event.preventDefault();
        if (bounds && bounds.minColumn !== bounds.maxColumn) {
          toast.error(tStatic('请选择单列颜色比例作为粘贴目标', 'Please select a single color-ratio column to paste into'));
          return;
        }
        try {
          onPaste(event.clipboardData.getData('text/plain'), row, column, bounds ? bounds.maxRow - bounds.minRow + 1 : 1);
        } catch (error) { toast.error((error as Error).message); }
      },
    },
  };
}
