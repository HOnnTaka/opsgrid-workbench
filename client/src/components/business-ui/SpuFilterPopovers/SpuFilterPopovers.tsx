import React, { memo, useState, useMemo, useCallback, useEffect } from 'react';
import {
  ChevronDown,
  Search,
  Filter,
  Calendar,
  Layers,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  Target,
  Globe2,
  Check,
  X,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@client/src/components/ui/popover';
import { Checkbox } from '@client/src/components/ui/checkbox';
import {
  type GenderFilterPopoverProps,
  type LeafCategoryFilterPopoverProps,
  type PmcFilterPopoverProps,
  type YearFilterPopoverProps,
  type TargetStatusFilterPopoverProps,
  type SortFilterPopoverProps,
  type SortOrder,
  type PositionFilterPopoverProps,
  type MoreFilterPopoverProps,
  type StatusOptionItem,
  type CountryOptionItem,
  type CountryFilterPopoverProps,
  type AllocationStatusFilterPopoverProps,
  type SimpleSelectFilterPopoverProps,
  type StatusFilterPopoverProps,
  DEFAULT_SPU_SORT_KEY,
  SPU_DEFAULT_SORT_STORAGE_KEY,
} from './types';
import './spu-filter-popovers.css';

// ==========================================
// 1. 性别筛选 Popover (男女童其他)
// ==========================================
export const GenderFilterPopover = memo<GenderFilterPopoverProps>(function GenderFilterPopover({
  selectedGender,
  selectedGenders = [],
  genderStats,
  onSelect,
  onChange,
  className = '',
}) {
  const [open, setOpen] = useState(false);

  const activeGenders = useMemo(() => {
    if (selectedGenders && selectedGenders.length > 0) {
      return selectedGenders.filter((g) => g !== 'all');
    }
    if (selectedGender && selectedGender !== 'all') {
      return [selectedGender];
    }
    return [];
  }, [selectedGenders, selectedGender]);

  const triggerValue = useMemo(() => {
    if (activeGenders.length === 0) return '全部';
    if (activeGenders.length === 1) return activeGenders[0];
    if (activeGenders.length === 2) return activeGenders.join('、');
    return `已选 (${activeGenders.length})`;
  }, [activeGenders]);

  const allOption = genderStats.find((g) => g.gender === 'all') || genderStats[0];
  const singleOption = activeGenders.length === 1 ? genderStats.find((g) => g.gender === activeGenders[0]) : null;
  const triggerCount = activeGenders.length === 0 ? allOption?.count : (singleOption ? singleOption.count : null);

  const toggleGender = (gender: string) => {
    const next = activeGenders.includes(gender)
      ? activeGenders.filter((g) => g !== gender)
      : [...activeGenders, gender];
    onChange?.(next);
    onSelect?.(next.length === 1 ? next[0] : (next.length === 0 ? 'all' : next.join(',')));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${activeGenders.length > 0 ? 'active' : ''} ${className}`}
          aria-label="性别筛选"
        >
          <span className="trigger-label">性别:</span>
          <span className="trigger-value">{triggerValue}</span>
          {triggerCount !== null && triggerCount !== undefined && (
            <span className="trigger-count font-mono">({triggerCount})</span>
          )}
          {activeGenders.length > 1 && (
            <span className="trigger-badge font-mono">{activeGenders.length}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content gender-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">性别分类</span>
          {activeGenders.length > 0 && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={() => {
                onChange?.([]);
                onSelect?.('all');
              }}
            >
              重置
            </button>
          )}
        </div>
        <div className="spu-status-option-list">
          {genderStats.map((item) => {
            if (item.gender === 'all') {
              const isAll = activeGenders.length === 0;
              return (
                <div
                  key={item.gender}
                  role="button"
                  tabIndex={0}
                  className={`spu-status-option-item ${isAll ? 'selected' : ''}`}
                  onClick={() => {
                    onChange?.([]);
                    onSelect?.('all');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChange?.([]);
                      onSelect?.('all');
                    }
                  }}
                >
                  <div className="status-item-left">
                    <span className="status-indicator-dot" />
                    <span className="status-item-label">{item.label}</span>
                  </div>
                  <span className="status-item-badge font-mono">{item.count}</span>
                </div>
              );
            }
            const isChecked = activeGenders.includes(item.gender);
            return (
              <div
                key={item.gender}
                role="button"
                tabIndex={0}
                className={`spu-status-option-item ${isChecked ? 'selected' : ''}`}
                onClick={() => toggleGender(item.gender)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleGender(item.gender);
                  }
                }}
              >
                <div className="status-item-left">
                  <Checkbox
                    checked={isChecked}
                    className="mr-1 h-3.5 w-3.5 pointer-events-none"
                    tabIndex={-1}
                  />
                  <span className="status-indicator-dot" />
                  <span className="status-item-label">{item.label}</span>
                </div>
                <span className="status-item-badge font-mono">{item.count}</span>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
GenderFilterPopover.displayName = 'GenderFilterPopover';

// ==========================================
// 2. 末尾品类多选 Popover (第三级叶子品类)
// ==========================================
export const LeafCategoryFilterPopover = memo<LeafCategoryFilterPopoverProps>(function LeafCategoryFilterPopover({
  selectedCategories,
  categoryStats,
  totalCount,
  onChange,
  title = '品类筛选',
  searchPlaceholder = '搜索末尾品类...',
  className = '',
}) {
  const [search, setSearch] = useState('');

  const filteredList = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return categoryStats;
    return categoryStats.filter((c) => c.category.toLowerCase().includes(s));
  }, [categoryStats, search]);

  const allSelected =
    categoryStats.length > 0 &&
    selectedCategories.length === categoryStats.length;

  const toggleCategory = (cat: string) => {
    if (selectedCategories.includes(cat)) {
      onChange(selectedCategories.filter((c) => c !== cat));
    } else {
      onChange([...selectedCategories, cat]);
    }
  };

  const handleSelectAll = () => {
    if (allSelected) {
      onChange([]);
    } else {
      onChange(categoryStats.map((c) => c.category));
    }
  };

  const triggerLabel = useMemo(() => {
    if (selectedCategories.length === 0) {
      return '全部';
    }
    if (selectedCategories.length === 1) {
      return selectedCategories[0];
    }
    return `已选 (${selectedCategories.length})`;
  }, [selectedCategories]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${selectedCategories.length > 0 ? 'active' : ''} ${className}`}
          aria-label="品类筛选"
        >
          <span className="trigger-label">品类:</span>
          <span className="trigger-value">{triggerLabel}</span>
          {selectedCategories.length === 0 && (
            <span className="trigger-count font-mono">({totalCount})</span>
          )}
          {selectedCategories.length > 1 && (
            <span className="trigger-badge font-mono">{selectedCategories.length}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content category-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">
            {title} ({selectedCategories.length}/{categoryStats.length})
          </span>
          <div className="popover-header-actions">
            <button
              type="button"
              className="popover-action-btn"
              onClick={handleSelectAll}
            >
              {allSelected ? '取消全选' : '全选'}
            </button>
            {selectedCategories.length > 0 && !allSelected && (
              <button
                type="button"
                className="popover-reset-link"
                onClick={() => onChange([])}
              >
                清空
              </button>
            )}
          </div>
        </div>

        {/* 搜索框 */}
        <div className="spu-popover-search">
          <Search size={12} className="search-icon" />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="clear-icon-btn"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => setSearch('')}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={11} />
            </button>
          )}
        </div>

        {/* 列表 */}
        <div className="spu-checkbox-scroll-list">
          {filteredList.length === 0 ? (
            <div className="spu-popover-empty">无匹配品类</div>
          ) : (
            filteredList.map((item) => {
              const isChecked = selectedCategories.includes(item.category);
              return (
                <div
                  key={item.category}
                  className={`spu-checkbox-item ${isChecked ? 'checked' : ''}`}
                  onClick={() => toggleCategory(item.category)}
                >
                  <Checkbox
                    checked={isChecked}
                    onCheckedChange={() => toggleCategory(item.category)}
                  />
                  <span className="checkbox-item-label">{item.category}</span>
                  <span className="checkbox-item-count font-mono">{item.count}</span>
                </div>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});
LeafCategoryFilterPopover.displayName = 'LeafCategoryFilterPopover';

// ==========================================
// 3. 工艺 (PMC分类) Popover
// ==========================================
export const PmcFilterPopover = memo<PmcFilterPopoverProps>(function PmcFilterPopover({
  selectedPmcCategories,
  pmcCategories,
  onPmcChange,
  title = '工艺 (冷粘/注塑)',
  className = '',
}) {
  const togglePmc = (type: string) => {
    if (selectedPmcCategories.includes(type)) {
      onPmcChange(selectedPmcCategories.filter((t) => t !== type));
    } else {
      onPmcChange([...selectedPmcCategories, type]);
    }
  };

  const triggerLabel = useMemo(() => {
    if (selectedPmcCategories.length === 0) return '全部';
    if (selectedPmcCategories.length === 1) return selectedPmcCategories[0];
    return `已选 (${selectedPmcCategories.length})`;
  }, [selectedPmcCategories]);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${selectedPmcCategories.length > 0 ? 'active' : ''} ${className}`}
          aria-label="工艺筛选"
        >
          <SlidersHorizontal size={12} className="trigger-icon" />
          <span className="trigger-label">工艺:</span>
          <span className="trigger-value">{triggerLabel}</span>
          {selectedPmcCategories.length > 1 && (
            <span className="trigger-badge font-mono">{selectedPmcCategories.length}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content more-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">{title}</span>
          {selectedPmcCategories.length > 0 && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={() => onPmcChange([])}
            >
              清空
            </button>
          )}
        </div>
        <div className="spu-pmc-chip-list">
          {pmcCategories.map((type) => {
            const isChecked = selectedPmcCategories.includes(type);
            return (
              <button
                key={type}
                type="button"
                className={`pmc-chip ${isChecked ? 'active' : ''}`}
                onClick={() => togglePmc(type)}
              >
                {type}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
PmcFilterPopover.displayName = 'PmcFilterPopover';

// ==========================================
// 4. 年份选择 Popover (2025/2026/2027/2028)
// ==========================================
export const YearFilterPopover = memo<YearFilterPopoverProps>(function YearFilterPopover({
  selectedYear,
  availableYears,
  onSelect,
  className = '',
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${className}`}
          aria-label="年份规划切换"
        >
          <Calendar size={12} className="trigger-icon" />
          <span className="trigger-label">年份:</span>
          <span className="trigger-value font-mono">{selectedYear}年</span>
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content gender-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">目标规划年份</span>
        </div>
        <div className="spu-status-option-list">
          {availableYears.map((y) => {
            const isSelected = selectedYear === y;
            return (
              <button
                key={y}
                type="button"
                className={`spu-status-option-item ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  onSelect(y);
                  setOpen(false);
                }}
              >
                <div className="status-item-left">
                  <span className="status-indicator-dot" />
                  <span className="status-item-label font-mono">
                    {y} 年{y === 2026 ? ' (当前当期)' : ''}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
YearFilterPopover.displayName = 'YearFilterPopover';

// ==========================================
// 5. 目标配置状态 Popover
// ==========================================
export const TargetStatusFilterPopover = memo<TargetStatusFilterPopoverProps>(function TargetStatusFilterPopover({
  selectedStatus,
  onSelect,
  statusCounts,
  className = '',
}) {
  const [open, setOpen] = useState(false);

  const options = [
    { key: 'all', label: '全部款式', shortLabel: '全部' },
    { key: 'has_target', label: '仅看已配目标款', shortLabel: '已配目标' },
    { key: 'no_target', label: '仅看未配目标款', shortLabel: '未配目标' },
    { key: 'has_draft', label: '仅看待保存草稿', shortLabel: '待保存' },
  ];

  const current = options.find((o) => o.key === selectedStatus) || options[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${selectedStatus !== 'all' ? 'active' : ''} ${className}`}
          aria-label="目标配置状态筛选"
        >
          <Filter size={12} className="trigger-icon" />
          <span className="trigger-label">状态:</span>
          <span className="trigger-value">{current.shortLabel}</span>
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content status-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">目标配置状态</span>
          {selectedStatus !== 'all' && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={() => {
                onSelect('all');
                setOpen(false);
              }}
            >
              重置
            </button>
          )}
        </div>
        <div className="spu-status-option-list">
          {options.map((opt) => {
            const isSelected = selectedStatus === opt.key;
            const count = statusCounts
              ? statusCounts[
                  opt.key as keyof NonNullable<
                    TargetStatusFilterPopoverProps['statusCounts']
                  >
                ]
              : undefined;
            return (
              <button
                key={opt.key}
                type="button"
                className={`spu-status-option-item ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  onSelect(opt.key);
                  setOpen(false);
                }}
              >
                <div className="status-item-left">
                  <span className="status-indicator-dot" />
                  <span className="status-item-label">{opt.label}</span>
                </div>
                {count !== undefined && (
                  <span className="status-item-badge font-mono">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
TargetStatusFilterPopover.displayName = 'TargetStatusFilterPopover';

// ==========================================
// 6. 通用排序 Popover (解决原生 select 粗糙感)
// ==========================================
export const SortFilterPopover = memo<SortFilterPopoverProps>(function SortFilterPopover({
  value,
  options,
  onChange,
  sortOrder,
  onSortOrderChange,
  label = '排序:',
  title = '排序规则',
  className = '',
  enableDefaultSetting,
  storageKey,
  defaultKey,
  fallbackDefaultKey,
  onSetDefaultKey,
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value) || options[0];
  const isComposite = Boolean(sortOrder && onSortOrderChange);
  const isDesc = sortOrder === 'desc';

  const isSpuSort = options.some((o) => o.key === 'trend');
  const activeStorageKey = storageKey || (isSpuSort ? SPU_DEFAULT_SORT_STORAGE_KEY : undefined);
  const canSetDefault =
    enableDefaultSetting ?? Boolean(activeStorageKey || onSetDefaultKey || defaultKey !== undefined);

  const resolveCurrentDefault = useCallback(() => {
    if (defaultKey) return defaultKey;
    if (activeStorageKey && typeof window !== 'undefined' && window.localStorage) {
      try {
        const stored = window.localStorage.getItem(activeStorageKey);
        if (stored && options.some((o) => o.key === stored)) {
          return stored;
        }
      } catch {
        // ignore
      }
    }
    return fallbackDefaultKey || (isSpuSort ? DEFAULT_SPU_SORT_KEY : options[0]?.key);
  }, [defaultKey, activeStorageKey, options, fallbackDefaultKey, isSpuSort]);

  const [currentDefault, setCurrentDefault] = useState<string>(resolveCurrentDefault);

  useEffect(() => {
    setCurrentDefault(resolveCurrentDefault());
  }, [resolveCurrentDefault]);

  const handleSetDefault = (targetKey: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentDefault(targetKey);
    if (activeStorageKey && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(activeStorageKey, targetKey);
      } catch {
        // ignore
      }
    }
    onSetDefaultKey?.(targetKey);
    onChange(targetKey);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {isComposite ? (
        <div
          className={`spu-popover-trigger spu-sort-trigger-composite ${open ? 'active' : ''} ${className}`}
          role="group"
          aria-label="排序规则与升降序切换"
          style={{ padding: 0, gap: 0 }}
        >
          <button
            type="button"
            className="spu-sort-order-btn"
            onClick={(e) => {
              e.stopPropagation();
              onSortOrderChange?.(isDesc ? 'asc' : 'desc');
            }}
            title={`当前为${isDesc ? '降序' : '升序'}，点击切换为${isDesc ? '升序' : '降序'}`}
            aria-label={`切换排序方向，当前为${isDesc ? '降序' : '升序'}`}
          >
            {isDesc ? (
              <ArrowDown size={12} className="sort-order-icon" />
            ) : (
              <ArrowUp size={12} className="sort-order-icon" />
            )}
            <span className="sort-order-text">{isDesc ? '降序' : '升序'}</span>
          </button>
          <span className="spu-sort-divider" aria-hidden="true" />
          <PopoverTrigger asChild>
            <button
              type="button"
              className="spu-sort-field-btn"
              aria-label="选择排序字段"
            >
              <span className="trigger-value">{current?.shortLabel || current?.label}</span>
              <ChevronDown size={12} className="trigger-chevron" />
            </button>
          </PopoverTrigger>
        </div>
      ) : (
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`spu-popover-trigger ${className}`}
            aria-label="排序规则切换"
          >
            <ArrowUpDown size={12} className="trigger-icon opacity-75" />
            <span className="trigger-label">{label}</span>
            <span className="trigger-value">{current?.shortLabel || current?.label}</span>
            <ChevronDown size={12} className="trigger-chevron" />
          </button>
        </PopoverTrigger>
      )}
      <PopoverContent
        align="start"
        className={`spu-filter-popover-content status-popover-content ${canSetDefault ? 'sort-popover-with-default' : ''}`}
      >
        <div className="spu-popover-header">
          <span className="popover-title">{title}</span>
        </div>
        <div className="spu-status-option-list">
          {options.map((opt) => {
            const isSelected = value === opt.key;
            const isDefault = currentDefault === opt.key;
            return (
              <div
                key={opt.key}
                role="button"
                tabIndex={0}
                className={`spu-status-option-item ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  onChange(opt.key);
                  setOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onChange(opt.key);
                    setOpen(false);
                  }
                }}
              >
                <div className="status-item-left">
                  <span className="status-indicator-dot" />
                  <span className="status-item-label">{opt.label}</span>
                </div>
                {canSetDefault && (
                  <div className="status-item-right" onClick={(e) => e.stopPropagation()}>
                    {isDefault ? (
                      <span className="spu-sort-default-badge" title="当前默认排序规则">
                        默认
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="spu-sort-set-default-btn"
                        title={`将“${opt.label}”设为默认排序`}
                        onClick={(e) => handleSetDefault(opt.key, e)}
                      >
                        设为默认
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
SortFilterPopover.displayName = 'SortFilterPopover';

// ==========================================
// 7. 定位选择 Popover (T0/T1/T2/新品/礼品/淘汰)
// ==========================================
export const PositionFilterPopover = memo<PositionFilterPopoverProps>(function PositionFilterPopover({
  value = 'all',
  selectedPositions,
  options = [
    { key: 'all', label: '全部定位' },
    { key: 'T0', label: 'T0 (大爆款)' },
    { key: 'T1', label: 'T1 (关键款)' },
    { key: 'T2', label: 'T2 (保留款)' },
    { key: '新品', label: '新品' },
    { key: '礼品', label: '礼品' },
    { key: '淘汰', label: '淘汰' },
  ],
  onChange,
  onPositionsChange,
  className = '',
}) {
  const [open, setOpen] = useState(false);

  const activePositions = useMemo(() => {
    if (selectedPositions && selectedPositions.length > 0) {
      return selectedPositions.filter((p) => p && p !== 'all');
    }
    if (value && value !== 'all') {
      return value
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== 'all');
    }
    return [];
  }, [selectedPositions, value]);

  const triggerLabel = useMemo(() => {
    if (activePositions.length === 0) {
      return (options.find((o) => o.key === 'all') || options[0])?.label || '全部定位';
    }
    if (activePositions.length === 1) {
      const found = options.find((o) => o.key === activePositions[0]);
      return found ? found.label : activePositions[0];
    }
    if (activePositions.length === 2) {
      return activePositions.join('、');
    }
    return `已选 (${activePositions.length})`;
  }, [activePositions, options]);

  const resetPositions = () => {
    onPositionsChange?.([]);
    onChange?.('all');
  };

  const togglePosition = (key: string) => {
    if (key === 'all') {
      resetPositions();
      return;
    }
    const next = activePositions.includes(key)
      ? activePositions.filter((p) => p !== key)
      : [...activePositions, key];
    onPositionsChange?.(next);
    onChange?.(next.length === 0 ? 'all' : next.join(','));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${activePositions.length > 0 ? 'active' : ''} ${className}`}
          aria-label="款式定位筛选"
        >
          <Target size={12} className="trigger-icon opacity-75" />
          <span className="trigger-label">定位:</span>
          <span className="trigger-value">{triggerLabel}</span>
          {activePositions.length > 1 && (
            <span className="trigger-badge font-mono">{activePositions.length}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content status-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">款式定位等级（可多选）</span>
          {activePositions.length > 0 && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={resetPositions}
            >
              重置
            </button>
          )}
        </div>
        <div className="spu-status-option-list">
          {options.map((opt) => {
            const isAll = opt.key === 'all';
            const isSelected = isAll
              ? activePositions.length === 0
              : activePositions.includes(opt.key);
            return (
              <button
                key={opt.key}
                type="button"
                className={`spu-status-option-item ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  togglePosition(opt.key);
                }}
              >
                <div className="status-item-left">
                  {isAll ? (
                    <span className="status-indicator-dot" />
                  ) : (
                    <span className={`category-checkbox ${isSelected ? 'checked' : ''}`}>
                      {isSelected && <Check size={10} strokeWidth={3} />}
                    </span>
                  )}
                  <span className="status-item-label">{opt.label}</span>
                </div>
                {opt.count !== undefined && (
                  <span className="status-item-badge font-mono">{opt.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
PositionFilterPopover.displayName = 'PositionFilterPopover';

// ==========================================
// 8. 更多筛选 Popover (PMC + 销量区间 + 库存区间)
// ==========================================
export const MoreFilterPopover = memo<MoreFilterPopoverProps>(function MoreFilterPopover({
  selectedPmcCategories,
  pmcCategories,
  onPmcChange,
  sales30dMin,
  setSales30dMin,
  sales30dMax,
  setSales30dMax,
  availableMin,
  setAvailableMin,
  availableMax,
  setAvailableMax,
  onResetMore,
  selectedPositions = [],
  positionOptions = ['T0', 'T1', 'T2', '新品', '礼品', '淘汰'],
  onPositionChange,
  orderJudgment = 'all',
  onOrderJudgmentChange,
  inTransitTypes = [],
  onInTransitChange,
  className = '',
}) {
  const activeCount =
    (selectedPmcCategories.length > 0 ? 1 : 0) +
    (selectedPositions.length > 0 ? 1 : 0) +
    (orderJudgment !== 'all' ? 1 : 0) +
    (inTransitTypes.length > 0 ? 1 : 0) +
    (sales30dMin !== '' || sales30dMax !== '' ? 1 : 0) +
    (availableMin !== '' || availableMax !== '' ? 1 : 0);

  const togglePmc = (type: string) => {
    if (selectedPmcCategories.includes(type)) {
      onPmcChange(selectedPmcCategories.filter((t) => t !== type));
    } else {
      onPmcChange([...selectedPmcCategories, type]);
    }
  };

  const togglePosition = (pos: string) => {
    if (!onPositionChange) return;
    if (selectedPositions.includes(pos)) {
      onPositionChange(selectedPositions.filter((p) => p !== pos));
    } else {
      onPositionChange([...selectedPositions, pos]);
    }
  };

  const toggleInTransit = (type: string) => {
    if (!onInTransitChange) return;
    if (inTransitTypes.includes(type)) {
      onInTransitChange(inTransitTypes.filter((t) => t !== type));
    } else {
      onInTransitChange([...inTransitTypes, type]);
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${activeCount > 0 ? 'active' : ''} ${className}`}
          aria-label="更多筛选"
        >
          <Filter size={12} className="trigger-icon" />
          <span className="trigger-label">更多筛选</span>
          {activeCount > 0 && (
            <span className="trigger-badge font-mono">{activeCount}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content more-popover-content" style={{ width: 310 }}>
        <div className="spu-popover-header">
          <span className="popover-title">更多筛选条件</span>
          {activeCount > 0 && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={onResetMore}
            >
              重置
            </button>
          )}
        </div>

        <div className="more-popover-body">
          {/* 款式定位 (T0/T1/T2/新品/礼品/淘汰) */}
          {positionOptions.length > 0 && (
            <div className="more-filter-section">
              <div className="section-header">
                <span className="section-title">款式定位</span>
                {selectedPositions.length > 0 && (
                  <button
                    type="button"
                    className="section-clear-btn"
                    onClick={() => onPositionChange?.([])}
                  >
                    清空
                  </button>
                )}
              </div>
              <div className="spu-pmc-chip-list">
                {positionOptions.map((pos) => {
                  const isChecked = selectedPositions.includes(pos);
                  return (
                    <button
                      key={pos}
                      type="button"
                      className={`pmc-chip ${isChecked ? 'active' : ''}`}
                      onClick={() => togglePosition(pos)}
                    >
                      {pos}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 建议下单判断 */}
          {onOrderJudgmentChange && (
            <div className="more-filter-section">
              <span className="section-title">下单判断建议</span>
              <div className="spu-pmc-chip-list">
                {[
                  { key: 'all', label: '全部' },
                  { key: 'order', label: '建议下单款' },
                  { key: 'observe', label: '观察款' },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`pmc-chip ${orderJudgment === item.key ? 'active' : ''}`}
                    onClick={() => onOrderJudgmentChange(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 在途状态 */}
          {onInTransitChange && (
            <div className="more-filter-section">
              <span className="section-title">在途库存状态</span>
              <div className="spu-pmc-chip-list">
                {[
                  { key: 'allocated', label: '有海外在途' },
                  { key: 'production', label: '有生产在途' },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`pmc-chip ${inTransitTypes.includes(item.key) ? 'active' : ''}`}
                    onClick={() => toggleInTransit(item.key)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 工艺分类 (冷粘/注塑) */}
          {pmcCategories.length > 0 && (
            <div className="more-filter-section">
              <div className="section-header">
                <span className="section-title">工艺 (冷粘/注塑)</span>
                {selectedPmcCategories.length > 0 && (
                  <button
                    type="button"
                    className="section-clear-btn"
                    onClick={() => onPmcChange([])}
                  >
                    清空
                  </button>
                )}
              </div>
              <div className="spu-pmc-chip-list">
                {pmcCategories.map((type) => {
                  const isChecked = selectedPmcCategories.includes(type);
                  return (
                    <button
                      key={type}
                      type="button"
                      className={`pmc-chip ${isChecked ? 'active' : ''}`}
                      onClick={() => togglePmc(type)}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 近30天销量范围 */}
          <div className="more-filter-section">
            <span className="section-title">近30天销量范围</span>
            <div className="range-input-row">
              <div className="range-input-group">
                <input
                  type="number"
                  placeholder="最小"
                  value={sales30dMin}
                  onChange={(e) => setSales30dMin(e.target.value)}
                />
              </div>
              <span className="range-input-separator">—</span>
              <div className="range-input-group">
                <input
                  type="number"
                  placeholder="最大"
                  value={sales30dMax}
                  onChange={(e) => setSales30dMax(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* 本地库存范围 */}
          <div className="more-filter-section">
            <span className="section-title">本地库存范围</span>
            <div className="range-input-row">
              <div className="range-input-group">
                <input
                  type="number"
                  placeholder="最小"
                  value={availableMin}
                  onChange={(e) => setAvailableMin(e.target.value)}
                />
              </div>
              <span className="range-input-separator">—</span>
              <div className="range-input-group">
                <input
                  type="number"
                  placeholder="最大"
                  value={availableMax}
                  onChange={(e) => setAvailableMax(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
});
MoreFilterPopover.displayName = 'MoreFilterPopover';

// ==========================================
// 9. 状态筛选 Popover (款色码分析库存/下单状态)
// ==========================================

export const StatusFilterPopover = memo<StatusFilterPopoverProps>(function StatusFilterPopover({
  quickFilter,
  selectedStatuses = [],
  statusOptions,
  onSelect,
  onChange,
  className = '',
}) {
  const [open, setOpen] = useState(false);

  const activeStatuses = useMemo(() => {
    if (selectedStatuses && selectedStatuses.length > 0) {
      return selectedStatuses.filter((s) => s !== 'all');
    }
    if (quickFilter && quickFilter !== 'all') {
      return [quickFilter];
    }
    return [];
  }, [selectedStatuses, quickFilter]);

  const triggerValue = useMemo(() => {
    if (activeStatuses.length === 0) return '全部';
    if (activeStatuses.length === 1) {
      const opt = statusOptions.find((o) => o.key === activeStatuses[0]);
      return opt?.shortLabel || activeStatuses[0];
    }
    if (activeStatuses.length === 2) {
      const names = activeStatuses.map((k) => {
        const opt = statusOptions.find((o) => o.key === k);
        return opt?.shortLabel || k;
      });
      return names.join('、');
    }
    return `已选 (${activeStatuses.length})`;
  }, [activeStatuses, statusOptions]);

  const allOption = statusOptions.find((o) => o.key === 'all') || statusOptions[0];
  const singleOption = activeStatuses.length === 1 ? statusOptions.find((o) => o.key === activeStatuses[0]) : null;
  const triggerCount = activeStatuses.length === 0 ? allOption?.count : (singleOption ? singleOption.count : null);

  const toggleStatus = (key: string) => {
    const next = activeStatuses.includes(key)
      ? activeStatuses.filter((s) => s !== key)
      : [...activeStatuses, key];
    onChange?.(next);
    onSelect?.(next.length === 1 ? next[0] : (next.length === 0 ? 'all' : next.join(',')));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`spu-popover-trigger ${activeStatuses.length > 0 ? 'active' : ''} ${className}`}
          aria-label="状态筛选"
        >
          <span className="trigger-label">状态:</span>
          <span className="trigger-value">{triggerValue}</span>
          {triggerCount !== null && triggerCount !== undefined && (
            <span className="trigger-count font-mono">({triggerCount})</span>
          )}
          {activeStatuses.length > 1 && (
            <span className="trigger-badge font-mono">{activeStatuses.length}</span>
          )}
          <ChevronDown size={12} className="trigger-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="spu-filter-popover-content status-popover-content">
        <div className="spu-popover-header">
          <span className="popover-title">库存与下单状态</span>
          {activeStatuses.length > 0 && (
            <button
              type="button"
              className="popover-reset-link"
              onClick={() => {
                onChange?.([]);
                onSelect?.('all');
              }}
            >
              重置
            </button>
          )}
        </div>
        <div className="spu-status-option-list">
          {statusOptions.map((opt) => {
            if (opt.key === 'all') {
              const isAll = activeStatuses.length === 0;
              return (
                <div
                  key={opt.key}
                  role="button"
                  tabIndex={0}
                  className={`spu-status-option-item ${isAll ? 'selected' : ''}`}
                  onClick={() => {
                    onChange?.([]);
                    onSelect?.('all');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChange?.([]);
                      onSelect?.('all');
                    }
                  }}
                >
                  <div className="status-item-left">
                    <span className="status-indicator-dot" />
                    <span className="status-item-label">{opt.label}</span>
                  </div>
                  {opt.count !== undefined && (
                    <span className="status-item-badge font-mono">{opt.count}</span>
                  )}
                </div>
              );
            }
            const isChecked = activeStatuses.includes(opt.key);
            return (
              <div
                key={opt.key}
                role="button"
                tabIndex={0}
                className={`spu-status-option-item ${opt.badgeClass || ''} ${isChecked ? 'selected' : ''}`}
                onClick={() => toggleStatus(opt.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleStatus(opt.key);
                  }
                }}
              >
                <div className="status-item-left">
                  <Checkbox
                    checked={isChecked}
                    className="mr-1 h-3.5 w-3.5 pointer-events-none"
                    tabIndex={-1}
                  />
                  <span className="status-indicator-dot" />
                  <span className="status-item-label">{opt.label}</span>
                </div>
                {opt.count !== undefined && (
                  <span className="status-item-badge font-mono">{opt.count}</span>
                )}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
});
StatusFilterPopover.displayName = 'StatusFilterPopover';

// ==========================================
// 10. 销售站点 / 国家选择 Popover
// ==========================================
const DEFAULT_COUNTRY_OPTIONS: CountryOptionItem[] = [
  { key: 'all', label: '全部国家' },
  { key: '泰国', label: '泰国' },
  { key: '菲律宾', label: '菲律宾' },
  { key: '印度尼西亚', label: '印度尼西亚' },
  { key: '马来西亚', label: '马来西亚' },
  { key: '越南', label: '越南' },
];

export const CountryFilterPopover = memo<CountryFilterPopoverProps>(
  function CountryFilterPopover({
    value,
    options = DEFAULT_COUNTRY_OPTIONS,
    onChange,
    label = '站点:',
    title = '销售站点 / 国家',
    showIcon = true,
    allKey = 'all',
    className = '',
    portalContainer,
  }) {
    const [open, setOpen] = useState(false);
    const current = options.find((o) => o.key === value) || options[0];

    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`spu-popover-trigger ${value !== allKey ? 'active' : ''} ${className}`}
            aria-label={title}
          >
            {showIcon && <Globe2 size={12} className="trigger-icon opacity-80" />}
            {label && <span className="trigger-label">{label}</span>}
            <span className="trigger-value">{current?.label || value}</span>
            {current?.count !== undefined && (
              <span className="trigger-count font-mono">({current.count})</span>
            )}
            <ChevronDown size={12} className="trigger-chevron" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          portalContainer={portalContainer}
          className="spu-filter-popover-content status-popover-content"
        >
          <div className="spu-popover-header">
            <span className="popover-title">{title}</span>
            {value !== allKey && options.some((o) => o.key === allKey) && (
              <button
                type="button"
                className="popover-reset-link"
                onClick={() => {
                  onChange(allKey);
                  setOpen(false);
                }}
              >
                重置
              </button>
            )}
          </div>
          <div className="spu-status-option-list">
            {options.map((opt) => {
              const isSelected = value === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  className={`spu-status-option-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(opt.key);
                    setOpen(false);
                  }}
                >
                  <div className="status-item-left">
                    <span className="status-indicator-dot" />
                    <span className="status-item-label">{opt.label}</span>
                  </div>
                  {opt.count !== undefined && (
                    <span className="status-item-badge font-mono">{opt.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);
CountryFilterPopover.displayName = 'CountryFilterPopover';

// ==========================================
// 11. 分摊配置状态 Popover (返单分摊工作台专属)
// ==========================================
export const AllocationStatusFilterPopover = memo<AllocationStatusFilterPopoverProps>(
  function AllocationStatusFilterPopover({
    statusFilter,
    onSelect,
    unbalancedCount = 0,
    overrideCount,
    totalSpuCount,
    draftCount,
    divergentCount,
    className = '',
  }) {
    const [open, setOpen] = useState(false);

    const options = useMemo(
      () => [
        {
          key: 'all',
          label: '全部状态',
          shortLabel: '全部',
          count: totalSpuCount,
          badgeClass: '',
        },
        {
          key: 'divergent',
          label: `仅30d偏离款${divergentCount !== undefined ? ` (${divergentCount})` : ''}`,
          shortLabel: `30d偏离${divergentCount !== undefined && divergentCount > 0 ? ` (${divergentCount})` : ''}`,
          count: divergentCount,
          badgeClass: divergentCount && divergentCount > 0 ? 'chip-alarm' : '',
        },
        {
          key: 'unbalanced',
          label: `仅待配平款 (${unbalancedCount})`,
          shortLabel: `仅待配平款${unbalancedCount > 0 ? ` (${unbalancedCount})` : ''}`,
          count: unbalancedCount,
          badgeClass: unbalancedCount > 0 ? 'chip-alarm' : '',
        },
        {
          key: 'override',
          label: '仅人工覆盖',
          shortLabel: '人工覆盖',
          count: overrideCount,
          badgeClass: 'chip-warning',
        },
        {
          key: 'auto',
          label: '仅系统动销推荐',
          shortLabel: '系统推荐',
          badgeClass: 'chip-safe',
        },
        {
          key: 'hasDraft',
          label: '仅有草稿',
          shortLabel: `有草稿${draftCount !== undefined && draftCount > 0 ? ` (${draftCount})` : ''}`,
          count: draftCount,
          badgeClass: 'chip-below',
        },
      ],
      [unbalancedCount, overrideCount, totalSpuCount, draftCount, divergentCount]
    );

    const current = options.find((o) => o.key === statusFilter) || options[0];

    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`spu-popover-trigger ${statusFilter !== 'all' ? 'active' : ''} ${className}`}
            aria-label="分摊状态筛选"
          >
            <Filter size={12} className="trigger-icon opacity-80" />
            <span className="trigger-label">状态:</span>
            <span className="trigger-value">{current.shortLabel}</span>
            <ChevronDown size={12} className="trigger-chevron" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="spu-filter-popover-content status-popover-content">
          <div className="spu-popover-header">
            <span className="popover-title">分摊配置状态</span>
            {statusFilter !== 'all' && (
              <button
                type="button"
                className="popover-reset-link"
                onClick={() => {
                  onSelect('all');
                  setOpen(false);
                }}
              >
                重置
              </button>
            )}
          </div>
          <div className="spu-status-option-list">
            {options.map((opt) => {
              const isSelected = statusFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  className={`spu-status-option-item ${opt.badgeClass || ''} ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onSelect(opt.key);
                    setOpen(false);
                  }}
                >
                  <div className="status-item-left">
                    <span className="status-indicator-dot" />
                    <span className="status-item-label">{opt.label}</span>
                  </div>
                  {opt.count !== undefined && (
                    <span className="status-item-badge font-mono">{opt.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);
AllocationStatusFilterPopover.displayName = 'AllocationStatusFilterPopover';

// ==========================================
// 12. 通用单选筛选 Popover (操作类型、通用枚举等)
// ==========================================
export const SimpleSelectFilterPopover = memo<SimpleSelectFilterPopoverProps>(
  function SimpleSelectFilterPopover({
    label,
    value,
    options,
    onChange,
    title,
    icon,
    allKey = 'all',
    className = '',
    portalContainer,
  }) {
    const [open, setOpen] = useState(false);
    const current = options.find((o) => o.key === value) || options[0];

    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`spu-popover-trigger ${value !== allKey ? 'active' : ''} ${className}`}
            aria-label={title}
          >
            {icon && <span className="trigger-icon opacity-80">{icon}</span>}
            {label && <span className="trigger-label">{label}</span>}
            <span className="trigger-value">{current?.shortLabel || current?.label || value}</span>
            {current?.count !== undefined && (
              <span className="trigger-count font-mono">({current.count})</span>
            )}
            <ChevronDown size={12} className="trigger-chevron" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          portalContainer={portalContainer}
          className="spu-filter-popover-content status-popover-content"
        >
          <div className="spu-popover-header">
            <span className="popover-title">{title}</span>
            {value !== allKey && options.some((o) => o.key === allKey) && (
              <button
                type="button"
                className="popover-reset-link"
                onClick={() => {
                  onChange(allKey);
                  setOpen(false);
                }}
              >
                重置
              </button>
            )}
          </div>
          <div className="spu-status-option-list">
            {options.map((opt) => {
              const isSelected = value === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  className={`spu-status-option-item ${opt.badgeClass || ''} ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(opt.key);
                    setOpen(false);
                  }}
                >
                  <div className="status-item-left">
                    <span className="status-indicator-dot" />
                    <span className="status-item-label">{opt.label}</span>
                  </div>
                  {opt.count !== undefined && (
                    <span className="status-item-badge font-mono">{opt.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);
SimpleSelectFilterPopover.displayName = 'SimpleSelectFilterPopover';
