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
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import {
  FOUR_COUNTRY_INDONESIA_HOLD_NOTE,
  FOUR_COUNTRY_INDONESIA_HOLD_SUMMARY,
  fourCountryReplenishmentWaterfallLabel,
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
  const [metaOpen, setMetaOpen] = useState(false);
  const v10Meta = resolveSnapshotV10MetaSummary(snapshot);
  const judgmentLabel = snapshot.judgmentDates
    ? countries
        .map(
          (country) =>
            `${decisionCountryByCode(country).name} ${fourCountryReplenishmentJudgmentDate(snapshot, country).slice(5)}`,
        )
        .join(' · ')
    : snapshot.cutDate;

  return (
    <section className="fcr-control-tower" aria-label="四国补货控制塔概览">
      {/* Layer 1: 紧凑顶栏 + V10 口径胶囊 + 直达下单工作流 + 导出下拉 */}
      <header className="operational-page__header fcr-ct-layer1">
        <div className="fcr-ct-title-block">
          <div className="fcr-ct-title-row">
            <span className="operational-page__eyebrow">补货决策控制塔</span>
            <h1 className="fcr-ct-h1">四国补货</h1>
            <span
              className={`fcr-v10-mode-pill ${v10Meta.isV10DualTrack ? 'is-dual' : 'is-legacy'}`}
              title={`规则版本：${snapshot.ruleVersion}`}
            >
              {v10Meta.isV10DualTrack ? 'V10 双轨预测' : '历史单轨兼容'}
            </span>
            <button
              type="button"
              className={`fcr-mobile-meta-toggle fcr-tier3-pill ${metaOpen ? 'is-active' : ''}`}
              aria-expanded={metaOpen}
              aria-controls="fcr-ct-meta-pills"
              onClick={() => setMetaOpen((prev) => !prev)}
            >
              <Info className="fcr-btn-icon" aria-hidden="true" />
              <span>口径说明</span>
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
            aria-label="V10 口径透传"
          >
            <span className="fcr-meta-pill">
              基准 {snapshot.baseDate} → 预测至 {snapshot.endDate}
            </span>
            <span className="fcr-meta-pill">下单日 {snapshot.orderDates.join(' / ')}</span>
            <span className="fcr-meta-pill" title="表 5B 预计出货日期口径，缺省按订单日期+40天推算">
              {v10Meta.shipmentAnchorNote}
            </span>
            <span className="fcr-meta-pill is-hold" title={FOUR_COUNTRY_INDONESIA_HOLD_NOTE}>
              {FOUR_COUNTRY_INDONESIA_HOLD_SUMMARY}
            </span>
            {v10Meta.filledMonthsTotal > 0 && (
              <span className="fcr-meta-pill" title="月目标空缺月份已按 V10 A2 规则使用销量预测兜底">
                目标空缺销量兜底 {v10Meta.filledMonthsTotal} 月
              </span>
            )}
            <span className="fcr-meta-pill" title={`规则版本：${snapshot.ruleVersion}`}>
              口径 {snapshot.ruleVersion}
            </span>
          </div>
        </div>

        <div className="fcr-ct-actions">
          <Button asChild className="fcr-btn-tier1">
            <Link to={INVENTORY_ROUTES.replenishmentWorkflow}>
              <ClipboardCheck className="fcr-btn-icon" aria-hidden="true" />
              <span>前往补货下单</span>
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
                <span>{exporting ? '正在导出...' : '导出当前筛选'}</span>
                <ChevronDown className="fcr-btn-icon" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="fcr-export-menu">
              <DropdownMenuLabel className="fcr-export-menu-label">
                V10 Excel 导出配置（22 款 asT 小写 · 尺码升序）
              </DropdownMenuLabel>
              <DropdownMenuCheckboxItem
                checked={includeSimulationExport}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={(checked) => onToggleSimulationExport(Boolean(checked))}
              >
                <div className="fcr-export-checkbox-copy">
                  <span>包含「库存模拟」逐日明细（第 9 页签）</span>
                  <small>默认关闭；勾选后按款色逐日导出，生成耗时较长</small>
                </div>
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={exporting || exportDisabled}
                onClick={() => onExport(includeSimulationExport)}
              >
                <Download className="fcr-btn-icon" aria-hidden="true" />
                <span>
                  {includeSimulationExport ? '导出完整 9 页签（含逐日模拟）' : '导出 8 页签核心分析（推荐快速）'}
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
            label="款号 / 参与 SKU"
            value={kpis.styleCount}
            unit="款"
            cardType="asset"
            metaText={`${formatBoardNumber(kpis.skuCount, 0)} SKU · ${formatBoardNumber(kpis.entryCount, 0)} 款国项`}
            onClick={() => onSelectTab('cards')}
          />
          <HudStatCard
            label="当前缺货 / 断货风险"
            value={kpis.currentStockoutCount}
            unit="项"
            cardType="action"
            metaText={`到仓前断 ${formatBoardNumber(kpis.cannotReachCutCount, 0)} · <60天高危 ${formatBoardNumber(kpis.waterfallDangerEntryCount, 0)}`}
            actionText="看断货预估"
            onClick={() => onSelectTab('short')}
          />
          <HudStatCard
            label="生产分货 / 余池"
            value={kpis.allocatedTotal}
            unit="双"
            cardType="ratio"
            metaText={`留池 ${formatBoardNumber(kpis.unallocatedPoolTotal, 0)} 双${
              kpis.waterfallWorstLevel
                ? ` · 最紧 ${fourCountryReplenishmentWaterfallLabel(kpis.waterfallWorstLevel, { short: true })}`
                : ''
            }`}
            actionText="看余池明细"
            onClick={() => onSelectTab('pool')}
          />
          <HudStatCard
            label="V10 建议下单"
            value={kpis.orderQuantityTotal}
            unit="双"
            cardType="transit"
            metaText={`P0必下 ${formatBoardNumber(kpis.p0OrderSkuCount, 0)} 码 · 目标过低 ${formatBoardNumber(kpis.targetTooLowEntryCount, 0)}`}
            actionText="看下单计划"
            onClick={() => {
              onSelectTab('plan');
              onSelectPlanSubView('orders');
            }}
          />
        </div>

        <div className="fcr-ct-alert-strip">
          <div className="four-country-replenishment-warning-bar" role="group" aria-label="预警筛选">
            <span className="fcr-alert-strip-title">
              <ShieldAlert className="fcr-btn-icon" aria-hidden="true" />
              预警速览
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
              全部预警类型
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
                  <span>{warning}</span>
                  <span className="fcr-pill-count">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="four-country-replenishment-chart-legend fcr-compact-legend" role="note">
            <span data-band="safe">充足(≥30天)</span>
            <span data-band="warning">告急(&lt;30天)</span>
            <span data-band="out">断货</span>
            <span data-band="unknown">无销量/淘汰</span>
            <span className="fcr-legend-rhythm">虚线：V10 补货节奏轨</span>
            <span>
              {snapshot.judgmentDates ? '最早到仓日' : '判断日'}：{judgmentLabel}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
