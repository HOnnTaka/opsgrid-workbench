import { memo } from 'react';
import { HudStatCard } from '@/components/ui/HudStatCard';
import { useLocale } from '@/i18n';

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
  const { t, tf, nf } = useLocale();
  return (
    <section className="rankings-kpi-grid" aria-label={t('排行核心指标概览', 'Rankings Core KPIs')}>
      <HudStatCard
        label={t('断货预警 SKU 数', 'At-Risk Stockout SKUs')}
        value={riskCount}
        unit={t('个', 'SKUs')}
        cardType="action"
        metaText={tf('范围：{scope} · 含待补 {count} 个', 'Scope: {scope} · {count} to reorder', {
          scope: scopeLabel,
          count: nf(orderableRiskCount),
        })}
        actionText={t('查看预警', 'View Alerts')}
        onClick={() => onSelectTab('risk')}
        className={`rankings-kpi-card${activeTab === 'risk' ? ' is-selected' : ''}`}
      />
      <HudStatCard
        label={t('建议补单总量', 'Total Suggested Order')}
        value={totalOrderQty}
        unit={t('件', 'prs')}
        cardType="transit"
        metaText={tf('涉及 {count} 个需补单 SKU', 'Across {count} SKUs to reorder', {
          count: nf(orderableRiskCount),
        })}
        actionText={t('查看补单', 'View Orders')}
        onClick={() => onSelectTab('risk')}
        className="rankings-kpi-card"
      />
      <HudStatCard
        label={t('沉淀资金滞销 SKU 数', 'Capital-Tied Slow SKUs')}
        value={tiedCount}
        unit={t('个', 'SKUs')}
        cardType="ratio"
        metaText={t('鞋类 · 30d 销量 < 5 且有可用库存', 'Footwear · 30D sales < 5 & in stock')}
        actionText={t('查看滞销', 'View Slow Movers')}
        onClick={() => onSelectTab('tied')}
        className={`rankings-kpi-card${activeTab === 'tied' ? ' is-selected' : ''}`}
      />
      <HudStatCard
        label={t('积压采购资金总额', 'Total Tied Capital')}
        value={Math.round(totalTiedValue)}
        prefix="¥"
        unit={t('元', 'CNY')}
        cardType="asset"
        metaText={tf('滞销可用库存合计 {count} 件', 'Slow-mover avail stock: {count} prs', {
          count: nf(totalTiedStock),
        })}
        actionText={t('查看资金', 'View Capital')}
        onClick={() => onSelectTab('tied')}
        className="rankings-kpi-card"
      />
    </section>
  );
});

export default RankingsKpiStrip;
