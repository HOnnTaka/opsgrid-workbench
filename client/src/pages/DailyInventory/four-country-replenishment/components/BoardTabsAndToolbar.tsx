import { useEffect, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { scheduleCenterSelectedInContainer } from '@/lib/horizontal-scroll';
import {
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Filter,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import { fourCountryReplenishmentJudgmentDate } from '@shared/four-country-replenishment-board-presentation';
import {
  REPLENISHMENT_V9_COUNTRIES,
  type FourCountryReplenishmentSnapshot,
  type ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import { SortFilterPopover } from '@/components/business-ui/SpuFilterPopovers';
import type { SortOrder } from '@/components/business-ui/SpuFilterPopovers/types';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import type { CountryScope } from '../../types';
import type {
  FourCountryReplenishmentBoardTab,
  FourCountryReplenishmentFacetCounts,
  FourCountryReplenishmentPageFilters,
  FourCountryReplenishmentPlanSubView,
  FourCountryReplenishmentShortMode,
  FourCountryReplenishmentTabCounts,
} from '../types';
import {
  FOUR_COUNTRY_CORE_TIERS,
  FOUR_COUNTRY_GROUPS,
  FOUR_COUNTRY_SECONDARY_TIERS,
  FOUR_COUNTRY_SORTS,
  FOUR_COUNTRY_STATUSES,
} from '../utils/board-selectors';

export const BOARD_TABS: ReadonlyArray<readonly [FourCountryReplenishmentBoardTab, string]> = [
  ['cards', '款号卡片'],
  ['warnings', '预警清单'],
  ['short', '断货预估'],
  ['new', '新品待出货'],
  ['pool', '生产池余量'],
  ['plan', '分货与下单计划'],
];

export const TAB_COUNT_UNITS: Record<FourCountryReplenishmentBoardTab, string> = {
  cards: '款号',
  warnings: '五类预警项，同一SKU可计多项',
  short: 'SKU × 国家',
  new: '新品SKU',
  pool: '主池SKU',
  plan: 'SKU × 国家',
};

function Tier3FilterCapsule({
  label,
  count,
  active,
  isDefault = false,
  tone,
  onClick,
}: {
  label: string;
  count?: number;
  active: boolean;
  isDefault?: boolean;
  tone?: 'warning' | 'danger';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="fcr-tier3-pill"
      data-active={active}
      data-default={isDefault || undefined}
      data-tone={tone}
      aria-pressed={active}
      onClick={onClick}
    >
      <span>{label}</span>
      {typeof count === 'number' && <span className="fcr-pill-count">{count}</span>}
    </button>
  );
}

export interface BoardTabsAndToolbarProps {
  snapshot: FourCountryReplenishmentSnapshot;
  countries?: readonly ReplenishmentV9CountryCode[];
  countryScope: Exclude<CountryScope, 'vietnam'>;
  localCountry: ReplenishmentV9CountryCode | 'all';
  onLocalCountryChange: (next: ReplenishmentV9CountryCode | 'all') => void;
  view: FourCountryReplenishmentBoardTab;
  countByTab: FourCountryReplenishmentTabCounts;
  filters: FourCountryReplenishmentPageFilters;
  facetCounts: FourCountryReplenishmentFacetCounts;
  sortOrder: SortOrder;
  onSortOrderChange: (next: SortOrder) => void;
  onChangeFilter: <K extends keyof FourCountryReplenishmentPageFilters>(
    key: K,
    value: FourCountryReplenishmentPageFilters[K],
  ) => void;
  onToggleBooleanFilter: (key: 'targetTooLowOnly' | 'waterfallDangerOnly' | 'currentStockoutOnly') => void;
  advancedOpen: boolean;
  onToggleAdvanced: () => void;
  hasAdvancedActive: boolean;
  activeFilterCount: number;
  onResetFilters: () => void;
  shortMode: FourCountryReplenishmentShortMode;
  onShortModeChange: (next: FourCountryReplenishmentShortMode) => void;
  poolMode: string;
  onPoolModeChange: (next: string) => void;
  newMode: string;
  onNewModeChange: (next: string) => void;
  planSubView: FourCountryReplenishmentPlanSubView;
  onPlanSubViewChange: (next: FourCountryReplenishmentPlanSubView) => void;
}

export function BoardTabsAndToolbar({
  snapshot,
  countries = REPLENISHMENT_V9_COUNTRIES,
  countryScope,
  localCountry,
  onLocalCountryChange,
  view,
  countByTab,
  filters,
  facetCounts,
  sortOrder,
  onSortOrderChange,
  onChangeFilter,
  onToggleBooleanFilter,
  advancedOpen,
  onToggleAdvanced,
  hasAdvancedActive,
  activeFilterCount,
  onResetFilters,
  shortMode,
  onShortModeChange,
  poolMode,
  onPoolModeChange,
  newMode,
  onNewModeChange,
  planSubView,
  onPlanSubViewChange,
}: BoardTabsAndToolbarProps) {
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const boardTabsRef = useRef<HTMLDivElement>(null);
  const countryPillsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      boardTabsRef.current,
      '[data-state="active"]',
      'smooth',
    );
  }, [view]);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      countryPillsRef.current,
      '[data-active="true"]',
      'smooth',
    );
  }, [localCountry, countryScope]);

  const mobileDrawerFilterCount =
    (filters.status !== 'all' ? 1 : 0) +
    (filters.tier !== 'all' ? 1 : 0) +
    (filters.group !== 'all' ? 1 : 0) +
    (filters.targetTooLowOnly ? 1 : 0) +
    (filters.waterfallDangerOnly ? 1 : 0) +
    (filters.currentStockoutOnly ? 1 : 0) +
    (view === 'short' && shortMode !== 'peak' ? 1 : 0) +
    (view === 'pool' && poolMode !== 'left' ? 1 : 0) +
    (view === 'new' && newMode !== 'all' ? 1 : 0);

  const judgmentLabel = snapshot.judgmentDates
    ? countries
        .map(
          (country) =>
            `${decisionCountryByCode(country).name} ${fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5)}`,
        )
        .join(' · ')
    : snapshot.cutDate;

  return (
    <div className="four-country-replenishment-sticky-controls fcr-sticky-bar">
      <div className="fcr-tabs-and-country-row">
        <Tabs.List
          ref={boardTabsRef}
          className="four-country-replenishment-tabs four-country-replenishment-board-tabs"
          aria-label="补货主视图"
        >
          {BOARD_TABS.map(([key, label]) => (
            <Tabs.Trigger key={key} value={key}>
              {label}
              <span title={TAB_COUNT_UNITS[key]}>{countByTab[key]}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {/* 顶栏处于「汇总」模式时提供跨 Tab 持久的 4 国快捷胶囊 */}
        {countryScope === 'summary' && (
          <div
            ref={countryPillsRef}
            className="fcr-persistent-country-pills"
            role="group"
            aria-label="汇总下国家快捷切换"
          >
            <Tier3FilterCapsule
              label="四国汇总"
              active={localCountry === 'all'}
              isDefault
              onClick={() => onLocalCountryChange('all')}
            />
            {REPLENISHMENT_V9_COUNTRIES.map((country) => (
              <Tier3FilterCapsule
                key={country}
                label={decisionCountryByCode(country).name}
                active={localCountry === country}
                onClick={() => onLocalCountryChange(localCountry === country ? 'all' : country)}
              />
            ))}
          </div>
        )}
      </div>

      <OperationalPanel
        className={`four-country-replenishment-filters ${mobileFilterOpen ? 'is-mobile-filters-open' : ''}`}
      >
        <div className="four-country-replenishment-filter-main-bar">
          <div className="four-country-replenishment-filter-left-tools">
            {/* 全 6 个 Tab（含 warnings 和 short）统一提供搜索框 */}
            <div className="four-country-replenishment-search-wrap">
              <Search className="four-country-replenishment-search-icon" aria-hidden="true" />
              <Input
                aria-label="搜索款号、SKU、颜色或品类"
                placeholder="搜索款号（含asT）、SKU、颜色或品类"
                value={filters.search}
                onChange={(event) => onChangeFilter('search', event.target.value)}
                className="four-country-replenishment-search-input"
              />
              {filters.search && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  title="清空搜索"
                  className="four-country-replenishment-search-clear"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                  }}
                  onClick={() => onChangeFilter('search', '')}
                >
                  <X size={10} />
                </button>
              )}
            </div>

            {view === 'cards' && (
              <div className="fcr-sort-wrap">
                <SortFilterPopover
                  value={filters.sort}
                  sortOrder={sortOrder}
                  onSortOrderChange={onSortOrderChange}
                  options={FOUR_COUNTRY_SORTS.map(([key, label]) => ({ key, label, shortLabel: label }))}
                  onChange={(value) =>
                    onChangeFilter('sort', value as FourCountryReplenishmentPageFilters['sort'])
                  }
                />
              </div>
            )}

            {view === 'plan' && (
              <div className="fcr-plan-subswitch" role="group" aria-label="分货与下单切换">
                <button
                  type="button"
                  className="fcr-plan-subswitch-btn"
                  data-active={planSubView === 'allocation'}
                  aria-pressed={planSubView === 'allocation'}
                  onClick={() => onPlanSubViewChange('allocation')}
                >
                  按批次分货
                </button>
                <button
                  type="button"
                  className="fcr-plan-subswitch-btn"
                  data-active={planSubView === 'orders'}
                  aria-pressed={planSubView === 'orders'}
                  onClick={() => onPlanSubViewChange('orders')}
                >
                  按下单计划
                </button>
              </div>
            )}
          </div>

          <div className="four-country-replenishment-filter-right-tools">
            {view === 'plan' && (
              <Button asChild variant="outline" className="fcr-btn-tier2">
                <Link to={INVENTORY_ROUTES.replenishmentWorkflow}>
                  <ClipboardList className="fcr-btn-icon" aria-hidden="true" />
                  <span>去工作流建批下单</span>
                </Link>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              className="fcr-mobile-filter-toggle fcr-btn-tier2"
              data-active={mobileFilterOpen || mobileDrawerFilterCount > 0}
              aria-expanded={mobileFilterOpen}
              aria-label="筛选条件"
              onClick={() => setMobileFilterOpen((prev) => !prev)}
            >
              <Filter className="four-country-replenishment-tool-icon" aria-hidden="true" />
              <span>筛选</span>
              {mobileDrawerFilterCount > 0 && (
                <span className="four-country-replenishment-count-pill">{mobileDrawerFilterCount}</span>
              )}
              {mobileFilterOpen ? (
                <ChevronUp className="four-country-replenishment-arrow-icon" aria-hidden="true" />
              ) : (
                <ChevronDown className="four-country-replenishment-arrow-icon" aria-hidden="true" />
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              className="four-country-replenishment-advanced-toggle fcr-btn-tier2"
              data-active={advancedOpen || hasAdvancedActive}
              onClick={onToggleAdvanced}
              aria-expanded={advancedOpen}
            >
              <SlidersHorizontal className="four-country-replenishment-tool-icon" aria-hidden="true" />
              <span>高级筛选</span>
              {hasAdvancedActive && <span className="four-country-replenishment-dot-badge" />}
              {advancedOpen ? (
                <ChevronUp className="four-country-replenishment-arrow-icon" aria-hidden="true" />
              ) : (
                <ChevronDown className="four-country-replenishment-arrow-icon" aria-hidden="true" />
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              disabled={activeFilterCount === 0}
              className="four-country-replenishment-reset-btn fcr-btn-tier2"
              onClick={onResetFilters}
            >
              <RotateCcw className="four-country-replenishment-tool-icon" aria-hidden="true" />
              <span>重置筛选</span>
              {activeFilterCount > 0 && (
                <span className="four-country-replenishment-count-pill">{activeFilterCount}</span>
              )}
            </Button>
          </div>
        </div>

        {/* 断货状态 + 定位 + V10 快筛 */}
        <div className="four-country-replenishment-filter-quick-row">
          <div className="four-country-replenishment-filter-group">
            <span className="four-country-replenishment-filter-label">断货状态</span>
            <div className="four-country-replenishment-filter-chips">
              {FOUR_COUNTRY_STATUSES.map(([key, label]) => (
                <Tier3FilterCapsule
                  key={key}
                  label={label}
                  count={facetCounts.statuses.get(key)}
                  active={filters.status === key}
                  isDefault={key === 'all'}
                  onClick={() => onChangeFilter('status', key)}
                />
              ))}
            </div>
          </div>

          <div className="four-country-replenishment-filter-divider" />

          <div className="four-country-replenishment-filter-group">
            <span className="four-country-replenishment-filter-label">定位</span>
            <div className="four-country-replenishment-filter-chips">
              {FOUR_COUNTRY_CORE_TIERS.map((tier) => (
                <Tier3FilterCapsule
                  key={tier}
                  label={tier === 'all' ? '全部定位' : tier}
                  count={facetCounts.tiers.get(tier)}
                  active={filters.tier === tier}
                  isDefault={tier === 'all'}
                  onClick={() => onChangeFilter('tier', tier)}
                />
              ))}
            </div>
          </div>

          <div className="four-country-replenishment-filter-divider" />

          <div className="four-country-replenishment-filter-group" aria-label="V10 风险快筛">
            <span className="four-country-replenishment-filter-label">V10快筛</span>
            <div className="four-country-replenishment-filter-chips">
              <Tier3FilterCapsule
                label="目标过低"
                count={facetCounts.targetTooLow}
                active={Boolean(filters.targetTooLowOnly)}
                tone="warning"
                onClick={() => onToggleBooleanFilter('targetTooLowOnly')}
              />
              <Tier3FilterCapsule
                label="6档高危(<60天)"
                count={facetCounts.waterfallDanger}
                active={Boolean(filters.waterfallDangerOnly)}
                tone="danger"
                onClick={() => onToggleBooleanFilter('waterfallDangerOnly')}
              />
              <Tier3FilterCapsule
                label="当前已断货"
                count={facetCounts.currentStockout}
                active={Boolean(filters.currentStockoutOnly)}
                tone="danger"
                onClick={() => onToggleBooleanFilter('currentStockoutOnly')}
              />
            </div>
          </div>
        </div>

        {view === 'short' && (
          <div className="four-country-replenishment-filter-quick-row">
            <div className="four-country-replenishment-filter-group">
              <span className="four-country-replenishment-filter-label">预估范围</span>
              <div className="four-country-replenishment-filter-chips">
                {(
                  [
                    [
                      'peak',
                      snapshot.judgmentDates
                        ? '只看到仓日前断货'
                        : `撑不到 ${snapshot.cutDate.slice(5)}`,
                    ],
                    ['now', '当前缺货'],
                    ['all', '全部保留SKU'],
                  ] as const
                ).map(([key, label]) => (
                  <Tier3FilterCapsule
                    key={key}
                    label={label}
                    active={shortMode === key}
                    isDefault={key === 'peak'}
                    onClick={() => onShortModeChange(key)}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {(advancedOpen || mobileFilterOpen) && (
          <div
            className={`four-country-replenishment-advanced-panel ${
              advancedOpen ? 'is-desktop-open' : 'is-mobile-only'
            }`}
          >
            <div className="four-country-replenishment-filter-row">
              <span className="four-country-replenishment-filter-label">库存分组</span>
              <div className="four-country-replenishment-filter-chips">
                {FOUR_COUNTRY_GROUPS.map(([key, label]) => (
                  <Tier3FilterCapsule
                    key={key}
                    label={label}
                    count={facetCounts.groups.get(key)}
                    active={filters.group === key}
                    isDefault={key === 'all'}
                    onClick={() => onChangeFilter('group', key)}
                  />
                ))}
              </div>
            </div>

            {FOUR_COUNTRY_SECONDARY_TIERS.some(
              (tier) => (facetCounts.tiers.get(tier) ?? 0) > 0 || filters.tier === tier,
            ) && (
              <div className="four-country-replenishment-filter-row">
                <span className="four-country-replenishment-filter-label">补充定位</span>
                <div className="four-country-replenishment-filter-chips">
                  {FOUR_COUNTRY_SECONDARY_TIERS.filter(
                    (tier) => (facetCounts.tiers.get(tier) ?? 0) > 0 || filters.tier === tier,
                  ).map((tier) => (
                    <Tier3FilterCapsule
                      key={tier}
                      label={tier}
                      count={facetCounts.tiers.get(tier)}
                      active={filters.tier === tier}
                      onClick={() => onChangeFilter('tier', tier)}
                    />
                  ))}
                </div>
              </div>
            )}

            {view === 'new' && (
              <div className="four-country-replenishment-filter-row">
                <span className="four-country-replenishment-filter-label">新品范围</span>
                <div className="four-country-replenishment-filter-chips">
                  {(['all', '池内新品', '池外新品', 'overdue'] as const).map((key) => (
                    <Tier3FilterCapsule
                      key={key}
                      label={key === 'all' ? '全部新品' : key === 'overdue' ? '逾期出货' : key}
                      active={newMode === key}
                      isDefault={key === 'all'}
                      onClick={() => onNewModeChange(key)}
                    />
                  ))}
                </div>
              </div>
            )}

            {view === 'pool' && (
              <div className="four-country-replenishment-filter-row">
                <span className="four-country-replenishment-filter-label">余池原因</span>
                <div className="four-country-replenishment-filter-chips">
                  {(['left', 'all', '四国全淘汰', '四国都不缺', '部分分完剩余', '待复核或暂停'] as const).map(
                    (key) => (
                      <Tier3FilterCapsule
                        key={key}
                        label={key === 'left' ? '还有余量' : key === 'all' ? '全部主池SKU' : key}
                        active={poolMode === key}
                        isDefault={key === 'left'}
                        onClick={() => onPoolModeChange(key)}
                      />
                    ),
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {mobileFilterOpen && (
          <div className="fcr-mobile-legend-box" role="note" aria-label="图例与最早到仓日">
            <div className="fcr-mobile-legend-bands">
              <span data-band="safe">充足(≥30天)</span>
              <span data-band="warning">告急(&lt;30天)</span>
              <span data-band="out">断货</span>
              <span data-band="unknown">无销量/淘汰</span>
              <span className="fcr-legend-rhythm">虚线：V10 补货节奏轨</span>
            </div>
            <div className="fcr-mobile-legend-dates">
              {snapshot.judgmentDates ? '最早到仓日' : '判断日'}：{judgmentLabel}
            </div>
          </div>
        )}
      </OperationalPanel>
    </div>
  );
}
