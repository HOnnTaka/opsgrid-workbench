import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Copy,
  EyeOff,
  ListFilter,
  Maximize2,
  Pin,
  PinOff,
  Sparkles,
} from 'lucide-react';
import type { Column, Item } from '../types';

export type ContextMenuState =
  | {
      kind: 'cell';
      x: number;
      y: number;
      rowIndex: number;
      colId: string;
      row: Item;
      column?: Column;
      displayText: string;
      rawValue: unknown;
    }
  | {
      kind: 'header';
      x: number;
      y: number;
      colId: string;
      column?: Column;
      displayLabel: string;
    };

interface RawGridContextMenuProps {
  contextMenu: ContextMenuState | null;
  hasMultiCellSelection: boolean;
  pinnedLeftKeySet: ReadonlySet<string>;
  canHideColumn: boolean;
  onClose: () => void;
  onCopySelection: (includeHeaders: boolean) => void;
  onCopyText: (text: string, label: string) => void;
  onOpenDetail: (row: Item) => void;
  onFilterBySpu: (spu: string) => void;
  onFilterEquals: (
    colId: string,
    column: Column | undefined,
    displayText: string,
    rawValue: unknown,
  ) => void;
  onTogglePin: (colId: string) => void;
  onAutoSizeColumn: (colId: string) => void;
  onAutoSizeAllColumns: () => void;
  onSortColumn: (colId: string, direction: 'asc' | 'desc') => void;
  onHideColumn: (colId: string) => void;
}

export function RawGridContextMenu({
  contextMenu,
  hasMultiCellSelection,
  pinnedLeftKeySet,
  canHideColumn,
  onClose,
  onCopySelection,
  onCopyText,
  onOpenDetail,
  onFilterBySpu,
  onFilterEquals,
  onTogglePin,
  onAutoSizeColumn,
  onAutoSizeAllColumns,
  onSortColumn,
  onHideColumn,
}: RawGridContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current) return;
    const el = menuRef.current;
    const inset = 8;
    const maxLeft = Math.max(inset, window.innerWidth - el.offsetWidth - inset);
    const maxTop = Math.max(inset, window.innerHeight - el.offsetHeight - inset);
    el.style.left = `${Math.max(inset, Math.min(contextMenu.x, maxLeft))}px`;
    el.style.top = `${Math.max(inset, Math.min(contextMenu.y, maxTop))}px`;
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus({ preventScroll: true });

    const closeOnPointer = (event: PointerEvent) => {
      if (
        !(event.target instanceof Node) ||
        !menuRef.current?.contains(event.target)
      ) {
        onClose();
      }
    };
    window.addEventListener('pointerdown', closeOnPointer);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', closeOnPointer);
      window.removeEventListener('resize', onClose);
    };
  }, [contextMenu, onClose]);

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    if (items.length === 0) return;

    const currentIndex = items.findIndex(
      (item) => item === document.activeElement,
    );
    let nextIndex = -1;

    if (event.key === 'ArrowDown') {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else if (event.key === 'ArrowUp') {
      nextIndex =
        currentIndex < 0
          ? items.length - 1
          : (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }

    if (nextIndex >= 0) {
      event.preventDefault();
      items[nextIndex]?.focus({ preventScroll: true });
    }
  };

  if (!contextMenu || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="表格快捷操作菜单"
      className="raw-wb-context-menu"
      onKeyDown={handleMenuKeyDown}
    >
      {contextMenu.kind === 'cell' ? (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onCopySelection(false);
            }}
          >
            <Copy size={13} aria-hidden="true" />
            <span>
              {hasMultiCellSelection ? '复制选区 (TSV)' : '复制单元格值'}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onCopySelection(true);
            }}
          >
            <Copy size={13} aria-hidden="true" />
            <span>复制选区（含列头）</span>
          </button>
          {Boolean(contextMenu.row.cells?.skuCode) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const sku = String(contextMenu.row.cells?.skuCode || '');
                onClose();
                onCopyText(sku, `已复制 SKU：${sku}`);
              }}
            >
              <Copy size={13} aria-hidden="true" />
              <span>复制 SKU ({String(contextMenu.row.cells?.skuCode)})</span>
            </button>
          )}
          <div className="raw-wb-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetRow = contextMenu.row;
              onClose();
              onOpenDetail(targetRow);
            }}
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>查看 SKU 决策详情</span>
          </button>
          {Boolean(contextMenu.row.cells?.appSpu) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const spu = String(contextMenu.row.cells?.appSpu || '');
                onClose();
                onFilterBySpu(spu);
              }}
            >
              <ListFilter size={13} aria-hidden="true" />
              <span>仅看此款号 ({String(contextMenu.row.cells?.appSpu)})</span>
            </button>
          )}
          {contextMenu.displayText !== '—' && contextMenu.colId !== 'image' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const { colId, column, displayText, rawValue } = contextMenu;
                onClose();
                onFilterEquals(colId, column, displayText, rawValue);
              }}
            >
              <ListFilter size={13} aria-hidden="true" />
              <span>筛选等于「{contextMenu.displayText}」</span>
            </button>
          )}
          <div className="raw-wb-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              onTogglePin(colId);
            }}
          >
            {pinnedLeftKeySet.has(contextMenu.colId) ? (
              <PinOff size={13} aria-hidden="true" />
            ) : (
              <Pin size={13} aria-hidden="true" />
            )}
            <span>
              {pinnedLeftKeySet.has(contextMenu.colId)
                ? '取消左侧冻结此列'
                : '冻结此列到左侧'}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              onAutoSizeColumn(colId);
            }}
          >
            <Maximize2 size={13} aria-hidden="true" />
            <span>自适应此列宽度</span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              onSortColumn(colId, 'asc');
            }}
          >
            <ArrowUpAZ size={13} aria-hidden="true" />
            <span>按「{contextMenu.displayLabel}」升序</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              onSortColumn(colId, 'desc');
            }}
          >
            <ArrowDownAZ size={13} aria-hidden="true" />
            <span>按「{contextMenu.displayLabel}」降序</span>
          </button>
          <div className="raw-wb-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              onTogglePin(colId);
            }}
          >
            {pinnedLeftKeySet.has(contextMenu.colId) ? (
              <PinOff size={13} aria-hidden="true" />
            ) : (
              <Pin size={13} aria-hidden="true" />
            )}
            <span>
              {pinnedLeftKeySet.has(contextMenu.colId)
                ? '取消冻结'
                : '冻结到左侧'}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              onAutoSizeColumn(colId);
            }}
          >
            <Maximize2 size={13} aria-hidden="true" />
            <span>自动适配此列宽</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onAutoSizeAllColumns();
            }}
          >
            <Maximize2 size={13} aria-hidden="true" />
            <span>自动适配全部列宽</span>
          </button>
          <div className="raw-wb-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            disabled={!canHideColumn}
            onClick={() => {
              const colId = contextMenu.colId;
              onClose();
              if (canHideColumn) onHideColumn(colId);
            }}
          >
            <EyeOff size={13} aria-hidden="true" />
            <span>隐藏此列</span>
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
