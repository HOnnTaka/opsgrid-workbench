import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '@/i18n';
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
import { getAppZoomFactor, getZoomedViewportSize, toZoomedCssPx } from '@/lib/viewport-zoom';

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
  const { t, tf } = useLocale();
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current) return;
    const el = menuRef.current;
    const inset = 8;
    const zoom = getAppZoomFactor();
    const { width: vw, height: vh } = getZoomedViewportSize(zoom);
    const maxLeft = Math.max(inset, vw - el.offsetWidth - inset);
    const maxTop = Math.max(inset, vh - el.offsetHeight - inset);
    el.style.left = `${Math.max(inset, Math.min(toZoomedCssPx(contextMenu.x, zoom), maxLeft))}px`;
    el.style.top = `${Math.max(inset, Math.min(toZoomedCssPx(contextMenu.y, zoom), maxTop))}px`;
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
      aria-label={t('表格快捷操作菜单', 'Grid context menu')}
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
              {hasMultiCellSelection
                ? t('复制选区 (TSV)', 'Copy Selection (TSV)')
                : t('复制单元格值', 'Copy Cell Value')}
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
            <span>{t('复制选区（含列头）', 'Copy Selection with Headers')}</span>
          </button>
          {Boolean(contextMenu.row.cells?.skuCode) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const sku = String(contextMenu.row.cells?.skuCode || '');
                onClose();
                onCopyText(sku, tf('已复制 SKU：{sku}', 'Copied SKU: {sku}', { sku }));
              }}
            >
              <Copy size={13} aria-hidden="true" />
              <span>{tf('复制 SKU ({sku})', 'Copy SKU ({sku})', { sku: String(contextMenu.row.cells?.skuCode) })}</span>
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
            <span>{t('查看 SKU 决策详情', 'View SKU Decision Details')}</span>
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
              <span>{tf('仅看此款号 ({spu})', 'Filter Style ({spu})', { spu: String(contextMenu.row.cells?.appSpu) })}</span>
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
              <span>{tf('筛选等于「{val}」', 'Filter Equals "{val}"', { val: contextMenu.displayText })}</span>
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
                ? t('取消左侧冻结此列', 'Unpin Column')
                : t('冻结此列到左侧', 'Pin Column Left')}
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
            <span>{t('自适应此列宽度', 'Autosize Column')}</span>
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
            <span>{tf('按「{col}」升序', 'Sort "{col}" Asc', { col: contextMenu.displayLabel })}</span>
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
            <span>{tf('按「{col}」降序', 'Sort "{col}" Desc', { col: contextMenu.displayLabel })}</span>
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
                ? t('取消冻结', 'Unpin')
                : t('冻结到左侧', 'Pin Left')}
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
            <span>{t('自动适配此列宽', 'Autosize Column')}</span>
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
            <span>{t('自动适配全部列宽', 'Autosize All Columns')}</span>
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
            <span>{t('隐藏此列', 'Hide Column')}</span>
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
