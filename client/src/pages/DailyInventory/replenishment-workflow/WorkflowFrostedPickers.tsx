import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Check,
  CheckSquare,
  ChevronDown,
  Plus,
  Search,
  Square,
  X,
} from 'lucide-react';
import { formatWorkflowSizeLabel } from '@shared/replenishment-workflow';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { WorkflowCraftBadge, WorkflowSkuThumb } from './WorkflowSharedCells';
import {
  filterSkuPickerCandidates,
  type SkuPickerCandidate,
  type SkuPickerFilterMode,
} from './workflow-image-lookup';
import { formatWorkflowInt } from './workflow-api';

export interface WorkflowFrostedSelectOption {
  value: string;
  label: string;
  hint?: string;
}

export interface WorkflowFrostedSelectProps {
  value: string;
  options: readonly WorkflowFrostedSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  contentClassName?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  align?: 'start' | 'center' | 'end';
  size?: 'inline' | 'field';
}

export const WorkflowFrostedSelect = memo(function WorkflowFrostedSelect({
  value,
  options,
  onChange,
  placeholder = '请选择…',
  disabled = false,
  ariaLabel,
  className,
  contentClassName,
  searchable = false,
  searchPlaceholder = '搜索选项…',
  align = 'start',
  size = 'inline',
}: WorkflowFrostedSelectProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');

  useEffect(() => {
    if (!open) setKeyword('');
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.hint && opt.hint.toLowerCase().includes(q)),
    );
  }, [options, keyword]);

  return (
    <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'rw-frosted-select-trigger',
            size === 'field' && 'is-field',
            className,
          )}
          onClick={(event) => event.stopPropagation()}
        >
          <span
            className={cn(
              'rw-frosted-select-value',
              !selectedOption && 'is-placeholder',
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <ChevronDown
            size={13}
            className={cn('rw-frosted-select-chevron', open && 'is-open')}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        sideOffset={4}
        collisionPadding={12}
        className={cn(
          'frosted-popover rw-frosted-popover rw-frosted-select-popover',
          contentClassName,
        )}
        onClick={(event) => event.stopPropagation()}
      >
        {searchable && (
          <div className="rw-frosted-search-row">
            <Search size={13} className="rw-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="rw-frosted-search-input"
              value={keyword}
              placeholder={searchPlaceholder}
              autoFocus
              onChange={(event) => setKeyword(event.target.value)}
            />
            {keyword && (
              <button
                type="button"
                className="rw-frosted-clear-btn"
                aria-label="清空搜索"
                onClick={() => setKeyword('')}
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}
        <div className="rw-frosted-select-list" role="listbox" aria-label={ariaLabel}>
          {filteredOptions.length === 0 ? (
            <div className="rw-frosted-empty">暂无匹配选项</div>
          ) : (
            filteredOptions.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value === '' ? '__empty__' : opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={cn(
                    'rw-frosted-select-option',
                    isSelected && 'is-selected',
                  )}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span className="rw-frosted-option-main">
                    <span className="rw-frosted-option-label">{opt.label}</span>
                    {opt.hint && (
                      <span className="rw-frosted-option-hint">{opt.hint}</span>
                    )}
                  </span>
                  {isSelected && (
                    <Check
                      size={13}
                      className="rw-frosted-option-check"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});

const SKU_PICKER_ROW_HEIGHT = 56;

interface SkuPickerVirtualListProps {
  items: SkuPickerCandidate[];
  selectedSkus: ReadonlySet<string>;
  onToggleSku: (sku: string) => void;
  onHoverEnter: (
    event: MouseEvent<HTMLElement>,
    src?: string,
    title?: string,
  ) => void;
  onHoverMove: (event: MouseEvent<HTMLElement>) => void;
  onHoverLeave: () => void;
  onPreview: (src: string, title: string) => void;
}

function SkuPickerVirtualList({
  items,
  selectedSkus,
  onToggleSku,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
  onPreview,
}: SkuPickerVirtualListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => SKU_PICKER_ROW_HEIGHT,
    overscan: 6,
    getItemKey: (index) => items[index]?.sku ?? index,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  if (items.length === 0) {
    return (
      <div className="rw-sku-picker-empty">
        未找到匹配的 SKU，请调整关键词或切换筛选标签
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="rw-sku-picker-scroll"
      role="listbox"
      aria-multiselectable="true"
      aria-label="可选二轮调整 SKU 列表"
      onScroll={onHoverLeave}
    >
      <div
        className="rw-sku-picker-virtual-inner"
        style={{ height: `${totalSize}px` }}
      >
        {virtualItems.map((virtualRow) => {
          const item = items[virtualRow.index];
          if (!item) return null;
          const skuUpper = item.sku.toUpperCase();
          const isSelected = selectedSkus.has(skuUpper);
          const sizeLabel = formatWorkflowSizeLabel(item.size);
          const previewTitle = `${skuUpper} · ${item.displaySpu} · ${item.color} · ${sizeLabel}`;

          const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onToggleSku(skuUpper);
            }
          };

          return (
            <div
              key={skuUpper}
              role="option"
              tabIndex={0}
              aria-selected={isSelected}
              className={cn(
                'rw-sku-picker-row',
                isSelected && 'is-selected',
              )}
              style={{
                height: `${SKU_PICKER_ROW_HEIGHT}px`,
                transform: `translateY(${virtualRow.start}px)`,
              }}
              onClick={() => onToggleSku(skuUpper)}
              onKeyDown={handleKeyDown}
            >
              <span className="rw-sku-picker-check" aria-hidden="true">
                {isSelected ? (
                  <CheckSquare size={15} />
                ) : (
                  <Square size={15} />
                )}
              </span>

              <div className="rw-sku-picker-thumb">
                <WorkflowSkuThumb
                  src={item.imageUrl}
                  title={previewTitle}
                  onHoverEnter={onHoverEnter}
                  onHoverMove={onHoverMove}
                  onHoverLeave={onHoverLeave}
                  onPreview={onPreview}
                />
              </div>

              <div className="rw-sku-picker-meta">
                <div className="rw-sku-picker-top">
                  <strong className="font-mono">{skuUpper}</strong>
                  <WorkflowCraftBadge craftType={item.craftType} />
                  {item.fromMolding && (
                    <span className="rw-sku-picker-tag">已配码</span>
                  )}
                  {isSelected && (
                    <span className="rw-sku-picker-tag is-added">已加入</span>
                  )}
                </div>
                <div className="rw-sku-picker-sub">
                  {item.displaySpu} · {item.color || '—'} · {sizeLabel || '—'}
                </div>
              </div>

              <div className="rw-sku-picker-qty">
                <span className="font-mono">
                  {formatWorkflowInt(item.orderQty20)} 双
                </span>
                <small>{item.fromMolding ? '配码产出' : '20取整需求'}</small>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface WorkflowSkuFrostedPickerProps {
  candidates: readonly SkuPickerCandidate[];
  selectedSkus: ReadonlySet<string>;
  onToggleSku: (sku: string) => void;
  disabled?: boolean;
  onHoverEnter: (
    event: MouseEvent<HTMLElement>,
    src?: string,
    title?: string,
  ) => void;
  onHoverMove: (event: MouseEvent<HTMLElement>) => void;
  onHoverLeave: () => void;
  onPreview: (src: string, title: string) => void;
}

export const WorkflowSkuFrostedPicker = memo(function WorkflowSkuFrostedPicker({
  candidates,
  selectedSkus,
  onToggleSku,
  disabled = false,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
  onPreview,
}: WorkflowSkuFrostedPickerProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [filterMode, setFilterMode] = useState<SkuPickerFilterMode>('all');

  useEffect(() => {
    if (!open) {
      onHoverLeave();
    }
  }, [open, onHoverLeave]);

  const matchedCount = useMemo(
    () => candidates.filter((item) => item.fromMolding).length,
    [candidates],
  );

  const selectedInCandidatesCount = useMemo(
    () =>
      candidates.filter((item) => selectedSkus.has(item.sku.toUpperCase()))
        .length,
    [candidates, selectedSkus],
  );

  const filteredItems = useMemo(
    () =>
      filterSkuPickerCandidates(
        candidates,
        keyword,
        filterMode,
        selectedSkus,
      ),
    [candidates, keyword, filterMode, selectedSkus],
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (disabled && next) return;
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-label="选择要二轮调整的 SKU"
          className="rw-picker-trigger"
        >
          <span className="rw-picker-trigger-label">
            <Plus size={13} aria-hidden="true" />
            <span>添加需二轮调整的 SKU…</span>
          </span>
          <span className="rw-picker-trigger-right">
            {selectedSkus.size > 0 && (
              <span className="rw-picker-count-pill font-mono">
                已选 {selectedSkus.size}
              </span>
            )}
            <ChevronDown
              size={13}
              className={cn('rw-frosted-select-chevron', open && 'is-open')}
              aria-hidden="true"
            />
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="frosted-popover rw-frosted-popover rw-sku-picker-popover"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="rw-sku-picker-head">
          <div>
            <strong>快速选择二轮调整 SKU（连选模式）</strong>
            <span>支持 SKU / 款号 / 颜色 / 尺码多词空格搜索</span>
          </div>
          <button
            type="button"
            className="rw-frosted-clear-btn"
            aria-label="关闭 SKU 选择器"
            onClick={() => setOpen(false)}
          >
            <X size={14} />
          </button>
        </div>

        <div className="rw-frosted-search-row rw-sku-picker-search-row">
          <Search size={13} className="rw-search-icon" aria-hidden="true" />
          <input
            type="text"
            className="rw-frosted-search-input"
            value={keyword}
            autoFocus
            placeholder="例如：101 浅紫 37 或 AST-101-17…"
            onChange={(event) => setKeyword(event.target.value)}
          />
          {keyword && (
            <button
              type="button"
              className="rw-frosted-clear-btn"
              aria-label="清空 SKU 搜索"
              onClick={() => setKeyword('')}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="rw-sku-picker-filters" role="group" aria-label="筛选候选 SKU">
          <button
            type="button"
            className={cn('rw-filter-pill', filterMode === 'all' && 'is-active')}
            onClick={() => setFilterMode('all')}
          >
            全部 ({candidates.length})
          </button>
          <button
            type="button"
            className={cn(
              'rw-filter-pill',
              filterMode === 'matched' && 'is-active',
            )}
            onClick={() => setFilterMode('matched')}
          >
            已配码 ({matchedCount})
          </button>
          <button
            type="button"
            className={cn(
              'rw-filter-pill',
              filterMode === 'selected' && 'is-active',
            )}
            onClick={() => setFilterMode('selected')}
          >
            已加入 ({selectedInCandidatesCount})
          </button>
        </div>

        {open && (
          <SkuPickerVirtualList
            items={filteredItems}
            selectedSkus={selectedSkus}
            onToggleSku={onToggleSku}
            onHoverEnter={onHoverEnter}
            onHoverMove={onHoverMove}
            onHoverLeave={onHoverLeave}
            onPreview={onPreview}
          />
        )}

        <div className="rw-sku-picker-footer">
          <span>
            当前匹配 {filteredItems.length} 项 · 点击行即刻增删，悬浮缩略图可看大图
          </span>
          <Button
            type="button"
            size="sm"
            className="rw-primary-btn"
            onClick={() => setOpen(false)}
          >
            完成 ({selectedSkus.size})
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
});
