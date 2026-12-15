import { useState } from 'react';
import { ChevronDown, ChevronUp, ClipboardCheck, Download, Info, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS, type FourCountryReplenishmentWarningFilter } from '@shared/four-country-replenishment-board';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import { fourCountryReplenishmentJudgmentDate } from '@shared/four-country-replenishment-board-presentation';
import type { FourCountryReplenishmentSnapshot, ReplenishmentV9CountryCode } from '@shared/replenishment-v9';
import { HudStatCard } from '@/components/ui/HudStatCard';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useLocale } from '@/i18n';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import {
  fourCountryReplenishmentWaterfallLabel,
  getFourCountryIndonesiaHoldNote,
  getFourCountryIndonesiaHoldSummary,
} from '../../four-country-replenishment-display-status';
import type {
  FourCountryReplenishmentBoardTab,
  FourCountryReplenishmentControlTowerKpis,
  FourCountryReplenishmentFacetCounts,
  FourCountryReplenishmentPlanSubView,
} from '../types';
import { formatBoardNumber, resolveSnapshotV10MetaSummary } from '../utils/board-selectors';

export interface ControlTowerHeaderProps {
  snapshot: FourCountryReplenishmentSnapshot;
  countries: readonly ReplenishmentV9CountryCode[];
  kpis: FourCountryReplenishmentControlTowerKpis;
  facetCounts: FourCountryReplenishmentFacetCounts;
  view: FourCountryReplenishmentBoardTab;
  activeWarning: FourCountryReplenishmentWarningFilter | 'all';
  onSelectWarning: (warning: FourCountryReplenishmentWarningFilter | 'all') => void;
  onSelectTab: (tab: FourCountryReplenishmentBoardTab) => void;
  onSelectPlanSubView: (sub: FourCountryReplenishmentPlanSubView) => void;
  exporting: boolean;
  exportDisabled: boolean;
  includeSimulationExport: boolean;
  onToggleSimulationExport: (next: boolean) => void;
  onExport: (includeSimulation: boolean) => void;
}

