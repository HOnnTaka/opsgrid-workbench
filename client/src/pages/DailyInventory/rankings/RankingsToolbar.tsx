import { memo } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { AlertTriangle, RotateCcw, Search, X } from 'lucide-react';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import {
  BatchSearchPopover,
  type BatchSearchMatchMode,
  type BatchSearchValue,
} from '@/components/business-ui/batch-search-popover';
import {
  LeafCategoryFilterPopover,
  PositionFilterPopover,
  SimpleSelectFilterPopover,
  SortFilterPopover,
  type CategoryStatItem,
  type PositionOptionItem,
  type SimpleSelectOptionItem,
  type SortOptionItem,
  type SortOrder,
} from '@/components/business-ui/SpuFilterPopovers';
import { num } from '../types';

export type RankingsTab = 'risk' | 'tied';
export type RankingsAlertFilter =
  | 'all'
  | 'inventory-risk'
  | 'replenishment-suggestion'
  | 'data-quality';
export type RankingsSortKey =
  | 'priority'
  | 'available'
  | 'sales30d'
  | 'order'
  | 'tiedValue';

export interface RankingsToolbarProps {
  activeTab: RankingsTab;
  riskFilteredCount: number;
  riskTotalCount: number;
  tiedFilteredCount: number;
  tiedTotalCount: number;
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  batchTokens: string[];
  batchMode: BatchSearchMatchMode;
  onBatchChange: (value: BatchSearchValue) => void;
  selectedCategories: string[];
  categoryStats: CategoryStatItem[];
  categoryTotalCount: number;
  onCategoriesChange: (categories: string[]) => void;
  selectedPositions: string[];
  positionOptions: PositionOptionItem[];
  onPositionsChange: (positions: string[]) => void;
  alertFilter: RankingsAlertFilter;
  alertOptions: SimpleSelectOptionItem[];
  onAlertFilterChange: (filter: RankingsAlertFilter) => void;
  sortKey: RankingsSortKey;
  sortOrder: SortOrder;
  sortOptions: SortOptionItem[];
  onSortKeyChange: (key: RankingsSortKey) => void;
  onSortOrderChange: (order: SortOrder) => void;
  activeFilterCount: number;
  onReset: () => void;
}

/**
 * 排行页吸顶控台：Tabs 切换 + 搜索/批量粘贴 + 品类/定位/预警筛选 + 排序 + 重置
 */
export const RankingsToolbar = memo(function RankingsToolbar({
  activeTab,
  riskFilteredCount,
  riskTotalCount,
  tiedFilteredCount,
  tiedTotalCount,
  keyword,
  onKeywordChange,
  batchTokens,
  batchMode,
  onBatchChange,
  selectedCategories,
  categoryStats,
  categoryTotalCount,
  onCategoriesChange,
  selectedPositions,
  positionOptions,
  onPositionsChange,
  alertFilter,
  alertOptions,
  onAlertFilterChange,
  sortKey,
  sortOrder,
  sortOptions,
  onSortKeyChange,
  onSortOrderChange,
  activeFilterCount,
  onReset,
}: RankingsToolbarProps) {
  const currentFiltered = activeTab === 'risk' ? riskFilteredCount : tiedFilteredCount;
  const currentTotal = activeTab === 'risk' ? riskTotalCount : tiedTotalCount;

  return (
    <div className="rankings-sticky-controls">
      <div className="rankings-tabs-header">
        <Tabs.List className="rankings-tabs-list" aria-label="SKU 排行分类">
          <Tabs.Trigger value="risk" className="rankings-tab-trigger">
            <span>断货预警 &amp; 紧急补单</span>
            <span className="rankings-tab-count font-mono">
              {num(riskFilteredCount)}
              {riskFilteredCount !== riskTotalCount ? `/${num(riskTotalCount)}` : ''}
            </span>
          </Tabs.Trigger>
          <Tabs.Trigger value="tied" className="rankings-tab-trigger">
            <span>沉淀资金滞销 SKU</span>
            <span className="rankings-tab-count font-mono">
              {num(tiedFilteredCount)}
              {tiedFilteredCount !== tiedTotalCount ? `/${num(tiedTotalCount)}` : ''}
            </span>
          </Tabs.Trigger>
        </Tabs.List>

        <div className="rankings-toolbar-summary font-mono">
          {currentFiltered !== currentTotal ? (
            <span>
              筛选命中 <strong>{num(currentFiltered)}</strong> / {num(currentTotal)} 个 SKU
            </span>
          ) : (
            <span>
              共 <strong>{num(currentTotal)}</strong> 个 SKU
            </span>
          )}
        </div>
      </div>

      <OperationalPanel className="rankings-toolbar-panel">
        <div className="rankings-toolbar-row">
          <div className="rankings-toolbar-filters">
            <div
              className={`rankings-search-box${batchTokens.length > 0 ? ' has-batch' : ''}`}
            >
              <Search size={13} className="rankings-search-icon" aria-hidden="true" />
              <input
                type="text"
                className="rankings-search-input"
                aria-label="搜索 SKU、款号、颜色或品类"
                placeholder={
                  batchTokens.length > 0
                    ? `已批量筛选 ${batchTokens.length} 项（点击右侧编辑）`
                    : '搜索 SKU / 款号 / 颜色 / 品类...'
                }
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value)}
              />
              {(keyword || batchTokens.length > 0) && (
                <button
                  type="button"
                  className="rankings-search-clear"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  onClick={() => {
                    onKeywordChange('');
                    if (batchTokens.length > 0) {
                      onBatchChange({ text: '', tokens: [], mode: batchMode });
                    }
                  }}
                  aria-label="清空搜索"
                  title="清空搜索"
                >
                  <X size={11} />
                </button>
              )}
              <BatchSearchPopover
                tokens={batchTokens}
                mode={batchMode}
                singleKeyword={keyword}
                title="批量粘贴 SKU / 款号筛选"
                onChange={onBatchChange}
              />
            </div>

            <LeafCategoryFilterPopover
              selectedCategories={selectedCategories}
              categoryStats={categoryStats}
              totalCount={categoryTotalCount}
              onChange={onCategoriesChange}
            />

            <PositionFilterPopover
              selectedPositions={selectedPositions}
              options={positionOptions}
              onPositionsChange={onPositionsChange}
            />

            {activeTab === 'risk' && (
              <SimpleSelectFilterPopover
                label="预警:"
                title="预警分类筛选"
                value={alertFilter}
                options={alertOptions}
                icon={<AlertTriangle size={12} />}
                onChange={(val) => onAlertFilterChange(val as RankingsAlertFilter)}
              />
            )}

            <SortFilterPopover
              value={sortKey}
              sortOrder={sortOrder}
              options={sortOptions}
              title="排行排序方式"
              onChange={(val) => onSortKeyChange(val as RankingsSortKey)}
              onSortOrderChange={onSortOrderChange}
            />
          </div>

          <div className="rankings-toolbar-actions">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rankings-reset-btn"
              disabled={activeFilterCount === 0}
              onClick={onReset}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>重置</span>
              {activeFilterCount > 0 && (
                <span className="rankings-reset-badge font-mono">{activeFilterCount}</span>
              )}
            </Button>
          </div>
        </div>
      </OperationalPanel>
    </div>
  );
});

export default RankingsToolbar;
