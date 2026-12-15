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
import { useLocale } from '@/i18n';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import { getFourCountryTargetTooLowLabel } from '../../four-country-replenishment-display-status';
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
  const { isEn, t, tf, td, tc } = useLocale();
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
            `${tc(decisionCountryByCode(country).name)} ${fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5)}`,
        )
        .join(' · ')
    : snapshot.cutDate;

  const boardTabLabel = (key: FourCountryReplenishmentBoardTab, fallback: string) => {
    switch (key) {
      case 'cards':
        return t('款号卡片', 'Style Cards');
      case 'warnings':
        return t('预警清单', 'Alert List');
      case 'short':
        return t('断货预估', 'Stockout Forecast');
      case 'new':
        return t('新品待出货', 'New Shipments');
      case 'pool':
        return t('生产池余量', 'Production Pool');
      case 'plan':
        return t('分货与下单计划', 'Alloc & Order Plan');
      default:
        return fallback;
    }
  };

  const tabCountUnitLabel = (key: FourCountryReplenishmentBoardTab) => {
    switch (key) {
      case 'cards':
        return t('款号', 'Styles');
      case 'warnings':
        return t('五类预警项，同一SKU可计多项', '5 alert categories; one SKU may count multiple');
      case 'short':
      case 'plan':
        return t('SKU × 国家', 'SKU × Site');
      case 'new':
        return t('新品SKU', 'New SKUs');
      case 'pool':
        return t('主池SKU', 'Pool SKUs');
      default:
        return TAB_COUNT_UNITS[key];
    }
  };

  const sortLabel = (key: string, fallback: string) => {
    switch (key) {
      case 'risk':
        return t('断货风险优先', 'Stockout Risk');
      case 'lost':
      case 'lostSales':
        return t('丢单最多', 'Lost Sales');
      case 'orders':
        return t('V10 建议下单优先', 'V10 Order Qty');
      case 'stock':
        return t('本地库存优先', 'Local Stock');
      case 'sales':
        return t('近30天销量优先', '30d Sales');
      default:
        return td(fallback);
    }
  };

  const statusLabel = (key: string, fallback: string) => {
    switch (key) {
      case 'all':
        return t('全部状态', 'All Statuses');
      case 'now':
        return t('当前缺货', 'Currently Out');
      case 'soon':
        return t('到仓前断货', 'Pre-Arrival Out');
      case 'safe':
        return t('不断货', 'No Stockout');
      default:
        return td(fallback);
    }
  };

  const groupLabel = (key: string, fallback: string) => {
    switch (key) {
      case 'all':
        return t('全部分组', 'All Groups');
      case 'action':
        return t('重点关注', 'Action Needed');
      case 'growth':
        return t('成长起量', 'Growth');
      case 'observe':
        return t('平稳观察', 'Watch');
      case 'clear':
        return t('尾货清理', 'Clearance');
      default:
        return td(fallback);
    }
  };

  const newModeLabel = (key: 'all' | '池内新品' | '池外新品' | 'overdue') => {
    switch (key) {
      case 'all':
        return t('全部新品', 'All New');
      case '池内新品':
        return t('池内新品', 'In-Pool New');
      case '池外新品':
        return t('池外新品', 'Off-Pool New');
      case 'overdue':
        return t('逾期出货', 'Overdue Shipment');
    }
  };

  const poolModeLabel = (
    key: 'left' | 'all' | '四国全淘汰' | '四国都不缺' | '部分分完剩余' | '待复核或暂停',
  ) => {
    switch (key) {
      case 'left':
        return t('还有余量', 'With Remaining');
      case 'all':
        return t('全部主池SKU', 'All Pool SKUs');
      case '四国全淘汰':
        return t('四国全淘汰', 'All 4 Sites Eliminated');
      case '四国都不缺':
        return t('四国都不缺', 'No Shortage in 4 Sites');
      case '部分分完剩余':
        return t('部分分完剩余', 'Partially Allocated');
      case '待复核或暂停':
        return t('待复核或暂停', 'Review / Paused');
    }
  };

  return (
    <div className="four-country-replenishment-sticky-controls fcr-sticky-bar">
      <div className="fcr-tabs-and-country-row">
        <Tabs.List
          ref={boardTabsRef}
          className="four-country-replenishment-tabs four-country-replenishment-board-tabs"
          aria-label={t('补货主视图', 'Replenishment Main Views')}
        >
          {BOARD_TABS.map(([key, label]) => (
            <Tabs.Trigger key={key} value={key}>
              {boardTabLabel(key, label)}
              <span title={tabCountUnitLabel(key)}>{countByTab[key]}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {/* 顶栏处于「汇总」模式时提供跨 Tab 持久的 4 国快捷胶囊 */}
        {countryScope === 'summary' && (
          <div
            ref={countryPillsRef}
            className="fcr-persistent-country-pills"
            role="group"
            aria-label={t('汇总下国家快捷切换', 'Quick Site Filter under Summary')}
          >
            <Tier3FilterCapsule
              label={t('四国汇总', '4-Site Summary')}
              active={localCountry === 'all'}
              isDefault
              onClick={() => onLocalCountryChange('all')}
            />
            {REPLENISHMENT_V9_COUNTRIES.map((country) => (
              <Tier3FilterCapsule
                key={country}
                label={tc(decisionCountryByCode(country).name)}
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
                aria-label={t('搜索款号、SKU、颜色或品类', 'Search style, SKU, color, or category')}
                placeholder={t('搜索款号（含asT）、SKU、颜色或品类', 'Search style (incl. asT), SKU, color, or category')}
                value={filters.search}
                onChange={(event) => onChangeFilter('search', event.target.value)}
                className="four-country-replenishment-search-input"
              />
              {filters.search && (
                <button
                  type="button"
                  aria-label={t('清空搜索', 'Clear search')}
                  title={t('清空搜索', 'Clear search')}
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
                  options={FOUR_COUNTRY_SORTS.map(([key, label]) => ({
                    key,
                    label: sortLabel(key, label),
                    shortLabel: sortLabel(key, label),
                  }))}
                  onChange={(value) =>
                    onChangeFilter('sort', value as FourCountryReplenishmentPageFilters['sort'])
                  }
                />
              </div>
            )}

            {view === 'plan' && (
              <div className="fcr-plan-subswitch" role="group" aria-label={t('分货与下单切换', 'Switch Allocation & Order Plan')}>
                <button
                  type="button"
                  className="fcr-plan-subswitch-btn"
                  data-active={planSubView === 'allocation'}
                  aria-pressed={planSubView === 'allocation'}
                  onClick={() => onPlanSubViewChange('allocation')}
                >
                  {t('按批次分货', 'By Allocation Batch')}
                </button>
                <button
                  type="button"
                  className="fcr-plan-subswitch-btn"
                  data-active={planSubView === 'orders'}
                  aria-pressed={planSubView === 'orders'}
                  onClick={() => onPlanSubViewChange('orders')}
                >
                  {t('按下单计划', 'By Order Plan')}
                </button>
              </div>
            )}
          </div>

          <div className="four-country-replenishment-filter-right-tools">
            {view === 'plan' && (
              <Button asChild variant="outline" className="fcr-btn-tier2">
                <Link to={INVENTORY_ROUTES.replenishmentWorkflow}>
                  <ClipboardList className="fcr-btn-icon" aria-hidden="true" />
                  <span>{t('去工作流建批下单', 'Create Batch in Workflow')}</span>
                </Link>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              className="fcr-mobile-filter-toggle fcr-btn-tier2"
              data-active={mobileFilterOpen || mobileDrawerFilterCount > 0}
              aria-expanded={mobileFilterOpen}
              aria-label={t('筛选条件', 'Filters')}
              onClick={() => setMobileFilterOpen((prev) => !prev)}
            >
              <Filter className="four-country-replenishment-tool-icon" aria-hidden="true" />
              <span>{t('筛选', 'Filters')}</span>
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
              <span>{t('高级筛选', 'More Filters')}</span>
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
              <span>{t('重置筛选', 'Reset')}</span>
              {activeFilterCount > 0 && (
                <span className="four-country-replenishment-count-pill">{activeFilterCount}</span>
              )}
            </Button>
          </div>
        </div>

        {/* 断货状态 + 定位 + V10 快筛 */}
        <div className="four-country-replenishment-filter-quick-row">
          <div className="four-country-replenishment-filter-group">
            <span className="four-country-replenishment-filter-label">{t('断货状态', 'Stockout')}</span>
            <div className="four-country-replenishment-filter-chips">
              {FOUR_COUNTRY_STATUSES.map(([key, label]) => (
                <Tier3FilterCapsule
                  key={key}
                  label={statusLabel(key, label)}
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
            <span className="four-country-replenishment-filter-label">{t('定位', 'Tier')}</span>
            <div className="four-country-replenishment-filter-chips">
              {FOUR_COUNTRY_CORE_TIERS.map((tier) => (
                <Tier3FilterCapsule
                  key={tier}
                  label={tier === 'all' ? t('全部定位', 'All Tiers') : td(tier)}
                  count={facetCounts.tiers.get(tier)}
                  active={filters.tier === tier}
                  isDefault={tier === 'all'}
                  onClick={() => onChangeFilter('tier', tier)}
                />
              ))}
            </div>
          </div>

          <div className="four-country-replenishment-filter-divider" />

          <div className="four-country-replenishment-filter-group" aria-label={t('V10 风险快筛', 'V10 Quick Filters')}>
            <span className="four-country-replenishment-filter-label">{t('V10快筛', 'V10 Quick')}</span>
            <div className="four-country-replenishment-filter-chips">
              <Tier3FilterCapsule
                label={getFourCountryTargetTooLowLabel()}
                count={facetCounts.targetTooLow}
                active={Boolean(filters.targetTooLowOnly)}
                tone="warning"
                onClick={() => onToggleBooleanFilter('targetTooLowOnly')}
              />
              <Tier3FilterCapsule
                label={t('6档高危(<60天)', 'Critical (<60d)')}
                count={facetCounts.waterfallDanger}
                active={Boolean(filters.waterfallDangerOnly)}
                tone="danger"
                onClick={() => onToggleBooleanFilter('waterfallDangerOnly')}
              />
              <Tier3FilterCapsule
                label={t('当前已断货', 'Currently Out')}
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
              <span className="four-country-replenishment-filter-label">{t('预估范围', 'Forecast Scope')}</span>
              <div className="four-country-replenishment-filter-chips">
                {(
                  [
                    [
                      'peak',
                      snapshot.judgmentDates
                        ? t('只看到仓日前断货', 'Pre-Arrival Stockout Only')
                        : tf('撑不到 {date}', 'Runs Out Before {date}', { date: snapshot.cutDate.slice(5) }),
                    ],
                    ['now', t('当前缺货', 'Currently Out')],
                    ['all', t('全部保留SKU', 'All Retained SKUs')],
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
              <span className="four-country-replenishment-filter-label">{t('库存分组', 'Group')}</span>
              <div className="four-country-replenishment-filter-chips">
                {FOUR_COUNTRY_GROUPS.map(([key, label]) => (
                  <Tier3FilterCapsule
                    key={key}
                    label={groupLabel(key, label)}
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
                <span className="four-country-replenishment-filter-label">{t('补充定位', 'Other Tiers')}</span>
                <div className="four-country-replenishment-filter-chips">
                  {FOUR_COUNTRY_SECONDARY_TIERS.filter(
                    (tier) => (facetCounts.tiers.get(tier) ?? 0) > 0 || filters.tier === tier,
                  ).map((tier) => (
                    <Tier3FilterCapsule
                      key={tier}
                      label={td(tier)}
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
                <span className="four-country-replenishment-filter-label">{t('新品范围', 'New Scope')}</span>
                <div className="four-country-replenishment-filter-chips">
                  {(['all', '池内新品', '池外新品', 'overdue'] as const).map((key) => (
                    <Tier3FilterCapsule
                      key={key}
                      label={newModeLabel(key)}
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
                <span className="four-country-replenishment-filter-label">{t('余池原因', 'Pool Reason')}</span>
                <div className="four-country-replenishment-filter-chips">
                  {(['left', 'all', '四国全淘汰', '四国都不缺', '部分分完剩余', '待复核或暂停'] as const).map(
                    (key) => (
                      <Tier3FilterCapsule
                        key={key}
                        label={poolModeLabel(key)}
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
          <div className="fcr-mobile-legend-box" role="note" aria-label={t('图例与最早到仓日', 'Legend & Earliest Arrival')}>
            <div className="fcr-mobile-legend-bands">
              <span data-band="safe">{t('充足(≥30天)', 'Safe (>=30d)')}</span>
              <span data-band="warning">{t('告急(<30天)', 'Urgent (<30d)')}</span>
              <span data-band="out">{t('断货', 'Stockout')}</span>
              <span data-band="unknown">{t('无销量/淘汰', 'No Sales / Eliminated')}</span>
              <span className="fcr-legend-rhythm">{t('虚线：V10 补货节奏轨', 'Dashed: V10 Replenishment Track')}</span>
            </div>
            <div className="fcr-mobile-legend-dates">
              {snapshot.judgmentDates ? t('最早到仓日', 'Earliest Arrival') : t('判断日', 'Cutoff')}
              {isEn ? ': ' : '：'}
              {judgmentLabel}
            </div>
          </div>
        )}
      </OperationalPanel>
    </div>
  );
}
