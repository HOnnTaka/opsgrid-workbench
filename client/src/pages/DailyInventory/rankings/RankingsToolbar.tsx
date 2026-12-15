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
import { useLocale } from '@/i18n';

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
  const { t, tf, nf } = useLocale();
  const currentFiltered = activeTab === 'risk' ? riskFilteredCount : tiedFilteredCount;
  const currentTotal = activeTab === 'risk' ? riskTotalCount : tiedTotalCount;

  return (
    <div className="rankings-sticky-controls">
      <div className="rankings-tabs-header">
        <Tabs.List className="rankings-tabs-list" aria-label={t('SKU 排行分类', 'SKU Ranking Categories')}>
          <Tabs.Trigger value="risk" className="rankings-tab-trigger">
            <span>{t('断货预警 & 紧急补单', 'Stockout Risk & Urgent Reorder')}</span>
            <span className="rankings-tab-count font-mono">
              {nf(riskFilteredCount)}
              {riskFilteredCount !== riskTotalCount ? `/${nf(riskTotalCount)}` : ''}
            </span>
          </Tabs.Trigger>
          <Tabs.Trigger value="tied" className="rankings-tab-trigger">
            <span>{t('沉淀资金滞销 SKU', 'Capital-Tied Slow SKUs')}</span>
            <span className="rankings-tab-count font-mono">
              {nf(tiedFilteredCount)}
              {tiedFilteredCount !== tiedTotalCount ? `/${nf(tiedTotalCount)}` : ''}
            </span>
          </Tabs.Trigger>
        </Tabs.List>

        <div className="rankings-toolbar-summary font-mono">
          {currentFiltered !== currentTotal ? (
            <span>
              {t('筛选命中', 'Matched')} <strong>{nf(currentFiltered)}</strong> / {nf(currentTotal)}{' '}
              {t('个 SKU', 'SKUs')}
            </span>
          ) : (
            <span>
              {t('共', 'Total')} <strong>{nf(currentTotal)}</strong> {t('个 SKU', 'SKUs')}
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
                aria-label={t('搜索 SKU、款号、颜色或品类', 'Search SKU, style, color or category')}
                placeholder={
                  batchTokens.length > 0
                    ? tf('已批量筛选 {count} 项（点击右侧编辑）', 'Batch filtered {count} items (click right to edit)', {
                        count: batchTokens.length,
                      })
                    : t('搜索 SKU / 款号 / 颜色 / 品类...', 'Search SKU / Style / Color / Category...')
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
                  aria-label={t('清空搜索', 'Clear search')}
                  title={t('清空搜索', 'Clear search')}
                >
                  <X size={11} />
                </button>
              )}
              <BatchSearchPopover
                tokens={batchTokens}
                mode={batchMode}
                singleKeyword={keyword}
                title={t('批量粘贴 SKU / 款号筛选', 'Batch Paste SKU / Style Filter')}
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
                label={t('预警:', 'Alert:')}
                title={t('预警分类筛选', 'Alert Category Filter')}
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
              title={t('排行排序方式', 'Sort By')}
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
              <span>{t('重置', 'Reset')}</span>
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
