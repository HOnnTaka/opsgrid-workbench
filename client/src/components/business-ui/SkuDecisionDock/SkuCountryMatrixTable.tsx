import * as React from 'react';
import { useMemo, useState } from 'react';
import ReactECharts from '../../ui/DashboardECharts';
import type { EChartsOption } from 'echarts';
import {
  useDashboardPalette,
  useDashboardChartTheme,
  CHART_FONT_SANS,
  CHART_FONT_MONO,
} from '@/hooks/use-dashboard-chart-theme';
import { PositionBadge } from '@/pages/DailyInventory/SkuCountryComparisonDrawer';
import type { CountryScope, Item } from '@/pages/DailyInventory/types';
import {
  COMPARISON_COUNTRIES,
  extractColorComparisonMetrics,
  extractSkuComparisonMetrics,
} from '@/pages/DailyInventory/sku-country-comparison-types';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import { pickEarliestDate } from './dock-aggregation';
import type { SkuDecisionDockMode, SpuColorSummary } from './types';

export interface SkuCountryMatrixTableProps {
  item: Item;
  mode?: SkuDecisionDockMode;
  items?: Item[];
  colorContext?: {
    colorKey?: string;
    colorName?: string;
    spuCode?: string;
    spuName?: string;
    allSpuColors?: SpuColorSummary[];
    allColorSkus?: Item[];
  };
}

