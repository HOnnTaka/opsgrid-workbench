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
import { useLocale } from '@/i18n';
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
  const { t, tf, td, tc } = useLocale();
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
          {tc(decisionCountryByCode(value.country).name)} ·{' '}
          {style.category ? td(style.category) : t('未分类', 'Uncategorized')} ·{' '}
          {tf('会断货 {short}/{total} 个 SKU', 'Stockout {short}/{total} SKUs', {
            short: shortCount,
            total: style.rows.length,
          })}
        </span>
        <HudStatusBadge
          variant={maxDays > 0 ? 'alarm' : 'neutral'}
          status={tf('最多缺 {days} 天', 'Max {days}d Out', { days: maxDays })}
        />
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
  const { t } = useLocale();
  const { snapshot, countryScope, onSelectSummary } = props;

  if (countryScope === 'vietnam') {
    return (
      <OperationalPage className="four-country-replenishment-page">
        <OperationalPageHeader
          eyebrow={t('补货计划', 'Replenishment Plan')}
          title={t('四国补货', '4-Site Replenishment')}
          description={t(
            '四国补货仅面向泰 / 菲 / 印 / 马计算；越南站点保持独立观察，不改变四国分货与下单结论',
            '4-Site Replenishment covers TH / PH / ID / MY only; Vietnam is monitored independently without affecting 4-site allocation or order decisions.',
          )}
        />
        <OperationalPanel>
          <OperationalEmptyState>
            <h2>{t('越南站点暂不参与四国补货测算', 'Vietnam Is Excluded from 4-Site Replenishment')}</h2>
            <p>
              {t(
                '当前越南已接入日常库销同步、全球汇总、运营工作台、原始数据、定位/比例维护与 Excel 导出；四国补货保持泰、菲、印、马独立计算与零漂移。',
                'Vietnam already supports daily inventory sync, global summary, operations workbench, raw data, tier/mix maintenance, and Excel export; 4-Site Replenishment computes TH, PH, ID, and MY independently.',
              )}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {onSelectSummary && (
                <Button type="button" className="fcr-btn-tier1" onClick={onSelectSummary}>
                  {t('切换回汇总视图', 'Switch to Summary View')}
                </Button>
              )}
              <Button asChild variant="outline" className="fcr-btn-tier2">
                <Link to={INVENTORY_ROUTES.operations}>{t('前往运营工作台查看越南库存', 'View Vietnam Stock in Workbench')}</Link>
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
          eyebrow={t('补货计划', 'Replenishment Plan')}
          title={t('四国补货', '4-Site Replenishment')}
          description={t(
            '请先在数据同步控制台完成一次全量V10快照同步，生成最新四国分货与下单建议',
            'Run a full V10 snapshot sync in the Data Sync Console first to generate the latest 4-site allocation and order recommendations.',
          )}
        />
        <OperationalPanel>
          <OperationalEmptyState>
            <h2>
              {isIncompleteReadySnapshot
                ? t('当前为历史或不完整快照', 'Legacy or Incomplete Snapshot')
                : t('当前尚无就绪的四国补货 V10 快照', 'No Ready 4-Site Replenishment V10 Snapshot')}
            </h2>
            <p>
              {isIncompleteReadySnapshot
                ? t(
                    '当前快照缺少最新 V10 看板指标，请前往数据同步页执行完整同步刷新，避免以零值误判分货与断货预警。',
                    'The current snapshot lacks the latest V10 board metrics. Run a full sync on the Data Sync page to avoid zero-value misjudgment.',
                  )
                : t(
                    '请前往数据同步页执行完整同步，系统将自动计算泰、菲、印、马四站分货计划与断货预警。',
                    'Run a full sync on the Data Sync page to automatically compute TH, PH, ID, and MY allocation plans and stockout alerts.',
                  )}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button asChild variant="outline" className="fcr-btn-tier1">
                <Link to={INVENTORY_ROUTES.admin}>{t('前往数据同步页', 'Go to Data Sync')}</Link>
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
  const { isEn, t, tf, td, tc } = useLocale();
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
            `${tc(decisionCountryByCode(country).name)} ${fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5)}`,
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
                title={t('预警清单', 'Alert List')}
                metric={tf(
                  '{actions} 项五类预警 · {entries} 条 SKU × 国家（含特殊情况及复核）',
                  '{actions} Alerts · {entries} SKU × Site rows (incl. special cases & reviews)',
                  { actions: state.warningActionCount, entries: state.warningEntries.length },
                )}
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
            {tf(
              '{entries} 条 SKU × 国家 · {styles} 个款号 × 国家。按单 SKU 累计缺货天数最大值排序。判断日：{dates}。',
              '{entries} SKU × Site rows · {styles} Style × Site groups. Sorted by max SKU cumulative stockout days. Cutoff: {dates}.',
              { entries: state.shortEntries.length, styles: state.shortStyles.length, dates: judgmentLabel },
            )}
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
                {tf('已渲染 {loaded} / {total} 组', 'Loaded {loaded} / {total} groups', {
                  loaded: state.renderedShortStyles.length,
                  total: state.shortStyles.length,
                })}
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
                {tf('继续加载更多（剩余 {remaining} 组）', 'Load More ({remaining} groups left)', {
                  remaining: state.shortStyles.length - state.visibleShortCount,
                })}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="fcr-btn-tier2"
                onClick={() => state.setVisibleShortCount(state.shortStyles.length)}
              >
                {t('展开全部', 'Show All')}
              </Button>
            </div>
          )}
        </Tabs.Content>

        <Tabs.Content value="new" className="four-country-replenishment-tab-content">
          <p className="four-country-replenishment-muted">
            {tf(
              '{skus} 个新品 SKU · {batches} 个批次 · 待出货 {qty} 双。新品独立于主生产池测算；原销售源中没有此 SKU 的标为池外新品。',
              '{skus} new SKUs · {batches} batches · {qty} prs pending shipment. New styles are calculated outside the main pool; SKUs absent from sales history are marked Off-Pool New.',
              {
                skus: new Set(state.shipments.map((row) => row.sku)).size,
                batches: state.shipments.length,
                qty: formatBoardNumber(
                  state.shipments.reduce((sum, row) => sum + row.quantity, 0),
                  1,
                ),
              },
            )}
          </p>
          <OperationalPanel>
            <VirtualizedNewShipmentTable rows={state.shipments} countries={state.countries} />
          </OperationalPanel>
        </Tabs.Content>

        <Tabs.Content value="pool" className="four-country-replenishment-tab-content">
          <p className="four-country-replenishment-muted">
            {tf(
              '{skus} SKU · 池量 {total} · 留池 {left} 双。余池为四国共享池，国家筛选限制 SKU 范围，四国分配列保留用于核对守恒。',
              '{skus} SKUs · Pool {total} · Remaining {left} prs. The pool is shared across 4 sites; site filter scopes SKUs while 4-site columns verify allocation balance.',
              {
                skus: state.poolRows.length,
                total: formatBoardNumber(
                  state.poolRows.reduce((sum, row) => sum + row.production.totalQuantity, 0),
                  1,
                ),
                left: formatBoardNumber(
                  state.poolRows.reduce((sum, row) => sum + row.production.unallocatedQuantity, 0),
                  1,
                ),
              },
            )}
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
                title={
                  state.planSubView === 'allocation'
                    ? t('分货与下单计划 · 批次分货', 'Alloc & Order Plan · By Batch')
                    : t('分货与下单计划 · 下单建议', 'Alloc & Order Plan · Order Plan')
                }
                metric={tf(
                  '{styles} 款×国 · {colors} 色×国 · {skus} SKU×国',
                  '{styles} Style×Site · {colors} Color×Site · {skus} SKU×Site',
                  {
                    styles: state.granularityCounts.style,
                    colors: state.granularityCounts.color,
                    skus: state.granularityCounts.sku,
                  },
                )}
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
            <OperationalEmptyState>
              {t('没有符合当前筛选的结果，可清空页内筛选查看。', 'No records match current filters. Reset filters to view all.')}
            </OperationalEmptyState>
          </OperationalPanel>
        )}

        <p className="four-country-replenishment-result-count">
          {tf('共 {count} 项 · 连续滚动查看', '{count} items · Continuous scroll', { count: state.recordCount })}
        </p>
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
        <summary>{t('V10 口径、双轨模拟与下单说明', 'V10 Rules, Dual-Track Simulation & Ordering Notes')}</summary>
        <p>
          {tf('快照版本 {version}；规则 {ruleVersion}。', 'Snapshot {version}; Rule {ruleVersion}.', {
            version: snapshot.version,
            ruleVersion: snapshot.ruleVersion,
          })}
          {snapshot.judgmentDates &&
            t(
              ' 最早到仓日按库存基准日加生产及各国物流天数计算；模拟从基准日开始至预测期末。',
              ' Earliest arrival is calculated from base date plus production and country transit days; simulation runs through forecast horizon.',
            )}
          {tf(
            '款/色合并池允许组内调剂，SKU 风险不调剂；V10 补货节奏轨按月度目标形态与计划轨择优，印尼冻结 {styles} 共 {count} 款，表 5B 出货日以预计出货日期为准；可点击右上角「前往补货下单」进入 6 阶段工作流建批同步。',
            'Style/color pools allow intra-group transfers while SKU risk does not; V10 track selects between monthly target shape and plan track; ID holds {count} styles ({styles}); Table 5B uses Est. Ship Date; click "Go to Order Workflow" at top right to create batches.',
            {
              styles: FOUR_COUNTRY_INDONESIA_HOLD_STYLES.join(isEn ? ', ' : '、'),
              count: FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length,
            },
          )}
        </p>
        <ul>
          {snapshot.issues.map((issue) => (
            <li key={issue}>{td(issue)}</li>
          ))}
        </ul>
      </details>
    </OperationalPage>
  );
}