export function ControlTowerHeader({
  snapshot,
  countries,
  kpis,
  facetCounts,
  view,
  activeWarning,
  onSelectWarning,
  onSelectTab,
  onSelectPlanSubView,
  exporting,
  exportDisabled,
  includeSimulationExport,
  onToggleSimulationExport,
  onExport,
}: ControlTowerHeaderProps) {
  const { isEn, t, tf, td, tc } = useLocale();
  const [metaOpen, setMetaOpen] = useState(false);
  const v10Meta = resolveSnapshotV10MetaSummary(snapshot);
  const judgmentLabel = snapshot.judgmentDates
    ? countries
        .map(
          (country) =>
            `${tc(decisionCountryByCode(country).name)} ${fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5)}`,
        )
        .join(' · ')
    : snapshot.cutDate;

  return (
    <section className="fcr-control-tower" aria-label={t('四国补货控制塔概览', '4-Site Replenishment Control Tower Overview')}>
      {/* Layer 1: 紧凑顶栏 + V10 口径胶囊 + 直达下单工作流 + 导出下拉 */}
      <header className="operational-page__header fcr-ct-layer1">
        <div className="fcr-ct-title-block">
          <div className="fcr-ct-title-row">
            <span className="operational-page__eyebrow">{t('补货决策控制塔', 'Replenishment Control Tower')}</span>
            <h1 className="fcr-ct-h1">{t('四国补货', '4-Site Replenishment')}</h1>
            <span
              className={`fcr-v10-mode-pill ${v10Meta.isV10DualTrack ? 'is-dual' : 'is-legacy'}`}
              title={tf('规则版本：{version}', 'Rule Version: {version}', { version: snapshot.ruleVersion })}
            >
              {v10Meta.isV10DualTrack ? t('V10 双轨预测', 'V10 Dual-Track') : t('历史单轨兼容', 'Legacy Single-Track')}
            </span>
            <button
              type="button"
              className={`fcr-mobile-meta-toggle fcr-tier3-pill ${metaOpen ? 'is-active' : ''}`}
              aria-expanded={metaOpen}
              aria-controls="fcr-ct-meta-pills"
              onClick={() => setMetaOpen((prev) => !prev)}
            >
              <Info className="fcr-btn-icon" aria-hidden="true" />
              <span>{t('口径说明', 'Methodology')}</span>
              {metaOpen ? (
                <ChevronUp className="fcr-btn-icon" aria-hidden="true" />
              ) : (
                <ChevronDown className="fcr-btn-icon" aria-hidden="true" />
              )}
            </button>
          </div>
          <div
            id="fcr-ct-meta-pills"
            className={`fcr-ct-meta-pills ${metaOpen ? 'is-mobile-open' : ''}`}
            aria-label={t('V10 口径透传', 'V10 Methodology Metadata')}
          >
            <span className="fcr-meta-pill">
              {tf('基准 {baseDate} → 预测至 {endDate}', 'Base {baseDate} -> Horizon {endDate}', {
                baseDate: snapshot.baseDate,
                endDate: snapshot.endDate,
              })}
            </span>
            <span className="fcr-meta-pill">
              {tf('下单日 {dates}', 'Order Dates {dates}', { dates: snapshot.orderDates.join(' / ') })}
            </span>
            <span
              className="fcr-meta-pill"
              title={t('表 5B 预计出货日期口径，缺省按订单日期+40天推算', 'Table 5B est. shipment date rule; defaults to Order Date + 40d')}
            >
              {v10Meta.shipmentAnchorNote}
            </span>
            <span className="fcr-meta-pill is-hold" title={getFourCountryIndonesiaHoldNote()}>
              {getFourCountryIndonesiaHoldSummary()}
            </span>
            {v10Meta.filledMonthsTotal > 0 && (
              <span
                className="fcr-meta-pill"
                title={t('月目标空缺月份已按 V10 A2 规则使用销量预测兜底', 'Blank monthly targets are filled using forecast sales per V10 A2')}
              >
                {tf('目标空缺销量兜底 {months} 月', 'Target Backfill: {months} mo', {
                  months: v10Meta.filledMonthsTotal,
                })}
              </span>
            )}
            <span
              className="fcr-meta-pill"
              title={tf('规则版本：{version}', 'Rule Version: {version}', { version: snapshot.ruleVersion })}
            >
              {tf('口径 {version}', 'Rule {version}', { version: snapshot.ruleVersion })}
            </span>
          </div>
        </div>

        <div className="fcr-ct-actions">
          <Button asChild className="fcr-btn-tier1">
            <Link to={INVENTORY_ROUTES.replenishmentWorkflow}>
              <ClipboardCheck className="fcr-btn-icon" aria-hidden="true" />
              <span>{t('前往补货下单', 'Go to Order Workflow')}</span>
            </Link>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="fcr-btn-tier2"
                disabled={exporting || exportDisabled}
              >
                <Download className="fcr-btn-icon" aria-hidden="true" />
                <span>{exporting ? t('正在导出...', 'Exporting...') : t('导出当前筛选', 'Export Filtered')}</span>
                <ChevronDown className="fcr-btn-icon" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="fcr-export-menu">
              <DropdownMenuLabel className="fcr-export-menu-label">
                {t('V10 Excel 导出配置（22 款 asT 小写 · 尺码升序）', 'V10 Excel Export Options (22 Styles asT · Size Asc)')}
              </DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={includeSimulationExport}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={(checked) => onToggleSimulationExport(Boolean(checked))}
              >
                <div className="fcr-export-checkbox-copy">
                  <span>{t('包含「库存模拟」逐日明细（第 9 页签）', 'Include Daily Inventory Simulation (Sheet 9)')}</span>
                  <small>{t('默认关闭；勾选后按款色逐日导出，生成耗时较长', 'Off by default; exports daily rows by style-color (slower)')}</small>
                </div>
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={exporting || exportDisabled}
                onClick={() => onExport(includeSimulationExport)}
              >
                <Download className="fcr-btn-icon" aria-hidden="true" />
                <span>
                  {includeSimulationExport
                    ? t('导出完整 9 页签（含逐日模拟）', 'Export Full 9 Sheets (incl. Daily Sim)')
                    : t('导出 8 页签核心分析（推荐快速）', 'Export 8 Core Sheets (Recommended)')}
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Layer 2: 合并型控制塔 KPI 概览卡 + 可点预警摘要胶囊 */}
      <div className="fcr-ct-layer2">
        <div className="fcr-kpi-grid">
          <HudStatCard
            label={t('款号 / 参与 SKU', 'Styles / Active SKUs')}
            value={kpis.styleCount}
            unit={t('款', 'styles')}
            cardType="asset"
            metaText={tf('{skuCount} SKU · {entryCount} 款国项', '{skuCount} SKUs · {entryCount} Style-Sites', {
              skuCount: formatBoardNumber(kpis.skuCount, 0),
              entryCount: formatBoardNumber(kpis.entryCount, 0),
            })}
            onClick={() => onSelectTab('cards')}
          />
          <HudStatCard
            label={t('当前缺货 / 断货风险', 'Stockouts / Stockout Risk')}
            value={kpis.currentStockoutCount}
            unit={t('项', 'items')}
            cardType="action"
            metaText={tf('到仓前断 {cutCount} · <60天高危 {dangerCount}', 'Pre-Arrival Out {cutCount} · <60d Critical {dangerCount}', {
              cutCount: formatBoardNumber(kpis.cannotReachCutCount, 0),
              dangerCount: formatBoardNumber(kpis.waterfallDangerEntryCount, 0),
            })}
            actionText={t('看断货预估', 'View Shortages')}
            onClick={() => onSelectTab('short')}
          />
          <HudStatCard
            label={t('生产分货 / 余池', 'Production Alloc / Pool')}
            value={kpis.allocatedTotal}
            unit={t('双', 'prs')}
            cardType="ratio"
            metaText={tf('留池 {pool} 双{worst}', 'Pool {pool} prs{worst}', {
              pool: formatBoardNumber(kpis.unallocatedPoolTotal, 0),
              worst: kpis.waterfallWorstLevel
                ? tf(' · 最紧 {level}', ' · Tightest {level}', {
                    level: fourCountryReplenishmentWaterfallLabel(kpis.waterfallWorstLevel, { short: true }),
                  })
                : '',
            })}
            actionText={t('看余池明细', 'View Pool')}
            onClick={() => onSelectTab('pool')}
          />
          <HudStatCard
            label={t('V10 建议下单', 'V10 Recommended Orders')}
            value={kpis.orderQuantityTotal}
            unit={t('双', 'prs')}
            cardType="transit"
            metaText={tf('P0必下 {p0} 码 · 目标过低 {low}', 'P0 Must-Order {p0} sizes · Target Low {low}', {
              p0: formatBoardNumber(kpis.p0OrderSkuCount, 0),
              low: formatBoardNumber(kpis.targetTooLowEntryCount, 0),
            })}
            actionText={t('看下单计划', 'View Plan')}
            onClick={() => {
              onSelectTab('plan');
              onSelectPlanSubView('orders');
            }}
          />
        </div>

        <div className="fcr-ct-alert-strip">
          <div className="four-country-replenishment-warning-bar" role="group" aria-label={t('预警筛选', 'Alert Filter')}>
            <span className="fcr-alert-strip-title">
              <ShieldAlert className="fcr-btn-icon" aria-hidden="true" />
              {t('预警速览', 'Alert Quick Filter')}
            </span>
            <button
              type="button"
              className={`fcr-tier3-pill ${view === 'warnings' && activeWarning === 'all' ? 'is-active' : ''}`}
              aria-pressed={view === 'warnings' && activeWarning === 'all'}
              onClick={() => {
                onSelectWarning('all');
                onSelectTab('warnings');
              }}
            >
              {t('全部预警类型', 'All Alert Types')}
            </button>
            {FOUR_COUNTRY_REPLENISHMENT_WARNING_FILTERS.map((warning) => {
              const isSelected = view === 'warnings' && activeWarning === warning;
              const count = facetCounts.warnings.get(warning) ?? 0;
              return (
                <button
                  key={warning}
                  type="button"
                  data-warning={warning}
                  className={`fcr-tier3-pill ${isSelected ? 'is-active' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelectWarning(isSelected ? 'all' : warning);
                    onSelectTab('warnings');
                  }}
                >
                  <span>{td(warning)}</span>
                  <span className="fcr-pill-count">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="four-country-replenishment-chart-legend fcr-compact-legend" role="note">
            <span data-band="safe">{t('充足(≥30天)', 'Safe (>=30d)')}</span>
            <span data-band="warning">{t('告急(<30天)', 'Urgent (<30d)')}</span>
            <span data-band="out">{t('断货', 'Stockout')}</span>
            <span data-band="unknown">{t('无销量/淘汰', 'No Sales / Eliminated')}</span>
            <span className="fcr-legend-rhythm">{t('虚线：V10 补货节奏轨', 'Dashed: V10 Replenishment Track')}</span>
            <span>
              {snapshot.judgmentDates ? t('最早到仓日', 'Earliest Arrival') : t('判断日', 'Cutoff')}
              {isEn ? ': ' : '：'}
              {judgmentLabel}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