export const SkuCountryMatrixTable: React.FC<SkuCountryMatrixTableProps> = ({
  item,
  mode = 'sku',
  items,
  colorContext,
}) => {
  const [chartMode, setChartMode] = useState<'bar' | 'days'>('bar');
  const palette = useDashboardPalette();

  const effectiveMode: SkuDecisionDockMode = mode || 'sku';
  const effectiveItems = useMemo(() => {
    if (items && items.length > 0) return items;
    return item ? [item] : [];
  }, [items, item]);

  // 提取当前维度的 5 国 + 汇总指标
  const metrics = useMemo(() => {
    if (effectiveMode === 'sku') {
      return extractSkuComparisonMetrics(item);
    }
    return extractColorComparisonMetrics(effectiveItems);
  }, [effectiveMode, item, effectiveItems]);

  const dimensionTitle =
    effectiveMode === 'spu'
      ? 'SPU 款号汇总'
      : effectiveMode === 'color'
        ? '颜色组汇总'
        : '单 SKU';

  const getStockoutDate = (scope: CountryScope): string => {
    const scopeMetric = metrics[scope];
    if (scopeMetric?.stockoutDate) {
      return scopeMetric.stockoutDate;
    }
    if (effectiveMode === 'sku') {
      return '-';
    }
    return (
      pickEarliestDate(
        effectiveItems.map(
          (it) => it.cells[INVENTORY_SCOPE_FIELDS[scope].stockoutDate],
        ),
      ) ||
      '-'
    );
  };

  const hasAnyV9 = Boolean(metrics.summary?.v9Ready);

  // ECharts 配置
  const chartOption = useMemo<EChartsOption>(() => {
    const countries = COMPARISON_COUNTRIES.filter(
      (c) => c.scope !== 'summary',
    );
    const countryNames = countries.map((c) => c.label);

    if (chartMode === 'bar') {
      const availData = countries.map(
        (c) => metrics[c.scope]?.available || 0,
      );
      const salesData = countries.map(
        (c) => metrics[c.scope]?.sales30d || 0,
      );

      return {
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: palette.surfaceColor,
          borderColor: palette.borderColor,
          textStyle: {
            fontSize: 11,
            color: palette.textColor,
            fontFamily: CHART_FONT_SANS,
          },
          extraCssText: `font-family: ${CHART_FONT_SANS};`,
        },
        legend: {
          data: ['可用库存', '30天销量'],
          top: 0,
          right: 0,
          textStyle: {
            fontSize: 11,
            color: palette.textMuted,
            fontFamily: CHART_FONT_SANS,
          },
          itemWidth: 10,
          itemHeight: 10,
        },
        grid: { top: 26, left: 35, right: 10, bottom: 20 },
        xAxis: {
          type: 'category',
          data: countryNames,
          axisLabel: {
            fontSize: 11,
            color: palette.textMuted,
            fontFamily: CHART_FONT_SANS,
          },
          axisLine: { lineStyle: { color: palette.borderColor } },
        },
        yAxis: {
          type: 'value',
          axisLabel: {
            fontSize: 10,
            color: palette.textMuted,
            fontFamily: CHART_FONT_MONO,
          },
          splitLine: { lineStyle: { color: palette.splitLineColor } },
        },
        series: [
          {
            name: '可用库存',
            type: 'bar',
            data: availData,
            itemStyle: {
              color: palette.colors.available,
              borderRadius: [2, 2, 0, 0],
            },
            barWidth: '28%',
          },
          {
            name: '30天销量',
            type: 'bar',
            data: salesData,
            itemStyle: {
              color: palette.colors.sales,
              borderRadius: [2, 2, 0, 0],
            },
            barWidth: '28%',
          },
        ],
      };
    } else {
      const daysData = countries.map((c) => {
        const m = metrics[c.scope];
        if (m?.v9Ready) {
          return m.v9ShippingCoverageDays !== null && m.v9ShippingCoverageDays !== undefined
            ? Math.max(0, Math.round(m.v9ShippingCoverageDays))
            : 0;
        }
        const avail = m?.available || 0;
        const daily = m?.dailySales || 0;
        return daily > 0 ? Math.max(0, Math.round(avail / daily)) : 0;
      });

      return {
        legend: { show: false },
        tooltip: {
          trigger: 'item',
          formatter: '{b}: 预计可售 {c} 天',
          backgroundColor: palette.surfaceColor,
          borderColor: palette.borderColor,
          textStyle: {
            fontSize: 11,
            color: palette.textColor,
            fontFamily: CHART_FONT_SANS,
          },
          extraCssText: `font-family: ${CHART_FONT_SANS};`,
        },
        grid: { top: 12, left: 45, right: 38, bottom: 18 },
        xAxis: {
          type: 'value',
          axisLabel: {
            fontSize: 10,
            color: palette.textMuted,
            fontFamily: CHART_FONT_MONO,
            formatter: '{value}天',
          },
          splitLine: { lineStyle: { color: palette.splitLineColor } },
        },
        yAxis: {
          type: 'category',
          data: countryNames,
          inverse: true,
          axisLabel: {
            fontSize: 11,
            color: palette.textMuted,
            fontFamily: CHART_FONT_SANS,
          },
          axisLine: { lineStyle: { color: palette.borderColor } },
        },
        series: [
          {
            name: '预计可售天数',
            type: 'bar',
            data: daysData,
            label: {
              show: true,
              position: 'right',
              formatter: '{c}天',
              fontSize: 10,
              fontFamily: CHART_FONT_MONO,
              color: palette.textMuted,
            },
            itemStyle: {
              color: (p: any) => {
                const val = Number(p?.value ?? 0);
                if (val <= 7) return palette.colors.risk;
                if (val <= 25) return palette.statusColors[1];
                return palette.colors.available;
              },
              borderRadius: [0, 2, 2, 0],
            },
            barWidth: '38%',
          },
        ],
      };
    }
  }, [chartMode, metrics, palette]);

  const themedMatrixChart = useDashboardChartTheme(chartOption);

  return (
    <div className="sku-country-matrix-view">
      {/* 模块 1：5国供需健康度图表 */}
      <div className="matrix-chart-card">
        <div className="matrix-chart-header">
          <span className="matrix-card-title">
            5 国供需对比全景 ({dimensionTitle})
          </span>
          <div className="matrix-chart-tabs">
            <button
              type="button"
              className={`matrix-tab-btn ${chartMode === 'bar' ? 'is-active' : ''}`}
              onClick={() => setChartMode('bar')}
            >
              供需柱状
            </button>
            <button
              type="button"
              className={`matrix-tab-btn ${chartMode === 'days' ? 'is-active' : ''}`}
              onClick={() => setChartMode('days')}
            >
              可售天数
            </button>
          </div>
        </div>
        <div className="matrix-chart-box">
          <ReactECharts
            key={`${themedMatrixChart.themeKey}__${chartMode}__${effectiveMode === 'sku' ? item?.id : colorContext?.colorKey || effectiveItems[0]?.id || 'matrix'}`}
            option={themedMatrixChart.option}
            style={{ width: '100%', height: 160 }}
            opts={{ renderer: 'svg' }}
            notMerge={true}
            lazyUpdate={true}
          />
        </div>
      </div>

      {/* 模块 2：5国多维指标横向对比矩阵表格 */}
      <div className="matrix-table-card">
        <div className="matrix-table-header">
          <span className="matrix-card-title">
            5 国多维指标横向对比矩阵 ({dimensionTitle})
          </span>
          <span className="matrix-card-hint font-mono">口径对齐 shared/</span>
        </div>

        <div className="matrix-table-responsive">
          <table className="sku-matrix-table">
            <thead>
              <tr>
                <th style={{ width: 100 }}>指标项目</th>
                {COMPARISON_COUNTRIES.map(({ scope, label, code }) => (
                  <th key={scope}>
                    {label}
                    <small className="th-code">({code})</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* 分组 0: 产品定位 */}
              <tr className="matrix-group-row">
                <td colSpan={COMPARISON_COUNTRIES.length + 1}>0. 产品定位</td>
              </tr>
              <tr>
                <td>产品定位</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => {
                  const pos = metrics[scope]?.position || '-';
                  return (
                    <td key={scope}>
                      <PositionBadge tier={pos} mini />
                    </td>
                  );
                })}
              </tr>

              {/* 分组 1: 站点库存构成 */}
              <tr className="matrix-group-row">
                <td colSpan={COMPARISON_COUNTRIES.length + 1}>1. 站点库存构成 (件)</td>
              </tr>
              <tr>
                <td>可用库存</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono font-bold text-primary">
                    {metrics[scope]?.available
                      ? metrics[scope].available.toLocaleString('zh-CN')
                      : '0'}
                  </td>
                ))}
              </tr>
              <tr>
                <td>海外在途</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono text-muted">
                    {metrics[scope]?.overseasTransit?.toLocaleString('zh-CN')}
                  </td>
                ))}
              </tr>
              <tr title="四国补货预测分到各国的生产数量；汇总列为四国已分配合计，越南暂不参与">
                <td>分到生产</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => {
                  if (scope === 'vietnam') {
                    return (
                      <td
                        key={scope}
                        className="font-mono text-muted"
                        title="越南暂不参与四国生产池分配"
                      >
                        —
                      </td>
                    );
                  }
                  const allocVal = metrics[scope]?.allocatedProduction;
                  if (allocVal == null) {
                    return (
                      <td
                        key={scope}
                        className="font-mono text-muted"
                        title="四国补货快照未就绪或缺少分配结果"
                      >
                        —
                      </td>
                    );
                  }
                  return (
                    <td key={scope} className="font-mono text-muted">
                      {allocVal.toLocaleString('zh-CN')}
                    </td>
                  );
                })}
              </tr>
              <tr title="采购生产池完成四国分货后尚未分配给任何国家的余量；仅计入汇总总库存">
                <td>共享余池</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => {
                  if (scope !== 'summary') {
                    return (
                      <td key={scope} className="font-mono text-muted">
                        —
                      </td>
                    );
                  }
                  const poolVal = metrics.summary?.unallocatedPool;
                  if (poolVal == null) {
                    return (
                      <td
                        key={scope}
                        className="font-mono text-muted"
                        title="四国补货快照未就绪，暂不拆分共享余池"
                      >
                        —
                      </td>
                    );
                  }
                  return (
                    <td key={scope} className="font-mono text-muted">
                      {poolVal.toLocaleString('zh-CN')}
                    </td>
                  );
                })}
              </tr>
              <tr title="汇总 = 5国可用 + 5国海外在途 + 4国分到生产 + 共享余池；单国 = 本国可用 + 本国海外在途 + 本国分到生产">
                <td>总库存</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono font-bold">
                    {metrics[scope]?.totalInventory?.toLocaleString('zh-CN')}
                  </td>
                ))}
              </tr>

              {/* 分组 2: 动销速度 */}
              <tr className="matrix-group-row">
                <td colSpan={COMPARISON_COUNTRIES.length + 1}>2. 动销速度与走势</td>
              </tr>
              <tr>
                <td>昨日销量</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono">
                    {metrics[scope]?.salesYesterday?.toLocaleString('zh-CN') ?? 0}
                  </td>
                ))}
              </tr>
              <tr>
                <td>30天销量</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono">
                    {metrics[scope]?.sales30d?.toLocaleString('zh-CN')}
                  </td>
                ))}
              </tr>
              <tr>
                <td>7天销量</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono">
                    {metrics[scope]?.sales7d?.toLocaleString('zh-CN')}
                  </td>
                ))}
              </tr>
              <tr>
                <td>{hasAnyV9 ? '真实日均' : '日均销量'}</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono">
                    {metrics[scope]?.dailySales
                      ? Number(metrics[scope].dailySales).toFixed(1)
                      : '0.0'}
                  </td>
                ))}
              </tr>

              {/* 分组 3: 供需风险与建议下单 */}
              <tr className="matrix-group-row">
                <td colSpan={COMPARISON_COUNTRIES.length + 1}>
                  {hasAnyV9 ? '3. 供需风险与建议下单' : '3. 供需风险与建议返单'}
                </td>
              </tr>
              <tr>
                <td>库存状态</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => {
                  const m = metrics[scope];
                  const isVnExcluded = hasAnyV9 && scope === 'vietnam' && !m?.v9Ready;
                  const label = isVnExcluded
                    ? '暂不参与'
                    : m?.v9Ready
                      ? (m.v9ShortStatus || '未就绪')
                      : ('status' in m ? m.status : m.statusSummary) || '—';
                  const rank = m?.v9StatusRank ?? 0;
                  const toneClass = isVnExcluded
                    ? 'text-muted'
                    : m?.v9Ready
                      ? rank >= 6
                        ? 'text-alarm font-semibold'
                        : rank >= 3
                          ? 'text-warning font-semibold'
                          : rank === 1
                            ? 'text-success font-medium'
                            : 'text-muted'
                      : label.includes('预警') || label.includes('补单')
                        ? 'text-alarm font-semibold'
                        : '';
                  const titleText = isVnExcluded
                    ? '越南暂不参与四国补货测算'
                    : m?.v9Warnings?.length
                      ? `预警：${m.v9Warnings.join('、')}`
                      : label;
                  return (
                    <td key={scope} className={`text-[10.5px] ${toneClass}`} title={titleText}>
                      {label}
                    </td>
                  );
                })}
              </tr>
              <tr>
                <td>可用库销比</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => {
                  const v = metrics[scope]?.availableRatio || 0;
                  const isAlarm = v < 1.0 && scope !== 'summary';
                  return (
                    <td
                      key={scope}
                      className={`font-mono ${isAlarm ? 'text-alarm font-bold' : ''}`}
                    >
                      {v > 0 ? v.toFixed(2) : '—'}
                    </td>
                  );
                })}
              </tr>
              <tr>
                <td>断货预测日</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => (
                  <td key={scope} className="font-mono text-[10.5px]">
                    {getStockoutDate(scope)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>{hasAnyV9 ? '建议下单量' : '建议返单量'}</td>
                {COMPARISON_COUNTRIES.map(({ scope }) => {
                  const m = metrics[scope];
                  if (hasAnyV9 && scope === 'vietnam' && !m?.v9Ready) {
                    return (
                      <td key={scope} className="font-mono text-muted" title="越南暂不参与四国补货测算">
                        —
                      </td>
                    );
                  }
                  const v = m?.order || 0;
                  return (
                    <td
                      key={scope}
                      className={`font-mono font-bold ${v > 0 ? 'text-primary' : 'text-muted'}`}
                    >
                      {v > 0 ? `+${v.toLocaleString('zh-CN')}` : '0'}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
