import { memo } from 'react';
import { HudStatCard } from '@/components/ui/HudStatCard';
import { num } from '../types';

export interface RankingsKpiStripProps {
  scopeLabel: string;
  activeTab: 'risk' | 'tied';
  riskCount: number;
  orderableRiskCount: number;
  totalOrderQty: number;
  tiedCount: number;
  totalTiedStock: number;
  totalTiedValue: number;
  onSelectTab: (tab: 'risk' | 'tied') => void;
}

/**
 * 排行页顶部 4 列 KPI 概览条
 */
export const RankingsKpiStrip = memo(function RankingsKpiStrip({
  scopeLabel,
  activeTab,
  riskCount,
  orderableRiskCount,
  totalOrderQty,
  tiedCount,
  totalTiedStock,
  totalTiedValue,
  onSelectTab,
}: RankingsKpiStripProps) {
  return (
    <section className="rankings-kpi-grid" aria-label="排行核心指标概览">
      <HudStatCard
        label="断货预警 SKU 数"
        value={riskCount}
        unit="个"
        cardType="action"
        metaText={`范围：${scopeLabel} · 含待补 ${num(orderableRiskCount)} 个`}
        actionText="查看预警"
        onClick={() => onSelectTab('risk')}
        className={`rankings-kpi-card${activeTab === 'risk' ? ' is-selected' : ''}`}
      />
      <HudStatCard
        label="建议补单总量"
        value={totalOrderQty}
        unit="件"
        cardType="transit"
        metaText={`涉及 ${num(orderableRiskCount)} 个需补单 SKU`}
        actionText="查看补单"
        onClick={() => onSelectTab('risk')}
        className="rankings-kpi-card"
      />
      <HudStatCard
        label="沉淀资金滞销 SKU 数"
        value={tiedCount}
        unit="个"
        cardType="ratio"
        metaText="鞋类 · 30d 销量 < 5 且有可用库存"
        actionText="查看滞销"
        onClick={() => onSelectTab('tied')}
        className={`rankings-kpi-card${activeTab === 'tied' ? ' is-selected' : ''}`}
      />
      <HudStatCard
        label="积压采购资金总额"
        value={Math.round(totalTiedValue)}
        prefix="¥"
        unit="元"
        cardType="asset"
        metaText={`滞销可用库存合计 ${num(totalTiedStock)} 件`}
        actionText="查看资金"
        onClick={() => onSelectTab('tied')}
        className="rankings-kpi-card"
      />
    </section>
  );
});

export default RankingsKpiStrip;
