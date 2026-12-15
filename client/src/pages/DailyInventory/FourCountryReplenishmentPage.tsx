import { useEffect, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { Link } from 'react-router-dom';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import { fourCountryReplenishmentJudgmentDate } from '@shared/four-country-replenishment-board-presentation';
import type { FourCountryReplenishmentSnapshot } from '@shared/replenishment-v9';
import { formatDisplayStyleCode } from '@shared/style-code-format';
import {
  OperationalEmptyState,
  OperationalPage,
  OperationalPageHeader,
  OperationalPanel,
  OperationalPanelHeader,
} from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import { HudStatusBadge } from '@/components/ui/HudStatusBadge';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import { PositionBadge } from './four-country-replenishment/components/TierPositionBadge';
import { FourCountryReplenishmentDetail } from './FourCountryReplenishmentDetail';
import { FOUR_COUNTRY_INDONESIA_HOLD_STYLES } from './four-country-replenishment-display-status';
import type { CountryScope, Item } from './types';
import { BoardTabsAndToolbar } from './four-country-replenishment/components/BoardTabsAndToolbar';
import { ControlTowerHeader } from './four-country-replenishment/components/ControlTowerHeader';
import { StyleCardGrid, StyleProductThumb } from './four-country-replenishment/components/StyleCardGrid';
import {
  StyleDetailCountryPanel,
  StyleDetailDrawer,
} from './four-country-replenishment/components/StyleDetailDrawer';
import {
  GranularitySwitch,
  VirtualizedColorSummaryTable,
  VirtualizedNewShipmentTable,
  VirtualizedPlanTable,
  VirtualizedPoolTable,
  VirtualizedStyleSummaryTable,
  VirtualizedWarningTable,
  fourCountryReplenishmentEntryKey,
} from './four-country-replenishment/components/VirtualizedBoardTables';
import {
  CARD_BATCH_SIZE,
  FIRST_FOLD_DEFER_THRESHOLD,
  SHORT_BATCH_SIZE,
  useFourCountryBoardState,
} from './four-country-replenishment/hooks/useFourCountryBoardState';
import type { FourCountryReplenishmentBoardTab, FourCountryReplenishmentShortMode, FourCountryReplenishmentStyleView } from './four-country-replenishment/types';
import {
  formatBoardNumber,
  fourCountryReplenishmentIsShortEntry,
  hasCompatibleFourCountryReplenishmentBoard,
} from './four-country-replenishment/utils/board-selectors';
import './four-country-replenishment/styles.css';

function ShortStyleBlock({
  style,
  snapshot,
  active,
  shortMode = 'peak',
}: {
  style: FourCountryReplenishmentStyleView;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  shortMode?: FourCountryReplenishmentShortMode;
}) {
  const [open, setOpen] = useState(false);
  const value = style.countries[0];
  const displayStyle = formatDisplayStyleCode(style.styleCode);
  const shortCount = value.rows.filter((row) =>
    fourCountryReplenishmentIsShortEntry({ row, country: value.country }, shortMode),
  ).length;
  const maxDays = Math.max(
    0,
    ...value.rows.map((row) => row.countries[value.country].boardMetrics?.cutStockoutDays ?? 0),
  );

  return (
    <details
      className="four-country-replenishment-short-block"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <StyleProductThumb src={style.image} styleCode={style.styleCode} />
        <strong>{displayStyle}</strong>
        <PositionBadge tier={value.metrics.tiers.join('/')} mini />
        <span>
          {decisionCountryByCode(value.country).name} · {style.category} · 会断货 {shortCount}/
          {style.rows.length} 个 SKU
        </span>
        <HudStatusBadge variant={maxDays > 0 ? 'alarm' : 'neutral'} status={`最多缺 ${maxDays} 天`} />
        <span className="four-country-replenishment-short-toggle" />
      </summary>
      {open && (
        <div className="four-country-replenishment-country-grid" data-single="true">
          {style.countries.map((countryView) => (
            <StyleDetailCountryPanel
              key={countryView.country}
              value={countryView}
              snapshot={snapshot}
              active={active}
            />
          ))}
        </div>
      )}
    </details>
  );
}

type FourCountryReplenishmentPageProps = {
  snapshot?: FourCountryReplenishmentSnapshot;
  items: readonly Item[];
  countryScope: CountryScope;
  isActive?: boolean;
  onSelectSummary?: () => void;
};

export default function FourCountryReplenishmentPage(props: FourCountryReplenishmentPageProps) {
  const { snapshot, countryScope, onSelectSummary } = props;

  if (countryScope === 'vietnam') {
    return (
      <OperationalPage className="four-country-replenishment-page">
        <OperationalPageHeader
          eyebrow="补货计划"
          title="四国补货"
          description="四国补货仅面向泰 / 菲 / 印 / 马计算；越南站点保持独立观察，不改变四国分货与下单结论"
        />
        <OperationalPanel>
          <OperationalEmptyState>
            <h2>越南站点暂不参与四国补货测算</h2>
            <p>
              当前越南已接入日常库销同步、全球汇总、运营工作台、原始数据、定位/比例维护与 Excel 导出；
              四国补货保持泰、菲、印、马独立计算与零漂移。
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {onSelectSummary && (
                <Button type="button" className="fcr-btn-tier1" onClick={onSelectSummary}>
                  切换回汇总视图
                </Button>
              )}
              <Button asChild variant="outline" className="fcr-btn-tier2">
                <Link to={INVENTORY_ROUTES.operations}>前往运营工作台查看越南库存</Link>
              </Button>
            </div>
          </OperationalEmptyState>
        </OperationalPanel>
      </OperationalPage>
    );
  }

  if (!snapshot || snapshot.status !== 'ready' || !hasCompatibleFourCountryReplenishmentBoard(snapshot)) {
    const isIncompleteReadySnapshot = snapshot?.status === 'ready';
    return (
      <OperationalPage className="four-country-replenishment-page">
        <OperationalPageHeader
          eyebrow="补货计划"
          title="四国补货"
          description="请先在数据同步控制台完成一次全量V10快照同步，生成最新四国分货与下单建议"
        />
        <OperationalPanel>
          <OperationalEmptyState>
            <h2>{isIncompleteReadySnapshot ? '当前为历史或不完整快照' : '当前尚无就绪的四国补货 V10 快照'}</h2>
            <p>
              {isIncompleteReadySnapshot
                ? '当前快照缺少最新 V10 看板指标，请前往数据同步页执行完整同步刷新，避免以零值误判分货与断货预警。'
                : '请前往数据同步页执行完整同步，系统将自动计算泰、菲、印、马四站分货计划与断货预警。'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button asChild variant="outline" className="fcr-btn-tier1">
                <Link to={INVENTORY_ROUTES.admin}>前往数据同步页</Link>
              </Button>
            </div>
          </OperationalEmptyState>
        </OperationalPanel>
      </OperationalPage>
    );
  }

  return <FourCountryReplenishmentReadyPage {...props} countryScope={countryScope} snapshot={snapshot} />;
}

function FourCountryReplenishmentReadyPage({
  snapshot,
  items,
  countryScope,
  isActive = true,
}: FourCountryReplenishmentPageProps & {
  snapshot: FourCountryReplenishmentSnapshot;
  countryScope: Exclude<CountryScope, 'vietnam'>;
}) {
  const state = useFourCountryBoardState({
    snapshot,
    items,
    countryScope,
    isActive,
  });

  const cardsSentinelRef = useRef<HTMLDivElement>(null);
  const shortSentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isActive || state.view !== 'cards' || state.visibleCardCount >= state.styles.length) {
      return undefined;
    }
    const target = cardsSentinelRef.current;
    if (!target || typeof IntersectionObserver !== 'function') return undefined;
    const observer = new IntersectionObserver(
      (entriesList) => {
        if (entriesList.some((entry) => entry.isIntersecting)) {
          state.setVisibleCardCount((prev) => Math.min(state.styles.length, prev + CARD_BATCH_SIZE));
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [isActive, state.view, state.visibleCardCount, state.styles.length, state.setVisibleCardCount]);

  useEffect(() => {
    if (!isActive || state.view !== 'short' || state.visibleShortCount >= state.shortStyles.length) {
      return undefined;
    }
    const target = shortSentinelRef.current;
    if (!target || typeof IntersectionObserver !== 'function') return undefined;
    const observer = new IntersectionObserver(
      (entriesList) => {
        if (entriesList.some((entry) => entry.isIntersecting)) {
          state.setVisibleShortCount((prev) =>
            Math.min(state.shortStyles.length, prev + SHORT_BATCH_SIZE),
          );
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [isActive, state.view, state.visibleShortCount, state.shortStyles.length, state.setVisibleShortCount]);

  const judgmentLabel = snapshot.judgmentDates
    ? state.countries
        .map(
          (country) =>
            `${decisionCountryByCode(country).name} ${fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5)}`,
        )
        .join(' · ')
    : snapshot.cutDate;

  const { skuDetail } = state;

  return (
    <OperationalPage className="four-country-replenishment-page">
      <ControlTowerHeader
        snapshot={snapshot}
        countries={state.countries}
        kpis={state.controlTowerKpis}
        facetCounts={state.facetCounts}
        view={state.view}
        activeWarning={state.filters.warning}
        onSelectWarning={(warning) => state.changeFilter('warning', warning)}
        onSelectTab={state.setView}
        onSelectPlanSubView={state.setPlanSubView}
        exporting={state.exporting}
        exportDisabled={!state.displayedEntries.length && !(state.view === 'new' && state.shipments.length)}
        includeSimulationExport={state.includeSimulationExport}
        onToggleSimulationExport={state.setIncludeSimulationExport}
        onExport={(includeSim) => void state.exportData(includeSim)}
      />

      <Tabs.Root
        value={state.view}
        onValueChange={(next) => {
          state.setView(next as FourCountryReplenishmentBoardTab);
          state.setSelectedSku(undefined);
        }}
      >
        <BoardTabsAndToolbar
          snapshot={snapshot}
          countries={state.countries}
          countryScope={countryScope}
          localCountry={state.localCountry}
          onLocalCountryChange={state.setLocalCountry}
          view={state.view}
          countByTab={state.countByTab}
          filters={state.filters}
          facetCounts={state.facetCounts}
          sortOrder={state.sortOrder}
          onSortOrderChange={state.setSortOrder}
          onChangeFilter={state.changeFilter}
          onToggleBooleanFilter={state.toggleBooleanFilter}
          advancedOpen={state.advancedOpen}
          onToggleAdvanced={() => state.setAdvancedOpen((prev) => !prev)}
          hasAdvancedActive={state.hasAdvancedActive}
          activeFilterCount={state.activeFilterCount}
          onResetFilters={state.resetFilters}
          shortMode={state.shortMode}
          onShortModeChange={state.setShortMode}
          poolMode={state.poolMode}
          onPoolModeChange={state.setPoolMode}
          newMode={state.newMode}
          onNewModeChange={state.setNewMode}
          planSubView={state.planSubView}
          onPlanSubViewChange={state.setPlanSubView}
        />

        <Tabs.Content value="cards" className="four-country-replenishment-tab-content">
          <StyleCardGrid
            styles={state.renderedCardStyles}
            totalCount={state.styles.length}
            visibleCount={state.visibleCardCount}
            snapshot={snapshot}
            active={isActive}
            firstFoldDeferThreshold={FIRST_FOLD_DEFER_THRESHOLD}
            batchSize={CARD_BATCH_SIZE}
            sentinelRef={cardsSentinelRef}
            onOpenStyle={(styleCode, trigger) => state.openStyleDetail(styleCode, { trigger })}
            onLoadMore={() =>
              state.setVisibleCardCount((prev) => Math.min(state.styles.length, prev + CARD_BATCH_SIZE))
            }
            onLoadAll={() => state.setVisibleCardCount(state.styles.length)}
          />
        </Tabs.Content>

        <Tabs.Content value="warnings" className="four-country-replenishment-tab-content">
          <OperationalPanel>
            <div className="four-country-replenishment-table-toolbar">
              <OperationalPanelHeader
                title="预警清单"
                metric={`${state.warningActionCount} 项五类预警 · ${state.warningEntries.length} 条 SKU × 国家（含特殊情况及复核）`}
              />
              <GranularitySwitch
                value={state.tableGranularity}
                onChange={state.setTableGranularity}
                counts={state.granularityCounts}
              />
            </div>
            {state.tableGranularity === 'style' ? (
              <VirtualizedStyleSummaryTable
                rows={state.styleTableRows}
                onSelectStyle={(styleCode, country, trigger) =>
                  state.openStyleDetail(styleCode, { country, color: null, trigger })
                }
              />
            ) : state.tableGranularity === 'color' ? (
              <VirtualizedColorSummaryTable
                rows={state.colorTableRows}
                onSelectColor={(styleCode, color, country, trigger) =>
                  state.openStyleDetail(styleCode, { country, color, trigger })
                }
              />
            ) : (
              <VirtualizedWarningTable
                entries={state.warningEntries}
                snapshot={snapshot}
                onSelectEntry={(entry, trigger) =>
                  state.openStyleDetail(entry.row.styleCode, {
                    country: entry.country,
                    color: entry.row.color,
                    sku: entry.row.sku,
                    trigger,
                  })
                }
              />
            )}
          </OperationalPanel>
        </Tabs.Content>

        <Tabs.Content value="short" className="four-country-replenishment-tab-content">
          <p className="four-country-replenishment-muted">
            {state.shortEntries.length} 条 SKU × 国家 · {state.shortStyles.length} 个款号 × 国家。按单 SKU 累计缺货天数最大值排序。判断日：{judgmentLabel}。
          </p>
          {state.renderedShortStyles.map((style) => (
            <ShortStyleBlock
              key={`${style.styleCode}:${style.countries[0].country}`}
              style={style}
              snapshot={snapshot}
              active={isActive}
              shortMode={state.shortMode}
            />
          ))}
          {state.visibleShortCount < state.shortStyles.length && (
            <div ref={shortSentinelRef} className="four-country-replenishment-load-more">
              <span>
                已渲染 {state.renderedShortStyles.length} / {state.shortStyles.length} 组
              </span>
              <Button
                type="button"
                variant="outline"
                className="fcr-btn-tier2"
                onClick={() =>
                  state.setVisibleShortCount((prev) =>
                    Math.min(state.shortStyles.length, prev + SHORT_BATCH_SIZE),
                  )
                }
              >
                继续加载更多（剩余 {state.shortStyles.length - state.visibleShortCount} 组）
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="fcr-btn-tier2"
                onClick={() => state.setVisibleShortCount(state.shortStyles.length)}
              >
                展开全部
              </Button>
            </div>
          )}
        </Tabs.Content>

        <Tabs.Content value="new" className="four-country-replenishment-tab-content">
          <p className="four-country-replenishment-muted">
            {new Set(state.shipments.map((row) => row.sku)).size} 个新品 SKU · {state.shipments.length} 个批次 · 待出货{' '}
            {formatBoardNumber(
              state.shipments.reduce((sum, row) => sum + row.quantity, 0),
              1,
            )}{' '}
            双。新品独立于主生产池测算；原销售源中没有此 SKU 的标为池外新品。
          </p>
          <OperationalPanel>
            <VirtualizedNewShipmentTable rows={state.shipments} countries={state.countries} />
          </OperationalPanel>
        </Tabs.Content>

        <Tabs.Content value="pool" className="four-country-replenishment-tab-content">
          <p className="four-country-replenishment-muted">
            {state.poolRows.length} SKU · 池量{' '}
            {formatBoardNumber(
              state.poolRows.reduce((sum, row) => sum + row.production.totalQuantity, 0),
              1,
            )}{' '}
            · 留池{' '}
            {formatBoardNumber(
              state.poolRows.reduce((sum, row) => sum + row.production.unallocatedQuantity, 0),
              1,
            )}{' '}
            双。余池为四国共享池，国家筛选限制 SKU 范围，四国分配列保留用于核对守恒。
          </p>
          <OperationalPanel>
            <VirtualizedPoolTable
              rows={state.poolRows}
              onStyle={(styleCode, trigger) => state.openStyleDetail(styleCode, { trigger })}
            />
          </OperationalPanel>
        </Tabs.Content>

        <Tabs.Content value="plan" className="four-country-replenishment-tab-content">
          <OperationalPanel>
            <div className="four-country-replenishment-table-toolbar">
              <OperationalPanelHeader
                title={state.planSubView === 'allocation' ? '分货与下单计划 · 批次分货' : '分货与下单计划 · 下单建议'}
                metric={`${state.granularityCounts.style} 款×国 · ${state.granularityCounts.color} 色×国 · ${state.granularityCounts.sku} SKU×国`}
              />
              <GranularitySwitch
                value={state.tableGranularity}
                onChange={state.setTableGranularity}
                counts={state.granularityCounts}
              />
            </div>
            {state.tableGranularity === 'style' ? (
              <VirtualizedStyleSummaryTable
                rows={state.styleTableRows}
                onSelectStyle={(styleCode, country, trigger) =>
                  state.openStyleDetail(styleCode, { country, color: null, trigger })
                }
              />
            ) : state.tableGranularity === 'color' ? (
              <VirtualizedColorSummaryTable
                rows={state.colorTableRows}
                onSelectColor={(styleCode, color, country, trigger) =>
                  state.openStyleDetail(styleCode, { country, color, trigger })
                }
              />
            ) : (
              <VirtualizedPlanTable
                entries={state.entries}
                view={state.planSubView}
                onSelectEntry={(entry, trigger) =>
                  state.openStyleDetail(entry.row.styleCode, {
                    country: entry.country,
                    color: entry.row.color,
                    sku: entry.row.sku,
                    trigger,
                  })
                }
              />
            )}
          </OperationalPanel>
        </Tabs.Content>

        {state.recordCount === 0 && (
          <OperationalPanel>
            <OperationalEmptyState>没有符合当前筛选的结果，可清空页内筛选查看。</OperationalEmptyState>
          </OperationalPanel>
        )}

        <p className="four-country-replenishment-result-count">共 {state.recordCount} 项 · 连续滚动查看</p>
      </Tabs.Root>

      {state.selectedStyleView && isActive && (
        <StyleDetailDrawer
          key={`${state.selectedStyleView.styleCode}:${state.selectedInitialCountry ?? 'default'}:${
            state.selectedInitialColor ?? 'all'
          }:${state.selectedInitialSku ?? 'none'}:${snapshot.version}`}
          style={state.selectedStyleView}
          snapshot={snapshot}
          active={isActive}
          returnFocusTo={state.styleTriggerRef.current}
          initialCountry={
            state.selectedInitialCountry ??
            (countryScope === 'summary'
              ? state.localCountry === 'all'
                ? 'all'
                : state.localCountry
              : countryScope === 'thai'
                ? 'TH'
                : countryScope === 'philippines'
                  ? 'PH'
                  : countryScope === 'indonesia'
                    ? 'ID'
                    : 'MY')
          }
          initialColor={state.selectedInitialColor}
          initialSku={state.selectedInitialSku}
          onClose={state.closeStyleDetail}
        />
      )}

      {skuDetail && isActive && <FourCountryReplenishmentDetail key={`${fourCountryReplenishmentEntryKey(skuDetail)}:${snapshot.version}`} snapshot={snapshot} row={skuDetail.row} country={skuDetail.country} active={isActive} open={isActive} onClose={() => state.setSelectedSku(undefined)} onOpenStyleDetail={(styleCode, options) => state.openStyleDetail(styleCode, options)} />}

      <details className="four-country-replenishment-source-note">
        <summary>V10 口径、双轨模拟与下单说明</summary>
        <p>
          快照版本 {snapshot.version}；规则 {snapshot.ruleVersion}。
          {snapshot.judgmentDates &&
            ' 最早到仓日按库存基准日加生产及各国物流天数计算；模拟从基准日开始至预测期末。'}
          款/色合并池允许组内调剂，SKU 风险不调剂；V10 补货节奏轨按月度目标形态与计划轨择优，印尼冻结 {FOUR_COUNTRY_INDONESIA_HOLD_STYLES.join('、')} 共 {FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length} 款，表 5B 出货日以预计出货日期为准；可点击右上角「前往补货下单」进入 6 阶段工作流建批同步。
        </p>
        <ul>
          {snapshot.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      </details>
    </OperationalPage>
  );
}
