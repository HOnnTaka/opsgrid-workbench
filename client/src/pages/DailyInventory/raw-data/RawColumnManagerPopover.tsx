import { useMemo, useState } from 'react';
import { Columns3, Pin, PinOff, RotateCcw, Search, X } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import type { Column } from '../types';
import {
  getRawColumnDisplayLabel,
  getRawColumnFullLabel,
  resolveRawColumnGroup,
  type FieldScope,
  type RawGroupTone,
} from './raw-data-schema';

interface RawColumnManagerPopoverProps {
  scope: FieldScope;
  availableColumns: readonly Column[];
  visibleKeySet: ReadonlySet<string>;
  pinnedLeftKeySet: ReadonlySet<string>;
  columnWidths: Readonly<Record<string, number>>;
  estimatedWidths: Readonly<Record<string, number>>;
  onToggleColumn: (key: string) => void;
  onToggleGroup: (keys: readonly string[], showAll: boolean) => void;
  onTogglePin: (key: string) => void;
  onSelectAll: () => void;
  onResetDefaultColumns: () => void;
  onClearNonPinned: () => void;
}

export function RawColumnManagerPopover({
  scope,
  availableColumns,
  visibleKeySet,
  pinnedLeftKeySet,
  columnWidths,
  estimatedWidths,
  onToggleColumn,
  onToggleGroup,
  onTogglePin,
  onSelectAll,
  onResetDefaultColumns,
  onClearNonPinned,
}: RawColumnManagerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');

  const groups = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    const map = new Map<
      string,
      { id: string; label: string; tone: RawGroupTone; columns: Column[] }
    >();

    for (const column of availableColumns) {
      const group = resolveRawColumnGroup(column);
      const displayLabel = getRawColumnDisplayLabel(column, scope);
      const fullLabel = getRawColumnFullLabel(column);
      if (query) {
        const hit =
          displayLabel.toLowerCase().includes(query) ||
          fullLabel.toLowerCase().includes(query) ||
          column.key.toLowerCase().includes(query) ||
          group.label.toLowerCase().includes(query);
        if (!hit) continue;
      }

      const existing = map.get(group.id);
      if (existing) {
        existing.columns.push(column);
      } else {
        map.set(group.id, { ...group, columns: [column] });
      }
    }
    return [...map.values()];
  }, [availableColumns, keyword, scope]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="raw-wb-action-btn"
          aria-label="管理显示字段与冻结列"
          title="显示/隐藏字段、调整左侧冻结列"
        >
          <Columns3 size={14} aria-hidden="true" />
          <span>字段</span>
          <span className="raw-wb-count-pill">
            {visibleKeySet.size}/{availableColumns.length}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="raw-wb-popover raw-wb-columns-popover frosted-popover p-0"
      >
        <div className="raw-wb-popover-head">
          <div className="raw-wb-popover-title">
            <strong>字段与冻结列</strong>
            <span>
              已显 {visibleKeySet.size} · 已冻结 {pinnedLeftKeySet.size}
            </span>
          </div>
          <div className="raw-wb-popover-quick-actions">
            <button
              type="button"
              className="raw-wb-link-btn"
              onClick={onSelectAll}
            >
              全选
            </button>
            <button
              type="button"
              className="raw-wb-link-btn"
              onClick={onResetDefaultColumns}
              title="恢复当前切面默认字段"
            >
              <RotateCcw size={11} aria-hidden="true" />
              切面默认
            </button>
            <button
              type="button"
              className="raw-wb-link-btn"
              onClick={onClearNonPinned}
            >
              仅留冻结列
            </button>
          </div>
        </div>

        <div className="raw-wb-popover-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="text"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索中文列名、英文 Key 或分组…"
            aria-label="搜索字段"
          />
          {keyword && (
            <button
              type="button"
              className="raw-wb-clear-btn"
              onClick={() => setKeyword('')}
              aria-label="清空字段搜索"
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="raw-wb-columns-scroll">
          {groups.length === 0 ? (
            <div className="raw-wb-empty-note">未匹配到任何字段</div>
          ) : (
            groups.map((group) => {
              const groupKeys = group.columns.map((col) => col.key);
              const visibleInGroup = groupKeys.filter((key) =>
                visibleKeySet.has(key),
              ).length;
              const allVisible = visibleInGroup === groupKeys.length;
              return (
                <section
                  key={group.id}
                  className="raw-wb-col-group"
                  aria-label={group.label}
                >
                  <header className="raw-wb-col-group-head">
                    <div className="raw-wb-col-group-name">
                      <span
                        className={`raw-wb-group-dot raw-wb-group-dot--${group.tone}`}
                        aria-hidden="true"
                      />
                      <strong>{group.label}</strong>
                      <small>
                        {visibleInGroup}/{group.columns.length}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="raw-wb-link-btn"
                      onClick={() => onToggleGroup(groupKeys, !allVisible)}
                    >
                      {allVisible ? '全隐' : '全选'}
                    </button>
                  </header>
                  <div className="raw-wb-col-items">
                    {group.columns.map((column) => {
                      const isVisible = visibleKeySet.has(column.key);
                      const isPinned = pinnedLeftKeySet.has(column.key);
                      const displayLabel = getRawColumnDisplayLabel(
                        column,
                        scope,
                      );
                      const fullLabel = getRawColumnFullLabel(column);
                      const widthPx =
                        columnWidths[column.key] ??
                        estimatedWidths[column.key] ??
                        96;

                      return (
                        <div key={column.key} className="raw-wb-col-item">
                          <label
                            className="raw-wb-col-check"
                            title={`${fullLabel} (${column.key})`}
                          >
                            <input
                              type="checkbox"
                              checked={isVisible}
                              onChange={() => onToggleColumn(column.key)}
                            />
                            <span className="raw-wb-col-label">
                              {displayLabel}
                            </span>
                          </label>
                          <span className="raw-wb-col-width">{widthPx}px</span>
                          <button
                            type="button"
                            className="raw-wb-pin-btn"
                            aria-pressed={isPinned}
                            aria-label={
                              isPinned
                                ? `取消冻结 ${displayLabel}`
                                : `冻结 ${displayLabel} 到左侧`
                            }
                            title={isPinned ? '取消左侧冻结' : '冻结到左侧'}
                            onClick={() => onTogglePin(column.key)}
                          >
                            {isPinned ? (
                              <Pin size={12} aria-hidden="true" />
                            ) : (
                              <PinOff size={12} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
