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
import { useLocale } from '@/i18n';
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
  placeholder,
  disabled = false,
  ariaLabel,
  className,
  contentClassName,
  searchable = false,
  searchPlaceholder,
  align = 'start',
  size = 'inline',
}: WorkflowFrostedSelectProps) {
  const { t } = useLocale();
  const resolvedPlaceholder = placeholder ?? t('请选择…', 'Select...');
  const resolvedSearchPlaceholder = searchPlaceholder ?? t('搜索选项…', 'Search options...');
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
            {selectedOption ? selectedOption.label : resolvedPlaceholder}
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
              placeholder={resolvedSearchPlaceholder}
              autoFocus
              onChange={(event) => setKeyword(event.target.value)}
            />
            {keyword && (
              <button
                type="button"
                className="rw-frosted-clear-btn"
                aria-label={t('清空搜索', 'Clear search')}
                onClick={() => setKeyword('')}
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}
        <div className="rw-frosted-select-list" role="listbox" aria-label={ariaLabel}>
          {filteredOptions.length === 0 ? (
            <div className="rw-frosted-empty">{t('暂无匹配选项', 'No matching options')}</div>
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
  const { locale, t, tf, td } = useLocale();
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
        {t('未找到匹配的 SKU，请调整关键词或切换筛选标签', 'No matching SKUs found. Try different keywords or filters.')}
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="rw-sku-picker-scroll"
      role="listbox"
      aria-multiselectable="true"
      aria-label={t('可选二轮调整 SKU 列表', 'Selectable SKUs for Round-2 adjustment')}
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
          const colorLabel = item.color ? td(item.color) : '';
          const previewTitle = `${skuUpper} · ${item.displaySpu} · ${colorLabel} · ${sizeLabel}`;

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
                    <span className="rw-sku-picker-tag">{t('已配码', 'Molded')}</span>
                  )}
                  {isSelected && (
                    <span className="rw-sku-picker-tag is-added">{t('已加入', 'Added')}</span>
                  )}
                </div>
                <div className="rw-sku-picker-sub">
                  {item.displaySpu} · {colorLabel || '—'} · {sizeLabel || '—'}
                </div>
              </div>

              <div className="rw-sku-picker-qty">
                <span className="font-mono">
                  {tf('{qty} 双', '{qty} prs', {
                    qty: formatWorkflowInt(item.orderQty20, locale),
                  })}
                </span>
                <small>
                  {item.fromMolding
                    ? t('配码产出', 'Molded Output')
                    : t('20取整需求', 'Round-20 Demand')}
                </small>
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
  const { t, tf } = useLocale();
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
          aria-label={t('选择要二轮调整的 SKU', 'Select SKUs for Round-2 adjustment')}
          className="rw-picker-trigger"
        >
          <span className="rw-picker-trigger-label">
            <Plus size={13} aria-hidden="true" />
            <span>{t('添加需二轮调整的 SKU…', 'Add SKUs for Round-2...')}</span>
          </span>
          <span className="rw-picker-trigger-right">
            {selectedSkus.size > 0 && (
              <span className="rw-picker-count-pill font-mono">
                {tf('已选 {count}', '{count} selected', { count: selectedSkus.size })}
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
            <strong>{t('快速选择二轮调整 SKU（连选模式）', 'Quick-Select Round-2 SKUs (Multi-select)')}</strong>
            <span>{t('支持 SKU / 款号 / 颜色 / 尺码多词空格搜索', 'Multi-token search by SKU / Style / Color / Size')}</span>
          </div>
          <button
            type="button"
            className="rw-frosted-clear-btn"
            aria-label={t('关闭 SKU 选择器', 'Close SKU picker')}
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
            placeholder={t('例如：101 浅紫 37 或 AST-101-17…', 'e.g. 101 Black 37 or AST-101-17...')}
            onChange={(event) => setKeyword(event.target.value)}
          />
          {keyword && (
            <button
              type="button"
              className="rw-frosted-clear-btn"
              aria-label={t('清空 SKU 搜索', 'Clear SKU search')}
              onClick={() => setKeyword('')}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div
          className="rw-sku-picker-filters"
          role="group"
          aria-label={t('筛选候选 SKU', 'Filter candidate SKUs')}
        >
          <button
            type="button"
            className={cn('rw-filter-pill', filterMode === 'all' && 'is-active')}
            onClick={() => setFilterMode('all')}
          >
            {tf('全部 ({count})', 'All ({count})', { count: candidates.length })}
          </button>
          <button
            type="button"
            className={cn(
              'rw-filter-pill',
              filterMode === 'matched' && 'is-active',
            )}
            onClick={() => setFilterMode('matched')}
          >
            {tf('已配码 ({count})', 'Molded ({count})', { count: matchedCount })}
          </button>
          <button
            type="button"
            className={cn(
              'rw-filter-pill',
              filterMode === 'selected' && 'is-active',
            )}
            onClick={() => setFilterMode('selected')}
          >
            {tf('已加入 ({count})', 'Added ({count})', { count: selectedInCandidatesCount })}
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
            {tf(
              '当前匹配 {count} 项 · 点击行即刻增删，悬浮缩略图可看大图',
              '{count} matches · Click to toggle, hover thumb to preview',
              { count: filteredItems.length },
            )}
          </span>
          <Button
            type="button"
            size="sm"
            className="rw-primary-btn"
            onClick={() => setOpen(false)}
          >
            {tf('完成 ({count})', 'Done ({count})', { count: selectedSkus.size })}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
});
